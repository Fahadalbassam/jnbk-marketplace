import { z } from "zod"
import { SIGNED_INT64_MAX } from "@/lib/domain/services/gigs/money"
import { selectionKeySchema } from "@/lib/contracts/services/managed-checkout-v2"
import { SERVICE_FULFILLMENT_MODES } from "@/lib/contracts/services/managed-offer-v1"
import type {
  ManagedCommercialRetention,
  ManagedCommercialRetentionClass,
} from "@/lib/domain/services/offers/policy"

const duration = z
  .number()
  .int()
  .positive()
  .max(100 * 366 * 86400000)
const boundedMinor = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/u)
  .refine((v) => /^[1-9][0-9]{0,18}$/u.test(v) && BigInt(v) <= SIGNED_INT64_MAX)
export const checkoutReleaseSchema = z
  .object({
    id: selectionKeySchema,
    version: selectionKeySchema,
    artifactSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  })
  .strict()
export const checkoutReleaseSetSchema = z
  .object({
    bundle: checkoutReleaseSchema,
    taxonomy: checkoutReleaseSchema,
    gigSchema: checkoutReleaseSchema,
    briefSchema: checkoutReleaseSchema,
    availability: checkoutReleaseSchema,
  })
  .strict()
export const publicationCheckoutPolicySchema = z
  .object({
    version: selectionKeySchema,
    approval: z.enum(["owner_approved", "synthetic_test_only"]),
    environment: z.enum(["production", "test"]),
    validFrom: z.iso.datetime(),
    validUntil: z.iso.datetime(),
    currencyCode: z.literal("SAR"),
    minorUnitExponent: z.literal(2),
    minimumSubtotalMinor: boundedMinor,
    maximumSubtotalMinor: boundedMinor,
    checkoutLifetimeMs: duration,
    retention: z
      .object({
        version: selectionKeySchema,
        checkoutMs: duration,
        auditMs: duration,
        idempotencyMs: duration,
      })
      .strict(),
    rules: z
      .array(
        z
          .object({
            categoryKey: selectionKeySchema,
            gigSchema: z
              .object({
                id: selectionKeySchema,
                version: selectionKeySchema,
                artifactSha256: z.string().regex(/^[a-f0-9]{64}$/u),
              })
              .strict(),
            releaseSet: checkoutReleaseSetSchema,
            serviceType: z
              .object({
                groupKey: selectionKeySchema,
                valueKey: selectionKeySchema,
              })
              .strict()
              .nullable(),
            packageModes: z
              .array(z.enum(["fixed", "packages"]))
              .min(1)
              .max(2),
            fulfillmentMode: z.enum(SERVICE_FULFILLMENT_MODES),
            deliveryRule: z.literal("base_plus_selected_extra_days"),
            maximumEstimatedWorkDays: z.number().int().min(1).max(10000),
            maximumSelectedExtras: z.number().int().min(0).max(20),
            extras: z
              .array(
                z
                  .object({
                    key: selectionKeySchema,
                    tiers: z
                      .array(z.enum(["fixed", "basic", "standard", "premium"]))
                      .min(1)
                      .max(4),
                    allowZeroEffect: z.boolean(),
                  })
                  .strict()
              )
              .max(20),
            forbiddenCombinations: z
              .array(z.array(selectionKeySchema).min(2).max(20))
              .max(50),
          })
          .strict()
      )
      .min(1)
      .max(64),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (
      (/^[1-9][0-9]{0,18}$/u.test(p.minimumSubtotalMinor) &&
        /^[1-9][0-9]{0,18}$/u.test(p.maximumSubtotalMinor) &&
        BigInt(p.minimumSubtotalMinor) > BigInt(p.maximumSubtotalMinor)) ||
      p.retention.checkoutMs < p.checkoutLifetimeMs ||
      p.retention.idempotencyMs < p.checkoutLifetimeMs ||
      p.retention.idempotencyMs > p.retention.checkoutMs ||
      p.retention.auditMs < p.retention.checkoutMs ||
      Date.parse(p.validUntil) <= Date.parse(p.validFrom) ||
      p.rules.some(
        (r) =>
          new Set(r.extras.map((e) => e.key)).size !== r.extras.length ||
          new Set(r.packageModes).size !== r.packageModes.length
      )
    )
      ctx.addIssue({ code: "custom", message: "Incoherent checkout policy" })
  })
export type PublicationCheckoutPolicy = z.infer<
  typeof publicationCheckoutPolicySchema
>
// Registration requires a separate owner-approved production activation change.
const APPROVED_PRODUCTION_POLICIES: readonly PublicationCheckoutPolicy[] =
  Object.freeze([])
export function resolveProductionCheckoutPolicy(): PublicationCheckoutPolicy | null {
  return null
}
export function isPublicationCheckoutPolicyUsable(
  raw: PublicationCheckoutPolicy | null,
  environment: string,
  now: Date,
  ownedTest: boolean
): raw is PublicationCheckoutPolicy {
  const parsed = publicationCheckoutPolicySchema.safeParse(raw)
  if (!parsed.success || !raw || !Number.isFinite(now.getTime())) return false
  return (
    Date.parse(raw.validFrom) <= now.getTime() &&
    Date.parse(raw.validUntil) > now.getTime() &&
    ((environment === "test" &&
      ownedTest &&
      raw.environment === "test" &&
      raw.approval === "synthetic_test_only") ||
      (environment === "production" &&
        raw.environment === "production" &&
        raw.approval === "owner_approved" &&
        APPROVED_PRODUCTION_POLICIES.includes(raw)))
  )
}
export function checkoutRetention<
  K extends Exclude<ManagedCommercialRetentionClass, "managed_service_offer">,
>(
  policy: PublicationCheckoutPolicy,
  kind: K,
  now: Date
): ManagedCommercialRetention & { retentionClass: K } {
  const ms = {
    managed_service_checkout: policy.retention.checkoutMs,
    managed_service_audit: policy.retention.auditMs,
    managed_service_idempotency: policy.retention.idempotencyMs,
  }[kind]
  return {
    retentionClass: kind,
    retentionPolicyVersion: policy.retention.version,
    legalHold: false,
    purgeAfter: new Date(now.getTime() + ms),
  }
}
