import "server-only"

import type { Locale } from "@/lib/i18n/locales"
import { listProviderLanguages } from "@/lib/taxonomy/provider-languages"
import { listProviderSkillOptions } from "@/lib/taxonomy/provider-work-focus"

export type ProviderActiveProfilePresentationBootstrap = Readonly<{
  skillOptions: ReturnType<typeof listProviderSkillOptions>
  languageOptions: ReturnType<typeof listProviderLanguages>
}>

/** Governed presentation options for the active provider profile editor. */
export function buildProviderActiveProfilePresentationBootstrap(
  locale: Locale
): ProviderActiveProfilePresentationBootstrap {
  return Object.freeze({
    skillOptions: listProviderSkillOptions(locale),
    languageOptions: listProviderLanguages(locale),
  })
}
