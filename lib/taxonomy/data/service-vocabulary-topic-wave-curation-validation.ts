import { createHash } from "node:crypto"

import type {
  ServiceVocabularyCurationCandidate,
  ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  B2A3_W1_CREATIVE_CANDIDATE_2_ID,
  B2A3_W1_CREATIVE_CANDIDATE_ID,
  B2A3_W1_WAVE_ID,
  B2A3_W2_BUSINESS_CANDIDATE_2_ID,
  B2A3_W2_BUSINESS_CANDIDATE_ID,
  B2A3_W2_WAVE_ID,
  B2A3_W3_SOFTWARE_CANDIDATE_2_ID,
  B2A3_W3_SOFTWARE_CANDIDATE_3_ID,
  B2A3_W3_SOFTWARE_CANDIDATE_ID,
  B2A3_W3_WAVE_ID,
  B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_2_ID,
  B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID,
  SERVICE_VOCABULARY_TOPIC_WAVE_CONTENT_FORMAT_VALUES,
  SERVICE_VOCABULARY_TOPIC_WAVE_CONTEXT_ROLES,
  SERVICE_VOCABULARY_TOPIC_WAVE_CURATION_SCHEMA,
  type B2A3W1ExplicitDecisionRegistry,
  type ServiceVocabularyTopicWaveCurationCandidate,
  type ServiceVocabularyTopicWaveExplicitDecisionRegistry,
  type ServiceVocabularyTopicWavePolicy,
  type ServiceVocabularyTopicWaveRelationshipOperation,
  type ServiceVocabularyTopicWaveSourceDecision,
  type ServiceVocabularyTopicWaveSummary,
  type ServiceVocabularyTopicWaveTargetOperation,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"
import { topicWavePolicyFor } from "@/lib/taxonomy/data/service-vocabulary-topic-wave-policies"

export class ServiceVocabularyTopicWaveValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceVocabularyTopicWaveValidationError"
  }
}

type StructureAuthority = Readonly<{
  skills: readonly Readonly<{
    id: string
    slug: string
    labels: Readonly<{ en: string; ar: string }>
    aliases: Readonly<{ en: readonly string[]; ar: readonly string[] }>
    type: string
    categoryKeys: readonly string[]
  }>[]
  categories: readonly Readonly<{ key: string }>[]
}>

type TechnicalCandidate = Readonly<{
  scope: Readonly<{ sourceSkillIds: readonly string[] }>
  targetOperations: readonly Readonly<{
    operation: string
    targetId: string
    registry: string
    labels?: Readonly<{ en: string; ar: string }>
    aliases?: Readonly<{ en: readonly string[]; ar: readonly string[] }>
    applicableCategoryKeys?: readonly string[]
  }>[]
}>

type PartitionMatrix = Readonly<{
  waves: readonly Readonly<{
    waveId: string
    sourceSkillIds: readonly string[]
  }>[]
}>

type TargetRecord = {
  id: string
  registry: string
  labels: { en: string; ar: string }
  aliases: { en: string[]; ar: string[] }
  applicableCategoryKeys: string[]
  deprecated: boolean
}

const ACTIONS = [
  "RETAIN_AS_CAPABILITY",
  "MAP",
  "MERGE",
  "SPLIT",
  "DEPRECATE",
  "REVIEW_REQUIRED",
] as const

const CONFIDENCES = [
  "DETERMINISTIC",
  "HIGH",
  "MEDIUM",
  "LOW",
  "EDITORIAL_REVIEW_REQUIRED",
] as const

const MUTABLE_REGISTRIES = new Set([
  "skills",
  "specializations",
  "deliverables",
])

const OUTPUT_LANGUAGE_SOURCE_IDS = new Set([
  "skill_arabic-subtitles",
  "skill_english-subtitles",
  "skill_arabic-voice-over",
  "skill_english-voice-over",
])

const CONTENT_FORMAT_SOURCE_EXPECTATIONS = new Map<
  string,
  (typeof SERVICE_VOCABULARY_TOPIC_WAVE_CONTENT_FORMAT_VALUES)[number]
>([
  ["skill_instagram-posts", "post"],
  ["skill_instagram-stories", "story"],
  ["skill_reels-editing", "reel"],
])

const CONTEXT_ONLY_SPLIT_SOURCE_IDS = [
  "skill_arabic-subtitles",
  "skill_english-subtitles",
  "skill_instagram-posts",
  "skill_instagram-stories",
  "skill_mobile-ui",
  "skill_podcast-editing",
  "skill_podcast-video",
  "skill_reels-editing",
  "skill_tiktok-editing",
  "skill_tiktok-thumbnails",
  "skill_web-ui",
  "skill_youtube-editing",
  "skill_youtube-thumbnails",
] as const

const MEDIUM_CONFIDENCE_SOURCE_IDS = new Set([
  "skill_brand-guidelines",
  "skill_design-system",
  "skill_motion-graphics",
  "skill_presentation",
])

type ComposedRelationship = Readonly<{
  relationshipId: string
  relationshipType: string
  memberIds: readonly string[]
  contextRole?: string
  contextValue?: string
  active: boolean
}>

function isCandidate2(
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): boolean {
  return candidate.release.id === B2A3_W1_CREATIVE_CANDIDATE_2_ID
}

function isW3SubstantiatedCandidate(
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): boolean {
  return (
    candidate.release.id === B2A3_W3_SOFTWARE_CANDIDATE_2_ID ||
    candidate.release.id === B2A3_W3_SOFTWARE_CANDIDATE_3_ID
  )
}

function validateW2Candidate2SemanticCorrections(
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): void {
  if (candidate.release.id !== B2A3_W2_BUSINESS_CANDIDATE_2_ID) return
  if (candidate.predecessorCandidateId !== B2A3_W2_BUSINESS_CANDIDATE_ID) {
    reject("W2 candidate.2 must identify immutable candidate.1 as predecessor")
  }
  const decisions = new Map(
    candidate.sourceDecisions.map((item) => [item.sourceSkillId, item])
  )
  const targetOperations = new Map(
    candidate.targetOperations.map((item) => [item.targetId, item])
  )
  if (
    decisions.get("skill_onboarding")?.targetIds[0] !==
    "skill.employee-onboarding"
  ) {
    reject("W2 candidate.2 must preserve employee-onboarding semantics")
  }
  const conversion = targetOperations.get("skill.conversion-measurement")
  if (
    conversion?.operation !== "ADD" ||
    conversion.labels.en !== "Conversion Measurement"
  ) {
    reject("W2 conversion-measurement canonical label drift")
  }
  for (const sourceId of [
    "skill_meta-pixel",
    "skill_pixel-setup",
    "skill_snap-pixel",
    "skill_tiktok-pixel",
  ]) {
    if (decisions.get(sourceId)?.proposedAction === "MERGE") {
      reject(`${sourceId}: pixel identity may not be asserted as a synonym`)
    }
  }
  if (
    decisions.get("skill_market-research")?.targetIds[0] !==
    "skill.market-research"
  ) {
    reject("W2 market research must migrate to its capability")
  }
  if (candidate.relationshipOperations.length === 0) {
    reject("W2 candidate.2 must preserve executable source context")
  }
}

function validateW3SemanticSubstantiation(
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): void {
  if (!isW3SubstantiatedCandidate(candidate)) return
  const expectedPredecessor =
    candidate.release.id === B2A3_W3_SOFTWARE_CANDIDATE_3_ID
      ? B2A3_W3_SOFTWARE_CANDIDATE_2_ID
      : B2A3_W3_SOFTWARE_CANDIDATE_ID
  if (candidate.predecessorCandidateId !== expectedPredecessor) {
    reject("W3 successor must identify its immutable predecessor")
  }
  for (const decision of candidate.sourceDecisions) {
    if (decision.reasonCode === "CAPABILITY_CANONICALIZATION_REVIEW") {
      reject(`${decision.sourceSkillId}: generic W3 deferral is forbidden`)
    }
    if (decision.decisionStatus === "DEFERRED_EDITORIAL") {
      if (!decision.rationale.includes(decision.sourceLabels.en)) {
        reject(`${decision.sourceSkillId}: deferred rationale is not source-specific`)
      }
      if (!/later .*policy/i.test(decision.rationale)) {
        reject(`${decision.sourceSkillId}: deferred rationale lacks resolution policy`)
      }
    }
  }
  if (candidate.release.id !== B2A3_W3_SOFTWARE_CANDIDATE_3_ID) return

  const decisions = new Map(
    candidate.sourceDecisions.map((item) => [item.sourceSkillId, item])
  )
  const literalMergeIds = new Set([
    "skill_automation-testing",
    "skill_test-automation",
    "skill_data-pipeline",
    "skill_data-pipelines",
  ])
  const actualMergeIds = candidate.sourceDecisions
    .filter((item) => item.proposedAction === "MERGE")
    .map((item) => item.sourceSkillId)
  if (
    actualMergeIds.length !== literalMergeIds.size ||
    actualMergeIds.some((sourceId) => !literalMergeIds.has(sourceId))
  ) {
    reject("W3 candidate.3 MERGE inventory must contain only literal equivalents")
  }
  for (const sourceId of literalMergeIds) {
    const rationale = decisions.get(sourceId)?.rationale ?? ""
    if (
      !/(singular|plural|word order)/i.test(rationale) ||
      !/interchangeable/i.test(rationale) ||
      !/loses no useful provider or client distinction/i.test(rationale)
    ) {
      reject(`${sourceId}: MERGE lacks executable literal-equivalence justification`)
    }
  }
  for (const sourceId of [
    "skill_performance-optimization",
    "skill_speed-optimization",
  ]) {
    const decision = decisions.get(sourceId)
    if (
      decision?.proposedAction !== "MAP" ||
      !/not (?:asserted as )?a literal alias/i.test(decision.rationale)
    ) {
      reject(`${sourceId}: nonliteral shared capability must use MAP`)
    }
  }
  const performanceTarget = candidate.targetOperations.find(
    (operation) => operation.targetId === "skill.performance-optimization"
  )
  if (
    performanceTarget?.operation === "ADD" &&
    performanceTarget.aliases.en.includes("Speed Optimization")
  ) {
    reject("Speed Optimization may not remain a hidden literal alias")
  }
}

function validateW4BoundaryCorrection(
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): void {
  if (
    candidate.release.id !==
    B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_2_ID
  ) {
    return
  }
  if (
    candidate.predecessorCandidateId !==
    B2A3_W4_WRITING_EDUCATION_LOCAL_CANDIDATE_ID
  ) {
    reject("W4 candidate.2 must identify immutable candidate.1 as predecessor")
  }
  const subtitling = candidate.sourceDecisions.find(
    (item) => item.sourceSkillId === "skill_subtitling"
  )
  if (
    subtitling?.proposedAction !== "MAP" ||
    subtitling.targetIds[0] !== "skill.subtitling"
  ) {
    reject("W4 candidate.2 must preserve skill_subtitling as a MAP")
  }
  if (
    candidate.targetOperations.some(
      (operation) =>
        operation.operation === "ADD" &&
        operation.targetId === "skill.subtitling"
    )
  ) {
    reject("W4 candidate.2 may not ADD the W1-owned skill.subtitling target")
  }
  if (
    candidate.relationshipOperations.some((operation) =>
      operation.memberIds.includes("skill.subtitling")
    )
  ) {
    reject("W4 candidate.2 may not duplicate W1 subtitling relationships")
  }
}

function inheritedRelationshipId(conceptKey: string): string {
  return `inherited:${conceptKey}`
}

function normalizeRelationshipMembers(memberIds: readonly string[]): string {
  return [...memberIds].sort().join("|")
}

function relationshipRequirementSnapshot(
  operation: ServiceVocabularyTopicWaveRelationshipOperation
): Record<string, unknown> {
  return {
    relationshipId: operation.relationshipId,
    relationshipType: operation.relationshipType,
    memberIds: operation.memberIds,
    ...(operation.contextRole ? { contextRole: operation.contextRole } : {}),
    ...(operation.contextValue ? { contextValue: operation.contextValue } : {}),
  }
}

function buildInheritedRelationships(
  vocabulary: ServiceVocabularyCurationCandidate
): ComposedRelationship[] {
  const byConceptKey = new Map<string, ComposedRelationship>()
  for (const relationship of vocabulary.crossRegistryRelationships ?? []) {
    byConceptKey.set(relationship.conceptKey, {
      relationshipId: inheritedRelationshipId(relationship.conceptKey),
      relationshipType: relationship.relationshipType,
      memberIds: relationship.memberIds,
      active: true,
    })
  }
  for (const records of Object.values(vocabulary.registries)) {
    for (const record of records) {
      for (const relationship of record.crossRegistryRelationships ?? []) {
        if (!byConceptKey.has(relationship.conceptKey)) {
          byConceptKey.set(relationship.conceptKey, {
            relationshipId: inheritedRelationshipId(relationship.conceptKey),
            relationshipType: relationship.relationshipType,
            memberIds: relationship.memberIds,
            active: true,
          })
        }
      }
    }
  }
  return [...byConceptKey.values()]
}

function composeRelationships(
  vocabulary: ServiceVocabularyCurationCandidate,
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): ComposedRelationship[] {
  const composed = new Map<string, ComposedRelationship>()
  for (const relationship of buildInheritedRelationships(vocabulary)) {
    composed.set(relationship.relationshipId, { ...relationship })
  }
  for (const operation of candidate.relationshipOperations) {
    composed.set(operation.relationshipId, {
      relationshipId: operation.relationshipId,
      relationshipType: operation.relationshipType,
      memberIds: operation.memberIds,
      ...(operation.contextRole ? { contextRole: operation.contextRole } : {}),
      ...(operation.contextValue
        ? { contextValue: operation.contextValue }
        : {}),
      active: true,
    })
  }
  for (const retirement of candidate.relationshipRetirements ?? []) {
    const existing = composed.get(retirement.relationshipId)
    if (!existing) {
      reject(`Unknown relationship retirement: ${retirement.relationshipId}`)
    }
    if (
      existing.relationshipType !== retirement.relationshipType ||
      normalizeRelationshipMembers(existing.memberIds) !==
        normalizeRelationshipMembers(retirement.memberIds)
    ) {
      reject(
        `Relationship retirement identity mismatch: ${retirement.relationshipId}`
      )
    }
    composed.set(retirement.relationshipId, { ...existing, active: false })
  }
  return [...composed.values()]
}

function validateRelationshipRetirements(
  vocabulary: ServiceVocabularyCurationCandidate,
  candidate: ServiceVocabularyTopicWaveCurationCandidate,
  decisionById: ReadonlyMap<string, ServiceVocabularyTopicWaveSourceDecision>
): void {
  const retirements = candidate.relationshipRetirements ?? []
  if (!isCandidate2(candidate)) {
    if (retirements.length > 0) {
      reject("candidate.1 must not declare relationship retirements")
    }
    return
  }
  if (candidate.predecessorCandidateId !== B2A3_W1_CREATIVE_CANDIDATE_ID) {
    reject("candidate.2 must declare predecessorCandidateId to candidate.1")
  }
  if (duplicates(retirements.map((item) => item.relationshipId)).length > 0) {
    reject("Duplicate relationship retirement")
  }
  const preRetirement = composeRelationships(vocabulary, {
    ...candidate,
    relationshipRetirements: [],
  })
  const preRetirementById = new Map(
    preRetirement.map((relationship) => [
      relationship.relationshipId,
      relationship,
    ])
  )
  for (const retirement of retirements) {
    if (retirement.sourceDecisionIds.length === 0) {
      reject(`${retirement.relationshipId}: retirement lacks source trace`)
    }
    if (duplicates(retirement.sourceDecisionIds).length > 0) {
      reject(`${retirement.relationshipId}: duplicate retirement source trace`)
    }
    for (const sourceDecisionId of retirement.sourceDecisionIds) {
      if (!decisionById.has(sourceDecisionId)) {
        reject(
          `${retirement.relationshipId}: retirement fabricates source ${sourceDecisionId}`
        )
      }
    }
    if (!preRetirementById.has(retirement.relationshipId)) {
      reject(`Unknown relationship retirement: ${retirement.relationshipId}`)
    }
  }
  const composed = composeRelationships(vocabulary, candidate)
  for (const relationship of composed) {
    if (!relationship.active && relationship.memberIds.includes("specialization.color-grading")) {
      continue
    }
    if (
      relationship.active &&
      relationship.memberIds.includes("specialization.color-grading")
    ) {
      reject(
        `Active relationship ${relationship.relationshipId} still references deprecated specialization.color-grading`
      )
    }
  }
}

function validateContextRoles(
  candidate: ServiceVocabularyTopicWaveCurationCandidate,
  relationshipById: ReadonlyMap<
    string,
    ServiceVocabularyTopicWaveRelationshipOperation
  >
): void {
  if (!isCandidate2(candidate)) return

  for (const operation of candidate.relationshipOperations) {
    if (
      operation.contextRole &&
      !SERVICE_VOCABULARY_TOPIC_WAVE_CONTEXT_ROLES.includes(
        operation.contextRole
      )
    ) {
      reject(`${operation.relationshipId}: unsupported contextRole`)
    }
    if (
      operation.contextRole === "content-format" &&
      operation.contextValue &&
      !SERVICE_VOCABULARY_TOPIC_WAVE_CONTENT_FORMAT_VALUES.includes(
        operation.contextValue as (typeof SERVICE_VOCABULARY_TOPIC_WAVE_CONTENT_FORMAT_VALUES)[number]
      )
    ) {
      reject(`${operation.relationshipId}: unsupported content-format value`)
    }
    if (
      operation.contextRole === "output-language" &&
      !operation.memberIds.some((memberId) =>
        memberId.startsWith("natural-language.")
      )
    ) {
      reject(
        `${operation.relationshipId}: output-language requires a natural-language member`
      )
    }
  }

  for (const sourceSkillId of OUTPUT_LANGUAGE_SOURCE_IDS) {
    const decision = candidate.sourceDecisions.find(
      (item) => item.sourceSkillId === sourceSkillId
    )
    if (!decision) reject(`Missing output-language source ${sourceSkillId}`)
    if (
      decision!.targetIds.some((targetId) =>
        targetId.startsWith("natural-language.")
      )
    ) {
      reject(`${sourceSkillId}: natural-language must not be a migration target`)
    }
    const languageRequirements = decision!.relationshipRequirements.filter(
      (requirement) => requirement.contextRole === "output-language"
    )
    if (languageRequirements.length === 0) {
      reject(`${sourceSkillId}: missing output-language relationship context`)
    }
    for (const requirement of languageRequirements) {
      if (
        !requirement.memberIds.some((memberId) =>
          memberId.startsWith("natural-language.")
        )
      ) {
        reject(
          `${sourceSkillId}: output-language context lacks natural-language member`
        )
      }
    }
  }

  for (const [sourceSkillId, expectedFormat] of CONTENT_FORMAT_SOURCE_EXPECTATIONS) {
    const decision = candidate.sourceDecisions.find(
      (item) => item.sourceSkillId === sourceSkillId
    )!
    const formatRequirements = decision.relationshipRequirements.filter(
      (requirement) => {
        const operation = relationshipById.get(requirement.relationshipId)
        return (
          requirement.contextRole === "content-format" &&
          operation?.contextRole === "content-format" &&
          operation.contextValue === expectedFormat
        )
      }
    )
    if (formatRequirements.length === 0) {
      reject(`${sourceSkillId}: missing content-format relationship context`)
    }
  }
}

function validateContextOnlyCorrections(
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): void {
  if (!isCandidate2(candidate)) return
  for (const sourceSkillId of CONTEXT_ONLY_SPLIT_SOURCE_IDS) {
    const decision = candidate.sourceDecisions.find(
      (item) => item.sourceSkillId === sourceSkillId
    )!
    if (decision.proposedAction === "SPLIT") {
      reject(
        `${sourceSkillId}: context-only row must not remain a SPLIT migration`
      )
    }
    for (const targetId of decision.targetIds) {
      if (targetId.startsWith("natural-language.")) {
        reject(
          `${sourceSkillId}: natural-language must not be a migration target`
        )
      }
      if (targetId.startsWith("platform.")) {
        reject(`${sourceSkillId}: platform must not be a migration target`)
      }
      const layer = decision.targetLayers.find(
        (item) => item.targetId === targetId
      )
      if (
        layer &&
        (layer.semanticRole === "language-context" ||
          layer.semanticRole === "platform-context" ||
          layer.semanticRole === "domain-context")
      ) {
        reject(
          `${sourceSkillId}: context identity must not be a migration target layer`
        )
      }
    }
    const hasContextRelationship = decision.relationshipRequirements.some(
      (requirement) =>
        requirement.memberIds.some(
          (memberId) =>
            memberId.startsWith("natural-language.") ||
            memberId.startsWith("platform.") ||
            memberId.startsWith("specialization.")
        )
    )
    if (!hasContextRelationship) {
      reject(
        `${sourceSkillId}: corrected context-only row lacks relational context`
      )
    }
  }
}

function validateCandidate2ReviewFindings(
  candidate: ServiceVocabularyTopicWaveCurationCandidate,
  relationshipById: ReadonlyMap<
    string,
    ServiceVocabularyTopicWaveRelationshipOperation
  >
): void {
  if (!isCandidate2(candidate)) return

  const prototyping = candidate.sourceDecisions.find(
    (item) => item.sourceSkillId === "skill_prototyping"
  )!
  if (prototyping.proposedAction !== "MAP") {
    reject("skill_prototyping must MAP to skill.prototyping only")
  }
  if (prototyping.targetIds.length !== 1) {
    reject("skill_prototyping must have exactly one migration target")
  }
  if (prototyping.targetIds[0] !== "skill.prototyping") {
    reject("skill_prototyping migration target must be skill.prototyping")
  }

  if (relationshipById.has("sound-effects-canonical")) {
    reject("Redundant sound-effects-canonical relationship must be removed")
  }
  for (const sourceSkillId of ["skill_sfx", "skill_sound-effects"] as const) {
    const decision = candidate.sourceDecisions.find(
      (item) => item.sourceSkillId === sourceSkillId
    )!
    if (
      decision.relationshipRequirements.some(
        (requirement) => requirement.relationshipId === "sound-effects-canonical"
      )
    ) {
      reject(`${sourceSkillId}: redundant alias relationship requirement`)
    }
  }

  for (const sourceSkillId of MEDIUM_CONFIDENCE_SOURCE_IDS) {
    const decision = candidate.sourceDecisions.find(
      (item) => item.sourceSkillId === sourceSkillId
    )!
    if (decision.confidence !== "MEDIUM") {
      reject(`${sourceSkillId}: confidence must be downgraded to MEDIUM`)
    }
  }

  const uiUxCore = relationshipById.get("ui-ux-core")
  if (!uiUxCore) reject("ui-ux-core relationship is required")
  if (
    !sameMembers(uiUxCore!.sourceDecisionIds, [
      "skill_ui-design",
      "skill_ux-design",
    ])
  ) {
    reject("ui-ux-core source trace must be limited to UI/UX design authorities")
  }
  if (!relationshipById.has("mobile-ui-context")) {
    reject("mobile-ui-context relationship must be retained")
  }
  if (!relationshipById.has("web-ui-platform")) {
    reject("web-ui-platform relationship must be retained")
  }
}

function reject(message: string): never {
  throw new ServiceVocabularyTopicWaveValidationError(message)
}

function stableStringify(value: unknown): string {
  return JSON.stringify(value)
}

function digestIds(ids: readonly string[]): string {
  return createHash("sha256")
    .update([...ids].sort().join("\n"), "utf8")
    .digest("hex")
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const duplicate = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) duplicate.add(value)
    seen.add(value)
  }
  return [...duplicate].sort()
}

function sameMembers(
  left: readonly string[],
  right: readonly string[]
): boolean {
  return (
    left.length === right.length &&
    [...left].sort().every((value, index) => value === [...right].sort()[index])
  )
}

function unionCategoryKeys(
  sourceDecisionIds: readonly string[],
  decisionById: ReadonlyMap<string, ServiceVocabularyTopicWaveSourceDecision>
): string[] {
  return [
    ...new Set(
      sourceDecisionIds.flatMap((sourceSkillId) => {
        const decision = decisionById.get(sourceSkillId)
        if (!decision) reject(`Unknown sourceDecisionId ${sourceSkillId}`)
        return decision.categoryApplicability
      })
    ),
  ].sort()
}

function buildTargetIndex(
  vocabulary: ServiceVocabularyCurationCandidate,
  technicalCandidate: TechnicalCandidate
): Map<string, TargetRecord> {
  const targetIndex = new Map<string, TargetRecord>()
  for (const [registry, records] of Object.entries(vocabulary.registries)) {
    for (const record of records) {
      if (targetIndex.has(record.id))
        reject(`Duplicate base target ${record.id}`)
      targetIndex.set(record.id, {
        id: record.id,
        registry,
        labels: { ...record.labels },
        aliases: { en: [...record.aliases.en], ar: [...record.aliases.ar] },
        applicableCategoryKeys: [...record.applicableCategoryKeys],
        deprecated: false,
      })
    }
  }
  for (const operation of technicalCandidate.targetOperations) {
    if (operation.operation !== "ADD") continue
    if (targetIndex.has(operation.targetId)) {
      reject(`Frozen technical target collides with base ${operation.targetId}`)
    }
    if (!operation.labels || !operation.aliases) {
      reject(`Frozen technical ADD is malformed: ${operation.targetId}`)
    }
    targetIndex.set(operation.targetId, {
      id: operation.targetId,
      registry: operation.registry,
      labels: { ...operation.labels },
      aliases: {
        en: [...operation.aliases.en],
        ar: [...operation.aliases.ar],
      },
      applicableCategoryKeys: [...(operation.applicableCategoryKeys ?? [])],
      deprecated: false,
    })
  }
  return targetIndex
}

function assertDecisionActionCardinality(
  decision: ServiceVocabularyTopicWaveSourceDecision
): void {
  if (decision.targetIds.length !== decision.targetLayers.length) {
    reject(
      `${decision.sourceSkillId}: targetIds/targetLayers cardinality mismatch`
    )
  }
  if (
    decision.targetIds.some(
      (targetId, index) => targetId !== decision.targetLayers[index]?.targetId
    )
  ) {
    reject(
      `${decision.sourceSkillId}: targetIds/targetLayers ordering mismatch`
    )
  }
  if (duplicates(decision.targetIds).length > 0) {
    reject(`${decision.sourceSkillId}: duplicate targetIds`)
  }

  if (decision.decisionStatus === "DEFERRED_EDITORIAL") {
    if (
      decision.proposedAction !== "REVIEW_REQUIRED" ||
      decision.targetIds.length !== 0 ||
      decision.targetRegistry !== null ||
      decision.confidence !== "EDITORIAL_REVIEW_REQUIRED"
    ) {
      reject(`${decision.sourceSkillId}: deferred decision is not fail-closed`)
    }
    return
  }

  if (
    decision.proposedAction === "REVIEW_REQUIRED" ||
    decision.targetIds.length === 0
  ) {
    reject(
      `${decision.sourceSkillId}: resolved decision lacks a resolved action/target`
    )
  }
  if (decision.proposedAction === "MERGE" && decision.targetIds.length !== 1) {
    reject(
      `${decision.sourceSkillId}: MERGE must have exactly one canonical target`
    )
  }
  if (decision.proposedAction === "SPLIT") {
    if (decision.targetIds.length < 2) {
      reject(
        `${decision.sourceSkillId}: SPLIT must preserve at least two meanings`
      )
    }
    if (decision.relationshipRequirements.length === 0) {
      reject(`${decision.sourceSkillId}: SPLIT requires explicit relationships`)
    }
    const relatedMembers = new Set(
      decision.relationshipRequirements.flatMap((item) => item.memberIds)
    )
    for (const targetId of decision.targetIds) {
      if (!relatedMembers.has(targetId)) {
        reject(
          `${decision.sourceSkillId}: SPLIT target ${targetId} lacks relationship trace`
        )
      }
    }
  }

  const registries = [
    ...new Set(decision.targetLayers.map((item) => item.registry)),
  ]
  const expectedRegistry = registries.length === 1 ? registries[0] : null
  if (decision.targetRegistry !== expectedRegistry) {
    reject(
      `${decision.sourceSkillId}: targetRegistry does not match target layers`
    )
  }
}

function applyTargetOperations(
  targetIndex: Map<string, TargetRecord>,
  operations: readonly ServiceVocabularyTopicWaveTargetOperation[],
  decisionById: ReadonlyMap<string, ServiceVocabularyTopicWaveSourceDecision>
): void {
  const operationIds = operations.map(
    (operation) => `${operation.operation}:${operation.targetId}`
  )
  if (duplicates(operationIds).length > 0) reject("Duplicate target operation")

  const targetContributors = new Map<string, string[]>()
  for (const decision of decisionById.values()) {
    if (decision.decisionStatus !== "RESOLVED_CANDIDATE") continue
    for (const targetId of decision.targetIds) {
      const ids = targetContributors.get(targetId) ?? []
      ids.push(decision.sourceSkillId)
      targetContributors.set(targetId, ids)
    }
  }

  for (const operation of operations) {
    if (!MUTABLE_REGISTRIES.has(operation.registry)) {
      reject(`${operation.operation} may not mutate ${operation.registry}`)
    }
    if (operation.sourceDecisionIds.length === 0) {
      reject(`${operation.operation}:${operation.targetId} lacks source trace`)
    }
    if (duplicates(operation.sourceDecisionIds).length > 0) {
      reject(
        `${operation.operation}:${operation.targetId} duplicates source trace`
      )
    }
    for (const sourceDecisionId of operation.sourceDecisionIds) {
      if (!decisionById.has(sourceDecisionId)) {
        reject(
          `${operation.operation}:${operation.targetId} fabricates source ${sourceDecisionId}`
        )
      }
    }

    if (operation.operation === "ADD") {
      if (targetIndex.has(operation.targetId)) {
        reject(`ADD target already exists: ${operation.targetId}`)
      }
      const expectedContributors =
        targetContributors.get(operation.targetId) ?? []
      if (!sameMembers(operation.sourceDecisionIds, expectedContributors)) {
        reject(`ADD contributor trace drift for ${operation.targetId}`)
      }
      if (
        !sameMembers(
          operation.applicableCategoryKeys,
          unionCategoryKeys(operation.sourceDecisionIds, decisionById)
        )
      ) {
        reject(`ADD category authority drift for ${operation.targetId}`)
      }
      if (!operation.labels.en || !operation.labels.ar) {
        reject(`ADD labels are incomplete for ${operation.targetId}`)
      }
      if (!operation.nativeReviewRequired) {
        reject(`ADD must remain native-review-gated: ${operation.targetId}`)
      }
      targetIndex.set(operation.targetId, {
        id: operation.targetId,
        registry: operation.registry,
        labels: { ...operation.labels },
        aliases: {
          en: [...operation.aliases.en],
          ar: [...operation.aliases.ar],
        },
        applicableCategoryKeys: [...operation.applicableCategoryKeys],
        deprecated: false,
      })
      continue
    }

    const existing = targetIndex.get(operation.targetId)
    if (!existing)
      reject(
        `${operation.operation} target does not exist: ${operation.targetId}`
      )
    if (existing.registry !== operation.registry) {
      reject(
        `${operation.operation} registry mismatch for ${operation.targetId}`
      )
    }

    if (operation.operation === "AMEND") {
      const expectedContributors =
        targetContributors.get(operation.targetId) ?? []
      if (!sameMembers(operation.sourceDecisionIds, expectedContributors)) {
        reject(`AMEND contributor trace drift for ${operation.targetId}`)
      }
      const aliases = operation.changedFields.aliases as
        { en?: readonly string[]; ar?: readonly string[] } | undefined
      const categoryKeys = operation.changedFields.applicableCategoryKeys as
        readonly string[] | undefined
      if (aliases) {
        existing.aliases = {
          en: aliases.en ? [...aliases.en] : existing.aliases.en,
          ar: aliases.ar ? [...aliases.ar] : existing.aliases.ar,
        }
      }
      if (categoryKeys) {
        if (
          !sameMembers(
            categoryKeys,
            unionCategoryKeys(operation.sourceDecisionIds, decisionById)
          )
        ) {
          reject(`AMEND category authority drift for ${operation.targetId}`)
        }
        existing.applicableCategoryKeys = [...categoryKeys]
      }
      continue
    }

    if (operation.replacementTargetId) {
      const replacement = targetIndex.get(operation.replacementTargetId)
      if (!replacement) {
        reject(
          `DEPRECATE replacement is unknown: ${operation.replacementTargetId}`
        )
      }
    }
    existing.deprecated = true
  }
}

function normalizeIdentity(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("en-US")
    .replace(/\s+/g, " ")
}

function validateAliases(targetIndex: ReadonlyMap<string, TargetRecord>): void {
  for (const locale of ["en", "ar"] as const) {
    const recordsByRegistry = new Map<string, TargetRecord[]>()
    for (const record of targetIndex.values()) {
      if (record.deprecated) continue
      const records = recordsByRegistry.get(record.registry) ?? []
      records.push(record)
      recordsByRegistry.set(record.registry, records)
    }
    for (const [registry, records] of recordsByRegistry) {
      const primaryOwner = new Map<string, string>()
      for (const record of records) {
        const normalized = normalizeIdentity(record.labels[locale])
        const owner = primaryOwner.get(normalized)
        if (owner && owner !== record.id) {
          reject(
            `${locale} primary collision in ${registry}: ${owner} / ${record.id}`
          )
        }
        primaryOwner.set(normalized, record.id)
      }
      const aliasOwner = new Map<string, string>()
      for (const record of records) {
        for (const alias of record.aliases[locale]) {
          const normalized = normalizeIdentity(alias)
          if (!normalized) reject(`${record.id}: empty ${locale} alias`)
          if (normalized === normalizeIdentity(record.labels[locale])) {
            reject(`${record.id}: ${locale} alias repeats primary`)
          }
          const primary = primaryOwner.get(normalized)
          if (primary && primary !== record.id) {
            reject(
              `${locale} alias-to-primary collision in ${registry}: ${record.id} / ${primary}`
            )
          }
          const owner = aliasOwner.get(normalized)
          if (owner && owner !== record.id) {
            reject(
              `${locale} alias collision in ${registry}: ${owner} / ${record.id}`
            )
          }
          aliasOwner.set(normalized, record.id)
        }
      }
    }
  }
}

function recalculateSummary(
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): ServiceVocabularyTopicWaveSummary {
  const actionCounts = Object.fromEntries(
    ACTIONS.map((action) => [action, 0])
  ) as Record<(typeof ACTIONS)[number], number>
  const confidenceCounts = Object.fromEntries(
    CONFIDENCES.map((confidence) => [confidence, 0])
  ) as Record<(typeof CONFIDENCES)[number], number>
  for (const decision of candidate.sourceDecisions) {
    actionCounts[decision.proposedAction] += 1
    confidenceCounts[decision.confidence] += 1
  }
  return {
    sourceSkillCount: candidate.sourceDecisions.length,
    resolvedCandidateCount: candidate.sourceDecisions.filter(
      (decision) => decision.decisionStatus === "RESOLVED_CANDIDATE"
    ).length,
    deferredEditorialCount: candidate.sourceDecisions.filter(
      (decision) => decision.decisionStatus === "DEFERRED_EDITORIAL"
    ).length,
    actionCounts,
    confidenceCounts,
    targetAddCount: candidate.targetOperations.filter(
      (operation) => operation.operation === "ADD"
    ).length,
    targetAmendCount: candidate.targetOperations.filter(
      (operation) => operation.operation === "AMEND"
    ).length,
    targetDeprecateCount: candidate.targetOperations.filter(
      (operation) => operation.operation === "DEPRECATE"
    ).length,
    relationshipOperationCount: candidate.relationshipOperations.length,
    arabicNativeReviewCount: candidate.sourceDecisions.filter(
      (decision) => decision.nativeReviewRequired
    ).length,
    editorialQueueCount: candidate.unresolvedEditorialQueue.length,
    publishReadyCount: 0,
  }
}

export function validateTopicWaveRegistryCandidateBinding(
  registry: ServiceVocabularyTopicWaveExplicitDecisionRegistry,
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): void {
  if (registry.id !== candidate.decisionRegistryId) {
    reject("Candidate/registry identity binding drift")
  }
  if (registry.candidateId !== candidate.release.id) {
    reject("Registry/candidate identity binding drift")
  }
  if (stableStringify(registry.scope) !== stableStringify(candidate.scope)) {
    reject("Candidate/registry scope binding drift")
  }
  if (
    stableStringify(registry.decisions) !==
    stableStringify(candidate.sourceDecisions)
  ) {
    reject("Candidate/registry decision equality drift")
  }
  if (
    stableStringify(registry.summary) !== stableStringify(candidate.summary)
  ) {
    reject("Candidate/registry summary binding drift")
  }
}

/** Historical W1 entry point retained for established tests and consumers. */
export function validateB2A3W1RegistryCandidateBinding(
  registry: B2A3W1ExplicitDecisionRegistry,
  candidate: ServiceVocabularyTopicWaveCurationCandidate
): void {
  validateTopicWaveRegistryCandidateBinding(registry, candidate)
}

export function validateServiceVocabularyTopicWaveCurationCandidate(
  candidate: ServiceVocabularyTopicWaveCurationCandidate,
  registry: ServiceVocabularyTopicWaveExplicitDecisionRegistry,
  vocabulary: ServiceVocabularyCurationCandidate,
  migration: ServiceVocabularySourceMigrationCandidate,
  structure: StructureAuthority,
  technicalCandidate: TechnicalCandidate,
  partitionMatrix: PartitionMatrix,
  priorWaveCandidates: readonly ServiceVocabularyTopicWaveCurationCandidate[] = []
): void {
  let policy: ServiceVocabularyTopicWavePolicy
  try {
    policy = topicWavePolicyFor(candidate.scope.waveId)
  } catch (error) {
    reject(error instanceof Error ? error.message : "Unsupported topic-wave policy")
  }
  if (candidate.schema !== SERVICE_VOCABULARY_TOPIC_WAVE_CURATION_SCHEMA) {
    reject("Invalid topic-wave schema")
  }
  if (
    !policy!.candidateRegistryPairs.some(
      ([candidateId, registryId]) =>
        candidate.release.id === candidateId &&
        candidate.decisionRegistryId === registryId
    )
  ) {
    reject("Invalid topic-wave candidate/registry identity")
  }
  if (registry.schema !== policy!.registrySchema) {
    reject("Invalid topic-wave registry schema")
  }
  if (
    candidate.release.status !== "candidate" ||
    candidate.release.ownerApproved ||
    candidate.release.runtimeActive ||
    candidate.release.publishReady
  ) {
    reject("Topic-wave candidate must remain inert and unapproved")
  }
  if (candidate.scope.waveId !== policy!.waveId) reject("Invalid topic-wave ID")
  if (
    candidate.scope.sourceSkillCount !== policy!.sourceCount ||
    candidate.scope.sourceSkillIds.length !== policy!.sourceCount ||
    candidate.sourceDecisions.length !== policy!.sourceCount
  ) {
    reject("Topic-wave source count drift")
  }
  if (
    digestIds(candidate.scope.sourceSkillIds) !==
      policy!.sourceDigestSha256 ||
    candidate.scope.sourceScopeDigestSha256 !== policy!.sourceDigestSha256
  ) {
    reject("Topic-wave source digest drift")
  }
  if (duplicates(candidate.scope.sourceSkillIds).length > 0) {
    reject("Duplicate topic-wave scope source")
  }

  const approvedWave = partitionMatrix.waves.find(
    (wave) => wave.waveId === policy!.waveId
  )
  if (
    !approvedWave ||
    !sameMembers(approvedWave.sourceSkillIds, candidate.scope.sourceSkillIds)
  ) {
    reject("Topic-wave scope differs from approved partition")
  }
  if (!sameMembers(policy!.sourceSkillIds, candidate.scope.sourceSkillIds)) {
    reject("Topic-wave scope differs from policy authority")
  }
  const otherWaveIds = new Set(
    partitionMatrix.waves
      .filter((wave) => wave.waveId !== policy!.waveId)
      .flatMap((wave) => wave.sourceSkillIds)
  )
  if (
    candidate.scope.sourceSkillIds.some((sourceSkillId) =>
      otherWaveIds.has(sourceSkillId)
    )
  ) {
    reject("Topic-wave overlaps another topic wave")
  }
  const technicalIds = new Set(technicalCandidate.scope.sourceSkillIds)
  if (
    candidate.scope.sourceSkillIds.some((sourceSkillId) =>
      technicalIds.has(sourceSkillId)
    )
  ) {
    reject("Topic-wave overlaps frozen technical scope")
  }

  const migrationIds = migration.mappings.map((row) => row.sourceSkillId)
  if (migrationIds.length !== 700 || duplicates(migrationIds).length > 0) {
    reject("Pinned migration inventory drift")
  }
  const migrationById = new Map(
    migration.mappings.map((row) => [row.sourceSkillId, row])
  )
  const structureById = new Map(structure.skills.map((row) => [row.id, row]))
  const categoryKeys = new Set(
    structure.categories.map((category) => category.key)
  )
  const decisionIds = candidate.sourceDecisions.map(
    (decision) => decision.sourceSkillId
  )
  if (!sameMembers(decisionIds, candidate.scope.sourceSkillIds)) {
    reject("Candidate decisions do not equal exact W1 scope")
  }
  if (duplicates(decisionIds).length > 0) reject("Duplicate W1 decision")

  const relationshipById = new Map(
    candidate.relationshipOperations.map((operation) => [
      operation.relationshipId,
      operation,
    ])
  )
  if (relationshipById.size !== candidate.relationshipOperations.length) {
    reject("Duplicate relationship operation")
  }

  for (const decision of candidate.sourceDecisions) {
    const migrationRow = migrationById.get(decision.sourceSkillId)
    const structureRow = structureById.get(decision.sourceSkillId)
    if (!migrationRow || !structureRow) {
      reject(`${decision.sourceSkillId}: fabricated or unknown source`)
    }
    if (
      decision.legacySourceType !== "topic" ||
      migrationRow.sourceType !== "topic" ||
      structureRow.type !== "topic"
    ) {
      reject(`${decision.sourceSkillId}: topic-wave source must be topic`)
    }
    const inheritedPairs: readonly [unknown, unknown, string][] = [
      [decision.sourceSlug, migrationRow.sourceSlug, "sourceSlug"],
      [decision.sourceLabels, migrationRow.sourceLabels, "sourceLabels"],
      [decision.sourceAliases, migrationRow.sourceAliases, "sourceAliases"],
      [
        decision.categoryApplicability,
        migrationRow.categoryApplicability,
        "categoryApplicability",
      ],
      [decision.previousAction, migrationRow.proposedAction, "previousAction"],
      [decision.previousTargetIds, migrationRow.targetIds, "previousTargetIds"],
      [
        decision.categoryApplicability,
        structureRow.categoryKeys,
        "B1.1 category authority",
      ],
    ]
    for (const [actual, expected, field] of inheritedPairs) {
      if (stableStringify(actual) !== stableStringify(expected)) {
        reject(`${decision.sourceSkillId}: inherited ${field} drift`)
      }
    }
    for (const categoryKey of decision.categoryApplicability) {
      if (!categoryKeys.has(categoryKey)) {
        reject(`${decision.sourceSkillId}: unknown category ${categoryKey}`)
      }
    }
    if (
      !decision.reasonCode ||
      !decision.rationale ||
      !decision.evidenceReference ||
      typeof decision.notes !== "string"
    ) {
      reject(`${decision.sourceSkillId}: incomplete explicit semantic decision`)
    }
    if (!decision.nativeReviewRequired) {
      reject(`${decision.sourceSkillId}: native review gate removed`)
    }
    if (
      decision.evidenceKind === "OFFICIAL_SOURCE" &&
      !decision.evidenceReference.startsWith("https://")
    ) {
      reject(`${decision.sourceSkillId}: OFFICIAL_SOURCE requires primary URL`)
    }
    if (
      decision.evidenceKind === "EDITORIAL_JUDGMENT" &&
      (decision.confidence === "HIGH" ||
        decision.confidence === "DETERMINISTIC")
    ) {
      reject(`${decision.sourceSkillId}: editorial judgment is overconfident`)
    }
    assertDecisionActionCardinality(decision)
    for (const requirement of decision.relationshipRequirements) {
      const operation = relationshipById.get(requirement.relationshipId)
      if (!operation) {
        reject(`${decision.sourceSkillId}: unknown relationship requirement`)
      }
      if (!operation.sourceDecisionIds.includes(decision.sourceSkillId)) {
        reject(
          `${decision.sourceSkillId}: relationship lacks reciprocal source trace`
        )
      }
      const expectedRequirement = relationshipRequirementSnapshot(operation)
      if (
        stableStringify(requirement) !== stableStringify(expectedRequirement)
      ) {
        reject(`${decision.sourceSkillId}: relationship requirement drift`)
      }
    }
  }

  const decisionById = new Map(
    candidate.sourceDecisions.map((decision) => [
      decision.sourceSkillId,
      decision,
    ])
  )
  const targetIndex = buildTargetIndex(vocabulary, technicalCandidate)
  for (const priorCandidate of priorWaveCandidates) {
    const priorDecisionById = new Map(
      priorCandidate.sourceDecisions.map((decision) => [
        decision.sourceSkillId,
        decision,
      ])
    )
    applyTargetOperations(
      targetIndex,
      priorCandidate.targetOperations,
      priorDecisionById
    )
  }
  applyTargetOperations(targetIndex, candidate.targetOperations, decisionById)

  for (const decision of candidate.sourceDecisions) {
    for (const layer of decision.targetLayers) {
      const target = targetIndex.get(layer.targetId)
      if (!target || target.deprecated) {
        reject(
          `${decision.sourceSkillId}: target does not exist or is deprecated (${layer.targetId})`
        )
      }
      if (target.registry !== layer.registry) {
        reject(
          `${decision.sourceSkillId}: target registry mismatch (${layer.targetId})`
        )
      }
    }
  }

  for (const operation of candidate.relationshipOperations) {
    if (duplicates(operation.memberIds).length > 0) {
      reject(`${operation.relationshipId}: duplicate relationship member`)
    }
    if (duplicates(operation.sourceDecisionIds).length > 0) {
      reject(`${operation.relationshipId}: duplicate relationship source`)
    }
    for (const memberId of operation.memberIds) {
      const target = targetIndex.get(memberId)
      if (!target || target.deprecated) {
        reject(
          `${operation.relationshipId}: invalid relationship target ${memberId}`
        )
      }
    }
    for (const sourceDecisionId of operation.sourceDecisionIds) {
      const decision = decisionById.get(sourceDecisionId)
      if (!decision)
        reject(`${operation.relationshipId}: fabricated source trace`)
      if (
        !decision.relationshipRequirements.some(
          (requirement) =>
            requirement.relationshipId === operation.relationshipId
        )
      ) {
        reject(
          `${operation.relationshipId}: missing decision relationship trace`
        )
      }
    }
  }

  validateAliases(targetIndex)

  if (policy!.waveId === B2A3_W1_WAVE_ID) {
    validateRelationshipRetirements(vocabulary, candidate, decisionById)
    validateContextRoles(candidate, relationshipById)
    validateContextOnlyCorrections(candidate)
    validateCandidate2ReviewFindings(candidate, relationshipById)
  } else if ((candidate.relationshipRetirements?.length ?? 0) > 0) {
    validateRelationshipRetirements(vocabulary, candidate, decisionById)
  }
  if (policy!.waveId === B2A3_W3_WAVE_ID) {
    validateW3SemanticSubstantiation(candidate)
  }
  if (policy!.waveId === B2A3_W2_WAVE_ID) {
    validateW2Candidate2SemanticCorrections(candidate)
  }
  validateW4BoundaryCorrection(candidate)

  const deferredIds = candidate.sourceDecisions
    .filter((decision) => decision.decisionStatus === "DEFERRED_EDITORIAL")
    .map((decision) => decision.sourceSkillId)
  const queueIds = candidate.unresolvedEditorialQueue.map(
    (item) => item.sourceSkillId
  )
  if (!sameMembers(deferredIds, queueIds) || duplicates(queueIds).length > 0) {
    reject("Editorial queue does not exactly equal deferred decisions")
  }
  for (const item of candidate.unresolvedEditorialQueue) {
    const decision = decisionById.get(item.sourceSkillId)
    if (
      !decision ||
      item.reasonCode !== decision.reasonCode ||
      item.rationale !== decision.rationale ||
      !item.nativeReviewRequired
    ) {
      reject(`${item.sourceSkillId}: editorial queue detail drift`)
    }
  }

  const summary = recalculateSummary(candidate)
  if (stableStringify(summary) !== stableStringify(candidate.summary)) {
    reject("Candidate summary is not recalculated from exact rows")
  }

  validateTopicWaveRegistryCandidateBinding(registry, candidate)
}
