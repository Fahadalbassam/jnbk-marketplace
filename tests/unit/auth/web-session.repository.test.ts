import type { ClientSession, Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { digestWebSessionRef } from "@/lib/auth/web-session-reference"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createInMemoryAuthDb,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"

const secret = "w".repeat(32)
const userId = parseInternalUserId("00000000-0000-4000-8000-000000000701")
const otherUserId = parseInternalUserId("00000000-0000-4000-8000-000000000702")
const now = new Date("2026-08-12T12:00:00.000Z")

function input(ref = `wsr1_${"A".repeat(43)}`) {
  return {
    userId,
    identityLinkId: "link-web-1",
    tokenDigest: digestWebSessionRef(secret, ref),
    securityVersion: 1,
    idleSeconds: 900,
    absoluteSeconds: 3600,
    now,
  }
}

describe("web session repository", () => {
  it("creates and reads an active session only for its owner", async () => {
    const { db } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    expect(created.ok).toBe(true)
    if (!created.ok) return

    await expect(
      repository.findActiveByDigestForUser(
        testRepositoryContext(),
        created.value.tokenDigest,
        userId
      )
    ).resolves.toMatchObject({ ok: true, value: { status: "active" } })
    await expect(
      repository.findActiveByDigestForUser(
        testRepositoryContext(),
        created.value.tokenDigest,
        otherUserId
      )
    ).resolves.toEqual({ ok: true, value: null })
  })

  it("rejects malformed persisted rows", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")
    store.webSessions.set(created.value.sessionId, {
      ...created.value,
      version: 0,
    })

    await expect(
      repository.findActiveByDigestForUser(
        testRepositoryContext(),
        created.value.tokenDigest,
        userId
      )
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
  })

  it("persists distinct idle and absolute expiries", async () => {
    const { db } = createInMemoryAuthDb()
    const created = await new WebSessionRepository({ db }).create(
      testRepositoryContext(),
      input()
    )
    if (!created.ok) throw new Error("fixture creation failed")
    expect(created.value.idleExpiresAt.toISOString()).toBe(
      "2026-08-12T12:15:00.000Z"
    )
    expect(created.value.absoluteExpiresAt.toISOString()).toBe(
      "2026-08-12T13:00:00.000Z"
    )
    expect(created.value.purgeAfter).toEqual(created.value.absoluteExpiresAt)
  })

  it("touches with CAS and never extends beyond absolute expiry", async () => {
    const { db } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), {
      ...input(),
      idleSeconds: 3500,
    })
    if (!created.ok) throw new Error("fixture creation failed")

    const touched = await repository.touchIdleExpiry(
      testRepositoryContext(),
      created.value,
      new Date("2026-08-12T12:55:00.000Z"),
      900
    )
    expect(touched).toMatchObject({ ok: true, value: { version: 2 } })
    if (touched.ok) {
      expect(touched.value.idleExpiresAt).toEqual(
        touched.value.absoluteExpiresAt
      )
    }
  })

  it("treats a concurrent touch as a successful CAS race", async () => {
    const { db } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")

    const results = await Promise.all([
      repository.touchIdleExpiry(
        testRepositoryContext(),
        created.value,
        new Date("2026-08-12T12:05:00.000Z"),
        900
      ),
      repository.touchIdleExpiry(
        testRepositoryContext(),
        created.value,
        new Date("2026-08-12T12:05:00.000Z"),
        900
      ),
    ])
    expect(results.every((result) => result.ok)).toBe(true)
  })

  it("revokes current, selectively owned, and all owned sessions", async () => {
    const { db } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const first = await repository.create(testRepositoryContext(), input())
    const second = await repository.create(
      testRepositoryContext(),
      input(`wsr1_${"B".repeat(43)}`)
    )
    const third = await repository.create(
      testRepositoryContext(),
      input(`wsr1_${"C".repeat(43)}`)
    )
    if (!first.ok || !second.ok || !third.ok) {
      throw new Error("fixture creation failed")
    }

    await expect(
      repository.revokeCurrent(testRepositoryContext(), first.value, now)
    ).resolves.toMatchObject({ ok: true, value: { status: "revoked" } })
    await expect(
      repository.revokeOwned(
        testRepositoryContext(),
        otherUserId,
        second.value.sessionId,
        now
      )
    ).resolves.toMatchObject({ ok: false })
    await expect(
      repository.revokeOwned(
        testRepositoryContext(),
        userId,
        second.value.sessionId,
        now
      )
    ).resolves.toMatchObject({ ok: true, value: { status: "revoked" } })
    await expect(
      repository.revokeAllForUser(testRepositoryContext(), userId, now)
    ).resolves.toEqual({ ok: true, value: { revokedCount: 1 } })
  })

  it("lets revocation dominate a touch that wins first", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")

    await expect(
      repository.touchIdleExpiry(
        testRepositoryContext(),
        created.value,
        new Date("2026-08-12T12:05:00.000Z"),
        900
      )
    ).resolves.toMatchObject({ ok: true, value: { version: 2 } })
    await expect(
      repository.revokeCurrent(
        testRepositoryContext(),
        created.value,
        new Date("2026-08-12T12:06:00.000Z")
      )
    ).resolves.toMatchObject({
      ok: true,
      value: { status: "revoked", version: 3 },
    })
    expect(store.webSessions.get(created.value.sessionId)).toMatchObject({
      status: "revoked",
      version: 3,
    })
  })

  it("prevents a touch from reviving a session when revocation wins first", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")

    await expect(
      repository.revokeCurrent(testRepositoryContext(), created.value, now)
    ).resolves.toMatchObject({ ok: true, value: { status: "revoked" } })
    await expect(
      repository.touchIdleExpiry(
        testRepositoryContext(),
        created.value,
        new Date("2026-08-12T12:05:00.000Z"),
        900
      )
    ).resolves.toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(store.webSessions.get(created.value.sessionId)).toMatchObject({
      status: "revoked",
      version: 2,
      idleExpiresAt: created.value.idleExpiresAt,
    })
  })

  it("remains revokable after multiple touches and handles repeat revoke idempotently", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")

    let current = created.value
    for (const minute of [2, 4, 6]) {
      const touched = await repository.touchIdleExpiry(
        testRepositoryContext(),
        current,
        new Date(`2026-08-12T12:0${minute}:00.000Z`),
        900
      )
      if (!touched.ok) throw new Error("fixture touch failed")
      current = touched.value
    }

    const revokedAt = new Date("2026-08-12T12:07:00.000Z")
    await expect(
      repository.revokeCurrent(
        testRepositoryContext(),
        created.value,
        revokedAt
      )
    ).resolves.toMatchObject({
      ok: true,
      value: { status: "revoked", version: 5 },
    })
    await expect(
      repository.revokeOwned(
        testRepositoryContext(),
        userId,
        created.value.sessionId,
        new Date("2026-08-12T12:08:00.000Z")
      )
    ).resolves.toMatchObject({
      ok: true,
      value: {
        status: "revoked",
        version: 5,
        revokedAt,
        revocationReason: "current_logout",
      },
    })
    expect(store.webSessions.get(created.value.sessionId)?.status).toBe(
      "revoked"
    )
  })

  it("denies foreign-owner selective revoke without mutating the active row", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")

    await expect(
      repository.revokeOwned(
        testRepositoryContext(),
        otherUserId,
        created.value.sessionId,
        now
      )
    ).resolves.toMatchObject({ ok: false, code: "NOT_FOUND" })
    expect(store.webSessions.get(created.value.sessionId)).toEqual(
      created.value
    )
  })

  it("reports dependency failure without claiming inactive state", async () => {
    const db = {
      collection: () => ({
        findOneAndUpdate: async () => {
          throw new Error("private database detail")
        },
      }),
    } as unknown as Db
    const repository = new WebSessionRepository({ db })

    await expect(
      repository.revokeOwned(
        testRepositoryContext(),
        userId,
        "session-unavailable",
        now
      )
    ).resolves.toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: "Web session revoke unavailable",
    })
  })

  it("sanitizes repository failures", async () => {
    const db = {
      collection: () => ({
        findOne: async () => {
          throw new Error("private database detail")
        },
        insertOne: async () => {
          throw new Error("private database detail")
        },
      }),
    } as unknown as Db
    const repository = new WebSessionRepository({ db })
    await expect(
      repository.findActiveByDigestForUser(
        testRepositoryContext(),
        input().tokenDigest,
        userId
      )
    ).resolves.toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: "Web session lookup unavailable",
    })
    await expect(
      repository.create(testRepositoryContext(), input())
    ).resolves.toMatchObject({ ok: false, code: "UNAVAILABLE" })
  })

  it("rotates an active session for step-up with strict predecessor CAS", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")
    const successorDigest = digestWebSessionRef(secret, `wsr1_${"D".repeat(43)}`)

    const rotated = await repository.rotateForStepUp(testRepositoryContext(), {
      predecessor: created.value,
      successorTokenDigest: successorDigest,
      idleSeconds: 900,
      absoluteSeconds: 3600,
      now: new Date("2026-08-12T12:05:00.000Z"),
    })

    expect(rotated.ok).toBe(true)
    if (rotated.ok) {
      expect(rotated.value.predecessor.status).toBe("revoked")
      expect(rotated.value.predecessor.revocationReason).toBe("step_up_rotation")
      expect(rotated.value.successor.status).toBe("active")
      expect(rotated.value.successor.tokenDigest).toBe(successorDigest)
    }
    expect(store.webSessions.size).toBe(2)
  })

  it("treats concurrent step-up rotation as a CAS conflict", async () => {
    const { db } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")
    const successorDigest = digestWebSessionRef(secret, `wsr1_${"E".repeat(43)}`)
    const rotateInput = {
      predecessor: created.value,
      successorTokenDigest: successorDigest,
      idleSeconds: 900,
      absoluteSeconds: 3600,
      now: new Date("2026-08-12T12:05:00.000Z"),
    }

    const results = await Promise.all([
      repository.rotateForStepUp(testRepositoryContext(), rotateInput),
      repository.rotateForStepUp(testRepositoryContext(), rotateInput),
    ])

    const successes = results.filter((result) => result.ok)
    const conflicts = results.filter(
      (result) => !result.ok && result.code === "STATE_CONFLICT"
    )
    expect(successes).toHaveLength(1)
    expect(conflicts).toHaveLength(1)
  })

  it("denies step-up rotation replay after predecessor revocation", async () => {
    const { db } = createInMemoryAuthDb()
    const repository = new WebSessionRepository({ db })
    const created = await repository.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")
    const successorDigest = digestWebSessionRef(secret, `wsr1_${"F".repeat(43)}`)
    const rotateInput = {
      predecessor: created.value,
      successorTokenDigest: successorDigest,
      idleSeconds: 900,
      absoluteSeconds: 3600,
      now: new Date("2026-08-12T12:05:00.000Z"),
    }
    const first = await repository.rotateForStepUp(
      testRepositoryContext(),
      rotateInput
    )
    expect(first.ok).toBe(true)

    const replay = await repository.rotateForStepUp(
      testRepositoryContext(),
      rotateInput
    )
    expect(replay).toMatchObject({
      ok: false,
      code: "STATE_CONFLICT",
      message: "Web session step-up rotation replay denied",
    })
  })

  it.each(["TransientTransactionError", "UnknownTransactionCommitResult"])(
    "propagates %s from the predecessor CAS",
    async (label) => {
      const { db } = createInMemoryAuthDb()
      const fixture = new WebSessionRepository({ db })
      const created = await fixture.create(testRepositoryContext(), input())
      if (!created.ok) throw new Error("fixture creation failed")
      const controlError = Object.assign(new Error("transaction control"), {
        hasErrorLabel: (candidate: string) => candidate === label,
      })
      const repository = new WebSessionRepository({
        db: {
          collection: () => ({
            findOneAndUpdate: vi.fn(async () => {
              throw controlError
            }),
          }),
        } as unknown as Db,
      })
      const session = {
        inTransaction: () => true,
      } as unknown as ClientSession

      await expect(
        repository.rotateForStepUp(
          { ...testRepositoryContext(), session },
          {
            predecessor: created.value,
            successorTokenDigest: digestWebSessionRef(
              secret,
              `wsr1_${"G".repeat(43)}`
            ),
            idleSeconds: 900,
            absoluteSeconds: 3600,
            now: new Date("2026-08-12T12:05:00.000Z"),
          }
        )
      ).rejects.toBe(controlError)
    }
  )

  it("forwards the exact caller ClientSession to CAS, fallback, and successor create", async () => {
    const { db } = createInMemoryAuthDb()
    const fixture = new WebSessionRepository({ db })
    const created = await fixture.create(testRepositoryContext(), input())
    if (!created.ok) throw new Error("fixture creation failed")
    const session = {
      inTransaction: () => true,
    } as unknown as ClientSession
    const cas = vi.fn(async (...args: unknown[]): Promise<unknown> => {
      void args
      return {
        ...created.value,
        status: "revoked" as const,
        revokedAt: new Date("2026-08-12T12:05:00.000Z"),
        revocationReason: "step_up_rotation",
        updatedAt: new Date("2026-08-12T12:05:00.000Z"),
        version: 2,
      }
    })
    const fallback = vi.fn(async (...args: unknown[]): Promise<unknown> => {
      void args
      return null
    })
    const insert = vi.fn(async (...args: unknown[]) => {
      void args
      return { acknowledged: true }
    })
    const repository = new WebSessionRepository({
      db: {
        collection: () => ({
          findOneAndUpdate: cas,
          findOne: fallback,
          insertOne: insert,
        }),
      } as unknown as Db,
    })

    const result = await repository.rotateForStepUp(
      { ...testRepositoryContext(), session },
      {
        predecessor: created.value,
        successorTokenDigest: digestWebSessionRef(
          secret,
          `wsr1_${"H".repeat(43)}`
        ),
        idleSeconds: 900,
        absoluteSeconds: 3600,
        now: new Date("2026-08-12T12:05:00.000Z"),
      }
    )

    expect(result.ok).toBe(true)
    expect(cas.mock.calls[0]?.[2]).toMatchObject({ session })
    expect(fallback).not.toHaveBeenCalled()
    expect(insert.mock.calls[0]?.[1]).toEqual({ session })

    cas.mockResolvedValueOnce(null)
    fallback.mockResolvedValueOnce(created.value)
    const conflict = await repository.rotateForStepUp(
      { ...testRepositoryContext(), session },
      {
        predecessor: created.value,
        successorTokenDigest: digestWebSessionRef(
          secret,
          `wsr1_${"I".repeat(43)}`
        ),
        idleSeconds: 900,
        absoluteSeconds: 3600,
        now: new Date("2026-08-12T12:05:00.000Z"),
      }
    )
    expect(conflict).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
    expect(fallback.mock.calls[0]?.[1]).toMatchObject({ session })
  })
})
