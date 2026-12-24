import {
  ADDRESS_READINESS_POLICY_VERSION,
  OPERATIONAL_ADDRESS_SCHEMA_VERSION,
  maskOperationalAddressPhone,
  type OperationalAddressV2,
} from "@/lib/account/addresses/types"
import {
  CURRENT_OTO_RESOLUTION_POLICY,
  createOtoAddressResolutionBinding,
  type OtoAddressResolutionBindingV1,
} from "@/lib/account/addresses/provider-binding"
import {
  OTO_SHORT_ADDRESS_CONTRACT_VERSION,
  type OtoShortAddressProjection,
} from "@/lib/account/addresses/oto-short-address-contract"
import type {
  BuyerDestinationReadinessInput,
  SellerOriginReadinessInput,
} from "@/lib/account/addresses/readiness"

export const ADDRESS_OWNER_ID = "11111111-1111-4111-8111-111111111111"
export const BUYER_PHONE = "+966551234567"
export const SELLER_PHONE = "+966551234568"
export const SELLER_PHONE_DIGEST = "seller-phone-digest"
export const FIXED_TIME = "2026-08-14T00:00:00.000Z"

export function createOtoShortAddressProjection(
  overrides: Partial<OtoShortAddressProjection> = {}
): OtoShortAddressProjection {
  return {
    provider: "OTO",
    contractVersion: OTO_SHORT_ADDRESS_CONTRACT_VERSION,
    normalizedShortAddressCode: "RHOD3474",
    countryCode: "SA",
    region: {
      providerId: 2777018,
      name: "Riyadh Province",
      providerShortCode: "RYD",
    },
    city: { providerId: 1, name: "Riyadh" },
    district: { providerId: 2783096, name: "Al Olaya" },
    nationalAddress: {
      buildingNumber: "3474",
      street: "Abi Almahdi Street",
      additionalNumber: "7026",
      postalCode: "12221",
      formattedAddress:
        "3474, Abi Almahdi Street, 7026, Al Olaya, 12221, Riyadh, SA",
    },
    coordinates: { latitude: 24.7136, longitude: 46.6753 },
    ...overrides,
  }
}

export function createOperationalAddress(
  overrides: Partial<OperationalAddressV2> = {}
): OperationalAddressV2 {
  const canonicalSaudiPhone =
    overrides.contact?.canonicalSaudiPhone ?? BUYER_PHONE
  const defaultContact = {
    name: "Recipient",
    canonicalSaudiPhone,
    maskedPhone: maskOperationalAddressPhone(canonicalSaudiPhone),
  }
  const defaultLocation = {
    countryCode: "SA" as const,
    regionKey: "riyadh-region",
    cityKey: "riyadh",
    districtKey: "al-olaya",
    catalogSource: "JNBK_SA_LOCATION_CATALOG" as const,
    catalogRevision: "jnbk-sa-catalog-2026-08",
  }
  const defaultNationalAddress = {
    mode: "SHORT_ADDRESS" as const,
    shortAddressCode: "RHOD3474",
  }
  const defaultCoordinates = {
    latitude: 24.7136,
    longitude: 46.6753,
    provenance: { source: "SHORT_ADDRESS" as const },
  }

  return {
    addressId: "address-1",
    ownerUserId: ADDRESS_OWNER_ID,
    purpose: "buyer_destination",
    schemaVersion: OPERATIONAL_ADDRESS_SCHEMA_VERSION,
    addressVersion: 3,
    locationRevision: "location-3",
    readinessPolicyVersion: ADDRESS_READINESS_POLICY_VERSION,
    captureSource: "SHORT_ADDRESS",
    state: "active",
    isDefault: true,
    verificationState: "STRUCTURE_VALID",
    createdAt: "2026-08-13T00:00:00.000Z",
    updatedAt: "2026-08-13T12:00:00.000Z",
    ...overrides,
    contact: overrides.contact ?? defaultContact,
    location: overrides.location ?? defaultLocation,
    nationalAddress: overrides.nationalAddress ?? defaultNationalAddress,
    coordinates:
      overrides.coordinates === undefined
        ? defaultCoordinates
        : overrides.coordinates,
  }
}

export function createOtoResolutionBinding(
  address: OperationalAddressV2 = createOperationalAddress(),
  overrides: Partial<OtoAddressResolutionBindingV1> = {}
): OtoAddressResolutionBindingV1 {
  if (address.nationalAddress.mode !== "SHORT_ADDRESS") {
    throw new TypeError("OTO binding fixtures require a short address")
  }
  return Object.freeze({
    ...createOtoAddressResolutionBinding({
      address: {
        addressId: address.addressId,
        addressVersion: address.addressVersion,
        locationRevision: address.locationRevision,
        shortAddressCode: address.nationalAddress.shortAddressCode,
        canonicalLocation: address.location,
      },
      projection: createOtoShortAddressProjection({
        normalizedShortAddressCode: address.nationalAddress.shortAddressCode,
      }),
      resolvedAt: "2026-08-13T21:00:00.000Z",
      policyValidUntil: "2026-08-20T21:00:00.000Z",
    }),
    ...overrides,
  })
}

export function buyerReadinessInput(
  address: OperationalAddressV2 = createOperationalAddress(),
  overrides: Partial<BuyerDestinationReadinessInput> = {}
): BuyerDestinationReadinessInput {
  return {
    address,
    expectedOwnerUserId: ADDRESS_OWNER_ID,
    expectedAddressVersion: address.addressVersion,
    expectedLocationRevision: address.locationRevision,
    currentCatalog: {
      catalogSource: "JNBK_SA_LOCATION_CATALOG",
      catalogRevision: "jnbk-sa-catalog-2026-08",
    },
    otoResolutionBinding:
      address.nationalAddress.mode === "SHORT_ADDRESS"
        ? createOtoResolutionBinding(address)
        : null,
    currentOtoResolutionPolicy: CURRENT_OTO_RESOLUTION_POLICY,
    evaluatedAt: FIXED_TIME,
    ...overrides,
  }
}

export function sellerReadinessInput(
  overrides: Partial<SellerOriginReadinessInput> = {}
): SellerOriginReadinessInput {
  const address =
    overrides.address ??
    createOperationalAddress({
      purpose: "seller_origin",
      contact: {
        name: "Dispatch contact",
        canonicalSaudiPhone: SELLER_PHONE,
        maskedPhone: maskOperationalAddressPhone(SELLER_PHONE),
      },
    })
  return {
    ...buyerReadinessInput(address),
    sellerUserId: ADDRESS_OWNER_ID,
    sellerAccountEnabled: true,
    originPhoneDigest: SELLER_PHONE_DIGEST,
    currentPhoneEvidence: {
      ownerUserId: ADDRESS_OWNER_ID,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      source: "authentica",
      status: "CURRENT",
      canonicalPhoneDigest: SELLER_PHONE_DIGEST,
      phoneDigestVersion: 1,
      evidenceVersion: 1,
      verifiedAt: "2026-08-13T20:00:00.000Z",
      expiresAt: "2026-09-13T20:00:00.000Z",
    },
    currentPhoneEvidencePolicy: {
      purpose: "ACCOUNT_PRIMARY_PHONE",
      phoneDigestVersion: 1,
      evidenceVersion: 1,
    },
    evaluatedAt: FIXED_TIME,
    ...overrides,
    address,
  }
}
