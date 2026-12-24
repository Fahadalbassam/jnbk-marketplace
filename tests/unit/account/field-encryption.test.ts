import { describe, expect, it } from "vitest"

import {
  decryptSettlementBeneficiaryIban,
  encryptSettlementBeneficiaryIban,
  fingerprintSettlementBeneficiaryIban,
} from "@/lib/account/settlement-beneficiary/field-protection"
import {
  SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
  SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
  SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
} from "@/lib/account/settlement-beneficiary/policy"
import {
  extractIbanLastFour,
  generateSyntheticSaudiIban,
  normalizeSaudiIban,
} from "@/lib/finance/iban"
import { lookupSaudiBankByCode } from "@/lib/finance/saudi-bank-registry"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  decryptFieldValue,
  decryptFieldValueWithContext,
  encryptFieldValue,
  fingerprintFieldValue,
  fingerprintFieldValueWithContext,
  type FieldEncryptionContext,
} from "@/lib/security/field-encryption"

describe("field encryption", () => {
  it("encrypts and decrypts with versioned envelope", () => {
    const envelope = encryptFieldValue("sensitive-value")
    expect(envelope.format).toBe("jnbk-field-v1")
    expect(envelope.keyVersion).toBe(1)
    expect(decryptFieldValue(envelope)).toBe("sensitive-value")
  })

  it("produces stable fingerprints and unique ciphertext", () => {
    const first = encryptFieldValue("SA0380000000608010167519")
    const second = encryptFieldValue("SA0380000000608010167519")
    expect(fingerprintFieldValue("SA0380000000608010167519")).toBe(
      fingerprintFieldValue("SA0380000000608010167519")
    )
    expect(first.ciphertext).not.toBe(second.ciphertext)
  })

  it("rejects tampered ciphertext", () => {
    const envelope = encryptFieldValue("value")
    expect(() =>
      decryptFieldValue({
        ...envelope,
        tag: Buffer.from("tampered-tag000").toString("base64"),
      })
    ).toThrow()
  })

  it("encrypts settlement beneficiary IBAN with context-bound AAD", () => {
    const ownerUserId = parseInternalUserId(
      "00000000-0000-4000-8000-000000000777"
    )
    const beneficiaryId = "00000000-0000-4000-8000-000000000101"
    const iban = generateSyntheticSaudiIban("settlement-field-protection", "80")
    const envelope = encryptSettlementBeneficiaryIban({
      beneficiaryId,
      ownerUserId,
      normalizedIban: iban,
    })

    expect(envelope.format).toBe("jnbk-field-v1")
    expect(
      decryptSettlementBeneficiaryIban({
        beneficiaryId,
        ownerUserId,
        envelope,
      })
    ).toBe(iban)
    expect(() =>
      decryptSettlementBeneficiaryIban({
        beneficiaryId: "00000000-0000-4000-8000-000000000999",
        ownerUserId,
        envelope,
      })
    ).toThrow()
    expect(() =>
      decryptSettlementBeneficiaryIban({
        beneficiaryId,
        ownerUserId: parseInternalUserId(
          "00000000-0000-4000-8000-000000000888"
        ),
        envelope,
      })
    ).toThrow()
  })

  it("rejects settlement beneficiary ciphertext transplanted across every AAD dimension", () => {
    const ownerUserId = parseInternalUserId(
      "00000000-0000-4000-8000-000000000777"
    )
    const beneficiaryId = "00000000-0000-4000-8000-000000000101"
    const iban = generateSyntheticSaudiIban("settlement-aad-matrix", "80")
    const envelope = encryptSettlementBeneficiaryIban({
      beneficiaryId,
      ownerUserId,
      normalizedIban: iban,
    })
    const exactContext: FieldEncryptionContext = Object.freeze({
      documentKind: SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
      schemaVersion: SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
      addressId: beneficiaryId,
      ownerUserId,
      purpose: "settlement-beneficiary",
      addressVersion: SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
      fieldPurpose: "canonical-saudi-iban",
    })
    const transplantedContexts: readonly FieldEncryptionContext[] = [
      { ...exactContext, documentKind: "other_document" },
      { ...exactContext, schemaVersion: exactContext.schemaVersion + 1 },
      {
        ...exactContext,
        addressId: "00000000-0000-4000-8000-000000000999",
      },
      {
        ...exactContext,
        ownerUserId: "00000000-0000-4000-8000-000000000888",
      },
      { ...exactContext, purpose: "settlement-beneficiary-copy" },
      { ...exactContext, addressVersion: exactContext.addressVersion + 1 },
      { ...exactContext, fieldPurpose: "canonical-saudi-iban-copy" },
    ]

    expect(decryptFieldValueWithContext(envelope, exactContext)).toBe(iban)
    expect(transplantedContexts).toHaveLength(7)
    for (const transplantedContext of transplantedContexts) {
      expect(() =>
        decryptFieldValueWithContext(envelope, transplantedContext)
      ).toThrow()
    }
  })

  it("fingerprints settlement beneficiary IBAN per owner and domain", () => {
    const ownerUserId = parseInternalUserId(
      "00000000-0000-4000-8000-000000000777"
    )
    const otherOwner = parseInternalUserId(
      "00000000-0000-4000-8000-000000000888"
    )
    const iban = generateSyntheticSaudiIban("settlement-fingerprint", "80")
    const first = fingerprintSettlementBeneficiaryIban({
      ownerUserId,
      normalizedIban: iban,
    })
    const second = fingerprintSettlementBeneficiaryIban({
      ownerUserId,
      normalizedIban: iban,
    })
    const otherOwnerFingerprint = fingerprintSettlementBeneficiaryIban({
      ownerUserId: otherOwner,
      normalizedIban: iban,
    })

    expect(first).toBe(second)
    expect(first).not.toBe(otherOwnerFingerprint)
    const fingerprintInput = JSON.stringify([ownerUserId.toString(), iban])
    expect(first).toBe(
      fingerprintFieldValueWithContext(fingerprintInput, {
        domain: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
        digestVersion: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
      })
    )
    expect(first).not.toBe(
      fingerprintFieldValueWithContext(fingerprintInput, {
        domain: `${SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN}:other`,
        digestVersion: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
      })
    )
    expect(first).not.toBe(
      fingerprintFieldValueWithContext(fingerprintInput, {
        domain: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
        digestVersion: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION + 1,
      })
    )
    expect(first).not.toContain(iban)
  })

  it("cross-checks decrypted IBAN fingerprint and derived bank metadata", () => {
    const ownerUserId = parseInternalUserId(
      "00000000-0000-4000-8000-000000000777"
    )
    const beneficiaryId = "00000000-0000-4000-8000-000000000101"
    const iban = generateSyntheticSaudiIban("settlement-integrity-check", "80")
    const envelope = encryptSettlementBeneficiaryIban({
      beneficiaryId,
      ownerUserId,
      normalizedIban: iban,
    })
    const storedFingerprint = fingerprintSettlementBeneficiaryIban({
      ownerUserId,
      normalizedIban: iban,
    })
    const decrypted = decryptSettlementBeneficiaryIban({
      beneficiaryId,
      ownerUserId,
      envelope,
    })
    const normalized = normalizeSaudiIban(decrypted)

    expect(normalized.ok).toBe(true)
    if (!normalized.ok) {
      throw new Error("Decrypted settlement IBAN failed canonical validation")
    }
    expect(normalized.value.iban).toBe(iban)
    expect(
      fingerprintSettlementBeneficiaryIban({
        ownerUserId,
        normalizedIban: normalized.value.iban,
      })
    ).toBe(storedFingerprint)
    expect(extractIbanLastFour(normalized.value.iban)).toBe(iban.slice(-4))
    expect(normalized.value.bankCode).toBe("80")
    expect(lookupSaudiBankByCode(normalized.value.bankCode)).toMatchObject({
      bankCode: "80",
      displayNameEn: "Al Rajhi Bank",
    })
  })
})
