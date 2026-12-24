import { createHash, randomUUID } from "node:crypto"

import {
  canonicalDigest,
  digestServiceMediaGovernanceCommand,
  isSha256Digest,
  UPLOAD_DIGEST_DOMAINS,
} from "@/lib/uploads/canonical"
import type {
  UploadDecisionType,
  UploadObjectManifest,
  UploadStorageProvider,
  UploadTargetVariant,
} from "@/lib/uploads/contracts"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
  serviceMediaTransformParametersDigest,
} from "@/lib/uploads/policy"
import {
  buildServiceMediaR2DerivativeObjectKey,
  digestServiceMediaR2DerivativeObjectIdentity,
} from "@/lib/uploads/derivative-key"
import type { VerifiedR2DerivativeReceiptV1 } from "@/lib/uploads/storage/r2-service-media"

export const GOVERNANCE_WORK_SCHEMA_VERSION = 1 as const
export const GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS = 5 as const

/** Attempt due offsets from immutable schedule origin (attempt 1..5). */
export const GOVERNANCE_WORK_RETRY_OFFSETS_MS = Object.freeze([
  60_000, 300_000, 900_000, 3_600_000, 21_600_000,
] as const)

export const GOVERNANCE_WORKER_PRINCIPAL_TYPE = "SYSTEM_WORKER" as const
export const GOVERNANCE_WORKER_PRINCIPAL_CODE =
  "service-media-governance-worker-v1" as const

export const GOVERNANCE_WORK_LEASE_DURATION_MS = Object.freeze({
  MEDIA_INTEGRITY: 5 * 60_000,
  IMAGE_SAFETY: 5 * 60_000,
  CONTENT_MODERATION: 5 * 60_000,
  DERIVATIVES: 10 * 60_000,
} as const)

export const UPLOAD_GOVERNANCE_WORK_STAGES = Object.freeze([
  "MEDIA_INTEGRITY",
  "IMAGE_SAFETY",
  "CONTENT_MODERATION",
  "DERIVATIVES",
] as const)
export type UploadGovernanceWorkStage =
  (typeof UPLOAD_GOVERNANCE_WORK_STAGES)[number]

export const UPLOAD_GOVERNANCE_WORK_STATUSES = Object.freeze([
  "PENDING",
  "LEASED",
  "RETRY_WAIT",
  "BLOCKED",
  "SUCCEEDED",
  "POLICY_REJECTED",
  "EXHAUSTED",
  "CANCELLED",
] as const)
export type UploadGovernanceWorkStatus =
  (typeof UPLOAD_GOVERNANCE_WORK_STATUSES)[number]

export const UPLOAD_GOVERNANCE_TERMINAL_WORK_STATUSES = Object.freeze([
  "SUCCEEDED",
  "POLICY_REJECTED",
  "EXHAUSTED",
  "CANCELLED",
] as const)

export const UPLOAD_GOVERNANCE_FAILURE_CLASSES = Object.freeze([
  "USER_REJECTED_CONTENT",
  "MALWARE_DETECTED",
  "IMAGE_POLICY_REJECTED",
  "DEPENDENCY_UNAVAILABLE",
  "PROVIDER_TIMEOUT",
  "MALFORMED_PROVIDER_RESPONSE",
  "R2_FAILURE",
  "DERIVATIVE_FAILURE",
  "CORRUPT_SOURCE",
  "INTEGRITY_MISMATCH",
] as const)
export type UploadGovernanceFailureClass =
  (typeof UPLOAD_GOVERNANCE_FAILURE_CLASSES)[number]

export const UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS = Object.freeze([
  "RETRYABLE_TO_MAX_FIVE",
  "IMMEDIATE_DEPENDENCY_BLOCK",
  "TERMINAL_REJECT",
  "TERMINAL_SECURITY_FENCE",
] as const)
export type UploadGovernanceFailureDisposition =
  (typeof UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS)[number]

export const UPLOAD_GOVERNANCE_WORK_ATTEMPT_RESULTS = Object.freeze([
  "SAFE",
  "POLICY_REJECTED",
  "RETRYABLE_FAILURE",
  "TERMINAL_FAILURE",
] as const)
export type UploadGovernanceWorkAttemptResult =
  (typeof UPLOAD_GOVERNANCE_WORK_ATTEMPT_RESULTS)[number]

export const UPLOAD_GOVERNANCE_STAGED_TARGET_DISPOSITIONS = Object.freeze([
  "NONE",
  "ACTIVE_PRIVATE",
  "COMMITTED",
  "ORPHAN_RECONCILIATION_REQUIRED",
] as const)
export type UploadGovernanceStagedTargetDisposition =
  (typeof UPLOAD_GOVERNANCE_STAGED_TARGET_DISPOSITIONS)[number]

export const SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_CLASS =
  "service-media-staged-derivative-byte-v1" as const
export const SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION = "v1" as const

export const TEST_FAKE_EXTERNAL_POLICY_OUTCOME_CODES = Object.freeze([
  "TEST_FAKE_SAFE",
  "TEST_FAKE_REJECTED",
  "TEST_FAKE_ERROR",
] as const)
export type TestFakeExternalPolicyOutcomeCode =
  (typeof TEST_FAKE_EXTERNAL_POLICY_OUTCOME_CODES)[number]

export const P3_2A_FAKE_PROVIDER_REGISTRY = Object.freeze({
  MALWARE_SCAN: Object.freeze({
    authorityClass: "TEST_FAKE" as const,
    providerCode: "test-fake-malware-v1",
    providerContractVersion: "test-fake-malware-contract-v1",
    endpointCode: "test-fake-synchronous-file-v1",
    scanPolicyId: "service-media-malware-v1",
    scanPolicyVersion: "v1",
  }),
  MEDIA_INTEGRITY: Object.freeze({
    engineAuthorityClass: "TEST_FAKE" as const,
    engineCode: "test-fake-media-integrity-v1",
    engineContractVersion: "test-fake-media-integrity-contract-v1",
  }),
  IMAGE_SAFETY: Object.freeze({
    providerAuthorityClass: "TEST_FAKE" as const,
    providerCode: "test-fake-image-safety-v1",
    providerContractVersion: "test-fake-image-safety-contract-v1",
    policyId: "service-media-image-safety-v1",
    policyVersion: "v1",
  }),
  CONTENT_MODERATION: Object.freeze({
    providerAuthorityClass: "TEST_FAKE" as const,
    providerCode: "test-fake-content-moderation-v1",
    providerContractVersion: "test-fake-content-moderation-contract-v1",
    policyId: "service-media-moderation-v1",
    policyVersion: "v1",
  }),
  DERIVATIVES: Object.freeze({
    engineAuthorityClass: "TEST_FAKE" as const,
    engineCode: "test-fake-derivatives-v1",
    engineContractVersion: "test-fake-derivatives-contract-v1",
  }),
} as const)

export const P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY = Object.freeze({
  MEDIA_INTEGRITY: Object.freeze({
    engineAuthorityClass: "PRODUCTION" as const,
    engineCode: "service-media-sharp-inspection-v1",
    engineContractVersion: "service-media-image-engine-contract-v1",
    policyId: "service-media-integrity-v1",
    policyVersion: "v1",
  }),
  DERIVATIVES: Object.freeze({
    engineAuthorityClass: "PRODUCTION" as const,
    engineCode: "service-media-sharp-derivatives-v1",
    engineContractVersion: "service-media-image-engine-contract-v1",
    policyId: "service-media-derivatives-v1",
    policyVersion: "v1",
  }),
} as const)

const P3_2B_PRODUCTION_MEDIA_INTEGRITY_FAILURE_PAIRS = Object.freeze({
  UNSUPPORTED_MEDIA_TYPE: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  SOURCE_TOO_LARGE: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_DIMENSION_LIMIT: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_PIXEL_LIMIT: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  ANIMATED_IMAGE_REJECTED: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  MALFORMED_IMAGE: Object.freeze({
    failureClass: "CORRUPT_SOURCE",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_DECODE_FAILED: Object.freeze({
    failureClass: "CORRUPT_SOURCE",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_RESOURCE_LIMIT: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_ENGINE_PROCESS_FAILED: Object.freeze({
    failureClass: "DEPENDENCY_UNAVAILABLE",
    failureDisposition: "RETRYABLE_TO_MAX_FIVE",
  }),
  IMAGE_ENGINE_TIMEOUT: Object.freeze({
    failureClass: "DEPENDENCY_UNAVAILABLE",
    failureDisposition: "RETRYABLE_TO_MAX_FIVE",
  }),
} as const)

const P3_2B_PRODUCTION_MEDIA_INTEGRITY_AUTHORITY_FINGERPRINT_DIGEST =
  digestServiceMediaGovernanceCommand({
    authorityClass:
      P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
        .engineAuthorityClass,
    authorityCode:
      P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY.engineCode,
    authorityContractVersion:
      P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
        .engineContractVersion,
  })

export const P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY = Object.freeze({
  authorityClass: "PRODUCTION" as const,
  providerCode: "cloudmersive-virus-v1",
  providerContractVersion: "cloudmersive-virus-scan-file-v1",
  endpointCode: "virus-scan-file-v1",
  scanPolicyId: "service-media-malware-v1",
  scanPolicyVersion: "v1",
} as const)

export const P3_2C_PRODUCTION_R2_DERIVATIVE_AUTHORITY = Object.freeze({
  authorityClass: "PRODUCTION" as const,
  storageProvider: "R2" as const,
  logicalBucketCode: "public_derivative" as const,
  storageContractVersion: "service-media-r2-immutable-object-v1",
  objectKeyVersion: "v1",
} as const)

export const SERVICE_MEDIA_EXECUTION_AUTHORITY_MODES = Object.freeze([
  "TEST_FAKE",
  "PRODUCTION",
] as const)
export type ServiceMediaExecutionAuthorityMode =
  (typeof SERVICE_MEDIA_EXECUTION_AUTHORITY_MODES)[number]

/**
 * Closed work-provider registry. Production policy authorities are deliberately
 * absent until a later, separately-authorized runtime activation supplies both
 * image-safety and moderation as one coherent bundle.
 */
export const SERVICE_MEDIA_GOVERNANCE_WORK_PROVIDER_REGISTRY = Object.freeze({
  TEST_FAKE: Object.freeze({
    MEDIA_INTEGRITY: P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY.engineCode,
    IMAGE_SAFETY: P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY.providerCode,
    CONTENT_MODERATION:
      P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION.providerCode,
    DERIVATIVES: P3_2A_FAKE_PROVIDER_REGISTRY.DERIVATIVES.engineCode,
  }),
  PRODUCTION: Object.freeze({
    MEDIA_INTEGRITY:
      P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY.engineCode,
    IMAGE_SAFETY: null,
    CONTENT_MODERATION: null,
    DERIVATIVES:
      P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.DERIVATIVES.engineCode,
  }),
} as const)

export type ServiceMediaTargetStorageAuthorityV1 =
  "TEST_FAKE" | "P3_2C_PRODUCTION_R2"

export type ServiceMediaTargetValidationOptionsV2 = Readonly<{
  authorityClass?: "TEST_FAKE" | "PRODUCTION"
  decoderFingerprintDigest?: string
  storageAuthority?: ServiceMediaTargetStorageAuthorityV1
}>

export const SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID =
  "service-media-derivative-bind-v1" as const
export const SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION = "v1" as const

export type ServiceMediaExactTargetSlot = Readonly<
  | {
      variant: "THUMBNAIL"
      targetMaximumWidth: 480
      relationshipType: "THUMBNAIL_DERIVATIVE"
    }
  | {
      variant: "PREVIEW"
      targetMaximumWidth: 960
      relationshipType: "SANITIZED_DERIVATIVE"
    }
  | {
      variant: "PRIMARY"
      targetMaximumWidth: 1600
      relationshipType: "SANITIZED_DERIVATIVE"
    }
>

export const SERVICE_MEDIA_EXACT_TARGET_SLOTS: readonly ServiceMediaExactTargetSlot[] =
  Object.freeze([
    Object.freeze({
      variant: "THUMBNAIL" as const,
      targetMaximumWidth: 480 as const,
      relationshipType: "THUMBNAIL_DERIVATIVE" as const,
    }),
    Object.freeze({
      variant: "PREVIEW" as const,
      targetMaximumWidth: 960 as const,
      relationshipType: "SANITIZED_DERIVATIVE" as const,
    }),
    Object.freeze({
      variant: "PRIMARY" as const,
      targetMaximumWidth: 1600 as const,
      relationshipType: "SANITIZED_DERIVATIVE" as const,
    }),
  ])

export {
  SERVICE_MEDIA_FAKE_TRANSFORM_PARAMETERS_DIGESTS,
  serviceMediaTransformParametersDigest,
} from "@/lib/uploads/policy"

export type GovernanceWorkerPrincipal = Readonly<{
  principalType: typeof GOVERNANCE_WORKER_PRINCIPAL_TYPE
  principalCode: typeof GOVERNANCE_WORKER_PRINCIPAL_CODE
  leaseOwnerId: string
}>

export type GovernanceLeaseOwnership = Readonly<{
  principalCode: typeof GOVERNANCE_WORKER_PRINCIPAL_CODE
  leaseOwnerId: string
  leaseId: string
}>

export type UploadGovernanceClaimReceiptV1 = Readonly<{
  schemaVersion: 1
  workId: string
  uploadId: string
  stage: UploadGovernanceWorkStage
  expectedWorkVersion: number
  claimedWorkVersion: number
  expectedRootVersion: number
  rootVersionAtClaim: number
  governanceEpochAtClaim: number
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  policyId: string
  policyVersion: string
  policyDigest: string
  providerCode: string
  attemptId: string
  leaseId: string
  leaseOwnerId: string
  attemptNumber: number
  workerPrincipalCode: typeof GOVERNANCE_WORKER_PRINCIPAL_CODE
  claimedAt: Date
  expiresAt: Date
  claimReceiptDigest: string
}>

export type UploadGovernanceWorkAttemptReceiptV1 = Readonly<{
  claim: UploadGovernanceClaimReceiptV1
  result: UploadGovernanceWorkAttemptResult
  failureClass: UploadGovernanceFailureClass | null
  failureDisposition: UploadGovernanceFailureDisposition | null
  failureCode: string | null
  normalizedEvidenceDigest: string | null
  finishedAt: Date
  attemptReceiptDigest: string
}>

export type ImmutableObjectProofV1 = Readonly<{
  schemaVersion: 1
  storageProvider: UploadStorageProvider
  logicalBucketCode: "public_derivative"
  objectIdentityDigest: string
  applicationObjectVersion: string
  storageEntityTag: string
  exactSizeBytes: number
  sha256: string
  contentType: "image/webp"
  sourceManifestDigest: string
  transformParametersDigest: string
  variantTransformAuthorityDigest: string
  technicalVariant: UploadTargetVariant
  targetMaximumWidth: 480 | 960 | 1600
  conditionalCreate: true
  postWriteReadVerified: true
  verifiedAt: Date
  proofDigest: string
}>

export type UploadTargetObjectManifestV2 = Readonly<{
  schemaVersion: 2
  manifestId: string
  manifestDigest: string
  role: "PUBLIC_DERIVATIVE"
  variant: UploadTargetVariant
  storageProvider: UploadStorageProvider
  bucketCode: "public_derivative"
  objectKey: string
  objectVersion: string
  checksumAlgorithm: "sha256"
  checksumDigest: string
  actualSizeBytes: number
  detectedMimeType: "image/webp"
  sourceManifestDigest: string
  relationshipType: "THUMBNAIL_DERIVATIVE" | "SANITIZED_DERIVATIVE"
  transformPolicyId: typeof SERVICE_MEDIA_DERIVATIVE_POLICY_ID
  transformPolicyVersion: "v1"
  transformParametersDigest: string
  bindingPolicyId: typeof SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID
  bindingPolicyVersion: typeof SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION
  boundAtIso: string
  targetMaximumWidth: 480 | 960 | 1600
  variantTransformAuthorityDigest: string
  immutableObjectProof: ImmutableObjectProofV1
}>

export type UploadTargetSetV2 = Readonly<{
  schemaVersion: 2
  sourceManifestDigest: string
  targetCount: 3
  targetSetDigest: string
  targets: readonly UploadTargetObjectManifestV2[]
}>

export type NormalizedMalwareEvidenceV1 = Readonly<{
  schemaVersion: 1
  decisionType: "MALWARE_SCAN"
  authorityClass: "TEST_FAKE" | "PRODUCTION"
  providerCode: string
  providerContractVersion: string
  endpointCode: string
  scanPolicyId: string
  scanPolicyVersion: string
  scanPolicyDigest: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  attemptId: string
  leaseId: string
  leaseOwnerId: string
  claimReceiptDigest: string
  rootVersionAtClaim: number
  governanceEpochAtClaim: number
  result: "SAFE" | "MALWARE_DETECTED" | "ERROR"
  detectionCount: number | null
  failureClass: UploadGovernanceFailureClass | null
  failureDisposition: UploadGovernanceFailureDisposition | null
  failureCode: string | null
  observedAt: Date
  evidenceDigest: string
}>

export type ServiceMediaInspectionEvidenceV1 = Readonly<{
  schemaVersion: 1
  decisionType: "MEDIA_INTEGRITY"
  engineAuthorityClass: "TEST_FAKE" | "PRODUCTION"
  engineCode: string
  engineContractVersion: string
  workId: string
  workVersionAtClaim: number
  attemptId: string
  leaseId: string
  leaseOwnerId: string
  claimReceiptDigest: string
  rootVersionAtClaim: number
  governanceEpochAtClaim: number
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  detectedMimeType: "image/jpeg" | "image/png" | "image/webp"
  orientedWidth: number
  orientedHeight: number
  decodedPixels: number
  frameCount: 1
  hasAlpha: boolean
  byteParserPolicyId: "service-media-container-v1"
  byteParserPolicyVersion: "v1"
  decoderPolicyId: "service-media-integrity-v1"
  decoderPolicyVersion: "v1"
  decoderPolicyDigest: string
  decoderFingerprintDigest: string
  observedAt: Date
  evidenceDigest: string
}>

export type NormalizedExternalPolicyEvidenceV1 = Readonly<{
  schemaVersion: 1
  decisionType: "IMAGE_SAFETY" | "CONTENT_MODERATION"
  providerAuthorityClass: "TEST_FAKE" | "PRODUCTION"
  providerCode: string
  providerContractVersion: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  workId: string
  workVersionAtClaim: number
  attemptId: string
  leaseId: string
  leaseOwnerId: string
  claimReceiptDigest: string
  rootVersionAtClaim: number
  governanceEpochAtClaim: number
  policyId: string
  policyVersion: string
  policyDigest: string
  result: "SAFE" | "REJECTED" | "ERROR"
  normalizedOutcomeCode: string
  normalizedScore: null
  observedAt: Date
  evidenceDigest: string
}>

export type NormalizedGovernanceFailureEvidenceV1 = Readonly<{
  schemaVersion: 1
  decisionType: UploadDecisionType
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  workId: string | null
  workVersionAtClaim: number | null
  attemptId: string
  leaseId: string
  leaseOwnerId: string
  claimReceiptDigest: string
  rootVersionAtClaim: number
  governanceEpochAtClaim: number
  policyId: string
  policyVersion: string
  policyDigest: string
  authorityClass: "TEST_FAKE" | "PRODUCTION"
  authorityCode: string
  authorityContractVersion: string
  authorityFingerprintDigest: string
  failureClass: UploadGovernanceFailureClass
  failureDisposition: UploadGovernanceFailureDisposition
  failureCode: string
  observedAt: Date
  evidenceDigest: string
}>

export type NormalizedGovernanceDecisionEvidenceV1 =
  | Readonly<{ kind: "MALWARE_RESULT"; evidence: NormalizedMalwareEvidenceV1 }>
  | Readonly<{
      kind: "MEDIA_INTEGRITY_SAFE"
      evidence: ServiceMediaInspectionEvidenceV1
    }>
  | Readonly<{
      kind: "EXTERNAL_POLICY_RESULT"
      evidence: NormalizedExternalPolicyEvidenceV1
    }>
  | Readonly<{
      kind: "GOVERNANCE_FAILURE"
      evidence: NormalizedGovernanceFailureEvidenceV1
    }>

export type UploadGovernanceWorkRecordV1 = Readonly<{
  workId: string
  uploadId: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  stage: UploadGovernanceWorkStage
  status: UploadGovernanceWorkStatus
  policyId: string
  policyVersion: string
  policyDigest: string
  providerCode: string
  rootVersionAtEnqueue: number
  governanceEpochAtEnqueue: number
  scheduleOriginAt: Date
  nextAttemptAt: Date | null
  attemptCount: number
  activeLease: UploadGovernanceClaimReceiptV1 | null
  attempts: readonly UploadGovernanceWorkAttemptReceiptV1[]
  stagedTargets: readonly UploadTargetObjectManifestV2[]
  stagedTargetDisposition: UploadGovernanceStagedTargetDisposition
  stagedTargetRetentionClass: typeof SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_CLASS
  stagedTargetRetentionPolicyVersion: typeof SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION
  stagedTargetRetentionPolicyDigest: string
  stagedTargetRetentionAnchorAt: Date | null
  stagedTargetDeletionEligibleAt: Date | null
  version: number
  createdAt: Date
  updatedAt: Date
}>

export type GovernanceWorkResultAuthority = Readonly<{
  workId: string
  expectedWorkVersion: number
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
  attemptId: string
  lease: GovernanceLeaseOwnership
  claimReceipt: UploadGovernanceClaimReceiptV1
}>

export type GovernanceWorkStaleDiscardReason =
  | "WORK_NOT_FOUND"
  | "WORK_VERSION_MISMATCH"
  | "ROOT_VERSION_MISMATCH"
  | "GOVERNANCE_EPOCH_MISMATCH"
  | "SOURCE_IDENTITY_MISMATCH"
  | "POLICY_MISMATCH"
  | "STAGE_MISMATCH"
  | "LEASE_OWNER_MISMATCH"
  | "LEASE_ID_MISMATCH"
  | "LEASE_EXPIRED"
  | "ATTEMPT_ID_MISMATCH"
  | "CLAIM_RECEIPT_MISMATCH"
  | "TERMINAL_WORK"
  | "NOT_LEASED"

export type GovernanceWorkStaleDiscardEvent = Readonly<{
  actionCode: "upload.governance_result.stale_discarded"
  workId: string
  reason: GovernanceWorkStaleDiscardReason
  occurredAt: Date
}>

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const OBJECT_KEY_PATTERN = /^[^:\s\\/]+(?:\/[^:\s\\/]+)*$/u

function hasExactDataKeys(value: object, expected: readonly string[]): boolean {
  const descriptors = Object.getOwnPropertyDescriptors(value)
  return (
    Object.getOwnPropertySymbols(value).length === 0 &&
    Object.keys(descriptors).sort().join("|") ===
      [...expected].sort().join("|") &&
    Object.values(descriptors).every(
      (descriptor) =>
        descriptor.enumerable &&
        "value" in descriptor &&
        descriptor.get === undefined &&
        descriptor.set === undefined
    )
  )
}

function isPlainExactRecord(
  value: unknown,
  expected: readonly string[]
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype &&
    hasExactDataKeys(value, expected)
  )
}

function isFiniteDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function isSafePositiveInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0
}

export function governanceWorkProviderCodeForStage(
  stage: UploadGovernanceWorkStage
): string
export function governanceWorkProviderCodeForStage(
  stage: UploadGovernanceWorkStage,
  mode: ServiceMediaExecutionAuthorityMode
): string | null
export function governanceWorkProviderCodeForStage(
  stage: UploadGovernanceWorkStage,
  mode: ServiceMediaExecutionAuthorityMode = "TEST_FAKE"
): string | null {
  return SERVICE_MEDIA_GOVERNANCE_WORK_PROVIDER_REGISTRY[mode][stage]
}

export function governanceWorkProviderCodeMatchesStage(
  stage: UploadGovernanceWorkStage,
  providerCode: string
): boolean {
  return SERVICE_MEDIA_EXECUTION_AUTHORITY_MODES.some(
    (mode) => governanceWorkProviderCodeForStage(stage, mode) === providerCode
  )
}

export function classifyGovernanceWorkProviderCode(
  stage: UploadGovernanceWorkStage,
  providerCode: string
): ServiceMediaExecutionAuthorityMode | null {
  const matches = SERVICE_MEDIA_EXECUTION_AUTHORITY_MODES.filter(
    (mode) => governanceWorkProviderCodeForStage(stage, mode) === providerCode
  )
  return matches.length === 1 ? matches[0]! : null
}

function deterministicJitterMs(identity: string, offsetMs: number): number {
  const hash = createHash("sha256").update(identity, "utf8").digest("hex")
  const bucket = Number.parseInt(hash.slice(0, 8), 16)
  const maxJitter = Math.floor(offsetMs * 0.1)
  return bucket % (maxJitter + 1)
}

export function governanceWorkRetryOffsetMs(
  attemptNumber: number
): number | null {
  if (
    !Number.isSafeInteger(attemptNumber) ||
    attemptNumber < 1 ||
    attemptNumber > GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS
  ) {
    return null
  }
  return GOVERNANCE_WORK_RETRY_OFFSETS_MS[attemptNumber - 1] ?? null
}

export function computeGovernanceWorkNextAttemptAt(
  scheduleOriginAt: Date,
  attemptNumber: number,
  jitterIdentity: string
): Date | null {
  const offset = governanceWorkRetryOffsetMs(attemptNumber)
  if (offset === null || !(scheduleOriginAt instanceof Date)) return null
  const jitter = deterministicJitterMs(jitterIdentity, offset)
  return new Date(scheduleOriginAt.getTime() + offset + jitter)
}

export function isGovernanceWorkTerminalStatus(
  status: UploadGovernanceWorkStatus
): boolean {
  return (
    UPLOAD_GOVERNANCE_TERMINAL_WORK_STATUSES as readonly string[]
  ).includes(status)
}

export function isServerInternalGovernanceWorkerPrincipal(
  principal: Readonly<{
    principalType?: unknown
    principalCode?: unknown
    leaseOwnerId?: unknown
  }>
): principal is GovernanceWorkerPrincipal {
  return (
    principal.principalType === GOVERNANCE_WORKER_PRINCIPAL_TYPE &&
    principal.principalCode === GOVERNANCE_WORKER_PRINCIPAL_CODE &&
    typeof principal.leaseOwnerId === "string" &&
    TOKEN_PATTERN.test(principal.leaseOwnerId) &&
    principal.leaseOwnerId.length >= 8
  )
}

export function rejectNonServerGovernanceWorkerPrincipal(
  principal: Readonly<{ principalType?: unknown }>
): boolean {
  return principal.principalType !== GOVERNANCE_WORKER_PRINCIPAL_TYPE
}

export function leaseOwnershipMatches(
  left: GovernanceLeaseOwnership,
  right: GovernanceLeaseOwnership
): boolean {
  return (
    left.principalCode === right.principalCode &&
    left.leaseOwnerId === right.leaseOwnerId &&
    left.leaseId === right.leaseId
  )
}

export function digestGovernanceClaimReceipt(
  receipt: Omit<UploadGovernanceClaimReceiptV1, "claimReceiptDigest">
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.GOVERNANCE_CLAIM_RECEIPT, 1, {
    ...receipt,
    claimedAt: receipt.claimedAt.toISOString(),
    expiresAt: receipt.expiresAt.toISOString(),
  })
}

export function digestGovernanceAttemptReceipt(
  receipt: Omit<UploadGovernanceWorkAttemptReceiptV1, "attemptReceiptDigest">
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.GOVERNANCE_ATTEMPT_RECEIPT, 1, {
    result: receipt.result,
    failureClass: receipt.failureClass,
    failureDisposition: receipt.failureDisposition,
    failureCode: receipt.failureCode,
    normalizedEvidenceDigest: receipt.normalizedEvidenceDigest,
    finishedAt: receipt.finishedAt.toISOString(),
    claimReceiptDigest: receipt.claim.claimReceiptDigest,
  })
}

export function digestImmutableObjectProof(
  proof: Omit<ImmutableObjectProofV1, "proofDigest">
): string {
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.IMMUTABLE_OBJECT_PROOF, 1, {
    ...proof,
    verifiedAt: proof.verifiedAt.toISOString(),
  })
}

export function digestServiceMediaTargetManifestV2(
  manifest: Omit<UploadTargetObjectManifestV2, "manifestDigest">
): string {
  const proof = manifest.immutableObjectProof
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.TARGET_MANIFEST, 2, {
    ...manifest,
    immutableObjectProof: {
      ...proof,
      verifiedAt: proof.verifiedAt.toISOString(),
    },
  })
}

export type VariantTransformAuthorityInput = Readonly<{
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  transformPolicyId: string
  transformPolicyVersion: string
  transformParametersDigest: string
  technicalVariant: UploadTargetVariant
  targetMaximumWidth: 480 | 960 | 1600
  relationshipType: "THUMBNAIL_DERIVATIVE" | "SANITIZED_DERIVATIVE"
}>

export function digestVariantTransformAuthority(
  input: VariantTransformAuthorityInput
): string {
  return canonicalDigest(
    UPLOAD_DIGEST_DOMAINS.VARIANT_TRANSFORM_AUTHORITY,
    1,
    input
  )
}

export function computeServiceMediaVariantTransformAuthority(
  source: Pick<
    UploadObjectManifest,
    "manifestDigest" | "objectVersion" | "checksumDigest"
  >,
  slot: ServiceMediaExactTargetSlot,
  options?: Readonly<{
    authorityClass?: "TEST_FAKE" | "PRODUCTION"
    decoderFingerprintDigest?: string
  }>
): string {
  const transformParametersDigest =
    options?.authorityClass === "PRODUCTION"
      ? serviceMediaTransformParametersDigest(slot.variant, {
          authorityClass: "PRODUCTION",
          decoderFingerprintDigest: options.decoderFingerprintDigest,
        })
      : serviceMediaTransformParametersDigest(slot.variant)
  return digestVariantTransformAuthority({
    sourceManifestDigest: source.manifestDigest,
    sourceObjectVersion: source.objectVersion,
    sourceSha256: source.checksumDigest,
    transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    transformPolicyVersion: "v1",
    transformParametersDigest,
    technicalVariant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
    relationshipType: slot.relationshipType,
  })
}

const TARGET_VALIDATION_OPTION_KEYS = Object.freeze([
  "authorityClass",
  "decoderFingerprintDigest",
  "storageAuthority",
] as const)

function resolveTargetStorageAuthority(
  options?: ServiceMediaTargetValidationOptionsV2
): ServiceMediaTargetStorageAuthorityV1 {
  if (options === undefined) {
    return "TEST_FAKE"
  }
  if (
    Object.getPrototypeOf(options) !== Object.prototype ||
    Object.getOwnPropertySymbols(options).length !== 0
  ) {
    throw new TypeError("Invalid target validation options")
  }
  const descriptors = Object.getOwnPropertyDescriptors(options)
  const keys = Object.keys(descriptors)
  if (
    keys.some(
      (key) =>
        !(TARGET_VALIDATION_OPTION_KEYS as readonly string[]).includes(key)
    ) ||
    Object.values(descriptors).some(
      (descriptor) =>
        !descriptor.enumerable ||
        !("value" in descriptor) ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined
    ) ||
    (options.storageAuthority !== undefined &&
      options.storageAuthority !== "TEST_FAKE" &&
      options.storageAuthority !== "P3_2C_PRODUCTION_R2") ||
    (options.authorityClass !== undefined &&
      options.authorityClass !== "TEST_FAKE" &&
      options.authorityClass !== "PRODUCTION") ||
    (options.decoderFingerprintDigest !== undefined &&
      !isSha256Digest(options.decoderFingerprintDigest)) ||
    (options.authorityClass === "PRODUCTION") !==
      (options.decoderFingerprintDigest !== undefined)
  ) {
    throw new TypeError("Invalid target validation options")
  }
  return options.storageAuthority ?? "TEST_FAKE"
}

function isProductionR2TargetValidation(
  options?: ServiceMediaTargetValidationOptionsV2
): boolean {
  try {
    return (
      resolveTargetStorageAuthority(options) === "P3_2C_PRODUCTION_R2" &&
      options?.authorityClass === "PRODUCTION" &&
      isSha256Digest(options.decoderFingerprintDigest)
    )
  } catch {
    return false
  }
}

const R2_RECEIPT_KEYS = Object.freeze([
  "identity",
  "storageEntityTag",
  "recomputedSizeBytes",
  "recomputedSha256",
  "postWriteReadVerified",
  "proofMethod",
  "verifiedAt",
  "conditionalCreate",
] as const)

const R2_DERIVATIVE_IDENTITY_KEYS = Object.freeze([
  "storageProvider",
  "logicalBucketCode",
  "objectKey",
  "objectIdentityDigest",
  "applicationObjectVersion",
  "expectedSizeBytes",
  "expectedSha256",
  "expectedContentType",
  "sourceManifestDigest",
  "sourceObjectVersion",
  "sourceSha256",
  "transformParametersDigest",
  "variantTransformAuthorityDigest",
  "technicalVariant",
  "targetMaximumWidth",
] as const)

const NORMALIZED_R2_ETAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u

function isExactR2DerivativeSlot(variant: unknown, width: unknown): boolean {
  return (
    (variant === "THUMBNAIL" && width === 480) ||
    (variant === "PREVIEW" && width === 960) ||
    (variant === "PRIMARY" && width === 1600)
  )
}

export function buildImmutableObjectProofFromR2Receipt(
  receipt: VerifiedR2DerivativeReceiptV1,
  hmacSecretBase64Url: string
): ImmutableObjectProofV1 | null {
  try {
    if (
      !isPlainExactRecord(receipt, R2_RECEIPT_KEYS) ||
      !isPlainExactRecord(receipt.identity, R2_DERIVATIVE_IDENTITY_KEYS)
    ) {
      return null
    }
    const identity = receipt.identity
    if (
      identity.storageProvider !== "R2" ||
      identity.logicalBucketCode !== "public_derivative" ||
      typeof identity.objectKey !== "string" ||
      !/^d\/v1\/[0-9a-f]{64}$/u.test(identity.objectKey) ||
      !isSha256Digest(identity.objectIdentityDigest) ||
      !isSafePositiveInteger(identity.expectedSizeBytes) ||
      identity.expectedSizeBytes > 16_777_216 ||
      !isSha256Digest(identity.expectedSha256) ||
      identity.applicationObjectVersion !==
        `sha256-${identity.expectedSha256}` ||
      identity.expectedContentType !== "image/webp" ||
      !isSha256Digest(identity.sourceManifestDigest) ||
      typeof identity.sourceObjectVersion !== "string" ||
      !TOKEN_PATTERN.test(identity.sourceObjectVersion) ||
      !isSha256Digest(identity.sourceSha256) ||
      !isSha256Digest(identity.transformParametersDigest) ||
      !isSha256Digest(identity.variantTransformAuthorityDigest) ||
      !isExactR2DerivativeSlot(
        identity.technicalVariant,
        identity.targetMaximumWidth
      ) ||
      typeof receipt.storageEntityTag !== "string" ||
      !NORMALIZED_R2_ETAG_PATTERN.test(receipt.storageEntityTag) ||
      receipt.recomputedSha256 !== identity.expectedSha256 ||
      receipt.recomputedSizeBytes !== identity.expectedSizeBytes ||
      receipt.postWriteReadVerified !== true ||
      receipt.proofMethod !== "HEAD_IFMATCH_FULL_GET_FINAL_HEAD_V1" ||
      receipt.conditionalCreate !== true ||
      !isFiniteDate(receipt.verifiedAt)
    ) {
      return null
    }
    let recomputedIdentityDigest: string
    let recomputedKey: string
    let recomputedVariantAuthorityDigest: string
    try {
      recomputedIdentityDigest = digestServiceMediaR2DerivativeObjectIdentity({
        sourceManifestDigest: identity.sourceManifestDigest,
        sourceObjectVersion: identity.sourceObjectVersion,
        sourceSha256: identity.sourceSha256,
        transformParametersDigest: identity.transformParametersDigest,
        variant: identity.technicalVariant,
        targetMaximumWidth: identity.targetMaximumWidth,
      })
      recomputedKey = buildServiceMediaR2DerivativeObjectKey({
        objectIdentityDigest: recomputedIdentityDigest,
        hmacSecretBase64Url,
      })
      recomputedVariantAuthorityDigest = digestVariantTransformAuthority({
        sourceManifestDigest: identity.sourceManifestDigest,
        sourceObjectVersion: identity.sourceObjectVersion,
        sourceSha256: identity.sourceSha256,
        transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
        transformPolicyVersion: "v1",
        transformParametersDigest: identity.transformParametersDigest,
        technicalVariant: identity.technicalVariant,
        targetMaximumWidth: identity.targetMaximumWidth,
        relationshipType:
          identity.technicalVariant === "THUMBNAIL"
            ? "THUMBNAIL_DERIVATIVE"
            : "SANITIZED_DERIVATIVE",
      })
    } catch {
      return null
    }
    if (
      recomputedIdentityDigest !== identity.objectIdentityDigest ||
      recomputedKey !== identity.objectKey ||
      recomputedVariantAuthorityDigest !==
        identity.variantTransformAuthorityDigest
    ) {
      return null
    }
    const facts = Object.freeze({
      schemaVersion: 1 as const,
      storageProvider: P3_2C_PRODUCTION_R2_DERIVATIVE_AUTHORITY.storageProvider,
      logicalBucketCode:
        P3_2C_PRODUCTION_R2_DERIVATIVE_AUTHORITY.logicalBucketCode,
      objectIdentityDigest: identity.objectIdentityDigest,
      applicationObjectVersion: identity.applicationObjectVersion,
      storageEntityTag: receipt.storageEntityTag,
      exactSizeBytes: receipt.recomputedSizeBytes,
      sha256: receipt.recomputedSha256,
      contentType: identity.expectedContentType,
      sourceManifestDigest: identity.sourceManifestDigest,
      transformParametersDigest: identity.transformParametersDigest,
      variantTransformAuthorityDigest: identity.variantTransformAuthorityDigest,
      technicalVariant: identity.technicalVariant,
      targetMaximumWidth: identity.targetMaximumWidth,
      conditionalCreate: true as const,
      postWriteReadVerified: true as const,
      verifiedAt: new Date(receipt.verifiedAt.getTime()),
    })
    return Object.freeze({
      ...facts,
      proofDigest: digestImmutableObjectProof(facts),
    })
  } catch {
    return null
  }
}

const R2_SOURCE_RETRYABLE_FAILURE_CODES = Object.freeze([
  "R2_SOURCE_TIMEOUT",
  "R2_SOURCE_RATE_LIMITED",
  "R2_SOURCE_NETWORK_UNAVAILABLE",
  "R2_SOURCE_INTERNAL_FAILURE",
  "R2_SOURCE_BODY_READ_FAILURE",
  "R2_SOURCE_PREMATURE_EOF",
  "R2_SOURCE_INCOMPLETE_BODY",
  "R2_SOURCE_CLIENT_DISCONNECT",
] as const)
const R2_SOURCE_DEPENDENCY_BLOCK_FAILURE_CODES = Object.freeze([
  "R2_SOURCE_AUTH_FAILURE",
  "R2_SOURCE_CONFIGURATION_FAILURE",
  "R2_SOURCE_NO_SUCH_BUCKET",
  "R2_SOURCE_MALFORMED_RESPONSE",
] as const)
const R2_SOURCE_INTEGRITY_FAILURE_CODES = Object.freeze([
  "R2_SOURCE_MISSING",
  "R2_SOURCE_IDENTITY_MISMATCH",
  "R2_SOURCE_SIZE_MISMATCH",
  "R2_SOURCE_CONTENT_TYPE_MISMATCH",
  "R2_SOURCE_METADATA_MISMATCH",
  "R2_SOURCE_OVERFLOW",
  "R2_SOURCE_ETAG_RACE",
  "R2_SOURCE_SHA256_MISMATCH",
] as const)
const R2_WRITE_RETRYABLE_FAILURE_CODES = Object.freeze([
  "R2_VERIFY_TIMEOUT",
  "R2_VERIFY_RATE_LIMITED",
  "R2_VERIFY_NETWORK_UNAVAILABLE",
  "R2_VERIFY_INTERNAL_FAILURE",
  "R2_VERIFY_BODY_READ_FAILURE",
  "R2_VERIFY_PREMATURE_EOF",
  "R2_VERIFY_INCOMPLETE_BODY",
  "R2_VERIFY_CLIENT_DISCONNECT",
  "R2_VERIFY_INDETERMINATE",
  "R2_WRITE_TIMEOUT",
  "R2_WRITE_RATE_LIMITED",
  "R2_WRITE_NETWORK_UNAVAILABLE",
  "R2_WRITE_INTERNAL_FAILURE",
  "R2_WRITE_BAD_DIGEST",
  "R2_WRITE_INCOMPLETE_BODY",
  "R2_WRITE_CLIENT_DISCONNECT",
  "R2_WRITE_NOT_OBSERVED",
  "R2_WRITE_INDETERMINATE",
] as const)
const R2_WRITE_DEPENDENCY_BLOCK_FAILURE_CODES = Object.freeze([
  "R2_VERIFY_AUTH_FAILURE",
  "R2_VERIFY_CONFIGURATION_FAILURE",
  "R2_VERIFY_NO_SUCH_BUCKET",
  "R2_VERIFY_MALFORMED_RESPONSE",
  "R2_VERIFY_MALFORMED_ETAG",
  "R2_WRITE_AUTH_FAILURE",
  "R2_WRITE_CONFIGURATION_FAILURE",
  "R2_WRITE_NO_SUCH_BUCKET",
  "R2_WRITE_MISSING_CONTENT_LENGTH",
  "R2_WRITE_INVALID_DIGEST",
  "R2_WRITE_MALFORMED_RESPONSE",
] as const)
const R2_WRITE_INTEGRITY_FAILURE_CODES = Object.freeze([
  "R2_IMMUTABLE_CONFLICT",
  "R2_DERIVATIVE_IDENTITY_MISMATCH",
  "R2_DERIVATIVE_SIZE_MISMATCH",
  "R2_DERIVATIVE_CONTENT_TYPE_MISMATCH",
  "R2_DERIVATIVE_METADATA_MISMATCH",
  "R2_DERIVATIVE_OVERFLOW",
  "R2_DERIVATIVE_ETAG_RACE",
  "R2_DERIVATIVE_SHA256_MISMATCH",
  "R2_WRITE_INPUT_IDENTITY_MISMATCH",
  "R2_WRITE_INPUT_SIZE_MISMATCH",
  "R2_WRITE_INPUT_SHA256_MISMATCH",
  "R2_WRITE_INPUT_MD5_MISMATCH",
] as const)

function includesString(values: readonly string[], value: unknown): boolean {
  return typeof value === "string" && values.includes(value)
}

function isExactR2FailureTuple(
  failure: Record<string, unknown>,
  retryableCodes: readonly string[],
  dependencyBlockCodes: readonly string[],
  integrityCodes: readonly string[]
): boolean {
  return (
    (failure.failureClass === "R2_FAILURE" &&
      ((failure.failureDisposition === "RETRYABLE_TO_MAX_FIVE" &&
        includesString(retryableCodes, failure.failureCode)) ||
        (failure.failureDisposition === "IMMEDIATE_DEPENDENCY_BLOCK" &&
          includesString(dependencyBlockCodes, failure.failureCode)))) ||
    (failure.failureClass === "INTEGRITY_MISMATCH" &&
      failure.failureDisposition === "TERMINAL_SECURITY_FENCE" &&
      includesString(integrityCodes, failure.failureCode))
  )
}

function isExactServiceMediaSourceReadFailure(failure: unknown): boolean {
  return (
    isPlainExactRecord(failure, [
      "normalizedFailure",
      "failureClass",
      "failureDisposition",
      "failureCode",
    ]) &&
    ((failure.normalizedFailure === "SOURCE_READ_FAILURE" &&
      failure.failureClass === "R2_FAILURE") ||
      (failure.normalizedFailure === "INTEGRITY_MISMATCH" &&
        failure.failureClass === "INTEGRITY_MISMATCH")) &&
    isExactR2FailureTuple(
      failure,
      R2_SOURCE_RETRYABLE_FAILURE_CODES,
      R2_SOURCE_DEPENDENCY_BLOCK_FAILURE_CODES,
      R2_SOURCE_INTEGRITY_FAILURE_CODES
    )
  )
}

function isExactServiceMediaR2WriteFailure(failure: unknown): boolean {
  return (
    isPlainExactRecord(failure, [
      "failureClass",
      "failureDisposition",
      "failureCode",
    ]) &&
    isExactR2FailureTuple(
      failure,
      R2_WRITE_RETRYABLE_FAILURE_CODES,
      R2_WRITE_DEPENDENCY_BLOCK_FAILURE_CODES,
      R2_WRITE_INTEGRITY_FAILURE_CODES
    )
  )
}

type ServiceMediaFailureRuleGroup<
  TCodes extends readonly string[],
  TClass extends UploadGovernanceFailureClass,
  TDisposition extends UploadGovernanceFailureDisposition,
> = Readonly<{
  codes: TCodes
  failureClass: TClass
  failureDisposition: TDisposition
}>

function failureRuleGroup<
  const TCodes extends readonly string[],
  const TClass extends UploadGovernanceFailureClass,
  const TDisposition extends UploadGovernanceFailureDisposition,
>(
  codes: TCodes,
  failureClass: TClass,
  failureDisposition: TDisposition
): ServiceMediaFailureRuleGroup<TCodes, TClass, TDisposition> {
  return Object.freeze({ codes, failureClass, failureDisposition })
}

const SERVICE_MEDIA_PROVIDER_TIMEOUT_RETRY_CODES = Object.freeze([
  "CLOUDMERSIVE_TIMEOUT",
  "CLOUDMERSIVE_HTTP_TIMEOUT",
  "TEST_FAKE_MALWARE_TIMEOUT",
  "LEASE_EXPIRED",
] as const)

const SERVICE_MEDIA_DEPENDENCY_RETRY_CODES = Object.freeze([
  "CLOUDMERSIVE_RATE_LIMITED",
  "CLOUDMERSIVE_INTERNAL_FAILURE",
  "CLOUDMERSIVE_NETWORK_UNAVAILABLE",
  "IMAGE_ENGINE_PROCESS_FAILED",
  "IMAGE_ENGINE_TIMEOUT",
  "TEST_FAKE_MEDIA_INTEGRITY_PROCESS_FAILED",
  "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
  "LEASE_MARGIN_INSUFFICIENT",
  "SOURCE_AUTHORITY_INTERNAL_FAILURE",
  "STAGE_AUTHORITY_INTERNAL_FAILURE",
] as const)

const SERVICE_MEDIA_MALFORMED_PROVIDER_RETRY_CODES = Object.freeze([
  "CLOUDMERSIVE_MALFORMED_RESPONSE",
  "CLOUDMERSIVE_UNDOCUMENTED_SUCCESS_STATUS",
  "TEST_FAKE_MALWARE_MALFORMED_RESPONSE",
] as const)

const SERVICE_MEDIA_DEPENDENCY_BLOCK_CODES = Object.freeze([
  "CLOUDMERSIVE_AUTH_FAILURE",
  "CLOUDMERSIVE_TLS_ORIGIN_REJECTED",
  "CLOUDMERSIVE_SIZE_OR_PLAN_REJECTED",
  "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED",
  "TEST_FAKE_MALWARE_AUTH_FAILURE",
  "IMAGE_ENGINE_CONFIGURATION_FAILURE",
  "TEST_FAKE_MEDIA_INTEGRITY_CONFIGURATION_FAILURE",
  "IMAGE_SAFETY_PLAN_REJECTED",
  "MODERATION_AUTH_FAILURE",
  "BLOCKING_HOLD_APPLIED",
] as const)

const SERVICE_MEDIA_IMAGE_POLICY_REJECTION_CODES = Object.freeze([
  "UNSUPPORTED_MEDIA_TYPE",
  "SOURCE_TOO_LARGE",
  "IMAGE_DIMENSION_LIMIT",
  "IMAGE_PIXEL_LIMIT",
  "ANIMATED_IMAGE_REJECTED",
  "IMAGE_RESOURCE_LIMIT",
] as const)

const SERVICE_MEDIA_CORRUPT_SOURCE_REJECTION_CODES = Object.freeze([
  "MALFORMED_IMAGE",
  "IMAGE_DECODE_FAILED",
] as const)

const SERVICE_MEDIA_USER_REJECTION_CODES = Object.freeze([
  "CONTENT_MODERATION_POLICY_REJECTED",
] as const)

const SERVICE_MEDIA_DERIVATIVE_RETRY_CODES = Object.freeze([
  "DERIVATIVE_GENERATION_FAILED",
  "DERIVATIVE_AUTHORITY_INTERNAL_FAILURE",
  "TEST_FAKE_DERIVATIVE_GENERATION_FAILED",
  "TEST_FAKE_DERIVATIVE_STORE_TIMEOUT",
] as const)

const SERVICE_MEDIA_R2_RETRY_CODES = Object.freeze([
  ...R2_SOURCE_RETRYABLE_FAILURE_CODES,
  ...R2_WRITE_RETRYABLE_FAILURE_CODES,
  "DERIVATIVE_STORE_INTERNAL_FAILURE",
] as const)

const SERVICE_MEDIA_R2_DEPENDENCY_BLOCK_CODES = Object.freeze([
  ...R2_SOURCE_DEPENDENCY_BLOCK_FAILURE_CODES,
  ...R2_WRITE_DEPENDENCY_BLOCK_FAILURE_CODES,
  "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE",
] as const)

const SERVICE_MEDIA_INTEGRITY_FENCE_CODES = Object.freeze([
  ...R2_SOURCE_INTEGRITY_FAILURE_CODES,
  ...R2_WRITE_INTEGRITY_FAILURE_CODES,
  "DERIVATIVE_INTEGRITY_FAILED",
  "TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED",
  "INSPECTION_CLAIM_INVALID",
  "MALWARE_PRECONDITION_MISSING",
  "INTEGRITY_MISMATCH",
  "DERIVATIVE_CAPABILITY_REQUIRED",
  "DERIVATIVE_CAPABILITY_INVALID",
  "DERIVATIVE_TARGET_SET_INCOMPLETE",
  "STAGED_TARGET_REAUTHORIZATION_MISMATCH",
  "DERIVATIVE_TARGET_SET_INVALID",
  "SOURCE_AUTHORITY_RESULT_MISMATCH",
  "DERIVATIVE_CAPABILITY_INVALIDATED",
  "DERIVATIVE_OUTPUT_AUTHORITY_MISMATCH",
  "DUPLICATE_STAGED_TARGET_AUTHORITY",
  "DERIVATIVE_STORAGE_AUTHORITY_MISMATCH",
  "DERIVATIVE_TARGET_COMPOSITION_FAILED",
  "DERIVATIVE_TARGET_MANIFEST_INVALID",
  "SOURCE_OBJECT_MISSING",
  "SOURCE_OBJECT_REPLACED",
  "FAKE_TARGET_REAUTHORIZATION_MISMATCH",
  "SOURCE_GENERATION_CHANGED",
  "ROOT_DELETION_OR_EXPIRY",
  "GOVERNANCE_AUTHORITY_CHANGED",
  "ROOT_REJECTED",
  "APPROVAL_INVALIDATED",
] as const)

const SERVICE_MEDIA_STAGE_FAILURE_RULE_GROUPS = Object.freeze([
  failureRuleGroup(
    SERVICE_MEDIA_PROVIDER_TIMEOUT_RETRY_CODES,
    "PROVIDER_TIMEOUT",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_DEPENDENCY_RETRY_CODES,
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_MALFORMED_PROVIDER_RETRY_CODES,
    "MALFORMED_PROVIDER_RESPONSE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_DEPENDENCY_BLOCK_CODES,
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  failureRuleGroup(
    Object.freeze(["MALWARE_DETECTED"] as const),
    "MALWARE_DETECTED",
    "TERMINAL_REJECT"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_IMAGE_POLICY_REJECTION_CODES,
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  failureRuleGroup(
    Object.freeze(["IMAGE_SAFETY_POLICY_REJECTED"] as const),
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_CORRUPT_SOURCE_REJECTION_CODES,
    "CORRUPT_SOURCE",
    "TERMINAL_REJECT"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_USER_REJECTION_CODES,
    "USER_REJECTED_CONTENT",
    "TERMINAL_REJECT"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_DERIVATIVE_RETRY_CODES,
    "DERIVATIVE_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_R2_RETRY_CODES,
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_R2_DEPENDENCY_BLOCK_CODES,
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  failureRuleGroup(
    SERVICE_MEDIA_INTEGRITY_FENCE_CODES,
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
] as const)

type FailureFromRuleGroup<TGroup> =
  TGroup extends ServiceMediaFailureRuleGroup<
    infer TCodes,
    infer TClass,
    infer TDisposition
  >
    ? Readonly<{
        failureCode: TCodes[number]
        failureClass: TClass
        failureDisposition: TDisposition
      }>
    : never

export type ServiceMediaStageFailure = FailureFromRuleGroup<
  (typeof SERVICE_MEDIA_STAGE_FAILURE_RULE_GROUPS)[number]
>

export type ServiceMediaExternalFailureOperation =
  | "SOURCE_READ"
  | "MALWARE_SCAN"
  | "MEDIA_INTEGRITY"
  | "IMAGE_SAFETY"
  | "CONTENT_MODERATION"
  | "DERIVATIVE_GENERATION"
  | "DERIVATIVE_WRITE"
  | "DERIVATIVE_REAUTHORIZATION"

export type ServiceMediaPersistenceStage =
  | "MALWARE_SCAN"
  | UploadGovernanceWorkStage

const SERVICE_MEDIA_INSPECTION_FAILURE_CODES = Object.freeze([
  ...SERVICE_MEDIA_IMAGE_POLICY_REJECTION_CODES,
  ...SERVICE_MEDIA_CORRUPT_SOURCE_REJECTION_CODES,
  "IMAGE_ENGINE_PROCESS_FAILED",
  "IMAGE_ENGINE_TIMEOUT",
  "INSPECTION_CLAIM_INVALID",
  "MALWARE_PRECONDITION_MISSING",
  "INTEGRITY_MISMATCH",
  "IMAGE_ENGINE_CONFIGURATION_FAILURE",
] as const)

const TEST_FAKE_SERVICE_MEDIA_INSPECTION_FAILURE_CODES = Object.freeze([
  ...SERVICE_MEDIA_IMAGE_POLICY_REJECTION_CODES,
  ...SERVICE_MEDIA_CORRUPT_SOURCE_REJECTION_CODES,
  "TEST_FAKE_MEDIA_INTEGRITY_PROCESS_FAILED",
  "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
  "INSPECTION_CLAIM_INVALID",
  "MALWARE_PRECONDITION_MISSING",
  "INTEGRITY_MISMATCH",
  "TEST_FAKE_MEDIA_INTEGRITY_CONFIGURATION_FAILURE",
] as const)

const SERVICE_MEDIA_DERIVATIVE_GENERATION_FAILURE_CODES = Object.freeze([
  ...SERVICE_MEDIA_IMAGE_POLICY_REJECTION_CODES,
  ...SERVICE_MEDIA_CORRUPT_SOURCE_REJECTION_CODES,
  "IMAGE_ENGINE_PROCESS_FAILED",
  "IMAGE_ENGINE_TIMEOUT",
  "DERIVATIVE_GENERATION_FAILED",
  "DERIVATIVE_INTEGRITY_FAILED",
  "DERIVATIVE_CAPABILITY_REQUIRED",
  "DERIVATIVE_CAPABILITY_INVALID",
] as const)

const TEST_FAKE_SERVICE_MEDIA_DERIVATIVE_GENERATION_FAILURE_CODES =
  Object.freeze([
    ...SERVICE_MEDIA_IMAGE_POLICY_REJECTION_CODES,
    ...SERVICE_MEDIA_CORRUPT_SOURCE_REJECTION_CODES,
    "TEST_FAKE_MEDIA_INTEGRITY_PROCESS_FAILED",
    "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
    "TEST_FAKE_DERIVATIVE_GENERATION_FAILED",
    "TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED",
    "DERIVATIVE_CAPABILITY_REQUIRED",
    "DERIVATIVE_CAPABILITY_INVALID",
  ] as const)

const SERVICE_MEDIA_DERIVATIVE_PERSISTENCE_FAILURE_CODES = Object.freeze([
  "DERIVATIVE_TARGET_SET_INCOMPLETE",
  "STAGED_TARGET_REAUTHORIZATION_MISMATCH",
  "DERIVATIVE_TARGET_SET_INVALID",
  "DERIVATIVE_CAPABILITY_INVALIDATED",
  "DERIVATIVE_OUTPUT_AUTHORITY_MISMATCH",
  "DUPLICATE_STAGED_TARGET_AUTHORITY",
  "DERIVATIVE_STORAGE_AUTHORITY_MISMATCH",
  "DERIVATIVE_TARGET_COMPOSITION_FAILED",
  "DERIVATIVE_TARGET_MANIFEST_INVALID",
] as const)

const SERVICE_MEDIA_ROOT_INVALIDATION_FAILURE_CODES = Object.freeze([
  "SOURCE_GENERATION_CHANGED",
  "ROOT_DELETION_OR_EXPIRY",
  "BLOCKING_HOLD_APPLIED",
  "GOVERNANCE_AUTHORITY_CHANGED",
  "ROOT_REJECTED",
  "APPROVAL_INVALIDATED",
] as const)

function exactFailureObject(value: unknown): value is Record<string, unknown> {
  return isPlainExactRecord(value, [
    "failureCode",
    "failureClass",
    "failureDisposition",
  ])
}

export function isServiceMediaStageFailure(
  value: unknown
): value is ServiceMediaStageFailure {
  if (!exactFailureObject(value)) return false
  return SERVICE_MEDIA_STAGE_FAILURE_RULE_GROUPS.some(
    (rule) =>
      includesString(rule.codes, value.failureCode) &&
      value.failureClass === rule.failureClass &&
      value.failureDisposition === rule.failureDisposition
  )
}

export function isServiceMediaStageFailureForOperation(
  value: unknown,
  operation: ServiceMediaExternalFailureOperation,
  mode: ServiceMediaExecutionAuthorityMode
): value is ServiceMediaStageFailure {
  if (!isServiceMediaStageFailure(value)) return false
  const code = value.failureCode
  switch (operation) {
    case "SOURCE_READ":
      return mode === "PRODUCTION"
        ? includesString(
            [
              ...R2_SOURCE_RETRYABLE_FAILURE_CODES,
              ...R2_SOURCE_DEPENDENCY_BLOCK_FAILURE_CODES,
              ...R2_SOURCE_INTEGRITY_FAILURE_CODES,
            ],
            code
          )
        : code === "SOURCE_OBJECT_MISSING" ||
            code === "SOURCE_OBJECT_REPLACED"
    case "MALWARE_SCAN":
      return mode === "PRODUCTION"
        ? code === "MALWARE_DETECTED" || code.startsWith("CLOUDMERSIVE_")
        : code === "MALWARE_DETECTED" ||
            code === "TEST_FAKE_MALWARE_TIMEOUT" ||
            code === "TEST_FAKE_MALWARE_MALFORMED_RESPONSE" ||
            code === "TEST_FAKE_MALWARE_AUTH_FAILURE"
    case "MEDIA_INTEGRITY":
      return includesString(
        mode === "PRODUCTION"
          ? SERVICE_MEDIA_INSPECTION_FAILURE_CODES
          : TEST_FAKE_SERVICE_MEDIA_INSPECTION_FAILURE_CODES,
        code
      )
    case "IMAGE_SAFETY":
      return (
        mode === "TEST_FAKE" &&
        (code === "IMAGE_SAFETY_PLAN_REJECTED" ||
          code === "IMAGE_SAFETY_POLICY_REJECTED")
      )
    case "CONTENT_MODERATION":
      return (
        mode === "TEST_FAKE" &&
        (code === "MODERATION_AUTH_FAILURE" ||
          code === "CONTENT_MODERATION_POLICY_REJECTED")
      )
    case "DERIVATIVE_GENERATION":
      return includesString(
        mode === "PRODUCTION"
          ? SERVICE_MEDIA_DERIVATIVE_GENERATION_FAILURE_CODES
          : TEST_FAKE_SERVICE_MEDIA_DERIVATIVE_GENERATION_FAILURE_CODES,
        code
      )
    case "DERIVATIVE_WRITE":
      return mode === "PRODUCTION"
        ? isExactServiceMediaR2WriteFailure(value)
        : code === "TEST_FAKE_DERIVATIVE_STORE_TIMEOUT"
    case "DERIVATIVE_REAUTHORIZATION":
      return mode === "PRODUCTION"
        ? code === "R2_IMMUTABLE_CONFLICT" ||
            code.startsWith("R2_VERIFY_") ||
            code.startsWith("R2_DERIVATIVE_")
        : code === "FAKE_TARGET_REAUTHORIZATION_MISMATCH"
  }
}

export function isServiceMediaStageFailureForPersistence(
  value: unknown,
  stage: ServiceMediaPersistenceStage,
  mode: ServiceMediaExecutionAuthorityMode
): value is ServiceMediaStageFailure {
  if (!isServiceMediaStageFailure(value)) return false
  const code = value.failureCode
  if (
    code === "LEASE_EXPIRED" ||
    code === "LEASE_MARGIN_INSUFFICIENT" ||
    code === "SOURCE_AUTHORITY_INTERNAL_FAILURE" ||
    code === "SOURCE_AUTHORITY_RESULT_MISMATCH" ||
    isServiceMediaStageFailureForOperation(value, "SOURCE_READ", mode)
  ) {
    return true
  }
  if (
    stage !== "MALWARE_SCAN" &&
    includesString(SERVICE_MEDIA_ROOT_INVALIDATION_FAILURE_CODES, code)
  ) {
    return true
  }
  if (stage === "MALWARE_SCAN") {
    return (
      code === "STAGE_AUTHORITY_INTERNAL_FAILURE" ||
      isServiceMediaStageFailureForOperation(value, "MALWARE_SCAN", mode)
    )
  }
  if (stage === "MEDIA_INTEGRITY") {
    return (
      code === "STAGE_AUTHORITY_INTERNAL_FAILURE" ||
      isServiceMediaStageFailureForOperation(value, "MEDIA_INTEGRITY", mode)
    )
  }
  if (stage === "IMAGE_SAFETY") {
    return (
      code === "STAGE_AUTHORITY_INTERNAL_FAILURE" ||
      isServiceMediaStageFailureForOperation(value, "IMAGE_SAFETY", mode)
    )
  }
  if (stage === "CONTENT_MODERATION") {
    return (
      code === "STAGE_AUTHORITY_INTERNAL_FAILURE" ||
      isServiceMediaStageFailureForOperation(
        value,
        "CONTENT_MODERATION",
        mode
      )
    )
  }
  return (
    code === "DERIVATIVE_AUTHORITY_INTERNAL_FAILURE" ||
    code === "DERIVATIVE_STORE_INTERNAL_FAILURE" ||
    code === "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE" ||
    includesString(SERVICE_MEDIA_DERIVATIVE_PERSISTENCE_FAILURE_CODES, code) ||
    isServiceMediaStageFailureForOperation(
      value,
      "DERIVATIVE_GENERATION",
      mode
    ) ||
    isServiceMediaStageFailureForOperation(value, "DERIVATIVE_WRITE", mode) ||
    isServiceMediaStageFailureForOperation(
      value,
      "DERIVATIVE_REAUTHORIZATION",
      mode
    )
  )
}

export function classifyServiceMediaMalwareProviderCode(
  providerCode: string
): ServiceMediaExecutionAuthorityMode | null {
  if (providerCode === P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode) {
    return "TEST_FAKE"
  }
  return providerCode === P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.providerCode
    ? "PRODUCTION"
    : null
}

export function mapServiceMediaSourceReadFailureToGovernance(
  failure: import("@/lib/uploads/storage/r2-service-media").ServiceMediaSourceReadFailure
): Readonly<{
  failureClass: UploadGovernanceFailureClass
  failureDisposition: UploadGovernanceFailureDisposition
  failureCode: string
}> {
  if (!isExactServiceMediaSourceReadFailure(failure)) {
    throw new TypeError("Invalid service media source-read failure")
  }
  return Object.freeze({
    failureClass: failure.failureClass,
    failureDisposition: failure.failureDisposition,
    failureCode: failure.failureCode,
  })
}

export function mapServiceMediaR2WriteFailureToGovernance(
  failure: import("@/lib/uploads/storage/r2-service-media").ServiceMediaR2WriteFailure
): Readonly<{
  failureClass: UploadGovernanceFailureClass
  failureDisposition: UploadGovernanceFailureDisposition
  failureCode: string
}> {
  if (!isExactServiceMediaR2WriteFailure(failure)) {
    throw new TypeError("Invalid service media R2-write failure")
  }
  return Object.freeze({
    failureClass: failure.failureClass,
    failureDisposition: failure.failureDisposition,
    failureCode: failure.failureCode,
  })
}

export function digestServiceMediaTargetSetV2(
  input: Readonly<{
    sourceManifestDigest: string
    transformPolicyId: string
    transformPolicyVersion: string
    targets: readonly UploadTargetObjectManifestV2[]
  }>
): string {
  const ordered = SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((slot) => {
    const target = input.targets.find((item) => item.variant === slot.variant)
    if (!target) {
      throw new TypeError("Missing target for canonical slot")
    }
    return Object.freeze({
      ...target,
      immutableObjectProof: Object.freeze({
        ...target.immutableObjectProof,
        verifiedAt: target.immutableObjectProof.verifiedAt.toISOString(),
      }),
    })
  })
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.TARGET_SET, 2, {
    schemaVersion: 2,
    sourceManifestDigest: input.sourceManifestDigest,
    transformPolicyId: input.transformPolicyId,
    transformPolicyVersion: input.transformPolicyVersion,
    targets: ordered,
  })
}

const IMMUTABLE_OBJECT_PROOF_KEYS = Object.freeze([
  "schemaVersion",
  "storageProvider",
  "logicalBucketCode",
  "objectIdentityDigest",
  "applicationObjectVersion",
  "storageEntityTag",
  "exactSizeBytes",
  "sha256",
  "contentType",
  "sourceManifestDigest",
  "transformParametersDigest",
  "variantTransformAuthorityDigest",
  "technicalVariant",
  "targetMaximumWidth",
  "conditionalCreate",
  "postWriteReadVerified",
  "verifiedAt",
  "proofDigest",
] as const)

const TARGET_MANIFEST_V2_KEYS = Object.freeze([
  "schemaVersion",
  "manifestId",
  "manifestDigest",
  "role",
  "variant",
  "storageProvider",
  "bucketCode",
  "objectKey",
  "objectVersion",
  "checksumAlgorithm",
  "checksumDigest",
  "actualSizeBytes",
  "detectedMimeType",
  "sourceManifestDigest",
  "relationshipType",
  "transformPolicyId",
  "transformPolicyVersion",
  "transformParametersDigest",
  "bindingPolicyId",
  "bindingPolicyVersion",
  "boundAtIso",
  "targetMaximumWidth",
  "variantTransformAuthorityDigest",
  "immutableObjectProof",
] as const)

const EXACT_TARGET_SLOT_KEYS = Object.freeze([
  "variant",
  "targetMaximumWidth",
  "relationshipType",
] as const)

function isExactServiceMediaTargetSlot(
  slot: unknown
): slot is ServiceMediaExactTargetSlot {
  return (
    isPlainExactRecord(slot, EXACT_TARGET_SLOT_KEYS) &&
    ((slot.variant === "THUMBNAIL" &&
      slot.targetMaximumWidth === 480 &&
      slot.relationshipType === "THUMBNAIL_DERIVATIVE") ||
      (slot.variant === "PREVIEW" &&
        slot.targetMaximumWidth === 960 &&
        slot.relationshipType === "SANITIZED_DERIVATIVE") ||
      (slot.variant === "PRIMARY" &&
        slot.targetMaximumWidth === 1600 &&
        slot.relationshipType === "SANITIZED_DERIVATIVE"))
  )
}

function isExactThreeElementArray(value: unknown): value is readonly unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    Object.getOwnPropertySymbols(value).length !== 0
  ) {
    return false
  }
  const descriptors = Object.getOwnPropertyDescriptors(value) as Record<
    string,
    PropertyDescriptor
  >
  if (Object.keys(descriptors).sort().join("|") !== "0|1|2|length") {
    return false
  }
  const lengthDescriptor = descriptors["length"]
  return (
    lengthDescriptor?.value === 3 &&
    lengthDescriptor.enumerable === false &&
    [descriptors[0], descriptors[1], descriptors[2]].every(
      (descriptor) =>
        descriptor?.enumerable === true &&
        "value" in descriptor &&
        descriptor.get === undefined &&
        descriptor.set === undefined
    )
  )
}

export function validateServiceMediaTargetManifestV2(
  source: Pick<
    UploadObjectManifest,
    "manifestDigest" | "objectVersion" | "checksumDigest" | "actualSizeBytes"
  >,
  target: UploadTargetObjectManifestV2,
  slot: ServiceMediaExactTargetSlot,
  options?: ServiceMediaTargetValidationOptionsV2
): boolean {
  try {
    if (!isExactServiceMediaTargetSlot(slot)) {
      return false
    }
    const storageAuthority = resolveTargetStorageAuthority(options)
    const productionR2 = isProductionR2TargetValidation(options)
    if (
      storageAuthority === "P3_2C_PRODUCTION_R2" &&
      options?.authorityClass !== "PRODUCTION"
    ) {
      return false
    }
    if (
      storageAuthority === "TEST_FAKE" &&
      options?.authorityClass === "PRODUCTION" &&
      options?.storageAuthority === "P3_2C_PRODUCTION_R2"
    ) {
      return false
    }
    if (
      !isPlainExactRecord(target, TARGET_MANIFEST_V2_KEYS) ||
      !isPlainExactRecord(
        target.immutableObjectProof,
        IMMUTABLE_OBJECT_PROOF_KEYS
      )
    ) {
      return false
    }
    const proof = target.immutableObjectProof
    const expectedAuthority = computeServiceMediaVariantTransformAuthority(
      source,
      slot,
      options
    )
    const expectedTransformDigest =
      options?.authorityClass === "PRODUCTION"
        ? serviceMediaTransformParametersDigest(slot.variant, {
            authorityClass: "PRODUCTION",
            decoderFingerprintDigest: options.decoderFingerprintDigest,
          })
        : serviceMediaTransformParametersDigest(slot.variant)
    const expectedStorageProvider = productionR2 ? "R2" : "TEST_FAKE"
    const expectedObjectKeyPattern = productionR2
      ? /^d\/v1\/[0-9a-f]{64}$/u
      : OBJECT_KEY_PATTERN
    const expectedR2ObjectIdentityDigest = productionR2
      ? digestServiceMediaR2DerivativeObjectIdentity({
          sourceManifestDigest: source.manifestDigest,
          sourceObjectVersion: source.objectVersion,
          sourceSha256: source.checksumDigest,
          transformParametersDigest: expectedTransformDigest,
          variant: slot.variant,
          targetMaximumWidth: slot.targetMaximumWidth,
        })
      : null
    if (
      target.schemaVersion !== 2 ||
      !UUID_V4_PATTERN.test(target.manifestId) ||
      !isSha256Digest(target.manifestDigest) ||
      target.role !== "PUBLIC_DERIVATIVE" ||
      target.variant !== slot.variant ||
      target.storageProvider !== expectedStorageProvider ||
      target.bucketCode !== "public_derivative" ||
      !expectedObjectKeyPattern.test(target.objectKey) ||
      !TOKEN_PATTERN.test(target.objectVersion) ||
      target.checksumAlgorithm !== "sha256" ||
      !isSha256Digest(target.checksumDigest) ||
      !isSafePositiveInteger(target.actualSizeBytes) ||
      target.detectedMimeType !== "image/webp" ||
      target.sourceManifestDigest !== source.manifestDigest ||
      target.relationshipType !== slot.relationshipType ||
      target.transformPolicyId !== SERVICE_MEDIA_DERIVATIVE_POLICY_ID ||
      target.transformPolicyVersion !== "v1" ||
      target.transformParametersDigest !== expectedTransformDigest ||
      target.bindingPolicyId !== SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID ||
      target.bindingPolicyVersion !==
        SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION ||
      !isFiniteDate(new Date(target.boundAtIso)) ||
      new Date(target.boundAtIso).toISOString() !== target.boundAtIso ||
      target.targetMaximumWidth !== slot.targetMaximumWidth ||
      target.variantTransformAuthorityDigest !== expectedAuthority ||
      proof.schemaVersion !== 1 ||
      proof.storageProvider !== expectedStorageProvider ||
      proof.logicalBucketCode !== target.bucketCode ||
      !isSha256Digest(proof.objectIdentityDigest) ||
      proof.applicationObjectVersion !== target.objectVersion ||
      typeof proof.storageEntityTag !== "string" ||
      !TOKEN_PATTERN.test(proof.storageEntityTag) ||
      proof.exactSizeBytes !== target.actualSizeBytes ||
      proof.sha256 !== target.checksumDigest ||
      proof.contentType !== target.detectedMimeType ||
      proof.sourceManifestDigest !== target.sourceManifestDigest ||
      proof.transformParametersDigest !== target.transformParametersDigest ||
      proof.variantTransformAuthorityDigest !== expectedAuthority ||
      proof.technicalVariant !== slot.variant ||
      proof.targetMaximumWidth !== slot.targetMaximumWidth ||
      proof.conditionalCreate !== true ||
      proof.postWriteReadVerified !== true ||
      !isFiniteDate(proof.verifiedAt) ||
      (productionR2 &&
        (target.objectVersion !== `sha256-${target.checksumDigest}` ||
          target.actualSizeBytes > 16_777_216 ||
          proof.objectIdentityDigest !== expectedR2ObjectIdentityDigest))
    ) {
      return false
    }
    const { proofDigest, ...proofFacts } = proof
    if (
      !isSha256Digest(proofDigest) ||
      proofDigest !== digestImmutableObjectProof(proofFacts)
    ) {
      return false
    }
    const { manifestDigest, ...manifestFacts } = target
    return manifestDigest === digestServiceMediaTargetManifestV2(manifestFacts)
  } catch {
    return false
  }
}

export function validateServiceMediaTargetSetV2Complete(
  source: Pick<
    UploadObjectManifest,
    "manifestDigest" | "objectVersion" | "checksumDigest" | "actualSizeBytes"
  >,
  targetSet: UploadTargetSetV2,
  options?: ServiceMediaTargetValidationOptionsV2
): Readonly<{ ok: true } | { ok: false; code: string }> {
  try {
    if (
      !isPlainExactRecord(targetSet, [
        "schemaVersion",
        "sourceManifestDigest",
        "targetCount",
        "targetSetDigest",
        "targets",
      ]) ||
      targetSet.schemaVersion !== 2 ||
      targetSet.targetCount !== 3 ||
      !isSha256Digest(targetSet.targetSetDigest)
    ) {
      return Object.freeze({ ok: false, code: "TARGET_SET_VERSION_INVALID" })
    }
    if (targetSet.sourceManifestDigest !== source.manifestDigest) {
      return Object.freeze({ ok: false, code: "SOURCE_GENERATION_MISMATCH" })
    }
    if (!isExactThreeElementArray(targetSet.targets)) {
      return Object.freeze({ ok: false, code: "TARGET_COUNT_INVALID" })
    }
    const targets = targetSet.targets as readonly UploadTargetObjectManifestV2[]
    const variants = targets.map((target) => target.variant)
    if (new Set(variants).size !== 3) {
      return Object.freeze({ ok: false, code: "DUPLICATE_VARIANT" })
    }
    for (const slot of SERVICE_MEDIA_EXACT_TARGET_SLOTS) {
      const target = targets.find((item) => item.variant === slot.variant)
      if (!target) {
        return Object.freeze({ ok: false, code: "PARTIAL_TARGET_SET" })
      }
      if (
        !validateServiceMediaTargetManifestV2(source, target, slot, options)
      ) {
        return Object.freeze({
          ok: false,
          code: "TRANSFORM_AUTHORITY_MISMATCH",
        })
      }
    }
    const extra = targets.filter(
      (target) =>
        !SERVICE_MEDIA_EXACT_TARGET_SLOTS.some(
          (slot) => slot.variant === target.variant
        )
    )
    if (extra.length > 0) {
      return Object.freeze({ ok: false, code: "UNKNOWN_VARIANT" })
    }
    const expectedDigest = digestServiceMediaTargetSetV2({
      sourceManifestDigest: source.manifestDigest,
      transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
      transformPolicyVersion: "v1",
      targets,
    })
    if (targetSet.targetSetDigest !== expectedDigest) {
      return Object.freeze({ ok: false, code: "TARGET_SET_DIGEST_MISMATCH" })
    }
    return Object.freeze({ ok: true })
  } catch {
    return Object.freeze({ ok: false, code: "TARGET_SET_DIGEST_MISMATCH" })
  }
}

export function digestNormalizedGovernanceEvidence(
  envelope: NormalizedGovernanceDecisionEvidenceV1
): string {
  const { evidenceDigest: ignoredEvidenceDigest, ...evidence } =
    envelope.evidence
  void ignoredEvidenceDigest
  const observedAt =
    "observedAt" in evidence && evidence.observedAt instanceof Date
      ? evidence.observedAt.toISOString()
      : null
  return canonicalDigest(UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE, 1, {
    kind: envelope.kind,
    evidence: {
      ...evidence,
      ...(observedAt ? { observedAt } : {}),
    },
  })
}

const MALWARE_EVIDENCE_KEYS = Object.freeze([
  "schemaVersion",
  "decisionType",
  "authorityClass",
  "providerCode",
  "providerContractVersion",
  "endpointCode",
  "scanPolicyId",
  "scanPolicyVersion",
  "scanPolicyDigest",
  "sourceManifestDigest",
  "sourceObjectVersion",
  "sourceSha256",
  "sourceSizeBytes",
  "attemptId",
  "leaseId",
  "leaseOwnerId",
  "claimReceiptDigest",
  "rootVersionAtClaim",
  "governanceEpochAtClaim",
  "result",
  "detectionCount",
  "failureClass",
  "failureDisposition",
  "failureCode",
  "observedAt",
  "evidenceDigest",
] as const)

const INSPECTION_EVIDENCE_KEYS = Object.freeze([
  "schemaVersion",
  "decisionType",
  "engineAuthorityClass",
  "engineCode",
  "engineContractVersion",
  "workId",
  "workVersionAtClaim",
  "attemptId",
  "leaseId",
  "leaseOwnerId",
  "claimReceiptDigest",
  "rootVersionAtClaim",
  "governanceEpochAtClaim",
  "sourceManifestDigest",
  "sourceObjectVersion",
  "sourceSha256",
  "sourceSizeBytes",
  "detectedMimeType",
  "orientedWidth",
  "orientedHeight",
  "decodedPixels",
  "frameCount",
  "hasAlpha",
  "byteParserPolicyId",
  "byteParserPolicyVersion",
  "decoderPolicyId",
  "decoderPolicyVersion",
  "decoderPolicyDigest",
  "decoderFingerprintDigest",
  "observedAt",
  "evidenceDigest",
] as const)

const EXTERNAL_POLICY_EVIDENCE_KEYS = Object.freeze([
  "schemaVersion",
  "decisionType",
  "providerAuthorityClass",
  "providerCode",
  "providerContractVersion",
  "sourceManifestDigest",
  "sourceObjectVersion",
  "sourceSha256",
  "sourceSizeBytes",
  "workId",
  "workVersionAtClaim",
  "attemptId",
  "leaseId",
  "leaseOwnerId",
  "claimReceiptDigest",
  "rootVersionAtClaim",
  "governanceEpochAtClaim",
  "policyId",
  "policyVersion",
  "policyDigest",
  "result",
  "normalizedOutcomeCode",
  "normalizedScore",
  "observedAt",
  "evidenceDigest",
] as const)

const FAILURE_EVIDENCE_KEYS = Object.freeze([
  "schemaVersion",
  "decisionType",
  "sourceManifestDigest",
  "sourceObjectVersion",
  "sourceSha256",
  "sourceSizeBytes",
  "workId",
  "workVersionAtClaim",
  "attemptId",
  "leaseId",
  "leaseOwnerId",
  "claimReceiptDigest",
  "rootVersionAtClaim",
  "governanceEpochAtClaim",
  "policyId",
  "policyVersion",
  "policyDigest",
  "authorityClass",
  "authorityCode",
  "authorityContractVersion",
  "authorityFingerprintDigest",
  "failureClass",
  "failureDisposition",
  "failureCode",
  "observedAt",
  "evidenceDigest",
] as const)

function hasValidEvidenceLineage(
  evidence: Readonly<{
    sourceManifestDigest: unknown
    sourceObjectVersion: unknown
    sourceSha256: unknown
    sourceSizeBytes: unknown
    attemptId: unknown
    leaseId: unknown
    leaseOwnerId: unknown
    claimReceiptDigest: unknown
    rootVersionAtClaim: unknown
    governanceEpochAtClaim: unknown
    observedAt: unknown
  }>
): boolean {
  return (
    isSha256Digest(evidence.sourceManifestDigest as string) &&
    typeof evidence.sourceObjectVersion === "string" &&
    TOKEN_PATTERN.test(evidence.sourceObjectVersion) &&
    isSha256Digest(evidence.sourceSha256 as string) &&
    isSafePositiveInteger(evidence.sourceSizeBytes) &&
    typeof evidence.attemptId === "string" &&
    UUID_V4_PATTERN.test(evidence.attemptId) &&
    typeof evidence.leaseId === "string" &&
    UUID_V4_PATTERN.test(evidence.leaseId) &&
    typeof evidence.leaseOwnerId === "string" &&
    evidence.leaseOwnerId.length >= 8 &&
    TOKEN_PATTERN.test(evidence.leaseOwnerId) &&
    isSha256Digest(evidence.claimReceiptDigest as string) &&
    isSafePositiveInteger(evidence.rootVersionAtClaim) &&
    Number.isSafeInteger(evidence.governanceEpochAtClaim) &&
    (evidence.governanceEpochAtClaim as number) >= 0 &&
    isFiniteDate(evidence.observedAt)
  )
}

function isExactP3_2BProductionMediaIntegrityFailurePair(
  failureClass: unknown,
  failureDisposition: unknown,
  failureCode: unknown
): boolean {
  if (
    typeof failureCode !== "string" ||
    !(failureCode in P3_2B_PRODUCTION_MEDIA_INTEGRITY_FAILURE_PAIRS)
  ) {
    return false
  }
  const expected =
    P3_2B_PRODUCTION_MEDIA_INTEGRITY_FAILURE_PAIRS[
      failureCode as keyof typeof P3_2B_PRODUCTION_MEDIA_INTEGRITY_FAILURE_PAIRS
    ]
  return (
    failureClass === expected.failureClass &&
    failureDisposition === expected.failureDisposition
  )
}

function isExactCloudmersiveProductionFailurePair(
  failureClass: unknown,
  failureDisposition: unknown,
  failureCode: unknown
): boolean {
  switch (failureCode) {
    case "CLOUDMERSIVE_TIMEOUT":
    case "CLOUDMERSIVE_HTTP_TIMEOUT":
      return (
        failureClass === "PROVIDER_TIMEOUT" &&
        failureDisposition === "RETRYABLE_TO_MAX_FIVE"
      )
    case "CLOUDMERSIVE_RATE_LIMITED":
    case "CLOUDMERSIVE_INTERNAL_FAILURE":
    case "CLOUDMERSIVE_NETWORK_UNAVAILABLE":
      return (
        failureClass === "DEPENDENCY_UNAVAILABLE" &&
        failureDisposition === "RETRYABLE_TO_MAX_FIVE"
      )
    case "CLOUDMERSIVE_MALFORMED_RESPONSE":
    case "CLOUDMERSIVE_UNDOCUMENTED_SUCCESS_STATUS":
      return (
        failureClass === "MALFORMED_PROVIDER_RESPONSE" &&
        failureDisposition === "RETRYABLE_TO_MAX_FIVE"
      )
    case "CLOUDMERSIVE_AUTH_FAILURE":
    case "CLOUDMERSIVE_TLS_ORIGIN_REJECTED":
    case "CLOUDMERSIVE_SIZE_OR_PLAN_REJECTED":
    case "CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED":
      return (
        failureClass === "DEPENDENCY_UNAVAILABLE" &&
        failureDisposition === "IMMEDIATE_DEPENDENCY_BLOCK"
      )
    default:
      return false
  }
}

function validateEvidenceDigest(
  envelope: NormalizedGovernanceDecisionEvidenceV1
): boolean {
  return (
    isSha256Digest(envelope.evidence.evidenceDigest) &&
    envelope.evidence.evidenceDigest ===
      digestNormalizedGovernanceEvidence(envelope)
  )
}

export function validateNormalizedGovernanceEvidence(
  envelope: NormalizedGovernanceDecisionEvidenceV1
): boolean {
  try {
    if (
      !isPlainExactRecord(envelope, ["kind", "evidence"]) ||
      !hasValidEvidenceLineage(envelope.evidence)
    ) {
      return false
    }
    if (envelope.kind === "MALWARE_RESULT") {
      const evidence = envelope.evidence
      const registry =
        evidence.authorityClass === "PRODUCTION"
          ? P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY
          : P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN
      if (
        !isPlainExactRecord(evidence, MALWARE_EVIDENCE_KEYS) ||
        evidence.schemaVersion !== 1 ||
        evidence.decisionType !== "MALWARE_SCAN" ||
        evidence.authorityClass !== registry.authorityClass ||
        evidence.providerCode !== registry.providerCode ||
        evidence.providerContractVersion !== registry.providerContractVersion ||
        evidence.endpointCode !== registry.endpointCode ||
        evidence.scanPolicyId !== registry.scanPolicyId ||
        evidence.scanPolicyVersion !== registry.scanPolicyVersion ||
        !isSha256Digest(evidence.scanPolicyDigest)
      ) {
        return false
      }
      const resultValid =
        (evidence.result === "SAFE" &&
          evidence.detectionCount === 0 &&
          evidence.failureClass === null &&
          evidence.failureDisposition === null &&
          evidence.failureCode === null) ||
        (evidence.result === "MALWARE_DETECTED" &&
          Number.isSafeInteger(evidence.detectionCount) &&
          (evidence.detectionCount as number) >= 0 &&
          (evidence.detectionCount as number) <= 256 &&
          evidence.failureClass === null &&
          evidence.failureDisposition === null &&
          evidence.failureCode === null) ||
        (evidence.result === "ERROR" &&
          evidence.detectionCount === null &&
          (evidence.authorityClass === "PRODUCTION"
            ? isExactCloudmersiveProductionFailurePair(
                evidence.failureClass,
                evidence.failureDisposition,
                evidence.failureCode
              )
            : isServiceMediaStageFailureForPersistence(
                {
                  failureClass: evidence.failureClass,
                  failureDisposition: evidence.failureDisposition,
                  failureCode: evidence.failureCode,
                },
                "MALWARE_SCAN",
                "TEST_FAKE"
              )))
      return resultValid && validateEvidenceDigest(envelope)
    }
    if (envelope.kind === "MEDIA_INTEGRITY_SAFE") {
      const evidence = envelope.evidence
      const fakeRegistry = P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY
      const productionRegistry =
        P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
      const registry =
        evidence.engineAuthorityClass === "PRODUCTION"
          ? productionRegistry
          : fakeRegistry
      return (
        isPlainExactRecord(evidence, INSPECTION_EVIDENCE_KEYS) &&
        evidence.schemaVersion === 1 &&
        evidence.decisionType === "MEDIA_INTEGRITY" &&
        evidence.engineAuthorityClass === registry.engineAuthorityClass &&
        evidence.engineCode === registry.engineCode &&
        evidence.engineContractVersion === registry.engineContractVersion &&
        UUID_V4_PATTERN.test(evidence.workId) &&
        isSafePositiveInteger(evidence.workVersionAtClaim) &&
        ["image/jpeg", "image/png", "image/webp"].includes(
          evidence.detectedMimeType
        ) &&
        isSafePositiveInteger(evidence.orientedWidth) &&
        evidence.orientedWidth <= 4096 &&
        isSafePositiveInteger(evidence.orientedHeight) &&
        evidence.orientedHeight <= 4096 &&
        isSafePositiveInteger(evidence.decodedPixels) &&
        evidence.decodedPixels <= 20_000_000 &&
        evidence.decodedPixels ===
          evidence.orientedWidth * evidence.orientedHeight &&
        evidence.frameCount === 1 &&
        typeof evidence.hasAlpha === "boolean" &&
        evidence.byteParserPolicyId === "service-media-container-v1" &&
        evidence.byteParserPolicyVersion === "v1" &&
        evidence.decoderPolicyId === "service-media-integrity-v1" &&
        evidence.decoderPolicyVersion === "v1" &&
        isSha256Digest(evidence.decoderPolicyDigest) &&
        (evidence.engineAuthorityClass !== "PRODUCTION" ||
          evidence.decoderPolicyDigest ===
            SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST) &&
        isSha256Digest(evidence.decoderFingerprintDigest) &&
        validateEvidenceDigest(envelope)
      )
    }
    if (envelope.kind === "EXTERNAL_POLICY_RESULT") {
      const evidence = envelope.evidence
      const registry =
        evidence.decisionType === "IMAGE_SAFETY"
          ? P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY
          : evidence.decisionType === "CONTENT_MODERATION"
            ? P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION
            : null
      return (
        registry !== null &&
        isPlainExactRecord(evidence, EXTERNAL_POLICY_EVIDENCE_KEYS) &&
        evidence.schemaVersion === 1 &&
        evidence.providerAuthorityClass === registry.providerAuthorityClass &&
        evidence.providerCode === registry.providerCode &&
        evidence.providerContractVersion === registry.providerContractVersion &&
        evidence.policyId === registry.policyId &&
        evidence.policyVersion === registry.policyVersion &&
        isSha256Digest(evidence.policyDigest) &&
        UUID_V4_PATTERN.test(evidence.workId) &&
        isSafePositiveInteger(evidence.workVersionAtClaim) &&
        evidence.normalizedScore === null &&
        TEST_FAKE_EXTERNAL_POLICY_OUTCOME_CODES.includes(
          evidence.normalizedOutcomeCode as TestFakeExternalPolicyOutcomeCode
        ) &&
        ((evidence.result === "SAFE" &&
          evidence.normalizedOutcomeCode === "TEST_FAKE_SAFE") ||
          (evidence.result === "REJECTED" &&
            evidence.normalizedOutcomeCode === "TEST_FAKE_REJECTED") ||
          (evidence.result === "ERROR" &&
            evidence.normalizedOutcomeCode === "TEST_FAKE_ERROR")) &&
        validateEvidenceDigest(envelope)
      )
    }
    if (envelope.kind === "GOVERNANCE_FAILURE") {
      const evidence = envelope.evidence
      const productionMediaIntegrity =
        evidence.decisionType === "MEDIA_INTEGRITY" &&
        evidence.authorityClass === "PRODUCTION"
      const registry =
        evidence.decisionType === "MALWARE_SCAN"
          ? evidence.authorityClass === "PRODUCTION"
            ? P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY
            : P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN
          : evidence.decisionType === "MEDIA_INTEGRITY"
            ? productionMediaIntegrity
              ? P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
              : P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY
            : evidence.decisionType === "IMAGE_SAFETY"
              ? P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY
              : evidence.decisionType === "CONTENT_MODERATION"
                ? P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION
                : null
      const expectedCode =
        registry && "providerCode" in registry
          ? registry.providerCode
          : registry && "engineCode" in registry
            ? registry.engineCode
            : null
      const expectedContract =
        registry && "providerContractVersion" in registry
          ? registry.providerContractVersion
          : registry && "engineContractVersion" in registry
            ? registry.engineContractVersion
            : null
      return (
        registry !== null &&
        isPlainExactRecord(evidence, FAILURE_EVIDENCE_KEYS) &&
        evidence.schemaVersion === 1 &&
        (productionMediaIntegrity
          ? evidence.authorityClass === "PRODUCTION" &&
            evidence.policyId ===
              P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY.policyId &&
            evidence.policyVersion ===
              P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
                .policyVersion &&
            evidence.policyDigest === SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST &&
            evidence.authorityFingerprintDigest ===
              P3_2B_PRODUCTION_MEDIA_INTEGRITY_AUTHORITY_FINGERPRINT_DIGEST
          : evidence.authorityClass === "TEST_FAKE") &&
        evidence.authorityCode === expectedCode &&
        evidence.authorityContractVersion === expectedContract &&
        isSha256Digest(evidence.authorityFingerprintDigest) &&
        ((evidence.decisionType === "MALWARE_SCAN" &&
          evidence.workId === null &&
          evidence.workVersionAtClaim === null) ||
          (evidence.decisionType !== "MALWARE_SCAN" &&
            typeof evidence.workId === "string" &&
            UUID_V4_PATTERN.test(evidence.workId) &&
            isSafePositiveInteger(evidence.workVersionAtClaim))) &&
        TOKEN_PATTERN.test(evidence.policyId) &&
        TOKEN_PATTERN.test(evidence.policyVersion) &&
        isSha256Digest(evidence.policyDigest) &&
        (productionMediaIntegrity
          ? isExactP3_2BProductionMediaIntegrityFailurePair(
              evidence.failureClass,
              evidence.failureDisposition,
              evidence.failureCode
            )
          : evidence.decisionType === "MALWARE_SCAN" &&
              evidence.authorityClass === "PRODUCTION"
            ? false
            : evidence.decisionType !== "FACE_DETECTION" &&
              isServiceMediaStageFailureForPersistence(
                {
                  failureClass: evidence.failureClass,
                  failureDisposition: evidence.failureDisposition,
                  failureCode: evidence.failureCode,
                },
                evidence.decisionType,
                "TEST_FAKE"
              )) &&
        validateEvidenceDigest(envelope)
      )
    }
    return false
  } catch {
    return false
  }
}

export function formatGovernanceWorkEvidenceRef(
  workId: string,
  attemptId: string
): string {
  return `gw:${workId}:${attemptId}`
}

export function formatMalwareScanEvidenceRef(attemptId: string): string {
  return `scan:${attemptId}`
}

export type GovernanceDimensionProjection = Readonly<{
  malwareSafe: boolean
  imageInspectionSafe: boolean
  imageSafetySafe: boolean
  contentModerationSafe: boolean
  derivativesReady: boolean
  publicationReady: false
}>

export function projectGovernanceDimensions(
  input: Readonly<{
    malwareResult: "SAFE" | "REJECTED" | "ERROR" | "PENDING" | null
    mediaIntegrityResult: "SAFE" | "REJECTED" | "ERROR" | "PENDING" | null
    imageSafetyResult: "SAFE" | "REJECTED" | "ERROR" | "PENDING" | null
    contentModerationResult: "SAFE" | "REJECTED" | "ERROR" | "PENDING" | null
    derivativesWorkStatus: UploadGovernanceWorkStatus | null
    targetSetValid: boolean
    rootFinalized: boolean
    governanceSealSchemaVersion: 2 | 3 | null
    normalizedEvidenceCurrent: boolean
  }>
): GovernanceDimensionProjection {
  const malwareSafe = input.malwareResult === "SAFE"
  const imageInspectionSafe = input.mediaIntegrityResult === "SAFE"
  const imageSafetySafe = input.imageSafetyResult === "SAFE"
  const contentModerationSafe = input.contentModerationResult === "SAFE"
  const derivativesReady =
    input.rootFinalized &&
    input.governanceSealSchemaVersion === 3 &&
    input.normalizedEvidenceCurrent &&
    input.derivativesWorkStatus === "SUCCEEDED" &&
    input.targetSetValid &&
    malwareSafe &&
    imageInspectionSafe &&
    imageSafetySafe &&
    contentModerationSafe
  return Object.freeze({
    malwareSafe,
    imageInspectionSafe,
    imageSafetySafe,
    contentModerationSafe,
    derivativesReady,
    publicationReady: false,
  })
}

export function evaluateGovernanceWorkResultAuthority(
  input: Readonly<{
    work: UploadGovernanceWorkRecordV1
    authority: GovernanceWorkResultAuthority
    now: Date
  }>
): Readonly<
  | { accepted: true }
  | { accepted: false; reason: GovernanceWorkStaleDiscardReason }
> {
  const { work, authority, now } = input
  if (isGovernanceWorkTerminalStatus(work.status)) {
    return Object.freeze({ accepted: false, reason: "TERMINAL_WORK" })
  }
  if (work.workId !== authority.workId) {
    return Object.freeze({ accepted: false, reason: "WORK_NOT_FOUND" })
  }
  if (work.version !== authority.expectedWorkVersion) {
    return Object.freeze({ accepted: false, reason: "WORK_VERSION_MISMATCH" })
  }
  if (work.stage !== authority.stage) {
    return Object.freeze({ accepted: false, reason: "STAGE_MISMATCH" })
  }
  if (
    work.sourceManifestDigest !== authority.sourceManifestDigest ||
    work.sourceObjectVersion !== authority.sourceObjectVersion ||
    work.sourceSha256 !== authority.sourceSha256 ||
    work.sourceSizeBytes !== authority.sourceSizeBytes
  ) {
    return Object.freeze({
      accepted: false,
      reason: "SOURCE_IDENTITY_MISMATCH",
    })
  }
  if (
    work.policyId !== authority.policyId ||
    work.policyVersion !== authority.policyVersion ||
    work.policyDigest !== authority.policyDigest ||
    work.providerCode !== authority.providerCode
  ) {
    return Object.freeze({ accepted: false, reason: "POLICY_MISMATCH" })
  }
  const lease = work.activeLease
  if (!lease || work.status !== "LEASED") {
    return Object.freeze({ accepted: false, reason: "NOT_LEASED" })
  }
  if (lease.attemptId !== authority.attemptId) {
    return Object.freeze({ accepted: false, reason: "ATTEMPT_ID_MISMATCH" })
  }
  if (lease.leaseId !== authority.lease.leaseId) {
    return Object.freeze({ accepted: false, reason: "LEASE_ID_MISMATCH" })
  }
  if (lease.leaseOwnerId !== authority.lease.leaseOwnerId) {
    return Object.freeze({ accepted: false, reason: "LEASE_OWNER_MISMATCH" })
  }
  if (
    authority.lease.principalCode !== GOVERNANCE_WORKER_PRINCIPAL_CODE ||
    lease.workerPrincipalCode !== authority.lease.principalCode
  ) {
    return Object.freeze({ accepted: false, reason: "LEASE_OWNER_MISMATCH" })
  }
  if (lease.expiresAt.getTime() <= now.getTime()) {
    return Object.freeze({ accepted: false, reason: "LEASE_EXPIRED" })
  }
  const { claimReceiptDigest, ...claimFacts } = authority.claimReceipt
  if (
    claimReceiptDigest !== digestGovernanceClaimReceipt(claimFacts) ||
    lease.claimReceiptDigest !== authority.claimReceipt.claimReceiptDigest ||
    lease.workId !== work.workId ||
    lease.uploadId !== work.uploadId ||
    lease.stage !== work.stage ||
    lease.expectedWorkVersion + 1 !== lease.claimedWorkVersion ||
    lease.sourceManifestDigest !== work.sourceManifestDigest ||
    lease.sourceObjectVersion !== work.sourceObjectVersion ||
    lease.sourceSha256 !== work.sourceSha256 ||
    lease.sourceSizeBytes !== work.sourceSizeBytes ||
    lease.policyId !== work.policyId ||
    lease.policyVersion !== work.policyVersion ||
    lease.policyDigest !== work.policyDigest ||
    lease.providerCode !== work.providerCode
  ) {
    return Object.freeze({ accepted: false, reason: "CLAIM_RECEIPT_MISMATCH" })
  }
  if (lease.rootVersionAtClaim !== authority.rootVersion) {
    return Object.freeze({ accepted: false, reason: "ROOT_VERSION_MISMATCH" })
  }
  if (lease.governanceEpochAtClaim !== authority.governanceEpoch) {
    return Object.freeze({
      accepted: false,
      reason: "GOVERNANCE_EPOCH_MISMATCH",
    })
  }
  return Object.freeze({ accepted: true })
}

export function createFakeTestMalwareEvidence(
  input: Readonly<{
    source: UploadObjectManifest
    attemptId: string
    leaseId: string
    leaseOwnerId: string
    claimReceiptDigest: string
    rootVersionAtClaim: number
    governanceEpochAtClaim: number
    scanPolicyDigest: string
    observedAt: Date
  }>
): NormalizedMalwareEvidenceV1 {
  const registry = P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    decisionType: "MALWARE_SCAN" as const,
    authorityClass: registry.authorityClass,
    providerCode: registry.providerCode,
    providerContractVersion: registry.providerContractVersion,
    endpointCode: registry.endpointCode,
    scanPolicyId: registry.scanPolicyId,
    scanPolicyVersion: registry.scanPolicyVersion,
    scanPolicyDigest: input.scanPolicyDigest,
    sourceManifestDigest: input.source.manifestDigest,
    sourceObjectVersion: input.source.objectVersion,
    sourceSha256: input.source.checksumDigest,
    sourceSizeBytes: input.source.actualSizeBytes,
    attemptId: input.attemptId,
    leaseId: input.leaseId,
    leaseOwnerId: input.leaseOwnerId,
    claimReceiptDigest: input.claimReceiptDigest,
    rootVersionAtClaim: input.rootVersionAtClaim,
    governanceEpochAtClaim: input.governanceEpochAtClaim,
    result: "SAFE" as const,
    detectionCount: 0,
    failureClass: null,
    failureDisposition: null,
    failureCode: null,
    observedAt: new Date(input.observedAt.getTime()),
  })
  return Object.freeze({
    ...facts,
    evidenceDigest: canonicalDigest(
      UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE,
      1,
      {
        kind: "MALWARE_RESULT",
        evidence: { ...facts, observedAt: facts.observedAt.toISOString() },
      }
    ),
  })
}

export function createFakeTestImageSafetyEvidence(
  input: Readonly<{
    source: UploadObjectManifest
    workId: string
    workVersionAtClaim: number
    attemptId: string
    leaseId: string
    leaseOwnerId: string
    claimReceiptDigest: string
    rootVersionAtClaim: number
    governanceEpochAtClaim: number
    policyDigest: string
    observedAt: Date
  }>
): NormalizedExternalPolicyEvidenceV1 {
  const registry = P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    decisionType: "IMAGE_SAFETY" as const,
    providerAuthorityClass: registry.providerAuthorityClass,
    providerCode: registry.providerCode,
    providerContractVersion: registry.providerContractVersion,
    sourceManifestDigest: input.source.manifestDigest,
    sourceObjectVersion: input.source.objectVersion,
    sourceSha256: input.source.checksumDigest,
    sourceSizeBytes: input.source.actualSizeBytes,
    workId: input.workId,
    workVersionAtClaim: input.workVersionAtClaim,
    attemptId: input.attemptId,
    leaseId: input.leaseId,
    leaseOwnerId: input.leaseOwnerId,
    claimReceiptDigest: input.claimReceiptDigest,
    rootVersionAtClaim: input.rootVersionAtClaim,
    governanceEpochAtClaim: input.governanceEpochAtClaim,
    policyId: registry.policyId,
    policyVersion: registry.policyVersion,
    policyDigest: input.policyDigest,
    result: "SAFE" as const,
    normalizedOutcomeCode: "TEST_FAKE_SAFE" as const,
    normalizedScore: null,
    observedAt: new Date(input.observedAt.getTime()),
  })
  return Object.freeze({
    ...facts,
    evidenceDigest: canonicalDigest(
      UPLOAD_DIGEST_DOMAINS.GOVERNANCE_EVIDENCE,
      1,
      {
        kind: "EXTERNAL_POLICY_RESULT",
        evidence: { ...facts, observedAt: facts.observedAt.toISOString() },
      }
    ),
  })
}

export function newGovernanceWorkId(): string {
  return randomUUID()
}

export function newGovernanceAttemptId(): string {
  return randomUUID()
}

export function newGovernanceLeaseId(): string {
  return randomUUID()
}

export function validateGovernanceWorkRecordShape(
  work: UploadGovernanceWorkRecordV1
): boolean {
  return (
    UUID_V4_PATTERN.test(work.workId) &&
    UUID_V4_PATTERN.test(work.uploadId) &&
    isSha256Digest(work.sourceManifestDigest) &&
    isSha256Digest(work.sourceSha256) &&
    isSha256Digest(work.policyDigest) &&
    TOKEN_PATTERN.test(work.providerCode) &&
    governanceWorkProviderCodeMatchesStage(work.stage, work.providerCode) &&
    UPLOAD_GOVERNANCE_WORK_STAGES.includes(work.stage) &&
    UPLOAD_GOVERNANCE_WORK_STATUSES.includes(work.status) &&
    Number.isSafeInteger(work.version) &&
    work.version >= 1 &&
    Number.isSafeInteger(work.attemptCount) &&
    work.attemptCount >= 0 &&
    work.attemptCount <= GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS &&
    work.attemptCount ===
      work.attempts.length + (work.activeLease === null ? 0 : 1) &&
    work.attempts.length <= GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS &&
    work.stagedTargets.length <= 3 &&
    (work.status === "LEASED") === (work.activeLease !== null) &&
    (work.status === "PENDING" || work.status === "RETRY_WAIT") ===
      (work.nextAttemptAt !== null) &&
    isFiniteDate(work.scheduleOriginAt) &&
    isFiniteDate(work.createdAt) &&
    isFiniteDate(work.updatedAt) &&
    work.updatedAt.getTime() >= work.createdAt.getTime() &&
    work.attempts.every(
      (attempt, index) =>
        attempt.claim.workId === work.workId &&
        attempt.claim.uploadId === work.uploadId &&
        attempt.claim.stage === work.stage &&
        attempt.claim.attemptNumber === index + 1 &&
        attempt.claim.providerCode === work.providerCode
    )
  )
}
