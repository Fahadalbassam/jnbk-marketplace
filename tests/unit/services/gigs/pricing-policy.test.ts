import { describe, expect, it } from "vitest"

import {
  canonicalizeStoredServiceMoney,
  parseServiceMoney,
  type ParseServiceMoneyResult,
  type PricingReferenceKind,
  type ServiceMoneyFailure,
  type ServiceMoneySuccess,
} from "@/lib/domain/services/gigs/money"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  findServicePricingPolicy,
  SERVICE_PRICING_FIXED_BASE_MINIMUM_MINOR,
  SERVICE_PRICING_FIXED_UNIT_MINIMUM_MINOR,
  SERVICE_PRICING_ISO_4217_METADATA_VERSION,
  SERVICE_PRICING_MAXIMUM_MINOR,
  SERVICE_PRICING_PACKAGE_MINIMUM_MINOR,
  SERVICE_PRICING_PAID_EXTRA_MINIMUM_MINOR,
  SERVICE_PRICING_POLICIES,
  SERVICE_PRICING_POLICY_VERSION,
} from "@/lib/domain/services/gigs/pricing-policy"

function success(result: ParseServiceMoneyResult): ServiceMoneySuccess {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error("Expected Service money to be accepted")
  return result
}

function failure(result: ParseServiceMoneyResult): ServiceMoneyFailure {
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error("Expected Service money to be rejected")
  return result
}

function parse(amount: unknown, referenceKind: PricingReferenceKind) {
  return parseServiceMoney(
    { amount, currency: "SAR" } as unknown as {
      amount: string
      currency: string
    },
    CURRENT_SERVICE_PRICING_POLICY,
    {
      environment: "production",
      requirement: "positive",
      expectedPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
      scope: { referenceKind },
    }
  )
}

describe("owner-approved Service pricing policy", () => {
  it("publishes one exact immutable approved SAR policy", () => {
    expect(SERVICE_PRICING_POLICIES).toEqual([
      CURRENT_SERVICE_PRICING_POLICY,
    ])
    expect(CURRENT_SERVICE_PRICING_POLICY).toMatchObject({
      version: "service-pricing-2026-08-20-v1",
      iso4217MetadataVersion: SERVICE_PRICING_ISO_4217_METADATA_VERSION,
      approvalStatus: "approved",
      compatibleEnvironments: ["development", "production", "test"],
      roundingRule: "reject-inexact",
      currencies: [
        {
          currencyCode: "SAR",
          minorUnitExponent: 2,
          minimumMinor: SERVICE_PRICING_FIXED_BASE_MINIMUM_MINOR,
          maximumMinor: SERVICE_PRICING_MAXIMUM_MINOR,
          allowZero: false,
          allowNegative: false,
        },
      ],
    })
    expect(
      CURRENT_SERVICE_PRICING_POLICY.scopedBounds.map((entry) => ({
        referenceKind: entry.scope.referenceKind,
        minimumMinor: entry.minimumMinor,
        maximumMinor: entry.maximumMinor,
      }))
    ).toEqual([
      {
        referenceKind: "fixed-base",
        minimumMinor: SERVICE_PRICING_FIXED_BASE_MINIMUM_MINOR,
        maximumMinor: SERVICE_PRICING_MAXIMUM_MINOR,
      },
      {
        referenceKind: "package",
        minimumMinor: SERVICE_PRICING_PACKAGE_MINIMUM_MINOR,
        maximumMinor: SERVICE_PRICING_MAXIMUM_MINOR,
      },
      {
        referenceKind: "paid-extra",
        minimumMinor: SERVICE_PRICING_PAID_EXTRA_MINIMUM_MINOR,
        maximumMinor: SERVICE_PRICING_MAXIMUM_MINOR,
      },
      {
        referenceKind: "fixed-unit",
        minimumMinor: SERVICE_PRICING_FIXED_UNIT_MINIMUM_MINOR,
        maximumMinor: SERVICE_PRICING_MAXIMUM_MINOR,
      },
    ])
    expect(
      CURRENT_SERVICE_PRICING_POLICY.scopedBounds.every(
        (entry) =>
          Object.keys(entry.scope).length === 1 &&
          entry.allowZero === false &&
          entry.allowNegative === false
      )
    ).toBe(true)
    expect(Object.isFrozen(CURRENT_SERVICE_PRICING_POLICY)).toBe(true)
    expect(Object.isFrozen(CURRENT_SERVICE_PRICING_POLICY.currencies)).toBe(
      true
    )
    expect(Object.isFrozen(CURRENT_SERVICE_PRICING_POLICY.scopedBounds)).toBe(
      true
    )
    expect(
      Object.isFrozen(CURRENT_SERVICE_PRICING_POLICY.scopedBounds[0].scope)
    ).toBe(true)
    expect(
      Reflect.set(CURRENT_SERVICE_PRICING_POLICY, "approvalStatus", "revoked")
    ).toBe(false)
  })

  it("resolves only the exact immutable policy version", () => {
    expect(findServicePricingPolicy(SERVICE_PRICING_POLICY_VERSION)).toBe(
      CURRENT_SERVICE_PRICING_POLICY
    )
    expect(findServicePricingPolicy("service-pricing-unknown")).toBeNull()
    expect(
      failure(
        parseServiceMoney(
          { amount: "10", currency: "SAR" },
          CURRENT_SERVICE_PRICING_POLICY,
          {
            environment: "production",
            requirement: "positive",
            expectedPolicyVersion: "service-pricing-unknown",
            scope: { referenceKind: "package" },
          }
        )
      ).reason
    ).toBe("policy_version_mismatch")
  })

  it.each(["fixed-base", "package"] as const)(
    "enforces the SAR 10 through SAR 25,000 %s bounds",
    (referenceKind) => {
      expect(success(parse("10", referenceKind)).value.amountMinor).toBe(
        BigInt(1_000)
      )
      expect(failure(parse("9.99", referenceKind)).reason).toBe(
        "amount_outside_policy_bounds"
      )
      expect(success(parse("25000", referenceKind)).value.amountMinor).toBe(
        BigInt(2_500_000)
      )
      expect(failure(parse("25000.01", referenceKind)).reason).toBe(
        "amount_outside_policy_bounds"
      )
      expect(failure(parse("0", referenceKind)).ok).toBe(false)
      expect(failure(parse("-10", referenceKind)).ok).toBe(false)
    }
  )

  it("enforces the SAR 1 through SAR 25,000 paid-extra bounds", () => {
    expect(success(parse("1", "paid-extra")).value.amountMinor).toBe(
      BigInt(100)
    )
    expect(failure(parse("0.99", "paid-extra")).reason).toBe(
      "amount_outside_policy_bounds"
    )
    expect(success(parse("25000", "paid-extra")).value.amountMinor).toBe(
      BigInt(2_500_000)
    )
    expect(failure(parse("25000.01", "paid-extra")).reason).toBe(
      "amount_outside_policy_bounds"
    )
    expect(failure(parse("0", "paid-extra")).ok).toBe(false)
    expect(failure(parse("-1", "paid-extra")).ok).toBe(false)
  })

  it("enforces the SAR 0.01 through SAR 25,000 fixed-unit bounds", () => {
    const minimum = success(parse("0.01", "fixed-unit"))
    expect(minimum.value.amountMinor).toBe(BigInt(1))
    expect(minimum.reference).toEqual({ amount: "0.01", currency: "SAR" })
    expect(failure(parse("0.001", "fixed-unit")).reason).toBe(
      "fraction_precision_exceeded"
    )
    expect(success(parse("25000", "fixed-unit")).value.amountMinor).toBe(
      BigInt(2_500_000)
    )
    expect(failure(parse("25000.01", "fixed-unit")).reason).toBe(
      "amount_outside_policy_bounds"
    )
    expect(failure(parse("0", "fixed-unit")).ok).toBe(false)
  })

  it("accepts exact scale padding, canonicalizes without floats, and rejects unsafe syntax", () => {
    const padded = success(parse("10.00", "fixed-base"))
    expect(padded.value).toEqual({
      currencyCode: "SAR",
      amountMinor: BigInt(1_000),
      minorUnitExponent: 2,
      pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
    })
    expect(padded.reference).toEqual({ amount: "10", currency: "SAR" })
    expect(canonicalizeStoredServiceMoney(padded.value)).toEqual({
      currencyCode: "SAR",
      amountMinor: "1000",
      minorUnitExponent: 2,
      pricingPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
    })
    expect(failure(parse("10.001", "fixed-base")).reason).toBe(
      "fraction_precision_exceeded"
    )
    expect(failure(parse("1e2", "fixed-base")).reason).toBe(
      "amount_syntax_invalid"
    )
    expect(failure(parse(10, "fixed-base")).reason).toBe("reference_invalid")
  })

  it("rejects every currency outside the SAR allowlist", () => {
    const result = failure(
      parseServiceMoney(
        { amount: "10", currency: "USD" },
        CURRENT_SERVICE_PRICING_POLICY,
        {
          environment: "production",
          requirement: "positive",
          scope: { referenceKind: "package" },
        }
      )
    )
    expect(result.reason).toBe("currency_unsupported")
  })
})
