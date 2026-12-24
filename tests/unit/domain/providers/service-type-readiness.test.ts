import { describe, expect, it } from "vitest"

import { createEmptyProviderProfileContent } from "@/lib/domain/providers/provider-profile"
import {
  evaluateProviderReadiness,
  isProfileContentCompleteForActivation,
} from "@/lib/domain/providers/provider-readiness"
import type {
  ProviderProfileContent,
  ProviderServiceTypeScope,
} from "@/lib/domain/providers/types"
import {
  FIXED_TIME,
  createCompleteProviderContent,
  createOwnedProviderProfile,
} from "./test-fixtures"

const OPTIONAL_CATEGORY = "business.business-plans"
const SECOND_OPTIONAL_CATEGORY = "business.market-research"
const REQUIRED_CATEGORY = "graphics-design.ui-ux-design"
const REQUIRED_GROUP = "dev-scope"
const SECOND_REQUIRED_CATEGORY = "programming-tech.ecommerce-development"

function scope(
  categoryKey: string,
  groupKey: string,
  valueKeys: readonly string[]
): ProviderServiceTypeScope {
  return { categoryKey, groupKey, valueKeys }
}

function content(
  categoryCodes: readonly string[],
  serviceTypeScopes: readonly ProviderServiceTypeScope[]
): ProviderProfileContent {
  return Object.freeze({
    ...createCompleteProviderContent(),
    categoryCodes,
    serviceTypeScopes,
  })
}

/** Readiness with every non-content gate already satisfied. */
function readiness(profileContent: ProviderProfileContent) {
  return evaluateProviderReadiness({
    accountState: "enabled",
    profile: createOwnedProviderProfile({
      state: "draft",
      content: profileContent,
    }),
    phoneVerification: { verified: true },
    agreements: { allRequiredAccepted: true },
    restrictions: {
      providerActivityBlocked: false,
      publicationBlocked: false,
      publicProfileBlocked: false,
    },
    firstPrivateGigDraftPresent: true,
    evaluatedAt: FIXED_TIME,
  })
}

function serviceTypeStepSatisfied(
  profileContent: ProviderProfileContent
): boolean {
  return readiness(profileContent).completedSteps.includes(
    "category_service_type"
  )
}

describe("D. category-aware provider readiness", () => {
  it("33. reports category_service_type missing when no category is selected", () => {
    const empty = Object.freeze({
      ...createCompleteProviderContent(),
      categoryCodes: [],
      serviceTypeScopes: [],
    })

    expect(readiness(empty).missingSteps).toContain("category_service_type")
    expect(isProfileContentCompleteForActivation(empty)).toBe(false)
  })

  it("34. satisfies the step for optional-only categories with no scopes", () => {
    const optionalOnly = content(
      [OPTIONAL_CATEGORY, SECOND_OPTIONAL_CATEGORY],
      []
    )

    expect(serviceTypeStepSatisfied(optionalOnly)).toBe(true)
    expect(isProfileContentCompleteForActivation(optionalOnly)).toBe(true)
    expect(readiness(optionalOnly).readyForActivation).toBe(true)
  })

  it("35. does not satisfy the step when a required scope is missing", () => {
    const missing = content([REQUIRED_CATEGORY], [])

    expect(serviceTypeStepSatisfied(missing)).toBe(false)
    expect(isProfileContentCompleteForActivation(missing)).toBe(false)
    expect(readiness(missing).readyForActivation).toBe(false)
  })

  it("36. satisfies the step for a required category with a valid scope", () => {
    const valid = content(
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])]
    )

    expect(serviceTypeStepSatisfied(valid)).toBe(true)
    expect(isProfileContentCompleteForActivation(valid)).toBe(true)
  })

  it("37. does not satisfy the step when the group is wrong", () => {
    const wrongGroup = content(
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, "design-scope", ["web-app"])]
    )

    expect(serviceTypeStepSatisfied(wrongGroup)).toBe(false)
    expect(isProfileContentCompleteForActivation(wrongGroup)).toBe(false)
  })

  it("38. does not satisfy the step for a stale or unknown value", () => {
    const staleValue = content(
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["mobile-app"])]
    )

    expect(serviceTypeStepSatisfied(staleValue)).toBe(false)
    expect(isProfileContentCompleteForActivation(staleValue)).toBe(false)
  })

  it("39. does not satisfy the step when an optional category carries a scope", () => {
    const extraScope = content(
      [OPTIONAL_CATEGORY],
      [scope(OPTIONAL_CATEGORY, REQUIRED_GROUP, ["web-app"])]
    )

    expect(serviceTypeStepSatisfied(extraScope)).toBe(false)
    expect(isProfileContentCompleteForActivation(extraScope)).toBe(false)
  })

  it("40. does not satisfy the step for a scope on an unselected category", () => {
    const unselected = content(
      [REQUIRED_CATEGORY],
      [
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        scope(SECOND_REQUIRED_CATEGORY, REQUIRED_GROUP, ["ecommerce"]),
      ]
    )

    expect(serviceTypeStepSatisfied(unselected)).toBe(false)
    expect(isProfileContentCompleteForActivation(unselected)).toBe(false)
  })

  it("41. does not satisfy the step for duplicate category scopes", () => {
    const duplicated = content(
      [REQUIRED_CATEGORY],
      [
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site"]),
      ]
    )

    expect(serviceTypeStepSatisfied(duplicated)).toBe(false)
    expect(isProfileContentCompleteForActivation(duplicated)).toBe(false)
  })

  it.each([
    ["no category", [], []],
    ["optional only", [OPTIONAL_CATEGORY], []],
    ["required satisfied", [REQUIRED_CATEGORY], [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site", "web-app"])]],
    ["required missing", [REQUIRED_CATEGORY], []],
    ["required wrong group", [REQUIRED_CATEGORY], [scope(REQUIRED_CATEGORY, "business-scope", ["web-app"])]],
    ["optional with scope", [OPTIONAL_CATEGORY], [scope(OPTIONAL_CATEGORY, REQUIRED_GROUP, ["web-app"])]],
    ["mixed satisfied", [OPTIONAL_CATEGORY, REQUIRED_CATEGORY], [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])]],
    ["unknown category", ["totally.unknown-category"], []],
  ] as const)(
    "42. keeps the readiness step and activation gate consistent for %s",
    (_name, categoryCodes, serviceTypeScopes) => {
      const candidate = content([...categoryCodes], [...serviceTypeScopes])

      expect(serviceTypeStepSatisfied(candidate)).toBe(
        isProfileContentCompleteForActivation(candidate)
      )
    }
  )

  it("treats an empty draft profile as incomplete", () => {
    expect(
      isProfileContentCompleteForActivation(createEmptyProviderProfileContent())
    ).toBe(false)
  })
})
