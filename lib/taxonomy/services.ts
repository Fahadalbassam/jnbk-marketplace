import type { Locale } from "@/lib/i18n/locales"
import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import {
  assertSelectableForNewGig,
  evaluateLaunchAvailability,
  getAvailabilityEntryForCategory,
} from "@/lib/taxonomy/data/launch-availability-evaluation"
import type { ServiceReleaseSet } from "@/lib/taxonomy/data/service-release-set-resolver"
import { resolveServiceReleaseSet } from "@/lib/taxonomy/data/service-release-set-resolver"
import type {
  ServiceGigData,
  ServiceTaxonomyData,
} from "@/lib/taxonomy/data/service-release-types"
import { assertTrustedReviewRuntime, resolveTrustedRuntimeEnvironment } from "@/lib/taxonomy/runtime-access"
import { composeServiceMetadataKeys } from "@/lib/taxonomy/service-metadata-composition"
import {
  buildBreadcrumb,
  categoryIndex,
  categoryToDisplay,
} from "@/lib/taxonomy/tree"
import type {
  LocalizedText,
  ResolvedReleaseRef,
  ResolvedServiceMetadataConstraints,
  ServiceBriefDefinition,
  ResolvedServiceMetadataField,
  ResolvedServiceMetadataOption,
  ResolvedServiceMetadataType,
  ServiceGigWizardDefinition,
  TaxonomyAccessMode,
  ResolvedServiceType,
} from "@/lib/taxonomy/types"

type RawRecord = Readonly<Record<string, unknown>>
type MetadataDefinitionSource = "metadataFields" | "presetFieldDefinitions"

type MetadataDefinitionRegistryEntry = Readonly<{
  definition: RawRecord
  source: MetadataDefinitionSource
}>

type ServiceSchemaContext = Readonly<{
  releaseSet: ServiceReleaseSet
  metadataRegistry: ReadonlyMap<string, MetadataDefinitionRegistryEntry>
  categoryByKey: ReturnType<typeof categoryIndex>
  compositionSource: Readonly<{
    categoryByKey: ReturnType<typeof categoryIndex>
    categoryDefaultKeys: ServiceGigData["categoryDefaultKeys"]
    subcategoryAugmentKeys: ServiceGigData["subcategoryAugmentKeys"]
  }>
}>

const schemaContextByBundleId = new Map<string, ServiceSchemaContext>()

function asRecord(value: unknown): RawRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as RawRecord)
    : undefined
}

function normalizedLabels(
  value: unknown,
  fallback: string
): Readonly<{ labels: LocalizedText; usedFallback: boolean }> {
  const record = asRecord(value)
  const rawLabels = asRecord(record?.labels)
  const en = typeof rawLabels?.en === "string" ? rawLabels.en.trim() : ""
  const ar = typeof rawLabels?.ar === "string" ? rawLabels.ar.trim() : ""
  const english = en || fallback
  return {
    labels: Object.freeze({ en: english, ar: ar || english }),
    usedFallback: !en || !ar,
  }
}

function localizedLabel(
  value: RawRecord,
  locale: Locale,
  fallback: string
): string {
  return normalizedLabels(value, fallback).labels[locale]
}

function normalizeMetadataType(
  type: unknown,
  key: string
): ResolvedServiceMetadataType {
  if (type === "multiselect") {
    return "multi-select"
  }
  if (type === "select") {
    return "single-select"
  }
  if (
    type === "boolean" ||
    type === "number" ||
    type === "single-select" ||
    type === "multi-select" ||
    type === "string-list" ||
    type === "text" ||
    type === "textarea" ||
    type === "files"
  ) {
    return type
  }
  throw new Error(`Unsupported service metadata type ${key}`)
}

function buildMetadataDefinitionRegistry(
  gigData: ServiceGigData
): ReadonlyMap<string, MetadataDefinitionRegistryEntry> {
  const registry = new Map<string, MetadataDefinitionRegistryEntry>()
  const sources: readonly Readonly<{
    name: MetadataDefinitionSource
    definitions: Readonly<Record<string, RawRecord>>
  }>[] = [
    { name: "metadataFields", definitions: gigData.metadataFields },
    {
      name: "presetFieldDefinitions",
      definitions: gigData.presetFieldDefinitions,
    },
  ]

  for (const source of sources) {
    for (const [key, definition] of Object.entries(source.definitions)) {
      if (registry.has(key)) {
        throw new Error(`Duplicate service metadata definition ${key}`)
      }
      registry.set(key, { definition, source: source.name })
    }
  }

  return registry
}

function createServiceSchemaContext(releaseSet: ServiceReleaseSet): ServiceSchemaContext {
  const categoryByKey = categoryIndex(releaseSet.taxonomy.categories)
  return Object.freeze({
    releaseSet,
    metadataRegistry: buildMetadataDefinitionRegistry(releaseSet.gig),
    categoryByKey,
    compositionSource: Object.freeze({
      categoryByKey,
      categoryDefaultKeys: releaseSet.gig.categoryDefaultKeys,
      subcategoryAugmentKeys: releaseSet.gig.subcategoryAugmentKeys,
    }),
  })
}

function getServiceSchemaContext(accessMode: TaxonomyAccessMode): ServiceSchemaContext {
  const releaseSet = resolveServiceReleaseSet(accessMode)
  const cacheKey = releaseSet.releaseIds.bundle
  const existing = schemaContextByBundleId.get(cacheKey)
  if (existing && existing.releaseSet === releaseSet) {
    return existing
  }
  const context = createServiceSchemaContext(releaseSet)
  schemaContextByBundleId.set(cacheKey, context)
  return context
}

const constraintKeys = [
  "min",
  "max",
  "step",
  "integerOnly",
  "maxSelections",
  "allowOtherText",
  "otherTextMaxLen",
  "maxLength",
  "minLength",
] as const

type ConstraintKey = (typeof constraintKeys)[number]

function metadataDefinitionForKey(
  context: ServiceSchemaContext,
  key: string
): MetadataDefinitionRegistryEntry {
  const entry = context.metadataRegistry.get(key)
  if (!entry) {
    throw new Error(`Unknown service metadata field ${key}`)
  }
  return entry
}

function normalizeMetadataConstraints(
  definition: RawRecord,
  key: string
): ResolvedServiceMetadataConstraints {
  const nested = asRecord(definition.constraints)
  const normalized: {
    min?: number
    max?: number
    step?: number
    integerOnly?: boolean
    maxSelections?: number
    allowOtherText?: boolean
    otherTextMaxLen?: number
    maxLength?: number
    minLength?: number
  } = {}

  for (const constraintKey of constraintKeys) {
    const value = nested?.[constraintKey] ?? definition[constraintKey]
    if (value === undefined) continue

    const numericKey: readonly ConstraintKey[] = [
      "min",
      "max",
      "step",
      "maxSelections",
      "otherTextMaxLen",
      "maxLength",
      "minLength",
    ]
    if (numericKey.includes(constraintKey)) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(
          `Invalid service metadata constraint ${key}.${constraintKey}`
        )
      }
      Object.assign(normalized, { [constraintKey]: value })
      continue
    }

    if (typeof value !== "boolean") {
      throw new Error(
        `Invalid service metadata constraint ${key}.${constraintKey}`
      )
    }
    Object.assign(normalized, { [constraintKey]: value })
  }

  return Object.freeze(normalized)
}

function metadataOptionRecords(
  gigData: ServiceGigData,
  definition: RawRecord,
  key: string
): readonly RawRecord[] {
  const localized = definition.localizedOptions
  if (Array.isArray(localized) && localized.length > 0) {
    return localized.flatMap((option) => {
      const record = asRecord(option)
      return record ? [record] : []
    })
  }

  const options = definition.options
  if (Array.isArray(options) && options.length > 0) {
    return options.map((option) => ({ value: option }))
  }

  const optionsKey = definition.optionsKey
  if (typeof optionsKey === "string") {
    const optionSet = gigData.optionSets[optionsKey]
    if (!Array.isArray(optionSet)) {
      throw new Error(`Unknown service metadata option set ${key}`)
    }
    return optionSet
  }

  return []
}

function normalizeMetadataOptions(
  gigData: ServiceGigData,
  definition: RawRecord,
  key: string,
  locale: Locale
): readonly ResolvedServiceMetadataOption[] {
  return Object.freeze(
    metadataOptionRecords(gigData, definition, key).map((option) => {
      const rawValue = option.value ?? option.key
      if (typeof rawValue !== "string" && typeof rawValue !== "number") {
        throw new Error(`Invalid service metadata option ${key}`)
      }
      const value = String(rawValue)
      const labels = normalizedLabels(option, value).labels
      return Object.freeze({
        value,
        labels,
        label: labels[locale],
      })
    })
  )
}

function resolveMetadataField(
  context: ServiceSchemaContext,
  key: string,
  required: boolean,
  locale: Locale
): ResolvedServiceMetadataField {
  const { definition } = metadataDefinitionForKey(context, key)
  const labels = normalizedLabels(definition, key)
  return Object.freeze({
    key,
    type: normalizeMetadataType(definition.type, key),
    labels: labels.labels,
    label: labels.labels[locale],
    required,
    options: normalizeMetadataOptions(
      context.releaseSet.gig,
      definition,
      key,
      locale
    ),
    constraints: normalizeMetadataConstraints(definition, key),
    translationReviewRequired:
      Boolean(definition.translationReviewRequired) || labels.usedFallback,
  })
}

function stringArray(value: unknown, context: string): readonly string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`Invalid service taxonomy values ${context}`)
  }
  return value
}

function normalizeServiceType(
  gigData: ServiceGigData,
  value: unknown,
  locale: Locale
): ResolvedServiceType {
  const raw = asRecord(value)
  if (!raw || raw.required !== true) {
    return Object.freeze({ required: false })
  }

  const groupKey = raw.groupKey
  if (typeof groupKey !== "string") {
    throw new Error("Missing required service type group")
  }
  const group = gigData.serviceTypeGroups.find(
    (candidate) => candidate.key === groupKey
  )
  if (!group) {
    throw new Error(`Unknown service type group ${groupKey}`)
  }

  const groupValues = stringArray(group.values, `${groupKey}.values`)
  const allowedValues = Array.isArray(raw.allowedValues)
    ? stringArray(raw.allowedValues, `${groupKey}.allowedValues`)
    : groupValues
  if (allowedValues.some((item) => !groupValues.includes(item))) {
    throw new Error(`Unknown service type value in ${groupKey}`)
  }

  const localizedValues = Array.isArray(group.localizedValues)
    ? group.localizedValues.flatMap((item) => {
        const record = asRecord(item)
        return record ? [record] : []
      })
    : []
  const allowedValuesLocalized = allowedValues.map((valueKey) => {
    const localized = localizedValues.find((item) => item.value === valueKey)
    if (!localized) {
      throw new Error(
        `Unknown localized service type value ${groupKey}.${valueKey}`
      )
    }
    const labels = normalizedLabels(localized, valueKey).labels
    return Object.freeze({
      value: valueKey,
      labels,
      label: labels[locale],
    })
  })
  const groupLabels = normalizedLabels(group, groupKey).labels

  return Object.freeze({
    required: true,
    groupKey,
    groupLabels,
    groupLabel: groupLabels[locale],
    allowedValues: Object.freeze([...allowedValues]),
    allowedValuesLocalized: Object.freeze(allowedValuesLocalized),
  })
}

function resolvedReleaseRef(release: {
  id: string
  version: string
  status: string
}): ResolvedReleaseRef {
  return Object.freeze({
    id: release.id,
    version: release.version,
    status: release.status as ResolvedReleaseRef["status"],
  })
}

function assertLeafCategory(
  taxonomyData: ServiceTaxonomyData,
  categoryKey: string,
  requireTaxonomySelectable: boolean
) {
  const category = categoryIndex(taxonomyData.categories).get(categoryKey)
  if (!category || !category.isLeaf) {
    throw new Error(`Service category is not a leaf: ${categoryKey}`)
  }
  if (requireTaxonomySelectable && !category.selectable) {
    throw new Error(`Service category is not selectable: ${categoryKey}`)
  }
  return category
}

function buildServiceGigWizardDefinition(
  categoryKey: string,
  locale: Locale,
  context: ServiceSchemaContext,
  options: Readonly<{
    requireTaxonomySelectable: boolean
    requireAvailabilityForNewGig: boolean
  }>
): ServiceGigWizardDefinition {
  const { releaseSet } = context
  const { taxonomy: taxonomyData, gig: gigData, availability } = releaseSet

  const category = assertLeafCategory(
    taxonomyData,
    categoryKey,
    options.requireTaxonomySelectable
  )
  const availabilityEntry = getAvailabilityEntryForCategory(
    availability.entries,
    categoryKey
  )
  if (options.requireAvailabilityForNewGig) {
    assertSelectableForNewGig(availabilityEntry, categoryKey)
  }

  const spec = gigData.categorySpecs[categoryKey]
  if (!spec) {
    throw new Error(`Missing service category specification: ${categoryKey}`)
  }

  const metadataFields = composeServiceMetadataKeys(
    categoryKey,
    spec,
    context.compositionSource
  ).map(({ key, required }) =>
    resolveMetadataField(context, key, required, locale)
  )

  const featureRows = spec.featureRows.map((key) => {
    const raw = gigData.featureRows[key]
    if (!raw) {
      throw new Error(`Unknown service feature row ${key} in ${categoryKey}`)
    }
    return {
      key,
      label: localizedLabel(raw, locale, key),
      type: String(raw.type ?? "text"),
      translationReviewRequired: Boolean(raw.translationReviewRequired),
    }
  })

  const allowedExtras = Object.freeze(
    spec.allowedExtras.map((key) => {
      const raw = gigData.extras[key]
      if (!raw) {
        throw new Error(`Unknown service extra ${key} in ${categoryKey}`)
      }
      return Object.freeze({
        key,
        label: localizedLabel(raw, locale, key),
        translationReviewRequired: Boolean(raw.translationReviewRequired),
      })
    })
  )

  const reviewWarnings: string[] = []
  if (
    featureRows.some((item) => item.translationReviewRequired) ||
    allowedExtras.some((item) => item.translationReviewRequired)
  ) {
    reviewWarnings.push(
      "Some package feature or extra labels require bilingual editorial review."
    )
  }

  return {
    taxonomyRelease: resolvedReleaseRef(taxonomyData.release),
    gigSchemaRelease: resolvedReleaseRef(gigData.release),
    category: categoryToDisplay(category, locale),
    breadcrumb: buildBreadcrumb(
      taxonomyData.categories,
      categoryKey,
      locale
    ),
    pricingModeDefault: spec.pricingModeDefault,
    metadataFields,
    featureRows,
    allowedExtras,
    serviceType: normalizeServiceType(gigData, spec.serviceType, locale),
    reviewWarnings,
  }
}

export function resolveServiceGigWizard(
  categoryKey: string,
  locale: Locale,
  accessMode: TaxonomyAccessMode = "published-only"
): ServiceGigWizardDefinition {
  const runtimeEnvironment = resolveTrustedRuntimeEnvironment()
  const context = getServiceSchemaContext(accessMode)
  const { releaseSet } = context
  const { taxonomy: taxonomyData, gig: gigData } = releaseSet

  assertReleaseAvailable(taxonomyData.release, accessMode, runtimeEnvironment)
  assertReleaseAvailable(gigData.release, accessMode, runtimeEnvironment)

  return buildServiceGigWizardDefinition(categoryKey, locale, context, {
    requireTaxonomySelectable: true,
    requireAvailabilityForNewGig: true,
  })
}

export function resolveServiceGigWizardForReviewInspection(
  categoryKey: string,
  locale: Locale
): ServiceGigWizardDefinition {
  assertTrustedReviewRuntime()
  const runtimeEnvironment = resolveTrustedRuntimeEnvironment()
  const context = getServiceSchemaContext("candidate-review")
  const { taxonomy: taxonomyData, gig: gigData } = context.releaseSet

  assertReleaseAvailable(
    taxonomyData.release,
    "candidate-review",
    runtimeEnvironment
  )
  assertReleaseAvailable(gigData.release, "candidate-review", runtimeEnvironment)

  return buildServiceGigWizardDefinition(categoryKey, locale, context, {
    requireTaxonomySelectable: false,
    requireAvailabilityForNewGig: false,
  })
}

export function inspectServiceCategoryForReview(
  categoryKey: string,
  locale: Locale
): Readonly<{
  taxonomyRelease: ResolvedReleaseRef
  availabilityRelease: ResolvedReleaseRef
  category: ReturnType<typeof categoryToDisplay>
  availability: ReturnType<typeof evaluateLaunchAvailability>
}> {
  assertTrustedReviewRuntime()
  const context = getServiceSchemaContext("candidate-review")
  const { taxonomy: taxonomyData, availability } = context.releaseSet
  const category = assertLeafCategory(taxonomyData, categoryKey, false)
  const availabilityEntry = getAvailabilityEntryForCategory(
    availability.entries,
    categoryKey
  )

  return Object.freeze({
    taxonomyRelease: resolvedReleaseRef(taxonomyData.release),
    availabilityRelease: resolvedReleaseRef(availability.release),
    category: categoryToDisplay(category, locale),
    availability: evaluateLaunchAvailability(
      availabilityEntry,
      "review-inspection"
    ),
  })
}

export function resolveServiceBrief(
  categoryKey: string,
  locale: Locale,
  accessMode: TaxonomyAccessMode = "published-only"
): ServiceBriefDefinition {
  const runtimeEnvironment = resolveTrustedRuntimeEnvironment()
  const context = getServiceSchemaContext(accessMode)
  const { taxonomy: taxonomyData, brief: briefData, availability } =
    context.releaseSet

  assertReleaseAvailable(taxonomyData.release, accessMode, runtimeEnvironment)
  assertReleaseAvailable(briefData.release, accessMode, runtimeEnvironment)

  const category = assertLeafCategory(taxonomyData, categoryKey, true)
  const availabilityEntry = getAvailabilityEntryForCategory(
    availability.entries,
    categoryKey
  )
  assertSelectableForNewGig(availabilityEntry, categoryKey)

  const rawFields = briefData.categoryBriefSpecs[categoryKey]
  if (!rawFields) {
    throw new Error(`Missing service brief specification: ${categoryKey}`)
  }

  const fields = Object.freeze(
    rawFields.map((raw) => {
      const labels = raw.labels as { en?: string; ar?: string } | undefined
      const help = raw.helpTextLocalized as
        { en?: string; ar?: string } | undefined
      return Object.freeze({
        sectionKey: String(raw.sectionKey),
        inputType: String(raw.inputType),
        required: Boolean(raw.required),
        step: Number(raw.step),
        label:
          labels?.[locale]?.trim() ||
          labels?.en?.trim() ||
          String(raw.sectionKey),
        helpText: help?.[locale]?.trim() || help?.en?.trim() || "",
        translationReviewRequired: Boolean(raw.translationReviewRequired),
      })
    })
  )

  return {
    taxonomyRelease: resolvedReleaseRef(taxonomyData.release),
    briefSchemaRelease: resolvedReleaseRef(briefData.release),
    category: categoryToDisplay(category, locale),
    fields,
    reviewWarnings: fields.some((field) => field.translationReviewRequired)
      ? [
          "Arabic brief labels and help remain owner/editorial-review pending before public release.",
        ]
      : [],
  }
}

export { searchServiceSkills } from "@/lib/taxonomy/service-skill-search"
