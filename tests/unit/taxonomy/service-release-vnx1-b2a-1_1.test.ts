import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import vocabularyCandidate2Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import migrationCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import {
  validateServiceTaxonomyCandidateMigrationWithLegacy,
} from "@/lib/taxonomy/data/service-taxonomy-migration-validation"
import {
  resolveServiceTaxonomyRelease,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  resolveServiceTaxonomyReviewHistoryRelease,
} from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"
import {
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  categoryKeySetsEqual,
  normalizedSortedKeySet,
  ServiceVocabularyCurationValidationError,
  validateCrossRegistryHomonymCompleteness,
  validateReciprocalAliasCycles,
  validateReplacementGraph,
  validateAliasPrimaryCollisions,
  validateMigrationCategoryApplicabilityBinding,
  validateServiceVocabularyCurationEnvelope,
  validateServiceVocabularyMigrationEnvelope,
  validateSourceBoundMigration,
  validateVocabularyCurationAuthority,
} from "@/lib/taxonomy/data/service-vocabulary-curation-validation"

const VOCABULARY2_RELEASE_ID =
  "service-vocabularies-vnext-curation-candidate-2026-08-06-2"
const MIGRATION2_RELEASE_ID =
  "service-vocabulary-source-migration-candidate-2026-08-06-2"
const CANDIDATE2_RELEASE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const LEGACY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"
const LEGACY_SHA =
  "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14"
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

function cloneVocabulary(): ServiceVocabularyCurationCandidate {
  return JSON.parse(JSON.stringify(vocabularyCandidate2))
}

function cloneMigration(): ServiceVocabularySourceMigrationCandidate {
  return JSON.parse(JSON.stringify(migrationCandidate2))
}

function allRecords(
  vocabulary: ServiceVocabularyCurationCandidate
): ServiceVocabularyCurationCandidate["registries"]["skills"] {
  return Object.values(vocabulary.registries).flat()
}

describe("VNX1-B2A.1.1 vocabulary authority validation closeout", () => {
  const structureCandidate = resolveServiceTaxonomyReviewHistoryRelease(
    CANDIDATE2_RELEASE_ID
  ).data
  const legacy = resolveServiceTaxonomyRelease(LEGACY_RELEASE_ID).data

  it("pins candidate.2 artifact bytes unchanged", () => {
    expect(
      sha256(`data/taxonomy/services/curation/${VOCABULARY2_RELEASE_ID}.json`)
    ).toBe(VOCABULARY2_SHA)
    expect(
      sha256(`data/taxonomy/services/curation/${MIGRATION2_RELEASE_ID}.json`)
    ).toBe(MIGRATION2_SHA)
  })

  it("runs combined vocabulary curation authority validation", () => {
    validateVocabularyCurationAuthority(
      vocabularyCandidate2,
      migrationCandidate2,
      legacy,
      LEGACY_SHA,
      structureCandidate
    )
  })

  it("binds migration categoryApplicability to exact structure skill categoryKeys", () => {
    validateMigrationCategoryApplicabilityBinding(
      migrationCandidate2,
      structureCandidate
    )

    const accountingRow = migrationCandidate2.mappings.find(
      (row) => row.sourceSkillId === "skill_accounting"
    )
    const androidRow = migrationCandidate2.mappings.find(
      (row) => row.sourceSkillId === "skill_android-development"
    )
    const accountingSkill = structureCandidate.skills.find(
      (skill) => skill.id === "skill_accounting"
    )
    const androidSkill = structureCandidate.skills.find(
      (skill) => skill.id === "skill_android-development"
    )

    expect(categoryKeySetsEqual(
      accountingRow!.categoryApplicability,
      accountingSkill!.categoryKeys
    )).toBe(true)
    expect(accountingRow!.categoryApplicability).not.toContain(
      "business.accounting-bookkeeping"
    )
    expect(categoryKeySetsEqual(
      androidRow!.categoryApplicability,
      androidSkill!.categoryKeys
    )).toBe(true)
    expect(androidRow!.categoryApplicability).not.toContain(
      "programming-tech.mobile-apps"
    )
  })

  it("rejects substituted migration categoryApplicability keys", () => {
    const mutated = cloneMigration()
    const row = mutated.mappings.find(
      (entry) => entry.sourceSkillId === "skill_accounting"
    ) as unknown as { categoryApplicability: string[] }
    row.categoryApplicability = ["business", "finance-accounting"]
    expect(() =>
      validateMigrationCategoryApplicabilityBinding(mutated, structureCandidate)
    ).toThrow(ServiceVocabularyCurationValidationError)
  })

  it("accepts reordered equivalent categoryApplicability keys", () => {
    const mutated = cloneMigration()
    const row = mutated.mappings.find(
      (entry) => entry.sourceSkillId === "skill_accounting"
    ) as unknown as { categoryApplicability: string[] }
    row.categoryApplicability = [...row.categoryApplicability].reverse()
    validateMigrationCategoryApplicabilityBinding(mutated, structureCandidate)
  })

  it("rejects structureCandidateId mismatch during applicability binding", () => {
    const mutated = cloneMigration() as ServiceVocabularySourceMigrationCandidate & {
      structureCandidateId: string
    }
    mutated.structureCandidateId = "wrong-structure-id"
    expect(() =>
      validateMigrationCategoryApplicabilityBinding(mutated, structureCandidate)
    ).toThrow(ServiceVocabularyCurationValidationError)
  })

  it("proves tool.adobe-illustrator alias and retired metadata", () => {
    const illustrator = vocabularyCandidate2.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-illustrator"
    )
    expect(illustrator?.aliases.en).toContain("Illustrator")
    expect(illustrator?.replacementMetadata).toEqual({
      retiredProposalId: "tool.illustrator",
      reason: "alias-canonicalization",
    })
  })

  it("rejects EN reciprocal alias cycles", () => {
    const mutated = cloneVocabulary()
    const first = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-illustrator"
    )
    const second = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-photoshop"
    )
    ;(first as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
      en: ["Adobe Photoshop"],
      ar: [],
    }
    ;(second as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
      en: ["Adobe Illustrator"],
      ar: [],
    }
    expect(() =>
      validateReciprocalAliasCycles(allRecords(mutated), mutated.release.id)
    ).toThrow(/EN reciprocal alias cycle/)
  })

  it("rejects AR reciprocal alias cycles", () => {
    const mutated = cloneVocabulary()
    const first = mutated.registries.skills.find(
      (record) => record.id === "skill.accounting"
    )
    const second = mutated.registries.skills.find(
      (record) => record.id === "skill.bookkeeping"
    )
    ;(first as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
      en: [],
      ar: ["مسك الدفاتر"],
    }
    ;(second as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
      en: [],
      ar: ["المحاسبة"],
    }
    expect(() =>
      validateReciprocalAliasCycles(allRecords(mutated), mutated.release.id)
    ).toThrow(/AR reciprocal alias cycle/)
  })

  it("rejects alias-to-other-primary collisions", () => {
    const mutated = cloneVocabulary()
    const illustrator = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-illustrator"
    )
  ;(illustrator as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
      en: ["Adobe Photoshop"],
      ar: [],
    }
    expect(() =>
      validateAliasPrimaryCollisions(allRecords(mutated), mutated.release.id)
    ).toThrow(/collides with canonical primary/)
  })

  it("rejects missing cross-registry homonym relationships", () => {
    const mutated = cloneVocabulary() as ServiceVocabularyCurationCandidate & {
      crossRegistryRelationships: ServiceVocabularyCurationCandidate["crossRegistryRelationships"]
      registries: ServiceVocabularyCurationCandidate["registries"]
    }
    mutated.crossRegistryRelationships = []
    for (const layer of Object.values(mutated.registries)) {
      for (const record of layer) {
        ;(record as unknown as { crossRegistryRelationships: unknown[] }).crossRegistryRelationships =
          []
      }
    }
    expect(() => validateCrossRegistryHomonymCompleteness(mutated)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects duplicate cross-registry relationship member sets", () => {
    const mutated = cloneVocabulary() as ServiceVocabularyCurationCandidate & {
      crossRegistryRelationships: ServiceVocabularyCurationCandidate["crossRegistryRelationships"]
    }
    mutated.crossRegistryRelationships = [
      ...mutated.crossRegistryRelationships,
      {
        conceptKey: "duplicate-bookkeeping",
        memberIds: ["skill.bookkeeping", "specialization.bookkeeping"],
        relationshipType: "CAPABILITY_AND_SPECIALIZATION",
      },
    ]
    expect(() => validateCrossRegistryHomonymCompleteness(mutated)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects replacement graph cycles", () => {
    const mutated = cloneVocabulary()
    const illustrator = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-illustrator"
    ) as unknown as {
      replacementMetadata: {
        reason: "alias-canonicalization"
        canonicalId?: string
      } | null
    }
    illustrator.replacementMetadata = {
      reason: "alias-canonicalization",
      canonicalId: "tool.adobe-photoshop",
    }
    const photoshop = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-photoshop"
    ) as unknown as {
      replacementMetadata: {
        reason: "alias-canonicalization"
        canonicalId?: string
      } | null
    }
    photoshop.replacementMetadata = {
      reason: "alias-canonicalization",
      canonicalId: "tool.adobe-illustrator",
    }
    expect(() =>
      validateReplacementGraph(allRecords(mutated), mutated.release.id)
    ).toThrow(/replacement graph cycle/)
  })

  it("rejects nested unknown keys in vocabulary envelope", () => {
    const mutated = cloneVocabulary()
    const record = mutated.registries.skills[0]
    ;(record as { labels: Record<string, unknown> }).labels.extra = "forbidden"
    expect(() => validateServiceVocabularyCurationEnvelope(mutated)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects nested unknown keys in migration envelope", () => {
    const mutated = cloneMigration()
    ;(mutated.mappings[0] as { provenance: Record<string, unknown> }).provenance.extra =
      "forbidden"
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects invalid targetRegistry string values", () => {
    const mutated = cloneMigration()
    const mapRow = mutated.mappings.find((row) => row.proposedAction === "MAP")
    ;(mapRow as { targetRegistry: string }).targetRegistry = "not-a-registry-layer"
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects source artifact tampering and fabricated inventories", () => {
    const digestMismatch = cloneMigration() as unknown as {
      sourceArtifact: { sha256: string }
    } & ServiceVocabularySourceMigrationCandidate
    digestMismatch.sourceArtifact.sha256 = "0".repeat(64)
    expect(() =>
      validateSourceBoundMigration(digestMismatch, legacy, LEGACY_SHA)
    ).toThrow(ServiceVocabularyCurationValidationError)

    const fabricated = cloneMigration() as ServiceVocabularySourceMigrationCandidate & {
      mappings: ServiceVocabularySourceMigrationCandidate["mappings"]
    }
    fabricated.mappings = fabricated.mappings.slice(0, 699) as ServiceVocabularySourceMigrationCandidate["mappings"]
    expect(() =>
      validateSourceBoundMigration(fabricated, legacy, LEGACY_SHA)
    ).toThrow(ServiceVocabularyCurationValidationError)
  })

  it("rejects source row identity substitution", () => {
    const substituted = cloneMigration() as unknown as {
      mappings: Array<{ sourceLabels: { en: string; ar: string } }>
    } & ServiceVocabularySourceMigrationCandidate
    substituted.mappings[0].sourceLabels.en = "Tampered Label"
    expect(() =>
      validateSourceBoundMigration(substituted, legacy, LEGACY_SHA)
    ).toThrow(ServiceVocabularyCurationValidationError)
  })

  it("runs B1 migration validation with legacy taxonomy binding", () => {
    validateServiceTaxonomyCandidateMigrationWithLegacy(
      structureCandidate,
      legacy
    )
  })

  it("rejects B1 summary inconsistency", () => {
    const mutated = JSON.parse(JSON.stringify(structureCandidate))
    mutated.categoryMigration.summary.unmappedCount = 1
    expect(() =>
      validateServiceTaxonomyCandidateMigrationWithLegacy(mutated, legacy)
    ).toThrow()
  })

  it("rejects duplicate split bridge reviews for the same skill and fromKey", () => {
    const mutated = JSON.parse(JSON.stringify(structureCandidate))
    const firstReview = mutated.skillBridgeReview.splitBridgeReviews[0]
    mutated.skillBridgeReview.splitBridgeReviews.push({
      ...firstReview,
      note: "duplicate",
    })
    expect(() =>
      validateServiceTaxonomyCandidateMigrationWithLegacy(mutated, legacy)
    ).toThrow()
  })

  it("compares SPLIT bridge toKeys as normalized sets", () => {
    const mutated = JSON.parse(JSON.stringify(structureCandidate))
    const review = mutated.skillBridgeReview.splitBridgeReviews[0]
    const split = review.splitCategoryKeys[0]
    split.toKeys = [...split.toKeys].reverse()
    validateServiceTaxonomyCandidateMigrationWithLegacy(mutated, legacy)
    expect(normalizedSortedKeySet(split.toKeys)).toEqual(
      normalizedSortedKeySet(
        structureCandidate.skillBridgeReview!.splitBridgeReviews[0]
          .splitCategoryKeys[0].toKeys
      )
    )
  })

  it("rejects duplicate Arabic collision groups in migration candidate", () => {
    const mutated = cloneMigration() as ServiceVocabularySourceMigrationCandidate & {
      arabicLabelCollisions: ServiceVocabularySourceMigrationCandidate["arabicLabelCollisions"]
    }
    mutated.arabicLabelCollisions = [
      ...mutated.arabicLabelCollisions,
      { ...mutated.arabicLabelCollisions[0] },
    ]
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })
})
