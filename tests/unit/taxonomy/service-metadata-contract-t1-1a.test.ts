import { readFileSync } from "node:fs"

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
import { resolveServiceGigWizard, resolveServiceGigWizardForReviewInspection } from "@/lib/taxonomy/services"
import { getServicesReviewAvailabilityData } from "@/lib/taxonomy/data/services-review-data"
import { evaluateLaunchAvailability } from "@/lib/taxonomy/data/launch-availability-evaluation"
import {
  validateCandidateTaxonomyDataFromSources,
  type TaxonomyValidationSources,
} from "@/lib/taxonomy/validation"

type Writable<T> =
  T extends ReadonlyArray<infer Item>
    ? Writable<Item>[]
    : T extends object
      ? { -readonly [Key in keyof T]: Writable<T[Key]> }
      : T

const accessMode = "candidate-review" as const
const serviceLeaves = serviceTaxonomyData.categories.filter(
  (item) => item.isLeaf
)
const availabilityByCategoryKey = new Map(
  getServicesReviewAvailabilityData().entries.map((entry) => [
    entry.categoryKey,
    entry,
  ])
)
const selectableServiceLeaves = serviceLeaves.filter((leaf) => {
  const entry = availabilityByCategoryKey.get(leaf.key)
  return (
    entry !== undefined &&
    evaluateLaunchAvailability(entry, "new-gig").selectableForNewGig
  )
})
const resolveWizardSchema = resolveServiceGigWizardForReviewInspection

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

function issueCodes(
  sources: Writable<TaxonomyValidationSources>
): readonly string[] {
  return validateCandidateTaxonomyDataFromSources(sources).map(
    (issue) => issue.code
  )
}

function ancestorDefaultKeys(leafKey: string): readonly string[] {
  const byKey = new Map(
    serviceTaxonomyData.categories.map((item) => [item.key, item])
  )
  const chain: string[] = []
  const seen = new Set<string>()
  let current = byKey.get(leafKey)

  while (current) {
    if (seen.has(current.key)) {
      throw new Error(`Unexpected taxonomy cycle at ${current.key}`)
    }
    seen.add(current.key)
    chain.unshift(current.key)
    current = current.parentKey ? byKey.get(current.parentKey) : undefined
  }

  return chain.flatMap((key) => serviceGigData.categoryDefaultKeys[key] ?? [])
}

function currentDirectAndAugmentKeys(leafKey: string): readonly string[] {
  const spec = serviceGigData.categorySpecs[leafKey]
  if (!spec) throw new Error(`Missing test category spec ${leafKey}`)
  return [
    ...spec.metadata.required,
    ...spec.metadata.optional,
    ...(serviceGigData.subcategoryAugmentKeys[leafKey] ?? []),
  ]
}

function addPresetDefinition(
  sources: Writable<TaxonomyValidationSources>,
  key: string,
  definition: Readonly<Record<string, unknown>>
): void {
  sources.serviceGig.presetFieldDefinitions = {
    ...sources.serviceGig.presetFieldDefinitions,
    [key]: structuredClone(definition),
  }
}

describe("W2A T1.1A failing-first service metadata proof", () => {
  it("resolves every ancestor category default on all 68 selectable leaves", () => {
    expect(selectableServiceLeaves.length).toBeGreaterThan(0)
    expect(selectableServiceLeaves.length).toBeLessThanOrEqual(serviceLeaves.length)

    for (const leaf of selectableServiceLeaves) {
      const resolved = resolveServiceGigWizard(leaf.key, "en", accessMode)
      const resolvedKeys = new Set(
        resolved.metadataFields.map((field) => field.key)
      )
      expect(
        ancestorDefaultKeys(leaf.key).every((key) => resolvedKeys.has(key)),
        leaf.key
      ).toBe(true)
    }
  })

  it("preserves the independently audited correction counts", () => {
    let affectedLeaves = 0
    let restoredPlacements = 0
    let requiredPromotions = 0

    for (const leaf of serviceLeaves) {
      const currentKeys = new Set(currentDirectAndAugmentKeys(leaf.key))
      const missing = ancestorDefaultKeys(leaf.key).filter(
        (key) => !currentKeys.has(key)
      )
      if (missing.length > 0) affectedLeaves += 1
      restoredPlacements += missing.length

      const requiredness = new Map<string, boolean>()
      for (const key of ancestorDefaultKeys(leaf.key)) {
        if (!requiredness.has(key)) requiredness.set(key, false)
      }
      const spec = serviceGigData.categorySpecs[leaf.key]
      for (const key of spec.metadata.required) {
        if (requiredness.get(key) === false) requiredPromotions += 1
        requiredness.set(key, true)
      }
    }

    expect({ affectedLeaves, restoredPlacements, requiredPromotions }).toEqual({
      affectedLeaves: 41,
      restoredPlacements: 56,
      requiredPromotions: 7,
    })
  })

  it("adds music-audio.voice-over ancestor defaults", () => {
    const definition = resolveServiceGigWizard(
      "music-audio.voice-over",
      "en",
      accessMode
    )
    expect(definition.metadataFields.map((field) => field.key)).toEqual(
      expect.arrayContaining(["audio-role", "genre"])
    )
  })

  it("keeps audited direct requirements promoted", () => {
    for (const categoryKey of [
      "digital-marketing.seo",
      "digital-marketing.paid-ads",
      "digital-marketing.marketing-strategy",
      "digital-marketing.analytics-tracking",
    ]) {
      const field = resolveServiceGigWizard(
        categoryKey,
        "en",
        accessMode
      ).metadataFields.find((item) => item.key === "industry")
      expect(field?.required, categoryKey).toBe(true)
    }

    for (const categoryKey of [
      "video-animation.video-editing",
      "video-animation.short-form-reels",
      "video-animation.explainer-videos",
    ]) {
      const field = resolveServiceGigWizard(
        categoryKey,
        "en",
        accessMode
      ).metadataFields.find((item) => item.key === "aspect-ratio")
      expect(field?.required, categoryKey).toBe(true)
    }
  })

  it("canonicalizes resolution, aspect-ratio, and industry to one source", () => {
    for (const key of ["resolution", "aspect-ratio", "industry"]) {
      expect(Object.hasOwn(serviceGigData.metadataFields, key), key).toBe(true)
      expect(
        Object.hasOwn(serviceGigData.presetFieldDefinitions, key),
        key
      ).toBe(false)
    }
  })

  it("accepts a repeated canonical key across default, optional, and augment stages", () => {
    const categoryKey = "digital-marketing.social-media-marketing"
    const spec = serviceGigData.categorySpecs[categoryKey]
    expect(serviceGigData.categoryDefaultKeys["digital-marketing"]).toContain(
      "industry"
    )
    expect(spec.metadata.optional).toContain("industry")
    expect(serviceGigData.subcategoryAugmentKeys[categoryKey]).toContain(
      "industry"
    )

    const codes = issueCodes(cloneSources())
    expect(codes).not.toContain("METADATA_REQUIREMENT_CONFLICT")
    expect(codes).not.toContain("DUPLICATE_AUGMENT_KEY")
    const resolved = resolveServiceGigWizard(categoryKey, "en", accessMode)
    expect(
      resolved.metadataFields.filter((field) => field.key === "industry")
    ).toHaveLength(1)
  })

  it("detects conflicting duplicate definitions before they can be canonicalized", () => {
    for (const key of ["resolution", "aspect-ratio", "industry"]) {
      const sources = cloneSources()
      const definition = sources.serviceGig.metadataFields[key]
      addPresetDefinition(sources, key, {
        ...definition,
        type: key === "resolution" ? "text" : "single-select",
      })
      expect(issueCodes(sources)).toContain("METADATA_DEFINITION_TYPE_CONFLICT")
    }
  })

  it("does not allow a stable metadata key to vary by category", () => {
    const types = new Set<string>()
    for (const leaf of serviceLeaves) {
      const field = resolveWizardSchema(
        leaf.key,
        "en"
      ).metadataFields.find((item) => item.key === "resolution")
      if (field) types.add(field.type)
    }
    expect(types).toEqual(new Set(["multi-select"]))
  })

  it("normalizes metadata options and constraints without exposing raw records", () => {
    const field = resolveServiceGigWizard(
      "video-animation.video-editing",
      "en",
      accessMode
    ).metadataFields.find((item) => item.key === "resolution")

    expect(field).toMatchObject({
      key: "resolution",
      type: "multi-select",
      label: "Supported resolutions",
      labels: {
        en: "Supported resolutions",
        ar: "درجات الدقة المدعومة",
      },
      required: true,
      constraints: {
        maxSelections: 5,
        allowOtherText: true,
        otherTextMaxLen: 80,
      },
      translationReviewRequired: false,
    })
    expect(field?.options.map((option) => option.value)).toEqual([
      "1080p",
      "1440p",
      "2k",
      "4k",
      "other",
    ])
    expect(field).not.toHaveProperty("raw")
  })

  it("returns a normalized typed service type and fails closed for unknown values", () => {
    const definition = resolveServiceGigWizard(
      "graphics-design.ui-ux-design",
      "en",
      accessMode
    )
    expect(definition.serviceType).toMatchObject({
      required: true,
      groupKey: "dev-scope",
      allowedValues: ["landing-site", "web-app"],
    })
    expect(definition.serviceType).toHaveProperty("allowedValuesLocalized")

    const sources = cloneSources()
    sources.serviceGig = {
      ...sources.serviceGig,
      categorySpecs: {
        ...sources.serviceGig.categorySpecs,
        "graphics-design.ui-ux-design": {
          ...sources.serviceGig.categorySpecs["graphics-design.ui-ux-design"],
          serviceType: {
            required: true,
            groupKey: "dev-scope",
            allowedValues: ["unknown-service-type"],
          },
        },
      },
    }
    expect(issueCodes(sources)).toContain("UNKNOWN_SERVICE_TYPE_VALUE")
  })

  it("blocks unknown required service type groups and values", () => {
    const unknownGroup = cloneSources()
    const groupSpec =
      unknownGroup.serviceGig.categorySpecs["graphics-design.ui-ux-design"]
    unknownGroup.serviceGig = {
      ...unknownGroup.serviceGig,
      categorySpecs: {
        ...unknownGroup.serviceGig.categorySpecs,
        "graphics-design.ui-ux-design": {
          ...groupSpec,
          serviceType: {
            required: true,
            groupKey: "unknown-service-type-group",
          },
        },
      },
    }
    expect(
      validateCandidateTaxonomyDataFromSources(unknownGroup).find(
        (issue) => issue.code === "UNKNOWN_SERVICE_TYPE_GROUP"
      )
    ).toMatchObject({ severity: "error", blocking: true })

    const unknownValue = cloneSources()
    const valueSpec =
      unknownValue.serviceGig.categorySpecs["graphics-design.ui-ux-design"]
    unknownValue.serviceGig = {
      ...unknownValue.serviceGig,
      categorySpecs: {
        ...unknownValue.serviceGig.categorySpecs,
        "graphics-design.ui-ux-design": {
          ...valueSpec,
          serviceType: {
            required: true,
            groupKey: "dev-scope",
            allowedValues: ["unknown-service-type-value"],
          },
        },
      },
    }
    expect(
      validateCandidateTaxonomyDataFromSources(unknownValue).find(
        (issue) => issue.code === "UNKNOWN_SERVICE_TYPE_VALUE"
      )
    ).toMatchObject({ severity: "error", blocking: true })
  })

  it("rejects unknown category-default metadata keys", () => {
    const sources = cloneSources()
    sources.serviceGig.categoryDefaultKeys = {
      ...sources.serviceGig.categoryDefaultKeys,
      "graphics-design": [
        ...sources.serviceGig.categoryDefaultKeys["graphics-design"],
        "unknown-default-key",
      ],
    }
    expect(issueCodes(sources)).toContain(
      "UNKNOWN_CATEGORY_DEFAULT_METADATA_KEY"
    )
  })

  it("classifies publication-blocking metadata issues explicitly", () => {
    const sources = cloneSources()
    sources.serviceGig.categoryDefaultKeys = {
      ...sources.serviceGig.categoryDefaultKeys,
      "graphics-design": [
        ...sources.serviceGig.categoryDefaultKeys["graphics-design"],
        "unknown-default-key",
      ],
    }
    const issue = validateCandidateTaxonomyDataFromSources(sources).find(
      (item) => item.code === "UNKNOWN_CATEGORY_DEFAULT_METADATA_KEY"
    )
    expect(issue).toMatchObject({ severity: "error", blocking: true })
  })

  it("rejects invalid category-default targets", () => {
    const sources = cloneSources()
    sources.serviceGig.categoryDefaultKeys = {
      ...sources.serviceGig.categoryDefaultKeys,
      "unknown-category": ["industry"],
    }
    expect(issueCodes(sources)).toContain("INVALID_CATEGORY_DEFAULT_TARGET")
  })

  it("rejects duplicate category-default keys", () => {
    const sources = cloneSources()
    const defaults = sources.serviceGig.categoryDefaultKeys["graphics-design"]
    sources.serviceGig.categoryDefaultKeys = {
      ...sources.serviceGig.categoryDefaultKeys,
      "graphics-design": [...defaults, defaults[0]],
    }
    expect(issueCodes(sources)).toContain("DUPLICATE_CATEGORY_DEFAULT_KEY")
  })

  it("rejects unknown and duplicate direct metadata keys", () => {
    const unknown = cloneSources()
    const unknownSpec =
      unknown.serviceGig.categorySpecs["graphics-design.logo-design"]
    unknown.serviceGig = {
      ...unknown.serviceGig,
      categorySpecs: {
        ...unknown.serviceGig.categorySpecs,
        "graphics-design.logo-design": {
          ...unknownSpec,
          metadata: {
            ...unknownSpec.metadata,
            required: [...unknownSpec.metadata.required, "unknown-direct-key"],
          },
        },
      },
    }
    expect(issueCodes(unknown)).toContain("UNKNOWN_DIRECT_METADATA_KEY")

    const duplicate = cloneSources()
    const duplicateSpec =
      duplicate.serviceGig.categorySpecs["graphics-design.logo-design"]
    duplicate.serviceGig = {
      ...duplicate.serviceGig,
      categorySpecs: {
        ...duplicate.serviceGig.categorySpecs,
        "graphics-design.logo-design": {
          ...duplicateSpec,
          metadata: {
            ...duplicateSpec.metadata,
            required: [
              ...duplicateSpec.metadata.required,
              duplicateSpec.metadata.required[0],
            ],
          },
        },
      },
    }
    expect(issueCodes(duplicate)).toContain("DUPLICATE_DIRECT_METADATA_KEY")
  })

  it("rejects a key listed in both direct required and optional", () => {
    const sources = cloneSources()
    const spec = sources.serviceGig.categorySpecs["graphics-design.logo-design"]
    sources.serviceGig = {
      ...sources.serviceGig,
      categorySpecs: {
        ...sources.serviceGig.categorySpecs,
        "graphics-design.logo-design": {
          ...spec,
          metadata: {
            ...spec.metadata,
            optional: [...spec.metadata.optional, spec.metadata.required[0]],
          },
        },
      },
    }
    expect(issueCodes(sources)).toContain("METADATA_REQUIREMENT_CONFLICT")
  })

  it("retains executable augmentation validation", () => {
    const unknownKey = cloneSources()
    unknownKey.serviceGig.subcategoryAugmentKeys = {
      ...unknownKey.serviceGig.subcategoryAugmentKeys,
      "graphics-design.logo-design": [
        ...unknownKey.serviceGig.subcategoryAugmentKeys[
          "graphics-design.logo-design"
        ],
        "unknown-augment-key",
      ],
    }
    expect(issueCodes(unknownKey)).toContain("UNKNOWN_AUGMENT_METADATA_KEY")

    const unknownTarget = cloneSources()
    unknownTarget.serviceGig.subcategoryAugmentKeys = {
      ...unknownTarget.serviceGig.subcategoryAugmentKeys,
      "unknown.augment-target": ["industry"],
    }
    expect(issueCodes(unknownTarget)).toContain("UNKNOWN_AUGMENT_CATEGORY")

    const duplicate = cloneSources()
    const augmentKeys =
      duplicate.serviceGig.subcategoryAugmentKeys["graphics-design.logo-design"]
    duplicate.serviceGig.subcategoryAugmentKeys = {
      ...duplicate.serviceGig.subcategoryAugmentKeys,
      "graphics-design.logo-design": [...augmentKeys, augmentKeys[0]],
    }
    expect(issueCodes(duplicate)).toContain("DUPLICATE_AUGMENT_KEY")
  })

  it("reports typed source-definition conflicts and identical duplicates", () => {
    const identical = cloneSources()
    addPresetDefinition(
      identical,
      "industry",
      identical.serviceGig.metadataFields.industry
    )
    expect(issueCodes(identical)).toContain(
      "METADATA_DEFINITION_DUPLICATE_IDENTICAL"
    )

    const optionSource = cloneSources()
    addPresetDefinition(optionSource, "industry", {
      ...optionSource.serviceGig.metadataFields.industry,
      optionsKey: "different-option-source",
    })
    expect(issueCodes(optionSource)).toContain(
      "METADATA_DEFINITION_OPTION_SOURCE_CONFLICT"
    )

    const optionValue = cloneSources()
    const optionValueDefinition = optionValue.serviceGig.metadataFields.industry
    addPresetDefinition(optionValue, "industry", {
      ...optionValueDefinition,
      localizedOptions: [
        ...(Array.isArray(optionValueDefinition.localizedOptions)
          ? optionValueDefinition.localizedOptions
          : []),
        { value: "conflicting", labels: { en: "Conflicting", ar: "متعارض" } },
      ],
    })
    expect(issueCodes(optionValue)).toContain(
      "METADATA_DEFINITION_OPTION_VALUE_CONFLICT"
    )

    const constraint = cloneSources()
    addPresetDefinition(constraint, "industry", {
      ...constraint.serviceGig.metadataFields.industry,
      constraints: { maxSelections: 1 },
    })
    expect(issueCodes(constraint)).toContain(
      "METADATA_DEFINITION_CONSTRAINT_CONFLICT"
    )

    const localization = cloneSources()
    addPresetDefinition(localization, "industry", {
      ...localization.serviceGig.metadataFields.industry,
      labels: { en: "Conflicting industry", ar: "قطاع متعارض" },
    })
    expect(issueCodes(localization)).toContain(
      "METADATA_DEFINITION_LOCALIZATION_CONFLICT"
    )
  })

  it("supersedes the ineffective augment conflict guarantee", () => {
    expect(readFileSync("lib/taxonomy/validation.ts", "utf8")).not.toContain(
      "CONFLICTING_AUGMENT_METADATA"
    )
  })

  it("keeps EN and AR metadata key sequences identical for every leaf", () => {
    for (const leaf of serviceLeaves) {
      const en = resolveWizardSchema(leaf.key, "en")
      const ar = resolveWizardSchema(leaf.key, "ar")
      expect(
        ar.metadataFields.map((field) => field.key),
        leaf.key
      ).toEqual(en.metadataFields.map((field) => field.key))
    }
  })

  it("keeps candidate roots deeply frozen and locale calls isolated", () => {
    expect(Object.isFrozen(serviceGigData)).toBe(true)
    expect(Object.isFrozen(serviceGigData.categoryDefaultKeys)).toBe(true)
    expect(Object.isFrozen(serviceGigData.metadataFields)).toBe(true)

    const en = resolveServiceGigWizard(
      "music-audio.voice-over",
      "en",
      accessMode
    )
    const ar = resolveServiceGigWizard(
      "music-audio.voice-over",
      "ar",
      accessMode
    )
    expect(en.metadataFields.map((field) => field.key)).toEqual(
      ar.metadataFields.map((field) => field.key)
    )
    expect(
      en.metadataFields.find((field) => field.key === "language")?.label
    ).not.toBe(
      ar.metadataFields.find((field) => field.key === "language")?.label
    )
  })
})
