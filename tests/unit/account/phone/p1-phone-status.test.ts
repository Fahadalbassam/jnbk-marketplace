// @vitest-environment node

import { describe, expect, it } from "vitest"

import {
  classifyAccountPhoneVerificationTarget,
  getAccountPhoneVerificationStatus,
  isAccountPhoneVerifiedForCurrentPhone,
} from "@/lib/account/phone-verification/status"
import type {
  PhoneVerificationChallenge,
  PhoneVerificationChallengeStatus,
  PhoneVerificationEvidence,
} from "@/lib/account/phone-verification/types"
import { parseInternalUserId } from "@/lib/db/object-id"

const OWNER_A = parseInternalUserId("00000000-0000-4000-8000-000000000001")
const OWNER_B = parseInternalUserId("00000000-0000-4000-8000-000000000002")
const NOW = new Date("2026-08-21T10:00:00.000Z")
const PHONE_A_DIGEST = "phone-digest-a"
const PHONE_B_DIGEST = "phone-digest-b"

const RESTRICTED_PHONE = Object.freeze({
  format: "jnbk-field-v1" as const,
  keyVersion: 1 as const,
  iv: "safe-test-iv",
  ciphertext: "safe-test-ciphertext",
  tag: "safe-test-tag",
})

function evidence(
  overrides: Partial<PhoneVerificationEvidence> = {}
): PhoneVerificationEvidence {
  const value: PhoneVerificationEvidence = {
    evidenceId: "evidence-secret-id",
    challengeId: "challenge-secret-id",
    ownerUserId: OWNER_A,
    purpose: "ACCOUNT_PRIMARY_PHONE",
    canonicalPhoneDigest: PHONE_A_DIGEST,
    phoneDigestVersion: 1,
    maskedPhone: "+9665****4567",
    source: "authentica",
    credentialBinding: {
      type: "WEB_SESSION" as const,
      referenceDigest: "credential-secret-digest",
    },
    status: "CURRENT",
    verifiedAt: new Date("2026-08-21T09:55:00.000Z"),
    providerReferenceDigest: "provider-secret-digest",
    evidenceVersion: 1,
    version: 1,
    ...overrides,
  }
  return Object.freeze(value)
}

function challenge(
  overrides: Partial<PhoneVerificationChallenge> = {}
): PhoneVerificationChallenge {
  const value: PhoneVerificationChallenge = {
    challengeId: "challenge-secret-id",
    ownerUserId: OWNER_A,
    purpose: "ACCOUNT_PRIMARY_PHONE",
    canonicalPhoneDigest: PHONE_A_DIGEST,
    phoneDigestVersion: 1,
    restrictedPhone: RESTRICTED_PHONE,
    maskedPhone: "+9665****4567",
    channel: "sms",
    credentialBinding: {
      type: "WEB_SESSION" as const,
      referenceDigest: "credential-secret-digest",
    },
    status: "PENDING",
    createdAt: NOW,
    expiresAt: new Date(NOW.getTime() + 300_000),
    resendAfter: new Date(NOW.getTime() + 300_000),
    attemptCount: 0,
    maxAttempts: 5,
    providerReferenceDigest: "provider-secret-digest",
    version: 1,
    ...overrides,
  }
  return Object.freeze(value)
}

function project(input: Readonly<{
  currentEvidence?: PhoneVerificationEvidence | null
  currentChallenge?: PhoneVerificationChallenge | null
  ownerUserId?: typeof OWNER_A
  now?: Date
}> = {}) {
  return getAccountPhoneVerificationStatus({
    ownerUserId: input.ownerUserId ?? OWNER_A,
    currentEvidence: input.currentEvidence ?? null,
    currentChallenge: input.currentChallenge ?? null,
    now: input.now ?? NOW,
  })
}

describe("P1 account phone exact-truth authority", () => {
  it("requires exact owner, purpose, digest, version, source, status and expiry", () => {
    const proof = evidence()
    expect(
      isAccountPhoneVerifiedForCurrentPhone(proof, {
        ownerUserId: OWNER_A,
        canonicalPhoneDigest: PHONE_A_DIGEST,
        now: NOW,
      })
    ).toBe(true)

    for (const input of [
      { ownerUserId: OWNER_B, canonicalPhoneDigest: PHONE_A_DIGEST, now: NOW },
      { ownerUserId: OWNER_A, canonicalPhoneDigest: PHONE_B_DIGEST, now: NOW },
      {
        ownerUserId: OWNER_A,
        canonicalPhoneDigest: PHONE_A_DIGEST,
        now: new Date(Number.NaN),
      },
    ]) {
      expect(isAccountPhoneVerifiedForCurrentPhone(proof, input)).toBe(false)
    }
    expect(
      isAccountPhoneVerifiedForCurrentPhone(
        evidence({ expiresAt: NOW }),
        {
          ownerUserId: OWNER_A,
          canonicalPhoneDigest: PHONE_A_DIGEST,
          now: NOW,
        }
      )
    ).toBe(false)
    expect(
      isAccountPhoneVerifiedForCurrentPhone(
        evidence({ status: "SUPERSEDED" }),
        {
          ownerUserId: OWNER_A,
          canonicalPhoneDigest: PHONE_A_DIGEST,
          now: NOW,
        }
      )
    ).toBe(false)
  })

  it("classifies first-time, same-phone and different-phone flows", () => {
    expect(
      classifyAccountPhoneVerificationTarget(null, {
        ownerUserId: OWNER_A,
        targetCanonicalPhoneDigest: PHONE_A_DIGEST,
        now: NOW,
      })
    ).toBe("FIRST_TIME_VERIFICATION_ALLOWED")
    expect(
      classifyAccountPhoneVerificationTarget(evidence(), {
        ownerUserId: OWNER_A,
        targetCanonicalPhoneDigest: PHONE_A_DIGEST,
        now: NOW,
      })
    ).toBe("SAME_PHONE_ALREADY_VERIFIED")
    expect(
      classifyAccountPhoneVerificationTarget(evidence(), {
        ownerUserId: OWNER_A,
        targetCanonicalPhoneDigest: PHONE_B_DIGEST,
        now: NOW,
      })
    ).toBe("PHONE_CHANGE_REQUIRES_STEP_UP")
  })

  it("treats stale, invalid, foreign and non-current evidence as first-time", () => {
    for (const proof of [
      evidence({ ownerUserId: OWNER_B }),
      evidence({ status: "REVOKED" }),
      evidence({ source: "other" as "authentica" }),
      evidence({ phoneDigestVersion: 99 as 1 }),
      evidence({ evidenceVersion: 99 as 1 }),
      evidence({ expiresAt: NOW }),
    ]) {
      expect(
        classifyAccountPhoneVerificationTarget(proof, {
          ownerUserId: OWNER_A,
          targetCanonicalPhoneDigest: PHONE_B_DIGEST,
          now: NOW,
        })
      ).toBe("FIRST_TIME_VERIFICATION_ALLOWED")
    }
  })
})

describe("P1 owner-safe phone status projection", () => {
  it("returns the minimal unverified shape", () => {
    expect(project()).toEqual({ status: "UNVERIFIED", canSend: true })
    expect(Object.keys(project())).toEqual(["status", "canSend"])
  })

  it.each([
    "DISPATCHING",
    "PENDING",
    "VERIFYING",
    "DELIVERY_UNCERTAIN",
    "VERIFICATION_UNCERTAIN",
  ] satisfies readonly PhoneVerificationChallengeStatus[])(
    "maps owned live internal state %s to one safe PENDING status",
    (status) => {
      expect(project({ currentChallenge: challenge({ status }) })).toEqual({
        status: "PENDING",
        canSend: false,
        pendingMaskedPhone: "+9665****4567",
        retryAfterSeconds: 300,
        challengeExpiresAt: "2026-08-21T10:05:00.000Z",
      })
    }
  )

  it.each([
    "VERIFIED",
    "EXPIRED",
    "ATTEMPTS_EXHAUSTED",
    "SUPERSEDED",
    "CANCELLED",
  ] satisfies readonly PhoneVerificationChallengeStatus[])(
    "does not expose terminal challenge state %s as pending",
    (status) => {
      expect(project({ currentChallenge: challenge({ status }) })).toEqual({
        status: "UNVERIFIED",
        canSend: true,
      })
    }
  )

  it("uses exclusive expiry and rounds retry delay up to whole seconds", () => {
    const live = challenge({
      expiresAt: new Date(NOW.getTime() + 1_001),
    })
    expect(project({ currentChallenge: live })).toMatchObject({
      retryAfterSeconds: 2,
    })
    expect(
      project({
        currentChallenge: challenge(),
        now: new Date(NOW.getTime() + 300_000),
      })
    ).toEqual({ status: "UNVERIFIED", canSend: true })
  })

  it("rejects foreign, wrong-purpose, and malformed active records", () => {
    for (const candidate of [
      challenge({ ownerUserId: OWNER_B }),
      challenge({ purpose: "OTHER" as "ACCOUNT_PRIMARY_PHONE" }),
      challenge({ expiresAt: new Date(Number.NaN) }),
    ]) {
      expect(project({ currentChallenge: candidate })).toEqual({
        status: "UNVERIFIED",
        canSend: true,
      })
    }
  })

  it("returns verified truth with only a validated mask and time", () => {
    expect(project({ currentEvidence: evidence() })).toEqual({
      status: "VERIFIED",
      canSend: false,
      maskedPhone: "+9665****4567",
      verifiedAt: "2026-08-21T09:55:00.000Z",
    })
  })

  it("omits malformed display fields without weakening verified truth", () => {
    expect(
      project({
        currentEvidence: evidence({
          maskedPhone: "+966551234567",
          verifiedAt: new Date(Number.NaN),
        }),
      })
    ).toEqual({ status: "VERIFIED", canSend: false })
    expect(
      project({
        currentChallenge: challenge({ maskedPhone: "+966551234567" }),
      })
    ).toEqual({
      status: "PENDING",
      canSend: false,
      retryAfterSeconds: 300,
      challengeExpiresAt: "2026-08-21T10:05:00.000Z",
    })
  })

  it("marks only an owned different-phone pending flow as requiring step-up", () => {
    const dto = project({
      currentEvidence: evidence(),
      currentChallenge: challenge({
        challengeId: "different-secret-challenge",
        canonicalPhoneDigest: PHONE_B_DIGEST,
        maskedPhone: "+9665****4568",
      }),
    })
    expect(dto).toEqual({
      status: "VERIFIED",
      canSend: false,
      maskedPhone: "+9665****4567",
      verifiedAt: "2026-08-21T09:55:00.000Z",
      pendingMaskedPhone: "+9665****4568",
      retryAfterSeconds: 300,
      challengeExpiresAt: "2026-08-21T10:05:00.000Z",
      requiresStepUp: true,
    })

    expect(
      project({
        currentEvidence: evidence(),
        currentChallenge: challenge(),
      })
    ).not.toHaveProperty("requiresStepUp")
  })

  it("never projects identifiers, digests, provider state, credentials or full phones", () => {
    const dto = project({
      currentEvidence: evidence(),
      currentChallenge: challenge({
        canonicalPhoneDigest: PHONE_B_DIGEST,
        maskedPhone: "+9665****4568",
      }),
    })
    const serialized = JSON.stringify(dto)
    for (const forbidden of [
      "challenge-secret-id",
      "evidence-secret-id",
      "phone-digest",
      "provider-secret-digest",
      "credential-secret-digest",
      "safe-test-ciphertext",
      "+966551234567",
      "DELIVERY_UNCERTAIN",
      "VERIFICATION_UNCERTAIN",
    ]) {
      expect(serialized).not.toContain(forbidden)
    }
  })
})
