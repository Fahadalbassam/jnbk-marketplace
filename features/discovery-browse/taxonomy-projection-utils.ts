import type {
  BrowseDomain,
  HierarchicalBrowseCategory,
} from "@/features/discovery-browse/types"
import type { Locale } from "@/lib/i18n/locales"
import {
  buildBreadcrumb,
  categoryIndex,
  localizeText,
} from "@/lib/taxonomy/tree"
import type { TaxonomyCategory, TaxonomyNodeType } from "@/lib/taxonomy/types"
import type { BrowseTaxonomySelection } from "@/features/discovery-browse/taxonomy-projection-types"

export function sortCategories(
  categories: readonly TaxonomyCategory[]
): TaxonomyCategory[] {
  return [...categories].sort(
    (left, right) =>
      (left.sort ?? left.order ?? 0) - (right.sort ?? right.order ?? 0) ||
      left.key.localeCompare(right.key)
  )
}

export function childCount(
  categories: readonly TaxonomyCategory[],
  parentKey: string
): number {
  return categories.filter((category) => category.parentKey === parentKey)
    .length
}

export function buildBreadcrumbKeys(
  categories: readonly TaxonomyCategory[],
  categoryKey: string
): readonly string[] {
  const byKey = categoryIndex(categories)
  const keys: string[] = []
  const seen = new Set<string>()
  let current = byKey.get(categoryKey)

  while (current) {
    if (seen.has(current.key)) {
      throw new Error(`Taxonomy cycle detected at ${current.key}`)
    }
    seen.add(current.key)
    keys.unshift(current.key)
    current = current.parentKey ? byKey.get(current.parentKey) : undefined
  }

  if (keys.length === 0) {
    throw new Error(`Unknown taxonomy category: ${categoryKey}`)
  }

  return keys
}

export function toHierarchicalNode(
  category: TaxonomyCategory,
  locale: Locale,
  domain: BrowseDomain,
  categories: readonly TaxonomyCategory[],
  includeBreadcrumb = false
): HierarchicalBrowseCategory {
  const nodeType = category.nodeType as TaxonomyNodeType
  if (!nodeType) {
    throw new Error(`Malformed taxonomy node missing nodeType: ${category.key}`)
  }

  return {
    key: category.key,
    parentKey: category.parentKey,
    depth: category.depth,
    nodeType,
    label: localizeText(category.labels, locale).value,
    isLeaf: category.isLeaf,
    selectable: category.selectable,
    childCount: childCount(categories, category.key),
    breadcrumbKeys: includeBreadcrumb
      ? buildBreadcrumbKeys(categories, category.key)
      : undefined,
    domain,
  }
}

export function selectableDescendants(
  categories: readonly TaxonomyCategory[],
  parentKey: string
): TaxonomyCategory[] {
  const descendants: TaxonomyCategory[] = []
  const queue = categories.filter(
    (category) => category.parentKey === parentKey
  )

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current) {
      break
    }
    if (current.selectable && current.isLeaf) {
      descendants.push(current)
    }
    for (const child of categories) {
      if (child.parentKey === current.key) {
        queue.push(child)
      }
    }
  }

  return sortCategories(descendants)
}

export function directChildren(
  categories: readonly TaxonomyCategory[],
  parentKey: string
): TaxonomyCategory[] {
  return sortCategories(
    categories.filter((category) => category.parentKey === parentKey)
  )
}

function isValidKey(value: string | undefined): boolean {
  return Boolean(value && /^[a-z0-9][a-z0-9.-]{0,127}$/.test(value))
}

function rootKeyFor(
  categories: readonly TaxonomyCategory[],
  categoryKey: string
): string {
  return buildBreadcrumbKeys(categories, categoryKey)[0]!
}

/**
 * Resolves URL taxonomy tokens into explicit root and group/leaf slots.
 * Unknown, malformed, or cross-branch combinations return no selection.
 */
export function resolveBrowseTaxonomySelectionFromCategories(
  categories: readonly TaxonomyCategory[],
  categoryCandidate: string | undefined,
  subcategoryCandidate: string | undefined
): BrowseTaxonomySelection {
  if (
    (categoryCandidate && !isValidKey(categoryCandidate)) ||
    (subcategoryCandidate && !isValidKey(subcategoryCandidate))
  ) {
    return {}
  }

  if (!categoryCandidate && !subcategoryCandidate) {
    return {}
  }

  const byKey = categoryIndex(categories)
  const categoryNode = categoryCandidate
    ? byKey.get(categoryCandidate)
    : undefined
  const subcategoryNode = subcategoryCandidate
    ? byKey.get(subcategoryCandidate)
    : undefined

  if (categoryCandidate && !categoryNode) {
    return {}
  }
  if (subcategoryCandidate && !subcategoryNode) {
    return {}
  }
  if (categoryNode && categoryNode.nodeType !== "root") {
    return {}
  }
  if (subcategoryNode?.nodeType === "root") {
    return {}
  }

  if (subcategoryNode) {
    const rootKey = rootKeyFor(categories, subcategoryNode.key)
    if (categoryNode) {
      if (categoryNode.key !== rootKey) {
        return {}
      }
    }

    return {
      category: rootKey,
      subcategory: subcategoryNode.key,
    }
  }

  if (!categoryNode) {
    return {}
  }

  return { category: categoryNode.key }
}

export function projectBreadcrumb(
  categories: readonly TaxonomyCategory[],
  categoryKey: string,
  locale: Locale,
  domain: BrowseDomain
): readonly HierarchicalBrowseCategory[] {
  return buildBreadcrumb(categories, categoryKey, locale).map((node) => {
    const category = categoryIndex(categories).get(node.key)
    if (!category) {
      throw new Error(`Unknown taxonomy category: ${node.key}`)
    }
    return toHierarchicalNode(category, locale, domain, categories)
  })
}

export function normalizeBrowseSkillQuery(
  query: string | undefined,
  maxLength: number
): string {
  return query
    ? query.normalize("NFKC").trim().replace(/\s+/g, " ").slice(0, maxLength)
    : ""
}
