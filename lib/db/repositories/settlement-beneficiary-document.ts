import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import { isUuidV4, parseInternalUserId } from "@/lib/db/object-id"
import type { FieldEncryptionEnvelopeV1 } from "@/lib/security/field-encryption"
import { lookupSaudiBankByCode } from "@/lib/finance/saudi-bank-registry"

import {
  SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
  SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
  SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
  SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
  SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
  SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
  normalizeBeneficiaryName,
} from "@/lib/account/settlement-beneficiary/policy"

export type SettlementBeneficiaryStatus =
  "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED" | "SUSPENDED" | "SUPERSEDED"

export type SettlementBeneficiaryVerificationMethod =
  typeof SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD

export type SettlementBeneficiaryDocument = Readonly<{
  _id: string
  documentKind?: typeof SETTLEMENT_BENEFICIARY_DOCUMENT_KIND
  schemaVersion?: typeof SETTLEMENT_BENEFICIARY_SCHEMA_VERSION
  ownerUserId: InternalUserId
  country: "SA"
  ibanEnvelope: FieldEncryptionEnvelopeV1
  ibanProtectionContextVersion?: typeof SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION
  ibanFingerprint: string
  ibanFingerprintDomain?: typeof SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN
  ibanFingerprintVersion?: typeof SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION
  ibanLastFour: string
  bankCode: string
  bankRegistryVersion?: typeof SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION
  bankDisplayName: string
  beneficiaryName: string
  bic: string | null
  status: SettlementBeneficiaryStatus
  verificationMethod: string | null
  bankOwnershipVerified?: boolean
  ownerAttestationVersion?: typeof SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION
  ownerAttestedAt?: Date | null
  verifiedAt: Date | null
  verifiedBy: string | null
  changeRequestedAt: Date | null
  settlementHoldUntil: Date | null
  supersededById: string | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type SettlementBeneficiaryProjection = Readonly<{
  _id: string
  documentKind?: typeof SETTLEMENT_BENEFICIARY_DOCUMENT_KIND
  schemaVersion?: typeof SETTLEMENT_BENEFICIARY_SCHEMA_VERSION
  ownerUserId: InternalUserId
  country: "SA"
  ibanEnvelope: FieldEncryptionEnvelopeV1
  ibanProtectionContextVersion?: typeof SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION
  ibanFingerprint: string
  ibanFingerprintDomain?: typeof SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN
  ibanFingerprintVersion?: typeof SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION
  ibanLastFour: string
  bankCode: string
  bankRegistryVersion?: typeof SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION
  bankDisplayName: string
  beneficiaryName: string
  bic: string | null
  status: SettlementBeneficiaryStatus
  verificationMethod: string | null
  bankOwnershipVerified?: boolean
  ownerAttestationVersion?: typeof SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION
  ownerAttestedAt?: Date | null
  verifiedAt: Date | null
  verifiedBy?: string | null
  changeRequestedAt: Date | null
  settlementHoldUntil: Date | null
  supersededById: string | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export const SETTLEMENT_BENEFICIARY_PROJECTION = {
  _id: 1,
  documentKind: 1,
  schemaVersion: 1,
  ownerUserId: 1,
  country: 1,
  ibanEnvelope: 1,
  ibanProtectionContextVersion: 1,
  ibanFingerprint: 1,
  ibanFingerprintDomain: 1,
  ibanFingerprintVersion: 1,
  ibanLastFour: 1,
  bankCode: 1,
  bankRegistryVersion: 1,
  bankDisplayName: 1,
  beneficiaryName: 1,
  bic: 1,
  status: 1,
  verificationMethod: 1,
  bankOwnershipVerified: 1,
  ownerAttestationVersion: 1,
  ownerAttestedAt: 1,
  verifiedAt: 1,
  verifiedBy: 1,
  changeRequestedAt: 1,
  settlementHoldUntil: 1,
  supersededById: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const satisfies Record<keyof SettlementBeneficiaryProjection, 1>

export type CreateInitialVerifiedSettlementBeneficiaryInput = Readonly<{
  beneficiaryId: string
  ownerUserId: InternalUserId
  ibanEnvelope: FieldEncryptionEnvelopeV1
  ibanFingerprint: string
  ibanLastFour: string
  bankCode: string
  bankDisplayName: string
  beneficiaryName: string
  commandTime: Date
}>

export type CreateSettlementBeneficiaryInput = Readonly<{
  beneficiaryId: string
  ownerUserId: InternalUserId
  ibanEnvelope: FieldEncryptionEnvelopeV1
  ibanFingerprint: string
  ibanLastFour: string
  bankCode: string
  bankDisplayName: string
  beneficiaryName: string
  bic?: string | null
}>

export type AllowedSettlementBeneficiaryPatch = Readonly<{
  status?: SettlementBeneficiaryStatus
  verificationMethod?: string | null
  verifiedAt?: Date | null
  verifiedBy?: string | null
  changeRequestedAt?: Date | null
  settlementHoldUntil?: Date | null
  supersededById?: string | null
}>

export type SettlementBeneficiaryV1 = Readonly<{
  beneficiaryId: string
  ibanLastFour: string
  bankDisplayName: string
  beneficiaryName: string
  verificationStatus: SettlementBeneficiaryStatus
  version: number
  createdAt: string
  updatedAt: string
}>

export type SettlementBeneficiaryCreateV1 = Readonly<{
  beneficiaryId: string
  ibanLastFour: string
  bankDisplayName: string
  beneficiaryName: string
  verificationStatus: "VERIFIED"
  verificationMethod: SettlementBeneficiaryVerificationMethod
  bankOwnershipVerified: false
  version: number
  createdAt: string
}>

export function mapSettlementBeneficiaryToV1(
  beneficiary: SettlementBeneficiaryProjection
): SettlementBeneficiaryV1 {
  return Object.freeze({
    beneficiaryId: beneficiary._id,
    ibanLastFour: beneficiary.ibanLastFour,
    bankDisplayName: beneficiary.bankDisplayName,
    beneficiaryName: beneficiary.beneficiaryName,
    verificationStatus: beneficiary.status,
    version: beneficiary.version,
    createdAt: beneficiary.createdAt.toISOString(),
    updatedAt: beneficiary.updatedAt.toISOString(),
  })
}

export function mapSettlementBeneficiaryCreateToV1(
  beneficiary: SettlementBeneficiaryProjection,
  originalResourceVersion: number = beneficiary.version
): SettlementBeneficiaryCreateV1 {
  return Object.freeze({
    beneficiaryId: beneficiary._id,
    ibanLastFour: beneficiary.ibanLastFour,
    bankDisplayName: beneficiary.bankDisplayName,
    beneficiaryName: beneficiary.beneficiaryName,
    verificationStatus: "VERIFIED",
    verificationMethod: SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
    bankOwnershipVerified: false,
    version: originalResourceVersion,
    createdAt: beneficiary.createdAt.toISOString(),
  })
}

export function createInitialVerifiedSettlementBeneficiaryDocument(
  input: CreateInitialVerifiedSettlementBeneficiaryInput
): SettlementBeneficiaryDocument {
  return Object.freeze({
    _id: input.beneficiaryId,
    documentKind: SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
    schemaVersion: SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
    ownerUserId: input.ownerUserId,
    country: "SA",
    ibanEnvelope: input.ibanEnvelope,
    ibanProtectionContextVersion:
      SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
    ibanFingerprint: input.ibanFingerprint,
    ibanFingerprintDomain: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
    ibanFingerprintVersion: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
    ibanLastFour: input.ibanLastFour,
    bankCode: input.bankCode,
    bankRegistryVersion: SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
    bankDisplayName: input.bankDisplayName,
    beneficiaryName: input.beneficiaryName,
    bic: null,
    status: "VERIFIED",
    verificationMethod: SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
    bankOwnershipVerified: false,
    ownerAttestationVersion: SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
    ownerAttestedAt: input.commandTime,
    verifiedAt: input.commandTime,
    verifiedBy: null,
    changeRequestedAt: null,
    settlementHoldUntil: null,
    supersededById: null,
    createdAt: input.commandTime,
    updatedAt: input.commandTime,
    version: 1,
  })
}

export function parseInitialVerifiedSettlementBeneficiaryDocument(
  value: unknown
): SettlementBeneficiaryProjection | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null
  }
  const record = value as Record<string, unknown>
  const envelope = record.ibanEnvelope as Record<string, unknown> | null
  const bank =
    typeof record.bankCode === "string"
      ? lookupSaudiBankByCode(record.bankCode)
      : null
  const createdAt = validDate(record.createdAt) ? record.createdAt : null
  const updatedAt = validDate(record.updatedAt) ? record.updatedAt : null
  const ownerAttestedAt = validDate(record.ownerAttestedAt)
    ? record.ownerAttestedAt
    : null
  const verifiedAt = validDate(record.verifiedAt) ? record.verifiedAt : null
  if (
    record.documentKind !== SETTLEMENT_BENEFICIARY_DOCUMENT_KIND ||
    record.schemaVersion !== SETTLEMENT_BENEFICIARY_SCHEMA_VERSION ||
    !isCreateReplayStatus(record.status) ||
    record.verificationMethod !== SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD ||
    record.bankOwnershipVerified !== false ||
    record.ownerAttestationVersion !==
      SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION ||
    record.ibanProtectionContextVersion !==
      SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION ||
    record.ibanFingerprintDomain !==
      SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN ||
    record.ibanFingerprintVersion !==
      SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION ||
    record.bankRegistryVersion !==
      SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION ||
    record.bic !== null ||
    typeof record._id !== "string" ||
    !isUuidV4(record._id) ||
    typeof record.ownerUserId !== "string" ||
    record.country !== "SA" ||
    !envelope ||
    Array.isArray(envelope) ||
    envelope.format !== "jnbk-field-v1" ||
    envelope.keyVersion !== 1 ||
    !isCanonicalBase64(envelope.iv, 12) ||
    !isCanonicalBase64(envelope.tag, 16) ||
    !isCanonicalBase64(envelope.ciphertext, 24) ||
    typeof record.ibanFingerprint !== "string" ||
    !/^[a-f0-9]{64}$/u.test(record.ibanFingerprint) ||
    typeof record.ibanLastFour !== "string" ||
    !/^\d{4}$/u.test(record.ibanLastFour) ||
    typeof record.bankCode !== "string" ||
    !/^\d{2}$/u.test(record.bankCode) ||
    !bank ||
    record.bankDisplayName !== bank.displayNameEn ||
    typeof record.beneficiaryName !== "string" ||
    normalizeBeneficiaryName(record.beneficiaryName) !==
      record.beneficiaryName ||
    !createdAt ||
    !updatedAt ||
    updatedAt.getTime() < createdAt.getTime() ||
    !ownerAttestedAt ||
    ownerAttestedAt.getTime() !== createdAt.getTime() ||
    !verifiedAt ||
    verifiedAt.getTime() !== createdAt.getTime() ||
    record.verifiedBy !== null ||
    !validNullableDate(record.changeRequestedAt) ||
    !validNullableDate(record.settlementHoldUntil) ||
    !validNullableUuid(record.supersededById) ||
    !Number.isSafeInteger(record.version) ||
    (record.version as number) < 1 ||
    ((record.version as number) === 1 &&
      (record.status !== "VERIFIED" ||
        updatedAt.getTime() !== createdAt.getTime() ||
        record.changeRequestedAt !== null ||
        record.settlementHoldUntil !== null ||
        record.supersededById !== null))
  ) {
    return null
  }
  let ownerUserId: InternalUserId
  try {
    ownerUserId = parseInternalUserId(record.ownerUserId)
  } catch {
    return null
  }
  return Object.freeze({
    _id: record._id,
    documentKind: SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
    schemaVersion: SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
    ownerUserId,
    country: "SA",
    ibanEnvelope: envelope as FieldEncryptionEnvelopeV1,
    ibanProtectionContextVersion:
      SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
    ibanFingerprint: record.ibanFingerprint,
    ibanFingerprintDomain: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
    ibanFingerprintVersion: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
    ibanLastFour: record.ibanLastFour,
    bankCode: record.bankCode,
    bankRegistryVersion: SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
    bankDisplayName: record.bankDisplayName,
    beneficiaryName: record.beneficiaryName,
    bic: null,
    status: record.status,
    verificationMethod: SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
    bankOwnershipVerified: false,
    ownerAttestationVersion: SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
    ownerAttestedAt,
    verifiedAt,
    verifiedBy: null,
    changeRequestedAt: record.changeRequestedAt,
    settlementHoldUntil: record.settlementHoldUntil,
    supersededById: record.supersededById,
    createdAt,
    updatedAt,
    version: record.version as number,
  })
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function validNullableDate(value: unknown): value is Date | null {
  return value === null || validDate(value)
}

function validNullableUuid(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && isUuidV4(value))
}

function isCanonicalBase64(value: unknown, expectedBytes: number): boolean {
  if (typeof value !== "string" || value.length === 0) return false
  const decoded = Buffer.from(value, "base64")
  return (
    decoded.length === expectedBytes &&
    decoded.toString("base64").replace(/=+$/u, "") === value.replace(/=+$/u, "")
  )
}

function isCreateReplayStatus(
  value: unknown
): value is Extract<
  SettlementBeneficiaryStatus,
  "VERIFIED" | "SUSPENDED" | "SUPERSEDED"
> {
  return value === "VERIFIED" || value === "SUSPENDED" || value === "SUPERSEDED"
}
