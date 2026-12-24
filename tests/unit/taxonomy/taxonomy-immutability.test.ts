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
import * as taxonomyIndex from "@/lib/taxonomy/index"
import {
  resolveServiceBrief,
  resolveServiceGigWizard,
} from "@/lib/taxonomy/services"
import { resolveShopListingWizard } from "@/lib/taxonomy/shop"

function expectFrozenMutationBlocked(mutate: () => void): void {
  try {
    mutate()
    expect.fail("Expected mutation to throw on frozen candidate data")
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError)
    expect((error as TypeError).message).toMatch(
      /read only|Cannot assign|Cannot add|Cannot delete/i
    )
  }
}

describe("candidate taxonomy runtime immutability", () => {
  it("freezes all imported candidate singleton roots", () => {
    expect(Object.isFrozen(shopTaxonomyData)).toBe(true)
    expect(Object.isFrozen(shopWizardData)).toBe(true)
    expect(Object.isFrozen(shopCatalogData)).toBe(true)
    expect(Object.isFrozen(serviceTaxonomyData)).toBe(true)
    expect(Object.isFrozen(serviceGigData)).toBe(true)
    expect(Object.isFrozen(serviceBriefData)).toBe(true)
  })

  it("freezes nested Shop wizard profile bindings and options", () => {
    const profile = shopWizardData.profiles.find(
      (item) => item.key === "P_MOBILE_DEVICE"
    )
    expect(profile).toBeDefined()
    expect(Object.isFrozen(profile)).toBe(true)
    expect(Object.isFrozen(profile!.bindings)).toBe(true)
    const binding = profile!.bindings.find((item) => item.key === "condition")
    expect(binding).toBeDefined()
    expect(Object.isFrozen(binding)).toBe(true)
    expect(Object.isFrozen(binding!.constraints)).toBe(true)
    expect(Object.isFrozen(binding!.options)).toBe(true)
    expect(Object.isFrozen(binding!.options[0])).toBe(true)
    expect(Object.isFrozen(binding!.options[0].labels)).toBe(true)
  })

  it("blocks Shop resolver output from mutating shared singleton constraints and option labels", () => {
    const definition = resolveShopListingWizard(
      "smartphones",
      "en",
      "candidate-review"
    )
    const field = definition.sections
      .flatMap((section) => section.fields)
      .find((item) => item.key === "condition")
    expect(field).toBeDefined()

    expectFrozenMutationBlocked(() => {
      ;(field!.constraints as Record<string, unknown>).injected = "MUTATED"
    })
    expectFrozenMutationBlocked(() => {
      ;(field!.options[0].labels as { en: string }).en = "CORRUPTED"
    })

    const profile = shopWizardData.profiles.find(
      (item) => item.key === "P_MOBILE_DEVICE"
    )
    const rawBinding = profile!.bindings.find(
      (item) => item.key === "condition"
    )
    expect(rawBinding!.constraints).toEqual({})
    expect(rawBinding!.options[0].labels.en).not.toBe("CORRUPTED")

    const later = resolveShopListingWizard(
      "smartphones",
      "en",
      "candidate-review"
    )
    const laterField = later.sections
      .flatMap((section) => section.fields)
      .find((item) => item.key === "condition")
    expect(laterField!.constraints).toEqual({})
    expect(laterField!.optionsLocalized[0].label).toBe(
      definition.sections
        .flatMap((section) => section.fields)
        .find((item) => item.key === "condition")!.optionsLocalized[0].label
    )
  })

  it("blocks Services resolver output from mutating shared metadata, features, extras, and brief fields", () => {
    const gig = resolveServiceGigWizard(
      "graphics-design.logo-design",
      "en",
      "candidate-review"
    )
    const metadata = gig.metadataFields.find(
      (item) => item.key === "logo-style"
    )
    expect(metadata).toBeDefined()
    expectFrozenMutationBlocked(() => {
      ;(metadata!.constraints as Record<string, unknown>).injected = "MUTATED"
    })

    const feature = gig.featureRows[0]
    expect(feature).toBeDefined()

    const extra = gig.allowedExtras[0]
    expectFrozenMutationBlocked(() => {
      ;(extra as { label: string }).label = "MUTATED"
    })

    const brief = resolveServiceBrief(
      "graphics-design.logo-design",
      "ar",
      "candidate-review"
    )
    const briefField = brief.fields[0]
    expectFrozenMutationBlocked(() => {
      ;(briefField as { label: string }).label = "MUTATED"
    })

    const laterGig = resolveServiceGigWizard(
      "graphics-design.logo-design",
      "en",
      "candidate-review"
    )
    expect(laterGig.metadataFields[0].label).toBe(gig.metadataFields[0].label)
    expect(laterGig.featureRows[0].label).toBe(gig.featureRows[0].label)
  })

  it("prevents English and Arabic resolver calls from contaminating one another", () => {
    const en = resolveShopListingWizard(
      "sofas-seating",
      "en",
      "candidate-review"
    )
    const ar = resolveShopListingWizard(
      "sofas-seating",
      "ar",
      "candidate-review"
    )
    expect(en.category.label).not.toBe(ar.category.label)
    expect(en.category.key).toBe(ar.category.key)

    const enBrief = resolveServiceBrief(
      "graphics-design.logo-design",
      "en",
      "candidate-review"
    )
    const arBrief = resolveServiceBrief(
      "graphics-design.logo-design",
      "ar",
      "candidate-review"
    )
    expect(enBrief.fields[0].label).not.toBe("")
    expect(arBrief.reviewWarnings.length).toBeGreaterThan(0)
  })

  it("does not export raw candidate data through the public taxonomy barrel", () => {
    expect("shopTaxonomyData" in taxonomyIndex).toBe(false)
    expect("shopWizardData" in taxonomyIndex).toBe(false)
    expect("shopCatalogData" in taxonomyIndex).toBe(false)
    expect("serviceTaxonomyData" in taxonomyIndex).toBe(false)
    expect("serviceGigData" in taxonomyIndex).toBe(false)
    expect("serviceBriefData" in taxonomyIndex).toBe(false)
  })
})
