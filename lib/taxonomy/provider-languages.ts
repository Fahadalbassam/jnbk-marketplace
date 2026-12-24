import "server-only"

import publishedProviderLanguagesJson from "@/data/taxonomy/services/releases/service-provider-languages-published-2026-08-18.json"
import { locales, type Locale } from "@/lib/i18n/locales"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"

export type ProviderLanguageEntry = Readonly<{
  code: string
  naturalLanguageId: string
  labels: Readonly<Record<Locale, string>>
}>

export type ProviderLanguageOption = Readonly<{
  code: string
  label: string
}>

type ProviderLanguageRow = Readonly<{
  iso639_1: string
  naturalLanguageId: string
  labels: Readonly<Record<Locale, string>>
}>

type ProviderLanguageArtifact = Readonly<{
  schema: string
  release: Readonly<{ id: string; domain: string; status: string }>
  languages: readonly ProviderLanguageRow[]
}>

const ISO_639_1_PATTERN = /^[a-z]{2}$/
const EXPECTED_LANGUAGE_COUNT = 15

function assertPublishedProviderLanguageArtifact(
  value: unknown
): ProviderLanguageArtifact {
  const artifact = value as Partial<ProviderLanguageArtifact>

  if (artifact.schema !== "service-provider-languages-published/v1") {
    throw new Error("Provider language artifact schema is unsupported")
  }
  if (artifact.release?.status !== "published") {
    throw new Error("Provider language authority must be a published release")
  }
  if (artifact.release?.domain !== "services") {
    throw new Error("Provider language authority must belong to the services domain")
  }
  if (!Array.isArray(artifact.languages)) {
    throw new Error("Provider language artifact must declare languages")
  }
  if (artifact.languages.length !== EXPECTED_LANGUAGE_COUNT) {
    throw new Error(
      `Provider language authority must declare ${EXPECTED_LANGUAGE_COUNT} languages`
    )
  }

  const seen = new Set<string>()
  for (const row of artifact.languages) {
    if (typeof row.iso639_1 !== "string" || !ISO_639_1_PATTERN.test(row.iso639_1)) {
      throw new Error("Provider language code must be a lowercase ISO-639-1 code")
    }
    if (seen.has(row.iso639_1)) {
      throw new Error(`Duplicate provider language code: ${row.iso639_1}`)
    }
    seen.add(row.iso639_1)

    if (typeof row.naturalLanguageId !== "string" || !row.naturalLanguageId) {
      throw new Error(
        `Provider language ${row.iso639_1} is missing a natural language id`
      )
    }
    for (const locale of locales) {
      const label = row.labels?.[locale]
      if (typeof label !== "string" || label.trim().length < 1) {
        throw new Error(
          `Provider language ${row.iso639_1} is missing a ${locale} label`
        )
      }
    }
  }

  return artifact as ProviderLanguageArtifact
}

const publishedArtifact = deepFreeze(
  assertPublishedProviderLanguageArtifact(publishedProviderLanguagesJson)
)

const languageIndex: ReadonlyMap<string, ProviderLanguageEntry> = new Map(
  publishedArtifact.languages.map(
    (row) =>
      [
        row.iso639_1,
        Object.freeze({
          code: row.iso639_1,
          naturalLanguageId: row.naturalLanguageId,
          labels: row.labels,
        }),
      ] as const
  )
)

export const PROVIDER_LANGUAGE_RELEASE_ID = publishedArtifact.release.id

export function isValidProviderLanguageCode(value: unknown): value is string {
  return typeof value === "string" && languageIndex.has(value)
}

export function resolveProviderLanguage(
  code: unknown,
  locale: Locale
): ProviderLanguageOption {
  if (typeof code !== "string") {
    throw new TypeError("Unknown provider language code")
  }
  const entry = languageIndex.get(code)
  if (!entry) {
    throw new TypeError(`Unknown provider language code: ${code}`)
  }
  return Object.freeze({ code: entry.code, label: entry.labels[locale] })
}

export function listProviderLanguages(
  locale: Locale
): readonly ProviderLanguageOption[] {
  return Object.freeze(
    [...languageIndex.values()].map((entry) =>
      Object.freeze({ code: entry.code, label: entry.labels[locale] })
    )
  )
}
