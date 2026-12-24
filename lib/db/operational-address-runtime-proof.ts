import "server-only"

import type { Db, MongoClient } from "mongodb"

import {
  ADDRESS_RETENTION_POLICY_AUTHORITY,
  ADDRESS_RETENTION_POLICY_V1,
  ADDRESS_RETENTION_POLICY_VERSION,
  addCalendarMonthsUtc,
  computeDeletedAddressPurgeSchedule,
} from "@/lib/account/addresses/retention"
import {
  evaluateMongoTransactionCapabilityProof,
  type MongoTransactionCapabilityFacts,
  type MongoTransactionCapabilityProof,
  type OperationalAddressConfigStatus,
  type ProofFactStatus,
} from "@/lib/db/operational-address-activation-proof"
import { classifyServiceGigTransactionFailure } from "@/lib/db/repositories/service-gig-transaction"
import {
  decryptFieldValueWithContext,
  encryptFieldValueWithContext,
  fingerprintFieldValueWithContext,
  type FieldEncryptionContext,
} from "@/lib/security/field-encryption"

export type OperationalAddressCryptoRuntimeProof = Readonly<{
  FIELD_ENCRYPTION_KEY: OperationalAddressConfigStatus
  FIELD_HMAC_KEY: OperationalAddressConfigStatus
  AES_256_GCM_ENCRYPT_SUCCEEDS: ProofFactStatus
  CONTEXTUAL_DECRYPT_SUCCEEDS: ProofFactStatus
  WRONG_CONTEXT_DECRYPT_FAILS: ProofFactStatus
  FINGERPRINT_DETERMINISTIC: ProofFactStatus
  DOMAIN_SEPARATION_INTACT: ProofFactStatus
  containsSecretDetails: false
  containsProtectedValues: false
}>

export type OperationalAddressRetentionRuntimeProof = Readonly<{
  RETENTION: "CONFIGURED_VALID" | "INVALID"
  BACKUP_RETENTION_POLICY: ProofFactStatus
  BACKUP_RETENTION_RUNTIME: "NOT_PROVEN"
  backupPolicyBound: "35_DAYS_MAX" | "NOT_PROVEN"
}>

export type OperationalAddressTransactionRuntimeProof = Readonly<{
  facts: MongoTransactionCapabilityFacts
  proof: MongoTransactionCapabilityProof
  boundedReadCompleted: boolean
  databaseMutationPerformed: false
}>

const SYNTHETIC_CONTEXT: FieldEncryptionContext = Object.freeze({
  documentKind: "JNBK_OPERATIONAL_ADDRESS_PROOF",
  schemaVersion: 2,
  addressId: "synthetic-address-proof",
  ownerUserId: "synthetic-owner-proof",
  purpose: "runtime-proof",
  addressVersion: 1,
  fieldPurpose: "synthetic-field",
})

function envConfigStatus(
  name: "JNBK_FIELD_ENCRYPTION_KEY_V1" | "JNBK_FIELD_HMAC_KEY_V1",
  valid: boolean
): OperationalAddressConfigStatus {
  if (!process.env[name]) return "MISSING"
  return valid ? "CONFIGURED_VALID" : "INVALID"
}

export function proveOperationalAddressCryptoRuntime(): OperationalAddressCryptoRuntimeProof {
  let encryptSucceeded = false
  let decryptSucceeded = false
  let wrongContextFailed = false
  try {
    const envelope = encryptFieldValueWithContext(
      "synthetic-non-user-value",
      SYNTHETIC_CONTEXT
    )
    encryptSucceeded = true
    decryptSucceeded =
      decryptFieldValueWithContext(envelope, SYNTHETIC_CONTEXT) ===
      "synthetic-non-user-value"
    try {
      decryptFieldValueWithContext(envelope, {
        ...SYNTHETIC_CONTEXT,
        fieldPurpose: "synthetic-wrong-context",
      })
    } catch {
      wrongContextFailed = true
    }
  } catch {
    // Finite status below; never expose key or envelope details.
  }

  let deterministic = false
  let domainSeparated = false
  try {
    const first = fingerprintFieldValueWithContext("synthetic-non-user-value", {
      domain: "jnbk-address-proof-a",
      digestVersion: 1,
    })
    const second = fingerprintFieldValueWithContext(
      "synthetic-non-user-value",
      {
        domain: "jnbk-address-proof-a",
        digestVersion: 1,
      }
    )
    const separated = fingerprintFieldValueWithContext(
      "synthetic-non-user-value",
      {
        domain: "jnbk-address-proof-b",
        digestVersion: 1,
      }
    )
    deterministic = first === second
    domainSeparated = first !== separated
  } catch {
    // Finite status below; never expose key or digest details.
  }

  return Object.freeze({
    FIELD_ENCRYPTION_KEY: envConfigStatus(
      "JNBK_FIELD_ENCRYPTION_KEY_V1",
      encryptSucceeded && decryptSucceeded && wrongContextFailed
    ),
    FIELD_HMAC_KEY: envConfigStatus(
      "JNBK_FIELD_HMAC_KEY_V1",
      deterministic && domainSeparated
    ),
    AES_256_GCM_ENCRYPT_SUCCEEDS: encryptSucceeded ? "PROVEN" : "NOT_PROVEN",
    CONTEXTUAL_DECRYPT_SUCCEEDS: decryptSucceeded ? "PROVEN" : "NOT_PROVEN",
    WRONG_CONTEXT_DECRYPT_FAILS: wrongContextFailed ? "PROVEN" : "NOT_PROVEN",
    FINGERPRINT_DETERMINISTIC: deterministic ? "PROVEN" : "NOT_PROVEN",
    DOMAIN_SEPARATION_INTACT: domainSeparated ? "PROVEN" : "NOT_PROVEN",
    containsSecretDetails: false,
    containsProtectedValues: false,
  })
}

export function proveOperationalAddressRetentionRuntime(): OperationalAddressRetentionRuntimeProof {
  const calendarResult = addCalendarMonthsUtc(
    new Date("2024-02-29T10:11:12.000Z"),
    24
  )
  const purgeResult = computeDeletedAddressPurgeSchedule({
    policyVersion: ADDRESS_RETENTION_POLICY_VERSION,
    deletedOrSupersededAt: new Date("2024-02-29T10:00:00.000Z"),
    evaluatedAt: new Date("2024-03-30T10:00:00.000Z"),
    activeHold: false,
  })
  const configured =
    ADDRESS_RETENTION_POLICY_VERSION === "operational-address-retention-v1" &&
    ADDRESS_RETENTION_POLICY_AUTHORITY ===
      "PROVISIONAL_JNBK_OPERATIONAL_CONTROLS" &&
    ADDRESS_RETENTION_POLICY_V1.version === ADDRESS_RETENTION_POLICY_VERSION &&
    ADDRESS_RETENTION_POLICY_V1.authority ===
      ADDRESS_RETENTION_POLICY_AUTHORITY &&
    calendarResult.toISOString() === "2026-02-28T10:11:12.000Z" &&
    purgeResult.action === "PRECISE_PII_PURGE_DUE"
  const backupPolicyBound =
    ADDRESS_RETENTION_POLICY_V1.productionBackup.privateAlphaMaximumDays === 35

  return Object.freeze({
    RETENTION: configured ? "CONFIGURED_VALID" : "INVALID",
    BACKUP_RETENTION_POLICY: backupPolicyBound ? "PROVEN" : "NOT_PROVEN",
    BACKUP_RETENTION_RUNTIME: "NOT_PROVEN",
    backupPolicyBound: backupPolicyBound ? "35_DAYS_MAX" : "NOT_PROVEN",
  })
}

export function proveUnknownCommitFailsClosed(): ProofFactStatus {
  const outcome = classifyServiceGigTransactionFailure({
    hasErrorLabel: (label: string) =>
      label === "UnknownTransactionCommitResult",
  })
  return outcome.code === "UNKNOWN_COMMIT_RESULT" &&
    outcome.mayHaveCommitted &&
    outcome.retryBusinessCommand === false
    ? "PROVEN"
    : "NOT_PROVEN"
}

function emptyTransactionFacts(): Record<
  keyof MongoTransactionCapabilityFacts,
  ProofFactStatus
> {
  return {
    SESSIONS_SUPPORTED: "NOT_PROVEN",
    TRANSACTIONS_SUPPORTED: "NOT_PROVEN",
    SNAPSHOT_READ_CONCERN_ACCEPTED: "NOT_PROVEN",
    MAJORITY_WRITE_CONCERN_ACCEPTED: "NOT_PROVEN",
    PRIMARY_READ_PREFERENCE_ENFORCED: "NOT_PROVEN",
    UNKNOWN_COMMIT_FAILS_CLOSED: proveUnknownCommitFailsClosed(),
  }
}

export async function proveMongoTransactionCapabilityRuntime(input: {
  client: MongoClient
  db: Db
}): Promise<OperationalAddressTransactionRuntimeProof> {
  const facts = emptyTransactionFacts()
  let boundedReadCompleted = false
  let session: ReturnType<MongoClient["startSession"]> | null = null

  try {
    session = input.client.startSession()
    facts.SESSIONS_SUPPORTED = "PROVEN"
    session.startTransaction({
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
      readPreference: "primary",
    })
    await input.db
      .collection("addresses")
      .find({}, { session, projection: { _id: 1 } })
      .limit(1)
      .hasNext()
    boundedReadCompleted = true
    await session.commitTransaction()
    facts.TRANSACTIONS_SUPPORTED = "PROVEN"
    facts.SNAPSHOT_READ_CONCERN_ACCEPTED = "PROVEN"
    facts.MAJORITY_WRITE_CONCERN_ACCEPTED = "PROVEN"
    facts.PRIMARY_READ_PREFERENCE_ENFORCED = "PROVEN"
  } catch {
    // Preserve only finite proof classifications; never expose topology details.
  } finally {
    if (session) await session.endSession()
  }

  const frozenFacts = Object.freeze(facts)
  return Object.freeze({
    facts: frozenFacts,
    proof: evaluateMongoTransactionCapabilityProof(frozenFacts),
    boundedReadCompleted,
    databaseMutationPerformed: false,
  })
}
