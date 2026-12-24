import type { ServiceReleaseBundleData } from "@/lib/taxonomy/data/service-release-bundle-types"
import { validateServiceReleaseBundleData } from "@/lib/taxonomy/data/service-release-bundle-validation"
import {
  SERVICE_VNX1_D_AVAILABILITY_ID,
  SERVICE_VNX1_D_AVAILABILITY_SCHEMA,
  SERVICE_VNX1_D_AVAILABILITY_STATES,
  SERVICE_VNX1_D_AVAILABILITY_VERSION,
  SERVICE_VNX1_D_BUNDLE_ID,
  SERVICE_VNX1_D_BUNDLE_VERSION,
  SERVICE_VNX1_D_DELIVERY_MODES,
  SERVICE_VNX1_D_EXPANSION_MODES,
  SERVICE_VNX1_D_FACET_ID,
  SERVICE_VNX1_D_FACET_SCHEMA,
  SERVICE_VNX1_D_FACET_VERSION,
  SERVICE_VNX1_D_MANIFEST_ID,
  SERVICE_VNX1_D_MANIFEST_SCHEMA,
  SERVICE_VNX1_D_MANIFEST_VERSION,
  SERVICE_VNX1_D_MOBILE_ID,
  SERVICE_VNX1_D_MOBILE_SCHEMA,
  SERVICE_VNX1_D_MOBILE_VERSION,
  SERVICE_VNX1_D_TAXONOMY_ID,
  SERVICE_VNX1_D_TAXONOMY_SCHEMA,
  SERVICE_VNX1_D_TAXONOMY_VERSION,
  type ServiceVnx1DAvailabilityCandidate,
  type ServiceVnx1DAvailabilityState,
  type ServiceVnx1DFacetAuthority,
  type ServiceVnx1DFacetDefinition,
  type ServiceVnx1DFacetQuery,
  type ServiceVnx1DMobileExport,
  type ServiceVnx1DTaxonomyComposition,
} from "@/lib/taxonomy/data/service-vnx1-d-types"

type JsonRecord = Record<string, unknown>

const SHA256_RE = /^[a-f0-9]{64}$/
const SAFE_PUBLIC_KEY_RE = /^[a-z][a-z0-9-]*$/
const SAFE_FACET_ID_RE = /^facet\.[a-z][a-z0-9-]*$/
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"])
const FORBIDDEN_PUBLIC_KEY_FRAGMENTS = [
  "brief-answer",
  "credential-document",
  "exact-address",
  "phone-number",
  "email-address",
  "contact",
  "payment",
  "refund",
  "settlement",
  "upload-id",
  "r2-key",
  "signed-url",
  "admin-note",
  "owner-note",
] as const
const FORBIDDEN_PUBLIC_NORMALIZED_KEYS = new Set([
  "__proto__",
  "prototype",
  "constructor",
  "clientbriefanswer",
  "clientbriefanswers",
  "privatebriefanswer",
  "privatebriefanswers",
  "privateevidencerequirement",
  "privateevidencerequirements",
  "rawcredentialfile",
  "rawcredentialfiles",
  "credentialdocument",
  "credentialdocuments",
  "owneronlypolicynotes",
  "ownernote",
  "ownernotes",
  "adminnote",
  "adminnotes",
  "phonenumber",
  "emailaddress",
  "contact",
  "contactdata",
  "payment",
  "paymentdata",
  "refund",
  "refunddata",
  "settlement",
  "settlementdata",
  "rawuploadid",
  "rawuploadids",
  "rawr2key",
  "rawr2keys",
  "rawstorage",
  "rawstoragereference",
  "signedurl",
  "signedurls",
  "secret",
  "secrets",
  "exactaddress",
  "preciseaddress",
])

// Constructed to keep curation authorities as data references rather than
// source-level runtime import specifiers (a boundary pinned by legacy tests).
const VNX1_D_CURATION_ROOT = ["data", "taxonomy", "services", "curation"].join(
  "/"
)

const VNX1_D_ARTIFACT_PATHS = {
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  taxonomy:
    "data/taxonomy/services/releases/service-taxonomy-vnext-composition-candidate-2026-08-10.json",
  availability:
    "data/taxonomy/services/releases/service-launch-availability-vnext-candidate-2026-08-10.json",
  facets: `${VNX1_D_CURATION_ROOT}/service-public-facets-vnext-candidate-2026-08-10.json`,
  mobile:
    "data/taxonomy/mobile/service-taxonomy-vnext-mobile-development-candidate-2026-08-10.json",
  bundle:
    "data/taxonomy/services/releases/service-release-bundle-vnext-review-candidate-2026-08-10.json",
  expansion: `${VNX1_D_CURATION_ROOT}/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json`,
  legacyAvailability:
    "data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-3.json",
  gig: "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
  brief:
    "data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json",
  vocabulary: `${VNX1_D_CURATION_ROOT}/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json`,
  migration: `${VNX1_D_CURATION_ROOT}/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json`,
  b2bManifest: `${VNX1_D_CURATION_ROOT}/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json`,
  vnx1CManifest: `${VNX1_D_CURATION_ROOT}/service-vnx1-c-gig-brief-authority-manifest-2026-08-10.json`,
  bundleManifest:
    "data/taxonomy/services/service-release-bundle.release-manifest.json",
  reviewBundle:
    "data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json",
  taxonomyManifest:
    "data/taxonomy/services/service-taxonomy.release-manifest.json",
  gigManifest:
    "data/taxonomy/services/service-gig-schema.release-manifest.json",
  briefManifest:
    "data/taxonomy/services/service-brief-schema.release-manifest.json",
  availabilityManifest:
    "data/taxonomy/services/service-launch-availability.release-manifest.json",
} as const

export class ServiceVnx1DValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceVnx1DValidationError"
  }
}

function reject(message: string): never {
  throw new ServiceVnx1DValidationError(message)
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

function exactKeys(
  value: JsonRecord,
  expected: readonly string[],
  context: string
): void {
  const actual = Object.keys(value)
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  ) {
    reject(`${context}: exact keys required (${expected.join(", ")})`)
  }
}

function nonBlank(value: unknown, context: string): string {
  if (typeof value !== "string" || !value.trim()) {
    reject(`${context}: expected non-blank string`)
  }
  return value
}

function integer(value: unknown, context: string): number {
  if (!Number.isInteger(value)) reject(`${context}: expected integer`)
  return value as number
}

function exact(value: unknown, expected: unknown, context: string): void {
  if (JSON.stringify(value) !== JSON.stringify(expected)) {
    reject(`${context}: exact authority mismatch`)
  }
}

function countBy(values: readonly string[]): Record<string, number> {
  return Object.fromEntries(
    [...new Set(values)]
      .sort((left, right) => left.localeCompare(right, "en"))
      .map((value) => [value, values.filter((item) => item === value).length])
  )
}

function validateSha(value: unknown, context: string): void {
  if (typeof value !== "string" || !SHA256_RE.test(value)) {
    reject(`${context}: expected lowercase SHA-256`)
  }
}

function validateCandidateRelease(
  value: unknown,
  expected: { id: string; version: string },
  context: string,
  extraKeys: readonly string[] = []
): JsonRecord {
  const release = record(value, context)
  exactKeys(
    release,
    [
      "id",
      "domain",
      "version",
      "status",
      "generatedAt",
      "timezone",
      ...extraKeys,
      "ownerApproved",
      "runtimeActive",
      "publishReady",
    ],
    context
  )
  if (
    release.id !== expected.id ||
    release.domain !== "services" ||
    release.version !== expected.version ||
    release.status !== "candidate" ||
    release.generatedAt !== "2026-08-10" ||
    release.timezone !== "Asia/Riyadh" ||
    release.ownerApproved !== false ||
    release.runtimeActive !== false ||
    release.publishReady !== false
  ) {
    reject(`${context}: candidate posture drift`)
  }
  return release
}

function validatePin(value: unknown, context: string): JsonRecord {
  const pin = record(value, context)
  exactKeys(pin, ["id", "version", "artifactPath", "sha256"], context)
  nonBlank(pin.id, `${context}.id`)
  nonBlank(pin.version, `${context}.version`)
  nonBlank(pin.artifactPath, `${context}.artifactPath`)
  validateSha(pin.sha256, `${context}.sha256`)
  return pin
}

function expectedPin(
  source: unknown,
  artifactPath: string,
  sha256: string,
  context: string
): JsonRecord {
  validateSha(sha256, `${context}.sha256`)
  const release = record(record(source, context).release, `${context}.release`)
  return {
    id: nonBlank(release.id, `${context}.release.id`),
    version: nonBlank(release.version, `${context}.release.version`),
    artifactPath,
    sha256,
  }
}

function validateExactPinSet(
  value: unknown,
  expected: Readonly<Record<string, JsonRecord>>,
  context: string
): void {
  const pins = record(value, context)
  exactKeys(pins, Object.keys(expected), context)
  for (const [key, expectedValue] of Object.entries(expected)) {
    const pin = validatePin(pins[key], `${context}.${key}`)
    exact(pin, expectedValue, `${context}.${key}`)
  }
}

function unsafeKeyScan(value: unknown, context: string): void {
  const pending: { value: unknown; context: string; depth: number }[] = [
    { value, context, depth: 0 },
  ]
  let visitedNodeCount = 0
  while (pending.length > 0) {
    const current = pending.pop()!
    visitedNodeCount += 1
    if (visitedNodeCount > 10_000 || current.depth > 64) {
      reject(`${context}: dynamic shape exceeds validation budget`)
    }
    if (Array.isArray(current.value)) {
      for (let index = current.value.length - 1; index >= 0; index -= 1) {
        pending.push({
          value: current.value[index],
          context: `${current.context}[${index}]`,
          depth: current.depth + 1,
        })
      }
      continue
    }
    if (current.value === null || typeof current.value !== "object") continue
    const candidate = record(current.value, current.context)
    const keys = Object.keys(candidate)
    for (let index = keys.length - 1; index >= 0; index -= 1) {
      const key = keys[index]
      if (UNSAFE_KEYS.has(key) || key.startsWith("$") || key.includes(".")) {
        reject(`${current.context}: unsafe dynamic key ${key}`)
      }
      pending.push({
        value: candidate[key],
        context: `${current.context}.${key}`,
        depth: current.depth + 1,
      })
    }
  }
}

function scanForbiddenPublicKeys(value: unknown, context: string): void {
  const pending: { value: unknown; context: string; depth: number }[] = [
    { value, context, depth: 0 },
  ]
  let visitedNodeCount = 0
  while (pending.length > 0) {
    const current = pending.pop()!
    visitedNodeCount += 1
    if (visitedNodeCount > 100_000 || current.depth > 128) {
      reject(`${context}: public projection exceeds validation budget`)
    }
    if (Array.isArray(current.value)) {
      for (let index = current.value.length - 1; index >= 0; index -= 1) {
        pending.push({
          value: current.value[index],
          context: `${current.context}[${index}]`,
          depth: current.depth + 1,
        })
      }
      continue
    }
    if (current.value === null || typeof current.value !== "object") continue
    const candidate = record(current.value, current.context)
    for (const [key, child] of Object.entries(candidate)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "")
      if (FORBIDDEN_PUBLIC_NORMALIZED_KEYS.has(normalized)) {
        reject(`${current.context}: private field leaked (${key})`)
      }
      pending.push({
        value: child,
        context: `${current.context}.${key}`,
        depth: current.depth + 1,
      })
    }
  }
}

function titleCase(value: string): string {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function structureFacts(value: unknown): {
  leafKeys: string[]
  rootCount: number
  groupCount: number
  nodeCount: number
} {
  const structure = record(value, "structure")
  const categories = array(structure.categories, "structure.categories").map(
    (item, index) => record(item, `structure.categories[${index}]`)
  )
  return {
    nodeCount: categories.length,
    rootCount: categories.filter((item) => item.nodeType === "root").length,
    groupCount: categories.filter((item) => item.nodeType === "group").length,
    leafKeys: categories
      .filter((item) => item.nodeType === "leaf" && item.selectable === true)
      .map((item) => nonBlank(item.key, "structure leaf key")),
  }
}

export function validateServiceVnx1DTaxonomyComposition(
  value: unknown,
  sources: {
    structure: unknown
    vocabulary: unknown
    migration: unknown
    b2bManifest: unknown
    actualSha256: Readonly<Record<string, string>>
  }
): ServiceVnx1DTaxonomyComposition {
  const candidate = record(value, "taxonomy composition")
  exactKeys(
    candidate,
    ["schema", "release", "components", "compositionContract", "summary"],
    "taxonomy composition"
  )
  if (candidate.schema !== SERVICE_VNX1_D_TAXONOMY_SCHEMA) {
    reject("taxonomy composition: unsupported schema")
  }
  validateCandidateRelease(
    candidate.release,
    {
      id: SERVICE_VNX1_D_TAXONOMY_ID,
      version: SERVICE_VNX1_D_TAXONOMY_VERSION,
    },
    "taxonomy composition.release"
  )

  const components = record(candidate.components, "taxonomy components")
  exactKeys(
    components,
    [
      "structureCandidate",
      "b2bVocabularyCandidate",
      "b2bMigrationCandidate",
      "b2bAuthorityManifest",
    ],
    "taxonomy components"
  )
  validateExactPinSet(
    components,
    {
      structureCandidate: expectedPin(
        sources.structure,
        VNX1_D_ARTIFACT_PATHS.structure,
        sources.actualSha256.structureCandidate,
        "taxonomy structure"
      ),
      b2bVocabularyCandidate: expectedPin(
        sources.vocabulary,
        VNX1_D_ARTIFACT_PATHS.vocabulary,
        sources.actualSha256.b2bVocabularyCandidate,
        "taxonomy vocabulary"
      ),
      b2bMigrationCandidate: expectedPin(
        sources.migration,
        VNX1_D_ARTIFACT_PATHS.migration,
        sources.actualSha256.b2bMigrationCandidate,
        "taxonomy migration"
      ),
      b2bAuthorityManifest: expectedPin(
        sources.b2bManifest,
        VNX1_D_ARTIFACT_PATHS.b2bManifest,
        sources.actualSha256.b2bAuthorityManifest,
        "taxonomy B2B manifest"
      ),
    },
    "taxonomy components"
  )

  const facts = structureFacts(sources.structure)
  if (
    facts.nodeCount !== 198 ||
    facts.rootCount !== 14 ||
    facts.groupCount !== 48 ||
    facts.leafKeys.length !== 136
  ) {
    reject("taxonomy composition: structure totals drift")
  }
  const vocabulary = record(sources.vocabulary, "vocabulary")
  const registries = record(vocabulary.registries, "vocabulary.registries")
  if (Object.keys(registries).length !== 12) {
    reject("taxonomy composition: twelve registries required")
  }
  const migration = record(sources.migration, "migration")
  const mappings = array(migration.mappings, "migration.mappings")
  const deferred = mappings.filter(
    (item, index) =>
      record(item, `migration.mappings[${index}]`).proposedAction ===
      "REVIEW_REQUIRED"
  )
  if (mappings.length !== 700 || deferred.length !== 65) {
    reject("taxonomy composition: migration/deferred totals drift")
  }
  if (
    deferred.some(
      (item, index) =>
        array(
          record(item, `deferred[${index}]`).targetIds,
          `deferred[${index}].targetIds`
        ).length !== 0
    )
  ) {
    reject("taxonomy composition: deferred source was promoted")
  }

  const contract = record(candidate.compositionContract, "compositionContract")
  exact(
    contract,
    {
      bindingMode: "EXACT_SHA_REFERENCE_COMPOSITION",
      structureOnlyInput: true,
      materializedLegacySkills: false,
      flattenedSemanticRegistries: false,
      categoryApplicabilityPreserved: true,
      replacementDeprecationPreserved: true,
      semanticRelationshipsPreserved: true,
      runtimeManifestRegistration: false,
      runtimeResolvableById: false,
    },
    "compositionContract"
  )
  const registryCounts = Object.fromEntries(
    Object.entries(registries).map(([key, rawEntries]) => [
      key,
      array(rawEntries, `vocabulary.registries.${key}`).length,
    ])
  )
  const targets = Object.entries(registries).flatMap(([key, rawEntries]) =>
    array(rawEntries, `vocabulary.registries.${key}`).map((rawEntry, index) =>
      record(rawEntry, `vocabulary.registries.${key}[${index}]`)
    )
  )
  const activeTargetCount = targets.filter((target) => {
    if (target.replacementMetadata == null) return true
    return !Object.hasOwn(
      record(target.replacementMetadata, "replacementMetadata"),
      "canonicalId"
    )
  }).length
  exact(
    candidate.summary,
    {
      structure: {
        nodeCount: facts.nodeCount,
        rootCount: facts.rootCount,
        groupCount: facts.groupCount,
        selectableLeafCount: facts.leafKeys.length,
      },
      semanticVocabulary: {
        registryCount: Object.keys(registries).length,
        registryCounts,
        targetCount: targets.length,
        activeTargetCount,
        semanticRelationshipCount: array(
          vocabulary.semanticRelationships,
          "vocabulary.semanticRelationships"
        ).length,
        semanticRelationshipRetirementCount: array(
          vocabulary.semanticRelationshipRetirements,
          "vocabulary.semanticRelationshipRetirements"
        ).length,
        crossRegistryRelationshipCount: array(
          vocabulary.crossRegistryRelationships,
          "vocabulary.crossRegistryRelationships"
        ).length,
        allNativeReviewRequired: targets.every(
          (target) => target.nativeReviewRequired === true
        ),
      },
      migration: {
        sourceRowCount: mappings.length,
        resolvedSourceRowCount: mappings.length - deferred.length,
        deferredSourceRowCount: deferred.length,
        promotedDeferredSourceRowCount: 0,
        arabicCollisionCount: array(
          migration.arabicLabelCollisions,
          "migration.arabicLabelCollisions"
        ).length,
      },
      structureOnlyInput: true,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    "taxonomy composition.summary"
  )
  return value as ServiceVnx1DTaxonomyComposition
}

export function validateServiceVnx1DAvailabilityCandidate(
  value: unknown,
  sources: {
    structure: unknown
    expansion: unknown
    legacyAvailability: unknown
    gig: unknown
    brief: unknown
    taxonomyComponent: unknown
    vnx1CManifest: unknown
    actualSha256: Readonly<{
      taxonomyComponent: string
      expansion: string
      legacyAvailability: string
      gig: string
      brief: string
      vnx1CManifest: string
    }>
  }
): ServiceVnx1DAvailabilityCandidate {
  const candidate = record(value, "availability")
  exactKeys(
    candidate,
    ["schema", "release", "pinnedAuthorities", "entries", "summary"],
    "availability"
  )
  if (candidate.schema !== SERVICE_VNX1_D_AVAILABILITY_SCHEMA) {
    reject("availability: unsupported schema")
  }
  validateCandidateRelease(
    candidate.release,
    {
      id: SERVICE_VNX1_D_AVAILABILITY_ID,
      version: SERVICE_VNX1_D_AVAILABILITY_VERSION,
    },
    "availability.release"
  )
  validateExactPinSet(
    candidate.pinnedAuthorities,
    {
      taxonomyComponent: expectedPin(
        sources.taxonomyComponent,
        VNX1_D_ARTIFACT_PATHS.taxonomy,
        sources.actualSha256.taxonomyComponent,
        "taxonomy component"
      ),
      leafExpansionAuthority: expectedPin(
        sources.expansion,
        VNX1_D_ARTIFACT_PATHS.expansion,
        sources.actualSha256.expansion,
        "leaf expansion"
      ),
      legacyAvailabilityCandidate: expectedPin(
        sources.legacyAvailability,
        VNX1_D_ARTIFACT_PATHS.legacyAvailability,
        sources.actualSha256.legacyAvailability,
        "legacy availability"
      ),
      gigSchemaCandidate: expectedPin(
        sources.gig,
        VNX1_D_ARTIFACT_PATHS.gig,
        sources.actualSha256.gig,
        "Gig candidate"
      ),
      briefSchemaCandidate: expectedPin(
        sources.brief,
        VNX1_D_ARTIFACT_PATHS.brief,
        sources.actualSha256.brief,
        "Brief candidate"
      ),
      vnx1CAuthorityManifest: expectedPin(
        sources.vnx1CManifest,
        VNX1_D_ARTIFACT_PATHS.vnx1CManifest,
        sources.actualSha256.vnx1CManifest,
        "VNX1-C manifest"
      ),
    },
    "availability pins"
  )

  const facts = structureFacts(sources.structure)
  const leafSet = new Set(facts.leafKeys)
  const structure = record(sources.structure, "availability structure")
  const categoryByKey = new Map(
    array(structure.categories, "availability structure categories").map(
      (item, index) => {
        const category = record(
          item,
          `availability structure categories[${index}]`
        )
        return [String(category.key), category] as const
      }
    )
  )
  const expansion = record(sources.expansion, "expansion")
  const expansionLeaves = array(expansion.leaves, "expansion.leaves").map(
    (item, index) => record(item, `expansion.leaves[${index}]`)
  )
  const expansionByKey = new Map(
    expansionLeaves.map((leaf) => [String(leaf.leafKey), leaf])
  )
  const legacy = record(sources.legacyAvailability, "legacy availability")
  const legacyRows = array(legacy.entries, "legacy availability.entries").map(
    (item, index) => record(item, `legacy availability.entries[${index}]`)
  )
  const legacyByKey = new Map(
    legacyRows.map((row) => [
      nonBlank(row.categoryKey, "legacy categoryKey"),
      row,
    ])
  )
  const gig = record(sources.gig, "Gig candidate")
  const categoryDefaultKeys = record(
    gig.categoryDefaultKeys,
    "Gig categoryDefaultKeys"
  )
  const categorySpecs = record(gig.categorySpecs, "Gig categorySpecs")
  const subcategoryAugmentKeys = record(
    gig.subcategoryAugmentKeys,
    "Gig subcategoryAugmentKeys"
  )

  const entries = array(candidate.entries, "availability.entries").map(
    (item, index) => record(item, `availability.entries[${index}]`)
  )
  if (entries.length !== 136) reject("availability: exact 136 entries required")
  const seen = new Set<string>()
  for (const [index, entry] of entries.entries()) {
    exactKeys(
      entry,
      [
        "leafKey",
        "taxonomyNodeId",
        "rootKey",
        "groupKey",
        "labels",
        "sourceLegacyLeafKeys",
        "expansionMode",
        "legacyAvailabilityTrace",
        "candidateRecommendedState",
        "candidateSelectable",
        "effectiveRuntimeActive",
        "effectiveRuntimeSelectable",
        "supportedDeliveryModes",
        "onSiteLocationRequirement",
        "publicLocationGranularity",
        "privateLocationDetails",
        "reasonCode",
        "rationale",
        "policyClassification",
        "regulatedOrHighRisk",
        "safetyReviewRequired",
        "credentialEvidenceReviewRequired",
        "credentialPosture",
        "prohibitedUnsupportedPosture",
        "taxonomyLabelNativeReviewRequired",
        "arabicEditorialReviewRequired",
        "publicEvidenceSummary",
        "privateEvidencePolicy",
        "dependencies",
        "ownerApproved",
        "runtimeActive",
        "publishReady",
        "ownerReviewRequired",
      ],
      `availability.entries[${index}]`
    )
    const leafKey = nonBlank(
      entry.leafKey,
      `availability.entries[${index}].leafKey`
    )
    if (seen.has(leafKey)) reject(`availability: duplicate leaf ${leafKey}`)
    seen.add(leafKey)
    if (!leafSet.has(leafKey) || !expansionByKey.has(leafKey)) {
      reject(`availability: unknown leaf ${leafKey}`)
    }
    const expansionLeaf = expansionByKey.get(leafKey)!
    const category = categoryByKey.get(leafKey)!
    if (
      !SERVICE_VNX1_D_EXPANSION_MODES.includes(entry.expansionMode as never) ||
      entry.expansionMode !== expansionLeaf.expansionMode
    ) {
      reject(`availability: unknown expansion mode for ${leafKey}`)
    }
    if (
      !SERVICE_VNX1_D_AVAILABILITY_STATES.includes(
        entry.candidateRecommendedState as never
      )
    ) {
      reject(`availability: unknown state for ${leafKey}`)
    }
    const selectable = ["ENABLED", "ENABLED_SELF_DECLARED"].includes(
      String(entry.candidateRecommendedState)
    )
    if (entry.candidateSelectable !== selectable) {
      reject(`availability: candidate selectability conflict for ${leafKey}`)
    }
    if (
      entry.effectiveRuntimeActive !== false ||
      entry.effectiveRuntimeSelectable !== false ||
      entry.ownerApproved !== false ||
      entry.runtimeActive !== false ||
      entry.publishReady !== false ||
      entry.ownerReviewRequired !== true
    ) {
      reject(`availability: release posture drift for ${leafKey}`)
    }
    const deliveryModes = array(
      entry.supportedDeliveryModes,
      `availability.entries[${index}].supportedDeliveryModes`
    )
    if (
      new Set(deliveryModes).size !== deliveryModes.length ||
      deliveryModes.some(
        (mode) => !SERVICE_VNX1_D_DELIVERY_MODES.includes(mode as never)
      )
    ) {
      reject(`availability: unsupported delivery mode for ${leafKey}`)
    }
    const sourceKeys = array(
      entry.sourceLegacyLeafKeys,
      `availability.entries[${index}].sourceLegacyLeafKeys`
    )
    if (sourceKeys.some((sourceKey) => !legacyByKey.has(String(sourceKey)))) {
      reject(`availability: unknown legacy source for ${leafKey}`)
    }
    exact(
      sourceKeys,
      expansionLeaf.sourceLegacyLeafKeys,
      `${leafKey}: source trace`
    )
    if (
      entry.taxonomyNodeId !== leafKey ||
      entry.rootKey !== expansionLeaf.rootKey ||
      entry.groupKey !== expansionLeaf.groupKey ||
      entry.safetyReviewRequired !==
        record(expansionLeaf.policy, `${leafKey}.policy`)
          .safetyReviewRequired ||
      entry.credentialEvidenceReviewRequired !==
        record(expansionLeaf.policy, `${leafKey}.policy`)
          .credentialPolicyRequired
    ) {
      reject(`availability: source binding drift for ${leafKey}`)
    }
    exact(
      entry.labels,
      {
        en: record(category.labels, `${leafKey}.category labels`).en,
        ar: record(category.labels, `${leafKey}.category labels`).ar,
        nativeReviewRequired: category.nativeReviewRequired === true,
      },
      `${leafKey}: labels`
    )
    const expectedEnabled =
      entry.expansionMode === "DIRECT_REUSE" &&
      sourceKeys.length === 1 &&
      legacyByKey.get(String(sourceKeys[0]))?.proposedState === "ENABLED" &&
      expansionLeaf.structureLaunchGate === "STANDARD_POLICY_REVIEW" &&
      entry.safetyReviewRequired === false &&
      entry.credentialEvidenceReviewRequired === false
    const expectedState = expectedEnabled ? "ENABLED" : "COMING_SOON"
    if (
      entry.candidateRecommendedState !== expectedState ||
      entry.candidateSelectable !== expectedEnabled
    ) {
      reject(
        `availability: exact recommendation algorithm drift for ${leafKey}`
      )
    }
    const gigSpec = record(categorySpecs[leafKey], `${leafKey}.Gig spec`)
    const metadata = record(gigSpec.metadata, `${leafKey}.Gig metadata`)
    const composedGigKeys = new Set([
      ...array(
        categoryDefaultKeys[String(entry.rootKey)] ?? [],
        "root defaults"
      ),
      ...array(metadata.required, `${leafKey}.metadata.required`),
      ...array(metadata.optional, `${leafKey}.metadata.optional`),
      ...array(subcategoryAugmentKeys[leafKey] ?? [], `${leafKey}.augment`),
    ])
    const expectedDelivery = composedGigKeys.has("service-area-mode")
      ? ["REMOTE", "ON_SITE", "HYBRID"]
      : composedGigKeys.has("location-mode")
        ? ["REMOTE", "ON_SITE"]
        : []
    exact(deliveryModes, expectedDelivery, `${leafKey}: delivery authority`)
    const onSite = expectedDelivery.includes("ON_SITE")
    exact(
      {
        onSiteLocationRequirement: entry.onSiteLocationRequirement,
        publicLocationGranularity: entry.publicLocationGranularity,
        privateLocationDetails: entry.privateLocationDetails,
      },
      {
        onSiteLocationRequirement: onSite ? "OWNER_REVIEW_REQUIRED" : "NONE",
        publicLocationGranularity: onSite
          ? "BROAD_AREA_ONLY_IF_APPROVED"
          : "NONE",
        privateLocationDetails: onSite
          ? ["PRECISE_ADDRESS", "ENTRY_INSTRUCTIONS", "PERSONAL_CONTACT"]
          : [],
      },
      `${leafKey}: location posture`
    )
    const expectedReasonCode = expectedEnabled
      ? "DIRECT_REUSE_STANDARD_DIGITAL_CARRY_FORWARD"
      : entry.expansionMode === "DIRECT_REUSE"
        ? legacyByKey.get(String(sourceKeys[0]))?.proposedState ===
          "COMING_SOON"
          ? "DIRECT_REUSE_LEGACY_COMING_SOON_RETAINED"
          : "DIRECT_REUSE_NARROWED_FOR_VNEXT_POLICY_REVIEW"
        : `${String(entry.expansionMode)}_REQUIRES_FRESH_VNEXT_REVIEW`
    const expectedRegulatedOrHighRisk =
      expansionLeaf.structureLaunchGate !== "STANDARD_POLICY_REVIEW" ||
      entry.safetyReviewRequired === true ||
      entry.credentialEvidenceReviewRequired === true
    const expectedUnresolvedReasons = [
      ...new Set([
        `${String(entry.expansionMode)} mapping requires ${
          entry.expansionMode === "DIRECT_REUSE"
            ? "state review"
            : "fresh vNext evidence"
        }`,
        ...(sourceKeys.length > 0
          ? [
              `legacy state trace: ${sourceKeys
                .map((sourceKey) => {
                  const row = legacyByKey.get(String(sourceKey))!
                  return `${String(row.categoryKey)}=${String(row.proposedState)}`
                })
                .join(", ")}`,
            ]
          : ["no legacy availability source exists"]),
        ...(expansionLeaf.structureLaunchGate !== "STANDARD_POLICY_REVIEW"
          ? [
              `structure launch gate is ${String(expansionLeaf.structureLaunchGate)}`,
            ]
          : []),
        ...(entry.safetyReviewRequired === true
          ? ["safety review is unresolved"]
          : []),
        ...(entry.credentialEvidenceReviewRequired === true
          ? ["credential/evidence review is unresolved"]
          : []),
        ...(array(
          record(
            expansionLeaf.vocabularyDependencies,
            `${leafKey}.vocabularyDependencies`
          ).deferredSourceIds,
          `${leafKey}.deferredSourceIds`
        ).length > 0
          ? [
              `${
                array(
                  record(
                    expansionLeaf.vocabularyDependencies,
                    `${leafKey}.vocabularyDependencies`
                  ).deferredSourceIds,
                  `${leafKey}.deferredSourceIds`
                ).length
              } B2B source dependency reference(s) remain targetless`,
            ]
          : []),
        ...(onSite ? ["broad-area/on-site policy requires owner review"] : []),
        "the shared 129-field Client Brief Arabic/editorial queue is unresolved",
      ]),
    ]
    const expectedRationale = expectedEnabled
      ? `${leafKey} directly reuses ${String(sourceKeys[0])}; the legacy row was ENABLED, the vNext launch gate is standard, and no new safety or credential gate applies. VNX1-E owner/editorial review is still required.`
      : `${leafKey} remains fail-closed as COMING_SOON: ${expectedUnresolvedReasons.join("; ")}.`
    if (
      entry.reasonCode !== expectedReasonCode ||
      entry.policyClassification !== expansionLeaf.structureLaunchGate ||
      entry.regulatedOrHighRisk !== expectedRegulatedOrHighRisk ||
      entry.credentialPosture !==
        (entry.credentialEvidenceReviewRequired
          ? "POLICY_EVIDENCE_REQUIRED_PROVIDER_SUBMITTED_NOT_VERIFIED_BY_JNBK"
          : "NONE") ||
      entry.prohibitedUnsupportedPosture !==
        (expectedEnabled
          ? "NO_PROHIBITED_OR_DISABLED_AUTHORITY"
          : "FAIL_CLOSED_COMING_SOON") ||
      entry.taxonomyLabelNativeReviewRequired !==
        (category.nativeReviewRequired === true) ||
      entry.rationale !== expectedRationale
    ) {
      reject(`availability: policy rationale/posture drift for ${leafKey}`)
    }
    const trace = array(
      entry.legacyAvailabilityTrace,
      `${leafKey}.legacyAvailabilityTrace`
    ).map((item, traceIndex) =>
      record(item, `${leafKey}.legacyAvailabilityTrace[${traceIndex}]`)
    )
    if (trace.length !== sourceKeys.length) {
      reject(`availability: incomplete legacy trace for ${leafKey}`)
    }
    for (const [traceIndex, sourceKey] of sourceKeys.entries()) {
      const row = legacyByKey.get(String(sourceKey))!
      exactKeys(
        trace[traceIndex],
        ["categoryKey", "state", "carriedForward", "disposition", "rationale"],
        `${leafKey}.legacyAvailabilityTrace[${traceIndex}]`
      )
      const disposition =
        expectedEnabled ||
        (entry.expansionMode === "DIRECT_REUSE" &&
          row.proposedState === "COMING_SOON")
          ? "CARRIED"
          : entry.expansionMode === "DIRECT_REUSE"
            ? "NARROWED"
            : entry.expansionMode === "SPLIT_CHILD"
              ? "SPLIT"
              : "SUPERSEDED"
      const traceRationale =
        disposition === "CARRIED"
          ? `${String(row.categoryKey)} ${String(row.proposedState)} is retained only as this candidate recommendation; it is not owner approval or runtime authority.`
          : disposition === "NARROWED"
            ? `${String(row.categoryKey)} ${String(row.proposedState)} is narrowed because new vNext policy gates apply.`
            : disposition === "SPLIT"
              ? `${String(row.categoryKey)} contributes to split child ${leafKey}; its state is not inherited automatically.`
              : `${String(row.categoryKey)} contributes provenance to ${String(entry.expansionMode)} target ${leafKey}; its state is superseded pending fresh review.`
      exact(
        trace[traceIndex],
        {
          categoryKey: sourceKey,
          state: row.proposedState,
          carriedForward: disposition === "CARRIED",
          disposition,
          rationale: traceRationale,
        },
        `${leafKey}: legacy state trace`
      )
    }
    const evidenceSummary = record(
      entry.publicEvidenceSummary,
      `${leafKey}.publicEvidenceSummary`
    )
    exactKeys(
      evidenceSummary,
      [
        "ordinaryProfileCredentialSelfDeclarationPermitted",
        "selfDeclaredEvidenceSatisfiesCategoryGate",
        "enabledSelfDeclaredStateAuthorized",
        "jnbkReviewRequired",
        "publicationBlocked",
        "disclosure",
      ],
      `${leafKey}.publicEvidenceSummary`
    )
    if (
      evidenceSummary.ordinaryProfileCredentialSelfDeclarationPermitted !==
        true ||
      evidenceSummary.selfDeclaredEvidenceSatisfiesCategoryGate !== false ||
      evidenceSummary.enabledSelfDeclaredStateAuthorized !== false ||
      evidenceSummary.publicationBlocked !== true ||
      evidenceSummary.jnbkReviewRequired !==
        entry.credentialEvidenceReviewRequired
    ) {
      reject(`availability: public evidence posture drift for ${leafKey}`)
    }
    exact(
      evidenceSummary.disclosure,
      {
        en: "Provider-submitted credential — not verified by JNBK.",
        ar: "بيانات اعتماد مقدمة من مزود الخدمة — لم تتحقق منها جَنْبَك.",
        nativeReviewRequired: true,
      },
      `${leafKey}.publicEvidenceSummary.disclosure`
    )
    if (entry.arabicEditorialReviewRequired !== true) {
      reject(
        `availability: unresolved Brief editorial gate lost for ${leafKey}`
      )
    }
    const privateEvidence = record(
      entry.privateEvidencePolicy,
      `${leafKey}.privateEvidencePolicy`
    )
    exactKeys(
      privateEvidence,
      [
        "evidenceClasses",
        "adminReviewRequired",
        "expiryRenewalPosture",
        "releaseGate",
        "publicDocumentContentAllowed",
      ],
      `${leafKey}.privateEvidencePolicy`
    )
    if (privateEvidence.publicDocumentContentAllowed !== false) {
      reject(`availability: public evidence document content for ${leafKey}`)
    }
    const expectedEvidenceClasses = [
      ...(entry.safetyReviewRequired ? ["CATEGORY_SAFETY_REVIEW_RECORD"] : []),
      ...(entry.credentialEvidenceReviewRequired
        ? ["PROVIDER_CREDENTIAL_OR_LICENSE_EVIDENCE"]
        : []),
      ...(onSite ? ["BROAD_SERVICE_AREA_POLICY_REVIEW"] : []),
    ]
    exact(
      privateEvidence.evidenceClasses,
      expectedEvidenceClasses,
      `${leafKey}.privateEvidencePolicy.evidenceClasses`
    )
    if (
      privateEvidence.adminReviewRequired !==
        (entry.safetyReviewRequired ||
          entry.credentialEvidenceReviewRequired ||
          onSite) ||
      privateEvidence.expiryRenewalPosture !==
        (entry.credentialEvidenceReviewRequired
          ? "OWNER_POLICY_REQUIRED; earliest document expiry and at most one year if later approved"
          : "NOT_APPLICABLE") ||
      privateEvidence.releaseGate !==
        `${String(expansionLeaf.structureLaunchGate)}; VNX1-E owner decision required`
    ) {
      reject(`availability: private evidence policy drift for ${leafKey}`)
    }
    const dependencies = record(entry.dependencies, `${leafKey}.dependencies`)
    exactKeys(
      dependencies,
      [
        "b2bDeferredSourceIds",
        "gigCandidateId",
        "briefCandidateId",
        "taxonomyComponentId",
        "policyEvidenceSources",
      ],
      `${leafKey}.dependencies`
    )
    exact(
      dependencies.b2bDeferredSourceIds,
      record(
        expansionLeaf.vocabularyDependencies,
        `${leafKey}.vocabularyDependencies`
      ).deferredSourceIds,
      `${leafKey}: B2B deferred dependencies`
    )
    if (
      dependencies.gigCandidateId !==
        record(record(sources.gig, "Gig").release, "Gig release").id ||
      dependencies.briefCandidateId !==
        record(record(sources.brief, "Brief").release, "Brief release").id ||
      dependencies.taxonomyComponentId !==
        record(
          record(sources.taxonomyComponent, "taxonomy component").release,
          "taxonomy component release"
        ).id
    ) {
      reject(`availability: dependency identity drift for ${leafKey}`)
    }
    exact(
      dependencies.policyEvidenceSources,
      [
        VNX1_D_ARTIFACT_PATHS.expansion,
        VNX1_D_ARTIFACT_PATHS.legacyAvailability,
        VNX1_D_ARTIFACT_PATHS.vnx1CManifest,
      ],
      `${leafKey}: policy evidence sources`
    )
  }
  if (
    seen.size !== leafSet.size ||
    [...leafSet].some((key) => !seen.has(key))
  ) {
    reject("availability: leaf set mismatch")
  }

  const states = entries.map((entry) => String(entry.candidateRecommendedState))
  const modeCounts = countBy(
    entries.map((entry) => String(entry.expansionMode))
  )
  exact(
    modeCounts,
    { DIRECT_REUSE: 37, MERGE: 6, NET_NEW: 65, REKEY: 17, SPLIT_CHILD: 11 },
    "availability expansion-mode counts"
  )
  exact(
    countBy(states),
    { COMING_SOON: 101, ENABLED: 35 },
    "availability recommendation counts"
  )
  if (
    entries.filter((entry) => entry.safetyReviewRequired === true).length !==
      42 ||
    entries.filter((entry) => entry.credentialEvidenceReviewRequired === true)
      .length !== 27
  ) {
    reject("availability: safety/credential queues drift")
  }
  if (new Set(entries.map((entry) => String(entry.rationale))).size !== 136) {
    reject("availability: source-specific rationales required")
  }
  const deferredSourceIds = entries.flatMap((entry) =>
    array(
      record(entry.dependencies, "availability dependencies")
        .b2bDeferredSourceIds,
      "b2bDeferredSourceIds"
    ).map(String)
  )
  if (new Set(deferredSourceIds).size !== 65) {
    reject("availability: B2B deferred dependency coverage drift")
  }
  exact(
    candidate.summary,
    {
      coverage: "136/136",
      recommendationCounts: countBy(states),
      candidateSelectableCount: entries.filter(
        (entry) => entry.candidateSelectable === true
      ).length,
      effectiveRuntimeEnabledCount: 0,
      effectiveRuntimeSelectableCount: 0,
      safetyReviewCount: entries.filter(
        (entry) => entry.safetyReviewRequired === true
      ).length,
      credentialEvidenceReviewCount: entries.filter(
        (entry) => entry.credentialEvidenceReviewRequired === true
      ).length,
      enabledSelfDeclaredRecommendationCount: 0,
      ordinaryProfileCredentialSelfDeclarationPermittedCount: 136,
      selfDeclaredEvidenceSatisfiesCategoryGateCount: 0,
      deliveryModeBoundLeafCount: entries.filter(
        (entry) =>
          array(entry.supportedDeliveryModes, "delivery modes").length > 0
      ).length,
      onSiteReviewLeafCount: entries.filter(
        (entry) => entry.onSiteLocationRequirement !== "NONE"
      ).length,
      legacyAvailabilitySourceCount: legacyRows.length,
      expansionModeCounts: modeCounts,
      untracedAvailabilityMappingCount: 0,
      b2bDeferredSourceCount: 65,
      b2bDeferredPromotedCount: 0,
      ownerReviewRequiredCount: 136,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    "availability summary"
  )
  return value as ServiceVnx1DAvailabilityCandidate
}

function validateFacetDefinition(
  raw: unknown,
  index: number,
  leafSet: ReadonlySet<string>
): ServiceVnx1DFacetDefinition {
  const definition = record(raw, `facet definitions[${index}]`)
  exactKeys(
    definition,
    [
      "id",
      "publicKey",
      "labels",
      "dataType",
      "allowedValues",
      "numericRule",
      "applicableLeafKeys",
      "sourceAuthority",
      "candidateFilterEligible",
      "filterable",
      "sortable",
      "runtimeFilterable",
      "runtimeSortable",
      "cardinality",
      "maxSelections",
      "publicDtoProjection",
      "nativeReviewRequired",
      "ownerApproved",
      "provenance",
    ],
    `facet definitions[${index}]`
  )
  const id = nonBlank(definition.id, `facet definitions[${index}].id`)
  const publicKey = nonBlank(
    definition.publicKey,
    `facet definitions[${index}].publicKey`
  )
  if (!SAFE_FACET_ID_RE.test(id) || !SAFE_PUBLIC_KEY_RE.test(publicKey)) {
    reject(`facet definitions[${index}]: unsafe identity`)
  }
  if (
    FORBIDDEN_PUBLIC_KEY_FRAGMENTS.some((fragment) =>
      publicKey.includes(fragment)
    )
  ) {
    reject(`facet definitions[${index}]: private public key ${publicKey}`)
  }
  if (
    !["ENUM", "MULTI_ENUM", "BOOLEAN", "BOUNDED_INTEGER"].includes(
      String(definition.dataType)
    ) ||
    !["SINGLE", "MULTI"].includes(String(definition.cardinality)) ||
    !Number.isInteger(definition.maxSelections) ||
    Number(definition.maxSelections) < 1 ||
    Number(definition.maxSelections) > 20
  ) {
    reject(`facet definitions[${index}]: invalid finite contract`)
  }
  if (
    definition.candidateFilterEligible !== true ||
    definition.filterable !== false ||
    definition.sortable !== false ||
    definition.runtimeFilterable !== false ||
    definition.runtimeSortable !== false ||
    definition.ownerApproved !== false
  ) {
    reject(`facet definitions[${index}]: runtime/owner posture drift`)
  }
  const applicable = array(
    definition.applicableLeafKeys,
    `facet definitions[${index}].applicableLeafKeys`
  ).map(String)
  if (
    applicable.length === 0 ||
    new Set(applicable).size !== applicable.length ||
    applicable.some((leafKey) => !leafSet.has(leafKey))
  ) {
    reject(`facet definitions[${index}]: invalid leaf applicability`)
  }
  const values = array(
    definition.allowedValues,
    `facet definitions[${index}].allowedValues`
  )
  if (values.length > 1_000)
    reject(`facet definitions[${index}]: too many values`)
  for (const [valueIndex, rawValue] of values.entries()) {
    const facetValue = record(
      rawValue,
      `facet definitions[${index}].allowedValues[${valueIndex}]`
    )
    const keys = Object.keys(facetValue)
    if (
      !(keys.length === 1 && keys[0] === "id") &&
      !(keys.length === 2 && keys[0] === "id" && keys[1] === "labels")
    ) {
      reject(`facet definitions[${index}]: invalid value keys`)
    }
    nonBlank(facetValue.id, `facet definitions[${index}].value id`)
  }
  if (
    new Set(values.map((rawValue) => record(rawValue, "facet value").id))
      .size !== values.length
  ) {
    reject(`facet definitions[${index}]: duplicate value identity`)
  }
  if (definition.dataType === "BOUNDED_INTEGER") {
    const rule = record(
      definition.numericRule,
      `facet definitions[${index}].numericRule`
    )
    exactKeys(rule, ["min", "max", "integerOnly"], "numericRule")
    if (
      !Number.isFinite(rule.min) ||
      !Number.isFinite(rule.max) ||
      Number(rule.min) > Number(rule.max) ||
      Number(rule.min) < 0 ||
      Number(rule.max) > 1_000_000 ||
      rule.integerOnly !== true ||
      values.length !== 0
    ) {
      reject(`facet definitions[${index}]: invalid numeric rule`)
    }
  } else if (definition.numericRule !== null || values.length === 0) {
    reject(`facet definitions[${index}]: finite value authority required`)
  }
  return raw as ServiceVnx1DFacetDefinition
}

export function validateServiceVnx1DFacetAuthority(
  value: unknown,
  sources: {
    leafKeys: readonly string[]
    structure: unknown
    taxonomyComponent: unknown
    availability: unknown
    gig: unknown
    brief: unknown
    vocabulary: unknown
    expansion: unknown
    actualSha256: Readonly<{
      taxonomyComponent: string
      structure: string
      availability: string
      gig: string
      brief: string
      vocabulary: string
      expansion: string
    }>
  }
): ServiceVnx1DFacetAuthority {
  const candidate = record(value, "facet authority")
  exactKeys(
    candidate,
    [
      "schema",
      "release",
      "pinnedAuthorities",
      "queryContract",
      "definitions",
      "leafFacetBindings",
      "leafValueBindings",
      "privateFacetCandidates",
      "rejectedFacetCandidates",
      "summary",
    ],
    "facet authority"
  )
  if (candidate.schema !== SERVICE_VNX1_D_FACET_SCHEMA) {
    reject("facet authority: unsupported schema")
  }
  scanForbiddenPublicKeys(
    {
      definitions: candidate.definitions,
      leafFacetBindings: candidate.leafFacetBindings,
      leafValueBindings: candidate.leafValueBindings,
    },
    "facet authority public projection"
  )
  validateCandidateRelease(
    candidate.release,
    { id: SERVICE_VNX1_D_FACET_ID, version: SERVICE_VNX1_D_FACET_VERSION },
    "facet authority.release"
  )
  const taxonomyComponent = record(
    sources.taxonomyComponent,
    "facet taxonomy component"
  )
  const taxonomyComponents = record(
    taxonomyComponent.components,
    "facet taxonomy component.components"
  )
  exact(
    taxonomyComponents.structureCandidate,
    expectedPin(
      sources.structure,
      VNX1_D_ARTIFACT_PATHS.structure,
      sources.actualSha256.structure,
      "facet structure"
    ),
    "facet taxonomy structure binding"
  )
  validateExactPinSet(
    candidate.pinnedAuthorities,
    {
      taxonomyComponent: expectedPin(
        sources.taxonomyComponent,
        VNX1_D_ARTIFACT_PATHS.taxonomy,
        sources.actualSha256.taxonomyComponent,
        "taxonomy component"
      ),
      availabilityCandidate: expectedPin(
        sources.availability,
        VNX1_D_ARTIFACT_PATHS.availability,
        sources.actualSha256.availability,
        "availability candidate"
      ),
      gigSchemaCandidate: expectedPin(
        sources.gig,
        VNX1_D_ARTIFACT_PATHS.gig,
        sources.actualSha256.gig,
        "Gig candidate"
      ),
      briefSchemaPrivacyBoundary: expectedPin(
        sources.brief,
        VNX1_D_ARTIFACT_PATHS.brief,
        sources.actualSha256.brief,
        "Brief candidate"
      ),
      b2bVocabularyCandidate: expectedPin(
        sources.vocabulary,
        VNX1_D_ARTIFACT_PATHS.vocabulary,
        sources.actualSha256.vocabulary,
        "B2B vocabulary"
      ),
      leafExpansionAuthority: expectedPin(
        sources.expansion,
        VNX1_D_ARTIFACT_PATHS.expansion,
        sources.actualSha256.expansion,
        "leaf expansion"
      ),
    },
    "facet authority pins"
  )
  const leafSet = new Set(sources.leafKeys)
  const definitions = array(candidate.definitions, "facet definitions").map(
    (definition, index) => validateFacetDefinition(definition, index, leafSet)
  )
  const ids = definitions.map((definition) => definition.id)
  const keys = definitions.map((definition) => definition.publicKey)
  if (new Set(ids).size !== ids.length || new Set(keys).size !== keys.length) {
    reject("facet authority: duplicate facet identity")
  }
  const bindings = record(candidate.leafFacetBindings, "leafFacetBindings")
  if (
    Object.keys(bindings).length !== leafSet.size ||
    [...leafSet].some((leafKey) => !Array.isArray(bindings[leafKey]))
  ) {
    reject("facet authority: exact leaf bindings required")
  }
  const idSet = new Set(ids)
  for (const [leafKey, binding] of Object.entries(bindings)) {
    if (!leafSet.has(leafKey))
      reject(`facet authority: orphan binding ${leafKey}`)
    const bindingIds = array(binding, `leafFacetBindings.${leafKey}`).map(
      String
    )
    if (
      new Set(bindingIds).size !== bindingIds.length ||
      bindingIds.some((id) => !idSet.has(id))
    ) {
      reject(`facet authority: invalid binding for ${leafKey}`)
    }
  }
  for (const definition of definitions) {
    for (const leafKey of leafSet) {
      const bound = array(
        bindings[leafKey],
        `leafFacetBindings.${leafKey}`
      ).includes(definition.id)
      if (bound !== definition.applicableLeafKeys.includes(leafKey)) {
        reject(
          `facet authority: applicability mismatch for ${leafKey}/${definition.id}`
        )
      }
    }
  }
  const valueBindings = record(candidate.leafValueBindings, "leafValueBindings")
  if (
    Object.keys(valueBindings).length !== leafSet.size ||
    [...leafSet].some(
      (leafKey) =>
        valueBindings[leafKey] === null ||
        typeof valueBindings[leafKey] !== "object" ||
        Array.isArray(valueBindings[leafKey])
    )
  ) {
    reject("facet authority: exact leaf value bindings required")
  }
  const definitionById = new Map(
    definitions.map((definition) => [definition.id, definition])
  )
  for (const leafKey of leafSet) {
    const facetIds = array(
      bindings[leafKey],
      `leafFacetBindings.${leafKey}`
    ).map(String)
    const perLeaf = record(
      valueBindings[leafKey],
      `leafValueBindings.${leafKey}`
    )
    if (
      Object.keys(perLeaf).length !== facetIds.length ||
      facetIds.some((facetId) => !Array.isArray(perLeaf[facetId]))
    ) {
      reject(`facet authority: value binding mismatch for ${leafKey}`)
    }
    for (const facetId of facetIds) {
      const definition = definitionById.get(facetId)!
      const values = array(
        perLeaf[facetId],
        `leafValueBindings.${leafKey}.${facetId}`
      ).map(String)
      const allowed = new Set(definition.allowedValues.map((item) => item.id))
      if (
        definition.dataType === "BOUNDED_INTEGER"
          ? values.length !== 0
          : values.length === 0 ||
            new Set(values).size !== values.length ||
            values.some((value) => !allowed.has(value))
      ) {
        reject(`facet authority: invalid values for ${leafKey}/${facetId}`)
      }
    }
  }
  const b2bFacetConfigs = [
    {
      registryName: "skills",
      id: "facet.skill",
      publicKey: "skill",
      labels: { en: "Skills", ar: "المهارات", nativeReviewRequired: true },
    },
    {
      registryName: "toolsSoftware",
      id: "facet.tool-software",
      publicKey: "tool-software",
      labels: {
        en: "Tools and software",
        ar: "الأدوات والبرامج",
        nativeReviewRequired: true,
      },
    },
    {
      registryName: "platforms",
      id: "facet.platform",
      publicKey: "platform",
      labels: {
        en: "Platforms",
        ar: "المنصات",
        nativeReviewRequired: true,
      },
    },
    {
      registryName: "frameworksSdks",
      id: "facet.framework-sdk",
      publicKey: "framework-sdk",
      labels: {
        en: "Frameworks and SDKs",
        ar: "أطر العمل وحزم التطوير",
        nativeReviewRequired: true,
      },
    },
    {
      registryName: "programmingLanguages",
      id: "facet.programming-language",
      publicKey: "programming-language",
      labels: {
        en: "Programming languages",
        ar: "لغات البرمجة",
        nativeReviewRequired: true,
      },
    },
    {
      registryName: "specializations",
      id: "facet.specialization",
      publicKey: "specialization",
      labels: {
        en: "Specializations",
        ar: "التخصصات",
        nativeReviewRequired: true,
      },
    },
    {
      registryName: "deliverables",
      id: "facet.deliverable",
      publicKey: "deliverable",
      labels: {
        en: "Deliverables",
        ar: "المخرجات",
        nativeReviewRequired: true,
      },
    },
  ] as const
  const b2bDefinitionByRegistry = new Map(
    b2bFacetConfigs.map((config) => [config.registryName, config.id])
  )
  const b2bConfigByRegistry = new Map(
    b2bFacetConfigs.map((config) => [config.registryName, config])
  )
  const vocabulary = record(sources.vocabulary, "B2B vocabulary")
  const registries = record(vocabulary.registries, "B2B registries")
  const registryByTarget = new Map<string, string>()
  for (const [registryName, rawEntries] of Object.entries(registries)) {
    for (const rawEntry of array(
      rawEntries,
      `B2B registries.${registryName}`
    )) {
      const entry = record(rawEntry, `B2B registries.${registryName} entry`)
      registryByTarget.set(nonBlank(entry.id, "B2B target ID"), registryName)
    }
  }
  const expansion = record(sources.expansion, "leaf expansion")
  const expansionLeaves = array(expansion.leaves, "leaf expansion leaves").map(
    (rawLeaf, index) => record(rawLeaf, `leaf expansion leaves[${index}]`)
  )
  const optionalByLeaf = new Map(
    expansionLeaves.map((leaf) => [
      String(leaf.leafKey),
      array(
        record(leaf.vocabularyDependencies, "vocabulary dependencies")
          .optionalResolvedTargetIds,
        "optionalResolvedTargetIds"
      ).map(String),
    ])
  )
  const allOptional = expansionLeaves.flatMap(
    (leaf) => optionalByLeaf.get(String(leaf.leafKey)) ?? []
  )
  for (const [registryName, facetId] of b2bDefinitionByRegistry) {
    const definition = definitionById.get(facetId)
    if (!definition) reject(`facet authority: missing B2B facet ${facetId}`)
    const config = b2bConfigByRegistry.get(registryName)!
    const registryEntries = array(
      registries[registryName],
      `B2B registries.${registryName}`
    ).map((rawEntry, index) =>
      record(rawEntry, `B2B registries.${registryName}[${index}]`)
    )
    const registryEntryById = new Map(
      registryEntries.map((entry) => [String(entry.id), entry])
    )
    const expectedValues = [
      ...new Set(
        allOptional.filter(
          (targetId) => registryByTarget.get(targetId) === registryName
        )
      ),
    ]
    const expectedAllowedValues = expectedValues.map((targetId) => {
      const target = registryEntryById.get(targetId)!
      const labels = record(target.labels, `B2B target ${targetId}.labels`)
      return {
        id: targetId,
        labels: {
          en: labels.en,
          ar: labels.ar,
          nativeReviewRequired: target.nativeReviewRequired === true,
        },
      }
    })
    exact(
      definition.allowedValues,
      expectedAllowedValues,
      `facet authority: ${facetId} allowed-value projection`
    )
    exact(
      definition.labels,
      config.labels,
      `facet authority: ${facetId} labels`
    )
    if (
      definition.publicKey !== config.publicKey ||
      definition.dataType !== "MULTI_ENUM" ||
      definition.numericRule !== null ||
      definition.cardinality !== "MULTI" ||
      definition.maxSelections !== 20 ||
      definition.publicDtoProjection !== "STABLE_ID_ONLY" ||
      definition.nativeReviewRequired !== true
    ) {
      reject(`facet authority: ${facetId} public contract drift`)
    }
    exact(
      definition.provenance,
      [VNX1_D_ARTIFACT_PATHS.vocabulary, VNX1_D_ARTIFACT_PATHS.expansion],
      `facet authority: ${facetId} provenance`
    )
    exact(
      definition.sourceAuthority,
      {
        kind: "B2B_CONTEXT",
        id: record(vocabulary.release, "B2B release").id,
        fieldOrRegistry: registryName,
      },
      `facet authority: ${facetId} source`
    )
    const expectedLeaves = sources.leafKeys.filter((leafKey) =>
      (optionalByLeaf.get(leafKey) ?? []).some(
        (targetId) => registryByTarget.get(targetId) === registryName
      )
    )
    exact(
      definition.applicableLeafKeys,
      expectedLeaves,
      `facet authority: ${facetId} applicability`
    )
    for (const leafKey of expectedLeaves) {
      exact(
        record(valueBindings[leafKey], `leafValueBindings.${leafKey}`)[facetId],
        (optionalByLeaf.get(leafKey) ?? []).filter(
          (targetId) => registryByTarget.get(targetId) === registryName
        ),
        `facet authority: ${leafKey}/${facetId} values`
      )
    }
  }
  const allowedB2bRegistries = new Set<string>(b2bDefinitionByRegistry.keys())
  const b2bValueIds = definitions
    .filter((definition) => definition.sourceAuthority.kind === "B2B_CONTEXT")
    .flatMap((definition) => definition.allowedValues.map((value) => value.id))
  if (
    b2bValueIds.some(
      (targetId) =>
        !allowedB2bRegistries.has(registryByTarget.get(targetId) ?? "")
    ) ||
    expansionLeaves
      .flatMap((leaf) =>
        array(
          record(leaf.vocabularyDependencies, "vocabulary dependencies")
            .deferredSourceIds,
          "deferredSourceIds"
        ).map(String)
      )
      .some((sourceId) => b2bValueIds.includes(sourceId))
  ) {
    reject("facet authority: private or deferred B2B value leaked")
  }
  const gig = record(sources.gig, "facet Gig candidate")
  const metadataFields = record(gig.metadataFields, "facet Gig metadataFields")
  const presetFields = record(
    gig.presetFieldDefinitions,
    "facet Gig presetFieldDefinitions"
  )
  const optionSets = record(gig.optionSets, "facet Gig optionSets")
  const gigCategoryDefaults = record(
    gig.categoryDefaultKeys,
    "facet Gig categoryDefaultKeys"
  )
  const gigAugments = record(
    gig.subcategoryAugmentKeys,
    "facet Gig subcategoryAugmentKeys"
  )
  const gigCategorySpecs = record(gig.categorySpecs, "facet Gig categorySpecs")
  const expansionByLeaf = new Map(
    expansionLeaves.map((leaf) => [String(leaf.leafKey), leaf])
  )
  const composedGigKeysByLeaf = new Map(
    sources.leafKeys.map((leafKey) => {
      const leaf = expansionByLeaf.get(leafKey)!
      const spec = record(gigCategorySpecs[leafKey], `${leafKey}.Gig spec`)
      const metadata = record(spec.metadata, `${leafKey}.Gig metadata`)
      return [
        leafKey,
        new Set(
          [
            ...array(
              gigCategoryDefaults[String(leaf.rootKey)] ?? [],
              `${leafKey}.root defaults`
            ),
            ...array(metadata.required, `${leafKey}.metadata.required`),
            ...array(metadata.optional, `${leafKey}.metadata.optional`),
            ...array(gigAugments[leafKey] ?? [], `${leafKey}.augments`),
          ].map(String)
        ),
      ] as const
    })
  )
  const usedGigKeys = new Set(
    [...composedGigKeysByLeaf.values()].flatMap((keys) => [...keys])
  )
  const safeGigKeys = [...usedGigKeys].filter((key) => {
    if (key === "service-area-mode" || key === "location-mode") return false
    const metadata = metadataFields[key]
    if (metadata) {
      const field = record(metadata, `Gig metadata ${key}`)
      if (
        ["single-select", "multi-select", "boolean"].includes(
          String(field.type)
        )
      ) {
        return true
      }
      if (field.type !== "number") return false
      const constraints = field.constraints
        ? record(field.constraints, `Gig metadata ${key}.constraints`)
        : undefined
      return Boolean(
        constraints &&
        constraints.min === 0 &&
        constraints.max === 1_000_000 &&
        constraints.integerOnly === true
      )
    }
    return key !== "payments" && Object.hasOwn(presetFields, key)
  })
  if (safeGigKeys.length !== 115) {
    reject(
      `facet authority: safe Gig field total drift (${safeGigKeys.length})`
    )
  }
  const actualGigDefinitions = definitions.filter(
    (definition) =>
      definition.id.startsWith("facet.gig-") &&
      definition.sourceAuthority.kind === "GIG_FIELD"
  )
  if (
    actualGigDefinitions.length !== safeGigKeys.length ||
    safeGigKeys.some((key) => !definitionById.has(`facet.gig-${key}`))
  ) {
    reject("facet authority: exact safe Gig definition set required")
  }
  for (const key of safeGigKeys) {
    const definition = definitionById.get(`facet.gig-${key}`)!
    const applicableLeafKeys = sources.leafKeys.filter((leafKey) =>
      composedGigKeysByLeaf.get(leafKey)!.has(key)
    )
    exact(
      definition.sourceAuthority,
      {
        kind: "GIG_FIELD",
        id: record(gig.release, "Gig release").id,
        fieldOrRegistry: key,
      },
      `facet authority: Gig source ${key}`
    )
    exact(
      definition.applicableLeafKeys,
      applicableLeafKeys,
      `facet authority: Gig applicability ${key}`
    )
    let expectedValueIds: string[] = []
    let expectedAllowedValues: JsonRecord[] = []
    let expectedDataType = "BOUNDED_INTEGER"
    let expectedNumericRule: JsonRecord | null = null
    let expectedCardinality = "SINGLE"
    let expectedMaxSelections = 1
    let expectedProjection = "BOUNDED_INTEGER_ONLY"
    let expectedNativeReviewRequired = false
    let expectedDefinitionLabels: JsonRecord
    const rawMetadata = metadataFields[key]
    if (rawMetadata) {
      const field = record(rawMetadata, `Gig metadata ${key}`)
      const rawFieldLabels = field.labels
        ? record(field.labels, `Gig metadata ${key}.labels`)
        : { en: titleCase(key), ar: titleCase(key) }
      expectedNativeReviewRequired = field.translationReviewRequired === true
      expectedDefinitionLabels = {
        en: String(rawFieldLabels.en),
        ar: String(rawFieldLabels.ar),
        nativeReviewRequired: expectedNativeReviewRequired,
      }
      if (field.type === "boolean") {
        expectedDataType = "BOOLEAN"
        expectedValueIds = ["false", "true"]
        expectedAllowedValues = [
          {
            id: "false",
            labels: {
              en: "No",
              ar: "لا",
              nativeReviewRequired: false,
            },
          },
          {
            id: "true",
            labels: {
              en: "Yes",
              ar: "نعم",
              nativeReviewRequired: false,
            },
          },
        ]
        expectedProjection = "BOOLEAN_ONLY"
      } else if (field.type === "number") {
        const constraints = record(
          field.constraints,
          `Gig metadata ${key}.constraints`
        )
        expectedNumericRule = {
          min: constraints.min,
          max: constraints.max,
          integerOnly: true,
        }
        expectedAllowedValues = []
      } else {
        expectedDataType = field.type === "multi-select" ? "MULTI_ENUM" : "ENUM"
        expectedValueIds = field.options
          ? array(field.options, `Gig metadata ${key}.options`).map(String)
          : array(
              field.localizedOptions,
              `Gig metadata ${key}.localizedOptions`
            ).map((rawOption) =>
              String(record(rawOption, `${key}.localized option`).value)
            )
        const localizedOptions = field.localizedOptions
          ? array(field.localizedOptions, `${key}.localizedOptions`).map(
              (rawOption, index) =>
                record(rawOption, `${key}.localizedOptions[${index}]`)
            )
          : []
        const localizedOptionByValue = new Map(
          localizedOptions.map((option) => [String(option.value), option])
        )
        expectedAllowedValues = expectedValueIds.map((id) => {
          const localizedOption = localizedOptionByValue.get(id)
          const rawLabels = localizedOption?.labels
            ? record(localizedOption.labels, `${key}.${id}.labels`)
            : { en: titleCase(id), ar: titleCase(id) }
          return {
            id,
            labels: {
              en: String(rawLabels.en),
              ar: String(rawLabels.ar),
              nativeReviewRequired:
                localizedOption?.translationReviewRequired !== false,
            },
          }
        })
        expectedProjection = "STABLE_ID_ONLY"
        expectedCardinality = field.type === "multi-select" ? "MULTI" : "SINGLE"
        const constraints =
          field.constraints && typeof field.constraints === "object"
            ? record(field.constraints, `${key}.constraints`)
            : undefined
        expectedMaxSelections =
          expectedCardinality === "MULTI"
            ? Math.min(
                Number(constraints?.maxSelections ?? expectedValueIds.length),
                20
              )
            : 1
      }
    } else {
      const preset = record(presetFields[key], `Gig preset ${key}`)
      expectedDataType = preset.type === "multiselect" ? "MULTI_ENUM" : "ENUM"
      const presetOptions = array(
        optionSets[String(preset.optionsKey)],
        `Gig option set ${String(preset.optionsKey)}`
      ).map((rawOption, index) => record(rawOption, `${key}.option[${index}]`))
      expectedValueIds = presetOptions.map((option) => String(option.key))
      expectedAllowedValues = presetOptions.map((option) => {
        const labels = record(
          option.labels,
          `${key}.${String(option.key)}.labels`
        )
        return {
          id: String(option.key),
          labels: {
            en: String(labels.en),
            ar: String(labels.ar),
            nativeReviewRequired: true,
          },
        }
      })
      expectedDefinitionLabels = {
        en: titleCase(key),
        ar: titleCase(key),
        nativeReviewRequired: true,
      }
      expectedNativeReviewRequired = true
      expectedProjection = "STABLE_ID_ONLY"
      expectedCardinality = preset.type === "multiselect" ? "MULTI" : "SINGLE"
      expectedMaxSelections =
        expectedCardinality === "MULTI"
          ? Math.min(
              Number(preset.maxSelections ?? expectedValueIds.length),
              20
            )
          : 1
    }
    if (
      definition.publicKey !== `gig-${key}` ||
      definition.dataType !== expectedDataType ||
      JSON.stringify(definition.numericRule) !==
        JSON.stringify(expectedNumericRule) ||
      definition.cardinality !== expectedCardinality ||
      definition.maxSelections !== expectedMaxSelections ||
      definition.publicDtoProjection !== expectedProjection ||
      definition.nativeReviewRequired !== expectedNativeReviewRequired
    ) {
      reject(`facet authority: Gig public contract drift for ${key}`)
    }
    exact(
      definition.labels,
      expectedDefinitionLabels,
      `facet authority: Gig labels ${key}`
    )
    exact(
      definition.allowedValues,
      expectedAllowedValues,
      `facet authority: Gig allowed-value projection ${key}`
    )
    exact(
      definition.provenance,
      [VNX1_D_ARTIFACT_PATHS.gig],
      `facet authority: Gig provenance ${key}`
    )
    for (const leafKey of applicableLeafKeys) {
      exact(
        record(valueBindings[leafKey], `leafValueBindings.${leafKey}`)[
          definition.id
        ],
        expectedValueIds,
        `facet authority: ${leafKey}/${definition.id} values`
      )
    }
  }
  const categoryDefinition = definitionById.get("facet.category")
  const pricingDefinition = definitionById.get("facet.pricing-mode")
  const serviceTypeDefinition = definitionById.get("facet.service-type")
  const deliveryDefinition = definitionById.get("facet.delivery-mode")
  if (
    !categoryDefinition ||
    !pricingDefinition ||
    !serviceTypeDefinition ||
    !deliveryDefinition
  ) {
    reject("facet authority: four core definitions required")
  }
  const corePosture = (
    definition: ServiceVnx1DFacetDefinition,
    expected: Readonly<{
      id: string
      publicKey: string
      dataType: string
      applicableLeafKeys: readonly string[]
      sourceAuthority: JsonRecord
      cardinality: string
      maxSelections: number
      provenance: readonly string[]
    }>
  ): void => {
    exact(
      {
        id: definition.id,
        publicKey: definition.publicKey,
        dataType: definition.dataType,
        numericRule: definition.numericRule,
        applicableLeafKeys: definition.applicableLeafKeys,
        sourceAuthority: definition.sourceAuthority,
        candidateFilterEligible: definition.candidateFilterEligible,
        filterable: definition.filterable,
        sortable: definition.sortable,
        runtimeFilterable: definition.runtimeFilterable,
        runtimeSortable: definition.runtimeSortable,
        cardinality: definition.cardinality,
        maxSelections: definition.maxSelections,
        publicDtoProjection: definition.publicDtoProjection,
        nativeReviewRequired: definition.nativeReviewRequired,
        ownerApproved: definition.ownerApproved,
        provenance: definition.provenance,
      },
      {
        id: expected.id,
        publicKey: expected.publicKey,
        dataType: expected.dataType,
        numericRule: null,
        applicableLeafKeys: expected.applicableLeafKeys,
        sourceAuthority: expected.sourceAuthority,
        candidateFilterEligible: true,
        filterable: false,
        sortable: false,
        runtimeFilterable: false,
        runtimeSortable: false,
        cardinality: expected.cardinality,
        maxSelections: expected.maxSelections,
        publicDtoProjection: "STABLE_ID_ONLY",
        nativeReviewRequired: true,
        ownerApproved: false,
        provenance: expected.provenance,
      },
      `facet authority: ${expected.id} core contract`
    )
  }
  const taxonomyRelease = record(
    record(sources.taxonomyComponent, "taxonomy component").release,
    "taxonomy component.release"
  )
  const gigRelease = record(gig.release, "Gig release")
  const availability = record(sources.availability, "facet availability")
  const availabilityRelease = record(
    availability.release,
    "facet availability.release"
  )
  const availabilityEntries = array(
    availability.entries,
    "facet availability.entries"
  ).map((rawEntry, index) =>
    record(rawEntry, `facet availability.entries[${index}]`)
  )
  const availabilityByLeaf = new Map(
    availabilityEntries.map((entry) => [String(entry.leafKey), entry])
  )
  const facetStructure = record(sources.structure, "facet structure")
  const categoryByKey = new Map(
    array(facetStructure.categories, "facet structure.categories").map(
      (rawCategory, index) => {
        const category = record(
          rawCategory,
          `facet structure.categories[${index}]`
        )
        return [String(category.key), category] as const
      }
    )
  )
  const pricingValues = ["packages", "fixed", "fixed-unit"]
  const usedPricingValues = new Set(
    sources.leafKeys.map((leafKey) =>
      String(
        record(gigCategorySpecs[leafKey], `${leafKey}.Gig spec`)
          .pricingModeDefault
      )
    )
  )
  if (pricingValues.some((value) => !usedPricingValues.has(value))) {
    reject("facet authority: expected pricing mode is unused")
  }
  const serviceTypeLeaves = sources.leafKeys.filter(
    (leafKey) =>
      record(
        record(gigCategorySpecs[leafKey], `${leafKey}.Gig spec`).serviceType,
        `${leafKey}.Gig serviceType`
      ).required === true
  )
  const serviceTypeAllowedValues = array(
    gig.serviceTypeGroups,
    "Gig serviceTypeGroups"
  ).flatMap((rawGroup, groupIndex) => {
    const group = record(rawGroup, `Gig serviceTypeGroups[${groupIndex}]`)
    const groupKey = nonBlank(
      group.key,
      `Gig serviceTypeGroups[${groupIndex}].key`
    )
    return array(
      group.localizedValues,
      `Gig serviceTypeGroups[${groupIndex}].localizedValues`
    ).map((rawValue, valueIndex) => {
      const localizedValue = record(
        rawValue,
        `Gig serviceTypeGroups[${groupIndex}].localizedValues[${valueIndex}]`
      )
      const labels = record(
        localizedValue.labels,
        `Gig serviceTypeGroups[${groupIndex}].localizedValues[${valueIndex}].labels`
      )
      return {
        id: `${groupKey}:${nonBlank(localizedValue.value, "service type value")}`,
        labels: {
          en: labels.en,
          ar: labels.ar,
          nativeReviewRequired:
            localizedValue.translationReviewRequired === true,
        },
      }
    })
  })
  const serviceTypeValues = serviceTypeAllowedValues.map((value) => value.id)
  const deliveryLeaves = sources.leafKeys.filter(
    (leafKey) =>
      array(
        availabilityByLeaf.get(leafKey)?.supportedDeliveryModes,
        `${leafKey}.supportedDeliveryModes`
      ).length > 0
  )
  corePosture(categoryDefinition, {
    id: "facet.category",
    publicKey: "category",
    dataType: "ENUM",
    applicableLeafKeys: sources.leafKeys,
    sourceAuthority: {
      kind: "TAXONOMY",
      id: taxonomyRelease.id,
      fieldOrRegistry: "selectable-leaf-key",
    },
    cardinality: "SINGLE",
    maxSelections: 1,
    provenance: [
      VNX1_D_ARTIFACT_PATHS.structure,
      VNX1_D_ARTIFACT_PATHS.taxonomy,
    ],
  })
  corePosture(pricingDefinition, {
    id: "facet.pricing-mode",
    publicKey: "pricing-mode",
    dataType: "ENUM",
    applicableLeafKeys: sources.leafKeys,
    sourceAuthority: {
      kind: "GIG_FIELD",
      id: gigRelease.id,
      fieldOrRegistry: "categorySpecs.pricingModeDefault",
    },
    cardinality: "SINGLE",
    maxSelections: 1,
    provenance: [VNX1_D_ARTIFACT_PATHS.gig],
  })
  corePosture(serviceTypeDefinition, {
    id: "facet.service-type",
    publicKey: "service-type",
    dataType: "ENUM",
    applicableLeafKeys: serviceTypeLeaves,
    sourceAuthority: {
      kind: "GIG_FIELD",
      id: gigRelease.id,
      fieldOrRegistry: "categorySpecs.serviceType",
    },
    cardinality: "SINGLE",
    maxSelections: 1,
    provenance: [VNX1_D_ARTIFACT_PATHS.gig],
  })
  corePosture(deliveryDefinition, {
    id: "facet.delivery-mode",
    publicKey: "delivery-mode",
    dataType: "MULTI_ENUM",
    applicableLeafKeys: deliveryLeaves,
    sourceAuthority: {
      kind: "AVAILABILITY",
      id: availabilityRelease.id,
      fieldOrRegistry: "supportedDeliveryModes",
    },
    cardinality: "MULTI",
    maxSelections: 3,
    provenance: [VNX1_D_ARTIFACT_PATHS.availability, VNX1_D_ARTIFACT_PATHS.gig],
  })
  exact(
    categoryDefinition.labels,
    { en: "Category", ar: "الفئة", nativeReviewRequired: true },
    "facet authority: category labels"
  )
  exact(
    categoryDefinition.allowedValues,
    sources.leafKeys.map((leafKey) => {
      const category = categoryByKey.get(leafKey)!
      const labels = record(category.labels, `${leafKey}.category labels`)
      return {
        id: leafKey,
        labels: {
          en: labels.en,
          ar: labels.ar,
          nativeReviewRequired: category.nativeReviewRequired === true,
        },
      }
    }),
    "facet authority: category allowed-value projection"
  )
  exact(
    pricingDefinition.labels,
    { en: "Pricing mode", ar: "نمط التسعير", nativeReviewRequired: true },
    "facet authority: pricing labels"
  )
  exact(
    pricingDefinition.allowedValues,
    [
      {
        id: "packages",
        labels: {
          en: "Packages",
          ar: "باقات",
          nativeReviewRequired: true,
        },
      },
      {
        id: "fixed",
        labels: {
          en: "Fixed price",
          ar: "سعر ثابت",
          nativeReviewRequired: true,
        },
      },
      {
        id: "fixed-unit",
        labels: {
          en: "Fixed price per unit",
          ar: "سعر ثابت لكل وحدة",
          nativeReviewRequired: true,
        },
      },
    ],
    "facet authority: pricing allowed-value projection"
  )
  exact(
    serviceTypeDefinition.labels,
    { en: "Service type", ar: "نوع الخدمة", nativeReviewRequired: true },
    "facet authority: service-type labels"
  )
  exact(
    serviceTypeDefinition.allowedValues,
    serviceTypeAllowedValues,
    "facet authority: service-type allowed-value projection"
  )
  exact(
    deliveryDefinition.labels,
    { en: "Delivery mode", ar: "نمط تقديم الخدمة", nativeReviewRequired: true },
    "facet authority: delivery labels"
  )
  exact(
    deliveryDefinition.allowedValues,
    [
      {
        id: "remote",
        labels: { en: "Remote", ar: "عن بُعد", nativeReviewRequired: true },
      },
      {
        id: "on-site",
        labels: { en: "On-site", ar: "في الموقع", nativeReviewRequired: true },
      },
      {
        id: "hybrid",
        labels: { en: "Hybrid", ar: "هجين", nativeReviewRequired: true },
      },
    ],
    "facet authority: delivery allowed-value projection"
  )
  exact(
    categoryDefinition.allowedValues.map((value) => value.id),
    sources.leafKeys,
    "facet authority: category values"
  )
  exact(
    pricingDefinition.allowedValues.map((value) => value.id),
    pricingValues,
    "facet authority: pricing values"
  )
  exact(
    serviceTypeDefinition.allowedValues.map((value) => value.id),
    serviceTypeValues,
    "facet authority: service-type values"
  )
  exact(
    deliveryDefinition.allowedValues.map((value) => value.id),
    ["remote", "on-site", "hybrid"],
    "facet authority: delivery values"
  )
  const deliveryValueByMode: Readonly<Record<string, string>> = {
    REMOTE: "remote",
    ON_SITE: "on-site",
    HYBRID: "hybrid",
  }
  for (const leafKey of sources.leafKeys) {
    exact(
      record(valueBindings[leafKey], `leafValueBindings.${leafKey}`)[
        "facet.category"
      ],
      [leafKey],
      `facet authority: category value ${leafKey}`
    )
    exact(
      record(valueBindings[leafKey], `leafValueBindings.${leafKey}`)[
        "facet.pricing-mode"
      ],
      [
        record(gigCategorySpecs[leafKey], `${leafKey}.Gig spec`)
          .pricingModeDefault,
      ],
      `facet authority: pricing value ${leafKey}`
    )
    const serviceType = record(
      record(gigCategorySpecs[leafKey], `${leafKey}.Gig spec`).serviceType,
      `${leafKey}.Gig serviceType`
    )
    if (serviceType.required === true) {
      exact(
        record(valueBindings[leafKey], `leafValueBindings.${leafKey}`)[
          "facet.service-type"
        ],
        array(
          serviceType.allowedValues,
          `${leafKey}.Gig serviceType.allowedValues`
        ).map((value) => `${String(serviceType.groupKey)}:${String(value)}`),
        `facet authority: service-type value ${leafKey}`
      )
    }
    const deliveryModes = array(
      availabilityByLeaf.get(leafKey)?.supportedDeliveryModes,
      `${leafKey}.supportedDeliveryModes`
    ).map(String)
    if (deliveryModes.length > 0) {
      exact(
        record(valueBindings[leafKey], `leafValueBindings.${leafKey}`)[
          "facet.delivery-mode"
        ],
        deliveryModes.map((mode) => deliveryValueByMode[mode]),
        `facet authority: delivery value ${leafKey}`
      )
    }
  }
  const privateFacetCandidates = [
    ["client-brief-answers", "PRIVATE_BUYER_INPUT"],
    ["credential-documents", "PRIVATE_PROVIDER_EVIDENCE"],
    ["credential-status-details", "PRIVATE_ADMIN_EVIDENCE_STATE"],
    [
      "provider-evidence-types",
      "PRIVATE_EVIDENCE_REGISTRY_NO_PUBLIC_APPLICABILITY",
    ],
    ["exact-address", "PRIVATE_PRECISE_LOCATION"],
    ["contact-fields", "PRIVATE_CONTACT_DATA"],
    ["payment-refund-settlement", "PRIVATE_FINANCIAL_DATA"],
    ["moderation-flags", "PRIVATE_MODERATION_DATA"],
    ["admin-owner-notes", "PRIVATE_GOVERNANCE_DATA"],
    ["raw-upload-ids", "PRIVATE_STORAGE_REFERENCE"],
    ["raw-r2-keys", "PRIVATE_STORAGE_REFERENCE"],
    ["signed-urls", "PRIVATE_STORAGE_CAPABILITY"],
  ].map(([key, reasonCode]) => ({ key, reasonCode }))
  const rejectedFacetCandidates = [
    ...[
      "dimensions",
      "service-scope",
      "deliverable-scope",
      "work-unit",
      "period-context",
    ].map((key) => [key, "UNBOUNDED_FREE_TEXT"]),
    ...[
      "slides-count",
      "post-quantity",
      "revisions-included",
      "word-count",
      "video-length",
      "scenes-count",
      "audio-length",
      "tracks-count",
      "episodes-count",
      "pages-count",
      "screens-count",
      "features-modules",
      "data-sources-count",
      "dashboard-pages",
      "sessions-count",
    ].map((key) => [key, "UNBOUNDED_NUMBER"]),
    ["payments", "UNUSED_PRESET_AND_PAYMENT_CLAIM_RISK"],
    ["service-area-mode", "NORMALIZED_TO_AVAILABILITY_DELIVERY_MODE"],
    ["location-mode", "NORMALIZED_TO_AVAILABILITY_DELIVERY_MODE"],
    ["public-price", "CURRENCY_AND_BOUNDS_POLICY_DEFERRED"],
    ["city-radius", "NO_APPROVED_GEOGRAPHY_AUTHORITY"],
    ["q", "TEXT_RELEVANCE_NOT_AUTHORIZED"],
    ["sort", "ARBITRARY_SORT_NOT_AUTHORIZED"],
    ["projection", "ARBITRARY_PROJECTION_NOT_AUTHORIZED"],
    ["aggregation", "RAW_AGGREGATION_NOT_AUTHORIZED"],
    ["regex", "ARBITRARY_REGEX_NOT_AUTHORIZED"],
  ].map(([key, reasonCode]) => ({ key, reasonCode }))
  exact(
    candidate.privateFacetCandidates,
    privateFacetCandidates,
    "facet authority: private register"
  )
  exact(
    candidate.rejectedFacetCandidates,
    rejectedFacetCandidates,
    "facet authority: rejected register"
  )
  const query = record(candidate.queryContract, "queryContract")
  exactKeys(
    query,
    [
      "authorityOnly",
      "routeImplemented",
      "indexesDefined",
      "indexesApplied",
      "maxFilters",
      "maxValuesPerFilter",
      "maxLimit",
      "exactKeysOnly",
      "arbitraryTextSearch",
      "arbitrarySort",
      "arbitraryProjection",
      "rawAggregation",
    ],
    "queryContract"
  )
  if (
    query.authorityOnly !== true ||
    query.routeImplemented !== false ||
    query.indexesDefined !== false ||
    query.indexesApplied !== false ||
    query.exactKeysOnly !== true ||
    query.arbitraryTextSearch !== false ||
    query.arbitrarySort !== false ||
    query.arbitraryProjection !== false ||
    query.rawAggregation !== false ||
    !Number.isInteger(query.maxFilters) ||
    Number(query.maxFilters) < 1 ||
    Number(query.maxFilters) > 8 ||
    !Number.isInteger(query.maxValuesPerFilter) ||
    Number(query.maxValuesPerFilter) < 1 ||
    Number(query.maxValuesPerFilter) > 20 ||
    query.maxLimit !== 50
  ) {
    reject("facet authority: query/runtime boundary drift")
  }
  exact(
    candidate.summary,
    {
      leafCoverage: "136/136",
      definitionCount: definitions.length,
      coreDefinitionCount: 4,
      gigFiniteDefinitionCount: 109,
      gigBoundedNumericDefinitionCount: 6,
      b2bDefinitionCount: 7,
      b2bUniqueAllowedTargetCount: new Set(allOptional).size,
      b2bAllowedTargetReferenceCount: allOptional.length,
      b2bApplicableLeafCount: [...optionalByLeaf.values()].filter(
        (targetIds) => targetIds.length > 0
      ).length,
      privateFacetCount: privateFacetCandidates.length,
      rejectedFacetCount: rejectedFacetCandidates.length,
      candidateFilterEligibleDefinitionCount: definitions.length,
      filterableDefinitionCount: 0,
      sortableDefinitionCount: 0,
      runtimeFilterableDefinitionCount: 0,
      runtimeSortableDefinitionCount: 0,
      clientBriefFacetLeakageCount: 0,
      credentialEvidenceLeakageCount: 0,
      contactPaymentLeakageCount: 0,
      rawStorageLeakageCount: 0,
      indexDefinitionCount: 0,
      indexesAppliedCount: 0,
      routeImplemented: false,
      publicSafe: true,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    "facet authority summary"
  )
  return value as ServiceVnx1DFacetAuthority
}

export function validateServiceVnx1DFacetQuery(
  value: unknown,
  authority: ServiceVnx1DFacetAuthority
): ServiceVnx1DFacetQuery {
  const query = record(value, "facet query")
  exactKeys(query, ["leafKey", "filters", "limit"], "facet query")
  unsafeKeyScan(query, "facet query")
  const leafKey = nonBlank(query.leafKey, "facet query.leafKey")
  if (
    !Object.hasOwn(authority.leafFacetBindings, leafKey) ||
    !Object.hasOwn(authority.leafValueBindings, leafKey)
  ) {
    reject(`facet query: unknown leaf ${leafKey}`)
  }
  const leafBindings = authority.leafFacetBindings[leafKey]
  const leafValueBindings = authority.leafValueBindings[leafKey]
  if (!leafBindings || !leafValueBindings) {
    reject(`facet query: unknown leaf ${leafKey}`)
  }
  const filters = array(query.filters, "facet query.filters")
  if (filters.length > authority.queryContract.maxFilters) {
    reject("facet query: too many filters")
  }
  const byKey = new Map(
    authority.definitions.map((definition) => [
      definition.publicKey,
      definition,
    ])
  )
  const seen = new Set<string>()
  const normalized = filters.map((raw, index) => {
    const filter = record(raw, `facet query.filters[${index}]`)
    exactKeys(filter, ["facetKey", "values"], `facet query.filters[${index}]`)
    const facetKey = nonBlank(
      filter.facetKey,
      `facet query.filters[${index}].facetKey`
    )
    if (seen.has(facetKey)) reject(`facet query: duplicate filter ${facetKey}`)
    seen.add(facetKey)
    const definition = byKey.get(facetKey)
    if (
      !definition?.candidateFilterEligible ||
      !leafBindings.includes(definition.id)
    ) {
      reject(`facet query: unknown facet ${facetKey}`)
    }
    const values = array(filter.values, `facet query.filters[${index}].values`)
    if (
      values.length === 0 ||
      values.length >
        Math.min(
          definition.maxSelections,
          authority.queryContract.maxValuesPerFilter
        )
    ) {
      reject(`facet query: invalid value count for ${facetKey}`)
    }
    if (
      new Set(values.map((item) => JSON.stringify(item))).size !== values.length
    ) {
      reject(`facet query: duplicate value for ${facetKey}`)
    }
    if (definition.dataType === "BOUNDED_INTEGER") {
      const rule = definition.numericRule!
      if (
        values.some(
          (item) =>
            !Number.isInteger(item) ||
            Number(item) < rule.min ||
            Number(item) > rule.max
        )
      ) {
        reject(`facet query: out-of-range value for ${facetKey}`)
      }
    } else {
      const allowed = new Set(leafValueBindings[definition.id] ?? [])
      if (
        values.some(
          (item) =>
            typeof item !== "string" || item.length > 100 || !allowed.has(item)
        )
      ) {
        reject(`facet query: unknown value for ${facetKey}`)
      }
    }
    return Object.freeze({
      facetKey,
      values: Object.freeze([...(values as (string | number | boolean)[])]),
    })
  })
  const limit = integer(query.limit, "facet query.limit")
  if (limit < 1 || limit > authority.queryContract.maxLimit) {
    reject("facet query: limit is out of range")
  }
  return Object.freeze({ leafKey, filters: Object.freeze(normalized), limit })
}

function validateMobileLocalizedCandidateShape(
  value: unknown,
  context: string
): void {
  const candidate = record(value, context)
  exactKeys(candidate, ["en", "ar", "nativeReviewRequired"], context)
  nonBlank(candidate.en, `${context}.en`)
  nonBlank(candidate.ar, `${context}.ar`)
  if (typeof candidate.nativeReviewRequired !== "boolean") {
    reject(`${context}.nativeReviewRequired: expected boolean`)
  }
}

function validateMobileFacetDefinitionShape(
  value: unknown,
  context: string
): JsonRecord {
  const definition = record(value, context)
  exactKeys(
    definition,
    [
      "id",
      "publicKey",
      "labels",
      "dataType",
      "allowedValues",
      "numericRule",
      "applicableLeafKeys",
      "sourceAuthority",
      "candidateFilterEligible",
      "filterable",
      "sortable",
      "runtimeFilterable",
      "runtimeSortable",
      "cardinality",
      "maxSelections",
      "publicDtoProjection",
      "nativeReviewRequired",
      "ownerApproved",
      "provenance",
    ],
    context
  )
  const definitionId = nonBlank(definition.id, `${context}.id`)
  const publicKey = nonBlank(definition.publicKey, `${context}.publicKey`)
  if (
    !SAFE_FACET_ID_RE.test(definitionId) ||
    !SAFE_PUBLIC_KEY_RE.test(publicKey)
  ) {
    reject(`${context}: unsafe public facet identity`)
  }
  validateMobileLocalizedCandidateShape(definition.labels, `${context}.labels`)
  const values = array(definition.allowedValues, `${context}.allowedValues`)
  for (const [index, rawValue] of values.entries()) {
    const valueContext = `${context}.allowedValues[${index}]`
    const facetValue = record(rawValue, valueContext)
    const keys = Object.hasOwn(facetValue, "labels") ? ["id", "labels"] : ["id"]
    exactKeys(facetValue, keys, valueContext)
    const facetValueId = nonBlank(facetValue.id, `${valueContext}.id`)
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(facetValueId)) {
      reject(`${valueContext}.id: stable public value ID required`)
    }
    if (Object.hasOwn(facetValue, "labels")) {
      validateMobileLocalizedCandidateShape(
        facetValue.labels,
        `${valueContext}.labels`
      )
    }
  }
  if (definition.numericRule !== null) {
    const numericRule = record(definition.numericRule, `${context}.numericRule`)
    exactKeys(
      numericRule,
      ["min", "max", "integerOnly"],
      `${context}.numericRule`
    )
    integer(numericRule.min, `${context}.numericRule.min`)
    integer(numericRule.max, `${context}.numericRule.max`)
    if (numericRule.integerOnly !== true) {
      reject(`${context}.numericRule.integerOnly: expected true`)
    }
  }
  for (const [key, rawArray] of [
    ["applicableLeafKeys", definition.applicableLeafKeys],
    ["provenance", definition.provenance],
  ] as const) {
    const values = array(rawArray, `${context}.${key}`)
    if (values.some((item) => typeof item !== "string")) {
      reject(`${context}.${key}: expected string array`)
    }
  }
  const sourceAuthority = record(
    definition.sourceAuthority,
    `${context}.sourceAuthority`
  )
  exactKeys(
    sourceAuthority,
    ["kind", "id", "fieldOrRegistry"],
    `${context}.sourceAuthority`
  )
  nonBlank(sourceAuthority.kind, `${context}.sourceAuthority.kind`)
  nonBlank(sourceAuthority.id, `${context}.sourceAuthority.id`)
  nonBlank(
    sourceAuthority.fieldOrRegistry,
    `${context}.sourceAuthority.fieldOrRegistry`
  )
  if (
    !["TAXONOMY", "GIG_FIELD", "B2B_CONTEXT", "AVAILABILITY"].includes(
      String(sourceAuthority.kind)
    ) ||
    !["ENUM", "MULTI_ENUM", "BOOLEAN", "BOUNDED_INTEGER"].includes(
      String(definition.dataType)
    ) ||
    !["SINGLE", "MULTI"].includes(String(definition.cardinality)) ||
    !["STABLE_ID_ONLY", "BOOLEAN_ONLY", "BOUNDED_INTEGER_ONLY"].includes(
      String(definition.publicDtoProjection)
    ) ||
    integer(definition.maxSelections, `${context}.maxSelections`) < 1 ||
    definition.candidateFilterEligible !== true ||
    definition.filterable !== false ||
    definition.sortable !== false ||
    definition.runtimeFilterable !== false ||
    definition.runtimeSortable !== false ||
    typeof definition.nativeReviewRequired !== "boolean" ||
    definition.ownerApproved !== false
  ) {
    reject(`${context}: inert candidate-only facet posture required`)
  }
  return definition
}

function validateMobilePackageContractShape(
  value: unknown,
  context: string
): JsonRecord {
  const contract = record(value, context)
  if (contract.kind === "FIXED") {
    exactKeys(contract, ["kind", "tierCount"], context)
    integer(contract.tierCount, `${context}.tierCount`)
    return contract
  }
  if (contract.kind === "FIXED_UNIT") {
    exactKeys(
      contract,
      ["kind", "tierCount", "unitKey", "minQuantity", "maxQuantity"],
      context
    )
    integer(contract.tierCount, `${context}.tierCount`)
    nonBlank(contract.unitKey, `${context}.unitKey`)
    integer(contract.minQuantity, `${context}.minQuantity`)
    integer(contract.maxQuantity, `${context}.maxQuantity`)
    return contract
  }
  if (contract.kind === "TIERED") {
    exactKeys(
      contract,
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
    integer(contract.minTiers, `${context}.minTiers`)
    integer(contract.maxTiers, `${context}.maxTiers`)
    for (const key of ["requiredTierKeys", "optionalTierKeys"] as const) {
      const values = array(contract[key], `${context}.${key}`)
      if (values.some((item) => typeof item !== "string")) {
        reject(`${context}.${key}: expected string array`)
      }
    }
    if (typeof contract.allowTierGaps !== "boolean") {
      reject(`${context}.allowTierGaps: expected boolean`)
    }
    return contract
  }
  reject(`${context}: unknown package contract kind`)
}

function validateMobileServiceTypeSourceShape(
  value: unknown,
  context: string
): JsonRecord | null {
  const serviceType = record(value, context)
  if (serviceType.required === false) {
    exactKeys(serviceType, ["required"], context)
    return null
  }
  exactKeys(serviceType, ["required", "groupKey", "allowedValues"], context)
  const allowedValues = array(
    serviceType.allowedValues,
    `${context}.allowedValues`
  )
  const groupKey = nonBlank(serviceType.groupKey, `${context}.groupKey`)
  if (
    serviceType.required !== true ||
    !SAFE_PUBLIC_KEY_RE.test(groupKey) ||
    allowedValues.length === 0 ||
    allowedValues.some(
      (item) =>
        typeof item !== "string" || !SAFE_PUBLIC_KEY_RE.test(String(item))
    ) ||
    new Set(allowedValues).size !== allowedValues.length
  ) {
    reject(`${context}: unique stable service-type IDs required`)
  }
  return {
    groupKey,
    allowedValueIds: allowedValues,
  }
}

function validateMobileServiceTypeProjectionShape(
  value: unknown,
  context: string
): JsonRecord {
  const serviceType = record(value, context)
  exactKeys(serviceType, ["groupKey", "allowedValueIds"], context)
  const groupKey = nonBlank(serviceType.groupKey, `${context}.groupKey`)
  const allowedValues = array(
    serviceType.allowedValueIds,
    `${context}.allowedValueIds`
  )
  if (
    !SAFE_PUBLIC_KEY_RE.test(groupKey) ||
    allowedValues.length === 0 ||
    allowedValues.some(
      (item) =>
        typeof item !== "string" || !SAFE_PUBLIC_KEY_RE.test(String(item))
    ) ||
    new Set(allowedValues).size !== allowedValues.length
  ) {
    reject(`${context}: unique stable service-type IDs required`)
  }
  return serviceType
}

function validateMobileDeliveryModes(
  value: unknown,
  context: string
): string[] {
  const modes = array(value, context)
  const allowed = new Set(["REMOTE", "ON_SITE", "HYBRID"])
  if (
    modes.some((mode) => typeof mode !== "string" || !allowed.has(mode)) ||
    new Set(modes).size !== modes.length
  ) {
    reject(`${context}: unique public delivery-mode IDs required`)
  }
  return modes as string[]
}

export function validateServiceVnx1DMobileExport(
  value: unknown,
  sources: {
    structure: unknown
    taxonomyComponent: unknown
    gig: unknown
    brief: unknown
    availability: ServiceVnx1DAvailabilityCandidate
    facets: ServiceVnx1DFacetAuthority
    actualSha256: Readonly<{
      taxonomyComponent: string
      gig: string
      brief: string
      availability: string
      facets: string
    }>
  }
): ServiceVnx1DMobileExport {
  const candidate = record(value, "mobile export")
  exactKeys(
    candidate,
    [
      "schema",
      "release",
      "authorities",
      "localization",
      "nodes",
      "facetDefinitions",
      "summary",
    ],
    "mobile export"
  )
  if (candidate.schema !== SERVICE_VNX1_D_MOBILE_SCHEMA) {
    reject("mobile export: unsupported schema")
  }
  const release = validateCandidateRelease(
    candidate.release,
    { id: SERVICE_VNX1_D_MOBILE_ID, version: SERVICE_VNX1_D_MOBILE_VERSION },
    "mobile export.release",
    ["contractStatus", "effectiveSelectable"]
  )
  if (
    release.contractStatus !== "development-candidate" ||
    release.effectiveSelectable !== false
  ) {
    reject("mobile export: development-candidate posture drift")
  }
  validateExactPinSet(
    candidate.authorities,
    {
      taxonomyComponent: expectedPin(
        sources.taxonomyComponent,
        VNX1_D_ARTIFACT_PATHS.taxonomy,
        sources.actualSha256.taxonomyComponent,
        "taxonomy component"
      ),
      gigSchemaCandidate: expectedPin(
        sources.gig,
        VNX1_D_ARTIFACT_PATHS.gig,
        sources.actualSha256.gig,
        "Gig candidate"
      ),
      briefSchemaCandidate: expectedPin(
        sources.brief,
        VNX1_D_ARTIFACT_PATHS.brief,
        sources.actualSha256.brief,
        "Brief candidate"
      ),
      availabilityCandidate: expectedPin(
        sources.availability,
        VNX1_D_ARTIFACT_PATHS.availability,
        sources.actualSha256.availability,
        "availability candidate"
      ),
      facetAuthority: expectedPin(
        sources.facets,
        VNX1_D_ARTIFACT_PATHS.facets,
        sources.actualSha256.facets,
        "facet authority"
      ),
    },
    "mobile authorities"
  )
  const nodes = array(candidate.nodes, "mobile export.nodes").map(
    (item, index) => record(item, `mobile export.nodes[${index}]`)
  )
  if (nodes.length !== 198) reject("mobile export: expected 198 nodes")
  const roots = nodes.filter((node) => node.nodeKind === "root")
  const groups = nodes.filter((node) => node.nodeKind === "group")
  const leaves = nodes.filter((node) => node.nodeKind === "leaf")
  if (roots.length !== 14 || groups.length !== 48 || leaves.length !== 136) {
    reject("mobile export: node totals drift")
  }
  if (
    nodes.some(
      (node) =>
        node.candidateStatus !== "candidate" ||
        node.runtimeActive !== false ||
        node.effectiveSelectable !== false
    )
  ) {
    reject("mobile export: runtime selectability is forbidden")
  }
  const structure = record(sources.structure, "mobile structure")
  const categories = array(
    structure.categories,
    "mobile structure categories"
  ).map((item, index) => record(item, `mobile structure categories[${index}]`))
  const categoryKeys = categories.map((category, index) =>
    nonBlank(category.key, `mobile structure categories[${index}].key`)
  )
  if (new Set(categoryKeys).size !== categoryKeys.length) {
    reject("mobile export: structure category keys must be unique")
  }
  const categoryByKey = new Map(
    categories.map((category, index) => [categoryKeys[index], category])
  )
  exact(
    nodes.map((node) => String(node.key)),
    categories.map((category) => String(category.key)),
    "mobile export category order/set"
  )
  const expectedLeafKeys = categories
    .filter(
      (category) => category.nodeType === "leaf" && category.selectable === true
    )
    .map((category) => String(category.key))
  exact(
    leaves.map((leaf) => leaf.key),
    expectedLeafKeys,
    "mobile export leaf set"
  )
  const availabilityByLeaf = new Map(
    sources.availability.entries.map((entry) => [entry.leafKey, entry])
  )
  const gig = record(sources.gig, "mobile Gig")
  const gigSpecs = record(gig.categorySpecs, "mobile Gig categorySpecs")
  const packageContracts = record(
    gig.packageContracts,
    "mobile Gig packageContracts"
  )
  const sourceFacetDefinitions = sources.facets.definitions.map(
    (definition, index) =>
      validateMobileFacetDefinitionShape(
        definition,
        `mobile source facetDefinitions[${index}]`
      )
  )
  const candidateFacetDefinitions = array(
    candidate.facetDefinitions,
    "mobile export facet definitions"
  ).map((definition, index) =>
    validateMobileFacetDefinitionShape(
      definition,
      `mobile export facetDefinitions[${index}]`
    )
  )
  const sourceFacetDefinitionsById = new Map(
    sourceFacetDefinitions.map((definition) => [
      String(definition.id),
      definition,
    ])
  )
  if (sourceFacetDefinitionsById.size !== sourceFacetDefinitions.length) {
    reject("mobile export: source facet definition IDs must be unique")
  }
  const ancestryFor = (category: JsonRecord): string[] => {
    const ancestry: string[] = []
    const seen = new Set<string>()
    let cursor: JsonRecord | undefined = category
    while (cursor) {
      const key = String(cursor.key)
      if (seen.has(key)) reject(`mobile export: category cycle at ${key}`)
      seen.add(key)
      ancestry.unshift(key)
      if (cursor.parentKey === null) break
      const parentKey = nonBlank(
        cursor.parentKey,
        `mobile export: ${key}.parentKey`
      )
      const parent = categoryByKey.get(parentKey)
      if (!parent) {
        reject(`mobile export: missing category parent ${parentKey} for ${key}`)
      }
      cursor = parent
    }
    if (
      integer(category.depth, `${String(category.key)}.depth`) !==
      ancestry.length - 1
    ) {
      reject(`mobile export: category depth drift for ${String(category.key)}`)
    }
    return ancestry
  }
  for (const category of categories) ancestryFor(category)
  for (const [index, node] of nodes.entries()) {
    exactKeys(
      node,
      [
        "key",
        "slug",
        "parentKey",
        "ancestryKeys",
        "depth",
        "nodeKind",
        "candidateStatus",
        "labels",
        "candidateSelectable",
        "runtimeActive",
        "effectiveSelectable",
        "recommendedAvailabilityState",
        "unresolvedPublicGateSummary",
        "pricingMode",
        "packageContractSummary",
        "serviceType",
        "supportedDeliveryModes",
        "publicFacetIds",
        "publicFacetValues",
      ],
      `mobile export.nodes[${index}]`
    )
    const key = nonBlank(node.key, `mobile export.nodes[${index}].key`)
    const category = categoryByKey.get(key)
    if (!category) reject(`mobile export: unknown category ${key}`)
    if (
      node.slug !== category.slug ||
      node.parentKey !== category.parentKey ||
      node.depth !== category.depth ||
      node.nodeKind !== category.nodeType ||
      node.candidateStatus !== category.status
    ) {
      reject(`mobile export: structure projection drift for ${key}`)
    }
    exact(node.ancestryKeys, ancestryFor(category), `${key}: ancestry`)
    exact(
      node.labels,
      {
        en: record(category.labels, `${key}.labels`).en,
        ar: record(category.labels, `${key}.labels`).ar,
        nativeReviewRequired: category.nativeReviewRequired === true,
      },
      `${key}: labels`
    )
    const isLeaf = category.nodeType === "leaf" && category.selectable === true
    const availability = availabilityByLeaf.get(key)
    const gigSpec = isLeaf
      ? record(gigSpecs[key], `${key}.Gig spec`)
      : undefined
    if (isLeaf && (!availability || !gigSpec)) {
      reject(`mobile export: missing leaf authority ${key}`)
    }
    if (
      isLeaf &&
      (!SERVICE_VNX1_D_AVAILABILITY_STATES.includes(
        availability!.candidateRecommendedState
      ) ||
        typeof availability!.candidateSelectable !== "boolean" ||
        typeof availability!.safetyReviewRequired !== "boolean" ||
        typeof availability!.credentialEvidenceReviewRequired !== "boolean" ||
        typeof availability!.arabicEditorialReviewRequired !== "boolean" ||
        !array(
          availability!.dependencies.b2bDeferredSourceIds,
          `${key}.deferred dependencies`
        ).every((item) => typeof item === "string") ||
        !["packages", "fixed", "fixed-unit"].includes(
          String(gigSpec!.pricingModeDefault)
        ))
    ) {
      reject(`${key}: exact public availability/Gig posture required`)
    }
    const expectedServiceType = isLeaf
      ? validateMobileServiceTypeSourceShape(
          gigSpec!.serviceType,
          `${key}.source serviceType`
        )
      : null
    if (expectedServiceType !== null) {
      validateMobileServiceTypeProjectionShape(
        node.serviceType,
        `${key}.mobile serviceType`
      )
    }
    const expectedPackageContract = isLeaf
      ? validateMobilePackageContractShape(
          packageContracts[key],
          `${key}.source package contract`
        )
      : null
    if (isLeaf) {
      validateMobilePackageContractShape(
        node.packageContractSummary,
        `${key}.mobile package contract`
      )
    }
    const expectedFacetIds = isLeaf
      ? array(
          sources.facets.leafFacetBindings[key],
          `${key}.source facet IDs`
        ).map((facetId, facetIndex) => {
          const id = nonBlank(facetId, `${key}.source facet IDs[${facetIndex}]`)
          if (!sourceFacetDefinitionsById.has(id)) {
            reject(`${key}: unknown source facet definition ${id}`)
          }
          return id
        })
      : []
    if (new Set(expectedFacetIds).size !== expectedFacetIds.length) {
      reject(`${key}: duplicate source facet definition binding`)
    }
    const expectedFacetValues = isLeaf
      ? record(
          sources.facets.leafValueBindings[key],
          `${key}.source facet values`
        )
      : {}
    exactKeys(
      expectedFacetValues,
      expectedFacetIds,
      `${key}.source facet values`
    )
    for (const facetId of expectedFacetIds) {
      const definition = sourceFacetDefinitionsById.get(facetId)!
      const applicableLeafKeys = array(
        definition.applicableLeafKeys,
        `${facetId}.applicableLeafKeys`
      )
      if (!applicableLeafKeys.includes(key)) {
        reject(`${key}: source facet ${facetId} is not applicable`)
      }
      const values = array(
        expectedFacetValues[facetId],
        `${key}.source facet values.${facetId}`
      )
      if (values.some((value) => typeof value !== "string")) {
        reject(`${key}: source facet values must be string arrays`)
      }
      const allowedValueIds = new Set(
        array(definition.allowedValues, `${facetId}.allowedValues`).map(
          (rawValue, valueIndex) =>
            nonBlank(
              record(rawValue, `${facetId}.allowedValues[${valueIndex}]`).id,
              `${facetId}.allowedValues[${valueIndex}].id`
            )
        )
      )
      if (
        new Set(values).size !== values.length ||
        (definition.dataType === "BOUNDED_INTEGER"
          ? values.length !== 0
          : values.some((value) => !allowedValueIds.has(String(value))))
      ) {
        reject(`${key}: source facet values must be unique authority values`)
      }
    }
    if (isLeaf) {
      const mobileFacetValues = record(
        node.publicFacetValues,
        `${key}.mobile facet values`
      )
      exactKeys(
        mobileFacetValues,
        expectedFacetIds,
        `${key}.mobile facet values`
      )
    }
    const expectedDeliveryModes = isLeaf
      ? validateMobileDeliveryModes(
          availability!.supportedDeliveryModes,
          `${key}.source delivery modes`
        )
      : []
    validateMobileDeliveryModes(
      node.supportedDeliveryModes,
      `${key}.mobile delivery modes`
    )
    exact(
      {
        candidateSelectable: node.candidateSelectable,
        recommendedAvailabilityState: node.recommendedAvailabilityState,
        pricingMode: node.pricingMode,
        packageContractSummary: node.packageContractSummary,
        serviceType: node.serviceType,
        supportedDeliveryModes: node.supportedDeliveryModes,
        publicFacetIds: node.publicFacetIds,
        publicFacetValues: node.publicFacetValues,
        unresolvedPublicGateSummary: node.unresolvedPublicGateSummary,
      },
      {
        candidateSelectable: isLeaf ? availability!.candidateSelectable : false,
        recommendedAvailabilityState: isLeaf
          ? availability!.candidateRecommendedState
          : null,
        pricingMode: isLeaf ? gigSpec!.pricingModeDefault : null,
        packageContractSummary: expectedPackageContract,
        serviceType: expectedServiceType,
        supportedDeliveryModes: expectedDeliveryModes,
        publicFacetIds: expectedFacetIds,
        publicFacetValues: expectedFacetValues,
        unresolvedPublicGateSummary: isLeaf
          ? {
              ownerReviewRequired: true,
              safetyReviewRequired: availability!.safetyReviewRequired,
              credentialEvidenceReviewRequired:
                availability!.credentialEvidenceReviewRequired,
              arabicEditorialReviewRequired:
                availability!.arabicEditorialReviewRequired,
              b2bDependencyReviewRequired:
                availability!.dependencies.b2bDeferredSourceIds.length > 0,
            }
          : null,
      },
      `${key}: public projection`
    )
  }
  exact(
    candidateFacetDefinitions,
    sourceFacetDefinitions,
    "mobile export facet definitions"
  )
  exact(
    candidate.localization,
    {
      supportedLocales: ["en", "ar"],
      arabicDirection: "rtl",
      englishDirection: "ltr",
      stableIdsDirectionNeutral: true,
    },
    "mobile export localization"
  )
  exact(
    candidate.summary,
    {
      nodeCount: 198,
      rootCount: 14,
      groupCount: 48,
      selectableLeafCount: 136,
      candidateSelectableLeafCount: sources.availability.entries.filter(
        (entry) => entry.candidateSelectable
      ).length,
      runtimeActiveNodeCount: 0,
      effectiveSelectableLeafCount: 0,
      publicFacetDefinitionCount: sources.facets.definitions.length,
      privateFacetCount: sources.facets.privateFacetCandidates.length,
      rejectedFacetCount: sources.facets.rejectedFacetCandidates.length,
      publicSafe: true,
      runtimeActive: false,
      ownerApproved: false,
      publishReady: false,
      exporterVersion: "1.0.0",
    },
    "mobile export summary"
  )
  scanForbiddenPublicKeys(candidate, "mobile export")
  return value as ServiceVnx1DMobileExport
}

export function validateServiceVnx1DReviewBundle(
  value: unknown,
  sources: {
    taxonomyComponent: unknown
    gig: unknown
    brief: unknown
    availability: unknown
    actualSha256: Readonly<{
      taxonomyComponent: string
      gig: string
      brief: string
      availability: string
    }>
  }
): void {
  const bundle = value as ServiceReleaseBundleData
  validateServiceReleaseBundleData({ data: bundle, role: "historical" })
  const taxonomyRelease = record(
    record(sources.taxonomyComponent, "bundle taxonomy").release,
    "bundle taxonomy.release"
  )
  const gigRelease = record(
    record(sources.gig, "bundle Gig").release,
    "bundle Gig.release"
  )
  const briefRelease = record(
    record(sources.brief, "bundle Brief").release,
    "bundle Brief.release"
  )
  const availabilityRelease = record(
    record(sources.availability, "bundle availability").release,
    "bundle availability.release"
  )
  exact(
    bundle.release,
    {
      id: SERVICE_VNX1_D_BUNDLE_ID,
      version: SERVICE_VNX1_D_BUNDLE_VERSION,
      status: "candidate",
      domain: "services",
      generatedAt: "2026-08-10",
      source: "VNX1-D inert exact-four Services review candidate",
      activationRule:
        "Historical review validation only; not manifest-listed, owner-approved, published, runtime-resolvable, or selectable.",
      componentSummary: {
        taxonomyReleaseId: taxonomyRelease.id,
        gigSchemaReleaseId: gigRelease.id,
        briefSchemaReleaseId: briefRelease.id,
        availabilityReleaseId: availabilityRelease.id,
        componentCount: 4,
        ownerApproved: false,
        runtimeActive: false,
        publishReady: false,
      },
    },
    "review bundle.release"
  )
  if (
    bundle.release.id !== SERVICE_VNX1_D_BUNDLE_ID ||
    bundle.release.version !== SERVICE_VNX1_D_BUNDLE_VERSION ||
    bundle.release.status !== "candidate" ||
    Object.keys(bundle.components).join(",") !==
      "taxonomy,gigSchema,briefSchema,availability" ||
    bundle.components.taxonomy.id !== SERVICE_VNX1_D_TAXONOMY_ID ||
    bundle.components.availability.id !== SERVICE_VNX1_D_AVAILABILITY_ID
  ) {
    reject("review bundle: exact inert four-component composition required")
  }
  const expectedComponents = {
    taxonomy: {
      ...expectedPin(
        sources.taxonomyComponent,
        VNX1_D_ARTIFACT_PATHS.taxonomy,
        sources.actualSha256.taxonomyComponent,
        "bundle taxonomy"
      ),
      status: "candidate",
    },
    gigSchema: {
      ...expectedPin(
        sources.gig,
        VNX1_D_ARTIFACT_PATHS.gig,
        sources.actualSha256.gig,
        "bundle Gig"
      ),
      status: "candidate",
    },
    briefSchema: {
      ...expectedPin(
        sources.brief,
        VNX1_D_ARTIFACT_PATHS.brief,
        sources.actualSha256.brief,
        "bundle Brief"
      ),
      status: "candidate",
    },
    availability: {
      ...expectedPin(
        sources.availability,
        VNX1_D_ARTIFACT_PATHS.availability,
        sources.actualSha256.availability,
        "bundle availability"
      ),
      status: "candidate",
    },
  }
  for (const [key, expectedComponent] of Object.entries(expectedComponents)) {
    const expectedRecord = expectedComponent as JsonRecord
    const component = record(
      bundle.components[key as keyof typeof bundle.components],
      `bundle components.${key}`
    )
    exact(
      component,
      {
        id: expectedRecord.id,
        version: expectedRecord.version,
        status: expectedRecord.status,
        artifactPath: expectedRecord.artifactPath,
        sha256: expectedRecord.sha256,
      },
      `bundle components.${key}`
    )
  }
}

export function validateServiceVnx1DAuthorityManifest(
  value: unknown,
  sources: {
    inputs: Readonly<{
      structure: unknown
      vocabulary: unknown
      migration: unknown
      b2bManifest: unknown
      expansion: unknown
      gig: unknown
      brief: unknown
      vnx1CManifest: unknown
      legacyAvailability: unknown
    }>
    outputs: Readonly<{
      taxonomy: unknown
      availability: unknown
      facets: unknown
      mobile: unknown
      bundle: unknown
    }>
    pointers: Readonly<{
      bundleManifest: unknown
      reviewBundle: unknown
      taxonomyManifest: unknown
      gigManifest: unknown
      briefManifest: unknown
      availabilityManifest: unknown
    }>
    actualInputSha256: Readonly<Record<string, string>>
    actualOutputSha256: Readonly<Record<string, string>>
    actualPointerSha256: Readonly<Record<string, string>>
  }
): void {
  const manifest = record(value, "VNX1-D authority manifest")
  exactKeys(
    manifest,
    [
      "schema",
      "release",
      "pinnedInputAuthorities",
      "outputAuthorities",
      "compositionContract",
      "pointerGuard",
      "securityReview",
      "summary",
    ],
    "VNX1-D authority manifest"
  )
  if (manifest.schema !== SERVICE_VNX1_D_MANIFEST_SCHEMA) {
    reject("VNX1-D authority manifest: unsupported schema")
  }
  validateCandidateRelease(
    manifest.release,
    {
      id: SERVICE_VNX1_D_MANIFEST_ID,
      version: SERVICE_VNX1_D_MANIFEST_VERSION,
    },
    "VNX1-D authority manifest.release"
  )
  validateExactPinSet(
    manifest.pinnedInputAuthorities,
    {
      structureCandidate: expectedPin(
        sources.inputs.structure,
        VNX1_D_ARTIFACT_PATHS.structure,
        sources.actualInputSha256.structure,
        "manifest structure"
      ),
      b2bVocabularyCandidate: expectedPin(
        sources.inputs.vocabulary,
        VNX1_D_ARTIFACT_PATHS.vocabulary,
        sources.actualInputSha256.vocabulary,
        "manifest vocabulary"
      ),
      b2bMigrationCandidate: expectedPin(
        sources.inputs.migration,
        VNX1_D_ARTIFACT_PATHS.migration,
        sources.actualInputSha256.migration,
        "manifest migration"
      ),
      b2bAuthorityManifest: expectedPin(
        sources.inputs.b2bManifest,
        VNX1_D_ARTIFACT_PATHS.b2bManifest,
        sources.actualInputSha256.b2bManifest,
        "manifest B2B manifest"
      ),
      leafExpansionAuthority: expectedPin(
        sources.inputs.expansion,
        VNX1_D_ARTIFACT_PATHS.expansion,
        sources.actualInputSha256.expansion,
        "manifest expansion"
      ),
      gigSchemaCandidate: expectedPin(
        sources.inputs.gig,
        VNX1_D_ARTIFACT_PATHS.gig,
        sources.actualInputSha256.gig,
        "manifest Gig"
      ),
      briefSchemaCandidate: expectedPin(
        sources.inputs.brief,
        VNX1_D_ARTIFACT_PATHS.brief,
        sources.actualInputSha256.brief,
        "manifest Brief"
      ),
      vnx1CAuthorityManifest: expectedPin(
        sources.inputs.vnx1CManifest,
        VNX1_D_ARTIFACT_PATHS.vnx1CManifest,
        sources.actualInputSha256.vnx1CManifest,
        "manifest VNX1-C"
      ),
      legacyAvailabilityCandidate: expectedPin(
        sources.inputs.legacyAvailability,
        VNX1_D_ARTIFACT_PATHS.legacyAvailability,
        sources.actualInputSha256.legacyAvailability,
        "manifest legacy availability"
      ),
    },
    "pinnedInputAuthorities"
  )
  validateExactPinSet(
    manifest.outputAuthorities,
    {
      taxonomyComponent: expectedPin(
        sources.outputs.taxonomy,
        VNX1_D_ARTIFACT_PATHS.taxonomy,
        sources.actualOutputSha256.taxonomy,
        "manifest taxonomy output"
      ),
      availability: expectedPin(
        sources.outputs.availability,
        VNX1_D_ARTIFACT_PATHS.availability,
        sources.actualOutputSha256.availability,
        "manifest availability output"
      ),
      facets: expectedPin(
        sources.outputs.facets,
        VNX1_D_ARTIFACT_PATHS.facets,
        sources.actualOutputSha256.facets,
        "manifest facets output"
      ),
      mobileExport: expectedPin(
        sources.outputs.mobile,
        VNX1_D_ARTIFACT_PATHS.mobile,
        sources.actualOutputSha256.mobile,
        "manifest mobile output"
      ),
      reviewBundle: expectedPin(
        sources.outputs.bundle,
        VNX1_D_ARTIFACT_PATHS.bundle,
        sources.actualOutputSha256.bundle,
        "manifest bundle output"
      ),
    },
    "outputAuthorities"
  )
  const contract = record(manifest.compositionContract, "compositionContract")
  if (
    contract.leafSetRule !==
      "STRUCTURE_EQUALS_EXPANSION_EQUALS_GIG_EQUALS_BRIEF_EQUALS_AVAILABILITY_EQUALS_FACETS_EQUALS_MOBILE" ||
    contract.leafSetsEqual !== true ||
    contract.rootOrGroupSpecCount !== 0 ||
    contract.orphanSpecCount !== 0 ||
    contract.mobileAuthoritySetEqual !== true ||
    contract.bundleComponentCount !== 4 ||
    JSON.stringify(contract.bundleComponentNames) !==
      JSON.stringify([
        "taxonomy",
        "gigSchema",
        "briefSchema",
        "availability",
      ]) ||
    contract.facetsAreBundleComponent !== false ||
    contract.mobileExportIsBundleComponent !== false ||
    contract.vocabularyIsBundleComponent !== false ||
    contract.runtimeManifestRegistration !== false ||
    contract.pointerMovement !== false ||
    contract.runtimeReachable !== false ||
    contract.applicationImportClosure !== false ||
    contract.publicRouteImportClosure !== false ||
    contract.curationImportBoundary !== "PASS" ||
    contract.ownerApproved !== false ||
    contract.publishReady !== false
  ) {
    reject("VNX1-D authority manifest: composition/runtime boundary drift")
  }
  exact(
    contract.bundleComponentRefs,
    record(sources.outputs.bundle, "manifest bundle").components,
    "VNX1-D authority manifest bundle refs"
  )
  const bundleManifest = record(
    sources.pointers.bundleManifest,
    "bundle manifest"
  )
  const reviewBundle = record(sources.pointers.reviewBundle, "review bundle")
  const taxonomyManifest = record(
    sources.pointers.taxonomyManifest,
    "taxonomy manifest"
  )
  const gigManifest = record(sources.pointers.gigManifest, "Gig manifest")
  const briefManifest = record(sources.pointers.briefManifest, "Brief manifest")
  const availabilityManifest = record(
    sources.pointers.availabilityManifest,
    "availability manifest"
  )
  exact(
    manifest.pointerGuard,
    {
      bundleManifest: {
        artifactPath: VNX1_D_ARTIFACT_PATHS.bundleManifest,
        sha256: sources.actualPointerSha256.bundleManifest,
        currentReviewId: bundleManifest.currentReviewBundleId,
        currentPublishedId: bundleManifest.currentPublishedBundleId ?? null,
      },
      reviewBundle: {
        artifactPath: VNX1_D_ARTIFACT_PATHS.reviewBundle,
        sha256: sources.actualPointerSha256.reviewBundle,
        id: record(reviewBundle.release, "review bundle release").id,
      },
      taxonomyManifest: {
        artifactPath: VNX1_D_ARTIFACT_PATHS.taxonomyManifest,
        sha256: sources.actualPointerSha256.taxonomyManifest,
        currentReviewId: taxonomyManifest.currentReviewReleaseId,
        currentPublishedId: taxonomyManifest.currentPublishedReleaseId ?? null,
      },
      gigManifest: {
        artifactPath: VNX1_D_ARTIFACT_PATHS.gigManifest,
        sha256: sources.actualPointerSha256.gigManifest,
        currentReviewId: gigManifest.currentReviewReleaseId,
        currentPublishedId: gigManifest.currentPublishedReleaseId ?? null,
      },
      briefManifest: {
        artifactPath: VNX1_D_ARTIFACT_PATHS.briefManifest,
        sha256: sources.actualPointerSha256.briefManifest,
        currentReviewId: briefManifest.currentReviewReleaseId,
        currentPublishedId: briefManifest.currentPublishedReleaseId ?? null,
      },
      availabilityManifest: {
        artifactPath: VNX1_D_ARTIFACT_PATHS.availabilityManifest,
        sha256: sources.actualPointerSha256.availabilityManifest,
        currentReviewId: availabilityManifest.currentReviewReleaseId,
        currentPublishedId:
          availabilityManifest.currentPublishedReleaseId ?? null,
      },
      currentManifestBytesUnchanged: true,
      currentReviewPointersUnchanged: true,
      currentPublishedPointersAbsent: true,
    },
    "VNX1-D authority manifest pointer guard"
  )
  const security = record(manifest.securityReview, "securityReview")
  exact(
    security,
    {
      exactKeyValidation: true,
      prototypeDollarDottedKeyRejection: true,
      clientBriefLeakage: false,
      credentialEvidenceLeakage: false,
      contactPaymentLeakage: false,
      rawStorageLeakage: false,
      routesImplemented: false,
      indexesDefined: false,
      indexesApplied: false,
      runtimeImportsAdded: false,
      applicationImportsAdded: false,
      publicRouteImportsAdded: false,
    },
    "VNX1-D authority manifest security review"
  )
  const facts = structureFacts(sources.inputs.structure)
  const gig = record(sources.inputs.gig, "manifest Gig")
  const brief = record(sources.inputs.brief, "manifest Brief")
  const migration = record(sources.inputs.migration, "manifest migration")
  const vocabulary = record(sources.inputs.vocabulary, "manifest vocabulary")
  const availability = record(
    sources.outputs.availability,
    "manifest availability"
  )
  const facets = record(sources.outputs.facets, "manifest facets")
  const mobile = record(sources.outputs.mobile, "manifest mobile")
  const gigSpecs = record(gig.categorySpecs, "manifest Gig categorySpecs")
  const briefSpecs = record(
    brief.categoryBriefSpecs,
    "manifest Brief categoryBriefSpecs"
  )
  const leafSet = new Set(facts.leafKeys)
  const specKeys = new Set([
    ...Object.keys(gigSpecs),
    ...Object.keys(briefSpecs),
  ])
  const rootOrGroupSpecCount = [...specKeys].filter(
    (key) => !leafSet.has(key) && key.split(".").length < 2
  ).length
  const orphanSpecCount = [...specKeys].filter(
    (key) => !leafSet.has(key)
  ).length
  const availabilitySummary = record(
    availability.summary,
    "manifest availability.summary"
  )
  const facetSummary = record(facets.summary, "manifest facets.summary")
  const mobileSummary = record(mobile.summary, "manifest mobile.summary")
  const arabicDictionary = record(
    brief.arabicReviewDictionary,
    "manifest Brief arabicReviewDictionary"
  )
  const migrationSummary = record(
    migration.summary,
    "manifest migration.summary"
  )
  exact(
    manifest.summary,
    {
      nodeCount: facts.nodeCount,
      rootCount: facts.rootCount,
      groupCount: facts.groupCount,
      selectableLeafCount: facts.leafKeys.length,
      gigSpecCount: Object.keys(gigSpecs).length,
      briefSpecCount: Object.keys(briefSpecs).length,
      rootOrGroupSpecCount,
      orphanSpecCount,
      availabilityCoverage: availabilitySummary.coverage,
      facetLeafCoverage: facetSummary.leafCoverage,
      mobileNodeCount: mobileSummary.nodeCount,
      safetyReviewCount: availabilitySummary.safetyReviewCount,
      credentialEvidenceReviewCount:
        availabilitySummary.credentialEvidenceReviewCount,
      arabicEditorialFieldCount: array(
        arabicDictionary.fields,
        "manifest Brief arabicReviewDictionary.fields"
      ).length,
      arabicOwnerApprovedFieldCount: 0,
      b2bDeferredSourceCount: migrationSummary.reviewRequiredCount,
      b2bDeferredPromotedCount: 0,
      taxonomyRegistryCount: Object.keys(
        record(vocabulary.registries, "manifest vocabulary.registries")
      ).length,
      semanticRelationshipCount: array(
        vocabulary.semanticRelationships,
        "manifest vocabulary.semanticRelationships"
      ).length,
      semanticRelationshipRetirementCount: array(
        vocabulary.semanticRelationshipRetirements,
        "manifest vocabulary.semanticRelationshipRetirements"
      ).length,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    "VNX1-D authority manifest summary"
  )
}

export function expectedCandidateSelectable(
  state: ServiceVnx1DAvailabilityState
): boolean {
  return state === "ENABLED" || state === "ENABLED_SELF_DECLARED"
}
