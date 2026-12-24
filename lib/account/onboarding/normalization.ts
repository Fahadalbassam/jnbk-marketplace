import {
  createOnboardingPreferencesV1,
  type OnboardingIntent,
  type OnboardingPreferencesV1,
} from "@/lib/account/onboarding/preferences"
import {
  PROFILE_BIO_MAX_LENGTH,
  PROFILE_DISPLAY_NAME_MAX_LENGTH,
} from "@/lib/db/repositories/profile-document"
import { isLocale, type Locale } from "@/lib/i18n/locales"
import { toProfileDisplayNameInputValue } from "@/lib/profile/display-name"

const COMPLETION_INPUT_KEYS = new Set([
  "expectedUserVersion",
  "expectedProfileVersion",
  "displayName",
  "bio",
  "locale",
  "intents",
])

const FORBIDDEN_DISPLAY_NAME_CHARACTER =
  /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u
const FORBIDDEN_BIO_CONTROL_CHARACTER =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u
const EMAIL_SHAPED_DISPLAY_NAME = /\S+@\S+/u

export type NormalizedOnboardingCompletionInput = Readonly<{
  expectedUserVersion: number
  expectedProfileVersion: number
  displayName: string
  bio: string
  locale: Locale
  intents: readonly OnboardingIntent[]
  preferences: OnboardingPreferencesV1
}>

function isStrictPlainRecord(value: unknown): value is Record<string, unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return false
  }

  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !COMPLETION_INPUT_KEYS.has(key)) {
      return false
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor?.enumerable || !("value" in descriptor)) return false
  }
  return true
}

function isExpectedVersion(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= 1 &&
    (value as number) < Number.MAX_SAFE_INTEGER
  )
}

function codePointLength(value: string): number {
  return Array.from(value).length
}

export function isEmailShapedOnboardingDisplayName(value: string): boolean {
  return EMAIL_SHAPED_DISPLAY_NAME.test(value.trim())
}

export function normalizeOnboardingDisplayName(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    FORBIDDEN_DISPLAY_NAME_CHARACTER.test(value)
  ) {
    return null
  }
  const normalized = value.normalize("NFKC").trim().replace(/\s+/gu, " ")
  if (
    normalized.length === 0 ||
    FORBIDDEN_DISPLAY_NAME_CHARACTER.test(normalized) ||
    codePointLength(normalized) > PROFILE_DISPLAY_NAME_MAX_LENGTH ||
    normalized.toLocaleLowerCase("en-US") === "member" ||
    isEmailShapedOnboardingDisplayName(normalized)
  ) {
    return null
  }
  return normalized
}

export function normalizeOnboardingBio(value: unknown): string | null {
  if (value === undefined) return ""
  if (
    typeof value !== "string" ||
    FORBIDDEN_BIO_CONTROL_CHARACTER.test(value)
  ) {
    return null
  }
  const normalized = value.normalize("NFKC").replace(/\r\n?/gu, "\n").trim()
  return codePointLength(normalized) <= PROFILE_BIO_MAX_LENGTH
    ? normalized
    : null
}

/**
 * Removes bootstrap or email-shaped legacy display values before page data is
 * serialized. The empty string intentionally prompts the owner to enter a name.
 */
export function sanitizeOnboardingDisplayNameForEdit(value: string): string {
  const profileInput = toProfileDisplayNameInputValue(value)
  return normalizeOnboardingDisplayName(profileInput) ?? ""
}

export function normalizeOnboardingCompletionInput(
  value: unknown
): NormalizedOnboardingCompletionInput | null {
  if (!isStrictPlainRecord(value)) return null
  if (
    !isExpectedVersion(value.expectedUserVersion) ||
    !isExpectedVersion(value.expectedProfileVersion) ||
    typeof value.locale !== "string" ||
    !isLocale(value.locale)
  ) {
    return null
  }

  const displayName = normalizeOnboardingDisplayName(value.displayName)
  const bio = normalizeOnboardingBio(value.bio)
  const preferences = createOnboardingPreferencesV1(value.intents)
  if (displayName === null || bio === null || preferences === null) return null

  return Object.freeze({
    expectedUserVersion: value.expectedUserVersion,
    expectedProfileVersion: value.expectedProfileVersion,
    displayName,
    bio,
    locale: value.locale,
    intents: preferences.intents,
    preferences,
  })
}
