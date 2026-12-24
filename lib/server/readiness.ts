import "server-only"

import type { MongoClient } from "mongodb"

import { ConfigValidationError } from "@/lib/config/errors"
import type { AppConfig } from "@/lib/config/schema"
import { loadConfig } from "@/lib/config/load-config"
import { ACTIVE_INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { evaluateIndexManifestSatisfied } from "@/lib/db/index-readiness"
import { connectMongo } from "@/lib/db/client"
import {
  MONGO_CALLBACK_SERVER_SELECTION_TIMEOUT_MS,
  MONGO_CALLBACK_SOCKET_TIMEOUT_MS,
} from "@/lib/db/mongo-client-options"
import {
  getRealtimeRuntime,
  hasRealtimeOwner,
} from "@/lib/realtime/runtime-port"

export type ReadinessFailureReason =
  | "config_invalid"
  | "mongodb_unavailable"
  | "index_manifest_incompatible"
  | "realtime_unavailable"

export type ReadinessEvaluation = Readonly<{
  ready: boolean
  reason?: ReadinessFailureReason
}>

export type ReadinessDeps = Readonly<{
  loadConfig: typeof loadConfig
  connectMongo: () => Promise<MongoClient>
  evaluateIndexManifest: (
    client: MongoClient,
    dbName: string,
    manifest: readonly (typeof ACTIVE_INDEX_MANIFEST)[number][]
  ) => Promise<boolean>
  hasRealtimeOwner: typeof hasRealtimeOwner
  getRealtimeRuntime: typeof getRealtimeRuntime
  /** Injected in tests to control the cache. Do not set in production. */
  indexCache?: IndexCacheHandle
}>

/**
 * How long a successful index-manifest result is cached. The index
 * compatibility check spans all active collections (~56 listCollections +
 * indexes() calls) and is expensive on every request. Index layout only
 * changes during a controlled migration, so a 5-minute cache is safe.
 */
export const INDEX_CACHE_SUCCESS_TTL_MS = 5 * 60 * 1000

/**
 * How long a failed index-manifest result is cached. Short TTL so operator
 * repairs (e.g. index bootstrap) are reflected promptly without per-probe
 * Atlas round-trips during the brief window.
 */
export const INDEX_CACHE_FAILURE_TTL_MS = 15 * 1000

/** @deprecated Use INDEX_CACHE_SUCCESS_TTL_MS. Kept for test migration. */
export const INDEX_CACHE_TTL_MS = INDEX_CACHE_SUCCESS_TTL_MS

/**
 * Effective Mongo driver bounds applied to readiness I/O via connectMongo().
 * Readiness does NOT cancel in-flight Mongo operations; these driver timeouts
 * plus single-flight deduplication bound probe latency and cost.
 */
export const READINESS_MONGO_SERVER_SELECTION_TIMEOUT_MS =
  MONGO_CALLBACK_SERVER_SELECTION_TIMEOUT_MS
export const READINESS_MONGO_SOCKET_TIMEOUT_MS =
  MONGO_CALLBACK_SOCKET_TIMEOUT_MS

// ---------------------------------------------------------------------------
// Index compatibility cache (module-level singleton, injectable for tests)
// ---------------------------------------------------------------------------

type CacheEntry = Readonly<{ result: boolean; expiresAt: number }>

export type IndexCacheHandle = {
  get(): CacheEntry | null
  set(result: boolean, ttlMs: number): void
  clear(): void
  getInflight(): Promise<boolean> | null
  setInflight(promise: Promise<boolean> | null): void
}

function ttlForIndexResult(result: boolean): number {
  return result ? INDEX_CACHE_SUCCESS_TTL_MS : INDEX_CACHE_FAILURE_TTL_MS
}

function createIndexCache(): IndexCacheHandle {
  let entry: CacheEntry | null = null
  let inflight: Promise<boolean> | null = null
  return {
    get() {
      return entry
    },
    set(result, ttlMs) {
      entry = Object.freeze({ result, expiresAt: Date.now() + ttlMs })
    },
    clear() {
      entry = null
      inflight = null
    },
    getInflight() {
      return inflight
    },
    setInflight(promise) {
      inflight = promise
    },
  }
}

/** Shared production cache instance. Tests inject their own via deps. */
const productionIndexCache: IndexCacheHandle = createIndexCache()

export { createIndexCache }

/**
 * Returns the cached index compatibility result if fresh, otherwise runs a
 * single evaluation and caches the outcome. Concurrent callers share one
 * in-flight promise scoped to the same cache instance.
 */
async function getCachedIndexResult(
  client: MongoClient,
  dbName: string,
  manifest: readonly (typeof ACTIVE_INDEX_MANIFEST)[number][],
  deps: Pick<ReadinessDeps, "evaluateIndexManifest">,
  cache: IndexCacheHandle
): Promise<boolean> {
  const cached = cache.get()
  if (cached && Date.now() < cached.expiresAt) {
    return cached.result
  }

  const inflight = cache.getInflight()
  if (inflight) {
    return inflight
  }

  const evaluation = deps.evaluateIndexManifest(client, dbName, manifest).then(
    (result) => {
      cache.set(result, ttlForIndexResult(result))
      cache.setInflight(null)
      return result
    },
    (error) => {
      cache.setInflight(null)
      throw error
    }
  )

  cache.setInflight(evaluation)
  return evaluation
}

// ---------------------------------------------------------------------------
// defaultReadinessDeps (exported for tests that want to override one dep)
// ---------------------------------------------------------------------------

export const defaultReadinessDeps: ReadinessDeps = Object.freeze({
  loadConfig,
  connectMongo,
  evaluateIndexManifest: evaluateIndexManifestSatisfied,
  hasRealtimeOwner,
  getRealtimeRuntime,
})

// ---------------------------------------------------------------------------
// evaluateReadiness
// ---------------------------------------------------------------------------

export async function evaluateReadiness(
  source: NodeJS.ProcessEnv = process.env,
  deps: ReadinessDeps = defaultReadinessDeps
): Promise<ReadinessEvaluation> {
  const cache = deps.indexCache ?? productionIndexCache

  let config: AppConfig
  try {
    config = deps.loadConfig(source)
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      return Object.freeze({ ready: false, reason: "config_invalid" })
    }
    return Object.freeze({ ready: false, reason: "config_invalid" })
  }

  return _runChecks(config, deps, cache)
}

async function _runChecks(
  config: AppConfig,
  deps: ReadinessDeps,
  cache: IndexCacheHandle
): Promise<ReadinessEvaluation> {
  // 1. MongoDB liveness: bounded by driver serverSelectionTimeoutMS / socketTimeoutMS.
  let client: MongoClient
  try {
    client = await deps.connectMongo()
    await client.db(config.mongodb.dbName).admin().command({ ping: 1 })
  } catch {
    return Object.freeze({ ready: false, reason: "mongodb_unavailable" })
  }

  // 2. Index manifest compatibility: cached with success/failure TTL asymmetry.
  try {
    const indexesSatisfied = await getCachedIndexResult(
      client,
      config.mongodb.dbName,
      ACTIVE_INDEX_MANIFEST,
      deps,
      cache
    )
    if (!indexesSatisfied) {
      return Object.freeze({
        ready: false,
        reason: "index_manifest_incompatible",
      })
    }
  } catch {
    return Object.freeze({ ready: false, reason: "mongodb_unavailable" })
  }

  // 3. Socket.IO/realtime: in-memory ownership check.
  if (!deps.hasRealtimeOwner()) {
    return Object.freeze({ ready: false, reason: "realtime_unavailable" })
  }

  try {
    deps.getRealtimeRuntime()
  } catch {
    return Object.freeze({ ready: false, reason: "realtime_unavailable" })
  }

  return Object.freeze({ ready: true })
}
