import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  ADDRESS_POLICY_EVIDENCE_VERSION,
  AddressPolicyEvidenceError,
  CURRENT_ADDRESS_COLLECTION_NOTICE_VERSION,
  CURRENT_BUYER_REPRESENTATION_VERSION,
  assertCurrentAddressCollectionPolicyEvidence,
  recordCurrentAddressCollectionPolicyEvidence,
  type AddressCollectionPolicyEvidenceV1,
} from "@/lib/account/addresses/policy-evidence"
import type { OperationalAddressV2 } from "@/lib/account/addresses/types"
import { mapAddressToV1 } from "@/lib/db/repositories/address-document"
import {
  OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS,
  OPERATIONAL_ADDRESS_PHONE_DIGEST_DOMAIN,
  OPERATIONAL_ADDRESS_PHONE_DIGEST_VERSION,
  createOperationalAddressDocumentV2,
  operationalAddressDocumentV2Schema,
  parseOperationalAddressDocumentV2,
  toOwnerPrivateOperationalAddressV2,
  type CreateOperationalAddressDocumentV2Input,
  type OperationalAddressDocumentV2,
} from "@/lib/db/repositories/operational-address-document"
import {
  FieldProtectionError,
  decryptFieldValueWithContext,
  encryptFieldValueWithContext,
  fingerprintFieldValueWithContext,
} from "@/lib/security/field-encryption"
import {
  ADDRESS_OWNER_ID,
  BUYER_PHONE,
  createOperationalAddress,
} from "@/tests/unit/account/operational-address-fixtures"

const OTHER_OWNER_ID = "22222222-2222-4222-8222-222222222222"
const NOTICE_AT = new Date("2026-08-13T12:00:00.000Z")

function persistenceInput(
  address: OperationalAddressV2 = createOperationalAddress(),
  overrides: Partial<CreateOperationalAddressDocumentV2Input> = {}
): CreateOperationalAddressDocumentV2Input {
  return {
    address,
    version: 1,
    pii: {
      label: "Private home",
      formattedAddress: "Private formatted address",
      unitOrLine2: "Apartment 8",
      deliveryInstructions: "Call at the private gate",
    },
    lastOwnerEditedAt: new Date("2026-08-13T12:00:00.000Z"),
    lastPurposeUseAt: new Date("2026-08-13T10:00:00.000Z"),
    stateChangedAt: null,
    stateChangeReasonCode: null,
    collectionEvidence: {
      purpose: address.purpose,
      recordedAt: NOTICE_AT,
      requestId: "request-address-1",
      sourceTransport: "WEB",
    },
    ...overrides,
  }
}

function createDocument(
  address: OperationalAddressV2 = createOperationalAddress()
): OperationalAddressDocumentV2 {
  return createOperationalAddressDocumentV2(persistenceInput(address))
}

function cloneDocument(
  document: OperationalAddressDocumentV2
): Record<string, unknown> {
  return {
    ...document,
    encryptedPii: { ...document.encryptedPii },
  }
}

function fieldContext(
  document: OperationalAddressDocumentV2,
  fieldPurpose: string
) {
  return {
    documentKind: document.documentKind,
    schemaVersion: document.schemaVersion,
    addressId: document._id,
    ownerUserId: document.ownerUserId,
    purpose: document.purpose,
    addressVersion: document.addressVersion,
    fieldPurpose,
  }
}

describe("OperationalAddressV2 encrypted persistence", () => {
  it("keeps all precise PII out of the stored plaintext shape", () => {
    const document = createDocument()
    const serialized = JSON.stringify(document)
    for (const plaintext of [
      "Private home",
      "Recipient",
      BUYER_PHONE,
      "RHOD3474",
      "Private formatted address",
      "Apartment 8",
      "Call at the private gate",
      "24.7136",
      "46.6753",
    ]) {
      expect(serialized).not.toContain(plaintext)
    }
    expect(document).not.toHaveProperty("ready")
    expect(document).not.toHaveProperty("verified")
    expect(document).not.toHaveProperty("commerceReady")
    expect(document).not.toHaveProperty("sellerCapability")
    expect(document).not.toHaveProperty("providerCapability")
    expect(serialized).not.toMatch(/providerId|deliveryOptionId|otoProvider/i)
    expect(document).not.toHaveProperty("canonicalAddressDigest")
  })

  it("round-trips an allowlisted owner-private projection", () => {
    const projection = toOwnerPrivateOperationalAddressV2(
      createDocument(),
      new Date("2026-08-14T00:00:00.000Z"),
      ADDRESS_OWNER_ID
    )
    expect(projection).toMatchObject({
      addressId: "address-1",
      purpose: "buyer_destination",
      label: "Private home",
      contact: {
        name: "Recipient",
        canonicalSaudiPhone: BUYER_PHONE,
        maskedPhone: "+9665****4567",
      },
      nationalAddress: {
        mode: "SHORT_ADDRESS",
        shortAddressCode: "RHOD3474",
      },
      formattedAddress: "Private formatted address",
      unitOrLine2: "Apartment 8",
      deliveryInstructions: "Call at the private gate",
      reconfirmationState: "CURRENT",
      version: 1,
    })
    const serialized = JSON.stringify(projection)
    expect(serialized).not.toMatch(
      /ownerUserId|encryptedPii|ciphertext|keyVersion|canonicalPhoneDigest|providerId|retentionPolicy/i
    )
  })

  it("requires the authenticated owner before decrypting the projection", () => {
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        createDocument(),
        new Date("2026-08-14T00:00:00.000Z"),
        OTHER_OWNER_ID
      )
    ).toThrowError("PII_ENVELOPE_INVALID")
  })

  it("protects complete National Address fields and coordinates", () => {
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
    const document = createDocument(address)
    const serialized = JSON.stringify(document)
    for (const plaintext of [
      "3474",
      "Abi Almahdi Street",
      "7026",
      "12221",
      "24.7136",
      "46.6753",
    ]) {
      expect(serialized).not.toContain(plaintext)
    }
    expect(
      toOwnerPrivateOperationalAddressV2(
        document,
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      ).nationalAddress
    ).toEqual(address.nationalAddress)
  })

  it.each([
    ["owner", { ownerUserId: OTHER_OWNER_ID }],
    ["address ID", { _id: "different-address" }],
    [
      "purpose",
      {
        purpose: "seller_origin",
        buyerRepresentationVersion: null,
        buyerRepresentationRecordedAt: null,
      },
    ],
    ["address version", { addressVersion: 4 }],
  ])("rejects ciphertext copied under the wrong %s", (_label, patch) => {
    const document = createDocument()
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        { ...cloneDocument(document), ...patch },
        new Date("2026-08-14T00:00:00.000Z"),
        "ownerUserId" in patch ? OTHER_OWNER_ID : ADDRESS_OWNER_ID
      )
    ).toThrowError("DECRYPTION_FAILED")
  })

  it("fails closed for ciphertext tamper, unknown key version, and partial decrypt", () => {
    const document = createDocument()
    const tampered = cloneDocument(document)
    const pii = tampered.encryptedPii as Record<string, unknown>
    pii.canonicalSaudiPhone = {
      ...document.encryptedPii.canonicalSaudiPhone,
      tag: Buffer.from("tampered-auth-tag").toString("base64"),
    }
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        tampered,
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    ).toThrowError("DECRYPTION_FAILED")

    const unknownKey = cloneDocument(document)
    ;(unknownKey.encryptedPii as Record<string, unknown>).label = {
      ...document.encryptedPii.label,
      keyVersion: 999,
    }
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        unknownKey,
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    ).toThrowError("PII_ENVELOPE_INVALID")
  })

  it("binds AAD to field purpose and returns sanitized failures", () => {
    const context = {
      documentKind: "JNBK_OPERATIONAL_ADDRESS",
      schemaVersion: 2,
      addressId: "opaque-address",
      ownerUserId: ADDRESS_OWNER_ID,
      purpose: "buyer_destination",
      addressVersion: 1,
      fieldPurpose: "label",
    }
    const envelope = encryptFieldValueWithContext("private-label", context)
    expect(() =>
      decryptFieldValueWithContext(envelope, {
        ...context,
        fieldPurpose: "contact-name",
      })
    ).toThrowError("DECRYPTION_FAILED")
    try {
      decryptFieldValueWithContext(envelope, {
        ...context,
        ownerUserId: OTHER_OWNER_ID,
      })
    } catch (error) {
      expect(error).toBeInstanceOf(FieldProtectionError)
      expect(JSON.stringify(error)).not.toContain("private-label")
    }
  })

  it("uses deterministic, versioned, domain-separated keyed fingerprints", () => {
    const phoneContext = {
      domain: OPERATIONAL_ADDRESS_PHONE_DIGEST_DOMAIN,
      digestVersion: 1,
    }
    const first = fingerprintFieldValueWithContext(BUYER_PHONE, phoneContext)
    expect(first).toBe(
      fingerprintFieldValueWithContext(BUYER_PHONE, phoneContext)
    )
    expect(first).not.toContain(BUYER_PHONE)
    expect(first).not.toBe(
      fingerprintFieldValueWithContext("+966551234568", phoneContext)
    )
    expect(first).not.toBe(
      fingerprintFieldValueWithContext(BUYER_PHONE, {
        domain: "jnbk:different-domain",
        digestVersion: 1,
      })
    )

    const previous = process.env.JNBK_FIELD_HMAC_KEY_V1
    process.env.JNBK_FIELD_HMAC_KEY_V1 = "invalid-key"
    try {
      expect(() =>
        fingerprintFieldValueWithContext(BUYER_PHONE, phoneContext)
      ).toThrowError("FINGERPRINT_CONFIGURATION_INVALID")
    } finally {
      if (previous === undefined) delete process.env.JNBK_FIELD_HMAC_KEY_V1
      else process.env.JNBK_FIELD_HMAC_KEY_V1 = previous
    }
  })

  it("fails closed when production encryption configuration is missing", () => {
    const previousAppEnv = process.env.APP_ENV
    const previousNodeEnv = process.env.NODE_ENV
    const previousKey = process.env.JNBK_FIELD_ENCRYPTION_KEY_V1
    process.env.APP_ENV = "production"
    Reflect.set(process.env, "NODE_ENV", "production")
    delete process.env.JNBK_FIELD_ENCRYPTION_KEY_V1
    try {
      expect(() =>
        encryptFieldValueWithContext("private-label", {
          documentKind: "JNBK_OPERATIONAL_ADDRESS",
          schemaVersion: 2,
          addressId: "opaque-address",
          ownerUserId: ADDRESS_OWNER_ID,
          purpose: "buyer_destination",
          addressVersion: 1,
          fieldPurpose: "label",
        })
      ).toThrowError("ENCRYPTION_CONFIGURATION_INVALID")
    } finally {
      if (previousAppEnv === undefined) delete process.env.APP_ENV
      else process.env.APP_ENV = previousAppEnv
      if (previousNodeEnv === undefined)
        Reflect.deleteProperty(process.env, "NODE_ENV")
      else Reflect.set(process.env, "NODE_ENV", previousNodeEnv)
      if (previousKey === undefined)
        delete process.env.JNBK_FIELD_ENCRYPTION_KEY_V1
      else process.env.JNBK_FIELD_ENCRYPTION_KEY_V1 = previousKey
    }
  })

  it("enforces a strict V2 shape and keeps policy/retention server-owned", () => {
    const document = createDocument()
    expect(operationalAddressDocumentV2Schema.safeParse(document).success).toBe(
      true
    )
    expect(
      operationalAddressDocumentV2Schema.safeParse({
        ...document,
        ready: true,
        collectionNoticeVersion: "client-selected",
        retentionPolicyVersion: "client-selected",
      }).success
    ).toBe(false)
  })

  it("persists finite lifecycle evidence and server-owned purge schedules", () => {
    const active = createDocument()
    expect(active).toMatchObject({
      state: "active",
      stateChangedAt: null,
      stateChangeReasonCode: null,
      precisePiiPurgeAfter: null,
      tombstonePurgeAfter: null,
    })

    const transition = new Date("2026-08-13T11:00:00.000Z")
    const deletedAddress = createOperationalAddress({
      state: "deleted",
      isDefault: false,
    })
    const deleted = createOperationalAddressDocumentV2(
      persistenceInput(deletedAddress, {
        stateChangedAt: transition,
        stateChangeReasonCode: "OWNER_DELETION",
      })
    )
    expect(deleted.stateChangedAt).toEqual(transition)
    expect(deleted.selectionDisabledAt).toEqual(transition)
    expect(deleted.precisePiiPurgeAfter).toEqual(
      new Date("2026-09-12T11:00:00.000Z")
    )
    expect(deleted.tombstonePurgeAfter).toEqual(
      new Date("2028-08-13T11:00:00.000Z")
    )

    const supersededAddress = createOperationalAddress({
      state: "superseded",
      isDefault: false,
    })
    expect(
      createOperationalAddressDocumentV2(
        persistenceInput(supersededAddress, {
          stateChangedAt: transition,
          stateChangeReasonCode: "REPLACEMENT_SUPERSESSION",
        })
      ).stateChangeReasonCode
    ).toBe("REPLACEMENT_SUPERSESSION")
    expect(() =>
      createOperationalAddressDocumentV2(
        persistenceInput(supersededAddress, {
          stateChangedAt: transition,
          stateChangeReasonCode: "OWNER_DELETION",
        })
      )
    ).toThrowError("PII_ENVELOPE_INVALID")
  })

  it("rejects incoherent persisted timelines, lifecycle fields, and selection evidence", () => {
    const active = createDocument()
    const transition = new Date("2026-08-13T11:00:00.000Z")
    const deleted = createOperationalAddressDocumentV2(
      persistenceInput(
        createOperationalAddress({ state: "deleted", isDefault: false }),
        {
          stateChangedAt: transition,
          stateChangeReasonCode: "ACCOUNT_DELETION",
        }
      )
    )
    const invalidDocuments = [
      { ...active, createdAt: new Date("2026-08-14T00:00:00.000Z") },
      { ...active, lastOwnerEditedAt: new Date("2026-08-12T23:59:59.999Z") },
      { ...active, lastPurposeUseAt: new Date("2026-08-14T00:00:00.000Z") },
      {
        ...active,
        collectionNoticeRecordedAt: new Date("2026-08-12T23:59:59.999Z"),
      },
      {
        ...active,
        buyerRepresentationRecordedAt: new Date("2026-08-14T00:00:00.000Z"),
      },
      { ...active, reconfirmRequiredAt: active.lastOwnerEditedAt },
      { ...active, selectionDisabledAt: active.createdAt },
      { ...active, stateChangeReasonCode: "OWNER_DELETION" },
      { ...deleted, stateChangedAt: null },
      { ...deleted, stateChangeReasonCode: null },
      { ...deleted, precisePiiPurgeAfter: null },
      { ...deleted, tombstonePurgeAfter: null },
      { ...deleted, precisePiiPurgeAfter: transition },
      { ...deleted, tombstonePurgeAfter: transition },
      {
        ...deleted,
        precisePiiPurgeAfter: new Date("2029-01-01T00:00:00.000Z"),
      },
      { ...deleted, isDefault: true },
    ]
    for (const invalid of invalidDocuments) {
      expect(
        operationalAddressDocumentV2Schema.safeParse(invalid).success
      ).toBe(false)
    }

    const needsReconfirmation = createDocument(
      createOperationalAddress({ verificationState: "NEEDS_RECONFIRMATION" })
    )
    expect(needsReconfirmation.selectionDisabledAt).toEqual(
      needsReconfirmation.updatedAt
    )
    expect(
      operationalAddressDocumentV2Schema.safeParse({
        ...needsReconfirmation,
        selectionDisabledAt: null,
      }).success
    ).toBe(false)
  })

  it("rejects unknown versions and invalid persisted dates", () => {
    const document = createDocument()
    expect(() =>
      parseOperationalAddressDocumentV2({ ...document, schemaVersion: 999 })
    ).toThrowError("UNSUPPORTED_SCHEMA_VERSION")
    const missingVersion = cloneDocument(document)
    delete missingVersion.version
    expect(() =>
      parseOperationalAddressDocumentV2(missingVersion)
    ).toThrowError("PII_ENVELOPE_INVALID")
    expect(() =>
      parseOperationalAddressDocumentV2({ ...document, version: 0 })
    ).toThrowError("PII_ENVELOPE_INVALID")
    expect(() =>
      parseOperationalAddressDocumentV2({
        ...document,
        updatedAt: new Date(Number.NaN),
      })
    ).toThrowError("PII_ENVELOPE_INVALID")
  })

  it("verifies canonical phone syntax and its current digest before projection", () => {
    const document = createDocument()
    const otherPhone = "+966551234568"
    const copiedDigestDocument = createDocument(
      createOperationalAddress({
        addressId: "address-2",
        contact: {
          name: "Other recipient",
          canonicalSaudiPhone: otherPhone,
          maskedPhone: "+9665****4568",
        },
      })
    )
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        {
          ...cloneDocument(document),
          canonicalPhoneDigest: copiedDigestDocument.canonicalPhoneDigest,
        },
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    ).toThrowError("DECRYPTION_FAILED")

    const mismatched = {
      ...cloneDocument(document),
      canonicalPhoneDigest: "0".repeat(64),
    }
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        mismatched,
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    ).toThrowError("DECRYPTION_FAILED")

    const invalidPhone = "not-a-saudi-phone"
    const invalidCanonical = cloneDocument(document)
    ;(invalidCanonical.encryptedPii as Record<string, unknown>)[
      "canonicalSaudiPhone"
    ] = encryptFieldValueWithContext(
      invalidPhone,
      fieldContext(document, "canonical-saudi-phone")
    )
    invalidCanonical.canonicalPhoneDigest = fingerprintFieldValueWithContext(
      invalidPhone,
      {
        domain: OPERATIONAL_ADDRESS_PHONE_DIGEST_DOMAIN,
        digestVersion: OPERATIONAL_ADDRESS_PHONE_DIGEST_VERSION,
      }
    )
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        invalidCanonical,
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    ).toThrowError("DECRYPTION_FAILED")

    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        { ...document, canonicalPhoneDigestDomain: "unknown-domain" },
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    ).toThrowError("PII_ENVELOPE_INVALID")
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        { ...document, canonicalPhoneDigestVersion: 999 },
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    ).toThrowError("PII_ENVELOPE_INVALID")

    try {
      toOwnerPrivateOperationalAddressV2(
        mismatched,
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    } catch (error) {
      expect(JSON.stringify(error)).not.toMatch(
        /Private home|Recipient|\+966551234567/
      )
    }
  })

  it("accepts exact reviewed plaintext bounds and rejects every over-limit field", () => {
    const fullAddress = createOperationalAddress({
      captureSource: "MANUAL",
      contact: {
        name: "N".repeat(
          OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.contactNameCharacters
        ),
        canonicalSaudiPhone: BUYER_PHONE,
        maskedPhone: "+9665****4567",
      },
      nationalAddress: {
        mode: "FULL_NATIONAL_ADDRESS",
        buildingNumber: "3474",
        street: "S".repeat(
          OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.streetCharacters
        ),
        additionalNumber: "7026",
        districtKey: "al-olaya",
        cityKey: "riyadh",
        postalCode: "12221",
      },
    })
    expect(() =>
      createOperationalAddressDocumentV2(
        persistenceInput(fullAddress, {
          pii: {
            label: "L".repeat(
              OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.labelCharacters
            ),
            formattedAddress: "F".repeat(
              OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.formattedAddressCharacters
            ),
            unitOrLine2: "U".repeat(
              OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.unitOrLine2Characters
            ),
            deliveryInstructions: "D".repeat(
              OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.deliveryInstructionsCharacters
            ),
          },
        })
      )
    ).not.toThrow()

    const basePii = persistenceInput().pii
    const overLimitPii = [
      {
        ...basePii,
        label: "L".repeat(
          OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.labelCharacters + 1
        ),
      },
      {
        ...basePii,
        formattedAddress: "F".repeat(
          OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.formattedAddressCharacters + 1
        ),
      },
      {
        ...basePii,
        unitOrLine2: "U".repeat(
          OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.unitOrLine2Characters + 1
        ),
      },
      {
        ...basePii,
        deliveryInstructions: "D".repeat(
          OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.deliveryInstructionsCharacters +
            1
        ),
      },
    ]
    for (const pii of overLimitPii) {
      expect(() =>
        createOperationalAddressDocumentV2(persistenceInput(undefined, { pii }))
      ).toThrowError("PII_ENVELOPE_INVALID")
    }
    expect(() =>
      createDocument(
        createOperationalAddress({
          contact: {
            name: "N".repeat(
              OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.contactNameCharacters + 1
            ),
            canonicalSaudiPhone: BUYER_PHONE,
            maskedPhone: "+9665****4567",
          },
        })
      )
    ).toThrowError("PII_ENVELOPE_INVALID")
    expect(() =>
      createDocument(
        createOperationalAddress({
          captureSource: "MANUAL",
          nationalAddress: {
            mode: "FULL_NATIONAL_ADDRESS",
            buildingNumber: "3474",
            street: "S".repeat(
              OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.streetCharacters + 1
            ),
            additionalNumber: "7026",
            districtKey: "al-olaya",
            cityKey: "riyadh",
            postalCode: "12221",
          },
        })
      )
    ).toThrowError("PII_ENVELOPE_INVALID")
  })

  it("rejects an oversized decrypted coordinate JSON payload", () => {
    const document = createDocument()
    const forged = cloneDocument(document)
    ;(forged.encryptedPii as Record<string, unknown>).exactCoordinates =
      encryptFieldValueWithContext(
        "{" +
          "x".repeat(OPERATIONAL_ADDRESS_PLAINTEXT_LIMITS.coordinateJsonBytes) +
          "}",
        fieldContext(document, "exact-coordinates")
      )
    expect(() =>
      toOwnerPrivateOperationalAddressV2(
        forged,
        new Date("2026-08-14T00:00:00.000Z"),
        ADDRESS_OWNER_ID
      )
    ).toThrowError("DECRYPTION_FAILED")
  })

  it("records current contextual notice and buyer representation only", () => {
    const buyer = recordCurrentAddressCollectionPolicyEvidence({
      purpose: "buyer_destination",
      recordedAt: NOTICE_AT,
      sourceTransport: "MOBILE",
    })
    expect(buyer).toEqual({
      policyEvidenceVersion: ADDRESS_POLICY_EVIDENCE_VERSION,
      collectionNoticeVersion: CURRENT_ADDRESS_COLLECTION_NOTICE_VERSION,
      collectionNoticeRecordedAt: NOTICE_AT,
      buyerRepresentationVersion: CURRENT_BUYER_REPRESENTATION_VERSION,
      buyerRepresentationRecordedAt: NOTICE_AT,
      requestId: null,
      sourceTransport: "MOBILE",
    })
    expect(buyer).not.toHaveProperty("marketingConsent")
    expect(buyer).not.toHaveProperty("recipientConsent")

    const seller = recordCurrentAddressCollectionPolicyEvidence({
      purpose: "seller_origin",
      recordedAt: NOTICE_AT,
      sourceTransport: "WEB",
    })
    expect(seller.buyerRepresentationVersion).toBeNull()
    expect(seller.buyerRepresentationRecordedAt).toBeNull()
  })

  it("rejects unknown policy evidence versions", () => {
    const forged = {
      ...recordCurrentAddressCollectionPolicyEvidence({
        purpose: "buyer_destination",
        recordedAt: NOTICE_AT,
        sourceTransport: "WEB",
      }),
      collectionNoticeVersion: "unknown",
    } as unknown as AddressCollectionPolicyEvidenceV1
    expect(() =>
      assertCurrentAddressCollectionPolicyEvidence(forged, "buyer_destination")
    ).toThrow(AddressPolicyEvidenceError)
  })

  it("keeps V2 out of the V1 mapper and all current address routes", () => {
    const document = createDocument()
    expect(() => mapAddressToV1(document as never)).toThrowError(
      "Versioned address documents cannot use the V1 mapper"
    )

    const routeSources = [
      resolve("app/api/v1/account/addresses/route.ts"),
      resolve("app/api/v1/account/addresses/[addressId]/route.ts"),
    ].map((path) => readFileSync(path, "utf8"))
    for (const source of routeSources) {
      expect(source).not.toMatch(
        /operational-address-document|createOperationalAddressDocumentV2/
      )
    }
  })
})
