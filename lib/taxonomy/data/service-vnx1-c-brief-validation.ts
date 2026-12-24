import {
  SERVICE_VNX1_C_BRIEF_ID,
  SERVICE_VNX1_C_BRIEF_INPUT_TYPES,
  SERVICE_VNX1_C_BRIEF_SCHEMA,
  SERVICE_VNX1_C_BRIEF_VERSION,
  SERVICE_VNX1_C_EXPANSION_ID,
  SERVICE_VNX1_C_EXPANSION_VERSION,
  SERVICE_VNX1_C_GIG_ID,
  SERVICE_VNX1_C_GIG_VERSION,
  type ServiceVnx1CBriefCandidate,
  type ServiceVnx1CExpansionAuthority,
  type ServiceVnx1CPlannedBriefField,
} from "@/lib/taxonomy/data/service-vnx1-c-types"
import {
  validateServiceVnx1CGigCandidate,
  type ServiceVnx1CGigValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-gig-validation"
import { ServiceVnx1CValidationError } from "@/lib/taxonomy/data/service-vnx1-c-validation"

type JsonRecord = Record<string, unknown>

export type ServiceVnx1CBriefValidationSources = Readonly<{
  gig: unknown
  gigSources: ServiceVnx1CGigValidationSources
  actualGigSha256: string
}>

const MAX_STRING_LENGTH = 20_000
const MAX_ARRAY_LENGTH = 20_000
const MAX_FIELDS_PER_CATEGORY = 50
const MAX_OPTIONS_PER_FIELD = 100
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
    sourceKey: "structure",
    actualShaKey: "structure",
  },
  b2bVocabularyCandidate: {
    id: "service-vocabularies-vnext-semantic-candidate-2026-08-09-2",
    version: "0.2.0-candidate.2",
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json`,
    sha256: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
    sourceKey: "vocabulary",
    actualShaKey: "vocabulary",
  },
  leafExpansionAuthority: {
    id: SERVICE_VNX1_C_EXPANSION_ID,
    version: SERVICE_VNX1_C_EXPANSION_VERSION,
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json`,
    sha256: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
    sourceKey: "expansion",
    actualShaKey: "expansion",
  },
  gigSchemaCandidate: {
    id: SERVICE_VNX1_C_GIG_ID,
    version: SERVICE_VNX1_C_GIG_VERSION,
    artifactPath:
      "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
    sha256: "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80",
    sourceKey: "gig",
    actualShaKey: "gig",
  },
  legacyBriefSchema: {
    id: "service-brief-schema-arabic-editorial-candidate-2026-08-05",
    version: "0.1.0-candidate.3",
    artifactPath:
      "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
    sha256: "e024b9d48dc3804b5fa14d3175b49fed7ecd2feee25704000b416589b450330d",
    sourceKey: "legacyBrief",
    actualShaKey: "legacyBrief",
  },
} as const)

const FORBIDDEN_FIELD_KEYS = new Set([
  "phone",
  "phone-number",
  "email",
  "email-address",
  "whatsapp",
  "contact",
  "contact-details",
  "external-payment",
  "payment",
  "payment-method",
  "bank-account",
  "iban",
  "card-number",
  "paypal",
  "crypto-wallet",
  "password",
  "credentials",
  "secret",
  "api-key",
  "private-key",
  "access-token",
  "identity-document",
  "full-identity-document",
  "exact-health-diagnosis",
  "raw-r2-key",
  "r2-key",
  "raw-storage-key",
  "storage-key",
  "bucket",
  "signed-url",
  "upload-url",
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

function string(value: unknown, context: string, allowEmpty = false): string {
  if (typeof value !== "string" || (!allowEmpty && value.length === 0)) {
    reject(`${context}: expected ${allowEmpty ? "string" : "non-empty string"}`)
  }
  if (value.length > MAX_STRING_LENGTH) reject(`${context}: string is oversized`)
  return value
}

function finiteInteger(value: unknown, context: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    reject(`${context}: expected finite safe integer`)
  }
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

function exactJson(actual: unknown, expected: unknown, context: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    reject(`${context}: exact deterministic projection mismatch`)
  }
}

function validateValueSafety(
  value: unknown,
  context = "briefCandidate",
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
  allowCategoryDots = false
): void {
  for (const key of Object.keys(value)) {
    if (
      key === "__proto__" ||
      key === "prototype" ||
      key === "constructor" ||
      key.startsWith("$") ||
      (!allowCategoryDots && key.includes("."))
    ) {
      reject(`${context}: unsafe dynamic key ${key}`)
    }
  }
}

function semanticKey(value: unknown, context: string): string {
  const key = string(value, context)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key)) {
    reject(`${context}: invalid semantic key`)
  }
  if (FORBIDDEN_FIELD_KEYS.has(key)) {
    reject(`${context}: forbidden contact, payment, secret, or raw-storage field ${key}`)
  }
  return key
}

function stringArray(value: unknown, context: string): string[] {
  const values = array(value, context).map((item, index) =>
    string(item, `${context}[${index}]`)
  )
  if (new Set(values).size !== values.length) reject(`${context}: duplicate key`)
  return values
}

function labels(value: unknown, context: string, allowEmpty = false): void {
  const labelSet = record(value, context)
  allowedKeys(labelSet, ["en", "ar"], context)
  for (const locale of ["en", "ar"] as const) {
    const label = string(labelSet[locale], `${context}.${locale}`, allowEmpty)
    if (/[<>]/.test(label) || /(?:javascript|data)\s*:/i.test(label)) {
      reject(`${context}.${locale}: HTML or executable content is forbidden`)
    }
  }
}

function sourceRecord(
  sources: ServiceVnx1CBriefValidationSources,
  key: string
): JsonRecord {
  if (key === "gig") return record(sources.gig, "gig")
  if (key === "expansion") return record(sources.gigSources.expansion, "expansion")
  const expansionSources = sources.gigSources.expansionSources
  const source = expansionSources[
    key as keyof Omit<typeof expansionSources, "actualSha256">
  ]
  return record(source, key)
}

function validatePins(
  candidate: JsonRecord,
  sources: ServiceVnx1CBriefValidationSources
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
      expected.actualShaKey === "gig"
        ? sources.actualGigSha256
        : expected.actualShaKey === "expansion"
          ? sources.gigSources.actualExpansionSha256
          : sources.gigSources.expansionSources.actualSha256[
              expected.actualShaKey as keyof typeof sources.gigSources.expansionSources.actualSha256
            ]
    if (actualSha !== expected.sha256) reject(`${context}: actual SHA-256 mismatch`)
    const source = sourceRecord(sources, expected.sourceKey)
    const release = record(source.release, `${expected.sourceKey}.release`)
    if (release.id !== expected.id || release.version !== expected.version) {
      reject(`${context}: embedded release mismatch`)
    }
  }
}

function validateLocalizedOptions(value: unknown, context: string): void {
  const options = array(value, context)
  if (options.length === 0 || options.length > MAX_OPTIONS_PER_FIELD) {
    reject(`${context}: option count is invalid`)
  }
  const values = new Set<string>()
  for (const [index, raw] of options.entries()) {
    const optionContext = `${context}[${index}]`
    const option = record(raw, optionContext)
    allowedKeys(
      option,
      ["value", "labels", "translationReviewRequired"],
      optionContext
    )
    const key = semanticKey(option.value, `${optionContext}.value`)
    if (values.has(key)) reject(`${context}: duplicate option ${key}`)
    values.add(key)
    labels(option.labels, `${optionContext}.labels`)
    if (option.translationReviewRequired !== true) {
      reject(`${optionContext}: false translation approval`)
    }
  }
}

function validateConstraints(
  inputType: string,
  value: unknown,
  context: string
): void {
  const constraints = record(value, context)
  if (inputType === "text" || inputType === "textarea") {
    allowedKeys(constraints, ["minLength", "maxLength"], context)
    const min = finiteInteger(constraints.minLength, `${context}.minLength`)
    const max = finiteInteger(constraints.maxLength, `${context}.maxLength`)
    if (min < 0 || max < 1 || max < min || max > MAX_STRING_LENGTH) {
      reject(`${context}: malformed bounded text constraints`)
    }
    return
  }
  if (inputType === "bullets" || inputType === "links") {
    allowedKeys(
      constraints,
      inputType === "links"
        ? ["maxItems", "itemMaxLength", "fetchBehavior"]
        : ["maxItems", "itemMaxLength"],
      context
    )
    const maxItems = finiteInteger(constraints.maxItems, `${context}.maxItems`)
    const itemMaxLength = finiteInteger(
      constraints.itemMaxLength,
      `${context}.itemMaxLength`
    )
    if (
      maxItems < 1 ||
      maxItems > 100 ||
      itemMaxLength < 1 ||
      itemMaxLength > MAX_STRING_LENGTH
    ) {
      reject(`${context}: malformed bounded list constraints`)
    }
    if (inputType === "links" && constraints.fetchBehavior !== "NEVER_FETCH") {
      reject(`${context}: links must remain text-only and never fetched`)
    }
    return
  }
  if (inputType === "file") {
    allowedKeys(constraints, ["maxFiles", "maxBytesPerFile"], context)
    const maxFiles = finiteInteger(constraints.maxFiles, `${context}.maxFiles`)
    const maxBytes = finiteInteger(
      constraints.maxBytesPerFile,
      `${context}.maxBytesPerFile`
    )
    if (maxFiles < 1 || maxFiles > 20 || maxBytes < 1 || maxBytes > 52_428_800) {
      reject(`${context}: malformed bounded upload constraints`)
    }
    return
  }
  if (inputType === "single-select" || inputType === "multi-select") {
    allowedKeys(constraints, ["minSelections", "maxSelections"], context)
    const min = finiteInteger(constraints.minSelections, `${context}.minSelections`)
    const max = finiteInteger(constraints.maxSelections, `${context}.maxSelections`)
    if (min < 0 || max < 1 || max < min || max > MAX_OPTIONS_PER_FIELD) {
      reject(`${context}: malformed bounded selection constraints`)
    }
    return
  }
  reject(`${context}: unknown input type ${inputType}`)
}

function expectedMaterializedField(
  definition: ServiceVnx1CPlannedBriefField,
  required: boolean,
  step: number
): Readonly<Record<string, unknown>> {
  return {
    sectionKey: definition.key,
    definitionKey: definition.key,
    inputType: definition.inputType,
    required,
    step,
    labels: definition.labels,
    helpTextLocalized: definition.helpTextLocalized,
    constraints: definition.constraints,
    ...("localizedOptions" in definition && definition.localizedOptions
      ? { localizedOptions: definition.localizedOptions }
      : {}),
    ...(definition.inputType === "file"
      ? { uploadPurpose: definition.uploadPurpose }
      : {}),
    translationReviewRequired: definition.translationReviewRequired,
  }
}

function validateField(
  value: unknown,
  context: string,
  expected?: Readonly<Record<string, unknown>>
): JsonRecord {
  const field = record(value, context)
  allowedKeys(
    field,
    [
      "sectionKey",
      "definitionKey",
      "inputType",
      "required",
      "step",
      "labels",
      "helpTextLocalized",
      "constraints",
      "localizedOptions",
      "uploadPurpose",
      "translationReviewRequired",
    ],
    context
  )
  const sectionKey = semanticKey(field.sectionKey, `${context}.sectionKey`)
  const definitionKey = semanticKey(field.definitionKey, `${context}.definitionKey`)
  if (sectionKey !== definitionKey) reject(`${context}: section/definition key mismatch`)
  const inputType = string(field.inputType, `${context}.inputType`)
  if (!(SERVICE_VNX1_C_BRIEF_INPUT_TYPES as readonly string[]).includes(inputType)) {
    reject(`${context}: unknown input type ${inputType}`)
  }
  if (typeof field.required !== "boolean") reject(`${context}: required must be boolean`)
  const step = finiteInteger(field.step, `${context}.step`)
  if (step < 1 || step > MAX_FIELDS_PER_CATEGORY) {
    reject(`${context}: invalid step/order`)
  }
  labels(field.labels, `${context}.labels`)
  labels(field.helpTextLocalized, `${context}.helpTextLocalized`, true)
  validateConstraints(inputType, field.constraints, `${context}.constraints`)

  if (inputType === "single-select" || inputType === "multi-select") {
    validateLocalizedOptions(field.localizedOptions, `${context}.localizedOptions`)
  } else if (field.localizedOptions !== undefined) {
    reject(`${context}: non-select field cannot define options`)
  }
  if (inputType === "file") {
    if (field.uploadPurpose !== "client_brief_attachment") {
      reject(`${context}: unknown upload purpose`)
    }
    if (field.required === true) reject(`${context}: governed file fields must remain optional`)
  } else if (field.uploadPurpose !== undefined) {
    reject(`${context}: non-file field cannot define upload purpose`)
  }
  if (field.translationReviewRequired !== true) {
    reject(`${context}: false translation approval`)
  }
  if (expected) exactJson(field, expected, context)
  return field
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

export function validateServiceVnx1CBriefCandidate(
  value: unknown,
  sources: ServiceVnx1CBriefValidationSources
): ServiceVnx1CBriefCandidate {
  validateValueSafety(value)
  const candidate = record(value, "briefCandidate")
  allowedKeys(
    candidate,
    [
      "schema",
      "release",
      "pinnedAuthorities",
      "answerKindMapping",
      "fieldDefinitions",
      "categoryBriefSpecs",
      "buyerRequirementTemplates",
      "categoryPolicyBindings",
      "gigBinding",
      "marketplaceBriefCompatibility",
      "linkPolicy",
      "securityContract",
      "arabicReviewDictionary",
      "summary",
    ],
    "briefCandidate"
  )
  if (candidate.schema !== SERVICE_VNX1_C_BRIEF_SCHEMA) {
    reject("briefCandidate.schema: unsupported exact schema")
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
      "briefKind",
      "source",
      "activationRule",
      "ownerApproved",
      "runtimeActive",
      "publishReady",
    ],
    "release"
  )
  if (
    release.id !== SERVICE_VNX1_C_BRIEF_ID ||
    release.domain !== "services" ||
    release.version !== SERVICE_VNX1_C_BRIEF_VERSION ||
    release.status !== "candidate" ||
    release.generatedAt !== "2026-08-10" ||
    release.timezone !== "Asia/Riyadh" ||
    release.briefKind !== "GIG_BOUND_PRIVATE_CLIENT_BRIEF" ||
    release.ownerApproved !== false ||
    release.runtimeActive !== false ||
    release.publishReady !== false
  ) {
    reject("release: candidate identity, private kind, or inactive posture mismatch")
  }
  string(release.source, "release.source")
  string(release.activationRule, "release.activationRule")

  const gig = validateServiceVnx1CGigCandidate(sources.gig, sources.gigSources)
  const expansion = sources.gigSources.expansion as ServiceVnx1CExpansionAuthority
  validatePins(candidate, sources)

  const answerKindMapping = record(candidate.answerKindMapping, "answerKindMapping")
  exactJson(
    answerKindMapping,
    {
      text: "text",
      textarea: "text",
      bullets: "text",
      links: "text",
      "single-select": "single",
      "multi-select": "multi",
      file: "upload_ids",
    },
    "answerKindMapping"
  )

  const fieldDefinitions = record(candidate.fieldDefinitions, "fieldDefinitions")
  validateDynamicMapKeys(fieldDefinitions, "fieldDefinitions")
  const expectedFieldDefinitions = Object.fromEntries(
    expansion.definitionPlan.briefFields.map((field) => [field.key, field])
  )
  exactJson(fieldDefinitions, expectedFieldDefinitions, "fieldDefinitions")
  const definitionByKey = new Map(
    expansion.definitionPlan.briefFields.map((field) => [field.key, field])
  )
  for (const definition of expansion.definitionPlan.briefFields) {
    semanticKey(definition.key, `fieldDefinitions.${definition.key}.key`)
    labels(definition.labels, `fieldDefinitions.${definition.key}.labels`)
    labels(
      definition.helpTextLocalized,
      `fieldDefinitions.${definition.key}.helpTextLocalized`,
      true
    )
    validateConstraints(
      definition.inputType,
      definition.constraints,
      `fieldDefinitions.${definition.key}.constraints`
    )
    if (definition.inputType === "file") {
      if (definition.uploadPurpose !== "client_brief_attachment") {
        reject(`fieldDefinitions.${definition.key}: unknown upload purpose`)
      }
    }
    if (definition.inputType === "links" && definition.constraints.fetchBehavior !== "NEVER_FETCH") {
      reject(`fieldDefinitions.${definition.key}: links must never be fetched`)
    }
    if (definition.translationReviewRequired !== true) {
      reject(`fieldDefinitions.${definition.key}: false translation approval`)
    }
  }

  const specs = record(candidate.categoryBriefSpecs, "categoryBriefSpecs")
  const templates = record(
    candidate.buyerRequirementTemplates,
    "buyerRequirementTemplates"
  )
  const policyBindings = record(
    candidate.categoryPolicyBindings,
    "categoryPolicyBindings"
  )
  validateDynamicMapKeys(specs, "categoryBriefSpecs", true)
  validateDynamicMapKeys(templates, "buyerRequirementTemplates", true)
  validateDynamicMapKeys(policyBindings, "categoryPolicyBindings", true)

  const leafKeys = expansion.leaves.map((leaf) => leaf.leafKey)
  exactJson(Object.keys(specs), leafKeys, "categoryBriefSpecs coverage")
  exactJson(Object.keys(templates), Object.keys(gig.categorySpecs), "Gig buyer bridge coverage")
  exactJson(Object.keys(policyBindings), leafKeys, "categoryPolicyBindings coverage")
  if (leafKeys.length !== 136 || new Set(leafKeys).size !== 136) {
    reject("categoryBriefSpecs: expected exact 136 category keys")
  }

  const materializedFields: JsonRecord[] = []
  let categorySpecificFieldReferenceCount = 0
  for (const leaf of expansion.leaves) {
    const context = `categoryBriefSpecs.${leaf.leafKey}`
    const fields = array(specs[leaf.leafKey], context)
    if (fields.length === 0 || fields.length > MAX_FIELDS_PER_CATEGORY) {
      reject(`${context}: invalid field count`)
    }
    if (fields.length !== leaf.clientBrief.fieldKeys.length) {
      reject(`${context}: exact field coverage mismatch`)
    }
    const seenSectionKeys = new Set<string>()
    for (const [index, raw] of fields.entries()) {
      const fieldKey = semanticKey(
        record(raw, `${context}[${index}]`).sectionKey,
        `${context}[${index}].sectionKey`
      )
      if (seenSectionKeys.has(fieldKey)) {
        reject(`${context}: duplicate section key ${fieldKey}`)
      }
      seenSectionKeys.add(fieldKey)
      const definition = definitionByKey.get(fieldKey)
      if (!definition) reject(`${context}: unknown definition ${fieldKey}`)
      const expected = expectedMaterializedField(
        definition,
        leaf.clientBrief.requiredFieldKeys.includes(fieldKey),
        index + 1
      )
      const field = validateField(raw, `${context}[${index}]`, expected)
      if (field.step !== index + 1) reject(`${context}: invalid step/order`)
      materializedFields.push(field)
    }
    exactJson(
      [...seenSectionKeys],
      leaf.clientBrief.fieldKeys,
      `${context}: deterministic section order`
    )
    categorySpecificFieldReferenceCount +=
      leaf.clientBrief.categorySpecificFieldKeys.length

    const templateContext = `buyerRequirementTemplates.${leaf.leafKey}`
    const template = record(templates[leaf.leafKey], templateContext)
    allowedKeys(
      template,
      ["definitionKeys", "selectedKeys", "mandatoryKeys"],
      templateContext
    )
    const definitionKeys = stringArray(
      template.definitionKeys,
      `${templateContext}.definitionKeys`
    )
    const selectedKeys = stringArray(
      template.selectedKeys,
      `${templateContext}.selectedKeys`
    )
    const mandatoryKeys = stringArray(
      template.mandatoryKeys,
      `${templateContext}.mandatoryKeys`
    )
    exactJson(definitionKeys, leaf.clientBrief.fieldKeys, `${templateContext}.definitionKeys`)
    exactJson(selectedKeys, leaf.clientBrief.fieldKeys, `${templateContext}.selectedKeys`)
    exactJson(mandatoryKeys, leaf.clientBrief.requiredFieldKeys, `${templateContext}.mandatoryKeys`)
    for (const selected of [...selectedKeys, ...mandatoryKeys]) {
      if (!definitionKeys.includes(selected) || !seenSectionKeys.has(selected)) {
        reject(`${templateContext}: cross-category selected key ${selected}`)
      }
    }
    for (const mandatory of mandatoryKeys) {
      if (!selectedKeys.includes(mandatory)) {
        reject(`${templateContext}: mandatory field silently deselected ${mandatory}`)
      }
    }

    const policyContext = `categoryPolicyBindings.${leaf.leafKey}`
    const policy = record(policyBindings[leaf.leafKey], policyContext)
    exactJson(
      policy,
      {
        structureLaunchGate: leaf.structureLaunchGate,
        safetyReviewRequired: leaf.policy.safetyReviewRequired,
        credentialPolicyRequired: leaf.policy.credentialPolicyRequired,
        launchAvailabilityDeferred: true,
      },
      policyContext
    )
  }

  const gigBinding = record(candidate.gigBinding, "gigBinding")
  exactJson(
    gigBinding,
    {
      gigSchemaReleaseId: SERVICE_VNX1_C_GIG_ID,
      gigSchemaVersion: SERVICE_VNX1_C_GIG_VERSION,
      categoryProjection: "EXACT_GIG_CATEGORY_SPEC_KEYS",
      buyerRequirementBridge: "EXACT_SECTION_KEY_REFERENCES",
      storesAnswersInGigSchema: false,
      publicationSnapshotPolicy: "RELEASE_ID_AND_SHA256",
    },
    "gigBinding"
  )

  const marketplace = record(
    candidate.marketplaceBriefCompatibility,
    "marketplaceBriefCompatibility"
  )
  exactJson(
    marketplace,
    {
      status: "DEFERRED_NON_RUNTIME",
      excludedLegacyTopLevelKeys: [
        "publishFields",
        "conditionalFields",
        "visibilityRules",
      ],
      activeCompatibilityFieldCount: 0,
      consumedByClientBriefResolution: false,
    },
    "marketplaceBriefCompatibility"
  )

  exactJson(
    record(candidate.linkPolicy, "linkPolicy"),
    { representation: "TEXT_ANSWER_ONLY", fetchBehavior: "NEVER_FETCH" },
    "linkPolicy"
  )
  exactJson(
    record(candidate.securityContract, "securityContract"),
    {
      allowUnknownKeys: false,
      allowClientOwnedReleaseFields: false,
      allowContactOrPaymentFields: false,
      allowCredentialsOrSecrets: false,
      allowRawStorageKeys: false,
      allowMarketplaceBriefBehavior: false,
      governedUploadPurpose: "client_brief_attachment",
      maxArtifactBytes: 10_000_000,
      maxStringLength: MAX_STRING_LENGTH,
      maxArrayLength: MAX_ARRAY_LENGTH,
      maxFieldsPerCategory: MAX_FIELDS_PER_CATEGORY,
      maxOptionsPerField: MAX_OPTIONS_PER_FIELD,
    },
    "securityContract"
  )

  const dictionary = record(
    candidate.arabicReviewDictionary,
    "arabicReviewDictionary"
  )
  allowedKeys(dictionary, ["status", "ownerApproved", "fields"], "arabicReviewDictionary")
  if (
    dictionary.status !== "OWNER_NATIVE_REVIEW_REQUIRED" ||
    dictionary.ownerApproved !== false
  ) {
    reject("arabicReviewDictionary: false native/owner approval")
  }
  const dictionaryFields = array(
    dictionary.fields,
    "arabicReviewDictionary.fields"
  )
  const expectedDictionaryFields = expansion.definitionPlan.briefFields.map(
    (field) => ({
      sectionKey: field.key,
      enCandidate: field.labels.en,
      arCandidate: field.labels.ar,
      helpTextEnCandidate: field.helpTextLocalized.en,
      helpTextArCandidate: field.helpTextLocalized.ar,
      optionCandidates: (
        (field as ServiceVnx1CPlannedBriefField & {
          localizedOptions?: readonly Readonly<{
            value: string
            labels: Readonly<{ en: string; ar: string }>
          }>[]
        }).localizedOptions ?? []
      ).map((option) => ({
        value: option.value,
        enCandidate: option.labels.en,
        arCandidate: option.labels.ar,
      })),
      translationReviewRequired: true,
      contributingLeafKeys: field.provenance.contributingLeafKeys,
    })
  )
  exactJson(dictionaryFields, expectedDictionaryFields, "arabicReviewDictionary.fields")
  for (const [index, raw] of dictionaryFields.entries()) {
    const context = `arabicReviewDictionary.fields[${index}]`
    const entry = record(raw, context)
    allowedKeys(
      entry,
      [
        "sectionKey",
        "enCandidate",
        "arCandidate",
        "helpTextEnCandidate",
        "helpTextArCandidate",
        "optionCandidates",
        "translationReviewRequired",
        "contributingLeafKeys",
      ],
      context
    )
    semanticKey(entry.sectionKey, `${context}.sectionKey`)
    string(entry.enCandidate, `${context}.enCandidate`)
    string(entry.arCandidate, `${context}.arCandidate`)
    string(entry.helpTextEnCandidate, `${context}.helpTextEnCandidate`, true)
    string(entry.helpTextArCandidate, `${context}.helpTextArCandidate`, true)
    if (entry.translationReviewRequired !== true) {
      reject(`${context}: false translation approval`)
    }
    stringArray(entry.contributingLeafKeys, `${context}.contributingLeafKeys`)
  }

  const requiredFieldReferenceCount = materializedFields.filter(
    (field) => field.required === true
  ).length
  const fileFieldReferenceCount = materializedFields.filter(
    (field) => field.inputType === "file"
  ).length
  const expectedSummary = {
    categoryBriefSpecCount: Object.keys(specs).length,
    fieldDefinitionCount: Object.keys(fieldDefinitions).length,
    materializedFieldReferenceCount: materializedFields.length,
    requiredFieldReferenceCount,
    optionalFieldReferenceCount:
      materializedFields.length - requiredFieldReferenceCount,
    categorySpecificFieldReferenceCount,
    inputTypeDefinitionCounts: countBy(
      expansion.definitionPlan.briefFields,
      (field) => field.inputType
    ),
    inputTypeReferenceCounts: countBy(
      materializedFields,
      (field) => String(field.inputType)
    ),
    fileFieldReferenceCount,
    governedUploadReferenceCount: materializedFields.filter(
      (field) => field.uploadPurpose === "client_brief_attachment"
    ).length,
    linkFieldReferenceCount: materializedFields.filter(
      (field) => field.inputType === "links"
    ).length,
    buyerRequirementTemplateCount: Object.keys(templates).length,
    buyerRequirementDefinitionReferenceCount: Object.values(templates).reduce<number>(
      (total, raw) =>
        total +
        stringArray(
          record(raw, "buyerRequirementTemplate").definitionKeys,
          "buyerRequirementTemplate.definitionKeys"
        ).length,
      0
    ),
    buyerRequirementSelectedReferenceCount: Object.values(templates).reduce<number>(
      (total, raw) =>
        total +
        stringArray(
          record(raw, "buyerRequirementTemplate").selectedKeys,
          "buyerRequirementTemplate.selectedKeys"
        ).length,
      0
    ),
    buyerRequirementMandatoryReferenceCount: Object.values(templates).reduce<number>(
      (total, raw) =>
        total +
        stringArray(
          record(raw, "buyerRequirementTemplate").mandatoryKeys,
          "buyerRequirementTemplate.mandatoryKeys"
        ).length,
      0
    ),
    safetyReviewLeafCount: expansion.leaves.filter(
      (leaf) => leaf.policy.safetyReviewRequired
    ).length,
    credentialPolicyLeafCount: expansion.leaves.filter(
      (leaf) => leaf.policy.credentialPolicyRequired
    ).length,
    arabicReviewFieldCount: dictionaryFields.length,
    arabicOwnerApprovedFieldCount: 0,
    marketplaceCompatibilityActiveFieldCount: 0,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  }
  const summary = record(candidate.summary, "summary")
  allowedKeys(summary, Object.keys(expectedSummary), "summary")
  exactJson(summary, expectedSummary, "summary")

  return value as ServiceVnx1CBriefCandidate
}
