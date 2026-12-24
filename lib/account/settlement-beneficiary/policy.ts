import "server-only"

export const SETTLEMENT_BENEFICIARY_CREATE_OPERATION =
  "account.settlement-beneficiary.create" as const

export const SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD =
  "OWNER_ATTESTED_STRUCTURAL_V1" as const

export const SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION =
  "OWNER_ATTESTED_STRUCTURAL_V1" as const

export const SETTLEMENT_BENEFICIARY_DOCUMENT_KIND =
  "JNBK_SETTLEMENT_BENEFICIARY" as const

export const SETTLEMENT_BENEFICIARY_SCHEMA_VERSION = 1 as const

export const SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION = 1 as const

export const SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN =
  "jnbk:settlement-beneficiary:owner-canonical-saudi-iban" as const

export const SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION = 1 as const

export const SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION =
  "sa-bank-registry-v1" as const

export const SETTLEMENT_BENEFICIARY_REQUEST_CANONICALIZATION_VERSION =
  1 as const

export const SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RECORD_TYPE =
  "settlement_beneficiary_command" as const

export const SETTLEMENT_BENEFICIARY_IDEMPOTENCY_SCHEMA_VERSION = 2 as const

export const SETTLEMENT_BENEFICIARY_SECURITY_EVENT_TYPE =
  "settlement_beneficiary_added" as const

export const SETTLEMENT_BENEFICIARY_SECURITY_SOURCE_SYSTEM =
  "jnbk_settlement_beneficiary" as const

export const SETTLEMENT_BENEFICIARY_NOTIFICATION_TYPE =
  "settlement_beneficiary_added" as const

export const SETTLEMENT_BENEFICIARY_NOTIFICATION_CONSUMER_CODE =
  "account_security_email_v1" as const

export const SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RETENTION_POLICY_VERSION =
  "settlement-beneficiary-command-v1" as const

export const SETTLEMENT_BENEFICIARY_SECURITY_EVENT_RETENTION_POLICY_VERSION =
  "settlement-beneficiary-security-v1" as const

export const SETTLEMENT_BENEFICIARY_NOTIFICATION_RETENTION_POLICY_VERSION =
  "settlement-beneficiary-notification-v1" as const

/** Canonical 90-day terminal idempotency retention per API principles. */
export const SETTLEMENT_BENEFICIARY_TERMINAL_RETENTION_MS =
  90 * 24 * 60 * 60 * 1_000

export const SETTLEMENT_BENEFICIARY_IDEMPOTENCY_LEASE_MS = 15 * 60 * 1_000

export const SETTLEMENT_BENEFICIARY_UNCERTAIN_RECONCILIATION_DELAY_MS =
  60 * 1_000

/**
 * Runtime activation remains blocked until separately authorized index
 * inventory/apply/verify is complete.
 */
export const A2_RUNTIME_ACTIVATION = "BLOCKED_PENDING_INDEX_VERIFY" as const

const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F-\u009F]/
const BIDI_OVERRIDE_PATTERN = /[\u202A-\u202E\u2066-\u2069\u200E\u200F]/

export function normalizeBeneficiaryName(value: string): string | null {
  const nfc = value.normalize("NFC")
  if (CONTROL_CHARACTER_PATTERN.test(nfc) || BIDI_OVERRIDE_PATTERN.test(nfc)) {
    return null
  }
  const normalized = nfc.trim().replace(/\s+/g, " ")
  if (normalized.length < 1 || normalized.length > 120) {
    return null
  }
  return normalized
}
