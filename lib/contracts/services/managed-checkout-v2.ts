import { z } from "zod"
import { SIGNED_INT64_MAX } from "@/lib/domain/services/gigs/money"
import {
  serviceFulfillmentModeSchema,
  fulfillmentStatusV1Schema,
} from "./service-fulfillment-v1"
import {
  managedCheckoutV1Schema,
  offerHashSchema,
  offerIdSchema,
} from "./managed-offer-v1"

export const selectionKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,127}$/u)
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const text = z.string().min(1).max(5000)
export const bilingualLabelSchema = z.object({ en: text, ar: text }).strict()
export const checkoutMoneySchema = z
  .object({
    currencyCode: z.literal("SAR"),
    amountMinor: z
      .string()
      .regex(/^(0|[1-9][0-9]{0,18})$/u)
      .refine(
        (v) =>
          /^(0|[1-9][0-9]{0,18})$/u.test(v) && BigInt(v) <= SIGNED_INT64_MAX
      ),
    minorUnitExponent: z.literal(2),
    pricingPolicyVersion: selectionKeySchema,
  })
  .strict()
export const packageRevisionsSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("count"),
      count: z.number().int().min(0).max(1000),
    })
    .strict(),
  z.object({ kind: z.literal("not_included") }).strict(),
])
export const checkoutFeatureSchema = z
  .object({
    key: selectionKeySchema,
    labels: bilingualLabelSchema.nullable(),
    value: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("boolean"), value: z.boolean() }).strict(),
      z
        .object({
          kind: z.literal("integer"),
          value: z
            .string()
            .max(80)
            .regex(/^(?:0|-?[1-9][0-9]*)$/u),
        })
        .strict(),
      z
        .object({ kind: z.literal("single"), optionKey: selectionKeySchema })
        .strict(),
      z
        .object({
          kind: z.literal("multi"),
          optionKeys: z
            .array(selectionKeySchema)
            .max(100)
            .refine((keys) => new Set(keys).size === keys.length),
        })
        .strict(),
    ]),
  })
  .strict()
export const checkoutRequirementSchema = z
  .object({
    key: selectionKeySchema,
    required: z.boolean(),
    labels: bilingualLabelSchema.nullable(),
  })
  .strict()
export const checkoutPackageSchema = z
  .object({
    packageId: selectionKeySchema,
    tierKey: z.enum(["fixed", "basic", "standard", "premium"]),
    title: text,
    description: z.string().max(5000),
    price: checkoutMoneySchema,
    deliveryDays: z.number().int().min(1).max(365),
    revisions: packageRevisionsSchema,
    features: z.array(checkoutFeatureSchema).max(100),
  })
  .strict()
export const checkoutExtraSchema = z
  .object({
    extraKey: selectionKeySchema,
    labels: bilingualLabelSchema.nullable(),
    priceEffect: checkoutMoneySchema,
    additionalDeliveryDays: z.number().int().min(0).max(365),
    displayOrder: z.number().int().min(0).max(1000),
  })
  .strict()
export const publicationSelectionSchema = z
  .object({
    serviceId: offerIdSchema,
    sourceToken: offerHashSchema,
    packageId: selectionKeySchema,
    extraKeys: z
      .array(selectionKeySchema)
      .max(20)
      .refine((keys) => new Set(keys).size === keys.length)
      .transform((keys) => [...keys].sort()),
  })
  .strict()
export const createCheckoutRequestSchema = publicationSelectionSchema
  .extend({ intentId: offerIdSchema })
  .strict()
export type PublicationSelectionV1 = z.infer<typeof publicationSelectionSchema>
export type CreateCheckoutRequestV1 = z.infer<
  typeof createCheckoutRequestSchema
>
export const publishedCheckoutTermsSchema = z
  .object({
    kind: z.enum(["fixed", "packages"]),
    package: checkoutPackageSchema,
    extras: z.array(checkoutExtraSchema).max(20),
    subtotal: checkoutMoneySchema,
    fulfillmentMode: z.literal("DIGITAL"),
    delivery: z
      .object({
        rule: z.literal("base_plus_selected_extra_days"),
        estimatedWorkDays: z.number().int().min(1).max(10000),
        estimateMeaning: z.literal("ESTIMATED_WORK_DURATION_NOT_START_DATE"),
      })
      .strict(),
    requirements: z.array(checkoutRequirementSchema).max(100),
  })
  .strict()
export type PublishedCheckoutTermsV1 = z.infer<
  typeof publishedCheckoutTermsSchema
>
/** New terms only. The P5E literal schema above remains a historical reader. */
export const publishedCheckoutTermsV2Schema = publishedCheckoutTermsSchema
  .extend({
    fulfillmentMode: serviceFulfillmentModeSchema,
  })
  .strict()
export type PublishedCheckoutTermsV2 = z.infer<
  typeof publishedCheckoutTermsV2Schema
>
export const checkoutPreparationSchema = z
  .object({
    selection: publicationSelectionSchema,
    publicationRevision: version.nullable(),
    terms: publishedCheckoutTermsV2Schema.nullable(),
    fulfillment: fulfillmentStatusV1Schema.optional(),
    selectableExtraKeys: z.array(selectionKeySchema).max(20),
    availability: z.enum([
      "available",
      "POLICY_UNAVAILABLE",
      "COMMERCE_UNAVAILABLE",
      "FULFILLMENT_UNAVAILABLE",
    ]),
    paymentReadiness: z.literal("unavailable"),
  })
  .strict()
export type CheckoutPreparationV1 = z.infer<typeof checkoutPreparationSchema>
export const publicationCheckoutV2Schema = z
  .object({
    schemaVersion: z.literal(2),
    sourceKind: z.literal("publication"),
    sessionId: offerIdSchema,
    snapshotHash: offerHashSchema,
    state: z.enum(["draft", "expired", "cancelled"]),
    terms: publishedCheckoutTermsSchema,
    source: z
      .object({
        serviceId: offerIdSchema,
        publicationRevision: version,
        title: text,
      })
      .strict(),
    provider: z
      .object({ role: z.literal("provider"), displayName: text })
      .strict(),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    paymentReadiness: z.literal("unavailable"),
    fees: z.null(),
    tax: z.null(),
    payableTotal: z.null(),
    canCancel: z.boolean(),
    version,
  })
  .strict()
export const publicationCheckoutV3Schema = publicationCheckoutV2Schema
  .extend({
    schemaVersion: z.literal(3),
    terms: publishedCheckoutTermsV2Schema,
    fulfillment: fulfillmentStatusV1Schema,
  })
  .strict()
export const managedCheckoutV2Schema = z.union([
  publicationCheckoutV2Schema,
  publicationCheckoutV3Schema,
  z
    .object({
      schemaVersion: z.literal(3),
      sourceKind: z.literal("custom_offer"),
      checkout: managedCheckoutV1Schema,
      fulfillment: fulfillmentStatusV1Schema,
    })
    .strict(),
  z
    .object({
      schemaVersion: z.literal(2),
      sourceKind: z.literal("custom_offer"),
      checkout: managedCheckoutV1Schema,
    })
    .strict(),
])
export type ManagedCheckoutV2 = z.infer<typeof managedCheckoutV2Schema>
export const checkoutCommandResultSchema = z
  .object({
    sessionId: offerIdSchema,
    version,
    snapshotHash: offerHashSchema,
    replayed: z.boolean(),
  })
  .strict()
export type CheckoutCommandResultV1 = z.infer<
  typeof checkoutCommandResultSchema
>
