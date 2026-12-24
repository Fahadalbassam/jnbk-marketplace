import "server-only"

import type {
  BrowseCategory,
  HierarchicalBrowseCategory,
} from "@/features/discovery-browse/types"
import type { BrowseTaxonomySelection } from "@/features/discovery-browse/taxonomy-projection-types"
import {
  buildBreadcrumbKeys,
  directChildren,
  projectBreadcrumb,
  resolveBrowseTaxonomySelectionFromCategories,
  selectableDescendants,
  sortCategories,
  toHierarchicalNode,
} from "@/features/discovery-browse/taxonomy-projection-utils"
import type { Locale } from "@/lib/i18n/locales"
import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import { shopTaxonomyData } from "@/lib/taxonomy/data/shop-taxonomy-data"
import type { TaxonomyAccessMode, TaxonomyCategory } from "@/lib/taxonomy/types"
import { localizeText } from "@/lib/taxonomy/tree"

function assertShopTaxonomyAvailable(accessMode: TaxonomyAccessMode): void {
  assertReleaseAvailable(shopTaxonomyData.release, accessMode)
}

function shopCategories(): readonly TaxonomyCategory[] {
  return shopTaxonomyData.categories
}

export function projectHierarchicalShopBrowseCategories(
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly HierarchicalBrowseCategory[] {
  assertShopTaxonomyAvailable(accessMode)
  const categories = shopCategories()
  return sortCategories(categories).map((category) =>
    toHierarchicalNode(category, locale, "shop", categories, true)
  )
}

/** Projects the canonical Shop tree into the existing two-level browse DTO. */
export function projectShopBrowseCategoriesForUi(
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly BrowseCategory[] {
  assertShopTaxonomyAvailable(accessMode)
  const categories = shopCategories()
  const roots = sortCategories(
    categories.filter((category) => category.parentKey === null)
  )

  return roots.map((root) => {
    const leaves = selectableDescendants(categories, root.key)
    return {
      id: root.key,
      label: localizeText(root.labels, locale).value,
      subcategories: leaves.map((leaf) => ({
        id: leaf.key,
        label: localizeText(leaf.labels, locale).value,
      })),
    }
  })
}

export function resolveShopBrowseTaxonomySelection(
  accessMode: TaxonomyAccessMode,
  categoryCandidate: string | undefined,
  subcategoryCandidate: string | undefined
): BrowseTaxonomySelection {
  assertShopTaxonomyAvailable(accessMode)
  return resolveBrowseTaxonomySelectionFromCategories(
    shopCategories(),
    categoryCandidate,
    subcategoryCandidate
  )
}

export function getShopBrowseTaxonomyBreadcrumb(
  categoryKey: string,
  locale: Locale,
  accessMode: TaxonomyAccessMode
): readonly HierarchicalBrowseCategory[] {
  assertShopTaxonomyAvailable(accessMode)
  try {
    return projectBreadcrumb(shopCategories(), categoryKey, locale, "shop")
  } catch {
    return []
  }
}

/**
 * Returns the canonical root path for a Shop key for diagnostics and tests.
 * This intentionally exposes only stable keys, not raw taxonomy records.
 */
export function getShopBrowseBreadcrumbKeys(
  categoryKey: string,
  accessMode: TaxonomyAccessMode
): readonly string[] {
  assertShopTaxonomyAvailable(accessMode)
  return buildBreadcrumbKeys(shopCategories(), categoryKey)
}

export function getShopBrowseDirectChildren(
  parentKey: string,
  accessMode: TaxonomyAccessMode
): readonly string[] {
  assertShopTaxonomyAvailable(accessMode)
  return directChildren(shopCategories(), parentKey).map(
    (category) => category.key
  )
}
