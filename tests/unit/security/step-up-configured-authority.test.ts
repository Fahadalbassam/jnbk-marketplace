import { describe, expect, it } from "vitest"
import type { Db } from "mongodb"

import { loadConfig } from "@/lib/config/load-config"
import { ConfigValidationError } from "@/lib/config/errors"
import {
  consumeStepUpEvidence,
  createStepUpAuthority,
} from "@/lib/security/step-up/application"
import {
  createConfiguredStepUpAuthority,
  getStepUpChallengeRepository,
} from "@/lib/security/step-up/configured-authority"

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
  AUTH0_ENABLED: "false",
} as const

const db = { collection: () => ({}) } as unknown as Db

describe("configured step-up authority", () => {
  it("returns unavailable when key is absent", () => {
    const config = loadConfig({ ...baseEnv })
    const result = createConfiguredStepUpAuthority(config, db)
    expect(result).toEqual({ available: false, reason: "unavailable" })
  })

  it("returns available authority when key is valid", () => {
    const config = loadConfig({
      ...baseEnv,
      JNBK_STEP_UP_HMAC_KEY_V1: "s".repeat(32),
    })
    const result = createConfiguredStepUpAuthority(config, db)
    expect(result.available).toBe(true)
    if (!result.available) return
    expect(
      getStepUpChallengeRepository(result.challengeAuthority)
    ).toBeDefined()
    expect(createStepUpAuthority).toBeDefined()
    expect(consumeStepUpEvidence).toBeDefined()
  })

  it("rejects a forged challenge authority handle", () => {
    expect(() => getStepUpChallengeRepository(Object.freeze({}))).toThrow(
      "Step-up challenge authority invalid"
    )
  })

  it("does not expose key via enumeration or serialization", () => {
    const secret = "s".repeat(32)
    const config = loadConfig({
      ...baseEnv,
      JNBK_STEP_UP_HMAC_KEY_V1: secret,
    })
    const result = createConfiguredStepUpAuthority(config, db)
    expect(Object.keys(config)).not.toContain(secret)
    expect(
      Object.values(config as Record<string, unknown>).includes(secret)
    ).toBe(false)
    expect(JSON.stringify(config)).not.toContain(secret)
    expect(JSON.stringify(result)).not.toContain(secret)
    if (result.available) {
      expect(Object.keys(result.evidenceAuthority)).toHaveLength(0)
      expect(Object.keys(result.challengeAuthority)).toHaveLength(0)
      expect(JSON.stringify(result.evidenceAuthority)).not.toContain(secret)
      expect(JSON.stringify(result.challengeAuthority)).not.toContain(secret)
    }
  })

  it("rejects short configured key at config load", () => {
    const shortKey = "s".repeat(16)
    try {
      loadConfig({
        ...baseEnv,
        JNBK_STEP_UP_HMAC_KEY_V1: shortKey,
      })
      throw new Error("expected config rejection")
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigValidationError)
      expect((error as Error).message).not.toContain(shortKey)
      expect((error as Error).message).toContain("JNBK_STEP_UP_HMAC_KEY_V1")
    }
  })
})
