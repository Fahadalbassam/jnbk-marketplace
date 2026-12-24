import { describe, expect, it } from "vitest"

import type { ProviderServiceTypeScope } from "@/lib/domain/providers/types"
import {
  MAX_PROVIDER_SERVICE_TYPE_SCOPES,
  areProviderServiceTypeScopesComplete,
  resolveProviderServiceTypeRequirement,
  validateProviderServiceTypeScopes,
} from "@/lib/taxonomy/provider-service-types"

const OPTIONAL_CATEGORY = "business.business-plans"
const SECOND_OPTIONAL_CATEGORY = "business.market-research"

const REQUIRED_CATEGORY = "graphics-design.ui-ux-design"
const REQUIRED_GROUP = "dev-scope"
const REQUIRED_VALUES = ["landing-site", "web-app"] as const

const SECOND_REQUIRED_CATEGORY = "programming-tech.ecommerce-development"
const SECOND_REQUIRED_VALUE = "ecommerce"

const THIRD_REQUIRED_CATEGORY = "programming-tech.qa-testing"
const THIRD_REQUIRED_VALUE = "qa-testing"

/** Published under `dev-scope`, but not an allowed value for ui-ux-design. */
const IN_GROUP_DISALLOWED_VALUE = "mobile-app"
/** Published under both `design-scope` and `business-scope`, never `dev-scope`. */
const SHARED_OTHER_GROUP_VALUE = "presentation"

const COMING_SOON_LEAF = "admin-customer-support.data-entry"
const ROOT_CATEGORY = "admin-customer-support"
const GROUP_CATEGORY = "admin-customer-support.customer-support"

function scope(
  categoryKey: string,
  groupKey: string,
  valueKeys: readonly string[]
): ProviderServiceTypeScope {
  return { categoryKey, groupKey, valueKeys }
}

function rejectionOf(
  selected: readonly string[],
  submitted: unknown
): string | null {
  const result = validateProviderServiceTypeScopes(selected, submitted)
  return result.ok ? null : result.rejection
}

describe("A. published provider service-type authority", () => {
  it("1. accepts an optional category with no scope and reports it complete", () => {
    const result = validateProviderServiceTypeScopes([OPTIONAL_CATEGORY], [])

    expect(result).toEqual({ ok: true, value: [] })
    expect(
      areProviderServiceTypeScopesComplete([OPTIONAL_CATEGORY], [])
    ).toBe(true)
    expect(
      resolveProviderServiceTypeRequirement(OPTIONAL_CATEGORY, "en").required
    ).toBe(false)
  })

  it("2. rejects any submitted scope on an optional category", () => {
    expect(
      rejectionOf(
        [OPTIONAL_CATEGORY],
        [scope(OPTIONAL_CATEGORY, REQUIRED_GROUP, ["landing-site"])]
      )
    ).toBe("SCOPE_NOT_ALLOWED")
  })

  it("3. rejects a required category submitted with no scope", () => {
    expect(rejectionOf([REQUIRED_CATEGORY], [])).toBe("SCOPE_MISSING")
    expect(
      areProviderServiceTypeScopesComplete([REQUIRED_CATEGORY], [])
    ).toBe(false)
  })

  it("4. accepts the exact published group with a single allowed value", () => {
    const result = validateProviderServiceTypeScopes(
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])]
    )

    expect(result).toEqual({
      ok: true,
      value: [
        {
          categoryKey: REQUIRED_CATEGORY,
          groupKey: REQUIRED_GROUP,
          valueKeys: ["web-app"],
        },
      ],
    })
  })

  it("5. accepts multiple unique allowed values for one category", () => {
    const result = validateProviderServiceTypeScopes(
      [REQUIRED_CATEGORY],
      [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, [...REQUIRED_VALUES])]
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value[0]?.valueKeys).toEqual(["landing-site", "web-app"])
  })

  it("6. rejects a group that is not the published group for the category", () => {
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [scope(REQUIRED_CATEGORY, "design-scope", ["web-app"])]
      )
    ).toBe("SCOPE_GROUP_MISMATCH")
  })

  it("7. rejects a value the published contract does not define at all", () => {
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["not-a-published-value"])]
      )
    ).toBe("SCOPE_VALUE_NOT_ALLOWED")
  })

  it("8. rejects a value that is valid elsewhere but not for this category", () => {
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, [IN_GROUP_DISALLOWED_VALUE])]
      )
    ).toBe("SCOPE_VALUE_NOT_ALLOWED")
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, [SECOND_REQUIRED_VALUE])]
      )
    ).toBe("SCOPE_VALUE_NOT_ALLOWED")
  })

  it("9. keeps a value published under several groups unambiguous", () => {
    // Retaining both categoryKey and groupKey means `presentation` can never be
    // read as a dev-scope selection, whichever group the browser claims.
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, [SHARED_OTHER_GROUP_VALUE])]
      )
    ).toBe("SCOPE_VALUE_NOT_ALLOWED")
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [scope(REQUIRED_CATEGORY, "business-scope", [SHARED_OTHER_GROUP_VALUE])]
      )
    ).toBe("SCOPE_GROUP_MISMATCH")
  })

  it.each([
    ["a coming-soon leaf", COMING_SOON_LEAF],
    ["a root category", ROOT_CATEGORY],
    ["a group category", GROUP_CATEGORY],
    ["an unpublished key", "totally.unknown-category"],
  ])("10. fails closed for %s", (_name, categoryKey) => {
    expect(rejectionOf([categoryKey], [])).toBe("CATEGORY_UNRESOLVABLE")
    expect(areProviderServiceTypeScopesComplete([categoryKey], [])).toBe(false)
    expect(() =>
      resolveProviderServiceTypeRequirement(categoryKey, "en")
    ).toThrow()
  })

  it("11. produces the same semantic result in English and Arabic", () => {
    const submitted = [
      scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app", "landing-site"]),
    ]

    const english = resolveProviderServiceTypeRequirement(
      REQUIRED_CATEGORY,
      "en"
    )
    const afterEnglish = validateProviderServiceTypeScopes(
      [REQUIRED_CATEGORY],
      submitted
    )
    const arabic = resolveProviderServiceTypeRequirement(REQUIRED_CATEGORY, "ar")
    const afterArabic = validateProviderServiceTypeScopes(
      [REQUIRED_CATEGORY],
      submitted
    )

    expect(afterArabic).toEqual(afterEnglish)
    expect(arabic.categoryKey).toBe(english.categoryKey)
    expect(arabic.required).toBe(english.required)
    expect(arabic.groupKey).toBe(english.groupKey)
    expect(arabic.allowedValues.map((entry) => entry.valueKey)).toEqual(
      english.allowedValues.map((entry) => entry.valueKey)
    )
    expect(arabic.groupLabel).not.toBe(english.groupLabel)
  })

  it("12. sorts scopes and value keys deterministically", () => {
    const result = validateProviderServiceTypeScopes(
      [SECOND_REQUIRED_CATEGORY, REQUIRED_CATEGORY, THIRD_REQUIRED_CATEGORY],
      [
        scope(THIRD_REQUIRED_CATEGORY, REQUIRED_GROUP, [THIRD_REQUIRED_VALUE]),
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app", "landing-site"]),
        scope(SECOND_REQUIRED_CATEGORY, REQUIRED_GROUP, [SECOND_REQUIRED_VALUE]),
      ]
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.map((entry) => entry.categoryKey)).toEqual([
      REQUIRED_CATEGORY,
      SECOND_REQUIRED_CATEGORY,
      THIRD_REQUIRED_CATEGORY,
    ])
    expect(result.value[0]?.valueKeys).toEqual(["landing-site", "web-app"])
  })
})

describe("B. multi-category provider profiles", () => {
  it("13. validates a mixed optional and required selection deterministically", () => {
    const selected = [OPTIONAL_CATEGORY, REQUIRED_CATEGORY]
    const submitted = [
      scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
    ]

    const first = validateProviderServiceTypeScopes(selected, submitted)
    const second = validateProviderServiceTypeScopes(selected, submitted)

    expect(first).toEqual({
      ok: true,
      value: [
        {
          categoryKey: REQUIRED_CATEGORY,
          groupKey: REQUIRED_GROUP,
          valueKeys: ["web-app"],
        },
      ],
    })
    expect(second).toEqual(first)
  })

  it("14. binds each required category to its own scope", () => {
    // Every published provider-enabled required category currently shares the
    // `dev-scope` group, so category binding is proven through the disjoint
    // allowed-value sets rather than through differing group keys.
    const selected = [REQUIRED_CATEGORY, SECOND_REQUIRED_CATEGORY]

    expect(
      validateProviderServiceTypeScopes(selected, [
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        scope(SECOND_REQUIRED_CATEGORY, REQUIRED_GROUP, [SECOND_REQUIRED_VALUE]),
      ]).ok
    ).toBe(true)

    // One scope carrying both categories' values cannot stand in for two.
    expect(
      rejectionOf(selected, [
        scope(REQUIRED_CATEGORY, REQUIRED_GROUP, [
          "web-app",
          SECOND_REQUIRED_VALUE,
        ]),
      ])
    ).toBe("SCOPE_VALUE_NOT_ALLOWED")
  })

  it("15. rejects duplicate scope objects for the same category", () => {
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site"]),
        ]
      )
    ).toBe("SCOPE_CATEGORY_DUPLICATE")
  })

  it("16. rejects a scope for a category that was not selected", () => {
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          scope(SECOND_REQUIRED_CATEGORY, REQUIRED_GROUP, [
            SECOND_REQUIRED_VALUE,
          ]),
        ]
      )
    ).toBe("SCOPE_CATEGORY_NOT_SELECTED")
  })

  it("17. rejects a multi-category request missing one required scope", () => {
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY, SECOND_REQUIRED_CATEGORY],
        [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"])]
      )
    ).toBe("SCOPE_MISSING")
  })

  it("18. rejects an extra optional-category scope in a mixed profile", () => {
    expect(
      rejectionOf(
        [OPTIONAL_CATEGORY, REQUIRED_CATEGORY],
        [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          scope(OPTIONAL_CATEGORY, REQUIRED_GROUP, ["web-app"]),
        ]
      )
    ).toBe("SCOPE_NOT_ALLOWED")
  })

  it("19. never lets one category's value satisfy another's requirement", () => {
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY, SECOND_REQUIRED_CATEGORY],
        [
          scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app"]),
          scope(SECOND_REQUIRED_CATEGORY, REQUIRED_GROUP, ["landing-site"]),
        ]
      )
    ).toBe("SCOPE_VALUE_NOT_ALLOWED")
  })

  it("20. accepts at most five category scopes structurally", () => {
    expect(MAX_PROVIDER_SERVICE_TYPE_SCOPES).toBe(5)

    const five = Array.from({ length: 5 }, (_entry, index) =>
      scope(`filler-${index}`, REQUIRED_GROUP, ["web-app"])
    )
    const six = Array.from({ length: 6 }, (_entry, index) =>
      scope(`filler-${index}`, REQUIRED_GROUP, ["web-app"])
    )

    expect(rejectionOf([REQUIRED_CATEGORY], six)).toBe("SCOPE_TOO_MANY")
    expect(rejectionOf([REQUIRED_CATEGORY], five)).not.toBe("SCOPE_TOO_MANY")
  })

  it("rejects a non-array submission rather than coercing it", () => {
    expect(rejectionOf([OPTIONAL_CATEGORY], null)).toBe(
      "SCOPE_STRUCTURE_INVALID"
    )
    expect(rejectionOf([OPTIONAL_CATEGORY], undefined)).toBe(
      "SCOPE_STRUCTURE_INVALID"
    )
    expect(rejectionOf([OPTIONAL_CATEGORY], {})).toBe("SCOPE_STRUCTURE_INVALID")
  })

  it("requires at least one selected category", () => {
    expect(rejectionOf([], [])).toBe("CATEGORY_REQUIRED")
  })

  it("rejects duplicate values inside one scope rather than deduplicating", () => {
    expect(
      rejectionOf(
        [REQUIRED_CATEGORY],
        [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, ["web-app", "web-app"])]
      )
    ).toBe("SCOPE_VALUE_DUPLICATE")
  })

  it.each([
    ["an unknown nested field", { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: ["web-app"], groupLabel: "Development scope" }],
    ["a missing valueKeys array", { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP }],
    ["a non-string categoryKey", { categoryKey: 1, groupKey: REQUIRED_GROUP, valueKeys: ["web-app"] }],
    ["a non-string value", { categoryKey: REQUIRED_CATEGORY, groupKey: REQUIRED_GROUP, valueKeys: [1] }],
    ["a null scope", null],
    ["an array scope", []],
  ])("rejects %s structurally", (_name, candidate) => {
    expect(rejectionOf([REQUIRED_CATEGORY], [candidate])).toBe(
      "SCOPE_STRUCTURE_INVALID"
    )
  })

  it("rejects an empty valueKeys array on a required category", () => {
    expect(
      rejectionOf([REQUIRED_CATEGORY], [scope(REQUIRED_CATEGORY, REQUIRED_GROUP, [])])
    ).toBe("SCOPE_VALUE_REQUIRED")
  })

  it("resolves an owner-safe requirement without release identity", () => {
    const requirement = resolveProviderServiceTypeRequirement(
      REQUIRED_CATEGORY,
      "en"
    )

    expect(requirement).toEqual({
      categoryKey: REQUIRED_CATEGORY,
      required: true,
      groupKey: REQUIRED_GROUP,
      groupLabel: "Development scope",
      allowedValues: [
        { valueKey: "landing-site", label: "Landing page or site" },
        { valueKey: "web-app", label: "Web application" },
      ],
    })
  })

  it("treats multiple optional categories as complete with no scopes", () => {
    expect(
      areProviderServiceTypeScopesComplete(
        [OPTIONAL_CATEGORY, SECOND_OPTIONAL_CATEGORY],
        []
      )
    ).toBe(true)
  })
})
