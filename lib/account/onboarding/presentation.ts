import type { Dictionary } from "@/lib/i18n/dictionary"

export const ONBOARDING_REGISTRATION_COPY_KEYS = [
  "localeArabicLabel",
  "localeEnglishLabel",
  "onboardingBack",
  "onboardingBioDescription",
  "onboardingBioLabel",
  "onboardingConflict",
  "onboardingContinue",
  "onboardingDisplayNameInvalid",
  "onboardingDisplayNameLabel",
  "onboardingDisplayNameRequired",
  "onboardingError",
  "onboardingErrorTitle",
  "onboardingFinish",
  "onboardingFinishing",
  "onboardingIntentBuyProducts",
  "onboardingIntentHireServices",
  "onboardingIntentProvideServices",
  "onboardingIntentSellProducts",
  "onboardingLocaleLabel",
  "onboardingPreferencesLegend",
  "onboardingPreferencesRequired",
  "onboardingPreferencesStepDescription",
  "onboardingPreferencesStepTitle",
  "onboardingProfileStepDescription",
  "onboardingProfileStepTitle",
  "onboardingProgressLabel",
  "onboardingReviewNoBio",
  "onboardingReviewPreferencesLabel",
  "onboardingReviewStepDescription",
  "onboardingReviewStepTitle",
  "onboardingStepCount",
] as const satisfies readonly (keyof Dictionary)[]

export type OnboardingRegistrationCopy = Readonly<
  Pick<Dictionary, (typeof ONBOARDING_REGISTRATION_COPY_KEYS)[number]>
>

/** Explicitly minimize the translation payload crossing the client boundary. */
export function createOnboardingRegistrationCopy(
  dictionary: Dictionary
): OnboardingRegistrationCopy {
  return Object.freeze(
    Object.fromEntries(
      ONBOARDING_REGISTRATION_COPY_KEYS.map((key) => [key, dictionary[key]])
    )
  ) as OnboardingRegistrationCopy
}
