import "server-only"

import type {
  CredentialEntry,
  DeliveryMode,
  EducationEntry,
  ProviderType,
  WorkExperienceEntry,
} from "@/lib/domain/providers/types"
import type {
  ProviderProfileOwnerProjection,
} from "@/lib/db/repositories/provider-profile-document"
import { resolvePersistedProviderServiceTypeScopes } from "@/lib/db/repositories/provider-profile-document"
import type { Locale } from "@/lib/i18n/locales"
import {
  type ProviderOnboardingBackground,
  type ProviderOnboardingLabeledCategory,
  type ProviderOnboardingLabeledLanguage,
  type ProviderOnboardingLabeledSkill,
  type ProviderOnboardingPortfolioItem,
  type ProviderOnboardingServiceTypeRequirement,
} from "@/lib/providers/onboarding/private-projection"
import { resolveProviderLanguage } from "@/lib/taxonomy/provider-languages"
import { resolveProviderServiceTypeRequirement } from "@/lib/taxonomy/provider-service-types"
import {
  resolveProviderSkillOption,
  resolveProviderWorkFocusLeaf,
} from "@/lib/taxonomy/provider-work-focus"

export const PROVIDER_WORK_FOCUS_ACTIVE_EDIT_CLASSIFICATION = Object.freeze({
  classification: "NEEDS_SERVICE_RECONCILIATION" as const,
  deferredTo: "P2D2C" as const,
})

export type ProviderActiveProfileEditorV1 = Readonly<{
  profileVersion: number
  state: "active"
  publicVisibility: boolean
  providerType: ProviderType | null
  deliveryMode: DeliveryMode | null
  workFocus: readonly ProviderOnboardingLabeledCategory[]
  serviceTypeRequirements: readonly ProviderOnboardingServiceTypeRequirement[]
  regionCode: string | null
  city: string | null
  serviceAreaSummary: string | null
  publicTitle: string | null
  publicSummary: string | null
  skills: readonly ProviderOnboardingLabeledSkill[]
  languages: readonly ProviderOnboardingLabeledLanguage[]
  availabilitySummary: string | null
  background: ProviderOnboardingBackground
  workFocusActiveEditClassification: typeof PROVIDER_WORK_FOCUS_ACTIVE_EDIT_CLASSIFICATION
}>

export type ProviderActiveProfileProjectionResult =
  | Readonly<{ ok: true; value: ProviderActiveProfileEditorV1 }>
  | Readonly<{ ok: false; code: "PROFILE_NOT_FOUND" | "PROFILE_STATE_INVALID" | "DATA_INTEGRITY_FAILURE" }>

function trimmedOrNull(value: string | null): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function requireLabel(label: string): string {
  if (typeof label !== "string" || label.trim().length < 1) {
    throw new TypeError("Governed label is missing from the published authority")
  }
  return label
}

function projectBackground(
  profile: ProviderProfileOwnerProjection
): ProviderOnboardingBackground {
  return Object.freeze({
    optional: true as const,
    workExperience: Object.freeze([...profile.workExperience]) as readonly WorkExperienceEntry[],
    education: Object.freeze([...profile.education]) as readonly EducationEntry[],
    credentials: Object.freeze([...profile.credentials]) as readonly CredentialEntry[],
    portfolio: Object.freeze(
      profile.portfolio.map((item) =>
        Object.freeze({
          title: item.title,
          description: item.description ?? null,
          showcasePublicly: item.showcasePublicly,
        })
      )
    ) as readonly ProviderOnboardingPortfolioItem[],
  })
}

/**
 * Owner-safe editable projection for post-onboarding profile workspace.
 * Omits owner id, internal profile id, grants, restrictions, and audit ids.
 */
export function projectProviderActiveProfileEditorV1(
  profile: ProviderProfileOwnerProjection,
  locale: Locale
): ProviderActiveProfileProjectionResult {
  if (profile.state !== "active") {
    return Object.freeze({ ok: false, code: "PROFILE_STATE_INVALID" })
  }

  try {
    const categoryCodes = profile.categoryCodes
    const serviceTypeScopes = resolvePersistedProviderServiceTypeScopes(profile)
    const workFocus = Object.freeze(
      categoryCodes.map((categoryKey) => {
        const leaf = resolveProviderWorkFocusLeaf(categoryKey, locale)
        return Object.freeze({
          categoryKey: leaf.categoryKey,
          label: requireLabel(leaf.label),
        })
      })
    )
    const selectedValueKeysByCategory = new Map(
      serviceTypeScopes.map((scope) => [scope.categoryKey, scope.valueKeys])
    )
    const serviceTypeRequirements = Object.freeze(
      categoryCodes.map((categoryKey) => {
        const requirement = resolveProviderServiceTypeRequirement(categoryKey, locale)
        return Object.freeze({
          categoryKey: requirement.categoryKey,
          required: requirement.required,
          groupKey: requirement.groupKey,
          groupLabel: requirement.groupLabel,
          allowedValues: Object.freeze(
            requirement.allowedValues.map((value) =>
              Object.freeze({
                valueKey: value.valueKey,
                label: requireLabel(value.label),
              })
            )
          ),
          selectedValueKeys: Object.freeze([
            ...(selectedValueKeysByCategory.get(requirement.categoryKey) ?? []),
          ]),
        })
      })
    )
    const skills = Object.freeze(
      profile.skills.map((skill) => {
        const option = resolveProviderSkillOption(skill.skillId, locale)
        return Object.freeze({
          skillId: option.skillId,
          label: requireLabel(option.label),
        })
      })
    )
    const languages = Object.freeze(
      profile.languages.map((language) => {
        const option = resolveProviderLanguage(language.code, locale)
        return Object.freeze({
          code: option.code,
          label: requireLabel(option.label),
        })
      })
    )

    return Object.freeze({
      ok: true,
      value: Object.freeze({
        profileVersion: profile.version,
        state: "active" as const,
        publicVisibility: profile.publicVisibility,
        providerType: profile.providerType,
        deliveryMode: profile.deliveryMode,
        workFocus,
        serviceTypeRequirements,
        regionCode: profile.regionCode,
        city: profile.city,
        serviceAreaSummary: trimmedOrNull(profile.serviceAreaSummary),
        publicTitle: trimmedOrNull(profile.publicTitle),
        publicSummary: trimmedOrNull(profile.publicSummary),
        skills,
        languages,
        availabilitySummary: trimmedOrNull(profile.availabilitySummary),
        background: projectBackground(profile),
        workFocusActiveEditClassification: PROVIDER_WORK_FOCUS_ACTIVE_EDIT_CLASSIFICATION,
      }),
    })
  } catch {
    return Object.freeze({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
  }
}
