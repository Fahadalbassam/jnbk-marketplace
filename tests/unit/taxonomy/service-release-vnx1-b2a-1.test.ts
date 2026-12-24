import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import vocabularyCandidate2Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import migrationCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import vocabularyCandidate1Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06.json"
import migrationCandidate1Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06.json"
import {
  validateServiceTaxonomyCandidateMigration,
  validateSourceParentKeysAgainstLegacyTaxonomy,
} from "@/lib/taxonomy/data/service-taxonomy-migration-validation"
import {
  resolveServiceTaxonomyRelease,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  resolveServiceTaxonomyReviewHistoryRelease,
} from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"
import {
  SERVICE_VOCABULARY_REGISTRY_LAYERS,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  ServiceVocabularyCurationValidationError,
  validateApplicableCategoryKeysFromMigration,
  validateCrossRegistryIdentityRules,
  validateServiceVocabularyCurationEnvelope,
  validateServiceVocabularyMigrationEnvelope,
  validateSourceBoundMigration,
  validateVocabularyCurationAuthority,
} from "@/lib/taxonomy/data/service-vocabulary-curation-validation"

const VOCABULARY2_RELEASE_ID =
  "service-vocabularies-vnext-curation-candidate-2026-08-06-2"
const MIGRATION2_RELEASE_ID =
  "service-vocabulary-source-migration-candidate-2026-08-06-2"
const VOCABULARY1_RELEASE_ID =
  "service-vocabularies-vnext-curation-candidate-2026-08-06"
const MIGRATION1_RELEASE_ID =
  "service-vocabulary-source-migration-candidate-2026-08-06"
const CANDIDATE2_RELEASE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const LEGACY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"
const LEGACY_SHA =
  "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14"
const CANDIDATE2_SHA =
  "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6"
const VOCABULARY1_SHA =
  "e11813243387c98626b0a009a30407a59e634dc8034e8bd81fd1bf0299c11adf"
const MIGRATION1_SHA =
  "ea903bbe15c3e1ee92d7933820c3134466c12580c275694b2cc59ac59a1df733"
const VOCABULARY2_SHA =
  "ba7a3ba9e784de386b79157851b4585a5c91e29a2d21935289634efd62ad8b61"
const MIGRATION2_SHA =
  "5bbd35a90ce22699d8a49e5638383e5175fdb55598d80b300e5069364e0be25a"

const vocabularyCandidate2 =
  vocabularyCandidate2Json as ServiceVocabularyCurationCandidate
const migrationCandidate2 =
  migrationCandidate2Json as ServiceVocabularySourceMigrationCandidate

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

describe("VNX1-B2A.1 vocabulary curation authority closeout", () => {
  const structureCandidate = resolveServiceTaxonomyReviewHistoryRelease(
    CANDIDATE2_RELEASE_ID
  ).data
  const legacy = resolveServiceTaxonomyRelease(LEGACY_RELEASE_ID).data

  it("pins candidate.1 bytes immutable and candidate.2 authority artifacts", () => {
    expect(sha256(`data/taxonomy/services/curation/${VOCABULARY1_RELEASE_ID}.json`)).toBe(
      VOCABULARY1_SHA
    )
    expect(sha256(`data/taxonomy/services/curation/${MIGRATION1_RELEASE_ID}.json`)).toBe(
      MIGRATION1_SHA
    )
    expect(sha256(`data/taxonomy/services/curation/${VOCABULARY2_RELEASE_ID}.json`)).toBe(
      VOCABULARY2_SHA
    )
    expect(sha256(`data/taxonomy/services/curation/${MIGRATION2_RELEASE_ID}.json`)).toBe(
      MIGRATION2_SHA
    )
    expect(sha256(`data/taxonomy/services/releases/${CANDIDATE2_RELEASE_ID}.json`)).toBe(
      CANDIDATE2_SHA
    )
  })

  it("keeps candidate.2 release metadata inert and outside runtime pointers", () => {
    expect(vocabularyCandidate2.release.id).toBe(VOCABULARY2_RELEASE_ID)
    expect(vocabularyCandidate2.release.version).toBe("0.1.0-candidate.2")
    expect(vocabularyCandidate2.release.status).toBe("candidate")
    expect(vocabularyCandidate2.release.runtimeActive).toBe(false)
    expect(vocabularyCandidate2.release.ownerApproved).toBe(false)
    expect(vocabularyCandidate2.release.semanticSkillCurationStatus).toBe("incomplete")
    expect(migrationCandidate2.release.id).toBe(MIGRATION2_RELEASE_ID)
    expect(migrationCandidate2.release.version).toBe("0.1.0-candidate.2")
    expect(migrationCandidate2.summary.publishReadyCount).toBe(0)
    expect(migrationCandidate2.vocabularyCandidateId).toBe(VOCABULARY2_RELEASE_ID)
    expect(migrationCandidate2.structureCandidateId).toBe(CANDIDATE2_RELEASE_ID)
  })

  it("validates fail-closed envelopes and recalculated summary counts", () => {
    validateServiceVocabularyCurationEnvelope(vocabularyCandidate2)
    validateServiceVocabularyMigrationEnvelope(migrationCandidate2)
    expect(vocabularyCandidate2.summary.registryLayerCount).toBe(12)
    expect(vocabularyCandidate2.summary.targetIdCount).toBe(273)
    expect(Object.keys(vocabularyCandidate2.summary.registryCounts)).toEqual([
      ...SERVICE_VOCABULARY_REGISTRY_LAYERS,
    ])
    expect(migrationCandidate2.summary.sourceSkillCount).toBe(700)
    expect(migrationCandidate2.summary.sourceMappingCount).toBe(700)
    expect(migrationCandidate2.summary.unclassifiedCount).toBe(0)
  })

  it("derives applicableCategoryKeys from bridged migration rows, not legacy source keys", () => {
    validateApplicableCategoryKeysFromMigration(
      vocabularyCandidate2,
      migrationCandidate2
    )

    const accounting = vocabularyCandidate2.registries.skills.find(
      (record) => record.id === "skill.accounting"
    )
    const android = vocabularyCandidate2.registries.skills.find(
      (record) => record.id === "skill.android-development"
    )
    expect(accounting?.applicableCategoryKeys).toEqual([
      "business",
      "finance-accounting",
      "finance-accounting.accounting-tax",
      "finance-accounting.bookkeeping",
    ])
    expect(accounting?.applicableCategoryKeys).not.toContain(
      "business.accounting-bookkeeping"
    )
    expect(android?.applicableCategoryKeys).toEqual([
      "programming-tech",
      "programming-tech.mobile-app-development",
      "programming-tech.web-apps",
    ])
    expect(android?.applicableCategoryKeys).not.toContain("programming-tech.mobile-apps")
  })

  it("canonicalizes aliases on the surviving target with retired metadata", () => {
    validateCrossRegistryIdentityRules(vocabularyCandidate2)
    const illustrator = vocabularyCandidate2.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-illustrator"
    )
    expect(illustrator?.aliases.en).toEqual(["Illustrator"])
    expect(illustrator?.replacementMetadata).toEqual({
      retiredProposalId: "tool.illustrator",
      reason: "alias-canonicalization",
    })
    const retiredExists = [
      ...vocabularyCandidate2.registries.toolsSoftware,
      ...vocabularyCandidate2.registries.skills,
    ].some((record) => record.id === "tool.illustrator")
    expect(retiredExists).toBe(false)
  })

  it("binds migration rows to the pinned legacy source inventory", () => {
    validateSourceBoundMigration(migrationCandidate2, legacy, LEGACY_SHA)
    expect(migrationCandidate2.sourceArtifact.releaseId).toBe(LEGACY_RELEASE_ID)
    expect(migrationCandidate2.sourceArtifact.sha256).toBe(LEGACY_SHA)
    expect(migrationCandidate2.sourceArtifact.sourceRecordCount).toBe(700)
    expect(migrationCandidate2.mappings).toHaveLength(700)
    expect(new Set(migrationCandidate2.mappings.map((row) => row.sourceSkillId)).size).toBe(
      700
    )
  })

  it("uses HIGH editorial MAP semantics with zero deterministic rows", () => {
    expect(migrationCandidate2.summary.actionCounts.MAP).toBe(89)
    expect(migrationCandidate2.summary.actionCounts.REVIEW_REQUIRED).toBe(611)
    expect(migrationCandidate2.summary.confidenceCounts.DETERMINISTIC).toBe(0)
    expect(migrationCandidate2.summary.confidenceCounts.HIGH).toBe(89)
    expect(migrationCandidate2.summary.confidenceCounts.EDITORIAL_REVIEW_REQUIRED).toBe(611)
    expect(migrationCandidate2.summary.deterministicCount).toBe(0)
    expect(migrationCandidate2.summary.reviewRequiredCount).toBe(611)

    for (const row of migrationCandidate2.mappings) {
      if (row.proposedAction === "MAP") {
        expect(row.confidence).toBe("HIGH")
        expect(row.editorialReviewRequired).toBe(true)
        expect(row.publishReady).toBe(false)
        expect(row.targetRegistry).not.toBeNull()
      }
    }
  })

  it("keeps ambiguous and curation queue rows review-required", () => {
    const bookkeeping = migrationCandidate2.mappings.find(
      (row) => row.sourceSkillId === "skill_bookkeeping"
    )
    const colorGrading = migrationCandidate2.mappings.find(
      (row) => row.sourceSkillId === "skill_color-grading"
    )
    expect(bookkeeping?.proposedAction).toBe("REVIEW_REQUIRED")
    expect(bookkeeping?.targetIds).toEqual([
      "skill.bookkeeping",
      "specialization.bookkeeping",
    ])
    expect(bookkeeping?.targetRegistry).toBeNull()
    expect(colorGrading?.proposedAction).toBe("REVIEW_REQUIRED")
    expect(colorGrading?.targetIds).toEqual([
      "skill.color-grading",
      "specialization.color-grading",
    ])

    const curationQueue = migrationCandidate2.mappings.filter(
      (row) =>
        row.proposedAction === "REVIEW_REQUIRED" &&
        row.targetIds.length === 0 &&
        row.confidence === "EDITORIAL_REVIEW_REQUIRED"
    )
    expect(curationQueue).toHaveLength(609)
  })

  it("runs the combined authority validator", () => {
    validateVocabularyCurationAuthority(
      vocabularyCandidate2,
      migrationCandidate2,
      legacy,
      LEGACY_SHA,
      structureCandidate
    )
  })

  it("rejects alias multi-target canonical conflicts", () => {
    const mutated = JSON.parse(
      JSON.stringify(vocabularyCandidate2)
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

  it("rejects source inventory tampering and unknown envelope keys", () => {
    const tampered = JSON.parse(
      JSON.stringify(migrationCandidate2)
    ) as ServiceVocabularySourceMigrationCandidate & { extraField?: string }
    tampered.extraField = "forbidden"
    expect(() => validateServiceVocabularyMigrationEnvelope(tampered)).toThrow(
      ServiceVocabularyCurationValidationError
    )

    const digestMismatch = JSON.parse(
      JSON.stringify(migrationCandidate2)
    ) as {
      sourceArtifact: {
        releaseId: string
        sha256: string
        sourceRecordCount: number
        sourceRecordIdDigestSha256: string
        sourceRecordIdDigestCanonicalization: string
      }
    } & ServiceVocabularySourceMigrationCandidate
    digestMismatch.sourceArtifact.sourceRecordIdDigestSha256 = "0".repeat(64)
    expect(() =>
      validateSourceBoundMigration(digestMismatch, legacy, LEGACY_SHA)
    ).toThrow(ServiceVocabularyCurationValidationError)
  })

  it("applies B1 migration reminders against legacy source parents", () => {
    validateServiceTaxonomyCandidateMigration(structureCandidate)
    validateSourceParentKeysAgainstLegacyTaxonomy(
      structureCandidate.categoryMigration!.mappings,
      legacy.categories,
      `${CANDIDATE2_RELEASE_ID} migration`
    )
    expect(structureCandidate.skillBridgeReview?.arabicLabelCollisions).toHaveLength(2)
    for (const collision of structureCandidate.skillBridgeReview?.arabicLabelCollisions ??
      []) {
      expect(collision.skillIds.length).toBeGreaterThanOrEqual(2)
    }
  })

  it("preserves candidate.1 triage bytes for historical comparison", () => {
    const vocabularyCandidate1 =
      vocabularyCandidate1Json as ServiceVocabularyCurationCandidate
    const migrationCandidate1 =
      migrationCandidate1Json as ServiceVocabularySourceMigrationCandidate
    expect(vocabularyCandidate1.release.version).toBe("0.1.0-candidate.1")
    expect(migrationCandidate1.summary.confidenceCounts.DETERMINISTIC).toBe(89)
    expect(
      vocabularyCandidate1.registries.skills.find(
        (record) => record.id === "skill.accounting"
      )?.applicableCategoryKeys
    ).toContain("business.accounting-bookkeeping")
  })
})
