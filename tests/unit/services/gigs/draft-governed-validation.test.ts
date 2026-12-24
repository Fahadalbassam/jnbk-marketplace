import { describe, expect, it } from "vitest"

import { validateGovernedDraftContent } from "@/lib/domain/services/gigs/draft-content-validation"
import type { ServiceGigDraftContent } from "@/lib/domain/services/gigs/types"
import {
  createTestPricingPolicy,
  createTestValidationContext,
  createValidDraftContent,
} from "@/tests/unit/services/gigs/test-fixtures"

const context = createTestValidationContext()
const pricingPolicy = createTestPricingPolicy()

function check(
  overrides: Partial<ServiceGigDraftContent> = {},
  options: Partial<{ validateCommercialContent: boolean }> = {}
) {
  return validateGovernedDraftContent(
    createValidDraftContent(overrides),
    context,
    {
      pricingPolicy,
      pricingScope: { providerProfileId: "provider-1" },
      validateCommercialContent: options.validateCommercialContent ?? true,
    }
  )
}

function codes(result: ReturnType<typeof validateGovernedDraftContent>) {
  return result.ok ? [] : result.issues.map((entry) => entry.code)
}

/** An empty draft, exactly as `createPrivateServiceDraft` stores it. */
const EMPTY_DRAFT: Partial<ServiceGigDraftContent> = {
  title: "",
  description: "",
  categoryKey: null,
  selectedSkillIds: [],
  serviceType: null,
  metadataValues: {},
  packageMode: "fixed",
  packages: [],
  extras: [],
  buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
}

describe("valid partial draft saves", () => {
  it("accepts a fully authored draft", () => {
    expect(check().ok).toBe(true)
  })

  it("accepts a freshly created empty draft", () => {
    expect(check(EMPTY_DRAFT).ok).toBe(true)
  })

  it("accepts a category-only draft", () => {
    const result = check({
      ...EMPTY_DRAFT,
      categoryKey: context.category.key,
    })
    expect(result.ok).toBe(true)
  })

  it("accepts an overview partial draft with no pricing yet", () => {
    const result = check({
      ...EMPTY_DRAFT,
      categoryKey: context.category.key,
      title: "Professional website development",
      selectedSkillIds: ["web-development"],
      serviceType: { groupKey: "dev-scope", valueKey: "full-build" },
      metadataValues: {
        summary: { kind: "text", value: "Modern accessible web delivery" },
      },
    })
    expect(result.ok).toBe(true)
  })

  it("accepts a draft with no title or description", () => {
    expect(check({ title: "", description: "" }).ok).toBe(true)
  })

  it("accepts valid fixed pricing", () => {
    const result = check({
      packageMode: "fixed",
      packages: [
        {
          packageId: "package-fixed",
          tierKey: "fixed",
          title: "Fixed delivery",
          description: "One complete website build.",
          price: { amount: "1500", currency: "SAR" },
          deliveryDays: 10,
          revisions: { kind: "not_included" },
          featureValues: {},
        },
      ],
      extras: [],
    })
    expect(result.ok).toBe(true)
  })

  it("accepts valid package tiers in published order", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packageMode: "packages",
      packages: [
        { ...base, packageId: "p-basic", tierKey: "basic" },
        { ...base, packageId: "p-standard", tierKey: "standard" },
        { ...base, packageId: "p-premium", tierKey: "premium" },
      ],
    })
    expect(result.ok).toBe(true)
  })

  it("accepts published package feature values", () => {
    expect(check().ok).toBe(true)
    const base = createValidDraftContent().packages[0]
    const result = check({
      packages: [
        {
          ...base,
          featureValues: {
            "source-files": { kind: "boolean", value: false },
            pages: { kind: "integer", value: "12" },
          },
        },
      ],
    })
    expect(result.ok).toBe(true)
  })

  it("accepts a published add-on", () => {
    expect(check().ok).toBe(true)
  })

  it("accepts a description-only change", () => {
    expect(check({ description: "A".repeat(200) }).ok).toBe(true)
  })
})

describe("invalid governed identifiers", () => {
  it("rejects an unknown category", () => {
    const result = check({ categoryKey: "not-a-real-category" })
    expect(codes(result)).toContain("CATEGORY_MISMATCH")
  })

  it("rejects an inapplicable skill", () => {
    const result = check({ selectedSkillIds: ["unrelated-skill"] })
    expect(codes(result)).toContain("SKILL_INVALID")
  })

  it("rejects a duplicate skill", () => {
    const result = check({
      selectedSkillIds: ["web-development", "web-development"],
    })
    expect(codes(result)).toContain("SKILL_DUPLICATE")
  })

  it("rejects the wrong service-type group", () => {
    const result = check({
      serviceType: { groupKey: "other-scope", valueKey: "full-build" },
    })
    expect(codes(result)).toContain("SERVICE_TYPE_INVALID")
  })

  it("rejects an unknown service-type value", () => {
    const result = check({
      serviceType: { groupKey: "dev-scope", valueKey: "not-published" },
    })
    expect(codes(result)).toContain("SERVICE_TYPE_INVALID")
  })

  it("rejects an unknown metadata key", () => {
    const result = check({
      metadataValues: {
        ...createValidDraftContent().metadataValues,
        "not-published": { kind: "text", value: "x" },
      },
    })
    expect(codes(result)).toContain("METADATA_UNKNOWN")
  })

  it("rejects a metadata value of the wrong kind", () => {
    const result = check({
      metadataValues: {
        ...createValidDraftContent().metadataValues,
        industry: { kind: "text", value: "technology" },
      },
    })
    expect(codes(result)).toContain("METADATA_TYPE_INVALID")
  })

  it("rejects a metadata option outside the published set", () => {
    const result = check({
      metadataValues: {
        ...createValidDraftContent().metadataValues,
        industry: { kind: "single", optionKey: "not-published" },
      },
    })
    expect(codes(result)).toContain("METADATA_OPTION_INVALID")
  })

  it("rejects a server-only metadata field written by a client", () => {
    const result = check({
      metadataValues: {
        ...createValidDraftContent().metadataValues,
        "internal-risk": { kind: "boolean", value: true },
      },
    })
    expect(codes(result)).toContain("METADATA_HIDDEN")
  })

  it("rejects a package tier outside the published order", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packageMode: "packages",
      packages: [{ ...base, tierKey: "premium" }],
    })
    expect(codes(result)).toContain("PACKAGE_TIER_INVALID")
  })

  it("rejects the wrong package count for a single-price mode", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packageMode: "fixed",
      packages: [
        { ...base, packageId: "a", tierKey: "fixed" },
        { ...base, packageId: "b", tierKey: "fixed" },
      ],
    })
    expect(codes(result)).toContain("PACKAGE_COUNT_INVALID")
  })

  it("rejects an unknown package feature key", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packages: [
        {
          ...base,
          featureValues: { "not-published": { kind: "boolean", value: true } },
        },
      ],
    })
    expect(codes(result)).toContain("PACKAGE_FEATURE_INVALID")
  })

  it("rejects a feature value outside the published range", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packages: [
        {
          ...base,
          featureValues: {
            "source-files": { kind: "boolean", value: true },
            pages: { kind: "integer", value: "5000" },
          },
        },
      ],
    })
    expect(codes(result)).toContain("PACKAGE_FEATURE_INVALID")
  })

  it("rejects an inapplicable add-on", () => {
    const result = check({
      extras: [
        {
          extraKey: "not-published",
          priceEffect: { amount: "50", currency: "SAR" },
          additionalDeliveryDays: 0,
          displayOrder: 0,
        },
      ],
    })
    expect(codes(result)).toContain("EXTRA_INVALID")
  })

  it("rejects a duplicate add-on", () => {
    const extra = createValidDraftContent().extras[0]
    const result = check({
      extras: [extra, { ...extra, displayOrder: 1 }],
    })
    expect(codes(result)).toContain("EXTRA_DUPLICATE")
  })

  it("rejects an add-on whose display order is not its index", () => {
    const extra = createValidDraftContent().extras[0]
    const result = check({ extras: [{ ...extra, displayOrder: 7 }] })
    expect(codes(result)).toContain("EXTRA_INVALID")
  })

  it("rejects a fixed-unit package with an unpublished unit key", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packageMode: "fixed-unit",
      packages: [
        {
          ...base,
          tierKey: "unit",
          unit: { unitKey: "not-published", minimumQuantity: 1 },
        },
      ],
    })
    expect(codes(result)).toContain("PACKAGE_FIELD_INVALID")
  })

  it("rejects fixed-unit quantity semantics outside published authority", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packageMode: "fixed-unit",
      packages: [
        {
          ...base,
          tierKey: "unit",
          unit: { unitKey: "page", minimumQuantity: 5, maximumQuantity: 2 },
        },
      ],
    })
    expect(codes(result)).toContain("PACKAGE_FIELD_INVALID")
  })

  it("rejects a fixed-unit package with no unit block at all", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packageMode: "fixed-unit",
      packages: [{ ...base, tierKey: "unit" }],
    })
    expect(codes(result)).toContain("PACKAGE_FIELD_INVALID")
  })

  it("rejects a unit block outside fixed-unit mode", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packageMode: "packages",
      packages: [
        { ...base, unit: { unitKey: "page", minimumQuantity: 1 } },
      ],
    })
    expect(codes(result)).toContain("PACKAGE_FIELD_INVALID")
  })

  it("rejects an unknown buyer requirement key", () => {
    const result = check({
      buyerRequirementTemplate: {
        definitionKeys: ["not-published"],
        selectedKeys: [],
      },
    })
    expect(codes(result)).toContain("BUYER_REQUIREMENT_INVALID")
  })

  it("tolerates a required buyer requirement that is not selected yet", () => {
    const result = check({
      buyerRequirementTemplate: {
        definitionKeys: ["project-goals"],
        selectedKeys: [],
      },
    })
    expect(result.ok).toBe(true)
  })
})

describe("category pivot", () => {
  it("accepts content that was realigned to the new category", () => {
    const result = check({
      categoryKey: context.category.key,
      selectedSkillIds: ["web-development"],
      serviceType: { groupKey: "dev-scope", valueKey: "bug-fix" },
      metadataValues: {
        summary: { kind: "text", value: "Focused defect resolution" },
      },
      packages: [],
      extras: [],
    })
    expect(result.ok).toBe(true)
  })

  it("rejects stale metadata left behind by a category change", () => {
    const result = check({
      metadataValues: {
        ...createValidDraftContent().metadataValues,
        "logo-style": { kind: "single", optionKey: "modern" },
      },
    })
    expect(codes(result)).toContain("METADATA_UNKNOWN")
  })

  it("rejects a stale skill left behind by a category change", () => {
    const result = check({
      selectedSkillIds: ["web-development", "logo-design"],
    })
    expect(codes(result)).toContain("SKILL_INVALID")
  })

  it("rejects a stale add-on left behind by a category change", () => {
    const result = check({
      extras: [
        {
          extraKey: "brand-guide-addon",
          priceEffect: { amount: "100", currency: "SAR" },
          additionalDeliveryDays: 0,
          displayOrder: 0,
        },
      ],
    })
    expect(codes(result)).toContain("EXTRA_INVALID")
  })

  it("rejects a stale package feature left behind by a category change", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      packages: [
        {
          ...base,
          featureValues: {
            "concepts-included": { kind: "integer", value: "3" },
          },
        },
      ],
    })
    expect(codes(result)).toContain("PACKAGE_FEATURE_INVALID")
  })
})

describe("content without a category", () => {
  it("rejects skills before a category is chosen", () => {
    const result = check({
      ...EMPTY_DRAFT,
      selectedSkillIds: ["web-development"],
    })
    expect(codes(result)).toContain("SKILL_INCOMPATIBLE")
  })

  it("rejects a service type before a category is chosen", () => {
    const result = check({
      ...EMPTY_DRAFT,
      serviceType: { groupKey: "dev-scope", valueKey: "full-build" },
    })
    expect(codes(result)).toContain("SERVICE_TYPE_FORBIDDEN")
  })

  it("rejects metadata before a category is chosen", () => {
    const result = check({
      ...EMPTY_DRAFT,
      metadataValues: { summary: { kind: "text", value: "x" } },
    })
    expect(codes(result)).toContain("METADATA_UNKNOWN")
  })

  it("rejects add-ons before a category is chosen", () => {
    const result = check({
      ...EMPTY_DRAFT,
      extras: [
        {
          extraKey: "priority-delivery",
          priceEffect: { amount: "50", currency: "SAR" },
          additionalDeliveryDays: 0,
          displayOrder: 0,
        },
      ],
    })
    expect(codes(result)).toContain("EXTRA_INVALID")
  })

  it("rejects package features before a category is chosen", () => {
    const base = createValidDraftContent().packages[0]
    const result = check({
      ...EMPTY_DRAFT,
      packages: [
        {
          ...base,
          tierKey: "fixed",
          featureValues: { "source-files": { kind: "boolean", value: true } },
        },
      ],
    })
    expect(codes(result)).toContain("PACKAGE_FEATURE_INVALID")
  })
})

describe("commercial gating", () => {
  it("skips commercial re-validation when the patch carries none", () => {
    const invalidExtras = {
      extras: [
        {
          extraKey: "not-published",
          priceEffect: { amount: "50", currency: "SAR" },
          additionalDeliveryDays: 0,
          displayOrder: 0,
        },
      ],
    }
    expect(codes(check(invalidExtras))).toContain("EXTRA_INVALID")
    expect(
      check(invalidExtras, { validateCommercialContent: false }).ok
    ).toBe(true)
  })

  it("still validates non-commercial identifiers when commercial is skipped", () => {
    const result = check(
      { selectedSkillIds: ["unrelated-skill"] },
      { validateCommercialContent: false }
    )
    expect(codes(result)).toContain("SKILL_INVALID")
  })
})

describe("missing validation context", () => {
  it("rejects a category that cannot be resolved to a published leaf", () => {
    const result = validateGovernedDraftContent(
      createValidDraftContent(),
      null,
      { pricingPolicy, validateCommercialContent: true }
    )
    expect(codes(result)).toEqual(["CATEGORY_INVALID"])
  })
})
