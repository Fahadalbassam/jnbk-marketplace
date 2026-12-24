import type { UploadState } from "@/lib/uploads/contracts"
import type { UploadGovernanceWorkStatus } from "@/lib/uploads/governance-work"

export const UPLOAD_GOVERNANCE_PROJECTIONS = Object.freeze([
  "SOURCE_COMPLETE",
  "MALWARE_SAFE",
  "IMAGE_INSPECTION_SAFE",
  "IMAGE_SAFETY_SAFE",
  "CONTENT_MODERATION_SAFE",
  "GOVERNANCE_APPROVED",
  "DERIVATIVE_PENDING",
  "DERIVATIVES_READY",
  "SECURITY_FENCED",
  "TERMINAL_OR_DELETING",
] as const)
export type UploadGovernanceProjection =
  (typeof UPLOAD_GOVERNANCE_PROJECTIONS)[number]

export function isDerivativesReadyProjection(input: Readonly<{
  rootState: UploadState
  derivativesWorkStatus: UploadGovernanceWorkStatus | null
  targetSetValid: boolean
  allRequiredSafe: boolean
  governanceSealSchemaVersion: 2 | 3 | null
  normalizedEvidenceCurrent: boolean
}>): boolean {
  return (
    input.rootState === "FINALIZED" &&
    input.derivativesWorkStatus === "SUCCEEDED" &&
    input.governanceSealSchemaVersion === 3 &&
    input.normalizedEvidenceCurrent &&
    input.targetSetValid &&
    input.allRequiredSafe
  )
}

export function isPublicationReadyProjection(): false {
  return false
}

export const UPLOAD_LEGAL_TRANSITIONS: Readonly<
  Record<UploadState, readonly UploadState[]>
> = Object.freeze({
  INTENT_CREATED: Object.freeze(["OBJECT_RECEIVED", "REJECTED", "EXPIRED"] as const),
  OBJECT_RECEIVED: Object.freeze(["QUARANTINED", "REJECTED"] as const),
  QUARANTINED: Object.freeze(["SCAN_PENDING", "REJECTED", "EXPIRED"] as const),
  SCAN_PENDING: Object.freeze(["SCANNING", "REJECTED", "EXPIRED"] as const),
  SCANNING: Object.freeze(["SCAN_CLEAN", "SCAN_ERROR", "REJECTED"] as const),
  SCAN_ERROR: Object.freeze(["SCAN_PENDING", "REJECTED", "EXPIRED"] as const),
  SCAN_CLEAN: Object.freeze(["MODERATION_PENDING", "APPROVED", "REJECTED"] as const),
  MODERATION_PENDING: Object.freeze(["APPROVED", "REJECTED"] as const),
  APPROVED: Object.freeze(["FINALIZED", "REJECTED", "DELETION_PENDING"] as const),
  FINALIZED: Object.freeze(["DELETION_PENDING"] as const),
  REJECTED: Object.freeze(["DELETION_PENDING"] as const),
  DELETION_PENDING: Object.freeze(["DELETED"] as const),
  DELETED: Object.freeze([] as const),
  EXPIRED: Object.freeze(["DELETION_PENDING"] as const),
})

export function isUploadState(value: unknown): value is UploadState {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(UPLOAD_LEGAL_TRANSITIONS, value)
}

export function isLegalUploadTransition(from: UploadState, to: UploadState): boolean {
  return UPLOAD_LEGAL_TRANSITIONS[from].includes(to)
}

export function isUploadStateBlocked(state: UploadState): boolean {
  return ["REJECTED", "DELETION_PENDING", "DELETED", "EXPIRED"].includes(state)
}
