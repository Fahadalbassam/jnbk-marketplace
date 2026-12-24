import type { Locale } from "@/lib/i18n/locales"
import type {
  CategoryDisplayNode,
  LocalizedText,
  LocalizedValue,
  TaxonomyCategory,
} from "@/lib/taxonomy/types"

export function localizeText(
  labels: LocalizedText,
  locale: Locale
): LocalizedValue {
  const exact = labels[locale]?.trim()
  if (exact) {
    return { value: exact, usedFallback: false }
  }
  const fallback = labels.en?.trim()
  return { value: fallback || "", usedFallback: locale !== "en" }
}

export function categoryToDisplay(
  category: TaxonomyCategory,
  locale: Locale
): CategoryDisplayNode {
  return {
    key: category.key,
    parentKey: category.parentKey,
    depth: category.depth,
    nodeType: category.nodeType,
    label: localizeText(category.labels, locale).value,
    isLeaf: category.isLeaf,
    selectable: category.selectable,
  }
}

export function categoryIndex(
  categories: readonly TaxonomyCategory[]
): ReadonlyMap<string, TaxonomyCategory> {
  return new Map(categories.map((category) => [category.key, category]))
}

export function listRoots(
  categories: readonly TaxonomyCategory[],
  locale: Locale
): readonly CategoryDisplayNode[] {
  return categories
    .filter((category) => category.parentKey === null)
    .sort((left, right) =>
      (left.sort ?? left.order ?? 0) - (right.sort ?? right.order ?? 0)
    )
    .map((category) => categoryToDisplay(category, locale))
}

export function listChildren(
  categories: readonly TaxonomyCategory[],
  parentKey: string,
  locale: Locale
): readonly CategoryDisplayNode[] {
  return categories
    .filter((category) => category.parentKey === parentKey)
    .sort((left, right) =>
      (left.sort ?? left.order ?? 0) - (right.sort ?? right.order ?? 0)
    )
    .map((category) => categoryToDisplay(category, locale))
}

export function buildBreadcrumb(
  categories: readonly TaxonomyCategory[],
  categoryKey: string,
  locale: Locale
): readonly CategoryDisplayNode[] {
  const byKey = categoryIndex(categories)
  const breadcrumb: TaxonomyCategory[] = []
  const seen = new Set<string>()
  let current = byKey.get(categoryKey)

  while (current) {
    if (seen.has(current.key)) {
      throw new Error(`Taxonomy cycle detected at ${current.key}`)
    }
    seen.add(current.key)
    breadcrumb.unshift(current)
    current = current.parentKey ? byKey.get(current.parentKey) : undefined
  }

  if (breadcrumb.length === 0) {
    throw new Error(`Unknown taxonomy category: ${categoryKey}`)
  }

  return breadcrumb.map((category) => categoryToDisplay(category, locale))
}
