import "server-only"

import type { AppConfig } from "@/lib/config/schema"
import { hasWallboardCapability } from "@/lib/wallboard/capability"
import { getWallboardCache } from "@/lib/wallboard/summary-cache"
import { buildWallboardSummary } from "@/lib/wallboard/summary-service"
import type { WallboardSummary } from "@/lib/wallboard/types"
import { WALLBOARD_CACHE_TTL_MS } from "@/lib/wallboard/types"

export type WallboardSummaryResult =
  | Readonly<{ status: "ok"; summary: WallboardSummary }>
  | Readonly<{ status: "forbidden" }>
  | Readonly<{ status: "not_found" }>
  | Readonly<{ status: "error" }>

export type WallboardSummaryHandlerDeps = Readonly<{
  loadConfig: () => AppConfig
  buildSummary: typeof buildWallboardSummary
  cache?: ReturnType<typeof getWallboardCache>
}>

const NO_STORE = Object.freeze({ "Cache-Control": "no-store" })

export function wallboardSummaryHeaders(): HeadersInit {
  return NO_STORE
}

export async function handleWallboardSummaryRequest(
  headers: Headers,
  deps: WallboardSummaryHandlerDeps
): Promise<WallboardSummaryResult> {
  const config = deps.loadConfig()

  if (!config.wallboard.enabled) {
    return { status: "not_found" }
  }

  if (
    !hasWallboardCapability(
      headers,
      config.wallboard,
      config.requestSecurity
    )
  ) {
    return { status: "forbidden" }
  }

  const cache = getWallboardCache(deps.cache)
  const cached = cache.get()
  if (cached) {
    const cacheAgeSeconds = Math.max(
      0,
      Math.floor((Date.now() - (cached.expiresAt - WALLBOARD_CACHE_TTL_MS)) / 1000)
    )
    return {
      status: "ok",
      summary: {
        ...cached.summary,
        cacheAgeSeconds,
        stale: cacheAgeSeconds >= cached.summary.staleAfterSeconds,
      },
    }
  }

  let inflight = cache.getInflight()
  if (!inflight) {
    inflight = deps.buildSummary().then((summary) => {
      cache.set(summary)
      cache.setInflight(null)
      return summary
    })
    cache.setInflight(inflight)
  }

  try {
    const summary = await inflight
    return { status: "ok", summary }
  } catch {
    const previous = cache.getLastKnown()
    if (previous) {
      const cached = cache.get()
      const cacheAgeSeconds = cached
        ? Math.max(
            0,
            Math.floor(
              (Date.now() - (cached.expiresAt - WALLBOARD_CACHE_TTL_MS)) / 1000
            )
          )
        : previous.staleAfterSeconds + 1
      return {
        status: "ok",
        summary: {
          ...previous,
          cacheAgeSeconds,
          stale: true,
        },
      }
    }
    return { status: "error" }
  }
}
