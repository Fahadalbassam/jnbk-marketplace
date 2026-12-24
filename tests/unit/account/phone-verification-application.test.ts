import { createHash, randomUUID } from "node:crypto"

import { describe, expect, it, vi } from "vitest"

import {
  ACCOUNT_PRIMARY_PHONE_PURPOSE,
  PHONE_EVIDENCE_VERSION,
  PHONE_CHALLENGE_TTL_MS,
  createAuthenticaPhoneOtpProvider,
  createFakePhoneOtpProvider,
  loadAccountPhoneVerificationStatus,
  startPhoneVerification,
  verifyPhoneVerification,
  type PhoneVerificationApplicationDependencies,
  type PhoneVerificationAuthority,
  type PhoneVerificationChallenge,
  type PhoneVerificationEvidence,
} from "@/lib/account/phone-verification"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { AuthenticaConfig } from "@/lib/config/authentica-schema"
import {
  decryptFieldValue,
  encryptFieldValue,
} from "@/lib/security/field-encryption"

const OWNER_A = parseInternalUserId("00000000-0000-4000-8000-000000000001")
const OWNER_B = parseInternalUserId("00000000-0000-4000-8000-000000000002")
const NOW = new Date("2026-08-13T12:00:00.000Z")

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

function createAuthority(): PhoneVerificationAuthority & {
  challenges: Map<string, PhoneVerificationChallenge>
  evidence: Map<string, PhoneVerificationEvidence>
  events: unknown[]
} {
  const challenges = new Map<string, PhoneVerificationChallenge>()
  const evidence = new Map<string, PhoneVerificationEvidence>()
  const events: unknown[] = []
  const sendReceipts = new Map<
    string,
    Readonly<{ requestDigest: string; challengeId: string }>
  >()

  return {
    challenges,
    evidence,
    events,
    async findCurrentEvidence(input) {
      return {
        ok: true,
        value:
          [...evidence.values()].find(
            (item) =>
              item.ownerUserId === input.ownerUserId &&
              item.purpose === input.purpose &&
              item.status === "CURRENT"
          ) ?? null,
      }
    },
    async findSendReplay(input) {
      const receipt = sendReceipts.get(input.idempotencyKeyFingerprint)
      if (!receipt) return { ok: true, value: null }
      if (receipt.requestDigest !== input.requestDigest) {
        return { ok: false, code: "IDEMPOTENCY_CONFLICT" }
      }
      const replay = challenges.get(receipt.challengeId)
      return replay &&
        replay.ownerUserId === input.ownerUserId &&
        replay.purpose === input.purpose &&
        [
          "DISPATCHING",
          "PENDING",
          "VERIFYING",
          "DELIVERY_UNCERTAIN",
          "VERIFICATION_UNCERTAIN",
        ].includes(replay.status) &&
        replay.expiresAt.getTime() > input.now.getTime()
        ? { ok: true, value: replay }
        : { ok: false, code: "IDEMPOTENCY_CONFLICT" }
    },
    async findChallengeForRateLimit(input) {
      const challenge = challenges.get(input.challengeId)
      if (
        !challenge ||
        challenge.ownerUserId !== input.ownerUserId ||
        challenge.purpose !== input.purpose ||
        challenge.credentialBinding.type !== input.credentialBinding.type ||
        challenge.credentialBinding.referenceDigest !==
          input.credentialBinding.referenceDigest
      ) {
        return { ok: false, code: "NOT_FOUND" }
      }
      return {
        ok: true,
        value: {
          canonicalPhoneDigest: challenge.canonicalPhoneDigest,
          status: challenge.status,
        },
      }
    },
    async findCurrentChallenge(input) {
      return {
        ok: true,
        value:
          [...challenges.values()].find(
            (item) =>
              item.ownerUserId === input.ownerUserId &&
              item.purpose === input.purpose &&
              [
                "DISPATCHING",
                "PENDING",
                "VERIFYING",
                "DELIVERY_UNCERTAIN",
                "VERIFICATION_UNCERTAIN",
              ].includes(item.status) &&
              item.expiresAt.getTime() > input.now.getTime()
          ) ?? null,
      }
    },
    async findVerifiedReplay(input) {
      const challenge = challenges.get(input.challengeId)
      if (
        !challenge ||
        challenge.ownerUserId !== input.ownerUserId ||
        challenge.purpose !== input.purpose ||
        challenge.status !== "VERIFIED" ||
        challenge.credentialBinding.type !== input.credentialBinding.type ||
        challenge.credentialBinding.referenceDigest !==
          input.credentialBinding.referenceDigest
      ) {
        return { ok: true, value: null }
      }
      return {
        ok: true,
        value:
          [...evidence.values()].find(
            (item) =>
              item.ownerUserId === input.ownerUserId &&
              item.challengeId === input.challengeId &&
              item.status === "CURRENT"
          ) ?? null,
      }
    },
    async recordPhoneChangeBlocked(input) {
      events.push({
        eventType: "phone_change_blocked_step_up_required",
        requestId: input.requestId,
        correlationId: input.correlationId,
      })
      return { ok: true, value: { recorded: true as const } }
    },
    async recordRateLimitRejected(input) {
      events.push({
        eventType: "phone_verification_rate_limited",
        operation: input.operation,
        requestId: input.requestId,
        correlationId: input.correlationId,
      })
      return { ok: true, value: { recorded: true as const } }
    },
    async recordProviderPreflightFailure(input) {
      events.push({
        eventType: "phone_verification_provider_preflight_failed",
        operation: input.operation,
        reason: input.reason,
        requestId: input.requestId,
        correlationId: input.correlationId,
      })
      return { ok: true, value: { recorded: true as const } }
    },
    async recordChallengeNotCurrent(input) {
      events.push({
        eventType: "phone_verification_challenge_not_current",
        requestId: input.requestId,
        correlationId: input.correlationId,
      })
      return { ok: true, value: { recorded: true as const } }
    },
    async beginChallenge(input) {
      for (const [id, item] of challenges) {
        if (
          item.ownerUserId === input.challenge.ownerUserId &&
          item.purpose === input.challenge.purpose &&
          [
            "DISPATCHING",
            "PENDING",
            "VERIFYING",
            "DELIVERY_UNCERTAIN",
            "VERIFICATION_UNCERTAIN",
          ].includes(item.status) &&
          item.expiresAt.getTime() <= input.challenge.createdAt.getTime()
        ) {
          challenges.set(
            id,
            Object.freeze({
              ...item,
              status: "EXPIRED" as const,
              version: item.version + 1,
            })
          )
        }
      }
      const active = [...challenges.values()].find(
        (item) =>
          item.ownerUserId === input.challenge.ownerUserId &&
          item.purpose === input.challenge.purpose &&
          [
            "DISPATCHING",
            "PENDING",
            "VERIFYING",
            "DELIVERY_UNCERTAIN",
            "VERIFICATION_UNCERTAIN",
          ].includes(item.status) &&
          item.expiresAt.getTime() > input.challenge.createdAt.getTime()
      )
      const activeForPhone = [...challenges.values()].find(
        (item) =>
          item.canonicalPhoneDigest ===
            input.challenge.canonicalPhoneDigest &&
          item.purpose === input.challenge.purpose &&
          [
            "DISPATCHING",
            "PENDING",
            "VERIFYING",
            "DELIVERY_UNCERTAIN",
            "VERIFICATION_UNCERTAIN",
          ].includes(item.status) &&
          item.expiresAt.getTime() > input.challenge.createdAt.getTime()
      )
      const sameTargetAndBinding =
        active &&
        active.canonicalPhoneDigest === input.challenge.canonicalPhoneDigest &&
        active.credentialBinding.type === input.challenge.credentialBinding.type &&
        active.credentialBinding.referenceDigest ===
           input.challenge.credentialBinding.referenceDigest
      const priorReceipt = sendReceipts.get(input.idempotencyKeyFingerprint)
      if (priorReceipt) {
        if (priorReceipt.requestDigest !== input.requestDigest) {
          return { ok: false, code: "IDEMPOTENCY_CONFLICT" }
        }
        const replay = challenges.get(priorReceipt.challengeId)
        return replay
          ? { ok: true, value: { created: false, challenge: replay } }
          : { ok: false, code: "IDEMPOTENCY_CONFLICT" }
      }
      if (
        sameTargetAndBinding
      ) {
        sendReceipts.set(input.idempotencyKeyFingerprint, {
          requestDigest: input.requestDigest,
          challengeId: active.challengeId,
        })
        return { ok: true, value: { created: false, challenge: active } }
      }
      if (active) {
        sendReceipts.set(input.idempotencyKeyFingerprint, {
          requestDigest: input.requestDigest,
          challengeId: active.challengeId,
        })
        return { ok: true, value: { created: false, challenge: active } }
      }
      if (activeForPhone) return { ok: false, code: "STATE_CONFLICT" }
      sendReceipts.set(input.idempotencyKeyFingerprint, {
        requestDigest: input.requestDigest,
        challengeId: input.challenge.challengeId,
      })
      challenges.set(input.challenge.challengeId, input.challenge)
      return {
        ok: true,
        value: { created: true, challenge: input.challenge },
      }
    },
    async recordSendOutcome(input) {
      const challenge = challenges.get(input.challengeId)
      if (
        !challenge ||
        challenge.ownerUserId !== input.ownerUserId ||
        challenge.version !== input.expectedVersion ||
        challenge.status !== "DISPATCHING"
      ) {
        return { ok: false, code: "STATE_CONFLICT" }
      }
      const updated = Object.freeze({
        ...challenge,
        status: input.outcome,
        providerReferenceDigest: input.providerReferenceDigest,
        version: challenge.version + 1,
      })
      challenges.set(challenge.challengeId, updated)
      events.push({
        eventType:
          input.outcome === "PENDING"
            ? "phone_verification_started"
            : "phone_verification_failed",
        challengeId: input.challengeId,
        requestId: input.requestId,
        correlationId: input.correlationId,
      })
      return { ok: true, value: updated }
    },
    async reserveVerificationAttempt(input) {
      const challenge = challenges.get(input.challengeId)
      if (
        !challenge ||
        challenge.ownerUserId !== input.ownerUserId ||
        challenge.purpose !== input.purpose ||
        challenge.credentialBinding.type !== input.credentialBinding.type ||
        challenge.credentialBinding.referenceDigest !==
          input.credentialBinding.referenceDigest ||
        challenge.status !== "PENDING"
      ) {
        return { ok: false, code: "NOT_FOUND" }
      }
      if (challenge.expiresAt.getTime() <= input.now.getTime()) {
        challenges.set(
          challenge.challengeId,
          Object.freeze({
            ...challenge,
            status: "EXPIRED" as const,
            version: challenge.version + 1,
          })
        )
        events.push({
          eventType: "phone_verification_expired",
          challengeId: input.challengeId,
          requestId: input.requestId,
          correlationId: input.correlationId,
        })
        return { ok: false, code: "EXPIRED" }
      }
      if (challenge.attemptCount >= challenge.maxAttempts) {
        return { ok: false, code: "ATTEMPTS_EXHAUSTED" }
      }
      const updated = Object.freeze({
        ...challenge,
        status: "VERIFYING" as const,
        verificationAttemptId: input.verificationAttemptId,
        version: challenge.version + 1,
      })
      challenges.set(challenge.challengeId, updated)
      return {
        ok: true,
        value: {
          challenge: updated,
          canonicalPhone: decryptFieldValue(challenge.restrictedPhone),
        },
      }
    },
    async recordVerificationFailure(input) {
      const challenge = challenges.get(input.challengeId)
      if (
        !challenge ||
        challenge.ownerUserId !== input.ownerUserId ||
        challenge.version !== input.expectedVersion ||
        challenge.status !== "VERIFYING" ||
        challenge.verificationAttemptId !== input.verificationAttemptId
      ) {
        return { ok: false, code: "STATE_CONFLICT" }
      }
      const attemptCount =
        input.outcome === "INVALID_CODE" ||
        input.outcome === "UNCLASSIFIED_REJECTION"
          ? challenge.attemptCount + 1
          : challenge.attemptCount
      const status =
        input.outcome === "VERIFICATION_UNCERTAIN"
          ? "VERIFICATION_UNCERTAIN"
          : input.outcome === "EXPIRED"
            ? "EXPIRED"
          : attemptCount >= challenge.maxAttempts
            ? "ATTEMPTS_EXHAUSTED"
            : "PENDING"
      const updated = Object.freeze({
        ...challenge,
        status,
        attemptCount,
        version: challenge.version + 1,
      })
      challenges.set(challenge.challengeId, updated)
      events.push({
        eventType:
          status === "ATTEMPTS_EXHAUSTED"
            ? "phone_verification_attempts_exhausted"
            : "phone_verification_failed",
        challengeId: input.challengeId,
        requestId: input.requestId,
        correlationId: input.correlationId,
      })
      return { ok: true, value: updated }
    },
    async completeVerification(input) {
      const challenge = challenges.get(input.challengeId)
      if (
        !challenge ||
        challenge.ownerUserId !== input.ownerUserId ||
        challenge.version !== input.expectedVersion ||
        challenge.status !== "VERIFYING" ||
        challenge.verificationAttemptId !== input.verificationAttemptId
      ) {
        return { ok: false, code: "STATE_CONFLICT" }
      }
      if (input.verifiedAt.getTime() >= challenge.expiresAt.getTime()) {
        challenges.set(
          challenge.challengeId,
          Object.freeze({
            ...challenge,
            status: "EXPIRED" as const,
            terminalAt: challenge.expiresAt,
            version: challenge.version + 1,
          })
        )
        return { ok: false, code: "EXPIRED" }
      }
      for (const [id, item] of evidence) {
        if (
          item.ownerUserId === input.ownerUserId &&
          item.purpose === challenge.purpose &&
          item.status === "CURRENT"
        ) {
          evidence.set(
            id,
            Object.freeze({
              ...item,
              status: "SUPERSEDED" as const,
              supersededAt: input.verifiedAt,
              version: item.version + 1,
            })
          )
        }
      }
      const completed = Object.freeze({
        ...challenge,
        status: "VERIFIED" as const,
        consumedAt: input.verifiedAt,
        providerReferenceDigest: input.providerReferenceDigest,
        version: challenge.version + 1,
      })
      const proof: PhoneVerificationEvidence = Object.freeze({
        evidenceId: randomUUID(),
        challengeId: challenge.challengeId,
        ownerUserId: challenge.ownerUserId,
        purpose: challenge.purpose,
        canonicalPhoneDigest: challenge.canonicalPhoneDigest,
        phoneDigestVersion: challenge.phoneDigestVersion,
        maskedPhone: challenge.maskedPhone,
        source: "authentica",
        credentialBinding: challenge.credentialBinding,
        status: "CURRENT",
        verifiedAt: input.verifiedAt,
        providerReferenceDigest: input.providerReferenceDigest,
        evidenceVersion: PHONE_EVIDENCE_VERSION,
        version: 1,
      })
      challenges.set(challenge.challengeId, completed)
      evidence.set(proof.evidenceId, proof)
      events.push({
        eventType: "phone_verification_succeeded",
        challengeId: input.challengeId,
        requestId: input.requestId,
        correlationId: input.correlationId,
      })
      return { ok: true, value: { challenge: completed, evidence: proof } }
    },
  }
}

function context(ownerUserId = OWNER_A, now = NOW) {
  return Object.freeze({
    ownerUserId,
    requestId: "req-phone-test",
    correlationId: "corr-phone-test",
    networkDigest: digest("network"),
    credentialBinding: {
      type: "WEB_SESSION" as const,
      referenceDigest: digest(`session:${ownerUserId}`),
    },
    idempotencyKeyFingerprint: digest(
      `send-key:${ownerUserId}:${now.toISOString()}`
    ),
    now,
  })
}

function disabledTestProvider(): ReturnType<typeof createFakePhoneOtpProvider> {
  const provider = createAuthenticaPhoneOtpProvider({ enabled: false })
  return Object.freeze({
    ...provider,
    calls: { send: [], verify: [] },
  }) as ReturnType<typeof createFakePhoneOtpProvider>
}

function misconfiguredTestProvider(): ReturnType<
  typeof createFakePhoneOtpProvider
> {
  const provider = createAuthenticaPhoneOtpProvider({
    enabled: true,
    apiBaseUrl: "https://api.authentica.sa",
    apiKey: "invalid\nkey",
  } as unknown as AuthenticaConfig)
  return Object.freeze({
    ...provider,
    calls: { send: [], verify: [] },
  }) as ReturnType<typeof createFakePhoneOtpProvider>
}

function dependencies(input: {
  authority?: ReturnType<typeof createAuthority>
  provider?: ReturnType<typeof createFakePhoneOtpProvider>
  limit?: "allowed" | "limited" | "unavailable"
  now?: () => Date
} = {}) {
  const authority = input.authority ?? createAuthority()
  const provider = input.provider ?? createFakePhoneOtpProvider()
  const limiterCheck = vi.fn(async () =>
    input.limit === "limited"
      ? { outcome: "limited" as const, retryAfterSeconds: 60 }
      : { outcome: input.limit ?? ("allowed" as const) }
  )
  const value: PhoneVerificationApplicationDependencies = {
    authority,
    provider,
    limiter: {
      check: limiterCheck,
    },
    now: input.now ?? (() => NOW),
    createId: randomUUID,
    digest,
    encrypt: encryptFieldValue,
    digestProviderReference: (reference) => digest(`provider:v1\0${reference}`),
  }
  return {
    value,
    authority,
    provider,
    limiterCheck,
    events: authority.events,
  }
}

async function startAndGetId(
  deps: ReturnType<typeof dependencies>,
  phone = "0551234567"
) {
  const started = await startPhoneVerification(
    context(),
    { phone },
    deps.value
  )
  expect(started.ok).toBe(true)
  if (!started.ok) throw new Error("challenge did not start")
  if (started.outcome !== "PENDING") {
    throw new Error("challenge was already verified")
  }
  return started.challenge.challengeId
}

describe("provider-neutral phone verification application", () => {
  it("loads only the canonical owner-safe status projection", async () => {
    const deps = dependencies()
    await startAndGetId(deps)

    const result = await loadAccountPhoneVerificationStatus(context(), {
      authority: deps.authority,
    })

    expect(result).toMatchObject({
      ok: true,
      value: {
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: "+9665****4567",
      },
    })
    expect(JSON.stringify(result)).not.toMatch(
      /canonicalPhoneDigest|credentialBinding|providerReference|restrictedPhone/i
    )
  })

  it("creates a masked purpose-bound challenge and calls only the fake", async () => {
    const deps = dependencies()
    const result = await startPhoneVerification(
      context(),
      { phone: "0551234567" },
      deps.value
    )

    expect(result).toMatchObject({
      ok: true,
      providerCalled: true,
      challenge: {
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        status: "PENDING",
        maskedPhone: "+9665****4567",
      },
    })
    expect(deps.provider.calls.send).toHaveLength(1)
    expect(deps.provider.calls.send[0]).toMatchObject({
      canonicalPhone: "+966551234567",
      channel: "sms",
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
    })
    expect(JSON.stringify(result)).not.toContain("+966551234567")
  })

  it("reuses the active cooldown challenge without another send", async () => {
    const deps = dependencies()
    const first = await startPhoneVerification(
      context(),
      { phone: "0551234567" },
      deps.value
    )
    const second = await startPhoneVerification(
      context(),
      { phone: "+966551234567" },
      deps.value
    )
    expect(
      first.ok &&
        first.outcome === "PENDING" &&
        second.ok &&
        second.outcome === "PENDING" &&
        second.challenge.challengeId
    ).toBe(
      first.ok && first.outcome === "PENDING"
        ? first.challenge.challengeId
        : ""
    )
    expect(second).toMatchObject({ ok: true, providerCalled: false })
    expect(deps.provider.calls.send).toHaveLength(1)
    expect(deps.limiterCheck).toHaveBeenCalledTimes(1)
  })

  it("does not resend the same phone after cooldown while challenge is live", async () => {
    const deps = dependencies()
    const first = await startPhoneVerification(
      context(),
      { phone: "0551234567" },
      deps.value
    )
    const second = await startPhoneVerification(
      context(OWNER_A, new Date(NOW.getTime() + 2 * 60 * 1000)),
      { phone: "+966551234567" },
      deps.value
    )
    expect(
      first.ok &&
        first.outcome === "PENDING" &&
        second.ok &&
        second.outcome === "PENDING" &&
        second.challenge.challengeId
    ).toBe(
      first.ok && first.outcome === "PENDING"
        ? first.challenge.challengeId
        : ""
    )
    expect(second).toMatchObject({ ok: true, providerCalled: false })
    expect(deps.provider.calls.send).toHaveLength(1)
  })

  it("durably binds a fresh cooldown key and rejects its later request reuse", async () => {
    const deps = dependencies()
    await startPhoneVerification(
      context(),
      { phone: "0551234567" },
      deps.value
    )
    const cooldownContext = context(
      OWNER_A,
      new Date(NOW.getTime() + 2 * 60 * 1000)
    )
    expect(
      await startPhoneVerification(
        cooldownContext,
        { phone: "0551234567" },
        deps.value
      )
    ).toMatchObject({ ok: true, outcome: "PENDING", providerCalled: false })
    expect(deps.limiterCheck).toHaveBeenCalledTimes(2)

    const reusedKeyAfterExpiry = {
      ...context(OWNER_A, new Date(NOW.getTime() + 6 * 60 * 1000)),
      idempotencyKeyFingerprint:
        cooldownContext.idempotencyKeyFingerprint,
    }
    expect(
      await startPhoneVerification(
        reusedKeyAfterExpiry,
        { phone: "0559876543" },
        deps.value
      )
    ).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
    expect(deps.limiterCheck).toHaveBeenCalledTimes(2)
    expect(deps.provider.calls.send).toHaveLength(1)
  })

  it("returns account-owned cooldown truth without verifying across credentials", async () => {
    const deps = dependencies()
    await startAndGetId(deps)
    const otherCredential = {
      ...context(),
      credentialBinding: {
        type: "WEB_SESSION" as const,
        referenceDigest: digest("different-session"),
      },
    }

    expect(
      await startPhoneVerification(
        otherCredential,
        { phone: "0551234567" },
        deps.value
      )
    ).toMatchObject({ ok: true, outcome: "PENDING", providerCalled: false })
    expect(deps.provider.calls.send).toHaveLength(1)
  })

  it("blocks same-phone challenge crossover between owners", async () => {
    const deps = dependencies()
    const firstId = await startAndGetId(deps)
    expect(
      await startPhoneVerification(
        context(OWNER_B),
        { phone: "0551234567" },
        deps.value
      )
    ).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(deps.provider.calls.send).toHaveLength(1)
    expect(
      await verifyPhoneVerification(
        context(OWNER_B),
        { challengeId: firstId, otp: "123456" },
        deps.value
      )
    ).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND",
    })
    expect(deps.provider.calls.verify).toHaveLength(0)
    expect(deps.events).toContainEqual(
      expect.objectContaining({
        eventType: "phone_verification_challenge_not_current",
      })
    )
  })

  it("makes zero provider calls when abuse limiting is denied or unavailable", async () => {
    for (const limit of ["limited", "unavailable"] as const) {
      const deps = dependencies({ limit })
      const result = await startPhoneVerification(
        context(),
        { phone: "0551234567" },
        deps.value
      )
      expect(result).toMatchObject({
        ok: false,
        code:
          limit === "limited"
            ? "PHONE_VERIFICATION_RATE_LIMITED"
            : "DEPENDENCY_UNAVAILABLE",
        ...(limit === "limited" ? { retryAfterSeconds: 60 } : {}),
      })
      expect(deps.provider.calls.send).toHaveLength(0)
      expect(deps.authority.challenges.size).toBe(0)
      expect(deps.events).toHaveLength(limit === "limited" ? 1 : 0)
      if (limit === "limited") {
        expect(deps.events[0]).toMatchObject({
          eventType: "phone_verification_rate_limited",
          operation: "SEND",
        })
      }
    }
  })

  it("encrypts the challenge phone and keeps evidence digest-bound", async () => {
    const deps = dependencies()
    const challengeId = await startAndGetId(deps)
    expect(
      decryptFieldValue(
        deps.authority.challenges.get(challengeId)!.restrictedPhone
      )
    ).toBe("+966551234567")
    const result = await verifyPhoneVerification(
      context(),
      { challengeId, otp: "123456" },
      deps.value
    )

    expect(result).toEqual({
      ok: true,
      verifiedAt: NOW.toISOString(),
      maskedPhone: "+9665****4567",
    })
    const proof = [...deps.authority.evidence.values()][0]!
    expect(proof).toMatchObject({
      ownerUserId: OWNER_A,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      status: "CURRENT",
      source: "authentica",
      credentialBinding: expect.objectContaining({ type: "WEB_SESSION" }),
      evidenceVersion: 1,
    })
    expect(JSON.stringify(proof)).not.toContain("+966551234567")
  })

  it("denies cross-user consumption and replay with zero extra provider calls", async () => {
    const deps = dependencies()
    const challengeId = await startAndGetId(deps)
    const foreign = await verifyPhoneVerification(
      context(OWNER_B),
      { challengeId, otp: "123456" },
      deps.value
    )
    expect(foreign).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND",
    })
    expect(deps.provider.calls.verify).toHaveLength(0)

    expect(
      await verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        deps.value
      )
    ).toMatchObject({ ok: true })
    expect(deps.provider.calls.verify).toHaveLength(1)

    expect(
      await verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        deps.value
      )
    ).toEqual({
      ok: true,
      verifiedAt: NOW.toISOString(),
      maskedPhone: "+9665****4567",
    })
    expect(deps.provider.calls.verify).toHaveLength(1)
  })

  it("binds consumption to the initiating web session", async () => {
    const deps = dependencies()
    const challengeId = await startAndGetId(deps)
    const otherSession = {
      ...context(),
      credentialBinding: {
        type: "WEB_SESSION" as const,
        referenceDigest: digest("another-session"),
      },
    }

    expect(
      await verifyPhoneVerification(
        otherSession,
        { challengeId, otp: "123456" },
        deps.value
      )
    ).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND",
    })
    expect(deps.provider.calls.verify).toHaveLength(0)
  })

  it("rates verify by phone digest and credential rather than challenge ID", async () => {
    const deps = dependencies()
    const challengeId = await startAndGetId(deps)
    const checks: unknown[] = []
    const value = {
      ...deps.value,
      limiter: {
        async check(input: unknown) {
          checks.push(input)
          return { outcome: "allowed" as const }
        },
      },
    }

    await verifyPhoneVerification(
      context(),
      { challengeId, otp: "123456" },
      value
    )
    expect(checks).toEqual([
      {
        action: "verify_lookup",
        ownerUserId: OWNER_A,
        networkDigest: digest("network"),
        challengeDigest: digest(`phone-challenge:v1\0${challengeId}`),
        credentialBindingDigest: context().credentialBinding.referenceDigest,
        now: NOW,
      },
      {
        action: "verify",
        ownerUserId: OWNER_A,
        networkDigest: digest("network"),
        phoneDigest:
          deps.authority.challenges.get(challengeId)!.canonicalPhoneDigest,
        credentialBindingDigest: context().credentialBinding.referenceDigest,
        now: NOW,
      },
    ])
  })

  it("denies a challenge whose stored purpose does not match the command", async () => {
    const deps = dependencies()
    const challengeId = await startAndGetId(deps)
    const challenge = deps.authority.challenges.get(challengeId)!
    deps.authority.challenges.set(
      challengeId,
      Object.freeze({
        ...challenge,
        purpose: "DIFFERENT_PURPOSE",
      }) as unknown as PhoneVerificationChallenge
    )

    expect(
      await verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        deps.value
      )
    ).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND",
    })
    expect(deps.provider.calls.verify).toHaveLength(0)
  })

  it("classifies an expired challenge without calling the provider", async () => {
    const deps = dependencies()
    const challengeId = await startAndGetId(deps)
    const result = await verifyPhoneVerification(
      context(OWNER_A, new Date(NOW.getTime() + 6 * 60 * 1000)),
      { challengeId, otp: "123456" },
      deps.value
    )
    expect(result).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_EXPIRED",
    })
    expect(deps.provider.calls.verify).toHaveLength(0)
  })

  it("fails closed on authority outages before provider invocation", async () => {
    const startAuthority = createAuthority()
    const startDeps = dependencies({
      authority: {
        ...startAuthority,
        async findCurrentEvidence() {
          throw new Error("simulated repository outage")
        },
      },
    })
    expect(
      await startPhoneVerification(
        context(),
        { phone: "0551234567" },
        startDeps.value
      )
    ).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(startDeps.provider.calls.send).toHaveLength(0)

    const reservationAuthority = createAuthority()
    const reservationDeps = dependencies({
      authority: {
        ...reservationAuthority,
        async beginChallenge() {
          throw new Error("simulated transaction-scoped insert failure")
        },
      },
    })
    expect(
      await startPhoneVerification(
        context(),
        { phone: "0551234567" },
        reservationDeps.value
      )
    ).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(reservationDeps.provider.calls.send).toHaveLength(0)

    const verifyAuthority = createAuthority()
    const verifyDeps = dependencies({ authority: verifyAuthority })
    const challengeId = await startAndGetId(verifyDeps)
    const outageDeps = dependencies({
      authority: {
        ...verifyAuthority,
        async reserveVerificationAttempt() {
          throw new Error("simulated repository outage")
        },
      },
      provider: verifyDeps.provider,
    })
    expect(
      await verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        outageDeps.value
      )
    ).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(verifyDeps.provider.calls.verify).toHaveLength(0)
  })

  it("does not create evidence when the success CAS loses a race", async () => {
    const authority = createAuthority()
    const deps = dependencies({ authority })
    const challengeId = await startAndGetId(deps)
    const raceDeps = dependencies({
      authority: {
        ...authority,
        async completeVerification() {
          return { ok: false as const, code: "STATE_CONFLICT" as const }
        },
      },
      provider: deps.provider,
    })

    expect(
      await verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        raceDeps.value
      )
    ).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(deps.provider.calls.verify).toHaveLength(1)
    expect(deps.authority.evidence.size).toBe(0)
  })

  it("does not establish evidence when Authentica confirms at local expiry", async () => {
    const expiresAt = new Date(NOW.getTime() + PHONE_CHALLENGE_TTL_MS)
    const deps = dependencies({ now: () => expiresAt })
    const challengeId = await startAndGetId(deps)

    await expect(
      verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        deps.value
      )
    ).resolves.toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_EXPIRED",
    })
    expect(deps.provider.calls.verify).toHaveLength(1)
    expect(deps.authority.challenges.get(challengeId)?.status).toBe("EXPIRED")
    expect(deps.authority.evidence.size).toBe(0)
  })

  it("classifies every post-send persistence failure as uncertain", async () => {
    const authority = createAuthority()
    const provider = createFakePhoneOtpProvider()
    const deps = dependencies({
      authority: {
        ...authority,
        async recordSendOutcome() {
          return { ok: false as const, code: "UNAVAILABLE" as const }
        },
      },
      provider,
    })

    expect(
      await startPhoneVerification(
        context(),
        { phone: "0551234567" },
        deps.value
      )
    ).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(provider.calls.send).toHaveLength(1)

    expect(
      await startPhoneVerification(
        context(OWNER_A, new Date(NOW.getTime() + 2 * 60 * 1000)),
        { phone: "0551234567" },
        deps.value
      )
    ).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(provider.calls.send).toHaveLength(1)
  })

  it("fails a disabled send before challenge reservation and records only a PII-free preflight event", async () => {
    const authority = createAuthority()
    const beginChallenge = vi.spyOn(authority, "beginChallenge")
    const deps = dependencies({
      authority,
      provider: disabledTestProvider(),
    })

    await expect(
      startPhoneVerification(
        context(),
        { phone: "0551234567" },
        deps.value
      )
    ).resolves.toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE",
    })
    expect(beginChallenge).not.toHaveBeenCalled()
    expect(authority.challenges.size).toBe(0)
    expect(deps.limiterCheck).not.toHaveBeenCalled()
    expect(authority.events).toContainEqual(
      expect.objectContaining({
        eventType: "phone_verification_provider_preflight_failed",
        operation: "SEND",
        reason: "PROVIDER_DISABLED",
      })
    )
  })

  it("fails a misconfigured send before reservation with a protocol-only preflight event", async () => {
    const authority = createAuthority()
    const beginChallenge = vi.spyOn(authority, "beginChallenge")
    const deps = dependencies({
      authority,
      provider: misconfiguredTestProvider(),
    })

    await expect(
      startPhoneVerification(
        context(),
        { phone: "0551234567" },
        deps.value
      )
    ).resolves.toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
    })
    expect(beginChallenge).not.toHaveBeenCalled()
    expect(authority.challenges.size).toBe(0)
    expect(deps.limiterCheck).not.toHaveBeenCalled()
    expect(authority.events).toContainEqual(
      expect.objectContaining({
        eventType: "phone_verification_provider_preflight_failed",
        operation: "SEND",
        reason: "PROVIDER_PROTOCOL_ERROR",
      })
    )
  })

  it("keeps definitive provider configuration rejection out of delivery uncertainty", async () => {
    const deps = dependencies({
      provider: createFakePhoneOtpProvider({
        sendResults: [{ outcome: "provider_configuration_error" }],
      }),
    })

    await expect(
      startPhoneVerification(
        context(),
        { phone: "0551234567" },
        deps.value
      )
    ).resolves.toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
    })
    expect([...deps.authority.challenges.values()]).toEqual([
      expect.objectContaining({ status: "CANCELLED" }),
    ])
  })

  it("distinguishes deterministic send rejection from uncertainty", async () => {
    const deps = dependencies({
      provider: createFakePhoneOtpProvider({
        sendResults: [{ outcome: "validation_rejected" }],
      }),
    })
    expect(
      await startPhoneVerification(
        context(),
        { phone: "0551234567" },
        deps.value
      )
    ).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_REJECTED",
    })
  })

  it.each([
    ["rate_limited", "CANCELLED", "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE"],
    [
      "provider_unavailable",
      "CANCELLED",
      "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE",
    ],
    [
      "provider_protocol_error",
      "DELIVERY_UNCERTAIN",
      "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
    ],
  ] as const)(
    "keeps send %s from account truth and records the durable state",
    async (outcome, status, code) => {
      const provider = createFakePhoneOtpProvider({ sendResults: [{ outcome }] })
      const deps = dependencies({ provider })

      await expect(
        startPhoneVerification(
          context(),
          { phone: "0551234567" },
          deps.value
        )
      ).resolves.toEqual({ ok: false, code })
      expect([...deps.authority.challenges.values()]).toEqual([
        expect.objectContaining({ status }),
      ])
      expect(deps.authority.evidence.size).toBe(0)
      expect(provider.calls.send).toHaveLength(1)
    }
  )

  it("classifies post-verify failure persistence as uncertain", async () => {
    const authority = createAuthority()
    const provider = createFakePhoneOtpProvider({
      verifyResults: [{ outcome: "invalid_code" }],
    })
    const started = dependencies({ authority, provider })
    const challengeId = await startAndGetId(started)
    const deps = dependencies({
      authority: {
        ...authority,
        async recordVerificationFailure() {
          return { ok: false as const, code: "STATE_CONFLICT" as const }
        },
      },
      provider,
    })

    expect(
      await verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        deps.value
      )
    ).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(provider.calls.verify).toHaveLength(1)
  })

  it("allows a fresh challenge when matching evidence is expired", async () => {
    const authority = createAuthority()
    authority.evidence.set("expired-proof", {
      evidenceId: "expired-proof",
      challengeId: "old-challenge",
      ownerUserId: OWNER_A,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      canonicalPhoneDigest: digest(
        "jnbk:account-primary-phone:v1\0+966551234567"
      ),
      phoneDigestVersion: 1,
      maskedPhone: "+9665****4567",
      source: "authentica",
      credentialBinding: context().credentialBinding,
      status: "CURRENT",
      verifiedAt: new Date(NOW.getTime() - 60_000),
      expiresAt: NOW,
      evidenceVersion: 1,
      version: 1,
    })
    const deps = dependencies({ authority })

    expect(
      await startPhoneVerification(
        context(OWNER_A, new Date(NOW.getTime() + 1)),
        { phone: "0551234567" },
        deps.value
      )
    ).toMatchObject({ ok: true, providerCalled: true })
  })

  it("rejects malformed verification input before lookup or provider call", async () => {
    const deps = dependencies()
    for (const input of [
      { challengeId: "", otp: "123456" },
      { challengeId: "x".repeat(129), otp: "123456" },
      { challengeId: "valid-id", otp: "" },
      { challengeId: "valid-id", otp: "x".repeat(65) },
      { challengeId: "valid-id", otp: "١٢٣٤٥٦" },
    ]) {
      expect(
        await verifyPhoneVerification(context(), input, deps.value)
      ).toEqual({ ok: false, code: "REQUEST_INVALID" })
    }
    expect(deps.provider.calls.verify).toHaveLength(0)
  })

  it("rate-limits verify before challenge lookup", async () => {
    const authority = createAuthority()
    const deps = dependencies({
      authority: {
        ...authority,
        async findChallengeForRateLimit() {
          throw new Error("lookup must not run")
        },
      },
    })
    const value = {
      ...deps.value,
      limiter: {
        async check() {
          return { outcome: "limited" as const, retryAfterSeconds: 45 }
        },
      },
    }

    expect(
      await verifyPhoneVerification(
        context(),
        { challengeId: "unknown-challenge", otp: "123456" },
        value
      )
    ).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_RATE_LIMITED",
      retryAfterSeconds: 45,
    })
    expect(deps.provider.calls.verify).toHaveLength(0)
    expect(authority.events).toContainEqual(
      expect.objectContaining({
        eventType: "phone_verification_rate_limited",
        operation: "VERIFY",
      })
    )
  })

  it("counts wrong codes, exhausts attempts, and never persists or audits OTP", async () => {
    const provider = createFakePhoneOtpProvider({
      verifyResults: Array.from({ length: 5 }, () => ({
        outcome: "invalid_code" as const,
      })),
    })
    const deps = dependencies({ provider })
    const challengeId = await startAndGetId(deps)

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const result = await verifyPhoneVerification(
        context(),
        { challengeId, otp: "987654" },
        deps.value
      )
      expect(result).toEqual({
        ok: false,
        code:
          attempt === 5
            ? "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED"
            : "PHONE_VERIFICATION_INVALID_CODE",
      })
    }
    const challenge = deps.authority.challenges.get(challengeId)!
    expect(challenge.attemptCount).toBe(5)
    expect(challenge.status).toBe("ATTEMPTS_EXHAUSTED")
    expect(JSON.stringify([...deps.authority.challenges.values()])).not.toContain(
      "987654"
    )
    expect(JSON.stringify(deps.events)).not.toContain("987654")
    expect(JSON.stringify(deps.provider.calls)).not.toContain("987654")
  })

  it("counts generic provider rejections without inventing invalid or expired semantics", async () => {
    const provider = createFakePhoneOtpProvider({
      verifyResults: Array.from({ length: 5 }, () => ({
        outcome: "validation_rejected" as const,
      })),
    })
    const deps = dependencies({ provider })
    const challengeId = await startAndGetId(deps)

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect(
        await verifyPhoneVerification(
          context(),
          { challengeId, otp: "654321" },
          deps.value
        )
      ).toEqual({
        ok: false,
        code:
          attempt === 5
            ? "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED"
            : "PHONE_VERIFICATION_PROVIDER_REJECTED",
      })
    }

    const challenge = deps.authority.challenges.get(challengeId)!
    expect(challenge.attemptCount).toBe(5)
    expect(challenge.status).toBe("ATTEMPTS_EXHAUSTED")
    expect(deps.authority.evidence.size).toBe(0)
    expect(JSON.stringify([...deps.authority.challenges.values()])).not.toContain(
      "654321"
    )
    expect(JSON.stringify(deps.events)).not.toContain("654321")
    expect(JSON.stringify(deps.provider.calls)).not.toContain("654321")
  })

  it("fails disabled verification before reservation without consuming an attempt", async () => {
    const started = dependencies()
    const challengeId = await startAndGetId(started)
    const reserveAttempt = vi.spyOn(
      started.authority,
      "reserveVerificationAttempt"
    )
    const disabled = dependencies({
      authority: started.authority,
      provider: disabledTestProvider(),
    })

    await expect(
      verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        disabled.value
      )
    ).resolves.toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE",
    })
    expect(reserveAttempt).not.toHaveBeenCalled()
    expect(started.authority.challenges.get(challengeId)).toMatchObject({
      status: "PENDING",
      attemptCount: 0,
    })
    expect(started.authority.events).toContainEqual(
      expect.objectContaining({
        eventType: "phone_verification_provider_preflight_failed",
        operation: "VERIFY",
        reason: "PROVIDER_DISABLED",
      })
    )
  })

  it("does not consume an attempt for definitive provider configuration failure", async () => {
    const provider = createFakePhoneOtpProvider({
      verifyResults: [{ outcome: "provider_configuration_error" }],
    })
    const deps = dependencies({ provider })
    const challengeId = await startAndGetId(deps)

    await expect(
      verifyPhoneVerification(
        context(),
        { challengeId, otp: "123456" },
        deps.value
      )
    ).resolves.toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
    })
    expect(deps.authority.challenges.get(challengeId)).toMatchObject({
      status: "PENDING",
      attemptCount: 0,
    })
    expect(deps.authority.evidence.size).toBe(0)
  })

  it("never turns an unavailable provider result into evidence", async () => {
    const provider = createFakePhoneOtpProvider({
      verifyResults: [{ outcome: "provider_unavailable" }],
    })
    const deps = dependencies({ provider })
    const challengeId = await startAndGetId(deps)
    const result = await verifyPhoneVerification(
      context(),
      { challengeId, otp: "123456" },
      deps.value
    )
    expect(result).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE",
    })
    expect(deps.authority.evidence.size).toBe(0)
    expect(deps.authority.challenges.get(challengeId)?.status).toBe(
      "PENDING"
    )
    expect(deps.authority.challenges.get(challengeId)?.attemptCount).toBe(0)
  })

  it.each([
    [
      "rate_limited",
      "PENDING",
      "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE",
    ],
    [
      "provider_protocol_error",
      "VERIFICATION_UNCERTAIN",
      "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
    ],
  ] as const)(
    "keeps verify %s from account truth and preserves its conservative state",
    async (outcome, status, code) => {
      const provider = createFakePhoneOtpProvider({
        verifyResults: [{ outcome }],
      })
      const deps = dependencies({ provider })
      const challengeId = await startAndGetId(deps)

      await expect(
        verifyPhoneVerification(
          context(),
          { challengeId, otp: "123456" },
          deps.value
        )
      ).resolves.toEqual({ ok: false, code })
      expect(deps.authority.challenges.get(challengeId)).toMatchObject({
        status,
        attemptCount: 0,
      })
      expect(deps.authority.evidence.size).toBe(0)
      expect(provider.calls.verify).toHaveLength(1)
    }
  )

  it("returns stable ambiguous truth on verification-uncertain replay", async () => {
    const provider = createFakePhoneOtpProvider({
      verifyResults: [{ outcome: "ambiguous_result" }],
    })
    const deps = dependencies({ provider })
    const challengeId = await startAndGetId(deps)

    for (const replay of ["initial", "replay"]) {
      expect(
        await verifyPhoneVerification(
          context(),
          { challengeId, otp: "123456" },
          deps.value
        ),
        replay
      ).toEqual({
        ok: false,
        code: "PHONE_VERIFICATION_AMBIGUOUS_RESULT",
      })
    }
    expect(provider.calls.verify).toHaveLength(1)
  })

  it("does not blindly resend an outcome-uncertain delivery", async () => {
    const provider = createFakePhoneOtpProvider({
      sendResults: [{ outcome: "ambiguous_result" }],
    })
    const deps = dependencies({ provider })
    const first = await startPhoneVerification(
      context(),
      { phone: "0551234567" },
      deps.value
    )
    expect(first).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_AMBIGUOUS_RESULT",
    })

    const second = await startPhoneVerification(
      context(OWNER_A, new Date(NOW.getTime() + 2 * 60 * 1000)),
      { phone: "0551234567" },
      deps.value
    )
    expect(second).toEqual({
      ok: false,
      code: "PHONE_VERIFICATION_AMBIGUOUS_RESULT",
    })
    expect(provider.calls.send).toHaveLength(1)
  })

  it("terminalizes local uncertainty at expiry before a new send", async () => {
    const provider = createFakePhoneOtpProvider({
      sendResults: [
        { outcome: "ambiguous_result" },
        { outcome: "accepted" },
      ],
    })
    const deps = dependencies({ provider })
    await startPhoneVerification(
      context(),
      { phone: "0551234567" },
      deps.value
    )

    expect(
      await startPhoneVerification(
        context(OWNER_A, new Date(NOW.getTime() + 6 * 60 * 1000)),
        { phone: "0551234567" },
        deps.value
      )
    ).toMatchObject({ ok: true, providerCalled: true })
    expect(provider.calls.send).toHaveLength(2)
    expect(
      [...deps.authority.challenges.values()].filter(
        (item) => item.status === "EXPIRED"
      )
    ).toHaveLength(1)
  })

  it("blocks a different verified phone until authoritative step-up exists", async () => {
    const deps = dependencies({
      provider: createFakePhoneOtpProvider({
        sendResults: [{ outcome: "accepted" }],
        verifyResults: [{ outcome: "verified" }],
      }),
    })
    const firstId = await startAndGetId(deps)
    await verifyPhoneVerification(
      context(),
      { challengeId: firstId, otp: "111111" },
      deps.value
    )

    const change = await startPhoneVerification(
      context(),
      { phone: "0551234568" },
      deps.value
    )
    expect(change).toEqual({
      ok: false,
      code: "PHONE_CHANGE_REQUIRES_STEP_UP",
    })
    expect(
      [...deps.authority.evidence.values()].find(
        (item) => item.status === "CURRENT"
      )?.maskedPhone
    ).toBe("+9665****4567")
    const proofs = [...deps.authority.evidence.values()]
    expect(proofs.filter((item) => item.status === "CURRENT")).toHaveLength(1)
    expect(proofs.find((item) => item.status === "CURRENT")?.maskedPhone).toBe(
      "+9665****4567"
    )
    expect(deps.provider.calls.send).toHaveLength(1)
    expect(deps.events).toContainEqual(
      expect.objectContaining({
        eventType: "phone_change_blocked_step_up_required",
      })
    )
  })
})
