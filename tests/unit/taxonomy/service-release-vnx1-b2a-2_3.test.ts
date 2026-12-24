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

import dispositionMapJson from "@/data/taxonomy/services/curation/b2a2-wave1-candidate1-add-disposition-map-2026-08-07.json"
import explicitRegistryJson from "@/data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json"
import sealManifestJson from "@/data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json"
import waveCandidate1Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07.json"
import waveCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2.json"
import waveCandidate3Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import vocabularyCandidate2Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import migrationCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import {
  B2A2_AGENT_AUDIT_MATRIX_SHAS,
  B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_ID,
  B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_SHA256,
  B2A2_EXPLICIT_DECISION_REGISTRY_SHA256,
  B2A2_TECHNICAL_CURATION_SEAL_MANIFEST_ID,
  B2A2_TECHNICAL_CURATION_SEAL_MANIFEST_SHA256,
  B2A2_WAVE1_CANDIDATE3_SHA256,
  B2A2TechnicalCurationSealValidationError,
  type B2A2Candidate1AddDispositionMap,
  type B2A2ExplicitDecisionRegistry,
  type B2A2TechnicalCurationSealManifest,
  validateCandidate1AddDispositionMap,
  validateRegistryCandidate3ExactBinding,
  validateTechnicalCurationSealManifest,
} from "@/lib/taxonomy/data/b2a2-wave1-technical-curation-seal"
import {
  B2A2_EXPLICIT_DECISION_REGISTRY_ID,
  B2A2_WAVE1_CANDIDATE1_SHA256,
  B2A2_WAVE1_CANDIDATE2_SHA256,
  B2A2_WAVE1_CANDIDATE2_RELEASE_ID,
  B2A2_WAVE1_CANDIDATE3_RELEASE_ID,
  B2A2_WAVE1_RELEASE_ID,
  type ServiceVocabularyDomainCurationWaveCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-domain-curation-types"
import {
  validateServiceVocabularyDomainCurationWaveCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-domain-curation-validation"
import {
  B2A_AUTHORITATIVE_CURATION_PAIR,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import { currentServiceTaxonomyReviewReleaseId } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import { resolveServiceTaxonomyReviewHistoryRelease } from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"

const waveCandidate1 =
  waveCandidate1Json as unknown as ServiceVocabularyDomainCurationWaveCandidate
const waveCandidate2 =
  waveCandidate2Json as unknown as ServiceVocabularyDomainCurationWaveCandidate
const waveCandidate3 =
  waveCandidate3Json as unknown as ServiceVocabularyDomainCurationWaveCandidate
const vocabularyCandidate2 =
  vocabularyCandidate2Json as ServiceVocabularyCurationCandidate
const migrationCandidate2 =
  migrationCandidate2Json as ServiceVocabularySourceMigrationCandidate
const explicitRegistry =
  explicitRegistryJson as unknown as B2A2ExplicitDecisionRegistry
const dispositionMap =
  dispositionMapJson as unknown as B2A2Candidate1AddDispositionMap
const sealManifest =
  sealManifestJson as unknown as B2A2TechnicalCurationSealManifest

const structureCandidate = resolveServiceTaxonomyReviewHistoryRelease(
  B2A_AUTHORITATIVE_CURATION_PAIR.structureCandidateId
).data

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function artifactSha256ByPath(): Record<string, string> {
  const entries: Record<string, string> = {}
  for (const [path, expected] of Object.entries(B2A2_AGENT_AUDIT_MATRIX_SHAS)) {
    entries[path] = sha256(path)
    expect(entries[path]).toBe(expected)
  }
  return entries
}

function expectSealError(fn: () => void): void {
  expect(fn).toThrow(B2A2TechnicalCurationSealValidationError)
}

const FORBIDDEN_TECHNICAL_SEAL_PATH_FRAGMENTS = [
  "lib/taxonomy/data/b2a2-wave1-technical-curation-seal.ts",
  "data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json",
  "data/taxonomy/services/curation/b2a2-wave1-candidate1-add-disposition-map-2026-08-07.json",
  "data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07.json",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2.json",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json",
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

const FORBIDDEN_DIRECT_REFERENCE_SUBSTRINGS = [
  "b2a2-wave1-technical-curation-seal",
  "b2a2-wave1-technical-curation-seal-manifest",
  "b2a2-wave1-candidate1-add-disposition-map",
  "b2a2-wave1-technical-explicit-decision-registry",
  "service-vocabulary-domain-curation-wave1-technical-candidate",
] as const

const RUNTIME_DIRECT_SCAN_DIRS = ["app", "components", "features"] as const

function matchesForbiddenTechnicalSealPath(filePath: string): boolean {
  const normalized = normalizePathForComparison(filePath)
  return FORBIDDEN_TECHNICAL_SEAL_PATH_FRAGMENTS.some((fragment) =>
    normalized.includes(fragment)
  )
}

function collectTypeScriptSourcesUnder(relativeRoot: string): string[] {
  const absoluteRoot = join(process.cwd(), relativeRoot)
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        files.push(full)
      }
    }
  }
  walk(absoluteRoot)
  return files
}

describe("VNX1-B2A.2.3 technical curation integrity-binding closeout", () => {
  it("pins immutable candidate.1, candidate.2, candidate.3, and registry SHAs unchanged", () => {
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_WAVE1_RELEASE_ID}.json`
      )
    ).toBe(B2A2_WAVE1_CANDIDATE1_SHA256)
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_WAVE1_CANDIDATE2_RELEASE_ID}.json`
      )
    ).toBe(B2A2_WAVE1_CANDIDATE2_SHA256)
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_WAVE1_CANDIDATE3_RELEASE_ID}.json`
      )
    ).toBe(B2A2_WAVE1_CANDIDATE3_SHA256)
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_EXPLICIT_DECISION_REGISTRY_ID}.json`
      )
    ).toBe(B2A2_EXPLICIT_DECISION_REGISTRY_SHA256)
  })

  it("pins disposition map and seal manifest identity and SHA", () => {
    expect(dispositionMap.id).toBe(B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_ID)
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_ID}.json`
      )
    ).toBe(B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_SHA256)
    expect(sealManifest.id).toBe(B2A2_TECHNICAL_CURATION_SEAL_MANIFEST_ID)
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_TECHNICAL_CURATION_SEAL_MANIFEST_ID}.json`
      )
    ).toBe(B2A2_TECHNICAL_CURATION_SEAL_MANIFEST_SHA256)
  })

  it("validates candidate.3 ↔ registry exact 222-row equality binding", () => {
    validateRegistryCandidate3ExactBinding(explicitRegistry, waveCandidate3)
  })

  it("rejects candidate.3 target drift against registry", () => {
    const mutated = JSON.parse(JSON.stringify(waveCandidate3))
    mutated.sourceDecisions[0] = {
      ...mutated.sourceDecisions[0],
      targetIds: ["tool.fabricated-target"],
    }
    expectSealError(() =>
      validateRegistryCandidate3ExactBinding(explicitRegistry, mutated)
    )
  })

  it("rejects candidate.3 evidenceReference drift against registry", () => {
    const mutated = JSON.parse(JSON.stringify(waveCandidate3))
    mutated.sourceDecisions[0] = {
      ...mutated.sourceDecisions[0],
      evidenceReference: "https://fabricated.example.com",
    }
    expectSealError(() =>
      validateRegistryCandidate3ExactBinding(explicitRegistry, mutated)
    )
  })

  it("rejects missing registry row", () => {
    const mutated = JSON.parse(JSON.stringify(explicitRegistry))
    mutated.decisions = mutated.decisions.slice(1)
    expectSealError(() =>
      validateRegistryCandidate3ExactBinding(mutated, waveCandidate3)
    )
  })

  it("rejects extra registry row", () => {
    const mutated = JSON.parse(JSON.stringify(explicitRegistry))
    mutated.decisions = [
      ...mutated.decisions,
      {
        ...mutated.decisions[0],
        sourceSkillId: "skill_fabricated-extra",
      },
    ]
    expectSealError(() =>
      validateRegistryCandidate3ExactBinding(mutated, waveCandidate3)
    )
  })

  it("validates 148-row ADD disposition map against candidate.1 and candidate.3 bytes", () => {
    validateCandidate1AddDispositionMap(
      dispositionMap,
      waveCandidate1,
      waveCandidate3
    )
  })

  it("requires exact 148 candidate.1 ADD target set with no duplicates", () => {
    expect(dispositionMap.entries).toHaveLength(148)
    const targetIds = dispositionMap.entries.map((entry) => entry.candidate1TargetId)
    expect(new Set(targetIds).size).toBe(148)
    const c1AddIds = waveCandidate1.targetOperations
      .filter((op) => op.operation === "ADD")
      .map((op) => op.targetId)
    expect(targetIds.sort()).toEqual(c1AddIds.sort())
  })

  it("enforces confirmed, corrected, removed, and deferred disposition rules", () => {
    const c3AddIds = new Set(
      waveCandidate3.targetOperations
        .filter((op) => op.operation === "ADD")
        .map((op) => op.targetId)
    )
    for (const entry of dispositionMap.entries) {
      switch (entry.disposition) {
        case "CONFIRMED_SAME_TARGET":
          expect(c3AddIds.has(entry.candidate1TargetId)).toBe(true)
          expect(entry.replacementTargetIds).toEqual([entry.candidate1TargetId])
          break
        case "CORRECTED_TO_TARGET":
          expect(c3AddIds.has(entry.candidate1TargetId)).toBe(false)
          expect(entry.replacementTargetIds.length).toBeGreaterThan(0)
          break
        case "REMOVED_NO_REPLACEMENT":
          expect(entry.replacementTargetIds).toHaveLength(0)
          break
        case "DEFERRED_WITH_SOURCE":
          expect(entry.replacementTargetIds).toHaveLength(0)
          break
      }
    }
  })

  it("requires every corrected replacement to exist and trace to source decisions", () => {
    const c3AddIds = new Set(
      waveCandidate3.targetOperations
        .filter((op) => op.operation === "ADD")
        .map((op) => op.targetId)
    )
    const byId = new Map(
      waveCandidate3.sourceDecisions.map((d) => [d.sourceSkillId, d])
    )
    for (const entry of dispositionMap.entries) {
      if (entry.disposition !== "CORRECTED_TO_TARGET") {
        continue
      }
      for (const replacementId of entry.replacementTargetIds) {
        expect(c3AddIds.has(replacementId)).toBe(true)
        const traced = entry.candidate1SourceDecisionIds.some((sourceSkillId) =>
          byId.get(sourceSkillId)?.targetIds.includes(replacementId)
        )
        expect(traced).toBe(true)
      }
    }
  })

  it("recalculates aggregate partition to exactly 148", () => {
    const partition =
      dispositionMap.summary.confirmedSameTarget +
      dispositionMap.summary.correctedToTarget +
      dispositionMap.summary.removedNoReplacement +
      dispositionMap.summary.deferredWithSource
    expect(partition).toBe(148)
    expect(dispositionMap.summary.entryCount).toBe(148)
    expect(dispositionMap.summary.confirmedSameTarget).toBe(125)
    expect(dispositionMap.summary.correctedToTarget).toBe(23)
    expect(dispositionMap.summary.removedNoReplacement).toBe(0)
    expect(dispositionMap.summary.deferredWithSource).toBe(0)
  })

  it("validates seal manifest pinned SHAs, task IDs, and row counts", () => {
    validateTechnicalCurationSealManifest(sealManifest, artifactSha256ByPath())
  })

  it("records exact agent audit task IDs and matrix SHAs", () => {
    const byScope = new Map(
      sealManifest.agentAudits.map((audit) => [audit.scope, audit])
    )
    expect(byScope.get("tools-software")?.taskId).toBe(
      "9e557a3c-cc76-433a-8d94-e49c2bdda72d"
    )
    expect(byScope.get("tools-software")?.rowCount).toBe(133)
    expect(byScope.get("platform")?.taskId).toBe(
      "97bf5a27-adb7-4ff0-862e-6ac58bdf92c2"
    )
    expect(byScope.get("platform")?.rowCount).toBe(41)
    expect(byScope.get("framework-runtime")?.taskId).toBe(
      "a4f43e16-0619-48c8-b007-6c18e21d7018"
    )
    expect(byScope.get("framework-runtime")?.rowCount).toBe(29)
    expect(byScope.get("languages-adversarial")?.taskId).toBe(
      "d8e0a14a-99e9-4525-9d51-616e68d4dfc5"
    )
    expect(byScope.get("languages-adversarial")?.rowCount).toBe(19)
  })

  it("keeps seal manifest non-runtime and non-bundle", () => {
    expect(sealManifest.ownerApproved).toBe(false)
    expect(sealManifest.runtimeActive).toBe(false)
    expect(sealManifest.publishReady).toBe(false)
    expect(sealManifest.bundleComponent).toBe(false)
  })

  it("keeps technical seal artifacts outside runtime import closures", () => {
    for (const entry of RUNTIME_IMPORT_CLOSURE_ROOTS) {
      const closure = collectImportClosure(entry)
      const matches = pathsMatching(closure, matchesForbiddenTechnicalSealPath)
      expect(matches, formatClosureViolations(closure, matches)).toEqual([])
    }
  })

  it("rejects direct runtime references to technical seal artifacts", () => {
    const runtimeSources = [
      join(process.cwd(), "proxy.ts"),
      ...RUNTIME_DIRECT_SCAN_DIRS.flatMap(collectTypeScriptSourcesUnder),
    ]
    for (const file of runtimeSources) {
      const source = readFileSync(file, "utf8")
      for (const needle of FORBIDDEN_DIRECT_REFERENCE_SUBSTRINGS) {
        expect(source, `${file} must not reference ${needle}`).not.toContain(
          needle
        )
      }
    }
  })

  it("keeps Services release bundle at four components with unchanged review pointers", () => {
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
    expect(bundleManifestJson.bundles.length).toBeGreaterThanOrEqual(1)
  })

  it("keeps B2A.2, B2A.2.1, and B2A.2.2 candidate validation passing", () => {
    validateServiceVocabularyDomainCurationWaveCandidate(
      waveCandidate1,
      vocabularyCandidate2,
      migrationCandidate2,
      structureCandidate
    )
    validateServiceVocabularyDomainCurationWaveCandidate(
      waveCandidate2,
      vocabularyCandidate2,
      migrationCandidate2,
      structureCandidate
    )
    validateServiceVocabularyDomainCurationWaveCandidate(
      waveCandidate3,
      vocabularyCandidate2,
      migrationCandidate2,
      structureCandidate
    )
  })
})
