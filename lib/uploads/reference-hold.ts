import type {
  UploadHoldType,
  UploadReferenceSubjectType,
  UploadReferenceType,
} from "@/lib/uploads/contracts"

export type AttachUploadReferenceCommand = Readonly<{
  uploadId: string
  expectedUploadVersion: number
  referenceId: string
  referenceType: UploadReferenceType
  resourceVersion: number
  subjectType?: UploadReferenceSubjectType
  subjectId?: string
  subjectVersion?: number
  displayOrder?: number
  governanceEpoch?: number
  altText?: string | null
  idempotencyKey: string
}>

export type DetachUploadReferenceCommand = Readonly<{
  uploadId: string
  expectedUploadVersion: number
  referenceId: string
  expectedReferenceVersion: number
  idempotencyKey: string
}>

export type ApplyUploadHoldCommand = Readonly<{
  uploadId: string
  expectedUploadVersion: number
  holdId: string
  holdType: UploadHoldType
  reasonCode: string
  idempotencyKey: string
}>

export type ClearUploadHoldCommand = Readonly<{
  uploadId: string
  expectedUploadVersion: number
  holdId: string
  expectedHoldVersion: number
  idempotencyKey: string
}>
