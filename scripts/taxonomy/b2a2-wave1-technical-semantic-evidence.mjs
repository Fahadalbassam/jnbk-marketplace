/**
 * VNX1-B2A.2.2 — Explicit per-source decision authority for technical wave 1.
 * Heuristic inferSemanticLayer() is removed; every source requires registry entry.
 */
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const REGISTRY_PATH = join(
  ROOT,
  "data/taxonomy/services/curation/b2a2-wave1-technical-explicit-decision-registry-2026-08-07.json"
)

let cachedRegistry = null

export function loadExplicitDecisionRegistry() {
  if (cachedRegistry) {
    return cachedRegistry
  }
  const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"))
  const byId = new Map(registry.decisions.map((entry) => [entry.sourceSkillId, entry]))
  if (byId.size !== 222) {
    throw new Error(`Explicit decision registry must contain 222 entries, found ${byId.size}`)
  }
  cachedRegistry = { registry, byId }
  return cachedRegistry
}

export function layerFromTargetId(targetId) {
  const prefix = targetId.includes(".")
    ? targetId.slice(0, targetId.indexOf("."))
    : targetId
  const map = {
    skill: "skills",
    tool: "toolsSoftware",
    platform: "platforms",
    framework: "frameworksSdks",
    "programming-language": "programmingLanguages",
  }
  const layer = map[prefix]
  if (!layer) {
    throw new Error(`Unknown target prefix for ${targetId}`)
  }
  return layer
}

function auditDecision(explicit) {
  if (explicit.decisionStatus === "DEFERRED_EDITORIAL") {
    return "DEFER"
  }
  if (explicit.proposedAction === "MERGE") {
    return "MERGE"
  }
  if (explicit.reasonCode === "BASE_TARGET_CONFIRMED") {
    return "CONFIRMED"
  }
  return "RECLASSIFY"
}

/**
 * Build reviewed semantic disposition for one technical source row from explicit registry.
 * @param {object} row migration row
 * @param {Map<string, object>} baseTargets
 * @param {object|null} candidate1Decision
 */
export function buildSemanticDisposition(row, baseTargets, candidate1Decision) {
  const { byId } = loadExplicitDecisionRegistry()
  const explicit = byId.get(row.sourceSkillId)
  if (!explicit) {
    throw new Error(`Missing explicit decision for ${row.sourceSkillId}`)
  }

  const auditBase = {
    sourceSkillId: row.sourceSkillId,
    legacyType: row.sourceType,
    enLabel: row.sourceLabels.en,
    currentCandidate1Target: candidate1Decision?.targetIds?.[0] ?? null,
    arabicReviewRequired: true,
    notes: "",
  }

  const decision = auditDecision(explicit)

  if (explicit.decisionStatus === "DEFERRED_EDITORIAL") {
    return {
      ...auditBase,
      proposedRegistry: null,
      proposedCanonicalTarget: null,
      decision: "DEFER",
      confidence: explicit.confidence,
      evidenceKind: explicit.evidenceKind,
      evidenceReference: explicit.evidenceReference,
      rationale: explicit.rationale,
      disposition: {
        decisionStatus: "DEFERRED_EDITORIAL",
        proposedAction: "REVIEW_REQUIRED",
        targetIds: [],
        targetRegistry: null,
        confidence: explicit.confidence,
        reasonCode: explicit.reasonCode,
        rationale: explicit.rationale,
        evidenceKind: explicit.evidenceKind,
        evidenceReference: explicit.evidenceReference,
        curationEvidenceClassification: explicit.curationEvidenceClassification,
      },
    }
  }

  const targetId = explicit.targetIds[0] ?? null
  const layer = explicit.targetRegistry ?? (targetId ? layerFromTargetId(targetId) : null)

  return {
    ...auditBase,
    proposedRegistry: layer,
    proposedCanonicalTarget: targetId,
    decision,
    confidence: explicit.confidence,
    evidenceKind: explicit.evidenceKind,
    evidenceReference: explicit.evidenceReference,
    rationale: explicit.rationale,
    disposition: {
      decisionStatus: "RESOLVED_CANDIDATE",
      proposedAction: explicit.proposedAction,
      targetIds: [...explicit.targetIds],
      targetRegistry: explicit.targetRegistry,
      confidence: explicit.confidence,
      reasonCode: explicit.reasonCode,
      rationale: explicit.rationale,
      evidenceKind: explicit.evidenceKind,
      evidenceReference: explicit.evidenceReference,
      curationEvidenceClassification: explicit.curationEvidenceClassification,
    },
  }
}

export function assignAgentScope(sourceType) {
  if (sourceType === "tool") return "agent-a"
  if (sourceType === "platform") return "agent-b"
  if (sourceType === "framework" || sourceType === "runtime") return "agent-c"
  return "agent-d"
}

export function assertRegistryCoversSourceSkillIds(sourceSkillIds) {
  const { byId } = loadExplicitDecisionRegistry()
  for (const sourceSkillId of sourceSkillIds) {
    if (!byId.has(sourceSkillId)) {
      throw new Error(`Explicit registry missing sourceSkillId ${sourceSkillId}`)
    }
  }
}
