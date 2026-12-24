/**
 * VNX1-B2A.2.3 — generate ADD disposition map and technical curation seal manifest.
 * Deterministic from immutable candidate.1/2/3 and registry bytes.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = process.cwd()
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")

const CANDIDATE1_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07"
const CANDIDATE2_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2"
const CANDIDATE3_ID =
  "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-3"
const REGISTRY_ID = "b2a2-wave1-technical-explicit-decision-registry-2026-08-07"
const DISPOSITION_MAP_ID = "b2a2-wave1-candidate1-add-disposition-map-2026-08-07"
const SEAL_MANIFEST_ID = "b2a2-wave1-technical-curation-seal-manifest-2026-08-07"

const RUN_ID = "2026-08-07_1717"
const GENERATED_AT = "2026-08-07"
const TIMEZONE = "Asia/Riyadh"

function sha256Path(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function buildDispositionEntries(candidate1, candidate3) {
  const c1Adds = candidate1.targetOperations.filter((op) => op.operation === "ADD")
  const c3AddIds = new Set(
    candidate3.targetOperations
      .filter((op) => op.operation === "ADD")
      .map((op) => op.targetId)
  )
  const deferred = new Set(
    candidate3.sourceDecisions
      .filter((d) => d.decisionStatus === "DEFERRED_EDITORIAL")
      .map((d) => d.sourceSkillId)
  )
  const byId = new Map(candidate3.sourceDecisions.map((d) => [d.sourceSkillId, d]))

  const entries = []
  let confirmedSameTarget = 0
  let correctedToTarget = 0
  let removedNoReplacement = 0
  let deferredWithSource = 0

  for (const add of c1Adds) {
    const srcIds = add.sourceDecisionIds ?? []
    let disposition
    let replacementTargetIds
    let reason

    if (srcIds.some((sourceSkillId) => deferred.has(sourceSkillId))) {
      disposition = "DEFERRED_WITH_SOURCE"
      replacementTargetIds = []
      reason =
        "Associated source decision(s) deferred editorial in candidate.3."
      deferredWithSource += 1
    } else if (c3AddIds.has(add.targetId)) {
      disposition = "CONFIRMED_SAME_TARGET"
      replacementTargetIds = [add.targetId]
      reason = "Candidate.1 ADD target retained unchanged in candidate.3."
      confirmedSameTarget += 1
    } else {
      const alternateTargets = new Set()
      for (const sourceSkillId of srcIds) {
        const decision = byId.get(sourceSkillId)
        if (decision?.decisionStatus !== "RESOLVED_CANDIDATE") {
          continue
        }
        for (const targetId of decision.targetIds) {
          if (c3AddIds.has(targetId)) {
            alternateTargets.add(targetId)
          }
        }
      }
      if (alternateTargets.size > 0) {
        disposition = "CORRECTED_TO_TARGET"
        replacementTargetIds = [...alternateTargets].sort((a, b) => a.localeCompare(b))
        reason =
          "Candidate.1 ADD target replaced by candidate.3 authority target(s) from associated source decisions."
        correctedToTarget += 1
      } else {
        disposition = "REMOVED_NO_REPLACEMENT"
        replacementTargetIds = []
        reason = "Candidate.1 ADD target removed without replacement in candidate.3."
        removedNoReplacement += 1
      }
    }

    entries.push({
      candidate1TargetId: add.targetId,
      candidate1Registry: add.registry,
      candidate1SourceDecisionIds: [...srcIds].sort((a, b) => a.localeCompare(b)),
      disposition,
      replacementTargetIds,
      reason,
    })
  }

  const partition =
    confirmedSameTarget +
    correctedToTarget +
    removedNoReplacement +
    deferredWithSource
  if (partition !== c1Adds.length) {
    throw new Error(
      `Disposition partition must equal ${c1Adds.length}, got ${partition}`
    )
  }

  return {
    entries,
    summary: {
      confirmedSameTarget,
      correctedToTarget,
      removedNoReplacement,
      deferredWithSource,
      entryCount: c1Adds.length,
    },
  }
}

function main() {
  const candidate1 = JSON.parse(
    readFileSync(join(CURATION_DIR, `${CANDIDATE1_ID}.json`), "utf8")
  )
  const candidate2 = JSON.parse(
    readFileSync(join(CURATION_DIR, `${CANDIDATE2_ID}.json`), "utf8")
  )
  const candidate3 = JSON.parse(
    readFileSync(join(CURATION_DIR, `${CANDIDATE3_ID}.json`), "utf8")
  )

  const candidate1Sha = sha256Path(join(CURATION_DIR, `${CANDIDATE1_ID}.json`))
  const candidate2Sha = sha256Path(join(CURATION_DIR, `${CANDIDATE2_ID}.json`))
  const candidate3Sha = sha256Path(join(CURATION_DIR, `${CANDIDATE3_ID}.json`))
  const registrySha = sha256Path(join(CURATION_DIR, `${REGISTRY_ID}.json`))

  const { entries, summary } = buildDispositionEntries(candidate1, candidate3)

  const dispositionMap = {
    schema: "b2a2-wave1-candidate1-add-disposition-map/v1",
    id: DISPOSITION_MAP_ID,
    generatedAt: GENERATED_AT,
    timezone: TIMEZONE,
    candidate1Id: CANDIDATE1_ID,
    candidate1Sha256: candidate1Sha,
    candidate3Id: CANDIDATE3_ID,
    candidate3Sha256: candidate3Sha,
    entryCount: entries.length,
    entries,
    summary,
  }

  const dispositionPath = join(CURATION_DIR, `${DISPOSITION_MAP_ID}.json`)
  const dispositionWritten = writeImmutableJson(dispositionPath, dispositionMap, {
    releaseId: DISPOSITION_MAP_ID,
  })

  const agentArtifacts = [
    {
      scope: "tools-software",
      taskId: "9e557a3c-cc76-433a-8d94-e49c2bdda72d",
      artifactPath: "docs/agent-runs/2026-08-07_1717_agent-a-tools-software-matrix.json",
      rowCount: 133,
    },
    {
      scope: "platform",
      taskId: "97bf5a27-adb7-4ff0-862e-6ac58bdf92c2",
      artifactPath: "docs/agent-runs/2026-08-07_1717_agent-b-platform-matrix.json",
      rowCount: 41,
    },
    {
      scope: "framework-runtime",
      taskId: "a4f43e16-0619-48c8-b007-6c18e21d7018",
      artifactPath: "docs/agent-runs/2026-08-07_1717_agent-c-framework-runtime-matrix.json",
      rowCount: 29,
    },
    {
      scope: "languages-adversarial",
      taskId: "d8e0a14a-99e9-4525-9d51-616e68d4dfc5",
      artifactPath:
        "docs/agent-runs/2026-08-07_1717_agent-d-languages-adversarial-matrix.json",
      rowCount: 19,
    },
  ]

  const agentAudits = agentArtifacts.map((artifact) => ({
    scope: artifact.scope,
    taskId: artifact.taskId,
    artifactPath: artifact.artifactPath,
    artifactSha256: sha256Path(join(ROOT, artifact.artifactPath)),
    rowCount: artifact.rowCount,
  }))

  const sealManifest = {
    schema: "b2a2-wave1-technical-curation-seal-manifest/v1",
    id: SEAL_MANIFEST_ID,
    runId: RUN_ID,
    generatedAt: GENERATED_AT,
    timezone: TIMEZONE,
    candidate1: {
      id: CANDIDATE1_ID,
      version: candidate1.release.version,
      sha256: candidate1Sha,
    },
    candidate2: {
      id: CANDIDATE2_ID,
      version: candidate2.release.version,
      sha256: candidate2Sha,
    },
    candidate3: {
      id: CANDIDATE3_ID,
      version: candidate3.release.version,
      sha256: candidate3Sha,
    },
    explicitDecisionRegistry: {
      id: REGISTRY_ID,
      sha256: registrySha,
      entryCount: 222,
    },
    candidate1AddDispositionMap: {
      id: DISPOSITION_MAP_ID,
      sha256: dispositionWritten.sha256,
      entryCount: entries.length,
    },
    agentAudits,
    ownerApproved: false,
    runtimeActive: false,
    publishReady: false,
    bundleComponent: false,
  }

  const sealPath = join(CURATION_DIR, `${SEAL_MANIFEST_ID}.json`)
  const sealWritten = writeImmutableJson(sealPath, sealManifest, {
    releaseId: SEAL_MANIFEST_ID,
  })

  console.log(
    JSON.stringify(
      {
        dispositionMap: {
          path: dispositionWritten.path,
          sha256: dispositionWritten.sha256,
          entryCount: entries.length,
          summary,
        },
        sealManifest: {
          path: sealWritten.path,
          sha256: sealWritten.sha256,
        },
        agentAudits,
      },
      null,
      2
    )
  )
}

main()
