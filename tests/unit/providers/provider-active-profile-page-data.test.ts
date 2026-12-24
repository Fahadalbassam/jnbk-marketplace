import { beforeEach, describe, expect, it, vi } from "vitest"

import { createPrincipal } from "@/lib/auth/principal"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { ProviderProfileOwnerProjection } from "@/lib/db/repositories/provider-profile-document"
import type { ProviderRestrictionProjection } from "@/lib/db/repositories/provider-restriction-document"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import { repositorySuccess } from "@/lib/db/repositories/repository.types"
import { loadActiveProviderProfilePageData } from "@/lib/providers/profile/page-data"

const mocks = vi.hoisted(() => ({
  getAccountApiContext: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAccountApiContext: mocks.getAccountApiContext,
}))

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000701")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000702")
const PROFILE_ID = parseProviderProfileId(
  "20000000-0000-4000-8000-000000000701"
)
const NOW = new Date("2026-08-25T08:00:00.000Z")

function principal() {
  return createPrincipal({
    userId: OWNER,
    accountState: "enabled",
    onboardingState: "completed",
    locale: "en",
    identityLinkId: "identity-link",
    authenticatedAt: NOW,
  })
}

function activeProfile(): ProviderProfileOwnerProjection {
  return Object.freeze({
    _id: PROFILE_ID,
    userId: OWNER,
    state: "active",
    publicHandle: null,
    publicVisibility: false,
    providerType: "individual",
    categoryCodes: ["business.business-plans"],
    serviceTypeScopes: [],
    deliveryMode: "remote",
    regionCode: null,
    city: null,
    serviceAreaSummary: null,
    publicTitle: "Planner",
    publicSummary: "Plans.",
    skills: [{ skillId: "skill.financial-forecasting" }],
    languages: [{ code: "en" }],
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    availabilitySummary: "Weekdays",
    createdAt: NOW,
    updatedAt: NOW,
    version: 2,
  })
}

function activeGrant(): CapabilityGrantProjection {
  return Object.freeze({
    _id: "grant-page-data",
    userId: OWNER,
    capabilityCode: "services.provider",
    scopeType: "account",
    scopeId: null,
    status: "active",
    sourceType: "provider_onboarding_start",
    sourceId: PROFILE_ID,
    effectiveFrom: NOW,
    effectiveUntil: null,
    version: 1,
  }) as CapabilityGrantProjection
}

function clearRestriction(): ProviderRestrictionProjection {
  return Object.freeze({
    ownerUserId: OWNER,
    providerProfileId: PROFILE_ID,
    providerActivityBlocked: false,
    publicationBlocked: false,
    publicProfileBlocked: false,
    version: 1,
  })
}

function createContext(overrides: {
  profile?: ProviderProfileOwnerProjection | null
  grant?: CapabilityGrantProjection | null
  restriction?: ProviderRestrictionProjection | null
  actorUserId?: typeof OWNER
} = {}) {
  const profile = overrides.profile ?? activeProfile()
  const grant =
    "grant" in overrides ? overrides.grant ?? null : activeGrant()
  const restriction = overrides.restriction ?? clearRestriction()
  const actorUserId = overrides.actorUserId ?? OWNER

  return {
    repositories: {
      providerProfiles: {
        async findByOwner(_ctx: unknown, owner: { ownerUserId: typeof OWNER }) {
          return repositorySuccess(
            profile && profile.userId === owner.ownerUserId ? profile : null
          )
        },
        async updateByOwner() {
          throw new Error("page-data read path must not write")
        },
      },
      providerRestrictions: {
        async findByOwner() {
          return repositorySuccess(restriction)
        },
      },
      capabilityGrants: {
        async findActiveByScope() {
          return repositorySuccess(grant)
        },
      },
    },
    repositoryContext: {
      requestId: "page-data-request",
      correlationId: "page-data-correlation",
      actorUserId,
      securityVersion: 1,
    },
  }
}

describe("loadActiveProviderProfilePageData", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns the editor DTO through the same active-provider authority as the API", async () => {
    mocks.getAccountApiContext.mockResolvedValue(createContext())
    const result = await loadActiveProviderProfilePageData(principal(), "en")
    expect(result?.editor.profileVersion).toBe(2)
    expect(result?.editor.state).toBe("active")
    expect(result?.bootstrap.skillOptions.length).toBeGreaterThan(0)
    expect(result?.bootstrap.languageOptions.length).toBeGreaterThan(0)
    expect(JSON.stringify(result)).not.toContain(String(PROFILE_ID))
    expect(JSON.stringify(result)).not.toContain(String(OWNER))
  })

  it("returns null without services.provider grant", async () => {
    mocks.getAccountApiContext.mockResolvedValue(
      createContext({ grant: null })
    )
    expect(await loadActiveProviderProfilePageData(principal(), "en")).toBeNull()
  })

  it("returns null when providerActivityBlocked", async () => {
    mocks.getAccountApiContext.mockResolvedValue(
      createContext({
        restriction: Object.freeze({
          ...clearRestriction(),
          providerActivityBlocked: true,
        }),
      })
    )
    expect(await loadActiveProviderProfilePageData(principal(), "en")).toBeNull()
  })

  it("returns null for draft profiles", async () => {
    mocks.getAccountApiContext.mockResolvedValue(
      createContext({
        profile: Object.freeze({ ...activeProfile(), state: "draft", version: 1 }),
      })
    )
    expect(await loadActiveProviderProfilePageData(principal(), "en")).toBeNull()
  })

  it("returns null for foreign owners", async () => {
    mocks.getAccountApiContext.mockResolvedValue(
      createContext({
        profile: Object.freeze({ ...activeProfile(), userId: OTHER_OWNER }),
      })
    )
    expect(await loadActiveProviderProfilePageData(principal(), "en")).toBeNull()
  })
})
