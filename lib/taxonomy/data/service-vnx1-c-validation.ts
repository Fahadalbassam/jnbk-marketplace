import {
  SERVICE_VNX1_C_BRIEF_INPUT_TYPES,
  SERVICE_VNX1_C_EXPANSION_ID,
  SERVICE_VNX1_C_EXPANSION_MODES,
  SERVICE_VNX1_C_EXPANSION_SCHEMA,
  SERVICE_VNX1_C_EXPANSION_VERSION,
  SERVICE_VNX1_C_PRICING_MODES,
  type ServiceVnx1CExpansionAuthority,
  type ServiceVnx1CExpansionMode,
} from "@/lib/taxonomy/data/service-vnx1-c-types"

export class ServiceVnx1CValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceVnx1CValidationError"
  }
}

export type ServiceVnx1CExpansionValidationSources = Readonly<{
  structure: unknown
  vocabulary: unknown
  migration: unknown
  b2bManifest: unknown
  legacyGig: unknown
  legacyBrief: unknown
  actualSha256: Readonly<{
    structure: string
    vocabulary: string
    migration: string
    b2bManifest: string
    legacyGig: string
    legacyBrief: string
  }>
}>

type JsonRecord = Record<string, unknown>

const CURATION_ARTIFACT_ROOT = ["data", "taxonomy", "services", "curation"].join(
  "/"
)

const PIN_EXPECTATIONS = Object.freeze({
  structureCandidate: {
    sourceKey: "structure",
    id: "service-taxonomy-vnext-structure-candidate-2026-08-06-2",
    version: "0.2.0-candidate.2",
    artifactPath:
      "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
    sha256: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  },
  b2bVocabularyCandidate: {
    sourceKey: "vocabulary",
    id: "service-vocabularies-vnext-semantic-candidate-2026-08-09-2",
    version: "0.2.0-candidate.2",
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json`,
    sha256: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  },
  b2bMigrationCandidate: {
    sourceKey: "migration",
    id: "service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2",
    version: "0.2.0-candidate.2",
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json`,
    sha256: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
  },
  b2bAuthorityManifest: {
    sourceKey: "b2bManifest",
    id: "service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2",
    version: "0.2.0-candidate.2",
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json`,
    sha256: "95db897be55802f892316233c4951e9e951126b0aa72f72debce24b980dfc0aa",
  },
  legacyGigSchema: {
    sourceKey: "legacyGig",
    id: "service-gig-schema-legacy-candidate-2026-08-01",
    version: "0.1.0-candidate.2",
    artifactPath:
      "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
    sha256: "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
  },
  legacyBriefSchema: {
    sourceKey: "legacyBrief",
    id: "service-brief-schema-arabic-editorial-candidate-2026-08-05",
    version: "0.1.0-candidate.3",
    artifactPath:
      "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
    sha256: "e024b9d48dc3804b5fa14d3175b49fed7ecd2feee25704000b416589b450330d",
  },
} as const)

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
  return value
}

function string(value: unknown, context: string): string {
  if (typeof value !== "string" || value.length === 0) {
    reject(`${context}: expected non-empty string`)
  }
  if (value.length > 10_000) reject(`${context}: string is oversized`)
  return value
}

function finiteNumber(value: unknown, context: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    reject(`${context}: expected finite number`)
  }
  return value
}

function allowedKeys(value: JsonRecord, keys: readonly string[], context: string): void {
  const allowed = new Set(keys)
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) reject(`${context}: unknown key ${key}`)
  }
}

function noUnsafeDynamicKeys(value: unknown, context = "authority", depth = 0): void {
  if (depth > 40) reject(`${context}: object depth exceeds 40`)
  if (Array.isArray(value)) {
    if (value.length > 20_000) reject(`${context}: array is oversized`)
    value.forEach((item, index) => noUnsafeDynamicKeys(item, `${context}[${index}]`, depth + 1))
    return
  }
  if (value === null || typeof value !== "object") return
  const object = record(value, context)
  for (const [key, child] of Object.entries(object)) {
    if (
      key === "__proto__" ||
      key === "prototype" ||
      key === "constructor" ||
      key.startsWith("$") ||
      key.includes(".")
    ) {
      reject(`${context}: unsafe dynamic key ${key}`)
    }
    noUnsafeDynamicKeys(child, `${context}.${key}`, depth + 1)
  }
}

function stringArray(value: unknown, context: string): string[] {
  const values = array(value, context).map((item, index) =>
    string(item, `${context}[${index}]`)
  )
  if (new Set(values).size !== values.length) reject(`${context}: duplicate value`)
  return values
}

function exactStringArray(
  actual: readonly string[],
  expected: readonly string[],
  context: string
): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    reject(`${context}: exact value/order mismatch`)
  }
}

function normalizedStringArray(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right))
}

function exactSet(
  actual: readonly string[],
  expected: readonly string[],
  context: string
): void {
  if (
    JSON.stringify(normalizedStringArray(actual)) !==
    JSON.stringify(normalizedStringArray(expected))
  ) {
    reject(`${context}: exact set mismatch`)
  }
}

function labels(value: unknown, context: string): Readonly<{ en: string; ar: string }> {
  const object = record(value, context)
  allowedKeys(object, ["en", "ar"], context)
  const en = string(object.en, `${context}.en`)
  const ar = string(object.ar, `${context}.ar`)
  if (/[<>]/.test(en) || /[<>]/.test(ar)) {
    reject(`${context}: markup is forbidden in labels`)
  }
  return { en, ar }
}

function semanticKey(value: unknown, context: string): string {
  const key = string(value, context)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) {
    reject(`${context}: invalid semantic key`)
  }
  return key
}

function sourceRelease(value: unknown, context: string): JsonRecord {
  const source = record(value, context)
  return record(source.release, `${context}.release`)
}

function validatePins(authority: JsonRecord, sources: ServiceVnx1CExpansionValidationSources): void {
  const pins = record(authority.pinnedAuthorities, "pinnedAuthorities")
  allowedKeys(pins, Object.keys(PIN_EXPECTATIONS), "pinnedAuthorities")
  for (const [pinKey, expected] of Object.entries(PIN_EXPECTATIONS)) {
    const pin = record(pins[pinKey], `pinnedAuthorities.${pinKey}`)
    allowedKeys(pin, ["id", "version", "artifactPath", "sha256"], `pinnedAuthorities.${pinKey}`)
    for (const field of ["id", "version", "artifactPath", "sha256"] as const) {
      if (pin[field] !== expected[field]) {
        reject(`pinnedAuthorities.${pinKey}.${field}: frozen authority drift`)
      }
    }
    const sourceKey = expected.sourceKey
    if (sources.actualSha256[sourceKey] !== expected.sha256) {
      reject(`pinnedAuthorities.${pinKey}: actual SHA-256 mismatch`)
    }
    const source = sourceRelease(sources[sourceKey], sourceKey)
    if (source.id !== expected.id || source.version !== expected.version) {
      reject(`pinnedAuthorities.${pinKey}: embedded release mismatch`)
    }
  }
}

function validateProvenance(
  value: unknown,
  leafKeys: ReadonlySet<string>,
  context: string
): void {
  const provenance = record(value, context)
  allowedKeys(
    provenance,
    ["kind", "sourceAuthorityIds", "contributingLeafKeys"],
    context
  )
  string(provenance.kind, `${context}.kind`)
  const sourceIds = stringArray(provenance.sourceAuthorityIds, `${context}.sourceAuthorityIds`)
  if (sourceIds.length === 0) reject(`${context}: missing source authority`)
  const contributing = stringArray(
    provenance.contributingLeafKeys,
    `${context}.contributingLeafKeys`
  )
  if (contributing.length === 0) reject(`${context}: definition has no contributing leaf`)
  for (const key of contributing) {
    if (!leafKeys.has(key)) reject(`${context}: unknown contributing leaf ${key}`)
  }
}

function validateBoundedNumberConstraints(value: unknown, context: string): void {
  const constraints = record(value, context)
  const min = finiteNumber(constraints.min, `${context}.min`)
  const max = finiteNumber(constraints.max, `${context}.max`)
  if (min < 0 || max <= min || max > 1_000_000_000) {
    reject(`${context}: invalid numeric bounds`)
  }
  if (constraints.integerOnly !== true) reject(`${context}: integerOnly must be true`)
}

function validateDefinitions(
  authority: JsonRecord,
  leafKeys: ReadonlySet<string>,
  legacyGig: JsonRecord
): Readonly<{
  metadataKeys: ReadonlySet<string>
  featureKeys: ReadonlySet<string>
  extraKeys: ReadonlySet<string>
  briefFieldByKey: ReadonlyMap<string, JsonRecord>
  counts: Readonly<{ metadata: number; feature: number; extra: number; brief: number }>
}> {
  const plan = record(authority.definitionPlan, "definitionPlan")
  allowedKeys(plan, ["metadataFields", "featureRows", "extras", "briefFields"], "definitionPlan")
  const legacyMetadata = record(legacyGig.metadataFields, "legacyGig.metadataFields")
  const legacyPresets = record(
    legacyGig.presetFieldDefinitions,
    "legacyGig.presetFieldDefinitions"
  )
  const legacyFeatures = record(legacyGig.featureRows, "legacyGig.featureRows")
  const legacyExtras = record(legacyGig.extras, "legacyGig.extras")

  const metadataKeys = new Set([...Object.keys(legacyMetadata), ...Object.keys(legacyPresets)])
  const featureKeys = new Set(Object.keys(legacyFeatures))
  const extraKeys = new Set(Object.keys(legacyExtras))
  const briefFieldByKey = new Map<string, JsonRecord>()

  const metadata = array(plan.metadataFields, "definitionPlan.metadataFields")
  for (const [index, raw] of metadata.entries()) {
    const context = `definitionPlan.metadataFields[${index}]`
    const definition = record(raw, context)
    allowedKeys(
      definition,
      ["key", "type", "labels", "constraints", "localizedOptions", "translationReviewRequired", "provenance"],
      context
    )
    const key = semanticKey(definition.key, `${context}.key`)
    if (metadataKeys.has(key)) reject(`${context}: duplicate metadata definition ${key}`)
    metadataKeys.add(key)
    const type = string(definition.type, `${context}.type`)
    if (!["text", "number", "boolean", "single-select", "multi-select"].includes(type)) {
      reject(`${context}: unknown metadata type ${type}`)
    }
    labels(definition.labels, `${context}.labels`)
    if (definition.translationReviewRequired !== true) {
      reject(`${context}: new metadata translation review must remain required`)
    }
    const constraints = record(definition.constraints, `${context}.constraints`)
    if (type === "number") validateBoundedNumberConstraints(constraints, `${context}.constraints`)
    if (type === "text") {
      const maxLength = finiteNumber(constraints.maxLength, `${context}.constraints.maxLength`)
      if (maxLength < 1 || maxLength > 1_000) reject(`${context}: invalid text maxLength`)
    }
    if (type === "single-select" || type === "multi-select") {
      const options = array(definition.localizedOptions, `${context}.localizedOptions`)
      if (options.length === 0 || options.length > 100) reject(`${context}: invalid option count`)
      const values = new Set<string>()
      for (const [optionIndex, rawOption] of options.entries()) {
        const optionContext = `${context}.localizedOptions[${optionIndex}]`
        const option = record(rawOption, optionContext)
        allowedKeys(option, ["value", "labels", "translationReviewRequired"], optionContext)
        const value = semanticKey(option.value, `${optionContext}.value`)
        if (values.has(value)) reject(`${context}: duplicate option ${value}`)
        values.add(value)
        labels(option.labels, `${optionContext}.labels`)
        if (option.translationReviewRequired !== true) {
          reject(`${optionContext}: option translation review must remain required`)
        }
      }
    }
    validateProvenance(definition.provenance, leafKeys, `${context}.provenance`)
  }

  const features = array(plan.featureRows, "definitionPlan.featureRows")
  for (const [index, raw] of features.entries()) {
    const context = `definitionPlan.featureRows[${index}]`
    const definition = record(raw, context)
    allowedKeys(
      definition,
      ["key", "type", "labels", "constraints", "translationReviewRequired", "provenance"],
      context
    )
    const key = semanticKey(definition.key, `${context}.key`)
    if (featureKeys.has(key)) reject(`${context}: duplicate feature row ${key}`)
    featureKeys.add(key)
    if (!["number", "boolean", "single-select", "multi-select"].includes(String(definition.type))) {
      reject(`${context}: unknown feature-row type`)
    }
    labels(definition.labels, `${context}.labels`)
    if (definition.type === "number") {
      validateBoundedNumberConstraints(definition.constraints, `${context}.constraints`)
    }
    if (definition.translationReviewRequired !== true) {
      reject(`${context}: new feature translation review must remain required`)
    }
    validateProvenance(definition.provenance, leafKeys, `${context}.provenance`)
  }

  const extras = array(plan.extras, "definitionPlan.extras")
  for (const [index, raw] of extras.entries()) {
    const context = `definitionPlan.extras[${index}]`
    const definition = record(raw, context)
    allowedKeys(
      definition,
      ["key", "labels", "scopeEffect", "translationReviewRequired", "provenance"],
      context
    )
    const key = semanticKey(definition.key, `${context}.key`)
    if (extraKeys.has(key)) reject(`${context}: duplicate extra ${key}`)
    extraKeys.add(key)
    labels(definition.labels, `${context}.labels`)
    const effect = record(definition.scopeEffect, `${context}.scopeEffect`)
    allowedKeys(effect, ["kind", "unitKey", "minQuantity", "maxQuantity"], `${context}.scopeEffect`)
    if (effect.kind !== "ADD_BOUNDED_QUANTITY") reject(`${context}: invalid extra effect`)
    semanticKey(effect.unitKey, `${context}.scopeEffect.unitKey`)
    const min = finiteNumber(effect.minQuantity, `${context}.scopeEffect.minQuantity`)
    const max = finiteNumber(effect.maxQuantity, `${context}.scopeEffect.maxQuantity`)
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 100_000) {
      reject(`${context}: invalid bounded extra quantity`)
    }
    if (definition.translationReviewRequired !== true) {
      reject(`${context}: new extra translation review must remain required`)
    }
    validateProvenance(definition.provenance, leafKeys, `${context}.provenance`)
  }

  const briefFields = array(plan.briefFields, "definitionPlan.briefFields")
  for (const [index, raw] of briefFields.entries()) {
    const context = `definitionPlan.briefFields[${index}]`
    const definition = record(raw, context)
    allowedKeys(
      definition,
      [
        "key",
        "inputType",
        "labels",
        "helpTextLocalized",
        "constraints",
        "uploadPurpose",
        "translationReviewRequired",
        "sourceKind",
        "groupKey",
        "provenance",
      ],
      context
    )
    const key = semanticKey(definition.key, `${context}.key`)
    if (briefFieldByKey.has(key)) reject(`${context}: duplicate Brief field ${key}`)
    const inputType = string(definition.inputType, `${context}.inputType`)
    if (!(SERVICE_VNX1_C_BRIEF_INPUT_TYPES as readonly string[]).includes(inputType)) {
      reject(`${context}: unknown Brief input type ${inputType}`)
    }
    labels(definition.labels, `${context}.labels`)
    labels(definition.helpTextLocalized, `${context}.helpTextLocalized`)
    const constraints = record(definition.constraints, `${context}.constraints`)
    if (inputType === "text" || inputType === "textarea") {
      const maxLength = finiteNumber(constraints.maxLength, `${context}.constraints.maxLength`)
      if (maxLength < 1 || maxLength > 10_000) reject(`${context}: invalid text bounds`)
    }
    if (inputType === "bullets" || inputType === "links") {
      const maxItems = finiteNumber(constraints.maxItems, `${context}.constraints.maxItems`)
      const itemMaxLength = finiteNumber(
        constraints.itemMaxLength,
        `${context}.constraints.itemMaxLength`
      )
      if (maxItems < 1 || maxItems > 100 || itemMaxLength < 1 || itemMaxLength > 4_096) {
        reject(`${context}: invalid array bounds`)
      }
      if (inputType === "links" && constraints.fetchBehavior !== "NEVER_FETCH") {
        reject(`${context}: links must never be fetched by schema validation`)
      }
    }
    if (inputType === "file") {
      if (definition.uploadPurpose !== "client_brief_attachment") {
        reject(`${context}: unknown upload purpose`)
      }
      const maxFiles = finiteNumber(constraints.maxFiles, `${context}.constraints.maxFiles`)
      const maxBytes = finiteNumber(
        constraints.maxBytesPerFile,
        `${context}.constraints.maxBytesPerFile`
      )
      if (maxFiles < 1 || maxFiles > 20 || maxBytes < 1 || maxBytes > 104_857_600) {
        reject(`${context}: invalid file bounds`)
      }
    } else if (definition.uploadPurpose !== undefined) {
      reject(`${context}: upload purpose on non-file field`)
    }
    if (definition.translationReviewRequired !== true) {
      reject(`${context}: new Brief translation review must remain required`)
    }
    validateProvenance(definition.provenance, leafKeys, `${context}.provenance`)
    briefFieldByKey.set(key, definition)
  }

  return {
    metadataKeys,
    featureKeys,
    extraKeys,
    briefFieldByKey,
    counts: {
      metadata: metadata.length,
      feature: features.length,
      extra: extras.length,
      brief: briefFields.length,
    },
  }
}

function classifyExpansion(leafKey: string, mappings: readonly JsonRecord[]): ServiceVnx1CExpansionMode {
  if (mappings.length === 0) return "NET_NEW"
  if (mappings.length > 1) return "MERGE"
  const mapping = mappings[0]
  const action = string(mapping.action, `${leafKey}.mapping.action`)
  const targets = stringArray(mapping.toKeys, `${leafKey}.mapping.toKeys`)
  if (action === "SPLIT" || targets.length > 1) return "SPLIT_CHILD"
  return mapping.fromKey === leafKey ? "DIRECT_REUSE" : "REKEY"
}

function validatePackageContract(value: unknown, mode: string, context: string): void {
  const contract = record(value, context)
  const kind = string(contract.kind, `${context}.kind`)
  if (mode === "packages") {
    allowedKeys(
      contract,
      ["kind", "minTiers", "maxTiers", "requiredTierKeys", "optionalTierKeys", "allowTierGaps"],
      context
    )
    if (
      kind !== "TIERED" ||
      contract.minTiers !== 1 ||
      contract.maxTiers !== 3 ||
      contract.allowTierGaps !== false
    ) {
      reject(`${context}: invalid tiered contract`)
    }
    exactStringArray(stringArray(contract.requiredTierKeys, `${context}.requiredTierKeys`), ["basic"], context)
    exactStringArray(
      stringArray(contract.optionalTierKeys, `${context}.optionalTierKeys`),
      ["standard", "premium"],
      context
    )
    return
  }
  if (mode === "fixed") {
    allowedKeys(contract, ["kind", "tierCount"], context)
    if (kind !== "FIXED" || contract.tierCount !== 1) reject(`${context}: invalid fixed contract`)
    return
  }
  allowedKeys(contract, ["kind", "tierCount", "unitKey", "minQuantity", "maxQuantity"], context)
  if (kind !== "FIXED_UNIT" || contract.tierCount !== 1) {
    reject(`${context}: invalid fixed-unit contract`)
  }
  semanticKey(contract.unitKey, `${context}.unitKey`)
  const min = finiteNumber(contract.minQuantity, `${context}.minQuantity`)
  const max = finiteNumber(contract.maxQuantity, `${context}.maxQuantity`)
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min || max > 100_000) {
    reject(`${context}: invalid fixed-unit quantity bounds`)
  }
}

const FORBIDDEN_FIELD_KEYS = new Set([
  "phone",
  "phone-number",
  "email",
  "email-address",
  "whatsapp",
  "external-payment",
  "payment",
  "payments",
  "bank-account",
  "iban",
  "exact-address",
])
const FORBIDDEN_FIELD_KEY_PATTERN =
  /(?:^|-)(?:password|credential|secret|raw-storage|storage-key|r2-key)(?:-|$)/

function rejectForbiddenFieldKeys(values: readonly string[], context: string): void {
  for (const value of values) {
    if (
      FORBIDDEN_FIELD_KEYS.has(value) ||
      FORBIDDEN_FIELD_KEY_PATTERN.test(value)
    ) {
      reject(`${context}: forbidden field key ${value}`)
    }
  }
}

function countBy(items: readonly JsonRecord[], selector: (item: JsonRecord) => string): JsonRecord {
  const values = normalizedStringArray(items.map(selector))
  return Object.fromEntries(
    values.map((value) => [value, items.filter((item) => selector(item) === value).length])
  )
}

export function validateServiceVnx1CExpansionAuthority(
  candidate: unknown,
  sources: ServiceVnx1CExpansionValidationSources
): ServiceVnx1CExpansionAuthority {
  noUnsafeDynamicKeys(candidate)
  const authority = record(candidate, "authority")
  allowedKeys(
    authority,
    ["schema", "release", "pinnedAuthorities", "definitionPlan", "leaves", "summary"],
    "authority"
  )
  if (authority.schema !== SERVICE_VNX1_C_EXPANSION_SCHEMA) reject("Unexpected expansion schema")
  const release = record(authority.release, "release")
  allowedKeys(
    release,
    [
      "id",
      "domain",
      "version",
      "status",
      "generatedAt",
      "timezone",
      "ownerApproved",
      "runtimeActive",
      "publishReady",
    ],
    "release"
  )
  if (
    release.id !== SERVICE_VNX1_C_EXPANSION_ID ||
    release.version !== SERVICE_VNX1_C_EXPANSION_VERSION ||
    release.domain !== "services" ||
    release.status !== "candidate" ||
    release.generatedAt !== "2026-08-10" ||
    release.timezone !== "Asia/Riyadh" ||
    release.ownerApproved !== false ||
    release.runtimeActive !== false ||
    release.publishReady !== false
  ) {
    reject("Expansion release posture drift")
  }
  validatePins(authority, sources)

  const structure = record(sources.structure, "structure")
  const categories = array(structure.categories, "structure.categories").map((item, index) =>
    record(item, `structure.categories[${index}]`)
  )
  const roots = categories.filter((item) => item.nodeType === "root")
  const groups = categories.filter((item) => item.nodeType === "group")
  const structureLeaves = categories.filter(
    (item) => item.nodeType === "leaf" && item.isLeaf === true && item.selectable === true
  )
  if (categories.length !== 198 || roots.length !== 14 || groups.length !== 48 || structureLeaves.length !== 136) {
    reject("Frozen structure cardinality drift")
  }
  const categoryByKey = new Map(
    categories.map((category, index) => [
      string(category.key, `structure.categories[${index}].key`),
      category,
    ])
  )
  const structureLeafKeys = structureLeaves.map((leaf) => String(leaf.key))
  const leafKeySet = new Set(structureLeafKeys)

  const legacyGig = record(sources.legacyGig, "legacyGig")
  const legacyBrief = record(sources.legacyBrief, "legacyBrief")
  const legacyCategorySpecs = record(legacyGig.categorySpecs, "legacyGig.categorySpecs")
  const legacyBriefSpecs = record(legacyBrief.categoryBriefSpecs, "legacyBrief.categoryBriefSpecs")
  if (Object.keys(legacyCategorySpecs).length !== 68 || Object.keys(legacyBriefSpecs).length !== 68) {
    reject("Legacy schema coverage drift")
  }

  const definitions = validateDefinitions(authority, leafKeySet, legacyGig)
  const migrationEnvelope = record(sources.migration, "migration")
  const migrationRows = array(migrationEnvelope.mappings, "migration.mappings").map((item, index) =>
    record(item, `migration.mappings[${index}]`)
  )
  const deferredRows = migrationRows.filter((row) => row.proposedAction === "REVIEW_REQUIRED")
  if (migrationRows.length !== 700 || deferredRows.length !== 65) {
    reject("B2B migration/deferred count drift")
  }
  for (const [index, row] of deferredRows.entries()) {
    if (array(row.targetIds, `deferredRows[${index}].targetIds`).length !== 0) {
      reject("Deferred B2B row fabricated a target")
    }
  }
  const deferredBySource = new Map(
    deferredRows.map((row) => [String(row.sourceSkillId), row])
  )

  const vocabulary = record(sources.vocabulary, "vocabulary")
  const registries = record(vocabulary.registries, "vocabulary.registries")
  const vocabularyRecords = Object.values(registries).flatMap((registry, registryIndex) =>
    array(registry, `vocabulary.registry[${registryIndex}]`).map((item, index) =>
      record(item, `vocabulary.registry[${registryIndex}][${index}]`)
    )
  )
  if (vocabularyRecords.length !== 733) reject("B2B target count drift")
  const activeVocabulary = vocabularyRecords.filter((item) => {
    const replacement = item.replacementMetadata
    return replacement === null || replacement === undefined || record(replacement, "replacementMetadata").canonicalId === undefined
  })
  if (activeVocabulary.length !== 732) reject("B2B active target count drift")
  const activeVocabularyById = new Map(activeVocabulary.map((item) => [String(item.id), item]))

  const structureMigration = record(structure.categoryMigration, "structure.categoryMigration")
  const structureMappings = array(structureMigration.mappings, "structure.categoryMigration.mappings").map(
    (item, index) => record(item, `structure.categoryMigration.mappings[${index}]`)
  )
  if (structureMappings.length !== 78) reject("Structure migration count drift")

  const serviceTypeGroups = array(legacyGig.serviceTypeGroups, "legacyGig.serviceTypeGroups").map(
    (item, index) => record(item, `legacyGig.serviceTypeGroups[${index}]`)
  )
  if (serviceTypeGroups.length !== 8) reject("Service-type group count drift")
  const serviceTypeByKey = new Map(
    serviceTypeGroups.map((group) => [String(group.key), new Set(stringArray(group.values, `serviceType.${group.key}.values`))])
  )

  const leaves = array(authority.leaves, "leaves").map((item, index) =>
    record(item, `leaves[${index}]`)
  )
  if (leaves.length !== 136) reject("Expected exactly 136 expansion leaves")
  const actualLeafKeys = leaves.map((leaf, index) => string(leaf.leafKey, `leaves[${index}].leafKey`))
  if (new Set(actualLeafKeys).size !== actualLeafKeys.length) reject("Duplicate expansion leaf")
  exactStringArray(actualLeafKeys, structureLeafKeys, "leaves")

  for (const [index, leaf] of leaves.entries()) {
    const context = `leaves[${index}]`
    allowedKeys(
      leaf,
      [
        "leafKey",
        "rootKey",
        "groupKey",
        "labels",
        "structureLaunchGate",
        "nativeReviewRequired",
        "sourceLegacyLeafKeys",
        "expansionMode",
        "gigSchema",
        "clientBrief",
        "vocabularyDependencies",
        "policy",
      ],
      context
    )
    const leafKey = string(leaf.leafKey, `${context}.leafKey`)
    const structureLeaf = categoryByKey.get(leafKey)
    if (!structureLeaf || structureLeaf.nodeType !== "leaf") reject(`${context}: root/group used as leaf`)
    const groupKey = string(leaf.groupKey, `${context}.groupKey`)
    const rootKey = string(leaf.rootKey, `${context}.rootKey`)
    const group = categoryByKey.get(groupKey)
    const root = categoryByKey.get(rootKey)
    if (
      structureLeaf.parentKey !== groupKey ||
      !group ||
      group.nodeType !== "group" ||
      group.parentKey !== rootKey ||
      !root ||
      root.nodeType !== "root"
    ) {
      reject(`${context}: exact ancestry mismatch`)
    }
    if (JSON.stringify(labels(leaf.labels, `${context}.labels`)) !== JSON.stringify(structureLeaf.labels)) {
      reject(`${context}: structure labels drift`)
    }
    if (
      leaf.structureLaunchGate !== structureLeaf.launchGate ||
      leaf.nativeReviewRequired !== structureLeaf.nativeReviewRequired
    ) {
      reject(`${context}: structure policy drift`)
    }
    const matchingMappings = structureMappings.filter((mapping) =>
      stringArray(mapping.toKeys, `${context}.mapping.toKeys`).includes(leafKey)
    )
    const expectedSources = [...new Set(matchingMappings.map((mapping) => String(mapping.fromKey)))]
    const sourceKeys = stringArray(leaf.sourceLegacyLeafKeys, `${context}.sourceLegacyLeafKeys`)
    exactStringArray(sourceKeys, expectedSources, `${context}.sourceLegacyLeafKeys`)
    for (const sourceKey of sourceKeys) {
      if (!legacyCategorySpecs[sourceKey] || !legacyBriefSpecs[sourceKey]) {
        reject(`${context}: unresolved legacy source ${sourceKey}`)
      }
    }
    const expectedMode = classifyExpansion(leafKey, matchingMappings)
    if (
      !(SERVICE_VNX1_C_EXPANSION_MODES as readonly string[]).includes(String(leaf.expansionMode)) ||
      leaf.expansionMode !== expectedMode
    ) {
      reject(`${context}: expansion mode mismatch`)
    }

    const gig = record(leaf.gigSchema, `${context}.gigSchema`)
    allowedKeys(
      gig,
      [
        "pricingModeDefault",
        "packageContract",
        "metadataRequiredKeys",
        "metadataOptionalKeys",
        "augmentKeys",
        "featureRowKeys",
        "allowedExtraKeys",
        "serviceTypeRequirement",
        "serviceTypeGroupKey",
        "allowedServiceTypeValues",
        "rationale",
      ],
      `${context}.gigSchema`
    )
    const pricingMode = string(gig.pricingModeDefault, `${context}.gigSchema.pricingModeDefault`)
    if (!(SERVICE_VNX1_C_PRICING_MODES as readonly string[]).includes(pricingMode)) {
      reject(`${context}: unsupported pricing mode`)
    }
    validatePackageContract(gig.packageContract, pricingMode, `${context}.gigSchema.packageContract`)
    const metadataRequired = stringArray(
      gig.metadataRequiredKeys,
      `${context}.gigSchema.metadataRequiredKeys`
    )
    const metadataOptional = stringArray(
      gig.metadataOptionalKeys,
      `${context}.gigSchema.metadataOptionalKeys`
    )
    const augmentKeys = stringArray(gig.augmentKeys, `${context}.gigSchema.augmentKeys`)
    const featureKeys = stringArray(gig.featureRowKeys, `${context}.gigSchema.featureRowKeys`)
    const extraKeys = stringArray(gig.allowedExtraKeys, `${context}.gigSchema.allowedExtraKeys`)
    if (metadataRequired.some((key) => metadataOptional.includes(key))) {
      reject(`${context}: metadata required/optional overlap`)
    }
    for (const key of [...metadataRequired, ...metadataOptional, ...augmentKeys]) {
      if (!definitions.metadataKeys.has(key)) reject(`${context}: unknown metadata ${key}`)
    }
    for (const key of featureKeys) {
      if (!definitions.featureKeys.has(key)) reject(`${context}: unknown feature row ${key}`)
    }
    for (const key of extraKeys) {
      if (!definitions.extraKeys.has(key)) reject(`${context}: unknown extra ${key}`)
    }
    rejectForbiddenFieldKeys([...metadataRequired, ...metadataOptional, ...augmentKeys], context)
    if (gig.serviceTypeRequirement === "REQUIRED") {
      const serviceTypeGroupKey = string(
        gig.serviceTypeGroupKey,
        `${context}.gigSchema.serviceTypeGroupKey`
      )
      const values = stringArray(
        gig.allowedServiceTypeValues,
        `${context}.gigSchema.allowedServiceTypeValues`
      )
      const groupValues = serviceTypeByKey.get(serviceTypeGroupKey)
      if (!groupValues || values.length === 0 || values.some((value) => !groupValues.has(value))) {
        reject(`${context}: invalid required service type`)
      }
    } else if (
      gig.serviceTypeRequirement !== "NONE" ||
      gig.serviceTypeGroupKey !== null ||
      stringArray(gig.allowedServiceTypeValues, `${context}.gigSchema.allowedServiceTypeValues`).length !== 0
    ) {
      reject(`${context}: invalid no-service-type representation`)
    }
    string(gig.rationale, `${context}.gigSchema.rationale`)

    const brief = record(leaf.clientBrief, `${context}.clientBrief`)
    allowedKeys(
      brief,
      [
        "inheritedSourceKeys",
        "fieldKeys",
        "categorySpecificFieldKeys",
        "requiredFieldKeys",
        "fileFieldKeys",
        "rationale",
      ],
      `${context}.clientBrief`
    )
    exactStringArray(
      stringArray(brief.inheritedSourceKeys, `${context}.clientBrief.inheritedSourceKeys`),
      sourceKeys,
      `${context}.clientBrief.inheritedSourceKeys`
    )
    const fieldKeys = stringArray(brief.fieldKeys, `${context}.clientBrief.fieldKeys`)
    const categorySpecific = stringArray(
      brief.categorySpecificFieldKeys,
      `${context}.clientBrief.categorySpecificFieldKeys`
    )
    const requiredFields = stringArray(
      brief.requiredFieldKeys,
      `${context}.clientBrief.requiredFieldKeys`
    )
    const fileFields = stringArray(brief.fileFieldKeys, `${context}.clientBrief.fileFieldKeys`)
    if (fieldKeys.length < 8 || categorySpecific.length === 0) {
      reject(`${context}: generic or under-specified Brief profile`)
    }
    for (const key of fieldKeys) {
      if (!definitions.briefFieldByKey.has(key)) reject(`${context}: unknown Brief field ${key}`)
    }
    for (const key of [...categorySpecific, ...requiredFields, ...fileFields]) {
      if (!fieldKeys.includes(key)) reject(`${context}: Brief field subset mismatch for ${key}`)
    }
    for (const key of fileFields) {
      if (definitions.briefFieldByKey.get(key)?.inputType !== "file") {
        reject(`${context}: non-file listed in fileFieldKeys`)
      }
      if (requiredFields.includes(key)) reject(`${context}: file fields must remain optional`)
    }
    const expectedFileFields = fieldKeys.filter(
      (key) => definitions.briefFieldByKey.get(key)?.inputType === "file"
    )
    exactSet(fileFields, expectedFileFields, `${context}.clientBrief.fileFieldKeys`)
    rejectForbiddenFieldKeys(fieldKeys, context)
    string(brief.rationale, `${context}.clientBrief.rationale`)

    const dependencies = record(
      leaf.vocabularyDependencies,
      `${context}.vocabularyDependencies`
    )
    allowedKeys(
      dependencies,
      ["requiredResolvedTargetIds", "optionalResolvedTargetIds", "deferredSourceIds"],
      `${context}.vocabularyDependencies`
    )
    const requiredTargets = stringArray(
      dependencies.requiredResolvedTargetIds,
      `${context}.vocabularyDependencies.requiredResolvedTargetIds`
    )
    const optionalTargets = stringArray(
      dependencies.optionalResolvedTargetIds,
      `${context}.vocabularyDependencies.optionalResolvedTargetIds`
    )
    const deferredSources = stringArray(
      dependencies.deferredSourceIds,
      `${context}.vocabularyDependencies.deferredSourceIds`
    )
    const expectedTargets = normalizedStringArray(
      activeVocabulary
        .filter((target) =>
          stringArray(target.applicableCategoryKeys, `${target.id}.applicableCategoryKeys`).includes(
            leafKey
          )
        )
        .map((target) => String(target.id))
    )
    exactSet(optionalTargets, expectedTargets, `${context}.optionalResolvedTargetIds`)
    for (const targetId of [...requiredTargets, ...optionalTargets]) {
      const target = activeVocabularyById.get(targetId)
      if (!target) reject(`${context}: unresolved or retired B2B target ${targetId}`)
      const applicable = stringArray(target.applicableCategoryKeys, `${targetId}.applicableCategoryKeys`)
      if (!applicable.includes(leafKey)) reject(`${context}: cross-category B2B target ${targetId}`)
    }
    const expectedDeferredSources = normalizedStringArray(
      deferredRows
        .filter((row) =>
          stringArray(row.categoryApplicability, `${row.sourceSkillId}.categoryApplicability`).includes(
            leafKey
          )
        )
        .map((row) => String(row.sourceSkillId))
    )
    exactSet(deferredSources, expectedDeferredSources, `${context}.deferredSourceIds`)
    for (const sourceId of deferredSources) {
      if (!deferredBySource.has(sourceId)) reject(`${context}: unknown deferred source ${sourceId}`)
    }

    const policy = record(leaf.policy, `${context}.policy`)
    allowedKeys(
      policy,
      [
        "translationReviewRequired",
        "safetyReviewRequired",
        "credentialPolicyRequired",
        "launchAvailabilityDeferred",
        "notes",
      ],
      `${context}.policy`
    )
    if (
      policy.translationReviewRequired !== true ||
      typeof policy.safetyReviewRequired !== "boolean" ||
      typeof policy.credentialPolicyRequired !== "boolean" ||
      policy.launchAvailabilityDeferred !== true
    ) {
      reject(`${context}: unsafe policy posture`)
    }
    const notes = stringArray(policy.notes, `${context}.policy.notes`)
    if (notes.length === 0) reject(`${context}: missing policy note`)
  }

  const summary = record(authority.summary, "summary")
  const expectedSummary = {
    structureNodeCount: categories.length,
    rootCount: roots.length,
    groupCount: groups.length,
    leafCount: leaves.length,
    expansionModeCounts: countBy(leaves, (leaf) => String(leaf.expansionMode)),
    pricingModeCounts: countBy(
      leaves,
      (leaf) => String(record(leaf.gigSchema, "gigSchema").pricingModeDefault)
    ),
    serviceTypeRequiredLeafCount: leaves.filter(
      (leaf) => record(leaf.gigSchema, "gigSchema").serviceTypeRequirement === "REQUIRED"
    ).length,
    translationReviewLeafCount: leaves.filter(
      (leaf) => record(leaf.policy, "policy").translationReviewRequired === true
    ).length,
    safetyReviewLeafCount: leaves.filter(
      (leaf) => record(leaf.policy, "policy").safetyReviewRequired === true
    ).length,
    credentialPolicyLeafCount: leaves.filter(
      (leaf) => record(leaf.policy, "policy").credentialPolicyRequired === true
    ).length,
    plannedNewMetadataFieldCount: definitions.counts.metadata,
    plannedNewFeatureRowCount: definitions.counts.feature,
    plannedNewExtraCount: definitions.counts.extra,
    plannedBriefFieldCount: definitions.counts.brief,
    b2bDeferredSourceCount: deferredRows.length,
    deferredVocabularyPromotedCount: leaves.reduce(
      (total, leaf) =>
        total +
        stringArray(
          record(leaf.vocabularyDependencies, "vocabularyDependencies")
            .requiredResolvedTargetIds,
          "requiredResolvedTargetIds"
        ).length,
      0
    ),
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  }
  allowedKeys(summary, Object.keys(expectedSummary), "summary")
  if (JSON.stringify(summary) !== JSON.stringify(expectedSummary)) {
    reject("Expansion summary is not exactly recalculated")
  }
  if (expectedSummary.deferredVocabularyPromotedCount !== 0) {
    reject("Deferred vocabulary was promoted to a required target")
  }

  return candidate as ServiceVnx1CExpansionAuthority
}
