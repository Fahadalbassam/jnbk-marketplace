import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import { compareUnicodeCodePoints } from "@/lib/domain/services/gigs/normalization"
import {
  normalizeIdentifier,
  normalizeIdentifierArray,
  normalizeText,
  readBoolean,
  readDataArray,
  readRecord,
  readSafeInteger,
} from "@/lib/domain/services/gigs/snapshot-validation"
import type {
  ResolvedBuyerRequirementDefinition,
  ResolvedMetadataDefinition,
  ResolvedPackageFeatureDefinition,
  ResolvedServiceGigSchemaPresentation,
  ResolvedServiceGigSchemaSnapshot,
  ResolvedServiceGigValidationContext,
  ServiceGigStableLabel,
} from "@/lib/domain/services/gigs/types"

const metadataTypes = new Set([
  "boolean",
  "number",
  "string",
  "single-select",
  "multi-select",
  "string-list",
  "text",
  "textarea",
  "files",
])
const packageFeatureTypes = new Set([
  "boolean",
  "number",
  "single-select",
  "multi-select",
])
const MAX_SCHEMA_LABEL_CODE_POINTS = 500
const MAX_CATEGORY_BREADCRUMB_ITEMS = 32

type PresentationSource = Readonly<{
  categoryKey: string
  allowedSkills: readonly string[]
  metadataDefinitions: readonly ResolvedMetadataDefinition[]
  serviceType: Readonly<{
    required: boolean
    groupKey?: string
    allowedValues: readonly string[]
  }>
  packageFeatures: readonly ResolvedPackageFeatureDefinition[]
  allowedExtras: readonly Readonly<{ key: string; allowZeroEffect: boolean }>[]
  buyerRequirements: readonly ResolvedBuyerRequirementDefinition[]
}>

function normalizeStableLabel(
  value: unknown,
  label: string
): ServiceGigStableLabel {
  const data = readRecord(value, ["key", "labels"], [], label)
  const labels = readRecord(data.labels, ["en", "ar"], [], `${label}.labels`)
  return {
    key: normalizeIdentifier(data.key, `${label}.key`),
    labels: {
      en: normalizeText(
        labels.en,
        "single-line",
        1,
        MAX_SCHEMA_LABEL_CODE_POINTS,
        `${label}.labels.en`
      ),
      ar: normalizeText(
        labels.ar,
        "single-line",
        1,
        MAX_SCHEMA_LABEL_CODE_POINTS,
        `${label}.labels.ar`
      ),
    },
  }
}

function normalizeLabelCoverage(
  value: unknown,
  expectedKeys: readonly string[],
  label: string
): readonly ServiceGigStableLabel[] {
  const entries = readDataArray(value, label).map((entry, index) =>
    normalizeStableLabel(entry, `${label}.${index}`)
  )
  if (entries.length !== expectedKeys.length) {
    throw new TypeError(`${label} does not cover the resolved identities`)
  }
  const byKey = new Map<string, ServiceGigStableLabel>()
  for (const entry of entries) {
    if (byKey.has(entry.key)) {
      throw new TypeError(`${label} contains a duplicate label identity`)
    }
    byKey.set(entry.key, entry)
  }
  if (expectedKeys.some((key) => !byKey.has(key))) {
    throw new TypeError(`${label} does not cover the resolved identities`)
  }
  return expectedKeys.map((key) => byKey.get(key) as ServiceGigStableLabel)
}

function normalizeBreadcrumb(
  value: unknown,
  categoryKey: string
): readonly ServiceGigStableLabel[] {
  const entries = readDataArray(value, "Presentation category breadcrumb")
  if (entries.length === 0 || entries.length > MAX_CATEGORY_BREADCRUMB_ITEMS) {
    throw new TypeError("Presentation category breadcrumb is invalid")
  }
  const normalized = entries.map((entry, index) =>
    normalizeStableLabel(entry, `Presentation category breadcrumb.${index}`)
  )
  if (
    new Set(normalized.map((entry) => entry.key)).size !== normalized.length ||
    normalized.at(-1)?.key !== categoryKey
  ) {
    throw new TypeError("Presentation category breadcrumb is inconsistent")
  }
  return normalized
}

function normalizeCategory(
  value: unknown
): ResolvedServiceGigValidationContext["category"] {
  const data = readRecord(
    value,
    ["key", "domain", "nodeType", "selectable", "active"],
    [],
    "Schema category"
  )
  if (
    data.domain !== "services" ||
    data.nodeType !== "leaf" ||
    data.selectable !== true
  ) {
    throw new TypeError("Schema category is invalid")
  }
  return {
    key: normalizeIdentifier(data.key, "Schema category.key"),
    domain: "services",
    nodeType: "leaf",
    selectable: true,
    active: readBoolean(data.active, "Schema category.active"),
  }
}

function normalizeConstraints(
  value: unknown
): ResolvedMetadataDefinition["constraints"] {
  const data = readRecord(
    value,
    [],
    [
      "min",
      "max",
      "step",
      "integerOnly",
      "maxSelections",
      "allowOtherText",
      "otherTextMaxLen",
      "maxLength",
      "minLength",
    ],
    "Metadata constraints"
  )
  const output: Record<string, boolean | number> = {}
  for (const key of [
    "min",
    "max",
    "step",
    "maxSelections",
    "otherTextMaxLen",
    "maxLength",
    "minLength",
  ] as const) {
    if (data[key] !== undefined) {
      const numeric = readSafeInteger(data[key], `Metadata constraints.${key}`)
      if (numeric < 0 || (key === "step" && numeric < 1)) {
        throw new TypeError(`Metadata constraints.${key} is invalid`)
      }
      output[key] = numeric
    }
  }
  for (const key of ["integerOnly", "allowOtherText"] as const) {
    if (data[key] !== undefined) {
      output[key] = readBoolean(data[key], `Metadata constraints.${key}`)
    }
  }
  if (
    typeof output.min === "number" &&
    typeof output.max === "number" &&
    output.min > output.max
  ) {
    throw new TypeError("Metadata constraints min/max are invalid")
  }
  if (
    typeof output.minLength === "number" &&
    typeof output.maxLength === "number" &&
    output.minLength > output.maxLength
  ) {
    throw new TypeError("Metadata constraints length bounds are invalid")
  }
  return output as ResolvedMetadataDefinition["constraints"]
}

function normalizeMetadataDefinitions(
  value: unknown
): readonly ResolvedMetadataDefinition[] {
  const entries = readDataArray(value, "Metadata definitions").map(
    (entry, index) => {
      const data = readRecord(
        entry,
        ["key", "type", "required", "clientWritable", "options", "constraints"],
        [],
        `Metadata definitions.${index}`
      )
      if (typeof data.type !== "string" || !metadataTypes.has(data.type)) {
        throw new TypeError(`Metadata definitions.${index}.type is invalid`)
      }
      return {
        key: normalizeIdentifier(data.key, `Metadata definitions.${index}.key`),
        type: data.type as ResolvedMetadataDefinition["type"],
        required: readBoolean(
          data.required,
          `Metadata definitions.${index}.required`
        ),
        clientWritable: readBoolean(
          data.clientWritable,
          `Metadata definitions.${index}.clientWritable`
        ),
        options: normalizeIdentifierArray(
          data.options,
          `Metadata definitions.${index}.options`,
          { preserveOrder: true, maximum: 100 }
        ),
        constraints: normalizeConstraints(data.constraints),
      } satisfies ResolvedMetadataDefinition
    }
  )
  if (new Set(entries.map((entry) => entry.key)).size !== entries.length) {
    throw new TypeError("Metadata definitions contain duplicate keys")
  }
  return entries
}

function normalizeServiceType(
  value: unknown
): ResolvedServiceGigValidationContext["serviceType"] {
  const data = readRecord(
    value,
    ["required", "allowedValues"],
    ["groupKey"],
    "Service type contract"
  )
  const required = readBoolean(data.required, "Service type contract.required")
  const allowedValues = normalizeIdentifierArray(
    data.allowedValues,
    "Service type contract.allowedValues",
    { maximum: 100 }
  )
  const groupKey =
    data.groupKey === undefined
      ? undefined
      : normalizeIdentifier(data.groupKey, "Service type contract.groupKey")
  if (
    (groupKey === undefined && allowedValues.length > 0) ||
    (required && groupKey === undefined)
  ) {
    throw new TypeError("Service type contract is inconsistent")
  }
  return {
    required,
    ...(groupKey === undefined ? {} : { groupKey }),
    allowedValues,
  }
}

function normalizePackageFeatureDefinitions(
  value: unknown
): readonly ResolvedPackageFeatureDefinition[] {
  const entries = readDataArray(value, "Package feature definitions").map(
    (entry, index) => {
      const data = readRecord(
        entry,
        ["key", "type", "required", "options"],
        ["min", "max", "integerOnly"],
        `Package feature definitions.${index}`
      )
      if (
        typeof data.type !== "string" ||
        !packageFeatureTypes.has(data.type)
      ) {
        throw new TypeError(
          `Package feature definitions.${index}.type is invalid`
        )
      }
      const min =
        data.min === undefined
          ? undefined
          : readSafeInteger(
              data.min,
              `Package feature definitions.${index}.min`
            )
      const max =
        data.max === undefined
          ? undefined
          : readSafeInteger(
              data.max,
              `Package feature definitions.${index}.max`
            )
      if (min !== undefined && max !== undefined && min > max) {
        throw new TypeError(
          `Package feature definitions.${index} has invalid bounds`
        )
      }
      return {
        key: normalizeIdentifier(
          data.key,
          `Package feature definitions.${index}.key`
        ),
        type: data.type as ResolvedPackageFeatureDefinition["type"],
        required: readBoolean(
          data.required,
          `Package feature definitions.${index}.required`
        ),
        options: normalizeIdentifierArray(
          data.options,
          `Package feature definitions.${index}.options`,
          { preserveOrder: true, maximum: 100 }
        ),
        ...(min === undefined ? {} : { min }),
        ...(max === undefined ? {} : { max }),
        ...(data.integerOnly === undefined
          ? {}
          : {
              integerOnly: readBoolean(
                data.integerOnly,
                `Package feature definitions.${index}.integerOnly`
              ),
            }),
      } satisfies ResolvedPackageFeatureDefinition
    }
  )
  if (new Set(entries.map((entry) => entry.key)).size !== entries.length) {
    throw new TypeError("Package feature definitions contain duplicate keys")
  }
  return entries
}

function normalizeAllowedExtras(
  value: unknown
): readonly Readonly<{ key: string; allowZeroEffect: boolean }>[] {
  const entries = readDataArray(value, "Allowed extras").map((entry, index) => {
    const data = readRecord(
      entry,
      ["key", "allowZeroEffect"],
      [],
      `Allowed extras.${index}`
    )
    return {
      key: normalizeIdentifier(data.key, `Allowed extras.${index}.key`),
      allowZeroEffect: readBoolean(
        data.allowZeroEffect,
        `Allowed extras.${index}.allowZeroEffect`
      ),
    }
  })
  if (new Set(entries.map((entry) => entry.key)).size !== entries.length) {
    throw new TypeError("Allowed extras contain duplicate keys")
  }
  return entries
}

function normalizeBuyerRequirements(
  value: unknown
): readonly ResolvedBuyerRequirementDefinition[] {
  const entries = readDataArray(value, "Buyer requirement definitions").map(
    (entry, index) => {
      const data = readRecord(
        entry,
        ["key", "required"],
        [],
        `Buyer requirement definitions.${index}`
      )
      return {
        key: normalizeIdentifier(
          data.key,
          `Buyer requirement definitions.${index}.key`
        ),
        required: readBoolean(
          data.required,
          `Buyer requirement definitions.${index}.required`
        ),
      }
    }
  )
  if (new Set(entries.map((entry) => entry.key)).size !== entries.length) {
    throw new TypeError("Buyer requirement definitions contain duplicate keys")
  }
  return entries
}

function normalizeContextSkills(value: unknown): readonly Readonly<{
  id: string
  active: boolean
  categoryKeys: readonly string[]
}>[] {
  const entries = readDataArray(value, "Skills").map((entry, index) => {
    const data = readRecord(
      entry,
      ["id", "active", "categoryKeys"],
      [],
      `Skills.${index}`
    )
    return {
      id: normalizeIdentifier(data.id, `Skills.${index}.id`),
      active: readBoolean(data.active, `Skills.${index}.active`),
      categoryKeys: normalizeIdentifierArray(
        data.categoryKeys,
        `Skills.${index}.categoryKeys`,
        {
          preserveOrder: true,
          maximum: 100,
        }
      ),
    }
  })
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length) {
    throw new TypeError("Skills contain duplicate IDs")
  }
  return entries
}

function normalizePresentation(
  value: unknown,
  source: PresentationSource
): ResolvedServiceGigSchemaPresentation {
  const data = readRecord(
    value,
    [
      "categoryBreadcrumb",
      "skills",
      "metadataFields",
      "metadataOptions",
      "serviceTypeGroup",
      "serviceTypeValues",
      "packageFeatures",
      "extras",
      "buyerRequirements",
    ],
    [],
    "Schema presentation"
  )
  const metadataFieldKeys = source.metadataDefinitions.map(
    (definition) => definition.key
  )
  const metadataDefinitionsWithOptions = source.metadataDefinitions.filter(
    (definition) => definition.options.length > 0
  )
  const metadataOptionEntries = readDataArray(
    data.metadataOptions,
    "Schema presentation.metadataOptions"
  )
  if (metadataOptionEntries.length !== metadataDefinitionsWithOptions.length) {
    throw new TypeError(
      "Schema presentation metadata option coverage is invalid"
    )
  }
  const metadataOptionsByField = new Map<
    string,
    readonly ServiceGigStableLabel[]
  >()
  for (const [index, entry] of metadataOptionEntries.entries()) {
    const optionEntry = readRecord(
      entry,
      ["fieldKey", "options"],
      [],
      `Schema presentation.metadataOptions.${index}`
    )
    const fieldKey = normalizeIdentifier(
      optionEntry.fieldKey,
      `Schema presentation.metadataOptions.${index}.fieldKey`
    )
    const definition = metadataDefinitionsWithOptions.find(
      (candidate) => candidate.key === fieldKey
    )
    if (!definition || metadataOptionsByField.has(fieldKey)) {
      throw new TypeError(
        "Schema presentation metadata option coverage is invalid"
      )
    }
    metadataOptionsByField.set(
      fieldKey,
      normalizeLabelCoverage(
        optionEntry.options,
        definition.options,
        `Schema presentation.metadataOptions.${index}.options`
      )
    )
  }
  if (
    metadataDefinitionsWithOptions.some(
      (definition) => !metadataOptionsByField.has(definition.key)
    )
  ) {
    throw new TypeError(
      "Schema presentation metadata option coverage is invalid"
    )
  }

  const groupKey = source.serviceType.groupKey
  if (
    (groupKey === undefined && data.serviceTypeGroup !== null) ||
    (groupKey !== undefined && data.serviceTypeGroup === null)
  ) {
    throw new TypeError("Schema presentation service type group is invalid")
  }
  const serviceTypeGroup =
    groupKey === undefined
      ? null
      : normalizeStableLabel(
          data.serviceTypeGroup,
          "Schema presentation.serviceTypeGroup"
        )
  if (serviceTypeGroup !== null && serviceTypeGroup.key !== groupKey) {
    throw new TypeError("Schema presentation service type group is invalid")
  }

  return {
    categoryBreadcrumb: normalizeBreadcrumb(
      data.categoryBreadcrumb,
      source.categoryKey
    ),
    skills: normalizeLabelCoverage(
      data.skills,
      source.allowedSkills,
      "Schema presentation.skills"
    ),
    metadataFields: normalizeLabelCoverage(
      data.metadataFields,
      metadataFieldKeys,
      "Schema presentation.metadataFields"
    ),
    metadataOptions: metadataDefinitionsWithOptions.map((definition) => ({
      fieldKey: definition.key,
      options: metadataOptionsByField.get(
        definition.key
      ) as readonly ServiceGigStableLabel[],
    })),
    serviceTypeGroup,
    serviceTypeValues: normalizeLabelCoverage(
      data.serviceTypeValues,
      source.serviceType.allowedValues,
      "Schema presentation.serviceTypeValues"
    ),
    packageFeatures: normalizeLabelCoverage(
      data.packageFeatures,
      source.packageFeatures.map((definition) => definition.key),
      "Schema presentation.packageFeatures"
    ),
    extras: normalizeLabelCoverage(
      data.extras,
      source.allowedExtras.map((definition) => definition.key),
      "Schema presentation.extras"
    ),
    buyerRequirements: normalizeLabelCoverage(
      data.buyerRequirements,
      source.buyerRequirements.map((definition) => definition.key),
      "Schema presentation.buyerRequirements"
    ),
  }
}

export function normalizeSelectedSkills(
  value: unknown,
  allowedSkills: readonly string[],
  label: string
): readonly string[] {
  const selected = normalizeIdentifierArray(value, label, { maximum: 20 })
  if (selected.some((skill) => !allowedSkills.includes(skill))) {
    throw new TypeError(
      `${label} contains a skill outside the resolved contract`
    )
  }
  return selected
}

export function createResolvedServiceGigSchemaSnapshot(
  context: ResolvedServiceGigValidationContext,
  selectedSkillIds: readonly string[],
  presentation: ResolvedServiceGigSchemaPresentation
): ResolvedServiceGigSchemaSnapshot {
  const sourceInput = cloneAndDeepFreeze({
    context,
    selectedSkillIds,
    presentation,
  })
  const resolvedContext = sourceInput.context
  const category = normalizeCategory(resolvedContext.category)
  const skills = normalizeContextSkills(resolvedContext.skills)
  const allowedSkills = skills
    .filter(
      (skill) => skill.active && skill.categoryKeys.includes(category.key)
    )
    .map((skill) => skill.id)
    .sort(compareUnicodeCodePoints)
  if (allowedSkills.length === 0) {
    throw new TypeError("Resolved schema snapshot requires allowed skills")
  }
  const selectedSkills = normalizeSelectedSkills(
    sourceInput.selectedSkillIds,
    allowedSkills,
    "Selected skills"
  )
  const metadataDefinitions = normalizeMetadataDefinitions(
    resolvedContext.metadataDefinitions
  )
  const serviceType = normalizeServiceType(resolvedContext.serviceType)
  const packageFeatures = normalizePackageFeatureDefinitions(
    resolvedContext.packageFeatures
  )
  const allowedExtras = normalizeAllowedExtras(resolvedContext.allowedExtras)
  const buyerRequirements = normalizeBuyerRequirements(
    resolvedContext.buyerRequirements
  )
  if (resolvedContext.pricingPolicyVersion === null) {
    throw new TypeError("Pricing policy is required for a schema snapshot")
  }
  const pricingPolicyVersion = normalizeIdentifier(
    resolvedContext.pricingPolicyVersion,
    "Pricing policy version"
  )
  const source: PresentationSource = {
    categoryKey: category.key,
    allowedSkills,
    metadataDefinitions,
    serviceType,
    packageFeatures,
    allowedExtras,
    buyerRequirements,
  }
  return cloneAndDeepFreeze({
    category,
    allowedSkills,
    selectedSkills,
    metadataDefinitions,
    serviceType,
    packageFeatures,
    allowedExtras,
    buyerRequirements,
    pricingPolicyVersion,
    presentation: normalizePresentation(sourceInput.presentation, source),
  })
}

export function normalizeSchemaSnapshot(
  value: unknown
): ResolvedServiceGigSchemaSnapshot {
  const data = readRecord(
    value,
    [
      "category",
      "allowedSkills",
      "selectedSkills",
      "metadataDefinitions",
      "serviceType",
      "packageFeatures",
      "allowedExtras",
      "buyerRequirements",
      "pricingPolicyVersion",
      "presentation",
    ],
    [],
    "Resolved schema snapshot"
  )
  const category = normalizeCategory(data.category)
  const allowedSkills = normalizeIdentifierArray(
    data.allowedSkills,
    "Resolved schema snapshot.allowedSkills",
    { maximum: 20 }
  )
  const selectedSkills = normalizeSelectedSkills(
    data.selectedSkills,
    allowedSkills,
    "Resolved schema snapshot.selectedSkills"
  )
  const metadataDefinitions = normalizeMetadataDefinitions(
    data.metadataDefinitions
  )
  const serviceType = normalizeServiceType(data.serviceType)
  const packageFeatures = normalizePackageFeatureDefinitions(
    data.packageFeatures
  )
  const allowedExtras = normalizeAllowedExtras(data.allowedExtras)
  const buyerRequirements = normalizeBuyerRequirements(data.buyerRequirements)
  const pricingPolicyVersion = normalizeIdentifier(
    data.pricingPolicyVersion,
    "Resolved schema snapshot.pricingPolicyVersion"
  )
  const source: PresentationSource = {
    categoryKey: category.key,
    allowedSkills,
    metadataDefinitions,
    serviceType,
    packageFeatures,
    allowedExtras,
    buyerRequirements,
  }
  return {
    category,
    allowedSkills,
    selectedSkills,
    metadataDefinitions,
    serviceType,
    packageFeatures,
    allowedExtras,
    buyerRequirements,
    pricingPolicyVersion,
    presentation: normalizePresentation(data.presentation, source),
  }
}
