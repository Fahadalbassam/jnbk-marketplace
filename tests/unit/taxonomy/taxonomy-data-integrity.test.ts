import { describe, expect, it } from "vitest"

import { assertReleaseAvailable } from "@/lib/taxonomy/access"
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
import { validateCandidateTaxonomyData } from "@/lib/taxonomy/validation"

describe("candidate taxonomy data integrity", () => {
  it("retains the audited Shop core counts", () => {
    expect(shopTaxonomyData.categories).toHaveLength(134)
    expect(shopTaxonomyData.categories.filter((item) => item.isLeaf)).toHaveLength(101)
    expect(shopWizardData.profiles).toHaveLength(37)
    expect(shopWizardData.attributeDefinitions).toHaveLength(111)
    expect(
      shopWizardData.profiles.reduce(
        (total, profile) => total + profile.bindings.length,
        0
      )
    ).toBe(272)
    expect(shopCatalogData.brands).toHaveLength(127)
    expect(shopCatalogData.models).toHaveLength(56)
    expect(shopCatalogData.brandDomains).toHaveLength(24)
  })

  it("retains complete Services taxonomy and wizard coverage", () => {
    expect(serviceTaxonomyData.categories).toHaveLength(78)
    expect(serviceTaxonomyData.categories.filter((item) => item.isLeaf)).toHaveLength(68)
    expect(serviceTaxonomyData.skills).toHaveLength(700)
    expect(Object.keys(serviceGigData.metadataFields)).toHaveLength(59)
    expect(Object.keys(serviceGigData.featureRows)).toHaveLength(46)
    expect(Object.keys(serviceGigData.extras)).toHaveLength(48)
    expect(serviceGigData.serviceTypeGroups).toHaveLength(8)
    expect(Object.keys(serviceGigData.categorySpecs)).toHaveLength(68)
    expect(Object.keys(serviceBriefData.categoryBriefSpecs)).toHaveLength(68)
  })

  it("blocks candidate-review access in a production runtime", () => {
    expect(() =>
      assertReleaseAvailable(
        shopTaxonomyData.release,
        "candidate-review",
        "production"
      )
    ).toThrow(/unavailable/)
  })

  it("has no hard reference or tree integrity errors", () => {
    expect(validateCandidateTaxonomyData()).toEqual([])
  })
})
