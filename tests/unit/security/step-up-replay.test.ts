import { describe, expect, it } from "vitest"
import type { Collection, Db, ClientSession } from "mongodb"

import {
  STEP_UP_REPLAY_ENTRY_TYPE,
  STEP_UP_REPLAY_NAMESPACE,
  type StepUpReplayDocument,
} from "@/lib/db/repositories/step-up-replay-document"
import { StepUpReplayRepository } from "@/lib/db/repositories/step-up-replay.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import { digestRateLimitKey } from "@/lib/security/rate-limit/types"
import { STEP_UP_MAX_HIGH_RISK_AGE_MS } from "@/lib/security/step-up/types"

const keyMaterial = "r".repeat(32)
const now = new Date("2026-08-25T12:00:00.000Z")
const userId = parseInternalUserId("00000000-0000-4000-8000-000000000701")

type Store = Map<string, StepUpReplayDocument>

type OperationCapture = {
  insertOneOptions: Array<{ session?: ClientSession }>
  findOneAndUpdateOptions: Array<{ session?: ClientSession }>
  findOneOptions: Array<{ session?: ClientSession }>
  findOneAndUpdateFilters: Array<Record<string, unknown>>
}

function matchesFilter(
  doc: StepUpReplayDocument,
  filter: Record<string, unknown>
): boolean {
  for (const [key, value] of Object.entries(filter)) {
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const operator = value as Record<string, unknown>
      if ("$gt" in operator) {
        const current = doc[key as keyof StepUpReplayDocument]
        const expected = operator.$gt
        const isGreater =
          current instanceof Date && expected instanceof Date
            ? current.getTime() > expected.getTime()
            : (current as number) > (expected as number)
        if (!isGreater) return false
        continue
      }
    }
    if (doc[key as keyof StepUpReplayDocument] !== value) {
      return false
    }
  }
  return true
}

function createReplayCollection(
  store: Store,
  capture?: OperationCapture
): Collection<StepUpReplayDocument> {
  return {
    insertOne: async (
      doc: StepUpReplayDocument,
      options: { session?: ClientSession } = {}
    ) => {
      if (capture) {
        capture.insertOneOptions.push(options)
      }
      const duplicate = [...store.values()].some(
        (existing) =>
          existing.namespace === doc.namespace &&
          existing.keyDigest === doc.keyDigest
      )
      if (duplicate || store.has(doc._id)) {
        throw Object.assign(new Error("duplicate key"), {
          code: 11000,
          name: "MongoServerError",
        })
      }
      store.set(doc._id, { ...doc })
      return { acknowledged: true, insertedId: doc._id }
    },
    findOne: async (
      filter = {},
      options: { session?: ClientSession } = {}
    ) => {
      if (capture) {
        capture.findOneOptions.push(options)
      }
      return (
        [...store.values()].find((doc) => matchesFilter(doc, filter)) ?? null
      )
    },
    findOneAndUpdate: async (
      filter: Record<string, unknown>,
      update: {
        $set?: Record<string, unknown>
        $inc?: Record<string, number>
      },
      options: {
        returnDocument?: "before" | "after"
        session?: ClientSession
      } = {}
    ) => {
      if (capture) {
        capture.findOneAndUpdateFilters.push(filter)
        capture.findOneAndUpdateOptions.push(options)
      }
      const doc =
        [...store.values()].find((candidate) =>
          matchesFilter(candidate, filter)
        ) ?? null
      if (!doc) return null
      const next = { ...doc }
      if (update.$set) {
        Object.assign(next, update.$set)
      }
      if (update.$inc?.version) {
        next.version += update.$inc.version
      }
      store.set(next._id, next)
      return options.returnDocument === "after" ? next : doc
    },
  } as unknown as Collection<StepUpReplayDocument>
}

function createDb(store: Store, capture?: OperationCapture): Db {
  return {
    collection: () => createReplayCollection(store, capture),
  } as unknown as Db
}

function repository(store: Store, capture?: OperationCapture) {
  return new StepUpReplayRepository({ db: createDb(store, capture), keyMaterial })
}

function reserveInput(
  jti: string,
  recordId = "00000000-0000-4000-8000-000000000901",
  overrides: Partial<{
    recordId: string
    jti: string
    actionFamily: "settlement_beneficiary_write"
    userBindingDigest: string
    sessionBindingDigest: string
    createdAt: Date
    expiresAt: Date
    purgeAfter: Date
  }> = {}
) {
  const expiresAt = new Date(now.getTime() + STEP_UP_MAX_HIGH_RISK_AGE_MS)
  return {
    recordId,
    jti,
    actionFamily: "settlement_beneficiary_write" as const,
    userBindingDigest: digestRateLimitKey("step_up_user", userId, keyMaterial),
    sessionBindingDigest: digestRateLimitKey(
      "step_up_session",
      "wsr_session",
      keyMaterial
    ),
    createdAt: now,
    expiresAt,
    purgeAfter: new Date(expiresAt.getTime() + 60_000),
    ...overrides,
  }
}

const ctx = Object.freeze({
  requestId: "req-1",
  correlationId: "corr-1",
  actorUserId: userId,
  securityVersion: 1,
})

describe("step-up replay repository", () => {
  it("never persists raw jti", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "opaque-jti-value"
    const reserved = await repo.reserve(ctx, reserveInput(jti))
    expect(reserved.ok).toBe(true)
    if (!reserved.ok) return
    const serialized = JSON.stringify([...store.values()])
    expect(serialized).not.toContain(jti)
    expect(reserved.value.keyDigest).toBe(repo.digestJti(jti))
  })

  it("keeps keyed jti digest stable for same key and input", () => {
    const repo = repository(new Map())
    const first = repo.digestJti("same-jti")
    const second = repo.digestJti("same-jti")
    expect(first).toBe(second)
    expect(first).not.toBe("same-jti")
  })

  it("denies a second consume after a successful consume", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "consume-once"
    const input = reserveInput(jti)
    await repo.reserve(ctx, input)

    const first = await repo.consume(ctx, {
      jti,
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      now,
    })
    const second = await repo.consume(ctx, {
      jti,
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      now,
    })

    expect(first).toMatchObject({ ok: true, value: { outcome: "consumed" } })
    expect(second).toMatchObject({ ok: true, value: { outcome: "replay_denied" } })
  })

  it("atomic CAS contract requires unconsumed replay with full binding match", async () => {
    const store: Store = new Map()
    const capture: OperationCapture = {
      insertOneOptions: [],
      findOneAndUpdateOptions: [],
      findOneOptions: [],
      findOneAndUpdateFilters: [],
    }
    const repo = repository(store, capture)
    const jti = "atomic-cas"
    const input = reserveInput(jti)
    await repo.reserve(ctx, input)

    const consumed = await repo.consume(ctx, {
      jti,
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      now,
    })
    expect(consumed).toMatchObject({ ok: true, value: { outcome: "consumed" } })

    const filter = capture.findOneAndUpdateFilters[0]
    expect(filter).toEqual({
      entryType: STEP_UP_REPLAY_ENTRY_TYPE,
      namespace: STEP_UP_REPLAY_NAMESPACE,
      keyDigest: repo.digestJti(jti),
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      state: "unconsumed",
      expiresAt: { $gt: now },
    })
  })

  it("returns conflict for duplicate reserve outside transaction", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "duplicate-reserve"
    const input = reserveInput(jti)
    const first = await repo.reserve(ctx, input)
    const second = await repo.reserve(
      ctx,
      reserveInput(jti, "00000000-0000-4000-8000-000000000902")
    )
    expect(first.ok).toBe(true)
    expect(second).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
  })

  it("propagates duplicate reserve error inside transaction", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "transaction-duplicate"
    const input = reserveInput(jti)
    const session = { inTransaction: () => true } as ClientSession
    const txCtx = { ...ctx, session }
    await repo.reserve(txCtx, input)
    await expect(
      repo.reserve(
        txCtx,
        reserveInput(jti, "00000000-0000-4000-8000-000000000903")
      )
    ).rejects.toMatchObject({ code: 11000 })
  })

  it("propagates transaction control errors", async () => {
    const controlError = Object.assign(new Error("transient"), {
      name: "MongoServerError",
      hasErrorLabel: (label: string) => label === "TransientTransactionError",
    })
    const failingCollection = {
      insertOne: async () => {
        throw controlError
      },
    } as unknown as Collection<StepUpReplayDocument>
    const db = {
      collection: () => failingCollection,
    } as unknown as Db
    const repo = new StepUpReplayRepository({ db, keyMaterial })
    const session = { inTransaction: () => true } as ClientSession
    await expect(
      repo.reserve({ ...ctx, session }, reserveInput("tx-control"))
    ).rejects.toBe(controlError)
  })

  it("fails closed when replay store is unavailable outside transaction", async () => {
    const failingDb = {
      collection: () => {
        throw new Error("store unavailable")
      },
    } as unknown as Db
    const repo = new StepUpReplayRepository({ db: failingDb, keyMaterial })
    const result = await repo.consume(ctx, {
      jti: "missing",
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: "digest",
      sessionBindingDigest: "digest",
      now,
    })
    expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
  })

  it("forwards exact session to reserve insertOne", async () => {
    const store: Store = new Map()
    const capture: OperationCapture = {
      insertOneOptions: [],
      findOneAndUpdateOptions: [],
      findOneOptions: [],
      findOneAndUpdateFilters: [],
    }
    const repo = repository(store, capture)
    const session = { inTransaction: () => true } as ClientSession
    const reserved = await repo.reserve(
      { ...ctx, session },
      reserveInput("session-reserve")
    )
    expect(reserved.ok).toBe(true)
    expect(capture.insertOneOptions[0]?.session).toBe(session)
  })

  it("forwards exact session to consume findOneAndUpdate and fallback findOne", async () => {
    const store: Store = new Map()
    const capture: OperationCapture = {
      insertOneOptions: [],
      findOneAndUpdateOptions: [],
      findOneOptions: [],
      findOneAndUpdateFilters: [],
    }
    const repo = repository(store, capture)
    const session = { inTransaction: () => true } as ClientSession
    const jti = "session-consume"
    const input = reserveInput(jti)
    await repo.reserve(ctx, input)

    await repo.consume(
      { ...ctx, session },
      {
        jti,
        actionFamily: "settlement_beneficiary_write",
        userBindingDigest: input.userBindingDigest,
        sessionBindingDigest: input.sessionBindingDigest,
        now,
      }
    )
    expect(capture.findOneAndUpdateOptions[0]?.session).toBe(session)

    await repo.consume(
      { ...ctx, session },
      {
        jti: "missing-jti",
        actionFamily: "settlement_beneficiary_write",
        userBindingDigest: input.userBindingDigest,
        sessionBindingDigest: input.sessionBindingDigest,
        now,
      }
    )
    expect(capture.findOneOptions[0]?.session).toBe(session)
  })

  it("cannot consume with wrong action family", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "wrong-action"
    const input = reserveInput(jti)
    await repo.reserve(ctx, input)
    const result = await repo.consume(ctx, {
      jti,
      actionFamily: "other_family" as never,
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      now,
    })
    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied" },
    })
  })

  it("cannot consume with wrong user binding digest", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "wrong-user"
    const input = reserveInput(jti)
    await repo.reserve(ctx, input)
    const result = await repo.consume(ctx, {
      jti,
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: "wrong-user-digest",
      sessionBindingDigest: input.sessionBindingDigest,
      now,
    })
    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied" },
    })
  })

  it("cannot consume with wrong session binding digest", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "wrong-session"
    const input = reserveInput(jti)
    await repo.reserve(ctx, input)
    const result = await repo.consume(ctx, {
      jti,
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: "wrong-session-digest",
      now,
    })
    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied" },
    })
  })

  it("cannot consume expired replay record", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "expired-replay"
    const expiredAt = new Date(now.getTime() - 1)
    const input = reserveInput(jti, undefined, { expiresAt: expiredAt })
    await repo.reserve(ctx, input)
    const result = await repo.consume(ctx, {
      jti,
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      now,
    })
    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied" },
    })
  })

  it("cannot consume missing replay record", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const result = await repo.consume(ctx, {
      jti: "never-reserved",
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: "digest",
      sessionBindingDigest: "digest",
      now,
    })
    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied", record: null },
    })
  })

  it("cannot consume already-consumed replay record", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const jti = "already-consumed"
    const input = reserveInput(jti)
    await repo.reserve(ctx, input)
    const consumeInput = {
      jti,
      actionFamily: "settlement_beneficiary_write" as const,
      userBindingDigest: input.userBindingDigest,
      sessionBindingDigest: input.sessionBindingDigest,
      now,
    }
    await repo.consume(ctx, consumeInput)
    const second = await repo.consume(ctx, consumeInput)
    expect(second).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied" },
    })
  })
})
