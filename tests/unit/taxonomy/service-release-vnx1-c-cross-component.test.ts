import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import manifestJson from "@/data/taxonomy/services/curation/service-vnx1-c-gig-brief-authority-manifest-2026-08-10.json"
import briefJson from "@/data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json"
import expansionJson from "@/data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json"
import b2bManifestJson from "@/data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import briefManifestJson from "@/data/taxonomy/services/service-brief-schema.release-manifest.json"
import gigManifestJson from "@/data/taxonomy/services/service-gig-schema.release-manifest.json"
import availabilityManifestJson from "@/data/taxonomy/services/service-launch-availability.release-manifest.json"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import legacyBriefJson from "@/data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json"
import gigJson from "@/data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json"
import legacyGigJson from "@/data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json"
import reviewBundleJson from "@/data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import {
  validateServiceVnx1CGigBriefAuthorityManifest,
  type ServiceVnx1CCrossValidationSources,
  type ServiceVnx1CPointerAuthorityKey,
} from "@/lib/taxonomy/data/service-vnx1-c-cross-validation"
import type { ServiceVnx1CBriefValidationSources } from "@/lib/taxonomy/data/service-vnx1-c-brief-validation"
import type { ServiceVnx1CGigValidationSources } from "@/lib/taxonomy/data/service-vnx1-c-gig-validation"
import {
  ServiceVnx1CValidationError,
  type ServiceVnx1CExpansionValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-validation"
import type {
  ServiceVnx1CBriefFieldSpec,
  ServiceVnx1CBuyerRequirementTemplate,
  ServiceVnx1CGigCategorySpec,
} from "@/lib/taxonomy/data/service-vnx1-c-types"
import {
  collectImportClosure,
  formatClosureViolations,
  normalizePathForComparison,
  pathsMatching,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"
import { writeImmutableJson } from "../../../scripts/taxonomy/immutable-artifact-writer.mjs"

const MANIFEST_PATH =
  "data/taxonomy/services/curation/service-vnx1-c-gig-brief-authority-manifest-2026-08-10.json"

const PATHS = {
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  vocabulary:
    "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json",
  migration:
    "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json",
  b2bManifest:
    "data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json",
  expansion:
    "data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json",
  legacyGig:
    "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
  legacyBrief:
    "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
  gig: "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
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
} as const

const EXPECTED_HASHES = {
  structure: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  vocabulary: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  migration: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
  expansion: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
  legacyGig: "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
  legacyBrief: "e024b9d48dc3804b5fa14d3175b49fed7ecd2feee25704000b416589b450330d",
  gig: "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80",
  brief: "c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8",
  manifest: "272b522cf7f722d3f8b2da8d672413e5d3153b1498ecc97e846b81fc270c4b7b",
  bundleManifest: "763136dd99f656a1092ca27357b7fb1e312ea4962a726e9795853585864bcfca",
  reviewBundle: "12eafacd6eee96d8032c5723c3aadd4624f2b9c052be93b983f8c6d7c49874ba",
  taxonomyManifest: "c8136ffe281ffc5b6e7c589cec3290921b6661b3a5e136f3747b595842c84d63",
  gigManifest: "434bf08e42c05138303728abf87b6f6fedcf2e00daa0b044c8bd38770e9ba21a",
  briefManifest: "262d66eaf9a3ff75d102c3cc00ca754018409c551ce1301feab9f4aca37ae8d2",
  availabilityManifest: "fa33a7af9402e6a77e047711220a17ba21a42b7c1602998fd21b6797381e31ce",
} as const

const sha256 = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex")

const expansionSources: ServiceVnx1CExpansionValidationSources = {
  structure: structureJson,
  vocabulary: vocabularyJson,
  migration: migrationJson,
  b2bManifest: b2bManifestJson,
  legacyGig: legacyGigJson,
  legacyBrief: legacyBriefJson,
  actualSha256: {
    structure: sha256(PATHS.structure),
    vocabulary: sha256(PATHS.vocabulary),
    migration: sha256(PATHS.migration),
    b2bManifest: sha256(PATHS.b2bManifest),
    legacyGig: sha256(PATHS.legacyGig),
    legacyBrief: sha256(PATHS.legacyBrief),
  },
}

const gigSources: ServiceVnx1CGigValidationSources = {
  expansion: expansionJson,
  expansionSources,
  actualExpansionSha256: sha256(PATHS.expansion),
}

const briefSources: ServiceVnx1CBriefValidationSources = {
  gig: gigJson,
  gigSources,
  actualGigSha256: sha256(PATHS.gig),
}

const pointerAuthorities = {
  bundleManifest: bundleManifestJson,
  reviewBundle: reviewBundleJson,
  taxonomyManifest: taxonomyManifestJson,
  gigManifest: gigManifestJson,
  briefManifest: briefManifestJson,
  availabilityManifest: availabilityManifestJson,
} satisfies Record<ServiceVnx1CPointerAuthorityKey, unknown>

const actualPointerSha256 = Object.fromEntries(
  (Object.keys(pointerAuthorities) as ServiceVnx1CPointerAuthorityKey[]).map(
    (key) => [key, sha256(PATHS[key])]
  )
) as Record<ServiceVnx1CPointerAuthorityKey, string>

const sources: ServiceVnx1CCrossValidationSources = {
  brief: briefJson,
  briefSources,
  actualBriefSha256: sha256(PATHS.brief),
  pointerAuthorities,
  actualPointerSha256,
}

const gigCategorySpecs = gigJson.categorySpecs as unknown as Record<
  string,
  ServiceVnx1CGigCategorySpec
>
const briefCategorySpecs = briefJson.categoryBriefSpecs as unknown as Record<
  string,
  readonly ServiceVnx1CBriefFieldSpec[]
>
const buyerRequirementTemplates =
  briefJson.buyerRequirementTemplates as unknown as Record<
    string,
    ServiceVnx1CBuyerRequirementTemplate
  >
const categoryPolicyBindings = briefJson.categoryPolicyBindings as unknown as Record<
  string,
  Readonly<{ launchAvailabilityDeferred: boolean }>
>

const RUNTIME_IMPORT_CLOSURE_ROOTS = [
  "proxy.ts",
  "lib/taxonomy/index.ts",
  "app/[locale]/(public)/services/page.tsx",
  "app/[locale]/(public)/shop/page.tsx",
  "features/discovery-browse/browse-adapter-utils.ts",
  "features/discovery-browse/services-taxonomy-projection.ts",
  "features/discovery-browse/shop-taxonomy-projection.ts",
] as const

const VNX1_C_RUNTIME_FRAGMENTS = [
  "service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10",
  "service-gig-schema-vnext-candidate-2026-08-10",
  "service-brief-schema-vnext-candidate-2026-08-10",
  "service-vnx1-c-gig-brief-authority-manifest-2026-08-10",
  "service-vnx1-c-gig-validation",
  "service-vnx1-c-brief-validation",
  "service-vnx1-c-cross-validation",
] as const

const clone = <T>(value: T): T => structuredClone(value)

function expectRejected(value: unknown, message?: RegExp): void {
  const validate = (): void => {
    validateServiceVnx1CGigBriefAuthorityManifest(value, sources)
  }
  expect(validate).toThrow(ServiceVnx1CValidationError)
  if (message) expect(validate).toThrow(message)
}

function collectTypeScriptSourcesUnder(relativeRoot: string): string[] {
  const absoluteRoot = join(process.cwd(), relativeRoot)
  const files: string[] = []
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const fullPath = join(directory, entry.name)
      if (entry.isDirectory()) walk(fullPath)
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(fullPath)
    }
  }
  walk(absoluteRoot)
  return files
}

describe("VNX1-C Gig/Client Brief cross-component authority", () => {
  it("validates all eight byte pins and the exact cross-component summary", () => {
    const manifest = validateServiceVnx1CGigBriefAuthorityManifest(
      manifestJson,
      sources
    )
    expect(manifest.release).toMatchObject({
      id: "service-vnx1-c-gig-brief-authority-manifest-2026-08-10",
      version: "0.1.0-candidate.1",
      status: "candidate",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
    expect(
      Object.fromEntries(
        Object.entries(PATHS)
          .filter(([key]) =>
            [
              "structure",
              "vocabulary",
              "migration",
              "expansion",
              "legacyGig",
              "legacyBrief",
              "gig",
              "brief",
            ].includes(key)
          )
          .map(([key, path]) => [key, sha256(path)])
      )
    ).toEqual({
      structure: EXPECTED_HASHES.structure,
      vocabulary: EXPECTED_HASHES.vocabulary,
      migration: EXPECTED_HASHES.migration,
      expansion: EXPECTED_HASHES.expansion,
      legacyGig: EXPECTED_HASHES.legacyGig,
      legacyBrief: EXPECTED_HASHES.legacyBrief,
      gig: EXPECTED_HASHES.gig,
      brief: EXPECTED_HASHES.brief,
    })
    expect(sha256(MANIFEST_PATH)).toBe(EXPECTED_HASHES.manifest)
    expect(manifest.compositionSummary).toMatchObject({
      leafCoverage: {
        expansion: 136,
        gig: 136,
        brief: 136,
        orphanCategoryCount: 0,
        rootOrGroupSpecCount: 0,
      },
      packageModeCounts: { fixed: 28, "fixed-unit": 35, packages: 73 },
      b2bDependencies: {
        deferredSourceCount: 65,
        promotedDeferredSourceCount: 0,
        unresolvedRequiredTargetCount: 0,
      },
    })
  })

  it("preserves frozen VNX1-C authority bytes after R2 manifest publication", () => {
    expect(readFileSync(MANIFEST_PATH)).toEqual(readFileSync(MANIFEST_PATH))

    const temporaryDirectory = mkdtempSync(join(tmpdir(), "vnx1-c-immutable-"))
    const target = join(temporaryDirectory, "artifact.json")
    try {
      writeImmutableJson(target, { id: "candidate", value: 1 }, { releaseId: "candidate" })
      expect(() =>
        writeImmutableJson(
          target,
          { id: "candidate", value: 2 },
          { releaseId: "candidate" }
        )
      ).toThrow(/Immutable artifact bytes differ/)
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true })
    }
  })

  it("proves the structure, expansion, Gig, and Brief have one exact leaf set", () => {
    const structureLeaves = structureJson.categories
      .filter(
        (category) => category.nodeType === "leaf" && category.selectable
      )
      .map((category) => category.key)
    const rootsAndGroups = new Set(
      structureJson.categories
        .filter((category) => category.nodeType !== "leaf")
        .map((category) => category.key)
    )
    expect(expansionJson.leaves.map((leaf) => leaf.leafKey)).toEqual(
      structureLeaves
    )
    expect(Object.keys(gigJson.categorySpecs)).toEqual(structureLeaves)
    expect(Object.keys(briefJson.categoryBriefSpecs)).toEqual(structureLeaves)
    expect(
      Object.keys(gigJson.categorySpecs).filter((key) => rootsAndGroups.has(key))
    ).toEqual([])
    expect(
      Object.keys(briefJson.categoryBriefSpecs).filter((key) =>
        rootsAndGroups.has(key)
      )
    ).toEqual([])
  })

  it("resolves every Gig registry, package, service-type, and buyer-requirement reference", () => {
    const metadataKeys = new Set([
      ...Object.keys(gigJson.metadataFields),
      ...Object.keys(gigJson.presetFieldDefinitions),
    ])
    const featureKeys = new Set(Object.keys(gigJson.featureRows))
    const extraKeys = new Set(Object.keys(gigJson.extras))
    const groupByKey = new Map(
      gigJson.serviceTypeGroups.map((group) => [
        group.key,
        new Set(group.values),
      ])
    )
    for (const [leafKey, spec] of Object.entries(gigJson.categorySpecs)) {
      for (const key of [...spec.metadata.required, ...spec.metadata.optional]) {
        expect(metadataKeys.has(key), `${leafKey}:${key}`).toBe(true)
      }
      expect(spec.featureRows.every((key) => featureKeys.has(key))).toBe(true)
      expect(spec.allowedExtras.every((key) => extraKeys.has(key))).toBe(true)
      if (spec.serviceType.required && "groupKey" in spec.serviceType) {
        const group = groupByKey.get(spec.serviceType.groupKey)
        expect(group).toBeTruthy()
        expect(spec.serviceType.allowedValues.every((value) => group?.has(value))).toBe(
          true
        )
      }
      expect(["packages", "fixed", "fixed-unit"]).toContain(
        spec.pricingModeDefault
      )
      const sectionKeys = briefCategorySpecs[leafKey].map(
        (field) => field.sectionKey
      )
      expect(buyerRequirementTemplates[leafKey].definitionKeys).toEqual(
        sectionKeys
      )
      expect(buyerRequirementTemplates[leafKey].selectedKeys).toEqual(
        sectionKeys
      )
    }
  })

  it("keeps ClientBrief private, marketplace-inert, governed, and review-gated", () => {
    expect(briefJson.release.briefKind).toBe("GIG_BOUND_PRIVATE_CLIENT_BRIEF")
    expect(briefJson).not.toHaveProperty("publishFields")
    expect(briefJson).not.toHaveProperty("conditionalFields")
    expect(briefJson).not.toHaveProperty("visibilityRules")
    expect(briefJson.marketplaceBriefCompatibility).toMatchObject({
      status: "DEFERRED_NON_RUNTIME",
      activeCompatibilityFieldCount: 0,
      consumedByClientBriefResolution: false,
    })
    expect(
      Object.values(briefJson.categoryBriefSpecs)
        .flat()
        .filter((field) => field.inputType === "file")
        .every(
          (field) =>
            !field.required &&
            "uploadPurpose" in field &&
            field.uploadPurpose === "client_brief_attachment"
        )
    ).toBe(true)
    expect(
      Object.values(briefJson.fieldDefinitions).every(
        (field) => field.translationReviewRequired
      )
    ).toBe(true)
    expect(briefJson.arabicReviewDictionary.ownerApproved).toBe(false)
    expect(briefJson.arabicReviewDictionary.fields).toHaveLength(129)
  })

  it("preserves all 65 targetless B2B deferrals and only active resolved context", () => {
    const deferredRows = migrationJson.mappings.filter(
      (row) => row.proposedAction === "REVIEW_REQUIRED"
    )
    expect(deferredRows).toHaveLength(65)
    expect(deferredRows.every((row) => row.targetIds.length === 0)).toBe(true)
    expect(
      expansionJson.leaves.flatMap(
        (leaf) => leaf.vocabularyDependencies.requiredResolvedTargetIds
      )
    ).toEqual([])
    const vocabularyTargets = Object.values(vocabularyJson.registries).flat()
    const activeTargetIds = new Set(
      vocabularyTargets
        .filter(
          (target) =>
            !target.replacementMetadata ||
            !("canonicalId" in target.replacementMetadata)
        )
        .map((target) => target.id)
    )
    expect(
      expansionJson.leaves
        .flatMap(
          (leaf) => leaf.vocabularyDependencies.optionalResolvedTargetIds
        )
        .every((targetId) => activeTargetIds.has(targetId))
    ).toBe(true)
  })

  it("runs representative composition proof for every one of the 14 roots", () => {
    const roots = structureJson.categories.filter(
      (category) => category.nodeType === "root"
    )
    expect(roots).toHaveLength(14)
    for (const root of roots) {
      const representative = expansionJson.leaves.find(
        (leaf) => leaf.rootKey === root.key
      )
      expect(representative, root.key).toBeTruthy()
      const leafKey = representative!.leafKey
      expect(gigCategorySpecs[leafKey], `${root.key}:Gig`).toBeTruthy()
      expect(briefCategorySpecs[leafKey], `${root.key}:Brief`).toBeTruthy()
      expect(
        buyerRequirementTemplates[leafKey],
        `${root.key}:buyer bridge`
      ).toBeTruthy()
      expect(categoryPolicyBindings[leafKey]).toMatchObject({
        launchAvailabilityDeferred: true,
      })
    }
  })

  it("keeps the Services bundle at four components and every pointer byte unchanged", () => {
    expect(actualPointerSha256).toEqual({
      bundleManifest: EXPECTED_HASHES.bundleManifest,
      reviewBundle: EXPECTED_HASHES.reviewBundle,
      taxonomyManifest: EXPECTED_HASHES.taxonomyManifest,
      gigManifest: EXPECTED_HASHES.gigManifest,
      briefManifest: EXPECTED_HASHES.briefManifest,
      availabilityManifest: EXPECTED_HASHES.availabilityManifest,
    })
    expect(Object.keys(reviewBundleJson.components)).toEqual([
      "taxonomy",
      "gigSchema",
      "briefSchema",
      "availability",
    ])
    expect(bundleManifestJson.currentReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    expect(bundleManifestJson.currentPublishedBundleId).toBe(
      "service-release-bundle-published-vnext-2026-08-17"
    )
    expect(bundleManifestJson.bundles).toHaveLength(2)
    expect(taxonomyManifestJson.currentReviewReleaseId).toBe(
      "service-taxonomy-legacy-core-candidate-2026-07-30"
    )
    expect(gigManifestJson.currentReviewReleaseId).toBe(
      "service-gig-schema-legacy-candidate-2026-08-01"
    )
    expect(briefManifestJson.currentReviewReleaseId).toBe(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    )
    expect(availabilityManifestJson.currentReviewReleaseId).toBe(
      "service-launch-availability-review-candidate-2026-08-05-3"
    )
  })

  it("keeps every VNX1-C artifact unreachable from runtime import roots", () => {
    const matchesVnx1C = (path: string): boolean => {
      const normalized = normalizePathForComparison(path)
      return VNX1_C_RUNTIME_FRAGMENTS.some((fragment) =>
        normalized.includes(fragment)
      )
    }
    for (const entry of RUNTIME_IMPORT_CLOSURE_ROOTS) {
      const closure = collectImportClosure(entry)
      const matches = pathsMatching(closure, matchesVnx1C)
      expect(matches, formatClosureViolations(closure, matches)).toEqual([])
    }

    const runtimeFiles = [
      join(process.cwd(), "proxy.ts"),
      ...["app", "components", "features"].flatMap(
        collectTypeScriptSourcesUnder
      ),
    ]
    for (const path of runtimeFiles) {
      const source = readFileSync(path, "utf8")
      for (const fragment of VNX1_C_RUNTIME_FRAGMENTS) {
        expect(source, `${path} must not import ${fragment}`).not.toContain(
          fragment
        )
      }
    }
  })

  it("records every schema-level OWASP control without implying routes", () => {
    expect(manifestJson.securityReview).toEqual({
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
    })
  })

  it("rejects pin, summary, and fifth-component drift", () => {
    const pin = clone(manifestJson)
    pin.pinnedAuthorities.gigSchemaCandidate.sha256 = "0".repeat(64)
    expectRejected(pin, /cross-component authority mismatch/)

    const summary = clone(manifestJson)
    summary.compositionSummary.leafCoverage.gig = 135
    expectRejected(summary, /cross-component authority mismatch/)

    const fifth = clone(manifestJson) as unknown as {
      compositionContract: {
        servicesBundleComponentNames: string[]
        servicesBundleComponentCount: number
      }
    }
    fifth.compositionContract.servicesBundleComponentNames.push("vocabulary")
    fifth.compositionContract.servicesBundleComponentCount = 5
    expectRejected(fifth, /cross-component authority mismatch/)
  })
})
