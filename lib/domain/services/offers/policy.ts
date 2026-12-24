import {
  parseServiceMoney,
  type PricingPolicy,
} from "@/lib/domain/services/gigs/money"
import {
  SERVICE_FULFILLMENT_MODES,
  type ServiceFulfillmentMode,
} from "@/lib/contracts/services/managed-offer-v1"

export type ManagedOfferPolicy = Readonly<{
  version: string
  approval: "owner_approved" | "synthetic_test_only"
  environment: "production" | "test"
  validFrom: string
  validUntil: string
  pricing: PricingPolicy
  allowedFulfillmentModes: readonly ServiceFulfillmentMode[]
  allowedCategoryKeys: readonly string[]
  minimumOfferLifetimeMs: number
  maximumOfferLifetimeMs: number
  checkoutLifetimeMs: number
  retention: Readonly<{
    version: string
    offerMs: number
    checkoutMs: number
    auditMs: number
    idempotencyMs: number
  }>
}>
export type ManagedCommercialRetentionClass =
  | "managed_service_offer"
  | "managed_service_checkout"
  | "managed_service_audit"
  | "managed_service_idempotency"
export type ManagedCommercialRetention = Readonly<{
  retentionClass: ManagedCommercialRetentionClass
  retentionPolicyVersion: string
  legalHold: boolean
  purgeAfter: Date
}>

// Intentionally empty: this implementation does not register owner approvals.
const APPROVED_PRODUCTION_POLICIES: readonly ManagedOfferPolicy[] =
  Object.freeze([])
export function resolveProductionManagedOfferPolicy(
  version: string | null
): ManagedOfferPolicy | null {
  return (
    APPROVED_PRODUCTION_POLICIES.find((policy) => policy.version === version) ??
    null
  )
}
export function isManagedOfferPolicyUsable(
  policy: ManagedOfferPolicy | null,
  environment: "test" | "development" | "production",
  now: Date,
  ownedTestCapability = false
): policy is ManagedOfferPolicy {
  if (!policy || !Number.isFinite(now.getTime())) return false
  const start = Date.parse(policy.validFrom),
    end = Date.parse(policy.validUntil)
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start > now.getTime() ||
    end <= now.getTime()
  )
    return false
  const authorized =
    environment === "test"
      ? ownedTestCapability &&
        policy.environment === "test" &&
        policy.approval === "synthetic_test_only"
      : environment === "production" &&
        policy.environment === "production" &&
        policy.approval === "owner_approved" &&
        APPROVED_PRODUCTION_POLICIES.includes(policy)
  if (
    !authorized ||
    !/^[a-z0-9][a-z0-9._-]{0,127}$/u.test(policy.version) ||
    !policy.retention ||
    !/^[a-z0-9][a-z0-9._-]{0,127}$/u.test(policy.retention.version) ||
    !Array.isArray(policy.allowedFulfillmentModes) ||
    !Array.isArray(policy.allowedCategoryKeys) ||
    policy.allowedCategoryKeys.length < 1 ||
    policy.allowedCategoryKeys.length > 64 ||
    !policy.allowedCategoryKeys.every((key) =>
      /^[a-z0-9][a-z0-9._-]{0,127}$/u.test(key)
    ) ||
    !policy.allowedFulfillmentModes.every((mode) =>
      SERVICE_FULFILLMENT_MODES.includes(mode)
    )
  )
    return false
  const pricing = parseServiceMoney(
    { amount: "1.00", currency: "SAR" },
    policy.pricing,
    {
      environment,
      requirement: "positive",
      scope: { command: "managed-service-offer" },
    }
  )
  // A policy may legitimately exclude the sentinel amount; all other parsing
  // failures indicate an unusable policy/currency/scope configuration.
  if (!pricing.ok && pricing.reason !== "amount_outside_policy_bounds")
    return false
  // Offer/checkout pricing must be explicitly scoped, not inherited gig bounds.
  if (
    !policy.pricing ||
    policy.pricing.currencies.length !== 1 ||
    policy.pricing.currencies[0]?.currencyCode !== "SAR" ||
    policy.pricing.currencies[0]?.minorUnitExponent !== 2 ||
    !policy.pricing.scopedBounds.some(
      (rule) => rule.scope.command === "managed-service-offer"
    ) ||
    (environment === "test" &&
      (policy.pricing.compatibleEnvironments.length !== 1 ||
        policy.pricing.compatibleEnvironments[0] !== "test"))
  )
    return false
  const durations = [
    policy.minimumOfferLifetimeMs,
    policy.maximumOfferLifetimeMs,
    policy.checkoutLifetimeMs,
    ...[
      policy.retention.offerMs,
      policy.retention.checkoutMs,
      policy.retention.auditMs,
      policy.retention.idempotencyMs,
    ],
  ]
  return (
    durations.every(
      (value) =>
        Number.isSafeInteger(value) &&
        value > 0 &&
        value <= 100 * 366 * 86400000
    ) &&
    policy.minimumOfferLifetimeMs <= policy.maximumOfferLifetimeMs &&
    policy.retention.offerMs >=
      policy.maximumOfferLifetimeMs + policy.checkoutLifetimeMs &&
    policy.retention.checkoutMs >= policy.checkoutLifetimeMs &&
    policy.retention.offerMs >= policy.retention.checkoutMs &&
    policy.retention.idempotencyMs >=
      policy.maximumOfferLifetimeMs + policy.checkoutLifetimeMs &&
    policy.retention.idempotencyMs <= policy.retention.offerMs &&
    policy.retention.idempotencyMs <= policy.retention.checkoutMs &&
    policy.allowedFulfillmentModes.length > 0 &&
    new Set(policy.allowedFulfillmentModes).size ===
      policy.allowedFulfillmentModes.length
  )
}
export function managedCommercialRetention(
  policy: ManagedOfferPolicy,
  kind: ManagedCommercialRetentionClass,
  now: Date
): ManagedCommercialRetention {
  const duration = {
    managed_service_offer: policy.retention.offerMs,
    managed_service_checkout: policy.retention.checkoutMs,
    managed_service_audit: policy.retention.auditMs,
    managed_service_idempotency: policy.retention.idempotencyMs,
  }[kind]
  return Object.freeze({
    retentionClass: kind,
    retentionPolicyVersion: policy.retention.version,
    legalHold: false,
    purgeAfter: new Date(now.getTime() + duration),
  })
}
