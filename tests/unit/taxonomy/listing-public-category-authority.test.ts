import { describe, expect, it } from "vitest"

import { isPublishedShopListingCategory } from "@/lib/domain/shop/public-category-authority"
import { shopTaxonomyData } from "@/lib/taxonomy/data/shop-data"

describe("public Listing category authority", () => {
  it("never promotes the current candidate Shop release to public authority", () => {
    const selectable = shopTaxonomyData.categories.find(
      (category) => category.isLeaf && category.selectable
    )
    expect(selectable).toBeDefined()
    expect(
      isPublishedShopListingCategory(selectable!.key, {
        id: shopTaxonomyData.release.id,
        version: shopTaxonomyData.release.version,
        status: "candidate",
      })
    ).toBe(false)
    expect(() =>
      isPublishedShopListingCategory(selectable!.key, {
        id: shopTaxonomyData.release.id,
        version: shopTaxonomyData.release.version,
        status: "published",
      })
    ).toThrow()
  })

  it("rejects a release identity mismatch before category resolution", () => {
    expect(
      isPublishedShopListingCategory("desk-accessories", {
        id: "different-release",
        version: "1.0.0",
        status: "published",
      })
    ).toBe(false)
  })
})
