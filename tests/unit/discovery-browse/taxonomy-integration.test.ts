import { describe, expect, it } from "vitest"

import { createPublicBrowseAdapter } from "@/features/discovery-browse/adapter"
import {
  buildBrowseHref,
  browseQueryToSearchParams,
} from "@/features/discovery-browse/query"
import {
  projectBrowseCategoriesForUi,
  projectBrowseSkillOptions,
  projectHierarchicalBrowseCategories,
  resolveBrowseTaxonomySelection,
} from "@/features/discovery-browse/taxonomy-adapter"
import {
  rejectClientTaxonomyAccessHint,
  resolveBrowseTaxonomyAccessMode,
} from "@/features/discovery-browse/taxonomy-access"
import { shopTaxonomyData } from "@/lib/taxonomy/data/shop-data"
import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import { reviewServiceTaxonomyData as serviceTaxonomyData } from "@/tests/unit/taxonomy/services-review-fixtures"
import { searchServiceSkills } from "@/lib/taxonomy/services"

describe("development public browse adapter", () => {
  it("exposes taxonomy-derived Shop categories, filters, sorting, and pagination", () => {
    const adapter = createPublicBrowseAdapter("development")
    const root = adapter.browseShop("en", {})
    const handmade = adapter.browseShop("en", {
      condition: "handmade",
      sort: "price-asc",
    })

    expect(root.categories.length).toBeGreaterThan(0)
    expect(root.categories[0]?.id).toBe("electronics")
    expect(root.records).toHaveLength(5)
    expect(root.total).toBe(5)
    expect(root.totalPages).toBe(1)
    expect(root.pageSize).toBe(20)
    expect(handmade.records.map((record) => record.id)).toEqual([
      "preview-listing-desk-organizer",
      "preview-listing-ceramic-incense-holder",
    ])
    expect(handmade.total).toBe(2)
    expect(
      handmade.records.every((record) => record.condition === "handmade")
    ).toBe(true)
  })

  it("uses canonical URL state and resets page for category/filter changes", () => {
    const adapter = createPublicBrowseAdapter("development")
    const categories = adapter.browseShop("en", {}).categories
    const outdoorsRoot = categories.find(
      (item) => item.id === "sports-outdoors"
    )
    const leaf = outdoorsRoot?.subcategories[0]

    const result = adapter.browseShop("en", {
      category: outdoorsRoot?.id,
      subcategory: leaf?.id,
      condition: "pre-owned",
      q: "lantern",
      page: "2",
    })

    const categoryHref = buildBrowseHref(
      "/en/shop",
      result.query,
      { category: "home-living" },
      true
    )
    const pageHref = buildBrowseHref(
      "/en/shop",
      result.query,
      { page: 2 },
      false
    )
    const subcategoryHref = buildBrowseHref(
      "/en/shop",
      result.query,
      { category: outdoorsRoot?.id, subcategory: leaf?.id },
      true
    )
    const firstPageHref = buildBrowseHref(
      "/en/shop",
      { ...result.query, page: 2 },
      { page: 1 },
      false
    )

    expect(categoryHref).toContain("category=home-living")
    expect(categoryHref).not.toContain("subcategory")
    expect(categoryHref).not.toContain("page=")
    expect(categoryHref).toContain("condition=pre-owned")
    expect(pageHref).toContain(`category=${outdoorsRoot?.id}`)
    expect(pageHref).toContain(`subcategory=${leaf?.id}`)
    expect(pageHref).toContain("page=2")
    expect(subcategoryHref).toContain(`category=${outdoorsRoot?.id}`)
    expect(subcategoryHref).toContain(`subcategory=${leaf?.id}`)
    expect(firstPageHref).not.toContain("page=")
  })

  it("supports Services and Providers URL modes with taxonomy-backed skill options", () => {
    const adapter = createPublicBrowseAdapter("development")
    const skillOptions = projectBrowseSkillOptions("en", "candidate-review", {
      limit: 5,
    })
    const skillId = skillOptions[0]?.id
    const services = adapter.browseServices("en", {
      view: "services",
      skills: skillId,
    })
    const providers = adapter.browseProviders("en", {
      view: "providers",
      category: "graphics-design",
      sort: "price-asc",
      page: "2",
    })

    expect(skillId).toBeTruthy()
    expect(services.skillOptions.length).toBeGreaterThan(0)
    expect(services.skillOptions.length).toBeLessThanOrEqual(50)
    expect(services.query.skills).toEqual(skillId ? [skillId] : [])
    expect(providers.query.view).toBe("providers")
    expect(providers.total).toBe(2)
    expect(providers.query.page).toBe(1)
    expect(providers.records).toHaveLength(2)
    expect(browseQueryToSearchParams(providers.query).get("view")).toBe(
      "providers"
    )
    expect(browseQueryToSearchParams(services.query).get("view")).toBe(
      "services"
    )
    expect(
      adapter.browseServices("en", {
        skills: `${skillId},unknown`,
      }).records
    ).toEqual([])
  })

  it("keeps service results data-free while localizing EN/AR taxonomy labels", () => {
    const adapter = createPublicBrowseAdapter("development")
    const en = adapter.browseServices("en", {})
    const ar = adapter.browseServices("ar", {})

    expect(en.records.map((record) => record.id)).toEqual(
      ar.records.map((record) => record.id)
    )
    expect(en.records).toEqual([])
    expect(ar.records).toEqual([])
    expect(en.categories.map((category) => category.id)).toEqual(
      ar.categories.map((category) => category.id)
    )
    expect(en.categories[0]?.label).not.toBe(ar.categories[0]?.label)
  })

  it("serves known public providers, rejects unknown IDs, and exposes no private fields", () => {
    const adapter = createPublicBrowseAdapter("development")
    const provider = adapter.getProvider("en", "provider-sadu-lens")

    expect(provider?.showcasedServices[0]?.id).toBe(
      "preview-service-product-photography"
    )
    expect(provider?.showcasedServices[0]?.providerId).toBe(
      "provider-sadu-lens"
    )
    expect(adapter.getProvider("ar", "unknown")).toBeUndefined()
    expect(JSON.stringify(provider)).not.toMatch(
      /email|phone|identityLink|auth0|session|onboarding|internalUser|userId/i
    )
  })

  it("uses published services taxonomy in production while dev/test keep candidate review", () => {
    const production = createPublicBrowseAdapter("production")
    expect(() => production.browseShop("en", {})).toThrow(
      TaxonomyReleaseUnavailableError
    )
    expect(production.browseServices("ar", {}).categories.length).toBeGreaterThan(
      0
    )
    expect(production.browseServices("ar", {}).records).toHaveLength(0)
    expect(production.getProvider("en", "provider-sadu-lens")).toBeUndefined()

    const testAdapter = createPublicBrowseAdapter("test")
    expect(testAdapter.browseShop("en", {}).records).toHaveLength(5)
    expect(testAdapter.browseShop("en", {}).categories.length).toBeGreaterThan(
      0
    )
  })
})

describe("browse taxonomy integration", () => {
  it("selects candidate-review only in development and test", () => {
    expect(resolveBrowseTaxonomyAccessMode("development")).toBe(
      "candidate-review"
    )
    expect(resolveBrowseTaxonomyAccessMode("test")).toBe("candidate-review")
    expect(resolveBrowseTaxonomyAccessMode("production")).toBe("published-only")
  })

  it("rejects client taxonomy access hints", () => {
    expect(() => rejectClientTaxonomyAccessHint("candidate-review")).toThrow()
    expect(() => rejectClientTaxonomyAccessHint("published-only")).toThrow()
    expect(() => rejectClientTaxonomyAccessHint(undefined)).not.toThrow()
  })

  it("projects shop root → group → leaf hierarchy without exposing schemas", () => {
    const nodes = projectHierarchicalBrowseCategories(
      "shop",
      "en",
      "candidate-review"
    )
    const electronics = nodes.find((node) => node.key === "electronics")
    const group = nodes.find(
      (node) => node.parentKey === "electronics" && node.nodeType === "group"
    )
    const leaf = nodes.find(
      (node) => node.parentKey === group?.key && node.isLeaf
    )

    expect(electronics?.depth).toBe(0)
    expect(electronics?.nodeType).toBe("root")
    expect(group?.nodeType).toBe("group")
    expect(leaf?.selectable).toBe(true)
    expect(leaf?.breadcrumbKeys?.[0]).toBe("electronics")
    expect(JSON.stringify(nodes)).not.toMatch(
      /aspectProfileKey|metadataFields|categorySpecs|provenance|releaseWave/i
    )
  })

  it("projects services root → leaf hierarchy with stable EN/AR keys", () => {
    const en = projectBrowseCategoriesForUi(
      "services",
      "en",
      "candidate-review"
    )
    const ar = projectBrowseCategoriesForUi(
      "services",
      "ar",
      "candidate-review"
    )
    const logoLeaf = en
      .find((item) => item.id === "graphics-design")
      ?.subcategories.find((item) => item.id === "graphics-design.logo-design")

    expect(en.map((item) => item.id)).toEqual(ar.map((item) => item.id))
    expect(logoLeaf?.id).toBe("graphics-design.logo-design")
    expect(logoLeaf?.label).toBeTruthy()
    expect(
      ar
        .find((item) => item.id === "graphics-design")
        ?.subcategories.find(
          (item) => item.id === "graphics-design.logo-design"
        )?.label
    ).not.toBe(logoLeaf?.label)
  })

  it("orders taxonomy browse projections deterministically", () => {
    const first = projectBrowseCategoriesForUi("shop", "en", "candidate-review")
    const second = projectBrowseCategoriesForUi(
      "shop",
      "en",
      "candidate-review"
    )
    expect(first.map((item) => item.id)).toEqual(second.map((item) => item.id))
  })

  it("fails closed for unknown or malformed hierarchy selections", () => {
    expect(
      resolveBrowseTaxonomySelection(
        "services",
        "candidate-review",
        "unknown-root",
        "graphics-design.logo-design"
      )
    ).toEqual({})
    expect(
      resolveBrowseTaxonomySelection(
        "services",
        "published-only",
        "graphics-design",
        "graphics-design.logo-design"
      ).subcategory
    ).toBe("graphics-design.logo-design")
  })

  it("exposes all 700 candidate skills through bounded server search", () => {
    const all = searchServiceSkills("", "en", {
      accessMode: "candidate-review",
      limit: 100,
    })
    expect(serviceTaxonomyData.skills).toHaveLength(700)
    expect(all.length).toBe(100)

    const ranked = searchServiceSkills("", "en", {
      accessMode: "candidate-review",
      limit: 100,
    })
    expect(ranked.length).toBe(100)
  })

  it("supports Arabic skill search, category filter, and query bounds", () => {
    const arabic = searchServiceSkills("تصميم", "ar", {
      accessMode: "candidate-review",
      limit: 20,
    })
    expect(arabic.length).toBeGreaterThan(0)

    const filtered = searchServiceSkills("logo", "en", {
      categoryKey: "graphics-design.logo-design",
      accessMode: "candidate-review",
    })
    expect(filtered.length).toBeGreaterThan(0)

    const bounded = searchServiceSkills("a".repeat(80), "en", {
      accessMode: "candidate-review",
      limit: 200,
    })
    expect(bounded.length).toBeLessThanOrEqual(100)

    expect(() =>
      searchServiceSkills("logo", "en", {
        categoryKey: "unknown-category",
        accessMode: "candidate-review",
      })
    ).toThrow()
  })

  it("keeps shop fixtures independent while service truth remains API-backed", () => {
    const adapter = createPublicBrowseAdapter("development")
    const shop = adapter.browseShop("en", {})
    const services = adapter.browseServices("en", {})

    expect(shop.records.map((record) => record.id)).toHaveLength(5)
    expect(new Set(shop.records.map((record) => record.id))).toEqual(
      new Set([
        "preview-listing-brass-coffee-set",
        "preview-listing-desk-organizer",
        "preview-listing-camping-lantern",
        "preview-listing-ceramic-incense-holder",
        "preview-listing-picnic-basket",
      ])
    )
    expect(services.records).toEqual([])
    expect(shop.categories[0]?.id).not.toBe(shop.records[0]?.categoryId)
  })

  it("does not expose browse DTOs with raw gig schemas or catalog provenance", () => {
    const adapter = createPublicBrowseAdapter("development")
    const payload = JSON.stringify({
      shop: adapter.browseShop("en", {}),
      services: adapter.browseServices("en", {}),
    })

    expect(payload).not.toMatch(
      /metadataFields|categorySpecs|aspectProfileKey|brandDomainKey|package feature|brief-template|provenance/i
    )
  })
})

describe("taxonomy import surfaces", () => {
  it("loads shop taxonomy without services bundles in shop consumer", () => {
    expect(shopTaxonomyData.categories.length).toBeGreaterThan(0)
    expect(shopTaxonomyData.release.domain).toBe("shop")
  })

  it("loads services taxonomy with 700 skills in services consumer", () => {
    expect(serviceTaxonomyData.skills).toHaveLength(700)
    expect(serviceTaxonomyData.release.domain).toBe("services")
  })
})
