import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import explicitRegistryJson from "@/data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json"
import waveCandidate1Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07.json"
import waveCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2.json"
import waveCandidate3Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import vocabularyCandidate2Json from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import migrationCandidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import {
  validateOfficialSourceReference,
} from "@/lib/taxonomy/data/b2a2-wave1-technical-evidence-policy"
import {
  B2A2_EXPLICIT_DECISION_REGISTRY_ID,
  B2A2_TECHNICAL_SCOPE_DIGEST_SHA256,
  B2A2_WAVE1_CANDIDATE1_SHA256,
  B2A2_WAVE1_CANDIDATE2_RELEASE_ID,
  B2A2_WAVE1_CANDIDATE2_SHA256,
  B2A2_WAVE1_CANDIDATE3_RELEASE_ID,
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
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import { currentServiceTaxonomyReviewReleaseId } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import { resolveServiceTaxonomyReviewHistoryRelease } from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"

const WAVE_CANDIDATE3_SHA =
  "d7eeda5840412950cb0996487bb73e199dd4161ff9c514a3de3ab42c0878c311"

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

const MANDATORY_RECHECK = [
  "skill_acf",
  "skill_airflow",
  "skill_bcrypt",
  "skill_kafka",
  "skill_rabbitmq",
  "skill_docker",
  "skill_docker-compose",
  "skill_kubernetes",
  "skill_nginx",
  "skill_auth0",
  "skill_firebase",
  "skill_supabase",
  "skill_cloudflare-workers",
  "skill_vercel",
  "skill_prisma",
  "skill_mongoose",
  "skill_numpy",
  "skill_matplotlib",
  "skill_socket-io",
  "skill_trpc",
  "skill_vite",
  "skill_webpack",
  "skill_vitest",
  "skill_jest",
  "skill_playwright",
  "skill_cypress",
  "skill_selenium",
  "skill_snowflake",
  "skill_bigquery",
] as const

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function expectDomainError(fn: () => void): void {
  expect(fn).toThrow(ServiceVocabularyDomainCurationValidationError)
}

describe("VNX1-B2A.2.2 technical vocabulary explicit-evidence final seal", () => {
  const structureCandidate = resolveServiceTaxonomyReviewHistoryRelease(
    B2A_AUTHORITATIVE_CURATION_PAIR.structureCandidateId
  ).data

  it("pins immutable candidate.1 and candidate.2 SHAs unchanged", () => {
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
  })

  it("pins candidate.3 release metadata and explicit registry identity", () => {
    expect(
      sha256(
        `data/taxonomy/services/curation/${B2A2_WAVE1_CANDIDATE3_RELEASE_ID}.json`
      )
    ).toBe(WAVE_CANDIDATE3_SHA)
    expect(waveCandidate3.release.id).toBe(B2A2_WAVE1_CANDIDATE3_RELEASE_ID)
    expect(waveCandidate3.release.version).toBe("0.1.0-candidate.3")
    expect(waveCandidate3.predecessorWaveCandidateId).toBe(
      B2A2_WAVE1_CANDIDATE2_RELEASE_ID
    )
    expect(waveCandidate3.release.ownerApproved).toBe(false)
    expect(waveCandidate3.release.runtimeActive).toBe(false)
    expect(waveCandidate3.release.publishReady).toBe(false)
    expect(explicitRegistryJson.id).toBe(B2A2_EXPLICIT_DECISION_REGISTRY_ID)
    expect(explicitRegistryJson.decisions).toHaveLength(222)
  })

  it("validates candidate.3 envelope, authority binding, and recalculated summary", () => {
    validateServiceVocabularyDomainCurationEnvelope(waveCandidate3)
    validateServiceVocabularyDomainCurationWaveCandidate(
      waveCandidate3,
      vocabularyCandidate2,
      migrationCandidate2,
      structureCandidate
    )
    expect(waveCandidate3.summary.resolvedCandidateCount).toBe(218)
    expect(waveCandidate3.summary.deferredEditorialCount).toBe(4)
    expect(waveCandidate3.summary.targetAddCount).toBe(149)
    expect(waveCandidate3.summary.relationshipOperationCount).toBe(0)
  })

  it("requires explicit 222-source decision registry coverage", () => {
    const registryIds = new Set(
      explicitRegistryJson.decisions.map((entry) => entry.sourceSkillId)
    )
    expect(registryIds.size).toBe(222)
    for (const sourceSkillId of waveCandidate3.scope.sourceSkillIds) {
      expect(registryIds.has(sourceSkillId)).toBe(true)
    }
    const digest = createHash("sha256")
      .update(
        [...registryIds].sort((a, b) => a.localeCompare(b)).join("\n"),
        "utf8"
      )
      .digest("hex")
    expect(digest).toBe(B2A2_TECHNICAL_SCOPE_DIGEST_SHA256)
  })

  it("partitions all 148 candidate.1 ADD operations exclusively", () => {
    const accounting = waveCandidate3.summary.candidate1AddAccounting
    expect(accounting).toBeDefined()
    expect(accounting?.candidate1AddCount).toBe(148)
    expect(
      (accounting?.confirmedSameTarget ?? 0) +
        (accounting?.correctedToTarget ?? 0) +
        (accounting?.removedNoReplacement ?? 0) +
        (accounting?.deferredWithSource ?? 0)
    ).toBe(148)
    expect(accounting?.candidate3AddCount).toBe(149)
    expect(accounting?.confirmedSameTarget).toBe(125)
    expect(accounting?.correctedToTarget).toBe(23)
  })

  it("mandatory recheck sources carry allowlisted OFFICIAL_SOURCE evidence", () => {
    for (const sourceSkillId of MANDATORY_RECHECK) {
      const decision = waveCandidate3.sourceDecisions.find(
        (entry) => entry.sourceSkillId === sourceSkillId
      )
      expect(decision?.evidenceKind).toBe("OFFICIAL_SOURCE")
      expect(validateOfficialSourceReference(decision!.evidenceReference!)).toBe(
        true
      )
    }
  })

  it("preserves candidate.2 deferred and database dispositions", () => {
    expect(
      waveCandidate3.unresolvedEditorialQueue.map((item) => item.sourceSkillId).sort()
    ).toEqual(["skill_css", "skill_dax", "skill_html", "skill_node-js"])
    for (const sourceSkillId of [
      "skill_mongodb",
      "skill_mysql",
      "skill_postgresql",
      "skill_redis",
    ]) {
      const decision = waveCandidate3.sourceDecisions.find(
        (entry) => entry.sourceSkillId === sourceSkillId
      )
      expect(decision?.targetRegistry).toBe("toolsSoftware")
    }
  })

  it("rejects heuristic evidence classifications in candidate.3", () => {
    const invalid = JSON.parse(JSON.stringify(waveCandidate3))
    invalid.sourceDecisions[0] = {
      ...invalid.sourceDecisions[0],
      curationEvidenceClassification: "semantic-product-review",
    }
    expectDomainError(() =>
      validateServiceVocabularyDomainCurationWaveCandidate(
        invalid,
        vocabularyCandidate2,
        migrationCandidate2,
        structureCandidate
      )
    )
  })

  it("rejects EDITORIAL_JUDGMENT paired with HIGH confidence in candidate.3", () => {
    const invalid = JSON.parse(JSON.stringify(waveCandidate3))
    const index = invalid.sourceDecisions.findIndex(
      (entry: { evidenceKind: string }) => entry.evidenceKind === "EDITORIAL_JUDGMENT"
    )
    invalid.sourceDecisions[index] = {
      ...invalid.sourceDecisions[index],
      confidence: "HIGH",
    }
    expectDomainError(() =>
      validateServiceVocabularyDomainCurationWaveCandidate(
        invalid,
        vocabularyCandidate2,
        migrationCandidate2,
        structureCandidate
      )
    )
  })

  it("records machine-readable agent matrices for RUN_ID 2026-08-07_1717", () => {
    const agentRuns = join(process.cwd(), "docs/agent-runs")
    const files = [
      "2026-08-07_1717_agent-a-tools-software-matrix.json",
      "2026-08-07_1717_agent-b-platform-matrix.json",
      "2026-08-07_1717_agent-c-framework-runtime-matrix.json",
      "2026-08-07_1717_agent-d-languages-adversarial-matrix.json",
    ]
    const counts = { a: 133, b: 41, c: 29, d: 19 }
    for (const [index, file] of files.entries()) {
      const payload = JSON.parse(readFileSync(join(agentRuns, file), "utf8"))
      expect(payload.runId).toBe("2026-08-07_1717")
      const expected = Object.values(counts)[index]
      expect(payload.rowCount).toBe(expected)
      expect(payload.rows).toHaveLength(expected)
    }
  })

  it("simulates overlay alias integrity for candidate.3", () => {
    validateOverlayAliasIntegrity(vocabularyCandidate2, waveCandidate3)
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

  it("keeps candidate.1 and candidate.2 validation passing", () => {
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
  })
})
