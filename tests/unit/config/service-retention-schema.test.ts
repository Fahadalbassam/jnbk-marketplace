import { describe, expect, it } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"
import { loadConfig } from "@/lib/config/load-config"
import { resolveServiceRetentionConfig } from "@/lib/config/service-retention-schema"
import {
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
  SERVICE_RETENTION_POLICY_VERSION_PROVISIONAL_2026_08_04,
} from "@/lib/domain/services/gigs/retention-policy"

const PROVISIONAL_VERSION =
  SERVICE_RETENTION_POLICY_VERSION_PROVISIONAL_2026_08_04
const APPROVED_VERSION = SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20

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

describe("resolveServiceRetentionConfig", () => {
  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["whitespace only", "   "],
  ])("leaves the policy unset when the version is %s", (_label, value) => {
    expect(
      resolveServiceRetentionConfig(
        { JNBK_SERVICE_RETENTION_POLICY_VERSION: value },
        "development"
      )
    ).toEqual({ policySet: null, publicationPolicySet: null })
  })

  it("resolves the committed provisional set outside production", () => {
    for (const appEnv of ["development", "test"] as const) {
      const config = resolveServiceRetentionConfig(
        { JNBK_SERVICE_RETENTION_POLICY_VERSION: PROVISIONAL_VERSION },
        appEnv
      )
      expect(config.policySet?.policyVersion).toBe(PROVISIONAL_VERSION)
      expect(config.policySet?.approvalState).toBe("PROVISIONAL")
      expect(config.publicationPolicySet).toBeNull()
    }
  })

  it("fails the boot for an unknown policy version instead of degrading", () => {
    expect(() =>
      resolveServiceRetentionConfig(
        { JNBK_SERVICE_RETENTION_POLICY_VERSION: "service-retention-typo" },
        "development"
      )
    ).toThrow(ConfigValidationError)
  })

  it("refuses a provisional policy version in production", () => {
    expect(() =>
      resolveServiceRetentionConfig(
        { JNBK_SERVICE_RETENTION_POLICY_VERSION: PROVISIONAL_VERSION },
        "production"
      )
    ).toThrow(ConfigValidationError)
  })

  it("loads only the current approved policy version in production", () => {
    const config = resolveServiceRetentionConfig(
      { JNBK_SERVICE_RETENTION_POLICY_VERSION: APPROVED_VERSION },
      "production"
    )
    expect(config.policySet?.policyVersion).toBe(APPROVED_VERSION)
    expect(config.policySet?.approvalState).toBe("APPROVED")
    expect(config.publicationPolicySet).toBeNull()
  })

  it("does not leak the rejected value in the error message", () => {
    try {
      resolveServiceRetentionConfig(
        { JNBK_SERVICE_RETENTION_POLICY_VERSION: "service-retention-typo" },
        "development"
      )
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError)
      expect((error as Error).message).not.toContain("service-retention-typo")
      expect((error as Error).message).toContain(
        "JNBK_SERVICE_RETENTION_POLICY_VERSION"
      )
    }
  })
})

describe("loadConfig service retention", () => {
  it("boots with no retention policy so Service writes fail closed", () => {
    const config = loadConfig(baseEnv)
    expect(config.serviceRetention.policySet).toBeNull()
    expect(config.serviceRetention.publicationPolicySet).toBeNull()
    expect(config.servicePublication.runtimeEnabled).toBe(false)
  })

  it("exposes the configured policy set on the application config", () => {
    const config = loadConfig({
      ...baseEnv,
      JNBK_SERVICE_RETENTION_POLICY_VERSION: PROVISIONAL_VERSION,
    })
    expect(config.serviceRetention.policySet?.policyVersion).toBe(
      PROVISIONAL_VERSION
    )
    expect(config.serviceRetention.publicationPolicySet).toBeNull()
    expect(Object.isFrozen(config.serviceRetention)).toBe(true)
  })

  it("refuses to boot an unknown policy version", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        JNBK_SERVICE_RETENTION_POLICY_VERSION: "service-retention-typo",
      })
    ).toThrow(ConfigValidationError)
  })
})
