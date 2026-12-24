import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getAuthenticatedAccountApiContext: vi.fn(),
  accountApiContextFailureResponse: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  accountApiInternalErrorResponse: vi.fn(),
  connectMongo: vi.fn(),
  createProviderOnboardingReadDependencies: vi.fn(),
  loadProviderOnboardingProjection: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse: mocks.accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse:
    mocks.accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse: mocks.accountApiInternalErrorResponse,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

vi.mock("@/lib/providers/onboarding/private-projection-loader", () => ({
  createProviderOnboardingReadDependencies:
    mocks.createProviderOnboardingReadDependencies,
  loadProviderOnboardingProjection: mocks.loadProviderOnboardingProjection,
}))

import { GET as onboardingProjectionGet } from "@/app/api/v1/providers/onboarding/route"
import { parseInternalUserId } from "@/lib/db/object-id"

const requestId = "request-provider-onboarding-projection"
const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const FOREIGN_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000999")
const fixtureDate = new Date("2026-08-18T08:00:00.000Z")

function errorResponse(status: number, code: string): Response {
  return Response.json(
    { error: { code, message: "Denied.", requestId } },
    { status }
  )
}

function authenticatedContext() {
  return {
    ok: true,
    config: { mongodb: { dbName: "jnbk_test" } },
    repositories: {},
    repositoryContext: {
      requestId,
      correlationId: "correlation-provider-onboarding-projection",
      actorUserId: OWNER,
      securityVersion: 1,
    },
    principal: {
      userId: OWNER,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: "identity-link-id",
      authenticatedAt: fixtureDate,
    },
  }
}

function projectionDto() {
  return {
    status: "IN_PROGRESS",
    locale: "en",
    profileVersion: 3,
    providerType: "individual",
    deliveryMode: "remote",
    workFocus: [
      { categoryKey: "business.business-plans", label: "Business Plans" },
    ],
    publicTitle: "Business plan specialist",
    publicSummary: "I build investor-ready business plans.",
    skills: [
      { skillId: "skill.financial-forecasting", label: "Financial Forecast" },
    ],
    languages: [{ code: "en", label: "English" }],
    availabilitySummary: "Weekdays",
    background: {
      optional: true,
      workExperience: [],
      education: [],
      credentials: [],
      portfolio: [],
    },
    requirements: [{ stage: "FIRST_SERVICE", state: "MISSING" }],
    nextAction: "CREATE_FIRST_SERVICE",
    publicVisibility: false,
  }
}

function onboardingRequest(
  headers: Record<string, string> = {},
  url = "http://localhost:3000/api/v1/providers/onboarding"
): Request {
  return new Request(url, { method: "GET", headers })
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getAuthenticatedAccountApiContext.mockResolvedValue(
    Object.freeze(authenticatedContext())
  )
  mocks.connectMongo.mockResolvedValue({ db: vi.fn().mockReturnValue({}) })
  mocks.createProviderOnboardingReadDependencies.mockReturnValue({})
  mocks.loadProviderOnboardingProjection.mockResolvedValue({
    ok: true,
    value: projectionDto(),
  })
  mocks.accountApiContextFailureResponse.mockImplementation(() =>
    errorResponse(401, "AUTHENTICATION_REQUIRED")
  )
  mocks.accountApiDependencyUnavailableResponse.mockImplementation(() =>
    errorResponse(503, "DEPENDENCY_UNAVAILABLE")
  )
  mocks.accountApiInternalErrorResponse.mockImplementation(() =>
    errorResponse(500, "INTERNAL_ERROR")
  )
})

describe("GET /api/v1/providers/onboarding", () => {
  it("returns the private onboarding projection for the authenticated owner", async () => {
    const response = await onboardingProjectionGet(onboardingRequest())
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual(projectionDto())
    expect(response.headers.get("Cache-Control")).toBe("no-store")
  })

  it("derives the owner from the trusted principal only", async () => {
    await onboardingProjectionGet(
      onboardingRequest(
        {},
        `http://localhost:3000/api/v1/providers/onboarding?userId=${FOREIGN_OWNER}&providerProfileId=22222222-2222-4222-8222-222222222222`
      )
    )

    expect(mocks.loadProviderOnboardingProjection).toHaveBeenCalledWith(
      {
        principal: expect.objectContaining({ userId: OWNER }),
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
        locale: "en",
      },
      {}
    )
    const [[callInput]] = mocks.loadProviderOnboardingProjection.mock.calls
    expect(JSON.stringify(callInput)).not.toContain(FOREIGN_OWNER)
    expect(Object.keys(callInput)).toEqual([
      "principal",
      "repositoryContext",
      "locale",
    ])
  })

  it("resolves locale from the safe locale mechanism only", async () => {
    await onboardingProjectionGet(
      onboardingRequest({ cookie: "jnbk-locale=ar" })
    )
    expect(mocks.loadProviderOnboardingProjection).toHaveBeenLastCalledWith(
      expect.objectContaining({ locale: "ar" }),
      {}
    )

    await onboardingProjectionGet(
      onboardingRequest({ "x-jnbk-locale": "ar" })
    )
    expect(mocks.loadProviderOnboardingProjection).toHaveBeenLastCalledWith(
      expect.objectContaining({ locale: "ar" }),
      {}
    )

    await onboardingProjectionGet(
      onboardingRequest({ cookie: "jnbk-locale=de" })
    )
    expect(mocks.loadProviderOnboardingProjection).toHaveBeenLastCalledWith(
      expect.objectContaining({ locale: "en" }),
      {}
    )
  })

  it("returns the authentication failure response without reading provider truth", async () => {
    mocks.getAuthenticatedAccountApiContext.mockResolvedValueOnce({
      ok: false,
      requestId,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication is required.",
      status: 401,
    })

    const response = await onboardingProjectionGet(onboardingRequest())

    expect(response.status).toBe(401)
    expect(mocks.connectMongo).not.toHaveBeenCalled()
    expect(mocks.loadProviderOnboardingProjection).not.toHaveBeenCalled()
  })

  it("maps a dependency failure to 503 without leaking infrastructure detail", async () => {
    mocks.loadProviderOnboardingProjection.mockResolvedValueOnce({
      ok: false,
      code: "DEPENDENCY_UNAVAILABLE",
    })

    const response = await onboardingProjectionGet(onboardingRequest())

    expect(response.status).toBe(503)
  })

  it("maps a governed data integrity failure to a sanitized 500", async () => {
    mocks.loadProviderOnboardingProjection.mockResolvedValueOnce({
      ok: false,
      code: "DATA_INTEGRITY_FAILURE",
    })

    const response = await onboardingProjectionGet(onboardingRequest())
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).toContain("INTERNAL_ERROR")
    expect(text).not.toMatch(/skill\.|business\.|taxonomy/i)
  })

  it("sanitizes an unexpected infrastructure exception", async () => {
    mocks.connectMongo.mockRejectedValueOnce(
      new Error("mongodb://private-host/provider-secret")
    )

    const response = await onboardingProjectionGet(onboardingRequest())
    const text = await response.text()

    expect(response.status).toBe(503)
    expect(text).not.toMatch(/private-host|provider-secret/i)
  })

  it("never leaks the owner id in the response payload", async () => {
    const response = await onboardingProjectionGet(onboardingRequest())
    const text = await response.text()

    expect(text).not.toMatch(new RegExp(OWNER, "i"))
    expect(text).not.toMatch(/mongodb|securityVersion/i)
  })
})
