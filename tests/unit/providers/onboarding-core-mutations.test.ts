import { beforeEach, describe, expect, it } from "vitest"

import { createPrincipal } from "@/lib/auth/principal"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import { parseInternalUserId } from "@/lib/db/object-id"
import type {
  ProviderProfileContentPatch,
  ProviderProfileOwnerProjection,
} from "@/lib/db/repositories/provider-profile-document"
import type { ProviderRestrictionProjection } from "@/lib/db/repositories/provider-restriction-document"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import {
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import {
  createProviderCoreMutationDependencies,
  updateProviderAvailability,
  updateProviderBackground,
  updateProviderProfessionalProfile,
  updateProviderWorkFocus,
  type ProviderCoreMutationContext,
} from "@/lib/providers/onboarding/core-mutations"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import { projectProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000501")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000502")
const PROFILE_ID = parseProviderProfileId(
  "20000000-0000-4000-8000-000000000001"
)
const NOW = new Date("2026-08-19T09:00:00.000Z")

const ENABLED_LEAF = "business.business-plans"
const SECOND_ENABLED_LEAF = "business.market-research"
const COMING_SOON_LEAF = "admin-customer-support.data-entry"
const ROOT_CATEGORY = "admin-customer-support"
const GROUP_CATEGORY = "admin-customer-support.customer-support"
const APPLICABLE_SKILL = "skill.financial-forecasting"
const SECOND_APPLICABLE_SKILL = "skill.swot-analysis"
const UNRELATED_SKILL = "skill.2d-animation"

function mutationContext(): ProviderCoreMutationContext {
  return Object.freeze({
    principal: createPrincipal({
      userId: OWNER,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: "identity-link",
      authenticatedAt: NOW,
    }),
    repositoryContext: Object.freeze({
      requestId: "core-mutation-request",
      correlationId: "core-mutation-correlation",
      actorUserId: OWNER,
      securityVersion: 3,
    }),
  })
}

function draftProfile(
  overrides: Partial<ProviderProfileOwnerProjection> = {}
): ProviderProfileOwnerProjection {
  return Object.freeze({
    _id: PROFILE_ID,
    userId: OWNER,
    state: "draft",
    publicHandle: null,
    publicVisibility: false,
    providerType: null,
    categoryCodes: [],
    serviceTypeScopes: [],
    deliveryMode: null,
    regionCode: null,
    city: null,
    serviceAreaSummary: null,
    publicTitle: null,
    publicSummary: null,
    skills: [],
    languages: [],
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    availabilitySummary: null,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    ...overrides,
  })
}

function activeGrant(): CapabilityGrantProjection {
  return Object.freeze({
    _id: "grant-1",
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

type HarnessState = {
  profile: ProviderProfileOwnerProjection | null
  grant: CapabilityGrantProjection | null
  restriction: ProviderRestrictionProjection | null
  profileReadThrows: boolean
  updateVersionConflict: boolean
}

function createHarness(state: Partial<HarnessState> = {}) {
  const current: HarnessState = {
    profile: draftProfile(),
    grant: activeGrant(),
    restriction: clearRestriction(),
    profileReadThrows: false,
    updateVersionConflict: false,
    ...state,
  }
  const patches: ProviderProfileContentPatch[] = []
  let updateCalls = 0

  const dependencies = createProviderCoreMutationDependencies(
    {
      providerProfiles: {
        async findByOwner(_ctx, owner) {
          if (current.profileReadThrows) throw new Error("simulated")
          return repositorySuccess(
            current.profile && current.profile.userId === owner.ownerUserId
              ? current.profile
              : null
          )
        },
        async updateByOwner(_ctx, owner, expectedVersion, patch) {
          updateCalls += 1
          patches.push(patch)
          if (
            current.updateVersionConflict ||
            !current.profile ||
            current.profile.userId !== owner.ownerUserId ||
            current.profile.version !== expectedVersion
          ) {
            return repositoryFailure("VERSION_CONFLICT", "simulated conflict")
          }
          const next = Object.freeze({
            ...current.profile,
            ...patch,
            version: expectedVersion + 1,
          }) as ProviderProfileOwnerProjection
          current.profile = next
          return repositorySuccess(next)
        },
      },
      providerRestrictions: {
        async findByOwner() {
          return repositorySuccess(current.restriction)
        },
      },
      capabilityGrants: {
        async findActiveByScope() {
          return repositorySuccess(current.grant)
        },
      },
    },
    () => NOW
  )

  return {
    dependencies,
    patches,
    state: current,
    get updateCalls() {
      return updateCalls
    },
  }
}

function workFocusInput(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 1,
    providerType: "individual",
    categoryKeys: [ENABLED_LEAF],
    deliveryMode: "remote",
    serviceTypeScopes: [],
    ...overrides,
  } as Parameters<typeof updateProviderWorkFocus>[1]
}

function professionalProfileInput(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 1,
    publicTitle: "Business planning specialist",
    publicSummary: "I build investor-ready business plans and market research.",
    skillIds: [APPLICABLE_SKILL],
    languageCodes: ["ar", "en"],
    ...overrides,
  } as Parameters<typeof updateProviderProfessionalProfile>[1]
}

function backgroundInput(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 1,
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    ...overrides,
  } as Parameters<typeof updateProviderBackground>[1]
}

function availabilityInput(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 1,
    availabilitySummary: "Weekdays, 9am-5pm",
    ...overrides,
  } as Parameters<typeof updateProviderAvailability>[1]
}

let context: ProviderCoreMutationContext

beforeEach(() => {
  context = mutationContext()
})

describe("updateProviderWorkFocus authority boundary", () => {
  it("accepts an authenticated draft candidate and returns the new version", async () => {
    const harness = createHarness()
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: {
        profileVersion: 2,
        profileState: "DRAFT",
        publicVisibility: false,
      },
    })
  })

  it("rejects an account that is not enabled", async () => {
    const harness = createHarness()
    const result = await updateProviderWorkFocus(
      Object.freeze({
        ...context,
        principal: Object.freeze({
          ...context.principal,
          accountState: "suspended" as const,
        }),
      }),
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "ACCOUNT_STATE_DENIED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects an owner without a provider profile", async () => {
    const harness = createHarness({ profile: null })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_NOT_FOUND" })
    expect(harness.updateCalls).toBe(0)
  })

  it("never adopts another owner's provider profile", async () => {
    const harness = createHarness({
      profile: draftProfile({ userId: OTHER_OWNER }),
    })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_NOT_FOUND" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects an owner without an active services.provider grant", async () => {
    const harness = createHarness({ grant: null })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "CAPABILITY_DENIED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("never infers capability from a differently scoped grant", async () => {
    const harness = createHarness({
      grant: Object.freeze({
        ...activeGrant(),
        scopeType: "workspace",
        scopeId: "workspace-1",
      }) as CapabilityGrantProjection,
    })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "CAPABILITY_DENIED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("never reads a missing restriction record as a clear baseline", async () => {
    const harness = createHarness({ restriction: null })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects a blocked provider without exposing the restriction record", async () => {
    const harness = createHarness({
      restriction: Object.freeze({
        ...clearRestriction(),
        providerActivityBlocked: true,
      }),
    })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "RESTRICTION_BLOCKED" })
    expect(harness.updateCalls).toBe(0)
  })

  it.each(["active", "restricted", "archived"] as const)(
    "rejects a %s (non-draft) profile",
    async (state) => {
      const harness = createHarness({ profile: draftProfile({ state }) })
      const result = await updateProviderWorkFocus(
        context,
        workFocusInput(),
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "PROFILE_STATE_INVALID" })
      expect(harness.updateCalls).toBe(0)
    }
  )

  it("rejects a stale expectedVersion before attempting a write", async () => {
    const harness = createHarness({ profile: draftProfile({ version: 4 }) })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ expectedVersion: 3 }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
  })

  it("surfaces the repository CAS conflict as the authoritative outcome", async () => {
    const harness = createHarness({ updateVersionConflict: true })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.updateCalls).toBe(1)
  })
})

describe("updateProviderWorkFocus governed input", () => {
  it.each(["individual", "business"] as const)(
    "accepts provider type %s",
    async (providerType) => {
      const harness = createHarness()
      const result = await updateProviderWorkFocus(
        context,
        workFocusInput({ providerType }),
        harness.dependencies
      )

      expect(result.ok).toBe(true)
      expect(harness.patches[0]?.providerType).toBe(providerType)
    }
  )

  it("accepts published ENABLED leaves", async () => {
    const harness = createHarness()
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ categoryKeys: [ENABLED_LEAF, SECOND_ENABLED_LEAF] }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.categoryCodes).toEqual([
      ENABLED_LEAF,
      SECOND_ENABLED_LEAF,
    ])
  })

  it.each([
    ["coming soon leaf", COMING_SOON_LEAF],
    ["root category", ROOT_CATEGORY],
    ["group category", GROUP_CATEGORY],
    ["unknown key", "business.does-not-exist"],
  ])("rejects %s", async (_label, categoryKey) => {
    const harness = createHarness()
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ categoryKeys: [categoryKey] }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("accepts remote delivery and rejects on_site and hybrid", async () => {
    const remote = createHarness()
    expect(
      (
        await updateProviderWorkFocus(
          context,
          workFocusInput({ deliveryMode: "remote" }),
          remote.dependencies
        )
      ).ok
    ).toBe(true)

    for (const deliveryMode of ["on_site", "hybrid"]) {
      const harness = createHarness()
      const result = await updateProviderWorkFocus(
        context,
        workFocusInput({ deliveryMode }),
        harness.dependencies
      )
      expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
      expect(harness.updateCalls).toBe(0)
    }
  })

  it("rejects an invalid provider type", async () => {
    const harness = createHarness()
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ providerType: "agency" }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("writes only providerType, categoryCodes, deliveryMode, and serviceTypeScopes", async () => {
    const harness = createHarness()
    await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(Object.keys(harness.patches[0] ?? {}).sort()).toEqual([
      "categoryCodes",
      "deliveryMode",
      "providerType",
      "serviceTypeScopes",
    ])
  })

  it("cannot reach ownership, state, visibility, handle, or capability", async () => {
    const harness = createHarness()
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        userId: OTHER_OWNER,
        providerProfileId: "30000000-0000-4000-8000-000000000009",
        state: "active",
        publicVisibility: true,
        publicHandle: "forged-handle",
        capabilityCode: "service.publish",
        providerActivityBlocked: false,
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    const patch = harness.patches[0] ?? {}
    for (const forbidden of [
      "userId",
      "providerProfileId",
      "state",
      "publicVisibility",
      "publicHandle",
      "capabilityCode",
      "providerActivityBlocked",
    ]) {
      expect(patch).not.toHaveProperty(forbidden)
    }
    expect(harness.state.profile?.userId).toBe(OWNER)
    expect(harness.state.profile?.state).toBe("draft")
    expect(harness.state.profile?.publicVisibility).toBe(false)
    expect(harness.state.profile?.publicHandle).toBeNull()
  })
})

describe("updateProviderWorkFocus incompatible-skill pivot", () => {
  function pivotHarness(skills: ReadonlyArray<{ skillId: string }>) {
    return createHarness({
      profile: draftProfile({ categoryCodes: [GROUP_CATEGORY], skills }),
    })
  }

  it("accepts a compatible change without requiring confirmation or touching skills", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [ENABLED_LEAF],
        skills: [{ skillId: APPLICABLE_SKILL }],
      }),
    })
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ categoryKeys: [ENABLED_LEAF, SECOND_ENABLED_LEAF] }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.updateCalls).toBe(1)
    expect(harness.patches[0]).not.toHaveProperty("skills")
    expect(harness.state.profile?.skills).toEqual([{ skillId: APPLICABLE_SKILL }])
  })

  it.each([
    ["absent", {}],
    ["false", { confirmIncompatibleSkillRemoval: false }],
    ["a truthy non-boolean", { confirmIncompatibleSkillRemoval: "true" }],
    ["null", { confirmIncompatibleSkillRemoval: null }],
    ["1", { confirmIncompatibleSkillRemoval: 1 }],
  ])(
    "fails closed with zero writes when confirmation is %s",
    async (_name, overrides) => {
      const harness = pivotHarness([{ skillId: UNRELATED_SKILL }])
      const result = await updateProviderWorkFocus(
        context,
        workFocusInput(overrides),
        harness.dependencies
      )

      expect(result).toEqual({
        ok: false,
        code: "PROFILE_CONSISTENCY_CONFLICT",
      })
      expect(harness.updateCalls).toBe(0)
      expect(harness.patches).toEqual([])
      expect(harness.state.profile?.skills).toEqual([
        { skillId: UNRELATED_SKILL },
      ])
      expect(harness.state.profile?.categoryCodes).toEqual([GROUP_CATEGORY])
      expect(harness.state.profile?.version).toBe(1)
    }
  )

  it("removes only the incompatible skills in one atomic write when confirmed", async () => {
    const harness = pivotHarness([
      { skillId: APPLICABLE_SKILL },
      { skillId: UNRELATED_SKILL },
    ])
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleSkillRemoval: true }),
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: { profileVersion: 2, profileState: "DRAFT", publicVisibility: false },
    })
    expect(harness.updateCalls).toBe(1)
    expect(Object.keys(harness.patches[0] ?? {}).sort()).toEqual([
      "categoryCodes",
      "deliveryMode",
      "providerType",
      "serviceTypeScopes",
      "skills",
    ])
    expect(harness.state.profile?.skills).toEqual([
      { skillId: APPLICABLE_SKILL },
    ])
    expect(harness.state.profile?.categoryCodes).toEqual([ENABLED_LEAF])
    expect(harness.state.profile?.providerType).toBe("individual")
    expect(harness.state.profile?.deliveryMode).toBe("remote")
    expect(harness.state.profile?.version).toBe(2)
  })

  it("persists an empty skill set when the intersection is empty and removal is confirmed", async () => {
    const harness = pivotHarness([{ skillId: UNRELATED_SKILL }])
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleSkillRemoval: true }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.updateCalls).toBe(1)
    expect(harness.patches[0]).toHaveProperty("skills", [])
    expect(harness.state.profile?.skills).toEqual([])
    expect(harness.state.profile?.categoryCodes).toEqual([ENABLED_LEAF])
    expect(harness.state.profile?.state).toBe("draft")
    expect(harness.state.profile?.publicVisibility).toBe(false)
    expect(harness.state.profile?.publicHandle).toBeNull()
  })

  it("never lets the browser name, add, or substitute a surviving skill", async () => {
    const harness = pivotHarness([
      { skillId: APPLICABLE_SKILL },
      { skillId: UNRELATED_SKILL },
    ])
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        confirmIncompatibleSkillRemoval: true,
        skills: [{ skillId: UNRELATED_SKILL }],
        skillIds: [UNRELATED_SKILL, SECOND_APPLICABLE_SKILL],
        removeSkillIds: [APPLICABLE_SKILL],
        compatibleSkills: [{ skillId: UNRELATED_SKILL }],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    // The server-computed partition wins over every browser-supplied hint.
    expect(harness.state.profile?.skills).toEqual([
      { skillId: APPLICABLE_SKILL },
    ])
    expect(harness.patches[0]).toHaveProperty("skills", [
      { skillId: APPLICABLE_SKILL },
    ])
  })

  it("does not persist the confirmation flag", async () => {
    const harness = pivotHarness([{ skillId: UNRELATED_SKILL }])
    await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleSkillRemoval: true }),
      harness.dependencies
    )

    expect(harness.patches[0]).not.toHaveProperty(
      "confirmIncompatibleSkillRemoval"
    )
    expect(harness.state.profile).not.toHaveProperty(
      "confirmIncompatibleSkillRemoval"
    )
  })

  it("still enforces CAS on a confirmed pivot", async () => {
    const harness = pivotHarness([{ skillId: UNRELATED_SKILL }])
    const first = await updateProviderWorkFocus(
      context,
      workFocusInput({ expectedVersion: 1, confirmIncompatibleSkillRemoval: true }),
      harness.dependencies
    )
    const retry = await updateProviderWorkFocus(
      context,
      workFocusInput({ expectedVersion: 1, confirmIncompatibleSkillRemoval: true }),
      harness.dependencies
    )

    expect(first.ok).toBe(true)
    expect(retry).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.updateCalls).toBe(1)
  })

  it("rejects an invalid work focus before considering confirmation", async () => {
    const harness = pivotHarness([{ skillId: UNRELATED_SKILL }])
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [COMING_SOON_LEAF],
        confirmIncompatibleSkillRemoval: true,
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
    expect(harness.state.profile?.skills).toEqual([
      { skillId: UNRELATED_SKILL },
    ])
  })

  it("still requires the full authority boundary before a confirmed pivot", async () => {
    const harness = pivotHarness([{ skillId: UNRELATED_SKILL }])
    harness.state.grant = null

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleSkillRemoval: true }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "CAPABILITY_DENIED" })
    expect(harness.updateCalls).toBe(0)
  })
})

describe("updateProviderProfessionalProfile", () => {
  function savedWorkFocusHarness(
    overrides: Partial<ProviderProfileOwnerProjection> = {}
  ) {
    return createHarness({
      profile: draftProfile({
        providerType: "individual",
        categoryCodes: [ENABLED_LEAF],
        deliveryMode: "remote",
        ...overrides,
      }),
    })
  }

  it("validates skills against the saved work focus, not the request", async () => {
    const harness = savedWorkFocusHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput({
        categoryKeys: [GROUP_CATEGORY],
        skillIds: [APPLICABLE_SKILL],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]).not.toHaveProperty("categoryCodes")
  })

  it("rejects a skill outside the saved work focus even when a matching category is submitted", async () => {
    const harness = savedWorkFocusHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput({
        categoryKeys: ["motion-graphics-animation.2d-animation"],
        skillIds: [UNRELATED_SKILL],
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("requires a saved work focus before a professional profile can be written", async () => {
    const harness = createHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_CONSISTENCY_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
  })

  it("accepts a valid title and summary", async () => {
    const harness = savedWorkFocusHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput(),
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: {
        profileVersion: 2,
        profileState: "DRAFT",
        publicVisibility: false,
      },
    })
    expect(harness.patches[0]?.publicTitle).toBe("Business planning specialist")
  })

  it.each([
    ["empty title", { publicTitle: "" }],
    ["whitespace title", { publicTitle: "   " }],
    ["oversized title", { publicTitle: "t".repeat(129) }],
    ["empty summary", { publicSummary: "" }],
    ["oversized summary", { publicSummary: "s".repeat(513) }],
  ])("rejects %s", async (_label, overrides) => {
    const harness = savedWorkFocusHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput(overrides),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("accepts published skills applicable to the saved work focus", async () => {
    const harness = savedWorkFocusHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput({
        skillIds: [APPLICABLE_SKILL, SECOND_APPLICABLE_SKILL],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.skills).toEqual([
      { skillId: APPLICABLE_SKILL },
      { skillId: SECOND_APPLICABLE_SKILL },
    ])
  })

  it.each([
    ["unknown skill", { skillIds: ["skill.not-published"] }],
    ["duplicate skill", { skillIds: [APPLICABLE_SKILL, APPLICABLE_SKILL] }],
    ["free-text skill label", { skillIds: ["Financial Forecasting"] }],
    ["free-text skill object", { skillIds: [{ skillId: APPLICABLE_SKILL }] }],
    ["empty skill selection", { skillIds: [] }],
  ])("rejects %s", async (_label, overrides) => {
    const harness = savedWorkFocusHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput(overrides),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("accepts published language codes", async () => {
    const harness = savedWorkFocusHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput({ languageCodes: ["ar", "en", "tr"] }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.languages).toEqual([
      { code: "ar" },
      { code: "en" },
      { code: "tr" },
    ])
  })

  it.each([
    ["unknown language", { languageCodes: ["xx"] }],
    ["duplicate language", { languageCodes: ["ar", "ar"] }],
    ["free-text language", { languageCodes: ["Arabic"] }],
    ["empty language selection", { languageCodes: [] }],
  ])("rejects %s", async (_label, overrides) => {
    const harness = savedWorkFocusHarness()
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput(overrides),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects a stale expectedVersion", async () => {
    const harness = savedWorkFocusHarness({ version: 7 })
    const result = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput({ expectedVersion: 6 }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
  })

  it("writes only publicTitle, publicSummary, skills, and languages", async () => {
    const harness = savedWorkFocusHarness()
    await updateProviderProfessionalProfile(
      context,
      professionalProfileInput(),
      harness.dependencies
    )

    expect(Object.keys(harness.patches[0] ?? {}).sort()).toEqual([
      "languages",
      "publicSummary",
      "publicTitle",
      "skills",
    ])
    expect(harness.state.profile?.providerType).toBe("individual")
    expect(harness.state.profile?.categoryCodes).toEqual([ENABLED_LEAF])
    expect(harness.state.profile?.deliveryMode).toBe("remote")
  })

  it("requires the same authority boundary as the work focus command", async () => {
    for (const [state, expected] of [
      [{ grant: null }, "CAPABILITY_DENIED"],
      [{ restriction: null }, "DEPENDENCY_UNAVAILABLE"],
      [{ profile: null }, "PROFILE_NOT_FOUND"],
    ] as const) {
      const harness = createHarness({
        profile: draftProfile({ categoryCodes: [ENABLED_LEAF] }),
        ...state,
      })
      const result = await updateProviderProfessionalProfile(
        context,
        professionalProfileInput(),
        harness.dependencies
      )
      expect(result).toEqual({ ok: false, code: expected })
      expect(harness.updateCalls).toBe(0)
    }
  })
})

describe("core mutation publication safety", () => {
  it("leaves the profile in draft with public visibility off after both commands", async () => {
    const harness = createHarness()

    const workFocus = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )
    expect(workFocus.ok).toBe(true)

    const professional = await updateProviderProfessionalProfile(
      context,
      professionalProfileInput({ expectedVersion: 2 }),
      harness.dependencies
    )
    expect(professional).toEqual({
      ok: true,
      value: {
        profileVersion: 3,
        profileState: "DRAFT",
        publicVisibility: false,
      },
    })

    expect(harness.state.profile?.state).toBe("draft")
    expect(harness.state.profile?.publicVisibility).toBe(false)
    expect(harness.state.profile?.publicHandle).toBeNull()
  })

  it("returns no internal identifier in the success DTO", async () => {
    const harness = createHarness()
    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.keys(result.value).sort()).toEqual([
      "profileState",
      "profileVersion",
      "publicVisibility",
    ])
    expect(JSON.stringify(result.value)).not.toContain(PROFILE_ID)
    expect(JSON.stringify(result.value)).not.toContain(OWNER)
  })

  it("an exact retry after a successful write returns a version conflict", async () => {
    const harness = createHarness()
    const first = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )
    expect(first.ok).toBe(true)

    const retry = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )
    expect(retry).toEqual({ ok: false, code: "VERSION_CONFLICT" })
  })
})

describe("updateProviderBackground authority boundary", () => {
  it("accepts an authenticated draft candidate and returns the new version", async () => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput(),
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: {
        profileVersion: 2,
        profileState: "DRAFT",
        publicVisibility: false,
      },
    })
  })

  it("rejects an owner without an active services.provider grant", async () => {
    const harness = createHarness({ grant: null })
    const result = await updateProviderBackground(
      context,
      backgroundInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "CAPABILITY_DENIED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects an owner without a provider profile", async () => {
    const harness = createHarness({ profile: null })
    const result = await updateProviderBackground(
      context,
      backgroundInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_NOT_FOUND" })
    expect(harness.updateCalls).toBe(0)
  })

  it.each(["active", "restricted", "archived"] as const)(
    "rejects a %s (non-draft) profile",
    async (state) => {
      const harness = createHarness({ profile: draftProfile({ state }) })
      const result = await updateProviderBackground(
        context,
        backgroundInput(),
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "PROFILE_STATE_INVALID" })
      expect(harness.updateCalls).toBe(0)
    }
  )

  it("never reads a missing restriction record as a clear baseline", async () => {
    const harness = createHarness({ restriction: null })
    const result = await updateProviderBackground(
      context,
      backgroundInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects a blocked provider", async () => {
    const harness = createHarness({
      restriction: Object.freeze({
        ...clearRestriction(),
        providerActivityBlocked: true,
      }),
    })
    const result = await updateProviderBackground(
      context,
      backgroundInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "RESTRICTION_BLOCKED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects a stale expectedVersion", async () => {
    const harness = createHarness({ profile: draftProfile({ version: 4 }) })
    const result = await updateProviderBackground(
      context,
      backgroundInput({ expectedVersion: 3 }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
  })
})

describe("updateProviderBackground governed input", () => {
  it("accepts valid empty optional arrays", async () => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput(),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]).toEqual({
      workExperience: [],
      education: [],
      credentials: [],
      portfolio: [],
    })
  })

  it("accepts valid work experience", async () => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput({
        workExperience: [
          {
            title: "Analyst",
            organization: "Acme Corp",
            startYear: 2020,
            endYear: 2023,
          },
        ],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.workExperience).toEqual([
      {
        title: "Analyst",
        organization: "Acme Corp",
        startYear: 2020,
        endYear: 2023,
      },
    ])
  })

  it("accepts valid education", async () => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput({
        education: [{ institution: "KSU", degree: "BSc", year: 2019 }],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.education).toEqual([
      { institution: "KSU", degree: "BSc", year: 2019 },
    ])
  })

  it("accepts valid credential descriptive content", async () => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput({
        credentials: [{ name: "PMP", issuer: "PMI", year: 2021 }],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.credentials).toEqual([
      { name: "PMP", issuer: "PMI", year: 2021 },
    ])
  })

  it("accepts valid text portfolio metadata", async () => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput({
        portfolio: [
          {
            title: "Retail plan",
            description: "A sample business plan",
            showcasePublicly: false,
          },
        ],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.portfolio).toEqual([
      {
        title: "Retail plan",
        description: "A sample business plan",
        showcasePublicly: false,
      },
    ])
  })

  it.each([
    ["verified", { credentials: [{ name: "PMP", verified: true }] }],
    ["verificationTier", { credentials: [{ name: "PMP", verificationTier: "jnbk_verified_active" }] }],
    ["reviewStatus", { credentials: [{ name: "PMP", reviewStatus: "approved" }] }],
    ["adminApproved", { credentials: [{ name: "PMP", adminApproved: true }] }],
    ["credentialVerified", { credentials: [{ name: "PMP", credentialVerified: true }] }],
  ])("rejects trusted credential field %s", async (_label, overrides) => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput(overrides),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects unknown nested work experience fields", async () => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput({
        workExperience: [
          {
            title: "Analyst",
            organization: "Acme",
            startYear: 2020,
            userId: OWNER,
          },
        ],
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("writes only workExperience, education, credentials, and portfolio", async () => {
    const harness = createHarness()
    await updateProviderBackground(
      context,
      backgroundInput({
        workExperience: [
          { title: "Analyst", organization: "Acme", startYear: 2020 },
        ],
      }),
      harness.dependencies
    )

    expect(Object.keys(harness.patches[0] ?? {}).sort()).toEqual([
      "credentials",
      "education",
      "portfolio",
      "workExperience",
    ])
    expect(harness.state.profile?.publicTitle).toBeNull()
    expect(harness.state.profile?.availabilitySummary).toBeNull()
  })

  it("cannot reach ownership, state, visibility, or handle through extra fields", async () => {
    const harness = createHarness()
    const result = await updateProviderBackground(
      context,
      backgroundInput({
        userId: OTHER_OWNER,
        providerProfileId: "30000000-0000-4000-8000-000000000009",
        state: "active",
        publicVisibility: true,
        publicHandle: "forged-handle",
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    const patch = harness.patches[0] ?? {}
    for (const forbidden of [
      "userId",
      "providerProfileId",
      "state",
      "publicVisibility",
      "publicHandle",
    ]) {
      expect(patch).not.toHaveProperty(forbidden)
    }
  })
})

describe("updateProviderAvailability", () => {
  it("accepts a valid availabilitySummary", async () => {
    const harness = createHarness()
    const result = await updateProviderAvailability(
      context,
      availabilityInput(),
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: {
        profileVersion: 2,
        profileState: "DRAFT",
        publicVisibility: false,
      },
    })
    expect(harness.patches[0]?.availabilitySummary).toBe("Weekdays, 9am-5pm")
  })

  it("accepts null to clear availability", async () => {
    const harness = createHarness({
      profile: draftProfile({ availabilitySummary: "Previously saved" }),
    })
    const result = await updateProviderAvailability(
      context,
      availabilityInput({ availabilitySummary: null }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.availabilitySummary).toBeNull()
    expect(harness.state.profile?.availabilitySummary).toBeNull()
  })

  it("rejects whitespace-only availability", async () => {
    const harness = createHarness()
    const result = await updateProviderAvailability(
      context,
      availabilityInput({ availabilitySummary: "   " }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects an oversized availability summary", async () => {
    const harness = createHarness()
    const result = await updateProviderAvailability(
      context,
      availabilityInput({ availabilitySummary: "a".repeat(257) }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects a stale expectedVersion", async () => {
    const harness = createHarness({ profile: draftProfile({ version: 5 }) })
    const result = await updateProviderAvailability(
      context,
      availabilityInput({ expectedVersion: 4 }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
  })

  it("writes only availabilitySummary", async () => {
    const harness = createHarness()
    await updateProviderAvailability(
      context,
      availabilityInput(),
      harness.dependencies
    )

    expect(Object.keys(harness.patches[0] ?? {})).toEqual(["availabilitySummary"])
    expect(harness.state.profile?.workExperience).toEqual([])
  })

  it("requires the same authority boundary as the work focus command", async () => {
    for (const [state, expected] of [
      [{ grant: null }, "CAPABILITY_DENIED"],
      [{ restriction: null }, "DEPENDENCY_UNAVAILABLE"],
      [{ profile: null }, "PROFILE_NOT_FOUND"],
    ] as const) {
      const harness = createHarness(state)
      const result = await updateProviderAvailability(
        context,
        availabilityInput(),
        harness.dependencies
      )
      expect(result).toEqual({ ok: false, code: expected })
      expect(harness.updateCalls).toBe(0)
    }
  })
})

describe("secondary mutation readiness projection", () => {
  const EVALUATED_AT = new Date("2026-08-19T10:00:00.000Z")

  function projectionInput(profile: ProviderProfileOwnerProjection) {
    const domain = mapProviderProfileOwnerProjectionToDomain(profile)
    return {
      locale: "en" as const,
      profile: Object.freeze({
        ...domain,
        providerProfileId: PROFILE_ID,
        ownerUserId: OWNER,
      }),
      restrictions: {
        providerActivityBlocked: false,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
      phoneVerification: { verified: true },
      agreements: { allRequiredAccepted: true },
      firstPrivateGigDraftPresent: true,
      accountState: "enabled" as const,
      evaluatedAt: EVALUATED_AT,
    }
  }

  function stageState(
    dto: { requirements: ReadonlyArray<{ stage: string; state: string }> },
    stage: string
  ) {
    return dto.requirements.find((entry) => entry.stage === stage)?.state
  }

  function completeDraftProfile(
    overrides: Partial<ProviderProfileOwnerProjection> = {}
  ): ProviderProfileOwnerProjection {
    return draftProfile({
      providerType: "individual",
      categoryCodes: [ENABLED_LEAF],
      serviceTypeScopes: [],
      deliveryMode: "remote",
      publicTitle: "Planner",
      publicSummary: "Plans and research.",
      skills: [{ skillId: APPLICABLE_SKILL }],
      languages: [{ code: "en" }],
      availabilitySummary: "Weekdays",
      ...overrides,
    })
  }

  it("does not block onboarding when background remains empty", async () => {
    const harness = createHarness({ profile: completeDraftProfile() })
    const result = await updateProviderBackground(
      context,
      backgroundInput(),
      harness.dependencies
    )
    expect(result.ok).toBe(true)

    const projected = projectProviderOnboardingV1(
      projectionInput(harness.state.profile!)
    )
    expect(projected.ok).toBe(true)
    if (!projected.ok) return
    expect(projected.value.background.optional).toBe(true)
    expect(projected.value.nextAction).toBe("NONE")
    expect(
      projected.value.requirements.every((entry) => entry.state === "SATISFIED")
    ).toBe(true)
  })

  it("keeps AVAILABILITY missing when availability is cleared", async () => {
    const harness = createHarness({ profile: completeDraftProfile() })
    const result = await updateProviderAvailability(
      context,
      availabilityInput({ availabilitySummary: null }),
      harness.dependencies
    )
    expect(result.ok).toBe(true)

    const projected = projectProviderOnboardingV1(
      projectionInput(harness.state.profile!)
    )
    expect(projected.ok).toBe(true)
    if (!projected.ok) return
    expect(stageState(projected.value, "AVAILABILITY")).toBe("MISSING")
    expect(projected.value.nextAction).toBe("COMPLETE_AVAILABILITY")
  })

  it("advances past AVAILABILITY when availability is completed", async () => {
    const harness = createHarness({
      profile: completeDraftProfile({ availabilitySummary: null }),
    })
    const result = await updateProviderAvailability(
      context,
      availabilityInput({ availabilitySummary: "Evenings and weekends" }),
      harness.dependencies
    )
    expect(result.ok).toBe(true)

    const projected = projectProviderOnboardingV1(
      projectionInput(harness.state.profile!)
    )
    expect(projected.ok).toBe(true)
    if (!projected.ok) return
    expect(stageState(projected.value, "AVAILABILITY")).toBe("SATISFIED")
    expect(projected.value.nextAction).toBe("NONE")
  })
})

/**
 * Persisted service-type integrity is resolved once, in the shared
 * `authorizeDraftProfileMutation` boundary, so the fail-closed legacy rule binds
 * every core profile command rather than Work Focus alone. These cases exercise
 * the four commands through their public entry points and assert zero
 * repository writes; none of them inspects source text.
 */
describe("persisted service-type integrity across every core mutation", () => {
  const AMBIGUOUS_PROFILES = [
    ["a single legacy value", { serviceTypeCodes: ["legacy-value"] }],
    [
      "multiple legacy values",
      { serviceTypeCodes: ["legacy-value", "other-legacy-value"] },
    ],
    ["a non-array legacy value", { serviceTypeCodes: "legacy-value" }],
    ["a malformed persisted scope entry", { serviceTypeScopes: ["not-an-object"] }],
    [
      "a persisted scope missing its group",
      { serviceTypeScopes: [{ categoryKey: ENABLED_LEAF, valueKeys: ["web-app"] }] },
    ],
    [
      "a duplicated persisted scope category",
      {
        serviceTypeScopes: [
          { categoryKey: ENABLED_LEAF, groupKey: "dev-scope", valueKeys: ["web-app"] },
          {
            categoryKey: ENABLED_LEAF,
            groupKey: "dev-scope",
            valueKeys: ["landing-site"],
          },
        ],
      },
    ],
  ] as const

  const COMMANDS = [
    [
      "updateProviderWorkFocus",
      (deps: ReturnType<typeof createHarness>["dependencies"]) =>
        updateProviderWorkFocus(context, workFocusInput(), deps),
    ],
    [
      "updateProviderProfessionalProfile",
      (deps: ReturnType<typeof createHarness>["dependencies"]) =>
        updateProviderProfessionalProfile(
          context,
          professionalProfileInput(),
          deps
        ),
    ],
    [
      "updateProviderBackground",
      (deps: ReturnType<typeof createHarness>["dependencies"]) =>
        updateProviderBackground(context, backgroundInput(), deps),
    ],
    [
      "updateProviderAvailability",
      (deps: ReturnType<typeof createHarness>["dependencies"]) =>
        updateProviderAvailability(context, availabilityInput(), deps),
    ],
  ] as const

  for (const [commandName, invoke] of COMMANDS) {
    it.each(AMBIGUOUS_PROFILES)(
      `${commandName} fails closed with zero writes on %s`,
      async (_name, overrides) => {
        const harness = createHarness({
          profile: draftProfile({
            categoryCodes: [ENABLED_LEAF],
            providerType: "individual",
            deliveryMode: "remote",
            ...(overrides as Partial<ProviderProfileOwnerProjection>),
          }),
        })

        const result = await invoke(harness.dependencies)

        expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
        expect(harness.updateCalls).toBe(0)
        expect(harness.patches).toEqual([])
      }
    )
  }

  it("never echoes a stored legacy value back to the caller", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [ENABLED_LEAF],
        providerType: "individual",
        deliveryMode: "remote",
        serviceTypeCodes: ["super-secret-legacy-value"],
      } as Partial<ProviderProfileOwnerProjection>),
    })

    const results = [
      await updateProviderWorkFocus(context, workFocusInput(), harness.dependencies),
      await updateProviderProfessionalProfile(
        context,
        professionalProfileInput(),
        harness.dependencies
      ),
      await updateProviderBackground(context, backgroundInput(), harness.dependencies),
      await updateProviderAvailability(
        context,
        availabilityInput(),
        harness.dependencies
      ),
    ]

    for (const result of results) {
      expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
      expect(JSON.stringify(result)).not.toContain("super-secret-legacy-value")
      expect(Object.keys(result).sort()).toEqual(["code", "ok"])
    }
    expect(harness.updateCalls).toBe(0)
  })

  it("still accepts every command when the legacy field is absent or empty", async () => {
    for (const legacy of [undefined, []]) {
      const overrides =
        legacy === undefined ? {} : { serviceTypeCodes: legacy }

      const workFocus = createHarness({
        profile: draftProfile({
          ...(overrides as Partial<ProviderProfileOwnerProjection>),
        }),
      })
      expect(
        (await updateProviderWorkFocus(context, workFocusInput(), workFocus.dependencies))
          .ok
      ).toBe(true)
      expect(workFocus.patches[0]).not.toHaveProperty("serviceTypeCodes")

      const professional = createHarness({
        profile: draftProfile({
          categoryCodes: [ENABLED_LEAF],
          ...(overrides as Partial<ProviderProfileOwnerProjection>),
        }),
      })
      expect(
        (
          await updateProviderProfessionalProfile(
            context,
            professionalProfileInput(),
            professional.dependencies
          )
        ).ok
      ).toBe(true)

      const background = createHarness({
        profile: draftProfile({
          ...(overrides as Partial<ProviderProfileOwnerProjection>),
        }),
      })
      expect(
        (await updateProviderBackground(context, backgroundInput(), background.dependencies))
          .ok
      ).toBe(true)

      const availability = createHarness({
        profile: draftProfile({
          ...(overrides as Partial<ProviderProfileOwnerProjection>),
        }),
      })
      expect(
        (
          await updateProviderAvailability(
            context,
            availabilityInput(),
            availability.dependencies
          )
        ).ok
      ).toBe(true)
    }
  })
})

/**
 * Malformed stored provider content must never become an oracle. Every earlier
 * authority decision has to win against a profile that would otherwise fail the
 * integrity check, otherwise an unauthorized caller could distinguish an
 * ambiguous document from a clean one.
 */
describe("authority ordering is preserved ahead of persisted integrity", () => {
  function ambiguousProfile(
    overrides: Partial<ProviderProfileOwnerProjection> = {}
  ): ProviderProfileOwnerProjection {
    return draftProfile({
      categoryCodes: [ENABLED_LEAF],
      providerType: "individual",
      deliveryMode: "remote",
      serviceTypeCodes: ["legacy-value"],
      ...overrides,
    } as Partial<ProviderProfileOwnerProjection>)
  }

  const COMMANDS = [
    [
      "updateProviderWorkFocus",
      (
        ctx: ProviderCoreMutationContext,
        deps: ReturnType<typeof createHarness>["dependencies"],
        expectedVersion: number
      ) => updateProviderWorkFocus(ctx, workFocusInput({ expectedVersion }), deps),
    ],
    [
      "updateProviderProfessionalProfile",
      (
        ctx: ProviderCoreMutationContext,
        deps: ReturnType<typeof createHarness>["dependencies"],
        expectedVersion: number
      ) =>
        updateProviderProfessionalProfile(
          ctx,
          professionalProfileInput({ expectedVersion }),
          deps
        ),
    ],
    [
      "updateProviderBackground",
      (
        ctx: ProviderCoreMutationContext,
        deps: ReturnType<typeof createHarness>["dependencies"],
        expectedVersion: number
      ) => updateProviderBackground(ctx, backgroundInput({ expectedVersion }), deps),
    ],
    [
      "updateProviderAvailability",
      (
        ctx: ProviderCoreMutationContext,
        deps: ReturnType<typeof createHarness>["dependencies"],
        expectedVersion: number
      ) => updateProviderAvailability(ctx, availabilityInput({ expectedVersion }), deps),
    ],
  ] as const

  for (const [commandName, invoke] of COMMANDS) {
    it(`${commandName} reports the disabled account, not the integrity failure`, async () => {
      const harness = createHarness({ profile: ambiguousProfile() })
      const result = await invoke(
        Object.freeze({
          ...context,
          principal: Object.freeze({
            ...context.principal,
            accountState: "suspended" as const,
          }),
        }),
        harness.dependencies,
        1
      )

      expect(result).toEqual({ ok: false, code: "ACCOUNT_STATE_DENIED" })
      expect(harness.updateCalls).toBe(0)
    })

    it(`${commandName} reports the missing capability, not the integrity failure`, async () => {
      const harness = createHarness({ profile: ambiguousProfile(), grant: null })
      const result = await invoke(context, harness.dependencies, 1)

      expect(result).toEqual({ ok: false, code: "CAPABILITY_DENIED" })
      expect(harness.updateCalls).toBe(0)
    })

    it(`${commandName} reports the wrong capability, not the integrity failure`, async () => {
      const harness = createHarness({
        profile: ambiguousProfile(),
        grant: Object.freeze({
          ...activeGrant(),
          capabilityCode: "services.customer",
        }) as CapabilityGrantProjection,
      })
      const result = await invoke(context, harness.dependencies, 1)

      expect(result).toEqual({ ok: false, code: "CAPABILITY_DENIED" })
      expect(harness.updateCalls).toBe(0)
    })

    it(`${commandName} reports the foreign profile, not the integrity failure`, async () => {
      const harness = createHarness({
        profile: ambiguousProfile({ userId: OTHER_OWNER }),
      })
      const result = await invoke(context, harness.dependencies, 1)

      expect(result).toEqual({ ok: false, code: "PROFILE_NOT_FOUND" })
      expect(harness.updateCalls).toBe(0)
    })

    it(`${commandName} reports the non-draft state, not the integrity failure`, async () => {
      const harness = createHarness({
        profile: ambiguousProfile({ state: "active" }),
      })
      const result = await invoke(context, harness.dependencies, 1)

      expect(result).toEqual({ ok: false, code: "PROFILE_STATE_INVALID" })
      expect(harness.updateCalls).toBe(0)
    })

    it(`${commandName} reports the stale version, not the integrity failure`, async () => {
      const harness = createHarness({ profile: ambiguousProfile({ version: 4 }) })
      const result = await invoke(context, harness.dependencies, 1)

      expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
      expect(harness.updateCalls).toBe(0)
    })

    it(`${commandName} reports the unavailable restriction, not the integrity failure`, async () => {
      const harness = createHarness({
        profile: ambiguousProfile(),
        restriction: null,
      })
      const result = await invoke(context, harness.dependencies, 1)

      expect(result).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
      expect(harness.updateCalls).toBe(0)
    })

    it(`${commandName} reports the blocking restriction, not the integrity failure`, async () => {
      const harness = createHarness({
        profile: ambiguousProfile(),
        restriction: Object.freeze({
          ...clearRestriction(),
          providerActivityBlocked: true,
        }),
      })
      const result = await invoke(context, harness.dependencies, 1)

      expect(result).toEqual({ ok: false, code: "RESTRICTION_BLOCKED" })
      expect(harness.updateCalls).toBe(0)
    })
  }
})
