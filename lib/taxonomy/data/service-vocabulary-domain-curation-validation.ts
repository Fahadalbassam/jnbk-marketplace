import { createHash } from "node:crypto"

import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import type { TaxonomyCategory } from "@/lib/taxonomy/types"
import {
  B2A2_TECHNICAL_SCOPE_DIGEST_SHA256,
  B2A2_TECHNICAL_SOURCE_TYPES,
  B2A2_TECHNICAL_TARGET_REGISTRIES,
  B2A2_WAVE1_CANDIDATE2_RELEASE_ID,
  B2A2_WAVE1_CANDIDATE3_RELEASE_ID,
  B2A2_WAVE1_RELEASE_ID,
  SERVICE_VOCABULARY_DOMAIN_CURATION_SCHEMA,
  type ServiceVocabularyDomainCurationDecisionStatus,
  type ServiceVocabularyDomainCurationEvidenceKind,
  type ServiceVocabularyDomainCurationTargetOperationKind,
  type ServiceVocabularyDomainCurationWaveCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-domain-curation-types"
import {
  validateEditorialJudgmentConfidence,
  validateOfficialSourceReference,
  validateRepositoryExactReference,
} from "@/lib/taxonomy/data/b2a2-wave1-technical-evidence-policy"
import {
  B2A_AUTHORITATIVE_CURATION_PAIR,
  SERVICE_VOCABULARY_REGISTRY_LAYERS,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularyMigrationAction,
  type ServiceVocabularyMigrationConfidence,
  type ServiceVocabularyRegistryLayer,
  type ServiceVocabularyRelationshipType,
  type ServiceVocabularySourceMigrationCandidate,
  type ServiceVocabularySourceMigrationRow,
  type ServiceVocabularySourceType,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  validateAliasPrimaryCollisions,
  validateCrossRegistryHomonymCompleteness,
  validateReciprocalAliasCycles,
} from "@/lib/taxonomy/data/service-vocabulary-curation-validation"

const MIGRATION_ACTIONS = new Set<ServiceVocabularyMigrationAction>([
  "RETAIN_AS_CAPABILITY",
  "MAP",
  "MERGE",
  "SPLIT",
  "DEPRECATE",
  "REVIEW_REQUIRED",
])

const CONFIDENCE_LEVELS = new Set<ServiceVocabularyMigrationConfidence>([
  "DETERMINISTIC",
  "HIGH",
  "MEDIUM",
  "LOW",
  "EDITORIAL_REVIEW_REQUIRED",
])

const DECISION_STATUSES = new Set<ServiceVocabularyDomainCurationDecisionStatus>([
  "RESOLVED_CANDIDATE",
  "DEFERRED_EDITORIAL",
])

const EVIDENCE_KINDS = new Set<ServiceVocabularyDomainCurationEvidenceKind>([
  "REPOSITORY_EXACT",
  "OFFICIAL_SOURCE",
  "EDITORIAL_JUDGMENT",
])

const RELATIONSHIP_TYPES = new Set<ServiceVocabularyRelationshipType>([
  "CAPABILITY_AND_SPECIALIZATION",
  "EVIDENCE_AND_INDUSTRY",
  "LANGUAGE_AND_TOOL",
  "PLATFORM_AND_SPECIALIZATION",
])

const RELATIONSHIP_REQUIRED = [
  "conceptKey",
  "memberIds",
  "relationshipType",
  "reason",
  "sourceEvidence",
  "sourceDecisionIds",
] as const

const RELATIONSHIP_LAYER_REQUIREMENTS: Readonly<
  Record<ServiceVocabularyRelationshipType, readonly ServiceVocabularyRegistryLayer[]>
> = {
  LANGUAGE_AND_TOOL: ["programmingLanguages", "toolsSoftware"],
  PLATFORM_AND_SPECIALIZATION: ["platforms", "specializations"],
  CAPABILITY_AND_SPECIALIZATION: ["skills", "specializations"],
  EVIDENCE_AND_INDUSTRY: ["providerEvidenceTypes", "industries"],
}

const TARGET_OPERATION_KINDS =
  new Set<ServiceVocabularyDomainCurationTargetOperationKind>([
    "ADD",
    "AMEND",
    "DEPRECATE",
  ])

const TARGET_PREFIX_TO_LAYER: Readonly<
  Record<string, ServiceVocabularyRegistryLayer>
> = {
  skill: "skills",
  tool: "toolsSoftware",
  platform: "platforms",
  framework: "frameworksSdks",
  "programming-language": "programmingLanguages",
  specialization: "specializations",
  deliverable: "deliverables",
  "natural-language": "naturalLanguages",
  industry: "industries",
  "delivery-mode": "deliveryModes",
  "engagement-model": "engagementModels",
  evidence: "providerEvidenceTypes",
}

const TECH_SOURCE_TYPES = new Set<ServiceVocabularySourceType>(B2A2_TECHNICAL_SOURCE_TYPES)

const WAVE_TOP_LEVEL_REQUIRED = [
  "schema",
  "release",
  "baseVocabularyCandidateId",
  "baseMigrationCandidateId",
  "structureCandidateId",
  "scope",
  "sourceDecisions",
  "targetOperations",
  "relationshipOperations",
  "unresolvedEditorialQueue",
  "summary",
] as const

const WAVE_TOP_LEVEL_OPTIONAL = ["predecessorWaveCandidateId"] as const

const WAVE_RELEASE_REQUIRED = [
  "id",
  "version",
  "status",
  "generatedAt",
  "timezone",
  "ownerApproved",
  "runtimeActive",
  "publishReady",
] as const

const WAVE_SCOPE_REQUIRED = [
  "wave",
  "sourceTypes",
  "sourceSkillIds",
  "sourceSkillCount",
  "sourceTypeCounts",
  "sourceScopeDigestSha256",
  "sourceScopeDigestCanonicalization",
  "targetRegistries",
] as const

const SOURCE_DECISION_REQUIRED = [
  "sourceSkillId",
  "sourceSlug",
  "legacySourceType",
  "sourceLabels",
  "sourceAliases",
  "categoryApplicability",
  "candidate2Action",
  "candidate2TargetIds",
  "decisionStatus",
  "proposedAction",
  "targetIds",
  "targetRegistry",
  "confidence",
  "reasonCode",
  "rationale",
  "provenance",
  "aliasDisposition",
  "arabicReviewStatus",
  "nativeReviewRequired",
  "editorialReviewRequired",
  "notes",
] as const

const SOURCE_DECISION_OPTIONAL = [
  "evidenceKind",
  "evidenceReference",
  "curationEvidenceClassification",
] as const

const WAVE_SUMMARY_REQUIRED = [
  "sourceSkillCount",
  "resolvedCandidateCount",
  "deferredEditorialCount",
  "actionCounts",
  "confidenceCounts",
  "targetAddCount",
  "targetAmendCount",
  "targetDeprecateCount",
  "relationshipOperationCount",
  "arabicNativeReviewCount",
  "publishReadyCount",
] as const

const WAVE_SUMMARY_OPTIONAL = ["candidate1AddAccounting"] as const

const WAVE_RELEASE_IDS = new Set([
  B2A2_WAVE1_RELEASE_ID,
  B2A2_WAVE1_CANDIDATE2_RELEASE_ID,
  B2A2_WAVE1_CANDIDATE3_RELEASE_ID,
])

const B2A2_2_MANDATORY_RECHECK_SOURCE_IDS = [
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

function isCandidate2Wave(releaseId: string): boolean {
  return releaseId === B2A2_WAVE1_CANDIDATE2_RELEASE_ID
}

function isCandidate3Wave(releaseId: string): boolean {
  return releaseId === B2A2_WAVE1_CANDIDATE3_RELEASE_ID
}

function isSubstantiatedWave(releaseId: string): boolean {
  return isCandidate2Wave(releaseId) || isCandidate3Wave(releaseId)
}

export class ServiceVocabularyDomainCurationValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceVocabularyDomainCurationValidationError"
  }
}

function reject(message: string): never {
  throw new ServiceVocabularyDomainCurationValidationError(message)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertPlainObject(value: unknown, context: string): Record<string, unknown> {
  if (!isPlainObject(value)) {
    reject(`${context}: must be a plain object`)
  }
  return value
}

function assertExactKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  context: string
): void {
  const allowed = new Set([...required, ...optional])
  for (const key of required) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      reject(`${context}: missing mandatory key ${key}`)
    }
  }
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      reject(`${context}: unknown key ${key}`)
    }
  }
}

function readStringField(
  record: Record<string, unknown>,
  key: string,
  context: string
): string {
  const value = record[key]
  if (typeof value !== "string" || value.length === 0) {
    reject(`${context}: ${key} must be a non-empty string`)
  }
  return value
}

function readBooleanField(
  record: Record<string, unknown>,
  key: string,
  context: string
): boolean {
  const value = record[key]
  if (typeof value !== "boolean") {
    reject(`${context}: ${key} must be a boolean`)
  }
  return value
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

function layerFromTargetId(targetId: string): ServiceVocabularyRegistryLayer {
  const prefix = targetId.includes(".")
    ? targetId.slice(0, targetId.indexOf("."))
    : targetId
  const layer = TARGET_PREFIX_TO_LAYER[prefix]
  if (!layer) {
    reject(`Unknown target prefix for ${targetId}`)
  }
  return layer
}

function buildTargetIndex(vocabulary: ServiceVocabularyCurationCandidate) {
  const byId = new Map<string, ServiceVocabularyRegistryLayer>()
  for (const layer of SERVICE_VOCABULARY_REGISTRY_LAYERS) {
    for (const record of vocabulary.registries[layer]) {
      byId.set(record.id, layer)
    }
  }
  return byId
}

function buildMigrationIndex(
  migration: ServiceVocabularySourceMigrationCandidate
): Map<string, ServiceVocabularySourceMigrationRow> {
  return new Map(migration.mappings.map((row) => [row.sourceSkillId, row]))
}

function collectStructureCategoryKeys(structure: ServiceTaxonomyData): Set<string> {
  const keys = new Set<string>()
  const walk = (nodes: readonly TaxonomyCategory[]) => {
    for (const node of nodes) {
      keys.add(node.key)
      const children = node.children
      if (Array.isArray(children) && children.length > 0) {
        walk(children as readonly TaxonomyCategory[])
      }
    }
  }
  walk(structure.categories)
  return keys
}

function assertDecisionEnvelope(
  decision: unknown,
  index: number
): Record<string, unknown> {
  const context = `sourceDecisions[${index}]`
  const record = assertPlainObject(decision, context)
  assertExactKeys(
    record,
    SOURCE_DECISION_REQUIRED,
    SOURCE_DECISION_OPTIONAL,
    context
  )
  return record
}

function normalizedSortedKeySet(values: readonly string[]): string[] {
  return [...values].sort((left, right) => left.localeCompare(right))
}

function targetIdsFromRecord(record: Record<string, unknown>): readonly string[] {
  return readStringArray(record.targetIds, "targetIds")
}

function validateRelationshipOperations(
  wave: ServiceVocabularyDomainCurationWaveCandidate,
  overlayTargets: ReadonlyMap<string, ServiceVocabularyRegistryLayer>,
  seenSourceIds: ReadonlySet<string>,
  strict: boolean
): void {
  if (!strict && wave.relationshipOperations.length > 0) {
    return
  }
  const conceptKeys = new Set<string>()
  const memberSets = new Set<string>()

  for (const [index, relationship] of wave.relationshipOperations.entries()) {
    const context = `relationshipOperations[${index}]`
    const record = assertPlainObject(relationship, context)
    assertExactKeys(record, RELATIONSHIP_REQUIRED, [], context)

    const conceptKey = readStringField(record, "conceptKey", context)
    if (conceptKeys.has(conceptKey)) {
      reject(`${context}: duplicate conceptKey ${conceptKey}`)
    }
    conceptKeys.add(conceptKey)

    const memberIds = readStringArray(record.memberIds, `${context}.memberIds`, {
      unique: true,
    })
    if (memberIds.length < 2) {
      reject(`${context}: relationship must contain at least two distinct members`)
    }

    const memberSetKey = JSON.stringify(normalizedSortedKeySet(memberIds))
    if (memberSets.has(memberSetKey)) {
      reject(`${context}: duplicate normalized member set`)
    }
    memberSets.add(memberSetKey)

    const relationshipType = readStringField(
      record,
      "relationshipType",
      context
    ) as ServiceVocabularyRelationshipType
    if (!RELATIONSHIP_TYPES.has(relationshipType)) {
      reject(`${context}: unknown relationshipType ${relationshipType}`)
    }

    const requiredLayers = RELATIONSHIP_LAYER_REQUIREMENTS[relationshipType]
    const memberLayers = new Set<ServiceVocabularyRegistryLayer>()
    for (const memberId of memberIds) {
      const layer = overlayTargets.get(memberId)
      if (!layer) {
        reject(`${context}: unknown relationship member ${memberId}`)
      }
      memberLayers.add(layer)
    }
    for (const requiredLayer of requiredLayers) {
      if (!memberLayers.has(requiredLayer)) {
        reject(
          `${context}: relationshipType ${relationshipType} requires member in ${requiredLayer}`
        )
      }
    }

    const sourceDecisionIds = readStringArray(
      record.sourceDecisionIds,
      `${context}.sourceDecisionIds`,
      { unique: true }
    )
    for (const sourceSkillId of sourceDecisionIds) {
      if (!seenSourceIds.has(sourceSkillId)) {
        reject(`${context}: unknown sourceDecisionId ${sourceSkillId}`)
      }
    }
    readStringField(record, "reason", context)
    readStringField(record, "sourceEvidence", context)
  }
}

export function validateServiceVocabularyDomainCurationEnvelope(
  candidate: unknown
): asserts candidate is ServiceVocabularyDomainCurationWaveCandidate {
  const root = assertPlainObject(candidate, "domain curation wave candidate")
  assertExactKeys(
    root,
    WAVE_TOP_LEVEL_REQUIRED,
    WAVE_TOP_LEVEL_OPTIONAL,
    "domain curation wave candidate"
  )

  if (root.schema !== SERVICE_VOCABULARY_DOMAIN_CURATION_SCHEMA) {
    reject(`schema must be ${SERVICE_VOCABULARY_DOMAIN_CURATION_SCHEMA}`)
  }

  const release = assertPlainObject(root.release, "release")
  assertExactKeys(release, WAVE_RELEASE_REQUIRED, [], "release")
  const releaseId = readStringField(release, "id", "release")
  if (!WAVE_RELEASE_IDS.has(releaseId)) {
    reject(`release.id must be a known wave release id`)
  }
  const version = readStringField(release, "version", "release")
  if (releaseId === B2A2_WAVE1_RELEASE_ID && version !== "0.1.0-candidate.1") {
    reject("release.version must be 0.1.0-candidate.1 for wave candidate.1")
  }
  if (releaseId === B2A2_WAVE1_CANDIDATE2_RELEASE_ID && version !== "0.1.0-candidate.2") {
    reject("release.version must be 0.1.0-candidate.2 for wave candidate.2")
  }
  if (releaseId === B2A2_WAVE1_CANDIDATE3_RELEASE_ID && version !== "0.1.0-candidate.3") {
    reject("release.version must be 0.1.0-candidate.3 for wave candidate.3")
  }
  if (release.status !== "candidate") {
    reject("release.status must be candidate")
  }
  if (readBooleanField(release, "ownerApproved", "release") !== false) {
    reject("release.ownerApproved must be false")
  }
  if (readBooleanField(release, "runtimeActive", "release") !== false) {
    reject("release.runtimeActive must be false")
  }
  if (readBooleanField(release, "publishReady", "release") !== false) {
    reject("release.publishReady must be false")
  }

  if (
    root.baseVocabularyCandidateId !==
    B2A_AUTHORITATIVE_CURATION_PAIR.vocabularyCandidateId
  ) {
    reject("baseVocabularyCandidateId must match authoritative candidate.2")
  }
  if (
    root.baseMigrationCandidateId !==
    B2A_AUTHORITATIVE_CURATION_PAIR.migrationCandidateId
  ) {
    reject("baseMigrationCandidateId must match authoritative candidate.2")
  }
  if (
    root.structureCandidateId !== B2A_AUTHORITATIVE_CURATION_PAIR.structureCandidateId
  ) {
    reject("structureCandidateId must match authoritative structure candidate.2")
  }

  const scope = assertPlainObject(root.scope, "scope")
  assertExactKeys(scope, WAVE_SCOPE_REQUIRED, [], "scope")
  if (scope.wave !== "wave1-technical") {
    reject("scope.wave must be wave1-technical")
  }
  const sourceTypes = readStringArray(scope.sourceTypes, "scope.sourceTypes")
  if (sourceTypes.join(",") !== B2A2_TECHNICAL_SOURCE_TYPES.join(",")) {
    reject("scope.sourceTypes must match technical wave source types")
  }
  const targetRegistries = readStringArray(
    scope.targetRegistries,
    "scope.targetRegistries"
  )
  if (targetRegistries.join(",") !== B2A2_TECHNICAL_TARGET_REGISTRIES.join(",")) {
    reject("scope.targetRegistries must match technical wave target registries")
  }
  if (scope.sourceScopeDigestSha256 !== B2A2_TECHNICAL_SCOPE_DIGEST_SHA256) {
    reject("scope.sourceScopeDigestSha256 must match pinned technical scope digest")
  }

  if (!Array.isArray(root.sourceDecisions)) {
    reject("sourceDecisions must be an array")
  }
  if (!Array.isArray(root.targetOperations)) {
    reject("targetOperations must be an array")
  }
  if (!Array.isArray(root.relationshipOperations)) {
    reject("relationshipOperations must be an array")
  }
  if (!Array.isArray(root.unresolvedEditorialQueue)) {
    reject("unresolvedEditorialQueue must be an array")
  }

  const summary = assertPlainObject(root.summary, "summary")
  assertExactKeys(summary, WAVE_SUMMARY_REQUIRED, WAVE_SUMMARY_OPTIONAL, "summary")
  if (summary.publishReadyCount !== 0) {
    reject("summary.publishReadyCount must be 0")
  }
}

export function validateServiceVocabularyDomainCurationWaveCandidate(
  wave: ServiceVocabularyDomainCurationWaveCandidate,
  vocabulary: ServiceVocabularyCurationCandidate,
  migration: ServiceVocabularySourceMigrationCandidate,
  structure: ServiceTaxonomyData
): void {
  validateServiceVocabularyDomainCurationEnvelope(wave)

  const migrationById = buildMigrationIndex(migration)
  const baseTargets = buildTargetIndex(vocabulary)
  const structureCategoryKeys = collectStructureCategoryKeys(structure)

  const scopeIds = [...wave.scope.sourceSkillIds].sort((left, right) =>
    left.localeCompare(right)
  )
  const digest = createHash("sha256")
    .update(scopeIds.join("\n"), "utf8")
    .digest("hex")
  if (digest !== wave.scope.sourceScopeDigestSha256) {
    reject("scope.sourceScopeDigestSha256 does not match sourceSkillIds digest")
  }
  if (scopeIds.length !== 222) {
    reject("technical wave scope must contain exactly 222 sourceSkillIds")
  }

  const candidate2 = isCandidate2Wave(wave.release.id)
  const candidate3 = isCandidate3Wave(wave.release.id)
  const substantiated = isSubstantiatedWave(wave.release.id)

  const seenSourceIds = new Set<string>()
  const deferredIds = new Set<string>()
  const actionCounts: Record<ServiceVocabularyMigrationAction, number> = {
    RETAIN_AS_CAPABILITY: 0,
    MAP: 0,
    MERGE: 0,
    SPLIT: 0,
    DEPRECATE: 0,
    REVIEW_REQUIRED: 0,
  }
  const confidenceCounts: Record<ServiceVocabularyMigrationConfidence, number> = {
    DETERMINISTIC: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    EDITORIAL_REVIEW_REQUIRED: 0,
  }
  let resolvedCandidateCount = 0
  let deferredEditorialCount = 0
  let arabicNativeReviewCount = 0

  for (const [index, decision] of wave.sourceDecisions.entries()) {
    const record = assertDecisionEnvelope(decision, index)
    const sourceSkillId = readStringField(record, "sourceSkillId", `sourceDecisions[${index}]`)
    if (seenSourceIds.has(sourceSkillId)) {
      reject(`duplicate sourceSkillId ${sourceSkillId}`)
    }
    seenSourceIds.add(sourceSkillId)

    if (!TECH_SOURCE_TYPES.has(record.legacySourceType as ServiceVocabularySourceType)) {
      reject(`${sourceSkillId}: legacySourceType is not a technical wave type`)
    }

    const migrationRow = migrationById.get(sourceSkillId)
    if (!migrationRow) {
      reject(`${sourceSkillId}: not found in base migration candidate.2`)
    }
    if (migrationRow.sourceSlug !== record.sourceSlug) {
      reject(`${sourceSkillId}: sourceSlug does not match migration row`)
    }
    if (migrationRow.sourceType !== record.legacySourceType) {
      reject(`${sourceSkillId}: legacySourceType does not match migration row`)
    }
    if (migrationRow.proposedAction !== record.candidate2Action) {
      reject(`${sourceSkillId}: candidate2Action does not match migration row`)
    }
    if (
      JSON.stringify([...migrationRow.targetIds]) !==
      JSON.stringify(record.candidate2TargetIds)
    ) {
      reject(`${sourceSkillId}: candidate2TargetIds do not match migration row`)
    }
    if (
      JSON.stringify([...migrationRow.categoryApplicability]) !==
      JSON.stringify(record.categoryApplicability)
    ) {
      reject(`${sourceSkillId}: categoryApplicability does not match migration row`)
    }

    const decisionStatus = readStringField(
      record,
      "decisionStatus",
      `sourceDecisions[${index}]`
    )
    if (!DECISION_STATUSES.has(decisionStatus as ServiceVocabularyDomainCurationDecisionStatus)) {
      reject(`${sourceSkillId}: invalid decisionStatus`)
    }

    const proposedAction = readStringField(
      record,
      "proposedAction",
      `sourceDecisions[${index}]`
    ) as ServiceVocabularyMigrationAction
    if (!MIGRATION_ACTIONS.has(proposedAction)) {
      reject(`${sourceSkillId}: invalid proposedAction`)
    }

    const confidence = readStringField(
      record,
      "confidence",
      `sourceDecisions[${index}]`
    ) as ServiceVocabularyMigrationConfidence
    if (!CONFIDENCE_LEVELS.has(confidence)) {
      reject(`${sourceSkillId}: invalid confidence`)
    }

    actionCounts[proposedAction] += 1
    confidenceCounts[confidence] += 1

    if (decisionStatus === "RESOLVED_CANDIDATE") {
      resolvedCandidateCount += 1
      if (proposedAction === "REVIEW_REQUIRED") {
        reject(`${sourceSkillId}: RESOLVED_CANDIDATE cannot use REVIEW_REQUIRED`)
      }
      const targetIds = readStringArray(record.targetIds, `${sourceSkillId}.targetIds`, {
        unique: true,
      })
      if (targetIds.length === 0) {
        reject(`${sourceSkillId}: RESOLVED_CANDIDATE requires targetIds`)
      }
      const targetRegistry = record.targetRegistry
      if (typeof targetRegistry !== "string") {
        reject(`${sourceSkillId}: targetRegistry required for RESOLVED_CANDIDATE`)
      }
      for (const targetId of targetIds) {
        if (layerFromTargetId(targetId) !== targetRegistry) {
          reject(`${sourceSkillId}: targetRegistry mismatch for ${targetId}`)
        }
      }
    } else {
      deferredEditorialCount += 1
      deferredIds.add(sourceSkillId)
      if (proposedAction !== "REVIEW_REQUIRED") {
        reject(`${sourceSkillId}: DEFERRED_EDITORIAL must use REVIEW_REQUIRED`)
      }
      if (readStringArray(record.targetIds, `${sourceSkillId}.targetIds`).length !== 0) {
        reject(`${sourceSkillId}: DEFERRED_EDITORIAL must have empty targetIds`)
      }
      if (confidence !== "EDITORIAL_REVIEW_REQUIRED") {
        reject(`${sourceSkillId}: DEFERRED_EDITORIAL requires EDITORIAL_REVIEW_REQUIRED confidence`)
      }
    }

    for (const categoryKey of readStringArray(
      record.categoryApplicability,
      `${sourceSkillId}.categoryApplicability`
    )) {
      if (!structureCategoryKeys.has(categoryKey)) {
        reject(`${sourceSkillId}: unknown category key ${categoryKey}`)
      }
    }

    if (readBooleanField(record, "nativeReviewRequired", `sourceDecisions[${index}]`)) {
      arabicNativeReviewCount += 1
    }
    if (readBooleanField(record, "editorialReviewRequired", `sourceDecisions[${index}]`)) {
      // expected for all wave rows
    }

    if (substantiated) {
      const evidenceKind = readStringField(
        record,
        "evidenceKind",
        `sourceDecisions[${index}]`
      ) as ServiceVocabularyDomainCurationEvidenceKind
      if (!EVIDENCE_KINDS.has(evidenceKind)) {
        reject(`${sourceSkillId}: invalid evidenceKind`)
      }
      const evidenceReference = readStringField(
        record,
        "evidenceReference",
        `sourceDecisions[${index}]`
      )
      const classification = readStringField(
        record,
        "curationEvidenceClassification",
        `sourceDecisions[${index}]`
      )
      if (classification === "legacy-type-derived") {
        reject(`${sourceSkillId}: curation cannot be legacy-type-derived`)
      }
      if (
        candidate3 &&
        classification === "semantic-product-review"
      ) {
        reject(`${sourceSkillId}: heuristic semantic-product-review classification forbidden`)
      }
      if (evidenceKind === "OFFICIAL_SOURCE") {
        if (candidate3 && !validateOfficialSourceReference(evidenceReference)) {
          reject(`${sourceSkillId}: OFFICIAL_SOURCE evidenceReference must be allowlisted https URL`)
        }
      }
      if (evidenceKind === "REPOSITORY_EXACT") {
        if (
          candidate3 &&
          !validateRepositoryExactReference(evidenceReference, targetIdsFromRecord(record))
        ) {
          reject(`${sourceSkillId}: REPOSITORY_EXACT evidenceReference must cite artifact and target`)
        }
      }
      if (candidate3 && !validateEditorialJudgmentConfidence(confidence, evidenceKind)) {
        reject(`${sourceSkillId}: EDITORIAL_JUDGMENT cannot pair with HIGH confidence`)
      }
      if (
        sourceSkillId === "skill_jupyter-notebook" &&
        proposedAction === "MERGE" &&
        typeof record.rationale === "string" &&
        record.rationale.toLowerCase().includes("autodesk maya")
      ) {
        reject(`${sourceSkillId}: merge rationale must not reference Autodesk Maya`)
      }
    }
  }

  if (seenSourceIds.size !== 222) {
    reject("sourceDecisions must contain exactly 222 technical sources")
  }
  for (const sourceSkillId of scopeIds) {
    if (!seenSourceIds.has(sourceSkillId)) {
      reject(`scope sourceSkillId missing from sourceDecisions: ${sourceSkillId}`)
    }
  }

  const overlayTargets = new Map<string, ServiceVocabularyRegistryLayer>()
  for (const [targetId, layer] of baseTargets.entries()) {
    overlayTargets.set(targetId, layer)
  }

  let targetAddCount = 0
  let targetAmendCount = 0
  let targetDeprecateCount = 0
  const addIds = new Set<string>()

  for (const [index, operation] of wave.targetOperations.entries()) {
    const record = assertPlainObject(operation, `targetOperations[${index}]`)
    const kind = readStringField(record, "operation", `targetOperations[${index}]`)
    if (!TARGET_OPERATION_KINDS.has(kind as ServiceVocabularyDomainCurationTargetOperationKind)) {
      reject(`targetOperations[${index}]: invalid operation kind`)
    }
    const targetId = readStringField(record, "targetId", `targetOperations[${index}]`)
    const registry = readStringField(record, "registry", `targetOperations[${index}]`)
    if (layerFromTargetId(targetId) !== registry) {
      reject(`targetOperations[${index}]: registry does not match targetId prefix`)
    }
    if (kind === "ADD") {
      targetAddCount += 1
      if (baseTargets.has(targetId)) {
        reject(`targetOperations[${index}]: ADD target already exists in base vocabulary`)
      }
      if (addIds.has(targetId)) {
        reject(`targetOperations[${index}]: duplicate ADD targetId ${targetId}`)
      }
      addIds.add(targetId)
      overlayTargets.set(targetId, registry as ServiceVocabularyRegistryLayer)
      if (substantiated) {
        const sourceDecisionIds = readStringArray(
          record.sourceDecisionIds,
          `targetOperations[${index}].sourceDecisionIds`,
          { unique: true }
        )
        if (sourceDecisionIds.length === 0) {
          reject(`targetOperations[${index}]: ADD requires sourceDecisionIds`)
        }
        for (const sourceSkillId of sourceDecisionIds) {
          if (!seenSourceIds.has(sourceSkillId)) {
            reject(
              `targetOperations[${index}]: unknown ADD sourceDecisionId ${sourceSkillId}`
            )
          }
        }
      }
    } else if (kind === "AMEND") {
      targetAmendCount += 1
      if (!baseTargets.has(targetId)) {
        reject(`targetOperations[${index}]: AMEND target must exist in base vocabulary`)
      }
    } else {
      targetDeprecateCount += 1
      if (!baseTargets.has(targetId)) {
        reject(`targetOperations[${index}]: DEPRECATE target must exist in base vocabulary`)
      }
    }
  }

  for (const [index, decision] of wave.sourceDecisions.entries()) {
    if (decision.decisionStatus !== "RESOLVED_CANDIDATE") {
      continue
    }
    for (const targetId of decision.targetIds) {
      if (!overlayTargets.has(targetId)) {
        reject(
          `sourceDecisions[${index}] target ${targetId} missing from base vocabulary or ADD operations`
        )
      }
    }
  }

  validateRelationshipOperations(wave, overlayTargets, seenSourceIds, substantiated)

  if (substantiated) {
    const referencedAdds = new Set<string>()
    for (const decision of wave.sourceDecisions) {
      if (decision.decisionStatus !== "RESOLVED_CANDIDATE") {
        continue
      }
      for (const targetId of decision.targetIds) {
        if (addIds.has(targetId)) {
          referencedAdds.add(targetId)
        }
      }
    }
    for (const targetId of addIds) {
      if (!referencedAdds.has(targetId)) {
        reject(`ADD target ${targetId} is not referenced by any resolved decision`)
      }
    }

    const targetContributors = new Map<string, string[]>()
    for (const decision of wave.sourceDecisions) {
      if (decision.decisionStatus !== "RESOLVED_CANDIDATE") {
        continue
      }
      for (const targetId of decision.targetIds) {
        const contributors = targetContributors.get(targetId) ?? []
        contributors.push(decision.sourceSkillId)
        targetContributors.set(targetId, contributors)
      }
    }
    for (const operation of wave.targetOperations) {
      if (operation.operation !== "ADD") {
        continue
      }
      const expectedContributors = targetContributors.get(operation.targetId)
      if (!expectedContributors || expectedContributors.length <= 1) {
        continue
      }
      const expectedSorted = [...new Set(expectedContributors)].sort((a, b) =>
        a.localeCompare(b)
      )
      const actualSorted = [...operation.sourceDecisionIds].sort((a, b) =>
        a.localeCompare(b)
      )
      if (JSON.stringify(expectedSorted) !== JSON.stringify(actualSorted)) {
        reject(
          `ADD ${operation.targetId}: sourceDecisionIds must match contributing decisions`
        )
      }
    }
  }

  const queueIds = new Set<string>()
  for (const [index, item] of wave.unresolvedEditorialQueue.entries()) {
    const record = assertPlainObject(item, `unresolvedEditorialQueue[${index}]`)
    const sourceSkillId = readStringField(
      record,
      "sourceSkillId",
      `unresolvedEditorialQueue[${index}]`
    )
    if (!deferredIds.has(sourceSkillId)) {
      reject(`${sourceSkillId}: editorial queue item is not DEFERRED_EDITORIAL`)
    }
    queueIds.add(sourceSkillId)
  }
  if (queueIds.size !== deferredIds.size) {
    reject("unresolvedEditorialQueue must match DEFERRED_EDITORIAL records exactly")
  }
  for (const sourceSkillId of deferredIds) {
    if (!queueIds.has(sourceSkillId)) {
      reject(`${sourceSkillId}: missing from unresolvedEditorialQueue`)
    }
  }

  const nodeDecision = wave.sourceDecisions.find(
    (decision) => decision.sourceSkillId === "skill_node-js"
  )
  if (candidate2 || candidate3) {
    if (!nodeDecision || nodeDecision.decisionStatus !== "DEFERRED_EDITORIAL") {
      reject("skill_node-js must remain DEFERRED_EDITORIAL in substantiated wave")
    }
    const htmlDecision = wave.sourceDecisions.find(
      (decision) => decision.sourceSkillId === "skill_html"
    )
    const cssDecision = wave.sourceDecisions.find(
      (decision) => decision.sourceSkillId === "skill_css"
    )
    if (!htmlDecision || htmlDecision.decisionStatus !== "DEFERRED_EDITORIAL") {
      reject("skill_html must be explicitly deferred in substantiated wave")
    }
    if (!cssDecision || cssDecision.decisionStatus !== "DEFERRED_EDITORIAL") {
      reject("skill_css must be explicitly deferred in substantiated wave")
    }
    const databaseIds = [
      "skill_mongodb",
      "skill_mysql",
      "skill_postgresql",
      "skill_redis",
    ] as const
    for (const sourceSkillId of databaseIds) {
      const dbDecision = wave.sourceDecisions.find(
        (decision) => decision.sourceSkillId === sourceSkillId
      )
      if (!dbDecision || dbDecision.targetRegistry !== "toolsSoftware") {
        reject(`${sourceSkillId} must classify as toolsSoftware in substantiated wave`)
      }
    }
  } else if (!nodeDecision || nodeDecision.targetRegistry !== "frameworksSdks") {
    reject("skill_node-js runtime disposition must map to frameworksSdks")
  }

  if (candidate3) {
    if (wave.predecessorWaveCandidateId !== B2A2_WAVE1_CANDIDATE2_RELEASE_ID) {
      reject("candidate.3 predecessorWaveCandidateId must reference candidate.2")
    }
    const accounting = wave.summary.candidate1AddAccounting
    if (!accounting) {
      reject("candidate.3 summary.candidate1AddAccounting is required")
    } else {
      const record = assertPlainObject(accounting, "summary.candidate1AddAccounting")
      const required = [
        "candidate1AddCount",
        "confirmedSameTarget",
        "correctedToTarget",
        "removedNoReplacement",
        "deferredWithSource",
        "candidate3AddCount",
      ] as const
      for (const key of required) {
        if (typeof record[key] !== "number") {
          reject(`summary.candidate1AddAccounting.${key} must be a number`)
        }
      }
      const partition =
        (record.confirmedSameTarget as number) +
        (record.correctedToTarget as number) +
        (record.removedNoReplacement as number) +
        (record.deferredWithSource as number)
      if (partition !== record.candidate1AddCount) {
        reject("candidate.1 ADD accounting partition must equal candidate1AddCount")
      }
      if (record.candidate1AddCount !== 148) {
        reject("candidate.1 ADD accounting must cover exactly 148 operations")
      }
      if (record.candidate3AddCount !== wave.summary.targetAddCount) {
        reject("candidate3AddCount must match summary.targetAddCount")
      }
    }
    for (const sourceSkillId of B2A2_2_MANDATORY_RECHECK_SOURCE_IDS) {
      const decision = wave.sourceDecisions.find(
        (entry) => entry.sourceSkillId === sourceSkillId
      )
      if (!decision) {
        reject(`${sourceSkillId}: mandatory recheck source missing from candidate.3`)
      } else if (decision.evidenceKind !== "OFFICIAL_SOURCE") {
        reject(`${sourceSkillId}: mandatory recheck requires OFFICIAL_SOURCE evidence`)
      } else if (!validateOfficialSourceReference(decision.evidenceReference ?? "")) {
        reject(`${sourceSkillId}: mandatory recheck OFFICIAL_SOURCE URL not allowlisted`)
      }
    }
    const heuristicClassifications = wave.sourceDecisions.filter(
      (decision) =>
        decision.curationEvidenceClassification === "semantic-product-review" ||
        decision.curationEvidenceClassification === "legacy-type-derived"
    )
    if (heuristicClassifications.length > 0) {
      reject("candidate.3 cannot contain heuristic evidence classifications")
    }
  }

  const illustrator = vocabulary.registries.toolsSoftware.find(
    (record) => record.id === "tool.adobe-illustrator"
  )
  if (!illustrator?.replacementMetadata?.retiredProposalId) {
    reject("Illustrator regression: tool.adobe-illustrator must retain alias canonicalization metadata")
  }
  if (!illustrator.aliases.en.includes("Illustrator")) {
    reject("Illustrator regression: Illustrator alias must remain on tool.adobe-illustrator")
  }

  if (wave.summary.sourceSkillCount !== 222) {
    reject("summary.sourceSkillCount must be 222")
  }
  if (wave.summary.resolvedCandidateCount !== resolvedCandidateCount) {
    reject("summary.resolvedCandidateCount mismatch")
  }
  if (wave.summary.deferredEditorialCount !== deferredEditorialCount) {
    reject("summary.deferredEditorialCount mismatch")
  }
  if (wave.summary.targetAddCount !== targetAddCount) {
    reject("summary.targetAddCount mismatch")
  }
  if (wave.summary.targetAmendCount !== targetAmendCount) {
    reject("summary.targetAmendCount mismatch")
  }
  if (wave.summary.targetDeprecateCount !== targetDeprecateCount) {
    reject("summary.targetDeprecateCount mismatch")
  }
  if (wave.summary.relationshipOperationCount !== wave.relationshipOperations.length) {
    reject("summary.relationshipOperationCount mismatch")
  }
  if (wave.summary.arabicNativeReviewCount !== arabicNativeReviewCount) {
    reject("summary.arabicNativeReviewCount mismatch")
  }
  for (const action of MIGRATION_ACTIONS) {
    if (wave.summary.actionCounts[action] !== actionCounts[action]) {
      reject(`summary.actionCounts.${action} mismatch`)
    }
  }
  for (const confidence of CONFIDENCE_LEVELS) {
    if (wave.summary.confidenceCounts[confidence] !== confidenceCounts[confidence]) {
      reject(`summary.confidenceCounts.${confidence} mismatch`)
    }
  }

  validateCrossRegistryHomonymCompleteness(vocabulary)
  validateOverlayAliasIntegrity(vocabulary, wave)
}

export function simulateOverlayAliasGraph(
  vocabulary: ServiceVocabularyCurationCandidate,
  wave: ServiceVocabularyDomainCurationWaveCandidate
): ServiceVocabularyCurationCandidate {
  const clone = JSON.parse(
    JSON.stringify(vocabulary)
  ) as ServiceVocabularyCurationCandidate
  const registries = { ...clone.registries }
  for (const operation of wave.targetOperations) {
    if (operation.operation !== "ADD") {
      continue
    }
    const layer = operation.registry
    registries[layer] = [
      ...registries[layer],
      {
        id: operation.targetId,
        registry: layer,
        labels: operation.labels,
        aliases: operation.aliases,
        status: "candidate",
        nativeReviewRequired: operation.nativeReviewRequired,
        provenance: operation.provenance,
        applicableCategoryKeys: operation.applicableCategoryKeys,
        crossRegistryRelationships: [],
        replacementMetadata: null,
      },
    ]
  }
  return {
    ...clone,
    registries,
  }
}

export function validateOverlayAliasIntegrity(
  vocabulary: ServiceVocabularyCurationCandidate,
  wave: ServiceVocabularyDomainCurationWaveCandidate
): void {
  const simulated = simulateOverlayAliasGraph(vocabulary, wave)
  const records = Object.values(simulated.registries).flat()
  validateAliasPrimaryCollisions(records, "simulated wave overlay")
  validateReciprocalAliasCycles(records, "simulated wave overlay")
}
