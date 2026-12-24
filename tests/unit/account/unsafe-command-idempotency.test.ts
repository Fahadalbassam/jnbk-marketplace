import type { ClientSession, Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  digestCanonicalRequest,
  fingerprintIdempotencyKey,
  IDEMPOTENCY_KEY_PATTERN,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import { UnsafeCommandIdempotencyRepository } from "@/lib/db/repositories/unsafe-command-idempotency.repository"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UnsafeCommandIdempotencyV2Record } from "@/lib/db/repositories/unsafe-command-idempotency-document"

const config = {
  idempotency: { fingerprintKey: "test-idempotency-hmac-key" },
} as never

describe("unsafe account command idempotency", () => {
  it("accepts only bounded reviewed keys", () => {
    expect(IDEMPOTENCY_KEY_PATTERN.test("client-command-123456")).toBe(true)
    expect(IDEMPOTENCY_KEY_PATTERN.test("short")).toBe(false)
    expect(IDEMPOTENCY_KEY_PATTERN.test("client command 123456")).toBe(false)
    expect(IDEMPOTENCY_KEY_PATTERN.test("client-command-123456\n")).toBe(false)
  })

  it("distinguishes missing and invalid header values", () => {
    expect(readIdempotencyKey(new Headers())).toEqual({
      ok: false,
      reason: "missing",
    })
    expect(
      readIdempotencyKey(new Headers({ "Idempotency-Key": "bad key" }))
    ).toEqual({ ok: false, reason: "invalid" })
    expect(
      readIdempotencyKey(
        new Headers({ "Idempotency-Key": "client-command-123456" })
      )
    ).toEqual({ ok: true, key: "client-command-123456" })
  })

  it("uses a keyed key fingerprint and stable sorted request digest", () => {
    const first = digestCanonicalRequest({ b: "Riyadh", a: "Home" })
    const second = digestCanonicalRequest({ a: "Home", b: "Riyadh" })
    expect(first).toBe(second)
    expect(first).not.toContain("Riyadh")
    expect(
      digestCanonicalRequest({
        ibanFingerprint: "reviewed-hmac",
        beneficiaryName: "Seller",
      })
    ).not.toContain("SA")

    const fingerprint = fingerprintIdempotencyKey(
      "client-command-123456",
      config
    )
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/)
    expect(fingerprint).not.toContain("client-command-123456")
  })

  it("uses the durable scope for concurrent claims and rejects stale transitions", async () => {
    const documents = new Map<string, Record<string, unknown>>()
    const collection = {
      async insertOne(document: Record<string, unknown>) {
        const duplicate = [...documents.values()].some(
          (candidate) =>
            candidate.actorUserId === document.actorUserId &&
            candidate.operation === document.operation &&
            candidate.keyFingerprint === document.keyFingerprint
        )
        if (duplicate) {
          throw { code: 11000, name: "MongoServerError" }
        }
        documents.set(String(document._id), { ...document })
        return { acknowledged: true }
      },
      async findOne(filter: Record<string, unknown>) {
        return (
          [...documents.values()].find((candidate) =>
            Object.entries(filter).every(
              ([key, value]) => candidate[key] === value
            )
          ) ?? null
        )
      },
      async findOneAndUpdate(
        filter: Record<string, unknown>,
        update: { $set: Record<string, unknown> }
      ) {
        const document = [...documents.values()].find((candidate) =>
          Object.entries(filter).every(
            ([key, value]) => candidate[key] === value
          )
        )
        if (!document) return null
        Object.assign(document, update.$set)
        return { ...document }
      },
    }
    const repository = new UnsafeCommandIdempotencyRepository({
      db: { collection: () => collection } as never,
    })
    const context: RepositoryContext = {
      requestId: "request-idempotency",
      correlationId: "correlation-idempotency",
      actorUserId: "00000000-0000-4000-8000-000000000777" as InternalUserId,
      securityVersion: 1,
    }
    const firstInput = {
      recordId: "record-one",
      actorUserId: context.actorUserId,
      operation: "account.address.create",
      keyFingerprint: "key-hmac-one",
      requestDigest: "request-digest-one",
      resourceId: "reserved-address-one",
    }
    const secondInput = {
      ...firstInput,
      recordId: "record-two",
      resourceId: "reserved-address-two",
    }

    const [firstClaim, concurrentClaim] = await Promise.all([
      repository.claim(context, firstInput),
      repository.claim(context, secondInput),
    ])

    expect(firstClaim.ok).toBe(true)
    expect(concurrentClaim.ok).toBe(true)
    if (!firstClaim.ok || !concurrentClaim.ok) return
    expect(
      [firstClaim.value.claimed, concurrentClaim.value.claimed].sort()
    ).toEqual([false, true])
    const claimedRecord = firstClaim.value.claimed
      ? firstClaim.value.record
      : concurrentClaim.value.record
    expect(claimedRecord.resourceId).toBe("reserved-address-one")
    expect(JSON.stringify([...documents.values()])).not.toMatch(
      /client-command|raw-address|raw-phone|raw-iban|beneficiary name/i
    )

    const completed = await repository.complete(
      context,
      claimedRecord._id,
      claimedRecord.version,
      1
    )
    expect(completed.ok).toBe(true)
    const staleCompletion = await repository.complete(
      context,
      claimedRecord._id,
      claimedRecord.version,
      1
    )
    expect(staleCompletion).toMatchObject({
      ok: false,
      code: "VERSION_CONFLICT",
    })
  })

  it("persists an explicit 200 result for non-create command replay", async () => {
    const findOneAndUpdate = vi.fn(
      async (
        filter: Record<string, unknown>,
        update: { $set: Record<string, unknown> }
      ) => ({
        _id: filter._id,
        actorUserId: "00000000-0000-4000-8000-000000000777",
        operation: "account.phone_verification.send",
        keyFingerprint: "phone-key-fingerprint",
        requestDigest: "phone-request-digest",
        resourceId: "phone-challenge-id",
        createdAt: new Date("2026-08-22T00:00:00.000Z"),
        ...update.$set,
      })
    )
    const repository = new UnsafeCommandIdempotencyRepository({
      db: {
        collection: () => ({ findOneAndUpdate }),
      } as unknown as Db,
    })
    const context: RepositoryContext = {
      requestId: "request-phone-idempotency",
      correlationId: "correlation-phone-idempotency",
      actorUserId: "00000000-0000-4000-8000-000000000777" as InternalUserId,
      securityVersion: 1,
    }

    await expect(
      repository.complete(context, "phone-receipt-id", 1, 2, 200)
    ).resolves.toMatchObject({
      ok: true,
      value: {
        state: "COMPLETED",
        statusCode: 200,
        resourceVersion: 2,
        version: 2,
      },
    })
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { _id: "phone-receipt-id", version: 1 },
      {
        $set: expect.objectContaining({
          state: "COMPLETED",
          statusCode: 200,
          resourceVersion: 2,
          version: 2,
        }),
      },
      expect.objectContaining({ returnDocument: "after" })
    )
  })

  it("keeps user and operation scopes independent and records no raw key or request data", async () => {
    const documents = new Map<string, Record<string, unknown>>()
    const collection = {
      async insertOne(document: Record<string, unknown>) {
        documents.set(String(document._id), { ...document })
        return { acknowledged: true }
      },
      async findOne(filter: Record<string, unknown>) {
        return (
          [...documents.values()].find((candidate) =>
            Object.entries(filter).every(
              ([key, value]) => candidate[key] === value
            )
          ) ?? null
        )
      },
      async findOneAndUpdate() {
        return null
      },
    }
    const repository = new UnsafeCommandIdempotencyRepository({
      db: { collection: () => collection } as never,
    })
    const context: RepositoryContext = {
      requestId: "request-idempotency-scope",
      correlationId: "correlation-idempotency-scope",
      actorUserId: "00000000-0000-4000-8000-000000000777" as InternalUserId,
      securityVersion: 1,
    }
    const base = {
      recordId: "record-scope-one",
      actorUserId: context.actorUserId,
      operation: "account.address.create",
      keyFingerprint: "same-key-hmac",
      requestDigest: "opaque-digest",
      resourceId: "opaque-resource",
    }

    await expect(repository.claim(context, base)).resolves.toMatchObject({
      ok: true,
      value: { claimed: true },
    })
    await expect(
      repository.claim(context, {
        ...base,
        recordId: "record-scope-two",
        operation: "account.settlement-beneficiary.create",
      })
    ).resolves.toMatchObject({
      ok: true,
      value: { claimed: true },
    })
    await expect(
      repository.claim(context, {
        ...base,
        recordId: "record-scope-three",
        actorUserId: "00000000-0000-4000-8000-000000000778" as InternalUserId,
      })
    ).resolves.toMatchObject({
      ok: true,
      value: { claimed: true },
    })

    const serialized = JSON.stringify([...documents.values()])
    expect(serialized).not.toContain("Idempotency-Key")
    expect(serialized).not.toContain("raw-address")
    expect(serialized).not.toContain("raw-phone")
    expect(serialized).not.toContain("raw-iban")
    expect(serialized).not.toContain("beneficiary name")
  })

  it("delegates transaction insert failures without reading through an aborted session", async () => {
    const actorUserId = "00000000-0000-4000-8000-000000000777" as InternalUserId
    const input = {
      recordId: "record-transaction",
      actorUserId,
      operation: "account.phone_verification.send",
      keyFingerprint: "transaction-key-fingerprint",
      requestDigest: "transaction-request-digest",
      resourceId: "transaction-resource",
    }
    const transactionContext: RepositoryContext = {
      requestId: "request-idempotency-transaction",
      correlationId: "correlation-idempotency-transaction",
      actorUserId,
      securityVersion: 1,
      session: {
        inTransaction: vi.fn(() => true),
      } as unknown as ClientSession,
    }

    const genericFailure = new TypeError("sanitized transaction insert failure")
    const genericFind = vi.fn(async () => null)
    const genericRepository = new UnsafeCommandIdempotencyRepository({
      db: {
        collection: () => ({
          insertOne: async () => {
            throw genericFailure
          },
          findOne: genericFind,
        }),
      } as unknown as Db,
    })
    await expect(
      genericRepository.claim(transactionContext, input)
    ).rejects.toBe(genericFailure)
    expect(genericFind).not.toHaveBeenCalled()

    const duplicateFind = vi.fn(async () => null)
    const duplicateRepository = new UnsafeCommandIdempotencyRepository({
      db: {
        collection: () => ({
          insertOne: async () => {
            throw { code: 11000, name: "MongoServerError" }
          },
          findOne: duplicateFind,
        }),
      } as unknown as Db,
    })
    await expect(
      duplicateRepository.claim(transactionContext, input)
    ).resolves.toMatchObject({
      ok: false,
      code: "IDEMPOTENCY_CONFLICT",
    })
    expect(duplicateFind).not.toHaveBeenCalled()
  })

  it("rejects an unacknowledged claim instead of inventing a durable winner", async () => {
    const actorUserId = "00000000-0000-4000-8000-000000000777" as InternalUserId
    const repository = new UnsafeCommandIdempotencyRepository({
      db: {
        collection: () => ({
          insertOne: async () => ({ acknowledged: false }),
        }),
      } as unknown as Db,
    })

    await expect(
      repository.claim(
        {
          requestId: "request-idempotency-unacknowledged",
          correlationId: "correlation-idempotency-unacknowledged",
          actorUserId,
          securityVersion: 1,
        },
        {
          recordId: "record-unacknowledged",
          actorUserId,
          operation: "account.phone_verification.send",
          keyFingerprint: "unacknowledged-key-fingerprint",
          requestDigest: "unacknowledged-request-digest",
          resourceId: "unacknowledged-resource",
        }
      )
    ).resolves.toMatchObject({ ok: false, code: "UNCERTAIN_WRITE" })
  })

  it("claims settlement beneficiary v2 records with scoped recordType and reserved ids", async () => {
    const documents = new Map<string, Record<string, unknown>>()
    const collection = {
      async insertOne(document: Record<string, unknown>) {
        documents.set(String(document._id), { ...document })
        return { acknowledged: true }
      },
      async findOne(filter: Record<string, unknown>) {
        return (
          [...documents.values()].find((candidate) =>
            Object.entries(filter).every(
              ([key, value]) => candidate[key] === value
            )
          ) ?? null
        )
      },
      async findOneAndUpdate() {
        return null
      },
    }
    const repository = new UnsafeCommandIdempotencyRepository({
      db: { collection: () => collection } as never,
    })
    const context: RepositoryContext = {
      requestId: "request-settlement-idempotency",
      correlationId: "correlation-settlement-idempotency",
      actorUserId: "00000000-0000-4000-8000-000000000777" as InternalUserId,
      securityVersion: 1,
    }
    const leaseExpiresAt = new Date("2026-08-27T12:15:00.000Z")
    const createdAt = new Date("2026-08-27T12:00:00.000Z")

    const claimed = await repository.claimSettlementBeneficiaryV2(context, {
      recordId: "00000000-0000-4000-8000-000000000201",
      actorUserId: context.actorUserId,
      operation: "account.settlement-beneficiary.create",
      keyFingerprint: "d".repeat(64),
      requestDigest: "e".repeat(64),
      resourceId: "00000000-0000-4000-8000-000000000202",
      securityEventId: "00000000-0000-4000-8000-000000000203",
      notificationId: "00000000-0000-4000-8000-000000000204",
      retentionPolicyVersion: "settlement-beneficiary-command-v1",
      leaseExpiresAt,
      createdAt,
    })

    expect(claimed).toMatchObject({
      ok: true,
      value: {
        claimed: true,
        record: {
          state: "IN_PROGRESS",
          resourceId: "00000000-0000-4000-8000-000000000202",
        },
      },
    })
  })

  it("scopes settlement beneficiary v2 lookup to recordType", async () => {
    const findOne = vi.fn(async () => ({
      _id: "00000000-0000-4000-8000-000000000201",
      actorUserId: "00000000-0000-4000-8000-000000000777",
      operation: "account.settlement-beneficiary.create",
      keyFingerprint: "d".repeat(64),
      requestDigest: "e".repeat(64),
      resourceId: "00000000-0000-4000-8000-000000000202",
      securityEventId: "00000000-0000-4000-8000-000000000203",
      notificationId: "00000000-0000-4000-8000-000000000204",
      state: "IN_PROGRESS",
      statusCode: null,
      resourceVersion: null,
      createdAt: new Date("2026-08-27T12:00:00.000Z"),
      updatedAt: new Date("2026-08-27T12:00:00.000Z"),
      version: 1,
      recordType: "settlement_beneficiary_command",
      schemaVersion: 2,
      leaseExpiresAt: new Date("2026-08-27T12:15:00.000Z"),
      safeResponseRef: null,
      reconcileAfter: null,
      retentionPolicyVersion: "settlement-beneficiary-command-v1",
      purgeAfter: null,
    }))
    const repository = new UnsafeCommandIdempotencyRepository({
      db: { collection: () => ({ findOne }) } as unknown as Db,
    })
    const context: RepositoryContext = {
      requestId: "request-settlement-idempotency-scope",
      correlationId: "correlation-settlement-idempotency-scope",
      actorUserId: "00000000-0000-4000-8000-000000000777" as InternalUserId,
      securityVersion: 1,
    }

    const result = await repository.findV2ByScope(
      context,
      context.actorUserId,
      "account.settlement-beneficiary.create",
      "d".repeat(64)
    )

    expect(result.ok).toBe(true)
    expect(findOne).toHaveBeenCalledWith(
      {
        actorUserId: context.actorUserId,
        operation: "account.settlement-beneficiary.create",
        keyFingerprint: "d".repeat(64),
        recordType: "settlement_beneficiary_command",
        schemaVersion: 2,
      },
      expect.objectContaining({
        session: undefined,
      })
    )
  })

  it("rejects settlement beneficiary claims inside an active transaction", async () => {
    const repository = new UnsafeCommandIdempotencyRepository({
      db: { collection: () => ({}) } as unknown as Db,
    })
    const context: RepositoryContext = {
      requestId: "request-settlement-idempotency-txn",
      correlationId: "correlation-settlement-idempotency-txn",
      actorUserId: "00000000-0000-4000-8000-000000000777" as InternalUserId,
      securityVersion: 1,
      session: { inTransaction: vi.fn(() => true) } as unknown as ClientSession,
    }

    const result = await repository.claimSettlementBeneficiaryV2(context, {
      recordId: "00000000-0000-4000-8000-000000000201",
      actorUserId: context.actorUserId,
      operation: "account.settlement-beneficiary.create",
      keyFingerprint: "d".repeat(64),
      requestDigest: "e".repeat(64),
      resourceId: "00000000-0000-4000-8000-000000000202",
      securityEventId: "00000000-0000-4000-8000-000000000203",
      notificationId: "00000000-0000-4000-8000-000000000204",
      retentionPolicyVersion: "settlement-beneficiary-command-v1",
      leaseExpiresAt: new Date("2026-08-27T12:15:00.000Z"),
      createdAt: new Date("2026-08-27T12:00:00.000Z"),
    })

    expect(result).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
  })

  it("requires exact live A2 claim identity for every state transition", async () => {
    const now = new Date("2026-08-27T12:00:00.000Z")
    const leaseExpiresAt = new Date("2026-08-27T12:15:00.000Z")
    const actorUserId = "00000000-0000-4000-8000-000000000777" as InternalUserId
    const record: UnsafeCommandIdempotencyV2Record = Object.freeze({
      recordId: "00000000-0000-4000-8000-000000000201",
      actorUserId,
      operation: "account.settlement-beneficiary.create",
      keyFingerprint: "d".repeat(64),
      requestDigest: "e".repeat(64),
      resourceId: "00000000-0000-4000-8000-000000000202",
      securityEventId: "00000000-0000-4000-8000-000000000203",
      notificationId: "00000000-0000-4000-8000-000000000204",
      state: "IN_PROGRESS",
      leaseExpiresAt,
      safeResponseRef: null,
      reconcileAfter: null,
      retentionPolicyVersion: "settlement-beneficiary-command-v1",
      purgeAfter: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    })
    const findOneAndUpdate = vi.fn(
      async (
        _filter: Record<string, unknown>,
        update: { $set: Record<string, unknown> }
      ) => ({
        _id: record.recordId,
        actorUserId,
        operation: record.operation,
        keyFingerprint: record.keyFingerprint,
        requestDigest: record.requestDigest,
        resourceId: record.resourceId,
        securityEventId: record.securityEventId,
        notificationId: record.notificationId,
        state: record.state,
        statusCode: null,
        resourceVersion: null,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        version: record.version,
        recordType: "settlement_beneficiary_command",
        schemaVersion: 2,
        leaseExpiresAt,
        safeResponseRef: null,
        reconcileAfter: null,
        retentionPolicyVersion: record.retentionPolicyVersion,
        purgeAfter: null,
        ...update.$set,
      })
    )
    const repository = new UnsafeCommandIdempotencyRepository({
      db: {
        collection: () => ({ findOneAndUpdate }),
      } as unknown as Db,
      now: () => now,
    })
    const context: RepositoryContext = {
      requestId: "request-exact-claim",
      correlationId: "correlation-exact-claim",
      actorUserId,
      securityVersion: 1,
    }
    const transactionContext: TransactionalRepositoryContext = {
      ...context,
      session: { inTransaction: vi.fn(() => true) } as unknown as ClientSession,
      transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    }
    const createdRef = {
      resultKind: "settlement_beneficiary_created" as const,
      resourceId: record.resourceId,
      resourceVersion: 1,
      statusCode: 201 as const,
    }
    const terminalRef = {
      resultKind: "settlement_beneficiary_failed" as const,
      errorCode: "BENEFICIARY_ALREADY_EXISTS" as const,
      statusCode: 409 as const,
    }

    await repository.completeSettlementBeneficiaryV2(
      transactionContext,
      record,
      createdRef,
      new Date("2026-11-25T12:00:00.000Z")
    )
    await repository.markSettlementBeneficiaryRetryableV2(context, record)
    await repository.markSettlementBeneficiaryTerminalV2(
      context,
      record,
      terminalRef,
      new Date("2026-11-25T12:00:00.000Z")
    )
    await repository.markSettlementBeneficiaryUncertainV2(
      context,
      record,
      new Date("2026-08-27T12:01:00.000Z")
    )

    expect(findOneAndUpdate).toHaveBeenCalledTimes(4)
    const filters = findOneAndUpdate.mock.calls.map((call) => call[0])
    for (const filter of filters) {
      expect(filter).toMatchObject({
        _id: record.recordId,
        actorUserId,
        operation: record.operation,
        keyFingerprint: record.keyFingerprint,
        requestDigest: record.requestDigest,
        resourceId: record.resourceId,
        securityEventId: record.securityEventId,
        notificationId: record.notificationId,
        retentionPolicyVersion: record.retentionPolicyVersion,
        recordType: "settlement_beneficiary_command",
        schemaVersion: 2,
        version: 1,
        state: "IN_PROGRESS",
        safeResponseRef: null,
        reconcileAfter: null,
        purgeAfter: null,
      })
    }
    for (const filter of filters.slice(0, 3)) {
      expect(filter.leaseExpiresAt).toEqual({
        $eq: leaseExpiresAt,
        $gt: now,
      })
    }
    expect(filters[3]?.leaseExpiresAt).toEqual(leaseExpiresAt)
  })

  it("reacquires only the exact expired lease and preserves schema scope", async () => {
    const now = new Date("2026-08-27T12:15:00.000Z")
    const expiredAt = new Date("2026-08-27T12:14:00.000Z")
    const nextLease = new Date("2026-08-27T12:30:00.000Z")
    const actorUserId = "00000000-0000-4000-8000-000000000777" as InternalUserId
    const record = {
      recordId: "00000000-0000-4000-8000-000000000201",
      actorUserId,
      operation: "account.settlement-beneficiary.create",
      keyFingerprint: "d".repeat(64),
      requestDigest: "e".repeat(64),
      resourceId: "00000000-0000-4000-8000-000000000202",
      securityEventId: "00000000-0000-4000-8000-000000000203",
      notificationId: "00000000-0000-4000-8000-000000000204",
      state: "IN_PROGRESS" as const,
      leaseExpiresAt: expiredAt,
      safeResponseRef: null,
      reconcileAfter: null,
      retentionPolicyVersion: "settlement-beneficiary-command-v1",
      purgeAfter: null,
      createdAt: new Date("2026-08-27T12:00:00.000Z"),
      updatedAt: new Date("2026-08-27T12:00:00.000Z"),
      version: 1,
    }
    const findOneAndUpdate = vi.fn(async () => null)
    const repository = new UnsafeCommandIdempotencyRepository({
      db: {
        collection: () => ({ findOneAndUpdate }),
      } as unknown as Db,
      now: () => now,
    })

    const rejected = await repository.reacquireSettlementBeneficiaryLeaseV2(
      {
        requestId: "request-reacquire",
        correlationId: "correlation-reacquire",
        actorUserId,
        securityVersion: 1,
      },
      record,
      now
    )

    expect(rejected).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(findOneAndUpdate).not.toHaveBeenCalled()

    await repository.reacquireSettlementBeneficiaryLeaseV2(
      {
        requestId: "request-reacquire",
        correlationId: "correlation-reacquire",
        actorUserId,
        securityVersion: 1,
      },
      record,
      nextLease
    )

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        schemaVersion: 2,
        state: "IN_PROGRESS",
        leaseExpiresAt: { $eq: expiredAt, $lte: now },
      }),
      expect.any(Object),
      expect.any(Object)
    )
  })

  it("classifies a non-duplicate A2 claim exception as outcome-uncertain", async () => {
    const actorUserId = "00000000-0000-4000-8000-000000000777" as InternalUserId
    const repository = new UnsafeCommandIdempotencyRepository({
      db: {
        collection: () => ({
          insertOne: async () => {
            throw new Error("response lost after insert")
          },
        }),
      } as unknown as Db,
    })

    await expect(
      repository.claimSettlementBeneficiaryV2(
        {
          requestId: "request-uncertain-claim",
          correlationId: "correlation-uncertain-claim",
          actorUserId,
          securityVersion: 1,
        },
        {
          recordId: "00000000-0000-4000-8000-000000000201",
          actorUserId,
          operation: "account.settlement-beneficiary.create",
          keyFingerprint: "d".repeat(64),
          requestDigest: "e".repeat(64),
          resourceId: "00000000-0000-4000-8000-000000000202",
          securityEventId: "00000000-0000-4000-8000-000000000203",
          notificationId: "00000000-0000-4000-8000-000000000204",
          retentionPolicyVersion: "settlement-beneficiary-command-v1",
          leaseExpiresAt: new Date("2026-08-27T12:15:00.000Z"),
          createdAt: new Date("2026-08-27T12:00:00.000Z"),
        }
      )
    ).resolves.toMatchObject({ ok: false, code: "UNCERTAIN_WRITE" })
  })
})
