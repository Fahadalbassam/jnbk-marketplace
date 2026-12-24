import type { InternalUserId } from "@/lib/db/object-id"
import type {
  UploadGovernanceFailureClass,
  UploadGovernanceFailureDisposition,
  UploadTargetSetV2,
} from "@/lib/uploads/governance-work"

export const UPLOAD_SCHEMA_VERSION = 6 as const
export const UPLOAD_SCHEMA_VERSION_V7 = 7 as const
export const UPLOAD_DECISION_SCHEMA_VERSION = 5 as const
export const UPLOAD_AUDIT_SCHEMA_VERSION = 6 as const
export const UPLOAD_GOVERNANCE_SEAL_SCHEMA_VERSION = 3 as const
export const UPLOAD_DELETION_RECEIPT_SCHEMA_VERSION = 2 as const
export const UPLOAD_REFERENCE_SCHEMA_VERSION = 1 as const
export const UPLOAD_REFERENCE_SCHEMA_VERSION_V2 = 2 as const
export const UPLOAD_REFERENCE_SCHEMA_VERSION_V3 = 3 as const
export const UPLOAD_REFERENCE_SCHEMA_VERSION_V4 = 4 as const
export const UPLOAD_HOLD_SCHEMA_VERSION = 1 as const

/** A v4 public media reference is an unpadded Base64url encoding of 32 bytes. */
export const UPLOAD_PUBLIC_MEDIA_REF_LENGTH = 43 as const
export const UPLOAD_PUBLIC_BINDING_MAX_SUBJECT_REFERENCES = 10 as const

export const UPLOAD_PURPOSES = [
  "avatar",
  "listing_media",
  "service_media",
  "message_attachment",
  "client_brief_attachment",
  "reference_document",
  "report_evidence",
  "identity_evidence",
  "provider_credential_evidence",
  "service_delivery",
] as const
export type UploadPurpose = (typeof UPLOAD_PURPOSES)[number]

export const UPLOAD_PURPOSE_ALIASES = Object.freeze({
  PROFILE_AVATAR: "avatar",
  SERVICE_MEDIA: "service_media",
  PROVIDER_CREDENTIAL_EVIDENCE: "provider_credential_evidence",
  SERVICE_DELIVERY: "service_delivery",
  CLIENT_BRIEF_ATTACHMENT: "client_brief_attachment",
} as const)

export const UPLOAD_PARENT_TYPES = [
  "account_profile",
  "listing",
  "service_gig",
  "conversation_message",
  "reference_document",
  "report_case",
  "identity_workflow",
  "provider_credential_review",
  "engagement_delivery",
  "client_brief",
] as const
export type UploadParentType = (typeof UPLOAD_PARENT_TYPES)[number]

export const UPLOAD_PARENT_RELATIONSHIPS = [
  "OWNER",
  "PARTICIPANT",
  "CASE_OPERATOR",
] as const
export type UploadParentRelationship =
  (typeof UPLOAD_PARENT_RELATIONSHIPS)[number]

export type UploadParentReference = Readonly<{
  parentType: UploadParentType
  parentId: string
}>

export type UploadResolvedParent = UploadParentReference &
  Readonly<{
    purpose: UploadPurpose
    actorUserId: InternalUserId
    ownerUserId: InternalUserId
    parentVersion: number
    relationship: UploadParentRelationship
    authorityDigest: string
    resolvedAtIso: string
  }>

export const UPLOAD_EXPOSURE_CLASSES = [
  "public-derivative",
  "private",
  "restricted",
] as const
export type UploadExposureClass = (typeof UPLOAD_EXPOSURE_CLASSES)[number]

export const UPLOAD_STATES = [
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
] as const
export type UploadState = (typeof UPLOAD_STATES)[number]

export const UPLOAD_BLOCKED_STATES = Object.freeze([
  "REJECTED",
  "DELETION_PENDING",
  "DELETED",
  "EXPIRED",
] as const)

export type UploadClientDeclaredMetadata = Readonly<{
  filename: string
  declaredMimeType: string
  declaredSizeBytes: number
  declaredSha256: string | null
}>

export type UploadAuthoritativeMetadata = Readonly<{
  detectedMimeType: string | null
  actualSizeBytes: number | null
  sha256: string | null
}>

export const UPLOAD_STORAGE_PROVIDERS = ["R2", "TEST_FAKE"] as const
export type UploadStorageProvider = (typeof UPLOAD_STORAGE_PROVIDERS)[number]

export const UPLOAD_STORAGE_BUCKET_CODES = [
  "quarantine",
  "private_finalized",
  "public_derivative",
] as const
export type UploadStorageBucketCode =
  (typeof UPLOAD_STORAGE_BUCKET_CODES)[number]

export type UploadObjectManifest = Readonly<{
  schemaVersion: 1
  manifestId: string
  manifestDigest: string
  storageProvider: UploadStorageProvider
  bucketCode: "quarantine"
  objectKey: string
  objectVersion: string
  checksumAlgorithm: "sha256"
  checksumDigest: string
  actualSizeBytes: number
  detectedMimeType: string
  bindingPolicyId: string
  bindingPolicyVersion: string
  boundAtIso: string
}>

export const UPLOAD_TARGET_ROLES = [
  "PRIVATE_FINAL",
  "PUBLIC_DERIVATIVE",
] as const
export type UploadTargetRole = (typeof UPLOAD_TARGET_ROLES)[number]

export const UPLOAD_TARGET_VARIANTS = [
  "PRIMARY",
  "PREVIEW",
  "THUMBNAIL",
] as const
export type UploadTargetVariant = (typeof UPLOAD_TARGET_VARIANTS)[number]

export const UPLOAD_OBJECT_RELATIONSHIPS = [
  "IDENTITY_PRIVATE",
  "SANITIZED_DERIVATIVE",
  "RASTERIZED_DERIVATIVE",
  "TRANSCODED_DERIVATIVE",
  "THUMBNAIL_DERIVATIVE",
] as const
export type UploadObjectRelationship =
  (typeof UPLOAD_OBJECT_RELATIONSHIPS)[number]

export type UploadTargetObjectManifest = Readonly<{
  schemaVersion: 1
  manifestId: string
  manifestDigest: string
  role: UploadTargetRole
  variant: UploadTargetVariant
  storageProvider: UploadStorageProvider
  bucketCode: "private_finalized" | "public_derivative"
  objectKey: string
  objectVersion: string
  checksumAlgorithm: "sha256"
  checksumDigest: string
  actualSizeBytes: number
  detectedMimeType: string
  sourceManifestDigest: string
  relationshipType: UploadObjectRelationship
  transformPolicyId: string
  transformPolicyVersion: string
  transformParametersDigest: string | null
  bindingPolicyId: string
  bindingPolicyVersion: string
  boundAtIso: string
}>

export type UploadTargetSet = Readonly<{
  schemaVersion: 1
  sourceManifestDigest: string | null
  targetCount: number
  targetSetDigest: string
  targets: readonly UploadTargetObjectManifest[]
}>

export const UPLOAD_DECISION_TYPES = [
  "MALWARE_SCAN",
  "MEDIA_INTEGRITY",
  "IMAGE_SAFETY",
  "CONTENT_MODERATION",
  "FACE_DETECTION",
] as const
export type UploadDecisionType = (typeof UPLOAD_DECISION_TYPES)[number]

export const UPLOAD_DECISION_SOURCES = [
  "SCANNER",
  "MODERATOR",
  "GOVERNANCE",
] as const
export type UploadDecisionSource = (typeof UPLOAD_DECISION_SOURCES)[number]

export const UPLOAD_DECISION_RESULTS = [
  "PENDING",
  "SAFE",
  "REJECTED",
  "ERROR",
] as const
export type UploadDecisionResult = (typeof UPLOAD_DECISION_RESULTS)[number]

export type UploadDecisionEvidenceFieldsV5 = Readonly<{
  normalizedEvidence:
    | import("@/lib/uploads/governance-work").NormalizedGovernanceDecisionEvidenceV1
    | null
  normalizedEvidenceDigest: string | null
}>

export type UploadDecision = Readonly<{
  decisionId: string
  uploadId: string
  sourceManifestDigest: string
  decisionType: UploadDecisionType
  decisionSource: UploadDecisionSource
  result: UploadDecisionResult
  publicReasonCode: string
  internalReasonCode: string
  providerCode: string
  providerEventDigest: string | null
  policyId: string
  policyVersion: string
  scanAttemptId: string | null
  scanLeaseId: string | null
  requestId: string
  correlationId: string
  evidenceRef: string | null
  idempotencyKeyDigest: string
  commandDigest: string
  expectedUploadVersion: number
  acceptedOrder: number
  acceptedUploadVersion: number
  governanceEpoch: number
  createdAt: Date
}> &
  UploadDecisionEvidenceFieldsV5

export type UploadDecisionCandidate = Readonly<{
  uploadId: string
  expectedUploadVersion: number
  decisionType: UploadDecisionType
  result: UploadDecisionResult
  reasonCode: string
  providerEventDigest?: string | null
  attemptId?: string | null
  leaseId?: string | null
  idempotencyKey: string
}>

export type UploadGovernanceDecisionEvidence = Readonly<{
  decisionId: string
  decisionType: UploadDecisionType
  decisionSource: UploadDecisionSource
  result: UploadDecisionResult
  acceptedOrder: number
  sourceManifestDigest: string
  providerCode: string
  providerEventDigest: string | null
  policyId: string
  policyVersion: string
  scanAttemptId: string | null
  scanLeaseId: string | null
  governanceEpoch: number
  normalizedEvidenceDigest: string | null
}>

export type UploadGovernanceSeal = Readonly<{
  schemaVersion: 2 | 3
  sealDigest: string
  governanceEpoch: number
  acceptedOrderWatermark: number
  effectiveDecisionCount: number
  effectiveDecisionSetDigest: string
  effectiveDecisions: Readonly<
    Record<UploadDecisionType, UploadGovernanceDecisionEvidence | null>
  >
  sourceManifestDigest: string
  sealedAt: Date
}>

export const UPLOAD_GOVERNANCE_SEAL_STATUSES = [
  "NONE",
  "CURRENT",
  "STALE",
] as const
export type UploadGovernanceSealStatus =
  (typeof UPLOAD_GOVERNANCE_SEAL_STATUSES)[number]

export type UploadScanAttempt = Readonly<{
  attemptId: string
  leaseId: string
  uploadId: string
  attemptNumber: number
  status: "ACTIVE" | "ACCEPTED" | "ERROR"
  sourceManifestDigest: string
  scanPolicyId: string
  scanPolicyVersion: string
  providerCode: string
  rootVersionAtStart: number
  governanceEpochAtStart: number
  startedAt: Date
  leaseExpiresAt: Date
  maximumLeaseMs: number
  acceptedDecisionId: string | null
}>

/** P3.2D system-only root-v7 ACTIVE malware claim authority. */
export type UploadMalwareClaimReceiptV1 = Readonly<{
  schemaVersion: 1
  status: "ACTIVE"
  attemptId: string
  leaseId: string
  uploadId: string
  attemptNumber: number
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  scanPolicyId: string
  scanPolicyVersion: string
  scanPolicyDigest: string
  providerCode: string
  expectedRootVersion: number
  rootVersionAtClaim: number
  governanceEpochAtClaim: number
  workerPrincipalCode: "service-media-governance-worker-v1"
  leaseOwnerId: string
  claimedAt: Date
  leaseExpiresAt: Date
  maximumLeaseMs: 300000
  claimReceiptDigest: string
}>

export type UploadMalwareAttemptReceiptV1 = Readonly<{
  schemaVersion: 1
  claim: UploadMalwareClaimReceiptV1
  result:
    | "SAFE"
    | "MALWARE_DETECTED"
    | "RETRYABLE_FAILURE"
    | "DEPENDENCY_BLOCKED"
    | "TERMINAL_FAILURE"
    | "CANCELLED"
  failureClass: UploadGovernanceFailureClass | null
  failureDisposition: UploadGovernanceFailureDisposition | null
  failureCode: string | null
  normalizedEvidenceDigest: string | null
  acceptedDecisionId: string | null
  finishedAt: Date
  attemptReceiptDigest: string
}>

export type UploadRetentionEnvelope = Readonly<{
  deletionState: "active" | "deletion_pending" | "deleted"
  deletedAt: Date | null
  retentionClass: string
  retentionPolicyVersion: string
  retentionPolicyDigest: string
  retentionAuthorityEpoch: number
  retentionPeriodMs: number
  rootPurgeDelayMs: number
  purgeAfter: Date | null
  purgeEligibleAt: Date | null
}>

export type UploadRecord = Readonly<{
  uploadId: string
  ownerUserId: InternalUserId
  purpose: UploadPurpose
  parentType: UploadParentType
  parentId: string
  parentVersion: number
  parentRelationship: UploadParentRelationship
  parentAuthorityDigest: string
  maximumExposure: UploadExposureClass
  exposureClass: UploadExposureClass
  purposePolicyVersion: string
  purposePolicyDigest: string
  governancePolicyVersion: string
  state: UploadState
  version: number
  clientMetadata: UploadClientDeclaredMetadata
  authoritativeMetadata: UploadAuthoritativeMetadata
  sourceManifest: UploadObjectManifest | null
  targetSet: UploadTargetSet
  scanAttemptNumber: number
  currentScanAttempt: UploadScanAttempt | null
  intentExpiresAt: Date
  expiredAt: Date | null
  nextAttemptAt: Date | null
  intentIdempotencyKeyDigest: string
  intentCommandDigest: string
  intentResultVersion: 1
  requestId: string
  correlationId: string
  publicReasonCode: string | null
  governanceEpoch: number
  acceptedOrderWatermark: number
  effectiveDecisionCount: number
  effectiveDecisionSetDigest: string
  governanceSeal: UploadGovernanceSeal | null
  governanceSealStatus: UploadGovernanceSealStatus
  referenceEpoch: number
  activeReferenceCount: number
  activeReferenceSetDigest: string
  holdEpoch: number
  activeHoldCount: number
  activeHoldSetDigest: string
  deliveryFence: number
  deletionReceiptId: string | null
  deletionReceiptDigest: string | null
  createdAt: Date
  updatedAt: Date
  retention: UploadRetentionEnvelope
  firstQuarantinedAt: Date | null
  firstRejectedAt: Date | null
  lastReferenceDetachedAt: Date | null
  firstFinalizedUnreferencedAt: Date | null
  malwareScheduleOriginAt: Date | null
  byteDeletionEligibleAt: Date | null
}>

/**
 * Root v7 is deliberately separate from ordinary v6 writer authority. Only
 * the hard-disabled P3.2D system path may construct this shape; existing
 * owner writers continue to use UploadRecord/v6 until the P3.4 migration.
 */
export type UploadRecordV7 = Readonly<
  Omit<UploadRecord, "targetSet" | "currentScanAttempt"> & {
    schemaVersion: typeof UPLOAD_SCHEMA_VERSION_V7
    targetSet: UploadTargetSet | UploadTargetSetV2
    currentScanAttempt: UploadMalwareClaimReceiptV1 | null
    scanAttemptReceipts: readonly UploadMalwareAttemptReceiptV1[]
  }
>

export type PersistedUploadRecord = UploadRecord | UploadRecordV7

export const UPLOAD_REFERENCE_STATES = ["ACTIVE", "DETACHED"] as const
export type UploadReferenceState = (typeof UPLOAD_REFERENCE_STATES)[number]

export const UPLOAD_REFERENCE_TYPES = [
  "PARENT_BINDING",
  "PUBLIC_BINDING",
  "MESSAGE_BINDING",
  "DELIVERY_BINDING",
  "EVIDENCE_BINDING",
] as const
export type UploadReferenceType = (typeof UPLOAD_REFERENCE_TYPES)[number]

export const UPLOAD_REFERENCE_SUBJECT_TYPES = [
  "service_gig",
  "service_publication",
  "conversation_message",
] as const
export type UploadReferenceSubjectType =
  (typeof UPLOAD_REFERENCE_SUBJECT_TYPES)[number]

export type ServiceMediaDraftBindingV1 = Readonly<{
  uploadId: string
  governanceEpoch: number
  displayOrder: number
  altText?: string
}>

export type UploadCommandEvidence = Readonly<{
  idempotencyKeyDigest: string
  commandDigest: string
  resultVersion: number
  resultingRootVersion: number
  resultingEpoch: number
}>

/** Binding-time authority snapshot captured on attach for P3.3 service media. */
export type ServiceMediaBindingEvidenceV3 = Readonly<{
  sourceManifestDigest: string
  governanceEpoch: number
  governanceSealDigest: string
  targetSetDigest: string
}>

export type ReorderUploadReferenceCommand = Readonly<{
  uploadId: string
  expectedUploadVersion: number
  referenceId: string
  expectedReferenceVersion: number
  displayOrder: number
  idempotencyKey: string
}>

export type UploadReferenceRecord = Readonly<{
  referenceId: string
  uploadId: string
  ownerUserId: InternalUserId
  purpose: UploadPurpose
  referenceType: UploadReferenceType
  resourceType: UploadParentType
  resourceId: string
  resourceVersion: number
  subjectType: UploadReferenceSubjectType | null
  subjectId: string | null
  subjectVersion: number | null
  displayOrder: number | null
  governanceEpoch: number | null
  altText: string | null
  sourceManifestDigest: string | null
  governanceSealDigest: string | null
  targetSetDigest: string | null
  lastOrderCommand: UploadCommandEvidence | null
  state: UploadReferenceState
  version: number
  attachedAt: Date
  detachedAt: Date | null
  attachCommand: UploadCommandEvidence
  detachCommand: UploadCommandEvidence | null
}>

export type UploadPublicBindingTargetIdentityV4 = Readonly<{
  manifestId: string
  manifestDigest: string
  objectVersion: string
  sha256: string
  sizeBytes: number
  detectedMimeType: "image/webp"
  sourceManifestDigest: string
  transformParametersDigest: string
  variantTransformAuthorityDigest: string
  immutableObjectProofDigest: string
}> &
  Readonly<
    | { variant: "THUMBNAIL"; targetMaximumWidth: 480 }
    | { variant: "PREVIEW"; targetMaximumWidth: 960 }
    | { variant: "PRIMARY"; targetMaximumWidth: 1600 }
  >

export type UploadPublicBindingTargetIdentitiesV4 = readonly [
  UploadPublicBindingTargetIdentityV4 &
    Readonly<{ variant: "THUMBNAIL"; targetMaximumWidth: 480 }>,
  UploadPublicBindingTargetIdentityV4 &
    Readonly<{ variant: "PREVIEW"; targetMaximumWidth: 960 }>,
  UploadPublicBindingTargetIdentityV4 &
    Readonly<{ variant: "PRIMARY"; targetMaximumWidth: 1600 }>,
]

/**
 * Canonical current-media authority captured by a schema-v4 public binding.
 * Storage provider, bucket, object key, URL, and provider payloads are
 * deliberately absent.
 */
export type UploadPublicBindingMediaAuthorityV4 = Readonly<{
  uploadId: string
  ownerUserId: InternalUserId
  purpose: "service_media"
  resourceType: "service_gig"
  resourceId: string
  /** Stable Service parent generation; publication revision is subjectVersion. */
  resourceVersion: 1
  parentAuthorityDigest: string
  sourceReferenceId: string
  sourceReferenceVersion: number
  sourceManifestId: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  sourceDetectedMimeType: "image/jpeg" | "image/png" | "image/webp"
  governanceEpoch: number
  governanceSealSchemaVersion: 3
  governanceSealDigest: string
  effectiveDecisionCount: 4
  effectiveDecisionSetDigest: string
  acceptedOrderWatermark: number
  targetSetSchemaVersion: 2
  targetSetDigest: string
  targets: UploadPublicBindingTargetIdentitiesV4
  retentionAuthorityEpoch: number
  holdEpoch: number
  activeHoldSetDigest: string
  deliveryFence: number
}>

/**
 * Publication-scoped canonical core. It intentionally does not contain the
 * final publication snapshot hash, avoiding the P4 circular-hash dependency.
 */
export type UploadPublicBindingMediaFreezeCoreV4 =
  UploadPublicBindingMediaAuthorityV4 &
    Readonly<{
      referenceId: string
      referenceType: "PUBLIC_BINDING"
      subjectType: "service_publication"
      subjectId: string
      subjectVersion: number
      displayOrder: number
      altText: string | null
      publicMediaRef: string
      mediaAuthorityDigest: string
    }>

/** Strict, distinct P4 public-publication authority; v2/v3 never promote. */
export type UploadPublicBindingReferenceV4 = Readonly<
  Omit<
    UploadReferenceRecord,
    | "purpose"
    | "referenceType"
    | "resourceType"
    | "subjectType"
    | "subjectId"
    | "subjectVersion"
    | "displayOrder"
    | "governanceEpoch"
    | "sourceManifestDigest"
    | "governanceSealDigest"
    | "targetSetDigest"
    | "lastOrderCommand"
  > &
    UploadPublicBindingMediaAuthorityV4 & {
      schemaVersion: typeof UPLOAD_REFERENCE_SCHEMA_VERSION_V4
      referenceType: "PUBLIC_BINDING"
      subjectType: "service_publication"
      subjectId: string
      subjectVersion: number
      displayOrder: number
      governanceEpoch: number
      altText: string | null
      publicMediaRef: string
      mediaAuthorityDigest: string
      mediaFreezeCoreDigest: string
      lastOrderCommand: null
    }
>

export type PersistedUploadReferenceRecord =
  UploadReferenceRecord | UploadPublicBindingReferenceV4

export const UPLOAD_HOLD_TYPES = [
  "LEGAL",
  "SECURITY",
  "FRAUD",
  "DISPUTE",
  "FINANCIAL",
  "ADMIN_REVIEW",
] as const
export type UploadHoldType = (typeof UPLOAD_HOLD_TYPES)[number]

export type UploadHoldRecord = Readonly<{
  holdId: string
  uploadId: string
  ownerUserId: InternalUserId
  holdType: UploadHoldType
  reasonCode: string
  sourceType: "SYSTEM" | "ADMIN" | "CASE"
  sourceIdentity: string
  blocksDelivery: boolean
  blocksDeletion: true
  state: "ACTIVE" | "CLEARED"
  version: number
  appliedAt: Date
  clearedAt: Date | null
  applyCommand: UploadCommandEvidence
  clearCommand: UploadCommandEvidence | null
}>

export const UPLOAD_CLEANUP_OUTCOMES = [
  "DELETED",
  "VERIFIED_ABSENT",
  "NOT_APPLICABLE_BY_LIVE_ROOT",
] as const
export type UploadCleanupOutcome = (typeof UPLOAD_CLEANUP_OUTCOMES)[number]

export type UploadDeletionObjectOutcome = Readonly<{
  manifestDigest: string
  role: "SOURCE" | UploadTargetRole
  variant: UploadTargetVariant | null
  outcome: Exclude<UploadCleanupOutcome, "NOT_APPLICABLE_BY_LIVE_ROOT">
  evidenceDigest: string
}>

export type UploadDeletionReceipt = Readonly<{
  receiptId: string
  receiptDigest: string
  uploadId: string
  deletionOperationId: string
  rootVersion: number
  sourceManifestDigest: string | null
  noSourceProofDigest: string | null
  targetSetDigest: string
  targetCount: number
  objectOutcomes: readonly UploadDeletionObjectOutcome[]
  cacheCleanup: Readonly<{
    outcome: UploadCleanupOutcome
    evidenceDigest: string
  }>
  deliveryReferenceCleanup: Readonly<{
    outcome: UploadCleanupOutcome
    evidenceDigest: string
  }>
  referenceEpoch: number
  activeReferenceCount: 0
  activeReferenceSetDigest: string
  holdEpoch: number
  activeHoldCount: 0
  activeHoldSetDigest: string
  governanceEpoch: number
  retentionClass: string
  retentionPolicyVersion: string
  retentionPolicyDigest: string
  cleanupAdapterId: string
  cleanupAdapterVersion: string
  completionEvidenceDigest: string
  completedAt: Date
  idempotencyKeyDigest: string
  commandDigest: string
  resultRootVersion: number
}>

export const UPLOAD_DELIVERY_MODES = [
  "OWNER_PRIVATE",
  "PARTICIPANT_PRIVATE",
  "INTERNAL_REVIEW",
  "PUBLIC_DERIVATIVE",
] as const
export type UploadDeliveryMode = (typeof UPLOAD_DELIVERY_MODES)[number]

export type UploadDeliveryAuthorization = Readonly<object>

export type UploadDeliveryTarget = Readonly<{
  uploadId: string
  role: UploadTargetRole
  variant: UploadTargetVariant
  storageProvider: UploadStorageProvider
  bucketCode: "private_finalized" | "public_derivative"
  objectKey: string
  objectVersion: string
  manifestDigest: string
}>
