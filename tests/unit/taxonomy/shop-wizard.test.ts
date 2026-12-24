import { describe, expect, it } from "vitest"

import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import { resolveShopListingWizard } from "@/lib/taxonomy/shop"

describe("Shop listing wizard resolver", () => {
  it("fails closed when candidate data is requested without explicit review access", () => {
    expect(() => resolveShopListingWizard("smartphones", "en")).toThrow(
      TaxonomyReleaseUnavailableError
    )
  })

  it("resolves a bilingual, category-specific smartphone wizard", () => {
    const definition = resolveShopListingWizard(
      "smartphones",
      "en",
      "candidate-review"
    )

    expect(definition.breadcrumb.map((item) => item.key)).toEqual([
      "electronics",
      "mobiles-tablets",
      "smartphones",
    ])
    expect(definition.profileKey).toBe("P_MOBILE_DEVICE")
    expect(
      definition.sections.flatMap((section) => section.fields).map((field) => field.key)
    ).toEqual(expect.arrayContaining(["condition", "brand", "model", "storage_gb"]))
    expect(definition.brands.length).toBeGreaterThan(5)
    expect(definition.models.length).toBeGreaterThan(5)
  })

  it("resolves Arabic labels without changing stable keys", () => {
    const definition = resolveShopListingWizard(
      "sofas-seating",
      "ar",
      "candidate-review"
    )
    expect(definition.category.key).toBe("sofas-seating")
    expect(definition.category.label).not.toBe("Sofas & Seating")
    expect(definition.profileKey).toBe("P_FURNITURE")
  })

  it("rejects non-leaf categories", () => {
    expect(() =>
      resolveShopListingWizard("electronics", "en", "candidate-review")
    ).toThrow(/not selectable/)
  })
})
