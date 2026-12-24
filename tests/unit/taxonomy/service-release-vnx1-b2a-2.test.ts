import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import waveCandidateJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07.json"
import vocabularyCandidate2Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import migrationCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import {
  B2A2_TECHNICAL_SCOPE_DIGEST_SHA256,
  B2A2_WAVE1_RELEASE_ID,
  type ServiceVocabularyDomainCurationWaveCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-domain-curation-types"
import {
  ServiceVocabularyDomainCurationValidationError,
  validateOverlayAliasIntegrity,
  validateServiceVocabularyDomainCurationEnvelope,
  validateServiceVocabularyDomainCurationWaveCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-domain-curation-validation"
import {
  B2A_AUTHORITATIVE_CURATION_PAIR,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularySourceMigrationCandidate,
  type ServiceVocabularySourceType,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import {
  currentServiceTaxonomyReviewReleaseId,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import { readdirSync, readFileSync as readSourceFile } from "node:fs"
import { join } from "node:path"
import {
  resolveServiceTaxonomyReviewHistoryRelease,
} from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"
import {
  collectImportClosure,
  formatClosureViolations,
  pathsMatching,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"

const VOCABULARY2_SHA =
  "ba7a3ba9e784de386b79157851b4585a5c91e29a2d21935289634efd62ad8b61"
const MIGRATION2_SHA =
  "5bbd35a90ce22699d8a49e5638383e5175fdb55598d80b300e5069364e0be25a"
const WAVE_SHA =
  "4580301b9f40040570bb19b1b2e70e8f464adf3ea02d21b1090c7facb50bdd6f"

function cloneWave(): {
  sourceDecisions: ServiceVocabularyDomainCurationWaveCandidate["sourceDecisions"][number][]
  targetOperations: ServiceVocabularyDomainCurationWaveCandidate["targetOperations"][number][]
} & Omit<
  ServiceVocabularyDomainCurationWaveCandidate,
  "sourceDecisions" | "targetOperations"
> {
  return JSON.parse(JSON.stringify(waveCandidate))
}

const waveCandidate = waveCandidateJson as unknown as ServiceVocabularyDomainCurationWaveCandidate
const vocabularyCandidate2 =
  vocabularyCandidate2Json as ServiceVocabularyCurationCandidate
const migrationCandidate2 =
  migrationCandidate2Json as ServiceVocabularySourceMigrationCandidate

const TECH_TYPES = new Set<ServiceVocabularySourceType>([
  "tool",
  "platform",
  "framework",
  "language",
  "runtime",
])

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function expectDomainError(fn: () => void): void {
  expect(fn).toThrow(ServiceVocabularyDomainCurationValidationError)
}

describe("VNX1-B2A.2 technical vocabulary domain curation wave 1", () => {
  const structureCandidate = resolveServiceTaxonomyReviewHistoryRelease(
    B2A_AUTHORITATIVE_CURATION_PAIR.structureCandidateId
  ).data

  it("pins base B1/B2A artifact SHAs unchanged", () => {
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

  it("pins wave overlay artifact bytes and release metadata", () => {
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_WAVE1_RELEASE_ID}.json`
      )
    ).toBe(WAVE_SHA)
    expect(waveCandidate.release.id).toBe(B2A2_WAVE1_RELEASE_ID)
    expect(waveCandidate.release.version).toBe("0.1.0-candidate.1")
    expect(waveCandidate.release.runtimeActive).toBe(false)
    expect(waveCandidate.release.ownerApproved).toBe(false)
    expect(waveCandidate.release.publishReady).toBe(false)
  })

  it("derives and pins the 222-source technical scope digest", () => {
    const technicalIds = migrationCandidate2.mappings
      .filter((row) => TECH_TYPES.has(row.sourceType))
      .map((row) => row.sourceSkillId)
      .sort((left, right) => left.localeCompare(right))
    expect(technicalIds).toHaveLength(222)
    expect(waveCandidate.scope.sourceSkillCount).toBe(222)
    expect(waveCandidate.scope.sourceTypeCounts).toEqual({
      tool: 133,
      platform: 41,
      framework: 28,
      language: 19,
      runtime: 1,
    })
    const digest = createHash("sha256")
      .update(technicalIds.join("\n"), "utf8")
      .digest("hex")
    expect(digest).toBe(B2A2_TECHNICAL_SCOPE_DIGEST_SHA256)
    expect(waveCandidate.scope.sourceScopeDigestSha256).toBe(
      B2A2_TECHNICAL_SCOPE_DIGEST_SHA256
    )
  })

  it("validates envelope, authority binding, and recalculated summary", () => {
    validateServiceVocabularyDomainCurationEnvelope(waveCandidate)
    validateServiceVocabularyDomainCurationWaveCandidate(
      waveCandidate,
      vocabularyCandidate2,
      migrationCandidate2,
      structureCandidate
    )
    expect(waveCandidate.summary.resolvedCandidateCount).toBe(221)
    expect(waveCandidate.summary.deferredEditorialCount).toBe(1)
    expect(waveCandidate.summary.targetAddCount).toBe(148)
    expect(waveCandidate.summary.relationshipOperationCount).toBe(2)
    expect(waveCandidate.summary.publishReadyCount).toBe(0)
  })

  it("covers every scoped source exactly once with no fabricated IDs", () => {
    const migrationTechnicalIds = new Set(
      migrationCandidate2.mappings
        .filter((row) => TECH_TYPES.has(row.sourceType))
        .map((row) => row.sourceSkillId)
    )
    const decisionIds = waveCandidate.sourceDecisions.map(
      (decision) => decision.sourceSkillId
    )
    expect(new Set(decisionIds).size).toBe(222)
    for (const sourceSkillId of decisionIds) {
      expect(migrationTechnicalIds.has(sourceSkillId)).toBe(true)
    }
    for (const sourceSkillId of waveCandidate.scope.sourceSkillIds) {
      expect(decisionIds).toContain(sourceSkillId)
    }
  })

  it("keeps programming-language records out of naturalLanguages and defers DAX editorially", () => {
    const languageDecisions = waveCandidate.sourceDecisions.filter(
      (decision) => decision.legacySourceType === "language"
    )
    expect(languageDecisions).toHaveLength(19)
    for (const decision of languageDecisions) {
      if (decision.decisionStatus === "RESOLVED_CANDIDATE") {
        expect(decision.targetRegistry).toBe("programmingLanguages")
      }
    }
    const dax = waveCandidate.sourceDecisions.find(
      (decision) => decision.sourceSkillId === "skill_dax"
    )
    expect(dax?.decisionStatus).toBe("DEFERRED_EDITORIAL")
    expect(dax?.proposedAction).toBe("REVIEW_REQUIRED")
    expect(waveCandidate.unresolvedEditorialQueue).toEqual([
      {
        sourceSkillId: "skill_dax",
        reasonCode: "ANALYTICS_EXPRESSION_LANGUAGE_AMBIGUITY",
        rationale:
          "DAX spans Power BI analytics expressions and SQL-like semantics; defer until owner confirms programming-language vs specialization treatment.",
        nativeReviewRequired: true,
      },
    ])
  })

  it("records explicit runtime disposition without a thirteenth registry", () => {
    const node = waveCandidate.sourceDecisions.find(
      (decision) => decision.sourceSkillId === "skill_node-js"
    )
    expect(node?.legacySourceType).toBe("runtime")
    expect(node?.targetRegistry).toBe("frameworksSdks")
    expect(node?.targetIds).toEqual(["framework.nodejs"])
    expect(node?.decisionStatus).toBe("RESOLVED_CANDIDATE")
  })

  it("preserves Illustrator alias canonicalization regression", () => {
    const illustrator = vocabularyCandidate2.registries.toolsSoftware.find(
      (record) => record.id === "tool.adobe-illustrator"
    )
    expect(illustrator?.replacementMetadata?.retiredProposalId).toBe(
      "tool.illustrator"
    )
    expect(illustrator?.aliases.en).toContain("Illustrator")
    const illustratorDecision = waveCandidate.sourceDecisions.find(
      (decision) => decision.sourceSkillId === "skill_adobe-illustrator"
    )
    expect(illustratorDecision?.targetIds).toEqual(["tool.adobe-illustrator"])
  })

  it("simulates overlay alias integrity without alias cycles", () => {
    validateOverlayAliasIntegrity(vocabularyCandidate2, waveCandidate)
  })

  it("rejects RESOLVED_CANDIDATE rows that still use REVIEW_REQUIRED", () => {
    const invalid = cloneWave()
    invalid.sourceDecisions[0] = {
      ...invalid.sourceDecisions[0],
      decisionStatus: "RESOLVED_CANDIDATE",
      proposedAction: "REVIEW_REQUIRED",
      targetIds: [],
    }
    expectDomainError(() =>
      validateServiceVocabularyDomainCurationWaveCandidate(
        invalid as ServiceVocabularyDomainCurationWaveCandidate,
        vocabularyCandidate2,
        migrationCandidate2,
        structureCandidate
      )
    )
  })

  it("rejects conflicting duplicate ADD target operations", () => {
    const invalid = cloneWave()
    invalid.targetOperations = [
      ...invalid.targetOperations,
      {
        ...invalid.targetOperations[0],
      },
    ]
    expectDomainError(() =>
      validateServiceVocabularyDomainCurationWaveCandidate(
        invalid as ServiceVocabularyDomainCurationWaveCandidate,
        vocabularyCandidate2,
        migrationCandidate2,
        structureCandidate
      )
    )
  })

  it("does not move review/published pointers or alter the four-component bundle", () => {
    expect(currentServiceTaxonomyReviewReleaseId).toBe(
      "service-taxonomy-legacy-core-candidate-2026-07-30"
    )
    expect(currentServiceReleaseReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    const bundle = resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    )
    expect(bundle.data.components.taxonomy.id).toBe(
      "service-taxonomy-legacy-core-candidate-2026-07-30"
    )
    expect(Object.keys(bundle.data.components)).toHaveLength(4)
    expect(bundleManifestJson.bundles.at(-1)?.id).toBe(
      "service-release-bundle-published-vnext-2026-08-17"
    )
    expect(bundleManifestJson.currentReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
  })

  it("forbids curation JSON runtime imports under lib/taxonomy", () => {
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
    for (const file of files) {
      const source = readSourceFile(file, "utf8")
      expect(source).not.toMatch(/data\/taxonomy\/services\/curation/)
      expect(source).not.toMatch(/@\/data\/taxonomy\/services\/curation/)
    }
  })

  it("keeps wave overlay outside app and public feature import closures", () => {
    for (const entry of [
      "app/[locale]/(public)/services/page.tsx",
      "features/discovery-browse/browse-adapter-utils.ts",
      "lib/taxonomy/index.ts",
    ]) {
      const closure = collectImportClosure(entry)
      const matches = pathsMatching(closure, (filePath) =>
        filePath.includes("domain-curation-wave1-technical")
      )
      expect(matches, formatClosureViolations(closure, matches)).toEqual([])
    }
  })
})
