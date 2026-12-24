import type {
  ProviderOnboardingNextAction,
  ProviderOnboardingV1,
} from "@/lib/providers/onboarding/private-projection"

export type ProviderPresentationSection =
  | "intro"
  | "work-focus"
  | "professional-profile"
  | "background"
  | "availability"
  | "review"
  | "agreements"

export const PROVIDER_WIZARD_SECTIONS = Object.freeze([
  "work-focus",
  "professional-profile",
  "background",
  "availability",
  "review",
] as const satisfies readonly ProviderPresentationSection[])

export function deriveInitialSection(
  projection: ProviderOnboardingV1
): ProviderPresentationSection {
  if (projection.status === "NOT_STARTED") return "intro"
  if (projection.status === "COMPLETED") return "review"

  switch (projection.nextAction) {
    case "START_ONBOARDING":
      return "intro"
    case "COMPLETE_WORK_FOCUS":
      return "work-focus"
    case "COMPLETE_PROFESSIONAL_PROFILE":
      return "professional-profile"
    case "COMPLETE_AVAILABILITY":
      return "availability"
    case "ACCEPT_AGREEMENTS":
      return "agreements"
    default:
      return "review"
  }
}

export function sectionStepNumber(
  section: ProviderPresentationSection
): number | null {
  const index = PROVIDER_WIZARD_SECTIONS.indexOf(
    section as (typeof PROVIDER_WIZARD_SECTIONS)[number]
  )
  return index >= 0 ? index + 1 : null
}

export function sectionTitleKey(
  section: ProviderPresentationSection
): ProviderOnboardingNextAction | "intro" {
  if (section === "intro") return "intro"
  if (section === "work-focus") return "COMPLETE_WORK_FOCUS"
  if (section === "professional-profile") return "COMPLETE_PROFESSIONAL_PROFILE"
  if (section === "background") return "COMPLETE_PROFESSIONAL_PROFILE"
  if (section === "availability") return "COMPLETE_AVAILABILITY"
  if (section === "agreements") return "ACCEPT_AGREEMENTS"
  return "NONE"
}

export function nextWizardSection(
  section: ProviderPresentationSection
): ProviderPresentationSection | null {
  const index = PROVIDER_WIZARD_SECTIONS.indexOf(
    section as (typeof PROVIDER_WIZARD_SECTIONS)[number]
  )
  if (index < 0 || index >= PROVIDER_WIZARD_SECTIONS.length - 1) return null
  return PROVIDER_WIZARD_SECTIONS[index + 1] ?? null
}

export function previousWizardSection(
  section: ProviderPresentationSection
): ProviderPresentationSection | null {
  const index = PROVIDER_WIZARD_SECTIONS.indexOf(
    section as (typeof PROVIDER_WIZARD_SECTIONS)[number]
  )
  if (index <= 0) return null
  return PROVIDER_WIZARD_SECTIONS[index - 1] ?? null
}
