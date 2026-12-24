import {
  SERVICE_VNX1_C_BRIEF_ID,
  SERVICE_VNX1_C_BRIEF_VERSION,
  SERVICE_VNX1_C_EXPANSION_ID,
  SERVICE_VNX1_C_EXPANSION_VERSION,
  SERVICE_VNX1_C_GIG_ID,
  SERVICE_VNX1_C_GIG_VERSION,
  SERVICE_VNX1_C_MANIFEST_ID,
  SERVICE_VNX1_C_MANIFEST_SCHEMA,
  SERVICE_VNX1_C_MANIFEST_VERSION,
  type ServiceVnx1CExpansionAuthority,
  type ServiceVnx1CGigBriefAuthorityManifest,
  type ServiceVnx1CGigCandidate,
} from "@/lib/taxonomy/data/service-vnx1-c-types"
import {
  validateServiceVnx1CBriefCandidate,
  type ServiceVnx1CBriefValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-brief-validation"
import { ServiceVnx1CValidationError } from "@/lib/taxonomy/data/service-vnx1-c-validation"

type JsonRecord = Record<string, unknown>

export type ServiceVnx1CPointerAuthorityKey =
  | "bundleManifest"
  | "reviewBundle"
  | "taxonomyManifest"
  | "gigManifest"
  | "briefManifest"
  | "availabilityManifest"

export type ServiceVnx1CCrossValidationSources = Readonly<{
  brief: unknown
  briefSources: ServiceVnx1CBriefValidationSources
  actualBriefSha256: string
  pointerAuthorities: Readonly<Record<ServiceVnx1CPointerAuthorityKey, unknown>>
  actualPointerSha256: Readonly<Record<ServiceVnx1CPointerAuthorityKey, string>>
}>

const CURATION_ARTIFACT_ROOT = ["data", "taxonomy", "services", "curation"].join(
  "/"
)

const AUTHORITY_PIN_EXPECTATIONS = Object.freeze({
  structureCandidate: {
    id: "service-taxonomy-vnext-structure-candidate-2026-08-06-2",
    version: "0.2.0-candidate.2",
    artifactPath:
      "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
    sha256: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
    sourceKey: "structure",
  },
  b2bVocabularyCandidate: {
    id: "service-vocabularies-vnext-semantic-candidate-2026-08-09-2",
    version: "0.2.0-candidate.2",
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json`,
    sha256: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
    sourceKey: "vocabulary",
  },
  b2bMigrationCandidate: {
    id: "service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2",
    version: "0.2.0-candidate.2",
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json`,
    sha256: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
    sourceKey: "migration",
  },
  leafExpansionAuthority: {
    id: SERVICE_VNX1_C_EXPANSION_ID,
    version: SERVICE_VNX1_C_EXPANSION_VERSION,
    artifactPath: `${CURATION_ARTIFACT_ROOT}/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json`,
    sha256: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
    sourceKey: "expansion",
  },
  legacyGigSchema: {
    id: "service-gig-schema-legacy-candidate-2026-08-01",
    version: "0.1.0-candidate.2",
    artifactPath:
      "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
    sha256: "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
    sourceKey: "legacyGig",
  },
  legacyBriefSchema: {
    id: "service-brief-schema-arabic-editorial-candidate-2026-08-05",
    version: "0.1.0-candidate.3",
    artifactPath:
      "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
    sha256: "e024b9d48dc3804b5fa14d3175b49fed7ecd2feee25704000b416589b450330d",
    sourceKey: "legacyBrief",
  },
  gigSchemaCandidate: {
    id: SERVICE_VNX1_C_GIG_ID,
    version: SERVICE_VNX1_C_GIG_VERSION,
    artifactPath:
      "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
    sha256: "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80",
    sourceKey: "gig",
  },
  briefSchemaCandidate: {
    id: SERVICE_VNX1_C_BRIEF_ID,
    version: SERVICE_VNX1_C_BRIEF_VERSION,
    artifactPath:
      "data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json",
    sha256: "c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8",
    sourceKey: "brief",
  },
} as const)

const POINTER_EXPECTATIONS = Object.freeze({
  bundleManifest: {
    artifactPath: "data/taxonomy/services/service-release-bundle.release-manifest.json",
    sha256: "de617c24960ebd5e69690bd5c8ad3a12cd1eda3af5d64f2ee180abbe6df5aa17",
    currentReviewId: "service-release-bundle-review-candidate-2026-08-06",
  },
  reviewBundle: {
    artifactPath:
      "data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json",
    sha256: "12eafacd6eee96d8032c5723c3aadd4624f2b9c052be93b983f8c6d7c49874ba",
  },
  taxonomyManifest: {
    artifactPath: "data/taxonomy/services/service-taxonomy.release-manifest.json",
    sha256: "63013dd1285268e9c1cf2d20102488c6346d45ee166bccc65a3dae392933bfa9",
    currentReviewId: "service-taxonomy-legacy-core-candidate-2026-07-30",
  },
  gigManifest: {
    artifactPath: "data/taxonomy/services/service-gig-schema.release-manifest.json",
    sha256: "149539cc27cdc5fa9e41ddc483f90aefb11c104b165d21e5a460ec709a305480",
    currentReviewId: "service-gig-schema-legacy-candidate-2026-08-01",
  },
  briefManifest: {
    artifactPath: "data/taxonomy/services/service-brief-schema.release-manifest.json",
    sha256: "44278d57e604f4b2768e862c6d65fd66b23c18b0bfe4aa41041130ed6bd619b8",
    currentReviewId: "service-brief-schema-arabic-editorial-candidate-2026-08-05",
  },
  availabilityManifest: {
    artifactPath:
      "data/taxonomy/services/service-launch-availability.release-manifest.json",
    sha256: "0b5dab581ea1f7e25a1c72374a311e09db7c7e1531d38495682d044d43350ab9",
    currentReviewId:
      "service-launch-availability-review-candidate-2026-08-05-3",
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
    reject(`${context}: exact cross-component authority mismatch`)
  }
}

function sourceRecord(
  sources: ServiceVnx1CCrossValidationSources,
  key: string
): JsonRecord {
  if (key === "brief") return record(sources.brief, "brief")
  if (key === "gig") return record(sources.briefSources.gig, "gig")
  if (key === "expansion") {
    return record(sources.briefSources.gigSources.expansion, "expansion")
  }
  const expansionSources = sources.briefSources.gigSources.expansionSources
  const source = expansionSources[
    key as keyof Omit<typeof expansionSources, "actualSha256">
  ]
  return record(source, key)
}

function actualAuthoritySha(
  sources: ServiceVnx1CCrossValidationSources,
  sourceKey: string
): string {
  if (sourceKey === "brief") return sources.actualBriefSha256
  if (sourceKey === "gig") return sources.briefSources.actualGigSha256
  if (sourceKey === "expansion") {
    return sources.briefSources.gigSources.actualExpansionSha256
  }
  const hashes = sources.briefSources.gigSources.expansionSources.actualSha256
  return hashes[sourceKey as keyof typeof hashes]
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

export function validateServiceVnx1CGigBriefAuthorityManifest(
  value: unknown,
  sources: ServiceVnx1CCrossValidationSources
): ServiceVnx1CGigBriefAuthorityManifest {
  const candidate = record(value, "manifest")
  allowedKeys(
    candidate,
    [
      "schema",
      "release",
      "pinnedAuthorities",
      "compositionContract",
      "pointerGuard",
      "securityReview",
      "compositionSummary",
    ],
    "manifest"
  )
  if (candidate.schema !== SERVICE_VNX1_C_MANIFEST_SCHEMA) {
    reject("manifest.schema: unsupported exact schema")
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
      "ownerApproved",
      "runtimeActive",
      "publishReady",
    ],
    "release"
  )
  exactJson(
    release,
    {
      id: SERVICE_VNX1_C_MANIFEST_ID,
      domain: "services",
      version: SERVICE_VNX1_C_MANIFEST_VERSION,
      status: "candidate",
      generatedAt: "2026-08-10",
      timezone: "Asia/Riyadh",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    "release"
  )

  const brief = validateServiceVnx1CBriefCandidate(
    sources.brief,
    sources.briefSources
  )
  const gig = sources.briefSources.gig as ServiceVnx1CGigCandidate
  const expansion = sources.briefSources.gigSources
    .expansion as ServiceVnx1CExpansionAuthority
  const structure = record(
    sources.briefSources.gigSources.expansionSources.structure,
    "structure"
  )
  const migration = record(
    sources.briefSources.gigSources.expansionSources.migration,
    "migration"
  )

  const pins = record(candidate.pinnedAuthorities, "pinnedAuthorities")
  allowedKeys(pins, Object.keys(AUTHORITY_PIN_EXPECTATIONS), "pinnedAuthorities")
  for (const [pinKey, expected] of Object.entries(AUTHORITY_PIN_EXPECTATIONS)) {
    const context = `pinnedAuthorities.${pinKey}`
    const pin = record(pins[pinKey], context)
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
    if (actualAuthoritySha(sources, expected.sourceKey) !== expected.sha256) {
      reject(`${context}: actual SHA-256 mismatch`)
    }
    const sourceRelease = record(
      sourceRecord(sources, expected.sourceKey).release,
      `${expected.sourceKey}.release`
    )
    if (
      sourceRelease.id !== expected.id ||
      sourceRelease.version !== expected.version
    ) {
      reject(`${context}: embedded release mismatch`)
    }
  }

  const compositionContract = record(
    candidate.compositionContract,
    "compositionContract"
  )
  exactJson(
    compositionContract,
    {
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
    "compositionContract"
  )

  const categories = array(structure.categories, "structure.categories").map(
    (item, index) => record(item, `structure.categories[${index}]`)
  )
  const rootKeys = categories
    .filter((category) => category.nodeType === "root")
    .map((category) => String(category.key))
  const groupKeys = categories
    .filter((category) => category.nodeType === "group")
    .map((category) => String(category.key))
  const leafKeys = categories
    .filter(
      (category) =>
        category.nodeType === "leaf" && category.selectable === true
    )
    .map((category) => String(category.key))
  const expansionLeafKeys = expansion.leaves.map((leaf) => leaf.leafKey)
  exactJson(expansionLeafKeys, leafKeys, "structure/expansion leaf set")
  exactJson(Object.keys(gig.categorySpecs), leafKeys, "structure/Gig leaf set")
  exactJson(Object.keys(brief.categoryBriefSpecs), leafKeys, "structure/Brief leaf set")
  for (const key of [...rootKeys, ...groupKeys]) {
    if (gig.categorySpecs[key] || brief.categoryBriefSpecs[key]) {
      reject(`Non-leaf category spec is forbidden: ${key}`)
    }
  }

  for (const leafKey of leafKeys) {
    const fields = brief.categoryBriefSpecs[leafKey]
    const fieldKeys = fields.map((field) => field.sectionKey)
    const template = brief.buyerRequirementTemplates[leafKey]
    exactJson(template.definitionKeys, fieldKeys, `${leafKey}: buyer definition bridge`)
    exactJson(template.selectedKeys, fieldKeys, `${leafKey}: buyer selected bridge`)
    for (const key of template.mandatoryKeys) {
      if (!fieldKeys.includes(key)) {
        reject(`${leafKey}: unresolved mandatory buyer requirement ${key}`)
      }
    }
  }

  const migrationMappings = array(migration.mappings, "migration.mappings").map(
    (item, index) => record(item, `migration.mappings[${index}]`)
  )
  const deferredRows = migrationMappings.filter(
    (row) => row.proposedAction === "REVIEW_REQUIRED"
  )
  if (
    deferredRows.length !== 65 ||
    deferredRows.some((row) => array(row.targetIds, "migration.targetIds").length !== 0) ||
    expansion.leaves.some(
      (leaf) => leaf.vocabularyDependencies.requiredResolvedTargetIds.length !== 0
    )
  ) {
    reject("Deferred B2B source rows were promoted or drifted")
  }

  const pointerGuard = record(candidate.pointerGuard, "pointerGuard")
  const bundleManifest = record(
    sources.pointerAuthorities.bundleManifest,
    "bundleManifest"
  )
  const reviewBundle = record(
    sources.pointerAuthorities.reviewBundle,
    "reviewBundle"
  )
  const reviewComponents = record(reviewBundle.components, "reviewBundle.components")
  const componentNames = Object.keys(reviewComponents)
  exactJson(
    componentNames,
    ["taxonomy", "gigSchema", "briefSchema", "availability"],
    "reviewBundle component set"
  )
  if (componentNames.length !== 4) reject("A fifth Services bundle component is forbidden")
  if (
    bundleManifest.currentReviewBundleId !==
      POINTER_EXPECTATIONS.bundleManifest.currentReviewId
  ) {
    reject("Services bundle review pointer moved")
  }

  for (const key of [
    "taxonomyManifest",
    "gigManifest",
    "briefManifest",
    "availabilityManifest",
  ] as const) {
    const manifest = record(sources.pointerAuthorities[key], key)
    const expected = POINTER_EXPECTATIONS[key]
    if (manifest.currentReviewReleaseId !== expected.currentReviewId) {
      reject(`${key}: review pointer moved`)
    }
    const entries = array(manifest.releases, `${key}.releases`)
    if (
      entries.some((raw, index) => {
        const entry = record(raw, `${key}.releases[${index}]`)
        return (
          entry.id === SERVICE_VNX1_C_GIG_ID ||
          entry.id === SERVICE_VNX1_C_BRIEF_ID ||
          entry.id === SERVICE_VNX1_C_MANIFEST_ID
        )
      })
    ) {
      reject(`${key}: VNX1-C candidate was listed in a runtime manifest`)
    }
  }

  const expectedPointerGuard = {
    bundleManifest: {
      artifactPath: POINTER_EXPECTATIONS.bundleManifest.artifactPath,
      sha256: POINTER_EXPECTATIONS.bundleManifest.sha256,
      currentReviewId: POINTER_EXPECTATIONS.bundleManifest.currentReviewId,
      currentPublishedId: null,
    },
    reviewBundle: {
      artifactPath: POINTER_EXPECTATIONS.reviewBundle.artifactPath,
      sha256: POINTER_EXPECTATIONS.reviewBundle.sha256,
      componentNames,
    },
    taxonomyManifest: {
      artifactPath: POINTER_EXPECTATIONS.taxonomyManifest.artifactPath,
      sha256: POINTER_EXPECTATIONS.taxonomyManifest.sha256,
      currentReviewId: POINTER_EXPECTATIONS.taxonomyManifest.currentReviewId,
      currentPublishedId: null,
    },
    gigManifest: {
      artifactPath: POINTER_EXPECTATIONS.gigManifest.artifactPath,
      sha256: POINTER_EXPECTATIONS.gigManifest.sha256,
      currentReviewId: POINTER_EXPECTATIONS.gigManifest.currentReviewId,
      currentPublishedId: null,
    },
    briefManifest: {
      artifactPath: POINTER_EXPECTATIONS.briefManifest.artifactPath,
      sha256: POINTER_EXPECTATIONS.briefManifest.sha256,
      currentReviewId: POINTER_EXPECTATIONS.briefManifest.currentReviewId,
      currentPublishedId: null,
    },
    availabilityManifest: {
      artifactPath: POINTER_EXPECTATIONS.availabilityManifest.artifactPath,
      sha256: POINTER_EXPECTATIONS.availabilityManifest.sha256,
      currentReviewId: POINTER_EXPECTATIONS.availabilityManifest.currentReviewId,
      currentPublishedId: null,
    },
    vnx1CArtifactsListedInRuntimeManifests: false,
  }
  exactJson(pointerGuard, expectedPointerGuard, "pointerGuard")

  exactJson(
    record(candidate.securityReview, "securityReview"),
    {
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
    "securityReview"
  )

  const requiredServiceTypeGroupCounts = Object.fromEntries(
    gig.serviceTypeGroups.map((raw) => {
      const group = raw as Readonly<{ key: string }>
      return [
        group.key,
        Object.values(gig.categorySpecs).filter(
          (spec) =>
            spec.serviceType.required &&
            spec.serviceType.groupKey === group.key
        ).length,
      ]
    })
  )
  const materializedFields = Object.values(brief.categoryBriefSpecs).flat()
  const expectedSummary = {
    structure: {
      nodeCount: categories.length,
      rootCount: rootKeys.length,
      groupCount: groupKeys.length,
      selectableLeafCount: leafKeys.length,
    },
    leafCoverage: {
      expansion: expansion.leaves.length,
      gig: Object.keys(gig.categorySpecs).length,
      brief: Object.keys(brief.categoryBriefSpecs).length,
      orphanCategoryCount: 0,
      rootOrGroupSpecCount: 0,
    },
    expansionModeCounts: countBy(
      expansion.leaves,
      (leaf) => leaf.expansionMode
    ),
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
      briefMaterializedFieldReferences: materializedFields.length,
      briefRequiredFieldReferences: materializedFields.filter(
        (field) => field.required
      ).length,
      briefOptionalFieldReferences: materializedFields.filter(
        (field) => !field.required
      ).length,
      briefCategorySpecificFieldReferences: expansion.leaves.reduce(
        (total, leaf) =>
          total + leaf.clientBrief.categorySpecificFieldKeys.length,
        0
      ),
    },
    packageModeCounts: countBy(
      Object.values(gig.categorySpecs),
      (spec) => spec.pricingModeDefault
    ),
    serviceTypes: {
      groupCount: gig.serviceTypeGroups.length,
      requiredLeafCount: Object.values(gig.categorySpecs).filter(
        (spec) => spec.serviceType.required
      ).length,
      noServiceTypeLeafCount: Object.values(gig.categorySpecs).filter(
        (spec) => !spec.serviceType.required
      ).length,
      requiredLeafCountsByGroup: requiredServiceTypeGroupCounts,
    },
    brief: {
      buyerRequirementTemplateCount: Object.keys(
        brief.buyerRequirementTemplates
      ).length,
      fileFieldReferenceCount: materializedFields.filter(
        (field) => field.inputType === "file"
      ).length,
      governedUploadReferenceCount: materializedFields.filter(
        (field) => field.uploadPurpose === "client_brief_attachment"
      ).length,
      linkFieldReferenceCount: materializedFields.filter(
        (field) => field.inputType === "links"
      ).length,
      marketplaceCompatibilityActiveFieldCount: 0,
    },
    translationReview: {
      leafCount: expansion.leaves.filter(
        (leaf) => leaf.policy.translationReviewRequired
      ).length,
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
      safetyReviewLeafCount: expansion.leaves.filter(
        (leaf) => leaf.policy.safetyReviewRequired
      ).length,
      credentialPolicyLeafCount: expansion.leaves.filter(
        (leaf) => leaf.policy.credentialPolicyRequired
      ).length,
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
      deferredSourceCount: deferredRows.length,
      promotedDeferredSourceCount: 0,
      unresolvedRequiredTargetCount: 0,
    },
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
  }
  const summary = record(candidate.compositionSummary, "compositionSummary")
  allowedKeys(summary, Object.keys(expectedSummary), "compositionSummary")
  exactJson(summary, expectedSummary, "compositionSummary")

  return value as ServiceVnx1CGigBriefAuthorityManifest
}
