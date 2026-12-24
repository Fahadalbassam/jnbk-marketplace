import "server-only"

import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  mapServiceGigOwnerDraftDto,
  mapServiceGigOwnerDraftSummaryDto,
  type ServiceGigOwnerDraftDto,
  type ServiceGigOwnerDraftSummaryDto,
} from "@/lib/api/v1/service-gig-owner-dto"
import type { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import type { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import type { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import type {
  ServiceGigAuditEventRecord,
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
  ServiceIdempotencyClaimIdentity,
  ServiceIdempotencyRecord,
  ServiceIdempotencyTerminalRetention,
} from "@/lib/db/repositories/service-gig-governance.repository"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import type {
  ServiceGigOwnerScope,
  ServiceGigRepository,
} from "@/lib/db/repositories/service-gig.repository"
import type { ServiceGigTransactionOutcome } from "@/lib/db/repositories/service-gig-transaction"
import {
  parseLowercaseUuid,
  parseServiceGigReleaseRefs,
  type ServiceGigReleaseRefs,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"
import {
  repositorySuccess,
  type RepositoryContext,
  type RepositoryErrorCode,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  createServiceGigDraftInputSchema,
  serviceGigDraftContentSchema,
  updateServiceGigDraftPatchSchema,
} from "@/lib/domain/services/gigs/command-schemas"
import { validateGovernedDraftContent } from "@/lib/domain/services/gigs/draft-content-validation"
import {
  parseServiceMoney,
  type PricingEnvironment,
  type PricingPolicy,
} from "@/lib/domain/services/gigs/money"
import {
  SERVICE_PRICING_POLICY_VERSION,
  servicePackagePricingReferenceKind,
} from "@/lib/domain/services/gigs/pricing-policy"
import {
  resolveServiceRetentionEnvelope,
  type ServiceRetentionEnvironment,
  type ServiceRetentionPolicySet,
} from "@/lib/domain/services/gigs/retention-policy"
import type {
  ResolvedServiceGigValidationContext,
  ServiceGigDraftContent,
  ServiceGigExtraSelection,
  ServiceGigPackage,
} from "@/lib/domain/services/gigs/types"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import { evaluateProviderWorkspaceCapability } from "@/lib/domain/providers/capability-evaluator"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"

export const CREATE_PRIVATE_SERVICE_DRAFT_OPERATION = "service.gig.draft.create"
export const UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION = "service.gig.draft.update"

const RETENTION_JURISDICTION = "SA"
const DRAFT_RETENTION_PURPOSE = "provider_service_draft_authoring"
const IDEMPOTENCY_RETENTION_PURPOSE = "service_command_reconciliation"
const AUDIT_RETENTION_PURPOSE = "service_security_accountability"
const UNCERTAIN_RECONCILIATION_DELAY_MS = 60_000

const SERVICE_GIG_CONTENT_AUDIT_FIELD_NAMES = Object.freeze({
  fulfillmentIntent: "fulfillment_intent",
  contentLocale: "content_locale",
  title: "title",
  description: "description",
  categoryKey: "category_key",
  selectedSkillIds: "selected_skill_ids",
  serviceType: "service_type",
  metadataValues: "metadata_values",
  packageMode: "package_mode",
  packages: "packages",
  extras: "extras",
  buyerRequirementTemplate: "buyer_requirement_template",
  mediaUploadIds: "media_upload_ids",
} satisfies Readonly<Record<keyof ServiceGigDraftContent, string>>)

export type PrivateServiceDraftFailureCode =
  | "AUTHORIZATION_DENIED"
  | "CURSOR_INVALID"
  | "DEPENDENCY_UNAVAILABLE"
  | "FEATURE_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "IDEMPOTENCY_OPERATION_IN_PROGRESS"
  | "INTERNAL_ERROR"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_STATE_INVALID"
  | "VALIDATION_FAILED"
  | "VERSION_CONFLICT"
  | "WRITE_OUTCOME_UNCERTAIN"

export type PrivateServiceDraftResult<T> =
  | Readonly<{
      ok: true
      value: T
      statusCode?: number
      idempotent?: boolean
    }>
  | Readonly<{ ok: false; code: PrivateServiceDraftFailureCode }>

export type PrivateServiceDraftContext = Readonly<{
  principal: Pick<JnbkPrincipal, "accountState" | "userId">
  repositoryContext: RepositoryContext
  environment: PricingEnvironment & ServiceRetentionEnvironment
  pricingPolicy: PricingPolicy | null
  retentionPolicySet: ServiceRetentionPolicySet | null
}>

export type PrivateServiceDraftTransactionRunner = <T>(
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
) => Promise<ServiceGigTransactionOutcome<T>>

export type PrivateServiceDraftDependencies = Readonly<{
  providerProfiles: Pick<ProviderProfileRepository, "findByOwner">
  providerRestrictions: Pick<ProviderRestrictionRepository, "findByOwner">
  capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  serviceGigs: Pick<
    ServiceGigRepository,
    | "findOwnedHead"
    | "insertDraft"
    | "listOwnedHeads"
    | "replaceOwnedContentCas"
  >
  audit: Pick<ServiceGigAuditRepository, "append">
  idempotency: Pick<
    ServiceGigIdempotencyRepository,
    | "claim"
    | "completeInTransaction"
    | "markUnknownCommitForReconciliation"
    | "reacquireFailedRetryable"
    | "recordKnownFailure"
  >
  runTransaction: PrivateServiceDraftTransactionRunner
  resolvePublishedReleaseRefs: () => ServiceGigReleaseRefs
  assertStoredReleaseRefs: (releaseRefs: ServiceGigReleaseRefs) => void
  /**
   * Resolves the governed validation context for a category under the exact
   * releases a draft is frozen to. Throws when a frozen reference cannot be
   * resolved; returns null when the category is not a published selectable
   * leaf. The browser never supplies any part of this.
   */
  resolveValidationContext: (
    input: Readonly<{
      releaseRefs: ServiceGigReleaseRefs
      categoryKey: string
      environment: PricingEnvironment
      pricingPolicyVersion: string | null
    }>
  ) => ResolvedServiceGigValidationContext | null
  now: () => Date
  uuid: () => string
}>

type AuthorizedOwner = Readonly<{
  scope: ServiceGigOwnerScope
}>

type RetentionDecisions = Readonly<{
  head: ServiceRetentionEnvelope
  audit: ServiceRetentionEnvelope
  idempotencyPending: ServiceIdempotencyTerminalRetention
  idempotencyTerminal: ServiceIdempotencyTerminalRetention
}>

type CommandClaim = Readonly<{
  record: ServiceIdempotencyRecord
  identity: ServiceIdempotencyClaimIdentity
}>

type OwnerListCursor = Readonly<{ updatedAt: Date; serviceId: string }>

export type ListPrivateServiceDraftsInput = Readonly<{
  draftState: "ARCHIVED" | "DRAFT" | "REJECTED" | "SUBMITTED"
  cursor?: OwnerListCursor
  limit: number
}>

export type ListPrivateServiceDraftsValue = Readonly<{
  items: readonly ServiceGigOwnerDraftSummaryDto[]
  hasMore: boolean
  nextPosition: OwnerListCursor | null
}>

function success<T>(
  value: T,
  options: Readonly<{ statusCode?: number; idempotent?: boolean }> = {}
): PrivateServiceDraftResult<T> {
  return Object.freeze({ ok: true, value, ...options })
}

function failure(
  code: PrivateServiceDraftFailureCode
): PrivateServiceDraftResult<never> {
  return Object.freeze({ ok: false, code })
}

function validTrustedTime(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function mapRepositoryFailure(
  code: RepositoryErrorCode
): PrivateServiceDraftFailureCode {
  switch (code) {
    case "NOT_FOUND":
      return "RESOURCE_NOT_FOUND"
    case "FORBIDDEN":
      return "AUTHORIZATION_DENIED"
    case "STATE_CONFLICT":
    case "FEATURE_INACTIVE":
      return "RESOURCE_STATE_INVALID"
    case "VERSION_CONFLICT":
      return "VERSION_CONFLICT"
    case "IDEMPOTENCY_CONFLICT":
      return "IDEMPOTENCY_CONFLICT"
    case "VALIDATION_FAILED":
      return "VALIDATION_FAILED"
    case "UNCERTAIN_WRITE":
      return "WRITE_OUTCOME_UNCERTAIN"
    case "UNAVAILABLE":
      return "DEPENDENCY_UNAVAILABLE"
  }
}

async function authorizeOwner(
  context: PrivateServiceDraftContext,
  dependencies: PrivateServiceDraftDependencies,
  evaluatedAt: Date
): Promise<PrivateServiceDraftResult<AuthorizedOwner>> {
  if (
    context.principal.accountState !== "enabled" ||
    context.repositoryContext.actorUserId !== context.principal.userId
  ) {
    return failure("AUTHORIZATION_DENIED")
  }

  let grant
  try {
    grant = await dependencies.capabilityGrants.findActiveByScope(
      context.repositoryContext,
      {
        userId: context.principal.userId,
        capabilityCode: "services.provider",
        scopeType: MARKETPLACE_ACCOUNT_SCOPE.scopeType,
        scopeId: MARKETPLACE_ACCOUNT_SCOPE.scopeId,
      },
      evaluatedAt
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!grant.ok) return failure("DEPENDENCY_UNAVAILABLE")
  if (
    grant.value === null ||
    grant.value.userId !== context.principal.userId ||
    grant.value.capabilityCode !== "services.provider" ||
    grant.value.status !== "active" ||
    grant.value.scopeType !== MARKETPLACE_ACCOUNT_SCOPE.scopeType ||
    grant.value.scopeId !== MARKETPLACE_ACCOUNT_SCOPE.scopeId
  ) {
    return failure("AUTHORIZATION_DENIED")
  }

  let profileResult
  try {
    profileResult = await dependencies.providerProfiles.findByOwner(
      context.repositoryContext,
      { ownerUserId: context.principal.userId }
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!profileResult.ok) return failure("DEPENDENCY_UNAVAILABLE")
  if (
    profileResult.value === null ||
    profileResult.value.userId !== context.principal.userId
  ) {
    return failure("AUTHORIZATION_DENIED")
  }

  let profile
  try {
    const mapped = mapProviderProfileOwnerProjectionToDomain(
      profileResult.value
    )
    profile = Object.freeze({
      ...mapped,
      providerProfileId: parseProviderProfileId(mapped.providerProfileId),
    })
  } catch {
    return failure("INTERNAL_ERROR")
  }
  if (profile.ownerUserId !== context.principal.userId) {
    return failure("AUTHORIZATION_DENIED")
  }

  let restriction
  try {
    restriction = await dependencies.providerRestrictions.findByOwner(
      context.repositoryContext,
      context.principal.userId
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!restriction.ok || restriction.value === null) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (
    restriction.value.ownerUserId !== context.principal.userId ||
    restriction.value.providerProfileId !== profile.providerProfileId
  ) {
    return failure("INTERNAL_ERROR")
  }

  let allowed = false
  try {
    allowed = evaluateProviderWorkspaceCapability({
      principalUserId: context.principal.userId,
      accountState: context.principal.accountState,
      profile,
      restrictions: {
        providerActivityBlocked: restriction.value.providerActivityBlocked,
        publicationBlocked: restriction.value.publicationBlocked,
        publicProfileBlocked: restriction.value.publicProfileBlocked,
      },
      evaluatedAt,
    }).allowed
  } catch {
    return failure("INTERNAL_ERROR")
  }
  if (!allowed) return failure("AUTHORIZATION_DENIED")

  return success(
    Object.freeze({
      scope: Object.freeze({
        ownerUserId: context.principal.userId,
        providerProfileId: profile.providerProfileId,
      }),
    })
  )
}

/**
 * Resolve the exact owner/provider scope for API-only concerns that must be
 * cryptographically bound before a repository list call (for example, an
 * opaque owner cursor). Business operations still re-authorize at their own
 * entry point so this result cannot be reused as write authority.
 */
export async function resolvePrivateServiceDraftOwnerScope(
  context: PrivateServiceDraftContext,
  dependencies: PrivateServiceDraftDependencies
): Promise<PrivateServiceDraftResult<ServiceGigOwnerScope>> {
  let evaluatedAt: Date
  try {
    evaluatedAt = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(evaluatedAt)) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  const authorized = await authorizeOwner(context, dependencies, evaluatedAt)
  return authorized.ok ? success(authorized.value.scope) : authorized
}

function inactiveLegalHold(): ServiceRetentionEnvelope["legalHold"] {
  return Object.freeze({
    active: false,
    holdId: null,
    authorityCode: null,
    reviewAt: null,
    version: 1,
  })
}

function retentionEnvelope(
  decision: Readonly<{
    retentionClass: string
    retentionPolicyVersion: string
    purgeAfter: Date | null
  }>,
  legalHold: ServiceRetentionEnvelope["legalHold"]
): ServiceRetentionEnvelope {
  return Object.freeze({
    deletionState: "active",
    deletedAt: null,
    retentionClass: decision.retentionClass,
    retentionPolicyVersion: decision.retentionPolicyVersion,
    legalHold,
    purgeAfter: decision.purgeAfter,
  })
}

function resolveRetentionDecisions(
  context: PrivateServiceDraftContext,
  trustedNow: Date,
  currentHead: ServiceGigHeadRecord | null
): PrivateServiceDraftResult<RetentionDecisions> {
  const headHold = currentHead?.retention.legalHold ?? inactiveLegalHold()
  const resolve = (
    retentionClass: string,
    requiredPurpose: string,
    retentionClockAt: Date | null,
    legalHoldActive: boolean
  ) =>
    resolveServiceRetentionEnvelope({
      policySet: context.retentionPolicySet,
      environment: context.environment,
      retentionClass,
      trustedNow,
      retentionClockAt,
      legalHoldActive,
      requiredJurisdiction: RETENTION_JURISDICTION,
      requiredPurpose,
    })

  const head = resolve(
    "service-gig-draft",
    DRAFT_RETENTION_PURPOSE,
    trustedNow,
    headHold.active
  )
  const audit = resolve(
    "service-audit-event",
    AUDIT_RETENTION_PURPOSE,
    trustedNow,
    false
  )
  const idempotencyPending = resolve(
    "service-command-idempotency",
    IDEMPOTENCY_RETENTION_PURPOSE,
    null,
    false
  )
  const idempotencyTerminal = resolve(
    "service-command-idempotency",
    IDEMPOTENCY_RETENTION_PURPOSE,
    trustedNow,
    false
  )
  if (
    !head.ok ||
    !audit.ok ||
    !idempotencyPending.ok ||
    !idempotencyTerminal.ok
  ) {
    return failure("FEATURE_UNAVAILABLE")
  }

  return success(
    Object.freeze({
      head: retentionEnvelope(head.decision, headHold),
      audit: retentionEnvelope(audit.decision, inactiveLegalHold()),
      idempotencyPending: Object.freeze({
        retentionPolicyVersion:
          idempotencyPending.decision.retentionPolicyVersion,
        purgeAfter: null,
      }),
      idempotencyTerminal: Object.freeze({
        retentionPolicyVersion:
          idempotencyTerminal.decision.retentionPolicyVersion,
        purgeAfter: idempotencyTerminal.decision.purgeAfter,
      }),
    })
  )
}

function containsGovernedMoney(
  content: Pick<ServiceGigDraftContent, "extras" | "packages">
): boolean {
  return content.packages.length > 0 || content.extras.length > 0
}

function normalizeGovernedMoney(
  content: ServiceGigDraftContent,
  context: PrivateServiceDraftContext,
  providerProfileId: string
): PrivateServiceDraftResult<ServiceGigDraftContent> {
  if (!containsGovernedMoney(content)) return success(content)
  if (context.pricingPolicy === null) return failure("FEATURE_UNAVAILABLE")

  const commonScope = {
    providerProfileId,
    ...(content.categoryKey === null
      ? {}
      : { categoryKey: content.categoryKey }),
  }
  const packages: ServiceGigPackage[] = []
  for (const item of content.packages) {
    const parsed = parseServiceMoney(item.price, context.pricingPolicy, {
      environment: context.environment,
      requirement: "positive",
      expectedPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
      scope: {
        ...commonScope,
        referenceKind: servicePackagePricingReferenceKind(content.packageMode),
      },
    })
    if (!parsed.ok) {
      return failure(
        parsed.code === "PRICING_POLICY_UNAVAILABLE"
          ? "FEATURE_UNAVAILABLE"
          : "VALIDATION_FAILED"
      )
    }
    packages.push(Object.freeze({ ...item, price: parsed.reference }))
  }

  const extras: ServiceGigExtraSelection[] = []
  for (const item of content.extras) {
    const parsed = parseServiceMoney(item.priceEffect, context.pricingPolicy, {
      environment: context.environment,
      requirement: "positive",
      expectedPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
      scope: { ...commonScope, referenceKind: "paid-extra" },
    })
    if (!parsed.ok) {
      return failure(
        parsed.code === "PRICING_POLICY_UNAVAILABLE"
          ? "FEATURE_UNAVAILABLE"
          : "VALIDATION_FAILED"
      )
    }
    extras.push(Object.freeze({ ...item, priceEffect: parsed.reference }))
  }

  const normalized = serviceGigDraftContentSchema.safeParse({
    ...content,
    packages,
    extras,
  })
  return normalized.success
    ? success(Object.freeze(normalized.data))
    : failure("VALIDATION_FAILED")
}

/**
 * Proves every governed identifier in the merged draft belongs to the draft's
 * frozen release and selected category.
 *
 * A partial draft stays legal: absent title, category, skills, metadata or
 * pricing are tolerated. Anything present must be valid. Release resolution
 * failure fails closed rather than falling back to a newer bundle.
 */
function validateGovernedDraftContentForOwner(
  content: ServiceGigDraftContent,
  context: PrivateServiceDraftContext,
  dependencies: PrivateServiceDraftDependencies,
  releaseRefs: ServiceGigReleaseRefs,
  providerProfileId: string,
  validateCommercialContent: boolean
): PrivateServiceDraftResult<true> {
  let resolved: ResolvedServiceGigValidationContext | null = null
  if (content.categoryKey !== null) {
    try {
      resolved = dependencies.resolveValidationContext({
        releaseRefs,
        categoryKey: content.categoryKey,
        environment: context.environment,
        pricingPolicyVersion: context.pricingPolicy?.version ?? null,
      })
    } catch {
      return failure("FEATURE_UNAVAILABLE")
    }
  }

  const result = validateGovernedDraftContent(content, resolved, {
    pricingPolicy: context.pricingPolicy,
    pricingScope: { providerProfileId },
    validateCommercialContent,
  })
  return result.ok ? success(true) : failure("VALIDATION_FAILED")
}

function claimIdentity(
  record: ServiceIdempotencyRecord
): ServiceIdempotencyClaimIdentity {
  return Object.freeze({
    recordId: record.recordId,
    actorUserId: record.actorUserId,
    operation: record.operation,
    targetScopeDigest: record.targetScopeDigest,
    keyFingerprint: record.keyFingerprint,
    requestDigest: record.requestDigest,
    reservedResourceId: record.reservedResourceId,
    retentionPolicyVersion: record.retentionPolicyVersion,
  })
}

function isExactOwnedHead(
  head: ServiceGigHeadRecord,
  scope: ServiceGigOwnerScope,
  expectedServiceId?: string
): boolean {
  if (
    head.ownerUserId !== scope.ownerUserId ||
    head.providerProfileId !== scope.providerProfileId ||
    (expectedServiceId !== undefined && head.serviceId !== expectedServiceId)
  ) {
    return false
  }
  try {
    return (
      parseLowercaseUuid(head.serviceId, "Service Gig repository serviceId") ===
      head.serviceId
    )
  } catch {
    return false
  }
}

function hasAuthorizedStoredReleaseRefs(
  head: ServiceGigHeadRecord,
  dependencies: PrivateServiceDraftDependencies
): boolean {
  try {
    dependencies.assertStoredReleaseRefs(head.releaseRefs)
    return true
  } catch {
    return false
  }
}

async function replayCompleted(
  context: PrivateServiceDraftContext,
  scope: ServiceGigOwnerScope,
  record: ServiceIdempotencyRecord,
  dependencies: PrivateServiceDraftDependencies
): Promise<PrivateServiceDraftResult<ServiceGigOwnerDraftDto>> {
  const reference = record.safeResponseRef
  if (
    reference === null ||
    reference.resourceType !== "service_gig" ||
    reference.resourceId !== record.reservedResourceId ||
    reference.resourceVersion === null
  ) {
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }

  let read
  try {
    read = await dependencies.serviceGigs.findOwnedHead(
      context.repositoryContext,
      scope,
      record.reservedResourceId
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!read.ok) return failure(mapRepositoryFailure(read.code))
  if (
    !read.value ||
    !isExactOwnedHead(read.value, scope, record.reservedResourceId) ||
    read.value.version < reference.resourceVersion ||
    !hasAuthorizedStoredReleaseRefs(read.value, dependencies)
  ) {
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }
  return success(mapServiceGigOwnerDraftDto(read.value), {
    statusCode: reference.statusCode,
    idempotent: true,
  })
}

function replayFailure(
  record: ServiceIdempotencyRecord
): PrivateServiceDraftResult<never> {
  const status = record.safeResponseRef?.statusCode
  if (status === 404) return failure("RESOURCE_NOT_FOUND")
  if (status === 409) return failure("VERSION_CONFLICT")
  if (status === 422) return failure("VALIDATION_FAILED")
  if (status === 403) return failure("AUTHORIZATION_DENIED")
  return failure("DEPENDENCY_UNAVAILABLE")
}

async function claimCommand(
  context: PrivateServiceDraftContext,
  dependencies: PrivateServiceDraftDependencies,
  input: Readonly<{
    recordId: string
    operation: string
    targetScopeDigest: string
    keyFingerprint: string
    requestDigest: string
    reservedResourceId: string
    retentionPolicyVersion: string
    scope: ServiceGigOwnerScope
  }>
): Promise<
  | PrivateServiceDraftResult<ServiceGigOwnerDraftDto>
  | Readonly<{ ok: true; commandClaim: CommandClaim }>
> {
  let claimed
  try {
    claimed = await dependencies.idempotency.claim(context.repositoryContext, {
      recordId: input.recordId,
      actorUserId: context.principal.userId,
      operation: input.operation,
      targetScopeDigest: input.targetScopeDigest,
      keyFingerprint: input.keyFingerprint,
      requestDigest: input.requestDigest,
      reservedResourceId: input.reservedResourceId,
      retentionPolicyVersion: input.retentionPolicyVersion,
    })
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!claimed.ok) {
    return failure(
      claimed.code === "IDEMPOTENCY_CONFLICT"
        ? "IDEMPOTENCY_CONFLICT"
        : claimed.code === "UNCERTAIN_WRITE"
          ? "WRITE_OUTCOME_UNCERTAIN"
          : "DEPENDENCY_UNAVAILABLE"
    )
  }

  let record = claimed.value.record
  if (!claimed.value.claimed) {
    if (record.state === "COMPLETED") {
      return replayCompleted(context, input.scope, record, dependencies)
    }
    if (record.state === "IN_PROGRESS") {
      return failure("IDEMPOTENCY_OPERATION_IN_PROGRESS")
    }
    if (record.state === "UNCERTAIN_RECONCILIATION_REQUIRED") {
      return failure("WRITE_OUTCOME_UNCERTAIN")
    }
    if (record.state === "FAILED_TERMINAL") {
      return replayFailure(record)
    }
    try {
      const reacquired =
        await dependencies.idempotency.reacquireFailedRetryable(
          context.repositoryContext,
          { claim: claimIdentity(record), expectedVersion: record.version }
        )
      if (!reacquired.ok) return failure("WRITE_OUTCOME_UNCERTAIN")
      record = reacquired.value
    } catch {
      return failure("WRITE_OUTCOME_UNCERTAIN")
    }
  }

  return Object.freeze({
    ok: true as const,
    commandClaim: Object.freeze({
      record,
      identity: claimIdentity(record),
    }),
  })
}

function repositoryFailureStatus(code: RepositoryErrorCode): number {
  if (code === "NOT_FOUND") return 404
  if (code === "FORBIDDEN") return 403
  if (code === "VALIDATION_FAILED") return 422
  if (
    code === "STATE_CONFLICT" ||
    code === "VERSION_CONFLICT" ||
    code === "IDEMPOTENCY_CONFLICT" ||
    code === "FEATURE_INACTIVE"
  ) {
    return 409
  }
  return 503
}

function retryableRepositoryFailure(code: RepositoryErrorCode): boolean {
  return code === "UNAVAILABLE" || code === "UNCERTAIN_WRITE"
}

async function recordKnownFailure(
  context: PrivateServiceDraftContext,
  dependencies: PrivateServiceDraftDependencies,
  commandClaim: CommandClaim,
  failureCode: RepositoryErrorCode,
  retention: RetentionDecisions
): Promise<boolean> {
  const retryable = retryableRepositoryFailure(failureCode)
  try {
    const result = await dependencies.idempotency.recordKnownFailure(
      context.repositoryContext,
      {
        claim: commandClaim.identity,
        expectedVersion: commandClaim.record.version,
        state: retryable ? "FAILED_RETRYABLE" : "FAILED_TERMINAL",
        safeResponseRef: {
          resourceType: "service_gig",
          resourceId: commandClaim.record.reservedResourceId,
          resourceVersion: null,
          statusCode: repositoryFailureStatus(failureCode),
        },
        terminalRetention: retryable
          ? retention.idempotencyPending
          : retention.idempotencyTerminal,
      }
    )
    return result.ok
  } catch {
    return false
  }
}

async function markUnknownCommit(
  context: PrivateServiceDraftContext,
  dependencies: PrivateServiceDraftDependencies,
  commandClaim: CommandClaim,
  trustedNow: Date
): Promise<void> {
  try {
    await dependencies.idempotency.markUnknownCommitForReconciliation(
      context.repositoryContext,
      {
        claim: commandClaim.identity,
        expectedVersion: commandClaim.record.version,
        reconcileAfter: new Date(
          trustedNow.getTime() + UNCERTAIN_RECONCILIATION_DELAY_MS
        ),
      }
    )
  } catch {
    // The outward result remains uncertain whether this mark raced a commit or
    // the reconciliation write itself was unavailable.
  }
}

async function runPersistentCommand(
  context: PrivateServiceDraftContext,
  dependencies: PrivateServiceDraftDependencies,
  input: Readonly<{
    commandClaim: CommandClaim
    auditEvent: ServiceGigAuditEventRecord
    retention: RetentionDecisions
    successStatus: 200 | 201
    trustedNow: Date
    mutate: (
      context: TransactionalRepositoryContext
    ) => Promise<RepositoryResult<ServiceGigHeadRecord>>
  }>
): Promise<PrivateServiceDraftResult<ServiceGigOwnerDraftDto>> {
  const commandContext: RepositoryContext = Object.freeze({
    ...context.repositoryContext,
    idempotencyKeyDigest: input.commandClaim.record.keyFingerprint,
  })
  let transaction: ServiceGigTransactionOutcome<ServiceGigHeadRecord>
  try {
    transaction = await dependencies.runTransaction(
      commandContext,
      async (transactionContext) => {
        const mutated = await input.mutate(transactionContext)
        if (!mutated.ok) return mutated

        const audit = await dependencies.audit.append(
          transactionContext,
          input.auditEvent
        )
        if (!audit.ok) return audit

        const completed = await dependencies.idempotency.completeInTransaction(
          transactionContext,
          {
            claim: input.commandClaim.identity,
            expectedVersion: input.commandClaim.record.version,
            safeResponseRef: {
              resourceType: "service_gig",
              resourceId: mutated.value.serviceId,
              resourceVersion: mutated.value.version,
              statusCode: input.successStatus,
            },
            terminalRetention: input.retention.idempotencyTerminal,
          }
        )
        if (!completed.ok) return completed
        return repositorySuccess(mutated.value)
      }
    )
  } catch {
    await markUnknownCommit(
      context,
      dependencies,
      input.commandClaim,
      input.trustedNow
    )
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }

  if (transaction.ok) {
    return success(mapServiceGigOwnerDraftDto(transaction.value), {
      statusCode: input.successStatus,
      idempotent: false,
    })
  }
  if (
    transaction.mayHaveCommitted ||
    transaction.code === "UNKNOWN_COMMIT_RESULT"
  ) {
    await markUnknownCommit(
      context,
      dependencies,
      input.commandClaim,
      input.trustedNow
    )
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }

  const repositoryCode = transaction.failure?.code ?? "UNAVAILABLE"
  const recorded = await recordKnownFailure(
    context,
    dependencies,
    input.commandClaim,
    repositoryCode,
    input.retention
  )
  if (!recorded) return failure("WRITE_OUTCOME_UNCERTAIN")
  return failure(mapRepositoryFailure(repositoryCode))
}

function auditPolicyVersions(
  retentionPolicyVersion: string,
  pricingApplied: boolean
): Readonly<Record<string, string>> {
  return Object.freeze({
    retention: retentionPolicyVersion,
    ...(pricingApplied ? { pricing: SERVICE_PRICING_POLICY_VERSION } : {}),
  })
}

function createAuditEvent(
  input: Readonly<{
    actionCode: "service_gig.draft.created" | "service_gig.draft.updated"
    auditEventId: string
    serviceId: string
    scope: ServiceGigOwnerScope
    context: PrivateServiceDraftContext
    keyFingerprint: string
    trustedNow: Date
    retention: ServiceRetentionEnvelope
    policyVersions: Readonly<Record<string, string>>
    fromStateCode: "DRAFT" | "REJECTED" | null
    metadata: ServiceGigAuditEventRecord["metadata"]
  }>
): ServiceGigAuditEventRecord {
  return Object.freeze({
    eventId: input.auditEventId,
    targetType: "service_gig",
    targetId: input.serviceId,
    publicationId: null,
    publicationRevision: null,
    actorType: "user",
    actorId: input.context.principal.userId,
    ownerUserId: input.scope.ownerUserId,
    providerProfileId: input.scope.providerProfileId,
    actionCode: input.actionCode,
    fromStateCode: input.fromStateCode,
    toStateCode: "DRAFT",
    reasonCode: null,
    requestId: input.context.repositoryContext.requestId,
    correlationId: input.context.repositoryContext.correlationId,
    idempotencyKeyFingerprintRef: input.keyFingerprint,
    policyVersions: input.policyVersions,
    metadata: input.metadata,
    occurredAt: input.trustedNow,
    createdAt: input.trustedNow,
    retention: input.retention,
  })
}

export async function createPrivateServiceDraft(
  context: PrivateServiceDraftContext,
  input: unknown,
  keyFingerprint: string,
  dependencies: PrivateServiceDraftDependencies
): Promise<PrivateServiceDraftResult<ServiceGigOwnerDraftDto>> {
  let trustedNow: Date
  try {
    trustedNow = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(trustedNow)) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }

  const authorized = await authorizeOwner(context, dependencies, trustedNow)
  if (!authorized.ok) return authorized

  const parsed = createServiceGigDraftInputSchema.safeParse(input)
  if (!parsed.success) return failure("VALIDATION_FAILED")

  let releaseRefs: ServiceGigReleaseRefs
  try {
    releaseRefs = parseServiceGigReleaseRefs(
      dependencies.resolvePublishedReleaseRefs(),
      "Service Gig create release refs"
    )
  } catch {
    return failure("FEATURE_UNAVAILABLE")
  }

  const structural = serviceGigDraftContentSchema.safeParse({
    ...parsed.data.content,
    fulfillmentIntent: parsed.data.content.fulfillmentIntent ?? {
      schemaVersion: 1,
      mode: "DIGITAL",
    },
    mediaUploadIds: [],
  })
  if (!structural.success) return failure("VALIDATION_FAILED")

  const retention = resolveRetentionDecisions(context, trustedNow, null)
  if (!retention.ok) return retention

  const normalized = normalizeGovernedMoney(
    structural.data,
    context,
    authorized.value.scope.providerProfileId
  )
  if (!normalized.ok) return normalized

  let proposedServiceId: string
  let recordId: string
  let auditEventId: string
  try {
    proposedServiceId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig reserved serviceId"
    )
    recordId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig idempotency recordId"
    )
    auditEventId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig audit eventId"
    )
  } catch {
    return failure("INTERNAL_ERROR")
  }

  const pricingApplied = containsGovernedMoney(normalized.value)
  const targetScopeDigest = digestCanonicalRequest({
    operation: CREATE_PRIVATE_SERVICE_DRAFT_OPERATION,
    ownerUserId: context.principal.userId,
    providerProfileId: authorized.value.scope.providerProfileId,
  })
  const requestDigest = digestCanonicalRequest({
    operation: CREATE_PRIVATE_SERVICE_DRAFT_OPERATION,
    content: normalized.value,
  })
  const claimed = await claimCommand(context, dependencies, {
    recordId,
    operation: CREATE_PRIVATE_SERVICE_DRAFT_OPERATION,
    targetScopeDigest,
    keyFingerprint,
    requestDigest,
    reservedResourceId: proposedServiceId,
    retentionPolicyVersion:
      retention.value.idempotencyPending.retentionPolicyVersion,
    scope: authorized.value.scope,
  })
  if (!("commandClaim" in claimed)) return claimed

  const serviceId = claimed.commandClaim.record.reservedResourceId
  const auditEvent = createAuditEvent({
    actionCode: "service_gig.draft.created",
    auditEventId,
    serviceId,
    scope: authorized.value.scope,
    context,
    keyFingerprint: claimed.commandClaim.record.keyFingerprint,
    trustedNow,
    retention: retention.value.audit,
    policyVersions: auditPolicyVersions(
      retention.value.audit.retentionPolicyVersion,
      pricingApplied
    ),
    fromStateCode: null,
    metadata: Object.freeze({
      draftState: "DRAFT",
      readinessState: "INCOMPLETE",
    }),
  })

  return runPersistentCommand(context, dependencies, {
    commandClaim: claimed.commandClaim,
    auditEvent,
    retention: retention.value,
    successStatus: 201,
    trustedNow,
    mutate: (transactionContext) =>
      dependencies.serviceGigs.insertDraft(transactionContext, {
        serviceId,
        ownerUserId: authorized.value.scope.ownerUserId,
        providerProfileId: authorized.value.scope.providerProfileId,
        createIdempotencyKeyDigest: claimed.commandClaim.record.keyFingerprint,
        content: normalized.value,
        releaseRefs,
        draftState: "DRAFT",
        readinessState: "INCOMPLETE",
        moderationState: "NOT_SUBMITTED",
        visibilityState: "UNPUBLISHED",
        adminSuppressionState: "NONE",
        readiness: null,
        activePublicationId: null,
        pendingPublicationId: null,
        pendingModerationCaseId: null,
        lastPublicationRevision: 0,
        moderationSubmittedAt: null,
        activeCategoryKey: null,
        activeSkillIds: Object.freeze([]),
        activeCurrencyCode: null,
        activeStartingPriceMinor: null,
        activePublishedAt: null,
        retention: retention.value.head,
      }),
  })
}

export async function listPrivateServiceDrafts(
  context: PrivateServiceDraftContext,
  input: ListPrivateServiceDraftsInput,
  dependencies: PrivateServiceDraftDependencies
): Promise<PrivateServiceDraftResult<ListPrivateServiceDraftsValue>> {
  let evaluatedAt: Date
  try {
    evaluatedAt = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (
    !validTrustedTime(evaluatedAt) ||
    !Number.isSafeInteger(input.limit) ||
    input.limit < 1 ||
    input.limit > 49
  ) {
    return failure("VALIDATION_FAILED")
  }
  const authorized = await authorizeOwner(context, dependencies, evaluatedAt)
  if (!authorized.ok) return authorized

  let listed
  try {
    listed = await dependencies.serviceGigs.listOwnedHeads(
      context.repositoryContext,
      {
        scope: authorized.value.scope,
        draftState: input.draftState,
        ...(input.cursor ? { cursor: input.cursor } : {}),
        limit: input.limit + 1,
      }
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!listed.ok) return failure(mapRepositoryFailure(listed.code))
  if (
    listed.value.some(
      (head) =>
        !isExactOwnedHead(head, authorized.value.scope) ||
        head.draftState !== input.draftState
    )
  ) {
    return failure("INTERNAL_ERROR")
  }
  if (
    listed.value.some(
      (head) => !hasAuthorizedStoredReleaseRefs(head, dependencies)
    )
  ) {
    return failure("FEATURE_UNAVAILABLE")
  }

  const hasMore = listed.value.length > input.limit
  const page = listed.value.slice(0, input.limit)
  const last = hasMore ? page.at(-1) : undefined
  return success(
    Object.freeze({
      items: Object.freeze(page.map(mapServiceGigOwnerDraftSummaryDto)),
      hasMore,
      nextPosition: last
        ? Object.freeze({
            updatedAt: new Date(last.updatedAt.getTime()),
            serviceId: last.serviceId,
          })
        : null,
    })
  )
}

export async function readPrivateServiceDraft(
  context: PrivateServiceDraftContext,
  serviceId: string,
  dependencies: PrivateServiceDraftDependencies
): Promise<PrivateServiceDraftResult<ServiceGigOwnerDraftDto>> {
  let evaluatedAt: Date
  try {
    evaluatedAt = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(evaluatedAt)) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  const authorized = await authorizeOwner(context, dependencies, evaluatedAt)
  if (!authorized.ok) return authorized

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service Gig owner detail serviceId"
    )
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }

  let read
  try {
    read = await dependencies.serviceGigs.findOwnedHead(
      context.repositoryContext,
      authorized.value.scope,
      parsedServiceId
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!read.ok) return failure(mapRepositoryFailure(read.code))
  if (
    !read.value ||
    !isExactOwnedHead(read.value, authorized.value.scope, parsedServiceId)
  ) {
    return failure("RESOURCE_NOT_FOUND")
  }
  if (!hasAuthorizedStoredReleaseRefs(read.value, dependencies)) {
    return failure("FEATURE_UNAVAILABLE")
  }
  return success(mapServiceGigOwnerDraftDto(read.value))
}

export async function updatePrivateServiceDraft(
  context: PrivateServiceDraftContext,
  serviceId: string,
  input: unknown,
  keyFingerprint: string,
  dependencies: PrivateServiceDraftDependencies
): Promise<PrivateServiceDraftResult<ServiceGigOwnerDraftDto>> {
  let trustedNow: Date
  try {
    trustedNow = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(trustedNow)) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  const authorized = await authorizeOwner(context, dependencies, trustedNow)
  if (!authorized.ok) return authorized

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service Gig update serviceId"
    )
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }
  const parsed = updateServiceGigDraftPatchSchema.safeParse(input)
  if (!parsed.success) return failure("VALIDATION_FAILED")
  if (parsed.data.patch.mediaUploadIds !== undefined) {
    return failure("VALIDATION_FAILED")
  }

  let currentResult
  try {
    currentResult = await dependencies.serviceGigs.findOwnedHead(
      context.repositoryContext,
      authorized.value.scope,
      parsedServiceId
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!currentResult.ok) {
    return failure(mapRepositoryFailure(currentResult.code))
  }
  const current = currentResult.value
  if (
    !current ||
    !isExactOwnedHead(current, authorized.value.scope, parsedServiceId)
  ) {
    return failure("RESOURCE_NOT_FOUND")
  }
  if (!hasAuthorizedStoredReleaseRefs(current, dependencies)) {
    return failure("FEATURE_UNAVAILABLE")
  }

  const merged = serviceGigDraftContentSchema.safeParse({
    ...current.content,
    ...parsed.data.patch,
  })
  if (!merged.success) return failure("VALIDATION_FAILED")

  const retention = resolveRetentionDecisions(context, trustedNow, current)
  if (!retention.ok) return retention

  const patchCarriesMoney =
    (parsed.data.patch.packages?.length ?? 0) > 0 ||
    (parsed.data.patch.extras?.length ?? 0) > 0 ||
    (parsed.data.patch.packageMode !== undefined &&
      containsGovernedMoney(merged.data))
  const normalized = patchCarriesMoney
    ? normalizeGovernedMoney(
        merged.data,
        context,
        authorized.value.scope.providerProfileId
      )
    : success(merged.data)
  if (!normalized.ok) return normalized

  // Governed-identifier authority. This runs after money normalization so the
  // domain validators see canonical amounts, and before the durable
  // idempotency claim so invalid content produces no record, no audit event
  // and no write of any kind.
  const governed = validateGovernedDraftContentForOwner(
    normalized.value,
    context,
    dependencies,
    current.releaseRefs,
    authorized.value.scope.providerProfileId,
    patchCarriesMoney
  )
  if (!governed.ok) return governed

  let recordId: string
  let auditEventId: string
  try {
    recordId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig update idempotency recordId"
    )
    auditEventId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig update audit eventId"
    )
  } catch {
    return failure("INTERNAL_ERROR")
  }

  const targetScopeDigest = digestCanonicalRequest({
    operation: UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION,
    ownerUserId: context.principal.userId,
    providerProfileId: authorized.value.scope.providerProfileId,
    serviceId: parsedServiceId,
  })
  const requestDigest = digestCanonicalRequest({
    operation: UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION,
    serviceId: parsedServiceId,
    expectedVersion: parsed.data.expectedVersion,
    patch: parsed.data.patch,
  })
  const claimed = await claimCommand(context, dependencies, {
    recordId,
    operation: UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION,
    targetScopeDigest,
    keyFingerprint,
    requestDigest,
    reservedResourceId: parsedServiceId,
    retentionPolicyVersion:
      retention.value.idempotencyPending.retentionPolicyVersion,
    scope: authorized.value.scope,
  })
  if (!("commandClaim" in claimed)) return claimed

  const nextReadinessState =
    current.readinessState === "READY" ? "STALE" : "INCOMPLETE"
  const auditFromState =
    current.draftState === "DRAFT" || current.draftState === "REJECTED"
      ? current.draftState
      : null
  const changedFieldNames = Object.freeze(
    Object.keys(parsed.data.patch)
      .map(
        (fieldName) =>
          SERVICE_GIG_CONTENT_AUDIT_FIELD_NAMES[
            fieldName as keyof ServiceGigDraftContent
          ]
      )
      .sort((left, right) => left.localeCompare(right))
  )
  const auditEvent = createAuditEvent({
    actionCode: "service_gig.draft.updated",
    auditEventId,
    serviceId: parsedServiceId,
    scope: authorized.value.scope,
    context,
    keyFingerprint: claimed.commandClaim.record.keyFingerprint,
    trustedNow,
    retention: retention.value.audit,
    policyVersions: auditPolicyVersions(
      retention.value.audit.retentionPolicyVersion,
      patchCarriesMoney
    ),
    fromStateCode: auditFromState,
    metadata: Object.freeze({
      priorVersion: current.version,
      nextVersion: current.version + 1,
      changedFieldNames,
    }),
  })

  return runPersistentCommand(context, dependencies, {
    commandClaim: claimed.commandClaim,
    auditEvent,
    retention: retention.value,
    successStatus: 200,
    trustedNow,
    mutate: (transactionContext) =>
      dependencies.serviceGigs.replaceOwnedContentCas(transactionContext, {
        scope: authorized.value.scope,
        serviceId: parsedServiceId,
        expectedVersion: parsed.data.expectedVersion,
        allowedDraftStates: Object.freeze(["DRAFT", "REJECTED"]),
        nextReadinessState,
        content: normalized.value,
        retention: retention.value.head,
      }),
  })
}
