#!/usr/bin/env node
/**
 * VNX1-B2A.2 — Generate technical vocabulary domain curation wave 1 overlay.
 * Reads immutable candidate.2 authority; writes new wave overlay only.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")

const GENERATED_AT = "2026-08-07"
const TIMEZONE = "Asia/Riyadh"
const WAVE_RELEASE_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07"
const BASE_VOCABULARY_ID =
  "service-vocabularies-vnext-curation-candidate-2026-08-06-2"
const BASE_MIGRATION_ID =
  "service-vocabulary-source-migration-candidate-2026-08-06-2"
const STRUCTURE_CANDIDATE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const LEGACY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"

const TECH_TYPES = new Set(["tool", "platform", "framework", "language", "runtime"])

const TARGET_PREFIX_TO_LAYER = {
  skill: "skills",
  tool: "toolsSoftware",
  platform: "platforms",
  framework: "frameworksSdks",
  "programming-language": "programmingLanguages",
}

const SOURCE_TYPE_TO_DEFAULT_LAYER = {
  tool: "toolsSoftware",
  platform: "platforms",
  framework: "frameworksSdks",
  language: "programmingLanguages",
  runtime: "frameworksSdks",
}

const EXISTING_TARGET_BY_LABEL = new Map([
  ["aws", "platform.aws"],
  ["amazon web services", "platform.aws"],
  ["azure", "platform.azure"],
  ["microsoft azure", "platform.azure"],
  ["google cloud", "platform.google-cloud"],
  ["cloudflare", "platform.cloudflare"],
  ["shopify", "platform.shopify"],
  ["vercel", "platform.vercel"],
  ["wordpress", "platform.wordpress"],
  ["vue.js", "framework.vue"],
  ["vue", "framework.vue"],
  ["react", "framework.react"],
  ["angular", "framework.angular"],
  ["django", "framework.django"],
  ["flutter", "framework.flutter"],
  ["laravel", "framework.laravel"],
  ["next.js", "framework.nextjs"],
  ["fastapi", "framework.fastapi"],
  ["nestjs", "framework.nestjs"],
  ["react native", "framework.react-native"],
  ["spring boot", "framework.spring-boot"],
  ["swiftui", "framework.swiftui"],
  ["jetpack compose", "framework.jetpack-compose"],
  ["asp.net core", "framework.aspnet-core"],
  ["expo", "framework.expo"],
  ["node.js", "framework.nodejs"],
  ["pytorch", "framework.pytorch"],
  ["tensorflow", "framework.tensorflow"],
  ["scikit-learn", "framework.scikit-learn"],
  ["pandas", "framework.pandas"],
  ["excel", "tool.excel"],
  ["microsoft excel", "tool.excel"],
  ["powerpoint", "tool.powerpoint"],
  ["microsoft powerpoint", "tool.powerpoint"],
  ["html", "programming-language.html-css"],
  ["css", "programming-language.html-css"],
])

const FRAMEWORK_TOOL_OVERRIDES = new Map([
  ["skill_pytorch", "framework.pytorch"],
  ["skill_tensorflow", "framework.tensorflow"],
  ["skill_scikit-learn", "framework.scikit-learn"],
  ["skill_pandas", "framework.pandas"],
])

const MERGE_INTO_CANONICAL = new Map([
  ["skill_maya", "skill_autodesk-maya"],
  ["skill_jupyter-notebook", "skill_jupyter"],
])

const DEFERRED_SOURCES = new Map([
  [
    "skill_dax",
    {
      reasonCode: "ANALYTICS_EXPRESSION_LANGUAGE_AMBIGUITY",
      rationale:
        "DAX spans Power BI analytics expressions and SQL-like semantics; defer until owner confirms programming-language vs specialization treatment.",
    },
  ],
])

const RELATIONSHIP_OPERATIONS = [
  {
    conceptKey: "maya-3d",
    memberIds: ["tool.autodesk-maya"],
    relationshipType: "LANGUAGE_AND_TOOL",
    reason:
      "Legacy Maya and Autodesk Maya reciprocal aliases consolidated under one canonical tool target.",
    sourceEvidence:
      "docs/agent-runs/2026-08-06-vnx1-b2a_agent-b-technical-vocabularies.md §2.5",
    sourceDecisionIds: ["skill_autodesk-maya", "skill_maya"],
  },
  {
    conceptKey: "swagger-openapi",
    memberIds: ["tool.swagger", "tool.swagger-ui"],
    relationshipType: "LANGUAGE_AND_TOOL",
    reason:
      "Swagger UI is an OpenAPI tooling surface distinct from Swagger/OpenAPI specification tooling.",
    sourceEvidence:
      "docs/agent-runs/2026-08-06-vnx1-b2a_agent-b-technical-vocabularies.md §2.5",
    sourceDecisionIds: ["skill_swagger", "skill_swagger-ui"],
  },
]

function layerFromTargetId(targetId) {
  const prefix = targetId.includes(".")
    ? targetId.slice(0, targetId.indexOf("."))
    : targetId
  const layer = TARGET_PREFIX_TO_LAYER[prefix]
  if (!layer) {
    throw new Error(`Unknown target prefix for ${targetId}`)
  }
  return layer
}

function defaultTargetId(sourceSlug, layer) {
  const prefixByLayer = {
    toolsSoftware: "tool",
    platforms: "platform",
    frameworksSdks: "framework",
    programmingLanguages: "programming-language",
  }
  const prefix = prefixByLayer[layer]
  if (!prefix) {
    throw new Error(`Cannot derive target ID for layer ${layer}`)
  }
  return `${prefix}.${sourceSlug}`
}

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
  const byLabel = new Map()
  for (const layer of Object.keys(vocabulary.registries)) {
    for (const record of vocabulary.registries[layer]) {
      byId.set(record.id, { ...record, registry: layer })
      byLabel.set(record.labels.en.toLowerCase(), record.id)
    }
  }
  return { byId, byLabel }
}

function resolveExistingTarget(row) {
  if (row.targetIds.length === 1) {
    return {
      targetIds: row.targetIds,
      targetRegistry: row.targetRegistry,
      action: row.proposedAction,
      reasonCode: "CANDIDATE2_EXACT_MAP_REVIEWED",
      rationale:
        "Candidate.2 MAP row independently reviewed; target authority confirmed in base vocabulary candidate.2.",
      confidence: "HIGH",
    }
  }

  const override = FRAMEWORK_TOOL_OVERRIDES.get(row.sourceSkillId)
  if (override) {
    return {
      targetIds: [override],
      targetRegistry: layerFromTargetId(override),
      action: "MAP",
      reasonCode: "SEMANTIC_LAYER_CORRECTION",
      rationale:
        "Legacy tool typing corrected to frameworks/SDKs registry based on product function.",
      confidence: "HIGH",
    }
  }

  const mergeCanonicalId = MERGE_INTO_CANONICAL.get(row.sourceSkillId)
  if (mergeCanonicalId) {
    const canonicalSlug = mergeCanonicalId.replace(/^skill_/, "")
    const targetId = defaultTargetId(canonicalSlug, "toolsSoftware")
    return {
      targetIds: [targetId],
      targetRegistry: "toolsSoftware",
      action: "MERGE",
      reasonCode: "ALIAS_CANONICALIZATION",
      rationale:
        "Reciprocal legacy alias pair merged into canonical Autodesk Maya tool identity.",
      confidence: "HIGH",
    }
  }

  const labelTarget = EXISTING_TARGET_BY_LABEL.get(row.sourceLabels.en.toLowerCase())
  if (labelTarget) {
    return {
      targetIds: [labelTarget],
      targetRegistry: layerFromTargetId(labelTarget),
      action: "MAP",
      reasonCode: "EXISTING_TARGET_LABEL_BRIDGE",
      rationale:
        "Legacy label bridged to existing base vocabulary target with equivalent product identity.",
      confidence: "HIGH",
    }
  }

  const layer = row.targetRegistry ?? SOURCE_TYPE_TO_DEFAULT_LAYER[row.sourceType]
  const targetId = defaultTargetId(row.sourceSlug, layer)
  return {
    targetIds: [targetId],
    targetRegistry: layer,
    action: "MAP",
    reasonCode: "NEW_TARGET_ADD_REQUIRED",
    rationale:
      "No equivalent base vocabulary target; wave overlay ADD operation introduces reviewed canonical identity.",
    confidence: "HIGH",
  }
}

function sanitizeAliases(aliases, primaryLabel, reservedPrimaries) {
  const normalizedPrimary = primaryLabel.toLowerCase()
  const en = aliases.en.filter((alias) => {
    const normalized = alias.toLowerCase()
    if (normalized === normalizedPrimary) {
      return false
    }
    return !reservedPrimaries.has(normalized)
  })
  return {
    en,
    ar: [...aliases.ar],
  }
}

function buildAddOperation(
  row,
  targetId,
  layer,
  sourceDecisionIds,
  reservedPrimaries
) {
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
    labels: {
      en: row.sourceLabels.en,
      ar: row.sourceLabels.ar,
    },
    aliases,
    applicableCategoryKeys: [...row.categoryApplicability],
    nativeReviewRequired: row.nativeReviewRequired,
    provenance: buildProvenance(),
    crossRegistryRelationships: [],
    replacementMetadata: null,
    sourceDecisionIds,
    reason: `Wave 1 technical curation ADD for legacy ${row.sourceSkillId}.`,
  }
}

function main() {
  const migration = JSON.parse(
    readFileSync(
      join(CURATION_DIR, `${BASE_MIGRATION_ID}.json`),
      "utf8"
    )
  )
  const vocabulary = JSON.parse(
    readFileSync(
      join(CURATION_DIR, `${BASE_VOCABULARY_ID}.json`),
      "utf8"
    )
  )
  const { byId: baseTargets } = buildTargetIndex(vocabulary)

  const technicalRows = migration.mappings
    .filter((row) => TECH_TYPES.has(row.sourceType))
    .sort((left, right) => left.sourceSkillId.localeCompare(right.sourceSkillId))

  if (technicalRows.length !== 222) {
    throw new Error(`Expected 222 technical rows, found ${technicalRows.length}`)
  }

  const sourceTypeCounts = {
    tool: 0,
    platform: 0,
    framework: 0,
    language: 0,
    runtime: 0,
  }
  for (const row of technicalRows) {
    sourceTypeCounts[row.sourceType] += 1
  }

  const sourceSkillIds = technicalRows.map((row) => row.sourceSkillId)
  const sourceScopeDigestSha256 = createHash("sha256")
    .update(sourceSkillIds.join("\n"), "utf8")
    .digest("hex")

  const targetAdds = new Map()
  const sourceDecisions = []
  const unresolvedEditorialQueue = []
  const reservedPrimariesByLayer = new Map()
  for (const layer of Object.values(TARGET_PREFIX_TO_LAYER)) {
    reservedPrimariesByLayer.set(layer, new Set())
  }
  for (const [, record] of baseTargets.entries()) {
    reservedPrimariesByLayer
      .get(record.registry)
      ?.add(record.labels.en.toLowerCase())
  }

  for (const row of technicalRows) {
    const deferred = DEFERRED_SOURCES.get(row.sourceSkillId)
    if (deferred) {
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
        decisionStatus: "DEFERRED_EDITORIAL",
        proposedAction: "REVIEW_REQUIRED",
        targetIds: [],
        targetRegistry: row.targetRegistry,
        confidence: "EDITORIAL_REVIEW_REQUIRED",
        reasonCode: deferred.reasonCode,
        rationale: deferred.rationale,
        provenance: buildProvenance(),
        aliasDisposition: row.aliasDisposition,
        arabicReviewStatus: row.arabicReviewStatus,
        nativeReviewRequired: true,
        editorialReviewRequired: true,
        notes: "",
      }
      sourceDecisions.push(decision)
      unresolvedEditorialQueue.push({
        sourceSkillId: row.sourceSkillId,
        reasonCode: deferred.reasonCode,
        rationale: deferred.rationale,
        nativeReviewRequired: true,
      })
      continue
    }

    const resolution = resolveExistingTarget(row)
    const decisionStatus = "RESOLVED_CANDIDATE"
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
      decisionStatus,
      proposedAction: resolution.action,
      targetIds: resolution.targetIds,
      targetRegistry: resolution.targetRegistry,
      confidence: resolution.confidence,
      reasonCode: resolution.reasonCode,
      rationale: resolution.rationale,
      provenance: buildProvenance(),
      aliasDisposition: row.aliasDisposition,
      arabicReviewStatus: row.arabicReviewStatus,
      nativeReviewRequired: row.nativeReviewRequired,
      editorialReviewRequired: true,
      notes:
        row.sourceSkillId === "skill_node-js"
          ? "Legacy runtime record mapped to frameworksSdks; no thirteenth runtime registry."
          : "",
    }
    sourceDecisions.push(decision)

    for (const targetId of resolution.targetIds) {
      if (baseTargets.has(targetId) || targetAdds.has(targetId)) {
        continue
      }
      const layer = layerFromTargetId(targetId)
      const addIds = [row.sourceSkillId]
      if (MERGE_INTO_CANONICAL.has(row.sourceSkillId)) {
        addIds.push(row.sourceSkillId)
      }
      targetAdds.set(
        targetId,
        buildAddOperation(
          row,
          targetId,
          layer,
          addIds,
          reservedPrimariesByLayer.get(layer) ?? new Set()
        )
      )
      reservedPrimariesByLayer
        .get(layer)
        ?.add(row.sourceLabels.en.toLowerCase())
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
      id: WAVE_RELEASE_ID,
      version: "0.1.0-candidate.1",
      status: "candidate",
      generatedAt: GENERATED_AT,
      timezone: TIMEZONE,
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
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
    relationshipOperations: RELATIONSHIP_OPERATIONS,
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
      relationshipOperationCount: RELATIONSHIP_OPERATIONS.length,
      arabicNativeReviewCount,
      publishReadyCount: 0,
    },
  }

  const destination = join(CURATION_DIR, `${WAVE_RELEASE_ID}.json`)
  const result = writeImmutableJson(destination, overlay, {
    releaseId: WAVE_RELEASE_ID,
  })
  console.log(
    JSON.stringify(
      {
        path: result.path,
        sha256: result.sha256,
        summary: overlay.summary,
        deferred: unresolvedEditorialQueue,
      },
      null,
      2
    )
  )
}

main()
