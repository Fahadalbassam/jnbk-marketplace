import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import expansionJson from "@/data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json"
import b2bManifestJson from "@/data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"
import legacyBriefJson from "@/data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json"
import gigJson from "@/data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json"
import legacyGigJson from "@/data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import {
  parseServiceVnx1CGigCandidateJson,
  validateServiceVnx1CGigCandidate,
  type ServiceVnx1CGigValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-gig-validation"
import {
  ServiceVnx1CValidationError,
  type ServiceVnx1CExpansionValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-validation"
import type {
  ServiceVnx1CGigCategorySpec,
  ServiceVnx1CPackageContract,
} from "@/lib/taxonomy/data/service-vnx1-c-types"

const GIG_PATH =
  "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json"

const PATHS = {
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  vocabulary:
    "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json",
  migration:
    "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json",
  b2bManifest:
    "data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json",
  legacyGig:
    "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
  legacyBrief:
    "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
  expansion:
    "data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json",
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

const sources: ServiceVnx1CGigValidationSources = {
  expansion: expansionJson,
  expansionSources,
  actualExpansionSha256: sha256(PATHS.expansion),
}

const clone = <T>(value: T): T => structuredClone(value)

function expectRejected(value: unknown, message?: RegExp): void {
  const validate = (): void => {
    validateServiceVnx1CGigCandidate(value, sources)
  }
  expect(validate).toThrow(ServiceVnx1CValidationError)
  if (message) expect(validate).toThrow(message)
}

describe("VNX1-C immutable 136-leaf Gig schema candidate", () => {
  it("validates exact identity, authority pins, coverage, registries, and summary", () => {
    const candidate = validateServiceVnx1CGigCandidate(gigJson, sources)

    expect(candidate.release).toMatchObject({
      id: "service-gig-schema-vnext-candidate-2026-08-10",
      version: "0.2.0-candidate.1",
      status: "candidate",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
    expect(Object.keys(candidate.categorySpecs)).toHaveLength(136)
    expect(Object.keys(candidate.categoryDefaultKeys)).toHaveLength(14)
    expect(Object.keys(candidate.subcategoryAugmentKeys)).toHaveLength(136)
    expect(candidate.serviceTypeGroups).toHaveLength(8)
    expect(candidate.summary).toEqual({
      categorySpecCount: 136,
      rootDefaultCount: 14,
      leafAugmentCount: 136,
      metadataFieldCount: 73,
      presetFieldDefinitionCount: 65,
      optionSetCount: 61,
      featureRowCount: 54,
      extraCount: 54,
      serviceTypeGroupCount: 8,
      newMetadataFieldCount: 14,
      newFeatureRowCount: 8,
      newExtraCount: 6,
      composedMetadataReferenceCount: 937,
      pricingModeCounts: { fixed: 28, "fixed-unit": 35, packages: 73 },
      serviceTypeRequiredLeafCount: 27,
      safetyReviewLeafCount: 42,
      credentialPolicyLeafCount: 27,
      deferredVocabularySourceCount: 65,
      requiredVocabularyTargetCount: 0,
      duplicatedVocabularyApplicabilityCount: 0,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
    expect(sources.actualExpansionSha256).toBe(
      "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda"
    )
  })

  it("projects accepted registries plus only the explicitly planned definitions", () => {
    expect(Object.keys(gigJson.metadataFields).slice(0, 59)).toEqual(
      Object.keys(legacyGigJson.metadataFields)
    )
    expect(Object.keys(gigJson.metadataFields).slice(59)).toEqual(
      expansionJson.definitionPlan.metadataFields.map((item) => item.key)
    )
    expect(Object.keys(gigJson.featureRows).slice(0, 46)).toEqual(
      Object.keys(legacyGigJson.featureRows)
    )
    expect(Object.keys(gigJson.extras).slice(0, 48)).toEqual(
      Object.keys(legacyGigJson.extras)
    )
    expect(gigJson.optionSets).toEqual(legacyGigJson.optionSets)
    expect(gigJson.presetFieldDefinitions).toEqual(
      legacyGigJson.presetFieldDefinitions
    )
    for (const definition of [
      ...expansionJson.definitionPlan.metadataFields,
      ...expansionJson.definitionPlan.featureRows,
      ...expansionJson.definitionPlan.extras,
    ]) {
      expect(definition.translationReviewRequired).toBe(true)
      expect(definition.provenance.contributingLeafKeys.length).toBeGreaterThan(0)
    }
  })

  it("proves deterministic metadata composition and finite package/service-type contracts", () => {
    const categorySpecs = gigJson.categorySpecs as unknown as Record<
      string,
      ServiceVnx1CGigCategorySpec
    >
    const rootDefaults = gigJson.categoryDefaultKeys as unknown as Record<
      string,
      readonly string[]
    >
    const leafAugments = gigJson.subcategoryAugmentKeys as unknown as Record<
      string,
      readonly string[]
    >
    const packageContracts = gigJson.packageContracts as unknown as Record<
      string,
      ServiceVnx1CPackageContract
    >
    const metadataKeys = new Set([
      ...Object.keys(gigJson.metadataFields),
      ...Object.keys(gigJson.presetFieldDefinitions),
    ])
    const serviceTypeByKey = new Map(
      gigJson.serviceTypeGroups.map((group) => [
        group.key,
        new Set(group.values),
      ])
    )

    for (const leaf of expansionJson.leaves) {
      const spec = categorySpecs[leaf.leafKey]
      expect(spec).toBeTruthy()
      expect(leafAugments[leaf.leafKey]).toEqual(
        leaf.gigSchema.augmentKeys
      )
      expect(packageContracts[leaf.leafKey]).toEqual(
        leaf.gigSchema.packageContract
      )
      for (const key of [
        ...spec.metadata.required,
        ...spec.metadata.optional,
        ...rootDefaults[leaf.rootKey],
        ...leafAugments[leaf.leafKey],
      ]) {
        expect(metadataKeys.has(key), `${leaf.leafKey}:${key}`).toBe(true)
      }
      if (spec.serviceType.required) {
        const values = serviceTypeByKey.get(spec.serviceType.groupKey)
        expect(values).toBeTruthy()
        expect(spec.serviceType.allowedValues.every((value) => values?.has(value))).toBe(
          true
        )
      }
      expect(["packages", "fixed", "fixed-unit"]).toContain(
        spec.pricingModeDefault
      )
    }
  })

  it("contains explicit executable proof for every required domain cluster", () => {
    const categorySpecs = gigJson.categorySpecs as unknown as Record<
      string,
      ServiceVnx1CGigCategorySpec
    >
    const packageContracts = gigJson.packageContracts as unknown as Record<
      string,
      ServiceVnx1CPackageContract
    >
    const representativeLeaves = [
      "architecture-engineering.interior-design",
      "photography.event-photography",
      "data.ai-agents-automation",
      "business.business-consulting",
      "finance-accounting.tax-vat-services",
      "admin-customer-support.customer-support-services",
      "programming-tech.backend-api-development",
      "data.data-engineering",
      "writing-translation.localization",
      "tutoring-education.coding-instruction",
      "local-services.cleaning-services",
      "tutoring-education.career-coaching",
    ]
    for (const leafKey of representativeLeaves) {
      expect(categorySpecs[leafKey], leafKey).toBeTruthy()
      expect(packageContracts[leafKey], leafKey).toBeTruthy()
      const authorityLeaf = expansionJson.leaves.find(
        (leaf) => leaf.leafKey === leafKey
      )
      expect(authorityLeaf, leafKey).toBeTruthy()
      expect(authorityLeaf?.policy.launchAvailabilityDeferred).toBe(true)
    }
    expect(
      expansionJson.leaves.find(
        (leaf) => leaf.leafKey === "finance-accounting.tax-vat-services"
      )?.policy
    ).toMatchObject({ safetyReviewRequired: true, credentialPolicyRequired: true })
  })

  it("parses the candidate without losing duplicate-key evidence and regenerates byte-identically", () => {
    const bytes = readFileSync(GIG_PATH)
    const parsed = parseServiceVnx1CGigCandidateJson(bytes.toString("utf8"))
    expect(validateServiceVnx1CGigCandidate(parsed, sources).release.id).toBe(
      gigJson.release.id
    )
    expect(() =>
      parseServiceVnx1CGigCandidateJson('{"safe":1,"safe":2}')
    ).toThrow(/Duplicate JSON object key safe/)

    execFileSync(process.execPath, [
      "scripts/taxonomy/generate-vnx1-c-gig-schema.mjs",
    ])
    expect(readFileSync(GIG_PATH)).toEqual(bytes)
  })

  it("rejects prototype, constructor, dollar, and unexpected dotted dynamic keys", () => {
    for (const unsafeKey of ["__proto__", "prototype", "constructor", "$set"]) {
      const candidate = clone(gigJson) as unknown as {
        metadataFields: Record<string, unknown>
      }
      Object.defineProperty(candidate.metadataFields, unsafeKey, {
        value: {},
        enumerable: true,
      })
      expectRejected(candidate, /unsafe dynamic key/)
    }

    const dotted = clone(gigJson) as unknown as {
      metadataFields: Record<string, unknown>
    }
    dotted.metadataFields["unexpected.path"] = {}
    expectRejected(dotted, /unsafe dynamic key/)
  })

  it("rejects oversized values, unknown types, script labels, and unbounded numbers", () => {
    const oversizedText = clone(gigJson)
    oversizedText.release.source = "x".repeat(10_001)
    expectRejected(oversizedText, /string is oversized/)

    const oversizedArray = clone(gigJson) as unknown as {
      serviceTypeGroups: unknown[]
    }
    oversizedArray.serviceTypeGroups = Array.from({ length: 20_001 }, () => ({}))
    expectRejected(oversizedArray, /array is oversized/)

    const oversizedOptions = clone(gigJson) as unknown as {
      metadataFields: Record<string, { localizedOptions: unknown[] }>
    }
    oversizedOptions.metadataFields["project-scale"].localizedOptions = Array.from(
      { length: 101 },
      (_, index) => ({
        value: `option-${index}`,
        labels: { en: `Option ${index}`, ar: `خيار ${index}` },
        translationReviewRequired: true,
      })
    )
    expectRejected(oversizedOptions, /projection mismatch/)

    const unknownType = clone(gigJson) as unknown as {
      metadataFields: Record<string, { type: string }>
    }
    unknownType.metadataFields["service-scope"].type = "arbitrary-object"
    expectRejected(unknownType, /projection mismatch/)

    const scriptLabel = clone(gigJson) as unknown as {
      metadataFields: Record<string, { labels: { en: string } }>
    }
    scriptLabel.metadataFields["service-scope"].labels.en =
      "<script>alert(1)</script>"
    expectRejected(scriptLabel)

    const unbounded = clone(gigJson) as unknown as {
      metadataFields: Record<string, { constraints: { max: number } }>
    }
    unbounded.metadataFields["expected-volume"].constraints.max = Number.POSITIVE_INFINITY
    expectRejected(unbounded, /number must be finite/)
  })

  it("rejects orphan coverage, unsupported pricing, invalid references, and ninth service types", () => {
    const orphan = clone(gigJson) as unknown as {
      categorySpecs: Record<string, unknown>
    }
    orphan.categorySpecs["data.orphan"] = clone(
      orphan.categorySpecs["data.data-analysis"]
    )
    expectRejected(orphan, /coverage/)

    const pricing = clone(gigJson) as unknown as {
      categorySpecs: Record<string, { pricingModeDefault: string }>
    }
    pricing.categorySpecs["data.data-analysis"].pricingModeDefault = "hourly"
    expectRejected(pricing)

    const metadata = clone(gigJson) as unknown as {
      categorySpecs: Record<string, { metadata: { required: string[] } }>
    }
    metadata.categorySpecs["data.data-analysis"].metadata.required.push(
      "unknown-field"
    )
    expectRejected(metadata)

    const ninthGroup = clone(gigJson) as unknown as {
      serviceTypeGroups: unknown[]
    }
    ninthGroup.serviceTypeGroups.push({ key: "convenience-group", values: [] })
    expectRejected(ninthGroup, /exact eight/)
  })

  it("rejects client-owned release state and contact, payment, or raw-storage fields", () => {
    const clientReleaseState = clone(gigJson) as unknown as {
      release: Record<string, unknown>
    }
    clientReleaseState.release.serverState = "published"
    expectRejected(clientReleaseState, /unknown key serverState/)

    const rawStorage = clone(gigJson) as unknown as {
      categorySpecs: Record<string, Record<string, unknown>>
    }
    rawStorage.categorySpecs["data.data-analysis"].storageKey = "raw/object/key"
    expectRejected(rawStorage, /unknown key storageKey/)

    for (const forbiddenKey of ["email", "payment-method", "bank-account"]) {
      const contact = clone(gigJson) as unknown as {
        categorySpecs: Record<string, { metadata: { required: string[] } }>
      }
      contact.categorySpecs["data.data-analysis"].metadata.required[0] =
        forbiddenKey
      expectRejected(contact)
    }
  })
})
