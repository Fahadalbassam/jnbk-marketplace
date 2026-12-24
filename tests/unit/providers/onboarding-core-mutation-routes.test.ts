import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  createProviderCoreMutationDependencies: vi.fn(),
  updateProviderWorkFocus: vi.fn(),
  updateProviderProfessionalProfile: vi.fn(),
  accountApiDependencyUnavailableResponse: vi.fn(),
  accountApiInternalErrorResponse: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/providers/onboarding/core-mutations", () => ({
  createProviderCoreMutationDependencies:
    mocks.createProviderCoreMutationDependencies,
  updateProviderWorkFocus: mocks.updateProviderWorkFocus,
  updateProviderProfessionalProfile: mocks.updateProviderProfessionalProfile,
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  accountApiDependencyUnavailableResponse:
    mocks.accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse: mocks.accountApiInternalErrorResponse,
}))

import { PUT as professionalProfilePut } from "@/app/api/v1/providers/onboarding/professional-profile/route"
import { PUT as workFocusPut } from "@/app/api/v1/providers/onboarding/work-focus/route"
import { parseInternalUserId } from "@/lib/db/object-id"

const requestId = "request-provider-core-mutation"
const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000888")
const fixtureDate = new Date("2026-08-19T08:00:00.000Z")

const WORK_FOCUS_URL =
  "http://localhost:3000/api/v1/providers/onboarding/work-focus"
const PROFESSIONAL_PROFILE_URL =
  "http://localhost:3000/api/v1/providers/onboarding/professional-profile"

const repositories = Object.freeze({
  providerProfiles: {},
  providerRestrictions: {},
  capabilityGrants: {},
})

const dependencies = Object.freeze({ sentinel: "core-mutation-dependencies" })

function authenticatedContext() {
  return {
    repositories,
    repositoryContext: {
      requestId,
      correlationId: "correlation-provider-core-mutation",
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

function workFocusBody(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 3,
    providerType: "individual",
    categoryKeys: ["business.business-plans"],
    deliveryMode: "remote",
    serviceTypeScopes: [],
    ...overrides,
  }
}

function professionalProfileBody(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 3,
    publicTitle: "Business plan specialist",
    publicSummary: "I write investor-ready business plans.",
    skillIds: ["skill.financial-forecasting"],
    languageCodes: ["en"],
    ...overrides,
  }
}

/** The guard has already parsed and shape-checked the JSON body upstream. */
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
  mocks.updateProviderWorkFocus.mockResolvedValue({
    ok: true,
    value: successDto(),
  })
  mocks.updateProviderProfessionalProfile.mockResolvedValue({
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

describe("PUT /api/v1/providers/onboarding/work-focus", () => {
  it("guards the mutation and forwards only the governed work-focus fields", async () => {
    const response = await workFocusPut(
      guardedRequest(WORK_FOCUS_URL, workFocusBody())
    )
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual(successDto())
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "provider.onboarding.work-focus.update",
    })
    expect(mocks.updateProviderWorkFocus).toHaveBeenCalledWith(
      {
        principal: expect.objectContaining({ userId: OWNER }),
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
      },
      {
        expectedVersion: 3,
        providerType: "individual",
        categoryKeys: ["business.business-plans"],
        deliveryMode: "remote",
        serviceTypeScopes: [],
        confirmIncompatibleSkillRemoval: undefined,
        confirmIncompatibleServiceTypeRemoval: undefined,
      },
      dependencies
    )
    expect(mocks.createProviderCoreMutationDependencies).toHaveBeenCalledWith(
      repositories
    )
  })

  it("stops at the guard without touching the command", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: guardFailure(403, "CSRF_TOKEN_INVALID"),
    })

    const response = await workFocusPut(new Request(WORK_FOCUS_URL, {
      method: "PUT",
    }))

    expect(response.status).toBe(403)
    expect(mocks.updateProviderWorkFocus).not.toHaveBeenCalled()
    expect(
      mocks.createProviderCoreMutationDependencies
    ).not.toHaveBeenCalled()
  })

  it.each([
    ["userId", { userId: OTHER_OWNER }],
    ["providerProfileId", { providerProfileId: "provider-profile-id" }],
    ["ownerUserId", { ownerUserId: OTHER_OWNER }],
    ["state", { state: "active" }],
    ["publicVisibility", { publicVisibility: true }],
    ["publicHandle", { publicHandle: "stolen-handle" }],
    ["capabilityCode", { capabilityCode: "services.provider" }],
    ["skills", { skills: [{ skillId: "skill.financial-forecasting" }] }],
    ["version", { version: 99 }],
  ] as const)(
    "rejects the browser-supplied %s field before reaching the command",
    async (_name, extra) => {
      const response = await workFocusPut(
        guardedRequest(WORK_FOCUS_URL, workFocusBody(extra))
      )

      expect(response.status).toBe(422)
      expect(await response.text()).toContain("VALIDATION_FAILED")
      expect(mocks.updateProviderWorkFocus).not.toHaveBeenCalled()
    }
  )

  it.each<[string, Record<string, unknown>]>([
    ["a missing expectedVersion", { expectedVersion: undefined }],
    ["a non-integer expectedVersion", { expectedVersion: 1.5 }],
    ["a zero expectedVersion", { expectedVersion: 0 }],
    ["a negative expectedVersion", { expectedVersion: -1 }],
    ["a string expectedVersion", { expectedVersion: "3" }],
    ["a non-string providerType", { providerType: 1 }],
    ["non-array categoryKeys", { categoryKeys: "business.business-plans" }],
    ["a non-string deliveryMode", { deliveryMode: null }],
  ])("rejects %s with a reason-free 422", async (_name, overrides) => {
    const body = workFocusBody(overrides)
    if ("expectedVersion" in overrides && overrides.expectedVersion === undefined) {
      delete (body as Record<string, unknown>).expectedVersion
    }

    const response = await workFocusPut(guardedRequest(WORK_FOCUS_URL, body))
    const text = await response.text()

    expect(response.status).toBe(422)
    expect(text).toContain("VALIDATION_FAILED")
    expect(text).not.toMatch(/expectedVersion|providerType|zod/i)
    expect(mocks.updateProviderWorkFocus).not.toHaveBeenCalled()
  })

  it.each([
    ["VALIDATION_FAILED", 422, "VALIDATION_FAILED"],
    ["ACCOUNT_STATE_DENIED", 403, "ACCOUNT_STATE_DENIED"],
    ["CAPABILITY_DENIED", 403, "PROVIDER_CAPABILITY_DENIED"],
    ["RESTRICTION_BLOCKED", 403, "PROVIDER_PROFILE_RESTRICTED"],
    ["PROFILE_NOT_FOUND", 404, "PROVIDER_PROFILE_NOT_FOUND"],
    ["PROFILE_STATE_INVALID", 409, "RESOURCE_STATE_INVALID"],
    ["PROFILE_CONSISTENCY_CONFLICT", 409, "PROVIDER_PROFILE_CONFLICT"],
    ["VERSION_CONFLICT", 409, "PROVIDER_PROFILE_VERSION_CONFLICT"],
    ["DEPENDENCY_UNAVAILABLE", 503, "DEPENDENCY_UNAVAILABLE"],
    ["DATA_INTEGRITY_FAILURE", 500, "INTERNAL_ERROR"],
  ] as const)(
    "maps the %s command failure to status %d",
    async (code, status, apiCode) => {
      mocks.updateProviderWorkFocus.mockResolvedValueOnce({ ok: false, code })

      const response = await workFocusPut(
        guardedRequest(WORK_FOCUS_URL, workFocusBody())
      )
      const text = await response.text()

      expect(response.status).toBe(status)
      expect(text).toContain(apiCode)
      expect(text).not.toMatch(/mongodb|securityVersion|skillId/i)
    }
  )

  it("sanitizes an unexpected exception from the command", async () => {
    mocks.updateProviderWorkFocus.mockRejectedValueOnce(
      new Error("mongodb://private-host/provider-secret")
    )

    const response = await workFocusPut(
      guardedRequest(WORK_FOCUS_URL, workFocusBody())
    )
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).not.toMatch(/private-host|provider-secret/i)
  })

  it("never echoes the owner id back to the browser", async () => {
    const response = await workFocusPut(
      guardedRequest(WORK_FOCUS_URL, workFocusBody())
    )

    expect(await response.text()).not.toMatch(new RegExp(String(OWNER), "i"))
  })

  describe("confirmIncompatibleSkillRemoval", () => {
    it.each([true, false])(
      "forwards an explicit %s confirmation to the command",
      async (confirmIncompatibleSkillRemoval) => {
        const response = await workFocusPut(
          guardedRequest(
            WORK_FOCUS_URL,
            workFocusBody({ confirmIncompatibleSkillRemoval })
          )
        )

        expect(response.status).toBe(200)
        expect(mocks.updateProviderWorkFocus).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ confirmIncompatibleSkillRemoval }),
          dependencies
        )
      }
    )

    it("withholds confirmation when the field is absent", async () => {
      const response = await workFocusPut(
        guardedRequest(WORK_FOCUS_URL, workFocusBody())
      )

      expect(response.status).toBe(200)
      const input = mocks.updateProviderWorkFocus.mock.calls[0]?.[1] as Record<
        string,
        unknown
      >
      expect(input.confirmIncompatibleSkillRemoval).toBeUndefined()
    })

    it.each([
      ["a string", "true"],
      ["a number", 1],
      ["null", null],
      ["an object", {}],
    ])(
      "rejects %s confirmation rather than coercing it",
      async (_name, confirmIncompatibleSkillRemoval) => {
        const response = await workFocusPut(
          guardedRequest(
            WORK_FOCUS_URL,
            workFocusBody({ confirmIncompatibleSkillRemoval })
          )
        )

        expect(response.status).toBe(422)
        expect(mocks.updateProviderWorkFocus).not.toHaveBeenCalled()
      }
    )

    it.each([
      ["skillIds", { skillIds: ["skill.financial-forecasting"] }],
      ["removeSkillIds", { removeSkillIds: ["skill.2d-animation"] }],
      ["compatibleSkills", { compatibleSkills: [{ skillId: "skill.2d-animation" }] }],
      ["incompatibleSkills", { incompatibleSkills: [] }],
    ] as const)(
      "refuses to let the browser supply %s alongside a confirmation",
      async (_name, extra) => {
        const response = await workFocusPut(
          guardedRequest(
            WORK_FOCUS_URL,
            workFocusBody({
              confirmIncompatibleSkillRemoval: true,
              ...extra,
            })
          )
        )

        expect(response.status).toBe(422)
        expect(mocks.updateProviderWorkFocus).not.toHaveBeenCalled()
      }
    )
  })
})

describe("PUT /api/v1/providers/onboarding/professional-profile", () => {
  it("guards the mutation and forwards only the governed profile fields", async () => {
    const response = await professionalProfilePut(
      guardedRequest(PROFESSIONAL_PROFILE_URL, professionalProfileBody())
    )
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toEqual(successDto())
    expect(mocks.guard).toHaveBeenCalledWith(expect.any(Request), {
      actionId: "provider.onboarding.professional-profile.update",
    })
    expect(mocks.updateProviderProfessionalProfile).toHaveBeenCalledWith(
      {
        principal: expect.objectContaining({ userId: OWNER }),
        repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
      },
      {
        expectedVersion: 3,
        publicTitle: "Business plan specialist",
        publicSummary: "I write investor-ready business plans.",
        skillIds: ["skill.financial-forecasting"],
        languageCodes: ["en"],
      },
      dependencies
    )
  })

  it.each([
    ["categoryKeys", { categoryKeys: ["business.market-research"] }],
    ["categoryCodes", { categoryCodes: ["business.market-research"] }],
    ["workFocusCategoryKeys", { workFocusCategoryKeys: ["business.copywriting"] }],
    ["providerType", { providerType: "business" }],
    ["deliveryMode", { deliveryMode: "on_site" }],
  ] as const)(
    "refuses to let the browser substitute work-focus authority via %s",
    async (_name, extra) => {
      const response = await professionalProfilePut(
        guardedRequest(PROFESSIONAL_PROFILE_URL, professionalProfileBody(extra))
      )

      expect(response.status).toBe(422)
      expect(await response.text()).toContain("VALIDATION_FAILED")
      expect(mocks.updateProviderProfessionalProfile).not.toHaveBeenCalled()
    }
  )

  it.each([
    ["userId", { userId: OTHER_OWNER }],
    ["providerProfileId", { providerProfileId: "provider-profile-id" }],
    ["state", { state: "active" }],
    ["publicVisibility", { publicVisibility: true }],
    ["publicHandle", { publicHandle: "stolen-handle" }],
    ["capabilityCode", { capabilityCode: "services.provider" }],
    ["skills", { skills: [{ skillId: "skill.financial-forecasting" }] }],
    ["languages", { languages: [{ code: "en" }] }],
    [
      "confirmIncompatibleSkillRemoval",
      { confirmIncompatibleSkillRemoval: true },
    ],
  ] as const)(
    "rejects the browser-supplied %s field before reaching the command",
    async (_name, extra) => {
      const response = await professionalProfilePut(
        guardedRequest(PROFESSIONAL_PROFILE_URL, professionalProfileBody(extra))
      )

      expect(response.status).toBe(422)
      expect(mocks.updateProviderProfessionalProfile).not.toHaveBeenCalled()
    }
  )

  it.each<[string, Record<string, unknown>]>([
    ["a missing expectedVersion", { expectedVersion: undefined }],
    ["a non-integer expectedVersion", { expectedVersion: 2.5 }],
    ["a non-string publicTitle", { publicTitle: 12 }],
    ["a non-string publicSummary", { publicSummary: null }],
    ["non-array skillIds", { skillIds: "skill.financial-forecasting" }],
    ["non-string language codes", { languageCodes: [1] }],
  ])("rejects %s with a reason-free 422", async (_name, overrides) => {
    const body = professionalProfileBody(overrides)
    if ("expectedVersion" in overrides && overrides.expectedVersion === undefined) {
      delete (body as Record<string, unknown>).expectedVersion
    }

    const response = await professionalProfilePut(
      guardedRequest(PROFESSIONAL_PROFILE_URL, body)
    )
    const text = await response.text()

    expect(response.status).toBe(422)
    expect(text).toContain("VALIDATION_FAILED")
    expect(text).not.toMatch(/publicTitle|skillIds|zod/i)
    expect(mocks.updateProviderProfessionalProfile).not.toHaveBeenCalled()
  })

  it("stops at the guard without touching the command", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: false,
      response: guardFailure(429, "RATE_LIMITED"),
    })

    const response = await professionalProfilePut(
      new Request(PROFESSIONAL_PROFILE_URL, { method: "PUT" })
    )

    expect(response.status).toBe(429)
    expect(mocks.updateProviderProfessionalProfile).not.toHaveBeenCalled()
  })

  it.each([
    ["CAPABILITY_DENIED", 403, "PROVIDER_CAPABILITY_DENIED"],
    ["PROFILE_CONSISTENCY_CONFLICT", 409, "PROVIDER_PROFILE_CONFLICT"],
    ["VERSION_CONFLICT", 409, "PROVIDER_PROFILE_VERSION_CONFLICT"],
    ["DEPENDENCY_UNAVAILABLE", 503, "DEPENDENCY_UNAVAILABLE"],
    ["DATA_INTEGRITY_FAILURE", 500, "INTERNAL_ERROR"],
  ] as const)(
    "maps the %s command failure to status %d",
    async (code, status, apiCode) => {
      mocks.updateProviderProfessionalProfile.mockResolvedValueOnce({
        ok: false,
        code,
      })

      const response = await professionalProfilePut(
        guardedRequest(PROFESSIONAL_PROFILE_URL, professionalProfileBody())
      )
      const text = await response.text()

      expect(response.status).toBe(status)
      expect(text).toContain(apiCode)
    }
  )

  it("sanitizes an unexpected exception from the command", async () => {
    mocks.updateProviderProfessionalProfile.mockRejectedValueOnce(
      new Error("mongodb://private-host/provider-secret")
    )

    const response = await professionalProfilePut(
      guardedRequest(PROFESSIONAL_PROFILE_URL, professionalProfileBody())
    )
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).not.toMatch(/private-host|provider-secret/i)
  })
})

describe("core mutation route surface", () => {
  it("exposes no verb other than PUT on either route", async () => {
    const workFocusModule = await import(
      "@/app/api/v1/providers/onboarding/work-focus/route"
    )
    const professionalProfileModule = await import(
      "@/app/api/v1/providers/onboarding/professional-profile/route"
    )

    expect(Object.keys(workFocusModule).sort()).toEqual(["PUT"])
    expect(Object.keys(professionalProfileModule).sort()).toEqual(["PUT"])
  })
})
