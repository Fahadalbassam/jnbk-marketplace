import { describe, expect, it } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"
import { loadConfig } from "@/lib/config/load-config"

const baseEnv = {
  NODE_ENV: "development",
  APP_ENV: "development",
  DEPLOYMENT_ENV: "local",
  APP_ORIGIN: "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  APP_VERSION: "test",
  PORT: "3000",
  MONGODB_URI:
    "mongodb+srv://<user>:<password>@cluster0.example.net/?retryWrites=true&w=majority",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  JNBK_SESSION_SECRET: "x".repeat(32),
  JNBK_SESSION_COOKIE_NAME: "__Host-jnbk.session",
  JNBK_SESSION_IDLE_SECONDS: "1800",
  JNBK_SESSION_ABSOLUTE_SECONDS: "86400",
  TURNSTILE_MODE: "disabled_local",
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

describe("OTO canonical configuration", () => {
  it("defaults to disabled sandbox with every feature flag off", () => {
    const config = loadConfig(baseEnv)
    expect(config.oto).toMatchObject({
      enabled: false,
      mode: "sandbox",
      baseUrl: "https://staging-api.tryoto.com",
      requestTimeoutMs: 20_000,
      features: {
        checkoutQuotes: false,
        sellerShip: false,
        groupedCheckout: false,
        providerOrderOnCaptured: false,
      },
    })
  })

  it("requires the refresh token only when enabled and redacts its key", () => {
    expect(() => loadConfig({ ...baseEnv, OTO_ENABLED: "true" })).toThrow(
      ConfigValidationError
    )
    try {
      loadConfig({ ...baseEnv, OTO_ENABLED: "true" })
    } catch (error) {
      expect((error as Error).message).toContain("OTO_REFRESH_TOKEN=<redacted>")
    }
  })

  it.each(["yes", "1", "TRUE", "off", ""])(
    "rejects malformed boolean %j",
    (value) => {
      expect(() => loadConfig({ ...baseEnv, OTO_ENABLED: value })).toThrow(
        ConfigValidationError
      )
    }
  )

  it("rejects production and arbitrary hosts in development", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        OTO_ENABLED: "true",
        OTO_MODE: "sandbox",
        OTO_BASE_URL: "https://api.tryoto.com",
        OTO_REFRESH_TOKEN: "secret",
      })
    ).toThrow(ConfigValidationError)
    expect(() =>
      loadConfig({
        ...baseEnv,
        OTO_ENABLED: "true",
        OTO_BASE_URL: "https://attacker.example",
        OTO_ALLOW_BASE_URL_OVERRIDE: "true",
        OTO_REFRESH_TOKEN: "secret",
      })
    ).toThrow(ConfigValidationError)
    expect(() =>
      loadConfig({
        ...baseEnv,
        OTO_ENABLED: "true",
        OTO_MODE: "production",
        OTO_BASE_URL: "https://api.tryoto.com",
        OTO_REFRESH_TOKEN: "secret",
      })
    ).toThrow(ConfigValidationError)
  })

  it("clamps a valid integer timeout to the reviewed bounds", () => {
    expect(
      loadConfig({ ...baseEnv, OTO_REQUEST_TIMEOUT_MS: "1" }).oto
        .requestTimeoutMs
    ).toBe(1_000)
    expect(
      loadConfig({ ...baseEnv, OTO_REQUEST_TIMEOUT_MS: "999999" }).oto
        .requestTimeoutMs
    ).toBe(30_000)
  })
})
