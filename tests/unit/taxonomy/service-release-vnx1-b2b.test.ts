import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import manifestJson from "@/data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09.json"
import manifest2Json from "@/data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json"
import migration2Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json"
import technicalJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import w1Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json"
import w2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave2-business-marketing-candidate-2026-08-08-2.json"
import w3Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3.json"
import w4Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09-2.json"
import baseMigrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09.json"
import vocabulary2Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"
import baseVocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import bundleJson from "@/data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import {
  collectComposedRelationships,
  composeB2bServiceVocabulary,
} from "@/lib/taxonomy/data/service-vocabulary-b2b-composition"
import {
  validateB2bCandidate2Authority,
  validateB2bServiceVocabularyComposition,
} from "@/lib/taxonomy/data/service-vocabulary-b2b-composition-validation"
import {
  B2B2_AUTHORITY_MANIFEST_ID,
  B2B2_MIGRATION_CANDIDATE_ID,
  B2B2_VOCABULARY_CANDIDATE_ID,
  B2B_AUTHORITY_MANIFEST_ID,
  B2B_DEFERRAL_PARTITION,
  B2B_MIGRATION_CANDIDATE_ID,
  B2B_PINNED_AUTHORITIES,
  B2B_VOCABULARY_CANDIDATE_ID,
  B2B_W3_MAP_PERFORMANCE_SOURCE_IDS,
  B2B_W3_MERGE_SOURCE_IDS,
  type ServiceVocabularyB2bCandidate2Manifest,
  type ServiceVocabularyB2bCompositionManifest,
  type ServiceVocabularyB2bMigrationCandidate,
  type ServiceVocabularyB2bVocabularyCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-b2b-composition-types"
import type { ServiceVocabularyDomainCurationWaveCandidate } from "@/lib/taxonomy/data/service-vocabulary-domain-curation-types"
import type {
  ServiceVocabularyCurationCandidate,
  ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import type { ServiceVocabularyTopicWaveCurationCandidate } from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"

const sha256 = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex")

const B2B_ARTIFACT_HASHES = {
  "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09.json":
    "64abe8ef5024e0d0ae56f7f2a81a00abe5b5e4541cb18b6e78b9a84d301386c1",
  "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09.json":
    "68241de14fdb2e41e32323a01095ca9e3b910e4533ded85055e0a9fd69ad07d6",
  "data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09.json":
    "7a30b26c90eb4a0dacddd881a5a2ac450b066017f47d94527d9e2578687a2ad2",
} as const

const B2B2_ARTIFACT_HASHES = {
  "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json":
    "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json":
    "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
  "data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json":
    "95db897be55802f892316233c4951e9e951126b0aa72f72debce24b980dfc0aa",
} as const

const inputs = {
  baseVocabulary: baseVocabularyJson as ServiceVocabularyCurationCandidate,
  baseMigration: baseMigrationJson as ServiceVocabularySourceMigrationCandidate,
  technical: technicalJson as unknown as ServiceVocabularyDomainCurationWaveCandidate,
  w1: w1Json as unknown as ServiceVocabularyTopicWaveCurationCandidate,
  w2: w2Json as unknown as ServiceVocabularyTopicWaveCurationCandidate,
  w3: w3Json as unknown as ServiceVocabularyTopicWaveCurationCandidate,
  w4: w4Json as unknown as ServiceVocabularyTopicWaveCurationCandidate,
}

const candidate1Vocabulary = vocabularyJson as ServiceVocabularyCurationCandidate
const candidate1Migration = migrationJson as ServiceVocabularySourceMigrationCandidate
const candidate1Manifest = manifestJson as unknown as ServiceVocabularyB2bCompositionManifest
const vocabulary = vocabulary2Json as unknown as ServiceVocabularyB2bVocabularyCandidate
const migration = migration2Json as unknown as ServiceVocabularyB2bMigrationCandidate
const manifest = manifest2Json as unknown as ServiceVocabularyB2bCandidate2Manifest

describe("VNX1-B2B final semantic vocabulary composition", () => {
  it("preserves candidate.1 historical bytes and pins candidate.2 successor bytes", () => {
    for (const authority of Object.values(B2B_PINNED_AUTHORITIES)) {
      const path =
        authority.role === "structure"
          ? `data/taxonomy/services/releases/${authority.id}.json`
          : `data/taxonomy/services/curation/${authority.id}.json`
      expect(sha256(path)).toBe(authority.sha256)
    }
    for (const [path, expected] of Object.entries(B2B_ARTIFACT_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
    for (const [path, expected] of Object.entries(B2B2_ARTIFACT_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
    expect(candidate1Vocabulary.release.id).toBe(B2B_VOCABULARY_CANDIDATE_ID)
    expect(candidate1Migration.release.id).toBe(B2B_MIGRATION_CANDIDATE_ID)
    expect(candidate1Manifest.release.id).toBe(B2B_AUTHORITY_MANIFEST_ID)
    expect(candidate1Vocabulary.summary.crossRegistryRelationshipCount).toBe(7)
    expect(candidate1Manifest.summary.finalActiveRelationshipCount).toBe(92)
    expect(vocabulary.release.id).toBe(B2B2_VOCABULARY_CANDIDATE_ID)
    expect(migration.release.id).toBe(B2B2_MIGRATION_CANDIDATE_ID)
    expect(manifest.release.id).toBe(B2B2_AUTHORITY_MANIFEST_ID)
    expect(manifest.outputs.vocabularyCandidate.sha256).toBe(
      B2B2_ARTIFACT_HASHES[
        "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"
      ]
    )
    expect(manifest.outputs.migrationCandidate.sha256).toBe(
      B2B2_ARTIFACT_HASHES[
        "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json"
      ]
    )
  })

  it("covers 700 sources with 635 resolved and 65 fail-closed deferrals", () => {
    expect(migration.mappings).toHaveLength(700)
    expect(migration.summary.reviewRequiredCount).toBe(B2B_DEFERRAL_PARTITION.total)
    expect(migration.summary.reviewRequiredCount).toBe(65)
    expect(700 - migration.summary.reviewRequiredCount).toBe(635)
    const deferred = migration.mappings.filter(
      (row) => row.proposedAction === "REVIEW_REQUIRED"
    )
    expect(deferred).toHaveLength(65)
    for (const row of deferred) {
      expect(row.targetIds).toEqual([])
      expect(row.editorialReviewRequired).toBe(true)
    }
    expect(manifest.summary.deferredSourceCount).toBe(65)
    expect(manifest.summary.resolvedSourceCount).toBe(635)
  })

  it("records exact final registry counts and overlay deltas", () => {
    expect(vocabulary.summary.targetIdCount).toBe(733)
    expect(manifest.summary.finalActiveTargetTotal).toBe(732)
    expect(vocabulary.summary.registryCounts).toEqual({
      skills: 278,
      toolsSoftware: 126,
      platforms: 53,
      frameworksSdks: 55,
      programmingLanguages: 23,
      naturalLanguages: 15,
      specializations: 35,
      industries: 16,
      deliverables: 109,
      deliveryModes: 6,
      engagementModels: 8,
      providerEvidenceTypes: 9,
    })
    expect(manifest.summary.technicalDelta).toEqual({ add: 149, amend: 0, deprecate: 0 })
    expect(manifest.summary.w1Delta).toEqual({ add: 82, amend: 8, deprecate: 1 })
    expect(manifest.summary.w2Delta).toEqual({ add: 84, amend: 0, deprecate: 0 })
    expect(manifest.summary.w3Delta).toEqual({ add: 73, amend: 0, deprecate: 0 })
    expect(manifest.summary.w4Delta).toEqual({ add: 72, amend: 0, deprecate: 0 })
  })

  it("keeps W1 as sole subtitling ADD owner with four-source provenance", () => {
    expect(manifest.summary.subtitlingAddCount).toBe(1)
    expect(manifest.summary.subtitlingOwner).toBe(
      "service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2"
    )
    const subtitlingAdds = [inputs.technical, inputs.w1, inputs.w2, inputs.w3, inputs.w4]
      .flatMap((wave) =>
        wave.targetOperations.filter(
          (operation) =>
            operation.operation === "ADD" && operation.targetId === "skill.subtitling"
        )
      )
    expect(subtitlingAdds).toHaveLength(1)
    const contributors = migration.mappings
      .filter((row) => row.targetIds.includes("skill.subtitling"))
      .map((row) => row.sourceSkillId)
      .sort()
    expect(contributors).toEqual([
      "skill_arabic-subtitles",
      "skill_english-subtitles",
      "skill_subtitles",
      "skill_subtitling",
    ])
    expect(vocabulary.registries.skills.find((row) => row.id === "skill.subtitling"))
      .toBeTruthy()
  })

  it("preserves W3 candidate.3 merge semantics and MAP performance dispositions", () => {
    const w3Merges = inputs.w3.sourceDecisions
      .filter((row) => row.proposedAction === "MERGE")
      .map((row) => row.sourceSkillId)
      .sort()
    expect(w3Merges).toEqual([...B2B_W3_MERGE_SOURCE_IDS].sort())
    for (const sourceId of B2B_W3_MAP_PERFORMANCE_SOURCE_IDS) {
      const row = migration.mappings.find((item) => item.sourceSkillId === sourceId)
      expect(row?.proposedAction).toBe("MAP")
      expect(row?.targetIds).toEqual(["skill.performance-optimization"])
    }
  })

  it("composes relationships without conflicts and binds category applicability", () => {
    const relationships = collectComposedRelationships(inputs)
    expect(relationships.filter((item) => item.active)).toHaveLength(92)
    expect(vocabulary.semanticRelationships).toHaveLength(92)
    const normalized = (items: readonly {
      relationshipId: string
      relationshipType: string
      memberIds: readonly string[]
      contextRole?: string
      contextValue?: string
      active: boolean
      sourceAuthorityIds: readonly string[]
      sourceDecisionIds: readonly string[]
    }[]) =>
      items
        .filter((item) => item.active)
        .map((item) =>
          JSON.stringify({
            relationshipId: item.relationshipId,
            relationshipType: item.relationshipType,
            memberIds: [...item.memberIds].sort(),
            ...(item.contextRole ? { contextRole: item.contextRole } : {}),
            ...(item.contextValue ? { contextValue: item.contextValue } : {}),
            active: item.active,
            sourceAuthorityIds: [...item.sourceAuthorityIds].sort(),
            sourceDecisionIds: [...item.sourceDecisionIds].sort(),
          })
        )
        .sort()
    expect(normalized(vocabulary.semanticRelationships)).toEqual(normalized(relationships))
    expect(vocabulary.semanticRelationshipRetirements).toHaveLength(1)
    expect(vocabulary.semanticRelationships.some((item) =>
      item.relationshipId === "inherited:color-grading"
    )).toBe(false)
    expect(manifest.summary.relationshipConflictCount).toBe(0)
    const subtitling = vocabulary.registries.skills.find(
      (record) => record.id === "skill.subtitling"
    )!
    expect([...subtitling.applicableCategoryKeys].sort()).toEqual(
      [
        "video-animation",
        "video-animation.editing-post",
        "video-animation.subtitles-captions",
        "writing-translation",
        "writing-translation.language-localization",
        "writing-translation.translation",
      ].sort()
    )
    const testAutomation = vocabulary.registries.skills.find(
      (record) => record.id === "skill.test-automation"
    )!
    expect(testAutomation.applicableCategoryKeys.length).toBeGreaterThan(0)
    const dataPipeline = vocabulary.registries.skills.find(
      (record) => record.id === "skill.data-pipeline-engineering"
    )!
    expect(dataPipeline.applicableCategoryKeys.length).toBeGreaterThan(0)
  })

  it("serializes complete authority traces for every accepted source decision", () => {
    expect(migration.mappings).toHaveLength(700)
    const topicAuthorityIds = new Set<string>([
      B2B_PINNED_AUTHORITIES.w1Candidate.id,
      B2B_PINNED_AUTHORITIES.w2Candidate.id,
      B2B_PINNED_AUTHORITIES.w3Candidate.id,
      B2B_PINNED_AUTHORITIES.w4Candidate.id,
    ])
    for (const row of migration.mappings) {
      expect(row.sourceAuthority.sha256).toBe(
        Object.values(B2B_PINNED_AUTHORITIES).find(
          (authority) => authority.id === row.sourceAuthority.id
        )?.sha256
      )
      expect(row.reasonCode).toBe(row.sourceDecisionTrace.decision.reasonCode)
      expect(row.decisionStatus).toBe(row.sourceDecisionTrace.decision.decisionStatus)
      expect(row.proposedAction).toBe(row.sourceDecisionTrace.decision.proposedAction)
      expect(row.targetIds).toEqual(row.sourceDecisionTrace.decision.targetIds)
      expect(row.categoryApplicability).toEqual(
        row.sourceDecisionTrace.decision.categoryApplicability
      )
      if (topicAuthorityIds.has(row.sourceAuthority.id)) {
        expect(row.sourceDecisionTrace.kind).toBe("topic-wave")
        if (row.sourceDecisionTrace.kind === "topic-wave") {
          expect(row.targetLayers).toEqual(row.sourceDecisionTrace.decision.targetLayers)
          expect(row.relationshipRequirements).toEqual(
            row.sourceDecisionTrace.decision.relationshipRequirements
          )
        }
      } else {
        expect(row.sourceDecisionTrace.kind).toBe("technical")
        expect(row.targetLayers).toBeUndefined()
        expect(row.relationshipRequirements).toBeUndefined()
      }
    }
    const deferred = migration.mappings.filter((row) => row.decisionStatus === "DEFERRED_EDITORIAL")
    expect(deferred).toHaveLength(65)
    expect(deferred.every((row) => row.targetIds.length === 0 && row.reasonCode.length > 0)).toBe(true)
  })

  it("retains contextual semantic proofs from all topic waves", () => {
    const relationshipIds = new Set(vocabulary.semanticRelationships.map((item) => item.relationshipId))
    expect([...relationshipIds].some((id) => id.includes("subtitling"))).toBe(true)
    expect([...relationshipIds].some((id) => /meta-pixel|local-seo/.test(id))).toBe(true)
    expect(vocabulary.semanticRelationships.some((item) =>
      item.sourceAuthorityIds.includes(B2B_PINNED_AUTHORITIES.w3Candidate.id)
    )).toBe(true)
    expect([...relationshipIds].some((id) => /translation|linkedin|programming-tutoring/.test(id))).toBe(true)
  })

  it("validates composition fail-closed and keeps runtime pointers inert", () => {
    validateB2bCandidate2Authority(
      inputs,
      structureJson as ServiceTaxonomyData,
      vocabulary,
      migration,
      manifest,
      {
        vocabulary:
          B2B2_ARTIFACT_HASHES[
            "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"
          ],
        migration:
          B2B2_ARTIFACT_HASHES[
            "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json"
          ],
      }
    )
    expect(vocabulary.release.runtimeActive).toBe(false)
    expect(vocabulary.release.ownerApproved).toBe(false)
    expect(migration.release.runtimeActive).toBe(false)
    expect(migration.summary.publishReadyCount).toBe(0)
    expect(Object.keys(bundleJson.components)).toHaveLength(4)
    const pointers = JSON.stringify([
      taxonomyManifestJson,
      bundleManifestJson,
      bundleJson,
    ])
    expect(pointers).not.toContain(B2B2_VOCABULARY_CANDIDATE_ID)
    expect(pointers).not.toContain(B2B2_MIGRATION_CANDIDATE_ID)
  })

  it("seals the generator through the shared immutable writer", () => {
    const source = readFileSync(
      "scripts/taxonomy/compose-vnx1-b2b-service-vocabulary-runner.ts",
      "utf8"
    )
    expect(source).toMatch(/writeImmutableJson\(/)
    expect(source).not.toMatch(/writeFileSync\(/)
    const composed = composeB2bServiceVocabulary(inputs)
    expect(composed.vocabulary.release.id).toBe(B2B2_VOCABULARY_CANDIDATE_ID)
    expect(composed.migration.vocabularyCandidateId).toBe(B2B2_VOCABULARY_CANDIDATE_ID)
  })

  it("keeps accepted historical artifact SHAs unchanged", () => {
    expect(
      sha256(
        "data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
      )
    ).toBe(B2B_PINNED_AUTHORITIES.baseVocabulary.sha256)
    expect(
      sha256(
        "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3.json"
      )
    ).toBe(B2B_PINNED_AUTHORITIES.w3Candidate.sha256)
  })

  it("contains no disabled B2B tests", () => {
    const source = readFileSync(
      "tests/unit/taxonomy/service-release-vnx1-b2b.test.ts",
      "utf8"
    )
    expect(source).not.toMatch(/\.(skip|only)\s*\(/)
  })

  it("does not import B2B artifacts into runtime code", () => {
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
    expect(runtimeText).not.toContain(`curation/${B2B_VOCABULARY_CANDIDATE_ID}.json`)
    expect(runtimeText).not.toContain(`curation/${B2B_MIGRATION_CANDIDATE_ID}.json`)
  })
})
