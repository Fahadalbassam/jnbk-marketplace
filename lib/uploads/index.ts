import "server-only"

export { createUploadCoordinator } from "@/lib/uploads/coordinator"
export type {
  UploadCoordinator,
  UploadCoordinatorDependencies,
} from "@/lib/uploads/coordinator"

export {
  UPLOAD_BLOCKED_STATES,
  UPLOAD_CLEANUP_OUTCOMES,
  UPLOAD_DECISION_RESULTS,
  UPLOAD_DECISION_SOURCES,
  UPLOAD_DECISION_TYPES,
  UPLOAD_DELIVERY_MODES,
  UPLOAD_EXPOSURE_CLASSES,
  UPLOAD_HOLD_TYPES,
  UPLOAD_OBJECT_RELATIONSHIPS,
  UPLOAD_PARENT_RELATIONSHIPS,
  UPLOAD_PARENT_TYPES,
  UPLOAD_PURPOSE_ALIASES,
  UPLOAD_PURPOSES,
  UPLOAD_REFERENCE_STATES,
  UPLOAD_REFERENCE_TYPES,
  UPLOAD_STATES,
  UPLOAD_STORAGE_BUCKET_CODES,
  UPLOAD_STORAGE_PROVIDERS,
  UPLOAD_TARGET_ROLES,
  UPLOAD_TARGET_VARIANTS,
} from "@/lib/uploads/contracts"
export type {
  UploadCleanupOutcome,
  UploadDecisionCandidate,
  UploadDecisionResult,
  UploadDecisionType,
  UploadDeliveryAuthorization,
  UploadDeliveryMode,
  UploadDeliveryTarget,
  UploadExposureClass,
  UploadHoldType,
  UploadObjectRelationship,
  UploadParentReference,
  UploadParentRelationship,
  UploadParentType,
  UploadPurpose,
  UploadReferenceState,
  UploadReferenceType,
  UploadState,
  UploadStorageBucketCode,
  UploadStorageProvider,
  UploadTargetRole,
  UploadTargetVariant,
} from "@/lib/uploads/contracts"
export {
  mapUploadOwnerSafeReason,
  toUploadOwnerStatusDto,
} from "@/lib/uploads/dto"
export type {
  UploadOwnerDecisionDto,
  UploadOwnerStatusDto,
} from "@/lib/uploads/dto"
export {
  UPLOAD_ERROR_CODES,
  uploadFailure,
  uploadSuccess,
} from "@/lib/uploads/errors"
export type {
  UploadErrorCode,
  UploadFailure,
  UploadResult,
} from "@/lib/uploads/errors"
export {
  normalizeUploadFilename,
  parseUploadIntentClientInput,
  uploadIntentClientInputSchema,
} from "@/lib/uploads/input"
export type { UploadIntentClientInput } from "@/lib/uploads/input"
export {
  getUploadParentRule,
  isUploadParentId,
  isUploadParentType,
  validateUploadParentReference,
  UPLOAD_PURPOSE_PARENT_RULES,
} from "@/lib/uploads/parent-binding"
export {
  getUploadPurposeMaximumExposure,
  isDefinedUploadPurpose,
  isUploadExposureAllowedForPurpose,
  RUNTIME_ENABLED_UPLOAD_PURPOSES,
  UPLOAD_PURPOSE_MAX_EXPOSURE,
} from "@/lib/uploads/policy"
export type {
  ApplyUploadHoldCommand,
  AttachUploadReferenceCommand,
  ClearUploadHoldCommand,
  DetachUploadReferenceCommand,
} from "@/lib/uploads/reference-hold"
export {
  isLegalUploadTransition,
  isUploadState,
  isUploadStateBlocked,
  UPLOAD_LEGAL_TRANSITIONS,
} from "@/lib/uploads/state-machine"
export type {
  AuthorizeUploadDeliveryCommand,
  BindUploadSourceCommand,
  CompleteUploadDeletionCommand,
  ConsumeUploadDeliveryCommand,
  CreateUploadIntentCommand,
  FinalizeUploadTargetsCommand,
  RejectUploadCommand,
  ReclaimExpiredUploadScanCommand,
  UploadDeletionResult,
  UploadHoldMutationResult,
  UploadReferenceMutationResult,
  VersionedUploadCommand,
} from "@/lib/db/repositories/upload.repository"
