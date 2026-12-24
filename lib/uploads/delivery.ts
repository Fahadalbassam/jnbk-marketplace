import type {
  UploadDeliveryMode,
  UploadTargetRole,
  UploadTargetVariant,
} from "@/lib/uploads/contracts"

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
