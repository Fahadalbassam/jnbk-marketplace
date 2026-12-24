import "server-only"

import { randomUUID } from "node:crypto"
import type { Collection, Db, Filter, UpdateFilter } from "mongodb"

import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  assertTransactionalSystemWorkerRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
  type TransactionalSystemWorkerRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { PersistenceDocumentError } from "@/lib/db/repositories/service-persistence"
import {
  mapUploadGovernanceWorkDocumentToRecord,
  mapUploadGovernanceWorkToDocument,
  UPLOAD_GOVERNANCE_WORK_PROJECTION,
  type UploadGovernanceWorkDocumentV1,
} from "@/lib/db/repositories/upload-governance-work-document"
import {
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS,
  GOVERNANCE_WORK_LEASE_DURATION_MS,
  GOVERNANCE_WORKER_PRINCIPAL_TYPE,
  SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_CLASS,
  SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION,
  computeGovernanceWorkNextAttemptAt,
  digestGovernanceAttemptReceipt,
  digestGovernanceClaimReceipt,
  evaluateGovernanceWorkResultAuthority,
  governanceWorkProviderCodeForStage,
  governanceWorkProviderCodeMatchesStage,
  classifyGovernanceWorkProviderCode,
  isGovernanceWorkTerminalStatus,
  isServiceMediaStageFailureForPersistence,
  isServerInternalGovernanceWorkerPrincipal,
  newGovernanceAttemptId,
  newGovernanceLeaseId,
  type GovernanceWorkerPrincipal,
  type GovernanceWorkStaleDiscardEvent,
  type ServiceMediaExecutionAuthorityMode,
  type UploadGovernanceClaimReceiptV1,
  type UploadGovernanceWorkAttemptReceiptV1,
  type UploadGovernanceWorkRecordV1,
  type UploadGovernanceWorkStage,
  type UploadTargetObjectManifestV2,
  validateServiceMediaTargetManifestV2,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  UPLOAD_GOVERNANCE_TERMINAL_WORK_STATUSES,
} from "@/lib/uploads/governance-work"
import {
  UPLOAD_DECISION_RESULTS,
  UPLOAD_STATES,
  type UploadDecisionResult,
  type UploadState,
} from "@/lib/uploads/contracts"
import { uploadFailure, uploadSuccess, type UploadResult } from "@/lib/uploads/errors"
import { isLocallyAuthorizedServiceMediaProductionTargetManifestV2 } from "@/lib/uploads/manifest"
import { SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER } from "@/lib/uploads/policy"
import {
  getApprovedUploadEvidenceRetentionPolicy,
  isExactUploadEvidenceRetentionPolicy,
  recomputeUploadEvidenceRetentionPolicyDigest,
  type UploadEvidenceRetentionPolicy,
} from "@/lib/uploads/retention"
import {
  createUploadGovernanceWorkAuditDocument,
  parseUploadAuditDocument,
  parseUploadGovernanceWorkAuditDocument,
  type UploadAuditEventDocument,
  type UploadGovernanceWorkAuditEventDocumentV1,
} from "@/lib/uploads/audit"
import type { InternalUserId } from "@/lib/db/object-id"
import { isServiceMediaStageFailureForOperation } from "@/lib/uploads/service-media-governance-coordinator"

type ServiceMediaGovernanceDecisionType =
  (typeof SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER)[number]

export type EnqueueGovernanceWorkInput = Readonly<{
  workId?: string
  uploadId: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  stage: UploadGovernanceWorkStage
  providerCode?: string
  policyId: string
  policyVersion: string
  policyDigest: string
  rootVersionAtEnqueue: number
  governanceEpochAtEnqueue: number
  scheduleOriginAt: Date
}>

type GovernanceWorkAuthorityFence = Readonly<{
  rootVersion: number
  governanceEpoch: number
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  stage: UploadGovernanceWorkStage
  policyId: string
  policyVersion: string
  policyDigest: string
  providerCode: string
}>

export type ClaimGovernanceWorkInput = GovernanceWorkAuthorityFence & Readonly<{
  workId: string
  expectedWorkVersion: number
  expectedRootVersion: number
  principal: GovernanceWorkerPrincipal
  attemptId?: string
  leaseId?: string
  now: Date
}>

export type SubmitGovernanceWorkResultInput = GovernanceWorkAuthorityFence & Readonly<{
  workId: string
  expectedWorkVersion: number
  principal: GovernanceWorkerPrincipal
  attemptId: string
  leaseId: string
  claimReceiptDigest: string
  result: UploadGovernanceWorkAttemptReceiptV1["result"]
  failureClass?: UploadGovernanceWorkAttemptReceiptV1["failureClass"]
  failureDisposition?: UploadGovernanceWorkAttemptReceiptV1["failureDisposition"]
  failureCode?: string | null
  normalizedEvidenceDigest?: string | null
  now: Date
}>

export type ReclaimGovernanceWorkInput = GovernanceWorkAuthorityFence & Readonly<{
  workId: string
  expectedWorkVersion: number
  leaseId: string
  expiredLeaseOwnerId: string
  claimReceiptDigest: string
  principal: GovernanceWorkerPrincipal
  now: Date
}>

export type MutateGovernanceWorkInput = GovernanceWorkAuthorityFence & Readonly<{
  workId: string
  expectedWorkVersion: number
  principal: GovernanceWorkerPrincipal
  now: Date
}>

export type RevalidateGovernanceWorkInput = MutateGovernanceWorkInput &
  Readonly<{ expectedLastAttemptReceiptDigest: string }>

export type MutateLeasedGovernanceWorkInput = MutateGovernanceWorkInput & Readonly<{
  attemptId: string
  leaseId: string
  claimReceiptDigest: string
}>

type InMemoryGovernanceWorkStore = Map<string, UploadGovernanceWorkDocumentV1>

type InMemoryGovernanceWorkRepositoryDependencies = Readonly<{
  store?: InMemoryGovernanceWorkStore
  newWorkId?: () => string
  newAttemptId?: () => string
  newLeaseId?: () => string
  revalidationLinks?: readonly GovernanceWorkRevalidationLink[]
  rootHoldLinks?: readonly GovernanceRootHoldLink[]
}>

type GovernanceWorkRevalidationLink = Readonly<{
  workId: string
  afterWorkVersion: number
  rootVersion: number
  governanceEpoch: number
}>

type GovernanceRootHoldLink = Readonly<{
  actionCode: "upload.hold.applied" | "upload.hold.cleared"
  beforeRootVersion: number
  rootVersion: number
  governanceEpoch: number
}>

const STAGED_RETENTION_DIGEST = recomputeUploadEvidenceRetentionPolicyDigest({
  retentionClass: "service-media-staged-derivative-byte-v1",
  policyVersion: SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION,
  authorityEpoch: 1,
  evidencePurgeAfter: null,
})

function cloneDocument(
  document: UploadGovernanceWorkDocumentV1
): UploadGovernanceWorkDocumentV1 {
  return mapUploadGovernanceWorkToDocument(
    mapUploadGovernanceWorkDocumentToRecord(document)
  )
}

function principalAccepted(principal: GovernanceWorkerPrincipal): boolean {
  return isServerInternalGovernanceWorkerPrincipal(principal)
}

function fenceMatches(
  work: UploadGovernanceWorkRecordV1,
  fence: GovernanceWorkAuthorityFence
): boolean {
  return (
    work.stage === fence.stage &&
    work.sourceManifestDigest === fence.sourceManifestDigest &&
    work.sourceObjectVersion === fence.sourceObjectVersion &&
    work.sourceSha256 === fence.sourceSha256 &&
    work.sourceSizeBytes === fence.sourceSizeBytes &&
    work.policyId === fence.policyId &&
    work.policyVersion === fence.policyVersion &&
    work.policyDigest === fence.policyDigest &&
    work.providerCode === fence.providerCode
  )
}

function failureSemanticsAreValid(input: SubmitGovernanceWorkResultInput): boolean {
  const failureClass = input.failureClass ?? null
  const disposition = input.failureDisposition ?? null
  const code = input.failureCode ?? null
  const evidence = input.normalizedEvidenceDigest ?? null
  if (input.result === "SAFE") {
    return failureClass === null && disposition === null && code === null && evidence !== null
  }
  const mode = classifyGovernanceWorkProviderCode(input.stage, input.providerCode)
  if (
    mode === null ||
    !isServiceMediaStageFailureForPersistence(
      { failureClass, failureDisposition: disposition, failureCode: code },
      input.stage,
      mode
    )
  ) {
    return false
  }
  if (input.result === "POLICY_REJECTED") {
    return disposition === "TERMINAL_REJECT"
  }
  if (input.result === "RETRYABLE_FAILURE") {
    return disposition === "RETRYABLE_TO_MAX_FIVE"
  }
  return disposition !== "RETRYABLE_TO_MAX_FIVE"
}

function replayGovernanceRootPair(
  work: UploadGovernanceWorkRecordV1,
  revalidationLinks: readonly GovernanceWorkRevalidationLink[],
  rootHoldLinks: readonly GovernanceRootHoldLink[] = Object.freeze([])
): Readonly<{ rootVersion: number; governanceEpoch: number }> | null {
  let rootVersion = work.rootVersionAtEnqueue
  let governanceEpoch = work.governanceEpochAtEnqueue
  const links = revalidationLinks
    .filter((link) => link.workId === work.workId)
    .sort((left, right) => left.afterWorkVersion - right.afterWorkVersion)
  if (
    links.some(
      (link, index) =>
        !Number.isSafeInteger(link.afterWorkVersion) ||
        link.afterWorkVersion < 1 ||
        link.afterWorkVersion > work.version ||
        !Number.isSafeInteger(link.rootVersion) ||
        link.rootVersion < 1 ||
        !Number.isSafeInteger(link.governanceEpoch) ||
        link.governanceEpoch < 0 ||
        (index > 0 &&
          links[index - 1]!.afterWorkVersion >= link.afterWorkVersion)
    )
  ) {
    return null
  }
  const holds = [...rootHoldLinks].sort(
    (left, right) => left.beforeRootVersion - right.beforeRootVersion
  )
  if (
    holds.length % 2 !== 0 ||
    holds.some(
      (link, index) =>
        !Number.isSafeInteger(link.beforeRootVersion) ||
        link.beforeRootVersion < 1 ||
        !Number.isSafeInteger(link.rootVersion) ||
        link.rootVersion !== link.beforeRootVersion + 1 ||
        !Number.isSafeInteger(link.governanceEpoch) ||
        link.governanceEpoch < 0 ||
        link.actionCode !==
          (index % 2 === 0
            ? "upload.hold.applied"
            : "upload.hold.cleared") ||
        (index > 0 &&
          holds[index - 1]!.rootVersion !== link.beforeRootVersion) ||
        (index % 2 === 1 &&
          holds[index - 1]!.governanceEpoch !== link.governanceEpoch)
    )
  ) {
    return null
  }
  let holdIndex = 0
  const applyRootHoldLinks = (): boolean => {
    while (
      holdIndex < holds.length &&
      holds[holdIndex]!.beforeRootVersion <= rootVersion
    ) {
      const link = holds[holdIndex]!
      if (
        link.beforeRootVersion !== rootVersion ||
        link.governanceEpoch !== governanceEpoch
      ) {
        return false
      }
      rootVersion = link.rootVersion
      holdIndex += 1
    }
    return true
  }
  let linkIndex = 0
  const applyLinksThrough = (workVersion: number): boolean => {
    if (!applyRootHoldLinks()) return false
    while (
      linkIndex < links.length &&
      links[linkIndex]!.afterWorkVersion <= workVersion
    ) {
      rootVersion = links[linkIndex]!.rootVersion
      governanceEpoch = links[linkIndex]!.governanceEpoch
      linkIndex += 1
      if (!applyRootHoldLinks()) return false
    }
    return true
  }
  for (const attempt of work.attempts) {
    if (!applyLinksThrough(attempt.claim.expectedWorkVersion)) return null
    if (
      attempt.claim.rootVersionAtClaim !== rootVersion ||
      attempt.claim.governanceEpochAtClaim !== governanceEpoch
    ) {
      return null
    }
    if (attempt.normalizedEvidenceDigest !== null) {
      rootVersion += 1
      governanceEpoch += 1
    }
    if (!applyRootHoldLinks()) return null
  }
  if (!applyLinksThrough(work.version) || holdIndex !== holds.length) return null
  return Object.freeze({ rootVersion, governanceEpoch })
}

function sameStagedTarget(
  left: UploadTargetObjectManifestV2,
  right: UploadTargetObjectManifestV2
): boolean {
  return (
    left.variant === right.variant &&
    left.manifestDigest === right.manifestDigest &&
    left.immutableObjectProof.proofDigest ===
      right.immutableObjectProof.proofDigest
  )
}

function isMonotonicProductionProofRefresh(
  current: UploadTargetObjectManifestV2,
  next: UploadTargetObjectManifestV2
): boolean {
  const currentProof = current.immutableObjectProof
  const nextProof = next.immutableObjectProof
  const currentBoundAt = new Date(current.boundAtIso)
  const nextBoundAt = new Date(next.boundAtIso)
  return (
    !sameStagedTarget(current, next) &&
    current.schemaVersion === 2 &&
    next.schemaVersion === 2 &&
    current.role === "PUBLIC_DERIVATIVE" &&
    next.role === current.role &&
    current.variant === next.variant &&
    current.storageProvider === "R2" &&
    next.storageProvider === current.storageProvider &&
    current.bucketCode === "public_derivative" &&
    next.bucketCode === current.bucketCode &&
    current.objectKey === next.objectKey &&
    current.objectVersion === next.objectVersion &&
    current.checksumAlgorithm === next.checksumAlgorithm &&
    current.checksumDigest === next.checksumDigest &&
    current.actualSizeBytes === next.actualSizeBytes &&
    current.detectedMimeType === next.detectedMimeType &&
    current.sourceManifestDigest === next.sourceManifestDigest &&
    current.relationshipType === next.relationshipType &&
    current.transformPolicyId === next.transformPolicyId &&
    current.transformPolicyVersion === next.transformPolicyVersion &&
    current.transformParametersDigest === next.transformParametersDigest &&
    current.bindingPolicyId === next.bindingPolicyId &&
    current.bindingPolicyVersion === next.bindingPolicyVersion &&
    current.targetMaximumWidth === next.targetMaximumWidth &&
    current.variantTransformAuthorityDigest ===
      next.variantTransformAuthorityDigest &&
    currentProof.schemaVersion === nextProof.schemaVersion &&
    currentProof.storageProvider === "R2" &&
    nextProof.storageProvider === currentProof.storageProvider &&
    currentProof.logicalBucketCode === "public_derivative" &&
    nextProof.logicalBucketCode === currentProof.logicalBucketCode &&
    currentProof.objectIdentityDigest === nextProof.objectIdentityDigest &&
    currentProof.applicationObjectVersion ===
      nextProof.applicationObjectVersion &&
    currentProof.storageEntityTag === nextProof.storageEntityTag &&
    currentProof.exactSizeBytes === nextProof.exactSizeBytes &&
    currentProof.sha256 === nextProof.sha256 &&
    currentProof.contentType === nextProof.contentType &&
    currentProof.sourceManifestDigest === nextProof.sourceManifestDigest &&
    currentProof.transformParametersDigest ===
      nextProof.transformParametersDigest &&
    currentProof.variantTransformAuthorityDigest ===
      nextProof.variantTransformAuthorityDigest &&
    currentProof.technicalVariant === nextProof.technicalVariant &&
    currentProof.targetMaximumWidth === nextProof.targetMaximumWidth &&
    currentProof.conditionalCreate === nextProof.conditionalCreate &&
    currentProof.postWriteReadVerified === nextProof.postWriteReadVerified &&
    Number.isFinite(currentBoundAt.getTime()) &&
    Number.isFinite(nextBoundAt.getTime()) &&
    nextProof.verifiedAt.getTime() >= currentProof.verifiedAt.getTime() &&
    nextBoundAt.getTime() >= currentBoundAt.getTime() &&
    nextBoundAt.getTime() >= nextProof.verifiedAt.getTime()
  )
}

/** Explicit deterministic in-memory compatibility fake. Never production IO. */
export class UploadGovernanceWorkRepository {
  private readonly store: InMemoryGovernanceWorkStore
  private readonly staleDiscards: GovernanceWorkStaleDiscardEvent[] = []
  private readonly newWorkId: () => string
  private readonly newAttemptId: () => string
  private readonly newLeaseId: () => string
  private readonly revalidationLinks: GovernanceWorkRevalidationLink[]
  private readonly rootHoldLinks: GovernanceRootHoldLink[]

  constructor(deps: InMemoryGovernanceWorkRepositoryDependencies = {}) {
    this.store = deps.store ?? new Map()
    this.newWorkId = deps.newWorkId ?? randomUUID
    this.newAttemptId = deps.newAttemptId ?? newGovernanceAttemptId
    this.newLeaseId = deps.newLeaseId ?? newGovernanceLeaseId
    this.revalidationLinks = [...(deps.revalidationLinks ?? [])]
    this.rootHoldLinks = [...(deps.rootHoldLinks ?? [])]
  }

  documents(): readonly UploadGovernanceWorkDocumentV1[] {
    return Object.freeze([...this.store.values()].map(cloneDocument))
  }

  staleDiscardEvents(): readonly GovernanceWorkStaleDiscardEvent[] {
    return Object.freeze(
      this.staleDiscards.map((event) =>
        Object.freeze({ ...event, occurredAt: new Date(event.occurredAt.getTime()) })
      )
    )
  }

  private recordStaleDiscard(
    workId: string,
    reason: GovernanceWorkStaleDiscardEvent["reason"],
    occurredAt: Date
  ): void {
    this.staleDiscards.push(
      Object.freeze({
        actionCode: "upload.governance_result.stale_discarded",
        workId,
        reason,
        occurredAt: new Date(occurredAt.getTime()),
      })
    )
  }

  getById(workId: string): UploadGovernanceWorkRecordV1 | null {
    const document = this.store.get(workId)
    return document ? mapUploadGovernanceWorkDocumentToRecord(document) : null
  }

  private terminalDisposition(
    work: UploadGovernanceWorkRecordV1,
    now: Date
  ): Pick<
    UploadGovernanceWorkRecordV1,
    | "stagedTargetDisposition"
    | "stagedTargetRetentionAnchorAt"
    | "stagedTargetDeletionEligibleAt"
  > {
    if (
      work.stagedTargets.length === 0 ||
      work.stagedTargetDisposition === "COMMITTED"
    ) {
      return Object.freeze({
        stagedTargetDisposition: work.stagedTargetDisposition,
        stagedTargetRetentionAnchorAt: work.stagedTargetRetentionAnchorAt,
        stagedTargetDeletionEligibleAt: work.stagedTargetDeletionEligibleAt,
      })
    }
    const anchor = work.stagedTargetRetentionAnchorAt ?? new Date(now.getTime())
    return Object.freeze({
      stagedTargetDisposition: "ORPHAN_RECONCILIATION_REQUIRED",
      stagedTargetRetentionAnchorAt: anchor,
      stagedTargetDeletionEligibleAt:
        work.stagedTargetDeletionEligibleAt ??
        new Date(anchor.getTime() + 30 * 24 * 60 * 60_000),
    })
  }

  enqueue(
    principal: GovernanceWorkerPrincipal,
    input: EnqueueGovernanceWorkInput,
    now: Date
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(principal)) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const workId = input.workId ?? this.newWorkId()
    const providerCode =
      input.providerCode ?? governanceWorkProviderCodeForStage(input.stage)
    if (
      providerCode === null ||
      !governanceWorkProviderCodeMatchesStage(input.stage, providerCode)
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const nextAttemptAt = computeGovernanceWorkNextAttemptAt(
      input.scheduleOriginAt,
      1,
      workId
    )
    const record: UploadGovernanceWorkRecordV1 = Object.freeze({
      workId,
      uploadId: input.uploadId,
      sourceManifestDigest: input.sourceManifestDigest,
      sourceObjectVersion: input.sourceObjectVersion,
      sourceSha256: input.sourceSha256,
      sourceSizeBytes: input.sourceSizeBytes,
      stage: input.stage,
      status: "PENDING",
      providerCode,
      policyId: input.policyId,
      policyVersion: input.policyVersion,
      policyDigest: input.policyDigest,
      rootVersionAtEnqueue: input.rootVersionAtEnqueue,
      governanceEpochAtEnqueue: input.governanceEpochAtEnqueue,
      scheduleOriginAt: new Date(input.scheduleOriginAt.getTime()),
      nextAttemptAt,
      attemptCount: 0,
      activeLease: null,
      attempts: Object.freeze([]),
      stagedTargets: Object.freeze([]),
      stagedTargetDisposition: "NONE",
      stagedTargetRetentionClass: SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_CLASS,
      stagedTargetRetentionPolicyVersion:
        SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION,
      stagedTargetRetentionPolicyDigest: STAGED_RETENTION_DIGEST,
      stagedTargetRetentionAnchorAt: null,
      stagedTargetDeletionEligibleAt: null,
      version: 1,
      createdAt: new Date(now.getTime()),
      updatedAt: new Date(now.getTime()),
    })
    const document = mapUploadGovernanceWorkToDocument(record)
    if (this.store.has(workId)) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_CONFLICT",
          "Work state conflict"
      )
    }
    for (const existing of this.store.values()) {
      if (
        existing.uploadId === input.uploadId &&
        existing.sourceManifestDigest === input.sourceManifestDigest &&
        !isGovernanceWorkTerminalStatus(existing.status)
      ) {
        return uploadFailure(
          "UPLOAD_GOVERNANCE_WORK_CONFLICT",
          "Work state conflict"
        )
      }
    }
    this.store.set(workId, document)
    return uploadSuccess(record)
  }

  claim(
    input: ClaimGovernanceWorkInput
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(input.principal)) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_CONFLICT",
        "Work state conflict"
      )
    }
    const current = this.store.get(input.workId)
    if (!current) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_STALE",
        "Work state conflict"
      )
    }
    const work = mapUploadGovernanceWorkDocumentToRecord(current)
    if (isGovernanceWorkTerminalStatus(work.status)) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_STALE",
        "Work state conflict"
      )
    }
    if (work.version !== input.expectedWorkVersion) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_STALE",
        "Work state conflict"
      )
    }
    const replayedRoot = replayGovernanceRootPair(
      work,
      this.revalidationLinks,
      this.rootHoldLinks
    )
    if (
      input.expectedRootVersion !== input.rootVersion ||
      !fenceMatches(work, input) ||
      replayedRoot === null ||
      input.rootVersion !== replayedRoot.rootVersion ||
      input.governanceEpoch !== replayedRoot.governanceEpoch
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    }
    if (!["PENDING", "RETRY_WAIT"].includes(work.status)) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_CONFLICT",
        "Work state conflict"
      )
    }
    if (
      work.nextAttemptAt !== null &&
      work.nextAttemptAt.getTime() > input.now.getTime()
    ) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_CONFLICT",
        "Work state conflict"
      )
    }
    if (work.attemptCount >= GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_CONFLICT",
        "Work state conflict"
      )
    }
    const attemptNumber = work.attemptCount + 1
    const attemptId = input.attemptId ?? this.newAttemptId()
    const leaseId = input.leaseId ?? this.newLeaseId()
    const expiresAt = new Date(
      input.now.getTime() +
        GOVERNANCE_WORK_LEASE_DURATION_MS[work.stage]
    )
    const claimFacts = Object.freeze({
      schemaVersion: 1 as const,
      workId: work.workId,
      uploadId: work.uploadId,
      stage: work.stage,
      expectedWorkVersion: work.version,
      claimedWorkVersion: work.version + 1,
      expectedRootVersion: input.expectedRootVersion,
      rootVersionAtClaim: input.rootVersion,
      governanceEpochAtClaim: input.governanceEpoch,
      sourceManifestDigest: work.sourceManifestDigest,
      sourceObjectVersion: work.sourceObjectVersion,
      sourceSha256: work.sourceSha256,
      sourceSizeBytes: work.sourceSizeBytes,
      policyId: work.policyId,
      policyVersion: work.policyVersion,
      policyDigest: work.policyDigest,
      providerCode: work.providerCode,
      attemptId,
      leaseId,
      leaseOwnerId: input.principal.leaseOwnerId,
      attemptNumber,
      workerPrincipalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
      claimedAt: new Date(input.now.getTime()),
      expiresAt,
    })
    const activeLease: UploadGovernanceClaimReceiptV1 = Object.freeze({
      ...claimFacts,
      claimReceiptDigest: digestGovernanceClaimReceipt(claimFacts),
    })
    const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...work,
      status: "LEASED",
      version: work.version + 1,
      attemptCount: attemptNumber,
      activeLease,
      nextAttemptAt: null,
      updatedAt: new Date(input.now.getTime()),
    })
    this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
    return uploadSuccess(updated)
  }

  reclaimExpiredLease(
    input: ReclaimGovernanceWorkInput
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(input.principal)) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const current = this.store.get(input.workId)
    if (!current) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_STALE",
        "Work state conflict"
      )
    }
    const work = mapUploadGovernanceWorkDocumentToRecord(current)
    const lease = work.activeLease
    if (
      work.version !== input.expectedWorkVersion ||
      !fenceMatches(work, input) ||
      lease?.rootVersionAtClaim !== input.rootVersion ||
      lease?.governanceEpochAtClaim !== input.governanceEpoch ||
      lease?.leaseId !== input.leaseId ||
      lease?.leaseOwnerId !== input.expiredLeaseOwnerId ||
      input.principal.leaseOwnerId === input.expiredLeaseOwnerId ||
      lease?.claimReceiptDigest !== input.claimReceiptDigest
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    }
    if (work.status !== "LEASED" || !lease) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_CONFLICT",
        "Work state conflict"
      )
    }
    if (lease.expiresAt.getTime() > input.now.getTime()) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_CONFLICT",
        "Work state conflict"
      )
    }
    const attemptReceiptFacts = Object.freeze({
      claim: lease,
      result: "RETRYABLE_FAILURE" as const,
      failureClass: "PROVIDER_TIMEOUT" as const,
      failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      failureCode: "LEASE_EXPIRED",
      normalizedEvidenceDigest: null,
      finishedAt: new Date(input.now.getTime()),
    })
    const attemptReceipt: UploadGovernanceWorkAttemptReceiptV1 = Object.freeze({
      ...attemptReceiptFacts,
      attemptReceiptDigest: digestGovernanceAttemptReceipt(attemptReceiptFacts),
    })
    return this.archiveAttemptAndScheduleRetry(work, attemptReceipt, input.now)
  }

  block(
    input: MutateGovernanceWorkInput
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(input.principal)) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const current = this.store.get(input.workId)
    if (!current) return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    const work = mapUploadGovernanceWorkDocumentToRecord(current)
    if (
      work.version !== input.expectedWorkVersion ||
      !fenceMatches(work, input) ||
      work.activeLease !== null ||
      !["PENDING", "RETRY_WAIT"].includes(work.status)
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    }
    const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...work,
      status: "BLOCKED",
      nextAttemptAt: null,
      version: work.version + 1,
      updatedAt: new Date(input.now.getTime()),
    })
    this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
    return uploadSuccess(updated)
  }

  revalidate(
    input: MutateGovernanceWorkInput
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(input.principal)) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const current = this.store.get(input.workId)
    if (!current) return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    const work = mapUploadGovernanceWorkDocumentToRecord(current)
    if (
      work.version !== input.expectedWorkVersion ||
      !fenceMatches(work, input) ||
      work.status !== "BLOCKED"
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    }
    const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...work,
      status: "RETRY_WAIT",
      nextAttemptAt: computeGovernanceWorkNextAttemptAt(
        work.scheduleOriginAt,
        work.attemptCount + 1,
        work.workId
      ),
      version: work.version + 1,
      updatedAt: new Date(input.now.getTime()),
    })
    this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
    this.revalidationLinks.push(
      Object.freeze({
        workId: work.workId,
        afterWorkVersion: updated.version,
        rootVersion: input.rootVersion,
        governanceEpoch: input.governanceEpoch,
      })
    )
    return uploadSuccess(updated)
  }

  cancel(
    input: MutateGovernanceWorkInput
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(input.principal)) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const current = this.store.get(input.workId)
    if (!current) return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    const work = mapUploadGovernanceWorkDocumentToRecord(current)
    if (
      work.version !== input.expectedWorkVersion ||
      !fenceMatches(work, input) ||
      work.activeLease !== null ||
      isGovernanceWorkTerminalStatus(work.status)
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    }
    const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...work,
      ...this.terminalDisposition(work, input.now),
      status: "CANCELLED",
      nextAttemptAt: null,
      version: work.version + 1,
      updatedAt: new Date(input.now.getTime()),
    })
    this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
    return uploadSuccess(updated)
  }

  stageDerivativeTarget(
    input: MutateLeasedGovernanceWorkInput,
    target: UploadTargetObjectManifestV2
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(input.principal)) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    if (
      target.storageProvider === "R2" &&
      !isLocallyAuthorizedServiceMediaProductionTargetManifestV2(target)
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const current = this.store.get(input.workId)
    if (!current) return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    const work = mapUploadGovernanceWorkDocumentToRecord(current)
    const lease = work.activeLease
    const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS.find((value) => value.variant === target.variant)
    const expectedSlot =
      SERVICE_MEDIA_EXACT_TARGET_SLOTS[work.stagedTargets.length]
    const existingTarget = work.stagedTargets.find(
      (value) => value.variant === target.variant
    )
    const refreshesExistingTarget =
      existingTarget !== undefined &&
      isMonotonicProductionProofRefresh(existingTarget, target)
    if (
      existingTarget &&
      work.version === input.expectedWorkVersion &&
      fenceMatches(work, input) &&
      work.stage === "DERIVATIVES" &&
      work.status === "LEASED" &&
      lease?.attemptId === input.attemptId &&
      lease.leaseId === input.leaseId &&
      lease.leaseOwnerId === input.principal.leaseOwnerId &&
      lease.claimReceiptDigest === input.claimReceiptDigest &&
      lease.expiresAt.getTime() > input.now.getTime() &&
      sameStagedTarget(existingTarget, target)
    ) {
      return uploadSuccess(work)
    }
    if (
      work.version !== input.expectedWorkVersion ||
      !fenceMatches(work, input) ||
      work.stage !== "DERIVATIVES" ||
      work.status !== "LEASED" ||
      !lease ||
      lease.attemptId !== input.attemptId ||
      lease.leaseId !== input.leaseId ||
      lease.leaseOwnerId !== input.principal.leaseOwnerId ||
      lease.claimReceiptDigest !== input.claimReceiptDigest ||
      lease.expiresAt.getTime() <= input.now.getTime() ||
      !slot ||
      (existingTarget === undefined && expectedSlot?.variant !== slot.variant) ||
      (existingTarget !== undefined && !refreshesExistingTarget) ||
      (target.storageProvider === "TEST_FAKE" &&
        !validateServiceMediaTargetManifestV2(
          {
            manifestDigest: work.sourceManifestDigest,
            objectVersion: work.sourceObjectVersion,
            checksumDigest: work.sourceSha256,
            actualSizeBytes: work.sourceSizeBytes,
          },
          target,
          slot
        ))
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    }
    const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...work,
      stagedTargets: Object.freeze(
        existingTarget === undefined
          ? [...work.stagedTargets, target]
          : work.stagedTargets.map((value) =>
              value.variant === target.variant ? target : value
            )
      ),
      stagedTargetDisposition: "ACTIVE_PRIVATE",
      version: work.version + 1,
      updatedAt: new Date(input.now.getTime()),
    })
    this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
    return uploadSuccess(updated)
  }

  commitStagedTargetSet(
    input: MutateLeasedGovernanceWorkInput
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(input.principal)) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const current = this.store.get(input.workId)
    if (!current) return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    const work = mapUploadGovernanceWorkDocumentToRecord(current)
    const lease = work.activeLease
    if (
      work.version !== input.expectedWorkVersion ||
      !fenceMatches(work, input) ||
      work.stage !== "DERIVATIVES" ||
      work.status !== "LEASED" ||
      !lease ||
      lease.attemptId !== input.attemptId ||
      lease.leaseId !== input.leaseId ||
      lease.leaseOwnerId !== input.principal.leaseOwnerId ||
      lease.claimReceiptDigest !== input.claimReceiptDigest ||
      lease.expiresAt.getTime() <= input.now.getTime() ||
      work.stagedTargets.length !== SERVICE_MEDIA_EXACT_TARGET_SLOTS.length ||
      !SERVICE_MEDIA_EXACT_TARGET_SLOTS.every((slot) =>
        work.stagedTargets.some((target) => target.variant === slot.variant)
      )
    ) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    }
    const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...work,
      stagedTargetDisposition: "COMMITTED",
      version: work.version + 1,
      updatedAt: new Date(input.now.getTime()),
    })
    this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
    return uploadSuccess(updated)
  }

  submitResult(
    input: SubmitGovernanceWorkResultInput
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    if (!principalAccepted(input.principal)) {
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_CONFLICT",
        "Work state conflict"
      )
    }
    const current = this.store.get(input.workId)
    if (!current) {
      this.recordStaleDiscard(input.workId, "WORK_NOT_FOUND", input.now)
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_STALE",
        "Work state conflict"
      )
    }
    const work = mapUploadGovernanceWorkDocumentToRecord(current)
    const lease = work.activeLease
    if (!lease) {
      this.recordStaleDiscard(
        input.workId,
        isGovernanceWorkTerminalStatus(work.status) ? "TERMINAL_WORK" : "NOT_LEASED",
        input.now
      )
      return uploadFailure(
        "UPLOAD_GOVERNANCE_WORK_STALE",
        "Work state conflict"
      )
    }
    if (!failureSemanticsAreValid(input)) {
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
    }
    const authority = evaluateGovernanceWorkResultAuthority({
      work,
      authority: Object.freeze({
        workId: input.workId,
        expectedWorkVersion: input.expectedWorkVersion,
        rootVersion: input.rootVersion,
        governanceEpoch: input.governanceEpoch,
        sourceManifestDigest: input.sourceManifestDigest,
        sourceObjectVersion: input.sourceObjectVersion,
        sourceSha256: input.sourceSha256,
        sourceSizeBytes: input.sourceSizeBytes,
        stage: input.stage,
        policyId: input.policyId,
        policyVersion: input.policyVersion,
        policyDigest: input.policyDigest,
        providerCode: input.providerCode,
        attemptId: input.attemptId,
        lease: Object.freeze({
          principalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
          leaseOwnerId: input.principal.leaseOwnerId,
          leaseId: input.leaseId,
        }),
        claimReceipt: Object.freeze({
          ...lease,
          claimReceiptDigest: input.claimReceiptDigest,
        }),
      }),
      now: input.now,
    })
    if (!authority.accepted) {
      this.recordStaleDiscard(input.workId, authority.reason, input.now)
      return uploadFailure("UPLOAD_GOVERNANCE_WORK_STALE", "Work state conflict")
    }
    const attemptReceiptFacts = Object.freeze({
      claim: lease,
      result: input.result,
      failureClass: input.failureClass ?? null,
      failureDisposition: input.failureDisposition ?? null,
      failureCode: input.failureCode ?? null,
      normalizedEvidenceDigest: input.normalizedEvidenceDigest ?? null,
      finishedAt: new Date(input.now.getTime()),
    })
    const attemptReceipt: UploadGovernanceWorkAttemptReceiptV1 = Object.freeze({
      ...attemptReceiptFacts,
      attemptReceiptDigest: digestGovernanceAttemptReceipt(attemptReceiptFacts),
    })
    if (input.result === "SAFE") {
      if (work.stage === "DERIVATIVES" && work.stagedTargetDisposition !== "COMMITTED") {
        return uploadFailure("UPLOAD_GOVERNANCE_WORK_CONFLICT", "Work state conflict")
      }
      const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
        ...work,
        status: "SUCCEEDED",
        version: work.version + 1,
        activeLease: null,
        attempts: Object.freeze([...work.attempts, attemptReceipt]),
        nextAttemptAt: null,
        updatedAt: new Date(input.now.getTime()),
      })
      this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
      return uploadSuccess(updated)
    }
    if (input.result === "POLICY_REJECTED") {
      const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
        ...work,
        ...this.terminalDisposition(work, input.now),
        status: "POLICY_REJECTED",
        version: work.version + 1,
        activeLease: null,
        attempts: Object.freeze([...work.attempts, attemptReceipt]),
        nextAttemptAt: null,
        updatedAt: new Date(input.now.getTime()),
      })
      this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
      return uploadSuccess(updated)
    }
    if (input.result === "TERMINAL_FAILURE") {
      if (input.failureDisposition === "IMMEDIATE_DEPENDENCY_BLOCK") {
        const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
          ...work,
          status: "BLOCKED",
          version: work.version + 1,
          activeLease: null,
          attempts: Object.freeze([...work.attempts, attemptReceipt]),
          nextAttemptAt: null,
          updatedAt: new Date(input.now.getTime()),
        })
        this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
        return uploadSuccess(updated)
      }
      const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
        ...work,
        ...this.terminalDisposition(work, input.now),
        status: "EXHAUSTED",
        version: work.version + 1,
        activeLease: null,
        attempts: Object.freeze([...work.attempts, attemptReceipt]),
        nextAttemptAt: null,
        updatedAt: new Date(input.now.getTime()),
      })
      this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
      return uploadSuccess(updated)
    }
    return this.archiveAttemptAndScheduleRetry(work, attemptReceipt, input.now)
  }

  private archiveAttemptAndScheduleRetry(
    work: UploadGovernanceWorkRecordV1,
    attemptReceipt: UploadGovernanceWorkAttemptReceiptV1,
    now: Date
  ): UploadResult<UploadGovernanceWorkRecordV1> {
    const attempts = Object.freeze([...work.attempts, attemptReceipt])
    if (attempts.length >= GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS) {
      const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
        ...work,
        ...this.terminalDisposition(work, now),
        status: "EXHAUSTED",
        version: work.version + 1,
        attemptCount: attempts.length,
        activeLease: null,
        attempts,
        nextAttemptAt: null,
        updatedAt: new Date(now.getTime()),
      })
      this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
      return uploadSuccess(updated)
    }
    const nextAttemptAt = computeGovernanceWorkNextAttemptAt(
      work.scheduleOriginAt,
      attempts.length + 1,
      work.workId
    )
    const updated: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...work,
      status: "RETRY_WAIT",
      version: work.version + 1,
      attemptCount: attempts.length,
      activeLease: null,
      attempts,
      nextAttemptAt,
      updatedAt: new Date(now.getTime()),
    })
    this.store.set(work.workId, mapUploadGovernanceWorkToDocument(updated))
    return uploadSuccess(updated)
  }
}

export type UploadGovernanceWorkRootSnapshot = Readonly<{
  schemaVersion: 7
  uploadId: string
  ownerUserId: InternalUserId
  purpose: "service_media"
  state: UploadState
  version: number
  governanceEpoch: number
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  sourceDetectedMimeType: "image/jpeg" | "image/png" | "image/webp"
  effectiveDecisionCount: number
  effectiveDecisionSetDigest: string
  effectiveDecisionResults: Readonly<
    Record<ServiceMediaGovernanceDecisionType, UploadDecisionResult | null>
  >
  governanceSealStatus: "NONE" | "CURRENT" | "STALE"
  governanceSealSchemaVersion: 3 | null
  governanceSealDigest: string | null
  deletionState: "active" | "deletion_pending" | "deleted"
  deletedAt: Date | null
  expiredAt: Date | null
  holdEpoch: number
  activeHoldCount: number
  activeHoldSetDigest: string
}>

/** Narrow root read participant; the transaction orchestrator owns root writes. */
export interface UploadGovernanceWorkRootParticipant {
  readGovernanceRoot(
    context: TransactionalSystemWorkerRepositoryContext,
    uploadId: string
  ): Promise<RepositoryResult<UploadGovernanceWorkRootSnapshot | null>>
  writeFenceGovernanceRoot(
    context: TransactionalSystemWorkerRepositoryContext,
    root: UploadGovernanceWorkRootSnapshot
  ): Promise<RepositoryResult<void>>
}

export type DurableUploadGovernanceWorkRepositoryDependencies = Readonly<{
  db: Db
  rootParticipant: UploadGovernanceWorkRootParticipant
}>

export type DurableEnqueueGovernanceWorkInput = EnqueueGovernanceWorkInput &
  Readonly<{
    workId: string
    providerCode: string
  }>

export type DurableClaimGovernanceWorkInput = ClaimGovernanceWorkInput &
  Readonly<{
    attemptId: string
    leaseId: string
  }>

export type FinalizeGovernanceWorkTargetSetInput =
  MutateLeasedGovernanceWorkInput &
    Readonly<{
      normalizedEvidenceDigest: string
    }>

const ROOT_SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "uploadId",
  "ownerUserId",
  "purpose",
  "state",
  "version",
  "governanceEpoch",
  "sourceManifestDigest",
  "sourceObjectVersion",
  "sourceSha256",
  "sourceSizeBytes",
  "sourceDetectedMimeType",
  "effectiveDecisionCount",
  "effectiveDecisionSetDigest",
  "effectiveDecisionResults",
  "governanceSealStatus",
  "governanceSealSchemaVersion",
  "governanceSealDigest",
  "deletionState",
  "deletedAt",
  "expiredAt",
  "holdEpoch",
  "activeHoldCount",
  "activeHoldSetDigest",
] as const)

const LOWERCASE_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const SHA256_PATTERN = /^[0-9a-f]{64}$/u
const ROOT_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u

function isExactRootSnapshot(value: unknown): value is UploadGovernanceWorkRootSnapshot {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.getOwnPropertySymbols(value).length !== 0 ||
    Object.keys(value).sort().join("|") !==
      [...ROOT_SNAPSHOT_KEYS].sort().join("|")
  ) {
    return false
  }
  const root = value as Record<string, unknown>
  return (
    root.schemaVersion === 7 &&
    typeof root.uploadId === "string" &&
    LOWERCASE_UUID_PATTERN.test(root.uploadId) &&
    typeof root.ownerUserId === "string" &&
    LOWERCASE_UUID_PATTERN.test(root.ownerUserId) &&
    root.purpose === "service_media" &&
    UPLOAD_STATES.includes(root.state as UploadState) &&
    Number.isSafeInteger(root.version) &&
    (root.version as number) > 0 &&
    Number.isSafeInteger(root.governanceEpoch) &&
    (root.governanceEpoch as number) >= 0 &&
    typeof root.sourceManifestDigest === "string" &&
    SHA256_PATTERN.test(root.sourceManifestDigest) &&
    typeof root.sourceObjectVersion === "string" &&
    ROOT_TOKEN_PATTERN.test(root.sourceObjectVersion) &&
    typeof root.sourceSha256 === "string" &&
    SHA256_PATTERN.test(root.sourceSha256) &&
    Number.isSafeInteger(root.sourceSizeBytes) &&
    (root.sourceSizeBytes as number) > 0 &&
    ["image/jpeg", "image/png", "image/webp"].includes(
      root.sourceDetectedMimeType as string
    ) &&
    Number.isSafeInteger(root.effectiveDecisionCount) &&
    (root.effectiveDecisionCount as number) >= 0 &&
    typeof root.effectiveDecisionSetDigest === "string" &&
    SHA256_PATTERN.test(root.effectiveDecisionSetDigest) &&
    root.effectiveDecisionResults !== null &&
    typeof root.effectiveDecisionResults === "object" &&
    !Array.isArray(root.effectiveDecisionResults) &&
    Object.getPrototypeOf(root.effectiveDecisionResults) === Object.prototype &&
    Object.keys(root.effectiveDecisionResults as object).sort().join("|") ===
      ["MALWARE_SCAN", "MEDIA_INTEGRITY", "IMAGE_SAFETY", "CONTENT_MODERATION"]
        .sort()
        .join("|") &&
    Object.values(root.effectiveDecisionResults as object).every(
      (result) =>
        result === null ||
        UPLOAD_DECISION_RESULTS.includes(result as UploadDecisionResult)
    ) &&
    Object.values(root.effectiveDecisionResults as object).filter(
      (result) => result !== null
    ).length === root.effectiveDecisionCount &&
    ["NONE", "CURRENT", "STALE"].includes(
      root.governanceSealStatus as string
    ) &&
    (root.governanceSealSchemaVersion === null ||
      root.governanceSealSchemaVersion === 3) &&
    (root.governanceSealDigest === null ||
      (typeof root.governanceSealDigest === "string" &&
        SHA256_PATTERN.test(root.governanceSealDigest))) &&
    ((root.governanceSealStatus === "NONE" &&
      root.governanceSealSchemaVersion === null &&
      root.governanceSealDigest === null) ||
      (root.governanceSealStatus !== "NONE" &&
        root.governanceSealSchemaVersion === 3 &&
        root.governanceSealDigest !== null)) &&
    ["active", "deletion_pending", "deleted"].includes(
      root.deletionState as string
    ) &&
    (root.deletedAt === null ||
      (root.deletedAt instanceof Date && Number.isFinite(root.deletedAt.getTime()))) &&
    (root.expiredAt === null ||
      (root.expiredAt instanceof Date && Number.isFinite(root.expiredAt.getTime()))) &&
    Number.isSafeInteger(root.holdEpoch) &&
    (root.holdEpoch as number) >= 0 &&
    Number.isSafeInteger(root.activeHoldCount) &&
    (root.activeHoldCount as number) >= 0 &&
    typeof root.activeHoldSetDigest === "string" &&
    SHA256_PATTERN.test(root.activeHoldSetDigest)
  )
}

function rootMatchesWorkFence(
  root: UploadGovernanceWorkRootSnapshot,
  work: Pick<
    UploadGovernanceWorkRecordV1,
    | "uploadId"
    | "sourceManifestDigest"
    | "sourceObjectVersion"
    | "sourceSha256"
    | "sourceSizeBytes"
    | "stage"
  >,
  fence: Pick<GovernanceWorkAuthorityFence, "rootVersion" | "governanceEpoch">
): boolean {
  const awaitsSafeDecision = (result: UploadDecisionResult | null) =>
    result === null || result === "ERROR"
  const stageAuthorityMatches =
    (work.stage === "MEDIA_INTEGRITY" &&
      root.state === "MODERATION_PENDING" &&
      root.effectiveDecisionResults.MALWARE_SCAN === "SAFE" &&
      awaitsSafeDecision(root.effectiveDecisionResults.MEDIA_INTEGRITY) &&
      root.effectiveDecisionResults.IMAGE_SAFETY === null &&
      root.effectiveDecisionResults.CONTENT_MODERATION === null &&
      root.governanceSealStatus === "NONE") ||
    (work.stage === "IMAGE_SAFETY" &&
      root.state === "MODERATION_PENDING" &&
      root.effectiveDecisionResults.MALWARE_SCAN === "SAFE" &&
      root.effectiveDecisionResults.MEDIA_INTEGRITY === "SAFE" &&
      awaitsSafeDecision(root.effectiveDecisionResults.IMAGE_SAFETY) &&
      root.effectiveDecisionResults.CONTENT_MODERATION === null &&
      root.governanceSealStatus === "NONE") ||
    (work.stage === "CONTENT_MODERATION" &&
      root.state === "MODERATION_PENDING" &&
      root.effectiveDecisionResults.MALWARE_SCAN === "SAFE" &&
      root.effectiveDecisionResults.MEDIA_INTEGRITY === "SAFE" &&
      root.effectiveDecisionResults.IMAGE_SAFETY === "SAFE" &&
      awaitsSafeDecision(
        root.effectiveDecisionResults.CONTENT_MODERATION
      ) &&
      root.governanceSealStatus === "NONE") ||
    (work.stage === "DERIVATIVES" &&
      root.state === "APPROVED" &&
      root.effectiveDecisionCount === 4 &&
      Object.values(root.effectiveDecisionResults).every(
        (result) => result === "SAFE"
      ) &&
      root.governanceSealStatus === "CURRENT" &&
      root.governanceSealSchemaVersion === 3 &&
      root.governanceSealDigest !== null)
  return (
    root.uploadId === work.uploadId &&
    root.version === fence.rootVersion &&
    root.governanceEpoch === fence.governanceEpoch &&
    root.sourceManifestDigest === work.sourceManifestDigest &&
    root.sourceObjectVersion === work.sourceObjectVersion &&
    root.sourceSha256 === work.sourceSha256 &&
    root.sourceSizeBytes === work.sourceSizeBytes &&
    root.deletionState === "active" &&
    root.deletedAt === null &&
    root.expiredAt === null &&
    root.activeHoldCount === 0 &&
    stageAuthorityMatches
  )
}

function dependencyBlockFailureMatchesStage(
  stage: UploadGovernanceWorkStage,
  mode: ServiceMediaExecutionAuthorityMode,
  failure: Readonly<{
    failureClass: string
    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK"
    failureCode: string
  }>
): boolean {
  if (stage === "DERIVATIVES") {
    return ([
      "DERIVATIVE_GENERATION",
      "DERIVATIVE_WRITE",
      "DERIVATIVE_REAUTHORIZATION",
    ] as const).some((operation) =>
      isServiceMediaStageFailureForOperation(failure, operation, mode)
    )
  }
  return isServiceMediaStageFailureForOperation(failure, stage, mode)
}

function sameWorker(
  context: TransactionalSystemWorkerRepositoryContext,
  principal: GovernanceWorkerPrincipal
): boolean {
  return (
    context.systemWorker.principalType === principal.principalType &&
    context.systemWorker.principalCode === principal.principalCode &&
    context.systemWorker.leaseOwnerId === principal.leaseOwnerId
  )
}

function exactWorkCasFilter(
  work: UploadGovernanceWorkRecordV1,
  now: Date,
  leaseCondition: "UNEXPIRED" | "EXPIRED" | null
): Filter<UploadGovernanceWorkDocumentV1> {
  const document = mapUploadGovernanceWorkToDocument(work)
  return {
    ...document,
    ...(leaseCondition !== null && work.activeLease !== null
      ? {
          "activeLease.expiresAt":
            leaseCondition === "UNEXPIRED" ? { $gt: now } : { $lte: now },
        }
      : {}),
  } as Filter<UploadGovernanceWorkDocumentV1>
}

function replacementUpdate(
  work: UploadGovernanceWorkRecordV1
): UpdateFilter<UploadGovernanceWorkDocumentV1> {
  const { _id: ignoredId, ...replacement } = mapUploadGovernanceWorkToDocument(work)
  void ignoredId
  return { $set: replacement } as UpdateFilter<UploadGovernanceWorkDocumentV1>
}

function transitionFailure<T>(result: UploadResult<T>): RepositoryResult<never> {
  return repositoryFailure(
    result.ok || result.code === "UPLOAD_GOVERNANCE_WORK_STALE"
      ? "VERSION_CONFLICT"
      : "STATE_CONFLICT",
    "Governance work state conflict"
  )
}

export const GOVERNANCE_ROOT_INVALIDATION_FAILURE_CODES = Object.freeze([
  "SOURCE_GENERATION_CHANGED",
  "ROOT_DELETION_OR_EXPIRY",
  "BLOCKING_HOLD_APPLIED",
  "GOVERNANCE_AUTHORITY_CHANGED",
  "ROOT_REJECTED",
  "APPROVAL_INVALIDATED",
] as const)

export type GovernanceRootInvalidationFailureCode =
  (typeof GOVERNANCE_ROOT_INVALIDATION_FAILURE_CODES)[number]

export type CancelGovernanceWorkForRootInvalidationInput = Readonly<{
  uploadId: string
  ownerUserId: InternalUserId
  rootVersion: number
  governanceEpoch: number
  commandDigest: string
  failureCode: GovernanceRootInvalidationFailureCode
  evidence: UploadEvidenceRetentionPolicy
  occurredAt: Date
}>

export type RevalidateGovernanceWorkAfterFinalHoldClearInput = Readonly<{
  uploadId: string
  ownerUserId: InternalUserId
  rootState: UploadState
  rootVersion: number
  governanceEpoch: number
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  commandDigest: string
  evidence: UploadEvidenceRetentionPolicy
  occurredAt: Date
}>

function rootInvalidationTerminalDisposition(
  work: UploadGovernanceWorkRecordV1,
  now: Date
): Pick<
  UploadGovernanceWorkRecordV1,
  | "stagedTargetDisposition"
  | "stagedTargetRetentionAnchorAt"
  | "stagedTargetDeletionEligibleAt"
> {
  if (
    work.stagedTargets.length === 0 ||
    work.stagedTargetDisposition === "COMMITTED"
  ) {
    return Object.freeze({
      stagedTargetDisposition: work.stagedTargetDisposition,
      stagedTargetRetentionAnchorAt: work.stagedTargetRetentionAnchorAt,
      stagedTargetDeletionEligibleAt: work.stagedTargetDeletionEligibleAt,
    })
  }
  const anchor =
    work.stagedTargetRetentionAnchorAt ?? new Date(now.getTime())
  return Object.freeze({
    stagedTargetDisposition: "ORPHAN_RECONCILIATION_REQUIRED" as const,
    stagedTargetRetentionAnchorAt: anchor,
    stagedTargetDeletionEligibleAt:
      work.stagedTargetDeletionEligibleAt ??
      new Date(anchor.getTime() + 30 * 24 * 60 * 60_000),
  })
}

/**
 * Same-session participant for a v7 root mutation that invalidates governance
 * authority. The caller must perform its exact root CAS after this method; a
 * root CAS failure therefore rolls back these work/audit writes with it.
 */
export async function cancelGovernanceWorkForRootInvalidation(
  context: TransactionalRepositoryContext,
  db: Db,
  input: CancelGovernanceWorkForRootInvalidationInput
): Promise<RepositoryResult<readonly UploadGovernanceWorkRecordV1[]>> {
  assertTransactionalRepositoryContext(context)
  if (
    !LOWERCASE_UUID_PATTERN.test(input.uploadId) ||
    !LOWERCASE_UUID_PATTERN.test(input.ownerUserId) ||
    !Number.isSafeInteger(input.rootVersion) ||
    input.rootVersion < 1 ||
    !Number.isSafeInteger(input.governanceEpoch) ||
    input.governanceEpoch < 0 ||
    !SHA256_PATTERN.test(input.commandDigest) ||
    !GOVERNANCE_ROOT_INVALIDATION_FAILURE_CODES.includes(input.failureCode) ||
    !isExactUploadEvidenceRetentionPolicy(input.evidence) ||
    !(input.occurredAt instanceof Date) ||
    !Number.isFinite(input.occurredAt.getTime())
  ) {
    return repositoryFailure(
      "VALIDATION_FAILED",
      "Governance root invalidation is invalid"
    )
  }

  const works = db.collection<UploadGovernanceWorkDocumentV1>(
    "upload_governance_work"
  )
  const audits = db.collection<UploadGovernanceWorkAuditEventDocumentV1>(
    "audit_events"
  )
  let beforeRecords: readonly UploadGovernanceWorkRecordV1[]
  try {
    const documents = await works
      .find(
        {
          uploadId: input.uploadId,
          schemaVersion: 1,
          status: { $nin: [...UPLOAD_GOVERNANCE_TERMINAL_WORK_STATUSES] },
        },
        {
          projection: UPLOAD_GOVERNANCE_WORK_PROJECTION,
          session: context.session,
        }
      )
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    beforeRecords = Object.freeze(
      documents.map(mapUploadGovernanceWorkDocumentToRecord)
    )
  } catch (error) {
    rethrowMongoTransactionControlError(error)
    return error instanceof PersistenceDocumentError
      ? repositoryFailure(
          "VALIDATION_FAILED",
          "Governance work document is invalid"
        )
      : repositoryFailure(
          "UNAVAILABLE",
          "Governance work invalidation read unavailable"
        )
  }

  const invalidated: UploadGovernanceWorkRecordV1[] = []
  for (const before of beforeRecords) {
    const mode = classifyGovernanceWorkProviderCode(
      before.stage,
      before.providerCode
    )
    if (
      mode === null ||
      before.uploadId !== input.uploadId ||
      before.updatedAt.getTime() > input.occurredAt.getTime()
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Governance work invalidation authority is invalid"
      )
    }
    const holdBlock =
      input.failureCode === "BLOCKING_HOLD_APPLIED" &&
      before.status !== "BLOCKED" &&
      before.attemptCount < GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS
    if (input.failureCode === "BLOCKING_HOLD_APPLIED" && !holdBlock) {
      if (before.status === "BLOCKED") continue
    }
    const activeClaim = before.activeLease
    const failureClass = holdBlock
      ? ("DEPENDENCY_UNAVAILABLE" as const)
      : ("INTEGRITY_MISMATCH" as const)
    const failureDisposition = holdBlock
      ? ("IMMEDIATE_DEPENDENCY_BLOCK" as const)
      : ("TERMINAL_SECURITY_FENCE" as const)
    const cancellationReceipt = activeClaim
      ? (() => {
          const facts = Object.freeze({
            claim: activeClaim,
            result: "TERMINAL_FAILURE" as const,
            failureClass,
            failureDisposition,
            failureCode: input.failureCode,
            normalizedEvidenceDigest: null,
            finishedAt: new Date(input.occurredAt.getTime()),
          })
          return Object.freeze({
            ...facts,
            attemptReceiptDigest: digestGovernanceAttemptReceipt(facts),
          })
        })()
      : null
    const after: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...before,
      ...(holdBlock
        ? {}
        : rootInvalidationTerminalDisposition(before, input.occurredAt)),
      status: holdBlock ? "BLOCKED" : "CANCELLED",
      activeLease: null,
      attempts:
        cancellationReceipt === null
          ? before.attempts
          : Object.freeze([...before.attempts, cancellationReceipt]),
      nextAttemptAt: null,
      version: before.version + 1,
      updatedAt: new Date(input.occurredAt.getTime()),
    })
    try {
      mapUploadGovernanceWorkDocumentToRecord(
        mapUploadGovernanceWorkToDocument(after)
      )
      const updated = await works.updateOne(
        exactWorkCasFilter(before, input.occurredAt, null),
        replacementUpdate(after),
        { session: context.session }
      )
      if (!updated.acknowledged) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Governance work invalidation is uncertain"
        )
      }
      if (updated.matchedCount !== 1) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Governance work changed during root invalidation"
        )
      }

      const audit = createUploadGovernanceWorkAuditDocument({
        eventId: randomUUID(),
        workId: after.workId,
        uploadId: after.uploadId,
        ownerUserId: input.ownerUserId,
        actionCode: holdBlock
          ? "upload.governance_work.blocked"
          : "upload.governance_work.cancelled",
        requestId: context.requestId,
        correlationId: context.correlationId,
        stage: after.stage,
        authorityMode: mode,
        providerCode: after.providerCode,
        beforeStatus: before.status,
        afterStatus: after.status,
        beforeWorkVersion: before.version,
        afterWorkVersion: after.version,
        rootVersion: input.rootVersion,
        governanceEpoch: input.governanceEpoch,
        sourceManifestDigest: after.sourceManifestDigest,
        policyDigest: after.policyDigest,
        attemptNumber: activeClaim?.attemptNumber ?? null,
        claimReceiptDigest: activeClaim?.claimReceiptDigest ?? null,
        normalizedEvidenceDigest: null,
        technicalVariant: null,
        targetMaximumWidth: null,
        targetManifestDigest: null,
        immutableObjectProofDigest: null,
        targetSetDigest: null,
        reconciliationOutcome: null,
        failureClass,
        failureDisposition,
        failureCode: input.failureCode,
        staleReason: null,
        commandDigest: input.commandDigest,
        evidenceRetentionClass: input.evidence.retentionClass,
        evidenceRetentionVersion: input.evidence.policyVersion,
        evidenceRetentionPolicyDigest: input.evidence.policyDigest,
        evidenceRetentionAuthorityEpoch: input.evidence.authorityEpoch,
        evidencePurgeAfter: null,
        occurredAt: input.occurredAt,
      })
      const inserted = await audits.insertOne(audit, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Governance work invalidation audit is uncertain"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (error instanceof PersistenceDocumentError || error instanceof TypeError) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Governance work invalidation is invalid"
        )
      }
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Governance work invalidation audit already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Governance work invalidation unavailable"
          )
    }
    invalidated.push(after)
  }
  return repositorySuccess(Object.freeze(invalidated))
}

function rootStateAuthorizesBlockedWorkRevalidation(
  state: UploadState,
  stage: UploadGovernanceWorkStage
): boolean {
  return (
    (stage === "MEDIA_INTEGRITY" && state === "MODERATION_PENDING") ||
    (["IMAGE_SAFETY", "CONTENT_MODERATION"].includes(stage) &&
      state === "MODERATION_PENDING") ||
    (stage === "DERIVATIVES" && state === "APPROVED")
  )
}

/**
 * Same-session participant for the final clear of a root hold. Only work whose
 * current BLOCKED version was produced by BLOCKING_HOLD_APPLIED is reopened;
 * dependency-blocked work remains blocked. The caller performs the exact root
 * CAS after this method so the revalidation link and root clear commit or roll
 * back together.
 */
export async function revalidateGovernanceWorkAfterFinalHoldClear(
  context: TransactionalRepositoryContext,
  db: Db,
  input: RevalidateGovernanceWorkAfterFinalHoldClearInput
): Promise<RepositoryResult<readonly UploadGovernanceWorkRecordV1[]>> {
  assertTransactionalRepositoryContext(context)
  if (
    !LOWERCASE_UUID_PATTERN.test(input.uploadId) ||
    !LOWERCASE_UUID_PATTERN.test(input.ownerUserId) ||
    !UPLOAD_STATES.includes(input.rootState) ||
    !Number.isSafeInteger(input.rootVersion) ||
    input.rootVersion < 1 ||
    !Number.isSafeInteger(input.governanceEpoch) ||
    input.governanceEpoch < 0 ||
    !SHA256_PATTERN.test(input.sourceManifestDigest) ||
    typeof input.sourceObjectVersion !== "string" ||
    input.sourceObjectVersion.length < 1 ||
    input.sourceObjectVersion.length > 512 ||
    !SHA256_PATTERN.test(input.sourceSha256) ||
    !Number.isSafeInteger(input.sourceSizeBytes) ||
    input.sourceSizeBytes < 1 ||
    !SHA256_PATTERN.test(input.commandDigest) ||
    !isExactUploadEvidenceRetentionPolicy(input.evidence) ||
    !(input.occurredAt instanceof Date) ||
    !Number.isFinite(input.occurredAt.getTime())
  ) {
    return repositoryFailure(
      "VALIDATION_FAILED",
      "Governance hold revalidation is invalid"
    )
  }

  const works = db.collection<UploadGovernanceWorkDocumentV1>(
    "upload_governance_work"
  )
  const audits = db.collection<UploadGovernanceWorkAuditEventDocumentV1>(
    "audit_events"
  )
  let blocked: readonly UploadGovernanceWorkRecordV1[]
  try {
    const documents = await works
      .find(
        {
          uploadId: input.uploadId,
          schemaVersion: 1,
          status: "BLOCKED",
        },
        {
          projection: UPLOAD_GOVERNANCE_WORK_PROJECTION,
          session: context.session,
        }
      )
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    blocked = Object.freeze(
      documents.map(mapUploadGovernanceWorkDocumentToRecord)
    )
  } catch (error) {
    rethrowMongoTransactionControlError(error)
    return error instanceof PersistenceDocumentError
      ? repositoryFailure(
          "VALIDATION_FAILED",
          "Governance hold-blocked work is invalid"
        )
      : repositoryFailure(
          "UNAVAILABLE",
          "Governance hold revalidation read unavailable"
        )
  }

  const revalidated: UploadGovernanceWorkRecordV1[] = []
  for (const before of blocked) {
    const mode = classifyGovernanceWorkProviderCode(
      before.stage,
      before.providerCode
    )
    let holdBlockAudits: readonly UploadGovernanceWorkAuditEventDocumentV1[]
    try {
      holdBlockAudits = await audits
        .find(
          {
            schemaVersion: 1,
            sourceSystem: "jnbk_upload_governance_work_v1",
            targetType: "upload_governance_work",
            targetId: before.workId,
            workId: before.workId,
            uploadId: before.uploadId,
            actionCode: "upload.governance_work.blocked",
            afterWorkVersion: before.version,
            failureCode: "BLOCKING_HOLD_APPLIED",
          },
          { session: context.session }
        )
        .sort({ _id: 1 })
        .toArray()
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Governance hold-block audit read unavailable"
      )
    }
    if (holdBlockAudits.length === 0) continue
    if (holdBlockAudits.length !== 1) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Governance hold-block audit is ambiguous"
      )
    }
    if (
      mode === null ||
      before.uploadId !== input.uploadId ||
      before.sourceManifestDigest !== input.sourceManifestDigest ||
      before.sourceObjectVersion !== input.sourceObjectVersion ||
      before.sourceSha256 !== input.sourceSha256 ||
      before.sourceSizeBytes !== input.sourceSizeBytes ||
      before.activeLease !== null ||
      before.attemptCount >= GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS ||
      before.updatedAt.getTime() > input.occurredAt.getTime() ||
      !rootStateAuthorizesBlockedWorkRevalidation(
        input.rootState,
        before.stage
      )
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Governance hold revalidation authority is invalid"
      )
    }
    try {
      const marker = parseUploadGovernanceWorkAuditDocument(
        holdBlockAudits[0]!
      )
      if (
        marker.stage !== before.stage ||
        marker.providerCode !== before.providerCode ||
        marker.sourceManifestDigest !== before.sourceManifestDigest ||
        marker.policyDigest !== before.policyDigest ||
        marker.afterStatus !== "BLOCKED" ||
        marker.afterWorkVersion !== before.version
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Governance hold-block audit is invalid"
        )
      }

      const after: UploadGovernanceWorkRecordV1 = Object.freeze({
        ...before,
        status: "RETRY_WAIT",
        nextAttemptAt: computeGovernanceWorkNextAttemptAt(
          before.scheduleOriginAt,
          before.attemptCount + 1,
          before.workId
        ),
        version: before.version + 1,
        updatedAt: new Date(input.occurredAt.getTime()),
      })
      mapUploadGovernanceWorkDocumentToRecord(
        mapUploadGovernanceWorkToDocument(after)
      )
      const updated = await works.updateOne(
        exactWorkCasFilter(before, input.occurredAt, null),
        replacementUpdate(after),
        { session: context.session }
      )
      if (!updated.acknowledged) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Governance hold revalidation is uncertain"
        )
      }
      if (updated.matchedCount !== 1) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Governance work changed during hold revalidation"
        )
      }

      const audit = createUploadGovernanceWorkAuditDocument({
        eventId: randomUUID(),
        workId: after.workId,
        uploadId: after.uploadId,
        ownerUserId: input.ownerUserId,
        actionCode: "upload.governance_work.operator_revalidated",
        requestId: context.requestId,
        correlationId: context.correlationId,
        stage: after.stage,
        authorityMode: mode,
        providerCode: after.providerCode,
        beforeStatus: before.status,
        afterStatus: after.status,
        beforeWorkVersion: before.version,
        afterWorkVersion: after.version,
        rootVersion: input.rootVersion,
        governanceEpoch: input.governanceEpoch,
        sourceManifestDigest: after.sourceManifestDigest,
        policyDigest: after.policyDigest,
        attemptNumber: null,
        claimReceiptDigest: null,
        normalizedEvidenceDigest: null,
        technicalVariant: null,
        targetMaximumWidth: null,
        targetManifestDigest: null,
        immutableObjectProofDigest: null,
        targetSetDigest: null,
        reconciliationOutcome: null,
        failureClass: null,
        failureDisposition: null,
        failureCode: null,
        staleReason: null,
        commandDigest: input.commandDigest,
        evidenceRetentionClass: input.evidence.retentionClass,
        evidenceRetentionVersion: input.evidence.policyVersion,
        evidenceRetentionPolicyDigest: input.evidence.policyDigest,
        evidenceRetentionAuthorityEpoch: input.evidence.authorityEpoch,
        evidencePurgeAfter: null,
        occurredAt: input.occurredAt,
      })
      const inserted = await audits.insertOne(audit, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Governance hold revalidation audit is uncertain"
        )
      }
      revalidated.push(after)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (error instanceof PersistenceDocumentError || error instanceof TypeError) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Governance hold revalidation is invalid"
        )
      }
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Governance hold revalidation audit already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Governance hold revalidation unavailable"
          )
    }
  }
  return repositorySuccess(Object.freeze(revalidated))
}

/** Durable Mongo/session participant. It never owns or opens a transaction. */
export class DurableUploadGovernanceWorkRepository {
  constructor(
    private readonly deps: DurableUploadGovernanceWorkRepositoryDependencies
  ) {}

  private collection(): Collection<UploadGovernanceWorkDocumentV1> {
    return this.deps.db.collection<UploadGovernanceWorkDocumentV1>(
      "upload_governance_work"
    )
  }

  private assertContext(context: TransactionalSystemWorkerRepositoryContext): void {
    assertTransactionalSystemWorkerRepositoryContext(context)
  }

  private async readWork(
    context: TransactionalSystemWorkerRepositoryContext,
    workId: string
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1 | null>> {
    try {
      const document = await this.collection().findOne(
        { _id: workId, schemaVersion: 1, workId },
        { projection: UPLOAD_GOVERNANCE_WORK_PROJECTION, session: context.session }
      )
      return repositorySuccess(
        document === null ? null : mapUploadGovernanceWorkDocumentToRecord(document)
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure("VALIDATION_FAILED", "Governance work document is invalid")
        : repositoryFailure("UNAVAILABLE", "Governance work read unavailable")
    }
  }

  private async readRevalidationLinks(
    context: TransactionalSystemWorkerRepositoryContext,
    work: UploadGovernanceWorkRecordV1
  ): Promise<RepositoryResult<readonly GovernanceWorkRevalidationLink[]>> {
    try {
      const documents = await this.deps.db
        .collection<UploadGovernanceWorkAuditEventDocumentV1>("audit_events")
        .find(
          {
            schemaVersion: 1,
            sourceSystem: "jnbk_upload_governance_work_v1",
            targetType: "upload_governance_work",
            targetId: work.workId,
            workId: work.workId,
            uploadId: work.uploadId,
            actionCode: "upload.governance_work.operator_revalidated",
            afterWorkVersion: { $lte: work.version },
          },
          { session: context.session }
        )
        .sort({ afterWorkVersion: 1, _id: 1 })
        .toArray()
      const links = documents.map((document) => {
        const audit = parseUploadGovernanceWorkAuditDocument(document)
        if (
          audit.stage !== work.stage ||
          audit.providerCode !== work.providerCode ||
          audit.sourceManifestDigest !== work.sourceManifestDigest ||
          audit.policyDigest !== work.policyDigest ||
          audit.afterWorkVersion === null ||
          audit.rootVersion === null ||
          audit.governanceEpoch === null
        ) {
          throw new PersistenceDocumentError(
            "Governance work revalidation authority"
          )
        }
        return Object.freeze({
          workId: work.workId,
          afterWorkVersion: audit.afterWorkVersion,
          rootVersion: audit.rootVersion,
          governanceEpoch: audit.governanceEpoch,
        })
      })
      if (
        links.some(
          (link, index) =>
            index > 0 &&
            links[index - 1]!.afterWorkVersion >= link.afterWorkVersion
        )
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Governance work revalidation lineage is invalid"
        )
      }
      return repositorySuccess(Object.freeze(links))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError || error instanceof TypeError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Governance work revalidation lineage is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Governance work revalidation lineage unavailable"
          )
    }
  }

  private async readRootHoldLinks(
    context: TransactionalSystemWorkerRepositoryContext,
    work: UploadGovernanceWorkRecordV1,
    root: UploadGovernanceWorkRootSnapshot
  ): Promise<RepositoryResult<readonly GovernanceRootHoldLink[]>> {
    try {
      const documents = await this.deps.db
        .collection<UploadAuditEventDocument>("audit_events")
        .find(
          {
            schemaVersion: 6,
            targetType: "upload",
            targetId: work.uploadId,
            actionCode: {
              $in: ["upload.hold.applied", "upload.hold.cleared"],
            },
            afterVersion: { $lte: root.version },
          },
          { session: context.session }
        )
        .sort({ afterVersion: 1, _id: 1 })
        .toArray()
      const audits = documents
        .map(parseUploadAuditDocument)
        .filter(
          (audit) =>
            audit.beforeVersion !== null &&
            audit.beforeVersion >= work.rootVersionAtEnqueue
        )
      if (audits.length === 0) {
        return repositorySuccess(
          Object.freeze([]) as readonly GovernanceRootHoldLink[]
        )
      }
      if (audits.length !== 2) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Governance hold root lineage is ambiguous"
        )
      }
      const applied = audits[0]!
      const cleared = audits[1]!
      if (
        applied.actionCode !== "upload.hold.applied" ||
        cleared.actionCode !== "upload.hold.cleared" ||
        applied.ownerUserId !== root.ownerUserId ||
        cleared.ownerUserId !== root.ownerUserId ||
        applied.purpose !== "service_media" ||
        cleared.purpose !== "service_media" ||
        applied.sourceManifestDigest !== work.sourceManifestDigest ||
        cleared.sourceManifestDigest !== work.sourceManifestDigest ||
        applied.beforeState !== root.state ||
        applied.afterState !== root.state ||
        cleared.beforeState !== root.state ||
        cleared.afterState !== root.state ||
        applied.beforeVersion === null ||
        cleared.beforeVersion === null ||
        applied.afterVersion !== applied.beforeVersion + 1 ||
        cleared.beforeVersion !== applied.afterVersion ||
        cleared.afterVersion !== cleared.beforeVersion + 1 ||
        cleared.afterVersion !== root.version ||
        applied.governanceEpoch !== root.governanceEpoch ||
        cleared.governanceEpoch !== root.governanceEpoch ||
        applied.referenceEpoch !== cleared.referenceEpoch ||
        applied.activeReferenceCount !== cleared.activeReferenceCount ||
        applied.targetSetDigest !== cleared.targetSetDigest ||
        applied.deletionReceiptDigest !== cleared.deletionReceiptDigest ||
        applied.holdEpoch + 1 !== cleared.holdEpoch ||
        cleared.holdEpoch !== root.holdEpoch ||
        applied.activeHoldCount !== 1 ||
        cleared.activeHoldCount !== 0 ||
        root.activeHoldCount !== 0 ||
        applied.occurredAt.getTime() > cleared.occurredAt.getTime()
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Governance hold root lineage is invalid"
        )
      }
      return repositorySuccess(
        Object.freeze([
          Object.freeze({
            actionCode: applied.actionCode,
            beforeRootVersion: applied.beforeVersion,
            rootVersion: applied.afterVersion,
            governanceEpoch: applied.governanceEpoch,
          }),
          Object.freeze({
            actionCode: cleared.actionCode,
            beforeRootVersion: cleared.beforeVersion,
            rootVersion: cleared.afterVersion,
            governanceEpoch: cleared.governanceEpoch,
          }),
        ])
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof TypeError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Governance hold root lineage is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Governance hold root lineage unavailable"
          )
    }
  }

  private async readCoherent(
    context: TransactionalSystemWorkerRepositoryContext,
    workId: string,
    fence: GovernanceWorkAuthorityFence
  ): Promise<RepositoryResult<Readonly<{
    work: UploadGovernanceWorkRecordV1
    root: UploadGovernanceWorkRootSnapshot
  }>>> {
    const workResult = await this.readWork(context, workId)
    if (!workResult.ok) return workResult
    if (workResult.value === null) {
      return repositoryFailure("NOT_FOUND", "Governance work not found")
    }
    const rootResult = await this.deps.rootParticipant.readGovernanceRoot(
      context,
      workResult.value.uploadId
    )
    if (!rootResult.ok) return rootResult
    if (
      !isExactRootSnapshot(rootResult.value) ||
      !fenceMatches(workResult.value, fence) ||
      !rootMatchesWorkFence(rootResult.value, workResult.value, fence)
    ) {
      return repositoryFailure("VERSION_CONFLICT", "Governance authority changed")
    }
    return repositorySuccess(
      Object.freeze({ work: workResult.value, root: rootResult.value })
    )
  }

  async getById(
    context: TransactionalSystemWorkerRepositoryContext,
    workId: string
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1 | null>> {
    this.assertContext(context)
    return this.readWork(context, workId)
  }

  async listByUpload(
    context: TransactionalSystemWorkerRepositoryContext,
    uploadId: string
  ): Promise<RepositoryResult<readonly UploadGovernanceWorkRecordV1[]>> {
    this.assertContext(context)
    if (!LOWERCASE_UUID_PATTERN.test(uploadId)) {
      return repositoryFailure("VALIDATION_FAILED", "Upload id is invalid")
    }
    try {
      const documents = await this.collection()
        .find(
          { uploadId, schemaVersion: 1 },
          {
            projection: UPLOAD_GOVERNANCE_WORK_PROJECTION,
            session: context.session,
          }
        )
        .sort({ createdAt: 1, _id: 1 })
        .toArray()
      return repositorySuccess(
        Object.freeze(documents.map(mapUploadGovernanceWorkDocumentToRecord))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Governance work document is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Governance work read unavailable")
    }
  }

  async enqueue(
    context: TransactionalSystemWorkerRepositoryContext,
    input: DurableEnqueueGovernanceWorkInput,
    now: Date
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    this.assertContext(context)
    if (!governanceWorkProviderCodeMatchesStage(input.stage, input.providerCode)) {
      return repositoryFailure("VALIDATION_FAILED", "Governance provider is invalid")
    }
    const rootResult = await this.deps.rootParticipant.readGovernanceRoot(
      context,
      input.uploadId
    )
    const fence = Object.freeze({
      rootVersion: input.rootVersionAtEnqueue,
      governanceEpoch: input.governanceEpochAtEnqueue,
    })
    const rootWork = Object.freeze({
      uploadId: input.uploadId,
      sourceManifestDigest: input.sourceManifestDigest,
      sourceObjectVersion: input.sourceObjectVersion,
      sourceSha256: input.sourceSha256,
      sourceSizeBytes: input.sourceSizeBytes,
      stage: input.stage,
    })
    if (!rootResult.ok) return rootResult
    if (
      !isExactRootSnapshot(rootResult.value) ||
      !rootMatchesWorkFence(rootResult.value, rootWork, fence)
    ) {
      return repositoryFailure("VERSION_CONFLICT", "Governance authority changed")
    }
    const fake = createInMemoryUploadGovernanceWorkRepository()
    const transitioned = fake.enqueue(context.systemWorker, input, now)
    if (!transitioned.ok) return transitionFailure(transitioned)
    const document = mapUploadGovernanceWorkToDocument(transitioned.value)
    try {
      const inserted = await this.collection().insertOne(document, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(inserted)
        ? repositorySuccess(transitioned.value)
        : repositoryFailure("UNCERTAIN_WRITE", "Governance work enqueue is uncertain")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure("STATE_CONFLICT", "Governance work already exists")
        : repositoryFailure("UNAVAILABLE", "Governance work enqueue unavailable")
    }
  }

  private async mutate(
    context: TransactionalSystemWorkerRepositoryContext,
    input: GovernanceWorkAuthorityFence & Readonly<{
      workId: string
      principal: GovernanceWorkerPrincipal
      now: Date
    }>,
    transition: (
      repository: UploadGovernanceWorkRepository
    ) => UploadResult<UploadGovernanceWorkRecordV1>,
    leaseCondition: "UNEXPIRED" | "EXPIRED" | null = null,
    requireRootWriteFence = false,
    loadRevalidationLinks = false
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    this.assertContext(context)
    if (!sameWorker(context, input.principal)) {
      return repositoryFailure("FORBIDDEN", "Governance worker mismatch")
    }
    const coherent = await this.readCoherent(context, input.workId, input)
    if (!coherent.ok) return coherent
    const store = new Map<string, UploadGovernanceWorkDocumentV1>([
      [coherent.value.work.workId, mapUploadGovernanceWorkToDocument(coherent.value.work)],
    ])
    const unrevalidatedPair = replayGovernanceRootPair(
      coherent.value.work,
      Object.freeze([]),
      Object.freeze([])
    )
    const needsRevalidationLinks =
      loadRevalidationLinks &&
      (unrevalidatedPair === null ||
        unrevalidatedPair.rootVersion !== input.rootVersion ||
        unrevalidatedPair.governanceEpoch !== input.governanceEpoch)
    const revalidationLinks = needsRevalidationLinks
      ? await this.readRevalidationLinks(context, coherent.value.work)
      : repositorySuccess(
          Object.freeze([]) as readonly GovernanceWorkRevalidationLink[]
        )
    if (!revalidationLinks.ok) return revalidationLinks
    const rootHoldLinks = needsRevalidationLinks
      ? await this.readRootHoldLinks(
          context,
          coherent.value.work,
          coherent.value.root
        )
      : repositorySuccess(
          Object.freeze([]) as readonly GovernanceRootHoldLink[]
        )
    if (!rootHoldLinks.ok) return rootHoldLinks
    const fake = new UploadGovernanceWorkRepository({
      store,
      revalidationLinks: revalidationLinks.value,
      rootHoldLinks: rootHoldLinks.value,
    })
    const transitioned = transition(fake)
    if (!transitioned.ok) return transitionFailure(transitioned)
    if (requireRootWriteFence) {
      const rootFence = await this.deps.rootParticipant.writeFenceGovernanceRoot(
        context,
        coherent.value.root
      )
      if (!rootFence.ok) return rootFence
    }
    if (transitioned.value === coherent.value.work) {
      return repositorySuccess(coherent.value.work)
    }
    let after: UploadGovernanceWorkRecordV1
    try {
      after = mapUploadGovernanceWorkDocumentToRecord(
        mapUploadGovernanceWorkToDocument(transitioned.value)
      )
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Governance work mutation is invalid")
    }
    try {
      const result = await this.collection().updateOne(
        exactWorkCasFilter(coherent.value.work, input.now, leaseCondition),
        replacementUpdate(after),
        { session: context.session }
      )
      return result.acknowledged && result.matchedCount === 1
        ? repositorySuccess(after)
        : repositoryFailure("VERSION_CONFLICT", "Governance work CAS lost")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Governance work mutation unavailable")
    }
  }

  claim(
    context: TransactionalSystemWorkerRepositoryContext,
    input: DurableClaimGovernanceWorkInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    return this.mutate(
      context,
      input,
      (repository) => repository.claim(input),
      null,
      false,
      true
    )
  }

  reclaimExpiredLease(
    context: TransactionalSystemWorkerRepositoryContext,
    input: ReclaimGovernanceWorkInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    return this.mutate(
      context,
      input,
      (repository) => repository.reclaimExpiredLease(input),
      "EXPIRED"
    )
  }

  block(
    context: TransactionalSystemWorkerRepositoryContext,
    input: MutateGovernanceWorkInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    return this.mutate(context, input, (repository) => repository.block(input))
  }

  revalidate(
    context: TransactionalSystemWorkerRepositoryContext,
    input: RevalidateGovernanceWorkInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    return this.revalidateDependencyBlock(context, input)
  }

  private async revalidateDependencyBlock(
    context: TransactionalSystemWorkerRepositoryContext,
    input: RevalidateGovernanceWorkInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    this.assertContext(context)
    if (
      !sameWorker(context, input.principal) ||
      !SHA256_PATTERN.test(input.expectedLastAttemptReceiptDigest) ||
      !(input.now instanceof Date) ||
      !Number.isFinite(input.now.getTime())
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Governance dependency revalidation command is invalid"
      )
    }
    const coherent = await this.readCoherent(context, input.workId, input)
    if (!coherent.ok) return coherent
    const before = coherent.value.work
    const root = coherent.value.root
    const last = before.attempts.at(-1)
    const mode = classifyGovernanceWorkProviderCode(
      before.stage,
      before.providerCode
    )
    const links = await this.readRevalidationLinks(context, before)
    if (!links.ok) return links
    const rootHoldLinks = await this.readRootHoldLinks(context, before, root)
    if (!rootHoldLinks.ok) return rootHoldLinks
    const replayedPair = replayGovernanceRootPair(
      before,
      links.value,
      rootHoldLinks.value
    )
    if (
      before.status !== "BLOCKED" ||
      before.activeLease !== null ||
      before.attemptCount < 1 ||
      before.attemptCount >= GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS ||
      before.attemptCount !== before.attempts.length ||
      !last ||
      last.attemptReceiptDigest !== input.expectedLastAttemptReceiptDigest ||
      last.result !== "TERMINAL_FAILURE" ||
      last.failureDisposition !== "IMMEDIATE_DEPENDENCY_BLOCK" ||
      last.failureClass === null ||
      last.failureCode === null ||
      last.failureCode === "BLOCKING_HOLD_APPLIED" ||
      mode === null ||
      !dependencyBlockFailureMatchesStage(before.stage, mode, {
        failureClass: last.failureClass,
        failureDisposition: last.failureDisposition,
        failureCode: last.failureCode,
      }) ||
      last.finishedAt.getTime() > input.now.getTime() ||
      last.claim.sourceManifestDigest !== input.sourceManifestDigest ||
      last.claim.sourceObjectVersion !== input.sourceObjectVersion ||
      last.claim.sourceSha256 !== input.sourceSha256 ||
      last.claim.sourceSizeBytes !== input.sourceSizeBytes ||
      last.claim.policyId !== input.policyId ||
      last.claim.policyVersion !== input.policyVersion ||
      last.claim.policyDigest !== input.policyDigest ||
      last.claim.providerCode !== input.providerCode ||
      replayedPair === null ||
      replayedPair.rootVersion !== root.version ||
      replayedPair.governanceEpoch !== root.governanceEpoch
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Governance dependency revalidation authority changed"
      )
    }
    const evidence = getApprovedUploadEvidenceRetentionPolicy("service_media")
    if (!evidence) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Governance dependency revalidation evidence policy is unavailable"
      )
    }
    const fake = new UploadGovernanceWorkRepository({
      store: new Map([
        [before.workId, mapUploadGovernanceWorkToDocument(before)],
      ]),
      revalidationLinks: links.value,
      rootHoldLinks: rootHoldLinks.value,
    })
    const transitioned = fake.revalidate(input)
    if (!transitioned.ok) return transitionFailure(transitioned)
    let after: UploadGovernanceWorkRecordV1
    let audit: UploadGovernanceWorkAuditEventDocumentV1
    try {
      after = mapUploadGovernanceWorkDocumentToRecord(
        mapUploadGovernanceWorkToDocument(transitioned.value)
      )
      audit = createUploadGovernanceWorkAuditDocument({
        eventId: randomUUID(),
        workId: after.workId,
        uploadId: after.uploadId,
        ownerUserId: root.ownerUserId,
        actionCode: "upload.governance_work.operator_revalidated",
        requestId: context.requestId,
        correlationId: context.correlationId,
        stage: after.stage,
        authorityMode: mode,
        providerCode: after.providerCode,
        beforeStatus: before.status,
        afterStatus: after.status,
        beforeWorkVersion: before.version,
        afterWorkVersion: after.version,
        rootVersion: root.version,
        governanceEpoch: root.governanceEpoch,
        sourceManifestDigest: after.sourceManifestDigest,
        policyDigest: after.policyDigest,
        attemptNumber: null,
        claimReceiptDigest: null,
        normalizedEvidenceDigest: null,
        technicalVariant: null,
        targetMaximumWidth: null,
        targetManifestDigest: null,
        immutableObjectProofDigest: null,
        targetSetDigest: null,
        reconciliationOutcome: null,
        failureClass: null,
        failureDisposition: null,
        failureCode: null,
        staleReason: null,
        commandDigest: context.commandDigest,
        evidenceRetentionClass: evidence.retentionClass,
        evidenceRetentionVersion: evidence.policyVersion,
        evidenceRetentionPolicyDigest: evidence.policyDigest,
        evidenceRetentionAuthorityEpoch: evidence.authorityEpoch,
        evidencePurgeAfter: null,
        occurredAt: input.now,
      })
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Governance dependency revalidation is invalid"
      )
    }
    const rootFence = await this.deps.rootParticipant.writeFenceGovernanceRoot(
      context,
      root
    )
    if (!rootFence.ok) return rootFence
    try {
      const updated = await this.collection().updateOne(
        exactWorkCasFilter(before, input.now, null),
        replacementUpdate(after),
        { session: context.session }
      )
      if (!updated.acknowledged) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Governance dependency revalidation is uncertain"
        )
      }
      if (updated.matchedCount !== 1) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Governance dependency revalidation CAS lost"
        )
      }
      const inserted = await this.deps.db
        .collection<UploadGovernanceWorkAuditEventDocumentV1>("audit_events")
        .insertOne(audit, { session: context.session })
      return isAcknowledgedInsertResult(inserted)
        ? repositorySuccess(after)
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Governance dependency revalidation audit is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Governance dependency revalidation audit already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Governance dependency revalidation unavailable"
          )
    }
  }

  cancel(
    context: TransactionalSystemWorkerRepositoryContext,
    input: MutateGovernanceWorkInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    return this.mutate(context, input, (repository) => repository.cancel(input))
  }

  stageDerivativeTarget(
    context: TransactionalSystemWorkerRepositoryContext,
    input: MutateLeasedGovernanceWorkInput,
    target: UploadTargetObjectManifestV2
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    return this.mutate(
      context,
      input,
      (repository) => repository.stageDerivativeTarget(input, target),
      "UNEXPIRED",
      true
    )
  }

  commitStagedTargetSet(
    context: TransactionalSystemWorkerRepositoryContext,
    input: MutateLeasedGovernanceWorkInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    return this.mutate(
      context,
      input,
      (repository) => repository.commitStagedTargetSet(input),
      "UNEXPIRED"
    )
  }

  submitResult(
    context: TransactionalSystemWorkerRepositoryContext,
    input: SubmitGovernanceWorkResultInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    return this.mutate(
      context,
      input,
      (repository) => repository.submitResult(input),
      "UNEXPIRED"
    )
  }

  async finalizeStagedTargetSet(
    context: TransactionalSystemWorkerRepositoryContext,
    input: FinalizeGovernanceWorkTargetSetInput
  ): Promise<RepositoryResult<UploadGovernanceWorkRecordV1>> {
    this.assertContext(context)
    if (!sameWorker(context, input.principal)) {
      return repositoryFailure("FORBIDDEN", "Governance worker mismatch")
    }
    const coherent = await this.readCoherent(context, input.workId, input)
    if (!coherent.ok) return coherent
    const work = coherent.value.work
    const lease = work.activeLease
    if (
      !SHA256_PATTERN.test(input.normalizedEvidenceDigest) ||
      work.version !== input.expectedWorkVersion ||
      work.stage !== "DERIVATIVES" ||
      work.status !== "LEASED" ||
      work.stagedTargetDisposition !== "ACTIVE_PRIVATE" ||
      work.stagedTargets.length !== SERVICE_MEDIA_EXACT_TARGET_SLOTS.length ||
      !SERVICE_MEDIA_EXACT_TARGET_SLOTS.every((slot) =>
        work.stagedTargets.some((target) => target.variant === slot.variant)
      ) ||
      !lease ||
      lease.attemptId !== input.attemptId ||
      lease.leaseId !== input.leaseId ||
      lease.leaseOwnerId !== input.principal.leaseOwnerId ||
      lease.claimReceiptDigest !== input.claimReceiptDigest ||
      lease.expiresAt.getTime() <= input.now.getTime()
    ) {
      return repositoryFailure("VERSION_CONFLICT", "Governance finalization is stale")
    }
    const receiptFacts = Object.freeze({
      claim: lease,
      result: "SAFE" as const,
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
      normalizedEvidenceDigest: input.normalizedEvidenceDigest,
      finishedAt: new Date(input.now.getTime()),
    })
    const receipt: UploadGovernanceWorkAttemptReceiptV1 = Object.freeze({
      ...receiptFacts,
      attemptReceiptDigest: digestGovernanceAttemptReceipt(receiptFacts),
    })
    const after: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...work,
      status: "SUCCEEDED",
      stagedTargetDisposition: "COMMITTED",
      activeLease: null,
      attempts: Object.freeze([...work.attempts, receipt]),
      nextAttemptAt: null,
      version: work.version + 1,
      updatedAt: new Date(input.now.getTime()),
    })
    try {
      mapUploadGovernanceWorkDocumentToRecord(mapUploadGovernanceWorkToDocument(after))
      const result = await this.collection().updateOne(
        exactWorkCasFilter(work, input.now, "UNEXPIRED"),
        replacementUpdate(after),
        { session: context.session }
      )
      return result.acknowledged && result.matchedCount === 1
        ? repositorySuccess(after)
        : repositoryFailure("VERSION_CONFLICT", "Governance finalization CAS lost")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Governance finalization unavailable")
    }
  }
}

export function createDurableUploadGovernanceWorkRepository(
  deps: DurableUploadGovernanceWorkRepositoryDependencies
): DurableUploadGovernanceWorkRepository {
  return new DurableUploadGovernanceWorkRepository(deps)
}

export function createInMemoryUploadGovernanceWorkRepository(
  deps: InMemoryGovernanceWorkRepositoryDependencies = {}
): UploadGovernanceWorkRepository {
  return new UploadGovernanceWorkRepository(deps)
}

export function createUploadGovernanceWorkRepository(): UploadGovernanceWorkRepository {
  return createInMemoryUploadGovernanceWorkRepository()
}

export function rejectBrowserGovernancePrincipal(
  principal: Readonly<{ principalType?: unknown }>
): boolean {
  return (
    principal.principalType !== GOVERNANCE_WORKER_PRINCIPAL_TYPE &&
    principal.principalType !== undefined
  )
}
