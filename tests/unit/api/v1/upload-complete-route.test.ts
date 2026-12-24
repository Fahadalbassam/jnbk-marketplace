import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  accountFailureResponse: vi.fn(),
  dependencyResponse: vi.fn(),
  internalResponse: vi.fn(),
  getAuthenticatedContext: vi.fn(),
  guard: vi.fn(),
  mobileGuard: vi.fn(),
  connectMongo: vi.fn(),
  db: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  accountApiContextFailureResponse: mocks.accountFailureResponse,
  accountApiDependencyUnavailableResponse: mocks.dependencyResponse,
  accountApiInternalErrorResponse: mocks.internalResponse,
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedContext,
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/api/v1/api-mobile-request-guard", () => ({
  runMobileBearerRequestGuard: mocks.mobileGuard,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

import { POST } from "@/app/api/v1/uploads/[uploadId]/complete/route"
import { parseInternalUserId } from "@/lib/db/object-id"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const UPLOAD_ID = "44444444-4444-4444-8444-444444444444"
const REQUEST_ID = "request-upload-complete-route"
const NOW = new Date("2026-08-30T09:21:00.000Z")
const CURSOR_SECRET = "upload-idempotency-secret-v1"

function apiError(status: number, code: string, requestId = REQUEST_ID) {
  return Response.json(
    { error: { code, message: "Safe error.", requestId } },
    { status }
  )
}

function authenticatedContext() {
  return {
    ok: true as const,
    config: {
      runtime: { appEnv: "test" as const },
      mongodb: { dbName: "jnbk-test" },
      session: { secret: CURSOR_SECRET },
      idempotency: { fingerprintKey: CURSOR_SECRET },
    },
    repositories: {},
    repositoryContext: {
      requestId: REQUEST_ID,
      correlationId: "correlation-upload-complete-route",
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
    webSessionRef: "web-session",
    webSession: {},
  }
}

function guardSuccess(body: Record<string, unknown>) {
  return Object.freeze({
    ok: true as const,
    requestId: REQUEST_ID,
    auth: authenticatedContext(),
    body,
    rateLimit: Object.freeze({ outcome: "allowed" as const }),
    metadata: Object.freeze({
      targetOrigin: "http://localhost:3000",
      networkDigest: "network-digest",
      actionId: "service-media-upload-complete",
    }),
  })
}

function postRequest(
  body: Record<string, unknown> = { expectedUploadVersion: 1 }
) {
  return new Request(
    `http://localhost:3000/api/v1/uploads/${UPLOAD_ID}/complete`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": "upload-complete-key-0001",
      },
      body: JSON.stringify(body),
    }
  )
}

function routeContext() {
  return Object.freeze({ params: Promise.resolve({ uploadId: UPLOAD_ID }) })
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.accountFailureResponse.mockImplementation((failure) =>
    apiError(failure.status, failure.code, failure.requestId)
  )
  mocks.dependencyResponse.mockImplementation((requestId) =>
    apiError(503, "DEPENDENCY_UNAVAILABLE", requestId)
  )
  mocks.internalResponse.mockImplementation((requestId) =>
    apiError(500, "INTERNAL_ERROR", requestId)
  )
  mocks.getAuthenticatedContext.mockResolvedValue(authenticatedContext())
  mocks.guard.mockResolvedValue(guardSuccess({ expectedUploadVersion: 1 }))
  mocks.mobileGuard.mockResolvedValue(
    guardSuccess({ expectedUploadVersion: 1 })
  )
  mocks.db.mockReturnValue(Object.freeze({ marker: "db" }))
  mocks.connectMongo.mockResolvedValue(Object.freeze({ db: mocks.db }))
})

describe("POST /api/v1/uploads/[uploadId]/complete", () => {
  it("fails FEATURE_UNAVAILABLE in default production composition", async () => {
    const response = await POST(postRequest(), routeContext())
    const payload = await response.json()

    expect(response.status).toBe(503)
    expect(payload.error.code).toBe("FEATURE_UNAVAILABLE")
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "service-media-upload-complete",
      rateLimitCost: 1,
      jsonLimits: expect.objectContaining({ maxBytes: 4096 }),
      additionalRateLimitPolicies: expect.any(Array),
    })
  })

  it.each([
    ["missing auth", 401, "AUTHENTICATION_REQUIRED"],
    ["disabled account", 403, "ACCOUNT_STATE_DENIED"],
    ["cross-site request", 403, "ORIGIN_DENIED"],
    ["rate limit", 429, "RATE_LIMITED"],
  ])(
    "passes through %s guard rejection before awaiting upload id",
    async (_scenario, status, code) => {
      mocks.guard.mockResolvedValueOnce({
        ok: false,
        response: apiError(status, code),
      })

      const response = await POST(postRequest(), routeContext())

      expect(response.status).toBe(status)
      expect(mocks.connectMongo).not.toHaveBeenCalled()
    }
  )

  it("rejects malformed completion bodies after guard", async () => {
    mocks.guard.mockResolvedValueOnce(
      guardSuccess({ expectedUploadVersion: "1" })
    )

    const response = await POST(
      postRequest({ expectedUploadVersion: "1" }),
      routeContext()
    )
    const payload = await response.json()

    expect(response.status).toBe(422)
    expect(payload.error.code).toBe("VALIDATION_FAILED")
  })

  it("selects the mobile bearer guard without invoking browser CSRF authority", async () => {
    const request = postRequest()
    request.headers.set("authorization", "Bearer mobile-access-token")

    const response = await POST(request, routeContext())

    expect(response.status).toBe(503)
    expect(mocks.guard).not.toHaveBeenCalled()
    expect(mocks.mobileGuard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "service-media-upload-complete",
      parseJson: true,
      requireIdempotency: true,
      jsonLimits: expect.objectContaining({ maxBytes: 4096 }),
      ratePolicies: expect.any(Array),
    })
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("requires idempotency and a canonical upload id before dependency work", async () => {
    const missingKeyRequest = postRequest()
    missingKeyRequest.headers.delete("Idempotency-Key")
    const missingKey = await POST(missingKeyRequest, routeContext())
    expect(missingKey.status).toBe(400)
    expect((await missingKey.json()).error.code).toBe(
      "IDEMPOTENCY_KEY_REQUIRED"
    )

    const malformed = await POST(
      postRequest(),
      Object.freeze({ params: Promise.resolve({ uploadId: "not-a-uuid" }) })
    )
    expect(malformed.status).toBe(422)
    expect((await malformed.json()).error.code).toBe("VALIDATION_FAILED")
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("does not leak storage secrets in failure responses", async () => {
    const response = await POST(postRequest(), routeContext())
    const text = await response.text()

    expect(text).not.toMatch(/object[-_ ]?key|bucket|r2|cloudmersive|sha256/i)
  })
})
