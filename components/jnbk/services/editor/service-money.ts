import {
  parseServiceMoney,
  type PricingReferenceKind,
} from "@/lib/domain/services/gigs/money"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  SERVICE_PRICING_MAXIMUM_MINOR,
  SERVICE_PRICING_FIXED_BASE_MINIMUM_MINOR,
  SERVICE_PRICING_FIXED_UNIT_MINIMUM_MINOR,
  SERVICE_PRICING_PACKAGE_MINIMUM_MINOR,
  SERVICE_PRICING_PAID_EXTRA_MINIMUM_MINOR,
  SERVICE_PRICING_POLICY_VERSION,
  servicePackagePricingReferenceKind,
} from "@/lib/domain/services/gigs/pricing-policy"
import type { ServiceGigPackageMode } from "@/lib/domain/services/gigs/types"

/**
 * Client-side money validation for the Service editor.
 *
 * This runs the same `parseServiceMoney` the owner PATCH runs, against the same
 * approved policy, so the editor rejects an amount for exactly the reason the
 * server would. It is a usability guard, not an authority: the server still
 * re-validates every price and remains the only thing that can accept one.
 */

export const SERVICE_MONEY_CURRENCY = "SAR"

const MINOR_UNIT_EXPONENT = 2

const MINIMUM_MINOR_BY_KIND: Readonly<Record<PricingReferenceKind, bigint>> =
  Object.freeze({
    "fixed-base": SERVICE_PRICING_FIXED_BASE_MINIMUM_MINOR,
    package: SERVICE_PRICING_PACKAGE_MINIMUM_MINOR,
    "paid-extra": SERVICE_PRICING_PAID_EXTRA_MINIMUM_MINOR,
    "fixed-unit": SERVICE_PRICING_FIXED_UNIT_MINIMUM_MINOR,
  })

export type ServiceMoneyIssue = "required" | "invalid" | "out-of-range"

export type ServiceMoneyCheck =
  | Readonly<{ ok: true; amount: string }>
  | Readonly<{ ok: false; issue: ServiceMoneyIssue }>

/** Reference kind for a package price under the given pricing mode. */
export function packageReferenceKind(
  mode: ServiceGigPackageMode
): PricingReferenceKind {
  return servicePackagePricingReferenceKind(mode)
}

function minorToDecimalString(minor: bigint): string {
  const negative = minor < BigInt(0)
  const absolute = negative ? -minor : minor
  const divisor = BigInt(10) ** BigInt(MINOR_UNIT_EXPONENT)
  const whole = absolute / divisor
  const fraction = absolute % divisor
  const fractionText = fraction.toString().padStart(MINOR_UNIT_EXPONENT, "0")
  return `${negative ? "-" : ""}${whole.toString()}.${fractionText}`
}

/** Localized display of a stored decimal amount, e.g. "SAR 1,250.00". */
export function formatServiceAmount(
  amount: string,
  locale: string,
  currencyLabel: string
): string {
  const numeric = Number(amount)
  if (!Number.isFinite(numeric)) return `${currencyLabel} ${amount}`
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: MINOR_UNIT_EXPONENT,
    maximumFractionDigits: MINOR_UNIT_EXPONENT,
  }).format(numeric)
  return `${currencyLabel} ${formatted}`
}

/** Inclusive allowed range for one reference kind, ready for display. */
export function serviceAmountRange(
  kind: PricingReferenceKind,
  locale: string,
  currencyLabel: string
): string {
  const minimum = formatServiceAmount(
    minorToDecimalString(MINIMUM_MINOR_BY_KIND[kind]),
    locale,
    currencyLabel
  )
  const maximum = formatServiceAmount(
    minorToDecimalString(SERVICE_PRICING_MAXIMUM_MINOR),
    locale,
    currencyLabel
  )
  return `${minimum} – ${maximum}`
}

/**
 * Validates a raw editor amount against the approved pricing policy.
 * An empty value is reported as `required` rather than as a syntax error.
 */
export function checkServiceAmount(
  rawAmount: string,
  kind: PricingReferenceKind
): ServiceMoneyCheck {
  const amount = rawAmount.trim()
  if (amount === "") return Object.freeze({ ok: false, issue: "required" })

  const parsed = parseServiceMoney(
    { amount, currency: SERVICE_MONEY_CURRENCY },
    CURRENT_SERVICE_PRICING_POLICY,
    {
      environment: "production",
      requirement: "positive",
      expectedPolicyVersion: SERVICE_PRICING_POLICY_VERSION,
      scope: { referenceKind: kind },
    }
  )

  if (parsed.ok) {
    return Object.freeze({ ok: true, amount: parsed.reference.amount })
  }
  return Object.freeze({
    ok: false,
    issue:
      parsed.code === "MONEY_INVALID" &&
      parsed.reason === "amount_outside_policy_bounds"
        ? "out-of-range"
        : "invalid",
  })
}
