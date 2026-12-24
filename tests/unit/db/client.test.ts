import { afterEach, describe, expect, it, vi } from "vitest"

const connect = vi.fn(async () => undefined)
const close = vi.fn(async () => undefined)
const db = vi.fn(() => ({ collection: vi.fn() }))

const MongoClientMock = vi.fn(function MongoClientMock(this: {
  connect: typeof connect
  close: typeof close
  db: typeof db
}) {
  this.connect = connect
  this.close = close
  this.db = db
})

vi.mock("mongodb", () => ({
  MongoClient: MongoClientMock,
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

describe("mongo client lifecycle", () => {
  afterEach(async () => {
    vi.clearAllMocks()
    const { resetMongoForTests } = await import("@/lib/db/client")
    await resetMongoForTests()
    vi.resetModules()
  })

  it("does not construct a client on module import", async () => {
    await import("@/lib/db/client")
    expect(MongoClientMock).not.toHaveBeenCalled()
  })

  it("reuses a singleton client across repeated getMongoClient calls", async () => {
    const previousEnv = { ...process.env }
    Object.assign(process.env, baseEnv)

    const { getMongoClient } = await import("@/lib/db/client")
    const first = getMongoClient()
    const second = getMongoClient()

    expect(first).toBe(second)
    expect(MongoClientMock).toHaveBeenCalledTimes(1)

    Object.assign(process.env, previousEnv)
  })

  it("passes family 4 only when MONGODB_IP_FAMILY=4", async () => {
    const previousEnv = { ...process.env }
    Object.assign(process.env, { ...baseEnv, MONGODB_IP_FAMILY: "4" })

    const { getMongoClient, resetMongoForTests } = await import("@/lib/db/client")
    getMongoClient()

    const lastCall = MongoClientMock.mock.calls.at(-1) as
      | [string, Record<string, unknown>]
      | undefined
    expect(lastCall?.[1]).toMatchObject({ family: 4 })

    await resetMongoForTests()
    Object.assign(process.env, previousEnv)
  })

  it("does not force family when MONGODB_IP_FAMILY=auto", async () => {
    const previousEnv = { ...process.env }
    Object.assign(process.env, { ...baseEnv, MONGODB_IP_FAMILY: "auto" })

    const { getMongoClient, resetMongoForTests } = await import("@/lib/db/client")
    getMongoClient()

    const lastCall = MongoClientMock.mock.calls.at(-1) as
      | [string, Record<string, unknown>]
      | undefined
    expect(lastCall?.[1]).not.toHaveProperty("family")

    await resetMongoForTests()
    Object.assign(process.env, previousEnv)
  })

  it("connects only when connectMongo is called", async () => {
    const previousEnv = { ...process.env }
    Object.assign(process.env, baseEnv)

    const { connectMongo, getMongoClient } = await import("@/lib/db/client")
    getMongoClient()
    expect(connect).not.toHaveBeenCalled()

    await connectMongo()
    expect(connect).toHaveBeenCalledTimes(1)

    Object.assign(process.env, previousEnv)
  })

  it("fails closed for loopback standard URIs in development", async () => {
    const previousEnv = { ...process.env }
    Object.assign(process.env, {
      ...baseEnv,
      MONGODB_URI: "mongodb://<user>:<password>@localhost:27017/?tls=true",
    })

    const { getMongoClient } = await import("@/lib/db/client")
    expect(() => getMongoClient()).toThrow(/Configuration validation failed/)

    Object.assign(process.env, previousEnv)
  })

  it("accepts a valid development standard URI", async () => {
    const previousEnv = { ...process.env }
    Object.assign(process.env, {
      ...baseEnv,
      MONGODB_URI:
        "mongodb://<user>:<password>@shard-00-00.example.net:27017,shard-00-01.example.net:27017/?tls=true&authSource=admin",
    })

    const { getMongoClient, resetMongoForTests } = await import("@/lib/db/client")
    getMongoClient()
    expect(MongoClientMock).toHaveBeenCalledTimes(1)

    await resetMongoForTests()
    Object.assign(process.env, previousEnv)
  })

  it("sanitizes connection failures and omits secrets", async () => {
    const previousEnv = { ...process.env }
    Object.assign(process.env, baseEnv)

    connect.mockRejectedValueOnce(
      new Error("Authentication failed mongodb+srv://<redacted>@cluster0.example.net")
    )

    const { connectMongo, resetMongoForTests } = await import("@/lib/db/client")

    await expect(connectMongo()).rejects.toMatchObject({
      name: "MongoConnectionError",
    })

    await resetMongoForTests()
    Object.assign(process.env, previousEnv)
  })
})
