import { describe, expect, it } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"
import { loadConfig } from "@/lib/config/load-config"
import { resolveServicePricingConfig } from "@/lib/config/service-pricing-schema"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  SERVICE_PRICING_POLICY_VERSION,
} from "@/lib/domain/services/gigs/pricing-policy"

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

describe("resolveServicePricingConfig", () => {
  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["whitespace", "   "],
  ])("leaves pricing fail-closed when selection is %s", (_label, value) => {
    expect(
      resolveServicePricingConfig(
        { JNBK_SERVICE_PRICING_POLICY_VERSION: value },
        "production"
      )
    ).toEqual({ policy: null })
  })

  it.each(["development", "production", "test"] as const)(
    "resolves the exact approved version in %s",
    (appEnv) => {
      const config = resolveServicePricingConfig(
        {
          JNBK_SERVICE_PRICING_POLICY_VERSION:
            SERVICE_PRICING_POLICY_VERSION,
        },
        appEnv
      )
      expect(config.policy).toBe(CURRENT_SERVICE_PRICING_POLICY)
      expect(Object.isFrozen(config)).toBe(true)
    }
  )

  it("fails boot for an unknown version without leaking its value", () => {
    const unknown = "service-pricing-secret-typo"
    try {
      resolveServicePricingConfig(
        { JNBK_SERVICE_PRICING_POLICY_VERSION: unknown },
        "production"
      )
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError)
      expect((error as Error).message).toContain(
        "JNBK_SERVICE_PRICING_POLICY_VERSION"
      )
      expect((error as Error).message).not.toContain(unknown)
    }
  })
})

describe("loadConfig Service pricing", () => {
  it("boots with no selected policy so pricing readiness can fail closed", () => {
    expect(loadConfig(baseEnv).servicePricing.policy).toBeNull()
  })

  it("exposes only the selected immutable server policy", () => {
    const config = loadConfig({
      ...baseEnv,
      JNBK_SERVICE_PRICING_POLICY_VERSION: SERVICE_PRICING_POLICY_VERSION,
    })
    expect(config.servicePricing.policy).toBe(CURRENT_SERVICE_PRICING_POLICY)
    expect(Object.isFrozen(config.servicePricing)).toBe(true)
  })

  it("refuses an unknown configured policy", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        JNBK_SERVICE_PRICING_POLICY_VERSION: "service-pricing-unknown",
      })
    ).toThrow(ConfigValidationError)
  })
})
