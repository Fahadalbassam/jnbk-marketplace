import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import waveCandidate1Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07.json"
import waveCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2.json"
import vocabularyCandidate2Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import migrationCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import {
  B2A2_TECHNICAL_SCOPE_DIGEST_SHA256,
  B2A2_WAVE1_CANDIDATE1_SHA256,
  B2A2_WAVE1_CANDIDATE2_RELEASE_ID,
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
import { currentServiceTaxonomyReviewReleaseId } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import { readdirSync, readFileSync as readSourceFile } from "node:fs"
import { join } from "node:path"
import { resolveServiceTaxonomyReviewHistoryRelease } from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"
import {
  collectImportClosure,
  formatClosureViolations,
  pathsMatching,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"

const VOCABULARY2_SHA =
  "ba7a3ba9e784de386b79157851b4585a5c91e29a2d21935289634efd62ad8b61"
const MIGRATION2_SHA =
  "5bbd35a90ce22699d8a49e5638383e5175fdb55598d80b300e5069364e0be25a"
const WAVE_CANDIDATE2_SHA =
  "55a4213687ad336c9145cee5dd51c1c3240f732db0fd74e0891db66158359c39"

const waveCandidate1 =
  waveCandidate1Json as unknown as ServiceVocabularyDomainCurationWaveCandidate
const waveCandidate2 =
  waveCandidate2Json as unknown as ServiceVocabularyDomainCurationWaveCandidate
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

type MutableWave2 = {
  sourceDecisions: ServiceVocabularyDomainCurationWaveCandidate["sourceDecisions"][number][]
  targetOperations: ServiceVocabularyDomainCurationWaveCandidate["targetOperations"][number][]
  relationshipOperations: ServiceVocabularyDomainCurationWaveCandidate["relationshipOperations"][number][]
} & Omit<
  ServiceVocabularyDomainCurationWaveCandidate,
  "sourceDecisions" | "targetOperations" | "relationshipOperations"
>

function cloneWave2(): MutableWave2 {
  return JSON.parse(JSON.stringify(waveCandidate2))
}

function expectDomainError(fn: () => void): void {
  expect(fn).toThrow(ServiceVocabularyDomainCurationValidationError)
}

describe("VNX1-B2A.2.1 technical vocabulary domain curation substantiation", () => {
  const structureCandidate = resolveServiceTaxonomyReviewHistoryRelease(
    B2A_AUTHORITATIVE_CURATION_PAIR.structureCandidateId
  ).data

  it("pins candidate.1 SHA immutable and candidate.2 release metadata", () => {
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_WAVE1_RELEASE_ID}.json`
      )
    ).toBe(B2A2_WAVE1_CANDIDATE1_SHA256)
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_WAVE1_CANDIDATE2_RELEASE_ID}.json`
      )
    ).toBe(WAVE_CANDIDATE2_SHA)
    expect(waveCandidate2.release.id).toBe(B2A2_WAVE1_CANDIDATE2_RELEASE_ID)
    expect(waveCandidate2.release.version).toBe("0.1.0-candidate.2")
    expect(waveCandidate2.predecessorWaveCandidateId).toBe(B2A2_WAVE1_RELEASE_ID)
  })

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

  it("validates candidate.2 envelope, authority binding, and recalculated summary", () => {
    validateServiceVocabularyDomainCurationEnvelope(waveCandidate2)
    validateServiceVocabularyDomainCurationWaveCandidate(
      waveCandidate2,
      vocabularyCandidate2,
      migrationCandidate2,
      structureCandidate
    )
    expect(waveCandidate2.scope.sourceSkillCount).toBe(222)
    expect(waveCandidate2.summary.resolvedCandidateCount).toBe(218)
    expect(waveCandidate2.summary.deferredEditorialCount).toBe(4)
    expect(waveCandidate2.summary.confidenceCounts.HIGH).toBe(181)
    expect(waveCandidate2.summary.confidenceCounts.MEDIUM).toBe(37)
    expect(waveCandidate2.summary.relationshipOperationCount).toBe(0)
  })

  it("covers every scoped source exactly once with per-source evidence", () => {
    const migrationTechnicalIds = new Set(
      migrationCandidate2.mappings
        .filter((row) => TECH_TYPES.has(row.sourceType))
        .map((row) => row.sourceSkillId)
    )
    const decisionIds = waveCandidate2.sourceDecisions.map(
      (decision) => decision.sourceSkillId
    )
    expect(new Set(decisionIds).size).toBe(222)
    for (const sourceSkillId of decisionIds) {
      expect(migrationTechnicalIds.has(sourceSkillId)).toBe(true)
    }
    for (const decision of waveCandidate2.sourceDecisions) {
      expect(decision.evidenceKind).toBeDefined()
      expect(decision.evidenceReference).toBeTruthy()
      expect(decision.curationEvidenceClassification).toBeTruthy()
      expect(decision.curationEvidenceClassification).not.toBe("legacy-type-derived")
    }
    const digest = createHash("sha256")
      .update([...decisionIds].sort((a, b) => a.localeCompare(b)).join("\n"), "utf8")
      .digest("hex")
    expect(digest).toBe(B2A2_TECHNICAL_SCOPE_DIGEST_SHA256)
  })

  it("defers Node.js, HTML, CSS, and DAX with explicit editorial queue", () => {
    const deferredIds = waveCandidate2.unresolvedEditorialQueue.map(
      (item) => item.sourceSkillId
    )
    expect(deferredIds.sort()).toEqual([
      "skill_css",
      "skill_dax",
      "skill_html",
      "skill_node-js",
    ])
    const node = waveCandidate2.sourceDecisions.find(
      (d) => d.sourceSkillId === "skill_node-js"
    )
    expect(node?.decisionStatus).toBe("DEFERRED_EDITORIAL")
    expect(node?.reasonCode).toBe("RUNTIME_REGISTRY_POLICY_UNAVAILABLE")
    const html = waveCandidate2.sourceDecisions.find(
      (d) => d.sourceSkillId === "skill_html"
    )
    const css = waveCandidate2.sourceDecisions.find(
      (d) => d.sourceSkillId === "skill_css"
    )
    expect(html?.decisionStatus).toBe("DEFERRED_EDITORIAL")
    expect(css?.decisionStatus).toBe("DEFERRED_EDITORIAL")
  })

  it("reclassifies database engines to toolsSoftware", () => {
    for (const sourceSkillId of [
      "skill_mongodb",
      "skill_mysql",
      "skill_postgresql",
      "skill_redis",
    ]) {
      const decision = waveCandidate2.sourceDecisions.find(
        (d) => d.sourceSkillId === sourceSkillId
      )
      expect(decision?.targetRegistry).toBe("toolsSoftware")
      expect(decision?.targetIds[0]?.startsWith("tool.")).toBe(true)
    }
  })

  it("uses distinct merge rationales for Maya and Jupyter", () => {
    const maya = waveCandidate2.sourceDecisions.find(
      (d) => d.sourceSkillId === "skill_maya"
    )
    const jupyter = waveCandidate2.sourceDecisions.find(
      (d) => d.sourceSkillId === "skill_jupyter-notebook"
    )
    expect(maya?.proposedAction).toBe("MERGE")
    expect(jupyter?.proposedAction).toBe("MERGE")
    expect(maya?.rationale.toLowerCase()).toContain("maya")
    expect(jupyter?.rationale.toLowerCase()).not.toContain("maya")
    expect(jupyter?.rationale.toLowerCase()).toContain("jupyter")
  })

  it("accounts for all 148 candidate.1 ADD operations", () => {
    const accounting = waveCandidate2.summary.candidate1AddAccounting
    expect(accounting).toBeDefined()
    expect(accounting?.candidate1AddCount).toBe(148)
    expect(
      (accounting?.confirmed ?? 0) +
        (accounting?.removed ?? 0)
    ).toBe(148)
  })

  it("rejects candidate.1 one-member Maya LANGUAGE_AND_TOOL relationship shape", () => {
    expect(waveCandidate1.relationshipOperations).toHaveLength(2)
    const mayaRelation = waveCandidate1.relationshipOperations.find(
      (op) => op.conceptKey === "maya-3d"
    )
    expect(mayaRelation?.memberIds).toHaveLength(1)
    const invalid = cloneWave2()
    invalid.relationshipOperations = [
      {
        conceptKey: "maya-3d",
        memberIds: ["tool.autodesk-maya"],
        relationshipType: "LANGUAGE_AND_TOOL",
        reason: "invalid one-member relationship",
        sourceEvidence: "test",
        sourceDecisionIds: ["skill_maya"],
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

  it("rejects wrong LANGUAGE_AND_TOOL membership between two tools", () => {
    const invalid = cloneWave2()
    invalid.relationshipOperations = [
      {
        conceptKey: "swagger-openapi",
        memberIds: ["tool.swagger", "tool.swagger-ui"],
        relationshipType: "LANGUAGE_AND_TOOL",
        reason: "two tools cannot use LANGUAGE_AND_TOOL",
        sourceEvidence: "test",
        sourceDecisionIds: ["skill_swagger", "skill_swagger-ui"],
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

  it("rejects duplicate relationship members and unknown targets", () => {
    const duplicateMember = cloneWave2()
    duplicateMember.relationshipOperations = [
      {
        conceptKey: "dup-member",
        memberIds: ["tool.docker", "tool.docker"],
        relationshipType: "CAPABILITY_AND_SPECIALIZATION",
        reason: "duplicate member",
        sourceEvidence: "test",
        sourceDecisionIds: ["skill_docker"],
      },
    ]
    expectDomainError(() =>
      validateServiceVocabularyDomainCurationWaveCandidate(
        duplicateMember,
        vocabularyCandidate2,
        migrationCandidate2,
        structureCandidate
      )
    )

    const unknownTarget = cloneWave2()
    unknownTarget.relationshipOperations = [
      {
        conceptKey: "unknown-target",
        memberIds: ["tool.missing-target", "tool.docker"],
        relationshipType: "CAPABILITY_AND_SPECIALIZATION",
        reason: "unknown member",
        sourceEvidence: "test",
        sourceDecisionIds: ["skill_docker"],
      },
    ]
    expectDomainError(() =>
      validateServiceVocabularyDomainCurationWaveCandidate(
        unknownTarget,
        vocabularyCandidate2,
        migrationCandidate2,
        structureCandidate
      )
    )
  })

  it("rejects duplicate relationship concept keys", () => {
    const invalid = cloneWave2()
    invalid.relationshipOperations = [
      {
        conceptKey: "dup-concept",
        memberIds: ["programming-language.python", "tool.matplotlib"],
        relationshipType: "LANGUAGE_AND_TOOL",
        reason: "first",
        sourceEvidence: "test",
        sourceDecisionIds: ["skill_python"],
      },
      {
        conceptKey: "dup-concept",
        memberIds: ["programming-language.java", "tool.jmeter"],
        relationshipType: "LANGUAGE_AND_TOOL",
        reason: "second",
        sourceEvidence: "test",
        sourceDecisionIds: ["skill_java"],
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

  it("validates merge ADD sourceDecisionIds are exact and unique", () => {
    const jupyterAdd = waveCandidate2.targetOperations.find(
      (op) => op.operation === "ADD" && op.targetId === "tool.jupyter"
    )
    expect([...jupyterAdd!.sourceDecisionIds].sort()).toEqual([
      "skill_jupyter",
      "skill_jupyter-notebook",
    ])
    const invalid = cloneWave2()
    const add = invalid.targetOperations.find(
      (op) => op.operation === "ADD" && op.targetId === "tool.jupyter"
    ) as { operation: "ADD"; sourceDecisionIds: string[] } | undefined
    if (add) {
      add.sourceDecisionIds = ["skill_jupyter", "skill_jupyter"]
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

  it("simulates overlay alias integrity for candidate.2", () => {
    validateOverlayAliasIntegrity(vocabularyCandidate2, waveCandidate2)
  })

  it("does not move review/published pointers or alter the four-component bundle", () => {
    expect(currentServiceTaxonomyReviewReleaseId).toBe(
      "service-taxonomy-legacy-core-candidate-2026-07-30"
    )
    expect(currentServiceReleaseReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    const bundle = resolveServiceReleaseBundle(currentServiceReleaseReviewBundleId)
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
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) {
          walk(full)
        } else if (/\.(ts|tsx|mjs)$/.test(entry.name)) {
          const source = readSourceFile(full, "utf8")
          expect(source).not.toMatch(/data\/taxonomy\/services\/curation/)
          expect(source).not.toMatch(/@\/data\/taxonomy\/services\/curation/)
        }
      }
    }
    walk(root)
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
