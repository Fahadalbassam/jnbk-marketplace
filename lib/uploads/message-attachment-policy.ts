/** Locked message attachment product constants (upload-contract.md + B1). */
export const MESSAGE_ATTACHMENT_POLICY_VERSION =
  "message-attachment-policy-v1" as const
export const MESSAGE_ATTACHMENT_GOVERNANCE_POLICY_VERSION =
  "message-attachment-governance-v1" as const
export const MESSAGE_ATTACHMENT_MALWARE_POLICY_ID =
  "message-attachment-malware-v1" as const
export const MESSAGE_ATTACHMENT_INTEGRITY_POLICY_ID =
  "message-attachment-integrity-v1" as const
export const MESSAGE_ATTACHMENT_TEST_RETENTION_POLICY_VERSION =
  "test-only-message-attachment-byte-retention-v1" as const
export const MESSAGE_ATTACHMENT_TEST_RETENTION_CLASS =
  "test-only-message-attachment-byte-v1" as const
export const MESSAGE_ATTACHMENT_TEST_EVIDENCE_RETENTION_POLICY_VERSION =
  "test-only-message-attachment-governance-evidence-v1" as const

export const MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES = 25 * 1024 * 1024
export const MESSAGE_ATTACHMENT_MAX_PER_MESSAGE = 5 as const
export const MESSAGE_ATTACHMENT_INTENT_TTL_MS = 24 * 60 * 60 * 1000

export const MESSAGE_ATTACHMENT_ALLOWED_DECLARED_MIME_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const)

export const MESSAGE_ATTACHMENT_ALLOWED_FILENAME_EXTENSIONS = Object.freeze([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".pdf",
] as const)

export function isMessageAttachmentAllowedDeclaredMime(
  value: string
): value is (typeof MESSAGE_ATTACHMENT_ALLOWED_DECLARED_MIME_TYPES)[number] {
  return (
    MESSAGE_ATTACHMENT_ALLOWED_DECLARED_MIME_TYPES as readonly string[]
  ).includes(value)
}

export function filenameMatchesMessageAttachmentMime(
  filename: string,
  mimeType: string
): boolean {
  const normalized = filename.normalize("NFKC").trim().toLowerCase()
  const extensions: Readonly<Record<string, readonly string[]>> = Object.freeze(
    {
      "image/jpeg": Object.freeze([".jpg", ".jpeg"]),
      "image/png": Object.freeze([".png"]),
      "image/webp": Object.freeze([".webp"]),
      "application/pdf": Object.freeze([".pdf"]),
    }
  )
  return (extensions[mimeType] ?? []).some((extension) =>
    normalized.endsWith(extension)
  )
}
