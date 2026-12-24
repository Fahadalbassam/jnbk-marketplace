import { describe, expect, it } from "vitest"

import {
  evaluateBuyerDestinationReadiness,
  evaluateSellerOriginReadiness,
} from "@/lib/account/addresses/readiness"
import {
  toListingOriginBinding,
  type ListingOriginBindingV1,
  type OperationalAddressV2Client,
} from "@/lib/account/addresses/types"
import { mapAddressToV1 } from "@/lib/db/repositories/address-document"
import {
  ADDRESS_OWNER_ID,
  BUYER_PHONE,
  SELLER_PHONE,
  buyerReadinessInput,
  createOperationalAddress,
  createOtoResolutionBinding,
  sellerReadinessInput,
} from "@/tests/unit/account/operational-address-fixtures"

describe("operational address readiness", () => {
  it("requires current OTO resolution for STRUCTURE_VALID and SPL_VERIFIED", () => {
    for (const verificationState of [
      "STRUCTURE_VALID",
      "SPL_VERIFIED",
    ] as const) {
      const address = createOperationalAddress({ verificationState })
      const result = evaluateBuyerDestinationReadiness(
        buyerReadinessInput(address, { otoResolutionBinding: null })
      )
      expect(result.readyForCommerce).toBe(false)
      expect(result.reasons.map(({ code }) => code)).toContain(
        "OTO_RESOLUTION_MISSING"
      )
    }
  })

  it("rejects full National Address mode under the private-alpha policy", () => {
    const address = createOperationalAddress({
      captureSource: "MANUAL",
      nationalAddress: {
        mode: "FULL_NATIONAL_ADDRESS",
        buildingNumber: "3474",
        street: "Abi Almahdi Street",
        additionalNumber: "7026",
        districtKey: "al-olaya",
        cityKey: "riyadh",
        postalCode: "12221",
      },
    })
    const result = evaluateBuyerDestinationReadiness(
      buyerReadinessInput(address)
    )
    expect(result.readyForCommerce).toBe(false)
    expect(result.reasons.map(({ code }) => code)).toContain(
      "ADDRESS_MODE_NOT_SUPPORTED_BY_ALPHA_POLICY"
    )
  })

  it("allows a buyer recipient and phone to differ from account identity", () => {
    const accountPrimaryPhone = SELLER_PHONE
    const address = createOperationalAddress({
      contact: {
        name: "Different recipient",
        canonicalSaudiPhone: BUYER_PHONE,
        maskedPhone: "+9665****4567",
      },
    })
    expect(address.contact.canonicalSaudiPhone).not.toBe(accountPrimaryPhone)
    expect(
      evaluateBuyerDestinationReadiness(buyerReadinessInput(address))
    ).toEqual({
      readyForCommerce: true,
      policyVersion: "operational-address-readiness-v2",
      reasons: [],
    })
  })

  it.each([
    [{ purpose: "seller_origin" as const }, "PURPOSE_MISMATCH"],
    [{ state: "deleted" as const }, "ADDRESS_NOT_ACTIVE"],
    [
      { verificationState: "NEEDS_RECONFIRMATION" as const },
      "ADDRESS_NEEDS_RECONFIRMATION",
    ],
    [
      { verificationState: "REVOKED_OR_STALE" as const },
      "ADDRESS_REVOKED_OR_STALE",
    ],
  ])("returns finite buyer reason %s", (addressPatch, expectedReason) => {
    const result = evaluateBuyerDestinationReadiness(
      buyerReadinessInput(createOperationalAddress(addressPatch))
    )
    expect(result.readyForCommerce).toBe(false)
    expect(result.reasons.map(({ code }) => code)).toContain(expectedReason)
  })

  it("reports stale address, location, catalog, and policy bindings", () => {
    const address = createOperationalAddress()
    const result = evaluateBuyerDestinationReadiness(
      buyerReadinessInput(address, {
        expectedAddressVersion: 2,
        expectedLocationRevision: "location-2",
        currentCatalog: {
          catalogSource: "JNBK_SA_LOCATION_CATALOG",
          catalogRevision: "jnbk-sa-catalog-2026-09",
        },
      })
    )
    expect(result.reasons.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        "ADDRESS_VERSION_MISMATCH",
        "LOCATION_REVISION_MISMATCH",
        "CATALOG_REVISION_MISMATCH",
      ])
    )
  })

  it("requires exact current account-primary-phone evidence for seller origin", () => {
    expect(evaluateSellerOriginReadiness(sellerReadinessInput())).toEqual({
      readyForCommerce: true,
      policyVersion: "operational-address-readiness-v2",
      reasons: [],
    })
  })

  it("keeps a different pickup phone saveable but non-ready", () => {
    const result = evaluateSellerOriginReadiness(
      sellerReadinessInput({ originPhoneDigest: "different-phone-digest" })
    )
    expect(result.readyForCommerce).toBe(false)
    expect(result.reasons.map(({ code }) => code)).toContain(
      "ORIGIN_PHONE_DIGEST_MISMATCH"
    )
  })

  it("requires an exact seller-origin OTO binding", () => {
    const base = sellerReadinessInput()
    const result = evaluateSellerOriginReadiness(
      sellerReadinessInput({
        otoResolutionBinding: createOtoResolutionBinding(base.address, {
          addressVersion: base.address.addressVersion + 1,
        }),
      })
    )
    expect(result.readyForCommerce).toBe(false)
    expect(result.reasons.map(({ code }) => code)).toContain(
      "OTO_RESOLUTION_ADDRESS_MISMATCH"
    )
  })

  it.each(["SUPERSEDED", "REVOKED", "EXPIRED"] as const)(
    "rejects %s phone evidence",
    (status) => {
      const base = sellerReadinessInput()
      const result = evaluateSellerOriginReadiness(
        sellerReadinessInput({
          currentPhoneEvidence: {
            ...base.currentPhoneEvidence!,
            status,
          },
        })
      )
      expect(result.readyForCommerce).toBe(false)
      expect(result.reasons.map(({ code }) => code)).toContain(
        "PHONE_EVIDENCE_NOT_CURRENT"
      )
    }
  )

  it("rejects expired current evidence and a disabled seller", () => {
    const base = sellerReadinessInput()
    const result = evaluateSellerOriginReadiness(
      sellerReadinessInput({
        sellerAccountEnabled: false,
        currentPhoneEvidence: {
          ...base.currentPhoneEvidence!,
          expiresAt: "2026-08-13T23:59:59.000Z",
        },
      })
    )
    expect(result.reasons.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        "SELLER_ACCOUNT_NOT_ENABLED",
        "PHONE_EVIDENCE_EXPIRED",
      ])
    )
  })

  it("creates a PII-free listing-origin binding", () => {
    const binding = toListingOriginBinding(
      createOperationalAddress({ purpose: "seller_origin" })
    )
    expect(binding).toEqual({
      addressId: "address-1",
      addressVersion: 3,
      locationRevision: "location-3",
      readinessPolicyVersion: "operational-address-readiness-v2",
    })
    expect(Object.keys(binding).sort()).toEqual([
      "addressId",
      "addressVersion",
      "locationRevision",
      "readinessPolicyVersion",
    ])
    expect(JSON.stringify(binding)).not.toMatch(
      /Recipient|phone|street|short|latitude|longitude|oto/i
    )
  })

  it("leaves the AddressV1 projection unchanged", () => {
    const projected = mapAddressToV1({
      _id: "legacy-address",
      ownerUserId: ADDRESS_OWNER_ID as never,
      purpose: "buyer_destination",
      label: "Home",
      recipientName: "Buyer",
      phone: BUYER_PHONE,
      line1: "Line 1",
      line2: null,
      district: "District",
      city: "Riyadh",
      postalCode: "12221",
      country: "SA",
      isDefault: true,
      state: "active",
      createdAt: new Date("2026-08-13T00:00:00.000Z"),
      updatedAt: new Date("2026-08-13T01:00:00.000Z"),
      version: 1,
    })
    expect(Object.keys(projected)).toEqual([
      "addressId",
      "purpose",
      "label",
      "recipientName",
      "phone",
      "line1",
      "line2",
      "district",
      "city",
      "postalCode",
      "country",
      "isDefault",
      "version",
      "createdAt",
      "updatedAt",
    ])
    expect(projected).not.toHaveProperty("schemaVersion")
  })
})

type Expect<T extends true> = T
type ClientDtoOmitsOwner =
  "ownerUserId" extends keyof OperationalAddressV2Client ? false : true
type ListingBindingHasOnlySafeKeys =
  Exclude<
    keyof ListingOriginBindingV1,
    | "addressId"
    | "addressVersion"
    | "locationRevision"
    | "readinessPolicyVersion"
  > extends never
    ? true
    : false

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- compile-time DTO guard
type _OperationalAddressClientOmitsOwner = Expect<ClientDtoOmitsOwner>
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- compile-time PII guard
type _ListingBindingContainsOnlySafeKeys = Expect<ListingBindingHasOnlySafeKeys>
