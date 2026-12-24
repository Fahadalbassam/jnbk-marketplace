import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import type { Db, IndexDescription } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  applyOtoAddressBindingIndexes,
  getOtoAddressBindingRequiredIndexManifest,
  validateOtoAddressBindingIndexBootstrapEnv,
} from "@/lib/db/oto-address-binding-index-bootstrap"
import {
  getOperationalAddressRequiredIndexManifest,
  type OperationalAddressRuntimeIndexMetadata,
  type SanitizedAddressInventoryRow,
} from "@/lib/db/operational-address-activation-proof"

const VALID_ENV = Object.freeze({
  APP_ENV: "development",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI:
    "mongodb+srv://cluster0.example.net/?retryWrites=true&w=majority",
})

function runtimeIndex(
  definition: ReturnType<
    typeof getOtoAddressBindingRequiredIndexManifest
  >[number]
): OperationalAddressRuntimeIndexMetadata {
  return {
    name: definition.name,
    keys: definition.keys,
    unique: definition.unique,
    sparse: definition.sparse,
    partialFilterExpression: definition.partialFilterExpression,
  }
}

function exactMainIndexes(): OperationalAddressRuntimeIndexMetadata[] {
  return getOperationalAddressRequiredIndexManifest().map((definition) => ({
    name: definition.name,
    keys: definition.keys,
    unique: definition.unique,
    sparse: definition.sparse,
    partialFilterExpression: definition.partialFilterExpression,
  }))
}

function legacyRow(): SanitizedAddressInventoryRow {
  return {
    schemaFamily: "V1",
    ownerUserId: "11111111-1111-4111-8111-111111111111",
    purpose: "buyer_destination",
    state: "active",
    isDefault: true,
    version: 1,
    addressVersion: undefined,
    documentKind: undefined,
    createdAt: new Date("2026-08-15T00:00:00.000Z"),
    updatedAt: new Date("2026-08-15T00:00:00.000Z"),
    reservedStructuredEvidenceCandidate: false,
    familyShapeValid: true,
  }
}

function fakeDb(input: {
  mainRows?: readonly SanitizedAddressInventoryRow[]
  mainIndexes?: readonly OperationalAddressRuntimeIndexMetadata[]
  bindingExists?: boolean
  bindingDocuments?: number
  bindingIndexes?: readonly OperationalAddressRuntimeIndexMetadata[]
  createFailure?: boolean
}) {
  let bindingExists = input.bindingExists ?? false
  const bindingIndexes = [...(input.bindingIndexes ?? [])]
  const createIndexes = vi.fn(
    async (descriptions: readonly IndexDescription[]) => {
      if (input.createFailure) throw new Error("injected uncertain apply")
      bindingExists = true
      for (const description of descriptions) {
        bindingIndexes.push({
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
  const mainIndexes = input.mainIndexes ?? exactMainIndexes()
  const db = {
    listCollections: vi.fn((filter: { name: string }) => ({
      hasNext: vi.fn(async () =>
        filter.name === "addresses" ? true : bindingExists
      ),
    })),
    collection: vi.fn((name: string) => {
      if (name === "addresses") {
        return {
          aggregate: vi.fn(() => ({
            toArray: vi.fn().mockResolvedValue(input.mainRows ?? []),
          })),
          listIndexes: vi.fn(() => ({
            toArray: vi.fn(async () =>
              mainIndexes.map(({ keys, ...index }) => ({ ...index, key: keys }))
            ),
          })),
        }
      }
      return {
        countDocuments: vi.fn().mockResolvedValue(input.bindingDocuments ?? 0),
        listIndexes: vi.fn(() => ({
          toArray: vi.fn(async () =>
            bindingIndexes.map(({ keys, ...index }) => ({
              ...index,
              key: keys,
            }))
          ),
        })),
        createIndexes,
      }
    }),
  } as unknown as Db
  return { db, createIndexes, bindingIndexes }
}

describe("OTO address binding index bootstrap guards", () => {
  it("derives the exact four binding indexes from the current manifest", () => {
    expect(getOtoAddressBindingRequiredIndexManifest()).toHaveLength(4)
    expect(
      getOtoAddressBindingRequiredIndexManifest().every(
        (definition) => definition.collection === "address_provider_bindings"
      )
    ).toBe(true)
  })

  it("rejects non-development, the wrong database, and a non-Atlas target", () => {
    expect(
      validateOtoAddressBindingIndexBootstrapEnv({
        ...VALID_ENV,
        APP_ENV: "production",
      })
    ).toBe("APP_ENV_NOT_DEVELOPMENT")
    expect(
      validateOtoAddressBindingIndexBootstrapEnv({
        ...VALID_ENV,
        MONGODB_DB_NAME: "jnbk_v2_test",
      })
    ).toBe("DATABASE_NOT_JNBK_V2_DEV")
    expect(
      validateOtoAddressBindingIndexBootstrapEnv({
        ...VALID_ENV,
        MONGODB_URI: "mongodb://localhost:27017/?tls=false",
      })
    ).toBe("MONGO_TARGET_POLICY_REJECTED")
  })

  it.each([
    ["legacy", legacyRow()],
    ["corrupt", { ...legacyRow(), version: 0 }],
  ] as const)(
    "rejects non-empty %s main inventory before mutation",
    async (_label, mainRow) => {
      const fake = fakeDb({ mainRows: [mainRow] })
      await expect(
        applyOtoAddressBindingIndexes({ db: fake.db, env: VALID_ENV })
      ).resolves.toMatchObject({
        status: "REFUSED",
        refusalReason: "MAIN_ADDRESS_INVENTORY_NOT_EMPTY",
      })
      expect(fake.createIndexes).not.toHaveBeenCalled()
    }
  )

  it("rejects when any of the seven main address indexes is not exact", async () => {
    const fake = fakeDb({ mainIndexes: exactMainIndexes().slice(0, 6) })
    await expect(
      applyOtoAddressBindingIndexes({ db: fake.db, env: VALID_ENV })
    ).resolves.toMatchObject({
      status: "REFUSED",
      refusalReason: "MAIN_ADDRESS_INDEXES_NOT_EXACT",
    })
    expect(fake.createIndexes).not.toHaveBeenCalled()
  })

  it("rejects an existing binding document", async () => {
    const fake = fakeDb({ bindingExists: true, bindingDocuments: 1 })
    await expect(
      applyOtoAddressBindingIndexes({ db: fake.db, env: VALID_ENV })
    ).resolves.toMatchObject({
      status: "REFUSED",
      refusalReason: "BINDING_DOCUMENTS_PRESENT",
    })
    expect(fake.createIndexes).not.toHaveBeenCalled()
  })

  it("refuses a mismatched same-name binding index without repair", async () => {
    const [first] = getOtoAddressBindingRequiredIndexManifest()
    const fake = fakeDb({
      bindingExists: true,
      bindingIndexes: [{ ...runtimeIndex(first!), keys: { wrong: 1 } }],
    })
    await expect(
      applyOtoAddressBindingIndexes({ db: fake.db, env: VALID_ENV })
    ).resolves.toMatchObject({
      status: "REFUSED",
      refusalReason: "REQUIRED_BINDING_INDEX_MISMATCHED",
      createIndexesExecutions: 0,
    })
    expect(fake.createIndexes).not.toHaveBeenCalled()
  })

  it("refuses an unexpected binding index without dropping it", async () => {
    const fake = fakeDb({
      bindingExists: true,
      bindingIndexes: [
        {
          name: "ix_unreviewed_binding_index",
          keys: { createdAt: 1 },
        },
      ],
    })
    await expect(
      applyOtoAddressBindingIndexes({ db: fake.db, env: VALID_ENV })
    ).resolves.toMatchObject({
      status: "REFUSED",
      refusalReason: "UNEXPECTED_BINDING_INDEX_PRESENT",
      createIndexesExecutions: 0,
      indexDeletionPerformed: false,
    })
    expect(fake.createIndexes).not.toHaveBeenCalled()
  })
})

describe("OTO address binding index bootstrap application", () => {
  it("is idempotent when all exact indexes already exist", async () => {
    const fake = fakeDb({
      bindingExists: true,
      bindingIndexes:
        getOtoAddressBindingRequiredIndexManifest().map(runtimeIndex),
    })
    await expect(
      applyOtoAddressBindingIndexes({ db: fake.db, env: VALID_ENV })
    ).resolves.toMatchObject({
      status: "ALREADY_EXACT",
      requestedCount: 4,
      createdCount: 0,
      alreadyExactCount: 4,
      createIndexesExecutions: 0,
    })
    expect(fake.createIndexes).not.toHaveBeenCalled()
  })

  it("creates only missing manifest indexes once and proves exact readback", async () => {
    const manifest = getOtoAddressBindingRequiredIndexManifest()
    const fake = fakeDb({
      bindingExists: true,
      bindingIndexes: manifest.slice(0, 2).map(runtimeIndex),
    })
    const result = await applyOtoAddressBindingIndexes({
      db: fake.db,
      env: VALID_ENV,
    })
    expect(result).toMatchObject({
      status: "APPLIED",
      requestedCount: 4,
      createdCount: 2,
      alreadyExactCount: 2,
      createIndexesExecutions: 1,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
      bindingAfter: {
        documentCount: 0,
        exactCount: 4,
        unexpectedIndexes: "NONE",
      },
    })
    expect(fake.createIndexes).toHaveBeenCalledOnce()
    expect(
      fake.createIndexes.mock.calls[0]![0].map(
        (description: IndexDescription) => description.name
      )
    ).toEqual(manifest.slice(2).map((definition) => definition.name))
  })

  it("does not retry an uncertain createIndexes execution", async () => {
    const fake = fakeDb({ createFailure: true })
    await expect(
      applyOtoAddressBindingIndexes({ db: fake.db, env: VALID_ENV })
    ).resolves.toMatchObject({
      status: "MUTATION_UNCERTAIN",
      createdCount: null,
      createIndexesExecutions: 1,
    })
    expect(fake.createIndexes).toHaveBeenCalledOnce()
  })

  it("contains no document writes, index drops, or collection drops", () => {
    const source = readFileSync(
      resolve("lib/db/oto-address-binding-index-bootstrap.ts"),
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
