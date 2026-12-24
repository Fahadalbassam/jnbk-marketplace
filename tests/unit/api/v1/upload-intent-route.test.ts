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

import { POST } from "@/app/api/v1/uploads/intents/route"
import { parseInternalUserId } from "@/lib/db/object-id"
import { SERVICE_MEDIA_MAX_SOURCE_BYTES } from "@/lib/uploads/policy"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const SERVICE_ID = "20000000-0000-4000-8000-000000000777"
const REQUEST_ID = "request-upload-intent-route"
const IDEMPOTENCY_KEY = "upload-intent-key-0001"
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
      correlationId: "correlation-upload-intent-route",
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
      actionId: "service-media-upload-intent",
    }),
  })
}

function intentBody(overrides: Record<string, unknown> = {}) {
  return Object.freeze({
    parent: Object.freeze({ type: "service_gig", id: SERVICE_ID }),
    purpose: "service_media",
    filename: "cover.png",
    declaredMimeType: "image/png",
    declaredSizeBytes: 1024,
    ...overrides,
  })
}

function postRequest(
  body: Record<string, unknown> = intentBody(),
  headers: Record<string, string> = { "Idempotency-Key": IDEMPOTENCY_KEY }
) {
  return new Request("http://localhost:3000/api/v1/uploads/intents", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  })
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
  mocks.guard.mockResolvedValue(guardSuccess(intentBody()))
  mocks.mobileGuard.mockResolvedValue(guardSuccess(intentBody()))
  mocks.db.mockReturnValue(Object.freeze({ marker: "db" }))
  mocks.connectMongo.mockResolvedValue(Object.freeze({ db: mocks.db }))
})

describe("POST /api/v1/uploads/intents", () => {
  it("fails FEATURE_UNAVAILABLE in default production composition before writes", async () => {
    const response = await POST(postRequest())
    const payload = await response.json()

    expect(response.status).toBe(503)
    expect(payload.error.code).toBe("FEATURE_UNAVAILABLE")
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "service-media-upload-intent",
      rateLimitCost: 1,
      jsonLimits: expect.objectContaining({ maxBytes: 4096 }),
      additionalRateLimitPolicies: expect.any(Array),
    })
  })

  it("selects the mobile bearer guard without invoking browser CSRF authority", async () => {
    const response = await POST(
      postRequest(intentBody(), {
        authorization: "Bearer mobile-access-token",
        "Idempotency-Key": IDEMPOTENCY_KEY,
      })
    )

    expect(response.status).toBe(503)
    expect(mocks.guard).not.toHaveBeenCalled()
    expect(mocks.mobileGuard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "service-media-upload-intent",
      parseJson: true,
      requireIdempotency: true,
      jsonLimits: expect.objectContaining({ maxBytes: 4096 }),
      ratePolicies: expect.any(Array),
    })
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it.each([
    ["missing auth", 401, "AUTHENTICATION_REQUIRED"],
    ["disabled account", 403, "ACCOUNT_STATE_DENIED"],
    ["cross-site request", 403, "ORIGIN_DENIED"],
    ["rate limit", 429, "RATE_LIMITED"],
    ["guard dependency", 503, "DEPENDENCY_UNAVAILABLE"],
  ])(
    "passes through %s guard rejection before runtime work",
    async (_scenario, status, code) => {
      mocks.guard.mockResolvedValueOnce({
        ok: false,
        response: apiError(status, code),
      })

      const response = await POST(postRequest())

      expect(response.status).toBe(status)
      expect(mocks.connectMongo).not.toHaveBeenCalled()
    }
  )

  it("rejects invalid idempotency keys before dependency work", async () => {
    const response = await POST(postRequest(intentBody(), {}))
    const payload = await response.json()

    expect(response.status).toBe(400)
    expect(payload.error.code).toBe("IDEMPOTENCY_KEY_REQUIRED")
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("rejects disallowed MIME types and oversize declared bytes after guard", async () => {
    const gifBody = intentBody({ declaredMimeType: "image/gif" })
    mocks.guard.mockResolvedValueOnce(guardSuccess(gifBody))
    const gif = await POST(postRequest(gifBody))
    expect(gif.status).toBe(422)
    expect((await gif.json()).error.code).toBe("VALIDATION_FAILED")

    const oversizeBody = intentBody({
      declaredSizeBytes: SERVICE_MEDIA_MAX_SOURCE_BYTES + 1,
    })
    mocks.guard.mockResolvedValueOnce(guardSuccess(oversizeBody))
    const oversize = await POST(postRequest(oversizeBody))
    expect(oversize.status).toBe(422)
    expect((await oversize.json()).error.code).toBe("VALIDATION_FAILED")
  })

  it("does not leak storage secrets in error responses", async () => {
    const response = await POST(postRequest())
    const text = await response.text()

    expect(text).not.toMatch(/object[-_ ]?key|bucket|r2|cloudmersive|sha256/i)
  })
})
