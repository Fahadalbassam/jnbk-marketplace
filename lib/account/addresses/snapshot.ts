import {
  evaluateBuyerDestinationReadiness,
  evaluateSellerOriginReadiness,
  type AddressReadinessReason,
  type BuyerDestinationReadinessInput,
  type SellerOriginReadinessInput,
} from "@/lib/account/addresses/readiness"
import type { OtoAddressResolutionBindingV1 } from "@/lib/account/addresses/provider-binding"
import type { OtoShortAddressProjection } from "@/lib/account/addresses/oto-short-address-contract"
import type { OperationalAddressContact } from "@/lib/account/addresses/types"
import type {
  AddressCoordinates,
  CanonicalLocation,
} from "@/lib/domain/addresses/canonical-location"
import type { NationalAddress } from "@/lib/domain/addresses/national-address"

export const ADDRESS_SNAPSHOT_VERSION = 2 as const

type AddressSnapshotSource = Readonly<{
  addressId: string
  addressVersion: number
  locationRevision: string
  capturedAt: string
  readinessPolicyVersion: string
  catalogSource: string
  catalogRevision: string
}>

type AddressSnapshotBody = Readonly<{
  contact: OperationalAddressContact
  location: CanonicalLocation
  nationalAddress: NationalAddress
  coordinates: AddressCoordinates | null
  otoResolution: OtoResolutionSnapshotV1
}>

export type OtoResolutionSnapshotV1 = Readonly<{
  provider: "OTO"
  bindingVersion: number
  providerContractVersion: string
  mappingVersion: string
  normalizedShortAddressCode: string
  responseDigest: string
  responseDigestVersion: string
  resolvedAt: string
  policyValidUntil: string
  resolvedProjection: OtoShortAddressProjection
}>

export type BuyerDestinationSnapshotV2 = Readonly<{
  snapshotVersion: typeof ADDRESS_SNAPSHOT_VERSION
  purpose: "buyer_destination"
  source: AddressSnapshotSource
  destination: AddressSnapshotBody
}>

export type SellerOriginSnapshotV2 = Readonly<{
  snapshotVersion: typeof ADDRESS_SNAPSHOT_VERSION
  purpose: "seller_origin"
  sellerUserId: string
  source: AddressSnapshotSource
  origin: AddressSnapshotBody
  phoneEvidence: Readonly<{
    canonicalPhoneDigest: string
    phoneDigestVersion: number
    evidenceVersion: number
    verifiedAt: string
    expiresAt: string | null
  }>
}>

export type AddressSnapshotFailureReason =
  AddressReadinessReason | Readonly<{ code: "CAPTURE_TIME_INVALID" }>

export type AddressSnapshotResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{
      ok: false
      reasons: readonly AddressSnapshotFailureReason[]
    }>

function copyContact(
  contact: OperationalAddressContact
): OperationalAddressContact {
  return Object.freeze({
    name: contact.name,
    canonicalSaudiPhone: contact.canonicalSaudiPhone,
    maskedPhone: contact.maskedPhone,
  })
}

function copyLocation(location: CanonicalLocation): CanonicalLocation {
  return Object.freeze({
    countryCode: location.countryCode,
    regionKey: location.regionKey,
    cityKey: location.cityKey,
    districtKey: location.districtKey,
    catalogSource: location.catalogSource,
    catalogRevision: location.catalogRevision,
  })
}

function copyNationalAddress(address: NationalAddress): NationalAddress {
  return address.mode === "SHORT_ADDRESS"
    ? Object.freeze({
        mode: address.mode,
        shortAddressCode: address.shortAddressCode,
      })
    : Object.freeze({
        mode: address.mode,
        buildingNumber: address.buildingNumber,
        street: address.street,
        additionalNumber: address.additionalNumber,
        districtKey: address.districtKey,
        cityKey: address.cityKey,
        postalCode: address.postalCode,
      })
}

function copyCoordinates(
  coordinates: AddressCoordinates | null
): AddressCoordinates | null {
  if (!coordinates) return null
  return Object.freeze({
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
    provenance: Object.freeze({ source: coordinates.provenance.source }),
  })
}

function copyOtoProjection(
  projection: OtoShortAddressProjection
): OtoShortAddressProjection {
  return Object.freeze({
    provider: projection.provider,
    contractVersion: projection.contractVersion,
    normalizedShortAddressCode: projection.normalizedShortAddressCode,
    countryCode: projection.countryCode,
    ...(projection.region
      ? {
          region: Object.freeze({
            ...(projection.region.providerId !== undefined
              ? { providerId: projection.region.providerId }
              : {}),
            ...(projection.region.name !== undefined
              ? { name: projection.region.name }
              : {}),
            ...(projection.region.providerShortCode !== undefined
              ? { providerShortCode: projection.region.providerShortCode }
              : {}),
          }),
        }
      : {}),
    city: Object.freeze({
      providerId: projection.city.providerId,
      name: projection.city.name,
    }),
    district: Object.freeze({
      providerId: projection.district.providerId,
      name: projection.district.name,
    }),
    nationalAddress: Object.freeze({ ...projection.nationalAddress }),
    coordinates: projection.coordinates
      ? Object.freeze({ ...projection.coordinates })
      : null,
  })
}

function copyOtoResolution(
  binding: OtoAddressResolutionBindingV1
): OtoResolutionSnapshotV1 {
  return Object.freeze({
    provider: binding.provider,
    bindingVersion: binding.bindingVersion,
    providerContractVersion: binding.providerContractVersion,
    mappingVersion: binding.mappingVersion,
    normalizedShortAddressCode: binding.normalizedShortAddressCode,
    responseDigest: binding.responseDigest,
    responseDigestVersion: binding.responseDigestVersion,
    resolvedAt: binding.resolvedAt,
    policyValidUntil: binding.policyValidUntil,
    resolvedProjection: copyOtoProjection(binding.resolvedProjection),
  })
}

function copySource(
  input: BuyerDestinationReadinessInput,
  capturedAt: string
): AddressSnapshotSource {
  return Object.freeze({
    addressId: input.address.addressId,
    addressVersion: input.address.addressVersion,
    locationRevision: input.address.locationRevision,
    capturedAt,
    readinessPolicyVersion: input.address.readinessPolicyVersion,
    catalogSource: input.address.location.catalogSource,
    catalogRevision: input.address.location.catalogRevision,
  })
}

function copyBody(input: BuyerDestinationReadinessInput): AddressSnapshotBody {
  if (!input.otoResolutionBinding) {
    throw new TypeError("A ready address must have an OTO resolution binding")
  }
  return Object.freeze({
    contact: copyContact(input.address.contact),
    location: copyLocation(input.address.location),
    nationalAddress: copyNationalAddress(input.address.nationalAddress),
    coordinates: copyCoordinates(input.address.coordinates),
    otoResolution: copyOtoResolution(input.otoResolutionBinding),
  })
}

function invalidCaptureTime(capturedAt: string): boolean {
  return !Number.isFinite(Date.parse(capturedAt))
}

function snapshotFailure(
  reasons: readonly AddressSnapshotFailureReason[]
): AddressSnapshotResult<never> {
  return Object.freeze({ ok: false, reasons: Object.freeze([...reasons]) })
}

export function createBuyerDestinationSnapshot(
  input: BuyerDestinationReadinessInput & Readonly<{ capturedAt: string }>
): AddressSnapshotResult<BuyerDestinationSnapshotV2> {
  const readiness = evaluateBuyerDestinationReadiness(input)
  if (!readiness.readyForCommerce) {
    return snapshotFailure(readiness.reasons)
  }
  if (invalidCaptureTime(input.capturedAt)) {
    return snapshotFailure([Object.freeze({ code: "CAPTURE_TIME_INVALID" })])
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      snapshotVersion: ADDRESS_SNAPSHOT_VERSION,
      purpose: "buyer_destination",
      source: copySource(input, input.capturedAt),
      destination: copyBody(input),
    }),
  })
}

export function createSellerOriginSnapshot(
  input: SellerOriginReadinessInput & Readonly<{ capturedAt: string }>
): AddressSnapshotResult<SellerOriginSnapshotV2> {
  const readiness = evaluateSellerOriginReadiness(input)
  if (!readiness.readyForCommerce) {
    return snapshotFailure(readiness.reasons)
  }
  if (invalidCaptureTime(input.capturedAt)) {
    return snapshotFailure([Object.freeze({ code: "CAPTURE_TIME_INVALID" })])
  }

  const evidence = input.currentPhoneEvidence
  if (!evidence) {
    return snapshotFailure([Object.freeze({ code: "PHONE_EVIDENCE_MISSING" })])
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      snapshotVersion: ADDRESS_SNAPSHOT_VERSION,
      purpose: "seller_origin",
      sellerUserId: input.sellerUserId,
      source: copySource(input, input.capturedAt),
      origin: copyBody(input),
      phoneEvidence: Object.freeze({
        canonicalPhoneDigest: evidence.canonicalPhoneDigest,
        phoneDigestVersion: evidence.phoneDigestVersion,
        evidenceVersion: evidence.evidenceVersion,
        verifiedAt: evidence.verifiedAt,
        expiresAt: evidence.expiresAt,
      }),
    }),
  })
}
