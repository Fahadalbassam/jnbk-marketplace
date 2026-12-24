import { describe, expect, it } from "vitest"

import {
  CURRENT_OTO_RESOLUTION_POLICY,
  createOtoAddressResolutionBinding,
  evaluateCurrentOtoResolutionBinding,
} from "@/lib/account/addresses/provider-binding"
import {
  operationalAddressCaptureInputSchema,
  operationalShortAddressCaptureCommandSchema,
} from "@/lib/account/addresses/types"
import {
  FIXED_TIME,
  BUYER_PHONE,
  createOperationalAddress,
  createOtoResolutionBinding,
  createOtoShortAddressProjection,
} from "@/tests/unit/account/operational-address-fixtures"

function evaluation(
  binding = createOtoResolutionBinding(),
  address = createOperationalAddress()
) {
  if (address.nationalAddress.mode !== "SHORT_ADDRESS") {
    throw new TypeError("Binding evaluation fixture requires short address")
  }
  return evaluateCurrentOtoResolutionBinding({
    binding,
    address: {
      addressId: address.addressId,
      addressVersion: address.addressVersion,
      locationRevision: address.locationRevision,
      shortAddressCode: address.nationalAddress.shortAddressCode,
      canonicalLocation: address.location,
    },
    currentPolicy: CURRENT_OTO_RESOLUTION_POLICY,
    evaluatedAt: FIXED_TIME,
  })
}

describe("OTO operational resolution binding", () => {
  it("accepts an exact current server-owned binding", () => {
    const binding = createOtoResolutionBinding()
    expect(evaluation(binding)).toEqual({ current: true, reasons: [] })
    expect(Object.isFrozen(binding)).toBe(true)
    expect(Object.isFrozen(binding.resolvedProjection.city)).toBe(true)
  })

  it("refuses to rebind resolved facts to a different short code", () => {
    const address = createOperationalAddress()
    if (address.nationalAddress.mode !== "SHORT_ADDRESS") return
    const shortAddressCode = address.nationalAddress.shortAddressCode
    expect(() =>
      createOtoAddressResolutionBinding({
        address: {
          addressId: address.addressId,
          addressVersion: address.addressVersion,
          locationRevision: address.locationRevision,
          shortAddressCode,
          canonicalLocation: address.location,
        },
        projection: createOtoShortAddressProjection({
          normalizedShortAddressCode: "RGUC8214",
        }),
        resolvedAt: "2026-08-13T21:00:00.000Z",
        policyValidUntil: "2026-08-21T21:00:00.000Z",
      })
    ).toThrow(/cannot be rebound/i)
  })

  it.each(["STALE", "REVOKED"] as const)("rejects %s status", (status) => {
    const binding = createOtoResolutionBinding(undefined, { status })
    expect(evaluation(binding).reasons.map(({ code }) => code)).toContain(
      "OTO_RESOLUTION_STATUS_INVALID"
    )
  })

  it("rejects missing and mismatched immutable source facts", () => {
    expect(
      evaluateCurrentOtoResolutionBinding({
        binding: null,
        address: {
          addressId: "address-1",
          addressVersion: 3,
          locationRevision: "location-3",
          shortAddressCode: "RHOD3474",
          canonicalLocation: createOperationalAddress().location,
        },
        currentPolicy: CURRENT_OTO_RESOLUTION_POLICY,
        evaluatedAt: FIXED_TIME,
      }).reasons
    ).toEqual([{ code: "OTO_RESOLUTION_MISSING" }])

    const binding = createOtoResolutionBinding(undefined, {
      addressId: "another-address",
      addressVersion: 4,
      locationRevision: "another-location",
      normalizedShortAddressCode: "RGUC8214",
    })
    expect(evaluation(binding).reasons.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        "OTO_RESOLUTION_ADDRESS_MISMATCH",
        "OTO_RESOLUTION_VERSION_MISMATCH",
        "OTO_RESOLUTION_SHORT_CODE_MISMATCH",
      ])
    )
  })

  it("rejects expired and impossible timestamps", () => {
    const expired = createOtoResolutionBinding(undefined, {
      resolvedAt: "2026-08-07T00:00:00.000Z",
      createdAt: "2026-08-07T00:00:00.000Z",
      updatedAt: "2026-08-07T00:00:00.000Z",
      policyValidUntil: FIXED_TIME,
    })
    expect(evaluation(expired).reasons.map(({ code }) => code)).toContain(
      "OTO_RESOLUTION_EXPIRED"
    )

    const future = createOtoResolutionBinding(undefined, {
      resolvedAt: "2026-08-15T00:00:00.000Z",
      updatedAt: "2026-08-15T00:00:00.000Z",
      policyValidUntil: "2026-08-22T00:00:00.000Z",
    })
    expect(evaluation(future).reasons.map(({ code }) => code)).toContain(
      "OTO_RESOLUTION_TIMESTAMP_INVALID"
    )
  })

  it("enforces the exact seven-day current policy validity", () => {
    const extended = createOtoResolutionBinding(undefined, {
      policyValidUntil: "2026-08-21T21:00:00.000Z",
    })
    expect(evaluation(extended).reasons.map(({ code }) => code)).toContain(
      "OTO_RESOLUTION_TIMESTAMP_INVALID"
    )

    const address = createOperationalAddress()
    if (address.nationalAddress.mode !== "SHORT_ADDRESS") return
    const shortAddressCode = address.nationalAddress.shortAddressCode
    expect(() =>
      createOtoAddressResolutionBinding({
        address: {
          addressId: address.addressId,
          addressVersion: address.addressVersion,
          locationRevision: address.locationRevision,
          shortAddressCode,
          canonicalLocation: address.location,
        },
        projection: createOtoShortAddressProjection(),
        resolvedAt: "2026-08-13T21:00:00.000Z",
        policyValidUntil: "2026-08-21T21:00:00.000Z",
      })
    ).toThrow(/exactly 7 days/i)
  })

  it("rejects contract and digest mismatches", () => {
    const contract = createOtoResolutionBinding(undefined, {
      providerContractVersion: "oto-short-address-old",
    })
    expect(evaluation(contract).reasons.map(({ code }) => code)).toContain(
      "OTO_RESOLUTION_CONTRACT_MISMATCH"
    )

    const digest = createOtoResolutionBinding(undefined, {
      responseDigest: "0".repeat(64),
    })
    expect(evaluation(digest).reasons.map(({ code }) => code)).toContain(
      "OTO_RESOLUTION_DIGEST_MISMATCH"
    )
  })

  it("rejects canonical-location and provider-projection mismatches", () => {
    const location = createOtoResolutionBinding(undefined, {
      canonicalLocation: {
        ...createOperationalAddress().location,
        cityKey: "jeddah",
      },
    })
    expect(evaluation(location).reasons.map(({ code }) => code)).toContain(
      "OTO_RESOLUTION_LOCATION_MISMATCH"
    )

    const invalidProjection = createOtoResolutionBinding(undefined, {
      resolvedProjection: {
        ...createOtoResolutionBinding().resolvedProjection,
        city: { providerId: 1, name: "" },
      },
    })
    expect(
      evaluation(invalidProjection).reasons.map(({ code }) => code)
    ).toContain("OTO_RESOLUTION_PROJECTION_INVALID")
  })

  it("isolates provider IDs from canonical location and all client inputs", () => {
    const binding = createOtoResolutionBinding()
    expect(binding.resolvedProjection.city.providerId).toBe(1)
    expect(JSON.stringify(binding.canonicalLocation)).not.toMatch(
      /providerId|cityID|districtID|stateID|oto/i
    )

    const command = {
      purpose: "buyer_destination",
      label: "Home",
      contact: { name: "Recipient", canonicalSaudiPhone: BUYER_PHONE },
      shortAddressCode: " rhod3474 ",
    }
    expect(operationalShortAddressCaptureCommandSchema.parse(command)).toEqual({
      ...command,
      shortAddressCode: "RHOD3474",
    })

    for (const forbidden of [
      { provider: "OTO" },
      { providerId: 1 },
      { cityID: 1 },
      { districtID: 2 },
      { resolutionStatus: "RESOLVED" },
      { verificationState: "SPL_VERIFIED" },
      { readiness: true },
      { deliveryOptionId: "1" },
      { brandName: "Seller" },
      { storeName: "Seller" },
    ]) {
      expect(
        operationalShortAddressCaptureCommandSchema.safeParse({
          ...command,
          ...forbidden,
        }).success
      ).toBe(false)
      expect(
        operationalAddressCaptureInputSchema.safeParse({
          purpose: "buyer_destination",
          contact: command.contact,
          captureSource: "SHORT_ADDRESS",
          location: createOperationalAddress().location,
          nationalAddress: {
            mode: "SHORT_ADDRESS",
            shortAddressCode: "RHOD3474",
          },
          ...forbidden,
        }).success
      ).toBe(false)
    }
  })
})
