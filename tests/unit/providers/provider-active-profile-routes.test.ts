import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  createProviderActiveProfileMutationDependencies: vi.fn(),
  updateActiveProviderProfessionalProfile: vi.fn(),
  updateActiveProviderAvailability: vi.fn(),
  updateActiveProviderBackground: vi.fn(),
  loadActiveProviderPrivateProfile: vi.fn(),
  accountApiContextFailureResponse: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  accountApiInternalErrorResponse: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/providers/profile/application", () => ({
  createProviderActiveProfileMutationDependencies:
    mocks.createProviderActiveProfileMutationDependencies,
  updateActiveProviderProfessionalProfile:
    mocks.updateActiveProviderProfessionalProfile,
  updateActiveProviderAvailability: mocks.updateActiveProviderAvailability,
  updateActiveProviderBackground: mocks.updateActiveProviderBackground,
  loadActiveProviderPrivateProfile: mocks.loadActiveProviderPrivateProfile,
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  accountApiContextFailureResponse: mocks.accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse:
    mocks.accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse: mocks.accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext: vi.fn(),
}))

import { GET } from "@/app/api/v1/providers/profile/route"
import { PUT as availabilityPut } from "@/app/api/v1/providers/profile/availability/route"
import { PUT as backgroundPut } from "@/app/api/v1/providers/profile/background/route"
import { PUT as professionalPut } from "@/app/api/v1/providers/profile/professional-profile/route"
import { getAuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { parseInternalUserId } from "@/lib/db/object-id"

const requestId = "request-active-provider-profile"
const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000701")
const fixtureDate = new Date("2026-08-25T08:00:00.000Z")

const repositories = Object.freeze({
  providerProfiles: {},
  providerRestrictions: {},
  capabilityGrants: {},
})

const dependencies = Object.freeze({ sentinel: "active-profile-dependencies" })

function authenticatedContext() {
  return {
    repositories,
    repositoryContext: {
      requestId,
      correlationId: "correlation-active-provider-profile",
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
    profileState: "ACTIVE" as const,
    publicVisibility: false,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.createProviderActiveProfileMutationDependencies.mockReturnValue(dependencies)
  vi.mocked(getAuthenticatedAccountApiContext).mockResolvedValue({
    ok: true,
    ...authenticatedContext(),
    config: {
      mongodb: { dbName: "jnbk_v2_dev" },
    },
  } as never)
})

describe("GET /api/v1/providers/profile", () => {
  it("returns the active provider editor projection", async () => {
    mocks.loadActiveProviderPrivateProfile.mockResolvedValue({
      ok: true,
      value: {
        profileVersion: 2,
        state: "active",
        publicVisibility: false,
      },
    })

    const response = await GET(
      new Request("http://localhost:3000/api/v1/providers/profile")
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.data.profileVersion).toBe(2)
    expect(mocks.loadActiveProviderPrivateProfile).toHaveBeenCalledTimes(1)
  })
})

describe("PUT /api/v1/providers/profile/*", () => {
  it("delegates professional profile updates with provider.profile action id", async () => {
    mocks.guard.mockResolvedValue({
      ok: true,
      auth: authenticatedContext(),
      body: {
        expectedVersion: 2,
        publicTitle: "Title",
        publicSummary: "Summary",
        skillIds: ["skill.financial-forecasting"],
        languageCodes: ["en"],
      },
    })
    mocks.updateActiveProviderProfessionalProfile.mockResolvedValue({
      ok: true,
      value: successDto(),
    })

    const response = await professionalPut(
      new Request("http://localhost:3000/api/v1/providers/profile/professional-profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: 2,
          publicTitle: "Title",
          publicSummary: "Summary",
          skillIds: ["skill.financial-forecasting"],
          languageCodes: ["en"],
        }),
      })
    )

    expect(response.status).toBe(200)
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "provider.profile.professional-profile.update",
    })
  })

  it("rejects unknown background credential verification fields at the schema", async () => {
    mocks.guard.mockResolvedValue({
      ok: true,
      auth: authenticatedContext(),
      body: {
        expectedVersion: 2,
        workExperience: [],
        education: [],
        credentials: [{ name: "Cert", verified: true }],
        portfolio: [],
      },
    })

    const response = await backgroundPut(
      new Request("http://localhost:3000/api/v1/providers/profile/background", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: 2,
          workExperience: [],
          education: [],
          credentials: [{ name: "Cert", verified: true }],
          portfolio: [],
        }),
      })
    )

    expect(response.status).toBe(422)
    expect(mocks.updateActiveProviderBackground).not.toHaveBeenCalled()
  })

  it("delegates availability updates", async () => {
    mocks.guard.mockResolvedValue({
      ok: true,
      auth: authenticatedContext(),
      body: {
        expectedVersion: 2,
        availabilitySummary: "Weekends",
      },
    })
    mocks.updateActiveProviderAvailability.mockResolvedValue({
      ok: true,
      value: successDto(),
    })

    const response = await availabilityPut(
      new Request("http://localhost:3000/api/v1/providers/profile/availability", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: 2,
          availabilitySummary: "Weekends",
        }),
      })
    )

    expect(response.status).toBe(200)
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "provider.profile.availability.update",
    })
  })

  it("routes background updates through the guarded provider.profile action id", async () => {
    mocks.guard.mockResolvedValue({
      ok: true,
      auth: authenticatedContext(),
      body: {
        expectedVersion: 2,
        workExperience: [],
        education: [],
        credentials: [],
        portfolio: [],
      },
    })
    mocks.updateActiveProviderBackground.mockResolvedValue({
      ok: true,
      value: successDto(),
    })

    await backgroundPut(
      new Request("http://localhost:3000/api/v1/providers/profile/background", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: 2,
          workExperience: [],
          education: [],
          credentials: [],
          portfolio: [],
        }),
      })
    )

    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "provider.profile.background.update",
    })
  })
})
