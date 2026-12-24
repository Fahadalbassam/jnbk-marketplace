import { Buffer } from "node:buffer"

import { composeServiceMetadataKeys } from "@/lib/taxonomy/service-metadata-composition"
import {
  SERVICE_VNX1_C_EXPANSION_ID,
  SERVICE_VNX1_C_EXPANSION_VERSION,
  SERVICE_VNX1_C_GIG_ID,
  SERVICE_VNX1_C_GIG_SCHEMA,
  SERVICE_VNX1_C_GIG_VERSION,
  type ServiceVnx1CExpansionAuthority,
  type ServiceVnx1CGigCandidate,
  type ServiceVnx1CPackageContract,
} from "@/lib/taxonomy/data/service-vnx1-c-types"
import {
  ServiceVnx1CValidationError,
  validateServiceVnx1CExpansionAuthority,
  type ServiceVnx1CExpansionValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-validation"

type JsonRecord = Record<string, unknown>

export type ServiceVnx1CGigValidationSources = Readonly<{
  expansion: unknown
  expansionSources: ServiceVnx1CExpansionValidationSources
  actualExpansionSha256: string
}>

const MAX_ARTIFACT_BYTES = 10_000_000
const MAX_STRING_LENGTH = 10_000
const MAX_ARRAY_LENGTH = 20_000
const MAX_OPTIONS_PER_DEFINITION = 100
const CURATION_ARTIFACT_ROOT = ["data", "taxonomy", "services", "curation"].join(
  "/"
)

const PIN_EXPECTATIONS = Object.freeze({
  structureCandidate: {
    id: "service-taxonomy-vnext-structure-candidate-2026-08-06-2",
    version: "0.2.0-candidate.2",
    artifactPath:
      "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
    sha256: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
    actualShaKey: "structure",
    sourceKey: "structure",
  },
  b2bVocabularyCandidate: {
    id: "service-vocabularies-vnext-semantic-candidate-2026-08-09-2",
    version: "0.2.0-candidate.2",
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json`,
    sha256: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
    actualShaKey: "vocabulary",
    sourceKey: "vocabulary",
  },
  b2bMigrationCandidate: {
    id: "service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2",
    version: "0.2.0-candidate.2",
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json`,
    sha256: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
    actualShaKey: "migration",
    sourceKey: "migration",
  },
  leafExpansionAuthority: {
    id: SERVICE_VNX1_C_EXPANSION_ID,
    version: SERVICE_VNX1_C_EXPANSION_VERSION,
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json`,
    sha256: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
    actualShaKey: "expansion",
    sourceKey: "expansion",
  },
  legacyGigSchema: {
    id: "service-gig-schema-legacy-candidate-2026-08-01",
    version: "0.1.0-candidate.2",
    artifactPath:
      "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
    sha256: "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
    actualShaKey: "legacyGig",
    sourceKey: "legacyGig",
  },
} as const)

const NEW_ROOT_DEFAULTS = Object.freeze({
  "admin-customer-support": [
    "primary-language",
    "deliverable-formats",
    "region-focus",
  ],
  "architecture-engineering": [
    "design-style",
    "deliverable-formats",
    "region-focus",
  ],
  "finance-accounting": ["industry", "region-focus", "deliverable-formats"],
  "local-services": ["region-focus", "service-area-mode"],
  photography: ["deliverable-formats", "region-focus", "location-mode"],
} as const)

const FORBIDDEN_ACTIVE_FIELD_KEYS = new Set([
  "email",
  "email-address",
  "phone",
  "phone-number",
  "whatsapp",
  "contact",
  "contact-details",
  "contact-info",
  "payment",
  "payment-method",
  "paypal",
  "iban",
  "bank-account",
  "card-number",
  "crypto-wallet",
  "exact-address",
  "street-address",
  "password",
  "secret",
  "api-key",
  "private-key",
  "access-token",
  "storage-key",
  "raw-storage-key",
  "r2-key",
  "bucket",
  "signed-url",
  "upload-url",
  "raw-body",
  "raw-payload",
])

function reject(message: string): never {
  throw new ServiceVnx1CValidationError(message)
}

function record(value: unknown, context: string): JsonRecord {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    reject(`${context}: expected object`)
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    reject(`${context}: unsafe object prototype`)
  }
  return value as JsonRecord
}

function array(value: unknown, context: string): unknown[] {
  if (!Array.isArray(value)) reject(`${context}: expected array`)
  if (value.length > MAX_ARRAY_LENGTH) reject(`${context}: array is oversized`)
  return value
}

function nonEmptyString(value: unknown, context: string): string {
  if (typeof value !== "string" || value.length === 0) {
    reject(`${context}: expected non-empty string`)
  }
  if (value.length > MAX_STRING_LENGTH) reject(`${context}: string is oversized`)
  return value
}

function allowedKeys(
  value: JsonRecord,
  keys: readonly string[],
  context: string
): void {
  const allowed = new Set(keys)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) reject(`${context}: unknown key ${key}`)
  }
}

function validateValueSafety(
  value: unknown,
  context = "gigCandidate",
  depth = 0
): void {
  if (depth > 40) reject(`${context}: object depth exceeds 40`)
  if (typeof value === "string") {
    if (value.length > MAX_STRING_LENGTH) reject(`${context}: string is oversized`)
    return
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) reject(`${context}: number must be finite`)
    return
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY_LENGTH) reject(`${context}: array is oversized`)
    value.forEach((item, index) =>
      validateValueSafety(item, `${context}[${index}]`, depth + 1)
    )
    return
  }
  if (value === null || typeof value !== "object") return
  const object = record(value, context)
  for (const [key, child] of Object.entries(object)) {
    if (
      key === "__proto__" ||
      key === "prototype" ||
      key === "constructor" ||
      key.startsWith("$")
    ) {
      reject(`${context}: unsafe dynamic key ${key}`)
    }
    validateValueSafety(child, `${context}.${key}`, depth + 1)
  }
}

function validateDynamicMapKeys(
  value: JsonRecord,
  context: string,
  options: Readonly<{ allowDots?: boolean }> = {}
): void {
  for (const key of Object.keys(value)) {
    if (
      key === "__proto__" ||
      key === "prototype" ||
      key === "constructor" ||
      key.startsWith("$") ||
      (!options.allowDots && key.includes("."))
    ) {
      reject(`${context}: unsafe dynamic key ${key}`)
    }
  }
}

function exactJson(actual: unknown, expected: unknown, context: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    reject(`${context}: exact deterministic projection mismatch`)
  }
}

function stringArray(value: unknown, context: string): string[] {
  const values = array(value, context).map((item, index) =>
    nonEmptyString(item, `${context}[${index}]`)
  )
  if (new Set(values).size !== values.length) reject(`${context}: duplicate key`)
  return values
}

function validateLabels(value: unknown, context: string): void {
  const labelSet = record(value, context)
  allowedKeys(labelSet, ["en", "ar"], context)
  for (const locale of ["en", "ar"] as const) {
    const label = nonEmptyString(labelSet[locale], `${context}.${locale}`)
    if (/[<>]/.test(label) || /(?:javascript|data)\s*:/i.test(label)) {
      reject(`${context}.${locale}: HTML or executable label content is forbidden`)
    }
  }
}

function validateAllLabelNodes(value: unknown, context: string): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      validateAllLabelNodes(item, `${context}[${index}]`)
    )
    return
  }
  if (value === null || typeof value !== "object") return
  const object = record(value, context)
  for (const [key, child] of Object.entries(object)) {
    if (key === "labels") validateLabels(child, `${context}.labels`)
    else validateAllLabelNodes(child, `${context}.${key}`)
  }
}

function sourceRecord(sources: ServiceVnx1CGigValidationSources, key: string): JsonRecord {
  if (key === "expansion") return record(sources.expansion, "expansion")
  const source = sources.expansionSources[
    key as keyof Omit<ServiceVnx1CExpansionValidationSources, "actualSha256">
  ]
  return record(source, key)
}

function validatePins(
  candidate: JsonRecord,
  sources: ServiceVnx1CGigValidationSources
): void {
  const pins = record(candidate.pinnedAuthorities, "pinnedAuthorities")
  allowedKeys(pins, Object.keys(PIN_EXPECTATIONS), "pinnedAuthorities")

  for (const [pinKey, expected] of Object.entries(PIN_EXPECTATIONS)) {
    const context = `pinnedAuthorities.${pinKey}`
    const pin = record(pins[pinKey], context)
    allowedKeys(pin, ["id", "version", "artifactPath", "sha256"], context)
    exactJson(
      pin,
      {
        id: expected.id,
        version: expected.version,
        artifactPath: expected.artifactPath,
        sha256: expected.sha256,
      },
      context
    )

    const actualSha =
      expected.actualShaKey === "expansion"
        ? sources.actualExpansionSha256
        : sources.expansionSources.actualSha256[
            expected.actualShaKey as keyof ServiceVnx1CExpansionValidationSources["actualSha256"]
          ]
    if (actualSha !== expected.sha256) reject(`${context}: actual SHA-256 mismatch`)

    const source = sourceRecord(sources, expected.sourceKey)
    const release = record(source.release, `${expected.sourceKey}.release`)
    if (release.id !== expected.id || release.version !== expected.version) {
      reject(`${context}: embedded release mismatch`)
    }
  }
}

function validateNewDefinitions(expansion: ServiceVnx1CExpansionAuthority): void {
  for (const [index, definition] of expansion.definitionPlan.metadataFields.entries()) {
    const context = `metadataFields.${definition.key}`
    if (![
      "text",
      "number",
      "boolean",
      "single-select",
      "multi-select",
    ].includes(definition.type)) {
      reject(`${context}: unknown field type`)
    }
    validateLabels(definition.labels, `${context}.labels`)
    const constraints = record(definition.constraints, `${context}.constraints`)
    if (definition.type === "number") {
      const min = constraints.min
      const max = constraints.max
      if (
        typeof min !== "number" ||
        typeof max !== "number" ||
        !Number.isFinite(min) ||
        !Number.isFinite(max) ||
        min < 0 ||
        max <= min ||
        max > 1_000_000_000 ||
        constraints.integerOnly !== true
      ) {
        reject(`${context}: numeric field must have finite bounded integer constraints`)
      }
    }
    if (definition.type === "text") {
      const maxLength = constraints.maxLength
      if (
        typeof maxLength !== "number" ||
        !Number.isSafeInteger(maxLength) ||
        maxLength < 1 ||
        maxLength > 1_000
      ) {
        reject(`${context}: text field must have bounded length`)
      }
    }
    if (definition.type === "single-select" || definition.type === "multi-select") {
      const options = array(
        definition.localizedOptions,
        `${context}.localizedOptions`
      )
      if (options.length === 0 || options.length > MAX_OPTIONS_PER_DEFINITION) {
        reject(`${context}: option count is not bounded`)
      }
    }
    if (definition.translationReviewRequired !== true) {
      reject(`${context}: translation review must remain required`)
    }
    if (index > MAX_ARRAY_LENGTH) reject(`${context}: definition array is oversized`)
  }

  for (const definition of expansion.definitionPlan.featureRows) {
    const context = `featureRows.${definition.key}`
    if (!["number", "boolean", "single-select", "multi-select"].includes(definition.type)) {
      reject(`${context}: unknown feature type`)
    }
    validateLabels(definition.labels, `${context}.labels`)
    if (definition.type === "number") {
      const constraints = record(definition.constraints, `${context}.constraints`)
      const min = constraints.min
      const max = constraints.max
      if (
        typeof min !== "number" ||
        typeof max !== "number" ||
        !Number.isFinite(min) ||
        !Number.isFinite(max) ||
        min < 0 ||
        max <= min ||
        max > 1_000_000_000 ||
        constraints.integerOnly !== true
      ) {
        reject(`${context}: numeric feature must have finite bounded integer constraints`)
      }
    }
  }

  for (const definition of expansion.definitionPlan.extras) {
    const context = `extras.${definition.key}`
    validateLabels(definition.labels, `${context}.labels`)
    const effect = definition.scopeEffect
    if (
      effect.kind !== "ADD_BOUNDED_QUANTITY" ||
      !Number.isSafeInteger(effect.minQuantity) ||
      !Number.isSafeInteger(effect.maxQuantity) ||
      effect.minQuantity < 1 ||
      effect.maxQuantity < effect.minQuantity ||
      effect.maxQuantity > 1_000_000
    ) {
      reject(`${context}: extra must have a bounded positive scope effect`)
    }
  }
}

function expectedRootDefaults(
  structure: JsonRecord,
  legacyGig: JsonRecord
): Readonly<Record<string, readonly string[]>> {
  const categories = array(structure.categories, "structure.categories").map(
    (item, index) => record(item, `structure.categories[${index}]`)
  )
  const legacyDefaults = record(
    legacyGig.categoryDefaultKeys,
    "legacyGig.categoryDefaultKeys"
  )
  return Object.fromEntries(
    categories
      .filter((category) => category.nodeType === "root")
      .map((root) => {
        const rootKey = nonEmptyString(root.key, "structure.root.key")
        const rawValue =
          legacyDefaults[rootKey] ??
          NEW_ROOT_DEFAULTS[rootKey as keyof typeof NEW_ROOT_DEFAULTS]
        if (!rawValue) reject(`categoryDefaultKeys: no explicit policy for ${rootKey}`)
        const value = stringArray(rawValue, `categoryDefaultKeys.${rootKey}`)
        return [rootKey, value]
      })
  )
}

function expectedCategorySpec(leaf: ServiceVnx1CExpansionAuthority["leaves"][number]) {
  const gig = leaf.gigSchema
  return {
    pricingModeDefault: gig.pricingModeDefault,
    serviceType:
      gig.serviceTypeRequirement === "REQUIRED"
        ? {
            required: true,
            groupKey: gig.serviceTypeGroupKey,
            allowedValues: gig.allowedServiceTypeValues,
          }
        : { required: false },
    metadata: {
      required: gig.metadataRequiredKeys,
      optional: gig.metadataOptionalKeys,
    },
    featureRows: gig.featureRowKeys,
    allowedExtras: gig.allowedExtraKeys,
  }
}

function validatePackageContract(
  contract: unknown,
  mode: string,
  context: string
): asserts contract is ServiceVnx1CPackageContract {
  const value = record(contract, context)
  if (mode === "packages") {
    allowedKeys(
      value,
      [
        "kind",
        "minTiers",
        "maxTiers",
        "requiredTierKeys",
        "optionalTierKeys",
        "allowTierGaps",
      ],
      context
    )
    exactJson(
      value,
      {
        kind: "TIERED",
        minTiers: 1,
        maxTiers: 3,
        requiredTierKeys: ["basic"],
        optionalTierKeys: ["standard", "premium"],
        allowTierGaps: false,
      },
      context
    )
    return
  }
  if (mode === "fixed") {
    allowedKeys(value, ["kind", "tierCount"], context)
    exactJson(value, { kind: "FIXED", tierCount: 1 }, context)
    return
  }
  if (mode !== "fixed-unit") reject(`${context}: unsupported pricing mode ${mode}`)
  allowedKeys(
    value,
    ["kind", "tierCount", "unitKey", "minQuantity", "maxQuantity"],
    context
  )
  if (
    value.kind !== "FIXED_UNIT" ||
    value.tierCount !== 1 ||
    typeof value.unitKey !== "string" ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.unitKey) ||
    !Number.isSafeInteger(value.minQuantity) ||
    !Number.isSafeInteger(value.maxQuantity) ||
    (value.minQuantity as number) < 1 ||
    (value.maxQuantity as number) < (value.minQuantity as number) ||
    (value.maxQuantity as number) > 1_000_000
  ) {
    reject(`${context}: invalid bounded fixed-unit contract`)
  }
}

function countBy<T>(items: readonly T[], selector: (item: T) => string) {
  return Object.fromEntries(
    [...new Set(items.map(selector))]
      .sort((left, right) => left.localeCompare(right))
      .map((value) => [
        value,
        items.filter((item) => selector(item) === value).length,
      ])
  )
}

function assertNoForbiddenActiveField(key: string, context: string): void {
  if (FORBIDDEN_ACTIVE_FIELD_KEYS.has(key)) {
    reject(`${context}: forbidden contact, payment, secret, or raw-storage field ${key}`)
  }
}

export function validateServiceVnx1CGigCandidate(
  value: unknown,
  sources: ServiceVnx1CGigValidationSources
): ServiceVnx1CGigCandidate {
  validateValueSafety(value)
  const candidate = record(value, "gigCandidate")
  allowedKeys(
    candidate,
    [
      "schema",
      "release",
      "pinnedAuthorities",
      "metadataFields",
      "optionSets",
      "presetFieldDefinitions",
      "featureRows",
      "extras",
      "serviceTypeGroups",
      "categoryDefaultKeys",
      "subcategoryAugmentKeys",
      "categorySpecs",
      "packageContracts",
      "expansionBinding",
      "vocabularyDependencyPolicy",
      "securityContract",
      "summary",
    ],
    "gigCandidate"
  )
  if (candidate.schema !== SERVICE_VNX1_C_GIG_SCHEMA) {
    reject("gigCandidate.schema: unsupported exact schema")
  }

  const release = record(candidate.release, "release")
  allowedKeys(
    release,
    [
      "id",
      "domain",
      "version",
      "status",
      "generatedAt",
      "timezone",
      "source",
      "activationRule",
      "ownerApproved",
      "runtimeActive",
      "publishReady",
    ],
    "release"
  )
  if (
    release.id !== SERVICE_VNX1_C_GIG_ID ||
    release.domain !== "services" ||
    release.version !== SERVICE_VNX1_C_GIG_VERSION ||
    release.status !== "candidate" ||
    release.generatedAt !== "2026-08-10" ||
    release.timezone !== "Asia/Riyadh" ||
    release.ownerApproved !== false ||
    release.runtimeActive !== false ||
    release.publishReady !== false
  ) {
    reject("release: candidate identity or inactive posture mismatch")
  }
  nonEmptyString(release.source, "release.source")
  nonEmptyString(release.activationRule, "release.activationRule")

  const expansion = validateServiceVnx1CExpansionAuthority(
    sources.expansion,
    sources.expansionSources
  )
  validatePins(candidate, sources)
  validateNewDefinitions(expansion)

  const structure = record(sources.expansionSources.structure, "structure")
  const legacyGig = record(sources.expansionSources.legacyGig, "legacyGig")

  const metadataFields = record(candidate.metadataFields, "metadataFields")
  const optionSets = record(candidate.optionSets, "optionSets")
  const presetFields = record(
    candidate.presetFieldDefinitions,
    "presetFieldDefinitions"
  )
  const featureRows = record(candidate.featureRows, "featureRows")
  const extras = record(candidate.extras, "extras")
  for (const [registry, context] of [
    [metadataFields, "metadataFields"],
    [optionSets, "optionSets"],
    [presetFields, "presetFieldDefinitions"],
    [featureRows, "featureRows"],
    [extras, "extras"],
  ] as const) {
    validateDynamicMapKeys(registry, context)
  }

  const expectedMetadataFields = Object.fromEntries([
    ...Object.entries(record(legacyGig.metadataFields, "legacyGig.metadataFields")),
    ...expansion.definitionPlan.metadataFields.map((definition) => [
      definition.key,
      definition,
    ]),
  ])
  const expectedFeatureRows = Object.fromEntries([
    ...Object.entries(record(legacyGig.featureRows, "legacyGig.featureRows")),
    ...expansion.definitionPlan.featureRows.map((definition) => [
      definition.key,
      definition,
    ]),
  ])
  const expectedExtras = Object.fromEntries([
    ...Object.entries(record(legacyGig.extras, "legacyGig.extras")),
    ...expansion.definitionPlan.extras.map((definition) => [
      definition.key,
      definition,
    ]),
  ])
  exactJson(metadataFields, expectedMetadataFields, "metadataFields")
  exactJson(optionSets, legacyGig.optionSets, "optionSets")
  exactJson(presetFields, legacyGig.presetFieldDefinitions, "presetFieldDefinitions")
  exactJson(featureRows, expectedFeatureRows, "featureRows")
  exactJson(extras, expectedExtras, "extras")
  validateAllLabelNodes(metadataFields, "metadataFields")
  validateAllLabelNodes(featureRows, "featureRows")
  validateAllLabelNodes(extras, "extras")

  const serviceTypeGroups = array(candidate.serviceTypeGroups, "serviceTypeGroups")
  if (serviceTypeGroups.length !== 8) reject("serviceTypeGroups: expected exact eight groups")
  exactJson(serviceTypeGroups, legacyGig.serviceTypeGroups, "serviceTypeGroups")
  validateAllLabelNodes(serviceTypeGroups, "serviceTypeGroups")

  const defaults = record(candidate.categoryDefaultKeys, "categoryDefaultKeys")
  const augments = record(
    candidate.subcategoryAugmentKeys,
    "subcategoryAugmentKeys"
  )
  const specs = record(candidate.categorySpecs, "categorySpecs")
  const contracts = record(candidate.packageContracts, "packageContracts")
  validateDynamicMapKeys(defaults, "categoryDefaultKeys")
  validateDynamicMapKeys(augments, "subcategoryAugmentKeys", { allowDots: true })
  validateDynamicMapKeys(specs, "categorySpecs", { allowDots: true })
  validateDynamicMapKeys(contracts, "packageContracts", { allowDots: true })

  const expectedDefaults = expectedRootDefaults(structure, legacyGig)
  exactJson(defaults, expectedDefaults, "categoryDefaultKeys")
  if (Object.keys(defaults).length !== 14) {
    reject("categoryDefaultKeys: expected all 14 vNext roots")
  }
  for (const [rootKey, keys] of Object.entries(defaults)) {
    for (const key of stringArray(keys, `categoryDefaultKeys.${rootKey}`)) {
      assertNoForbiddenActiveField(key, `categoryDefaultKeys.${rootKey}`)
    }
  }

  const leafKeys = expansion.leaves.map((leaf) => leaf.leafKey)
  exactJson(Object.keys(augments), leafKeys, "subcategoryAugmentKeys coverage")
  exactJson(Object.keys(specs), leafKeys, "categorySpecs coverage")
  exactJson(Object.keys(contracts), leafKeys, "packageContracts coverage")
  if (leafKeys.length !== 136 || new Set(leafKeys).size !== 136) {
    reject("categorySpecs: expected exact 136-leaf coverage")
  }

  const metadataDefinitionKeys = new Set([
    ...Object.keys(metadataFields),
    ...Object.keys(presetFields),
  ])
  if (metadataDefinitionKeys.size !== Object.keys(metadataFields).length + Object.keys(presetFields).length) {
    reject("metadata registries: overlapping definition key or type conflict")
  }
  const featureDefinitionKeys = new Set(Object.keys(featureRows))
  const extraDefinitionKeys = new Set(Object.keys(extras))
  const groupByKey = new Map(
    serviceTypeGroups.map((raw, index) => {
      const group = record(raw, `serviceTypeGroups[${index}]`)
      return [String(group.key), group] as const
    })
  )

  const structureCategories = array(
    structure.categories,
    "structure.categories"
  ).map((item, index) => record(item, `structure.categories[${index}]`))
  const categoryByKey = new Map(
    structureCategories.map((category) => [
      String(category.key),
      {
        key: String(category.key),
        parentKey:
          typeof category.parentKey === "string" ? category.parentKey : null,
      },
    ])
  )

  let composedMetadataReferenceCount = 0
  for (const leaf of expansion.leaves) {
    const context = `categorySpecs.${leaf.leafKey}`
    const spec = record(specs[leaf.leafKey], context)
    allowedKeys(
      spec,
      [
        "pricingModeDefault",
        "serviceType",
        "metadata",
        "featureRows",
        "allowedExtras",
      ],
      context
    )
    const metadata = record(spec.metadata, `${context}.metadata`)
    allowedKeys(metadata, ["required", "optional"], `${context}.metadata`)
    const serviceType = record(spec.serviceType, `${context}.serviceType`)
    allowedKeys(
      serviceType,
      serviceType.required === true
        ? ["required", "groupKey", "allowedValues"]
        : ["required"],
      `${context}.serviceType`
    )
    stringArray(spec.featureRows, `${context}.featureRows`)
    stringArray(spec.allowedExtras, `${context}.allowedExtras`)

    const expectedSpec = expectedCategorySpec(leaf)
    exactJson(spec, expectedSpec, context)
    const augmentKeys = stringArray(
      augments[leaf.leafKey],
      `subcategoryAugmentKeys.${leaf.leafKey}`
    )
    exactJson(augmentKeys, leaf.gigSchema.augmentKeys, `subcategoryAugmentKeys.${leaf.leafKey}`)

    const activeMetadataKeys = [
      ...stringArray(metadata.required, `${context}.metadata.required`),
      ...stringArray(metadata.optional, `${context}.metadata.optional`),
      ...augmentKeys,
    ]
    for (const key of activeMetadataKeys) {
      assertNoForbiddenActiveField(key, context)
      if (!metadataDefinitionKeys.has(key)) reject(`${context}: unresolved metadata ${key}`)
    }
    for (const key of stringArray(spec.featureRows, `${context}.featureRows`)) {
      assertNoForbiddenActiveField(key, context)
      if (!featureDefinitionKeys.has(key)) reject(`${context}: unresolved feature ${key}`)
    }
    for (const key of stringArray(spec.allowedExtras, `${context}.allowedExtras`)) {
      assertNoForbiddenActiveField(key, context)
      if (!extraDefinitionKeys.has(key)) reject(`${context}: unresolved extra ${key}`)
    }

    if (serviceType.required === true) {
      const groupKey = nonEmptyString(serviceType.groupKey, `${context}.serviceType.groupKey`)
      const group = groupByKey.get(groupKey)
      if (!group) reject(`${context}: invalid service type group ${groupKey}`)
      const groupValues = new Set(stringArray(group.values, `${groupKey}.values`))
      const allowedValues = stringArray(
        serviceType.allowedValues,
        `${context}.serviceType.allowedValues`
      )
      if (allowedValues.length === 0 || allowedValues.some((item) => !groupValues.has(item))) {
        reject(`${context}: invalid service type value`)
      }
    } else if (serviceType.required !== false) {
      reject(`${context}: service type state must be explicit`)
    }

    const contract = contracts[leaf.leafKey]
    validatePackageContract(
      contract,
      String(spec.pricingModeDefault),
      `packageContracts.${leaf.leafKey}`
    )
    exactJson(
      contract,
      leaf.gigSchema.packageContract,
      `packageContracts.${leaf.leafKey}`
    )

    const composed = composeServiceMetadataKeys(
      leaf.leafKey,
      expectedSpec,
      {
        categoryByKey,
        categoryDefaultKeys: defaults as Record<string, readonly string[]>,
        subcategoryAugmentKeys: augments as Record<string, readonly string[]>,
      }
    )
    if (new Set(composed.map((item) => item.key)).size !== composed.length) {
      reject(`${context}: duplicate rendered metadata key`)
    }
    for (const item of composed) {
      if (!metadataDefinitionKeys.has(item.key)) {
        reject(`${context}: unresolved composed metadata ${item.key}`)
      }
    }
    composedMetadataReferenceCount += composed.length
  }

  const expansionBinding = record(candidate.expansionBinding, "expansionBinding")
  exactJson(
    expansionBinding,
    {
      authorityId: SERVICE_VNX1_C_EXPANSION_ID,
      authorityVersion: SERVICE_VNX1_C_EXPANSION_VERSION,
      categoryProjection: "EXACT_136_LEAF_KEY_PROJECTION",
      packageProjection: "EXACT_EXPANSION_CONTRACT_PROJECTION",
      vocabularyProjection: "REFERENCE_ONLY_NO_DUPLICATED_APPLICABILITY",
    },
    "expansionBinding"
  )

  const vocabularyPolicy = record(
    candidate.vocabularyDependencyPolicy,
    "vocabularyDependencyPolicy"
  )
  exactJson(
    vocabularyPolicy,
    {
      authorityId: SERVICE_VNX1_C_EXPANSION_ID,
      requiredResolvedTargetIdsMaterialized: false,
      optionalResolvedTargetIdsMaterialized: false,
      deferredSourceIdsMaterialized: false,
      requiredResolvedTargetCount: 0,
      deferredSourceCount: 65,
      optionalContextOnly: true,
    },
    "vocabularyDependencyPolicy"
  )

  const securityContract = record(candidate.securityContract, "securityContract")
  exactJson(
    securityContract,
    {
      allowUnknownKeys: false,
      allowArbitraryObjectSchemas: false,
      allowClientOwnedReleaseFields: false,
      allowContactOrPaymentFields: false,
      allowRawStorageKeys: false,
      labelContent: "PLAIN_TEXT_ONLY",
      dynamicKeyPolicy: "REJECT_PROTOTYPE_DOLLAR_AND_UNEXPECTED_DOTTED_KEYS",
      maxArtifactBytes: MAX_ARTIFACT_BYTES,
      maxStringLength: MAX_STRING_LENGTH,
      maxArrayLength: MAX_ARRAY_LENGTH,
      maxOptionsPerDefinition: MAX_OPTIONS_PER_DEFINITION,
    },
    "securityContract"
  )

  const expectedSummary = {
    categorySpecCount: expansion.leaves.length,
    rootDefaultCount: Object.keys(defaults).length,
    leafAugmentCount: Object.keys(augments).length,
    metadataFieldCount: Object.keys(metadataFields).length,
    presetFieldDefinitionCount: Object.keys(presetFields).length,
    optionSetCount: Object.keys(optionSets).length,
    featureRowCount: Object.keys(featureRows).length,
    extraCount: Object.keys(extras).length,
    serviceTypeGroupCount: serviceTypeGroups.length,
    newMetadataFieldCount: expansion.definitionPlan.metadataFields.length,
    newFeatureRowCount: expansion.definitionPlan.featureRows.length,
    newExtraCount: expansion.definitionPlan.extras.length,
    composedMetadataReferenceCount,
    pricingModeCounts: countBy(
      expansion.leaves,
      (leaf) => leaf.gigSchema.pricingModeDefault
    ),
    serviceTypeRequiredLeafCount: expansion.leaves.filter(
      (leaf) => leaf.gigSchema.serviceTypeRequirement === "REQUIRED"
    ).length,
    safetyReviewLeafCount: expansion.leaves.filter(
      (leaf) => leaf.policy.safetyReviewRequired
    ).length,
    credentialPolicyLeafCount: expansion.leaves.filter(
      (leaf) => leaf.policy.credentialPolicyRequired
    ).length,
    deferredVocabularySourceCount: 65,
    requiredVocabularyTargetCount: 0,
    duplicatedVocabularyApplicabilityCount: 0,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  }
  const summary = record(candidate.summary, "summary")
  allowedKeys(summary, Object.keys(expectedSummary), "summary")
  exactJson(summary, expectedSummary, "summary")

  return value as ServiceVnx1CGigCandidate
}

export function parseServiceVnx1CGigCandidateJson(source: string): unknown {
  if (typeof source !== "string") reject("JSON source must be a string")
  if (Buffer.byteLength(source, "utf8") > MAX_ARTIFACT_BYTES) {
    reject("JSON source exceeds the bounded artifact size")
  }

  let index = 0
  const skipWhitespace = (): void => {
    while (/\s/.test(source[index] ?? "")) index += 1
  }

  const parseString = (): string => {
    const start = index
    index += 1
    let escaped = false
    while (index < source.length) {
      const character = source[index]
      if (!escaped && character === '"') {
        index += 1
        let parsed: unknown
        try {
          parsed = JSON.parse(source.slice(start, index))
        } catch {
          reject(`JSON string at offset ${start} is invalid`)
        }
        if (typeof parsed !== "string") reject(`JSON string at offset ${start} is invalid`)
        if (parsed.length > MAX_STRING_LENGTH) reject("JSON string is oversized")
        return parsed
      }
      if (!escaped && character === "\\") escaped = true
      else escaped = false
      index += 1
    }
    reject(`Unterminated JSON string at offset ${start}`)
  }

  const parseValue = (): unknown => {
    skipWhitespace()
    const character = source[index]
    if (character === '"') return parseString()
    if (character === "{") {
      index += 1
      skipWhitespace()
      const result = Object.create(null) as JsonRecord
      const seen = new Set<string>()
      if (source[index] === "}") {
        index += 1
        return result
      }
      while (index < source.length) {
        if (source[index] !== '"') reject(`Expected JSON object key at offset ${index}`)
        const key = parseString()
        if (seen.has(key)) reject(`Duplicate JSON object key ${key}`)
        seen.add(key)
        skipWhitespace()
        if (source[index] !== ":") reject(`Expected ':' at offset ${index}`)
        index += 1
        const child = parseValue()
        Object.defineProperty(result, key, {
          value: child,
          enumerable: true,
          configurable: true,
          writable: true,
        })
        skipWhitespace()
        if (source[index] === "}") {
          index += 1
          return result
        }
        if (source[index] !== ",") reject(`Expected ',' at offset ${index}`)
        index += 1
        skipWhitespace()
      }
      reject("Unterminated JSON object")
    }
    if (character === "[") {
      index += 1
      skipWhitespace()
      const result: unknown[] = []
      if (source[index] === "]") {
        index += 1
        return result
      }
      while (index < source.length) {
        result.push(parseValue())
        if (result.length > MAX_ARRAY_LENGTH) reject("JSON array is oversized")
        skipWhitespace()
        if (source[index] === "]") {
          index += 1
          return result
        }
        if (source[index] !== ",") reject(`Expected ',' at offset ${index}`)
        index += 1
      }
      reject("Unterminated JSON array")
    }
    for (const [literal, parsed] of [
      ["true", true],
      ["false", false],
      ["null", null],
    ] as const) {
      if (source.startsWith(literal, index)) {
        index += literal.length
        return parsed
      }
    }
    const numberMatch = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(
      source.slice(index)
    )
    if (numberMatch) {
      index += numberMatch[0].length
      const parsed = Number(numberMatch[0])
      if (!Number.isFinite(parsed)) reject("JSON number must be finite")
      return parsed
    }
    reject(`Unexpected JSON token at offset ${index}`)
  }

  const result = parseValue()
  skipWhitespace()
  if (index !== source.length) reject(`Unexpected JSON trailing data at offset ${index}`)
  return result
}
