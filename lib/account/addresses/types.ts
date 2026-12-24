import { z } from "zod"

import {
  addressCaptureSourceSchema,
  addressCoordinatesSchema,
  canonicalLocationSchema,
  type AddressCaptureSource,
  type AddressCoordinates,
  type CanonicalLocation,
} from "@/lib/domain/addresses/canonical-location"
import {
  nationalAddressSchema,
  type AddressVerificationState,
  type NationalAddress,
} from "@/lib/domain/addresses/national-address"

export const OPERATIONAL_ADDRESS_SCHEMA_VERSION = 2 as const
export const ADDRESS_READINESS_POLICY_VERSION =
  "operational-address-readiness-v2" as const

export const OPERATIONAL_ADDRESS_PURPOSES = Object.freeze([
  "buyer_destination",
  "seller_origin",
] as const)

export const OPERATIONAL_ADDRESS_STATES = Object.freeze([
  "active",
  "superseded",
  "deleted",
] as const)

export type OperationalAddressPurpose =
  (typeof OPERATIONAL_ADDRESS_PURPOSES)[number]
export type OperationalAddressState =
  (typeof OPERATIONAL_ADDRESS_STATES)[number]

const CANONICAL_SAUDI_MOBILE = /^\+9665[0-9]{8}$/

export const canonicalSaudiAddressPhoneSchema = z
  .string()
  .regex(CANONICAL_SAUDI_MOBILE)

export const operationalAddressContactInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    canonicalSaudiPhone: canonicalSaudiAddressPhoneSchema,
  })
  .strict()

export const operationalShortAddressCaptureCommandSchema = z
  .object({
    purpose: z.enum(OPERATIONAL_ADDRESS_PURPOSES),
    label: z.string().trim().min(1).max(80),
    contact: operationalAddressContactInputSchema,
    shortAddressCode: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .pipe(z.string().regex(/^[A-Z]{4}[0-9]{4}$/)),
  })
  .strict()

export const operationalAddressCaptureInputSchema = z
  .object({
    purpose: z.enum(OPERATIONAL_ADDRESS_PURPOSES),
    contact: operationalAddressContactInputSchema,
    captureSource: addressCaptureSourceSchema,
    location: canonicalLocationSchema,
    nationalAddress: nationalAddressSchema,
    coordinates: addressCoordinatesSchema.optional(),
  })
  .strict()
  .superRefine((input, context) => {
    if (
      input.nationalAddress.mode === "FULL_NATIONAL_ADDRESS" &&
      (input.nationalAddress.cityKey !== input.location.cityKey ||
        input.nationalAddress.districtKey !== input.location.districtKey)
    ) {
      context.addIssue({
        code: "custom",
        path: ["nationalAddress"],
        message:
          "National Address location keys must match the canonical location.",
      })
    }
  })

export type OperationalAddressCaptureInput = z.infer<
  typeof operationalAddressCaptureInputSchema
>
export type OperationalShortAddressCaptureCommand = z.infer<
  typeof operationalShortAddressCaptureCommandSchema
>

export type OperationalAddressContact = Readonly<{
  name: string
  canonicalSaudiPhone: string
  maskedPhone: string
}>

export type OperationalAddressV2 = Readonly<{
  addressId: string
  ownerUserId: string
  purpose: OperationalAddressPurpose
  schemaVersion: typeof OPERATIONAL_ADDRESS_SCHEMA_VERSION
  addressVersion: number
  locationRevision: string
  readinessPolicyVersion: typeof ADDRESS_READINESS_POLICY_VERSION
  contact: OperationalAddressContact
  captureSource: AddressCaptureSource
  location: CanonicalLocation
  nationalAddress: NationalAddress
  coordinates: AddressCoordinates | null
  state: OperationalAddressState
  isDefault: boolean
  verificationState: AddressVerificationState
  createdAt: string
  updatedAt: string
}>

export type OperationalAddressV2Client = Readonly<
  Omit<OperationalAddressV2, "ownerUserId">
>

export type ListingOriginBindingV1 = Readonly<{
  addressId: string
  addressVersion: number
  locationRevision: string
  readinessPolicyVersion: typeof ADDRESS_READINESS_POLICY_VERSION
}>

export function isCanonicalSaudiAddressPhone(value: string): boolean {
  return CANONICAL_SAUDI_MOBILE.test(value)
}

export function maskOperationalAddressPhone(canonicalPhone: string): string {
  if (!isCanonicalSaudiAddressPhone(canonicalPhone)) {
    throw new TypeError("Canonical Saudi address phone is invalid")
  }
  return `+9665****${canonicalPhone.slice(-4)}`
}

export function toListingOriginBinding(
  address: OperationalAddressV2
): ListingOriginBindingV1 {
  return Object.freeze({
    addressId: address.addressId,
    addressVersion: address.addressVersion,
    locationRevision: address.locationRevision,
    readinessPolicyVersion: address.readinessPolicyVersion,
  })
}
