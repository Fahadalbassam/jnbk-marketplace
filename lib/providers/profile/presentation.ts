import type { Dictionary } from "@/lib/i18n/dictionary"
import { PROVIDER_ONBOARDING_COPY_KEYS } from "@/lib/providers/onboarding/presentation"

export const PROVIDER_ACTIVE_PROFILE_EDITOR_COPY_KEYS = [
  ...PROVIDER_ONBOARDING_COPY_KEYS,
  "accountProfileSave",
  "accountProfileSaving",
  "accountProfileSaved",
  "accountProfileSaveError",
  "profileCenterProviderTitle",
  "profileCenterProviderEnabledDescription",
  "profileCenterProfileVisibility",
  "profileCenterProviderEditorUnavailableTitle",
  "profileCenterProviderEditorUnavailableDescription",
  "profileCenterProviderWorkFocusDeferred",
  "profileCenterProviderVisibilityPrivate",
  "profileCenterProviderVisibilityPublic",
  "profileCenterProviderPortfolioVisibilityNote",
] as const satisfies readonly (keyof Dictionary)[]

export type ProviderActiveProfileEditorCopy = Readonly<
  Pick<Dictionary, (typeof PROVIDER_ACTIVE_PROFILE_EDITOR_COPY_KEYS)[number]>
>

export function createProviderActiveProfileEditorCopy(
  dictionary: Dictionary
): ProviderActiveProfileEditorCopy {
  return Object.freeze(
    Object.fromEntries(
      PROVIDER_ACTIVE_PROFILE_EDITOR_COPY_KEYS.map((key) => [key, dictionary[key]])
    )
  ) as ProviderActiveProfileEditorCopy
}
