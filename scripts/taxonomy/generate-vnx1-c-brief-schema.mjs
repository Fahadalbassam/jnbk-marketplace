import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const RUN_DATE = "2026-08-10"
const RELEASE_ID = `service-brief-schema-vnext-candidate-${RUN_DATE}`
const OUTPUT_PATH = `data/taxonomy/services/releases/${RELEASE_ID}.json`

export const VNX1_C_BRIEF_OUTPUT_PATH = OUTPUT_PATH
export const VNX1_C_BRIEF_RELEASE_ID = RELEASE_ID

const PATHS = Object.freeze({
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  vocabulary:
    "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json",
  expansion:
    "data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json",
  gig:
    "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
  legacyBrief:
    "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
})

const EXPECTED_SHA256 = Object.freeze({
  structure: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  vocabulary: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  expansion: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
  gig: "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80",
  legacyBrief: "e024b9d48dc3804b5fa14d3175b49fed7ecd2feee25704000b416589b450330d",
})

function readAuthority(name) {
  const bytes = readFileSync(PATHS[name])
  const actual = createHash("sha256").update(bytes).digest("hex")
  if (actual !== EXPECTED_SHA256[name]) {
    throw new Error(
      `${name} authority drift: expected ${EXPECTED_SHA256[name]}, received ${actual}`
    )
  }
  return JSON.parse(bytes.toString("utf8"))
}

export function buildVnx1CBriefSchemaCandidate() {
const structure = readAuthority("structure")
const vocabulary = readAuthority("vocabulary")
const expansion = readAuthority("expansion")
const gig = readAuthority("gig")
const legacyBrief = readAuthority("legacyBrief")

const structureLeafKeys = structure.categories
  .filter(
    (category) => category.nodeType === "leaf" && category.selectable === true
  )
  .map((category) => category.key)
const expansionLeafByKey = new Map(
  expansion.leaves.map((leaf) => [leaf.leafKey, leaf])
)
const fieldDefinitionByKey = new Map(
  expansion.definitionPlan.briefFields.map((field) => [field.key, field])
)

if (
  structureLeafKeys.length !== 136 ||
  Object.keys(gig.categorySpecs).length !== 136 ||
  structureLeafKeys.some(
    (key) => !expansionLeafByKey.has(key) || !gig.categorySpecs[key]
  )
) {
  throw new Error("VNX1-C Brief generation requires exact Gig-bound 136-leaf coverage")
}

const fieldDefinitions = Object.fromEntries(
  expansion.definitionPlan.briefFields.map((field) => [field.key, field])
)

function materializeField(fieldKey, leaf, index) {
  const definition = fieldDefinitionByKey.get(fieldKey)
  if (!definition) throw new Error(`${leaf.leafKey}: missing Brief field ${fieldKey}`)
  const field = {
    sectionKey: fieldKey,
    definitionKey: fieldKey,
    inputType: definition.inputType,
    required: leaf.clientBrief.requiredFieldKeys.includes(fieldKey),
    step: index + 1,
    labels: definition.labels,
    helpTextLocalized: definition.helpTextLocalized,
    constraints: definition.constraints,
    ...(definition.localizedOptions
      ? { localizedOptions: definition.localizedOptions }
      : {}),
    ...(definition.inputType === "file"
      ? { uploadPurpose: definition.uploadPurpose }
      : {}),
    translationReviewRequired: definition.translationReviewRequired,
  }
  return field
}

const categoryBriefSpecs = Object.fromEntries(
  structureLeafKeys.map((leafKey) => {
    const leaf = expansionLeafByKey.get(leafKey)
    return [
      leafKey,
      leaf.clientBrief.fieldKeys.map((fieldKey, index) =>
        materializeField(fieldKey, leaf, index)
      ),
    ]
  })
)

const buyerRequirementTemplates = Object.fromEntries(
  structureLeafKeys.map((leafKey) => {
    const leaf = expansionLeafByKey.get(leafKey)
    return [
      leafKey,
      {
        definitionKeys: leaf.clientBrief.fieldKeys,
        selectedKeys: leaf.clientBrief.fieldKeys,
        mandatoryKeys: leaf.clientBrief.requiredFieldKeys,
      },
    ]
  })
)

const categoryPolicyBindings = Object.fromEntries(
  structureLeafKeys.map((leafKey) => {
    const leaf = expansionLeafByKey.get(leafKey)
    return [
      leafKey,
      {
        structureLaunchGate: leaf.structureLaunchGate,
        safetyReviewRequired: leaf.policy.safetyReviewRequired,
        credentialPolicyRequired: leaf.policy.credentialPolicyRequired,
        launchAvailabilityDeferred: true,
      },
    ]
  })
)

const arabicReviewDictionary = {
  status: "OWNER_NATIVE_REVIEW_REQUIRED",
  ownerApproved: false,
  fields: expansion.definitionPlan.briefFields.map((field) => ({
    sectionKey: field.key,
    enCandidate: field.labels.en,
    arCandidate: field.labels.ar,
    helpTextEnCandidate: field.helpTextLocalized.en,
    helpTextArCandidate: field.helpTextLocalized.ar,
    optionCandidates: (field.localizedOptions ?? []).map((option) => ({
      value: option.value,
      enCandidate: option.labels.en,
      arCandidate: option.labels.ar,
    })),
    translationReviewRequired: true,
    contributingLeafKeys: field.provenance.contributingLeafKeys,
  })),
}

const countBy = (items, selector) =>
  Object.fromEntries(
    [...new Set(items.map(selector))]
      .sort((left, right) => left.localeCompare(right))
      .map((value) => [
        value,
        items.filter((item) => selector(item) === value).length,
      ])
  )

const materializedFields = Object.values(categoryBriefSpecs).flat()
const requiredFieldReferenceCount = materializedFields.filter(
  (field) => field.required
).length
const fileFieldReferenceCount = materializedFields.filter(
  (field) => field.inputType === "file"
).length

const candidate = {
  schema: "service-client-brief-schema-vnext-candidate/v1",
  release: {
    id: RELEASE_ID,
    domain: "services",
    version: "0.2.0-candidate.1",
    status: "candidate",
    generatedAt: RUN_DATE,
    timezone: "Asia/Riyadh",
    briefKind: "GIG_BOUND_PRIVATE_CLIENT_BRIEF",
    source:
      "Deterministic VNX1-C projection of the frozen leaf-expansion authority, bound to the immutable VNX1-C Gig candidate.",
    activationRule:
      "Candidate-only private Client Brief; requires owner review and coherent bundle selection before publication snapshots may reference it.",
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
  pinnedAuthorities: {
    structureCandidate: {
      id: structure.release.id,
      version: structure.release.version,
      artifactPath: PATHS.structure,
      sha256: EXPECTED_SHA256.structure,
    },
    b2bVocabularyCandidate: {
      id: vocabulary.release.id,
      version: vocabulary.release.version,
      artifactPath: PATHS.vocabulary,
      sha256: EXPECTED_SHA256.vocabulary,
    },
    leafExpansionAuthority: {
      id: expansion.release.id,
      version: expansion.release.version,
      artifactPath: PATHS.expansion,
      sha256: EXPECTED_SHA256.expansion,
    },
    gigSchemaCandidate: {
      id: gig.release.id,
      version: gig.release.version,
      artifactPath: PATHS.gig,
      sha256: EXPECTED_SHA256.gig,
    },
    legacyBriefSchema: {
      id: legacyBrief.release.id,
      version: legacyBrief.release.version,
      artifactPath: PATHS.legacyBrief,
      sha256: EXPECTED_SHA256.legacyBrief,
    },
  },
  answerKindMapping: {
    text: "text",
    textarea: "text",
    bullets: "text",
    links: "text",
    "single-select": "single",
    "multi-select": "multi",
    file: "upload_ids",
  },
  fieldDefinitions,
  categoryBriefSpecs,
  buyerRequirementTemplates,
  categoryPolicyBindings,
  gigBinding: {
    gigSchemaReleaseId: gig.release.id,
    gigSchemaVersion: gig.release.version,
    categoryProjection: "EXACT_GIG_CATEGORY_SPEC_KEYS",
    buyerRequirementBridge: "EXACT_SECTION_KEY_REFERENCES",
    storesAnswersInGigSchema: false,
    publicationSnapshotPolicy: "RELEASE_ID_AND_SHA256",
  },
  marketplaceBriefCompatibility: {
    status: "DEFERRED_NON_RUNTIME",
    excludedLegacyTopLevelKeys: [
      "publishFields",
      "conditionalFields",
      "visibilityRules",
    ],
    activeCompatibilityFieldCount: 0,
    consumedByClientBriefResolution: false,
  },
  linkPolicy: {
    representation: "TEXT_ANSWER_ONLY",
    fetchBehavior: "NEVER_FETCH",
  },
  securityContract: {
    allowUnknownKeys: false,
    allowClientOwnedReleaseFields: false,
    allowContactOrPaymentFields: false,
    allowCredentialsOrSecrets: false,
    allowRawStorageKeys: false,
    allowMarketplaceBriefBehavior: false,
    governedUploadPurpose: "client_brief_attachment",
    maxArtifactBytes: 10_000_000,
    maxStringLength: 20_000,
    maxArrayLength: 20_000,
    maxFieldsPerCategory: 50,
    maxOptionsPerField: 100,
  },
  arabicReviewDictionary,
  summary: {
    categoryBriefSpecCount: Object.keys(categoryBriefSpecs).length,
    fieldDefinitionCount: Object.keys(fieldDefinitions).length,
    materializedFieldReferenceCount: materializedFields.length,
    requiredFieldReferenceCount,
    optionalFieldReferenceCount:
      materializedFields.length - requiredFieldReferenceCount,
    categorySpecificFieldReferenceCount: expansion.leaves.reduce(
      (total, leaf) =>
        total + leaf.clientBrief.categorySpecificFieldKeys.length,
      0
    ),
    inputTypeDefinitionCounts: countBy(
      expansion.definitionPlan.briefFields,
      (field) => field.inputType
    ),
    inputTypeReferenceCounts: countBy(
      materializedFields,
      (field) => field.inputType
    ),
    fileFieldReferenceCount,
    governedUploadReferenceCount: materializedFields.filter(
      (field) => field.uploadPurpose === "client_brief_attachment"
    ).length,
    linkFieldReferenceCount: materializedFields.filter(
      (field) => field.inputType === "links"
    ).length,
    buyerRequirementTemplateCount: Object.keys(buyerRequirementTemplates).length,
    buyerRequirementDefinitionReferenceCount: Object.values(
      buyerRequirementTemplates
    ).reduce((total, template) => total + template.definitionKeys.length, 0),
    buyerRequirementSelectedReferenceCount: Object.values(
      buyerRequirementTemplates
    ).reduce((total, template) => total + template.selectedKeys.length, 0),
    buyerRequirementMandatoryReferenceCount: Object.values(
      buyerRequirementTemplates
    ).reduce((total, template) => total + template.mandatoryKeys.length, 0),
    safetyReviewLeafCount: expansion.leaves.filter(
      (leaf) => leaf.policy.safetyReviewRequired
    ).length,
    credentialPolicyLeafCount: expansion.leaves.filter(
      (leaf) => leaf.policy.credentialPolicyRequired
    ).length,
    arabicReviewFieldCount: arabicReviewDictionary.fields.length,
    arabicOwnerApprovedFieldCount: 0,
    marketplaceCompatibilityActiveFieldCount: 0,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
}

  return candidate
}

function main() {
  const candidate = buildVnx1CBriefSchemaCandidate()
  const result = writeImmutableJson(OUTPUT_PATH, candidate, {
    releaseId: RELEASE_ID,
  })
  console.log(JSON.stringify({ artifact: result, summary: candidate.summary }, null, 2))
}

const invokedUrl = process.argv[1]
  ? pathToFileURL(process.argv[1]).href
  : undefined
if (invokedUrl === import.meta.url) main()
