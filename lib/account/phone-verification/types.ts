import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import type { FieldEncryptionEnvelopeV1 } from "@/lib/security/field-encryption"

import type { PhoneVerificationPurpose } from "@/lib/account/phone-verification/phone"

export const PHONE_DIGEST_VERSION = 1 as const
export const PHONE_EVIDENCE_VERSION = 1 as const
export const PHONE_CHALLENGE_TTL_MS = 5 * 60 * 1000
export const PHONE_MAX_VERIFY_ATTEMPTS = 5

export type PhoneVerificationChannel = "sms"

export type PhoneVerificationChallengeStatus =
  | "DISPATCHING"
  | "PENDING"
  | "VERIFYING"
  | "DELIVERY_UNCERTAIN"
  | "VERIFICATION_UNCERTAIN"
  | "VERIFIED"
  | "EXPIRED"
  | "ATTEMPTS_EXHAUSTED"
  | "SUPERSEDED"
  | "CANCELLED"

export type PhoneVerificationEvidenceStatus =
  | "CURRENT"
  | "SUPERSEDED"
  | "REVOKED"
  | "EXPIRED"

export type PhoneCredentialBinding = Readonly<{
  type: "WEB_SESSION" | "MOBILE_DEVICE_SESSION"
  referenceDigest: string
}>

export type PhoneVerificationChallenge = Readonly<{
  challengeId: string
  ownerUserId: InternalUserId
  purpose: PhoneVerificationPurpose
  canonicalPhoneDigest: string
  phoneDigestVersion: typeof PHONE_DIGEST_VERSION
  restrictedPhone: FieldEncryptionEnvelopeV1
  maskedPhone: string
  channel: PhoneVerificationChannel
  credentialBinding: PhoneCredentialBinding
  status: PhoneVerificationChallengeStatus
  createdAt: Date
  expiresAt: Date
  resendAfter: Date
  attemptCount: number
  maxAttempts: number
  /** Stable reservation identity for unknown-commit and verify-race recovery. */
  verificationAttemptId?: string
  consumedAt?: Date
  terminalAt?: Date
  supersededAt?: Date
  providerReferenceDigest?: string
  purgeAfter?: Date
  version: number
}>

export type PhoneVerificationEvidence = Readonly<{
  evidenceId: string
  challengeId: string
  ownerUserId: InternalUserId
  purpose: PhoneVerificationPurpose
  canonicalPhoneDigest: string
  phoneDigestVersion: typeof PHONE_DIGEST_VERSION
  maskedPhone: string
  source: "authentica"
  credentialBinding: PhoneCredentialBinding
  status: PhoneVerificationEvidenceStatus
  verifiedAt: Date
  expiresAt?: Date
  supersededAt?: Date
  revokedAt?: Date
  providerReferenceDigest?: string
  evidenceVersion: typeof PHONE_EVIDENCE_VERSION
  purgeAfter?: Date
  version: number
}>

export type PhoneChallengeClientView = Readonly<{
  challengeId: string
  purpose: PhoneVerificationPurpose
  status: PhoneVerificationChallengeStatus
  maskedPhone: string
  expiresAt: string
  resendAfter: string
  attemptsRemaining: number
}>

export function mapPhoneChallengeToClientView(
  challenge: PhoneVerificationChallenge
): PhoneChallengeClientView {
  return Object.freeze({
    challengeId: challenge.challengeId,
    purpose: challenge.purpose,
    status: challenge.status,
    maskedPhone: challenge.maskedPhone,
    expiresAt: challenge.expiresAt.toISOString(),
    resendAfter: challenge.resendAfter.toISOString(),
    attemptsRemaining: Math.max(
      0,
      challenge.maxAttempts - challenge.attemptCount
    ),
  })
}

export function hasCurrentPhoneEvidence(
  evidence: PhoneVerificationEvidence | null,
  input: Readonly<{
    ownerUserId: InternalUserId
    purpose: PhoneVerificationPurpose
    canonicalPhoneDigest: string
    now: Date
  }>
): boolean {
  if (!Number.isFinite(input.now.getTime())) return false
  return Boolean(
    evidence &&
      evidence.status === "CURRENT" &&
      evidence.source === "authentica" &&
      evidence.phoneDigestVersion === PHONE_DIGEST_VERSION &&
      evidence.evidenceVersion === PHONE_EVIDENCE_VERSION &&
      evidence.ownerUserId === input.ownerUserId &&
      evidence.purpose === input.purpose &&
      evidence.canonicalPhoneDigest === input.canonicalPhoneDigest &&
      (!evidence.expiresAt || evidence.expiresAt.getTime() > input.now.getTime())
  )
}
