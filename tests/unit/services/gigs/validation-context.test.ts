import { describe, expect, it } from "vitest"

import { validateGovernedServiceMediaReferences } from "@/lib/domain/services/gigs/media-validation"
import { validateAndNormalizeServiceGigContent } from "@/lib/domain/services/gigs/content-validation"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import { validateAndNormalizeMetadata } from "@/lib/domain/services/gigs/metadata-validation"
import {
  validateBuyerRequirementTemplate,
  validateCategoryAndSkills,
  validateServiceType,
} from "@/lib/domain/services/gigs/selection-validation"
import { createResolvedServiceGigValidationContext } from "@/lib/domain/services/gigs/validation-context"
import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import { reviewServiceTaxonomyData as serviceTaxonomyData } from "@/tests/unit/taxonomy/services-review-fixtures"
import { resolveServiceGigRelease } from "@/lib/taxonomy/data/service-gig-release-registry"
import {
  createTestContactPolicy,
  createTestPricingPolicy,
  createTestValidationContext,
  createValidDraftContent,
} from "@/tests/unit/services/gigs/test-fixtures"

describe("data-only deep immutability", () => {
  it("rejects prototype keys and accessors without invoking them", () => {
    expect(() =>
      cloneAndDeepFreeze(JSON.parse('{"__proto__":{"polluted":true}}'))
    ).toThrow(/prototype/i)

    let calls = 0
    const accessor: Record<string, unknown> = {}
    Object.defineProperty(accessor, "value", {
      enumerable: true,
      get: () => {
        calls += 1
        return "unsafe"
      },
    })
    expect(() => cloneAndDeepFreeze(accessor)).toThrow(/accessor/i)
    expect(calls).toBe(0)
  })
})

describe("resolved Service Gig validation context", () => {
  it("is deeply immutable, bounded, and independent from caller mutation", () => {
    const base = createTestValidationContext()
    const source = {
      ...base,
      skills: base.skills.map((skill) => ({
        ...skill,
        categoryKeys: [...skill.categoryKeys],
      })),
      metadataDefinitions: base.metadataDefinitions.map((definition) => ({
        ...definition,
        options: [...definition.options],
        constraints: { ...definition.constraints },
      })),
    }
    const context = createResolvedServiceGigValidationContext(source)
    source.skills[0].categoryKeys[0] = "shop.electronics"
    source.metadataDefinitions[0].options.push("attacker-option")

    expect(context.skills[0].categoryKeys).toEqual([
      "programming-tech.website-development",
    ])
    expect(context.metadataDefinitions[0].options).toEqual([])
    expect(Object.isFrozen(context)).toBe(true)
    expect(Object.isFrozen(context.metadataDefinitions)).toBe(true)
    expect(Object.isFrozen(context.metadataDefinitions[0].constraints)).toBe(
      true
    )
    expect(context).not.toHaveProperty("candidateBundle")
    expect(context).not.toHaveProperty("rawTaxonomy")
  })

  it("rejects duplicate bounded definitions and release-slot mismatches", () => {
    const base = createTestValidationContext()
    expect(() =>
      createResolvedServiceGigValidationContext({
        ...base,
        metadataDefinitions: [
          base.metadataDefinitions[0],
          base.metadataDefinitions[0],
        ],
      })
    ).toThrow(/duplicate metadata/i)
    expect(() =>
      createResolvedServiceGigValidationContext({
        ...base,
        taxonomyRelease: {
          ...base.taxonomyRelease,
          kind: "service-gig-schema",
        },
      })
    ).toThrow(/release kind/i)
    expect(() =>
      resolveServiceGigRelease("service-gig-schema-unknown")
    ).toThrow(/unknown service gig schema release/i)

    const injected = { ...base, candidateBundle: { raw: true } }
    expect(() => createResolvedServiceGigValidationContext(injected)).toThrow(
      /unsupported field/i
    )

    expect(() =>
      createResolvedServiceGigValidationContext({
        ...base,
        metadataDefinitions: base.metadataDefinitions.map(
          (definition, index) =>
            index === 1
              ? { ...definition, constraints: { min: 10.5 } }
              : definition
        ),
      })
    ).toThrow(/safe integer/i)
  })

  it("uses the existing taxonomy access boundary to reject candidates in production", () => {
    expect(() =>
      assertReleaseAvailable(
        serviceTaxonomyData.release,
        "candidate-review",
        "production"
      )
    ).toThrow(/unavailable/i)
    expect(Object.isFrozen(serviceTaxonomyData)).toBe(true)
    expect(Object.isFrozen(serviceTaxonomyData.categories)).toBe(true)

    const candidateContext = createTestValidationContext({
      environment: "production",
      releaseAccess: "published-only",
      taxonomyRelease: {
        ...createTestValidationContext().taxonomyRelease,
        status: "candidate",
      },
    })
    const validation = validateAndNormalizeServiceGigContent(
      createValidDraftContent(),
      candidateContext,
      {
        pricingPolicy: createTestPricingPolicy({
          compatibleEnvironments: ["production"],
        }),
        contactPolicy: createTestContactPolicy({ approval: "approved" }),
      }
    )
    expect(validation).toMatchObject({
      ok: false,
      issues: [{ code: "RELEASE_NOT_AUTHORIZED" }],
    })
  })

  it("keeps display labels outside identity validation", () => {
    const base = createTestValidationContext()
    const project = (label: string) =>
      createResolvedServiceGigValidationContext({
        ...base,
        skills: base.skills.map((skill) => {
          const labeled = { ...skill, displayLabel: label }
          return {
            id: labeled.id,
            active: labeled.active,
            categoryKeys: labeled.categoryKeys,
          }
        }),
      })
    expect(
      validateCategoryAndSkills(
        "programming-tech.website-development",
        ["web-development"],
        project("Website Development")
      )
    ).toEqual(
      validateCategoryAndSkills(
        "programming-tech.website-development",
        ["web-development"],
        project("تطوير المواقع")
      )
    )
  })
})

describe("category, skill, metadata, Service type, and Brief validation", () => {
  const context = createTestValidationContext()
  const content = createValidDraftContent()

  it("accepts stable IDs and deterministically orders non-semantic selections", () => {
    expect(
      validateCategoryAndSkills(
        content.categoryKey,
        ["web-development", "api-integration"],
        context
      )
    ).toMatchObject({
      ok: true,
      value: {
        categoryKey: "programming-tech.website-development",
        selectedSkillIds: ["api-integration", "web-development"],
      },
    })
  })

  it.each([
    [null, ["web-development"], "CATEGORY_REQUIRED"],
    ["shop.electronics", ["web-development"], "CATEGORY_MISMATCH"],
    [
      "programming-tech.website-development",
      ["Website Development"],
      "SKILL_INVALID",
    ],
    [
      "programming-tech.website-development",
      ["web-development", "web-development"],
      "SKILL_DUPLICATE",
    ],
  ] as const)(
    "rejects category/skill adversary %#",
    (category, skills, code) => {
      const result = validateCategoryAndSkills(category, skills, context)
      expect(result.ok).toBe(false)
      if (!result.ok)
        expect(result.issues.map((entry) => entry.code)).toContain(code)
    }
  )

  it("validates metadata requiredness, types, constraints, exact options, other values, and hidden keys", () => {
    expect(
      validateAndNormalizeMetadata(
        content.metadataValues,
        context.metadataDefinitions
      ).ok
    ).toBe(true)
    const adversaries = [
      [
        { ...content.metadataValues, unknown: { kind: "text", value: "x" } },
        "METADATA_UNKNOWN",
      ],
      [
        {
          ...content.metadataValues,
          "internal-risk": { kind: "boolean", value: true },
        },
        "METADATA_HIDDEN",
      ],
      [
        {
          ...content.metadataValues,
          "experience-years": { kind: "integer", value: "0" },
        },
        "METADATA_CONSTRAINT_INVALID",
      ],
      [
        {
          ...content.metadataValues,
          "experience-years": { kind: "integer", value: "-0" },
        },
        "METADATA_TYPE_INVALID",
      ],
      [
        {
          ...content.metadataValues,
          industry: { kind: "single", optionKey: "1440p" },
        },
        "METADATA_OPTION_INVALID",
      ],
      [
        {
          ...content.metadataValues,
          tools: { kind: "multi", optionKeys: ["react", "react"] },
        },
        "METADATA_DUPLICATE_SELECTION",
      ],
    ] as const
    for (const [values, code] of adversaries) {
      const result = validateAndNormalizeMetadata(
        values,
        context.metadataDefinitions
      )
      expect(result.ok, code).toBe(false)
      if (!result.ok)
        expect(result.issues.map((entry) => entry.code)).toContain(code)
    }

    const fileResult = validateAndNormalizeMetadata(
      { attachment: { kind: "multi", optionKeys: ["foreign-upload"] } },
      [
        {
          key: "attachment",
          type: "files",
          required: true,
          clientWritable: true,
          options: [],
          constraints: { maxSelections: 1 },
        },
      ]
    )
    expect(fileResult).toMatchObject({
      ok: false,
      issues: [{ code: "MEDIA_EVIDENCE_UNAVAILABLE" }],
    })
  })

  it("keeps 2k and 1440p distinct and never performs alias conversion", () => {
    const definition = {
      key: "resolution",
      type: "single-select" as const,
      required: true,
      clientWritable: true,
      options: ["2k", "1440p"],
      constraints: {},
    }
    expect(
      validateAndNormalizeMetadata(
        { resolution: { kind: "single", optionKey: "2k" } },
        [definition]
      )
    ).toMatchObject({
      ok: true,
      value: { resolution: { optionKey: "2k" } },
    })
    expect(
      validateAndNormalizeMetadata(
        { resolution: { kind: "single", optionKey: "2K" } },
        [definition]
      ).ok
    ).toBe(false)
  })

  it("validates Service type outside metadata", () => {
    expect(validateServiceType(content.serviceType, context)).toMatchObject({
      ok: true,
    })
    expect(
      validateServiceType(
        { groupKey: "metadata", valueKey: "full-build" },
        context
      )
    ).toMatchObject({ ok: false })
    expect(validateServiceType(null, context)).toMatchObject({ ok: false })
    expect(
      validateServiceType(
        { groupKey: "dev-scope", valueKey: "full-build" },
        createTestValidationContext({
          serviceType: { required: false, allowedValues: [] },
        })
      )
    ).toMatchObject({ ok: false })
  })

  it("validates Brief definitions/selections without accepting answers or identity", () => {
    expect(
      validateBuyerRequirementTemplate(
        content.buyerRequirementTemplate,
        context
      )
    ).toMatchObject({ ok: true })
    expect(
      validateBuyerRequirementTemplate(
        { definitionKeys: ["project-goals"], selectedKeys: ["unknown"] },
        context
      )
    ).toMatchObject({ ok: false })
    expect(
      validateBuyerRequirementTemplate(
        content.buyerRequirementTemplate,
        createTestValidationContext({ briefSchemaRelease: null })
      )
    ).toMatchObject({ ok: false })
  })
})

describe("pure governed media reference validation", () => {
  it("accepts ordered safe descriptors and rejects ambiguous ordering", () => {
    expect(
      validateGovernedServiceMediaReferences([
        {
          uploadId: "upload-one",
          intendedPurpose: "service_media",
          displayOrder: 0,
          caption: "  واجهة الموقع  ",
        },
      ])
    ).toMatchObject({
      ok: true,
      value: [{ caption: "واجهة الموقع" }],
    })
    expect(
      validateGovernedServiceMediaReferences([
        {
          uploadId: "upload-one",
          intendedPurpose: "service_media",
          displayOrder: 1,
        },
      ])
    ).toMatchObject({ ok: false })
    expect(
      validateGovernedServiceMediaReferences([
        {
          uploadId: "upload-one",
          intendedPurpose: "service_media",
          displayOrder: 0,
          caption: "<script>alert(1)</script>",
        },
      ])
    ).toMatchObject({ ok: false })
  })

  it("rejects every raw delivery-authority injection through strict shape parsing", () => {
    for (const key of [
      "r2Key",
      "bucket",
      "signedUrl",
      "scanDecision",
      "contentSha256",
    ]) {
      expect(
        validateGovernedServiceMediaReferences([
          {
            uploadId: "upload-one",
            intendedPurpose: "service_media",
            displayOrder: 0,
            [key]: "forged",
          },
        ])
      ).toMatchObject({ ok: false })
    }
  })
})
