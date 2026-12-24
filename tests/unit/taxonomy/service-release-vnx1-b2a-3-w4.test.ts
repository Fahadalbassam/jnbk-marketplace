import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import candidateJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09.json"
import registryJson from "@/data/taxonomy/services/curation/b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09.json"
import technicalJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import partitionJson from "@/docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import bundleJson from "@/data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import {
  B2A3_W4_EXPLICIT_DECISION_REGISTRY_ID,
  B2A3_W4_SOURCE_COUNT,
  B2A3_W4_SOURCE_DIGEST_SHA256,
  B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID,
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

const candidate =
  candidateJson as unknown as ServiceVocabularyTopicWaveCurationCandidate
const registry =
  registryJson as unknown as ServiceVocabularyTopicWaveExplicitDecisionRegistry
const migration = migrationJson as ServiceVocabularySourceMigrationCandidate
const vocabulary = vocabularyJson as ServiceVocabularyCurationCandidate

const PRIOR_SPLIT_REVIEW_SOURCE_IDS = [
  "skill_birthday-party-planning",
  "skill_body-recomposition",
  "skill_budget-planning",
  "skill_budget-travel",
  "skill_business-coaching",
  "skill_capsule-wardrobe",
  "skill_career-coaching",
  "skill_color-analysis",
  "skill_corporate-event",
  "skill_corporate-events",
  "skill_event-planning",
  "skill_family-travel",
  "skill_fitness-coaching",
  "skill_flight-booking",
  "skill_goal-setting",
  "skill_home-workout",
  "skill_honeymoon-planning",
  "skill_hotel-booking",
  "skill_itinerary",
  "skill_itinerary-planning",
  "skill_life-coaching",
  "skill_macro-tracking",
  "skill_meal-plan",
  "skill_modest-fashion",
  "skill_muscle-gain",
  "skill_nutrition-plan",
  "skill_outfit-planning",
  "skill_personal-development",
  "skill_personal-styling",
  "skill_productivity",
  "skill_public-speaking",
  "skill_strength-training",
  "skill_time-management",
  "skill_travel-planning",
  "skill_vendor-coordination",
  "skill_visa-guidance",
  "skill_wardrobe-audit",
  "skill_wardrobe-consultation",
  "skill_wedding-planning",
  "skill_weight-loss",
] as const

const FROZEN_HASHES = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08.json":
    "189c763b3cb27c780e53373a1958c0cd66965b78e90a569880e0206109ab12b4",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json":
    "5cba3fddac6730422303a14be1bc33371d9970f1d4470d1365bad493f05bcfa3",
  "data/taxonomy/services/curation/b2a3-wave1-creative-explicit-decision-registry-2026-08-08.json":
    "648041bd91a88c908dc20eb67c6ab35d16d209a6dd4e5fc4344c9d62338e8c0b",
  "data/taxonomy/services/curation/b2a3-wave1-creative-explicit-decision-registry-2026-08-08-2.json":
    "aba7a995657f7e573d3522ae61861babff495b1cf56abed4bfc49ff11f20b6b1",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08.json":
    "215ff6cf05671fb4eafaf2581e123372381b93e0823e0e08ebe7ae3acd9c67e4",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2.json":
    "1b5a542543af978d454115be5f2b4a33945f4b9e709b7a2271b8374c92ea8af2",
  "data/taxonomy/services/curation/b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08.json":
    "ea2aa96bd65d881524be694d17702e35c4771a83ae4c2ca870072f28f36fd6a1",
  "data/taxonomy/services/curation/b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08-2.json":
    "1e15905d6acf3a83e31e86f7f71cf20ecdcea7a50d4acaa9e13fec9252420977",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08.json":
    "4ade2e9227d9a43cf320e2e9f4f67573677e47a752f81dd1fa2ccb6cd5b04585",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2.json":
    "e3f24064cba05a22626941507da6615e85c8bd02bd82dabbe44e9bc6fe6e6153",
  "data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08.json":
    "c7dd5f235b5c65531e2cf819eed800ce55be9f91f87405612b5dfec9581009ee",
  "data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-2.json":
    "bd9ce7caa08c33c72e8d7e66737068d50068b4ee09175a4a732af081154edba7",
  "data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json":
    "9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3",
} as const

const sha256 = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex")
const decision = (id: string) =>
  candidate.sourceDecisions.find((item) => item.sourceSkillId === id)!

describe("VNX1-B2A.3-W4 writing/education/local topic-wave curation", () => {
  it("validates exact immutable candidate/registry authority", () => {
    validateServiceVocabularyTopicWaveCurationCandidate(
      candidate,
      registry,
      vocabulary,
      migration,
      structureJson,
      technicalJson,
      partitionJson
    )
    validateTopicWaveRegistryCandidateBinding(registry, candidate)
    expect(candidate.release.id).toBe(
      B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID
    )
    expect(registry.id).toBe(B2A3_W4_EXPLICIT_DECISION_REGISTRY_ID)
    expect(candidate.scope.sourceSkillCount).toBe(B2A3_W4_SOURCE_COUNT)
    expect(candidate.scope.sourceScopeDigestSha256).toBe(
      B2A3_W4_SOURCE_DIGEST_SHA256
    )
    expect(
      sha256(
        "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09.json"
      )
    ).toBe("1ec81ce3ca2a498df4f9a5d3e28e0e4e431942068e0d439685aa7d5ce13393b7")
    expect(
      sha256(
        "data/taxonomy/services/curation/b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09.json"
      )
    ).toBe("d71d906acf0450112b8a71d35baeff14910c1f3b774a99a87405301561784152")
  })

  it("has one source-specific decision, zero fabrication/overlap/generic fallback", () => {
    expect(candidate.sourceDecisions).toHaveLength(124)
    expect(
      new Set(candidate.sourceDecisions.map((item) => item.sourceSkillId)).size
    ).toBe(124)
    const scope = new Set(candidate.scope.sourceSkillIds)
    expect(
      technicalJson.scope.sourceSkillIds.filter((id) => scope.has(id))
    ).toEqual([])
    expect(
      partitionJson.waves
        .filter((wave) => wave.waveId !== "B2A3-W4")
        .flatMap((wave) => wave.sourceSkillIds)
        .filter((id) => scope.has(id))
    ).toEqual([])
    expect(
      candidate.sourceDecisions.filter(
        (item) => item.reasonCode === "CAPABILITY_CANONICALIZATION_REVIEW"
      )
    ).toEqual([])
    const deferred = candidate.sourceDecisions.filter(
      (item) => item.decisionStatus === "DEFERRED_EDITORIAL"
    )
    expect(new Set(deferred.map((item) => item.reasonCode)).size).toBe(
      deferred.length
    )
    for (const item of deferred)
      expect(item.rationale).toContain(item.sourceLabels.en)
  })

  it("accounts for all 40 prior SPLIT reviews without context-target splitting", () => {
    expect(PRIOR_SPLIT_REVIEW_SOURCE_IDS).toHaveLength(40)
    for (const id of PRIOR_SPLIT_REVIEW_SOURCE_IDS)
      expect(decision(id).proposedAction).not.toBe("SPLIT")
    expect(
      candidate.sourceDecisions.filter(
        (item) => item.proposedAction === "SPLIT"
      )
    ).toEqual([])
  })

  it("enforces writing, language, education, coaching and safety boundaries", () => {
    expect(decision("skill_copywriting").targetIds).toEqual([
      "skill.copywriting",
    ])
    expect(decision("skill_scriptwriting").targetIds).toEqual([
      "skill.scriptwriting",
    ])
    expect(decision("skill_arabic-language").decisionStatus).toBe(
      "DEFERRED_EDITORIAL"
    )
    expect(
      decision("skill_arabic-to-english").relationshipRequirements.map(
        (item) => item.contextRole
      )
    ).toEqual(["source-language", "target-language"])
    expect(decision("skill_java-tutoring").targetIds).toEqual([
      "skill.tutoring",
    ])
    expect(
      decision("skill_java-tutoring").relationshipRequirements[0].memberIds
    ).toContain("programming-language.java")
    for (const id of [
      "skill_ielts",
      "skill_sat",
      "skill_toefl",
      "skill_calculus",
    ])
      expect(decision(id).decisionStatus).toBe("DEFERRED_EDITORIAL")
    for (const id of [
      "skill_fitness-coaching",
      "skill_nutrition-plan",
      "skill_medical-translation",
      "skill_visa-guidance",
    ])
      expect(decision(id).decisionStatus).toBe("DEFERRED_EDITORIAL")
    expect(decision("skill_life-coaching").targetIds).toEqual([
      "skill.life-coaching",
    ])
  })

  it("isolates the LinkedIn Arabic collision as distinct identities", () => {
    const optimization = decision("skill_linkedin-optimization")
    const profile = decision("skill_linkedin-profile")
    expect(optimization.sourceLabels.ar).toBe(profile.sourceLabels.ar)
    expect(optimization.targetIds).toEqual([
      "skill.linkedin-profile-optimization",
    ])
    expect(profile.targetIds).toEqual(["deliverable.linkedin-profile"])
    expect(optimization.targetRegistry).not.toBe(profile.targetRegistry)
    for (const item of [optimization, profile])
      expect(item.relationshipRequirements[0].memberIds).toContain(
        "platform.linkedin"
      )
  })

  it("preserves all frozen bytes and keeps W4 runtime-unreachable", () => {
    for (const [path, hash] of Object.entries(FROZEN_HASHES))
      expect(sha256(path)).toBe(hash)
    expect(Object.keys(bundleJson.components)).toHaveLength(4)
    expect(bundleManifestJson.bundles).toHaveLength(2)
    expect(JSON.stringify(bundleJson)).not.toContain(
      B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID
    )
    expect(JSON.stringify(bundleManifestJson)).not.toContain(
      B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID
    )
  })

  it("uses the immutable writer and contains no skipped tests", () => {
    const source = readFileSync(
      "scripts/taxonomy/prepare-vnx1-b2a3-w4-writing-education-local-curation.mjs",
      "utf8"
    )
    expect(source).toMatch(/writeImmutableJson/)
    expect(source).not.toMatch(/writeFileSync/)
    const testSource = readFileSync(
      "tests/unit/taxonomy/service-release-vnx1-b2a-3-w4.test.ts",
      "utf8"
    )
    expect(testSource).not.toMatch(/\.(skip|only)\s*\(/)
  })
})
