import { describe, expect, it, vi } from "vitest"
import type { Collection, Db, ClientSession } from "mongodb"

import {
  STEP_UP_CHALLENGE_ENTRY_TYPE,
  STEP_UP_CHALLENGE_NAMESPACE,
  STEP_UP_CHALLENGE_POLICY_CODE,
  STEP_UP_CHALLENGE_PROJECTION,
  type StepUpChallengeDocument,
  validateStepUpChallengeDocument,
} from "@/lib/db/repositories/step-up-challenge-document"
import {
  StepUpChallengeRepository,
  stepUpIdentityLinkBindingDigest,
} from "@/lib/db/repositories/step-up-challenge.repository"
import {
  stepUpSessionBindingDigest,
  stepUpUserBindingDigest,
} from "@/lib/db/repositories/step-up-replay.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createStepUpChallengeSnapshot,
  generateStepUpChallengeHandle,
  STEP_UP_CHALLENGE_ACTION_FAMILY,
  STEP_UP_FINAL_TARGETS,
} from "@/lib/security/step-up/challenge"
import {
  STEP_UP_MAX_HIGH_RISK_AGE_MS,
  STEP_UP_REPLAY_RETENTION_MS,
} from "@/lib/security/step-up/types"

const keyMaterial = "k".repeat(32)
const now = new Date("2026-08-26T12:00:00.000Z")
const userId = "00000000-0000-4000-8000-000000000701"
const identityLinkId = "link-abc"
const webSessionId = "ws-session-abc"
const actorUserId = parseInternalUserId(userId)

type Store = Map<string, StepUpChallengeDocument>

type OperationCapture = {
  collectionNames: string[]
  insertedDocuments: StepUpChallengeDocument[]
  insertOneOptions: Array<{ session?: ClientSession }>
  findOneAndUpdateOptions: Array<{
    returnDocument?: "before" | "after"
    projection?: Record<string, 1>
    session?: ClientSession
  }>
  findOneOptions: Array<{
    projection?: Record<string, 1>
    session?: ClientSession
  }>
  findOneAndUpdateFilters: Array<Record<string, unknown>>
  findOneAndUpdateUpdates: Array<Record<string, unknown>>
  insertCount: number
  findOneAndUpdateCount: number
  findOneCount: number
}

function createCapture(): OperationCapture {
  return {
    collectionNames: [],
    insertedDocuments: [],
    insertOneOptions: [],
    findOneAndUpdateOptions: [],
    findOneOptions: [],
    findOneAndUpdateFilters: [],
    findOneAndUpdateUpdates: [],
    insertCount: 0,
    findOneAndUpdateCount: 0,
    findOneCount: 0,
  }
}

function matchesFilter(
  doc: StepUpChallengeDocument,
  filter: Record<string, unknown>
): boolean {
  for (const [key, value] of Object.entries(filter)) {
    if (key === "$and") {
      if (
        !Array.isArray(value) ||
        !value.every(
          (part) =>
            typeof part === "object" &&
            part !== null &&
            matchesFilter(doc, part as Record<string, unknown>)
        )
      ) {
        return false
      }
      continue
    }
    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      const operator = value as Record<string, unknown>
      if ("$gt" in operator) {
        const current = doc[key as keyof StepUpChallengeDocument]
        const expected = operator.$gt
        const isGreater =
          current instanceof Date && expected instanceof Date
            ? current.getTime() > expected.getTime()
            : (current as number) > (expected as number)
        if (!isGreater) return false
        continue
      }
    }
    const current = doc[key as keyof StepUpChallengeDocument]
    if (current instanceof Date && value instanceof Date) {
      if (current.getTime() !== value.getTime()) return false
      continue
    }
    if (current !== value) {
      return false
    }
  }
  return true
}

function createChallengeCollection(
  store: Store,
  capture?: OperationCapture
): Collection<StepUpChallengeDocument> {
  return {
    insertOne: async (
      doc: StepUpChallengeDocument,
      options: { session?: ClientSession } = {}
    ) => {
      if (capture) {
        capture.insertedDocuments.push(doc)
        capture.insertOneOptions.push(options)
        capture.insertCount += 1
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
      options: {
        projection?: Record<string, 1>
        session?: ClientSession
      } = {}
    ) => {
      if (capture) {
        capture.findOneOptions.push(options)
        capture.findOneCount += 1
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
        projection?: Record<string, 1>
        session?: ClientSession
      } = {}
    ) => {
      if (capture) {
        capture.findOneAndUpdateFilters.push(filter)
        capture.findOneAndUpdateUpdates.push(update)
        capture.findOneAndUpdateOptions.push(options)
        capture.findOneAndUpdateCount += 1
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
  } as unknown as Collection<StepUpChallengeDocument>
}

function createDb(store: Store, capture?: OperationCapture): Db {
  return {
    collection: (name: string) => {
      capture?.collectionNames.push(name)
      return createChallengeCollection(store, capture)
    },
  } as unknown as Db
}

function repository(store: Store, capture?: OperationCapture) {
  return new StepUpChallengeRepository({
    db: createDb(store, capture),
    keyMaterial,
  })
}

function challengeSnapshot(finalTarget = STEP_UP_FINAL_TARGETS[0]) {
  return createStepUpChallengeSnapshot({
    userId,
    identityLinkId,
    webSessionId,
    securityVersion: 1,
    finalTarget,
    now,
  })
}

function bindingDigests() {
  return {
    userBindingDigest: stepUpUserBindingDigest(keyMaterial, userId),
    identityLinkBindingDigest: stepUpIdentityLinkBindingDigest(
      keyMaterial,
      identityLinkId
    ),
    sessionBindingDigest: stepUpSessionBindingDigest(keyMaterial, webSessionId),
  }
}

function differentDigest(value: string): string {
  return `${value[0] === "a" ? "b" : "a"}${value.slice(1)}`
}

function consumeInput(
  handle: string,
  snapshot = challengeSnapshot(),
  overrides: Record<string, unknown> = {}
) {
  return {
    handle,
    actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
    ...bindingDigests(),
    securityVersion: 1,
    finalTarget: snapshot.finalTarget,
    challengeCreatedAtMs: snapshot.createdAtMs,
    evaluatedAt: now,
    ...overrides,
  }
}

const ctx = Object.freeze({
  requestId: "req-1",
  correlationId: "corr-1",
  actorUserId,
  securityVersion: 1,
})

describe("step-up challenge repository", () => {
  it("uses rate_limit_state with no collection override", () => {
    const capture = createCapture()
    const repo = repository(new Map(), capture)
    expect(repo.digestHandle("handle")).toBe(repo.digestHandle("handle"))
    expect(capture.collectionNames).toEqual([])
  })

  it("never persists raw handle or raw bindings", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const reserved = await repo.reserve(ctx, {
      recordId: "00000000-0000-4000-8000-000000000901",
      handle,
      snapshot,
    })
    expect(reserved.ok).toBe(true)
    if (!reserved.ok) return
    const serialized = JSON.stringify([...store.values()])
    expect(serialized).not.toContain(handle)
    expect(serialized).not.toContain(userId)
    expect(serialized).not.toContain(identityLinkId)
    expect(serialized).not.toContain(webSessionId)
    expect(reserved.value.keyDigest).toBe(repo.digestHandle(handle))
  })

  it("rejects malformed handle before database access", async () => {
    const capture = createCapture()
    const repo = repository(new Map(), capture)
    const reserve = await repo.reserve(ctx, {
      recordId: "00000000-0000-4000-8000-000000000901",
      handle: "bad-handle",
      snapshot: challengeSnapshot(),
    })
    const consume = await repo.consume(ctx, {
      handle: "bad-handle",
      actionFamily: "settlement_beneficiary_write",
      ...bindingDigests(),
      securityVersion: 1,
      finalTarget: STEP_UP_FINAL_TARGETS[0],
      challengeCreatedAtMs: now.getTime(),
      evaluatedAt: now,
    })
    expect(reserve.ok).toBe(false)
    expect(consume.ok).toBe(false)
    expect(capture.insertCount).toBe(0)
    expect(capture.findOneAndUpdateCount).toBe(0)
    expect(capture.findOneCount).toBe(0)
  })

  it("reserves with exact document discriminators and forwards session", async () => {
    const store: Store = new Map()
    const capture = createCapture()
    const repo = repository(store, capture)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const session = { inTransaction: () => true } as ClientSession
    const reserved = await repo.reserve(
      { ...ctx, session },
      {
        recordId: "00000000-0000-4000-8000-000000000901",
        handle,
        snapshot,
      }
    )
    expect(reserved.ok).toBe(true)
    if (!reserved.ok) return
    expect(reserved.value).toMatchObject({
      entryType: STEP_UP_CHALLENGE_ENTRY_TYPE,
      namespace: STEP_UP_CHALLENGE_NAMESPACE,
      policyCode: STEP_UP_CHALLENGE_POLICY_CODE,
      state: "unconsumed",
      version: 1,
      actionFamily: "settlement_beneficiary_write",
    })
    expect(capture.collectionNames).toEqual(["rate_limit_state"])
    expect(capture.insertOneOptions[0]?.session).toBe(session)
  })

  it("returns conflict for duplicate reserve outside transaction", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const first = await repo.reserve(ctx, {
      recordId: "00000000-0000-4000-8000-000000000901",
      handle,
      snapshot,
    })
    const second = await repo.reserve(ctx, {
      recordId: "00000000-0000-4000-8000-000000000902",
      handle,
      snapshot,
    })
    expect(first.ok).toBe(true)
    expect(second).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
  })

  it("propagates duplicate reserve inside transaction", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const session = { inTransaction: () => true } as ClientSession
    const txCtx = { ...ctx, session }
    await repo.reserve(txCtx, {
      recordId: "00000000-0000-4000-8000-000000000901",
      handle,
      snapshot,
    })
    await expect(
      repo.reserve(txCtx, {
        recordId: "00000000-0000-4000-8000-000000000902",
        handle,
        snapshot,
      })
    ).rejects.toMatchObject({ code: 11000 })
  })

  it("atomic CAS uses full authority predicate and update contract", async () => {
    const store: Store = new Map()
    const capture = createCapture()
    const repo = repository(store, capture)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const digests = bindingDigests()
    await repo.reserve(ctx, {
      recordId: "00000000-0000-4000-8000-000000000901",
      handle,
      snapshot,
    })

    const consumed = await repo.consume(ctx, {
      handle,
      actionFamily: "settlement_beneficiary_write",
      ...digests,
      securityVersion: 1,
      finalTarget: STEP_UP_FINAL_TARGETS[0],
      challengeCreatedAtMs: snapshot.createdAtMs,
      evaluatedAt: now,
    })
    expect(consumed).toMatchObject({ ok: true, value: { outcome: "consumed" } })

    const filter = capture.findOneAndUpdateFilters[0]
    expect(filter).toEqual({
      entryType: STEP_UP_CHALLENGE_ENTRY_TYPE,
      namespace: STEP_UP_CHALLENGE_NAMESPACE,
      policyCode: STEP_UP_CHALLENGE_POLICY_CODE,
      keyDigest: repo.digestHandle(handle),
      state: "unconsumed",
      version: 1,
      actionFamily: "settlement_beneficiary_write",
      userBindingDigest: digests.userBindingDigest,
      identityLinkBindingDigest: digests.identityLinkBindingDigest,
      sessionBindingDigest: digests.sessionBindingDigest,
      securityVersion: 1,
      finalTarget: STEP_UP_FINAL_TARGETS[0],
      createdAt: new Date(snapshot.createdAtMs),
      purgeAfter: new Date(snapshot.purgeAfterMs),
      $and: [
        { expiresAt: new Date(snapshot.expiresAtMs) },
        { expiresAt: { $gt: new Date(now) } },
      ],
    })
    expect(capture.findOneAndUpdateUpdates[0]).toEqual({
      $set: { state: "consumed", consumedAt: new Date(now) },
      $inc: { version: 1 },
    })
    expect(capture.findOneAndUpdateOptions[0]).toEqual({
      returnDocument: "after",
      projection: STEP_UP_CHALLENGE_PROJECTION,
      session: undefined,
    })
    if (!consumed.ok || consumed.value.outcome !== "consumed") return
    expect(consumed.value.record.state).toBe("consumed")
    expect(consumed.value.record.consumedAt?.getTime()).toBe(now.getTime())
    expect(consumed.value.record.version).toBe(2)
  })

  it("denies replay of an already-consumed challenge", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const digests = bindingDigests()
    await repo.reserve(ctx, {
      recordId: "00000000-0000-4000-8000-000000000901",
      handle,
      snapshot,
    })

    const validInput = consumeInput(handle, snapshot, digests)
    await repo.consume(ctx, validInput)
    const second = await repo.consume(ctx, validInput)
    expect(second).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied" },
    })
  })

  it("denies an unsupported action before the CAS", async () => {
    const store: Store = new Map()
    const capture = createCapture()
    const repo = repository(store, capture)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    await repo.reserve(ctx, { recordId: "id-action", handle, snapshot })
    const beforeCas = capture.findOneAndUpdateCount

    const result = await repo.consume(
      ctx,
      consumeInput(handle, snapshot, { actionFamily: "other_family" }) as never
    )

    expect(result).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(capture.findOneAndUpdateCount).toBe(beforeCas)
  })

  it.each([
    ["user binding", "userBindingDigest"],
    ["identity-link binding", "identityLinkBindingDigest"],
    ["session binding", "sessionBindingDigest"],
  ] as const)(
    "denies wrong %s for the same reserved handle",
    async (_, field) => {
      const store: Store = new Map()
      const repo = repository(store)
      const handle = generateStepUpChallengeHandle()
      const snapshot = challengeSnapshot()
      const digests = bindingDigests()
      await repo.reserve(ctx, { recordId: `id-${field}`, handle, snapshot })

      const result = await repo.consume(
        ctx,
        consumeInput(handle, snapshot, {
          ...digests,
          [field]: differentDigest(digests[field]),
        })
      )

      expect(result).toMatchObject({
        ok: true,
        value: { outcome: "replay_denied" },
      })
      expect(store.values().next().value?.state).toBe("unconsumed")
    }
  )

  it("denies wrong securityVersion for the same reserved handle", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    await repo.reserve(ctx, { recordId: "id-version", handle, snapshot })

    const result = await repo.consume(
      ctx,
      consumeInput(handle, snapshot, { securityVersion: 2 })
    )

    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied" },
    })
    expect(store.values().next().value?.state).toBe("unconsumed")
  })

  it("denies wrong allowlisted finalTarget for the same reserved handle", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot(STEP_UP_FINAL_TARGETS[0])
    await repo.reserve(ctx, { recordId: "id-target", handle, snapshot })

    const result = await repo.consume(
      ctx,
      consumeInput(handle, snapshot, { finalTarget: STEP_UP_FINAL_TARGETS[1] })
    )

    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied" },
    })
    expect(store.values().next().value?.state).toBe("unconsumed")
  })

  it("denies a missing challenge", async () => {
    const repo = repository(new Map())
    const handle = generateStepUpChallengeHandle()
    const result = await repo.consume(ctx, consumeInput(handle))
    expect(result).toEqual({
      ok: true,
      value: { outcome: "replay_denied", record: null },
    })
  })

  it("never authorizes from an apparently valid fallback record", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    await repo.reserve(ctx, { recordId: "id-fallback", handle, snapshot })

    const result = await repo.consume(
      ctx,
      consumeInput(handle, snapshot, {
        userBindingDigest: differentDigest(bindingDigests().userBindingDigest),
      })
    )

    expect(result).toMatchObject({
      ok: true,
      value: {
        outcome: "replay_denied",
        record: { _id: "id-fallback", state: "unconsumed" },
      },
    })
  })

  it("forwards identical session to CAS and fallback read", async () => {
    const store: Store = new Map()
    const capture = createCapture()
    const repo = repository(store, capture)
    const session = { inTransaction: () => true } as ClientSession
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const digests = bindingDigests()
    await repo.reserve(ctx, { recordId: "id-1", handle, snapshot })
    await repo.consume(
      { ...ctx, session },
      {
        handle,
        actionFamily: "settlement_beneficiary_write",
        ...digests,
        securityVersion: 1,
        finalTarget: STEP_UP_FINAL_TARGETS[0],
        challengeCreatedAtMs: snapshot.createdAtMs,
        evaluatedAt: now,
      }
    )
    expect(capture.findOneAndUpdateOptions[0]?.session).toBe(session)

    await repo.consume(
      { ...ctx, session },
      {
        handle: generateStepUpChallengeHandle(),
        actionFamily: "settlement_beneficiary_write",
        ...digests,
        securityVersion: 1,
        finalTarget: STEP_UP_FINAL_TARGETS[0],
        challengeCreatedAtMs: snapshot.createdAtMs,
        evaluatedAt: now,
      }
    )
    expect(capture.findOneOptions[0]?.session).toBe(session)
  })

  it("accepts consume one millisecond before expiry", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const digests = bindingDigests()
    await repo.reserve(ctx, {
      recordId: "00000000-0000-4000-8000-000000000901",
      handle,
      snapshot,
    })
    const evaluatedAt = new Date(snapshot.expiresAtMs - 1)
    const result = await repo.consume(ctx, {
      handle,
      actionFamily: "settlement_beneficiary_write",
      ...digests,
      securityVersion: 1,
      finalTarget: STEP_UP_FINAL_TARGETS[0],
      challengeCreatedAtMs: snapshot.createdAtMs,
      evaluatedAt,
    })
    expect(result).toMatchObject({ ok: true, value: { outcome: "consumed" } })
  })

  it("denies consume at exact expiry instant", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const digests = bindingDigests()
    await repo.reserve(ctx, {
      recordId: "00000000-0000-4000-8000-000000000901",
      handle,
      snapshot,
    })
    const result = await repo.consume(ctx, {
      handle,
      actionFamily: "settlement_beneficiary_write",
      ...digests,
      securityVersion: 1,
      finalTarget: STEP_UP_FINAL_TARGETS[0],
      challengeCreatedAtMs: snapshot.createdAtMs,
      evaluatedAt: new Date(snapshot.expiresAtMs),
    })
    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied", record: { state: "unconsumed" } },
    })
  })

  it("denies consume after expiry through the atomic CAS", async () => {
    const store: Store = new Map()
    const capture = createCapture()
    const repo = repository(store, capture)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    await repo.reserve(ctx, { recordId: "id-expired", handle, snapshot })

    const result = await repo.consume(
      ctx,
      consumeInput(handle, snapshot, {
        evaluatedAt: new Date(snapshot.expiresAtMs + 1),
      })
    )

    expect(result).toMatchObject({
      ok: true,
      value: { outcome: "replay_denied", record: { state: "unconsumed" } },
    })
    expect(capture.findOneAndUpdateFilters[0]).toMatchObject({
      $and: [
        { expiresAt: new Date(snapshot.expiresAtMs) },
        { expiresAt: { $gt: new Date(snapshot.expiresAtMs + 1) } },
      ],
    })
  })

  it.each([
    ["non-string action", { actionFamily: 7 }],
    ["unsupported action", { actionFamily: "other_family" }],
    ["empty user digest", { userBindingDigest: "" }],
    ["non-string user digest", { userBindingDigest: 7 }],
    ["empty identity-link digest", { identityLinkBindingDigest: "" }],
    ["non-string identity-link digest", { identityLinkBindingDigest: {} }],
    ["empty session digest", { sessionBindingDigest: "" }],
    ["non-string session digest", { sessionBindingDigest: [] }],
    ["negative securityVersion", { securityVersion: -1 }],
    ["fractional securityVersion", { securityVersion: 1.5 }],
    [
      "unsafe securityVersion",
      { securityVersion: Number.MAX_SAFE_INTEGER + 1 },
    ],
    ["unsafe finalTarget", { finalTarget: "https://evil.example" }],
    ["NaN challenge timestamp", { challengeCreatedAtMs: Number.NaN }],
    [
      "infinite challenge timestamp",
      { challengeCreatedAtMs: Number.POSITIVE_INFINITY },
    ],
    ["negative challenge timestamp", { challengeCreatedAtMs: -1 }],
    ["fractional challenge timestamp", { challengeCreatedAtMs: 1.5 }],
    [
      "unsafe challenge timestamp",
      { challengeCreatedAtMs: Number.MAX_SAFE_INTEGER + 1 },
    ],
    ["non-Date evaluation clock", { evaluatedAt: "2026-08-26" }],
    ["invalid evaluation clock", { evaluatedAt: new Date("invalid") }],
    [
      "evaluation before creation",
      { evaluatedAt: new Date(now.getTime() - 1) },
    ],
    [
      "timestamp with out-of-range derived expiry",
      {
        challengeCreatedAtMs: 8_640_000_000_000_000,
        evaluatedAt: new Date(8_640_000_000_000_000),
      },
    ],
  ])("fails closed for malformed consume input: %s", async (_, override) => {
    const capture = createCapture()
    const repo = repository(new Map(), capture)
    const handle = generateStepUpChallengeHandle()
    const beforeCas = capture.findOneAndUpdateCount

    const result = await repo.consume(
      ctx,
      consumeInput(handle, challengeSnapshot(), override) as never
    )

    expect(result).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(capture.findOneAndUpdateCount).toBe(beforeCas)
    expect(capture.findOneCount).toBe(0)
  })

  it("fails closed on an unacknowledged reserve", async () => {
    const db = {
      collection: () => ({
        insertOne: async () => ({ acknowledged: false }),
      }),
    } as unknown as Db
    const repo = new StepUpChallengeRepository({ db, keyMaterial })
    const result = await repo.reserve(ctx, {
      recordId: "id-unacknowledged",
      handle: generateStepUpChallengeHandle(),
      snapshot: challengeSnapshot(),
    })
    expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
  })

  it("fails closed when reserve storage is unavailable outside a transaction", async () => {
    const db = {
      collection: () => ({
        insertOne: async () => {
          throw new Error("reserve unavailable")
        },
      }),
    } as unknown as Db
    const repo = new StepUpChallengeRepository({ db, keyMaterial })
    const result = await repo.reserve(ctx, {
      recordId: "id-reserve-unavailable",
      handle: generateStepUpChallengeHandle(),
      snapshot: challengeSnapshot(),
    })
    expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
  })

  it("fails closed when the fallback read is unavailable", async () => {
    const db = {
      collection: () => ({
        findOneAndUpdate: async () => null,
        findOne: async () => {
          throw new Error("fallback unavailable")
        },
      }),
    } as unknown as Db
    const repo = new StepUpChallengeRepository({ db, keyMaterial })
    const result = await repo.consume(
      ctx,
      consumeInput(generateStepUpChallengeHandle())
    )
    expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
  })

  it.each([
    ["reserve", "TransientTransactionError"],
    ["reserve", "UnknownTransactionCommitResult"],
    ["consume", "TransientTransactionError"],
    ["consume", "UnknownTransactionCommitResult"],
  ] as const)(
    "propagates %s %s errors",
    async (operation, transactionLabel) => {
      const controlError = Object.assign(new Error("transaction control"), {
        hasErrorLabel: (label: string) => label === transactionLabel,
      })
      const db = {
        collection: () => ({
          insertOne: async () => {
            throw controlError
          },
          findOneAndUpdate: async () => {
            throw controlError
          },
        }),
      } as unknown as Db
      const repo = new StepUpChallengeRepository({ db, keyMaterial })
      const handle = generateStepUpChallengeHandle()

      const promise =
        operation === "reserve"
          ? repo.reserve(ctx, {
              recordId: "id-control",
              handle,
              snapshot: challengeSnapshot(),
            })
          : repo.consume(ctx, consumeInput(handle))

      await expect(promise).rejects.toBe(controlError)
    }
  )

  it.each(["reserve", "consume"] as const)(
    "propagates generic %s errors inside an active transaction",
    async (operation) => {
      const storeError = new Error("transaction store failure")
      const db = {
        collection: () => ({
          insertOne: async () => {
            throw storeError
          },
          findOneAndUpdate: async () => {
            throw storeError
          },
        }),
      } as unknown as Db
      const repo = new StepUpChallengeRepository({ db, keyMaterial })
      const session = { inTransaction: () => true } as ClientSession
      const txCtx = { ...ctx, session }
      const handle = generateStepUpChallengeHandle()

      const promise =
        operation === "reserve"
          ? repo.reserve(txCtx, {
              recordId: "id-tx-error",
              handle,
              snapshot: challengeSnapshot(),
            })
          : repo.consume(txCtx, consumeInput(handle))

      await expect(promise).rejects.toBe(storeError)
    }
  )

  it("does not start or own an independent transaction", async () => {
    const startSession = vi.fn(() => {
      throw new Error("must not start a session")
    })
    const store: Store = new Map()
    const db = {
      collection: () => createChallengeCollection(store),
      startSession,
    } as unknown as Db
    const repo = new StepUpChallengeRepository({ db, keyMaterial })
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    await repo.reserve(ctx, { recordId: "id-no-transaction", handle, snapshot })
    await repo.consume(ctx, consumeInput(handle, snapshot))
    expect(startSession).not.toHaveBeenCalled()
  })

  it("enforces exact durable timing and consumed-state invariants", async () => {
    const store: Store = new Map()
    const repo = repository(store)
    const handle = generateStepUpChallengeHandle()
    const snapshot = challengeSnapshot()
    const reserved = await repo.reserve(ctx, {
      recordId: "id-invariants",
      handle,
      snapshot,
    })
    expect(reserved.ok).toBe(true)
    if (!reserved.ok) return
    const doc = reserved.value
    expect(validateStepUpChallengeDocument(doc)).toBe(true)
    expect(doc.expiresAt.getTime() - doc.createdAt.getTime()).toBe(
      STEP_UP_MAX_HIGH_RISK_AGE_MS
    )
    expect(doc.purgeAfter.getTime() - doc.expiresAt.getTime()).toBe(
      STEP_UP_REPLAY_RETENTION_MS
    )
    expect(
      validateStepUpChallengeDocument({
        ...doc,
        expiresAt: new Date(doc.expiresAt.getTime() + 1),
      })
    ).toBe(false)
    expect(
      validateStepUpChallengeDocument({
        ...doc,
        purgeAfter: new Date(doc.purgeAfter.getTime() + 1),
      })
    ).toBe(false)
    expect(validateStepUpChallengeDocument({ ...doc, version: 2 })).toBe(false)
    expect(
      validateStepUpChallengeDocument({
        ...doc,
        state: "consumed",
        version: 2,
      })
    ).toBe(false)
    expect(
      validateStepUpChallengeDocument({
        ...doc,
        state: "consumed",
        version: 2,
        consumedAt: new Date(doc.createdAt.getTime() - 1),
      })
    ).toBe(false)
    expect(
      validateStepUpChallengeDocument({
        ...doc,
        state: "consumed",
        version: 2,
        consumedAt: new Date(doc.expiresAt),
      })
    ).toBe(false)
    expect(
      validateStepUpChallengeDocument({
        ...doc,
        state: "consumed",
        version: 2,
        consumedAt: new Date(doc.createdAt),
      })
    ).toBe(true)
  })

  it("fails closed when store is unavailable outside transaction", async () => {
    const failingDb = {
      collection: () => {
        throw new Error("store unavailable")
      },
    } as unknown as Db
    const repo = new StepUpChallengeRepository({ db: failingDb, keyMaterial })
    const handle = generateStepUpChallengeHandle()
    const result = await repo.consume(ctx, {
      handle,
      actionFamily: "settlement_beneficiary_write",
      ...bindingDigests(),
      securityVersion: 1,
      finalTarget: STEP_UP_FINAL_TARGETS[0],
      challengeCreatedAtMs: now.getTime(),
      evaluatedAt: now,
    })
    expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
  })

  it("uses different keyed digest for different key material", () => {
    const store: Store = new Map()
    const first = repository(store)
    const second = new StepUpChallengeRepository({
      db: createDb(store),
      keyMaterial: "z".repeat(32),
    })
    const handle = generateStepUpChallengeHandle()
    expect(first.digestHandle(handle)).not.toBe(second.digestHandle(handle))
  })
})
