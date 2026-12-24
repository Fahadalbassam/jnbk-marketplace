import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import type { FieldEncryptionEnvelopeV1 } from "@/lib/security/field-encryption"

import {
  ACCOUNT_PRIMARY_PHONE_PURPOSE,
  maskSaudiAccountPhone,
  normalizeSaudiAccountPhone,
  phoneDigestInput,
} from "@/lib/account/phone-verification/phone"
import type {
  AuthenticaProviderDevelopmentDiagnostic,
  PhoneOtpProvider,
} from "@/lib/account/phone-verification/provider"
import {
  calculatePhoneChallengePurgeAfter,
} from "@/lib/account/phone-verification/policy"
import {
  classifyAccountPhoneVerificationTarget,
  getAccountPhoneVerificationStatus,
  type AccountPhoneVerificationStatusDto,
} from "@/lib/account/phone-verification/status"
import {
  PHONE_CHALLENGE_TTL_MS,
  PHONE_DIGEST_VERSION,
  PHONE_MAX_VERIFY_ATTEMPTS,
  mapPhoneChallengeToClientView,
  type PhoneChallengeClientView,
  type PhoneCredentialBinding,
  type PhoneVerificationChallenge,
  type PhoneVerificationEvidence,
} from "@/lib/account/phone-verification/types"

export type PhoneVerificationCommandContext = Readonly<{
  ownerUserId: InternalUserId
  requestId: string
  correlationId: string
  networkDigest: string
  credentialBinding: PhoneCredentialBinding
  /** HMAC fingerprint of the raw SEND Idempotency-Key. Never the raw key. */
  idempotencyKeyFingerprint?: string
  now: Date
}>

export type PhoneVerificationAuthorityFailure =
  | "NOT_FOUND"
  | "STATE_CONFLICT"
  | "EXPIRED"
  | "ATTEMPTS_EXHAUSTED"
  | "ALREADY_VERIFIED"
  | "PHONE_CHANGE_REQUIRES_STEP_UP"
  | "IDEMPOTENCY_CONFLICT"
  | "UNAVAILABLE"
  | "WRITE_OUTCOME_UNCERTAIN"

export type PhoneVerificationAuthorityResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: PhoneVerificationAuthorityFailure }>

/**
 * Durable authority boundary. Implementations use one MongoDB transaction for
 * each mutation and its corresponding sanitized account-security event.
 */
export type PhoneVerificationAuthority = Readonly<{
  findCurrentEvidence(input: Readonly<{
    ownerUserId: InternalUserId
    purpose: typeof ACCOUNT_PRIMARY_PHONE_PURPOSE
    now: Date
  }>): Promise<PhoneVerificationAuthorityResult<PhoneVerificationEvidence | null>>
  findSendReplay(input: Readonly<{
    ownerUserId: InternalUserId
    purpose: typeof ACCOUNT_PRIMARY_PHONE_PURPOSE
    idempotencyKeyFingerprint: string
    requestDigest: string
    now: Date
  }>): Promise<
    PhoneVerificationAuthorityResult<PhoneVerificationChallenge | null>
  >
  findChallengeForRateLimit(input: Readonly<{
    ownerUserId: InternalUserId
    challengeId: string
    purpose: typeof ACCOUNT_PRIMARY_PHONE_PURPOSE
    credentialBinding: PhoneCredentialBinding
  }>): Promise<
    PhoneVerificationAuthorityResult<{
      canonicalPhoneDigest: string
      status: PhoneVerificationChallenge["status"]
    }>
  >
  findCurrentChallenge(input: Readonly<{
    ownerUserId: InternalUserId
    purpose: typeof ACCOUNT_PRIMARY_PHONE_PURPOSE
    now: Date
  }>): Promise<
    PhoneVerificationAuthorityResult<PhoneVerificationChallenge | null>
  >
  findVerifiedReplay(input: Readonly<{
    ownerUserId: InternalUserId
    challengeId: string
    purpose: typeof ACCOUNT_PRIMARY_PHONE_PURPOSE
    credentialBinding: PhoneCredentialBinding
    now: Date
  }>): Promise<
    PhoneVerificationAuthorityResult<PhoneVerificationEvidence | null>
  >
  recordPhoneChangeBlocked(input: Readonly<{
    ownerUserId: InternalUserId
    requestId: string
    correlationId: string
    now: Date
  }>): Promise<PhoneVerificationAuthorityResult<{ recorded: true }>>
  recordRateLimitRejected(input: Readonly<{
    ownerUserId: InternalUserId
    operation: "SEND" | "VERIFY"
    requestId: string
    correlationId: string
    now: Date
  }>): Promise<PhoneVerificationAuthorityResult<{ recorded: true }>>
  recordProviderPreflightFailure(input: Readonly<{
    ownerUserId: InternalUserId
    operation: "SEND" | "VERIFY"
    reason: "PROVIDER_DISABLED" | "PROVIDER_PROTOCOL_ERROR"
    requestId: string
    correlationId: string
    now: Date
  }>): Promise<PhoneVerificationAuthorityResult<{ recorded: true }>>
  recordChallengeNotCurrent(input: Readonly<{
    ownerUserId: InternalUserId
    requestId: string
    correlationId: string
    now: Date
  }>): Promise<PhoneVerificationAuthorityResult<{ recorded: true }>>
  beginChallenge(input: Readonly<{
    challenge: PhoneVerificationChallenge
    idempotencyKeyFingerprint: string
    requestDigest: string
    requestId: string
    correlationId: string
  }>): Promise<
    PhoneVerificationAuthorityResult<
      | Readonly<{ created: true; challenge: PhoneVerificationChallenge }>
      | Readonly<{ created: false; challenge: PhoneVerificationChallenge }>
    >
  >
  recordSendOutcome(input: Readonly<{
    ownerUserId: InternalUserId
    challengeId: string
    expectedVersion: number
    outcome: "PENDING" | "DELIVERY_UNCERTAIN" | "CANCELLED"
    reason:
      | "ACCEPTED"
      | "VALIDATION_REJECTED"
      | "RATE_LIMITED"
      | "PROVIDER_UNAVAILABLE"
      | "PROVIDER_PROTOCOL_ERROR"
      | "AMBIGUOUS_RESULT"
    now: Date
    providerReferenceDigest?: string
    requestId: string
    correlationId: string
  }>): Promise<PhoneVerificationAuthorityResult<PhoneVerificationChallenge>>
  reserveVerificationAttempt(input: Readonly<{
    ownerUserId: InternalUserId
    challengeId: string
    purpose: typeof ACCOUNT_PRIMARY_PHONE_PURPOSE
    credentialBinding: PhoneCredentialBinding
    verificationAttemptId: string
    now: Date
    requestId: string
    correlationId: string
  }>): Promise<PhoneVerificationAuthorityResult<{
    challenge: PhoneVerificationChallenge
    canonicalPhone: string
  }>>
  recordVerificationFailure(input: Readonly<{
    ownerUserId: InternalUserId
    challengeId: string
    expectedVersion: number
    outcome:
      | "INVALID_CODE"
      | "UNCLASSIFIED_REJECTION"
      | "EXPIRED"
      | "RETRYABLE_PROVIDER_FAILURE"
      | "PROVIDER_CONFIGURATION_FAILURE"
      | "VERIFICATION_UNCERTAIN"
    reason:
      | "INVALID_CODE"
      | "VALIDATION_REJECTED"
      | "EXPIRED"
      | "RATE_LIMITED"
      | "PROVIDER_UNAVAILABLE"
      | "PROVIDER_PROTOCOL_ERROR"
      | "AMBIGUOUS_RESULT"
    verificationAttemptId: string
    now: Date
    requestId: string
    correlationId: string
  }>): Promise<PhoneVerificationAuthorityResult<PhoneVerificationChallenge>>
  /**
   * Atomically consumes the challenge, supersedes prior current evidence,
   * creates the replacement evidence, and appends the success audit event.
   */
  completeVerification(input: Readonly<{
    ownerUserId: InternalUserId
    challengeId: string
    expectedVersion: number
    verificationAttemptId: string
    verifiedAt: Date
    requestId: string
    correlationId: string
    providerReferenceDigest?: string
  }>): Promise<PhoneVerificationAuthorityResult<{
    challenge: PhoneVerificationChallenge
    evidence: PhoneVerificationEvidence
  }>>
}>

export type PhoneVerificationLimiterInput =
  | Readonly<{
      action: "start" | "verify"
      ownerUserId: InternalUserId
      networkDigest: string
      phoneDigest: string
      credentialBindingDigest: string
      now: Date
    }>
  | Readonly<{
      action: "verify_lookup"
      ownerUserId: InternalUserId
      networkDigest: string
      challengeDigest: string
      credentialBindingDigest: string
      now: Date
    }>

export type PhoneVerificationLimiter = Readonly<{
  check(
    input: PhoneVerificationLimiterInput
  ): Promise<
    | Readonly<{ outcome: "allowed" }>
    | Readonly<{ outcome: "limited"; retryAfterSeconds: number }>
    | Readonly<{ outcome: "unavailable" }>
  >
}>

export type PhoneVerificationApplicationDependencies = Readonly<{
  authority: PhoneVerificationAuthority
  provider: PhoneOtpProvider
  limiter: PhoneVerificationLimiter
  /** Trusted server clock sampled after a provider call completes. */
  now: () => Date
  createId: () => string
  digest: (value: string) => string
  encrypt: (value: string) => FieldEncryptionEnvelopeV1
  digestProviderReference: (value: string) => string
}>

export type LoadAccountPhoneVerificationStatusResult =
  | Readonly<{ ok: true; value: AccountPhoneVerificationStatusDto }>
  | Readonly<{ ok: false; code: "DEPENDENCY_UNAVAILABLE" }>

export type StartPhoneVerificationResult =
  | Readonly<{
      ok: true
      outcome: "PENDING"
      challenge: PhoneChallengeClientView
      providerCalled: boolean
    }>
  | Readonly<{
      ok: true
      outcome: "VERIFIED"
      maskedPhone: string
      verifiedAt: string
      providerCalled: false
      challenge?: never
    }>
  | Readonly<{
      ok: false
      code: "PHONE_VERIFICATION_RATE_LIMITED"
      retryAfterSeconds: number
    }>
  | Readonly<{
      ok: false
      code:
        | "PHONE_REQUIRED"
        | "PHONE_INVALID"
        | "PHONE_CHANGE_REQUIRES_STEP_UP"
        | "PHONE_VERIFICATION_PROVIDER_REJECTED"
        | "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE"
        | "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
        | "PHONE_VERIFICATION_AMBIGUOUS_RESULT"
        | "IDEMPOTENCY_CONFLICT"
        | "REQUEST_INVALID"
        | "DEPENDENCY_UNAVAILABLE"
        | "WRITE_OUTCOME_UNCERTAIN"
      developmentDiagnostic?: AuthenticaProviderDevelopmentDiagnostic
    }>

export type VerifyPhoneVerificationResult =
  | Readonly<{ ok: true; verifiedAt: string; maskedPhone: string }>
  | Readonly<{
      ok: false
      code: "PHONE_VERIFICATION_RATE_LIMITED"
      retryAfterSeconds: number
    }>
  | Readonly<{
      ok: false
      code:
        | "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND"
        | "PHONE_VERIFICATION_EXPIRED"
        | "PHONE_VERIFICATION_INVALID_CODE"
        | "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED"
        | "PHONE_VERIFICATION_PROVIDER_REJECTED"
        | "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE"
        | "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
        | "PHONE_VERIFICATION_AMBIGUOUS_RESULT"
        | "PHONE_CHANGE_REQUIRES_STEP_UP"
        | "REQUEST_INVALID"
        | "DEPENDENCY_UNAVAILABLE"
        | "WRITE_OUTCOME_UNCERTAIN"
      developmentDiagnostic?: AuthenticaProviderDevelopmentDiagnostic
    }>

function authorityFailure(
  code: PhoneVerificationAuthorityFailure
): "DEPENDENCY_UNAVAILABLE" | "WRITE_OUTCOME_UNCERTAIN" {
  return code === "WRITE_OUTCOME_UNCERTAIN"
    ? "WRITE_OUTCOME_UNCERTAIN"
    : "DEPENDENCY_UNAVAILABLE"
}

function validVerifyInput(input: Readonly<{
  challengeId: unknown
  otp: unknown
}>): input is Readonly<{ challengeId: string; otp: string }> {
  return (
    typeof input.challengeId === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(input.challengeId) &&
    typeof input.otp === "string" &&
    input.otp.length >= 1 &&
    input.otp.length <= 64 &&
    /^[\x21-\x7E]+$/.test(input.otp)
  )
}

function rateLimitFailure(
  decision: Awaited<ReturnType<PhoneVerificationLimiter["check"]>>
):
  | Readonly<{
      ok: false
      code: "PHONE_VERIFICATION_RATE_LIMITED"
      retryAfterSeconds: number
    }>
  | Readonly<{ ok: false; code: "DEPENDENCY_UNAVAILABLE" }>
  | null {
  if (decision.outcome === "allowed") return null
  if (
    decision.outcome === "limited" &&
    Number.isInteger(decision.retryAfterSeconds) &&
    decision.retryAfterSeconds >= 1 &&
    decision.retryAfterSeconds <= 3_600
  ) {
    return {
      ok: false,
      code: "PHONE_VERIFICATION_RATE_LIMITED",
      retryAfterSeconds: decision.retryAfterSeconds,
    }
  }
  return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
}

function optionalProviderReferenceDigest(
  reference: string | undefined,
  dependencies: PhoneVerificationApplicationDependencies
): string | undefined {
  if (!reference) return undefined
  try {
    return dependencies.digestProviderReference(reference)
  } catch {
    // Provider references are optional correlation aids, never verification truth.
    return undefined
  }
}

async function invokeAuthority<T>(
  operation: () => Promise<PhoneVerificationAuthorityResult<T>>
): Promise<PhoneVerificationAuthorityResult<T>> {
  try {
    return await operation()
  } catch {
    return { ok: false, code: "UNAVAILABLE" }
  }
}

async function returnRateLimitFailureWithAudit(
  context: PhoneVerificationCommandContext,
  operation: "SEND" | "VERIFY",
  failureResult:
    | Readonly<{
        ok: false
        code: "PHONE_VERIFICATION_RATE_LIMITED"
        retryAfterSeconds: number
      }>
    | Readonly<{ ok: false; code: "DEPENDENCY_UNAVAILABLE" }>,
  authority: PhoneVerificationAuthority
) {
  if (failureResult.code !== "PHONE_VERIFICATION_RATE_LIMITED") {
    return failureResult
  }
  const recorded = await invokeAuthority(() =>
    authority.recordRateLimitRejected({
      ownerUserId: context.ownerUserId,
      operation,
      requestId: context.requestId,
      correlationId: context.correlationId,
      now: context.now,
    })
  )
  return recorded.ok
    ? failureResult
    : ({ ok: false, code: authorityFailure(recorded.code) } as const)
}

async function returnProviderPreflightFailure(
  context: PhoneVerificationCommandContext,
  operation: "SEND" | "VERIFY",
  dependencies: Pick<
    PhoneVerificationApplicationDependencies,
    "authority" | "provider"
  >
): Promise<
  Readonly<{
    ok: false
    code:
      | "DEPENDENCY_UNAVAILABLE"
      | "WRITE_OUTCOME_UNCERTAIN"
      | "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE"
      | "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR"
  }>
> {
  const reason =
    dependencies.provider.availability === "disabled"
      ? "PROVIDER_DISABLED"
      : "PROVIDER_PROTOCOL_ERROR"
  const recorded = await invokeAuthority(() =>
    dependencies.authority.recordProviderPreflightFailure({
      ownerUserId: context.ownerUserId,
      operation,
      reason,
      requestId: context.requestId,
      correlationId: context.correlationId,
      now: context.now,
    })
  )
  if (!recorded.ok) {
    return { ok: false, code: authorityFailure(recorded.code) }
  }
  return {
    ok: false,
    code:
      reason === "PROVIDER_DISABLED"
        ? "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE"
        : "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
  }
}

function mapSendReplay(
  challenge: PhoneVerificationChallenge
): StartPhoneVerificationResult {
  if (
    challenge.status === "DISPATCHING" ||
    challenge.status === "VERIFYING"
  ) {
    return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
  }
  if (
    challenge.status === "DELIVERY_UNCERTAIN" ||
    challenge.status === "VERIFICATION_UNCERTAIN"
  ) {
    return { ok: false, code: "PHONE_VERIFICATION_AMBIGUOUS_RESULT" }
  }
  if (challenge.status === "PENDING") {
    return {
      ok: true,
      outcome: "PENDING",
      challenge: mapPhoneChallengeToClientView(challenge),
      providerCalled: false,
    }
  }
  return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
}

async function returnChallengeNotCurrentWithAudit(
  context: PhoneVerificationCommandContext,
  authority: PhoneVerificationAuthority
): Promise<VerifyPhoneVerificationResult> {
  const recorded = await invokeAuthority(() =>
    authority.recordChallengeNotCurrent({
      ownerUserId: context.ownerUserId,
      requestId: context.requestId,
      correlationId: context.correlationId,
      now: context.now,
    })
  )
  return recorded.ok
    ? { ok: false, code: "PHONE_VERIFICATION_CHALLENGE_NOT_FOUND" }
    : { ok: false, code: authorityFailure(recorded.code) }
}

/** Owner-only status query. It projects through the canonical pure authority. */
export async function loadAccountPhoneVerificationStatus(
  context: Readonly<{ ownerUserId: InternalUserId; now: Date }>,
  dependencies: Pick<PhoneVerificationApplicationDependencies, "authority">
): Promise<LoadAccountPhoneVerificationStatusResult> {
  const evidence = await invokeAuthority(() =>
    dependencies.authority.findCurrentEvidence({
      ownerUserId: context.ownerUserId,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      now: context.now,
    })
  )
  if (!evidence.ok) {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }

  const challenge = await invokeAuthority(() =>
    dependencies.authority.findCurrentChallenge({
      ownerUserId: context.ownerUserId,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      now: context.now,
    })
  )
  if (!challenge.ok) {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }

  return Object.freeze({
    ok: true,
    value: getAccountPhoneVerificationStatus({
      ownerUserId: context.ownerUserId,
      currentEvidence: evidence.value,
      currentChallenge: challenge.value,
      now: context.now,
    }),
  })
}

export async function startPhoneVerification(
  context: PhoneVerificationCommandContext,
  input: Readonly<{ phone: unknown }>,
  dependencies: PhoneVerificationApplicationDependencies
): Promise<StartPhoneVerificationResult> {
  const normalized = normalizeSaudiAccountPhone(input.phone)
  if (!normalized.ok) return normalized

  const idempotencyKeyFingerprint = context.idempotencyKeyFingerprint
  if (
    typeof idempotencyKeyFingerprint !== "string" ||
    !/^[a-f0-9]{64}$/u.test(idempotencyKeyFingerprint)
  ) {
    return { ok: false, code: "REQUEST_INVALID" }
  }

  let phoneDigest: string
  let requestDigest: string
  try {
    phoneDigest = dependencies.digest(
      phoneDigestInput(normalized.canonicalPhone)
    )
    requestDigest = dependencies.digest(
      `phone-send-request:v1\0${phoneDigest}`
    )
  } catch {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }

  const current = await invokeAuthority(() =>
    dependencies.authority.findCurrentEvidence({
      ownerUserId: context.ownerUserId,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      now: context.now,
    })
  )
  if (!current.ok) return { ok: false, code: authorityFailure(current.code) }

  const target = classifyAccountPhoneVerificationTarget(current.value, {
    ownerUserId: context.ownerUserId,
    targetCanonicalPhoneDigest: phoneDigest,
    now: context.now,
  })
  if (target === "SAME_PHONE_ALREADY_VERIFIED") {
    return {
      ok: true,
      outcome: "VERIFIED",
      maskedPhone: current.value!.maskedPhone,
      verifiedAt: current.value!.verifiedAt.toISOString(),
      providerCalled: false,
    }
  }
  if (target === "PHONE_CHANGE_REQUIRES_STEP_UP") {
    const recorded = await invokeAuthority(() =>
      dependencies.authority.recordPhoneChangeBlocked({
        ownerUserId: context.ownerUserId,
        requestId: context.requestId,
        correlationId: context.correlationId,
        now: context.now,
      })
    )
    if (!recorded.ok) {
      return { ok: false, code: authorityFailure(recorded.code) }
    }
    return { ok: false, code: "PHONE_CHANGE_REQUIRES_STEP_UP" }
  }

  const replay = await invokeAuthority(() =>
    dependencies.authority.findSendReplay({
      ownerUserId: context.ownerUserId,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      idempotencyKeyFingerprint,
      requestDigest,
      now: context.now,
    })
  )
  if (!replay.ok) {
    return replay.code === "IDEMPOTENCY_CONFLICT"
      ? { ok: false, code: "IDEMPOTENCY_CONFLICT" }
      : { ok: false, code: authorityFailure(replay.code) }
  }
  if (replay.value) return mapSendReplay(replay.value)

  if (dependencies.provider.availability !== "available") {
    return returnProviderPreflightFailure(context, "SEND", dependencies)
  }

  let limit: Awaited<ReturnType<PhoneVerificationLimiter["check"]>>
  try {
    limit = await dependencies.limiter.check({
      action: "start",
      ownerUserId: context.ownerUserId,
      networkDigest: context.networkDigest,
      phoneDigest,
      credentialBindingDigest: context.credentialBinding.referenceDigest,
      now: context.now,
    })
  } catch {
    limit = { outcome: "unavailable" }
  }
  const limitFailure = rateLimitFailure(limit)
  if (limitFailure) {
    return returnRateLimitFailureWithAudit(
      context,
      "SEND",
      limitFailure,
      dependencies.authority
    )
  }

  let challengeId: string
  let restrictedPhone: FieldEncryptionEnvelopeV1
  try {
    challengeId = dependencies.createId()
    restrictedPhone = dependencies.encrypt(normalized.canonicalPhone)
  } catch {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }
  const expiresAt = new Date(context.now.getTime() + PHONE_CHALLENGE_TTL_MS)
  const challenge: PhoneVerificationChallenge = Object.freeze({
    challengeId,
    ownerUserId: context.ownerUserId,
    purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
    canonicalPhoneDigest: phoneDigest,
    phoneDigestVersion: PHONE_DIGEST_VERSION,
    restrictedPhone,
    maskedPhone: maskSaudiAccountPhone(normalized.canonicalPhone),
    channel: "sms",
    credentialBinding: context.credentialBinding,
    status: "DISPATCHING",
    createdAt: context.now,
    expiresAt,
    // Provider invalidation semantics are unproven. A replacement send is not
    // eligible until this challenge is synchronously expired.
    resendAfter: expiresAt,
    attemptCount: 0,
    maxAttempts: PHONE_MAX_VERIFY_ATTEMPTS,
    purgeAfter: calculatePhoneChallengePurgeAfter({ expiresAt }),
    version: 1,
  })

  const begun = await invokeAuthority(() =>
    dependencies.authority.beginChallenge({
      challenge,
      idempotencyKeyFingerprint,
      requestDigest,
      requestId: context.requestId,
      correlationId: context.correlationId,
    })
  )
  if (!begun.ok) {
    if (begun.code === "IDEMPOTENCY_CONFLICT") {
      return { ok: false, code: "IDEMPOTENCY_CONFLICT" }
    }
    if (begun.code === "PHONE_CHANGE_REQUIRES_STEP_UP") {
      return { ok: false, code: "PHONE_CHANGE_REQUIRES_STEP_UP" }
    }
    if (begun.code === "ALREADY_VERIFIED") {
      const replay = await invokeAuthority(() =>
        dependencies.authority.findCurrentEvidence({
          ownerUserId: context.ownerUserId,
          purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
          now: context.now,
        })
      )
      if (
        replay.ok &&
        classifyAccountPhoneVerificationTarget(replay.value, {
          ownerUserId: context.ownerUserId,
          targetCanonicalPhoneDigest: phoneDigest,
          now: context.now,
        }) === "SAME_PHONE_ALREADY_VERIFIED"
      ) {
        return {
          ok: true,
          outcome: "VERIFIED",
          maskedPhone: replay.value!.maskedPhone,
          verifiedAt: replay.value!.verifiedAt.toISOString(),
          providerCalled: false,
        }
      }
      return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
    }
    return { ok: false, code: authorityFailure(begun.code) }
  }
  if (!begun.value.created) {
    return mapSendReplay(begun.value.challenge)
  }

  let providerResult
  try {
    providerResult = await dependencies.provider.sendOtp({
      challengeId,
      canonicalPhone: normalized.canonicalPhone,
      channel: "sms",
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
    })
  } catch {
    providerResult = { outcome: "ambiguous_result" } as const
  }

  const targetStatus =
    providerResult.outcome === "accepted"
      ? "PENDING"
      : providerResult.outcome === "ambiguous_result" ||
          providerResult.outcome === "provider_protocol_error"
        ? "DELIVERY_UNCERTAIN"
        : "CANCELLED"
  const sendReason =
    providerResult.outcome === "accepted"
      ? "ACCEPTED"
      : providerResult.outcome === "validation_rejected"
        ? "VALIDATION_REJECTED"
        : providerResult.outcome === "rate_limited"
          ? "RATE_LIMITED"
          : providerResult.outcome === "provider_unavailable"
            ? "PROVIDER_UNAVAILABLE"
            : providerResult.outcome === "provider_protocol_error" ||
                providerResult.outcome === "provider_configuration_error"
              ? "PROVIDER_PROTOCOL_ERROR"
              : "AMBIGUOUS_RESULT"
  const recorded = await invokeAuthority(() =>
    dependencies.authority.recordSendOutcome({
      ownerUserId: context.ownerUserId,
      challengeId,
      expectedVersion: begun.value.challenge.version,
      outcome: targetStatus,
      reason: sendReason,
      now: context.now,
      providerReferenceDigest: optionalProviderReferenceDigest(
        providerResult.outcome === "accepted"
          ? providerResult.providerReference
          : undefined,
        dependencies
      ),
      requestId: context.requestId,
      correlationId: context.correlationId,
    })
  )
  if (!recorded.ok) {
    // A provider call happened. Local persistence failure is never advertised
    // as a safely retryable dependency outage because another send may occur.
    return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
  }

  if (providerResult.outcome === "validation_rejected") {
    return { ok: false, code: "PHONE_VERIFICATION_PROVIDER_REJECTED" }
  }
  if (providerResult.outcome === "rate_limited") {
    const retryAfterSeconds = providerResult.retryAfterSeconds
    if (
      Number.isInteger(retryAfterSeconds) &&
      retryAfterSeconds! >= 1 &&
      retryAfterSeconds! <= 3_600
    ) {
      return {
        ok: false,
        code: "PHONE_VERIFICATION_RATE_LIMITED",
        retryAfterSeconds: retryAfterSeconds!,
      }
    }
    return { ok: false, code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE" }
  }
  if (providerResult.outcome === "provider_unavailable") {
    return { ok: false, code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE" }
  }
  if (
    providerResult.outcome === "provider_protocol_error" ||
    providerResult.outcome === "provider_configuration_error"
  ) {
    return {
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
      ...(providerResult.outcome === "provider_protocol_error" &&
      providerResult.developmentDiagnostic
        ? { developmentDiagnostic: providerResult.developmentDiagnostic }
        : {}),
    }
  }
  if (providerResult.outcome === "ambiguous_result") {
    return { ok: false, code: "PHONE_VERIFICATION_AMBIGUOUS_RESULT" }
  }

  return {
    ok: true,
    outcome: "PENDING",
    challenge: mapPhoneChallengeToClientView(recorded.value),
    providerCalled: true,
  }
}

export async function verifyPhoneVerification(
  context: PhoneVerificationCommandContext,
  input: Readonly<{ challengeId: unknown; otp: unknown }>,
  dependencies: PhoneVerificationApplicationDependencies
): Promise<VerifyPhoneVerificationResult> {
  if (!validVerifyInput(input)) return { ok: false, code: "REQUEST_INVALID" }

  let challengeDigest: string
  try {
    challengeDigest = dependencies.digest(
      `phone-challenge:v1\0${input.challengeId}`
    )
  } catch {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }
  let lookupLimit: Awaited<ReturnType<PhoneVerificationLimiter["check"]>>
  try {
    lookupLimit = await dependencies.limiter.check({
      action: "verify_lookup",
      ownerUserId: context.ownerUserId,
      networkDigest: context.networkDigest,
      challengeDigest,
      credentialBindingDigest: context.credentialBinding.referenceDigest,
      now: context.now,
    })
  } catch {
    lookupLimit = { outcome: "unavailable" }
  }
  const lookupLimitFailure = rateLimitFailure(lookupLimit)
  if (lookupLimitFailure) {
    return returnRateLimitFailureWithAudit(
      context,
      "VERIFY",
      lookupLimitFailure,
      dependencies.authority
    )
  }

  const rateChallenge = await invokeAuthority(() =>
    dependencies.authority.findChallengeForRateLimit({
      ownerUserId: context.ownerUserId,
      challengeId: input.challengeId,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      credentialBinding: context.credentialBinding,
    })
  )
  if (!rateChallenge.ok) {
    if (
      rateChallenge.code === "NOT_FOUND" ||
      rateChallenge.code === "STATE_CONFLICT"
    ) {
      return returnChallengeNotCurrentWithAudit(context, dependencies.authority)
    }
    return { ok: false, code: authorityFailure(rateChallenge.code) }
  }

  if (rateChallenge.value.status === "VERIFIED") {
    const replay = await invokeAuthority(() =>
      dependencies.authority.findVerifiedReplay({
        ownerUserId: context.ownerUserId,
        challengeId: input.challengeId,
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        credentialBinding: context.credentialBinding,
        now: context.now,
      })
    )
    if (!replay.ok) {
      return { ok: false, code: authorityFailure(replay.code) }
    }
    if (!replay.value) {
      return returnChallengeNotCurrentWithAudit(
        context,
        dependencies.authority
      )
    }
    return {
      ok: true,
      verifiedAt: replay.value.verifiedAt.toISOString(),
      maskedPhone: replay.value.maskedPhone,
    }
  }
  if (rateChallenge.value.status === "EXPIRED") {
    return { ok: false, code: "PHONE_VERIFICATION_EXPIRED" }
  }
  if (rateChallenge.value.status === "ATTEMPTS_EXHAUSTED") {
    return { ok: false, code: "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED" }
  }
  if (rateChallenge.value.status === "VERIFICATION_UNCERTAIN") {
    return { ok: false, code: "PHONE_VERIFICATION_AMBIGUOUS_RESULT" }
  }
  if (rateChallenge.value.status !== "PENDING") {
    return returnChallengeNotCurrentWithAudit(context, dependencies.authority)
  }
  if (dependencies.provider.availability !== "available") {
    return returnProviderPreflightFailure(context, "VERIFY", dependencies)
  }
  let limit: Awaited<ReturnType<PhoneVerificationLimiter["check"]>>
  try {
    limit = await dependencies.limiter.check({
      action: "verify",
      ownerUserId: context.ownerUserId,
      networkDigest: context.networkDigest,
      phoneDigest: rateChallenge.value.canonicalPhoneDigest,
      credentialBindingDigest: context.credentialBinding.referenceDigest,
      now: context.now,
    })
  } catch {
    limit = { outcome: "unavailable" }
  }
  const limitFailure = rateLimitFailure(limit)
  if (limitFailure) {
    return returnRateLimitFailureWithAudit(
      context,
      "VERIFY",
      limitFailure,
      dependencies.authority
    )
  }

  let verificationAttemptId: string
  try {
    verificationAttemptId = dependencies.createId()
  } catch {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }

  const reserved = await invokeAuthority(() =>
    dependencies.authority.reserveVerificationAttempt({
      ownerUserId: context.ownerUserId,
      challengeId: input.challengeId,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      credentialBinding: context.credentialBinding,
      verificationAttemptId,
      now: context.now,
      requestId: context.requestId,
      correlationId: context.correlationId,
    })
  )
  if (!reserved.ok) {
    if (reserved.code === "EXPIRED") {
      return { ok: false, code: "PHONE_VERIFICATION_EXPIRED" }
    }
    if (reserved.code === "ATTEMPTS_EXHAUSTED") {
      return { ok: false, code: "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED" }
    }
    if (reserved.code === "NOT_FOUND" || reserved.code === "STATE_CONFLICT") {
      const replay = await invokeAuthority(() =>
        dependencies.authority.findVerifiedReplay({
          ownerUserId: context.ownerUserId,
          challengeId: input.challengeId,
          purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
          credentialBinding: context.credentialBinding,
          now: context.now,
        })
      )
      if (replay.ok && replay.value) {
        return {
          ok: true,
          verifiedAt: replay.value.verifiedAt.toISOString(),
          maskedPhone: replay.value.maskedPhone,
        }
      }
      if (!replay.ok && replay.code !== "NOT_FOUND") {
        return { ok: false, code: authorityFailure(replay.code) }
      }
      return returnChallengeNotCurrentWithAudit(
        context,
        dependencies.authority
      )
    }
    return { ok: false, code: authorityFailure(reserved.code) }
  }

  const challenge = reserved.value.challenge

  let providerResult
  try {
    providerResult = await dependencies.provider.verifyOtp({
      challengeId: input.challengeId,
      canonicalPhone: reserved.value.canonicalPhone,
      otp: input.otp,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
    })
  } catch {
    providerResult = { outcome: "ambiguous_result" } as const
  }

  let providerCompletedAt = context.now
  try {
    const sampledNow = dependencies.now()
    if (
      !(sampledNow instanceof Date) ||
      !Number.isFinite(sampledNow.getTime())
    ) {
      throw new TypeError("Phone verification clock returned an invalid date")
    }
    providerCompletedAt = new Date(
      Math.max(context.now.getTime(), sampledNow.getTime())
    )
  } catch {
    // A structurally positive provider result cannot become account truth when
    // JNBK cannot prove that it completed inside the local challenge window.
    providerResult = { outcome: "ambiguous_result" } as const
  }

  if (providerResult.outcome === "verified") {
    const completed = await invokeAuthority(() =>
      dependencies.authority.completeVerification({
        ownerUserId: context.ownerUserId,
        challengeId: input.challengeId,
        expectedVersion: challenge.version,
        verificationAttemptId,
        verifiedAt: providerCompletedAt,
        requestId: context.requestId,
        correlationId: context.correlationId,
        providerReferenceDigest: optionalProviderReferenceDigest(
          providerResult.providerReference,
          dependencies
        ),
      })
    )
    if (!completed.ok) {
      if (completed.code === "EXPIRED") {
        return { ok: false, code: "PHONE_VERIFICATION_EXPIRED" }
      }
      if (completed.code === "PHONE_CHANGE_REQUIRES_STEP_UP") {
        return { ok: false, code: "PHONE_CHANGE_REQUIRES_STEP_UP" }
      }
      return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
    }
    return {
      ok: true,
      verifiedAt: completed.value.evidence.verifiedAt.toISOString(),
      maskedPhone: completed.value.evidence.maskedPhone,
    }
  }

  const failureOutcome =
    providerResult.outcome === "invalid_code"
      ? "INVALID_CODE"
      : providerResult.outcome === "validation_rejected"
        ? "UNCLASSIFIED_REJECTION"
        : providerResult.outcome === "expired"
          ? "EXPIRED"
          : providerResult.outcome === "provider_configuration_error"
            ? "PROVIDER_CONFIGURATION_FAILURE"
            : providerResult.outcome === "ambiguous_result" ||
                providerResult.outcome === "provider_protocol_error"
              ? "VERIFICATION_UNCERTAIN"
              : "RETRYABLE_PROVIDER_FAILURE"
  const failureReason =
    providerResult.outcome === "invalid_code"
      ? "INVALID_CODE"
      : providerResult.outcome === "validation_rejected"
        ? "VALIDATION_REJECTED"
        : providerResult.outcome === "expired"
          ? "EXPIRED"
          : providerResult.outcome === "rate_limited"
            ? "RATE_LIMITED"
            : providerResult.outcome === "provider_unavailable"
              ? "PROVIDER_UNAVAILABLE"
              : providerResult.outcome === "provider_protocol_error" ||
                  providerResult.outcome === "provider_configuration_error"
                ? "PROVIDER_PROTOCOL_ERROR"
                : "AMBIGUOUS_RESULT"
  const failure = await invokeAuthority(() =>
    dependencies.authority.recordVerificationFailure({
      ownerUserId: context.ownerUserId,
      challengeId: input.challengeId,
      expectedVersion: challenge.version,
      outcome: failureOutcome,
      reason: failureReason,
      verificationAttemptId,
      now: providerCompletedAt,
      requestId: context.requestId,
      correlationId: context.correlationId,
    })
  )
  if (!failure.ok) {
    return { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
  }

  const exhausted = failure.value.status === "ATTEMPTS_EXHAUSTED"
  if (exhausted) {
    return { ok: false, code: "PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED" }
  }
  if (providerResult.outcome === "expired") {
    return { ok: false, code: "PHONE_VERIFICATION_EXPIRED" }
  }
  if (providerResult.outcome === "rate_limited") {
    const retryAfterSeconds = providerResult.retryAfterSeconds
    if (
      Number.isInteger(retryAfterSeconds) &&
      retryAfterSeconds! >= 1 &&
      retryAfterSeconds! <= 3_600
    ) {
      return {
        ok: false,
        code: "PHONE_VERIFICATION_RATE_LIMITED",
        retryAfterSeconds: retryAfterSeconds!,
      }
    }
    return { ok: false, code: "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE" }
  }
  if (
    providerResult.outcome === "provider_protocol_error" ||
    providerResult.outcome === "provider_configuration_error"
  ) {
    return {
      ok: false,
      code: "PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR",
      ...(providerResult.outcome === "provider_protocol_error" &&
      providerResult.developmentDiagnostic
        ? { developmentDiagnostic: providerResult.developmentDiagnostic }
        : {}),
    }
  }
  if (providerResult.outcome === "ambiguous_result") {
    return { ok: false, code: "PHONE_VERIFICATION_AMBIGUOUS_RESULT" }
  }
  if (providerResult.outcome === "validation_rejected") {
    return { ok: false, code: "PHONE_VERIFICATION_PROVIDER_REJECTED" }
  }
  return {
    ok: false,
    code:
      providerResult.outcome === "invalid_code"
        ? "PHONE_VERIFICATION_INVALID_CODE"
        : "PHONE_VERIFICATION_PROVIDER_UNAVAILABLE",
  }
}
