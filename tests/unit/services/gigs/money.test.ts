import { describe, expect, it } from "vitest"

import {
  canonicalizeStoredServiceMoney,
  formatServiceMoney,
  MAX_CANONICAL_MONEY_AMOUNT_LENGTH,
  MAX_PRICING_SCOPED_BOUNDS,
  parseServiceMoney,
  SIGNED_INT64_MAX,
  type ParseServiceMoneyOptions,
  type ParseServiceMoneyResult,
  type PricingCurrencyPolicy,
  type PricingPolicy,
  type ServiceMoneyFailure,
  type ServiceMoneySuccess,
} from "@/lib/domain/services/gigs/money"

const DEFAULT_OPTIONS: ParseServiceMoneyOptions = {
  environment: "production",
  requirement: "non-negative",
}

function pricingPolicy(
  sarOverrides: Partial<PricingCurrencyPolicy> = {},
  policyOverrides: Partial<PricingPolicy> = {}
): PricingPolicy {
  return {
    version: policyOverrides.version ?? "pricing-v1",
    iso4217MetadataVersion:
      policyOverrides.iso4217MetadataVersion ?? "iso-4217-2026-01",
    approvalStatus: policyOverrides.approvalStatus ?? "approved",
    compatibleEnvironments: policyOverrides.compatibleEnvironments ?? [
      "production",
      "test",
    ],
    roundingRule: policyOverrides.roundingRule ?? "reject-inexact",
    currencies: policyOverrides.currencies ?? [
      {
        currencyCode: "SAR",
        minorUnitExponent: 2,
        minimumMinor: BigInt("-1000000"),
        maximumMinor: SIGNED_INT64_MAX,
        allowZero: true,
        allowNegative: true,
        ...sarOverrides,
      },
      {
        currencyCode: "JPY",
        minorUnitExponent: 0,
        minimumMinor: BigInt(0),
        maximumMinor: BigInt("1000000"),
        allowZero: true,
        allowNegative: false,
      },
    ],
    scopedBounds: policyOverrides.scopedBounds ?? [],
  }
}

function success(result: ParseServiceMoneyResult): ServiceMoneySuccess {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error("Expected money parsing to succeed")
  return result
}

function failure(result: ParseServiceMoneyResult): ServiceMoneyFailure {
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error("Expected money parsing to fail")
  return result
}

describe("parseServiceMoney", () => {
  it("uses an explicit policy exponent and preserves exact minor units", () => {
    const result = success(
      parseServiceMoney(
        { amount: "12.34", currency: "SAR" },
        pricingPolicy(),
        DEFAULT_OPTIONS
      )
    )

    expect(result.value).toEqual({
      currencyCode: "SAR",
      amountMinor: BigInt(1234),
      minorUnitExponent: 2,
      pricingPolicyVersion: "pricing-v1",
    })
    expect(result.reference).toEqual({ amount: "12.34", currency: "SAR" })
    expect(canonicalizeStoredServiceMoney(result.value)).toEqual({
      currencyCode: "SAR",
      amountMinor: "1234",
      minorUnitExponent: 2,
      pricingPolicyVersion: "pricing-v1",
    })
  })

  it("handles zero and the configured lower bound without using Number", () => {
    const zero = success(
      parseServiceMoney(
        { amount: "0", currency: "SAR" },
        pricingPolicy(),
        DEFAULT_OPTIONS
      )
    )
    expect(zero.value.amountMinor).toBe(BigInt(0))

    const positiveOnly = failure(
      parseServiceMoney({ amount: "0", currency: "SAR" }, pricingPolicy(), {
        environment: "production",
        requirement: "positive",
      })
    )
    expect(positiveOnly.reason).toBe("requirement_not_satisfied")

    const minimumPolicy = pricingPolicy({ minimumMinor: BigInt(100) })
    expect(
      success(
        parseServiceMoney(
          { amount: "1", currency: "SAR" },
          minimumPolicy,
          DEFAULT_OPTIONS
        )
      ).value.amountMinor
    ).toBe(BigInt(100))
    expect(
      failure(
        parseServiceMoney(
          { amount: "0.99", currency: "SAR" },
          minimumPolicy,
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("amount_outside_policy_bounds")

    expect(
      failure(
        parseServiceMoney(
          { amount: "0", currency: "SAR" },
          pricingPolicy({ allowZero: false }),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("zero_not_allowed")
  })

  it("supports an integer currency only when no fractional syntax is supplied", () => {
    const integerCurrency = success(
      parseServiceMoney(
        { amount: "42", currency: "JPY" },
        pricingPolicy(),
        DEFAULT_OPTIONS
      )
    )
    expect(integerCurrency.value.amountMinor).toBe(BigInt(42))
    expect(integerCurrency.value.minorUnitExponent).toBe(0)

    expect(
      failure(
        parseServiceMoney(
          { amount: "42.1", currency: "JPY" },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("fraction_not_allowed")
  })

  it("accepts signed Int64 maximum and rejects the next minor unit", () => {
    expect(
      success(
        parseServiceMoney(
          { amount: "92233720368547758.07", currency: "SAR" },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).value.amountMinor
    ).toBe(SIGNED_INT64_MAX)

    expect(
      failure(
        parseServiceMoney(
          { amount: "92233720368547758.08", currency: "SAR" },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("amount_outside_int64")
  })

  it("rejects noncanonical decimal syntax and excessive precision", () => {
    const cases = [
      ["1e2", "amount_syntax_invalid"],
      ["1,2", "amount_syntax_invalid"],
      [" 1", "amount_syntax_invalid"],
      ["NaN", "amount_syntax_invalid"],
      ["Infinity", "amount_syntax_invalid"],
      ["01", "amount_leading_zero"],
      ["-0", "amount_negative_zero"],
      ["1.234", "fraction_precision_exceeded"],
    ] as const

    for (const [amount, reason] of cases) {
      expect(
        failure(
          parseServiceMoney(
            { amount, currency: "SAR" },
            pricingPolicy(),
            DEFAULT_OPTIONS
          )
        ).reason
      ).toBe(reason)
    }
  })

  it("accepts exact scale-padded decimals and returns one canonical representation", () => {
    expect(
      success(
        parseServiceMoney(
          { amount: "1.20", currency: "SAR" },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).reference
    ).toEqual({ amount: "1.2", currency: "SAR" })
    expect(
      success(
        parseServiceMoney(
          { amount: "0.00", currency: "SAR" },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).reference
    ).toEqual({ amount: "0", currency: "SAR" })
  })

  it("rejects unbounded decimal text before converting it to bigint", () => {
    expect(
      failure(
        parseServiceMoney(
          {
            amount: "9".repeat(MAX_CANONICAL_MONEY_AMOUNT_LENGTH + 1),
            currency: "SAR",
          },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("amount_too_long")
  })

  it("uses the most-specific nonambiguous scoped bounds and keeps generic calls compatible", () => {
    const command = "submit-publication"
    const categoryKey = "programming-tech.website-development"
    const providerProfileId = "provider-00000001"
    const scopedPolicy = pricingPolicy(
      {},
      {
        scopedBounds: [
          {
            currencyCode: "SAR",
            scope: { command },
            minimumMinor: BigInt(1000),
            maximumMinor: BigInt(5000),
            allowZero: false,
            allowNegative: false,
          },
          {
            currencyCode: "SAR",
            scope: { command, categoryKey },
            minimumMinor: BigInt(2000),
            maximumMinor: BigInt(4000),
            allowZero: false,
            allowNegative: false,
          },
          {
            currencyCode: "SAR",
            scope: { command, categoryKey, providerProfileId },
            minimumMinor: BigInt(-100),
            maximumMinor: BigInt(100),
            allowZero: false,
            allowNegative: true,
          },
        ],
      }
    )

    expect(
      success(
        parseServiceMoney(
          { amount: "0", currency: "SAR" },
          scopedPolicy,
          DEFAULT_OPTIONS
        )
      ).value.amountMinor
    ).toBe(BigInt(0))

    expect(
      failure(
        parseServiceMoney({ amount: "5", currency: "SAR" }, scopedPolicy, {
          ...DEFAULT_OPTIONS,
          scope: { command },
        })
      ).reason
    ).toBe("amount_outside_policy_bounds")
    expect(
      success(
        parseServiceMoney({ amount: "25", currency: "SAR" }, scopedPolicy, {
          ...DEFAULT_OPTIONS,
          scope: { command, categoryKey },
        })
      ).value.amountMinor
    ).toBe(BigInt(2500))
    expect(
      success(
        parseServiceMoney({ amount: "-0.5", currency: "SAR" }, scopedPolicy, {
          environment: "production",
          requirement: "signed",
          scope: { command, categoryKey, providerProfileId },
        })
      ).value.amountMinor
    ).toBe(BigInt(-50))
    expect(
      failure(
        parseServiceMoney({ amount: "0", currency: "SAR" }, scopedPolicy, {
          ...DEFAULT_OPTIONS,
          scope: { command, categoryKey, providerProfileId },
        })
      ).reason
    ).toBe("zero_not_allowed")
  })

  it("rejects invalid and ambiguous scoped policy rules", () => {
    const command = "submit-publication"
    const categoryKey = "programming-tech.website-development"
    const providerProfileId = "provider-00000001"
    const commonBounds = {
      currencyCode: "SAR",
      minimumMinor: BigInt(0),
      maximumMinor: BigInt(10000),
      allowZero: true,
      allowNegative: false,
    }
    const ambiguous = pricingPolicy(
      {},
      {
        scopedBounds: [
          { ...commonBounds, scope: { command, categoryKey } },
          { ...commonBounds, scope: { command, providerProfileId } },
        ],
      }
    )

    expect(
      failure(
        parseServiceMoney({ amount: "1", currency: "SAR" }, ambiguous, {
          ...DEFAULT_OPTIONS,
          scope: { command, categoryKey, providerProfileId },
        })
      ).reason
    ).toBe("policy_scope_ambiguous")

    const invalidPolicies = [
      { ...pricingPolicy(), iso4217MetadataVersion: "" },
      { ...pricingPolicy(), roundingRule: "round-half-up" },
      {
        ...pricingPolicy(),
        scopedBounds: [
          { ...commonBounds, scope: { command: "Not Canonical" } },
        ],
      },
    ] as unknown as PricingPolicy[]
    for (const invalidPolicy of invalidPolicies) {
      expect(
        failure(
          parseServiceMoney(
            { amount: "1", currency: "SAR" },
            invalidPolicy,
            DEFAULT_OPTIONS
          )
        ).reason
      ).toBe("policy_invalid")
    }

    const duplicateRule = { ...commonBounds, scope: { command } }
    const duplicatePolicy = pricingPolicy(
      {},
      {
        scopedBounds: [duplicateRule, duplicateRule],
      }
    )
    expect(
      failure(
        parseServiceMoney(
          { amount: "1", currency: "SAR" },
          duplicatePolicy,
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("policy_invalid")

    const oversizedPolicy = pricingPolicy(
      {},
      {
        scopedBounds: Array.from(
          { length: MAX_PRICING_SCOPED_BOUNDS + 1 },
          () => duplicateRule
        ),
      }
    )
    expect(
      failure(
        parseServiceMoney(
          { amount: "1", currency: "SAR" },
          oversizedPolicy,
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("policy_invalid")
    expect(
      failure(
        parseServiceMoney({ amount: "1", currency: "SAR" }, pricingPolicy(), {
          ...DEFAULT_OPTIONS,
          scope: { command: "Not Canonical" },
        } as unknown as ParseServiceMoneyOptions)
      ).reason
    ).toBe("scope_invalid")
  })

  it("enforces negative rules and preserves canonical signed rendering", () => {
    const signed = success(
      parseServiceMoney({ amount: "-12.3", currency: "SAR" }, pricingPolicy(), {
        environment: "production",
        requirement: "signed",
      })
    )
    expect(signed.value.amountMinor).toBe(BigInt("-1230"))
    expect(formatServiceMoney(signed.value)).toEqual({
      amount: "-12.3",
      currency: "SAR",
    })

    expect(
      failure(
        parseServiceMoney(
          { amount: "-12.3", currency: "SAR" },
          pricingPolicy({ allowNegative: false }),
          { environment: "production", requirement: "signed" }
        )
      ).reason
    ).toBe("negative_not_allowed")
    expect(
      failure(
        parseServiceMoney(
          { amount: "-12.3", currency: "SAR" },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("requirement_not_satisfied")
  })

  it("requires a canonical supported currency and an approved compatible policy", () => {
    expect(
      failure(
        parseServiceMoney(
          { amount: "1", currency: "sar" },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("currency_invalid")
    expect(
      failure(
        parseServiceMoney(
          { amount: "1", currency: "USD" },
          pricingPolicy(),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("currency_unsupported")
    expect(
      failure(
        parseServiceMoney(
          { amount: "1", currency: "SAR" },
          null,
          DEFAULT_OPTIONS
        )
      )
    ).toMatchObject({
      code: "PRICING_POLICY_UNAVAILABLE",
      reason: "policy_missing",
    })
    expect(
      failure(
        parseServiceMoney(
          { amount: "1", currency: "SAR" },
          pricingPolicy({}, { approvalStatus: "draft" }),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("policy_not_approved")
    expect(
      failure(
        parseServiceMoney(
          { amount: "1", currency: "SAR" },
          pricingPolicy({}, { compatibleEnvironments: ["development"] }),
          DEFAULT_OPTIONS
        )
      ).reason
    ).toBe("policy_environment_incompatible")
    expect(
      failure(
        parseServiceMoney({ amount: "1", currency: "SAR" }, pricingPolicy(), {
          environment: "production",
          requirement: "non-negative",
          expectedPolicyVersion: "pricing-v2",
        })
      ).reason
    ).toBe("policy_version_mismatch")
  })

  it("does not retain mutable caller references and freezes successful results", () => {
    const reference = { amount: "12.34", currency: "SAR" }
    const sourcePolicy = pricingPolicy()
    const policy = {
      ...sourcePolicy,
      compatibleEnvironments: [...sourcePolicy.compatibleEnvironments],
      currencies: sourcePolicy.currencies.map((currency) => ({ ...currency })),
    }
    const result = success(
      parseServiceMoney(reference, policy, DEFAULT_OPTIONS)
    )

    reference.amount = "999"
    policy.currencies[0].minimumMinor = BigInt(999999)

    expect(result.reference).toEqual({ amount: "12.34", currency: "SAR" })
    expect(result.value.amountMinor).toBe(BigInt(1234))
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result.value)).toBe(true)
    expect(Object.isFrozen(result.reference)).toBe(true)
    expect(Reflect.set(result.value, "amountMinor", BigInt(1))).toBe(false)
  })
})
