import "server-only"

import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import type { PersistedServicePublicationRecord } from "@/lib/db/repositories/service-publication-document"
import type {
  PublicationMediaState,
  PublicationMediaRoot,
  PublicationMediaDelta,
} from "@/lib/uploads/service-publication-transaction-participant"
import { consumePreparedPublicationMediaDelta } from "@/lib/uploads/service-publication-transaction-participant"
import { deriveServiceMediaParentAuthority } from "@/lib/uploads/service-media-parent-authority"
import type { Collection, Db, Filter, MongoClient } from "mongodb"

import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  assertTransactionalSystemWorkerRepositoryContext,
  createSystemWorkerRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type SystemWorkerRepositoryContext,
  type TransactionalRepositoryContext,
  type TransactionalSystemWorkerRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  createRequiredSystemWorkerTransactionRunner,
  runRequiredTransaction,
  type RequiredTransactionOutcome,
  type RequiredSystemWorkerTransactionRunner,
} from "@/lib/db/run-with-transaction"
import {
  parseLowercaseUuid,
  PersistenceDocumentError,
} from "@/lib/db/repositories/service-persistence"
import {
  mapUploadDecisionDocumentToOwnerProjection,
  mapUploadDecisionDocumentToRecord,
  mapUploadDecisionToDocument,
  UPLOAD_DECISION_OWNER_PROJECTION,
  UPLOAD_DECISION_PROJECTION,
  type UploadDecisionDocument,
} from "@/lib/db/repositories/upload-decision-document"
import {
  mapUploadDeletionReceiptDocumentToRecord,
  mapUploadDeletionReceiptToDocument,
  UPLOAD_DELETION_RECEIPT_PROJECTION,
  type UploadDeletionReceiptDocument,
} from "@/lib/db/repositories/upload-deletion-receipt-document"
import {
  mapUploadHoldDocumentToRecord,
  mapUploadHoldToDocument,
  UPLOAD_HOLD_PROJECTION,
  type UploadHoldDocument,
} from "@/lib/db/repositories/upload-hold-document"
import {
  mapUploadDocumentToRecord,
  mapUploadOwnerProjection,
  mapUploadRecordToDocument,
  UPLOAD_DOCUMENT_READ_PROJECTION,
  UPLOAD_DOCUMENT_PROJECTION,
  UPLOAD_OWNER_PROJECTION,
  type UploadDocument,
  type UploadDocumentV7,
  type UploadOwnerProjectionDocument,
} from "@/lib/db/repositories/upload-document"
import {
  isOpaqueUploadPublicMediaRef,
  isUploadReferenceV4PublicBinding,
  mapUploadReferenceDocumentToRecord,
  mapUploadReferenceToDocument,
  UPLOAD_REFERENCE_PROJECTION,
  type UploadReferenceDocument,
} from "@/lib/db/repositories/upload-reference-document"
import {
  createUploadGovernanceWorkAuditDocument,
  deriveUploadAuditDocument,
  parseUploadAuditDocument,
  type UploadAuditEventDocument,
  type UploadAuditMutationKind,
  type UploadGovernanceWorkAuditEventDocumentV1,
} from "@/lib/uploads/audit"
import {
  EMPTY_UPLOAD_DECISION_SET_DIGEST,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
  EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
  digestDecisionSet,
  digestDeliveryAuthorization,
  digestHoldSet,
  digestReferenceSet,
  digestTargetSet,
  digestUploadApprovalCommand,
  digestUploadDecisionCommand,
  digestUploadDeletionCommand,
  digestUploadDeletionPlan,
  digestUploadDeletionReceipt,
  digestUploadFinalizationCommand,
  digestUploadHoldCommand,
  digestUploadIdempotencyKey,
  digestUploadIntentCommand,
  digestUploadLifecycleCommand,
  digestUploadMalwareAttemptReceipt,
  digestUploadNoSourceProof,
  digestUploadParentAuthority,
  digestUploadMalwareClaimReceipt,
  digestUploadReferenceCommand,
  digestUploadScanCommand,
  digestUploadSourceBindCommand,
  digestServiceMediaGovernanceCommand,
  isSha256Digest,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_DECISION_RESULTS,
  UPLOAD_DECISION_TYPES,
  UPLOAD_DELIVERY_MODES,
  UPLOAD_HOLD_TYPES,
  UPLOAD_PUBLIC_BINDING_MAX_SUBJECT_REFERENCES,
  UPLOAD_REFERENCE_TYPES,
  UPLOAD_TARGET_ROLES,
  UPLOAD_TARGET_VARIANTS,
  type UploadDecision,
  type UploadDecisionCandidate,
  type UploadDeletionObjectOutcome,
  type UploadDeletionReceipt,
  type UploadDeliveryAuthorization,
  type UploadDeliveryMode,
  type UploadDeliveryTarget,
  type UploadHoldRecord,
  type UploadParentReference,
  type UploadPurpose,
  type PersistedUploadRecord,
  type UploadMalwareClaimReceiptV1,
  type UploadMalwareAttemptReceiptV1,
  type UploadRecord,
  type UploadRecordV7,
  type UploadPublicBindingReferenceV4,
  type UploadReferenceRecord,
  type UploadScanAttempt,
  type UploadState,
  type UploadTargetRole,
  type UploadTargetSet,
  type UploadTargetVariant,
} from "@/lib/uploads/contracts"
import {
  mapUploadOwnerSafeReason,
  type UploadOwnerDecisionDto,
  type UploadOwnerStatusDto,
} from "@/lib/uploads/dto"
import {
  createUploadGovernanceSeal,
  effectiveUploadDecisions,
  evaluateServiceMediaGovernanceForApproval,
  evaluateUploadForPreApproval,
  governanceSealMatchesCurrent,
  validateUploadDecision,
} from "@/lib/uploads/governance"
import {
  parseUploadIntentClientInput,
  validateDeclaredMetadataAgainstPolicy,
} from "@/lib/uploads/input"
import {
  validateServiceMediaProductionTargetSetV2Complete,
  validateServiceMediaTargetSetV2Complete,
  validateUploadObjectManifest,
  validateUploadTargetSet,
} from "@/lib/uploads/manifest"
import {
  resolvedParentMatchesRequest,
  validateUploadParentReference,
} from "@/lib/uploads/parent-binding"
import {
  isDefinedUploadPurpose,
  isApprovedUploadPurposePolicy,
  isExactUploadPurposePolicy,
  isServiceMediaAllowedDetectedMime,
  isUploadExposureAllowedForPurpose,
  getApprovedUploadPurposePolicy,
  normalizeServiceMediaAltText,
  SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
  SERVICE_MEDIA_INTEGRITY_POLICY_ID,
  SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
  type UploadPurposePolicy,
} from "@/lib/uploads/policy"
import type {
  ApplyUploadHoldCommand,
  AttachUploadReferenceCommand,
  ClearUploadHoldCommand,
  DetachUploadReferenceCommand,
} from "@/lib/uploads/reference-hold"
import type {
  ReorderUploadReferenceCommand,
  ServiceMediaBindingEvidenceV3,
} from "@/lib/uploads/contracts"
import { validateFinalizedServiceMediaUpload } from "@/lib/uploads/service-media-governance-evidence"
import {
  createInitialUploadRetention,
  applyUploadRetentionEvent,
  getApprovedUploadEvidenceRetentionPolicy,
  isExactUploadEvidenceRetentionPolicy,
  isExactUploadRetentionPolicy,
  retentionPolicyMatchesRoot,
  type UploadEvidenceRetentionPolicy,
} from "@/lib/uploads/retention"
import {
  isUploadRecordEligibleForP32DSystemUpgrade,
  validateUploadMalwareAttemptReceiptV1,
  validateUploadMalwareClaimReceiptV1,
  validateUploadRecordV7,
} from "@/lib/uploads/record"
import {
  computeGovernanceWorkNextAttemptAt,
  classifyGovernanceWorkProviderCode,
  digestGovernanceAttemptReceipt,
  digestGovernanceClaimReceipt,
  digestNormalizedGovernanceEvidence,
  formatGovernanceWorkEvidenceRef,
  formatMalwareScanEvidenceRef,
  GOVERNANCE_WORKER_PRINCIPAL_TYPE,
  governanceWorkProviderCodeForStage,
  isServiceMediaStageFailureForOperation,
  isServiceMediaStageFailureForPersistence,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY,
  P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  SERVICE_MEDIA_GOVERNANCE_WORK_PROVIDER_REGISTRY,
  validateServiceMediaTargetManifestV2,
  type NormalizedGovernanceDecisionEvidenceV1,
  type ServiceMediaExecutionAuthorityMode,
  type ServiceMediaStageFailure,
  type GovernanceWorkerPrincipal,
  type UploadGovernanceClaimReceiptV1,
  type UploadGovernanceWorkRecordV1,
  type UploadGovernanceWorkStage,
  type UploadTargetObjectManifestV2,
  type UploadTargetSetV2,
} from "@/lib/uploads/governance-work"
import {
  cancelGovernanceWorkForRootInvalidation,
  createInMemoryUploadGovernanceWorkRepository,
  createDurableUploadGovernanceWorkRepository,
  revalidateGovernanceWorkAfterFinalHoldClear,
  type DurableClaimGovernanceWorkInput,
  type DurableEnqueueGovernanceWorkInput,
  type FinalizeGovernanceWorkTargetSetInput,
  type GovernanceRootInvalidationFailureCode,
  type MutateLeasedGovernanceWorkInput,
  type ReclaimGovernanceWorkInput,
  type SubmitGovernanceWorkResultInput,
  type UploadGovernanceWorkRootSnapshot,
} from "@/lib/db/repositories/upload-governance-work.repository"
import { mapUploadGovernanceWorkToDocument } from "@/lib/db/repositories/upload-governance-work-document"
import { UploadGovernanceWorkAuditRepository } from "@/lib/db/repositories/upload-audit.repository"
import {
  isLocallyAuthorizedR2DerivativeTargetV1,
  type AuthorizedR2DerivativeTargetV1,
} from "@/lib/uploads/storage/r2-service-media"
import {
  type ServiceMediaCoordinatorClock,
  type ServiceMediaCoordinatorIds,
  type ServiceMediaCoordinatorCommitResult,
  type ServiceMediaGovernanceClaimAuthority,
  type ServiceMediaGovernanceRepositories,
  type ServiceMediaGovernanceSnapshot,
  type ServiceMediaGovernanceStaleReason,
} from "@/lib/uploads/service-media-governance-coordinator"
import type { ServiceMediaCurrentDerivativeAuthority } from "@/lib/uploads/image-inspection"
import {
  authorizeUploadHoldClear,
  fenceUploadRuntimeAuthority,
  isReferenceTypeAllowedForPurpose,
  resolveUploadDecisionDirective,
  resolveUploadDeliveryRequester,
  resolveUploadFinalization,
  resolveUploadHoldDirective,
  resolveUploadRuntime,
  resolveUploadScanDirective,
  resolveVerifiedUploadSource,
  runUploadCleanup,
  uploadServerNow,
  type UploadCleanupPlan,
  type UploadCleanupResult,
  type UploadDeliveryRequesterResolution,
  type UploadRuntimeAuthority,
  type UploadRuntimeBoundary,
  type ResolveUploadRuntimeInput,
  type UploadVerifiedSourceResult,
} from "@/lib/uploads/runtime-boundary"

const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const IDEMPOTENCY_KEY_PATTERN = /^[\u0021-\u007e]{8,200}$/u
const MAX_SCAN_LEASE_MS = 15 * 60 * 1000
const REPLAY_RACE_FAILURE_MESSAGE =
  "Upload replay race requires a fresh transaction"

export type UploadRepositoryRuntimeBoundary = Readonly<{
  resolveRuntime: (
    input: ResolveUploadRuntimeInput
  ) => Promise<UploadRuntimeAuthority | null>
  fenceRuntime: (
    runtime: UploadRuntimeAuthority,
    boundary: UploadRuntimeBoundary,
    context: TransactionalRepositoryContext
  ) => Promise<boolean>
  resolveVerifiedSource: (
    upload: UploadRecord,
    bindingOperationId: string,
    context: RepositoryContext
  ) => Promise<UploadVerifiedSourceResult | null>
}>

export type UploadRepositoryDeps = Readonly<{
  db: Db
  runtimeBoundary?: UploadRepositoryRuntimeBoundary
}>

export type CreateUploadIntentCommand = Readonly<{
  idempotencyKey: string
  purpose: UploadPurpose
  parentType: UploadParentReference["parentType"]
  parentId: string
  filename: string
  declaredMimeType: string
  declaredSizeBytes: number
  declaredSha256?: string | null
}>

export type BindUploadSourceCommand = Readonly<{
  uploadId: string
  expectedUploadVersion: number
  bindingOperationId: string
}>

export type VersionedUploadCommand = Readonly<{
  uploadId: string
  expectedUploadVersion: number
}>

export type ReclaimExpiredUploadScanCommand = VersionedUploadCommand &
  Readonly<{
    attemptId: string
    leaseId: string
  }>

export type RejectUploadCommand = VersionedUploadCommand &
  Readonly<{ reasonCode: string }>

export type FinalizeUploadTargetsCommand = VersionedUploadCommand &
  Readonly<{ finalizationOperationId: string }>

export type UpgradeServiceMediaRootToV7Command = Readonly<{
  uploadId: string
  expectedRootVersion: number
}>

export type ClaimServiceMediaMalwareScanCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  attemptId: string
  leaseId: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  scanPolicyId: string
  scanPolicyVersion: string
  scanPolicyDigest: string
  providerCode: string
  claimedAt: Date
  leaseExpiresAt: Date
}>

export type CommitServiceMediaMalwareResultCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  claimReceiptDigest: string
  attemptReceipt: UploadMalwareAttemptReceiptV1
  acceptedDecision: UploadDecision | null
  nextState: "SCAN_CLEAN" | "SCAN_ERROR" | "REJECTED"
  nextAttemptAt: Date | null
  committedAt: Date
}>

export type QueueServiceMediaIntegrityWorkCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  expectedMalwareDecisionId: string
  queuedAt: Date
}>

export type CommitServiceMediaGovernanceWorkDecisionCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  claim: UploadGovernanceClaimReceiptV1
  acceptedDecision: UploadDecision
  nextState: "MODERATION_PENDING" | "REJECTED"
  committedAt: Date
}>

export type RejectServiceMediaDerivativeSecurityFenceCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  claim: UploadGovernanceClaimReceiptV1
  failure: ServiceMediaStageFailure
  committedAt: Date
}>

export type ServiceMediaIntegrityDecisionAuthority = Readonly<{
  authorityMode: ServiceMediaExecutionAuthorityMode
  decoderFingerprintDigest: string
  effectiveDecisionCount: 4
  effectiveDecisionSetDigest: string
}>

export type ReclaimExpiredServiceMediaMalwareScanCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  attemptId: string
  leaseId: string
  expiredLeaseOwnerId: string
  claimReceiptDigest: string
  reclaimedAt: Date
}>

export type RevalidateServiceMediaMalwareScanCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  expectedLastAttemptReceiptDigest: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  scanPolicyId: string
  scanPolicyVersion: string
  scanPolicyDigest: string
  providerCode: string
  revalidatedAt: Date
}>

export type ApproveServiceMediaGovernanceCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  governanceSeal: import("@/lib/uploads/contracts").UploadGovernanceSeal
  approvedAt: Date
}>

export type FinalizeServiceMediaGovernanceCommand = Readonly<{
  uploadId: string
  expectedRootVersion: number
  expectedGovernanceEpoch: number
  expectedSealDigest: string
  targetSet: UploadTargetSetV2
  authorityMode: ServiceMediaExecutionAuthorityMode
  decoderFingerprintDigest: string
  authorizedTargets: readonly AuthorizedR2DerivativeTargetV1[]
  finalizedAt: Date
}>

export type CompleteUploadDeletionCommand = VersionedUploadCommand &
  Readonly<{
    deletionOperationId: string
    idempotencyKey: string
  }>

export type AuthorizeUploadDeliveryCommand = Readonly<{
  uploadId: string
  referenceId: string
  mode: UploadDeliveryMode
  role: UploadTargetRole
  variant: UploadTargetVariant
}>

export type ConsumeUploadDeliveryCommand = Readonly<{
  requestId: string
  correlationId: string
}>

export type UploadReferenceMutationResult = Readonly<{
  referenceId: string
  referenceVersion: number
  uploadVersion: number
  referenceEpoch: number
}>

export type ReadServicePublicationPublicBindingInput = Readonly<{
  publicationId: string
  publicationRevision: number
  publicMediaRef: string
  expectedServiceId: string
  expectedOwnerUserId: string
}>

export type ReadPublicServiceMediaDeliveryEvidenceInput = Readonly<{
  uploadId: string
  referenceId: string
  expectedOwnerUserId: string
  expectedServiceId: string
  expectedPublicationId: string
  expectedPublicationRevision: number
  expectedPublicMediaRef: string
}>

export type PublicServiceMediaDeliveryEvidence = Readonly<{
  upload: UploadRecord
  binding: UploadPublicBindingReferenceV4
  decisions: readonly UploadDecision[]
  activeHolds: readonly UploadHoldRecord[]
}>

export type UploadHoldMutationResult = Readonly<{
  holdId: string
  holdVersion: number
  uploadVersion: number
  holdEpoch: number
}>

export type UploadDeletionResult = Readonly<{
  receiptId: string
  uploadVersion: number
}>

type UploadAuthoritySnapshot = Readonly<{
  runtime: UploadRuntimeAuthority
  evidence: UploadEvidenceRetentionPolicy
}>

type ReferenceTruth = Readonly<{
  records: readonly UploadReferenceRecord[]
  active: readonly UploadReferenceRecord[]
  digest: string
}>

type HoldTruth = Readonly<{
  records: readonly UploadHoldRecord[]
  active: readonly UploadHoldRecord[]
  digest: string
}>

type DeliveryAuthorizationFacts = Readonly<{
  authorizationDigest: string
  uploadId: string
  ownerUserId: InternalUserId
  actorUserId: InternalUserId
  purpose: UploadPurpose
  maximumExposure: UploadRecord["maximumExposure"]
  exposureClass: UploadRecord["exposureClass"]
  parentType: UploadRecord["parentType"]
  parentId: string
  parentVersion: number
  parentAuthorityDigest: string
  uploadVersion: number
  sourceManifestDigest: string
  targetSetDigest: string
  targetManifestDigest: string
  role: UploadTargetRole
  variant: UploadTargetVariant
  governanceEpoch: number
  governanceSealDigest: string
  referenceId: string
  referenceVersion: number
  referenceEpoch: number
  activeReferenceSetDigest: string
  holdEpoch: number
  activeHoldSetDigest: string
  retentionPolicyDigest: string
  mode: UploadDeliveryMode
  requesterType: UploadDeliveryRequesterResolution["requesterType"]
  requesterIdentity: string | null
  requestId: string
  correlationId: string
  issuedAtMs: number
  expiresAtMs: number
  consumed: boolean
}>

const deliveryAuthorizations = new WeakMap<object, DeliveryAuthorizationFacts>()

type UploadDeliveryPreparation = Readonly<Record<never, never>>
const deliveryPreparations = new WeakMap<object, DeliveryAuthorizationFacts>()

type UploadDeletionPreparation = Readonly<Record<never, never>>

type UploadDeletionPreparationFacts = Readonly<{
  uploadId: string
  idempotencyKeyDigest: string
  commandDigest: string
  plan: UploadCleanupPlan
}>

type UploadDeletionPreparationResult =
  | Readonly<{ kind: "REPLAY"; result: UploadDeletionResult }>
  | Readonly<{
      kind: "CLEANUP"
      capability: UploadDeletionPreparation
      plan: UploadCleanupPlan
    }>

const deletionPreparations = new WeakMap<
  object,
  UploadDeletionPreparationFacts
>()

function exactObject(value: unknown, keys: readonly string[]): boolean {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.getOwnPropertySymbols(value).length > 0
  ) {
    return false
  }
  const descriptors = Object.getOwnPropertyDescriptors(value)
  const actual = Object.keys(descriptors).sort()
  const expected = [...keys].sort()
  return (
    actual.join("|") === expected.join("|") &&
    Object.values(descriptors).every(
      (descriptor) =>
        descriptor.enumerable &&
        "value" in descriptor &&
        descriptor.get === undefined &&
        descriptor.set === undefined
    )
  )
}

function exactDenseArray(value: unknown): value is readonly unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    Object.getOwnPropertySymbols(value).length > 0
  ) {
    return false
  }
  const descriptors = Object.getOwnPropertyDescriptors(value)
  const expectedKeys = Array.from({ length: value.length }, (_, index) =>
    String(index)
  )
  const actualKeys = Object.keys(descriptors).filter((key) => key !== "length")
  return (
    actualKeys.join("|") === expectedKeys.join("|") &&
    expectedKeys.every((key) => {
      const descriptor = descriptors[key]
      return Boolean(
        descriptor?.enumerable &&
        "value" in descriptor &&
        descriptor.get === undefined &&
        descriptor.set === undefined
      )
    })
  )
}

function immutableCleanupResult(
  value: UploadCleanupResult | null
): UploadCleanupResult | null {
  if (
    !value ||
    !exactObject(value, [
      "planDigest",
      "adapterId",
      "adapterVersion",
      "objectOutcomes",
      "cacheCleanup",
      "deliveryReferenceCleanup",
      "completionEvidenceDigest",
    ]) ||
    !exactDenseArray(value.objectOutcomes) ||
    !value.objectOutcomes.every((outcome) =>
      exactObject(outcome, [
        "manifestDigest",
        "role",
        "variant",
        "outcome",
        "evidenceDigest",
      ])
    ) ||
    !exactObject(value.cacheCleanup, ["outcome", "evidenceDigest"]) ||
    !exactObject(value.deliveryReferenceCleanup, ["outcome", "evidenceDigest"])
  ) {
    return null
  }
  return Object.freeze({
    planDigest: value.planDigest,
    adapterId: value.adapterId,
    adapterVersion: value.adapterVersion,
    objectOutcomes: Object.freeze(
      value.objectOutcomes.map((outcome) => Object.freeze({ ...outcome }))
    ),
    cacheCleanup: Object.freeze({ ...value.cacheCleanup }),
    deliveryReferenceCleanup: Object.freeze({
      ...value.deliveryReferenceCleanup,
    }),
    completionEvidenceDigest: value.completionEvidenceDigest,
  })
}

function safeNow(): Date | null {
  const candidate = uploadServerNow()
  return candidate instanceof Date && Number.isFinite(candidate.getTime())
    ? new Date(candidate.getTime())
    : null
}

function safeContext(context: RepositoryContext): InternalUserId | null {
  try {
    if (
      !SAFE_TOKEN_PATTERN.test(context.requestId) ||
      !SAFE_TOKEN_PATTERN.test(context.correlationId)
    ) {
      return null
    }
    const parsed = parseInternalUserId(context.actorUserId)
    return parseLowercaseUuid(parsed, "Upload actor") as InternalUserId
  } catch {
    return null
  }
}

export type UploadCoordinatorDependencies = Readonly<{
  client: MongoClient
  db: Db
  runtimeBoundary?: UploadRepositoryRuntimeBoundary
}>

function rejectedOutsideTransaction<T>(
  failure: Extract<RepositoryResult<unknown>, { ok: false }>
): RequiredTransactionOutcome<T> {
  return Object.freeze({
    ok: false,
    code: "BUSINESS_OPERATION_REJECTED" as const,
    mayHaveCommitted: false,
    retryBusinessCommand: false as const,
    failure,
  })
}

function isReplayRaceOutcome<T>(
  outcome: RequiredTransactionOutcome<T>
): outcome is Extract<RequiredTransactionOutcome<T>, { ok: false }> {
  return (
    !outcome.ok &&
    outcome.code === "BUSINESS_OPERATION_REJECTED" &&
    outcome.failure?.code === "UNAVAILABLE" &&
    outcome.failure.message === REPLAY_RACE_FAILURE_MESSAGE
  )
}

function repositoryResultFromTransaction<T>(
  outcome: RequiredTransactionOutcome<T>
): RepositoryResult<T> {
  if (outcome.ok) return repositorySuccess(outcome.value)
  if (outcome.code === "BUSINESS_OPERATION_REJECTED" && outcome.failure) {
    return outcome.failure
  }
  return repositoryFailure(
    outcome.mayHaveCommitted ? "UNCERTAIN_WRITE" : "UNAVAILABLE",
    outcome.mayHaveCommitted
      ? "Upload delivery outcome is uncertain"
      : "Upload delivery unavailable"
  )
}

export function createUploadCoordinator(deps: UploadCoordinatorDependencies) {
  const repository = new UploadRepository({
    db: deps.db,
    runtimeBoundary: deps.runtimeBoundary,
  })
  const transaction = async <T>(
    context: RepositoryContext,
    run: Parameters<typeof runRequiredTransaction<T>>[2]
  ): Promise<RequiredTransactionOutcome<T>> => {
    const first = await runRequiredTransaction(deps.client, context, run)
    if (!isReplayRaceOutcome(first)) return first
    const second = await runRequiredTransaction(deps.client, context, run)
    if (!isReplayRaceOutcome(second)) return second
    return Object.freeze({
      ok: false as const,
      code: "BUSINESS_OPERATION_REJECTED" as const,
      mayHaveCommitted: false,
      retryBusinessCommand: false as const,
      failure: Object.freeze({
        ok: false as const,
        code: "IDEMPOTENCY_CONFLICT" as const,
        message: "Upload idempotency conflict",
      }),
    })
  }

  return Object.freeze({
    createUploadIntent: (
      context: RepositoryContext,
      command: CreateUploadIntentCommand
    ) =>
      transaction(context, (tx) => repository.createUploadIntent(tx, command)),
    bindUploadSourceObject: (
      context: RepositoryContext,
      command: BindUploadSourceCommand
    ) =>
      transaction(context, (tx) =>
        repository.bindUploadSourceObject(tx, command)
      ),
    quarantineUpload: (
      context: RepositoryContext,
      command: VersionedUploadCommand
    ) => transaction(context, (tx) => repository.quarantineUpload(tx, command)),
    queueUploadScan: (
      context: RepositoryContext,
      command: VersionedUploadCommand
    ) => transaction(context, (tx) => repository.queueUploadScan(tx, command)),
    startUploadScan: (
      context: RepositoryContext,
      command: VersionedUploadCommand
    ) => transaction(context, (tx) => repository.startUploadScan(tx, command)),
    reclaimExpiredUploadScan: (
      context: RepositoryContext,
      command: ReclaimExpiredUploadScanCommand
    ) =>
      transaction(context, (tx) =>
        repository.reclaimExpiredUploadScan(tx, command)
      ),
    acceptUploadDecision: (
      context: RepositoryContext,
      command: UploadDecisionCandidate
    ) =>
      transaction(context, (tx) =>
        repository.acceptUploadDecision(tx, command)
      ),
    evaluateUploadForApproval: (
      context: RepositoryContext,
      command: VersionedUploadCommand
    ) =>
      transaction(context, (tx) =>
        repository.evaluateUploadForApproval(tx, command)
      ),
    finalizeUploadTargets: (
      context: RepositoryContext,
      command: FinalizeUploadTargetsCommand
    ) =>
      transaction(context, (tx) =>
        repository.finalizeUploadTargets(tx, command)
      ),
    attachUploadReference: (
      context: RepositoryContext,
      command: AttachUploadReferenceCommand
    ) =>
      transaction(context, (tx) =>
        repository.attachUploadReference(tx, command)
      ),
    detachUploadReference: (
      context: RepositoryContext,
      command: DetachUploadReferenceCommand
    ) =>
      transaction(context, (tx) =>
        repository.detachUploadReference(tx, command)
      ),
    reorderUploadReferences: (
      context: RepositoryContext,
      command: ReorderUploadReferenceCommand
    ) =>
      transaction(context, (tx) =>
        repository.reorderUploadReferences(tx, command)
      ),
    applyUploadHold: (
      context: RepositoryContext,
      command: ApplyUploadHoldCommand
    ) => transaction(context, (tx) => repository.applyUploadHold(tx, command)),
    clearUploadHold: (
      context: RepositoryContext,
      command: ClearUploadHoldCommand
    ) => transaction(context, (tx) => repository.clearUploadHold(tx, command)),
    beginUploadDeletion: (
      context: RepositoryContext,
      command: VersionedUploadCommand
    ) =>
      transaction(context, (tx) => repository.beginUploadDeletion(tx, command)),
    completeUploadDeletion: async (
      context: RepositoryContext,
      command: CompleteUploadDeletionCommand
    ): Promise<RequiredTransactionOutcome<UploadDeletionResult>> => {
      const preparation = await repository.prepareUploadDeletion(
        context,
        command
      )
      if (!preparation.ok) {
        return rejectedOutsideTransaction(preparation)
      }
      if (preparation.value.kind === "REPLAY") {
        return Object.freeze({ ok: true, value: preparation.value.result })
      }
      const prepared = preparation.value
      let adapterResult: UploadCleanupResult | null
      try {
        adapterResult = await runUploadCleanup(prepared.plan, context)
      } catch {
        return rejectedOutsideTransaction(
          Object.freeze({
            ok: false as const,
            code: "UNAVAILABLE" as const,
            message: "Upload cleanup unavailable",
          })
        )
      }
      const cleanupResult = immutableCleanupResult(adapterResult)
      if (!cleanupResult) {
        return rejectedOutsideTransaction(
          Object.freeze({
            ok: false as const,
            code: "FEATURE_INACTIVE" as const,
            message: "Upload cleanup unavailable",
          })
        )
      }
      return transaction(context, (tx) =>
        repository.completeUploadDeletion(
          tx,
          command,
          prepared.capability,
          cleanupResult
        )
      )
    },
    resolveAuthorizedUploadDelivery: (
      context: RepositoryContext,
      command: AuthorizeUploadDeliveryCommand
    ) => repository.resolveAuthorizedUploadDelivery(context, command),
    consumeAuthorizedUploadDelivery: async (
      context: RepositoryContext,
      authorization: UploadDeliveryAuthorization,
      command: ConsumeUploadDeliveryCommand
    ) => {
      const preparation = await repository.prepareAuthorizedUploadDelivery(
        context,
        authorization,
        command
      )
      if (!preparation.ok) return preparation
      const outcome = await transaction(context, (tx) =>
        repository.consumeAuthorizedUploadDelivery(tx, preparation.value)
      )
      deliveryPreparations.delete(preparation.value)
      return repositoryResultFromTransaction(outcome)
    },
    expireUpload: (
      context: RepositoryContext,
      command: VersionedUploadCommand
    ) => transaction(context, (tx) => repository.expireUpload(tx, command)),
    markUploadPurgeEligible: (
      context: RepositoryContext,
      command: VersionedUploadCommand
    ) =>
      transaction(context, (tx) =>
        repository.markUploadPurgeEligible(tx, command)
      ),
    rejectUpload: (context: RepositoryContext, command: RejectUploadCommand) =>
      transaction(context, (tx) => repository.rejectUpload(tx, command)),
    getOwnerUpload: (context: RepositoryContext, uploadId: string) =>
      repository.getOwnerUpload(context, uploadId),
    listOwnerUploads: (
      context: RepositoryContext,
      query?: Parameters<UploadRepository["listOwnerUploads"]>[1]
    ) => repository.listOwnerUploads(context, query),
    getOwnerUploadDecisionHistory: (
      context: RepositoryContext,
      uploadId: string
    ) => repository.getOwnerUploadDecisionHistory(context, uploadId),
  })
}

export type UploadCoordinator = ReturnType<typeof createUploadCoordinator>

export type UploadCoordinatorReadResult<T> = RepositoryResult<T>

export function createUploadRepository(deps: UploadRepositoryDeps) {
  return new UploadRepository(deps)
}

export type UploadRepositoryHandle = ReturnType<typeof createUploadRepository>

function positiveVersion(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 1
}

function nonnegativeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

function finiteDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function isRootV7(
  record: PersistedUploadRecord | UploadRecord
): record is UploadRecordV7 {
  return "schemaVersion" in record && record.schemaVersion === 7
}

export type V7MalwareClaimInvalidationPatch = Readonly<{
  currentScanAttempt: null
  scanAttemptReceipts: readonly UploadMalwareAttemptReceiptV1[]
  nextAttemptAt: null
}>

/** Archives a v7 ACTIVE root claim without a decision before a safety mutation. */
export function archiveActiveV7MalwareClaimForRootInvalidation(
  current: PersistedUploadRecord | UploadRecord,
  occurredAt: Date
): RepositoryResult<V7MalwareClaimInvalidationPatch | null> {
  if (!isRootV7(current) || current.currentScanAttempt === null) {
    return repositorySuccess(null)
  }
  if (
    !(occurredAt instanceof Date) ||
    !Number.isFinite(occurredAt.getTime()) ||
    occurredAt.getTime() < current.currentScanAttempt.claimedAt.getTime()
  ) {
    return repositoryFailure(
      "VALIDATION_FAILED",
      "Upload malware claim invalidation is invalid"
    )
  }
  const claim = current.currentScanAttempt
  const receiptFacts = Object.freeze({
    schemaVersion: 1 as const,
    claim,
    result: "CANCELLED" as const,
    failureClass: null,
    failureDisposition: null,
    failureCode: null,
    normalizedEvidenceDigest: null,
    acceptedDecisionId: null,
    finishedAt: new Date(occurredAt.getTime()),
  })
  const receipt: UploadMalwareAttemptReceiptV1 = Object.freeze({
    ...receiptFacts,
    attemptReceiptDigest: digestUploadMalwareAttemptReceipt({
      schemaVersion: 1,
      claimReceiptDigest: claim.claimReceiptDigest,
      result: receiptFacts.result,
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
      normalizedEvidenceDigest: null,
      acceptedDecisionId: null,
      finishedAt: receiptFacts.finishedAt.toISOString(),
    }),
  })
  if (!validateUploadMalwareAttemptReceiptV1(receipt)) {
    return repositoryFailure(
      "VALIDATION_FAILED",
      "Upload malware claim invalidation is invalid"
    )
  }
  return repositorySuccess(
    Object.freeze({
      currentScanAttempt: null,
      scanAttemptReceipts: Object.freeze([
        ...current.scanAttemptReceipts,
        receipt,
      ]),
      nextAttemptAt: null,
    })
  )
}

/** Exact v7 malware-claim participant for an owner/safety root mutation CAS. */
function v7MalwareClaimCasFence(
  current: PersistedUploadRecord | UploadRecord
): Filter<UploadDocument> {
  if (!isRootV7(current)) return {} as Filter<UploadDocument>
  const claim = current.currentScanAttempt
  if (claim === null) {
    return {
      schemaVersion: 7,
      governanceEpoch: current.governanceEpoch,
      currentScanAttempt: null,
    } as Filter<UploadDocument>
  }
  return {
    schemaVersion: 7,
    governanceEpoch: current.governanceEpoch,
    scanAttemptNumber: current.scanAttemptNumber,
    "currentScanAttempt.schemaVersion": claim.schemaVersion,
    "currentScanAttempt.status": "ACTIVE",
    "currentScanAttempt.attemptId": claim.attemptId,
    "currentScanAttempt.leaseId": claim.leaseId,
    "currentScanAttempt.uploadId": claim.uploadId,
    "currentScanAttempt.attemptNumber": claim.attemptNumber,
    "currentScanAttempt.sourceManifestDigest": claim.sourceManifestDigest,
    "currentScanAttempt.sourceObjectVersion": claim.sourceObjectVersion,
    "currentScanAttempt.sourceSha256": claim.sourceSha256,
    "currentScanAttempt.sourceSizeBytes": claim.sourceSizeBytes,
    "currentScanAttempt.scanPolicyId": claim.scanPolicyId,
    "currentScanAttempt.scanPolicyVersion": claim.scanPolicyVersion,
    "currentScanAttempt.scanPolicyDigest": claim.scanPolicyDigest,
    "currentScanAttempt.providerCode": claim.providerCode,
    "currentScanAttempt.expectedRootVersion": claim.expectedRootVersion,
    "currentScanAttempt.rootVersionAtClaim": claim.rootVersionAtClaim,
    "currentScanAttempt.governanceEpochAtClaim": claim.governanceEpochAtClaim,
    "currentScanAttempt.workerPrincipalCode": claim.workerPrincipalCode,
    "currentScanAttempt.leaseOwnerId": claim.leaseOwnerId,
    "currentScanAttempt.claimedAt": claim.claimedAt,
    "currentScanAttempt.leaseExpiresAt": claim.leaseExpiresAt,
    "currentScanAttempt.maximumLeaseMs": claim.maximumLeaseMs,
    "currentScanAttempt.claimReceiptDigest": claim.claimReceiptDigest,
  } as Filter<UploadDocument>
}

function trustedMalwareProviderTuple(
  command: Readonly<{
    providerCode: string
    scanPolicyId: string
    scanPolicyVersion: string
  }>
): boolean {
  return trustedMalwareProviderMode(command) !== null
}

function trustedMalwareProviderMode(
  command: Readonly<{
    providerCode: string
    scanPolicyId: string
    scanPolicyVersion: string
  }>
): ServiceMediaExecutionAuthorityMode | null {
  if (
    command.providerCode ===
      P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode &&
    command.scanPolicyId ===
      P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId &&
    command.scanPolicyVersion ===
      P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion
  ) {
    return "TEST_FAKE"
  }
  return command.providerCode ===
    P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.providerCode &&
    command.scanPolicyId ===
      P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.scanPolicyId &&
    command.scanPolicyVersion ===
      P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.scanPolicyVersion
    ? "PRODUCTION"
    : null
}

function malwareAttemptDueAt(
  root: Pick<
    UploadRecordV7,
    "uploadId" | "malwareScheduleOriginAt" | "scanAttemptNumber"
  >
): Date | null {
  return root.malwareScheduleOriginAt === null
    ? null
    : computeGovernanceWorkNextAttemptAt(
        root.malwareScheduleOriginAt,
        root.scanAttemptNumber + 1,
        root.uploadId
      )
}

function malwareRetryRootPair(
  root: UploadRecordV7
): Readonly<{ rootVersion: number; governanceEpoch: number }> | null {
  const last = root.scanAttemptReceipts.at(-1)
  if (!last) return null
  // A stale-causing owner/safety mutation advances the root after archiving
  // the issued claim without a decision. A later explicit revalidation must
  // therefore bind the then-current pair, not the pre-invalidation pair.
  if (last.result === "CANCELLED" || last.result === "DEPENDENCY_BLOCKED") {
    return Object.freeze({
      rootVersion: root.version,
      governanceEpoch: root.governanceEpoch,
    })
  }
  return Object.freeze({
    rootVersion:
      last.claim.rootVersionAtClaim +
      (last.acceptedDecisionId === null ? 0 : 1),
    governanceEpoch:
      last.claim.governanceEpochAtClaim +
      (last.acceptedDecisionId === null ? 0 : 1),
  })
}

function normalizedMalwareEvidenceMatchesClaim(
  envelope: NormalizedGovernanceDecisionEvidenceV1,
  claim: UploadMalwareClaimReceiptV1
): boolean {
  if (
    envelope.kind !== "MALWARE_RESULT" &&
    envelope.kind !== "GOVERNANCE_FAILURE"
  ) {
    return false
  }
  const evidence = envelope.evidence
  if (
    evidence.decisionType !== "MALWARE_SCAN" ||
    evidence.sourceManifestDigest !== claim.sourceManifestDigest ||
    evidence.sourceObjectVersion !== claim.sourceObjectVersion ||
    evidence.sourceSha256 !== claim.sourceSha256 ||
    evidence.sourceSizeBytes !== claim.sourceSizeBytes ||
    evidence.attemptId !== claim.attemptId ||
    evidence.leaseId !== claim.leaseId ||
    evidence.leaseOwnerId !== claim.leaseOwnerId ||
    evidence.claimReceiptDigest !== claim.claimReceiptDigest ||
    evidence.rootVersionAtClaim !== claim.rootVersionAtClaim ||
    evidence.governanceEpochAtClaim !== claim.governanceEpochAtClaim
  ) {
    return false
  }
  if (envelope.kind === "MALWARE_RESULT") {
    return (
      envelope.evidence.providerCode === claim.providerCode &&
      envelope.evidence.scanPolicyId === claim.scanPolicyId &&
      envelope.evidence.scanPolicyVersion === claim.scanPolicyVersion &&
      envelope.evidence.scanPolicyDigest === claim.scanPolicyDigest
    )
  }
  return (
    envelope.evidence.workId === null &&
    envelope.evidence.workVersionAtClaim === null &&
    envelope.evidence.authorityCode === claim.providerCode &&
    envelope.evidence.policyId === claim.scanPolicyId &&
    envelope.evidence.policyVersion === claim.scanPolicyVersion &&
    envelope.evidence.policyDigest === claim.scanPolicyDigest
  )
}

function malwareClaimReceiptsMatch(
  left: UploadMalwareClaimReceiptV1,
  right: UploadMalwareClaimReceiptV1
): boolean {
  return (
    left.schemaVersion === right.schemaVersion &&
    left.status === right.status &&
    left.attemptId === right.attemptId &&
    left.leaseId === right.leaseId &&
    left.uploadId === right.uploadId &&
    left.attemptNumber === right.attemptNumber &&
    left.sourceManifestDigest === right.sourceManifestDigest &&
    left.sourceObjectVersion === right.sourceObjectVersion &&
    left.sourceSha256 === right.sourceSha256 &&
    left.sourceSizeBytes === right.sourceSizeBytes &&
    left.scanPolicyId === right.scanPolicyId &&
    left.scanPolicyVersion === right.scanPolicyVersion &&
    left.scanPolicyDigest === right.scanPolicyDigest &&
    left.providerCode === right.providerCode &&
    left.expectedRootVersion === right.expectedRootVersion &&
    left.rootVersionAtClaim === right.rootVersionAtClaim &&
    left.governanceEpochAtClaim === right.governanceEpochAtClaim &&
    left.workerPrincipalCode === right.workerPrincipalCode &&
    left.leaseOwnerId === right.leaseOwnerId &&
    left.claimedAt.getTime() === right.claimedAt.getTime() &&
    left.leaseExpiresAt.getTime() === right.leaseExpiresAt.getTime() &&
    left.maximumLeaseMs === right.maximumLeaseMs &&
    left.claimReceiptDigest === right.claimReceiptDigest
  )
}

function exactDecisionHistoryForRoot(
  decisions: readonly UploadDecision[],
  root: UploadRecordV7
): ReturnType<typeof effectiveUploadDecisions> {
  const effective = effectiveUploadDecisions(decisions)
  if (
    !effective ||
    effective.ordered.length !== root.acceptedOrderWatermark ||
    effective.ordered.some(
      (decision, index) => decision.acceptedOrder !== index + 1
    ) ||
    (effective.ordered.at(-1)?.acceptedOrder ?? 0) !==
      root.acceptedOrderWatermark ||
    effective.effective.length !== root.effectiveDecisionCount ||
    digestDecisionSet(effective.effective) !== root.effectiveDecisionSetDigest
  ) {
    return null
  }
  return effective
}

function governanceClaimReceiptsMatch(
  left: UploadGovernanceClaimReceiptV1,
  right: UploadGovernanceClaimReceiptV1
): boolean {
  return (
    left.schemaVersion === right.schemaVersion &&
    left.workId === right.workId &&
    left.uploadId === right.uploadId &&
    left.stage === right.stage &&
    left.expectedWorkVersion === right.expectedWorkVersion &&
    left.claimedWorkVersion === right.claimedWorkVersion &&
    left.expectedRootVersion === right.expectedRootVersion &&
    left.rootVersionAtClaim === right.rootVersionAtClaim &&
    left.governanceEpochAtClaim === right.governanceEpochAtClaim &&
    left.sourceManifestDigest === right.sourceManifestDigest &&
    left.sourceObjectVersion === right.sourceObjectVersion &&
    left.sourceSha256 === right.sourceSha256 &&
    left.sourceSizeBytes === right.sourceSizeBytes &&
    left.policyId === right.policyId &&
    left.policyVersion === right.policyVersion &&
    left.policyDigest === right.policyDigest &&
    left.providerCode === right.providerCode &&
    left.attemptId === right.attemptId &&
    left.leaseId === right.leaseId &&
    left.leaseOwnerId === right.leaseOwnerId &&
    left.attemptNumber === right.attemptNumber &&
    left.workerPrincipalCode === right.workerPrincipalCode &&
    left.claimedAt.getTime() === right.claimedAt.getTime() &&
    left.expiresAt.getTime() === right.expiresAt.getTime() &&
    left.claimReceiptDigest === right.claimReceiptDigest
  )
}

function normalizedWorkEvidenceMatchesClaim(
  envelope: NormalizedGovernanceDecisionEvidenceV1,
  claim: UploadGovernanceClaimReceiptV1
): boolean {
  if (envelope.kind === "MALWARE_RESULT") return false
  const evidence = envelope.evidence
  if (
    evidence.decisionType !== claim.stage ||
    evidence.workId !== claim.workId ||
    evidence.workVersionAtClaim !== claim.claimedWorkVersion ||
    evidence.attemptId !== claim.attemptId ||
    evidence.leaseId !== claim.leaseId ||
    evidence.leaseOwnerId !== claim.leaseOwnerId ||
    evidence.claimReceiptDigest !== claim.claimReceiptDigest ||
    evidence.rootVersionAtClaim !== claim.rootVersionAtClaim ||
    evidence.governanceEpochAtClaim !== claim.governanceEpochAtClaim ||
    evidence.sourceManifestDigest !== claim.sourceManifestDigest ||
    evidence.sourceObjectVersion !== claim.sourceObjectVersion ||
    evidence.sourceSha256 !== claim.sourceSha256 ||
    evidence.sourceSizeBytes !== claim.sourceSizeBytes
  ) {
    return false
  }
  if (envelope.kind === "MEDIA_INTEGRITY_SAFE") {
    const inspection = envelope.evidence
    return (
      claim.stage === "MEDIA_INTEGRITY" &&
      inspection.engineCode === claim.providerCode &&
      inspection.decoderPolicyId === claim.policyId &&
      inspection.decoderPolicyVersion === claim.policyVersion &&
      inspection.decoderPolicyDigest === claim.policyDigest
    )
  }
  if (envelope.kind === "EXTERNAL_POLICY_RESULT") {
    const policy = envelope.evidence
    return (
      policy.policyId === claim.policyId &&
      policy.policyVersion === claim.policyVersion &&
      policy.policyDigest === claim.policyDigest &&
      policy.providerCode === claim.providerCode
    )
  }
  const failure = envelope.evidence
  return (
    failure.policyId === claim.policyId &&
    failure.policyVersion === claim.policyVersion &&
    failure.policyDigest === claim.policyDigest &&
    failure.authorityCode === claim.providerCode
  )
}

function authorizedR2TargetMatchesManifest(
  source: NonNullable<UploadRecordV7["sourceManifest"]>,
  target: UploadTargetObjectManifestV2,
  authority: AuthorizedR2DerivativeTargetV1 | undefined
): authority is AuthorizedR2DerivativeTargetV1 {
  if (authority === undefined) return false
  const proof = authority.immutableObjectProof
  const targetProof = target.immutableObjectProof
  return (
    isLocallyAuthorizedR2DerivativeTargetV1(authority) &&
    authority.technicalVariant === target.variant &&
    authority.targetMaximumWidth === target.targetMaximumWidth &&
    authority.storageProvider === target.storageProvider &&
    authority.logicalBucketCode === target.bucketCode &&
    authority.objectKey === target.objectKey &&
    authority.applicationObjectVersion === target.objectVersion &&
    authority.exactSizeBytes === target.actualSizeBytes &&
    authority.sha256 === target.checksumDigest &&
    authority.contentType === target.detectedMimeType &&
    authority.sourceManifestDigest === target.sourceManifestDigest &&
    authority.sourceObjectVersion === source.objectVersion &&
    authority.sourceSha256 === source.checksumDigest &&
    authority.transformParametersDigest === target.transformParametersDigest &&
    authority.variantTransformAuthorityDigest ===
      target.variantTransformAuthorityDigest &&
    proof.proofDigest === targetProof.proofDigest &&
    proof.objectIdentityDigest === targetProof.objectIdentityDigest &&
    proof.applicationObjectVersion === targetProof.applicationObjectVersion &&
    proof.storageEntityTag === targetProof.storageEntityTag &&
    proof.exactSizeBytes === targetProof.exactSizeBytes &&
    proof.sha256 === targetProof.sha256 &&
    proof.verifiedAt.getTime() === targetProof.verifiedAt.getTime()
  )
}

function trustedProductionTargetSetMatches(
  source: NonNullable<UploadRecordV7["sourceManifest"]>,
  targetSet: UploadTargetSetV2,
  decoderFingerprintDigest: string,
  authorities: readonly AuthorizedR2DerivativeTargetV1[]
): boolean {
  if (source.storageProvider === "TEST_FAKE") {
    return (
      authorities.length === 0 &&
      validateServiceMediaTargetSetV2Complete(source, targetSet, {
        authorityClass: "TEST_FAKE",
      }).ok
    )
  }
  if (
    !isSha256Digest(decoderFingerprintDigest) ||
    authorities.length !== 3 ||
    targetSet.targets.length !== 3 ||
    !validateServiceMediaProductionTargetSetV2Complete(
      source,
      targetSet,
      decoderFingerprintDigest
    ).ok
  ) {
    return false
  }
  return targetSet.targets.every((target, index) => {
    return authorizedR2TargetMatchesManifest(source, target, authorities[index])
  })
}

function validIdempotencyKey(value: unknown): value is string {
  return typeof value === "string" && IDEMPOTENCY_KEY_PATTERN.test(value)
}

function cloneEvidencePolicy(
  policy: UploadEvidenceRetentionPolicy
): UploadEvidenceRetentionPolicy {
  return Object.freeze({
    ...policy,
    evidencePurgeAfter:
      policy.evidencePurgeAfter === null
        ? null
        : new Date(policy.evidencePurgeAfter.getTime()),
  })
}

function cloneRuntimeAuthority(
  runtime: UploadRuntimeAuthority
): UploadRuntimeAuthority {
  return Object.freeze({
    purposePolicy: Object.freeze({
      ...runtime.purposePolicy,
      allowedParentTypes: Object.freeze([
        ...runtime.purposePolicy.allowedParentTypes,
      ]),
      allowedDeclaredMimeTypes: Object.freeze([
        ...runtime.purposePolicy.allowedDeclaredMimeTypes,
      ]),
      requiredDecisions: Object.freeze(
        runtime.purposePolicy.requiredDecisions.map((decision) =>
          Object.freeze({ ...decision })
        )
      ),
      targetRules: Object.freeze(
        runtime.purposePolicy.targetRules.map((rule) =>
          Object.freeze({
            ...rule,
            variants: Object.freeze([...rule.variants]),
            relationships: Object.freeze([...rule.relationships]),
            detectedMimeTypes: Object.freeze([...rule.detectedMimeTypes]),
            transformParametersDigests: Object.freeze([
              ...rule.transformParametersDigests,
            ]),
          })
        )
      ),
    }),
    retentionPolicy: Object.freeze({ ...runtime.retentionPolicy }),
    evidenceRetentionPolicy: cloneEvidencePolicy(
      runtime.evidenceRetentionPolicy
    ),
    parent: Object.freeze({ ...runtime.parent }),
  })
}

function runtimeAuthorityMatches(
  left: UploadRuntimeAuthority,
  right: UploadRuntimeAuthority
): boolean {
  return (
    left.purposePolicy.policyDigest === right.purposePolicy.policyDigest &&
    left.retentionPolicy.policyDigest === right.retentionPolicy.policyDigest &&
    left.evidenceRetentionPolicy.policyDigest ===
      right.evidenceRetentionPolicy.policyDigest &&
    left.parent.authorityDigest === right.parent.authorityDigest &&
    left.parent.parentVersion === right.parent.parentVersion &&
    left.parent.ownerUserId === right.parent.ownerUserId &&
    left.parent.relationship === right.parent.relationship
  )
}

function parentAuthorityIsExact(runtime: UploadRuntimeAuthority): boolean {
  const parent = runtime.parent
  try {
    const resolvedAt = new Date(parent.resolvedAtIso)
    if (
      !exactObject(parent, [
        "purpose",
        "parentType",
        "parentId",
        "actorUserId",
        "ownerUserId",
        "parentVersion",
        "relationship",
        "authorityDigest",
        "resolvedAtIso",
      ]) ||
      !isDefinedUploadPurpose(parent.purpose) ||
      !validateUploadParentReference({
        parentType: parent.parentType,
        parentId: parent.parentId,
      }).ok ||
      parseLowercaseUuid(parent.actorUserId, "Upload parent actor") !==
        parent.actorUserId ||
      parseLowercaseUuid(parent.ownerUserId, "Upload parent owner") !==
        parent.ownerUserId ||
      !Number.isFinite(resolvedAt.getTime()) ||
      resolvedAt.toISOString() !== parent.resolvedAtIso ||
      !positiveVersion(parent.parentVersion) ||
      (parent.relationship === "OWNER" &&
        parent.actorUserId !== parent.ownerUserId)
    ) {
      return false
    }
    const { authorityDigest, ...facts } = parent
    return (
      isSha256Digest(authorityDigest) &&
      ((parent.purpose === "service_media" &&
        parent.parentType === "service_gig") ||
      (parent.purpose === "message_attachment" &&
        parent.parentType === "conversation_message")
        ? parent.parentVersion === 1
        : authorityDigest === digestUploadParentAuthority(facts))
    )
  } catch {
    return false
  }
}

function runtimeForNewIntentIsExact(
  runtime: UploadRuntimeAuthority | null,
  actorUserId: InternalUserId,
  purpose: UploadPurpose,
  parent: UploadParentReference
): runtime is UploadRuntimeAuthority {
  if (
    !runtime ||
    !exactObject(runtime, [
      "purposePolicy",
      "retentionPolicy",
      "evidenceRetentionPolicy",
      "parent",
    ]) ||
    !isExactUploadPurposePolicy(runtime.purposePolicy) ||
    !isExactUploadRetentionPolicy(runtime.retentionPolicy) ||
    !isExactUploadEvidenceRetentionPolicy(runtime.evidenceRetentionPolicy) ||
    !parentAuthorityIsExact(runtime) ||
    runtime.purposePolicy.purpose !== purpose ||
    runtime.retentionPolicy.purpose !== purpose ||
    runtime.retentionPolicy.maximumExposure !==
      runtime.purposePolicy.maximumExposure ||
    runtime.purposePolicy.retentionPolicyVersion !==
      runtime.retentionPolicy.policyVersion ||
    runtime.purposePolicy.retentionClass !==
      runtime.retentionPolicy.retentionClass ||
    runtime.parent.ownerUserId !== actorUserId
  ) {
    return false
  }
  return resolvedParentMatchesRequest(
    purpose,
    parent,
    runtime.parent,
    actorUserId
  )
}

function runtimeForRootIsExact(
  runtime: UploadRuntimeAuthority | null,
  upload: UploadRecord,
  actorUserId: InternalUserId
): runtime is UploadRuntimeAuthority {
  return (
    runtime !== null &&
    exactObject(runtime, [
      "purposePolicy",
      "retentionPolicy",
      "evidenceRetentionPolicy",
      "parent",
    ]) &&
    isExactUploadPurposePolicy(runtime.purposePolicy) &&
    isExactUploadRetentionPolicy(runtime.retentionPolicy) &&
    isExactUploadEvidenceRetentionPolicy(runtime.evidenceRetentionPolicy) &&
    parentAuthorityIsExact(runtime) &&
    runtime.purposePolicy.purpose === upload.purpose &&
    runtime.retentionPolicy.purpose === upload.purpose &&
    runtime.retentionPolicy.maximumExposure ===
      runtime.purposePolicy.maximumExposure &&
    runtime.purposePolicy.retentionPolicyVersion ===
      runtime.retentionPolicy.policyVersion &&
    runtime.purposePolicy.retentionClass ===
      runtime.retentionPolicy.retentionClass &&
    resolvedParentMatchesRequest(
      upload.purpose,
      { parentType: upload.parentType, parentId: upload.parentId },
      runtime.parent,
      actorUserId,
      {
        ownerUserId: upload.ownerUserId,
        parentVersion: upload.parentVersion,
        authorityDigest: upload.parentAuthorityDigest,
      }
    ) &&
    runtime.parent.ownerUserId === upload.ownerUserId &&
    runtime.parent.parentVersion === upload.parentVersion &&
    runtime.parent.authorityDigest === upload.parentAuthorityDigest &&
    runtime.purposePolicy.policyVersion === upload.purposePolicyVersion &&
    runtime.purposePolicy.policyDigest === upload.purposePolicyDigest &&
    runtime.purposePolicy.governancePolicyVersion ===
      upload.governancePolicyVersion &&
    runtime.purposePolicy.maximumExposure === upload.maximumExposure &&
    runtime.purposePolicy.exposureClass === upload.exposureClass &&
    isUploadExposureAllowedForPurpose(upload.purpose, upload.exposureClass) &&
    retentionPolicyMatchesRoot(upload, runtime.retentionPolicy)
  )
}

function targetSetWithNoTargets(
  sourceManifestDigest: string | null
): UploadTargetSet {
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    sourceManifestDigest,
    targetCount: 0,
    targets: Object.freeze([]),
  })
  return Object.freeze({
    ...facts,
    targetSetDigest: digestTargetSet(facts),
  })
}

function ownerDto(
  document: UploadOwnerProjectionDocument
): UploadOwnerStatusDto {
  return Object.freeze({
    uploadId: document._id,
    purpose: document.purposeCode,
    parentType: document.parentType,
    parentId: document.parentId,
    state: document.state,
    filename: document.clientFilename,
    declaredMimeType: document.clientDeclaredMimeType,
    declaredSizeBytes: document.clientDeclaredSizeBytes,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
    intentExpiresAt: document.intentExpiresAt.toISOString(),
    safeReasonCode: mapUploadOwnerSafeReason(document.publicReasonCode),
  })
}

function rootDeletionEligible(upload: UploadRecord, now: Date): boolean {
  const eligibleAt =
    upload.createdAt.getTime() + upload.retention.retentionPeriodMs
  return (
    Number.isSafeInteger(eligibleAt) &&
    now.getTime() >= eligibleAt &&
    ["FINALIZED", "REJECTED", "EXPIRED", "DELETION_PENDING"].includes(
      upload.state
    )
  )
}

function uploadHasDeliverableObjectLineage(
  upload: Pick<UploadRecord, "sourceManifest" | "targetSet">
): boolean {
  return upload.sourceManifest !== null || upload.targetSet.targets.length > 0
}

function immutableDates<T extends UploadRecord>(record: T): T {
  return Object.freeze({
    ...record,
    createdAt: new Date(record.createdAt.getTime()),
    updatedAt: new Date(record.updatedAt.getTime()),
    intentExpiresAt: new Date(record.intentExpiresAt.getTime()),
    expiredAt:
      record.expiredAt === null ? null : new Date(record.expiredAt.getTime()),
    nextAttemptAt:
      record.nextAttemptAt === null
        ? null
        : new Date(record.nextAttemptAt.getTime()),
  }) as T
}

export class UploadRepository {
  constructor(private readonly deps: UploadRepositoryDeps) {}

  private resolveRuntime(
    input: ResolveUploadRuntimeInput
  ): Promise<UploadRuntimeAuthority | null> {
    return this.deps.runtimeBoundary
      ? this.deps.runtimeBoundary.resolveRuntime(input)
      : resolveUploadRuntime(input)
  }

  private fenceRuntime(
    runtime: UploadRuntimeAuthority,
    boundary: UploadRuntimeBoundary,
    context: TransactionalRepositoryContext
  ): Promise<boolean> {
    return this.deps.runtimeBoundary
      ? this.deps.runtimeBoundary.fenceRuntime(runtime, boundary, context)
      : fenceUploadRuntimeAuthority(runtime, boundary, context)
  }

  private resolveVerifiedSource(
    upload: UploadRecord,
    bindingOperationId: string,
    context: RepositoryContext
  ): Promise<UploadVerifiedSourceResult | null> {
    return this.deps.runtimeBoundary
      ? this.deps.runtimeBoundary.resolveVerifiedSource(
          upload,
          bindingOperationId,
          context
        )
      : resolveVerifiedUploadSource(upload, bindingOperationId, context)
  }

  private uploads(): Collection<UploadDocument> {
    return this.deps.db.collection<UploadDocument>("uploads")
  }

  private decisions(): Collection<UploadDecisionDocument> {
    return this.deps.db.collection<UploadDecisionDocument>("upload_decisions")
  }

  private audits(): Collection<UploadAuditEventDocument> {
    return this.deps.db.collection<UploadAuditEventDocument>("audit_events")
  }

  private receipts(): Collection<UploadDeletionReceiptDocument> {
    return this.deps.db.collection<UploadDeletionReceiptDocument>(
      "upload_deletion_receipts"
    )
  }

  private references(): Collection<UploadReferenceDocument> {
    return this.deps.db.collection<UploadReferenceDocument>("upload_references")
  }

  private holds(): Collection<UploadHoldDocument> {
    return this.deps.db.collection<UploadHoldDocument>("upload_holds")
  }

  private invalidateV7GovernanceWork(
    context: TransactionalRepositoryContext,
    current: UploadRecord,
    input: Readonly<{
      commandDigest: string
      failureCode: GovernanceRootInvalidationFailureCode
      evidence: UploadEvidenceRetentionPolicy
      occurredAt: Date
    }>
  ): Promise<RepositoryResult<readonly UploadGovernanceWorkRecordV1[]>> {
    if (!isRootV7(current)) {
      return Promise.resolve(repositorySuccess(Object.freeze([])))
    }
    return cancelGovernanceWorkForRootInvalidation(context, this.deps.db, {
      uploadId: current.uploadId,
      ownerUserId: current.ownerUserId,
      rootVersion: current.version,
      governanceEpoch: current.governanceEpoch,
      commandDigest: input.commandDigest,
      failureCode: input.failureCode,
      evidence: input.evidence,
      occurredAt: input.occurredAt,
    })
  }

  async readSystemUploadRoot(
    context: TransactionalSystemWorkerRepositoryContext,
    uploadIdInput: string
  ): Promise<RepositoryResult<PersistedUploadRecord | null>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(uploadIdInput, "Upload id")
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload id is invalid")
    }
    try {
      const document = await this.uploads().findOne(
        { _id: uploadId } as Filter<UploadDocument>,
        {
          projection: UPLOAD_DOCUMENT_READ_PROJECTION,
          session: context.session,
        }
      )
      return repositorySuccess(
        document === null ? null : mapUploadDocumentToRecord(document)
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure("VALIDATION_FAILED", "Upload root is invalid")
        : repositoryFailure("UNAVAILABLE", "Upload root read unavailable")
    }
  }

  /**
   * Same-session root participant used by durable governance-work CAS
   * operations. The projection deliberately contains only the authority facts
   * that a work mutation is allowed to trust; callers cannot supply or
   * override any of these fields.
   */
  async readGovernanceRoot(
    context: TransactionalSystemWorkerRepositoryContext,
    uploadId: string
  ): Promise<RepositoryResult<UploadGovernanceWorkRootSnapshot | null>> {
    const loaded = await this.readSystemUploadRoot(context, uploadId)
    if (!loaded.ok) return loaded
    if (loaded.value === null) return repositorySuccess(null)
    const root = loaded.value
    const source = root.sourceManifest
    if (
      !isRootV7(root) ||
      root.purpose !== "service_media" ||
      source === null ||
      !isServiceMediaAllowedDetectedMime(source.detectedMimeType)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service-media governance root is unavailable"
      )
    }
    const decisions = await this.readSystemGovernanceDecisions(
      context,
      root.uploadId
    )
    if (!decisions.ok) return decisions
    const effective = effectiveUploadDecisions(decisions.value)
    if (!effective) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service-media governance decisions are invalid"
      )
    }
    const byType = new Map(
      effective.effective.map(
        (decision) => [decision.decisionType, decision.result] as const
      )
    )
    return repositorySuccess(
      Object.freeze({
        schemaVersion: 7 as const,
        uploadId: root.uploadId,
        ownerUserId: root.ownerUserId,
        purpose: "service_media" as const,
        state: root.state,
        version: root.version,
        governanceEpoch: root.governanceEpoch,
        sourceManifestDigest: source.manifestDigest,
        sourceObjectVersion: source.objectVersion,
        sourceSha256: source.checksumDigest,
        sourceSizeBytes: source.actualSizeBytes,
        sourceDetectedMimeType: source.detectedMimeType,
        effectiveDecisionCount: root.effectiveDecisionCount,
        effectiveDecisionSetDigest: root.effectiveDecisionSetDigest,
        effectiveDecisionResults: Object.freeze({
          MALWARE_SCAN: byType.get("MALWARE_SCAN") ?? null,
          MEDIA_INTEGRITY: byType.get("MEDIA_INTEGRITY") ?? null,
          IMAGE_SAFETY: byType.get("IMAGE_SAFETY") ?? null,
          CONTENT_MODERATION: byType.get("CONTENT_MODERATION") ?? null,
        }),
        governanceSealStatus: root.governanceSealStatus,
        governanceSealSchemaVersion:
          root.governanceSeal?.schemaVersion === 3 ? 3 : null,
        governanceSealDigest: root.governanceSeal?.sealDigest ?? null,
        deletionState: root.retention.deletionState,
        deletedAt:
          root.retention.deletedAt === null
            ? null
            : new Date(root.retention.deletedAt.getTime()),
        expiredAt:
          root.expiredAt === null ? null : new Date(root.expiredAt.getTime()),
        holdEpoch: root.holdEpoch,
        activeHoldCount: root.activeHoldCount,
        activeHoldSetDigest: root.activeHoldSetDigest,
      })
    )
  }

  /**
   * Same-document write fence for private derivative-slot transactions. The
   * no-op version assignment deliberately makes the root a write participant,
   * so a concurrent stale-causing root mutation cannot commit beside the work
   * CAS as a snapshot-isolation write skew.
   */
  async writeFenceGovernanceRoot(
    context: TransactionalSystemWorkerRepositoryContext,
    root: UploadGovernanceWorkRootSnapshot
  ): Promise<RepositoryResult<void>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    const filter = {
      _id: root.uploadId,
      ownerUserId: root.ownerUserId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: root.state,
      version: root.version,
      governanceEpoch: root.governanceEpoch,
      "sourceManifest.manifestDigest": root.sourceManifestDigest,
      "sourceManifest.objectVersion": root.sourceObjectVersion,
      "sourceManifest.checksumDigest": root.sourceSha256,
      "sourceManifest.actualSizeBytes": root.sourceSizeBytes,
      "sourceManifest.detectedMimeType": root.sourceDetectedMimeType,
      effectiveDecisionCount: root.effectiveDecisionCount,
      effectiveDecisionSetDigest: root.effectiveDecisionSetDigest,
      governanceSealStatus: root.governanceSealStatus,
      deletionState: root.deletionState,
      deletedAt: root.deletedAt,
      expiredAt: root.expiredAt,
      holdEpoch: root.holdEpoch,
      activeHoldCount: root.activeHoldCount,
      activeHoldSetDigest: root.activeHoldSetDigest,
      ...(root.governanceSealStatus === "NONE"
        ? { governanceSeal: null }
        : {
            "governanceSeal.schemaVersion": root.governanceSealSchemaVersion,
            "governanceSeal.sealDigest": root.governanceSealDigest,
          }),
    } as Filter<UploadDocument>
    try {
      const result = await this.uploads().updateOne(
        filter,
        { $set: { version: root.version } },
        { session: context.session }
      )
      return result.acknowledged && result.matchedCount === 1
        ? repositorySuccess(undefined)
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Upload governance root write fence lost"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload governance root write fence unavailable"
      )
    }
  }

  private async replaceSystemRootV7(
    context: TransactionalSystemWorkerRepositoryContext,
    before: PersistedUploadRecord,
    after: UploadRecordV7,
    filter: Filter<UploadDocument>
  ): Promise<RepositoryResult<UploadRecordV7>> {
    let document: UploadDocumentV7
    try {
      if (!validateUploadRecordV7(after)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Upload root v7 is invalid"
        )
      }
      document = mapUploadRecordToDocument(after)
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload root v7 is invalid")
    }
    const { _id: ignored, ...replacement } = document
    void ignored
    try {
      const updated = await this.uploads().findOneAndUpdate(
        filter,
        { $set: replacement },
        {
          projection: UPLOAD_DOCUMENT_READ_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      if (!updated) {
        return repositoryFailure("VERSION_CONFLICT", "Upload root changed")
      }
      const parsed = mapUploadDocumentToRecord(updated)
      if (!isRootV7(parsed) || parsed.version !== after.version) {
        return repositoryFailure("VERSION_CONFLICT", "Upload root changed")
      }
      return repositorySuccess(parsed)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Upload mutation unavailable")
    } finally {
      void before
    }
  }

  async upgradeServiceMediaRootToV7(
    context: TransactionalSystemWorkerRepositoryContext,
    command: UpgradeServiceMediaRootToV7Command
  ): Promise<RepositoryResult<UploadRecordV7>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      !exactObject(command, ["uploadId", "expectedRootVersion"]) ||
      !positiveVersion(command.expectedRootVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload root upgrade command is invalid"
      )
    }
    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    if (!current || current.version !== command.expectedRootVersion) {
      return repositoryFailure("VERSION_CONFLICT", "Upload root changed")
    }
    if (isRootV7(current)) {
      return current.scanAttemptReceipts.length === 0 &&
        current.currentScanAttempt === null
        ? repositorySuccess(current)
        : repositoryFailure(
            "STATE_CONFLICT",
            "Upload root already has governance history"
          )
    }
    const scheduleOrigin = current.malwareScheduleOriginAt
    const firstAttemptAt =
      scheduleOrigin === null
        ? null
        : computeGovernanceWorkNextAttemptAt(
            scheduleOrigin,
            1,
            current.uploadId
          )
    const eligibleCandidate =
      firstAttemptAt === null
        ? current
        : Object.freeze({ ...current, nextAttemptAt: firstAttemptAt })
    if (
      firstAttemptAt === null ||
      (current.nextAttemptAt !== null &&
        current.nextAttemptAt.getTime() !== firstAttemptAt.getTime()) ||
      !isUploadRecordEligibleForP32DSystemUpgrade(eligibleCandidate)
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload root is ineligible for system upgrade"
      )
    }
    const next: UploadRecordV7 = Object.freeze({
      ...eligibleCandidate,
      schemaVersion: 7,
      targetSet: current.targetSet,
      currentScanAttempt: null,
      scanAttemptReceipts: Object.freeze([]),
    })
    return this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 6,
      purposeCode: "service_media",
      state: current.state,
      version: current.version,
      sourceManifest: current.sourceManifest,
      targetSet: current.targetSet,
      scanAttemptNumber: 0,
      currentScanAttempt: null,
      governanceEpoch: 0,
      acceptedOrderWatermark: 0,
      effectiveDecisionCount: 0,
      effectiveDecisionSetDigest: EMPTY_UPLOAD_DECISION_SET_DIGEST,
      governanceSeal: null,
      governanceSealStatus: "NONE",
      deletionState: "active",
      deletedAt: null,
      activeHoldCount: 0,
      malwareScheduleOriginAt: current.malwareScheduleOriginAt,
      nextAttemptAt: current.nextAttemptAt,
    } as Filter<UploadDocument>)
  }

  async claimServiceMediaMalwareScan(
    context: TransactionalSystemWorkerRepositoryContext,
    command: ClaimServiceMediaMalwareScanCommand
  ): Promise<
    RepositoryResult<
      Readonly<{ root: UploadRecordV7; claim: UploadMalwareClaimReceiptV1 }>
    >
  > {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "attemptId",
        "leaseId",
        "sourceManifestDigest",
        "sourceObjectVersion",
        "sourceSha256",
        "sourceSizeBytes",
        "scanPolicyId",
        "scanPolicyVersion",
        "scanPolicyDigest",
        "providerCode",
        "claimedAt",
        "leaseExpiresAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !isSha256Digest(command.sourceManifestDigest) ||
      !isSha256Digest(command.sourceSha256) ||
      !isSha256Digest(command.scanPolicyDigest) ||
      !positiveVersion(command.sourceSizeBytes) ||
      !SAFE_TOKEN_PATTERN.test(command.sourceObjectVersion) ||
      !SAFE_TOKEN_PATTERN.test(command.scanPolicyId) ||
      !SAFE_TOKEN_PATTERN.test(command.scanPolicyVersion) ||
      !SAFE_TOKEN_PATTERN.test(command.providerCode) ||
      !trustedMalwareProviderTuple(command) ||
      !finiteDate(command.claimedAt) ||
      !finiteDate(command.leaseExpiresAt) ||
      command.leaseExpiresAt.getTime() - command.claimedAt.getTime() !== 300_000
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware claim command is invalid"
      )
    }
    try {
      parseLowercaseUuid(command.uploadId, "Upload id")
      parseLowercaseUuid(command.attemptId, "Upload malware attempt")
      parseLowercaseUuid(command.leaseId, "Upload malware lease")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware claim command is invalid"
      )
    }
    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    const source = current?.sourceManifest
    const expectedDueAt =
      current && isRootV7(current) ? malwareAttemptDueAt(current) : null
    const retryPair =
      current && isRootV7(current) ? malwareRetryRootPair(current) : null
    if (
      !current ||
      !isRootV7(current) ||
      !source ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      !["QUARANTINED", "SCAN_PENDING", "SCAN_ERROR"].includes(current.state) ||
      current.currentScanAttempt !== null ||
      current.scanAttemptNumber !== current.scanAttemptReceipts.length ||
      (current.scanAttemptReceipts.length > 0 &&
        (retryPair === null ||
          retryPair.rootVersion !== current.version ||
          retryPair.governanceEpoch !== current.governanceEpoch)) ||
      current.scanAttemptNumber >= 5 ||
      current.nextAttemptAt === null ||
      expectedDueAt === null ||
      current.nextAttemptAt.getTime() !== expectedDueAt.getTime() ||
      current.nextAttemptAt.getTime() > command.claimedAt.getTime() ||
      current.retention.deletionState !== "active" ||
      current.expiredAt !== null ||
      current.activeHoldCount !== 0 ||
      source.manifestDigest !== command.sourceManifestDigest ||
      source.objectVersion !== command.sourceObjectVersion ||
      source.checksumDigest !== command.sourceSha256 ||
      source.actualSizeBytes !== command.sourceSizeBytes
    ) {
      return repositoryFailure("VERSION_CONFLICT", "Upload root changed")
    }
    const claimFacts = Object.freeze({
      schemaVersion: 1 as const,
      status: "ACTIVE" as const,
      attemptId: command.attemptId,
      leaseId: command.leaseId,
      uploadId: current.uploadId,
      attemptNumber: current.scanAttemptNumber + 1,
      sourceManifestDigest: source.manifestDigest,
      sourceObjectVersion: source.objectVersion,
      sourceSha256: source.checksumDigest,
      sourceSizeBytes: source.actualSizeBytes,
      scanPolicyId: command.scanPolicyId,
      scanPolicyVersion: command.scanPolicyVersion,
      scanPolicyDigest: command.scanPolicyDigest,
      providerCode: command.providerCode,
      expectedRootVersion: current.version,
      rootVersionAtClaim: current.version + 1,
      governanceEpochAtClaim: current.governanceEpoch,
      workerPrincipalCode: context.systemWorker.principalCode,
      leaseOwnerId: context.systemWorker.leaseOwnerId,
      claimedAt: new Date(command.claimedAt.getTime()),
      leaseExpiresAt: new Date(command.leaseExpiresAt.getTime()),
      maximumLeaseMs: 300_000 as const,
    })
    const claim: UploadMalwareClaimReceiptV1 = Object.freeze({
      ...claimFacts,
      claimReceiptDigest: digestUploadMalwareClaimReceipt({
        ...claimFacts,
        claimedAt: claimFacts.claimedAt.toISOString(),
        leaseExpiresAt: claimFacts.leaseExpiresAt.toISOString(),
      }),
    })
    if (!validateUploadMalwareClaimReceiptV1(claim)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware claim is invalid"
      )
    }
    const next: UploadRecordV7 = Object.freeze({
      ...current,
      state: "SCANNING",
      version: claim.rootVersionAtClaim,
      scanAttemptNumber: claim.attemptNumber,
      currentScanAttempt: claim,
      nextAttemptAt: null,
      updatedAt: new Date(command.claimedAt.getTime()),
    })
    const committed = await this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: current.state,
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      sourceManifest: current.sourceManifest,
      scanAttemptNumber: current.scanAttemptNumber,
      currentScanAttempt: null,
      nextAttemptAt: current.nextAttemptAt,
      deletionState: "active",
      deletedAt: null,
      activeHoldCount: 0,
    } as Filter<UploadDocument>)
    return committed.ok
      ? repositorySuccess(Object.freeze({ root: committed.value, claim }))
      : committed
  }

  async reclaimExpiredServiceMediaMalwareScan(
    context: TransactionalSystemWorkerRepositoryContext,
    command: ReclaimExpiredServiceMediaMalwareScanCommand
  ): Promise<RepositoryResult<UploadRecordV7>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "attemptId",
        "leaseId",
        "expiredLeaseOwnerId",
        "claimReceiptDigest",
        "reclaimedAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !SAFE_TOKEN_PATTERN.test(command.expiredLeaseOwnerId) ||
      !isSha256Digest(command.claimReceiptDigest) ||
      !finiteDate(command.reclaimedAt)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware reclaim command is invalid"
      )
    }
    try {
      parseLowercaseUuid(command.uploadId, "Upload id")
      parseLowercaseUuid(command.attemptId, "Upload malware attempt")
      parseLowercaseUuid(command.leaseId, "Upload malware lease")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware reclaim command is invalid"
      )
    }
    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    const claim =
      current && isRootV7(current) ? current.currentScanAttempt : null
    if (
      !current ||
      !isRootV7(current) ||
      !claim ||
      current.state !== "SCANNING" ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      claim.attemptId !== command.attemptId ||
      claim.leaseId !== command.leaseId ||
      claim.leaseOwnerId !== command.expiredLeaseOwnerId ||
      claim.claimReceiptDigest !== command.claimReceiptDigest ||
      context.systemWorker.leaseOwnerId === command.expiredLeaseOwnerId ||
      claim.leaseExpiresAt.getTime() > command.reclaimedAt.getTime()
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload malware claim changed"
      )
    }
    const receiptFacts = Object.freeze({
      schemaVersion: 1 as const,
      claim,
      result: "RETRYABLE_FAILURE" as const,
      failureClass: "PROVIDER_TIMEOUT" as const,
      failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      failureCode: "LEASE_EXPIRED",
      normalizedEvidenceDigest: null,
      acceptedDecisionId: null,
      finishedAt: new Date(command.reclaimedAt.getTime()),
    })
    const receipt: UploadMalwareAttemptReceiptV1 = Object.freeze({
      ...receiptFacts,
      attemptReceiptDigest: digestUploadMalwareAttemptReceipt({
        schemaVersion: receiptFacts.schemaVersion,
        claimReceiptDigest: claim.claimReceiptDigest,
        result: receiptFacts.result,
        failureClass: receiptFacts.failureClass,
        failureDisposition: receiptFacts.failureDisposition,
        failureCode: receiptFacts.failureCode,
        normalizedEvidenceDigest: null,
        acceptedDecisionId: null,
        finishedAt: receiptFacts.finishedAt.toISOString(),
      }),
    })
    if (!validateUploadMalwareAttemptReceiptV1(receipt)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware reclaim receipt is invalid"
      )
    }
    const nextAttemptAt =
      current.scanAttemptNumber < 5 ? malwareAttemptDueAt(current) : null
    const next: UploadRecordV7 = Object.freeze({
      ...current,
      state: "SCAN_ERROR",
      version: current.version,
      currentScanAttempt: null,
      scanAttemptReceipts: Object.freeze([
        ...current.scanAttemptReceipts,
        receipt,
      ]),
      nextAttemptAt,
      publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
      updatedAt: new Date(command.reclaimedAt.getTime()),
    })
    return this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: "SCANNING",
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      sourceManifest: current.sourceManifest,
      scanAttemptNumber: current.scanAttemptNumber,
      "currentScanAttempt.status": "ACTIVE",
      "currentScanAttempt.attemptId": command.attemptId,
      "currentScanAttempt.leaseId": command.leaseId,
      "currentScanAttempt.leaseOwnerId": command.expiredLeaseOwnerId,
      "currentScanAttempt.workerPrincipalCode": claim.workerPrincipalCode,
      "currentScanAttempt.claimReceiptDigest": command.claimReceiptDigest,
      "currentScanAttempt.sourceManifestDigest": claim.sourceManifestDigest,
      "currentScanAttempt.sourceObjectVersion": claim.sourceObjectVersion,
      "currentScanAttempt.sourceSha256": claim.sourceSha256,
      "currentScanAttempt.sourceSizeBytes": claim.sourceSizeBytes,
      "currentScanAttempt.scanPolicyId": claim.scanPolicyId,
      "currentScanAttempt.scanPolicyVersion": claim.scanPolicyVersion,
      "currentScanAttempt.scanPolicyDigest": claim.scanPolicyDigest,
      "currentScanAttempt.providerCode": claim.providerCode,
      "currentScanAttempt.rootVersionAtClaim": claim.rootVersionAtClaim,
      "currentScanAttempt.governanceEpochAtClaim": claim.governanceEpochAtClaim,
      "currentScanAttempt.leaseExpiresAt": { $lte: command.reclaimedAt },
      deletionState: "active",
      deletedAt: null,
      activeHoldCount: 0,
    } as Filter<UploadDocument>)
  }

  async revalidateServiceMediaMalwareScan(
    context: TransactionalSystemWorkerRepositoryContext,
    command: RevalidateServiceMediaMalwareScanCommand
  ): Promise<RepositoryResult<UploadRecordV7>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    const providerMode = trustedMalwareProviderMode(command)
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "expectedLastAttemptReceiptDigest",
        "sourceManifestDigest",
        "sourceObjectVersion",
        "sourceSha256",
        "sourceSizeBytes",
        "scanPolicyId",
        "scanPolicyVersion",
        "scanPolicyDigest",
        "providerCode",
        "revalidatedAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !isSha256Digest(command.expectedLastAttemptReceiptDigest) ||
      !isSha256Digest(command.sourceManifestDigest) ||
      !SAFE_TOKEN_PATTERN.test(command.sourceObjectVersion) ||
      !isSha256Digest(command.sourceSha256) ||
      !positiveVersion(command.sourceSizeBytes) ||
      !SAFE_TOKEN_PATTERN.test(command.scanPolicyId) ||
      !SAFE_TOKEN_PATTERN.test(command.scanPolicyVersion) ||
      !isSha256Digest(command.scanPolicyDigest) ||
      !SAFE_TOKEN_PATTERN.test(command.providerCode) ||
      providerMode === null ||
      !finiteDate(command.revalidatedAt)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware revalidation command is invalid"
      )
    }
    try {
      parseLowercaseUuid(command.uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware revalidation command is invalid"
      )
    }

    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    const source = current?.sourceManifest
    const last =
      current && isRootV7(current) ? current.scanAttemptReceipts.at(-1) : null
    const retryPair =
      current && isRootV7(current) ? malwareRetryRootPair(current) : null
    const nextAttemptAt =
      current && isRootV7(current) ? malwareAttemptDueAt(current) : null
    if (
      !current ||
      !isRootV7(current) ||
      current.purpose !== "service_media" ||
      !source ||
      !last ||
      current.state !== "SCAN_ERROR" ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      current.currentScanAttempt !== null ||
      current.nextAttemptAt !== null ||
      current.scanAttemptNumber !== current.scanAttemptReceipts.length ||
      current.scanAttemptNumber < 1 ||
      current.scanAttemptNumber >= 5 ||
      retryPair === null ||
      retryPair.rootVersion !== current.version ||
      retryPair.governanceEpoch !== current.governanceEpoch ||
      nextAttemptAt === null ||
      current.retention.deletionState !== "active" ||
      current.expiredAt !== null ||
      current.activeHoldCount !== 0 ||
      source.manifestDigest !== command.sourceManifestDigest ||
      source.objectVersion !== command.sourceObjectVersion ||
      source.checksumDigest !== command.sourceSha256 ||
      source.actualSizeBytes !== command.sourceSizeBytes ||
      last.result !== "DEPENDENCY_BLOCKED" ||
      last.failureClass !== "DEPENDENCY_UNAVAILABLE" ||
      last.failureDisposition !== "IMMEDIATE_DEPENDENCY_BLOCK" ||
      last.failureCode === null ||
      !isServiceMediaStageFailureForOperation(
        {
          failureClass: last.failureClass,
          failureDisposition: last.failureDisposition,
          failureCode: last.failureCode,
        },
        "MALWARE_SCAN",
        providerMode
      ) ||
      last.normalizedEvidenceDigest === null ||
      last.acceptedDecisionId === null ||
      last.attemptReceiptDigest !== command.expectedLastAttemptReceiptDigest ||
      last.claim.sourceManifestDigest !== command.sourceManifestDigest ||
      last.claim.sourceObjectVersion !== command.sourceObjectVersion ||
      last.claim.sourceSha256 !== command.sourceSha256 ||
      last.claim.sourceSizeBytes !== command.sourceSizeBytes ||
      last.claim.scanPolicyId !== command.scanPolicyId ||
      last.claim.scanPolicyVersion !== command.scanPolicyVersion ||
      last.claim.scanPolicyDigest !== command.scanPolicyDigest ||
      last.claim.providerCode !== command.providerCode ||
      last.finishedAt.getTime() > command.revalidatedAt.getTime()
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload malware revalidation authority changed"
      )
    }

    const evidence = getApprovedUploadEvidenceRetentionPolicy("service_media")
    if (!evidence) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware revalidation evidence policy is unavailable"
      )
    }
    const commandDigest = digestServiceMediaGovernanceCommand({
      operation: "REVALIDATE_MALWARE_DEPENDENCY_BLOCK",
      uploadId: command.uploadId,
      expectedRootVersion: command.expectedRootVersion,
      expectedGovernanceEpoch: command.expectedGovernanceEpoch,
      expectedLastAttemptReceiptDigest:
        command.expectedLastAttemptReceiptDigest,
      sourceManifestDigest: command.sourceManifestDigest,
      sourceObjectVersion: command.sourceObjectVersion,
      sourceSha256: command.sourceSha256,
      sourceSizeBytes: command.sourceSizeBytes,
      scanPolicyId: command.scanPolicyId,
      scanPolicyVersion: command.scanPolicyVersion,
      scanPolicyDigest: command.scanPolicyDigest,
      providerCode: command.providerCode,
      revalidatedAt: command.revalidatedAt.toISOString(),
    })
    const next: UploadRecordV7 = Object.freeze({
      ...current,
      state: "SCAN_PENDING",
      version: current.version + 1,
      nextAttemptAt: new Date(nextAttemptAt.getTime()),
      publicReasonCode: "UPLOAD_PENDING",
      updatedAt: new Date(command.revalidatedAt.getTime()),
    })
    const currentDocument = mapUploadRecordToDocument(
      current
    ) as UploadDocumentV7
    const committed = await this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: "SCAN_ERROR",
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      sourceManifest: currentDocument.sourceManifest,
      scanAttemptNumber: current.scanAttemptNumber,
      currentScanAttempt: null,
      scanAttemptReceipts: currentDocument.scanAttemptReceipts,
      nextAttemptAt: null,
      deletionState: "active",
      deletedAt: null,
      expiredAt: null,
      activeHoldCount: 0,
    } as Filter<UploadDocument>)
    if (!committed.ok) return committed
    let audit: UploadAuditEventDocument
    try {
      const beforeAuditRecord = rootV7AsApprovalRecord(current)
      const afterAuditRecord = rootV7AsApprovalRecord(committed.value)
      if (!beforeAuditRecord || !afterAuditRecord) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Upload malware revalidation audit projection is invalid"
        )
      }
      audit = parseUploadAuditDocument(
        deriveUploadAuditDocument(
          {
            eventId: randomUUID(),
            kind: "SCAN_QUEUE",
            before: beforeAuditRecord,
            after: afterAuditRecord,
            commandDigest,
            publicReasonCode: "UPLOAD_PENDING",
            occurredAt: command.revalidatedAt,
            actorType: "system",
          },
          {
            requestId: context.requestId,
            correlationId: context.correlationId,
            // Ignored for a system event; the derived audit always stores a
            // null actorId and never impersonates the upload owner.
            actorUserId: current.ownerUserId,
          },
          evidence
        )
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware revalidation audit is invalid"
      )
    }
    try {
      const inserted = await this.audits().insertOne(audit, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(inserted)
        ? repositorySuccess(committed.value)
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Upload malware revalidation audit is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload malware revalidation audit unavailable"
      )
    }
  }

  async readSystemGovernanceDecisions(
    context: TransactionalSystemWorkerRepositoryContext,
    uploadIdInput: string
  ): Promise<RepositoryResult<readonly UploadDecision[]>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(uploadIdInput, "Upload id")
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload id is invalid")
    }
    try {
      const documents = await this.decisions()
        .find(
          { uploadId },
          { projection: UPLOAD_DECISION_PROJECTION, session: context.session }
        )
        .sort({ acceptedOrder: 1, _id: 1 })
        .toArray()
      return repositorySuccess(
        Object.freeze(documents.map(mapUploadDecisionDocumentToRecord))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload decision history is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Upload decision history unavailable"
          )
    }
  }

  async readCurrentServiceMediaIntegrityDecisionAuthority(
    context: TransactionalSystemWorkerRepositoryContext,
    uploadIdInput: string
  ): Promise<RepositoryResult<ServiceMediaIntegrityDecisionAuthority>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(uploadIdInput, "Upload id")
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload id is invalid")
    }
    const decisions = await this.readSystemGovernanceDecisions(
      context,
      uploadId
    )
    if (!decisions.ok) return decisions
    const effective = effectiveUploadDecisions(decisions.value)
    const integrity = effective?.effective.find(
      (decision) => decision.decisionType === "MEDIA_INTEGRITY"
    )
    if (
      !effective ||
      effective.effective.length !== 4 ||
      effective.effective.some((decision) => decision.result !== "SAFE") ||
      integrity?.normalizedEvidence?.kind !== "MEDIA_INTEGRITY_SAFE"
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Current media-integrity decision authority is invalid"
      )
    }
    return repositorySuccess(
      Object.freeze({
        authorityMode:
          integrity.normalizedEvidence.evidence.engineAuthorityClass,
        decoderFingerprintDigest:
          integrity.normalizedEvidence.evidence.decoderFingerprintDigest,
        effectiveDecisionCount: 4 as const,
        effectiveDecisionSetDigest: digestDecisionSet(effective.effective),
      })
    )
  }

  async commitServiceMediaMalwareResult(
    context: TransactionalSystemWorkerRepositoryContext,
    command: CommitServiceMediaMalwareResultCommand
  ): Promise<
    RepositoryResult<
      Readonly<{ root: UploadRecordV7; decisionId: string | null }>
    >
  > {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "claimReceiptDigest",
        "attemptReceipt",
        "acceptedDecision",
        "nextState",
        "nextAttemptAt",
        "committedAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !isSha256Digest(command.claimReceiptDigest) ||
      !validateUploadMalwareAttemptReceiptV1(command.attemptReceipt) ||
      !finiteDate(command.committedAt) ||
      (command.nextAttemptAt !== null && !finiteDate(command.nextAttemptAt))
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware result command is invalid"
      )
    }
    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    const claim =
      current && isRootV7(current) ? current.currentScanAttempt : null
    if (
      !current ||
      !isRootV7(current) ||
      !claim ||
      current.state !== "SCANNING" ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      claim.claimReceiptDigest !== command.claimReceiptDigest ||
      !malwareClaimReceiptsMatch(command.attemptReceipt.claim, claim) ||
      command.committedAt.getTime() >= claim.leaseExpiresAt.getTime() ||
      command.attemptReceipt.finishedAt.getTime() !==
        command.committedAt.getTime()
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload malware claim changed"
      )
    }
    const result = command.attemptReceipt.result
    if (result === "CANCELLED") {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Cancelled malware work remains reclaimable"
      )
    }
    const expectedState =
      result === "SAFE"
        ? "SCAN_CLEAN"
        : result === "MALWARE_DETECTED" || result === "TERMINAL_FAILURE"
          ? "REJECTED"
          : "SCAN_ERROR"
    const retryDue =
      result === "RETRYABLE_FAILURE" && current.scanAttemptNumber < 5
    const exactRetryAt = retryDue ? malwareAttemptDueAt(current) : null
    if (
      command.nextState !== expectedState ||
      retryDue !== (command.nextAttemptAt !== null) ||
      (command.nextAttemptAt !== null &&
        (exactRetryAt === null ||
          command.nextAttemptAt.getTime() !== exactRetryAt.getTime())) ||
      (command.acceptedDecision === null) !==
        (command.attemptReceipt.acceptedDecisionId === null)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware result transition is invalid"
      )
    }
    const history = await this.readSystemGovernanceDecisions(
      context,
      current.uploadId
    )
    if (!history.ok) return history
    const currentEffective = exactDecisionHistoryForRoot(history.value, current)
    if (!currentEffective) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload decision history does not match root authority"
      )
    }
    const decision = command.acceptedDecision
    let governanceEpoch = current.governanceEpoch
    let acceptedOrderWatermark = current.acceptedOrderWatermark
    let effectiveDecisionCount = current.effectiveDecisionCount
    let effectiveDecisionSetDigest = current.effectiveDecisionSetDigest
    if (decision !== null) {
      if (
        !validateUploadDecision(decision) ||
        decision.decisionId !== command.attemptReceipt.acceptedDecisionId ||
        decision.uploadId !== current.uploadId ||
        decision.decisionType !== "MALWARE_SCAN" ||
        decision.sourceManifestDigest !== claim.sourceManifestDigest ||
        decision.providerCode !== claim.providerCode ||
        decision.policyId !== claim.scanPolicyId ||
        decision.policyVersion !== claim.scanPolicyVersion ||
        decision.scanAttemptId !== claim.attemptId ||
        decision.scanLeaseId !== claim.leaseId ||
        decision.requestId !== context.requestId ||
        decision.correlationId !== context.correlationId ||
        decision.commandDigest !== context.commandDigest ||
        decision.createdAt.getTime() !== command.committedAt.getTime() ||
        decision.expectedUploadVersion !== current.version ||
        decision.acceptedUploadVersion !== current.version + 1 ||
        decision.acceptedOrder !== current.acceptedOrderWatermark + 1 ||
        decision.governanceEpoch !== current.governanceEpoch + 1 ||
        decision.normalizedEvidenceDigest !==
          command.attemptReceipt.normalizedEvidenceDigest ||
        decision.normalizedEvidence === null ||
        !normalizedMalwareEvidenceMatchesClaim(
          decision.normalizedEvidence,
          claim
        ) ||
        (result === "SAFE" && decision.result !== "SAFE") ||
        (result === "MALWARE_DETECTED" && decision.result !== "REJECTED") ||
        (!["SAFE", "MALWARE_DETECTED"].includes(result) &&
          decision.result !== "ERROR")
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Upload malware decision is invalid"
        )
      }
      const effective = effectiveUploadDecisions([
        ...currentEffective.ordered,
        decision,
      ])
      if (!effective) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Upload decision history is invalid"
        )
      }
      governanceEpoch = decision.governanceEpoch
      acceptedOrderWatermark = decision.acceptedOrder
      effectiveDecisionCount = effective.effective.length
      effectiveDecisionSetDigest = digestDecisionSet(effective.effective)
      let document: UploadDecisionDocument
      try {
        document = mapUploadDecisionToDocument(decision)
        const inserted = await this.decisions().insertOne(document, {
          session: context.session,
        })
        if (!isAcknowledgedInsertResult(inserted)) {
          return repositoryFailure(
            "UNCERTAIN_WRITE",
            "Upload decision write is uncertain"
          )
        }
      } catch (error) {
        rethrowMongoTransactionControlError(error)
        return isMongoDuplicateKeyError(error)
          ? repositoryFailure("IDEMPOTENCY_CONFLICT", "Upload decision exists")
          : repositoryFailure(
              "UNAVAILABLE",
              "Upload decision write unavailable"
            )
      }
    }
    const next: UploadRecordV7 = Object.freeze({
      ...current,
      ...(command.nextState === "REJECTED"
        ? applyUploadRetentionEvent(current, "REJECTED", command.committedAt)
        : {}),
      state: command.nextState,
      version: decision === null ? current.version : current.version + 1,
      currentScanAttempt: null,
      scanAttemptReceipts: Object.freeze([
        ...current.scanAttemptReceipts,
        command.attemptReceipt,
      ]),
      nextAttemptAt:
        command.nextAttemptAt === null
          ? null
          : new Date(command.nextAttemptAt.getTime()),
      publicReasonCode:
        command.nextState === "REJECTED"
          ? "UPLOAD_REJECTED"
          : command.nextState === "SCAN_ERROR"
            ? "UPLOAD_SCAN_UNAVAILABLE"
            : "UPLOAD_PENDING",
      governanceEpoch,
      acceptedOrderWatermark,
      effectiveDecisionCount,
      effectiveDecisionSetDigest,
      updatedAt: new Date(command.committedAt.getTime()),
    })
    const committed = await this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: "SCANNING",
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      sourceManifest: current.sourceManifest,
      scanAttemptNumber: current.scanAttemptNumber,
      "currentScanAttempt.status": "ACTIVE",
      "currentScanAttempt.attemptId": claim.attemptId,
      "currentScanAttempt.leaseId": claim.leaseId,
      "currentScanAttempt.leaseOwnerId": claim.leaseOwnerId,
      "currentScanAttempt.workerPrincipalCode": claim.workerPrincipalCode,
      "currentScanAttempt.claimReceiptDigest": claim.claimReceiptDigest,
      "currentScanAttempt.sourceManifestDigest": claim.sourceManifestDigest,
      "currentScanAttempt.sourceObjectVersion": claim.sourceObjectVersion,
      "currentScanAttempt.sourceSha256": claim.sourceSha256,
      "currentScanAttempt.sourceSizeBytes": claim.sourceSizeBytes,
      "currentScanAttempt.scanPolicyId": claim.scanPolicyId,
      "currentScanAttempt.scanPolicyVersion": claim.scanPolicyVersion,
      "currentScanAttempt.scanPolicyDigest": claim.scanPolicyDigest,
      "currentScanAttempt.providerCode": claim.providerCode,
      "currentScanAttempt.rootVersionAtClaim": claim.rootVersionAtClaim,
      "currentScanAttempt.governanceEpochAtClaim": claim.governanceEpochAtClaim,
      "currentScanAttempt.leaseExpiresAt": { $gt: command.committedAt },
      deletionState: "active",
      deletedAt: null,
      activeHoldCount: 0,
    } as Filter<UploadDocument>)
    return committed.ok
      ? repositorySuccess(
          Object.freeze({
            root: committed.value,
            decisionId: decision?.decisionId ?? null,
          })
        )
      : committed
  }

  /**
   * Second root link in the atomic malware-SAFE composition. The accepted
   * malware decision first commits SCANNING -> SCAN_CLEAN at N+1/E+1. This
   * method then commits SCAN_CLEAN -> MODERATION_PENDING at N+2/E+1 before
   * the same transaction enqueues MEDIA_INTEGRITY against that final pair.
   */
  async queueServiceMediaIntegrityWork(
    context: TransactionalSystemWorkerRepositoryContext,
    command: QueueServiceMediaIntegrityWorkCommand
  ): Promise<RepositoryResult<UploadRecordV7>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "expectedMalwareDecisionId",
        "queuedAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !finiteDate(command.queuedAt)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload media-integrity queue command is invalid"
      )
    }
    try {
      parseLowercaseUuid(command.uploadId, "Upload id")
      parseLowercaseUuid(
        command.expectedMalwareDecisionId,
        "Upload malware decision"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload media-integrity queue command is invalid"
      )
    }

    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    const source = current?.sourceManifest
    const lastAttempt =
      current && isRootV7(current) ? current.scanAttemptReceipts.at(-1) : null
    if (
      !current ||
      !isRootV7(current) ||
      current.purpose !== "service_media" ||
      !source ||
      current.state !== "SCAN_CLEAN" ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      current.currentScanAttempt !== null ||
      current.nextAttemptAt !== null ||
      current.effectiveDecisionCount !== 1 ||
      current.governanceSeal !== null ||
      current.governanceSealStatus !== "NONE" ||
      current.targetSet.schemaVersion !== 1 ||
      current.targetSet.targetCount !== 0 ||
      current.retention.deletionState !== "active" ||
      current.expiredAt !== null ||
      current.activeHoldCount !== 0 ||
      !lastAttempt ||
      lastAttempt.result !== "SAFE" ||
      lastAttempt.acceptedDecisionId !== command.expectedMalwareDecisionId ||
      lastAttempt.finishedAt.getTime() > command.queuedAt.getTime() ||
      current.updatedAt.getTime() > command.queuedAt.getTime()
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload media-integrity queue authority changed"
      )
    }

    const decisions = await this.readSystemGovernanceDecisions(
      context,
      current.uploadId
    )
    if (!decisions.ok) return decisions
    const effective = exactDecisionHistoryForRoot(decisions.value, current)
    const malware = effective?.effective.find(
      (decision) => decision.decisionType === "MALWARE_SCAN"
    )
    if (
      !effective ||
      effective.effective.length !== 1 ||
      digestDecisionSet(effective.effective) !==
        current.effectiveDecisionSetDigest ||
      malware?.decisionId !== command.expectedMalwareDecisionId ||
      malware.result !== "SAFE" ||
      malware.acceptedUploadVersion !== current.version ||
      malware.governanceEpoch !== current.governanceEpoch ||
      malware.normalizedEvidence === null ||
      malware.normalizedEvidenceDigest === null ||
      malware.acceptedOrder !== current.acceptedOrderWatermark ||
      malware.normalizedEvidenceDigest !==
        lastAttempt.normalizedEvidenceDigest ||
      !normalizedMalwareEvidenceMatchesClaim(
        malware.normalizedEvidence,
        lastAttempt.claim
      )
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload media-integrity queue authority changed"
      )
    }

    const next: UploadRecordV7 = Object.freeze({
      ...current,
      state: "MODERATION_PENDING",
      version: current.version + 1,
      publicReasonCode: "UPLOAD_PENDING",
      updatedAt: new Date(command.queuedAt.getTime()),
    })
    const currentDocument = mapUploadRecordToDocument(
      current
    ) as UploadDocumentV7
    return this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: "SCAN_CLEAN",
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      acceptedOrderWatermark: current.acceptedOrderWatermark,
      effectiveDecisionCount: 1,
      effectiveDecisionSetDigest: current.effectiveDecisionSetDigest,
      sourceManifest: currentDocument.sourceManifest,
      currentScanAttempt: null,
      scanAttemptNumber: current.scanAttemptNumber,
      scanAttemptReceipts: currentDocument.scanAttemptReceipts,
      nextAttemptAt: null,
      targetSet: currentDocument.targetSet,
      governanceSeal: null,
      governanceSealStatus: "NONE",
      deletionState: "active",
      deletedAt: null,
      expiredAt: null,
      activeHoldCount: 0,
      updatedAt: current.updatedAt,
    } as Filter<UploadDocument>)
  }

  /**
   * Root/decision participant for a downstream governance-work result. The
   * durable work receipt is written by the work participant first in the same
   * transaction; this method then advances the root/epoch and decision chain.
   */
  async commitServiceMediaGovernanceWorkDecision(
    context: TransactionalSystemWorkerRepositoryContext,
    command: CommitServiceMediaGovernanceWorkDecisionCommand
  ): Promise<
    RepositoryResult<Readonly<{ root: UploadRecordV7; decisionId: string }>>
  > {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "claim",
        "acceptedDecision",
        "nextState",
        "committedAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !finiteDate(command.committedAt) ||
      command.claim.uploadId !== command.uploadId ||
      command.claim.stage === "DERIVATIVES" ||
      command.claim.rootVersionAtClaim !== command.expectedRootVersion ||
      command.claim.governanceEpochAtClaim !== command.expectedGovernanceEpoch
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload governance-work result command is invalid"
      )
    }
    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    const decision = command.acceptedDecision
    const source = current?.sourceManifest
    const expectedBeforeState = "MODERATION_PENDING"
    const terminalSecurityFence =
      decision.result === "ERROR" &&
      decision.normalizedEvidence?.kind === "GOVERNANCE_FAILURE" &&
      decision.normalizedEvidence.evidence.failureDisposition ===
        "TERMINAL_SECURITY_FENCE"
    const expectedNextState =
      decision.result === "REJECTED" || terminalSecurityFence
        ? "REJECTED"
        : "MODERATION_PENDING"
    if (
      !current ||
      !isRootV7(current) ||
      !source ||
      current.state !== expectedBeforeState ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      current.retention.deletionState !== "active" ||
      current.expiredAt !== null ||
      current.activeHoldCount !== 0 ||
      command.nextState !== expectedNextState ||
      command.claim.workerPrincipalCode !==
        context.systemWorker.principalCode ||
      command.claim.leaseOwnerId !== context.systemWorker.leaseOwnerId ||
      command.claim.sourceManifestDigest !== source.manifestDigest ||
      command.claim.sourceObjectVersion !== source.objectVersion ||
      command.claim.sourceSha256 !== source.checksumDigest ||
      command.claim.sourceSizeBytes !== source.actualSizeBytes ||
      !validateUploadDecision(decision) ||
      decision.uploadId !== current.uploadId ||
      decision.sourceManifestDigest !== source.manifestDigest ||
      decision.decisionType !== command.claim.stage ||
      decision.decisionSource !==
        (command.claim.stage === "MEDIA_INTEGRITY"
          ? "GOVERNANCE"
          : "MODERATOR") ||
      decision.providerCode !== command.claim.providerCode ||
      decision.policyId !== command.claim.policyId ||
      decision.policyVersion !== command.claim.policyVersion ||
      decision.scanAttemptId !== null ||
      decision.scanLeaseId !== null ||
      decision.requestId !== context.requestId ||
      decision.correlationId !== context.correlationId ||
      decision.commandDigest !== context.commandDigest ||
      decision.expectedUploadVersion !== current.version ||
      decision.acceptedUploadVersion !== current.version + 1 ||
      decision.acceptedOrder !== current.acceptedOrderWatermark + 1 ||
      decision.governanceEpoch !== current.governanceEpoch + 1 ||
      decision.createdAt.getTime() !== command.committedAt.getTime() ||
      decision.normalizedEvidence === null ||
      decision.normalizedEvidenceDigest === null ||
      !normalizedWorkEvidenceMatchesClaim(
        decision.normalizedEvidence,
        command.claim
      )
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload governance-work result authority changed"
      )
    }
    const history = await this.readSystemGovernanceDecisions(
      context,
      current.uploadId
    )
    if (!history.ok) return history
    const effective = effectiveUploadDecisions([...history.value, decision])
    if (!effective) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload decision history is invalid"
      )
    }
    try {
      const inserted = await this.decisions().insertOne(
        mapUploadDecisionToDocument(decision),
        { session: context.session }
      )
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Upload decision write is uncertain"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure("IDEMPOTENCY_CONFLICT", "Upload decision exists")
        : repositoryFailure("UNAVAILABLE", "Upload decision write unavailable")
    }
    const next: UploadRecordV7 = Object.freeze({
      ...current,
      ...(command.nextState === "REJECTED"
        ? applyUploadRetentionEvent(current, "REJECTED", command.committedAt)
        : {}),
      state: command.nextState,
      version: current.version + 1,
      governanceEpoch: decision.governanceEpoch,
      acceptedOrderWatermark: decision.acceptedOrder,
      effectiveDecisionCount: effective.effective.length,
      effectiveDecisionSetDigest: digestDecisionSet(effective.effective),
      governanceSealStatus: current.governanceSeal === null ? "NONE" : "STALE",
      publicReasonCode:
        command.nextState === "REJECTED" ? "UPLOAD_REJECTED" : "UPLOAD_PENDING",
      firstRejectedAt:
        command.nextState === "REJECTED" && current.firstRejectedAt === null
          ? new Date(command.committedAt.getTime())
          : current.firstRejectedAt,
      updatedAt: new Date(command.committedAt.getTime()),
    })
    const committed = await this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: current.state,
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      acceptedOrderWatermark: current.acceptedOrderWatermark,
      effectiveDecisionCount: current.effectiveDecisionCount,
      effectiveDecisionSetDigest: current.effectiveDecisionSetDigest,
      governanceSealStatus: current.governanceSealStatus,
      ...(current.governanceSeal === null
        ? { governanceSeal: null }
        : {
            "governanceSeal.schemaVersion":
              current.governanceSeal.schemaVersion,
            "governanceSeal.sealDigest": current.governanceSeal.sealDigest,
          }),
      sourceManifest: current.sourceManifest,
      targetSet: current.targetSet,
      activeHoldCount: 0,
      deletionState: "active",
      deletedAt: null,
      expiredAt: null,
    } as Filter<UploadDocument>)
    return committed.ok
      ? repositorySuccess(
          Object.freeze({
            root: committed.value,
            decisionId: decision.decisionId,
          })
        )
      : committed
  }

  /**
   * Rejects an approved service-media root for a current derivative terminal
   * rejection. Derivative results carry no upload decision and therefore leave
   * the governance epoch and accepted-decision chain unchanged.
   */
  async rejectServiceMediaDerivativeSecurityFence(
    context: TransactionalSystemWorkerRepositoryContext,
    command: RejectServiceMediaDerivativeSecurityFenceCommand
  ): Promise<RepositoryResult<UploadRecordV7>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    const { claimReceiptDigest, ...claimFacts } = command.claim
    const failureMode = classifyGovernanceWorkProviderCode(
      "DERIVATIVES",
      command.claim.providerCode
    )
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "claim",
        "failure",
        "committedAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !finiteDate(command.committedAt) ||
      command.claim.uploadId !== command.uploadId ||
      command.claim.stage !== "DERIVATIVES" ||
      command.claim.rootVersionAtClaim !== command.expectedRootVersion ||
      command.claim.governanceEpochAtClaim !==
        command.expectedGovernanceEpoch ||
      command.claim.workerPrincipalCode !==
        context.systemWorker.principalCode ||
      command.claim.leaseOwnerId !== context.systemWorker.leaseOwnerId ||
      claimReceiptDigest !== digestGovernanceClaimReceipt(claimFacts) ||
      failureMode === null ||
      !exactStageFailure(command.failure, "DERIVATIVES", failureMode) ||
      !["TERMINAL_REJECT", "TERMINAL_SECURITY_FENCE"].includes(
        command.failure.failureDisposition
      ) ||
      command.claim.expiresAt.getTime() <= command.committedAt.getTime()
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload derivative terminal-rejection command is invalid"
      )
    }
    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    const source = current?.sourceManifest
    if (
      !current ||
      !isRootV7(current) ||
      !source ||
      current.purpose !== "service_media" ||
      current.state !== "APPROVED" ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      current.governanceSeal?.schemaVersion !== 3 ||
      current.governanceSealStatus !== "CURRENT" ||
      current.effectiveDecisionCount !== 4 ||
      current.retention.deletionState !== "active" ||
      current.retention.deletedAt !== null ||
      current.expiredAt !== null ||
      current.activeHoldCount !== 0 ||
      command.claim.sourceManifestDigest !== source.manifestDigest ||
      command.claim.sourceObjectVersion !== source.objectVersion ||
      command.claim.sourceSha256 !== source.checksumDigest ||
      command.claim.sourceSizeBytes !== source.actualSizeBytes ||
      command.claim.policyId !== SERVICE_MEDIA_DERIVATIVE_POLICY_ID ||
      command.claim.policyVersion !== SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION ||
      command.claim.policyDigest !== SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST ||
      command.claim.providerCode !==
        SERVICE_MEDIA_GOVERNANCE_WORK_PROVIDER_REGISTRY[
          source.storageProvider === "R2" ? "PRODUCTION" : "TEST_FAKE"
        ].DERIVATIVES
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload derivative terminal-rejection authority changed"
      )
    }
    const next: UploadRecordV7 = Object.freeze({
      ...current,
      ...applyUploadRetentionEvent(current, "REJECTED", command.committedAt),
      state: "REJECTED",
      version: current.version + 1,
      governanceSealStatus: "STALE",
      publicReasonCode: "UPLOAD_REJECTED",
      firstRejectedAt:
        current.firstRejectedAt === null
          ? new Date(command.committedAt.getTime())
          : current.firstRejectedAt,
      updatedAt: new Date(command.committedAt.getTime()),
    })
    return this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: "APPROVED",
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      acceptedOrderWatermark: current.acceptedOrderWatermark,
      effectiveDecisionCount: 4,
      effectiveDecisionSetDigest: current.effectiveDecisionSetDigest,
      "governanceSeal.schemaVersion": current.governanceSeal.schemaVersion,
      "governanceSeal.sealDigest": current.governanceSeal.sealDigest,
      governanceSealStatus: "CURRENT",
      sourceManifest: current.sourceManifest,
      targetSet: current.targetSet,
      activeHoldCount: 0,
      deletionState: "active",
      deletedAt: null,
      expiredAt: null,
    } as Filter<UploadDocument>)
  }

  async approveServiceMediaGovernance(
    context: TransactionalSystemWorkerRepositoryContext,
    command: ApproveServiceMediaGovernanceCommand
  ): Promise<RepositoryResult<UploadRecordV7>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "governanceSeal",
        "approvedAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !finiteDate(command.approvedAt)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload governance approval command is invalid"
      )
    }
    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    const seal = command.governanceSeal
    const required = [
      seal.effectiveDecisions.MALWARE_SCAN,
      seal.effectiveDecisions.MEDIA_INTEGRITY,
      seal.effectiveDecisions.IMAGE_SAFETY,
      seal.effectiveDecisions.CONTENT_MODERATION,
    ]
    if (
      !current ||
      !isRootV7(current) ||
      !current.sourceManifest ||
      current.state !== "MODERATION_PENDING" ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      current.activeHoldCount !== 0 ||
      current.retention.deletionState !== "active" ||
      current.targetSet.schemaVersion !== 1 ||
      current.targetSet.targetCount !== 0 ||
      seal.schemaVersion !== 3 ||
      seal.governanceEpoch !== current.governanceEpoch ||
      seal.acceptedOrderWatermark !== current.acceptedOrderWatermark ||
      seal.effectiveDecisionCount !== current.effectiveDecisionCount ||
      seal.effectiveDecisionSetDigest !== current.effectiveDecisionSetDigest ||
      seal.sourceManifestDigest !== current.sourceManifest.manifestDigest ||
      required.some(
        (decision) =>
          decision === null ||
          decision.result !== "SAFE" ||
          decision.normalizedEvidenceDigest === null
      )
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload governance approval authority is stale"
      )
    }
    const decisions = await this.readSystemGovernanceDecisions(
      context,
      current.uploadId
    )
    if (!decisions.ok) return decisions
    const {
      schemaVersion: ignoredSchema,
      scanAttemptReceipts: ignoredHistory,
      ...v6Facts
    } = current
    void ignoredSchema
    void ignoredHistory
    const sealInput: UploadRecord = Object.freeze({
      ...v6Facts,
      targetSet: current.targetSet,
      currentScanAttempt: null,
    })
    const expectedSeal = createUploadGovernanceSeal(
      sealInput,
      decisions.value,
      seal.sealedAt
    )
    if (
      expectedSeal?.schemaVersion !== 3 ||
      expectedSeal.sealDigest !== seal.sealDigest
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload governance approval authority is stale"
      )
    }
    const next: UploadRecordV7 = Object.freeze({
      ...current,
      state: "APPROVED",
      version: current.version + 1,
      governanceSeal: seal,
      governanceSealStatus: "CURRENT",
      publicReasonCode: "UPLOAD_APPROVED",
      updatedAt: new Date(command.approvedAt.getTime()),
    })
    return this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: "MODERATION_PENDING",
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      effectiveDecisionSetDigest: current.effectiveDecisionSetDigest,
      governanceSeal: null,
      governanceSealStatus: "NONE",
      sourceManifest: current.sourceManifest,
      targetSet: current.targetSet,
      activeHoldCount: 0,
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
  }

  async finalizeServiceMediaGovernance(
    context: TransactionalSystemWorkerRepositoryContext,
    command: FinalizeServiceMediaGovernanceCommand
  ): Promise<RepositoryResult<UploadRecordV7>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      !exactObject(command, [
        "uploadId",
        "expectedRootVersion",
        "expectedGovernanceEpoch",
        "expectedSealDigest",
        "targetSet",
        "authorityMode",
        "decoderFingerprintDigest",
        "authorizedTargets",
        "finalizedAt",
      ]) ||
      !positiveVersion(command.expectedRootVersion) ||
      !nonnegativeInteger(command.expectedGovernanceEpoch) ||
      !isSha256Digest(command.expectedSealDigest) ||
      !["TEST_FAKE", "PRODUCTION"].includes(command.authorityMode) ||
      !isSha256Digest(command.decoderFingerprintDigest) ||
      !Array.isArray(command.authorizedTargets) ||
      !finiteDate(command.finalizedAt)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload governance finalization command is invalid"
      )
    }
    const loaded = await this.readSystemUploadRoot(context, command.uploadId)
    if (!loaded.ok) return loaded
    const current = loaded.value
    if (
      !current ||
      !isRootV7(current) ||
      !current.sourceManifest ||
      current.state !== "APPROVED" ||
      current.version !== command.expectedRootVersion ||
      current.governanceEpoch !== command.expectedGovernanceEpoch ||
      current.governanceSealStatus !== "CURRENT" ||
      current.governanceSeal?.schemaVersion !== 3 ||
      current.governanceSeal.sealDigest !== command.expectedSealDigest ||
      current.targetSet.schemaVersion !== 1 ||
      current.activeHoldCount !== 0 ||
      current.retention.deletionState !== "active"
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload governance finalization authority is stale"
      )
    }
    const integrityAuthority =
      await this.readCurrentServiceMediaIntegrityDecisionAuthority(
        context,
        command.uploadId
      )
    if (!integrityAuthority.ok) return integrityAuthority
    if (
      integrityAuthority.value.authorityMode !== command.authorityMode ||
      integrityAuthority.value.decoderFingerprintDigest !==
        command.decoderFingerprintDigest ||
      integrityAuthority.value.effectiveDecisionCount !==
        current.effectiveDecisionCount ||
      integrityAuthority.value.effectiveDecisionSetDigest !==
        current.effectiveDecisionSetDigest ||
      (command.authorityMode === "TEST_FAKE"
        ? current.sourceManifest.storageProvider !== "TEST_FAKE"
        : current.sourceManifest.storageProvider !== "R2") ||
      command.targetSet.sourceManifestDigest !==
        current.sourceManifest.manifestDigest ||
      !trustedProductionTargetSetMatches(
        current.sourceManifest,
        command.targetSet,
        command.decoderFingerprintDigest,
        command.authorizedTargets
      )
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload governance finalization authority is stale"
      )
    }
    const decisions = await this.readSystemGovernanceDecisions(
      context,
      current.uploadId
    )
    if (!decisions.ok) return decisions
    const {
      schemaVersion: ignoredSchema,
      scanAttemptReceipts: ignoredHistory,
      ...v6Facts
    } = current
    void ignoredSchema
    void ignoredHistory
    const sealInput: UploadRecord = Object.freeze({
      ...v6Facts,
      targetSet: current.targetSet,
      currentScanAttempt: null,
    })
    if (!governanceSealMatchesCurrent(sealInput, decisions.value)) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload governance finalization authority is stale"
      )
    }
    const retentionUpdate =
      current.activeReferenceCount === 0
        ? applyUploadRetentionEvent(
            current,
            "FINALIZED_UNREFERENCED",
            command.finalizedAt
          )
        : {}
    const next: UploadRecordV7 = Object.freeze({
      ...current,
      ...retentionUpdate,
      state: "FINALIZED",
      version: current.version + 1,
      targetSet: command.targetSet,
      publicReasonCode: "UPLOAD_APPROVED",
      updatedAt: new Date(command.finalizedAt.getTime()),
    })
    return this.replaceSystemRootV7(context, current, next, {
      _id: current.uploadId,
      schemaVersion: 7,
      purposeCode: "service_media",
      state: "APPROVED",
      version: current.version,
      governanceEpoch: current.governanceEpoch,
      "governanceSeal.schemaVersion": 3,
      "governanceSeal.sealDigest": command.expectedSealDigest,
      governanceSealStatus: "CURRENT",
      sourceManifest: current.sourceManifest,
      targetSet: current.targetSet,
      activeHoldCount: 0,
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
  }

  /** Independent complete subject reads also expose foreign/malformed candidate effects. */
  async readPublicationMediaState(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      head: ServiceGigHeadRecord
      former: PersistedServicePublicationRecord | null
      publicationId: string
      publicationRevision?: number
      reservedReferenceIds?: readonly string[]
      affectedUploadIds?: readonly string[]
      historical?: boolean
    }>
  ): Promise<RepositoryResult<PublicationMediaState>> {
    assertTransactionalRepositoryContext(context)
    try {
      const head = input.head
      if (context.actorUserId !== head.ownerUserId) throw new TypeError()
      const parent = deriveServiceMediaParentAuthority(head)
      const readSubject = async (
        id: string,
        revision: number
      ): Promise<readonly UploadPublicBindingReferenceV4[]> => {
        const rows = await this.references()
          .find(
            {
              subjectType: "service_publication",
              subjectId: id,
            } as Filter<UploadReferenceDocument>,
            {
              projection: UPLOAD_REFERENCE_PROJECTION,
              session: context.session,
            }
          )
          .sort({ _id: 1 })
          .limit(11)
          .toArray()
        if (rows.length > 10) throw new TypeError()
        const bindings = rows.map(mapUploadReferenceDocumentToRecord)
        if (
          bindings.some(
            (b) =>
              !isUploadReferenceV4PublicBinding(b) ||
              b.subjectId !== id ||
              b.subjectVersion !== revision ||
              b.ownerUserId !== head.ownerUserId ||
              b.resourceId !== head.serviceId ||
              b.resourceVersion !== 1 ||
              b.purpose !== "service_media" ||
              b.parentAuthorityDigest !== parent.authorityDigest
          )
        )
          throw new TypeError()
        const result = bindings as readonly UploadPublicBindingReferenceV4[]
        if (
          new Set(result.map((b) => b.uploadId)).size !== result.length ||
          new Set(result.map((b) => b.publicMediaRef)).size !== result.length
        )
          throw new TypeError()
        return result
      }
      const candidateBindings = await readSubject(
        parseLowercaseUuid(input.publicationId, "Publication media identity"),
        input.publicationRevision ?? head.lastPublicationRevision + 1
      )
      const formerBindings = input.former
        ? await readSubject(input.former.publicationId, input.former.revision)
        : []
      for (const id of input.reservedReferenceIds ?? []) {
        const row = await this.references().findOne(
          { _id: parseLowercaseUuid(id, "Reserved binding identity") },
          { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
        )
        if (row && !candidateBindings.some((b) => b.referenceId === id))
          throw new TypeError()
      }
      const ids = [
        ...new Set([
          ...(input.historical ? [] : head.content.mediaUploadIds),
          ...formerBindings.map((b) => b.uploadId),
          ...candidateBindings.map((b) => b.uploadId),
          ...(input.affectedUploadIds ?? []),
        ]),
      ].sort()
      if (ids.length > 20) throw new TypeError()
      const roots: PublicationMediaRoot[] = []
      for (const id of ids) {
        const row = await this.uploads().findOne(
          { _id: parseLowercaseUuid(id, "Publication upload identity") },
          {
            projection: UPLOAD_DOCUMENT_READ_PROJECTION,
            session: context.session,
          }
        )
        const root = mapUploadDocumentToRecord(row)
        if (
          !("schemaVersion" in root) ||
          root.schemaVersion !== 7 ||
          root.ownerUserId !== head.ownerUserId ||
          root.purpose !== "service_media" ||
          root.parentType !== "service_gig" ||
          root.parentId !== head.serviceId ||
          root.parentVersion !== 1 ||
          root.parentAuthorityDigest !== parent.authorityDigest
        )
          throw new TypeError()
        const truth = await this.loadReferenceTruth(
          context,
          root as unknown as UploadRecord
        )
        if (!truth.ok) return truth
        const holds = await this.loadHoldTruth(
          context,
          root as unknown as UploadRecord
        )
        if (!holds.ok) return holds
        const decisions = await this.loadDecisions(context, id)
        if (!decisions.ok) return decisions
        roots.push({
          root: root as UploadRecordV7,
          references: truth.value.records,
          decisions: decisions.value,
        })
      }
      return repositorySuccess(
        Object.freeze({
          roots: Object.freeze(roots),
          formerBindings,
          candidateBindings,
        })
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication media evidence unavailable"
      )
    }
  }

  async readPublicationUploadAudits(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      eventIds: readonly string[]
      uploadIds: readonly string[]
    }>
  ): Promise<RepositoryResult<readonly UploadAuditEventDocument[]>> {
    assertTransactionalRepositoryContext(context)
    try {
      if (
        context.actorUserId !== input.ownerUserId ||
        input.eventIds.length > 20 ||
        new Set(input.eventIds).size !== input.eventIds.length
      )
        throw new TypeError()
      const ids = input.eventIds.map((id) =>
        parseLowercaseUuid(id, "Publication upload audit identity")
      )
      const rows = await this.audits()
        .find({ _id: { $in: ids } }, { session: context.session })
        .limit(21)
        .toArray()
      const audits = rows.map(parseUploadAuditDocument)
      if (
        audits.some(
          (a) =>
            a.ownerUserId !== input.ownerUserId ||
            a.purpose !== "service_media" ||
            !input.uploadIds.includes(a.targetId) ||
            !ids.includes(a._id)
        )
      )
        throw new TypeError()
      return repositorySuccess(Object.freeze(audits))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication upload audit evidence unavailable"
      )
    }
  }

  /** One root CAS for the combined detach/attach; generic reference commands remain v4-denied. */
  async applyPublicationMediaDelta(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      delta: PublicationMediaDelta
      head: ServiceGigHeadRecord
      publicationId: string
      formerPublicationId: string | null
      commandDigest: string
      trustedAt: Date
    }>
  ): Promise<RepositoryResult<UploadRecordV7>> {
    assertTransactionalRepositoryContext(context)
    try {
      const { delta } = input
      if (context.actorUserId !== input.head.ownerUserId) throw new TypeError()
      consumePreparedPublicationMediaDelta(context, input)
      const { before, attached, detached } = delta
      const parent = deriveServiceMediaParentAuthority(input.head)
      if (
        before.ownerUserId !== input.head.ownerUserId ||
        before.parentId !== input.head.serviceId ||
        before.parentAuthorityDigest !== parent.authorityDigest ||
        (!attached && !detached) ||
        (attached &&
          (attached.subjectId !== input.publicationId ||
            attached.uploadId !== before.uploadId ||
            attached.subjectVersion !==
              input.head.lastPublicationRevision + 1 ||
            !delta.attachAuditId)) ||
        (detached &&
          (detached.subjectId !== input.formerPublicationId ||
            detached.uploadId !== before.uploadId ||
            !delta.detachAuditId))
      )
        throw new TypeError()
      const truth = await this.loadReferenceTruth(
        context,
        before as unknown as UploadRecord
      )
      if (!truth.ok) return truth
      const active = truth.value.active.filter(
        (b) => b.referenceId !== detached?.referenceId
      )
      if (detached) {
        const prior = truth.value.active.find(
          (b) => b.referenceId === detached.referenceId
        )
        if (
          !prior ||
          !isUploadReferenceV4PublicBinding(prior) ||
          prior.state !== "ACTIVE" ||
          prior.version !== 1 ||
          !isDeepStrictEqual(
            {
              ...prior,
              state: "DETACHED",
              version: 2,
              detachedAt: input.trustedAt,
              detachCommand: detached.detachCommand,
            },
            detached
          )
        )
          throw new TypeError()
      }
      if (attached) active.push(attached)
      const expected: UploadRecordV7 = {
        ...before,
        ...(before.activeReferenceCount > 0 && active.length === 0
          ? applyUploadRetentionEvent(
              before as unknown as UploadRecord,
              "LAST_REFERENCE_DETACHED",
              input.trustedAt
            )
          : {}),
        version: before.version + 1,
        referenceEpoch: before.referenceEpoch + 1,
        activeReferenceCount: active.length,
        activeReferenceSetDigest: digestReferenceSet(active),
        updatedAt: input.trustedAt,
      }
      const { retention: ignoredRetention, ...expectedWithoutRetention } =
        expected
      const { retention: ignoredInputRetention, ...afterWithoutRetention } =
        delta.after
      void [ignoredRetention, ignoredInputRetention]
      if (!isDeepStrictEqual(expectedWithoutRetention, afterWithoutRetention))
        throw new TypeError()
      const beforeDoc = mapUploadRecordToDocument(before) as UploadDocumentV7
      const afterDoc = mapUploadRecordToDocument(expected) as UploadDocumentV7
      const evidencePolicy =
        getApprovedUploadEvidenceRetentionPolicy("service_media")
      if (!evidencePolicy) throw new TypeError()
      if (detached) {
        const prior = truth.value.active.find(
          (b) => b.referenceId === detached.referenceId
        )!
        const priorDoc = mapUploadReferenceToDocument(prior)
        const nextDoc = mapUploadReferenceToDocument(detached)
        const { _id, ...patch } = nextDoc
        void _id
        const changed = await this.references().findOneAndUpdate(
          {
            _id: priorDoc._id,
            schemaVersion: 4,
            uploadId: priorDoc.uploadId,
            ownerUserId: priorDoc.ownerUserId,
            purposeCode: "service_media",
            subjectId: priorDoc.subjectId,
            subjectVersion: priorDoc.subjectVersion,
            state: "ACTIVE",
            version: 1,
            mediaFreezeCoreDigest: priorDoc.mediaFreezeCoreDigest,
            mediaAuthorityDigest: priorDoc.mediaAuthorityDigest,
            attachedAt: priorDoc.attachedAt,
            detachedAt: null,
            detachCommand: null,
          } as Filter<UploadReferenceDocument>,
          { $set: patch },
          {
            projection: UPLOAD_REFERENCE_PROJECTION,
            returnDocument: "after",
            session: context.session,
          }
        )
        if (
          !changed ||
          !isDeepStrictEqual(
            mapUploadReferenceDocumentToRecord(changed),
            detached
          )
        )
          return repositoryFailure("VERSION_CONFLICT", "Former binding changed")
      }
      if (attached) {
        const inserted = await this.references().insertOne(
          mapUploadReferenceToDocument(attached),
          { session: context.session }
        )
        if (!isAcknowledgedInsertResult(inserted))
          return repositoryFailure(
            "UNCERTAIN_WRITE",
            "Candidate binding insert outcome is uncertain"
          )
      }
      const { _id, ...set } = afterDoc
      void _id
      // Embedded BSON equality depends on property order; bind normalized immutable
      // envelopes by their validated digests and all mutable root facts by version/CAS.
      const {
        governanceSeal: ignoredSeal,
        targetSet: ignoredTargets,
        ...rootCas
      } = beforeDoc
      void [ignoredSeal, ignoredTargets]
      const changed = await this.uploads().findOneAndUpdate(
        {
          ...rootCas,
          "governanceSeal.sealDigest":
            before.governanceSeal?.sealDigest ?? null,
          "targetSet.targetSetDigest": before.targetSet.targetSetDigest,
        } as Filter<UploadDocument>,
        { $set: set },
        {
          projection: UPLOAD_DOCUMENT_READ_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      if (!changed)
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Publication upload root changed"
        )
      if (!isDeepStrictEqual(mapUploadDocumentToRecord(changed), expected))
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Publication upload returned root changed"
        )
      for (const action of [
        { eventId: delta.detachAuditId, kind: "REFERENCE_DETACH" as const },
        { eventId: delta.attachAuditId, kind: "REFERENCE_ATTACH" as const },
      ]) {
        if (!action.eventId) continue
        const audit = parseUploadAuditDocument(
          deriveUploadAuditDocument(
            {
              ...action,
              eventId: action.eventId,
              before: before as unknown as UploadRecord,
              after: expected as unknown as UploadRecord,
              actorType: "user",
              commandDigest: input.commandDigest,
              publicReasonCode: "SERVICE_PUBLICATION_MEDIA_CHANGED",
              occurredAt: input.trustedAt,
            },
            context,
            evidencePolicy
          )
        )
        const inserted = await this.audits().insertOne(audit, {
          session: context.session,
        })
        if (!isAcknowledgedInsertResult(inserted))
          return repositoryFailure(
            "UNCERTAIN_WRITE",
            "Publication upload audit outcome is uncertain"
          )
      }
      return repositorySuccess(expected)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication upload delta unavailable"
      )
    }
  }

  private async readRoot(
    context: RepositoryContext,
    filter: Filter<UploadDocument>
  ): Promise<RepositoryResult<UploadRecord | null>> {
    try {
      const document = await this.uploads().findOne(filter, {
        projection: UPLOAD_DOCUMENT_READ_PROJECTION,
        session: context.session,
      })
      if (document === null) return repositorySuccess(null)
      const record = mapUploadDocumentToRecord(document)
      return repositorySuccess(record)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure("VALIDATION_FAILED", "Upload root is invalid")
        : repositoryFailure("UNAVAILABLE", "Upload root read unavailable")
    }
  }

  private async loadDecisions(
    context: RepositoryContext,
    uploadId: string
  ): Promise<RepositoryResult<readonly UploadDecision[]>> {
    try {
      const documents = await this.decisions()
        .find(
          { uploadId },
          { projection: UPLOAD_DECISION_PROJECTION, session: context.session }
        )
        .sort({ acceptedOrder: 1, _id: 1 })
        .toArray()
      return repositorySuccess(
        Object.freeze(documents.map(mapUploadDecisionDocumentToRecord))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload decision history is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Upload decision history unavailable"
          )
    }
  }

  private async loadReferenceTruth(
    context: RepositoryContext,
    upload: UploadRecord
  ): Promise<RepositoryResult<ReferenceTruth>> {
    try {
      const documents = await this.references()
        .find(
          { uploadId: upload.uploadId },
          { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
        )
        .sort({ _id: 1 })
        .toArray()
      const records = Object.freeze(
        documents.map(mapUploadReferenceDocumentToRecord)
      )
      if (
        records.some(
          (record) =>
            record.uploadId !== upload.uploadId ||
            record.ownerUserId !== upload.ownerUserId ||
            record.purpose !== upload.purpose
        )
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Upload reference truth is invalid"
        )
      }
      const active = Object.freeze(
        records.filter((record) => record.state === "ACTIVE")
      )
      const digest = digestReferenceSet(active)
      if (
        active.length !== upload.activeReferenceCount ||
        digest !== upload.activeReferenceSetDigest
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload reference aggregate is stale"
        )
      }
      return repositorySuccess(Object.freeze({ records, active, digest }))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload reference truth is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload reference truth unavailable")
    }
  }

  private async loadHoldTruth(
    context: RepositoryContext,
    upload: UploadRecord
  ): Promise<RepositoryResult<HoldTruth>> {
    try {
      const documents = await this.holds()
        .find(
          { uploadId: upload.uploadId },
          { projection: UPLOAD_HOLD_PROJECTION, session: context.session }
        )
        .sort({ _id: 1 })
        .toArray()
      const records = Object.freeze(
        documents.map(mapUploadHoldDocumentToRecord)
      )
      if (
        records.some(
          (record) =>
            record.uploadId !== upload.uploadId ||
            record.ownerUserId !== upload.ownerUserId
        )
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Upload hold truth is invalid"
        )
      }
      const active = Object.freeze(
        records.filter((record) => record.state === "ACTIVE")
      )
      const digest = digestHoldSet(active)
      if (
        active.length !== upload.activeHoldCount ||
        digest !== upload.activeHoldSetDigest
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload hold aggregate is stale"
        )
      }
      return repositorySuccess(Object.freeze({ records, active, digest }))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure("VALIDATION_FAILED", "Upload hold truth is invalid")
        : repositoryFailure("UNAVAILABLE", "Upload hold truth unavailable")
    }
  }

  private async resolveCurrentAuthority(
    context: RepositoryContext,
    upload: UploadRecord,
    boundary: UploadRuntimeBoundary,
    principalMode: "OWNER" | "DELEGATED" = "OWNER"
  ): Promise<RepositoryResult<UploadAuthoritySnapshot>> {
    const actor = safeContext(context)
    if (!actor) {
      return repositoryFailure("VALIDATION_FAILED", "Upload context is invalid")
    }
    if (principalMode === "OWNER" && actor !== upload.ownerUserId) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload owner authority is required"
      )
    }
    try {
      const runtime = await this.resolveRuntime({
        purpose: upload.purpose,
        parent: { parentType: upload.parentType, parentId: upload.parentId },
        boundOwnerUserId: upload.ownerUserId,
        boundParentVersion: upload.parentVersion,
        boundary,
        context,
      })
      if (
        !runtimeForRootIsExact(
          runtime,
          upload,
          principalMode === "OWNER" ? actor : upload.ownerUserId
        )
      ) {
        return repositoryFailure(
          "FEATURE_INACTIVE",
          "Upload runtime authority is unavailable"
        )
      }
      const snapshot = cloneRuntimeAuthority(runtime)
      return repositorySuccess(
        Object.freeze({
          runtime: snapshot,
          evidence: snapshot.evidenceRetentionPolicy,
        })
      )
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload runtime authority unavailable"
      )
    }
  }

  private async fenceCurrentAuthority(
    context: TransactionalRepositoryContext,
    authority: UploadAuthoritySnapshot,
    boundary: UploadRuntimeBoundary
  ): Promise<RepositoryResult<true>> {
    try {
      return (await this.fenceRuntime(authority.runtime, boundary, context)) ===
        true
        ? repositorySuccess(true)
        : repositoryFailure(
            "FEATURE_INACTIVE",
            "Upload authority commit fence is unavailable"
          )
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload authority commit fence unavailable"
      )
    }
  }

  private async appendAudit(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      kind: UploadAuditMutationKind
      before: UploadRecord | null
      after: UploadRecord
      commandDigest: string
      publicReasonCode: string
      occurredAt: Date
      actorType: "user" | "delegate" | "system" | "admin"
      evidence: UploadEvidenceRetentionPolicy
    }>
  ): Promise<RepositoryResult<{ eventId: string }>> {
    let document: UploadAuditEventDocument
    try {
      document = parseUploadAuditDocument(
        deriveUploadAuditDocument(
          {
            eventId: randomUUID(),
            kind: input.kind,
            before: input.before,
            after: input.after,
            commandDigest: input.commandDigest,
            publicReasonCode: input.publicReasonCode,
            occurredAt: input.occurredAt,
            actorType: input.actorType,
          },
          {
            requestId: context.requestId,
            correlationId: context.correlationId,
            actorUserId: context.actorUserId,
          },
          input.evidence
        )
      )
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload audit is invalid")
    }
    try {
      const inserted = await this.audits().insertOne(document, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(inserted)
        ? repositorySuccess({ eventId: document._id })
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Upload audit write is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Upload audit write unavailable")
    }
  }

  private async updateRootWithAudit(
    context: TransactionalRepositoryContext,
    before: UploadRecord,
    after: UploadRecord,
    filter: Filter<UploadDocument>,
    audit: Readonly<{
      kind: UploadAuditMutationKind
      commandDigest: string
      publicReasonCode: string
      actorType: "user" | "delegate" | "system" | "admin"
      evidence: UploadEvidenceRetentionPolicy
    }>
  ): Promise<RepositoryResult<UploadRecord>> {
    let document: UploadDocument
    try {
      document = mapUploadRecordToDocument(after)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload mutation is invalid"
      )
    }
    const { _id: ignored, ...replacement } = document
    void ignored
    try {
      const updated = await this.uploads().findOneAndUpdate(
        filter,
        { $set: replacement },
        {
          projection: { _id: 1, version: 1 },
          returnDocument: "after",
          session: context.session,
        }
      )
      if (!updated || updated.version !== after.version) {
        return repositoryFailure("VERSION_CONFLICT", "Upload root changed")
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Upload mutation unavailable")
    }
    const auditResult = await this.appendAudit(context, {
      ...audit,
      before,
      after,
      occurredAt: after.updatedAt,
    })
    return auditResult.ok ? repositorySuccess(after) : auditResult
  }

  async createUploadIntent(
    context: TransactionalRepositoryContext,
    command: CreateUploadIntentCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: 1 }>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "idempotencyKey",
        "purpose",
        "parentType",
        "parentId",
        "filename",
        "declaredMimeType",
        "declaredSizeBytes",
        ...(Object.prototype.hasOwnProperty.call(command, "declaredSha256")
          ? ["declaredSha256"]
          : []),
      ]) ||
      !validIdempotencyKey(command.idempotencyKey) ||
      !isDefinedUploadPurpose(command.purpose)
    ) {
      return repositoryFailure("VALIDATION_FAILED", "Upload intent is invalid")
    }
    const parsedInput = parseUploadIntentClientInput({
      purpose: command.purpose,
      parentType: command.parentType,
      parentId: command.parentId,
      filename: command.filename,
      declaredMimeType: command.declaredMimeType,
      declaredSizeBytes: command.declaredSizeBytes,
      declaredSha256: command.declaredSha256 ?? null,
    })
    if (!parsedInput.ok) {
      return repositoryFailure("VALIDATION_FAILED", "Upload intent is invalid")
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `intent:${actor}:${parsedInput.value.purpose}`,
      command.idempotencyKey
    )
    const commandDigest = digestUploadIntentCommand({
      ownerUserId: actor,
      purpose: parsedInput.value.purpose,
      parent: parsedInput.value.parent,
      metadata: parsedInput.value.metadata,
    })
    try {
      const replayDocument = await this.uploads().findOne(
        {
          ownerUserId: actor,
          purposeCode: parsedInput.value.purpose,
          intentIdempotencyKeyDigest: idempotencyKeyDigest,
        } as Filter<UploadDocument>,
        { projection: UPLOAD_DOCUMENT_PROJECTION, session: context.session }
      )
      if (replayDocument) {
        const replay = mapUploadDocumentToRecord(replayDocument)
        return replay.intentCommandDigest === commandDigest
          ? repositorySuccess({ uploadId: replay.uploadId, version: 1 })
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload intent idempotency conflict"
            )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure("VALIDATION_FAILED", "Upload replay is invalid")
        : repositoryFailure("UNAVAILABLE", "Upload replay unavailable")
    }

    let runtime: UploadRuntimeAuthority | null
    try {
      runtime = await this.resolveRuntime({
        purpose: parsedInput.value.purpose,
        parent: parsedInput.value.parent,
        boundary: "INTENT_CREATE",
        context,
      })
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload runtime authority unavailable"
      )
    }
    if (
      !runtimeForNewIntentIsExact(
        runtime,
        actor,
        parsedInput.value.purpose,
        parsedInput.value.parent
      )
    ) {
      return repositoryFailure(
        "FEATURE_INACTIVE",
        "Upload purpose authority is unavailable"
      )
    }
    runtime = cloneRuntimeAuthority(runtime)
    const metadata = validateDeclaredMetadataAgainstPolicy({
      purpose: parsedInput.value.purpose,
      metadata: parsedInput.value.metadata,
      policy: runtime.purposePolicy,
    })
    if (!metadata.ok) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload metadata is invalid"
      )
    }
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const expiresAtMs = now.getTime() + runtime.purposePolicy.intentTtlMs
    if (
      !Number.isSafeInteger(expiresAtMs) ||
      expiresAtMs <= now.getTime() ||
      !Number.isFinite(new Date(expiresAtMs).getTime())
    ) {
      return repositoryFailure(
        "FEATURE_INACTIVE",
        "Upload intake policy is invalid"
      )
    }
    const uploadId = randomUUID()
    const record: UploadRecord = immutableDates(
      Object.freeze({
        uploadId,
        ownerUserId: actor,
        purpose: parsedInput.value.purpose,
        parentType: runtime.parent.parentType,
        parentId: runtime.parent.parentId,
        parentVersion: runtime.parent.parentVersion,
        parentRelationship: runtime.parent.relationship,
        parentAuthorityDigest: runtime.parent.authorityDigest,
        maximumExposure: runtime.purposePolicy.maximumExposure,
        exposureClass: runtime.purposePolicy.exposureClass,
        purposePolicyVersion: runtime.purposePolicy.policyVersion,
        purposePolicyDigest: runtime.purposePolicy.policyDigest,
        governancePolicyVersion: runtime.purposePolicy.governancePolicyVersion,
        state: "INTENT_CREATED",
        version: 1,
        clientMetadata: Object.freeze({ ...metadata.value }),
        authoritativeMetadata: Object.freeze({
          detectedMimeType: null,
          actualSizeBytes: null,
          sha256: null,
        }),
        sourceManifest: null,
        targetSet: targetSetWithNoTargets(null),
        scanAttemptNumber: 0,
        currentScanAttempt: null,
        intentExpiresAt: new Date(expiresAtMs),
        expiredAt: null,
        nextAttemptAt: null,
        intentIdempotencyKeyDigest: idempotencyKeyDigest,
        intentCommandDigest: commandDigest,
        intentResultVersion: 1,
        requestId: context.requestId,
        correlationId: context.correlationId,
        publicReasonCode: null,
        governanceEpoch: 0,
        acceptedOrderWatermark: 0,
        effectiveDecisionCount: 0,
        effectiveDecisionSetDigest: EMPTY_UPLOAD_DECISION_SET_DIGEST,
        governanceSeal: null,
        governanceSealStatus: "NONE",
        referenceEpoch: 0,
        activeReferenceCount: 0,
        activeReferenceSetDigest: EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
        holdEpoch: 0,
        activeHoldCount: 0,
        activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
        deliveryFence: 0,
        deletionReceiptId: null,
        deletionReceiptDigest: null,
        createdAt: now,
        updatedAt: now,
        retention: createInitialUploadRetention(runtime.retentionPolicy),
        firstQuarantinedAt: null,
        firstRejectedAt: null,
        lastReferenceDetachedAt: null,
        firstFinalizedUnreferencedAt: null,
        malwareScheduleOriginAt: null,
        byteDeletionEligibleAt: null,
      })
    )
    let document: UploadDocument
    try {
      document = mapUploadRecordToDocument(record)
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload root is invalid")
    }
    let finalRuntime: UploadRuntimeAuthority | null
    try {
      finalRuntime = await this.resolveRuntime({
        purpose: parsedInput.value.purpose,
        parent: parsedInput.value.parent,
        boundary: "INTENT_CREATE",
        context,
      })
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload runtime authority unavailable"
      )
    }
    if (
      !runtimeForNewIntentIsExact(
        finalRuntime,
        actor,
        parsedInput.value.purpose,
        parsedInput.value.parent
      ) ||
      !runtimeAuthorityMatches(runtime, finalRuntime)
    ) {
      return repositoryFailure(
        "FEATURE_INACTIVE",
        "Upload purpose authority is unavailable"
      )
    }
    finalRuntime = cloneRuntimeAuthority(finalRuntime)
    try {
      if (
        (await this.fenceRuntime(finalRuntime, "INTENT_CREATE", context)) !==
        true
      ) {
        return repositoryFailure(
          "FEATURE_INACTIVE",
          "Upload authority commit fence is unavailable"
        )
      }
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload authority commit fence unavailable"
      )
    }
    try {
      const inserted = await this.uploads().insertOne(document, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Upload intent write is uncertain"
        )
      }
      const audit = await this.appendAudit(context, {
        kind: "INTENT_CREATE",
        before: null,
        after: record,
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        occurredAt: now,
        actorType: "user",
        evidence: cloneEvidencePolicy(finalRuntime.evidenceRetentionPolicy),
      })
      return audit.ok ? repositorySuccess({ uploadId, version: 1 }) : audit
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (!isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "UNAVAILABLE",
          "Upload intent write unavailable"
        )
      }
      return repositoryFailure("UNAVAILABLE", REPLAY_RACE_FAILURE_MESSAGE)
    }
  }

  async getOwnerUpload(
    context: RepositoryContext,
    uploadId: string
  ): Promise<RepositoryResult<UploadOwnerStatusDto | null>> {
    const actor = safeContext(context)
    let parsedUploadId: string
    try {
      parsedUploadId = parseLowercaseUuid(uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload identity is invalid"
      )
    }
    if (!actor)
      return repositoryFailure("VALIDATION_FAILED", "Upload context is invalid")
    try {
      const document = await this.uploads().findOne(
        { _id: parsedUploadId, ownerUserId: actor } as Filter<UploadDocument>,
        { projection: UPLOAD_OWNER_PROJECTION, session: context.session }
      )
      return repositorySuccess(
        document === null ? null : ownerDto(mapUploadOwnerProjection(document))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload owner status is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload owner status unavailable")
    }
  }

  async readOwnerUploadRoot(
    context: RepositoryContext,
    uploadId: string
  ): Promise<RepositoryResult<UploadRecord | null>> {
    const actor = safeContext(context)
    let parsedUploadId: string
    try {
      parsedUploadId = parseLowercaseUuid(uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload identity is invalid"
      )
    }
    if (!actor)
      return repositoryFailure("VALIDATION_FAILED", "Upload context is invalid")
    return this.readRoot(context, {
      _id: parsedUploadId,
      ownerUserId: actor,
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
  }

  async readOwnerUploadDecisions(
    context: RepositoryContext,
    uploadId: string
  ): Promise<RepositoryResult<readonly UploadDecision[]>> {
    const actor = safeContext(context)
    let parsedUploadId: string
    try {
      parsedUploadId = parseLowercaseUuid(uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload identity is invalid"
      )
    }
    if (!actor) {
      return repositoryFailure("VALIDATION_FAILED", "Upload context is invalid")
    }
    const root = await this.readRoot(context, {
      _id: parsedUploadId,
      ownerUserId: actor,
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!root.ok) return root
    if (!root.value) {
      return repositoryFailure("NOT_FOUND", "Upload not found")
    }
    return this.loadDecisions(context, parsedUploadId)
  }

  async readMessageAttachmentRootForParticipant(
    context: RepositoryContext,
    uploadId: string,
    conversationId: string
  ): Promise<RepositoryResult<UploadRecord | null>> {
    let parsedUploadId: string
    let parsedConversationId: string
    try {
      parsedUploadId = parseLowercaseUuid(uploadId, "Upload id")
      parsedConversationId = parseLowercaseUuid(
        conversationId,
        "Conversation id"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload identity is invalid"
      )
    }
    return this.readRoot(context, {
      _id: parsedUploadId,
      purposeCode: "message_attachment",
      parentType: "conversation_message",
      parentId: parsedConversationId,
      state: "FINALIZED",
      governanceSealStatus: "CURRENT",
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
  }

  async readMessageAttachmentDecisionsForParticipant(
    context: RepositoryContext,
    uploadId: string,
    conversationId: string
  ): Promise<RepositoryResult<readonly UploadDecision[]>> {
    const root = await this.readMessageAttachmentRootForParticipant(
      context,
      uploadId,
      conversationId
    )
    if (!root.ok) return root
    if (!root.value) {
      return repositoryFailure("NOT_FOUND", "Upload not found")
    }
    return this.loadDecisions(context, uploadId)
  }

  async readActiveMessageAttachmentBindingForParticipant(
    context: RepositoryContext,
    input: Readonly<{
      uploadId: string
      conversationId: string
      messageId: string
      attachmentId: string
    }>
  ): Promise<RepositoryResult<UploadReferenceRecord | null>> {
    if (!safeContext(context)) {
      return repositoryFailure("VALIDATION_FAILED", "Upload context is invalid")
    }
    let uploadId: string
    let conversationId: string
    let messageId: string
    let attachmentId: string
    try {
      uploadId = parseLowercaseUuid(input.uploadId, "Upload id")
      conversationId = parseLowercaseUuid(
        input.conversationId,
        "Conversation id"
      )
      messageId = parseLowercaseUuid(input.messageId, "Message id")
      attachmentId = parseLowercaseUuid(input.attachmentId, "Attachment id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Attachment identity is invalid"
      )
    }
    try {
      const document = await this.references().findOne(
        {
          _id: attachmentId,
          uploadId,
          purposeCode: "message_attachment",
          referenceType: "MESSAGE_BINDING",
          resourceType: "conversation_message",
          resourceId: conversationId,
          resourceVersion: 1,
          subjectType: "conversation_message",
          subjectId: messageId,
          subjectVersion: 1,
          state: "ACTIVE",
        } as Filter<UploadReferenceDocument>,
        { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
      )
      return repositorySuccess(
        document
          ? (mapUploadReferenceDocumentToRecord(
              document
            ) as UploadReferenceRecord)
          : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Attachment binding is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Attachment binding read unavailable"
          )
    }
  }

  async readOwnerReference(
    context: RepositoryContext,
    referenceId: string
  ): Promise<
    RepositoryResult<Readonly<{
      reference: UploadReferenceRecord
      uploadVersion: number
      uploadId: string
    }> | null>
  > {
    const actor = safeContext(context)
    let parsedReferenceId: string
    try {
      parsedReferenceId = parseLowercaseUuid(referenceId, "Upload reference id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference identity is invalid"
      )
    }
    if (!actor)
      return repositoryFailure("VALIDATION_FAILED", "Upload context is invalid")
    try {
      const document = await this.references().findOne(
        {
          _id: parsedReferenceId,
          ownerUserId: actor,
          state: "ACTIVE",
        } as Filter<UploadReferenceDocument>,
        { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
      )
      if (!document) return repositorySuccess(null)
      const reference = mapUploadReferenceDocumentToRecord(document)
      const uploadResult = await this.readRoot(context, {
        _id: reference.uploadId,
        ownerUserId: actor,
      } as Filter<UploadDocument>)
      if (!uploadResult.ok) return uploadResult
      if (!uploadResult.value) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload reference root missing"
        )
      }
      return repositorySuccess(
        Object.freeze({
          reference,
          uploadVersion: uploadResult.value.version,
          uploadId: reference.uploadId,
        })
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload reference read is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload reference read unavailable")
    }
  }

  /**
   * Bounded v4 subject lookup. The opaque media reference is deliberately not
   * part of the Mongo predicate: the complete at-most-ten publication set is
   * parsed first, then compared in memory. Success is not PUBLICATION_READY or
   * complete/zero-set proof: callers must already hold exact active-publication
   * readiness authority and must compare the returned row with its frozen media
   * entry. Complete-set equality is a separate boundary.
   */
  async readActiveServicePublicationPublicBinding(
    context: RepositoryContext,
    input: ReadServicePublicationPublicBindingInput
  ): Promise<RepositoryResult<UploadPublicBindingReferenceV4 | null>> {
    if (
      !safeContext(context) ||
      !exactObject(input, [
        "publicationId",
        "publicationRevision",
        "publicMediaRef",
        "expectedServiceId",
        "expectedOwnerUserId",
      ]) ||
      !positiveVersion(input.publicationRevision) ||
      !isOpaqueUploadPublicMediaRef(input.publicMediaRef)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service publication media identity is invalid"
      )
    }
    let publicationId: string
    let expectedServiceId: string
    let expectedOwnerUserId: InternalUserId
    try {
      publicationId = parseLowercaseUuid(
        input.publicationId,
        "Service publication id"
      )
      expectedServiceId = parseLowercaseUuid(
        input.expectedServiceId,
        "Service publication Service id"
      )
      expectedOwnerUserId = parseLowercaseUuid(
        parseInternalUserId(input.expectedOwnerUserId),
        "Service publication owner user id"
      ) as InternalUserId
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service publication media identity is invalid"
      )
    }
    try {
      const documents = await this.references()
        .find(
          {
            state: "ACTIVE",
            referenceType: "PUBLIC_BINDING",
            subjectType: "service_publication",
            subjectId: publicationId,
          } as Filter<UploadReferenceDocument>,
          { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
        )
        .sort({ _id: 1 })
        .limit(UPLOAD_PUBLIC_BINDING_MAX_SUBJECT_REFERENCES + 1)
        .toArray()
      if (documents.length > UPLOAD_PUBLIC_BINDING_MAX_SUBJECT_REFERENCES) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service publication public binding set is invalid"
        )
      }
      const records = documents.map(mapUploadReferenceDocumentToRecord)
      if (
        records.some(
          (record) =>
            !isUploadReferenceV4PublicBinding(record) ||
            record.state !== "ACTIVE" ||
            record.subjectId !== publicationId ||
            record.subjectVersion !== input.publicationRevision ||
            record.resourceId !== expectedServiceId ||
            record.ownerUserId !== expectedOwnerUserId
        )
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service publication public binding set is invalid"
        )
      }
      const bindings = records as UploadPublicBindingReferenceV4[]
      if (
        new Set(bindings.map((record) => record.publicMediaRef)).size !==
          bindings.length ||
        new Set(bindings.map((record) => record.displayOrder)).size !==
          bindings.length ||
        new Set(bindings.map((record) => record.uploadId)).size !==
          bindings.length ||
        bindings
          .map((record) => record.displayOrder)
          .sort((left, right) => left - right)
          .some((displayOrder, index) => displayOrder !== index)
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service publication public binding set is invalid"
        )
      }
      return repositorySuccess(
        bindings.find(
          (record) => record.publicMediaRef === input.publicMediaRef
        ) ?? null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Service publication public binding set is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Service publication public binding set is unavailable"
          )
    }
  }

  /**
   * Read-only public-delivery evidence boundary. All upload, decision,
   * reference, and hold documents are parsed through their canonical
   * repository projections, and root aggregates are re-established before
   * returning internal evidence to the delivery authority.
   */
  async readPublicServiceMediaDeliveryEvidence(
    context: RepositoryContext,
    input: ReadPublicServiceMediaDeliveryEvidenceInput
  ): Promise<RepositoryResult<PublicServiceMediaDeliveryEvidence | null>> {
    if (
      !safeContext(context) ||
      !exactObject(input, [
        "uploadId",
        "referenceId",
        "expectedOwnerUserId",
        "expectedServiceId",
        "expectedPublicationId",
        "expectedPublicationRevision",
        "expectedPublicMediaRef",
      ]) ||
      !positiveVersion(input.expectedPublicationRevision) ||
      !isOpaqueUploadPublicMediaRef(input.expectedPublicMediaRef)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Public Service media delivery evidence identity is invalid"
      )
    }

    let uploadId: string
    let referenceId: string
    let expectedOwnerUserId: InternalUserId
    let expectedServiceId: string
    let expectedPublicationId: string
    try {
      uploadId = parseLowercaseUuid(input.uploadId, "Upload id")
      referenceId = parseLowercaseUuid(input.referenceId, "Upload reference id")
      expectedOwnerUserId = parseLowercaseUuid(
        parseInternalUserId(input.expectedOwnerUserId),
        "Public Service media owner user id"
      ) as InternalUserId
      expectedServiceId = parseLowercaseUuid(
        input.expectedServiceId,
        "Public Service media Service id"
      )
      expectedPublicationId = parseLowercaseUuid(
        input.expectedPublicationId,
        "Public Service media publication id"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Public Service media delivery evidence identity is invalid"
      )
    }

    const root = await this.readRoot(context, {
      _id: uploadId,
      ownerUserId: expectedOwnerUserId,
      purposeCode: "service_media",
      parentType: "service_gig",
      parentId: expectedServiceId,
    } as Filter<UploadDocument>)
    if (!root.ok) return root
    if (!root.value) return repositorySuccess(null)

    const references = await this.loadReferenceTruth(context, root.value)
    if (!references.ok) return references
    const binding = references.value.active.find(
      (candidate): candidate is UploadPublicBindingReferenceV4 =>
        isUploadReferenceV4PublicBinding(candidate) &&
        candidate.referenceId === referenceId &&
        candidate.uploadId === uploadId &&
        candidate.ownerUserId === expectedOwnerUserId &&
        candidate.resourceId === expectedServiceId &&
        candidate.subjectId === expectedPublicationId &&
        candidate.subjectVersion === input.expectedPublicationRevision &&
        candidate.publicMediaRef === input.expectedPublicMediaRef
    )
    if (!binding) return repositorySuccess(null)

    const decisions = await this.loadDecisions(context, uploadId)
    if (!decisions.ok) return decisions
    const holds = await this.loadHoldTruth(context, root.value)
    if (!holds.ok) return holds

    return repositorySuccess(
      Object.freeze({
        upload: root.value,
        binding,
        decisions: decisions.value,
        activeHolds: holds.value.active,
      })
    )
  }

  async readActiveServiceMediaBindingState(
    context: RepositoryContext,
    input: Readonly<{
      serviceId: string
      parentVersion: number
    }>
  ): Promise<
    RepositoryResult<
      readonly Readonly<{
        reference: UploadReferenceRecord
        upload: UploadRecord
      }>[]
    >
  > {
    const actor = safeContext(context)
    let serviceId: string
    try {
      serviceId = parseLowercaseUuid(input.serviceId, "Service id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service identity is invalid"
      )
    }
    if (!actor || !positiveVersion(input.parentVersion)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service binding is invalid"
      )
    }
    try {
      const documents = await this.references()
        .find(
          {
            ownerUserId: actor,
            purposeCode: "service_media",
            referenceType: "PARENT_BINDING",
            resourceType: "service_gig",
            resourceId: serviceId,
            state: "ACTIVE",
          } as Filter<UploadReferenceDocument>,
          { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
        )
        .sort({ displayOrder: 1, _id: 1 })
        .toArray()
      const result: Array<
        Readonly<{ reference: UploadReferenceRecord; upload: UploadRecord }>
      > = []
      for (const document of documents) {
        const reference = mapUploadReferenceDocumentToRecord(document)
        if (
          reference.subjectType !== "service_gig" ||
          reference.subjectId !== serviceId ||
          reference.subjectVersion !== input.parentVersion ||
          reference.resourceVersion !== input.parentVersion ||
          reference.displayOrder === null ||
          reference.governanceEpoch === null
        ) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Service media reference authority is invalid"
          )
        }
        const uploadResult = await this.readRoot(context, {
          _id: reference.uploadId,
          ownerUserId: actor,
          purposeCode: "service_media",
          parentType: "service_gig",
          parentId: serviceId,
          parentVersion: input.parentVersion,
          deletionState: "active",
          deletedAt: null,
        } as Filter<UploadDocument>)
        if (!uploadResult.ok) return uploadResult
        if (!uploadResult.value) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Service media reference root is unavailable"
          )
        }
        result.push(Object.freeze({ reference, upload: uploadResult.value }))
      }
      return repositorySuccess(Object.freeze(result))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Service media binding state is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Service media binding state is unavailable"
          )
    }
  }

  async listOwnerUploads(
    context: RepositoryContext,
    query: Readonly<{
      purpose?: UploadPurpose
      states?: readonly UploadState[]
    }> = {}
  ): Promise<RepositoryResult<readonly UploadOwnerStatusDto[]>> {
    const actor = safeContext(context)
    if (
      !actor ||
      (query.purpose !== undefined && !isDefinedUploadPurpose(query.purpose)) ||
      (query.states !== undefined &&
        (query.states.length === 0 ||
          query.states.some(
            (state) =>
              ![
                "INTENT_CREATED",
                "OBJECT_RECEIVED",
                "QUARANTINED",
                "SCAN_PENDING",
                "SCANNING",
                "SCAN_ERROR",
                "SCAN_CLEAN",
                "MODERATION_PENDING",
                "APPROVED",
                "FINALIZED",
                "REJECTED",
                "DELETION_PENDING",
                "DELETED",
                "EXPIRED",
              ].includes(state)
          )))
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload owner query is invalid"
      )
    }
    try {
      const documents = await this.uploads()
        .find(
          {
            ownerUserId: actor,
            ...(query.purpose ? { purposeCode: query.purpose } : {}),
            ...(query.states ? { state: { $in: query.states } } : {}),
          } as Filter<UploadDocument>,
          { projection: UPLOAD_OWNER_PROJECTION, session: context.session }
        )
        .sort({ createdAt: -1, _id: -1 })
        .toArray()
      return repositorySuccess(
        Object.freeze(documents.map(mapUploadOwnerProjection).map(ownerDto))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload owner status is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload owner status unavailable")
    }
  }

  async getOwnerUploadDecisionHistory(
    context: RepositoryContext,
    uploadId: string
  ): Promise<RepositoryResult<readonly UploadOwnerDecisionDto[]>> {
    const owner = await this.getOwnerUpload(context, uploadId)
    if (!owner.ok) return owner
    if (!owner.value) return repositorySuccess(Object.freeze([]))
    try {
      const documents = await this.decisions()
        .find(
          { uploadId },
          {
            projection: UPLOAD_DECISION_OWNER_PROJECTION,
            session: context.session,
          }
        )
        .sort({ createdAt: 1, _id: 1 })
        .toArray()
      return repositorySuccess(
        Object.freeze(
          documents
            .map(mapUploadDecisionDocumentToOwnerProjection)
            .map((decision): UploadOwnerDecisionDto =>
              Object.freeze({
                decisionType: decision.decisionType,
                result: decision.result,
                safeReasonCode: mapUploadOwnerSafeReason(
                  decision.publicReasonCode
                ),
                createdAt: decision.createdAt.toISOString(),
              })
            )
        )
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload owner history is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload owner history unavailable")
    }
  }

  async bindUploadSourceObject(
    context: TransactionalRepositoryContext,
    command: BindUploadSourceCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    assertTransactionalRepositoryContext(context)
    if (
      !safeContext(context) ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "bindingOperationId",
      ]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload source command is invalid"
      )
    }
    let uploadId: string
    let bindingOperationId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      bindingOperationId = parseLowercaseUuid(
        command.bindingOperationId,
        "Upload binding operation"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload source command is invalid"
      )
    }
    const initialNow = safeNow()
    if (!initialNow)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      schemaVersion: 6,
      ownerUserId: context.actorUserId,
      state: "INTENT_CREATED",
      version: command.expectedUploadVersion,
      sourceManifest: null,
      deletionState: "active",
      deletedAt: null,
      intentExpiresAt: { $gt: initialNow },
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload intent is unavailable"
      )
    }
    const current = currentResult.value
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "SOURCE_BIND"
    )
    if (!authority.ok) return authority
    let verified
    try {
      verified = await this.resolveVerifiedSource(
        current,
        bindingOperationId,
        context
      )
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload source verification unavailable"
      )
    }
    const sourceManifest = verified
      ? Object.freeze({ ...verified.manifest })
      : null
    if (
      !verified ||
      verified.bindingOperationId !== bindingOperationId ||
      !validateUploadObjectManifest(sourceManifest) ||
      sourceManifest.actualSizeBytes >
        authority.value.runtime.purposePolicy.maxSizeBytes ||
      !authority.value.runtime.purposePolicy.allowedDeclaredMimeTypes.includes(
        sourceManifest.detectedMimeType
      )
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload source verification failed"
      )
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "SOURCE_BIND"
    )
    if (!finalAuthority.ok) return finalAuthority
    if (
      sourceManifest.actualSizeBytes >
        finalAuthority.value.runtime.purposePolicy.maxSizeBytes ||
      !finalAuthority.value.runtime.purposePolicy.allowedDeclaredMimeTypes.includes(
        sourceManifest.detectedMimeType
      )
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload source verification failed"
      )
    }
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "SOURCE_BIND"
    )
    if (!authorityFence.ok) return authorityFence
    const commandDigest = digestUploadSourceBindCommand({
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      bindingOperationId,
      sourceManifestDigest: sourceManifest.manifestDigest,
    })
    const finalNow = safeNow()
    if (!finalNow)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    if (finalNow.getTime() >= current.intentExpiresAt.getTime()) {
      return repositoryFailure("STATE_CONFLICT", "Upload intent expired")
    }
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        state: "OBJECT_RECEIVED",
        version: current.version + 1,
        sourceManifest,
        targetSet: targetSetWithNoTargets(sourceManifest.manifestDigest),
        authoritativeMetadata: Object.freeze({
          detectedMimeType: sourceManifest.detectedMimeType,
          actualSizeBytes: sourceManifest.actualSizeBytes,
          sha256: sourceManifest.checksumDigest,
        }),
        publicReasonCode: "UPLOAD_PENDING",
        updatedAt: finalNow,
      })
    )
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        state: "INTENT_CREATED",
        version: current.version,
        sourceManifest: null,
        parentVersion: current.parentVersion,
        parentAuthorityDigest: current.parentAuthorityDigest,
        purposePolicyDigest: current.purposePolicyDigest,
        retentionPolicyDigest: current.retention.retentionPolicyDigest,
        deletionState: "active",
        deletedAt: null,
        intentExpiresAt: { $gt: finalNow },
      } as Filter<UploadDocument>,
      {
        kind: "SOURCE_BIND",
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        actorType: "system",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({ uploadId, version: committed.value.version })
      : committed
  }

  private async simpleLifecycleMutation(
    context: TransactionalRepositoryContext,
    command: VersionedUploadCommand,
    input: Readonly<{
      from: readonly UploadState[]
      to: UploadState
      kind: UploadAuditMutationKind
      publicReasonCode: string
      boundary: UploadRuntimeBoundary
      legacyGovernanceOnly?: boolean
    }>
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    assertTransactionalRepositoryContext(context)
    if (
      !safeContext(context) ||
      !exactObject(command, ["uploadId", "expectedUploadVersion"]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure("VALIDATION_FAILED", "Upload command is invalid")
    }
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload command is invalid")
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      schemaVersion: 6,
      ownerUserId: context.actorUserId,
      state: { $in: input.from },
      version: command.expectedUploadVersion,
      deletionState: "active",
      deletedAt: null,
      ...(input.legacyGovernanceOnly ? { schemaVersion: 6 } : {}),
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure("VERSION_CONFLICT", "Upload root changed")
    }
    const current = currentResult.value
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      input.boundary
    )
    if (!authority.ok) return authority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      authority.value,
      input.boundary
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const commandDigest = digestUploadLifecycleCommand({
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      from: current.state,
      to: input.to,
    })
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        ...(input.to === "QUARANTINED"
          ? applyUploadRetentionEvent(current, "QUARANTINED", now)
          : input.to === "SCAN_PENDING"
            ? applyUploadRetentionEvent(current, "SOURCE_MALWARE_ELIGIBLE", now)
            : {}),
        state: input.to,
        version: current.version + 1,
        publicReasonCode: input.publicReasonCode,
        updatedAt: now,
      })
    )
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        schemaVersion: 6,
        ownerUserId: current.ownerUserId,
        state: current.state,
        version: current.version,
        deletionState: "active",
        deletedAt: null,
        parentVersion: current.parentVersion,
        parentAuthorityDigest: current.parentAuthorityDigest,
        purposePolicyDigest: current.purposePolicyDigest,
        retentionPolicyDigest: current.retention.retentionPolicyDigest,
        ...(input.legacyGovernanceOnly ? { schemaVersion: 6 } : {}),
      } as Filter<UploadDocument>,
      {
        kind: input.kind,
        commandDigest,
        publicReasonCode: input.publicReasonCode,
        actorType: "system",
        evidence: authority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({ uploadId, version: committed.value.version })
      : committed
  }

  async quarantineUpload(
    context: TransactionalRepositoryContext,
    command: VersionedUploadCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    return this.simpleLifecycleMutation(context, command, {
      from: ["OBJECT_RECEIVED"],
      to: "QUARANTINED",
      kind: "QUARANTINE",
      publicReasonCode: "UPLOAD_PENDING",
      boundary: "SOURCE_BIND",
    })
  }

  async queueUploadScan(
    context: TransactionalRepositoryContext,
    command: VersionedUploadCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    return this.simpleLifecycleMutation(context, command, {
      from: ["QUARANTINED", "SCAN_ERROR"],
      to: "SCAN_PENDING",
      kind: "SCAN_QUEUE",
      publicReasonCode: "UPLOAD_PENDING",
      boundary: "APPROVAL",
      legacyGovernanceOnly: true,
    })
  }

  async startUploadScan(
    context: TransactionalRepositoryContext,
    command: VersionedUploadCommand
  ): Promise<
    RepositoryResult<{
      uploadId: string
      version: number
      attemptId: string
      leaseId: string
    }>
  > {
    assertTransactionalRepositoryContext(context)
    if (
      !safeContext(context) ||
      !exactObject(command, ["uploadId", "expectedUploadVersion"]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload scan command is invalid"
      )
    }
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload scan command is invalid"
      )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      schemaVersion: 6,
      ownerUserId: context.actorUserId,
      state: "SCAN_PENDING",
      version: command.expectedUploadVersion,
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value || !currentResult.value.sourceManifest) {
      return repositoryFailure("VERSION_CONFLICT", "Upload scan root changed")
    }
    const current = currentResult.value
    const sourceManifest = current.sourceManifest!
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "APPROVAL"
    )
    if (!authority.ok) return authority
    let directive
    try {
      directive = await resolveUploadScanDirective(current, context)
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload scan authority unavailable"
      )
    }
    if (
      !directive ||
      !SAFE_TOKEN_PATTERN.test(directive.scanPolicyId) ||
      !SAFE_TOKEN_PATTERN.test(directive.scanPolicyVersion) ||
      !SAFE_TOKEN_PATTERN.test(directive.providerCode) ||
      !positiveVersion(directive.maximumLeaseMs) ||
      directive.maximumLeaseMs > MAX_SCAN_LEASE_MS
    ) {
      return repositoryFailure(
        "FEATURE_INACTIVE",
        "Upload scan authority unavailable"
      )
    }
    directive = Object.freeze({ ...directive })
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "APPROVAL"
    )
    if (!finalAuthority.ok) return finalAuthority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "APPROVAL"
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const leaseExpiresAtMs = now.getTime() + directive.maximumLeaseMs
    if (!Number.isSafeInteger(leaseExpiresAtMs)) {
      return repositoryFailure(
        "FEATURE_INACTIVE",
        "Upload scan lease is invalid"
      )
    }
    const attemptId = randomUUID()
    const leaseId = randomUUID()
    const attempt: UploadScanAttempt = Object.freeze({
      attemptId,
      leaseId,
      uploadId,
      attemptNumber: current.scanAttemptNumber + 1,
      status: "ACTIVE",
      sourceManifestDigest: sourceManifest.manifestDigest,
      scanPolicyId: directive.scanPolicyId,
      scanPolicyVersion: directive.scanPolicyVersion,
      providerCode: directive.providerCode,
      rootVersionAtStart: current.version + 1,
      governanceEpochAtStart: current.governanceEpoch,
      startedAt: new Date(now.getTime()),
      leaseExpiresAt: new Date(leaseExpiresAtMs),
      maximumLeaseMs: directive.maximumLeaseMs,
      acceptedDecisionId: null,
    })
    const commandDigest = digestUploadScanCommand({
      operation: "START",
      uploadId,
      expectedUploadVersion: current.version,
      sourceManifestDigest: sourceManifest.manifestDigest,
      scanPolicyId: directive.scanPolicyId,
      scanPolicyVersion: directive.scanPolicyVersion,
      providerCode: directive.providerCode,
      maximumLeaseMs: directive.maximumLeaseMs,
    })
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        state: "SCANNING",
        version: current.version + 1,
        scanAttemptNumber: attempt.attemptNumber,
        currentScanAttempt: attempt,
        nextAttemptAt: null,
        publicReasonCode: "UPLOAD_PENDING",
        updatedAt: now,
      })
    )
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        schemaVersion: 6,
        ownerUserId: current.ownerUserId,
        state: "SCAN_PENDING",
        version: current.version,
        scanAttemptNumber: current.scanAttemptNumber,
        governanceEpoch: current.governanceEpoch,
        "sourceManifest.manifestDigest": sourceManifest.manifestDigest,
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "SCAN_START",
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        actorType: "system",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({
          uploadId,
          version: committed.value.version,
          attemptId,
          leaseId,
        })
      : committed
  }

  async reclaimExpiredUploadScan(
    context: TransactionalRepositoryContext,
    command: ReclaimExpiredUploadScanCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "attemptId",
        "leaseId",
      ]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload scan reclaim command is invalid"
      )
    }
    let uploadId: string
    let attemptId: string
    let leaseId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      attemptId = parseLowercaseUuid(command.attemptId, "Upload scan attempt")
      leaseId = parseLowercaseUuid(command.leaseId, "Upload scan lease")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload scan reclaim command is invalid"
      )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      schemaVersion: 6,
      ownerUserId: actor,
      state: "SCANNING",
      version: command.expectedUploadVersion,
      "currentScanAttempt.attemptId": attemptId,
      "currentScanAttempt.leaseId": leaseId,
      "currentScanAttempt.status": "ACTIVE",
      "currentScanAttempt.acceptedDecisionId": null,
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    const current = currentResult.value
    const attempt = current?.currentScanAttempt
    if (!current || !current.sourceManifest || !attempt) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload scan reclaim root changed"
      )
    }
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "APPROVAL"
    )
    if (!authority.ok) return authority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      authority.value,
      "APPROVAL"
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now) {
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    }
    if (attempt.leaseExpiresAt.getTime() > now.getTime()) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload scan lease is still active"
      )
    }
    const commandDigest = digestUploadScanCommand({
      operation: "EXPIRE_LEASE",
      actorUserId: actor,
      uploadId,
      expectedUploadVersion: current.version,
      attemptId: attempt.attemptId,
      leaseId: attempt.leaseId,
      attemptNumber: attempt.attemptNumber,
      leaseExpiresAt: attempt.leaseExpiresAt.toISOString(),
      startedAt: attempt.startedAt.toISOString(),
      maximumLeaseMs: attempt.maximumLeaseMs,
      scanPolicyId: attempt.scanPolicyId,
      scanPolicyVersion: attempt.scanPolicyVersion,
      providerCode: attempt.providerCode,
      rootVersionAtStart: attempt.rootVersionAtStart,
      governanceEpochAtStart: attempt.governanceEpochAtStart,
      sourceManifestDigest: current.sourceManifest.manifestDigest,
      scanAttemptNumber: current.scanAttemptNumber,
      governanceEpoch: current.governanceEpoch,
      parentVersion: current.parentVersion,
      parentAuthorityDigest: current.parentAuthorityDigest,
      purposePolicyDigest: current.purposePolicyDigest,
      retentionPolicyDigest: current.retention.retentionPolicyDigest,
    })
    const expiredAttempt: UploadScanAttempt = Object.freeze({
      ...attempt,
      status: "ERROR",
      startedAt: new Date(attempt.startedAt.getTime()),
      leaseExpiresAt: new Date(attempt.leaseExpiresAt.getTime()),
    })
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        state: "SCAN_ERROR",
        version: current.version + 1,
        currentScanAttempt: expiredAttempt,
        nextAttemptAt: null,
        publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
        updatedAt: now,
      })
    )
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        state: "SCANNING",
        version: current.version,
        scanAttemptNumber: current.scanAttemptNumber,
        "currentScanAttempt.attemptId": attempt.attemptId,
        "currentScanAttempt.leaseId": attempt.leaseId,
        "currentScanAttempt.uploadId": attempt.uploadId,
        "currentScanAttempt.attemptNumber": attempt.attemptNumber,
        "currentScanAttempt.status": "ACTIVE",
        "currentScanAttempt.sourceManifestDigest": attempt.sourceManifestDigest,
        "currentScanAttempt.scanPolicyId": attempt.scanPolicyId,
        "currentScanAttempt.scanPolicyVersion": attempt.scanPolicyVersion,
        "currentScanAttempt.providerCode": attempt.providerCode,
        "currentScanAttempt.startedAt": attempt.startedAt,
        "currentScanAttempt.leaseExpiresAt": {
          $eq: attempt.leaseExpiresAt,
          $lte: now,
        },
        "currentScanAttempt.maximumLeaseMs": attempt.maximumLeaseMs,
        "currentScanAttempt.rootVersionAtStart": attempt.rootVersionAtStart,
        "currentScanAttempt.governanceEpochAtStart":
          attempt.governanceEpochAtStart,
        "currentScanAttempt.acceptedDecisionId": null,
        "sourceManifest.manifestDigest": current.sourceManifest.manifestDigest,
        governanceEpoch: current.governanceEpoch,
        parentVersion: current.parentVersion,
        parentAuthorityDigest: current.parentAuthorityDigest,
        purposePolicyDigest: current.purposePolicyDigest,
        retentionPolicyDigest: current.retention.retentionPolicyDigest,
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "SCAN_LEASE_RECLAIM",
        commandDigest,
        publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
        actorType: "system",
        evidence: authority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({ uploadId, version: committed.value.version })
      : committed
  }

  async acceptUploadDecision(
    context: TransactionalRepositoryContext,
    candidate: UploadDecisionCandidate
  ): Promise<
    RepositoryResult<{
      decisionId: string
      acceptedOrder: number
      governanceEpoch: number
      uploadVersion: number
    }>
  > {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    const candidateKeys = [
      "uploadId",
      "expectedUploadVersion",
      "decisionType",
      "result",
      "reasonCode",
      "idempotencyKey",
      ...(Object.prototype.hasOwnProperty.call(candidate, "providerEventDigest")
        ? ["providerEventDigest"]
        : []),
      ...(Object.prototype.hasOwnProperty.call(candidate, "attemptId")
        ? ["attemptId"]
        : []),
      ...(Object.prototype.hasOwnProperty.call(candidate, "leaseId")
        ? ["leaseId"]
        : []),
    ]
    if (
      !actor ||
      !exactObject(candidate, candidateKeys) ||
      !positiveVersion(candidate.expectedUploadVersion) ||
      !UPLOAD_DECISION_TYPES.includes(candidate.decisionType) ||
      !UPLOAD_DECISION_RESULTS.includes(candidate.result) ||
      !SAFE_TOKEN_PATTERN.test(candidate.reasonCode) ||
      !validIdempotencyKey(candidate.idempotencyKey) ||
      (candidate.providerEventDigest !== undefined &&
        candidate.providerEventDigest !== null &&
        !isSha256Digest(candidate.providerEventDigest))
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload decision is invalid"
      )
    }
    let uploadId: string
    let attemptId: string | null
    let leaseId: string | null
    try {
      uploadId = parseLowercaseUuid(candidate.uploadId, "Upload id")
      attemptId =
        candidate.attemptId === undefined || candidate.attemptId === null
          ? null
          : parseLowercaseUuid(candidate.attemptId, "Upload scan attempt")
      leaseId =
        candidate.leaseId === undefined || candidate.leaseId === null
          ? null
          : parseLowercaseUuid(candidate.leaseId, "Upload scan lease")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload decision is invalid"
      )
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `decision:${uploadId}`,
      candidate.idempotencyKey
    )
    const commandDigest = digestUploadDecisionCommand({
      ownerUserId: actor,
      uploadId,
      expectedUploadVersion: candidate.expectedUploadVersion,
      decisionType: candidate.decisionType,
      result: candidate.result,
      reasonCode: candidate.reasonCode,
      providerEventDigest: candidate.providerEventDigest ?? null,
      attemptId,
      leaseId,
    })
    try {
      const replayDocument = await this.decisions().findOne(
        { uploadId, idempotencyKeyDigest },
        { projection: UPLOAD_DECISION_PROJECTION, session: context.session }
      )
      if (replayDocument) {
        const replay = mapUploadDecisionDocumentToRecord(replayDocument)
        return replay.commandDigest === commandDigest
          ? repositorySuccess({
              decisionId: replay.decisionId,
              acceptedOrder: replay.acceptedOrder,
              governanceEpoch: replay.governanceEpoch,
              uploadVersion: replay.acceptedUploadVersion,
            })
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload decision idempotency conflict"
            )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload decision replay is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload decision replay unavailable")
    }

    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      schemaVersion: 6,
      ownerUserId: actor,
      version: candidate.expectedUploadVersion,
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value || !currentResult.value.sourceManifest) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload decision root changed"
      )
    }
    const current = currentResult.value
    const sourceManifest = current.sourceManifest!
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "APPROVAL"
    )
    if (!authority.ok) return authority
    let directive
    try {
      directive = await resolveUploadDecisionDirective(
        current,
        candidate,
        context
      )
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload decision authority unavailable"
      )
    }
    if (
      !directive ||
      !SAFE_TOKEN_PATTERN.test(directive.providerCode) ||
      !SAFE_TOKEN_PATTERN.test(directive.policyId) ||
      !SAFE_TOKEN_PATTERN.test(directive.policyVersion) ||
      !SAFE_TOKEN_PATTERN.test(directive.publicReasonCode) ||
      !SAFE_TOKEN_PATTERN.test(directive.internalReasonCode) ||
      (directive.evidenceRef !== null &&
        !SAFE_TOKEN_PATTERN.test(directive.evidenceRef))
    ) {
      return repositoryFailure(
        "FEATURE_INACTIVE",
        "Upload decision authority unavailable"
      )
    }
    directive = Object.freeze({ ...directive })
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    let nextState: UploadState = current.state
    let nextAttempt = current.currentScanAttempt
    if (candidate.decisionType === "MALWARE_SCAN") {
      const attempt = current.currentScanAttempt
      if (
        current.state !== "SCANNING" ||
        candidate.result === "PENDING" ||
        !attempt ||
        attempt.status !== "ACTIVE" ||
        attemptId !== attempt.attemptId ||
        leaseId !== attempt.leaseId ||
        attempt.leaseExpiresAt.getTime() <= now.getTime() ||
        attempt.providerCode !== directive.providerCode ||
        attempt.scanPolicyId !== directive.policyId ||
        attempt.scanPolicyVersion !== directive.policyVersion ||
        attempt.sourceManifestDigest !== sourceManifest.manifestDigest ||
        attempt.rootVersionAtStart !== current.version ||
        attempt.governanceEpochAtStart !== current.governanceEpoch ||
        directive.source !== "SCANNER"
      ) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Upload scan attempt is stale"
        )
      }
      nextState =
        candidate.result === "SAFE"
          ? "SCAN_CLEAN"
          : candidate.result === "ERROR"
            ? "SCAN_ERROR"
            : "REJECTED"
    } else {
      if (
        attemptId !== null ||
        leaseId !== null ||
        !["SCAN_CLEAN", "MODERATION_PENDING", "APPROVED", "FINALIZED"].includes(
          current.state
        )
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload moderation state is invalid"
        )
      }
      if (candidate.result === "REJECTED") {
        nextState = ["APPROVED", "FINALIZED"].includes(current.state)
          ? current.state
          : "REJECTED"
      } else if (current.state === "SCAN_CLEAN") {
        nextState = "MODERATION_PENDING"
      }
    }
    const historyResult = await this.loadDecisions(context, uploadId)
    if (!historyResult.ok) return historyResult
    const currentHistory = effectiveUploadDecisions(historyResult.value)
    if (
      !currentHistory ||
      (current.acceptedOrderWatermark === 0
        ? currentHistory.ordered.length !== 0
        : currentHistory.ordered.at(-1)?.acceptedOrder !==
          current.acceptedOrderWatermark) ||
      currentHistory.effective.length !== current.effectiveDecisionCount ||
      digestDecisionSet(currentHistory.effective) !==
        current.effectiveDecisionSetDigest
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload decision aggregate is stale"
      )
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "APPROVAL"
    )
    if (!finalAuthority.ok) return finalAuthority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "APPROVAL"
    )
    if (!authorityFence.ok) return authorityFence
    const acceptedAt = safeNow()
    if (!acceptedAt) {
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    }
    if (
      candidate.decisionType === "MALWARE_SCAN" &&
      (!current.currentScanAttempt ||
        current.currentScanAttempt.leaseExpiresAt.getTime() <=
          acceptedAt.getTime())
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload scan attempt is stale"
      )
    }
    const decisionId = randomUUID()
    const acceptedOrder = current.acceptedOrderWatermark + 1
    const governanceEpoch = current.governanceEpoch + 1
    const decision: UploadDecision = Object.freeze({
      decisionId,
      uploadId,
      sourceManifestDigest: sourceManifest.manifestDigest,
      decisionType: candidate.decisionType,
      decisionSource: directive.source,
      result: candidate.result,
      publicReasonCode: directive.publicReasonCode,
      internalReasonCode: directive.internalReasonCode,
      providerCode: directive.providerCode,
      providerEventDigest: candidate.providerEventDigest ?? null,
      policyId: directive.policyId,
      policyVersion: directive.policyVersion,
      scanAttemptId:
        candidate.decisionType === "MALWARE_SCAN" ? attemptId : null,
      scanLeaseId: candidate.decisionType === "MALWARE_SCAN" ? leaseId : null,
      requestId: context.requestId,
      correlationId: context.correlationId,
      evidenceRef: directive.evidenceRef,
      normalizedEvidence: null,
      normalizedEvidenceDigest: null,
      idempotencyKeyDigest,
      commandDigest,
      expectedUploadVersion: current.version,
      acceptedOrder,
      acceptedUploadVersion: current.version + 1,
      governanceEpoch,
      createdAt: new Date(acceptedAt.getTime()),
    })
    if (candidate.decisionType === "MALWARE_SCAN" && nextAttempt) {
      nextAttempt = Object.freeze({
        ...nextAttempt,
        status: candidate.result === "ERROR" ? "ERROR" : "ACCEPTED",
        acceptedDecisionId: decisionId,
        startedAt: new Date(nextAttempt.startedAt.getTime()),
        leaseExpiresAt: new Date(nextAttempt.leaseExpiresAt.getTime()),
      })
    }
    const nextHistory = effectiveUploadDecisions([
      ...historyResult.value,
      decision,
    ])
    if (!nextHistory) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload decision order is invalid"
      )
    }
    const hadSeal = current.governanceSeal !== null
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        ...(nextState === "REJECTED"
          ? applyUploadRetentionEvent(current, "REJECTED", acceptedAt)
          : {}),
        state: nextState,
        version: current.version + 1,
        currentScanAttempt: nextAttempt,
        publicReasonCode: directive.publicReasonCode,
        governanceEpoch,
        acceptedOrderWatermark: acceptedOrder,
        effectiveDecisionCount: nextHistory.effective.length,
        effectiveDecisionSetDigest: digestDecisionSet(nextHistory.effective),
        governanceSealStatus: hadSeal ? "STALE" : "NONE",
        updatedAt: acceptedAt,
      })
    )
    let decisionDocument: UploadDecisionDocument
    try {
      decisionDocument = mapUploadDecisionToDocument(decision)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload decision is invalid"
      )
    }
    try {
      const inserted = await this.decisions().insertOne(decisionDocument, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Upload decision write is uncertain"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (!isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "UNAVAILABLE",
          "Upload decision write unavailable"
        )
      }
      return repositoryFailure("UNAVAILABLE", REPLAY_RACE_FAILURE_MESSAGE)
    }
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        schemaVersion: 6,
        ownerUserId: current.ownerUserId,
        state: current.state,
        version: current.version,
        governanceEpoch: current.governanceEpoch,
        acceptedOrderWatermark: current.acceptedOrderWatermark,
        effectiveDecisionSetDigest: current.effectiveDecisionSetDigest,
        governanceSealStatus: current.governanceSealStatus,
        "sourceManifest.manifestDigest": sourceManifest.manifestDigest,
        deletionState: "active",
        deletedAt: null,
        ...(candidate.decisionType === "MALWARE_SCAN"
          ? {
              "currentScanAttempt.attemptId": attemptId,
              "currentScanAttempt.leaseId": leaseId,
              "currentScanAttempt.status": "ACTIVE",
              "currentScanAttempt.leaseExpiresAt": { $gt: acceptedAt },
            }
          : {}),
      } as Filter<UploadDocument>,
      {
        kind: hadSeal
          ? "LATE_DECISION"
          : candidate.decisionType === "MALWARE_SCAN"
            ? "SCAN_RESULT"
            : "MODERATION_RESULT",
        commandDigest,
        publicReasonCode: directive.publicReasonCode,
        actorType: "system",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({
          decisionId,
          acceptedOrder,
          governanceEpoch,
          uploadVersion: committed.value.version,
        })
      : committed
  }

  async evaluateUploadForApproval(
    context: TransactionalRepositoryContext,
    command: VersionedUploadCommand
  ): Promise<
    RepositoryResult<{ uploadId: string; version: number; sealDigest: string }>
  > {
    assertTransactionalRepositoryContext(context)
    if (
      !safeContext(context) ||
      !exactObject(command, ["uploadId", "expectedUploadVersion"]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload approval command is invalid"
      )
    }
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload approval command is invalid"
      )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      schemaVersion: 6,
      ownerUserId: context.actorUserId,
      version: command.expectedUploadVersion,
      state: {
        $in: ["SCAN_CLEAN", "MODERATION_PENDING", "APPROVED", "FINALIZED"],
      },
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value || !currentResult.value.sourceManifest) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload approval root changed"
      )
    }
    const current = currentResult.value
    const sourceManifest = current.sourceManifest!
    if (
      ["APPROVED", "FINALIZED"].includes(current.state) &&
      current.governanceSealStatus !== "STALE"
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload approval is already current"
      )
    }
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "APPROVAL"
    )
    if (!authority.ok) return authority
    const decisions = await this.loadDecisions(context, uploadId)
    const references = await this.loadReferenceTruth(context, current)
    const holds = await this.loadHoldTruth(context, current)
    if (!decisions.ok) return decisions
    if (!references.ok) return references
    if (!holds.ok) return holds
    if (holds.value.active.length > 0) {
      return repositoryFailure("STATE_CONFLICT", "Upload hold blocks approval")
    }
    const evaluation = evaluateUploadForPreApproval(
      current,
      decisions.value,
      authority.value.runtime.purposePolicy,
      authority.value.runtime.retentionPolicy
    )
    if (!evaluation.safe) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload is not safe for approval"
      )
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "APPROVAL"
    )
    if (!finalAuthority.ok) return finalAuthority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "APPROVAL"
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const seal = createUploadGovernanceSeal(current, decisions.value, now)
    if (!seal) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload governance seal unavailable"
      )
    }
    const commandDigest = digestUploadApprovalCommand({
      uploadId,
      expectedUploadVersion: current.version,
      sourceManifestDigest: sourceManifest.manifestDigest,
      governanceEpoch: current.governanceEpoch,
      acceptedOrderWatermark: current.acceptedOrderWatermark,
      effectiveDecisionSetDigest: current.effectiveDecisionSetDigest,
      referenceEpoch: current.referenceEpoch,
      activeReferenceSetDigest: current.activeReferenceSetDigest,
      holdEpoch: current.holdEpoch,
      activeHoldSetDigest: current.activeHoldSetDigest,
    })
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        state: ["APPROVED", "FINALIZED"].includes(current.state)
          ? current.state
          : "APPROVED",
        version: current.version + 1,
        governanceSeal: seal,
        governanceSealStatus: "CURRENT",
        publicReasonCode: "UPLOAD_PENDING",
        updatedAt: now,
      })
    )
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        state: current.state,
        version: current.version,
        governanceEpoch: current.governanceEpoch,
        acceptedOrderWatermark: current.acceptedOrderWatermark,
        effectiveDecisionSetDigest: current.effectiveDecisionSetDigest,
        governanceSealStatus: current.governanceSealStatus,
        referenceEpoch: current.referenceEpoch,
        activeReferenceCount: current.activeReferenceCount,
        activeReferenceSetDigest: current.activeReferenceSetDigest,
        holdEpoch: current.holdEpoch,
        activeHoldCount: current.activeHoldCount,
        activeHoldSetDigest: current.activeHoldSetDigest,
        "sourceManifest.manifestDigest": sourceManifest.manifestDigest,
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "APPROVAL",
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        actorType: "system",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({
          uploadId,
          version: committed.value.version,
          sealDigest: seal.sealDigest,
        })
      : committed
  }

  async finalizeUploadTargets(
    context: TransactionalRepositoryContext,
    command: FinalizeUploadTargetsCommand
  ): Promise<
    RepositoryResult<{
      uploadId: string
      version: number
      targetSetDigest: string
    }>
  > {
    assertTransactionalRepositoryContext(context)
    if (
      !safeContext(context) ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "finalizationOperationId",
      ]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload finalization command is invalid"
      )
    }
    let uploadId: string
    let operationId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      operationId = parseLowercaseUuid(
        command.finalizationOperationId,
        "Upload finalization operation"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload finalization command is invalid"
      )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      schemaVersion: 6,
      ownerUserId: context.actorUserId,
      state: "APPROVED",
      version: command.expectedUploadVersion,
      governanceSealStatus: "CURRENT",
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value || !currentResult.value.sourceManifest) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload finalization root changed"
      )
    }
    const current = currentResult.value
    const sourceManifest = current.sourceManifest!
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "FINALIZATION"
    )
    if (!authority.ok) return authority
    const decisions = await this.loadDecisions(context, uploadId)
    const references = await this.loadReferenceTruth(context, current)
    const holds = await this.loadHoldTruth(context, current)
    if (!decisions.ok) return decisions
    if (!references.ok) return references
    if (!holds.ok) return holds
    if (
      holds.value.active.length > 0 ||
      !governanceSealMatchesCurrent(current, decisions.value)
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload finalization authority is stale"
      )
    }
    let finalization
    try {
      finalization = await resolveUploadFinalization(
        current,
        operationId,
        context
      )
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload finalization authority unavailable"
      )
    }
    const targetSet = finalization
      ? Object.freeze({
          ...finalization.targetSet,
          targets: Object.freeze(
            finalization.targetSet.targets.map((target) =>
              Object.freeze({ ...target })
            )
          ),
        })
      : null
    if (
      !finalization ||
      finalization.operationId !== operationId ||
      !validateUploadTargetSet(
        targetSet,
        current.sourceManifest,
        authority.value.runtime.purposePolicy
      ) ||
      targetSet.targetCount === 0
    ) {
      return repositoryFailure("STATE_CONFLICT", "Upload target set is invalid")
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "FINALIZATION"
    )
    if (!finalAuthority.ok) return finalAuthority
    if (
      !validateUploadTargetSet(
        targetSet,
        current.sourceManifest,
        finalAuthority.value.runtime.purposePolicy
      )
    ) {
      return repositoryFailure("STATE_CONFLICT", "Upload target set is invalid")
    }
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "FINALIZATION"
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const commandDigest = digestUploadFinalizationCommand({
      uploadId,
      expectedUploadVersion: current.version,
      operationId,
      sourceManifestDigest: sourceManifest.manifestDigest,
      targetSetDigest: targetSet.targetSetDigest,
      purposePolicyDigest: current.purposePolicyDigest,
      retentionPolicyDigest: current.retention.retentionPolicyDigest,
      parentVersion: current.parentVersion,
      parentAuthorityDigest: current.parentAuthorityDigest,
      governanceEpoch: current.governanceEpoch,
      governanceSealDigest: current.governanceSeal?.sealDigest ?? null,
      referenceEpoch: current.referenceEpoch,
      activeReferenceSetDigest: current.activeReferenceSetDigest,
      holdEpoch: current.holdEpoch,
      activeHoldSetDigest: current.activeHoldSetDigest,
    })
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        ...(current.activeReferenceCount === 0
          ? applyUploadRetentionEvent(current, "FINALIZED_UNREFERENCED", now)
          : {}),
        state: "FINALIZED",
        version: current.version + 1,
        targetSet,
        publicReasonCode: "UPLOAD_PENDING",
        updatedAt: now,
      })
    )
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        state: "APPROVED",
        version: current.version,
        governanceEpoch: current.governanceEpoch,
        governanceSealStatus: "CURRENT",
        "governanceSeal.sealDigest": current.governanceSeal!.sealDigest,
        "sourceManifest.manifestDigest": sourceManifest.manifestDigest,
        "targetSet.targetSetDigest": current.targetSet.targetSetDigest,
        referenceEpoch: current.referenceEpoch,
        activeReferenceCount: current.activeReferenceCount,
        activeReferenceSetDigest: current.activeReferenceSetDigest,
        holdEpoch: current.holdEpoch,
        activeHoldCount: current.activeHoldCount,
        activeHoldSetDigest: current.activeHoldSetDigest,
        purposePolicyDigest: current.purposePolicyDigest,
        retentionPolicyDigest: current.retention.retentionPolicyDigest,
        parentVersion: current.parentVersion,
        parentAuthorityDigest: current.parentAuthorityDigest,
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "FINALIZATION",
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        actorType: "system",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({
          uploadId,
          version: committed.value.version,
          targetSetDigest: targetSet.targetSetDigest,
        })
      : committed
  }

  async attachUploadReference(
    context: TransactionalRepositoryContext,
    command: AttachUploadReferenceCommand &
      Partial<ServiceMediaBindingEvidenceV3>
  ): Promise<RepositoryResult<UploadReferenceMutationResult>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    const legacyCommand = exactObject(command, [
      "uploadId",
      "expectedUploadVersion",
      "referenceId",
      "referenceType",
      "resourceVersion",
      "idempotencyKey",
    ])
    const serviceMediaV2Command = exactObject(command, [
      "uploadId",
      "expectedUploadVersion",
      "referenceId",
      "referenceType",
      "resourceVersion",
      "subjectType",
      "subjectId",
      "subjectVersion",
      "displayOrder",
      "governanceEpoch",
      "altText",
      "idempotencyKey",
    ])
    const serviceMediaV3Command = exactObject(command, [
      "uploadId",
      "expectedUploadVersion",
      "referenceId",
      "referenceType",
      "resourceVersion",
      "subjectType",
      "subjectId",
      "subjectVersion",
      "displayOrder",
      "governanceEpoch",
      "altText",
      "sourceManifestDigest",
      "governanceSealDigest",
      "targetSetDigest",
      "idempotencyKey",
    ])
    if (
      !actor ||
      (!legacyCommand && !serviceMediaV2Command && !serviceMediaV3Command) ||
      !positiveVersion(command.expectedUploadVersion) ||
      !positiveVersion(command.resourceVersion) ||
      !UPLOAD_REFERENCE_TYPES.includes(command.referenceType) ||
      !validIdempotencyKey(command.idempotencyKey)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference command is invalid"
      )
    }
    let uploadId: string
    let referenceId: string
    let subjectId: string | null = null
    let normalizedAltText: string | null = null
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      referenceId = parseLowercaseUuid(
        command.referenceId,
        "Upload reference id"
      )
      if (serviceMediaV2Command || serviceMediaV3Command) {
        subjectId = parseLowercaseUuid(
          command.subjectId,
          "Upload reference subject id"
        )
        normalizedAltText = normalizeServiceMediaAltText(command.altText)
      }
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference command is invalid"
      )
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `reference-attach:${uploadId}`,
      command.idempotencyKey
    )
    const commandDigest = digestUploadReferenceCommand({
      operation: "ATTACH",
      ownerUserId: actor,
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      referenceId,
      referenceType: command.referenceType,
      resourceVersion: command.resourceVersion,
      ...(serviceMediaV2Command || serviceMediaV3Command
        ? {
            subjectType: command.subjectType,
            subjectId,
            subjectVersion: command.subjectVersion,
            displayOrder: command.displayOrder,
            governanceEpoch: command.governanceEpoch,
            altText: normalizedAltText,
            ...(serviceMediaV3Command
              ? {
                  sourceManifestDigest: command.sourceManifestDigest,
                  governanceSealDigest: command.governanceSealDigest,
                  targetSetDigest: command.targetSetDigest,
                }
              : {}),
          }
        : {}),
    })
    try {
      const replayDocument = await this.references().findOne(
        {
          uploadId,
          "attachCommand.idempotencyKeyDigest": idempotencyKeyDigest,
        },
        { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
      )
      if (replayDocument) {
        const replay = mapUploadReferenceDocumentToRecord(replayDocument)
        if (
          isUploadReferenceV4PublicBinding(replay) ||
          (replay.purpose === "service_media" &&
            replay.referenceType === "PUBLIC_BINDING")
        ) {
          return repositoryFailure(
            "IDEMPOTENCY_CONFLICT",
            "Upload reference idempotency conflict"
          )
        }
        return replay.attachCommand.commandDigest === commandDigest
          ? repositorySuccess({
              referenceId: replay.referenceId,
              referenceVersion: replay.attachCommand.resultVersion,
              uploadVersion: replay.attachCommand.resultingRootVersion,
              referenceEpoch: replay.attachCommand.resultingEpoch,
            })
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload reference idempotency conflict"
            )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload reference replay is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Upload reference replay unavailable"
          )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      ownerUserId: actor,
      version: command.expectedUploadVersion,
      state: { $nin: ["DELETION_PENDING", "DELETED"] },
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload reference root changed"
      )
    }
    const current = currentResult.value
    if (
      !isReferenceTypeAllowedForPurpose(
        current.purpose,
        command.referenceType
      ) ||
      (command.referenceType === "PUBLIC_BINDING" &&
        (current.purpose === "service_media" ||
          current.exposureClass !== "public-derivative")) ||
      command.resourceVersion !== current.parentVersion
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload reference is ineligible"
      )
    }
    const serviceMediaSubjectIsExact =
      current.purpose === "service_media" &&
      command.referenceType === "PARENT_BINDING" &&
      current.parentType === "service_gig" &&
      command.subjectType === "service_gig" &&
      subjectId === current.parentId &&
      command.subjectVersion === current.parentVersion &&
      Number.isSafeInteger(command.displayOrder) &&
      command.displayOrder! >= 0 &&
      command.displayOrder! <= 9 &&
      Number.isSafeInteger(command.governanceEpoch) &&
      command.governanceEpoch! >= 0 &&
      command.governanceEpoch === current.governanceEpoch
    const messageAttachmentSubjectIsExact =
      current.purpose === "message_attachment" &&
      command.referenceType === "MESSAGE_BINDING" &&
      current.parentType === "conversation_message" &&
      command.subjectType === "conversation_message" &&
      subjectId !== null &&
      subjectId !== current.parentId &&
      command.subjectVersion === 1 &&
      Number.isSafeInteger(command.displayOrder) &&
      command.displayOrder! >= 0 &&
      command.displayOrder! < 5 &&
      Number.isSafeInteger(command.governanceEpoch) &&
      command.governanceEpoch! >= 1 &&
      command.governanceEpoch === current.governanceEpoch &&
      command.altText === null
    if (
      (serviceMediaV2Command || serviceMediaV3Command) &&
      !serviceMediaSubjectIsExact &&
      !messageAttachmentSubjectIsExact
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload reference subject is ineligible"
      )
    }
    if (messageAttachmentSubjectIsExact) {
      if (
        current.state !== "FINALIZED" ||
        current.governanceSealStatus !== "CURRENT" ||
        current.activeHoldCount !== 0 ||
        current.activeReferenceCount !== 0
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Message attachment binding is ineligible"
        )
      }
      const decisions = await this.loadDecisions(context, uploadId)
      if (
        !decisions.ok ||
        !governanceSealMatchesCurrent(current, decisions.value)
      ) {
        return decisions.ok
          ? repositoryFailure(
              "STATE_CONFLICT",
              "Message attachment governance is ineligible"
            )
          : decisions
      }
    }
    let persistedGovernanceEvidence: UploadEvidenceRetentionPolicy | null = null
    if (serviceMediaV3Command) {
      if (
        !isSha256Digest(command.sourceManifestDigest) ||
        !isSha256Digest(command.governanceSealDigest) ||
        !isSha256Digest(command.targetSetDigest) ||
        current.state !== "FINALIZED"
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload reference governance is ineligible"
        )
      }
      const decisions = await this.loadDecisions(context, uploadId)
      if (!decisions.ok) return decisions
      const validated = validateFinalizedServiceMediaUpload({
        upload: current,
        decisions: decisions.value,
      })
      if (!validated.ok) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload reference governance is ineligible"
        )
      }
      const binding = validated.bindingEvidence
      if (
        binding.sourceManifestDigest !== command.sourceManifestDigest ||
        binding.governanceSealDigest !== command.governanceSealDigest ||
        binding.targetSetDigest !== command.targetSetDigest ||
        binding.governanceEpoch !== command.governanceEpoch
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload reference governance snapshot is stale"
        )
      }
      const evidencePolicy = getApprovedUploadEvidenceRetentionPolicy(
        current.purpose
      )
      if (!evidencePolicy) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload reference governance is ineligible"
        )
      }
      persistedGovernanceEvidence = evidencePolicy
    } else {
      const authority = await this.resolveCurrentAuthority(
        context,
        current,
        "REFERENCE_ATTACH"
      )
      if (!authority.ok) return authority
      persistedGovernanceEvidence = authority.value.evidence
    }
    const truth = await this.loadReferenceTruth(context, current)
    if (!truth.ok) return truth
    if (
      truth.value.records.some((record) => record.referenceId === referenceId)
    ) {
      return repositoryFailure(
        "IDEMPOTENCY_CONFLICT",
        "Upload reference already exists"
      )
    }
    const finalAuthority = serviceMediaV3Command
      ? repositorySuccess(
          Object.freeze({
            runtime: null as never,
            evidence: persistedGovernanceEvidence!,
          })
        )
      : await this.resolveCurrentAuthority(context, current, "REFERENCE_ATTACH")
    if (!finalAuthority.ok) return finalAuthority
    if (!serviceMediaV3Command) {
      const authorityFence = await this.fenceCurrentAuthority(
        context,
        finalAuthority.value,
        "REFERENCE_ATTACH"
      )
      if (!authorityFence.ok) return authorityFence
    }
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const nextEpoch = current.referenceEpoch + 1
    const nextRootVersion = current.version + 1
    const reference: UploadReferenceRecord = Object.freeze({
      referenceId,
      uploadId,
      ownerUserId: current.ownerUserId,
      purpose: current.purpose,
      referenceType: command.referenceType,
      resourceType: current.parentType,
      resourceId: current.parentId,
      resourceVersion: current.parentVersion,
      subjectType:
        serviceMediaV2Command || serviceMediaV3Command
          ? command.subjectType!
          : null,
      subjectId:
        serviceMediaV2Command || serviceMediaV3Command ? subjectId : null,
      subjectVersion:
        serviceMediaV2Command || serviceMediaV3Command
          ? command.subjectVersion!
          : null,
      displayOrder:
        serviceMediaV2Command || serviceMediaV3Command
          ? command.displayOrder!
          : null,
      governanceEpoch:
        serviceMediaV2Command || serviceMediaV3Command
          ? command.governanceEpoch!
          : null,
      altText:
        serviceMediaV2Command || serviceMediaV3Command
          ? normalizedAltText
          : null,
      sourceManifestDigest: serviceMediaV3Command
        ? command.sourceManifestDigest!
        : null,
      governanceSealDigest: serviceMediaV3Command
        ? command.governanceSealDigest!
        : null,
      targetSetDigest: serviceMediaV3Command ? command.targetSetDigest! : null,
      lastOrderCommand: null,
      state: "ACTIVE",
      version: 1,
      attachedAt: new Date(now.getTime()),
      detachedAt: null,
      attachCommand: Object.freeze({
        idempotencyKeyDigest,
        commandDigest,
        resultVersion: 1,
        resultingRootVersion: nextRootVersion,
        resultingEpoch: nextEpoch,
      }),
      detachCommand: null,
    })
    const active = Object.freeze([...truth.value.active, reference])
    const activeDigest = digestReferenceSet(active)
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        version: nextRootVersion,
        referenceEpoch: nextEpoch,
        activeReferenceCount: active.length,
        activeReferenceSetDigest: activeDigest,
        updatedAt: now,
      })
    )
    let referenceDocument: UploadReferenceDocument
    try {
      referenceDocument = mapUploadReferenceToDocument(reference)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference is invalid"
      )
    }
    try {
      const inserted = await this.references().insertOne(referenceDocument, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Upload reference write is uncertain"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (!isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "UNAVAILABLE",
          "Upload reference write unavailable"
        )
      }
      return repositoryFailure("UNAVAILABLE", REPLAY_RACE_FAILURE_MESSAGE)
    }
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        version: current.version,
        referenceEpoch: current.referenceEpoch,
        activeReferenceCount: current.activeReferenceCount,
        activeReferenceSetDigest: current.activeReferenceSetDigest,
        parentVersion: current.parentVersion,
        parentAuthorityDigest: current.parentAuthorityDigest,
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "REFERENCE_ATTACH",
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        actorType: "user",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({
          referenceId,
          referenceVersion: 1,
          uploadVersion: nextRootVersion,
          referenceEpoch: nextEpoch,
        })
      : committed
  }

  async detachUploadReference(
    context: TransactionalRepositoryContext,
    command: DetachUploadReferenceCommand
  ): Promise<RepositoryResult<UploadReferenceMutationResult>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "referenceId",
        "expectedReferenceVersion",
        "idempotencyKey",
      ]) ||
      !positiveVersion(command.expectedUploadVersion) ||
      !positiveVersion(command.expectedReferenceVersion) ||
      !validIdempotencyKey(command.idempotencyKey)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference command is invalid"
      )
    }
    let uploadId: string
    let referenceId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      referenceId = parseLowercaseUuid(
        command.referenceId,
        "Upload reference id"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference command is invalid"
      )
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `reference-detach:${uploadId}`,
      command.idempotencyKey
    )
    const commandDigest = digestUploadReferenceCommand({
      operation: "DETACH",
      ownerUserId: actor,
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      referenceId,
      expectedReferenceVersion: command.expectedReferenceVersion,
    })
    try {
      const replayDocument = await this.references().findOne(
        {
          uploadId,
          "detachCommand.idempotencyKeyDigest": idempotencyKeyDigest,
        },
        { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
      )
      if (replayDocument) {
        const replay = mapUploadReferenceDocumentToRecord(replayDocument)
        if (isUploadReferenceV4PublicBinding(replay)) {
          return repositoryFailure(
            "IDEMPOTENCY_CONFLICT",
            "Upload reference idempotency conflict"
          )
        }
        return replay.detachCommand?.commandDigest === commandDigest
          ? repositorySuccess({
              referenceId: replay.referenceId,
              referenceVersion: replay.detachCommand.resultVersion,
              uploadVersion: replay.detachCommand.resultingRootVersion,
              referenceEpoch: replay.detachCommand.resultingEpoch,
            })
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload reference idempotency conflict"
            )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload reference replay is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Upload reference replay unavailable"
          )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      ownerUserId: actor,
      version: command.expectedUploadVersion,
      state: { $nin: ["DELETED"] },
      deletionState: { $ne: "deleted" },
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload reference root changed"
      )
    }
    const current = currentResult.value
    const truth = await this.loadReferenceTruth(context, current)
    if (!truth.ok) return truth
    const reference = truth.value.records.find(
      (record) => record.referenceId === referenceId
    )
    if (
      !reference ||
      reference.state !== "ACTIVE" ||
      isUploadReferenceV4PublicBinding(reference) ||
      reference.version !== command.expectedReferenceVersion ||
      reference.ownerUserId !== current.ownerUserId ||
      reference.purpose !== current.purpose ||
      reference.resourceType !== current.parentType ||
      reference.resourceId !== current.parentId ||
      reference.resourceVersion !== current.parentVersion
    ) {
      return repositoryFailure("VERSION_CONFLICT", "Upload reference is stale")
    }
    let evidencePolicy: UploadEvidenceRetentionPolicy
    const isDraftServiceMediaBinding =
      current.purpose === "service_media" &&
      reference.referenceType === "PARENT_BINDING" &&
      reference.resourceType === "service_gig" &&
      reference.subjectType === "service_gig" &&
      reference.subjectId === current.parentId
    if (isDraftServiceMediaBinding) {
      const retained = getApprovedUploadEvidenceRetentionPolicy(current.purpose)
      if (!retained) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload reference detach is ineligible"
        )
      }
      evidencePolicy = retained
    } else {
      const authority = await this.resolveCurrentAuthority(
        context,
        current,
        "REFERENCE_ATTACH"
      )
      if (!authority.ok) return authority
      const finalAuthority = await this.resolveCurrentAuthority(
        context,
        current,
        "REFERENCE_ATTACH"
      )
      if (!finalAuthority.ok) return finalAuthority
      const authorityFence = await this.fenceCurrentAuthority(
        context,
        finalAuthority.value,
        "REFERENCE_ATTACH"
      )
      if (!authorityFence.ok) return authorityFence
      evidencePolicy = finalAuthority.value.evidence
    }
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const nextEpoch = current.referenceEpoch + 1
    const nextRootVersion = current.version + 1
    const detached: UploadReferenceRecord = Object.freeze({
      ...reference,
      state: "DETACHED",
      version: reference.version + 1,
      detachedAt: new Date(now.getTime()),
      detachCommand: Object.freeze({
        idempotencyKeyDigest,
        commandDigest,
        resultVersion: reference.version + 1,
        resultingRootVersion: nextRootVersion,
        resultingEpoch: nextEpoch,
      }),
    })
    const active = Object.freeze(
      truth.value.active.filter((record) => record.referenceId !== referenceId)
    )
    const activeDigest = digestReferenceSet(active)
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        ...(current.activeReferenceCount > 0 && active.length === 0
          ? applyUploadRetentionEvent(current, "LAST_REFERENCE_DETACHED", now)
          : {}),
        version: nextRootVersion,
        referenceEpoch: nextEpoch,
        activeReferenceCount: active.length,
        activeReferenceSetDigest: activeDigest,
        updatedAt: now,
      })
    )
    let detachedDocument: UploadReferenceDocument
    try {
      detachedDocument = mapUploadReferenceToDocument(detached)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference is invalid"
      )
    }
    const { _id: ignored, ...referencePatch } = detachedDocument
    void ignored
    try {
      const changed = await this.references().findOneAndUpdate(
        {
          _id: referenceId,
          uploadId,
          ownerUserId: current.ownerUserId,
          state: "ACTIVE",
          version: reference.version,
        },
        { $set: referencePatch },
        {
          projection: { _id: 1, version: 1 },
          returnDocument: "after",
          session: context.session,
        }
      )
      if (!changed || changed.version !== detached.version) {
        return repositoryFailure("VERSION_CONFLICT", "Upload reference changed")
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("UNAVAILABLE", REPLAY_RACE_FAILURE_MESSAGE)
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload reference write unavailable"
      )
    }
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        version: current.version,
        referenceEpoch: current.referenceEpoch,
        activeReferenceCount: current.activeReferenceCount,
        activeReferenceSetDigest: current.activeReferenceSetDigest,
        deletionState: { $ne: "deleted" },
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "REFERENCE_DETACH",
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        actorType: "user",
        evidence: evidencePolicy,
      }
    )
    return committed.ok
      ? repositorySuccess({
          referenceId,
          referenceVersion: detached.version,
          uploadVersion: nextRootVersion,
          referenceEpoch: nextEpoch,
        })
      : committed
  }

  async reorderUploadReferences(
    context: TransactionalRepositoryContext,
    command: ReorderUploadReferenceCommand
  ): Promise<RepositoryResult<UploadReferenceMutationResult>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "referenceId",
        "expectedReferenceVersion",
        "displayOrder",
        "idempotencyKey",
      ]) ||
      !positiveVersion(command.expectedUploadVersion) ||
      !positiveVersion(command.expectedReferenceVersion) ||
      !Number.isSafeInteger(command.displayOrder) ||
      command.displayOrder < 0 ||
      command.displayOrder > 9 ||
      !validIdempotencyKey(command.idempotencyKey)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference reorder command is invalid"
      )
    }
    let uploadId: string
    let referenceId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      referenceId = parseLowercaseUuid(
        command.referenceId,
        "Upload reference id"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference reorder command is invalid"
      )
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `reference-reorder:${uploadId}`,
      command.idempotencyKey
    )
    const commandDigest = digestUploadReferenceCommand({
      operation: "REORDER",
      ownerUserId: actor,
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      referenceId,
      expectedReferenceVersion: command.expectedReferenceVersion,
      displayOrder: command.displayOrder,
    })
    try {
      const replayDocument = await this.references().findOne(
        {
          uploadId,
          "lastOrderCommand.idempotencyKeyDigest": idempotencyKeyDigest,
        },
        { projection: UPLOAD_REFERENCE_PROJECTION, session: context.session }
      )
      if (replayDocument) {
        const replay = mapUploadReferenceDocumentToRecord(replayDocument)
        if (isUploadReferenceV4PublicBinding(replay)) {
          return repositoryFailure(
            "IDEMPOTENCY_CONFLICT",
            "Upload reference idempotency conflict"
          )
        }
        return replay.lastOrderCommand?.commandDigest === commandDigest
          ? repositorySuccess({
              referenceId: replay.referenceId,
              referenceVersion: replay.lastOrderCommand.resultVersion,
              uploadVersion: replay.lastOrderCommand.resultingRootVersion,
              referenceEpoch: replay.lastOrderCommand.resultingEpoch,
            })
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload reference idempotency conflict"
            )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload reference replay is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Upload reference replay unavailable"
          )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      ownerUserId: actor,
      version: command.expectedUploadVersion,
      state: { $nin: ["DELETION_PENDING", "DELETED"] },
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload reference root changed"
      )
    }
    const current = currentResult.value
    const truth = await this.loadReferenceTruth(context, current)
    if (!truth.ok) return truth
    const reference = truth.value.active.find(
      (record) => record.referenceId === referenceId
    )
    if (
      !reference ||
      isUploadReferenceV4PublicBinding(reference) ||
      reference.version !== command.expectedReferenceVersion ||
      reference.sourceManifestDigest === null
    ) {
      return repositoryFailure("VERSION_CONFLICT", "Upload reference is stale")
    }
    if (reference.displayOrder === command.displayOrder) {
      return repositorySuccess({
        referenceId,
        referenceVersion: reference.version,
        uploadVersion: current.version,
        referenceEpoch: current.referenceEpoch,
      })
    }
    const evidencePolicy = getApprovedUploadEvidenceRetentionPolicy(
      current.purpose
    )
    if (!evidencePolicy) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload reference reorder is ineligible"
      )
    }
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const nextReferenceVersion = reference.version + 1
    const nextRootVersion = current.version + 1
    const nextEpoch = current.referenceEpoch + 1
    const orderCommand = Object.freeze({
      idempotencyKeyDigest,
      commandDigest,
      resultVersion: nextReferenceVersion,
      resultingRootVersion: nextRootVersion,
      resultingEpoch: nextEpoch,
    })
    const reordered: UploadReferenceRecord = Object.freeze({
      ...reference,
      displayOrder: command.displayOrder,
      version: nextReferenceVersion,
      lastOrderCommand: orderCommand,
    })
    const active = Object.freeze(
      truth.value.active.map((record) =>
        record.referenceId === referenceId ? reordered : record
      )
    )
    const activeDigest = digestReferenceSet(active)
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        version: nextRootVersion,
        referenceEpoch: nextEpoch,
        activeReferenceSetDigest: activeDigest,
        updatedAt: now,
      })
    )
    let referenceDocument: UploadReferenceDocument
    try {
      referenceDocument = mapUploadReferenceToDocument(reordered)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload reference is invalid"
      )
    }
    const { _id: ignored, ...referencePatch } = referenceDocument
    void ignored
    try {
      const changed = await this.references().findOneAndUpdate(
        {
          _id: referenceId,
          uploadId,
          ownerUserId: current.ownerUserId,
          state: "ACTIVE",
          version: reference.version,
        },
        { $set: referencePatch },
        {
          projection: { _id: 1, version: 1 },
          returnDocument: "after",
          session: context.session,
        }
      )
      if (!changed || changed.version !== reordered.version) {
        return repositoryFailure("VERSION_CONFLICT", "Upload reference changed")
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("UNAVAILABLE", REPLAY_RACE_FAILURE_MESSAGE)
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload reference write unavailable"
      )
    }
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        version: current.version,
        referenceEpoch: current.referenceEpoch,
        activeReferenceSetDigest: current.activeReferenceSetDigest,
        parentVersion: current.parentVersion,
        parentAuthorityDigest: current.parentAuthorityDigest,
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "REFERENCE_REORDER",
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        actorType: "user",
        evidence: evidencePolicy,
      }
    )
    return committed.ok
      ? repositorySuccess({
          referenceId,
          referenceVersion: nextReferenceVersion,
          uploadVersion: nextRootVersion,
          referenceEpoch: nextEpoch,
        })
      : committed
  }

  async applyUploadHold(
    context: TransactionalRepositoryContext,
    command: ApplyUploadHoldCommand
  ): Promise<RepositoryResult<UploadHoldMutationResult>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "holdId",
        "holdType",
        "reasonCode",
        "idempotencyKey",
      ]) ||
      !positiveVersion(command.expectedUploadVersion) ||
      !UPLOAD_HOLD_TYPES.includes(command.holdType) ||
      !SAFE_TOKEN_PATTERN.test(command.reasonCode) ||
      !validIdempotencyKey(command.idempotencyKey)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload hold command is invalid"
      )
    }
    let uploadId: string
    let holdId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      holdId = parseLowercaseUuid(command.holdId, "Upload hold id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload hold command is invalid"
      )
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `hold-apply:${uploadId}`,
      command.idempotencyKey
    )
    const commandDigest = digestUploadHoldCommand({
      operation: "APPLY",
      actorUserId: actor,
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      holdId,
      holdType: command.holdType,
      reasonCode: command.reasonCode,
    })
    try {
      const replayDocument = await this.holds().findOne(
        { uploadId, "applyCommand.idempotencyKeyDigest": idempotencyKeyDigest },
        { projection: UPLOAD_HOLD_PROJECTION, session: context.session }
      )
      if (replayDocument) {
        const replay = mapUploadHoldDocumentToRecord(replayDocument)
        return replay.applyCommand.commandDigest === commandDigest
          ? repositorySuccess({
              holdId: replay.holdId,
              holdVersion: replay.applyCommand.resultVersion,
              uploadVersion: replay.applyCommand.resultingRootVersion,
              holdEpoch: replay.applyCommand.resultingEpoch,
            })
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload hold idempotency conflict"
            )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload hold replay is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload hold replay unavailable")
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      version: command.expectedUploadVersion,
      state: { $nin: ["DELETION_PENDING", "DELETED"] },
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure("VERSION_CONFLICT", "Upload hold root changed")
    }
    const current = currentResult.value
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY",
      "DELEGATED"
    )
    if (!authority.ok) return authority
    let directive
    try {
      directive = await resolveUploadHoldDirective(
        current,
        {
          holdId,
          holdType: command.holdType,
          reasonCode: command.reasonCode,
        },
        context
      )
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload hold authority unavailable"
      )
    }
    if (
      !directive ||
      directive.holdId !== holdId ||
      directive.holdType !== command.holdType ||
      directive.reasonCode !== command.reasonCode ||
      !["SYSTEM", "ADMIN", "CASE"].includes(directive.sourceType) ||
      !SAFE_TOKEN_PATTERN.test(directive.sourceIdentity) ||
      typeof directive.blocksDelivery !== "boolean" ||
      directive.blocksDeletion !== true
    ) {
      return repositoryFailure("FORBIDDEN", "Upload hold authority unavailable")
    }
    directive = Object.freeze({ ...directive })
    const truth = await this.loadHoldTruth(context, current)
    if (!truth.ok) return truth
    if (truth.value.records.some((record) => record.holdId === holdId)) {
      return repositoryFailure(
        "IDEMPOTENCY_CONFLICT",
        "Upload hold already exists"
      )
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY",
      "DELEGATED"
    )
    if (!finalAuthority.ok) return finalAuthority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "DELETION_ELIGIBILITY"
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const nextEpoch = current.holdEpoch + 1
    const nextRootVersion = current.version + 1
    const hold: UploadHoldRecord = Object.freeze({
      holdId,
      uploadId,
      ownerUserId: current.ownerUserId,
      holdType: directive.holdType,
      reasonCode: directive.reasonCode,
      sourceType: directive.sourceType,
      sourceIdentity: directive.sourceIdentity,
      blocksDelivery: directive.blocksDelivery,
      blocksDeletion: true,
      state: "ACTIVE",
      version: 1,
      appliedAt: new Date(now.getTime()),
      clearedAt: null,
      applyCommand: Object.freeze({
        idempotencyKeyDigest,
        commandDigest,
        resultVersion: 1,
        resultingRootVersion: nextRootVersion,
        resultingEpoch: nextEpoch,
      }),
      clearCommand: null,
    })
    const active = Object.freeze([...truth.value.active, hold])
    const activeDigest = digestHoldSet(active)
    const malwareClaimInvalidation =
      archiveActiveV7MalwareClaimForRootInvalidation(current, now)
    if (!malwareClaimInvalidation.ok) return malwareClaimInvalidation
    const cancelledActiveMalwareClaim = malwareClaimInvalidation.value !== null
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        ...(malwareClaimInvalidation.value ?? {}),
        state: cancelledActiveMalwareClaim ? "SCAN_ERROR" : current.state,
        version: nextRootVersion,
        holdEpoch: nextEpoch,
        activeHoldCount: active.length,
        activeHoldSetDigest: activeDigest,
        publicReasonCode: cancelledActiveMalwareClaim
          ? "UPLOAD_SCAN_UNAVAILABLE"
          : current.publicReasonCode,
        updatedAt: now,
      })
    )
    let holdDocument: UploadHoldDocument
    try {
      holdDocument = mapUploadHoldToDocument(hold)
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload hold is invalid")
    }
    try {
      const inserted = await this.holds().insertOne(holdDocument, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Upload hold write is uncertain"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (!isMongoDuplicateKeyError(error)) {
        return repositoryFailure("UNAVAILABLE", "Upload hold write unavailable")
      }
      return repositoryFailure("UNAVAILABLE", REPLAY_RACE_FAILURE_MESSAGE)
    }
    // Governance is blocked by the active-hold aggregate, independently of
    // the narrower `blocksDelivery` flag used only by delivery authorization.
    const invalidatedWork =
      next.activeHoldCount > 0
        ? await this.invalidateV7GovernanceWork(context, current, {
            commandDigest,
            failureCode: "BLOCKING_HOLD_APPLIED",
            evidence: finalAuthority.value.evidence,
            occurredAt: now,
          })
        : repositorySuccess(Object.freeze([]))
    if (!invalidatedWork.ok) return invalidatedWork
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        version: current.version,
        ...v7MalwareClaimCasFence(current),
        holdEpoch: current.holdEpoch,
        activeHoldCount: current.activeHoldCount,
        activeHoldSetDigest: current.activeHoldSetDigest,
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "HOLD_APPLY",
        commandDigest,
        publicReasonCode: cancelledActiveMalwareClaim
          ? "UPLOAD_SCAN_UNAVAILABLE"
          : "UPLOAD_PENDING",
        actorType: directive.sourceType === "SYSTEM" ? "system" : "admin",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({
          holdId,
          holdVersion: 1,
          uploadVersion: nextRootVersion,
          holdEpoch: nextEpoch,
        })
      : committed
  }

  async clearUploadHold(
    context: TransactionalRepositoryContext,
    command: ClearUploadHoldCommand
  ): Promise<RepositoryResult<UploadHoldMutationResult>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "holdId",
        "expectedHoldVersion",
        "idempotencyKey",
      ]) ||
      !positiveVersion(command.expectedUploadVersion) ||
      !positiveVersion(command.expectedHoldVersion) ||
      !validIdempotencyKey(command.idempotencyKey)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload hold command is invalid"
      )
    }
    let uploadId: string
    let holdId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      holdId = parseLowercaseUuid(command.holdId, "Upload hold id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload hold command is invalid"
      )
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `hold-clear:${uploadId}`,
      command.idempotencyKey
    )
    const commandDigest = digestUploadHoldCommand({
      operation: "CLEAR",
      actorUserId: actor,
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      holdId,
      expectedHoldVersion: command.expectedHoldVersion,
    })
    try {
      const replayDocument = await this.holds().findOne(
        { uploadId, "clearCommand.idempotencyKeyDigest": idempotencyKeyDigest },
        { projection: UPLOAD_HOLD_PROJECTION, session: context.session }
      )
      if (replayDocument) {
        const replay = mapUploadHoldDocumentToRecord(replayDocument)
        return replay.clearCommand?.commandDigest === commandDigest
          ? repositorySuccess({
              holdId: replay.holdId,
              holdVersion: replay.clearCommand.resultVersion,
              uploadVersion: replay.clearCommand.resultingRootVersion,
              holdEpoch: replay.clearCommand.resultingEpoch,
            })
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload hold idempotency conflict"
            )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload hold replay is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload hold replay unavailable")
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      version: command.expectedUploadVersion,
      state: { $nin: ["DELETED"] },
      deletionState: { $ne: "deleted" },
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure("VERSION_CONFLICT", "Upload hold root changed")
    }
    const current = currentResult.value
    if (actor === current.ownerUserId) {
      return repositoryFailure("FORBIDDEN", "Upload owner cannot clear a hold")
    }
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY",
      "DELEGATED"
    )
    if (!authority.ok) return authority
    let authorized = false
    try {
      authorized = await authorizeUploadHoldClear(current, holdId, context)
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload hold authority unavailable"
      )
    }
    if (!authorized) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload hold clear is not authorized"
      )
    }
    const truth = await this.loadHoldTruth(context, current)
    if (!truth.ok) return truth
    const hold = truth.value.records.find((record) => record.holdId === holdId)
    if (
      !hold ||
      hold.state !== "ACTIVE" ||
      hold.version !== command.expectedHoldVersion ||
      hold.ownerUserId !== current.ownerUserId
    ) {
      return repositoryFailure("VERSION_CONFLICT", "Upload hold is stale")
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY",
      "DELEGATED"
    )
    if (!finalAuthority.ok) return finalAuthority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "DELETION_ELIGIBILITY"
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const nextEpoch = current.holdEpoch + 1
    const nextRootVersion = current.version + 1
    const cleared: UploadHoldRecord = Object.freeze({
      ...hold,
      state: "CLEARED",
      version: hold.version + 1,
      clearedAt: new Date(now.getTime()),
      clearCommand: Object.freeze({
        idempotencyKeyDigest,
        commandDigest,
        resultVersion: hold.version + 1,
        resultingRootVersion: nextRootVersion,
        resultingEpoch: nextEpoch,
      }),
    })
    const active = Object.freeze(
      truth.value.active.filter((record) => record.holdId !== holdId)
    )
    const activeDigest = digestHoldSet(active)
    const resumesCancelledMalwareClaim =
      isRootV7(current) &&
      current.state === "SCAN_ERROR" &&
      current.currentScanAttempt === null &&
      current.scanAttemptNumber < 5 &&
      current.scanAttemptReceipts.at(-1)?.result === "CANCELLED" &&
      active.length === 0
    const resumedMalwareDueAt = resumesCancelledMalwareClaim
      ? malwareAttemptDueAt(current)
      : null
    if (resumesCancelledMalwareClaim && resumedMalwareDueAt === null) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload malware revalidation is invalid"
      )
    }
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        state: resumesCancelledMalwareClaim ? "SCAN_PENDING" : current.state,
        version: nextRootVersion,
        holdEpoch: nextEpoch,
        activeHoldCount: active.length,
        activeHoldSetDigest: activeDigest,
        nextAttemptAt: resumesCancelledMalwareClaim
          ? resumedMalwareDueAt
          : current.nextAttemptAt,
        publicReasonCode: resumesCancelledMalwareClaim
          ? "UPLOAD_PENDING"
          : current.publicReasonCode,
        updatedAt: now,
      })
    )
    let clearedDocument: UploadHoldDocument
    try {
      clearedDocument = mapUploadHoldToDocument(cleared)
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Upload hold is invalid")
    }
    const { _id: ignored, ...holdPatch } = clearedDocument
    void ignored
    try {
      const changed = await this.holds().findOneAndUpdate(
        {
          _id: holdId,
          uploadId,
          state: "ACTIVE",
          version: hold.version,
        },
        { $set: holdPatch },
        {
          projection: { _id: 1, version: 1 },
          returnDocument: "after",
          session: context.session,
        }
      )
      if (!changed || changed.version !== cleared.version) {
        return repositoryFailure("VERSION_CONFLICT", "Upload hold changed")
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("UNAVAILABLE", REPLAY_RACE_FAILURE_MESSAGE)
      }
      return repositoryFailure("UNAVAILABLE", "Upload hold write unavailable")
    }
    const source = next.sourceManifest
    const revalidatedWork =
      active.length === 0 &&
      isRootV7(next) &&
      next.purpose === "service_media" &&
      source !== null
        ? await revalidateGovernanceWorkAfterFinalHoldClear(
            context,
            this.deps.db,
            {
              uploadId: next.uploadId,
              ownerUserId: next.ownerUserId,
              rootState: next.state,
              rootVersion: next.version,
              governanceEpoch: next.governanceEpoch,
              sourceManifestDigest: source.manifestDigest,
              sourceObjectVersion: source.objectVersion,
              sourceSha256: source.checksumDigest,
              sourceSizeBytes: source.actualSizeBytes,
              commandDigest,
              evidence: finalAuthority.value.evidence,
              occurredAt: now,
            }
          )
        : repositorySuccess(Object.freeze([]))
    if (!revalidatedWork.ok) return revalidatedWork
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        version: current.version,
        ...v7MalwareClaimCasFence(current),
        holdEpoch: current.holdEpoch,
        activeHoldCount: current.activeHoldCount,
        activeHoldSetDigest: current.activeHoldSetDigest,
        deletionState: { $ne: "deleted" },
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "HOLD_CLEAR",
        commandDigest,
        publicReasonCode: "UPLOAD_PENDING",
        actorType: "admin",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({
          holdId,
          holdVersion: cleared.version,
          uploadVersion: nextRootVersion,
          holdEpoch: nextEpoch,
        })
      : committed
  }

  async resolveAuthorizedUploadDelivery(
    context: RepositoryContext,
    command: AuthorizeUploadDeliveryCommand
  ): Promise<RepositoryResult<UploadDeliveryAuthorization>> {
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "uploadId",
        "referenceId",
        "mode",
        "role",
        "variant",
      ]) ||
      !UPLOAD_DELIVERY_MODES.includes(command.mode) ||
      !UPLOAD_TARGET_ROLES.includes(command.role) ||
      !UPLOAD_TARGET_VARIANTS.includes(command.variant)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload delivery command is invalid"
      )
    }
    let uploadId: string
    let referenceId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      referenceId = parseLowercaseUuid(
        command.referenceId,
        "Upload reference id"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload delivery command is invalid"
      )
    }
    const rootResult = await this.readRoot(context, {
      _id: uploadId,
      state: "FINALIZED",
      governanceSealStatus: "CURRENT",
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!rootResult.ok) return rootResult
    if (
      !rootResult.value ||
      !rootResult.value.sourceManifest ||
      !rootResult.value.governanceSeal
    ) {
      return repositoryFailure("NOT_FOUND", "Upload is not deliverable")
    }
    const upload = rootResult.value
    const sourceManifest = upload.sourceManifest!
    const governanceSeal = upload.governanceSeal!
    if (command.mode === "OWNER_PRIVATE" && actor !== upload.ownerUserId) {
      return repositoryFailure("FORBIDDEN", "Upload requester is ineligible")
    }
    const deliveryPrincipalMode =
      command.mode === "OWNER_PRIVATE" ? "OWNER" : "DELEGATED"
    const authority = await this.resolveCurrentAuthority(
      context,
      upload,
      "DELIVERY",
      deliveryPrincipalMode
    )
    if (!authority.ok)
      return repositoryFailure("STATE_CONFLICT", "Upload is not deliverable")
    if (
      !validateUploadTargetSet(
        upload.targetSet,
        sourceManifest,
        authority.value.runtime.purposePolicy
      )
    ) {
      return repositoryFailure("STATE_CONFLICT", "Upload is not deliverable")
    }
    const decisions = await this.loadDecisions(context, uploadId)
    const references = await this.loadReferenceTruth(context, upload)
    const holds = await this.loadHoldTruth(context, upload)
    if (!decisions.ok || !references.ok || !holds.ok) {
      return repositoryFailure("STATE_CONFLICT", "Upload is not deliverable")
    }
    if (
      !governanceSealMatchesCurrent(upload, decisions.value) ||
      holds.value.active.some((hold) => hold.blocksDelivery)
    ) {
      return repositoryFailure("STATE_CONFLICT", "Upload is not deliverable")
    }
    const reference = references.value.active.find(
      (item) => item.referenceId === referenceId
    )
    if (
      !reference ||
      isUploadReferenceV4PublicBinding(reference) ||
      reference.ownerUserId !== upload.ownerUserId ||
      reference.purpose !== upload.purpose ||
      reference.resourceType !== upload.parentType ||
      reference.resourceId !== upload.parentId ||
      reference.resourceVersion !== upload.parentVersion
    ) {
      return repositoryFailure("FORBIDDEN", "Upload reference is not active")
    }
    let requester
    try {
      requester = await resolveUploadDeliveryRequester(
        upload,
        { referenceId, mode: command.mode },
        context
      )
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload delivery authority unavailable"
      )
    }
    if (
      !requester ||
      !exactObject(requester, [
        "requesterType",
        "requesterIdentity",
        "eligibleReferenceId",
        "eligibleReferenceVersion",
        "mode",
      ]) ||
      requester.eligibleReferenceId !== reference.referenceId ||
      requester.eligibleReferenceVersion !== reference.version ||
      requester.mode !== command.mode ||
      !["OWNER", "PARTICIPANT", "INTERNAL_REVIEW", "ANONYMOUS"].includes(
        requester.requesterType
      ) ||
      (requester.requesterIdentity !== null &&
        !SAFE_TOKEN_PATTERN.test(requester.requesterIdentity)) ||
      (["OWNER", "PARTICIPANT"].includes(requester.requesterType) &&
        requester.requesterIdentity !== actor) ||
      (requester.requesterType === "OWNER" &&
        requester.requesterIdentity !== upload.ownerUserId) ||
      (requester.requesterType === "ANONYMOUS" &&
        requester.requesterIdentity !== null) ||
      (command.mode === "OWNER_PRIVATE" &&
        requester.requesterType !== "OWNER") ||
      (command.mode === "PARTICIPANT_PRIVATE" &&
        requester.requesterType !== "PARTICIPANT") ||
      (command.mode === "INTERNAL_REVIEW" &&
        requester.requesterType !== "INTERNAL_REVIEW") ||
      (command.mode === "PUBLIC_DERIVATIVE" &&
        requester.requesterType !== "ANONYMOUS")
    ) {
      return repositoryFailure("FORBIDDEN", "Upload requester is ineligible")
    }
    requester = Object.freeze({ ...requester })
    if (
      (command.mode === "PUBLIC_DERIVATIVE" &&
        (command.role !== "PUBLIC_DERIVATIVE" ||
          reference.referenceType !== "PUBLIC_BINDING" ||
          upload.maximumExposure !== "public-derivative" ||
          upload.exposureClass !== "public-derivative")) ||
      (command.mode !== "PUBLIC_DERIVATIVE" && command.role !== "PRIVATE_FINAL")
    ) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery mode is ineligible"
      )
    }
    const target = upload.targetSet.targets.find(
      (item) => item.role === command.role && item.variant === command.variant
    )
    if (!target) {
      return repositoryFailure("NOT_FOUND", "Upload target is unavailable")
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      upload,
      "DELIVERY",
      deliveryPrincipalMode
    )
    if (!finalAuthority.ok) {
      return repositoryFailure("STATE_CONFLICT", "Upload is not deliverable")
    }
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const expiresAtMs =
      now.getTime() +
      finalAuthority.value.runtime.purposePolicy.deliveryAuthorizationTtlMs
    if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs <= now.getTime()) {
      return repositoryFailure(
        "FEATURE_INACTIVE",
        "Upload delivery policy is invalid"
      )
    }
    const digestFacts = {
      uploadId,
      ownerUserId: upload.ownerUserId,
      actorUserId: actor,
      purpose: upload.purpose,
      maximumExposure: upload.maximumExposure,
      exposureClass: upload.exposureClass,
      parentType: upload.parentType,
      parentId: upload.parentId,
      parentVersion: upload.parentVersion,
      parentAuthorityDigest: upload.parentAuthorityDigest,
      uploadVersion: upload.version,
      sourceManifestDigest: sourceManifest.manifestDigest,
      targetSetDigest: upload.targetSet.targetSetDigest,
      targetManifestDigest: target.manifestDigest,
      role: target.role,
      variant: target.variant,
      governanceEpoch: upload.governanceEpoch,
      governanceSealDigest: governanceSeal.sealDigest,
      referenceId: reference.referenceId,
      referenceVersion: reference.version,
      referenceEpoch: upload.referenceEpoch,
      activeReferenceSetDigest: upload.activeReferenceSetDigest,
      holdEpoch: upload.holdEpoch,
      activeHoldSetDigest: upload.activeHoldSetDigest,
      retentionPolicyDigest: upload.retention.retentionPolicyDigest,
      mode: command.mode,
      requesterType: requester.requesterType,
      requesterIdentity: requester.requesterIdentity,
      requestId: context.requestId,
      correlationId: context.correlationId,
      issuedAtMs: now.getTime(),
      expiresAtMs,
    }
    const facts: DeliveryAuthorizationFacts = Object.freeze({
      authorizationDigest: digestDeliveryAuthorization(digestFacts),
      ...digestFacts,
      consumed: false,
    })
    const authorization = Object.freeze(
      Object.create(null) as Record<PropertyKey, never>
    ) as UploadDeliveryAuthorization
    deliveryAuthorizations.set(authorization, facts)
    return repositorySuccess(authorization)
  }

  async prepareAuthorizedUploadDelivery(
    context: RepositoryContext,
    authorization: UploadDeliveryAuthorization,
    command: ConsumeUploadDeliveryCommand
  ): Promise<RepositoryResult<UploadDeliveryPreparation>> {
    const actor = safeContext(context)
    const facts =
      typeof authorization === "object" && authorization !== null
        ? deliveryAuthorizations.get(authorization)
        : undefined
    if (!facts || facts.consumed) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is invalid"
      )
    }
    deliveryAuthorizations.set(
      authorization,
      Object.freeze({ ...facts, consumed: true })
    )
    if (
      !actor ||
      !exactObject(command, ["requestId", "correlationId"]) ||
      command.requestId !== context.requestId ||
      command.correlationId !== context.correlationId ||
      facts.requestId !== context.requestId ||
      facts.correlationId !== context.correlationId ||
      facts.actorUserId !== actor
    ) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery request is invalid"
      )
    }
    const now = safeNow()
    if (!now || now.getTime() >= facts.expiresAtMs) {
      return repositoryFailure("FORBIDDEN", "Upload delivery authority expired")
    }
    const preparation = Object.freeze(
      Object.create(null) as Record<never, never>
    )
    deliveryPreparations.set(preparation, facts)
    return repositorySuccess(preparation)
  }

  async consumeAuthorizedUploadDelivery(
    context: TransactionalRepositoryContext,
    preparation: UploadDeliveryPreparation
  ): Promise<RepositoryResult<UploadDeliveryTarget>> {
    assertTransactionalRepositoryContext(context)
    const facts = deliveryPreparations.get(preparation)
    if (!facts) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is invalid"
      )
    }
    const now = safeNow()
    if (!now || now.getTime() >= facts.expiresAtMs) {
      return repositoryFailure("FORBIDDEN", "Upload delivery authority expired")
    }
    const rootResult = await this.readRoot(context, {
      _id: facts.uploadId,
      ownerUserId: facts.ownerUserId,
      state: "FINALIZED",
      version: facts.uploadVersion,
      governanceEpoch: facts.governanceEpoch,
      governanceSealStatus: "CURRENT",
      "governanceSeal.sealDigest": facts.governanceSealDigest,
      "sourceManifest.manifestDigest": facts.sourceManifestDigest,
      "targetSet.targetSetDigest": facts.targetSetDigest,
      maximumExposure: facts.maximumExposure,
      exposureClass: facts.exposureClass,
      referenceEpoch: facts.referenceEpoch,
      activeReferenceSetDigest: facts.activeReferenceSetDigest,
      holdEpoch: facts.holdEpoch,
      activeHoldSetDigest: facts.activeHoldSetDigest,
      retentionPolicyDigest: facts.retentionPolicyDigest,
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (
      !rootResult.ok ||
      !rootResult.value ||
      !rootResult.value.sourceManifest
    ) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is stale"
      )
    }
    const upload = rootResult.value
    const deliveryPrincipalMode =
      facts.mode === "OWNER_PRIVATE" ? "OWNER" : "DELEGATED"
    const authority = await this.resolveCurrentAuthority(
      context,
      upload,
      "DELIVERY",
      deliveryPrincipalMode
    )
    if (!authority.ok) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is stale"
      )
    }
    const decisions = await this.loadDecisions(context, upload.uploadId)
    const references = await this.loadReferenceTruth(context, upload)
    const holds = await this.loadHoldTruth(context, upload)
    if (!decisions.ok || !references.ok || !holds.ok) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is stale"
      )
    }
    if (
      !governanceSealMatchesCurrent(upload, decisions.value) ||
      holds.value.active.some((hold) => hold.blocksDelivery)
    ) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is stale"
      )
    }
    const reference = references.value.active.find(
      (item) =>
        item.referenceId === facts.referenceId &&
        item.version === facts.referenceVersion &&
        item.ownerUserId === facts.ownerUserId &&
        item.purpose === facts.purpose &&
        item.resourceType === facts.parentType &&
        item.resourceId === facts.parentId &&
        item.resourceVersion === facts.parentVersion
    )
    if (!reference || isUploadReferenceV4PublicBinding(reference)) {
      return repositoryFailure("FORBIDDEN", "Upload reference is stale")
    }
    let requester
    try {
      requester = await resolveUploadDeliveryRequester(
        upload,
        { referenceId: facts.referenceId, mode: facts.mode },
        context
      )
    } catch {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload requester authority is stale"
      )
    }
    if (
      !requester ||
      !exactObject(requester, [
        "requesterType",
        "requesterIdentity",
        "eligibleReferenceId",
        "eligibleReferenceVersion",
        "mode",
      ]) ||
      requester.requesterType !== facts.requesterType ||
      requester.requesterIdentity !== facts.requesterIdentity ||
      requester.eligibleReferenceId !== facts.referenceId ||
      requester.eligibleReferenceVersion !== facts.referenceVersion ||
      requester.mode !== facts.mode
    ) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload requester authority is stale"
      )
    }
    requester = Object.freeze({ ...requester })
    const target = upload.targetSet.targets.find(
      (item) =>
        item.role === facts.role &&
        item.variant === facts.variant &&
        item.manifestDigest === facts.targetManifestDigest
    )
    if (!target) {
      return repositoryFailure("FORBIDDEN", "Upload delivery target is stale")
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      upload,
      "DELIVERY",
      deliveryPrincipalMode
    )
    if (!finalAuthority.ok) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is stale"
      )
    }
    if (
      !validateUploadTargetSet(
        upload.targetSet,
        upload.sourceManifest,
        finalAuthority.value.runtime.purposePolicy
      ) ||
      (facts.mode === "PUBLIC_DERIVATIVE" &&
        (upload.maximumExposure !== "public-derivative" ||
          upload.exposureClass !== "public-derivative" ||
          facts.role !== "PUBLIC_DERIVATIVE" ||
          reference.referenceType !== "PUBLIC_BINDING")) ||
      (facts.mode !== "PUBLIC_DERIVATIVE" && facts.role !== "PRIVATE_FINAL")
    ) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is stale"
      )
    }
    const expectedDigest = digestDeliveryAuthorization({
      uploadId: facts.uploadId,
      ownerUserId: facts.ownerUserId,
      actorUserId: facts.actorUserId,
      purpose: facts.purpose,
      maximumExposure: facts.maximumExposure,
      exposureClass: facts.exposureClass,
      parentType: facts.parentType,
      parentId: facts.parentId,
      parentVersion: facts.parentVersion,
      parentAuthorityDigest: facts.parentAuthorityDigest,
      uploadVersion: facts.uploadVersion,
      sourceManifestDigest: facts.sourceManifestDigest,
      targetSetDigest: facts.targetSetDigest,
      targetManifestDigest: facts.targetManifestDigest,
      role: facts.role,
      variant: facts.variant,
      governanceEpoch: facts.governanceEpoch,
      governanceSealDigest: facts.governanceSealDigest,
      referenceId: facts.referenceId,
      referenceVersion: facts.referenceVersion,
      referenceEpoch: facts.referenceEpoch,
      activeReferenceSetDigest: facts.activeReferenceSetDigest,
      holdEpoch: facts.holdEpoch,
      activeHoldSetDigest: facts.activeHoldSetDigest,
      retentionPolicyDigest: facts.retentionPolicyDigest,
      mode: facts.mode,
      requesterType: facts.requesterType,
      requesterIdentity: facts.requesterIdentity,
      requestId: facts.requestId,
      correlationId: facts.correlationId,
      issuedAtMs: facts.issuedAtMs,
      expiresAtMs: facts.expiresAtMs,
    })
    if (expectedDigest !== facts.authorizationDigest) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is invalid"
      )
    }
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "DELIVERY"
    )
    if (!authorityFence.ok) {
      return repositoryFailure(
        "FORBIDDEN",
        "Upload delivery authority is stale"
      )
    }
    const finalNow = safeNow()
    if (!finalNow || finalNow.getTime() >= facts.expiresAtMs) {
      return repositoryFailure("FORBIDDEN", "Upload delivery authority expired")
    }
    const commandDigest = digestUploadLifecycleCommand({
      operation: "DELIVERY_CONSUME",
      authorizationDigest: facts.authorizationDigest,
      uploadId: upload.uploadId,
      uploadVersion: upload.version,
      deliveryFence: upload.deliveryFence,
      targetManifestDigest: target.manifestDigest,
      referenceId: reference.referenceId,
      referenceVersion: reference.version,
      requesterType: requester.requesterType,
      requesterIdentity: requester.requesterIdentity,
      mode: facts.mode,
      requestId: facts.requestId,
      correlationId: facts.correlationId,
    })
    const after = immutableDates(
      Object.freeze({
        ...upload,
        version: upload.version + 1,
        deliveryFence: upload.deliveryFence + 1,
        updatedAt: new Date(finalNow.getTime()),
      })
    )
    try {
      const fenced = await this.uploads().findOneAndUpdate(
        {
          _id: facts.uploadId,
          ownerUserId: facts.ownerUserId,
          state: "FINALIZED",
          version: facts.uploadVersion,
          governanceEpoch: facts.governanceEpoch,
          governanceSealStatus: "CURRENT",
          "governanceSeal.sealDigest": facts.governanceSealDigest,
          "sourceManifest.manifestDigest": facts.sourceManifestDigest,
          "targetSet.targetSetDigest": facts.targetSetDigest,
          maximumExposure: facts.maximumExposure,
          exposureClass: facts.exposureClass,
          referenceEpoch: facts.referenceEpoch,
          activeReferenceSetDigest: facts.activeReferenceSetDigest,
          holdEpoch: facts.holdEpoch,
          activeHoldSetDigest: facts.activeHoldSetDigest,
          retentionPolicyDigest: facts.retentionPolicyDigest,
          deliveryFence: upload.deliveryFence,
          deletionState: "active",
          deletedAt: null,
        } as Filter<UploadDocument>,
        {
          $set: {
            version: after.version,
            updatedAt: after.updatedAt,
          },
          $inc: { deliveryFence: 1 },
        },
        {
          projection: { _id: 1, version: 1, deliveryFence: 1 },
          returnDocument: "after",
          session: context.session,
        }
      )
      if (
        !fenced ||
        fenced.version !== after.version ||
        fenced.deliveryFence !== upload.deliveryFence + 1
      ) {
        return repositoryFailure(
          "FORBIDDEN",
          "Upload delivery authority is stale"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Upload delivery unavailable")
    }
    const auditResult = await this.appendAudit(context, {
      kind: "DELIVERY_CONSUME",
      before: upload,
      after,
      commandDigest,
      publicReasonCode: "UPLOAD_DELIVERED",
      occurredAt: finalNow,
      actorType: deliveryPrincipalMode === "OWNER" ? "user" : "delegate",
      evidence: finalAuthority.value.runtime.evidenceRetentionPolicy,
    })
    if (!auditResult.ok) return auditResult
    return repositorySuccess(
      Object.freeze({
        uploadId: upload.uploadId,
        role: target.role,
        variant: target.variant,
        storageProvider: target.storageProvider,
        bucketCode: target.bucketCode,
        objectKey: target.objectKey,
        objectVersion: target.objectVersion,
        manifestDigest: target.manifestDigest,
      })
    )
  }

  async expireUpload(
    context: TransactionalRepositoryContext,
    command: VersionedUploadCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    assertTransactionalRepositoryContext(context)
    if (
      !safeContext(context) ||
      !exactObject(command, ["uploadId", "expectedUploadVersion"]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload expiry command is invalid"
      )
    }
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload expiry command is invalid"
      )
    }
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      version: command.expectedUploadVersion,
      state: {
        $in: ["INTENT_CREATED", "QUARANTINED", "SCAN_PENDING", "SCAN_ERROR"],
      },
      intentExpiresAt: { $lte: now },
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure("STATE_CONFLICT", "Upload is not expired")
    }
    const current = currentResult.value
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY"
    )
    if (!authority.ok) return authority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      authority.value,
      "DELETION_ELIGIBILITY"
    )
    if (!authorityFence.ok) return authorityFence
    const commandDigest = digestUploadLifecycleCommand({
      operation: "EXPIRE",
      uploadId,
      expectedUploadVersion: current.version,
      state: current.state,
      intentExpiresAtIso: current.intentExpiresAt.toISOString(),
    })
    const malwareClaimInvalidation =
      archiveActiveV7MalwareClaimForRootInvalidation(current, now)
    if (!malwareClaimInvalidation.ok) return malwareClaimInvalidation
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        ...(malwareClaimInvalidation.value ?? {}),
        state: "EXPIRED",
        version: current.version + 1,
        expiredAt: new Date(now.getTime()),
        publicReasonCode: "UPLOAD_EXPIRED",
        updatedAt: now,
      })
    )
    const invalidatedWork = await this.invalidateV7GovernanceWork(
      context,
      current,
      {
        commandDigest,
        failureCode: "ROOT_DELETION_OR_EXPIRY",
        evidence: authority.value.evidence,
        occurredAt: now,
      }
    )
    if (!invalidatedWork.ok) return invalidatedWork
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        state: current.state,
        version: current.version,
        ...v7MalwareClaimCasFence(current),
        intentExpiresAt: { $lte: now },
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "EXPIRY",
        commandDigest,
        publicReasonCode: "UPLOAD_EXPIRED",
        actorType: "system",
        evidence: authority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({ uploadId, version: committed.value.version })
      : committed
  }

  async rejectUpload(
    context: TransactionalRepositoryContext,
    command: RejectUploadCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    assertTransactionalRepositoryContext(context)
    if (
      !safeContext(context) ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "reasonCode",
      ]) ||
      !positiveVersion(command.expectedUploadVersion) ||
      !SAFE_TOKEN_PATTERN.test(command.reasonCode)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload rejection command is invalid"
      )
    }
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload rejection command is invalid"
      )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      ownerUserId: context.actorUserId,
      version: command.expectedUploadVersion,
      state: {
        $in: [
          "INTENT_CREATED",
          "OBJECT_RECEIVED",
          "QUARANTINED",
          "SCAN_PENDING",
          "SCANNING",
          "SCAN_ERROR",
          "SCAN_CLEAN",
          "MODERATION_PENDING",
        ],
      },
      deletionState: "active",
      deletedAt: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload rejection root changed"
      )
    }
    const current = currentResult.value
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "APPROVAL"
    )
    if (!authority.ok) return authority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      authority.value,
      "APPROVAL"
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    const commandDigest = digestUploadLifecycleCommand({
      operation: "REJECT",
      uploadId,
      expectedUploadVersion: current.version,
      state: current.state,
      reasonCode: command.reasonCode,
    })
    const currentScanAttempt =
      !isRootV7(current) && current.currentScanAttempt?.status === "ACTIVE"
        ? Object.freeze({
            ...current.currentScanAttempt,
            status: "ERROR" as const,
            startedAt: new Date(current.currentScanAttempt.startedAt.getTime()),
            leaseExpiresAt: new Date(
              current.currentScanAttempt.leaseExpiresAt.getTime()
            ),
          })
        : current.currentScanAttempt
    const malwareClaimInvalidation =
      archiveActiveV7MalwareClaimForRootInvalidation(current, now)
    if (!malwareClaimInvalidation.ok) return malwareClaimInvalidation
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        ...(malwareClaimInvalidation.value ?? {}),
        ...applyUploadRetentionEvent(current, "REJECTED", now),
        state: "REJECTED",
        version: current.version + 1,
        currentScanAttempt:
          malwareClaimInvalidation.value === null ? currentScanAttempt : null,
        publicReasonCode: "UPLOAD_REJECTED",
        updatedAt: now,
      })
    )
    const invalidatedWork = await this.invalidateV7GovernanceWork(
      context,
      current,
      {
        commandDigest,
        failureCode: "ROOT_REJECTED",
        evidence: authority.value.evidence,
        occurredAt: now,
      }
    )
    if (!invalidatedWork.ok) return invalidatedWork
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        state: current.state,
        version: current.version,
        ...v7MalwareClaimCasFence(current),
        deletionState: "active",
        deletedAt: null,
      } as Filter<UploadDocument>,
      {
        kind: "REJECTION",
        commandDigest,
        publicReasonCode: "UPLOAD_REJECTED",
        actorType: "user",
        evidence: authority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({ uploadId, version: committed.value.version })
      : committed
  }

  async beginUploadDeletion(
    context: TransactionalRepositoryContext,
    command: VersionedUploadCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    assertTransactionalRepositoryContext(context)
    if (
      !safeContext(context) ||
      !exactObject(command, ["uploadId", "expectedUploadVersion"]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload deletion command is invalid"
      )
    }
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload deletion command is invalid"
      )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      version: command.expectedUploadVersion,
      state: { $in: ["FINALIZED", "REJECTED", "EXPIRED"] },
      deletionState: "active",
      deletedAt: null,
      deletionReceiptId: null,
      deletionReceiptDigest: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload deletion root changed"
      )
    }
    const current = currentResult.value
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY"
    )
    if (!authority.ok) return authority
    const references = await this.loadReferenceTruth(context, current)
    const holds = await this.loadHoldTruth(context, current)
    if (!references.ok) return references
    if (!holds.ok) return holds
    if (references.value.active.length > 0 || holds.value.active.length > 0) {
      return repositoryFailure("STATE_CONFLICT", "Upload deletion is blocked")
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY"
    )
    if (!finalAuthority.ok) return finalAuthority
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "DELETION_ELIGIBILITY"
    )
    if (!authorityFence.ok) return authorityFence
    const now = safeNow()
    if (!now)
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    if (!rootDeletionEligible(current, now)) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload is not deletion eligible"
      )
    }
    const commandDigest = digestUploadDeletionCommand({
      operation: "BEGIN",
      actorUserId: context.actorUserId,
      uploadId,
      expectedUploadVersion: current.version,
      state: current.state,
      sourceManifestDigest: current.sourceManifest?.manifestDigest ?? null,
      targetSetDigest: current.targetSet.targetSetDigest,
      referenceEpoch: current.referenceEpoch,
      activeReferenceSetDigest: current.activeReferenceSetDigest,
      holdEpoch: current.holdEpoch,
      activeHoldSetDigest: current.activeHoldSetDigest,
      retentionPolicyDigest: current.retention.retentionPolicyDigest,
    })
    const malwareClaimInvalidation =
      archiveActiveV7MalwareClaimForRootInvalidation(current, now)
    if (!malwareClaimInvalidation.ok) return malwareClaimInvalidation
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        ...(malwareClaimInvalidation.value ?? {}),
        state: "DELETION_PENDING",
        version: current.version + 1,
        publicReasonCode: "UPLOAD_REMOVED",
        updatedAt: now,
        retention: Object.freeze({
          ...current.retention,
          deletionState: "deletion_pending",
        }),
      })
    )
    const invalidatedWork = await this.invalidateV7GovernanceWork(
      context,
      current,
      {
        commandDigest,
        failureCode: "ROOT_DELETION_OR_EXPIRY",
        evidence: finalAuthority.value.evidence,
        occurredAt: now,
      }
    )
    if (!invalidatedWork.ok) return invalidatedWork
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        state: current.state,
        version: current.version,
        ...v7MalwareClaimCasFence(current),
        ...(current.sourceManifest
          ? {
              "sourceManifest.manifestDigest":
                current.sourceManifest.manifestDigest,
            }
          : { sourceManifest: null }),
        "targetSet.targetSetDigest": current.targetSet.targetSetDigest,
        referenceEpoch: current.referenceEpoch,
        activeReferenceCount: 0,
        activeReferenceSetDigest: current.activeReferenceSetDigest,
        holdEpoch: current.holdEpoch,
        activeHoldCount: 0,
        activeHoldSetDigest: current.activeHoldSetDigest,
        retentionPolicyDigest: current.retention.retentionPolicyDigest,
        deletionState: "active",
        deletedAt: null,
        deletionReceiptId: null,
        deletionReceiptDigest: null,
      } as Filter<UploadDocument>,
      {
        kind: "DELETION_BEGIN",
        commandDigest,
        publicReasonCode: "UPLOAD_REMOVED",
        actorType: "system",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({ uploadId, version: committed.value.version })
      : committed
  }

  private buildCleanupPlan(
    upload: UploadRecord,
    references: ReferenceTruth
  ): UploadCleanupPlan {
    const targets = Object.freeze([
      ...(upload.sourceManifest
        ? [
            Object.freeze({
              manifestDigest: upload.sourceManifest.manifestDigest,
              role: "SOURCE" as const,
              variant: null,
              storageProvider: upload.sourceManifest.storageProvider,
              bucketCode: upload.sourceManifest.bucketCode,
              objectKey: upload.sourceManifest.objectKey,
              objectVersion: upload.sourceManifest.objectVersion,
            }),
          ]
        : []),
      ...upload.targetSet.targets.map((target) =>
        Object.freeze({
          manifestDigest: target.manifestDigest,
          role: target.role,
          variant: target.variant,
          storageProvider: target.storageProvider,
          bucketCode: target.bucketCode,
          objectKey: target.objectKey,
          objectVersion: target.objectVersion,
        })
      ),
    ])
    const cacheTargets = Object.freeze(
      upload.targetSet.targets
        .filter((target) => target.role === "PUBLIC_DERIVATIVE")
        .map((target) =>
          Object.freeze({
            manifestDigest: target.manifestDigest,
            variant: target.variant,
            storageProvider: target.storageProvider,
            bucketCode: "public_derivative" as const,
            objectKey: target.objectKey,
            objectVersion: target.objectVersion,
          })
        )
    )
    const deliveryReferences = Object.freeze(
      references.records.map((reference) =>
        Object.freeze({
          referenceId: reference.referenceId,
          referenceType: reference.referenceType,
          resourceType: reference.resourceType,
          resourceId: reference.resourceId,
          resourceVersion: reference.resourceVersion,
          state: reference.state,
          version: reference.version,
        })
      )
    )
    const facts = Object.freeze({
      uploadId: upload.uploadId,
      rootVersion: upload.version,
      sourceManifestDigest: upload.sourceManifest?.manifestDigest ?? null,
      targetSetDigest: upload.targetSet.targetSetDigest,
      targets,
      cacheTargets,
      deliveryReferences,
      referenceEpoch: upload.referenceEpoch,
      activeReferenceCount: 0 as const,
      activeReferenceSetDigest: upload.activeReferenceSetDigest,
      holdEpoch: upload.holdEpoch,
      activeHoldCount: 0 as const,
      activeHoldSetDigest: upload.activeHoldSetDigest,
      governanceEpoch: upload.governanceEpoch,
      retentionPolicyDigest: upload.retention.retentionPolicyDigest,
    })
    return Object.freeze({
      ...facts,
      planDigest: digestUploadDeletionPlan(facts),
    })
  }

  private cleanupResultMatchesPlan(
    upload: UploadRecord,
    plan: UploadCleanupPlan,
    result: UploadCleanupResult | null
  ): result is UploadCleanupResult {
    if (
      !result ||
      !exactObject(result, [
        "planDigest",
        "adapterId",
        "adapterVersion",
        "objectOutcomes",
        "cacheCleanup",
        "deliveryReferenceCleanup",
        "completionEvidenceDigest",
      ]) ||
      result.planDigest !== plan.planDigest ||
      !SAFE_TOKEN_PATTERN.test(result.adapterId) ||
      !SAFE_TOKEN_PATTERN.test(result.adapterVersion) ||
      !isSha256Digest(result.completionEvidenceDigest) ||
      !exactDenseArray(result.objectOutcomes) ||
      result.objectOutcomes.length !== plan.targets.length ||
      !exactObject(result.cacheCleanup, ["outcome", "evidenceDigest"]) ||
      !["DELETED", "VERIFIED_ABSENT", "NOT_APPLICABLE_BY_LIVE_ROOT"].includes(
        result.cacheCleanup.outcome
      ) ||
      !isSha256Digest(result.cacheCleanup.evidenceDigest) ||
      !exactObject(result.deliveryReferenceCleanup, [
        "outcome",
        "evidenceDigest",
      ]) ||
      !["DELETED", "VERIFIED_ABSENT", "NOT_APPLICABLE_BY_LIVE_ROOT"].includes(
        result.deliveryReferenceCleanup.outcome
      ) ||
      !isSha256Digest(result.deliveryReferenceCleanup.evidenceDigest)
    ) {
      return false
    }
    const outcomesMatch = result.objectOutcomes.every((outcome, index) => {
      const expected = plan.targets[index]
      return (
        expected !== undefined &&
        exactObject(outcome, [
          "manifestDigest",
          "role",
          "variant",
          "outcome",
          "evidenceDigest",
        ]) &&
        outcome.manifestDigest === expected.manifestDigest &&
        outcome.role === expected.role &&
        outcome.variant === expected.variant &&
        ["DELETED", "VERIFIED_ABSENT"].includes(outcome.outcome) &&
        isSha256Digest(outcome.evidenceDigest)
      )
    })
    if (!outcomesMatch) return false
    const cacheApplicable = plan.cacheTargets.length > 0
    const deliveryCleanupApplicable = uploadHasDeliverableObjectLineage(upload)
    return (
      (cacheApplicable
        ? result.cacheCleanup.outcome !== "NOT_APPLICABLE_BY_LIVE_ROOT"
        : result.cacheCleanup.outcome === "NOT_APPLICABLE_BY_LIVE_ROOT") &&
      (deliveryCleanupApplicable
        ? result.deliveryReferenceCleanup.outcome !==
          "NOT_APPLICABLE_BY_LIVE_ROOT"
        : result.deliveryReferenceCleanup.outcome ===
          "NOT_APPLICABLE_BY_LIVE_ROOT") &&
      (upload.sourceManifest !== null ||
        (result.objectOutcomes.length === 0 &&
          result.cacheCleanup.outcome === "NOT_APPLICABLE_BY_LIVE_ROOT" &&
          result.deliveryReferenceCleanup.outcome ===
            "NOT_APPLICABLE_BY_LIVE_ROOT"))
    )
  }

  async prepareUploadDeletion(
    context: RepositoryContext,
    command: CompleteUploadDeletionCommand
  ): Promise<RepositoryResult<UploadDeletionPreparationResult>> {
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "deletionOperationId",
        "idempotencyKey",
      ]) ||
      !positiveVersion(command.expectedUploadVersion) ||
      !validIdempotencyKey(command.idempotencyKey)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload deletion command is invalid"
      )
    }
    let uploadId: string
    let deletionOperationId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      deletionOperationId = parseLowercaseUuid(
        command.deletionOperationId,
        "Upload deletion operation"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload deletion command is invalid"
      )
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `deletion:${uploadId}`,
      command.idempotencyKey
    )
    const commandDigest = digestUploadDeletionCommand({
      operation: "COMPLETE",
      actorUserId: actor,
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      deletionOperationId,
    })
    try {
      const replayDocument = await this.receipts().findOne(
        { uploadId, idempotencyKeyDigest },
        { projection: UPLOAD_DELETION_RECEIPT_PROJECTION }
      )
      if (replayDocument) {
        const replay = mapUploadDeletionReceiptDocumentToRecord(replayDocument)
        return replay.commandDigest === commandDigest
          ? repositorySuccess(
              Object.freeze({
                kind: "REPLAY" as const,
                result: Object.freeze({
                  receiptId: replay.receiptId,
                  uploadVersion: replay.resultRootVersion,
                }),
              })
            )
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload deletion idempotency conflict"
            )
      }
    } catch (error) {
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload deletion replay is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload deletion replay unavailable")
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      version: command.expectedUploadVersion,
      state: "DELETION_PENDING",
      deletionState: "deletion_pending",
      deletedAt: null,
      deletionReceiptId: null,
      deletionReceiptDigest: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload deletion root changed"
      )
    }
    const current = currentResult.value
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY"
    )
    if (!authority.ok) return authority
    const references = await this.loadReferenceTruth(context, current)
    const holds = await this.loadHoldTruth(context, current)
    if (!references.ok) return references
    if (!holds.ok) return holds
    if (references.value.active.length > 0 || holds.value.active.length > 0) {
      return repositoryFailure("STATE_CONFLICT", "Upload deletion is blocked")
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY"
    )
    if (!finalAuthority.ok) return finalAuthority
    const eligibilityNow = safeNow()
    if (!eligibilityNow || !rootDeletionEligible(current, eligibilityNow)) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload is not deletion eligible"
      )
    }
    const plan = this.buildCleanupPlan(current, references.value)
    const capability = Object.freeze(
      Object.create(null) as Record<never, never>
    )
    deletionPreparations.set(
      capability,
      Object.freeze({
        uploadId,
        idempotencyKeyDigest,
        commandDigest,
        plan,
      })
    )
    return repositorySuccess(
      Object.freeze({ kind: "CLEANUP" as const, capability, plan })
    )
  }

  async completeUploadDeletion(
    context: TransactionalRepositoryContext,
    command: CompleteUploadDeletionCommand,
    preparation: UploadDeletionPreparation,
    cleanupResult: UploadCleanupResult | null
  ): Promise<RepositoryResult<UploadDeletionResult>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, [
        "uploadId",
        "expectedUploadVersion",
        "deletionOperationId",
        "idempotencyKey",
      ]) ||
      !positiveVersion(command.expectedUploadVersion) ||
      !validIdempotencyKey(command.idempotencyKey)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload deletion command is invalid"
      )
    }
    let uploadId: string
    let deletionOperationId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
      deletionOperationId = parseLowercaseUuid(
        command.deletionOperationId,
        "Upload deletion operation"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload deletion command is invalid"
      )
    }
    const idempotencyKeyDigest = digestUploadIdempotencyKey(
      `deletion:${uploadId}`,
      command.idempotencyKey
    )
    const commandDigest = digestUploadDeletionCommand({
      operation: "COMPLETE",
      actorUserId: actor,
      uploadId,
      expectedUploadVersion: command.expectedUploadVersion,
      deletionOperationId,
    })
    const prepared = deletionPreparations.get(preparation)
    if (
      !prepared ||
      prepared.uploadId !== uploadId ||
      prepared.idempotencyKeyDigest !== idempotencyKeyDigest ||
      prepared.commandDigest !== commandDigest
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload deletion preparation is invalid"
      )
    }
    try {
      const replayDocument = await this.receipts().findOne(
        { uploadId, idempotencyKeyDigest },
        {
          projection: UPLOAD_DELETION_RECEIPT_PROJECTION,
          session: context.session,
        }
      )
      if (replayDocument) {
        const replay = mapUploadDeletionReceiptDocumentToRecord(replayDocument)
        return replay.commandDigest === commandDigest
          ? repositorySuccess({
              receiptId: replay.receiptId,
              uploadVersion: replay.resultRootVersion,
            })
          : repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Upload deletion idempotency conflict"
            )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "VALIDATION_FAILED",
            "Upload deletion replay is invalid"
          )
        : repositoryFailure("UNAVAILABLE", "Upload deletion replay unavailable")
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      version: command.expectedUploadVersion,
      state: "DELETION_PENDING",
      deletionState: "deletion_pending",
      deletedAt: null,
      deletionReceiptId: null,
      deletionReceiptDigest: null,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    if (!currentResult.value) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload deletion root changed"
      )
    }
    const current = currentResult.value
    const authority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY"
    )
    if (!authority.ok) return authority
    const references = await this.loadReferenceTruth(context, current)
    const holds = await this.loadHoldTruth(context, current)
    if (!references.ok) return references
    if (!holds.ok) return holds
    if (references.value.active.length > 0 || holds.value.active.length > 0) {
      return repositoryFailure("STATE_CONFLICT", "Upload deletion is blocked")
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "DELETION_ELIGIBILITY"
    )
    if (!finalAuthority.ok) return finalAuthority
    const eligibilityNow = safeNow()
    if (!eligibilityNow || !rootDeletionEligible(current, eligibilityNow)) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload is not deletion eligible"
      )
    }
    const plan = this.buildCleanupPlan(current, references.value)
    if (
      plan.planDigest !== prepared.plan.planDigest ||
      !this.cleanupResultMatchesPlan(current, plan, cleanupResult)
    ) {
      return repositoryFailure("FEATURE_INACTIVE", "Upload cleanup unavailable")
    }
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "DELETION_ELIGIBILITY"
    )
    if (!authorityFence.ok) return authorityFence
    const completedAt = safeNow()
    if (!completedAt || !rootDeletionEligible(current, completedAt)) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload deletion authority expired"
      )
    }
    const purgeAfterMs =
      completedAt.getTime() + current.retention.rootPurgeDelayMs
    if (!Number.isSafeInteger(purgeAfterMs)) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload purge policy is invalid"
      )
    }
    const receiptId = randomUUID()
    const noSourceProofDigest = current.sourceManifest
      ? null
      : digestUploadNoSourceProof({
          uploadId,
          rootVersion: current.version,
          targetSetDigest: current.targetSet.targetSetDigest,
          targetCount: current.targetSet.targetCount,
        })
    const receiptFacts = Object.freeze({
      receiptId,
      uploadId,
      deletionOperationId,
      rootVersion: current.version,
      sourceManifestDigest: current.sourceManifest?.manifestDigest ?? null,
      noSourceProofDigest,
      targetSetDigest: current.targetSet.targetSetDigest,
      targetCount: current.targetSet.targetCount,
      objectOutcomes: Object.freeze(
        cleanupResult.objectOutcomes.map((outcome) =>
          Object.freeze({ ...outcome })
        )
      ) as readonly UploadDeletionObjectOutcome[],
      cacheCleanup: Object.freeze({ ...cleanupResult.cacheCleanup }),
      deliveryReferenceCleanup: Object.freeze({
        ...cleanupResult.deliveryReferenceCleanup,
      }),
      referenceEpoch: current.referenceEpoch,
      activeReferenceCount: 0 as const,
      activeReferenceSetDigest: current.activeReferenceSetDigest,
      holdEpoch: current.holdEpoch,
      activeHoldCount: 0 as const,
      activeHoldSetDigest: current.activeHoldSetDigest,
      governanceEpoch: current.governanceEpoch,
      retentionClass: current.retention.retentionClass,
      retentionPolicyVersion: current.retention.retentionPolicyVersion,
      retentionPolicyDigest: current.retention.retentionPolicyDigest,
      cleanupAdapterId: cleanupResult.adapterId,
      cleanupAdapterVersion: cleanupResult.adapterVersion,
      completionEvidenceDigest: cleanupResult.completionEvidenceDigest,
      completedAt: new Date(completedAt.getTime()),
      idempotencyKeyDigest,
      commandDigest,
      resultRootVersion: current.version + 1,
    })
    const receipt: UploadDeletionReceipt = Object.freeze({
      ...receiptFacts,
      receiptDigest: digestUploadDeletionReceipt(receiptFacts),
    })
    let receiptDocument: UploadDeletionReceiptDocument
    try {
      receiptDocument = mapUploadDeletionReceiptToDocument(receipt)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload deletion receipt is invalid"
      )
    }
    try {
      const inserted = await this.receipts().insertOne(receiptDocument, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Upload deletion receipt is uncertain"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (!isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "UNAVAILABLE",
          "Upload deletion receipt unavailable"
        )
      }
      return repositoryFailure("UNAVAILABLE", REPLAY_RACE_FAILURE_MESSAGE)
    }
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        state: "DELETED",
        version: current.version + 1,
        deletionReceiptId: receipt.receiptId,
        deletionReceiptDigest: receipt.receiptDigest,
        publicReasonCode: "UPLOAD_REMOVED",
        updatedAt: completedAt,
        retention: Object.freeze({
          ...current.retention,
          deletionState: "deleted",
          deletedAt: new Date(completedAt.getTime()),
          purgeAfter: new Date(purgeAfterMs),
          purgeEligibleAt: null,
        }),
      })
    )
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        state: "DELETION_PENDING",
        version: current.version,
        ...(current.sourceManifest
          ? {
              "sourceManifest.manifestDigest":
                current.sourceManifest.manifestDigest,
            }
          : { sourceManifest: null }),
        "targetSet.targetSetDigest": current.targetSet.targetSetDigest,
        "targetSet.targetCount": current.targetSet.targetCount,
        referenceEpoch: current.referenceEpoch,
        activeReferenceCount: 0,
        activeReferenceSetDigest: current.activeReferenceSetDigest,
        holdEpoch: current.holdEpoch,
        activeHoldCount: 0,
        activeHoldSetDigest: current.activeHoldSetDigest,
        governanceEpoch: current.governanceEpoch,
        retentionPolicyDigest: current.retention.retentionPolicyDigest,
        deletionState: "deletion_pending",
        deletedAt: null,
        purgeAfter: null,
        purgeEligibleAt: null,
        deletionReceiptId: null,
        deletionReceiptDigest: null,
      } as Filter<UploadDocument>,
      {
        kind: "DELETION_COMPLETE",
        commandDigest,
        publicReasonCode: "UPLOAD_REMOVED",
        actorType: "system",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({
          receiptId,
          uploadVersion: committed.value.version,
        })
      : committed
  }

  async markUploadPurgeEligible(
    context: TransactionalRepositoryContext,
    command: VersionedUploadCommand
  ): Promise<RepositoryResult<{ uploadId: string; version: number }>> {
    assertTransactionalRepositoryContext(context)
    const actor = safeContext(context)
    if (
      !actor ||
      !exactObject(command, ["uploadId", "expectedUploadVersion"]) ||
      !positiveVersion(command.expectedUploadVersion)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload purge eligibility command is invalid"
      )
    }
    let uploadId: string
    try {
      uploadId = parseLowercaseUuid(command.uploadId, "Upload id")
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload purge eligibility command is invalid"
      )
    }
    const currentResult = await this.readRoot(context, {
      _id: uploadId,
      ownerUserId: actor,
      state: "DELETED",
      version: command.expectedUploadVersion,
      deletionState: "deleted",
      deletedAt: { $type: "date" },
      purgeAfter: { $type: "date" },
      purgeEligibleAt: null,
      deletionReceiptId: { $type: "string" },
      deletionReceiptDigest: { $type: "string" },
      activeReferenceCount: 0,
      activeHoldCount: 0,
    } as Filter<UploadDocument>)
    if (!currentResult.ok) return currentResult
    const current = currentResult.value
    if (
      !current ||
      current.retention.purgeAfter === null ||
      current.retention.purgeEligibleAt !== null
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Upload purge eligibility root changed"
      )
    }
    const references = await this.loadReferenceTruth(context, current)
    if (!references.ok) return references
    const holds = await this.loadHoldTruth(context, current)
    if (!holds.ok) return holds
    if (references.value.active.length > 0 || holds.value.active.length > 0) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload purge eligibility is blocked"
      )
    }
    let receipt: UploadDeletionReceipt
    try {
      const receiptDocument = await this.receipts().findOne(
        {
          _id: current.deletionReceiptId!,
          uploadId,
        },
        {
          projection: UPLOAD_DELETION_RECEIPT_PROJECTION,
          session: context.session,
        }
      )
      if (!receiptDocument) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload deletion receipt is unavailable"
        )
      }
      receipt = mapUploadDeletionReceiptDocumentToRecord(receiptDocument)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return error instanceof PersistenceDocumentError
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Upload deletion receipt is invalid"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Upload deletion receipt unavailable"
          )
    }
    if (
      receipt.receiptId !== current.deletionReceiptId ||
      receipt.receiptDigest !== current.deletionReceiptDigest ||
      receipt.uploadId !== uploadId ||
      receipt.resultRootVersion !== current.version ||
      receipt.sourceManifestDigest !==
        (current.sourceManifest?.manifestDigest ?? null) ||
      receipt.targetSetDigest !== current.targetSet.targetSetDigest ||
      receipt.targetCount !== current.targetSet.targetCount ||
      receipt.referenceEpoch !== current.referenceEpoch ||
      receipt.activeReferenceCount !== 0 ||
      receipt.activeReferenceSetDigest !== current.activeReferenceSetDigest ||
      receipt.holdEpoch !== current.holdEpoch ||
      receipt.activeHoldCount !== 0 ||
      receipt.activeHoldSetDigest !== current.activeHoldSetDigest ||
      receipt.governanceEpoch !== current.governanceEpoch ||
      receipt.retentionClass !== current.retention.retentionClass ||
      receipt.retentionPolicyVersion !==
        current.retention.retentionPolicyVersion ||
      receipt.retentionPolicyDigest !==
        current.retention.retentionPolicyDigest ||
      receipt.completedAt.getTime() !== current.retention.deletedAt!.getTime()
    ) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload deletion receipt does not match the root"
      )
    }
    const finalAuthority = await this.resolveCurrentAuthority(
      context,
      current,
      "PURGE_ELIGIBILITY"
    )
    if (!finalAuthority.ok) return finalAuthority
    const now = safeNow()
    if (!now) {
      return repositoryFailure("UNAVAILABLE", "Upload clock unavailable")
    }
    if (now.getTime() < current.retention.purgeAfter.getTime()) {
      return repositoryFailure(
        "STATE_CONFLICT",
        "Upload purge deadline has not elapsed"
      )
    }
    const authorityFence = await this.fenceCurrentAuthority(
      context,
      finalAuthority.value,
      "PURGE_ELIGIBILITY"
    )
    if (!authorityFence.ok) return authorityFence
    const commandDigest = digestUploadLifecycleCommand({
      operation: "PURGE_ELIGIBILITY",
      actorUserId: actor,
      uploadId,
      expectedUploadVersion: current.version,
      state: current.state,
      deletedAt: current.retention.deletedAt!.toISOString(),
      deletionReceiptId: current.deletionReceiptId,
      deletionReceiptDigest: current.deletionReceiptDigest,
      sourceManifestDigest: current.sourceManifest?.manifestDigest ?? null,
      targetSetDigest: current.targetSet.targetSetDigest,
      targetCount: current.targetSet.targetCount,
      purgeAfter: current.retention.purgeAfter.toISOString(),
      retentionClass: current.retention.retentionClass,
      retentionPolicyVersion: current.retention.retentionPolicyVersion,
      retentionPolicyDigest: current.retention.retentionPolicyDigest,
      retentionAuthorityEpoch: current.retention.retentionAuthorityEpoch,
      retentionPeriodMs: current.retention.retentionPeriodMs,
      rootPurgeDelayMs: current.retention.rootPurgeDelayMs,
      referenceEpoch: current.referenceEpoch,
      activeReferenceCount: 0,
      activeReferenceSetDigest: current.activeReferenceSetDigest,
      holdEpoch: current.holdEpoch,
      activeHoldCount: 0,
      activeHoldSetDigest: current.activeHoldSetDigest,
      governanceEpoch: current.governanceEpoch,
    })
    const next: UploadRecord = immutableDates(
      Object.freeze({
        ...current,
        version: current.version + 1,
        updatedAt: now,
        retention: Object.freeze({
          ...current.retention,
          purgeEligibleAt: new Date(now.getTime()),
        }),
      })
    )
    const committed = await this.updateRootWithAudit(
      context,
      current,
      next,
      {
        _id: uploadId,
        ownerUserId: current.ownerUserId,
        state: "DELETED",
        version: current.version,
        parentVersion: current.parentVersion,
        parentAuthorityDigest: current.parentAuthorityDigest,
        purposePolicyDigest: current.purposePolicyDigest,
        ...(current.sourceManifest
          ? {
              "sourceManifest.manifestDigest":
                current.sourceManifest.manifestDigest,
            }
          : { sourceManifest: null }),
        "targetSet.targetSetDigest": current.targetSet.targetSetDigest,
        "targetSet.targetCount": current.targetSet.targetCount,
        governanceEpoch: current.governanceEpoch,
        retentionPolicyDigest: current.retention.retentionPolicyDigest,
        retentionClass: current.retention.retentionClass,
        retentionPolicyVersion: current.retention.retentionPolicyVersion,
        retentionAuthorityEpoch: current.retention.retentionAuthorityEpoch,
        retentionPeriodMs: current.retention.retentionPeriodMs,
        rootPurgeDelayMs: current.retention.rootPurgeDelayMs,
        referenceEpoch: current.referenceEpoch,
        activeReferenceCount: 0,
        activeReferenceSetDigest: current.activeReferenceSetDigest,
        holdEpoch: current.holdEpoch,
        activeHoldCount: 0,
        activeHoldSetDigest: current.activeHoldSetDigest,
        deletionState: "deleted",
        deletedAt: current.retention.deletedAt,
        purgeAfter: current.retention.purgeAfter,
        purgeEligibleAt: null,
        deletionReceiptId: current.deletionReceiptId,
        deletionReceiptDigest: current.deletionReceiptDigest,
      } as Filter<UploadDocument>,
      {
        kind: "PURGE_ELIGIBILITY",
        commandDigest,
        publicReasonCode: "UPLOAD_REMOVED",
        actorType: "system",
        evidence: finalAuthority.value.evidence,
      }
    )
    return committed.ok
      ? repositorySuccess({ uploadId, version: committed.value.version })
      : committed
  }
}

type GovernanceAtomicAuditSet = Readonly<{
  root?: UploadAuditEventDocument
  additionalRoots?: readonly UploadAuditEventDocument[]
  work?: readonly UploadGovernanceWorkAuditEventDocumentV1[]
}>

export type AtomicServiceMediaMalwareClaimCommand = Readonly<{
  command: ClaimServiceMediaMalwareScanCommand
  audit: UploadAuditEventDocument
}>

export type AtomicServiceMediaGovernanceWorkClaimCommand = Readonly<{
  command: DurableClaimGovernanceWorkInput
  audit: UploadGovernanceWorkAuditEventDocumentV1
}>

export type AtomicServiceMediaMalwareReclaimCommand = Readonly<{
  command: ReclaimExpiredServiceMediaMalwareScanCommand
  audit: UploadAuditEventDocument
}>

export type AtomicServiceMediaGovernanceWorkReclaimCommand = Readonly<{
  command: ReclaimGovernanceWorkInput
  audit: UploadGovernanceWorkAuditEventDocumentV1
}>

export type AtomicServiceMediaMalwareResultCommand = Readonly<{
  command: CommitServiceMediaMalwareResultCommand
  nextWork?: Readonly<{
    input: DurableEnqueueGovernanceWorkInput
    enqueuedAt: Date
    audit: UploadGovernanceWorkAuditEventDocumentV1
    rootAudit: UploadAuditEventDocument
  }>
  rootAudit: UploadAuditEventDocument
}>

export type AtomicServiceMediaGovernanceWorkResultCommand = Readonly<{
  workResult: SubmitGovernanceWorkResultInput
  rootDecision?: CommitServiceMediaGovernanceWorkDecisionCommand
  rootSecurityFence?: RejectServiceMediaDerivativeSecurityFenceCommand
  nextWork?: Readonly<{
    input: DurableEnqueueGovernanceWorkInput
    enqueuedAt: Date
    audit: UploadGovernanceWorkAuditEventDocumentV1
  }>
  workAudit: UploadGovernanceWorkAuditEventDocumentV1
  rootAudit?: UploadAuditEventDocument
}>

export type AtomicServiceMediaGovernanceApprovalCommand = Readonly<{
  command: ApproveServiceMediaGovernanceCommand
  purposePolicy: UploadPurposePolicy
  successfulWorkIds: readonly [string, string, string]
  derivativeWork: DurableEnqueueGovernanceWorkInput
  rootAudit: UploadAuditEventDocument
  derivativeWorkAudit: UploadGovernanceWorkAuditEventDocumentV1
}>

export type AtomicServiceMediaDerivativeStageCommand = Readonly<{
  work: MutateLeasedGovernanceWorkInput
  target: UploadTargetObjectManifestV2
  reconciliationOutcome: NonNullable<
    UploadGovernanceWorkAuditEventDocumentV1["reconciliationOutcome"]
  >
  authorityMode: ServiceMediaExecutionAuthorityMode
  decoderFingerprintDigest: string
  authorizedTarget: AuthorizedR2DerivativeTargetV1 | null
  audit: UploadGovernanceWorkAuditEventDocumentV1
}>

export type AtomicServiceMediaFinalizationCommand = Readonly<{
  root: FinalizeServiceMediaGovernanceCommand
  work: FinalizeGovernanceWorkTargetSetInput
  rootAudit: UploadAuditEventDocument
  workAudit: UploadGovernanceWorkAuditEventDocumentV1
}>

type AtomicMalwareClaimResult = Readonly<{
  root: UploadRecordV7
  claim: UploadMalwareClaimReceiptV1
}>

type AtomicMalwareResult = Readonly<{
  root: UploadRecordV7
  nextWork: UploadGovernanceWorkRecordV1 | null
  decisionId: string | null
}>

type AtomicWorkResult = Readonly<{
  root: UploadRecordV7 | null
  work: UploadGovernanceWorkRecordV1
  nextWork: UploadGovernanceWorkRecordV1 | null
  decisionId: string | null
}>

function rootAuditMatchesMutation(
  event: UploadAuditEventDocument,
  before: UploadRecordV7,
  after: UploadRecordV7,
  context: TransactionalSystemWorkerRepositoryContext,
  expected: Readonly<{
    actionCode: UploadAuditEventDocument["actionCode"]
    publicReasonCode: string
  }>
): boolean {
  return (
    event.targetType === "upload" &&
    event.targetId === after.uploadId &&
    event.ownerUserId === after.ownerUserId &&
    event.actorType === "system" &&
    event.actorId === null &&
    event.requestId === context.requestId &&
    event.correlationId === context.correlationId &&
    event.commandDigest === context.commandDigest &&
    event.actionCode === expected.actionCode &&
    event.publicReasonCode === expected.publicReasonCode &&
    event.purpose === after.purpose &&
    event.beforeState === before.state &&
    event.afterState === after.state &&
    event.beforeVersion === before.version &&
    event.afterVersion === after.version &&
    event.sourceManifestDigest ===
      (after.sourceManifest?.manifestDigest ?? null) &&
    event.targetSetDigest === after.targetSet.targetSetDigest &&
    event.governanceEpoch === after.governanceEpoch &&
    event.referenceEpoch === after.referenceEpoch &&
    event.activeReferenceCount === after.activeReferenceCount &&
    event.holdEpoch === after.holdEpoch &&
    event.activeHoldCount === after.activeHoldCount &&
    event.deletionReceiptDigest === after.deletionReceiptDigest &&
    event.occurredAt.getTime() === after.updatedAt.getTime()
  )
}

function workAuditMatchesMutation(
  event: UploadGovernanceWorkAuditEventDocumentV1,
  before: UploadGovernanceWorkRecordV1 | null,
  after: UploadGovernanceWorkRecordV1,
  context: TransactionalSystemWorkerRepositoryContext,
  expected: Readonly<{
    ownerUserId: InternalUserId
    actionCode: UploadGovernanceWorkAuditEventDocumentV1["actionCode"]
    rootVersion: number
    governanceEpoch: number
    normalizedEvidenceDigest: string | null
    derivativeTarget?: Readonly<{
      target: UploadTargetObjectManifestV2
      reconciliationOutcome: NonNullable<
        UploadGovernanceWorkAuditEventDocumentV1["reconciliationOutcome"]
      >
    }>
  }>
): boolean {
  const lastAttempt = after.attempts.at(-1)
  const activeClaim = after.activeLease
  const attemptNumber =
    activeClaim?.attemptNumber ?? lastAttempt?.claim.attemptNumber ?? null
  const claimReceiptDigest =
    activeClaim?.claimReceiptDigest ??
    lastAttempt?.claim.claimReceiptDigest ??
    null
  const target = expected.derivativeTarget?.target
  return (
    event.workId === after.workId &&
    event.uploadId === after.uploadId &&
    event.ownerUserId === expected.ownerUserId &&
    event.requestId === context.requestId &&
    event.correlationId === context.correlationId &&
    event.commandDigest === context.commandDigest &&
    event.actionCode === expected.actionCode &&
    event.stage === after.stage &&
    event.providerCode === after.providerCode &&
    event.beforeStatus === (before?.status ?? null) &&
    event.afterStatus === after.status &&
    event.beforeWorkVersion === (before?.version ?? null) &&
    event.afterWorkVersion === after.version &&
    event.rootVersion === expected.rootVersion &&
    event.governanceEpoch === expected.governanceEpoch &&
    event.sourceManifestDigest === after.sourceManifestDigest &&
    event.policyDigest === after.policyDigest &&
    event.attemptNumber === attemptNumber &&
    event.claimReceiptDigest === claimReceiptDigest &&
    event.normalizedEvidenceDigest === expected.normalizedEvidenceDigest &&
    event.technicalVariant === (target?.variant ?? null) &&
    event.targetMaximumWidth === (target?.targetMaximumWidth ?? null) &&
    event.targetManifestDigest === (target?.manifestDigest ?? null) &&
    event.immutableObjectProofDigest ===
      (target?.immutableObjectProof.proofDigest ?? null) &&
    event.reconciliationOutcome ===
      (expected.derivativeTarget?.reconciliationOutcome ?? null) &&
    event.occurredAt.getTime() === after.updatedAt.getTime()
  )
}

function workResultAuditAction(
  status: UploadGovernanceWorkRecordV1["status"]
): UploadGovernanceWorkAuditEventDocumentV1["actionCode"] | null {
  switch (status) {
    case "SUCCEEDED":
      return "upload.governance_work.succeeded"
    case "POLICY_REJECTED":
      return "upload.governance_work.policy_rejected"
    case "BLOCKED":
      return "upload.governance_work.blocked"
    case "EXHAUSTED":
      return "upload.governance_work.exhausted"
    case "RETRY_WAIT":
      return "upload.governance_work.retry_scheduled"
    default:
      return null
  }
}

function sourceManifestsMatch(
  left: UploadRecordV7["sourceManifest"],
  right: UploadRecordV7["sourceManifest"]
): boolean {
  if (left === null || right === null) return left === right
  return (
    left.schemaVersion === right.schemaVersion &&
    left.manifestId === right.manifestId &&
    left.manifestDigest === right.manifestDigest &&
    left.storageProvider === right.storageProvider &&
    left.bucketCode === right.bucketCode &&
    left.objectKey === right.objectKey &&
    left.objectVersion === right.objectVersion &&
    left.checksumAlgorithm === right.checksumAlgorithm &&
    left.checksumDigest === right.checksumDigest &&
    left.actualSizeBytes === right.actualSizeBytes &&
    left.detectedMimeType === right.detectedMimeType &&
    left.bindingPolicyId === right.bindingPolicyId &&
    left.bindingPolicyVersion === right.bindingPolicyVersion &&
    left.boundAtIso === right.boundAtIso
  )
}

function malwareAttemptReceiptsMatch(
  left: UploadMalwareAttemptReceiptV1,
  right: UploadMalwareAttemptReceiptV1
): boolean {
  return (
    left.schemaVersion === right.schemaVersion &&
    malwareClaimReceiptsMatch(left.claim, right.claim) &&
    left.result === right.result &&
    left.failureClass === right.failureClass &&
    left.failureDisposition === right.failureDisposition &&
    left.failureCode === right.failureCode &&
    left.normalizedEvidenceDigest === right.normalizedEvidenceDigest &&
    left.acceptedDecisionId === right.acceptedDecisionId &&
    left.finishedAt.getTime() === right.finishedAt.getTime() &&
    left.attemptReceiptDigest === right.attemptReceiptDigest
  )
}

function uploadDecisionsMatch(
  actual: UploadDecision,
  expected: UploadDecision
): boolean {
  return (
    actual.decisionId === expected.decisionId &&
    actual.uploadId === expected.uploadId &&
    actual.sourceManifestDigest === expected.sourceManifestDigest &&
    actual.decisionType === expected.decisionType &&
    actual.decisionSource === expected.decisionSource &&
    actual.result === expected.result &&
    actual.publicReasonCode === expected.publicReasonCode &&
    actual.internalReasonCode === expected.internalReasonCode &&
    actual.providerCode === expected.providerCode &&
    actual.providerEventDigest === expected.providerEventDigest &&
    actual.policyId === expected.policyId &&
    actual.policyVersion === expected.policyVersion &&
    actual.scanAttemptId === expected.scanAttemptId &&
    actual.scanLeaseId === expected.scanLeaseId &&
    actual.requestId === expected.requestId &&
    actual.correlationId === expected.correlationId &&
    actual.evidenceRef === expected.evidenceRef &&
    actual.idempotencyKeyDigest === expected.idempotencyKeyDigest &&
    actual.commandDigest === expected.commandDigest &&
    actual.expectedUploadVersion === expected.expectedUploadVersion &&
    actual.acceptedOrder === expected.acceptedOrder &&
    actual.acceptedUploadVersion === expected.acceptedUploadVersion &&
    actual.governanceEpoch === expected.governanceEpoch &&
    actual.createdAt.getTime() === expected.createdAt.getTime() &&
    actual.normalizedEvidenceDigest === expected.normalizedEvidenceDigest &&
    actual.normalizedEvidence?.kind === expected.normalizedEvidence?.kind &&
    actual.normalizedEvidence?.evidence.evidenceDigest ===
      expected.normalizedEvidence?.evidence.evidenceDigest
  )
}

function malwareRootMatchesAtomicResult(
  current: PersistedUploadRecord | null,
  expected: UploadRecordV7,
  command: CommitServiceMediaMalwareResultCommand
): current is UploadRecordV7 {
  if (!rootMatchesAtomicResult(current, expected)) return false
  const currentLast = current.scanAttemptReceipts.at(-1)
  const expectedLast = expected.scanAttemptReceipts.at(-1)
  const currentRetention = current.retention
  const expectedRetention = expected.retention
  return (
    expectedLast !== undefined &&
    currentLast !== undefined &&
    malwareAttemptReceiptsMatch(expectedLast, command.attemptReceipt) &&
    malwareAttemptReceiptsMatch(currentLast, command.attemptReceipt) &&
    current.scanAttemptReceipts.length ===
      expected.scanAttemptReceipts.length &&
    current.scanAttemptReceipts.every((receipt, index) => {
      const expectedReceipt = expected.scanAttemptReceipts[index]
      return (
        expectedReceipt !== undefined &&
        malwareAttemptReceiptsMatch(receipt, expectedReceipt)
      )
    }) &&
    current.ownerUserId === expected.ownerUserId &&
    current.purpose === expected.purpose &&
    sourceManifestsMatch(current.sourceManifest, expected.sourceManifest) &&
    current.scanAttemptNumber === expected.scanAttemptNumber &&
    current.currentScanAttempt === null &&
    expected.currentScanAttempt === null &&
    nullableDatesMatch(current.nextAttemptAt, expected.nextAttemptAt) &&
    current.publicReasonCode === expected.publicReasonCode &&
    current.referenceEpoch === expected.referenceEpoch &&
    current.activeReferenceCount === expected.activeReferenceCount &&
    current.activeReferenceSetDigest === expected.activeReferenceSetDigest &&
    current.holdEpoch === expected.holdEpoch &&
    current.activeHoldCount === expected.activeHoldCount &&
    current.activeHoldSetDigest === expected.activeHoldSetDigest &&
    current.deletionReceiptId === expected.deletionReceiptId &&
    current.deletionReceiptDigest === expected.deletionReceiptDigest &&
    currentRetention.deletionState === expectedRetention.deletionState &&
    nullableDatesMatch(
      currentRetention.deletedAt,
      expectedRetention.deletedAt
    ) &&
    currentRetention.retentionClass === expectedRetention.retentionClass &&
    currentRetention.retentionPolicyVersion ===
      expectedRetention.retentionPolicyVersion &&
    currentRetention.retentionPolicyDigest ===
      expectedRetention.retentionPolicyDigest &&
    currentRetention.retentionAuthorityEpoch ===
      expectedRetention.retentionAuthorityEpoch &&
    currentRetention.retentionPeriodMs ===
      expectedRetention.retentionPeriodMs &&
    currentRetention.rootPurgeDelayMs === expectedRetention.rootPurgeDelayMs &&
    nullableDatesMatch(
      currentRetention.purgeAfter,
      expectedRetention.purgeAfter
    ) &&
    nullableDatesMatch(
      currentRetention.purgeEligibleAt,
      expectedRetention.purgeEligibleAt
    ) &&
    nullableDatesMatch(current.expiredAt, expected.expiredAt) &&
    nullableDatesMatch(current.firstRejectedAt, expected.firstRejectedAt) &&
    nullableDatesMatch(
      current.byteDeletionEligibleAt,
      expected.byteDeletionEligibleAt
    ) &&
    current.updatedAt.getTime() === expected.updatedAt.getTime()
  )
}

function rootMatchesAtomicResult(
  current: PersistedUploadRecord | null,
  expected: UploadRecordV7
): current is UploadRecordV7 {
  return (
    current !== null &&
    isRootV7(current) &&
    current.uploadId === expected.uploadId &&
    current.version === expected.version &&
    current.state === expected.state &&
    current.governanceEpoch === expected.governanceEpoch &&
    current.acceptedOrderWatermark === expected.acceptedOrderWatermark &&
    current.effectiveDecisionCount === expected.effectiveDecisionCount &&
    current.effectiveDecisionSetDigest ===
      expected.effectiveDecisionSetDigest &&
    current.governanceSealStatus === expected.governanceSealStatus &&
    current.governanceSeal?.sealDigest ===
      expected.governanceSeal?.sealDigest &&
    current.targetSet.targetSetDigest === expected.targetSet.targetSetDigest &&
    current.currentScanAttempt?.claimReceiptDigest ===
      expected.currentScanAttempt?.claimReceiptDigest
  )
}

function workMatchesAtomicResult(
  current: UploadGovernanceWorkRecordV1 | null,
  expected: UploadGovernanceWorkRecordV1
): current is UploadGovernanceWorkRecordV1 {
  return (
    current !== null &&
    current.workId === expected.workId &&
    current.version === expected.version &&
    current.status === expected.status &&
    current.activeLease?.claimReceiptDigest ===
      expected.activeLease?.claimReceiptDigest &&
    current.attempts.length === expected.attempts.length &&
    current.attempts.at(-1)?.attemptReceiptDigest ===
      expected.attempts.at(-1)?.attemptReceiptDigest &&
    current.stagedTargetDisposition === expected.stagedTargetDisposition &&
    current.stagedTargets.length === expected.stagedTargets.length &&
    current.stagedTargets.every(
      (target, index) =>
        target.manifestDigest === expected.stagedTargets[index]?.manifestDigest
    )
  )
}

function expectedGovernanceSuccessor(
  stage: UploadGovernanceWorkStage
): "IMAGE_SAFETY" | "CONTENT_MODERATION" | null {
  return stage === "MEDIA_INTEGRITY"
    ? "IMAGE_SAFETY"
    : stage === "IMAGE_SAFETY"
      ? "CONTENT_MODERATION"
      : null
}

function enqueueMatchesCommittedRoot(
  input: DurableEnqueueGovernanceWorkInput,
  root: UploadRecordV7,
  expectedStage: UploadGovernanceWorkStage,
  expectedPolicy?: Readonly<{
    providerCode: string
    policyId: string
    policyVersion: string
    policyDigest: string
  }>
): boolean {
  const source = root.sourceManifest
  return (
    source !== null &&
    input.stage === expectedStage &&
    input.uploadId === root.uploadId &&
    input.rootVersionAtEnqueue === root.version &&
    input.governanceEpochAtEnqueue === root.governanceEpoch &&
    input.sourceManifestDigest === source.manifestDigest &&
    input.sourceObjectVersion === source.objectVersion &&
    input.sourceSha256 === source.checksumDigest &&
    input.sourceSizeBytes === source.actualSizeBytes &&
    (expectedPolicy === undefined ||
      (input.providerCode === expectedPolicy.providerCode &&
        input.policyId === expectedPolicy.policyId &&
        input.policyVersion === expectedPolicy.policyVersion &&
        input.policyDigest === expectedPolicy.policyDigest))
  )
}

function trustedMediaIntegrityEnqueuePolicy(
  mode: ServiceMediaExecutionAuthorityMode
): Readonly<{
  providerCode: string
  policyId: string
  policyVersion: string
  policyDigest: string
}> | null {
  const providerCode = governanceWorkProviderCodeForStage(
    "MEDIA_INTEGRITY",
    mode
  )
  return providerCode
    ? Object.freeze({
        providerCode,
        policyId: SERVICE_MEDIA_INTEGRITY_POLICY_ID,
        policyVersion: SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
        policyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
      })
    : null
}

/**
 * Concrete, runtime-unwired Mongo composition for P3.2D. Every mutating method
 * owns one required short system-worker transaction. Provider, image, source,
 * and storage operations are deliberately absent from this type.
 */
export class ServiceMediaGovernanceMongoRepositories {
  constructor(
    private readonly root: UploadRepository,
    private readonly work: ReturnType<
      typeof createDurableUploadGovernanceWorkRepository
    >,
    private readonly audit: UploadGovernanceWorkAuditRepository,
    private readonly transactions: RequiredSystemWorkerTransactionRunner
  ) {}

  private async auditsExist(
    context: TransactionalSystemWorkerRepositoryContext,
    audits: GovernanceAtomicAuditSet
  ): Promise<RepositoryResult<boolean>> {
    const rootAudits = Object.freeze([
      ...(audits.root ? [audits.root] : []),
      ...(audits.additionalRoots ?? []),
    ])
    for (const event of rootAudits) {
      const found = await this.audit.findRootAuditBySourceEvent(context, {
        sourceEventDigest: event.sourceEventDigest,
      })
      if (!found.ok) return found
      if (found.value?._id !== event._id) return repositorySuccess(false)
    }
    for (const event of audits.work ?? []) {
      const found = await this.audit.findBySourceEvent(context, {
        sourceSystem: event.sourceSystem,
        sourceEventDigest: event.sourceEventDigest,
      })
      if (!found.ok) return found
      if (found.value?._id !== event._id) return repositorySuccess(false)
    }
    return repositorySuccess(true)
  }

  private async decisionExists(
    context: TransactionalSystemWorkerRepositoryContext,
    root: UploadRecordV7 | null,
    decisionId: string | null,
    acceptedPair?: Readonly<{
      rootVersion: number
      governanceEpoch: number
    }>,
    expectedDecision?: UploadDecision | null
  ): Promise<RepositoryResult<boolean>> {
    if (decisionId === null) {
      return repositorySuccess(expectedDecision == null)
    }
    if (root === null) return repositorySuccess(false)
    const decisions = await this.root.readSystemGovernanceDecisions(
      context,
      root.uploadId
    )
    if (!decisions.ok) return decisions
    const decision = decisions.value.find(
      (candidate) => candidate.decisionId === decisionId
    )
    return repositorySuccess(
      decision !== undefined &&
        decision.requestId === context.requestId &&
        decision.correlationId === context.correlationId &&
        decision.commandDigest === context.commandDigest &&
        (expectedDecision === undefined ||
          (expectedDecision !== null &&
            uploadDecisionsMatch(decision, expectedDecision))) &&
        decision.acceptedUploadVersion ===
          (acceptedPair?.rootVersion ?? root.version) &&
        decision.governanceEpoch ===
          (acceptedPair?.governanceEpoch ?? root.governanceEpoch)
    )
  }

  private async execute<T>(
    context: SystemWorkerRepositoryContext,
    run: (
      context: TransactionalSystemWorkerRepositoryContext
    ) => Promise<RepositoryResult<T>>,
    reconcile: (
      context: TransactionalSystemWorkerRepositoryContext,
      expected: T
    ) => Promise<RepositoryResult<boolean>>
  ): Promise<RequiredTransactionOutcome<T>> {
    let expected: T | undefined
    const outcome = await this.transactions(context, async (transaction) => {
      const result = await run(transaction)
      if (result.ok) expected = result.value
      return result
    })
    if (outcome.ok || outcome.code !== "UNKNOWN_COMMIT_RESULT") return outcome
    if (expected === undefined) return outcome
    const recovered = await this.transactions(context, (transaction) =>
      reconcile(transaction, expected as T)
    )
    return recovered.ok && recovered.value
      ? Object.freeze({ ok: true as const, value: expected })
      : outcome
  }

  claimMalware(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaMalwareClaimCommand
  ): Promise<RequiredTransactionOutcome<AtomicMalwareClaimResult>> {
    return this.execute(
      context,
      async (transaction) => {
        const before = await this.root.readSystemUploadRoot(
          transaction,
          input.command.uploadId
        )
        if (!before.ok) return before
        if (!before.value || !isRootV7(before.value)) {
          return repositoryFailure("NOT_FOUND", "Upload root not found")
        }
        const claimed = await this.root.claimServiceMediaMalwareScan(
          transaction,
          input.command
        )
        if (!claimed.ok) return claimed
        if (
          !rootAuditMatchesMutation(
            input.audit,
            before.value,
            claimed.value.root,
            transaction,
            Object.freeze({
              actionCode: "upload.scan.started",
              publicReasonCode: "UPLOAD_PENDING",
            })
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Upload malware claim audit is invalid"
          )
        }
        const audited = await this.audit.appendRootAudit(
          transaction,
          input.audit
        )
        return audited.ok ? repositorySuccess(claimed.value) : audited
      },
      async (transaction, expected) => {
        const root = await this.root.readSystemUploadRoot(
          transaction,
          expected.root.uploadId
        )
        if (!root.ok) return root
        const audits = await this.auditsExist(transaction, {
          root: input.audit,
        })
        return audits.ok
          ? repositorySuccess(
              audits.value && rootMatchesAtomicResult(root.value, expected.root)
            )
          : audits
      }
    )
  }

  claimWork(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaGovernanceWorkClaimCommand
  ): Promise<RequiredTransactionOutcome<UploadGovernanceWorkRecordV1>> {
    return this.execute(
      context,
      async (transaction) => {
        const before = await this.work.getById(
          transaction,
          input.command.workId
        )
        if (!before.ok) return before
        if (!before.value) {
          return repositoryFailure("NOT_FOUND", "Governance work not found")
        }
        const root = await this.root.readSystemUploadRoot(
          transaction,
          before.value.uploadId
        )
        if (!root.ok) return root
        if (!root.value || !isRootV7(root.value)) {
          return repositoryFailure("NOT_FOUND", "Upload root not found")
        }
        const claimed = await this.work.claim(transaction, input.command)
        if (!claimed.ok) return claimed
        if (
          !workAuditMatchesMutation(
            input.audit,
            before.value,
            claimed.value,
            transaction,
            Object.freeze({
              ownerUserId: root.value.ownerUserId,
              actionCode: "upload.governance_work.claimed",
              rootVersion: root.value.version,
              governanceEpoch: root.value.governanceEpoch,
              normalizedEvidenceDigest: null,
            })
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Governance work claim audit is invalid"
          )
        }
        const audited = await this.audit.append(transaction, input.audit)
        return audited.ok ? claimed : audited
      },
      async (transaction, expected) => {
        const work = await this.work.getById(transaction, expected.workId)
        if (!work.ok) return work
        const audits = await this.auditsExist(transaction, {
          work: [input.audit],
        })
        return audits.ok
          ? repositorySuccess(
              audits.value && workMatchesAtomicResult(work.value, expected)
            )
          : audits
      }
    )
  }

  reclaimMalware(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaMalwareReclaimCommand
  ): Promise<RequiredTransactionOutcome<UploadRecordV7>> {
    return this.execute(
      context,
      async (transaction) => {
        const before = await this.root.readSystemUploadRoot(
          transaction,
          input.command.uploadId
        )
        if (!before.ok) return before
        if (!before.value || !isRootV7(before.value)) {
          return repositoryFailure("NOT_FOUND", "Upload root not found")
        }
        const reclaimed = await this.root.reclaimExpiredServiceMediaMalwareScan(
          transaction,
          input.command
        )
        if (!reclaimed.ok) return reclaimed
        if (
          !rootAuditMatchesMutation(
            input.audit,
            before.value,
            reclaimed.value,
            transaction,
            Object.freeze({
              actionCode: "upload.scan.lease.reclaimed",
              publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
            })
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Upload malware reclaim audit is invalid"
          )
        }
        const audited = await this.audit.appendRootAudit(
          transaction,
          input.audit
        )
        return audited.ok ? reclaimed : audited
      },
      async (transaction, expected) => {
        const root = await this.root.readSystemUploadRoot(
          transaction,
          expected.uploadId
        )
        if (!root.ok) return root
        const audits = await this.auditsExist(transaction, {
          root: input.audit,
        })
        return audits.ok
          ? repositorySuccess(
              audits.value && rootMatchesAtomicResult(root.value, expected)
            )
          : audits
      }
    )
  }

  reclaimWork(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaGovernanceWorkReclaimCommand
  ): Promise<RequiredTransactionOutcome<UploadGovernanceWorkRecordV1>> {
    return this.execute(
      context,
      async (transaction) => {
        const before = await this.work.getById(
          transaction,
          input.command.workId
        )
        if (!before.ok) return before
        if (!before.value) {
          return repositoryFailure("NOT_FOUND", "Governance work not found")
        }
        const root = await this.root.readSystemUploadRoot(
          transaction,
          before.value.uploadId
        )
        if (!root.ok) return root
        if (!root.value || !isRootV7(root.value)) {
          return repositoryFailure("NOT_FOUND", "Upload root not found")
        }
        const reclaimed = await this.work.reclaimExpiredLease(
          transaction,
          input.command
        )
        if (!reclaimed.ok) return reclaimed
        if (
          !workAuditMatchesMutation(
            input.audit,
            before.value,
            reclaimed.value,
            transaction,
            Object.freeze({
              ownerUserId: root.value.ownerUserId,
              actionCode: "upload.governance_work.lease_reclaimed",
              rootVersion: root.value.version,
              governanceEpoch: root.value.governanceEpoch,
              normalizedEvidenceDigest: null,
            })
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Governance work reclaim audit is invalid"
          )
        }
        const audited = await this.audit.append(transaction, input.audit)
        return audited.ok ? reclaimed : audited
      },
      async (transaction, expected) => {
        const work = await this.work.getById(transaction, expected.workId)
        if (!work.ok) return work
        const audits = await this.auditsExist(transaction, {
          work: [input.audit],
        })
        return audits.ok
          ? repositorySuccess(
              audits.value && workMatchesAtomicResult(work.value, expected)
            )
          : audits
      }
    )
  }

  commitMalwareResult(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaMalwareResultCommand
  ): Promise<RequiredTransactionOutcome<AtomicMalwareResult>> {
    return this.execute(
      context,
      async (transaction) => {
        const before = await this.root.readSystemUploadRoot(
          transaction,
          input.command.uploadId
        )
        if (!before.ok) return before
        if (!before.value || !isRootV7(before.value)) {
          return repositoryFailure("NOT_FOUND", "Upload root not found")
        }
        const malwareAuthorityMode = before.value.currentScanAttempt
          ? trustedMalwareProviderMode(before.value.currentScanAttempt)
          : null
        const committed = await this.root.commitServiceMediaMalwareResult(
          transaction,
          input.command
        )
        if (!committed.ok) return committed
        const decisionRoot = committed.value.root
        const requiresIntegrityWork =
          decisionRoot.state === "SCAN_CLEAN" &&
          decisionRoot.effectiveDecisionCount === 1 &&
          committed.value.decisionId !== null
        if (
          requiresIntegrityWork !== (input.nextWork !== undefined) ||
          (decisionRoot.state === "SCAN_CLEAN" && !requiresIntegrityWork) ||
          !rootAuditMatchesMutation(
            input.rootAudit,
            before.value,
            decisionRoot,
            transaction,
            Object.freeze({
              actionCode: "upload.scan.result.accepted",
              publicReasonCode:
                decisionRoot.publicReasonCode ?? "UPLOAD_PENDING",
            })
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Malware result successor composition is invalid"
          )
        }
        let finalRoot = decisionRoot
        let nextWork: UploadGovernanceWorkRecordV1 | null = null
        if (input.nextWork) {
          const integrityPolicy = malwareAuthorityMode
            ? trustedMediaIntegrityEnqueuePolicy(malwareAuthorityMode)
            : null
          const queued = await this.root.queueServiceMediaIntegrityWork(
            transaction,
            Object.freeze({
              uploadId: decisionRoot.uploadId,
              expectedRootVersion: decisionRoot.version,
              expectedGovernanceEpoch: decisionRoot.governanceEpoch,
              expectedMalwareDecisionId: committed.value.decisionId!,
              queuedAt: input.nextWork.enqueuedAt,
            })
          )
          if (!queued.ok) return queued
          if (
            !integrityPolicy ||
            !enqueueMatchesCommittedRoot(
              input.nextWork.input,
              queued.value,
              "MEDIA_INTEGRITY",
              integrityPolicy
            ) ||
            !rootAuditMatchesMutation(
              input.nextWork.rootAudit,
              decisionRoot,
              queued.value,
              transaction,
              Object.freeze({
                actionCode: "upload.scan.queued",
                publicReasonCode: "UPLOAD_PENDING",
              })
            )
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Malware result successor composition is invalid"
            )
          }
          const enqueued = await this.work.enqueue(
            transaction,
            input.nextWork.input,
            input.nextWork.enqueuedAt
          )
          if (!enqueued.ok) return enqueued
          if (
            !workAuditMatchesMutation(
              input.nextWork.audit,
              null,
              enqueued.value,
              transaction,
              Object.freeze({
                ownerUserId: queued.value.ownerUserId,
                actionCode: "upload.governance_work.enqueued",
                rootVersion: queued.value.version,
                governanceEpoch: queued.value.governanceEpoch,
                normalizedEvidenceDigest: null,
              })
            )
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Governance work enqueue audit is invalid"
            )
          }
          finalRoot = queued.value
          nextWork = enqueued.value
        }
        const auditedRoot = await this.audit.appendRootAudit(
          transaction,
          input.rootAudit
        )
        if (!auditedRoot.ok) return auditedRoot
        if (input.nextWork) {
          const auditedQueueRoot = await this.audit.appendRootAudit(
            transaction,
            input.nextWork.rootAudit
          )
          if (!auditedQueueRoot.ok) return auditedQueueRoot
          const auditedWork = await this.audit.append(
            transaction,
            input.nextWork.audit
          )
          if (!auditedWork.ok) return auditedWork
        }
        return repositorySuccess(
          Object.freeze({
            root: finalRoot,
            nextWork,
            decisionId: committed.value.decisionId,
          })
        )
      },
      async (transaction, expected) => {
        const root = await this.root.readSystemUploadRoot(
          transaction,
          expected.root!.uploadId
        )
        if (!root.ok) return root
        const work = expected.nextWork
          ? await this.work.getById(transaction, expected.nextWork.workId)
          : repositorySuccess(null)
        if (!work.ok) return work
        const decision = await this.decisionExists(
          transaction,
          expected.root,
          expected.decisionId,
          Object.freeze({
            rootVersion: input.rootAudit.afterVersion,
            governanceEpoch: input.rootAudit.governanceEpoch,
          }),
          input.command.acceptedDecision
        )
        if (!decision.ok) return decision
        const audits = await this.auditsExist(transaction, {
          root: input.rootAudit,
          additionalRoots: input.nextWork ? [input.nextWork.rootAudit] : [],
          work: input.nextWork ? [input.nextWork.audit] : [],
        })
        return audits.ok
          ? repositorySuccess(
              audits.value &&
                decision.value &&
                malwareRootMatchesAtomicResult(
                  root.value,
                  expected.root!,
                  input.command
                ) &&
                (expected.nextWork === null ||
                  workMatchesAtomicResult(work.value, expected.nextWork))
            )
          : audits
      }
    )
  }

  commitWorkResult(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaGovernanceWorkResultCommand
  ): Promise<RequiredTransactionOutcome<AtomicWorkResult>> {
    return this.execute(
      context,
      async (transaction) => {
        const beforeWork = await this.work.getById(
          transaction,
          input.workResult.workId
        )
        if (!beforeWork.ok) return beforeWork
        if (!beforeWork.value) {
          return repositoryFailure("NOT_FOUND", "Governance work not found")
        }
        const beforeRoot = await this.root.readSystemUploadRoot(
          transaction,
          beforeWork.value.uploadId
        )
        if (!beforeRoot.ok) return beforeRoot
        if (!beforeRoot.value || !isRootV7(beforeRoot.value)) {
          return repositoryFailure("NOT_FOUND", "Upload root not found")
        }
        const derivativeFailure = beforeWork.value.stage === "DERIVATIVES"
        const derivativeTerminalRejection =
          derivativeFailure &&
          ((input.workResult.result === "POLICY_REJECTED" &&
            input.workResult.failureDisposition === "TERMINAL_REJECT") ||
            (input.workResult.result === "TERMINAL_FAILURE" &&
              input.workResult.failureDisposition ===
                "TERMINAL_SECURITY_FENCE"))
        if (derivativeFailure && input.workResult.result === "SAFE") {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Derivative completion requires the finalization composition"
          )
        }
        const work = await this.work.submitResult(transaction, input.workResult)
        if (!work.ok) return work
        const expectedDecisionResult =
          input.workResult.result === "SAFE"
            ? "SAFE"
            : input.workResult.result === "POLICY_REJECTED"
              ? "REJECTED"
              : "ERROR"
        const requiresRootDecision =
          !derivativeFailure &&
          input.workResult.normalizedEvidenceDigest != null
        const requiresRootSecurityFence = derivativeTerminalRejection
        const expectedSuccessor = expectedGovernanceSuccessor(
          beforeWork.value.stage
        )
        const requiresSuccessor =
          input.workResult.result === "SAFE" && expectedSuccessor !== null
        if (
          requiresRootDecision !== (input.rootDecision !== undefined) ||
          requiresRootSecurityFence !==
            (input.rootSecurityFence !== undefined) ||
          requiresSuccessor !== (input.nextWork !== undefined) ||
          (derivativeFailure &&
            (input.rootDecision !== undefined ||
              input.nextWork !== undefined ||
              input.workResult.normalizedEvidenceDigest != null)) ||
          (!derivativeTerminalRejection &&
            input.rootSecurityFence !== undefined) ||
          (input.rootDecision !== undefined &&
            input.rootDecision.acceptedDecision.result !==
              expectedDecisionResult) ||
          input.workAudit.failureClass !==
            (input.workResult.failureClass ?? null) ||
          input.workAudit.failureDisposition !==
            (input.workResult.failureDisposition ?? null) ||
          input.workAudit.failureCode !==
            (input.workResult.failureCode ?? null) ||
          (derivativeTerminalRejection &&
            (input.rootAudit?.actionCode !== "upload.rejection.recorded" ||
              input.rootAudit.publicReasonCode !== "UPLOAD_REJECTED")) ||
          (input.workResult.result !== "SAFE" && input.nextWork !== undefined)
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Governance result composition is invalid"
          )
        }
        let root: UploadRecordV7 | null = null
        let decisionId: string | null = null
        if (input.rootDecision) {
          if (
            beforeWork.value.activeLease === null ||
            !governanceClaimReceiptsMatch(
              input.rootDecision.claim,
              beforeWork.value.activeLease
            ) ||
            input.rootDecision.claim.claimReceiptDigest !==
              input.workResult.claimReceiptDigest ||
            input.rootDecision.acceptedDecision.normalizedEvidenceDigest !==
              (input.workResult.normalizedEvidenceDigest ?? null)
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Governance work decision composition is invalid"
            )
          }
          const committed =
            await this.root.commitServiceMediaGovernanceWorkDecision(
              transaction,
              input.rootDecision
            )
          if (!committed.ok) return committed
          root = committed.value.root
          decisionId = committed.value.decisionId
        } else if (input.rootSecurityFence) {
          if (
            beforeWork.value.activeLease === null ||
            !governanceClaimReceiptsMatch(
              input.rootSecurityFence.claim,
              beforeWork.value.activeLease
            ) ||
            input.rootSecurityFence.claim.claimReceiptDigest !==
              input.workResult.claimReceiptDigest ||
            input.rootSecurityFence.expectedRootVersion !==
              input.workResult.rootVersion ||
            input.rootSecurityFence.expectedGovernanceEpoch !==
              input.workResult.governanceEpoch ||
            input.rootSecurityFence.failure.failureClass !==
              input.workResult.failureClass ||
            input.rootSecurityFence.failure.failureDisposition !==
              input.workResult.failureDisposition ||
            input.rootSecurityFence.failure.failureCode !==
              input.workResult.failureCode ||
            input.rootSecurityFence.committedAt.getTime() !==
              input.workResult.now.getTime()
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Derivative security-fence composition is invalid"
            )
          }
          const rejected =
            await this.root.rejectServiceMediaDerivativeSecurityFence(
              transaction,
              input.rootSecurityFence
            )
          if (!rejected.ok) return rejected
          root = rejected.value
        }
        if (
          input.nextWork !== undefined &&
          (expectedSuccessor === null ||
            root === null ||
            !enqueueMatchesCommittedRoot(
              input.nextWork.input,
              root,
              expectedSuccessor
            ))
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Governance successor composition is invalid"
          )
        }
        let nextWork: UploadGovernanceWorkRecordV1 | null = null
        if (input.nextWork) {
          const enqueued = await this.work.enqueue(
            transaction,
            input.nextWork.input,
            input.nextWork.enqueuedAt
          )
          if (!enqueued.ok) return enqueued
          if (
            !workAuditMatchesMutation(
              input.nextWork.audit,
              null,
              enqueued.value,
              transaction,
              Object.freeze({
                ownerUserId: beforeRoot.value.ownerUserId,
                actionCode: "upload.governance_work.enqueued",
                rootVersion: root!.version,
                governanceEpoch: root!.governanceEpoch,
                normalizedEvidenceDigest: null,
              })
            )
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Governance work enqueue audit is invalid"
            )
          }
          const nextAudit = await this.audit.append(
            transaction,
            input.nextWork.audit
          )
          if (!nextAudit.ok) return nextAudit
          nextWork = enqueued.value
        }
        const resultAuditAction = workResultAuditAction(work.value.status)
        const resultAuditRoot = input.rootDecision ? root : beforeRoot.value
        if (
          resultAuditAction === null ||
          !workAuditMatchesMutation(
            input.workAudit,
            beforeWork.value,
            work.value,
            transaction,
            Object.freeze({
              ownerUserId: beforeRoot.value.ownerUserId,
              actionCode: resultAuditAction,
              rootVersion: resultAuditRoot!.version,
              governanceEpoch: resultAuditRoot!.governanceEpoch,
              normalizedEvidenceDigest:
                input.workResult.normalizedEvidenceDigest ?? null,
            })
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Governance work result audit is invalid"
          )
        }
        const workAudit = await this.audit.append(transaction, input.workAudit)
        if (!workAudit.ok) return workAudit
        if (root !== null) {
          if (
            !input.rootAudit ||
            !rootAuditMatchesMutation(
              input.rootAudit,
              beforeRoot.value,
              root,
              transaction,
              Object.freeze({
                actionCode: input.rootDecision
                  ? "upload.moderation.result.accepted"
                  : "upload.rejection.recorded",
                publicReasonCode: input.rootDecision
                  ? (root.publicReasonCode ?? "UPLOAD_PENDING")
                  : "UPLOAD_REJECTED",
              })
            )
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "Upload governance result audit is invalid"
            )
          }
          const rootAudit = await this.audit.appendRootAudit(
            transaction,
            input.rootAudit
          )
          if (!rootAudit.ok) return rootAudit
        } else if (input.rootAudit) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Unexpected upload root audit"
          )
        }
        return repositorySuccess(
          Object.freeze({ root, work: work.value, nextWork, decisionId })
        )
      },
      async (transaction, expected) => {
        const work = await this.work.getById(transaction, expected.work.workId)
        if (!work.ok) return work
        const root = expected.root
          ? await this.root.readSystemUploadRoot(
              transaction,
              expected.root.uploadId
            )
          : repositorySuccess(null)
        if (!root.ok) return root
        const nextWork = expected.nextWork
          ? await this.work.getById(transaction, expected.nextWork.workId)
          : repositorySuccess(null)
        if (!nextWork.ok) return nextWork
        const decision = await this.decisionExists(
          transaction,
          expected.root,
          expected.decisionId
        )
        if (!decision.ok) return decision
        const audits = await this.auditsExist(transaction, {
          root: input.rootAudit,
          work: [
            input.workAudit,
            ...(input.nextWork ? [input.nextWork.audit] : []),
          ],
        })
        return audits.ok
          ? repositorySuccess(
              audits.value &&
                decision.value &&
                workMatchesAtomicResult(work.value, expected.work) &&
                (expected.root === null ||
                  rootMatchesAtomicResult(root.value, expected.root)) &&
                (expected.nextWork === null ||
                  workMatchesAtomicResult(nextWork.value, expected.nextWork))
            )
          : audits
      }
    )
  }

  approve(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaGovernanceApprovalCommand
  ): Promise<RequiredTransactionOutcome<AtomicWorkResult>> {
    return this.execute(
      context,
      async (transaction) => {
        const loaded = await this.root.readSystemUploadRoot(
          transaction,
          input.command.uploadId
        )
        if (!loaded.ok) return loaded
        if (
          !loaded.value ||
          !isRootV7(loaded.value) ||
          loaded.value.targetSet.schemaVersion !== 1
        ) {
          return repositoryFailure("STATE_CONFLICT", "Upload is not approvable")
        }
        const works: UploadGovernanceWorkRecordV1[] = []
        for (const workId of input.successfulWorkIds) {
          const work = await this.work.getById(transaction, workId)
          if (!work.ok) return work
          if (!work.value) {
            return repositoryFailure("NOT_FOUND", "Governance work not found")
          }
          works.push(work.value)
        }
        const decisions = await this.root.readSystemGovernanceDecisions(
          transaction,
          loaded.value.uploadId
        )
        if (!decisions.ok) return decisions
        const {
          schemaVersion: ignoredSchema,
          scanAttemptReceipts,
          ...rootFacts
        } = loaded.value
        void ignoredSchema
        void scanAttemptReceipts
        const evaluation = evaluateServiceMediaGovernanceForApproval({
          upload: Object.freeze({
            ...rootFacts,
            targetSet: loaded.value.targetSet,
            currentScanAttempt: null,
          }),
          decisions: decisions.value,
          successfulWorks: works,
          purposePolicy: input.purposePolicy,
          sealedAt: input.command.approvedAt,
        })
        if (
          !evaluation.ready ||
          evaluation.capability.seal.sealDigest !==
            input.command.governanceSeal.sealDigest
        ) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Governance approval authority is stale"
          )
        }
        const approved = await this.root.approveServiceMediaGovernance(
          transaction,
          input.command
        )
        if (!approved.ok) return approved
        if (
          !enqueueMatchesCommittedRoot(
            input.derivativeWork,
            approved.value,
            "DERIVATIVES"
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Derivative successor composition is invalid"
          )
        }
        const derivative = await this.work.enqueue(
          transaction,
          input.derivativeWork,
          input.command.approvedAt
        )
        if (!derivative.ok) return derivative
        if (
          !rootAuditMatchesMutation(
            input.rootAudit,
            loaded.value,
            approved.value,
            transaction,
            Object.freeze({
              actionCode: "upload.approval.sealed",
              publicReasonCode: "UPLOAD_APPROVED",
            })
          ) ||
          !workAuditMatchesMutation(
            input.derivativeWorkAudit,
            null,
            derivative.value,
            transaction,
            Object.freeze({
              ownerUserId: loaded.value.ownerUserId,
              actionCode: "upload.governance_work.enqueued",
              rootVersion: approved.value.version,
              governanceEpoch: approved.value.governanceEpoch,
              normalizedEvidenceDigest: null,
            })
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Governance approval audit is invalid"
          )
        }
        const rootAudit = await this.audit.appendRootAudit(
          transaction,
          input.rootAudit
        )
        if (!rootAudit.ok) return rootAudit
        const workAudit = await this.audit.append(
          transaction,
          input.derivativeWorkAudit
        )
        return workAudit.ok
          ? repositorySuccess(
              Object.freeze({
                root: approved.value,
                work: derivative.value,
                nextWork: derivative.value,
                decisionId: null,
              })
            )
          : workAudit
      },
      async (transaction, expected) => {
        const root = await this.root.readSystemUploadRoot(
          transaction,
          expected.root!.uploadId
        )
        if (!root.ok) return root
        const work = await this.work.getById(transaction, expected.work.workId)
        if (!work.ok) return work
        const audits = await this.auditsExist(transaction, {
          root: input.rootAudit,
          work: [input.derivativeWorkAudit],
        })
        return audits.ok
          ? repositorySuccess(
              audits.value &&
                rootMatchesAtomicResult(root.value, expected.root!) &&
                workMatchesAtomicResult(work.value, expected.work)
            )
          : audits
      }
    )
  }

  stageTarget(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaDerivativeStageCommand
  ): Promise<RequiredTransactionOutcome<UploadGovernanceWorkRecordV1>> {
    return this.execute(
      context,
      async (transaction) => {
        const before = await this.work.getById(transaction, input.work.workId)
        if (!before.ok) return before
        if (!before.value) {
          return repositoryFailure("NOT_FOUND", "Governance work not found")
        }
        const loadedRoot = await this.root.readSystemUploadRoot(
          transaction,
          before.value.uploadId
        )
        if (!loadedRoot.ok) return loadedRoot
        const integrityAuthority =
          await this.root.readCurrentServiceMediaIntegrityDecisionAuthority(
            transaction,
            before.value.uploadId
          )
        if (!integrityAuthority.ok) return integrityAuthority
        const currentRoot = loadedRoot.value
        const source = currentRoot?.sourceManifest ?? null
        const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS.find(
          (candidate) =>
            candidate.variant === input.target.variant &&
            candidate.targetMaximumWidth === input.target.targetMaximumWidth
        )
        const targetAuthorityValid =
          currentRoot !== null &&
          isRootV7(currentRoot) &&
          currentRoot.state === "APPROVED" &&
          currentRoot.governanceSeal?.schemaVersion === 3 &&
          currentRoot.governanceSealStatus === "CURRENT" &&
          currentRoot.effectiveDecisionCount === 4 &&
          integrityAuthority.value.effectiveDecisionCount ===
            currentRoot.effectiveDecisionCount &&
          integrityAuthority.value.effectiveDecisionSetDigest ===
            currentRoot.effectiveDecisionSetDigest &&
          integrityAuthority.value.authorityMode === input.authorityMode &&
          integrityAuthority.value.decoderFingerprintDigest ===
            input.decoderFingerprintDigest &&
          before.value.providerCode ===
            SERVICE_MEDIA_GOVERNANCE_WORK_PROVIDER_REGISTRY[input.authorityMode]
              .DERIVATIVES &&
          source !== null &&
          slot !== undefined &&
          (input.authorityMode === "TEST_FAKE"
            ? source.storageProvider === "TEST_FAKE" &&
              input.target.storageProvider === "TEST_FAKE" &&
              input.authorizedTarget === null &&
              validateServiceMediaTargetManifestV2(source, input.target, slot, {
                authorityClass: "TEST_FAKE",
              })
            : source.storageProvider === "R2" &&
              source.bucketCode === "quarantine" &&
              input.target.storageProvider === "R2" &&
              isSha256Digest(input.decoderFingerprintDigest) &&
              authorizedR2TargetMatchesManifest(
                source,
                input.target,
                input.authorizedTarget ?? undefined
              ) &&
              validateServiceMediaTargetManifestV2(source, input.target, slot, {
                authorityClass: "PRODUCTION",
                decoderFingerprintDigest: input.decoderFingerprintDigest,
                storageAuthority: "P3_2C_PRODUCTION_R2",
              }))
        if (!targetAuthorityValid) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Derivative target authority is invalid"
          )
        }
        const staged = await this.work.stageDerivativeTarget(
          transaction,
          input.work,
          input.target
        )
        if (!staged.ok) return staged
        if (
          !workAuditMatchesMutation(
            input.audit,
            before.value,
            staged.value,
            transaction,
            Object.freeze({
              ownerUserId: currentRoot.ownerUserId,
              actionCode: "upload.derivative_target.staged",
              rootVersion: currentRoot.version,
              governanceEpoch: currentRoot.governanceEpoch,
              normalizedEvidenceDigest: null,
              derivativeTarget: Object.freeze({
                target: input.target,
                reconciliationOutcome: input.reconciliationOutcome,
              }),
            })
          )
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Derivative target audit is invalid"
          )
        }
        const audit = await this.audit.append(transaction, input.audit)
        return audit.ok ? staged : audit
      },
      async (transaction, expected) => {
        const work = await this.work.getById(transaction, expected.workId)
        if (!work.ok) return work
        const audits = await this.auditsExist(transaction, {
          work: [input.audit],
        })
        return audits.ok
          ? repositorySuccess(
              audits.value && workMatchesAtomicResult(work.value, expected)
            )
          : audits
      }
    )
  }

  finalize(
    context: SystemWorkerRepositoryContext,
    input: AtomicServiceMediaFinalizationCommand
  ): Promise<RequiredTransactionOutcome<AtomicWorkResult>> {
    return this.execute(
      context,
      async (transaction) => {
        const beforeRoot = await this.root.readSystemUploadRoot(
          transaction,
          input.root.uploadId
        )
        if (!beforeRoot.ok) return beforeRoot
        if (!beforeRoot.value || !isRootV7(beforeRoot.value)) {
          return repositoryFailure("NOT_FOUND", "Upload root not found")
        }
        const beforeWork = await this.work.getById(
          transaction,
          input.work.workId
        )
        if (!beforeWork.ok) return beforeWork
        if (!beforeWork.value) {
          return repositoryFailure("NOT_FOUND", "Governance work not found")
        }
        const integrityAuthority =
          await this.root.readCurrentServiceMediaIntegrityDecisionAuthority(
            transaction,
            beforeRoot.value.uploadId
          )
        if (!integrityAuthority.ok) return integrityAuthority
        if (
          beforeWork.value.uploadId !== beforeRoot.value.uploadId ||
          beforeRoot.value.effectiveDecisionCount !== 4 ||
          integrityAuthority.value.effectiveDecisionCount !==
            beforeRoot.value.effectiveDecisionCount ||
          integrityAuthority.value.effectiveDecisionSetDigest !==
            beforeRoot.value.effectiveDecisionSetDigest ||
          integrityAuthority.value.authorityMode !== input.root.authorityMode ||
          integrityAuthority.value.decoderFingerprintDigest !==
            input.root.decoderFingerprintDigest ||
          beforeWork.value.stagedTargets.length !== 3 ||
          beforeWork.value.stagedTargets.some((target, index) => {
            const candidate = input.root.targetSet.targets[index]
            return (
              candidate === undefined ||
              candidate.variant !== target.variant ||
              candidate.targetMaximumWidth !== target.targetMaximumWidth ||
              candidate.manifestDigest !== target.manifestDigest ||
              candidate.immutableObjectProof.proofDigest !==
                target.immutableObjectProof.proofDigest
            )
          })
        ) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Governance finalization target authority is stale"
          )
        }
        const work = await this.work.finalizeStagedTargetSet(
          transaction,
          input.work
        )
        if (!work.ok) return work
        const root = await this.root.finalizeServiceMediaGovernance(
          transaction,
          input.root
        )
        if (!root.ok) return root
        if (
          !rootAuditMatchesMutation(
            input.rootAudit,
            beforeRoot.value,
            root.value,
            transaction,
            Object.freeze({
              actionCode: "upload.finalization.completed",
              publicReasonCode: "UPLOAD_APPROVED",
            })
          ) ||
          !workAuditMatchesMutation(
            input.workAudit,
            beforeWork.value,
            work.value,
            transaction,
            Object.freeze({
              ownerUserId: beforeRoot.value.ownerUserId,
              actionCode: "upload.derivative_target_set.committed",
              rootVersion: beforeRoot.value.version,
              governanceEpoch: beforeRoot.value.governanceEpoch,
              normalizedEvidenceDigest: null,
            })
          ) ||
          input.workAudit.targetSetDigest !==
            input.root.targetSet.targetSetDigest
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Governance finalization audit is invalid"
          )
        }
        const rootAudit = await this.audit.appendRootAudit(
          transaction,
          input.rootAudit
        )
        if (!rootAudit.ok) return rootAudit
        const workAudit = await this.audit.append(transaction, input.workAudit)
        return workAudit.ok
          ? repositorySuccess(
              Object.freeze({
                root: root.value,
                work: work.value,
                nextWork: null,
                decisionId: null,
              })
            )
          : workAudit
      },
      async (transaction, expected) => {
        const root = await this.root.readSystemUploadRoot(
          transaction,
          expected.root!.uploadId
        )
        if (!root.ok) return root
        const work = await this.work.getById(transaction, expected.work.workId)
        if (!work.ok) return work
        const audits = await this.auditsExist(transaction, {
          root: input.rootAudit,
          work: [input.workAudit],
        })
        return audits.ok
          ? repositorySuccess(
              audits.value &&
                rootMatchesAtomicResult(root.value, expected.root!) &&
                workMatchesAtomicResult(work.value, expected.work)
            )
          : audits
      }
    )
  }
}

export type ServiceMediaGovernanceMongoAuthority = Readonly<{
  mode: ServiceMediaExecutionAuthorityMode
  policyDigests: Readonly<{
    MALWARE_SCAN: string
    IMAGE_SAFETY: string
    CONTENT_MODERATION: string
  }>
}>

type ServiceMediaMongoLoadedState = Readonly<{
  root: UploadRecordV7
  decisions: readonly UploadDecision[]
  works: readonly UploadGovernanceWorkRecordV1[]
}>

type ServiceMediaPersistencePolicy = Readonly<{
  policyId: string
  policyVersion: string
  policyDigest: string
  providerCode: string
}>

type ServiceMediaPersistenceStage = "MALWARE_SCAN" | UploadGovernanceWorkStage

function coordinatorFailureReason(
  outcome: Exclude<RequiredTransactionOutcome<unknown>, { ok: true }>
): ServiceMediaGovernanceStaleReason {
  return outcome.failure?.code === "NOT_FOUND"
    ? "WORK_NOT_FOUND"
    : outcome.failure?.code === "VALIDATION_FAILED"
      ? "POLICY_MISMATCH"
      : "CAS_LOST"
}

function activeServiceMediaStage(
  root: UploadRecordV7,
  decisions: readonly UploadDecision[]
): "MALWARE_SCAN" | UploadGovernanceWorkStage | "APPROVAL" | null {
  if (
    ["QUARANTINED", "SCAN_PENDING", "SCANNING", "SCAN_ERROR"].includes(
      root.state
    )
  ) {
    return "MALWARE_SCAN"
  }
  const effective = effectiveUploadDecisions(decisions)
  const byType = new Map(
    (effective?.effective ?? []).map(
      (decision) => [decision.decisionType, decision] as const
    )
  )
  if (
    root.state === "SCAN_CLEAN" &&
    byType.get("MALWARE_SCAN")?.result === "SAFE"
  ) {
    const result = byType.get("MEDIA_INTEGRITY")?.result ?? null
    return result === null || result === "ERROR" ? "MEDIA_INTEGRITY" : null
  }
  if (root.state === "MODERATION_PENDING") {
    const mediaIntegrity = byType.get("MEDIA_INTEGRITY")?.result ?? null
    if (mediaIntegrity !== "SAFE") {
      return mediaIntegrity === null || mediaIntegrity === "ERROR"
        ? "MEDIA_INTEGRITY"
        : null
    }
    const imageSafety = byType.get("IMAGE_SAFETY")?.result ?? null
    if (imageSafety !== "SAFE") {
      return imageSafety === null || imageSafety === "ERROR"
        ? "IMAGE_SAFETY"
        : null
    }
    const moderation = byType.get("CONTENT_MODERATION")?.result ?? null
    if (moderation !== "SAFE") {
      return moderation === null || moderation === "ERROR"
        ? "CONTENT_MODERATION"
        : null
    }
    return byType.get("MALWARE_SCAN")?.result === "SAFE" ? "APPROVAL" : null
  }
  return root.state === "APPROVED" ? "DERIVATIVES" : null
}

function nullableDatesMatch(left: Date | null, right: Date | null): boolean {
  return left === null
    ? right === null
    : right !== null && left.getTime() === right.getTime()
}

function claimAuthoritiesMatch(
  left: ServiceMediaGovernanceClaimAuthority | null,
  right: ServiceMediaGovernanceClaimAuthority | null
): boolean {
  if (left === null || right === null) return left === right
  return (
    left.uploadId === right.uploadId &&
    left.stage === right.stage &&
    left.authorityMode === right.authorityMode &&
    left.attemptId === right.attemptId &&
    left.expectedRootVersion === right.expectedRootVersion &&
    left.rootVersion === right.rootVersion &&
    left.workId === right.workId &&
    left.expectedWorkVersion === right.expectedWorkVersion &&
    left.workVersion === right.workVersion &&
    left.governanceEpoch === right.governanceEpoch &&
    left.attemptNumber === right.attemptNumber &&
    left.claimReceiptDigest === right.claimReceiptDigest &&
    left.leaseId === right.leaseId &&
    left.workerPrincipalCode === right.workerPrincipalCode &&
    left.leaseOwnerId === right.leaseOwnerId &&
    left.claimedAt.getTime() === right.claimedAt.getTime() &&
    left.leaseExpiresAt.getTime() === right.leaseExpiresAt.getTime() &&
    left.source.manifestDigest === right.source.manifestDigest &&
    left.source.objectVersion === right.source.objectVersion &&
    left.source.sha256 === right.source.sha256 &&
    left.source.sizeBytes === right.source.sizeBytes &&
    left.source.detectedMimeType === right.source.detectedMimeType &&
    left.policyId === right.policyId &&
    left.policyVersion === right.policyVersion &&
    left.policyDigest === right.policyDigest &&
    left.providerCode === right.providerCode
  )
}

function claimSnapshotMismatch(
  expected: ServiceMediaGovernanceSnapshot,
  current: ServiceMediaGovernanceSnapshot
): ServiceMediaGovernanceStaleReason | null {
  if (expected.uploadId !== current.uploadId) return "WORK_ID_MISMATCH"
  if (expected.rootVersion !== current.rootVersion) {
    return "ROOT_VERSION_MISMATCH"
  }
  if (expected.governanceEpoch !== current.governanceEpoch) {
    return "GOVERNANCE_EPOCH_MISMATCH"
  }
  if (expected.rootState !== current.rootState) return "STAGE_MISMATCH"
  if (expected.stage !== current.stage) return "STAGE_MISMATCH"
  if (expected.workId !== current.workId) return "WORK_ID_MISMATCH"
  if (expected.workVersion !== current.workVersion) {
    return "WORK_VERSION_MISMATCH"
  }
  const expectedSource = expected.source
  const currentSource = current.source
  if (
    expectedSource === null ||
    currentSource === null ||
    expectedSource.manifestDigest !== currentSource.manifestDigest ||
    expectedSource.objectVersion !== currentSource.objectVersion ||
    expectedSource.sha256 !== currentSource.sha256 ||
    expectedSource.sizeBytes !== currentSource.sizeBytes ||
    expectedSource.detectedMimeType !== currentSource.detectedMimeType
  ) {
    return "SOURCE_IDENTITY_MISMATCH"
  }
  if (
    expected.authorityMode !== current.authorityMode ||
    expected.policyId !== current.policyId ||
    expected.policyVersion !== current.policyVersion ||
    expected.policyDigest !== current.policyDigest ||
    expected.providerCode !== current.providerCode
  ) {
    return "POLICY_MISMATCH"
  }
  if (
    expected.targetSetDigest !== current.targetSetDigest ||
    expected.fourSafeCurrent !== current.fourSafeCurrent ||
    expected.governanceSealSchemaVersion !==
      current.governanceSealSchemaVersion ||
    expected.inspectionFingerprintDigest !==
      current.inspectionFingerprintDigest ||
    expected.deletionState !== current.deletionState ||
    !nullableDatesMatch(expected.deletedAt, current.deletedAt) ||
    !nullableDatesMatch(expected.expiredAt, current.expiredAt) ||
    expected.holdEpoch !== current.holdEpoch ||
    expected.activeHoldCount !== current.activeHoldCount ||
    expected.activeHoldSetDigest !== current.activeHoldSetDigest
  ) {
    return "ROOT_VERSION_MISMATCH"
  }
  return claimAuthoritiesMatch(expected.claim, current.claim)
    ? null
    : "CLAIM_RECEIPT_MISMATCH"
}

function currentWorkForStage(
  works: readonly UploadGovernanceWorkRecordV1[],
  stage: UploadGovernanceWorkStage
): UploadGovernanceWorkRecordV1 | null {
  const candidates = works
    .filter((work) => work.stage === stage)
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
  return (
    candidates.find((work) => work.status !== "CANCELLED") ??
    candidates[0] ??
    null
  )
}

function sourceAuthority(
  root: UploadRecordV7,
  mode: ServiceMediaExecutionAuthorityMode
) {
  const source = root.sourceManifest
  const detectedMimeType = root.authoritativeMetadata.detectedMimeType
  return source &&
    ((mode === "TEST_FAKE" && source.storageProvider === "TEST_FAKE") ||
      (mode === "PRODUCTION" &&
        source.storageProvider === "R2" &&
        source.bucketCode === "quarantine")) &&
    typeof detectedMimeType === "string" &&
    isServiceMediaAllowedDetectedMime(detectedMimeType)
    ? Object.freeze({
        manifestDigest: source.manifestDigest,
        objectVersion: source.objectVersion,
        sha256: source.checksumDigest,
        sizeBytes: source.actualSizeBytes,
        detectedMimeType,
        privateManifest: source,
      })
    : null
}

function systemClaimAuthority(
  root: UploadRecordV7,
  work: UploadGovernanceWorkRecordV1 | null,
  mode: ServiceMediaExecutionAuthorityMode
): ServiceMediaGovernanceClaimAuthority | null {
  const source = sourceAuthority(root, mode)
  if (!source) return null
  if (work === null) {
    const claim = root.currentScanAttempt
    return claim
      ? Object.freeze({
          uploadId: root.uploadId,
          stage: "MALWARE_SCAN" as const,
          authorityMode: mode,
          attemptId: claim.attemptId,
          expectedRootVersion: claim.expectedRootVersion,
          rootVersion: claim.rootVersionAtClaim,
          workId: null,
          expectedWorkVersion: null,
          workVersion: null,
          governanceEpoch: claim.governanceEpochAtClaim,
          attemptNumber: claim.attemptNumber,
          claimReceiptDigest: claim.claimReceiptDigest,
          leaseId: claim.leaseId,
          workerPrincipalCode: claim.workerPrincipalCode,
          leaseOwnerId: claim.leaseOwnerId,
          claimedAt: claim.claimedAt,
          leaseExpiresAt: claim.leaseExpiresAt,
          source,
          policyId: claim.scanPolicyId,
          policyVersion: claim.scanPolicyVersion,
          policyDigest: claim.scanPolicyDigest,
          providerCode: claim.providerCode,
        })
      : null
  }
  const claim = work.activeLease
  return claim
    ? Object.freeze({
        uploadId: root.uploadId,
        stage: work.stage,
        authorityMode: mode,
        attemptId: claim.attemptId,
        expectedRootVersion: claim.expectedRootVersion,
        rootVersion: claim.rootVersionAtClaim,
        workId: work.workId,
        expectedWorkVersion: claim.expectedWorkVersion,
        workVersion: claim.claimedWorkVersion,
        governanceEpoch: claim.governanceEpochAtClaim,
        attemptNumber: claim.attemptNumber,
        claimReceiptDigest: claim.claimReceiptDigest,
        leaseId: claim.leaseId,
        workerPrincipalCode: claim.workerPrincipalCode,
        leaseOwnerId: claim.leaseOwnerId,
        claimedAt: claim.claimedAt,
        leaseExpiresAt: claim.expiresAt,
        source,
        policyId: claim.policyId,
        policyVersion: claim.policyVersion,
        policyDigest: claim.policyDigest,
        providerCode: claim.providerCode,
      })
    : null
}

function inspectionEvidenceFromDecisions(decisions: readonly UploadDecision[]) {
  const effective = effectiveUploadDecisions(decisions)
  const decision = effective?.effective.find(
    (candidate) => candidate.decisionType === "MEDIA_INTEGRITY"
  )
  return decision?.result === "SAFE" &&
    decision.normalizedEvidence?.kind === "MEDIA_INTEGRITY_SAFE"
    ? decision.normalizedEvidence.evidence
    : null
}

function rootV7AsApprovalRecord(
  root: UploadRecordV7,
  overrides?: Readonly<{
    state: "MODERATION_PENDING"
    version: number
    governanceSeal: null
    governanceSealStatus: "NONE"
  }>
): UploadRecord | null {
  if (root.targetSet.schemaVersion !== 1) return null
  const { schemaVersion: ignoredSchema, scanAttemptReceipts, ...facts } = root
  void ignoredSchema
  void scanAttemptReceipts
  return Object.freeze({
    ...facts,
    ...overrides,
    targetSet: root.targetSet,
    currentScanAttempt: null,
  })
}

function rootAuditForSystemMutation(
  input: Readonly<{
    eventId: string
    kind: UploadAuditMutationKind
    before: UploadRecordV7
    after: UploadRecordV7
    context: SystemWorkerRepositoryContext
    evidence: UploadEvidenceRetentionPolicy
    publicReasonCode: string
    occurredAt: Date
  }>
): UploadAuditEventDocument {
  return deriveUploadAuditDocument(
    {
      eventId: input.eventId,
      kind: input.kind,
      before: input.before as unknown as UploadRecord,
      after: input.after as unknown as UploadRecord,
      commandDigest: input.context.commandDigest,
      publicReasonCode: input.publicReasonCode,
      occurredAt: input.occurredAt,
      actorType: "system",
    },
    {
      requestId: input.context.requestId,
      correlationId: input.context.correlationId,
      actorUserId: input.after.ownerUserId,
    },
    input.evidence
  )
}

function workAuditForSystemMutation(
  input: Readonly<{
    eventId: string
    actionCode: UploadGovernanceWorkAuditEventDocumentV1["actionCode"]
    before: UploadGovernanceWorkRecordV1 | null
    after: UploadGovernanceWorkRecordV1
    context: SystemWorkerRepositoryContext
    evidence: UploadEvidenceRetentionPolicy
    authorityMode: ServiceMediaExecutionAuthorityMode
    rootVersion: number
    governanceEpoch: number
    occurredAt: Date
    ownerUserId: InternalUserId
    normalizedEvidenceDigest?: string | null
    failure?: ServiceMediaStageFailure | null
    target?: UploadTargetObjectManifestV2 | null
    reconciliationOutcome?: UploadGovernanceWorkAuditEventDocumentV1["reconciliationOutcome"]
    targetSetDigest?: string | null
  }>
): UploadGovernanceWorkAuditEventDocumentV1 {
  const claim =
    input.after.activeLease ?? input.after.attempts.at(-1)?.claim ?? null
  return createUploadGovernanceWorkAuditDocument({
    eventId: input.eventId,
    workId: input.after.workId,
    uploadId: input.after.uploadId,
    ownerUserId: input.ownerUserId,
    actionCode: input.actionCode,
    requestId: input.context.requestId,
    correlationId: input.context.correlationId,
    stage: input.after.stage,
    authorityMode: input.authorityMode,
    providerCode: input.after.providerCode,
    beforeStatus: input.before?.status ?? null,
    afterStatus: input.after.status,
    beforeWorkVersion: input.before?.version ?? null,
    afterWorkVersion: input.after.version,
    rootVersion: input.rootVersion,
    governanceEpoch: input.governanceEpoch,
    sourceManifestDigest: input.after.sourceManifestDigest,
    policyDigest: input.after.policyDigest,
    attemptNumber: claim?.attemptNumber ?? null,
    claimReceiptDigest: claim?.claimReceiptDigest ?? null,
    normalizedEvidenceDigest: input.normalizedEvidenceDigest ?? null,
    technicalVariant: input.target?.variant ?? null,
    targetMaximumWidth: input.target?.targetMaximumWidth ?? null,
    targetManifestDigest: input.target?.manifestDigest ?? null,
    immutableObjectProofDigest:
      input.target?.immutableObjectProof.proofDigest ?? null,
    targetSetDigest: input.targetSetDigest ?? null,
    reconciliationOutcome: input.reconciliationOutcome ?? null,
    failureClass:
      (input.failure
        ?.failureClass as UploadGovernanceWorkAuditEventDocumentV1["failureClass"]) ??
      null,
    failureDisposition:
      (input.failure
        ?.failureDisposition as UploadGovernanceWorkAuditEventDocumentV1["failureDisposition"]) ??
      null,
    failureCode: input.failure?.failureCode ?? null,
    staleReason: null,
    commandDigest: input.context.commandDigest,
    evidenceRetentionClass: input.evidence.retentionClass,
    evidenceRetentionVersion: input.evidence.policyVersion,
    evidenceRetentionPolicyDigest: input.evidence.policyDigest,
    evidenceRetentionAuthorityEpoch: input.evidence.authorityEpoch,
    evidencePurgeAfter: null,
    occurredAt: input.occurredAt,
  })
}

function exactStageFailure(
  value: ServiceMediaStageFailure,
  stage: Parameters<typeof isServiceMediaStageFailureForPersistence>[1],
  mode: ServiceMediaExecutionAuthorityMode
): value is ServiceMediaStageFailure &
  Readonly<{
    failureClass: NonNullable<
      UploadGovernanceWorkAuditEventDocumentV1["failureClass"]
    >
    failureDisposition: NonNullable<
      UploadGovernanceWorkAuditEventDocumentV1["failureDisposition"]
    >
  }> {
  return isServiceMediaStageFailureForPersistence(value, stage, mode)
}

function evidenceEnvelope(
  stage: Exclude<ServiceMediaPersistenceStage, "DERIVATIVES">,
  claim: ServiceMediaGovernanceClaimAuthority,
  mode: ServiceMediaExecutionAuthorityMode,
  result:
    | Readonly<{
        kind: "SAFE"
        normalizedEvidence: unknown
        normalizedEvidenceDigest: string
      }>
    | Readonly<{
        kind: "REJECTED"
        normalizedEvidence: unknown
        normalizedEvidenceDigest: string
        failure: ServiceMediaStageFailure
      }>
    | Readonly<{ kind: "FAILED"; failure: ServiceMediaStageFailure }>,
  observedAt: Date
): NormalizedGovernanceDecisionEvidenceV1 | null {
  if (
    result.kind === "REJECTED" &&
    !exactStageFailure(result.failure, stage, mode)
  ) {
    return null
  }
  if (result.kind === "SAFE" || result.kind === "REJECTED") {
    const supplied = result.normalizedEvidence as
      NormalizedGovernanceDecisionEvidenceV1 | Record<string, unknown>
    if (
      supplied &&
      typeof supplied === "object" &&
      "kind" in supplied &&
      "evidence" in supplied
    ) {
      return supplied as NormalizedGovernanceDecisionEvidenceV1
    }
    const kind =
      stage === "MALWARE_SCAN"
        ? "MALWARE_RESULT"
        : stage === "MEDIA_INTEGRITY"
          ? "MEDIA_INTEGRITY_SAFE"
          : "EXTERNAL_POLICY_RESULT"
    return Object.freeze({
      kind,
      evidence: supplied,
    }) as NormalizedGovernanceDecisionEvidenceV1
  }
  if (!exactStageFailure(result.failure, stage, mode)) return null
  const malwareRegistry =
    mode === "PRODUCTION"
      ? P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY
      : P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN
  if (stage === "MALWARE_SCAN" && mode === "PRODUCTION") {
    const facts = Object.freeze({
      schemaVersion: 1 as const,
      decisionType: "MALWARE_SCAN" as const,
      authorityClass: "PRODUCTION" as const,
      providerCode: malwareRegistry.providerCode,
      providerContractVersion: malwareRegistry.providerContractVersion,
      endpointCode: malwareRegistry.endpointCode,
      scanPolicyId: claim.policyId,
      scanPolicyVersion: claim.policyVersion,
      scanPolicyDigest: claim.policyDigest,
      sourceManifestDigest: claim.source.manifestDigest,
      sourceObjectVersion: claim.source.objectVersion,
      sourceSha256: claim.source.sha256,
      sourceSizeBytes: claim.source.sizeBytes,
      attemptId: claim.attemptId,
      leaseId: claim.leaseId,
      leaseOwnerId: claim.leaseOwnerId,
      claimReceiptDigest: claim.claimReceiptDigest,
      rootVersionAtClaim: claim.rootVersion,
      governanceEpochAtClaim: claim.governanceEpoch,
      result: "ERROR" as const,
      detectionCount: null,
      failureClass: result.failure.failureClass,
      failureDisposition: result.failure.failureDisposition,
      failureCode: result.failure.failureCode,
      observedAt,
    })
    const envelope = Object.freeze({
      kind: "MALWARE_RESULT" as const,
      evidence: Object.freeze({ ...facts, evidenceDigest: "0".repeat(64) }),
    })
    return Object.freeze({
      ...envelope,
      evidence: Object.freeze({
        ...facts,
        evidenceDigest: digestNormalizedGovernanceEvidence(envelope),
      }),
    })
  }
  const authorityContractVersion =
    stage === "MALWARE_SCAN"
      ? malwareRegistry.providerContractVersion
      : stage === "MEDIA_INTEGRITY"
        ? mode === "PRODUCTION"
          ? P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
              .engineContractVersion
          : P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY.engineContractVersion
        : stage === "IMAGE_SAFETY"
          ? P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY.providerContractVersion
          : P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION
              .providerContractVersion
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    decisionType: stage,
    sourceManifestDigest: claim.source.manifestDigest,
    sourceObjectVersion: claim.source.objectVersion,
    sourceSha256: claim.source.sha256,
    sourceSizeBytes: claim.source.sizeBytes,
    workId: claim.workId,
    workVersionAtClaim: claim.workVersion,
    attemptId: claim.attemptId,
    leaseId: claim.leaseId,
    leaseOwnerId: claim.leaseOwnerId,
    claimReceiptDigest: claim.claimReceiptDigest,
    rootVersionAtClaim: claim.rootVersion,
    governanceEpochAtClaim: claim.governanceEpoch,
    policyId: claim.policyId,
    policyVersion: claim.policyVersion,
    policyDigest: claim.policyDigest,
    authorityClass: mode,
    authorityCode: claim.providerCode,
    authorityContractVersion,
    authorityFingerprintDigest: digestServiceMediaGovernanceCommand({
      authorityClass: mode,
      authorityCode: claim.providerCode,
      authorityContractVersion,
    }),
    failureClass: result.failure.failureClass,
    failureDisposition: result.failure.failureDisposition,
    failureCode: result.failure.failureCode,
    observedAt,
  })
  const envelope = Object.freeze({
    kind: "GOVERNANCE_FAILURE" as const,
    evidence: Object.freeze({ ...facts, evidenceDigest: "0".repeat(64) }),
  })
  return Object.freeze({
    ...envelope,
    evidence: Object.freeze({
      ...facts,
      evidenceDigest: digestNormalizedGovernanceEvidence(envelope),
    }),
  })
}

function decisionForAcceptedEvidence(
  input: Readonly<{
    decisionId: string
    root: UploadRecordV7
    claim: ServiceMediaGovernanceClaimAuthority
    evidence: NormalizedGovernanceDecisionEvidenceV1
    evidenceDigest: string
    result: "SAFE" | "REJECTED" | "ERROR"
    context: SystemWorkerRepositoryContext
    committedAt: Date
    failureCode?: string
  }>
): UploadDecision {
  const stage = input.claim.stage
  return Object.freeze({
    decisionId: input.decisionId,
    uploadId: input.root.uploadId,
    sourceManifestDigest: input.claim.source.manifestDigest,
    decisionType: stage as Exclude<typeof stage, "DERIVATIVES">,
    decisionSource:
      stage === "MALWARE_SCAN"
        ? "SCANNER"
        : stage === "MEDIA_INTEGRITY"
          ? "GOVERNANCE"
          : "MODERATOR",
    result: input.result,
    publicReasonCode:
      input.result === "REJECTED" ? "UPLOAD_REJECTED" : "UPLOAD_PENDING",
    internalReasonCode:
      input.failureCode ??
      (input.result === "SAFE" ? `${stage}_SAFE` : `${stage}_ERROR`),
    providerCode: input.claim.providerCode,
    providerEventDigest: null,
    policyId: input.claim.policyId,
    policyVersion: input.claim.policyVersion,
    scanAttemptId:
      input.claim.stage === "MALWARE_SCAN" ? input.claim.attemptId : null,
    scanLeaseId:
      input.claim.stage === "MALWARE_SCAN" ? input.claim.leaseId : null,
    requestId: input.context.requestId,
    correlationId: input.context.correlationId,
    evidenceRef:
      input.claim.stage === "MALWARE_SCAN"
        ? formatMalwareScanEvidenceRef(input.claim.attemptId)
        : formatGovernanceWorkEvidenceRef(
            input.claim.workId!,
            input.claim.attemptId
          ),
    idempotencyKeyDigest: digestUploadIdempotencyKey(
      "service-media-governance",
      input.context.requestId
    ),
    commandDigest: input.context.commandDigest,
    expectedUploadVersion: input.root.version,
    acceptedOrder: input.root.acceptedOrderWatermark + 1,
    acceptedUploadVersion: input.root.version + 1,
    governanceEpoch: input.root.governanceEpoch + 1,
    normalizedEvidence: input.evidence,
    normalizedEvidenceDigest: input.evidenceDigest,
    createdAt: input.committedAt,
  })
}

/**
 * Coordinator-facing adapter over the exact Mongo transaction participants.
 * It is intentionally runtime-unwired; the factory below is the only public
 * composition point and owns trusted policy, identity, clock, and retention
 * authority.
 */
export class ServiceMediaGovernanceMongoCoordinatorRepositories implements ServiceMediaGovernanceRepositories {
  constructor(
    private readonly root: UploadRepository,
    private readonly work: ReturnType<
      typeof createDurableUploadGovernanceWorkRepository
    >,
    private readonly atomic: ServiceMediaGovernanceMongoRepositories,
    private readonly transactions: RequiredSystemWorkerTransactionRunner,
    private readonly authority: ServiceMediaGovernanceMongoAuthority,
    private readonly clock: ServiceMediaCoordinatorClock,
    private readonly ids: ServiceMediaCoordinatorIds,
    private readonly purposePolicy: UploadPurposePolicy,
    private readonly evidencePolicy: UploadEvidenceRetentionPolicy
  ) {}

  private policy(
    stage: ServiceMediaPersistenceStage
  ): ServiceMediaPersistencePolicy | null {
    const required = this.purposePolicy.requiredDecisions.find(
      (decision) => decision.decisionType === stage
    )
    if (stage === "DERIVATIVES") {
      const providerCode = governanceWorkProviderCodeForStage(
        stage,
        this.authority.mode
      )
      return providerCode
        ? Object.freeze({
            policyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
            policyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
            policyDigest: SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
            providerCode,
          })
        : null
    }
    if (!required) return null
    const providerCode =
      stage === "MALWARE_SCAN"
        ? this.authority.mode === "PRODUCTION"
          ? P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.providerCode
          : P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode
        : governanceWorkProviderCodeForStage(stage, this.authority.mode)
    const policyDigest =
      stage === "MEDIA_INTEGRITY"
        ? SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST
        : this.authority.policyDigests[stage]
    return providerCode
      ? Object.freeze({
          policyId: required.policyId,
          policyVersion: required.policyVersion,
          policyDigest,
          providerCode,
        })
      : null
  }

  private context(
    operation: string,
    uploadId: string,
    systemWorker: GovernanceWorkerPrincipal,
    requestId: string,
    facts: unknown
  ): SystemWorkerRepositoryContext {
    return createSystemWorkerRepositoryContext({
      requestId,
      correlationId: uploadId,
      commandDigest: digestServiceMediaGovernanceCommand({
        operation,
        authorityMode: this.authority.mode,
        facts,
      }),
      systemWorker,
    })
  }

  private async readState(
    uploadId: string,
    systemWorker: GovernanceWorkerPrincipal,
    expectedWorkId?: string
  ): Promise<ServiceMediaMongoLoadedState | null> {
    const requestId = this.ids.uuid()
    const context = this.context(
      "READ_COHERENT_STATE",
      uploadId,
      systemWorker,
      requestId,
      { uploadId, expectedWorkId: expectedWorkId ?? null }
    )
    const outcome = await this.transactions(context, async (transaction) => {
      const loadedRoot = await this.root.readSystemUploadRoot(
        transaction,
        uploadId
      )
      if (!loadedRoot.ok) return loadedRoot
      if (!loadedRoot.value) {
        return repositoryFailure("NOT_FOUND", "Upload root not found")
      }
      const root = isRootV7(loadedRoot.value)
        ? repositorySuccess(loadedRoot.value)
        : await this.root.upgradeServiceMediaRootToV7(transaction, {
            uploadId,
            expectedRootVersion: loadedRoot.value.version,
          })
      if (!root.ok) return root
      const works = await this.work.listByUpload(transaction, uploadId)
      if (!works.ok) return works
      const decisions = await this.root.readSystemGovernanceDecisions(
        transaction,
        uploadId
      )
      return decisions.ok
        ? repositorySuccess(
            Object.freeze({
              root: root.value,
              works: works.value,
              decisions: decisions.value,
            })
          )
        : decisions
    })
    return outcome.ok ? outcome.value : null
  }

  private snapshot(
    loaded: ServiceMediaMongoLoadedState,
    expectedWorkId?: string
  ): ServiceMediaGovernanceSnapshot | null {
    const { root, decisions, works } = loaded
    const stage = activeServiceMediaStage(root, decisions)
    const work =
      stage && stage !== "MALWARE_SCAN" && stage !== "APPROVAL"
        ? currentWorkForStage(works, stage)
        : null
    if (
      (stage && stage !== "MALWARE_SCAN" && stage !== "APPROVAL" && !work) ||
      (expectedWorkId !== undefined && work?.workId !== expectedWorkId)
    ) {
      return null
    }
    const source = sourceAuthority(root, this.authority.mode)
    const inspectionEvidence = inspectionEvidenceFromDecisions(decisions)
    const successfulWorks = (
      ["MEDIA_INTEGRITY", "IMAGE_SAFETY", "CONTENT_MODERATION"] as const
    )
      .map((candidate) => currentWorkForStage(works, candidate))
      .filter(
        (candidate): candidate is UploadGovernanceWorkRecordV1 =>
          candidate !== null
      )
    let approvalCapability = null
    if (root.effectiveDecisionCount === 4 && successfulWorks.length === 3) {
      const approvalRoot =
        root.state === "APPROVED" && root.governanceSeal?.schemaVersion === 3
          ? rootV7AsApprovalRecord(root, {
              state: "MODERATION_PENDING" as const,
              version: root.version - 1,
              governanceSeal: null,
              governanceSealStatus: "NONE" as const,
            })
          : rootV7AsApprovalRecord(root)
      const sealedAt =
        root.state === "APPROVED" && root.governanceSeal?.schemaVersion === 3
          ? root.governanceSeal.sealedAt
          : this.clock.now()
      if (approvalRoot) {
        const evaluated = evaluateServiceMediaGovernanceForApproval({
          upload: approvalRoot,
          decisions,
          successfulWorks,
          purposePolicy: this.purposePolicy,
          sealedAt,
        })
        approvalCapability = evaluated.ready ? evaluated.capability : null
      }
    }
    const claim = systemClaimAuthority(root, work, this.authority.mode)
    const derivativeAuthority: ServiceMediaCurrentDerivativeAuthority | null =
      root.state === "APPROVED" &&
      root.governanceSeal?.schemaVersion === 3 &&
      source?.privateManifest &&
      inspectionEvidence &&
      work?.stage === "DERIVATIVES" &&
      work.activeLease
        ? Object.freeze({
            authorityMode: this.authority.mode,
            uploadId: root.uploadId,
            rootState: "APPROVED" as const,
            rootVersion: root.version,
            governanceEpoch: root.governanceEpoch,
            fourSafeCurrent: true as const,
            governanceSealSchemaVersion: 3 as const,
            governanceSealDigest: root.governanceSeal.sealDigest,
            decisionSetDigest: root.effectiveDecisionSetDigest,
            source: Object.freeze({
              ...source.privateManifest,
              detectedMimeType: source.detectedMimeType,
            }),
            inspectionEvidence,
            claim: work.activeLease,
          })
        : null
    const policy = stage && stage !== "APPROVAL" ? this.policy(stage) : null
    if (["INTENT_CREATED", "OBJECT_RECEIVED"].includes(root.state)) return null
    return Object.freeze({
      uploadId: root.uploadId,
      purpose: "service_media" as const,
      stage,
      rootVersion: root.version,
      governanceEpoch: root.governanceEpoch,
      rootState: root.state as ServiceMediaGovernanceSnapshot["rootState"],
      workId: work?.workId ?? null,
      workVersion: work?.version ?? null,
      targetSetDigest: root.targetSet.targetSetDigest,
      claim,
      source,
      policyId: policy?.policyId ?? null,
      policyVersion: policy?.policyVersion ?? null,
      policyDigest: policy?.policyDigest ?? null,
      providerCode: policy?.providerCode ?? null,
      authorityMode: this.authority.mode,
      fourSafeCurrent:
        root.effectiveDecisionCount === 4 &&
        effectiveUploadDecisions(decisions)?.effective.every(
          (decision) => decision.result === "SAFE"
        ) === true,
      governanceSealSchemaVersion:
        approvalCapability?.seal.schemaVersion === 3 ||
        root.governanceSeal?.schemaVersion === 3
          ? 3
          : null,
      inspectionFingerprintDigest:
        inspectionEvidence?.decoderFingerprintDigest ?? null,
      approvalCapability,
      derivativeAuthority,
      stagedTargets: work?.stagedTargets ?? Object.freeze([]),
      deletionState: root.retention.deletionState,
      deletedAt: root.retention.deletedAt,
      expiredAt: root.expiredAt,
      holdEpoch: root.holdEpoch,
      activeHoldCount: root.activeHoldCount,
      activeHoldSetDigest: root.activeHoldSetDigest,
    })
  }

  async loadNext(
    input: Readonly<{
      uploadId: string
      expectedWorkId?: string
      systemWorker: GovernanceWorkerPrincipal
    }>
  ): Promise<ServiceMediaGovernanceSnapshot | null> {
    const loaded = await this.readState(
      input.uploadId,
      input.systemWorker,
      input.expectedWorkId
    )
    return loaded ? this.snapshot(loaded, input.expectedWorkId) : null
  }

  async refreshClaim(
    input: Readonly<{
      uploadId: string
      expectedWorkId?: string
      claim: ServiceMediaGovernanceClaimAuthority
      systemWorker: GovernanceWorkerPrincipal
    }>
  ): Promise<ServiceMediaGovernanceSnapshot | null> {
    const loaded = await this.readState(
      input.uploadId,
      input.systemWorker,
      input.expectedWorkId
    )
    const snapshot = loaded ? this.snapshot(loaded, input.expectedWorkId) : null
    return snapshot?.claim?.claimReceiptDigest ===
      input.claim.claimReceiptDigest &&
      snapshot.claim.attemptId === input.claim.attemptId &&
      snapshot.claim.leaseId === input.claim.leaseId
      ? snapshot
      : null
  }

  private async reclaimExpiredClaim(
    input: Readonly<{
      loaded: ServiceMediaMongoLoadedState
      snapshot: ServiceMediaGovernanceSnapshot
      systemWorker: GovernanceWorkerPrincipal
      requestId: string
      reclaimedAt: Date
    }>
  ): Promise<
    Readonly<{ kind: "STALE"; reason: ServiceMediaGovernanceStaleReason }>
  > {
    const claim = input.snapshot.claim
    if (!claim) {
      return Object.freeze({
        kind: "STALE",
        reason: "CLAIM_RECEIPT_MISMATCH",
      })
    }
    if (
      claim.leaseExpiresAt.getTime() > input.reclaimedAt.getTime() ||
      claim.leaseOwnerId === input.systemWorker.leaseOwnerId
    ) {
      return Object.freeze({
        kind: "STALE",
        reason:
          claim.leaseExpiresAt.getTime() <= input.reclaimedAt.getTime()
            ? "LEASE_EXPIRED"
            : "CLAIM_RECEIPT_MISMATCH",
      })
    }
    const eventId = this.ids.uuid()
    const context = this.context(
      "RECLAIM_EXPIRED_CLAIM",
      input.loaded.root.uploadId,
      input.systemWorker,
      input.requestId,
      {
        stage: claim.stage,
        attemptId: claim.attemptId,
        leaseId: claim.leaseId,
        expiredLeaseOwnerId: claim.leaseOwnerId,
        claimReceiptDigest: claim.claimReceiptDigest,
        rootVersion: claim.rootVersion,
        workVersion: claim.workVersion,
        reclaimedAt: input.reclaimedAt.toISOString(),
      }
    )
    let outcome: RequiredTransactionOutcome<unknown>
    if (claim.stage === "MALWARE_SCAN") {
      const persistedClaim = input.loaded.root.currentScanAttempt
      if (
        !persistedClaim ||
        !malwareClaimReceiptsMatch(persistedClaim, {
          schemaVersion: 1,
          status: "ACTIVE",
          attemptId: claim.attemptId,
          leaseId: claim.leaseId,
          uploadId: claim.uploadId,
          attemptNumber: claim.attemptNumber,
          sourceManifestDigest: claim.source.manifestDigest,
          sourceObjectVersion: claim.source.objectVersion,
          sourceSha256: claim.source.sha256,
          sourceSizeBytes: claim.source.sizeBytes,
          scanPolicyId: claim.policyId,
          scanPolicyVersion: claim.policyVersion,
          scanPolicyDigest: claim.policyDigest,
          providerCode: claim.providerCode,
          expectedRootVersion: claim.expectedRootVersion,
          rootVersionAtClaim: claim.rootVersion,
          governanceEpochAtClaim: claim.governanceEpoch,
          workerPrincipalCode: claim.workerPrincipalCode,
          leaseOwnerId: claim.leaseOwnerId,
          claimedAt: claim.claimedAt,
          leaseExpiresAt: claim.leaseExpiresAt,
          maximumLeaseMs: 300000,
          claimReceiptDigest: claim.claimReceiptDigest,
        })
      ) {
        return Object.freeze({
          kind: "STALE",
          reason: "CLAIM_RECEIPT_MISMATCH",
        })
      }
      const receiptFacts = Object.freeze({
        schemaVersion: 1 as const,
        claim: persistedClaim,
        result: "RETRYABLE_FAILURE" as const,
        failureClass: "PROVIDER_TIMEOUT" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
        failureCode: "LEASE_EXPIRED",
        normalizedEvidenceDigest: null,
        acceptedDecisionId: null,
        finishedAt: input.reclaimedAt,
      })
      const receipt: UploadMalwareAttemptReceiptV1 = Object.freeze({
        ...receiptFacts,
        attemptReceiptDigest: digestUploadMalwareAttemptReceipt({
          schemaVersion: 1,
          claimReceiptDigest: persistedClaim.claimReceiptDigest,
          result: receiptFacts.result,
          failureClass: receiptFacts.failureClass,
          failureDisposition: receiptFacts.failureDisposition,
          failureCode: receiptFacts.failureCode,
          normalizedEvidenceDigest: null,
          acceptedDecisionId: null,
          finishedAt: input.reclaimedAt.toISOString(),
        }),
      })
      const nextAttemptAt =
        input.loaded.root.scanAttemptNumber < 5
          ? malwareAttemptDueAt(input.loaded.root)
          : null
      const after: UploadRecordV7 = Object.freeze({
        ...input.loaded.root,
        state: "SCAN_ERROR",
        currentScanAttempt: null,
        scanAttemptReceipts: Object.freeze([
          ...input.loaded.root.scanAttemptReceipts,
          receipt,
        ]),
        nextAttemptAt,
        publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
        updatedAt: input.reclaimedAt,
      })
      outcome = await this.atomic.reclaimMalware(context, {
        command: Object.freeze({
          uploadId: input.loaded.root.uploadId,
          expectedRootVersion: input.loaded.root.version,
          expectedGovernanceEpoch: input.loaded.root.governanceEpoch,
          attemptId: persistedClaim.attemptId,
          leaseId: persistedClaim.leaseId,
          expiredLeaseOwnerId: persistedClaim.leaseOwnerId,
          claimReceiptDigest: persistedClaim.claimReceiptDigest,
          reclaimedAt: input.reclaimedAt,
        }),
        audit: rootAuditForSystemMutation({
          eventId,
          kind: "SCAN_LEASE_RECLAIM",
          before: input.loaded.root,
          after,
          context,
          evidence: this.evidencePolicy,
          publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
          occurredAt: input.reclaimedAt,
        }),
      })
    } else {
      const before = currentWorkForStage(input.loaded.works, claim.stage)
      const lease = before?.activeLease
      if (
        !before ||
        !lease ||
        !governanceClaimReceiptsMatch(lease, {
          schemaVersion: 1,
          workId: claim.workId!,
          uploadId: claim.uploadId,
          stage: claim.stage,
          expectedWorkVersion: claim.expectedWorkVersion!,
          claimedWorkVersion: claim.workVersion!,
          expectedRootVersion: claim.expectedRootVersion,
          rootVersionAtClaim: claim.rootVersion,
          governanceEpochAtClaim: claim.governanceEpoch,
          sourceManifestDigest: claim.source.manifestDigest,
          sourceObjectVersion: claim.source.objectVersion,
          sourceSha256: claim.source.sha256,
          sourceSizeBytes: claim.source.sizeBytes,
          policyId: claim.policyId,
          policyVersion: claim.policyVersion,
          policyDigest: claim.policyDigest,
          providerCode: claim.providerCode,
          attemptId: claim.attemptId,
          leaseId: claim.leaseId,
          leaseOwnerId: claim.leaseOwnerId,
          attemptNumber: claim.attemptNumber,
          workerPrincipalCode: claim.workerPrincipalCode,
          claimedAt: claim.claimedAt,
          expiresAt: claim.leaseExpiresAt,
          claimReceiptDigest: claim.claimReceiptDigest,
        })
      ) {
        return Object.freeze({
          kind: "STALE",
          reason: "CLAIM_RECEIPT_MISMATCH",
        })
      }
      const command: ReclaimGovernanceWorkInput = Object.freeze({
        workId: before.workId,
        expectedWorkVersion: before.version,
        rootVersion: input.loaded.root.version,
        governanceEpoch: input.loaded.root.governanceEpoch,
        sourceManifestDigest: before.sourceManifestDigest,
        sourceObjectVersion: before.sourceObjectVersion,
        sourceSha256: before.sourceSha256,
        sourceSizeBytes: before.sourceSizeBytes,
        stage: before.stage,
        policyId: before.policyId,
        policyVersion: before.policyVersion,
        policyDigest: before.policyDigest,
        providerCode: before.providerCode,
        leaseId: lease.leaseId,
        expiredLeaseOwnerId: lease.leaseOwnerId,
        claimReceiptDigest: lease.claimReceiptDigest,
        principal: input.systemWorker,
        now: input.reclaimedAt,
      })
      const memory = createInMemoryUploadGovernanceWorkRepository({
        store: new Map([
          [before.workId, mapUploadGovernanceWorkToDocument(before)],
        ]),
      })
      const predicted = memory.reclaimExpiredLease(command)
      if (!predicted.ok) {
        return Object.freeze({ kind: "STALE", reason: "CAS_LOST" })
      }
      outcome = await this.atomic.reclaimWork(context, {
        command,
        audit: workAuditForSystemMutation({
          eventId,
          actionCode: "upload.governance_work.lease_reclaimed",
          before,
          after: predicted.value,
          context,
          evidence: this.evidencePolicy,
          authorityMode: this.authority.mode,
          rootVersion: input.loaded.root.version,
          governanceEpoch: input.loaded.root.governanceEpoch,
          occurredAt: input.reclaimedAt,
          failure: Object.freeze({
            failureClass: "PROVIDER_TIMEOUT",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE",
            failureCode: "LEASE_EXPIRED",
          }),
          ownerUserId: input.loaded.root.ownerUserId,
        }),
      })
    }
    return Object.freeze({
      kind: "STALE",
      reason: outcome.ok ? "LEASE_EXPIRED" : coordinatorFailureReason(outcome),
    })
  }

  async claim(
    input: Readonly<{
      snapshot: ServiceMediaGovernanceSnapshot
      systemWorker: GovernanceWorkerPrincipal
      attemptId: string
      leaseId: string
      claimedAt: Date
      leaseExpiresAt: Date
    }>
  ): Promise<
    | Readonly<{ kind: "CLAIMED"; snapshot: ServiceMediaGovernanceSnapshot }>
    | Readonly<{ kind: "STALE"; reason: ServiceMediaGovernanceStaleReason }>
  > {
    const loaded = await this.readState(
      input.snapshot.uploadId,
      input.systemWorker,
      input.snapshot.workId ?? undefined
    )
    const liveSnapshot = loaded
      ? this.snapshot(loaded, input.snapshot.workId ?? undefined)
      : null
    if (
      !loaded ||
      !liveSnapshot ||
      !input.snapshot.source ||
      !input.snapshot.stage
    ) {
      return Object.freeze({ kind: "STALE", reason: "WORK_NOT_FOUND" })
    }
    const snapshotMismatch = claimSnapshotMismatch(input.snapshot, liveSnapshot)
    if (snapshotMismatch) {
      return Object.freeze({ kind: "STALE", reason: snapshotMismatch })
    }
    if (liveSnapshot.claim) {
      return this.reclaimExpiredClaim({
        loaded,
        snapshot: liveSnapshot,
        systemWorker: input.systemWorker,
        requestId: input.attemptId,
        reclaimedAt: input.claimedAt,
      })
    }
    const requestId = input.attemptId
    const eventId = this.ids.uuid()
    const context = this.context(
      "CLAIM",
      loaded.root.uploadId,
      input.systemWorker,
      requestId,
      {
        attemptId: input.attemptId,
        leaseId: input.leaseId,
        stage: input.snapshot.stage,
        rootVersion: input.snapshot.rootVersion,
        workVersion: input.snapshot.workVersion,
        claimedAt: input.claimedAt.toISOString(),
        leaseExpiresAt: input.leaseExpiresAt.toISOString(),
      }
    )
    const policy = this.policy(
      input.snapshot.stage as ServiceMediaPersistenceStage
    )
    if (!policy) {
      return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
    }
    if (
      liveSnapshot.policyId !== policy.policyId ||
      liveSnapshot.policyVersion !== policy.policyVersion ||
      liveSnapshot.policyDigest !== policy.policyDigest ||
      liveSnapshot.providerCode !== policy.providerCode
    ) {
      return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
    }
    let outcome: RequiredTransactionOutcome<unknown>
    if (input.snapshot.stage === "MALWARE_SCAN") {
      const command: ClaimServiceMediaMalwareScanCommand = Object.freeze({
        uploadId: loaded.root.uploadId,
        expectedRootVersion: loaded.root.version,
        expectedGovernanceEpoch: loaded.root.governanceEpoch,
        attemptId: input.attemptId,
        leaseId: input.leaseId,
        sourceManifestDigest: input.snapshot.source.manifestDigest,
        sourceObjectVersion: input.snapshot.source.objectVersion,
        sourceSha256: input.snapshot.source.sha256,
        sourceSizeBytes: input.snapshot.source.sizeBytes,
        scanPolicyId: policy.policyId,
        scanPolicyVersion: policy.policyVersion,
        scanPolicyDigest: policy.policyDigest,
        providerCode: policy.providerCode,
        claimedAt: input.claimedAt,
        leaseExpiresAt: input.leaseExpiresAt,
      })
      const claimFacts = Object.freeze({
        schemaVersion: 1 as const,
        status: "ACTIVE" as const,
        attemptId: command.attemptId,
        leaseId: command.leaseId,
        uploadId: command.uploadId,
        attemptNumber: loaded.root.scanAttemptNumber + 1,
        sourceManifestDigest: command.sourceManifestDigest,
        sourceObjectVersion: command.sourceObjectVersion,
        sourceSha256: command.sourceSha256,
        sourceSizeBytes: command.sourceSizeBytes,
        scanPolicyId: command.scanPolicyId,
        scanPolicyVersion: command.scanPolicyVersion,
        scanPolicyDigest: command.scanPolicyDigest,
        providerCode: command.providerCode,
        expectedRootVersion: loaded.root.version,
        rootVersionAtClaim: loaded.root.version + 1,
        governanceEpochAtClaim: loaded.root.governanceEpoch,
        workerPrincipalCode: input.systemWorker.principalCode,
        leaseOwnerId: input.systemWorker.leaseOwnerId,
        claimedAt: input.claimedAt,
        leaseExpiresAt: input.leaseExpiresAt,
        maximumLeaseMs: 300000 as const,
      })
      const claim: UploadMalwareClaimReceiptV1 = Object.freeze({
        ...claimFacts,
        claimReceiptDigest: digestUploadMalwareClaimReceipt(claimFacts),
      })
      const after: UploadRecordV7 = Object.freeze({
        ...loaded.root,
        state: "SCANNING",
        version: loaded.root.version + 1,
        scanAttemptNumber: claim.attemptNumber,
        currentScanAttempt: claim,
        nextAttemptAt: null,
        updatedAt: input.claimedAt,
      })
      outcome = await this.atomic.claimMalware(context, {
        command,
        audit: rootAuditForSystemMutation({
          eventId,
          kind: "SCAN_START",
          before: loaded.root,
          after,
          context,
          evidence: this.evidencePolicy,
          publicReasonCode: "UPLOAD_PENDING",
          occurredAt: input.claimedAt,
        }),
      })
    } else if (input.snapshot.stage !== "APPROVAL") {
      const before = currentWorkForStage(loaded.works, input.snapshot.stage)
      if (!before) {
        return Object.freeze({ kind: "STALE", reason: "WORK_NOT_FOUND" })
      }
      const command: DurableClaimGovernanceWorkInput = Object.freeze({
        workId: before.workId,
        expectedWorkVersion: before.version,
        expectedRootVersion: loaded.root.version,
        rootVersion: loaded.root.version,
        governanceEpoch: loaded.root.governanceEpoch,
        sourceManifestDigest: before.sourceManifestDigest,
        sourceObjectVersion: before.sourceObjectVersion,
        sourceSha256: before.sourceSha256,
        sourceSizeBytes: before.sourceSizeBytes,
        stage: before.stage,
        policyId: before.policyId,
        policyVersion: before.policyVersion,
        policyDigest: before.policyDigest,
        providerCode: before.providerCode,
        principal: input.systemWorker,
        attemptId: input.attemptId,
        leaseId: input.leaseId,
        now: input.claimedAt,
      })
      const memory = createInMemoryUploadGovernanceWorkRepository({
        store: new Map([
          [before.workId, mapUploadGovernanceWorkToDocument(before)],
        ]),
      })
      const predicted = memory.claim(command)
      if (!predicted.ok) {
        return Object.freeze({ kind: "STALE", reason: "CAS_LOST" })
      }
      outcome = await this.atomic.claimWork(context, {
        command,
        audit: workAuditForSystemMutation({
          eventId,
          actionCode: "upload.governance_work.claimed",
          before,
          after: predicted.value,
          context,
          evidence: this.evidencePolicy,
          authorityMode: this.authority.mode,
          rootVersion: loaded.root.version,
          governanceEpoch: loaded.root.governanceEpoch,
          occurredAt: input.claimedAt,
          ownerUserId: loaded.root.ownerUserId,
        }),
      })
    } else {
      return Object.freeze({ kind: "STALE", reason: "STAGE_MISMATCH" })
    }
    if (!outcome.ok) {
      return Object.freeze({
        kind: "STALE",
        reason: coordinatorFailureReason(outcome),
      })
    }
    const snapshot = await this.loadNext({
      uploadId: loaded.root.uploadId,
      expectedWorkId: input.snapshot.workId ?? undefined,
      systemWorker: input.systemWorker,
    })
    return snapshot?.claim
      ? Object.freeze({ kind: "CLAIMED", snapshot })
      : Object.freeze({ kind: "STALE", reason: "CLAIM_RECEIPT_MISMATCH" })
  }

  async commitStage(
    input: Parameters<ServiceMediaGovernanceRepositories["commitStage"]>[0]
  ): Promise<ServiceMediaCoordinatorCommitResult> {
    const principal: GovernanceWorkerPrincipal = Object.freeze({
      principalType: GOVERNANCE_WORKER_PRINCIPAL_TYPE,
      principalCode: input.claim.workerPrincipalCode,
      leaseOwnerId: input.claim.leaseOwnerId,
    })
    const loaded = await this.readState(
      input.snapshot.uploadId,
      principal,
      input.claim.workId ?? undefined
    )
    if (!loaded || input.claim.uploadId !== loaded.root.uploadId) {
      return Object.freeze({ kind: "STALE", reason: "WORK_NOT_FOUND" })
    }
    const decisionId =
      input.result.kind === "NO_RESULT_RETRY" ||
      input.claim.stage === "DERIVATIVES"
        ? null
        : this.ids.uuid()
    const rootAuditId = this.ids.uuid()
    const workAuditId = input.claim.workId ? this.ids.uuid() : null
    const successorWorkId =
      input.result.kind === "SAFE" &&
      ["MALWARE_SCAN", "MEDIA_INTEGRITY", "IMAGE_SAFETY"].includes(
        input.claim.stage
      )
        ? this.ids.uuid()
        : null
    const successorAuditId = successorWorkId ? this.ids.uuid() : null
    const successorRootAuditId =
      successorWorkId && input.claim.stage === "MALWARE_SCAN"
        ? this.ids.uuid()
        : null
    const context = this.context(
      "COMMIT_STAGE",
      loaded.root.uploadId,
      principal,
      input.claim.attemptId,
      {
        stage: input.claim.stage,
        attemptId: input.claim.attemptId,
        claimReceiptDigest: input.claim.claimReceiptDigest,
        rootVersion: input.claim.rootVersion,
        workVersion: input.claim.workVersion,
        result: input.result.kind,
        failure:
          input.result.kind === "REJECTED" || input.result.kind === "FAILED"
            ? input.result.failure
            : null,
        committedAt: input.committedAt.toISOString(),
        decisionId,
        successorWorkId,
      }
    )
    if (
      input.claim.rootVersion !== loaded.root.version ||
      input.claim.governanceEpoch !== loaded.root.governanceEpoch ||
      input.claim.leaseExpiresAt.getTime() <= input.committedAt.getTime()
    ) {
      return Object.freeze({ kind: "STALE", reason: "ROOT_VERSION_MISMATCH" })
    }
    const failure =
      input.result.kind === "REJECTED" || input.result.kind === "FAILED"
        ? input.result.failure
        : input.result.kind === "NO_RESULT_RETRY"
          ? Object.freeze({
              failureClass: "DEPENDENCY_UNAVAILABLE",
              failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
              failureCode: input.result.failureCode,
            })
          : null
    const envelope =
      input.result.kind === "NO_RESULT_RETRY" ||
      input.claim.stage === "DERIVATIVES"
        ? null
        : evidenceEnvelope(
            input.claim.stage,
            input.claim,
            this.authority.mode,
            input.result,
            input.committedAt
          )
    const normalizedEvidenceDigest = envelope
      ? digestNormalizedGovernanceEvidence(envelope)
      : null
    const decisionBearing = input.claim.stage !== "DERIVATIVES"
    if (
      (decisionBearing &&
        (input.result.kind === "SAFE" || input.result.kind === "REJECTED") &&
        (!envelope ||
          normalizedEvidenceDigest !==
            input.result.normalizedEvidenceDigest)) ||
      ((input.result.kind === "REJECTED" || input.result.kind === "FAILED") &&
        (!failure ||
          !exactStageFailure(
            failure,
            input.claim.stage,
            this.authority.mode
          ))) ||
      (decisionBearing &&
        input.result.kind !== "NO_RESULT_RETRY" &&
        failure !== null &&
        !envelope) ||
      (!decisionBearing &&
        (envelope !== null ||
          normalizedEvidenceDigest !== null ||
          input.result.kind === "REJECTED"))
    ) {
      return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
    }
    const decisionResult =
      input.result.kind === "SAFE"
        ? "SAFE"
        : failure?.failureDisposition === "TERMINAL_REJECT"
          ? "REJECTED"
          : "ERROR"
    const decision =
      decisionId && envelope && normalizedEvidenceDigest
        ? decisionForAcceptedEvidence({
            decisionId,
            root: loaded.root,
            claim: input.claim,
            evidence: envelope,
            evidenceDigest: normalizedEvidenceDigest,
            result: decisionResult,
            context,
            committedAt: input.committedAt,
            failureCode: failure?.failureCode,
          })
        : null

    if (input.claim.stage === "MALWARE_SCAN") {
      const claim = loaded.root.currentScanAttempt
      if (
        !claim ||
        claim.claimReceiptDigest !== input.claim.claimReceiptDigest
      ) {
        return Object.freeze({
          kind: "STALE",
          reason: "CLAIM_RECEIPT_MISMATCH",
        })
      }
      const malwareDetected =
        failure?.failureDisposition === "TERMINAL_REJECT" &&
        failure.failureClass === "MALWARE_DETECTED" &&
        failure.failureCode === "MALWARE_DETECTED"
      if (
        failure?.failureDisposition === "TERMINAL_REJECT" &&
        !malwareDetected
      ) {
        return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
      }
      const attemptResult =
        input.result.kind === "SAFE"
          ? "SAFE"
          : malwareDetected
            ? "MALWARE_DETECTED"
            : failure?.failureDisposition === "RETRYABLE_TO_MAX_FIVE"
              ? "RETRYABLE_FAILURE"
              : failure?.failureDisposition === "IMMEDIATE_DEPENDENCY_BLOCK"
                ? "DEPENDENCY_BLOCKED"
                : "TERMINAL_FAILURE"
      if (
        failure &&
        !exactStageFailure(failure, "MALWARE_SCAN", this.authority.mode)
      ) {
        return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
      }
      const attemptFacts = Object.freeze({
        schemaVersion: 1 as const,
        claim,
        result: attemptResult,
        failureClass: malwareDetected ? null : (failure?.failureClass ?? null),
        failureDisposition: malwareDetected
          ? null
          : (failure?.failureDisposition ?? null),
        failureCode: malwareDetected ? null : (failure?.failureCode ?? null),
        normalizedEvidenceDigest,
        acceptedDecisionId: decision?.decisionId ?? null,
        finishedAt: input.committedAt,
      })
      const attemptReceipt: UploadMalwareAttemptReceiptV1 = Object.freeze({
        ...attemptFacts,
        attemptReceiptDigest: digestUploadMalwareAttemptReceipt({
          schemaVersion: attemptFacts.schemaVersion,
          claimReceiptDigest: claim.claimReceiptDigest,
          result: attemptFacts.result,
          failureClass: attemptFacts.failureClass,
          failureDisposition: attemptFacts.failureDisposition,
          failureCode: attemptFacts.failureCode,
          normalizedEvidenceDigest: attemptFacts.normalizedEvidenceDigest,
          acceptedDecisionId: attemptFacts.acceptedDecisionId,
          finishedAt: attemptFacts.finishedAt.toISOString(),
        }),
      })
      const nextState =
        attemptResult === "SAFE"
          ? "SCAN_CLEAN"
          : ["MALWARE_DETECTED", "TERMINAL_FAILURE"].includes(attemptResult)
            ? "REJECTED"
            : "SCAN_ERROR"
      const nextAttemptAt =
        attemptResult === "RETRYABLE_FAILURE" &&
        loaded.root.scanAttemptNumber < 5
          ? malwareAttemptDueAt(loaded.root)
          : null
      const effective = decision
        ? effectiveUploadDecisions([...loaded.decisions, decision])
        : effectiveUploadDecisions(loaded.decisions)
      if (!effective) {
        return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
      }
      const afterRoot: UploadRecordV7 = Object.freeze({
        ...loaded.root,
        ...(nextState === "REJECTED"
          ? applyUploadRetentionEvent(
              loaded.root,
              "REJECTED",
              input.committedAt
            )
          : {}),
        state: nextState,
        version:
          decision === null ? loaded.root.version : loaded.root.version + 1,
        currentScanAttempt: null,
        scanAttemptReceipts: Object.freeze([
          ...loaded.root.scanAttemptReceipts,
          attemptReceipt,
        ]),
        nextAttemptAt,
        publicReasonCode:
          nextState === "REJECTED"
            ? "UPLOAD_REJECTED"
            : nextState === "SCAN_ERROR"
              ? "UPLOAD_SCAN_UNAVAILABLE"
              : "UPLOAD_PENDING",
        governanceEpoch: decision
          ? loaded.root.governanceEpoch + 1
          : loaded.root.governanceEpoch,
        acceptedOrderWatermark: decision
          ? loaded.root.acceptedOrderWatermark + 1
          : loaded.root.acceptedOrderWatermark,
        effectiveDecisionCount: effective.effective.length,
        effectiveDecisionSetDigest: digestDecisionSet(effective.effective),
        updatedAt: input.committedAt,
      })
      let nextWork:
        AtomicServiceMediaMalwareResultCommand["nextWork"] | undefined
      if (
        attemptResult === "SAFE" &&
        successorWorkId &&
        successorAuditId &&
        successorRootAuditId
      ) {
        const queuedRoot: UploadRecordV7 = Object.freeze({
          ...afterRoot,
          state: "MODERATION_PENDING",
          version: afterRoot.version + 1,
          updatedAt: new Date(input.committedAt.getTime()),
        })
        const policy = this.policy("MEDIA_INTEGRITY")
        const source = sourceAuthority(queuedRoot, this.authority.mode)
        if (!policy || !source) {
          return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
        }
        const enqueue: DurableEnqueueGovernanceWorkInput = Object.freeze({
          workId: successorWorkId,
          uploadId: queuedRoot.uploadId,
          sourceManifestDigest: source.manifestDigest,
          sourceObjectVersion: source.objectVersion,
          sourceSha256: source.sha256,
          sourceSizeBytes: source.sizeBytes,
          stage: "MEDIA_INTEGRITY",
          providerCode: policy.providerCode,
          policyId: policy.policyId,
          policyVersion: policy.policyVersion,
          policyDigest: policy.policyDigest,
          rootVersionAtEnqueue: queuedRoot.version,
          governanceEpochAtEnqueue: queuedRoot.governanceEpoch,
          scheduleOriginAt: input.committedAt,
        })
        const memory = createInMemoryUploadGovernanceWorkRepository({
          newWorkId: () => successorWorkId,
        })
        const predicted = memory.enqueue(principal, enqueue, input.committedAt)
        if (!predicted.ok) {
          return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
        }
        nextWork = Object.freeze({
          input: enqueue,
          enqueuedAt: input.committedAt,
          audit: workAuditForSystemMutation({
            eventId: successorAuditId,
            actionCode: "upload.governance_work.enqueued",
            before: null,
            after: predicted.value,
            context,
            evidence: this.evidencePolicy,
            authorityMode: this.authority.mode,
            rootVersion: queuedRoot.version,
            governanceEpoch: queuedRoot.governanceEpoch,
            occurredAt: input.committedAt,
            ownerUserId: loaded.root.ownerUserId,
          }),
          rootAudit: rootAuditForSystemMutation({
            eventId: successorRootAuditId,
            kind: "SCAN_QUEUE",
            before: afterRoot,
            after: queuedRoot,
            context,
            evidence: this.evidencePolicy,
            publicReasonCode: "UPLOAD_PENDING",
            occurredAt: input.committedAt,
          }),
        })
      }
      const outcome = await this.atomic.commitMalwareResult(context, {
        command: Object.freeze({
          uploadId: loaded.root.uploadId,
          expectedRootVersion: loaded.root.version,
          expectedGovernanceEpoch: loaded.root.governanceEpoch,
          claimReceiptDigest: claim.claimReceiptDigest,
          attemptReceipt,
          acceptedDecision: decision,
          nextState,
          nextAttemptAt,
          committedAt: input.committedAt,
        }),
        ...(nextWork ? { nextWork } : {}),
        rootAudit: rootAuditForSystemMutation({
          eventId: rootAuditId,
          kind: "SCAN_RESULT",
          before: loaded.root,
          after: afterRoot,
          context,
          evidence: this.evidencePolicy,
          publicReasonCode: afterRoot.publicReasonCode ?? "UPLOAD_PENDING",
          occurredAt: input.committedAt,
        }),
      })
      if (!outcome.ok) {
        return Object.freeze({
          kind: "STALE",
          reason: coordinatorFailureReason(outcome),
        })
      }
      if (attemptResult === "RETRYABLE_FAILURE") {
        return nextAttemptAt
          ? Object.freeze({
              kind: "RETRY_SCHEDULED",
              attemptNumber: claim.attemptNumber,
              nextAttemptAt,
            })
          : Object.freeze({
              kind: "BLOCKED",
              failureCode: "ATTEMPTS_EXHAUSTED",
            })
      }
      if (nextState === "REJECTED") {
        return Object.freeze({
          kind:
            failure?.failureDisposition === "TERMINAL_REJECT"
              ? "POLICY_REJECTED"
              : "SECURITY_FENCED",
          rootVersion: outcome.value.root.version,
        })
      }
      if (attemptResult === "DEPENDENCY_BLOCKED") {
        return Object.freeze({
          kind: "BLOCKED",
          failureCode: failure?.failureCode ?? "DEPENDENCY_UNAVAILABLE",
        })
      }
      return Object.freeze({
        kind: "COMMITTED",
        actionCode: "upload.scan.result.accepted",
        rootVersion: outcome.value.root.version,
        workVersion: null,
      })
    }

    const before = input.claim.workId
      ? currentWorkForStage(loaded.works, input.claim.stage)
      : null
    const lease = before?.activeLease
    if (
      !before ||
      !lease ||
      !workAuditId ||
      before.workId !== input.claim.workId ||
      lease.claimReceiptDigest !== input.claim.claimReceiptDigest
    ) {
      return Object.freeze({ kind: "STALE", reason: "CLAIM_RECEIPT_MISMATCH" })
    }
    if (
      failure &&
      !exactStageFailure(failure, before.stage, this.authority.mode)
    ) {
      return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
    }
    const workResultCode =
      input.result.kind === "SAFE"
        ? "SAFE"
        : failure?.failureDisposition === "TERMINAL_REJECT"
          ? "POLICY_REJECTED"
          : failure?.failureDisposition === "RETRYABLE_TO_MAX_FIVE"
            ? "RETRYABLE_FAILURE"
            : "TERMINAL_FAILURE"
    const workResult: SubmitGovernanceWorkResultInput = Object.freeze({
      workId: before.workId,
      expectedWorkVersion: before.version,
      rootVersion: loaded.root.version,
      governanceEpoch: loaded.root.governanceEpoch,
      sourceManifestDigest: before.sourceManifestDigest,
      sourceObjectVersion: before.sourceObjectVersion,
      sourceSha256: before.sourceSha256,
      sourceSizeBytes: before.sourceSizeBytes,
      stage: before.stage,
      policyId: before.policyId,
      policyVersion: before.policyVersion,
      policyDigest: before.policyDigest,
      providerCode: before.providerCode,
      principal,
      attemptId: lease.attemptId,
      leaseId: lease.leaseId,
      claimReceiptDigest: lease.claimReceiptDigest,
      result: workResultCode,
      failureClass: failure?.failureClass,
      failureDisposition: failure?.failureDisposition,
      failureCode: failure?.failureCode ?? null,
      normalizedEvidenceDigest,
      now: input.committedAt,
    })
    const memory = createInMemoryUploadGovernanceWorkRepository({
      store: new Map([
        [before.workId, mapUploadGovernanceWorkToDocument(before)],
      ]),
    })
    const predicted = memory.submitResult(workResult)
    if (!predicted.ok) {
      return Object.freeze({ kind: "STALE", reason: "CAS_LOST" })
    }
    const afterWork = predicted.value
    const derivativeTerminalRejection =
      before.stage === "DERIVATIVES" &&
      ((workResultCode === "POLICY_REJECTED" &&
        failure?.failureDisposition === "TERMINAL_REJECT") ||
        (workResultCode === "TERMINAL_FAILURE" &&
          failure?.failureDisposition === "TERMINAL_SECURITY_FENCE"))
    const afterRoot: UploadRecordV7 | null = decision
      ? (() => {
          const effective = effectiveUploadDecisions([
            ...loaded.decisions,
            decision,
          ])
          if (!effective) return null
          const terminalSecurityFence =
            failure?.failureDisposition === "TERMINAL_SECURITY_FENCE"
          const nextState =
            decision.result === "REJECTED" || terminalSecurityFence
              ? "REJECTED"
              : "MODERATION_PENDING"
          return Object.freeze({
            ...loaded.root,
            ...(nextState === "REJECTED"
              ? applyUploadRetentionEvent(
                  loaded.root,
                  "REJECTED",
                  input.committedAt
                )
              : {}),
            state: nextState,
            version: loaded.root.version + 1,
            governanceEpoch: loaded.root.governanceEpoch + 1,
            acceptedOrderWatermark: loaded.root.acceptedOrderWatermark + 1,
            effectiveDecisionCount: effective.effective.length,
            effectiveDecisionSetDigest: digestDecisionSet(effective.effective),
            governanceSealStatus:
              loaded.root.governanceSeal === null ? "NONE" : "STALE",
            publicReasonCode:
              nextState === "REJECTED" ? "UPLOAD_REJECTED" : "UPLOAD_PENDING",
            firstRejectedAt:
              nextState === "REJECTED" && loaded.root.firstRejectedAt === null
                ? new Date(input.committedAt.getTime())
                : loaded.root.firstRejectedAt,
            updatedAt: input.committedAt,
          })
        })()
      : derivativeTerminalRejection
        ? Object.freeze({
            ...loaded.root,
            ...applyUploadRetentionEvent(
              loaded.root,
              "REJECTED",
              input.committedAt
            ),
            state: "REJECTED" as const,
            version: loaded.root.version + 1,
            governanceSealStatus: "STALE" as const,
            publicReasonCode: "UPLOAD_REJECTED",
            firstRejectedAt:
              loaded.root.firstRejectedAt === null
                ? new Date(input.committedAt.getTime())
                : loaded.root.firstRejectedAt,
            updatedAt: new Date(input.committedAt.getTime()),
          })
        : null
    if (decision && !afterRoot) {
      return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
    }
    let nextWork:
      AtomicServiceMediaGovernanceWorkResultCommand["nextWork"] | undefined
    const successorStage =
      before.stage === "MEDIA_INTEGRITY"
        ? "IMAGE_SAFETY"
        : before.stage === "IMAGE_SAFETY"
          ? "CONTENT_MODERATION"
          : null
    if (
      workResultCode === "SAFE" &&
      successorStage &&
      successorWorkId &&
      successorAuditId &&
      afterRoot
    ) {
      const policy = this.policy(successorStage)
      const source = sourceAuthority(afterRoot, this.authority.mode)
      if (!policy || !source) {
        return Object.freeze({
          kind: "BLOCKED",
          failureCode: "AUTHORITY_UNAVAILABLE",
        })
      }
      const enqueue: DurableEnqueueGovernanceWorkInput = Object.freeze({
        workId: successorWorkId,
        uploadId: afterRoot.uploadId,
        sourceManifestDigest: source.manifestDigest,
        sourceObjectVersion: source.objectVersion,
        sourceSha256: source.sha256,
        sourceSizeBytes: source.sizeBytes,
        stage: successorStage,
        providerCode: policy.providerCode,
        policyId: policy.policyId,
        policyVersion: policy.policyVersion,
        policyDigest: policy.policyDigest,
        rootVersionAtEnqueue: afterRoot.version,
        governanceEpochAtEnqueue: afterRoot.governanceEpoch,
        scheduleOriginAt: input.committedAt,
      })
      const nextMemory = createInMemoryUploadGovernanceWorkRepository({
        newWorkId: () => successorWorkId,
      })
      const enqueued = nextMemory.enqueue(principal, enqueue, input.committedAt)
      if (!enqueued.ok) {
        return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
      }
      nextWork = Object.freeze({
        input: enqueue,
        enqueuedAt: input.committedAt,
        audit: workAuditForSystemMutation({
          eventId: successorAuditId,
          actionCode: "upload.governance_work.enqueued",
          before: null,
          after: enqueued.value,
          context,
          evidence: this.evidencePolicy,
          authorityMode: this.authority.mode,
          rootVersion: afterRoot.version,
          governanceEpoch: afterRoot.governanceEpoch,
          occurredAt: input.committedAt,
          ownerUserId: loaded.root.ownerUserId,
        }),
      })
    }
    const workAction =
      afterWork.status === "SUCCEEDED"
        ? "upload.governance_work.succeeded"
        : afterWork.status === "POLICY_REJECTED"
          ? "upload.governance_work.policy_rejected"
          : afterWork.status === "BLOCKED"
            ? "upload.governance_work.blocked"
            : afterWork.status === "EXHAUSTED"
              ? "upload.governance_work.exhausted"
              : "upload.governance_work.retry_scheduled"
    const outcome = await this.atomic.commitWorkResult(context, {
      workResult,
      ...(decision && afterRoot
        ? {
            rootDecision: Object.freeze({
              uploadId: loaded.root.uploadId,
              expectedRootVersion: loaded.root.version,
              expectedGovernanceEpoch: loaded.root.governanceEpoch,
              claim: lease,
              acceptedDecision: decision,
              nextState: afterRoot.state as "MODERATION_PENDING" | "REJECTED",
              committedAt: input.committedAt,
            }),
          }
        : {}),
      ...(derivativeTerminalRejection && afterRoot
        ? {
            rootSecurityFence: Object.freeze({
              uploadId: loaded.root.uploadId,
              expectedRootVersion: loaded.root.version,
              expectedGovernanceEpoch: loaded.root.governanceEpoch,
              claim: lease,
              failure,
              committedAt: input.committedAt,
            }),
          }
        : {}),
      ...(nextWork ? { nextWork } : {}),
      workAudit: workAuditForSystemMutation({
        eventId: workAuditId,
        actionCode: workAction,
        before,
        after: afterWork,
        context,
        evidence: this.evidencePolicy,
        authorityMode: this.authority.mode,
        rootVersion:
          decision && afterRoot ? afterRoot.version : loaded.root.version,
        governanceEpoch:
          decision && afterRoot
            ? afterRoot.governanceEpoch
            : loaded.root.governanceEpoch,
        occurredAt: input.committedAt,
        normalizedEvidenceDigest,
        failure,
        ownerUserId: loaded.root.ownerUserId,
      }),
      ...(afterRoot
        ? {
            rootAudit: rootAuditForSystemMutation({
              eventId: rootAuditId,
              kind: derivativeTerminalRejection
                ? "REJECTION"
                : "MODERATION_RESULT",
              before: loaded.root,
              after: afterRoot,
              context,
              evidence: this.evidencePolicy,
              publicReasonCode: afterRoot.publicReasonCode ?? "UPLOAD_PENDING",
              occurredAt: input.committedAt,
            }),
          }
        : {}),
    })
    if (!outcome.ok) {
      return Object.freeze({
        kind: "STALE",
        reason: coordinatorFailureReason(outcome),
      })
    }
    if (afterWork.status === "RETRY_WAIT") {
      return Object.freeze({
        kind: "RETRY_SCHEDULED",
        attemptNumber: afterWork.attemptCount,
        nextAttemptAt: afterWork.nextAttemptAt!,
      })
    }
    if (
      failure?.failureDisposition === "TERMINAL_SECURITY_FENCE" &&
      outcome.value.root?.state === "REJECTED"
    ) {
      return Object.freeze({
        kind: "SECURITY_FENCED",
        rootVersion: outcome.value.root.version,
      })
    }
    if (afterWork.status === "BLOCKED" || afterWork.status === "EXHAUSTED") {
      return Object.freeze({
        kind: "BLOCKED",
        failureCode: failure?.failureCode ?? "ATTEMPTS_EXHAUSTED",
      })
    }
    if (afterWork.status === "POLICY_REJECTED") {
      return Object.freeze({
        kind: "POLICY_REJECTED",
        rootVersion: outcome.value.root?.version ?? loaded.root.version,
      })
    }
    return Object.freeze({
      kind: "COMMITTED",
      actionCode: workAction,
      rootVersion: outcome.value.root?.version ?? loaded.root.version,
      workVersion: outcome.value.work.version,
    })
  }

  async approve(
    input: Parameters<ServiceMediaGovernanceRepositories["approve"]>[0]
  ): Promise<ServiceMediaCoordinatorCommitResult> {
    const loaded = await this.readState(
      input.snapshot.uploadId,
      input.systemWorker
    )
    const approvalRoot = loaded ? rootV7AsApprovalRecord(loaded.root) : null
    if (
      !loaded ||
      !approvalRoot ||
      loaded.root.state !== "MODERATION_PENDING" ||
      loaded.root.version !== input.snapshot.rootVersion ||
      loaded.root.governanceEpoch !== input.snapshot.governanceEpoch
    ) {
      return Object.freeze({ kind: "STALE", reason: "ROOT_VERSION_MISMATCH" })
    }
    const successfulWorks = (
      ["MEDIA_INTEGRITY", "IMAGE_SAFETY", "CONTENT_MODERATION"] as const
    ).map((stage) => currentWorkForStage(loaded.works, stage))
    const [mediaIntegrityWork, imageSafetyWork, contentModerationWork] =
      successfulWorks
    if (
      mediaIntegrityWork?.status !== "SUCCEEDED" ||
      imageSafetyWork?.status !== "SUCCEEDED" ||
      contentModerationWork?.status !== "SUCCEEDED"
    ) {
      return Object.freeze({
        kind: "BLOCKED",
        failureCode: "FOUR_SAFE_AUTHORITY_MISSING",
      })
    }
    const successfulWorkSet = Object.freeze([
      mediaIntegrityWork,
      imageSafetyWork,
      contentModerationWork,
    ] as const)
    const approvalCapability = input.snapshot.approvalCapability
    if (!approvalCapability) {
      return Object.freeze({
        kind: "BLOCKED",
        failureCode: "FOUR_SAFE_AUTHORITY_MISSING",
      })
    }
    const evaluation = evaluateServiceMediaGovernanceForApproval({
      upload: approvalRoot,
      decisions: loaded.decisions,
      successfulWorks: successfulWorkSet,
      purposePolicy: this.purposePolicy,
      sealedAt: approvalCapability.seal.sealedAt,
    })
    if (
      !evaluation.ready ||
      approvalCapability.seal.sealDigest !==
        evaluation.capability.seal.sealDigest
    ) {
      return Object.freeze({
        kind: "BLOCKED",
        failureCode: "FOUR_SAFE_AUTHORITY_MISSING",
      })
    }
    const derivativePolicy = this.policy("DERIVATIVES")
    const source = sourceAuthority(loaded.root, this.authority.mode)
    if (!derivativePolicy || !source) {
      return Object.freeze({
        kind: "BLOCKED",
        failureCode: "AUTHORITY_UNAVAILABLE",
      })
    }
    const rootAuditId = this.ids.uuid()
    const workAuditId = this.ids.uuid()
    const context = this.context(
      "APPROVE",
      loaded.root.uploadId,
      input.systemWorker,
      input.derivativeWorkId,
      {
        rootVersion: loaded.root.version,
        governanceEpoch: loaded.root.governanceEpoch,
        derivativeWorkId: input.derivativeWorkId,
        sealDigest: approvalCapability.seal.sealDigest,
        approvedAt: input.approvedAt.toISOString(),
      }
    )
    const afterRoot: UploadRecordV7 = Object.freeze({
      ...loaded.root,
      state: "APPROVED",
      version: loaded.root.version + 1,
      governanceSeal: approvalCapability.seal,
      governanceSealStatus: "CURRENT",
      publicReasonCode: "UPLOAD_APPROVED",
      updatedAt: input.approvedAt,
    })
    const derivativeWork: DurableEnqueueGovernanceWorkInput = Object.freeze({
      workId: input.derivativeWorkId,
      uploadId: loaded.root.uploadId,
      sourceManifestDigest: source.manifestDigest,
      sourceObjectVersion: source.objectVersion,
      sourceSha256: source.sha256,
      sourceSizeBytes: source.sizeBytes,
      stage: "DERIVATIVES",
      providerCode: derivativePolicy.providerCode,
      policyId: derivativePolicy.policyId,
      policyVersion: derivativePolicy.policyVersion,
      policyDigest: derivativePolicy.policyDigest,
      rootVersionAtEnqueue: afterRoot.version,
      governanceEpochAtEnqueue: afterRoot.governanceEpoch,
      scheduleOriginAt: input.approvedAt,
    })
    const memory = createInMemoryUploadGovernanceWorkRepository({
      newWorkId: () => input.derivativeWorkId,
    })
    const predicted = memory.enqueue(
      input.systemWorker,
      derivativeWork,
      input.approvedAt
    )
    if (!predicted.ok) {
      return Object.freeze({ kind: "STALE", reason: "POLICY_MISMATCH" })
    }
    const outcome = await this.atomic.approve(context, {
      command: Object.freeze({
        uploadId: loaded.root.uploadId,
        expectedRootVersion: loaded.root.version,
        expectedGovernanceEpoch: loaded.root.governanceEpoch,
        governanceSeal: approvalCapability.seal,
        approvedAt: input.approvedAt,
      }),
      purposePolicy: this.purposePolicy,
      successfulWorkIds: Object.freeze([
        successfulWorkSet[0].workId,
        successfulWorkSet[1].workId,
        successfulWorkSet[2].workId,
      ]),
      derivativeWork,
      rootAudit: rootAuditForSystemMutation({
        eventId: rootAuditId,
        kind: "APPROVAL",
        before: loaded.root,
        after: afterRoot,
        context,
        evidence: this.evidencePolicy,
        publicReasonCode: "UPLOAD_APPROVED",
        occurredAt: input.approvedAt,
      }),
      derivativeWorkAudit: workAuditForSystemMutation({
        eventId: workAuditId,
        actionCode: "upload.governance_work.enqueued",
        before: null,
        after: predicted.value,
        context,
        evidence: this.evidencePolicy,
        authorityMode: this.authority.mode,
        rootVersion: afterRoot.version,
        governanceEpoch: afterRoot.governanceEpoch,
        occurredAt: input.approvedAt,
        ownerUserId: loaded.root.ownerUserId,
      }),
    })
    return outcome.ok
      ? Object.freeze({
          kind: "COMMITTED",
          actionCode: "upload.approval.sealed",
          rootVersion: outcome.value.root!.version,
          workVersion: outcome.value.work.version,
        })
      : Object.freeze({
          kind: "STALE",
          reason: coordinatorFailureReason(outcome),
        })
  }

  async stageTarget(
    input: Parameters<ServiceMediaGovernanceRepositories["stageTarget"]>[0]
  ): ReturnType<ServiceMediaGovernanceRepositories["stageTarget"]> {
    const principal: GovernanceWorkerPrincipal = Object.freeze({
      principalType: GOVERNANCE_WORKER_PRINCIPAL_TYPE,
      principalCode: input.claim.workerPrincipalCode,
      leaseOwnerId: input.claim.leaseOwnerId,
    })
    const loaded = await this.readState(
      input.snapshot.uploadId,
      principal,
      input.claim.workId ?? undefined
    )
    const before = loaded
      ? currentWorkForStage(loaded.works, "DERIVATIVES")
      : null
    const liveSnapshot = loaded
      ? this.snapshot(loaded, input.claim.workId ?? undefined)
      : null
    const lease = before?.activeLease
    if (
      !loaded ||
      !before ||
      !liveSnapshot ||
      !lease ||
      claimSnapshotMismatch(input.snapshot, liveSnapshot) !== null ||
      before.workId !== input.claim.workId ||
      lease.claimReceiptDigest !== input.claim.claimReceiptDigest ||
      loaded.root.version !== input.claim.rootVersion ||
      loaded.root.governanceEpoch !== input.claim.governanceEpoch ||
      input.decoderFingerprintDigest !==
        liveSnapshot.inspectionFingerprintDigest ||
      (this.authority.mode === "PRODUCTION"
        ? !isLocallyAuthorizedR2DerivativeTargetV1(input.authorizedTarget)
        : input.authorizedTarget !== null)
    ) {
      return Object.freeze({ kind: "STALE", reason: "CLAIM_RECEIPT_MISMATCH" })
    }
    const eventId = this.ids.uuid()
    const context = this.context(
      "STAGE_DERIVATIVE_TARGET",
      loaded.root.uploadId,
      principal,
      input.claim.attemptId,
      {
        workId: before.workId,
        workVersion: before.version,
        claimReceiptDigest: lease.claimReceiptDigest,
        targetManifestDigest: input.target.manifestDigest,
        immutableObjectProofDigest:
          input.target.immutableObjectProof.proofDigest,
        reconciliationOutcome: input.reconciliationOutcome,
        stagedAt: input.stagedAt.toISOString(),
      }
    )
    const work: MutateLeasedGovernanceWorkInput = Object.freeze({
      workId: before.workId,
      expectedWorkVersion: before.version,
      rootVersion: loaded.root.version,
      governanceEpoch: loaded.root.governanceEpoch,
      sourceManifestDigest: before.sourceManifestDigest,
      sourceObjectVersion: before.sourceObjectVersion,
      sourceSha256: before.sourceSha256,
      sourceSizeBytes: before.sourceSizeBytes,
      stage: before.stage,
      policyId: before.policyId,
      policyVersion: before.policyVersion,
      policyDigest: before.policyDigest,
      providerCode: before.providerCode,
      principal,
      attemptId: lease.attemptId,
      leaseId: lease.leaseId,
      claimReceiptDigest: lease.claimReceiptDigest,
      now: input.stagedAt,
    })
    const memory = createInMemoryUploadGovernanceWorkRepository({
      store: new Map([
        [before.workId, mapUploadGovernanceWorkToDocument(before)],
      ]),
    })
    const predicted = memory.stageDerivativeTarget(work, input.target)
    if (!predicted.ok || predicted.value.version === before.version) {
      return Object.freeze({ kind: "STALE", reason: "CAS_LOST" })
    }
    const outcome = await this.atomic.stageTarget(context, {
      work,
      target: input.target,
      reconciliationOutcome: input.reconciliationOutcome,
      authorityMode: this.authority.mode,
      decoderFingerprintDigest: input.decoderFingerprintDigest,
      authorizedTarget: input.authorizedTarget,
      audit: workAuditForSystemMutation({
        eventId,
        actionCode: "upload.derivative_target.staged",
        before,
        after: predicted.value,
        context,
        evidence: this.evidencePolicy,
        authorityMode: this.authority.mode,
        rootVersion: loaded.root.version,
        governanceEpoch: loaded.root.governanceEpoch,
        occurredAt: input.stagedAt,
        target: input.target,
        reconciliationOutcome: input.reconciliationOutcome,
        ownerUserId: loaded.root.ownerUserId,
      }),
    })
    if (!outcome.ok) {
      return Object.freeze({
        kind: "STALE",
        reason: coordinatorFailureReason(outcome),
      })
    }
    const snapshot = await this.loadNext({
      uploadId: loaded.root.uploadId,
      expectedWorkId: before.workId,
      systemWorker: principal,
    })
    return snapshot
      ? Object.freeze({ kind: "STAGED", snapshot })
      : Object.freeze({ kind: "STALE", reason: "CAS_LOST" })
  }

  async finalize(
    input: Parameters<ServiceMediaGovernanceRepositories["finalize"]>[0]
  ): ReturnType<ServiceMediaGovernanceRepositories["finalize"]> {
    const principal: GovernanceWorkerPrincipal = Object.freeze({
      principalType: GOVERNANCE_WORKER_PRINCIPAL_TYPE,
      principalCode: input.claim.workerPrincipalCode,
      leaseOwnerId: input.claim.leaseOwnerId,
    })
    const loaded = await this.readState(
      input.snapshot.uploadId,
      principal,
      input.claim.workId ?? undefined
    )
    const before = loaded
      ? currentWorkForStage(loaded.works, "DERIVATIVES")
      : null
    const lease = before?.activeLease
    if (
      !loaded ||
      !before ||
      !lease ||
      before.workId !== input.claim.workId ||
      lease.claimReceiptDigest !== input.claim.claimReceiptDigest ||
      loaded.root.state !== "APPROVED" ||
      loaded.root.governanceSeal?.schemaVersion !== 3 ||
      loaded.root.version !== input.claim.rootVersion ||
      loaded.root.governanceEpoch !== input.claim.governanceEpoch ||
      before.stagedTargets.length !== SERVICE_MEDIA_EXACT_TARGET_SLOTS.length ||
      !input.snapshot.inspectionFingerprintDigest
    ) {
      return Object.freeze({ kind: "STALE", reason: "CLAIM_RECEIPT_MISMATCH" })
    }
    if (
      this.authority.mode === "PRODUCTION"
        ? !input.authorizedTargets ||
          input.authorizedTargets.length !== 3 ||
          input.authorizedTargets.some(
            (target) => !isLocallyAuthorizedR2DerivativeTargetV1(target)
          )
        : input.authorizedTargets !== null
    ) {
      return Object.freeze({
        kind: "BLOCKED",
        failureCode: "TARGET_AUTHORITY_INVALID",
      })
    }
    const rootAuditId = this.ids.uuid()
    const workAuditId = this.ids.uuid()
    const context = this.context(
      "FINALIZE",
      loaded.root.uploadId,
      principal,
      input.claim.attemptId,
      {
        workId: before.workId,
        workVersion: before.version,
        claimReceiptDigest: lease.claimReceiptDigest,
        targetSetDigest: input.targetSet.targetSetDigest,
        authorizedTargetDigests:
          input.authorizedTargets?.map((target) => target.authorityDigest) ??
          [],
        finalizedAt: input.finalizedAt.toISOString(),
      }
    )
    const work: FinalizeGovernanceWorkTargetSetInput = Object.freeze({
      workId: before.workId,
      expectedWorkVersion: before.version,
      rootVersion: loaded.root.version,
      governanceEpoch: loaded.root.governanceEpoch,
      sourceManifestDigest: before.sourceManifestDigest,
      sourceObjectVersion: before.sourceObjectVersion,
      sourceSha256: before.sourceSha256,
      sourceSizeBytes: before.sourceSizeBytes,
      stage: before.stage,
      policyId: before.policyId,
      policyVersion: before.policyVersion,
      policyDigest: before.policyDigest,
      providerCode: before.providerCode,
      principal,
      attemptId: lease.attemptId,
      leaseId: lease.leaseId,
      claimReceiptDigest: lease.claimReceiptDigest,
      normalizedEvidenceDigest: input.targetSet.targetSetDigest,
      now: input.finalizedAt,
    })
    const receiptFacts = Object.freeze({
      claim: lease,
      result: "SAFE" as const,
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
      normalizedEvidenceDigest: input.targetSet.targetSetDigest,
      finishedAt: input.finalizedAt,
    })
    const afterWork: UploadGovernanceWorkRecordV1 = Object.freeze({
      ...before,
      status: "SUCCEEDED",
      stagedTargetDisposition: "COMMITTED",
      activeLease: null,
      attempts: Object.freeze([
        ...before.attempts,
        Object.freeze({
          ...receiptFacts,
          attemptReceiptDigest: digestGovernanceAttemptReceipt(receiptFacts),
        }),
      ]),
      nextAttemptAt: null,
      version: before.version + 1,
      updatedAt: input.finalizedAt,
    })
    const afterRoot: UploadRecordV7 = Object.freeze({
      ...loaded.root,
      state: "FINALIZED",
      version: loaded.root.version + 1,
      targetSet: input.targetSet,
      publicReasonCode: "UPLOAD_APPROVED",
      updatedAt: input.finalizedAt,
    })
    const outcome = await this.atomic.finalize(context, {
      root: Object.freeze({
        uploadId: loaded.root.uploadId,
        expectedRootVersion: loaded.root.version,
        expectedGovernanceEpoch: loaded.root.governanceEpoch,
        expectedSealDigest: loaded.root.governanceSeal.sealDigest,
        targetSet: input.targetSet,
        authorityMode: this.authority.mode,
        decoderFingerprintDigest: input.snapshot.inspectionFingerprintDigest,
        authorizedTargets: input.authorizedTargets ?? Object.freeze([]),
        finalizedAt: input.finalizedAt,
      }),
      work,
      rootAudit: rootAuditForSystemMutation({
        eventId: rootAuditId,
        kind: "FINALIZATION",
        before: loaded.root,
        after: afterRoot,
        context,
        evidence: this.evidencePolicy,
        publicReasonCode: "UPLOAD_APPROVED",
        occurredAt: input.finalizedAt,
      }),
      workAudit: workAuditForSystemMutation({
        eventId: workAuditId,
        actionCode: "upload.derivative_target_set.committed",
        before,
        after: afterWork,
        context,
        evidence: this.evidencePolicy,
        authorityMode: this.authority.mode,
        rootVersion: loaded.root.version,
        governanceEpoch: loaded.root.governanceEpoch,
        occurredAt: input.finalizedAt,
        targetSetDigest: input.targetSet.targetSetDigest,
        ownerUserId: loaded.root.ownerUserId,
      }),
    })
    if (!outcome.ok) {
      return Object.freeze({
        kind: "STALE",
        reason: coordinatorFailureReason(outcome),
      })
    }
    return Object.freeze({
      kind: "FINALIZED",
      rootVersion: outcome.value.root!.version,
      workVersion: outcome.value.work.version,
      targetSetDigest: outcome.value.root!.targetSet.targetSetDigest,
    })
  }
}

export function createServiceMediaGovernanceMongoPersistence(
  input: Readonly<{
    client: MongoClient
    db: Db
    authority: ServiceMediaGovernanceMongoAuthority
    clock: ServiceMediaCoordinatorClock
    ids: ServiceMediaCoordinatorIds
  }>
): Readonly<{
  transactions: RequiredSystemWorkerTransactionRunner &
    Readonly<{ kind: "REQUIRED_SHORT_TRANSACTIONS" }>
  repositories: ServiceMediaGovernanceRepositories
  atomicRepositories: ServiceMediaGovernanceMongoRepositories
}> {
  const root = new UploadRepository({ db: input.db })
  const purposePolicy = getApprovedUploadPurposePolicy("service_media")
  const evidencePolicy =
    getApprovedUploadEvidenceRetentionPolicy("service_media")
  if (
    !purposePolicy ||
    !isApprovedUploadPurposePolicy(purposePolicy) ||
    !evidencePolicy ||
    !isExactUploadEvidenceRetentionPolicy(evidencePolicy) ||
    !["TEST_FAKE", "PRODUCTION"].includes(input.authority.mode) ||
    !Object.values(input.authority.policyDigests).every(isSha256Digest)
  ) {
    throw new TypeError(
      "Service-media governance persistence authority is invalid"
    )
  }
  const runner = createRequiredSystemWorkerTransactionRunner(input.client)
  const transactions = Object.assign(runner, {
    kind: "REQUIRED_SHORT_TRANSACTIONS" as const,
  })
  const work = createDurableUploadGovernanceWorkRepository({
    db: input.db,
    rootParticipant: root,
  })
  const audit = new UploadGovernanceWorkAuditRepository({ db: input.db })
  const atomicRepositories = new ServiceMediaGovernanceMongoRepositories(
    root,
    work,
    audit,
    transactions
  )
  const repositories = new ServiceMediaGovernanceMongoCoordinatorRepositories(
    root,
    work,
    atomicRepositories,
    transactions,
    input.authority,
    input.clock,
    input.ids,
    purposePolicy,
    evidencePolicy
  )
  return Object.freeze({ transactions, repositories, atomicRepositories })
}
