import { describe, expect, it, vi } from "vitest"

import type { Db } from "mongodb"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import {
  SERVICE_GIG_INDEX_COLLECTION,
  getServiceGigRequiredIndexManifest,
  runServiceGigIndexBootstrap,
  serviceGigIndexExitCode,
  validateServiceGigIndexBootstrapEnv,
  type ServiceGigIndexBootstrapEnv,
  type ServiceGigIndexMode,
} from "@/lib/db/service-gig-index-bootstrap"

const DEV_ENV: ServiceGigIndexBootstrapEnv = Object.freeze({
  APP_ENV: "development",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI: "mongodb://replica-a.example.net:27017/?ssl=true",
})

const OWNER_LIST_INDEX = "ix_services_owner_draft_updated"

type LiveIndex = Readonly<{
  name: string
  key: Readonly<Record<string, number>>
  unique?: boolean
  partialFilterExpression?: Readonly<Record<string, unknown>>
}>

/**
 * Minimal Mongo stub. It records every call so the tests can assert that no
 * drop, no document write and no other collection is ever touched.
 */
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
              partialFilterExpression?: Readonly<Record<string, unknown>>
            }
            return {
              name: value.name,
              key: Object.fromEntries(value.key),
              ...(value.unique === undefined ? {} : { unique: value.unique }),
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
      toArray: async () => (exists ? [{ name: SERVICE_GIG_INDEX_COLLECTION }] : []),
    }),
  } as unknown as Db

  return { db, calls, live: () => current }
}

/** Live index rows equivalent to the full manifest for `services`. */
function manifestAsLiveIndexes(): readonly LiveIndex[] {
  return getServiceGigRequiredIndexManifest().map((definition) => ({
    name: definition.name,
    key: definition.keys,
    ...(definition.unique === undefined ? {} : { unique: definition.unique }),
    ...(definition.partialFilterExpression === undefined
      ? {}
      : { partialFilterExpression: definition.partialFilterExpression }),
  }))
}

function run(
  db: Db,
  mode: ServiceGigIndexMode,
  env: ServiceGigIndexBootstrapEnv = DEV_ENV
) {
  return runServiceGigIndexBootstrap({ db, env, mode })
}

describe("service index manifest source", () => {
  it("takes its definitions only from the shared index manifest", () => {
    const required = getServiceGigRequiredIndexManifest()
    const fromManifest = INDEX_MANIFEST.filter(
      (definition) => definition.collection === SERVICE_GIG_INDEX_COLLECTION
    )
    expect(required.length).toBeGreaterThan(0)
    expect(required.every((entry) => fromManifest.includes(entry))).toBe(true)
  })

  it("includes the owner list index the repository hint requires", () => {
    const owner = getServiceGigRequiredIndexManifest().find(
      (definition) => definition.name === OWNER_LIST_INDEX
    )
    expect(owner).toBeDefined()
    expect(owner?.collection).toBe("services")
    expect(Object.entries(owner?.keys ?? {})).toEqual([
      ["ownerUserId", 1],
      ["draftState", 1],
      ["updatedAt", -1],
      ["_id", 1],
    ])
    expect(owner?.unique).toBeUndefined()
    expect(owner?.partialFilterExpression).toBeUndefined()
    expect(owner?.sparse).toBeUndefined()
    expect(owner?.expireAfterSeconds).toBeUndefined()
  })

  it("never claims an index outside the services collection", () => {
    for (const definition of getServiceGigRequiredIndexManifest()) {
      expect(definition.collection).toBe(SERVICE_GIG_INDEX_COLLECTION)
    }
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
      validateServiceGigIndexBootstrapEnv(env as ServiceGigIndexBootstrapEnv)
    ).toBe(expected)
  })

  it("accepts the development target", () => {
    expect(validateServiceGigIndexBootstrapEnv(DEV_ENV)).toBeNull()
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
    expect(serviceGigIndexExitCode(result)).toBe(1)
  })
})

describe("dry run", () => {
  it("reports a missing index without writing", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== OWNER_LIST_INDEX
    )
    const { db, calls } = createDbStub({ indexes: present })

    const result = await run(db, "dry-run")

    expect(result.status).toBe("PLANNED")
    expect(result.missing).toEqual([OWNER_LIST_INDEX])
    expect(result.createdCount).toBeNull()
    expect(result.createIndexesExecutions).toBe(0)
    expect(calls.createIndexes).toHaveLength(0)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
    expect(serviceGigIndexExitCode(result)).toBe(0)
  })

  it("reports an already-matching database without writing", async () => {
    const { db, calls } = createDbStub({ indexes: manifestAsLiveIndexes() })

    const result = await run(db, "dry-run")

    expect(result.status).toBe("ALREADY_EXACT")
    expect(result.missing).toEqual([])
    expect(calls.createIndexes).toHaveLength(0)
    expect(serviceGigIndexExitCode(result)).toBe(0)
  })

  it("treats an absent collection as every index missing", async () => {
    const { db } = createDbStub({ collectionExists: false })

    const result = await run(db, "dry-run")

    expect(result.collectionBefore).toBe("ABSENT")
    expect(result.missing).toContain(OWNER_LIST_INDEX)
  })
})

describe("apply", () => {
  it("creates only the missing manifest index", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== OWNER_LIST_INDEX
    )
    const { db, calls } = createDbStub({ indexes: present })

    const result = await run(db, "apply")

    expect(result.status).toBe("APPLIED")
    expect(result.createdCount).toBe(1)
    expect(result.createIndexesExecutions).toBe(1)
    expect(calls.createIndexes).toHaveLength(1)

    const created = calls.createIndexes[0] as { name: string }[]
    expect(created.map((item) => item.name)).toEqual([OWNER_LIST_INDEX])
    expect(serviceGigIndexExitCode(result)).toBe(0)
  })

  it("creates the index with the exact manifest key order", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== OWNER_LIST_INDEX
    )
    const { db, calls } = createDbStub({ indexes: present })

    await run(db, "apply")

    const created = calls.createIndexes[0] as {
      name: string
      key: Map<string, number>
    }[]
    expect([...created[0].key.entries()]).toEqual([
      ["ownerUserId", 1],
      ["draftState", 1],
      ["updatedAt", -1],
      ["_id", 1],
    ])
  })

  it("is idempotent on a second run", async () => {
    const { db, calls } = createDbStub({ indexes: manifestAsLiveIndexes() })

    const result = await run(db, "apply")

    expect(result.status).toBe("ALREADY_EXACT")
    expect(result.createdCount).toBe(0)
    expect(calls.createIndexes).toHaveLength(0)
  })

  it("never drops an index and never writes a document", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== OWNER_LIST_INDEX
    )
    const { db, calls } = createDbStub({ indexes: present })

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
      new Set([SERVICE_GIG_INDEX_COLLECTION])
    )
  })

  it("reports a mismatch when the index is absent after creation", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== OWNER_LIST_INDEX
    )
    const { db } = createDbStub({
      indexes: present,
      indexesAfterCreate: present,
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("MISMATCH")
    expect(serviceGigIndexExitCode(result)).toBe(1)
  })
})

describe("conflicting same-name index", () => {
  it("refuses a same-name index whose key differs", async () => {
    const conflicting = manifestAsLiveIndexes().map((item) =>
      item.name === OWNER_LIST_INDEX
        ? { ...item, key: { ownerUserId: 1, draftState: 1 } }
        : item
    )
    const { db, calls } = createDbStub({ indexes: conflicting })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("INDEX_NAME_CONFLICT")
    expect(result.conflicting.map((item) => item.name)).toContain(
      OWNER_LIST_INDEX
    )
    expect(calls.createIndexes).toHaveLength(0)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
    expect(serviceGigIndexExitCode(result)).toBe(1)
  })

  it("refuses a same-name index whose options differ", async () => {
    const conflicting = manifestAsLiveIndexes().map((item) =>
      item.name === OWNER_LIST_INDEX ? { ...item, unique: true } : item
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
    const { db } = createDbStub({ indexes: manifestAsLiveIndexes() })

    const result = await run(db, "verify")

    expect(result.status).toBe("VERIFIED")
    expect(serviceGigIndexExitCode(result)).toBe(0)
  })

  it("fails when the owner list index is missing", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== OWNER_LIST_INDEX
    )
    const { db, calls } = createDbStub({ indexes: present })

    const result = await run(db, "verify")

    expect(result.status).toBe("MISMATCH")
    expect(result.missing).toEqual([OWNER_LIST_INDEX])
    expect(calls.createIndexes).toHaveLength(0)
    expect(serviceGigIndexExitCode(result)).toBe(1)
  })

  it("reports an unexpected index without dropping it", async () => {
    const { db, calls } = createDbStub({
      indexes: [
        ...manifestAsLiveIndexes(),
        { name: "ix_manual_experiment", key: { title: 1 } },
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
    expect(serviceGigIndexExitCode(result)).toBe(1)
  })

  it("refuses when index creation fails", async () => {
    const present = manifestAsLiveIndexes().filter(
      (item) => item.name !== OWNER_LIST_INDEX
    )
    const { db } = createDbStub({
      indexes: present,
      createIndexesThrows: true,
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("DEPENDENCY_UNAVAILABLE")
    expect(serviceGigIndexExitCode(result)).toBe(1)
  })
})

describe("output safety", () => {
  it("reports the database name and collection but never a connection string", async () => {
    const { db } = createDbStub({ indexes: manifestAsLiveIndexes() })

    const result = await run(db, "verify")
    const serialized = JSON.stringify(result)

    expect(result.databaseTarget).toBe("jnbk_v2_dev")
    expect(result.collection).toBe("services")
    expect(serialized).not.toContain("mongodb://")
    expect(serialized).not.toContain("replica-a.example.net")
    expect(vi.isMockFunction(db.collection)).toBe(false)
  })
})
