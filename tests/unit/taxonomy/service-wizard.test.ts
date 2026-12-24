import { describe, expect, it } from "vitest"

import {
  resolveServiceBrief,
  resolveServiceGigWizard,
  searchServiceSkills,
} from "@/lib/taxonomy/services"

describe("Services wizard and skill resolvers", () => {
  it("resolves the complete logo-design gig contract", () => {
    const definition = resolveServiceGigWizard(
      "graphics-design.logo-design",
      "en",
      "candidate-review"
    )

    expect(definition.breadcrumb.map((item) => item.key)).toEqual([
      "graphics-design",
      "graphics-design.logo-design",
    ])
    expect(definition.pricingModeDefault).toBe("packages")
    expect(definition.metadataFields.map((item) => item.key)).toEqual(
      expect.arrayContaining(["logo-style", "logo-type", "file-formats"])
    )
    expect(definition.featureRows.length).toBeGreaterThan(0)
    expect(definition.allowedExtras.length).toBeGreaterThan(0)
  })

  it("exposes explicit Arabic brief translation debt rather than pretending it is localized", () => {
    const definition = resolveServiceBrief(
      "graphics-design.logo-design",
      "ar",
      "candidate-review"
    )
    expect(definition.fields.length).toBeGreaterThan(10)
    expect(definition.reviewWarnings).toContain(
      "Arabic brief labels and help remain owner/editorial-review pending before public release."
    )
  })

  it("searches the curated 700-skill dictionary with category filtering", () => {
    const results = searchServiceSkills("logo", "en", {
      categoryKey: "graphics-design.logo-design",
      accessMode: "candidate-review",
    })
    expect(results.length).toBeGreaterThan(0)
    expect(results.some((item) => /logo/i.test(item.label))).toBe(true)
    expect(
      results.every((item) =>
        item.categoryKeys.some((key) =>
          ["graphics-design", "graphics-design.logo-design"].includes(key)
        )
      )
    ).toBe(true)
  })
})
