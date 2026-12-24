export const ONBOARDING_INTENTS = Object.freeze([
  "buy_products",
  "hire_services",
  "sell_products",
  "provide_services",
] as const)

export type OnboardingIntent = (typeof ONBOARDING_INTENTS)[number]

export const ONBOARDING_PREFERENCES_VERSION = 1 as const

export type OnboardingPreferencesV1 = Readonly<{
  version: typeof ONBOARDING_PREFERENCES_VERSION
  intents: readonly OnboardingIntent[]
}>

const ONBOARDING_INTENT_SET: ReadonlySet<string> = new Set(ONBOARDING_INTENTS)

/**
 * Treats the onboarding choices as a finite set and returns them in one stable
 * order. Duplicate, empty, unknown, or non-string choices are rejected.
 */
export function normalizeOnboardingIntents(
  value: unknown
): readonly OnboardingIntent[] | null {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > ONBOARDING_INTENTS.length
  ) {
    return null
  }

  const selected = new Set<OnboardingIntent>()
  for (const candidate of value) {
    if (
      typeof candidate !== "string" ||
      !ONBOARDING_INTENT_SET.has(candidate) ||
      selected.has(candidate as OnboardingIntent)
    ) {
      return null
    }
    selected.add(candidate as OnboardingIntent)
  }

  return Object.freeze(
    ONBOARDING_INTENTS.filter((intent) => selected.has(intent))
  )
}

export function createOnboardingPreferencesV1(
  intents: unknown
): OnboardingPreferencesV1 | null {
  const normalizedIntents = normalizeOnboardingIntents(intents)
  if (!normalizedIntents) return null

  return Object.freeze({
    version: ONBOARDING_PREFERENCES_VERSION,
    intents: normalizedIntents,
  })
}

export function isOnboardingPreferencesV1(
  value: unknown
): value is OnboardingPreferencesV1 {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }
  const preferences = value as Record<string, unknown>
  if (
    Reflect.ownKeys(preferences).some(
      (key) => key !== "version" && key !== "intents"
    ) ||
    preferences.version !== ONBOARDING_PREFERENCES_VERSION
  ) {
    return false
  }
  const normalized = normalizeOnboardingIntents(preferences.intents)
  return (
    normalized !== null &&
    Array.isArray(preferences.intents) &&
    onboardingIntentsEqual(
      preferences.intents as readonly OnboardingIntent[],
      normalized
    )
  )
}

export function onboardingIntentsEqual(
  left: readonly OnboardingIntent[],
  right: readonly OnboardingIntent[]
): boolean {
  if (left.length !== right.length) return false
  return left.every((intent, index) => intent === right[index])
}
