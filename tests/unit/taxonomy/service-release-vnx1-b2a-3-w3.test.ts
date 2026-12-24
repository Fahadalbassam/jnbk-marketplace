import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import candidateJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08.json"
import registryJson from "@/data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08.json"
import candidate2Json from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2.json"
import registry2Json from "@/data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-2.json"
import technicalCandidateJson from "@/data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-candidate-2026-08-06-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-curation-candidate-2026-08-06-2.json"
import partitionMatrixJson from "@/docs/agent-runs/2026-08-08_1109_vnx1-b2a_3-domain-partition-matrix.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import bundleJson from "@/data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
import {
  B2A3_W3_EXPLICIT_DECISION_REGISTRY_ID,
  B2A3_W3_EXPLICIT_DECISION_REGISTRY_2_ID,
  B2A3_W3_SOFTWARE_CANDIDATE_ID,
  B2A3_W3_SOFTWARE_CANDIDATE_2_ID,
  B2A3_W3_SOURCE_COUNT,
  B2A3_W3_SOURCE_DIGEST_SHA256,
  type ServiceVocabularyTopicWaveCurationCandidate,
  type ServiceVocabularyTopicWaveExplicitDecisionRegistry,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"
import {
  validateServiceVocabularyTopicWaveCurationCandidate,
  validateTopicWaveRegistryCandidateBinding,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-validation"
import type {
  ServiceVocabularyCurationCandidate,
  ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"

const candidate = candidateJson as unknown as ServiceVocabularyTopicWaveCurationCandidate
const registry = registryJson as unknown as ServiceVocabularyTopicWaveExplicitDecisionRegistry
const candidate2 = candidate2Json as unknown as ServiceVocabularyTopicWaveCurationCandidate
const registry2 = registry2Json as unknown as ServiceVocabularyTopicWaveExplicitDecisionRegistry
const migration = migrationJson as ServiceVocabularySourceMigrationCandidate
const vocabulary = vocabularyJson as ServiceVocabularyCurationCandidate

type DeepMutable<T> = T extends readonly (infer U)[]
  ? DeepMutable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
    : T

const W1_AND_B2A2_HASHES = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08.json":
    "189c763b3cb27c780e53373a1958c0cd66965b78e90a569880e0206109ab12b4",
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2.json":
    "5cba3fddac6730422303a14be1bc33371d9970f1d4470d1365bad493f05bcfa3",
  "data/taxonomy/services/curation/b2a2-wave1-technical-curation-seal-manifest-2026-08-07.json":
    "9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3",
} as const

const W3_CANDIDATE_1_HASHES = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08.json":
    "4ade2e9227d9a43cf320e2e9f4f67573677e47a752f81dd1fa2ccb6cd5b04585",
  "data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08.json":
    "c7dd5f235b5c65531e2cf819eed800ce55be9f91f87405612b5dfec9581009ee",
} as const

const W3_CANDIDATE_2_HASHES = {
  "data/taxonomy/services/curation/service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2.json":
    "e3f24064cba05a22626941507da6615e85c8bd02bd82dabbe44e9bc6fe6e6153",
  "data/taxonomy/services/curation/b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-2.json":
    "bd9ce7caa08c33c72e8d7e66737068d50068b4ee09175a4a732af081154edba7",
} as const

const PRIOR_SPLIT_REVIEW_SOURCE_IDS = [
  "skill_accessibility-a11y", "skill_arabic-rtl", "skill_graphql",
  "skill_internationalization-i18n", "skill_jwt", "skill_oauth2",
  "skill_openid-connect", "skill_payment-webhooks", "skill_performance-optimization",
  "skill_responsive-design", "skill_rest-api", "skill_ssg", "skill_ssr",
  "skill_websockets", "skill_backups", "skill_ci-cd", "skill_disaster-recovery",
  "skill_linux", "skill_log-management", "skill_monitoring", "skill_nginx-reverse-proxy",
  "skill_observability", "skill_server-hardening", "skill_ssl-tls",
] as const

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function decision(sourceSkillId: string) {
  const found = candidate.sourceDecisions.find(
    (item) => item.sourceSkillId === sourceSkillId
  )
  expect(found, `missing ${sourceSkillId}`).toBeDefined()
  return found!
}

describe("VNX1-B2A.3-W3 software/data topic-wave curation", () => {
  it("validates under the generic topic-wave contract and exact registry binding", () => {
    validateServiceVocabularyTopicWaveCurationCandidate(
      candidate, registry, vocabulary, migration, structureJson,
      technicalCandidateJson, partitionMatrixJson
    )
    validateTopicWaveRegistryCandidateBinding(registry, candidate)
  })

  it("preserves frozen W1 and B2A.2 bytes", () => {
    for (const [path, expected] of Object.entries(W1_AND_B2A2_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
  })

  it("uses the approved W3 source authority without fabrication or overlap", () => {
    expect(candidate.release.id).toBe(B2A3_W3_SOFTWARE_CANDIDATE_ID)
    expect(registry.id).toBe(B2A3_W3_EXPLICIT_DECISION_REGISTRY_ID)
    expect(candidate.scope.sourceSkillCount).toBe(B2A3_W3_SOURCE_COUNT)
    expect(candidate.scope.sourceScopeDigestSha256).toBe(B2A3_W3_SOURCE_DIGEST_SHA256)
    expect(candidate.sourceDecisions).toHaveLength(B2A3_W3_SOURCE_COUNT)
    expect(new Set(candidate.scope.sourceSkillIds).size).toBe(B2A3_W3_SOURCE_COUNT)
    expect(new Set(candidate.sourceDecisions.map((item) => item.sourceSkillId)).size).toBe(B2A3_W3_SOURCE_COUNT)

    const w3 = new Set(candidate.scope.sourceSkillIds)
    expect(technicalCandidateJson.scope.sourceSkillIds.filter((id) => w3.has(id))).toEqual([])
    expect(partitionMatrixJson.waves.filter((wave) => wave.waveId !== "B2A3-W3").flatMap((wave) => wave.sourceSkillIds).filter((id) => w3.has(id))).toEqual([])
    const migrationIds = new Set(migration.mappings.map((item) => item.sourceSkillId))
    expect(candidate.scope.sourceSkillIds.filter((id) => !migrationIds.has(id))).toEqual([])
  })

  it("makes the OpenAPI/Swagger and standards boundaries fail closed", () => {
    const openApi = decision("skill_openapi")
    expect(openApi.sourceAliases.en).toContain("Swagger")
    expect(openApi.decisionStatus).toBe("DEFERRED_EDITORIAL")
    expect(openApi.reasonCode).toBe("STANDARD_PROTOCOL_BOUNDARY")
    expect(openApi.targetIds).toEqual([])
    expect(candidate.targetOperations).toEqual([])
    expect(technicalCandidateJson.targetOperations.some((operation) =>
      operation.targetId === "tool.swagger"
    )).toBe(true)
    for (const sourceSkillId of ["skill_graphql", "skill_rest-api", "skill_grpc", "skill_oauth", "skill_oauth2", "skill_openid-connect", "skill_jwt"]) {
      expect(decision(sourceSkillId).reasonCode).toBe("STANDARD_PROTOCOL_BOUNDARY")
    }
  })

  it("accounts explicitly for all 24 previous website/cloud SPLIT-review rows", () => {
    expect(PRIOR_SPLIT_REVIEW_SOURCE_IDS).toHaveLength(24)
    expect(new Set(PRIOR_SPLIT_REVIEW_SOURCE_IDS).size).toBe(24)
    for (const sourceSkillId of PRIOR_SPLIT_REVIEW_SOURCE_IDS) {
      expect(decision(sourceSkillId).proposedAction).not.toBe("SPLIT")
      expect(decision(sourceSkillId).editorialReviewRequired).toBe(true)
    }
  })

  it("keeps every mandatory W3 cluster explicit and candidate-only", () => {
    const clusters = {
      web: ["skill_api-integration", "skill_responsive-design", "skill_ssr"],
      data: ["skill_data-analysis", "skill_data-modeling", "skill_etl"],
      aiMl: ["skill_machine-learning", "skill_nlp", "skill_computer-vision"],
      devopsCloud: ["skill_ci-cd", "skill_monitoring", "skill_disaster-recovery"],
      security: ["skill_security-audit", "skill_sast", "skill_zero-trust"],
      qa: ["skill_qa-testing", "skill_manual-testing", "skill_test-automation"],
    }
    for (const sourceIds of Object.values(clusters)) {
      for (const sourceSkillId of sourceIds) {
        expect(decision(sourceSkillId).nativeReviewRequired).toBe(true)
        expect(decision(sourceSkillId).rationale).not.toHaveLength(0)
      }
    }
    expect(candidate.release.ownerApproved).toBe(false)
    expect(candidate.release.runtimeActive).toBe(false)
    expect(candidate.release.publishReady).toBe(false)
    expect(bundleManifestJson.bundles).toHaveLength(2)
    expect(Object.keys(bundleJson.components)).toHaveLength(4)
  })
})

describe("VNX1-B2A.3-W3.1 semantic substantiation (candidate.2)", () => {
  function decision2(sourceSkillId: string) {
    const found = candidate2.sourceDecisions.find(
      (item) => item.sourceSkillId === sourceSkillId
    )
    expect(found, `missing ${sourceSkillId}`).toBeDefined()
    return found!
  }

  function cloneCandidate2() {
    return structuredClone(candidate2) as unknown as DeepMutable<ServiceVocabularyTopicWaveCurationCandidate>
  }

  function expectCandidate2ValidationError(mutated: ReturnType<typeof cloneCandidate2>) {
    expect(() =>
      validateServiceVocabularyTopicWaveCurationCandidate(
        mutated as unknown as ServiceVocabularyTopicWaveCurationCandidate,
        registry2,
        vocabulary,
        migration,
        structureJson,
        technicalCandidateJson,
        partitionMatrixJson
      )
    ).toThrow()
  }

  it("preserves candidate.1 bytes and validates immutable candidate.2 binding", () => {
    for (const [path, expected] of Object.entries(W3_CANDIDATE_1_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
    for (const [path, expected] of Object.entries(W3_CANDIDATE_2_HASHES)) {
      expect(sha256(path)).toBe(expected)
    }
    validateServiceVocabularyTopicWaveCurationCandidate(
      candidate2, registry2, vocabulary, migration, structureJson,
      technicalCandidateJson, partitionMatrixJson
    )
    validateTopicWaveRegistryCandidateBinding(registry2, candidate2)
    expect(candidate2.release.id).toBe(B2A3_W3_SOFTWARE_CANDIDATE_2_ID)
    expect(candidate2.decisionRegistryId).toBe(B2A3_W3_EXPLICIT_DECISION_REGISTRY_2_ID)
    expect(candidate2.release.version).toBe("0.1.0-candidate.2")
    expect(candidate2.predecessorCandidateId).toBe(B2A3_W3_SOFTWARE_CANDIDATE_ID)
  })

  it("keeps exact scope, removes the generic fallback, and gives every defer a unique boundary", () => {
    expect(candidate2.scope.sourceSkillCount).toBe(B2A3_W3_SOURCE_COUNT)
    expect(candidate2.scope.sourceScopeDigestSha256).toBe(B2A3_W3_SOURCE_DIGEST_SHA256)
    expect(candidate2.sourceDecisions).toHaveLength(130)
    expect(candidate2.sourceDecisions.filter((item) =>
      item.reasonCode === "CAPABILITY_CANONICALIZATION_REVIEW"
    )).toEqual([])
    const deferred = candidate2.sourceDecisions.filter((item) =>
      item.decisionStatus === "DEFERRED_EDITORIAL"
    )
    expect(new Set(deferred.map((item) => item.reasonCode)).size).toBe(deferred.length)
    for (const item of deferred) {
      expect(item.rationale).toContain(item.sourceLabels.en)
      expect(item.rationale).toMatch(/later/i)
      expect(item.rationale).toMatch(/policy/i)
    }
  })

  it("preserves the six candidate.1 resolutions after independent review", () => {
    const ids = [
      "skill_android-development", "skill_app-store-submission", "skill_data-analysis",
      "skill_data-visualization", "skill_ios-development", "skill_machine-learning",
    ]
    for (const id of ids) {
      expect(decision2(id)).toEqual(decision(id))
    }
  })

  it("records explicit web, commerce, data, AI/ML, QA, security, and DevOps clusters", () => {
    const clusters = {
      web: ["skill_api-integration", "skill_responsive-design", "skill_app-performance"],
      commerce: ["skill_payment-integration", "skill_shipping-integration", "skill_shopify-apps", "skill_woocommerce-setup"],
      data: ["skill_data-cleaning", "skill_data-modeling", "skill_etl", "skill_executive-dashboard"],
      aiMl: ["skill_machine-learning", "skill_nlp", "skill_computer-vision", "skill_model-deployment"],
      qa: ["skill_qa-testing", "skill_manual-testing", "skill_test-automation", "skill_postman-testing"],
      security: ["skill_security-audit", "skill_penetration-testing", "skill_threat-modeling", "skill_waf"],
      devops: ["skill_ci-cd", "skill_monitoring", "skill_observability", "skill_disaster-recovery"],
    }
    for (const ids of Object.values(clusters)) {
      for (const id of ids) {
        expect(decision2(id).decisionStatus).toBe("RESOLVED_CANDIDATE")
      }
    }
  })

  it("makes required dispositions and exact duplicate merges explicit", () => {
    expect(decision2("skill_api-integration").targetIds).toEqual(["skill.api-integration"])
    expect(decision2("skill_accessibility-a11y").targetIds).toEqual(["skill.accessibility-engineering"])
    expect(decision2("skill_app-performance").targetIds).toEqual(["skill.performance-optimization"])
    expect(decision2("skill_data-pipeline").proposedAction).toBe("MERGE")
    expect(decision2("skill_data-pipelines").targetIds).toEqual(["skill.data-pipeline-engineering"])
    expect(decision2("skill_automation-testing").proposedAction).toBe("MERGE")
    expect(decision2("skill_test-automation").targetIds).toEqual(["skill.test-automation"])
  })

  it("keeps standards and protocols source-specific and fail closed", () => {
    for (const id of [
      "skill_openapi", "skill_graphql", "skill_grpc", "skill_rest-api", "skill_oauth",
      "skill_oauth2", "skill_openid-connect", "skill_jwt", "skill_iso-27001",
      "skill_nist", "skill_owasp-top-10", "skill_pci-dss",
    ]) {
      expect(decision2(id).decisionStatus).toBe("DEFERRED_EDITORIAL")
      expect(decision2(id).targetIds).toEqual([])
    }
    expect(decision2("skill_openapi").rationale).toContain("Swagger")
    expect(decision2("skill_openapi").rationale).not.toMatch(/alias for that tool.*approved/i)
  })

  it("accounts for all prior SPLIT-review rows without using context as a migration split", () => {
    for (const id of PRIOR_SPLIT_REVIEW_SOURCE_IDS) {
      expect(decision2(id).proposedAction).not.toBe("SPLIT")
      expect(decision2(id).reasonCode).not.toBe("CAPABILITY_CANONICALIZATION_REVIEW")
    }
    expect(candidate2.sourceDecisions.filter((item) => item.proposedAction === "SPLIT")).toEqual([])
  })

  it("records technical context through relationships, never technical migration targets", () => {
    expect(candidate2.relationshipOperations).toEqual(expect.arrayContaining([
      expect.objectContaining({ relationshipId: "postman-api-testing-tool-context", memberIds: ["skill.api-testing", "tool.postman"] }),
      expect.objectContaining({ relationshipId: "shopify-theme-technical-context", memberIds: ["skill.theme-development", "programming-language.shopify-liquid"] }),
      expect.objectContaining({ relationshipId: "woocommerce-api-platform-context", memberIds: ["skill.api-integration", "platform.woocommerce"] }),
    ]))
    for (const item of candidate2.sourceDecisions) {
      expect(item.targetLayers.every((layer) =>
        ["skills", "specializations", "deliverables"].includes(layer.registry)
      )).toBe(true)
    }
  })

  it("rejects duplicate targets, layer mismatch, contributor drift, alias collision, queue drift, and summary drift", () => {
    const duplicateTarget = cloneCandidate2()
    duplicateTarget.targetOperations.push(structuredClone(duplicateTarget.targetOperations[0]))
    expectCandidate2ValidationError(duplicateTarget)

    const layerMismatch = cloneCandidate2()
    const resolved = layerMismatch.sourceDecisions.find((item) => item.targetIds.length > 0)
    resolved!.targetLayers[0].registry = "deliverables"
    expectCandidate2ValidationError(layerMismatch)

    const contributorDrift = cloneCandidate2()
    contributorDrift.targetOperations.find((item) => item.operation === "ADD")!.sourceDecisionIds = []
    expectCandidate2ValidationError(contributorDrift)

    const aliasCollision = cloneCandidate2()
    const aliasAdd = aliasCollision.targetOperations.find((item) =>
      item.operation === "ADD" && item.registry === "skills"
    )
    if (!aliasAdd || aliasAdd.operation !== "ADD") throw new Error("Missing skill ADD")
    aliasAdd.aliases.en = ["Data Analysis"]
    expectCandidate2ValidationError(aliasCollision)

    const queueDrift = cloneCandidate2()
    queueDrift.unresolvedEditorialQueue = queueDrift.unresolvedEditorialQueue.slice(1)
    expectCandidate2ValidationError(queueDrift)

    const summaryDrift = cloneCandidate2()
    summaryDrift.summary.resolvedCandidateCount += 1
    expectCandidate2ValidationError(summaryDrift)
  })

  it("rejects generic fallback, cross-wave overlap, and technical-layer mutation", () => {
    const generic = cloneCandidate2()
    generic.sourceDecisions.find((item) => item.decisionStatus === "DEFERRED_EDITORIAL")!.reasonCode = "CAPABILITY_CANONICALIZATION_REVIEW"
    expectCandidate2ValidationError(generic)

    const overlap = cloneCandidate2()
    overlap.scope.sourceSkillIds[0] = partitionMatrixJson.waves.find((wave) => wave.waveId === "B2A3-W1")!.sourceSkillIds[0]
    expectCandidate2ValidationError(overlap)

    const technicalMutation = cloneCandidate2()
    const technicalAdd = technicalMutation.targetOperations.find((item) => item.operation === "ADD")
    if (!technicalAdd) throw new Error("Missing ADD")
    const mutableTechnicalAdd = technicalAdd as unknown as { registry: string }
    mutableTechnicalAdd.registry = "platforms"
    expectCandidate2ValidationError(technicalMutation)
  })

  it("keeps candidate.2 inert and the release bundle at four components", () => {
    expect(candidate2.release.ownerApproved).toBe(false)
    expect(candidate2.release.runtimeActive).toBe(false)
    expect(candidate2.release.publishReady).toBe(false)
    expect(bundleManifestJson.bundles).toHaveLength(2)
    expect(Object.keys(bundleJson.components)).toHaveLength(4)
  })

  it("routes W3.1 generator output through the shared immutable writer fail-closed contract", () => {
    const generatorSource = readFileSync(
      "scripts/taxonomy/build-b2a3-w3-candidate2.mjs",
      "utf8"
    )
    expect(generatorSource).toMatch(/writeImmutableJson/)
    expect(generatorSource).not.toMatch(/writeFileSync/)
    // Overwrite rejection on differing bytes: service-release-r1_2.test.ts
    // "proves immutable writer identical rerun is safe and changed bytes are rejected"
  })
})
