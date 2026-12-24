import "server-only"
import { serviceFulfillmentIntentV1Schema } from "@/lib/contracts/services/service-fulfillment-v1"

import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import type { InternalUserId } from "@/lib/db/object-id"
import { rethrowMongoTransactionControlError } from "@/lib/db/repositories/insert-error"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import type {
  ServiceGigAuditEventRecord,
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
  ServiceIdempotencyRecord,
  ServiceIdempotencyTerminalRetention,
  ServiceSafeResponseRef,
} from "@/lib/db/repositories/service-gig-governance.repository"
import type { ServiceGigTransactionOutcome } from "@/lib/db/repositories/service-gig-transaction"
import type {
  ServiceGigOwnerScope,
  ServiceGigRepository,
} from "@/lib/db/repositories/service-gig.repository"
import {
  parseDate,
  parseInternalOwnerId,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parsePositiveInteger,
  readPersistenceRecord,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"
import type {
  PersistedServicePublicationRecord,
  ServicePublicationRecordV2,
} from "@/lib/db/repositories/service-publication-document"
import type { ServicePublicationFenceRepository } from "@/lib/db/repositories/service-publication-fence.repository"
import type { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import {
  transitionServiceGigLifecycle,
  type ServiceGigTransitionRejectionCode,
} from "@/lib/domain/services/gigs/lifecycle"
import type { ServicePublicationPolicy } from "@/lib/domain/services/gigs/publication-policy"
import { createServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/snapshot"
import type { ServiceGigSnapshotInputV2 } from "@/lib/domain/services/gigs/types"
import {
  PUBLICATION_OPERATION,
  comparePublicationRecoveryEvidence,
  parsePublicationEvidence,
  parsePublicationRecoveryState,
  publicationCommandEvidenceDigest,
  publicationEvidenceDigest,
  type PublicationEvidence,
  type PublicationRecoveryState,
  type PublicationRowProof,
} from "@/lib/services/gigs/service-publication-reconciliation"
import {
  ServicePublicationTransactionParticipant,
  publicationMediaProof,
  type PublicationMediaState,
} from "@/lib/uploads/service-publication-transaction-participant"
import { PUBLICATION_AUTHORITY_DENIAL } from "@/lib/services/gigs/service-publication-runtime"
import type { RepositoryErrorCode } from "@/lib/db/repositories/repository.types"

export type PublicationFreshAuthority = Pick<
  ServiceGigSnapshotInputV2,
  | "providerPublicSnapshot"
  | "providerCapabilitySnapshot"
  | "phoneAuthority"
  | "agreementAuthority"
  | "beneficiaryPublicationAuthority"
  | "providerTierAuthority"
> &
  Readonly<{ activeGigLimit: 2 | 5; authorityDigest: `sha256:${string}` }>
export type PublicationPreparedContent = Readonly<{
  snapshotInput: Pick<
    ServiceGigSnapshotInputV2,
    | "releaseAuthority"
    | "resolvedSchemaSnapshot"
    | "content"
    | "normalizedMoney"
    | "startingPrice"
    | "policyAuthority"
  >
  snapshotAuthority: Parameters<typeof createServiceGigImmutableSnapshotV2>[1]
  publicationPolicy: ServicePublicationPolicy
  policyDigest: string
  retention: Readonly<{
    publication: ServiceRetentionEnvelope
    audit: ServiceRetentionEnvelope
    idempotencyPending: ServiceIdempotencyTerminalRetention
    idempotencyTerminal: ServiceIdempotencyTerminalRetention
  }>
}>
export type PublicationTransactionRunner = <T>(
  context: RepositoryContext,
  run: (context: TransactionalRepositoryContext) => Promise<RepositoryResult<T>>
) => Promise<ServiceGigTransactionOutcome<T>>

export type ServicePublicationDependencies = Readonly<{
  environment: "test" | "development" | "production"
  /** Production construction fixes this false. There is no environment toggle. */
  executionEnabled: boolean
  serviceGigs: Pick<
    ServiceGigRepository,
    | "findPublicationHeadEvidence"
    | "countActivePublicationHeads"
    | "activateAutomaticPublicationCas"
  >
  publications: Pick<
    ServicePublicationRepository,
    | "findPublicationEvidence"
    | "insertActivePublicationV2"
    | "supersedeActivePublicationV2"
  >
  fences: Pick<
    ServicePublicationFenceRepository,
    "findProviderFence" | "advanceProviderFence"
  >
  idempotency: Pick<
    ServiceGigIdempotencyRepository,
    | "findPublicationClaim"
    | "findPublicationClaimById"
    | "findPublicationClaimByReservedPublication"
    | "claim"
    | "completeInTransaction"
    | "recordKnownFailure"
    | "markUnknownCommitForReconciliation"
    | "reacquireFailedRetryable"
    | "resolvePublicationAbsentInTransaction"
    | "listPublicationReconciliationDue"
  >
  audit: Pick<
    ServiceGigAuditRepository,
    "append" | "readPublicationAuditEvents" | "readPublicationCausalEvents"
  >
  media: ServicePublicationTransactionParticipant
  authorizeOwner: (
    context: TransactionalRepositoryContext,
    scope: ServiceGigOwnerScope,
    now: Date
  ) => Promise<RepositoryResult<unknown>>
  resolveAuthority: (
    context: TransactionalRepositoryContext,
    scope: ServiceGigOwnerScope,
    now: Date
  ) => Promise<RepositoryResult<PublicationFreshAuthority>>
  prepareContent: (
    head: ServiceGigHeadRecord,
    now: Date,
    media?: PublicationMediaState
  ) => PublicationPreparedContent
  runTransaction: PublicationTransactionRunner
  now: () => Date
  uuid: () => string
  publicMediaRef: () => string
}>
export type ServicePublicationContext = Readonly<{
  ownerUserId: InternalUserId
  providerProfileId: string
  repositoryContext: RepositoryContext
}>
export type ServicePublicationFailureCode =
  | "FEATURE_INACTIVE"
  | "AUTHORIZATION_DENIED"
  | "SETTLEMENT_BENEFICIARY_REQUIRED"
  | "VALIDATION_FAILED"
  | "VERSION_CONFLICT"
  | "RESOURCE_STATE_INVALID"
  | "PROVIDER_LIMIT_REACHED"
  | "STATE_CONFLICT"
  | "IDEMPOTENCY_CONFLICT"
  | "IN_PROGRESS"
  | "UNAVAILABLE"
  | "WRITE_OUTCOME_UNCERTAIN"

export type ServicePublicationResult =
  | Readonly<{
      ok: true
      value: ServiceSafeResponseRef
      statusCode: 201
      idempotent: boolean
    }>
  | Readonly<{
      ok: false
      code: ServicePublicationFailureCode
    }>

/** Internal repository-failure reason tokens; never exposed on the API boundary. */
export const PUBLICATION_COMMAND_REASON = Object.freeze({
  FULFILLMENT_INTENT_REQUIRED: "fulfillment-intent-required",
  PROVIDER_LIMIT_REACHED: "provider-limit-reached",
  LIFECYCLE_INELIGIBLE: "lifecycle-ineligible",
  PRECOMMAND_STATE_INVALID: "precommand-state-invalid",
  MEDIA_POLICY_INACTIVE: "media-policy-inactive",
  PUBLICATION_POLICY_CHANGED: "publication-policy-changed",
  PUBLICATION_BASELINE_CHANGED: "publication-baseline-changed",
  PUBLICATION_CLAIM_CHANGED: "publication-claim-changed",
  PUBLICATION_FENCE_CHANGED: "publication-fence-changed",
  PUBLICATION_AUTHORITY_CHANGED: "publication-authority-changed",
} as const)

function mapTransitionRejection(
  code: ServiceGigTransitionRejectionCode
): ServicePublicationFailureCode {
  switch (code) {
    case "VERSION_CONFLICT":
      return "VERSION_CONFLICT"
    case "RESOURCE_STATE_INVALID":
      return "RESOURCE_STATE_INVALID"
    case "SETTLEMENT_BENEFICIARY_REQUIRED":
      return "SETTLEMENT_BENEFICIARY_REQUIRED"
    case "AUTHORIZATION_DENIED":
    case "SELLER_READINESS_REQUIRED":
      return "AUTHORIZATION_DENIED"
    default:
      return "RESOURCE_STATE_INVALID"
  }
}

export function mapRepositoryFailureToPublication(
  failure: Readonly<{ code: RepositoryErrorCode; message: string }> | undefined
): ServicePublicationFailureCode {
  if (!failure) return "UNAVAILABLE"
  if (failure.code === "VERSION_CONFLICT") return "VERSION_CONFLICT"
  if (failure.code === "FORBIDDEN") {
    if (
      failure.message ===
      PUBLICATION_AUTHORITY_DENIAL.SETTLEMENT_BENEFICIARY_REQUIRED
    ) {
      return "SETTLEMENT_BENEFICIARY_REQUIRED"
    }
    return "AUTHORIZATION_DENIED"
  }
  if (failure.code === "STATE_CONFLICT") {
    if (
      failure.message === PUBLICATION_COMMAND_REASON.FULFILLMENT_INTENT_REQUIRED
    )
      return "VALIDATION_FAILED"
    if (failure.message === PUBLICATION_COMMAND_REASON.PROVIDER_LIMIT_REACHED) {
      return "PROVIDER_LIMIT_REACHED"
    }
    if (failure.message.startsWith("transition:")) {
      return mapTransitionRejection(
        failure.message.slice(
          "transition:".length
        ) as ServiceGigTransitionRejectionCode
      )
    }
    if (
      failure.message === PUBLICATION_COMMAND_REASON.LIFECYCLE_INELIGIBLE ||
      failure.message === PUBLICATION_COMMAND_REASON.PRECOMMAND_STATE_INVALID ||
      failure.message === PUBLICATION_COMMAND_REASON.MEDIA_POLICY_INACTIVE ||
      failure.message === PUBLICATION_COMMAND_REASON.PUBLICATION_POLICY_CHANGED
    ) {
      return "RESOURCE_STATE_INVALID"
    }
    if (
      failure.message ===
      PUBLICATION_COMMAND_REASON.PUBLICATION_BASELINE_CHANGED
    ) {
      return "VERSION_CONFLICT"
    }
    // Concurrent claim/fence/authority drift during an in-flight publication command.
    return "STATE_CONFLICT"
  }
  if (failure.code === "NOT_FOUND") return "RESOURCE_STATE_INVALID"
  if (failure.code === "IDEMPOTENCY_CONFLICT") return "IDEMPOTENCY_CONFLICT"
  if (failure.code === "UNAVAILABLE") return "UNAVAILABLE"
  return "UNAVAILABLE"
}

function unavailable(): ServicePublicationResult {
  return { ok: false, code: "UNAVAILABLE" }
}
function scopeOf(context: ServicePublicationContext): ServiceGigOwnerScope {
  const ownerUserId = parseInternalOwnerId(
    context.ownerUserId,
    "Publication owner"
  )
  if (context.repositoryContext.actorUserId !== ownerUserId)
    throw new TypeError("Publication actor mismatch")
  return {
    ownerUserId,
    providerProfileId: parseLowercaseUuid(
      context.providerProfileId,
      "Publication provider"
    ),
  }
}
function publicationProof(
  row: PersistedServicePublicationRecord | null
): PublicationRowProof | null {
  return row === null
    ? null
    : {
        publicationId: row.publicationId,
        revision: row.revision,
        sourceDraftVersion: row.sourceDraftVersion,
        snapshotHash: row.snapshot.publicationSnapshotHash,
        dispositionState: row.disposition.dispositionState as
          "ACTIVE" | "SUPERSEDED",
        dispositionVersion: row.disposition.dispositionVersion,
        digest: publicationEvidenceDigest(row),
      }
}
function stateProof(
  head: ServiceGigHeadRecord,
  former: PersistedServicePublicationRecord | null,
  candidate: PersistedServicePublicationRecord | null,
  media: PublicationMediaState,
  fence: Readonly<{ epoch: number; updatedAt: Date }> | null
): PublicationRecoveryState {
  return parsePublicationRecoveryState({
    head: {
      version: head.version,
      activePublicationId: head.activePublicationId,
      revision: head.lastPublicationRevision,
      digest: publicationEvidenceDigest(head),
    },
    former: publicationProof(former),
    candidate: publicationProof(candidate),
    ...publicationMediaProof(media),
    fence: fence ? { epoch: fence.epoch, updatedAt: fence.updatedAt } : null,
  })
}
function safeResponse(claim: ServiceIdempotencyRecord): ServiceSafeResponseRef {
  return {
    resourceType: "service_publication",
    resourceId: claim.reservedResourceId,
    resourceVersion: claim.publicationEvidence!.baseline.head.revision + 1,
    statusCode: 201,
  }
}
function serviceAuditIds(e: PublicationEvidence): readonly string[] {
  return [
    e.requestedAuditId,
    e.activatedAuditId,
    ...(e.baseline.former ? [e.replacedAuditId] : []),
    ...(e.reservedBindings.length || e.detachAudits.length
      ? [e.mediaAuditId]
      : []),
  ]
}
function uploadAuditIds(e: PublicationEvidence) {
  return [
    ...e.reservedBindings.map((b) => b.attachAuditId),
    ...e.detachAudits.map((a) => a.eventId),
  ]
}

async function readState(
  deps: ServicePublicationDependencies,
  tx: TransactionalRepositoryContext,
  scope: ServiceGigOwnerScope,
  serviceId: string,
  publicationId: string,
  evidence?: PublicationEvidence
): Promise<
  RepositoryResult<
    Readonly<{
      head: ServiceGigHeadRecord
      former: PersistedServicePublicationRecord | null
      candidate: PersistedServicePublicationRecord | null
      media: PublicationMediaState
      state: PublicationRecoveryState
    }>
  >
> {
  const headRead = await deps.serviceGigs.findPublicationHeadEvidence(
    tx,
    scope,
    serviceId
  )
  if (!headRead.ok) return headRead
  if (!headRead.value)
    return repositoryFailure("NOT_FOUND", "Publication service was not found")
  const head = headRead.value
  const formerId = evidence
    ? evidence.baseline.head.activePublicationId
    : head.activePublicationId
  let former: PersistedServicePublicationRecord | null = null
  if (formerId) {
    const read = await deps.publications.findPublicationEvidence(tx, {
      ...scope,
      serviceId,
      publicationId: formerId,
    })
    if (!read.ok) return read
    if (!read.value)
      return repositoryFailure(
        "UNAVAILABLE",
        "Former publication evidence is missing"
      )
    former = read.value
  }
  const candidateRead = await deps.publications.findPublicationEvidence(tx, {
    ...scope,
    serviceId,
    publicationId,
  })
  if (!candidateRead.ok) return candidateRead
  const media = await deps.media.read(tx, {
    head,
    former,
    publicationId,
    publicationRevision: evidence
      ? evidence.baseline.head.revision + 1
      : head.lastPublicationRevision + 1,
    reservedReferenceIds: evidence?.reservedBindings.map((b) => b.referenceId),
    affectedUploadIds: evidence?.baseline.roots.map((r) => r.uploadId),
    historical: evidence !== undefined,
  })
  if (!media.ok) return media
  const fence = await deps.fences.findProviderFence(tx, scope)
  if (!fence.ok) return fence
  return repositorySuccess({
    head,
    former,
    candidate: candidateRead.value,
    media: media.value,
    state: stateProof(
      head,
      former,
      candidateRead.value,
      media.value,
      fence.value
    ),
  })
}

async function auditEvidence(
  deps: ServicePublicationDependencies,
  tx: TransactionalRepositoryContext,
  scope: ServiceGigOwnerScope,
  claim: ServiceIdempotencyRecord
) {
  const e = parsePublicationEvidence(claim.publicationEvidence)
  const audits = await deps.audit.readPublicationAuditEvents(tx, {
    ...scope,
    serviceId: e.serviceId,
    eventIds: serviceAuditIds(e),
  })
  if (!audits.ok) return audits
  const uploads = await deps.media.audits(tx, {
    ownerUserId: scope.ownerUserId,
    eventIds: uploadAuditIds(e),
    uploadIds: e.baseline.roots.map((r) => r.uploadId),
  })
  if (!uploads.ok) return uploads
  const expectedUploadEvents = new Map<
    string,
    { uploadId: string; action: string }
  >([
    ...e.reservedBindings.map(
      (b) =>
        [
          b.attachAuditId,
          { uploadId: b.uploadId, action: "upload.reference.attached" },
        ] as const
    ),
    ...e.detachAudits.map(
      (a) =>
        [
          a.eventId,
          {
            uploadId: e.baseline.bindings.find(
              (b) => b.referenceId === a.referenceId
            )!.uploadId,
            action: "upload.reference.detached",
          },
        ] as const
    ),
  ])
  const requiredActions = new Map([
    [e.requestedAuditId, "service_gig.publication.requested"],
    [e.activatedAuditId, "service_gig.publication.activated"],
    [e.replacedAuditId, "service_gig.active_revision.replaced"],
    [e.mediaAuditId, "service_gig.media_binding.changed"],
  ])
  if (
    audits.value.some(
      (a) =>
        a.actionCode !== requiredActions.get(a.eventId) ||
        a.actorId !== claim.actorUserId ||
        a.publicationId !== claim.reservedResourceId ||
        a.publicationRevision !== e.baseline.head.revision + 1 ||
        a.idempotencyKeyFingerprintRef !== claim.keyFingerprint ||
        a.requestId !== e.requestId ||
        a.correlationId !== e.correlationId ||
        a.occurredAt.getTime() !== e.trustedAt.getTime() ||
        a.metadata.commandRecordId !== claim.recordId ||
        a.metadata.baselineDigest !== e.baselineDigest ||
        a.metadata.commandEvidenceDigest !== publicationCommandEvidenceDigest(e)
    ) ||
    uploads.value.some((a) => {
      const expected = expectedUploadEvents.get(a._id)
      const before = e.baseline.roots.find(
        (r) => r.uploadId === expected?.uploadId
      )
      const after = e.result?.roots.find(
        (r) => r.uploadId === expected?.uploadId
      )
      return (
        !expected ||
        !before ||
        !after ||
        a.targetId !== expected.uploadId ||
        a.actionCode !== expected.action ||
        a.actorType !== "user" ||
        a.actorId !== claim.actorUserId ||
        a.ownerUserId !== scope.ownerUserId ||
        a.beforeVersion !== before.version ||
        a.afterVersion !== after.version ||
        a.referenceEpoch !== after.referenceEpoch ||
        a.activeReferenceCount !== after.activeReferenceCount ||
        a.publicReasonCode !== "SERVICE_PUBLICATION_MEDIA_CHANGED" ||
        publicationEvidenceDigest({
          sourceManifestDigest: a.sourceManifestDigest,
          targetSetDigest: a.targetSetDigest,
          governanceEpoch: a.governanceEpoch,
          holdEpoch: a.holdEpoch,
          activeHoldCount: a.activeHoldCount,
          deletionReceiptDigest: a.deletionReceiptDigest,
        }) !== after.auditAuthorityDigest ||
        a.commandDigest !== claim.requestDigest ||
        a.requestId !== e.requestId ||
        a.correlationId !== e.correlationId ||
        a.occurredAt.getTime() !== e.trustedAt.getTime()
      )
    })
  )
    return repositoryFailure(
      "UNAVAILABLE",
      "Publication audit lineage is invalid"
    )
  return repositorySuccess({
    count: audits.value.length + uploads.value.length,
    expectedCount: serviceAuditIds(e).length + uploadAuditIds(e).length,
    resultDigest:
      audits.value.find((a) => a.eventId === e.activatedAuditId)?.metadata
        .resultDigest ?? null,
  })
}

function sameProof(left: unknown, right: unknown): boolean {
  return publicationEvidenceDigest(left) === publicationEvidenceDigest(right)
}

/** Audit rows are fetched here, never supplied by a caller as a claimed chain. */
async function provePublicationDescendant(
  deps: ServicePublicationDependencies,
  tx: TransactionalRepositoryContext,
  scope: ServiceGigOwnerScope,
  original: ServiceIdempotencyRecord,
  observed: Awaited<ReturnType<typeof readState>> & { ok: true }
): Promise<boolean> {
  const initial = parsePublicationEvidence(original.publicationEvidence)
  if (!initial.result || original.state !== "COMPLETED") return false
  const causalRead = await deps.audit.readPublicationCausalEvents(tx, {
    ...scope,
    serviceId: initial.serviceId,
  })
  if (!causalRead.ok) return false
  const events = causalRead.value
  const bridge = (
    from: PublicationRecoveryState["head"],
    to: PublicationRecoveryState["head"]
  ) => {
    if (
      from.activePublicationId !== to.activePublicationId ||
      from.revision !== to.revision ||
      to.version < from.version ||
      to.version - from.version > 200
    )
      return false
    let version = from.version
    let digest = from.digest
    while (version < to.version) {
      const edges = events.filter(
        (a) =>
          a.metadata.priorVersion === version &&
          [
            "service_gig.draft.updated",
            "service_gig.readiness.checked",
            "service_gig.replacement.started",
            "service_gig.publication.paused",
            "service_gig.publication.resumed",
            "service_gig.archived",
          ].includes(a.actionCode)
      )
      if (edges.length !== 1) return false
      const edge = edges[0]!
      if (
        edge.actorType !== "user" ||
        edge.actorId !== scope.ownerUserId ||
        edge.metadata.nextVersion !== version + 1 ||
        edge.metadata.priorHeadDigest !== digest ||
        typeof edge.metadata.nextHeadDigest !== "string" ||
        (edge.actionCode === "service_gig.replacement.started" &&
          (edge.metadata.sourcePublicationId !== from.activePublicationId ||
            edge.metadata.newSourceVersion !== version + 1))
      )
        return false
      digest = edge.metadata.nextHeadDigest
      version++
    }
    return digest === to.digest
  }
  const chain: {
    claim: ServiceIdempotencyRecord
    evidence: PublicationEvidence
    observed: Awaited<ReturnType<typeof readState>> & { ok: true }
  }[] = []
  const seen = new Set<string>()
  let id = observed.value.head.activePublicationId
  for (let depth = 0; depth < 32 && id; depth++) {
    if (seen.has(id)) return false
    seen.add(id)
    const found =
      id === original.reservedResourceId
        ? repositorySuccess(original)
        : await deps.idempotency.findPublicationClaimByReservedPublication(tx, {
            actorUserId: scope.ownerUserId,
            publicationId: id,
          })
    if (
      !found.ok ||
      !found.value ||
      found.value.state !== "COMPLETED" ||
      !found.value.publicationEvidence
    )
      return false
    const claim = found.value
    const e = parsePublicationEvidence(claim.publicationEvidence)
    if (
      !e.result ||
      e.serviceId !== initial.serviceId ||
      e.providerProfileId !== scope.providerProfileId ||
      !claim.safeResponseRef ||
      !sameProof(claim.safeResponseRef, safeResponse(claim))
    )
      return false
    const state =
      id === original.reservedResourceId
        ? observed
        : await readState(deps, tx, scope, e.serviceId, id, e)
    if (!state.ok || !state.value.candidate || !e.result.candidate) return false
    const row = state.value.candidate
    if (
      row.snapshot.publicationSnapshotHash !==
        e.result.candidate.snapshotHash ||
      row.revision !== e.result.candidate.revision ||
      row.sourceDraftVersion !== e.result.candidate.sourceDraftVersion
    )
      return false
    const audits = await auditEvidence(deps, tx, scope, claim)
    if (
      !audits.ok ||
      audits.value.count !== audits.value.expectedCount ||
      audits.value.resultDigest !== e.resultDigest
    )
      return false
    chain.push({ claim, evidence: e, observed: state })
    if (id === original.reservedResourceId) break
    id = e.baseline.former?.publicationId ?? null
  }
  if (chain.at(-1)?.claim.recordId !== original.recordId) return false
  chain.reverse()
  let head = initial.result.head
  const publications = new Map(
    [initial.result.former, initial.result.candidate]
      .filter((p): p is PublicationRowProof => p !== null)
      .map((p) => [p.publicationId, p])
  )
  const bindings = new Map(
    initial.result.bindings.map((b) => [b.referenceId, b])
  )
  const roots = new Map(initial.result.roots.map((r) => [r.uploadId, r]))
  for (const node of chain.slice(1)) {
    const e = node.evidence
    const baseline = e.baseline
    const result = e.result!
    if (
      !baseline.former ||
      !sameProof(
        publications.get(baseline.former.publicationId) ?? null,
        baseline.former
      ) ||
      !bridge(head, baseline.head)
    )
      return false
    const priorBindings = [...bindings.values()].filter(
      (b) =>
        b.publicationId === baseline.former!.publicationId &&
        b.state === "ACTIVE"
    )
    if (
      !sameProof(
        priorBindings.sort((a, b) =>
          a.referenceId.localeCompare(b.referenceId)
        ),
        baseline.bindings
      )
    )
      return false
    if (
      baseline.roots.some(
        (r) => roots.has(r.uploadId) && !sameProof(roots.get(r.uploadId), r)
      )
    )
      return false
    for (const row of [result.former, result.candidate])
      if (row) publications.set(row.publicationId, row)
    for (const binding of result.bindings)
      bindings.set(binding.referenceId, binding)
    for (const root of result.roots) roots.set(root.uploadId, root)
    head = result.head
  }
  if (!bridge(head, observed.value.state.head)) return false
  // Verify every traversed publication, complete subject set, and all historically affected roots.
  for (const node of chain) {
    const state = node.observed.value.state
    const e = node.evidence
    if (
      !state.fence ||
      !e.result!.fence ||
      state.fence.epoch < e.result!.fence.epoch ||
      (state.fence.epoch === e.result!.fence.epoch &&
        state.fence.updatedAt.getTime() !== e.result!.fence.updatedAt.getTime())
    )
      return false
    for (const row of [state.former, state.candidate])
      if (row && !sameProof(row, publications.get(row.publicationId) ?? null))
        return false
    const subjects = new Set([
      e.baseline.former?.publicationId,
      node.claim.reservedResourceId,
    ])
    const expectedBindings = [...bindings.values()]
      .filter((b) => subjects.has(b.publicationId))
      .sort((a, b) => a.referenceId.localeCompare(b.referenceId))
    if (
      !sameProof(state.bindings, expectedBindings) ||
      state.roots.some((r) => !sameProof(r, roots.get(r.uploadId) ?? null))
    )
      return false
  }
  return true
}

/** Client and background recovery share repository reads and the same absence CAS. */
export async function reconcileServicePublication(
  context: ServicePublicationContext,
  input: Readonly<{
    recordId: string
    serviceId: string
    background?: boolean
  }>,
  deps: ServicePublicationDependencies
): Promise<
  Readonly<{
    outcome: "COMPLETE" | "RETRYABLE" | "IN_PROGRESS" | "UNCERTAIN" | "DENIED"
    response?: ServiceSafeResponseRef
  }>
> {
  let scope: ServiceGigOwnerScope
  let now: Date
  try {
    scope = scopeOf(context)
    now = parseDate(deps.now(), "Publication recovery time")
  } catch {
    return { outcome: "DENIED" }
  }
  const outcome = await deps.runTransaction<{
    outcome: "COMPLETE" | "RETRYABLE" | "IN_PROGRESS" | "UNCERTAIN" | "DENIED"
    response?: ServiceSafeResponseRef
  }>(context.repositoryContext, async (tx) => {
    const authorized = await deps.authorizeOwner(tx, scope, now)
    if (!authorized.ok)
      return repositorySuccess({
        outcome:
          authorized.code === "FORBIDDEN"
            ? ("DENIED" as const)
            : ("UNCERTAIN" as const),
      })
    const found = await deps.idempotency.findPublicationClaimById(tx, {
      ...input,
      actorUserId: scope.ownerUserId,
    })
    if (!found.ok || !found.value)
      return repositorySuccess({ outcome: "UNCERTAIN" as const })
    const claim = found.value
    if (!claim.publicationEvidence)
      return repositorySuccess({ outcome: "UNCERTAIN" as const })
    if (
      claim.state === "IN_PROGRESS" &&
      claim.leaseExpiresAt &&
      claim.leaseExpiresAt > now
    )
      return repositorySuccess({ outcome: "IN_PROGRESS" as const })
    const e = parsePublicationEvidence(claim.publicationEvidence)
    if (e.providerProfileId !== scope.providerProfileId)
      return repositorySuccess({ outcome: "UNCERTAIN" as const })
    const current = await readState(
      deps,
      tx,
      scope,
      e.serviceId,
      claim.reservedResourceId,
      e
    )
    if (!current.ok) return repositorySuccess({ outcome: "UNCERTAIN" as const })
    const audits = await auditEvidence(deps, tx, scope, claim)
    if (!audits.ok) return repositorySuccess({ outcome: "UNCERTAIN" as const })
    const verdict = comparePublicationRecoveryEvidence({
      evidence: e,
      observed: current.value.state,
      commandAuditCount: audits.value.count,
      expectedAuditCount: audits.value.expectedCount,
      activationResultDigest:
        typeof audits.value.resultDigest === "string"
          ? audits.value.resultDigest
          : null,
    })
    const complete =
      verdict === "COMPLETE" ||
      (claim.state === "COMPLETED" &&
        (await provePublicationDescendant(deps, tx, scope, claim, current)))
    if (
      complete &&
      claim.state === "COMPLETED" &&
      claim.safeResponseRef &&
      publicationEvidenceDigest(claim.safeResponseRef) ===
        publicationEvidenceDigest(safeResponse(claim))
    ) {
      return repositorySuccess({
        outcome: "COMPLETE" as const,
        response: claim.safeResponseRef,
      })
    }
    if (verdict === "ABSENT") {
      if (claim.state === "FAILED_RETRYABLE")
        return repositorySuccess({ outcome: "RETRYABLE" as const })
      const resolved =
        await deps.idempotency.resolvePublicationAbsentInTransaction(tx, {
          claim,
          expectedBaselineDigest: e.baselineDigest,
          now,
        })
      if (!resolved.ok) return resolved
      return repositorySuccess({ outcome: "RETRYABLE" as const })
    }
    return repositorySuccess({ outcome: "UNCERTAIN" as const })
  })
  return outcome.ok ? outcome.value : { outcome: "UNCERTAIN" }
}

/** Internal queue entry: stored actor/claim identity only; never retries publication. */
export async function processServicePublicationReconciliation(
  input: Readonly<{
    queueContext: RepositoryContext
    limit: number
    afterRecordId?: string
    resolveOwnerContext: (
      claim: ServiceIdempotencyRecord
    ) => Promise<ServicePublicationContext | null>
  }>,
  deps: ServicePublicationDependencies
): Promise<
  Readonly<{
    processed: number
    complete: number
    retryable: number
    uncertain: number
    nextRecordId: string | null
    operationalCodes: readonly (
      | "RECOVERY_UNAVAILABLE"
      | "PUBLICATION_INTEGRITY_UNCERTAIN"
      | "OWNER_AUTHORITY_DENIED"
    )[]
  }>
> {
  const counts = {
    processed: 0,
    complete: 0,
    retryable: 0,
    uncertain: 0,
    nextRecordId: null as string | null,
  }
  const codes = new Set<
    | "RECOVERY_UNAVAILABLE"
    | "PUBLICATION_INTEGRITY_UNCERTAIN"
    | "OWNER_AUTHORITY_DENIED"
  >()
  if (!deps.executionEnabled || deps.environment !== "test")
    return { ...counts, operationalCodes: ["RECOVERY_UNAVAILABLE"] }
  try {
    const due = await deps.idempotency.listPublicationReconciliationDue(
      input.queueContext,
      {
        now: parseDate(deps.now(), "Recovery batch time"),
        limit: input.limit,
        afterRecordId: input.afterRecordId,
      }
    )
    if (!due.ok)
      return { ...counts, operationalCodes: ["RECOVERY_UNAVAILABLE"] }
    for (const claim of due.value) {
      counts.processed++
      counts.nextRecordId = claim.recordId
      const context = await input.resolveOwnerContext(claim)
      if (
        !context ||
        context.ownerUserId !== claim.actorUserId ||
        !claim.publicationEvidence ||
        context.providerProfileId !==
          claim.publicationEvidence.providerProfileId
      ) {
        counts.uncertain++
        codes.add("OWNER_AUTHORITY_DENIED")
        continue
      }
      const result = await reconcileServicePublication(
        context,
        {
          recordId: claim.recordId,
          serviceId: claim.publicationEvidence.serviceId,
          background: true,
        },
        deps
      )
      if (result.outcome === "COMPLETE") counts.complete++
      else if (result.outcome === "RETRYABLE") counts.retryable++
      else {
        counts.uncertain++
        codes.add(
          result.outcome === "DENIED"
            ? "OWNER_AUTHORITY_DENIED"
            : "PUBLICATION_INTEGRITY_UNCERTAIN"
        )
      }
    }
  } catch {
    codes.add("RECOVERY_UNAVAILABLE")
  }
  return { ...counts, operationalCodes: Object.freeze([...codes]) }
}

/** No routes are wired in P4.2. keyFingerprint is the server's existing HMAC output. */
export async function submitServicePublication(
  context: ServicePublicationContext,
  input: Readonly<{ serviceId: string; body: unknown; keyFingerprint: string }>,
  deps: ServicePublicationDependencies
): Promise<ServicePublicationResult> {
  if (!deps.executionEnabled || deps.environment !== "test")
    return { ok: false, code: "FEATURE_INACTIVE" }
  let scope: ServiceGigOwnerScope
  let now: Date
  let serviceId: string
  let expectedVersion: number
  let targetScopeDigest: string
  let requestDigest: string
  let keyFingerprint: string
  try {
    scope = scopeOf(context)
    now = parseDate(deps.now(), "Publication trusted time")
    serviceId = parseLowercaseUuid(input.serviceId, "Publication service")
    const body = readPersistenceRecord(
      input.body,
      ["expectedVersion"],
      [],
      "Publication command"
    )
    expectedVersion = parsePositiveInteger(
      body.expectedVersion,
      "Publication expected version"
    )
    targetScopeDigest = digestCanonicalRequest({
      actorUserId: scope.ownerUserId,
      operation: PUBLICATION_OPERATION,
      serviceId,
    })
    requestDigest = digestCanonicalRequest({
      operation: PUBLICATION_OPERATION,
      serviceId,
      body: { expectedVersion },
    })
    keyFingerprint = digestCanonicalRequest({
      domain: "service-publication-key-v1",
      targetScopeDigest,
      fingerprint: parseLowercaseSha256Digest(
        input.keyFingerprint,
        "Publication key fingerprint"
      ),
    })
  } catch {
    return { ok: false, code: "VALIDATION_FAILED" }
  }
  try {
    const discloseConflict = async (): Promise<ServicePublicationResult> => {
      const disclosure = await deps.runTransaction(
        context.repositoryContext,
        async (tx) => {
          const authorized = await deps.authorizeOwner(tx, scope, now)
          if (!authorized.ok) return authorized
          const requestedHead =
            await deps.serviceGigs.findPublicationHeadEvidence(
              tx,
              scope,
              serviceId
            )
          if (!requestedHead.ok) return requestedHead
          return requestedHead.value
            ? repositorySuccess(null)
            : repositoryFailure("FORBIDDEN", "Publication disclosure denied")
        }
      )
      return disclosure.ok
        ? { ok: false, code: "IDEMPOTENCY_CONFLICT" }
        : {
            ok: false,
            code:
              disclosure.failure?.code === "FORBIDDEN"
                ? "AUTHORIZATION_DENIED"
                : "UNAVAILABLE",
          }
    }
    const existing = await deps.idempotency.findPublicationClaim(
      context.repositoryContext,
      { actorUserId: scope.ownerUserId, keyFingerprint, targetScopeDigest }
    )
    if (!existing.ok)
      return existing.code === "IDEMPOTENCY_CONFLICT"
        ? await discloseConflict()
        : unavailable()
    let claim = existing.value
    if (claim) {
      if (claim.requestDigest !== requestDigest) {
        return await discloseConflict()
      }
      const recovery = await reconcileServicePublication(
        context,
        { recordId: claim.recordId, serviceId },
        deps
      )
      if (recovery.outcome === "COMPLETE" && recovery.response)
        return {
          ok: true,
          value: recovery.response,
          statusCode: 201,
          idempotent: true,
        }
      if (recovery.outcome !== "RETRYABLE")
        return {
          ok: false,
          code:
            recovery.outcome === "DENIED"
              ? "AUTHORIZATION_DENIED"
              : recovery.outcome === "IN_PROGRESS"
                ? "IN_PROGRESS"
                : "WRITE_OUTCOME_UNCERTAIN",
        }
      const refreshed = await deps.idempotency.findPublicationClaim(
        context.repositoryContext,
        { actorUserId: scope.ownerUserId, keyFingerprint, targetScopeDigest }
      )
      if (!refreshed.ok || !refreshed.value) return unavailable()
      const reacquired = await deps.idempotency.reacquireFailedRetryable(
        context.repositoryContext,
        { claim: refreshed.value, expectedVersion: refreshed.value.version }
      )
      if (!reacquired.ok) return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
      claim = reacquired.value
    } else {
      const publicationId = parseLowercaseUuid(
        deps.uuid(),
        "Reserved publication identity"
      )
      const preflight = await deps.runTransaction(
        context.repositoryContext,
        async (tx) => {
          const authorized = await deps.authorizeOwner(tx, scope, now)
          if (!authorized.ok) return authorized
          const state = await readState(
            deps,
            tx,
            scope,
            serviceId,
            publicationId
          )
          if (!state.ok) return state
          if (state.value.head.version !== expectedVersion) {
            return repositoryFailure(
              "VERSION_CONFLICT",
              "Publication expected version mismatch"
            )
          }
          if (
            state.value.candidate !== null ||
            state.value.media.candidateBindings.length
          ) {
            return repositoryFailure(
              "STATE_CONFLICT",
              PUBLICATION_COMMAND_REASON.PRECOMMAND_STATE_INVALID
            )
          }
          const prepared = deps.prepareContent(
            state.value.head,
            now,
            state.value.media
          )
          if (
            prepared.publicationPolicy.mediaEligibilityMode ===
              "ZERO_MEDIA_ONLY" &&
            state.value.head.content.mediaUploadIds.length
          ) {
            return repositoryFailure(
              "STATE_CONFLICT",
              PUBLICATION_COMMAND_REASON.MEDIA_POLICY_INACTIVE
            )
          }
          return repositorySuccess({ ...state.value, prepared })
        }
      )
      if (!preflight.ok)
        return {
          ok: false,
          code: mapRepositoryFailureToPublication(preflight.failure),
        }
      const { state, head, media, prepared } = preflight.value
      const evidence = parsePublicationEvidence({
        kind: "SERVICE_PUBLICATION_SUBMIT_V1",
        serviceId,
        providerProfileId: scope.providerProfileId,
        expectedVersion,
        trustedAt: now,
        requestId: context.repositoryContext.requestId,
        correlationId: context.repositoryContext.correlationId,
        requestedAuditId: deps.uuid(),
        activatedAuditId: deps.uuid(),
        replacedAuditId: deps.uuid(),
        mediaAuditId: deps.uuid(),
        reservedBindings: head.content.mediaUploadIds.map(
          (uploadId, displayOrder) => {
            const draft = media.roots
              .find((r) => r.root.uploadId === uploadId)
              ?.references.filter(
                (r) =>
                  r.referenceType === "PARENT_BINDING" &&
                  r.subjectType === "service_gig" &&
                  r.subjectId === serviceId &&
                  r.state === "ACTIVE"
              )
            if (
              !draft ||
              draft.length !== 1 ||
              draft[0]!.displayOrder !== displayOrder
            )
              throw new TypeError("Publication draft binding missing")
            return {
              uploadId,
              sourceReferenceId: draft[0]!.referenceId,
              referenceId: deps.uuid(),
              publicMediaRef: deps.publicMediaRef(),
              displayOrder,
              attachAuditId: deps.uuid(),
            }
          }
        ),
        detachAudits: media.formerBindings.map((b) => ({
          referenceId: b.referenceId,
          eventId: deps.uuid(),
        })),
        baseline: state,
        baselineDigest: publicationEvidenceDigest(state),
        result: null,
        resultDigest: null,
      })
      const claimed = await deps.idempotency.claim(context.repositoryContext, {
        recordId: deps.uuid(),
        actorUserId: scope.ownerUserId,
        operation: PUBLICATION_OPERATION,
        targetScopeDigest,
        keyFingerprint,
        requestDigest,
        reservedResourceId: publicationId,
        retentionPolicyVersion:
          prepared.retention.idempotencyPending.retentionPolicyVersion,
        publicationEvidence: evidence,
      })
      if (!claimed.ok)
        return {
          ok: false,
          code:
            claimed.code === "IDEMPOTENCY_CONFLICT"
              ? "IDEMPOTENCY_CONFLICT"
              : "WRITE_OUTCOME_UNCERTAIN",
        }
      if (!claimed.value.claimed) return { ok: false, code: "IN_PROGRESS" }
      claim = claimed.value.record
    }
    const stableClaim = claim
    const e = parsePublicationEvidence(stableClaim.publicationEvidence)
    const txContext = {
      ...context.repositoryContext,
      requestId: e.requestId,
      correlationId: e.correlationId,
      idempotencyKeyDigest: keyFingerprint,
    }
    let terminalRetention: ServiceIdempotencyTerminalRetention | null = null
    const execute = () =>
      deps.runTransaction(txContext, async (tx) => {
        const claimed = await deps.idempotency.findPublicationClaimById(tx, {
          recordId: stableClaim.recordId,
          actorUserId: scope.ownerUserId,
          serviceId,
        })
        if (!claimed.ok) return claimed
        if (
          !claimed.value ||
          claimed.value.state !== "IN_PROGRESS" ||
          claimed.value.version !== stableClaim.version ||
          publicationEvidenceDigest(claimed.value.publicationEvidence) !==
            publicationEvidenceDigest(e)
        )
          return repositoryFailure(
            "STATE_CONFLICT",
            PUBLICATION_COMMAND_REASON.PUBLICATION_CLAIM_CHANGED
          )
        // The serialization write precedes every current tier/capacity authority read.
        const fence = await deps.fences.advanceProviderFence(tx, {
          providerProfileId: scope.providerProfileId,
          updatedAt: e.trustedAt,
        })
        if (!fence.ok) return fence
        if (fence.value.epoch !== (e.baseline.fence?.epoch ?? 0) + 1)
          return repositoryFailure(
            "STATE_CONFLICT",
            PUBLICATION_COMMAND_REASON.PUBLICATION_FENCE_CHANGED
          )
        const authority = await deps.resolveAuthority(tx, scope, e.trustedAt)
        if (!authority.ok) return authority
        if (now.getTime() !== e.trustedAt.getTime()) {
          const currentAuthority = await deps.resolveAuthority(tx, scope, now)
          if (!currentAuthority.ok) return currentAuthority
          if (
            currentAuthority.value.authorityDigest !==
            authority.value.authorityDigest
          )
            return repositoryFailure(
              "STATE_CONFLICT",
              PUBLICATION_COMMAND_REASON.PUBLICATION_AUTHORITY_CHANGED
            )
        }
        const capacity = await deps.serviceGigs.countActivePublicationHeads(
          tx,
          scope
        )
        if (!capacity.ok) return capacity
        if (
          !e.baseline.head.activePublicationId &&
          capacity.value >= authority.value.activeGigLimit
        )
          return repositoryFailure(
            "STATE_CONFLICT",
            PUBLICATION_COMMAND_REASON.PROVIDER_LIMIT_REACHED
          )
        const state = await readState(
          deps,
          tx,
          scope,
          serviceId,
          stableClaim.reservedResourceId,
          e
        )
        if (!state.ok) return state
        const before = { ...state.value.state, fence: e.baseline.fence }
        if (publicationEvidenceDigest(before) !== e.baselineDigest)
          return repositoryFailure(
            "STATE_CONFLICT",
            PUBLICATION_COMMAND_REASON.PUBLICATION_BASELINE_CHANGED
          )
        const { head, former } = state.value
        const prepared = deps.prepareContent(
          head,
          e.trustedAt,
          state.value.media
        )
        if (now.getTime() !== e.trustedAt.getTime()) {
          const currentPrepared = deps.prepareContent(
            head,
            now,
            state.value.media
          )
          if (
            currentPrepared.policyDigest !== prepared.policyDigest ||
            !sameProof(currentPrepared.snapshotInput, prepared.snapshotInput)
          ) {
            return repositoryFailure(
              "STATE_CONFLICT",
              PUBLICATION_COMMAND_REASON.PUBLICATION_POLICY_CHANGED
            )
          }
        }
        terminalRetention = prepared.retention.idempotencyTerminal
        const transition = transitionServiceGigLifecycle(
          {
            version: head.version,
            draftState: head.draftState,
            readinessState: head.readinessState,
            moderationState: head.moderationState,
            visibilityState: head.visibilityState,
            adminSuppressionState: head.adminSuppressionState,
            providerEligibility: "ALLOWED",
          },
          "SUBMIT_PUBLICATION",
          {
            expectedSourceVersion: expectedVersion,
            capabilityAllowed: true,
            moderationRequired: prepared.publicationPolicy.moderationRequired,
            moderationPolicyVersion: prepared.publicationPolicy.policyVersion,
            directActivationAllowed:
              prepared.publicationPolicy.directActivationAllowed,
            hasPendingPublication:
              head.pendingPublicationId !== null ||
              head.pendingModerationCaseId !== null,
            hasActivePublication: former !== null,
            activePublicationDisposition: former?.disposition.dispositionState,
            beneficiaryPublicationReady: true,
          }
        )
        if (
          !transition.accepted ||
          head.adminSuppressionState !== "NONE" ||
          head.retention.deletionState !== "active" ||
          head.retention.deletedAt !== null
        ) {
          if (!transition.accepted) {
            return repositoryFailure(
              "STATE_CONFLICT",
              `transition:${transition.rejectionCode}`
            )
          }
          return repositoryFailure(
            "STATE_CONFLICT",
            PUBLICATION_COMMAND_REASON.LIFECYCLE_INELIGIBLE
          )
        }
        if (
          !serviceFulfillmentIntentV1Schema.safeParse(
            head.content.fulfillmentIntent
          ).success ||
          !sameProof(
            head.content.fulfillmentIntent,
            prepared.snapshotInput.content.fulfillmentIntent
          )
        ) {
          return repositoryFailure(
            "STATE_CONFLICT",
            PUBLICATION_COMMAND_REASON.FULFILLMENT_INTENT_REQUIRED
          )
        }
        const media = await deps.media.apply(tx, {
          head,
          former,
          publicationId: stableClaim.reservedResourceId,
          evidence: e,
          commandDigest: requestDigest,
          keyFingerprint,
          allowTestAuthority: deps.environment === "test",
          zeroMediaOnly:
            prepared.publicationPolicy.mediaEligibilityMode ===
            "ZERO_MEDIA_ONLY",
        })
        if (!media.ok) return media
        const { activeGigLimit, authorityDigest, ...authorityInput } =
          authority.value
        void activeGigLimit
        const snapshot = createServiceGigImmutableSnapshotV2(
          {
            ...prepared.snapshotInput,
            ...authorityInput,
            serviceId,
            publicationId: stableClaim.reservedResourceId,
            ownerUserId: scope.ownerUserId,
            providerProfileId: scope.providerProfileId,
            revision: head.lastPublicationRevision + 1,
            sourceDraftVersion: head.version,
            createdAt: e.trustedAt.toISOString(),
            orderedMedia: media.value,
            validationAuthority: {
              evaluatorVersion: "service-publication-validation-v1",
              validatedAt: e.trustedAt.toISOString(),
              authorityDigest: publicationEvidenceDigest({
                authorityDigest,
                policyDigest: prepared.policyDigest,
                content: prepared.snapshotInput.content,
                release: prepared.snapshotInput.releaseAuthority,
                baselineDigest: e.baselineDigest,
              }),
            },
          },
          prepared.snapshotAuthority
        )
        const candidate: ServicePublicationRecordV2 = {
          publicationId: stableClaim.reservedResourceId,
          serviceId,
          ...scope,
          revision: head.lastPublicationRevision + 1,
          sourceDraftVersion: head.version,
          createdAt: e.trustedAt,
          snapshot,
          disposition: {
            dispositionState: "ACTIVE",
            dispositionVersion: 1,
            submittedAt: e.trustedAt,
            activatedAt: e.trustedAt,
            lastActivatedAt: e.trustedAt,
            rejectedAt: null,
            withdrawnAt: null,
            supersededAt: null,
            dispositionReasonCode: null,
          },
          retention: prepared.retention.publication,
        }
        const inserted = await deps.publications.insertActivePublicationV2(
          tx,
          candidate
        )
        if (!inserted.ok) return inserted
        if (former) {
          const superseded =
            await deps.publications.supersedeActivePublicationV2(tx, {
              former,
              transitionAt: e.trustedAt,
            })
          if (!superseded.ok) return superseded
        }
        const activated =
          await deps.serviceGigs.activateAutomaticPublicationCas(tx, {
            baseline: head,
            publication: inserted.value,
            activatedAt: e.trustedAt,
          })
        if (!activated.ok) return activated
        const finalState = await readState(
          deps,
          tx,
          scope,
          serviceId,
          stableClaim.reservedResourceId,
          e
        )
        if (!finalState.ok) return finalState
        const completedEvidence = parsePublicationEvidence({
          ...e,
          result: finalState.value.state,
          resultDigest: publicationEvidenceDigest(finalState.value.state),
        })
        const proofMetadata = {
          commandRecordId: stableClaim.recordId,
          baselineDigest: e.baselineDigest,
          commandEvidenceDigest: publicationCommandEvidenceDigest(e),
          resultDigest: completedEvidence.resultDigest!,
          priorHeadVersion: head.version,
          nextHeadVersion: activated.value.version,
          providerFenceEpoch: fence.value.epoch,
        }
        const events: Pick<
          ServiceGigAuditEventRecord,
          | "eventId"
          | "actionCode"
          | "fromStateCode"
          | "toStateCode"
          | "metadata"
        >[] = [
          {
            eventId: e.requestedAuditId,
            actionCode: "service_gig.publication.requested",
            fromStateCode: head.draftState,
            toStateCode: "SUBMITTED",
            metadata: {
              ...proofMetadata,
              sourceVersion: head.version,
              publicationPolicyVersion:
                prepared.publicationPolicy.policyVersion,
            },
          },
          {
            eventId: e.activatedAuditId,
            actionCode: "service_gig.publication.activated",
            fromStateCode: null,
            toStateCode: "ACTIVE",
            metadata: proofMetadata,
          },
        ]
        if (former)
          events.push({
            eventId: e.replacedAuditId,
            actionCode: "service_gig.active_revision.replaced",
            fromStateCode: "ACTIVE",
            toStateCode: "ACTIVE",
            metadata: {
              ...proofMetadata,
              priorPublicationId: former.publicationId,
              priorRevision: former.revision,
            },
          })
        if (e.reservedBindings.length || e.detachAudits.length)
          events.push({
            eventId: e.mediaAuditId,
            actionCode: "service_gig.media_binding.changed",
            fromStateCode: null,
            toStateCode: null,
            metadata: {
              ...proofMetadata,
              mutationKind: "publication-replacement",
              addedUploadIds: e.reservedBindings.map((b) => b.uploadId),
              addedUploadVersions: e.reservedBindings.map(
                (b) =>
                  finalState.value.state.roots.find(
                    (r) => r.uploadId === b.uploadId
                  )!.version
              ),
              removedUploadIds: e.baseline.bindings.map((b) => b.uploadId),
              removedUploadVersions: e.baseline.bindings.map(
                (b) =>
                  finalState.value.state.roots.find(
                    (r) => r.uploadId === b.uploadId
                  )!.version
              ),
              beforeOrderedSetDigest: digestCanonicalRequest(
                e.baseline.bindings
              ),
              afterOrderedSetDigest: digestCanonicalRequest(
                completedEvidence.result!.bindings
              ),
            },
          })
        for (const event of events) {
          const appended = await deps.audit.append(tx, {
            ...event,
            targetType: "service_gig",
            targetId: serviceId,
            publicationId: candidate.publicationId,
            publicationRevision: candidate.revision,
            actorType: "user",
            actorId: scope.ownerUserId,
            ...scope,
            reasonCode: null,
            requestId: e.requestId,
            correlationId: e.correlationId,
            idempotencyKeyFingerprintRef: keyFingerprint,
            policyVersions: {
              pricing:
                prepared.snapshotInput.policyAuthority.pricingPolicyVersion,
              contact:
                prepared.snapshotInput.policyAuthority.contactPolicyVersion,
              publication:
                prepared.snapshotInput.policyAuthority.publicationPolicyVersion,
              retention:
                prepared.snapshotInput.policyAuthority.retentionPolicyVersion,
            },
            occurredAt: e.trustedAt,
            createdAt: e.trustedAt,
            retention: prepared.retention.audit,
          })
          if (!appended.ok) return appended
        }
        const completed = await deps.idempotency.completeInTransaction(tx, {
          claim: stableClaim,
          expectedVersion: stableClaim.version,
          safeResponseRef: safeResponse(stableClaim),
          terminalRetention: prepared.retention.idempotencyTerminal,
          publicationEvidence: completedEvidence,
        })
        if (!completed.ok) return completed
        return repositorySuccess(completed.value.safeResponseRef!)
      })
    let outcome: Awaited<ReturnType<typeof execute>>
    try {
      outcome = await execute()
    } catch {
      // A runner/cleanup exception after a candidate was produced cannot establish abort.
      outcome = {
        ok: false,
        code: "UNKNOWN_COMMIT_RESULT",
        mayHaveCommitted: true,
        retryBusinessCommand: false,
      }
    }
    if (outcome.ok)
      return {
        ok: true,
        value: outcome.value,
        statusCode: 201,
        idempotent: false,
      }
    if (outcome.mayHaveCommitted) {
      try {
        await deps.idempotency.markUnknownCommitForReconciliation(
          context.repositoryContext,
          {
            claim: stableClaim,
            expectedVersion: stableClaim.version,
            reconcileAfter: new Date(now.getTime() + 60_000),
          }
        )
      } catch {
        /* Expired IN_PROGRESS is also included in durable recovery. */
      }
      return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
    }
    const recorded = await deps.idempotency.recordKnownFailure(
      context.repositoryContext,
      {
        claim: stableClaim,
        expectedVersion: stableClaim.version,
        state: "FAILED_RETRYABLE",
        safeResponseRef: {
          resourceType: "service_publication",
          resourceId: stableClaim.reservedResourceId,
          resourceVersion: null,
          statusCode: 503,
        },
        terminalRetention: terminalRetention ?? {
          retentionPolicyVersion: stableClaim.retentionPolicyVersion,
          purgeAfter: null,
        },
      }
    )
    return recorded.ok
      ? {
          ok: false,
          code: mapRepositoryFailureToPublication(outcome.failure),
        }
      : { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
  } catch (error) {
    rethrowMongoTransactionControlError(error)
    return unavailable()
  }
}
