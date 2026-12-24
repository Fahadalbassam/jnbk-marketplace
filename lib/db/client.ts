import "server-only"

import { MongoClient } from "mongodb"

import { loadConfig } from "@/lib/config/load-config"
import { buildMongoClientOptions } from "@/lib/db/mongo-client-options"
import { resolveMongoIpFamily } from "@/lib/db/mongo-ip-family"
import { resolveBrowserProofMongoClient } from "@/lib/db/browser-proof-client-seam"

import { MongoConnectionError, sanitizeMongoError } from "@/lib/db/errors"

const GLOBAL_STATE_KEY = "__jnbk_mongo_state__" as const

type MongoGlobalState = {
  client: MongoClient | null
  connected: boolean
}

function getGlobalState(): MongoGlobalState {
  const globalScope = globalThis as typeof globalThis & {
    [GLOBAL_STATE_KEY]?: MongoGlobalState
  }

  if (!globalScope[GLOBAL_STATE_KEY]) {
    globalScope[GLOBAL_STATE_KEY] = { client: null, connected: false }
  }

  return globalScope[GLOBAL_STATE_KEY]!
}

export function createMongoClientFromConfig(): MongoClient {
  const config = loadConfig()

  return new MongoClient(
    config.mongodb.uri,
    buildMongoClientOptions({
      appEnv: config.runtime.appEnv,
      ipFamily: resolveMongoIpFamily(config.mongodb.ipFamily),
    })
  )
}

function createClient(): MongoClient {
  return createMongoClientFromConfig()
}

export function getMongoClient(): MongoClient {
  const browserProofClient = resolveBrowserProofMongoClient()
  if (browserProofClient) return browserProofClient

  const state = getGlobalState()

  if (!state.client) {
    state.client = createClient()
  }

  return state.client
}

export async function connectMongo(): Promise<MongoClient> {
  const browserProofClient = resolveBrowserProofMongoClient()
  if (browserProofClient) return browserProofClient

  const client = getMongoClient()
  const state = getGlobalState()

  if (!state.connected) {
    try {
      await client.connect()
      state.connected = true
    } catch (error) {
      throw sanitizeMongoError(error)
    }
  }

  return client
}

export function isMongoConnected(): boolean {
  return getGlobalState().connected
}

export async function closeMongo(): Promise<void> {
  const state = getGlobalState()

  if (state.client && state.connected) {
    try {
      await state.client.close()
    } catch (error) {
      throw sanitizeMongoError(error)
    } finally {
      state.client = null
      state.connected = false
    }
  }
}

export async function resetMongoForTests(): Promise<void> {
  const state = getGlobalState()

  if (state.client) {
    try {
      if (state.connected) {
        await state.client.close()
      }
    } catch {
      throw new MongoConnectionError("MongoDB test reset failed (<redacted>)")
    }
  }

  const globalScope = globalThis as typeof globalThis & {
    [GLOBAL_STATE_KEY]?: MongoGlobalState
  }
  delete globalScope[GLOBAL_STATE_KEY]
}
