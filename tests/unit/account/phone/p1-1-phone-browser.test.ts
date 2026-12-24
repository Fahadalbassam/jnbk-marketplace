import { afterEach, describe, expect, it, vi } from "vitest"

import {
  ACCOUNT_PHONE_SMS_OTP_LENGTH,
  ACCOUNT_PHONE_VERIFICATION_SEND_PATH,
  ACCOUNT_PHONE_VERIFICATION_STATUS_PATH,
  ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH,
  fetchAccountPhoneVerificationStatus,
  isConvenientSaudiMobileInput,
  looksLikeFullPersistedSaudiPhone,
  mapPhoneVerificationErrorCode,
  parseAccountPhoneVerificationStatus,
  parsePhoneVerificationSendSuccess,
  sendAccountPhoneVerification,
  verifyAccountPhoneVerification,
} from "@/lib/account/phone-verification/browser"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"

vi.mock("@/lib/security/browser-csrf", () => ({
  getBrowserMutationCsrfHeader: vi.fn(async () =>
    Object.freeze({ "X-JNBK-CSRF": "csrf-token" })
  ),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const MASKED = "+9665****1234"
const FULL = "+966512345678"

function successEnvelope(data: unknown): string {
  return JSON.stringify({
    data,
    meta: {
      apiVersion: "v1",
      requestId: "req_1",
      serverTime: "2026-08-23T00:00:00.000Z",
    },
  })
}

function errorEnvelope(code: string, message = "internal diagnostic"): string {
  return JSON.stringify({
    error: { code, message, requestId: "req_1" },
    meta: {
      apiVersion: "v1",
      requestId: "req_1",
      serverTime: "2026-08-23T00:00:00.000Z",
    },
  })
}

describe("P1.1 phone browser contract", () => {
  it("uses a 6-digit SMS OTP presentation length matching Authentica", () => {
    expect(ACCOUNT_PHONE_SMS_OTP_LENGTH).toBe(6)
  })

  it("treats Saudi convenience forms as client-only validation", () => {
    expect(isConvenientSaudiMobileInput("0512345678")).toBe(true)
    expect(isConvenientSaudiMobileInput("+966512345678")).toBe(true)
    expect(isConvenientSaudiMobileInput("05 1234 5678")).toBe(true)
    expect(isConvenientSaudiMobileInput("not-a-phone")).toBe(false)
  })

  it("rejects a full persisted phone as a display mask", () => {
    expect(looksLikeFullPersistedSaudiPhone(FULL)).toBe(true)
    expect(looksLikeFullPersistedSaudiPhone(MASKED)).toBe(false)
    const parsed = parseAccountPhoneVerificationStatus({
      status: "VERIFIED",
      canSend: false,
      maskedPhone: FULL,
    })
    expect(parsed).toEqual({ status: "VERIFIED", canSend: false })
    expect(parsed && "maskedPhone" in parsed && parsed.maskedPhone).toBeFalsy()
  })

  it("parses unverified, pending, and verified safe DTOs", () => {
    expect(
      parseAccountPhoneVerificationStatus({
        status: "UNVERIFIED",
        canSend: true,
      })
    ).toEqual({ status: "UNVERIFIED", canSend: true })

    expect(
      parseAccountPhoneVerificationStatus({
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: MASKED,
        retryAfterSeconds: 120,
        challengeExpiresAt: "2026-08-23T00:05:00.000Z",
        challengeId: "should-not-be-copied",
      })
    ).toEqual({
      status: "PENDING",
      canSend: false,
      pendingMaskedPhone: MASKED,
      retryAfterSeconds: 120,
      challengeExpiresAt: "2026-08-23T00:05:00.000Z",
    })

    expect(
      parseAccountPhoneVerificationStatus({
        status: "VERIFIED",
        canSend: false,
        maskedPhone: MASKED,
        verifiedAt: "2026-08-22T10:00:00.000Z",
      })
    ).toEqual({
      status: "VERIFIED",
      canSend: false,
      maskedPhone: MASKED,
      verifiedAt: "2026-08-22T10:00:00.000Z",
    })
  })

  it("does not keep challenge identity from a GET payload", () => {
    const parsed = parseAccountPhoneVerificationStatus({
      status: "PENDING",
      canSend: false,
      pendingMaskedPhone: MASKED,
      retryAfterSeconds: 30,
      challengeExpiresAt: "2026-08-23T00:05:00.000Z",
      challengeId: "challenge_secret",
    })
    expect(parsed && "challengeId" in parsed).toBe(false)
  })

  it("keeps challengeId only from a SEND success payload", () => {
    const parsed = parsePhoneVerificationSendSuccess({
      status: "PENDING",
      canSend: false,
      challengeId: "challenge_ok",
      pendingMaskedPhone: MASKED,
      retryAfterSeconds: 300,
      challengeExpiresAt: "2026-08-23T00:05:00.000Z",
    })
    expect(parsed).toMatchObject({
      status: "PENDING",
      challengeId: "challenge_ok",
    })
  })

  it("maps application error codes to polished UX keys", () => {
    expect(
      mapPhoneVerificationErrorCode(API_ERROR_CODES.PHONE_VERIFICATION_INVALID_CODE)
    ).toBe("invalid_code")
    expect(
      mapPhoneVerificationErrorCode(API_ERROR_CODES.PHONE_VERIFICATION_EXPIRED)
    ).toBe("expired")
    expect(
      mapPhoneVerificationErrorCode(
        API_ERROR_CODES.PHONE_VERIFICATION_RATE_LIMITED
      )
    ).toBe("rate_limited")
    expect(
      mapPhoneVerificationErrorCode(
        API_ERROR_CODES.PHONE_VERIFICATION_PROVIDER_UNAVAILABLE
      )
    ).toBe("provider_unavailable")
    expect(
      mapPhoneVerificationErrorCode(API_ERROR_CODES.PHONE_INVALID)
    ).toBe("validation")
    expect(mapPhoneVerificationErrorCode("AUTHENTICA_DOWN")).toBe(
      "provider_unavailable"
    )
  })

  it("GETs the canonical status path with no query string", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo) => {
      expect(String(input)).toBe(ACCOUNT_PHONE_VERIFICATION_STATUS_PATH)
      return new Response(
        successEnvelope({ status: "UNVERIFIED", canSend: true }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    })
    vi.stubGlobal("fetch", fetchMock)
    const result = await fetchAccountPhoneVerificationStatus()
    expect(result).toEqual({
      ok: true,
      status: { status: "UNVERIFIED", canSend: true },
    })
  })

  it("POSTs SEND without placing the phone in the URL", async () => {
    const fetchMock = vi.fn(
      async (...args: [input: RequestInfo | URL, init?: RequestInit]) => {
        const [input] = args
        expect(String(input)).toBe(ACCOUNT_PHONE_VERIFICATION_SEND_PATH)
        expect(String(input)).not.toContain("05")
        expect(String(input)).not.toContain("966")
        return new Response(
          successEnvelope({
            status: "PENDING",
            canSend: false,
            challengeId: "challenge_ok",
            pendingMaskedPhone: MASKED,
            retryAfterSeconds: 300,
            challengeExpiresAt: "2026-08-23T00:05:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      }
    )
    vi.stubGlobal("fetch", fetchMock)
    const result = await sendAccountPhoneVerification("0512345678")
    expect(result.ok).toBe(true)
    const init = fetchMock.mock.calls[0]?.[1]
    if (!init) {
      throw new Error("SEND fetch was missing RequestInit")
    }
    expect(JSON.parse(String(init.body))).toEqual({ phone: "0512345678" })
    expect(init.headers).toMatchObject({
      "Idempotency-Key": expect.stringMatching(/^[0-9a-f]{32}$/u),
    })
  })

  it("maps SEND validation, rate limit, and provider failures", async () => {
    vi.stubGlobal("fetch", async () => {
      return new Response(errorEnvelope(API_ERROR_CODES.PHONE_INVALID), {
        status: 422,
        headers: { "Content-Type": "application/json" },
      })
    })
    expect(await sendAccountPhoneVerification("0512345678")).toEqual({
      ok: false,
      error: "validation",
    })

    vi.stubGlobal("fetch", async () => {
      return new Response(
        errorEnvelope(API_ERROR_CODES.PHONE_VERIFICATION_RATE_LIMITED),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": "45",
          },
        }
      )
    })
    expect(await sendAccountPhoneVerification("0512345678")).toEqual({
      ok: false,
      error: "rate_limited",
      retryAfterSeconds: 45,
    })

    vi.stubGlobal("fetch", async () => {
      return new Response(
        errorEnvelope(
          API_ERROR_CODES.PHONE_VERIFICATION_PROVIDER_UNAVAILABLE,
          "Authentica timeout"
        ),
        { status: 503, headers: { "Content-Type": "application/json" } }
      )
    })
    const unavailable = await sendAccountPhoneVerification("0512345678")
    expect(unavailable).toEqual({
      ok: false,
      error: "provider_unavailable",
    })
    expect(JSON.stringify(unavailable)).not.toContain("Authentica")
  })

  it("POSTs VERIFY to the canonical route and maps invalid/expired OTP", async () => {
    vi.stubGlobal("fetch", async (input: RequestInfo) => {
      expect(String(input)).toBe(ACCOUNT_PHONE_VERIFICATION_VERIFY_PATH)
      return new Response(
        errorEnvelope(API_ERROR_CODES.PHONE_VERIFICATION_INVALID_CODE),
        { status: 422, headers: { "Content-Type": "application/json" } }
      )
    })
    expect(await verifyAccountPhoneVerification("challenge_ok", "123456")).toEqual(
      {
        ok: false,
        error: "invalid_code",
      }
    )

    vi.stubGlobal("fetch", async () => {
      return new Response(
        errorEnvelope(API_ERROR_CODES.PHONE_VERIFICATION_EXPIRED),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )
    })
    expect(await verifyAccountPhoneVerification("challenge_ok", "123456")).toEqual(
      {
        ok: false,
        error: "expired",
      }
    )
  })
})
