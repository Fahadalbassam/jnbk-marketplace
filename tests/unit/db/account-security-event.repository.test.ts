// @vitest-environment node

import {
  MongoServerError,
  type ClientSession,
  type Db,
} from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { createStepUpSecurityEventRequest } from "@/lib/auth/account-security-events"
import {
  ACCOUNT_SECURITY_EVENT_COLLECTION,
  validateAccountSecurityEventDocument,
} from "@/lib/db/repositories/account-security-event-document"
import { settlementBeneficiarySecurityEventDigest } from "@/lib/db/repositories/settlement-beneficiary-notification-document"
import { AccountSecurityEventRepository } from "@/lib/db/repositories/account-security-event.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"
import { STEP_UP_CHALLENGE_ACTION_FAMILY } from "@/lib/security/step-up/challenge"

const OCCURRED_AT = new Date("2026-08-26T12:00:00.000Z")
const ACTOR_USER_ID = "00000000-0000-4000-8000-000000000901"
const ACTOR_INTERNAL_USER_ID = parseInternalUserId(ACTOR_USER_ID)

function transactionContext(
  overrides: Partial<TransactionalRepositoryContext> = {}
): TransactionalRepositoryContext {
  return {
    requestId: "request-security-event-0001",
    correlationId: "correlation-security-event-0001",
    actorUserId: ACTOR_INTERNAL_USER_ID,
    securityVersion: 1,
    session: {
      inTransaction: vi.fn(() => true),
    } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    ...overrides,
  }
}

function validRequest() {
  return createStepUpSecurityEventRequest({
    eventType: "step_up_started",
    correlationId: "correlation-security-event-0001",
    requestId: "request-security-event-0001",
    actorUserId: ACTOR_USER_ID,
    actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
    reasonCode: "OK",
    occurredAt: OCCURRED_AT,
  })
}

function fakeDb(insertOne: ReturnType<typeof vi.fn>): Db {
  return {
    collection: vi.fn((name: string) => {
      expect(name).toBe(ACCOUNT_SECURITY_EVENT_COLLECTION)
      return { insertOne }
    }),
  } as unknown as Db
}

describe("account security event repository", () => {
  it("appends only immutable step-up events", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true, insertedId: "x" }))
    const repository = new AccountSecurityEventRepository({
      db: fakeDb(insertOne),
    })
    const ctx = transactionContext()

    const result = await repository.appendStepUpEvent(ctx, validRequest())

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(validateAccountSecurityEventDocument(result.value)).toBe(true)
      expect(result.value.eventType).toBe("step_up_started")
      expect(result.value.userId).toBe(ACTOR_USER_ID)
      expect(result.value.actionFamily).toBe(STEP_UP_CHALLENGE_ACTION_FAMILY)
      expect(result.value).not.toHaveProperty("purgeAfter")
    }
    expect(insertOne).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "step_up_started",
        userId: ACTOR_USER_ID,
        reasonCode: "OK",
      }),
      { session: ctx.session }
    )
    expect(repository).not.toHaveProperty("update")
    expect(repository).not.toHaveProperty("delete")
  })

  it("forwards ClientSession to insertOne", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true, insertedId: "x" }))
    const repository = new AccountSecurityEventRepository({
      db: fakeDb(insertOne),
    })
    const session = { inTransaction: vi.fn(() => true) } as unknown as ClientSession
    const ctx = transactionContext({ session })

    await repository.appendStepUpEvent(ctx, validRequest())

    expect(insertOne).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ session: ctx.session })
    )
  })

  it.each([
    "token",
    "jti",
    "handle",
    "email",
    "phone",
    "iban",
    "claims",
    "challengeHandle",
    "rawSessionRef",
    "webSessionRef",
  ] as const)("rejects sensitive field %s on the request object", async (field) => {
    const insertOne = vi.fn()
    const repository = new AccountSecurityEventRepository({
      db: fakeDb(insertOne),
    })
    const request = {
      ...validRequest(),
      [field]: "must-not-persist",
    }

    const result = await repository.appendStepUpEvent(
      transactionContext(),
      request as never
    )

    expect(result).toEqual({
      ok: false,
      code: "VALIDATION_FAILED",
      message: "Account security event contains sensitive field",
    })
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("rejects replay-denied and actor-less event types", async () => {
    const insertOne = vi.fn()
    const repository = new AccountSecurityEventRepository({
      db: fakeDb(insertOne),
    })

    const replayDenied = await repository.appendStepUpEvent(
      transactionContext(),
      createStepUpSecurityEventRequest({
        eventType: "step_up_replay_denied",
        correlationId: "corr",
        requestId: "req",
        actorUserId: ACTOR_USER_ID,
        actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
        reasonCode: "REPLAY",
        occurredAt: OCCURRED_AT,
      })
    )
    const missingActor = await repository.appendStepUpEvent(
      transactionContext(),
      createStepUpSecurityEventRequest({
        eventType: "step_up_failed",
        correlationId: "corr",
        requestId: "req",
        actionFamily: STEP_UP_CHALLENGE_ACTION_FAMILY,
        reasonCode: "FAILED",
        occurredAt: OCCURRED_AT,
      })
    )

    expect(replayDenied).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
      message: "Account security event type invalid",
    })
    expect(missingActor).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
      message: "Account security event type invalid",
    })
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("rethrows transaction control errors while in a transaction", async () => {
    const controlError = Object.assign(new Error("txn aborted"), {
      hasErrorLabel: (label: string) => label === "TransientTransactionError",
    })
    const insertOne = vi.fn(async () => {
      throw controlError
    })
    const repository = new AccountSecurityEventRepository({
      db: fakeDb(insertOne),
    })
    const session = { inTransaction: vi.fn(() => true) } as unknown as ClientSession

    await expect(
      repository.appendStepUpEvent(transactionContext({ session }), validRequest())
    ).rejects.toBe(controlError)
  })

  it("returns unavailable outside a transaction on insert failure", async () => {
    const insertOne = vi.fn(async () => {
      throw new MongoServerError({ message: "insert failed" })
    })
    const repository = new AccountSecurityEventRepository({
      db: fakeDb(insertOne),
    })
    const session = { inTransaction: vi.fn(() => false) } as unknown as ClientSession

    const result = await repository.appendStepUpEvent(
      transactionContext({ session }),
      validRequest()
    )

    expect(result).toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: "Account security event append unavailable",
    })
  })

  it("rejects unbounded identifiers and invalid dates before persistence", async () => {
    const insertOne = vi.fn()
    const repository = new AccountSecurityEventRepository({
      db: fakeDb(insertOne),
    })

    const oversized = await repository.appendStepUpEvent(
      transactionContext(),
      createStepUpSecurityEventRequest({
        ...validRequest(),
        requestId: "r".repeat(129),
      })
    )
    const invalidActor = await repository.appendStepUpEvent(
      transactionContext(),
      createStepUpSecurityEventRequest({
        ...validRequest(),
        actorUserId: "not-an-internal-user-id",
      })
    )
    const invalidDate = await repository.appendStepUpEvent(
      transactionContext(),
      createStepUpSecurityEventRequest({
        ...validRequest(),
        occurredAt: new Date(Number.NaN),
      })
    )

    expect(oversized).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(invalidActor).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(invalidDate).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("appends settlement beneficiary added events without sensitive fields", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true, insertedId: "x" }))
    const repository = new AccountSecurityEventRepository({
      db: fakeDb(insertOne),
    })
    const ctx = transactionContext()
    const beneficiaryId = "00000000-0000-4000-8000-000000000101"

    const result = await repository.appendSettlementBeneficiaryAdded(ctx, {
      eventId: "00000000-0000-4000-8000-000000000102",
      eventType: "settlement_beneficiary_added",
      userId: ACTOR_USER_ID,
      identityLinkId: "identity-link-id",
      beneficiaryId,
      actionFamily: "settlement_beneficiary_write",
      reasonCode: "OWNER_ATTESTED_STRUCTURAL_V1",
      requestId: "request-security-event-0001",
      correlationId: "correlation-security-event-0001",
      sourceSystem: "jnbk_settlement_beneficiary",
      sourceEventDigest: settlementBeneficiarySecurityEventDigest({
        ownerUserId: ACTOR_INTERNAL_USER_ID,
        beneficiaryId,
      }),
      occurredAt: OCCURRED_AT,
      retentionPolicyVersion: "settlement-beneficiary-security-v1",
      purgeAfter: new Date("2026-11-25T12:00:00.000Z"),
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.eventType).toBe("settlement_beneficiary_added")
      expect(result.value.beneficiaryId).toBe(beneficiaryId)
      expect(result.value).not.toHaveProperty("iban")
      expect(result.value).not.toHaveProperty("beneficiaryName")
    }
    expect(insertOne).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "settlement_beneficiary_added",
        beneficiaryId,
        actionFamily: "settlement_beneficiary_write",
      }),
      { session: ctx.session }
    )
  })
})
