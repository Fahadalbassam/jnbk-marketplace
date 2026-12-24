import {
  validateAliasMultiTargetAliases,
  validateServiceVocabularyCurationEnvelope,
  validateServiceVocabularyMigrationEnvelope,
  validateServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-validation"
import {
  SERVICE_VOCABULARY_REGISTRY_LAYERS,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularyCurationRecord,
  type ServiceVocabularyMigrationAction,
  type ServiceVocabularySourceMigrationCandidate,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"
import {
  collectComposedRelationships,
  composeB2bServiceVocabulary,
  type B2bCompositionInputs,
} from "@/lib/taxonomy/data/service-vocabulary-b2b-composition"
import {
  B2B_AUTHORITY_MANIFEST_ID,
  B2B_AUTHORITY_MANIFEST_VERSION,
  B2B_COMPOSITION_ORDER,
  B2B_DEFERRAL_PARTITION,
  B2B_SOURCE_PARTITION,
  B2B_VOCABULARY_CANDIDATE_ID,
  B2B2_AUTHORITY_MANIFEST_ID,
  B2B2_AUTHORITY_MANIFEST_VERSION,
  B2B2_MIGRATION_CANDIDATE_ID,
  B2B2_VOCABULARY_CANDIDATE_ID,
  SERVICE_VOCABULARY_B2B_COMPOSITION_SCHEMA,
  SERVICE_VOCABULARY_B2B2_MIGRATION_AUTHORITY_SCHEMA,
  SERVICE_VOCABULARY_B2B2_SEMANTIC_AUTHORITY_SCHEMA,
  type ServiceVocabularyB2bCandidate2Manifest,
  type ServiceVocabularyB2bMigrationCandidate,
  type ServiceVocabularyB2bSemanticRelationship,
  type ServiceVocabularyB2bVocabularyCandidate,
  type ServiceVocabularyB2bCompositionManifest,
} from "@/lib/taxonomy/data/service-vocabulary-b2b-composition-types"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"

export class ServiceVocabularyB2bCompositionValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceVocabularyB2bCompositionValidationError"
  }
}

function reject(message: string): never {
  throw new ServiceVocabularyB2bCompositionValidationError(message)
}

function collectRegistryRecords(
  vocabulary: ServiceVocabularyCurationCandidate
): ServiceVocabularyCurationRecord[] {
  return Object.values(vocabulary.registries).flat()
}

function normalizedSortedKeySet(values: readonly string[]): string[] {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right))
}

function deriveB2bApplicableCategoryKeysFromMigration(
  migration: ServiceVocabularySourceMigrationCandidate
): Map<string, readonly string[]> {
  const byTarget = new Map<string, Set<string>>()
  const contributingActions = new Set<ServiceVocabularyMigrationAction>([
    "MAP",
    "MERGE",
    "RETAIN_AS_CAPABILITY",
    "SPLIT",
  ])
  for (const row of migration.mappings) {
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
      normalizedSortedKeySet([...keys]),
    ])
  )
}

export function validateB2bApplicableCategoryKeysFromMigration(
  vocabulary: ServiceVocabularyCurationCandidate,
  migration: ServiceVocabularySourceMigrationCandidate
): void {
  const context = vocabulary.release.id
  const expected = deriveB2bApplicableCategoryKeysFromMigration(migration)
  for (const record of collectRegistryRecords(vocabulary)) {
    const derived = expected.get(record.id)
    if (!derived) continue
    const actual = normalizedSortedKeySet(record.applicableCategoryKeys)
    if (JSON.stringify(actual) !== JSON.stringify(derived)) {
      reject(
        `${context}: applicableCategoryKeys mismatch for ${record.id} (expected migration union)`
      )
    }
  }
}

export function validateB2bSourcePartition(inputs: B2bCompositionInputs): void {
  const waves = [inputs.technical, inputs.w1, inputs.w2, inputs.w3, inputs.w4]
  const counts = waves.map((wave) => wave.scope.sourceSkillIds.length)
  if (counts.join(",") !== "222,126,98,130,124") {
    reject(`Source partition drift: ${counts.join(",")}`)
  }
  const allIds = waves.flatMap((wave) => wave.scope.sourceSkillIds)
  const migrationIds = inputs.baseMigration.mappings.map((row) => row.sourceSkillId)
  if (allIds.length !== B2B_SOURCE_PARTITION.total) {
    reject(`Expected ${B2B_SOURCE_PARTITION.total} composed sources`)
  }
  if (new Set(allIds).size !== B2B_SOURCE_PARTITION.total) {
    reject("Overlapping source partition")
  }
  if (
    [...new Set(allIds)].sort().join("|") !==
    [...migrationIds].sort().join("|")
  ) {
    reject("Source partition does not match base migration universe")
  }
  const deferred = waves.map((wave) => wave.summary.deferredEditorialCount)
  if (deferred.reduce((total, count) => total + count, 0) !== B2B_DEFERRAL_PARTITION.total) {
    reject("Deferred source count drift")
  }
}

export function validateB2bDeferredRows(
  migration: ServiceVocabularySourceMigrationCandidate
): void {
  const deferred = migration.mappings.filter(
    (row) => row.proposedAction === "REVIEW_REQUIRED"
  )
  if (deferred.length !== B2B_DEFERRAL_PARTITION.total) {
    reject(`Expected ${B2B_DEFERRAL_PARTITION.total} deferred rows`)
  }
  for (const row of deferred) {
    if (row.targetIds.length !== 0) {
      reject(`${row.sourceSkillId}: deferred row must not fabricate targets`)
    }
    if (!row.editorialReviewRequired) {
      reject(`${row.sourceSkillId}: deferred row must require editorial review`)
    }
  }
}

export function validateB2bResolvedTargetBinding(
  vocabulary: ServiceVocabularyCurationCandidate,
  migration: ServiceVocabularySourceMigrationCandidate
): void {
  const registryIds = new Set(collectRegistryRecords(vocabulary).map((record) => record.id))
  for (const row of migration.mappings) {
    if (row.proposedAction === "REVIEW_REQUIRED") continue
    for (const targetId of row.targetIds) {
      if (!registryIds.has(targetId)) {
        reject(`${row.sourceSkillId}: missing composed target ${targetId}`)
      }
    }
  }
}

export function validateB2bRelationshipComposition(
  inputs: B2bCompositionInputs,
  vocabulary: ServiceVocabularyCurationCandidate
): void {
  const relationships = collectComposedRelationships(inputs)
  const registryRecords = new Map(
    collectRegistryRecords(vocabulary).map((record) => [record.id, record])
  )
  let conflicts = 0
  for (const relationship of relationships) {
    if (!relationship.active) continue
    if (relationship.relationshipType === "ALIAS_CANONICALIZATION") {
      conflicts += 1
    }
    for (const memberId of relationship.memberIds) {
      const record = registryRecords.get(memberId)
      if (!record || record.replacementMetadata) {
        conflicts += 1
      }
    }
  }
  if (conflicts > 0) {
    reject("Active relationship composition references invalid members")
  }
}

export function validateB2bCompositionManifest(
  manifest: ServiceVocabularyB2bCompositionManifest,
  vocabularySha256: string,
  migrationSha256: string
): void {
  if (manifest.schema !== SERVICE_VOCABULARY_B2B_COMPOSITION_SCHEMA) {
    reject("Unexpected B2B manifest schema")
  }
  if (manifest.release.id !== B2B_AUTHORITY_MANIFEST_ID) {
    reject("Unexpected B2B manifest ID")
  }
  if (manifest.release.version !== B2B_AUTHORITY_MANIFEST_VERSION) {
    reject("Unexpected B2B manifest version")
  }
  if (manifest.compositionOrder.join("|") !== B2B_COMPOSITION_ORDER.join("|")) {
    reject("Composition order drift")
  }
  if (manifest.outputs.vocabularyCandidate.sha256 !== vocabularySha256) {
    reject("Manifest vocabulary SHA mismatch")
  }
  if (manifest.outputs.migrationCandidate.sha256 !== migrationSha256) {
    reject("Manifest migration SHA mismatch")
  }
  if (manifest.summary.relationshipConflictCount !== 0) {
    reject("Manifest relationship conflict count must be zero")
  }
}

export function validateB2bServiceVocabularyComposition(
  inputs: B2bCompositionInputs,
  structureCandidate: ServiceTaxonomyData,
  manifest?: ServiceVocabularyB2bCompositionManifest,
  artifactShas?: Readonly<{ vocabulary: string; migration: string }>
): ReturnType<typeof composeB2bServiceVocabulary> {
  validateB2bSourcePartition(inputs)

  const composed = composeB2bServiceVocabulary(inputs)
  const { vocabulary, migration } = composed

  validateServiceVocabularyCurationEnvelope(vocabulary)
  validateServiceVocabularyMigrationEnvelope(migration)
  validateB2bCurationCandidateSummary(vocabulary)
  validateServiceVocabularySourceMigrationCandidate(
    migration,
    vocabulary,
    structureCandidate
  )
  validateB2bApplicableCategoryKeysFromMigration(vocabulary, migration)
  validateB2bDeferredRows(migration)
  validateB2bResolvedTargetBinding(vocabulary, migration)
  validateB2bRelationshipComposition(inputs, vocabulary)
  validateB2bCrossRegistryIdentityRules(vocabulary)

  if (artifactShas) {
    if (manifest) {
      validateB2bCompositionManifest(
        manifest,
        artifactShas.vocabulary,
        artifactShas.migration
      )
    }
  }

  return composed
}

export function validateB2bCurationCandidateSummary(
  vocabulary: ServiceVocabularyCurationCandidate
): void {
  const context = vocabulary.release.id
  if (vocabulary.schema !== "service-vocabularies-vnext-curation-candidate/v1") {
    reject(`${context}: unexpected schema ${vocabulary.schema}`)
  }
  if (vocabulary.summary.registryLayerCount !== SERVICE_VOCABULARY_REGISTRY_LAYERS.length) {
    reject(`${context}: registry layer count mismatch`)
  }
  const records = collectRegistryRecords(vocabulary)
  if (records.length !== vocabulary.summary.targetIdCount) {
    reject(`${context}: targetIdCount mismatch`)
  }
  for (const layer of SERVICE_VOCABULARY_REGISTRY_LAYERS) {
    const expected = vocabulary.summary.registryCounts[layer]
    const actual = vocabulary.registries[layer]?.length ?? 0
    if (expected !== actual) {
      reject(`${context}: registry count mismatch for ${layer}`)
    }
  }
  if (
    vocabulary.summary.crossRegistryRelationshipCount !==
    vocabulary.crossRegistryRelationships.length
  ) {
    reject(`${context}: crossRegistryRelationshipCount mismatch`)
  }
}

export function validateB2bCrossRegistryIdentityRules(
  vocabulary: ServiceVocabularyCurationCandidate
): void {
  validateAliasMultiTargetAliases(
    collectRegistryRecords(vocabulary).filter(
      (record) => !record.replacementMetadata?.canonicalId
    ),
    vocabulary.release.id
  )
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(",")}}`
  }
  return JSON.stringify(value)
}

function normalizeSemanticRelationship(
  relationship: ServiceVocabularyB2bSemanticRelationship
): string {
  return stableJson({
    relationshipId: relationship.relationshipId,
    relationshipType: relationship.relationshipType,
    memberIds: normalizedSortedKeySet(relationship.memberIds),
    ...(relationship.contextRole ? { contextRole: relationship.contextRole } : {}),
    ...(relationship.contextValue ? { contextValue: relationship.contextValue } : {}),
    active: relationship.active,
    sourceAuthorityIds: normalizedSortedKeySet(relationship.sourceAuthorityIds),
    sourceDecisionIds: normalizedSortedKeySet(relationship.sourceDecisionIds),
  })
}

function validateExactSemanticRelationshipSet(
  expected: readonly ServiceVocabularyB2bSemanticRelationship[],
  actual: readonly ServiceVocabularyB2bSemanticRelationship[]
): void {
  const expectedSet = new Set(expected.map(normalizeSemanticRelationship))
  const actualSet = new Set(actual.map(normalizeSemanticRelationship))
  if (expectedSet.size !== expected.length || actualSet.size !== actual.length) {
    reject("Duplicate semantic relationship")
  }
  if (
    expectedSet.size !== actualSet.size ||
    [...expectedSet].some((relationship) => !actualSet.has(relationship))
  ) {
    reject("Serialized semantic relationship set differs from accepted composed set")
  }
}

/** Validates the serialized candidate.2 bytes, not only an in-memory recomposition. */
export function validateB2bCandidate2Authority(
  inputs: B2bCompositionInputs,
  structureCandidate: ServiceTaxonomyData,
  vocabulary: ServiceVocabularyB2bVocabularyCandidate,
  migration: ServiceVocabularyB2bMigrationCandidate,
  manifest: ServiceVocabularyB2bCandidate2Manifest,
  artifactShas: Readonly<{ vocabulary: string; migration: string }>
): void {
  const expected = composeB2bServiceVocabulary(inputs)
  if (vocabulary.schema !== SERVICE_VOCABULARY_B2B2_SEMANTIC_AUTHORITY_SCHEMA) {
    reject("Unexpected B2B candidate.2 vocabulary schema")
  }
  if (migration.schema !== SERVICE_VOCABULARY_B2B2_MIGRATION_AUTHORITY_SCHEMA) {
    reject("Unexpected B2B candidate.2 migration schema")
  }
  if (
    vocabulary.release.id !== B2B2_VOCABULARY_CANDIDATE_ID ||
    migration.release.id !== B2B2_MIGRATION_CANDIDATE_ID ||
    manifest.release.id !== B2B2_AUTHORITY_MANIFEST_ID ||
    manifest.release.version !== B2B2_AUTHORITY_MANIFEST_VERSION
  ) {
    reject("Unexpected B2B candidate.2 release identity")
  }
  for (const release of [vocabulary.release, migration.release, manifest.release]) {
    if (release.ownerApproved || release.runtimeActive || release.publishReady !== false) {
      reject("B2B candidate.2 release posture drift")
    }
  }
  const { semanticRelationships: _semanticRelationships, semanticRelationshipRetirements: _retirements, ...historicalVocabulary } = vocabulary
  const { publishReady: _vocabularyPublishReady, ...historicalVocabularyRelease } = vocabulary.release
  const { publishReady: _migrationPublishReady, ...historicalMigrationRelease } = migration.release
  const historicalMigration = {
    ...migration,
    release: historicalMigrationRelease,
    mappings: migration.mappings.map(
      ({
        decisionStatus: _decisionStatus,
        reasonCode: _reasonCode,
        sourceAuthority: _sourceAuthority,
        sourceDecisionTrace: _sourceDecisionTrace,
        targetLayers: _targetLayers,
        relationshipRequirements: _relationshipRequirements,
        ...row
      }) => row
    ),
    schema: "service-vocabulary-source-migration-candidate/v1" as const,
  }
  const historicalVocabularyEnvelope = {
    ...historicalVocabulary,
    release: historicalVocabularyRelease,
    schema: "service-vocabularies-vnext-curation-candidate/v1" as const,
  }
  validateServiceVocabularyCurationEnvelope(historicalVocabularyEnvelope)
  validateServiceVocabularyMigrationEnvelope(historicalMigration)
  validateServiceVocabularySourceMigrationCandidate(
    historicalMigration,
    historicalVocabularyEnvelope,
    structureCandidate
  )
  validateB2bApplicableCategoryKeysFromMigration(vocabulary, migration)
  validateB2bDeferredRows(migration)
  validateB2bResolvedTargetBinding(vocabulary, migration)
  validateB2bCrossRegistryIdentityRules(vocabulary)
  validateExactSemanticRelationshipSet(
    expected.vocabulary.semanticRelationships,
    vocabulary.semanticRelationships
  )
  if (stableJson(expected.vocabulary.semanticRelationshipRetirements) !== stableJson(vocabulary.semanticRelationshipRetirements)) {
    reject("Semantic relationship retirement trace drift")
  }
  const records = new Map(collectRegistryRecords(vocabulary).map((record) => [record.id, record]))
  for (const relationship of vocabulary.semanticRelationships) {
    for (const memberId of relationship.memberIds) {
      const record = records.get(memberId)
      if (!record || record.replacementMetadata) {
        reject(`Active semantic relationship references deprecated target ${memberId}`)
      }
    }
  }
  const expectedRows = new Map(expected.migration.mappings.map((row) => [row.sourceSkillId, row]))
  if (migration.mappings.length !== expectedRows.size) reject("Migration source partition drift")
  for (const row of migration.mappings) {
    const expectedRow = expectedRows.get(row.sourceSkillId)
    if (!expectedRow) reject(`Fabricated migration source ${row.sourceSkillId}`)
    const actualTrace = {
      sourceAuthority: row.sourceAuthority,
      decisionStatus: row.decisionStatus,
      reasonCode: row.reasonCode,
      proposedAction: row.proposedAction,
      targetIds: row.targetIds,
      targetRegistry: row.targetRegistry,
      categoryApplicability: row.categoryApplicability,
      targetLayers: row.targetLayers,
      relationshipRequirements: row.relationshipRequirements,
      sourceDecisionTrace: row.sourceDecisionTrace,
    }
    const expectedTrace = {
      sourceAuthority: expectedRow.sourceAuthority,
      decisionStatus: expectedRow.decisionStatus,
      reasonCode: expectedRow.reasonCode,
      proposedAction: expectedRow.proposedAction,
      targetIds: expectedRow.targetIds,
      targetRegistry: expectedRow.targetRegistry,
      categoryApplicability: expectedRow.categoryApplicability,
      targetLayers: expectedRow.targetLayers,
      relationshipRequirements: expectedRow.relationshipRequirements,
      sourceDecisionTrace: expectedRow.sourceDecisionTrace,
    }
    if (stableJson(actualTrace) !== stableJson(expectedTrace)) {
      reject(`${row.sourceSkillId}: migration authority trace drift`)
    }
  }
  if (
    manifest.outputs.vocabularyCandidate.sha256 !== artifactShas.vocabulary ||
    manifest.outputs.migrationCandidate.sha256 !== artifactShas.migration
  ) {
    reject("Candidate.2 manifest output SHA mismatch")
  }
  if (manifest.summary.finalActiveRelationshipCount !== vocabulary.semanticRelationships.length) {
    reject("Candidate.2 manifest semantic relationship summary drift")
  }
}
