import "server-only"

import type {
  BrowseCategory,
  BrowseOption,
  HierarchicalBrowseCategory,
} from "@/features/discovery-browse/types"
import {
  BROWSE_SKILL_QUERY_MAX_LENGTH,
  BROWSE_SKILL_RESULT_LIMIT_DEFAULT,
  BROWSE_SKILL_RESULT_LIMIT_MAX,
  type BrowseTaxonomySelection,
} from "@/features/discovery-browse/taxonomy-projection-types"
import {
  directChildren,
  projectBreadcrumb,
  resolveBrowseTaxonomySelectionFromCategories,
  normalizeBrowseSkillQuery,
  sortCategories,
  toHierarchicalNode,
} from "@/features/discovery-browse/taxonomy-projection-utils"
import type { Locale } from "@/lib/i18n/locales"
import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import { evaluateLaunchAvailability } from "@/lib/taxonomy/data/launch-availability-evaluation"
import type { ServiceBrowseReleaseSet } from "@/lib/taxonomy/data/service-browse-release-set-resolver"
import { resolveServiceBrowseReleaseSet } from "@/lib/taxonomy/data/service-browse-release-set-resolver"
import {
  searchServiceSkills,
  searchServiceSkillsFromBrowseReleaseSet,
} from "@/lib/taxonomy/service-skill-search"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"
import { localizeText } from "@/lib/taxonomy/tree"

export {
  BROWSE_SKILL_QUERY_MAX_LENGTH,
  BROWSE_SKILL_RESULT_LIMIT_DEFAULT,
  BROWSE_SKILL_RESULT_LIMIT_MAX,
}

function resolveBrowseReleaseSet(accessMode: TaxonomyAccessMode) {
  try {
    return resolveServiceBrowseReleaseSet(accessMode)
  } catch (error) {
    if (error instanceof TaxonomyReleaseUnavailableError) {
      throw error
    }
    throw error
  }
}

function availabilityByCategoryKey(
  releaseSet: ServiceBrowseReleaseSet
): Map<string, (typeof releaseSet.availability.entries)[number]> {
  return new Map(
    releaseSet.availability.entries.map((entry) => [entry.categoryKey, entry])
  )
}

export function projectHierarchicalServicesBrowseCategoriesFromReleaseSet(
  locale: Locale,
  releaseSet: ServiceBrowseReleaseSet
): readonly HierarchicalBrowseCategory[] {
  const categories = releaseSet.taxonomy.categories
  const availability = availabilityByCategoryKey(releaseSet)

  return sortCategories(categories).map((category) => {
    const node = toHierarchicalNode(category, locale, "services", categories, true)
    if (!category.isLeaf) {
      return node
    }
    const availabilityEntry = availability.get(category.key)
    if (!availabilityEntry) {
      return Object.freeze({ ...node, visible: false, selectable: false })
    }
    const evaluation = evaluateLaunchAvailability(availabilityEntry, "browse")
    return Object.freeze({
      ...node,
      visible: evaluation.visible,
      selectable: evaluation.selectableForNewGig,
    })
  })
}

export function projectServicesBrowseCategoriesFromReleaseSet(
  locale: Locale,
  releaseSet: ServiceBrowseReleaseSet
): readonly BrowseCategory[] {
  const categories = releaseSet.taxonomy.categories
  const availability = availabilityByCategoryKey(releaseSet)
  const roots = sortCategories(
    categories.filter((category) => category.parentKey === null)
  )

  return roots.map((root) => {
    const leaves = directChildren(categories, root.key).filter((leaf) => {
      if (!leaf.isLeaf) return false
      const availabilityEntry = availability.get(leaf.key)
      if (!availabilityEntry) return false
      return evaluateLaunchAvailability(availabilityEntry, "browse").visible
    })
    return {
      id: root.key,
      label: localizeText(root.labels, locale).value,
      subcategories: leaves.map((leaf) => {
        const availabilityEntry = availability.get(leaf.key)!
        const evaluation = evaluateLaunchAvailability(
          availabilityEntry,
          "browse"
        )
        return {
          id: leaf.key,
          label: localizeText(leaf.labels, locale).value,
          selectable: evaluation.selectableForNewGig,
        }
      }),
    }
  })
}

export function projectHierarchicalServicesBrowseCategories(
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly HierarchicalBrowseCategory[] {
  return projectHierarchicalServicesBrowseCategoriesFromReleaseSet(
    locale,
    resolveBrowseReleaseSet(accessMode)
  )
}

export function projectServicesBrowseCategoriesForUi(
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly BrowseCategory[] {
  return projectServicesBrowseCategoriesFromReleaseSet(
    locale,
    resolveBrowseReleaseSet(accessMode)
  )
}

export function resolveServicesBrowseTaxonomySelection(
  accessMode: TaxonomyAccessMode,
  categoryCandidate: string | undefined,
  subcategoryCandidate: string | undefined
): BrowseTaxonomySelection {
  const releaseSet = resolveBrowseReleaseSet(accessMode)
  return resolveBrowseTaxonomySelectionFromCategories(
    releaseSet.taxonomy.categories,
    categoryCandidate,
    subcategoryCandidate
  )
}

export function projectBrowseSkillOptions(
  locale: Locale,
  accessMode: TaxonomyAccessMode,
  options: Readonly<{
    query?: string
    categoryKey?: string
    limit?: number
  }> = {}
): readonly BrowseOption[] {
  resolveBrowseReleaseSet(accessMode)

  const normalizedQuery = normalizeBrowseSkillQuery(
    options.query,
    BROWSE_SKILL_QUERY_MAX_LENGTH
  )
  const limit = Math.max(
    1,
    Math.min(
      options.limit ?? BROWSE_SKILL_RESULT_LIMIT_DEFAULT,
      BROWSE_SKILL_RESULT_LIMIT_MAX
    )
  )
  const results = searchServiceSkills(normalizedQuery, locale, {
    categoryKey: options.categoryKey,
    limit,
    accessMode,
  })

  return results.map((skill) => ({
    id: skill.id,
    label: skill.label,
  }))
}

export function getActiveServiceBrowseSkillIds(
  accessMode: TaxonomyAccessMode
): readonly string[] {
  const releaseSet = resolveBrowseReleaseSet(accessMode)
  return releaseSet.taxonomy.skills
    .filter((skill) => skill.isActive)
    .map((skill) => skill.id)
}

export function getServicesBrowseTaxonomyBreadcrumb(
  categoryKey: string,
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly HierarchicalBrowseCategory[] {
  const releaseSet = resolveBrowseReleaseSet(accessMode)
  try {
    return projectBreadcrumb(
      releaseSet.taxonomy.categories,
      categoryKey,
      locale,
      "services"
    )
  } catch {
    return []
  }
}

export {
  projectServicesBrowseCategoriesFromReleaseSet as projectServicesBrowseCategoriesForReleaseSet,
  searchServiceSkillsFromBrowseReleaseSet,
}
