// @vitest-environment node

import { createHash, randomUUID } from "node:crypto"

import type { ClientSession } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { ACCOUNT_PRIMARY_PHONE_PURPOSE } from "@/lib/account/phone-verification/phone"
import { calculatePhoneChallengePurgeAfter } from "@/lib/account/phone-verification/policy"
import {
  createMongoPhoneVerificationAuthority,
  type MongoPhoneVerificationAuthorityDependencies,
} from "@/lib/account/phone-verification/mongo-authority"
import type {
  PhoneCredentialBinding,
  PhoneVerificationChallenge,
  PhoneVerificationEvidence,
} from "@/lib/account/phone-verification/types"
import { phoneDigestInput } from "@/lib/account/phone-verification/phone"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UnsafeCommandIdempotencyProjection } from "@/lib/db/repositories/unsafe-command-idempotency-document"
import type { RequiredTransactionRunner } from "@/lib/db/run-with-transaction"
import { encryptFieldValue } from "@/lib/security/field-encryption"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000501")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000502")
const NOW = new Date("2026-08-21T18:00:00.000Z")
const PHONE = "+966551234567"
const OTHER_PHONE = "+966559876543"

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

const BINDING: PhoneCredentialBinding = Object.freeze({
  type: "WEB_SESSION",
  referenceDigest: digest("web-session-a"),
})
const OTHER_BINDING: PhoneCredentialBinding = Object.freeze({
  type: "WEB_SESSION",
  referenceDigest: digest("web-session-b"),
})

const REPOSITORY_CONTEXT: RepositoryContext = Object.freeze({
  requestId: "request-phone-authority",
  correlationId: "correlation-phone-authority",
  actorUserId: OWNER,
  securityVersion: 7,
})

function challenge(
  overrides: Partial<PhoneVerificationChallenge> = {}
): PhoneVerificationChallenge {
  const expiresAt = new Date(NOW.getTime() + 300_000)
  const value: PhoneVerificationChallenge = {
    challengeId: "00000000-0000-4000-8000-000000000503",
    ownerUserId: OWNER,
    purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
    canonicalPhoneDigest: digest(phoneDigestInput(PHONE)),
    phoneDigestVersion: 1,
    restrictedPhone: encryptFieldValue(PHONE),
    maskedPhone: "+9665****4567",
    channel: "sms",
    credentialBinding: BINDING,
    status: "PENDING",
    createdAt: NOW,
    expiresAt,
    resendAfter: expiresAt,
    attemptCount: 0,
    maxAttempts: 5,
    purgeAfter: calculatePhoneChallengePurgeAfter({ expiresAt }),
    version: 1,
    ...overrides,
  }
  return Object.freeze(value)
}

function evidence(
  overrides: Partial<PhoneVerificationEvidence> = {}
): PhoneVerificationEvidence {
  const value: PhoneVerificationEvidence = {
    evidenceId: "00000000-0000-4000-8000-000000000504",
    challengeId: "00000000-0000-4000-8000-000000000503",
    ownerUserId: OWNER,
    purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
    canonicalPhoneDigest: digest(phoneDigestInput(PHONE)),
    phoneDigestVersion: 1,
    maskedPhone: "+9665****4567",
    source: "authentica",
    credentialBinding: BINDING,
    status: "CURRENT",
    verifiedAt: NOW,
    evidenceVersion: 1,
    version: 1,
    ...overrides,
  }
  return Object.freeze(value)
}

function transactionRunner(): RequiredTransactionRunner {
  return async (context, run) => {
    const candidate = await run({
      ...context,
      session: {
        inTransaction: () => true,
      } as unknown as ClientSession,
      transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    })
    return candidate.ok
      ? Object.freeze({ ok: true as const, value: candidate.value })
      : Object.freeze({
          ok: false as const,
          code: "BUSINESS_OPERATION_REJECTED" as const,
          mayHaveCommitted: false,
          retryBusinessCommand: false as const,
          failure: candidate,
        })
  }
}

function fixture(
  input: Readonly<{
    initialChallenge?: PhoneVerificationChallenge | null
    currentEvidence?: PhoneVerificationEvidence | null
    binding?: PhoneCredentialBinding
  }> = {}
) {
  let storedChallenge =
    input.initialChallenge === undefined ? challenge() : input.initialChallenge
  let currentEvidence = input.currentEvidence ?? null
  let storedReceipt: UnsafeCommandIdempotencyProjection | null = null
  const order: string[] = []

  const users = {
    findByUserId: vi.fn(async (_context, ownerUserId) =>
      ownerUserId === OWNER
        ? repositorySuccess({
            _id: OWNER,
            accountState: "enabled" as const,
            onboardingState: "in_progress" as const,
            defaultLocale: "en" as const,
            securityVersion: 7,
            version: 1,
          })
        : repositorySuccess(null)
    ),
  }
  const challenges = {
    findByOwnerAndId: vi.fn(async (_context, ownerUserId, challengeId) =>
      storedChallenge &&
      storedChallenge.ownerUserId === ownerUserId &&
      storedChallenge.challengeId === challengeId
        ? repositorySuccess(storedChallenge)
        : repositorySuccess(null)
    ),
    findReusableActive: vi.fn(async () => repositorySuccess(null)),
    findActiveForOwnerPurpose: vi.fn(async () =>
      repositorySuccess(storedChallenge)
    ),
    expireActiveForOwnerPurpose: vi.fn(async () =>
      repositorySuccess({ expiredCount: 0 })
    ),
    create: vi.fn(async (_context, value: PhoneVerificationChallenge) => {
      order.push("challenge.create")
      storedChallenge = value
      return repositorySuccess(value)
    }),
    transition: vi.fn(async (_context, transition) => {
      order.push(`challenge.transition.${transition.patch.status}`)
      if (
        !storedChallenge ||
        storedChallenge.version !== transition.expectedVersion ||
        !transition.from.includes(storedChallenge.status) ||
        (transition.verificationAttemptId &&
          transition.verificationAttemptId !==
            storedChallenge.verificationAttemptId)
      ) {
        return repositoryFailure("VERSION_CONFLICT", "transition conflict")
      }
      storedChallenge = Object.freeze({
        ...storedChallenge,
        ...transition.patch,
        attemptCount:
          storedChallenge.attemptCount +
          (transition.incrementAttemptCount ? 1 : 0),
        version: storedChallenge.version + 1,
      })
      return repositorySuccess(storedChallenge)
    }),
    reserveAttempt: vi.fn(async (_context, reservation) => {
      order.push("challenge.reserve")
      if (!storedChallenge || storedChallenge.status !== "PENDING") {
        return repositoryFailure("STATE_CONFLICT", "reservation conflict")
      }
      storedChallenge = Object.freeze({
        ...storedChallenge,
        status: "VERIFYING" as const,
        verificationAttemptId: reservation.verificationAttemptId,
        version: storedChallenge.version + 1,
      })
      return repositorySuccess(storedChallenge)
    }),
  }
  const evidenceRepository = {
    findCurrentByOwnerPurpose: vi.fn(async () =>
      repositorySuccess(currentEvidence)
    ),
    findByOwnerChallenge: vi.fn(async (_context, lookup) =>
      currentEvidence?.challengeId === lookup.challengeId
        ? repositorySuccess(currentEvidence)
        : repositorySuccess(null)
    ),
    supersedeCurrent: vi.fn(async () => {
      order.push("evidence.supersede")
      if (currentEvidence) {
        currentEvidence = Object.freeze({
          ...currentEvidence,
          status: "SUPERSEDED" as const,
          supersededAt: NOW,
          version: currentEvidence.version + 1,
        })
      }
      return repositorySuccess({ supersededCount: currentEvidence ? 1 : 0 })
    }),
    create: vi.fn(async (_context, value: PhoneVerificationEvidence) => {
      order.push("evidence.create")
      currentEvidence = value
      return repositorySuccess(value)
    }),
  }
  const idempotency = {
    findByScope: vi.fn(
      async (_context, actorUserId, operation, keyFingerprint) => {
        const receipt = storedReceipt
        if (!receipt) return repositorySuccess(null)
        return repositorySuccess(
          receipt.actorUserId === actorUserId &&
            receipt.operation === operation &&
            receipt.keyFingerprint === keyFingerprint
            ? receipt
            : null
        )
      }
    ),
    claim: vi.fn(async (_context, claim) => {
      if (storedReceipt?.keyFingerprint === claim.keyFingerprint) {
        return repositorySuccess({ claimed: false, record: storedReceipt })
      }
      storedReceipt = Object.freeze({
        _id: claim.recordId,
        actorUserId: claim.actorUserId,
        operation: claim.operation,
        keyFingerprint: claim.keyFingerprint,
        requestDigest: claim.requestDigest,
        resourceId: claim.resourceId,
        state: "IN_PROGRESS" as const,
        statusCode: null,
        resourceVersion: null,
        createdAt: NOW,
        updatedAt: NOW,
        version: 1,
      })
      return repositorySuccess({ claimed: true, record: storedReceipt })
    }),
    complete: vi.fn(
      async (
        _context,
        recordId,
        expectedVersion,
        resourceVersion,
        statusCode: 200 | 201 = 201
      ) => {
        if (
          !storedReceipt ||
          storedReceipt._id !== recordId ||
          storedReceipt.version !== expectedVersion
        ) {
          return repositoryFailure("VERSION_CONFLICT", "receipt conflict")
        }
        storedReceipt = Object.freeze({
          ...storedReceipt,
          state: "COMPLETED" as const,
          statusCode,
          resourceVersion,
          version: expectedVersion + 1,
        })
        return repositorySuccess(storedReceipt)
      }
    ),
    markTerminal: vi.fn(async (_context, recordId, expectedVersion) => {
      if (
        !storedReceipt ||
        storedReceipt._id !== recordId ||
        storedReceipt.version !== expectedVersion
      ) {
        return repositoryFailure("VERSION_CONFLICT", "receipt conflict")
      }
      storedReceipt = Object.freeze({
        ...storedReceipt,
        state: "FAILED_TERMINAL" as const,
        statusCode: null,
        resourceVersion: null,
        version: expectedVersion + 1,
      })
      return repositorySuccess(storedReceipt)
    }),
    markUncertain: vi.fn(async () =>
      repositoryFailure("UNAVAILABLE", "not used")
    ),
  }
  const audit = {
    append: vi.fn(async (_context, event) => {
      order.push(`audit.${event.actionCode}`)
      return repositorySuccess({ eventId: event.eventId })
    }),
  }

  const dependencies = {
    users,
    challenges,
    evidence: evidenceRepository,
    idempotency,
    audit,
    runTransaction: transactionRunner(),
    credentialBinding: input.binding ?? BINDING,
    decrypt: () => PHONE,
    digest,
    createId: randomUUID,
  } as unknown as MongoPhoneVerificationAuthorityDependencies

  return {
    authority: createMongoPhoneVerificationAuthority(
      REPOSITORY_CONTEXT,
      dependencies
    ),
    users,
    challenges,
    evidenceRepository,
    audit,
    order,
    getChallenge: () => storedChallenge,
    getEvidence: () => currentEvidence,
    getReceipt: () => storedReceipt,
  }
}

describe("Mongo account phone verification authority", () => {
  it("persists a PII-free abuse-limit audit event before returning a rejection", async () => {
    const state = fixture()
    await expect(
      state.authority.recordRateLimitRejected({
        ownerUserId: OWNER,
        operation: "SEND",
        requestId: REPOSITORY_CONTEXT.requestId,
        correlationId: REPOSITORY_CONTEXT.correlationId,
        now: NOW,
      })
    ).resolves.toEqual({ ok: true, value: { recorded: true } })
    expect(state.audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actionCode: "account.phone_verification.send_failed",
        reasonCode: "ABUSE_LIMIT_REJECTED",
        challengeState: null,
      })
    )
  })

  it.each([
    ["SEND", "PROVIDER_DISABLED", "account.phone_verification.send_failed"],
    [
      "VERIFY",
      "PROVIDER_PROTOCOL_ERROR",
      "account.phone_verification.verification_failed",
    ],
  ] as const)(
    "persists a PII-free %s provider preflight failure",
    async (operation, reason, actionCode) => {
      const state = fixture()

      await expect(
        state.authority.recordProviderPreflightFailure({
          ownerUserId: OWNER,
          operation,
          reason,
          requestId: REPOSITORY_CONTEXT.requestId,
          correlationId: REPOSITORY_CONTEXT.correlationId,
          now: NOW,
        })
      ).resolves.toEqual({ ok: true, value: { recorded: true } })
      expect(state.audit.append).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          actionCode,
          reasonCode: reason,
          challengeState: null,
        })
      )
    }
  )

  it("records definitive send configuration failure as cancelled protocol error", async () => {
    const sending = challenge({ status: "DISPATCHING" })
    const state = fixture({ initialChallenge: null })
    await expect(
      state.authority.beginChallenge({
        challenge: sending,
        idempotencyKeyFingerprint: digest("configuration-failure-key"),
        requestDigest: digest("configuration-failure-request"),
        requestId: REPOSITORY_CONTEXT.requestId,
        correlationId: REPOSITORY_CONTEXT.correlationId,
      })
    ).resolves.toMatchObject({ ok: true, value: { created: true } })

    const result = await state.authority.recordSendOutcome({
      ownerUserId: OWNER,
      challengeId: sending.challengeId,
      expectedVersion: sending.version,
      outcome: "CANCELLED",
      reason: "PROVIDER_PROTOCOL_ERROR",
      now: NOW,
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toMatchObject({
      ok: true,
      value: { status: "CANCELLED" },
    })
    expect(state.audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actionCode: "account.phone_verification.send_failed",
        reasonCode: "PROVIDER_PROTOCOL_ERROR",
        challengeState: "CANCELLED",
      })
    )
  })

  it("completes an accepted website SEND receipt with HTTP 200", async () => {
    const sending = challenge({ status: "DISPATCHING" })
    const state = fixture({ initialChallenge: null })
    await expect(
      state.authority.beginChallenge({
        challenge: sending,
        idempotencyKeyFingerprint: digest("accepted-send-key"),
        requestDigest: digest("accepted-send-request"),
        requestId: REPOSITORY_CONTEXT.requestId,
        correlationId: REPOSITORY_CONTEXT.correlationId,
      })
    ).resolves.toMatchObject({ ok: true, value: { created: true } })

    await expect(
      state.authority.recordSendOutcome({
        ownerUserId: OWNER,
        challengeId: sending.challengeId,
        expectedVersion: sending.version,
        outcome: "PENDING",
        reason: "ACCEPTED",
        now: NOW,
        requestId: REPOSITORY_CONTEXT.requestId,
        correlationId: REPOSITORY_CONTEXT.correlationId,
      })
    ).resolves.toMatchObject({
      ok: true,
      value: { status: "PENDING" },
    })
    expect(state.getReceipt()).toMatchObject({
      state: "COMPLETED",
      statusCode: 200,
    })
  })

  it("persists a PII-free not-current audit without challenge identity", async () => {
    const state = fixture()
    await expect(
      state.authority.recordChallengeNotCurrent({
        ownerUserId: OWNER,
        requestId: REPOSITORY_CONTEXT.requestId,
        correlationId: REPOSITORY_CONTEXT.correlationId,
        now: NOW,
      })
    ).resolves.toEqual({ ok: true, value: { recorded: true } })
    const event = state.audit.append.mock.calls[0]?.[1]
    expect(event).toMatchObject({
      actionCode: "account.phone_verification.verification_failed",
      reasonCode: "CHALLENGE_NOT_CURRENT",
      challengeState: null,
    })
    expect(JSON.stringify(event)).not.toMatch(
      /challengeId|canonicalPhone|phoneDigest|credential|otp|providerReference/i
    )
  })

  it("shows an account-owned cooldown across credentials but keeps verify lookup bound", async () => {
    const ownedChallenge = challenge({ credentialBinding: OTHER_BINDING })
    const state = fixture({ initialChallenge: ownedChallenge })

    await expect(
      state.authority.findCurrentChallenge({
        ownerUserId: OWNER,
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        now: NOW,
      })
    ).resolves.toEqual({ ok: true, value: ownedChallenge })
    await expect(
      state.authority.findChallengeForRateLimit({
        ownerUserId: OWNER,
        challengeId: ownedChallenge.challengeId,
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        credentialBinding: BINDING,
      })
    ).resolves.toMatchObject({ ok: false, code: "STATE_CONFLICT" })
  })

  it("binds a fresh cooldown idempotency key to the existing challenge", async () => {
    const active = challenge()
    const state = fixture({ initialChallenge: active })
    const keyFingerprint = digest("cooldown-key")
    const requestDigest = digest("cooldown-request")
    const proposed = challenge({
      challengeId: "00000000-0000-4000-8000-000000000506",
      status: "DISPATCHING",
    })

    await expect(
      state.authority.beginChallenge({
        challenge: proposed,
        idempotencyKeyFingerprint: keyFingerprint,
        requestDigest,
        requestId: REPOSITORY_CONTEXT.requestId,
        correlationId: REPOSITORY_CONTEXT.correlationId,
      })
    ).resolves.toEqual({
      ok: true,
      value: { created: false, challenge: active },
    })
    expect(state.getReceipt()).toMatchObject({
      _id: proposed.challengeId,
      resourceId: active.challengeId,
      requestDigest,
      state: "COMPLETED",
      statusCode: 200,
    })
    await expect(
      state.authority.findSendReplay({
        ownerUserId: OWNER,
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        idempotencyKeyFingerprint: keyFingerprint,
        requestDigest,
        now: NOW,
      })
    ).resolves.toEqual({ ok: true, value: active })
    await expect(
      state.authority.findSendReplay({
        ownerUserId: OWNER,
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        idempotencyKeyFingerprint: keyFingerprint,
        requestDigest: digest("different-request"),
        now: NOW,
      })
    ).resolves.toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
  })

  it("reserves a provider attempt without consuming an invalid-code attempt", async () => {
    const state = fixture()

    const result = await state.authority.reserveVerificationAttempt({
      ownerUserId: OWNER,
      challengeId: state.getChallenge()!.challengeId,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      credentialBinding: BINDING,
      verificationAttemptId: "00000000-0000-4000-8000-000000000505",
      now: NOW,
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toMatchObject({
      ok: true,
      value: { challenge: { status: "VERIFYING", attemptCount: 0 } },
    })
    expect(state.challenges.reserveAttempt).toHaveBeenCalledOnce()
  })

  it("increments atomically for a classified invalid code and locks on the fifth failure", async () => {
    const attemptId = "00000000-0000-4000-8000-000000000505"
    const verifying = challenge({
      status: "VERIFYING",
      verificationAttemptId: attemptId,
      attemptCount: 4,
      version: 2,
    })
    const state = fixture({ initialChallenge: verifying })

    const result = await state.authority.recordVerificationFailure({
      ownerUserId: OWNER,
      challengeId: verifying.challengeId,
      expectedVersion: 2,
      outcome: "INVALID_CODE",
      reason: "INVALID_CODE",
      verificationAttemptId: attemptId,
      now: NOW,
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toMatchObject({
      ok: true,
      value: { status: "ATTEMPTS_EXHAUSTED", attemptCount: 5 },
    })
    expect(state.challenges.transition).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ incrementAttemptCount: true })
    )
  })

  it("increments atomically for an unclassified definitive provider rejection", async () => {
    const attemptId = "00000000-0000-4000-8000-000000000505"
    const verifying = challenge({
      status: "VERIFYING",
      verificationAttemptId: attemptId,
      attemptCount: 1,
      version: 2,
    })
    const state = fixture({ initialChallenge: verifying })

    const result = await state.authority.recordVerificationFailure({
      ownerUserId: OWNER,
      challengeId: verifying.challengeId,
      expectedVersion: 2,
      outcome: "UNCLASSIFIED_REJECTION",
      reason: "VALIDATION_REJECTED",
      verificationAttemptId: attemptId,
      now: NOW,
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toMatchObject({
      ok: true,
      value: { status: "PENDING", attemptCount: 2 },
    })
    expect(state.challenges.transition).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ incrementAttemptCount: true })
    )
    expect(state.audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actionCode: "account.phone_verification.verification_failed",
        reasonCode: "PROVIDER_VALIDATION_REJECTED",
      })
    )
  })

  it("does not consume an attempt for a deterministic provider outage", async () => {
    const attemptId = "00000000-0000-4000-8000-000000000505"
    const verifying = challenge({
      status: "VERIFYING",
      verificationAttemptId: attemptId,
      attemptCount: 3,
      version: 2,
    })
    const state = fixture({ initialChallenge: verifying })

    const result = await state.authority.recordVerificationFailure({
      ownerUserId: OWNER,
      challengeId: verifying.challengeId,
      expectedVersion: 2,
      outcome: "RETRYABLE_PROVIDER_FAILURE",
      reason: "PROVIDER_UNAVAILABLE",
      verificationAttemptId: attemptId,
      now: NOW,
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toMatchObject({
      ok: true,
      value: { status: "PENDING", attemptCount: 3 },
    })
    expect(state.challenges.transition).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ incrementAttemptCount: false })
    )
  })

  it("keeps a challenge pending without consuming an attempt after definitive provider configuration failure", async () => {
    const attemptId = "00000000-0000-4000-8000-000000000505"
    const verifying = challenge({
      status: "VERIFYING",
      verificationAttemptId: attemptId,
      attemptCount: 2,
      version: 2,
    })
    const state = fixture({ initialChallenge: verifying })

    const result = await state.authority.recordVerificationFailure({
      ownerUserId: OWNER,
      challengeId: verifying.challengeId,
      expectedVersion: 2,
      outcome: "PROVIDER_CONFIGURATION_FAILURE",
      reason: "PROVIDER_PROTOCOL_ERROR",
      verificationAttemptId: attemptId,
      now: NOW,
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toMatchObject({
      ok: true,
      value: { status: "PENDING", attemptCount: 2 },
    })
    expect(state.challenges.transition).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ incrementAttemptCount: false })
    )
    expect(state.audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        reasonCode: "PROVIDER_PROTOCOL_ERROR",
        challengeState: "PENDING",
      })
    )
  })

  it("rechecks evidence inside SEND and blocks a concurrent phone replacement", async () => {
    const state = fixture({
      initialChallenge: null,
      currentEvidence: evidence({
        canonicalPhoneDigest: digest(phoneDigestInput(OTHER_PHONE)),
        maskedPhone: "+9665****6543",
      }),
    })
    const inputChallenge = challenge({ status: "DISPATCHING" })

    const result = await state.authority.beginChallenge({
      challenge: inputChallenge,
      idempotencyKeyFingerprint: digest("idempotency-key"),
      requestDigest: digest("request"),
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toEqual({
      ok: false,
      code: "PHONE_CHANGE_REQUIRES_STEP_UP",
    })
    expect(state.challenges.create).not.toHaveBeenCalled()
    expect(state.audit.append).toHaveBeenCalledOnce()
  })

  it("cancels a provider-proved replacement if current evidence changed before completion", async () => {
    const attemptId = "00000000-0000-4000-8000-000000000505"
    const verifying = challenge({
      status: "VERIFYING",
      verificationAttemptId: attemptId,
      version: 2,
    })
    const prior = evidence({
      canonicalPhoneDigest: digest(phoneDigestInput(OTHER_PHONE)),
      maskedPhone: "+9665****6543",
    })
    const state = fixture({
      initialChallenge: verifying,
      currentEvidence: prior,
    })

    const result = await state.authority.completeVerification({
      ownerUserId: OWNER,
      challengeId: verifying.challengeId,
      expectedVersion: 2,
      verificationAttemptId: attemptId,
      verifiedAt: NOW,
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toEqual({
      ok: false,
      code: "PHONE_CHANGE_REQUIRES_STEP_UP",
    })
    expect(state.getChallenge()?.status).toBe("CANCELLED")
    expect(state.getEvidence()).toEqual(prior)
    expect(state.evidenceRepository.supersedeCurrent).not.toHaveBeenCalled()
    expect(state.evidenceRepository.create).not.toHaveBeenCalled()
  })

  it("expires instead of creating account evidence when provider confirmation completes at expiry", async () => {
    const attemptId = "00000000-0000-4000-8000-000000000505"
    const expiresAt = new Date(NOW.getTime() + 300_000)
    const verifying = challenge({
      status: "VERIFYING",
      verificationAttemptId: attemptId,
      expiresAt,
      version: 2,
    })
    const state = fixture({ initialChallenge: verifying })

    await expect(
      state.authority.completeVerification({
        ownerUserId: OWNER,
        challengeId: verifying.challengeId,
        expectedVersion: 2,
        verificationAttemptId: attemptId,
        verifiedAt: expiresAt,
        requestId: REPOSITORY_CONTEXT.requestId,
        correlationId: REPOSITORY_CONTEXT.correlationId,
      })
    ).resolves.toEqual({ ok: false, code: "EXPIRED" })
    expect(state.getChallenge()).toMatchObject({
      status: "EXPIRED",
      terminalAt: expiresAt,
    })
    expect(state.evidenceRepository.supersedeCurrent).not.toHaveBeenCalled()
    expect(state.evidenceRepository.create).not.toHaveBeenCalled()
    expect(state.audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actionCode: "account.phone_verification.verification_failed",
        reasonCode: "CHALLENGE_EXPIRED",
        challengeState: "EXPIRED",
      })
    )
  })

  it("atomically terminalizes the challenge, replaces truth, and appends success audit", async () => {
    const attemptId = "00000000-0000-4000-8000-000000000505"
    const verifying = challenge({
      status: "VERIFYING",
      verificationAttemptId: attemptId,
      version: 2,
    })
    const state = fixture({ initialChallenge: verifying })

    const result = await state.authority.completeVerification({
      ownerUserId: OWNER,
      challengeId: verifying.challengeId,
      expectedVersion: 2,
      verificationAttemptId: attemptId,
      verifiedAt: NOW,
      requestId: REPOSITORY_CONTEXT.requestId,
      correlationId: REPOSITORY_CONTEXT.correlationId,
    })

    expect(result).toMatchObject({
      ok: true,
      value: {
        challenge: { status: "VERIFIED" },
        evidence: {
          status: "CURRENT",
          canonicalPhoneDigest: verifying.canonicalPhoneDigest,
          maskedPhone: verifying.maskedPhone,
        },
      },
    })
    expect(state.order).toEqual([
      "challenge.transition.VERIFIED",
      "evidence.supersede",
      "evidence.create",
      "audit.account.phone_verification.verification_succeeded",
    ])
  })

  it("never reads a foreign owner's challenge", async () => {
    const state = fixture()
    await expect(
      state.authority.findChallengeForRateLimit({
        ownerUserId: OTHER_OWNER,
        challengeId: state.getChallenge()!.challengeId,
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        credentialBinding: BINDING,
      })
    ).resolves.toEqual({ ok: false, code: "NOT_FOUND" })
    expect(state.challenges.findByOwnerAndId).not.toHaveBeenCalled()
  })
})
