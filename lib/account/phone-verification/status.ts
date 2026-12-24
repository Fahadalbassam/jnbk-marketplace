import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"

import { ACCOUNT_PRIMARY_PHONE_PURPOSE } from "@/lib/account/phone-verification/phone"
import {
  getPhoneChallengeRetryAfterSeconds,
  isCurrentPhoneChallenge,
} from "@/lib/account/phone-verification/policy"
import {
  hasCurrentPhoneEvidence,
  type PhoneVerificationChallenge,
  type PhoneVerificationEvidence,
} from "@/lib/account/phone-verification/types"

export type AccountPhoneVerificationStatusDto =
  | Readonly<{
      status: "UNVERIFIED"
      canSend: true
    }>
  | Readonly<{
      status: "PENDING"
      canSend: false
      pendingMaskedPhone?: string
      retryAfterSeconds: number
      challengeExpiresAt: string
    }>
  | Readonly<{
      status: "VERIFIED"
      canSend: false
      maskedPhone?: string
      verifiedAt?: string
      pendingMaskedPhone?: string
      retryAfterSeconds?: number
      challengeExpiresAt?: string
      requiresStepUp?: true
    }>

export type AccountPhoneTargetClassification =
  | "FIRST_TIME_VERIFICATION_ALLOWED"
  | "SAME_PHONE_ALREADY_VERIFIED"
  | "PHONE_CHANGE_REQUIRES_STEP_UP"

const SAFE_SAUDI_PHONE_MASK = /^\+9665\*{4}[0-9]{4}$/

function safeMask(value: string): string | undefined {
  return SAFE_SAUDI_PHONE_MASK.test(value) ? value : undefined
}

function safeIso(value: Date): string | undefined {
  return Number.isFinite(value.getTime()) ? value.toISOString() : undefined
}

function isCurrentEvidenceForOwner(
  evidence: PhoneVerificationEvidence | null,
  input: Readonly<{ ownerUserId: InternalUserId; now: Date }>
): evidence is PhoneVerificationEvidence {
  return Boolean(
    evidence &&
      hasCurrentPhoneEvidence(evidence, {
        ownerUserId: input.ownerUserId,
        purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
        canonicalPhoneDigest: evidence.canonicalPhoneDigest,
        now: input.now,
      })
  )
}

function currentOwnedChallenge(
  challenge: PhoneVerificationChallenge | null,
  input: Readonly<{ ownerUserId: InternalUserId; now: Date }>
): PhoneVerificationChallenge | null {
  if (
    !challenge ||
    challenge.ownerUserId !== input.ownerUserId ||
    challenge.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
    !isCurrentPhoneChallenge({
      status: challenge.status,
      expiresAt: challenge.expiresAt,
      now: input.now,
    })
  ) {
    return null
  }
  return challenge
}

/** Canonical pure authority for future publication preflight consumers. */
export function isAccountPhoneVerifiedForCurrentPhone(
  evidence: PhoneVerificationEvidence | null,
  input: Readonly<{
    ownerUserId: InternalUserId
    canonicalPhoneDigest: string
    now: Date
  }>
): boolean {
  return hasCurrentPhoneEvidence(evidence, {
    ownerUserId: input.ownerUserId,
    purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
    canonicalPhoneDigest: input.canonicalPhoneDigest,
    now: input.now,
  })
}

/**
 * Separates first-time verification from phone replacement. Until an
 * authoritative step-up mechanism exists, a different verified phone is a
 * stable fail-closed result.
 */
export function classifyAccountPhoneVerificationTarget(
  evidence: PhoneVerificationEvidence | null,
  input: Readonly<{
    ownerUserId: InternalUserId
    targetCanonicalPhoneDigest: string
    now: Date
  }>
): AccountPhoneTargetClassification {
  if (!isCurrentEvidenceForOwner(evidence, input)) {
    return "FIRST_TIME_VERIFICATION_ALLOWED"
  }
  return isAccountPhoneVerifiedForCurrentPhone(evidence, {
    ownerUserId: input.ownerUserId,
    canonicalPhoneDigest: input.targetCanonicalPhoneDigest,
    now: input.now,
  })
    ? "SAME_PHONE_ALREADY_VERIFIED"
    : "PHONE_CHANGE_REQUIRES_STEP_UP"
}

/**
 * Projects only owner-safe, masked status. It intentionally omits challenge
 * identity, phone digests, provider references, credential bindings, and the
 * encrypted phone envelope.
 */
export function getAccountPhoneVerificationStatus(input: Readonly<{
  ownerUserId: InternalUserId
  currentEvidence: PhoneVerificationEvidence | null
  currentChallenge: PhoneVerificationChallenge | null
  now: Date
}>): AccountPhoneVerificationStatusDto {
  const evidence = isCurrentEvidenceForOwner(input.currentEvidence, input)
    ? input.currentEvidence
    : null
  const challenge = currentOwnedChallenge(input.currentChallenge, input)

  if (evidence) {
    const retryAfterSeconds = challenge
      ? getPhoneChallengeRetryAfterSeconds({
          status: challenge.status,
          expiresAt: challenge.expiresAt,
          now: input.now,
        })
      : null
    const differentPendingPhone = Boolean(
      challenge &&
        challenge.canonicalPhoneDigest !== evidence.canonicalPhoneDigest
    )
    return Object.freeze({
      status: "VERIFIED",
      canSend: false,
      ...(safeMask(evidence.maskedPhone)
        ? { maskedPhone: safeMask(evidence.maskedPhone) }
        : {}),
      ...(safeIso(evidence.verifiedAt)
        ? { verifiedAt: safeIso(evidence.verifiedAt) }
        : {}),
      ...(differentPendingPhone && challenge && safeMask(challenge.maskedPhone)
        ? { pendingMaskedPhone: safeMask(challenge.maskedPhone) }
        : {}),
      ...(differentPendingPhone && retryAfterSeconds !== null
        ? { retryAfterSeconds }
        : {}),
      ...(differentPendingPhone && challenge
        ? { challengeExpiresAt: challenge.expiresAt.toISOString() }
        : {}),
      ...(differentPendingPhone ? { requiresStepUp: true as const } : {}),
    })
  }

  if (challenge) {
    const retryAfterSeconds = getPhoneChallengeRetryAfterSeconds({
      status: challenge.status,
      expiresAt: challenge.expiresAt,
      now: input.now,
    })
    // currentOwnedChallenge already proved this is live, so the delay exists.
    if (retryAfterSeconds === null) {
      return Object.freeze({ status: "UNVERIFIED", canSend: true })
    }
    return Object.freeze({
      status: "PENDING",
      canSend: false,
      ...(safeMask(challenge.maskedPhone)
        ? { pendingMaskedPhone: safeMask(challenge.maskedPhone) }
        : {}),
      retryAfterSeconds,
      challengeExpiresAt: challenge.expiresAt.toISOString(),
    })
  }

  return Object.freeze({ status: "UNVERIFIED", canSend: true })
}
