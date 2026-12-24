import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import technicalJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import w1Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json"
import w2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2.json"
import w3Candidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2.json"
import w3Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3.json"
import w3RegistryJson from "@/data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-3.json"
import w4Candidate1Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09.json"
import w4Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09-2.json"
import w4RegistryJson from "@/data/taxonomy/services/curation/b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09-2.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import partitionJson from "@/docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json"
import bundleJson from "@/data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import {
  validateServiceVocabularyTopicWaveCurationCandidate,
  validateTopicWaveRegistryCandidateBinding,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-validation"
import type {
  ServiceVocabularyTopicWaveCurationCandidate,
  ServiceVocabularyTopicWaveExplicitDecisionRegistry,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"
import type {
  ServiceVocabularyCurationCandidate,
  ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"

const w1 = w1Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const w2 = w2Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const w3Candidate2 =
  w3Candidate2Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const w3 = w3Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const w3Registry =
  w3RegistryJson as unknown as ServiceVocabularyTopicWaveExplicitDecisionRegistry
const w4Candidate1 =
  w4Candidate1Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const w4 = w4Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const w4Registry =
  w4RegistryJson as unknown as ServiceVocabularyTopicWaveExplicitDecisionRegistry
const vocabulary = vocabularyJson as ServiceVocabularyCurationCandidate
const migration = migrationJson as ServiceVocabularySourceMigrationCandidate

const sha256 = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex")

const FROZEN_HASHES = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json":
    "d7eeda5840412950cb0996487bb73e199dd4161ff9c514a3de3ab42c0878c311",
  "data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json":
    "c456008d4fe9691a64d4adabe4496b07bac0edc7175b4a79ef683dc7bd9f1b6f",
  "data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json":
    "9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json":
    "5cba3fddac6730422303a14be1bc33371d9970f1d4470d1365bad493f05bcfa3",
  "data/taxonomy/services/curation/b2a3-wave1-creative-explicit-decision-registry-2026-08-08-2.json":
    "aba7a995657f7e573d3522ae61861babff495b1cf56abed4bfc49ff11f20b6b1",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2.json":
    "1b5a542543af978d454115be5f2b4a33945f4b9e709b7a2271b8374c92ea8af2",
  "data/taxonomy/services/curation/b2a3-wave2-business-marketing-explicit-decision-registry-2026-08-08-2.json":
    "1e15905d6acf3a83e31e86f7f71cf20ecdcea7a50d4acaa9e13fec9252420977",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2.json":
    "e3f24064cba05a22626941507da6615e85c8bd02bd82dabbe44e9bc6fe6e6153",
  "data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-2.json":
    "bd9ce7caa08c33c72e8d7e66737068d50068b4ee09175a4a732af081154edba7",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09.json":
    "1ec81ce3ca2a498df4f9a5d3e28e0e4e431942068e0d439685aa7d5ce13393b7",
  "data/taxonomy/services/curation/b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09.json":
    "d71d906acf0450112b8a71d35baeff14910c1f3b774a99a87405301561784152",
} as const

const SUCCESSOR_HASHES = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3.json":
    "73a8f748fed6c62592c953dcec1b9a0ae204f8bd3587445449d3984db19e3a83",
  "data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-3.json":
    "a8c4adb31929080c4b430c9eaf0b39cdb12c32334a3ceedb771c967e7821ef32",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09-2.json":
    "67bb196a53e642ae4d3f1770bd0680919bb2c303748c73f14113ef063253d6d0",
  "data/taxonomy/services/curation/b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09-2.json":
    "d316ca95ef9a5657e0b5bd339e15fc95ec7ca5798623b0c88ee2164a526d8e51",
} as const

const MERGE_SOURCE_IDS = [
  "skill_automation-testing",
  "skill_data-pipeline",
  "skill_data-pipelines",
  "skill_performance-optimization",
  "skill_speed-optimization",
  "skill_test-automation",
] as const

type TargetState = { registry: string; deprecated: boolean }

function composeTargets() {
  const targets = new Map<string, TargetState>()
  for (const [registry, records] of Object.entries(vocabulary.registries)) {
    for (const record of records) {
      targets.set(record.id, { registry, deprecated: false })
    }
  }
  const duplicateAdds: string[] = []
  const incompatibleAmends: string[] = []
  const conflictingDeprecates: string[] = []
  for (const wave of [technicalJson, w1, w2, w3, w4]) {
    for (const operation of wave.targetOperations) {
      const existing = targets.get(operation.targetId)
      if (operation.operation === "ADD") {
        if (existing) duplicateAdds.push(operation.targetId)
        else
          targets.set(operation.targetId, {
            registry: operation.registry,
            deprecated: false,
          })
      } else if (!existing || existing.registry !== operation.registry) {
        incompatibleAmends.push(operation.targetId)
      } else if (operation.operation === "DEPRECATE") {
        if (existing.deprecated) conflictingDeprecates.push(operation.targetId)
        existing.deprecated = true
      }
    }
  }
  return { targets, duplicateAdds, incompatibleAmends, conflictingDeprecates }
}

function inheritedRelationships() {
  const relationships = new Map<
    string,
    { relationshipType: string; memberIds: readonly string[]; active: boolean }
  >()
  const add = (relationship: {
    conceptKey: string
    relationshipType: string
    memberIds: readonly string[]
  }) => {
    const id = `inherited:${relationship.conceptKey}`
    if (!relationships.has(id))
      relationships.set(id, {
        relationshipType: relationship.relationshipType,
        memberIds: relationship.memberIds,
        active: true,
      })
  }
  for (const relationship of vocabulary.crossRegistryRelationships ?? [])
    add(relationship)
  for (const records of Object.values(vocabulary.registries))
    for (const record of records)
      for (const relationship of record.crossRegistryRelationships ?? [])
        add(relationship)
  return relationships
}

describe("VNX1-B2A.3 to B2B boundary corrections", () => {
  it("pins every historical authority and each exact successor binding", () => {
    for (const [path, expected] of Object.entries({
      ...FROZEN_HASHES,
      ...SUCCESSOR_HASHES,
    })) {
      expect(sha256(path)).toBe(expected)
    }
    validateServiceVocabularyTopicWaveCurationCandidate(
      w3,
      w3Registry,
      vocabulary,
      migration,
      structureJson,
      technicalJson,
      partitionJson
    )
    validateServiceVocabularyTopicWaveCurationCandidate(
      w4,
      w4Registry,
      vocabulary,
      migration,
      structureJson,
      technicalJson,
      partitionJson,
      [w1, w2, w3]
    )
    validateTopicWaveRegistryCandidateBinding(w3Registry, w3)
    validateTopicWaveRegistryCandidateBinding(w4Registry, w4)
  })

  it("inventories all six historical W3 MERGEs and enforces corrected semantics", () => {
    expect(
      w3Candidate2.sourceDecisions
        .filter((item) => item.proposedAction === "MERGE")
        .map((item) => item.sourceSkillId)
        .sort()
    ).toEqual([...MERGE_SOURCE_IDS].sort())
    const currentMerges = w3.sourceDecisions.filter(
      (item) => item.proposedAction === "MERGE"
    )
    expect(currentMerges.map((item) => item.sourceSkillId).sort()).toEqual([
      "skill_automation-testing",
      "skill_data-pipeline",
      "skill_data-pipelines",
      "skill_test-automation",
    ])
    for (const item of currentMerges) {
      expect(item.rationale).toMatch(/singular|plural|word order/i)
      expect(item.rationale).toMatch(/interchangeable/i)
      expect(item.rationale).toMatch(/loses no useful provider or client distinction/i)
    }
    for (const sourceId of [
      "skill_performance-optimization",
      "skill_speed-optimization",
    ]) {
      const decision = w3.sourceDecisions.find(
        (item) => item.sourceSkillId === sourceId
      )!
      expect(decision.proposedAction).toBe("MAP")
      expect(decision.rationale).toMatch(/not (asserted as )?a literal alias/i)
    }
    const performance = w3.targetOperations.find(
      (operation) => operation.targetId === "skill.performance-optimization"
    )
    expect(performance?.operation).toBe("ADD")
    if (performance?.operation === "ADD")
      expect(performance.aliases.en).not.toContain("Speed Optimization")
    expect(w3.summary.actionCounts).toMatchObject({ MAP: 101, MERGE: 4 })
  })

  it("keeps W1 as sole subtitling target owner while preserving W4 provenance", () => {
    const w4Source = w4.sourceDecisions.find(
      (item) => item.sourceSkillId === "skill_subtitling"
    )!
    expect(w4Source.proposedAction).toBe("MAP")
    expect(w4Source.targetIds).toEqual(["skill.subtitling"])
    expect(
      w4.targetOperations.filter(
        (operation) =>
          operation.operation === "ADD" &&
          operation.targetId === "skill.subtitling"
      )
    ).toEqual([])
    expect(
      w4.relationshipOperations.filter((operation) =>
        operation.memberIds.includes("skill.subtitling")
      )
    ).toEqual([])
    const subtitlingAdds = [technicalJson, w1, w2, w3, w4].flatMap((wave) =>
      wave.targetOperations.filter(
        (operation) =>
          operation.operation === "ADD" &&
          operation.targetId === "skill.subtitling"
      )
    )
    expect(subtitlingAdds).toHaveLength(1)
    expect(subtitlingAdds[0].sourceDecisionIds).toEqual([
      "skill_arabic-subtitles",
      "skill_english-subtitles",
      "skill_subtitles",
    ])
    const contributorIds = [
      ...w1.sourceDecisions,
      ...w4.sourceDecisions,
    ].filter((item) => item.targetIds.includes("skill.subtitling"))
    expect(contributorIds.map((item) => item.sourceSkillId).sort()).toEqual([
      "skill_arabic-subtitles",
      "skill_english-subtitles",
      "skill_subtitles",
      "skill_subtitling",
    ])
    expect(
      [...new Set(contributorIds.flatMap((item) => item.categoryApplicability))].sort()
    ).toEqual([
      "video-animation",
      "video-animation.editing-post",
      "video-animation.subtitles-captions",
      "writing-translation",
      "writing-translation.language-localization",
      "writing-translation.translation",
    ])
  })

  it("composes all targets and relationships without conflicts", () => {
    const composed = composeTargets()
    expect(composed.duplicateAdds).toEqual([])
    expect(composed.incompatibleAmends).toEqual([])
    expect(composed.conflictingDeprecates).toEqual([])
    expect(composed.targets.get("skill.subtitling")).toEqual({
      registry: "skills",
      deprecated: false,
    })

    const relationships = inheritedRelationships()
    const contradictory: string[] = []
    for (const wave of [technicalJson, w1, w2, w3, w4]) {
      for (const operation of wave.relationshipOperations) {
        const prior = relationships.get(operation.relationshipId)
        if (
          prior &&
          (prior.relationshipType !== operation.relationshipType ||
            [...prior.memberIds].sort().join("|") !==
              [...operation.memberIds].sort().join("|"))
        ) {
          contradictory.push(operation.relationshipId)
        }
        relationships.set(operation.relationshipId, {
          relationshipType: operation.relationshipType,
          memberIds: operation.memberIds,
          active: true,
        })
      }
      const retirements =
        "relationshipRetirements" in wave
          ? (wave.relationshipRetirements ?? [])
          : []
      for (const retirement of retirements) {
        const existing = relationships.get(retirement.relationshipId)
        if (!existing) contradictory.push(retirement.relationshipId)
        else relationships.set(retirement.relationshipId, { ...existing, active: false })
      }
    }
    expect(contradictory).toEqual([])
    for (const relationship of relationships.values()) {
      if (!relationship.active) continue
      expect(relationship.relationshipType).not.toBe("ALIAS_CANONICALIZATION")
      for (const memberId of relationship.memberIds) {
        expect(composed.targets.get(memberId)?.deprecated).toBe(false)
      }
    }
    expect(
      w4.relationshipOperations.some((operation) =>
        operation.memberIds.includes("skill.subtitling")
      )
    ).toBe(false)
  })

  it("preserves exact 700-source coverage, deferrals, pointers, and runtime isolation", () => {
    const partitions = [technicalJson, w1, w2, w3, w4]
    expect(partitions.map((wave) => wave.scope.sourceSkillIds.length)).toEqual([
      222, 126, 98, 130, 124,
    ])
    const allIds = partitions.flatMap((wave) => wave.scope.sourceSkillIds)
    const migrationIds = migration.mappings.map((item) => item.sourceSkillId)
    expect(allIds).toHaveLength(700)
    expect(new Set(allIds).size).toBe(700)
    expect([...new Set(allIds)].sort()).toEqual([...migrationIds].sort())
    expect(partitions.map((wave) => wave.summary.deferredEditorialCount)).toEqual([
      4, 4, 0, 25, 32,
    ])
    expect(
      partitions.reduce(
        (total, wave) => total + wave.summary.deferredEditorialCount,
        0
      )
    ).toBe(65)
    expect(Object.keys(bundleJson.components)).toHaveLength(4)
    const pointers = JSON.stringify([taxonomyManifestJson, bundleManifestJson, bundleJson])
    expect(pointers).not.toContain(w3.release.id)
    expect(pointers).not.toContain(w4.release.id)

    const runtimeRoots = ["proxy.ts", "app", "components", "features", "lib"]
    const files: string[] = []
    const walk = (path: string) => {
      const entries = readdirSync(path, { withFileTypes: true })
      for (const entry of entries) {
        const child = join(path, entry.name)
        if (entry.isDirectory()) walk(child)
        else if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) files.push(child)
      }
    }
    for (const root of runtimeRoots) {
      if (root.endsWith(".ts")) files.push(root)
      else walk(root)
    }
    const runtimeText = files.map((path) => readFileSync(path, "utf8")).join("\n")
    expect(runtimeText).not.toContain(`curation/${w3.release.id}.json`)
    expect(runtimeText).not.toContain(`curation/${w4.release.id}.json`)
  })

  it("seals the technical registry generator through the shared immutable writer", () => {
    const source = readFileSync(
      "scripts/taxonomy/build-b2a2_2-explicit-decision-registry.mjs",
      "utf8"
    )
    expect(source).toMatch(/writeImmutableJson\(outPath, registry/)
    expect(source).not.toMatch(/writeFileSync/)
    expect(
      sha256(
        "data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json"
      )
    ).toBe("c456008d4fe9691a64d4adabe4496b07bac0edc7175b4a79ef683dc7bd9f1b6f")
    const testSource = readFileSync(
      "tests/unit/taxonomy/service-release-r1_2.test.ts",
      "utf8"
    )
    expect(testSource).toContain("changed bytes are rejected")
  })

  it("contains no disabled boundary tests", () => {
    const source = readFileSync(
      "tests/unit/taxonomy/service-release-vnx1-b2a-3-boundary-corrections.test.ts",
      "utf8"
    )
    expect(source).not.toMatch(/\.(skip|only)\s*\(/)
  })
})
