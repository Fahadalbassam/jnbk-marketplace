import { normalizePlainText } from "@/lib/domain/services/gigs/normalization"
import {
  issue,
  type ServiceGigValidationIssue,
} from "@/lib/domain/services/gigs/issues"
import { PRIVATE_INQUIRY_CONTACT_POLICY_VERSION } from "@/lib/domain/conversations/types"

const asciiDigitByUnicodeDigit: Readonly<Record<string, string>> =
  Object.freeze({
    "٠": "0",
    "١": "1",
    "٢": "2",
    "٣": "3",
    "٤": "4",
    "٥": "5",
    "٦": "6",
    "٧": "7",
    "٨": "8",
    "٩": "9",
    "۰": "0",
    "۱": "1",
    "۲": "2",
    "۳": "3",
    "۴": "4",
    "۵": "5",
    "۶": "6",
    "۷": "7",
    "۸": "8",
    "۹": "9",
  })

function detectionText(value: string): string {
  const normalized = Array.from(
    normalizePlainText(value, "multiline").normalize("NFKC").toLowerCase()
  )
    .map((character) => asciiDigitByUnicodeDigit[character] ?? character)
    .join("")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/gu, "")
    .replace(/[\u064B-\u065F\u0670]/gu, "")
    .replace(/[أإآٱ]/gu, "ا")
  const separator = String.raw`[\s._*~\-·•]*`
  const replacements: ReadonlyArray<readonly [RegExp, string]> = [
    [new RegExp(String.raw`\bp${separator}[a@4]${separator}y\b`, "giu"), "pay"],
    [
      new RegExp(
        String.raw`\bs${separator}e${separator}n${separator}d\b`,
        "giu"
      ),
      "send",
    ],
    [
      new RegExp(
        String.raw`\bt${separator}r${separator}a${separator}n${separator}s${separator}f${separator}e${separator}r\b`,
        "giu"
      ),
      "transfer",
    ],
    [
      new RegExp(
        String.raw`\bm${separator}[o0]${separator}n${separator}e${separator}y\b`,
        "giu"
      ),
      "money",
    ],
    [
      new RegExp(
        String.raw`\bp${separator}[a@4]${separator}y${separator}p${separator}[a@4]${separator}l\b`,
        "giu"
      ),
      "paypal",
    ],
    [
      new RegExp(
        String.raw`\bi${separator}b${separator}[a@4]${separator}n\b`,
        "giu"
      ),
      "iban",
    ],
    [
      new RegExp(
        String.raw`\bu${separator}s${separator}d${separator}t\b`,
        "giu"
      ),
      "usdt",
    ],
  ]
  return replacements.reduce(
    (text, [pattern, replacement]) => text.replace(pattern, replacement),
    normalized
  )
}

/** B1 private inquiry: block payment routing instructions, not descriptive tool/budget mentions. */
const privateInquiryPaymentDiversionPattern = new RegExp(
  [
    String.raw`\b(?:please\s+)?(?:pay|send|transfer|wire)\s+(?:me|us)(?:\s+(?:through|via|on|to|using|with|by|outside|direct(?:ly)?))?\b`,
    String.raw`\b(?:pay|send|transfer)\s+(?:me\s+)?(?:through|via|on|to|using|with|by|outside|direct(?:ly)?)\s+(?:jnbk|paypal|venmo|bank(?:\s+account)?|crypto|bitcoin|usdt|wallet|iban)\b`,
    String.raw`\b(?:pay|send)\s+(?:outside|direct(?:ly)?)\b`,
    String.raw`\b(?:send|transfer)\s+(?:the\s+)?(?:money|payment|funds)\s+to\s+(?:my|this)\b`,
    String.raw`\btransfer\s+to\s+this\s+iban\b`,
    String.raw`\b(?:my|here\s+is\s+(?:my|the))\s+(?:payment\s+link|paypal\s+link)\b`,
    String.raw`\b(?:crypto|bitcoin|usdt)\s+(?:wallet|address)\b`,
    String.raw`\b(?:pay|send)\s+usdt\s+to\b`,
    String.raw`(?:(?:ادفع|ادفعوا)\s+لي|(?:حول|حولوا)\s+لي|(?:ارسل|ارسلوا)\s+(?:لي\s+)?(?:المال|المبلغ)|(?:حول|تحويل)\s+(?:المال\s+)?(?:الى|إلى)\s+(?:حسابي|حسابي\s+البنكي|هذا\s+(?:ال)?ايبان)|حوالة\s+بنكية\s+(?:الى|إلى)|تحويل\s+بنكي\s+(?:الى|إلى)|(?:ادفع|ارسل|حول)\s+usdt\s+(?:الى|إلى)|(?:ال)?دفع\s+(?:عبر|من\s+خلال|خارج)\s+(?:jnbk|باي\s*بال|paypal)|(?:هذا|اليك)\s+رابط\s+الدفع)`,
  ].join("|"),
  "iu"
)

export function validatePrivateInquiryPaymentDiversion(
  body: string
): readonly ServiceGigValidationIssue[] {
  let normalized: string
  try {
    normalized = detectionText(body)
  } catch {
    return Object.freeze([issue("CONTACT_POLICY_UNAVAILABLE", "body")])
  }
  if (privateInquiryPaymentDiversionPattern.test(normalized)) {
    return Object.freeze([
      issue("CONTACT_PAYMENT_REDIRECT", "body", {
        policyVersion: PRIVATE_INQUIRY_CONTACT_POLICY_VERSION,
      }),
    ])
  }
  return Object.freeze([])
}
