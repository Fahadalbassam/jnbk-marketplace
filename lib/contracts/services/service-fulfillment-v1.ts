import { z } from "zod"

/** OD-045. Persisted P5D spellings are immutable. */
export const SERVICE_FULFILLMENT_MODES = [
  "DIGITAL",
  "REMOTE_SESSION",
  "ONSITE",
  "PHYSICAL_SHIPMENT",
  "HYBRID",
] as const
export const serviceFulfillmentModeSchema = z.enum(SERVICE_FULFILLMENT_MODES)
export type ServiceFulfillmentMode = z.infer<
  typeof serviceFulfillmentModeSchema
>

/** Absent on historical publications; absence never means DIGITAL. */
export const serviceFulfillmentIntentV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    mode: serviceFulfillmentModeSchema,
  })
  .strict()
export type ServiceFulfillmentIntentV1 = z.infer<
  typeof serviceFulfillmentIntentV1Schema
>

export const fulfillmentReadinessSchema = z.enum([
  "READY",
  "SOURCE_MODE_UNSUPPORTED",
  "REMOTE_SESSION_PREREQUISITES_MISSING",
  "ONSITE_PREREQUISITES_MISSING",
  "PHYSICAL_FULFILLMENT_FACTS_MISSING",
  "HYBRID_COMPONENT_PREREQUISITES_MISSING",
  "POLICY_UNAVAILABLE",
  "SOURCE_STALE",
  "PROVIDER_UNAVAILABLE",
])
export type FulfillmentReadiness = z.infer<typeof fulfillmentReadinessSchema>
export const fulfillmentPrerequisiteCodeSchema = z.enum([
  "REMOTE_SCHEDULING_AUTHORITY_MISSING",
  "REMOTE_SESSION_AUTHORITY_MISSING",
  "ONSITE_SCHEDULING_AUTHORITY_MISSING",
  "PRIVATE_LOCATION_EXCHANGE_AUTHORITY_MISSING",
  "PURPOSE_BOUND_LOCATION_DISCLOSURE_MISSING",
  "REGION_ELIGIBILITY_AUTHORITY_MISSING",
  "PHYSICAL_FACTS_AUTHORITY_MISSING",
  "PHYSICAL_ORIGIN_AUTHORITY_MISSING",
  "PHYSICAL_DESTINATION_AUTHORITY_MISSING",
  "OTO_AUTHORITY_DEFERRED",
  "HYBRID_NONPHYSICAL_COMPONENT_AUTHORITY_MISSING",
])
export type FulfillmentPrerequisiteCode = z.infer<
  typeof fulfillmentPrerequisiteCodeSchema
>

// Separate bounded dependencies, never provider-created runtime facts.
export type RemoteSessionFulfillmentPrerequisites = Readonly<{
  schedulingAuthority: "UNAVAILABLE"
  sessionAuthority: "UNAVAILABLE"
}>
export type OnsiteFulfillmentPrerequisites = Readonly<{
  schedulingAuthority: "UNAVAILABLE"
  privateLocationExchange: "UNAVAILABLE"
  purposeBoundDisclosure: "UNAVAILABLE"
  regionEligibility: "UNAVAILABLE"
}>
const id = z.uuid(),
  hash = z.string().regex(/^sha256:[a-f0-9]{64}$/u)
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const fulfillmentSourceSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("publication"),
      serviceId: id,
      publicationId: id,
      publicationRevision: version,
      publicationHash: hash,
      packageId: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,127}$/u),
      modeAuthority: z.enum(["service_intent_v1", "legacy_checkout_policy_v1"]),
    })
    .strict(),
  z
    .object({
      kind: z.literal("custom_offer"),
      serviceId: id,
      offerId: id,
      offerRevision: version,
      offerSnapshotHash: hash,
      modeAuthority: z.literal("frozen_offer_terms_v1"),
    })
    .strict(),
])
export type FulfillmentSourceV1 = z.infer<typeof fulfillmentSourceSchema>
const prerequisites = z.array(fulfillmentPrerequisiteCodeSchema).max(12)
export const servicePhysicalFulfillmentSnapshotV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    mode: z.enum(["PHYSICAL_SHIPMENT", "HYBRID"]),
    commercialSource: fulfillmentSourceSchema,
    physicalRequired: z.literal(true),
    futureLogisticsProviderClass: z.literal("OTO"),
    requiredFactsState: z.literal("UNAVAILABLE"),
    // There are no approved structured parcel facts in the current Service source.
    // Absence is explicit; no quantity, responsibility, address or quote is guessed.
    missingPrerequisiteCodes: prerequisites,
    snapshotHash: hash,
  })
  .strict()
export type ServicePhysicalFulfillmentSnapshotV1 = z.infer<
  typeof servicePhysicalFulfillmentSnapshotV1Schema
>

export const serviceFulfillmentSnapshotV1Schema = z
  .object({
    schemaVersion: z.literal(1),
    mode: serviceFulfillmentModeSchema,
    commercialSource: fulfillmentSourceSchema,
    estimatedWorkDays: z.number().int().min(1).max(10000),
    estimateMeaning: z.literal("ESTIMATED_WORK_DURATION_NOT_START_DATE"),
    digitalWorkRequired: z.boolean(),
    nonphysicalWorkRequired: z.boolean(),
    remoteSession: z
      .object({
        schedulingAuthority: z.literal("UNAVAILABLE"),
        sessionAuthority: z.literal("UNAVAILABLE"),
      })
      .strict()
      .nullable(),
    onsite: z
      .object({
        schedulingAuthority: z.literal("UNAVAILABLE"),
        privateLocationExchange: z.literal("UNAVAILABLE"),
        purposeBoundDisclosure: z.literal("UNAVAILABLE"),
        regionEligibility: z.literal("UNAVAILABLE"),
      })
      .strict()
      .nullable(),
    hybridNonphysicalComponent: z
      .literal("UNSPECIFIED_REQUIRES_AUTHORITY")
      .nullable(),
    physical: servicePhysicalFulfillmentSnapshotV1Schema.nullable(),
    missingPrerequisiteCodes: prerequisites,
    snapshotHash: hash,
  })
  .strict()
export type ServiceFulfillmentSnapshotV1 = z.infer<
  typeof serviceFulfillmentSnapshotV1Schema
>

/** Safe decision facts only; no private prerequisite evidence reaches a DTO. */
export const fulfillmentStatusV1Schema = z
  .object({
    mode: serviceFulfillmentModeSchema.nullable(),
    readiness: fulfillmentReadinessSchema,
  })
  .strict()
export type FulfillmentStatusV1 = z.infer<typeof fulfillmentStatusV1Schema>
