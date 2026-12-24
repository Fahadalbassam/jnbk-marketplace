import {
  validateAvailabilityTaxonomyPairing,
} from "@/lib/taxonomy/data/launch-availability-artifact-validation"
import type { ServiceLaunchAvailabilityEntry } from "@/lib/taxonomy/data/launch-availability-validation"
import { ServiceReleaseManifestError } from "@/lib/taxonomy/data/service-release-manifest-validation"
import type {
  ServiceBriefData,
  ServiceGigData,
  ServiceTaxonomyData,
} from "@/lib/taxonomy/data/service-release-types"
import { composeServiceMetadataKeys } from "@/lib/taxonomy/service-metadata-composition"
import type { ServiceCategorySpec, TaxonomyCategory } from "@/lib/taxonomy/types"
import { categoryIndex } from "@/lib/taxonomy/tree"

function fail(code: string, message: string): never {
  throw new ServiceReleaseManifestError(`${code}: ${message}`)
}

function asRecord(
  value: unknown
): Readonly<Record<string, unknown>> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : undefined
}

function normalizeCategoryKey(key: string): string {
  return key.trim().toLowerCase()
}

function assertLocalizedLabels(
  labels: unknown,
  context: string
): void {
  const record = asRecord(labels)
  const en = typeof record?.en === "string" ? record.en.trim() : ""
  const ar = typeof record?.ar === "string" ? record.ar.trim() : ""
  if (!en || !ar) {
    fail("BLANK_LOCALIZED_LABELS", context)
  }
}

function assertOptionalLocalizedLabels(
  labels: unknown,
  context: string
): void {
  if (labels === undefined || labels === null) {
    return
  }
  assertLocalizedLabels(labels, context)
}

function assertOptionalLocalizedStructure(
  labels: unknown,
  context: string
): void {
  if (labels === undefined || labels === null) {
    return
  }
  const record = asRecord(labels)
  if (
    !record ||
    typeof record.en !== "string" ||
    typeof record.ar !== "string"
  ) {
    fail("BRIEF_INVALID_LOCALIZED_HELP", context)
  }
}

function validateFiniteNonNegative(
  value: unknown,
  context: string
): void {
  if (value === undefined) {
    return
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    fail("INVALID_SORT_ORDER", context)
  }
}

const APPROVED_METADATA_TYPES = new Set([
  "text",
  "textarea",
  "number",
  "boolean",
  "single-select",
  "multi-select",
  "multiselect",
  "select",
  "file",
  "date",
])

const APPROVED_FEATURE_TYPES = new Set([
  "text",
  "number",
  "boolean",
  "single-select",
  "multi-select",
])

const APPROVED_BRIEF_INPUT_TYPES = new Set([
  "text",
  "textarea",
  "single-select",
  "multi-select",
  "file",
  "bullets",
  "links",
])

function normalizeMetadataType(type: unknown): string {
  if (type === "multiselect") {
    return "multi-select"
  }
  if (type === "select") {
    return "single-select"
  }
  return typeof type === "string" ? type : ""
}

function validateMetadataType(
  definition: Readonly<Record<string, unknown>>,
  key: string,
  source: string
): void {
  const type = normalizeMetadataType(definition.type)
  if (!type || !APPROVED_METADATA_TYPES.has(type)) {
    fail("UNKNOWN_METADATA_TYPE", `${source}:${key}:${type}`)
  }
}

function validateMetadataConstraints(
  definition: Readonly<Record<string, unknown>>,
  key: string
): void {
  const nested = asRecord(definition.constraints)
  const min = nested?.min ?? definition.min
  const max = nested?.max ?? definition.max
  const step = nested?.step ?? definition.step
  const maxSelections = nested?.maxSelections ?? definition.maxSelections

  for (const [label, value] of [
    ["min", min],
    ["max", max],
    ["step", step],
    ["maxSelections", maxSelections],
  ] as const) {
    if (value === undefined) {
      continue
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
      fail("INVALID_METADATA_CONSTRAINT", `${key}:${label}`)
    }
  }

  if (
    typeof min === "number" &&
    typeof max === "number" &&
    Number.isFinite(min) &&
    Number.isFinite(max) &&
    min > max
  ) {
    fail("INVALID_METADATA_CONSTRAINT", `${key}:min>max`)
  }

  if (
    typeof maxSelections === "number" &&
    Number.isFinite(maxSelections) &&
    maxSelections < 0
  ) {
    fail("INVALID_METADATA_CONSTRAINT", `${key}:maxSelections`)
  }

  if (
    typeof step === "number" &&
    Number.isFinite(step) &&
    step <= 0
  ) {
    fail("INVALID_METADATA_CONSTRAINT", `${key}:step`)
  }
}

function validateOptionStructure(
  option: unknown,
  context: string
): string {
  if (typeof option === "string" || typeof option === "number") {
    return String(option)
  }
  const record = asRecord(option)
  if (!record) {
    fail("MALFORMED_OPTION", context)
  }
  const value = record.value ?? record.key
  if (typeof value !== "string" && typeof value !== "number") {
    fail("MALFORMED_OPTION", context)
  }
  return String(value)
}

function validateOptionSet(
  optionsKey: string,
  options: readonly unknown[]
): void {
  const values = new Set<string>()
  for (const option of options) {
    const value = validateOptionStructure(option, `${optionsKey}:${String(option)}`)
    if (values.has(value)) {
      fail("DUPLICATE_OPTION_VALUE", `${optionsKey}:${value}`)
    }
    values.add(value)
  }
}

function validateMetadataDefinition(
  key: string,
  definition: unknown,
  source: string,
  gig: ServiceGigData
): void {
  const record = asRecord(definition)
  if (!record) {
    fail("INVALID_METADATA_DEFINITION", `${source}:${key}`)
  }

  validateMetadataType(record, key, source)
  if (source === "metadataFields") {
    assertLocalizedLabels(record.labels, `${source}:${key}`)
  }

  const optionsKey = record.optionsKey
  if (typeof optionsKey === "string") {
    const optionSet = gig.optionSets[optionsKey]
    if (!Array.isArray(optionSet)) {
      fail("UNKNOWN_OPTION_SET", `${key}:${optionsKey}`)
    } else {
      validateOptionSet(optionsKey, optionSet)
    }
  }

  const inlineOptions = record.options
  if (Array.isArray(inlineOptions)) {
    validateOptionSet(`${key}:inline`, inlineOptions)
  }

  const localizedOptions = record.localizedOptions
  if (Array.isArray(localizedOptions)) {
    validateOptionSet(`${key}:localized`, localizedOptions)
  }

  validateMetadataConstraints(record, key)
}

function validateFeatureRowDefinition(
  key: string,
  definition: unknown
): void {
  const record = asRecord(definition)
  if (!record) {
    fail("INVALID_FEATURE_ROW", key)
  }
  if (record.key !== key) {
    fail("FEATURE_ROW_KEY_MISMATCH", key)
  }
  const type = String(record.type ?? "")
  if (!APPROVED_FEATURE_TYPES.has(type)) {
    fail("INVALID_FEATURE_ROW_TYPE", `${key}:${type}`)
  }
  assertLocalizedLabels(record.labels, key)
}

function validateExtraDefinition(key: string, definition: unknown): void {
  const record = asRecord(definition)
  if (!record) {
    fail("INVALID_EXTRA", key)
  }
  if (record.key !== key) {
    fail("EXTRA_KEY_MISMATCH", key)
  }
  assertLocalizedLabels(record.labels, key)
}

function validateServiceTypeGroup(
  group: unknown,
  seenGroupKeys: Set<string>
): void {
  const record = asRecord(group)
  if (!record || typeof record.key !== "string" || !record.key.trim()) {
    fail("INVALID_SERVICE_TYPE_GROUP", "service type group key is invalid")
  }
  const groupKey = record.key
  if (seenGroupKeys.has(groupKey)) {
    fail("DUPLICATE_SERVICE_TYPE_GROUP", groupKey)
  }
  seenGroupKeys.add(groupKey)
  assertLocalizedLabels(record.labels, groupKey)

  const values = Array.isArray(record.values) ? record.values : []
  const valueKeys = new Set<string>()
  for (const value of values) {
    if (typeof value === "string") {
      if (valueKeys.has(value)) {
        fail("DUPLICATE_SERVICE_TYPE_VALUE", `${groupKey}:${value}`)
      }
      valueKeys.add(value)
      continue
    }

    const valueRecord = asRecord(value)
    const valueKey =
      typeof valueRecord?.key === "string" ? valueRecord.key : undefined
    if (!valueKey) {
      fail("INVALID_SERVICE_TYPE_VALUE", groupKey)
    }
    if (valueKeys.has(valueKey)) {
      fail("DUPLICATE_SERVICE_TYPE_VALUE", `${groupKey}:${valueKey}`)
    }
    valueKeys.add(valueKey)
    assertOptionalLocalizedLabels(valueRecord?.labels, `${groupKey}:${valueKey}`)
  }

  const localizedValues = Array.isArray(record.localizedValues)
    ? record.localizedValues
    : []
  const localizedValueKeys = new Set<string>()
  for (const localizedValue of localizedValues) {
    const localizedRecord = asRecord(localizedValue)
    const value =
      typeof localizedRecord?.value === "string"
        ? localizedRecord.value
        : undefined
    if (!value) {
      fail("INVALID_SERVICE_TYPE_LOCALIZED_VALUE", groupKey)
    }
    if (localizedValueKeys.has(value)) {
      fail("DUPLICATE_SERVICE_TYPE_LOCALIZED_VALUE", `${groupKey}:${value}`)
    }
    localizedValueKeys.add(value)
    assertLocalizedLabels(localizedRecord?.labels, `${groupKey}:${value}`)
    if (!valueKeys.has(value)) {
      fail("UNKNOWN_SERVICE_TYPE_LOCALIZED_VALUE", `${groupKey}:${value}`)
    }
  }
}

function validateDefinitionRegistry(gig: ServiceGigData): Map<string, string> {
  const metadataDefinitions = new Map<
    string,
    Readonly<{ source: string; definition: Readonly<Record<string, unknown>> }>
  >()

  for (const [source, definitions] of [
    ["metadataFields", gig.metadataFields],
    ["presetFieldDefinitions", gig.presetFieldDefinitions],
  ] as const) {
    for (const [key, definition] of Object.entries(definitions)) {
      validateMetadataDefinition(key, definition, source, gig)

      const record = asRecord(definition)
      if (!record) {
        continue
      }

      const existing = metadataDefinitions.get(key)
      if (!existing) {
        metadataDefinitions.set(key, { source, definition: record })
        continue
      }

      const leftType = normalizeMetadataType(existing.definition.type)
      const rightType = normalizeMetadataType(record.type)
      if (leftType !== rightType) {
        fail("PRESET_DEFINITION_TYPE_CONFLICT", key)
      }

      fail("OVERLAPPING_METADATA_DEFINITION", key)
    }
  }

  return new Map(
    [...metadataDefinitions.entries()].map(([key, entry]) => [key, entry.source])
  )
}

export function validateServiceTaxonomyTreeSemantics(
  categories: readonly TaxonomyCategory[]
): void {
  if (!Array.isArray(categories)) {
    fail("TAXONOMY_INVALID_CATEGORIES", "categories must be an array")
  }

  const keys = new Set<string>()
  const normalizedKeys = new Set<string>()
  const categoryByKey = new Map<string, TaxonomyCategory>()
  const childrenByParent = new Map<string, string[]>()

  for (const category of categories) {
    if (category === null || typeof category !== "object" || Array.isArray(category)) {
      fail("TAXONOMY_INVALID_CATEGORY", "category must be an object")
    }
    if (typeof category.key !== "string" || !category.key.trim()) {
      fail("TAXONOMY_BLANK_CATEGORY_KEY", "category key is blank")
    }

    const normalizedKey = normalizeCategoryKey(category.key)
    if (normalizedKeys.has(normalizedKey)) {
      fail("DUPLICATE_NORMALIZED_CATEGORY_KEY", category.key)
    }
    normalizedKeys.add(normalizedKey)

    if (keys.has(category.key)) {
      fail("DUPLICATE_CATEGORY_KEY", category.key)
    }
    keys.add(category.key)
    categoryByKey.set(category.key, category)
    assertLocalizedLabels(category.labels, category.key)
    validateFiniteNonNegative(category.sort, `${category.key}:sort`)
    validateFiniteNonNegative(category.order, `${category.key}:order`)

    if (category.parentKey) {
      const siblings = childrenByParent.get(category.parentKey) ?? []
      siblings.push(category.key)
      childrenByParent.set(category.parentKey, siblings)
    }
  }

  const roots = categories.filter((category) => category.parentKey === null)
  if (roots.length === 0) {
    fail("TAXONOMY_NO_ROOT", "taxonomy has no root categories")
  }

  for (const category of categories) {
    if (category.parentKey !== null && !keys.has(category.parentKey)) {
      fail("UNKNOWN_PARENT", category.key)
    }

    const children = childrenByParent.get(category.key) ?? []
    if (category.isLeaf && children.length > 0) {
      fail("LEAF_HAS_CHILDREN", category.key)
    }
    if (!category.isLeaf && children.length === 0) {
      fail("NONLEAF_WITHOUT_CHILDREN", category.key)
    }

    let depth = 0
    let current: TaxonomyCategory | undefined = category
    const visited = new Set<string>()
    while (current?.parentKey) {
      if (visited.has(current.key)) {
        fail("CATEGORY_CYCLE", category.key)
      }
      visited.add(current.key)
      depth += 1
      current = categoryByKey.get(current.parentKey)
      if (!current) {
        fail("UNKNOWN_PARENT", category.key)
      }
    }
    if (category.depth !== depth) {
      fail("CATEGORY_DEPTH_MISMATCH", `${category.key}:${category.depth}:${depth}`)
    }

    if (category.parentKey === null) {
      if (category.depth !== 0) {
        fail("ROOT_DEPTH_MISMATCH", category.key)
      }
      if (category.nodeType !== "root") {
        fail("ROOT_NODE_TYPE_MISMATCH", category.key)
      }
    } else {
      if (category.nodeType === "root") {
        fail("NON_ROOT_NODE_TYPE_ROOT", category.key)
      }
    }

    if (category.isLeaf && category.nodeType !== "leaf") {
      fail("LEAF_NODE_TYPE_MISMATCH", category.key)
    }
    if (!category.isLeaf && category.nodeType === "leaf") {
      fail("NONLEAF_NODE_TYPE_MISMATCH", category.key)
    }
    if (!category.isLeaf && category.nodeType !== "group" && category.parentKey !== null) {
      fail("BRANCH_NODE_TYPE_MISMATCH", category.key)
    }
    if (!category.isLeaf && category.selectable) {
      fail("NONLEAF_SELECTABLE", category.key)
    }
  }

  const reachable = new Set<string>()
  const stack = roots.map((root) => root.key)
  while (stack.length > 0) {
    const key = stack.pop()
    if (!key || reachable.has(key)) {
      continue
    }
    reachable.add(key)
    for (const child of categories) {
      if (child.parentKey === key) {
        stack.push(child.key)
      }
    }
  }

  for (const category of categories) {
    if (!reachable.has(category.key)) {
      fail("UNREACHABLE_CATEGORY", category.key)
    }
  }
}

export function validateServiceTaxonomySkillSemantics(
  taxonomy: ServiceTaxonomyData
): void {
  const categoryByKey = categoryIndex(taxonomy.categories)
  const skillIds = new Set<string>()
  const slugs = new Set<string>()

  if (!Array.isArray(taxonomy.skills)) {
    fail("TAXONOMY_INVALID_SKILLS", "skills must be an array")
  }

  for (const skill of taxonomy.skills) {
    if (typeof skill.id !== "string" || !skill.id.trim()) {
      fail("SKILL_BLANK_ID", "skill id is blank")
    }
    if (skillIds.has(skill.id)) {
      fail("DUPLICATE_SKILL_ID", skill.id)
    }
    skillIds.add(skill.id)

    if (typeof skill.slug !== "string" || !skill.slug.trim()) {
      fail("SKILL_BLANK_SLUG", skill.id)
    }
    if (slugs.has(skill.slug)) {
      fail("DUPLICATE_SKILL_SLUG", skill.slug)
    }
    slugs.add(skill.slug)

    assertLocalizedLabels(skill.labels, skill.id)

    for (const categoryKey of skill.categoryKeys) {
      if (!categoryByKey.has(categoryKey)) {
        fail("SKILL_CATEGORY_UNKNOWN", `${skill.id}:${categoryKey}`)
      }
    }
  }

  for (const skill of taxonomy.skills) {
    const related = skill.related ?? []
    const seenRelated = new Set<string>()
    for (const relatedRef of related) {
      if (relatedRef === skill.id || relatedRef === skill.slug) {
        fail("SKILL_RELATED_SELF", skill.id)
      }
      if (seenRelated.has(relatedRef)) {
        fail("DUPLICATE_SKILL_RELATED", `${skill.id}:${relatedRef}`)
      }
      seenRelated.add(relatedRef)
      if (!skillIds.has(relatedRef) && !slugs.has(relatedRef)) {
        fail("SKILL_RELATED_UNKNOWN", `${skill.id}:${relatedRef}`)
      }
    }
  }
}

function validateBriefFieldSemantics(
  leafKey: string,
  fields: readonly Readonly<Record<string, unknown>>[]
): void {
  const fieldKeys = new Set<string>()
  const sectionKeys = new Set<string>()

  for (const field of fields) {
    const fieldRecord = asRecord(field)
    if (!fieldRecord) {
      fail("INVALID_BRIEF_FIELD", leafKey)
    }

    const fieldKey = String(fieldRecord.key ?? fieldRecord.sectionKey ?? "")
    if (!fieldKey.trim()) {
      fail("BRIEF_BLANK_FIELD_KEY", leafKey)
    }
    if (fieldKeys.has(fieldKey)) {
      fail("DUPLICATE_BRIEF_FIELD_KEY", `${leafKey}:${fieldKey}`)
    }
    fieldKeys.add(fieldKey)

    if (typeof fieldRecord.required !== "boolean") {
      fail("BRIEF_REQUIRED_NOT_BOOLEAN", `${leafKey}:${fieldKey}`)
    }

    const inputType = String(fieldRecord.inputType ?? fieldRecord.type ?? "")
    if (!APPROVED_BRIEF_INPUT_TYPES.has(inputType)) {
      fail("BRIEF_INVALID_INPUT_TYPE", `${leafKey}:${fieldKey}:${inputType}`)
    }

    assertLocalizedLabels(fieldRecord.labels, `${leafKey}:${fieldKey}`)
    assertOptionalLocalizedStructure(
      fieldRecord.helpTextLocalized,
      `${leafKey}:${fieldKey}:help`
    )

    const sectionKey = String(fieldRecord.sectionKey ?? "")
    if (sectionKey) {
      if (sectionKeys.has(sectionKey)) {
        fail("DUPLICATE_BRIEF_SECTION_KEY", `${leafKey}:${sectionKey}`)
      }
      sectionKeys.add(sectionKey)
    }

    if (fieldRecord.step !== undefined) {
      if (
        typeof fieldRecord.step !== "number" ||
        !Number.isSafeInteger(fieldRecord.step) ||
        fieldRecord.step < 0
      ) {
        fail("BRIEF_INVALID_STEP", `${leafKey}:${fieldKey}`)
      }
    }
  }
}

function validateBriefConditionalReferences(
  brief: ServiceBriefData
): void {
  for (const [targetKey, condition] of Object.entries(brief.conditionalFields)) {
    if (typeof condition !== "string" || !condition.trim()) {
      fail("BRIEF_INVALID_CONDITIONAL", targetKey)
    }

    const separatorIndex = condition.indexOf("=")
    if (separatorIndex <= 0 || separatorIndex === condition.length - 1) {
      fail("BRIEF_INVALID_CONDITIONAL_REFERENCE", targetKey)
    }

    const referenceField = condition.slice(0, separatorIndex).trim()
    const referenceValue = condition.slice(separatorIndex + 1).trim()
    if (!referenceField || !referenceValue) {
      fail("BRIEF_INVALID_CONDITIONAL_REFERENCE", targetKey)
    }
  }
}

export function validateServiceGigBriefSemantics(input: {
  taxonomy: ServiceTaxonomyData
  gig: ServiceGigData
  brief: ServiceBriefData
}): void {
  const { taxonomy, gig, brief } = input
  const leaves = taxonomy.categories.filter((category) => category.isLeaf)
  const leafKeys = new Set(leaves.map((leaf) => leaf.key))
  const categoryByKey = categoryIndex(taxonomy.categories)
  const compositionSource = Object.freeze({
    categoryByKey,
    categoryDefaultKeys: gig.categoryDefaultKeys,
    subcategoryAugmentKeys: gig.subcategoryAugmentKeys,
  })

  const definitionRegistry = validateDefinitionRegistry(gig)

  for (const [key, definition] of Object.entries(gig.featureRows)) {
    validateFeatureRowDefinition(key, definition)
  }
  for (const [key, definition] of Object.entries(gig.extras)) {
    validateExtraDefinition(key, definition)
  }

  const groupKeys = new Set<string>()
  for (const group of gig.serviceTypeGroups) {
    validateServiceTypeGroup(group, groupKeys)
  }

  for (const leaf of leaves) {
    const spec = gig.categorySpecs[leaf.key]
    if (!spec) {
      fail("MISSING_GIG_CATEGORY_SPEC", leaf.key)
    }

    const composedKeys = composeServiceMetadataKeys(leaf.key, spec, compositionSource)
    for (const composed of composedKeys) {
      if (!definitionRegistry.has(composed.key)) {
        fail("UNRESOLVED_COMPOSED_METADATA_KEY", `${leaf.key}:${composed.key}`)
      }
    }

    const categorySpec = spec as ServiceCategorySpec
    for (const featureKey of categorySpec.featureRows) {
      if (!gig.featureRows[featureKey]) {
        fail("UNKNOWN_FEATURE_ROW", `${leaf.key}:${featureKey}`)
      }
    }
    for (const extraKey of categorySpec.allowedExtras) {
      if (!gig.extras[extraKey]) {
        fail("UNKNOWN_EXTRA", `${leaf.key}:${extraKey}`)
      }
    }

    const serviceType = asRecord(categorySpec.serviceType)
    if (serviceType?.required === true) {
      const groupKey = serviceType.groupKey
      if (typeof groupKey !== "string" || !groupKeys.has(groupKey)) {
        fail("UNKNOWN_SERVICE_TYPE_GROUP", leaf.key)
      }
      const group = gig.serviceTypeGroups.find((item) => asRecord(item)?.key === groupKey)
      const groupRecord = asRecord(group)
      const rawValues = Array.isArray(groupRecord?.values) ? groupRecord.values : []
      const groupValues = rawValues.flatMap((item) =>
        typeof item === "string"
          ? [item]
          : typeof asRecord(item)?.key === "string"
            ? [asRecord(item)!.key as string]
            : []
      )
      const allowedValues = Array.isArray(serviceType.allowedValues)
        ? serviceType.allowedValues
        : groupValues
      for (const value of allowedValues) {
        if (typeof value !== "string" || !groupValues.includes(value)) {
          fail("UNKNOWN_SERVICE_TYPE_VALUE", `${leaf.key}:${value}`)
        }
      }
    }

    const briefFields = brief.categoryBriefSpecs[leaf.key]
    if (!briefFields) {
      fail("MISSING_BRIEF_CATEGORY_SPEC", leaf.key)
    }
    if (!Array.isArray(briefFields)) {
      fail("BRIEF_FIELDS_NOT_ARRAY", leaf.key)
    }
  }

  for (const leaf of leaves) {
    const briefFields = brief.categoryBriefSpecs[leaf.key]
    if (!Array.isArray(briefFields)) {
      continue
    }
    validateBriefFieldSemantics(leaf.key, briefFields)
  }
  validateBriefConditionalReferences(brief)

  for (const categoryKey of Object.keys(gig.categorySpecs)) {
    if (!leafKeys.has(categoryKey)) {
      fail("ORPHAN_GIG_CATEGORY_SPEC", categoryKey)
    }
  }
  for (const categoryKey of Object.keys(brief.categoryBriefSpecs)) {
    if (!leafKeys.has(categoryKey)) {
      fail("ORPHAN_BRIEF_CATEGORY_SPEC", categoryKey)
    }
  }
}

export function validateServiceReleaseBundleSemantics(input: {
  taxonomy: ServiceTaxonomyData
  gig: ServiceGigData
  brief: ServiceBriefData
  availability: Readonly<{ entries: readonly ServiceLaunchAvailabilityEntry[] }>
}): void {
  validateServiceTaxonomyTreeSemantics(input.taxonomy.categories)
  validateServiceTaxonomySkillSemantics(input.taxonomy)
  validateServiceGigBriefSemantics(input)
  validateAvailabilityTaxonomyPairing({
    taxonomyLeafKeys: input.taxonomy.categories
      .filter((category) => category.isLeaf)
      .map((category) => category.key),
    availability: input.availability,
  })
}
