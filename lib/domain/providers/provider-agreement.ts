import "server-only"

import { createHash } from "node:crypto"

import type { Locale } from "@/lib/i18n/locales"

export const PROVIDER_AGREEMENT_KEY = "PROVIDER_AGREEMENT" as const

export const PROVIDER_AGREEMENT_VERSION_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u

export const PROVIDER_AGREEMENT_CONTENT_HASH_PATTERN = /^[a-f0-9]{64}$/u

export const PROVIDER_AGREEMENT_PUBLICATION_STATES = ["PUBLISHED"] as const

export type ProviderAgreementPublicationState =
  (typeof PROVIDER_AGREEMENT_PUBLICATION_STATES)[number]

export type ProviderAgreementContentByLocale = Readonly<
  Partial<Record<Locale, string>>
>

export type ProviderAgreementVersionAuthority = Readonly<{
  agreementKey: typeof PROVIDER_AGREEMENT_KEY
  version: string
  publicationState: ProviderAgreementPublicationState
  effectiveAt: Date
  contentByLocale: ProviderAgreementContentByLocale
  contentHash: string
}>

export const PROVIDER_AGREEMENT_READINESS_STATES = [
  "CURRENT_ACCEPTED",
  "CURRENT_NOT_ACCEPTED",
  "NO_CURRENT_AGREEMENT",
] as const

export type ProviderAgreementReadinessState =
  (typeof PROVIDER_AGREEMENT_READINESS_STATES)[number]

export const PROVIDER_AGREEMENT_CONTENT_STATUS =
  "OWNER_APPROVED_OFFICIAL_SOURCE_BASED" as const

export const PROVIDER_AGREEMENT_LEGAL_REVIEW_STATUS =
  "NOT_EXTERNALLY_LEGAL_REVIEWED" as const

const MAX_AGREEMENT_CONTENT_LENGTH = 1_000_000

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function hashProviderAgreementContent(
  contentByLocale: ProviderAgreementContentByLocale
): string {
  const canonical = Object.fromEntries(
    Object.entries(contentByLocale)
      .filter(([, content]) => content !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
  )

  return createHash("sha256")
    .update(JSON.stringify(canonical), "utf8")
    .digest("hex")
}

export function isProviderAgreementContentByLocale(
  value: unknown
): value is ProviderAgreementContentByLocale {
  if (!isPlainRecord(value)) return false

  const entries = Object.entries(value)
  if (entries.length !== 2) return false
  if (!Object.prototype.hasOwnProperty.call(value, "en")) return false
  if (!Object.prototype.hasOwnProperty.call(value, "ar")) return false

  for (const [locale, content] of entries) {
    if (locale !== "en" && locale !== "ar") return false
    if (
      typeof content !== "string" ||
      content.trim().length === 0 ||
      content.length > MAX_AGREEMENT_CONTENT_LENGTH
    ) {
      return false
    }
  }

  return true
}

export function isProviderAgreementVersionAuthority(
  value: unknown
): value is ProviderAgreementVersionAuthority {
  if (!isPlainRecord(value)) return false
  if (value.agreementKey !== PROVIDER_AGREEMENT_KEY) return false
  if (
    typeof value.version !== "string" ||
    !PROVIDER_AGREEMENT_VERSION_PATTERN.test(value.version)
  ) {
    return false
  }
  if (value.publicationState !== "PUBLISHED") return false
  if (
    !(value.effectiveAt instanceof Date) ||
    !Number.isFinite(value.effectiveAt.getTime())
  ) {
    return false
  }
  if (
    typeof value.contentHash !== "string" ||
    !PROVIDER_AGREEMENT_CONTENT_HASH_PATTERN.test(value.contentHash)
  ) {
    return false
  }
  if (!isProviderAgreementContentByLocale(value.contentByLocale)) {
    return false
  }

  return (
    hashProviderAgreementContent(value.contentByLocale) === value.contentHash
  )
}
