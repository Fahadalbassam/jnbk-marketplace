import { describe, expect, it } from "vitest"

import { validateGovernedDraftContent } from "@/lib/domain/services/gigs/draft-content-validation"
import { CURRENT_SERVICE_PRICING_POLICY } from "@/lib/domain/services/gigs/pricing-policy"
import type { ServiceGigDraftContent } from "@/lib/domain/services/gigs/types"
import type { ServiceGigReleaseRefs } from "@/lib/db/repositories/service-persistence"
import { resolveServiceAuthoringValidationContext } from "@/lib/services/gigs/authoring-validation-context"
import { resolvePrivateServiceDraftPublishedReleaseRefs } from "@/lib/services/gigs/private-draft-runtime"

const releaseRefs = resolvePrivateServiceDraftPublishedReleaseRefs()
const CATEGORY = "graphics-design.logo-design"

function resolve(categoryKey = CATEGORY, refs: ServiceGigReleaseRefs = releaseRefs) {
  return resolveServiceAuthoringValidationContext({
    releaseRefs: refs,
    categoryKey,
    environment: "production",
    pricingPolicyVersion: CURRENT_SERVICE_PRICING_POLICY.version,
  })
}

function draft(
  overrides: Partial<ServiceGigDraftContent> = {}
): ServiceGigDraftContent {
  return {
    contentLocale: "en",
    title: "Professional logo design for your brand",
    description: "A".repeat(150),
    categoryKey: CATEGORY,
    selectedSkillIds: [],
    serviceType: null,
    metadataValues: {},
    packageMode: "fixed",
    packages: [],
    extras: [],
    buyerRequirementTemplate: { definitionKeys: [], selectedKeys: [] },
    mediaUploadIds: [],
    ...overrides,
  }
}

describe("authoring validation context resolution", () => {
  it("resolves a published leaf from the draft's frozen releases", () => {
    const context = resolve()
    expect(context).not.toBeNull()
    expect(context?.category.key).toBe(CATEGORY)
    expect(context?.category.selectable).toBe(true)
    expect(context?.releaseAccess).toBe("published-only")
    expect(context?.taxonomyRelease.id).toBe(releaseRefs.taxonomy.id)
    expect(context?.gigSchemaRelease.id).toBe(releaseRefs.gigSchema.id)
  })

  it("projects the category's published governed sets", () => {
    const context = resolve()
    expect(context?.packageFeatures.map((row) => row.key)).toEqual([
      "concepts-included",
      "source-files",
      "print-ready",
      "assets-count",
    ])
    expect(context?.allowedExtras.map((extra) => extra.key)).toContain(
      "extra-fast-delivery"
    )
    expect(
      context?.metadataDefinitions.some((entry) => entry.key === "logo-style")
    ).toBe(true)
    expect(context?.skills.length).toBeGreaterThan(0)
  })

  it("never allows a zero-priced add-on", () => {
    const context = resolve()
    for (const extra of context?.allowedExtras ?? []) {
      expect(extra.allowZeroEffect).toBe(false)
    }
  })

  it("publishes no unit catalogue, so fixed-unit cannot be authored", () => {
    const context = resolve()
    expect(context?.allowedUnitKeys).toEqual([])
  })

  it("publishes no buyer-requirement definitions yet", () => {
    const context = resolve()
    expect(context?.buyerRequirements).toEqual([])
  })

  it("returns null for a group node that is not a selectable leaf", () => {
    expect(resolve("graphics-design")).toBeNull()
  })

  it("returns null for an unknown category", () => {
    expect(resolve("not-a-real-category")).toBeNull()
  })

  it("fails closed when a frozen release is unknown", () => {
    expect(() =>
      resolve(CATEGORY, {
        ...releaseRefs,
        gigSchema: { ...releaseRefs.gigSchema, id: "no-such-release" },
      })
    ).toThrow()
  })

  it("fails closed when a frozen reference claims a non-published status", () => {
    expect(() =>
      resolve(CATEGORY, {
        ...releaseRefs,
        taxonomy: { ...releaseRefs.taxonomy, status: "candidate" },
      })
    ).toThrow()
  })

  it("fails closed when a frozen reference version does not match", () => {
    expect(() =>
      resolve(CATEGORY, {
        ...releaseRefs,
        gigSchema: { ...releaseRefs.gigSchema, version: "9.9.9" },
      })
    ).toThrow()
  })

  it("never resolves a review candidate release", () => {
    expect(() =>
      resolve(CATEGORY, {
        ...releaseRefs,
        gigSchema: {
          ...releaseRefs.gigSchema,
          id: "service-gig-schema-vnext-candidate-2026-08-17",
        },
      })
    ).toThrow()
  })
})

describe("real published catalogue enforces governed content", () => {
  function check(content: ServiceGigDraftContent) {
    return validateGovernedDraftContent(content, resolve(), {
      pricingPolicy: CURRENT_SERVICE_PRICING_POLICY,
      pricingScope: { providerProfileId: "provider-1" },
      validateCommercialContent: true,
    })
  }

  function codes(result: ReturnType<typeof validateGovernedDraftContent>) {
    return result.ok ? [] : result.issues.map((entry) => entry.code)
  }

  it("accepts a partial draft that names only a published category", () => {
    expect(check(draft()).ok).toBe(true)
  })

  it("accepts published metadata options from the real release", () => {
    const result = check(
      draft({
        metadataValues: {
          "logo-style": {
            kind: "multi",
            optionKeys: ["minimalist", "modern"],
          },
          "source-files-included": { kind: "boolean", value: true },
        },
      })
    )
    expect(result.ok).toBe(true)
  })

  it("rejects an option the real release does not publish", () => {
    const result = check(
      draft({
        metadataValues: {
          "logo-style": { kind: "multi", optionKeys: ["not-published"] },
        },
      })
    )
    expect(codes(result)).toContain("METADATA_OPTION_INVALID")
  })

  it("rejects a metadata value of the wrong published kind", () => {
    const result = check(
      draft({
        metadataValues: {
          "logo-style": { kind: "single", optionKey: "minimalist" },
        },
      })
    )
    expect(codes(result)).toContain("METADATA_TYPE_INVALID")
  })

  it("rejects a metadata key from a different category", () => {
    const result = check(
      draft({ metadataValues: { "word-count": { kind: "integer", value: "5" } } })
    )
    expect(codes(result)).toContain("METADATA_UNKNOWN")
  })

  it("rejects an add-on that this category does not publish", () => {
    const result = check(
      draft({
        extras: [
          {
            extraKey: "plagiarism-report",
            priceEffect: { amount: "50", currency: "SAR" },
            additionalDeliveryDays: 0,
            displayOrder: 0,
          },
        ],
      })
    )
    expect(codes(result)).toContain("EXTRA_INVALID")
  })

  it("accepts an add-on this category publishes", () => {
    const result = check(
      draft({
        extras: [
          {
            extraKey: "extra-fast-delivery",
            priceEffect: { amount: "50", currency: "SAR" },
            additionalDeliveryDays: 0,
            displayOrder: 0,
          },
        ],
        packageMode: "fixed",
        packages: [
          {
            packageId: "11111111-1111-4111-8111-111111111111",
            tierKey: "fixed",
            title: "Logo package",
            description: "Two concepts with source files.",
            price: { amount: "450", currency: "SAR" },
            deliveryDays: 3,
            revisions: { kind: "count", count: 2 },
            featureValues: {},
          },
        ],
      })
    )
    expect(result.ok).toBe(true)
  })

  it("rejects a price below the approved policy minimum", () => {
    const result = check(
      draft({
        packageMode: "fixed",
        packages: [
          {
            packageId: "11111111-1111-4111-8111-111111111111",
            tierKey: "fixed",
            title: "Logo package",
            description: "Two concepts with source files.",
            price: { amount: "1", currency: "SAR" },
            deliveryDays: 3,
            revisions: { kind: "not_included" },
            featureValues: {},
          },
        ],
      })
    )
    expect(codes(result)).toContain("MONEY_INVALID")
  })

  it("rejects a fixed-unit package because no unit key is published", () => {
    const result = check(
      draft({
        packageMode: "fixed-unit",
        packages: [
          {
            packageId: "11111111-1111-4111-8111-111111111111",
            tierKey: "unit",
            title: "Per logo concept",
            description: "One additional concept.",
            price: { amount: "120", currency: "SAR" },
            deliveryDays: 2,
            revisions: { kind: "not_included" },
            unit: { unitKey: "deliverable", minimumQuantity: 1 },
            featureValues: {},
          },
        ],
      })
    )
    expect(codes(result)).toContain("PACKAGE_FIELD_INVALID")
  })
})
