import { afterEach, describe, expect, it, vi } from "vitest"

const db = vi.fn((name: string) => ({ name, collection: vi.fn() }))

vi.mock("mongodb", () => ({
  MongoClient: vi.fn(function MongoClientMock(this: { db: typeof db }) {
    this.db = db
  }),
}))

const baseEnv = {
  NODE_ENV: "development",
  APP_ENV: "development",
  DEPLOYMENT_ENV: "local",
  APP_ORIGIN: "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  APP_VERSION: "test",
  PORT: "3000",
  MONGODB_URI: "mongodb+srv://<user>:<password>@cluster0.example.net/?retryWrites=true&w=majority",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  AUTH0_ISSUER_BASE_URL: "https://tenant.auth0.com",
  AUTH0_WEB_CLIENT_ID: "web-client",
  AUTH0_WEB_CLIENT_SECRET: "web-secret",
  AUTH0_WEB_APP_BASE_URL: "http://localhost:3000",
  AUTH0_API_AUDIENCE: "https://api.jnbk.sa",
  AUTH0_MOBILE_CLIENT_ID: "mobile-client",
  AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS: "60",
  JNBK_SESSION_SECRET: "x".repeat(32),
  JNBK_SESSION_COOKIE_NAME: "__Host-jnbk.session",
  JNBK_SESSION_IDLE_SECONDS: "1800",
  JNBK_SESSION_ABSOLUTE_SECONDS: "86400",
  TURNSTILE_MODE: "disabled_local",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site-key",
  TURNSTILE_SECRET_KEY: "secret-key",
  TURNSTILE_ALLOWED_HOSTNAMES: "localhost",
  RATE_LIMIT_ENFORCE: "false",
  SOCKET_PATH: "/socket.io",
  SOCKET_ALLOWED_ORIGINS: "http://localhost:3000",
  SOCKET_TICKET_ISSUER: "jnbk",
  SOCKET_TICKET_AUDIENCE: "jnbk.socket.v1",
  SOCKET_TICKET_SECRET: "y".repeat(32),
  SOCKET_TICKET_TTL_SECONDS: "60",
  SOCKET_RECOVERY_MAX_MS: "120000",
} as const

describe("getDatabase", () => {
  afterEach(async () => {
    vi.clearAllMocks()
    const { resetMongoForTests } = await import("@/lib/db/client")
    await resetMongoForTests()
    vi.resetModules()
  })

  it("uses only validated configuration for database name", async () => {
    const previousEnv = { ...process.env }
    Object.assign(process.env, baseEnv)

    const { getDatabase, getMongoClient } = await import("@/lib/db")
    getMongoClient()
    getDatabase()

    expect(db).toHaveBeenCalledWith("jnbk_v2_dev")
    expect(db).not.toHaveBeenCalledWith("jnbk_v2_prod")

    Object.assign(process.env, previousEnv)
  })

  it("rejects unknown collection names from external input", async () => {
    const { resolveCollectionName } = await import("@/lib/db/database")
    expect(() => resolveCollectionName("users")).not.toThrow()
    expect(() => resolveCollectionName("legacy_users")).toThrow()
  })
})
