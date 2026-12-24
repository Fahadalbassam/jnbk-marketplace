import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import type { Db, IndexDescription } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  applyOperationalAddressIndexes,
  validateOperationalAddressIndexBootstrapEnv,
} from "@/lib/db/operational-address-index-bootstrap"
import {
  getOperationalAddressRequiredIndexManifest,
  type OperationalAddressRuntimeIndexMetadata,
  type SanitizedAddressInventoryRow,
} from "@/lib/db/operational-address-activation-proof"

const OWNER = "11111111-1111-4111-8111-111111111111"
const DATE = new Date("2026-08-14T00:00:00.000Z")
const VALID_ENV = Object.freeze({
  APP_ENV: "development",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI:
    "mongodb+srv://cluster0.example.net/?retryWrites=true&w=majority",
})

function row(
  overrides: Partial<SanitizedAddressInventoryRow> = {}
): SanitizedAddressInventoryRow {
  return {
    schemaFamily: "V2",
    ownerUserId: OWNER,
    purpose: "buyer_destination",
    state: "active",
    isDefault: true,
    version: 1,
    addressVersion: 1,
    documentKind: "JNBK_OPERATIONAL_ADDRESS",
    createdAt: DATE,
    updatedAt: DATE,
    reservedStructuredEvidenceCandidate: false,
    familyShapeValid: true,
    ...overrides,
  }
}

function exactIndexes(): OperationalAddressRuntimeIndexMetadata[] {
  return getOperationalAddressRequiredIndexManifest().map((definition) => ({
    name: definition.name,
    keys: definition.keys,
    unique: definition.unique,
    sparse: definition.sparse,
    partialFilterExpression: definition.partialFilterExpression,
  }))
}

function fakeDb(input: {
  exists?: boolean
  rows?: readonly SanitizedAddressInventoryRow[]
  indexes?: readonly OperationalAddressRuntimeIndexMetadata[]
  createFailure?: boolean
}) {
  let exists = input.exists ?? false
  const rows = [...(input.rows ?? [])]
  const indexes = [...(input.indexes ?? [])]
  const createIndexes = vi.fn(
    async (descriptions: readonly IndexDescription[]) => {
      if (input.createFailure) throw new Error("injected uncertain apply")
      exists = true
      for (const description of descriptions) {
        indexes.push({
          name: description.name!,
          keys: Object.fromEntries(description.key as Map<string, 1 | -1>),
          unique: description.unique,
          sparse: description.sparse,
          partialFilterExpression: description.partialFilterExpression as
            Readonly<Record<string, unknown>> | undefined,
        })
      }
      return descriptions.map((description) => description.name!)
    }
  )
  const collection = vi.fn(() => ({
    aggregate: vi.fn(() => ({ toArray: vi.fn().mockResolvedValue(rows) })),
    listIndexes: vi.fn(() => ({
      toArray: vi.fn(async () =>
        indexes.map(({ keys, ...index }) => ({ ...index, key: keys }))
      ),
    })),
    createIndexes,
  }))
  const db = {
    listCollections: vi.fn(() => ({
      hasNext: vi.fn(async () => exists),
    })),
    collection,
  } as unknown as Db
  return { db, collection, createIndexes, indexes }
}

describe("operational address index bootstrap guards", () => {
  it("rejects non-development and the wrong database", () => {
    expect(
      validateOperationalAddressIndexBootstrapEnv({
        ...VALID_ENV,
        APP_ENV: "production",
      })
    ).toBe("APP_ENV_NOT_DEVELOPMENT")
    expect(
      validateOperationalAddressIndexBootstrapEnv({
        ...VALID_ENV,
        MONGODB_DB_NAME: "jnbk_v2_test",
      })
    ).toBe("DATABASE_NOT_JNBK_V2_DEV")
  })

  it("rejects Atlas targets that fail the existing Mongo URI policy", () => {
    expect(
      validateOperationalAddressIndexBootstrapEnv({
        ...VALID_ENV,
        MONGODB_URI: "mongodb://localhost:27017/?tls=false",
      })
    ).toBe("MONGO_TARGET_POLICY_REJECTED")
  })

  it.each([
    [
      "legacy rows",
      [
        row({
          schemaFamily: "V1",
          addressVersion: undefined,
          documentKind: undefined,
        }),
      ],
      "INVENTORY_NOT_CASE_A",
    ],
    ["V2 rows", [row()], "INVENTORY_COUNTER_NOT_ZERO"],
    ["corrupt rows", [row({ version: 0 })], "INVENTORY_NOT_CASE_A"],
    ["duplicate defaults", [row(), row()], "INVENTORY_NOT_CASE_A"],
    ["zero-default state", [row({ isDefault: false })], "INVENTORY_NOT_CASE_A"],
  ] as const)(
    "refuses %s before createIndexes",
    async (_label, rows, reason) => {
      const fake = fakeDb({ exists: true, rows })
      const result = await applyOperationalAddressIndexes({
        db: fake.db,
        env: VALID_ENV,
      })
      expect(result).toMatchObject({ status: "REFUSED", refusalReason: reason })
      expect(fake.createIndexes).not.toHaveBeenCalled()
    }
  )

  it("refuses a mismatched same-name index without repairing it", async () => {
    const [first] = exactIndexes()
    const fake = fakeDb({
      exists: true,
      indexes: [{ ...first!, keys: { wrong: 1 } }],
    })
    const result = await applyOperationalAddressIndexes({
      db: fake.db,
      env: VALID_ENV,
    })
    expect(result).toMatchObject({
      status: "REFUSED",
      refusalReason: "REQUIRED_INDEX_MISMATCHED",
      createIndexesExecutions: 0,
    })
    expect(fake.createIndexes).not.toHaveBeenCalled()
  })
})

describe("operational address index bootstrap application", () => {
  it("skips exact existing indexes idempotently", async () => {
    const fake = fakeDb({ exists: true, indexes: exactIndexes() })
    const result = await applyOperationalAddressIndexes({
      db: fake.db,
      env: VALID_ENV,
    })
    expect(result).toMatchObject({
      status: "ALREADY_EXACT",
      requestedCount: 7,
      createdCount: 0,
      alreadyExactCount: 7,
      createIndexesExecutions: 0,
    })
    expect(fake.createIndexes).not.toHaveBeenCalled()
  })

  it("creates only missing required indexes in one call and reads back exactness", async () => {
    const existing = exactIndexes().slice(0, 2)
    const fake = fakeDb({ exists: true, indexes: existing })
    const result = await applyOperationalAddressIndexes({
      db: fake.db,
      env: VALID_ENV,
    })
    expect(result).toMatchObject({
      status: "APPLIED",
      requestedCount: 7,
      createdCount: 5,
      alreadyExactCount: 2,
      exactAfterCount: 7,
      createIndexesExecutions: 1,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
    })
    expect(fake.createIndexes).toHaveBeenCalledOnce()
    expect(
      fake.createIndexes.mock.calls[0]![0].map(
        (description: IndexDescription) => description.name
      )
    ).toEqual(
      exactIndexes()
        .slice(2)
        .map(({ name }) => name)
    )
  })

  it("performs one readback and reports uncertainty without retry", async () => {
    const fake = fakeDb({ createFailure: true })
    const result = await applyOperationalAddressIndexes({
      db: fake.db,
      env: VALID_ENV,
    })
    expect(result).toMatchObject({
      status: "MUTATION_UNCERTAIN",
      createdCount: null,
      createIndexesExecutions: 1,
    })
    expect(fake.createIndexes).toHaveBeenCalledOnce()
  })

  it("contains no document mutation or index deletion API", () => {
    const source = readFileSync(
      resolve("lib/db/operational-address-index-bootstrap.ts"),
      "utf8"
    )
    expect(source).not.toMatch(
      /\.(?:insert|insertOne|insertMany|update|updateOne|updateMany|replace|replaceOne|delete|deleteOne|deleteMany|findOneAndUpdate|bulkWrite)\s*\(/u
    )
    expect(source).not.toMatch(
      /\.(?:dropIndex|dropIndexes|dropCollection|renameCollection)\s*\(/u
    )
    expect(source.match(/\.createIndexes\s*\(/gu)).toHaveLength(1)
  })
})
