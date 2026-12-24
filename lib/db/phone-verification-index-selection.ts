import "server-only"

import type { Db, IndexDescription } from "mongodb"

import type { CollectionName } from "@/lib/db/collection-names"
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
 * Phone-verification index bootstrap is restricted to the two bounded P1
 * collections and the exact canonical manifest selection for each scope.
 */
export const PHONE_VERIFICATION_CHALLENGE_INDEX_COLLECTION =
  "phone_verification_challenges" as const satisfies CollectionName
export const PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION =
  "phone_verification_evidence" as const satisfies CollectionName

const DEVELOPMENT_DATABASE_NAME = "jnbk_v2_dev"

export type PhoneVerificationIndexScope = "challenges" | "evidence"
export type PhoneVerificationIndexMode = "dry-run" | "apply" | "verify"

export type PhoneVerificationIndexToolEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
}>

export type PhoneVerificationIndexRefusal =
  | "APP_ENV_NOT_DEVELOPMENT"
  | "DATABASE_NOT_JNBK_V2_DEV"
  | "MONGO_TARGET_POLICY_REJECTED"
  | "INDEX_CONFLICT_OR_UNEXPECTED"
  | "DEPENDENCY_UNAVAILABLE"

export type PhoneVerificationIndexStatus =
  | "ALREADY_EXACT"
  | "PLANNED"
  | "APPLIED"
  | "VERIFIED"
  | "MISMATCH"
  | "MUTATION_UNCERTAIN"
  | "REFUSED"

export type PhoneVerificationIndexConflict = Readonly<{
  name: string
  reason: string
}>

export type PhoneVerificationIndexToolResult = Readonly<{
  status: PhoneVerificationIndexStatus
  mode: PhoneVerificationIndexMode
  scope: PhoneVerificationIndexScope
  databaseTarget: string
  collection:
    | typeof PHONE_VERIFICATION_CHALLENGE_INDEX_COLLECTION
    | typeof PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION
  collectionBefore: "EXISTS" | "ABSENT" | "NOT_PROVEN"
  requestedCount: number
  satisfied: readonly string[]
  missing: readonly string[]
  conflicting: readonly PhoneVerificationIndexConflict[]
  unexpected: readonly string[]
  createdCount: number | null
  exactAfterCount: number | null
  refusalReason: PhoneVerificationIndexRefusal | null
  documentMutationPerformed: false
  indexDeletionPerformed: false
  createIndexesExecutions: 0 | 1
}>

function selectCollectionIndexes(
  manifest: readonly IndexDefinition[],
  collection: CollectionName
): readonly IndexDefinition[] {
  return Object.freeze(
    manifest.filter(
      (definition) =>
        definition.collection === collection &&
        definition.reservedInactive !== true
    )
  )
}

/** The complete challenge manifest selection that P1 may inspect or apply. */
export function selectPhoneVerificationChallengeIndexes(
  manifest: readonly IndexDefinition[]
): readonly IndexDefinition[] {
  return selectCollectionIndexes(
    manifest,
    PHONE_VERIFICATION_CHALLENGE_INDEX_COLLECTION
  )
}

/** The complete evidence manifest selection that P1 may inspect or apply. */
export function selectPhoneVerificationEvidenceIndexes(
  manifest: readonly IndexDefinition[]
): readonly IndexDefinition[] {
  return selectCollectionIndexes(
    manifest,
    PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION
  )
}

export function getPhoneVerificationIndexManifest(
  scope: PhoneVerificationIndexScope
): readonly IndexDefinition[] {
  return scope === "challenges"
    ? selectPhoneVerificationChallengeIndexes(INDEX_MANIFEST)
    : selectPhoneVerificationEvidenceIndexes(INDEX_MANIFEST)
}

/**
 * Apply and read-only modes use the same bounded development target policy.
 * This deliberately prevents a harmless-looking dry run from becoming a
 * production inventory tool.
 */
export function validatePhoneVerificationIndexToolEnv(
  env: PhoneVerificationIndexToolEnv
): PhoneVerificationIndexRefusal | null {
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
          partialFilterExpression:
            entry.partialFilterExpression as Readonly<Record<string, unknown>>,
        }),
    ...(entry.collation === undefined
      ? {}
      : { collation: entry.collation as Readonly<Record<string, unknown>> }),
    ...(typeof entry.hidden === "boolean" ? { hidden: entry.hidden } : {}),
  })
}

async function readCollectionIndexes(
  db: Db,
  collection: PhoneVerificationIndexToolResult["collection"]
): Promise<
  Readonly<{
    collectionStatus: "EXISTS" | "ABSENT"
    indexes: readonly ExistingIndexMetadata[]
  }>
> {
  const collections = await db
    .listCollections({ name: collection }, { nameOnly: true })
    .toArray()
  if (collections.length === 0) {
    return Object.freeze({
      collectionStatus: "ABSENT",
      indexes: Object.freeze([]),
    })
  }

  const raw = await db.collection(collection).listIndexes().toArray()
  return Object.freeze({
    collectionStatus: "EXISTS",
    indexes: Object.freeze(
      raw
        .map((entry) => readExistingIndex(entry as Record<string, unknown>))
        .filter((entry): entry is ExistingIndexMetadata => entry !== null)
    ),
  })
}

function namesWithStatus(
  items: readonly IndexPlanItem[],
  status: IndexPlanItem["status"]
): readonly string[] {
  return Object.freeze(
    items.filter((item) => item.status === status).map((item) => item.name)
  )
}

function collectionForScope(
  scope: PhoneVerificationIndexScope
): PhoneVerificationIndexToolResult["collection"] {
  return scope === "challenges"
    ? PHONE_VERIFICATION_CHALLENGE_INDEX_COLLECTION
    : PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION
}

function refused(input: {
  mode: PhoneVerificationIndexMode
  scope: PhoneVerificationIndexScope
  databaseTarget: string
  reason: PhoneVerificationIndexRefusal
}): PhoneVerificationIndexToolResult {
  return Object.freeze({
    status: "REFUSED",
    mode: input.mode,
    scope: input.scope,
    databaseTarget: input.databaseTarget,
    collection: collectionForScope(input.scope),
    collectionBefore: "NOT_PROVEN",
    requestedCount: getPhoneVerificationIndexManifest(input.scope).length,
    satisfied: Object.freeze([]),
    missing: Object.freeze([]),
    conflicting: Object.freeze([]),
    unexpected: Object.freeze([]),
    createdCount: null,
    exactAfterCount: null,
    refusalReason: input.reason,
    documentMutationPerformed: false,
    indexDeletionPerformed: false,
    createIndexesExecutions: 0,
  })
}

function conflictsFrom(items: readonly IndexPlanItem[]) {
  return Object.freeze(
    items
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
}

/**
 * Executes a bounded index proof/bootstrap pass.
 *
 * `dry-run` and `verify` are read-only for both scopes. `apply` creates only
 * missing manifest indexes for the explicitly selected scope in one batch,
 * never drops/replaces an index, and then performs an exact readback.
 */
export async function runPhoneVerificationIndexTool(
  input: Readonly<{
    db: Db
    env: PhoneVerificationIndexToolEnv
    mode: PhoneVerificationIndexMode
    scope?: PhoneVerificationIndexScope
  }>
): Promise<PhoneVerificationIndexToolResult> {
  const scope = input.scope ?? "challenges"
  const databaseTarget = input.env.MONGODB_DB_NAME ?? "UNKNOWN"
  const collection = collectionForScope(scope)
  const desired = getPhoneVerificationIndexManifest(scope)

  const envRefusal = validatePhoneVerificationIndexToolEnv(input.env)
  if (envRefusal !== null) {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: envRefusal,
    })
  }
  let live
  try {
    live = await readCollectionIndexes(input.db, collection)
  } catch {
    return refused({
      mode: input.mode,
      scope,
      databaseTarget,
      reason: "DEPENDENCY_UNAVAILABLE",
    })
  }

  const plan = planIndexes(desired, live.indexes)
  const satisfied = namesWithStatus(plan.items, "satisfied")
  const missing = namesWithStatus(plan.items, "missing")
  const conflicting = conflictsFrom(plan.items)
  const unexpected = namesWithStatus(plan.items, "unexpected")

  const base = Object.freeze({
    mode: input.mode,
    scope,
    databaseTarget,
    collection,
    collectionBefore: live.collectionStatus,
    requestedCount: desired.length,
    satisfied,
    missing,
    conflicting,
    unexpected,
    documentMutationPerformed: false as const,
    indexDeletionPerformed: false as const,
  })

  // Exactness is a precondition to apply. Same-name differences are never
  // replaced and unexpected indexes are reported for manual review.
  if (conflicting.length > 0 || unexpected.length > 0) {
    return Object.freeze({
      ...base,
      status: "REFUSED",
      createdCount: null,
      exactAfterCount: null,
      refusalReason: "INDEX_CONFLICT_OR_UNEXPECTED",
      createIndexesExecutions: 0,
    })
  }

  if (input.mode !== "apply") {
    return Object.freeze({
      ...base,
      status:
        missing.length === 0
          ? input.mode === "verify"
            ? "VERIFIED"
            : "ALREADY_EXACT"
          : input.mode === "verify"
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

  const missingNames = new Set(missing)
  const descriptions = desired
    .filter((definition) => missingNames.has(definition.name))
    .map(toMongoIndexDescription)

  let createFailed = false
  try {
    await input.db.collection(collection).createIndexes(descriptions)
  } catch {
    createFailed = true
  }

  let after
  try {
    after = await readCollectionIndexes(input.db, collection)
  } catch {
    return Object.freeze({
      ...base,
      status: "MUTATION_UNCERTAIN",
      createdCount: null,
      exactAfterCount: null,
      refusalReason: "DEPENDENCY_UNAVAILABLE",
      createIndexesExecutions: 1,
    })
  }

  const afterPlan = planIndexes(desired, after.indexes)
  const afterSatisfied = namesWithStatus(afterPlan.items, "satisfied")
  const afterMissing = namesWithStatus(afterPlan.items, "missing")
  const afterConflicting = conflictsFrom(afterPlan.items)
  const afterUnexpected = namesWithStatus(afterPlan.items, "unexpected")
  const exact =
    afterMissing.length === 0 &&
    afterConflicting.length === 0 &&
    afterUnexpected.length === 0

  return Object.freeze({
    ...base,
    status: exact
      ? "APPLIED"
      : createFailed
        ? "MUTATION_UNCERTAIN"
        : "MISMATCH",
    createdCount: createFailed ? null : descriptions.length,
    exactAfterCount: afterSatisfied.length,
    refusalReason:
      exact || !createFailed ? null : "DEPENDENCY_UNAVAILABLE",
    createIndexesExecutions: 1,
  })
}

/** Nonzero means the operator must stop or investigate. */
export function phoneVerificationIndexExitCode(
  result: PhoneVerificationIndexToolResult
): 0 | 1 {
  return result.status === "REFUSED" ||
    result.status === "MISMATCH" ||
    result.status === "MUTATION_UNCERTAIN"
    ? 1
    : 0
}
