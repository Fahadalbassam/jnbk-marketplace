#!/usr/bin/env node
/** Immutable W3 boundary-correction successor derived from accepted candidate.2. */
import { readFileSync } from "node:fs"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const C = "data/taxonomy/services/curation/"
const predecessorId =
  "service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-2"
const candidateId =
  "service-vocabulary-domain-curation-wave3-software-data-candidate-2026-08-08-3"
const registryId =
  "b2a3-wave3-software-data-explicit-decision-registry-2026-08-08-3"
const review =
  "docs/release-reviews/2026-08-09_service-software-data-vocabulary-wave3-candidate3-review.md"

const predecessor = JSON.parse(
  readFileSync(`${C}${predecessorId}.json`, "utf8")
)

const corrections = new Map([
  [
    "skill_automation-testing",
    {
      proposedAction: "MERGE",
      reasonCode: "TEST_AUTOMATION_LITERAL_WORD_ORDER_EQUIVALENCE",
      rationale:
        "Automation Testing and Test Automation contain the same capability terms in reversed word order and are interchangeable in JNBK marketplace search and provider/client intent; merging them loses no useful provider or client distinction.",
    },
  ],
  [
    "skill_test-automation",
    {
      proposedAction: "MERGE",
      reasonCode: "TEST_AUTOMATION_LITERAL_WORD_ORDER_EQUIVALENCE",
      rationale:
        "Test Automation and Automation Testing contain the same capability terms in reversed word order and are interchangeable in JNBK marketplace search and provider/client intent; merging them loses no useful provider or client distinction.",
    },
  ],
  [
    "skill_data-pipeline",
    {
      proposedAction: "MERGE",
      reasonCode: "DATA_PIPELINE_LITERAL_SINGULAR_PLURAL_EQUIVALENCE",
      rationale:
        "Data Pipeline and Data Pipelines differ only by singular/plural inflection and are interchangeable for the same JNBK marketplace capability; merging them loses no useful provider or client distinction.",
    },
  ],
  [
    "skill_data-pipelines",
    {
      proposedAction: "MERGE",
      reasonCode: "DATA_PIPELINE_LITERAL_SINGULAR_PLURAL_EQUIVALENCE",
      rationale:
        "Data Pipelines and Data Pipeline differ only by plural/singular inflection and are interchangeable for the same JNBK marketplace capability; merging them loses no useful provider or client distinction.",
    },
  ],
  [
    "skill_performance-optimization",
    {
      proposedAction: "MAP",
      reasonCode: "PERFORMANCE_OPTIMIZATION_CANONICAL_CAPABILITY_MAP",
      rationale:
        "Performance Optimization maps directly to the shared canonical skill.performance-optimization capability. It is not asserted as a literal alias of Speed Optimization because performance also includes responsiveness, resource use, and stability.",
    },
  ],
  [
    "skill_speed-optimization",
    {
      proposedAction: "MAP",
      reasonCode: "SPEED_TO_PERFORMANCE_SHARED_CAPABILITY_MAP",
      rationale:
        "Speed Optimization maps to the broader shared skill.performance-optimization capability, but it is not a literal alias: speed is one performance dimension, so MAP preserves the source meaning without asserting interchangeability.",
    },
  ],
])

const sourceDecisions = predecessor.sourceDecisions.map((decision) => {
  const correction = corrections.get(decision.sourceSkillId)
  if (!correction) return decision
  return {
    ...decision,
    ...correction,
    evidenceReference: review,
    notes: `${decision.notes} Boundary-correction classification is explicit in candidate.3.`,
  }
})

if (sourceDecisions.filter((item) => corrections.has(item.sourceSkillId)).length !== 6) {
  throw new Error("Expected exactly six W3 MERGE-boundary source corrections")
}

const targetOperations = predecessor.targetOperations.map((operation) => {
  if (operation.targetId !== "skill.performance-optimization") return operation
  return {
    ...operation,
    aliases: {
      ...operation.aliases,
      en: operation.aliases.en.filter((alias) => alias !== "Speed Optimization"),
    },
  }
})

const actionCounts = {
  ...predecessor.summary.actionCounts,
  MAP: sourceDecisions.filter((item) => item.proposedAction === "MAP").length,
  MERGE: sourceDecisions.filter((item) => item.proposedAction === "MERGE").length,
}
const summary = { ...predecessor.summary, actionCounts }
const candidate = {
  ...predecessor,
  release: {
    ...predecessor.release,
    id: candidateId,
    version: "0.1.0-candidate.3",
  },
  decisionRegistryId: registryId,
  predecessorCandidateId: predecessorId,
  sourceDecisions,
  targetOperations,
  summary,
}
const registry = {
  schema: "b2a3-wave3-software-data-explicit-decision-registry/v1",
  id: registryId,
  candidateId,
  generatedAt: candidate.release.generatedAt,
  timezone: candidate.release.timezone,
  ownerApproved: false,
  runtimeActive: false,
  publishReady: false,
  authority: candidate.authority,
  scope: candidate.scope,
  decisions: sourceDecisions,
  summary,
}

writeImmutableJson(`${C}${candidateId}.json`, candidate, { releaseId: candidateId })
writeImmutableJson(`${C}${registryId}.json`, registry, { releaseId: registryId })
