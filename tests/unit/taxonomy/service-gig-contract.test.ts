import { readFileSync, readdirSync, statSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { createPublicBrowseAdapter } from "@/features/discovery-browse/adapter"
import {
  resolveServiceBrief,
  resolveServiceGigWizard,
} from "@/lib/taxonomy/services"
import { validateCandidateTaxonomyDataFromSources } from "@/lib/taxonomy/validation"
import {
  reviewServiceBriefData as serviceBriefData,
  reviewServiceGigData as serviceGigData,
  reviewServiceTaxonomyData as serviceTaxonomyData,
} from "@/tests/unit/taxonomy/services-review-fixtures"
import {
  shopCatalogData,
  shopTaxonomyData,
  shopWizardData,
} from "@/lib/taxonomy/data/shop-data"

describe("services gig schema contract preservation", () => {
  const accessMode = "candidate-review"

  it("merges website-development direct and augment metadata with stable keys", () => {
    const definition = resolveServiceGigWizard(
      "programming-tech.website-development",
      "en",
      accessMode
    )
    const keys = definition.metadataFields.map((field) => field.key)

    expect(keys.slice(0, 3)).toEqual([
      "deliverable-formats",
      "website-type",
      "website-features",
    ])
    expect(keys).toEqual(
      expect.arrayContaining([
        "web-languages",
        "web-frontend-frameworks",
        "web-backend-frameworks",
        "databases",
        "api-types",
      ])
    )
    expect(
      definition.metadataFields.find((field) => field.key === "web-languages")
        ?.type
    ).toBe("multi-select")
    expect(definition.serviceType?.groupKey).toBe("dev-scope")
    expect(definition.featureRows.length).toBeGreaterThan(0)
    expect(definition.allowedExtras.length).toBeGreaterThan(0)
  })

  it("merges apis-integrations augment metadata while keeping service type separate", () => {
    const definition = resolveServiceGigWizard(
      "programming-tech.apis-integrations",
      "en",
      accessMode
    )

    expect(definition.metadataFields.map((field) => field.key)).toEqual(
      expect.arrayContaining([
        "features-modules",
        "integration-targets",
        "api-types",
        "auth-methods",
        "web-languages",
      ])
    )
    expect(definition.serviceType?.groupKey).toBe("dev-scope")
    expect(definition.featureRows.map((row) => row.key)).not.toEqual(
      definition.allowedExtras.map((extra) => extra.key)
    )
  })

  it("includes ecommerce platform augment options only from committed data", () => {
    const definition = resolveServiceGigWizard(
      "programming-tech.ecommerce-development",
      "en",
      accessMode
    )
    const platforms = definition.metadataFields.find(
      (field) => field.key === "ecommerce-platforms"
    )

    expect(platforms?.type).toBe("single-select")
    expect(platforms?.options.map((option) => option.value)).toEqual(
      expect.arrayContaining(["Shopify", "WooCommerce"])
    )
    expect(platforms?.options.some((option) => option.value === "Salla")).toBe(
      false
    )
    expect(platforms?.options.some((option) => option.value === "Zid")).toBe(
      false
    )
  })

  it("keeps logo-design metadata structured without augment regression", () => {
    const gig = resolveServiceGigWizard(
      "graphics-design.logo-design",
      "en",
      accessMode
    )
    const brief = resolveServiceBrief(
      "graphics-design.logo-design",
      "en",
      accessMode
    )

    expect(gig.metadataFields.map((field) => field.key)).toEqual(
      expect.arrayContaining(["logo-style", "logo-type", "file-formats"])
    )
    expect(gig.metadataFields.map((field) => field.key)).toEqual(
      expect.arrayContaining([
        "brand-assets",
        "design-style",
        "deliverable-formats",
      ])
    )
    expect(brief.fields.map((field) => field.sectionKey)).not.toEqual(
      gig.metadataFields.map((field) => field.key)
    )
  })

  it("preserves EN/AR stable keys without cross-locale label contamination", () => {
    const en = resolveServiceGigWizard(
      "programming-tech.website-development",
      "en",
      accessMode
    )
    const ar = resolveServiceGigWizard(
      "programming-tech.website-development",
      "ar",
      accessMode
    )

    expect(en.metadataFields.map((field) => field.key)).toEqual(
      ar.metadataFields.map((field) => field.key)
    )
    expect(
      en.metadataFields.find((field) => field.key === "website-type")?.label
    ).not.toBe(
      ar.metadataFields.find((field) => field.key === "website-type")?.label
    )
  })

  it("validates augment metadata references and rejects unknown keys in adversarial input", () => {
    const issues = validateCandidateTaxonomyDataFromSources({
      shopTaxonomy: shopTaxonomyData,
      shopWizard: shopWizardData,
      shopCatalog: shopCatalogData,
      serviceTaxonomy: serviceTaxonomyData,
      serviceGig: {
        ...serviceGigData,
        subcategoryAugmentKeys: {
          ...serviceGigData.subcategoryAugmentKeys,
          "graphics-design.logo-design": [
            ...serviceGigData.subcategoryAugmentKeys[
              "graphics-design.logo-design"
            ],
            "unknown-augment-key",
          ],
        },
      },
      serviceBrief: serviceBriefData,
    })

    expect(
      issues.some((issue) => issue.code === "UNKNOWN_AUGMENT_METADATA_KEY")
    ).toBe(true)
  })

  it("does not expose gig metadata through browse DTOs", () => {
    const payload = JSON.stringify(
      createPublicBrowseAdapter("development").browseServices("en", {})
    )
    expect(payload).not.toMatch(/web-languages|metadataFields|categorySpecs/)
  })
})

describe("taxonomy import boundaries", () => {
  it("does not export raw data through the public taxonomy barrel", () => {
    const barrel = readFileSync("lib/taxonomy/index.ts", "utf8")
    expect(barrel).not.toContain("shopTaxonomyData")
    expect(barrel).not.toContain("serviceTaxonomyData")
    expect(barrel).not.toContain("shopCatalogData")
    expect(barrel).not.toContain("serviceGigData")
  })

  it("keeps shop-data free of services taxonomy JSON imports", () => {
    const source = readFileSync("lib/taxonomy/data/shop-data.ts", "utf8")
    expect(source).not.toContain("service-taxonomy")
    expect(source).not.toContain("service-gig-schema")
    expect(source).not.toContain("service-brief-schema")
  })

  it("keeps services-data as a type-only boundary without runtime candidate exports", () => {
    const source = readFileSync("lib/taxonomy/data/services-data.ts", "utf8")
    expect(source).not.toContain("resolveServiceReleaseSet")
    expect(source).not.toContain("serviceTaxonomyData")
    expect(source).not.toContain("shop-taxonomy")
  })

  it("does not add taxonomy API routes in app/api", () => {
    const apiRoot = "app/api"
    const stack = [apiRoot]
    const routes: string[] = []

    while (stack.length > 0) {
      const current = stack.pop()
      if (!current) break
      for (const entry of readdirSync(current)) {
        const path = `${current}/${entry}`
        if (statSync(path).isDirectory()) {
          stack.push(path)
        } else if (entry === "route.ts" && path.includes("taxonomy")) {
          routes.push(path)
        }
      }
    }

    expect(routes).toEqual([])
  })
})
