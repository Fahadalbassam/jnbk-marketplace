import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  createProviderCoreMutationDependencies: vi.fn(),
  updateProviderBackground: vi.fn(),
  updateProviderAvailability: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  accountApiInternalErrorResponse: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/providers/onboarding/core-mutations", () => ({
  createProviderCoreMutationDependencies:
    mocks.createProviderCoreMutationDependencies,
  updateProviderBackground: mocks.updateProviderBackground,
  updateProviderAvailability: mocks.updateProviderAvailability,
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  accountApiDependencyUnavailableResponse:
    mocks.accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse: mocks.accountApiInternalErrorResponse,
}))

import { PUT as availabilityPut } from "@/app/api/v1/providers/onboarding/availability/route"
import { PUT as backgroundPut } from "@/app/api/v1/providers/onboarding/background/route"
import { parseInternalUserId } from "@/lib/db/object-id"

const requestId = "request-provider-secondary-mutation"
const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000901")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000902")
const fixtureDate = new Date("2026-08-19T08:00:00.000Z")

const BACKGROUND_URL =
  "http://localhost:3000/api/v1/providers/onboarding/background"
const AVAILABILITY_URL =
  "http://localhost:3000/api/v1/providers/onboarding/availability"

const repositories = Object.freeze({
  providerProfiles: {},
  providerRestrictions: {},
  capabilityGrants: {},
})

const dependencies = Object.freeze({ sentinel: "secondary-mutation-dependencies" })

function authenticatedContext() {
  return {
    repositories,
    repositoryContext: {
      requestId,
      correlationId: "correlation-provider-secondary-mutation",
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

function successDto() {
  return {
    profileVersion: 4,
    profileState: "DRAFT" as const,
    publicVisibility: false as const,
  }
}

function backgroundBody(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 3,
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    ...overrides,
  }
}

function availabilityBody(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 3,
    availabilitySummary: "Weekdays, 9am-5pm",
    ...overrides,
  }
}

function guardedRequest(url: string, body: unknown): Request {
  mocks.guard.mockResolvedValueOnce({
    ok: true,
    requestId,
    auth: authenticatedContext(),
    body,
  })
  return new Request(url, { method: "PUT" })
}

function guardFailure(status: number, code: string): Response {
  return Response.json(
    { error: { code, message: "Guard denied the request.", requestId } },
    { status }
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  mocks.createProviderCoreMutationDependencies.mockReturnValue(dependencies)
  mocks.updateProviderBackground.mockResolvedValue({
    ok: true,
    value: successDto(),
  })
  mocks.updateProviderAvailability.mockResolvedValue({
    ok: true,
    value: successDto(),
  })
  mocks.accountApiDependencyUnavailableResponse.mockImplementation(
    (id: string) =>
      Response.json(
        {
          error: {
            code: "DEPENDENCY_UNAVAILABLE",
            message: "A required dependency is unavailable.",
            requestId: id,
          },
        },
        { status: 503 }
      )
  )
  mocks.accountApiInternalErrorResponse.mockImplementation((id: string) =>
    Response.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "An internal error occurred.",
          requestId: id,
        },
      },
      { status: 500 }
    )
  )
})

describe("PUT /api/v1/providers/onboarding/background", () => {
  it("guards the mutation and forwards only the governed background fields", async () => {
    const response = await backgroundPut(
      guardedRequest(
        BACKGROUND_URL,
        backgroundBody({
          workExperience: [
            {
              title: "Analyst",
              organization: "Acme",
              startYear: 2020,
            },
          ],
          credentials: [{ name: "PMP", issuer: "PMI", year: 2021 }],
        })
      )
    )
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual(successDto())
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "provider.onboarding.background.update",
    })
    expect(mocks.updateProviderBackground).toHaveBeenCalledWith(
      {
        principal: expect.objectContaining({ userId: OWNER }),
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
      },
      {
        expectedVersion: 3,
        workExperience: [
          {
            title: "Analyst",
            organization: "Acme",
            startYear: 2020,
          },
        ],
        education: [],
        credentials: [{ name: "PMP", issuer: "PMI", year: 2021 }],
        portfolio: [],
      },
      dependencies
    )
  })

  it("stops at the guard without touching the command", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: guardFailure(403, "CSRF_TOKEN_INVALID"),
    })

    const response = await backgroundPut(new Request(BACKGROUND_URL, {
      method: "PUT",
    }))

    expect(response.status).toBe(403)
    expect(mocks.updateProviderBackground).not.toHaveBeenCalled()
  })

  it.each([
    ["userId", { userId: OTHER_OWNER }],
    ["providerProfileId", { providerProfileId: "provider-profile-id" }],
    ["state", { state: "active" }],
    ["publicVisibility", { publicVisibility: true }],
    ["publicHandle", { publicHandle: "stolen-handle" }],
    ["availabilitySummary", { availabilitySummary: "Weekdays" }],
    ["publicTitle", { publicTitle: "Title" }],
  ] as const)(
    "rejects the browser-supplied %s field before reaching the command",
    async (_name, extra) => {
      const response = await backgroundPut(
        guardedRequest(BACKGROUND_URL, backgroundBody(extra))
      )

      expect(response.status).toBe(422)
      expect(await response.text()).toContain("VALIDATION_FAILED")
      expect(mocks.updateProviderBackground).not.toHaveBeenCalled()
    }
  )

  it.each([
    ["verified", { credentials: [{ name: "PMP", verified: true }] }],
    ["verificationTier", { credentials: [{ name: "PMP", verificationTier: "jnbk_verified_active" }] }],
  ])("rejects trusted credential field %s at the schema boundary", async (_label, overrides) => {
    const response = await backgroundPut(
      guardedRequest(BACKGROUND_URL, backgroundBody(overrides))
    )

    expect(response.status).toBe(422)
    expect(mocks.updateProviderBackground).not.toHaveBeenCalled()
  })

  it.each([
    ["CAPABILITY_DENIED", 403, "PROVIDER_CAPABILITY_DENIED"],
    ["PROFILE_NOT_FOUND", 404, "PROVIDER_PROFILE_NOT_FOUND"],
    ["VERSION_CONFLICT", 409, "PROVIDER_PROFILE_VERSION_CONFLICT"],
    ["DEPENDENCY_UNAVAILABLE", 503, "DEPENDENCY_UNAVAILABLE"],
    ["DATA_INTEGRITY_FAILURE", 500, "INTERNAL_ERROR"],
  ] as const)(
    "maps the %s command failure to status %d",
    async (code, status, apiCode) => {
      mocks.updateProviderBackground.mockResolvedValueOnce({ ok: false, code })

      const response = await backgroundPut(
        guardedRequest(BACKGROUND_URL, backgroundBody())
      )
      const text = await response.text()

      expect(response.status).toBe(status)
      expect(text).toContain(apiCode)
    }
  )
})

describe("PUT /api/v1/providers/onboarding/availability", () => {
  it("guards the mutation and forwards only availabilitySummary", async () => {
    const response = await availabilityPut(
      guardedRequest(AVAILABILITY_URL, availabilityBody())
    )
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual(successDto())
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "provider.onboarding.availability.update",
    })
    expect(mocks.updateProviderAvailability).toHaveBeenCalledWith(
      {
        principal: expect.objectContaining({ userId: OWNER }),
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
      },
      {
        expectedVersion: 3,
        availabilitySummary: "Weekdays, 9am-5pm",
      },
      dependencies
    )
  })

  it.each([
    ["userId", { userId: OTHER_OWNER }],
    ["providerProfileId", { providerProfileId: "provider-profile-id" }],
    ["state", { state: "active" }],
    ["publicVisibility", { publicVisibility: true }],
    ["publicHandle", { publicHandle: "stolen-handle" }],
    ["workExperience", { workExperience: [] }],
    ["credentials", { credentials: [] }],
  ] as const)(
    "rejects the browser-supplied %s field before reaching the command",
    async (_name, extra) => {
      const response = await availabilityPut(
        guardedRequest(AVAILABILITY_URL, availabilityBody(extra))
      )

      expect(response.status).toBe(422)
      expect(mocks.updateProviderAvailability).not.toHaveBeenCalled()
    }
  )

  it("accepts null availabilitySummary at the schema boundary", async () => {
    const response = await availabilityPut(
      guardedRequest(
        AVAILABILITY_URL,
        availabilityBody({ availabilitySummary: null })
      )
    )

    expect(response.status).toBe(200)
    expect(mocks.updateProviderAvailability).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ availabilitySummary: null }),
      dependencies
    )
  })

  it.each([
    ["VERSION_CONFLICT", 409, "PROVIDER_PROFILE_VERSION_CONFLICT"],
    ["VALIDATION_FAILED", 422, "VALIDATION_FAILED"],
    ["DEPENDENCY_UNAVAILABLE", 503, "DEPENDENCY_UNAVAILABLE"],
  ] as const)(
    "maps the %s command failure to status %d",
    async (code, status, apiCode) => {
      mocks.updateProviderAvailability.mockResolvedValueOnce({ ok: false, code })

      const response = await availabilityPut(
        guardedRequest(AVAILABILITY_URL, availabilityBody())
      )
      const text = await response.text()

      expect(response.status).toBe(status)
      expect(text).toContain(apiCode)
    }
  )
})

describe("secondary mutation route surface", () => {
  it("exposes no verb other than PUT on either route", async () => {
    const backgroundModule = await import(
      "@/app/api/v1/providers/onboarding/background/route"
    )
    const availabilityModule = await import(
      "@/app/api/v1/providers/onboarding/availability/route"
    )

    expect(Object.keys(backgroundModule).sort()).toEqual(["PUT"])
    expect(Object.keys(availabilityModule).sort()).toEqual(["PUT"])
  })
})
