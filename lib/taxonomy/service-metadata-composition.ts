import type {
  ServiceCategorySpec,
  TaxonomyCategory,
} from "@/lib/taxonomy/types"

export type ServiceMetadataCompositionSource = Readonly<{
  categoryByKey: ReadonlyMap<string, Pick<TaxonomyCategory, "key" | "parentKey">>
  categoryDefaultKeys: Readonly<Record<string, readonly string[]>>
  subcategoryAugmentKeys: Readonly<Record<string, readonly string[]>>
}>

export type ComposedServiceMetadataKey = Readonly<{
  key: string
  required: boolean
}>

/**
 * Compose metadata in root-first order without cloning taxonomy/schema data.
 * The resolver supplies the module-scoped frozen sources; tests can inject a
 * small synthetic source to prove ancestry, promotion, and fail-closed rules.
 */
export function composeServiceMetadataKeys(
  categoryKey: string,
  spec: Pick<ServiceCategorySpec, "metadata">,
  source: ServiceMetadataCompositionSource
): readonly ComposedServiceMetadataKey[] {
  const ordered: { key: string; required: boolean }[] = []
  const positions = new Map<string, { key: string; required: boolean }>()

  const addKey = (key: string, required: boolean): void => {
    const existing = positions.get(key)
    if (existing) {
      if (required) existing.required = true
      return
    }
    const entry = { key, required }
    positions.set(key, entry)
    ordered.push(entry)
  }

  const category = source.categoryByKey.get(categoryKey)
  if (!category) {
    throw new Error(`Unknown service category: ${categoryKey}`)
  }

  const ancestors: string[] = []
  const seenAncestors = new Set<string>([category.key])
  let parentKey = category.parentKey
  while (parentKey) {
    if (seenAncestors.has(parentKey)) {
      throw new Error(`Service taxonomy cycle detected at ${parentKey}`)
    }
    const parent = source.categoryByKey.get(parentKey)
    if (!parent) {
      throw new Error(`Broken service taxonomy ancestry at ${parentKey}`)
    }
    seenAncestors.add(parent.key)
    ancestors.unshift(parent.key)
    parentKey = parent.parentKey
  }

  for (const ancestorKey of ancestors) {
    for (const key of source.categoryDefaultKeys[ancestorKey] ?? []) {
      addKey(key, false)
    }
  }

  for (const key of spec.metadata.required) {
    addKey(key, true)
  }
  for (const key of spec.metadata.optional) {
    addKey(key, false)
  }

  for (const key of source.subcategoryAugmentKeys[categoryKey] ?? []) {
    addKey(key, false)
  }

  return Object.freeze(
    ordered.map((entry) => Object.freeze({ ...entry }))
  )
}
