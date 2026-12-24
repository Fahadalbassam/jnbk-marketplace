import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import vocabularyCandidateJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06.json"
import migrationCandidateJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06.json"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import {
  validateServiceTaxonomyCandidateMigration,
} from "@/lib/taxonomy/data/service-taxonomy-migration-validation"
import {
  currentServiceTaxonomyReviewReleaseId,
  listServiceTaxonomyReleaseManifest,
  resolveServiceTaxonomyRelease,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  resolveServiceTaxonomyReviewHistoryRelease,
} from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"
import { resolveServiceReleaseSet } from "@/lib/taxonomy/internal/service-release-set-selection"
import {
  SERVICE_VOCABULARY_REGISTRY_LAYERS,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  ServiceVocabularyCurationValidationError,
  validateCrossRegistryIdentityRules,
  validateServiceVocabularyCurationCandidate,
  validateServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-validation"
import {
  collectImportClosure,
  formatClosureViolations,
  pathsMatching,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"

const VOCABULARY_RELEASE_ID =
  "service-vocabularies-vnext-curation-candidate-2026-08-06"
const MIGRATION_RELEASE_ID =
  "service-vocabulary-source-migration-candidate-2026-08-06"
const CANDIDATE1_RELEASE_ID = "service-taxonomy-vnext-structure-candidate-2026-08-06"
const CANDIDATE2_RELEASE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const LEGACY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"
const CANDIDATE1_PATH = `data/taxonomy/services/releases/${CANDIDATE1_RELEASE_ID}.json`
const CANDIDATE2_PATH = `data/taxonomy/services/releases/${CANDIDATE2_RELEASE_ID}.json`
const CANDIDATE1_SHA =
  "38c817d522d04d45b5c05a59b7afa75532375352c6dd5ff0323f68d0bc55ad53"
const CANDIDATE2_SHA =
  "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6"
const BUNDLE_SHA =
  "12eafacd6eee96d8032c5723c3aadd4624f2b9c052be93b983f8c6d7c49874ba"
const VOCABULARY_SHA =
  "e11813243387c98626b0a009a30407a59e634dc8034e8bd81fd1bf0299c11adf"
const MIGRATION_SHA =
  "ea903bbe15c3e1ee92d7933820c3134466c12580c275694b2cc59ac59a1df733"

const vocabularyCandidate =
  vocabularyCandidateJson as ServiceVocabularyCurationCandidate
const migrationCandidate =
  migrationCandidateJson as ServiceVocabularySourceMigrationCandidate

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function listLibTaxonomySources(): string[] {
  const root = join(process.cwd(), "lib/taxonomy")
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (/\.(ts|tsx|mjs)$/.test(entry.name)) {
        files.push(full)
      }
    }
  }
  walk(root)
  return files
}

function expectNoMatchingPaths(
  closure: ReturnType<typeof collectImportClosure>,
  predicate: (normalizedLowercasePath: string) => boolean
): void {
  const matches = pathsMatching(closure, predicate)
  expect(matches, formatClosureViolations(closure, matches)).toEqual([])
}

describe("VNX1-B2A service vocabulary curation candidate", () => {
  const structureCandidate = resolveServiceTaxonomyReviewHistoryRelease(
    CANDIDATE2_RELEASE_ID
  ).data

  it("pins curation artifact bytes and twelve registry layers", () => {
    expect(sha256(`data/taxonomy/services/curation/${VOCABULARY_RELEASE_ID}.json`)).toBe(
      VOCABULARY_SHA
    )
    expect(sha256(`data/taxonomy/services/curation/${MIGRATION_RELEASE_ID}.json`)).toBe(
      MIGRATION_SHA
    )
    expect(vocabularyCandidate.release.id).toBe(VOCABULARY_RELEASE_ID)
    expect(vocabularyCandidate.release.version).toBe("0.1.0-candidate.1")
    expect(vocabularyCandidate.release.status).toBe("candidate")
    expect(vocabularyCandidate.summary.registryLayerCount).toBe(12)
    expect(Object.keys(vocabularyCandidate.summary.registryCounts)).toEqual([
      ...SERVICE_VOCABULARY_REGISTRY_LAYERS,
    ])
    expect(vocabularyCandidate.summary.targetIdCount).toBe(273)
    expect(vocabularyCandidate.summary.registryCounts.skills).toBe(50)
    expect(vocabularyCandidate.summary.registryCounts.toolsSoftware).toBe(43)
    expect(vocabularyCandidate.summary.registryCounts.platforms).toBe(23)
    expect(vocabularyCandidate.summary.registryCounts.frameworksSdks).toBe(23)
    expect(vocabularyCandidate.summary.registryCounts.programmingLanguages).toBe(19)
    expect(vocabularyCandidate.summary.registryCounts.naturalLanguages).toBe(15)
    expect(vocabularyCandidate.summary.registryCounts.specializations).toBe(24)
    expect(vocabularyCandidate.summary.registryCounts.industries).toBe(16)
    expect(vocabularyCandidate.summary.registryCounts.deliverables).toBe(37)
    expect(vocabularyCandidate.summary.registryCounts.deliveryModes).toBe(6)
    expect(vocabularyCandidate.summary.registryCounts.engagementModels).toBe(8)
    expect(vocabularyCandidate.summary.registryCounts.providerEvidenceTypes).toBe(9)
  })

  it("validates globally unique target IDs and cross-registry homonyms", () => {
    validateServiceVocabularyCurationCandidate(vocabularyCandidate)
    validateCrossRegistryIdentityRules(vocabularyCandidate)
    expect(vocabularyCandidate.crossRegistryRelationships).toHaveLength(8)
    expect(vocabularyCandidate.release.runtimeActive).toBe(false)
    expect(vocabularyCandidate.release.ownerApproved).toBe(false)
  })

  it("covers 700 source IDs exactly once with typed actions and confidence", () => {
    validateServiceVocabularySourceMigrationCandidate(
      migrationCandidate,
      vocabularyCandidate,
      structureCandidate
    )
    expect(migrationCandidate.summary.sourceSkillCount).toBe(700)
    expect(migrationCandidate.summary.sourceMappingCount).toBe(700)
    expect(migrationCandidate.summary.unclassifiedCount).toBe(0)
    expect(migrationCandidate.summary.actionCounts.MAP).toBe(89)
    expect(migrationCandidate.summary.actionCounts.REVIEW_REQUIRED).toBe(611)
    expect(migrationCandidate.summary.confidenceCounts.DETERMINISTIC).toBe(89)
    expect(migrationCandidate.summary.confidenceCounts.EDITORIAL_REVIEW_REQUIRED).toBe(611)
    expect(migrationCandidate.summary.reviewRequiredCount).toBe(611)
    expect(migrationCandidate.summary.deterministicCount).toBe(89)
    expect(migrationCandidate.summary.publishReadyCount).toBe(0)
    expect(migrationCandidate.release.runtimeActive).toBe(false)
    expect(migrationCandidate.release.ownerApproved).toBe(false)
  })

  it("keeps ambiguous mappings and Arabic collisions explicitly review-required", () => {
    const bookkeeping = migrationCandidate.mappings.find(
      (row) => row.sourceSkillId === "skill_bookkeeping"
    )
    const colorGrading = migrationCandidate.mappings.find(
      (row) => row.sourceSkillId === "skill_color-grading"
    )
    expect(bookkeeping?.proposedAction).toBe("REVIEW_REQUIRED")
    expect(bookkeeping?.targetIds).toEqual([
      "skill.bookkeeping",
      "specialization.bookkeeping",
    ])
    expect(colorGrading?.proposedAction).toBe("REVIEW_REQUIRED")
    expect(colorGrading?.targetIds).toEqual([
      "skill.color-grading",
      "specialization.color-grading",
    ])

    expect(migrationCandidate.arabicLabelCollisions).toHaveLength(2)
    const collisionIds = migrationCandidate.arabicLabelCollisions.flatMap(
      (item) => item.skillIds
    )
    expect(collisionIds).toContain("skill_linkedin-profile")
    expect(collisionIds).toContain("skill_linkedin-optimization")
    expect(collisionIds).toContain("skill_sfx")
    expect(collisionIds).toContain("skill_sound-effects")

    for (const skillId of [
      "skill_linkedin-profile",
      "skill_linkedin-optimization",
      "skill_sfx",
      "skill_sound-effects",
    ]) {
      const row = migrationCandidate.mappings.find(
        (entry) => entry.sourceSkillId === skillId
      )
      expect(row?.arabicReviewStatus).toBe("collision-isolated")
      expect(row?.proposedArLabel?.trim().length).toBeGreaterThan(0)
      expect(row?.nativeReviewRequired).toBe(true)
      expect(row?.publishReady).toBe(false)
    }
  })

  it("rejects duplicate source adversarial mutations", () => {
    const duplicateSource = JSON.parse(
      JSON.stringify(migrationCandidate)
    ) as {
      mappings: ServiceVocabularySourceMigrationCandidate["mappings"]
    } & ServiceVocabularySourceMigrationCandidate
    duplicateSource.mappings = [
      ...duplicateSource.mappings,
      duplicateSource.mappings[0],
    ]
    expect(() =>
      validateServiceVocabularySourceMigrationCandidate(
        duplicateSource,
        vocabularyCandidate,
        structureCandidate
      )
    ).toThrow(ServiceVocabularyCurationValidationError)
  })

  it("rejects alias multi-target canonical conflicts", () => {
    const mutated = JSON.parse(
      JSON.stringify(vocabularyCandidate)
    ) as ServiceVocabularyCurationCandidate
    const illustrator = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-illustrator"
    )
    const photoshop = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-photoshop"
    )
    if (!illustrator || !photoshop) {
      throw new Error("missing Adobe tool fixtures")
    }
    ;(
      illustrator as unknown as {
        aliases: { en: string[]; ar: string[] }
      }
    ).aliases = { en: ["Shared Alias"], ar: [] }
    ;(
      photoshop as unknown as {
        aliases: { en: string[]; ar: string[] }
      }
    ).aliases = { en: ["Shared Alias"], ar: [] }
    expect(() => validateCrossRegistryIdentityRules(mutated)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("keeps candidate.1 and candidate.2 taxonomy bytes unchanged", () => {
    expect(sha256(CANDIDATE1_PATH)).toBe(CANDIDATE1_SHA)
    expect(sha256(CANDIDATE2_PATH)).toBe(CANDIDATE2_SHA)
  })

  it("keeps current review taxonomy pointer and bundle unchanged", () => {
    expect(currentServiceTaxonomyReviewReleaseId).toBe(LEGACY_RELEASE_ID)
    expect(taxonomyManifestJson.currentReviewReleaseId).toBe(LEGACY_RELEASE_ID)
    expect(taxonomyManifestJson.currentPublishedReleaseId).toBe(
      "service-taxonomy-published-vnext-2026-08-17"
    )
    expect(bundleManifestJson.currentReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    expect(currentServiceReleaseReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    expect(
      sha256(
        "data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
      )
    ).toBe(BUNDLE_SHA)
    const releaseSet = resolveServiceReleaseSet("candidate-review")
    expect(releaseSet.releaseIds.taxonomy).toBe(LEGACY_RELEASE_ID)
    const bundle = resolveServiceReleaseBundle(currentServiceReleaseReviewBundleId)
    expect(bundle.data.components.taxonomy.id).toBe(LEGACY_RELEASE_ID)
    expect(Object.keys(bundle.data.components)).toHaveLength(4)
  })

  it("denies normal runtime resolution for curation artifacts and candidates", () => {
    expect(() => resolveServiceTaxonomyRelease(CANDIDATE2_RELEASE_ID)).toThrow(
      /Unknown service taxonomy release/
    )
    expect(() => resolveServiceTaxonomyRelease(VOCABULARY_RELEASE_ID)).toThrow(
      /Unknown service taxonomy release/
    )
    expect(() => resolveServiceTaxonomyRelease(MIGRATION_RELEASE_ID)).toThrow(
      /Unknown service taxonomy release/
    )
  })

  it("forbids proposal and curation JSON runtime imports under lib/taxonomy", () => {
    for (const file of listLibTaxonomySources()) {
      const source = readFileSync(file, "utf8")
      expect(source).not.toMatch(/taxonomy\/proposals/)
      expect(source).not.toMatch(/data\/taxonomy\/proposals/)
      expect(source).not.toMatch(/data\/taxonomy\/services\/curation/)
      expect(source).not.toMatch(/@\/data\/taxonomy\/services\/curation/)
    }
  })

  it("keeps review/history resolver out of app and public feature closures", () => {
    for (const entry of [
      "app/[locale]/(public)/services/page.tsx",
      "app/[locale]/(public)/shop/page.tsx",
      "app/[locale]/(public)/providers/[publicHandle]/page.tsx",
      "features/discovery-browse/browse-adapter-utils.ts",
      "lib/taxonomy/index.ts",
    ]) {
      const closure = collectImportClosure(entry)
      expectNoMatchingPaths(closure, (filePath) =>
        filePath.includes("service-taxonomy-review-history-registry")
      )
      expectNoMatchingPaths(closure, (filePath) =>
        filePath.endsWith(`data/taxonomy/services/curation/${VOCABULARY_RELEASE_ID}.json`)
      )
      expectNoMatchingPaths(closure, (filePath) =>
        filePath.endsWith(`data/taxonomy/services/curation/${MIGRATION_RELEASE_ID}.json`)
      )
    }
  })

  it("includes published taxonomy releases after R2", () => {
    const statuses = listServiceTaxonomyReleaseManifest().map((entry) => entry.status)
    expect(statuses.includes("published")).toBe(true)
  })

  it("applies strengthened B1 migration consistency checks to candidate.2", () => {
    validateServiceTaxonomyCandidateMigration(structureCandidate)
    expect(structureCandidate.skillBridgeReview?.bridgeCount).toBe(700)
    expect(structureCandidate.skillBridgeReview?.sourceSkillCount).toBe(700)
    expect(structureCandidate.skillBridgeReview?.splitBridgeReviews).toHaveLength(157)
    expect(structureCandidate.skillBridgeReview?.arabicLabelCollisions).toHaveLength(2)
  })
})
