import { validateMessageLinks } from "@/lib/domain/conversations/link-validation"
import { validatePrivateInquiryMessageBody } from "@/lib/domain/conversations/private-inquiry-contact-policy"
import { MESSAGE_BODY_MAX_CODE_POINTS } from "@/lib/domain/conversations/types"
import {
  normalizePlainText,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"

export type MessageBodyValidationFailure =
  | "BODY_REQUIRED"
  | "BODY_TOO_LONG"
  | "BODY_INVALID"
  | "CONTACT_POLICY_BLOCKED"
  | "LINK_SCHEME_BLOCKED"

export type MessageBodyValidationResult =
  | Readonly<{ ok: true; normalizedBody: string }>
  | Readonly<{ ok: false; code: MessageBodyValidationFailure }>

export function validateAndNormalizeMessageBody(
  body: unknown,
  environment: "production" | "development" | "test",
  options: Readonly<{ allowEmpty?: boolean }> = {}
): MessageBodyValidationResult {
  if (typeof body !== "string") {
    return { ok: false, code: "BODY_INVALID" }
  }
  if (body.trim().length === 0) {
    return options.allowEmpty
      ? { ok: true, normalizedBody: "" }
      : { ok: false, code: "BODY_REQUIRED" }
  }
  let normalized: string
  try {
    normalized = normalizePlainText(body, "multiline")
  } catch {
    return { ok: false, code: "BODY_INVALID" }
  }
  if (unicodeCodePointLength(normalized) > MESSAGE_BODY_MAX_CODE_POINTS) {
    return { ok: false, code: "BODY_TOO_LONG" }
  }
  const linkIssues = validateMessageLinks(normalized)
  if (linkIssues.includes("LINK_SCHEME_BLOCKED")) {
    return { ok: false, code: "LINK_SCHEME_BLOCKED" }
  }
  const contactIssues = validatePrivateInquiryMessageBody(
    normalized,
    environment
  )
  if (contactIssues.length > 0) {
    return { ok: false, code: "CONTACT_POLICY_BLOCKED" }
  }
  return { ok: true, normalizedBody: normalized }
}
