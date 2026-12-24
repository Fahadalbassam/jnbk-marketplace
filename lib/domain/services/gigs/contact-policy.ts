import {
  cloneAndDeepFreeze,
  isPlainRecord,
} from "@/lib/domain/services/gigs/immutability"
import {
  issue,
  type ServiceGigValidationIssue,
} from "@/lib/domain/services/gigs/issues"
import {
  normalizeCanonicalIdentifier,
  normalizePlainText,
  unicodeCodePointLength,
} from "@/lib/domain/services/gigs/normalization"

export type ContactContentPolicy = Readonly<{
  version: string
  approval: "test-only" | "approved"
  maximumScannedCodePoints: number
  blockPhone: boolean
  blockEmail: boolean
  blockUrls: boolean
  blockSocialHandles: boolean
  blockMessagingHandles: boolean
  blockPaymentRedirects: boolean
}>

export type ContactTextField = Readonly<{
  path: string
  value: string
}>

const CONTACT_CONTENT_POLICY_KEYS = Object.freeze([
  "version",
  "approval",
  "maximumScannedCodePoints",
  "blockPhone",
  "blockEmail",
  "blockUrls",
  "blockSocialHandles",
  "blockMessagingHandles",
  "blockPaymentRedirects",
] as const)

export function createContactContentPolicy(
  input: ContactContentPolicy
): ContactContentPolicy {
  if (!isPlainRecord(input)) {
    throw new TypeError("Missing contact policy")
  }
  const policy = cloneAndDeepFreeze(input)
  const keys = Reflect.ownKeys(policy)
  if (
    keys.length !== CONTACT_CONTENT_POLICY_KEYS.length ||
    keys.some(
      (key) =>
        typeof key !== "string" ||
        !CONTACT_CONTENT_POLICY_KEYS.includes(
          key as (typeof CONTACT_CONTENT_POLICY_KEYS)[number]
        )
    ) ||
    normalizeCanonicalIdentifier(policy.version) !== policy.version ||
    (policy.approval !== "test-only" && policy.approval !== "approved") ||
    !Number.isSafeInteger(policy.maximumScannedCodePoints) ||
    policy.maximumScannedCodePoints < 1 ||
    policy.maximumScannedCodePoints > 100_000 ||
    [
      policy.blockPhone,
      policy.blockEmail,
      policy.blockUrls,
      policy.blockSocialHandles,
      policy.blockMessagingHandles,
      policy.blockPaymentRedirects,
    ].some((value) => typeof value !== "boolean")
  ) {
    throw new TypeError("Invalid contact policy")
  }
  return policy
}

/**
 * OD-016 public-contact A1 direction is owner-approved for engineering, but no
 * production policy version is registered here. The empty registry is
 * deliberate: callers may inject test-only policies, but no production policy is
 * inferred from test fixtures.
 */
export const SERVICE_CONTACT_CONTENT_POLICIES: readonly ContactContentPolicy[] =
  Object.freeze([])

export function findServiceContactContentPolicy(
  version: string
): ContactContentPolicy | null {
  return (
    SERVICE_CONTACT_CONTENT_POLICIES.find(
      (policy) => policy.version === version
    ) ?? null
  )
}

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
  return Array.from(normalizePlainText(value, "multiline").toLowerCase())
    .map((character) => asciiDigitByUnicodeDigit[character] ?? character)
    .join("")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/gu, "")
    .replace(
      /\s*(?:\[\s*(at|dot)\s*\]|\(\s*(at|dot)\s*\)|\{\s*(at|dot)\s*\})\s*/giu,
      (_match, ...tokens: readonly (string | undefined)[]) =>
        tokens.find((token) => token !== undefined)?.toLowerCase() === "at"
          ? "@"
          : "."
    )
    .replace(/\s*(?:\[|\()\s*\.\s*(?:\]|\))\s*/gu, ".")
}

const emailPattern =
  /[a-z0-9._%+-]{1,64}\s*@\s*[a-z0-9.-]{1,253}\s*\.\s*[a-z]{2,63}\b/iu
const urlCandidatePattern =
  /(?:https?:\/\/|www\.|\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\s*\.\s*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+\b)/giu
const descriptiveTechNamePattern =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:js|ts|tsx|jsx|mjs|cjs)$/iu
const socialPattern =
  /(?:^|\s)@[\p{L}\p{N}_][\p{L}\p{N}_.-]{0,31}(?=$|[^\p{L}\p{N}_.-])/iu

const arabicMessagingPlatformPattern = String.raw`(?:تيل(?:ي)?(?:جرام)?|واتس(?:اب|آپ)?|انست(?:جرام|قرام)?|ديس(?:كورد)?|فيس(?:بوك)?|سناب(?:چات|شات)?|لينك(?:د|ك)(?:ان|إن)?)`
const messagingPlatformPattern = String.raw`(?:whats?app|telegram|signal|wechat|snapchat|instagram|facebook|messenger|discord|linkedin|${arabicMessagingPlatformPattern})`
const messagingPlatformEnd = String.raw`(?=$|[^\p{L}\p{N}_])`

const messagingPattern = new RegExp(
  [
    String.raw`\b(?:wa\.me|t\.me)\b`,
    String.raw`\b(?:message|contact|reach|dm|chat|text|write|add|find|hit)\s+me\s+(?:on|via|through|at)\s+${messagingPlatformPattern}${messagingPlatformEnd}`,
    String.raw`(?:^|[\s([{])${messagingPlatformPattern}\s*(?:@|:)\s*\S`,
    String.raw`\b(?:join|add)\s+(?:me|us)\s+(?:on|at|via)\s+${messagingPlatformPattern}${messagingPlatformEnd}`,
    String.raw`(?:راسل(?:ني|وني)|تواصل\s+مع(?:ي|نا))\s+(?:على|عبر|في)\s+${messagingPlatformPattern}${messagingPlatformEnd}`,
    String.raw`(?:^|[\s([{])${arabicMessagingPlatformPattern}\s+(?:على|عبر|في)\s*[@:]\s*\S`,
  ].join("|"),
  "iu"
)

const paymentPlatformPattern = String.raw`(?:paypal|venmo|cash\s*app|pay\s*pal|باي(?:pal|بال)?)`

const paymentPattern = new RegExp(
  [
    String.raw`\b(?:pay|send\s+payment|transfer\s+(?:money|funds)|wire)\s+(?:me\s+)?(?:through|via|on|to|using|with|by|outside|direct(?:ly)?)\b`,
    String.raw`\b(?:pay\s+(?:me|outside|direct(?:ly)?))\b`,
    String.raw`\bbank\s*transfer\b`,
    String.raw`\bwire\s*transfer\b`,
    String.raw`\biban\b`,
    String.raw`\b(?:${paymentPlatformPattern})\s*(?:@|:)\s*\S`,
    String.raw`\b(?:pay|send)\s+(?:me\s+)?(?:through|via|using|with|by|in)\s+(?:${paymentPlatformPattern}|crypto(?:currency)?|bitcoin)\b`,
    String.raw`\b(?:send|transfer)\s+(?:crypto(?:currency)?|bitcoin)\s+(?:to|outside|direct(?:ly)?)\b`,
    String.raw`\b(?:crypto(?:currency)?|bitcoin)\s+(?:wallet|address)\s*(?:@|:)\s*\S`,
    String.raw`(?:ادفع(?:وا?\s+)?(?:لي| لي)|ح(?:وال|و)ة\s+بنكية|تحويل\s+بنكي|(?:ال)?دفع\s+(?:عبر|من\s+خلال|خارج))`,
  ].join("|"),
  "iu"
)

function containsPhone(value: string): boolean {
  const candidates = value.match(/(?:\+?\d[\d ().-]{5,}\d)/gu) ?? []
  return candidates.some(
    (candidate) => candidate.replace(/\D/gu, "").length >= 7
  )
}

function containsUrl(value: string): boolean {
  const candidates = value.match(urlCandidatePattern) ?? []
  return candidates.some((candidate) => {
    const compact = candidate.replace(/\s/gu, "")
    return !descriptiveTechNamePattern.test(compact)
  })
}

export function validateContactContent(
  fields: readonly ContactTextField[],
  policy: ContactContentPolicy | null,
  environment: "production" | "development" | "test",
  expectedPolicyVersion?: string | null
): readonly ServiceGigValidationIssue[] {
  let dataOnlyFields: readonly ContactTextField[]
  try {
    dataOnlyFields = cloneAndDeepFreeze(fields)
  } catch {
    return Object.freeze([issue("CONTACT_POLICY_UNAVAILABLE", "$content")])
  }

  let resolvedPolicy: ContactContentPolicy | null = null
  try {
    resolvedPolicy = createContactContentPolicy(policy as ContactContentPolicy)
  } catch {
    resolvedPolicy = null
  }

  if (
    resolvedPolicy === null ||
    (environment === "production" && resolvedPolicy.approval !== "approved") ||
    expectedPolicyVersion === null ||
    (expectedPolicyVersion !== undefined &&
      resolvedPolicy.version !== expectedPolicyVersion) ||
    dataOnlyFields.length > 500
  ) {
    return Object.freeze([issue("CONTACT_POLICY_UNAVAILABLE", "$content")])
  }

  const issues: ServiceGigValidationIssue[] = []
  let scannedCodePoints = 0
  for (const field of dataOnlyFields) {
    const fieldCodePoints =
      typeof field.value === "string"
        ? unicodeCodePointLength(field.value)
        : Number.POSITIVE_INFINITY
    if (
      typeof field.path !== "string" ||
      field.path.length > 300 ||
      typeof field.value !== "string" ||
      fieldCodePoints > resolvedPolicy.maximumScannedCodePoints ||
      scannedCodePoints + fieldCodePoints >
        resolvedPolicy.maximumScannedCodePoints
    ) {
      issues.push(issue("CONTACT_POLICY_UNAVAILABLE", "$content"))
      continue
    }
    scannedCodePoints += fieldCodePoints
    let normalized: string
    try {
      normalized = detectionText(field.value)
    } catch {
      issues.push(issue("TEXT_INVALID", field.path))
      continue
    }
    const add = (code: ServiceGigValidationIssue["code"]): void => {
      if (
        !issues.some(
          (candidate) =>
            candidate.path === field.path && candidate.code === code
        )
      ) {
        issues.push(
          issue(code, field.path, { policyVersion: resolvedPolicy.version })
        )
      }
    }
    if (resolvedPolicy.blockPhone && containsPhone(normalized)) {
      add("CONTACT_PHONE")
    }
    if (resolvedPolicy.blockEmail && emailPattern.test(normalized)) {
      add("CONTACT_EMAIL")
    }
    if (resolvedPolicy.blockUrls && containsUrl(normalized)) {
      add("CONTACT_URL")
    }
    if (resolvedPolicy.blockSocialHandles && socialPattern.test(normalized)) {
      add("CONTACT_SOCIAL_HANDLE")
    }
    if (
      resolvedPolicy.blockMessagingHandles &&
      messagingPattern.test(normalized)
    ) {
      add("CONTACT_MESSAGING_HANDLE")
    }
    if (
      resolvedPolicy.blockPaymentRedirects &&
      paymentPattern.test(normalized)
    ) {
      add("CONTACT_PAYMENT_REDIRECT")
    }
  }
  return cloneAndDeepFreeze(issues)
}
