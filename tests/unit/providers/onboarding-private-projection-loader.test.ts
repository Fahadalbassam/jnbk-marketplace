import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  providerPolicySourceAvailable,
  providerPolicySourceFailure,
} from "@/lib/account/marketplace-workspace-policy-sources"
import { parseInternalUserId } from "@/lib/db/object-id"
import { createEmptyProviderProfileContent } from "@/lib/domain/providers/provider-profile"
import type {
  OwnedProviderProfile,
  ProviderProfileId,
} from "@/lib/domain/providers/types"
import {
  loadProviderOnboardingProjection,
  type ProviderOnboardingReadDependencies,
} from "@/lib/providers/onboarding/private-projection-loader"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const FOREIGN_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000999")
const PROFILE_ID = "11111111-1111-4111-8111-111111111111" as ProviderProfileId
const EVALUATED_AT = new Date("2026-08-18T08:00:00.000Z")

const sources = {
  profile: vi.fn(),
  restrictions: vi.fn(),
  phone: vi.fn(),
  agreements: vi.fn(),
  firstPrivateGig: vi.fn(),
}

function candidateProfile(
  overrides: Partial<OwnedProviderProfile> = {}
): OwnedProviderProfile {
  return Object.freeze({
    providerProfileId: PROFILE_ID,
    ownerUserId: OWNER,
    state: "draft" as const,
    publicHandle: null,
    publicVisibility: false,
    content: Object.freeze({
      ...createEmptyProviderProfileContent(),
      providerType: "individual" as const,
      categoryCodes: ["business.business-plans"],
      serviceTypeScopes: [],
      deliveryMode: "remote" as const,
      publicTitle: "Business plan specialist",
      publicSummary: "I build investor-ready business plans.",
      skills: [{ skillId: "skill.financial-forecasting" }],
      languages: [{ code: "en" }],
      availabilitySummary: "Weekdays",
    }),
    version: 3,
    ...overrides,
  })
}

function dependencies(): ProviderOnboardingReadDependencies {
  return Object.freeze({
    providerProfiles: { readCurrent: sources.profile },
    providerRestrictions: { readCurrent: sources.restrictions },
    providerPhoneVerification: { readCurrent: sources.phone },
    providerAgreements: { readCurrent: sources.agreements },
    providerFirstPrivateGig: { readCurrent: sources.firstPrivateGig },
    now: () => EVALUATED_AT,
  })
}

function readInput(userId = OWNER) {
  return {
    principal: {
      userId,
      accountState: "enabled" as const,
      onboardingState: "completed" as const,
      locale: "en" as const,
      identityLinkId: "identity-link-id",
      authenticatedAt: EVALUATED_AT,
    },
    repositoryContext: {
      requestId: "request-loader",
      correlationId: "correlation-loader",
      actorUserId: userId,
      securityVersion: 1,
    },
    locale: "en" as const,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  sources.profile.mockResolvedValue(
    providerPolicySourceAvailable(candidateProfile())
  )
  sources.restrictions.mockResolvedValue(
    providerPolicySourceAvailable({
      providerActivityBlocked: false,
      publicationBlocked: false,
      publicProfileBlocked: false,
    })
  )
  sources.phone.mockResolvedValue(
    providerPolicySourceAvailable({ verified: false })
  )
  sources.agreements.mockResolvedValue(
    providerPolicySourceFailure("NOT_IMPLEMENTED")
  )
  sources.firstPrivateGig.mockResolvedValue(
    providerPolicySourceAvailable({ present: false })
  )
})

describe("loadProviderOnboardingProjection", () => {
  it("reads owner truth from the policy sources and performs no writes", async () => {
    const result = await loadProviderOnboardingProjection(
      readInput(),
      dependencies()
    )

    expect(result.ok).toBe(true)
    for (const source of Object.values(sources)) {
      expect(source).toHaveBeenCalledTimes(1)
      const [[callInput]] = source.mock.calls
      expect(callInput.principal.userId).toBe(OWNER)
      expect(Object.keys(callInput)).not.toContain("update")
    }
  })

  it("scopes every source read to the principal, never to request input", async () => {
    await loadProviderOnboardingProjection(readInput(), dependencies())

    for (const source of Object.values(sources)) {
      expect(source).toHaveBeenCalledWith(
        expect.objectContaining({
          principal: expect.objectContaining({ userId: OWNER }),
          repositoryContext: expect.objectContaining({ actorUserId: OWNER }),
        })
      )
    }
  })

  it("reports the real candidate readiness before UX1C/UX1B2", async () => {
    const result = await loadProviderOnboardingProjection(
      readInput(),
      dependencies()
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    const byStage = new Map(
      result.value.requirements.map((entry) => [entry.stage, entry.state])
    )
    expect(result.value.status).toBe("IN_PROGRESS")
    expect(byStage.get("FIRST_SERVICE")).toBe("MISSING")
    expect(byStage.get("AGREEMENTS")).toBe("UNAVAILABLE")
    expect(result.value.nextAction).toBe("CREATE_FIRST_SERVICE")
    expect(result.value.publicVisibility).toBe(false)
  })

  it("returns a bounded NOT_STARTED projection without reading dependent sources", async () => {
    sources.profile.mockResolvedValueOnce(providerPolicySourceAvailable(null))

    const result = await loadProviderOnboardingProjection(
      readInput(),
      dependencies()
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.status).toBe("NOT_STARTED")
    expect(result.value.nextAction).toBe("START_ONBOARDING")
    expect(sources.restrictions).not.toHaveBeenCalled()
    expect(sources.phone).not.toHaveBeenCalled()
    expect(sources.firstPrivateGig).not.toHaveBeenCalled()
  })

  it("fails closed when the restriction source is unavailable", async () => {
    sources.restrictions.mockResolvedValueOnce(
      providerPolicySourceFailure("UNAVAILABLE")
    )

    const result = await loadProviderOnboardingProjection(
      readInput(),
      dependencies()
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.status).toBe("UNAVAILABLE")
    expect(result.value.nextAction).toBe("UNAVAILABLE_RETRY_LATER")
  })

  it.each(["UNAVAILABLE", "NOT_IMPLEMENTED"] as const)(
    "reports a dependency failure when the profile source is %s",
    async (status) => {
      sources.profile.mockResolvedValueOnce(
        providerPolicySourceFailure(status)
      )

      const result = await loadProviderOnboardingProjection(
        readInput(),
        dependencies()
      )

      expect(result).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    }
  )

  it("reports a data-integrity failure when the profile source is INVALID", async () => {
    sources.profile.mockResolvedValueOnce(providerPolicySourceFailure("INVALID"))

    const result = await loadProviderOnboardingProjection(
      readInput(),
      dependencies()
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
  })

  it("refuses a profile that is not owned by the principal", async () => {
    sources.profile.mockResolvedValueOnce(
      providerPolicySourceAvailable(
        candidateProfile({ ownerUserId: FOREIGN_OWNER })
      )
    )

    const result = await loadProviderOnboardingProjection(
      readInput(),
      dependencies()
    )

    expect(result).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(sources.restrictions).not.toHaveBeenCalled()
  })

  it("refuses a repository context that is not bound to the principal", async () => {
    const mismatched = {
      ...readInput(),
      repositoryContext: {
        ...readInput().repositoryContext,
        actorUserId: FOREIGN_OWNER,
      },
    }

    const result = await loadProviderOnboardingProjection(
      mismatched,
      dependencies()
    )

    expect(result).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(sources.profile).not.toHaveBeenCalled()
  })

  it("treats a throwing phone source as non-blocking for onboarding stages", async () => {
    sources.phone.mockRejectedValueOnce(new Error("mongodb://private-host"))

    const result = await loadProviderOnboardingProjection(
      readInput(),
      dependencies()
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(
      result.value.requirements.some(
        (entry) => (entry.stage as string) === "PHONE_VERIFICATION"
      )
    ).toBe(false)
    expect(result.value.nextAction).not.toBe("NONE")
  })
})
