import type { MongoClient } from "mongodb"

import type { IndexDefinition } from "@/lib/db/index-manifest"
import {
  planIndexes,
  type ExistingIndexMetadata,
  type IndexPlanResult,
} from "@/lib/db/index-planner"

export type IdentityIndexToolMode = "dry-run" | "apply"

export type IdentityIndexToolEnv = Readonly<{
  APP_ENV?: string
  MONGODB_DB_NAME?: string
  MONGODB_URI?: string
  JNBK_DEV_IDENTITY_INDEX_APPLY_CONFIRM?: string
}>

export type IdentityIndexToolResult = Readonly<{
  mode: IdentityIndexToolMode
  dbName: string
  plan: IndexPlanResult
  applied: readonly string[]
  stopped: boolean
  stopReason?: string
}>

export const IDENTITY_INDEX_APPLY_CONFIRM_EXPECTED =
  "cluster0/jnbk_v2_dev" as const

const FORBIDDEN_DB_NAMES = new Set(["jnbk_v2_test", "jnbk_v2_prod"])

function sanitizeConnectionFailureMessage(message: string): string {
  return message.replace(
    /mongodb(\+srv)?:\/\/\S+/gi,
    "mongodb+srv://<redacted>"
  )
}

export function validateIdentityIndexToolEnv(
  env: IdentityIndexToolEnv,
  apply: boolean
): string | null {
  if (env.APP_ENV !== "development") {
    return "APP_ENV must be development"
  }

  if (!env.MONGODB_DB_NAME) {
    return "MONGODB_DB_NAME is required"
  }

  if (FORBIDDEN_DB_NAMES.has(env.MONGODB_DB_NAME)) {
    return `MONGODB_DB_NAME ${env.MONGODB_DB_NAME} is forbidden`
  }

  if (env.MONGODB_DB_NAME !== "jnbk_v2_dev") {
    return "MONGODB_DB_NAME must be jnbk_v2_dev"
  }

  if (apply) {
    if (
      env.JNBK_DEV_IDENTITY_INDEX_APPLY_CONFIRM !==
      IDENTITY_INDEX_APPLY_CONFIRM_EXPECTED
    ) {
      return "JNBK_DEV_IDENTITY_INDEX_APPLY_CONFIRM mismatch"
    }
  }

  return null
}

export function indexDefinitionToCreateOptions(definition: IndexDefinition) {
  const options: {
    name: string
    unique?: boolean
    sparse?: boolean
    expireAfterSeconds?: number
    partialFilterExpression?: Readonly<Record<string, unknown>>
  } = {
    name: definition.name,
  }

  if (definition.unique !== undefined) {
    options.unique = definition.unique
  }
  if (definition.sparse !== undefined) {
    options.sparse = definition.sparse
  }
  if (definition.expireAfterSeconds !== undefined) {
    options.expireAfterSeconds = definition.expireAfterSeconds
  }
  if (definition.partialFilterExpression !== undefined) {
    options.partialFilterExpression = definition.partialFilterExpression
  }

  return options
}

export async function listCollectionIndexes(
  client: MongoClient,
  dbName: string,
  collection: string
): Promise<ExistingIndexMetadata[]> {
  const exists = await client
    .db(dbName)
    .listCollections({ name: collection }, { nameOnly: true })
    .hasNext()

  if (!exists) {
    return []
  }

  const indexes = await client.db(dbName).collection(collection).indexes()
  return indexes
    .filter(
      (index): index is typeof index & { name: string } =>
        typeof index.name === "string"
    )
    .map((index) => ({
      name: index.name,
      key: index.key as Readonly<Record<string, number>>,
      unique: index.unique,
      sparse: index.sparse,
      expireAfterSeconds: index.expireAfterSeconds,
      partialFilterExpression: index.partialFilterExpression as
        Readonly<Record<string, unknown>> | undefined,
      collation: index.collation as
        Readonly<Record<string, unknown>> | undefined,
      hidden: index.hidden,
    }))
}

export async function runIdentityIndexTool(input: {
  client: MongoClient
  dbName: string
  manifest: readonly IndexDefinition[]
  mode: IdentityIndexToolMode
}): Promise<IdentityIndexToolResult> {
  const applied: string[] = []
  let stopped = false
  let stopReason: string | undefined

  const existingByCollection = new Map<string, ExistingIndexMetadata[]>()
  for (const collection of new Set(
    input.manifest.map((item) => item.collection)
  )) {
    existingByCollection.set(
      collection,
      await listCollectionIndexes(input.client, input.dbName, collection)
    )
  }

  const plan = planIndexes(
    input.manifest,
    [...existingByCollection.values()].flat()
  )

  const blocking = plan.items.filter(
    (item) =>
      item.status === "different" ||
      item.status === "unsafe-change-requires-review" ||
      item.status === "unexpected"
  )

  if (blocking.length > 0) {
    stopped = true
    stopReason = `Conflicting or unexpected indexes: ${blocking.map((item) => item.name).join(", ")}`
    return {
      mode: input.mode,
      dbName: input.dbName,
      plan,
      applied: Object.freeze(applied),
      stopped,
      stopReason,
    }
  }

  if (input.mode === "dry-run") {
    return {
      mode: input.mode,
      dbName: input.dbName,
      plan,
      applied: Object.freeze(applied),
      stopped: false,
    }
  }

  for (const item of plan.items) {
    if (item.status !== "missing" || !item.desired) {
      continue
    }

    const collection = input.client
      .db(input.dbName)
      .collection(item.desired.collection)

    try {
      await collection.createIndex(
        item.desired.keys,
        indexDefinitionToCreateOptions(item.desired)
      )
      applied.push(item.name)
    } catch (error) {
      stopped = true
      stopReason =
        error instanceof Error
          ? sanitizeConnectionFailureMessage(error.message)
          : "MongoDB index apply failed"
      break
    }
  }

  return {
    mode: input.mode,
    dbName: input.dbName,
    plan,
    applied: Object.freeze(applied),
    stopped,
    stopReason,
  }
}
