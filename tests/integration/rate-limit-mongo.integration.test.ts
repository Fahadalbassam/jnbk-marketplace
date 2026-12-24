import { MongoClient } from "mongodb"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import { ACTIVE_INDEX_MANIFEST } from "@/lib/db/index-manifest"
import {
  MongoRateLimitAdapter,
  UnavailableRateLimitAdapter,
  actionRateKey,
  networkRateKey,
  principalRateKey,
} from "@/lib/security/rate-limit"
import { RL_USER_MUTATION_PRINCIPAL_ACTION_V1 } from "@/lib/security/rate-limit/policies"
import { DISPOSABLE_MONGO_TARGET } from "@/tests/integration/disposable-mongo-target"

const { uri, databaseName: dbName } = DISPOSABLE_MONGO_TARGET
const keyMaterial = "t".repeat(32)

const client = new MongoClient(uri, {
  serverSelectionTimeoutMS: 15_000,
  connectTimeoutMS: 15_000,
})

const database = client.db(dbName)
let connected = false

beforeAll(async () => {
  await client.connect()
  connected = true
  await database.dropDatabase()
}, 30_000)

beforeEach(async () => {
  await database.collection("rate_limit_state").deleteMany({})
})

afterAll(async () => {
  try {
    if (connected) {
      await database.dropDatabase()
    }
  } finally {
    await client.close()
  }
})

describe("rate limit mongo integration", () => {
  it("creates exact rate_limit_state indexes from manifest", async () => {
    const collection = database.collection("rate_limit_state")
    const rateIndexes = ACTIVE_INDEX_MANIFEST.filter(
      (item) => item.collection === "rate_limit_state"
    )

    for (const definition of rateIndexes) {
      await collection.createIndex(definition.keys, {
        name: definition.name,
        ...(definition.unique !== undefined ? { unique: definition.unique } : {}),
        ...(definition.expireAfterSeconds !== undefined
          ? { expireAfterSeconds: definition.expireAfterSeconds }
          : {}),
        ...(definition.partialFilterExpression
          ? { partialFilterExpression: definition.partialFilterExpression }
          : {}),
      })
    }

    const indexes = await collection.indexes()
    const names = indexes.map((item) => item.name)
    for (const definition of rateIndexes) {
      expect(names).toContain(definition.name)
    }

    const bucket = indexes.find((item) => item.name === "uq_rate_counter_bucket")
    expect(bucket?.unique).toBe(true)
    expect(bucket?.key).toEqual({
      entryType: 1,
      policyCode: 1,
      scopeDigest: 1,
      subjectDigest: 1,
      windowStart: 1,
    })

    const ttl = indexes.find((item) => item.name === "ttl_rate_purge")
    expect(ttl?.expireAfterSeconds).toBe(0)
    expect(ttl?.key).toEqual({ purgeAfter: 1 })
  })

  it("never exceeds limit under concurrent empty-bucket races", async () => {
    const adapter = new MongoRateLimitAdapter(
      database,
      [{ ...RL_USER_MUTATION_PRINCIPAL_ACTION_V1, limit: 5 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const input = {
      action: "account.profile.patch",
      principalKey: principalRateKey("race-user", keyMaterial),
      networkKey: networkRateKey("race-net", keyMaterial),
      targetKey: actionRateKey("account.profile.patch", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }

    const results = await Promise.all(
      Array.from({ length: 20 }, () => adapter.checkAndConsume(input))
    )

    const allowed = results.filter((item) => item.outcome === "allowed").length
    const limited = results.filter((item) => item.outcome === "limited").length
    expect(allowed).toBe(5)
    expect(limited).toBe(15)

    const docs = await database
      .collection("rate_limit_state")
      .find({ entryType: "counter" })
      .toArray()
    expect(docs).toHaveLength(1)
    expect(docs[0]?.count).toBe(5)
  })

  it("never exceeds limit under concurrent near-limit races", async () => {
    const adapter = new MongoRateLimitAdapter(
      database,
      [{ ...RL_USER_MUTATION_PRINCIPAL_ACTION_V1, limit: 10 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const input = {
      action: "account.profile.patch",
      principalKey: principalRateKey("near-limit-user", keyMaterial),
      networkKey: networkRateKey("near-limit-net", keyMaterial),
      targetKey: actionRateKey("account.profile.patch", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }

    for (let i = 0; i < 8; i += 1) {
      const decision = await adapter.checkAndConsume(input)
      expect(decision.outcome).toBe("allowed")
    }

    const race = await Promise.all(
      Array.from({ length: 10 }, () => adapter.checkAndConsume(input))
    )
    const allowed = race.filter((item) => item.outcome === "allowed").length
    const limited = race.filter((item) => item.outcome === "limited").length
    expect(allowed + limited).toBe(10)
    expect(allowed).toBe(2)

    const doc = await database.collection("rate_limit_state").findOne({
      entryType: "counter",
    })
    expect(doc?.count).toBe(10)
  })

  it("maps backend exceptions to unavailable", async () => {
    const broken = new MongoRateLimitAdapter(
      {
        collection: () => {
          throw new Error("mongo down")
        },
      } as unknown as import("mongodb").Db,
      [{ ...RL_USER_MUTATION_PRINCIPAL_ACTION_V1, limit: 5 }],
      keyMaterial
    )

    const decision = await broken.checkAndConsume({
      action: "account.profile.patch",
      networkKey: networkRateKey("net", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now: new Date(),
    })
    expect(decision.outcome).toBe("unavailable")
  })

  it("uses unavailable adapter semantics", async () => {
    const adapter = new UnavailableRateLimitAdapter()
    const decision = await adapter.checkAndConsume({
      action: "account.profile.patch",
      networkKey: networkRateKey("net", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now: new Date(),
    })
    expect(decision.outcome).toBe("unavailable")
  })
})
