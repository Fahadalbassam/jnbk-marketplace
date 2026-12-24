import "server-only"

import type { Db, IndexDescription } from "mongodb"

import { validateMongoUriPolicy } from "@/lib/db/mongo-uri-policy"
import {
  evaluateOperationalAddressDecisionCase,
  getOperationalAddressRequiredIndexManifest,
  readOperationalAddressDatabaseActivationProof,
  type OperationalAddressDatabaseActivationProof,
} from "@/lib/db/operational-address-activation-proof"
import type { IndexDefinition } from "@/lib/db/index-manifest"

export const OPERATIONAL_ADDRESS_INDEX_BOOTSTRAP_ZERO_COUNTERS = Object.freeze([
  "TOTAL_V1",
  "TOTAL_V2",
  "CORRUPT_ROWS",
  "DUPLICATE_DEFAULT_GROUPS",
  "ZERO_DEFAULT_ACTIVE_GROUPS",
] as const)

export type OperationalAddressIndexBootstrapEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
}>

export type OperationalAddressIndexBootstrapRefusal =
  | "APP_ENV_NOT_DEVELOPMENT"
  | "DATABASE_NOT_JNBK_V2_DEV"
  | "MONGO_TARGET_POLICY_REJECTED"
  | "INVENTORY_NOT_CASE_A"
  | "INVENTORY_COUNTER_NOT_ZERO"
  | "REQUIRED_INDEX_MISMATCHED"
  | "UNEXPECTED_ADDRESS_INDEX_PRESENT"

export type OperationalAddressIndexBootstrapResult = Readonly<{
  status:
    | "APPLIED"
    | "ALREADY_EXACT"
    | "REFUSED"
    | "POST_APPLY_MISMATCH"
    | "MUTATION_UNCERTAIN"
  requestedCount: number
  createdCount: number | null
  alreadyExactCount: number
  refusalReason: OperationalAddressIndexBootstrapRefusal | null
  collectionBefore: "EXISTS" | "ABSENT" | "NOT_PROVEN"
  collectionAfter: "EXISTS" | "ABSENT" | "NOT_PROVEN"
  exactAfterCount: number | null
  postApplyProof: OperationalAddressDatabaseActivationProof | null
  documentMutationPerformed: false
  indexDeletionPerformed: false
  createIndexesExecutions: 0 | 1
}>

export function validateOperationalAddressIndexBootstrapEnv(
  env: OperationalAddressIndexBootstrapEnv
): OperationalAddressIndexBootstrapRefusal | null {
  if (env.APP_ENV !== "development") return "APP_ENV_NOT_DEVELOPMENT"
  if (env.MONGODB_DB_NAME !== "jnbk_v2_dev") {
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

function preflightRefusal(
  proof: OperationalAddressDatabaseActivationProof
): OperationalAddressIndexBootstrapRefusal | null {
  if (
    evaluateOperationalAddressDecisionCase(proof.inventory) !==
    "CASE_A_NO_LEGACY_DATA"
  ) {
    return "INVENTORY_NOT_CASE_A"
  }
  if (
    OPERATIONAL_ADDRESS_INDEX_BOOTSTRAP_ZERO_COUNTERS.some(
      (counter) => proof.inventory.counters[counter] !== 0
    )
  ) {
    return "INVENTORY_COUNTER_NOT_ZERO"
  }
  if (proof.indexes.items.some((item) => item.status === "MISMATCH")) {
    return "REQUIRED_INDEX_MISMATCHED"
  }
  if (proof.indexes.unexpectedAddressIndexes !== "NONE") {
    return "UNEXPECTED_ADDRESS_INDEX_PRESENT"
  }
  return null
}

function exactIndexCount(
  proof: OperationalAddressDatabaseActivationProof
): number {
  return proof.indexes.items.filter((item) => item.status === "EXACT").length
}

async function safeReadback(
  db: Db
): Promise<OperationalAddressDatabaseActivationProof | null> {
  try {
    return await readOperationalAddressDatabaseActivationProof(db)
  } catch {
    return null
  }
}

export async function applyOperationalAddressIndexes(input: {
  db: Db
  env: OperationalAddressIndexBootstrapEnv
}): Promise<OperationalAddressIndexBootstrapResult> {
  const manifest = getOperationalAddressRequiredIndexManifest()
  const envRefusal = validateOperationalAddressIndexBootstrapEnv(input.env)
  if (envRefusal) {
    return Object.freeze({
      status: "REFUSED",
      requestedCount: manifest.length,
      createdCount: 0,
      alreadyExactCount: 0,
      refusalReason: envRefusal,
      collectionBefore: "NOT_PROVEN",
      collectionAfter: "NOT_PROVEN",
      exactAfterCount: null,
      postApplyProof: null,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 0,
    })
  }

  const before = await readOperationalAddressDatabaseActivationProof(input.db)
  const alreadyExactCount = exactIndexCount(before)
  const proofRefusal = preflightRefusal(before)
  if (proofRefusal) {
    return Object.freeze({
      status: "REFUSED",
      requestedCount: manifest.length,
      createdCount: 0,
      alreadyExactCount,
      refusalReason: proofRefusal,
      collectionBefore: before.collectionStatus,
      collectionAfter: before.collectionStatus,
      exactAfterCount: alreadyExactCount,
      postApplyProof: before,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 0,
    })
  }

  const missingNames = new Set<string>(
    before.indexes.items
      .filter((item) => item.status === "MISSING")
      .map((item) => item.name)
  )
  const missing = manifest.filter((definition) =>
    missingNames.has(definition.name)
  )
  if (missing.length === 0) {
    return Object.freeze({
      status: "ALREADY_EXACT",
      requestedCount: manifest.length,
      createdCount: 0,
      alreadyExactCount,
      refusalReason: null,
      collectionBefore: before.collectionStatus,
      collectionAfter: before.collectionStatus,
      exactAfterCount: alreadyExactCount,
      postApplyProof: before,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 0,
    })
  }

  try {
    await input.db
      .collection("addresses")
      .createIndexes(missing.map(toMongoIndexDescription))
  } catch {
    const readback = await safeReadback(input.db)
    return Object.freeze({
      status: "MUTATION_UNCERTAIN",
      requestedCount: manifest.length,
      createdCount: null,
      alreadyExactCount,
      refusalReason: null,
      collectionBefore: before.collectionStatus,
      collectionAfter: readback?.collectionStatus ?? "NOT_PROVEN",
      exactAfterCount: readback ? exactIndexCount(readback) : null,
      postApplyProof: readback,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 1,
    })
  }

  const after = await safeReadback(input.db)
  if (
    !after ||
    after.indexes.status !== "EXACT" ||
    preflightRefusal(after) !== null
  ) {
    return Object.freeze({
      status: "POST_APPLY_MISMATCH",
      requestedCount: manifest.length,
      createdCount: missing.length,
      alreadyExactCount,
      refusalReason: null,
      collectionBefore: before.collectionStatus,
      collectionAfter: after?.collectionStatus ?? "NOT_PROVEN",
      exactAfterCount: after ? exactIndexCount(after) : null,
      postApplyProof: after,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 1,
    })
  }

  return Object.freeze({
    status: "APPLIED",
    requestedCount: manifest.length,
    createdCount: missing.length,
    alreadyExactCount,
    refusalReason: null,
    collectionBefore: before.collectionStatus,
    collectionAfter: after.collectionStatus,
    exactAfterCount: exactIndexCount(after),
    postApplyProof: after,
    documentMutationPerformed: false,
    indexDeletionPerformed: false,
    createIndexesExecutions: 1,
  })
}
