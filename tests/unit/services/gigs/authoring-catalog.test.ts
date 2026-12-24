import { describe, expect, it } from "vitest"

import {
  listServiceAuthoringCategories,
  resolveServiceAuthoringCatalog,
  resolveServiceAuthoringCategorySpec,
} from "@/lib/services/gigs/authoring-catalog"
import { resolveServiceFeatureOptionLabel } from "@/lib/services/gigs/authoring-feature-option-labels"
import { resolvePrivateServiceDraftPublishedReleaseRefs } from "@/lib/services/gigs/private-draft-runtime"
import { resolveServiceGigRelease } from "@/lib/taxonomy/data/service-gig-release-registry"

const releaseRefs = resolvePrivateServiceDraftPublishedReleaseRefs()
const taxonomyId = releaseRefs.taxonomy.id
const gigSchemaId = releaseRefs.gigSchema.id

/** Governance fields that must never reach a browser payload. */
const FORBIDDEN_PROJECTION_KEYS = [
  "provenance",
  "sourceAuthorityIds",
  "contributingLeafKeys",
  "labelSource",
  "labelKey",
  "translationReviewRequired",
  "launchGate",
  "nativeReviewRequired",
  "source",
  "status",
]

function collectKeys(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const entry of value) collectKeys(entry, into)
    return
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, nested] of Object.entries(value)) {
      into.add(key)
      collectKeys(nested, into)
    }
  }
}

describe("service authoring catalog", () => {
  it("lists every published selectable leaf with a localized label", () => {
    const english = listServiceAuthoringCategories(taxonomyId, "en")
    const arabic = listServiceAuthoringCategories(taxonomyId, "ar")

    expect(english.length).toBe(136)
    expect(arabic.length).toBe(136)
    expect(new Set(english.map((entry) => entry.key)).size).toBe(136)

    for (const entry of english) {
      expect(entry.label.trim()).not.toBe("")
      expect(entry.label).not.toBe(entry.key)
      expect(entry.groupLabel.trim()).not.toBe("")
    }

    const englishByKey = new Map(english.map((entry) => [entry.key, entry]))
    for (const entry of arabic) {
      expect(entry.label).not.toBe(englishByKey.get(entry.key)?.label)
    }
  })

  it("groups leaves under their root domain, not their intermediate group", () => {
    const english = listServiceAuthoringCategories(taxonomyId, "en")
    const groups = new Set(english.map((entry) => entry.groupLabel))
    expect(groups.size).toBe(14)
  })

  it("resolves a package-mode category spec from published truth", () => {
    const spec = resolveServiceAuthoringCategorySpec(
      taxonomyId,
      gigSchemaId,
      "graphics-design.logo-design",
      "en"
    )

    expect(spec).not.toBeNull()
    expect(spec?.pricingModeDefault).toBe("packages")
    expect(spec?.categoryLabel).toBe("Logo Design")
    expect(spec?.featureRows.map((row) => row.key)).toEqual([
      "concepts-included",
      "source-files",
      "print-ready",
      "assets-count",
    ])
    expect(spec?.extras.map((extra) => extra.key)).toContain(
      "extra-fast-delivery"
    )
    for (const extra of spec?.extras ?? []) {
      expect(extra.label.trim()).not.toBe("")
    }
  })

  it("orders required metadata before optional metadata", () => {
    const spec = resolveServiceAuthoringCategorySpec(
      taxonomyId,
      gigSchemaId,
      "graphics-design.logo-design",
      "en"
    )
    const flags = (spec?.metadata ?? []).map((entry) => entry.required)
    expect(flags.filter(Boolean).length).toBeGreaterThan(0)
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)))
  })

  it("maps every projected definition onto a storable value kind", () => {
    const storableMetadata = new Set([
      "text",
      "integer",
      "boolean",
      "single",
      "multi",
    ])
    const storableFeature = new Set(["integer", "boolean", "single", "multi"])

    for (const category of listServiceAuthoringCategories(taxonomyId, "en")) {
      const spec = resolveServiceAuthoringCategorySpec(
        taxonomyId,
        gigSchemaId,
        category.key,
        "en"
      )
      expect(spec).not.toBeNull()
      for (const definition of spec?.metadata ?? []) {
        expect(storableMetadata.has(definition.valueKind)).toBe(true)
        if (
          definition.valueKind === "single" ||
          definition.valueKind === "multi"
        ) {
          expect(definition.options.length).toBeGreaterThan(0)
        }
      }
      for (const row of spec?.featureRows ?? []) {
        expect(storableFeature.has(row.valueKind)).toBe(true)
        if (row.valueKind === "single" || row.valueKind === "multi") {
          expect(row.options.length).toBeGreaterThan(0)
        }
      }
    }
  })

  it("publishes only the three supported pricing modes", () => {
    const modes = new Set<string>()
    for (const category of listServiceAuthoringCategories(taxonomyId, "en")) {
      const spec = resolveServiceAuthoringCategorySpec(
        taxonomyId,
        gigSchemaId,
        category.key,
        "en"
      )
      if (spec) modes.add(spec.pricingModeDefault)
    }
    expect([...modes].sort()).toEqual(["fixed", "fixed-unit", "packages"])
  })

  it("scopes skills to the selected category", () => {
    const spec = resolveServiceAuthoringCategorySpec(
      taxonomyId,
      gigSchemaId,
      "video-animation.2d-animation",
      "en"
    )
    expect(spec?.skills.length).toBeGreaterThan(0)
    for (const skill of spec?.skills ?? []) {
      expect(skill.value.startsWith("skill.")).toBe(true)
      expect(skill.label.trim()).not.toBe("")
    }
  })

  it("never projects governance provenance into the client payload", () => {
    const catalog = resolveServiceAuthoringCatalog({
      taxonomyReleaseId: taxonomyId,
      gigSchemaReleaseId: gigSchemaId,
      categoryKey: "graphics-design.logo-design",
      locale: "en",
    })
    const keys = new Set<string>()
    collectKeys(catalog, keys)
    for (const forbidden of FORBIDDEN_PROJECTION_KEYS) {
      expect(keys.has(forbidden)).toBe(false)
    }
  })

  it("returns a null spec for a non-selectable or unknown category", () => {
    expect(
      resolveServiceAuthoringCategorySpec(
        taxonomyId,
        gigSchemaId,
        "graphics-design",
        "en"
      )
    ).toBeNull()
    expect(
      resolveServiceAuthoringCategorySpec(
        taxonomyId,
        gigSchemaId,
        "not-a-real-category",
        "en"
      )
    ).toBeNull()
  })

  it("builds a catalog with a null spec when the draft has no category", () => {
    const catalog = resolveServiceAuthoringCatalog({
      taxonomyReleaseId: taxonomyId,
      gigSchemaReleaseId: gigSchemaId,
      categoryKey: null,
      locale: "ar",
    })
    expect(catalog.locale).toBe("ar")
    expect(catalog.category).toBeNull()
    expect(catalog.categories.length).toBe(136)
  })

  it("labels every published select-type feature-row option", () => {
    const gigSchema = resolveServiceGigRelease(gigSchemaId)
    const unlabelled: string[] = []

    for (const [rowKey, definition] of Object.entries(
      gigSchema.data.featureRows
    )) {
      const type = definition.type
      if (type !== "single-select" && type !== "multi-select") continue
      const options = definition.options
      expect(Array.isArray(options)).toBe(true)
      for (const option of options as readonly string[]) {
        for (const locale of ["en", "ar"] as const) {
          if (
            resolveServiceFeatureOptionLabel(rowKey, option, locale) === null
          ) {
            unlabelled.push(`${rowKey}.${option}.${locale}`)
          }
        }
      }
    }

    expect(unlabelled).toEqual([])
  })

  it("keeps every select-type feature row in the projected catalog", () => {
    const spec = resolveServiceAuthoringCategorySpec(
      taxonomyId,
      gigSchemaId,
      "digital-marketing.seo",
      "ar"
    )
    const rowKeys = (spec?.featureRows ?? []).map((row) => row.key)
    expect(rowKeys).toContain("deliverable-format")
    expect(rowKeys).toContain("depth-level")

    const depth = spec?.featureRows.find((row) => row.key === "depth-level")
    expect(depth?.valueKind).toBe("single")
    expect(depth?.options.map((option) => option.value)).toEqual([
      "basic",
      "standard",
      "deep",
    ])
    for (const option of depth?.options ?? []) {
      expect(option.label).not.toBe(option.value)
    }
  })

  it("rejects a release identifier that is not published", () => {
    expect(() =>
      listServiceAuthoringCategories(
        "service-taxonomy-vnext-structure-candidate-2026-08-17",
        "en"
      )
    ).toThrow()
  })
})
