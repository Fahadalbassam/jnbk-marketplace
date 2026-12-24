import type { ClientSession, Db, MongoClient } from "mongodb"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  buildOperationalAddressActivationGateFacts,
  evaluateMongoTransactionCapabilityProof,
  evaluateOperationalAddressIndexProof,
  evaluateOperationalAddressInventory,
  evaluateOperationalAddressRouteActivation,
  getOperationalAddressRequiredIndexManifest,
} from "@/lib/db/operational-address-activation-proof"
import {
  proveMongoTransactionCapabilityRuntime,
  proveOperationalAddressCryptoRuntime,
  proveOperationalAddressRetentionRuntime,
  proveUnknownCommitFailsClosed,
} from "@/lib/db/operational-address-runtime-proof"

const ORIGINAL_ENCRYPTION_KEY = process.env.JNBK_FIELD_ENCRYPTION_KEY_V1
const ORIGINAL_HMAC_KEY = process.env.JNBK_FIELD_HMAC_KEY_V1

afterEach(() => {
  if (ORIGINAL_ENCRYPTION_KEY === undefined) {
    delete process.env.JNBK_FIELD_ENCRYPTION_KEY_V1
  } else {
    process.env.JNBK_FIELD_ENCRYPTION_KEY_V1 = ORIGINAL_ENCRYPTION_KEY
  }
  if (ORIGINAL_HMAC_KEY === undefined) {
    delete process.env.JNBK_FIELD_HMAC_KEY_V1
  } else {
    process.env.JNBK_FIELD_HMAC_KEY_V1 = ORIGINAL_HMAC_KEY
  }
})

function transactionHarness(failure: "NONE" | "READ" | "COMMIT" = "NONE") {
  const startTransaction = vi.fn()
  const commitTransaction = vi.fn(async () => {
    if (failure === "COMMIT") throw new Error("injected commit failure")
  })
  const endSession = vi.fn().mockResolvedValue(undefined)
  const session = {
    startTransaction,
    commitTransaction,
    endSession,
  } as unknown as ClientSession
  const hasNext = vi.fn(async () => {
    if (failure === "READ") throw new Error("injected read failure")
    return false
  })
  const limit = vi.fn(() => ({ hasNext }))
  const find = vi.fn(() => ({ limit }))
  const db = { collection: vi.fn(() => ({ find })) } as unknown as Db
  const client = {
    startSession: vi.fn(() => session),
  } as unknown as MongoClient
  return { client, db, startTransaction, commitTransaction, endSession, find }
}

describe("operational address transaction capability proof", () => {
  it("commits one bounded read-only transaction with the exact options", async () => {
    const harness = transactionHarness()
    const result = await proveMongoTransactionCapabilityRuntime(harness)
    expect(harness.startTransaction).toHaveBeenCalledWith({
      readConcern: { level: "snapshot" },
      writeConcern: { w: "majority" },
      readPreference: "primary",
    })
    expect(harness.find).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        projection: { _id: 1 },
        session: expect.anything(),
      })
    )
    expect(harness.commitTransaction).toHaveBeenCalledOnce()
    expect(harness.endSession).toHaveBeenCalledOnce()
    expect(result.proof.status).toBe("PROVEN")
    expect(result.databaseMutationPerformed).toBe(false)
  })

  it.each(["READ", "COMMIT"] as const)(
    "returns finite NOT_PROVEN facts for a %s failure",
    async (failure) => {
      const result = await proveMongoTransactionCapabilityRuntime(
        transactionHarness(failure)
      )
      expect(result.proof.status).toBe("NOT_PROVEN")
      expect(Object.values(result.facts)).toEqual(
        expect.arrayContaining(["PROVEN", "NOT_PROVEN"])
      )
    }
  )

  it("proves unknown commits fail closed from the existing classifier", () => {
    expect(proveUnknownCommitFailsClosed()).toBe("PROVEN")
  })
})

describe("operational address local configuration proof", () => {
  it("proves valid crypto behavior without returning secrets or protected values", () => {
    process.env.JNBK_FIELD_ENCRYPTION_KEY_V1 = Buffer.alloc(32, 11).toString(
      "base64"
    )
    process.env.JNBK_FIELD_HMAC_KEY_V1 = Buffer.alloc(32, 12).toString("base64")
    const result = proveOperationalAddressCryptoRuntime()
    expect(result).toMatchObject({
      FIELD_ENCRYPTION_KEY: "CONFIGURED_VALID",
      FIELD_HMAC_KEY: "CONFIGURED_VALID",
      AES_256_GCM_ENCRYPT_SUCCEEDS: "PROVEN",
      CONTEXTUAL_DECRYPT_SUCCEEDS: "PROVEN",
      WRONG_CONTEXT_DECRYPT_FAILS: "PROVEN",
      FINGERPRINT_DETERMINISTIC: "PROVEN",
      DOMAIN_SEPARATION_INTACT: "PROVEN",
      containsSecretDetails: false,
      containsProtectedValues: false,
    })
    expect(JSON.stringify(result)).not.toMatch(
      /synthetic-non-user-value|synthetic-address-proof|synthetic-owner-proof|CwsLCwsL|DAwMDAwM/i
    )
  })

  it("classifies missing and invalid keys without details", () => {
    delete process.env.JNBK_FIELD_ENCRYPTION_KEY_V1
    process.env.JNBK_FIELD_HMAC_KEY_V1 = "invalid"
    expect(proveOperationalAddressCryptoRuntime()).toMatchObject({
      FIELD_ENCRYPTION_KEY: "MISSING",
      FIELD_HMAC_KEY: "INVALID",
    })
  })

  it("proves the exact provisional retention policy and 35-day policy bound", () => {
    expect(proveOperationalAddressRetentionRuntime()).toEqual({
      RETENTION: "CONFIGURED_VALID",
      BACKUP_RETENTION_POLICY: "PROVEN",
      BACKUP_RETENTION_RUNTIME: "NOT_PROVEN",
      backupPolicyBound: "35_DAYS_MAX",
    })
  })
})

describe("operational address post-bootstrap activation", () => {
  it("remains NOT_READY only for the three legitimately deferred gates", () => {
    const inventory = evaluateOperationalAddressInventory([])
    const indexes = evaluateOperationalAddressIndexProof(
      getOperationalAddressRequiredIndexManifest().map((definition) => ({
        name: definition.name,
        keys: definition.keys,
        unique: definition.unique,
        sparse: definition.sparse,
        partialFilterExpression: definition.partialFilterExpression,
      }))
    )
    const transactionCapability = evaluateMongoTransactionCapabilityProof({
      SESSIONS_SUPPORTED: "PROVEN",
      TRANSACTIONS_SUPPORTED: "PROVEN",
      SNAPSHOT_READ_CONCERN_ACCEPTED: "PROVEN",
      MAJORITY_WRITE_CONCERN_ACCEPTED: "PROVEN",
      PRIMARY_READ_PREFERENCE_ENFORCED: "PROVEN",
      UNKNOWN_COMMIT_FAILS_CLOSED: "PROVEN",
    })
    const facts = buildOperationalAddressActivationGateFacts({
      inventory,
      indexes,
      transactionCapability,
      config: {
        FIELD_ENCRYPTION_KEY: "CONFIGURED_VALID",
        FIELD_HMAC_KEY: "CONFIGURED_VALID",
        RETENTION: "CONFIGURED_VALID",
        BACKUP_RETENTION: "MISSING",
      },
      v1WriteFreeze: "NOT_PROVEN",
      v2FeatureFlag: "NOT_PROVEN",
    })
    expect(evaluateOperationalAddressRouteActivation(facts)).toEqual({
      status: "NOT_READY",
      reasonCodes: [
        "BACKUP_RETENTION_CONFIG_PROVEN_NOT_PROVEN",
        "V1_WRITE_FREEZE_READY_NOT_PROVEN",
        "V2_FEATURE_FLAG_READY_NOT_PROVEN",
      ],
    })
  })
})
