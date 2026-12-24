import "server-only"
import { isDeepStrictEqual } from "node:util"
import {
  serviceFulfillmentModeSchema,
  serviceFulfillmentSnapshotV1Schema,
  fulfillmentSourceSchema,
  type ServiceFulfillmentMode,
  type ServiceFulfillmentSnapshotV1,
  type FulfillmentSourceV1,
  type FulfillmentReadiness,
  type FulfillmentPrerequisiteCode,
} from "@/lib/contracts/services/service-fulfillment-v1"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"

const remote: readonly FulfillmentPrerequisiteCode[] = [
  "REMOTE_SCHEDULING_AUTHORITY_MISSING",
  "REMOTE_SESSION_AUTHORITY_MISSING",
]
const onsite: readonly FulfillmentPrerequisiteCode[] = [
  "ONSITE_SCHEDULING_AUTHORITY_MISSING",
  "PRIVATE_LOCATION_EXCHANGE_AUTHORITY_MISSING",
  "PURPOSE_BOUND_LOCATION_DISCLOSURE_MISSING",
  "REGION_ELIGIBILITY_AUTHORITY_MISSING",
]
const physical: readonly FulfillmentPrerequisiteCode[] = [
  "PHYSICAL_FACTS_AUTHORITY_MISSING",
  "PHYSICAL_ORIGIN_AUTHORITY_MISSING",
  "PHYSICAL_DESTINATION_AUTHORITY_MISSING",
  "OTO_AUTHORITY_DEFERRED",
]

/** Pure server builder. No provider data or mutable profile enters this contract. */
export function buildServiceFulfillmentSnapshot(
  input: Readonly<{
    mode: ServiceFulfillmentMode
    commercialSource: FulfillmentSourceV1
    estimatedWorkDays: number
  }>
): ServiceFulfillmentSnapshotV1 {
  const mode = serviceFulfillmentModeSchema.parse(input.mode)
  const commercialSource = fulfillmentSourceSchema.parse(input.commercialSource)
  if (
    commercialSource.modeAuthority === "legacy_checkout_policy_v1" &&
    mode !== "DIGITAL"
  )
    throw new TypeError(
      "Legacy publication policy does not authorize this mode"
    )
  const physicalCore =
    mode === "PHYSICAL_SHIPMENT" || mode === "HYBRID"
      ? {
          schemaVersion: 1 as const,
          mode,
          commercialSource,
          physicalRequired: true as const,
          futureLogisticsProviderClass: "OTO" as const,
          requiredFactsState: "UNAVAILABLE" as const,
          missingPrerequisiteCodes: [...physical],
        }
      : null
  const core = {
    schemaVersion: 1 as const,
    mode,
    commercialSource,
    estimatedWorkDays: input.estimatedWorkDays,
    estimateMeaning: "ESTIMATED_WORK_DURATION_NOT_START_DATE" as const,
    digitalWorkRequired: mode === "DIGITAL",
    nonphysicalWorkRequired: mode !== "PHYSICAL_SHIPMENT",
    remoteSession:
      mode === "REMOTE_SESSION"
        ? {
            schedulingAuthority: "UNAVAILABLE" as const,
            sessionAuthority: "UNAVAILABLE" as const,
          }
        : null,
    onsite:
      mode === "ONSITE"
        ? {
            schedulingAuthority: "UNAVAILABLE" as const,
            privateLocationExchange: "UNAVAILABLE" as const,
            purposeBoundDisclosure: "UNAVAILABLE" as const,
            regionEligibility: "UNAVAILABLE" as const,
          }
        : null,
    hybridNonphysicalComponent:
      mode === "HYBRID" ? ("UNSPECIFIED_REQUIRES_AUTHORITY" as const) : null,
    physical: physicalCore
      ? { ...physicalCore, snapshotHash: hashCanonicalJson(physicalCore) }
      : null,
    missingPrerequisiteCodes:
      mode === "REMOTE_SESSION"
        ? [...remote]
        : mode === "ONSITE"
          ? [...onsite]
          : mode === "PHYSICAL_SHIPMENT"
            ? [...physical]
            : mode === "HYBRID"
              ? [
                  "HYBRID_NONPHYSICAL_COMPONENT_AUTHORITY_MISSING" as const,
                  ...physical,
                ]
              : [],
  }
  return cloneAndDeepFreeze(
    serviceFulfillmentSnapshotV1Schema.parse({
      ...core,
      snapshotHash: hashCanonicalJson(core),
    })
  )
}

/** Rebuild from strictly parsed source facts to reject coherent-hash tampering. */
export function parseServiceFulfillmentSnapshot(
  raw: unknown
): ServiceFulfillmentSnapshotV1 {
  const parsed = serviceFulfillmentSnapshotV1Schema.parse(raw)
  const expected = buildServiceFulfillmentSnapshot({
    mode: parsed.mode,
    commercialSource: parsed.commercialSource,
    estimatedWorkDays: parsed.estimatedWorkDays,
  })
  if (!isDeepStrictEqual(parsed, expected))
    throw new TypeError("Fulfillment snapshot integrity failure")
  return expected
}

export function evaluateFulfillmentReadiness(
  input: Readonly<{
    mode: unknown
    policyAvailable: boolean
    sourceCurrent: boolean
    providerAvailable: boolean
  }>
): FulfillmentReadiness {
  const mode = serviceFulfillmentModeSchema.safeParse(input.mode)
  if (!mode.success) return "SOURCE_MODE_UNSUPPORTED"
  if (!input.sourceCurrent) return "SOURCE_STALE"
  if (!input.providerAvailable) return "PROVIDER_UNAVAILABLE"
  if (!input.policyAvailable) return "POLICY_UNAVAILABLE"
  return {
    DIGITAL: "READY",
    REMOTE_SESSION: "REMOTE_SESSION_PREREQUISITES_MISSING",
    ONSITE: "ONSITE_PREREQUISITES_MISSING",
    PHYSICAL_SHIPMENT: "PHYSICAL_FULFILLMENT_FACTS_MISSING",
    HYBRID: "HYBRID_COMPONENT_PREREQUISITES_MISSING",
  }[mode.data] as FulfillmentReadiness
}
