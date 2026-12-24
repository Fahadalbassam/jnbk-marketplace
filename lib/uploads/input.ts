import { z } from "zod"

import {
  UPLOAD_PARENT_TYPES,
  UPLOAD_PURPOSES,
  type UploadClientDeclaredMetadata,
  type UploadParentReference,
  type UploadPurpose,
} from "@/lib/uploads/contracts"
import {
  uploadFailure,
  uploadSuccess,
  type UploadResult,
} from "@/lib/uploads/errors"
import {
  type UploadPurposePolicy,
  isExactUploadPurposePolicy,
} from "@/lib/uploads/policy"

const LOWERCASE_UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const SHA256_PATTERN = /^[0-9a-f]{64}$/u
const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u
const CONTROL_OR_SEPARATOR_PATTERN = /[\u0000-\u001f\u007f-\u009f\\/\p{Cf}]/u
const DEFAULT_IGNORABLE_PATTERN = /\p{Default_Ignorable_Code_Point}/u
const VARIATION_SELECTOR_PATTERN = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u
const MARK_PATTERN = /\p{M}/gu
const WHITESPACE_PATTERN = /\s/gu
const VISIBLE_BASE_PATTERN = /[\p{L}\p{N}\p{P}\p{S}]/u

export const uploadIntentClientInputSchema = z
  .object({
    purpose: z.enum(UPLOAD_PURPOSES),
    parentType: z.enum(UPLOAD_PARENT_TYPES),
    parentId: z.string().regex(LOWERCASE_UUID_V4_PATTERN),
    filename: z.string().min(1).max(255),
    declaredMimeType: z
      .string()
      .min(1)
      .max(128)
      .transform((value) => value.trim().toLowerCase())
      .refine((value) => MIME_PATTERN.test(value)),
    declaredSizeBytes: z
      .number()
      .int()
      .positive()
      .finite()
      .refine(Number.isSafeInteger),
    declaredSha256: z.string().regex(SHA256_PATTERN).optional().nullable(),
  })
  .strict()

export type UploadIntentClientInput = Readonly<{
  purpose: UploadPurpose
  parent: UploadParentReference
  metadata: UploadClientDeclaredMetadata
}>

export function isEffectivelyInvisibleFilename(value: string): boolean {
  const normalized = value.normalize("NFKC").trim()
  if (normalized.length === 0) return true
  if (
    CONTROL_OR_SEPARATOR_PATTERN.test(normalized) ||
    DEFAULT_IGNORABLE_PATTERN.test(normalized) ||
    VARIATION_SELECTOR_PATTERN.test(normalized)
  ) {
    return true
  }
  const withoutMarks = normalized
    .replace(MARK_PATTERN, "")
    .replace(WHITESPACE_PATTERN, "")
  return withoutMarks.length === 0 || !VISIBLE_BASE_PATTERN.test(withoutMarks)
}

export function normalizeUploadFilename(value: string): string {
  const normalized = value.normalize("NFKC").trim()
  if (
    normalized.length === 0 ||
    normalized.length > 255 ||
    isEffectivelyInvisibleFilename(normalized) ||
    normalized === "." ||
    normalized === ".."
  ) {
    throw new TypeError("Upload filename is invalid")
  }
  return normalized
}

export function parseUploadIntentClientInput(
  value: unknown
): UploadResult<UploadIntentClientInput> {
  const parsed = uploadIntentClientInputSchema.safeParse(value)
  if (!parsed.success) {
    return uploadFailure("UPLOAD_INTENT_INVALID", "Upload intent input is invalid")
  }

  try {
    return uploadSuccess({
      purpose: parsed.data.purpose,
      parent: {
        parentType: parsed.data.parentType,
        parentId: parsed.data.parentId,
      },
      metadata: {
        filename: normalizeUploadFilename(parsed.data.filename),
        declaredMimeType: parsed.data.declaredMimeType,
        declaredSizeBytes: parsed.data.declaredSizeBytes,
        declaredSha256: parsed.data.declaredSha256 ?? null,
      },
    })
  } catch {
    return uploadFailure("UPLOAD_INTENT_INVALID", "Upload filename is invalid")
  }
}

export function validateDeclaredMetadataAgainstPolicy(
  input: Readonly<{
    purpose: unknown
    metadata: UploadClientDeclaredMetadata
    policy: UploadPurposePolicy | null | undefined
  }>
): UploadResult<UploadClientDeclaredMetadata> {
  if (
    !isExactUploadPurposePolicy(input.policy) ||
    input.policy.purpose !== input.purpose
  ) {
    return uploadFailure(
      "UPLOAD_POLICY_UNAVAILABLE",
      "Upload purpose policy is unavailable"
    )
  }
  const policy = input.policy
  const metadataResult = parseUploadIntentClientInput({
    purpose: input.purpose,
    parentType: policy.allowedParentTypes[0],
    parentId: "00000000-0000-4000-8000-000000000000",
    filename: input.metadata.filename,
    declaredMimeType: input.metadata.declaredMimeType,
    declaredSizeBytes: input.metadata.declaredSizeBytes,
    declaredSha256: input.metadata.declaredSha256,
  })
  if (!metadataResult.ok) return metadataResult
  const metadata = metadataResult.value.metadata
  if (!policy.allowedDeclaredMimeTypes.includes(metadata.declaredMimeType)) {
    return uploadFailure(
      "UPLOAD_INTENT_INVALID",
      "Declared MIME type is not allowed for this purpose"
    )
  }
  if (
    policy.maxSizeBytes === null ||
    metadata.declaredSizeBytes > policy.maxSizeBytes
  ) {
    return uploadFailure(
      "UPLOAD_POLICY_UNAVAILABLE",
      "Upload size policy is unavailable"
    )
  }
  return uploadSuccess(metadata)
}
