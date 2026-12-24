import { z } from "zod"
import { SIGNED_INT64_MAX } from "@/lib/domain/services/gigs/money"
import { serviceFulfillmentModeSchema } from "./service-fulfillment-v1"
export {
  SERVICE_FULFILLMENT_MODES,
  type ServiceFulfillmentMode,
} from "./service-fulfillment-v1"

export const MANAGED_SERVICE_COMMERCE_DOMAIN = "services_managed" as const
export const MANAGED_OFFER_SCHEMA_VERSION = 1 as const
export const MANAGED_OFFER_STATES = [
  "draft",
  "sent",
  "withdrawn",
  "declined",
  "expired",
  "superseded",
  "accepted",
] as const
export const MANAGED_OFFER_ACTIONS = [
  "edit",
  "send",
  "withdraw",
  "revise",
  "decline",
  "accept",
] as const
export type ManagedOfferAction = (typeof MANAGED_OFFER_ACTIONS)[number]
export type ManagedOfferState = (typeof MANAGED_OFFER_STATES)[number]
export const offerIdSchema = z.uuid().transform((value) => value.toLowerCase())
const boundedText = (max: number) => z.string().trim().min(1).max(max)
export const offerHashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/u)
export const offerTermsInputSchema = z
  .object({
    title: boundedText(200),
    scope: boundedText(4000),
    deliverables: z.array(boundedText(500)).min(1).max(20),
    exclusions: z.array(boundedText(500)).max(20),
    includedRevisions: z.number().int().min(0).max(100),
    estimatedWorkDays: z.number().int().min(1).max(365),
    estimateMeaning: z.literal("ESTIMATED_WORK_DURATION_NOT_START_DATE"),
    fulfillmentMode: serviceFulfillmentModeSchema,
    // No governed custom-offer extras/quantity policy is active in this boundary.
    extras: z.array(z.never()).max(0),
    requirements: z.array(boundedText(500)).max(10),
    price: z
      .object({ amount: z.string().max(64), currency: z.literal("SAR") })
      .strict(),
    expiresAt: z.iso.datetime(),
  })
  .strict()
export type OfferTermsInputV1 = z.infer<typeof offerTermsInputSchema>

export const canonicalOfferMoneySchema = z
  .object({
    currencyCode: z.literal("SAR"),
    amountMinor: z
      .string()
      .regex(/^[1-9][0-9]{0,18}$/u)
      .refine(
        (value) =>
          /^[1-9][0-9]{0,18}$/u.test(value) && BigInt(value) <= SIGNED_INT64_MAX
      ),
    minorUnitExponent: z.literal(2),
    pricingPolicyVersion: boundedText(128),
  })
  .strict()
export const frozenOfferTermsSchema = offerTermsInputSchema
  .omit({ price: true })
  .extend({
    subtotal: canonicalOfferMoneySchema,
  })
  .strict()
export type FrozenOfferTermsV1 = z.infer<typeof frozenOfferTermsSchema>
export const createOfferRequestSchema = z
  .object({ terms: offerTermsInputSchema })
  .strict()
export const editOfferRequestSchema = z
  .object({
    expectedVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    terms: offerTermsInputSchema,
  })
  .strict()
export const offerActionRequestSchema = z
  .object({
    expectedVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    snapshotHash: offerHashSchema.nullable(),
  })
  .strict()
export type OfferActionRequestV1 = z.infer<typeof offerActionRequestSchema>

export const managedOfferMessageReferenceSchema = z
  .object({
    type: z.literal("managed_service_offer"),
    offerId: offerIdSchema,
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    snapshotHash: offerHashSchema,
    action: z.enum(["sent", "revised", "withdrawn", "declined", "accepted"]),
  })
  .strict()
export type ManagedOfferMessageReferenceV1 = z.infer<
  typeof managedOfferMessageReferenceSchema
>

export type ManagedOfferV1 = Readonly<{
  offerId: string
  seriesId: string
  conversationId: string
  revision: number
  version: number
  state: ManagedOfferState
  terms: FrozenOfferTermsV1
  snapshotHash: string | null
  source: Readonly<{
    serviceId: string
    publicationId: string
    publicationRevision: number
    title: string
  }>
  author: Readonly<{ role: "provider"; displayName: string }>
  createdAt: string
  sentAt: string | null
  checkoutSessionId: string | null
  capabilities: readonly ManagedOfferAction[]
  unavailableReason: "POLICY_UNAVAILABLE" | "COMMERCE_UNAVAILABLE" | null
}>
export type ManagedOfferPageV1 = Readonly<{
  items: readonly ManagedOfferV1[]
  canCreate: boolean
  unavailableReason: "POLICY_UNAVAILABLE" | "COMMERCE_UNAVAILABLE" | null
  nextCursor: string | null
}>
export type ManagedCheckoutV1 = Readonly<{
  sessionId: string
  conversationId: string
  offerId: string
  revision: number
  snapshotHash: string
  state: "draft" | "expired" | "cancelled"
  terms: FrozenOfferTermsV1
  source: ManagedOfferV1["source"]
  provider: ManagedOfferV1["author"]
  createdAt: string
  expiresAt: string
  paymentReadiness: "unavailable"
  fees: null
  tax: null
  payableTotal: null
  canCancel: boolean
  version: number
}>
export type ManagedOfferCommandResultV1 = Readonly<{
  offerId: string
  revision: number
  version: number
  snapshotHash: string | null
  checkoutSessionId: string | null
  replayed: boolean
}>

const sourceProjection = z
  .object({
    serviceId: offerIdSchema,
    publicationId: offerIdSchema,
    publicationRevision: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER),
    title: boundedText(500),
  })
  .strict()
const providerProjection = z
  .object({ role: z.literal("provider"), displayName: boundedText(500) })
  .strict()
export const managedOfferV1Schema = z
  .object({
    offerId: offerIdSchema,
    seriesId: offerIdSchema,
    conversationId: offerIdSchema,
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    state: z.enum(MANAGED_OFFER_STATES),
    terms: frozenOfferTermsSchema,
    snapshotHash: offerHashSchema.nullable(),
    source: sourceProjection,
    author: providerProjection,
    createdAt: z.iso.datetime(),
    sentAt: z.iso.datetime().nullable(),
    checkoutSessionId: offerIdSchema.nullable(),
    capabilities: z.array(z.enum(MANAGED_OFFER_ACTIONS)).max(6),
    unavailableReason: z
      .enum(["POLICY_UNAVAILABLE", "COMMERCE_UNAVAILABLE"])
      .nullable(),
  })
  .strict() satisfies z.ZodType<ManagedOfferV1>
export const managedOfferPageV1Schema = z
  .object({
    items: z.array(managedOfferV1Schema).max(20),
    canCreate: z.boolean(),
    unavailableReason: z
      .enum(["POLICY_UNAVAILABLE", "COMMERCE_UNAVAILABLE"])
      .nullable(),
    nextCursor: z.string().max(512).nullable(),
  })
  .strict() satisfies z.ZodType<ManagedOfferPageV1>
export const managedCheckoutV1Schema = z
  .object({
    sessionId: offerIdSchema,
    conversationId: offerIdSchema,
    offerId: offerIdSchema,
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    snapshotHash: offerHashSchema,
    state: z.enum(["draft", "expired", "cancelled"]),
    terms: frozenOfferTermsSchema,
    source: sourceProjection,
    provider: providerProjection,
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    paymentReadiness: z.literal("unavailable"),
    fees: z.null(),
    tax: z.null(),
    payableTotal: z.null(),
    canCancel: z.boolean(),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict() satisfies z.ZodType<ManagedCheckoutV1>
export const managedOfferCommandResultV1Schema = z
  .object({
    offerId: offerIdSchema,
    revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    snapshotHash: offerHashSchema.nullable(),
    checkoutSessionId: offerIdSchema.nullable(),
    replayed: z.boolean(),
  })
  .strict() satisfies z.ZodType<ManagedOfferCommandResultV1>
