import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import {
  collectImportClosure,
  formatClosureViolations,
  normalizePathForComparison,
  pathsMatching,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"

import candidateJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08.json"
import registryJson from "@/data/taxonomy/services/curation/b2a3-wave1-creative-explicit-decision-registry-2026-08-08.json"
import candidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json"
import registry2Json from "@/data/taxonomy/services/curation/b2a3-wave1-creative-explicit-decision-registry-2026-08-08-2.json"
import technicalCandidateJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import technicalSealJson from "@/data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import partitionMatrixJson from "@/docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import {
  B2A3_W1_CREATIVE_CANDIDATE_2_ID,
  B2A3_W1_CREATIVE_CANDIDATE_ID,
  B2A3_W1_EXPLICIT_DECISION_REGISTRY_2_ID,
  B2A3_W1_EXPLICIT_DECISION_REGISTRY_ID,
  B2A3_W1_SOURCE_COUNT,
  B2A3_W1_SOURCE_DIGEST_SHA256,
  type B2A3W1ExplicitDecisionRegistry,
  type ServiceVocabularyTopicWaveCurationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"
import {
  ServiceVocabularyTopicWaveValidationError,
  validateB2A3W1RegistryCandidateBinding,
  validateServiceVocabularyTopicWaveCurationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-validation"
import type {
  ServiceVocabularyCurationCandidate,
  ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import { currentServiceTaxonomyReviewReleaseId } from "@/lib/taxonomy/data/service-taxonomy-release-registry"

const candidate =
  candidateJson as unknown as ServiceVocabularyTopicWaveCurationCandidate
const registry = registryJson as unknown as B2A3W1ExplicitDecisionRegistry
const candidate2 =
  candidate2Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const registry2 = registry2Json as unknown as B2A3W1ExplicitDecisionRegistry
const vocabulary = vocabularyJson as ServiceVocabularyCurationCandidate
const migration = migrationJson as ServiceVocabularySourceMigrationCandidate

const PLANNING_HASHES = {
  "docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-plan.md":
    "fb796888815fbde5464d2d5c607d1f5d3f701e9a9f537e5d03753929a530f031",
  "docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json":
    "0612eae439e67ca5a8da9d54623f7294a0637a92f71ded5b3427c85aaba2fea3",
} as const

const FROZEN_AUTHORITY_HASHES = {
  "data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json":
    "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14",
  "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json":
    "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  "data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json":
    "ba7a3ba9e784de386b79157851b4585a5c91e29a2d21935289634efd62ad8b61",
  "data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json":
    "5bbd35a90ce22699d8a49e5638383e5175fdb55598d80b300e5069364e0be25a",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json":
    "d7eeda5840412950cb0996487bb73e199dd4161ff9c514a3de3ab42c0878c311",
  "data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json":
    "c456008d4fe9691a64d4adabe4496b07bac0edc7175b4a79ef683dc7bd9f1b6f",
  "data/taxonomy/services/curation/b2a2-wave1-candidate1-add-disposition-map-2026-08-07.json":
    "7b89d2685afad7dd1d2bdaf7cc04e56e09adbe0edd7857753755ecdae5cb1283",
  "data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json":
    "9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3",
} as const

const W1_ARTIFACT_HASHES = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08.json":
    "189c763b3cb27c780e53373a1958c0cd66965b78e90a569880e0206109ab12b4",
  "data/taxonomy/services/curation/b2a3-wave1-creative-explicit-decision-registry-2026-08-08.json":
    "648041bd91a88c908dc20eb67c6ab35d16d209a6dd4e5fc4344c9d62338e8c0b",
} as const

const W1_CANDIDATE_2_ARTIFACT_HASHES = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json":
    "5cba3fddac6730422303a14be1bc33371d9970f1d4470d1365bad493f05bcfa3",
  "data/taxonomy/services/curation/b2a3-wave1-creative-explicit-decision-registry-2026-08-08-2.json":
    "aba7a995657f7e573d3522ae61861babff495b1cf56abed4bfc49ff11f20b6b1",
} as const

const CONTEXT_ONLY_SPLIT_SOURCE_IDS = [
  "skill_arabic-subtitles",
  "skill_english-subtitles",
  "skill_instagram-posts",
  "skill_instagram-stories",
  "skill_mobile-ui",
  "skill_podcast-editing",
  "skill_podcast-video",
  "skill_reels-editing",
  "skill_tiktok-editing",
  "skill_tiktok-thumbnails",
  "skill_web-ui",
  "skill_youtube-editing",
  "skill_youtube-thumbnails",
] as const

const RUNTIME_IMPORT_CLOSURE_ROOTS = [
  "proxy.ts",
  "lib/taxonomy/index.ts",
  "app/[locale]/(public)/services/page.tsx",
  "app/[locale]/(public)/shop/page.tsx",
  "features/discovery-browse/browse-adapter-utils.ts",
  "features/discovery-browse/services-taxonomy-projection.ts",
  "features/discovery-browse/shop-taxonomy-projection.ts",
] as const

const W1_PATH_FRAGMENTS = [
  "service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08",
  "b2a3-wave1-creative-explicit-decision-registry-2026-08-08",
  "service-vocabulary-topic-wave-curation-validation",
] as const

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function cloneCandidate(): DeepMutable<ServiceVocabularyTopicWaveCurationCandidate> {
  return JSON.parse(
    JSON.stringify(candidate)
  ) as DeepMutable<ServiceVocabularyTopicWaveCurationCandidate>
}

function cloneRegistry(): DeepMutable<B2A3W1ExplicitDecisionRegistry> {
  return JSON.parse(
    JSON.stringify(registry)
  ) as DeepMutable<B2A3W1ExplicitDecisionRegistry>
}

function expectValidationError(
  mutated: DeepMutable<ServiceVocabularyTopicWaveCurationCandidate>
): void {
  expect(() =>
    validateServiceVocabularyTopicWaveCurationCandidate(
      mutated as unknown as ServiceVocabularyTopicWaveCurationCandidate,
      registry,
      vocabulary,
      migration,
      structureJson,
      technicalCandidateJson,
      partitionMatrixJson
    )
  ).toThrow(ServiceVocabularyTopicWaveValidationError)
}

function bySource(sourceSkillId: string) {
  const found = candidate.sourceDecisions.find(
    (decision) => decision.sourceSkillId === sourceSkillId
  )
  expect(found, `missing ${sourceSkillId}`).toBeDefined()
  return found!
}

function collectTypeScriptSourcesUnder(relativeRoot: string): string[] {
  const absoluteRoot = join(process.cwd(), relativeRoot)
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full)
    }
  }
  walk(absoluteRoot)
  return files
}

describe("VNX1-B2A.3-W1 creative vocabulary semantic curation", () => {
  it("validates the complete immutable candidate and exact registry binding", () => {
    validateServiceVocabularyTopicWaveCurationCandidate(
      candidate,
      registry,
      vocabulary,
      migration,
      structureJson,
      technicalCandidateJson,
      partitionMatrixJson
    )
    validateB2A3W1RegistryCandidateBinding(registry, candidate)
  })

  it("pins the approved partition artifacts without modifying their bytes", () => {
    for (const [path, expected] of Object.entries(PLANNING_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
  })

  it("pins base B1/B2A and sealed B2A.2 authority bytes", () => {
    for (const [path, expected] of Object.entries(FROZEN_AUTHORITY_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
    expect(technicalSealJson.id).toBe(
      "b2a2-wave1-technical-curation-seal-manifest-2026-08-07"
    )
  })

  it("pins immutable W1 candidate and registry bytes", () => {
    expect(candidate.release.id).toBe(B2A3_W1_CREATIVE_CANDIDATE_ID)
    expect(registry.id).toBe(B2A3_W1_EXPLICIT_DECISION_REGISTRY_ID)
    for (const [path, expected] of Object.entries(W1_ARTIFACT_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
  })

  it("proves exact 126-source digest, uniqueness, and one explicit decision each", () => {
    expect(candidate.scope.sourceSkillCount).toBe(B2A3_W1_SOURCE_COUNT)
    expect(candidate.scope.sourceScopeDigestSha256).toBe(
      B2A3_W1_SOURCE_DIGEST_SHA256
    )
    expect(candidate.sourceDecisions).toHaveLength(B2A3_W1_SOURCE_COUNT)
    expect(new Set(candidate.scope.sourceSkillIds).size).toBe(
      B2A3_W1_SOURCE_COUNT
    )
    expect(
      new Set(candidate.sourceDecisions.map((row) => row.sourceSkillId)).size
    ).toBe(B2A3_W1_SOURCE_COUNT)
  })

  it("proves zero technical, other-wave, and fabricated-source overlap", () => {
    const w1 = new Set(candidate.scope.sourceSkillIds)
    expect(
      technicalCandidateJson.scope.sourceSkillIds.filter((id) => w1.has(id))
    ).toEqual([])
    expect(
      partitionMatrixJson.waves
        .filter((wave) => wave.waveId !== "B2A3-W1")
        .flatMap((wave) => wave.sourceSkillIds)
        .filter((id) => w1.has(id))
    ).toEqual([])
    const migrationIds = new Set(
      migration.mappings.map((row) => row.sourceSkillId)
    )
    expect(
      candidate.scope.sourceSkillIds.filter((id) => !migrationIds.has(id))
    ).toEqual([])
  })

  it("rejects a missing, duplicated, fabricated, or digest-tampered source", () => {
    const missing = cloneCandidate()
    missing.sourceDecisions = missing.sourceDecisions.slice(1)
    expectValidationError(missing)

    const duplicate = cloneCandidate()
    duplicate.sourceDecisions[1] = duplicate.sourceDecisions[0]
    expectValidationError(duplicate)

    const fabricated = cloneCandidate()
    fabricated.sourceDecisions[0].sourceSkillId = "skill_fabricated"
    expectValidationError(fabricated)

    const digestTampered = cloneCandidate()
    const mutableScope = digestTampered.scope as unknown as {
      sourceScopeDigestSha256: string
    }
    mutableScope.sourceScopeDigestSha256 = "0".repeat(64)
    expectValidationError(digestTampered)
  })

  it("rejects candidate/registry decision drift", () => {
    const mutated = cloneRegistry()
    mutated.decisions[0].reasonCode = "DRIFT"
    expect(() =>
      validateB2A3W1RegistryCandidateBinding(
        mutated as unknown as B2A3W1ExplicitDecisionRegistry,
        candidate
      )
    ).toThrow(ServiceVocabularyTopicWaveValidationError)
  })

  it("records an explicit single-capability color-grading disposition", () => {
    const decision = bySource("skill_color-grading")
    expect(decision.targetIds).toEqual(["skill.color-grading"])
    expect(decision.reasonCode).toBe("COLOR_GRADING_SINGLE_CAPABILITY")
    expect(candidate.targetOperations).toContainEqual(
      expect.objectContaining({
        operation: "DEPRECATE",
        targetId: "specialization.color-grading",
        replacementTargetId: "skill.color-grading",
        sourceDecisionIds: ["skill_color-grading"],
      })
    )
  })

  it("canonicalizes SFX and Sound Effects once without granting Arabic approval", () => {
    const sfx = bySource("skill_sfx")
    const soundEffects = bySource("skill_sound-effects")
    expect(sfx.proposedAction).toBe("MERGE")
    expect(soundEffects.proposedAction).toBe("MERGE")
    expect(sfx.targetIds).toEqual(["skill.sound-effects"])
    expect(soundEffects.targetIds).toEqual(["skill.sound-effects"])
    const operation = candidate.targetOperations.find(
      (item) =>
        item.operation === "ADD" && item.targetId === "skill.sound-effects"
    )
    expect(operation).toEqual(
      expect.objectContaining({
        aliases: { en: ["SFX"], ar: [] },
        nativeReviewRequired: true,
        sourceDecisionIds: ["skill_sfx", "skill_sound-effects"],
      })
    )
    expect(sfx.nativeReviewRequired).toBe(true)
    expect(soundEffects.nativeReviewRequired).toBe(true)
  })

  it("keeps UI, UX, research, interaction, and UI/UX specialization explicit", () => {
    expect(bySource("skill_ui-design").targetIds).toEqual(["skill.ui-design"])
    expect(bySource("skill_ux-design").targetIds).toEqual(["skill.ux-design"])
    expect(bySource("skill_user-research").targetIds).toEqual([
      "skill.user-research",
    ])
    expect(bySource("skill_interaction-design").targetIds).toEqual([
      "skill.interaction-design",
    ])
    expect(candidate.relationshipOperations).toContainEqual(
      expect.objectContaining({
        relationshipId: "ui-ux-core",
        memberIds: [
          "skill.ui-design",
          "skill.ux-design",
          "specialization.ui-ux",
        ],
      })
    )
  })

  it("keeps design-system components distinct from the design-system deliverable", () => {
    expect(bySource("skill_design-system").targetIds).toEqual([
      "deliverable.design-system",
    ])
    expect(bySource("skill_component-library").targetIds).toEqual([
      "deliverable.component-library",
    ])
    expect(bySource("skill_design-tokens").targetIds).toEqual([
      "deliverable.design-tokens",
    ])
    expect(bySource("skill_typography-system").targetIds).toEqual([
      "deliverable.typography-system",
    ])
  })

  it("keeps branding strategy, identity, specialization, guides, and logo output separate", () => {
    expect(bySource("skill_brand-identity").targetIds).toEqual([
      "skill.brand-identity",
    ])
    expect(bySource("skill_brand-guidelines").targetIds).toEqual([
      "deliverable.brand-guide",
    ])
    expect(bySource("skill_logo-design").targetIds).toEqual([
      "skill.logo-design",
    ])
    expect(candidate.relationshipOperations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relationshipId: "brand-identity-specialization",
          memberIds: ["skill.brand-identity", "specialization.branding"],
        }),
        expect.objectContaining({
          relationshipId: "logo-capability-output",
          memberIds: ["skill.logo-design", "deliverable.logo-package"],
        }),
      ])
    )
    expect(
      vocabulary.registries.skills.some(
        (target) => target.id === "skill.brand-strategy"
      )
    ).toBe(true)
  })

  it("keeps presentation capability and deliverables explicit", () => {
    expect(bySource("skill_presentation-design").targetIds).toEqual([
      "skill.presentation-design",
    ])
    expect(bySource("skill_presentation").targetIds).toEqual([
      "deliverable.presentation-deck",
    ])
    expect(bySource("skill_pitch-deck").targetIds).toEqual([
      "deliverable.pitch-deck",
    ])
    expect(bySource("skill_infographic-slides").proposedAction).toBe("SPLIT")
  })

  it("keeps video, motion, animation, and post-production identities distinct", () => {
    expect(bySource("skill_video-editing").targetIds).toEqual([
      "skill.video-editing",
    ])
    expect(bySource("skill_motion-graphics").targetIds).toEqual([
      "specialization.motion-graphics",
    ])
    expect(bySource("skill_2d-animation").targetIds).toEqual([
      "skill.2d-animation",
    ])
    expect(bySource("skill_3d-animation").targetIds).toEqual([
      "skill.3d-animation",
    ])
    expect(candidate.relationshipOperations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relationshipId: "motion-graphics-capability",
        }),
        expect.objectContaining({ relationshipId: "video-post-production" }),
      ])
    )
  })

  it("preserves subtitle and voice language boundaries without new language identities", () => {
    expect(bySource("skill_arabic-subtitles").targetIds).toEqual([
      "skill.subtitling",
      "natural-language.arabic",
    ])
    expect(bySource("skill_english-voice-over").targetIds).toEqual([
      "skill.voice-performance",
      "deliverable.voice-over-audio",
      "natural-language.english",
    ])
    expect(
      candidate.targetOperations.filter(
        (operation) =>
          operation.operation === "ADD" &&
          operation.targetId.startsWith("natural-language.")
      )
    ).toEqual([])
  })

  it("traces every ADD, MERGE, SPLIT, and exact DEFER queue", () => {
    for (const operation of candidate.targetOperations) {
      expect(operation.sourceDecisionIds.length).toBeGreaterThan(0)
      for (const sourceDecisionId of operation.sourceDecisionIds) {
        expect(candidate.scope.sourceSkillIds).toContain(sourceDecisionId)
      }
    }
    for (const decision of candidate.sourceDecisions.filter(
      (item) => item.proposedAction === "SPLIT"
    )) {
      expect(decision.targetIds.length).toBeGreaterThan(1)
      expect(decision.relationshipRequirements.length).toBeGreaterThan(0)
    }
    expect(
      candidate.unresolvedEditorialQueue.map((item) => item.sourceSkillId)
    ).toEqual([
      "skill_ambience",
      "skill_animation-principles",
      "skill_cmyk-print",
      "skill_lighting",
    ])
  })

  it("rejects target, layer, contributor, alias, category, queue, and summary drift", () => {
    const unknownTarget = cloneCandidate()
    unknownTarget.sourceDecisions[0].targetIds[0] = "skill.fabricated"
    unknownTarget.sourceDecisions[0].targetLayers[0].targetId =
      "skill.fabricated"
    expectValidationError(unknownTarget)

    const wrongLayer = cloneCandidate()
    wrongLayer.sourceDecisions[0].targetLayers[0].registry = "deliverables"
    expectValidationError(wrongLayer)

    const badTrace = cloneCandidate()
    const firstAdd = badTrace.targetOperations.find(
      (operation) => operation.operation === "ADD"
    )
    if (!firstAdd || firstAdd.operation !== "ADD")
      throw new Error("Missing ADD")
    firstAdd.sourceDecisionIds = []
    expectValidationError(badTrace)

    const aliasCollision = cloneCandidate()
    const soundAdd = aliasCollision.targetOperations.find(
      (operation) => operation.targetId === "skill.sound-effects"
    )
    if (!soundAdd || soundAdd.operation !== "ADD") {
      throw new Error("Missing sound-effects ADD")
    }
    soundAdd.aliases.en = ["Sound Design"]
    expectValidationError(aliasCollision)

    const categoryDrift = cloneCandidate()
    const categoryAdd = categoryDrift.targetOperations.find(
      (operation) => operation.operation === "ADD"
    )
    if (!categoryAdd || categoryAdd.operation !== "ADD") {
      throw new Error("Missing category ADD")
    }
    categoryAdd.applicableCategoryKeys = []
    expectValidationError(categoryDrift)

    const queueDrift = cloneCandidate()
    queueDrift.unresolvedEditorialQueue =
      queueDrift.unresolvedEditorialQueue.slice(1)
    expectValidationError(queueDrift)

    const summaryDrift = cloneCandidate()
    summaryDrift.summary.resolvedCandidateCount += 1
    expectValidationError(summaryDrift)
  })

  it("keeps review pointers unchanged while published pointers exist after R2", () => {
    expect(currentServiceTaxonomyReviewReleaseId).toBe(
      "service-taxonomy-legacy-core-candidate-2026-07-30"
    )
    expect(currentServiceReleaseReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    expect(taxonomyManifestJson.currentPublishedReleaseId).toBe(
      "service-taxonomy-published-vnext-2026-08-17"
    )
    expect(bundleManifestJson.currentPublishedBundleId).toBe(
      "service-release-bundle-published-vnext-2026-08-17"
    )
    const bundle = resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    )
    expect(Object.keys(bundle.data.components)).toHaveLength(4)
  })

  it("keeps W1 artifacts unreachable from runtime import closures", () => {
    const matchesW1 = (path: string) => {
      const normalized = normalizePathForComparison(path)
      return W1_PATH_FRAGMENTS.some((fragment) => normalized.includes(fragment))
    }
    for (const entry of RUNTIME_IMPORT_CLOSURE_ROOTS) {
      const closure = collectImportClosure(entry)
      const matches = pathsMatching(closure, matchesW1)
      expect(matches, formatClosureViolations(closure, matches)).toEqual([])
    }
  })

  it("rejects direct W1 artifact references from proxy/app/components/features", () => {
    const runtimeFiles = [
      join(process.cwd(), "proxy.ts"),
      ...["app", "components", "features"].flatMap(
        collectTypeScriptSourcesUnder
      ),
    ]
    for (const path of runtimeFiles) {
      const source = readFileSync(path, "utf8")
      for (const fragment of W1_PATH_FRAGMENTS) {
        expect(source, `${path} must not import ${fragment}`).not.toContain(
          fragment
        )
      }
    }
  })
})

describe("VNX1-B2A.3-W1.1 creative vocabulary review corrections (candidate.2)", () => {
  function bySource2(sourceSkillId: string) {
    const found = candidate2.sourceDecisions.find(
      (decision) => decision.sourceSkillId === sourceSkillId
    )
    expect(found, `missing ${sourceSkillId}`).toBeDefined()
    return found!
  }

  it("validates candidate.2 and exact registry.2 binding", () => {
    validateServiceVocabularyTopicWaveCurationCandidate(
      candidate2,
      registry2,
      vocabulary,
      migration,
      structureJson,
      technicalCandidateJson,
      partitionMatrixJson
    )
    validateB2A3W1RegistryCandidateBinding(registry2, candidate2)
    expect(candidate2.release.id).toBe(B2A3_W1_CREATIVE_CANDIDATE_2_ID)
    expect(candidate2.decisionRegistryId).toBe(
      B2A3_W1_EXPLICIT_DECISION_REGISTRY_2_ID
    )
    expect(candidate2.release.version).toBe("0.1.0-candidate.2")
    expect(candidate2.predecessorCandidateId).toBe(B2A3_W1_CREATIVE_CANDIDATE_ID)
  })

  it("pins immutable candidate.1 and candidate.2 artifact bytes", () => {
    for (const [path, expected] of Object.entries(W1_ARTIFACT_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
    for (const [path, expected] of Object.entries(W1_CANDIDATE_2_ARTIFACT_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
  })

  it("COLOR-01: retires inherited color-grading dual-canonical relationships", () => {
    expect(candidate2.relationshipRetirements).toEqual([
      expect.objectContaining({
        relationshipId: "inherited:color-grading",
        memberIds: ["skill.color-grading", "specialization.color-grading"],
        sourceDecisionIds: ["skill_color-grading"],
      }),
    ])
    expect(
      candidate2.relationshipOperations.some((operation) =>
        operation.memberIds.includes("specialization.color-grading")
      )
    ).toBe(false)
    expect(bySource2("skill_color-grading").targetIds).toEqual([
      "skill.color-grading",
    ])
  })

  it("SPLIT-01: removes context-only SPLIT migration targets", () => {
    for (const sourceSkillId of CONTEXT_ONLY_SPLIT_SOURCE_IDS) {
      const decision = bySource2(sourceSkillId)
      expect(decision.proposedAction).not.toBe("SPLIT")
      expect(
        decision.targetIds.some(
          (targetId) =>
            targetId.startsWith("natural-language.") ||
            targetId.startsWith("platform.") ||
            targetId.startsWith("specialization.")
        )
      ).toBe(false)
    }
    expect(
      candidate2.sourceDecisions.filter(
        (decision) => decision.proposedAction === "SPLIT"
      )
    ).toHaveLength(5)
  })

  it("LANG-01: encodes output-language context without language migration targets", () => {
    for (const sourceSkillId of [
      "skill_arabic-subtitles",
      "skill_english-subtitles",
      "skill_arabic-voice-over",
      "skill_english-voice-over",
    ] as const) {
      const decision = bySource2(sourceSkillId)
      expect(
        decision.targetIds.some((targetId) =>
          targetId.startsWith("natural-language.")
        )
      ).toBe(false)
      expect(
        decision.relationshipRequirements.some(
          (requirement) => requirement.contextRole === "output-language"
        )
      ).toBe(true)
    }
  })

  it("SOCIAL-01: encodes executable post/story/reel content-format context", () => {
    expect(
      candidate2.relationshipOperations.filter(
        (operation) => operation.contextRole === "content-format"
      )
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          relationshipId: "instagram-post-format",
          contextValue: "post",
        }),
        expect.objectContaining({
          relationshipId: "instagram-story-format",
          contextValue: "story",
        }),
        expect.objectContaining({
          relationshipId: "instagram-reels-editing",
          contextValue: "reel",
        }),
      ])
    )
  })

  it("UX-01: maps prototyping to skill.prototyping only", () => {
    expect(bySource2("skill_prototyping").proposedAction).toBe("MAP")
    expect(bySource2("skill_prototyping").targetIds).toEqual([
      "skill.prototyping",
    ])
    expect(bySource2("skill_prototyping").reasonCode).toBe("CAPABILITY_ONLY_MAP")
  })

  it("REL-01: removes redundant SFX alias relationship while preserving merge", () => {
    expect(
      candidate2.relationshipOperations.some(
        (operation) => operation.relationshipId === "sound-effects-canonical"
      )
    ).toBe(false)
    expect(bySource2("skill_sfx").targetIds).toEqual(["skill.sound-effects"])
    const soundEffectsAdd = candidate2.targetOperations.find(
      (operation) =>
        operation.operation === "ADD" && operation.targetId === "skill.sound-effects"
    )
    expect(soundEffectsAdd).toEqual(
      expect.objectContaining({
        aliases: { en: ["SFX"], ar: [] },
      })
    )
  })

  it("CONF-01: downgrades unsupported deterministic confidence rows to MEDIUM", () => {
    for (const sourceSkillId of [
      "skill_brand-guidelines",
      "skill_design-system",
      "skill_motion-graphics",
      "skill_presentation",
    ] as const) {
      expect(bySource2(sourceSkillId).confidence).toBe("MEDIUM")
    }
    expect(candidate2.summary.confidenceCounts.DETERMINISTIC).toBe(7)
    expect(candidate2.summary.confidenceCounts.MEDIUM).toBe(113)
  })

  it("UIREL-01: restricts ui-ux-core source trace and retains mobile/web context", () => {
    const uiUxCore = candidate2.relationshipOperations.find(
      (operation) => operation.relationshipId === "ui-ux-core"
    )
    expect(uiUxCore?.sourceDecisionIds).toEqual([
      "skill_ui-design",
      "skill_ux-design",
    ])
    expect(
      candidate2.relationshipOperations.some(
        (operation) => operation.relationshipId === "mobile-ui-context"
      )
    ).toBe(true)
    expect(
      candidate2.relationshipOperations.some(
        (operation) => operation.relationshipId === "web-ui-platform"
      )
    ).toBe(true)
  })

  it("keeps candidate.2 runtime unreachable and editorial queue unchanged", () => {
    expect(candidate2.release.runtimeActive).toBe(false)
    expect(candidate2.release.publishReady).toBe(false)
    expect(candidate2.unresolvedEditorialQueue).toHaveLength(4)
    expect(
      candidate2.unresolvedEditorialQueue.map((item) => item.sourceSkillId)
    ).toEqual([
      "skill_ambience",
      "skill_animation-principles",
      "skill_cmyk-print",
      "skill_lighting",
    ])
  })
})
