// @vitest-environment node

import { createHash } from "node:crypto"

import { describe, expect, it } from "vitest"

import {
  calculatePhoneChallengePurgeAfter,
} from "@/lib/account/phone-verification/policy"
import { phoneDigestInput } from "@/lib/account/phone-verification/phone"
import type {
  PhoneVerificationChallenge,
  PhoneVerificationEvidence,
} from "@/lib/account/phone-verification/types"
import {
  decryptAndValidatePhoneChallenge,
  isValidPhoneVerificationChallenge,
  isValidPhoneVerificationEvidence,
} from "@/lib/account/phone-verification/validation"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  decryptFieldValue,
  encryptFieldValue,
} from "@/lib/security/field-encryption"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000301")
const NOW = new Date("2026-08-21T17:30:00.000Z")
const EXPIRES_AT = new Date(NOW.getTime() + 300_000)
const PHONE = "+966551234567"

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

function challenge(
  overrides: Partial<PhoneVerificationChallenge> = {}
): PhoneVerificationChallenge {
  const value: PhoneVerificationChallenge = {
    challengeId: "00000000-0000-4000-8000-000000000302",
    ownerUserId: OWNER,
    purpose: "ACCOUNT_PRIMARY_PHONE",
    canonicalPhoneDigest: digest(phoneDigestInput(PHONE)),
    phoneDigestVersion: 1,
    restrictedPhone: encryptFieldValue(PHONE),
    maskedPhone: "+9665****4567",
    channel: "sms",
    credentialBinding: {
      type: "WEB_SESSION" as const,
      referenceDigest: digest("credential"),
    },
    status: "PENDING",
    createdAt: NOW,
    expiresAt: EXPIRES_AT,
    resendAfter: EXPIRES_AT,
    attemptCount: 0,
    maxAttempts: 5,
    purgeAfter: calculatePhoneChallengePurgeAfter({ expiresAt: EXPIRES_AT }),
    version: 1,
    ...overrides,
  }
  return Object.freeze(value)
}

function evidence(
  overrides: Partial<PhoneVerificationEvidence> = {}
): PhoneVerificationEvidence {
  const value: PhoneVerificationEvidence = {
    evidenceId: "00000000-0000-4000-8000-000000000303",
    challengeId: "00000000-0000-4000-8000-000000000302",
    ownerUserId: OWNER,
    purpose: "ACCOUNT_PRIMARY_PHONE",
    canonicalPhoneDigest: digest(phoneDigestInput(PHONE)),
    phoneDigestVersion: 1,
    maskedPhone: "+9665****4567",
    source: "authentica",
    credentialBinding: {
      type: "WEB_SESSION" as const,
      referenceDigest: digest("credential"),
    },
    status: "CURRENT",
    verifiedAt: NOW,
    evidenceVersion: 1,
    version: 1,
    ...overrides,
  }
  return Object.freeze(value)
}

describe("P1 phone persistence validation", () => {
  it("accepts a minimal exact challenge and evidence document", () => {
    expect(isValidPhoneVerificationChallenge(challenge())).toBe(true)
    expect(isValidPhoneVerificationEvidence(evidence())).toBe(true)
  })

  it("decrypts and binds the canonical phone, keyed digest and mask", () => {
    expect(
      decryptAndValidatePhoneChallenge(challenge(), {
        decrypt: decryptFieldValue,
        digest,
      })
    ).toBe(PHONE)
    expect(() =>
      decryptAndValidatePhoneChallenge(
        challenge({ canonicalPhoneDigest: digest("different") }),
        { decrypt: decryptFieldValue, digest }
      )
    ).toThrow("Phone verification challenge is invalid")
    expect(() =>
      decryptAndValidatePhoneChallenge(
        challenge({ maskedPhone: "+9665****9999" }),
        { decrypt: decryptFieldValue, digest }
      )
    ).toThrow("Phone verification challenge is invalid")
  })

  it("rejects plaintext OTP and every unexpected persisted field", () => {
    expect(
      isValidPhoneVerificationChallenge({
        ...challenge(),
        otp: "123456",
      })
    ).toBe(false)
    expect(
      isValidPhoneVerificationEvidence({
        ...evidence(),
        fullPhone: PHONE,
      })
    ).toBe(false)
  })

  it("requires terminal time and exact 24-hour purge anchoring", () => {
    const terminalAt = new Date(NOW.getTime() + 1_000)
    expect(
      isValidPhoneVerificationChallenge(
        challenge({
          status: "CANCELLED",
          terminalAt,
          purgeAfter: calculatePhoneChallengePurgeAfter({
            expiresAt: EXPIRES_AT,
            terminalAt,
          }),
        })
      )
    ).toBe(true)
    expect(
      isValidPhoneVerificationChallenge(
        challenge({ status: "CANCELLED" })
      )
    ).toBe(false)
    expect(
      isValidPhoneVerificationChallenge(
        challenge({
          status: "CANCELLED",
          terminalAt,
          purgeAfter: new Date(terminalAt.getTime() + 86_400_001),
        })
      )
    ).toBe(false)
  })

  it("requires a stable attempt reservation for VERIFYING", () => {
    expect(
      isValidPhoneVerificationChallenge(
        challenge({ status: "VERIFYING", attemptCount: 1 })
      )
    ).toBe(false)
    expect(
      isValidPhoneVerificationChallenge(
        challenge({
          status: "VERIFYING",
          attemptCount: 1,
          verificationAttemptId:
            "00000000-0000-4000-8000-000000000304",
        })
      )
    ).toBe(true)
  })

  it("rejects malformed current evidence lifecycle state", () => {
    expect(
      isValidPhoneVerificationEvidence(
        evidence({
          purgeAfter: new Date(NOW.getTime() + 86_400_000),
        })
      )
    ).toBe(false)
    expect(
      isValidPhoneVerificationEvidence(
        evidence({ expiresAt: NOW })
      )
    ).toBe(false)
  })
})
