import "server-only"

import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import {
  mapServiceMediaListResponse,
  type ServiceMediaListResponseDto,
  type ServiceMediaOwnerDto,
} from "@/lib/api/v1/service-media-dto"
import type { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import type { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import type { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import type {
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
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  repositorySuccess,
  type RepositoryContext,
  type RepositoryErrorCode,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UploadRepositoryHandle } from "@/lib/db/repositories/upload.repository"
import {
  attachServiceMediaInputSchema,
  detachServiceMediaInputSchema,
  reorderServiceMediaInputSchema,
} from "@/lib/domain/services/gigs/command-schemas"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import { evaluateProviderWorkspaceCapability } from "@/lib/domain/providers/capability-evaluator"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import {
  resolveServiceRetentionEnvelope,
  type ServiceRetentionEnvironment,
  type ServiceRetentionPolicySet,
} from "@/lib/domain/services/gigs/retention-policy"
import { digestReferenceSet } from "@/lib/uploads/canonical"
import type { ServiceMediaDraftBindingV1 } from "@/lib/uploads/contracts"
import { isUploadReferenceV3ForReadiness } from "@/lib/db/repositories/upload-reference-document"
import {
  deriveServiceMediaParentAuthority,
} from "@/lib/uploads/service-media-parent-authority"
import type { ServiceMediaUploadTransactionParticipant } from "@/lib/uploads/service-media-transaction-participant"
import {
  mapGovernedMediaEvidenceAdapter,
  resolveServiceMediaPrePublicationReadiness,
  validateFinalizedServiceMediaUpload,
  type ServiceMediaBindingState,
} from "@/lib/uploads/service-media-governance-evidence"

export const ATTACH_SERVICE_MEDIA_OPERATION = "service.gig.media.attach"
export const DETACH_SERVICE_MEDIA_OPERATION = "service.gig.media.detach"
export const REORDER_SERVICE_MEDIA_OPERATION = "service.gig.media.reorder"

export type ServiceMediaFailureCode =
  | "AUTHORIZATION_DENIED"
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

export type ServiceMediaResult<T> =
  | Readonly<{ ok: true; value: T; statusCode?: number; idempotent?: boolean }>
  | Readonly<{ ok: false; code: ServiceMediaFailureCode }>

export type ServiceMediaContext = Readonly<{
  principal: Pick<JnbkPrincipal, "accountState" | "userId">
  repositoryContext: RepositoryContext
  environment: ServiceRetentionEnvironment
  retentionPolicySet: ServiceRetentionPolicySet | null
}>

export type ServiceMediaTransactionRunner = <T>(
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
) => Promise<ServiceGigTransactionOutcome<T>>

export type ServiceMediaApplicationDependencies = Readonly<{
  providerProfiles: Pick<ProviderProfileRepository, "findByOwner">
  providerRestrictions: Pick<ProviderRestrictionRepository, "findByOwner">
  capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  serviceGigs: Pick<
    ServiceGigRepository,
    "findOwnedHead" | "replaceOwnedContentCas"
  >
  uploads: Pick<
    UploadRepositoryHandle,
    | "readActiveServiceMediaBindingState"
    | "readOwnerUploadRoot"
    | "readOwnerUploadDecisions"
    | "reorderUploadReferences"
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
  mediaParticipant: ServiceMediaUploadTransactionParticipant
  runTransaction: ServiceMediaTransactionRunner
  now: () => Date
  uuid: () => string
}>

function success<T>(
  value: T,
  options: Readonly<{ statusCode?: number; idempotent?: boolean }> = {}
): ServiceMediaResult<T> {
  return Object.freeze({ ok: true, value, ...options })
}

function failure(code: ServiceMediaFailureCode): ServiceMediaResult<never> {
  return Object.freeze({ ok: false, code })
}

function mapRepositoryFailure(
  code: RepositoryErrorCode
): ServiceMediaFailureCode {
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

type MediaCommandClaim = Readonly<{
  record: ServiceIdempotencyRecord
  identity: ServiceIdempotencyClaimIdentity
  terminalRetention: ServiceIdempotencyTerminalRetention
}>

function mediaClaimIdentity(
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

function resolveMediaIdempotencyRetention(
  context: ServiceMediaContext,
  trustedNow: Date
): ServiceMediaResult<Readonly<{
  pending: ServiceIdempotencyTerminalRetention
  terminal: ServiceIdempotencyTerminalRetention
}>> {
  const resolve = (clock: Date | null) =>
    resolveServiceRetentionEnvelope({
      policySet: context.retentionPolicySet,
      environment: context.environment,
      retentionClass: "service-command-idempotency",
      trustedNow,
      retentionClockAt: clock,
      legalHoldActive: false,
      requiredJurisdiction: "SA",
      requiredPurpose: "service_command_reconciliation",
    })
  const pending = resolve(null)
  const terminal = resolve(trustedNow)
  if (!pending.ok || !terminal.ok) return failure("FEATURE_UNAVAILABLE")
  return success(Object.freeze({
    pending: Object.freeze({
      retentionPolicyVersion: pending.decision.retentionPolicyVersion,
      purgeAfter: null,
    }),
    terminal: Object.freeze({
      retentionPolicyVersion: terminal.decision.retentionPolicyVersion,
      purgeAfter: terminal.decision.purgeAfter,
    }),
  }))
}

export async function claimMediaCommand(
  context: ServiceMediaContext,
  dependencies: ServiceMediaApplicationDependencies,
  input: Readonly<{
    operation: string
    service: ServiceGigHeadRecord
    keyFingerprint: string
    request: unknown
  }>
): Promise<ServiceMediaResult<MediaCommandClaim | "REPLAY">> {
  let trustedNow: Date
  let recordId: string
  try {
    trustedNow = dependencies.now()
    recordId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service media idempotency record"
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  const retention = resolveMediaIdempotencyRetention(context, trustedNow)
  if (!retention.ok) return retention
  const targetScopeDigest = digestCanonicalRequest({
    operation: input.operation,
    ownerUserId: input.service.ownerUserId,
    providerProfileId: input.service.providerProfileId,
    serviceId: input.service.serviceId,
  })
  const requestDigest = digestCanonicalRequest({
    operation: input.operation,
    serviceId: input.service.serviceId,
    request: input.request,
  })
  let claimed
  try {
    claimed = await dependencies.idempotency.claim(context.repositoryContext, {
      recordId,
      actorUserId: context.principal.userId,
      operation: input.operation,
      targetScopeDigest,
      keyFingerprint: input.keyFingerprint,
      requestDigest,
      reservedResourceId: input.service.serviceId,
      retentionPolicyVersion: retention.value.pending.retentionPolicyVersion,
    })
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!claimed.ok) return failure(mapRepositoryFailure(claimed.code))
  let record = claimed.value.record
  if (!claimed.value.claimed) {
    if (record.state === "COMPLETED") {
      const response = record.safeResponseRef
      return response?.resourceType === "service_gig" &&
        response.resourceId === input.service.serviceId &&
        response.resourceVersion !== null &&
        response.statusCode === 200
        ? success("REPLAY")
        : failure("WRITE_OUTCOME_UNCERTAIN")
    }
    if (record.state === "IN_PROGRESS") {
      return failure("IDEMPOTENCY_OPERATION_IN_PROGRESS")
    }
    if (record.state === "UNCERTAIN_RECONCILIATION_REQUIRED") {
      return failure("WRITE_OUTCOME_UNCERTAIN")
    }
    if (record.state === "FAILED_TERMINAL") {
      const status = record.safeResponseRef?.statusCode
      return failure(
        status === 404
          ? "RESOURCE_NOT_FOUND"
          : status === 403
            ? "AUTHORIZATION_DENIED"
            : status === 409
              ? "VERSION_CONFLICT"
              : "VALIDATION_FAILED"
      )
    }
    let reacquired
    try {
      reacquired = await dependencies.idempotency.reacquireFailedRetryable(
        context.repositoryContext,
        { claim: mediaClaimIdentity(record), expectedVersion: record.version }
      )
    } catch {
      return failure("WRITE_OUTCOME_UNCERTAIN")
    }
    if (!reacquired.ok) return failure("WRITE_OUTCOME_UNCERTAIN")
    record = reacquired.value
  }
  return success(Object.freeze({
    record,
    identity: mediaClaimIdentity(record),
    terminalRetention: retention.value.terminal,
  }))
}

async function settleFailedMediaCommand(
  context: ServiceMediaContext,
  dependencies: ServiceMediaApplicationDependencies,
  claim: MediaCommandClaim,
  tx: Exclude<ServiceGigTransactionOutcome<ServiceGigHeadRecord>, { ok: true }>
): Promise<ServiceMediaResult<never>> {
  if (tx.mayHaveCommitted || tx.code === "UNKNOWN_COMMIT_RESULT") {
    try {
      await dependencies.idempotency.markUnknownCommitForReconciliation(
        context.repositoryContext,
        {
          claim: claim.identity,
          expectedVersion: claim.record.version,
          reconcileAfter: new Date(dependencies.now().getTime() + 30_000),
        }
      )
    } catch {}
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }
  const code = tx.failure?.code ?? "UNAVAILABLE"
  const retryable = code === "UNAVAILABLE" || code === "UNCERTAIN_WRITE"
  try {
    const recorded = await dependencies.idempotency.recordKnownFailure(
      context.repositoryContext,
      {
        claim: claim.identity,
        expectedVersion: claim.record.version,
        state: retryable ? "FAILED_RETRYABLE" : "FAILED_TERMINAL",
        safeResponseRef: {
          resourceType: "service_gig",
          resourceId: claim.record.reservedResourceId,
          resourceVersion: null,
          statusCode: retryable ? 503 : code === "VERSION_CONFLICT" ? 409 : 422,
        },
        terminalRetention: retryable
          ? { retentionPolicyVersion: claim.record.retentionPolicyVersion, purgeAfter: null }
          : claim.terminalRetention,
      }
    )
    if (!recorded.ok) return failure("WRITE_OUTCOME_UNCERTAIN")
  } catch {
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }
  return failure(mapRepositoryFailure(code))
}

async function settlePretransactionMediaFailure(
  context: ServiceMediaContext,
  dependencies: ServiceMediaApplicationDependencies,
  claim: MediaCommandClaim,
  code: RepositoryErrorCode
): Promise<ServiceMediaResult<never>> {
  const retryable = code === "UNAVAILABLE" || code === "UNCERTAIN_WRITE"
  try {
    const recorded = await dependencies.idempotency.recordKnownFailure(
      context.repositoryContext,
      {
        claim: claim.identity,
        expectedVersion: claim.record.version,
        state: retryable ? "FAILED_RETRYABLE" : "FAILED_TERMINAL",
        safeResponseRef: {
          resourceType: "service_gig",
          resourceId: claim.record.reservedResourceId,
          resourceVersion: null,
          statusCode: retryable
            ? 503
            : code === "NOT_FOUND"
              ? 404
              : code === "FORBIDDEN"
                ? 403
                : code === "VERSION_CONFLICT" || code === "STATE_CONFLICT"
                  ? 409
                  : 422,
        },
        terminalRetention: retryable
          ? {
              retentionPolicyVersion: claim.record.retentionPolicyVersion,
              purgeAfter: null,
            }
          : claim.terminalRetention,
      }
    )
    if (!recorded.ok) return failure("WRITE_OUTCOME_UNCERTAIN")
  } catch {
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }
  return failure(mapRepositoryFailure(code))
}

function isEditableService(service: ServiceGigHeadRecord): boolean {
  return (
    (service.draftState === "DRAFT" || service.draftState === "REJECTED") &&
    service.pendingPublicationId === null &&
    service.retention.deletionState === "active" &&
    service.retention.deletedAt === null &&
    service.adminSuppressionState === "NONE"
  )
}

async function authorizeOwner(
  context: ServiceMediaContext,
  dependencies: ServiceMediaApplicationDependencies
): Promise<ServiceMediaResult<Readonly<{ scope: ServiceGigOwnerScope }>>> {
  if (
    context.principal.accountState !== "enabled" ||
    context.repositoryContext.actorUserId !== context.principal.userId
  ) {
    return failure("AUTHORIZATION_DENIED")
  }
  let evaluatedAt: Date
  try {
    evaluatedAt = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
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
  if (!grant.value) return failure("AUTHORIZATION_DENIED")

  let profileResult
  try {
    profileResult = await dependencies.providerProfiles.findByOwner(
      context.repositoryContext,
      { ownerUserId: context.principal.userId }
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!profileResult.ok || !profileResult.value) {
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

async function loadEditableService(
  context: ServiceMediaContext,
  dependencies: ServiceMediaApplicationDependencies,
  serviceId: string
): Promise<ServiceMediaResult<ServiceGigHeadRecord>> {
  const authorized = await authorizeOwner(context, dependencies)
  if (!authorized.ok) return authorized
  let read
  try {
    read = await dependencies.serviceGigs.findOwnedHead(
      context.repositoryContext,
      authorized.value.scope,
      serviceId
    )
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!read.ok) return failure(mapRepositoryFailure(read.code))
  if (!read.value) return failure("RESOURCE_NOT_FOUND")
  if (!isEditableService(read.value)) return failure("RESOURCE_STATE_INVALID")
  return success(read.value)
}

async function loadBindingContext(
  context: ServiceMediaContext,
  dependencies: ServiceMediaApplicationDependencies,
  service: ServiceGigHeadRecord
) {
  const parentAuthority = deriveServiceMediaParentAuthority({
    serviceId: service.serviceId,
    ownerUserId: service.ownerUserId,
    providerProfileId: service.providerProfileId,
    createIdempotencyKeyDigest: service.createIdempotencyKeyDigest,
  })
  const bindingState = await dependencies.uploads.readActiveServiceMediaBindingState(
    context.repositoryContext,
    {
      serviceId: service.serviceId,
      parentVersion: parentAuthority.parentVersion,
    }
  )
  if (!bindingState.ok) {
    return failure(mapRepositoryFailure(bindingState.code))
  }
  return success(
    Object.freeze({
      parentAuthority,
      bindingState: bindingState.value,
    })
  )
}

async function digestActiveBindingReferences(
  context: TransactionalRepositoryContext,
  dependencies: ServiceMediaApplicationDependencies,
  service: ServiceGigHeadRecord
): Promise<RepositoryResult<string>> {
  const parentAuthority = deriveServiceMediaParentAuthority({
    serviceId: service.serviceId,
    ownerUserId: service.ownerUserId,
    providerProfileId: service.providerProfileId,
    createIdempotencyKeyDigest: service.createIdempotencyKeyDigest,
  })
  const bindingState = await dependencies.uploads.readActiveServiceMediaBindingState(
    context,
    {
      serviceId: service.serviceId,
      parentVersion: parentAuthority.parentVersion,
    }
  )
  if (!bindingState.ok) return bindingState
  return repositorySuccess(
    digestReferenceSet(bindingState.value.map((state) => state.reference))
  )
}

function bindingStateMatchesService(
  service: ServiceGigHeadRecord,
  bindingState: readonly Readonly<{
    reference: Readonly<{ displayOrder: number | null }>
    upload: Readonly<{ uploadId: string }>
  }>[]
): boolean {
  const ordered = [...bindingState].sort(
    (left, right) => left.reference.displayOrder! - right.reference.displayOrder!
  )
  return (
    ordered.length === service.content.mediaUploadIds.length &&
    ordered.every(
      (state, position) =>
        state.reference.displayOrder === position &&
        state.upload.uploadId === service.content.mediaUploadIds[position]
    )
  )
}

function mapOwnerDto(
  binding: ServiceMediaBindingState,
  evidenceReady: boolean
): ServiceMediaOwnerDto {
  return Object.freeze({
    mediaId: binding.uploadId,
    position: binding.displayOrder,
    ...(binding.altText === null ? {} : { altText: binding.altText }),
    state: evidenceReady ? "READY" : "UNAVAILABLE",
    width: null,
    height: null,
    aspectRatio: null,
    displayReference: null,
  })
}

export async function listServiceMedia(
  context: ServiceMediaContext,
  serviceIdInput: string,
  dependencies: ServiceMediaApplicationDependencies
): Promise<ServiceMediaResult<ServiceMediaListResponseDto>> {
  let serviceId: string
  try {
    serviceId = parseLowercaseUuid(serviceIdInput, "Service media serviceId")
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }
  const serviceResult = await loadEditableService(
    context,
    dependencies,
    serviceId
  )
  if (!serviceResult.ok) return serviceResult
  const service = serviceResult.value
  const loaded = await loadBindingContext(context, dependencies, service)
  if (!loaded.ok) return loaded

  const bindings: ServiceMediaBindingState[] = []
  const dtoBindings: ServiceMediaBindingState[] = []
  let legacyReferenceCount = 0
  const uploadsById = new Map()
  const decisionsByUploadId = new Map()
  for (const state of loaded.value.bindingState) {
    const baseBinding = Object.freeze({
      referenceId: state.reference.referenceId,
      uploadId: state.upload.uploadId,
      displayOrder: state.reference.displayOrder!,
      altText: state.reference.altText,
      binding: Object.freeze({
        sourceManifestDigest: state.reference.sourceManifestDigest ?? "0".repeat(64),
        governanceEpoch: state.reference.governanceEpoch!,
        governanceSealDigest: state.reference.governanceSealDigest ?? "0".repeat(64),
        targetSetDigest: state.reference.targetSetDigest ?? "0".repeat(64),
      }),
      referenceVersion: state.reference.version,
    })
    dtoBindings.push(baseBinding)
    if (!isUploadReferenceV3ForReadiness(state.reference)) {
      legacyReferenceCount += 1
      continue
    }
    const decisions = await dependencies.uploads.readOwnerUploadDecisions(
      context.repositoryContext,
      state.upload.uploadId
    )
    if (!decisions.ok) return failure(mapRepositoryFailure(decisions.code))
    uploadsById.set(state.upload.uploadId, state.upload)
    decisionsByUploadId.set(state.upload.uploadId, decisions.value)
    bindings.push(baseBinding)
  }
  const readiness = resolveServiceMediaPrePublicationReadiness({
    serviceId: service.serviceId,
    sourceServiceVersion: service.version,
    parentAuthorityDigest: loaded.value.parentAuthority.authorityDigest,
    bindings,
    uploadsById,
    decisionsByUploadId,
    legacyReferenceCount,
  })
  const evidenceReadyByUpload = new Map(
    readiness.state === "PRE_PUBLICATION_MEDIA_READY"
      ? readiness.orderedEvidence.map((item) => [item.uploadId, true] as const)
      : []
  )
  const items = dtoBindings
    .sort((left, right) => left.displayOrder - right.displayOrder)
    .map((binding) =>
      mapOwnerDto(binding, evidenceReadyByUpload.has(binding.uploadId))
    )
  return success(
    mapServiceMediaListResponse({
      serviceId: service.serviceId,
      serviceVersion: service.version,
      items,
      readiness,
    })
  )
}

export async function attachServiceMedia(
  context: ServiceMediaContext,
  serviceIdInput: string,
  body: unknown,
  keyFingerprint: string,
  dependencies: ServiceMediaApplicationDependencies
): Promise<ServiceMediaResult<ServiceMediaListResponseDto>> {
  const parsed = attachServiceMediaInputSchema.safeParse(body)
  if (!parsed.success) return failure("VALIDATION_FAILED")
  let serviceId: string
  try {
    serviceId = parseLowercaseUuid(serviceIdInput, "Service media serviceId")
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }
  const serviceResult = await loadEditableService(
    context,
    dependencies,
    serviceId
  )
  if (!serviceResult.ok) return serviceResult
  const service = serviceResult.value
  const command = await claimMediaCommand(context, dependencies, {
    operation: ATTACH_SERVICE_MEDIA_OPERATION,
    service,
    keyFingerprint,
    request: parsed.data,
  })
  if (!command.ok) return command
  if (command.value === "REPLAY") {
    const replay = await listServiceMedia(context, serviceId, dependencies)
    return replay.ok ? success(replay.value, { idempotent: true }) : replay
  }
  const commandClaim = command.value
  if (service.version !== parsed.data.expectedServiceVersion) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "VERSION_CONFLICT"
    )
  }
  const loaded = await loadBindingContext(context, dependencies, service)
  if (!loaded.ok) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "UNAVAILABLE"
    )
  }
  if (!bindingStateMatchesService(service, loaded.value.bindingState)) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "STATE_CONFLICT"
    )
  }
  if (loaded.value.bindingState.length >= 10) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "VALIDATION_FAILED"
    )
  }
  if (
    loaded.value.bindingState.some(
      (state) => state.upload.uploadId === parsed.data.uploadId
    )
  ) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "VALIDATION_FAILED"
    )
  }
  const upload = await dependencies.uploads.readOwnerUploadRoot(
    context.repositoryContext,
    parsed.data.uploadId
  )
  if (!upload.ok) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, upload.code
    )
  }
  if (parsed.data.position > loaded.value.bindingState.length) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "VALIDATION_FAILED"
    )
  }
  if (!upload.value) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "VALIDATION_FAILED"
    )
  }
  const decisions = await dependencies.uploads.readOwnerUploadDecisions(
    context.repositoryContext,
    parsed.data.uploadId
  )
  if (!decisions.ok) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, decisions.code
    )
  }
  const validated = validateFinalizedServiceMediaUpload({
    upload: upload.value,
    decisions: decisions.value,
  })
  if (!validated.ok) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "STATE_CONFLICT"
    )
  }

  const nextIds = [...service.content.mediaUploadIds]
  nextIds.splice(parsed.data.position, 0, parsed.data.uploadId)
  const activeBindings: ServiceMediaDraftBindingV1[] = nextIds.map(
    (uploadId, displayOrder) => {
      const existing = loaded.value.bindingState.find(
        (state) => state.upload.uploadId === uploadId
      )
      return Object.freeze({
        uploadId,
        governanceEpoch:
          uploadId === parsed.data.uploadId
            ? validated.bindingEvidence.governanceEpoch
            : existing!.reference.governanceEpoch!,
        displayOrder,
        ...(uploadId === parsed.data.uploadId && parsed.data.altText
          ? { altText: parsed.data.altText }
          : existing?.reference.altText
            ? { altText: existing.reference.altText }
            : {}),
      })
    }
  )
  const reorderItems = loaded.value.bindingState.flatMap((state) => {
    const displayOrder = nextIds.indexOf(state.upload.uploadId)
    if (displayOrder === state.reference.displayOrder) return []
    return [Object.freeze({
      referenceId: state.reference.referenceId,
      uploadId: state.upload.uploadId,
      expectedReferenceVersion: state.reference.version,
      expectedUploadVersion: state.upload.version,
      displayOrder,
      idempotencyKey: `${keyFingerprint}:${state.upload.uploadId}`,
    })]
  })

  const tx = await dependencies.runTransaction(
    context.repositoryContext,
    async (transactionContext) => {
      const beforeDigest = await digestActiveBindingReferences(
        transactionContext,
        dependencies,
        service
      )
      if (!beforeDigest.ok) return beforeDigest
      const binding = await dependencies.mediaParticipant.applyDraftBindingDelta(
        transactionContext,
        {
          service,
          expectedServiceVersion: parsed.data.expectedServiceVersion,
          attach: [
            Object.freeze({
              uploadId: parsed.data.uploadId,
              displayOrder: parsed.data.position,
              ...(parsed.data.altText ? { altText: parsed.data.altText } : {}),
              bindingEvidence: validated.bindingEvidence,
              idempotencyKey: keyFingerprint,
            }),
          ],
          detach: [],
          reorder: reorderItems,
          activeBindings,
        }
      )
      if (!binding.ok) return binding
      const afterDigest = await digestActiveBindingReferences(
        transactionContext,
        dependencies,
        service
      )
      if (!afterDigest.ok) return afterDigest
      const replaced = await dependencies.serviceGigs.replaceOwnedContentCas(
        transactionContext,
        {
          scope: {
            ownerUserId: service.ownerUserId,
            providerProfileId: service.providerProfileId,
          },
          serviceId: service.serviceId,
          expectedVersion: parsed.data.expectedServiceVersion,
          allowedDraftStates: Object.freeze(["DRAFT", "REJECTED"]),
          nextReadinessState:
            service.readinessState === "READY" ? "STALE" : "INCOMPLETE",
          content: Object.freeze({
            ...service.content,
            mediaUploadIds: nextIds,
          }),
          retention: service.retention,
        }
      )
      if (!replaced.ok) return replaced
      const trustedNow = dependencies.now()
      const audit = await dependencies.audit.append(transactionContext, {
        eventId: dependencies.uuid(),
        targetType: "service_gig",
        targetId: service.serviceId,
        publicationId: null,
        publicationRevision: null,
        actorType: "user",
        actorId: context.principal.userId,
        ownerUserId: service.ownerUserId,
        providerProfileId: service.providerProfileId,
        actionCode: "service_gig.media_binding.changed",
        reasonCode: "OWNER_MEDIA_ATTACH",
        fromStateCode: service.draftState,
        toStateCode: service.draftState,
        requestId: context.repositoryContext.requestId,
        correlationId: context.repositoryContext.correlationId,
        idempotencyKeyFingerprintRef: keyFingerprint,
        policyVersions: Object.freeze({
          retention: service.retention.retentionPolicyVersion,
        }),
        metadata: Object.freeze({
          mutationKind: "attach",
          addedUploadIds: [parsed.data.uploadId],
          addedUploadVersions: [upload.value!.version + 1],
          removedUploadIds: [],
          removedUploadVersions: [],
          beforeOrderedSetDigest: beforeDigest.value,
          afterOrderedSetDigest: afterDigest.value,
        }),
        occurredAt: trustedNow,
        createdAt: trustedNow,
        retention: service.retention,
      })
      if (!audit.ok) return audit
      const completed = await dependencies.idempotency.completeInTransaction(
        transactionContext,
        {
          claim: commandClaim.identity,
          expectedVersion: commandClaim.record.version,
          safeResponseRef: {
            resourceType: "service_gig",
            resourceId: service.serviceId,
            resourceVersion: replaced.value.version,
            statusCode: 200,
          },
          terminalRetention: commandClaim.terminalRetention,
        }
      )
      if (!completed.ok) return completed
      return repositorySuccess(replaced.value)
    }
  )
  if (!tx.ok) {
    return settleFailedMediaCommand(
      context,
      dependencies,
      commandClaim,
      tx
    )
  }
  return listServiceMedia(context, serviceId, dependencies)
}

export async function detachServiceMedia(
  context: ServiceMediaContext,
  serviceIdInput: string,
  uploadIdInput: string,
  body: unknown,
  keyFingerprint: string,
  dependencies: ServiceMediaApplicationDependencies
): Promise<ServiceMediaResult<ServiceMediaListResponseDto>> {
  const parsed = detachServiceMediaInputSchema.safeParse(body)
  if (!parsed.success) return failure("VALIDATION_FAILED")
  let serviceId: string
  let uploadId: string
  try {
    serviceId = parseLowercaseUuid(serviceIdInput, "Service media serviceId")
    uploadId = parseLowercaseUuid(uploadIdInput, "Service media uploadId")
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }
  const serviceResult = await loadEditableService(
    context,
    dependencies,
    serviceId
  )
  if (!serviceResult.ok) return serviceResult
  const service = serviceResult.value
  const command = await claimMediaCommand(context, dependencies, {
    operation: DETACH_SERVICE_MEDIA_OPERATION,
    service,
    keyFingerprint,
    request: { ...parsed.data, uploadId },
  })
  if (!command.ok) return command
  if (command.value === "REPLAY") {
    const replay = await listServiceMedia(context, serviceId, dependencies)
    return replay.ok ? success(replay.value, { idempotent: true }) : replay
  }
  const commandClaim = command.value
  if (service.version !== parsed.data.expectedServiceVersion) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "VERSION_CONFLICT"
    )
  }
  const loaded = await loadBindingContext(context, dependencies, service)
  if (!loaded.ok) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "UNAVAILABLE"
    )
  }
  if (!bindingStateMatchesService(service, loaded.value.bindingState)) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "STATE_CONFLICT"
    )
  }
  const target = loaded.value.bindingState.find(
    (state) => state.upload.uploadId === uploadId
  )
  if (!target) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "NOT_FOUND"
    )
  }
  const nextIds = service.content.mediaUploadIds.filter((id) => id !== uploadId)
  const activeBindings = loaded.value.bindingState
    .filter((state) => state.upload.uploadId !== uploadId)
    .map((state, displayOrder) =>
      Object.freeze({
        uploadId: state.upload.uploadId,
        governanceEpoch: state.reference.governanceEpoch!,
        displayOrder,
        ...(state.reference.altText ? { altText: state.reference.altText } : {}),
      })
    )
  const reorderItems = loaded.value.bindingState
    .filter((state) => state.upload.uploadId !== uploadId)
    .flatMap((state) => {
      const displayOrder = nextIds.indexOf(state.upload.uploadId)
      if (displayOrder === state.reference.displayOrder) return []
      return [Object.freeze({
        referenceId: state.reference.referenceId,
        uploadId: state.upload.uploadId,
        expectedReferenceVersion: state.reference.version,
        expectedUploadVersion: state.upload.version,
        displayOrder,
        idempotencyKey: `${keyFingerprint}:${state.upload.uploadId}`,
      })]
    })

  const tx = await dependencies.runTransaction(
    context.repositoryContext,
    async (transactionContext) => {
      const beforeDigest = await digestActiveBindingReferences(
        transactionContext,
        dependencies,
        service
      )
      if (!beforeDigest.ok) return beforeDigest
      const binding = await dependencies.mediaParticipant.applyDraftBindingDelta(
        transactionContext,
        {
          service,
          expectedServiceVersion: parsed.data.expectedServiceVersion,
          attach: [],
          detach: [
            Object.freeze({
              referenceId: target.reference.referenceId,
              expectedReferenceVersion: target.reference.version,
              idempotencyKey: keyFingerprint,
            }),
          ],
          reorder: reorderItems,
          activeBindings,
        }
      )
      if (!binding.ok) return binding
      const afterDigest = await digestActiveBindingReferences(
        transactionContext,
        dependencies,
        service
      )
      if (!afterDigest.ok) return afterDigest
      const replaced = await dependencies.serviceGigs.replaceOwnedContentCas(
        transactionContext,
        {
          scope: {
            ownerUserId: service.ownerUserId,
            providerProfileId: service.providerProfileId,
          },
          serviceId: service.serviceId,
          expectedVersion: parsed.data.expectedServiceVersion,
          allowedDraftStates: Object.freeze(["DRAFT", "REJECTED"]),
          nextReadinessState:
            service.readinessState === "READY" ? "STALE" : "INCOMPLETE",
          content: Object.freeze({
            ...service.content,
            mediaUploadIds: nextIds,
          }),
          retention: service.retention,
        }
      )
      if (!replaced.ok) return replaced
      const trustedNow = dependencies.now()
      const audit = await dependencies.audit.append(transactionContext, {
        eventId: dependencies.uuid(),
        targetType: "service_gig",
        targetId: service.serviceId,
        publicationId: null,
        publicationRevision: null,
        actorType: "user",
        actorId: context.principal.userId,
        ownerUserId: service.ownerUserId,
        providerProfileId: service.providerProfileId,
        actionCode: "service_gig.media_binding.changed",
        reasonCode: "OWNER_MEDIA_DETACH",
        fromStateCode: service.draftState,
        toStateCode: service.draftState,
        requestId: context.repositoryContext.requestId,
        correlationId: context.repositoryContext.correlationId,
        idempotencyKeyFingerprintRef: keyFingerprint,
        policyVersions: Object.freeze({
          retention: service.retention.retentionPolicyVersion,
        }),
        metadata: Object.freeze({
          mutationKind: "detach",
          addedUploadIds: [],
          addedUploadVersions: [],
          removedUploadIds: [uploadId],
          removedUploadVersions: [target.upload.version],
          beforeOrderedSetDigest: beforeDigest.value,
          afterOrderedSetDigest: afterDigest.value,
        }),
        occurredAt: trustedNow,
        createdAt: trustedNow,
        retention: service.retention,
      })
      if (!audit.ok) return audit
      const completed = await dependencies.idempotency.completeInTransaction(
        transactionContext,
        {
          claim: commandClaim.identity,
          expectedVersion: commandClaim.record.version,
          safeResponseRef: {
            resourceType: "service_gig",
            resourceId: service.serviceId,
            resourceVersion: replaced.value.version,
            statusCode: 200,
          },
          terminalRetention: commandClaim.terminalRetention,
        }
      )
      if (!completed.ok) return completed
      return repositorySuccess(replaced.value)
    }
  )
  if (!tx.ok) {
    return settleFailedMediaCommand(
      context,
      dependencies,
      commandClaim,
      tx
    )
  }
  return listServiceMedia(context, serviceId, dependencies)
}

export async function reorderServiceMedia(
  context: ServiceMediaContext,
  serviceIdInput: string,
  body: unknown,
  keyFingerprint: string,
  dependencies: ServiceMediaApplicationDependencies
): Promise<ServiceMediaResult<ServiceMediaListResponseDto>> {
  const parsed = reorderServiceMediaInputSchema.safeParse(body)
  if (!parsed.success) return failure("VALIDATION_FAILED")
  let serviceId: string
  try {
    serviceId = parseLowercaseUuid(serviceIdInput, "Service media serviceId")
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }
  const serviceResult = await loadEditableService(
    context,
    dependencies,
    serviceId
  )
  if (!serviceResult.ok) return serviceResult
  const service = serviceResult.value
  const command = await claimMediaCommand(context, dependencies, {
    operation: REORDER_SERVICE_MEDIA_OPERATION,
    service,
    keyFingerprint,
    request: parsed.data,
  })
  if (!command.ok) return command
  if (command.value === "REPLAY") {
    const replay = await listServiceMedia(context, serviceId, dependencies)
    return replay.ok ? success(replay.value, { idempotent: true }) : replay
  }
  const commandClaim = command.value
  if (service.version !== parsed.data.expectedServiceVersion) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "VERSION_CONFLICT"
    )
  }
  const loaded = await loadBindingContext(context, dependencies, service)
  if (!loaded.ok) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "UNAVAILABLE"
    )
  }
  if (!bindingStateMatchesService(service, loaded.value.bindingState)) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "STATE_CONFLICT"
    )
  }
  const currentIds = loaded.value.bindingState.map(
    (state) => state.upload.uploadId
  )
  if (
    parsed.data.uploadIds.length !== currentIds.length ||
    !parsed.data.uploadIds.every((id) => currentIds.includes(id))
  ) {
    return settlePretransactionMediaFailure(
      context, dependencies, commandClaim, "VALIDATION_FAILED"
    )
  }
  const reorderItems = parsed.data.uploadIds.map((uploadId, displayOrder) => {
    const state = loaded.value.bindingState.find(
      (candidate) => candidate.upload.uploadId === uploadId
    )!
    return Object.freeze({
      referenceId: state.reference.referenceId,
      uploadId,
      expectedReferenceVersion: state.reference.version,
      expectedUploadVersion: state.upload.version,
      displayOrder,
      idempotencyKey: `${keyFingerprint}:${uploadId}`,
    })
  })
  const activeBindings = parsed.data.uploadIds.map((uploadId, displayOrder) => {
    const state = loaded.value.bindingState.find(
      (candidate) => candidate.upload.uploadId === uploadId
    )!
    return Object.freeze({
      uploadId,
      governanceEpoch: state.reference.governanceEpoch!,
      displayOrder,
      ...(state.reference.altText ? { altText: state.reference.altText } : {}),
    })
  })
  const tx = await dependencies.runTransaction(
    context.repositoryContext,
    async (transactionContext) => {
      const beforeDigest = await digestActiveBindingReferences(
        transactionContext,
        dependencies,
        service
      )
      if (!beforeDigest.ok) return beforeDigest
      const binding = await dependencies.mediaParticipant.applyDraftBindingDelta(
        transactionContext,
        {
          service,
          expectedServiceVersion: parsed.data.expectedServiceVersion,
          attach: [],
          detach: [],
          reorder: reorderItems,
          activeBindings,
        }
      )
      if (!binding.ok) return binding
      const afterDigest = await digestActiveBindingReferences(
        transactionContext,
        dependencies,
        service
      )
      if (!afterDigest.ok) return afterDigest
      const replaced = await dependencies.serviceGigs.replaceOwnedContentCas(
        transactionContext,
        {
          scope: {
            ownerUserId: service.ownerUserId,
            providerProfileId: service.providerProfileId,
          },
          serviceId: service.serviceId,
          expectedVersion: parsed.data.expectedServiceVersion,
          allowedDraftStates: Object.freeze(["DRAFT", "REJECTED"]),
          nextReadinessState:
            service.readinessState === "READY" ? "STALE" : "INCOMPLETE",
          content: Object.freeze({
            ...service.content,
            mediaUploadIds: parsed.data.uploadIds,
          }),
          retention: service.retention,
        }
      )
      if (!replaced.ok) return replaced
      const trustedNow = dependencies.now()
      const audit = await dependencies.audit.append(transactionContext, {
        eventId: dependencies.uuid(),
        targetType: "service_gig",
        targetId: service.serviceId,
        publicationId: null,
        publicationRevision: null,
        actorType: "user",
        actorId: context.principal.userId,
        ownerUserId: service.ownerUserId,
        providerProfileId: service.providerProfileId,
        actionCode: "service_gig.media_binding.changed",
        reasonCode: "OWNER_MEDIA_REORDER",
        fromStateCode: service.draftState,
        toStateCode: service.draftState,
        requestId: context.repositoryContext.requestId,
        correlationId: context.repositoryContext.correlationId,
        idempotencyKeyFingerprintRef: keyFingerprint,
        policyVersions: Object.freeze({
          retention: service.retention.retentionPolicyVersion,
        }),
        metadata: Object.freeze({
          mutationKind: "reorder",
          addedUploadIds: [],
          addedUploadVersions: [],
          removedUploadIds: [],
          removedUploadVersions: [],
          beforeOrderedSetDigest: beforeDigest.value,
          afterOrderedSetDigest: afterDigest.value,
        }),
        occurredAt: trustedNow,
        createdAt: trustedNow,
        retention: service.retention,
      })
      if (!audit.ok) return audit
      const completed = await dependencies.idempotency.completeInTransaction(
        transactionContext,
        {
          claim: commandClaim.identity,
          expectedVersion: commandClaim.record.version,
          safeResponseRef: {
            resourceType: "service_gig",
            resourceId: service.serviceId,
            resourceVersion: replaced.value.version,
            statusCode: 200,
          },
          terminalRetention: commandClaim.terminalRetention,
        }
      )
      if (!completed.ok) return completed
      return repositorySuccess(replaced.value)
    }
  )
  if (!tx.ok) {
    return settleFailedMediaCommand(
      context,
      dependencies,
      commandClaim,
      tx
    )
  }
  return listServiceMedia(context, serviceId, dependencies)
}

export { mapGovernedMediaEvidenceAdapter }
