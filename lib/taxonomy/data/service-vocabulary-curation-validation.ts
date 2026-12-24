import { createHash } from "node:crypto"

import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import {
  B2A_AUTHORITATIVE_CURATION_PAIR,
  SERVICE_VOCABULARY_REGISTRY_LAYERS,
  type ServiceVocabularyArabicReviewStatus,
  type ServiceVocabularyCurationAuthorityPair,
  type ServiceVocabularyCurationCandidate,
  type ServiceVocabularyCurationRecord,
  type ServiceVocabularyCrossRegistryRelationship,
  type ServiceVocabularyMigrationAction,
  type ServiceVocabularyMigrationConfidence,
  type ServiceVocabularyProvenanceKind,
  type ServiceVocabularyRegistryLayer,
  type ServiceVocabularyRelationshipType,
  type ServiceVocabularySourceMigrationCandidate,
  type ServiceVocabularySourceMigrationRow,
  type ServiceVocabularySourceType,
} from "@/lib/taxonomy/data/service-vocabulary-curation-types"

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

const TARGET_PREFIX_TO_LAYER: Readonly<Record<string, ServiceVocabularyRegistryLayer>> =
  {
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

const AMBIGUOUS_SOURCE_IDS = new Set([
  "skill_bookkeeping",
  "skill_color-grading",
])

const ARABIC_COLLISION_SKILL_IDS = new Set([
  "skill_linkedin-profile",
  "skill_linkedin-optimization",
  "skill_sfx",
  "skill_sound-effects",
])

const SHA256_PATTERN = /^[a-f0-9]{64}$/
const GENERATED_AT_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const AUTHORITY_TIMEZONE = "Asia/Riyadh"

const SOURCE_TYPES = new Set<ServiceVocabularySourceType>([
  "topic",
  "tool",
  "platform",
  "framework",
  "language",
  "runtime",
])

const ARABIC_REVIEW_STATUSES = new Set<ServiceVocabularyArabicReviewStatus>([
  "pending-native-review",
  "collision-isolated",
])

const COLLISION_DISPOSITIONS = new Set(["isolated-with-distinct-proposed-wording"])

const PROVENANCE_KINDS = new Set<ServiceVocabularyProvenanceKind>([
  "vnext-skills-proposal",
  "legacy-skill-monolith",
])

const REPLACEMENT_REASONS = new Set(["alias-canonicalization"])

const RELATIONSHIP_TYPES = new Set<ServiceVocabularyRelationshipType>([
  "CAPABILITY_AND_SPECIALIZATION",
  "EVIDENCE_AND_INDUSTRY",
  "LANGUAGE_AND_TOOL",
  "PLATFORM_AND_SPECIALIZATION",
])

const VOCABULARY_TOP_LEVEL_REQUIRED = [
  "schema",
  "release",
  "identityRules",
  "crossRegistryRelationships",
  "registries",
  "summary",
] as const

const VOCABULARY_RELEASE_REQUIRED = [
  "id",
  "version",
  "status",
  "generatedAt",
  "timezone",
  "semanticSkillCurationStatus",
  "ownerApproved",
  "runtimeActive",
] as const

const VOCABULARY_SUMMARY_REQUIRED = [
  "registryLayerCount",
  "registryCounts",
  "targetIdCount",
  "crossRegistryRelationshipCount",
] as const

const VOCABULARY_RECORD_REQUIRED = [
  "id",
  "registry",
  "labels",
  "aliases",
  "status",
  "nativeReviewRequired",
  "provenance",
  "applicableCategoryKeys",
  "crossRegistryRelationships",
  "replacementMetadata",
] as const

const LABEL_REQUIRED = ["en", "ar"] as const
const ALIAS_REQUIRED = ["en", "ar"] as const
const PROVENANCE_REQUIRED = ["kind", "generatedAt", "ownerApproved"] as const
const PROVENANCE_OPTIONAL = [
  "proposalSchema",
  "sourceReleaseId",
  "structureCandidateId",
] as const
const REPLACEMENT_METADATA_REQUIRED = ["reason"] as const
const REPLACEMENT_METADATA_OPTIONAL = ["retiredProposalId", "canonicalId"] as const
const RELATIONSHIP_REQUIRED = ["conceptKey", "memberIds", "relationshipType"] as const

const MIGRATION_TOP_LEVEL_REQUIRED = [
  "schema",
  "release",
  "sourceArtifact",
  "structureCandidateId",
  "vocabularyCandidateId",
  "mappings",
  "arabicLabelCollisions",
  "summary",
] as const

const SOURCE_ARTIFACT_REQUIRED = [
  "releaseId",
  "sha256",
  "sourceRecordCount",
  "sourceRecordIdDigestSha256",
  "sourceRecordIdDigestCanonicalization",
] as const

const MIGRATION_SUMMARY_REQUIRED = [
  "sourceSkillCount",
  "sourceMappingCount",
  "unclassifiedCount",
  "actionCounts",
  "confidenceCounts",
  "reviewRequiredCount",
  "deterministicCount",
  "arabicCollisionCount",
  "publishReadyCount",
] as const

const MIGRATION_ROW_REQUIRED = [
  "sourceSkillId",
  "sourceSlug",
  "sourceType",
  "sourceLabels",
  "sourceAliases",
  "sourceCategoryKeys",
  "proposedAction",
  "targetIds",
  "targetRegistry",
  "categoryApplicability",
  "confidence",
  "rationale",
  "provenance",
  "aliasDisposition",
  "arabicReviewStatus",
  "nativeReviewRequired",
  "editorialReviewRequired",
  "publishReady",
  "reviewNotes",
] as const

const MIGRATION_ROW_OPTIONAL = ["proposedArLabel"] as const

const ALIAS_DISPOSITION_REQUIRED = ["preserveSourceAliases", "reviewRequired"] as const
const ARABIC_COLLISION_REQUIRED = [
  "arLabel",
  "skillIds",
  "nativeReviewRequired",
  "disposition",
] as const

type StringArrayReadOptions = Readonly<{
  nonblank?: boolean
  unique?: boolean
  uniqueNormalized?: boolean
}>

type LegacySkillSource = Readonly<{
  id: string
  slug: string
  type: string
  labels: Readonly<{ en: string; ar: string }>
  aliases?: Readonly<{ en?: readonly string[]; ar?: readonly string[] }>
  categoryKeys?: readonly string[]
}>

export class ServiceVocabularyCurationValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceVocabularyCurationValidationError"
  }
}

function reject(message: string): never {
  throw new ServiceVocabularyCurationValidationError(message)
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

function readStrictArray(value: unknown, context: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    reject(`${context}: must be an array`)
  }
  return value
}

function readNonNegativeIntegerField(
  record: Record<string, unknown>,
  key: string,
  context: string
): number {
  const value = record[key]
  if (typeof value !== "number") {
    reject(`${context}: ${key} must be a number`)
  }
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    reject(`${context}: ${key} must be a non-negative integer`)
  }
  return value
}

function assertExactCountObjectKeys(
  record: Record<string, unknown>,
  requiredKeys: readonly string[],
  context: string
): void {
  assertExactKeys(record, requiredKeys, [], context)
}

function readNonBlankString(
  record: Record<string, unknown>,
  key: string,
  context: string
): string {
  const value = record[key]
  if (typeof value !== "string" || !value.trim()) {
    reject(`${context}: missing or blank ${key}`)
  }
  return value
}

function readBoolean(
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

function readStrictStringArray(
  value: unknown,
  context: string,
  options: StringArrayReadOptions = {}
): readonly string[] {
  if (!Array.isArray(value)) {
    reject(`${context}: must be an array`)
  }
  const result: string[] = []
  const seen = new Set<string>()
  for (const [index, item] of value.entries()) {
    if (typeof item !== "string") {
      reject(`${context}[${index}]: must be a string`)
    }
    if (options.nonblank && !item.trim()) {
      reject(`${context}[${index}]: blank string entry`)
    }
    const dedupeKey = options.uniqueNormalized ? normalizeLabel(item) : item
    if (options.unique || options.uniqueNormalized) {
      if (seen.has(dedupeKey)) {
        reject(`${context}: duplicate entry ${item}`)
      }
      seen.add(dedupeKey)
    }
    result.push(item)
  }
  return Object.freeze(result)
}

function readStringArray(
  record: Record<string, unknown>,
  key: string,
  context: string,
  options: StringArrayReadOptions = {}
): readonly string[] {
  return readStrictStringArray(record[key], `${context}.${key}`, options)
}

function readOptionalNonBlankString(
  record: Record<string, unknown>,
  key: string,
  context: string
): void {
  const value = record[key]
  if (value === undefined) {
    return
  }
  if (typeof value !== "string" || !value.trim()) {
    reject(`${context}: ${key} must be a nonblank string when present`)
  }
}

function assertSha256(value: string, context: string): void {
  if (!SHA256_PATTERN.test(value)) {
    reject(`${context}: malformed SHA-256`)
  }
}

function assertNonNegativeInteger(value: number, context: string): void {
  if (typeof value !== "number") {
    reject(`${context}: must be a number`)
  }
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    reject(`${context}: must be a non-negative integer`)
  }
}

function normalizeLabel(label: string): string {
  return label.normalize("NFKC").trim().toLocaleLowerCase("en")
}

export function normalizedSortedKeySet(keys: readonly string[]): readonly string[] {
  const seen = new Set<string>()
  for (const key of keys) {
    const trimmed = key.trim()
    if (!trimmed) {
      reject("category keys: blank entry")
    }
    if (seen.has(trimmed)) {
      reject(`category keys: duplicate entry ${trimmed}`)
    }
    seen.add(trimmed)
  }
  return Object.freeze([...seen].sort())
}

export function categoryKeySetsEqual(
  left: readonly string[],
  right: readonly string[]
): boolean {
  return (
    JSON.stringify(normalizedSortedKeySet(left)) ===
    JSON.stringify(normalizedSortedKeySet(right))
  )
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

function isRegistryLayer(value: unknown): value is ServiceVocabularyRegistryLayer {
  return (
    typeof value === "string" &&
    (SERVICE_VOCABULARY_REGISTRY_LAYERS as readonly string[]).includes(value)
  )
}

function assertUniqueStrings(
  values: readonly string[],
  context: string
): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (!value.trim()) {
      reject(`${context}: blank string entry`)
    }
    if (seen.has(value)) {
      reject(`${context}: duplicate entry ${value}`)
    }
    seen.add(value)
  }
}

function parseLabels(value: unknown, context: string): void {
  const record = assertPlainObject(value, context)
  assertExactKeys(record, LABEL_REQUIRED, [], context)
  readNonBlankString(record, "en", context)
  readNonBlankString(record, "ar", context)
}

function parseAliases(value: unknown, context: string): void {
  const record = assertPlainObject(value, context)
  assertExactKeys(record, ALIAS_REQUIRED, [], context)
  readStringArray(record, "en", `${context}.aliases`, { nonblank: true, uniqueNormalized: true })
  readStringArray(record, "ar", `${context}.aliases`, { nonblank: true, uniqueNormalized: true })
}

function parseProvenance(value: unknown, context: string): void {
  const record = assertPlainObject(value, context)
  assertExactKeys(record, PROVENANCE_REQUIRED, PROVENANCE_OPTIONAL, context)
  const kind = readNonBlankString(record, "kind", context)
  if (!PROVENANCE_KINDS.has(kind as ServiceVocabularyProvenanceKind)) {
    reject(`${context}: unknown provenance kind ${kind}`)
  }
  readNonBlankString(record, "generatedAt", context)
  readBoolean(record, "ownerApproved", context)
  readOptionalNonBlankString(record, "proposalSchema", context)
  readOptionalNonBlankString(record, "sourceReleaseId", context)
  readOptionalNonBlankString(record, "structureCandidateId", context)
}

function parseReplacementMetadata(
  value: unknown,
  context: string
): void {
  if (value === null) {
    return
  }
  const record = assertPlainObject(value, context)
  assertExactKeys(
    record,
    REPLACEMENT_METADATA_REQUIRED,
    REPLACEMENT_METADATA_OPTIONAL,
    context
  )
  const reason = readNonBlankString(record, "reason", context)
  if (!REPLACEMENT_REASONS.has(reason)) {
    reject(`${context}: unknown replacement reason ${reason}`)
  }
  readOptionalNonBlankString(record, "retiredProposalId", context)
  readOptionalNonBlankString(record, "canonicalId", context)
}

function parseRelationship(
  value: unknown,
  context: string
): ServiceVocabularyCrossRegistryRelationship {
  const record = assertPlainObject(value, context)
  assertExactKeys(record, RELATIONSHIP_REQUIRED, [], context)
  const conceptKey = readNonBlankString(record, "conceptKey", context)
  const memberIds = readStringArray(record, "memberIds", context, {
    nonblank: true,
    unique: true,
  })
  const relationshipType = readNonBlankString(record, "relationshipType", context)
  if (!RELATIONSHIP_TYPES.has(relationshipType as ServiceVocabularyRelationshipType)) {
    reject(`${context}: unknown relationshipType ${relationshipType}`)
  }
  return Object.freeze({
    conceptKey,
    memberIds,
    relationshipType: relationshipType as ServiceVocabularyRelationshipType,
  })
}

function parseCurationRelease(value: unknown, context: string): void {
  const record = assertPlainObject(value, context)
  assertExactKeys(record, VOCABULARY_RELEASE_REQUIRED, [], context)
  readNonBlankString(record, "id", context)
  readNonBlankString(record, "version", context)
  if (record.status !== "candidate") {
    reject(`${context}: release.status must be candidate`)
  }
  const generatedAt = readNonBlankString(record, "generatedAt", context)
  if (!GENERATED_AT_PATTERN.test(generatedAt)) {
    reject(`${context}: generatedAt must match YYYY-MM-DD`)
  }
  const timezone = readNonBlankString(record, "timezone", context)
  if (timezone !== AUTHORITY_TIMEZONE) {
    reject(`${context}: timezone must be ${AUTHORITY_TIMEZONE}`)
  }
  if (record.semanticSkillCurationStatus !== "incomplete") {
    reject(`${context}: semanticSkillCurationStatus must be incomplete`)
  }
  if (readBoolean(record, "ownerApproved", context) !== false) {
    reject(`${context}: ownerApproved must be false`)
  }
  if (readBoolean(record, "runtimeActive", context) !== false) {
    reject(`${context}: runtimeActive must be false`)
  }
}

function collectRegistryRecords(
  candidate: ServiceVocabularyCurationCandidate
): ServiceVocabularyCurationRecord[] {
  const context = candidate.release.id
  if (!isPlainObject(candidate.registries)) {
    reject(`${context}: registries must be an object`)
  }
  assertExactKeys(
    candidate.registries as unknown as Record<string, unknown>,
    SERVICE_VOCABULARY_REGISTRY_LAYERS as unknown as readonly string[],
    [],
    `${context}.registries`
  )

  const records: ServiceVocabularyCurationRecord[] = []
  for (const layer of SERVICE_VOCABULARY_REGISTRY_LAYERS) {
    const layerRecords = readStrictArray(
      (candidate.registries as unknown as Record<string, unknown>)[layer],
      `${context}.registries.${layer}`
    )
    for (const [index, record] of layerRecords.entries()) {
      if (!isPlainObject(record)) {
        reject(`${context}.registries.${layer}[${index}]: must be an object`)
      }
      const typedRecord = record as ServiceVocabularyCurationRecord
      if (typedRecord.registry !== layer) {
        reject(
          `${context}: record ${typedRecord.id} registry mismatch (${typedRecord.registry} vs ${layer})`
        )
      }
      records.push(typedRecord)
    }
  }
  return records
}

function computeSourceRecordIdDigest(skills: readonly LegacySkillSource[]): string {
  const ids = skills.map((skill) => skill.id).sort()
  for (const id of ids) {
    if (!/^[\x00-\x7F]*$/.test(id)) {
      reject(`source digest: non-ASCII skill id ${id}`)
    }
  }
  return createHash("sha256")
    .update(Buffer.from(ids.join("\n"), "utf8"))
    .digest("hex")
}

export function deriveApplicableCategoryKeysFromMigration(
  migration: ServiceVocabularySourceMigrationCandidate
): Map<string, readonly string[]> {
  const byTarget = new Map<string, Set<string>>()
  for (const row of migration.mappings) {
    if (row.proposedAction !== "MAP" || row.targetIds.length !== 1) {
      continue
    }
    const targetId = row.targetIds[0]
    const keys = byTarget.get(targetId) ?? new Set<string>()
    for (const key of row.categoryApplicability) {
      keys.add(key)
    }
    byTarget.set(targetId, keys)
  }
  const result = new Map<string, readonly string[]>()
  for (const [targetId, keys] of byTarget) {
    result.set(targetId, normalizedSortedKeySet([...keys]))
  }
  return result
}

export function validateMigrationCategoryApplicabilityBinding(
  migration: ServiceVocabularySourceMigrationCandidate,
  structureCandidate: ServiceTaxonomyData
): void {
  const context = migration.release.id
  if (migration.structureCandidateId !== structureCandidate.release.id) {
    reject(`${context}: structureCandidateId mismatch`)
  }

  const skillById = new Map(
    structureCandidate.skills.map((skill) => [skill.id, skill])
  )

  for (const [index, row] of migration.mappings.entries()) {
    const rowContext = `${context}.mappings[${index}]`
    const structureSkill = skillById.get(row.sourceSkillId)
    if (!structureSkill) {
      reject(`${rowContext}: sourceSkillId ${row.sourceSkillId} missing from structure candidate`)
    }
    const structureKeys = structureSkill!.categoryKeys ?? []
    if (!categoryKeySetsEqual(row.categoryApplicability, structureKeys)) {
      reject(
        `${rowContext}: categoryApplicability must equal structure skill.categoryKeys for ${row.sourceSkillId}`
      )
    }
  }
}

export function validateServiceVocabularyCurationEnvelope(
  candidate: ServiceVocabularyCurationCandidate
): void {
  const context = isPlainObject(candidate) && typeof candidate.release?.id === "string"
    ? candidate.release.id
    : "vocabulary-candidate"
  const candidateRecord = assertPlainObject(candidate, context)
  assertExactKeys(
    candidateRecord,
    VOCABULARY_TOP_LEVEL_REQUIRED,
    [],
    context
  )
  parseCurationRelease(candidate.release, `${context}.release`)

  readStrictStringArray(candidateRecord.identityRules, `${context}.identityRules`, {
    nonblank: true,
    unique: true,
  })

  const summaryRecord = assertPlainObject(candidate.summary, `${context}.summary`)
  assertExactKeys(
    summaryRecord,
    VOCABULARY_SUMMARY_REQUIRED,
    [],
    `${context}.summary`
  )
  assertNonNegativeInteger(candidate.summary.registryLayerCount, `${context}.summary.registryLayerCount`)
  assertNonNegativeInteger(candidate.summary.targetIdCount, `${context}.summary.targetIdCount`)
  assertNonNegativeInteger(
    candidate.summary.crossRegistryRelationshipCount,
    `${context}.summary.crossRegistryRelationshipCount`
  )

  const registryCountsRecord = assertPlainObject(
    candidate.summary.registryCounts,
    `${context}.summary.registryCounts`
  )
  assertExactCountObjectKeys(
    registryCountsRecord,
    SERVICE_VOCABULARY_REGISTRY_LAYERS as unknown as readonly string[],
    `${context}.summary.registryCounts`
  )
  for (const layer of SERVICE_VOCABULARY_REGISTRY_LAYERS) {
    const count = candidate.summary.registryCounts[layer]
    assertNonNegativeInteger(count, `${context}.summary.registryCounts.${layer}`)
  }

  const relationships = readStrictArray(
    candidateRecord.crossRegistryRelationships,
    `${context}.crossRegistryRelationships`
  )
  for (const [index, relationship] of relationships.entries()) {
    parseRelationship(relationship, `${context}.crossRegistryRelationships[${index}]`)
  }

  for (const record of collectRegistryRecords(candidate)) {
    const recordObject = record as unknown as Record<string, unknown>
    const recordContext = `${context}.record.${record.id}`
    assertExactKeys(
      recordObject,
      VOCABULARY_RECORD_REQUIRED,
      [],
      recordContext
    )
    readNonBlankString(recordObject, "id", recordContext)
    const registry = readNonBlankString(recordObject, "registry", recordContext)
    if (!isRegistryLayer(registry)) {
      reject(`${recordContext}: unknown registry ${registry}`)
    }
    parseLabels(record.labels, `${recordContext}.labels`)
    parseAliases(record.aliases, `${recordContext}.aliases`)
    if (record.status !== "candidate") {
      reject(`${recordContext}: status must be candidate`)
    }
    readBoolean(recordObject, "nativeReviewRequired", recordContext)
    parseProvenance(record.provenance, `${recordContext}.provenance`)
    readStrictStringArray(recordObject.applicableCategoryKeys, `${recordContext}.applicableCategoryKeys`, {
      nonblank: true,
      unique: true,
    })
    parseReplacementMetadata(record.replacementMetadata, `${recordContext}.replacementMetadata`)
    const embeddedRelationships = readStrictArray(
      recordObject.crossRegistryRelationships,
      `${recordContext}.crossRegistryRelationships`
    )
    for (const [index, relationship] of embeddedRelationships.entries()) {
      parseRelationship(
        relationship,
        `${recordContext}.crossRegistryRelationships[${index}]`
      )
    }
  }
}

export function validateApplicableCategoryKeysFromMigration(
  vocabulary: ServiceVocabularyCurationCandidate,
  migration: ServiceVocabularySourceMigrationCandidate
): void {
  const context = vocabulary.release.id
  const expected = deriveApplicableCategoryKeysFromMigration(migration)
  for (const record of collectRegistryRecords(vocabulary)) {
    const derived = expected.get(record.id) ?? []
    const actual = normalizedSortedKeySet(record.applicableCategoryKeys)
    if (JSON.stringify(actual) !== JSON.stringify(derived)) {
      reject(
        `${context}: applicableCategoryKeys mismatch for ${record.id} (expected bridged migration union)`
      )
    }
  }
}

export function validateAliasMultiTargetAliases(
  records: readonly ServiceVocabularyCurationRecord[],
  context: string
): void {
  const aliasToCanonical = new Map<string, string>()
  for (const record of records) {
    for (const locale of ["en", "ar"] as const) {
      const aliases = locale === "en" ? record.aliases.en : record.aliases.ar
      for (const alias of aliases) {
        const normalized = normalizeLabel(alias)
        if (!normalized) {
          continue
        }
        const key = `${record.registry}:${locale}:${normalized}`
        const existing = aliasToCanonical.get(key)
        if (existing && existing !== record.id) {
          reject(
            `${context}: ${locale.toUpperCase()} alias ${alias} points to multiple canonical IDs in ${record.registry} (${existing}, ${record.id})`
          )
        }
        aliasToCanonical.set(key, record.id)
      }
    }
  }
}

function relationshipCoversMembers(
  globalRelationships: readonly ServiceVocabularyCrossRegistryRelationship[],
  memberIds: readonly string[]
): boolean {
  const targetKey = JSON.stringify(normalizedSortedKeySet(memberIds))
  return globalRelationships.some(
    (relationship) =>
      JSON.stringify(normalizedSortedKeySet(relationship.memberIds)) === targetKey
  )
}

export function validateCrossRegistryAliasPolicy(
  records: readonly ServiceVocabularyCurationRecord[],
  globalRelationships: readonly ServiceVocabularyCrossRegistryRelationship[],
  context: string
): void {
  const recordById = new Map(records.map((record) => [record.id, record]))
  const enPrimaries = buildPrimaryLabelMaps(records, "en")
  const arPrimaries = buildPrimaryLabelMaps(records, "ar")

  const aliasOwnersByLocale = new Map<string, Set<string>>()
  for (const record of records) {
    for (const locale of ["en", "ar"] as const) {
      const aliases = locale === "en" ? record.aliases.en : record.aliases.ar
      for (const alias of aliases) {
        const key = `${locale}:${normalizeLabel(alias)}`
        const owners = aliasOwnersByLocale.get(key) ?? new Set<string>()
        owners.add(record.id)
        aliasOwnersByLocale.set(key, owners)
      }
    }
  }

  for (const [localeKey, owners] of aliasOwnersByLocale) {
    if (owners.size < 2) {
      continue
    }
    const ownerIds = [...owners]
    const registries = new Set(
      ownerIds.map((ownerId) => recordById.get(ownerId)?.registry).filter(Boolean)
    )
    if (registries.size < 2) {
      continue
    }
    if (!relationshipCoversMembers(globalRelationships, ownerIds)) {
      const locale = localeKey.split(":")[0]?.toUpperCase() ?? "EN"
      reject(
        `${context}: ${locale} cross-registry shared alias requires global relationship covering ${ownerIds.join(", ")}`
      )
    }
  }

  for (const record of records) {
    for (const locale of ["en", "ar"] as const) {
      const primariesByRegistry = locale === "en" ? enPrimaries : arPrimaries
      const aliases = locale === "en" ? record.aliases.en : record.aliases.ar
      for (const alias of aliases) {
        const normalized = normalizeLabel(alias)
        const relatedIds = new Set<string>([record.id])
        for (const [registry, primaries] of primariesByRegistry) {
          if (registry === record.registry) {
            continue
          }
          const owner = primaries.get(normalized)
          if (owner) {
            relatedIds.add(owner)
          }
        }
        if (relatedIds.size < 2) {
          continue
        }
        const memberIds = [...relatedIds]
        if (!relationshipCoversMembers(globalRelationships, memberIds)) {
          reject(
            `${context}: ${locale.toUpperCase()} cross-registry alias ${alias} requires global relationship covering ${memberIds.join(", ")}`
          )
        }
      }
    }
  }
}

export function validateAliasPrimaryCollisions(
  records: readonly ServiceVocabularyCurationRecord[],
  context: string
): void {
  const enPrimaryByRegistry = buildPrimaryLabelMaps(records, "en")
  const arPrimaryByRegistry = buildPrimaryLabelMaps(records, "ar")
  assertLocaleAliasPrimaryCollisions(records, "en", enPrimaryByRegistry, context)
  assertLocaleAliasPrimaryCollisions(records, "ar", arPrimaryByRegistry, context)
}

export function validateReciprocalAliasCycles(
  records: readonly ServiceVocabularyCurationRecord[],
  context: string
): void {
  const enPrimaryByRegistry = buildPrimaryLabelMaps(records, "en")
  const arPrimaryByRegistry = buildPrimaryLabelMaps(records, "ar")
  assertLocaleReciprocalAliasCycles(records, "en", enPrimaryByRegistry, context)
  assertLocaleReciprocalAliasCycles(records, "ar", arPrimaryByRegistry, context)
}

export function validateReplacementGraph(
  records: readonly ServiceVocabularyCurationRecord[],
  context: string
): void {
  const globalIds = new Set(records.map((record) => record.id))
  const retiredOwners = new Map<string, string>()
  const adjacency = new Map<string, Set<string>>()

  const addEdge = (from: string, to: string): void => {
    const edges = adjacency.get(from) ?? new Set<string>()
    edges.add(to)
    adjacency.set(from, edges)
  }

  for (const record of records) {
    if (!record.replacementMetadata) {
      continue
    }
    const metadata = record.replacementMetadata
    if (metadata.canonicalId) {
      if (!globalIds.has(metadata.canonicalId)) {
        reject(`${context}: replacement canonical ID ${metadata.canonicalId} missing`)
      }
      if (metadata.canonicalId === record.id) {
        reject(`${context}: replacementMetadata canonicalId self-reference in ${record.id}`)
      }
      addEdge(record.id, metadata.canonicalId)
    }
    if (metadata.retiredProposalId) {
      if (metadata.retiredProposalId === record.id) {
        reject(`${context}: retiredProposalId self-reference in ${record.id}`)
      }
      if (globalIds.has(metadata.retiredProposalId)) {
        reject(
          `${context}: retired proposal ${metadata.retiredProposalId} must not exist as registry record`
        )
      }
      const existingCanonical = retiredOwners.get(metadata.retiredProposalId)
      if (existingCanonical && existingCanonical !== record.id) {
        reject(
          `${context}: retired ID ${metadata.retiredProposalId} resolves to multiple canonical targets`
        )
      }
      retiredOwners.set(metadata.retiredProposalId, record.id)
      addEdge(metadata.retiredProposalId, record.id)
    }
  }

  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (node: string): void => {
    if (visiting.has(node)) {
      reject(`${context}: replacement graph cycle involving ${node}`)
    }
    if (visited.has(node)) {
      return
    }
    visiting.add(node)
    for (const next of adjacency.get(node) ?? []) {
      visit(next)
    }
    visiting.delete(node)
    visited.add(node)
  }

  for (const node of adjacency.keys()) {
    visit(node)
  }
}

function buildPrimaryLabelMaps(
  records: readonly ServiceVocabularyCurationRecord[],
  locale: "en" | "ar"
): Map<ServiceVocabularyRegistryLayer, Map<string, string>> {
  const byRegistry = new Map<ServiceVocabularyRegistryLayer, Map<string, string>>()
  for (const record of records) {
    const primaries = byRegistry.get(record.registry) ?? new Map<string, string>()
    const normalized = normalizeLabel(locale === "en" ? record.labels.en : record.labels.ar)
    if (primaries.has(normalized)) {
      reject(`duplicate normalized ${locale.toUpperCase()} primary in ${record.registry}: ${record.id}`)
    }
    primaries.set(normalized, record.id)
    byRegistry.set(record.registry, primaries)
  }
  return byRegistry
}

function assertLocaleAliasPrimaryCollisions(
  records: readonly ServiceVocabularyCurationRecord[],
  locale: "en" | "ar",
  primariesByRegistry: Map<ServiceVocabularyRegistryLayer, Map<string, string>>,
  context: string
): void {
  const reciprocalPairs = new Set<string>()
  const primaryEdges: Array<{ fromId: string; toId: string; alias: string }> = []

  for (const record of records) {
    const primaries = primariesByRegistry.get(record.registry) ?? new Map()
    const normalizedPrimary = normalizeLabel(
      locale === "en" ? record.labels.en : record.labels.ar
    )
    const seen = new Set([normalizedPrimary])
    const aliases = locale === "en" ? record.aliases.en : record.aliases.ar
    for (const alias of aliases) {
      const normalized = normalizeLabel(alias)
      if (!normalized) {
        reject(`${context}: blank ${locale.toUpperCase()} alias in ${record.id}`)
      }
      if (seen.has(normalized)) {
        reject(`${context}: duplicate ${locale.toUpperCase()} alias in ${record.id}`)
      }
      if (normalized === normalizedPrimary) {
        reject(`${context}: ${locale.toUpperCase()} alias collides with primary label in ${record.id}`)
      }
      seen.add(normalized)
      const primaryOwner = primaries.get(normalized)
      if (primaryOwner && primaryOwner !== record.id) {
        primaryEdges.push({ fromId: record.id, toId: primaryOwner, alias })
      }
    }
  }

  for (const edge of primaryEdges) {
    if (
      primaryEdges.some(
        (other) => other.fromId === edge.toId && other.toId === edge.fromId
      )
    ) {
      reciprocalPairs.add([edge.fromId, edge.toId].sort().join("::"))
    }
  }

  for (const edge of primaryEdges) {
    const pairKey = [edge.fromId, edge.toId].sort().join("::")
    if (reciprocalPairs.has(pairKey)) {
      continue
    }
    reject(
      `${context}: ${locale.toUpperCase()} alias ${edge.alias} collides with canonical primary ${edge.toId}`
    )
  }
}

function assertLocaleReciprocalAliasCycles(
  records: readonly ServiceVocabularyCurationRecord[],
  locale: "en" | "ar",
  primariesByRegistry: Map<ServiceVocabularyRegistryLayer, Map<string, string>>,
  context: string
): void {
  const aliasEdges = new Map<string, Set<string>>()
  for (const record of records) {
    const primaries = primariesByRegistry.get(record.registry) ?? new Map()
    const aliases = locale === "en" ? record.aliases.en : record.aliases.ar
    for (const alias of aliases) {
      const normalized = normalizeLabel(alias)
      const targetId = primaries.get(normalized)
      if (targetId && targetId !== record.id) {
        const edges = aliasEdges.get(record.id) ?? new Set<string>()
        edges.add(targetId)
        aliasEdges.set(record.id, edges)
      }
    }
  }
  for (const [fromId, targets] of aliasEdges) {
    for (const targetId of targets) {
      const reverse = aliasEdges.get(targetId)
      if (reverse?.has(fromId)) {
        reject(
          `${context}: ${locale.toUpperCase()} reciprocal alias cycle between ${fromId} and ${targetId}`
        )
      }
    }
  }
}

function assertAliasGraphInvariants(
  records: readonly ServiceVocabularyCurationRecord[],
  context: string,
  globalRelationships: readonly ServiceVocabularyCrossRegistryRelationship[] = []
): void {
  const enPrimaryByRegistry = buildPrimaryLabelMaps(records, "en")
  const arPrimaryByRegistry = buildPrimaryLabelMaps(records, "ar")
  validateAliasMultiTargetAliases(records, context)
  validateCrossRegistryAliasPolicy(records, globalRelationships, context)
  assertLocaleReciprocalAliasCycles(records, "en", enPrimaryByRegistry, context)
  assertLocaleReciprocalAliasCycles(records, "ar", arPrimaryByRegistry, context)
  assertLocaleAliasPrimaryCollisions(records, "en", enPrimaryByRegistry, context)
  assertLocaleAliasPrimaryCollisions(records, "ar", arPrimaryByRegistry, context)
  validateReplacementGraph(records, context)
}

export function validateCrossRegistryHomonymCompleteness(
  vocabulary: ServiceVocabularyCurationCandidate
): void {
  const context = vocabulary.release.id
  const records = collectRegistryRecords(vocabulary)
  assertAliasGraphInvariants(records, context, vocabulary.crossRegistryRelationships)

  const globalRelationships = new Map<string, ServiceVocabularyCrossRegistryRelationship>()
  const relationshipMemberSets = new Map<string, string>()
  for (const relationship of vocabulary.crossRegistryRelationships) {
    if (globalRelationships.has(relationship.conceptKey)) {
      reject(`${context}: duplicate cross-registry relationship ${relationship.conceptKey}`)
    }
    globalRelationships.set(relationship.conceptKey, relationship)
    const memberSetKey = JSON.stringify(
      normalizedSortedKeySet(relationship.memberIds)
    )
    if (relationshipMemberSets.has(memberSetKey)) {
      reject(`${context}: duplicate cross-registry member set for ${relationship.conceptKey}`)
    }
    relationshipMemberSets.set(memberSetKey, relationship.conceptKey)
    if (relationship.memberIds.length < 2) {
      reject(`${context}: cross-registry relationship ${relationship.conceptKey} needs 2+ members`)
    }
    const layers = new Set(
      relationship.memberIds.map((memberId) => layerFromTargetId(memberId))
    )
    if (layers.size < 2) {
      reject(
        `${context}: cross-registry relationship ${relationship.conceptKey} spans fewer than two layers`
      )
    }
  }

  const globalIds = new Set(records.map((record) => record.id))
  for (const relationship of vocabulary.crossRegistryRelationships) {
    for (const memberId of relationship.memberIds) {
      if (!globalIds.has(memberId)) {
        reject(`${context}: cross-registry member ${memberId} missing from registries`)
      }
    }
  }

  assertLocaleHomonymCompleteness(
    records,
    globalRelationships,
    "en",
    (record) => record.labels.en,
    context
  )
  assertLocaleHomonymCompleteness(
    records,
    globalRelationships,
    "ar",
    (record) => record.labels.ar,
    context
  )

  for (const record of records) {
    for (const relationship of record.crossRegistryRelationships) {
      const global = globalRelationships.get(relationship.conceptKey)
      if (!global) {
        reject(`${context}: record ${record.id} references unknown relationship ${relationship.conceptKey}`)
      } else if (!categoryKeySetsEqual(relationship.memberIds, global.memberIds)) {
        reject(`${context}: embedded/global relationship mismatch for ${record.id}`)
      } else if (relationship.relationshipType !== global.relationshipType) {
        reject(`${context}: embedded/global relationshipType mismatch for ${record.id}`)
      }
    }
  }
}

function assertLocaleHomonymCompleteness(
  records: readonly ServiceVocabularyCurationRecord[],
  globalRelationships: ReadonlyMap<string, ServiceVocabularyCrossRegistryRelationship>,
  locale: "en" | "ar",
  labelFor: (record: ServiceVocabularyCurationRecord) => string,
  context: string
): void {
  const labelMembers = new Map<string, { registry: ServiceVocabularyRegistryLayer; id: string }[]>()
  for (const record of records) {
    const normalized = normalizeLabel(labelFor(record))
    const members = labelMembers.get(normalized) ?? []
    members.push({ registry: record.registry, id: record.id })
    labelMembers.set(normalized, members)
  }

  for (const [normalizedLabel, members] of labelMembers) {
    const registries = new Set(members.map((member) => member.registry))
    if (registries.size < 2) {
      continue
    }
    const memberIds = normalizedSortedKeySet(members.map((member) => member.id))
    const matchingRelationship = [...globalRelationships.values()].find((relationship) =>
      categoryKeySetsEqual(relationship.memberIds, memberIds)
    )
    if (!matchingRelationship) {
      reject(
        `${context}: missing cross-registry homonym relationship for ${locale.toUpperCase()} label ${normalizedLabel}`
      )
    }
    for (const member of members) {
      const record = records.find((entry) => entry.id === member.id)
      const embedded = record?.crossRegistryRelationships.find(
        (relationship) => relationship.conceptKey === matchingRelationship!.conceptKey
      )
      if (!embedded) {
        reject(
          `${context}: record ${member.id} missing embedded homonym relationship ${matchingRelationship!.conceptKey}`
        )
      } else if (
        !categoryKeySetsEqual(embedded.memberIds, matchingRelationship!.memberIds)
      ) {
        reject(
          `${context}: embedded/global homonym membership mismatch for ${member.id}`
        )
      } else if (embedded.relationshipType !== matchingRelationship!.relationshipType) {
        reject(
          `${context}: embedded/global homonym relationshipType mismatch for ${member.id}`
        )
      }
    }
  }
}

export function validateCrossRegistryIdentityRules(
  vocabulary: ServiceVocabularyCurationCandidate
): void {
  validateCrossRegistryHomonymCompleteness(vocabulary)
}

export function validateServiceVocabularyCurationCandidate(
  candidate: ServiceVocabularyCurationCandidate
): void {
  const context = candidate.release.id
  validateServiceVocabularyCurationEnvelope(candidate)

  if (candidate.schema !== "service-vocabularies-vnext-curation-candidate/v1") {
    reject(`${context}: unexpected schema ${candidate.schema}`)
  }
  if (candidate.summary.registryLayerCount !== SERVICE_VOCABULARY_REGISTRY_LAYERS.length) {
    reject(`${context}: registry layer count mismatch`)
  }

  const records = collectRegistryRecords(candidate)
  if (records.length !== candidate.summary.targetIdCount) {
    reject(`${context}: targetIdCount mismatch`)
  }

  for (const layer of SERVICE_VOCABULARY_REGISTRY_LAYERS) {
    const expected = candidate.summary.registryCounts[layer]
    const actual = candidate.registries[layer]?.length ?? 0
    if (expected !== actual) {
      reject(`${context}: registry count mismatch for ${layer}`)
    }
  }

  if (
    candidate.summary.crossRegistryRelationshipCount !==
    candidate.crossRegistryRelationships.length
  ) {
    reject(`${context}: crossRegistryRelationshipCount mismatch`)
  }

  validateCrossRegistryHomonymCompleteness(candidate)
}

function parseSourceArtifact(value: unknown, context: string): void {
  const record = assertPlainObject(value, context)
  assertExactKeys(record, SOURCE_ARTIFACT_REQUIRED, [], context)
  readNonBlankString(record, "releaseId", context)
  const sha256 = readNonBlankString(record, "sha256", context)
  assertSha256(sha256, `${context}.sha256`)
  readNonNegativeIntegerField(record, "sourceRecordCount", context)
  const digest = readNonBlankString(record, "sourceRecordIdDigestSha256", context)
  assertSha256(digest, `${context}.sourceRecordIdDigestSha256`)
  readNonBlankString(record, "sourceRecordIdDigestCanonicalization", context)
}

function parseMigrationSummary(value: unknown, context: string): void {
  const record = assertPlainObject(value, context)
  assertExactKeys(record, MIGRATION_SUMMARY_REQUIRED, [], context)
  readNonNegativeIntegerField(record, "sourceSkillCount", context)
  readNonNegativeIntegerField(record, "sourceMappingCount", context)
  readNonNegativeIntegerField(record, "unclassifiedCount", context)
  readNonNegativeIntegerField(record, "reviewRequiredCount", context)
  readNonNegativeIntegerField(record, "deterministicCount", context)
  readNonNegativeIntegerField(record, "arabicCollisionCount", context)
  readNonNegativeIntegerField(record, "publishReadyCount", context)

  const actionCountsRecord = assertPlainObject(record.actionCounts, `${context}.actionCounts`)
  assertExactCountObjectKeys(
    actionCountsRecord,
    [...MIGRATION_ACTIONS] as readonly string[],
    `${context}.actionCounts`
  )
  for (const action of MIGRATION_ACTIONS) {
    readNonNegativeIntegerField(actionCountsRecord, action, `${context}.actionCounts.${action}`)
  }

  const confidenceCountsRecord = assertPlainObject(
    record.confidenceCounts,
    `${context}.confidenceCounts`
  )
  assertExactCountObjectKeys(
    confidenceCountsRecord,
    [...CONFIDENCE_LEVELS] as readonly string[],
    `${context}.confidenceCounts`
  )
  for (const confidence of CONFIDENCE_LEVELS) {
    readNonNegativeIntegerField(
      confidenceCountsRecord,
      confidence,
      `${context}.confidenceCounts.${confidence}`
    )
  }
}

export function validateServiceVocabularyMigrationEnvelope(
  migration: ServiceVocabularySourceMigrationCandidate
): void {
  const context = isPlainObject(migration) && typeof migration.release?.id === "string"
    ? migration.release.id
    : "migration-candidate"
  const migrationRecord = assertPlainObject(migration, context)
  assertExactKeys(
    migrationRecord,
    MIGRATION_TOP_LEVEL_REQUIRED,
    [],
    context
  )
  parseCurationRelease(migration.release, `${context}.release`)
  parseSourceArtifact(migration.sourceArtifact, `${context}.sourceArtifact`)
  readNonBlankString(migrationRecord, "structureCandidateId", context)
  readNonBlankString(migrationRecord, "vocabularyCandidateId", context)
  parseMigrationSummary(migration.summary, `${context}.summary`)

  const collisions = readStrictArray(
    migrationRecord.arabicLabelCollisions,
    `${context}.arabicLabelCollisions`
  )
  for (const [index, collision] of collisions.entries()) {
    const collisionContext = `${context}.arabicLabelCollisions[${index}]`
    const collisionRecord = assertPlainObject(collision, collisionContext)
    assertExactKeys(
      collisionRecord,
      ARABIC_COLLISION_REQUIRED,
      [],
      collisionContext
    )
    readNonBlankString(collisionRecord, "arLabel", collisionContext)
    readStringArray(collisionRecord, "skillIds", collisionContext, {
      nonblank: true,
      unique: true,
    })
    readBoolean(collisionRecord, "nativeReviewRequired", collisionContext)
    const disposition = readNonBlankString(collisionRecord, "disposition", collisionContext)
    if (!COLLISION_DISPOSITIONS.has(disposition)) {
      reject(`${collisionContext}: unknown disposition ${disposition}`)
    }
  }

  const collisionGroups = new Set<string>()
  for (const collision of migration.arabicLabelCollisions) {
    const groupKey = JSON.stringify(normalizedSortedKeySet(collision.skillIds))
    if (collisionGroups.has(groupKey)) {
      reject(`${context}: duplicate Arabic collision group`)
    }
    collisionGroups.add(groupKey)
  }

  const mappings = readStrictArray(migrationRecord.mappings, `${context}.mappings`)
  for (const [index, row] of mappings.entries()) {
    const rowContext = `${context}.mappings[${index}]`
    const rowRecord = assertPlainObject(row, rowContext)
    const typedRow = migration.mappings[index]
    assertExactKeys(rowRecord, MIGRATION_ROW_REQUIRED, MIGRATION_ROW_OPTIONAL, rowContext)
    readNonBlankString(rowRecord, "sourceSkillId", rowContext)
    readNonBlankString(rowRecord, "sourceSlug", rowContext)
    const sourceType = readNonBlankString(rowRecord, "sourceType", rowContext)
    if (!SOURCE_TYPES.has(sourceType as ServiceVocabularySourceType)) {
      reject(`${rowContext}: unknown sourceType ${sourceType}`)
    }
    const proposedAction = readNonBlankString(rowRecord, "proposedAction", rowContext)
    if (!MIGRATION_ACTIONS.has(proposedAction as ServiceVocabularyMigrationAction)) {
      reject(`${rowContext}: unknown proposedAction ${proposedAction}`)
    }
    const confidence = readNonBlankString(rowRecord, "confidence", rowContext)
    if (!CONFIDENCE_LEVELS.has(confidence as ServiceVocabularyMigrationConfidence)) {
      reject(`${rowContext}: unknown confidence ${confidence}`)
    }
    readNonBlankString(rowRecord, "rationale", rowContext)
    parseLabels(typedRow.sourceLabels, `${rowContext}.sourceLabels`)
    parseAliases(typedRow.sourceAliases, `${rowContext}.sourceAliases`)
    readStrictStringArray(rowRecord.sourceCategoryKeys, `${rowContext}.sourceCategoryKeys`, {
      nonblank: true,
      unique: true,
    })
    readStrictStringArray(rowRecord.targetIds, `${rowContext}.targetIds`, {
      nonblank: true,
      unique: true,
    })
    readStrictStringArray(rowRecord.categoryApplicability, `${rowContext}.categoryApplicability`, {
      nonblank: true,
      unique: true,
    })
    parseProvenance(typedRow.provenance, `${rowContext}.provenance`)
    const aliasDispositionRecord = assertPlainObject(
      typedRow.aliasDisposition,
      `${rowContext}.aliasDisposition`
    )
    assertExactKeys(
      aliasDispositionRecord,
      ALIAS_DISPOSITION_REQUIRED,
      [],
      `${rowContext}.aliasDisposition`
    )
    readBoolean(aliasDispositionRecord, "preserveSourceAliases", `${rowContext}.aliasDisposition`)
    readBoolean(aliasDispositionRecord, "reviewRequired", `${rowContext}.aliasDisposition`)
    readBoolean(rowRecord, "nativeReviewRequired", rowContext)
    readBoolean(rowRecord, "editorialReviewRequired", rowContext)
    readBoolean(rowRecord, "publishReady", rowContext)
    const arabicReviewStatus = readNonBlankString(rowRecord, "arabicReviewStatus", rowContext)
    if (!ARABIC_REVIEW_STATUSES.has(arabicReviewStatus as ServiceVocabularyArabicReviewStatus)) {
      reject(`${rowContext}: unknown arabicReviewStatus ${arabicReviewStatus}`)
    }
    if (typeof rowRecord.reviewNotes !== "string") {
      reject(`${rowContext}: reviewNotes must be a string`)
    }
    readOptionalNonBlankString(rowRecord, "proposedArLabel", rowContext)
    const targetRegistry = rowRecord.targetRegistry
    if (targetRegistry !== null && !isRegistryLayer(targetRegistry)) {
      reject(`${rowContext}: targetRegistry must be ServiceVocabularyRegistryLayer or null`)
    }
  }
}

export function validateSourceBoundMigration(
  migration: ServiceVocabularySourceMigrationCandidate,
  legacy: Readonly<{ release: Readonly<{ id: string }>; skills: readonly LegacySkillSource[] }>,
  legacySha256: string
): void {
  const context = migration.release.id

  if (migration.sourceArtifact.releaseId !== legacy.release.id) {
    reject(`${context}: sourceArtifact.releaseId mismatch`)
  }
  if (migration.sourceArtifact.sha256 !== legacySha256) {
    reject(`${context}: sourceArtifact.sha256 mismatch`)
  }
  if (migration.sourceArtifact.sourceRecordCount !== legacy.skills.length) {
    reject(`${context}: sourceArtifact.sourceRecordCount mismatch`)
  }

  const computedDigest = computeSourceRecordIdDigest(legacy.skills)
  if (migration.sourceArtifact.sourceRecordIdDigestSha256 !== computedDigest) {
    reject(`${context}: sourceRecordIdDigestSha256 mismatch`)
  }

  if (legacy.skills.length !== 700) {
    reject(`${context}: legacy source inventory must contain exactly 700 skills`)
  }

  const legacyById = new Map(legacy.skills.map((skill) => [skill.id, skill]))
  const seenSourceIds = new Set<string>()

  for (const [index, row] of migration.mappings.entries()) {
    const rowContext = `${context}.mappings[${index}]`
    if (seenSourceIds.has(row.sourceSkillId)) {
      reject(`${rowContext}: duplicate source ID ${row.sourceSkillId}`)
    }
    seenSourceIds.add(row.sourceSkillId)

    const source = legacyById.get(row.sourceSkillId)
    if (!source) {
      reject(`${rowContext}: source ${row.sourceSkillId} missing from legacy inventory`)
    }
    if (row.sourceSlug !== source!.slug) {
      reject(`${rowContext}: sourceSlug mismatch for ${row.sourceSkillId}`)
    }
    if (row.sourceType !== source!.type) {
      reject(`${rowContext}: sourceType mismatch for ${row.sourceSkillId}`)
    }
    if (row.sourceLabels.en !== source!.labels.en || row.sourceLabels.ar !== source!.labels.ar) {
      reject(`${rowContext}: sourceLabels mismatch for ${row.sourceSkillId}`)
    }
    const rowEn = JSON.stringify(normalizedSortedKeySet(row.sourceAliases.en))
    const sourceEn = JSON.stringify(
      normalizedSortedKeySet(source!.aliases?.en ?? [])
    )
    if (rowEn !== sourceEn) {
      reject(`${rowContext}: sourceAliases.en mismatch for ${row.sourceSkillId}`)
    }
    const rowAr = JSON.stringify(normalizedSortedKeySet(row.sourceAliases.ar))
    const sourceAr = JSON.stringify(
      normalizedSortedKeySet(source!.aliases?.ar ?? [])
    )
    if (rowAr !== sourceAr) {
      reject(`${rowContext}: sourceAliases.ar mismatch for ${row.sourceSkillId}`)
    }
    const rowCat = JSON.stringify(normalizedSortedKeySet(row.sourceCategoryKeys))
    const sourceCat = JSON.stringify(
      normalizedSortedKeySet(source!.categoryKeys ?? [])
    )
    if (rowCat !== sourceCat) {
      reject(`${rowContext}: sourceCategoryKeys mismatch for ${row.sourceSkillId}`)
    }
  }

  for (const skill of legacy.skills) {
    if (!seenSourceIds.has(skill.id)) {
      reject(`${context}: legacy source ${skill.id} missing from migration mappings`)
    }
  }
}

function assertMigrationRowTargetRegistry(
  row: ServiceVocabularySourceMigrationRow,
  rowContext: string
): void {
  if (row.proposedAction === "MAP") {
    if (row.targetRegistry === null || !isRegistryLayer(row.targetRegistry)) {
      reject(`${rowContext}: MAP requires typed targetRegistry`)
    }
    if (row.targetIds.length === 1 && row.targetRegistry !== layerFromTargetId(row.targetIds[0])) {
      reject(`${rowContext}: targetRegistry mismatch for ${row.targetIds[0]}`)
    }
    return
  }

  if (row.proposedAction === "REVIEW_REQUIRED" && row.targetIds.length >= 2) {
    if (row.targetRegistry !== null) {
      reject(`${rowContext}: ambiguous REVIEW_REQUIRED must set targetRegistry=null`)
    }
    return
  }

  if (row.targetRegistry !== null && !isRegistryLayer(row.targetRegistry)) {
    reject(`${rowContext}: targetRegistry must be ServiceVocabularyRegistryLayer or null`)
  }
}

function assertMigrationConfidenceSemantics(
  row: ServiceVocabularySourceMigrationRow,
  rowContext: string,
  authorityLane = false
): void {
  if (row.proposedAction === "MAP" && row.confidence === "HIGH") {
    if (!row.editorialReviewRequired) {
      reject(`${rowContext}: HIGH-confidence MAP requires editorialReviewRequired=true`)
    }
    if (row.publishReady) {
      reject(`${rowContext}: HIGH-confidence MAP must remain publishReady=false`)
    }
  }

  if (
    authorityLane &&
    row.confidence === "DETERMINISTIC" &&
    row.proposedAction === "MAP"
  ) {
    reject(
      `${rowContext}: DETERMINISTIC confidence is not permitted for MAP rows in B2A authority lane`
    )
  }
}

export function validateServiceVocabularySourceMigrationCandidate(
  migration: ServiceVocabularySourceMigrationCandidate,
  vocabulary: ServiceVocabularyCurationCandidate,
  structureCandidate?: ServiceTaxonomyData
): void {
  const context = migration.release.id
  validateServiceVocabularyMigrationEnvelope(migration)

  if (migration.schema !== "service-vocabulary-source-migration-candidate/v1") {
    reject(`${context}: unexpected schema ${migration.schema}`)
  }
  if (migration.vocabularyCandidateId !== vocabulary.release.id) {
    reject(`${context}: vocabulary candidate ID mismatch`)
  }

  const registryIds = new Set(
    collectRegistryRecords(vocabulary).map((record) => record.id)
  )
  const structureCategoryKeys = structureCandidate
    ? new Set(structureCandidate.categories.map((category) => category.key))
    : null

  if (migration.mappings.length !== 700) {
    reject(`${context}: expected 700 migration rows`)
  }

  const seenSourceIds = new Set<string>()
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

  for (const [index, row] of migration.mappings.entries()) {
    const rowContext = `${context}.mappings[${index}]`
    if (!MIGRATION_ACTIONS.has(row.proposedAction)) {
      reject(`${rowContext}: unknown action ${row.proposedAction}`)
    }
    if (!CONFIDENCE_LEVELS.has(row.confidence)) {
      reject(`${rowContext}: unknown confidence ${row.confidence}`)
    }
    if (seenSourceIds.has(row.sourceSkillId)) {
      reject(`${rowContext}: duplicate source ID ${row.sourceSkillId}`)
    }
    seenSourceIds.add(row.sourceSkillId)

    actionCounts[row.proposedAction] += 1
    confidenceCounts[row.confidence] += 1

    assertUniqueStrings(row.sourceCategoryKeys, `${rowContext}.sourceCategoryKeys`)
    assertUniqueStrings(row.categoryApplicability, `${rowContext}.categoryApplicability`)
    assertMigrationRowTargetRegistry(row, rowContext)
    assertMigrationConfidenceSemantics(row, rowContext, false)

    if (structureCategoryKeys) {
      for (const key of row.categoryApplicability) {
        if (!structureCategoryKeys.has(key)) {
          reject(`${rowContext}: unknown category applicability key ${key}`)
        }
      }
    }

    if (row.publishReady) {
      reject(`${rowContext}: publishReady must remain false in B2A`)
    }

    if (row.proposedAction === "MAP") {
      if (row.targetIds.length !== 1) {
        reject(`${rowContext}: MAP requires exactly one target`)
      }
      const targetId = row.targetIds[0]
      if (!registryIds.has(targetId)) {
        reject(`${rowContext}: unknown target ID ${targetId}`)
      }
    }

    if (row.proposedAction === "MERGE") {
      if (row.targetIds.length !== 1) {
        reject(`${rowContext}: MERGE requires exactly one canonical target`)
      }
      if (!registryIds.has(row.targetIds[0])) {
        reject(`${rowContext}: unknown MERGE target ${row.targetIds[0]}`)
      }
    }

    if (row.proposedAction === "SPLIT") {
      if (row.targetIds.length < 2) {
        reject(`${rowContext}: SPLIT requires at least two targets`)
      }
      if (!row.editorialReviewRequired) {
        reject(`${rowContext}: SPLIT must remain editorial review required`)
      }
      for (const targetId of row.targetIds) {
        if (!registryIds.has(targetId)) {
          reject(`${rowContext}: unknown SPLIT target ${targetId}`)
        }
      }
    }

    if (row.proposedAction === "DEPRECATE") {
      if (!row.rationale.trim()) {
        reject(`${rowContext}: DEPRECATE requires rationale`)
      }
    }

    if (row.proposedAction === "REVIEW_REQUIRED") {
      if (!row.editorialReviewRequired) {
        reject(`${rowContext}: REVIEW_REQUIRED must set editorialReviewRequired=true`)
      }
      if (AMBIGUOUS_SOURCE_IDS.has(row.sourceSkillId) && row.targetIds.length < 2) {
        reject(`${rowContext}: ambiguous source must list multiple target candidates`)
      }
    }

    if (ARABIC_COLLISION_SKILL_IDS.has(row.sourceSkillId)) {
      if (row.arabicReviewStatus !== "collision-isolated") {
        reject(`${rowContext}: Arabic collision source must be collision-isolated`)
      }
      if (!row.proposedArLabel?.trim()) {
        reject(`${rowContext}: Arabic collision source requires proposedArLabel`)
      }
      if (!row.nativeReviewRequired) {
        reject(`${rowContext}: Arabic collision source requires nativeReviewRequired=true`)
      }
    }
  }

  for (const action of MIGRATION_ACTIONS) {
    if (migration.summary.actionCounts[action] !== actionCounts[action]) {
      reject(`${context}: actionCounts.${action} mismatch`)
    }
  }
  for (const confidence of CONFIDENCE_LEVELS) {
    if (migration.summary.confidenceCounts[confidence] !== confidenceCounts[confidence]) {
      reject(`${context}: confidenceCounts.${confidence} mismatch`)
    }
  }

  const reviewRequiredCount = migration.mappings.filter(
    (row) => row.proposedAction === "REVIEW_REQUIRED"
  ).length
  const deterministicCount = migration.mappings.filter(
    (row) => row.confidence === "DETERMINISTIC"
  ).length
  const publishReadyCount = migration.mappings.filter((row) => row.publishReady).length

  if (migration.summary.reviewRequiredCount !== reviewRequiredCount) {
    reject(`${context}: reviewRequiredCount mismatch`)
  }
  if (migration.summary.deterministicCount !== deterministicCount) {
    reject(`${context}: deterministicCount mismatch`)
  }
  if (migration.summary.publishReadyCount !== publishReadyCount) {
    reject(`${context}: publishReadyCount mismatch`)
  }
  if (migration.summary.sourceSkillCount !== migration.mappings.length) {
    reject(`${context}: sourceSkillCount mismatch`)
  }
  if (migration.summary.sourceMappingCount !== migration.mappings.length) {
    reject(`${context}: sourceMappingCount mismatch`)
  }

  if (migration.summary.unclassifiedCount !== 0) {
    reject(`${context}: unclassifiedCount must be 0`)
  }
  if (migration.summary.publishReadyCount !== 0) {
    reject(`${context}: publishReadyCount must be 0`)
  }
  if (migration.arabicLabelCollisions.length !== 2) {
    reject(`${context}: expected two Arabic collision records`)
  }
  if (migration.summary.arabicCollisionCount !== migration.arabicLabelCollisions.length) {
    reject(`${context}: arabicCollisionCount mismatch`)
  }

  const collisionGroups = new Set<string>()
  for (const collision of migration.arabicLabelCollisions) {
    if (collision.skillIds.length < 2) {
      reject(`${context}: Arabic collision must reference at least two skills`)
    }
    const uniqueSkillIds = new Set(collision.skillIds)
    if (uniqueSkillIds.size !== collision.skillIds.length) {
      reject(`${context}: Arabic collision skillIds must be distinct`)
    }
    const groupKey = JSON.stringify(normalizedSortedKeySet(collision.skillIds))
    if (collisionGroups.has(groupKey)) {
      reject(`${context}: duplicate Arabic collision group`)
    }
    collisionGroups.add(groupKey)
  }
}

export function validateVocabularyCurationAuthority(
  vocabulary: ServiceVocabularyCurationCandidate,
  migration: ServiceVocabularySourceMigrationCandidate,
  legacy: Readonly<{ release: Readonly<{ id: string }>; skills: readonly LegacySkillSource[] }>,
  legacySha256: string,
  structureCandidate: ServiceTaxonomyData
): void {
  validateVocabularyCurationAuthorityPinned(
    vocabulary,
    migration,
    legacy,
    legacySha256,
    structureCandidate,
    B2A_AUTHORITATIVE_CURATION_PAIR
  )
}

export function validateVocabularyCurationAuthorityPinned(
  vocabulary: ServiceVocabularyCurationCandidate,
  migration: ServiceVocabularySourceMigrationCandidate,
  legacy: Readonly<{ release: Readonly<{ id: string }>; skills: readonly LegacySkillSource[] }>,
  legacySha256: string,
  structureCandidate: ServiceTaxonomyData,
  authority: ServiceVocabularyCurationAuthorityPair = B2A_AUTHORITATIVE_CURATION_PAIR
): void {
  if (vocabulary.release.id !== authority.vocabularyCandidateId) {
    reject(
      `${vocabulary.release.id}: vocabulary candidate ID mismatch (expected ${authority.vocabularyCandidateId})`
    )
  }
  if (vocabulary.release.version !== authority.vocabularyCandidateVersion) {
    reject(
      `${vocabulary.release.id}: vocabulary candidate version mismatch (expected ${authority.vocabularyCandidateVersion})`
    )
  }
  if (migration.release.id !== authority.migrationCandidateId) {
    reject(
      `${migration.release.id}: migration candidate ID mismatch (expected ${authority.migrationCandidateId})`
    )
  }
  if (migration.release.version !== authority.migrationCandidateVersion) {
    reject(
      `${migration.release.id}: migration candidate version mismatch (expected ${authority.migrationCandidateVersion})`
    )
  }
  if (migration.structureCandidateId !== authority.structureCandidateId) {
    reject(`${migration.release.id}: structureCandidateId mismatch`)
  }
  if (migration.vocabularyCandidateId !== authority.vocabularyCandidateId) {
    reject(`${migration.release.id}: vocabularyCandidateId mismatch`)
  }
  if (legacy.release.id !== authority.legacyReleaseId) {
    reject(`${migration.release.id}: legacy release ID mismatch`)
  }
  if (legacySha256 !== authority.legacySha256) {
    reject(`${migration.release.id}: legacy SHA-256 mismatch`)
  }
  if (structureCandidate.release.id !== authority.structureCandidateId) {
    reject(`${migration.release.id}: structure candidate ID mismatch`)
  }

  validateServiceVocabularyCurationCandidate(vocabulary)
  validateServiceVocabularySourceMigrationCandidate(
    migration,
    vocabulary,
    structureCandidate
  )
  for (const [index, row] of migration.mappings.entries()) {
    assertMigrationConfidenceSemantics(
      row,
      `${migration.release.id}.mappings[${index}]`,
      true
    )
  }
  validateMigrationCategoryApplicabilityBinding(migration, structureCandidate)
  validateApplicableCategoryKeysFromMigration(vocabulary, migration)
  validateSourceBoundMigration(migration, legacy, legacySha256)
}
