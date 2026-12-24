import { describe, expect, it } from "vitest"

import {
  createBuyerDestinationSnapshot,
  createSellerOriginSnapshot,
} from "@/lib/account/addresses/snapshot"
import type { OperationalAddressV2 } from "@/lib/account/addresses/types"
import {
  FIXED_TIME,
  buyerReadinessInput,
  createOperationalAddress,
  createOtoResolutionBinding,
  sellerReadinessInput,
} from "@/tests/unit/account/operational-address-fixtures"

describe("operational address snapshots", () => {
  it("deep-copies and freezes a ready buyer destination", () => {
    const address = createOperationalAddress()
    const baseReadinessInput = buyerReadinessInput(address)
    const mutableBinding = JSON.parse(
      JSON.stringify(baseReadinessInput.otoResolutionBinding)
    ) as NonNullable<typeof baseReadinessInput.otoResolutionBinding>
    const readinessInput = {
      ...baseReadinessInput,
      otoResolutionBinding: mutableBinding,
    }
    const result = createBuyerDestinationSnapshot({
      ...readinessInput,
      capturedAt: FIXED_TIME,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const originalName = result.value.destination.contact.name
    ;(address.contact as { name: string }).name = "Mutated recipient"
    ;(address.location as { cityKey: string }).cityKey = "mutated-city"
    ;(address.coordinates!.provenance as { source: string }).source = "MANUAL"
    ;(
      readinessInput.otoResolutionBinding!.resolvedProjection.city as {
        name: string
      }
    ).name = "Mutated provider city"

    expect(result.value.destination.contact.name).toBe(originalName)
    expect(result.value.destination.location.cityKey).toBe("riyadh")
    expect(result.value.destination.coordinates?.provenance.source).toBe(
      "SHORT_ADDRESS"
    )
    expect(
      result.value.destination.otoResolution.resolvedProjection.city.name
    ).toBe("Riyadh")
    expect(Object.isFrozen(result.value)).toBe(true)
    expect(Object.isFrozen(result.value.source)).toBe(true)
    expect(Object.isFrozen(result.value.destination)).toBe(true)
    expect(Object.isFrozen(result.value.destination.contact)).toBe(true)
    expect(Object.isFrozen(result.value.destination.location)).toBe(true)
    expect(Object.isFrozen(result.value.destination.nationalAddress)).toBe(true)
    expect(
      Object.isFrozen(result.value.destination.coordinates?.provenance)
    ).toBe(true)
    expect(Object.isFrozen(result.value.destination.otoResolution)).toBe(true)
    expect(
      Object.isFrozen(
        result.value.destination.otoResolution.resolvedProjection.city
      )
    ).toBe(true)
    expect(JSON.stringify(result.value)).not.toMatch(
      /rawResponse|deliveryOptionId|shipmentId|otoId|brand|storeName|otp|token/i
    )
  })

  it("copies seller identity and exact evidence facts", () => {
    const input = sellerReadinessInput()
    const result = createSellerOriginSnapshot({
      ...input,
      capturedAt: FIXED_TIME,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.value).toMatchObject({
      snapshotVersion: 2,
      purpose: "seller_origin",
      sellerUserId: input.sellerUserId,
      source: {
        addressId: input.address.addressId,
        addressVersion: input.address.addressVersion,
        locationRevision: input.address.locationRevision,
      },
      phoneEvidence: {
        canonicalPhoneDigest: input.currentPhoneEvidence?.canonicalPhoneDigest,
        phoneDigestVersion: 1,
        evidenceVersion: 1,
      },
    })
    expect(Object.isFrozen(result.value.phoneEvidence)).toBe(true)
  })

  it("refuses snapshots when readiness fails", () => {
    const notReadyAddress = createOperationalAddress({
      verificationState: "NEEDS_RECONFIRMATION",
    })
    const buyer = createBuyerDestinationSnapshot({
      ...buyerReadinessInput(notReadyAddress),
      capturedAt: FIXED_TIME,
    })
    expect(buyer).toEqual({
      ok: false,
      reasons: [{ code: "ADDRESS_NEEDS_RECONFIRMATION" }],
    })

    const seller = createSellerOriginSnapshot({
      ...sellerReadinessInput({ currentPhoneEvidence: null }),
      capturedAt: FIXED_TIME,
    })
    expect(seller.ok).toBe(false)
    if (!seller.ok) {
      expect(seller.reasons.map(({ code }) => code)).toContain(
        "PHONE_EVIDENCE_MISSING"
      )
    }

    const missingBinding = createBuyerDestinationSnapshot({
      ...buyerReadinessInput(createOperationalAddress(), {
        otoResolutionBinding: null,
      }),
      capturedAt: FIXED_TIME,
    })
    expect(missingBinding.ok).toBe(false)
    if (!missingBinding.ok) {
      expect(missingBinding.reasons.map(({ code }) => code)).toContain(
        "OTO_RESOLUTION_MISSING"
      )
    }

    const staleBinding = createBuyerDestinationSnapshot({
      ...buyerReadinessInput(createOperationalAddress(), {
        otoResolutionBinding: createOtoResolutionBinding(undefined, {
          status: "STALE",
        }),
      }),
      capturedAt: FIXED_TIME,
    })
    expect(staleBinding.ok).toBe(false)
    if (!staleBinding.ok) {
      expect(staleBinding.reasons.map(({ code }) => code)).toContain(
        "OTO_RESOLUTION_STATUS_INVALID"
      )
    }
  })

  it("does not retain a mutable source object by type or reference", () => {
    const address: OperationalAddressV2 = createOperationalAddress({
      nationalAddress: {
        mode: "SHORT_ADDRESS",
        shortAddressCode: "RHOD3474",
      },
    })
    const result = createBuyerDestinationSnapshot({
      ...buyerReadinessInput(address),
      capturedAt: FIXED_TIME,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.value.destination).not.toBe(address)
    expect(result.value.destination.contact).not.toBe(address.contact)
    expect(result.value.destination.location).not.toBe(address.location)
    expect(result.value.destination.nationalAddress).not.toBe(
      address.nationalAddress
    )
    expect(result.value.destination.coordinates).not.toBe(address.coordinates)
  })

  it("rejects an invalid server capture timestamp", () => {
    const result = createBuyerDestinationSnapshot({
      ...buyerReadinessInput(),
      capturedAt: "not-a-time",
    })
    expect(result).toEqual({
      ok: false,
      reasons: [{ code: "CAPTURE_TIME_INVALID" }],
    })
  })
})
