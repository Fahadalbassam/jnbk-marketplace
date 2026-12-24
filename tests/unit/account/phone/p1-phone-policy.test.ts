// @vitest-environment node

import { describe, expect, it } from "vitest"

import {
  ACCOUNT_PHONE_CHALLENGE_RETENTION_MS,
  ACCOUNT_PHONE_CHALLENGE_VALIDITY_MS,
  ACCOUNT_PHONE_MAX_VERIFY_ATTEMPTS,
  ACCOUNT_PHONE_RESEND_COOLDOWN_MS,
  ACTIVE_PHONE_CHALLENGE_STATUSES,
  TERMINAL_PHONE_CHALLENGE_STATUSES,
  calculatePhoneChallengePurgeAfter,
  getPhoneChallengeRetryAfterSeconds,
  isActivePhoneChallengeStatus,
  isCurrentPhoneChallenge,
  isTerminalPhoneChallengeStatus,
} from "@/lib/account/phone-verification/policy"
import {
  PHONE_CHALLENGE_TTL_MS,
  PHONE_MAX_VERIFY_ATTEMPTS,
  type PhoneVerificationChallengeStatus,
} from "@/lib/account/phone-verification/types"

const NOW = new Date("2026-08-21T10:00:00.000Z")
const EXPIRES_AT = new Date(NOW.getTime() + 300_000)

const ALL_CHALLENGE_STATUSES: readonly PhoneVerificationChallengeStatus[] = [
  "DISPATCHING",
  "PENDING",
  "VERIFYING",
  "DELIVERY_UNCERTAIN",
  "VERIFICATION_UNCERTAIN",
  "VERIFIED",
  "EXPIRED",
  "ATTEMPTS_EXHAUSTED",
  "SUPERSEDED",
  "CANCELLED",
]

describe("P1 account-phone policy", () => {
  it("locks source-approved values without replacing existing authorities", () => {
    expect(ACCOUNT_PHONE_CHALLENGE_VALIDITY_MS).toBe(300_000)
    expect(ACCOUNT_PHONE_CHALLENGE_VALIDITY_MS).toBe(PHONE_CHALLENGE_TTL_MS)
    expect(ACCOUNT_PHONE_RESEND_COOLDOWN_MS).toBe(300_000)
    expect(ACCOUNT_PHONE_RESEND_COOLDOWN_MS).toBe(PHONE_CHALLENGE_TTL_MS)
    expect(ACCOUNT_PHONE_MAX_VERIFY_ATTEMPTS).toBe(5)
    expect(ACCOUNT_PHONE_MAX_VERIFY_ATTEMPTS).toBe(
      PHONE_MAX_VERIFY_ATTEMPTS
    )
    expect(ACCOUNT_PHONE_CHALLENGE_RETENTION_MS).toBe(86_400_000)
  })

  it("partitions every existing challenge status into one lifecycle class", () => {
    expect(ACTIVE_PHONE_CHALLENGE_STATUSES).toHaveLength(5)
    expect(TERMINAL_PHONE_CHALLENGE_STATUSES).toHaveLength(5)
    for (const status of ALL_CHALLENGE_STATUSES) {
      expect(
        Number(isActivePhoneChallengeStatus(status)) +
          Number(isTerminalPhoneChallengeStatus(status))
      ).toBe(1)
    }
    expect(
      new Set([
        ...ACTIVE_PHONE_CHALLENGE_STATUSES,
        ...TERMINAL_PHONE_CHALLENGE_STATUSES,
      ])
    ).toEqual(new Set(ALL_CHALLENGE_STATUSES))
  })

  it.each(ACTIVE_PHONE_CHALLENGE_STATUSES)(
    "treats live %s as current only before its exclusive expiry",
    (status) => {
      expect(
        isCurrentPhoneChallenge({ status, expiresAt: EXPIRES_AT, now: NOW })
      ).toBe(true)
      expect(
        isCurrentPhoneChallenge({
          status,
          expiresAt: EXPIRES_AT,
          now: EXPIRES_AT,
        })
      ).toBe(false)
      expect(
        isCurrentPhoneChallenge({
          status,
          expiresAt: EXPIRES_AT,
          now: new Date(EXPIRES_AT.getTime() + 1),
        })
      ).toBe(false)
    }
  )

  it.each(TERMINAL_PHONE_CHALLENGE_STATUSES)(
    "never treats terminal %s as current",
    (status) => {
      expect(
        isCurrentPhoneChallenge({ status, expiresAt: EXPIRES_AT, now: NOW })
      ).toBe(false)
    }
  )

  it("fails closed for invalid lifecycle clocks", () => {
    expect(
      isCurrentPhoneChallenge({
        status: "PENDING",
        expiresAt: new Date(Number.NaN),
        now: NOW,
      })
    ).toBe(false)
    expect(
      isCurrentPhoneChallenge({
        status: "PENDING",
        expiresAt: EXPIRES_AT,
        now: new Date(Number.NaN),
      })
    ).toBe(false)
  })

  it("anchors initial retention to expiry plus exactly 24 hours", () => {
    const result = calculatePhoneChallengePurgeAfter({
      expiresAt: EXPIRES_AT,
    })
    expect(result.toISOString()).toBe("2026-08-22T10:05:00.000Z")
    expect(result).not.toBe(EXPIRES_AT)
    expect(EXPIRES_AT.toISOString()).toBe("2026-08-21T10:05:00.000Z")
  })

  it("moves retention earlier after an earlier terminal transition", () => {
    const terminalAt = new Date(NOW.getTime() + 120_000)
    expect(
      calculatePhoneChallengePurgeAfter({ expiresAt: EXPIRES_AT, terminalAt })
        .toISOString()
    ).toBe("2026-08-22T10:02:00.000Z")
  })

  it("never moves retention later than the natural expiry anchor", () => {
    const terminalAt = new Date(EXPIRES_AT.getTime() + 60_000)
    expect(
      calculatePhoneChallengePurgeAfter({ expiresAt: EXPIRES_AT, terminalAt })
        .toISOString()
    ).toBe("2026-08-22T10:05:00.000Z")
  })

  it("rejects invalid and out-of-range retention dates", () => {
    expect(() =>
      calculatePhoneChallengePurgeAfter({
        expiresAt: new Date(Number.NaN),
      })
    ).toThrow(TypeError)
    expect(() =>
      calculatePhoneChallengePurgeAfter({
        expiresAt: EXPIRES_AT,
        terminalAt: new Date(Number.NaN),
      })
    ).toThrow(TypeError)
    expect(() =>
      calculatePhoneChallengePurgeAfter({
        expiresAt: new Date(8_640_000_000_000_000),
      })
    ).toThrow(RangeError)
  })

  it("returns a bounded whole-second retry delay only for a live challenge", () => {
    expect(
      getPhoneChallengeRetryAfterSeconds({
        status: "PENDING",
        expiresAt: EXPIRES_AT,
        now: NOW,
      })
    ).toBe(300)
    expect(
      getPhoneChallengeRetryAfterSeconds({
        status: "PENDING",
        expiresAt: EXPIRES_AT,
        now: new Date(EXPIRES_AT.getTime() - 1),
      })
    ).toBe(1)
    expect(
      getPhoneChallengeRetryAfterSeconds({
        status: "PENDING",
        expiresAt: new Date(NOW.getTime() + 86_400_000),
        now: NOW,
      })
    ).toBe(300)
    expect(
      getPhoneChallengeRetryAfterSeconds({
        status: "EXPIRED",
        expiresAt: EXPIRES_AT,
        now: NOW,
      })
    ).toBeNull()
    expect(
      getPhoneChallengeRetryAfterSeconds({
        status: "PENDING",
        expiresAt: EXPIRES_AT,
        now: EXPIRES_AT,
      })
    ).toBeNull()
  })
})
