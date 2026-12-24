import { describe, expect, it } from "vitest"

import { validateAndNormalizeServiceGigContent } from "@/lib/domain/services/gigs/content-validation"
import { validateAndNormalizeCommercialContent } from "@/lib/domain/services/gigs/package-validation"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  SERVICE_PRICING_POLICY_VERSION,
} from "@/lib/domain/services/gigs/pricing-policy"
import {
  createTestContactPolicy,
  createTestPricingPolicy,
  createTestValidationContext,
  createValidDraftContent,
} from "@/tests/unit/services/gigs/test-fixtures"

describe("Service Gig packages and extras", () => {
  const context = createTestValidationContext()
  const pricingPolicy = createTestPricingPolicy()
  const content = createValidDraftContent()

  it("normalizes a package and extra with exact policy-derived minor units", () => {
    const result = validateAndNormalizeCommercialContent(
      content.packageMode,
      content.packages,
      content.extras,
      context,
      pricingPolicy
    )
    expect(result).toMatchObject({
      ok: true,
      value: {
        normalizedMoney: [
          { currencyCode: "SAR", amountMinor: "125000" },
          { currencyCode: "SAR", amountMinor: "25000" },
        ],
      },
    })
  })

  it("orders normalized feature records by the resolved definition order", () => {
    const packageWithPermutedFeatures = {
      ...content.packages[0],
      featureValues: {
        pages: content.packages[0].featureValues.pages,
        "source-files": content.packages[0].featureValues["source-files"],
      },
    }
    const result = validateAndNormalizeCommercialContent(
      content.packageMode,
      [packageWithPermutedFeatures],
      content.extras,
      context,
      pricingPolicy
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(Object.keys(result.value.packages[0].featureValues)).toEqual([
        "source-files",
        "pages",
      ])
    }
  })

  it.each([
    ["packages", [], "PACKAGE_COUNT_INVALID"],
    [
      "packages",
      [{ ...content.packages[0], tierKey: "standard" }],
      "PACKAGE_TIER_INVALID",
    ],
    [
      "fixed",
      [{ ...content.packages[0], tierKey: "basic" }],
      "PACKAGE_TIER_INVALID",
    ],
    [
      "fixed-unit",
      [{ ...content.packages[0], tierKey: "unit" }],
      "PACKAGE_FIELD_INVALID",
    ],
  ] as const)("rejects mode/tier adversary %#", (mode, packages, code) => {
    const result = validateAndNormalizeCommercialContent(
      mode,
      packages,
      [],
      context,
      pricingPolicy
    )
    expect(result.ok).toBe(false)
    if (!result.ok)
      expect(result.issues.map((entry) => entry.code)).toContain(code)
  })

  it("accepts fixed and fixed-unit only with mode-compatible fields", () => {
    const fixed = {
      ...content.packages[0],
      packageId: "fixed",
      tierKey: "fixed" as const,
    }
    expect(
      validateAndNormalizeCommercialContent(
        "fixed",
        [fixed],
        [],
        context,
        pricingPolicy
      )
    ).toMatchObject({ ok: true })
    const unit = {
      ...content.packages[0],
      packageId: "unit",
      tierKey: "unit" as const,
      unit: { unitKey: "page", minimumQuantity: 1, maximumQuantity: 10 },
    }
    expect(
      validateAndNormalizeCommercialContent(
        "fixed-unit",
        [unit],
        [],
        context,
        pricingPolicy
      )
    ).toMatchObject({ ok: true })
    expect(
      validateAndNormalizeCommercialContent(
        "fixed-unit",
        [
          {
            ...unit,
            unit: {
              ...unit.unit,
              minimumQuantity: Number.MAX_SAFE_INTEGER + 2,
            },
          },
        ],
        [],
        context,
        pricingPolicy
      )
    ).toMatchObject({ ok: false })
  })

  it("rejects unknown/missing package features, duplicate package IDs, and unsafe fields", () => {
    const unknownFeature = {
      ...content.packages[0],
      featureValues: {
        ...content.packages[0].featureValues,
        unknown: { kind: "boolean" as const, value: true },
      },
    }
    expect(
      validateAndNormalizeCommercialContent(
        "packages",
        [unknownFeature],
        [],
        context,
        pricingPolicy
      )
    ).toMatchObject({ ok: false })
    expect(
      validateAndNormalizeCommercialContent(
        "packages",
        [content.packages[0], { ...content.packages[0], tierKey: "standard" }],
        [],
        context,
        pricingPolicy
      )
    ).toMatchObject({ ok: false })
  })

  it("rejects unknown, duplicate, unordered, zero-effect, and mixed-currency extras", () => {
    const base = content.extras[0]
    const adversaries = [
      [{ ...base, extraKey: "unknown" }],
      [base, { ...base, displayOrder: 1 }],
      [{ ...base, displayOrder: 1 }],
      [
        {
          ...base,
          priceEffect: { amount: "0", currency: "SAR" },
          additionalDeliveryDays: 0,
        },
      ],
      [{ ...base, priceEffect: { amount: "100", currency: "JPY" } }],
    ]
    for (const extras of adversaries) {
      expect(
        validateAndNormalizeCommercialContent(
          "packages",
          content.packages,
          extras,
          context,
          pricingPolicy
        ).ok
      ).toBe(false)
    }
  })

  it("fails closed without the exact pricing policy version", () => {
    expect(
      validateAndNormalizeCommercialContent(
        content.packageMode,
        content.packages,
        content.extras,
        context,
        null
      )
    ).toMatchObject({ ok: false })
    expect(
      validateAndNormalizeCommercialContent(
        content.packageMode,
        content.packages,
        content.extras,
        context,
        createTestPricingPolicy({ version: "pricing-test-v2" })
      )
    ).toMatchObject({ ok: false })
  })

  it("always applies category bounds and accepts explicit command/provider scope", () => {
    const categoryKey = context.category.key
    const bounds = {
      currencyCode: "SAR",
      minimumMinor: BigInt(0),
      allowZero: true,
      allowNegative: false,
    }
    const scopedPolicy = createTestPricingPolicy({
      scopedBounds: [
        {
          ...bounds,
          scope: { categoryKey },
          maximumMinor: BigInt(100_000),
        },
        {
          ...bounds,
          scope: { command: "submit-publication", categoryKey },
          maximumMinor: BigInt(200_000),
        },
        {
          ...bounds,
          scope: {
            command: "submit-publication",
            categoryKey,
            providerProfileId: "provider-00000001",
          },
          maximumMinor: BigInt(10_000),
        },
      ],
    })

    expect(
      validateAndNormalizeCommercialContent(
        content.packageMode,
        content.packages,
        content.extras,
        context,
        scopedPolicy
      )
    ).toMatchObject({ ok: false })
    expect(
      validateAndNormalizeCommercialContent(
        content.packageMode,
        content.packages,
        content.extras,
        context,
        scopedPolicy,
        { command: "submit-publication" }
      )
    ).toMatchObject({ ok: true })
    expect(
      validateAndNormalizeCommercialContent(
        content.packageMode,
        content.packages,
        content.extras,
        context,
        scopedPolicy,
        {
          command: "submit-publication",
          providerProfileId: "provider-00000001",
        }
      )
    ).toMatchObject({ ok: false })
  })

  it("does not retain mutable draft references", () => {
    const mutable = {
      ...content,
      packages: content.packages.map((item) => ({
        ...item,
        featureValues: { ...item.featureValues },
      })),
      extras: content.extras.map((item) => ({ ...item })),
      metadataValues: { ...content.metadataValues },
      selectedSkillIds: [...content.selectedSkillIds],
      mediaUploadIds: [...content.mediaUploadIds],
      buyerRequirementTemplate: {
        definitionKeys: [...content.buyerRequirementTemplate.definitionKeys],
        selectedKeys: [...content.buyerRequirementTemplate.selectedKeys],
      },
    }
    const result = validateAndNormalizeServiceGigContent(mutable, context, {
      pricingPolicy,
      contactPolicy: createTestContactPolicy(),
    })
    expect(result.ok).toBe(true)
    mutable.packages[0].title = "attacker mutation"
    mutable.extras.splice(0)
    mutable.metadataValues.summary = { kind: "text", value: "changed" }
    if (result.ok) {
      expect(result.value.content.packages[0].title).toBe("Starter website")
      expect(result.value.content.extras).toHaveLength(1)
      expect(result.value.content.metadataValues.summary).toEqual({
        kind: "text",
        value: "Modern accessible web delivery",
      })
      expect(Object.isFrozen(result.value.content.packages)).toBe(true)
    }
  })

  it("applies the current fixed/base and package bounds without price monotonicity", () => {
    const currentContext = createTestValidationContext({
      pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
    })
    const base = content.packages[0]
    const fixed = {
      ...base,
      packageId: "fixed-current",
      tierKey: "fixed" as const,
      price: { amount: "10", currency: "SAR" },
    }
    const fixedResult = validateAndNormalizeCommercialContent(
      "fixed",
      [fixed],
      [],
      currentContext,
      CURRENT_SERVICE_PRICING_POLICY
    )
    expect(fixedResult).toMatchObject({
      ok: true,
      value: {
        normalizedMoney: [
          {
            amountMinor: "1000",
            pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
          },
        ],
      },
    })
    for (const amount of ["9.99", "25000.01", "0", "-10"]) {
      expect(
        validateAndNormalizeCommercialContent(
          "fixed",
          [{ ...fixed, price: { amount, currency: "SAR" } }],
          [],
          currentContext,
          CURRENT_SERVICE_PRICING_POLICY
        ).ok,
        amount
      ).toBe(false)
    }
    expect(
      validateAndNormalizeCommercialContent(
        "fixed",
        [{ ...fixed, price: { amount: "25000", currency: "SAR" } }],
        [],
        currentContext,
        CURRENT_SERVICE_PRICING_POLICY
      ).ok
    ).toBe(true)

    const basic = {
      ...base,
      packageId: "basic-current",
      tierKey: "basic" as const,
      price: { amount: "100", currency: "SAR" },
    }
    const standard = {
      ...base,
      packageId: "standard-current",
      tierKey: "standard" as const,
      price: { amount: "10", currency: "SAR" },
    }
    expect(
      validateAndNormalizeCommercialContent(
        "packages",
        [basic, standard],
        [],
        currentContext,
        CURRENT_SERVICE_PRICING_POLICY
      )
    ).toMatchObject({ ok: true })
  })

  it("accepts one through three published package tiers without requiring all three", () => {
    const currentContext = createTestValidationContext({
      pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
    })
    const base = content.packages[0]
    const packages = [
      {
        ...base,
        packageId: "basic-count",
        tierKey: "basic" as const,
        price: { amount: "25000", currency: "SAR" },
      },
      {
        ...base,
        packageId: "standard-count",
        tierKey: "standard" as const,
        price: { amount: "10", currency: "SAR" },
      },
      {
        ...base,
        packageId: "premium-count",
        tierKey: "premium" as const,
        price: { amount: "100", currency: "SAR" },
      },
    ]
    for (const count of [1, 2, 3]) {
      expect(
        validateAndNormalizeCommercialContent(
          "packages",
          packages.slice(0, count),
          [],
          currentContext,
          CURRENT_SERVICE_PRICING_POLICY
        ).ok,
        `${count} package tiers`
      ).toBe(true)
    }
    expect(
      validateAndNormalizeCommercialContent(
        "packages",
        [...packages, { ...packages[2], packageId: "fourth-package" }],
        [],
        currentContext,
        CURRENT_SERVICE_PRICING_POLICY
      ).ok
    ).toBe(false)
  })

  it("applies the current paid-extra bounds independently of package bounds", () => {
    const currentContext = createTestValidationContext({
      pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
    })
    const extra = content.extras[0]
    for (const amount of ["1", "25000"]) {
      const result = validateAndNormalizeCommercialContent(
        "packages",
        content.packages,
        [{ ...extra, priceEffect: { amount, currency: "SAR" } }],
        currentContext,
        CURRENT_SERVICE_PRICING_POLICY
      )
      expect(result.ok, amount).toBe(true)
    }
    for (const amount of ["0.99", "25000.01", "0", "-1"]) {
      const result = validateAndNormalizeCommercialContent(
        "packages",
        content.packages,
        [{ ...extra, priceEffect: { amount, currency: "SAR" } }],
        currentContext,
        CURRENT_SERVICE_PRICING_POLICY
      )
      expect(result.ok, amount).toBe(false)
    }
  })

  it("applies the fixed-unit money scope while leaving quantity schema-owned", () => {
    const currentContext = createTestValidationContext({
      pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
    })
    const unit = {
      ...content.packages[0],
      packageId: "unit-current",
      tierKey: "unit" as const,
      price: { amount: "0.01", currency: "SAR" },
      unit: { unitKey: "page", minimumQuantity: 1, maximumQuantity: 10 },
    }
    expect(
      validateAndNormalizeCommercialContent(
        "fixed-unit",
        [unit],
        [],
        currentContext,
        CURRENT_SERVICE_PRICING_POLICY
      )
    ).toMatchObject({
      ok: true,
      value: { normalizedMoney: [{ amountMinor: "1" }] },
    })
    expect(
      validateAndNormalizeCommercialContent(
        "fixed-unit",
        [{ ...unit, price: { amount: "0.001", currency: "SAR" } }],
        [],
        currentContext,
        CURRENT_SERVICE_PRICING_POLICY
      ).ok
    ).toBe(false)
    expect(
      validateAndNormalizeCommercialContent(
        "fixed-unit",
        [{ ...unit, unit: { ...unit.unit, minimumQuantity: 0 } }],
        [],
        currentContext,
        CURRENT_SERVICE_PRICING_POLICY
      ).ok
    ).toBe(false)
  })
})
