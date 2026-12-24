import "server-only"

import type { Locale } from "@/lib/i18n/locales"
import {
  SUPPORTED_PROVIDER_DELIVERY_MODES,
  SUPPORTED_PROVIDER_TYPES,
} from "@/lib/providers/governed-input"
import { listProviderLanguages } from "@/lib/taxonomy/provider-languages"
import { resolveProviderServiceTypeRequirement } from "@/lib/taxonomy/provider-service-types"
import {
  listProviderSkillOptions,
  listProviderWorkFocusLeaves,
} from "@/lib/taxonomy/provider-work-focus"

export type ProviderOnboardingCategoryOption = Readonly<{
  categoryKey: string
  label: string
  serviceType: Readonly<{
    required: boolean
    groupKey: string | null
    groupLabel: string | null
    allowedValues: readonly Readonly<{
      valueKey: string
      label: string
    }>[]
  }>
}>

export type ProviderOnboardingPresentationBootstrap = Readonly<{
  providerTypes: typeof SUPPORTED_PROVIDER_TYPES
  deliveryModes: typeof SUPPORTED_PROVIDER_DELIVERY_MODES
  categoryOptions: readonly ProviderOnboardingCategoryOption[]
  skillOptions: ReturnType<typeof listProviderSkillOptions>
  languageOptions: ReturnType<typeof listProviderLanguages>
}>

/** Server-only presentation options. Never carries release authority. */
export function buildProviderOnboardingPresentationBootstrap(
  locale: Locale
): ProviderOnboardingPresentationBootstrap {
  const leaves = listProviderWorkFocusLeaves(locale)

  return Object.freeze({
    providerTypes: SUPPORTED_PROVIDER_TYPES,
    deliveryModes: SUPPORTED_PROVIDER_DELIVERY_MODES,
    categoryOptions: Object.freeze(
      leaves.map((leaf) => {
        const requirement = resolveProviderServiceTypeRequirement(
          leaf.categoryKey,
          locale
        )
        return Object.freeze({
          categoryKey: leaf.categoryKey,
          label: leaf.label,
          serviceType: Object.freeze({
            required: requirement.required,
            groupKey: requirement.groupKey,
            groupLabel: requirement.groupLabel,
            allowedValues: Object.freeze(
              requirement.allowedValues.map((value) =>
                Object.freeze({
                  valueKey: value.valueKey,
                  label: value.label,
                })
              )
            ),
          }),
        })
      })
    ),
    skillOptions: listProviderSkillOptions(locale),
    languageOptions: listProviderLanguages(locale),
  })
}
