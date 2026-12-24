import type { MongoClient } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"
import { loadConfig } from "@/lib/config/load-config"
import {
  createIndexCache,
  evaluateReadiness,
  INDEX_CACHE_FAILURE_TTL_MS,
  INDEX_CACHE_SUCCESS_TTL_MS,
  READINESS_MONGO_SERVER_SELECTION_TIMEOUT_MS,
  READINESS_MONGO_SOCKET_TIMEOUT_MS,
} from "@/lib/server/readiness"

const baseEnv = {
  NODE_ENV: "production",
  APP_ENV: "production",
  DEPLOYMENT_ENV: "production",
  APP_ORIGIN: "https://jnbk.sa",
  NEXT_PUBLIC_APP_URL: "https://jnbk.sa",
  APP_VERSION: "test",
  PORT: "3000",
  MONGODB_URI:
    "mongodb+srv://<user>:<password>@cluster0.example.net/?retryWrites=true&w=majority",
  MONGODB_DB_NAME: "jnbk_v2_prod",
  JNBK_SESSION_SECRET: "x".repeat(32),
  JNBK_SESSION_COOKIE_NAME: "__Host-jnbk.session",
  JNBK_SESSION_IDLE_SECONDS: "1800",
  JNBK_SESSION_ABSOLUTE_SECONDS: "86400",
  TURNSTILE_MODE: "disabled_local",
  TURNSTILE_ALLOWED_HOSTNAMES: "jnbk.sa",
  RATE_LIMIT_ENFORCE: "true",
  SOCKET_PATH: "/socket.io",
  SOCKET_ALLOWED_ORIGINS: "https://jnbk.sa",
  SOCKET_TICKET_ISSUER: "jnbk",
  SOCKET_TICKET_AUDIENCE: "jnbk.socket.v1",
  SOCKET_TICKET_SECRET: "y".repeat(32),
  SOCKET_TICKET_TTL_SECONDS: "60",
  SOCKET_RECOVERY_MAX_MS: "120000",
  AUTH0_ENABLED: "false",
  RESEND_ENABLED: "false",
  AUTHENTICA_ENABLED: "false",
  ZOOM_ENABLED: "false",
  NEOLEAP_ENABLED: "false",
  OTO_ENABLED: "false",
} as const

function makeClient(
  pingOk = true,
  customPing?: () => Promise<unknown>
): () => Promise<MongoClient> {
  return vi.fn(async () => ({
    db: () => ({
      admin: () => ({
        command:
          customPing ??
          (async () =>
            pingOk ? { ok: 1 } : (() => {
              throw new Error("ping failed")
            })()),
      }),
    }),
  })) as unknown as () => Promise<MongoClient>
}

describe("evaluateReadiness — config gate", () => {
  it("fails closed on invalid required config (ConfigValidationError)", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig: () => {
        throw new ConfigValidationError("invalid")
      },
      connectMongo: vi.fn(),
      evaluateIndexManifest: vi.fn(),
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: false, reason: "config_invalid" })
  })

  it("fails closed on unexpected config errors", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig: () => {
        throw new Error("unexpected")
      },
      connectMongo: vi.fn(),
      evaluateIndexManifest: vi.fn(),
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: false, reason: "config_invalid" })
  })
})

describe("evaluateReadiness — MongoDB gate", () => {
  it("fails closed when MongoDB connect throws", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: vi.fn(async () => {
        throw new Error("connect failed")
      }),
      evaluateIndexManifest: vi.fn(),
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: false, reason: "mongodb_unavailable" })
  })

  it("fails closed when ping returns an error", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: vi.fn(async () => ({
        db: () => ({
          admin: () => ({
            command: async () => {
              throw new Error("timeout")
            },
          }),
        }),
      })) as unknown as () => Promise<MongoClient>,
      evaluateIndexManifest: vi.fn(),
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: false, reason: "mongodb_unavailable" })
  })
})

describe("evaluateReadiness — index manifest gate", () => {
  it("fails closed when a required active index is missing", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest: vi.fn(async () => false),
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: false, reason: "index_manifest_incompatible" })
  })

  it("fails closed when evaluateIndexManifest throws", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest: vi.fn(async () => {
        throw new Error("listCollections failed")
      }),
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: false, reason: "mongodb_unavailable" })
  })

  it("succeeds when all required active indexes are satisfied", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest: vi.fn(async () => true),
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: true })
  })
})

describe("evaluateReadiness — realtime gate", () => {
  it("fails closed when no realtime owner exists", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest: vi.fn(async () => true),
      hasRealtimeOwner: () => false,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: false, reason: "realtime_unavailable" })
  })

  it("fails closed when getRealtimeRuntime throws", async () => {
    const result = await evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest: vi.fn(async () => true),
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => {
        throw new Error("Realtime unavailable")
      },
      indexCache: createIndexCache(),
    })
    expect(result).toEqual({ ready: false, reason: "realtime_unavailable" })
  })
})

describe("evaluateReadiness — disabled optional providers", () => {
  it("succeeds with all providers disabled (no outbound calls)", async () => {
    const evaluateIndexManifest = vi.fn(async () => true)
    const getRealtimeRuntime = vi.fn(() => ({}) as never)

    const result = await evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest,
      hasRealtimeOwner: () => true,
      getRealtimeRuntime,
      indexCache: createIndexCache(),
    })

    expect(result).toEqual({ ready: true })
    expect(evaluateIndexManifest).toHaveBeenCalledOnce()
    expect(getRealtimeRuntime).toHaveBeenCalledOnce()
  })
})

describe("evaluateReadiness — index cache", () => {
  it("caches a satisfied index verdict and skips re-evaluation", async () => {
    const cache = createIndexCache()
    const evaluateIndexManifest = vi.fn(async () => true)
    const deps = {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest,
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: cache,
    }

    await evaluateReadiness(baseEnv, deps)
    await evaluateReadiness(baseEnv, deps)

    expect(evaluateIndexManifest).toHaveBeenCalledTimes(1)
  })

  it("re-evaluates after a successful cache entry expires", async () => {
    const cache = createIndexCache()
    const evaluateIndexManifest = vi.fn(async () => true)
    const deps = {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest,
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: cache,
    }

    cache.set(true, -1)
    await evaluateReadiness(baseEnv, deps)

    expect(evaluateIndexManifest).toHaveBeenCalledTimes(1)
  })

  it("recovers promptly after a cached not-ready verdict expires", async () => {
    const cache = createIndexCache()
    const evaluateIndexManifest = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true)
    const deps = {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest,
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: cache,
    }

    const first = await evaluateReadiness(baseEnv, deps)
    expect(first).toEqual({ ready: false, reason: "index_manifest_incompatible" })

    cache.set(false, -1)

    const second = await evaluateReadiness(baseEnv, deps)
    expect(second).toEqual({ ready: true })
    expect(evaluateIndexManifest).toHaveBeenCalledTimes(2)
  })

  it("uses a shorter TTL for failed index verdicts than satisfied ones", () => {
    expect(INDEX_CACHE_FAILURE_TTL_MS).toBeLessThan(INDEX_CACHE_SUCCESS_TTL_MS)
  })
})

describe("evaluateReadiness — single-flight isolation", () => {
  it("shares one in-flight evaluation per cache instance", async () => {
    const cache = createIndexCache()
    let resolveEval!: (value: boolean) => void
    const evaluateIndexManifest = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveEval = resolve
        })
    )
    const deps = {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest,
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: cache,
    }

    const first = evaluateReadiness(baseEnv, deps)
    const second = evaluateReadiness(baseEnv, deps)

    await new Promise((resolve) => setImmediate(resolve))

    expect(evaluateIndexManifest).toHaveBeenCalledTimes(1)

    resolveEval(true)
    await expect(first).resolves.toEqual({ ready: true })
    await expect(second).resolves.toEqual({ ready: true })
  })

  it("does not share in-flight state across separate cache instances", async () => {
    let resolveA!: (value: boolean) => void
    let resolveB!: (value: boolean) => void

    const evaluateA = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveA = resolve
        })
    )
    const evaluateB = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveB = resolve
        })
    )

    const cacheA = createIndexCache()
    const cacheB = createIndexCache()

    const pendingA = evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest: evaluateA,
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: cacheA,
    })
    const pendingB = evaluateReadiness(baseEnv, {
      loadConfig,
      connectMongo: makeClient(),
      evaluateIndexManifest: evaluateB,
      hasRealtimeOwner: () => true,
      getRealtimeRuntime: () => ({}) as never,
      indexCache: cacheB,
    })

    await new Promise((resolve) => setImmediate(resolve))

    expect(evaluateA).toHaveBeenCalledTimes(1)
    expect(evaluateB).toHaveBeenCalledTimes(1)

    resolveA(true)
    resolveB(true)
    await expect(pendingA).resolves.toEqual({ ready: true })
    await expect(pendingB).resolves.toEqual({ ready: true })
  })
})

describe("evaluateReadiness — Mongo driver timeout contract", () => {
  it("documents driver-level bounds rather than fake operation cancellation", () => {
    expect(READINESS_MONGO_SERVER_SELECTION_TIMEOUT_MS).toBe(10_000)
    expect(READINESS_MONGO_SOCKET_TIMEOUT_MS).toBe(20_000)
  })
})
