import "server-only"

import { timingSafeEqual } from "node:crypto"

import {
  ACCOUNT_PRIMARY_PHONE_PURPOSE,
  maskSaudiAccountPhone,
  normalizeSaudiAccountPhone,
  phoneDigestInput,
} from "@/lib/account/phone-verification/phone"
import {
  ACTIVE_PHONE_CHALLENGE_STATUSES,
  ACCOUNT_PHONE_CHALLENGE_VALIDITY_MS,
  ACCOUNT_PHONE_MAX_VERIFY_ATTEMPTS,
  TERMINAL_PHONE_CHALLENGE_STATUSES,
  calculatePhoneChallengePurgeAfter,
} from "@/lib/account/phone-verification/policy"
import {
  PHONE_DIGEST_VERSION,
  PHONE_EVIDENCE_VERSION,
  type PhoneCredentialBinding,
  type PhoneVerificationChallenge,
  type PhoneVerificationChallengeStatus,
  type PhoneVerificationEvidence,
  type PhoneVerificationEvidenceStatus,
} from "@/lib/account/phone-verification/types"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { FieldEncryptionEnvelopeV1 } from "@/lib/security/field-encryption"

const OPAQUE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u
const HEX_DIGEST_PATTERN = /^[a-f0-9]{64}$/u
const MASK_PATTERN = /^\+9665\*{4}[0-9]{4}$/u
const CHALLENGE_STATUS_SET = new Set<PhoneVerificationChallengeStatus>([
  ...ACTIVE_PHONE_CHALLENGE_STATUSES,
  ...TERMINAL_PHONE_CHALLENGE_STATUSES,
])
const EVIDENCE_STATUS_SET = new Set<PhoneVerificationEvidenceStatus>([
  "CURRENT",
  "SUPERSEDED",
  "REVOKED",
  "EXPIRED",
])
const UNCERTAIN_CHALLENGE_STATUS_SET = new Set<PhoneVerificationChallengeStatus>([
  "DELIVERY_UNCERTAIN",
  "VERIFICATION_UNCERTAIN",
])
const CHALLENGE_KEYS = new Set([
  "challengeId",
  "ownerUserId",
  "purpose",
  "canonicalPhoneDigest",
  "phoneDigestVersion",
  "restrictedPhone",
  "maskedPhone",
  "channel",
  "credentialBinding",
  "status",
  "createdAt",
  "expiresAt",
  "resendAfter",
  "attemptCount",
  "maxAttempts",
  "verificationAttemptId",
  "consumedAt",
  "terminalAt",
  "supersededAt",
  "providerReferenceDigest",
  "purgeAfter",
  "version",
])
const EVIDENCE_KEYS = new Set([
  "evidenceId",
  "challengeId",
  "ownerUserId",
  "purpose",
  "canonicalPhoneDigest",
  "phoneDigestVersion",
  "maskedPhone",
  "source",
  "credentialBinding",
  "status",
  "verifiedAt",
  "expiresAt",
  "supersededAt",
  "revokedAt",
  "providerReferenceDigest",
  "evidenceVersion",
  "purgeAfter",
  "version",
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>
): boolean {
  return Reflect.ownKeys(value).every(
    (key) => typeof key === "string" && allowed.has(key)
  )
}

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function hasValidCredentialBinding(
  value: unknown
): value is PhoneCredentialBinding {
  return (
    isRecord(value) &&
    (value.type === "WEB_SESSION" || value.type === "MOBILE_DEVICE_SESSION") &&
    typeof value.referenceDigest === "string" &&
    HEX_DIGEST_PATTERN.test(value.referenceDigest)
  )
}

function hasValidEnvelope(value: unknown): value is FieldEncryptionEnvelopeV1 {
  return (
    isRecord(value) &&
    value.format === "jnbk-field-v1" &&
    value.keyVersion === 1 &&
    typeof value.iv === "string" &&
    value.iv.length > 0 &&
    typeof value.ciphertext === "string" &&
    value.ciphertext.length > 0 &&
    typeof value.tag === "string" &&
    value.tag.length > 0
  )
}

function optionalDigest(value: unknown): boolean {
  return value === undefined ||
    (typeof value === "string" && HEX_DIGEST_PATTERN.test(value))
}

function optionalDate(value: unknown): boolean {
  return value === undefined || isValidDate(value)
}

function datesEqual(left: Date, right: Date): boolean {
  return left.getTime() === right.getTime()
}

function requiresTerminalTimestamp(
  status: PhoneVerificationChallengeStatus
): boolean {
  return (
    TERMINAL_PHONE_CHALLENGE_STATUSES.includes(
      status as (typeof TERMINAL_PHONE_CHALLENGE_STATUSES)[number]
    ) || UNCERTAIN_CHALLENGE_STATUS_SET.has(status)
  )
}

export function isValidPhoneVerificationChallenge(
  value: unknown
): value is PhoneVerificationChallenge {
  if (!isRecord(value)) return false
  if (!hasOnlyKeys(value, CHALLENGE_KEYS)) return false
  try {
    parseInternalUserId(value.ownerUserId)
  } catch {
    return false
  }
  if (
    typeof value.challengeId !== "string" ||
    !OPAQUE_ID_PATTERN.test(value.challengeId) ||
    value.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
    typeof value.canonicalPhoneDigest !== "string" ||
    !HEX_DIGEST_PATTERN.test(value.canonicalPhoneDigest) ||
    value.phoneDigestVersion !== PHONE_DIGEST_VERSION ||
    !hasValidEnvelope(value.restrictedPhone) ||
    typeof value.maskedPhone !== "string" ||
    !MASK_PATTERN.test(value.maskedPhone) ||
    value.channel !== "sms" ||
    !hasValidCredentialBinding(value.credentialBinding) ||
    typeof value.status !== "string" ||
    !CHALLENGE_STATUS_SET.has(value.status as PhoneVerificationChallengeStatus) ||
    !isValidDate(value.createdAt) ||
    !isValidDate(value.expiresAt) ||
    !isValidDate(value.resendAfter) ||
    !Number.isSafeInteger(value.attemptCount) ||
    (value.attemptCount as number) < 0 ||
    (value.attemptCount as number) > ACCOUNT_PHONE_MAX_VERIFY_ATTEMPTS ||
    value.maxAttempts !== ACCOUNT_PHONE_MAX_VERIFY_ATTEMPTS ||
    !optionalDigest(value.providerReferenceDigest) ||
    !optionalDate(value.consumedAt) ||
    !optionalDate(value.terminalAt) ||
    !optionalDate(value.supersededAt) ||
    !isValidDate(value.purgeAfter) ||
    !Number.isSafeInteger(value.version) ||
    (value.version as number) < 1 ||
    (value.verificationAttemptId !== undefined &&
      (typeof value.verificationAttemptId !== "string" ||
        !OPAQUE_ID_PATTERN.test(value.verificationAttemptId)))
  ) {
    return false
  }

  const createdAt = value.createdAt as Date
  const expiresAt = value.expiresAt as Date
  const resendAfter = value.resendAfter as Date
  const status = value.status as PhoneVerificationChallengeStatus
  const terminalAt = value.terminalAt as Date | undefined
  if (
    expiresAt.getTime() <= createdAt.getTime() ||
    expiresAt.getTime() - createdAt.getTime() >
      ACCOUNT_PHONE_CHALLENGE_VALIDITY_MS ||
    resendAfter.getTime() < createdAt.getTime() ||
    resendAfter.getTime() > expiresAt.getTime() ||
    (requiresTerminalTimestamp(status) && !terminalAt) ||
    (!requiresTerminalTimestamp(status) && terminalAt) ||
    (status === "VERIFYING" && !value.verificationAttemptId) ||
    (status === "VERIFIED" && !isValidDate(value.consumedAt)) ||
    (status === "SUPERSEDED" && !isValidDate(value.supersededAt))
  ) {
    return false
  }
  const expectedPurge = calculatePhoneChallengePurgeAfter({
    expiresAt,
    ...(terminalAt ? { terminalAt } : {}),
  })
  return datesEqual(value.purgeAfter as Date, expectedPurge)
}

export function isValidPhoneVerificationEvidence(
  value: unknown
): value is PhoneVerificationEvidence {
  if (!isRecord(value)) return false
  if (!hasOnlyKeys(value, EVIDENCE_KEYS)) return false
  try {
    parseInternalUserId(value.ownerUserId)
  } catch {
    return false
  }
  if (
    typeof value.evidenceId !== "string" ||
    !OPAQUE_ID_PATTERN.test(value.evidenceId) ||
    typeof value.challengeId !== "string" ||
    !OPAQUE_ID_PATTERN.test(value.challengeId) ||
    value.purpose !== ACCOUNT_PRIMARY_PHONE_PURPOSE ||
    typeof value.canonicalPhoneDigest !== "string" ||
    !HEX_DIGEST_PATTERN.test(value.canonicalPhoneDigest) ||
    value.phoneDigestVersion !== PHONE_DIGEST_VERSION ||
    typeof value.maskedPhone !== "string" ||
    !MASK_PATTERN.test(value.maskedPhone) ||
    value.source !== "authentica" ||
    !hasValidCredentialBinding(value.credentialBinding) ||
    typeof value.status !== "string" ||
    !EVIDENCE_STATUS_SET.has(value.status as PhoneVerificationEvidenceStatus) ||
    !isValidDate(value.verifiedAt) ||
    !optionalDate(value.expiresAt) ||
    !optionalDate(value.supersededAt) ||
    !optionalDate(value.revokedAt) ||
    !optionalDate(value.purgeAfter) ||
    !optionalDigest(value.providerReferenceDigest) ||
    value.evidenceVersion !== PHONE_EVIDENCE_VERSION ||
    !Number.isSafeInteger(value.version) ||
    (value.version as number) < 1
  ) {
    return false
  }
  if (
    isValidDate(value.expiresAt) &&
    value.expiresAt.getTime() <= (value.verifiedAt as Date).getTime()
  ) {
    return false
  }
  if (
    value.status === "CURRENT" &&
    (value.supersededAt !== undefined ||
      value.revokedAt !== undefined ||
      value.purgeAfter !== undefined)
  ) {
    return false
  }
  return true
}

function constantTimeDigestEquals(left: string, right: string): boolean {
  if (!HEX_DIGEST_PATTERN.test(left) || !HEX_DIGEST_PATTERN.test(right)) {
    return false
  }
  const leftBytes = Buffer.from(left, "hex")
  const rightBytes = Buffer.from(right, "hex")
  return (
    leftBytes.length === rightBytes.length &&
    timingSafeEqual(leftBytes, rightBytes)
  )
}

/**
 * Decrypt and re-bind all phone material before it can cross the provider
 * boundary. Throws only a generic validation error and never includes PII.
 */
export function decryptAndValidatePhoneChallenge(
  challenge: PhoneVerificationChallenge,
  dependencies: Readonly<{
    decrypt: (envelope: FieldEncryptionEnvelopeV1) => string
    digest: (value: string) => string
  }>
): string {
  if (!isValidPhoneVerificationChallenge(challenge)) {
    throw new TypeError("Phone verification challenge is invalid")
  }
  let plaintext: string
  let digest: string
  try {
    plaintext = dependencies.decrypt(challenge.restrictedPhone)
    const normalized = normalizeSaudiAccountPhone(plaintext)
    if (!normalized.ok || normalized.canonicalPhone !== plaintext) {
      throw new TypeError("Phone verification challenge is invalid")
    }
    digest = dependencies.digest(phoneDigestInput(plaintext))
  } catch {
    throw new TypeError("Phone verification challenge is invalid")
  }
  if (
    !constantTimeDigestEquals(digest, challenge.canonicalPhoneDigest) ||
    maskSaudiAccountPhone(plaintext) !== challenge.maskedPhone
  ) {
    throw new TypeError("Phone verification challenge is invalid")
  }
  return plaintext
}
