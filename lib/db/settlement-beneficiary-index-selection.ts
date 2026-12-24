import "server-only"

import type { CreateIndexesOptions, Db } from "mongodb"

import type { CollectionName } from "@/lib/db/collection-names"
import { INDEX_MANIFEST, type IndexDefinition } from "@/lib/db/index-manifest"
import {
  indexMetadataMatchesManifest,
  type ExistingIndexMetadata,
} from "@/lib/db/index-planner"
import { validateMongoUriPolicy } from "@/lib/db/mongo-uri-policy"

export const DEVELOPMENT_A2_DATABASE_NAME = "jnbk_v2_dev" as const

export const SETTLEMENT_BENEFICIARY_APPLY_ACK_ARG =
  "acknowledge-database" as const

export const SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE =
  DEVELOPMENT_A2_DATABASE_NAME

export const A2_INDEX_COLLECTIONS = Object.freeze([
  "seller_settlement_beneficiaries",
  "unsafe_command_idempotency",
  "rate_limit_state",
  "account_security_events",
  "notifications",
] as const satisfies readonly CollectionName[])

export type A2IndexCollection = (typeof A2_INDEX_COLLECTIONS)[number]

export const APPROVED_A2_APPLY_INDEX_NAMES = Object.freeze([
  "uq_seller_settlement_beneficiaries_owner_active",
  "ix_seller_settlement_beneficiaries_owner_status",
  "ix_seller_settlement_beneficiaries_fingerprint",
  "ix_unsafe_command_idempotency_reconcile",
  "ttl_unsafe_command_idempotency_purge",
  "uq_notifications_event_consumer",
  "ix_notifications_delivery",
  "ttl_notifications_purge",
] as const)

export const REQUIRED_A2_INDEX_NAMES = Object.freeze([
  "uq_seller_settlement_beneficiaries_owner_active",
  "ix_seller_settlement_beneficiaries_owner_status",
  "ix_seller_settlement_beneficiaries_fingerprint",
  "uq_unsafe_command_idempotency_scope",
  "ix_unsafe_command_idempotency_reconcile",
  "ttl_unsafe_command_idempotency_purge",
  "uq_rate_replay_key",
  "ix_rate_replay_expiry",
  "ttl_rate_purge",
  "uq_security_source_event",
  "ix_security_user_time",
  "ix_security_type_time",
  "ix_security_request",
  "ttl_security_purge",
  "uq_notifications_event_consumer",
  "ix_notifications_delivery",
  "ttl_notifications_purge",
] as const)

export const EXPECTED_POST_APPLY_EXACT_INDEX_COUNT = 17 as const

export type SettlementBeneficiaryIndexScope = "development-a2"
export type SettlementBeneficiaryIndexMode = "dry-run" | "apply" | "verify"

export type SettlementBeneficiaryIndexToolEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
}>

export type SettlementBeneficiaryIndexRefusal =
  | "APP_ENV_NOT_DEVELOPMENT"
  | "DATABASE_NOT_JNBK_V2_DEV"
  | "CONNECTED_DATABASE_NOT_JNBK_V2_DEV"
  | "MONGO_TARGET_POLICY_REJECTED"
  | "APPLY_ACKNOWLEDGEMENT_REQUIRED"
  | "APPLY_ACKNOWLEDGEMENT_INVALID"
  | "INDEX_CONFLICT_OR_UNEXPECTED"
  | "MISSING_UNAPPROVED_REQUIRED_INDEX"
  | "COLLECTION_COLLATION_NOT_SIMPLE"
  | "PREFLIGHT_REFUSED"
  | "DEPENDENCY_UNAVAILABLE"

export type SettlementBeneficiaryIndexStatus =
  | "ALREADY_EXACT"
  | "PLANNED"
  | "APPLIED"
  | "PARTIAL_APPLIED"
  | "APPLIED_CONFIRMED_BY_READBACK"
  | "CREATE_FAILED"
  | "POST_APPLY_VERIFY_FAILED"
  | "VERIFIED"
  | "MISMATCH"
  | "MUTATION_UNCERTAIN"
  | "REFUSED"

export type IndexClassification =
  | "EXPECTED_A2_EXACT"
  | "EXPECTED_A2_MISSING_APPROVED"
  | "EXPECTED_A2_MISSING_UNAPPROVED"
  | "EXPECTED_A2_MISMATCH"
  | "EXACT_VALID_SIBLING"
  | "KNOWN_SIBLING_MISMATCH"
  | "UNKNOWN_CONFLICT"

export type SettlementBeneficiaryIndexConflict = Readonly<{
  name: string
  collection: string
  classification: IndexClassification
  reason: string
}>

export type PreflightCounts = Readonly<{
  TOTAL_BENEFICIARY_ROWS: number
  CURRENT_ACTIVE_BENEFICIARY_ROWS: number
  UNIQUE_CONSTRAINT_VIOLATION_GROUPS: number
  TOTAL_NOTIFICATION_ROWS: number
  NOTIFICATION_UNIQUE_CONSTRAINT_VIOLATION_GROUPS: number
  A2_V2_UNCERTAIN_ROWS_WITHOUT_DATE_RECONCILE_AFTER: number
  A2_V2_NON_UNCERTAIN_ROWS_WITH_NON_NULL_RECONCILE_AFTER: number
  A2_V2_TERMINAL_ROWS_WITHOUT_DATE_PURGE_AFTER: number
  A2_V2_NONTERMINAL_ROWS_WITH_NON_NULL_PURGE_AFTER: number
  TOTAL_RELEVANT_IDEMPOTENCY_ROWS: number
  ROWS_WITH_VALID_DATE_PURGE_AFTER: number
  ROWS_MISSING_OR_NULL_PURGE_AFTER: number
  ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER: number
  ROWS_WITH_DUE_VALID_PURGE_AFTER: number
  ROWS_WITH_FUTURE_VALID_PURGE_AFTER: number
  LEGACY_TERMINAL_ROWS_MISSING_PURGE_AFTER: number
  NOTIFICATION_ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER: number
  NOTIFICATION_ROWS_WITH_DUE_VALID_PURGE_AFTER: number
}>

export type PreflightRefusalReason =
  | "BENEFICIARY_UNIQUE_VIOLATION"
  | "NOTIFICATION_UNIQUE_VIOLATION"
  | "IDEMPOTENCY_INVALID_PURGE_AFTER"
  | "IDEMPOTENCY_DUE_PURGE_AFTER"
  | "IDEMPOTENCY_A2_V2_STATE_VIOLATION"
  | "NOTIFICATION_INVALID_PURGE_AFTER"
  | "NOTIFICATION_DUE_PURGE_AFTER"

export type SettlementBeneficiaryIndexVerification = Readonly<{
  expected: typeof EXPECTED_POST_APPLY_EXACT_INDEX_COUNT
  exact: number
  missing: number
  mismatched: number
  unexpectedConflicts: number
}>

export type SettlementBeneficiaryIndexToolResult = Readonly<{
  status: SettlementBeneficiaryIndexStatus
  mode: SettlementBeneficiaryIndexMode
  scope: SettlementBeneficiaryIndexScope
  databaseTarget: string
  collections: readonly A2IndexCollection[]
  requiredCount: typeof EXPECTED_POST_APPLY_EXACT_INDEX_COUNT
  approvedApplyCount: number
  selectedAlreadyExact: readonly string[]
  plannedMissing: readonly string[]
  appliedThisRun: readonly string[]
  attemptedUncertain: readonly string[]
  remainingMissing: readonly string[]
  mismatched: readonly SettlementBeneficiaryIndexConflict[]
  unexpectedConflicts: readonly SettlementBeneficiaryIndexConflict[]
  exactValidSiblings: readonly string[]
  preflightCounts: PreflightCounts | null
  preflightRefusal: PreflightRefusalReason | null
  verification: SettlementBeneficiaryIndexVerification | null
  satisfied: readonly string[]
  missing: readonly string[]
  conflicting: readonly SettlementBeneficiaryIndexConflict[]
  unexpected: readonly string[]
  createdCount: number | null
  exactAfterCount: number | null
  refusalReason: SettlementBeneficiaryIndexRefusal | null
  documentMutationPerformed: false
  indexDeletionPerformed: false
  dropOrReplaceAllowed: false
  dataBackfillIncluded: false
  createIndexCalls: number
  uriOutput: false
  secretOutput: false
  piiOutput: false
}>

export type ParsedSettlementBeneficiaryIndexCliArgs = Readonly<{
  mode: SettlementBeneficiaryIndexMode
  scope: SettlementBeneficiaryIndexScope
  applyAcknowledgement: string | null
}>

export type CollectionReadSnapshot = Readonly<{
  collection: A2IndexCollection
  collectionStatus: "EXISTS" | "ABSENT"
  collationRefused: boolean
  indexes: readonly ExistingIndexMetadata[]
}>

function manifestDefinitionByName(
  manifest: readonly IndexDefinition[],
  name: string
): IndexDefinition | undefined {
  const matches = manifest.filter(
    (item) => item.name === name && item.reservedInactive !== true
  )
  if (matches.length > 1) {
    throw new Error(`Manifest definition is duplicated: ${name}`)
  }
  return matches[0]
}

function selectManifestDefinitionsByNames(
  manifest: readonly IndexDefinition[],
  names: readonly string[]
): readonly IndexDefinition[] {
  if (new Set(names).size !== names.length) {
    throw new Error("Manifest selection contains duplicate names")
  }
  const selected: IndexDefinition[] = []
  for (const name of names) {
    const definition = manifestDefinitionByName(manifest, name)
    if (!definition) {
      throw new Error(`Manifest definition missing or ambiguous: ${name}`)
    }
    selected.push(definition)
  }
  return Object.freeze(selected)
}

/** Exact approved-eight development delta selected from committed manifest objects. */
export function selectApprovedA2ApplyDefinitions(
  manifest: readonly IndexDefinition[] = INDEX_MANIFEST
): readonly IndexDefinition[] {
  return selectManifestDefinitionsByNames(
    manifest,
    APPROVED_A2_APPLY_INDEX_NAMES
  )
}

/** Full 17-index A2 verification set selected from committed manifest objects. */
export function selectRequiredA2Definitions(
  manifest: readonly IndexDefinition[] = INDEX_MANIFEST
): readonly IndexDefinition[] {
  return selectManifestDefinitionsByNames(manifest, REQUIRED_A2_INDEX_NAMES)
}

export function getSettlementBeneficiaryIndexManifest(
  scope: SettlementBeneficiaryIndexScope
): readonly IndexDefinition[] {
  if (scope !== "development-a2") {
    return Object.freeze([])
  }
  return selectApprovedA2ApplyDefinitions(INDEX_MANIFEST)
}

export function validateSettlementBeneficiaryIndexToolEnv(
  env: SettlementBeneficiaryIndexToolEnv
): SettlementBeneficiaryIndexRefusal | null {
  if (env.APP_ENV !== "development") return "APP_ENV_NOT_DEVELOPMENT"
  if (env.MONGODB_DB_NAME !== DEVELOPMENT_A2_DATABASE_NAME) {
    return "DATABASE_NOT_JNBK_V2_DEV"
  }
  if (!env.MONGODB_URI) return "MONGO_TARGET_POLICY_REJECTED"
  try {
    validateMongoUriPolicy(env.MONGODB_URI, "development")
    return null
  } catch {
    return "MONGO_TARGET_POLICY_REJECTED"
  }
}

export function validateConnectedDatabaseName(
  databaseName: string
): SettlementBeneficiaryIndexRefusal | null {
  return databaseName === DEVELOPMENT_A2_DATABASE_NAME
    ? null
    : "CONNECTED_DATABASE_NOT_JNBK_V2_DEV"
}

export function validateApplyAcknowledgement(
  mode: SettlementBeneficiaryIndexMode,
  acknowledgement: string | null | undefined
): SettlementBeneficiaryIndexRefusal | null {
  if (mode !== "apply") {
    if (acknowledgement) return "APPLY_ACKNOWLEDGEMENT_INVALID"
    return null
  }
  if (!acknowledgement) return "APPLY_ACKNOWLEDGEMENT_REQUIRED"
  if (acknowledgement !== SETTLEMENT_BENEFICIARY_APPLY_ACK_VALUE) {
    return "APPLY_ACKNOWLEDGEMENT_INVALID"
  }
  return null
}

export function parseSettlementBeneficiaryIndexCliArgs(
  argv: readonly string[]
): ParsedSettlementBeneficiaryIndexCliArgs {
  const modes = new Set<SettlementBeneficiaryIndexMode>([
    "dry-run",
    "apply",
    "verify",
  ])
  const positional: string[] = []
  let applyAcknowledgement: string | null = null

  for (const raw of argv) {
    const value = raw.replace(/^--/, "")
    if (value.startsWith(`${SETTLEMENT_BENEFICIARY_APPLY_ACK_ARG}=`)) {
      if (applyAcknowledgement !== null) {
        throw new Error("Duplicate apply acknowledgement argument")
      }
      applyAcknowledgement = value.slice(
        SETTLEMENT_BENEFICIARY_APPLY_ACK_ARG.length + 1
      )
      continue
    }
    if (raw.startsWith("--")) {
      throw new Error(`Unknown settlement beneficiary index argument: ${raw}`)
    }
    positional.push(value)
  }

  if (positional.length > 2) {
    throw new Error(
      "Settlement beneficiary index tool accepts at most a mode and a scope"
    )
  }

  const mode = (positional[0] ?? "dry-run") as SettlementBeneficiaryIndexMode
  const scope = (positional[1] ??
    "development-a2") as SettlementBeneficiaryIndexScope

  if (!modes.has(mode)) {
    throw new Error(
      "Settlement beneficiary index mode must be one of: dry-run, apply, verify"
    )
  }
  if (scope !== "development-a2") {
    throw new Error("Settlement beneficiary index scope must be development-a2")
  }

  const acknowledgementRefusal = validateApplyAcknowledgement(
    mode,
    applyAcknowledgement
  )
  if (acknowledgementRefusal !== null) {
    throw new Error(
      acknowledgementRefusal === "APPLY_ACKNOWLEDGEMENT_REQUIRED"
        ? "Apply acknowledgement is required"
        : "Apply acknowledgement is invalid for the selected mode"
    )
  }

  return Object.freeze({ mode, scope, applyAcknowledgement })
}

function readExistingIndex(
  entry: Readonly<Record<string, unknown>>
): ExistingIndexMetadata | null {
  const { name, key } = entry
  if (typeof name !== "string" || typeof key !== "object" || key === null) {
    return null
  }

  return Object.freeze({
    name,
    key: key as Readonly<Record<string, number>>,
    ...(typeof entry.unique === "boolean" ? { unique: entry.unique } : {}),
    ...(typeof entry.sparse === "boolean" ? { sparse: entry.sparse } : {}),
    ...(typeof entry.expireAfterSeconds === "number"
      ? { expireAfterSeconds: entry.expireAfterSeconds }
      : {}),
    ...(entry.partialFilterExpression === undefined
      ? {}
      : {
          partialFilterExpression: entry.partialFilterExpression as Readonly<
            Record<string, unknown>
          >,
        }),
    ...(entry.collation === undefined
      ? {}
      : { collation: entry.collation as Readonly<Record<string, unknown>> }),
    ...(typeof entry.hidden === "boolean" ? { hidden: entry.hidden } : {}),
  })
}

function collectionHasNonSimpleCollation(
  options: Readonly<Record<string, unknown>> | undefined
): boolean {
  const collation = options?.collation
  if (!collation || typeof collation !== "object") return false
  const locale = (collation as { locale?: unknown }).locale
  return locale !== undefined && locale !== "simple"
}

async function readCollectionSnapshot(
  db: Db,
  collection: A2IndexCollection
): Promise<CollectionReadSnapshot> {
  const collections = await db.listCollections({ name: collection }).toArray()
  if (collections.length === 0) {
    return Object.freeze({
      collection,
      collectionStatus: "ABSENT",
      collationRefused: false,
      indexes: Object.freeze([]),
    })
  }

  const metadata = collections[0] as Readonly<Record<string, unknown>>
  const options = metadata.options as
    Readonly<Record<string, unknown>> | undefined
  const collationRefused = collectionHasNonSimpleCollation(options)
  const raw = await db.collection(collection).listIndexes().toArray()
  const indexes = raw.map((entry) =>
    readExistingIndex(entry as Record<string, unknown>)
  )
  if (indexes.some((entry) => entry === null)) {
    throw new Error("Index metadata is malformed")
  }

  return Object.freeze({
    collection,
    collectionStatus: "EXISTS",
    collationRefused,
    indexes: Object.freeze(indexes as ExistingIndexMetadata[]),
  })
}

export async function readA2CollectionSnapshots(
  db: Db
): Promise<readonly CollectionReadSnapshot[]> {
  return Object.freeze(
    await Promise.all(
      A2_INDEX_COLLECTIONS.map((collection) =>
        readCollectionSnapshot(db, collection)
      )
    )
  )
}

export type A2ClassificationSummary = Readonly<{
  classifications: readonly SettlementBeneficiaryIndexConflict[]
  selectedAlreadyExact: readonly string[]
  plannedMissing: readonly string[]
  missingUnapproved: readonly string[]
  exactValidSiblings: readonly string[]
  verification: SettlementBeneficiaryIndexVerification
}>

export function classifyA2Indexes(
  snapshots: readonly CollectionReadSnapshot[],
  manifest: readonly IndexDefinition[] = INDEX_MANIFEST
): A2ClassificationSummary {
  const required = selectRequiredA2Definitions(manifest)
  const approved = selectApprovedA2ApplyDefinitions(manifest)
  const approvedNames = new Set(approved.map((item) => item.name))
  const classifications: SettlementBeneficiaryIndexConflict[] = []
  const selectedAlreadyExact: string[] = []
  const plannedMissing: string[] = []
  const missingUnapproved: string[] = []
  const exactValidSiblings: string[] = []

  for (const snapshot of snapshots) {
    const activeManifestForCollection = manifest.filter(
      (item) =>
        item.collection === snapshot.collection &&
        item.reservedInactive !== true
    )
    const manifestByName = new Map(
      activeManifestForCollection.map((item) => [item.name, item])
    )
    const liveByName = new Map(
      snapshot.indexes.map((item) => [item.name, item])
    )
    const requiredForCollection = required.filter(
      (item) => item.collection === snapshot.collection
    )
    const handledLiveNames = new Set<string>()

    for (const definition of requiredForCollection) {
      handledLiveNames.add(definition.name)
      const live = liveByName.get(definition.name)
      if (!live) {
        const classification: IndexClassification = approvedNames.has(
          definition.name
        )
          ? "EXPECTED_A2_MISSING_APPROVED"
          : "EXPECTED_A2_MISSING_UNAPPROVED"
        classifications.push(
          Object.freeze({
            name: definition.name,
            collection: definition.collection,
            classification,
            reason:
              classification === "EXPECTED_A2_MISSING_APPROVED"
                ? "Approved A2 index is missing"
                : "Required shared A2 index is missing",
          })
        )
        if (classification === "EXPECTED_A2_MISSING_APPROVED") {
          plannedMissing.push(definition.name)
        } else {
          missingUnapproved.push(definition.name)
        }
        continue
      }

      if (indexMetadataMatchesManifest(definition, live)) {
        classifications.push(
          Object.freeze({
            name: definition.name,
            collection: definition.collection,
            classification: "EXPECTED_A2_EXACT",
            reason: "Required A2 index is exact",
          })
        )
        if (approvedNames.has(definition.name)) {
          selectedAlreadyExact.push(definition.name)
        }
        continue
      }

      classifications.push(
        Object.freeze({
          name: definition.name,
          collection: definition.collection,
          classification: "EXPECTED_A2_MISMATCH",
          reason: "Required A2 index differs from manifest",
        })
      )
    }

    for (const live of snapshot.indexes) {
      if (live.name === "_id_" || handledLiveNames.has(live.name)) continue
      const definition = manifestByName.get(live.name)
      if (!definition) {
        classifications.push(
          Object.freeze({
            name: live.name,
            collection: snapshot.collection,
            classification: "UNKNOWN_CONFLICT",
            reason: "Live index is not an active manifest definition",
          })
        )
        continue
      }

      if (indexMetadataMatchesManifest(definition, live)) {
        exactValidSiblings.push(live.name)
        classifications.push(
          Object.freeze({
            name: live.name,
            collection: snapshot.collection,
            classification: "EXACT_VALID_SIBLING",
            reason: "Exact active-manifest sibling index",
          })
        )
        continue
      }

      classifications.push(
        Object.freeze({
          name: live.name,
          collection: snapshot.collection,
          classification: "KNOWN_SIBLING_MISMATCH",
          reason: "Known sibling index differs from manifest",
        })
      )
    }
  }

  const exact = classifications.filter(
    (item) => item.classification === "EXPECTED_A2_EXACT"
  ).length
  const missing = classifications.filter((item) =>
    item.classification.startsWith("EXPECTED_A2_MISSING")
  ).length
  const mismatched = classifications.filter(
    (item) =>
      item.classification === "EXPECTED_A2_MISMATCH" ||
      item.classification === "KNOWN_SIBLING_MISMATCH"
  ).length
  const unexpectedConflicts = classifications.filter(
    (item) => item.classification === "UNKNOWN_CONFLICT"
  ).length

  const orderedPlannedMissing = APPROVED_A2_APPLY_INDEX_NAMES.filter((name) =>
    plannedMissing.includes(name)
  )
  const orderedAlreadyExact = APPROVED_A2_APPLY_INDEX_NAMES.filter((name) =>
    selectedAlreadyExact.includes(name)
  )

  return Object.freeze({
    classifications: Object.freeze(classifications),
    selectedAlreadyExact: Object.freeze(orderedAlreadyExact),
    plannedMissing: Object.freeze(orderedPlannedMissing),
    missingUnapproved: Object.freeze(missingUnapproved),
    exactValidSiblings: Object.freeze(exactValidSiblings),
    verification: Object.freeze({
      expected: EXPECTED_POST_APPLY_EXACT_INDEX_COUNT,
      exact,
      missing,
      mismatched,
      unexpectedConflicts,
    }),
  })
}

async function aggregateCount(
  db: Db,
  collection: CollectionName,
  pipeline: readonly Record<string, unknown>[]
): Promise<number> {
  const cursor = db.collection(collection).aggregate([...pipeline])
  const rows = await cursor.toArray()
  if (rows.length === 0) return 0
  if (rows.length !== 1) {
    throw new Error("Aggregate count returned an unexpected row count")
  }
  const first = rows[0] as { count?: unknown } | undefined
  if (
    typeof first?.count !== "number" ||
    !Number.isSafeInteger(first.count) ||
    first.count < 0
  ) {
    throw new Error("Aggregate count result is malformed")
  }
  return first.count
}

function manifestGroupId(
  definition: IndexDefinition
): Readonly<Record<string, string>> {
  const fields = Object.keys(definition.keys)
  if (fields.length === 0) {
    throw new Error(`Manifest index has no keys: ${definition.name}`)
  }
  return Object.freeze(
    Object.fromEntries(fields.map((field) => [field, `$${field}`]))
  )
}

async function runBeneficiaryPreflightCounts(db: Db) {
  const ownerActive = manifestDefinitionByName(
    INDEX_MANIFEST,
    "uq_seller_settlement_beneficiaries_owner_active"
  )
  if (!ownerActive?.partialFilterExpression) {
    throw new Error("Beneficiary owner-active manifest predicate is missing")
  }
  const ownerFields = Object.keys(ownerActive.keys)
  if (ownerFields.length !== 1) {
    throw new Error("Beneficiary owner-active manifest key is invalid")
  }

  const [totalRows, currentRows, violationGroups] = await Promise.all([
    aggregateCount(db, "seller_settlement_beneficiaries", [
      { $count: "count" },
    ]),
    aggregateCount(db, "seller_settlement_beneficiaries", [
      { $match: ownerActive.partialFilterExpression },
      { $count: "count" },
    ]),
    aggregateCount(db, "seller_settlement_beneficiaries", [
      { $match: ownerActive.partialFilterExpression },
      { $group: { _id: `$${ownerFields[0]}`, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $count: "count" },
    ]),
  ])

  return Object.freeze({
    TOTAL_BENEFICIARY_ROWS: totalRows,
    CURRENT_ACTIVE_BENEFICIARY_ROWS: currentRows,
    UNIQUE_CONSTRAINT_VIOLATION_GROUPS: violationGroups,
  })
}

async function runNotificationUniquePreflightCounts(db: Db) {
  const notificationUnique = manifestDefinitionByName(
    INDEX_MANIFEST,
    "uq_notifications_event_consumer"
  )
  if (!notificationUnique) {
    throw new Error(
      "Notification event-consumer manifest definition is missing"
    )
  }

  const [totalRows, violationGroups] = await Promise.all([
    aggregateCount(db, "notifications", [{ $count: "count" }]),
    aggregateCount(db, "notifications", [
      {
        $group: {
          _id: manifestGroupId(notificationUnique),
          count: { $sum: 1 },
        },
      },
      { $match: { count: { $gt: 1 } } },
      { $count: "count" },
    ]),
  ])

  return Object.freeze({
    TOTAL_NOTIFICATION_ROWS: totalRows,
    NOTIFICATION_UNIQUE_CONSTRAINT_VIOLATION_GROUPS: violationGroups,
  })
}

async function runIdempotencyPreflightCounts(db: Db) {
  const now = new Date()
  const [
    a2UncertainWithoutReconcile,
    a2NonUncertainWithReconcile,
    a2TerminalWithoutPurge,
    a2NonTerminalWithPurge,
    totalIdempotencyRows,
    validPurgeAfter,
    missingPurgeAfter,
    invalidPurgeAfter,
    duePurgeAfter,
    futurePurgeAfter,
    legacyTerminalMissingPurge,
  ] = await Promise.all([
    aggregateCount(db, "unsafe_command_idempotency", [
      {
        $match: {
          recordType: "settlement_beneficiary_command",
          schemaVersion: 2,
          state: "UNCERTAIN_RECONCILIATION_REQUIRED",
          $or: [
            { reconcileAfter: { $exists: false } },
            { reconcileAfter: null },
            { reconcileAfter: { $not: { $type: "date" } } },
          ],
        },
      },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [
      {
        $match: {
          recordType: "settlement_beneficiary_command",
          schemaVersion: 2,
          state: { $ne: "UNCERTAIN_RECONCILIATION_REQUIRED" },
          reconcileAfter: { $ne: null },
        },
      },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [
      {
        $match: {
          recordType: "settlement_beneficiary_command",
          schemaVersion: 2,
          state: { $in: ["SUCCEEDED", "FAILED", "CANCELLED"] },
          $or: [
            { purgeAfter: { $exists: false } },
            { purgeAfter: null },
            { purgeAfter: { $not: { $type: "date" } } },
          ],
        },
      },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [
      {
        $match: {
          recordType: "settlement_beneficiary_command",
          schemaVersion: 2,
          state: { $nin: ["SUCCEEDED", "FAILED", "CANCELLED"] },
          purgeAfter: { $ne: null },
        },
      },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [{ $count: "count" }]),
    aggregateCount(db, "unsafe_command_idempotency", [
      { $match: { purgeAfter: { $type: "date" } } },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [
      {
        $match: {
          $or: [{ purgeAfter: { $exists: false } }, { purgeAfter: null }],
        },
      },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [
      {
        $match: {
          purgeAfter: { $exists: true, $ne: null, $not: { $type: "date" } },
        },
      },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [
      { $match: { purgeAfter: { $type: "date", $lte: now } } },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [
      { $match: { purgeAfter: { $type: "date", $gt: now } } },
      { $count: "count" },
    ]),
    aggregateCount(db, "unsafe_command_idempotency", [
      {
        $match: {
          $and: [
            {
              $or: [
                { recordType: { $exists: false } },
                { recordType: { $ne: "settlement_beneficiary_command" } },
                { schemaVersion: { $ne: 2 } },
              ],
            },
            { state: { $in: ["SUCCEEDED", "FAILED", "CANCELLED"] } },
            {
              $or: [{ purgeAfter: { $exists: false } }, { purgeAfter: null }],
            },
          ],
        },
      },
      { $count: "count" },
    ]),
  ])

  return Object.freeze({
    A2_V2_UNCERTAIN_ROWS_WITHOUT_DATE_RECONCILE_AFTER:
      a2UncertainWithoutReconcile,
    A2_V2_NON_UNCERTAIN_ROWS_WITH_NON_NULL_RECONCILE_AFTER:
      a2NonUncertainWithReconcile,
    A2_V2_TERMINAL_ROWS_WITHOUT_DATE_PURGE_AFTER: a2TerminalWithoutPurge,
    A2_V2_NONTERMINAL_ROWS_WITH_NON_NULL_PURGE_AFTER: a2NonTerminalWithPurge,
    TOTAL_RELEVANT_IDEMPOTENCY_ROWS: totalIdempotencyRows,
    ROWS_WITH_VALID_DATE_PURGE_AFTER: validPurgeAfter,
    ROWS_MISSING_OR_NULL_PURGE_AFTER: missingPurgeAfter,
    ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER: invalidPurgeAfter,
    ROWS_WITH_DUE_VALID_PURGE_AFTER: duePurgeAfter,
    ROWS_WITH_FUTURE_VALID_PURGE_AFTER: futurePurgeAfter,
    LEGACY_TERMINAL_ROWS_MISSING_PURGE_AFTER: legacyTerminalMissingPurge,
  })
}

async function runNotificationTtlPreflightCounts(db: Db) {
  const now = new Date()
  const [notificationInvalidPurge, notificationDuePurge] = await Promise.all([
    aggregateCount(db, "notifications", [
      {
        $match: {
          purgeAfter: { $exists: true, $ne: null, $not: { $type: "date" } },
        },
      },
      { $count: "count" },
    ]),
    aggregateCount(db, "notifications", [
      { $match: { purgeAfter: { $type: "date", $lte: now } } },
      { $count: "count" },
    ]),
  ])

  return Object.freeze({
    NOTIFICATION_ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER:
      notificationInvalidPurge,
    NOTIFICATION_ROWS_WITH_DUE_VALID_PURGE_AFTER: notificationDuePurge,
  })
}

export async function runA2PreflightCounts(db: Db): Promise<PreflightCounts> {
  const [beneficiary, notificationUnique, idempotency, notificationTtl] =
    await Promise.all([
      runBeneficiaryPreflightCounts(db),
      runNotificationUniquePreflightCounts(db),
      runIdempotencyPreflightCounts(db),
      runNotificationTtlPreflightCounts(db),
    ])

  return Object.freeze({
    ...beneficiary,
    ...notificationUnique,
    ...idempotency,
    ...notificationTtl,
  })
}

async function rerunDefinitionPreflightCounts(
  db: Db,
  definitionName: string,
  current: PreflightCounts
): Promise<PreflightCounts> {
  if (definitionName === "uq_seller_settlement_beneficiaries_owner_active") {
    return Object.freeze({
      ...current,
      ...(await runBeneficiaryPreflightCounts(db)),
    })
  }
  if (definitionName === "uq_notifications_event_consumer") {
    return Object.freeze({
      ...current,
      ...(await runNotificationUniquePreflightCounts(db)),
    })
  }
  if (definitionName === "ttl_unsafe_command_idempotency_purge") {
    return Object.freeze({
      ...current,
      ...(await runIdempotencyPreflightCounts(db)),
    })
  }
  if (definitionName === "ttl_notifications_purge") {
    return Object.freeze({
      ...current,
      ...(await runNotificationTtlPreflightCounts(db)),
    })
  }
  return current
}

export function evaluatePreflightRefusal(
  counts: PreflightCounts
): PreflightRefusalReason | null {
  if (counts.UNIQUE_CONSTRAINT_VIOLATION_GROUPS > 0) {
    return "BENEFICIARY_UNIQUE_VIOLATION"
  }
  if (counts.NOTIFICATION_UNIQUE_CONSTRAINT_VIOLATION_GROUPS > 0) {
    return "NOTIFICATION_UNIQUE_VIOLATION"
  }
  if (
    counts.A2_V2_UNCERTAIN_ROWS_WITHOUT_DATE_RECONCILE_AFTER > 0 ||
    counts.A2_V2_NON_UNCERTAIN_ROWS_WITH_NON_NULL_RECONCILE_AFTER > 0 ||
    counts.A2_V2_TERMINAL_ROWS_WITHOUT_DATE_PURGE_AFTER > 0 ||
    counts.A2_V2_NONTERMINAL_ROWS_WITH_NON_NULL_PURGE_AFTER > 0
  ) {
    return "IDEMPOTENCY_A2_V2_STATE_VIOLATION"
  }
  if (counts.ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER > 0) {
    return "IDEMPOTENCY_INVALID_PURGE_AFTER"
  }
  if (counts.ROWS_WITH_DUE_VALID_PURGE_AFTER > 0) {
    return "IDEMPOTENCY_DUE_PURGE_AFTER"
  }
  if (counts.NOTIFICATION_ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER > 0) {
    return "NOTIFICATION_INVALID_PURGE_AFTER"
  }
  if (counts.NOTIFICATION_ROWS_WITH_DUE_VALID_PURGE_AFTER > 0) {
    return "NOTIFICATION_DUE_PURGE_AFTER"
  }
  return null
}

function toCreateIndexOptions(
  definition: IndexDefinition
): CreateIndexesOptions {
  return {
    name: definition.name,
    ...(definition.unique === undefined ? {} : { unique: definition.unique }),
    ...(definition.sparse === undefined ? {} : { sparse: definition.sparse }),
    ...(definition.expireAfterSeconds === undefined
      ? {}
      : { expireAfterSeconds: definition.expireAfterSeconds }),
    ...(definition.partialFilterExpression === undefined
      ? {}
      : { partialFilterExpression: definition.partialFilterExpression }),
  }
}

function structuralRefusalFromClassification(
  summary: A2ClassificationSummary,
  snapshots: readonly CollectionReadSnapshot[]
): SettlementBeneficiaryIndexRefusal | null {
  if (snapshots.some((item) => item.collationRefused)) {
    return "COLLECTION_COLLATION_NOT_SIMPLE"
  }
  if (summary.missingUnapproved.length > 0) {
    return "MISSING_UNAPPROVED_REQUIRED_INDEX"
  }
  if (
    summary.verification.mismatched > 0 ||
    summary.verification.unexpectedConflicts > 0
  ) {
    return "INDEX_CONFLICT_OR_UNEXPECTED"
  }
  return null
}

function conflictsFromSummary(
  summary: A2ClassificationSummary
): readonly SettlementBeneficiaryIndexConflict[] {
  return Object.freeze(
    summary.classifications.filter(
      (item) =>
        item.classification === "EXPECTED_A2_MISMATCH" ||
        item.classification === "KNOWN_SIBLING_MISMATCH"
    )
  )
}

function unexpectedFromSummary(
  summary: A2ClassificationSummary
): readonly SettlementBeneficiaryIndexConflict[] {
  return Object.freeze(
    summary.classifications.filter(
      (item) => item.classification === "UNKNOWN_CONFLICT"
    )
  )
}

function buildResult(input: {
  status: SettlementBeneficiaryIndexStatus
  mode: SettlementBeneficiaryIndexMode
  scope: SettlementBeneficiaryIndexScope
  databaseTarget: string
  summary: A2ClassificationSummary
  preflightCounts: PreflightCounts | null
  preflightRefusal: PreflightRefusalReason | null
  refusalReason: SettlementBeneficiaryIndexRefusal | null
  appliedThisRun?: readonly string[]
  attemptedUncertain?: readonly string[]
  remainingMissing?: readonly string[]
  createdCount?: number | null
  createIndexCalls?: number
}): SettlementBeneficiaryIndexToolResult {
  const satisfied = input.summary.classifications
    .filter((item) => item.classification === "EXPECTED_A2_EXACT")
    .map((item) => item.name)
  const missing = input.summary.classifications
    .filter((item) => item.classification.startsWith("EXPECTED_A2_MISSING"))
    .map((item) => item.name)

  return Object.freeze({
    status: input.status,
    mode: input.mode,
    scope: input.scope,
    databaseTarget: input.databaseTarget,
    collections: A2_INDEX_COLLECTIONS,
    requiredCount: EXPECTED_POST_APPLY_EXACT_INDEX_COUNT,
    approvedApplyCount: APPROVED_A2_APPLY_INDEX_NAMES.length,
    selectedAlreadyExact: input.summary.selectedAlreadyExact,
    plannedMissing: input.summary.plannedMissing,
    appliedThisRun: Object.freeze(input.appliedThisRun ?? []),
    attemptedUncertain: Object.freeze(input.attemptedUncertain ?? []),
    remainingMissing: Object.freeze(
      input.remainingMissing ?? input.summary.plannedMissing
    ),
    mismatched: conflictsFromSummary(input.summary),
    unexpectedConflicts: unexpectedFromSummary(input.summary),
    exactValidSiblings: input.summary.exactValidSiblings,
    preflightCounts: input.preflightCounts,
    preflightRefusal: input.preflightRefusal,
    verification: input.summary.verification,
    satisfied: Object.freeze(satisfied),
    missing: Object.freeze(missing),
    conflicting: conflictsFromSummary(input.summary),
    unexpected: unexpectedFromSummary(input.summary).map((item) => item.name),
    createdCount: input.createdCount ?? null,
    exactAfterCount: input.summary.verification.exact,
    refusalReason: input.refusalReason,
    documentMutationPerformed: false,
    indexDeletionPerformed: false,
    dropOrReplaceAllowed: false,
    dataBackfillIncluded: false,
    createIndexCalls: input.createIndexCalls ?? 0,
    uriOutput: false,
    secretOutput: false,
    piiOutput: false,
  })
}

function refused(input: {
  mode: SettlementBeneficiaryIndexMode
  scope: SettlementBeneficiaryIndexScope
  databaseTarget: string
  reason: SettlementBeneficiaryIndexRefusal
  summary?: A2ClassificationSummary
  preflightCounts?: PreflightCounts | null
  preflightRefusal?: PreflightRefusalReason | null
}): SettlementBeneficiaryIndexToolResult {
  const emptySummary: A2ClassificationSummary = input.summary ?? {
    classifications: Object.freeze([]),
    selectedAlreadyExact: Object.freeze([]),
    plannedMissing: Object.freeze([]),
    missingUnapproved: Object.freeze([]),
    exactValidSiblings: Object.freeze([]),
    verification: Object.freeze({
      expected: EXPECTED_POST_APPLY_EXACT_INDEX_COUNT,
      exact: 0,
      missing: EXPECTED_POST_APPLY_EXACT_INDEX_COUNT,
      mismatched: 0,
      unexpectedConflicts: 0,
    }),
  }

  return buildResult({
    status: "REFUSED",
    mode: input.mode,
    scope: input.scope,
    databaseTarget: input.databaseTarget,
    summary: emptySummary,
    preflightCounts: input.preflightCounts ?? null,
    preflightRefusal: input.preflightRefusal ?? null,
    refusalReason: input.reason,
    createdCount: null,
    createIndexCalls: 0,
  })
}

function requiresUniquePreflight(name: string): boolean {
  return (
    name === "uq_seller_settlement_beneficiaries_owner_active" ||
    name === "uq_notifications_event_consumer"
  )
}

function requiresTtlPreflight(name: string): boolean {
  return (
    name === "ttl_unsafe_command_idempotency_purge" ||
    name === "ttl_notifications_purge"
  )
}

function evaluateDefinitionPreflight(
  definitionName: string,
  counts: PreflightCounts
): PreflightRefusalReason | null {
  if (
    requiresUniquePreflight(definitionName) &&
    definitionName === "uq_seller_settlement_beneficiaries_owner_active" &&
    counts.UNIQUE_CONSTRAINT_VIOLATION_GROUPS > 0
  ) {
    return "BENEFICIARY_UNIQUE_VIOLATION"
  }
  if (
    requiresUniquePreflight(definitionName) &&
    definitionName === "uq_notifications_event_consumer" &&
    counts.NOTIFICATION_UNIQUE_CONSTRAINT_VIOLATION_GROUPS > 0
  ) {
    return "NOTIFICATION_UNIQUE_VIOLATION"
  }
  if (requiresTtlPreflight(definitionName)) {
    if (definitionName === "ttl_unsafe_command_idempotency_purge") {
      if (
        counts.A2_V2_UNCERTAIN_ROWS_WITHOUT_DATE_RECONCILE_AFTER > 0 ||
        counts.A2_V2_NON_UNCERTAIN_ROWS_WITH_NON_NULL_RECONCILE_AFTER > 0 ||
        counts.A2_V2_TERMINAL_ROWS_WITHOUT_DATE_PURGE_AFTER > 0 ||
        counts.A2_V2_NONTERMINAL_ROWS_WITH_NON_NULL_PURGE_AFTER > 0
      ) {
        return "IDEMPOTENCY_A2_V2_STATE_VIOLATION"
      }
      if (counts.ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER > 0) {
        return "IDEMPOTENCY_INVALID_PURGE_AFTER"
      }
      if (counts.ROWS_WITH_DUE_VALID_PURGE_AFTER > 0) {
        return "IDEMPOTENCY_DUE_PURGE_AFTER"
      }
    }
    if (definitionName === "ttl_notifications_purge") {
      if (counts.NOTIFICATION_ROWS_WITH_INVALID_NON_NULL_PURGE_AFTER > 0) {
        return "NOTIFICATION_INVALID_PURGE_AFTER"
      }
      if (counts.NOTIFICATION_ROWS_WITH_DUE_VALID_PURGE_AFTER > 0) {
        return "NOTIFICATION_DUE_PURGE_AFTER"
      }
    }
  }
  return null
}

/**
 * Executes a bounded A2 development index proof/bootstrap pass.
 *
 * `dry-run` and `verify` are read-only. `apply` creates only missing manifest
 * indexes from the approved eight-name delta, one `createIndex` call at a time,
 * never drops/replaces an index, and then performs exact readback.
 */
export async function runSettlementBeneficiaryIndexTool(
  input: Readonly<{
    db: Db
    env: SettlementBeneficiaryIndexToolEnv
    mode: SettlementBeneficiaryIndexMode
    scope?: SettlementBeneficiaryIndexScope
    applyAcknowledgement?: string | null
  }>
): Promise<SettlementBeneficiaryIndexToolResult> {
  const scope = input.scope ?? "development-a2"
  const databaseTarget =
    input.env.MONGODB_DB_NAME === DEVELOPMENT_A2_DATABASE_NAME
      ? DEVELOPMENT_A2_DATABASE_NAME
      : "UNRECOGNIZED"

  const envRefusal = validateSettlementBeneficiaryIndexToolEnv(input.env)
  if (envRefusal !== null) {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: envRefusal,
    })
  }

  const acknowledgementRefusal = validateApplyAcknowledgement(
    input.mode,
    input.applyAcknowledgement ?? null
  )
  if (acknowledgementRefusal !== null) {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: acknowledgementRefusal,
    })
  }

  const connectedDbRefusal = validateConnectedDatabaseName(
    input.db.databaseName
  )
  if (connectedDbRefusal !== null) {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: connectedDbRefusal,
    })
  }

  let approved: readonly IndexDefinition[]
  try {
    approved = getSettlementBeneficiaryIndexManifest(scope)
  } catch {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: "INDEX_CONFLICT_OR_UNEXPECTED",
    })
  }

  if (approved.length !== APPROVED_A2_APPLY_INDEX_NAMES.length) {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: "INDEX_CONFLICT_OR_UNEXPECTED",
    })
  }

  let snapshots: readonly CollectionReadSnapshot[]
  try {
    snapshots = await readA2CollectionSnapshots(input.db)
  } catch {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: "DEPENDENCY_UNAVAILABLE",
    })
  }

  let summary: A2ClassificationSummary
  try {
    summary = classifyA2Indexes(snapshots)
  } catch {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: "INDEX_CONFLICT_OR_UNEXPECTED",
    })
  }
  const structuralRefusal = structuralRefusalFromClassification(
    summary,
    snapshots
  )
  if (structuralRefusal !== null) {
    return buildResult({
      status: "REFUSED",
      mode: input.mode,
      scope,
      databaseTarget,
      summary,
      preflightCounts: null,
      preflightRefusal: null,
      refusalReason: structuralRefusal,
      createIndexCalls: 0,
    })
  }

  let preflightCounts: PreflightCounts
  try {
    preflightCounts = await runA2PreflightCounts(input.db)
  } catch {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: "DEPENDENCY_UNAVAILABLE",
    })
  }

  const preflightRefusal = evaluatePreflightRefusal(preflightCounts)
  if (preflightRefusal !== null && input.mode === "apply") {
    return buildResult({
      status: "REFUSED",
      mode: input.mode,
      scope,
      databaseTarget,
      summary,
      preflightCounts,
      preflightRefusal,
      refusalReason: "PREFLIGHT_REFUSED",
      createIndexCalls: 0,
    })
  }

  if (input.mode === "verify") {
    const verified =
      summary.verification.exact === EXPECTED_POST_APPLY_EXACT_INDEX_COUNT &&
      summary.verification.missing === 0 &&
      summary.verification.mismatched === 0 &&
      summary.verification.unexpectedConflicts === 0
    return buildResult({
      status: verified ? "VERIFIED" : "MISMATCH",
      mode: input.mode,
      scope,
      databaseTarget,
      summary,
      preflightCounts,
      preflightRefusal,
      refusalReason: null,
      createIndexCalls: 0,
    })
  }

  if (input.mode === "dry-run") {
    return buildResult({
      status: summary.plannedMissing.length === 0 ? "ALREADY_EXACT" : "PLANNED",
      mode: input.mode,
      scope,
      databaseTarget,
      summary,
      preflightCounts,
      preflightRefusal,
      refusalReason: null,
      createIndexCalls: 0,
    })
  }

  if (summary.plannedMissing.length === 0) {
    return buildResult({
      status: "ALREADY_EXACT",
      mode: input.mode,
      scope,
      databaseTarget,
      summary,
      preflightCounts,
      preflightRefusal,
      refusalReason: null,
      createdCount: 0,
      createIndexCalls: 0,
    })
  }

  const appliedThisRun: string[] = []
  const attemptedUncertain: string[] = []
  let createIndexCalls = 0

  for (const definition of approved) {
    try {
      snapshots = await readA2CollectionSnapshots(input.db)
      summary = classifyA2Indexes(snapshots)
    } catch {
      return buildResult({
        status: appliedThisRun.length > 0 ? "PARTIAL_APPLIED" : "REFUSED",
        mode: input.mode,
        scope,
        databaseTarget,
        summary,
        preflightCounts,
        preflightRefusal,
        refusalReason: "DEPENDENCY_UNAVAILABLE",
        appliedThisRun,
        attemptedUncertain,
        remainingMissing: summary.plannedMissing,
        createdCount: appliedThisRun.length,
        createIndexCalls,
      })
    }

    const currentStructuralRefusal = structuralRefusalFromClassification(
      summary,
      snapshots
    )
    if (currentStructuralRefusal !== null) {
      return buildResult({
        status: "REFUSED",
        mode: input.mode,
        scope,
        databaseTarget,
        summary,
        preflightCounts,
        preflightRefusal,
        refusalReason: currentStructuralRefusal,
        appliedThisRun,
        attemptedUncertain,
        remainingMissing: summary.plannedMissing,
        createdCount: appliedThisRun.length,
        createIndexCalls,
      })
    }

    if (!summary.plannedMissing.includes(definition.name)) {
      continue
    }

    if (
      requiresUniquePreflight(definition.name) ||
      requiresTtlPreflight(definition.name)
    ) {
      try {
        preflightCounts = await rerunDefinitionPreflightCounts(
          input.db,
          definition.name,
          preflightCounts
        )
      } catch {
        return buildResult({
          status: appliedThisRun.length > 0 ? "PARTIAL_APPLIED" : "REFUSED",
          mode: input.mode,
          scope,
          databaseTarget,
          summary,
          preflightCounts,
          preflightRefusal,
          refusalReason: "DEPENDENCY_UNAVAILABLE",
          appliedThisRun,
          attemptedUncertain,
          remainingMissing: summary.plannedMissing,
          createdCount: appliedThisRun.length,
          createIndexCalls,
        })
      }
    }

    const definitionPreflight = evaluateDefinitionPreflight(
      definition.name,
      preflightCounts
    )
    if (definitionPreflight !== null) {
      return buildResult({
        status: "REFUSED",
        mode: input.mode,
        scope,
        databaseTarget,
        summary,
        preflightCounts,
        preflightRefusal: definitionPreflight,
        refusalReason: "PREFLIGHT_REFUSED",
        appliedThisRun,
        attemptedUncertain,
        remainingMissing: summary.plannedMissing,
        createdCount: appliedThisRun.length,
        createIndexCalls,
      })
    }

    let createFailed = false
    createIndexCalls += 1
    try {
      await input.db
        .collection(definition.collection)
        .createIndex(definition.keys, toCreateIndexOptions(definition))
    } catch {
      createFailed = true
    }

    let afterSnapshots: readonly CollectionReadSnapshot[]
    try {
      afterSnapshots = await readA2CollectionSnapshots(input.db)
    } catch {
      return buildResult({
        status: "MUTATION_UNCERTAIN",
        mode: input.mode,
        scope,
        databaseTarget,
        summary,
        preflightCounts,
        preflightRefusal,
        refusalReason: "DEPENDENCY_UNAVAILABLE",
        appliedThisRun,
        attemptedUncertain: Object.freeze([definition.name]),
        remainingMissing: summary.plannedMissing,
        createdCount: null,
        createIndexCalls,
      })
    }

    snapshots = afterSnapshots
    try {
      summary = classifyA2Indexes(snapshots)
    } catch {
      return buildResult({
        status: "MUTATION_UNCERTAIN",
        mode: input.mode,
        scope,
        databaseTarget,
        summary,
        preflightCounts,
        preflightRefusal,
        refusalReason: "INDEX_CONFLICT_OR_UNEXPECTED",
        appliedThisRun,
        attemptedUncertain: Object.freeze([definition.name]),
        remainingMissing: summary.plannedMissing,
        createdCount: null,
        createIndexCalls,
      })
    }
    const createdLive = snapshots
      .find((item) => item.collection === definition.collection)
      ?.indexes.find((item) => item.name === definition.name)

    const createdExact = Boolean(
      createdLive && indexMetadataMatchesManifest(definition, createdLive)
    )
    if (createdExact) {
      appliedThisRun.push(definition.name)
    }

    const afterStructuralRefusal = structuralRefusalFromClassification(
      summary,
      snapshots
    )
    if (afterStructuralRefusal !== null) {
      return buildResult({
        status: "REFUSED",
        mode: input.mode,
        scope,
        databaseTarget,
        summary,
        preflightCounts,
        preflightRefusal,
        refusalReason: afterStructuralRefusal,
        appliedThisRun,
        attemptedUncertain,
        remainingMissing: summary.plannedMissing,
        createdCount: appliedThisRun.length,
        createIndexCalls,
      })
    }

    if (createFailed) {
      return buildResult({
        status: createdExact
          ? "APPLIED_CONFIRMED_BY_READBACK"
          : "CREATE_FAILED",
        mode: input.mode,
        scope,
        databaseTarget,
        summary,
        preflightCounts,
        preflightRefusal,
        refusalReason: null,
        appliedThisRun,
        attemptedUncertain,
        remainingMissing: summary.plannedMissing,
        createdCount: appliedThisRun.length,
        createIndexCalls,
      })
    }

    if (!createdExact) {
      return buildResult({
        status: "MISMATCH",
        mode: input.mode,
        scope,
        databaseTarget,
        summary,
        preflightCounts,
        preflightRefusal,
        refusalReason: null,
        appliedThisRun,
        attemptedUncertain,
        remainingMissing: summary.plannedMissing,
        createdCount: appliedThisRun.length,
        createIndexCalls,
      })
    }
  }

  let finalSummary: A2ClassificationSummary
  try {
    snapshots = await readA2CollectionSnapshots(input.db)
    finalSummary = classifyA2Indexes(snapshots)
  } catch {
    return buildResult({
      status: "POST_APPLY_VERIFY_FAILED",
      mode: input.mode,
      scope,
      databaseTarget,
      summary,
      preflightCounts,
      preflightRefusal,
      refusalReason: "DEPENDENCY_UNAVAILABLE",
      appliedThisRun,
      attemptedUncertain,
      remainingMissing: summary.plannedMissing,
      createdCount: appliedThisRun.length,
      createIndexCalls,
    })
  }

  const finalStructuralRefusal = structuralRefusalFromClassification(
    finalSummary,
    snapshots
  )
  if (finalStructuralRefusal !== null) {
    return buildResult({
      status: "REFUSED",
      mode: input.mode,
      scope,
      databaseTarget,
      summary: finalSummary,
      preflightCounts,
      preflightRefusal,
      refusalReason: finalStructuralRefusal,
      appliedThisRun,
      attemptedUncertain,
      remainingMissing: finalSummary.plannedMissing,
      createdCount: appliedThisRun.length,
      createIndexCalls,
    })
  }

  const remainingMissing = APPROVED_A2_APPLY_INDEX_NAMES.filter((name) =>
    finalSummary.classifications.some(
      (item) =>
        item.name === name &&
        (item.classification === "EXPECTED_A2_MISSING_APPROVED" ||
          item.classification === "EXPECTED_A2_MISSING_UNAPPROVED")
    )
  )

  const fullyExact =
    finalSummary.verification.exact === EXPECTED_POST_APPLY_EXACT_INDEX_COUNT &&
    finalSummary.verification.missing === 0 &&
    finalSummary.verification.mismatched === 0 &&
    finalSummary.verification.unexpectedConflicts === 0

  const status: SettlementBeneficiaryIndexStatus = fullyExact
    ? "APPLIED"
    : appliedThisRun.length > 0
      ? "PARTIAL_APPLIED"
      : "MISMATCH"

  return buildResult({
    status,
    mode: input.mode,
    scope,
    databaseTarget,
    summary: finalSummary,
    preflightCounts,
    preflightRefusal,
    refusalReason: null,
    appliedThisRun,
    attemptedUncertain,
    remainingMissing,
    createdCount: appliedThisRun.length,
    createIndexCalls,
  })
}

/** Nonzero means the operator must stop or investigate. */
export function settlementBeneficiaryIndexExitCode(
  result: SettlementBeneficiaryIndexToolResult
): 0 | 1 {
  return result.status === "REFUSED" ||
    result.status === "MISMATCH" ||
    result.status === "MUTATION_UNCERTAIN" ||
    result.status === "PARTIAL_APPLIED" ||
    result.status === "APPLIED_CONFIRMED_BY_READBACK" ||
    result.status === "CREATE_FAILED" ||
    result.status === "POST_APPLY_VERIFY_FAILED"
    ? 1
    : 0
}
