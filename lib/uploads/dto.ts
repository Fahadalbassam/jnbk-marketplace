import type { UploadRecord, UploadState } from "@/lib/uploads/contracts"
import type { UploadTransferOwnerDto } from "@/lib/uploads/transfer"

const OWNER_SAFE_REASONS = new Set([
  "UPLOAD_PENDING",
  "UPLOAD_REJECTED",
  "UPLOAD_EXPIRED",
  "UPLOAD_REMOVED",
  "UPLOAD_SCAN_UNAVAILABLE",
])

export type UploadOwnerStatusDto = Readonly<{
  uploadId: string
  purpose: string
  parentType: string
  parentId: string
  state: UploadState
  filename: string
  declaredMimeType: string
  declaredSizeBytes: number
  createdAt: string
  updatedAt: string
  intentExpiresAt: string
  safeReasonCode: string | null
}>

export type UploadOwnerDecisionDto = Readonly<{
  decisionType: string
  result: "PENDING" | "SAFE" | "REJECTED" | "ERROR"
  safeReasonCode: string | null
  createdAt: string
}>

export type CreateServiceMediaIntentRequest = Readonly<{
  parent: Readonly<{ type: "service_gig"; id: string }>
  purpose: "service_media"
  filename: string
  declaredMimeType: string
  declaredSizeBytes: number
  declaredSha256?: string
}>

export type CreateServiceMediaIntentResponse = Readonly<{
  uploadId: string
  state: "INTENT_CREATED"
  expiresAt: string
  transfer: UploadTransferOwnerDto
}>

export type CompleteServiceMediaUploadRequest = Readonly<{
  expectedUploadVersion: number
}>

export type ServiceMediaOwnerItemDto = Readonly<{
  uploadId: string
  displayOrder: number
  altText?: string
  status: "UPLOADING" | "PROCESSING" | "READY" | "REJECTED" | "EXPIRED"
  safeReasonCode?: string
  updatedAt: string
}>

export type ServiceMediaUploadStatusDto = UploadOwnerStatusDto &
  Readonly<{
    status: "UPLOADING" | "PROCESSING" | "READY" | "REJECTED" | "EXPIRED"
  }>

const SECRET_SENTINEL_PATTERN =
  /(?:bucket|r2|cloudmersive|presign|object[-_ ]?key|sha256|checksum|manifest|provider|secret|credential)/iu

export function mapUploadOwnerSafeReason(value: string | null): string | null {
  return value !== null && OWNER_SAFE_REASONS.has(value) ? value : null
}

export function toUploadOwnerStatusDto(
  upload: UploadRecord
): UploadOwnerStatusDto {
  const reason = mapUploadOwnerSafeReason(upload.publicReasonCode)
  return Object.freeze({
    uploadId: upload.uploadId,
    purpose: upload.purpose,
    parentType: upload.parentType,
    parentId: upload.parentId,
    state: upload.state,
    filename: upload.clientMetadata.filename,
    declaredMimeType: upload.clientMetadata.declaredMimeType,
    declaredSizeBytes: upload.clientMetadata.declaredSizeBytes,
    createdAt: upload.createdAt.toISOString(),
    updatedAt: upload.updatedAt.toISOString(),
    intentExpiresAt: upload.intentExpiresAt.toISOString(),
    safeReasonCode: reason,
  })
}

export function uploadDtoContainsForbiddenSentinel(value: unknown): boolean {
  const serialized = JSON.stringify(value)
  return SECRET_SENTINEL_PATTERN.test(serialized)
}

export function mapUploadStateToServiceMediaOwnerStatus(
  state: UploadOwnerStatusDto["state"]
): ServiceMediaOwnerItemDto["status"] {
  switch (state) {
    case "INTENT_CREATED":
      return "UPLOADING"
    case "OBJECT_RECEIVED":
    case "QUARANTINED":
    case "SCAN_PENDING":
    case "SCANNING":
    case "SCAN_ERROR":
    case "SCAN_CLEAN":
    case "MODERATION_PENDING":
    case "APPROVED":
      return "PROCESSING"
    case "FINALIZED":
      return "READY"
    case "REJECTED":
      return "REJECTED"
    case "EXPIRED":
    case "DELETION_PENDING":
    case "DELETED":
      return "EXPIRED"
    default:
      return "PROCESSING"
  }
}

export function toServiceMediaUploadStatusDto(
  upload: UploadRecord
): ServiceMediaUploadStatusDto {
  const base = toUploadOwnerStatusDto(upload)
  return Object.freeze({
    ...base,
    status: mapUploadStateToServiceMediaOwnerStatus(base.state),
  })
}
