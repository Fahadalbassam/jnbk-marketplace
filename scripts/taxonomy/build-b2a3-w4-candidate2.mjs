#!/usr/bin/env node
/** Immutable W4 successor that contributes to W1-owned skill.subtitling. */
import { readFileSync } from "node:fs"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const C = "data/taxonomy/services/curation/"
const predecessorId =
  "service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09"
const candidateId =
  "service-vocabulary-domain-curation-wave4-writing-education-local-candidate-2026-08-09-2"
const registryId =
  "b2a3-wave4-writing-education-local-explicit-decision-registry-2026-08-09-2"
const review =
  "docs/release-reviews/2026-08-09_service-writing-education-local-vocabulary-wave4-candidate2-review.md"

const predecessor = JSON.parse(
  readFileSync(`${C}${predecessorId}.json`, "utf8")
)
const sourceDecisions = predecessor.sourceDecisions.map((decision) =>
  decision.sourceSkillId === "skill_subtitling"
    ? {
        ...decision,
        proposedAction: "MAP",
        targetIds: ["skill.subtitling"],
        targetRegistry: "skills",
        targetLayers: [
          {
            targetId: "skill.subtitling",
            registry: "skills",
            semanticRole: "capability",
          },
        ],
        reasonCode: "W1_CANONICAL_SUBTITLING_TARGET_MAP",
        rationale:
          "The W4 source Subtitling remains represented as language-work provenance and maps to the already-composed W1 canonical skill.subtitling target; W4 does not create a second target or duplicate W1 subtitle-language/output relationships.",
        evidenceReference: review,
        relationshipRequirements: [],
        notes:
          "W4 contributes source trace and writing/translation category applicability to the W1-owned canonical target; Arabic remains native-review-gated.",
      }
    : decision
)
const targetOperations = predecessor.targetOperations.filter(
  (operation) => operation.targetId !== "skill.subtitling"
)
if (predecessor.targetOperations.length - targetOperations.length !== 1) {
  throw new Error("Expected exactly one historical W4 skill.subtitling ADD")
}
const summary = {
  ...predecessor.summary,
  targetAddCount: targetOperations.filter(
    (operation) => operation.operation === "ADD"
  ).length,
}
const candidate = {
  ...predecessor,
  release: {
    ...predecessor.release,
    id: candidateId,
    version: "0.1.0-candidate.2",
  },
  decisionRegistryId: registryId,
  predecessorCandidateId: predecessorId,
  sourceDecisions,
  targetOperations,
  summary,
}
const registry = {
  schema: "b2a3-wave4-writing-education-local-explicit-decision-registry/v1",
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
