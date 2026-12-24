import { describe, expect, it } from "vitest"

import { createPrincipal } from "@/lib/auth/principal"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import { parseInternalUserId } from "@/lib/db/object-id"
import type {
  ProviderProfileContentPatch,
  ProviderProfileOwnerProjection,
} from "@/lib/db/repositories/provider-profile-document"
import type { ProviderRestrictionProjection } from "@/lib/db/repositories/provider-restriction-document"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import {
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import {
  createProviderCoreMutationDependencies,
  updateProviderWorkFocus,
  type ProviderCoreMutationContext,
} from "@/lib/providers/onboarding/core-mutations"
import { projectProviderOnboardingV1 } from "@/lib/providers/onboarding/private-projection"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000601")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000602")
const PROFILE_ID = parseProviderProfileId(
  "20000000-0000-4000-8000-000000000002"
)
const NOW = new Date("2026-08-19T09:00:00.000Z")

const OPTIONAL_CATEGORY = "business.business-plans"
const SECOND_OPTIONAL_CATEGORY = "business.market-research"
const REQUIRED_CATEGORY = "graphics-design.ui-ux-design"
const REQUIRED_GROUP = "dev-scope"
const SECOND_REQUIRED_CATEGORY = "programming-tech.ecommerce-development"
const SECOND_REQUIRED_VALUE = "ecommerce"
const APPLICABLE_SKILL = "skill.financial-forecasting"
const UNRELATED_SKILL = "skill.2d-animation"

function scope(
  categoryKey: string,
  groupKey: string,
  valueKeys: readonly string[]
) {
  return { categoryKey, groupKey, valueKeys: [...valueKeys] }
}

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
      requestId: "service-type-request",
      correlationId: "service-type-correlation",
      actorUserId: OWNER,
      securityVersion: 3,
    }),
  })
}

const context = mutationContext()

function draftProfile(
  overrides: Partial<ProviderProfileOwnerProjection> = {}
): ProviderProfileOwnerProjection {
  return Object.freeze({
    _id: PROFILE_ID,
    userId: OWNER,
    state: "draft",
    publicHandle: null,
    publicVisibility: false,
    providerType: "individual",
    categoryCodes: [],
    serviceTypeScopes: [],
    deliveryMode: "remote",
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
  updateThrows: boolean
  corruptUpdateResult: Partial<ProviderProfileOwnerProjection> | null
}

function createHarness(state: Partial<HarnessState> = {}) {
  const current: HarnessState = {
    profile: draftProfile(),
    grant: activeGrant(),
    restriction: clearRestriction(),
    updateThrows: false,
    corruptUpdateResult: null,
    ...state,
  }
  const patches: ProviderProfileContentPatch[] = []
  let updateCalls = 0

  const dependencies = createProviderCoreMutationDependencies(
    {
      providerProfiles: {
        async findByOwner(_ctx, owner) {
          return repositorySuccess(
            current.profile && current.profile.userId === owner.ownerUserId
              ? current.profile
              : null
          )
        },
        async updateByOwner(_ctx, owner, expectedVersion, patch) {
          updateCalls += 1
          patches.push(patch)
          if (current.updateThrows) throw new Error("simulated write failure")
          if (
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
            ...(current.corruptUpdateResult ?? {}),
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
    categoryKeys: [OPTIONAL_CATEGORY],
    deliveryMode: "remote",
    serviceTypeScopes: [],
    ...overrides,
  } as Parameters<typeof updateProviderWorkFocus>[1]
}

describe("C. work-focus service-type category pivots", () => {
  it("21. keeps a still-valid scope without any confirmation", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY, OPTIONAL_CATEGORY],
        serviceTypeScopes: [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        ],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.updateCalls).toBe(1)
    expect(harness.patches[0]?.serviceTypeScopes).toEqual([
      { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: ["web-app"] },
    ])
  })

  it("22. treats a removed category's scope as incompatible", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ categoryKeys: [OPTIONAL_CATEGORY], serviceTypeScopes: [] }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_CONSISTENCY_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
  })

  it("23. treats a category that became optional-only as incompatible", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY, OPTIONAL_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [OPTIONAL_CATEGORY, SECOND_OPTIONAL_CATEGORY],
        serviceTypeScopes: [],
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_CONSISTENCY_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
    expect(harness.state.profile?.serviceTypeScopes).toEqual([
      { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: ["web-app"] },
    ])
  })

  it("24. removes the stranded scope in one atomic write when confirmed", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [OPTIONAL_CATEGORY],
        serviceTypeScopes: [],
        confirmIncompatibleServiceTypeRemoval: true,
      }),
      harness.dependencies
    )

    expect(result).toEqual({
      ok: true,
      value: { profileVersion: 2, profileState: "DRAFT", publicVisibility: false },
    })
    expect(harness.updateCalls).toBe(1)
    expect(harness.patches[0]?.serviceTypeScopes).toEqual([])
    expect(harness.state.profile?.serviceTypeScopes).toEqual([])
    expect(harness.state.profile?.version).toBe(2)
  })

  it("25. requires only the skill confirmation when service types are unaffected", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [OPTIONAL_CATEGORY],
        serviceTypeScopes: [],
        skills: [{ skillId: UNRELATED_SKILL }],
      }),
    })

    const withoutSkillConfirmation = await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleServiceTypeRemoval: true }),
      harness.dependencies
    )
    expect(withoutSkillConfirmation).toEqual({
      ok: false,
      code: "PROFILE_CONSISTENCY_CONFLICT",
    })
    expect(harness.updateCalls).toBe(0)

    const withSkillConfirmation = await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleSkillRemoval: true }),
      harness.dependencies
    )
    expect(withSkillConfirmation.ok).toBe(true)
    expect(harness.updateCalls).toBe(1)
  })

  it("26. requires only the service-type confirmation when skills are unaffected", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY, OPTIONAL_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
        skills: [{ skillId: APPLICABLE_SKILL }],
      }),
    })

    const withoutServiceTypeConfirmation = await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleSkillRemoval: true })
    , harness.dependencies)
    expect(withoutServiceTypeConfirmation).toEqual({
      ok: false,
      code: "PROFILE_CONSISTENCY_CONFLICT",
    })
    expect(harness.updateCalls).toBe(0)

    const withServiceTypeConfirmation = await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleServiceTypeRemoval: true }),
      harness.dependencies
    )
    expect(withServiceTypeConfirmation.ok).toBe(true)
    expect(harness.patches[0]).not.toHaveProperty("skills")
    expect(harness.state.profile?.skills).toEqual([{ skillId: APPLICABLE_SKILL }])
  })

  function bothAffectedHarness() {
    return createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
        skills: [{ skillId: UNRELATED_SKILL }],
      }),
    })
  }

  it.each([
    ["neither confirmation", {}],
    ["only the skill confirmation", { confirmIncompatibleSkillRemoval: true }],
    [
      "only the service-type confirmation",
      { confirmIncompatibleServiceTypeRemoval: true },
    ],
  ])(
    "27. fails closed with zero writes when a dual pivot carries %s",
    async (_name, overrides) => {
      const harness = bothAffectedHarness()

      const result = await updateProviderWorkFocus(
        context,
        workFocusInput(overrides),
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "PROFILE_CONSISTENCY_CONFLICT" })
      expect(harness.updateCalls).toBe(0)
      expect(harness.patches).toEqual([])
      expect(harness.state.profile?.version).toBe(1)
    }
  )

  it("28. applies a dual pivot in a single write when both are confirmed", async () => {
    const harness = bothAffectedHarness()

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        confirmIncompatibleSkillRemoval: true,
        confirmIncompatibleServiceTypeRemoval: true,
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.updateCalls).toBe(1)
    expect(Object.keys(harness.patches[0] ?? {}).sort()).toEqual([
      "categoryCodes",
      "deliveryMode",
      "providerType",
      "serviceTypeScopes",
      "skills",
    ])
    expect(harness.state.profile?.skills).toEqual([])
    expect(harness.state.profile?.serviceTypeScopes).toEqual([])
    expect(harness.state.profile?.categoryCodes).toEqual([OPTIONAL_CATEGORY])
    expect(harness.state.profile?.version).toBe(2)
  })

  it.each([
    ["the string true", "true"],
    ["the number 1", 1],
    ["null", null],
    ["an empty object", {}],
    ["an empty array", []],
    ["false", false],
  ])("29. refuses %s as a removal authorization", async (_name, value) => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ confirmIncompatibleServiceTypeRemoval: value }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_CONSISTENCY_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
  })

  it("30. never persists either confirmation flag", async () => {
    const harness = bothAffectedHarness()

    await updateProviderWorkFocus(
      context,
      workFocusInput({
        confirmIncompatibleSkillRemoval: true,
        confirmIncompatibleServiceTypeRemoval: true,
      }),
      harness.dependencies
    )

    expect(harness.patches[0]).not.toHaveProperty(
      "confirmIncompatibleServiceTypeRemoval"
    )
    expect(harness.patches[0]).not.toHaveProperty(
      "confirmIncompatibleSkillRemoval"
    )
    expect(harness.state.profile).not.toHaveProperty(
      "confirmIncompatibleServiceTypeRemoval"
    )
  })

  it("31. treats a value change on a still-selected category as a section update", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site"]),
        ],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.updateCalls).toBe(1)
    expect(harness.state.profile?.serviceTypeScopes).toEqual([
      {
        categoryKey: REQUIRED_CATEGORY,
        groupKey: REQUIRED_GROUP,
        valueKeys: ["landing-site"],
      },
    ])
  })

  it("32. reports a data-integrity failure for duplicated persisted category scopes", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site"]),
        ],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        ],
        confirmIncompatibleServiceTypeRemoval: true,
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    expect(harness.updateCalls).toBe(0)
  })

  it("32b. reports a data-integrity failure for a structurally corrupt persisted scope", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [
          { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: [] },
        ] as never,
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        ],
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    expect(harness.updateCalls).toBe(0)
  })
})

describe("F. legacy serviceTypeCodes compatibility at the command boundary", () => {
  it("58. accepts a profile with no legacy field at all", async () => {
    const harness = createHarness({
      profile: draftProfile({ categoryCodes: [OPTIONAL_CATEGORY] }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.serviceTypeScopes).toEqual([])
  })

  it("59. treats an empty legacy array as no scopes and writes without confirmation", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [OPTIONAL_CATEGORY],
        serviceTypeCodes: [],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.updateCalls).toBe(1)
    expect(harness.patches[0]).not.toHaveProperty("serviceTypeCodes")
  })

  it.each([
    ["a single legacy value", ["web-app"]],
    ["multiple legacy values", ["web-app", "landing-site"]],
    ["a non-array legacy value", "web-app"],
  ])(
    "60. fails closed with zero writes for %s",
    async (_name, serviceTypeCodes) => {
      const harness = createHarness({
        profile: draftProfile({
          categoryCodes: [OPTIONAL_CATEGORY],
          serviceTypeCodes: serviceTypeCodes as never,
        }),
      })

      const result = await updateProviderWorkFocus(
        context,
        workFocusInput(),
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
      expect(harness.updateCalls).toBe(0)
      expect(harness.patches).toEqual([])
    }
  )

  it("61. does not let a removal confirmation launder ambiguous legacy data", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [OPTIONAL_CATEGORY],
        serviceTypeCodes: ["web-app"] as never,
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        confirmIncompatibleServiceTypeRemoval: true,
        confirmIncompatibleSkillRemoval: true,
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    expect(harness.updateCalls).toBe(0)
  })

  it("62. never writes the legacy key back on a successful work-focus save", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
        serviceTypeCodes: [],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site", "web-app"]),
        ],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(Object.keys(harness.patches[0] ?? {})).not.toContain(
      "serviceTypeCodes"
    )
  })
})

describe("G. authority, ownership and CAS around service-type writes", () => {
  it("64. rejects an unowned profile before reading any service-type authority", async () => {
    const harness = createHarness({
      profile: draftProfile({ userId: OTHER_OWNER }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_NOT_FOUND" })
    expect(harness.updateCalls).toBe(0)
  })

  it("65. rejects a non-draft profile before validating scopes", async () => {
    const harness = createHarness({
      profile: draftProfile({ state: "active" }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ serviceTypeScopes: [{ nonsense: true }] }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "PROFILE_STATE_INVALID" })
    expect(harness.updateCalls).toBe(0)
  })

  it("66. rejects a missing capability grant before validating scopes", async () => {
    const harness = createHarness({ grant: null })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ serviceTypeScopes: [{ nonsense: true }] }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "CAPABILITY_DENIED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("67. rejects a blocked provider before validating scopes", async () => {
    const harness = createHarness({
      restriction: Object.freeze({
        ...clearRestriction(),
        providerActivityBlocked: true,
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ serviceTypeScopes: [{ nonsense: true }] }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "RESTRICTION_BLOCKED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("68. rejects a stale expectedVersion before validating scopes", async () => {
    const harness = createHarness({
      profile: draftProfile({ version: 4 }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        expectedVersion: 1,
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.updateCalls).toBe(0)
  })

  it.each([
    ["a missing required scope", [REQUIRED_CATEGORY], []],
    [
      "a scope on an optional category",
      [OPTIONAL_CATEGORY],
      [scope(OPTIONAL_CATEGORY, REQUIRED_GROUP, ["web-app"])],
    ],
    [
      "a scope for an unselected category",
      [REQUIRED_CATEGORY],
      [
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        scope(SECOND_REQUIRED_CATEGORY, REQUIRED_GROUP, [SECOND_REQUIRED_VALUE]),
      ],
    ],
    [
      "a duplicate category scope",
      [REQUIRED_CATEGORY],
      [
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site"]),
      ],
    ],
    [
      "a duplicate value",
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app", "web-app"])],
    ],
    [
      "a wrong group",
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, "design-scope", ["web-app"])],
    ],
    [
      "a value allowed only elsewhere",
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, [SECOND_REQUIRED_VALUE])],
    ],
    [
      "an empty value list",
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, [])],
    ],
    [
      "a structurally invalid scope",
      [REQUIRED_CATEGORY],
      [{ categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP }],
    ],
    ["a non-array submission", [REQUIRED_CATEGORY], "web-app"],
  ])(
    "69. rejects %s with VALIDATION_FAILED and zero writes",
    async (_name, categoryKeys, serviceTypeScopes) => {
      const harness = createHarness({
        profile: draftProfile({ categoryCodes: [OPTIONAL_CATEGORY] }),
      })

      const result = await updateProviderWorkFocus(
        context,
        workFocusInput({ categoryKeys, serviceTypeScopes }),
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
      expect(harness.updateCalls).toBe(0)
    }
  )

  it("70. validates the work focus before the submitted scopes", async () => {
    const harness = createHarness()

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: ["admin-customer-support"],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.updateCalls).toBe(0)
  })

  it("71. resolves ambiguous legacy data before request validation", async () => {
    const harness = createHarness({
      profile: draftProfile({ serviceTypeCodes: ["web-app"] as never }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ categoryKeys: ["admin-customer-support"] }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    expect(harness.updateCalls).toBe(0)
  })

  it("71a. resolves ambiguous legacy data before an authorized removal confirmation is even read", async () => {
    // Work Focus no longer resolves persisted scopes itself; the shared
    // authorization boundary does. This asserts the pivot partition can never
    // observe an ambiguous document, regardless of what the request confirms.
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
        serviceTypeCodes: ["web-app"] as never,
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [OPTIONAL_CATEGORY],
        serviceTypeScopes: [],
        confirmIncompatibleServiceTypeRemoval: true,
        confirmIncompatibleSkillRemoval: true,
      }),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    expect(harness.updateCalls).toBe(0)
    expect(harness.state.profile?.serviceTypeScopes).toEqual([
      { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: ["web-app"] },
    ])
  })

  it("71b. uses the shared authorization boundary as the only persisted-scope source", async () => {
    // The pivot partition must read exactly the scopes the authorization
    // boundary resolved. Reading the raw document a second time would be
    // observable here, because the boundary normalizes value order.
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app", "landing-site"]),
        ],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site", "web-app"]),
        ],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.updateCalls).toBe(1)
    expect(harness.patches[0]?.serviceTypeScopes).toEqual([
      {
        categoryKey: REQUIRED_CATEGORY,
        groupKey: REQUIRED_GROUP,
        valueKeys: ["landing-site", "web-app"],
      },
    ])
  })

  it("72. enforces CAS on a confirmed service-type pivot retry", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
    })
    const input = () =>
      workFocusInput({
        expectedVersion: 1,
        categoryKeys: [OPTIONAL_CATEGORY],
        serviceTypeScopes: [],
        confirmIncompatibleServiceTypeRemoval: true,
      })

    const first = await updateProviderWorkFocus(
      context,
      input(),
      harness.dependencies
    )
    const retry = await updateProviderWorkFocus(
      context,
      input(),
      harness.dependencies
    )

    expect(first.ok).toBe(true)
    expect(retry).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.updateCalls).toBe(1)
  })

  it("73. reports a data-integrity failure when the write throws", async () => {
    const harness = createHarness({
      profile: draftProfile({ categoryCodes: [OPTIONAL_CATEGORY] }),
      updateThrows: true,
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput(),
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
  })

  it.each([
    ["a foreign owner", { userId: OTHER_OWNER }],
    ["a non-draft state", { state: "active" as const }],
    ["public visibility", { publicVisibility: true }],
    ["a public handle", { publicHandle: "handle" }],
    ["an unexpected version", { version: 9 }],
  ])(
    "74. reasserts the post-write invariants and rejects %s",
    async (_name, corruptUpdateResult) => {
      const harness = createHarness({
        profile: draftProfile({ categoryCodes: [OPTIONAL_CATEGORY] }),
        corruptUpdateResult,
      })

      const result = await updateProviderWorkFocus(
        context,
        workFocusInput(),
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    }
  )

  it("75. never lets the browser name a surviving scope", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [OPTIONAL_CATEGORY],
        serviceTypeScopes: [],
        confirmIncompatibleServiceTypeRemoval: true,
        survivingScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
        compatibleScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
        removeServiceTypeIds: ["web-app"],
        serviceTypeCodes: ["web-app"],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.serviceTypeScopes).toEqual([])
    expect(harness.patches[0]).not.toHaveProperty("serviceTypeCodes")
    expect(harness.state.profile?.serviceTypeScopes).toEqual([])
  })

  it("76. persists canonically sorted scopes and values regardless of submission order", async () => {
    const harness = createHarness({
      profile: draftProfile({
        categoryCodes: [REQUIRED_CATEGORY, SECOND_REQUIRED_CATEGORY],
      }),
    })

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [SECOND_REQUIRED_CATEGORY, REQUIRED_CATEGORY],
        serviceTypeScopes: [
          scope(SECOND_REQUIRED_CATEGORY, REQUIRED_GROUP, [SECOND_REQUIRED_VALUE]),
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app", "landing-site"]),
        ],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.serviceTypeScopes).toEqual([
      {
        categoryKey: REQUIRED_CATEGORY,
        groupKey: REQUIRED_GROUP,
        valueKeys: ["landing-site", "web-app"],
      },
      {
        categoryKey: SECOND_REQUIRED_CATEGORY,
        groupKey: REQUIRED_GROUP,
        valueKeys: [SECOND_REQUIRED_VALUE],
      },
    ])
  })

  it("77. writes an empty scope list for an optional-only work focus", async () => {
    const harness = createHarness()

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [OPTIONAL_CATEGORY, SECOND_OPTIONAL_CATEGORY],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]?.serviceTypeScopes).toEqual([])
    expect(harness.state.profile?.categoryCodes).toEqual([
      OPTIONAL_CATEGORY,
      SECOND_OPTIONAL_CATEGORY,
    ])
  })

  it("78. keeps the patch limited to the governed work-focus keys", async () => {
    const harness = createHarness()

    await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
      harness.dependencies
    )

    expect(Object.keys(harness.patches[0] ?? {}).sort()).toEqual([
      "categoryCodes",
      "deliveryMode",
      "providerType",
      "serviceTypeScopes",
    ])
  })

  it("79. leaves publicVisibility false across a service-type write", async () => {
    const harness = createHarness()

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]).not.toHaveProperty("publicVisibility")
    expect(harness.state.profile?.publicVisibility).toBe(false)
  })

  it("80. leaves publicHandle null across a service-type write", async () => {
    const harness = createHarness()

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.patches[0]).not.toHaveProperty("publicHandle")
    expect(harness.state.profile?.publicHandle).toBeNull()
    expect(harness.state.profile?.state).toBe("draft")
  })
})

describe("D. work-focus write observed through the authoritative read", () => {
  /** Reads the persisted profile back exactly as `GET /onboarding` would. */
  function workFocusStateAfterWrite(
    harness: ReturnType<typeof createHarness>
  ) {
    const persisted = harness.state.profile
    if (!persisted) throw new Error("expected a persisted profile")

    const result = projectProviderOnboardingV1({
      locale: "en",
      profile: {
        ...mapProviderProfileOwnerProjectionToDomain(persisted),
        providerProfileId: PROFILE_ID,
      },
      restrictions: {
        providerActivityBlocked: false,
        publicationBlocked: false,
        publicProfileBlocked: false,
      },
      phoneVerification: { verified: true },
      agreements: { allRequiredAccepted: true },
      firstPrivateGigDraftPresent: true,
      accountState: "enabled",
      evaluatedAt: NOW,
    })
    if (!result.ok) throw new Error(`Expected a projection, got ${result.code}`)

    const stage = result.value.requirements.find(
      (requirement) => requirement.stage === "WORK_FOCUS"
    )
    if (!stage) throw new Error("missing WORK_FOCUS requirement")
    return { stage, dto: result.value }
  }

  it("43. reports WORK_FOCUS satisfied after an optional-only category write", async () => {
    const harness = createHarness()

    const result = await updateProviderWorkFocus(
      context,
      workFocusInput({ categoryKeys: [OPTIONAL_CATEGORY] }),
      harness.dependencies
    )
    expect(result.ok).toBe(true)

    const { stage, dto } = workFocusStateAfterWrite(harness)
    expect(stage.state).toBe("SATISFIED")
    expect(dto.serviceTypeRequirements).toEqual([
      {
        categoryKey: OPTIONAL_CATEGORY,
        required: false,
        groupKey: null,
        groupLabel: null,
        allowedValues: [],
        selectedValueKeys: [],
      },
    ])
  })

  it("44. reports the correct WORK_FOCUS state around a required category", async () => {
    const missingScope = createHarness()
    await updateProviderWorkFocus(
      context,
      workFocusInput({ categoryKeys: [REQUIRED_CATEGORY] }),
      missingScope.dependencies
    )
    // The command refuses the write, so the read still shows the empty draft.
    expect(workFocusStateAfterWrite(missingScope).stage.state).toBe("MISSING")

    const satisfied = createHarness()
    const written = await updateProviderWorkFocus(
      context,
      workFocusInput({
        categoryKeys: [REQUIRED_CATEGORY],
        serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
      }),
      satisfied.dependencies
    )
    expect(written.ok).toBe(true)

    const { stage, dto } = workFocusStateAfterWrite(satisfied)
    expect(stage.state).toBe("SATISFIED")
    const requirement = dto.serviceTypeRequirements.find(
      (entry) => entry.categoryKey === REQUIRED_CATEGORY
    )
    expect(requirement?.required).toBe(true)
    expect(requirement?.groupKey).toBe(REQUIRED_GROUP)
    expect(requirement?.selectedValueKeys).toEqual(["web-app"])
  })
})
