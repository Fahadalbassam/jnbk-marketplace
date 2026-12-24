import "server-only"

import type {
  ServiceAuthoringCatalog,
  ServiceAuthoringCategoryOption,
  ServiceAuthoringCategorySpec,
  ServiceAuthoringExtraDefinition,
  ServiceAuthoringFeatureDefinition,
  ServiceAuthoringFeatureValueKind,
  ServiceAuthoringMetadataConstraints,
  ServiceAuthoringMetadataDefinition,
  ServiceAuthoringMetadataValueKind,
  ServiceAuthoringOption,
  ServiceAuthoringServiceType,
} from "@/lib/services/gigs/authoring-catalog-types"
import type {
  ServiceGigContentLocale,
  ServiceGigPackageMode,
} from "@/lib/domain/services/gigs/types"
import {
  resolveServiceGigRelease,
  type ServiceGigReleaseArtifact,
} from "@/lib/taxonomy/data/service-gig-release-registry"
import {
  resolveServiceTaxonomyRelease,
  type ServiceTaxonomyReleaseArtifact,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import { resolveServiceFeatureOptionLabel } from "@/lib/services/gigs/authoring-feature-option-labels"

/**
 * Projects the published Service taxonomy and Gig schema releases into the
 * bounded, localized option catalog the private authoring wizard renders.
 *
 * This module reads only already-registered published artifacts. It performs
 * no selection of its own: callers pass the exact release identifiers a draft
 * is pinned to, so an existing draft keeps authoring against the artifacts it
 * was created with even after a newer bundle is published.
 *
 * Nothing here is an authorization boundary. Owner scope, CSRF, rate limits,
 * money policy and CAS all remain with the committed owner draft runtime; this
 * projection only decides which governed options a provider is offered.
 */

const PUBLISHED_RELEASE_STATUS = "published"

/** Metadata definition types the draft content schema can actually store. */
const METADATA_VALUE_KIND_BY_TYPE: Readonly<
  Record<string, ServiceAuthoringMetadataValueKind>
> = Object.freeze({
  text: "text",
  textarea: "text",
  number: "integer",
  boolean: "boolean",
  "single-select": "single",
  "multi-select": "multi",
})

/** Package feature types the draft content schema can actually store. */
const FEATURE_VALUE_KIND_BY_TYPE: Readonly<
  Record<string, ServiceAuthoringFeatureValueKind>
> = Object.freeze({
  number: "integer",
  boolean: "boolean",
  "single-select": "single",
  "multi-select": "multi",
})

const PACKAGE_MODES: readonly ServiceGigPackageMode[] = Object.freeze([
  "packages",
  "fixed",
  "fixed-unit",
])

const CONSTRAINT_NUMBER_KEYS = [
  "min",
  "max",
  "step",
  "maxSelections",
  "otherTextMaxLen",
  "minLength",
  "maxLength",
] as const

const CONSTRAINT_BOOLEAN_KEYS = ["integerOnly", "allowOtherText"] as const

type UnknownRecord = Readonly<Record<string, unknown>>

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** Reads one localized label, falling back to the other locale, never to a key. */
function readLabel(
  source: unknown,
  locale: ServiceGigContentLocale
): string | null {
  if (!isRecord(source)) return null
  const primary = source[locale]
  if (typeof primary === "string" && primary.trim() !== "") return primary
  const fallbackLocale: ServiceGigContentLocale = locale === "ar" ? "en" : "ar"
  const fallback = source[fallbackLocale]
  if (typeof fallback === "string" && fallback.trim() !== "") return fallback
  return null
}

function readOptions(
  entries: unknown,
  locale: ServiceGigContentLocale,
  valueField: "value" = "value"
): readonly ServiceAuthoringOption[] {
  if (!Array.isArray(entries)) return Object.freeze([])
  const options: ServiceAuthoringOption[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    if (!isRecord(entry)) continue
    const value = entry[valueField]
    if (typeof value !== "string" || value === "" || seen.has(value)) continue
    const label = readLabel(entry.labels, locale)
    if (label === null) continue
    seen.add(value)
    options.push(Object.freeze({ value, label }))
  }
  return Object.freeze(options)
}

function readConstraints(source: unknown): ServiceAuthoringMetadataConstraints {
  if (!isRecord(source)) return Object.freeze({})
  const constraints: Record<string, number | boolean> = {}
  for (const key of CONSTRAINT_NUMBER_KEYS) {
    const value = source[key]
    if (Number.isSafeInteger(value)) {
      constraints[key] = value as number
    }
  }
  for (const key of CONSTRAINT_BOOLEAN_KEYS) {
    const value = source[key]
    if (typeof value === "boolean") {
      constraints[key] = value
    }
  }
  return Object.freeze(constraints) as ServiceAuthoringMetadataConstraints
}

function assertPublished(
  status: string,
  label: string
): void {
  if (status !== PUBLISHED_RELEASE_STATUS) {
    throw new TypeError(`${label} is not a published release`)
  }
}

function resolveArtifacts(
  taxonomyReleaseId: string,
  gigSchemaReleaseId: string
): Readonly<{
  taxonomy: ServiceTaxonomyReleaseArtifact
  gigSchema: ServiceGigReleaseArtifact
}> {
  const taxonomy = resolveServiceTaxonomyRelease(taxonomyReleaseId)
  const gigSchema = resolveServiceGigRelease(gigSchemaReleaseId)
  assertPublished(taxonomy.release.status, "Service taxonomy release")
  assertPublished(gigSchema.release.status, "Service Gig schema release")
  return Object.freeze({ taxonomy, gigSchema })
}

type CategoryIndex = ReadonlyMap<
  string,
  Readonly<{ parentKey: string | null; labels: unknown }>
>

/**
 * Localized label of a leaf's root ancestor. Roots are the 14 top-level
 * service domains, which is the right grouping granularity for a picker; the
 * 48 intermediate groups would fragment it. Returns "" when unresolvable.
 */
function resolveRootLabel(
  byKey: CategoryIndex,
  parentKey: string | null,
  locale: ServiceGigContentLocale
): string {
  let groupLabel = ""
  let currentKey = parentKey
  const visited = new Set<string>()
  while (currentKey !== null && !visited.has(currentKey)) {
    visited.add(currentKey)
    const parent = byKey.get(currentKey)
    if (!parent) break
    const parentLabel = readLabel(parent.labels, locale)
    if (parentLabel !== null) groupLabel = parentLabel
    currentKey = parent.parentKey
  }
  return groupLabel
}

/**
 * Lists every selectable leaf category with its localized root-domain heading.
 */
export function listServiceAuthoringCategories(
  taxonomyReleaseId: string,
  locale: ServiceGigContentLocale
): readonly ServiceAuthoringCategoryOption[] {
  const taxonomy = resolveServiceTaxonomyRelease(taxonomyReleaseId)
  assertPublished(taxonomy.release.status, "Service taxonomy release")

  const byKey: CategoryIndex = new Map(
    taxonomy.data.categories.map((category) => [category.key, category])
  )
  const options: ServiceAuthoringCategoryOption[] = []

  for (const category of taxonomy.data.categories) {
    if (!category.selectable || !category.isLeaf) continue
    if (category.status !== PUBLISHED_RELEASE_STATUS) continue
    const label = readLabel(category.labels, locale)
    if (label === null) continue

    options.push(
      Object.freeze({
        key: category.key,
        label,
        groupLabel: resolveRootLabel(byKey, category.parentKey, locale),
      })
    )
  }

  options.sort(
    (left, right) =>
      left.groupLabel.localeCompare(right.groupLabel, locale) ||
      left.label.localeCompare(right.label, locale)
  )
  return Object.freeze(options)
}

function projectMetadata(
  keys: readonly string[],
  required: boolean,
  definitions: Readonly<Record<string, UnknownRecord>>,
  locale: ServiceGigContentLocale
): readonly ServiceAuthoringMetadataDefinition[] {
  const projected: ServiceAuthoringMetadataDefinition[] = []
  for (const key of keys) {
    const definition = definitions[key]
    if (!isRecord(definition)) continue
    const type = definition.type
    if (typeof type !== "string") continue
    const valueKind = METADATA_VALUE_KIND_BY_TYPE[type]
    if (valueKind === undefined) continue
    const label = readLabel(definition.labels, locale)
    if (label === null) continue
    projected.push(
      Object.freeze({
        key,
        label,
        valueKind,
        required,
        options: readOptions(definition.localizedOptions, locale, "value"),
        constraints: readConstraints(definition.constraints),
      })
    )
  }
  return projected
}

/**
 * Feature-row options publish raw keys only, so their display text comes from
 * the governed label table. A row whose options cannot all be labelled is
 * skipped rather than rendered as untranslated keys.
 */
function readFeatureOptions(
  featureRowKey: string,
  values: unknown,
  locale: ServiceGigContentLocale
): readonly ServiceAuthoringOption[] | null {
  if (!Array.isArray(values) || values.length === 0) return null
  const options: ServiceAuthoringOption[] = []
  const seen = new Set<string>()
  for (const value of values) {
    if (typeof value !== "string" || value === "" || seen.has(value)) continue
    const label = resolveServiceFeatureOptionLabel(featureRowKey, value, locale)
    if (label === null) return null
    seen.add(value)
    options.push(Object.freeze({ value, label }))
  }
  return options.length > 0 ? Object.freeze(options) : null
}

function projectFeatureRows(
  keys: readonly string[],
  definitions: Readonly<Record<string, UnknownRecord>>,
  locale: ServiceGigContentLocale
): readonly ServiceAuthoringFeatureDefinition[] {
  const projected: ServiceAuthoringFeatureDefinition[] = []
  for (const key of keys) {
    const definition = definitions[key]
    if (!isRecord(definition)) continue
    const type = definition.type
    if (typeof type !== "string") continue
    const valueKind = FEATURE_VALUE_KIND_BY_TYPE[type]
    if (valueKind === undefined) continue
    const label = readLabel(definition.labels, locale)
    if (label === null) continue

    let options: readonly ServiceAuthoringOption[] = Object.freeze([])
    if (valueKind === "single" || valueKind === "multi") {
      const resolved = readFeatureOptions(key, definition.options, locale)
      if (resolved === null) continue
      options = resolved
    }

    projected.push(Object.freeze({ key, label, valueKind, options }))
  }
  return Object.freeze(projected)
}

function projectExtras(
  keys: readonly string[],
  definitions: Readonly<Record<string, UnknownRecord>>,
  locale: ServiceGigContentLocale
): readonly ServiceAuthoringExtraDefinition[] {
  const projected: ServiceAuthoringExtraDefinition[] = []
  for (const key of keys) {
    const definition = definitions[key]
    if (!isRecord(definition)) continue
    const label = readLabel(definition.labels, locale)
    if (label === null) continue
    projected.push(
      Object.freeze({
        key,
        label,
        isFastDelivery: definition.isFastDelivery === true,
      })
    )
  }
  return Object.freeze(projected)
}

function projectServiceType(
  spec: unknown,
  groups: readonly UnknownRecord[],
  locale: ServiceGigContentLocale
): ServiceAuthoringServiceType {
  const absent: ServiceAuthoringServiceType = Object.freeze({
    required: false,
    groupKey: null,
    groupLabel: null,
    values: Object.freeze([]),
  })
  if (!isRecord(spec)) return absent
  const required = spec.required === true
  const groupKey = typeof spec.groupKey === "string" ? spec.groupKey : null
  if (groupKey === null) return absent
  const group = groups.find((entry) => entry.key === groupKey)
  if (!isRecord(group)) return absent
  const groupLabel = readLabel(group.labels, locale)
  const values = readOptions(group.localizedValues, locale, "value")
  if (groupLabel === null || values.length === 0) return absent
  return Object.freeze({ required, groupKey, groupLabel, values })
}

function projectSkills(
  taxonomy: ServiceTaxonomyReleaseArtifact,
  categoryKey: string,
  locale: ServiceGigContentLocale
): readonly ServiceAuthoringOption[] {
  const options: ServiceAuthoringOption[] = []
  for (const skill of taxonomy.data.skills) {
    if (!skill.isActive || skill.status !== PUBLISHED_RELEASE_STATUS) continue
    if (!skill.categoryKeys.includes(categoryKey)) continue
    const label = readLabel(skill.labels, locale)
    if (label === null) continue
    options.push(Object.freeze({ value: skill.id, label }))
  }
  options.sort((left, right) => left.label.localeCompare(right.label, locale))
  return Object.freeze(options)
}

/**
 * Resolves the complete governed option set for exactly one leaf category.
 * Returns `null` when the key is not a published selectable leaf with a spec.
 */
export function resolveServiceAuthoringCategorySpec(
  taxonomyReleaseId: string,
  gigSchemaReleaseId: string,
  categoryKey: string,
  locale: ServiceGigContentLocale
): ServiceAuthoringCategorySpec | null {
  const { taxonomy, gigSchema } = resolveArtifacts(
    taxonomyReleaseId,
    gigSchemaReleaseId
  )

  const category = taxonomy.data.categories.find(
    (entry) => entry.key === categoryKey
  )
  if (
    !category ||
    !category.selectable ||
    !category.isLeaf ||
    category.status !== PUBLISHED_RELEASE_STATUS
  ) {
    return null
  }
  const categoryLabel = readLabel(category.labels, locale)
  if (categoryLabel === null) return null

  const spec = gigSchema.data.categorySpecs[categoryKey]
  if (!spec) return null

  const pricingModeDefault = PACKAGE_MODES.find(
    (mode) => mode === spec.pricingModeDefault
  )
  if (pricingModeDefault === undefined) return null

  const byKey: CategoryIndex = new Map(
    taxonomy.data.categories.map((entry) => [entry.key, entry])
  )
  const groupLabel = resolveRootLabel(byKey, category.parentKey, locale)

  const metadataDefinitions = gigSchema.data.metadataFields
  const metadata = Object.freeze([
    ...projectMetadata(
      spec.metadata.required,
      true,
      metadataDefinitions,
      locale
    ),
    ...projectMetadata(
      spec.metadata.optional,
      false,
      metadataDefinitions,
      locale
    ),
  ])

  return Object.freeze({
    categoryKey,
    categoryLabel,
    groupLabel,
    pricingModeDefault,
    serviceType: projectServiceType(
      spec.serviceType,
      gigSchema.data.serviceTypeGroups,
      locale
    ),
    metadata,
    featureRows: projectFeatureRows(
      spec.featureRows,
      gigSchema.data.featureRows,
      locale
    ),
    extras: projectExtras(spec.allowedExtras, gigSchema.data.extras, locale),
    skills: projectSkills(taxonomy, categoryKey, locale),
  })
}

/**
 * Builds the initial catalog payload for a draft: the full selectable category
 * index plus the resolved spec for the draft's current category, if any.
 */
export function resolveServiceAuthoringCatalog(
  input: Readonly<{
    taxonomyReleaseId: string
    gigSchemaReleaseId: string
    categoryKey: string | null
    locale: ServiceGigContentLocale
  }>
): ServiceAuthoringCatalog {
  return Object.freeze({
    locale: input.locale,
    categories: listServiceAuthoringCategories(
      input.taxonomyReleaseId,
      input.locale
    ),
    category:
      input.categoryKey === null
        ? null
        : resolveServiceAuthoringCategorySpec(
            input.taxonomyReleaseId,
            input.gigSchemaReleaseId,
            input.categoryKey,
            input.locale
          ),
  })
}
