import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import candidate1Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08.json"
import candidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2.json"
import registry1Json from "@/data/taxonomy/services/curation/b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08.json"
import registry2Json from "@/data/taxonomy/services/curation/b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08-2.json"
import technicalJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import matrixJson from "@/docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import { currentServiceTaxonomyReviewReleaseId } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  B2A3_W2_BUSINESS_CANDIDATE_2_ID,
  B2A3_W2_BUSINESS_CANDIDATE_ID,
  B2A3_W2_EXPLICIT_DECISION_REGISTRY_2_ID,
  B2A3_W2_EXPLICIT_DECISION_REGISTRY_ID,
  B2A3_W2_SOURCE_COUNT,
  B2A3_W2_SOURCE_DIGEST_SHA256,
  type ServiceVocabularyTopicWaveCurationCandidate,
  type ServiceVocabularyTopicWaveExplicitDecisionRegistry,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"
import {
  validateServiceVocabularyTopicWaveCurationCandidate,
  validateTopicWaveRegistryCandidateBinding,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-validation"
import type {
  ServiceVocabularyCurationCandidate,
  ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"

const candidate1 = candidate1Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const candidate2 = candidate2Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const registry1 = registry1Json as unknown as ServiceVocabularyTopicWaveExplicitDecisionRegistry
const registry2 = registry2Json as unknown as ServiceVocabularyTopicWaveExplicitDecisionRegistry
const vocabulary = vocabularyJson as unknown as ServiceVocabularyCurationCandidate
const migration = migrationJson as unknown as ServiceVocabularySourceMigrationCandidate

const SHA_PINS = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08.json":
    "215ff6cf05671fb4eafaf2581e123372381b93e0823e0e08ebe7ae3acd9c67e4",
  "data/taxonomy/services/curation/b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08.json":
    "ea2aa96bd65d881524be694d17702e35c4771a83ae4c2ca870072f28f36fd6a1",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2.json":
    "1b5a542543af978d454115be5f2b4a33945f4b9e709b7a2271b8374c92ea8af2",
  "data/taxonomy/services/curation/b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08-2.json":
    "1e15905d6acf3a83e31e86f7f71cf20ecdcea7a50d4acaa9e13fec9252420977",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json":
    "5cba3fddac6730422303a14be1bc33371d9970f1d4470d1365bad493f05bcfa3",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2.json":
    "e3f24064cba05a22626941507da6615e85c8bd02bd82dabbe44e9bc6fe6e6153",
  "data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-2.json":
    "bd9ce7caa08c33c72e8d7e66737068d50068b4ee09175a4a732af081154edba7",
  "data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json":
    "9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3",
} as const

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function decision(sourceSkillId: string) {
  const found = candidate2.sourceDecisions.find(
    (item) => item.sourceSkillId === sourceSkillId
  )
  expect(found, `missing ${sourceSkillId}`).toBeDefined()
  return found!
}

function relationship(relationshipId: string) {
  const found = candidate2.relationshipOperations.find(
    (item) => item.relationshipId === relationshipId
  )
  expect(found, `missing ${relationshipId}`).toBeDefined()
  return found!
}

describe("VNX1-B2A.3-W2.1 semantic correction", () => {
  it("pins candidate.1, candidate.2, both registries and frozen authorities by actual bytes", () => {
    for (const [path, expected] of Object.entries(SHA_PINS)) {
      expect(sha256(path), path).toBe(expected)
    }
  })

  it("validates candidate.1 and candidate.2 with exact registry equality", () => {
    for (const [candidate, registry] of [
      [candidate1, registry1],
      [candidate2, registry2],
    ] as const) {
      validateServiceVocabularyTopicWaveCurationCandidate(
        candidate,
        registry,
        vocabulary,
        migration,
        structureJson,
        technicalJson,
        matrixJson
      )
      validateTopicWaveRegistryCandidateBinding(registry, candidate)
    }
    expect(registry2.decisions).toEqual(candidate2.sourceDecisions)
    expect(registry2.summary).toEqual(candidate2.summary)
  })

  it("uses the immutable 98-source partition without fabrication or overlap", () => {
    expect(candidate2.release.id).toBe(B2A3_W2_BUSINESS_CANDIDATE_2_ID)
    expect(candidate2.predecessorCandidateId).toBe(B2A3_W2_BUSINESS_CANDIDATE_ID)
    expect(registry2.id).toBe(B2A3_W2_EXPLICIT_DECISION_REGISTRY_2_ID)
    expect(candidate1.release.id).toBe(B2A3_W2_BUSINESS_CANDIDATE_ID)
    expect(registry1.id).toBe(B2A3_W2_EXPLICIT_DECISION_REGISTRY_ID)
    expect(candidate2.scope.sourceSkillCount).toBe(B2A3_W2_SOURCE_COUNT)
    expect(candidate2.scope.sourceScopeDigestSha256).toBe(B2A3_W2_SOURCE_DIGEST_SHA256)
    expect(
      createHash("sha256")
        .update([...candidate2.scope.sourceSkillIds].sort().join("\n"))
        .digest("hex")
    ).toBe(B2A3_W2_SOURCE_DIGEST_SHA256)
    expect(new Set(candidate2.scope.sourceSkillIds).size).toBe(98)
    expect(new Set(candidate2.sourceDecisions.map((item) => item.sourceSkillId)).size).toBe(98)
    const scope = new Set(candidate2.scope.sourceSkillIds)
    expect(technicalJson.scope.sourceSkillIds.filter((id) => scope.has(id))).toEqual([])
    expect(
      matrixJson.waves
        .filter((wave) => wave.waveId !== "B2A3-W2")
        .flatMap((wave) => wave.sourceSkillIds)
        .filter((id) => scope.has(id))
    ).toEqual([])
    const migrationIds = new Set(migration.mappings.map((item) => item.sourceSkillId))
    expect(candidate2.scope.sourceSkillIds.filter((id) => !migrationIds.has(id))).toEqual([])
  })

  it("closes onboarding and market-research capability/output semantics", () => {
    expect(decision("skill_onboarding").targetIds).toEqual(["skill.employee-onboarding"])
    expect(decision("skill_onboarding").nativeReviewRequired).toBe(true)
    expect(decision("skill_market-research").targetIds).toEqual(["skill.market-research"])
    expect(relationship("market-research-report-output").memberIds).toEqual([
      "skill.market-research",
      "deliverable.market-research-report",
    ])
  })

  it("defines shared-target labels independently of source ordering", () => {
    const expected = {
      "skill.candidate-screening": "Candidate Screening",
      "skill.competitor-analysis": "Competitor Analysis",
      "skill.conversion-measurement": "Conversion Measurement",
      "skill.recruiting": "Recruiting",
    } as const
    const contributors = new Map<string, string[]>()
    for (const item of [...candidate2.sourceDecisions].reverse()) {
      for (const targetId of item.targetIds) {
        contributors.set(targetId, [...(contributors.get(targetId) ?? []), item.sourceSkillId])
      }
    }
    for (const [targetId, sourceIds] of contributors) {
      if (sourceIds.length < 2) continue
      const operation = candidate2.targetOperations.find((item) => item.targetId === targetId)
      expect(operation?.operation, targetId).toBe("ADD")
      if (operation?.operation === "ADD") {
        expect(operation.labels.en, targetId).toBe(expected[targetId as keyof typeof expected])
        expect(new Set(operation.sourceDecisionIds), targetId).toEqual(new Set(sourceIds))
      }
    }
    const conversion = candidate2.targetOperations.find(
      (item) => item.targetId === "skill.conversion-measurement"
    )
    expect(conversion?.operation).toBe("ADD")
    if (conversion?.operation === "ADD") {
      expect(conversion.labels).toEqual({ en: "Conversion Measurement", ar: "قياس التحويلات" })
      expect(conversion.labels.en).not.toBe(decision("skill_conversion-api").sourceLabels.en)
    }
  })

  it("preserves pixel and measurement method identity without synonym MERGEs", () => {
    const pixelSources = [
      "skill_conversion-api",
      "skill_conversion-tracking",
      "skill_meta-pixel",
      "skill_pixel-setup",
      "skill_snap-pixel",
      "skill_tiktok-pixel",
      "skill_utm-tracking",
    ]
    for (const sourceId of pixelSources) {
      expect(decision(sourceId).proposedAction).toBe("MAP")
      expect(decision(sourceId).reasonCode).not.toContain("SYNONYM")
    }
    expect(decision("skill_pixel-setup").targetIds).toEqual(["skill.pixel-implementation"])
    expect(decision("skill_utm-tracking").targetIds).toEqual(["skill.utm-tracking"])
    expect(relationship("meta-pixel-platform").memberIds).toContain("platform.meta-ads")
    expect(relationship("snap-pixel-platform").memberIds).toContain("platform.snapchat-ads")
    expect(relationship("tiktok-pixel-platform").memberIds).toContain("platform.tiktok-ads")
    expect(candidate2.sourceDecisions.filter((item) => item.proposedAction === "MERGE")).toEqual([])
  })

  it("keeps SEO marketplace distinctions and technical methods executable", () => {
    expect(decision("skill_seo").targetIds).toEqual(["specialization.seo"])
    expect(decision("skill_local-seo").targetIds).toEqual(["skill.local-seo"])
    expect(decision("skill_on-page-seo").targetIds).toEqual(["skill.on-page-seo"])
    expect(decision("skill_technical-seo").targetIds).toEqual(["skill.technical-seo"])
    expect(decision("skill_core-web-vitals").targetIds).toEqual([
      "skill.core-web-vitals-optimization",
    ])
    expect(decision("skill_schema-markup").targetIds).toEqual([
      "skill.schema-markup-implementation",
    ])
    expect(relationship("local-seo-context").memberIds).toContain("specialization.seo")
    expect(relationship("on-page-seo-context").memberIds).toContain("specialization.seo")
    expect(relationship("core-web-vitals-technical-seo").memberIds).toContain("skill.technical-seo")
    expect(relationship("schema-markup-technical-seo").memberIds).toContain("skill.technical-seo")
  })

  it("preserves branded ad, recruiting and project-method contexts", () => {
    const expectedRelationships = {
      "skill_google-search-ads": "google-search-ads-platform",
      "skill_google-display-ads": "google-display-ads-platform",
      "skill_google-shopping-ads": "google-shopping-ads-platform",
      "skill_performance-max": "performance-max-google-ads",
      "skill_linkedin-recruiting": "linkedin-recruiting-platform",
      skill_agile: "agile-project-management",
      skill_scrum: "scrum-project-management",
      skill_kanban: "kanban-project-management",
    } as const
    for (const [sourceId, relationshipId] of Object.entries(expectedRelationships)) {
      expect(decision(sourceId).relationshipRequirements.map((item) => item.relationshipId)).toContain(
        relationshipId
      )
    }
    expect(decision("skill_linkedin-recruiting").targetIds).toEqual(["skill.recruiting"])
    for (const sourceId of ["skill_agile", "skill_scrum", "skill_kanban"]) {
      expect(decision(sourceId).targetIds[0]).toMatch(/^skill\.(agile|scrum|kanban)-project-practice$/)
    }
  })

  it("proves bookkeeping, HR, project, W4-content and W3-commerce boundaries", () => {
    expect(decision("skill_bookkeeping").targetIds).toEqual(["skill.bookkeeping"])
    expect(decision("skill_recruiting").targetIds).toEqual(["skill.recruiting"])
    expect(decision("skill_candidate-screening").targetIds).toEqual(["skill.candidate-screening"])
    expect(decision("skill_project-management").targetIds).toEqual(["skill.project-management"])
    expect(decision("skill_project-plan").targetIds).toEqual(["deliverable.project-plan"])
    expect(decision("skill_content-creation").reasonCode).toBe("MARKETING_CONTENT_OUTPUT_BOUNDARY")
    expect(decision("skill_order-processing").targetIds).toEqual(["skill.order-processing"])
    expect(candidate2.scope.sourceSkillIds).not.toContain("skill_e-commerce-development")
  })

  it("keeps finance capabilities free of credential or authorization claims", () => {
    for (const sourceId of [
      "skill_vat",
      "skill_vat-filing",
      "skill_payroll",
      "skill_accounting",
      "skill_bookkeeping",
      "skill_accounts-payable",
      "skill_accounts-receivable",
    ]) {
      const text = JSON.stringify(decision(sourceId)).toLowerCase()
      expect(text).not.toMatch(/licen[cs]|credential|authori[sz]|approval claim/)
    }
  })

  it("traces every ADD contributor and every relationship member", () => {
    const decisionsById = new Map(candidate2.sourceDecisions.map((item) => [item.sourceSkillId, item]))
    for (const operation of candidate2.targetOperations) {
      if (operation.operation !== "ADD") continue
      const expected = candidate2.sourceDecisions
        .filter((item) => item.targetIds.includes(operation.targetId))
        .map((item) => item.sourceSkillId)
      expect(new Set(operation.sourceDecisionIds), operation.targetId).toEqual(new Set(expected))
      expect(operation.sourceDecisionIds.every((id) => decisionsById.has(id))).toBe(true)
    }
    const existingIds = new Set<string>()
    for (const values of Object.values(vocabulary.registries)) {
      for (const item of values) existingIds.add(item.id)
    }
    for (const operation of technicalJson.targetOperations) {
      if (operation.operation === "ADD") existingIds.add(operation.targetId)
    }
    for (const operation of candidate2.targetOperations) {
      if (operation.operation === "ADD") existingIds.add(operation.targetId)
    }
    for (const operation of candidate2.relationshipOperations) {
      expect(operation.memberIds.every((id) => existingIds.has(id)), operation.relationshipId).toBe(true)
      for (const sourceId of operation.sourceDecisionIds) {
        expect(decision(sourceId).relationshipRequirements.map((item) => item.relationshipId)).toContain(
          operation.relationshipId
        )
      }
    }
  })

  it("recalculates summary and preserves the exact empty editorial queue", () => {
    const actionCounts = Object.fromEntries(
      Object.keys(candidate2.summary.actionCounts).map((key) => [
        key,
        candidate2.sourceDecisions.filter((item) => item.proposedAction === key).length,
      ])
    )
    const confidenceCounts = Object.fromEntries(
      Object.keys(candidate2.summary.confidenceCounts).map((key) => [
        key,
        candidate2.sourceDecisions.filter((item) => item.confidence === key).length,
      ])
    )
    expect(candidate2.summary).toMatchObject({
      sourceSkillCount: 98,
      resolvedCandidateCount: 98,
      deferredEditorialCount: 0,
      actionCounts,
      confidenceCounts,
      targetAddCount: candidate2.targetOperations.filter((item) => item.operation === "ADD").length,
      relationshipOperationCount: candidate2.relationshipOperations.length,
      editorialQueueCount: 0,
    })
    expect(candidate1.summary).toMatchObject({ resolvedCandidateCount: 98, deferredEditorialCount: 0 })
    expect(candidate2.unresolvedEditorialQueue).toEqual([])
    expect(registry2.decisions.filter((item) => item.decisionStatus === "DEFERRED_EDITORIAL")).toEqual([])
  })

  it("keeps candidate.2 inert, pointers unchanged and the bundle at four components", () => {
    expect(candidate2.release).toMatchObject({
      version: "0.1.0-candidate.2",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    })
    expect(currentServiceTaxonomyReviewReleaseId).toBe(
      "service-taxonomy-legacy-core-candidate-2026-07-30"
    )
    expect(currentServiceReleaseReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    expect(currentServiceTaxonomyReviewReleaseId).not.toBe(candidate2.release.id)
    const bundle = resolveServiceReleaseBundle(currentServiceReleaseReviewBundleId)
    expect(Object.keys(bundle.data.components)).toHaveLength(4)
    expect(
      bundleManifestJson.bundles.some(
        (entry) => entry.id === currentServiceReleaseReviewBundleId
      )
    ).toBe(true)
  })
})
