import { beforeEach, describe, expect, it } from "vitest"

import { createPrincipal } from "@/lib/auth/principal"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import { parseInternalUserId } from "@/lib/db/object-id"
import type {
  ProviderProfileContentPatch,
  ProviderProfileOwnerProjection,
} from "@/lib/db/repositories/provider-profile-document"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import type { ProviderRestrictionProjection } from "@/lib/db/repositories/provider-restriction-document"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import {
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import {
  createProviderActiveProfileMutationDependencies,
  loadActiveProviderPrivateProfile,
  updateActiveProviderAvailability,
  updateActiveProviderBackground,
  updateActiveProviderProfessionalProfile,
  type ProviderActiveProfileMutationContext,
} from "@/lib/providers/profile/application"
import {
  PROVIDER_WORK_FOCUS_ACTIVE_EDIT_CLASSIFICATION,
  projectProviderActiveProfileEditorV1,
} from "@/lib/providers/profile/private-projection"
import {
  createProviderCoreMutationDependencies,
  updateProviderProfessionalProfile,
} from "@/lib/providers/onboarding/core-mutations"
import { evaluateProviderCapability } from "@/lib/domain/providers/capability-evaluator"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000601")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000602")
const PROFILE_ID = parseProviderProfileId(
  "20000000-0000-4000-8000-000000000601"
)
const NOW = new Date("2026-08-25T07:00:00.000Z")

const ENABLED_LEAF = "business.business-plans"
const APPLICABLE_SKILL = "skill.financial-forecasting"
const UNRELATED_SKILL = "skill.2d-animation"

function mutationContext(): ProviderActiveProfileMutationContext {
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
      requestId: "active-profile-request",
      correlationId: "active-profile-correlation",
      actorUserId: OWNER,
      securityVersion: 3,
    }),
    locale: "en" as const,
  })
}

function activeProfile(
  overrides: Partial<ProviderProfileOwnerProjection> = {}
): ProviderProfileOwnerProjection {
  return Object.freeze({
    _id: PROFILE_ID,
    userId: OWNER,
    state: "active",
    publicHandle: null,
    publicVisibility: false,
    providerType: "individual",
    categoryCodes: [ENABLED_LEAF],
    serviceTypeScopes: [],
    deliveryMode: "remote",
    regionCode: null,
    city: null,
    serviceAreaSummary: null,
    publicTitle: "Business planning specialist",
    publicSummary: "Investor-ready business plans.",
    skills: [{ skillId: APPLICABLE_SKILL }],
    languages: [{ code: "en" }],
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    availabilitySummary: "Weekdays",
    createdAt: NOW,
    updatedAt: NOW,
    version: 2,
    ...overrides,
  })
}

function draftProfile(
  overrides: Partial<ProviderProfileOwnerProjection> = {}
): ProviderProfileOwnerProjection {
  return activeProfile({ state: "draft", version: 1, ...overrides })
}

function activeGrant(): CapabilityGrantProjection {
  return Object.freeze({
    _id: "grant-active-profile",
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
    profile: activeProfile(),
    grant: activeGrant(),
    restriction: clearRestriction(),
    profileReadThrows: false,
    updateVersionConflict: false,
    ...state,
  }
  const patches: ProviderProfileContentPatch[] = []
  let updateCalls = 0

  const dependencies = createProviderActiveProfileMutationDependencies(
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

function professionalInput(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 2,
    publicTitle: "Updated specialist title",
    publicSummary: "Updated summary for active provider profile.",
    skillIds: [APPLICABLE_SKILL],
    languageCodes: ["en", "ar"],
    ...overrides,
  }
}

function backgroundInput(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 2,
    workExperience: [
      {
        title: "Consultant",
        organization: "JNBK",
        startYear: 2020,
      },
    ],
    education: [],
    credentials: [],
    portfolio: [],
    ...overrides,
  }
}

function availabilityInput(overrides: Record<string, unknown> = {}) {
  return {
    expectedVersion: 2,
    availabilitySummary: "Evenings only",
    ...overrides,
  }
}

let context: ProviderActiveProfileMutationContext

beforeEach(() => {
  context = mutationContext()
})

describe("active provider profile read authority", () => {
  it("returns the private editable provider profile for an active owner", async () => {
    const harness = createHarness()
    const result = await loadActiveProviderPrivateProfile(
      context,
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.state).toBe("active")
    expect(result.value.profileVersion).toBe(2)
    expect(result.value.publicVisibility).toBe(false)
    expect(result.value.publicTitle).toBe("Business planning specialist")
    expect(result.value.workFocusActiveEditClassification).toEqual(
      PROVIDER_WORK_FOCUS_ACTIVE_EDIT_CLASSIFICATION
    )
    expect(JSON.stringify(result.value)).not.toContain(OWNER)
    expect(JSON.stringify(result.value)).not.toContain(String(PROFILE_ID))
  })

  it("rejects draft profiles", async () => {
    const harness = createHarness({ profile: draftProfile() })
    const result = await loadActiveProviderPrivateProfile(
      context,
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "PROFILE_STATE_INVALID" })
  })
})

describe("active provider profile mutation authority", () => {
  it("rejects draft profiles for post-onboarding mutations", async () => {
    const harness = createHarness({ profile: draftProfile() })
    const result = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput({ expectedVersion: 1 }),
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "PROFILE_STATE_INVALID" })
    expect(harness.updateCalls).toBe(0)
  })

  it("never adopts another owner's provider profile", async () => {
    const harness = createHarness({
      profile: activeProfile({ userId: OTHER_OWNER }),
    })
    const result = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput(),
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "PROFILE_NOT_FOUND" })
    expect(harness.updateCalls).toBe(0)
  })

  it("rejects disabled accounts", async () => {
    const harness = createHarness()
    const result = await updateActiveProviderProfessionalProfile(
      Object.freeze({
        ...context,
        principal: Object.freeze({
          ...context.principal,
          accountState: "suspended" as const,
        }),
      }),
      professionalInput(),
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "ACCOUNT_STATE_DENIED" })
  })

  it("rejects missing services.provider grant", async () => {
    const harness = createHarness({ grant: null })
    const result = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput(),
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "CAPABILITY_DENIED" })
  })

  it("rejects providerActivityBlocked", async () => {
    const harness = createHarness({
      restriction: Object.freeze({
        ...clearRestriction(),
        providerActivityBlocked: true,
      }),
    })
    const result = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput(),
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "RESTRICTION_BLOCKED" })
  })

  it.each(["restricted", "archived"] as const)(
    "rejects %s profiles",
    async (state) => {
      const harness = createHarness({ profile: activeProfile({ state }) })
      const result = await updateActiveProviderProfessionalProfile(
        context,
        professionalInput(),
        harness.dependencies
      )
      expect(result).toEqual({ ok: false, code: "PROFILE_STATE_INVALID" })
    }
  )

  it("updates professional profile with expectedVersion and increments version once", async () => {
    const harness = createHarness()
    const result = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput(),
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: {
        profileVersion: 3,
        profileState: "ACTIVE",
        publicVisibility: false,
      },
    })
    expect(harness.updateCalls).toBe(1)
    expect(harness.state.profile?.state).toBe("active")
    expect(harness.state.profile?.publicVisibility).toBe(false)
    expect(harness.state.profile?.publicHandle).toBeNull()
  })

  it("validates skills against saved categories and rejects inapplicable skills", async () => {
    const harness = createHarness()
    const invalid = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput({ skillIds: [UNRELATED_SKILL] }),
      harness.dependencies
    )
    expect(invalid).toEqual({ ok: false, code: "VALIDATION_FAILED" })

    const valid = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput({ skillIds: [APPLICABLE_SKILL] }),
      harness.dependencies
    )
    expect(valid.ok).toBe(true)
  })

  it("preserves language validation", async () => {
    const harness = createHarness()
    const invalid = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput({ languageCodes: ["not-a-language"] }),
      harness.dependencies
    )
    expect(invalid).toEqual({ ok: false, code: "VALIDATION_FAILED" })
  })

  it("updates availability", async () => {
    const harness = createHarness()
    const result = await updateActiveProviderAvailability(
      context,
      availabilityInput(),
      harness.dependencies
    )
    expect(result.ok).toBe(true)
    expect(harness.state.profile?.availabilitySummary).toBe("Evenings only")
  })

  it("updates background and rejects trusted credential verification fields", async () => {
    const harness = createHarness()
    const invalid = await updateActiveProviderBackground(
      context,
      backgroundInput({
        credentials: [
          {
            name: "Cert",
            verified: true,
          },
        ],
      }),
      harness.dependencies
    )
    expect(invalid).toEqual({ ok: false, code: "VALIDATION_FAILED" })

    const valid = await updateActiveProviderBackground(
      context,
      backgroundInput(),
      harness.dependencies
    )
    expect(valid.ok).toBe(true)
    expect(harness.state.profile?.workExperience).toHaveLength(1)
  })

  it("returns VERSION_CONFLICT for stale expectedVersion", async () => {
    const harness = createHarness({ updateVersionConflict: true })
    const result = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput({ expectedVersion: 99 }),
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
  })

  it("does not mutate profile state, publicVisibility, or publicHandle", async () => {
    const harness = createHarness({
      profile: activeProfile({
        publicVisibility: false,
        publicHandle: null,
        state: "active",
      }),
    })
    await updateActiveProviderProfessionalProfile(
      context,
      professionalInput(),
      harness.dependencies
    )
    expect(harness.state.profile?.state).toBe("active")
    expect(harness.state.profile?.publicVisibility).toBe(false)
    expect(harness.state.profile?.publicHandle).toBeNull()
  })

  it("rejects writes when publicVisibility is true until P2D3", async () => {
    const harness = createHarness({
      profile: activeProfile({ publicVisibility: true, version: 2 }),
    })
    const result = await updateActiveProviderProfessionalProfile(
      context,
      professionalInput(),
      harness.dependencies
    )
    expect(result).toEqual({ ok: false, code: "PUBLIC_PROFILE_EDIT_DEFERRED" })
    expect(harness.updateCalls).toBe(0)
    expect(harness.state.profile?.publicVisibility).toBe(true)
  })

  it("still allows private read when publicVisibility is true", async () => {
    const harness = createHarness({
      profile: activeProfile({ publicVisibility: true, version: 2 }),
    })
    const result = await loadActiveProviderPrivateProfile(
      context,
      harness.dependencies
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.publicVisibility).toBe(true)
  })
})

describe("onboarding regression and work-focus classification", () => {
  it("keeps onboarding professional mutation draft-only for active profiles", async () => {
    const harnessState: HarnessState = {
      profile: activeProfile(),
      grant: activeGrant(),
      restriction: clearRestriction(),
      profileReadThrows: false,
      updateVersionConflict: false,
    }
    const onboardingDeps = createProviderCoreMutationDependencies(
      {
        providerProfiles: {
          async findByOwner(_ctx, owner) {
            return repositorySuccess(
              harnessState.profile &&
                harnessState.profile.userId === owner.ownerUserId
                ? harnessState.profile
                : null
            )
          },
          async updateByOwner() {
            return repositoryFailure("VERSION_CONFLICT", "should not write")
          },
        },
        providerRestrictions: {
          async findByOwner() {
            return repositorySuccess(harnessState.restriction)
          },
        },
        capabilityGrants: {
          async findActiveByScope() {
            return repositorySuccess(harnessState.grant)
          },
        },
      },
      () => NOW
    )

    const result = await updateProviderProfessionalProfile(
      Object.freeze({
        principal: context.principal,
        repositoryContext: context.repositoryContext,
      }),
      {
        expectedVersion: 2,
        publicTitle: "Title",
        publicSummary: "Summary",
        skillIds: [APPLICABLE_SKILL],
        languageCodes: ["en"],
      },
      onboardingDeps
    )
    expect(result).toEqual({ ok: false, code: "PROFILE_STATE_INVALID" })
  })

  it("documents work-focus active edit as deferred service reconciliation", () => {
    expect(PROVIDER_WORK_FOCUS_ACTIVE_EDIT_CLASSIFICATION).toEqual({
      classification: "NEEDS_SERVICE_RECONCILIATION",
      deferredTo: "P2D2C",
    })
    const projected = projectProviderActiveProfileEditorV1(activeProfile(), "en")
    expect(projected.ok).toBe(true)
    if (!projected.ok) return
    expect(projected.value.workFocusActiveEditClassification.deferredTo).toBe(
      "P2D2C"
    )
  })

  it("allows active profile edit while service.publish remains phone-gated", () => {
    const publish = evaluateProviderCapability("service.publish", {
      principalUserId: String(OWNER),
      accountState: "enabled",
      profile: mapProviderProfileOwnerProjectionToDomain(
        activeProfile()
      ) as never,
      phoneVerification: { verified: false },
      agreements: { allRequiredAccepted: false },
      restrictions: {
        providerActivityBlocked: false,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
      firstPrivateGigDraftPresent: true,
      evaluatedAt: NOW,
      now: NOW,
    })
    expect(publish.allowed).toBe(false)
    expect(
      publish.denialReasons?.some((code) => code === "PHONE_NOT_VERIFIED")
    ).toBe(true)
  })
})
