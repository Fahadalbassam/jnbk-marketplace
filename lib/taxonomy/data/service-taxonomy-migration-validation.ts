import type {
  ServiceTaxonomyArabicLabelCollision,
  ServiceTaxonomyCategoryMigration,
  ServiceTaxonomyCategoryMigrationMapping,
  ServiceTaxonomyData,
  ServiceTaxonomyMigrationAction,
  ServiceTaxonomyMigrationSummary,
  ServiceTaxonomySemanticCurationStatus,
  ServiceTaxonomySkillBridgeReview,
  ServiceTaxonomySplitBridgeReview,
} from "@/lib/taxonomy/data/service-release-types"

const MIGRATION_ACTIONS = new Set<ServiceTaxonomyMigrationAction>([
  "KEEP",
  "MOVE",
  "RENAME",
  "MERGE",
  "SPLIT",
])

export class ServiceTaxonomyMigrationValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServiceTaxonomyMigrationValidationError"
  }
}

function reject(
  message: string
): never {
  throw new ServiceTaxonomyMigrationValidationError(message)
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

function readString(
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

function readStringArray(
  record: Record<string, unknown>,
  key: string,
  context: string
): readonly string[] {
  const value = record[key]
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    reject(`${context}: ${key} must be a string array`)
  }
  return Object.freeze([...value])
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

function readNonNegativeIntegerField(
  record: Record<string, unknown>,
  key: string,
  context: string
): number {
  const value = record[key]
  if (typeof value !== "number") {
    reject(`${context}: must be a number`)
  }
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    reject(`${context}: must be a non-negative integer`)
  }
  return value
}

function isKeyChangingRename(mapping: ServiceTaxonomyCategoryMigrationMapping): boolean {
  return (
    mapping.action === "RENAME" &&
    (mapping.toKeys.length !== 1 || mapping.toKeys[0] !== mapping.fromKey)
  )
}

function requiresLegacyAlias(mapping: ServiceTaxonomyCategoryMigrationMapping): boolean {
  if (mapping.action === "KEEP") {
    return false
  }
  if (mapping.action === "RENAME") {
    return isKeyChangingRename(mapping)
  }
  return mapping.action === "MOVE" || mapping.action === "MERGE" || mapping.action === "SPLIT"
}

function parseMigrationAction(
  value: unknown,
  context: string
): ServiceTaxonomyMigrationAction {
  if (typeof value !== "string" || !MIGRATION_ACTIONS.has(value as ServiceTaxonomyMigrationAction)) {
    reject(`${context}: unknown migration action ${String(value)}`)
  }
  return value as ServiceTaxonomyMigrationAction
}

function parseMigrationSummary(
  value: unknown,
  context: string
): ServiceTaxonomyMigrationSummary {
  if (!isPlainObject(value)) {
    reject(`${context}: summary must be an object`)
  }
  const actionCountsRecord = value.actionCounts
  if (!isPlainObject(actionCountsRecord)) {
    reject(`${context}: summary.actionCounts must be an object`)
  }
  const actionCounts = Object.freeze({
    KEEP: readNonNegativeIntegerField(actionCountsRecord, "KEEP", `${context}.actionCounts.KEEP`),
    MOVE: readNonNegativeIntegerField(actionCountsRecord, "MOVE", `${context}.actionCounts.MOVE`),
    RENAME: readNonNegativeIntegerField(actionCountsRecord, "RENAME", `${context}.actionCounts.RENAME`),
    MERGE: readNonNegativeIntegerField(actionCountsRecord, "MERGE", `${context}.actionCounts.MERGE`),
    SPLIT: readNonNegativeIntegerField(actionCountsRecord, "SPLIT", `${context}.actionCounts.SPLIT`),
  })
  for (const action of MIGRATION_ACTIONS) {
    void actionCounts[action]
  }
  return Object.freeze({
    sourceNodeCount: readNonNegativeIntegerField(value, "sourceNodeCount", `${context}.sourceNodeCount`),
    mappedNodeCount: readNonNegativeIntegerField(value, "mappedNodeCount", `${context}.mappedNodeCount`),
    leafSourceCount: readNonNegativeIntegerField(value, "leafSourceCount", `${context}.leafSourceCount`),
    leafMappedCount: readNonNegativeIntegerField(value, "leafMappedCount", `${context}.leafMappedCount`),
    unmappedCount: readNonNegativeIntegerField(value, "unmappedCount", `${context}.unmappedCount`),
    actionCounts,
  })
}

function assertNonNegativeInteger(value: number, context: string): void {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    reject(`${context}: must be a non-negative integer`)
  }
}

function assertUniqueNonBlankStrings(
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

function assertMappingCardinality(
  mapping: ServiceTaxonomyCategoryMigrationMapping,
  context: string
): void {
  assertUniqueNonBlankStrings(mapping.toKeys, `${context}.toKeys`)
  assertUniqueNonBlankStrings(mapping.legacyAliases, `${context}.legacyAliases`)

  if (mapping.action === "KEEP" || mapping.action === "MOVE" || mapping.action === "RENAME") {
    if (mapping.toKeys.length !== 1) {
      reject(`${context}: ${mapping.action} must have exactly one target`)
    }
  }
  if (mapping.action === "SPLIT") {
    if (mapping.toKeys.length < 2) {
      reject(`${context}: SPLIT must have at least two distinct targets`)
    }
  }
  if (mapping.action === "MERGE") {
    if (mapping.toKeys.length < 1) {
      reject(`${context}: MERGE must have at least one target`)
    }
  }
}

function normalizedSortedKeySet(keys: readonly string[]): readonly string[] {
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

function keySetsEqual(left: readonly string[], right: readonly string[]): boolean {
  return (
    JSON.stringify(normalizedSortedKeySet(left)) ===
    JSON.stringify(normalizedSortedKeySet(right))
  )
}

function countLeafCategories(
  categories: ReadonlyArray<Readonly<{ key: string; parentKey?: string | null }>>
): number {
  const parentKeys = new Set(
    categories
      .map((category) => category.parentKey)
      .filter((parentKey): parentKey is string => typeof parentKey === "string")
  )
  return categories.filter((category) => !parentKeys.has(category.key)).length
}

function assertMigrationSummaryConsistency(
  mappings: readonly ServiceTaxonomyCategoryMigrationMapping[],
  summary: ServiceTaxonomyMigrationSummary,
  context: string
): void {
  assertNonNegativeInteger(summary.sourceNodeCount, `${context}.sourceNodeCount`)
  assertNonNegativeInteger(summary.mappedNodeCount, `${context}.mappedNodeCount`)
  assertNonNegativeInteger(summary.leafSourceCount, `${context}.leafSourceCount`)
  assertNonNegativeInteger(summary.leafMappedCount, `${context}.leafMappedCount`)
  assertNonNegativeInteger(summary.unmappedCount, `${context}.unmappedCount`)

  if (summary.sourceNodeCount !== mappings.length) {
    reject(`${context}: sourceNodeCount must equal mapping count`)
  }
  if (summary.mappedNodeCount !== mappings.length) {
    reject(`${context}: mappedNodeCount must equal mapping count`)
  }
  if (summary.sourceNodeCount !== summary.mappedNodeCount + summary.unmappedCount) {
    reject(`${context}: sourceNodeCount must equal mappedNodeCount + unmappedCount`)
  }
  if (summary.leafMappedCount > summary.leafSourceCount) {
    reject(`${context}: leafMappedCount must be <= leafSourceCount`)
  }

  const actionCounts: Record<ServiceTaxonomyMigrationAction, number> = {
    KEEP: 0,
    MOVE: 0,
    RENAME: 0,
    MERGE: 0,
    SPLIT: 0,
  }
  for (const mapping of mappings) {
    actionCounts[mapping.action] += 1
  }
  for (const action of MIGRATION_ACTIONS) {
    if (summary.actionCounts[action] !== actionCounts[action]) {
      reject(`${context}: actionCounts.${action} mismatch`)
    }
  }
  const actionSum = [...MIGRATION_ACTIONS].reduce(
    (total, action) => total + actionCounts[action],
    0
  )
  if (actionSum !== mappings.length) {
    reject(`${context}: action count sum must equal mapping count`)
  }
}

function assertSplitBridgeConsistency(
  data: ServiceTaxonomyData,
  mappings: readonly ServiceTaxonomyCategoryMigrationMapping[],
  skillBridgeReview: ServiceTaxonomySkillBridgeReview,
  context: string
): void {
  const skillIds = new Set(data.skills.map((skill) => skill.id))
  const splitMappings = new Map(
    mappings
      .filter((mapping) => mapping.action === "SPLIT")
      .map((mapping) => [mapping.fromKey, mapping])
  )

  if (skillBridgeReview.bridgeCount !== data.skills.length) {
    reject(`${context}: bridgeCount must equal skills length`)
  }
  if (skillBridgeReview.sourceSkillCount !== data.skills.length) {
    reject(`${context}: sourceSkillCount must equal skills length`)
  }

  const splitReviewKeys = new Set<string>()
  for (const review of skillBridgeReview.splitBridgeReviews) {
    if (!skillIds.has(review.skillId)) {
      reject(`${context}: split bridge skillId ${review.skillId} missing from skills`)
    }
    for (const split of review.splitCategoryKeys) {
      const reviewKey = `${review.skillId}::${split.fromKey}`
      if (splitReviewKeys.has(reviewKey)) {
        reject(`${context}: duplicate split bridge review for ${reviewKey}`)
      }
      splitReviewKeys.add(reviewKey)

      const mapping = splitMappings.get(split.fromKey)
      if (!mapping) {
        reject(`${context}: split bridge fromKey ${split.fromKey} is not a SPLIT mapping`)
      }
      if (mapping && !keySetsEqual(mapping.toKeys, split.toKeys)) {
        reject(`${context}: split bridge toKeys mismatch for ${split.fromKey}`)
      }
    }
  }

  const collisionGroups = new Set<string>()
  for (const collision of skillBridgeReview.arabicLabelCollisions) {
    const groupKey = JSON.stringify(normalizedSortedKeySet(collision.skillIds))
    if (collisionGroups.has(groupKey)) {
      reject(`${context}: duplicate Arabic collision group`)
    }
    collisionGroups.add(groupKey)
    const uniqueSkillIds = new Set(collision.skillIds)
    if (uniqueSkillIds.size !== collision.skillIds.length) {
      reject(`${context}: Arabic collision skillIds must be distinct`)
    }
    for (const skillId of collision.skillIds) {
      if (!skillIds.has(skillId)) {
        reject(`${context}: Arabic collision skillId ${skillId} missing from skills`)
      }
    }
  }
}

function parseMigrationMapping(
  value: unknown,
  categoryKeys: ReadonlySet<string>,
  seenFromKeys: Set<string>,
  context: string
): ServiceTaxonomyCategoryMigrationMapping {
  if (!isPlainObject(value)) {
    reject(`${context}: mapping must be an object`)
  }
  const fromKey = readString(value, "fromKey", context)
  if (seenFromKeys.has(fromKey)) {
    reject(`${context}: duplicate fromKey ${fromKey}`)
  }
  seenFromKeys.add(fromKey)

  const action = parseMigrationAction(value.action, context)
  const toKeys = readStringArray(value, "toKeys", context)
  const legacyAliases = readStringArray(value, "legacyAliases", context)
  const reviewRequired = readBoolean(value, "reviewRequired", context)
  const sourceParentKey =
    value.sourceParentKey === null
      ? null
      : typeof value.sourceParentKey === "string"
        ? value.sourceParentKey
        : reject(`${context}: sourceParentKey must be string or null`)
  const rationale = readString(value, "rationale", context)
  const aliasPolicy = readString(value, "aliasPolicy", context)

  for (const targetKey of toKeys) {
    if (!categoryKeys.has(targetKey)) {
      reject(`${context}: unknown target key ${targetKey}`)
    }
  }

  const mapping = Object.freeze({
    fromKey,
    action,
    toKeys,
    legacyAliases,
    reviewRequired,
    sourceParentKey,
    rationale,
    aliasPolicy,
  })

  if (requiresLegacyAlias(mapping)) {
    if (!legacyAliases.includes(fromKey)) {
      reject(`${context}: key-changing ${action} must include source key in legacyAliases`)
    }
  } else if (legacyAliases.length > 0) {
    reject(`${context}: ${action} must not include redundant legacyAliases`)
  }

  if (action === "SPLIT") {
    if (!reviewRequired) {
      reject(`${context}: SPLIT mapping must set reviewRequired=true`)
    }
  } else if (reviewRequired) {
    reject(`${context}: only SPLIT mappings may set reviewRequired=true`)
  }

  if (sourceParentKey !== null && !sourceParentKey.trim()) {
    reject(`${context}: sourceParentKey must be null or non-blank`)
  }

  assertMappingCardinality(mapping, context)

  return mapping
}

function parseSplitBridgeReview(
  value: unknown,
  context: string
): ServiceTaxonomySplitBridgeReview {
  if (!isPlainObject(value)) {
    reject(`${context}: split bridge review must be an object`)
  }
  const skillId = readString(value, "skillId", context)
  const note = readString(value, "note", context)
  const reviewRequired = value.reviewRequired
  if (reviewRequired !== true) {
    reject(`${context}: split bridge review must set reviewRequired=true`)
  }
  const splitCategoryKeysRaw = value.splitCategoryKeys
  if (!Array.isArray(splitCategoryKeysRaw)) {
    reject(`${context}: splitCategoryKeys must be an array`)
  }
  const splitCategoryKeys = Object.freeze(
    splitCategoryKeysRaw.map((entry, index) => {
      if (!isPlainObject(entry)) {
        reject(`${context}.splitCategoryKeys[${index}]: must be an object`)
      }
      return Object.freeze({
        fromKey: readString(entry, "fromKey", `${context}.splitCategoryKeys[${index}]`),
        toKeys: readStringArray(
          entry,
          "toKeys",
          `${context}.splitCategoryKeys[${index}]`
        ),
      })
    })
  )
  return Object.freeze({
    skillId,
    splitCategoryKeys,
    reviewRequired: true,
    note,
  })
}

function parseArabicCollision(
  value: unknown,
  context: string
): ServiceTaxonomyArabicLabelCollision {
  if (!isPlainObject(value)) {
    reject(`${context}: arabic collision must be an object`)
  }
  const arLabel = readString(value, "arLabel", context)
  const skillIds = readStringArray(value, "skillIds", context)
  return Object.freeze({ arLabel, skillIds })
}

function parseSkillBridgeReview(
  value: unknown,
  context: string
): ServiceTaxonomySkillBridgeReview {
  if (!isPlainObject(value)) {
    reject(`${context}: skillBridgeReview must be an object`)
  }
  const semanticCurationStatus = value.semanticCurationStatus
  if (semanticCurationStatus !== "incomplete") {
    reject(`${context}: semanticCurationStatus must be incomplete for B1 candidates`)
  }
  const splitBridgeReviewsRaw = value.splitBridgeReviews
  if (!Array.isArray(splitBridgeReviewsRaw)) {
    reject(`${context}: splitBridgeReviews must be an array`)
  }
  const arabicLabelCollisionsRaw = value.arabicLabelCollisions
  if (!Array.isArray(arabicLabelCollisionsRaw)) {
    reject(`${context}: arabicLabelCollisions must be an array`)
  }
  return Object.freeze({
    bridgeCount: readNonNegativeIntegerField(value, "bridgeCount", `${context}.bridgeCount`),
    sourceSkillCount: readNonNegativeIntegerField(
      value,
      "sourceSkillCount",
      `${context}.sourceSkillCount`
    ),
    splitBridgeReviews: Object.freeze(
      splitBridgeReviewsRaw.map((entry, index) =>
        parseSplitBridgeReview(entry, `${context}.splitBridgeReviews[${index}]`)
      )
    ),
    arabicLabelCollisions: Object.freeze(
      arabicLabelCollisionsRaw.map((entry, index) =>
        parseArabicCollision(entry, `${context}.arabicLabelCollisions[${index}]`)
      )
    ),
    semanticCurationStatus: "incomplete" as ServiceTaxonomySemanticCurationStatus,
    note: readString(value, "note", context),
  })
}

export function validateServiceTaxonomyCandidateMigration(
  data: ServiceTaxonomyData
): void {
  const categoryKeys = new Set(data.categories.map((category) => category.key))
  const migration = data.categoryMigration
  if (!migration) {
    reject(`${data.release.id}: categoryMigration is required for vNext candidates`)
  }

  const migrationRecord = migration as unknown as Record<string, unknown>
  const context = `${data.release.id} migration`
  const sourceReleaseId = readString(migrationRecord, "sourceReleaseId", context)
  const targetReleaseId = readString(migrationRecord, "targetReleaseId", context)
  if (targetReleaseId !== data.release.id) {
    reject(`${context}: targetReleaseId must match release.id`)
  }
  if (!sourceReleaseId.trim()) {
    reject(`${context}: sourceReleaseId is blank`)
  }

  const mappingsRaw = migrationRecord.mappings
  if (!Array.isArray(mappingsRaw)) {
    reject(`${context}: mappings must be an array`)
  }
  const seenFromKeys = new Set<string>()
  const mappings = Object.freeze(
    mappingsRaw.map((entry, index) =>
      parseMigrationMapping(
        entry,
        categoryKeys,
        seenFromKeys,
        `${context}.mappings[${index}]`
      )
    )
  )
  const summary = parseMigrationSummary(migrationRecord.summary, context)

  const parsedMigration: ServiceTaxonomyCategoryMigration = Object.freeze({
    sourceReleaseId,
    targetReleaseId,
    mappings,
    summary,
  })

  if (data.semanticSkillCurationStatus !== "incomplete") {
    reject(`${data.release.id}: semanticSkillCurationStatus must be incomplete`)
  }
  if (data.release.semanticSkillCurationStatus !== "incomplete") {
    reject(`${data.release.id}: release.semanticSkillCurationStatus must be incomplete`)
  }
  if (!data.skillBridgeReview) {
    reject(`${data.release.id}: skillBridgeReview is required for vNext candidates`)
  }
  const skillBridgeReview = parseSkillBridgeReview(
    data.skillBridgeReview,
    `${data.release.id}.skillBridgeReview`
  )

  assertMigrationSummaryConsistency(mappings, summary, context)
  assertSplitBridgeConsistency(data, mappings, skillBridgeReview, context)
  assertArabicCollisionCardinality(skillBridgeReview, context)

  void parsedMigration
}

export function validateLegacyCategoryCoverage(
  mappings: readonly ServiceTaxonomyCategoryMigrationMapping[],
  legacyCategories: ReadonlyArray<Readonly<{ key: string; parentKey?: string | null }>>,
  context: string
): void {
  const legacyKeys = new Set(legacyCategories.map((category) => category.key))
  const mappingFromKeys = new Set(mappings.map((mapping) => mapping.fromKey))

  for (const key of legacyKeys) {
    if (!mappingFromKeys.has(key)) {
      reject(`${context}: legacy category ${key} missing from migration mappings`)
    }
  }
  for (const mapping of mappings) {
    if (!legacyKeys.has(mapping.fromKey)) {
      reject(`${context}: migration fromKey ${mapping.fromKey} missing from legacy categories`)
    }
  }
}

export function validateSourceParentKeysAgainstLegacyTaxonomy(
  mappings: readonly ServiceTaxonomyCategoryMigrationMapping[],
  legacyCategories: ReadonlyArray<Readonly<{ key: string; parentKey?: string | null }>>,
  context: string
): void {
  const legacyParentByKey = new Map<string, string | null>()
  for (const category of legacyCategories) {
    legacyParentByKey.set(category.key, category.parentKey ?? null)
  }

  for (const mapping of mappings) {
    const expectedParent = legacyParentByKey.get(mapping.fromKey)
    if (expectedParent === undefined) {
      reject(`${context}: fromKey ${mapping.fromKey} missing from legacy categories`)
    }
    if (mapping.sourceParentKey !== expectedParent) {
      reject(
        `${context}: sourceParentKey mismatch for ${mapping.fromKey} (expected ${String(expectedParent)})`
      )
    }
  }
}

function assertArabicCollisionCardinality(
  skillBridgeReview: ServiceTaxonomySkillBridgeReview,
  context: string
): void {
  for (const collision of skillBridgeReview.arabicLabelCollisions) {
    if (collision.skillIds.length < 2) {
      reject(`${context}: Arabic collision must reference at least two skills`)
    }
    const uniqueSkillIds = new Set(collision.skillIds)
    if (uniqueSkillIds.size !== collision.skillIds.length) {
      reject(`${context}: Arabic collision skillIds must be distinct`)
    }
  }
}

export function isKeyChangingRenameMapping(
  mapping: ServiceTaxonomyCategoryMigrationMapping
): boolean {
  return isKeyChangingRename(mapping)
}

export function validateServiceTaxonomyCandidateMigrationWithLegacy(
  data: ServiceTaxonomyData,
  legacyData: ServiceTaxonomyData
): void {
  validateServiceTaxonomyCandidateMigration(data)
  const migration = data.categoryMigration
  if (!migration) {
    reject(`${data.release.id}: categoryMigration is required`)
  }
  const context = `${data.release.id} migration`
  validateSourceParentKeysAgainstLegacyTaxonomy(
    migration.mappings,
    legacyData.categories,
    context
  )
  validateLegacyCategoryCoverage(
    migration.mappings,
    legacyData.categories,
    context
  )

  const leafSourceCount = countLeafCategories(legacyData.categories)
  const leafMappedCount = migration.mappings.filter((mapping) =>
    legacyData.categories.some(
      (category) =>
        category.key === mapping.fromKey &&
        !legacyData.categories.some((child) => child.parentKey === category.key)
    )
  ).length

  if (migration.summary.leafSourceCount !== leafSourceCount) {
    reject(`${context}: leafSourceCount mismatch against legacy taxonomy`)
  }
  if (migration.summary.leafMappedCount !== leafMappedCount) {
    reject(`${context}: leafMappedCount mismatch against legacy taxonomy`)
  }
  if (migration.summary.leafMappedCount > migration.summary.leafSourceCount) {
    reject(`${context}: leafMappedCount must be <= leafSourceCount`)
  }
}
