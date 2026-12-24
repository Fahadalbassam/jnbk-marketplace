import "server-only"

import type { UploadAuditAction } from "@/lib/uploads/audit"
import type { UploadObjectManifest } from "@/lib/uploads/contracts"
import type { ServiceMediaGovernanceApprovalCapability } from "@/lib/uploads/governance"
import {
  digestServiceMediaTargetSetV2,
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  GOVERNANCE_WORK_LEASE_DURATION_MS,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY,
  P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY,
  P3_2C_PRODUCTION_R2_DERIVATIVE_AUTHORITY,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  isServiceMediaStageFailure as isSharedServiceMediaStageFailure,
  isServiceMediaStageFailureForOperation as isSharedServiceMediaStageFailureForOperation,
  type GovernanceWorkerPrincipal,
  isServerInternalGovernanceWorkerPrincipal,
  type ServiceMediaExecutionAuthorityMode,
  type ServiceMediaExactTargetSlot,
  type UploadGovernanceFailureClass,
  type UploadGovernanceFailureDisposition,
  type UploadTargetObjectManifestV2,
  type UploadTargetSetV2,
  type UploadGovernanceWorkStage,
  validateServiceMediaTargetManifestV2,
  validateServiceMediaTargetSetV2Complete,
} from "@/lib/uploads/governance-work"
import {
  issueServiceMediaDerivativeExecutionCapability,
  type ServiceMediaCurrentDerivativeAuthority,
  type ServiceMediaDerivativeExecutionCapability,
} from "@/lib/uploads/image-inspection"
import { validateUploadObjectManifest } from "@/lib/uploads/manifest"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
} from "@/lib/uploads/policy"
import {
  isLocallyAuthorizedR2DerivativeTargetV1,
  type AuthorizedR2DerivativeTargetV1,
  type ServiceMediaSourceReadFailure,
} from "@/lib/uploads/storage/r2-service-media"

export type ServiceMediaGovernanceStage =
  | "MALWARE_SCAN"
  | UploadGovernanceWorkStage
  | "APPROVAL"

export type ServiceMediaGovernanceStepOutcome =
  | Readonly<{
      kind: "PROGRESSED"
      actionCode: UploadAuditAction
      rootVersion: number
      workVersion: number | null
    }>
  | Readonly<{
      kind: "ALREADY_COMPLETE"
      rootVersion: number
      targetSetDigest: string
    }>
  | Readonly<{
      kind: "RETRY_SCHEDULED"
      stage: ServiceMediaGovernanceStage
      attemptNumber: number
      nextAttemptAt: Date
    }>
  | Readonly<{
      kind: "AUTHORITY_UNAVAILABLE"
      stage: "IMAGE_SAFETY" | "CONTENT_MODERATION"
    }>
  | Readonly<{
      kind: "POLICY_REJECTED"
      stage: ServiceMediaGovernanceStage
      rootVersion: number
    }>
  | Readonly<{
      kind: "SECURITY_FENCED"
      stage: ServiceMediaGovernanceStage
      rootVersion: number
    }>
  | Readonly<{
      kind: "STALE_DISCARDED"
      stage: ServiceMediaGovernanceStage
      reason: ServiceMediaGovernanceStaleReason
    }>
  | Readonly<{
      kind: "CANCELLED"
      stage: ServiceMediaGovernanceStage | null
    }>
  | Readonly<{
      kind: "BLOCKED"
      stage: ServiceMediaGovernanceStage
      failureCode: ServiceMediaCoordinatorBlockedCode
    }>

export type ServiceMediaGovernanceStaleReason =
  | "WORK_NOT_FOUND"
  | "WORK_ID_MISMATCH"
  | "WORK_VERSION_MISMATCH"
  | "ROOT_VERSION_MISMATCH"
  | "GOVERNANCE_EPOCH_MISMATCH"
  | "SOURCE_IDENTITY_MISMATCH"
  | "POLICY_MISMATCH"
  | "STAGE_MISMATCH"
  | "CLAIM_RECEIPT_MISMATCH"
  | "LEASE_EXPIRED"
  | "LEASE_MARGIN_INSUFFICIENT"
  | "TERMINAL_ROOT"
  | "CAS_LOST"

export type StageAuthorityResult<TSafe, TRejected, TFailure> =
  | Readonly<{ kind: "SAFE"; value: TSafe }>
  | Readonly<{ kind: "REJECTED"; value: TRejected }>
  | Readonly<{ kind: "FAILED"; failure: TFailure }>
  | Readonly<{ kind: "CALLER_CANCELLED" }>

export type ServiceMediaAuthorityMetadata = Readonly<{
  authorityClass: ServiceMediaExecutionAuthorityMode
  authorityCode: string
  authorityContractVersion: string
  hardDeadlineMs: number
}>

export type ServiceMediaSourceAuthority = Readonly<{
  manifestDigest: string
  objectVersion: string
  sha256: string
  sizeBytes: number
  detectedMimeType: "image/jpeg" | "image/png" | "image/webp"
  /** Private, repository-loaded source authority. Never serialize to outcomes/audit. */
  privateManifest?: UploadObjectManifest
}>

export type ServiceMediaGovernanceClaimAuthority = Readonly<{
  uploadId: string
  stage: Exclude<ServiceMediaGovernanceStage, "APPROVAL">
  authorityMode: ServiceMediaExecutionAuthorityMode
  attemptId: string
  expectedRootVersion: number
  rootVersion: number
  workId: string | null
  expectedWorkVersion: number | null
  workVersion: number | null
  governanceEpoch: number
  attemptNumber: number
  claimReceiptDigest: string
  leaseId: string
  workerPrincipalCode: typeof GOVERNANCE_WORKER_PRINCIPAL_CODE
  leaseOwnerId: string
  claimedAt: Date
  leaseExpiresAt: Date
  source: ServiceMediaSourceAuthority
  policyId: string
  policyVersion: string
  policyDigest: string
  providerCode: string
}>

export type ServiceMediaGovernanceSnapshot = Readonly<{
  uploadId: string
  purpose: "service_media"
  stage: ServiceMediaGovernanceStage | null
  rootVersion: number
  governanceEpoch: number
  rootState:
    | "QUARANTINED"
    | "SCAN_PENDING"
    | "SCANNING"
    | "SCAN_ERROR"
    | "SCAN_CLEAN"
    | "MODERATION_PENDING"
    | "APPROVED"
    | "FINALIZED"
    | "REJECTED"
    | "DELETION_PENDING"
    | "DELETED"
    | "EXPIRED"
  workId: string | null
  workVersion: number | null
  targetSetDigest: string | null
  claim: ServiceMediaGovernanceClaimAuthority | null
  source: ServiceMediaSourceAuthority | null
  policyId: string | null
  policyVersion: string | null
  policyDigest: string | null
  providerCode: string | null
  /** Required on concrete persistence snapshots; optional only for legacy test fakes. */
  authorityMode?: ServiceMediaExecutionAuthorityMode
  fourSafeCurrent: boolean
  governanceSealSchemaVersion: 3 | null
  inspectionFingerprintDigest: string | null
  /** Fresh, repository-re-evaluated authority; mandatory for production derivatives. */
  approvalCapability?: ServiceMediaGovernanceApprovalCapability | null
  /** Fresh APPROVED/root/claim projection from the same repository snapshot. */
  derivativeAuthority?: ServiceMediaCurrentDerivativeAuthority | null
  stagedTargets: readonly UploadTargetObjectManifestV2[]
  deletionState: "active" | "deletion_pending" | "deleted"
  deletedAt: Date | null
  expiredAt: Date | null
  holdEpoch: number
  activeHoldCount: number
  activeHoldSetDigest: string
}>

export type ServiceMediaSourceReadSuccess = Readonly<{
  bytes: Buffer
  manifest: UploadObjectManifest
}>

function stageFailureRule<
  TClass extends UploadGovernanceFailureClass,
  TDisposition extends UploadGovernanceFailureDisposition,
>(failureClass: TClass, failureDisposition: TDisposition) {
  return Object.freeze({ failureClass, failureDisposition })
}

const SERVICE_MEDIA_STAGE_FAILURE_RULES = Object.freeze({
  CLOUDMERSIVE_TIMEOUT: stageFailureRule(
    "PROVIDER_TIMEOUT",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  CLOUDMERSIVE_HTTP_TIMEOUT: stageFailureRule(
    "PROVIDER_TIMEOUT",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  TEST_FAKE_MALWARE_TIMEOUT: stageFailureRule(
    "PROVIDER_TIMEOUT",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  CLOUDMERSIVE_RATE_LIMITED: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  CLOUDMERSIVE_INTERNAL_FAILURE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  CLOUDMERSIVE_NETWORK_UNAVAILABLE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  CLOUDMERSIVE_MALFORMED_RESPONSE: stageFailureRule(
    "MALFORMED_PROVIDER_RESPONSE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  CLOUDMERSIVE_UNDOCUMENTED_SUCCESS_STATUS: stageFailureRule(
    "MALFORMED_PROVIDER_RESPONSE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  TEST_FAKE_MALWARE_MALFORMED_RESPONSE: stageFailureRule(
    "MALFORMED_PROVIDER_RESPONSE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  CLOUDMERSIVE_AUTH_FAILURE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  CLOUDMERSIVE_TLS_ORIGIN_REJECTED: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  CLOUDMERSIVE_SIZE_OR_PLAN_REJECTED: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  CLOUDMERSIVE_ENDPOINT_OR_REQUEST_REJECTED: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  TEST_FAKE_MALWARE_AUTH_FAILURE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  MALWARE_DETECTED: stageFailureRule(
    "MALWARE_DETECTED",
    "TERMINAL_REJECT"
  ),
  R2_SOURCE_TIMEOUT: stageFailureRule("R2_FAILURE", "RETRYABLE_TO_MAX_FIVE"),
  R2_SOURCE_RATE_LIMITED: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_SOURCE_NETWORK_UNAVAILABLE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_SOURCE_INTERNAL_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_SOURCE_BODY_READ_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_SOURCE_PREMATURE_EOF: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_SOURCE_INCOMPLETE_BODY: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_SOURCE_CLIENT_DISCONNECT: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_SOURCE_AUTH_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_SOURCE_CONFIGURATION_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_SOURCE_NO_SUCH_BUCKET: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_SOURCE_MALFORMED_RESPONSE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_SOURCE_MISSING: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_SOURCE_IDENTITY_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_SOURCE_SIZE_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_SOURCE_CONTENT_TYPE_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_SOURCE_METADATA_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_SOURCE_OVERFLOW: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_SOURCE_ETAG_RACE: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_SOURCE_SHA256_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_VERIFY_TIMEOUT: stageFailureRule("R2_FAILURE", "RETRYABLE_TO_MAX_FIVE"),
  R2_VERIFY_RATE_LIMITED: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_VERIFY_NETWORK_UNAVAILABLE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_VERIFY_INTERNAL_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_VERIFY_BODY_READ_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_VERIFY_PREMATURE_EOF: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_VERIFY_INCOMPLETE_BODY: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_VERIFY_CLIENT_DISCONNECT: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_VERIFY_INDETERMINATE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_VERIFY_AUTH_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_VERIFY_CONFIGURATION_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_VERIFY_NO_SUCH_BUCKET: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_VERIFY_MALFORMED_RESPONSE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_VERIFY_MALFORMED_ETAG: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_IMMUTABLE_CONFLICT: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_DERIVATIVE_IDENTITY_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_DERIVATIVE_SIZE_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_DERIVATIVE_CONTENT_TYPE_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_DERIVATIVE_METADATA_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_DERIVATIVE_OVERFLOW: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_DERIVATIVE_ETAG_RACE: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_DERIVATIVE_SHA256_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_WRITE_TIMEOUT: stageFailureRule("R2_FAILURE", "RETRYABLE_TO_MAX_FIVE"),
  R2_WRITE_RATE_LIMITED: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_WRITE_NETWORK_UNAVAILABLE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_WRITE_INTERNAL_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_WRITE_BAD_DIGEST: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_WRITE_INCOMPLETE_BODY: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_WRITE_CLIENT_DISCONNECT: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_WRITE_NOT_OBSERVED: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_WRITE_INDETERMINATE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  R2_WRITE_AUTH_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_WRITE_CONFIGURATION_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_WRITE_NO_SUCH_BUCKET: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_WRITE_MISSING_CONTENT_LENGTH: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_WRITE_INVALID_DIGEST: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_WRITE_MALFORMED_RESPONSE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  R2_WRITE_INPUT_IDENTITY_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_WRITE_INPUT_SIZE_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_WRITE_INPUT_SHA256_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  R2_WRITE_INPUT_MD5_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  UNSUPPORTED_MEDIA_TYPE: stageFailureRule(
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  SOURCE_TOO_LARGE: stageFailureRule(
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  IMAGE_DIMENSION_LIMIT: stageFailureRule(
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  IMAGE_PIXEL_LIMIT: stageFailureRule(
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  ANIMATED_IMAGE_REJECTED: stageFailureRule(
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  IMAGE_RESOURCE_LIMIT: stageFailureRule(
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  MALFORMED_IMAGE: stageFailureRule("CORRUPT_SOURCE", "TERMINAL_REJECT"),
  IMAGE_DECODE_FAILED: stageFailureRule(
    "CORRUPT_SOURCE",
    "TERMINAL_REJECT"
  ),
  IMAGE_ENGINE_PROCESS_FAILED: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  IMAGE_ENGINE_TIMEOUT: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  TEST_FAKE_MEDIA_INTEGRITY_PROCESS_FAILED: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  DERIVATIVE_GENERATION_FAILED: stageFailureRule(
    "DERIVATIVE_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  TEST_FAKE_DERIVATIVE_GENERATION_FAILED: stageFailureRule(
    "DERIVATIVE_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  TEST_FAKE_DERIVATIVE_STORE_TIMEOUT: stageFailureRule(
    "DERIVATIVE_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  DERIVATIVE_INTEGRITY_FAILED: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  INSPECTION_CLAIM_INVALID: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  MALWARE_PRECONDITION_MISSING: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  INTEGRITY_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DERIVATIVE_CAPABILITY_REQUIRED: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DERIVATIVE_CAPABILITY_INVALID: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  LEASE_MARGIN_INSUFFICIENT: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  LEASE_EXPIRED: stageFailureRule(
    "PROVIDER_TIMEOUT",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  SOURCE_AUTHORITY_INTERNAL_FAILURE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  STAGE_AUTHORITY_INTERNAL_FAILURE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  DERIVATIVE_AUTHORITY_INTERNAL_FAILURE: stageFailureRule(
    "DERIVATIVE_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  DERIVATIVE_STORE_INTERNAL_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "RETRYABLE_TO_MAX_FIVE"
  ),
  DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE: stageFailureRule(
    "R2_FAILURE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  DERIVATIVE_TARGET_SET_INCOMPLETE: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  STAGED_TARGET_REAUTHORIZATION_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DERIVATIVE_TARGET_SET_INVALID: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  SOURCE_AUTHORITY_RESULT_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DERIVATIVE_CAPABILITY_INVALIDATED: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DERIVATIVE_OUTPUT_AUTHORITY_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DUPLICATE_STAGED_TARGET_AUTHORITY: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DERIVATIVE_STORAGE_AUTHORITY_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DERIVATIVE_TARGET_COMPOSITION_FAILED: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  DERIVATIVE_TARGET_MANIFEST_INVALID: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  SOURCE_OBJECT_MISSING: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  SOURCE_OBJECT_REPLACED: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  FAKE_TARGET_REAUTHORIZATION_MISMATCH: stageFailureRule(
    "INTEGRITY_MISMATCH",
    "TERMINAL_SECURITY_FENCE"
  ),
  IMAGE_ENGINE_CONFIGURATION_FAILURE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  TEST_FAKE_MEDIA_INTEGRITY_CONFIGURATION_FAILURE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  IMAGE_SAFETY_PLAN_REJECTED: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  MODERATION_AUTH_FAILURE: stageFailureRule(
    "DEPENDENCY_UNAVAILABLE",
    "IMMEDIATE_DEPENDENCY_BLOCK"
  ),
  IMAGE_SAFETY_POLICY_REJECTED: stageFailureRule(
    "IMAGE_POLICY_REJECTED",
    "TERMINAL_REJECT"
  ),
  CONTENT_MODERATION_POLICY_REJECTED: stageFailureRule(
    "USER_REJECTED_CONTENT",
    "TERMINAL_REJECT"
  ),
} as const)

type ServiceMediaStageFailureRuleMap =
  typeof SERVICE_MEDIA_STAGE_FAILURE_RULES

export type ServiceMediaStageFailure = {
  [TCode in keyof ServiceMediaStageFailureRuleMap]: Readonly<{
    failureCode: TCode
    failureClass: ServiceMediaStageFailureRuleMap[TCode]["failureClass"]
    failureDisposition: ServiceMediaStageFailureRuleMap[TCode]["failureDisposition"]
  }>
}[keyof ServiceMediaStageFailureRuleMap]

export type ServiceMediaExternalFailureOperation =
  | "SOURCE_READ"
  | "MALWARE_SCAN"
  | "MEDIA_INTEGRITY"
  | "IMAGE_SAFETY"
  | "CONTENT_MODERATION"
  | "DERIVATIVE_GENERATION"
  | "DERIVATIVE_WRITE"
  | "DERIVATIVE_REAUTHORIZATION"

const SERVICE_MEDIA_INSPECTION_FAILURE_CODES = Object.freeze([
  "UNSUPPORTED_MEDIA_TYPE",
  "SOURCE_TOO_LARGE",
  "IMAGE_DIMENSION_LIMIT",
  "IMAGE_PIXEL_LIMIT",
  "ANIMATED_IMAGE_REJECTED",
  "IMAGE_RESOURCE_LIMIT",
  "MALFORMED_IMAGE",
  "IMAGE_DECODE_FAILED",
  "IMAGE_ENGINE_PROCESS_FAILED",
  "IMAGE_ENGINE_TIMEOUT",
  "INSPECTION_CLAIM_INVALID",
  "MALWARE_PRECONDITION_MISSING",
  "INTEGRITY_MISMATCH",
  "IMAGE_ENGINE_CONFIGURATION_FAILURE",
] as const satisfies readonly (keyof ServiceMediaStageFailureRuleMap)[])

const SERVICE_MEDIA_DERIVATIVE_FAILURE_CODES = Object.freeze([
  "UNSUPPORTED_MEDIA_TYPE",
  "SOURCE_TOO_LARGE",
  "IMAGE_DIMENSION_LIMIT",
  "IMAGE_PIXEL_LIMIT",
  "ANIMATED_IMAGE_REJECTED",
  "IMAGE_RESOURCE_LIMIT",
  "MALFORMED_IMAGE",
  "IMAGE_DECODE_FAILED",
  "IMAGE_ENGINE_PROCESS_FAILED",
  "IMAGE_ENGINE_TIMEOUT",
  "DERIVATIVE_GENERATION_FAILED",
  "DERIVATIVE_INTEGRITY_FAILED",
  "DERIVATIVE_CAPABILITY_REQUIRED",
  "DERIVATIVE_CAPABILITY_INVALID",
] as const satisfies readonly (keyof ServiceMediaStageFailureRuleMap)[])

function failureCodeIsOneOf(
  failureCode: keyof ServiceMediaStageFailureRuleMap,
  allowed: readonly (keyof ServiceMediaStageFailureRuleMap)[]
): boolean {
  return allowed.includes(failureCode)
}

export type ServiceMediaCoordinatorBlockedCode =
  | ServiceMediaStageFailure["failureCode"]
  | "SYSTEM_WORKER_REQUIRED"
  | "FOUR_SAFE_AUTHORITY_MISSING"
  | "DERIVATIVE_CAPABILITY_MISSING"
  | "ATTEMPTS_EXHAUSTED"
  | "DEPENDENCY_UNAVAILABLE"
  | "AUTHORITY_UNAVAILABLE"
  | "TARGET_AUTHORITY_INVALID"
  | "TARGET_SET_INCOMPLETE"

type ServiceMediaSecurityFailureCode =
  ServiceMediaStageFailure extends infer TFailure
    ? TFailure extends Readonly<{
        failureCode: infer TCode
        failureClass: "INTEGRITY_MISMATCH"
        failureDisposition: "TERMINAL_SECURITY_FENCE"
      }>
      ? TCode
      : never
    : never

export function isServiceMediaStageFailure(
  value: unknown
): value is ServiceMediaStageFailure {
  if (!isSharedServiceMediaStageFailure(value)) return false
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 3
  ) {
    return false
  }
  const candidate = value as Record<string, unknown>
  if (
    typeof candidate.failureCode !== "string" ||
    typeof candidate.failureClass !== "string" ||
    typeof candidate.failureDisposition !== "string"
  ) {
    return false
  }
  const rule = SERVICE_MEDIA_STAGE_FAILURE_RULES[
    candidate.failureCode as keyof ServiceMediaStageFailureRuleMap
  ]
  return (
    rule !== undefined &&
    candidate.failureClass === rule.failureClass &&
    candidate.failureDisposition === rule.failureDisposition
  )
}

export function isServiceMediaStageFailureForOperation(
  value: unknown,
  operation: ServiceMediaExternalFailureOperation,
  mode: ServiceMediaExecutionAuthorityMode
): value is ServiceMediaStageFailure {
  if (
    !isSharedServiceMediaStageFailureForOperation(value, operation, mode)
  ) {
    return false
  }
  if (!isServiceMediaStageFailure(value)) return false
  const failureCode = value.failureCode
  switch (operation) {
    case "SOURCE_READ":
      return mode === "PRODUCTION"
        ? failureCode.startsWith("R2_SOURCE_")
        : failureCode === "SOURCE_OBJECT_MISSING" ||
            failureCode === "SOURCE_OBJECT_REPLACED"
    case "MALWARE_SCAN":
      return mode === "PRODUCTION"
        ? failureCode === "MALWARE_DETECTED" ||
            failureCode.startsWith("CLOUDMERSIVE_")
        : failureCode === "MALWARE_DETECTED" ||
            failureCode === "TEST_FAKE_MALWARE_TIMEOUT" ||
            failureCode === "TEST_FAKE_MALWARE_MALFORMED_RESPONSE" ||
            failureCode === "TEST_FAKE_MALWARE_AUTH_FAILURE"
    case "MEDIA_INTEGRITY":
      return mode === "PRODUCTION"
        ? failureCodeIsOneOf(
            failureCode,
            SERVICE_MEDIA_INSPECTION_FAILURE_CODES
          )
        : ![
            "IMAGE_ENGINE_PROCESS_FAILED",
            "IMAGE_ENGINE_TIMEOUT",
            "IMAGE_ENGINE_CONFIGURATION_FAILURE",
          ].includes(failureCode) &&
            (failureCodeIsOneOf(
              failureCode,
              SERVICE_MEDIA_INSPECTION_FAILURE_CODES
            ) ||
              [
                "TEST_FAKE_MEDIA_INTEGRITY_PROCESS_FAILED",
                "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
                "TEST_FAKE_MEDIA_INTEGRITY_CONFIGURATION_FAILURE",
              ].includes(failureCode))
    case "IMAGE_SAFETY":
      return (
        mode === "TEST_FAKE" &&
        (failureCode === "IMAGE_SAFETY_PLAN_REJECTED" ||
          failureCode === "IMAGE_SAFETY_POLICY_REJECTED")
      )
    case "CONTENT_MODERATION":
      return (
        mode === "TEST_FAKE" &&
        (failureCode === "MODERATION_AUTH_FAILURE" ||
          failureCode === "CONTENT_MODERATION_POLICY_REJECTED")
      )
    case "DERIVATIVE_GENERATION":
      return mode === "PRODUCTION"
        ? failureCodeIsOneOf(
            failureCode,
            SERVICE_MEDIA_DERIVATIVE_FAILURE_CODES
          )
        : ![
            "IMAGE_ENGINE_PROCESS_FAILED",
            "IMAGE_ENGINE_TIMEOUT",
            "DERIVATIVE_GENERATION_FAILED",
            "DERIVATIVE_INTEGRITY_FAILED",
          ].includes(failureCode) &&
            (failureCodeIsOneOf(
              failureCode,
              SERVICE_MEDIA_DERIVATIVE_FAILURE_CODES
            ) ||
              [
                "TEST_FAKE_MEDIA_INTEGRITY_PROCESS_FAILED",
                "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
                "TEST_FAKE_DERIVATIVE_GENERATION_FAILED",
                "TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED",
              ].includes(failureCode))
    case "DERIVATIVE_WRITE":
      return mode === "PRODUCTION"
        ? failureCode === "R2_IMMUTABLE_CONFLICT" ||
            failureCode.startsWith("R2_WRITE_") ||
            failureCode.startsWith("R2_VERIFY_") ||
            failureCode.startsWith("R2_DERIVATIVE_")
        : failureCode === "TEST_FAKE_DERIVATIVE_STORE_TIMEOUT"
    case "DERIVATIVE_REAUTHORIZATION":
      return mode === "PRODUCTION"
        ? failureCode === "R2_IMMUTABLE_CONFLICT" ||
            failureCode.startsWith("R2_VERIFY_") ||
            failureCode.startsWith("R2_DERIVATIVE_")
        : failureCode === "FAKE_TARGET_REAUTHORIZATION_MISMATCH"
  }
}

function isServiceMediaStageFailureForResult(
  value: unknown,
  operation: ServiceMediaExternalFailureOperation,
  mode: ServiceMediaExecutionAuthorityMode,
  resultKind: "REJECTED" | "FAILED"
): value is ServiceMediaStageFailure {
  return (
    isServiceMediaStageFailureForOperation(value, operation, mode) &&
    (resultKind === "REJECTED"
      ? value.failureDisposition === "TERMINAL_REJECT"
      : value.failureDisposition !== "TERMINAL_REJECT")
  )
}

function closedStageFailure(
  failureCode: keyof ServiceMediaStageFailureRuleMap
): ServiceMediaStageFailure {
  const rule = SERVICE_MEDIA_STAGE_FAILURE_RULES[failureCode]
  return Object.freeze({
    failureCode,
    failureClass: rule.failureClass,
    failureDisposition: rule.failureDisposition,
  }) as ServiceMediaStageFailure
}

export function projectServiceMediaSourceReadFailure(
  value: unknown,
  mode: ServiceMediaExecutionAuthorityMode
): ServiceMediaStageFailure | null {
  if (
    mode === "TEST_FAKE" &&
    isServiceMediaStageFailureForOperation(value, "SOURCE_READ", mode)
  ) {
    return value
  }
  if (mode !== "PRODUCTION") return null
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 4
  ) {
    return null
  }
  const candidate = value as Record<string, unknown>
  if (
    !["SOURCE_READ_FAILURE", "INTEGRITY_MISMATCH"].includes(
      candidate.normalizedFailure as string
    )
  ) {
    return null
  }
  const projected = Object.freeze({
    failureCode: candidate.failureCode,
    failureClass: candidate.failureClass,
    failureDisposition: candidate.failureDisposition,
  })
  if (
    !isServiceMediaStageFailureForOperation(
      projected,
      "SOURCE_READ",
      mode
    ) ||
    (candidate.normalizedFailure === "INTEGRITY_MISMATCH") !==
      (projected.failureClass === "INTEGRITY_MISMATCH")
  ) {
    return null
  }
  return projected
}

type ServiceMediaSafeStageValue = Readonly<{
  normalizedEvidence: unknown
  normalizedEvidenceDigest: string
}>

export type ServiceMediaRejectedStageValue = ServiceMediaSafeStageValue &
  Readonly<{
    failure: ServiceMediaStageFailure
  }>

export type ServiceMediaInspectionSafeValue = ServiceMediaSafeStageValue &
  Readonly<{ decoderFingerprintDigest: string }>

export type ServiceMediaDerivativeOutput = Readonly<{
  slot: ServiceMediaExactTargetSlot
  bytes: Buffer
}>

export type ServiceMediaDerivativeSafeValue = Readonly<{
  decoderFingerprintDigest: string
  outputs: readonly [
    ServiceMediaDerivativeOutput,
    ServiceMediaDerivativeOutput,
    ServiceMediaDerivativeOutput,
  ]
}>

export type ServiceMediaAuthorizedDerivativeTarget = Readonly<{
  technicalVariant: ServiceMediaExactTargetSlot["variant"]
  targetMaximumWidth: ServiceMediaExactTargetSlot["targetMaximumWidth"]
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  authorityDigest: string
  immutableObjectProof: Readonly<{ proofDigest: string }>
}>

export type ServiceMediaDerivativeWriteResult =
  | Readonly<{
      kind: "PROVEN"
      authority: ServiceMediaAuthorizedDerivativeTarget
      reconciliationOutcome:
        | "CREATED_PROVEN"
        | "EXISTING_EXACT_PROVEN"
        | "AMBIGUOUS_WRITE_RECONCILED_EXACT"
    }>
  | Readonly<{ kind: "FAILED"; failure: ServiceMediaStageFailure }>
  | Readonly<{ kind: "CALLER_CANCELLED" }>

export type ServiceMediaPersistedTargetAuthorizationResult =
  | Readonly<{
      kind: "AUTHORIZED"
      target: UploadTargetObjectManifestV2
      authority?: AuthorizedR2DerivativeTargetV1
    }>
  | Readonly<{ kind: "FAILED"; failure: ServiceMediaStageFailure }>

type AuthorityOperationInput = Readonly<{
  source: ServiceMediaSourceReadSuccess
  claim: ServiceMediaGovernanceClaimAuthority
  signal: AbortSignal
}>

export type ServiceMediaSourceReader = ServiceMediaAuthorityMetadata &
  Readonly<{
    read(input: Readonly<{
      source: ServiceMediaSourceAuthority
      claim: ServiceMediaGovernanceClaimAuthority
      signal: AbortSignal
    }>): Promise<
      StageAuthorityResult<
        ServiceMediaSourceReadSuccess,
        ServiceMediaStageFailure,
        ServiceMediaStageFailure | ServiceMediaSourceReadFailure
      >
    >
  }>

export type ServiceMediaStageAuthority = ServiceMediaAuthorityMetadata &
  Readonly<{
    run(input: AuthorityOperationInput): Promise<
      StageAuthorityResult<
        ServiceMediaSafeStageValue,
        ServiceMediaRejectedStageValue,
        ServiceMediaStageFailure
      >
    >
  }>

export type ServiceMediaImageAuthority = Readonly<{
  authorityClass: ServiceMediaExecutionAuthorityMode
  inspectionCode: string
  derivativesCode: string
  inspectionContractVersion: string
  derivativesContractVersion: string
  inspectionHardDeadlineMs: number
  derivativesHardDeadlineMs: number
  inspect(input: AuthorityOperationInput): Promise<
    StageAuthorityResult<
      ServiceMediaInspectionSafeValue,
      ServiceMediaRejectedStageValue,
      ServiceMediaStageFailure
    >
  >
  derive(input: AuthorityOperationInput & Readonly<{
    capability: ServiceMediaDerivativeExecutionCapability | null
    current: ServiceMediaCurrentDerivativeAuthority | null
  }>): Promise<
    StageAuthorityResult<
      ServiceMediaDerivativeSafeValue,
      ServiceMediaStageFailure,
      ServiceMediaStageFailure
    >
  >
}>

export type ServiceMediaDerivativeStore = Readonly<{
    authorityClass: ServiceMediaExecutionAuthorityMode
    storageContractVersion: string
    objectKeyVersion: string
    hardDeadlineMs: number
    write(input: Readonly<{
      source: ServiceMediaSourceAuthority
      slot: ServiceMediaExactTargetSlot
      decoderFingerprintDigest: string
      bytes: Buffer
      signal: AbortSignal
    }>): Promise<ServiceMediaDerivativeWriteResult>
    composeTargetManifest(input: Readonly<{
      source: UploadObjectManifest
      authority: ServiceMediaAuthorizedDerivativeTarget
      decoderFingerprintDigest: string
      manifestId: string
      boundAt: Date
    }>): UploadTargetObjectManifestV2
    reauthorizePersistedTarget(input: Readonly<{
      source: ServiceMediaSourceAuthority
      decoderFingerprintDigest: string
      slot: ServiceMediaExactTargetSlot
      target: UploadTargetObjectManifestV2
    }>): ServiceMediaPersistedTargetAuthorizationResult
  }>

export type GovernanceExecutionAuthority = Readonly<{
  mode: ServiceMediaExecutionAuthorityMode
  sourceReader: ServiceMediaSourceReader
  malware: ServiceMediaStageAuthority
  image: ServiceMediaImageAuthority
  imageSafety: ServiceMediaStageAuthority | null
  moderation: ServiceMediaStageAuthority | null
  derivativeStore: ServiceMediaDerivativeStore
}>

export type ServiceMediaAuthorizedR2TargetTriple = readonly [
  AuthorizedR2DerivativeTargetV1,
  AuthorizedR2DerivativeTargetV1,
  AuthorizedR2DerivativeTargetV1,
]

export type ServiceMediaCoordinatorCommitResult =
  | Readonly<{
      kind: "COMMITTED"
      actionCode: UploadAuditAction
      rootVersion: number
      workVersion: number | null
    }>
  | Readonly<{
      kind: "RETRY_SCHEDULED"
      attemptNumber: number
      nextAttemptAt: Date
    }>
  | Readonly<{ kind: "POLICY_REJECTED"; rootVersion: number }>
  | Readonly<{ kind: "SECURITY_FENCED"; rootVersion: number }>
  | Readonly<{
      kind: "BLOCKED"
      failureCode: ServiceMediaCoordinatorBlockedCode
    }>
  | Readonly<{ kind: "STALE"; reason: ServiceMediaGovernanceStaleReason }>

export type ServiceMediaGovernanceRepositories = Readonly<{
  loadNext(input: Readonly<{
    uploadId: string
    expectedWorkId?: string
    systemWorker: GovernanceWorkerPrincipal
  }>): Promise<ServiceMediaGovernanceSnapshot | null>
  claim(input: Readonly<{
    snapshot: ServiceMediaGovernanceSnapshot
    systemWorker: GovernanceWorkerPrincipal
    attemptId: string
    leaseId: string
    claimedAt: Date
    leaseExpiresAt: Date
  }>): Promise<
    | Readonly<{ kind: "CLAIMED"; snapshot: ServiceMediaGovernanceSnapshot }>
    | Readonly<{ kind: "STALE"; reason: ServiceMediaGovernanceStaleReason }>
  >
  refreshClaim(input: Readonly<{
    uploadId: string
    expectedWorkId?: string
    claim: ServiceMediaGovernanceClaimAuthority
    systemWorker: GovernanceWorkerPrincipal
  }>): Promise<ServiceMediaGovernanceSnapshot | null>
  commitStage(input: Readonly<{
    snapshot: ServiceMediaGovernanceSnapshot
    claim: ServiceMediaGovernanceClaimAuthority
    result:
      | Readonly<{
          kind: "SAFE"
          normalizedEvidence: unknown
          normalizedEvidenceDigest: string
          decoderFingerprintDigest?: string
        }>
      | Readonly<{
          kind: "REJECTED"
          normalizedEvidence: unknown
          normalizedEvidenceDigest: string
          failure: ServiceMediaStageFailure
        }>
      | Readonly<{ kind: "FAILED"; failure: ServiceMediaStageFailure }>
      | Readonly<{
          kind: "NO_RESULT_RETRY"
          failureCode: "LEASE_MARGIN_INSUFFICIENT"
        }>
    committedAt: Date
  }>): Promise<ServiceMediaCoordinatorCommitResult>
  approve(input: Readonly<{
    snapshot: ServiceMediaGovernanceSnapshot
    systemWorker: GovernanceWorkerPrincipal
    derivativeWorkId: string
    approvedAt: Date
  }>): Promise<ServiceMediaCoordinatorCommitResult>
  stageTarget(input: Readonly<{
    snapshot: ServiceMediaGovernanceSnapshot
    claim: ServiceMediaGovernanceClaimAuthority
    target: UploadTargetObjectManifestV2
    decoderFingerprintDigest: string
    /** Locally branded for production; null only for TEST_FAKE. */
    authorizedTarget: AuthorizedR2DerivativeTargetV1 | null
    reconciliationOutcome:
      | "CREATED_PROVEN"
      | "EXISTING_EXACT_PROVEN"
      | "AMBIGUOUS_WRITE_RECONCILED_EXACT"
    stagedAt: Date
  }>): Promise<
    | Readonly<{ kind: "STAGED"; snapshot: ServiceMediaGovernanceSnapshot }>
    | Readonly<{ kind: "STALE"; reason: ServiceMediaGovernanceStaleReason }>
  >
  finalize(input: Readonly<{
    snapshot: ServiceMediaGovernanceSnapshot
    claim: ServiceMediaGovernanceClaimAuthority
    finalizedAt: Date
    targetSet: UploadTargetSetV2
    /** Non-null and locally branded for production; null only for TEST_FAKE. */
    authorizedTargets: ServiceMediaAuthorizedR2TargetTriple | null
  }>): Promise<
    | Readonly<{
        kind: "FINALIZED"
        rootVersion: number
        workVersion: number
        targetSetDigest: string
      }>
    | Readonly<{ kind: "STALE"; reason: ServiceMediaGovernanceStaleReason }>
    | Readonly<{
        kind: "BLOCKED"
        failureCode: ServiceMediaCoordinatorBlockedCode
      }>
  >
}>

export type ServiceMediaCoordinatorClock = Readonly<{ now(): Date }>
export type ServiceMediaCoordinatorIds = Readonly<{ uuid(): string }>
export type ServiceMediaCoordinatorFailureHooks = Readonly<{
  checkpoint(name: ServiceMediaGovernanceCheckpoint): void | Promise<void>
}>

export type ServiceMediaGovernanceCheckpoint =
  | "AFTER_CLAIM"
  | "AFTER_SOURCE_READ"
  | "AFTER_STAGE_CALL"
  | "AFTER_DERIVATIVE_GENERATION"
  | "AFTER_480_PROOF"
  | "AFTER_960_PROOF"
  | "AFTER_1600_PROOF"
  | "BEFORE_FINALIZATION"

export type ServiceMediaGovernanceCoordinatorDependencies = Readonly<{
  executionAuthority: GovernanceExecutionAuthority
  clock: ServiceMediaCoordinatorClock
  ids: ServiceMediaCoordinatorIds
  transactions: Readonly<{ kind: "REQUIRED_SHORT_TRANSACTIONS" }>
  repositories: ServiceMediaGovernanceRepositories
  failureHooks?: ServiceMediaCoordinatorFailureHooks
}>

const COMMIT_MARGIN_MS = 30_000
const TEST_FAKE_SOURCE_AUTHORITY = Object.freeze({
  authorityCode: "test-fake-source-v1",
  authorityContractVersion: "v1",
})
const TEST_FAKE_DERIVATIVE_STORE_AUTHORITY = Object.freeze({
  authorityCode: "test-fake-derivative-store-v1",
  authorityContractVersion: "v1",
})
const TERMINAL_ROOTS = new Set([
  "FINALIZED",
  "REJECTED",
  "DELETION_PENDING",
  "DELETED",
  "EXPIRED",
])

function assertPositiveDeadline(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TypeError("Governance authority deadline must be positive")
  }
}

function assertMetadata(
  metadata: ServiceMediaAuthorityMetadata,
  mode: ServiceMediaExecutionAuthorityMode,
  code?: string,
  contractVersion?: string
): void {
  if (
    metadata.authorityClass !== mode ||
    (code !== undefined && metadata.authorityCode !== code) ||
    (contractVersion !== undefined
      ? metadata.authorityContractVersion !== contractVersion
      : metadata.authorityContractVersion.length < 1)
  ) {
    throw new TypeError("Governance execution authority bundle is incoherent")
  }
  assertPositiveDeadline(metadata.hardDeadlineMs)
}

function validateExecutionAuthority(bundle: GovernanceExecutionAuthority): void {
  const fake = P3_2A_FAKE_PROVIDER_REGISTRY
  const malwareCode =
    bundle.mode === "TEST_FAKE"
      ? fake.MALWARE_SCAN.providerCode
      : P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.providerCode
  const inspectionCode =
    bundle.mode === "TEST_FAKE"
      ? fake.MEDIA_INTEGRITY.engineCode
      : P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY.engineCode
  const derivativesCode =
    bundle.mode === "TEST_FAKE"
      ? fake.DERIVATIVES.engineCode
      : P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.DERIVATIVES.engineCode
  assertMetadata(
    bundle.sourceReader,
    bundle.mode,
    bundle.mode === "PRODUCTION"
      ? "service-media-private-source-v1"
      : TEST_FAKE_SOURCE_AUTHORITY.authorityCode,
    bundle.mode === "PRODUCTION"
      ? "v1"
      : TEST_FAKE_SOURCE_AUTHORITY.authorityContractVersion
  )
  assertMetadata(
    bundle.malware,
    bundle.mode,
    malwareCode,
    bundle.mode === "PRODUCTION"
      ? P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.providerContractVersion
      : fake.MALWARE_SCAN.providerContractVersion
  )
  if (
    bundle.image.authorityClass !== bundle.mode ||
    bundle.image.inspectionCode !== inspectionCode ||
    bundle.image.derivativesCode !== derivativesCode ||
    bundle.image.inspectionContractVersion !==
      (bundle.mode === "PRODUCTION"
        ? P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
            .engineContractVersion
        : fake.MEDIA_INTEGRITY.engineContractVersion) ||
    bundle.image.derivativesContractVersion !==
      (bundle.mode === "PRODUCTION"
        ? P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.DERIVATIVES
            .engineContractVersion
        : fake.DERIVATIVES.engineContractVersion)
  ) {
    throw new TypeError("Governance image authority bundle is incoherent")
  }
  assertPositiveDeadline(bundle.image.inspectionHardDeadlineMs)
  assertPositiveDeadline(bundle.image.derivativesHardDeadlineMs)
  if (
    bundle.derivativeStore.authorityClass !== bundle.mode ||
    bundle.derivativeStore.storageContractVersion !==
      (bundle.mode === "PRODUCTION"
        ? P3_2C_PRODUCTION_R2_DERIVATIVE_AUTHORITY.storageContractVersion
        : TEST_FAKE_DERIVATIVE_STORE_AUTHORITY.authorityCode) ||
    bundle.derivativeStore.objectKeyVersion !==
      (bundle.mode === "PRODUCTION"
        ? P3_2C_PRODUCTION_R2_DERIVATIVE_AUTHORITY.objectKeyVersion
        : TEST_FAKE_DERIVATIVE_STORE_AUTHORITY.authorityContractVersion)
  ) {
    throw new TypeError("Governance derivative-store bundle is incoherent")
  }
  assertPositiveDeadline(bundle.derivativeStore.hardDeadlineMs)
  if (bundle.mode === "TEST_FAKE") {
    if (!bundle.imageSafety || !bundle.moderation) {
      throw new TypeError("Fake governance authority bundle must be complete")
    }
    assertMetadata(
      bundle.imageSafety,
      "TEST_FAKE",
      fake.IMAGE_SAFETY.providerCode,
      fake.IMAGE_SAFETY.providerContractVersion
    )
    assertMetadata(
      bundle.moderation,
      "TEST_FAKE",
      fake.CONTENT_MODERATION.providerCode,
      fake.CONTENT_MODERATION.providerContractVersion
    )
  } else {
    // No production registry exists for these dimensions. A caller-supplied
    // tuple is not authority and must never make the global preflight pass.
    if (bundle.imageSafety !== null || bundle.moderation !== null) {
      throw new TypeError(
        "Unregistered production safety authority is not permitted"
      )
    }
  }
}

function snapshotExecutionAuthority(
  bundle: GovernanceExecutionAuthority
): GovernanceExecutionAuthority {
  const sourceReader = bundle.sourceReader
  const malware = bundle.malware
  const image = bundle.image
  const imageSafety = bundle.imageSafety
  const moderation = bundle.moderation
  const derivativeStore = bundle.derivativeStore
  return Object.freeze({
    mode: bundle.mode,
    sourceReader: Object.freeze({
      authorityClass: sourceReader.authorityClass,
      authorityCode: sourceReader.authorityCode,
      authorityContractVersion: sourceReader.authorityContractVersion,
      hardDeadlineMs: sourceReader.hardDeadlineMs,
      read: sourceReader.read.bind(sourceReader),
    }),
    malware: Object.freeze({
      authorityClass: malware.authorityClass,
      authorityCode: malware.authorityCode,
      authorityContractVersion: malware.authorityContractVersion,
      hardDeadlineMs: malware.hardDeadlineMs,
      run: malware.run.bind(malware),
    }),
    image: Object.freeze({
      authorityClass: image.authorityClass,
      inspectionCode: image.inspectionCode,
      derivativesCode: image.derivativesCode,
      inspectionContractVersion: image.inspectionContractVersion,
      derivativesContractVersion: image.derivativesContractVersion,
      inspectionHardDeadlineMs: image.inspectionHardDeadlineMs,
      derivativesHardDeadlineMs: image.derivativesHardDeadlineMs,
      inspect: image.inspect.bind(image),
      derive: image.derive.bind(image),
    }),
    imageSafety:
      imageSafety === null
        ? null
        : Object.freeze({
            authorityClass: imageSafety.authorityClass,
            authorityCode: imageSafety.authorityCode,
            authorityContractVersion: imageSafety.authorityContractVersion,
            hardDeadlineMs: imageSafety.hardDeadlineMs,
            run: imageSafety.run.bind(imageSafety),
          }),
    moderation:
      moderation === null
        ? null
        : Object.freeze({
            authorityClass: moderation.authorityClass,
            authorityCode: moderation.authorityCode,
            authorityContractVersion: moderation.authorityContractVersion,
            hardDeadlineMs: moderation.hardDeadlineMs,
            run: moderation.run.bind(moderation),
          }),
    derivativeStore: Object.freeze({
      authorityClass: derivativeStore.authorityClass,
      storageContractVersion: derivativeStore.storageContractVersion,
      objectKeyVersion: derivativeStore.objectKeyVersion,
      hardDeadlineMs: derivativeStore.hardDeadlineMs,
      write: derivativeStore.write.bind(derivativeStore),
      composeTargetManifest:
        derivativeStore.composeTargetManifest.bind(derivativeStore),
      reauthorizePersistedTarget:
        derivativeStore.reauthorizePersistedTarget.bind(derivativeStore),
    }),
  })
}

function targetValidationOptions(
  mode: ServiceMediaExecutionAuthorityMode,
  decoderFingerprintDigest: string
) {
  return mode === "PRODUCTION"
    ? Object.freeze({
        authorityClass: "PRODUCTION" as const,
        decoderFingerprintDigest,
        storageAuthority: "P3_2C_PRODUCTION_R2" as const,
      })
    : Object.freeze({
        authorityClass: "TEST_FAKE" as const,
        storageAuthority: "TEST_FAKE" as const,
      })
}

function authorizedR2TargetMatchesManifest(
  source: ServiceMediaSourceAuthority,
  target: UploadTargetObjectManifestV2,
  authority: AuthorizedR2DerivativeTargetV1 | undefined
): authority is AuthorizedR2DerivativeTargetV1 {
  if (!isLocallyAuthorizedR2DerivativeTargetV1(authority)) return false
  const proof = authority.immutableObjectProof
  const targetProof = target.immutableObjectProof
  return (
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
    authority.sourceSha256 === source.sha256 &&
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

function sourceManifestMatchesClaim(
  manifest: UploadObjectManifest,
  claim: ServiceMediaGovernanceClaimAuthority
): boolean {
  return (
    manifest.manifestDigest === claim.source.manifestDigest &&
    manifest.objectVersion === claim.source.objectVersion &&
    manifest.checksumDigest === claim.source.sha256 &&
    manifest.actualSizeBytes === claim.source.sizeBytes &&
    manifest.detectedMimeType === claim.source.detectedMimeType &&
    (claim.source.privateManifest === undefined ||
      (validateUploadObjectManifest(claim.source.privateManifest) &&
        validateUploadObjectManifest(manifest) &&
        manifest.manifestDigest === claim.source.privateManifest.manifestDigest))
  )
}

function productionSourceAuthorityIsValid(
  source: ServiceMediaSourceAuthority
): boolean {
  const manifest = source.privateManifest
  return (
    manifest !== undefined &&
    validateUploadObjectManifest(manifest) &&
    manifest.storageProvider === "R2" &&
    manifest.bucketCode === "quarantine" &&
    manifest.manifestDigest === source.manifestDigest &&
    manifest.objectVersion === source.objectVersion &&
    manifest.checksumDigest === source.sha256 &&
    manifest.actualSizeBytes === source.sizeBytes &&
    manifest.detectedMimeType === source.detectedMimeType
  )
}

function productionDerivativeAuthorityMatchesSnapshot(
  current: ServiceMediaCurrentDerivativeAuthority,
  snapshot: ServiceMediaGovernanceSnapshot,
  claim: ServiceMediaGovernanceClaimAuthority
): boolean {
  const privateManifest = claim.source.privateManifest
  return (
    privateManifest !== undefined &&
    current.authorityMode === "PRODUCTION" &&
    current.uploadId === snapshot.uploadId &&
    current.rootState === "APPROVED" &&
    current.rootVersion === snapshot.rootVersion &&
    current.rootVersion === claim.rootVersion &&
    current.governanceEpoch === snapshot.governanceEpoch &&
    current.governanceEpoch === claim.governanceEpoch &&
    current.fourSafeCurrent === true &&
    current.governanceSealSchemaVersion === 3 &&
    current.source.manifestDigest === privateManifest.manifestDigest &&
    current.source.objectVersion === privateManifest.objectVersion &&
    current.source.checksumDigest === privateManifest.checksumDigest &&
    current.source.actualSizeBytes === privateManifest.actualSizeBytes &&
    current.source.detectedMimeType === privateManifest.detectedMimeType &&
    current.inspectionEvidence.decoderFingerprintDigest ===
      snapshot.inspectionFingerprintDigest &&
    current.claim.uploadId === claim.uploadId &&
    current.claim.stage === "DERIVATIVES" &&
    current.claim.workId === claim.workId &&
    current.claim.claimedWorkVersion === claim.workVersion &&
    current.claim.attemptId === claim.attemptId &&
    current.claim.leaseId === claim.leaseId &&
    current.claim.leaseOwnerId === claim.leaseOwnerId &&
    current.claim.claimReceiptDigest === claim.claimReceiptDigest &&
    current.claim.expiresAt.getTime() === claim.leaseExpiresAt.getTime()
  )
}

function authorityCodeForStage(
  bundle: GovernanceExecutionAuthority,
  stage: Exclude<ServiceMediaGovernanceStage, "APPROVAL">
): string | null {
  switch (stage) {
    case "MALWARE_SCAN":
      return bundle.malware.authorityCode
    case "MEDIA_INTEGRITY":
      return bundle.image.inspectionCode
    case "IMAGE_SAFETY":
      return bundle.imageSafety?.authorityCode ?? null
    case "CONTENT_MODERATION":
      return bundle.moderation?.authorityCode ?? null
    case "DERIVATIVES":
      return bundle.image.derivativesCode
  }
}

function rootStateAcceptsClaim(
  stage: Exclude<ServiceMediaGovernanceStage, "APPROVAL">,
  rootState: ServiceMediaGovernanceSnapshot["rootState"]
): boolean {
  switch (stage) {
    case "MALWARE_SCAN":
      return rootState === "SCANNING"
    case "MEDIA_INTEGRITY":
    case "IMAGE_SAFETY":
    case "CONTENT_MODERATION":
      return rootState === "MODERATION_PENDING"
    case "DERIVATIVES":
      return rootState === "APPROVED"
  }
}

function composeExactTargetSet(
  mode: ServiceMediaExecutionAuthorityMode,
  source: Pick<
    UploadObjectManifest,
    "manifestDigest" | "objectVersion" | "checksumDigest" | "actualSizeBytes"
  >,
  decoderFingerprintDigest: string,
  targets: readonly UploadTargetObjectManifestV2[]
): UploadTargetSetV2 | null {
  try {
    if (targets.length !== SERVICE_MEDIA_EXACT_TARGET_SLOTS.length) return null
    const options = targetValidationOptions(mode, decoderFingerprintDigest)
    const ordered = Object.freeze(
      SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((slot) => {
        const matches = targets.filter(
          (target) =>
            target.variant === slot.variant &&
            target.targetMaximumWidth === slot.targetMaximumWidth
        )
        if (
          matches.length !== 1 ||
          !validateServiceMediaTargetManifestV2(
            source,
            matches[0]!,
            slot,
            options
          )
        ) {
          throw new TypeError("Invalid derivative target authority")
        }
        return matches[0]!
      })
    )
    const targetSet: UploadTargetSetV2 = Object.freeze({
      schemaVersion: 2,
      sourceManifestDigest: source.manifestDigest,
      targetCount: 3,
      targets: ordered as readonly [
        UploadTargetObjectManifestV2,
        UploadTargetObjectManifestV2,
        UploadTargetObjectManifestV2,
      ],
      targetSetDigest: digestServiceMediaTargetSetV2({
        sourceManifestDigest: source.manifestDigest,
        transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
        transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
        targets: ordered,
      }),
    })
    return validateServiceMediaTargetSetV2Complete(source, targetSet, options).ok
      ? targetSet
      : null
  } catch {
    return null
  }
}

function exactClaimMatchesSnapshot(
  snapshot: ServiceMediaGovernanceSnapshot,
  claim: ServiceMediaGovernanceClaimAuthority,
  systemWorker: GovernanceWorkerPrincipal,
  authorityMode: ServiceMediaExecutionAuthorityMode,
  expectedWorkId?: string
): ServiceMediaGovernanceStaleReason | null {
  const persistedClaim = snapshot.claim
  if (!persistedClaim) return "CLAIM_RECEIPT_MISMATCH"
  if (
    snapshot.stage !== claim.stage ||
    persistedClaim.stage !== claim.stage
  ) {
    return "STAGE_MISMATCH"
  }
  if (TERMINAL_ROOTS.has(snapshot.rootState)) return "TERMINAL_ROOT"
  if (
    snapshot.uploadId !== claim.uploadId ||
    snapshot.purpose !== "service_media" ||
    snapshot.deletionState !== "active" ||
    snapshot.deletedAt !== null ||
    snapshot.expiredAt !== null ||
    snapshot.activeHoldCount !== 0 ||
    !rootStateAcceptsClaim(claim.stage, snapshot.rootState)
  ) {
    return "TERMINAL_ROOT"
  }
  if (
    claim.authorityMode !== authorityMode ||
    persistedClaim.authorityMode !== claim.authorityMode ||
    claim.workerPrincipalCode !== systemWorker.principalCode ||
    claim.leaseOwnerId !== systemWorker.leaseOwnerId
  ) {
    return "CLAIM_RECEIPT_MISMATCH"
  }
  if (expectedWorkId !== undefined && snapshot.workId !== expectedWorkId) {
    return "WORK_ID_MISMATCH"
  }
  if (
    snapshot.rootVersion !== claim.rootVersion ||
    persistedClaim.rootVersion !== claim.rootVersion ||
    persistedClaim.expectedRootVersion !== claim.expectedRootVersion ||
    (claim.stage === "MALWARE_SCAN"
      ? claim.expectedRootVersion + 1 !== claim.rootVersion
      : claim.expectedRootVersion !== claim.rootVersion)
  ) {
    return "ROOT_VERSION_MISMATCH"
  }
  if (
    snapshot.governanceEpoch !== claim.governanceEpoch ||
    persistedClaim.governanceEpoch !== claim.governanceEpoch
  ) {
    return "GOVERNANCE_EPOCH_MISMATCH"
  }
  const derivativeVersionDelta =
    claim.stage === "DERIVATIVES" &&
    claim.workVersion !== null &&
    snapshot.workVersion !== null
      ? snapshot.workVersion - claim.workVersion
      : null
  const derivativeWorkVersionMatches =
    claim.stage === "DERIVATIVES" &&
    derivativeVersionDelta !== null &&
    Number.isSafeInteger(derivativeVersionDelta) &&
    derivativeVersionDelta >= 0 &&
    derivativeVersionDelta <= SERVICE_MEDIA_EXACT_TARGET_SLOTS.length &&
    derivativeVersionDelta <= snapshot.stagedTargets.length
  if (
    snapshot.workId !== claim.workId ||
    persistedClaim.workId !== claim.workId ||
    (claim.stage === "DERIVATIVES"
      ? !derivativeWorkVersionMatches
      : snapshot.workVersion !== claim.workVersion) ||
    persistedClaim.workVersion !== claim.workVersion ||
    persistedClaim.expectedWorkVersion !== claim.expectedWorkVersion ||
    (claim.workId === null
      ? claim.expectedWorkVersion !== null || claim.workVersion !== null
      : claim.expectedWorkVersion === null ||
        claim.workVersion !== claim.expectedWorkVersion + 1)
  ) {
    return "WORK_VERSION_MISMATCH"
  }
  if (
    !snapshot.source ||
    (authorityMode === "PRODUCTION" &&
      !productionSourceAuthorityIsValid(claim.source)) ||
    snapshot.source.manifestDigest !== claim.source.manifestDigest ||
    snapshot.source.objectVersion !== claim.source.objectVersion ||
    snapshot.source.sha256 !== claim.source.sha256 ||
    snapshot.source.sizeBytes !== claim.source.sizeBytes ||
    snapshot.source.detectedMimeType !== claim.source.detectedMimeType ||
    persistedClaim.source.manifestDigest !== claim.source.manifestDigest ||
    persistedClaim.source.objectVersion !== claim.source.objectVersion ||
    persistedClaim.source.sha256 !== claim.source.sha256 ||
    persistedClaim.source.sizeBytes !== claim.source.sizeBytes ||
    persistedClaim.source.detectedMimeType !== claim.source.detectedMimeType ||
    snapshot.source.privateManifest?.manifestDigest !==
      claim.source.privateManifest?.manifestDigest ||
    snapshot.source.privateManifest?.objectKey !==
      claim.source.privateManifest?.objectKey ||
    persistedClaim.source.privateManifest?.manifestDigest !==
      claim.source.privateManifest?.manifestDigest ||
    persistedClaim.source.privateManifest?.objectKey !==
      claim.source.privateManifest?.objectKey
  ) {
    return "SOURCE_IDENTITY_MISMATCH"
  }
  if (
    snapshot.policyId !== claim.policyId ||
    snapshot.policyVersion !== claim.policyVersion ||
    snapshot.policyDigest !== claim.policyDigest ||
    snapshot.providerCode !== claim.providerCode ||
    persistedClaim.policyId !== claim.policyId ||
    persistedClaim.policyVersion !== claim.policyVersion ||
    persistedClaim.policyDigest !== claim.policyDigest ||
    persistedClaim.providerCode !== claim.providerCode
  ) {
    return "POLICY_MISMATCH"
  }
  if (
    persistedClaim.uploadId !== claim.uploadId ||
    persistedClaim.claimReceiptDigest !== claim.claimReceiptDigest ||
    persistedClaim.attemptId !== claim.attemptId ||
    persistedClaim.leaseId !== claim.leaseId ||
    persistedClaim.workerPrincipalCode !== claim.workerPrincipalCode ||
    persistedClaim.leaseOwnerId !== claim.leaseOwnerId ||
    persistedClaim.attemptNumber !== claim.attemptNumber ||
    persistedClaim.claimedAt.getTime() !== claim.claimedAt.getTime() ||
    persistedClaim.leaseExpiresAt.getTime() !== claim.leaseExpiresAt.getTime()
  ) {
    return "CLAIM_RECEIPT_MISMATCH"
  }
  return null
}

function mapCommit(
  stage: ServiceMediaGovernanceStage,
  result: ServiceMediaCoordinatorCommitResult
): ServiceMediaGovernanceStepOutcome {
  switch (result.kind) {
    case "COMMITTED":
      return Object.freeze({ ...result, kind: "PROGRESSED" })
    case "RETRY_SCHEDULED":
      return Object.freeze({ ...result, stage })
    case "POLICY_REJECTED":
      return Object.freeze({ ...result, stage })
    case "SECURITY_FENCED":
      return Object.freeze({ ...result, stage })
    case "BLOCKED":
      return Object.freeze({ ...result, stage })
    case "STALE":
      return Object.freeze({ kind: "STALE_DISCARDED", stage, reason: result.reason })
  }
}

export function createServiceMediaGovernanceCoordinator(
  dependencies: ServiceMediaGovernanceCoordinatorDependencies
): Readonly<{
  runNext(input: Readonly<{
    uploadId: string
    expectedWorkId?: string
    systemWorker: GovernanceWorkerPrincipal
    signal: AbortSignal
  }>): Promise<ServiceMediaGovernanceStepOutcome>
}> {
  const executionAuthority = snapshotExecutionAuthority(
    dependencies.executionAuthority
  )
  validateExecutionAuthority(executionAuthority)
  if (dependencies.transactions.kind !== "REQUIRED_SHORT_TRANSACTIONS") {
    throw new TypeError("Governance coordinator requires short transactions")
  }
  const hooks = dependencies.failureHooks
  const checkpoint = async (name: ServiceMediaGovernanceCheckpoint) => {
    await hooks?.checkpoint(name)
  }

  const refreshClaimAuthority = async (
    input: Readonly<{
      uploadId: string
      expectedWorkId?: string
      systemWorker: GovernanceWorkerPrincipal
    }>,
    claim: ServiceMediaGovernanceClaimAuthority,
    operationDeadlineMs: number,
    requireCommitMargin: boolean
  ): Promise<
    | Readonly<{ ok: true; snapshot: ServiceMediaGovernanceSnapshot }>
    | Readonly<{
        ok: false
        reason: ServiceMediaGovernanceStaleReason
        snapshot?: ServiceMediaGovernanceSnapshot
      }>
  > => {
    const current = await dependencies.repositories.refreshClaim({
      ...input,
      claim,
    })
    if (!current) return Object.freeze({ ok: false, reason: "WORK_NOT_FOUND" })
    if (current.uploadId !== input.uploadId) {
      return Object.freeze({ ok: false, reason: "WORK_ID_MISMATCH" })
    }
    const mismatch = exactClaimMatchesSnapshot(
      current,
      claim,
      input.systemWorker,
      executionAuthority.mode,
      input.expectedWorkId
    )
    if (mismatch) return Object.freeze({ ok: false, reason: mismatch })
    const now = dependencies.clock.now()
    const remaining = claim.leaseExpiresAt.getTime() - now.getTime()
    if (remaining <= 0) return Object.freeze({ ok: false, reason: "LEASE_EXPIRED" })
    if (
      requireCommitMargin &&
      remaining <= operationDeadlineMs + COMMIT_MARGIN_MS
    ) {
      return Object.freeze({
        ok: false,
        reason: "LEASE_MARGIN_INSUFFICIENT",
        snapshot: current,
      })
    }
    return Object.freeze({ ok: true, snapshot: current })
  }

  const refreshBeforeOperation = (
    input: Readonly<{
      uploadId: string
      expectedWorkId?: string
      systemWorker: GovernanceWorkerPrincipal
    }>,
    claim: ServiceMediaGovernanceClaimAuthority,
    operationDeadlineMs: number
  ) => refreshClaimAuthority(input, claim, operationDeadlineMs, true)

  const refreshAfterOperation = (
    input: Readonly<{
      uploadId: string
      expectedWorkId?: string
      systemWorker: GovernanceWorkerPrincipal
    }>,
    claim: ServiceMediaGovernanceClaimAuthority
  ) => refreshClaimAuthority(input, claim, 0, false)

  const settleFailedCheck = async (
    check: Readonly<{
      ok: false
      reason: ServiceMediaGovernanceStaleReason
      snapshot?: ServiceMediaGovernanceSnapshot
    }>,
    claim: ServiceMediaGovernanceClaimAuthority
  ): Promise<ServiceMediaGovernanceStepOutcome> => {
    if (
      check.reason === "LEASE_MARGIN_INSUFFICIENT" &&
      check.snapshot !== undefined
    ) {
      const committed = await dependencies.repositories.commitStage({
        snapshot: check.snapshot,
        claim,
        result: Object.freeze({
          kind: "NO_RESULT_RETRY",
          failureCode: "LEASE_MARGIN_INSUFFICIENT",
        }),
        committedAt: dependencies.clock.now(),
      })
      return mapCommit(claim.stage, committed)
    }
    return Object.freeze({
      kind: "STALE_DISCARDED",
      stage: claim.stage,
      reason: check.reason,
    })
  }

  const commitFailureAfterOperation = async (
    input: Readonly<{
      uploadId: string
      expectedWorkId?: string
      systemWorker: GovernanceWorkerPrincipal
    }>,
    claim: ServiceMediaGovernanceClaimAuthority,
    failure: ServiceMediaStageFailure
  ): Promise<ServiceMediaGovernanceStepOutcome> => {
    const postCheck = await refreshAfterOperation(input, claim)
    if (!postCheck.ok) return settleFailedCheck(postCheck, claim)
    const committed = await dependencies.repositories.commitStage({
      snapshot: postCheck.snapshot,
      claim,
      result: Object.freeze({ kind: "FAILED" as const, failure }),
      committedAt: dependencies.clock.now(),
    })
    return mapCommit(claim.stage, committed)
  }

  const securityFailure = (
    failureCode: ServiceMediaSecurityFailureCode
  ): ServiceMediaStageFailure =>
    Object.freeze({
      failureCode,
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
    }) as ServiceMediaStageFailure

  const finalizePersistedTargetSet = async (
    input: Readonly<{
      uploadId: string
      expectedWorkId?: string
      systemWorker: GovernanceWorkerPrincipal
    }>,
    claim: ServiceMediaGovernanceClaimAuthority,
    snapshot: ServiceMediaGovernanceSnapshot,
    decoderFingerprintDigest: string,
    productionAuthorities: ServiceMediaAuthorizedR2TargetTriple | null
  ): Promise<ServiceMediaGovernanceStepOutcome> => {
    const bundle = executionAuthority
    const reauthorizedTargets: UploadTargetObjectManifestV2[] = []
    const authorizedTargets: AuthorizedR2DerivativeTargetV1[] = []
    for (const slot of SERVICE_MEDIA_EXACT_TARGET_SLOTS) {
      const matches = snapshot.stagedTargets.filter(
        (target) =>
          target.variant === slot.variant &&
          target.targetMaximumWidth === slot.targetMaximumWidth
      )
      if (matches.length !== 1) {
        return commitFailureAfterOperation(
          input,
          claim,
          securityFailure("DERIVATIVE_TARGET_SET_INCOMPLETE")
        )
      }
      const target = matches[0]!
      if (bundle.mode === "PRODUCTION") {
        const authority = productionAuthorities?.find(
          (candidate) =>
            candidate.technicalVariant === slot.variant &&
            candidate.targetMaximumWidth === slot.targetMaximumWidth
        )
        if (!authorizedR2TargetMatchesManifest(claim.source, target, authority)) {
          return commitFailureAfterOperation(
            input,
            claim,
            securityFailure("STAGED_TARGET_REAUTHORIZATION_MISMATCH")
          )
        }
        authorizedTargets.push(authority)
        reauthorizedTargets.push(target)
        continue
      }
      let reauthorized: ServiceMediaPersistedTargetAuthorizationResult
      try {
        reauthorized = bundle.derivativeStore.reauthorizePersistedTarget({
          source: claim.source,
          decoderFingerprintDigest,
          slot,
          target,
        })
      } catch {
        reauthorized = Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureCode: "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE",
            failureClass: "R2_FAILURE",
            failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
          }),
        })
      }
      if (reauthorized.kind === "FAILED") {
        return commitFailureAfterOperation(
          input,
          claim,
          isServiceMediaStageFailureForOperation(
            reauthorized.failure,
            "DERIVATIVE_REAUTHORIZATION",
            bundle.mode
          )
            ? reauthorized.failure
            : closedStageFailure(
                "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE"
              )
        )
      }
      if (reauthorized.target.manifestDigest !== target.manifestDigest) {
        return commitFailureAfterOperation(
          input,
          claim,
          securityFailure("STAGED_TARGET_REAUTHORIZATION_MISMATCH")
        )
      }
      reauthorizedTargets.push(reauthorized.target)
    }
    const targetSet = composeExactTargetSet(
      bundle.mode,
      {
        manifestDigest: claim.source.manifestDigest,
        objectVersion: claim.source.objectVersion,
        checksumDigest: claim.source.sha256,
        actualSizeBytes: claim.source.sizeBytes,
      },
      decoderFingerprintDigest,
      reauthorizedTargets
    )
    if (!targetSet) {
      return commitFailureAfterOperation(
        input,
        claim,
        securityFailure("DERIVATIVE_TARGET_SET_INVALID")
      )
    }
    await checkpoint("BEFORE_FINALIZATION")
    const finalCheck = await refreshAfterOperation(input, claim)
    if (!finalCheck.ok) return settleFailedCheck(finalCheck, claim)
    const finalDigests = finalCheck.snapshot.stagedTargets
      .map((target) => target.manifestDigest)
      .sort()
    const candidateDigests = targetSet.targets
      .map((target) => target.manifestDigest)
      .sort()
    if (
      finalDigests.length !== candidateDigests.length ||
      finalDigests.some((digest, index) => digest !== candidateDigests[index])
    ) {
      return Object.freeze({
        kind: "STALE_DISCARDED",
        stage: "DERIVATIVES",
        reason: "CAS_LOST",
      })
    }
    const finalized = await dependencies.repositories.finalize({
      snapshot: finalCheck.snapshot,
      claim,
      finalizedAt: dependencies.clock.now(),
      targetSet,
      authorizedTargets:
        bundle.mode === "PRODUCTION"
          ? (Object.freeze(authorizedTargets) as ServiceMediaAuthorizedR2TargetTriple)
          : null,
    })
    if (finalized.kind === "STALE") {
      return Object.freeze({
        kind: "STALE_DISCARDED",
        stage: "DERIVATIVES",
        reason: finalized.reason,
      })
    }
    if (finalized.kind === "BLOCKED") {
      return Object.freeze({
        kind: "BLOCKED",
        stage: "DERIVATIVES",
        failureCode: finalized.failureCode,
      })
    }
    return Object.freeze({
      kind: "PROGRESSED",
      actionCode: "upload.derivative_target_set.committed",
      rootVersion: finalized.rootVersion,
      workVersion: finalized.workVersion,
    })
  }

  return Object.freeze({
    async runNext(input): Promise<ServiceMediaGovernanceStepOutcome> {
      const bundle = executionAuthority
      if (!isServerInternalGovernanceWorkerPrincipal(input.systemWorker)) {
        return Object.freeze({ kind: "BLOCKED", stage: "MALWARE_SCAN", failureCode: "SYSTEM_WORKER_REQUIRED" })
      }
      if (input.signal.aborted) {
        return Object.freeze({ kind: "CANCELLED", stage: null })
      }
      // Production cannot mint provider-bound work until the two missing
      // authorities exist. This preflight deliberately precedes every read,
      // enqueue, claim, ID allocation, or external call.
      if (bundle.mode === "PRODUCTION" && !bundle.imageSafety) {
        return Object.freeze({ kind: "AUTHORITY_UNAVAILABLE", stage: "IMAGE_SAFETY" })
      }
      if (bundle.mode === "PRODUCTION" && !bundle.moderation) {
        return Object.freeze({
          kind: "AUTHORITY_UNAVAILABLE",
          stage: "CONTENT_MODERATION",
        })
      }
      const loaded = await dependencies.repositories.loadNext(input)
      if (!loaded) {
        return Object.freeze({ kind: "STALE_DISCARDED", stage: "MALWARE_SCAN", reason: "WORK_NOT_FOUND" })
      }
      if (loaded.uploadId !== input.uploadId || loaded.purpose !== "service_media") {
        return Object.freeze({
          kind: "STALE_DISCARDED",
          stage: loaded.stage ?? "MALWARE_SCAN",
          reason: "WORK_ID_MISMATCH",
        })
      }
      if (loaded.rootState === "FINALIZED" && loaded.targetSetDigest) {
        return Object.freeze({
          kind: "ALREADY_COMPLETE",
          rootVersion: loaded.rootVersion,
          targetSetDigest: loaded.targetSetDigest,
        })
      }
      if (!loaded.stage || TERMINAL_ROOTS.has(loaded.rootState)) {
        return Object.freeze({
          kind: "STALE_DISCARDED",
          stage: loaded.stage ?? "MALWARE_SCAN",
          reason: "TERMINAL_ROOT",
        })
      }
      if (loaded.stage === "APPROVAL") {
        if (
          !loaded.fourSafeCurrent ||
          loaded.governanceSealSchemaVersion !== 3 ||
          !loaded.inspectionFingerprintDigest
        ) {
          return Object.freeze({
            kind: "BLOCKED",
            stage: "APPROVAL",
            failureCode: "FOUR_SAFE_AUTHORITY_MISSING",
          })
        }
        const result = await dependencies.repositories.approve({
          snapshot: loaded,
          systemWorker: input.systemWorker,
          derivativeWorkId: dependencies.ids.uuid(),
          approvedAt: dependencies.clock.now(),
        })
        return mapCommit("APPROVAL", result)
      }

      const expectedProviderCode = authorityCodeForStage(bundle, loaded.stage)
      if (
        loaded.providerCode !== expectedProviderCode ||
        (loaded.authorityMode !== undefined &&
          loaded.authorityMode !== bundle.mode) ||
        !loaded.source ||
        (bundle.mode === "PRODUCTION" &&
          !productionSourceAuthorityIsValid(loaded.source)) ||
        (bundle.mode === "TEST_FAKE" &&
          loaded.authorityMode !== undefined &&
          (!loaded.source.privateManifest ||
            loaded.source.privateManifest.storageProvider !== "TEST_FAKE"))
      ) {
        return Object.freeze({
          kind: "STALE_DISCARDED",
          stage: loaded.stage,
          reason: loaded.source ? "POLICY_MISMATCH" : "SOURCE_IDENTITY_MISMATCH",
        })
      }

      const leaseDuration =
        loaded.stage === "MALWARE_SCAN"
          ? 5 * 60_000
          : GOVERNANCE_WORK_LEASE_DURATION_MS[loaded.stage]
      const claimedAt = dependencies.clock.now()
      const claimed = await dependencies.repositories.claim({
        snapshot: loaded,
        systemWorker: input.systemWorker,
        attemptId: dependencies.ids.uuid(),
        leaseId: dependencies.ids.uuid(),
        claimedAt,
        leaseExpiresAt: new Date(claimedAt.getTime() + leaseDuration),
      })
      if (claimed.kind === "STALE") {
        return Object.freeze({
          kind: "STALE_DISCARDED",
          stage: loaded.stage,
          reason: claimed.reason,
        })
      }
      const initialClaim = claimed.snapshot.claim
      if (!initialClaim) {
        return Object.freeze({
          kind: "STALE_DISCARDED",
          stage: loaded.stage,
          reason: "CLAIM_RECEIPT_MISMATCH",
        })
      }
      const initialMismatch = exactClaimMatchesSnapshot(
        claimed.snapshot,
        initialClaim,
        input.systemWorker,
        bundle.mode,
        input.expectedWorkId
      )
      if (
        initialMismatch ||
        initialClaim.providerCode !==
          authorityCodeForStage(bundle, initialClaim.stage)
      ) {
        return Object.freeze({
          kind: "STALE_DISCARDED",
          stage: loaded.stage,
          reason: initialMismatch ?? "POLICY_MISMATCH",
        })
      }
      let claim: ServiceMediaGovernanceClaimAuthority = initialClaim
      await checkpoint("AFTER_CLAIM")
      if (input.signal.aborted) {
        return Object.freeze({ kind: "CANCELLED", stage: claim.stage })
      }
      if (
        claim.stage === "DERIVATIVES" &&
        (!claimed.snapshot.fourSafeCurrent ||
          claimed.snapshot.governanceSealSchemaVersion !== 3 ||
          claimed.snapshot.rootState !== "APPROVED" ||
          !claimed.snapshot.inspectionFingerprintDigest ||
          (bundle.mode === "PRODUCTION" &&
            (!claimed.snapshot.approvalCapability ||
              !claimed.snapshot.derivativeAuthority ||
              !productionSourceAuthorityIsValid(claim.source))))
      ) {
        return Object.freeze({
          kind: "BLOCKED",
          stage: "DERIVATIVES",
          failureCode: "DERIVATIVE_CAPABILITY_MISSING",
        })
      }
      if (
        claim.stage === "DERIVATIVES" &&
        bundle.mode === "TEST_FAKE" &&
        claimed.snapshot.stagedTargets.length ===
          SERVICE_MEDIA_EXACT_TARGET_SLOTS.length
      ) {
        return finalizePersistedTargetSet(
          input,
          claim,
          claimed.snapshot,
          claimed.snapshot.inspectionFingerprintDigest!,
          null
        )
      }

      const sourceCheck = await refreshBeforeOperation(input, claim, bundle.sourceReader.hardDeadlineMs)
      if (!sourceCheck.ok) {
        return settleFailedCheck(sourceCheck, claim)
      }
      let sourceResult: Awaited<ReturnType<ServiceMediaSourceReader["read"]>>
      try {
        sourceResult = await bundle.sourceReader.read({
          source: claim.source,
          claim,
          signal: input.signal,
        })
      } catch {
        sourceResult = Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureCode: "SOURCE_AUTHORITY_INTERNAL_FAILURE",
            failureClass: "DEPENDENCY_UNAVAILABLE",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE",
          }),
        })
      }
      if (sourceResult.kind === "CALLER_CANCELLED" || input.signal.aborted) {
        return Object.freeze({ kind: "CANCELLED", stage: claim.stage })
      }
      if (sourceResult.kind !== "SAFE") {
        const postSourceCheck = await refreshAfterOperation(input, claim)
        if (!postSourceCheck.ok) {
          return settleFailedCheck(postSourceCheck, claim)
        }
        const candidateFailure =
          sourceResult.kind === "FAILED"
            ? sourceResult.failure
            : sourceResult.value
        const projectedFailure = projectServiceMediaSourceReadFailure(
          candidateFailure,
          bundle.mode
        )
        const failure = projectedFailure
          ? projectedFailure
          : closedStageFailure("SOURCE_AUTHORITY_INTERNAL_FAILURE")
        const commit = await dependencies.repositories.commitStage({
          snapshot: postSourceCheck.snapshot,
          claim,
          result: {
            kind: "FAILED",
            failure,
          },
          committedAt: dependencies.clock.now(),
        })
        return mapCommit(claim.stage, commit)
      }
      if (!sourceManifestMatchesClaim(sourceResult.value.manifest, claim)) {
        return commitFailureAfterOperation(
          input,
          claim,
          securityFailure("SOURCE_AUTHORITY_RESULT_MISMATCH")
        )
      }
      await checkpoint("AFTER_SOURCE_READ")

      const runStage = async (): Promise<
        StageAuthorityResult<
          ServiceMediaSafeStageValue | ServiceMediaInspectionSafeValue,
          ServiceMediaRejectedStageValue,
          ServiceMediaStageFailure
        >
      > => {
        const operationInput = Object.freeze({
          source: sourceResult.value,
          claim,
          signal: input.signal,
        })
        switch (claim.stage) {
          case "MALWARE_SCAN":
            return bundle.malware.run(operationInput)
          case "MEDIA_INTEGRITY":
            return bundle.image.inspect(operationInput)
          case "IMAGE_SAFETY":
            return bundle.imageSafety!.run(operationInput)
          case "CONTENT_MODERATION":
            return bundle.moderation!.run(operationInput)
          case "DERIVATIVES":
            throw new TypeError("Derivative stage uses the capability path")
        }
      }

      if (claim.stage !== "DERIVATIVES") {
        const authority =
          claim.stage === "MALWARE_SCAN"
            ? bundle.malware
            : claim.stage === "MEDIA_INTEGRITY"
              ? { hardDeadlineMs: bundle.image.inspectionHardDeadlineMs }
              : claim.stage === "IMAGE_SAFETY"
                ? bundle.imageSafety!
                : bundle.moderation!
        const operationCheck = await refreshBeforeOperation(
          input,
          claim,
          authority.hardDeadlineMs
        )
        if (!operationCheck.ok) {
          return settleFailedCheck(operationCheck, claim)
        }
        let stageResult: Awaited<ReturnType<typeof runStage>>
        try {
          stageResult = await runStage()
        } catch {
          stageResult = Object.freeze({
            kind: "FAILED",
            failure: Object.freeze({
              failureCode: "STAGE_AUTHORITY_INTERNAL_FAILURE",
              failureClass: "DEPENDENCY_UNAVAILABLE",
              failureDisposition: "RETRYABLE_TO_MAX_FIVE",
            }),
          })
        }
        if (stageResult.kind === "CALLER_CANCELLED" || input.signal.aborted) {
          return Object.freeze({ kind: "CANCELLED", stage: claim.stage })
        }
        await checkpoint("AFTER_STAGE_CALL")
        const postCheck = await refreshAfterOperation(input, claim)
        if (!postCheck.ok) {
          return settleFailedCheck(postCheck, claim)
        }
        const result =
          stageResult.kind === "SAFE"
            ? {
                kind: "SAFE" as const,
                normalizedEvidence: stageResult.value.normalizedEvidence,
                normalizedEvidenceDigest: stageResult.value.normalizedEvidenceDigest,
                ...(claim.stage === "MEDIA_INTEGRITY"
                  ? {
                      decoderFingerprintDigest: (
                        stageResult.value as ServiceMediaInspectionSafeValue
                      ).decoderFingerprintDigest,
                    }
                  : {}),
              }
            : stageResult.kind === "REJECTED" &&
                isServiceMediaStageFailureForResult(
                  stageResult.value.failure,
                  claim.stage,
                  bundle.mode,
                  "REJECTED"
                )
              ? {
                  kind: "REJECTED" as const,
                  normalizedEvidence: stageResult.value.normalizedEvidence,
                  normalizedEvidenceDigest:
                    stageResult.value.normalizedEvidenceDigest,
                  failure: stageResult.value.failure,
                }
              : {
                  kind: "FAILED" as const,
                  failure:
                    stageResult.kind === "FAILED" &&
                    isServiceMediaStageFailureForResult(
                      stageResult.failure,
                      claim.stage,
                      bundle.mode,
                      "FAILED"
                    )
                      ? stageResult.failure
                      : closedStageFailure("STAGE_AUTHORITY_INTERNAL_FAILURE"),
                }
        const committed = await dependencies.repositories.commitStage({
          snapshot: postCheck.snapshot,
          claim,
          result,
          committedAt: dependencies.clock.now(),
        })
        return mapCommit(claim.stage, committed)
      }

      const deriveCheck = await refreshBeforeOperation(
        input,
        claim,
        bundle.image.derivativesHardDeadlineMs
      )
      if (!deriveCheck.ok) {
        return settleFailedCheck(deriveCheck, claim)
      }
      if (
        !deriveCheck.snapshot.fourSafeCurrent ||
        deriveCheck.snapshot.governanceSealSchemaVersion !== 3 ||
        deriveCheck.snapshot.rootState !== "APPROVED" ||
        !deriveCheck.snapshot.inspectionFingerprintDigest
      ) {
        return commitFailureAfterOperation(
          input,
          claim,
          securityFailure("DERIVATIVE_CAPABILITY_INVALIDATED")
        )
      }
      const current =
        bundle.mode === "PRODUCTION"
          ? (deriveCheck.snapshot.derivativeAuthority ?? null)
          : null
      const capability =
        bundle.mode === "PRODUCTION" &&
        current &&
        deriveCheck.snapshot.approvalCapability &&
        productionDerivativeAuthorityMatchesSnapshot(
          current,
          deriveCheck.snapshot,
          claim
        )
          ? issueServiceMediaDerivativeExecutionCapability({
              approvalCapability: deriveCheck.snapshot.approvalCapability,
              current,
              clock: dependencies.clock,
            })
          : null
      if (bundle.mode === "PRODUCTION" && (!current || !capability)) {
        return commitFailureAfterOperation(
          input,
          claim,
          securityFailure("DERIVATIVE_CAPABILITY_INVALIDATED")
        )
      }
      let derivativeResult: Awaited<ReturnType<ServiceMediaImageAuthority["derive"]>>
      try {
        derivativeResult = await bundle.image.derive({
          source: sourceResult.value,
          claim,
          signal: input.signal,
          capability,
          current,
        })
      } catch {
        derivativeResult = Object.freeze({
          kind: "FAILED",
          failure: Object.freeze({
            failureCode: "DERIVATIVE_AUTHORITY_INTERNAL_FAILURE",
            failureClass: "DERIVATIVE_FAILURE",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE",
          }),
        })
      }
      if (derivativeResult.kind === "CALLER_CANCELLED" || input.signal.aborted) {
        return Object.freeze({ kind: "CANCELLED", stage: "DERIVATIVES" })
      }
      if (derivativeResult.kind !== "SAFE") {
        const postDerivativeCheck = await refreshAfterOperation(input, claim)
        if (!postDerivativeCheck.ok) {
          return settleFailedCheck(postDerivativeCheck, claim)
        }
        const candidateFailure =
          derivativeResult.kind === "FAILED"
            ? derivativeResult.failure
            : derivativeResult.value
        const failure =
          ((derivativeResult.kind === "FAILED" &&
            isServiceMediaStageFailureForResult(
              candidateFailure,
              "DERIVATIVE_GENERATION",
              bundle.mode,
              "FAILED"
            )) ||
            (derivativeResult.kind === "REJECTED" &&
              isServiceMediaStageFailureForResult(
                candidateFailure,
                "DERIVATIVE_GENERATION",
                bundle.mode,
                "REJECTED"
              )))
          ? candidateFailure
          : closedStageFailure("DERIVATIVE_AUTHORITY_INTERNAL_FAILURE")
        const committed = await dependencies.repositories.commitStage({
          snapshot: postDerivativeCheck.snapshot,
          claim,
          result: {
            kind: "FAILED",
            failure,
          },
          committedAt: dependencies.clock.now(),
        })
        return mapCommit("DERIVATIVES", committed)
      }
      if (
        derivativeResult.value.decoderFingerprintDigest !==
        deriveCheck.snapshot.inspectionFingerprintDigest ||
        derivativeResult.value.outputs.length !== 3 ||
        derivativeResult.value.outputs.some(
          (output, index) =>
            output.slot.variant !== SERVICE_MEDIA_EXACT_TARGET_SLOTS[index]!.variant ||
            output.slot.targetMaximumWidth !==
              SERVICE_MEDIA_EXACT_TARGET_SLOTS[index]!.targetMaximumWidth
        )
      ) {
        return commitFailureAfterOperation(
          input,
          claim,
          securityFailure("DERIVATIVE_OUTPUT_AUTHORITY_MISMATCH")
        )
      }
      await checkpoint("AFTER_DERIVATIVE_GENERATION")
      const decoderFingerprintDigest =
        derivativeResult.value.decoderFingerprintDigest
      const validationOptions = targetValidationOptions(
        bundle.mode,
        decoderFingerprintDigest
      )
      const freshProductionAuthorities: AuthorizedR2DerivativeTargetV1[] = []
      for (let index = 0; index < 3; index += 1) {
        const output = derivativeResult.value.outputs[index]!
        const reuseCheck = await refreshAfterOperation(input, claim)
        if (!reuseCheck.ok) {
          return settleFailedCheck(reuseCheck, claim)
        }
        const persistedMatches = reuseCheck.snapshot.stagedTargets.filter(
          (target) =>
            target.variant === output.slot.variant &&
            target.targetMaximumWidth === output.slot.targetMaximumWidth
        )
        if (persistedMatches.length > 1) {
          return commitFailureAfterOperation(
            input,
            claim,
            securityFailure("DUPLICATE_STAGED_TARGET_AUTHORITY")
          )
        }
        if (persistedMatches.length === 1 && bundle.mode === "TEST_FAKE") {
          let reauthorized: ServiceMediaPersistedTargetAuthorizationResult
          try {
            reauthorized = bundle.derivativeStore.reauthorizePersistedTarget({
              source: claim.source,
              decoderFingerprintDigest,
              slot: output.slot,
              target: persistedMatches[0]!,
            })
          } catch {
            reauthorized = Object.freeze({
              kind: "FAILED",
              failure: Object.freeze({
                failureCode: "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE",
                failureClass: "R2_FAILURE",
                failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
              }),
            })
          }
          if (reauthorized.kind === "FAILED") {
            return commitFailureAfterOperation(
              input,
              claim,
              isServiceMediaStageFailureForOperation(
                reauthorized.failure,
                "DERIVATIVE_REAUTHORIZATION",
                bundle.mode
              )
                ? reauthorized.failure
                : closedStageFailure(
                    "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE"
                  )
            )
          }
          if (
            reauthorized.target.manifestDigest !==
              persistedMatches[0]!.manifestDigest ||
            !validateServiceMediaTargetManifestV2(
              sourceResult.value.manifest,
              reauthorized.target,
              output.slot,
              validationOptions
            )
          ) {
            return commitFailureAfterOperation(
              input,
              claim,
              securityFailure("STAGED_TARGET_REAUTHORIZATION_MISMATCH")
            )
          }
          await checkpoint(
            index === 0
              ? "AFTER_480_PROOF"
              : index === 1
                ? "AFTER_960_PROOF"
                : "AFTER_1600_PROOF"
          )
          continue
        }
        const storeCheck = await refreshBeforeOperation(
          input,
          claim,
          bundle.derivativeStore.hardDeadlineMs
        )
        if (!storeCheck.ok) {
          return settleFailedCheck(storeCheck, claim)
        }
        let written: ServiceMediaDerivativeWriteResult
        try {
          written = await bundle.derivativeStore.write({
            source: claim.source,
            slot: output.slot,
            decoderFingerprintDigest:
              derivativeResult.value.decoderFingerprintDigest,
            bytes: output.bytes,
            signal: input.signal,
          })
        } catch {
          written = Object.freeze({
            kind: "FAILED",
            failure: Object.freeze({
              failureCode: "DERIVATIVE_STORE_INTERNAL_FAILURE",
              failureClass: "R2_FAILURE",
              failureDisposition: "RETRYABLE_TO_MAX_FIVE",
            }),
          })
        }
        if (written.kind === "CALLER_CANCELLED" || input.signal.aborted) {
          return Object.freeze({ kind: "CANCELLED", stage: "DERIVATIVES" })
        }
        const postStoreCheck = await refreshAfterOperation(input, claim)
        if (!postStoreCheck.ok) {
          return settleFailedCheck(postStoreCheck, claim)
        }
        if (written.kind === "FAILED") {
          const failure = isServiceMediaStageFailureForOperation(
            written.failure,
            "DERIVATIVE_WRITE",
            bundle.mode
          )
            ? written.failure
            : closedStageFailure("DERIVATIVE_STORE_INTERNAL_FAILURE")
          const committed = await dependencies.repositories.commitStage({
            snapshot: postStoreCheck.snapshot,
            claim,
            result: { kind: "FAILED", failure },
            committedAt: dependencies.clock.now(),
          })
          return mapCommit("DERIVATIVES", committed)
        }
        const target = written.authority
        if (
          (bundle.mode === "PRODUCTION" &&
            !isLocallyAuthorizedR2DerivativeTargetV1(target)) ||
          target.technicalVariant !== output.slot.variant ||
          target.targetMaximumWidth !== output.slot.targetMaximumWidth ||
          target.sourceManifestDigest !== claim.source.manifestDigest ||
          target.sourceObjectVersion !== claim.source.objectVersion ||
          target.sourceSha256 !== claim.source.sha256
        ) {
          return commitFailureAfterOperation(
            input,
            claim,
            securityFailure("DERIVATIVE_STORAGE_AUTHORITY_MISMATCH")
          )
        }
        let targetManifest: UploadTargetObjectManifestV2
        try {
          targetManifest = bundle.derivativeStore.composeTargetManifest({
            source: sourceResult.value.manifest,
            authority: target,
            decoderFingerprintDigest,
            manifestId: dependencies.ids.uuid(),
            boundAt: dependencies.clock.now(),
          })
        } catch {
          return commitFailureAfterOperation(
            input,
            claim,
            securityFailure("DERIVATIVE_TARGET_COMPOSITION_FAILED")
          )
        }
        if (
          !validateServiceMediaTargetManifestV2(
            sourceResult.value.manifest,
            targetManifest,
            output.slot,
            validationOptions
          )
        ) {
          return commitFailureAfterOperation(
            input,
            claim,
            securityFailure("DERIVATIVE_TARGET_MANIFEST_INVALID")
          )
        }
        const staged = await dependencies.repositories.stageTarget({
          snapshot: postStoreCheck.snapshot,
          claim,
          target: targetManifest,
          decoderFingerprintDigest,
          authorizedTarget:
            bundle.mode === "PRODUCTION" &&
            isLocallyAuthorizedR2DerivativeTargetV1(target)
              ? target
              : null,
          reconciliationOutcome: written.reconciliationOutcome,
          stagedAt: dependencies.clock.now(),
        })
        if (staged.kind === "STALE") {
          return Object.freeze({ kind: "STALE_DISCARDED", stage: "DERIVATIVES", reason: staged.reason })
        }
        if (!staged.snapshot.claim) {
          return Object.freeze({
            kind: "STALE_DISCARDED",
            stage: "DERIVATIVES",
            reason: "CLAIM_RECEIPT_MISMATCH",
          })
        }
        claim = staged.snapshot.claim
        if (
          bundle.mode === "PRODUCTION" &&
          isLocallyAuthorizedR2DerivativeTargetV1(target)
        ) {
          freshProductionAuthorities.push(target)
        }
        await checkpoint(
          index === 0
            ? "AFTER_480_PROOF"
            : index === 1
              ? "AFTER_960_PROOF"
              : "AFTER_1600_PROOF"
        )
      }
      const stagedCheck = await refreshAfterOperation(input, claim)
      if (!stagedCheck.ok) return settleFailedCheck(stagedCheck, claim)
      if (
        bundle.mode === "PRODUCTION" &&
        freshProductionAuthorities.length !==
          SERVICE_MEDIA_EXACT_TARGET_SLOTS.length
      ) {
        return commitFailureAfterOperation(
          input,
          claim,
          securityFailure("STAGED_TARGET_REAUTHORIZATION_MISMATCH")
        )
      }
      return finalizePersistedTargetSet(
        input,
        claim,
        stagedCheck.snapshot,
        decoderFingerprintDigest,
        bundle.mode === "PRODUCTION"
          ? (Object.freeze(
              freshProductionAuthorities
            ) as ServiceMediaAuthorizedR2TargetTriple)
          : null
      )
    },
  })
}
