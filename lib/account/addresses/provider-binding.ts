import { createHash } from "node:crypto"

import { z } from "zod"

import {
  OTO_SHORT_ADDRESS_CONTRACT_VERSION,
  otoShortAddressProjectionSchema,
  type OtoShortAddressProjection,
} from "@/lib/account/addresses/oto-short-address-contract"
import {
  canonicalLocationSchema,
  type CanonicalLocation,
} from "@/lib/domain/addresses/canonical-location"

export const OTO_ADDRESS_RESOLUTION_BINDING_VERSION = 1 as const
export const OTO_ADDRESS_RESOLUTION_MAPPING_VERSION =
  "oto-sa-location-mapping-v1" as const
export const OTO_ADDRESS_RESPONSE_DIGEST_VERSION =
  "sha256-canonical-projection-v1" as const
export const OTO_ADDRESS_RESOLUTION_POLICY_TTL_MS = 7 * 24 * 60 * 60 * 1000

export const OTO_ADDRESS_RESOLUTION_STATUSES = Object.freeze([
  "RESOLVED",
  "STALE",
  "REVOKED",
] as const)

export type OtoAddressResolutionStatus =
  (typeof OTO_ADDRESS_RESOLUTION_STATUSES)[number]

const timestampSchema = z.string().datetime({ offset: true })

export const otoAddressResolutionBindingSchema = z
  .object({
    bindingVersion: z.number().int().positive().safe(),
    provider: z.literal("OTO"),
    bindingKind: z.literal("SHORT_ADDRESS_RESOLUTION"),
    addressId: z.string().trim().min(1).max(160),
    addressVersion: z.number().int().positive().safe(),
    locationRevision: z.string().trim().min(1).max(160),
    normalizedShortAddressCode: z.string().regex(/^[A-Z]{4}[0-9]{4}$/),
    status: z.enum(OTO_ADDRESS_RESOLUTION_STATUSES),
    resolvedProjection: otoShortAddressProjectionSchema,
    canonicalLocation: canonicalLocationSchema,
    responseDigest: z.string().regex(/^[a-f0-9]{64}$/),
    responseDigestVersion: z.string().trim().min(1).max(80),
    resolvedAt: timestampSchema,
    policyValidUntil: timestampSchema,
    providerContractVersion: z.string().trim().min(1).max(80),
    mappingVersion: z.string().trim().min(1).max(80),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .strict()

export type OtoAddressResolutionBindingV1 = Readonly<
  z.infer<typeof otoAddressResolutionBindingSchema>
>

export type CurrentOtoResolutionPolicy = Readonly<{
  bindingVersion: typeof OTO_ADDRESS_RESOLUTION_BINDING_VERSION
  providerContractVersion: typeof OTO_SHORT_ADDRESS_CONTRACT_VERSION
  mappingVersion: typeof OTO_ADDRESS_RESOLUTION_MAPPING_VERSION
  responseDigestVersion: typeof OTO_ADDRESS_RESPONSE_DIGEST_VERSION
}>

export const CURRENT_OTO_RESOLUTION_POLICY: CurrentOtoResolutionPolicy =
  Object.freeze({
    bindingVersion: OTO_ADDRESS_RESOLUTION_BINDING_VERSION,
    providerContractVersion: OTO_SHORT_ADDRESS_CONTRACT_VERSION,
    mappingVersion: OTO_ADDRESS_RESOLUTION_MAPPING_VERSION,
    responseDigestVersion: OTO_ADDRESS_RESPONSE_DIGEST_VERSION,
  })

export const OTO_RESOLUTION_BINDING_REASON_CODES = Object.freeze([
  "OTO_RESOLUTION_MISSING",
  "OTO_RESOLUTION_STATUS_INVALID",
  "OTO_RESOLUTION_ADDRESS_MISMATCH",
  "OTO_RESOLUTION_VERSION_MISMATCH",
  "OTO_RESOLUTION_LOCATION_MISMATCH",
  "OTO_RESOLUTION_SHORT_CODE_MISMATCH",
  "OTO_RESOLUTION_CONTRACT_MISMATCH",
  "OTO_RESOLUTION_EXPIRED",
  "OTO_RESOLUTION_TIMESTAMP_INVALID",
  "OTO_RESOLUTION_PROJECTION_INVALID",
  "OTO_RESOLUTION_DIGEST_MISMATCH",
] as const)

export type OtoResolutionBindingReasonCode =
  (typeof OTO_RESOLUTION_BINDING_REASON_CODES)[number]

export type OtoResolutionBindingEvaluation = Readonly<{
  current: boolean
  reasons: readonly Readonly<{ code: OtoResolutionBindingReasonCode }>[]
}>

type BindingAddressFacts = Readonly<{
  addressId: string
  addressVersion: number
  locationRevision: string
  shortAddressCode: string
  canonicalLocation: CanonicalLocation
}>

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)])
    )
  }
  return value
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const nested of Object.values(value as Record<string, unknown>)) {
      deepFreeze(nested)
    }
  }
  return value
}

export function computeOtoResolutionResponseDigest(
  projection: OtoShortAddressProjection,
  canonicalLocation: CanonicalLocation
): string {
  return createHash("sha256")
    .update(
      JSON.stringify(
        canonicalize({
          projection,
          canonicalLocation,
        })
      )
    )
    .digest("hex")
}

export function createOtoAddressResolutionBinding(input: {
  address: BindingAddressFacts
  projection: OtoShortAddressProjection
  resolvedAt: string
  policyValidUntil: string
  createdAt?: string
}): OtoAddressResolutionBindingV1 {
  if (
    input.address.shortAddressCode !==
    input.projection.normalizedShortAddressCode
  ) {
    throw new TypeError(
      "OTO resolution cannot be rebound to another short code"
    )
  }
  const createdAt = input.createdAt ?? input.resolvedAt
  const resolvedAt = Date.parse(input.resolvedAt)
  const policyValidUntil = Date.parse(input.policyValidUntil)
  if (
    !Number.isFinite(resolvedAt) ||
    !Number.isFinite(policyValidUntil) ||
    policyValidUntil - resolvedAt !== OTO_ADDRESS_RESOLUTION_POLICY_TTL_MS
  ) {
    throw new TypeError("OTO resolution policy validity must be exactly 7 days")
  }
  const candidate = {
    bindingVersion: OTO_ADDRESS_RESOLUTION_BINDING_VERSION,
    provider: "OTO" as const,
    bindingKind: "SHORT_ADDRESS_RESOLUTION" as const,
    addressId: input.address.addressId,
    addressVersion: input.address.addressVersion,
    locationRevision: input.address.locationRevision,
    normalizedShortAddressCode: input.address.shortAddressCode,
    status: "RESOLVED" as const,
    resolvedProjection: input.projection,
    canonicalLocation: input.address.canonicalLocation,
    responseDigest: computeOtoResolutionResponseDigest(
      input.projection,
      input.address.canonicalLocation
    ),
    responseDigestVersion: OTO_ADDRESS_RESPONSE_DIGEST_VERSION,
    resolvedAt: input.resolvedAt,
    policyValidUntil: input.policyValidUntil,
    providerContractVersion: OTO_SHORT_ADDRESS_CONTRACT_VERSION,
    mappingVersion: OTO_ADDRESS_RESOLUTION_MAPPING_VERSION,
    createdAt,
    updatedAt: createdAt,
  }
  return deepFreeze(otoAddressResolutionBindingSchema.parse(candidate))
}

function sameCanonicalLocation(
  left: CanonicalLocation,
  right: CanonicalLocation
): boolean {
  return (
    left.countryCode === right.countryCode &&
    left.regionKey === right.regionKey &&
    left.cityKey === right.cityKey &&
    left.districtKey === right.districtKey &&
    left.catalogSource === right.catalogSource &&
    left.catalogRevision === right.catalogRevision
  )
}

export function evaluateCurrentOtoResolutionBinding(input: {
  binding: OtoAddressResolutionBindingV1 | null
  address: BindingAddressFacts
  currentPolicy: CurrentOtoResolutionPolicy
  evaluatedAt: string
}): OtoResolutionBindingEvaluation {
  const reasons: Array<Readonly<{ code: OtoResolutionBindingReasonCode }>> = []
  const add = (code: OtoResolutionBindingReasonCode) => {
    if (!reasons.some((entry) => entry.code === code)) {
      reasons.push(Object.freeze({ code }))
    }
  }

  if (!input.binding) {
    add("OTO_RESOLUTION_MISSING")
    return Object.freeze({ current: false, reasons: Object.freeze(reasons) })
  }

  const parsed = otoAddressResolutionBindingSchema.safeParse(input.binding)
  if (!parsed.success) {
    add("OTO_RESOLUTION_PROJECTION_INVALID")
    return Object.freeze({ current: false, reasons: Object.freeze(reasons) })
  }
  const binding = parsed.data

  if (binding.status !== "RESOLVED") {
    add("OTO_RESOLUTION_STATUS_INVALID")
  }
  if (
    binding.addressId !== input.address.addressId ||
    binding.addressVersion !== input.address.addressVersion
  ) {
    add("OTO_RESOLUTION_ADDRESS_MISMATCH")
  }
  if (binding.locationRevision !== input.address.locationRevision) {
    add("OTO_RESOLUTION_VERSION_MISMATCH")
  }
  if (
    binding.normalizedShortAddressCode !== input.address.shortAddressCode ||
    binding.resolvedProjection.normalizedShortAddressCode !==
      input.address.shortAddressCode
  ) {
    add("OTO_RESOLUTION_SHORT_CODE_MISMATCH")
  }
  if (
    !sameCanonicalLocation(
      binding.canonicalLocation,
      input.address.canonicalLocation
    )
  ) {
    add("OTO_RESOLUTION_LOCATION_MISMATCH")
  }
  if (binding.bindingVersion !== input.currentPolicy.bindingVersion) {
    add("OTO_RESOLUTION_VERSION_MISMATCH")
  }
  if (
    binding.providerContractVersion !==
      input.currentPolicy.providerContractVersion ||
    binding.mappingVersion !== input.currentPolicy.mappingVersion ||
    binding.responseDigestVersion !== input.currentPolicy.responseDigestVersion
  ) {
    add("OTO_RESOLUTION_CONTRACT_MISMATCH")
  }

  const evaluatedAt = Date.parse(input.evaluatedAt)
  const resolvedAt = Date.parse(binding.resolvedAt)
  const validUntil = Date.parse(binding.policyValidUntil)
  const createdAt = Date.parse(binding.createdAt)
  const updatedAt = Date.parse(binding.updatedAt)
  if (
    !Number.isFinite(evaluatedAt) ||
    !Number.isFinite(resolvedAt) ||
    !Number.isFinite(validUntil) ||
    !Number.isFinite(createdAt) ||
    !Number.isFinite(updatedAt) ||
    resolvedAt > evaluatedAt ||
    createdAt > updatedAt ||
    updatedAt > evaluatedAt ||
    validUntil <= resolvedAt ||
    validUntil - resolvedAt !== OTO_ADDRESS_RESOLUTION_POLICY_TTL_MS
  ) {
    add("OTO_RESOLUTION_TIMESTAMP_INVALID")
  } else if (validUntil <= evaluatedAt) {
    add("OTO_RESOLUTION_EXPIRED")
  }

  const expectedDigest = computeOtoResolutionResponseDigest(
    binding.resolvedProjection,
    binding.canonicalLocation
  )
  if (binding.responseDigest !== expectedDigest) {
    add("OTO_RESOLUTION_DIGEST_MISMATCH")
  }

  return Object.freeze({
    current: reasons.length === 0,
    reasons: Object.freeze(reasons),
  })
}
