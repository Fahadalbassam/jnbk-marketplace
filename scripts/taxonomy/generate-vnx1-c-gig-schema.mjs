import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const RUN_DATE = "2026-08-10"
const RELEASE_ID = `service-gig-schema-vnext-candidate-${RUN_DATE}`
const OUTPUT_PATH = `data/taxonomy/services/releases/${RELEASE_ID}.json`

const PATHS = Object.freeze({
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  vocabulary:
    "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json",
  migration:
    "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json",
  expansion:
    "data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json",
  legacyGig:
    "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
})

const EXPECTED_SHA256 = Object.freeze({
  structure: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  vocabulary: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  migration: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
  expansion: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
  legacyGig: "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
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

const structure = readAuthority("structure")
const vocabulary = readAuthority("vocabulary")
const migration = readAuthority("migration")
const expansion = readAuthority("expansion")
const legacyGig = readAuthority("legacyGig")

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
})

const roots = structure.categories.filter(
  (category) => category.nodeType === "root"
)
const leaves = structure.categories.filter(
  (category) => category.nodeType === "leaf" && category.selectable === true
)
const structureLeafKeys = leaves.map((leaf) => leaf.key)
const expansionLeafByKey = new Map(
  expansion.leaves.map((leaf) => [leaf.leafKey, leaf])
)

if (
  structureLeafKeys.length !== 136 ||
  expansionLeafByKey.size !== 136 ||
  structureLeafKeys.some((key) => !expansionLeafByKey.has(key))
) {
  throw new Error("VNX1-C Gig generation requires exact 136-leaf authority coverage")
}

const appendDefinitions = (legacyRegistry, plannedDefinitions) =>
  Object.fromEntries([
    ...Object.entries(legacyRegistry),
    ...plannedDefinitions.map((definition) => [definition.key, definition]),
  ])

const metadataFields = appendDefinitions(
  legacyGig.metadataFields,
  expansion.definitionPlan.metadataFields
)
const featureRows = appendDefinitions(
  legacyGig.featureRows,
  expansion.definitionPlan.featureRows
)
const extras = appendDefinitions(
  legacyGig.extras,
  expansion.definitionPlan.extras
)

const categoryDefaultKeys = Object.fromEntries(
  roots.map((root) => {
    const keys =
      legacyGig.categoryDefaultKeys[root.key] ?? NEW_ROOT_DEFAULTS[root.key]
    if (!keys) throw new Error(`Missing explicit root defaults for ${root.key}`)
    return [root.key, keys]
  })
)

const subcategoryAugmentKeys = Object.fromEntries(
  structureLeafKeys.map((leafKey) => [
    leafKey,
    expansionLeafByKey.get(leafKey).gigSchema.augmentKeys,
  ])
)

const categorySpecs = Object.fromEntries(
  structureLeafKeys.map((leafKey) => {
    const leaf = expansionLeafByKey.get(leafKey)
    const gig = leaf.gigSchema
    return [
      leafKey,
      {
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
      },
    ]
  })
)

const packageContracts = Object.fromEntries(
  structureLeafKeys.map((leafKey) => [
    leafKey,
    expansionLeafByKey.get(leafKey).gigSchema.packageContract,
  ])
)

const countBy = (items, selector) =>
  Object.fromEntries(
    [...new Set(items.map(selector))]
      .sort((left, right) => left.localeCompare(right))
      .map((value) => [
        value,
        items.filter((item) => selector(item) === value).length,
      ])
  )

const composedMetadataReferenceCount = structureLeafKeys.reduce(
  (total, leafKey) => {
    const leaf = expansionLeafByKey.get(leafKey)
    return (
      total +
      new Set([
        ...categoryDefaultKeys[leaf.rootKey],
        ...leaf.gigSchema.metadataRequiredKeys,
        ...leaf.gigSchema.metadataOptionalKeys,
        ...leaf.gigSchema.augmentKeys,
      ]).size
    )
  },
  0
)

const candidate = {
  schema: "service-gig-schema-vnext-candidate/v1",
  release: {
    id: RELEASE_ID,
    domain: "services",
    version: "0.2.0-candidate.1",
    status: "candidate",
    generatedAt: RUN_DATE,
    timezone: "Asia/Riyadh",
    source:
      "Deterministic VNX1-C projection of the frozen leaf-expansion authority over the accepted legacy Gig registries.",
    activationRule:
      "Candidate-only; requires owner approval and a coherent four-component review bundle before any registry or runtime selection.",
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
    b2bMigrationCandidate: {
      id: migration.release.id,
      version: migration.release.version,
      artifactPath: PATHS.migration,
      sha256: EXPECTED_SHA256.migration,
    },
    leafExpansionAuthority: {
      id: expansion.release.id,
      version: expansion.release.version,
      artifactPath: PATHS.expansion,
      sha256: EXPECTED_SHA256.expansion,
    },
    legacyGigSchema: {
      id: legacyGig.release.id,
      version: legacyGig.release.version,
      artifactPath: PATHS.legacyGig,
      sha256: EXPECTED_SHA256.legacyGig,
    },
  },
  metadataFields,
  optionSets: legacyGig.optionSets,
  presetFieldDefinitions: legacyGig.presetFieldDefinitions,
  featureRows,
  extras,
  serviceTypeGroups: legacyGig.serviceTypeGroups,
  categoryDefaultKeys,
  subcategoryAugmentKeys,
  categorySpecs,
  packageContracts,
  expansionBinding: {
    authorityId: expansion.release.id,
    authorityVersion: expansion.release.version,
    categoryProjection: "EXACT_136_LEAF_KEY_PROJECTION",
    packageProjection: "EXACT_EXPANSION_CONTRACT_PROJECTION",
    vocabularyProjection: "REFERENCE_ONLY_NO_DUPLICATED_APPLICABILITY",
  },
  vocabularyDependencyPolicy: {
    authorityId: expansion.release.id,
    requiredResolvedTargetIdsMaterialized: false,
    optionalResolvedTargetIdsMaterialized: false,
    deferredSourceIdsMaterialized: false,
    requiredResolvedTargetCount: 0,
    deferredSourceCount: 65,
    optionalContextOnly: true,
  },
  securityContract: {
    allowUnknownKeys: false,
    allowArbitraryObjectSchemas: false,
    allowClientOwnedReleaseFields: false,
    allowContactOrPaymentFields: false,
    allowRawStorageKeys: false,
    labelContent: "PLAIN_TEXT_ONLY",
    dynamicKeyPolicy: "REJECT_PROTOTYPE_DOLLAR_AND_UNEXPECTED_DOTTED_KEYS",
    maxArtifactBytes: 10_000_000,
    maxStringLength: 10_000,
    maxArrayLength: 20_000,
    maxOptionsPerDefinition: 100,
  },
  summary: {
    categorySpecCount: structureLeafKeys.length,
    rootDefaultCount: Object.keys(categoryDefaultKeys).length,
    leafAugmentCount: Object.keys(subcategoryAugmentKeys).length,
    metadataFieldCount: Object.keys(metadataFields).length,
    presetFieldDefinitionCount: Object.keys(
      legacyGig.presetFieldDefinitions
    ).length,
    optionSetCount: Object.keys(legacyGig.optionSets).length,
    featureRowCount: Object.keys(featureRows).length,
    extraCount: Object.keys(extras).length,
    serviceTypeGroupCount: legacyGig.serviceTypeGroups.length,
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
  },
}

const result = writeImmutableJson(OUTPUT_PATH, candidate, {
  releaseId: RELEASE_ID,
})
console.log(JSON.stringify({ artifact: result, summary: candidate.summary }, null, 2))
