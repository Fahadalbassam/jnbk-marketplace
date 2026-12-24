import { randomUUID } from "node:crypto"

import { MongoClient, MongoServerError } from "mongodb"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { DISPOSABLE_MONGO_TARGET } from "@/tests/integration/disposable-mongo-target"

function sanitizeMongoDiagnostic(error: unknown): Error {
  const message =
    error instanceof Error ? error.message : "unknown MongoDB failure"
  if (error instanceof Error && error.name === "MongoServerSelectionError") {
    if (/authentication/i.test(message)) {
      return new Error("Disposable Mongo integration authentication failed")
    }
    if (/connect|socket|network|refused/i.test(message)) {
      return new Error(
        "Disposable Mongo integration tunnel connectivity failed"
      )
    }
    return new Error("Disposable Mongo integration server selection failed")
  }
  if (error instanceof Error && error.name === "MongoServerError") {
    if (/authentication|not authorized/i.test(message)) {
      return new Error("Disposable Mongo integration authentication failed")
    }
    if (/not primary|not writable primary/i.test(message)) {
      return new Error(
        "Disposable Mongo integration primary-state check failed"
      )
    }
    return new Error("Disposable Mongo integration server operation failed")
  }
  if (/mongodb(?:\+srv)?:\/\/|password|secret|keyfile/i.test(message)) {
    return new Error(
      "Disposable Mongo integration operation failed (<redacted>)"
    )
  }
  return new Error("Disposable Mongo integration operation failed")
}

const { uri, databaseName: dbName } = DISPOSABLE_MONGO_TARGET

const client = new MongoClient(uri, {
  serverSelectionTimeoutMS: 15_000,
  connectTimeoutMS: 15_000,
})
const database = client.db(dbName)
let connected = false

async function requireMongo<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw sanitizeMongoDiagnostic(error)
  }
}

beforeAll(async () => {
  await requireMongo(async () => {
    await client.connect()
    connected = true
    await database.dropDatabase()
  })
}, 30_000)

afterAll(async () => {
  try {
    if (connected) {
      await database.dropDatabase()
    }
  } finally {
    await client.close()
  }
})

describe("disposable replica-set MongoDB foundation", () => {
  it("proves ping, hello, primary state, and session creation", async () => {
    const ping = await requireMongo(() => database.command({ ping: 1 }))
    expect(ping.ok).toBe(1)

    const hello = await requireMongo(() =>
      database.admin().command({ hello: 1 })
    )
    expect(hello.setName).toBe("rs0")
    expect(hello.isWritablePrimary).toBe(true)

    const session = client.startSession()
    try {
      expect(session.id).toBeDefined()
    } finally {
      await session.endSession()
    }
  })

  it("commits and aborts transactions", async () => {
    const collection = database.collection<{ _id: string; state: string }>(
      "transaction_foundation"
    )

    const committedId = randomUUID()
    const commitSession = client.startSession()
    try {
      commitSession.startTransaction()
      await requireMongo(() =>
        collection.insertOne(
          { _id: committedId, state: "committed" },
          { session: commitSession }
        )
      )
      await requireMongo(() => commitSession.commitTransaction())
    } finally {
      await commitSession.endSession()
    }
    await expect(
      collection.findOne({ _id: committedId })
    ).resolves.toMatchObject({
      state: "committed",
    })

    const abortedId = randomUUID()
    const abortSession = client.startSession()
    try {
      abortSession.startTransaction()
      await requireMongo(() =>
        collection.insertOne(
          { _id: abortedId, state: "aborted" },
          { session: abortSession }
        )
      )
      await requireMongo(() => abortSession.abortTransaction())
    } finally {
      await abortSession.endSession()
    }
    await expect(collection.findOne({ _id: abortedId })).resolves.toBeNull()
  })

  it("enforces ordinary and partial string-pointer uniqueness", async () => {
    const uniqueCollection = database.collection<{
      _id: string
      token: string
    }>("unique_foundation")
    await requireMongo(() =>
      uniqueCollection.createIndex({ token: 1 }, { unique: true })
    )
    await requireMongo(() =>
      uniqueCollection.insertOne({ _id: randomUUID(), token: "same-token" })
    )
    await expect(
      uniqueCollection.insertOne({ _id: randomUUID(), token: "same-token" })
    ).rejects.toMatchObject({ code: 11000 } satisfies Partial<MongoServerError>)

    const pointerCollection = database.collection<{
      _id: string
      activePointer?: string | null
    }>("partial_pointer_foundation")
    await requireMongo(() =>
      pointerCollection.createIndex(
        { activePointer: 1 },
        {
          unique: true,
          partialFilterExpression: { activePointer: { $type: "string" } },
        }
      )
    )
    await requireMongo(() =>
      pointerCollection.insertOne({
        _id: randomUUID(),
        activePointer: "pointer-a",
      })
    )
    await expect(
      pointerCollection.insertOne({
        _id: randomUUID(),
        activePointer: "pointer-a",
      })
    ).rejects.toMatchObject({ code: 11000 } satisfies Partial<MongoServerError>)
    await requireMongo(() =>
      pointerCollection.insertMany([
        { _id: randomUUID(), activePointer: null },
        { _id: randomUUID(), activePointer: null },
        { _id: randomUUID() },
        { _id: randomUUID() },
      ])
    )
  })
})
