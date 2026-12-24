import "server-only"

import type { ProviderProfileContentPatch } from "@/lib/db/repositories/provider-profile-document"
import { STANDARD_PROVIDER_LIMITS } from "@/lib/domain/providers/provider-limits"
import type { DeliveryMode, ProviderType } from "@/lib/domain/providers/types"
import { isValidProviderLanguageCode } from "@/lib/taxonomy/provider-languages"
import {
  isEnabledProviderWorkFocusLeaf,
  isProviderSkillApplicableToWorkFocus,
  isPublishedProviderSkillId,
} from "@/lib/taxonomy/provider-work-focus"

export const GOVERNED_PROVIDER_INPUT_REJECTIONS = Object.freeze([
  "WORK_FOCUS_REQUIRED",
  "WORK_FOCUS_TOO_MANY",
  "WORK_FOCUS_DUPLICATE",
  "WORK_FOCUS_NOT_ENABLED",
  "DELIVERY_MODE_NOT_SUPPORTED",
  "PROVIDER_TYPE_INVALID",
  "SKILL_REQUIRED",
  "SKILL_TOO_MANY",
  "SKILL_DUPLICATE",
  "SKILL_UNKNOWN",
  "SKILL_NOT_APPLICABLE",
  "LANGUAGE_REQUIRED",
  "LANGUAGE_TOO_MANY",
  "LANGUAGE_DUPLICATE",
  "LANGUAGE_UNKNOWN",
] as const)

export type GovernedProviderInputRejection =
  (typeof GOVERNED_PROVIDER_INPUT_REJECTIONS)[number]

export type GovernedProviderInputResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; rejection: GovernedProviderInputRejection }>

/** Provider v1 is remote-first; on-site and hybrid delivery stay closed. */
export const SUPPORTED_PROVIDER_DELIVERY_MODES = Object.freeze([
  "remote",
] as const satisfies readonly DeliveryMode[])

export const SUPPORTED_PROVIDER_TYPES = Object.freeze([
  "individual",
  "business",
] as const satisfies readonly ProviderType[])

const MAX_WORK_FOCUS_LEAVES = 5

function reject<T>(
  rejection: GovernedProviderInputRejection
): GovernedProviderInputResult<T> {
  return Object.freeze({ ok: false, rejection })
}

function accept<T>(value: T): GovernedProviderInputResult<T> {
  return Object.freeze({ ok: true, value })
}

export type GovernedProviderWorkFocusInput = Readonly<{
  providerType: unknown
  categoryKeys: readonly unknown[]
  deliveryMode: unknown
}>

export type GovernedProviderWorkFocus = Readonly<{
  providerType: ProviderType
  categoryCodes: readonly string[]
  deliveryMode: DeliveryMode
}>

export function validateProviderWorkFocus(
  input: GovernedProviderWorkFocusInput
): GovernedProviderInputResult<GovernedProviderWorkFocus> {
  if (
    typeof input.providerType !== "string" ||
    !SUPPORTED_PROVIDER_TYPES.includes(input.providerType as ProviderType)
  ) {
    return reject("PROVIDER_TYPE_INVALID")
  }
  if (
    typeof input.deliveryMode !== "string" ||
    !SUPPORTED_PROVIDER_DELIVERY_MODES.includes(input.deliveryMode as "remote")
  ) {
    return reject("DELIVERY_MODE_NOT_SUPPORTED")
  }
  if (!Array.isArray(input.categoryKeys) || input.categoryKeys.length < 1) {
    return reject("WORK_FOCUS_REQUIRED")
  }
  if (input.categoryKeys.length > MAX_WORK_FOCUS_LEAVES) {
    return reject("WORK_FOCUS_TOO_MANY")
  }

  const seen = new Set<string>()
  const categoryCodes: string[] = []
  for (const candidate of input.categoryKeys) {
    if (typeof candidate !== "string") {
      return reject("WORK_FOCUS_NOT_ENABLED")
    }
    if (seen.has(candidate)) {
      return reject("WORK_FOCUS_DUPLICATE")
    }
    if (!isEnabledProviderWorkFocusLeaf(candidate)) {
      return reject("WORK_FOCUS_NOT_ENABLED")
    }
    seen.add(candidate)
    categoryCodes.push(candidate)
  }

  return accept(
    Object.freeze({
      providerType: input.providerType as ProviderType,
      categoryCodes: Object.freeze(categoryCodes),
      deliveryMode: input.deliveryMode as DeliveryMode,
    })
  )
}

export type GovernedProviderSkillInput = Readonly<{
  skillIds: readonly unknown[]
  workFocusCategoryKeys: readonly string[]
}>

export function validateProviderSkills(
  input: GovernedProviderSkillInput
): GovernedProviderInputResult<readonly Readonly<{ skillId: string }>[]> {
  if (!Array.isArray(input.skillIds) || input.skillIds.length < 1) {
    return reject("SKILL_REQUIRED")
  }
  if (input.skillIds.length > STANDARD_PROVIDER_LIMITS.skills) {
    return reject("SKILL_TOO_MANY")
  }

  const seen = new Set<string>()
  const skills: Readonly<{ skillId: string }>[] = []
  for (const candidate of input.skillIds) {
    if (typeof candidate !== "string" || !isPublishedProviderSkillId(candidate)) {
      return reject("SKILL_UNKNOWN")
    }
    if (seen.has(candidate)) {
      return reject("SKILL_DUPLICATE")
    }
    if (
      !isProviderSkillApplicableToWorkFocus(
        candidate,
        input.workFocusCategoryKeys
      )
    ) {
      return reject("SKILL_NOT_APPLICABLE")
    }
    seen.add(candidate)
    skills.push(Object.freeze({ skillId: candidate }))
  }

  return accept(Object.freeze(skills))
}

export function validateProviderLanguages(
  codes: readonly unknown[]
): GovernedProviderInputResult<readonly Readonly<{ code: string }>[]> {
  if (!Array.isArray(codes) || codes.length < 1) {
    return reject("LANGUAGE_REQUIRED")
  }
  if (codes.length > STANDARD_PROVIDER_LIMITS.languages) {
    return reject("LANGUAGE_TOO_MANY")
  }

  const seen = new Set<string>()
  const languages: Readonly<{ code: string }>[] = []
  for (const candidate of codes) {
    if (!isValidProviderLanguageCode(candidate)) {
      return reject("LANGUAGE_UNKNOWN")
    }
    if (seen.has(candidate)) {
      return reject("LANGUAGE_DUPLICATE")
    }
    seen.add(candidate)
    languages.push(Object.freeze({ code: candidate }))
  }

  return accept(Object.freeze(languages))
}

export type GovernedProviderProfileInput = Readonly<{
  providerType: unknown
  categoryKeys: readonly unknown[]
  deliveryMode: unknown
  skillIds: readonly unknown[]
  languageCodes: readonly unknown[]
}>

/**
 * Only ever emits governed content fields. State, public visibility, handle,
 * verification tier, capabilities, and ownership are structurally unreachable
 * from request input.
 */
export function buildGovernedProviderProfilePatch(
  input: GovernedProviderProfileInput
): GovernedProviderInputResult<ProviderProfileContentPatch> {
  const workFocus = validateProviderWorkFocus({
    providerType: input.providerType,
    categoryKeys: input.categoryKeys,
    deliveryMode: input.deliveryMode,
  })
  if (!workFocus.ok) return workFocus

  const skills = validateProviderSkills({
    skillIds: input.skillIds,
    workFocusCategoryKeys: workFocus.value.categoryCodes,
  })
  if (!skills.ok) return skills

  const languages = validateProviderLanguages(input.languageCodes)
  if (!languages.ok) return languages

  return accept(
    Object.freeze({
      providerType: workFocus.value.providerType,
      categoryCodes: [...workFocus.value.categoryCodes],
      deliveryMode: workFocus.value.deliveryMode,
      skills: skills.value,
      languages: languages.value,
    })
  )
}
