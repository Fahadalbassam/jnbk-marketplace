import { describe, expect, it } from "vitest"

import { resolveAuth0Config } from "@/lib/config/auth0-schema"
import { ConfigValidationError } from "@/lib/config/errors"
import { getStepUpKeyMaterial, loadConfig } from "@/lib/config/load-config"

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

const enabledAuth0Env = {
  AUTH0_ENABLED: "true",
  AUTH0_ISSUER_BASE_URL: "https://tenant.auth0.com",
  AUTH0_WEB_CLIENT_ID: "web-client",
  AUTH0_WEB_CLIENT_SECRET: "web-secret",
  AUTH0_WEB_APP_BASE_URL: "http://localhost:3000",
  AUTH0_API_AUDIENCE: "https://api.jnbk.sa",
  AUTH0_SECRET: "z".repeat(32),
  AUTH0_MOBILE_CLIENT_ID: "mobile-client",
  AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS: "60",
  AUTH0_ALLOWED_CONNECTIONS: "jnbk-test-db",
} as const

describe("loadConfig auth0", () => {
  it.each([
    { SOCKET_TICKET_AUDIENCE: "jnbk-socket" },
    { SOCKET_TICKET_TTL_SECONDS: "61" },
    { SOCKET_PATH: "/other" },
    { SOCKET_ALLOWED_ORIGINS: "*" },
    { SOCKET_ALLOWED_ORIGINS: "http://localhost:3000/" },
    { SOCKET_ALLOWED_ORIGINS: "http://localhost:3000/path" },
    { SOCKET_ALLOWED_ORIGINS: "http://example:example@localhost:3000" },
  ])("rejects noncanonical socket configuration %j", (change) => {
    expect(() =>
      loadConfig({ ...baseEnv, AUTH0_ENABLED: "false", ...change })
    ).toThrow(ConfigValidationError)
  })
  it("loads without Auth0 credentials when disabled", () => {
    const config = loadConfig({ ...baseEnv, AUTH0_ENABLED: "false" })
    expect(config.auth0.enabled).toBe(false)
  })

  it("requires complete Auth0 configuration when enabled", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        AUTH0_ENABLED: "true",
      })
    ).toThrow(ConfigValidationError)
  })

  it("loads enabled Auth0 configuration when complete", () => {
    const config = loadConfig({ ...baseEnv, ...enabledAuth0Env })
    expect(config.auth0.enabled).toBe(true)
    if (config.auth0.enabled) {
      expect(config.auth0.issuerBaseUrl).toBe("https://tenant.auth0.com")
      expect(config.auth0.domain).toBe("tenant.auth0.com")
    }
    expect(config.mongodb.ipFamily).toBe("auto")
    expect(config.turnstile.verificationEnabled).toBe(false)
  })

  it("keeps mobile authority disabled without mobile policy defaults", () => {
    const config = loadConfig({
      ...baseEnv,
      ...enabledAuth0Env,
      AUTH0_MOBILE_CLIENT_ID: undefined,
      AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS: undefined,
    })
    expect(config.auth0).toMatchObject({
      enabled: true,
      mobileApiEnabled: false,
    })
    expect(() =>
      loadConfig({
        ...baseEnv,
        ...enabledAuth0Env,
        AUTH0_API_AUDIENCE: "https://api.jnbk.sa/",
        AUTH0_MOBILE_API_ENABLED: "true",
        AUTH0_MOBILE_MAX_TOKEN_SECONDS: "900",
        JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS: "300",
        JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS: "600",
        JNBK_MOBILE_MAX_ACTIVE_SESSIONS: "4",
        AUTH0_CONNECTION_CLAIM_NAMESPACE: "https://example.test/connection",
      })
    ).toThrow(ConfigValidationError)
  })

  it("requires the exact audience and every mobile policy value when enabled", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        ...enabledAuth0Env,
        AUTH0_MOBILE_API_ENABLED: "true",
      })
    ).toThrow(ConfigValidationError)

    const config = loadConfig({
      ...baseEnv,
      ...enabledAuth0Env,
      AUTH0_API_AUDIENCE: "https://api.jnbk.sa/",
      AUTH0_MOBILE_API_ENABLED: "true",
      AUTH0_MOBILE_MAX_TOKEN_SECONDS: "900",
      JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS: "300",
      JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS: "600",
      JNBK_MOBILE_MAX_ACTIVE_SESSIONS: "4",
    })
    expect(config.auth0).toMatchObject({
      enabled: true,
      mobileApiEnabled: true,
      mobileMaxTokenSeconds: 900,
      mobileDeviceSessionIdleSeconds: 300,
      mobileDeviceSessionAbsoluteSeconds: 600,
      mobileMaxActiveSessions: 4,
    })
  })

  it("requires at least one bounded allowed connection when mobile is enabled", () => {
    const mobileEnv = {
      ...baseEnv,
      ...enabledAuth0Env,
      AUTH0_API_AUDIENCE: "https://api.jnbk.sa/",
      AUTH0_MOBILE_API_ENABLED: "true",
      AUTH0_MOBILE_MAX_TOKEN_SECONDS: "900",
      JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS: "300",
      JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS: "600",
      JNBK_MOBILE_MAX_ACTIVE_SESSIONS: "4",
    }
    expect(() =>
      loadConfig({ ...mobileEnv, AUTH0_ALLOWED_CONNECTIONS: " , " })
    ).toThrow(ConfigValidationError)
    expect(() =>
      loadConfig({
        ...mobileEnv,
        AUTH0_ALLOWED_CONNECTIONS: "x".repeat(129),
      })
    ).toThrow(ConfigValidationError)
  })

  it("rejects invalid MONGODB_IP_FAMILY values", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        MONGODB_IP_FAMILY: "5",
      })
    ).toThrow(ConfigValidationError)
  })

  it("loads development config without Turnstile keys when disabled locally", () => {
    const config = loadConfig({ ...baseEnv, AUTH0_ENABLED: "false" })
    expect(config.turnstile.siteKey).toBe("")
    expect(config.turnstile.secretKey).toBe("")
    expect(config.turnstile.verificationEnabled).toBe(false)
  })

  it("rejects placeholder Auth0 issuer values when enabled", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        ...enabledAuth0Env,
        AUTH0_ISSUER_BASE_URL: "https://<tenant>.auth0.com",
      })
    ).toThrow(ConfigValidationError)
  })

  it("redacts secret keys in validation errors", () => {
    try {
      loadConfig({
        ...baseEnv,
        AUTH0_ENABLED: "true",
        AUTH0_SECRET: "short",
      })
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError)
      expect((error as ConfigValidationError).message).toContain("<redacted>")
      expect((error as ConfigValidationError).message).not.toContain("short")
    }
  })

  it("rejects insecure origins in production when Auth0 is enabled", () => {
    expect(() =>
      resolveAuth0Config(
        {
          AUTH0_ENABLED: true,
          AUTH0_ISSUER_BASE_URL: "https://tenant.auth0.com",
          AUTH0_CLIENT_ID: "id",
          AUTH0_CLIENT_SECRET: "secret",
          AUTH0_BASE_URL: "http://jnbk.sa",
          AUTH0_AUDIENCE: "https://api.jnbk.sa",
          AUTH0_SECRET: "s".repeat(32),
          AUTH0_MOBILE_CLIENT_ID: "mobile",
        },
        "production"
      )
    ).toThrow()
  })
})

describe("loadConfig", () => {
  it("loads a valid development configuration", () => {
    const config = loadConfig({
      ...baseEnv,
      ...enabledAuth0Env,
      AUTH0_ENABLED: "false",
    })

    expect(config.runtime.appEnv).toBe("development")
    expect(config.mongodb.dbName).toBe("jnbk_v2_dev")
    expect(config.resend.enabled).toBe(false)
    expect(config.servicePublication).toMatchObject({
      runtimeEnabled: false,
      policyAuthorityComplete: false,
      publicationPolicy: null,
      contactPolicy: null,
      publicationRetentionPolicySet: null,
    })
  })

  it("loads the approved publication identity without enabling publication", () => {
    const config = loadConfig({
      ...baseEnv,
      AUTH0_ENABLED: "false",
      JNBK_SERVICE_PUBLICATION_POLICY_VERSION:
        "service-publication-automatic-v1",
    })

    expect(config.servicePublication.publicationPolicy?.policyVersion).toBe(
      "service-publication-automatic-v1"
    )
    expect(config.servicePublication.runtimeEnabled).toBe(false)
    expect(config.servicePublication.policyAuthorityComplete).toBe(false)
  })

  it("rejects the forbidden legacy MONGODB_DB alias", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        MONGODB_DB: "jnbk_v2_dev",
      } as NodeJS.ProcessEnv)
    ).toThrow(ConfigValidationError)
  })

  it("rejects a standard mongodb URI in production", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        APP_ENV: "production",
        NODE_ENV: "production",
        MONGODB_DB_NAME: "jnbk_v2_prod",
        MONGODB_URI:
          "mongodb://<user>:<password>@shard-00-00.example.net:27017/?tls=true&authSource=admin",
        RATE_LIMIT_ENFORCE: "true",
      })
    ).toThrow(ConfigValidationError)
  })

  it("refuses a database name that does not match APP_ENV", () => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        MONGODB_DB_NAME: "jnbk_v2_prod",
      })
    ).toThrow(ConfigValidationError)
  })
})

describe("loadConfig step-up", () => {
  it("accepts boot without JNBK_STEP_UP_HMAC_KEY_V1", () => {
    const config = loadConfig({ ...baseEnv, AUTH0_ENABLED: "false" })
    expect(config.stepUp).toEqual({})
  })

  it("accepts optional empty JNBK_STEP_UP_HMAC_KEY_V1", () => {
    const config = loadConfig({
      ...baseEnv,
      AUTH0_ENABLED: "false",
      JNBK_STEP_UP_HMAC_KEY_V1: "",
    })
    expect(config.stepUp).toEqual({})
    expect(getStepUpKeyMaterial(config)).toBeUndefined()
  })

  it("treats whitespace-only optional key material as absent", () => {
    const config = loadConfig({
      ...baseEnv,
      AUTH0_ENABLED: "false",
      JNBK_STEP_UP_HMAC_KEY_V1: " ".repeat(40),
    })
    expect(getStepUpKeyMaterial(config)).toBeUndefined()
  })

  it("accepts valid configured key without exposing it on AppConfig", () => {
    const secret = "s".repeat(32)
    const config = loadConfig({
      ...baseEnv,
      AUTH0_ENABLED: "false",
      JNBK_STEP_UP_HMAC_KEY_V1: secret,
    })
    expect(JSON.stringify(config)).not.toContain(secret)
    expect(
      Object.values(config as Record<string, unknown>).includes(secret)
    ).toBe(false)
    expect(getStepUpKeyMaterial(config)).toBe(secret)
  })

  it("preserves leading and trailing bytes of nonblank key material exactly", () => {
    const secret = ` ${"s".repeat(30)} `
    expect(Buffer.byteLength(secret, "utf8")).toBe(32)
    const config = loadConfig({
      ...baseEnv,
      AUTH0_ENABLED: "false",
      JNBK_STEP_UP_HMAC_KEY_V1: secret,
    })
    expect(getStepUpKeyMaterial(config)).toBe(secret)
    expect(JSON.stringify(config)).not.toContain(secret)
  })

  it("rejects configured key shorter than 32 UTF-8 bytes", () => {
    const shortKey = "s".repeat(16)
    expect(() =>
      loadConfig({
        ...baseEnv,
        AUTH0_ENABLED: "false",
        JNBK_STEP_UP_HMAC_KEY_V1: shortKey,
      })
    ).toThrow(ConfigValidationError)
    try {
      loadConfig({
        ...baseEnv,
        AUTH0_ENABLED: "false",
        JNBK_STEP_UP_HMAC_KEY_V1: shortKey,
      })
    } catch (error) {
      expect((error as Error).message).not.toContain(shortKey)
      expect((error as Error).message).toContain("JNBK_STEP_UP_HMAC_KEY_V1")
    }
  })

  it("rejects multibyte boundary below 32 UTF-8 bytes", () => {
    expect(Buffer.byteLength("é".repeat(15), "utf8")).toBe(30)
    expect(() =>
      loadConfig({
        ...baseEnv,
        AUTH0_ENABLED: "false",
        JNBK_STEP_UP_HMAC_KEY_V1: "é".repeat(15),
      })
    ).toThrow(ConfigValidationError)
    expect(() =>
      loadConfig({
        ...baseEnv,
        AUTH0_ENABLED: "false",
        JNBK_STEP_UP_HMAC_KEY_V1: "é".repeat(16),
      })
    ).not.toThrow()
  })
})

describe("loadConfig Authentica", () => {
  const enabledAuthenticaEnv = {
    AUTHENTICA_ENABLED: "true",
    AUTHENTICA_API_BASE_URL: "https://api.authentica.sa",
    AUTHENTICA_API_KEY: "authentica-test-key",
  } as const

  it("keeps Authentica disabled without credentials", () => {
    expect(
      loadConfig({ ...baseEnv, AUTHENTICA_ENABLED: "false" }).authentica
    ).toEqual({ enabled: false })
  })

  it("loads the exact production origin and omits an unconfigured template", () => {
    const config = loadConfig({ ...baseEnv, ...enabledAuthenticaEnv })

    expect(config.authentica).toEqual({
      enabled: true,
      apiBaseUrl: "https://api.authentica.sa",
      apiKey: "authentica-test-key",
    })
  })

  it("trims and retains an explicitly configured template", () => {
    const config = loadConfig({
      ...baseEnv,
      ...enabledAuthenticaEnv,
      AUTHENTICA_TEMPLATE_SMS_OTP: "  12345  ",
    })

    expect(config.authentica).toMatchObject({
      enabled: true,
      templateSmsOtp: 12345,
    })
  })

  it.each(["template", "0", "-1", "1.5", "01", "9007199254740992"])(
    "rejects an invalid configured template ID %#",
    (template) => {
      expect(() =>
        loadConfig({
          ...baseEnv,
          ...enabledAuthenticaEnv,
          AUTHENTICA_TEMPLATE_SMS_OTP: template,
        })
      ).toThrow(ConfigValidationError)
    }
  )

  it.each([
    undefined,
    "http://api.authentica.sa",
    "https://api.authentica.sa:444",
    "https://api.authentica.sa/path",
    "https://api.authentica.sa?query=1",
    "https://api.authentica.sa.evil.example",
    "https://<user>:<password>@api.authentica.sa",
  ])("rejects an unapproved enabled base URL %#", (apiBaseUrl) => {
    expect(() =>
      loadConfig({
        ...baseEnv,
        ...enabledAuthenticaEnv,
        AUTHENTICA_API_BASE_URL: apiBaseUrl,
      })
    ).toThrow(ConfigValidationError)
  })

  it("requires a nonempty bounded key and redacts its value", () => {
    for (const apiKey of ["   ", "s".repeat(4_097)]) {
      try {
        loadConfig({
          ...baseEnv,
          ...enabledAuthenticaEnv,
          AUTHENTICA_API_KEY: apiKey,
        })
        throw new Error("expected Authentica configuration rejection")
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigValidationError)
        expect((error as Error).message).not.toContain(apiKey)
        expect((error as Error).message).toContain("<redacted>")
      }
    }
  })

  it("ignores legacy P3.2 keys while keeping broad provider config disabled", () => {
    const legacySecretMarker = "legacy-provider-value-must-not-survive"
    const config = loadConfig({
      ...baseEnv,
      ...enabledAuth0Env,
      R2_ENABLED: "true",
      R2_ACCOUNT_ID: "legacy-account",
      R2_SECRET_ACCESS_KEY: legacySecretMarker,
      CLOUDMERSIVE_ENABLED: "true",
      CLOUDMERSIVE_VIRUS_API_KEY: legacySecretMarker,
    })

    expect(config.r2).toEqual({ enabled: false })
    expect(config.cloudmersive).toEqual({ enabled: false })
    expect(JSON.stringify(config)).not.toContain(legacySecretMarker)
  })
})
