import "server-only"

import type { Db, IndexDescription } from "mongodb"

import {
  readOperationalAddressDatabaseActivationProof,
  type OperationalAddressDatabaseActivationProof,
  type OperationalAddressRuntimeIndexMetadata,
} from "@/lib/db/operational-address-activation-proof"
import { INDEX_MANIFEST, type IndexDefinition } from "@/lib/db/index-manifest"
import { validateMongoUriPolicy } from "@/lib/db/mongo-uri-policy"

export type OtoAddressBindingIndexBootstrapEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
}>

export type OtoAddressBindingIndexStatus = "EXACT" | "MISSING" | "MISMATCH"

type OtoAddressBindingRuntimeIndexMetadata =
  OperationalAddressRuntimeIndexMetadata &
    Readonly<{ expireAfterSeconds?: number }>

export type OtoAddressBindingIndexProof = Readonly<{
  collectionStatus: "EXISTS" | "ABSENT"
  documentCount: number
  requestedCount: number
  exactCount: number
  unexpectedIndexes: "NONE" | "PRESENT"
  items: readonly Readonly<{
    name: string
    status: OtoAddressBindingIndexStatus
  }>[]
  databaseMutationPerformed: false
}>

export type OtoAddressBindingIndexBootstrapRefusal =
  | "APP_ENV_NOT_DEVELOPMENT"
  | "DATABASE_NOT_JNBK_V2_DEV"
  | "MONGO_TARGET_POLICY_REJECTED"
  | "MAIN_ADDRESS_INVENTORY_NOT_EMPTY"
  | "MAIN_ADDRESS_INDEXES_NOT_EXACT"
  | "BINDING_DOCUMENTS_PRESENT"
  | "REQUIRED_BINDING_INDEX_MISMATCHED"
  | "UNEXPECTED_BINDING_INDEX_PRESENT"

export type OtoAddressBindingIndexBootstrapResult = Readonly<{
  status:
    | "APPLIED"
    | "ALREADY_EXACT"
    | "REFUSED"
    | "POST_APPLY_MISMATCH"
    | "MUTATION_UNCERTAIN"
  requestedCount: number
  createdCount: number | null
  alreadyExactCount: number
  refusalReason: OtoAddressBindingIndexBootstrapRefusal | null
  mainAddressProof: OperationalAddressDatabaseActivationProof | null
  bindingBefore: OtoAddressBindingIndexProof | null
  bindingAfter: OtoAddressBindingIndexProof | null
  documentMutationPerformed: false
  indexDeletionPerformed: false
  createIndexesExecutions: 0 | 1
}>

export function getOtoAddressBindingRequiredIndexManifest(): readonly IndexDefinition[] {
  return Object.freeze(
    INDEX_MANIFEST.filter(
      (definition) => definition.collection === "address_provider_bindings"
    )
  )
}

export function validateOtoAddressBindingIndexBootstrapEnv(
  env: OtoAddressBindingIndexBootstrapEnv
): OtoAddressBindingIndexBootstrapRefusal | null {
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

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(",")}]`
  }
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`)
    .join(",")}}`
}

function serializeExactKeys(keys: Readonly<Record<string, number>>): string {
  return `{${Object.entries(keys)
    .map(([key, value]) => `${JSON.stringify(key)}:${value}`)
    .join(",")}}`
}

function indexStatus(
  definition: IndexDefinition,
  runtime: readonly OtoAddressBindingRuntimeIndexMetadata[]
): OtoAddressBindingIndexStatus {
  const found = runtime.filter((item) => item.name === definition.name)
  if (found.length === 0) return "MISSING"
  if (found.length !== 1) return "MISMATCH"
  const current = found[0]!
  return serializeExactKeys(definition.keys) ===
    serializeExactKeys(current.keys) &&
    Boolean(definition.unique) === Boolean(current.unique) &&
    Boolean(definition.sparse) === Boolean(current.sparse) &&
    (definition.expireAfterSeconds ?? null) ===
      (current.expireAfterSeconds ?? null) &&
    stableSerialize(definition.partialFilterExpression ?? null) ===
      stableSerialize(current.partialFilterExpression ?? null) &&
    stableSerialize(current.collation ?? null) === stableSerialize(null)
    ? "EXACT"
    : "MISMATCH"
}

async function readRuntimeIndexes(
  db: Db
): Promise<readonly OtoAddressBindingRuntimeIndexMetadata[]> {
  const indexes = await db
    .collection("address_provider_bindings")
    .listIndexes()
    .toArray()
  return indexes
    .filter((item): item is typeof item & { name: string } =>
      Boolean(item.name)
    )
    .map((item) =>
      Object.freeze({
        name: item.name,
        keys: item.key as Readonly<Record<string, number>>,
        unique: item.unique,
        partialFilterExpression: item.partialFilterExpression as
          Readonly<Record<string, unknown>> | undefined,
        collation: item.collation as
          Readonly<Record<string, unknown>> | undefined,
        sparse: item.sparse,
        expireAfterSeconds: item.expireAfterSeconds,
      })
    )
}

export async function readOtoAddressBindingIndexProof(
  db: Db
): Promise<OtoAddressBindingIndexProof> {
  const manifest = getOtoAddressBindingRequiredIndexManifest()
  const collectionExists = await db
    .listCollections({ name: "address_provider_bindings" }, { nameOnly: true })
    .hasNext()
  if (!collectionExists) {
    return Object.freeze({
      collectionStatus: "ABSENT",
      documentCount: 0,
      requestedCount: manifest.length,
      exactCount: 0,
      unexpectedIndexes: "NONE",
      items: Object.freeze(
        manifest.map((definition) =>
          Object.freeze({ name: definition.name, status: "MISSING" as const })
        )
      ),
      databaseMutationPerformed: false,
    })
  }

  const [documentCount, runtime] = await Promise.all([
    db.collection("address_provider_bindings").countDocuments({}, { limit: 1 }),
    readRuntimeIndexes(db),
  ])
  const allowedNames = new Set(manifest.map((definition) => definition.name))
  const items = manifest.map((definition) =>
    Object.freeze({
      name: definition.name,
      status: indexStatus(definition, runtime),
    })
  )
  return Object.freeze({
    collectionStatus: "EXISTS",
    documentCount,
    requestedCount: manifest.length,
    exactCount: items.filter((item) => item.status === "EXACT").length,
    unexpectedIndexes: runtime.some(
      (item) => item.name !== "_id_" && !allowedNames.has(item.name)
    )
      ? "PRESENT"
      : "NONE",
    items: Object.freeze(items),
    databaseMutationPerformed: false,
  })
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

function mainAddressRefusal(
  proof: OperationalAddressDatabaseActivationProof
): OtoAddressBindingIndexBootstrapRefusal | null {
  const counters = proof.inventory.counters
  if (
    counters.TOTAL_V1 !== 0 ||
    counters.TOTAL_V2 !== 0 ||
    counters.CORRUPT_ROWS !== 0
  ) {
    return "MAIN_ADDRESS_INVENTORY_NOT_EMPTY"
  }
  if (
    proof.indexes.status !== "EXACT" ||
    proof.indexes.items.length !== 7 ||
    proof.indexes.items.some((item) => item.status !== "EXACT") ||
    proof.indexes.unexpectedAddressIndexes !== "NONE"
  ) {
    return "MAIN_ADDRESS_INDEXES_NOT_EXACT"
  }
  return null
}

function bindingRefusal(
  proof: OtoAddressBindingIndexProof
): OtoAddressBindingIndexBootstrapRefusal | null {
  if (proof.documentCount !== 0) return "BINDING_DOCUMENTS_PRESENT"
  if (proof.items.some((item) => item.status === "MISMATCH")) {
    return "REQUIRED_BINDING_INDEX_MISMATCHED"
  }
  if (proof.unexpectedIndexes !== "NONE") {
    return "UNEXPECTED_BINDING_INDEX_PRESENT"
  }
  return null
}

async function safeReadback(
  db: Db
): Promise<OtoAddressBindingIndexProof | null> {
  try {
    return await readOtoAddressBindingIndexProof(db)
  } catch {
    return null
  }
}

export async function applyOtoAddressBindingIndexes(input: {
  db: Db
  env: OtoAddressBindingIndexBootstrapEnv
}): Promise<OtoAddressBindingIndexBootstrapResult> {
  const manifest = getOtoAddressBindingRequiredIndexManifest()
  const envRefusal = validateOtoAddressBindingIndexBootstrapEnv(input.env)
  if (envRefusal) {
    return Object.freeze({
      status: "REFUSED",
      requestedCount: manifest.length,
      createdCount: 0,
      alreadyExactCount: 0,
      refusalReason: envRefusal,
      mainAddressProof: null,
      bindingBefore: null,
      bindingAfter: null,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 0,
    })
  }

  const mainAddressProof = await readOperationalAddressDatabaseActivationProof(
    input.db
  )
  const mainRefusal = mainAddressRefusal(mainAddressProof)
  const bindingBefore = await readOtoAddressBindingIndexProof(input.db)
  const beforeRefusal = mainRefusal ?? bindingRefusal(bindingBefore)
  if (beforeRefusal) {
    return Object.freeze({
      status: "REFUSED",
      requestedCount: manifest.length,
      createdCount: 0,
      alreadyExactCount: bindingBefore.exactCount,
      refusalReason: beforeRefusal,
      mainAddressProof,
      bindingBefore,
      bindingAfter: bindingBefore,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 0,
    })
  }

  const missingNames = new Set(
    bindingBefore.items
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
      alreadyExactCount: bindingBefore.exactCount,
      refusalReason: null,
      mainAddressProof,
      bindingBefore,
      bindingAfter: bindingBefore,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 0,
    })
  }

  try {
    await input.db
      .collection("address_provider_bindings")
      .createIndexes(missing.map(toMongoIndexDescription))
  } catch {
    return Object.freeze({
      status: "MUTATION_UNCERTAIN",
      requestedCount: manifest.length,
      createdCount: null,
      alreadyExactCount: bindingBefore.exactCount,
      refusalReason: null,
      mainAddressProof,
      bindingBefore,
      bindingAfter: await safeReadback(input.db),
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 1,
    })
  }

  const bindingAfter = await safeReadback(input.db)
  if (
    !bindingAfter ||
    bindingAfter.documentCount !== 0 ||
    bindingAfter.exactCount !== manifest.length ||
    bindingAfter.items.some((item) => item.status !== "EXACT") ||
    bindingAfter.unexpectedIndexes !== "NONE"
  ) {
    return Object.freeze({
      status: "POST_APPLY_MISMATCH",
      requestedCount: manifest.length,
      createdCount: missing.length,
      alreadyExactCount: bindingBefore.exactCount,
      refusalReason: null,
      mainAddressProof,
      bindingBefore,
      bindingAfter,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      createIndexesExecutions: 1,
    })
  }

  return Object.freeze({
    status: "APPLIED",
    requestedCount: manifest.length,
    createdCount: missing.length,
    alreadyExactCount: bindingBefore.exactCount,
    refusalReason: null,
    mainAddressProof,
    bindingBefore,
    bindingAfter,
    documentMutationPerformed: false,
    indexDeletionPerformed: false,
    createIndexesExecutions: 1,
  })
}
