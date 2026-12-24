import "server-only"

import {
  decryptFieldValueWithContext,
  encryptFieldValueWithContext,
  fingerprintFieldValueWithContext,
  type FieldEncryptionEnvelopeV1,
} from "@/lib/security/field-encryption"
import type { InternalUserId } from "@/lib/db/object-id"

import {
  SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
  SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
  SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
} from "@/lib/account/settlement-beneficiary/policy"

function encryptionContext(
  beneficiaryId: string,
  ownerUserId: InternalUserId
) {
  return Object.freeze({
    documentKind: SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
    schemaVersion: SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
    addressId: beneficiaryId,
    ownerUserId,
    purpose: "settlement-beneficiary",
    addressVersion: SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
    fieldPurpose: "canonical-saudi-iban",
  })
}

export function encryptSettlementBeneficiaryIban(input: {
  beneficiaryId: string
  ownerUserId: InternalUserId
  normalizedIban: string
}): FieldEncryptionEnvelopeV1 {
  return encryptFieldValueWithContext(
    input.normalizedIban,
    encryptionContext(input.beneficiaryId, input.ownerUserId)
  )
}

export function fingerprintSettlementBeneficiaryIban(input: {
  ownerUserId: InternalUserId
  normalizedIban: string
}): string {
  return fingerprintFieldValueWithContext(
    JSON.stringify([input.ownerUserId.toString(), input.normalizedIban]),
    {
      domain: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
      digestVersion: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
    }
  )
}

export function decryptSettlementBeneficiaryIban(input: {
  beneficiaryId: string
  ownerUserId: InternalUserId
  envelope: FieldEncryptionEnvelopeV1
}): string {
  return decryptFieldValueWithContext(
    input.envelope,
    encryptionContext(input.beneficiaryId, input.ownerUserId)
  )
}
