import "server-only"

import type { Db, IndexDescription } from "mongodb"

import {
  INDEX_MANIFEST,
  type IndexDefinition,
} from "@/lib/db/index-manifest"
import {
  planIndexes,
  type ExistingIndexMetadata,
  type IndexPlanItem,
} from "@/lib/db/index-planner"
import { validateMongoUriPolicy } from "@/lib/db/mongo-uri-policy"

/**
 * Manifest-driven index bootstrap for the `services` collection.
 *
 * The owner Service list pins its query with
 * `.hint("ix_services_owner_draft_updated")`, so the index is a hard runtime
 * prerequisite rather than an optimisation. This tool creates only the
 * manifest indexes that are missing, and only for `services`.
 *
 * It never drops an index, never rebuilds one that already matches, never
 * touches another collection, and never writes a document. A same-name index
 * whose key or options differ from the manifest is refused for manual review
 * rather than silently replaced.
 */

export const SERVICE_GIG_INDEX_COLLECTION = "services" as const

const DEVELOPMENT_DATABASE_NAME = "jnbk_v2_dev"

export type ServiceGigIndexMode = "dry-run" | "apply" | "verify"

export type ServiceGigIndexBootstrapEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
}>

export type ServiceGigIndexRefusal =
  | "APP_ENV_NOT_DEVELOPMENT"
  | "DATABASE_NOT_JNBK_V2_DEV"
  | "MONGO_TARGET_POLICY_REJECTED"
  | "INDEX_NAME_CONFLICT"
  | "DEPENDENCY_UNAVAILABLE"

export type ServiceGigIndexStatus =
  | "ALREADY_EXACT"
  | "PLANNED"
  | "APPLIED"
  | "VERIFIED"
  | "MISMATCH"
  | "REFUSED"

export type ServiceGigIndexConflict = Readonly<{
  name: string
  reason: string
}>

export type ServiceGigIndexBootstrapResult = Readonly<{
  status: ServiceGigIndexStatus
  mode: ServiceGigIndexMode
  databaseTarget: string
  collection: typeof SERVICE_GIG_INDEX_COLLECTION
  collectionBefore: "EXISTS" | "ABSENT"
  requestedCount: number
  satisfied: readonly string[]
  missing: readonly string[]
  conflicting: readonly ServiceGigIndexConflict[]
  unexpected: readonly string[]
  createdCount: number | null
  exactAfterCount: number | null
  refusalReason: ServiceGigIndexRefusal | null
  documentMutationPerformed: false
  indexDeletionPerformed: false
  createIndexesExecutions: 0 | 1
}>

/** Exactly the manifest entries that own the `services` collection. */
export function getServiceGigRequiredIndexManifest(): readonly IndexDefinition[] {
  return Object.freeze(
    INDEX_MANIFEST.filter(
      (definition) =>
        definition.collection === SERVICE_GIG_INDEX_COLLECTION &&
        definition.reservedInactive !== true
    )
  )
}

/**
 * Refuses any target that is not the development database. Apply and the
 * read-only modes share one policy so a dry run can never be pointed at a
 * database the apply would refuse.
 */
export function validateServiceGigIndexBootstrapEnv(
  env: ServiceGigIndexBootstrapEnv
): ServiceGigIndexRefusal | null {
  if (env.APP_ENV !== "development") return "APP_ENV_NOT_DEVELOPMENT"
  if (env.MONGODB_DB_NAME !== DEVELOPMENT_DATABASE_NAME) {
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

function toMongoIndexDescription(
  definition: IndexDefinition
): IndexDescription {
  return {
    name: definition.name,
    key: new Map(Object.entries(definition.keys)),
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

function readExistingIndex(entry: Readonly<Record<string, unknown>>):
  | ExistingIndexMetadata
  | null {
  const name = entry.name
  const key = entry.key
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
          partialFilterExpression:
            entry.partialFilterExpression as Readonly<Record<string, unknown>>,
        }),
    ...(entry.collation === undefined
      ? {}
      : { collation: entry.collation as Readonly<Record<string, unknown>> }),
    ...(typeof entry.hidden === "boolean" ? { hidden: entry.hidden } : {}),
  })
}

/**
 * Reads the live indexes of `services`. A missing collection is a normal
 * pre-bootstrap state, not a failure.
 */
export async function readServiceGigIndexes(
  db: Db
): Promise<
  Readonly<{
    collectionStatus: "EXISTS" | "ABSENT"
    indexes: readonly ExistingIndexMetadata[]
  }>
> {
  const collections = await db
    .listCollections({ name: SERVICE_GIG_INDEX_COLLECTION }, { nameOnly: true })
    .toArray()
  if (collections.length === 0) {
    return Object.freeze({ collectionStatus: "ABSENT", indexes: Object.freeze([]) })
  }

  const raw = await db
    .collection(SERVICE_GIG_INDEX_COLLECTION)
    .listIndexes()
    .toArray()
  const indexes = raw
    .map((entry) => readExistingIndex(entry as Record<string, unknown>))
    .filter((entry): entry is ExistingIndexMetadata => entry !== null)

  return Object.freeze({ collectionStatus: "EXISTS", indexes: Object.freeze(indexes) })
}

function namesWithStatus(
  items: readonly IndexPlanItem[],
  status: IndexPlanItem["status"]
): readonly string[] {
  return Object.freeze(
    items.filter((item) => item.status === status).map((item) => item.name)
  )
}

function refused(
  mode: ServiceGigIndexMode,
  databaseTarget: string,
  reason: ServiceGigIndexRefusal
): ServiceGigIndexBootstrapResult {
  return Object.freeze({
    status: "REFUSED",
    mode,
    databaseTarget,
    collection: SERVICE_GIG_INDEX_COLLECTION,
    collectionBefore: "ABSENT",
    requestedCount: getServiceGigRequiredIndexManifest().length,
    satisfied: Object.freeze([]),
    missing: Object.freeze([]),
    conflicting: Object.freeze([]),
    unexpected: Object.freeze([]),
    createdCount: null,
    exactAfterCount: null,
    refusalReason: reason,
    documentMutationPerformed: false,
    indexDeletionPerformed: false,
    createIndexesExecutions: 0,
  })
}

/**
 * Runs one bootstrap pass.
 *
 * `dry-run` and `verify` never write. `apply` creates only the manifest
 * indexes reported missing, in a single `createIndexes` execution, and then
 * re-reads the live indexes to prove the result.
 */
export async function runServiceGigIndexBootstrap(
  input: Readonly<{
    db: Db
    env: ServiceGigIndexBootstrapEnv
    mode: ServiceGigIndexMode
  }>
): Promise<ServiceGigIndexBootstrapResult> {
  const { db, env, mode } = input
  const databaseTarget = env.MONGODB_DB_NAME ?? "UNKNOWN"

  const envRefusal = validateServiceGigIndexBootstrapEnv(env)
  if (envRefusal !== null) return refused(mode, databaseTarget, envRefusal)

  const desired = getServiceGigRequiredIndexManifest()

  let live
  try {
    live = await readServiceGigIndexes(db)
  } catch {
    return refused(mode, databaseTarget, "DEPENDENCY_UNAVAILABLE")
  }

  const plan = planIndexes(desired, live.indexes)
  const satisfied = namesWithStatus(plan.items, "satisfied")
  const missing = namesWithStatus(plan.items, "missing")
  const unexpected = namesWithStatus(plan.items, "unexpected")
  const conflicting = Object.freeze(
    plan.items
      .filter(
        (item) =>
          item.status === "different" ||
          item.status === "unsafe-change-requires-review"
      )
      .map((item) =>
        Object.freeze({
          name: item.name,
          reason: item.reason ?? "Index differs from the manifest",
        })
      )
  )

  // Explicitly typed so the collection keeps its literal type instead of
  // widening to string when spread into each result.
  const base: Pick<
    ServiceGigIndexBootstrapResult,
    | "mode"
    | "databaseTarget"
    | "collection"
    | "collectionBefore"
    | "requestedCount"
    | "satisfied"
    | "missing"
    | "conflicting"
    | "unexpected"
    | "documentMutationPerformed"
    | "indexDeletionPerformed"
  > = {
    mode,
    databaseTarget,
    collection: SERVICE_GIG_INDEX_COLLECTION,
    collectionBefore: live.collectionStatus,
    requestedCount: desired.length,
    satisfied,
    missing,
    conflicting,
    unexpected,
    documentMutationPerformed: false,
    indexDeletionPerformed: false,
  }

  // A same-name index that does not match the manifest is never replaced.
  if (conflicting.length > 0) {
    return Object.freeze({
      ...base,
      status: "REFUSED",
      createdCount: null,
      exactAfterCount: null,
      refusalReason: "INDEX_NAME_CONFLICT",
      createIndexesExecutions: 0,
    })
  }

  if (mode !== "apply") {
    return Object.freeze({
      ...base,
      status:
        missing.length === 0
          ? mode === "verify"
            ? "VERIFIED"
            : "ALREADY_EXACT"
          : mode === "verify"
            ? "MISMATCH"
            : "PLANNED",
      createdCount: null,
      exactAfterCount: satisfied.length,
      refusalReason: null,
      createIndexesExecutions: 0,
    })
  }

  if (missing.length === 0) {
    return Object.freeze({
      ...base,
      status: "ALREADY_EXACT",
      createdCount: 0,
      exactAfterCount: satisfied.length,
      refusalReason: null,
      createIndexesExecutions: 0,
    })
  }

  const missingSet = new Set(missing)
  const descriptions = desired
    .filter((definition) => missingSet.has(definition.name))
    .map(toMongoIndexDescription)

  try {
    await db
      .collection(SERVICE_GIG_INDEX_COLLECTION)
      .createIndexes(descriptions)
  } catch {
    return Object.freeze({
      ...base,
      status: "REFUSED",
      createdCount: null,
      exactAfterCount: null,
      refusalReason: "DEPENDENCY_UNAVAILABLE",
      createIndexesExecutions: 1,
    })
  }

  let after
  try {
    after = await readServiceGigIndexes(db)
  } catch {
    return Object.freeze({
      ...base,
      status: "MISMATCH",
      createdCount: descriptions.length,
      exactAfterCount: null,
      refusalReason: "DEPENDENCY_UNAVAILABLE",
      createIndexesExecutions: 1,
    })
  }

  const afterPlan = planIndexes(desired, after.indexes)
  const afterSatisfied = namesWithStatus(afterPlan.items, "satisfied")
  const afterMissing = namesWithStatus(afterPlan.items, "missing")

  return Object.freeze({
    ...base,
    status: afterMissing.length === 0 ? "APPLIED" : "MISMATCH",
    createdCount: descriptions.length,
    exactAfterCount: afterSatisfied.length,
    refusalReason: null,
    createIndexesExecutions: 1,
  })
}

/** Process exit code: nonzero for any state a caller must act on. */
export function serviceGigIndexExitCode(
  result: ServiceGigIndexBootstrapResult
): 0 | 1 {
  return result.status === "REFUSED" || result.status === "MISMATCH" ? 1 : 0
}
