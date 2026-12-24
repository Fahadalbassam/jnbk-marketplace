import { describe, expect, it } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"
import { loadConfig } from "@/lib/config/load-config"
import { resolveTurnstileConfig } from "@/lib/config/turnstile-schema"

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
  AUTH0_ENABLED: "false",
} as const

describe("resolveTurnstileConfig", () => {
  it("allows missing keys when disabled locally", () => {
    const config = resolveTurnstileConfig({
      TURNSTILE_MODE: "disabled_local",
      TURNSTILE_ALLOWED_HOSTNAMES: "localhost",
      APP_ENV: "development",
    })

    expect(config.verificationEnabled).toBe(false)
    expect(config.siteKey).toBe("")
    expect(config.secretKey).toBe("")
  })

  it("requires real keys when sandbox mode is enabled", () => {
    expect(() =>
      resolveTurnstileConfig({
        TURNSTILE_MODE: "sandbox",
        TURNSTILE_ALLOWED_HOSTNAMES: "localhost",
        APP_ENV: "development",
      })
    ).toThrow()
  })

  it("rejects placeholders when sandbox mode is enabled", () => {
    expect(() =>
      resolveTurnstileConfig({
        TURNSTILE_MODE: "sandbox",
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: "<turnstile-site-key>",
        TURNSTILE_SECRET_KEY: "real-secret-key-value",
        TURNSTILE_ALLOWED_HOSTNAMES: "localhost",
        APP_ENV: "development",
      })
    ).toThrow()
  })
})

describe("loadConfig turnstile", () => {
  it("loads Auth0 development config without Turnstile keys when disabled locally", () => {
    const config = loadConfig({
      ...baseEnv,
      AUTH0_ENABLED: "true",
      AUTH0_ISSUER_BASE_URL: "https://tenant.auth0.com",
      AUTH0_WEB_CLIENT_ID: "web-client",
      AUTH0_WEB_CLIENT_SECRET: "web-secret",
      AUTH0_WEB_APP_BASE_URL: "http://localhost:3000",
      AUTH0_API_AUDIENCE: "https://api.jnbk.sa",
      AUTH0_SECRET: "z".repeat(32),
      AUTH0_MOBILE_CLIENT_ID: "mobile-client",
      AUTH0_ALLOWED_CONNECTIONS: "jnbk-test-db",
    })

    expect(config.turnstile.verificationEnabled).toBe(false)
    expect(config.auth0.enabled).toBe(true)
  })

  it("keeps production fail-closed for enforced Turnstile", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        NODE_ENV: "production",
        APP_ENV: "production",
        MONGODB_DB_NAME: "jnbk_v2_prod",
        APP_ORIGIN: "https://jnbk.sa",
        NEXT_PUBLIC_APP_URL: "https://jnbk.sa",
        RATE_LIMIT_ENFORCE: "true",
        TURNSTILE_MODE: "sandbox",
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site-key",
        TURNSTILE_SECRET_KEY: "secret-key",
      })
    ).toThrow(ConfigValidationError)
  })
})
