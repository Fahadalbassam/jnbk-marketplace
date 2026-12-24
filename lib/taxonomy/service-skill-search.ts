import type { Locale } from "@/lib/i18n/locales"
import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import type { ServiceBrowseReleaseSet } from "@/lib/taxonomy/data/service-browse-release-set-resolver"
import { resolveServiceBrowseReleaseSet } from "@/lib/taxonomy/data/service-browse-release-set-resolver"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import { resolveTrustedRuntimeEnvironment } from "@/lib/taxonomy/runtime-access"
import type { ServiceSkillSearchResult, TaxonomyAccessMode } from "@/lib/taxonomy/types"
import { categoryIndex, localizeText } from "@/lib/taxonomy/tree"

function normalizeSearch(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase()
}

export function searchServiceSkillsFromTaxonomy(
  taxonomy: ServiceTaxonomyData,
  query: string,
  locale: Locale,
  options: Readonly<{
    categoryKey?: string
    limit?: number
  }> = {}
): readonly ServiceSkillSearchResult[] {
  const needle = normalizeSearch(query)
  const limit = Math.max(1, Math.min(options.limit ?? 20, 100))

  const categoryKeys = (() => {
    if (!options.categoryKey) return undefined
    const byKey = categoryIndex(taxonomy.categories)
    const selected = byKey.get(options.categoryKey)
    if (!selected) {
      throw new Error(`Unknown service category: ${options.categoryKey}`)
    }
    const related = new Set<string>([selected.key])
    let parentKey = selected.parentKey
    while (parentKey) {
      related.add(parentKey)
      parentKey = byKey.get(parentKey)?.parentKey ?? null
    }
    for (const category of taxonomy.categories) {
      let current = category
      while (current.parentKey) {
        if (current.parentKey === selected.key) {
          related.add(category.key)
          break
        }
        const parent = byKey.get(current.parentKey)
        if (!parent) break
        current = parent
      }
    }
    return related
  })()

  return taxonomy.skills
    .filter((skill) => skill.isActive)
    .filter(
      (skill) =>
        !categoryKeys || skill.categoryKeys.some((key) => categoryKeys.has(key))
    )
    .map((skill) => {
      const label = localizeText(skill.labels, locale).value
      const haystack = [
        label,
        skill.labels.en,
        skill.labels.ar,
        skill.slug,
        ...(skill.aliases.en ?? []),
        ...(skill.aliases.ar ?? []),
      ].map(normalizeSearch)
      const exact = haystack.some((value) => value === needle)
      const prefix = haystack.some((value) => value.startsWith(needle))
      const contains =
        !needle || haystack.some((value) => value.includes(needle))
      return { skill, label, exact, prefix, contains }
    })
    .filter((item) => item.contains)
    .sort((left, right) => {
      if (left.exact !== right.exact) return left.exact ? -1 : 1
      if (left.prefix !== right.prefix) return left.prefix ? -1 : 1
      if (left.skill.weight !== right.skill.weight) {
        return right.skill.weight - left.skill.weight
      }
      return left.label.localeCompare(right.label)
    })
    .slice(0, limit)
    .map(({ skill, label }) => ({
      id: skill.id,
      slug: skill.slug,
      label,
      type: skill.type,
      weight: skill.weight,
      categoryKeys: skill.categoryKeys,
    }))
}

export function searchServiceSkills(
  query: string,
  locale: Locale,
  options: Readonly<{
    categoryKey?: string
    limit?: number
    accessMode?: TaxonomyAccessMode
  }> = {}
): readonly ServiceSkillSearchResult[] {
  const accessMode = options.accessMode ?? "published-only"
  const runtimeEnvironment = resolveTrustedRuntimeEnvironment()
  const releaseSet = resolveServiceBrowseReleaseSet(accessMode)

  assertReleaseAvailable(
    releaseSet.taxonomy.release,
    accessMode,
    runtimeEnvironment
  )

  return searchServiceSkillsFromTaxonomy(
    releaseSet.taxonomy,
    query,
    locale,
    options
  )
}

export function searchServiceSkillsFromBrowseReleaseSet(
  releaseSet: ServiceBrowseReleaseSet,
  query: string,
  locale: Locale,
  options: Readonly<{
    categoryKey?: string
    limit?: number
  }> = {}
): readonly ServiceSkillSearchResult[] {
  return searchServiceSkillsFromTaxonomy(
    releaseSet.taxonomy,
    query,
    locale,
    options
  )
}
