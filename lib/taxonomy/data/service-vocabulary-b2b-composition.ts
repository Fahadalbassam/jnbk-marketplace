import type { ServiceVocabularyDomainCurationWaveCandidate } from "@/lib/taxonomy/data/service-vocabulary-domain-curation-types"
import {
  SERVICE_VOCABULARY_REGISTRY_LAYERS,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularyCurationRecord,
  type ServiceVocabularyCrossRegistryRelationship,
  type ServiceVocabularyMigrationAction,
  type ServiceVocabularyMigrationConfidence,
  type ServiceVocabularyRegistryLayer,
  type ServiceVocabularySourceMigrationCandidate,
  type ServiceVocabularySourceMigrationRow,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  B2B_DEFERRAL_PARTITION,
  B2B2_MIGRATION_CANDIDATE_ID,
  B2B2_MIGRATION_CANDIDATE_VERSION,
  B2B2_VOCABULARY_CANDIDATE_ID,
  B2B2_VOCABULARY_CANDIDATE_VERSION,
  B2B_MIGRATION_CANDIDATE_ID,
  B2B_MIGRATION_CANDIDATE_VERSION,
  B2B_PINNED_AUTHORITIES,
  B2B_SOURCE_PARTITION,
  B2B_VOCABULARY_CANDIDATE_ID,
  B2B_VOCABULARY_CANDIDATE_VERSION,
  B2B_W3_MAP_PERFORMANCE_SOURCE_IDS,
  B2B_W3_MERGE_SOURCE_IDS,
  SERVICE_VOCABULARY_B2B2_MIGRATION_AUTHORITY_SCHEMA,
  SERVICE_VOCABULARY_B2B2_SEMANTIC_AUTHORITY_SCHEMA,
  type ServiceVocabularyB2bMigrationCandidate,
  type ServiceVocabularyB2bSemanticRelationship,
  type ServiceVocabularyB2bSemanticRelationshipRetirement,
  type ServiceVocabularyB2bSourceAuthority,
  type ServiceVocabularyB2bSourceMigrationRow,
  type ServiceVocabularyB2bVocabularyCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-b2b-composition-types"
import type {
  ServiceVocabularyTopicWaveCurationCandidate,
  ServiceVocabularyTopicWaveRelationshipOperation,
} from "@/lib/taxonomy/data/service-vocabulary-topic-wave-curation-types"

type WaveOverlay =
  | ServiceVocabularyDomainCurationWaveCandidate
  | ServiceVocabularyTopicWaveCurationCandidate

type TargetOperation = WaveOverlay["targetOperations"][number]
type SourceDecision = WaveOverlay["sourceDecisions"][number]

type ComposedTarget = {
  id: string
  registry: ServiceVocabularyRegistryLayer
  labels: { en: string; ar: string }
  aliases: { en: string[]; ar: string[] }
  applicableCategoryKeys: string[]
  nativeReviewRequired: boolean
  provenance: ServiceVocabularyCurationRecord["provenance"]
  crossRegistryRelationships: ServiceVocabularyCrossRegistryRelationship[]
  replacementMetadata: ServiceVocabularyCurationRecord["replacementMetadata"]
  deprecated: boolean
}

type ComposedRelationship = {
  relationshipId: string
  relationshipType: string
  memberIds: readonly string[]
  contextRole?: string
  contextValue?: string
  active: boolean
  sourceAuthorityIds: readonly string[]
  sourceDecisionIds: readonly string[]
}

export type B2bCompositionInputs = Readonly<{
  baseVocabulary: ServiceVocabularyCurationCandidate
  baseMigration: ServiceVocabularySourceMigrationCandidate
  technical: ServiceVocabularyDomainCurationWaveCandidate
  w1: ServiceVocabularyTopicWaveCurationCandidate
  w2: ServiceVocabularyTopicWaveCurationCandidate
  w3: ServiceVocabularyTopicWaveCurationCandidate
  w4: ServiceVocabularyTopicWaveCurationCandidate
}>

export type B2bCompositionResult = Readonly<{
  vocabulary: ServiceVocabularyB2bVocabularyCandidate
  migration: ServiceVocabularyB2bMigrationCandidate
  summary: ReturnType<typeof summarizeComposition>
}>

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right))
}

function sameMembers(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length &&
    sortedUnique(left).every(
      (value, index) => value === sortedUnique(right)[index]
    )
  )
}

function countOperations(wave: WaveOverlay) {
  return {
    add: wave.targetOperations.filter((item) => item.operation === "ADD").length,
    amend: wave.targetOperations.filter((item) => item.operation === "AMEND")
      .length,
    deprecate: wave.targetOperations.filter((item) => item.operation === "DEPRECATE")
      .length,
  }
}

function cloneBaseRecord(record: ServiceVocabularyCurationRecord): ComposedTarget {
  return {
    id: record.id,
    registry: record.registry,
    labels: { ...record.labels },
    aliases: { en: [...record.aliases.en], ar: [...record.aliases.ar] },
    applicableCategoryKeys: [...record.applicableCategoryKeys],
    nativeReviewRequired: record.nativeReviewRequired,
    provenance: { ...record.provenance },
    crossRegistryRelationships: record.crossRegistryRelationships.map((item) => ({
      ...item,
      memberIds: [...item.memberIds],
    })),
    replacementMetadata: record.replacementMetadata
      ? { ...record.replacementMetadata }
      : null,
    deprecated: false,
  }
}

function unionCategoryKeys(
  sourceDecisionIds: readonly string[],
  decisionById: ReadonlyMap<string, SourceDecision>
): string[] {
  return sortedUnique(
    sourceDecisionIds.flatMap((sourceSkillId) => {
      const decision = decisionById.get(sourceSkillId)
      if (!decision) {
        throw new Error(`Unknown sourceDecisionId ${sourceSkillId}`)
      }
      return decision.categoryApplicability
    })
  )
}

function buildDecisionIndex(waves: readonly WaveOverlay[]) {
  const decisionById = new Map<string, SourceDecision>()
  const ownerBySource = new Map<string, string>()
  for (const wave of waves) {
    const authorityId = wave.release.id
    for (const decision of wave.sourceDecisions) {
      if (decisionById.has(decision.sourceSkillId)) {
        throw new Error(`Duplicate source decision ${decision.sourceSkillId}`)
      }
      decisionById.set(decision.sourceSkillId, decision)
      ownerBySource.set(decision.sourceSkillId, authorityId)
    }
  }
  return { decisionById, ownerBySource }
}

function sourceAuthorityForWave(wave: WaveOverlay): ServiceVocabularyB2bSourceAuthority {
  const matching = [
    ["technical", B2B_PINNED_AUTHORITIES.technicalCandidate],
    ["w1", B2B_PINNED_AUTHORITIES.w1Candidate],
    ["w2", B2B_PINNED_AUTHORITIES.w2Candidate],
    ["w3", B2B_PINNED_AUTHORITIES.w3Candidate],
    ["w4", B2B_PINNED_AUTHORITIES.w4Candidate],
  ] as const
  const found = matching.find(([, authority]) => authority.id === wave.release.id)
  if (!found) throw new Error(`Unknown B2B source authority ${wave.release.id}`)
  return { id: found[1].id, sha256: found[1].sha256, role: found[0] }
}

function applyTargetOperations(
  targetIndex: Map<string, ComposedTarget>,
  operations: readonly TargetOperation[],
  decisionById: ReadonlyMap<string, SourceDecision>
): void {
  for (const operation of operations) {
    if (operation.sourceDecisionIds.length === 0) {
      throw new Error(`${operation.operation}:${operation.targetId} lacks source trace`)
    }

    if (operation.operation === "ADD") {
      if (targetIndex.has(operation.targetId)) {
        throw new Error(`Duplicate ADD target ${operation.targetId}`)
      }
      if (
        !sameMembers(
          operation.applicableCategoryKeys,
          unionCategoryKeys(operation.sourceDecisionIds, decisionById)
        )
      ) {
        throw new Error(`ADD category authority drift for ${operation.targetId}`)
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
        nativeReviewRequired: operation.nativeReviewRequired,
        provenance: { ...operation.provenance },
        crossRegistryRelationships: [],
        replacementMetadata: null,
        deprecated: false,
      })
      continue
    }

    const existing = targetIndex.get(operation.targetId)
    if (!existing) {
      throw new Error(`${operation.operation} target missing: ${operation.targetId}`)
    }
    if (existing.registry !== operation.registry) {
      throw new Error(`${operation.operation} registry mismatch for ${operation.targetId}`)
    }

    if (operation.operation === "AMEND") {
      const aliases = operation.changedFields.aliases as
        | { en?: readonly string[]; ar?: readonly string[] }
        | undefined
      const categoryKeys = operation.changedFields.applicableCategoryKeys as
        | readonly string[]
        | undefined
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
          throw new Error(`AMEND category authority drift for ${operation.targetId}`)
        }
        existing.applicableCategoryKeys = [...categoryKeys]
      }
      continue
    }

    if (operation.replacementTargetId) {
      existing.replacementMetadata = {
        canonicalId: operation.replacementTargetId,
        reason: "alias-canonicalization",
      }
    }
    existing.deprecated = true
    existing.crossRegistryRelationships = []
  }
}

function removeDeprecatedRelationshipEmbeds(
  targetIndex: Map<string, ComposedTarget>
): void {
  const deprecatedIds = new Set(
    [...targetIndex.values()]
      .filter((record) => record.deprecated)
      .map((record) => record.id)
  )
  if (deprecatedIds.size === 0) return
  for (const record of targetIndex.values()) {
    record.crossRegistryRelationships = record.crossRegistryRelationships.filter(
      (relationship) =>
        !relationship.memberIds.some((memberId) => deprecatedIds.has(memberId))
    )
  }
}

function composeTargetIndex(inputs: B2bCompositionInputs) {
  const waves = [inputs.technical, inputs.w1, inputs.w2, inputs.w3, inputs.w4]
  const { decisionById } = buildDecisionIndex(waves)
  const targetIndex = new Map<string, ComposedTarget>()

  for (const records of Object.values(inputs.baseVocabulary.registries)) {
    for (const record of records) {
      targetIndex.set(record.id, cloneBaseRecord(record))
    }
  }

  for (const wave of waves) {
    applyTargetOperations(targetIndex, wave.targetOperations, decisionById)
  }

  removeDeprecatedRelationshipEmbeds(targetIndex)

  return { targetIndex, decisionById, waves }
}

function inheritedRelationshipId(conceptKey: string): string {
  return `inherited:${conceptKey}`
}

function composeRelationships(
  vocabulary: ServiceVocabularyCurationCandidate,
  waves: readonly WaveOverlay[]
): Map<string, ComposedRelationship> {
  const relationships = new Map<string, ComposedRelationship>()
  const addInherited = (relationship: ServiceVocabularyCrossRegistryRelationship) => {
    const relationshipId = inheritedRelationshipId(relationship.conceptKey)
    if (!relationships.has(relationshipId)) {
      relationships.set(relationshipId, {
        relationshipId,
        relationshipType: relationship.relationshipType,
        memberIds: [...relationship.memberIds],
        active: true,
        sourceAuthorityIds: [B2B_PINNED_AUTHORITIES.baseVocabulary.id],
        sourceDecisionIds: [],
      })
    }
  }

  for (const relationship of vocabulary.crossRegistryRelationships ?? []) {
    addInherited(relationship)
  }
  for (const records of Object.values(vocabulary.registries)) {
    for (const record of records) {
      for (const relationship of record.crossRegistryRelationships ?? []) {
        addInherited(relationship)
      }
    }
  }

  const conflicts: string[] = []
  for (const wave of waves) {
    for (const operation of wave.relationshipOperations as readonly ServiceVocabularyTopicWaveRelationshipOperation[]) {
      const prior = relationships.get(operation.relationshipId)
      if (
        prior &&
        (prior.relationshipType !== operation.relationshipType ||
          prior.memberIds.join("|") !== [...operation.memberIds].sort().join("|"))
      ) {
        conflicts.push(operation.relationshipId)
      }
      relationships.set(operation.relationshipId, {
        relationshipId: operation.relationshipId,
        relationshipType: operation.relationshipType,
        memberIds: [...operation.memberIds],
        ...(operation.contextRole ? { contextRole: operation.contextRole } : {}),
        ...(operation.contextValue ? { contextValue: operation.contextValue } : {}),
        active: true,
        sourceAuthorityIds: [sourceAuthorityForWave(wave).id],
        sourceDecisionIds: [...operation.sourceDecisionIds],
      })
    }
    const retirements =
      "relationshipRetirements" in wave ? (wave.relationshipRetirements ?? []) : []
    for (const retirement of retirements) {
      const existing = relationships.get(retirement.relationshipId)
      if (!existing) conflicts.push(retirement.relationshipId)
      else relationships.set(retirement.relationshipId, { ...existing, active: false })
    }
  }

  if (conflicts.length > 0) {
    throw new Error(`Relationship conflicts: ${conflicts.join(", ")}`)
  }

  return relationships
}

function deriveCategoryUnionFromMigration(
  migrationRows: readonly ServiceVocabularySourceMigrationRow[]
): Map<string, string[]> {
  const byTarget = new Map<string, Set<string>>()
  const contributingActions = new Set<ServiceVocabularyMigrationAction>([
    "MAP",
    "MERGE",
    "RETAIN_AS_CAPABILITY",
    "SPLIT",
  ])
  for (const row of migrationRows) {
    if (!contributingActions.has(row.proposedAction)) continue
    for (const targetId of row.targetIds) {
      const keys = byTarget.get(targetId) ?? new Set<string>()
      for (const key of row.categoryApplicability) keys.add(key)
      byTarget.set(targetId, keys)
    }
  }
  return new Map(
    [...byTarget.entries()].map(([targetId, keys]) => [
      targetId,
      sortedUnique([...keys]),
    ])
  )
}

function buildMigrationRows(
  inputs: B2bCompositionInputs,
  decisionById: ReadonlyMap<string, SourceDecision>,
  ownerBySource: ReadonlyMap<string, string>
): ServiceVocabularyB2bSourceMigrationRow[] {
  const baseBySource = new Map(
    inputs.baseMigration.mappings.map((row) => [row.sourceSkillId, row])
  )
  const waves = [inputs.technical, inputs.w1, inputs.w2, inputs.w3, inputs.w4]
  const waveByAuthorityId = new Map(waves.map((wave) => [wave.release.id, wave]))
  const orderedSourceIds = waves.flatMap((wave) => wave.scope.sourceSkillIds)

  return orderedSourceIds.map((sourceSkillId) => {
    const baseRow = baseBySource.get(sourceSkillId)
    const decision = decisionById.get(sourceSkillId)
    if (!baseRow || !decision) {
      throw new Error(`Missing base row or decision for ${sourceSkillId}`)
    }
    const ownerId = ownerBySource.get(sourceSkillId)
    const owner = ownerId ? waveByAuthorityId.get(ownerId) : undefined
    if (!owner) throw new Error(`Missing source authority for ${sourceSkillId}`)
    const sourceAuthority = sourceAuthorityForWave(owner)
    const isTopicWave = "targetLayers" in decision

    return {
      sourceSkillId: baseRow.sourceSkillId,
      sourceSlug: baseRow.sourceSlug,
      sourceType: baseRow.sourceType,
      sourceLabels: { ...baseRow.sourceLabels },
      sourceAliases: {
        en: [...baseRow.sourceAliases.en],
        ar: [...baseRow.sourceAliases.ar],
      },
      sourceCategoryKeys: [...baseRow.sourceCategoryKeys],
      categoryApplicability: [...decision.categoryApplicability],
      provenance: {
        ...decision.provenance,
        sourceReleaseId:
          decision.provenance.sourceReleaseId ??
          B2B_PINNED_AUTHORITIES.baseVocabulary.id,
        structureCandidateId:
          decision.provenance.structureCandidateId ??
          B2B_PINNED_AUTHORITIES.structureCandidate.id,
        generatedAt: "2026-08-09",
        ownerApproved: false,
      },
      aliasDisposition: {
        preserveSourceAliases:
          "aliasDisposition" in decision
            ? decision.aliasDisposition.preserveSourceAliases
            : true,
        reviewRequired:
          "aliasDisposition" in decision
            ? decision.aliasDisposition.reviewRequired
            : true,
      },
      arabicReviewStatus:
        "arabicReviewStatus" in decision
          ? decision.arabicReviewStatus
          : baseRow.arabicReviewStatus,
      nativeReviewRequired: decision.nativeReviewRequired,
      reviewNotes: "notes" in decision ? decision.notes : baseRow.reviewNotes,
      proposedAction: decision.proposedAction,
      targetIds: [...decision.targetIds],
      targetRegistry: decision.targetRegistry,
      confidence: decision.confidence,
      rationale: decision.rationale,
      editorialReviewRequired: decision.editorialReviewRequired,
      publishReady: false,
      decisionStatus: decision.decisionStatus,
      reasonCode: decision.reasonCode,
      sourceAuthority,
      sourceDecisionTrace: isTopicWave
        ? { kind: "topic-wave", authority: sourceAuthority, decision }
        : { kind: "technical", authority: sourceAuthority, decision },
      ...(isTopicWave
        ? {
            targetLayers: [...decision.targetLayers],
            relationshipRequirements: [...decision.relationshipRequirements],
          }
        : {}),
      ...(baseRow.proposedArLabel
        ? { proposedArLabel: baseRow.proposedArLabel }
        : {}),
    } satisfies ServiceVocabularyB2bSourceMigrationRow
  })
}

function summarizeComposition(
  inputs: B2bCompositionInputs,
  targetIndex: ReadonlyMap<string, ComposedTarget>,
  relationships: ReadonlyMap<string, ComposedRelationship>,
  migrationRows: readonly ServiceVocabularySourceMigrationRow[]
) {
  const waves = [inputs.technical, inputs.w1, inputs.w2, inputs.w3, inputs.w4]
  const baseRegistryCounts = Object.fromEntries(
    SERVICE_VOCABULARY_REGISTRY_LAYERS.map((layer) => [
      layer,
      inputs.baseVocabulary.registries[layer].length,
    ])
  )
  const finalRegistryCounts = Object.fromEntries(
    SERVICE_VOCABULARY_REGISTRY_LAYERS.map((layer) => [
      layer,
      [...targetIndex.values()].filter((record) => record.registry === layer)
        .length,
    ])
  )
  const subtitlingAdds = waves.flatMap((wave) =>
    wave.targetOperations.filter(
      (operation) =>
        operation.operation === "ADD" && operation.targetId === "skill.subtitling"
    )
  )
  const mergeSourceIds = migrationRows
    .filter((row) => row.proposedAction === "MERGE")
    .map((row) => row.sourceSkillId)
    .sort()

  return {
    sourceTotal: B2B_SOURCE_PARTITION.total,
    resolvedSourceCount:
      B2B_SOURCE_PARTITION.total - B2B_DEFERRAL_PARTITION.total,
    deferredSourceCount: B2B_DEFERRAL_PARTITION.total,
    baseRegistryCounts,
    finalRegistryCounts,
    finalTargetTotal: targetIndex.size,
    finalActiveTargetTotal: [...targetIndex.values()].filter(
      (record) => !record.deprecated
    ).length,
    technicalDelta: countOperations(inputs.technical),
    w1Delta: countOperations(inputs.w1),
    w2Delta: countOperations(inputs.w2),
    w3Delta: countOperations(inputs.w3),
    w4Delta: countOperations(inputs.w4),
    baseRelationshipCount: inputs.baseVocabulary.crossRegistryRelationships.length,
    waveRelationshipCount: waves.reduce(
      (total, wave) => total + wave.relationshipOperations.length,
      0
    ),
    relationshipRetirementCount: waves.reduce(
      (total, wave) =>
        total +
        ("relationshipRetirements" in wave ? (wave.relationshipRetirements?.length ?? 0) : 0),
      0
    ),
    finalActiveRelationshipCount: [...relationships.values()].filter(
      (relationship) => relationship.active
    ).length,
    relationshipConflictCount: 0,
    subtitlingAddCount: subtitlingAdds.length,
    subtitlingOwner:
      "service-vocabulary-domain-curation-wave1-creative-candidate-2026-08-08-2",
    finalMergeCount: mergeSourceIds.length,
    finalMergeSourceIds: mergeSourceIds,
    nativeReviewRequiredCount: [...targetIndex.values()].filter(
      (record) => record.nativeReviewRequired
    ).length,
    deferredByWave: [
      inputs.technical.summary.deferredEditorialCount,
      inputs.w1.summary.deferredEditorialCount,
      inputs.w2.summary.deferredEditorialCount,
      inputs.w3.summary.deferredEditorialCount,
      inputs.w4.summary.deferredEditorialCount,
    ],
  }
}

function countMigrationSummary(mappings: readonly ServiceVocabularySourceMigrationRow[]) {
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
  for (const row of mappings) {
    actionCounts[row.proposedAction] += 1
    confidenceCounts[row.confidence] += 1
  }
  return {
    sourceSkillCount: mappings.length,
    sourceMappingCount: mappings.length,
    unclassifiedCount: 0,
    actionCounts,
    confidenceCounts,
    reviewRequiredCount: mappings.filter(
      (row) => row.proposedAction === "REVIEW_REQUIRED"
    ).length,
    deterministicCount: mappings.filter(
      (row) => row.confidence === "DETERMINISTIC"
    ).length,
    arabicCollisionCount: 2,
    publishReadyCount: 0,
  }
}

export function composeB2bServiceVocabulary(
  inputs: B2bCompositionInputs
): B2bCompositionResult {
  const waves = [inputs.technical, inputs.w1, inputs.w2, inputs.w3, inputs.w4]
  const { targetIndex, decisionById } = composeTargetIndex(inputs)
  const { ownerBySource } = buildDecisionIndex(waves)
  const migrationRows = buildMigrationRows(inputs, decisionById, ownerBySource)
  const categoryUnion = deriveCategoryUnionFromMigration(migrationRows)

  for (const [targetId, keys] of categoryUnion) {
    const record = targetIndex.get(targetId)
    if (!record) continue
    record.applicableCategoryKeys = [...keys]
  }

  const relationships = composeRelationships(inputs.baseVocabulary, waves)
  for (const relationship of relationships.values()) {
    if (!relationship.active) continue
    for (const memberId of relationship.memberIds) {
      const member = targetIndex.get(memberId)
      if (!member || member.deprecated) {
        throw new Error(
          `Active relationship ${relationship.relationshipId} references missing or deprecated member ${memberId}`
        )
      }
    }
  }

  const activeCrossRegistryRelationships = [
    ...(inputs.baseVocabulary.crossRegistryRelationships ?? []),
  ].filter(
    (relationship) =>
      relationships.get(inheritedRelationshipId(relationship.conceptKey))
        ?.active !== false
  )

  const semanticRelationships: ServiceVocabularyB2bSemanticRelationship[] = [
    ...relationships.values(),
  ]
    .filter((relationship) => relationship.active)
    .map((relationship) => ({
      relationshipId: relationship.relationshipId,
      relationshipType: relationship.relationshipType,
      memberIds: [...relationship.memberIds],
      ...(relationship.contextRole ? { contextRole: relationship.contextRole } : {}),
      ...(relationship.contextValue ? { contextValue: relationship.contextValue } : {}),
      active: true as const,
      sourceAuthorityIds: [...relationship.sourceAuthorityIds],
      sourceDecisionIds: [...relationship.sourceDecisionIds],
    }))
    .sort((left, right) => left.relationshipId.localeCompare(right.relationshipId))

  const semanticRelationshipRetirements: ServiceVocabularyB2bSemanticRelationshipRetirement[] =
    waves.flatMap((wave) =>
      ("relationshipRetirements" in wave ? wave.relationshipRetirements ?? [] : []).map(
        (retirement) => ({
          relationshipId: retirement.relationshipId,
          relationshipType: retirement.relationshipType,
          memberIds: [...retirement.memberIds],
          sourceAuthorityIds: [sourceAuthorityForWave(wave).id],
          sourceDecisionIds: [...retirement.sourceDecisionIds],
          reason: retirement.reason,
        })
      )
    )

  const registries = Object.fromEntries(
    SERVICE_VOCABULARY_REGISTRY_LAYERS.map((layer) => [
      layer,
      [...targetIndex.values()]
        .filter((record) => record.registry === layer)
        .sort((left, right) => left.id.localeCompare(right.id))
        .map(
          (record) =>
            ({
              id: record.id,
              registry: record.registry,
              labels: record.labels,
              aliases: record.aliases,
              status: "candidate",
              nativeReviewRequired: record.nativeReviewRequired,
              provenance: record.provenance,
              applicableCategoryKeys: record.applicableCategoryKeys,
              crossRegistryRelationships: record.crossRegistryRelationships,
              replacementMetadata: record.replacementMetadata,
            }) satisfies ServiceVocabularyCurationRecord
        ),
    ])
  ) as unknown as ServiceVocabularyCurationCandidate["registries"]

  const registryCounts = Object.fromEntries(
    SERVICE_VOCABULARY_REGISTRY_LAYERS.map((layer) => [
      layer,
      registries[layer].length,
    ])
  ) as ServiceVocabularyCurationCandidate["summary"]["registryCounts"]

  const vocabulary: ServiceVocabularyB2bVocabularyCandidate = {
    schema: SERVICE_VOCABULARY_B2B2_SEMANTIC_AUTHORITY_SCHEMA,
    release: {
      id: B2B2_VOCABULARY_CANDIDATE_ID,
      version: B2B2_VOCABULARY_CANDIDATE_VERSION,
      status: "candidate",
      generatedAt: "2026-08-09",
      timezone: "Asia/Riyadh",
      semanticSkillCurationStatus: "incomplete",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    identityRules: [...inputs.baseVocabulary.identityRules],
    crossRegistryRelationships: activeCrossRegistryRelationships,
    registries,
    semanticRelationships,
    semanticRelationshipRetirements,
    summary: {
      registryLayerCount: 12,
      registryCounts,
      targetIdCount: targetIndex.size,
      crossRegistryRelationshipCount: activeCrossRegistryRelationships.length,
    },
  }

  const migration: ServiceVocabularyB2bMigrationCandidate = {
    schema: SERVICE_VOCABULARY_B2B2_MIGRATION_AUTHORITY_SCHEMA,
    release: {
      id: B2B2_MIGRATION_CANDIDATE_ID,
      version: B2B2_MIGRATION_CANDIDATE_VERSION,
      status: "candidate",
      generatedAt: "2026-08-09",
      timezone: "Asia/Riyadh",
      semanticSkillCurationStatus: "incomplete",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
    },
    sourceArtifact: { ...inputs.baseMigration.sourceArtifact },
    structureCandidateId: B2B_PINNED_AUTHORITIES.structureCandidate.id,
    vocabularyCandidateId: B2B2_VOCABULARY_CANDIDATE_ID,
    mappings: migrationRows,
    arabicLabelCollisions: inputs.baseMigration.arabicLabelCollisions.map(
      (collision) => ({
        ...collision,
        skillIds: [...collision.skillIds],
      })
    ),
    summary: countMigrationSummary(migrationRows),
  }

  const w3MergeRows = inputs.w3.sourceDecisions.filter(
    (decision) => decision.proposedAction === "MERGE"
  )
  if (
    !sameMembers(
      w3MergeRows.map((decision) => decision.sourceSkillId),
      [...B2B_W3_MERGE_SOURCE_IDS]
    )
  ) {
    throw new Error("W3 MERGE semantics drift")
  }
  for (const sourceId of B2B_W3_MAP_PERFORMANCE_SOURCE_IDS) {
    const row = migrationRows.find((item) => item.sourceSkillId === sourceId)
    if (!row || row.proposedAction !== "MAP") {
      throw new Error(`Expected MAP disposition for ${sourceId}`)
    }
  }

  const summary = summarizeComposition(
    inputs,
    targetIndex,
    relationships,
    migrationRows
  )

  return { vocabulary, migration, summary }
}

export function collectComposedRelationships(
  inputs: B2bCompositionInputs
): ComposedRelationship[] {
  const waves = [inputs.technical, inputs.w1, inputs.w2, inputs.w3, inputs.w4]
  return [...composeRelationships(inputs.baseVocabulary, waves).values()]
}
