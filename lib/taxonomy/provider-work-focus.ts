import "server-only"

import type { Locale } from "@/lib/i18n/locales"
import { resolveServiceBrowseReleaseSet } from "@/lib/taxonomy/data/service-browse-release-set-resolver"
import type { ServiceBrowseReleaseSet } from "@/lib/taxonomy/data/service-browse-release-set-resolver"
import { localizeText } from "@/lib/taxonomy/tree"
import type { ServiceSkill, TaxonomyCategory } from "@/lib/taxonomy/types"

export type ProviderWorkFocusLeaf = Readonly<{
  categoryKey: string
  label: string
}>

export type ProviderSkillOption = Readonly<{
  skillId: string
  label: string
  categoryKeys: readonly string[]
}>

type ProviderWorkFocusAuthority = Readonly<{
  releaseIds: ServiceBrowseReleaseSet["releaseIds"]
  enabledLeafByKey: ReadonlyMap<string, TaxonomyCategory>
  skillById: ReadonlyMap<string, ServiceSkill>
}>

let cachedAuthority: ProviderWorkFocusAuthority | null = null
let cachedBundleId: string | null = null

/**
 * Provider v1 work focus is restricted to leaves the published launch
 * availability overlay marks `ENABLED`. `ENABLED_SELF_DECLARED` is deliberately
 * excluded: self-declared categories carry credential posture that provider
 * onboarding does not yet verify.
 */
function buildAuthority(
  releaseSet: ServiceBrowseReleaseSet
): ProviderWorkFocusAuthority {
  const categoryByKey = new Map(
    releaseSet.taxonomy.categories.map((category) => [category.key, category])
  )

  const enabledLeafByKey = new Map<string, TaxonomyCategory>()
  for (const entry of releaseSet.availability.entries) {
    if (entry.proposedState !== "ENABLED" || !entry.selectableUnderState) {
      continue
    }
    const category = categoryByKey.get(entry.categoryKey)
    if (!category) {
      throw new Error(
        `Launch availability references an unknown category: ${entry.categoryKey}`
      )
    }
    if (!category.isLeaf || !category.selectable || category.status !== "published") {
      continue
    }
    enabledLeafByKey.set(category.key, category)
  }

  const skillById = new Map<string, ServiceSkill>()
  for (const skill of releaseSet.taxonomy.skills) {
    if (!skill.isActive || skill.status !== "published") continue
    skillById.set(skill.id, skill)
  }

  return Object.freeze({
    releaseIds: releaseSet.releaseIds,
    enabledLeafByKey,
    skillById,
  })
}

function getAuthority(): ProviderWorkFocusAuthority {
  const releaseSet = resolveServiceBrowseReleaseSet("published-only")
  if (cachedAuthority && cachedBundleId === releaseSet.releaseIds.bundle) {
    return cachedAuthority
  }
  cachedAuthority = buildAuthority(releaseSet)
  cachedBundleId = releaseSet.releaseIds.bundle
  return cachedAuthority
}

export function isEnabledProviderWorkFocusLeaf(value: unknown): value is string {
  return typeof value === "string" && getAuthority().enabledLeafByKey.has(value)
}

export function listProviderWorkFocusLeaves(
  locale: Locale
): readonly ProviderWorkFocusLeaf[] {
  return Object.freeze(
    [...getAuthority().enabledLeafByKey.values()].map((category) =>
      Object.freeze({
        categoryKey: category.key,
        label: localizeText(category.labels, locale).value,
      })
    )
  )
}

/** Published provider skills for onboarding presentation only. */
export function listProviderSkillOptions(
  locale: Locale
): readonly ProviderSkillOption[] {
  return Object.freeze(
    [...getAuthority().skillById.values()].map((skill) =>
      Object.freeze({
        skillId: skill.id,
        label: localizeText(skill.labels, locale).value,
        categoryKeys: skill.categoryKeys,
      })
    )
  )
}

export function resolveProviderWorkFocusLeaf(
  categoryKey: unknown,
  locale: Locale
): ProviderWorkFocusLeaf {
  if (typeof categoryKey !== "string") {
    throw new TypeError("Unknown provider work focus category key")
  }
  const category = getAuthority().enabledLeafByKey.get(categoryKey)
  if (!category) {
    throw new TypeError(
      `Unknown provider work focus category key: ${categoryKey}`
    )
  }
  return Object.freeze({
    categoryKey: category.key,
    label: localizeText(category.labels, locale).value,
  })
}

export function isPublishedProviderSkillId(value: unknown): value is string {
  return typeof value === "string" && getAuthority().skillById.has(value)
}

export function resolveProviderSkillOption(
  skillId: unknown,
  locale: Locale
): ProviderSkillOption {
  if (typeof skillId !== "string") {
    throw new TypeError("Unknown provider skill id")
  }
  const skill = getAuthority().skillById.get(skillId)
  if (!skill) {
    throw new TypeError(`Unknown provider skill id: ${skillId}`)
  }
  return Object.freeze({
    skillId: skill.id,
    label: localizeText(skill.labels, locale).value,
    categoryKeys: skill.categoryKeys,
  })
}

export function isProviderSkillApplicableToWorkFocus(
  skillId: string,
  workFocusCategoryKeys: readonly string[]
): boolean {
  const skill = getAuthority().skillById.get(skillId)
  if (!skill) return false
  const selected = new Set(workFocusCategoryKeys)
  return skill.categoryKeys.some((key) => selected.has(key))
}

export function getProviderWorkFocusReleaseIds(): ServiceBrowseReleaseSet["releaseIds"] {
  return getAuthority().releaseIds
}
