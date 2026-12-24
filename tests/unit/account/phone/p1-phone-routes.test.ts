import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  accountFailure: vi.fn(),
  dependencyFailure: vi.fn(),
  getAuthenticatedContext: vi.fn(),
  guard: vi.fn(),
  loadRuntime: vi.fn(),
  loadStatus: vi.fn(),
  start: vi.fn(),
  verify: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  accountApiContextFailureResponse: mocks.accountFailure,
  accountApiDependencyUnavailableResponse: mocks.dependencyFailure,
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedContext,
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock(
  "@/lib/api/v1/account-phone-verification-route",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/lib/api/v1/account-phone-verification-route")
    >()),
    loadAccountPhoneVerificationRuntime: mocks.loadRuntime,
  })
)

vi.mock(
  "@/lib/account/phone-verification/application",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("@/lib/account/phone-verification/application")
    >()),
    loadAccountPhoneVerificationStatus: mocks.loadStatus,
    startPhoneVerification: mocks.start,
    verifyPhoneVerification: mocks.verify,
  })
)

import { GET as statusGet } from "@/app/api/v1/account/phone-verification/route"
import { POST as sendPost } from "@/app/api/v1/account/phone-verification/send/route"
import { POST as verifyPost } from "@/app/api/v1/account/phone-verification/verify/route"
import {
  PHONE_SEND_JSON_LIMITS,
  PHONE_VERIFICATION_SEND_ACTION,
  PHONE_VERIFICATION_VERIFY_ACTION,
  PHONE_VERIFY_JSON_LIMITS,
} from "@/lib/api/v1/account-phone-verification-route"
import { parseInternalUserId } from "@/lib/db/object-id"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000601")
const REQUEST_ID = "request-phone-route"
const NOW = new Date("2026-08-21T18:30:00.000Z")
const IDEMPOTENCY_KEY = "phone-send-key-0001"
const CHALLENGE_ID = "00000000-0000-4000-8000-000000000602"

function apiError(status: number, code: string) {
  return Response.json(
    { error: { code, message: "Safe error.", requestId: REQUEST_ID } },
    { status }
  )
}

function authenticatedContext() {
  return {
    ok: true as const,
    config: {
      mongodb: { dbName: "jnbk_v2_test" },
      idempotency: { fingerprintKey: "phone-route-idempotency-key-v1" },
    },
    repositories: { users: {}, unsafeCommandIdempotency: {} },
    repositoryContext: {
      requestId: REQUEST_ID,
      correlationId: "correlation-phone-route",
      actorUserId: OWNER,
      securityVersion: 1,
    },
    principal: {
      userId: OWNER,
      accountState: "enabled" as const,
      onboardingState: "in_progress" as const,
      locale: "en" as const,
      identityLinkId: "identity-link",
      authenticatedAt: NOW,
    },
    securityVersion: 1,
    webSessionRef: "web-session-ref",
    webSession: {},
  }
}

const runtime = Object.freeze({
  credentialBinding: Object.freeze({
    type: "WEB_SESSION" as const,
    referenceDigest: "b".repeat(64),
  }),
  application: Object.freeze({ marker: "phone-runtime" }),
})

function guardSuccess(body: Record<string, unknown> | null) {
  return Object.freeze({
    ok: true as const,
    requestId: REQUEST_ID,
    auth: authenticatedContext(),
    body,
    rateLimit: Object.freeze({ outcome: "allowed" as const }),
    metadata: Object.freeze({
      targetOrigin: "http://localhost:3000",
      networkDigest: "a".repeat(32),
      actionId: "account.phone-verification",
    }),
  })
}

function sendRequest(
  headers: Record<string, string> = { "Idempotency-Key": IDEMPOTENCY_KEY }
) {
  return new Request(
    "http://localhost:3000/api/v1/account/phone-verification/send",
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ phone: "0551234567" }),
    }
  )
}

function verifyRequest() {
  return new Request(
    "http://localhost:3000/api/v1/account/phone-verification/verify",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ challengeId: CHALLENGE_ID, code: "123456" }),
    }
  )
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.resetAllMocks()
  mocks.accountFailure.mockImplementation((failure) =>
    apiError(failure.status, failure.code)
  )
  mocks.dependencyFailure.mockImplementation(() =>
    apiError(503, "DEPENDENCY_UNAVAILABLE")
  )
  mocks.getAuthenticatedContext.mockResolvedValue(authenticatedContext())
  mocks.guard.mockResolvedValue(guardSuccess({ phone: "0551234567" }))
  mocks.loadRuntime.mockResolvedValue(runtime)
  mocks.loadStatus.mockResolvedValue({
    ok: true,
    value: { status: "UNVERIFIED", canSend: true },
  })
  mocks.start.mockResolvedValue({
    ok: true,
    outcome: "PENDING",
    providerCalled: false,
    challenge: {
      challengeId: CHALLENGE_ID,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      status: "PENDING",
      maskedPhone: "+9665****4567",
      expiresAt: new Date(NOW.getTime() + 300_000).toISOString(),
      resendAfter: new Date(NOW.getTime() + 300_000).toISOString(),
      attemptsRemaining: 5,
    },
  })
  mocks.verify.mockResolvedValue({
    ok: true,
    maskedPhone: "+9665****4567",
    verifiedAt: NOW.toISOString(),
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("GET /api/v1/account/phone-verification", () => {
  it.each([
    [401, "AUTHENTICATION_REQUIRED"],
    [403, "ACCOUNT_STATE_DENIED"],
    [503, "DEPENDENCY_UNAVAILABLE"],
  ])("passes through account authority %s/%s", async (status, code) => {
    mocks.getAuthenticatedContext.mockResolvedValueOnce({
      ok: false,
      requestId: REQUEST_ID,
      status,
      code,
      message: "Safe failure.",
    })

    const response = await statusGet(
      new Request("http://localhost:3000/api/v1/account/phone-verification")
    )

    expect(response.status).toBe(status)
    expect(mocks.loadRuntime).not.toHaveBeenCalled()
    expect(mocks.loadStatus).not.toHaveBeenCalled()
  })

  it("returns the narrow owner-only unverified DTO", async () => {
    const response = await statusGet(
      new Request("http://localhost:3000/api/v1/account/phone-verification")
    )
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual({ status: "UNVERIFIED", canSend: true })
    expect(mocks.loadStatus).toHaveBeenCalledWith(
      { ownerUserId: OWNER, now: NOW },
      runtime.application
    )
  })

  it("returns pending and verified projections without internal authority", async () => {
    for (const value of [
      {
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: "+9665****4567",
        retryAfterSeconds: 300,
        challengeExpiresAt: new Date(NOW.getTime() + 300_000).toISOString(),
      },
      {
        status: "VERIFIED",
        canSend: false,
        maskedPhone: "+9665****4567",
        verifiedAt: NOW.toISOString(),
      },
    ]) {
      mocks.loadStatus.mockResolvedValueOnce({ ok: true, value })
      const response = await statusGet(
        new Request("http://localhost:3000/api/v1/account/phone-verification")
      )
      const serialized = JSON.stringify(await response.json())
      expect(serialized).not.toMatch(
        /canonicalPhone|provider|credential|digest|securityVersion|challengeId/i
      )
      expect(serialized).not.toContain("+966551234567")
    }
  })

  it("rejects all query parameters after authentication", async () => {
    const response = await statusGet(
      new Request(
        "http://localhost:3000/api/v1/account/phone-verification?userId=foreign"
      )
    )
    expect(response.status).toBe(400)
    expect(mocks.loadRuntime).not.toHaveBeenCalled()
  })
})

describe("POST /api/v1/account/phone-verification/send", () => {
  it("uses the browser CSRF/origin/strict-JSON guard before runtime", async () => {
    const request = sendRequest()
    const response = await sendPost(request)

    expect(response.status).toBe(200)
    expect(request.bodyUsed).toBe(false)
    expect(mocks.guard).toHaveBeenCalledWith(request, {
      actionId: PHONE_VERIFICATION_SEND_ACTION,
      rateLimitCost: 1,
      jsonLimits: PHONE_SEND_JSON_LIMITS,
    })
  })

  it.each([
    [401, "AUTHENTICATION_REQUIRED"],
    [403, "ACCOUNT_STATE_DENIED"],
    [403, "ORIGIN_DENIED"],
    [415, "CONTENT_TYPE_UNSUPPORTED"],
    [413, "PAYLOAD_TOO_LARGE"],
    [400, "REQUEST_INVALID"],
    [429, "RATE_LIMITED"],
    [503, "DEPENDENCY_UNAVAILABLE"],
  ])("passes through guarded failure %s/%s", async (status, code) => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: apiError(status, code),
    })
    const response = await sendPost(sendRequest())
    expect(response.status).toBe(status)
    expect(mocks.loadRuntime).not.toHaveBeenCalled()
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it.each([
    [{ phone: "0551234567", userId: "foreign" }],
    [{ phone: "0551234567", unknown: true }],
    [{}],
  ])("rejects strict payload %# before runtime", async (body) => {
    mocks.guard.mockResolvedValueOnce(guardSuccess(body))
    const response = await sendPost(sendRequest())
    expect(response.status).toBe(422)
    expect(mocks.loadRuntime).not.toHaveBeenCalled()
  })

  it.each([
    [{}, "IDEMPOTENCY_KEY_REQUIRED"],
    [{ "Idempotency-Key": "bad key" }, "IDEMPOTENCY_KEY_INVALID"],
  ])("requires a valid action idempotency key", async (headers, code) => {
    const response = await sendPost(sendRequest(headers))
    const payload = await response.json()
    expect(response.status).toBe(400)
    expect(payload.error.code).toBe(code)
    expect(mocks.loadRuntime).not.toHaveBeenCalled()
  })

  it("passes only normalized application input and emits a safe pending DTO", async () => {
    const response = await sendPost(sendRequest())
    const payload = await response.json()

    expect(mocks.start).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerUserId: OWNER,
        networkDigest: "a".repeat(32),
        credentialBinding: runtime.credentialBinding,
        idempotencyKeyFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
      { phone: "0551234567" },
      runtime.application
    )
    expect(payload.data).toEqual({
      status: "PENDING",
      challengeId: CHALLENGE_ID,
      pendingMaskedPhone: "+9665****4567",
      canSend: false,
      retryAfterSeconds: 300,
      challengeExpiresAt: new Date(NOW.getTime() + 300_000).toISOString(),
    })
    expect(JSON.stringify(payload)).not.toMatch(
      /providerCalled|attemptsRemaining|canonicalPhone|restrictedPhone|digest/i
    )
    expect(JSON.stringify(payload)).not.toContain("+966551234567")
  })

  it("returns idempotent verified truth without a challenge", async () => {
    mocks.start.mockResolvedValueOnce({
      ok: true,
      outcome: "VERIFIED",
      maskedPhone: "+9665****4567",
      verifiedAt: NOW.toISOString(),
      providerCalled: false,
    })
    const payload = await (await sendPost(sendRequest())).json()
    expect(payload.data).toEqual({
      status: "VERIFIED",
      maskedPhone: "+9665****4567",
      verifiedAt: NOW.toISOString(),
      canSend: false,
    })
    expect(payload.data).not.toHaveProperty("challengeId")
  })

  it.each([
    ["PHONE_INVALID", 422],
    ["PHONE_CHANGE_REQUIRES_STEP_UP", 403],
    ["PHONE_VERIFICATION_PROVIDER_REJECTED", 422],
    ["PHONE_VERIFICATION_PROVIDER_UNAVAILABLE", 503],
    ["PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR", 503],
    ["PHONE_VERIFICATION_AMBIGUOUS_RESULT", 503],
    ["IDEMPOTENCY_CONFLICT", 409],
    ["WRITE_OUTCOME_UNCERTAIN", 409],
  ])("maps safe failure %s", async (code, status) => {
    mocks.start.mockResolvedValueOnce({ ok: false, code })
    const response = await sendPost(sendRequest())
    const serialized = await response.text()
    expect(response.status).toBe(status)
    expect(serialized).not.toMatch(/0551234567|authentica\.sa|api.?key|otp/i)
  })

  it("treats an unexpected command throw as outcome-uncertain", async () => {
    mocks.start.mockRejectedValueOnce(new Error("private dependency detail"))
    const response = await sendPost(sendRequest())
    const text = await response.text()
    expect(response.status).toBe(409)
    expect(text).toContain("WRITE_OUTCOME_UNCERTAIN")
    expect(text).not.toContain("private dependency detail")
  })
})

describe("POST /api/v1/account/phone-verification/verify", () => {
  beforeEach(() => {
    mocks.guard.mockResolvedValue(
      guardSuccess({ challengeId: CHALLENGE_ID, code: "123456" })
    )
  })

  it("uses the mutation guard and translates browser code only at the application boundary", async () => {
    const request = verifyRequest()
    const response = await verifyPost(request)

    expect(response.status).toBe(200)
    expect(request.bodyUsed).toBe(false)
    expect(mocks.guard).toHaveBeenCalledWith(request, {
      actionId: PHONE_VERIFICATION_VERIFY_ACTION,
      rateLimitCost: 1,
      jsonLimits: PHONE_VERIFY_JSON_LIMITS,
    })
    expect(mocks.verify).toHaveBeenCalledWith(
      expect.objectContaining({ ownerUserId: OWNER }),
      { challengeId: CHALLENGE_ID, otp: "123456" },
      runtime.application
    )
  })

  it.each([
    [401, "AUTHENTICATION_REQUIRED"],
    [403, "ACCOUNT_STATE_DENIED"],
    [403, "ORIGIN_DENIED"],
    [415, "CONTENT_TYPE_UNSUPPORTED"],
    [413, "PAYLOAD_TOO_LARGE"],
    [400, "REQUEST_INVALID"],
    [429, "RATE_LIMITED"],
    [503, "DEPENDENCY_UNAVAILABLE"],
  ])("passes through verify guarded failure %s/%s", async (status, code) => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: apiError(status, code),
    })
    const response = await verifyPost(verifyRequest())
    expect(response.status).toBe(status)
    expect(mocks.loadRuntime).not.toHaveBeenCalled()
    expect(mocks.verify).not.toHaveBeenCalled()
  })

  it.each([
    [{ challengeId: CHALLENGE_ID, code: "123456", userId: "foreign" }],
    [{ challengeId: "bad id", code: "123456" }],
    [{ challengeId: CHALLENGE_ID, code: "" }],
    [{ challengeId: CHALLENGE_ID, code: "١٢٣٤٥٦" }],
  ])("rejects strict verification payload %#", async (body) => {
    mocks.guard.mockResolvedValueOnce(guardSuccess(body))
    const response = await verifyPost(verifyRequest())
    expect(response.status).toBe(422)
    expect(mocks.loadRuntime).not.toHaveBeenCalled()
  })

  it("returns the same safe not-found response for unknown or wrong-owner challenges", async () => {
    for (const scenario of ["unknown", "wrong-owner"]) {
      mocks.verify.mockResolvedValueOnce({
        ok: false,
        code: "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND",
      })
      const response = await verifyPost(verifyRequest())
      const payload = await response.json()
      expect(response.status, scenario).toBe(404)
      expect(payload.error.code).toBe("PHONE_VERIFICATION_CHALLENGE_NOT_FOUND")
    }
  })

  it.each([
    ["PHONE_VERIFICATION_INVALID_CODE", 422],
    ["PHONE_VERIFICATION_EXPIRED", 409],
    ["PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED", 409],
    ["PHONE_VERIFICATION_PROVIDER_REJECTED", 422],
    ["PHONE_VERIFICATION_PROVIDER_UNAVAILABLE", 503],
    ["PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR", 503],
    ["PHONE_VERIFICATION_AMBIGUOUS_RESULT", 503],
    ["PHONE_CHANGE_REQUIRES_STEP_UP", 403],
    ["WRITE_OUTCOME_UNCERTAIN", 409],
  ])("maps verification failure %s", async (code, status) => {
    mocks.verify.mockResolvedValueOnce({ ok: false, code })
    const response = await verifyPost(verifyRequest())
    const serialized = await response.text()
    expect(response.status).toBe(status)
    expect(serialized).not.toMatch(/123456|canonicalPhone|providerReference/i)
  })

  it("sets a bounded Retry-After for specialized phone rate limits", async () => {
    mocks.verify.mockResolvedValueOnce({
      ok: false,
      code: "PHONE_VERIFICATION_RATE_LIMITED",
      retryAfterSeconds: 45,
    })
    const response = await verifyPost(verifyRequest())
    expect(response.status).toBe(429)
    expect(response.headers.get("retry-after")).toBe("45")
  })

  it("treats an unexpected verify throw as outcome-uncertain", async () => {
    mocks.verify.mockRejectedValueOnce(new Error("private provider detail"))
    const response = await verifyPost(verifyRequest())
    const text = await response.text()
    expect(response.status).toBe(409)
    expect(text).toContain("WRITE_OUTCOME_UNCERTAIN")
    expect(text).not.toContain("private provider detail")
  })

  it("returns only verified account truth on success and duplicate replay", async () => {
    for (const scenario of ["first", "replay"]) {
      const response = await verifyPost(verifyRequest())
      const payload = await response.json()
      expect(response.status, scenario).toBe(200)
      expect(payload.data).toEqual({
        status: "VERIFIED",
        maskedPhone: "+9665****4567",
        verifiedAt: NOW.toISOString(),
        canSend: false,
      })
      expect(JSON.stringify(payload)).not.toMatch(
        /challengeId|otp|provider|digest|securityVersion/i
      )
    }
  })
})
