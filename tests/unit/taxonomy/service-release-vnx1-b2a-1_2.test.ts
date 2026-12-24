import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import vocabularyCandidate2Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import migrationCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import {
  B2A_AUTHORITATIVE_CURATION_PAIR,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  ServiceVocabularyCurationValidationError,
  validateAliasPrimaryCollisions,
  validateReciprocalAliasCycles,
  validateReplacementGraph,
  validateCrossRegistryHomonymCompleteness,
  validateServiceVocabularyCurationCandidate,
  validateServiceVocabularyCurationEnvelope,
  validateServiceVocabularyMigrationEnvelope,
  validateVocabularyCurationAuthorityPinned,
} from "@/lib/taxonomy/data/service-vocabulary-curation-validation"
import {
  resolveServiceTaxonomyRelease,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  resolveServiceTaxonomyReviewHistoryRelease,
} from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"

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

function allRecords(vocabulary: ServiceVocabularyCurationCandidate) {
  return Object.values(vocabulary.registries).flat()
}

describe("VNX1-B2A.1.2 schema authority seal", () => {
  const structureCandidate = resolveServiceTaxonomyReviewHistoryRelease(
    B2A_AUTHORITATIVE_CURATION_PAIR.structureCandidateId
  ).data
  const legacy = resolveServiceTaxonomyRelease(
    B2A_AUTHORITATIVE_CURATION_PAIR.legacyReleaseId
  ).data

  it("pins candidate.2 artifact bytes unchanged", () => {
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A_AUTHORITATIVE_CURATION_PAIR.vocabularyCandidateId}.json`
      )
    ).toBe(VOCABULARY2_SHA)
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A_AUTHORITATIVE_CURATION_PAIR.migrationCandidateId}.json`
      )
    ).toBe(MIGRATION2_SHA)
  })

  it("runs pinned authority validation", () => {
    validateVocabularyCurationAuthorityPinned(
      vocabularyCandidate2,
      migrationCandidate2,
      legacy,
      B2A_AUTHORITATIVE_CURATION_PAIR.legacySha256,
      structureCandidate,
      B2A_AUTHORITATIVE_CURATION_PAIR
    )
  })

  it("rejects extra registries container keys", () => {
    const mutated = cloneVocabulary() as unknown as {
      registries: Record<string, unknown>
    }
    mutated.registries.extraRegistry = []
    expect(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects extra registryCounts keys", () => {
    const mutated = cloneVocabulary() as unknown as {
      summary: { registryCounts: Record<string, number> }
    }
    mutated.summary.registryCounts.extraLayer = 1
    expect(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects extra actionCounts keys", () => {
    const mutated = cloneMigration() as unknown as {
      summary: { actionCounts: Record<string, number> }
    }
    mutated.summary.actionCounts.EXTRA = 1
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects extra confidenceCounts keys", () => {
    const mutated = cloneMigration() as unknown as {
      summary: { confidenceCounts: Record<string, number> }
    }
    mutated.summary.confidenceCounts.EXTRA = 1
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects numeric-string summary counts without coercion", () => {
    const mutated = cloneMigration() as unknown as {
      summary: { sourceSkillCount: string }
    }
    mutated.summary.sourceSkillCount = "700"
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects numeric-string vocabulary summary targetIdCount without coercion", () => {
    const mutated = cloneVocabulary() as unknown as {
      summary: { targetIdCount: string }
    }
    mutated.summary.targetIdCount = "42"
    expect(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects missing identityRules array with domain error", () => {
    const mutated = cloneVocabulary() as unknown as { identityRules: null }
    mutated.identityRules = null
    expect(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects missing mappings array with domain error", () => {
    const mutated = cloneMigration() as unknown as { mappings: null }
    mutated.mappings = null
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate)).toThrow(
      ServiceVocabularyCurationValidationError
    )
  })

  it("rejects authority vocabulary ID mismatch", () => {
    const mutated = cloneVocabulary()
    const authority = {
      ...B2A_AUTHORITATIVE_CURATION_PAIR,
      vocabularyCandidateId: "wrong-vocabulary-id",
    }
    expect(() =>
      validateVocabularyCurationAuthorityPinned(
        mutated,
        migrationCandidate2,
        legacy,
        B2A_AUTHORITATIVE_CURATION_PAIR.legacySha256,
        structureCandidate,
        authority
      )
    ).toThrow(/vocabulary candidate ID mismatch/)
  })

  it("rejects invalid generatedAt format", () => {
    const mutated = cloneVocabulary() as unknown as {
      release: { generatedAt: string }
    }
    mutated.release.generatedAt = "06-08-2026"
    expect(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate)).toThrow(
      /generatedAt must match YYYY-MM-DD/
    )
  })

  it("rejects invalid timezone", () => {
    const mutated = cloneVocabulary() as unknown as {
      release: { timezone: string }
    }
    mutated.release.timezone = "UTC"
    expect(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate)).toThrow(
      /timezone must be Asia\/Riyadh/
    )
  })

  it("rejects invalid sourceType enum on migration rows", () => {
    const mutated = cloneMigration()
    ;(mutated.mappings[0] as unknown as { sourceType: string }).sourceType =
      "invalid-type"
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate)).toThrow(
      /unknown sourceType/
    )
  })

  it("rejects invalid arabicReviewStatus enum", () => {
    const mutated = cloneMigration()
    ;(mutated.mappings[0] as unknown as { arabicReviewStatus: string }).arabicReviewStatus =
      "approved"
    expect(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate)).toThrow(
      /unknown arabicReviewStatus/
    )
  })

  it("throws EN reciprocal alias cycle specific error", () => {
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

  it("throws AR reciprocal alias cycle specific error", () => {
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

  it("throws replacement graph cycle specific error", () => {
    const mutated = cloneVocabulary()
    const illustrator = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-illustrator"
    ) as unknown as {
      replacementMetadata: { reason: "alias-canonicalization"; canonicalId?: string } | null
    }
    const photoshop = mutated.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-photoshop"
    ) as unknown as {
      replacementMetadata: { reason: "alias-canonicalization"; canonicalId?: string } | null
    }
    illustrator.replacementMetadata = {
      reason: "alias-canonicalization",
      canonicalId: "tool.adobe-photoshop",
    }
    photoshop.replacementMetadata = {
      reason: "alias-canonicalization",
      canonicalId: "tool.adobe-illustrator",
    }
    expect(() =>
      validateReplacementGraph(allRecords(mutated), mutated.release.id)
    ).toThrow(/replacement graph cycle/)
  })

  it("throws alias-to-primary collision without cycle wording", () => {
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
    expect(() =>
      validateAliasPrimaryCollisions(allRecords(mutated), mutated.release.id)
    ).not.toThrow(/reciprocal alias cycle/)
  })

  it("proves English homonym completeness on candidate.2", () => {
    validateCrossRegistryHomonymCompleteness(cloneVocabulary())
  })

  it("proves Arabic homonym completeness on candidate.2", () => {
    validateCrossRegistryHomonymCompleteness(cloneVocabulary())
  })

  it("rejects embedded/global relationshipType mismatch", () => {
    const mutated = cloneVocabulary()
    const record = mutated.registries.skills.find(
      (entry) => entry.id === "skill.bookkeeping"
    )
    if (record?.crossRegistryRelationships[0]) {
      ;(record.crossRegistryRelationships[0] as { relationshipType: string }).relationshipType =
        "PLATFORM_AND_SPECIALIZATION"
    }
    expect(() => validateServiceVocabularyCurationCandidate(mutated)).toThrow(
      /relationshipType mismatch/
    )
  })
})
