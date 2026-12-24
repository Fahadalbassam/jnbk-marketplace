import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  MONGO_TRANSACTION_CAPABILITY_REQUIREMENTS,
  OPERATIONAL_ADDRESS_ACTIVATION_GATE_NAMES,
  OPERATIONAL_ADDRESS_INVENTORY_COUNTER_NAMES,
  OPERATIONAL_ADDRESS_REQUIRED_INDEX_NAMES,
  buildOperationalAddressActivationGateFacts,
  evaluateOperationalAddressDecisionCase,
  evaluateMongoTransactionCapabilityProof,
  evaluateOperationalAddressIndexProof,
  evaluateOperationalAddressInventory,
  evaluateOperationalAddressRouteActivation,
  getOperationalAddressRequiredIndexManifest,
  readOperationalAddressDatabaseActivationProof,
  type MongoTransactionCapabilityFacts,
  type OperationalAddressActivationGateFacts,
  type OperationalAddressRuntimeIndexMetadata,
  type SanitizedAddressInventoryRow,
} from "@/lib/db/operational-address-activation-proof"

const BUYER = "11111111-1111-4111-8111-111111111111"
const SELLER = "22222222-2222-4222-8222-222222222222"
const CREATED = new Date("2026-08-10T00:00:00.000Z")
const UPDATED = new Date("2026-08-14T00:00:00.000Z")

function v1(
  overrides: Partial<SanitizedAddressInventoryRow> = {}
): SanitizedAddressInventoryRow {
  return {
    schemaFamily: "V1",
    ownerUserId: BUYER,
    purpose: "buyer_destination",
    state: "active",
    isDefault: true,
    version: 1,
    addressVersion: undefined,
    documentKind: undefined,
    createdAt: CREATED,
    updatedAt: UPDATED,
    reservedStructuredEvidenceCandidate: false,
    familyShapeValid: true,
    ...overrides,
  }
}

function v2(
  overrides: Partial<SanitizedAddressInventoryRow> = {}
): SanitizedAddressInventoryRow {
  return {
    schemaFamily: "V2",
    ownerUserId: SELLER,
    purpose: "seller_origin",
    state: "active",
    isDefault: true,
    version: 1,
    addressVersion: 1,
    documentKind: "JNBK_OPERATIONAL_ADDRESS",
    createdAt: CREATED,
    updatedAt: UPDATED,
    reservedStructuredEvidenceCandidate: false,
    familyShapeValid: true,
    ...overrides,
  }
}

function exactRuntimeIndexes(): OperationalAddressRuntimeIndexMetadata[] {
  return getOperationalAddressRequiredIndexManifest().map((definition) => ({
    name: definition.name,
    keys: definition.keys,
    unique: definition.unique,
    partialFilterExpression: definition.partialFilterExpression,
    sparse: definition.sparse,
  }))
}

function allProvenActivationFacts(): OperationalAddressActivationGateFacts {
  return Object.fromEntries(
    OPERATIONAL_ADDRESS_ACTIVATION_GATE_NAMES.map((name) => [name, "PROVEN"])
  ) as OperationalAddressActivationGateFacts
}

function allTransactionFacts(): MongoTransactionCapabilityFacts {
  return Object.fromEntries(
    MONGO_TRANSACTION_CAPABILITY_REQUIREMENTS.map((name) => [name, "PROVEN"])
  ) as MongoTransactionCapabilityFacts
}

function fakeDatabase(input: {
  collectionExists: boolean
  rows?: readonly SanitizedAddressInventoryRow[]
  indexes?: readonly OperationalAddressRuntimeIndexMetadata[]
}) {
  const aggregateToArray = vi.fn().mockResolvedValue(input.rows ?? [])
  const listIndexesToArray = vi.fn().mockResolvedValue(
    (input.indexes ?? []).map(({ keys, ...index }) => ({
      ...index,
      key: keys,
    }))
  )
  const collection = vi.fn(() => ({
    aggregate: vi.fn(() => ({ toArray: aggregateToArray })),
    listIndexes: vi.fn(() => ({ toArray: listIndexesToArray })),
  }))
  const hasNext = vi.fn().mockResolvedValue(input.collectionExists)
  const listCollections = vi.fn(() => ({ hasNext }))
  return {
    db: { collection, listCollections } as unknown as Db,
    aggregateToArray,
    collection,
    hasNext,
    listCollections,
    listIndexesToArray,
  }
}

describe("operational address sanitized inventory", () => {
  it("returns deterministic aggregate counts across buyer and seller groups", () => {
    const rows = [
      v1(),
      v1({
        ownerUserId: SELLER,
        purpose: "seller_origin",
        isDefault: false,
        reservedStructuredEvidenceCandidate: true,
      }),
      v2(),
      v2({
        ownerUserId: BUYER,
        purpose: "buyer_destination",
        isDefault: false,
      }),
      v1({ state: "superseded", isDefault: false }),
      v2({ state: "deleted", isDefault: false }),
    ]
    const first = evaluateOperationalAddressInventory(rows)
    const second = evaluateOperationalAddressInventory(rows)

    expect(first).toEqual(second)
    expect(first.counters).toMatchObject({
      TOTAL_V1: 3,
      ACTIVE_V1: 2,
      DEFAULT_V1: 1,
      TOTAL_V2: 3,
      ACTIVE_V2: 2,
      DEFAULT_V2: 1,
      OWNER_PURPOSE_COLLISION_GROUPS: 2,
      DUPLICATE_DEFAULT_GROUPS: 0,
      ZERO_DEFAULT_ACTIVE_GROUPS: 0,
      RESERVED_STRUCTURED_EVIDENCE_CANDIDATES: 1,
      RECONFIRM_REQUIRED: 2,
      LEGACY_ACTIVE_PLAINTEXT_ROWS: 2,
      V1_AND_V2_GROUPS: 2,
    })
    expect(first.coexistenceStatus).toBe("BLOCKED")
    expect(first.containsRawPii).toBe(false)
    expect(first.containsIdentifiers).toBe(false)
  })

  it("counts duplicate, cross-family, and zero-default groups", () => {
    const proof = evaluateOperationalAddressInventory([
      v1(),
      v1({ isDefault: true }),
      v2({ ownerUserId: BUYER, purpose: "buyer_destination" }),
      v2({ ownerUserId: SELLER, isDefault: false }),
    ])
    expect(proof.counters.DUPLICATE_DEFAULT_GROUPS).toBe(1)
    expect(proof.counters.OWNER_PURPOSE_COLLISION_GROUPS).toBe(1)
    expect(proof.counters.ZERO_DEFAULT_ACTIVE_GROUPS).toBe(1)
    expect(proof.coexistenceStatus).toBe("BLOCKED")
  })

  it("counts corrupt V1, corrupt V2, and unknown schema rows", () => {
    const proof = evaluateOperationalAddressInventory([
      v1({ version: 0 }),
      v2({ documentKind: "wrong" }),
      v1({
        schemaFamily: "UNKNOWN",
        ownerUserId: "not-an-owner",
        state: "unknown",
      }),
    ])
    expect(proof.counters).toMatchObject({
      CORRUPT_V1_ROWS: 1,
      CORRUPT_V2_ROWS: 1,
      CORRUPT_ROWS: 3,
    })
    expect(proof.coexistenceStatus).toBe("BLOCKED")
  })

  it("never reflects plaintext, ciphertext, digests, or identifiers", () => {
    const row = {
      ...v1(),
      label: "private-label-marker",
      phone: "+966500000000",
      line1: "private-street-marker",
      encryptedPii: "ciphertext-marker",
      canonicalPhoneDigest: "digest-marker",
    } as SanitizedAddressInventoryRow
    const serialized = JSON.stringify(
      evaluateOperationalAddressInventory([row])
    )
    expect(serialized).not.toMatch(
      /private-label-marker|private-street-marker|\+966500000000|ciphertext-marker|digest-marker|11111111-1111/i
    )
  })
})

describe("operational address runtime index proof", () => {
  it("accepts only the exact global, baseline, and five V2 definitions", () => {
    const proof = evaluateOperationalAddressIndexProof(exactRuntimeIndexes())
    expect(proof.status).toBe("EXACT")
    expect(proof.globalUniqueDefaultIndex).toBe("EXACT")
    expect(proof.baselineAddressIndexes).toBe("EXACT")
    expect(proof.v2RequiredIndexes).toBe("EXACT")
    expect(proof.items.map(({ name }) => name)).toEqual([
      ...OPERATIONAL_ADDRESS_REQUIRED_INDEX_NAMES,
    ])
  })

  it.each([
    [
      "unique flag",
      (indexes: OperationalAddressRuntimeIndexMetadata[]) =>
        indexes.map((index) =>
          index.name === "uq_addresses_owner_purpose_default"
            ? { ...index, unique: false }
            : index
        ),
      "REQUIRED_INDEX_UNIQUE_MISMATCH",
    ],
    [
      "key order",
      (indexes: OperationalAddressRuntimeIndexMetadata[]) =>
        indexes.map((index) =>
          index.name === "ix_addresses_owner_purpose_state"
            ? {
                ...index,
                keys: {
                  purpose: 1,
                  ownerUserId: 1,
                  state: 1,
                  updatedAt: -1,
                  _id: 1,
                },
              }
            : index
        ),
      "REQUIRED_INDEX_KEYS_MISMATCH",
    ],
    [
      "partial filter",
      (indexes: OperationalAddressRuntimeIndexMetadata[]) =>
        indexes.map((index) =>
          index.name === "uq_addresses_owner_purpose_default"
            ? {
                ...index,
                partialFilterExpression: {
                  state: "active",
                  isDefault: true,
                  schemaVersion: 2,
                },
              }
            : index
        ),
      "REQUIRED_INDEX_PARTIAL_FILTER_MISMATCH",
    ],
    [
      "collation",
      (indexes: OperationalAddressRuntimeIndexMetadata[]) =>
        indexes.map((index) =>
          index.name === "ix_addresses_owner_purpose_state"
            ? { ...index, collation: { locale: "en" } }
            : index
        ),
      "REQUIRED_INDEX_COLLATION_MISMATCH",
    ],
  ] as const)("rejects wrong %s", (_label, mutate, reason) => {
    const proof = evaluateOperationalAddressIndexProof(
      mutate(exactRuntimeIndexes())
    )
    expect(proof.status).toBe("NOT_EXACT")
    expect(proof.items.some((item) => item.reasonCodes.includes(reason))).toBe(
      true
    )
  })

  it("rejects missing and duplicated required definitions", () => {
    const exact = exactRuntimeIndexes()
    const missing = evaluateOperationalAddressIndexProof(exact.slice(1))
    expect(missing.items[0]).toMatchObject({
      status: "MISSING",
      reasonCodes: ["REQUIRED_INDEX_MISSING"],
    })
    expect(missing.globalUniqueDefaultIndex).toBe("MISSING")
    expect(missing.baselineAddressIndexes).toBe("EXACT")
    expect(missing.v2RequiredIndexes).toBe("EXACT")

    const duplicated = evaluateOperationalAddressIndexProof([
      ...exact,
      exact[2]!,
    ])
    expect(
      duplicated.items.find(({ name }) => name === exact[2]!.name)?.reasonCodes
    ).toContain("REQUIRED_INDEX_DUPLICATED")
  })

  it("rejects an extra schema-scoped replacement unique index", () => {
    const proof = evaluateOperationalAddressIndexProof([
      ...exactRuntimeIndexes(),
      {
        name: "uq_addresses_v2_owner_purpose_default_replacement",
        keys: { ownerUserId: 1, purpose: 1, isDefault: 1 },
        unique: true,
        partialFilterExpression: {
          schemaVersion: 2,
          state: "active",
          isDefault: true,
        },
      },
    ])
    expect(proof.status).toBe("NOT_EXACT")
    expect(proof.unexpectedAddressIndexes).toBe("PRESENT")
    expect(proof.reasonCodes).toContain("UNEXPECTED_ADDRESS_INDEX")
  })
})

describe("operational address database reader", () => {
  it("proves an absent namespace as zero inventory without collection operations", async () => {
    const fake = fakeDatabase({ collectionExists: false })

    const proof = await readOperationalAddressDatabaseActivationProof(fake.db)

    expect(fake.listCollections).toHaveBeenCalledWith(
      { name: "addresses" },
      { nameOnly: true }
    )
    expect(fake.collection).not.toHaveBeenCalled()
    expect(fake.aggregateToArray).not.toHaveBeenCalled()
    expect(fake.listIndexesToArray).not.toHaveBeenCalled()
    expect(proof.collectionStatus).toBe("ABSENT")
    expect(proof.inventory.status).toBe("PROVEN")
    expect(proof.inventory.coexistenceStatus).toBe("SAFE")
    expect(proof.inventory.counters).toEqual(
      Object.fromEntries(
        OPERATIONAL_ADDRESS_INVENTORY_COUNTER_NAMES.map((name) => [name, 0])
      )
    )
    expect(proof.inventory.containsRawPii).toBe(false)
    expect(proof.inventory.containsIdentifiers).toBe(false)
    expect(proof.databaseMutationPerformed).toBe(false)
    expect(proof.indexes.items).toHaveLength(
      OPERATIONAL_ADDRESS_REQUIRED_INDEX_NAMES.length
    )
    expect(proof.indexes.items.every((item) => item.status === "MISSING")).toBe(
      true
    )
    expect(proof.indexes.globalUniqueDefaultIndex).toBe("MISSING")
    expect(proof.indexes.baselineAddressIndexes).toBe("MISSING_OR_MISMATCH")
    expect(proof.indexes.v2RequiredIndexes).toBe("MISSING_OR_MISMATCH")
    expect(evaluateOperationalAddressDecisionCase(proof.inventory)).toBe(
      "CASE_A_NO_LEGACY_DATA"
    )
    expect(proof.inventory.counters.RECONFIRM_REQUIRED).toBe(0)
    expect(proof.inventory.counters.LEGACY_ACTIVE_PLAINTEXT_ROWS).toBe(0)

    const activation = evaluateOperationalAddressRouteActivation(
      buildOperationalAddressActivationGateFacts({
        inventory: proof.inventory,
        indexes: proof.indexes,
        transactionCapability: evaluateMongoTransactionCapabilityProof({
          ...allTransactionFacts(),
          TRANSACTIONS_SUPPORTED: "NOT_PROVEN",
        }),
        config: {
          FIELD_ENCRYPTION_KEY: "MISSING",
          FIELD_HMAC_KEY: "MISSING",
          RETENTION: "MISSING",
          BACKUP_RETENTION: "MISSING",
        },
        v1WriteFreeze: "NOT_PROVEN",
        v2FeatureFlag: "NOT_PROVEN",
      })
    )
    expect(activation.status).toBe("NOT_READY")
    expect(activation.reasonCodes).toEqual(
      expect.arrayContaining([
        "GLOBAL_UNIQUE_DEFAULT_INDEX_EXACT_NOT_PROVEN",
        "BASELINE_ADDRESS_INDEXES_EXACT_NOT_PROVEN",
        "V2_REQUIRED_INDEXES_EXACT_NOT_PROVEN",
        "MONGO_TRANSACTION_CAPABILITY_PROVEN_NOT_PROVEN",
      ])
    )
    expect(activation.reasonCodes).not.toContain("NO_CORRUPT_ROWS_NOT_PROVEN")
  })

  it("preserves aggregate and index truth for an existing empty collection", async () => {
    const fake = fakeDatabase({
      collectionExists: true,
      indexes: exactRuntimeIndexes(),
    })

    const proof = await readOperationalAddressDatabaseActivationProof(fake.db)

    expect(proof.collectionStatus).toBe("EXISTS")
    expect(fake.aggregateToArray).toHaveBeenCalledOnce()
    expect(fake.listIndexesToArray).toHaveBeenCalledOnce()
    expect(proof.inventory.counters.TOTAL_V1).toBe(0)
    expect(proof.inventory.counters.TOTAL_V2).toBe(0)
    expect(proof.indexes.status).toBe("EXACT")
  })
})

describe("operational address activation gate", () => {
  it("returns READY only when every finite gate is proven", () => {
    expect(
      evaluateOperationalAddressRouteActivation(allProvenActivationFacts())
    ).toEqual({ status: "READY", reasonCodes: [] })
  })

  it.each(OPERATIONAL_ADDRESS_ACTIVATION_GATE_NAMES)(
    "returns a finite reason when %s fails",
    (gate) => {
      const facts = { ...allProvenActivationFacts(), [gate]: "NOT_PROVEN" }
      expect(evaluateOperationalAddressRouteActivation(facts)).toEqual({
        status: "NOT_READY",
        reasonCodes: [`${gate}_NOT_PROVEN`],
      })
    }
  )

  it("derives corrupt, unique-index, legacy, and backup blockers", () => {
    const inventory = evaluateOperationalAddressInventory([v1({ version: 0 })])
    const indexes = evaluateOperationalAddressIndexProof(
      exactRuntimeIndexes().slice(1)
    )
    const transactionCapability = evaluateMongoTransactionCapabilityProof(
      allTransactionFacts()
    )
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
      v1WriteFreeze: "PROVEN",
      v2FeatureFlag: "PROVEN",
    })
    const result = evaluateOperationalAddressRouteActivation(facts)
    expect(result.status).toBe("NOT_READY")
    expect(result.reasonCodes).toEqual(
      expect.arrayContaining([
        "NO_CORRUPT_ROWS_NOT_PROVEN",
        "COEXISTENCE_POLICY_SAFE_NOT_PROVEN",
        "GLOBAL_UNIQUE_DEFAULT_INDEX_EXACT_NOT_PROVEN",
        "BACKUP_RETENTION_CONFIG_PROVEN_NOT_PROVEN",
      ])
    )
  })

  it("keeps clean V1, clean V2, corrupt, and collision decisions unchanged", () => {
    expect(
      evaluateOperationalAddressDecisionCase(
        evaluateOperationalAddressInventory([v1()])
      )
    ).toBe("CASE_B_CLEAN_LEGACY_RECONFIRMATION_REQUIRED")
    expect(
      evaluateOperationalAddressDecisionCase(
        evaluateOperationalAddressInventory([v2()])
      )
    ).toBe("CASE_A_NO_LEGACY_DATA")
    expect(
      evaluateOperationalAddressDecisionCase(
        evaluateOperationalAddressInventory([v1({ version: 0 })])
      )
    ).toBe("CASE_C_DATA_REMEDIATION_REQUIRED")
    expect(
      evaluateOperationalAddressDecisionCase(
        evaluateOperationalAddressInventory([
          v1(),
          v2({ ownerUserId: BUYER, purpose: "buyer_destination" }),
        ])
      )
    ).toBe("CASE_C_DATA_REMEDIATION_REQUIRED")
  })

  it("defines transaction capability without executing a mutation", () => {
    const missing = {
      ...allTransactionFacts(),
      SNAPSHOT_READ_CONCERN_ACCEPTED: "NOT_PROVEN" as const,
    }
    expect(evaluateMongoTransactionCapabilityProof(missing)).toEqual({
      status: "NOT_PROVEN",
      missingRequirements: ["SNAPSHOT_READ_CONCERN_ACCEPTED"],
      mutationExecuted: false,
    })
  })
})

describe("operational address proof source safety", () => {
  it("contains no database mutator, index apply, provider, decryption, or route code", () => {
    const sources = [
      resolve("lib/db/operational-address-activation-proof.ts"),
      resolve("scripts/address-v1-v2-dry-run.ts"),
      resolve("scripts/address-v1-v2-dry-run-cli.cjs"),
    ].map((path) => readFileSync(path, "utf8"))
    for (const source of sources) {
      expect(source).not.toMatch(
        /\.(?:insert|insertOne|insertMany|update|updateOne|updateMany|replace|replaceOne|delete|deleteOne|deleteMany|findOneAndUpdate|bulkWrite|createCollection|createIndex|createIndexes|dropIndex|dropIndexes|renameCollection)\s*\(/u
      )
      expect(source).not.toMatch(
        /\.(?:findOne|countDocuments|estimatedDocumentCount|startTransaction|withTransaction|commitTransaction|abortTransaction)\s*\(/u
      )
      expect(source).not.toMatch(/\bfetch\s*\(|\bdecrypt\w*\s*\(/iu)
      expect(source).not.toMatch(/next\/server|app[\\/]api|JNBKmobile/iu)
    }
  })
})
