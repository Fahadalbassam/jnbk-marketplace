// @vitest-environment node

import { MongoServerError, type ClientSession, type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import type {
  PhoneVerificationChallenge,
  PhoneVerificationEvidence,
} from "@/lib/account/phone-verification"
import { parseInternalUserId } from "@/lib/db/object-id"
import { PhoneVerificationChallengeRepository } from "@/lib/db/repositories/phone-verification-challenge.repository"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

const ownerUserId = parseInternalUserId("00000000-0000-4000-8000-000000000001")
const now = new Date("2026-08-13T12:00:00.000Z")
const envelope = {
  format: "jnbk-field-v1" as const,
  keyVersion: 1 as const,
  iv: "reviewed-iv",
  ciphertext: "reviewed-ciphertext",
  tag: "reviewed-tag",
}

const challenge: PhoneVerificationChallenge = {
  challengeId: "phone-challenge-test",
  ownerUserId,
  purpose: "ACCOUNT_PRIMARY_PHONE",
  canonicalPhoneDigest: "phone-digest",
  phoneDigestVersion: 1,
  restrictedPhone: envelope,
  maskedPhone: "+9665****0000",
  channel: "sms",
  credentialBinding: {
    type: "WEB_SESSION",
    referenceDigest: "session-digest",
  },
  status: "DISPATCHING",
  createdAt: now,
  expiresAt: new Date(now.getTime() + 300_000),
  resendAfter: new Date(now.getTime() + 60_000),
  attemptCount: 0,
  maxAttempts: 5,
  version: 1,
}

const evidence: PhoneVerificationEvidence = {
  evidenceId: "phone-evidence-test",
  challengeId: challenge.challengeId,
  ownerUserId,
  purpose: "ACCOUNT_PRIMARY_PHONE",
  canonicalPhoneDigest: challenge.canonicalPhoneDigest,
  phoneDigestVersion: 1,
  maskedPhone: challenge.maskedPhone,
  source: "authentica",
  credentialBinding: challenge.credentialBinding,
  status: "CURRENT",
  verifiedAt: now,
  evidenceVersion: 1,
  version: 1,
}

const ctx: RepositoryContext = {
  requestId: "request-phone-repository",
  correlationId: "correlation-phone-repository",
  actorUserId: ownerUserId,
  securityVersion: 1,
}

function mongoDuplicate(): MongoServerError {
  const error = new MongoServerError({ message: "duplicate" })
  error.code = 11000
  return error
}

function fakeDb(input: {
  insertOne: (...args: unknown[]) => Promise<unknown>
  findOne?: (...args: unknown[]) => Promise<unknown>
}): Db {
  return {
    collection: () => ({
      insertOne: vi.fn(input.insertOne),
      findOne: vi.fn(input.findOne ?? (async () => null)),
    }),
  } as unknown as Db
}

describe("phone verification repository insert classification", () => {
  it("persists frozen domain records through an extensible MongoDB copy", async () => {
    const insertedDocuments: Record<string, unknown>[] = []
    const db = fakeDb({
      insertOne: async (...args: unknown[]) => {
        const document = args[0] as Record<string, unknown>
        document._id = "driver-generated-id"
        insertedDocuments.push(document)
        return { acknowledged: true }
      },
    })
    const frozenChallenge = Object.freeze({ ...challenge })
    const frozenEvidence = Object.freeze({ ...evidence })

    await expect(
      new PhoneVerificationChallengeRepository({ db }).create(
        ctx,
        frozenChallenge
      )
    ).resolves.toEqual({ ok: true, value: frozenChallenge })
    await expect(
      new PhoneVerificationEvidenceRepository({ db }).create(
        ctx,
        frozenEvidence
      )
    ).resolves.toEqual({ ok: true, value: frozenEvidence })

    expect(insertedDocuments).toHaveLength(2)
    expect(
      insertedDocuments.every((document) => Object.isExtensible(document))
    ).toBe(true)
    expect(frozenChallenge).not.toHaveProperty("_id")
    expect(frozenEvidence).not.toHaveProperty("_id")
  })

  it("accepts only acknowledged challenge and evidence inserts", async () => {
    const db = fakeDb({
      insertOne: async () => ({ acknowledged: true }),
    })
    await expect(
      new PhoneVerificationChallengeRepository({ db }).create(ctx, challenge)
    ).resolves.toEqual({ ok: true, value: challenge })
    await expect(
      new PhoneVerificationEvidenceRepository({ db }).create(ctx, evidence)
    ).resolves.toEqual({ ok: true, value: evidence })
  })

  it("maps only proven duplicate keys to state conflict", async () => {
    const db = fakeDb({
      insertOne: async () => {
        throw mongoDuplicate()
      },
    })
    await expect(
      new PhoneVerificationChallengeRepository({ db }).create(ctx, challenge)
    ).resolves.toMatchObject({ ok: false, code: "STATE_CONFLICT" })
    await expect(
      new PhoneVerificationEvidenceRepository({ db }).create(ctx, evidence)
    ).resolves.toMatchObject({ ok: false, code: "STATE_CONFLICT" })
  })

  it("keeps unknown and unacknowledged outcomes uncertain", async () => {
    for (const insertOne of [
      async () => ({ acknowledged: false }),
      async () => {
        throw new Error("unknown write outcome")
      },
    ]) {
      const db = fakeDb({ insertOne })
      await expect(
        new PhoneVerificationChallengeRepository({ db }).create(ctx, challenge)
      ).resolves.toMatchObject({ ok: false, code: "UNCERTAIN_WRITE" })
      await expect(
        new PhoneVerificationEvidenceRepository({ db }).create(ctx, evidence)
      ).resolves.toMatchObject({ ok: false, code: "UNCERTAIN_WRITE" })
    }
  })

  it("propagates transaction-scoped domain insert failures to the transaction runner", async () => {
    const insertFailure = new MongoServerError({
      message: "sanitized transaction insert failure",
    })
    const findOne = vi.fn(async () => null)
    const db = fakeDb({
      insertOne: async () => {
        throw insertFailure
      },
      findOne,
    })
    const transactionContext: RepositoryContext = {
      ...ctx,
      session: {
        inTransaction: vi.fn(() => true),
      } as unknown as ClientSession,
    }

    await expect(
      new PhoneVerificationChallengeRepository({ db }).create(
        transactionContext,
        challenge
      )
    ).rejects.toBe(insertFailure)
    await expect(
      new PhoneVerificationEvidenceRepository({ db }).create(
        transactionContext,
        evidence
      )
    ).rejects.toBe(insertFailure)
    expect(findOne).not.toHaveBeenCalled()
  })

  it("recovers an uncertain write by exact owner and record identity", async () => {
    const challengeFind = vi.fn(async (...args: unknown[]) => {
      void args
      return challenge
    })
    const challengeDb = fakeDb({
      insertOne: async () => ({ acknowledged: false }),
      findOne: challengeFind,
    })
    await expect(
      new PhoneVerificationChallengeRepository({ db: challengeDb }).create(
        ctx,
        challenge
      )
    ).resolves.toEqual({ ok: true, value: challenge })
    expect(challengeFind.mock.calls[0]?.[0]).toEqual({
      ownerUserId,
      challengeId: challenge.challengeId,
    })

    const evidenceFind = vi.fn(async (...args: unknown[]) => {
      void args
      return evidence
    })
    const evidenceDb = fakeDb({
      insertOne: async () => {
        throw new Error("unknown write outcome")
      },
      findOne: evidenceFind,
    })
    await expect(
      new PhoneVerificationEvidenceRepository({ db: evidenceDb }).create(
        ctx,
        evidence
      )
    ).resolves.toEqual({ ok: true, value: evidence })
    expect(evidenceFind.mock.calls[0]?.[0]).toEqual({
      ownerUserId,
      evidenceId: evidence.evidenceId,
    })
  })
})

describe("phone verification repository lifecycle filters", () => {
  it("reuses only the exact owner, purpose, phone, credential and live challenge", async () => {
    const findOne = vi.fn(async (...args: unknown[]) => {
      void args
      return challenge
    })
    const db = {
      collection: () => ({ findOne }),
    } as unknown as Db
    const repository = new PhoneVerificationChallengeRepository({ db })

    await expect(
      repository.findReusableActive(ctx, {
        ownerUserId,
        purpose: "ACCOUNT_PRIMARY_PHONE",
        canonicalPhoneDigest: challenge.canonicalPhoneDigest,
        credentialBinding: challenge.credentialBinding,
        now,
      })
    ).resolves.toEqual({ ok: true, value: challenge })
    expect(findOne.mock.calls[0]?.[0]).toMatchObject({
      ownerUserId,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      canonicalPhoneDigest: challenge.canonicalPhoneDigest,
      "credentialBinding.type": "WEB_SESSION",
      "credentialBinding.referenceDigest": "session-digest",
      expiresAt: { $gt: now },
      status: {
        $in: [
          "DISPATCHING",
          "PENDING",
          "VERIFYING",
          "DELIVERY_UNCERTAIN",
          "VERIFICATION_UNCERTAIN",
        ],
      },
    })
  })

  it("terminalizes expired uncertainty with the first retention anchor", async () => {
    const updateMany = vi.fn(async (...args: unknown[]) => {
      void args
      return { modifiedCount: 1 }
    })
    const db = {
      collection: () => ({ updateMany }),
    } as unknown as Db
    const repository = new PhoneVerificationChallengeRepository({ db })

    await repository.expireActiveForOwnerPurpose(ctx, {
      ownerUserId,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      now,
    })
    expect(updateMany.mock.calls[0]?.[0]).toMatchObject({
      expiresAt: { $lte: now },
      status: {
        $in: expect.arrayContaining([
          "DELIVERY_UNCERTAIN",
          "VERIFICATION_UNCERTAIN",
        ]),
      },
    })
    expect(updateMany.mock.calls[0]?.[1]).toEqual([
      {
        $set: {
          status: "EXPIRED",
          terminalAt: { $ifNull: ["$terminalAt", "$expiresAt"] },
          purgeAfter: {
            $ifNull: [
              "$purgeAfter",
              {
                $add: ["$expiresAt", 24 * 60 * 60 * 1000],
              },
            ],
          },
          version: { $add: ["$version", 1] },
        },
      },
    ])
  })

  it("reserves verification with exact binding without consuming an invalid-code attempt", async () => {
    const verificationAttemptId = "attempt-reservation"
    const reserved = {
      ...challenge,
      status: "VERIFYING",
      verificationAttemptId,
    }
    const findOneAndUpdate = vi.fn(async (...args: unknown[]) => {
      void args
      return reserved
    })
    const db = {
      collection: () => ({ findOneAndUpdate }),
    } as unknown as Db
    const repository = new PhoneVerificationChallengeRepository({ db })

    await expect(
      repository.reserveAttempt(ctx, {
        ownerUserId,
        challengeId: challenge.challengeId,
        purpose: "ACCOUNT_PRIMARY_PHONE",
        credentialBinding: challenge.credentialBinding,
        verificationAttemptId,
        now,
      })
    ).resolves.toEqual({ ok: true, value: reserved })
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toEqual({
      ownerUserId,
      challengeId: challenge.challengeId,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      "credentialBinding.type": "WEB_SESSION",
      "credentialBinding.referenceDigest": "session-digest",
      status: "PENDING",
      expiresAt: { $gt: now },
      $expr: { $lt: ["$attemptCount", "$maxAttempts"] },
    })
    expect(findOneAndUpdate.mock.calls[0]?.[1]).toEqual({
      $set: { status: "VERIFYING", verificationAttemptId },
      $inc: { version: 1 },
    })
  })

  it("increments the attempt counter only on an invalid-code resolution", async () => {
    const findOneAndUpdate = vi.fn(async (...args: unknown[]) => {
      void args
      return { ...challenge, status: "PENDING", attemptCount: 1, version: 3 }
    })
    const db = {
      collection: () => ({ findOneAndUpdate }),
    } as unknown as Db
    const repository = new PhoneVerificationChallengeRepository({ db })

    await repository.transition(ctx, {
      ownerUserId,
      challengeId: challenge.challengeId,
      expectedVersion: 2,
      from: ["VERIFYING"],
      verificationAttemptId: "attempt-reservation",
      patch: { status: "PENDING" },
      incrementAttemptCount: true,
    })

    expect(findOneAndUpdate.mock.calls[0]?.[1]).toEqual({
      $set: { status: "PENDING" },
      $inc: { version: 1, attemptCount: 1 },
    })
  })

  it("rejects a stale transition CAS", async () => {
    const findOneAndUpdate = vi.fn(async (...args: unknown[]) => {
      void args
      return null
    })
    const db = {
      collection: () => ({ findOneAndUpdate }),
    } as unknown as Db
    const repository = new PhoneVerificationChallengeRepository({ db })

    await expect(
      repository.transition(ctx, {
        ownerUserId,
        challengeId: challenge.challengeId,
        expectedVersion: 99,
        from: ["VERIFYING"],
        patch: { status: "VERIFIED", consumedAt: now },
      })
    ).resolves.toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toMatchObject({
      ownerUserId,
      challengeId: challenge.challengeId,
      version: 99,
      status: { $in: ["VERIFYING"] },
    })
  })

  it("finds and supersedes only current unexpired owner-purpose evidence", async () => {
    const findOne = vi.fn(async (...args: unknown[]) => {
      void args
      return evidence
    })
    const updateMany = vi.fn(async (...args: unknown[]) => {
      void args
      return { modifiedCount: 1 }
    })
    const db = {
      collection: () => ({ findOne, updateMany }),
    } as unknown as Db
    const repository = new PhoneVerificationEvidenceRepository({ db })

    await repository.findCurrentByOwnerPurpose(ctx, {
      ownerUserId,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      now,
    })
    expect(findOne.mock.calls[0]?.[0]).toEqual({
      ownerUserId,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      status: "CURRENT",
      $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
    })

    await repository.supersedeCurrent(ctx, {
      ownerUserId,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      now,
    })
    expect(updateMany.mock.calls[0]?.[0]).toEqual({
      ownerUserId,
      purpose: "ACCOUNT_PRIMARY_PHONE",
      status: "CURRENT",
    })
    expect(updateMany.mock.calls[0]?.[1]).toEqual({
      $set: { status: "SUPERSEDED", supersededAt: now },
      $inc: { version: 1 },
    })
  })
})
