import "server-only"

import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  mapServiceGigOwnerDraftDto,
  type ServiceGigOwnerDraftDto,
} from "@/lib/api/v1/service-gig-owner-dto"
import {
  mapServiceGigOwnerPublicationLifecycleDto,
  type ServiceGigOwnerPublicationLifecycleDto,
} from "@/lib/api/v1/service-gig-owner-publication-dto"
import type {
  ServiceGigAuditEventRecord,
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
  ServiceIdempotencyClaimIdentity,
  ServiceIdempotencyRecord,
  ServiceIdempotencyTerminalRetention,
} from "@/lib/db/repositories/service-gig-governance.repository"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import type { PersistedServicePublicationRecord } from "@/lib/db/repositories/service-publication-document"
import type { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import type { ServiceGigTransactionOutcome } from "@/lib/db/repositories/service-gig-transaction"
import {
  parseLowercaseUuid,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryErrorCode,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type {
  ServiceGigOwnerScope,
  ServiceGigRepository,
} from "@/lib/db/repositories/service-gig.repository"
import {
  archiveServiceGigInputSchema,
  pauseServiceGigInputSchema,
  resumeServiceGigInputSchema,
  startServiceGigReplacementInputSchema,
} from "@/lib/domain/services/gigs/command-schemas"
import {
  transitionServiceGigLifecycle,
  type ServiceGigLifecycleState,
  type ServiceGigTransitionRejectionCode,
} from "@/lib/domain/services/gigs/lifecycle"
import { PROVIDER_CAPABILITY_EVALUATOR_VERSION } from "@/lib/domain/providers/types"
import {
  resolveServiceRetentionEnvelope,
  type ServiceRetentionEnvironment,
  type ServiceRetentionPolicySet,
} from "@/lib/domain/services/gigs/retention-policy"
import type { PrivateServiceDraftFailureCode } from "@/lib/services/gigs/private-draft-application"
import type { PublicationFreshAuthority } from "@/lib/services/gigs/service-publication-application"
import { publicationEvidenceDigest } from "@/lib/services/gigs/service-publication-reconciliation"
import { PUBLICATION_AUTHORITY_DENIAL } from "@/lib/services/gigs/service-publication-runtime"

export const PAUSE_SERVICE_PUBLICATION_OPERATION =
  "service.gig.publication.pause"
export const RESUME_SERVICE_PUBLICATION_OPERATION =
  "service.gig.publication.resume"
export const ARCHIVE_SERVICE_GIG_OPERATION = "service.gig.archive"
export const START_SERVICE_REPLACEMENT_OPERATION =
  "service.gig.replacement.start"

const PAUSE_REASON_CODE = "owner-pause"
const RETENTION_JURISDICTION = "SA"
const DRAFT_RETENTION_PURPOSE = "provider_service_draft_authoring"
const IDEMPOTENCY_RETENTION_PURPOSE = "service_command_reconciliation"
const AUDIT_RETENTION_PURPOSE = "service_security_accountability"
const UNCERTAIN_RECONCILIATION_DELAY_MS = 60_000

export type ServiceOwnerLifecycleFailureCode =
  PrivateServiceDraftFailureCode | "SETTLEMENT_BENEFICIARY_REQUIRED"

export type ServiceOwnerLifecycleResult<T> =
  | Readonly<{
      ok: true
      value: T
      statusCode?: number
      idempotent?: boolean
    }>
  | Readonly<{ ok: false; code: ServiceOwnerLifecycleFailureCode }>

export type ServiceOwnerLifecycleContext = Readonly<{
  principal: Pick<JnbkPrincipal, "accountState" | "userId">
  repositoryContext: RepositoryContext
  environment: ServiceRetentionEnvironment
  retentionPolicySet: ServiceRetentionPolicySet | null
}>

export type ServiceOwnerLifecycleTransactionRunner = <T>(
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
) => Promise<ServiceGigTransactionOutcome<T>>

export type ServiceOwnerLifecycleDependencies = Readonly<{
  serviceGigs: Pick<
    ServiceGigRepository,
    | "findOwnedHead"
    | "transitionVisibilityByOwnerCas"
    | "archiveByOwnerCas"
    | "startReplacementByOwnerCas"
  >
  publications: Pick<
    ServicePublicationRepository,
    "findPublicationEvidence" | "findOwnedByServiceAndRevision"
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
  runTransaction: ServiceOwnerLifecycleTransactionRunner
  now: () => Date
  uuid: () => string
  authorizeEnabledOwner: (
    context: ServiceOwnerLifecycleContext,
    serviceId: string
  ) => Promise<
    ServiceOwnerLifecycleResult<
      Readonly<{ scope: ServiceGigOwnerScope; head: ServiceGigHeadRecord }>
    >
  >
  resolvePublicationAuthority: (
    context: TransactionalRepositoryContext,
    scope: ServiceGigOwnerScope,
    now: Date
  ) => Promise<RepositoryResult<PublicationFreshAuthority>>
  authorizeReplacementStart: (
    context: TransactionalRepositoryContext,
    scope: ServiceGigOwnerScope,
    now: Date
  ) => Promise<RepositoryResult<unknown>>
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

type ReplayKind = "draft" | "publication-lifecycle"

function success<T>(
  value: T,
  options: Readonly<{ statusCode?: number; idempotent?: boolean }> = {}
): ServiceOwnerLifecycleResult<T> {
  return Object.freeze({ ok: true, value, ...options })
}

function failure(
  code: ServiceOwnerLifecycleFailureCode
): ServiceOwnerLifecycleResult<never> {
  return Object.freeze({ ok: false, code })
}

function validTrustedTime(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function mapRepositoryFailure(
  code: RepositoryErrorCode,
  message?: string
): ServiceOwnerLifecycleFailureCode {
  if (
    code === "FORBIDDEN" &&
    message === PUBLICATION_AUTHORITY_DENIAL.SETTLEMENT_BENEFICIARY_REQUIRED
  ) {
    return "SETTLEMENT_BENEFICIARY_REQUIRED"
  }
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

function mapLifecycleRejection(
  code: ServiceGigTransitionRejectionCode
): ServiceOwnerLifecycleFailureCode {
  switch (code) {
    case "VERSION_CONFLICT":
      return "VERSION_CONFLICT"
    case "RESOURCE_STATE_INVALID":
      return "RESOURCE_STATE_INVALID"
    case "SETTLEMENT_BENEFICIARY_REQUIRED":
      return "SETTLEMENT_BENEFICIARY_REQUIRED"
    case "SELLER_READINESS_REQUIRED":
    case "AUTHORIZATION_DENIED":
      return "AUTHORIZATION_DENIED"
    default:
      return "RESOURCE_STATE_INVALID"
  }
}

function lifecycleStateFromHead(
  head: ServiceGigHeadRecord,
  providerEligibility: ServiceGigLifecycleState["providerEligibility"] = "ALLOWED"
): ServiceGigLifecycleState {
  return Object.freeze({
    version: head.version,
    draftState: head.draftState,
    readinessState: head.readinessState,
    moderationState: head.moderationState,
    visibilityState: head.visibilityState,
    adminSuppressionState: head.adminSuppressionState,
    providerEligibility,
  })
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
  context: ServiceOwnerLifecycleContext,
  trustedNow: Date,
  currentHead: ServiceGigHeadRecord
): ServiceOwnerLifecycleResult<RetentionDecisions> {
  const headHold = currentHead.retention.legalHold ?? inactiveLegalHold()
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

function mapReplayDto(
  head: ServiceGigHeadRecord,
  replayKind: ReplayKind
): ServiceGigOwnerDraftDto | ServiceGigOwnerPublicationLifecycleDto {
  return replayKind === "draft"
    ? mapServiceGigOwnerDraftDto(head)
    : mapServiceGigOwnerPublicationLifecycleDto(head)
}

async function replayCompleted<T extends ReplayKind>(
  context: ServiceOwnerLifecycleContext,
  scope: ServiceGigOwnerScope,
  record: ServiceIdempotencyRecord,
  dependencies: ServiceOwnerLifecycleDependencies,
  replayKind: T
): Promise<
  ServiceOwnerLifecycleResult<
    T extends "draft"
      ? ServiceGigOwnerDraftDto
      : ServiceGigOwnerPublicationLifecycleDto
  >
> {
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
    read.value.version < reference.resourceVersion
  ) {
    return failure("WRITE_OUTCOME_UNCERTAIN")
  }
  return success(mapReplayDto(read.value, replayKind), {
    statusCode: reference.statusCode,
    idempotent: true,
  }) as ServiceOwnerLifecycleResult<
    T extends "draft"
      ? ServiceGigOwnerDraftDto
      : ServiceGigOwnerPublicationLifecycleDto
  >
}

function replayFailure(
  record: ServiceIdempotencyRecord
): ServiceOwnerLifecycleResult<never> {
  const status = record.safeResponseRef?.statusCode
  if (status === 404) return failure("RESOURCE_NOT_FOUND")
  if (status === 409) return failure("VERSION_CONFLICT")
  if (status === 422) return failure("VALIDATION_FAILED")
  if (status === 403) return failure("AUTHORIZATION_DENIED")
  return failure("DEPENDENCY_UNAVAILABLE")
}

async function claimCommand<T extends ReplayKind>(
  context: ServiceOwnerLifecycleContext,
  dependencies: ServiceOwnerLifecycleDependencies,
  input: Readonly<{
    recordId: string
    operation: string
    targetScopeDigest: string
    keyFingerprint: string
    requestDigest: string
    reservedResourceId: string
    retentionPolicyVersion: string
    scope: ServiceGigOwnerScope
    replayKind: T
  }>
): Promise<
  | ServiceOwnerLifecycleResult<
      T extends "draft"
        ? ServiceGigOwnerDraftDto
        : ServiceGigOwnerPublicationLifecycleDto
    >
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
      return replayCompleted(
        context,
        input.scope,
        record,
        dependencies,
        input.replayKind
      )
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
  context: ServiceOwnerLifecycleContext,
  dependencies: ServiceOwnerLifecycleDependencies,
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

async function rejectClaimedCommand(
  context: ServiceOwnerLifecycleContext,
  dependencies: ServiceOwnerLifecycleDependencies,
  commandClaim: CommandClaim,
  retention: RetentionDecisions,
  repositoryCode: RepositoryErrorCode,
  failureCode: ServiceOwnerLifecycleFailureCode
): Promise<ServiceOwnerLifecycleResult<never>> {
  const recorded = await recordKnownFailure(
    context,
    dependencies,
    commandClaim,
    repositoryCode,
    retention
  )
  return recorded ? failure(failureCode) : failure("WRITE_OUTCOME_UNCERTAIN")
}

async function markUnknownCommit(
  context: ServiceOwnerLifecycleContext,
  dependencies: ServiceOwnerLifecycleDependencies,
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
    // Outward uncertainty is preserved when reconciliation marking races.
  }
}

async function runPersistentCommand<T extends ReplayKind>(
  context: ServiceOwnerLifecycleContext,
  dependencies: ServiceOwnerLifecycleDependencies,
  input: Readonly<{
    commandClaim: CommandClaim
    auditEvent:
      | ServiceGigAuditEventRecord
      | ((head: ServiceGigHeadRecord) => ServiceGigAuditEventRecord)
    retention: RetentionDecisions
    successStatus: 200 | 201
    trustedNow: Date
    replayKind: T
    mutate: (
      context: TransactionalRepositoryContext
    ) => Promise<RepositoryResult<ServiceGigHeadRecord>>
  }>
): Promise<
  ServiceOwnerLifecycleResult<
    T extends "draft"
      ? ServiceGigOwnerDraftDto
      : ServiceGigOwnerPublicationLifecycleDto
  >
> {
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

        const auditEvent =
          typeof input.auditEvent === "function"
            ? input.auditEvent(mutated.value)
            : input.auditEvent
        const audit = await dependencies.audit.append(
          transactionContext,
          auditEvent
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
    return success(mapReplayDto(transaction.value, input.replayKind), {
      statusCode: input.successStatus,
      idempotent: false,
    }) as ServiceOwnerLifecycleResult<
      T extends "draft"
        ? ServiceGigOwnerDraftDto
        : ServiceGigOwnerPublicationLifecycleDto
    >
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
  const repositoryMessage = transaction.failure?.message
  const recorded = await recordKnownFailure(
    context,
    dependencies,
    input.commandClaim,
    repositoryCode,
    input.retention
  )
  if (!recorded) return failure("WRITE_OUTCOME_UNCERTAIN")
  return failure(mapRepositoryFailure(repositoryCode, repositoryMessage))
}

function headTransitionMetadata(
  before: ServiceGigHeadRecord,
  after: ServiceGigHeadRecord
): ServiceGigAuditEventRecord["metadata"] {
  return Object.freeze({
    priorVersion: before.version,
    nextVersion: after.version,
    priorHeadDigest: publicationEvidenceDigest(before),
    nextHeadDigest: publicationEvidenceDigest(after),
  })
}

function createAuditEvent(
  input: Readonly<{
    actionCode: ServiceGigAuditEventRecord["actionCode"]
    auditEventId: string
    serviceId: string
    scope: ServiceGigOwnerScope
    context: ServiceOwnerLifecycleContext
    keyFingerprint: string
    trustedNow: Date
    retention: ServiceRetentionEnvelope
    policyVersions: Readonly<Record<string, string>>
    fromStateCode: string | null
    toStateCode: string | null
    reasonCode: string | null
    publicationId: string | null
    publicationRevision: number | null
    metadata: ServiceGigAuditEventRecord["metadata"]
  }>
): ServiceGigAuditEventRecord {
  return Object.freeze({
    eventId: input.auditEventId,
    targetType: "service_gig",
    targetId: input.serviceId,
    publicationId: input.publicationId,
    publicationRevision: input.publicationRevision,
    actorType: "user",
    actorId: input.context.principal.userId,
    ownerUserId: input.scope.ownerUserId,
    providerProfileId: input.scope.providerProfileId,
    actionCode: input.actionCode,
    fromStateCode: input.fromStateCode,
    toStateCode: input.toStateCode,
    reasonCode: input.reasonCode,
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

function projectedHead(
  head: ServiceGigHeadRecord,
  changes: Partial<ServiceGigHeadRecord>,
  trustedNow: Date
): ServiceGigHeadRecord {
  return Object.freeze({
    ...head,
    ...changes,
    version: head.version + 1,
    updatedAt: trustedNow,
  })
}

async function readActivePublicationEvidence(
  dependencies: ServiceOwnerLifecycleDependencies,
  tx: TransactionalRepositoryContext,
  scope: ServiceGigOwnerScope,
  head: ServiceGigHeadRecord
): Promise<
  RepositoryResult<
    Readonly<{
      hasActivePublication: boolean
      activePublicationDisposition: "ACTIVE" | undefined
      publication: PersistedServicePublicationRecord | null
    }>
  >
> {
  if (head.activePublicationId === null) {
    return repositorySuccess(
      Object.freeze({
        hasActivePublication: false,
        activePublicationDisposition: undefined,
        publication: null,
      })
    )
  }
  const read = await dependencies.publications.findPublicationEvidence(tx, {
    ownerUserId: scope.ownerUserId,
    providerProfileId: scope.providerProfileId,
    serviceId: head.serviceId,
    publicationId: head.activePublicationId,
  })
  if (!read.ok) return read
  if (!read.value) {
    return repositoryFailure(
      "UNAVAILABLE",
      "Active publication evidence is missing"
    )
  }
  if (read.value.disposition.dispositionState !== "ACTIVE") {
    return repositoryFailure(
      "STATE_CONFLICT",
      "Active publication disposition is invalid"
    )
  }
  return repositorySuccess(
    Object.freeze({
      hasActivePublication: true,
      activePublicationDisposition: "ACTIVE" as const,
      publication: read.value,
    })
  )
}

function replacementSourceInput(
  head: ServiceGigHeadRecord,
  publication: PersistedServicePublicationRecord
):
  | Readonly<{
      expectedDraftState: "SUBMITTED"
      expectedVisibilityState: "ACTIVE" | "PAUSED"
      expectedActivePublicationId: string
    }>
  | Readonly<{
      expectedDraftState: "REJECTED"
      expectedVisibilityState: "UNPUBLISHED"
      expectedActivePublicationId: null
    }>
  | Readonly<{
      expectedDraftState: "REJECTED"
      expectedVisibilityState: "ACTIVE" | "PAUSED"
      expectedActivePublicationId: string
    }>
  | null {
  if (
    head.draftState === "SUBMITTED" &&
    (head.visibilityState === "ACTIVE" || head.visibilityState === "PAUSED") &&
    head.activePublicationId !== null &&
    publication.disposition.dispositionState === "ACTIVE"
  ) {
    return Object.freeze({
      expectedDraftState: "SUBMITTED" as const,
      expectedVisibilityState: head.visibilityState,
      expectedActivePublicationId: head.activePublicationId,
    })
  }
  if (head.draftState === "REJECTED") {
    if (
      head.visibilityState === "UNPUBLISHED" &&
      head.activePublicationId === null &&
      publication.disposition.dispositionState === "REJECTED"
    ) {
      return Object.freeze({
        expectedDraftState: "REJECTED" as const,
        expectedVisibilityState: "UNPUBLISHED" as const,
        expectedActivePublicationId: null,
      })
    }
    if (
      (head.visibilityState === "ACTIVE" ||
        head.visibilityState === "PAUSED") &&
      head.activePublicationId !== null &&
      publication.publicationId === head.activePublicationId &&
      publication.disposition.dispositionState === "ACTIVE"
    ) {
      return Object.freeze({
        expectedDraftState: "REJECTED" as const,
        expectedVisibilityState: head.visibilityState,
        expectedActivePublicationId: head.activePublicationId,
      })
    }
  }
  return null
}

async function readReplacementSource(
  dependencies: ServiceOwnerLifecycleDependencies,
  tx: TransactionalRepositoryContext,
  scope: ServiceGigOwnerScope,
  head: ServiceGigHeadRecord
): Promise<RepositoryResult<PersistedServicePublicationRecord>> {
  if (head.activePublicationId !== null) {
    const active = await readActivePublicationEvidence(
      dependencies,
      tx,
      scope,
      head
    )
    if (!active.ok) return active
    return active.value.publication
      ? repositorySuccess(active.value.publication)
      : repositoryFailure(
          "STATE_CONFLICT",
          "Replacement source publication is missing"
        )
  }

  if (head.draftState !== "REJECTED" || head.lastPublicationRevision < 1) {
    return repositoryFailure(
      "STATE_CONFLICT",
      "Replacement historical source is unavailable"
    )
  }
  const read = await dependencies.publications.findOwnedByServiceAndRevision(
    tx,
    {
      ownerUserId: scope.ownerUserId,
      serviceId: head.serviceId,
      revision: head.lastPublicationRevision,
    }
  )
  if (!read.ok) return read
  if (
    !read.value ||
    read.value.ownerUserId !== scope.ownerUserId ||
    read.value.providerProfileId !== scope.providerProfileId ||
    read.value.serviceId !== head.serviceId ||
    read.value.revision !== head.lastPublicationRevision ||
    read.value.disposition.dispositionState !== "REJECTED"
  ) {
    return repositoryFailure(
      "STATE_CONFLICT",
      "Replacement historical source is invalid"
    )
  }
  return repositorySuccess(read.value)
}

export async function pauseServicePublication(
  context: ServiceOwnerLifecycleContext,
  serviceId: string,
  input: unknown,
  keyFingerprint: string,
  dependencies: ServiceOwnerLifecycleDependencies
): Promise<
  ServiceOwnerLifecycleResult<ServiceGigOwnerPublicationLifecycleDto>
> {
  let trustedNow: Date
  try {
    trustedNow = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(trustedNow)) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service Gig pause serviceId"
    )
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }

  const parsed = pauseServiceGigInputSchema.safeParse(input)
  if (!parsed.success) return failure("VALIDATION_FAILED")

  const authorized = await dependencies.authorizeEnabledOwner(
    context,
    parsedServiceId
  )
  if (!authorized.ok) return authorized

  const current = authorized.value.head
  if (!isExactOwnedHead(current, authorized.value.scope, parsedServiceId)) {
    return failure("RESOURCE_NOT_FOUND")
  }

  const retention = resolveRetentionDecisions(context, trustedNow, current)
  if (!retention.ok) return retention

  let recordId: string
  let auditEventId: string
  try {
    recordId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig pause idempotency recordId"
    )
    auditEventId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig pause audit eventId"
    )
  } catch {
    return failure("INTERNAL_ERROR")
  }

  const targetScopeDigest = digestCanonicalRequest({
    operation: PAUSE_SERVICE_PUBLICATION_OPERATION,
    ownerUserId: context.principal.userId,
    providerProfileId: authorized.value.scope.providerProfileId,
    serviceId: parsedServiceId,
  })
  const requestDigest = digestCanonicalRequest({
    operation: PAUSE_SERVICE_PUBLICATION_OPERATION,
    serviceId: parsedServiceId,
    expectedVersion: parsed.data.expectedVersion,
  })
  const claimed = await claimCommand(context, dependencies, {
    recordId,
    operation: PAUSE_SERVICE_PUBLICATION_OPERATION,
    targetScopeDigest,
    keyFingerprint,
    requestDigest,
    reservedResourceId: parsedServiceId,
    retentionPolicyVersion:
      retention.value.idempotencyPending.retentionPolicyVersion,
    scope: authorized.value.scope,
    replayKind: "publication-lifecycle",
  })
  if (!("commandClaim" in claimed)) return claimed

  if (current.version !== parsed.data.expectedVersion) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "VERSION_CONFLICT",
      "VERSION_CONFLICT"
    )
  }

  const transition = transitionServiceGigLifecycle(
    lifecycleStateFromHead(current),
    "PAUSE_PUBLICATION",
    {
      expectedSourceVersion: parsed.data.expectedVersion,
      hasActivePublication: current.activePublicationId !== null,
      activePublicationDisposition:
        current.activePublicationId !== null ? "ACTIVE" : undefined,
    }
  )
  if (!transition.accepted) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "STATE_CONFLICT",
      mapLifecycleRejection(transition.rejectionCode)
    )
  }

  const expectedAfter = projectedHead(
    current,
    {
      visibilityState: "PAUSED",
    },
    trustedNow
  )

  const auditEvent = createAuditEvent({
    actionCode: "service_gig.publication.paused",
    auditEventId,
    serviceId: parsedServiceId,
    scope: authorized.value.scope,
    context,
    keyFingerprint: claimed.commandClaim.record.keyFingerprint,
    trustedNow,
    retention: retention.value.audit,
    policyVersions: Object.freeze({
      retention: retention.value.audit.retentionPolicyVersion,
    }),
    fromStateCode: "ACTIVE",
    toStateCode: "PAUSED",
    reasonCode: PAUSE_REASON_CODE,
    publicationId: current.activePublicationId,
    publicationRevision:
      current.activePublicationId === null
        ? null
        : current.lastPublicationRevision,
    metadata: headTransitionMetadata(current, expectedAfter),
  })

  return runPersistentCommand(context, dependencies, {
    commandClaim: claimed.commandClaim,
    auditEvent,
    retention: retention.value,
    successStatus: 200,
    trustedNow,
    replayKind: "publication-lifecycle",
    mutate: async (transactionContext) => {
      const evidence = await readActivePublicationEvidence(
        dependencies,
        transactionContext,
        authorized.value.scope,
        current
      )
      if (!evidence.ok) return evidence
      const liveTransition = transitionServiceGigLifecycle(
        lifecycleStateFromHead(current),
        "PAUSE_PUBLICATION",
        {
          expectedSourceVersion: parsed.data.expectedVersion,
          hasActivePublication: evidence.value.hasActivePublication,
          activePublicationDisposition:
            evidence.value.activePublicationDisposition,
        }
      )
      if (!liveTransition.accepted) {
        return repositoryFailure(
          "STATE_CONFLICT",
          `transition:${liveTransition.rejectionCode}`
        )
      }
      return dependencies.serviceGigs.transitionVisibilityByOwnerCas(
        transactionContext,
        {
          scope: authorized.value.scope,
          serviceId: parsedServiceId,
          expectedVersion: parsed.data.expectedVersion,
          from: "ACTIVE",
          to: "PAUSED",
          expectedActivePublicationId: current.activePublicationId!,
        }
      )
    },
  })
}

export async function resumeServicePublication(
  context: ServiceOwnerLifecycleContext,
  serviceId: string,
  input: unknown,
  keyFingerprint: string,
  dependencies: ServiceOwnerLifecycleDependencies
): Promise<
  ServiceOwnerLifecycleResult<ServiceGigOwnerPublicationLifecycleDto>
> {
  let trustedNow: Date
  try {
    trustedNow = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(trustedNow)) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service Gig resume serviceId"
    )
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }

  const parsed = resumeServiceGigInputSchema.safeParse(input)
  if (!parsed.success) return failure("VALIDATION_FAILED")

  const authorized = await dependencies.authorizeEnabledOwner(
    context,
    parsedServiceId
  )
  if (!authorized.ok) return authorized

  const current = authorized.value.head
  if (!isExactOwnedHead(current, authorized.value.scope, parsedServiceId)) {
    return failure("RESOURCE_NOT_FOUND")
  }

  const retention = resolveRetentionDecisions(context, trustedNow, current)
  if (!retention.ok) return retention

  let recordId: string
  let auditEventId: string
  try {
    recordId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig resume idempotency recordId"
    )
    auditEventId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig resume audit eventId"
    )
  } catch {
    return failure("INTERNAL_ERROR")
  }

  const expectedAfter = projectedHead(
    current,
    {
      visibilityState: "ACTIVE",
    },
    trustedNow
  )
  const targetScopeDigest = digestCanonicalRequest({
    operation: RESUME_SERVICE_PUBLICATION_OPERATION,
    ownerUserId: context.principal.userId,
    providerProfileId: authorized.value.scope.providerProfileId,
    serviceId: parsedServiceId,
  })
  const requestDigest = digestCanonicalRequest({
    operation: RESUME_SERVICE_PUBLICATION_OPERATION,
    serviceId: parsedServiceId,
    expectedVersion: parsed.data.expectedVersion,
  })
  const claimed = await claimCommand(context, dependencies, {
    recordId,
    operation: RESUME_SERVICE_PUBLICATION_OPERATION,
    targetScopeDigest,
    keyFingerprint,
    requestDigest,
    reservedResourceId: parsedServiceId,
    retentionPolicyVersion:
      retention.value.idempotencyPending.retentionPolicyVersion,
    scope: authorized.value.scope,
    replayKind: "publication-lifecycle",
  })
  if (!("commandClaim" in claimed)) return claimed

  if (current.version !== parsed.data.expectedVersion) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "VERSION_CONFLICT",
      "VERSION_CONFLICT"
    )
  }
  if (
    current.pendingPublicationId !== null ||
    current.pendingModerationCaseId !== null
  ) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "STATE_CONFLICT",
      "RESOURCE_STATE_INVALID"
    )
  }
  const transition = transitionServiceGigLifecycle(
    lifecycleStateFromHead(current),
    "RESUME_PUBLICATION",
    {
      expectedSourceVersion: parsed.data.expectedVersion,
      capabilityAllowed: true,
      hasActivePublication: current.activePublicationId !== null,
      activePublicationDisposition:
        current.activePublicationId !== null ? "ACTIVE" : undefined,
      beneficiaryPublicationReady: true,
    }
  )
  if (!transition.accepted) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "STATE_CONFLICT",
      mapLifecycleRejection(transition.rejectionCode)
    )
  }

  const auditEvent = createAuditEvent({
    actionCode: "service_gig.publication.resumed",
    auditEventId,
    serviceId: parsedServiceId,
    scope: authorized.value.scope,
    context,
    keyFingerprint: claimed.commandClaim.record.keyFingerprint,
    trustedNow,
    retention: retention.value.audit,
    policyVersions: Object.freeze({
      retention: retention.value.audit.retentionPolicyVersion,
      eligibility: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
    }),
    fromStateCode: "PAUSED",
    toStateCode: "ACTIVE",
    reasonCode: null,
    publicationId: current.activePublicationId,
    publicationRevision:
      current.activePublicationId === null
        ? null
        : current.lastPublicationRevision,
    metadata: Object.freeze({
      eligibilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
      ...headTransitionMetadata(current, expectedAfter),
    }),
  })

  return runPersistentCommand(context, dependencies, {
    commandClaim: claimed.commandClaim,
    auditEvent,
    retention: retention.value,
    successStatus: 200,
    trustedNow,
    replayKind: "publication-lifecycle",
    mutate: async (transactionContext) => {
      const authority = await dependencies.resolvePublicationAuthority(
        transactionContext,
        authorized.value.scope,
        trustedNow
      )
      if (!authority.ok) {
        return repositoryFailure(authority.code, authority.message)
      }
      const evidence = await readActivePublicationEvidence(
        dependencies,
        transactionContext,
        authorized.value.scope,
        current
      )
      if (!evidence.ok) return evidence
      const liveTransition = transitionServiceGigLifecycle(
        lifecycleStateFromHead(current),
        "RESUME_PUBLICATION",
        {
          expectedSourceVersion: parsed.data.expectedVersion,
          capabilityAllowed: true,
          hasActivePublication: evidence.value.hasActivePublication,
          activePublicationDisposition:
            evidence.value.activePublicationDisposition,
          beneficiaryPublicationReady: true,
        }
      )
      if (!liveTransition.accepted) {
        return repositoryFailure(
          "STATE_CONFLICT",
          `transition:${liveTransition.rejectionCode}`
        )
      }
      return dependencies.serviceGigs.transitionVisibilityByOwnerCas(
        transactionContext,
        {
          scope: authorized.value.scope,
          serviceId: parsedServiceId,
          expectedVersion: parsed.data.expectedVersion,
          from: "PAUSED",
          to: "ACTIVE",
          expectedActivePublicationId: current.activePublicationId!,
        }
      )
    },
  })
}

export async function archiveServiceGig(
  context: ServiceOwnerLifecycleContext,
  serviceId: string,
  input: unknown,
  keyFingerprint: string,
  dependencies: ServiceOwnerLifecycleDependencies
): Promise<ServiceOwnerLifecycleResult<ServiceGigOwnerDraftDto>> {
  let trustedNow: Date
  try {
    trustedNow = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(trustedNow)) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service Gig archive serviceId"
    )
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }

  const parsed = archiveServiceGigInputSchema.safeParse(input)
  if (!parsed.success) return failure("VALIDATION_FAILED")

  const authorized = await dependencies.authorizeEnabledOwner(
    context,
    parsedServiceId
  )
  if (!authorized.ok) return authorized

  const current = authorized.value.head
  if (!isExactOwnedHead(current, authorized.value.scope, parsedServiceId)) {
    return failure("RESOURCE_NOT_FOUND")
  }

  const retention = resolveRetentionDecisions(context, trustedNow, current)
  if (!retention.ok) return retention

  let recordId: string
  let auditEventId: string
  try {
    recordId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig archive idempotency recordId"
    )
    auditEventId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig archive audit eventId"
    )
  } catch {
    return failure("INTERNAL_ERROR")
  }

  const priorDraftState = current.draftState
  const priorVisibilityState = current.visibilityState
  const expectedAfter = projectedHead(
    current,
    {
      draftState: "ARCHIVED",
      visibilityState: "ARCHIVED",
    },
    trustedNow
  )
  const targetScopeDigest = digestCanonicalRequest({
    operation: ARCHIVE_SERVICE_GIG_OPERATION,
    ownerUserId: context.principal.userId,
    providerProfileId: authorized.value.scope.providerProfileId,
    serviceId: parsedServiceId,
  })
  const requestDigest = digestCanonicalRequest({
    operation: ARCHIVE_SERVICE_GIG_OPERATION,
    serviceId: parsedServiceId,
    expectedVersion: parsed.data.expectedVersion,
    reasonCode: parsed.data.reasonCode,
  })
  const claimed = await claimCommand(context, dependencies, {
    recordId,
    operation: ARCHIVE_SERVICE_GIG_OPERATION,
    targetScopeDigest,
    keyFingerprint,
    requestDigest,
    reservedResourceId: parsedServiceId,
    retentionPolicyVersion:
      retention.value.idempotencyPending.retentionPolicyVersion,
    scope: authorized.value.scope,
    replayKind: "draft",
  })
  if (!("commandClaim" in claimed)) return claimed

  if (current.version !== parsed.data.expectedVersion) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "VERSION_CONFLICT",
      "VERSION_CONFLICT"
    )
  }
  const transition = transitionServiceGigLifecycle(
    lifecycleStateFromHead(current),
    "ARCHIVE_GIG",
    {
      expectedSourceVersion: parsed.data.expectedVersion,
      hasPendingPublication:
        current.pendingPublicationId !== null ||
        current.pendingModerationCaseId !== null,
    }
  )
  if (!transition.accepted) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "STATE_CONFLICT",
      mapLifecycleRejection(transition.rejectionCode)
    )
  }

  const auditEvent = createAuditEvent({
    actionCode: "service_gig.archived",
    auditEventId,
    serviceId: parsedServiceId,
    scope: authorized.value.scope,
    context,
    keyFingerprint: claimed.commandClaim.record.keyFingerprint,
    trustedNow,
    retention: retention.value.audit,
    policyVersions: Object.freeze({
      retention: retention.value.audit.retentionPolicyVersion,
    }),
    fromStateCode: priorDraftState,
    toStateCode: "ARCHIVED",
    reasonCode: parsed.data.reasonCode,
    publicationId: current.activePublicationId,
    publicationRevision:
      current.activePublicationId === null
        ? null
        : current.lastPublicationRevision,
    metadata: Object.freeze({
      priorDraftState,
      priorVisibilityState,
      ...headTransitionMetadata(current, expectedAfter),
    }),
  })

  return runPersistentCommand(context, dependencies, {
    commandClaim: claimed.commandClaim,
    auditEvent,
    retention: retention.value,
    successStatus: 200,
    trustedNow,
    replayKind: "draft",
    mutate: async (transactionContext) => {
      const liveTransition = transitionServiceGigLifecycle(
        lifecycleStateFromHead(current),
        "ARCHIVE_GIG",
        {
          expectedSourceVersion: parsed.data.expectedVersion,
          hasPendingPublication:
            current.pendingPublicationId !== null ||
            current.pendingModerationCaseId !== null,
        }
      )
      if (!liveTransition.accepted) {
        return repositoryFailure(
          "STATE_CONFLICT",
          `transition:${liveTransition.rejectionCode}`
        )
      }
      if (
        current.draftState !== "DRAFT" &&
        current.draftState !== "REJECTED" &&
        current.draftState !== "SUBMITTED"
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service Gig archive draft state is invalid"
        )
      }
      if (
        current.visibilityState !== "UNPUBLISHED" &&
        current.visibilityState !== "ACTIVE" &&
        current.visibilityState !== "PAUSED"
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service Gig archive visibility state is invalid"
        )
      }
      if (
        current.moderationState !== "NOT_SUBMITTED" &&
        current.moderationState !== "NOT_REQUIRED" &&
        current.moderationState !== "APPROVED" &&
        current.moderationState !== "REJECTED"
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service Gig archive moderation state is invalid"
        )
      }
      return dependencies.serviceGigs.archiveByOwnerCas(transactionContext, {
        scope: authorized.value.scope,
        serviceId: parsedServiceId,
        expectedVersion: parsed.data.expectedVersion,
        expectedDraftState: current.draftState,
        expectedVisibilityState: current.visibilityState,
        expectedModerationState: current.moderationState,
        reasonCode: parsed.data.reasonCode,
      })
    },
  })
}

export async function startServiceGigReplacement(
  context: ServiceOwnerLifecycleContext,
  serviceId: string,
  input: unknown,
  keyFingerprint: string,
  dependencies: ServiceOwnerLifecycleDependencies
): Promise<ServiceOwnerLifecycleResult<ServiceGigOwnerDraftDto>> {
  let trustedNow: Date
  try {
    trustedNow = dependencies.now()
  } catch {
    return failure("DEPENDENCY_UNAVAILABLE")
  }
  if (!validTrustedTime(trustedNow)) {
    return failure("DEPENDENCY_UNAVAILABLE")
  }

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service Gig replacement serviceId"
    )
  } catch {
    return failure("RESOURCE_NOT_FOUND")
  }

  const parsed = startServiceGigReplacementInputSchema.safeParse(input)
  if (!parsed.success) return failure("VALIDATION_FAILED")

  const authorized = await dependencies.authorizeEnabledOwner(
    context,
    parsedServiceId
  )
  if (!authorized.ok) return authorized

  const current = authorized.value.head
  if (!isExactOwnedHead(current, authorized.value.scope, parsedServiceId)) {
    return failure("RESOURCE_NOT_FOUND")
  }

  const retention = resolveRetentionDecisions(context, trustedNow, current)
  if (!retention.ok) return retention

  let recordId: string
  let auditEventId: string
  try {
    recordId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig replacement idempotency recordId"
    )
    auditEventId = parseLowercaseUuid(
      dependencies.uuid(),
      "Service Gig replacement audit eventId"
    )
  } catch {
    return failure("INTERNAL_ERROR")
  }

  const targetScopeDigest = digestCanonicalRequest({
    operation: START_SERVICE_REPLACEMENT_OPERATION,
    ownerUserId: context.principal.userId,
    providerProfileId: authorized.value.scope.providerProfileId,
    serviceId: parsedServiceId,
  })
  const requestDigest = digestCanonicalRequest({
    operation: START_SERVICE_REPLACEMENT_OPERATION,
    serviceId: parsedServiceId,
    expectedVersion: parsed.data.expectedVersion,
  })
  const claimed = await claimCommand(context, dependencies, {
    recordId,
    operation: START_SERVICE_REPLACEMENT_OPERATION,
    targetScopeDigest,
    keyFingerprint,
    requestDigest,
    reservedResourceId: parsedServiceId,
    retentionPolicyVersion:
      retention.value.idempotencyPending.retentionPolicyVersion,
    scope: authorized.value.scope,
    replayKind: "draft",
  })
  if (!("commandClaim" in claimed)) return claimed

  if (current.version !== parsed.data.expectedVersion) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "VERSION_CONFLICT",
      "VERSION_CONFLICT"
    )
  }
  const transition = transitionServiceGigLifecycle(
    lifecycleStateFromHead(current),
    "START_REPLACEMENT_REVISION",
    {
      expectedSourceVersion: parsed.data.expectedVersion,
      capabilityAllowed: true,
      hasPendingPublication:
        current.pendingPublicationId !== null ||
        current.pendingModerationCaseId !== null,
      hasHistoricalPublication:
        current.activePublicationId !== null ||
        (current.draftState === "REJECTED" &&
          current.lastPublicationRevision > 0),
    }
  )
  if (!transition.accepted) {
    return rejectClaimedCommand(
      context,
      dependencies,
      claimed.commandClaim,
      retention.value,
      "STATE_CONFLICT",
      mapLifecycleRejection(transition.rejectionCode)
    )
  }

  let sourcePublicationForAudit: PersistedServicePublicationRecord | null = null

  return runPersistentCommand(context, dependencies, {
    commandClaim: claimed.commandClaim,
    auditEvent: (mutatedHead) => {
      if (sourcePublicationForAudit === null) {
        throw new TypeError("Replacement audit source is unavailable")
      }
      return createAuditEvent({
        actionCode: "service_gig.replacement.started",
        auditEventId,
        serviceId: parsedServiceId,
        scope: authorized.value.scope,
        context,
        keyFingerprint: claimed.commandClaim.record.keyFingerprint,
        trustedNow,
        retention: retention.value.audit,
        policyVersions: Object.freeze({
          retention: retention.value.audit.retentionPolicyVersion,
        }),
        fromStateCode: current.draftState,
        toStateCode: "DRAFT",
        reasonCode: null,
        publicationId: sourcePublicationForAudit.publicationId,
        publicationRevision: sourcePublicationForAudit.revision,
        metadata: Object.freeze({
          sourcePublicationId: sourcePublicationForAudit.publicationId,
          newSourceVersion: mutatedHead.version,
          ...headTransitionMetadata(current, mutatedHead),
        }),
      })
    },
    retention: retention.value,
    successStatus: 201,
    trustedNow,
    replayKind: "draft",
    mutate: async (transactionContext) => {
      const authority = await dependencies.authorizeReplacementStart(
        transactionContext,
        authorized.value.scope,
        trustedNow
      )
      if (!authority.ok) {
        return repositoryFailure(authority.code, authority.message)
      }
      const source = await readReplacementSource(
        dependencies,
        transactionContext,
        authorized.value.scope,
        current
      )
      if (!source.ok) return source
      const sourceShape = replacementSourceInput(current, source.value)
      if (!sourceShape) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Replacement source shape is invalid"
        )
      }
      const liveTransition = transitionServiceGigLifecycle(
        lifecycleStateFromHead(current),
        "START_REPLACEMENT_REVISION",
        {
          expectedSourceVersion: parsed.data.expectedVersion,
          capabilityAllowed: true,
          hasPendingPublication:
            current.pendingPublicationId !== null ||
            current.pendingModerationCaseId !== null,
          hasHistoricalPublication: true,
        }
      )
      if (!liveTransition.accepted) {
        return repositoryFailure(
          "STATE_CONFLICT",
          `transition:${liveTransition.rejectionCode}`
        )
      }
      sourcePublicationForAudit = source.value
      return dependencies.serviceGigs.startReplacementByOwnerCas(
        transactionContext,
        {
          scope: authorized.value.scope,
          serviceId: parsedServiceId,
          expectedVersion: parsed.data.expectedVersion,
          sourcePublication: source.value,
          ...sourceShape,
        }
      )
    },
  })
}
