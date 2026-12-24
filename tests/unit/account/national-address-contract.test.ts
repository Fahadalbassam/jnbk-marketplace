import { describe, expect, it } from "vitest"

import { operationalAddressCaptureInputSchema } from "@/lib/account/addresses/types"
import {
  addressCoordinatesSchema,
  canonicalLocationSchema,
} from "@/lib/domain/addresses/canonical-location"
import {
  fullNationalAddressSchema,
  initialVerificationStateForStructurallyValidCapture,
  nationalAddressCaptureInputSchema,
  shortAddressSchema,
} from "@/lib/domain/addresses/national-address"

const location = {
  countryCode: "SA" as const,
  regionKey: "riyadh-region",
  cityKey: "riyadh",
  districtKey: "al-olaya",
  catalogSource: "JNBK_SA_LOCATION_CATALOG" as const,
  catalogRevision: "jnbk-sa-catalog-2026-08",
}

const fullAddress = {
  mode: "FULL_NATIONAL_ADDRESS" as const,
  buildingNumber: "3474",
  street: "Abi Almahdi Street",
  additionalNumber: "7026",
  districtKey: "al-olaya",
  cityKey: "riyadh",
  postalCode: "12221",
}

describe("National Address contracts", () => {
  it("accepts only the source-grounded full National Address structure", () => {
    expect(fullNationalAddressSchema.safeParse(fullAddress).success).toBe(true)

    for (const patch of [
      { buildingNumber: "347" },
      { buildingNumber: "٣٤٧٤" },
      { additionalNumber: "702" },
      { postalCode: "1222" },
      { postalCode: "1222A" },
      { street: "" },
    ]) {
      expect(
        fullNationalAddressSchema.safeParse({ ...fullAddress, ...patch })
          .success
      ).toBe(false)
    }
  })

  it("accepts exactly four ASCII letters followed by four digits for short address", () => {
    expect(
      shortAddressSchema.safeParse({
        mode: "SHORT_ADDRESS",
        shortAddressCode: "RHOD3474",
      }).success
    ).toBe(true)

    for (const shortAddressCode of [
      "rhod3474",
      "RHO3474",
      "RHOD347",
      "3474RHOD",
      "RHO-3474",
      "رهود3474",
    ]) {
      expect(
        shortAddressSchema.safeParse({
          mode: "SHORT_ADDRESS",
          shortAddressCode,
        }).success
      ).toBe(false)
    }
  })

  it("keeps catalog keys as identity and rejects display labels or provider IDs", () => {
    expect(canonicalLocationSchema.safeParse(location).success).toBe(true)
    expect(
      canonicalLocationSchema.safeParse({
        ...location,
        cityLabelEn: "Riyadh",
      }).success
    ).toBe(false)
    expect(
      canonicalLocationSchema.safeParse({ ...location, otoCityId: "12" })
        .success
    ).toBe(false)
  })

  it("requires paired, bounded coordinates with provenance", () => {
    const coordinates = {
      latitude: 24.7136,
      longitude: 46.6753,
      provenance: { source: "MAP_SELECTION" as const },
    }
    expect(addressCoordinatesSchema.safeParse(coordinates).success).toBe(true)
    expect(
      addressCoordinatesSchema.safeParse({
        latitude: coordinates.latitude,
        provenance: coordinates.provenance,
      }).success
    ).toBe(false)
    expect(
      addressCoordinatesSchema.safeParse({
        latitude: 91,
        longitude: 46,
        provenance: coordinates.provenance,
      }).success
    ).toBe(false)
    expect(
      addressCoordinatesSchema.safeParse({
        latitude: 24,
        longitude: 46,
      }).success
    ).toBe(false)
  })

  it("requires full-address keys to match canonical location identity", () => {
    expect(
      nationalAddressCaptureInputSchema.safeParse({
        captureSource: "MANUAL",
        location,
        nationalAddress: fullAddress,
      }).success
    ).toBe(true)
    expect(
      nationalAddressCaptureInputSchema.safeParse({
        captureSource: "MANUAL",
        location,
        nationalAddress: { ...fullAddress, cityKey: "jeddah" },
      }).success
    ).toBe(false)
  })

  it("never turns capture provenance into SPL verification", () => {
    for (const source of [
      "MANUAL",
      "SHORT_ADDRESS",
      "MAP_SELECTION",
      "LOCATION_SUGGESTION",
    ] as const) {
      expect(initialVerificationStateForStructurallyValidCapture(source)).toBe(
        "STRUCTURE_VALID"
      )
    }
    expect(
      initialVerificationStateForStructurallyValidCapture("LEGACY_MIGRATION")
    ).toBe("NEEDS_RECONFIRMATION")
  })

  it("rejects client verification flags and all provider identifiers", () => {
    const capture = {
      purpose: "buyer_destination" as const,
      contact: {
        name: "Recipient",
        canonicalSaudiPhone: "+966551234567",
      },
      captureSource: "SHORT_ADDRESS" as const,
      location,
      nationalAddress: {
        mode: "SHORT_ADDRESS" as const,
        shortAddressCode: "RHOD3474",
      },
    }
    expect(
      operationalAddressCaptureInputSchema.safeParse(capture).success
    ).toBe(true)

    for (const forbidden of [
      { verificationState: "SPL_VERIFIED" },
      { splVerified: true },
      { otoId: "oto-1" },
      { deliveryOptionId: "delivery-1" },
      { googlePlaceId: "google-1" },
      { splProviderId: "spl-1" },
    ]) {
      expect(
        operationalAddressCaptureInputSchema.safeParse({
          ...capture,
          ...forbidden,
        }).success
      ).toBe(false)
    }
  })
})
