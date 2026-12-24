import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  accountFailureResponse: vi.fn(),
  dependencyResponse: vi.fn(),
  internalResponse: vi.fn(),
  getAuthenticatedContext: vi.fn(),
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

vi.mock("@/lib/api/v1/api-mobile-request-guard", () => ({
  runMobileBearerRequestGuard: mocks.mobileGuard,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

import { GET } from "@/app/api/v1/uploads/[uploadId]/route"
import { parseInternalUserId } from "@/lib/db/object-id"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const UPLOAD_ID = "44444444-4444-4444-8444-444444444444"
const REQUEST_ID = "request-upload-status-route"
const NOW = new Date("2026-08-30T09:21:00.000Z")
const CURSOR_SECRET = "upload-idempotency-secret-v1"

function apiError(status: number, code: string, requestId = REQUEST_ID) {
  return Response.json(
    { error: { code, message: "Safe error.", requestId } },
    { status }
  )
}

function authenticatedContext() {
  return Object.freeze({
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
      correlationId: "correlation-upload-status-route",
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
  mocks.mobileGuard.mockResolvedValue({
    ok: true as const,
    requestId: REQUEST_ID,
    auth: authenticatedContext(),
    rateLimit: Object.freeze({ outcome: "allowed" as const }),
  })
  mocks.db.mockReturnValue(Object.freeze({ marker: "db" }))
  mocks.connectMongo.mockResolvedValue(Object.freeze({ db: mocks.db }))
})

function routeContext(uploadId = UPLOAD_ID) {
  return Object.freeze({ params: Promise.resolve({ uploadId }) })
}

describe("GET /api/v1/uploads/[uploadId]", () => {
  it("requires account authentication without invoking the mutation guard", async () => {
    mocks.getAuthenticatedContext.mockResolvedValueOnce({
      ok: false,
      requestId: REQUEST_ID,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
    })

    const response = await GET(
      new Request(`http://localhost:3000/api/v1/uploads/${UPLOAD_ID}`),
      routeContext()
    )

    expect(response.status).toBe(401)
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("fails FEATURE_UNAVAILABLE in default production composition", async () => {
    const response = await GET(
      new Request(`http://localhost:3000/api/v1/uploads/${UPLOAD_ID}`),
      routeContext()
    )
    const payload = await response.json()

    expect(response.status).toBe(503)
    expect(payload.error.code).toBe("FEATURE_UNAVAILABLE")
    expect(mocks.getAuthenticatedContext).toHaveBeenCalledTimes(1)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("selects mobile bearer authentication without reading a browser session", async () => {
    const response = await GET(
      new Request(`http://localhost:3000/api/v1/uploads/${UPLOAD_ID}`, {
        headers: { authorization: "Bearer mobile-access-token" },
      }),
      routeContext()
    )

    expect(response.status).toBe(503)
    expect(mocks.mobileGuard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "service-media-upload-status",
      ratePolicies: expect.any(Array),
    })
    expect(mocks.getAuthenticatedContext).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("rejects malformed upload ids without dependency work", async () => {
    const response = await GET(
      new Request("http://localhost:3000/api/v1/uploads/not-a-uuid"),
      routeContext("not-a-uuid")
    )
    expect(response.status).toBe(404)
    expect((await response.json()).error.code).toBe("RESOURCE_NOT_FOUND")
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("does not leak storage secrets in failure responses", async () => {
    const response = await GET(
      new Request(`http://localhost:3000/api/v1/uploads/${UPLOAD_ID}`),
      routeContext()
    )
    const text = await response.text()

    expect(text).not.toMatch(/object[-_ ]?key|bucket|cloudmersive|sha256/i)
  })
})
