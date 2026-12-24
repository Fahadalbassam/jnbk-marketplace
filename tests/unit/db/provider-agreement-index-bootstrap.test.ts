import { describe, expect, it, vi } from "vitest"

import type { Db } from "mongodb"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import {
  PROVIDER_AGREEMENT_INDEX_COLLECTION,
  PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX,
  getProviderAgreementRequiredIndexManifest,
  providerAgreementIndexExitCode,
  runProviderAgreementIndexBootstrap,
  validateProviderAgreementIndexBootstrapEnv,
  validateProviderAgreementIndexManifest,
  type ProviderAgreementIndexBootstrapEnv,
  type ProviderAgreementIndexMode,
} from "@/lib/db/provider-agreement-index-bootstrap"

const DEV_ENV: ProviderAgreementIndexBootstrapEnv = Object.freeze({
  APP_ENV: "development",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI: "mongodb://replica-a.example.net:27017/?ssl=true",
})

const CURRENT_INDEX = "ix_provider_agreement_versions_current"

type LiveIndex = Readonly<{
  name: string
  key: Readonly<Record<string, number>>
  unique?: boolean
  sparse?: boolean
  partialFilterExpression?: Readonly<Record<string, unknown>>
  collation?: Readonly<Record<string, unknown>>
  hidden?: boolean
}>

function createDbStub(
  options: Readonly<{
    collectionExists?: boolean
    indexes?: readonly LiveIndex[]
    createIndexesThrows?: boolean
    listIndexesThrows?: boolean
    indexesAfterCreate?: readonly LiveIndex[]
  }> = {}
) {
  const calls = {
    collections: [] as string[],
    createIndexes: [] as unknown[][],
    dropIndex: 0,
    dropIndexes: 0,
    listIndexes: 0,
    documentWrites: 0,
  }
  let current = options.indexes ?? []
  const exists = options.collectionExists ?? true

  const collection = (name: string) => {
    calls.collections.push(name)
    return {
      listIndexes: () => {
        calls.listIndexes += 1
        return {
          toArray: async () => {
            if (options.listIndexesThrows) throw new Error("unavailable")
            return current.map((item) => ({ ...item }))
          },
        }
      },
      createIndexes: async (descriptions: unknown[]) => {
        calls.createIndexes.push(descriptions)
        if (options.createIndexesThrows) throw new Error("createIndexes failed")
        current = options.indexesAfterCreate ?? [
          ...current,
          ...descriptions.map((description) => {
            const value = description as {
              name: string
              key: Map<string, number>
              unique?: boolean
              sparse?: boolean
              partialFilterExpression?: Readonly<Record<string, unknown>>
            }
            return {
              name: value.name,
              key: Object.fromEntries(value.key),
              ...(value.unique === undefined ? {} : { unique: value.unique }),
              ...(value.sparse === undefined ? {} : { sparse: value.sparse }),
              ...(value.partialFilterExpression === undefined
                ? {}
                : { partialFilterExpression: value.partialFilterExpression }),
            }
          }),
        ]
        return { acknowledged: true }
      },
      dropIndex: async () => {
        calls.dropIndex += 1
      },
      dropIndexes: async () => {
        calls.dropIndexes += 1
      },
      insertOne: async () => {
        calls.documentWrites += 1
      },
      updateOne: async () => {
        calls.documentWrites += 1
      },
      deleteOne: async () => {
        calls.documentWrites += 1
      },
    }
  }

  const db = {
    collection,
    listCollections: () => ({
      toArray: async () =>
        exists ? [{ name: PROVIDER_AGREEMENT_INDEX_COLLECTION }] : [],
    }),
  } as unknown as Db

  return { db, calls, live: () => current }
}

function manifestAsLiveIndexes(): readonly LiveIndex[] {
  return getProviderAgreementRequiredIndexManifest().map((definition) => ({
    name: definition.name,
    key: definition.keys,
    ...(definition.unique === undefined ? {} : { unique: definition.unique }),
    ...(definition.sparse === undefined ? {} : { sparse: definition.sparse }),
    ...(definition.partialFilterExpression === undefined
      ? {}
      : { partialFilterExpression: definition.partialFilterExpression }),
  }))
}

function run(
  db: Db,
  mode: ProviderAgreementIndexMode,
  env: ProviderAgreementIndexBootstrapEnv = DEV_ENV
) {
  return runProviderAgreementIndexBootstrap({ db, env, mode })
}

describe("provider agreement index manifest source", () => {
  it("takes its definitions only from the shared index manifest", () => {
    const required = getProviderAgreementRequiredIndexManifest()
    const fromManifest = INDEX_MANIFEST.filter(
      (definition) =>
        definition.collection === PROVIDER_AGREEMENT_INDEX_COLLECTION &&
        definition.reservedInactive !== true
    )
    expect(required.length).toBeGreaterThan(0)
    expect(required.every((entry) => fromManifest.includes(entry))).toBe(true)
  })

  it("selects only provider_agreement_versions indexes", () => {
    for (const definition of getProviderAgreementRequiredIndexManifest()) {
      expect(definition.collection).toBe(PROVIDER_AGREEMENT_INDEX_COLLECTION)
    }
    expect(
      getProviderAgreementRequiredIndexManifest().every(
        (definition) =>
          definition.collection !== "provider_agreement_acceptances" &&
          definition.collection !== "services"
      )
    ).toBe(true)
  })

  it("includes the required unique agreementKey/version index", () => {
    const unique = getProviderAgreementRequiredIndexManifest().find(
      (definition) => definition.name === PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX
    )
    expect(unique).toBeDefined()
    expect(Object.entries(unique?.keys ?? {})).toEqual([
      ["agreementKey", 1],
      ["version", 1],
    ])
    expect(unique?.unique).toBe(true)
  })

  it("accepts the active manifest", () => {
    expect(validateProviderAgreementIndexManifest()).toBeNull()
  })

  it("refuses when the required unique index is absent from the manifest", () => {
    const withoutUnique = getProviderAgreementRequiredIndexManifest().filter(
      (definition) => definition.name !== PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX
    )
    expect(validateProviderAgreementIndexManifest(withoutUnique)).toBe(
      "MANIFEST_INCOMPLETE"
    )
  })
})

describe("target policy", () => {
  it.each([
    [{ ...DEV_ENV, APP_ENV: "production" }, "APP_ENV_NOT_DEVELOPMENT"],
    [{ ...DEV_ENV, APP_ENV: "test" }, "APP_ENV_NOT_DEVELOPMENT"],
    [{ ...DEV_ENV, APP_ENV: undefined }, "APP_ENV_NOT_DEVELOPMENT"],
    [{ ...DEV_ENV, MONGODB_DB_NAME: "jnbk_v2_prod" }, "DATABASE_NOT_JNBK_V2_DEV"],
    [{ ...DEV_ENV, MONGODB_DB_NAME: undefined }, "DATABASE_NOT_JNBK_V2_DEV"],
    [{ ...DEV_ENV, MONGODB_URI: undefined }, "MONGO_TARGET_POLICY_REJECTED"],
    [
      { ...DEV_ENV, MONGODB_URI: "mongodb://localhost:27017/?ssl=true" },
      "MONGO_TARGET_POLICY_REJECTED",
    ],
  ])("refuses %#", (env, expected) => {
    expect(
      validateProviderAgreementIndexBootstrapEnv(
        env as ProviderAgreementIndexBootstrapEnv
      )
    ).toBe(expected)
  })

  it("accepts the development target", () => {
    expect(validateProviderAgreementIndexBootstrapEnv(DEV_ENV)).toBeNull()
  })

  it("never reads the database when the target is refused", async () => {
    const { db, calls } = createDbStub()
    const result = await run(db, "apply", {
      ...DEV_ENV,
      MONGODB_DB_NAME: "jnbk_v2_prod",
    })

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("DATABASE_NOT_JNBK_V2_DEV")
    expect(calls.listIndexes).toBe(0)
    expect(calls.createIndexes).toHaveLength(0)
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })
})

describe("dry run", () => {
  it("reports missing indexes without writing", async () => {
    const { db, calls } = createDbStub({ indexes: [] })

    const result = await run(db, "dry-run")

    expect(result.status).toBe("PLANNED")
    expect(result.missing).toContain(PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX)
    expect(result.missing).toContain(CURRENT_INDEX)
    expect(result.createdCount).toBeNull()
    expect(result.createIndexesExecutions).toBe(0)
    expect(calls.createIndexes).toHaveLength(0)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
    expect(providerAgreementIndexExitCode(result)).toBe(0)
  })

  it("reports an already-matching database without writing", async () => {
    const { db, calls } = createDbStub({ indexes: manifestAsLiveIndexes() })

    const result = await run(db, "dry-run")

    expect(result.status).toBe("ALREADY_EXACT")
    expect(result.missing).toEqual([])
    expect(calls.createIndexes).toHaveLength(0)
    expect(calls.createIndexes).toHaveLength(0)
    expect(providerAgreementIndexExitCode(result)).toBe(0)
  })

  it("treats an absent collection as every index missing", async () => {
    const { db } = createDbStub({ collectionExists: false })

    const result = await run(db, "dry-run")

    expect(result.collectionBefore).toBe("ABSENT")
    expect(result.missing).toContain(PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX)
  })
})

describe("apply", () => {
  it("creates only the missing manifest indexes", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== CURRENT_INDEX
    )
    const { db, calls } = createDbStub({ indexes: present })

    const result = await run(db, "apply")

    expect(result.status).toBe("APPLIED")
    expect(result.createdCount).toBe(1)
    expect(result.createIndexesExecutions).toBe(1)
    expect(calls.createIndexes).toHaveLength(1)

    const created = calls.createIndexes[0] as { name: string }[]
    expect(created.map((item) => item.name)).toEqual([CURRENT_INDEX])
    expect(providerAgreementIndexExitCode(result)).toBe(0)
  })

  it("uses one createIndexes execution", async () => {
    const { db, calls } = createDbStub({ indexes: [] })

    await run(db, "apply")

    expect(calls.createIndexes).toHaveLength(1)
  })

  it("re-reads and requires an exact result after apply", async () => {
    const { db, calls } = createDbStub({ indexes: [] })

    const result = await run(db, "apply")

    expect(result.status).toBe("APPLIED")
    expect(result.exactAfterCount).toBe(
      getProviderAgreementRequiredIndexManifest().length
    )
    expect(calls.listIndexes).toBeGreaterThanOrEqual(2)
  })

  it("never drops an index and never writes a document", async () => {
    const { db, calls } = createDbStub({ indexes: [] })

    const result = await run(db, "apply")

    expect(result.indexDeletionPerformed).toBe(false)
    expect(result.documentMutationPerformed).toBe(false)
    expect(calls.dropIndex).toBe(0)
    expect(calls.dropIndexes).toBe(0)
    expect(calls.documentWrites).toBe(0)
  })

  it("never touches another collection", async () => {
    const { db, calls } = createDbStub({ indexes: [] })

    await run(db, "apply")

    expect(new Set(calls.collections)).toEqual(
      new Set([PROVIDER_AGREEMENT_INDEX_COLLECTION])
    )
  })

  it("reports a mismatch when indexes are absent after creation", async () => {
    const { db } = createDbStub({
      indexes: [],
      indexesAfterCreate: [],
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("MISMATCH")
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })
})

describe("post-apply exactness", () => {
  it("returns APPLIED when every desired index is exactly satisfied after create", async () => {
    const { db } = createDbStub({ indexes: [] })

    const result = await run(db, "apply")

    expect(result.status).toBe("APPLIED")
    expect(result.exactAfterCount).toBe(
      getProviderAgreementRequiredIndexManifest().length
    )
    expect(providerAgreementIndexExitCode(result)).toBe(0)
  })

  it("returns MISMATCH when createIndexes succeeds but unique index has wrong uniqueness", async () => {
    const wrongUnique = manifestAsLiveIndexes().map((item) =>
      item.name === PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX
        ? { ...item, unique: false }
        : item
    )
    const { db, calls } = createDbStub({
      indexes: [],
      indexesAfterCreate: wrongUnique,
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("MISMATCH")
    expect(result.exactAfterCount).toBeLessThan(
      getProviderAgreementRequiredIndexManifest().length
    )
    expect(calls.createIndexes).toHaveLength(1)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })

  it("returns MISMATCH when createIndexes succeeds but desired index has partial filter", async () => {
    const withPartial = manifestAsLiveIndexes().map((item) =>
      item.name === CURRENT_INDEX
        ? { ...item, partialFilterExpression: { publicationState: "CURRENT" } }
        : item
    )
    const { db, calls } = createDbStub({
      indexes: [],
      indexesAfterCreate: withPartial,
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("MISMATCH")
    expect(result.exactAfterCount).toBe(1)
    expect(calls.createIndexes).toHaveLength(1)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })

  it("returns MISMATCH when createIndexes succeeds but desired index is sparse", async () => {
    const withSparse = manifestAsLiveIndexes().map((item) =>
      item.name === CURRENT_INDEX ? { ...item, sparse: true } : item
    )
    const { db, calls } = createDbStub({
      indexes: [],
      indexesAfterCreate: withSparse,
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("MISMATCH")
    expect(result.exactAfterCount).toBe(1)
    expect(calls.createIndexes).toHaveLength(1)
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })

  it("returns MISMATCH when createIndexes succeeds but desired index has incompatible collation", async () => {
    const withCollation = manifestAsLiveIndexes().map((item) =>
      item.name === CURRENT_INDEX
        ? { ...item, collation: { locale: "en", strength: 2 } }
        : item
    )
    const { db, calls } = createDbStub({
      indexes: [],
      indexesAfterCreate: withCollation,
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("MISMATCH")
    expect(result.exactAfterCount).toBe(1)
    expect(calls.createIndexes).toHaveLength(1)
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })

  it("does not retry createIndexes after a mismatching post-read", async () => {
    const withPartial = manifestAsLiveIndexes().map((item) =>
      item.name === CURRENT_INDEX
        ? { ...item, partialFilterExpression: { publicationState: "CURRENT" } }
        : item
    )
    const { db, calls } = createDbStub({
      indexes: [],
      indexesAfterCreate: withPartial,
    })

    await run(db, "apply")

    expect(calls.createIndexes).toHaveLength(1)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
    expect(calls.documentWrites).toBe(0)
  })
})

describe("conflicting same-name index", () => {
  it("refuses a same-name index whose key differs", async () => {
    const conflicting = manifestAsLiveIndexes().map((item) =>
      item.name === PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX
        ? { ...item, key: { agreementKey: 1 } }
        : item
    )
    const { db, calls } = createDbStub({ indexes: conflicting })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("INDEX_NAME_CONFLICT")
    expect(result.conflicting.map((item) => item.name)).toContain(
      PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX
    )
    expect(calls.createIndexes).toHaveLength(0)
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })

  it("refuses a partial filter mismatch", async () => {
    const conflicting = manifestAsLiveIndexes().map((item) =>
      item.name === CURRENT_INDEX
        ? { ...item, partialFilterExpression: { publicationState: "CURRENT" } }
        : item
    )
    const { db, calls } = createDbStub({ indexes: conflicting })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("INDEX_NAME_CONFLICT")
    expect(calls.createIndexes).toHaveLength(0)
  })

  it("refuses a sparse mismatch", async () => {
    const conflicting = manifestAsLiveIndexes().map((item) =>
      item.name === CURRENT_INDEX ? { ...item, sparse: true } : item
    )
    const { db, calls } = createDbStub({ indexes: conflicting })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("INDEX_NAME_CONFLICT")
    expect(calls.createIndexes).toHaveLength(0)
  })

  it("refuses a collation mismatch", async () => {
    const conflicting = manifestAsLiveIndexes().map((item) =>
      item.name === CURRENT_INDEX
        ? { ...item, collation: { locale: "en", strength: 2 } }
        : item
    )
    const { db, calls } = createDbStub({ indexes: conflicting })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("INDEX_NAME_CONFLICT")
    expect(calls.createIndexes).toHaveLength(0)
  })
})

describe("verify", () => {
  it("passes when every manifest index is present", async () => {
    const { db, calls } = createDbStub({ indexes: manifestAsLiveIndexes() })

    const result = await run(db, "verify")

    expect(result.status).toBe("VERIFIED")
    expect(calls.createIndexes).toHaveLength(0)
    expect(providerAgreementIndexExitCode(result)).toBe(0)
  })

  it("fails when a required index is missing", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX
    )
    const { db, calls } = createDbStub({ indexes: present })

    const result = await run(db, "verify")

    expect(result.status).toBe("MISMATCH")
    expect(result.missing).toEqual([PROVIDER_AGREEMENT_REQUIRED_UNIQUE_INDEX])
    expect(calls.createIndexes).toHaveLength(0)
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })

  it("reports an unexpected index without dropping it", async () => {
    const { db, calls } = createDbStub({
      indexes: [
        ...manifestAsLiveIndexes(),
        { name: "ix_manual_experiment", key: { agreementKey: 1 } },
      ],
    })

    const result = await run(db, "verify")

    expect(result.unexpected).toContain("ix_manual_experiment")
    expect(result.indexDeletionPerformed).toBe(false)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
  })
})

describe("dependency failures", () => {
  it("refuses when the index list cannot be read", async () => {
    const { db } = createDbStub({ listIndexesThrows: true })

    const result = await run(db, "dry-run")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("DEPENDENCY_UNAVAILABLE")
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })

  it("refuses when index creation fails", async () => {
    const { db } = createDbStub({
      indexes: [],
      createIndexesThrows: true,
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("DEPENDENCY_UNAVAILABLE")
    expect(providerAgreementIndexExitCode(result)).toBe(1)
  })
})

describe("output safety", () => {
  it("reports the database name and collection but never a connection string", async () => {
    const { db } = createDbStub({ indexes: manifestAsLiveIndexes() })

    const result = await run(db, "verify")
    const serialized = JSON.stringify(result)

    expect(result.databaseTarget).toBe("jnbk_v2_dev")
    expect(result.collection).toBe("provider_agreement_versions")
    expect(serialized).not.toContain("mongodb://")
    expect(serialized).not.toContain("replica-a.example.net")
    expect(vi.isMockFunction(db.collection)).toBe(false)
  })
})
