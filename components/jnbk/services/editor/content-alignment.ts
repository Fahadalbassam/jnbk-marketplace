import type {
  MetadataValue,
  PackageFeatureValue,
  ServiceGigExtraSelection,
  ServiceGigPackage,
  ServiceGigPackageMode,
  ServiceGigPackageTier,
  ServiceTypeSelection,
} from "@/lib/domain/services/gigs/types"
import type {
  ServiceAuthoringCategorySpec,
  ServiceAuthoringFeatureDefinition,
  ServiceAuthoringMetadataDefinition,
} from "@/lib/services/gigs/authoring-catalog-types"

/**
 * Keeps draft content consistent with the governed catalog of its category.
 *
 * Category, metadata fields, package feature rows and add-ons are all governed
 * per category, so changing category invalidates whatever no longer belongs.
 * Rather than silently persisting stale keys, the editor drops them here and
 * tells the provider up front that non-matching choices are cleared on save.
 *
 * Every function is pure, so the rules stay directly testable.
 */

export const MAXIMUM_PACKAGES = 3
export const MAXIMUM_EXTRAS = 20
export const MAXIMUM_SKILLS = 20

/** Tiers a package may use, by pricing mode. */
export function tiersForMode(
  mode: ServiceGigPackageMode
): readonly ServiceGigPackageTier[] {
  if (mode === "fixed") return ["fixed"]
  if (mode === "fixed-unit") return ["unit"]
  return ["basic", "standard", "premium"]
}

/** Drops metadata whose key or option is not published for the category. */
export function alignMetadataValues(
  values: Readonly<Record<string, MetadataValue>>,
  definitions: readonly ServiceAuthoringMetadataDefinition[]
): Readonly<Record<string, MetadataValue>> {
  const byKey = new Map(
    definitions.map((definition) => [definition.key, definition])
  )
  const aligned: Record<string, MetadataValue> = {}

  for (const [key, value] of Object.entries(values)) {
    const definition = byKey.get(key)
    if (!definition || definition.valueKind !== value.kind) continue

    if (value.kind === "single") {
      const allowed = definition.options.some(
        (option) => option.value === value.optionKey
      )
      if (!allowed) continue
    }
    if (value.kind === "multi") {
      const allowed = new Set(
        definition.options.map((option) => option.value)
      )
      const optionKeys = value.optionKeys.filter((key) => allowed.has(key))
      if (optionKeys.length === 0) continue
      aligned[key] = { ...value, optionKeys }
      continue
    }
    aligned[key] = value
  }

  return Object.freeze(aligned)
}

/** Keeps only skills the category publishes, within the schema limit. */
export function alignSkillIds(
  skillIds: readonly string[],
  spec: ServiceAuthoringCategorySpec | null
): readonly string[] {
  if (spec === null) return Object.freeze([])
  const allowed = new Set(spec.skills.map((skill) => skill.value))
  return Object.freeze(
    skillIds.filter((id) => allowed.has(id)).slice(0, MAXIMUM_SKILLS)
  )
}

/** Clears a service type that belongs to a different governed group. */
export function alignServiceType(
  selection: ServiceTypeSelection | null,
  spec: ServiceAuthoringCategorySpec | null
): ServiceTypeSelection | null {
  if (selection === null || spec === null) return null
  const { groupKey, values } = spec.serviceType
  if (groupKey === null || selection.groupKey !== groupKey) return null
  return values.some((value) => value.value === selection.valueKey)
    ? selection
    : null
}

/** Keeps only add-ons the category allows, renumbering display order. */
export function alignExtras(
  extras: readonly ServiceGigExtraSelection[],
  spec: ServiceAuthoringCategorySpec | null
): readonly ServiceGigExtraSelection[] {
  if (spec === null) return Object.freeze([])
  const allowed = new Set(spec.extras.map((extra) => extra.key))
  const seen = new Set<string>()
  const kept: ServiceGigExtraSelection[] = []

  for (const extra of extras) {
    if (!allowed.has(extra.extraKey) || seen.has(extra.extraKey)) continue
    seen.add(extra.extraKey)
    kept.push(extra)
    if (kept.length >= MAXIMUM_EXTRAS) break
  }

  return Object.freeze(
    kept.map((extra, index) =>
      extra.displayOrder === index ? extra : { ...extra, displayOrder: index }
    )
  )
}

/** Drops feature values whose row or option is not published. */
export function alignFeatureValues(
  featureValues: Readonly<Record<string, PackageFeatureValue>>,
  featureRows: readonly ServiceAuthoringFeatureDefinition[]
): Readonly<Record<string, PackageFeatureValue>> {
  const byKey = new Map(featureRows.map((row) => [row.key, row]))
  const aligned: Record<string, PackageFeatureValue> = {}

  for (const [key, value] of Object.entries(featureValues)) {
    const row = byKey.get(key)
    if (!row || row.valueKind !== value.kind) continue

    if (value.kind === "single") {
      if (!row.options.some((option) => option.value === value.optionKey)) {
        continue
      }
    }
    if (value.kind === "multi") {
      const allowed = new Set(row.options.map((option) => option.value))
      const optionKeys = value.optionKeys.filter((key) => allowed.has(key))
      if (optionKeys.length === 0) continue
      aligned[key] = { ...value, optionKeys }
      continue
    }
    aligned[key] = value
  }

  return Object.freeze(aligned)
}

/**
 * Rebuilds a package without its `unit` block, listing every field that
 * survives so a future schema addition has to be considered here explicitly.
 */
function packageWithoutUnit(item: ServiceGigPackage): ServiceGigPackage {
  return {
    packageId: item.packageId,
    tierKey: item.tierKey,
    title: item.title,
    description: item.description,
    price: item.price,
    deliveryDays: item.deliveryDays,
    revisions: item.revisions,
    featureValues: item.featureValues,
  }
}

/** Keeps packages whose tier matches the mode and prunes their features. */
export function alignPackages(
  packages: readonly ServiceGigPackage[],
  mode: ServiceGigPackageMode,
  spec: ServiceAuthoringCategorySpec | null
): readonly ServiceGigPackage[] {
  const tiers = new Set<string>(tiersForMode(mode))
  const featureRows = spec?.featureRows ?? []
  const limit = mode === "packages" ? MAXIMUM_PACKAGES : 1
  const kept: ServiceGigPackage[] = []

  for (const item of packages) {
    if (!tiers.has(item.tierKey)) continue
    const featureValues = alignFeatureValues(item.featureValues, featureRows)
    kept.push(
      mode === "fixed-unit"
        ? { ...item, featureValues }
        : { ...packageWithoutUnit(item), featureValues }
    )
    if (kept.length >= limit) break
  }

  return Object.freeze(kept)
}

/**
 * Re-tiers existing packages for a deliberate pricing-mode change.
 *
 * Switching mode is a product decision, not invalid data, so the price,
 * delivery time and wording a provider already wrote are carried over instead
 * of dropped: the tier keys are rewritten to the ones the new mode allows and
 * the list is trimmed to what that mode holds.
 *
 * `unit` is always dropped. The published schema requires a governed
 * `unit.unitKey` inside it, and no release publishes a per-category unit
 * catalogue, so the editor never writes one.
 */
export function convertPackagesToMode(
  packages: readonly ServiceGigPackage[],
  mode: ServiceGigPackageMode
): readonly ServiceGigPackage[] {
  const tiers = tiersForMode(mode)
  const limit = mode === "packages" ? MAXIMUM_PACKAGES : 1

  return Object.freeze(
    packages.slice(0, limit).map((item, index) => ({
      ...packageWithoutUnit(item),
      tierKey: tiers[index] ?? tiers[tiers.length - 1],
    }))
  )
}

/**
 * Realigns every governed part of the content against a category spec.
 * Used when the provider changes category, and before any save that could
 * otherwise persist a key the new category does not publish.
 */
export function alignContentToCategory(
  content: Readonly<{
    selectedSkillIds: readonly string[]
    serviceType: ServiceTypeSelection | null
    metadataValues: Readonly<Record<string, MetadataValue>>
    packageMode: ServiceGigPackageMode
    packages: readonly ServiceGigPackage[]
    extras: readonly ServiceGigExtraSelection[]
  }>,
  spec: ServiceAuthoringCategorySpec | null
): Readonly<{
  selectedSkillIds: readonly string[]
  serviceType: ServiceTypeSelection | null
  metadataValues: Readonly<Record<string, MetadataValue>>
  packages: readonly ServiceGigPackage[]
  extras: readonly ServiceGigExtraSelection[]
}> {
  return Object.freeze({
    selectedSkillIds: alignSkillIds(content.selectedSkillIds, spec),
    serviceType: alignServiceType(content.serviceType, spec),
    metadataValues: alignMetadataValues(
      content.metadataValues,
      spec?.metadata ?? []
    ),
    packages: alignPackages(content.packages, content.packageMode, spec),
    extras: alignExtras(content.extras, spec),
  })
}

/** True when changing category would discard already-authored governed data. */
export function categoryChangeDiscardsData(
  content: Readonly<{
    selectedSkillIds: readonly string[]
    serviceType: ServiceTypeSelection | null
    metadataValues: Readonly<Record<string, MetadataValue>>
    packages: readonly ServiceGigPackage[]
    extras: readonly ServiceGigExtraSelection[]
  }>
): boolean {
  return (
    content.selectedSkillIds.length > 0 ||
    content.serviceType !== null ||
    Object.keys(content.metadataValues).length > 0 ||
    content.packages.length > 0 ||
    content.extras.length > 0
  )
}
