import { describe, expect, it } from "vitest"

import { createEmptyProviderProfileContent } from "@/lib/domain/providers/provider-profile"
import type {
  OwnedProviderProfile,
  ProviderProfileContent,
  ProviderProfileId,
  RestrictionProjection,
} from "@/lib/domain/providers/types"
import {
  projectProviderOnboardingV1,
  type ProviderOnboardingProjectionInput,
  type ProviderOnboardingServiceTypeRequirement,
  type ProviderOnboardingV1,
} from "@/lib/providers/onboarding/private-projection"

const OWNER = "00000000-0000-4000-8000-000000000777"
const PROFILE_ID = "11111111-1111-4111-8111-111111111111" as ProviderProfileId
const EVALUATED_AT = new Date("2026-08-18T08:00:00.000Z")

const OPTIONAL_CATEGORY = "business.business-plans"
const REQUIRED_CATEGORY = "graphics-design.ui-ux-design"
const REQUIRED_GROUP = "dev-scope"
const SECOND_REQUIRED_CATEGORY = "programming-tech.ecommerce-development"
const SECOND_REQUIRED_VALUE = "ecommerce"
const SKILL_ID = "skill.financial-forecasting"

const CLEAR_RESTRICTIONS: RestrictionProjection = Object.freeze({
  providerActivityBlocked: false,
  publicationBlocked: false,
  publicProfileBlocked: false,
})

function scope(
  categoryKey: string,
  groupKey: string,
  valueKeys: readonly string[]
) {
  return { categoryKey, groupKey, valueKeys }
}

function content(
  overrides: Partial<ProviderProfileContent> = {}
): ProviderProfileContent {
  return Object.freeze({
    ...createEmptyProviderProfileContent(),
    providerType: "individual" as const,
    categoryCodes: [OPTIONAL_CATEGORY],
    serviceTypeScopes: [],
    deliveryMode: "remote" as const,
    publicTitle: "Business plan specialist",
    publicSummary: "I build investor-ready business plans.",
    skills: [{ skillId: SKILL_ID }],
    languages: [{ code: "en" as const }],
    availabilitySummary: "Weekdays, 9am-5pm",
    ...overrides,
  })
}

function profile(
  profileContent: ProviderProfileContent
): OwnedProviderProfile {
  return Object.freeze({
    providerProfileId: PROFILE_ID,
    ownerUserId: OWNER,
    state: "draft" as const,
    publicHandle: null,
    publicVisibility: false,
    content: profileContent,
    version: 3,
  })
}

function input(
  overrides: Partial<ProviderOnboardingProjectionInput> = {}
): ProviderOnboardingProjectionInput {
  return {
    locale: "en",
    profile: profile(content()),
    restrictions: CLEAR_RESTRICTIONS,
    phoneVerification: { verified: true },
    agreements: { allRequiredAccepted: true },
    firstPrivateGigDraftPresent: true,
    accountState: "enabled",
    evaluatedAt: EVALUATED_AT,
    ...overrides,
  }
}

function project(
  overrides: Partial<ProviderOnboardingProjectionInput> = {}
): ProviderOnboardingV1 {
  const result = projectProviderOnboardingV1(input(overrides))
  if (!result.ok) {
    throw new Error(`Expected a successful projection, got ${result.code}`)
  }
  return result.value
}

function requirementFor(
  dto: ProviderOnboardingV1,
  categoryKey: string
): ProviderOnboardingServiceTypeRequirement {
  const entry = dto.serviceTypeRequirements.find(
    (candidate) => candidate.categoryKey === categoryKey
  )
  if (!entry) throw new Error(`Missing requirement for ${categoryKey}`)
  return entry
}

describe("E. private serviceTypeRequirements projection", () => {
  it("45. reports an optional category as not requiring a service type", () => {
    const entry = requirementFor(project(), OPTIONAL_CATEGORY)

    expect(entry).toEqual({
      categoryKey: OPTIONAL_CATEGORY,
      required: false,
      groupKey: null,
      groupLabel: null,
      allowedValues: [],
      selectedValueKeys: [],
    })
  })

  it("46. reports a required category with its localized group and allowed values", () => {
    const dto = project({
      profile: profile(
        content({
          categoryCodes: [REQUIRED_CATEGORY],
          serviceTypeScopes: [
            scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          ],
        })
      ),
    })

    expect(requirementFor(dto, REQUIRED_CATEGORY)).toEqual({
      categoryKey: REQUIRED_CATEGORY,
      required: true,
      groupKey: REQUIRED_GROUP,
      groupLabel: "Development scope",
      allowedValues: [
        { valueKey: "landing-site", label: "Landing page or site" },
        { valueKey: "web-app", label: "Web application" },
      ],
      selectedValueKeys: ["web-app"],
    })
  })

  it("47. localizes labels without changing any key", () => {
    const profileContent = content({
      categoryCodes: [REQUIRED_CATEGORY],
      serviceTypeScopes: [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])],
    })
    const english = requirementFor(
      project({ profile: profile(profileContent) }),
      REQUIRED_CATEGORY
    )
    const arabic = requirementFor(
      project({ profile: profile(profileContent), locale: "ar" }),
      REQUIRED_CATEGORY
    )

    expect(arabic.groupLabel).toBe("نطاق البرمجة")
    expect(arabic.groupLabel).not.toBe(english.groupLabel)
    expect(arabic.groupKey).toBe(english.groupKey)
    expect(arabic.required).toBe(english.required)
    expect(arabic.selectedValueKeys).toEqual(english.selectedValueKeys)
    expect(arabic.allowedValues.map((value) => value.valueKey)).toEqual(
      english.allowedValues.map((value) => value.valueKey)
    )
    for (const value of arabic.allowedValues) {
      expect(value.label.trim().length).toBeGreaterThan(0)
      expect(value.label).not.toBe(value.valueKey)
    }
  })

  it("48. keys one entry per selected category and preserves selection order", () => {
    const dto = project({
      profile: profile(
        content({
          categoryCodes: [
            OPTIONAL_CATEGORY,
            SECOND_REQUIRED_CATEGORY,
            REQUIRED_CATEGORY,
          ],
          serviceTypeScopes: [
            scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site"]),
            scope(SECOND_REQUIRED_CATEGORY, REQUIRED_GROUP, [
              SECOND_REQUIRED_VALUE,
            ]),
          ],
        })
      ),
    })

    expect(dto.serviceTypeRequirements.map((entry) => entry.categoryKey)).toEqual([
      OPTIONAL_CATEGORY,
      SECOND_REQUIRED_CATEGORY,
      REQUIRED_CATEGORY,
    ])
    expect(requirementFor(dto, SECOND_REQUIRED_CATEGORY).selectedValueKeys).toEqual(
      [SECOND_REQUIRED_VALUE]
    )
    expect(requirementFor(dto, REQUIRED_CATEGORY).selectedValueKeys).toEqual([
      "landing-site",
    ])
  })

  it("49. reports an empty selection for a required category with no saved scope", () => {
    const dto = project({
      profile: profile(
        content({ categoryCodes: [REQUIRED_CATEGORY], serviceTypeScopes: [] })
      ),
    })

    const entry = requirementFor(dto, REQUIRED_CATEGORY)
    expect(entry.required).toBe(true)
    expect(entry.selectedValueKeys).toEqual([])
    expect(entry.allowedValues.length).toBeGreaterThan(0)
  })

  it("50. exposes no identifiers, release identity, or raw taxonomy records", () => {
    const dto = project({
      profile: profile(
        content({
          categoryCodes: [REQUIRED_CATEGORY],
          serviceTypeScopes: [
            scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          ],
        })
      ),
    })

    const serialized = JSON.stringify(dto.serviceTypeRequirements)
    for (const forbidden of [
      PROFILE_ID,
      OWNER,
      "providerProfileId",
      "ownerUserId",
      "userId",
      "releaseId",
      "releaseVersion",
      "releaseHash",
      "restrictionId",
      "capability",
      "enabled",
      "availability",
      "labels",
    ]) {
      expect(serialized).not.toContain(forbidden)
    }

    for (const entry of dto.serviceTypeRequirements) {
      expect(Object.keys(entry).sort()).toEqual([
        "allowedValues",
        "categoryKey",
        "groupKey",
        "groupLabel",
        "required",
        "selectedValueKeys",
      ])
      for (const value of entry.allowedValues) {
        expect(Object.keys(value).sort()).toEqual(["label", "valueKey"])
      }
    }
  })

  it("51. returns a frozen, defensively copied structure", () => {
    const dto = project({
      profile: profile(
        content({
          categoryCodes: [REQUIRED_CATEGORY],
          serviceTypeScopes: [
            scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          ],
        })
      ),
    })
    const entry = requirementFor(dto, REQUIRED_CATEGORY)

    expect(Object.isFrozen(dto.serviceTypeRequirements)).toBe(true)
    expect(Object.isFrozen(entry)).toBe(true)
    expect(Object.isFrozen(entry.allowedValues)).toBe(true)
    expect(Object.isFrozen(entry.selectedValueKeys)).toBe(true)
  })

  it("52. reports an empty requirement list before any category is chosen", () => {
    const dto = project({
      profile: profile(
        Object.freeze({
          ...createEmptyProviderProfileContent(),
          providerType: "individual" as const,
        })
      ),
    })

    expect(dto.serviceTypeRequirements).toEqual([])
  })

  it("53. reports an empty requirement list for a NOT_STARTED candidate", () => {
    const dto = project({ profile: null })

    expect(dto.status).toBe("NOT_STARTED")
    expect(dto.serviceTypeRequirements).toEqual([])
  })

  it("54. fails closed when a persisted category cannot be resolved", () => {
    const result = projectProviderOnboardingV1(
      input({
        profile: profile(content({ categoryCodes: ["totally.unknown-category"] })),
      })
    )

    expect(result).toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
  })

  it("54b. keeps the requirement list consistent with the work-focus list", () => {
    const dto = project({
      profile: profile(
        content({
          categoryCodes: [OPTIONAL_CATEGORY, REQUIRED_CATEGORY],
          serviceTypeScopes: [
            scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          ],
        })
      ),
    })

    expect(dto.serviceTypeRequirements.map((entry) => entry.categoryKey)).toEqual(
      dto.workFocus.map((entry) => entry.categoryKey)
    )
  })
})
