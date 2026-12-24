import { describe, expect, it, vi } from "vitest"

import type { AppConfig } from "@/lib/config/schema"
import { handleWallboardSummaryRequest } from "@/lib/wallboard/summary-handler"
import { getWallboardCache, resetWallboardCacheForTests } from "@/lib/wallboard/summary-cache"
import type { WallboardSummary } from "@/lib/wallboard/types"
import {
  WALLBOARD_API_VERSION,
  WALLBOARD_PII_KEYS,
  WALLBOARD_STALE_AFTER_SECONDS,
} from "@/lib/wallboard/types"

const INGRESS = "trusted-ingress-marker-test-000000000000"
const CAPABILITY = "wallboard-capability-marker-test-000000000"

const baseSummary: WallboardSummary = {
  version: WALLBOARD_API_VERSION,
  generatedAt: "2026-09-13T12:00:00.000Z",
  staleAfterSeconds: WALLBOARD_STALE_AFTER_SECONDS,
  cacheAgeSeconds: 0,
  stale: false,
  users: {
    total: 10,
    new24h: 1,
    new7d: 3,
    providers: 2,
    connectedNow: 4,
  },
  marketplace: {
    shopPublished: 5,
    servicesPublished: 6,
    newPublications24h: 1,
  },
  orders: {
    scope: "managed_commerce_only_v1",
    note: "test",
    shopOrdersImplemented: false,
    managedServiceOffers: {
      total: 2,
      byState: {
        draft: 0,
        sent: 1,
        withdrawn: 0,
        declined: 0,
        expired: 0,
        superseded: 0,
        accepted: 1,
      },
    },
    managedServiceCheckouts: {
      total: 1,
      byState: { draft: 1, cancelled: 0 },
    },
  },
  system: {
    live: true,
    ready: true,
    releaseSha: "abc123",
    socketConnections: 4,
  },
}

function config(enabled = true): AppConfig {
  return {
    wallboard: {
      enabled,
      capabilityMarker: CAPABILITY,
    },
    requestSecurity: {
      trustedProxy: {
        enabled: true,
        requiredIngressMarker: INGRESS,
      },
    },
  } as AppConfig
}

function authorizedHeaders(): Headers {
  return new Headers({
    "x-jnbk-ingress": INGRESS,
    "x-jnbk-wallboard-capability": CAPABILITY,
  })
}

describe("handleWallboardSummaryRequest", () => {
  it("returns forbidden for public-style requests without capability", async () => {
    resetWallboardCacheForTests()
    const result = await handleWallboardSummaryRequest(
      new Headers({ "x-jnbk-ingress": INGRESS }),
      {
        loadConfig: () => config(),
        buildSummary: vi.fn(),
      }
    )
    expect(result.status).toBe("forbidden")
  })

  it("returns not_found when wallboard is disabled", async () => {
    resetWallboardCacheForTests()
    const result = await handleWallboardSummaryRequest(authorizedHeaders(), {
      loadConfig: () => config(false),
      buildSummary: vi.fn(),
    })
    expect(result.status).toBe("not_found")
  })

  it("returns cached summary on subsequent requests", async () => {
    resetWallboardCacheForTests()
    const buildSummary = vi.fn().mockResolvedValue(baseSummary)
    const cache = getWallboardCache()

    const first = await handleWallboardSummaryRequest(authorizedHeaders(), {
      loadConfig: () => config(),
      buildSummary,
      cache,
    })
    const second = await handleWallboardSummaryRequest(authorizedHeaders(), {
      loadConfig: () => config(),
      buildSummary,
      cache,
    })

    expect(first.status).toBe("ok")
    expect(second.status).toBe("ok")
    expect(buildSummary).toHaveBeenCalledTimes(1)
  })

  it("does not expose PII keys in the DTO", async () => {
    resetWallboardCacheForTests()
    const buildSummary = vi.fn().mockResolvedValue(baseSummary)
    const result = await handleWallboardSummaryRequest(authorizedHeaders(), {
      loadConfig: () => config(),
      buildSummary,
    })

    expect(result.status).toBe("ok")
    if (result.status !== "ok") return

    const serialized = JSON.stringify(result.summary)
    for (const key of WALLBOARD_PII_KEYS) {
      expect(serialized.includes(`"${key}"`)).toBe(false)
    }
  })

  it("returns stale snapshot when refresh fails", async () => {
    resetWallboardCacheForTests()
    const cache = getWallboardCache()
    cache.set(baseSummary, 0)

    const result = await handleWallboardSummaryRequest(authorizedHeaders(), {
      loadConfig: () => config(),
      buildSummary: vi.fn().mockRejectedValue(new Error("mongo unavailable")),
      cache,
    })

    expect(result.status).toBe("ok")
    if (result.status !== "ok") return
    expect(result.summary.stale).toBe(true)
    expect(result.summary.users.total).toBe(10)
  })
})
