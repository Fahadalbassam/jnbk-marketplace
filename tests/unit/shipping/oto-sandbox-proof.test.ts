import { readFileSync } from "node:fs"

import { describe, expect, it, vi } from "vitest"

import {
  OtoSandboxProofRefusal,
  proveOtoSandboxShortAddress,
} from "@/lib/shipping/oto/sandbox-short-address-proof"
import {
  jsonResponse,
  otoProviderAddressResponse,
} from "@/tests/unit/shipping/oto-test-fixtures"

const VALID_PROOF_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "development",
  APP_ENV: "development",
  DEPLOYMENT_ENV: "local",
  APP_ORIGIN: "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  APP_VERSION: "test",
  PORT: "3000",
  MONGODB_URI:
    "mongodb+srv://cluster0.example.net/?retryWrites=true&w=majority",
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
  OTO_ENABLED: "false",
  OTO_MODE: "sandbox",
  OTO_BASE_URL: "https://staging-api.tryoto.com",
  OTO_REFRESH_TOKEN: "provider-refresh-secret",
  JNBK_DEV_OTO_PROOF_SHORT_ADDRESS: "RGUC8214",
}

function refusalCode(error: unknown): string | null {
  return error instanceof OtoSandboxProofRefusal ? error.code : null
}

describe("OTO sandbox short-address proof guards", () => {
  it.each([
    [
      "missing proof short address",
      { JNBK_DEV_OTO_PROOF_SHORT_ADDRESS: undefined },
    ],
    [
      "invalid proof short address",
      { JNBK_DEV_OTO_PROOF_SHORT_ADDRESS: "BAD" },
    ],
    ["missing refresh token", { OTO_REFRESH_TOKEN: undefined }],
    ["production app environment", { APP_ENV: "production" }],
    ["production OTO mode", { OTO_MODE: "production" }],
    ["wrong OTO host", { OTO_BASE_URL: "https://api.tryoto.com" }],
    ["normally enabled provider", { OTO_ENABLED: "true" }],
  ])("rejects %s before network", async (_label, overrides) => {
    const fetchFn = vi.fn()
    const error = await proveOtoSandboxShortAddress(
      { ...VALID_PROOF_ENV, ...overrides },
      { fetchFn: fetchFn as unknown as typeof fetch }
    ).catch((caught) => caught)
    expect(refusalCode(error)).toMatch(
      /OTO_(?:PROOF_CONFIGURATION|SHORT_ADDRESS_INPUT)_INVALID/
    )
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe("OTO sandbox short-address sanitized proof", () => {
  it("uses the existing resolver and returns structural facts only", async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/refreshToken")
        ? jsonResponse({ access_token: "provider-access-secret" })
        : jsonResponse(otoProviderAddressResponse())
    ) as unknown as typeof fetch
    const result = await proveOtoSandboxShortAddress(VALID_PROOF_ENV, {
      fetchFn,
    })
    expect(result).toEqual({
      OTO_CONFIG: "VALID_SANDBOX",
      TOKEN_REFRESH: "SUCCESS",
      SHORT_ADDRESS_INPUT: "VALID",
      RESOLUTION: "RESOLVED",
      SHORT_ADDRESS_MATCH: "YES",
      COUNTRY: "SA",
      REGION_PRESENT: "YES",
      CITY_PRESENT: "YES",
      DISTRICT_PRESENT: "YES",
      BUILDING_PRESENT: "YES",
      STREET_PRESENT: "YES",
      ADDITIONAL_NUMBER_PRESENT: "YES",
      POSTAL_CODE_PRESENT: "YES",
      FORMATTED_ADDRESS_PRESENT: "YES",
      COORDINATES_PRESENT: "YES",
      OTO_REFRESH_CALLS: 1,
      OTO_SHORT_ADDRESS_CALLS: 1,
      OTO_OTHER_CALLS: 0,
      RAW_PROVIDER_BODY_OUTPUT: "NO",
      TOKEN_OUTPUT: "NO",
      PII_OUTPUT: "NO",
      PROVIDER_BINDING_PERSISTED: "NO",
    })
    const output = JSON.stringify(result)
    expect(output).not.toMatch(
      /RGUC8214|provider-(?:refresh|access)-secret|Riyadh|Wadi|8214|4593|12325|2777018|2783096|24\.694|46\.655/
    )
  })

  it("allows only the existing exact 401 refresh and lookup retry", async () => {
    let refreshCalls = 0
    let lookupCalls = 0
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/refreshToken")) {
        refreshCalls += 1
        return jsonResponse({ access_token: `access-${refreshCalls}` })
      }
      lookupCalls += 1
      return lookupCalls === 1
        ? jsonResponse({}, { status: 401 })
        : jsonResponse(otoProviderAddressResponse())
    }) as unknown as typeof fetch
    const result = await proveOtoSandboxShortAddress(VALID_PROOF_ENV, {
      fetchFn,
    })
    expect(result).toMatchObject({
      RESOLUTION: "RESOLVED",
      OTO_REFRESH_CALLS: 2,
      OTO_SHORT_ADDRESS_CALLS: 2,
      OTO_OTHER_CALLS: 0,
    })
    expect(fetchFn).toHaveBeenCalledTimes(4)
  })

  it("reports authentication failure with only its fixed refusal code", async () => {
    const error = await proveOtoSandboxShortAddress(VALID_PROOF_ENV, {
      fetchFn: vi.fn(async () =>
        jsonResponse({ message: "provider-secret-body" }, { status: 401 })
      ) as unknown as typeof fetch,
    }).catch((caught) => caught)
    expect(error).toBeInstanceOf(OtoSandboxProofRefusal)
    expect(error).toMatchObject({ code: "OTO_AUTHENTICATION_FAILED" })
    expect((error as Error).message).toBe("OTO_AUTHENTICATION_FAILED")
    expect(JSON.stringify(error)).not.toContain("provider-secret-body")
  })

  it("has no database or persistence dependency and imports the resolver", () => {
    const source = readFileSync(
      "lib/shipping/oto/sandbox-short-address-proof.ts",
      "utf8"
    )
    expect(source).toContain("resolveOtoShortAddress")
    expect(source).not.toMatch(
      /resolveOperationalAddressWithOto|@\/lib\/db|repository|insertOne|updateOne|bulkWrite/
    )
  })
})
