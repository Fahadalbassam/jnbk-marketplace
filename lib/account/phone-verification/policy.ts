import "server-only"

import {
  PHONE_CHALLENGE_TTL_MS,
  PHONE_MAX_VERIFY_ATTEMPTS,
  type PhoneVerificationChallengeStatus,
} from "@/lib/account/phone-verification/types"

/**
 * P1 keeps the repository's existing five-minute challenge window. Because
 * Authentica invalidation semantics are unproven, the resend window is the
 * same five minutes: an active challenge is never replaced early.
 */
export const ACCOUNT_PHONE_CHALLENGE_VALIDITY_MS = PHONE_CHALLENGE_TTL_MS
export const ACCOUNT_PHONE_RESEND_COOLDOWN_MS = PHONE_CHALLENGE_TTL_MS
export const ACCOUNT_PHONE_MAX_VERIFY_ATTEMPTS = PHONE_MAX_VERIFY_ATTEMPTS
export const ACCOUNT_PHONE_CHALLENGE_RETENTION_MS = 24 * 60 * 60 * 1000
export const AUTHENTICA_PROVIDER_HTTP_TIMEOUT_MS = 8_000

export const ACTIVE_PHONE_CHALLENGE_STATUSES = Object.freeze([
  "DISPATCHING",
  "PENDING",
  "VERIFYING",
  "DELIVERY_UNCERTAIN",
  "VERIFICATION_UNCERTAIN",
] as const satisfies readonly PhoneVerificationChallengeStatus[])

export const TERMINAL_PHONE_CHALLENGE_STATUSES = Object.freeze([
  "VERIFIED",
  "EXPIRED",
  "ATTEMPTS_EXHAUSTED",
  "SUPERSEDED",
  "CANCELLED",
] as const satisfies readonly PhoneVerificationChallengeStatus[])

const ACTIVE_PHONE_CHALLENGE_STATUS_SET = new Set<PhoneVerificationChallengeStatus>(
  ACTIVE_PHONE_CHALLENGE_STATUSES
)
const TERMINAL_PHONE_CHALLENGE_STATUS_SET =
  new Set<PhoneVerificationChallengeStatus>(TERMINAL_PHONE_CHALLENGE_STATUSES)

function finiteTime(value: Date, label: string): number {
  const milliseconds = value.getTime()
  if (!Number.isFinite(milliseconds)) {
    throw new TypeError(`${label} must be a valid Date`)
  }
  return milliseconds
}

export function isActivePhoneChallengeStatus(
  status: PhoneVerificationChallengeStatus
): boolean {
  return ACTIVE_PHONE_CHALLENGE_STATUS_SET.has(status)
}

export function isTerminalPhoneChallengeStatus(
  status: PhoneVerificationChallengeStatus
): boolean {
  return TERMINAL_PHONE_CHALLENGE_STATUS_SET.has(status)
}

/**
 * Expiry is exclusive: at the exact deadline the challenge is no longer
 * current. Invalid persisted dates fail closed.
 */
export function isCurrentPhoneChallenge(input: Readonly<{
  status: PhoneVerificationChallengeStatus
  expiresAt: Date
  now: Date
}>): boolean {
  const expiresAt = input.expiresAt.getTime()
  const now = input.now.getTime()
  return (
    Number.isFinite(expiresAt) &&
    Number.isFinite(now) &&
    isActivePhoneChallengeStatus(input.status) &&
    expiresAt > now
  )
}

/**
 * Challenge state is disposable 24 hours after the first terminal condition:
 * an explicit terminal transition or natural expiry. Passing only expiresAt
 * is suitable when the challenge is created; a later terminal transition may
 * move the deadline earlier, but never later.
 */
export function calculatePhoneChallengePurgeAfter(input: Readonly<{
  expiresAt: Date
  terminalAt?: Date
}>): Date {
  const expiresAt = finiteTime(input.expiresAt, "expiresAt")
  const terminalAt = input.terminalAt
    ? finiteTime(input.terminalAt, "terminalAt")
    : expiresAt
  const firstTerminalCondition = Math.min(expiresAt, terminalAt)
  const purgeAfter = firstTerminalCondition + ACCOUNT_PHONE_CHALLENGE_RETENTION_MS
  const result = new Date(purgeAfter)
  if (!Number.isFinite(purgeAfter) || !Number.isFinite(result.getTime())) {
    throw new RangeError("Phone challenge purge deadline is out of range")
  }
  return result
}

/**
 * Returns a bounded, whole-second delay for a live challenge. The delay is
 * tied to expiry because P1 does not authorize an early replacement send.
 */
export function getPhoneChallengeRetryAfterSeconds(input: Readonly<{
  status: PhoneVerificationChallengeStatus
  expiresAt: Date
  now: Date
}>): number | null {
  if (!isCurrentPhoneChallenge(input)) return null
  return Math.max(
    1,
    Math.min(
      ACCOUNT_PHONE_RESEND_COOLDOWN_MS / 1000,
      Math.ceil((input.expiresAt.getTime() - input.now.getTime()) / 1000)
    )
  )
}
