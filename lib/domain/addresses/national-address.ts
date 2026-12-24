import { z } from "zod"

import {
  addressCaptureSourceSchema,
  addressCoordinatesSchema,
  canonicalLocationSchema,
  locationKeySchema,
  type AddressCaptureSource,
  type CanonicalLocation,
} from "@/lib/domain/addresses/canonical-location"

export const ADDRESS_VERIFICATION_STATES = Object.freeze([
  "NEEDS_RECONFIRMATION",
  "STRUCTURE_VALID",
  "SPL_VERIFIED",
  "REVOKED_OR_STALE",
] as const)

export type AddressVerificationState =
  (typeof ADDRESS_VERIFICATION_STATES)[number]

export const shortAddressSchema = z
  .object({
    mode: z.literal("SHORT_ADDRESS"),
    shortAddressCode: z.string().regex(/^[A-Z]{4}[0-9]{4}$/),
  })
  .strict()

export const fullNationalAddressSchema = z
  .object({
    mode: z.literal("FULL_NATIONAL_ADDRESS"),
    buildingNumber: z.string().regex(/^[0-9]{4}$/),
    street: z.string().trim().min(1),
    additionalNumber: z.string().regex(/^[0-9]{4}$/),
    districtKey: locationKeySchema,
    cityKey: locationKeySchema,
    postalCode: z.string().regex(/^[0-9]{5}$/),
  })
  .strict()

export const nationalAddressSchema = z.discriminatedUnion("mode", [
  shortAddressSchema,
  fullNationalAddressSchema,
])

const nationalAddressCaptureShape = {
  captureSource: addressCaptureSourceSchema,
  location: canonicalLocationSchema,
  nationalAddress: nationalAddressSchema,
  coordinates: addressCoordinatesSchema.optional(),
} as const

export const nationalAddressCaptureInputSchema = z
  .object(nationalAddressCaptureShape)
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

export type ShortAddress = z.infer<typeof shortAddressSchema>
export type FullNationalAddress = z.infer<typeof fullNationalAddressSchema>
export type NationalAddress = z.infer<typeof nationalAddressSchema>
export type NationalAddressCaptureInput = z.infer<
  typeof nationalAddressCaptureInputSchema
>

export function isNationalAddressConsistentWithLocation(
  location: CanonicalLocation,
  nationalAddress: NationalAddress
): boolean {
  return (
    nationalAddress.mode === "SHORT_ADDRESS" ||
    (nationalAddress.cityKey === location.cityKey &&
      nationalAddress.districtKey === location.districtKey)
  )
}

/**
 * This function may only be called after structural schema validation.
 * Capture provenance never grants SPL verification authority.
 */
export function initialVerificationStateForStructurallyValidCapture(
  captureSource: AddressCaptureSource
): Exclude<AddressVerificationState, "SPL_VERIFIED" | "REVOKED_OR_STALE"> {
  return captureSource === "LEGACY_MIGRATION"
    ? "NEEDS_RECONFIRMATION"
    : "STRUCTURE_VALID"
}
