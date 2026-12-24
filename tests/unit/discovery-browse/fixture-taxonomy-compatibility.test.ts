import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { createPublicBrowseAdapter } from "@/features/discovery-browse/adapter"
import {
  deriveFixtureTaxonomyGaps,
  fixtureMatchesTaxonomyCategoryFilter,
  fixtureMatchesTaxonomySkillFilter,
  listFixtureTaxonomyAliases,
  normalizeFixtureTaxonomyCategoryFilter,
  normalizeFixtureTaxonomySkillFilter,
} from "@/features/discovery-browse/fixture-taxonomy-compatibility"
import {
  SERVICE_RECORDS,
  SHOP_LISTING_RECORDS,
} from "@/features/discovery-browse/fixtures"
import { resolveServicesBrowseTaxonomySelection } from "@/features/discovery-browse/services-taxonomy-projection"
import { resolveShopBrowseTaxonomySelection } from "@/features/discovery-browse/shop-taxonomy-projection"
import { reviewServiceTaxonomyData as serviceTaxonomyData } from "@/tests/unit/taxonomy/services-review-fixtures"
import { shopTaxonomyData } from "@/lib/taxonomy/data/shop-taxonomy-data"

const shopIdentities = {
  shopCategoryIds: shopTaxonomyData.categories
    .filter((category) => category.nodeType === "root")
    .map((category) => category.key),
  shopSubcategoryIds: shopTaxonomyData.categories
    .filter((category) => category.nodeType !== "root")
    .map((category) => category.key),
  serviceCategoryIds: serviceTaxonomyData.categories
    .filter((category) => category.nodeType === "root")
    .map((category) => category.key),
  serviceSubcategoryIds: serviceTaxonomyData.categories
    .filter((category) => category.nodeType === "leaf")
    .map((category) => category.key),
  serviceSkillIds: serviceTaxonomyData.skills.map((skill) => skill.id),
} as const

const shopRootAliases = [
  ["home-living", "home"],
  ["sports-outdoors", "outdoors"],
  ["books-stationery", "workspace"],
] as const

const shopGroupAliases = [
  ["home-living", "home-decor", "home-decor"],
  ["books-stationery", "office-supplies", "desk-accessories"],
] as const

const serviceRootAliases = [
  ["graphics-design", "creative"],
  ["writing-translation", "content-career"],
] as const

const serviceLeafAliases = [
  ["graphics-design", "graphics-design.brand-style-guides", "brand-design"],
  ["writing-translation", "writing-translation.copywriting", "arabic-writing"],
  [
    "writing-translation",
    "writing-translation.cv-resume-cover",
    "career-support",
  ],
] as const

const skillAliases = [
  ["skill_brand-identity", "brand-identity"],
  ["skill_cv-writing", "cv-writing"],
  ["skill_copywriting", "arabic-copywriting"],
] as const

describe("fixture taxonomy compatibility", () => {
  it.each(shopRootAliases)(
    "normalizes Shop root alias %s <- %s and preserves result identity",
    (canonical, legacy) => {
      const adapter = createPublicBrowseAdapter("development")
      const canonicalResult = adapter.browseShop("en", { category: canonical })
      const legacyResult = adapter.browseShop("en", { category: legacy })

      expect(legacyResult.records.map((record) => record.id)).toEqual(
        canonicalResult.records.map((record) => record.id)
      )
      expect(legacyResult.records.length).toBeGreaterThan(0)
      expect(legacyResult.query.category).toBe(canonical)
    }
  )

  it.each(shopGroupAliases)(
    "normalizes Shop group alias %s / %s <- %s",
    (root, canonical, legacy) => {
      const adapter = createPublicBrowseAdapter("development")
      const canonicalResult = adapter.browseShop("en", {
        category: root,
        subcategory: canonical,
      })
      const legacyRoot = shopRootAliases.find(([item]) => item === root)?.[1]
      const legacyResult = adapter.browseShop("en", {
        category: legacyRoot ?? root,
        subcategory: legacy,
      })

      expect(legacyResult.records.map((record) => record.id)).toEqual(
        canonicalResult.records.map((record) => record.id)
      )
      expect(legacyResult.records.length).toBeGreaterThan(0)
      expect(legacyResult.query).toMatchObject({
        category: root,
        subcategory: canonical,
      })
    }
  )

  it.each(serviceRootAliases)(
    "normalizes Service root alias %s <- %s for Services and Providers",
    (canonical, legacy) => {
      const adapter = createPublicBrowseAdapter("development")
      for (const [browse, expectsFixtureRecords] of [
        [adapter.browseServices.bind(adapter), false],
        [adapter.browseProviders.bind(adapter), true],
      ] as const) {
        const canonicalResult = browse("en", { category: canonical })
        const legacyResult = browse("en", { category: legacy })
        expect(legacyResult.records.map((record) => record.providerId)).toEqual(
          canonicalResult.records.map((record) => record.providerId)
        )
        if (expectsFixtureRecords) {
          expect(legacyResult.records.length).toBeGreaterThan(0)
        } else {
          expect(legacyResult.records).toEqual([])
        }
        expect(legacyResult.query.category).toBe(canonical)
      }
    }
  )

  it.each(serviceLeafAliases)(
    "normalizes exact Service leaf alias %s / %s <- %s",
    (root, canonical, legacy) => {
      const adapter = createPublicBrowseAdapter("development")
      for (const [browse, expectsFixtureRecords] of [
        [adapter.browseServices.bind(adapter), false],
        [adapter.browseProviders.bind(adapter), true],
      ] as const) {
        const canonicalResult = browse("en", {
          category: root,
          subcategory: canonical,
        })
        const legacyRoot = serviceRootAliases.find(
          ([item]) => item === root
        )?.[1]
        const legacyResult = browse("en", {
          category: legacyRoot ?? root,
          subcategory: legacy,
        })
        expect(legacyResult.records.map((record) => record.providerId)).toEqual(
          canonicalResult.records.map((record) => record.providerId)
        )
        if (expectsFixtureRecords) {
          expect(legacyResult.records.length).toBeGreaterThan(0)
        } else {
          expect(legacyResult.records).toEqual([])
        }
        expect(legacyResult.query).toMatchObject({
          category: root,
          subcategory: canonical,
        })
      }
    }
  )

  it.each(skillAliases)(
    "normalizes skill alias %s <- %s for Services and Providers",
    (canonical, legacy) => {
      const adapter = createPublicBrowseAdapter("development")
      for (const [browse, expectsFixtureRecords] of [
        [adapter.browseServices.bind(adapter), false],
        [adapter.browseProviders.bind(adapter), true],
      ] as const) {
        const canonicalResult = browse("en", { skills: canonical })
        const legacyResult = browse("en", { skills: legacy })
        expect(legacyResult.records.map((record) => record.providerId)).toEqual(
          canonicalResult.records.map((record) => record.providerId)
        )
        if (expectsFixtureRecords) {
          expect(legacyResult.records.length).toBeGreaterThan(0)
        } else {
          expect(legacyResult.records).toEqual([])
        }
        expect(legacyResult.query.skills).toEqual([canonical])
      }
    }
  )

  it.each([
    ["home-living", "wall-art-frames"],
    ["home-living", "rugs-carpets"],
    ["books-stationery", "paper"],
    ["books-stationery", "binders-folders"],
    ["sports-outdoors", "camp-lighting"],
  ] as const)(
    "does not grant ancestor fixture scope to exact Shop leaf %s / %s",
    (category, subcategory) => {
      expect(
        createPublicBrowseAdapter("development").browseShop("en", {
          category,
          subcategory,
        }).records
      ).toEqual([])
    }
  )

  it.each([
    ["electronics", "home-decor"],
    ["electronics", "wall-art-frames"],
    ["home-living", "smartphones"],
    ["graphics-design", "writing-translation.copywriting"],
    ["creative", "career-support"],
    ["creative", "writing-translation.copywriting"],
    ["graphics-design", "career-support"],
    ["unknown-root", "graphics-design.brand-style-guides"],
    ["graphics-design", "unknown-leaf"],
    ["unknown-root", "unknown-leaf"],
  ] as const)(
    "rejects cross-branch or partially invalid pair %s / %s",
    (category, subcategory) => {
      const adapter = createPublicBrowseAdapter("development")
      const result =
        category.startsWith("electronics") || category.startsWith("home-")
          ? adapter.browseShop("en", { category, subcategory })
          : adapter.browseServices("en", { category, subcategory })
      expect(result.records).toEqual([])
      expect(result.query.category).toBeUndefined()
      expect(result.query.subcategory).toBeUndefined()
    }
  )

  it.each([
    ["shop", { category: "home-decor" }],
    ["shop", { subcategory: "home" }],
    ["shop", { category: "desk-accessories" }],
    ["shop", { category: "unknown-shop-root" }],
    ["shop", { subcategory: "unknown-shop-leaf" }],
    ["services", { category: "brand-design" }],
    ["services", { subcategory: "creative" }],
    ["services", { category: "home-support" }],
    ["services", { category: "graphics-design", subcategory: "photography" }],
    [
      "services",
      { category: "home-support", subcategory: "maintenance-advice" },
    ],
    ["services", { category: "brand-identity" }],
    ["services", { skills: "creative" }],
    ["services", { category: "%%%" }],
  ] as const)(
    "rejects wrong-slot or undeclared %s filter %#",
    (domain, query) => {
      const adapter = createPublicBrowseAdapter("development")
      const result =
        domain === "shop"
          ? adapter.browseShop("en", query)
          : adapter.browseServices("en", query)
      expect(result.records).toEqual([])
      expect(result.query.category).toBeUndefined()
      expect(result.query.subcategory).toBeUndefined()
    }
  )

  it("applies the same unsupported and cross-branch boundary to Providers", () => {
    const adapter = createPublicBrowseAdapter("development")
    for (const query of [
      { category: "home-support" },
      { category: "home-support", subcategory: "maintenance-advice" },
      { category: "graphics-design", subcategory: "photography" },
      {
        category: "graphics-design",
        subcategory: "writing-translation.copywriting",
      },
      { category: "brand-design" },
      { skills: "creative" },
    ]) {
      expect(adapter.browseProviders("en", query).records).toEqual([])
    }
  })

  it("represents malformed and unknown normalized filters as invalid", () => {
    const categoryFilter = normalizeFixtureTaxonomyCategoryFilter(
      "development",
      "shop",
      "home-living",
      "unknown",
      (category, subcategory) =>
        resolveShopBrowseTaxonomySelection(
          "candidate-review",
          category,
          subcategory
        )
    )
    const skillFilter = normalizeFixtureTaxonomySkillFilter(
      "development",
      "skill_cv-writing,unknown",
      serviceTaxonomyData.skills.map((skill) => skill.id)
    )

    expect(categoryFilter.state).toBe("invalid")
    expect(
      fixtureMatchesTaxonomyCategoryFilter(
        SHOP_LISTING_RECORDS.en[0]!,
        categoryFilter
      )
    ).toBe(false)
    expect(skillFilter.state).toBe("invalid")
    expect(
      fixtureMatchesTaxonomySkillFilter(
        SERVICE_RECORDS.en[0]!.skillIds,
        skillFilter
      )
    ).toBe(false)
  })

  it("does not apply declared legacy aliases outside development/test", () => {
    const categoryFilter = normalizeFixtureTaxonomyCategoryFilter(
      "production",
      "shop",
      "home",
      undefined,
      (category, subcategory) =>
        resolveShopBrowseTaxonomySelection(
          "candidate-review",
          category,
          subcategory
        )
    )
    const skillFilter = normalizeFixtureTaxonomySkillFilter(
      "production",
      "brand-identity",
      serviceTaxonomyData.skills.map((skill) => skill.id)
    )
    expect(categoryFilter.state).toBe("invalid")
    expect(skillFilter.state).toBe("invalid")
  })

  it("derives deterministic slot-specific gaps from current fixtures", () => {
    const aliases = listFixtureTaxonomyAliases(shopIdentities)

    expect(aliases.unmappedShopCategoryIds).toEqual([])
    expect(aliases.unmappedShopSubcategoryIds).toEqual([
      "camp-lighting",
      "picnic-gear",
    ])
    expect(aliases.unmappedServiceCategoryIds).toEqual(["home-support"])
    expect(aliases.unmappedServiceSubcategoryIds).toEqual([
      "maintenance-advice",
      "photography",
    ])
    expect(aliases.unmappedProviderCategoryIds).toEqual(["home-support"])
    expect(aliases.unmappedProviderSubcategoryIds).toEqual([])
    expect(aliases.unmappedFixtureCategoryIds).toEqual([
      "camp-lighting",
      "home-support",
      "maintenance-advice",
      "photography",
      "picnic-gear",
    ])
    expect(aliases.unmappedFixtureSkillIds).toEqual([
      "maintenance-planning",
      "photo-editing",
      "product-photography",
    ])
  })

  it("keeps aliases confined to their diagnostic source slots", () => {
    const records = {
      shopListings: [
        { categoryId: "desk-accessories", subcategoryId: "home" },
        { categoryId: "home", subcategoryId: "desk-accessories" },
        { categoryId: "   ", subcategoryId: null },
      ],
      services: [
        {
          categoryId: "brand-design",
          subcategoryId: "creative",
          skillIds: ["home", "brand-identity", "partial-skill"],
        },
        {
          categoryId: undefined,
          subcategoryId: "",
          skillIds: [null, "  "],
        },
      ],
      providers: [
        { categoryIds: ["brand-design", "creative"], skillIds: ["home"] },
        { categoryIds: [null, ""], skillIds: [undefined, "  "] },
      ],
    } as const
    const identities = {
      shopCategoryIds: ["home-living"],
      shopSubcategoryIds: ["office-supplies"],
      serviceCategoryIds: ["graphics-design"],
      serviceSubcategoryIds: ["graphics-design.brand-style-guides"],
      serviceSkillIds: ["skill_brand-identity"],
    } as const

    const first = deriveFixtureTaxonomyGaps(identities, records)
    const second = deriveFixtureTaxonomyGaps(identities, {
      ...records,
      shopListings: [...records.shopListings].reverse(),
    })

    expect(first).toEqual(second)
    expect(first.unmappedShopCategoryIds).toEqual(["desk-accessories"])
    expect(first.unmappedShopSubcategoryIds).toEqual(["home"])
    expect(first.unmappedServiceCategoryIds).toEqual(["brand-design"])
    expect(first.unmappedServiceSubcategoryIds).toEqual(["creative"])
    expect(first.unmappedProviderCategoryIds).toEqual(["brand-design"])
    expect(first.unmappedFixtureSkillIds).toEqual(["home", "partial-skill"])
  })

  it("does not mutate fixture identities while mapping", () => {
    const fixtureSource = readFileSync(
      "features/discovery-browse/fixtures.ts",
      "utf8"
    )
    expect(fixtureSource).toContain('categoryId: "creative"')
    expect(fixtureSource).not.toContain('categoryId: "graphics-design"')
  })

  it("validates Service leaf slots with the canonical resolver", () => {
    expect(
      resolveServicesBrowseTaxonomySelection(
        "candidate-review",
        "graphics-design",
        "graphics-design.brand-style-guides"
      )
    ).toEqual({
      category: "graphics-design",
      subcategory: "graphics-design.brand-style-guides",
    })
  })
})
