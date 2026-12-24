import { createHash } from "node:crypto"

import type { ServiceVocabularyRegistryLayer } from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  B2A2_EXPLICIT_DECISION_REGISTRY_ID,
  B2A2_WAVE1_CANDIDATE1_SHA256,
  B2A2_WAVE1_CANDIDATE2_SHA256,
  B2A2_WAVE1_CANDIDATE2_RELEASE_ID,
  B2A2_WAVE1_CANDIDATE3_RELEASE_ID,
  B2A2_WAVE1_RELEASE_ID,
  type ServiceVocabularyDomainCurationWaveCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-domain-curation-types"

export const B2A2_WAVE1_CANDIDATE3_SHA256 =
  "d7eeda5840412950cb0996487bb73e199dd4161ff9c514a3de3ab42c0878c311"

export const B2A2_EXPLICIT_DECISION_REGISTRY_SHA256 =
  "c456008d4fe9691a64d4adabe4496b07bac0edc7175b4a79ef683dc7bd9f1b6f"

export const B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_ID =
  "b2a2-wave1-candidate1-add-disposition-map-2026-08-07"

export const B2A2_TECHNICAL_CURATION_SEAL_MANIFEST_ID =
  "b2a2-wave1-technical-curation-seal-manifest-2026-08-07"

export const B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_SHA256 =
  "7b89d2685afad7dd1d2bdaf7cc04e56e09adbe0edd7857753755ecdae5cb1283"

export const B2A2_TECHNICAL_CURATION_SEAL_MANIFEST_SHA256 =
  "9fbbf93ac1607ec00516366950ec6daca358b8e60b72949e0c22e9f762a0f5f3"

export const B2A2_AGENT_AUDIT_MATRIX_SHAS = {
  "docs/agent-runs/2026-08-07_1717_agent-a-tools-software-matrix.json":
    "e5381aca25961840d1da1e76700ed5c82423264f18e1ee1687d953e9603bd383",
  "docs/agent-runs/2026-08-07_1717_agent-b-platform-matrix.json":
    "acda2663fe9ea9c75201b97fbb390d709290e9935c9f7a5d15cfce3b3722e149",
  "docs/agent-runs/2026-08-07_1717_agent-c-framework-runtime-matrix.json":
    "f8e32bb2fceb548885c7a4a2c96a4565b5e97917aaee1e0540b3153ebeea4dcd",
  "docs/agent-runs/2026-08-07_1717_agent-d-languages-adversarial-matrix.json":
    "0835f047e2c1eb58ca6c6301801e0e702fc1190ac06fbeef168a5f739d3d81d9",
} as const

export type B2A2Candidate1AddDisposition =
  | "CONFIRMED_SAME_TARGET"
  | "CORRECTED_TO_TARGET"
  | "REMOVED_NO_REPLACEMENT"
  | "DEFERRED_WITH_SOURCE"

export type B2A2ExplicitDecisionRegistryRow = Readonly<{
  sourceSkillId: string
  decisionStatus: string
  proposedAction: string
  targetIds: readonly string[]
  targetRegistry: string | null
  confidence: string
  reasonCode: string
  rationale: string
  evidenceKind?: string
  evidenceReference?: string
  curationEvidenceClassification?: string
  nativeReviewRequired: boolean
}>

export type B2A2ExplicitDecisionRegistry = Readonly<{
  schema: string
  id: string
  decisions: readonly B2A2ExplicitDecisionRegistryRow[]
}>

export type B2A2Candidate1AddDispositionEntry = Readonly<{
  candidate1TargetId: string
  candidate1Registry: ServiceVocabularyRegistryLayer
  candidate1SourceDecisionIds: readonly string[]
  disposition: B2A2Candidate1AddDisposition
  replacementTargetIds: readonly string[]
  reason: string
}>

export type B2A2Candidate1AddDispositionMap = Readonly<{
  schema: string
  id: string
  generatedAt: string
  timezone: string
  candidate1Id: string
  candidate1Sha256: string
  candidate3Id: string
  candidate3Sha256: string
  entryCount: number
  entries: readonly B2A2Candidate1AddDispositionEntry[]
  summary: Readonly<{
    confirmedSameTarget: number
    correctedToTarget: number
    removedNoReplacement: number
    deferredWithSource: number
    entryCount: number
  }>
}>

export type B2A2TechnicalCurationSealManifest = Readonly<{
  schema: string
  id: string
  runId: string
  generatedAt: string
  timezone: string
  candidate1: Readonly<{ id: string; version: string; sha256: string }>
  candidate2: Readonly<{ id: string; version: string; sha256: string }>
  candidate3: Readonly<{ id: string; version: string; sha256: string }>
  explicitDecisionRegistry: Readonly<{
    id: string
    sha256: string
    entryCount: number
  }>
  candidate1AddDispositionMap: Readonly<{
    id: string
    sha256: string
    entryCount: number
  }>
  agentAudits: readonly Readonly<{
    scope: string
    taskId: string
    artifactPath: string
    artifactSha256: string
    rowCount: number
  }>[]
  ownerApproved: false
  runtimeActive: false
  publishReady: false
  bundleComponent: false
}>

export class B2A2TechnicalCurationSealValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "B2A2TechnicalCurationSealValidationError"
  }
}

function reject(message: string): never {
  throw new B2A2TechnicalCurationSealValidationError(message)
}

function normalizedSortedKeySet(values: readonly string[]): string[] {
  return [...values].sort((left, right) => left.localeCompare(right))
}

function readStringArray(
  value: unknown,
  context: string,
  options: Readonly<{ unique?: boolean }> = {}
): readonly string[] {
  if (!Array.isArray(value)) {
    reject(`${context}: must be an array`)
  }
  const items: string[] = []
  const seen = new Set<string>()
  for (const [index, entry] of value.entries()) {
    if (typeof entry !== "string" || entry.length === 0) {
      reject(`${context}[${index}]: must be a non-empty string`)
    }
    if (options.unique) {
      if (seen.has(entry)) {
        reject(`${context}: duplicate value ${entry}`)
      }
      seen.add(entry)
    }
    items.push(entry)
  }
  return items
}

function registryBindingFields(
  row: B2A2ExplicitDecisionRegistryRow
): Record<string, unknown> {
  return {
    sourceSkillId: row.sourceSkillId,
    decisionStatus: row.decisionStatus,
    proposedAction: row.proposedAction,
    targetIds: normalizedSortedKeySet(row.targetIds),
    targetRegistry: row.targetRegistry,
    confidence: row.confidence,
    reasonCode: row.reasonCode,
    rationale: row.rationale,
    evidenceKind: row.evidenceKind ?? null,
    evidenceReference: row.evidenceReference ?? null,
    curationEvidenceClassification: row.curationEvidenceClassification ?? null,
    nativeReviewRequired: row.nativeReviewRequired,
  }
}

function candidate3BindingFields(
  decision: ServiceVocabularyDomainCurationWaveCandidate["sourceDecisions"][number]
): Record<string, unknown> {
  return {
    sourceSkillId: decision.sourceSkillId,
    decisionStatus: decision.decisionStatus,
    proposedAction: decision.proposedAction,
    targetIds: normalizedSortedKeySet(decision.targetIds),
    targetRegistry: decision.targetRegistry,
    confidence: decision.confidence,
    reasonCode: decision.reasonCode,
    rationale: decision.rationale,
    evidenceKind: decision.evidenceKind ?? null,
    evidenceReference: decision.evidenceReference ?? null,
    curationEvidenceClassification: decision.curationEvidenceClassification ?? null,
    nativeReviewRequired: decision.nativeReviewRequired,
  }
}

export function validateRegistryCandidate3ExactBinding(
  registry: B2A2ExplicitDecisionRegistry,
  candidate3: ServiceVocabularyDomainCurationWaveCandidate
): void {
  if (registry.id !== B2A2_EXPLICIT_DECISION_REGISTRY_ID) {
    reject("explicit registry id mismatch")
  }
  if (registry.decisions.length !== 222) {
    reject("explicit registry must contain exactly 222 decisions")
  }

  const registryById = new Map<string, B2A2ExplicitDecisionRegistryRow>()
  for (const row of registry.decisions) {
    if (registryById.has(row.sourceSkillId)) {
      reject(`duplicate registry row for ${row.sourceSkillId}`)
    }
    registryById.set(row.sourceSkillId, row)
  }

  const candidate3ById = new Map(
    candidate3.sourceDecisions.map((decision) => [decision.sourceSkillId, decision])
  )
  if (candidate3ById.size !== 222) {
    reject("candidate.3 must contain exactly 222 source decisions")
  }

  for (const sourceSkillId of registryById.keys()) {
    if (!candidate3ById.has(sourceSkillId)) {
      reject(`candidate.3 missing registry sourceSkillId ${sourceSkillId}`)
    }
  }
  for (const sourceSkillId of candidate3ById.keys()) {
    if (!registryById.has(sourceSkillId)) {
      reject(`registry missing candidate.3 sourceSkillId ${sourceSkillId}`)
    }
  }

  for (const [sourceSkillId, registryRow] of registryById.entries()) {
    const candidateDecision = candidate3ById.get(sourceSkillId)!
    const registryFields = registryBindingFields(registryRow)
    const candidateFields = candidate3BindingFields(candidateDecision)
    if (JSON.stringify(registryFields) !== JSON.stringify(candidateFields)) {
      reject(`candidate.3 authority drift for ${sourceSkillId}`)
    }
  }
}

const DISPOSITION_VALUES = new Set<B2A2Candidate1AddDisposition>([
  "CONFIRMED_SAME_TARGET",
  "CORRECTED_TO_TARGET",
  "REMOVED_NO_REPLACEMENT",
  "DEFERRED_WITH_SOURCE",
])

export function validateCandidate1AddDispositionMap(
  map: B2A2Candidate1AddDispositionMap,
  candidate1: ServiceVocabularyDomainCurationWaveCandidate,
  candidate3: ServiceVocabularyDomainCurationWaveCandidate
): void {
  if (map.id !== B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_ID) {
    reject("disposition map id mismatch")
  }
  if (map.candidate1Id !== B2A2_WAVE1_RELEASE_ID) {
    reject("disposition map candidate1Id mismatch")
  }
  if (map.candidate3Id !== B2A2_WAVE1_CANDIDATE3_RELEASE_ID) {
    reject("disposition map candidate3Id mismatch")
  }
  if (map.candidate1Sha256 !== B2A2_WAVE1_CANDIDATE1_SHA256) {
    reject("disposition map candidate1Sha256 mismatch")
  }
  if (map.candidate3Sha256 !== B2A2_WAVE1_CANDIDATE3_SHA256) {
    reject("disposition map candidate3Sha256 mismatch")
  }

  const c1Adds = candidate1.targetOperations.filter((op) => op.operation === "ADD")
  if (c1Adds.length !== 148) {
    reject("candidate.1 must contain exactly 148 ADD operations")
  }

  const c1AddByTarget = new Map(
    c1Adds.map((op) => [op.targetId, op])
  )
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
  const candidate3ById = new Map(
    candidate3.sourceDecisions.map((d) => [d.sourceSkillId, d])
  )

  if (map.entries.length !== 148) {
    reject("disposition map must contain exactly 148 entries")
  }
  if (map.entryCount !== 148) {
    reject("disposition map entryCount must be 148")
  }

  const seenTargets = new Set<string>()
  let confirmedSameTarget = 0
  let correctedToTarget = 0
  let removedNoReplacement = 0
  let deferredWithSource = 0

  for (const [index, entry] of map.entries.entries()) {
    const context = `entries[${index}]`
    if (!DISPOSITION_VALUES.has(entry.disposition)) {
      reject(`${context}: invalid disposition ${entry.disposition}`)
    }

    const c1Add = c1AddByTarget.get(entry.candidate1TargetId)
    if (!c1Add) {
      reject(`${context}: fabricated candidate1TargetId ${entry.candidate1TargetId}`)
    }
    if (seenTargets.has(entry.candidate1TargetId)) {
      reject(`${context}: duplicate candidate1TargetId ${entry.candidate1TargetId}`)
    }
    seenTargets.add(entry.candidate1TargetId)

    if (entry.candidate1Registry !== c1Add!.registry) {
      reject(`${context}: candidate1Registry mismatch for ${entry.candidate1TargetId}`)
    }

    const expectedSourceIds = normalizedSortedKeySet(c1Add!.sourceDecisionIds)
    const actualSourceIds = normalizedSortedKeySet(entry.candidate1SourceDecisionIds)
    if (JSON.stringify(expectedSourceIds) !== JSON.stringify(actualSourceIds)) {
      reject(`${context}: candidate1SourceDecisionIds mismatch for ${entry.candidate1TargetId}`)
    }

    const replacementIds = readStringArray(
      entry.replacementTargetIds,
      `${context}.replacementTargetIds`
    )

    switch (entry.disposition) {
      case "CONFIRMED_SAME_TARGET":
        if (!c3AddIds.has(entry.candidate1TargetId)) {
          reject(`${context}: CONFIRMED_SAME_TARGET requires candidate.3 ADD`)
        }
        if (
          replacementIds.length !== 1 ||
          replacementIds[0] !== entry.candidate1TargetId
        ) {
          reject(`${context}: CONFIRMED_SAME_TARGET replacementTargetIds must be [candidate1TargetId]`)
        }
        confirmedSameTarget += 1
        break
      case "CORRECTED_TO_TARGET":
        if (c3AddIds.has(entry.candidate1TargetId)) {
          reject(`${context}: CORRECTED_TO_TARGET requires candidate.1 target absent from candidate.3 ADD`)
        }
        if (replacementIds.length === 0) {
          reject(`${context}: CORRECTED_TO_TARGET requires non-empty replacementTargetIds`)
        }
        for (const replacementId of replacementIds) {
          if (!c3AddIds.has(replacementId)) {
            reject(`${context}: replacement target ${replacementId} missing from candidate.3 ADD`)
          }
        }
        for (const replacementId of replacementIds) {
          const traced = actualSourceIds.some((sourceSkillId) => {
            const decision = candidate3ById.get(sourceSkillId)
            return decision?.targetIds.includes(replacementId)
          })
          if (!traced) {
            reject(
              `${context}: replacement target ${replacementId} does not trace to associated source decisions`
            )
          }
        }
        correctedToTarget += 1
        break
      case "REMOVED_NO_REPLACEMENT":
        if (replacementIds.length !== 0) {
          reject(`${context}: REMOVED_NO_REPLACEMENT requires empty replacementTargetIds`)
        }
        removedNoReplacement += 1
        break
      case "DEFERRED_WITH_SOURCE":
        const hasDeferred = actualSourceIds.some((sourceSkillId) =>
          deferred.has(sourceSkillId)
        )
        if (!hasDeferred) {
          reject(`${context}: DEFERRED_WITH_SOURCE requires deferred associated source`)
        }
        if (replacementIds.length > 0) {
          for (const replacementId of replacementIds) {
            if (!c3AddIds.has(replacementId)) {
              reject(`${context}: deferred replacement target ${replacementId} missing from candidate.3 ADD`)
            }
          }
        }
        deferredWithSource += 1
        break
    }
  }

  for (const add of c1Adds) {
    if (!seenTargets.has(add.targetId)) {
      reject(`missing disposition map entry for candidate.1 ADD ${add.targetId}`)
    }
  }

  const partition =
    confirmedSameTarget +
    correctedToTarget +
    removedNoReplacement +
    deferredWithSource
  if (partition !== 148) {
    reject(`disposition partition must equal 148, got ${partition}`)
  }

  if (map.summary.confirmedSameTarget !== confirmedSameTarget) {
    reject("summary.confirmedSameTarget mismatch")
  }
  if (map.summary.correctedToTarget !== correctedToTarget) {
    reject("summary.correctedToTarget mismatch")
  }
  if (map.summary.removedNoReplacement !== removedNoReplacement) {
    reject("summary.removedNoReplacement mismatch")
  }
  if (map.summary.deferredWithSource !== deferredWithSource) {
    reject("summary.deferredWithSource mismatch")
  }
  if (map.summary.entryCount !== 148) {
    reject("summary.entryCount must be 148")
  }
}

export function validateTechnicalCurationSealManifest(
  manifest: B2A2TechnicalCurationSealManifest,
  artifactSha256ByPath: Readonly<Record<string, string>>
): void {
  if (manifest.id !== B2A2_TECHNICAL_CURATION_SEAL_MANIFEST_ID) {
    reject("seal manifest id mismatch")
  }
  if (manifest.ownerApproved !== false) {
    reject("seal manifest ownerApproved must be false")
  }
  if (manifest.runtimeActive !== false) {
    reject("seal manifest runtimeActive must be false")
  }
  if (manifest.publishReady !== false) {
    reject("seal manifest publishReady must be false")
  }
  if (manifest.bundleComponent !== false) {
    reject("seal manifest bundleComponent must be false")
  }

  if (manifest.candidate1.id !== B2A2_WAVE1_RELEASE_ID) {
    reject("seal manifest candidate1.id mismatch")
  }
  if (manifest.candidate1.version !== "0.1.0-candidate.1") {
    reject("seal manifest candidate1.version mismatch")
  }
  if (manifest.candidate1.sha256 !== B2A2_WAVE1_CANDIDATE1_SHA256) {
    reject("seal manifest candidate1.sha256 mismatch")
  }

  if (manifest.candidate2.id !== B2A2_WAVE1_CANDIDATE2_RELEASE_ID) {
    reject("seal manifest candidate2.id mismatch")
  }
  if (manifest.candidate2.version !== "0.1.0-candidate.2") {
    reject("seal manifest candidate2.version mismatch")
  }
  if (manifest.candidate2.sha256 !== B2A2_WAVE1_CANDIDATE2_SHA256) {
    reject("seal manifest candidate2.sha256 mismatch")
  }

  if (manifest.candidate3.id !== B2A2_WAVE1_CANDIDATE3_RELEASE_ID) {
    reject("seal manifest candidate3.id mismatch")
  }
  if (manifest.candidate3.version !== "0.1.0-candidate.3") {
    reject("seal manifest candidate3.version mismatch")
  }
  if (manifest.candidate3.sha256 !== B2A2_WAVE1_CANDIDATE3_SHA256) {
    reject("seal manifest candidate3.sha256 mismatch")
  }

  if (manifest.explicitDecisionRegistry.id !== B2A2_EXPLICIT_DECISION_REGISTRY_ID) {
    reject("seal manifest explicitDecisionRegistry.id mismatch")
  }
  if (
    manifest.explicitDecisionRegistry.sha256 !== B2A2_EXPLICIT_DECISION_REGISTRY_SHA256
  ) {
    reject("seal manifest explicitDecisionRegistry.sha256 mismatch")
  }
  if (manifest.explicitDecisionRegistry.entryCount !== 222) {
    reject("seal manifest explicitDecisionRegistry.entryCount must be 222")
  }

  if (manifest.candidate1AddDispositionMap.id !== B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_ID) {
    reject("seal manifest candidate1AddDispositionMap.id mismatch")
  }
  if (
    manifest.candidate1AddDispositionMap.sha256 !==
    B2A2_CANDIDATE1_ADD_DISPOSITION_MAP_SHA256
  ) {
    reject("seal manifest candidate1AddDispositionMap.sha256 mismatch")
  }
  if (manifest.candidate1AddDispositionMap.entryCount !== 148) {
    reject("seal manifest candidate1AddDispositionMap.entryCount must be 148")
  }

  const expectedTaskIds = {
    "tools-software": "9e557a3c-cc76-433a-8d94-e49c2bdda72d",
    platform: "97bf5a27-adb7-4ff0-862e-6ac58bdf92c2",
    "framework-runtime": "a4f43e16-0619-48c8-b007-6c18e21d7018",
    "languages-adversarial": "d8e0a14a-99e9-4525-9d51-616e68d4dfc5",
  } as const
  const expectedRowCounts = {
    "tools-software": 133,
    platform: 41,
    "framework-runtime": 29,
    "languages-adversarial": 19,
  } as const

  if (manifest.agentAudits.length !== 4) {
    reject("seal manifest must contain exactly four agent audits")
  }

  for (const audit of manifest.agentAudits) {
    const expectedTaskId =
      expectedTaskIds[audit.scope as keyof typeof expectedTaskIds]
    if (!expectedTaskId) {
      reject(`unknown agent audit scope ${audit.scope}`)
    }
    if (audit.taskId !== expectedTaskId) {
      reject(`agent audit taskId mismatch for scope ${audit.scope}`)
    }
    const expectedRowCount =
      expectedRowCounts[audit.scope as keyof typeof expectedRowCounts]
    if (audit.rowCount !== expectedRowCount) {
      reject(`agent audit rowCount mismatch for scope ${audit.scope}`)
    }
    const expectedSha =
      B2A2_AGENT_AUDIT_MATRIX_SHAS[
        audit.artifactPath as keyof typeof B2A2_AGENT_AUDIT_MATRIX_SHAS
      ]
    if (!expectedSha) {
      reject(`unknown agent audit artifactPath ${audit.artifactPath}`)
    }
    if (audit.artifactSha256 !== expectedSha) {
      reject(`agent audit artifactSha256 mismatch for ${audit.artifactPath}`)
    }
    const actualSha = artifactSha256ByPath[audit.artifactPath]
    if (!actualSha || actualSha !== expectedSha) {
      reject(`artifact bytes mismatch for ${audit.artifactPath}`)
    }
  }
}

export function sha256CanonicalJson(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(value), "utf8")
    .digest("hex")
}
