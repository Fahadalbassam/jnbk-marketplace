import { describe, expect, it } from "vitest"

import {
  MAXIMUM_EXTRAS,
  MAXIMUM_SKILLS,
  alignContentToCategory,
  alignExtras,
  alignFeatureValues,
  alignMetadataValues,
  alignPackages,
  alignServiceType,
  alignSkillIds,
  categoryChangeDiscardsData,
  convertPackagesToMode,
  tiersForMode,
} from "@/components/jnbk/services/editor/content-alignment"
import {
  evaluateStepCompletion,
  firstIncompleteStep,
  isOverviewComplete,
  isScopeComplete,
} from "@/components/jnbk/services/editor/draft-completeness"
import {
  checkServiceAmount,
  formatServiceAmount,
  packageReferenceKind,
  serviceAmountRange,
} from "@/components/jnbk/services/editor/service-money"
import type {
  ServiceGigDraftContent,
  ServiceGigPackage,
} from "@/lib/domain/services/gigs/types"
import type { ServiceAuthoringCategorySpec } from "@/lib/services/gigs/authoring-catalog-types"

const spec: ServiceAuthoringCategorySpec = {
  categoryKey: "graphics-design.logo-design",
  categoryLabel: "Logo Design",
  groupLabel: "Graphics & Design",
  pricingModeDefault: "packages",
  serviceType: {
    required: true,
    groupKey: "design-scope",
    groupLabel: "Design scope",
    values: [
      { value: "logo", label: "Logo" },
      { value: "brand-kit", label: "Brand kit" },
    ],
  },
  metadata: [
    {
      key: "logo-style",
      label: "Logo style",
      valueKind: "single",
      required: true,
      options: [
        { value: "modern", label: "Modern" },
        { value: "classic", label: "Classic" },
      ],
      constraints: {},
    },
    {
      key: "notes",
      label: "Notes",
      valueKind: "text",
      required: false,
      options: [],
      constraints: { maxLength: 40 },
    },
  ],
  featureRows: [
    {
      key: "concepts-included",
      label: "Concepts included",
      valueKind: "integer",
      options: [],
    },
    {
      key: "usage-rights-tier",
      label: "Usage rights",
      valueKind: "single",
      options: [
        { value: "personal", label: "Personal use" },
        { value: "commercial", label: "Commercial use" },
      ],
    },
  ],
  extras: [
    { key: "source-files", label: "Source files", isFastDelivery: false },
    {
      key: "extra-fast-delivery",
      label: "Extra fast delivery",
      isFastDelivery: true,
    },
  ],
  skills: [
    { value: "skill.logo-design", label: "Logo design" },
    { value: "skill.branding", label: "Branding" },
  ],
}

function makePackage(
  overrides: Partial<ServiceGigPackage> = {}
): ServiceGigPackage {
  return {
    packageId: "11111111-1111-4111-8111-111111111111",
    tierKey: "basic",
    title: "Basic",
    description: "",
    price: { amount: "150.00", currency: "SAR" },
    deliveryDays: 3,
    revisions: { kind: "count", count: 2 },
    featureValues: {},
    ...overrides,
  }
}

function makeContent(
  overrides: Partial<ServiceGigDraftContent> = {}
): ServiceGigDraftContent {
  return {
    contentLocale: "en",
    title: "Logo design service",
    description: "A description.",
    categoryKey: spec.categoryKey,
    selectedSkillIds: ["skill.logo-design"],
    serviceType: { groupKey: "design-scope", valueKey: "logo" },
    metadataValues: {
      "logo-style": { kind: "single", optionKey: "modern" },
    },
    packageMode: "packages",
    packages: [makePackage()],
    extras: [],
    buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
    mediaUploadIds: [],
    ...overrides,
  }
}

describe("service money", () => {
  it("accepts an amount inside the package bounds", () => {
    const result = checkServiceAmount("150.00", "package")
    expect(result.ok).toBe(true)
  })

  it("returns the canonical amount, which drops trailing zeros", () => {
    // The stored form is canonical decimal, not a fixed two-place string, so
    // the editor must round-trip "150" as readily as "150.00".
    expect(checkServiceAmount("150.00", "package")).toEqual({
      ok: true,
      amount: "150",
    })
    expect(checkServiceAmount("150.50", "package")).toEqual({
      ok: true,
      amount: "150.5",
    })
    expect(checkServiceAmount("150.05", "package")).toEqual({
      ok: true,
      amount: "150.05",
    })
    expect(checkServiceAmount("150", "package").ok).toBe(true)
  })

  it("displays a canonical amount with full minor-unit precision", () => {
    expect(formatServiceAmount("150", "en", "SAR")).toBe("SAR 150.00")
    expect(formatServiceAmount("150.5", "en", "SAR")).toBe("SAR 150.50")
  })

  it("reports an empty amount as required, not invalid", () => {
    expect(checkServiceAmount("   ", "package")).toEqual({
      ok: false,
      issue: "required",
    })
  })

  it("rejects an amount below the package minimum of SAR 10.00", () => {
    expect(checkServiceAmount("9.99", "package")).toEqual({
      ok: false,
      issue: "out-of-range",
    })
    expect(checkServiceAmount("10.00", "package").ok).toBe(true)
  })

  it("rejects an amount above the SAR 25,000.00 ceiling", () => {
    expect(checkServiceAmount("25000.00", "package").ok).toBe(true)
    expect(checkServiceAmount("25000.01", "package")).toEqual({
      ok: false,
      issue: "out-of-range",
    })
  })

  it("applies the lower paid-extra minimum of SAR 1.00", () => {
    expect(checkServiceAmount("1.00", "paid-extra").ok).toBe(true)
    expect(checkServiceAmount("0.99", "paid-extra")).toEqual({
      ok: false,
      issue: "out-of-range",
    })
  })

  it("applies the fixed-unit minimum of SAR 0.01", () => {
    expect(checkServiceAmount("0.01", "fixed-unit").ok).toBe(true)
    expect(checkServiceAmount("0.00", "fixed-unit").ok).toBe(false)
  })

  it("rejects more precision than the SAR minor unit allows", () => {
    expect(checkServiceAmount("10.001", "package")).toEqual({
      ok: false,
      issue: "invalid",
    })
  })

  it("rejects non-numeric and negative input", () => {
    for (const amount of ["abc", "-50.00", "1,000.00", ""]) {
      expect(checkServiceAmount(amount, "package").ok).toBe(false)
    }
  })

  it("maps each pricing mode to its reference kind", () => {
    expect(packageReferenceKind("fixed")).toBe("fixed-base")
    expect(packageReferenceKind("fixed-unit")).toBe("fixed-unit")
    expect(packageReferenceKind("packages")).toBe("package")
  })

  it("formats an amount and a range for display", () => {
    expect(formatServiceAmount("1250.00", "en", "SAR")).toBe("SAR 1,250.00")
    expect(serviceAmountRange("package", "en", "SAR")).toBe(
      "SAR 10.00 – SAR 25,000.00"
    )
  })
})

describe("content alignment", () => {
  it("maps each pricing mode to its allowed tiers", () => {
    expect(tiersForMode("fixed")).toEqual(["fixed"])
    expect(tiersForMode("fixed-unit")).toEqual(["unit"])
    expect(tiersForMode("packages")).toEqual(["basic", "standard", "premium"])
  })

  it("drops metadata whose key is not published for the category", () => {
    const aligned = alignMetadataValues(
      {
        "logo-style": { kind: "single", optionKey: "modern" },
        "not-published": { kind: "text", value: "x" },
      },
      spec.metadata
    )
    expect(Object.keys(aligned)).toEqual(["logo-style"])
  })

  it("drops metadata whose option is not published", () => {
    const aligned = alignMetadataValues(
      { "logo-style": { kind: "single", optionKey: "not-an-option" } },
      spec.metadata
    )
    expect(aligned).toEqual({})
  })

  it("drops metadata whose kind does not match the definition", () => {
    const aligned = alignMetadataValues(
      { "logo-style": { kind: "text", value: "modern" } },
      spec.metadata
    )
    expect(aligned).toEqual({})
  })

  it("filters unpublished options out of a multi value", () => {
    const definitions = [
      {
        key: "formats",
        label: "Formats",
        valueKind: "multi" as const,
        required: false,
        options: [{ value: "pdf", label: "PDF" }],
        constraints: {},
      },
    ]
    expect(
      alignMetadataValues(
        { formats: { kind: "multi", optionKeys: ["pdf", "gone"] } },
        definitions
      )
    ).toEqual({ formats: { kind: "multi", optionKeys: ["pdf"] } })
  })

  it("keeps only skills the category publishes", () => {
    expect(
      alignSkillIds(["skill.logo-design", "skill.elsewhere"], spec)
    ).toEqual(["skill.logo-design"])
    expect(alignSkillIds(["skill.logo-design"], null)).toEqual([])
  })

  it("caps skills at the schema limit", () => {
    const many = Array.from({ length: 40 }, (_v, index) => ({
      value: `skill.${index}`,
      label: `Skill ${index}`,
    }))
    const wide = { ...spec, skills: many }
    const aligned = alignSkillIds(
      many.map((skill) => skill.value),
      wide
    )
    expect(aligned.length).toBe(MAXIMUM_SKILLS)
  })

  it("clears a service type from a different group", () => {
    expect(
      alignServiceType({ groupKey: "other-group", valueKey: "logo" }, spec)
    ).toBeNull()
    expect(
      alignServiceType({ groupKey: "design-scope", valueKey: "gone" }, spec)
    ).toBeNull()
    expect(
      alignServiceType({ groupKey: "design-scope", valueKey: "logo" }, spec)
    ).toEqual({ groupKey: "design-scope", valueKey: "logo" })
  })

  it("keeps only allowed extras and renumbers display order", () => {
    const aligned = alignExtras(
      [
        {
          extraKey: "not-allowed",
          priceEffect: { amount: "5.00", currency: "SAR" },
          additionalDeliveryDays: 0,
          displayOrder: 0,
        },
        {
          extraKey: "source-files",
          priceEffect: { amount: "5.00", currency: "SAR" },
          additionalDeliveryDays: 0,
          displayOrder: 7,
        },
      ],
      spec
    )
    expect(aligned.map((extra) => extra.extraKey)).toEqual(["source-files"])
    expect(aligned[0].displayOrder).toBe(0)
  })

  it("removes duplicate extras and respects the schema cap", () => {
    const duplicate = {
      extraKey: "source-files",
      priceEffect: { amount: "5.00", currency: "SAR" },
      additionalDeliveryDays: 0,
      displayOrder: 0,
    }
    expect(alignExtras([duplicate, duplicate], spec).length).toBe(1)
    expect(MAXIMUM_EXTRAS).toBe(20)
  })

  it("drops feature values whose row or option is unpublished", () => {
    expect(
      alignFeatureValues(
        {
          "concepts-included": { kind: "integer", value: "3" },
          "usage-rights-tier": { kind: "single", optionKey: "ads" },
          gone: { kind: "boolean", value: true },
        },
        spec.featureRows
      )
    ).toEqual({ "concepts-included": { kind: "integer", value: "3" } })
  })

  it("drops packages whose tier does not belong to the mode", () => {
    const aligned = alignPackages(
      [makePackage({ tierKey: "basic" }), makePackage({ tierKey: "unit" })],
      "packages",
      spec
    )
    expect(aligned.map((item) => item.tierKey)).toEqual(["basic"])
  })

  it("keeps only one package for single-price modes", () => {
    const aligned = alignPackages(
      [
        makePackage({ tierKey: "fixed", packageId: "a" }),
        makePackage({ tierKey: "fixed", packageId: "b" }),
      ],
      "fixed",
      spec
    )
    expect(aligned.length).toBe(1)
  })

  it("never keeps a unit block outside fixed-unit mode", () => {
    const withUnit = makePackage({
      tierKey: "fixed",
      unit: { unitKey: "report", minimumQuantity: 1 },
    })
    expect(alignPackages([withUnit], "fixed", spec)[0].unit).toBeUndefined()
  })

  it("re-tiers packages on a deliberate mode change instead of dropping", () => {
    const converted = convertPackagesToMode(
      [makePackage({ tierKey: "basic", price: { amount: "99.00", currency: "SAR" } })],
      "fixed"
    )
    expect(converted.length).toBe(1)
    expect(converted[0].tierKey).toBe("fixed")
    expect(converted[0].price.amount).toBe("99.00")
  })

  it("re-tiers up to three packages when moving to package mode", () => {
    const converted = convertPackagesToMode(
      [
        makePackage({ packageId: "a" }),
        makePackage({ packageId: "b" }),
        makePackage({ packageId: "c" }),
        makePackage({ packageId: "d" }),
      ],
      "packages"
    )
    expect(converted.map((item) => item.tierKey)).toEqual([
      "basic",
      "standard",
      "premium",
    ])
  })

  it("realigns every governed part against a new category", () => {
    const aligned = alignContentToCategory(
      {
        selectedSkillIds: ["skill.gone"],
        serviceType: { groupKey: "gone", valueKey: "gone" },
        metadataValues: { gone: { kind: "text", value: "x" } },
        packageMode: "packages",
        packages: [makePackage({ tierKey: "unit" })],
        extras: [
          {
            extraKey: "gone",
            priceEffect: { amount: "5.00", currency: "SAR" },
            additionalDeliveryDays: 0,
            displayOrder: 0,
          },
        ],
      },
      spec
    )
    expect(aligned.selectedSkillIds).toEqual([])
    expect(aligned.serviceType).toBeNull()
    expect(aligned.metadataValues).toEqual({})
    expect(aligned.packages).toEqual([])
    expect(aligned.extras).toEqual([])
  })

  it("detects when a category change would discard authored data", () => {
    const empty = {
      selectedSkillIds: [],
      serviceType: null,
      metadataValues: {},
      packages: [],
      extras: [],
    }
    expect(categoryChangeDiscardsData(empty)).toBe(false)
    expect(
      categoryChangeDiscardsData({ ...empty, packages: [makePackage()] })
    ).toBe(true)
    expect(
      categoryChangeDiscardsData({
        ...empty,
        selectedSkillIds: ["skill.logo-design"],
      })
    ).toBe(true)
  })
})

describe("draft completeness", () => {
  it("treats a fully authored overview as complete", () => {
    expect(isOverviewComplete(makeContent(), spec)).toBe(true)
  })

  it("is incomplete without a resolved category spec", () => {
    expect(isOverviewComplete(makeContent(), null)).toBe(false)
  })

  it("is incomplete when a required service type is missing", () => {
    expect(
      isOverviewComplete(makeContent({ serviceType: null }), spec)
    ).toBe(false)
  })

  it("is incomplete when required metadata is missing", () => {
    expect(
      isOverviewComplete(makeContent({ metadataValues: {} }), spec)
    ).toBe(false)
  })

  it("is incomplete when the title is only whitespace", () => {
    expect(isOverviewComplete(makeContent({ title: "   " }), spec)).toBe(false)
  })

  it("requires at least one priced package for scope", () => {
    expect(isScopeComplete(makeContent({ packages: [] }))).toBe(false)
    expect(isScopeComplete(makeContent())).toBe(true)
  })

  it("rejects a package whose price is outside the policy", () => {
    expect(
      isScopeComplete(
        makeContent({
          packages: [
            makePackage({ price: { amount: "1.00", currency: "SAR" } }),
          ],
        })
      )
    ).toBe(false)
  })

  it("rejects a package with an out-of-range delivery time", () => {
    expect(
      isScopeComplete(
        makeContent({ packages: [makePackage({ deliveryDays: 400 })] })
      )
    ).toBe(false)
  })

  it("marks add-ons and review as optional, never outstanding", () => {
    const completion = evaluateStepCompletion(makeContent(), spec)
    expect(completion["add-ons"]).toBe("optional")
    expect(completion.review).toBe("optional")
  })

  it("resumes at the first step that still needs work", () => {
    expect(
      firstIncompleteStep(
        evaluateStepCompletion(makeContent({ title: "" }), spec)
      )
    ).toBe("overview")
    expect(
      firstIncompleteStep(
        evaluateStepCompletion(makeContent({ packages: [] }), spec)
      )
    ).toBe("scope")
    expect(
      firstIncompleteStep(
        evaluateStepCompletion(makeContent({ description: "" }), spec)
      )
    ).toBe("description")
    expect(
      firstIncompleteStep(evaluateStepCompletion(makeContent(), spec))
    ).toBe("review")
  })
})
