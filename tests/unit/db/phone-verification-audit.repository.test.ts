// @vitest-environment node

import {
  MongoServerError,
  type ClientSession,
  type Db,
} from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import type {
  PhoneVerificationAuditEvent,
  PhoneVerificationAuditEventDocument,
} from "@/lib/db/repositories/phone-verification-audit-document"
import { PhoneVerificationAuditRepository } from "@/lib/db/repositories/phone-verification-audit.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

const OWNER_USER_ID = parseInternalUserId(
  "00000000-0000-4000-8000-000000000101"
)
const OTHER_USER_ID = parseInternalUserId(
  "00000000-0000-4000-8000-000000000102"
)
const OCCURRED_AT = new Date("2026-08-21T17:00:00.000Z")

function transactionContext(
  overrides: Partial<TransactionalRepositoryContext> = {}
): TransactionalRepositoryContext {
  return {
    requestId: "request-phone-audit-0001",
    correlationId: "correlation-phone-audit-0001",
    actorUserId: OWNER_USER_ID,
    securityVersion: 1,
    session: {
      inTransaction: vi.fn(() => true),
    } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    ...overrides,
  }
}

function event(
  variant: Pick<
    PhoneVerificationAuditEvent,
    "actionCode" | "reasonCode" | "challengeState"
  >,
  eventId = "00000000-0000-4000-8000-000000000201"
): PhoneVerificationAuditEvent {
  return {
    eventId,
    ownerUserId: OWNER_USER_ID,
    occurredAt: OCCURRED_AT,
    ...variant,
  } as PhoneVerificationAuditEvent
}

function fakeDb(insertOne: ReturnType<typeof vi.fn>): Db {
  return {
    collection: vi.fn(() => ({ insertOne })),
  } as unknown as Db
}

function mongoDuplicate(): MongoServerError {
  const error = new MongoServerError({ message: "duplicate audit event" })
  error.code = 11000
  return error
}

const ALLOWED_VARIANTS = [
  [
    "account.phone_verification.send_succeeded",
    "SEND_CONFIRMED",
    "PENDING",
    "SUCCEEDED",
  ],
  [
    "account.phone_verification.send_failed",
    "ABUSE_LIMIT_REJECTED",
    null,
    "FAILED",
  ],
  [
    "account.phone_verification.send_failed",
    "PROVIDER_DISABLED",
    null,
    "FAILED",
  ],
  [
    "account.phone_verification.send_failed",
    "PROVIDER_PROTOCOL_ERROR",
    null,
    "FAILED",
  ],
  [
    "account.phone_verification.send_failed",
    "PROVIDER_VALIDATION_REJECTED",
    "CANCELLED",
    "FAILED",
  ],
  [
    "account.phone_verification.send_failed",
    "PROVIDER_RATE_LIMITED",
    "CANCELLED",
    "FAILED",
  ],
  [
    "account.phone_verification.send_failed",
    "PROVIDER_UNAVAILABLE",
    "CANCELLED",
    "FAILED",
  ],
  [
    "account.phone_verification.send_failed",
    "PROVIDER_PROTOCOL_ERROR",
    "CANCELLED",
    "FAILED",
  ],
  [
    "account.phone_verification.send_failed",
    "PROVIDER_RESULT_AMBIGUOUS",
    "DELIVERY_UNCERTAIN",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_succeeded",
    "VERIFICATION_CONFIRMED",
    "VERIFIED",
    "SUCCEEDED",
  ],
  [
    "account.phone_verification.verification_failed",
    "ABUSE_LIMIT_REJECTED",
    null,
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "CHALLENGE_NOT_CURRENT",
    null,
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "PROVIDER_DISABLED",
    null,
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "PROVIDER_PROTOCOL_ERROR",
    null,
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "CHALLENGE_EXPIRED",
    "EXPIRED",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "INVALID_CODE",
    "PENDING",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "PROVIDER_VALIDATION_REJECTED",
    "PENDING",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "PROVIDER_UNAVAILABLE",
    "PENDING",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "PROVIDER_PROTOCOL_ERROR",
    "PENDING",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "PROVIDER_RATE_LIMITED",
    "PENDING",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "PROVIDER_PROTOCOL_ERROR",
    "VERIFICATION_UNCERTAIN",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_failed",
    "PROVIDER_RESULT_AMBIGUOUS",
    "VERIFICATION_UNCERTAIN",
    "FAILED",
  ],
  [
    "account.phone_verification.verification_locked",
    "MAX_ATTEMPTS_REACHED",
    "ATTEMPTS_EXHAUSTED",
    "LOCKED",
  ],
  [
    "account.phone_verification.change_blocked_step_up_required",
    "STEP_UP_REQUIRED",
    null,
    "BLOCKED",
  ],
] as const

describe("phone verification immutable audit repository", () => {
  it.each(ALLOWED_VARIANTS)(
    "appends the closed %s / %s variant",
    async (actionCode, reasonCode, challengeState, resultCode) => {
      const insertOne = vi.fn(async (...args: unknown[]) => {
        void args
        return { acknowledged: true }
      })
      const repository = new PhoneVerificationAuditRepository({
        db: fakeDb(insertOne),
      })
      const sequence = ALLOWED_VARIANTS.findIndex(
        (candidate) => candidate[0] === actionCode && candidate[1] === reasonCode
      )
      const eventId = `00000000-0000-4000-8000-${String(sequence + 300).padStart(12, "0")}`

      await expect(
        repository.append(
          transactionContext(),
          event(
            { actionCode, reasonCode, challengeState } as Pick<
              PhoneVerificationAuditEvent,
              "actionCode" | "reasonCode" | "challengeState"
            >,
            eventId
          )
        )
      ).resolves.toEqual({ ok: true, value: { eventId } })

      const [document, options] = insertOne.mock.calls[0] as unknown as [
        PhoneVerificationAuditEventDocument,
        { session: ClientSession },
      ]
      expect(document).toMatchObject({
        _id: eventId,
        targetType: "account_phone_verification",
        targetId: OWNER_USER_ID,
        actorType: "user",
        actorId: OWNER_USER_ID,
        ownerUserId: OWNER_USER_ID,
        actionCode,
        resultCode,
        reasonCode,
        metadata: {
          purpose: "ACCOUNT_PRIMARY_PHONE",
          challengeState,
        },
        purgeAfter: null,
      })
      expect(document.sourceEventDigest).toMatch(/^[0-9a-f]{64}$/)
      expect(options.session.inTransaction()).toBe(true)
    }
  )

  it("persists only the fixed PII-free metadata schema", async () => {
    const insertOne = vi.fn(async (...args: unknown[]) => {
      void args
      return { acknowledged: true }
    })
    const repository = new PhoneVerificationAuditRepository({
      db: fakeDb(insertOne),
    })
    await repository.append(
      transactionContext(),
      event({
        actionCode: "account.phone_verification.verification_succeeded",
        reasonCode: "VERIFICATION_CONFIRMED",
        challengeState: "VERIFIED",
      })
    )

    const document = insertOne.mock.calls[0]?.[0] as Record<string, unknown>
    expect(Object.keys(document.metadata as object).sort()).toEqual([
      "challengeState",
      "purpose",
    ])
    const serialized = JSON.stringify(document)
    for (const prohibitedMaterial of [
      "+966512345678",
      "938201",
      "otp-hash-sentinel",
      "phone-digest-sentinel",
      "provider-reference-sentinel",
      "provider-response-sentinel",
      "authorization-sentinel",
      "secret-sentinel",
      "rate-key-sentinel",
    ]) {
      expect(serialized).not.toContain(prohibitedMaterial)
    }
  })

  it.each([
    "phone",
    "canonicalPhone",
    "maskedPhone",
    "otp",
    "code",
    "otpHash",
    "phoneDigest",
    "providerReference",
    "providerResponse",
    "authorization",
    "secret",
    "rateLimitKey",
    "metadata",
  ])("rejects the unexpected potentially sensitive %s field", async (key) => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new PhoneVerificationAuditRepository({
      db: fakeDb(insertOne),
    })
    const unsafeEvent = {
      ...event({
        actionCode: "account.phone_verification.send_succeeded",
        reasonCode: "SEND_CONFIRMED",
        challengeState: "PENDING",
      }),
      [key]: "must-never-persist",
    }

    await expect(
      repository.append(
        transactionContext(),
        unsafeEvent as unknown as PhoneVerificationAuditEvent
      )
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("rejects mismatched action, reason, and state combinations", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new PhoneVerificationAuditRepository({
      db: fakeDb(insertOne),
    })
    const mismatched = event({
      actionCode: "account.phone_verification.send_succeeded",
      reasonCode: "INVALID_CODE",
      challengeState: "PENDING",
    } as unknown as Pick<
      PhoneVerificationAuditEvent,
      "actionCode" | "reasonCode" | "challengeState"
    >)

    await expect(
      repository.append(transactionContext(), mismatched)
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("rejects cross-owner actors and context values that resemble numeric PII", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new PhoneVerificationAuditRepository({
      db: fakeDb(insertOne),
    })
    const safeEvent = event({
      actionCode:
        "account.phone_verification.change_blocked_step_up_required",
      reasonCode: "STEP_UP_REQUIRED",
      challengeState: null,
    })

    for (const context of [
      transactionContext({ actorUserId: OTHER_USER_ID }),
      transactionContext({ requestId: "966512345678" }),
      transactionContext({ correlationId: "93820100" }),
    ]) {
      await expect(
        repository.append(context, safeEvent)
      ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    }
    expect(insertOne).not.toHaveBeenCalled()
  })

  it.each([
    ["normal UUIDv4", "9f7c2a10-4d88-4f5b-9c33-0d4c2f6e8a11"],
    ["numeric-only UUIDv4", "01234567-0123-4012-8012-012345678901"],
  ] as const)("accepts a %s context value", async (_label, requestId) => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new PhoneVerificationAuditRepository({
      db: fakeDb(insertOne),
    })

    await expect(
      repository.append(
        transactionContext({
          requestId,
          correlationId: requestId,
        }),
        event({
          actionCode:
            "account.phone_verification.change_blocked_step_up_required",
          reasonCode: "STEP_UP_REQUIRED",
          challengeState: null,
        })
      )
    ).resolves.toMatchObject({ ok: true })
    expect(insertOne).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["malformed UUID", "01234567-0123-4012-7012-012345678901"],
    ["unsafe arbitrary numeric-only context", "12345678"],
    ["oversized context", "a".repeat(129)],
  ] as const)("rejects a %s value", async (_label, requestId) => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new PhoneVerificationAuditRepository({
      db: fakeDb(insertOne),
    })

    await expect(
      repository.append(
        transactionContext({ requestId }),
        event({
          actionCode:
            "account.phone_verification.change_blocked_step_up_required",
          reasonCode: "STEP_UP_REQUIRED",
          challengeState: null,
        })
      )
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("requires a validated active transaction even for a step-up denial", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new PhoneVerificationAuditRepository({
      db: fakeDb(insertOne),
    })
    const context = transactionContext({
      session: {
        inTransaction: vi.fn(() => false),
      } as unknown as ClientSession,
    })

    await expect(
      repository.append(
        context,
        event({
          actionCode:
            "account.phone_verification.change_blocked_step_up_required",
          reasonCode: "STEP_UP_REQUIRED",
          challengeState: null,
        })
      )
    ).rejects.toThrow("A MongoDB transaction session is required")
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("classifies unacknowledged, duplicate, and unavailable inserts", async () => {
    for (const [insert, code] of [
      [async () => ({ acknowledged: false }), "UNCERTAIN_WRITE"],
      [
        async () => {
          throw mongoDuplicate()
        },
        "STATE_CONFLICT",
      ],
      [
        async () => {
          throw new Error("bounded audit dependency failure")
        },
        "UNAVAILABLE",
      ],
    ] as const) {
      const repository = new PhoneVerificationAuditRepository({
        db: fakeDb(vi.fn(insert)),
      })
      await expect(
        repository.append(
          transactionContext(),
          event({
            actionCode: "account.phone_verification.send_failed",
            reasonCode: "PROVIDER_DISABLED",
            challengeState: null,
          })
        )
      ).resolves.toMatchObject({ ok: false, code })
    }
  })

  it("exposes no update or delete operation", () => {
    expect(
      Object.getOwnPropertyNames(PhoneVerificationAuditRepository.prototype)
    ).toEqual(["constructor", "append"])
  })
})
