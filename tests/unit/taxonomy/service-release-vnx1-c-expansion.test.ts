/**
 * @vitest-environment node
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import expansionJson from "@/data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json"
import b2bManifestJson from "@/data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"
import legacyBriefJson from "@/data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json"
import legacyGigJson from "@/data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import {
  ServiceVnx1CValidationError,
  validateServiceVnx1CExpansionAuthority,
  type ServiceVnx1CExpansionValidationSources,
} from "@/lib/taxonomy/data/service-vnx1-c-validation"
import {
  buildVnx1CLeafExpansionAuthority,
  VNX1_C_LEAF_EXPANSION_OUTPUT_PATH,
  VNX1_C_LEAF_EXPANSION_RELEASE_ID,
} from "../../../scripts/taxonomy/generate-vnx1-c-leaf-expansion.mjs"
import { writeImmutableJson } from "../../../scripts/taxonomy/immutable-artifact-writer.mjs"

const builtAuthority = buildVnx1CLeafExpansionAuthority()

const EXPANSION_PATH = VNX1_C_LEAF_EXPANSION_OUTPUT_PATH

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
} as const

const sha256 = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex")

const sources: ServiceVnx1CExpansionValidationSources = {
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

const clone = <T>(value: T): T => structuredClone(value)

function expectRejected(value: unknown, message: RegExp): void {
  expect(() => validateServiceVnx1CExpansionAuthority(value, sources)).toThrow(
    ServiceVnx1CValidationError
  )
  expect(() => validateServiceVnx1CExpansionAuthority(value, sources)).toThrow(
    message
  )
}

function replaceExactStrings(value: unknown, from: string, to: string): void {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      if (value[index] === from) value[index] = to
      else replaceExactStrings(value[index], from, to)
    }
    return
  }
  if (value === null || typeof value !== "object") return
  const object = value as Record<string, unknown>
  for (const [key, child] of Object.entries(object)) {
    if (child === from) object[key] = to
    else replaceExactStrings(child, from, to)
  }
}

describe("VNX1-C explicit Gig/Brief leaf expansion authority", () => {
  it("validates the exact frozen 136-leaf authority and recalculated summary", () => {
    const authority = validateServiceVnx1CExpansionAuthority(
      expansionJson,
      sources
    )

    expect(authority.release).toMatchObject({
      id: "service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10",
      version: "0.1.0-candidate.1",
      status: "candidate",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
    expect(authority.leaves).toHaveLength(136)
    expect(authority.summary).toEqual({
      structureNodeCount: 198,
      rootCount: 14,
      groupCount: 48,
      leafCount: 136,
      expansionModeCounts: {
        DIRECT_REUSE: 37,
        MERGE: 6,
        NET_NEW: 65,
        REKEY: 17,
        SPLIT_CHILD: 11,
      },
      pricingModeCounts: { fixed: 28, "fixed-unit": 35, packages: 73 },
      serviceTypeRequiredLeafCount: 27,
      translationReviewLeafCount: 136,
      safetyReviewLeafCount: 42,
      credentialPolicyLeafCount: 27,
      plannedNewMetadataFieldCount: 14,
      plannedNewFeatureRowCount: 8,
      plannedNewExtraCount: 6,
      plannedBriefFieldCount: 129,
      b2bDeferredSourceCount: 65,
      deferredVocabularyPromotedCount: 0,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
  })

  it("proves the four audit reports form a disjoint exact 136-leaf union", () => {
    const leafKeys = structureJson.categories
      .filter((category) => category.nodeType === "leaf" && category.selectable)
      .map((category) => category.key)
    const reports = [
      "docs/agent-runs/2026-08-10_0817_agent-a-creative-media-writing-schema-audit.md",
      "docs/agent-runs/2026-08-10_0817_agent-b-programming-data-ai-schema-audit.md",
      "docs/agent-runs/2026-08-10_0817_agent-c-business-finance-marketing-schema-audit.md",
      "docs/agent-runs/2026-08-10_0817_agent-d-lifestyle-education-adversarial-schema-audit.md",
    ].map((path) => readFileSync(path, "utf8"))
    const reportSets = reports.map(
      (report) => new Set(leafKeys.filter((key) => report.includes(`\`${key}\``)))
    )

    expect(reportSets.map((items) => items.size)).toEqual([43, 30, 38, 25])
    const union = new Set(reportSets.flatMap((items) => [...items]))
    expect([...union].sort()).toEqual([...leafKeys].sort())
    for (let left = 0; left < reportSets.length; left += 1) {
      for (let right = left + 1; right < reportSets.length; right += 1) {
        expect([...reportSets[left]].filter((key) => reportSets[right].has(key))).toEqual([])
      }
    }
  })

  it("pins every frozen byte authority and preserves all 65 B2B deferrals", () => {
    expect(sources.actualSha256).toEqual({
      structure: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
      vocabulary: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
      migration: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
      b2bManifest: "95db897be55802f892316233c4951e9e951126b0aa72f72debce24b980dfc0aa",
      legacyGig: "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e",
      legacyBrief: "e024b9d48dc3804b5fa14d3175b49fed7ecd2feee25704000b416589b450330d",
    })
    const deferred = migrationJson.mappings.filter(
      (row) => row.proposedAction === "REVIEW_REQUIRED"
    )
    expect(deferred).toHaveLength(65)
    expect(deferred.every((row) => row.targetIds.length === 0)).toBe(true)
    expect(
      expansionJson.leaves.flatMap(
        (leaf) => leaf.vocabularyDependencies.requiredResolvedTargetIds
      )
    ).toEqual([])
  })

  it("resolves every metadata, feature, extra, service-type, and Brief field reference", () => {
    const metadataKeys = new Set([
      ...Object.keys(legacyGigJson.metadataFields),
      ...Object.keys(legacyGigJson.presetFieldDefinitions),
      ...expansionJson.definitionPlan.metadataFields.map((item) => item.key),
    ])
    const featureKeys = new Set([
      ...Object.keys(legacyGigJson.featureRows),
      ...expansionJson.definitionPlan.featureRows.map((item) => item.key),
    ])
    const extraKeys = new Set([
      ...Object.keys(legacyGigJson.extras),
      ...expansionJson.definitionPlan.extras.map((item) => item.key),
    ])
    const briefKeys = new Set(
      expansionJson.definitionPlan.briefFields.map((item) => item.key)
    )
    const serviceTypes = new Map(
      legacyGigJson.serviceTypeGroups.map((group) => [
        group.key,
        new Set(group.values),
      ])
    )

    expect(legacyGigJson.serviceTypeGroups).toHaveLength(8)
    for (const leaf of expansionJson.leaves) {
      for (const key of [
        ...leaf.gigSchema.metadataRequiredKeys,
        ...leaf.gigSchema.metadataOptionalKeys,
        ...leaf.gigSchema.augmentKeys,
      ]) {
        expect(metadataKeys.has(key), `${leaf.leafKey}: ${key}`).toBe(true)
      }
      for (const key of leaf.gigSchema.featureRowKeys) {
        expect(featureKeys.has(key), `${leaf.leafKey}: ${key}`).toBe(true)
      }
      for (const key of leaf.gigSchema.allowedExtraKeys) {
        expect(extraKeys.has(key), `${leaf.leafKey}: ${key}`).toBe(true)
      }
      for (const key of leaf.clientBrief.fieldKeys) {
        expect(briefKeys.has(key), `${leaf.leafKey}: ${key}`).toBe(true)
      }
      if (leaf.gigSchema.serviceTypeRequirement === "REQUIRED") {
        const values = serviceTypes.get(leaf.gigSchema.serviceTypeGroupKey!)
        expect(values).toBeTruthy()
        expect(
          leaf.gigSchema.allowedServiceTypeValues.every((value) =>
            values?.has(value)
          )
        ).toBe(true)
      }
    }
  })

  it("keeps pricing finite, fixed-unit contracts bounded, and file prompts governed/optional", () => {
    const fieldByKey = new Map(
      expansionJson.definitionPlan.briefFields.map((field) => [field.key, field])
    )
    for (const leaf of expansionJson.leaves) {
      expect(["packages", "fixed", "fixed-unit"]).toContain(
        leaf.gigSchema.pricingModeDefault
      )
      if (leaf.gigSchema.pricingModeDefault === "fixed-unit") {
        expect(leaf.gigSchema.packageContract).toMatchObject({
          kind: "FIXED_UNIT",
          tierCount: 1,
          minQuantity: 1,
        })
        expect(leaf.gigSchema.packageContract).toHaveProperty("unitKey")
      }
      for (const key of leaf.clientBrief.fileFieldKeys) {
        expect(leaf.clientBrief.requiredFieldKeys).not.toContain(key)
        expect(fieldByKey.get(key)).toMatchObject({
          inputType: "file",
          uploadPurpose: "client_brief_attachment",
        })
      }
    }
  })

  it("regenerates byte-identically through the immutable writer", () => {
    const before = readFileSync(EXPANSION_PATH)
    writeImmutableJson(EXPANSION_PATH, builtAuthority, {
      releaseId: VNX1_C_LEAF_EXPANSION_RELEASE_ID,
    })
    expect(readFileSync(EXPANSION_PATH).equals(before)).toBe(true)
    expect(
      readFileSync(
        "scripts/taxonomy/generate-vnx1-c-leaf-expansion.mjs",
        "utf8"
      )
    ).toContain("writeImmutableJson")
  })

  it("rejects missing, duplicated, orphaned, and summary-drifted leaves", () => {
    const missing = clone(expansionJson)
    missing.leaves.pop()
    expectRejected(missing, /exactly 136/)

    const duplicate = clone(expansionJson)
    duplicate.leaves[1] = clone(duplicate.leaves[0])
    expectRejected(duplicate, /Duplicate expansion leaf/)

    const orphaned = clone(expansionJson)
    orphaned.leaves[0].groupKey = "data.ai-ml"
    expectRejected(orphaned, /ancestry mismatch/)

    const summary = clone(expansionJson)
    summary.summary.leafCount = 135
    expectRejected(summary, /summary is not exactly recalculated/)
  })

  it("rejects pin drift, unresolved registries, unsupported pricing, and invalid service types", () => {
    const pin = clone(expansionJson)
    pin.pinnedAuthorities.structureCandidate.sha256 = "0".repeat(64)
    expectRejected(pin, /frozen authority drift/)

    const metadata = clone(expansionJson)
    metadata.leaves[0].gigSchema.metadataRequiredKeys.push("unknown-field")
    expectRejected(metadata, /unknown metadata/)

    const feature = clone(expansionJson)
    feature.leaves[0].gigSchema.featureRowKeys.push("unknown-feature")
    expectRejected(feature, /unknown feature row/)

    const extra = clone(expansionJson)
    extra.leaves[0].gigSchema.allowedExtraKeys.push("unknown-extra")
    expectRejected(extra, /unknown extra/)

    const pricing = clone(expansionJson) as unknown as {
      leaves: { gigSchema: { pricingModeDefault: string } }[]
    }
    pricing.leaves[0].gigSchema.pricingModeDefault = "hourly"
    expectRejected(pricing, /unsupported pricing mode/)

    const serviceType = clone(expansionJson)
    const requiredLeaf = serviceType.leaves.find(
      (leaf) => leaf.gigSchema.serviceTypeRequirement === "REQUIRED"
    )!
    requiredLeaf.gigSchema.allowedServiceTypeValues = ["unknown-service-type"]
    expectRejected(serviceType, /invalid required service type/)
  })

  it("rejects unresolved vocabulary promotion and contact/payment/secret field authority", () => {
    const unresolved = clone(expansionJson) as unknown as {
      leaves: {
        vocabularyDependencies: { requiredResolvedTargetIds: string[] }
      }[]
      summary: { deferredVocabularyPromotedCount: number }
    }
    unresolved.leaves[0].vocabularyDependencies.requiredResolvedTargetIds = [
      "skill.unresolved-target",
    ]
    unresolved.summary.deferredVocabularyPromotedCount = 1
    expectRejected(unresolved, /unresolved or retired B2B target/)

    const contact = clone(expansionJson)
    replaceExactStrings(contact, "service-scope", "email")
    expectRejected(contact, /forbidden field key email/)

    const unsafeKey = JSON.parse(JSON.stringify(expansionJson)) as Record<
      string,
      unknown
    >
    Object.defineProperty(unsafeKey, "$set", {
      value: true,
      enumerable: true,
    })
    expectRejected(unsafeKey, /unsafe dynamic key/)
  })
})
