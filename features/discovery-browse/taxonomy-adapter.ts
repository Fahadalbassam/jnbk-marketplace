import "server-only"

import type {
  BrowseCategory,
  BrowseDomain,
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
  projectHierarchicalShopBrowseCategories,
  projectShopBrowseCategoriesForUi,
  resolveShopBrowseTaxonomySelection,
  getShopBrowseTaxonomyBreadcrumb,
} from "@/features/discovery-browse/shop-taxonomy-projection"
import {
  projectHierarchicalServicesBrowseCategories,
  projectServicesBrowseCategoriesForUi,
  resolveServicesBrowseTaxonomySelection,
  projectBrowseSkillOptions as projectServicesBrowseSkillOptions,
  getServicesBrowseTaxonomyBreadcrumb,
} from "@/features/discovery-browse/services-taxonomy-projection"
import type { Locale } from "@/lib/i18n/locales"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

export {
  BROWSE_SKILL_QUERY_MAX_LENGTH,
  BROWSE_SKILL_RESULT_LIMIT_DEFAULT,
  BROWSE_SKILL_RESULT_LIMIT_MAX,
}
export type { BrowseTaxonomySelection }

/**
 * Compatibility facade for existing internal callers. Public browse entry
 * points use the domain-specific projection modules directly so one request
 * cannot pull the other domain's taxonomy bundle.
 */
export function projectHierarchicalBrowseCategories(
  domain: BrowseDomain,
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly HierarchicalBrowseCategory[] {
  return domain === "shop"
    ? projectHierarchicalShopBrowseCategories(locale, accessMode)
    : projectHierarchicalServicesBrowseCategories(locale, accessMode)
}

export function projectBrowseCategoriesForUi(
  domain: BrowseDomain,
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly BrowseCategory[] {
  return domain === "shop"
    ? projectShopBrowseCategoriesForUi(locale, accessMode)
    : projectServicesBrowseCategoriesForUi(locale, accessMode)
}

export function resolveBrowseTaxonomySelection(
  domain: BrowseDomain,
  accessMode: TaxonomyAccessMode,
  categoryCandidate: string | undefined,
  subcategoryCandidate: string | undefined
): BrowseTaxonomySelection {
  return domain === "shop"
    ? resolveShopBrowseTaxonomySelection(
        accessMode,
        categoryCandidate,
        subcategoryCandidate
      )
    : resolveServicesBrowseTaxonomySelection(
        accessMode,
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
  return projectServicesBrowseSkillOptions(locale, accessMode, options)
}

export function getBrowseTaxonomyBreadcrumb(
  domain: BrowseDomain,
  categoryKey: string,
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly HierarchicalBrowseCategory[] {
  return domain === "shop"
    ? getShopBrowseTaxonomyBreadcrumb(categoryKey, locale, accessMode)
    : getServicesBrowseTaxonomyBreadcrumb(categoryKey, locale, accessMode)
}
