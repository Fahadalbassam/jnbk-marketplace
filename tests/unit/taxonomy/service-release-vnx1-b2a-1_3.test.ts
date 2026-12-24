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
  validateAliasMultiTargetAliases,
  validateCrossRegistryAliasPolicy,
  validateCrossRegistryHomonymCompleteness,
  validateServiceVocabularyCurationCandidate,
  validateServiceVocabularyCurationEnvelope,
  validateServiceVocabularyMigrationEnvelope,
  validateVocabularyCurationAuthority,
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

function expectDomainError(fn: () => void): void {
  expect(fn).toThrow(ServiceVocabularyCurationValidationError)
  try {
    fn()
  } catch (error) {
    expect(error).not.toBeInstanceOf(TypeError)
  }
}

describe("VNX1-B2A.1.3 validator hygiene closeout", () => {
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

  describe("plain objects and own-property keys", () => {
    it("rejects class instances", () => {
      class FakeCandidate {}
      const instance = Object.assign(new FakeCandidate(), cloneVocabulary())
      expectDomainError(() =>
        validateServiceVocabularyCurationEnvelope(
          instance as unknown as ServiceVocabularyCurationCandidate
        )
      )
    })

    it("rejects Date objects", () => {
      expectDomainError(() =>
        validateServiceVocabularyCurationEnvelope(
          new Date() as unknown as ServiceVocabularyCurationCandidate
        )
      )
    })

    it("rejects Map objects", () => {
      expectDomainError(() =>
        validateServiceVocabularyCurationEnvelope(
          new Map() as unknown as ServiceVocabularyCurationCandidate
        )
      )
    })

    it("rejects required keys inherited from prototype", () => {
      const base = { schema: "inherited-only" }
      const mutated = Object.create(base) as ServiceVocabularyCurationCandidate
      Object.assign(mutated, cloneVocabulary())
      delete (mutated as unknown as Record<string, unknown>).schema
      expectDomainError(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate))
    })
  })

  describe("string array safety", () => {
    it("rejects non-string identityRules members", () => {
      const mutated = cloneVocabulary() as unknown as {
        identityRules: unknown[]
      }
      mutated.identityRules = [1]
      expectDomainError(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate))
    })

    it("rejects numeric targetIds members in migration rows", () => {
      const mutated = cloneMigration()
      ;(mutated.mappings[0] as unknown as { targetIds: unknown[] }).targetIds = [42]
      expectDomainError(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate))
    })
  })

  describe("registry-scoped alias policy", () => {
    it("rejects duplicate alias inside one registry", () => {
      const mutated = cloneVocabulary()
      const first = mutated.registries.skills.find(
        (record) => record.id === "skill.accounting"
      )
      const second = mutated.registries.skills.find(
        (record) => record.id === "skill.bookkeeping"
      )
      ;(first as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
        en: ["SharedSkillAlias"],
        ar: [],
      }
      ;(second as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
        en: ["SharedSkillAlias"],
        ar: [],
      }
      expect(() =>
        validateAliasMultiTargetAliases(allRecords(mutated), mutated.release.id)
      ).toThrow(/multiple canonical IDs in skills/)
    })

    it("rejects same alias across unrelated registries without relationship", () => {
      const mutated = cloneVocabulary()
      const skill = mutated.registries.skills.find(
        (record) => record.id === "skill.accounting"
      )
      const tool = mutated.registries.toolsSoftware.find(
        (record) => record.id === "tool.adobe-photoshop"
      )
      ;(skill as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
        en: ["CrossLayerAlias"],
        ar: [],
      }
      ;(tool as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
        en: ["CrossLayerAlias"],
        ar: [],
      }
      expect(() =>
        validateCrossRegistryAliasPolicy(
          allRecords(mutated),
          mutated.crossRegistryRelationships,
          mutated.release.id
        )
      ).toThrow(/cross-registry shared alias requires global relationship/)
    })

    it("accepts same alias across related registries with exact relationship", () => {
      const mutated = cloneVocabulary()
      const skill = mutated.registries.skills.find(
        (record) => record.id === "skill.bookkeeping"
      )
      const specialization = mutated.registries.specializations.find(
        (record) => record.id === "specialization.bookkeeping"
      )
      ;(skill as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
        en: ["Ledger Alias"],
        ar: [],
      }
      ;(specialization as unknown as { aliases: { en: string[]; ar: string[] } }).aliases = {
        en: ["Ledger Alias"],
        ar: [],
      }
      validateCrossRegistryAliasPolicy(
        allRecords(mutated),
        mutated.crossRegistryRelationships,
        mutated.release.id
      )
    })
  })

  describe("authority pair negative proofs", () => {
    const authorityArgs = () => ({
      vocabulary: cloneVocabulary(),
      migration: cloneMigration(),
      legacy,
      legacySha256: B2A_AUTHORITATIVE_CURATION_PAIR.legacySha256,
      structureCandidate,
      authority: { ...B2A_AUTHORITATIVE_CURATION_PAIR },
    })

    it("rejects vocabulary ID mismatch via pinned wrapper", () => {
      const args = authorityArgs();
      (args.vocabulary as unknown as { release: { id: string } }).release.id = "wrong-vocabulary-id"
      expect(() =>
        validateVocabularyCurationAuthorityPinned(
          args.vocabulary,
          args.migration,
          args.legacy,
          args.legacySha256,
          args.structureCandidate,
          args.authority
        )
      ).toThrow(/vocabulary candidate ID mismatch/)
    })

    it("rejects vocabulary version mismatch via trusted wrapper", () => {
      const vocabulary = cloneVocabulary();
      (vocabulary as unknown as { release: { version: string } }).release.version = "0.0.0-wrong"
      expect(() =>
        validateVocabularyCurationAuthority(
          vocabulary,
          migrationCandidate2,
          legacy,
          B2A_AUTHORITATIVE_CURATION_PAIR.legacySha256,
          structureCandidate
        )
      ).toThrow(/vocabulary candidate version mismatch/)
    })

    it("rejects migration ID mismatch", () => {
      const args = authorityArgs();
      (args.migration as unknown as { release: { id: string } }).release.id = "wrong-migration-id"
      expect(() =>
        validateVocabularyCurationAuthorityPinned(
          args.vocabulary,
          args.migration,
          args.legacy,
          args.legacySha256,
          args.structureCandidate,
          args.authority
        )
      ).toThrow(/migration candidate ID mismatch/)
    })

    it("rejects migration version mismatch", () => {
      const migration = cloneMigration();
      (migration as unknown as { release: { version: string } }).release.version = "0.0.0-wrong"
      expect(() =>
        validateVocabularyCurationAuthority(
          vocabularyCandidate2,
          migration,
          legacy,
          B2A_AUTHORITATIVE_CURATION_PAIR.legacySha256,
          structureCandidate
        )
      ).toThrow(/migration candidate version mismatch/)
    })

    it("rejects structure candidate ID mismatch", () => {
      const args = authorityArgs();
      (args.migration as unknown as { structureCandidateId: string }).structureCandidateId = "wrong-structure-id"
      expect(() =>
        validateVocabularyCurationAuthorityPinned(
          args.vocabulary,
          args.migration,
          args.legacy,
          args.legacySha256,
          args.structureCandidate,
          args.authority
        )
      ).toThrow(/structureCandidateId mismatch/)
    })

    it("rejects migration vocabularyCandidateId mismatch", () => {
      const migration = cloneMigration();
      (migration as unknown as { vocabularyCandidateId: string }).vocabularyCandidateId = "wrong-bound-vocabulary-id"
      expect(() =>
        validateVocabularyCurationAuthority(
          vocabularyCandidate2,
          migration,
          legacy,
          B2A_AUTHORITATIVE_CURATION_PAIR.legacySha256,
          structureCandidate
        )
      ).toThrow(/vocabularyCandidateId mismatch/)
    })

    it("rejects legacy release ID mismatch", () => {
      const args = authorityArgs()
      const badLegacy = {
        release: { id: "wrong-legacy-id" },
        skills: legacy.skills,
      }
      expect(() =>
        validateVocabularyCurationAuthorityPinned(
          args.vocabulary,
          args.migration,
          badLegacy,
          args.legacySha256,
          args.structureCandidate,
          args.authority
        )
      ).toThrow(/legacy release ID mismatch/)
    })

    it("rejects legacy SHA-256 mismatch", () => {
      expect(() =>
        validateVocabularyCurationAuthority(
          vocabularyCandidate2,
          migrationCandidate2,
          legacy,
          "0000000000000000000000000000000000000000000000000000000000000000",
          structureCandidate
        )
      ).toThrow(/legacy SHA-256 mismatch/)
    })
  })

  describe("bilingual homonym negative proofs", () => {
    it("rejects missing English homonym relationship", () => {
      const mutated = cloneVocabulary();
      (mutated as unknown as { crossRegistryRelationships: typeof mutated.crossRegistryRelationships }).crossRegistryRelationships = mutated.crossRegistryRelationships.filter(
        (relationship) => relationship.conceptKey !== "bookkeeping"
      )
      expect(() => validateCrossRegistryHomonymCompleteness(mutated)).toThrow(
        /missing cross-registry homonym relationship for EN label/
      )
    })

    it("rejects missing Arabic homonym relationship without EN collision", () => {
      const mutated = cloneVocabulary()
      const skill = mutated.registries.skills.find(
        (record) => record.id === "skill.bookkeeping"
      )
      const specialization = mutated.registries.specializations.find(
        (record) => record.id === "specialization.bookkeeping"
      )
      if (skill && specialization) {
        (skill as unknown as { labels: { en: string; ar: string } }).labels.ar = "مسك دفاتر مخصص";
        (specialization as unknown as { labels: { en: string; ar: string } }).labels.ar = "مسك دفاتر مخصص";
        (skill as unknown as { labels: { en: string; ar: string } }).labels.en = "Custom Ledger EN Only";
        (specialization as unknown as { labels: { en: string; ar: string } }).labels.en = "Different EN Label";
      }
      ;(mutated as unknown as { crossRegistryRelationships: typeof mutated.crossRegistryRelationships }).crossRegistryRelationships = mutated.crossRegistryRelationships.filter(
        (relationship) => relationship.conceptKey !== "bookkeeping"
      )
      expect(() => validateCrossRegistryHomonymCompleteness(mutated)).toThrow(
        /missing cross-registry homonym relationship for AR label/
      )
    })

    it("rejects incomplete homonym membership", () => {
      const mutated = cloneVocabulary()
      const global = mutated.crossRegistryRelationships.find(
        (relationship) => relationship.conceptKey === "bookkeeping"
      )
      if (global) {
        (global as unknown as { memberIds: string[] }).memberIds = ["skill.bookkeeping"]
      }
      expect(() => validateCrossRegistryHomonymCompleteness(mutated)).toThrow(
        /embedded\/global homonym membership mismatch|needs 2\+ members/
      )
    })

    it("rejects unrelated extra homonym member", () => {
      const mutated = cloneVocabulary()
      const global = mutated.crossRegistryRelationships.find(
        (relationship) => relationship.conceptKey === "bookkeeping"
      )
      if (global) {
        (global as unknown as { memberIds: string[] }).memberIds = [
          "skill.bookkeeping",
          "specialization.bookkeeping",
          "skill.accounting",
        ]
      }
      expect(() => validateCrossRegistryHomonymCompleteness(mutated)).toThrow(
        /membership mismatch|duplicate cross-registry member set|missing cross-registry homonym relationship/
      )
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

  describe("TypeError-proof malformed input matrix", () => {
    it("rejects null identityRules with domain error", () => {
      const mutated = cloneVocabulary() as unknown as { identityRules: null }
      mutated.identityRules = null
      expectDomainError(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate))
    })

    it("rejects null mappings with domain error", () => {
      const mutated = cloneMigration() as unknown as { mappings: null }
      mutated.mappings = null
      expectDomainError(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate))
    })

    it("rejects non-array registries layer with domain error", () => {
      const mutated = cloneVocabulary() as unknown as {
        registries: { skills: number }
      }
      mutated.registries.skills = 1 as unknown as never
      expectDomainError(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate))
    })

    it("rejects non-string applicableCategoryKeys member", () => {
      const mutated = cloneVocabulary()
      const record = mutated.registries.skills[0] as unknown as {
        applicableCategoryKeys: unknown[]
      }
      record.applicableCategoryKeys = [false]
      expectDomainError(() => validateServiceVocabularyCurationEnvelope(mutated as unknown as ServiceVocabularyCurationCandidate))
    })

    it("rejects non-string categoryApplicability member", () => {
      const mutated = cloneMigration()
      ;(mutated.mappings[0] as unknown as { categoryApplicability: unknown[] }).categoryApplicability =
        [null]
      expectDomainError(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate))
    })

    it("rejects non-array arabicLabelCollisions", () => {
      const mutated = cloneMigration() as unknown as { arabicLabelCollisions: null }
      mutated.arabicLabelCollisions = null
      expectDomainError(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate))
    })

    it("rejects non-string Arabic collision skillIds member", () => {
      const mutated = cloneMigration()
      ;(mutated.arabicLabelCollisions[0] as unknown as { skillIds: unknown[] }).skillIds = [1]
      expectDomainError(() => validateServiceVocabularyMigrationEnvelope(mutated as unknown as ServiceVocabularySourceMigrationCandidate))
    })
  })
})
