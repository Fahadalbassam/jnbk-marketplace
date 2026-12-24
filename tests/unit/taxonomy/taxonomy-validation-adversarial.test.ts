import { describe, expect, it } from "vitest"

import {
  shopCatalogData,
  shopTaxonomyData,
  shopWizardData,
} from "@/lib/taxonomy/data"
import {
  reviewServiceBriefData as serviceBriefData,
  reviewServiceGigData as serviceGigData,
  reviewServiceTaxonomyData as serviceTaxonomyData,
} from "@/tests/unit/taxonomy/services-review-fixtures"
import {
  validateCandidateTaxonomyDataFromSources,
  type TaxonomyValidationSources,
} from "@/lib/taxonomy/validation"

type Writable<T> = T extends ReadonlyArray<infer Item>
  ? Writable<Item>[]
  : T extends object
    ? { -readonly [Key in keyof T]: Writable<T[Key]> }
    : T

function cloneSources(): Writable<TaxonomyValidationSources> {
  return structuredClone({
    shopTaxonomy: shopTaxonomyData,
    shopWizard: shopWizardData,
    shopCatalog: shopCatalogData,
    serviceTaxonomy: serviceTaxonomyData,
    serviceGig: serviceGigData,
    serviceBrief: serviceBriefData,
  }) as Writable<TaxonomyValidationSources>
}

function issueCodes(sources: Writable<TaxonomyValidationSources>): readonly string[] {
  return validateCandidateTaxonomyDataFromSources(sources).map((issue) => issue.code)
}

describe("candidate taxonomy adversarial validation", () => {
  it("detects duplicate Shop category keys", () => {
    const sources = cloneSources()
    sources.shopTaxonomy.categories = [
      ...sources.shopTaxonomy.categories,
      { ...sources.shopTaxonomy.categories[0] },
    ]
    expect(issueCodes(sources)).toContain("DUPLICATE_CATEGORY_KEY")
  })

  it("detects missing Shop parent references", () => {
    const sources = cloneSources()
    sources.shopTaxonomy.categories = sources.shopTaxonomy.categories.map((category, index) =>
      index === 0 ? { ...category, parentKey: "missing-parent" } : category
    )
    expect(issueCodes(sources)).toContain("UNKNOWN_PARENT")
  })

  it("detects Shop leaves with missing aspect profiles", () => {
    const sources = cloneSources()
    sources.shopTaxonomy.categories = sources.shopTaxonomy.categories.map((category) =>
      category.key === "smartphones"
        ? { ...category, aspectProfileKey: "MISSING_PROFILE" }
        : category
    )
    expect(issueCodes(sources)).toContain("SHOP_LEAF_PROFILE_MISSING")
  })

  it("detects duplicate Shop profile keys", () => {
    const sources = cloneSources()
    sources.shopWizard.profiles = [
      ...sources.shopWizard.profiles,
      { ...sources.shopWizard.profiles[0] },
    ]
    expect(issueCodes(sources)).toContain("DUPLICATE_PROFILE_KEY")
  })

  it("detects unknown model brand references", () => {
    const sources = cloneSources()
    sources.shopCatalog.models = sources.shopCatalog.models.map((model, index) =>
      index === 0 ? { ...model, brandId: "UNKNOWN_BRAND" } : model
    )
    expect(issueCodes(sources)).toContain("MODEL_BRAND_UNKNOWN")
  })

  it("detects invalid brand-domain brand references", () => {
    const sources = cloneSources()
    sources.shopCatalog.brandDomains = sources.shopCatalog.brandDomains.map((domain, index) =>
      index === 0
        ? { ...domain, brandIds: [...(domain.brandIds ?? []), "UNKNOWN_BRAND"] }
        : domain
    )
    expect(issueCodes(sources)).toContain("DOMAIN_BRAND_UNKNOWN")
  })

  it("detects invalid brand-domain model references", () => {
    const sources = cloneSources()
    sources.shopCatalog.brandDomains = sources.shopCatalog.brandDomains.map((domain, index) =>
      index === 0
        ? { ...domain, modelIds: [...(domain.modelIds ?? []), "UNKNOWN_MODEL"] }
        : domain
    )
    expect(issueCodes(sources)).toContain("DOMAIN_MODEL_UNKNOWN")
  })

  it("detects duplicate Service category keys", () => {
    const sources = cloneSources()
    sources.serviceTaxonomy.categories = [
      ...sources.serviceTaxonomy.categories,
      { ...sources.serviceTaxonomy.categories[0] },
    ]
    expect(issueCodes(sources)).toContain("DUPLICATE_CATEGORY_KEY")
  })

  it("detects missing Service parent references", () => {
    const sources = cloneSources()
    sources.serviceTaxonomy.categories = sources.serviceTaxonomy.categories.map(
      (category, index) =>
        index === 0 ? { ...category, parentKey: "missing-parent" } : category
    )
    expect(issueCodes(sources)).toContain("UNKNOWN_PARENT")
  })

  it("detects duplicate Service skill IDs", () => {
    const sources = cloneSources()
    sources.serviceTaxonomy.skills = [
      ...sources.serviceTaxonomy.skills,
      { ...sources.serviceTaxonomy.skills[0] },
    ]
    expect(issueCodes(sources)).toContain("DUPLICATE_SKILL_ID")
  })

  it("detects unknown skill-category references", () => {
    const sources = cloneSources()
    sources.serviceTaxonomy.skills = sources.serviceTaxonomy.skills.map((skill, index) =>
      index === 0
        ? { ...skill, categoryKeys: [...skill.categoryKeys, "unknown-category"] }
        : skill
    )
    expect(issueCodes(sources)).toContain("SKILL_CATEGORY_UNKNOWN")
  })

  it("detects Service leaves missing gig specifications", () => {
    const sources = cloneSources()
    const leafKey = sources.serviceTaxonomy.categories.find((item) => item.isLeaf)!.key
    const { [leafKey]: _removed, ...remaining } = sources.serviceGig.categorySpecs
    sources.serviceGig = { ...sources.serviceGig, categorySpecs: remaining }
    expect(issueCodes(sources)).toContain("SERVICE_GIG_SPEC_MISSING")
  })

  it("detects Service leaves missing brief specifications", () => {
    const sources = cloneSources()
    const leafKey = sources.serviceTaxonomy.categories.find((item) => item.isLeaf)!.key
    const { [leafKey]: _removed, ...remaining } = sources.serviceBrief.categoryBriefSpecs
    sources.serviceBrief = { ...sources.serviceBrief, categoryBriefSpecs: remaining }
    expect(issueCodes(sources)).toContain("SERVICE_BRIEF_SPEC_MISSING")
  })

  it("detects orphan gig specifications", () => {
    const sources = cloneSources()
    sources.serviceGig = {
      ...sources.serviceGig,
      categorySpecs: {
        ...sources.serviceGig.categorySpecs,
        "orphan.gig-spec": {
          pricingModeDefault: "packages",
          metadata: { required: [], optional: [] },
          featureRows: [],
          allowedExtras: [],
        },
      },
    }
    expect(issueCodes(sources)).toContain("ORPHAN_GIG_SPEC")
  })

  it("detects orphan brief specifications", () => {
    const sources = cloneSources()
    sources.serviceBrief = {
      ...sources.serviceBrief,
      categoryBriefSpecs: {
        ...sources.serviceBrief.categoryBriefSpecs,
        "orphan.brief-spec": [],
      },
    }
    expect(issueCodes(sources)).toContain("ORPHAN_BRIEF_SPEC")
  })

  it("detects unknown feature-row references", () => {
    const sources = cloneSources()
    const leafKey = "programming-tech.apis-integrations"
    const spec = sources.serviceGig.categorySpecs[leafKey]
    sources.serviceGig = {
      ...sources.serviceGig,
      categorySpecs: {
        ...sources.serviceGig.categorySpecs,
        [leafKey]: {
          ...spec,
          featureRows: [...spec.featureRows, "unknown-feature-row"],
        },
      },
    }
    expect(issueCodes(sources)).toContain("UNKNOWN_FEATURE_ROW")
  })

  it("detects unknown extra references", () => {
    const sources = cloneSources()
    const leafKey = "graphics-design.logo-design"
    const spec = sources.serviceGig.categorySpecs[leafKey]
    sources.serviceGig = {
      ...sources.serviceGig,
      categorySpecs: {
        ...sources.serviceGig.categorySpecs,
        [leafKey]: {
          ...spec,
          allowedExtras: [...spec.allowedExtras, "unknown-extra"],
        },
      },
    }
    expect(issueCodes(sources)).toContain("UNKNOWN_EXTRA")
  })

  it("keeps normalized API-integration feature key as tests-included", () => {
    const sources = cloneSources()
    const leafKey = "programming-tech.apis-integrations"
    const spec = sources.serviceGig.categorySpecs[leafKey]
    expect(spec.featureRows).toContain("tests-included")
    expect(spec.featureRows).not.toContain("testing-suite")
    expect(issueCodes(sources)).not.toContain("UNKNOWN_FEATURE_ROW")
  })
})
