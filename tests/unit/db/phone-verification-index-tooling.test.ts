import { describe, expect, it } from "vitest"

import type { Db } from "mongodb"

import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import type { IndexDefinition } from "@/lib/db/index-manifest"
import {
  PHONE_VERIFICATION_CHALLENGE_INDEX_COLLECTION,
  PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION,
  getPhoneVerificationIndexManifest,
  phoneVerificationIndexExitCode,
  runPhoneVerificationIndexTool,
  selectPhoneVerificationChallengeIndexes,
  selectPhoneVerificationEvidenceIndexes,
  validatePhoneVerificationIndexToolEnv,
  type PhoneVerificationIndexMode,
  type PhoneVerificationIndexScope,
  type PhoneVerificationIndexToolEnv,
} from "@/lib/db/phone-verification-index-selection"

const DEV_ENV: PhoneVerificationIndexToolEnv = Object.freeze({
  APP_ENV: "development",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI: "mongodb://replica-a.example.net:27017/?ssl=true",
})

type LiveIndex = Readonly<{
  name: string
  key: Readonly<Record<string, number>>
  unique?: boolean
  sparse?: boolean
  expireAfterSeconds?: number
  partialFilterExpression?: Readonly<Record<string, unknown>>
}>

function manifestAsLiveIndexes(
  scope: PhoneVerificationIndexScope
): readonly LiveIndex[] {
  return getPhoneVerificationIndexManifest(scope).map((definition) => ({
    name: definition.name,
    key: definition.keys,
    ...(definition.unique === undefined ? {} : { unique: definition.unique }),
    ...(definition.sparse === undefined ? {} : { sparse: definition.sparse }),
    ...(definition.expireAfterSeconds === undefined
      ? {}
      : { expireAfterSeconds: definition.expireAfterSeconds }),
    ...(definition.partialFilterExpression === undefined
      ? {}
      : { partialFilterExpression: definition.partialFilterExpression }),
  }))
}

function createDbStub(
  options: Readonly<{
    collectionExists?: boolean
    indexes?: readonly LiveIndex[]
    createIndexesThrows?: boolean
    listIndexesThrows?: boolean
  }> = {}
) {
  const calls = {
    listedCollections: [] as string[],
    collections: [] as string[],
    createIndexes: [] as (readonly unknown[])[],
    listIndexes: 0,
    dropIndex: 0,
    dropIndexes: 0,
    documentWrites: 0,
  }
  let current = options.indexes ?? []
  let collectionExists = options.collectionExists ?? true

  const db = {
    listCollections: (filter: { name: string }) => {
      calls.listedCollections.push(filter.name)
      return {
        toArray: async () =>
          collectionExists ? [{ name: filter.name }] : [],
      }
    },
    collection: (name: string) => {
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
        createIndexes: async (descriptions: readonly unknown[]) => {
          calls.createIndexes.push(descriptions)
          if (options.createIndexesThrows) {
            throw new Error("ambiguous createIndexes failure")
          }
          collectionExists = true
          current = [
            ...current,
            ...descriptions.map((description) => {
              const value = description as {
                name: string
                key: Map<string, number>
                unique?: boolean
                sparse?: boolean
                expireAfterSeconds?: number
                partialFilterExpression?: Readonly<Record<string, unknown>>
              }
              return {
                name: value.name,
                key: Object.fromEntries(value.key),
                ...(value.unique === undefined
                  ? {}
                  : { unique: value.unique }),
                ...(value.sparse === undefined
                  ? {}
                  : { sparse: value.sparse }),
                ...(value.expireAfterSeconds === undefined
                  ? {}
                  : { expireAfterSeconds: value.expireAfterSeconds }),
                ...(value.partialFilterExpression === undefined
                  ? {}
                  : {
                      partialFilterExpression:
                        value.partialFilterExpression,
                    }),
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
    },
  } as unknown as Db

  return { db, calls, live: () => current }
}

function run(
  db: Db,
  mode: PhoneVerificationIndexMode,
  scope: PhoneVerificationIndexScope = "challenges",
  env: PhoneVerificationIndexToolEnv = DEV_ENV
) {
  return runPhoneVerificationIndexTool({ db, env, mode, scope })
}

describe("phone verification index selection", () => {
  it("selects exactly the six apply-authorized challenge indexes", () => {
    const selected = selectPhoneVerificationChallengeIndexes(INDEX_MANIFEST)

    expect(selected).toHaveLength(6)
    expect(
      selected.every(
        (definition) =>
          definition.collection ===
          PHONE_VERIFICATION_CHALLENGE_INDEX_COLLECTION
      )
    ).toBe(true)
    expect(
      selected.some((definition) =>
        definition.name.startsWith("uq_phone_evidence_")
      )
    ).toBe(false)
  })

  it("selects exactly the five evidence indexes as a separate scope", () => {
    const selected = selectPhoneVerificationEvidenceIndexes(INDEX_MANIFEST)

    expect(selected).toHaveLength(5)
    expect(
      selected.every(
        (definition) =>
          definition.collection ===
          PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION
      )
    ).toBe(true)
    expect(
      selected.every((definition) =>
        (INDEX_MANIFEST as readonly IndexDefinition[]).includes(definition)
      )
    ).toBe(true)
    expect(selected.map((definition) => definition.name)).toEqual([
      "uq_phone_evidence_id",
      "uq_phone_evidence_challenge",
      "uq_phone_evidence_owner_current",
      "ix_phone_evidence_digest_status",
      "ttl_phone_evidence_purge",
    ])
  })
})

describe("phone verification index target policy", () => {
  it.each([
    [{ ...DEV_ENV, APP_ENV: "production" }, "APP_ENV_NOT_DEVELOPMENT"],
    [{ ...DEV_ENV, APP_ENV: "test" }, "APP_ENV_NOT_DEVELOPMENT"],
    [{ ...DEV_ENV, APP_ENV: undefined }, "APP_ENV_NOT_DEVELOPMENT"],
    [
      { ...DEV_ENV, MONGODB_DB_NAME: "jnbk_v2_prod" },
      "DATABASE_NOT_JNBK_V2_DEV",
    ],
    [
      { ...DEV_ENV, MONGODB_DB_NAME: undefined },
      "DATABASE_NOT_JNBK_V2_DEV",
    ],
    [{ ...DEV_ENV, MONGODB_URI: undefined }, "MONGO_TARGET_POLICY_REJECTED"],
    [
      { ...DEV_ENV, MONGODB_URI: "mongodb://localhost:27017/?ssl=true" },
      "MONGO_TARGET_POLICY_REJECTED",
    ],
  ])("refuses unsafe target %#", (env, expected) => {
    expect(
      validatePhoneVerificationIndexToolEnv(
        env as PhoneVerificationIndexToolEnv
      )
    ).toBe(expected)
  })

  it("accepts only the governed development target", () => {
    expect(validatePhoneVerificationIndexToolEnv(DEV_ENV)).toBeNull()
  })

  it.each(["challenges", "evidence"] as const)(
    "refuses a production %s apply before touching MongoDB",
    async (scope) => {
      const { db, calls } = createDbStub()
      const result = await run(db, "apply", scope, {
        ...DEV_ENV,
        APP_ENV: "production",
        MONGODB_DB_NAME: "jnbk_v2_prod",
      })

      expect(result.status).toBe("REFUSED")
      expect(calls.listedCollections).toEqual([])
      expect(calls.collections).toEqual([])
    }
  )
})

describe("phone verification read-only index proofs", () => {
  it("dry-runs all missing challenge indexes without writing", async () => {
    const { db, calls } = createDbStub({ collectionExists: false })
    const result = await run(db, "dry-run")

    expect(result.status).toBe("PLANNED")
    expect(result.collectionBefore).toBe("ABSENT")
    expect(result.missing).toHaveLength(6)
    expect(result.createIndexesExecutions).toBe(0)
    expect(calls.createIndexes).toEqual([])
    expect(calls.documentWrites).toBe(0)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
  })

  it("verifies the exact challenge manifest without writing", async () => {
    const { db, calls } = createDbStub({
      indexes: manifestAsLiveIndexes("challenges"),
    })
    const result = await run(db, "verify")

    expect(result.status).toBe("VERIFIED")
    expect(result.satisfied).toHaveLength(6)
    expect(result.missing).toEqual([])
    expect(calls.createIndexes).toEqual([])
    expect(phoneVerificationIndexExitCode(result)).toBe(0)
  })

  it("verifies evidence indexes through the read-only scope", async () => {
    const { db, calls } = createDbStub({
      indexes: manifestAsLiveIndexes("evidence"),
    })
    const result = await run(db, "verify", "evidence")

    expect(result.status).toBe("VERIFIED")
    expect(result.collection).toBe(
      PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION
    )
    expect(calls.listedCollections).toEqual([
      PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION,
    ])
    expect(calls.createIndexes).toEqual([])
  })

  it("reports missing evidence indexes without writing during dry-run", async () => {
    const present = manifestAsLiveIndexes("evidence").slice(1)
    const { db, calls } = createDbStub({ indexes: present })
    const result = await run(db, "dry-run", "evidence")

    expect(result.status).toBe("PLANNED")
    expect(result.missing).toHaveLength(1)
    expect(calls.createIndexes).toEqual([])
  })
})

describe("phone verification evidence index apply", () => {
  it("creates only the five evidence indexes, proves exactness, and is idempotent", async () => {
    const { db, calls } = createDbStub({
      collectionExists: false,
      indexes: [],
    })

    const first = await run(db, "apply", "evidence")
    const second = await run(db, "apply", "evidence")

    expect(first).toMatchObject({
      status: "APPLIED",
      collection: PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION,
      createdCount: 5,
      exactAfterCount: 5,
      documentMutationPerformed: false,
      indexDeletionPerformed: false,
    })
    expect(
      calls.createIndexes[0]!.map(
        (entry) => (entry as { name: string }).name
      )
    ).toEqual([
      "uq_phone_evidence_id",
      "uq_phone_evidence_challenge",
      "uq_phone_evidence_owner_current",
      "ix_phone_evidence_digest_status",
      "ttl_phone_evidence_purge",
    ])
    expect(new Set(calls.collections)).toEqual(
      new Set([PHONE_VERIFICATION_EVIDENCE_INDEX_COLLECTION])
    )
    expect(second).toMatchObject({
      status: "ALREADY_EXACT",
      createdCount: 0,
      exactAfterCount: 5,
    })
    expect(calls.createIndexes).toHaveLength(1)
    expect(calls.documentWrites).toBe(0)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
  })

  it("refuses evidence conflicts and unexpected indexes without mutation", async () => {
    const desired = getPhoneVerificationIndexManifest("evidence")
    const conflict = desired[0]!
    for (const indexes of [
      [{ name: conflict.name, key: { wrong: 1 } }],
      [
        ...manifestAsLiveIndexes("evidence"),
        { name: "unexpected_phone_evidence_index", key: { unexpected: 1 } },
      ],
    ]) {
      const { db, calls } = createDbStub({ indexes })
      const result = await run(db, "apply", "evidence")

      expect(result.status).toBe("REFUSED")
      expect(result.refusalReason).toBe("INDEX_CONFLICT_OR_UNEXPECTED")
      expect(calls.createIndexes).toEqual([])
      expect(calls.documentWrites).toBe(0)
      expect(calls.dropIndex + calls.dropIndexes).toBe(0)
    }
  })

  it("returns uncertainty after an ambiguous evidence create failure", async () => {
    const { db, calls } = createDbStub({
      indexes: [],
      createIndexesThrows: true,
    })

    const result = await run(db, "apply", "evidence")

    expect(result.status).toBe("MUTATION_UNCERTAIN")
    expect(result.createIndexesExecutions).toBe(1)
    expect(calls.createIndexes).toHaveLength(1)
    expect(calls.documentWrites).toBe(0)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
  })
})

describe("phone verification challenge index apply", () => {
  it("creates only missing challenge indexes and proves exact readback", async () => {
    const desired = getPhoneVerificationIndexManifest("challenges")
    const missingName = desired[0]!.name
    const present = manifestAsLiveIndexes("challenges").filter(
      (index) => index.name !== missingName
    )
    const { db, calls } = createDbStub({ indexes: present })

    const result = await run(db, "apply")

    expect(result.status).toBe("APPLIED")
    expect(result.createdCount).toBe(1)
    expect(result.exactAfterCount).toBe(desired.length)
    expect(calls.createIndexes).toHaveLength(1)
    expect(
      calls.createIndexes[0]!.map(
        (entry) => (entry as { name: string }).name
      )
    ).toEqual([missingName])
    expect(new Set(calls.collections)).toEqual(
      new Set([PHONE_VERIFICATION_CHALLENGE_INDEX_COLLECTION])
    )
    expect(calls.documentWrites).toBe(0)
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
    expect(result.documentMutationPerformed).toBe(false)
    expect(result.indexDeletionPerformed).toBe(false)
  })

  it("is idempotent when a second apply sees exact indexes", async () => {
    const { db, calls } = createDbStub({ indexes: [] })

    const first = await run(db, "apply")
    const second = await run(db, "apply")

    expect(first.status).toBe("APPLIED")
    expect(second.status).toBe("ALREADY_EXACT")
    expect(second.createdCount).toBe(0)
    expect(calls.createIndexes).toHaveLength(1)
  })

  it("refuses a same-name conflict and never replaces it", async () => {
    const desired = getPhoneVerificationIndexManifest("challenges")
    const conflict = desired[0]!
    const { db, calls } = createDbStub({
      indexes: [{ name: conflict.name, key: { wrong: 1 } }],
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.refusalReason).toBe("INDEX_CONFLICT_OR_UNEXPECTED")
    expect(result.conflicting.map((item) => item.name)).toContain(conflict.name)
    expect(calls.createIndexes).toEqual([])
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
  })

  it("reports and refuses an unexpected index without dropping it", async () => {
    const { db, calls } = createDbStub({
      indexes: [
        ...manifestAsLiveIndexes("challenges"),
        { name: "unexpected_phone_index", key: { unexpected: 1 } },
      ],
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("REFUSED")
    expect(result.unexpected).toEqual(["unexpected_phone_index"])
    expect(calls.createIndexes).toEqual([])
    expect(calls.dropIndex + calls.dropIndexes).toBe(0)
  })

  it("returns an uncertain result after an ambiguous create failure", async () => {
    const { db, calls } = createDbStub({
      indexes: [],
      createIndexesThrows: true,
    })

    const result = await run(db, "apply")

    expect(result.status).toBe("MUTATION_UNCERTAIN")
    expect(result.createdCount).toBeNull()
    expect(result.refusalReason).toBe("DEPENDENCY_UNAVAILABLE")
    expect(result.createIndexesExecutions).toBe(1)
    expect(calls.createIndexes).toHaveLength(1)
    expect(calls.documentWrites).toBe(0)
    expect(phoneVerificationIndexExitCode(result)).toBe(1)
  })
})
