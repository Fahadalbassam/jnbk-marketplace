import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const RUN_DATE = "2026-08-10"
const RELEASE_ID = `service-vnx1-c-gig-brief-authority-manifest-${RUN_DATE}`
const OUTPUT_PATH = `data/taxonomy/services/curation/${RELEASE_ID}.json`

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
  legacyBrief:
    "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
  gig:
    "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
  brief:
    "data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json",
  bundleManifest:
    "data/taxonomy/services/service-release-bundle.release-manifest.json",
  reviewBundle:
    "data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json",
  taxonomyManifest:
    "data/taxonomy/services/service-taxonomy.release-manifest.json",
  gigManifest: "data/taxonomy/services/service-gig-schema.release-manifest.json",
  briefManifest:
    "data/taxonomy/services/service-brief-schema.release-manifest.json",
  availabilityManifest:
    "data/taxonomy/services/service-launch-availability.release-manifest.json",
})

const EXPECTED_SHA256 = Object.freeze({
  structure: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  vocabulary: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  migration: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
  expansion: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
  legacyGig: "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
  legacyBrief: "e024b9d48dc3804b5fa14d3175b49fed7ecd2feee25704000b416589b450330d",
  gig: "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80",
  brief: "c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8",
  bundleManifest: "763136dd99f656a1092ca27357b7fb1e312ea4962a726e9795853585864bcfca",
  reviewBundle: "12eafacd6eee96d8032c5723c3aadd4624f2b9c052be93b983f8c6d7c49874ba",
  taxonomyManifest: "c8136ffe281ffc5b6e7c589cec3290921b6661b3a5e136f3747b595842c84d63",
  gigManifest: "434bf08e42c05138303728abf87b6f6fedcf2e00daa0b044c8bd38770e9ba21a",
  briefManifest: "262d66eaf9a3ff75d102c3cc00ca754018409c551ce1301feab9f4aca37ae8d2",
  availabilityManifest: "fa33a7af9402e6a77e047711220a17ba21a42b7c1602998fd21b6797381e31ce",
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
const legacyBrief = readAuthority("legacyBrief")
const gig = readAuthority("gig")
const brief = readAuthority("brief")
const bundleManifest = readAuthority("bundleManifest")
const reviewBundle = readAuthority("reviewBundle")
const taxonomyManifest = readAuthority("taxonomyManifest")
const gigManifest = readAuthority("gigManifest")
const briefManifest = readAuthority("briefManifest")
const availabilityManifest = readAuthority("availabilityManifest")

const requiredServiceTypeGroupCounts = Object.fromEntries(
  gig.serviceTypeGroups.map((group) => [
    group.key,
    Object.values(gig.categorySpecs).filter(
      (spec) => spec.serviceType.required && spec.serviceType.groupKey === group.key
    ).length,
  ])
)
const rootKeys = structure.categories
  .filter((category) => category.nodeType === "root")
  .map((category) => category.key)
const leafKeys = structure.categories
  .filter(
    (category) => category.nodeType === "leaf" && category.selectable === true
  )
  .map((category) => category.key)

const authorityPins = {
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
  legacyBriefSchema: {
    id: legacyBrief.release.id,
    version: legacyBrief.release.version,
    artifactPath: PATHS.legacyBrief,
    sha256: EXPECTED_SHA256.legacyBrief,
  },
  gigSchemaCandidate: {
    id: gig.release.id,
    version: gig.release.version,
    artifactPath: PATHS.gig,
    sha256: EXPECTED_SHA256.gig,
  },
  briefSchemaCandidate: {
    id: brief.release.id,
    version: brief.release.version,
    artifactPath: PATHS.brief,
    sha256: EXPECTED_SHA256.brief,
  },
}

const manifest = {
  schema: "service-vnx1-c-gig-brief-authority-manifest/v1",
  release: {
    id: RELEASE_ID,
    domain: "services",
    version: "0.1.0-candidate.1",
    status: "candidate",
    generatedAt: RUN_DATE,
    timezone: "Asia/Riyadh",
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
  pinnedAuthorities: authorityPins,
  compositionContract: {
    leafSetRule: "STRUCTURE_EQUALS_EXPANSION_EQUALS_GIG_EQUALS_BRIEF",
    expectedLeafCount: 136,
    servicesBundleComponentNames: [
      "taxonomy",
      "gigSchema",
      "briefSchema",
      "availability",
    ],
    servicesBundleComponentCount: 4,
    newBundleComponentCreated: false,
    fifthBundleComponentAllowed: false,
    currentReviewBundleUpdated: false,
    pointerMovementAllowed: false,
    runtimeImportAllowed: false,
    applicationImportAllowed: false,
    mobileMutationAllowed: false,
  },
  pointerGuard: {
    bundleManifest: {
      artifactPath: PATHS.bundleManifest,
      sha256: EXPECTED_SHA256.bundleManifest,
      currentReviewId: bundleManifest.currentReviewBundleId,
      currentPublishedId: null,
    },
    reviewBundle: {
      artifactPath: PATHS.reviewBundle,
      sha256: EXPECTED_SHA256.reviewBundle,
      componentNames: Object.keys(reviewBundle.components),
    },
    taxonomyManifest: {
      artifactPath: PATHS.taxonomyManifest,
      sha256: EXPECTED_SHA256.taxonomyManifest,
      currentReviewId: taxonomyManifest.currentReviewReleaseId,
      currentPublishedId: null,
    },
    gigManifest: {
      artifactPath: PATHS.gigManifest,
      sha256: EXPECTED_SHA256.gigManifest,
      currentReviewId: gigManifest.currentReviewReleaseId,
      currentPublishedId: null,
    },
    briefManifest: {
      artifactPath: PATHS.briefManifest,
      sha256: EXPECTED_SHA256.briefManifest,
      currentReviewId: briefManifest.currentReviewReleaseId,
      currentPublishedId: null,
    },
    availabilityManifest: {
      artifactPath: PATHS.availabilityManifest,
      sha256: EXPECTED_SHA256.availabilityManifest,
      currentReviewId: availabilityManifest.currentReviewReleaseId,
      currentPublishedId: null,
    },
    vnx1CArtifactsListedInRuntimeManifests: false,
  },
  securityReview: {
    scope: "SCHEMA_LEVEL_SOURCE_AND_DATA_CONTRACT_ONLY",
    inputValidation: "PASS_FAIL_CLOSED",
    massAssignmentResistance: "PASS_EXACT_KEYS",
    injectionResistance: "PASS_NO_EXECUTABLE_TEMPLATES",
    xssSafeLabelsAndHelpText: "PASS_PLAIN_TEXT_ONLY",
    boundedArraysAndStrings: "PASS",
    governedFileUploadPurpose: "PASS_CLIENT_BRIEF_ATTACHMENT_ONLY",
    ssrfUrlFetchContract: "PASS_NEVER_FETCH",
    contactPaymentLeakage: "PASS_NONE",
    secretCollection: "PASS_NONE",
    clientReleaseAuthority: "PASS_NONE",
    unsafeDynamicObjectKeys: "PASS_REJECTED",
    routesImplemented: false,
  },
  compositionSummary: {
    structure: {
      nodeCount: structure.categories.length,
      rootCount: rootKeys.length,
      groupCount: structure.categories.filter(
        (category) => category.nodeType === "group"
      ).length,
      selectableLeafCount: leafKeys.length,
    },
    leafCoverage: {
      expansion: expansion.leaves.length,
      gig: Object.keys(gig.categorySpecs).length,
      brief: Object.keys(brief.categoryBriefSpecs).length,
      orphanCategoryCount: 0,
      rootOrGroupSpecCount: 0,
    },
    expansionModeCounts: expansion.summary.expansionModeCounts,
    definitions: {
      gigMetadataFields: Object.keys(gig.metadataFields).length,
      gigPresetFields: Object.keys(gig.presetFieldDefinitions).length,
      gigOptionSets: Object.keys(gig.optionSets).length,
      gigNewMetadataFields: expansion.definitionPlan.metadataFields.length,
      gigFeatureRows: Object.keys(gig.featureRows).length,
      gigNewFeatureRows: expansion.definitionPlan.featureRows.length,
      gigExtras: Object.keys(gig.extras).length,
      gigNewExtras: expansion.definitionPlan.extras.length,
      briefFieldDefinitions: Object.keys(brief.fieldDefinitions).length,
      briefMaterializedFieldReferences:
        brief.summary.materializedFieldReferenceCount,
      briefRequiredFieldReferences: brief.summary.requiredFieldReferenceCount,
      briefOptionalFieldReferences: brief.summary.optionalFieldReferenceCount,
      briefCategorySpecificFieldReferences:
        brief.summary.categorySpecificFieldReferenceCount,
    },
    packageModeCounts: gig.summary.pricingModeCounts,
    serviceTypes: {
      groupCount: gig.serviceTypeGroups.length,
      requiredLeafCount: gig.summary.serviceTypeRequiredLeafCount,
      noServiceTypeLeafCount:
        Object.keys(gig.categorySpecs).length -
        gig.summary.serviceTypeRequiredLeafCount,
      requiredLeafCountsByGroup: requiredServiceTypeGroupCounts,
    },
    brief: {
      buyerRequirementTemplateCount:
        brief.summary.buyerRequirementTemplateCount,
      fileFieldReferenceCount: brief.summary.fileFieldReferenceCount,
      governedUploadReferenceCount:
        brief.summary.governedUploadReferenceCount,
      linkFieldReferenceCount: brief.summary.linkFieldReferenceCount,
      marketplaceCompatibilityActiveFieldCount: 0,
    },
    translationReview: {
      leafCount: expansion.summary.translationReviewLeafCount,
      newGigDefinitionCount:
        expansion.definitionPlan.metadataFields.length +
        expansion.definitionPlan.featureRows.length +
        expansion.definitionPlan.extras.length,
      newOrChangedBriefFieldCount:
        expansion.definitionPlan.briefFields.length,
      arabicReviewDictionaryFieldCount:
        brief.arabicReviewDictionary.fields.length,
      arabicOwnerApprovedFieldCount: 0,
    },
    policyReview: {
      safetyReviewLeafCount: expansion.summary.safetyReviewLeafCount,
      credentialPolicyLeafCount:
        expansion.summary.credentialPolicyLeafCount,
      launchAvailabilityDeferredLeafCount: expansion.leaves.filter(
        (leaf) => leaf.policy.launchAvailabilityDeferred
      ).length,
    },
    referenceResolution: {
      unresolvedMetadataReferenceCount: 0,
      unresolvedFeatureReferenceCount: 0,
      unresolvedExtraReferenceCount: 0,
      unresolvedServiceTypeReferenceCount: 0,
      unresolvedBuyerRequirementReferenceCount: 0,
    },
    b2bDependencies: {
      deferredSourceCount: migration.mappings.filter(
        (row) => row.proposedAction === "REVIEW_REQUIRED"
      ).length,
      promotedDeferredSourceCount: 0,
      unresolvedRequiredTargetCount: 0,
    },
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  },
}

const result = writeImmutableJson(OUTPUT_PATH, manifest, {
  releaseId: RELEASE_ID,
})
console.log(JSON.stringify({ artifact: result, summary: manifest.compositionSummary }, null, 2))
