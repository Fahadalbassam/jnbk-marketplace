import { validatePrivateInquiryMessageBody } from "@/lib/domain/conversations/private-inquiry-contact-policy"
import { validateMessageLinks } from "@/lib/domain/conversations/link-validation"
import { unicodeCodePointLength } from "@/lib/domain/services/gigs/normalization"

const GENERIC_PREVIEW = "New message"
const MAX_PLAIN_PREVIEW_CODE_POINTS = 120 as const

const emailPattern =
  /[a-z0-9._%+-]{1,64}\s*@\s*[a-z0-9.-]{1,253}\s*\.\s*[a-z]{2,63}\b/iu
const phonePattern = /(?:\+?\d[\d ().-]{5,}\d)/u
const urlPattern = /(?:https?:\/\/|www\.)\S+/iu
const privateDestinationPattern =
  /(?:whats\s*app|واتساب|discord|ديسكورد|telegram|تلغرام|تليجرام|teams|zoom|workspace|مساحة\s+العمل|رابط\s+العمل|@[a-z0-9_]{2,})/iu
const paymentSensitivePattern =
  /(?:paypal|باي\s*بال|bank\s+transfer|تحويل\s+بنكي|iban|آيبان|ايبان|usdt|crypto|bitcoin|payment\s+link|رابط\s+الدفع|\bbudget\b|ميزاني(?:ة|تي)|\bSAR\b)/iu

export function requiresGenericMessagePreview(body: string): boolean {
  if (!body || body.trim().length === 0) return true
  if (emailPattern.test(body)) return true
  if (phonePattern.test(body)) return true
  if (urlPattern.test(body)) return true
  if (privateDestinationPattern.test(body)) return true
  if (paymentSensitivePattern.test(body)) return true
  const contactIssues = validatePrivateInquiryMessageBody(body, "production")
  if (
    contactIssues.some((issue) => issue.code === "CONTACT_PAYMENT_REDIRECT")
  ) {
    return true
  }
  if (validateMessageLinks(body).length > 0) return true
  return false
}

export function projectConversationLastMessagePreview(
  body: string | null,
  hasAttachments: boolean
): string {
  if (hasAttachments && (!body || body.trim().length === 0)) {
    return GENERIC_PREVIEW
  }
  if (!body || body.trim().length === 0) {
    return GENERIC_PREVIEW
  }
  if (requiresGenericMessagePreview(body)) {
    return GENERIC_PREVIEW
  }
  const trimmed = body.trim()
  if (unicodeCodePointLength(trimmed) <= MAX_PLAIN_PREVIEW_CODE_POINTS) {
    return trimmed
  }
  return (
    Array.from(trimmed).slice(0, MAX_PLAIN_PREVIEW_CODE_POINTS).join("") + "…"
  )
}

export const GENERIC_INBOX_PREVIEW = GENERIC_PREVIEW
