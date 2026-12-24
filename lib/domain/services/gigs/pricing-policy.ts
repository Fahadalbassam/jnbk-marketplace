import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import type {
  PricingPolicy,
  PricingReferenceKind,
} from "@/lib/domain/services/gigs/money"
import type { ServiceGigPackageMode } from "@/lib/domain/services/gigs/types"

export const SERVICE_PRICING_POLICY_VERSION =
  "service-pricing-2026-08-20-v1"

/**
 * Immutable identity for the owner-approved SAR-only metadata snapshot used by
 * this policy. It records SAR exponent 2; it is not a claim that the repository
 * contains a complete ISO 4217 dataset or a payment-provider limit schedule.
 */
export const SERVICE_PRICING_ISO_4217_METADATA_VERSION =
  "iso-4217-sar-2026-08-20-v1"

export const SERVICE_PRICING_MAXIMUM_MINOR = BigInt(2_500_000)
export const SERVICE_PRICING_FIXED_BASE_MINIMUM_MINOR = BigInt(1_000)
export const SERVICE_PRICING_PACKAGE_MINIMUM_MINOR = BigInt(1_000)
export const SERVICE_PRICING_PAID_EXTRA_MINIMUM_MINOR = BigInt(100)
export const SERVICE_PRICING_FIXED_UNIT_MINIMUM_MINOR = BigInt(1)

type ServicePricingReferenceRule = Readonly<{
  referenceKind: PricingReferenceKind
  minimumMinor: bigint
}>

const SERVICE_PRICING_REFERENCE_RULES: readonly ServicePricingReferenceRule[] =
  [
    {
      referenceKind: "fixed-base",
      minimumMinor: SERVICE_PRICING_FIXED_BASE_MINIMUM_MINOR,
    },
    {
      referenceKind: "package",
      minimumMinor: SERVICE_PRICING_PACKAGE_MINIMUM_MINOR,
    },
    {
      referenceKind: "paid-extra",
      minimumMinor: SERVICE_PRICING_PAID_EXTRA_MINIMUM_MINOR,
    },
    {
      referenceKind: "fixed-unit",
      minimumMinor: SERVICE_PRICING_FIXED_UNIT_MINIMUM_MINOR,
    },
  ]

/**
 * First immutable owner-approved JNBK Service pricing policy. These are JNBK
 * product bounds, not NeoLeap/Al Rajhi transaction-limit evidence. Aggregate
 * engagement and checkout totals remain outside this price-reference policy.
 */
export const CURRENT_SERVICE_PRICING_POLICY =
  cloneAndDeepFreeze<PricingPolicy>({
    version: SERVICE_PRICING_POLICY_VERSION,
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
    scopedBounds: SERVICE_PRICING_REFERENCE_RULES.map((rule) => ({
      currencyCode: "SAR",
      scope: { referenceKind: rule.referenceKind },
      minimumMinor: rule.minimumMinor,
      maximumMinor: SERVICE_PRICING_MAXIMUM_MINOR,
      allowZero: false,
      allowNegative: false,
    })),
  })

export const SERVICE_PRICING_POLICIES: readonly PricingPolicy[] = Object.freeze(
  [CURRENT_SERVICE_PRICING_POLICY]
)

export function findServicePricingPolicy(
  version: string
): PricingPolicy | null {
  return (
    SERVICE_PRICING_POLICIES.find((policy) => policy.version === version) ?? null
  )
}

export function servicePackagePricingReferenceKind(
  mode: ServiceGigPackageMode
): PricingReferenceKind {
  if (mode === "fixed") return "fixed-base"
  if (mode === "fixed-unit") return "fixed-unit"
  return "package"
}
