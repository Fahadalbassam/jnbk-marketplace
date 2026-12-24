import { describe, expect, it, vi } from "vitest"
import type { MongoClient } from "mongodb"

import {
  classifyDatabaseConsistency,
  evaluateIdentityIndexesSatisfied,
  formatAuthDevPreflightReport,
  runAuthDevPreflight,
} from "@/lib/auth/auth-dev-preflight"

const BASE_ENV = {
  APP_ENV: "development",
  AUTH0_ENABLED: "true",
  AUTH0_ISSUER_BASE_URL: "https://tenant.auth0.com",
  AUTH0_CLIENT_ID: "web-client-id",
  AUTH0_CLIENT_SECRET: "web-client-secret",
  AUTH0_SECRET: "x".repeat(32),
  AUTH0_MOBILE_CLIENT_ID: "mobile-client-id",
  AUTH0_AUDIENCE: "https://api.jnbk.sa",
  APP_BASE_URL: "http://localhost:3000",
  AUTH0_ALLOWED_CONNECTIONS: "jnbk-test-db,other-connection",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI: "mongodb+srv://<redacted>",
} as const

function createMockClient(input: {
  usersCount: number
  identityLinksCount: number
  orphanUsers?: number
  orphanLinks?: number
}) {
  const client = {
    db: () => ({
      listCollections: () => ({
        hasNext: async () => true,
      }),
      collection: (name: string) => {
        if (name === "users") {
          return {
            countDocuments: async () => input.usersCount,
            aggregate: () => ({
              toArray: async () =>
                input.orphanUsers ? [{ c: input.orphanUsers }] : [],
            }),
            indexes: async () => [],
          }
        }

        return {
          countDocuments: async () => input.identityLinksCount,
          aggregate: () => ({
            toArray: async () =>
              input.orphanLinks ? [{ c: input.orphanLinks }] : [],
          }),
          indexes: async () => [],
        }
      },
    }),
  } as unknown as MongoClient

  return client
}

describe("auth dev preflight", () => {
  it("reports only sanitized counts and statuses", async () => {
    const disconnect = vi.fn(async () => undefined)
    const client = createMockClient({
      usersCount: 2,
      identityLinksCount: 2,
    })

    const result = await runAuthDevPreflight(BASE_ENV, {
      connect: async () => client,
      disconnect,
    })
    const report = formatAuthDevPreflightReport(result)

    expect(result.auth0Config).toBe("READY")
    expect(result.connectionAllowlistCount).toBe(2)
    expect(result.mongodbConnectivity).toBe("READY")
    expect(result.mongodbFailureClass).toBe("none")
    expect(result.databaseUsed).toBe("jnbk_v2_dev")
    expect(result.usersCount).toBe(2)
    expect(result.identityLinksCount).toBe(2)
    expect(result.databaseConsistency).toBe("complete user/link pair")
    expect(result.identityIndexesSatisfied).toBe(false)
    expect(result.loginProofReady).toBe("NO")

    expect(report).toContain("MONGODB_FAILURE_CLASS: none")
    expect(report).toContain("DATABASE_USED: jnbk_v2_dev")
    expect(report).not.toContain("mongodb+srv://")
    expect(report).not.toContain("secret")
    expect(report).not.toContain("tenant.auth0.com")

    expect(disconnect).toHaveBeenCalledOnce()
  })

  it("performs no mutation and disconnects on connectivity failure", async () => {
    const disconnect = vi.fn(async () => undefined)
    const connect = vi.fn(async () => {
      throw Object.assign(new Error("selection failed"), {
        name: "MongoServerSelectionError",
        cause: { code: "ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR" },
      })
    })

    const result = await runAuthDevPreflight(BASE_ENV, {
      connect,
      disconnect,
    })

    expect(connect).toHaveBeenCalledOnce()
    expect(disconnect).toHaveBeenCalledOnce()
    expect(result.mongodbConnectivity).toBe("UNAVAILABLE")
    expect(result.mongodbFailureClass).toBe("mongodb_tls_failed")
    expect(result.databaseUsed).toBe("unavailable")
    expect(result.loginProofReady).toBe("NO")
  })

  it("reports configuration policy failures as mongodb_configuration_invalid", async () => {
    const disconnect = vi.fn(async () => undefined)
    const connect = vi.fn(async () => {
      const { MongoConfigurationError } = await import("@/lib/db/errors")
      throw new MongoConfigurationError("MongoDB URI policy validation failed")
    })

    const result = await runAuthDevPreflight(BASE_ENV, {
      connect,
      disconnect,
    })

    expect(result.mongodbConnectivity).toBe("UNAVAILABLE")
    expect(result.mongodbFailureClass).toBe("mongodb_configuration_invalid")
    expect(result.loginProofReady).toBe("NO")
  })

  it("blocks login proof when Auth0 config is incomplete", async () => {
    const result = await runAuthDevPreflight(
      {
        ...BASE_ENV,
        AUTH0_ALLOWED_CONNECTIONS: "",
      },
      {
        connect: async () => {
          throw new Error("should not connect")
        },
        disconnect: async () => undefined,
      }
    )

    expect(result.auth0Config).toBe("BLOCKED")
    expect(result.connectionAllowlistCount).toBe(0)
    expect(result.loginProofReady).toBe("NO")
  })

  it("classifies database consistency without exposing document fields", () => {
    expect(classifyDatabaseConsistency(0, 0, 0, 0)).toBe("EMPTY_CLEAN")
    expect(classifyDatabaseConsistency(1, 1, 0, 0)).toBe("complete user/link pair")
    expect(classifyDatabaseConsistency(1, 0, 1, 0)).toBe("orphan user")
    expect(classifyDatabaseConsistency(0, 1, 0, 1)).toBe("orphan identity link")
  })
})

describe("evaluateIdentityIndexesSatisfied", () => {
  it("returns false when indexes are missing", async () => {
    const client = {
      db: () => ({
        collection: () => ({
          indexes: async () => [{ name: "_id_", key: { _id: 1 } }],
        }),
        listCollections: () => ({
          hasNext: async () => true,
        }),
      }),
    } as unknown as MongoClient

    await expect(evaluateIdentityIndexesSatisfied(client, "jnbk_v2_dev")).resolves.toBe(
      false
    )
  })
})
