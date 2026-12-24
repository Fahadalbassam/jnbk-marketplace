import "server-only"

import type { WallboardSummary } from "@/lib/wallboard/types"
import { WALLBOARD_CACHE_TTL_MS } from "@/lib/wallboard/types"

type CacheEntry = Readonly<{
  summary: WallboardSummary
  expiresAt: number
}>

export type WallboardCacheHandle = Readonly<{
  get(): CacheEntry | null
  getLastKnown(): WallboardSummary | null
  set(summary: WallboardSummary, ttlMs?: number): void
  clear(): void
  getInflight(): Promise<WallboardSummary> | null
  setInflight(promise: Promise<WallboardSummary> | null): void
}>

function createWallboardCache(): WallboardCacheHandle {
  let entry: CacheEntry | null = null
  let lastKnown: WallboardSummary | null = null
  let inflight: Promise<WallboardSummary> | null = null

  return Object.freeze({
    get() {
      if (!entry || Date.now() >= entry.expiresAt) {
        return null
      }
      return entry
    },
    set(summary, ttlMs = WALLBOARD_CACHE_TTL_MS) {
      lastKnown = summary
      entry = Object.freeze({
        summary,
        expiresAt: Date.now() + ttlMs,
      })
    },
    clear() {
      entry = null
      lastKnown = null
    },
    getLastKnown() {
      return lastKnown
    },
    getInflight() {
      return inflight
    },
    setInflight(promise) {
      inflight = promise
    },
  })
}

let defaultCache: WallboardCacheHandle | null = null

export function getWallboardCache(
  injected?: WallboardCacheHandle
): WallboardCacheHandle {
  if (injected) {
    return injected
  }
  if (!defaultCache) {
    defaultCache = createWallboardCache()
  }
  return defaultCache
}

export function resetWallboardCacheForTests(): void {
  defaultCache = null
}
