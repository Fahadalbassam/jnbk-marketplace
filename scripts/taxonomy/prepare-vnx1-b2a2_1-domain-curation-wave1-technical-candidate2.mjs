#!/usr/bin/env node
/**
 * VNX1-B2A.2.1 — Generate substantiated technical vocabulary domain curation wave 1 candidate.2.
 */
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import {
  assignAgentScope,
  buildSemanticDisposition,
  layerFromTargetId,
} from "./b2a2-wave1-technical-semantic-evidence.mjs"
import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")
const AGENT_RUNS_DIR = join(ROOT, "docs/agent-runs")

const GENERATED_AT = "2026-08-07"
const TIMEZONE = "Asia/Riyadh"
const RUN_ID = "2026-08-07_1401"
const WAVE_CANDIDATE1_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07"
const WAVE_CANDIDATE2_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2"
const BASE_VOCABULARY_ID =
  "service-vocabularies-vnext-curation-candidate-2026-08-06-2"
const BASE_MIGRATION_ID =
  "service-vocabulary-source-migration-candidate-2026-08-06-2"
const STRUCTURE_CANDIDATE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const LEGACY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"

const TECH_TYPES = new Set(["tool", "platform", "framework", "language", "runtime"])

function buildProvenance() {
  return {
    kind: "legacy-skill-monolith",
    sourceReleaseId: LEGACY_RELEASE_ID,
    structureCandidateId: STRUCTURE_CANDIDATE_ID,
    generatedAt: GENERATED_AT,
    ownerApproved: false,
  }
}

function buildTargetIndex(vocabulary) {
  const byId = new Map()
  for (const layer of Object.keys(vocabulary.registries)) {
    for (const record of vocabulary.registries[layer]) {
      byId.set(record.id, { ...record, registry: layer })
    }
  }
  return byId
}

function sanitizeAliases(aliases, primaryLabel, reservedPrimaries) {
  const normalizedPrimary = primaryLabel.toLowerCase()
  const en = aliases.en.filter((alias) => {
    const normalized = alias.toLowerCase()
    if (normalized === normalizedPrimary) return false
    return !reservedPrimaries.has(normalized)
  })
  return { en, ar: [...aliases.ar] }
}

function buildAddOperation(row, targetId, layer, sourceDecisionIds, reservedPrimaries) {
  const aliases = sanitizeAliases(
    {
      en: [...(row.sourceAliases?.en ?? [])],
      ar: [...(row.sourceAliases?.ar ?? [])],
    },
    row.sourceLabels.en,
    reservedPrimaries
  )
  if (
    row.sourceSkillId === "skill_autodesk-maya" &&
    !aliases.en.some((alias) => alias.toLowerCase() === "maya")
  ) {
    aliases.en.push("Maya")
  }
  return {
    operation: "ADD",
    targetId,
    registry: layer,
    labels: { en: row.sourceLabels.en, ar: row.sourceLabels.ar },
    aliases,
    applicableCategoryKeys: [...row.categoryApplicability],
    nativeReviewRequired: true,
    provenance: buildProvenance(),
    crossRegistryRelationships: [],
    replacementMetadata: null,
    sourceDecisionIds,
    reason: `Wave 1 candidate.2 substantiated ADD for ${row.sourceSkillId} after semantic review.`,
  }
}

function accountCandidate1Adds(candidate1, candidate2Adds, sourceDecisions) {
  const c1Adds = new Map(
    candidate1.targetOperations
      .filter((op) => op.operation === "ADD")
      .map((op) => [op.targetId, op])
  )
  let confirmed = 0
  let corrected = 0
  let removed = 0
  let deferred = 0
  for (const [targetId] of c1Adds) {
    if (candidate2Adds.has(targetId)) {
      confirmed += 1
    } else {
      removed += 1
    }
  }
  for (const [targetId] of candidate2Adds.keys()) {
    if (!c1Adds.has(targetId)) {
      corrected += 1
    }
  }
  for (const decision of sourceDecisions) {
    if (decision.decisionStatus !== "DEFERRED_EDITORIAL") {
      continue
    }
    const c1 = candidate1.sourceDecisions.find(
      (d) => d.sourceSkillId === decision.sourceSkillId
    )
    if (c1?.targetIds?.length && decision.targetIds.length === 0) {
      deferred += 1
    }
  }
  return { confirmed, corrected, removed, deferred, candidate1AddCount: c1Adds.size }
}

function writeAuditMatrices(auditRows) {
  mkdirSync(AGENT_RUNS_DIR, { recursive: true })
  const byAgent = {
    "agent-a": [],
    "agent-b": [],
    "agent-c": [],
    "agent-d": [],
  }
  for (const row of auditRows) {
    byAgent[row.agentScope].push(row)
  }
  const files = {
    "agent-a": `${RUN_ID}_agent-a-tools-software-matrix.json`,
    "agent-b": `${RUN_ID}_agent-b-platform-matrix.json`,
    "agent-c": `${RUN_ID}_agent-c-framework-runtime-matrix.json`,
    "agent-d": `${RUN_ID}_agent-d-languages-adversarial-matrix.json`,
  }
  for (const [agent, filename] of Object.entries(files)) {
    const path = join(AGENT_RUNS_DIR, filename)
    writeFileSync(
      path,
      `${JSON.stringify(
        {
          runId: RUN_ID,
          agent,
          rowCount: byAgent[agent].length,
          rows: byAgent[agent],
        },
        null,
        2
      )}\n`,
      "utf8"
    )
  }
  return byAgent
}

function main() {
  const migration = JSON.parse(
    readFileSync(join(CURATION_DIR, `${BASE_MIGRATION_ID}.json`), "utf8")
  )
  const vocabulary = JSON.parse(
    readFileSync(join(CURATION_DIR, `${BASE_VOCABULARY_ID}.json`), "utf8")
  )
  const candidate1 = JSON.parse(
    readFileSync(join(CURATION_DIR, `${WAVE_CANDIDATE1_ID}.json`), "utf8")
  )
  const baseTargets = buildTargetIndex(vocabulary)
  const candidate1ById = new Map(
    candidate1.sourceDecisions.map((d) => [d.sourceSkillId, d])
  )

  const technicalRows = migration.mappings
    .filter((row) => TECH_TYPES.has(row.sourceType))
    .sort((left, right) => left.sourceSkillId.localeCompare(right.sourceSkillId))

  if (technicalRows.length !== 222) {
    throw new Error(`Expected 222 technical rows, found ${technicalRows.length}`)
  }

  const sourceTypeCounts = { tool: 0, platform: 0, framework: 0, language: 0, runtime: 0 }
  for (const row of technicalRows) {
    sourceTypeCounts[row.sourceType] += 1
  }

  const sourceSkillIds = technicalRows.map((row) => row.sourceSkillId)
  const sourceScopeDigestSha256 = createHash("sha256")
    .update(sourceSkillIds.join("\n"), "utf8")
    .digest("hex")

  const auditRows = []
  const sourceDecisions = []
  const unresolvedEditorialQueue = []
  const reservedPrimariesByLayer = new Map()
  for (const layer of [
    "toolsSoftware",
    "platforms",
    "frameworksSdks",
    "programmingLanguages",
  ]) {
    reservedPrimariesByLayer.set(layer, new Set())
  }
  for (const [, record] of baseTargets.entries()) {
    reservedPrimariesByLayer.get(record.registry)?.add(record.labels.en.toLowerCase())
  }

  const targetAdds = new Map()
  const mergeContributorIds = new Map()

  for (const row of technicalRows) {
    const candidate1Decision = candidate1ById.get(row.sourceSkillId) ?? null
    const semantic = buildSemanticDisposition(row, baseTargets, candidate1Decision)
    const agentScope = assignAgentScope(row.sourceType)
    auditRows.push({
      agentScope,
      sourceSkillId: semantic.sourceSkillId,
      legacyType: semantic.legacyType,
      enLabel: semantic.enLabel,
      currentCandidate1Target: semantic.currentCandidate1Target,
      proposedRegistry: semantic.proposedRegistry,
      proposedCanonicalTarget: semantic.proposedCanonicalTarget,
      decision: semantic.decision,
      confidence: semantic.confidence,
      evidenceKind: semantic.evidenceKind,
      evidenceReference: semantic.evidenceReference,
      rationale: semantic.rationale,
      arabicReviewRequired: semantic.arabicReviewRequired,
      notes: semantic.notes,
    })

    const disp = semantic.disposition
    const decision = {
      sourceSkillId: row.sourceSkillId,
      sourceSlug: row.sourceSlug,
      legacySourceType: row.sourceType,
      sourceLabels: row.sourceLabels,
      sourceAliases: {
        en: row.sourceAliases?.en ?? [],
        ar: row.sourceAliases?.ar ?? [],
      },
      categoryApplicability: row.categoryApplicability,
      candidate2Action: row.proposedAction,
      candidate2TargetIds: row.targetIds,
      decisionStatus: disp.decisionStatus,
      proposedAction: disp.proposedAction,
      targetIds: disp.targetIds,
      targetRegistry: disp.targetRegistry,
      confidence: disp.confidence,
      reasonCode: disp.reasonCode,
      rationale: disp.rationale,
      provenance: buildProvenance(),
      aliasDisposition: row.aliasDisposition,
      arabicReviewStatus: row.arabicReviewStatus,
      nativeReviewRequired: true,
      editorialReviewRequired: true,
      notes: semantic.notes,
      evidenceKind: disp.evidenceKind,
      evidenceReference: disp.evidenceReference,
      curationEvidenceClassification: disp.curationEvidenceClassification,
    }
    sourceDecisions.push(decision)

    if (disp.decisionStatus === "DEFERRED_EDITORIAL") {
      unresolvedEditorialQueue.push({
        sourceSkillId: row.sourceSkillId,
        reasonCode: disp.reasonCode,
        rationale: disp.rationale,
        nativeReviewRequired: true,
      })
      continue
    }

    if (disp.proposedAction === "MERGE") {
      const canonicalId = disp.targetIds[0]
      const contributors = mergeContributorIds.get(canonicalId) ?? []
      contributors.push(row.sourceSkillId)
      mergeContributorIds.set(canonicalId, contributors)
    }

    for (const targetId of disp.targetIds) {
      if (baseTargets.has(targetId)) {
        if (disp.proposedAction === "MERGE") {
          const contributors = mergeContributorIds.get(targetId) ?? []
          contributors.push(row.sourceSkillId)
          mergeContributorIds.set(targetId, contributors)
        }
        continue
      }
      const layer = layerFromTargetId(targetId)
      if (disp.proposedAction === "MERGE") {
        const contributors = mergeContributorIds.get(targetId) ?? []
        contributors.push(row.sourceSkillId)
        mergeContributorIds.set(targetId, contributors)
      }
      const contributorIds =
        disp.proposedAction === "MERGE"
          ? mergeContributorIds.get(targetId) ?? [row.sourceSkillId]
          : [row.sourceSkillId]
      if (targetAdds.has(targetId)) {
        const existing = targetAdds.get(targetId)
        existing.sourceDecisionIds = [
          ...new Set([...existing.sourceDecisionIds, ...contributorIds]),
        ]
        continue
      }
      targetAdds.set(
        targetId,
        buildAddOperation(
          row,
          targetId,
          layer,
          [...new Set(contributorIds)],
          reservedPrimariesByLayer.get(layer) ?? new Set()
        )
      )
      reservedPrimariesByLayer
        .get(layer)
        ?.add(row.sourceLabels.en.toLowerCase())
    }
  }

  for (const [targetId, operation] of targetAdds) {
    if (operation.operation === "ADD" && operation.sourceDecisionIds.length > 1) {
      const unique = new Set(operation.sourceDecisionIds)
      if (unique.size !== operation.sourceDecisionIds.length) {
        throw new Error(`Duplicate sourceDecisionIds on ADD ${targetId}`)
      }
    }
  }

  const actionCounts = {
    RETAIN_AS_CAPABILITY: 0,
    MAP: 0,
    MERGE: 0,
    SPLIT: 0,
    DEPRECATE: 0,
    REVIEW_REQUIRED: 0,
  }
  const confidenceCounts = {
    DETERMINISTIC: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    EDITORIAL_REVIEW_REQUIRED: 0,
  }
  let resolvedCandidateCount = 0
  let deferredEditorialCount = 0
  let arabicNativeReviewCount = 0

  for (const decision of sourceDecisions) {
    actionCounts[decision.proposedAction] += 1
    confidenceCounts[decision.confidence] += 1
    if (decision.decisionStatus === "RESOLVED_CANDIDATE") {
      resolvedCandidateCount += 1
    } else {
      deferredEditorialCount += 1
    }
    if (decision.nativeReviewRequired) {
      arabicNativeReviewCount += 1
    }
  }

  const overlay = {
    schema: "service-vocabulary-domain-curation-wave1-technical/v1",
    release: {
      id: WAVE_CANDIDATE2_ID,
      version: "0.1.0-candidate.2",
      status: "candidate",
      generatedAt: GENERATED_AT,
      timezone: TIMEZONE,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    predecessorWaveCandidateId: WAVE_CANDIDATE1_ID,
    baseVocabularyCandidateId: BASE_VOCABULARY_ID,
    baseMigrationCandidateId: BASE_MIGRATION_ID,
    structureCandidateId: STRUCTURE_CANDIDATE_ID,
    scope: {
      wave: "wave1-technical",
      sourceTypes: ["tool", "platform", "framework", "language", "runtime"],
      sourceSkillIds,
      sourceSkillCount: 222,
      sourceTypeCounts,
      sourceScopeDigestSha256,
      sourceScopeDigestCanonicalization:
        "Extract scoped $.sourceSkillId values, require ASCII, sort ascending by Unicode code unit, join with U+000A LF and no trailing newline, encode UTF-8, then emit lowercase SHA-256 hexadecimal.",
      targetRegistries: [
        "toolsSoftware",
        "platforms",
        "frameworksSdks",
        "programmingLanguages",
      ],
    },
    sourceDecisions,
    targetOperations: [...targetAdds.values()],
    relationshipOperations: [],
    unresolvedEditorialQueue,
    summary: {
      sourceSkillCount: 222,
      resolvedCandidateCount,
      deferredEditorialCount,
      actionCounts,
      confidenceCounts,
      targetAddCount: targetAdds.size,
      targetAmendCount: 0,
      targetDeprecateCount: 0,
      relationshipOperationCount: 0,
      arabicNativeReviewCount,
      publishReadyCount: 0,
      candidate1AddAccounting: accountCandidate1Adds(
        candidate1,
        targetAdds,
        sourceDecisions
      ),
    },
  }

  const destination = join(CURATION_DIR, `${WAVE_CANDIDATE2_ID}.json`)
  const result = writeImmutableJson(destination, overlay, {
    releaseId: WAVE_CANDIDATE2_ID,
  })

  const byAgent = writeAuditMatrices(auditRows)
  console.log(
    JSON.stringify(
      {
        path: result.path,
        sha256: result.sha256,
        summary: overlay.summary,
        auditRowCounts: {
          agentA: byAgent["agent-a"].length,
          agentB: byAgent["agent-b"].length,
          agentC: byAgent["agent-c"].length,
          agentD: byAgent["agent-d"].length,
          total:
            byAgent["agent-a"].length +
            byAgent["agent-b"].length +
            byAgent["agent-c"].length +
            byAgent["agent-d"].length,
        },
        deferred: unresolvedEditorialQueue.map((item) => item.sourceSkillId),
      },
      null,
      2
    )
  )
}

main()
