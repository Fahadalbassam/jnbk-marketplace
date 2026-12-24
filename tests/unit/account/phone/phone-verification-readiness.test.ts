// @vitest-environment node

import { createHash } from "node:crypto"

import { describe, expect, it, vi } from "vitest"

import {
  ACCOUNT_PRIMARY_PHONE_PURPOSE,
  evaluateAccountPrimaryPhoneReadiness,
  phoneDigestInput,
} from "@/lib/account/phone-verification"
import type { PhoneVerificationEvidence } from "@/lib/account/phone-verification/types"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"

const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000601")
const OTHER_OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000602")
const NOW = new Date("2026-08-27T12:00:00.000Z")
const PHONE = "+966551234567"

const REPOSITORY_CONTEXT: RepositoryContext = Object.freeze({
  requestId: "request-phone-readiness",
  correlationId: "correlation-phone-readiness",
  actorUserId: OWNER,
  securityVersion: 1,
})

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex")
}

function currentEvidence(
  overrides: Partial<PhoneVerificationEvidence> = {}
): PhoneVerificationEvidence {
  return Object.freeze({
    evidenceId: "00000000-0000-4000-8000-000000000603",
    challengeId: "00000000-0000-4000-8000-000000000604",
    ownerUserId: OWNER,
    purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
    canonicalPhoneDigest: digest(phoneDigestInput(PHONE)),
    phoneDigestVersion: 1,
    maskedPhone: "+9665****4567",
    source: "authentica",
    credentialBinding: Object.freeze({
      type: "WEB_SESSION",
      referenceDigest: digest("legacy-session-binding"),
    }),
    status: "CURRENT",
    verifiedAt: NOW,
    evidenceVersion: 1,
    version: 1,
    ...overrides,
  })
}

function createRepository(
  findCurrentByOwnerPurpose: ReturnType<typeof vi.fn>
) {
  return {
    evidenceRepository: {
      findCurrentByOwnerPurpose,
    },
  }
}

function assertNoPhonePii(result: unknown): void {
  const serialized = JSON.stringify(result)
  expect(serialized).not.toContain(PHONE)
  expect(serialized).not.toContain("+9665****4567")
  expect(serialized).not.toContain(digest(phoneDigestInput(PHONE)))
  expect(serialized).not.toMatch(/evidenceId|challengeId|maskedPhone|canonicalPhoneDigest|providerReferenceDigest|referenceDigest/i)
}

describe("account primary phone readiness", () => {
  it("returns ready for valid current evidence for the exact owner and purpose", async () => {
    const findCurrentByOwnerPurpose = vi.fn(async () =>
      repositorySuccess(currentEvidence())
    )
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(findCurrentByOwnerPurpose)
    )

    expect(result).toEqual({ ready: true })
    assertNoPhonePii(result)
    expect(findCurrentByOwnerPurpose).toHaveBeenCalledOnce()
    expect(findCurrentByOwnerPurpose).toHaveBeenCalledWith(REPOSITORY_CONTEXT, {
      ownerUserId: OWNER,
      purpose: ACCOUNT_PRIMARY_PHONE_PURPOSE,
      now: NOW,
    })
  })

  it("returns NOT_VERIFIED when evidence is missing", async () => {
    const findCurrentByOwnerPurpose = vi.fn(async () => repositorySuccess(null))
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(findCurrentByOwnerPurpose)
    )

    expect(result).toEqual({ ready: false, reason: "NOT_VERIFIED" })
    assertNoPhonePii(result)
  })

  it("returns NOT_VERIFIED for wrong purpose", async () => {
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () =>
          repositorySuccess({
            ...currentEvidence(),
            purpose: "WRONG_PURPOSE" as typeof ACCOUNT_PRIMARY_PHONE_PURPOSE,
          })
        )
      )
    )

    expect(result).toEqual({ ready: false, reason: "NOT_VERIFIED" })
    assertNoPhonePii(result)
  })

  it("returns NOT_VERIFIED for wrong owner", async () => {
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () => repositorySuccess(currentEvidence({ ownerUserId: OTHER_OWNER })))
      )
    )

    expect(result).toEqual({ ready: false, reason: "NOT_VERIFIED" })
    assertNoPhonePii(result)
  })

  it.each(["REVOKED", "SUPERSEDED", "EXPIRED"] as const)(
    "returns NOT_VERIFIED for non-current %s evidence",
    async (status) => {
      const result = await evaluateAccountPrimaryPhoneReadiness(
        REPOSITORY_CONTEXT,
        { ownerUserId: OWNER, now: NOW },
        createRepository(
          vi.fn(async () =>
            repositorySuccess(currentEvidence({ status }))
          )
        )
      )

      expect(result).toEqual({ ready: false, reason: "NOT_VERIFIED" })
      assertNoPhonePii(result)
    }
  )

  it("returns NOT_VERIFIED when evidence expires exactly at evaluation time", async () => {
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () =>
          repositorySuccess(
            currentEvidence({
              expiresAt: NOW,
            })
          )
        )
      )
    )

    expect(result).toEqual({ ready: false, reason: "NOT_VERIFIED" })
    assertNoPhonePii(result)
  })

  it("returns NOT_VERIFIED when evidence is already expired", async () => {
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () =>
          repositorySuccess(
            currentEvidence({
              expiresAt: new Date(NOW.getTime() - 1),
            })
          )
        )
      )
    )

    expect(result).toEqual({ ready: false, reason: "NOT_VERIFIED" })
    assertNoPhonePii(result)
  })

  it("returns DEPENDENCY_UNAVAILABLE for structurally invalid evidence", async () => {
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () =>
          repositorySuccess(
            currentEvidence({
              canonicalPhoneDigest: "not-a-valid-digest",
            })
          )
        )
      )
    )

    expect(result).toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
    assertNoPhonePii(result)
  })

  it("returns DEPENDENCY_UNAVAILABLE for a malformed expiry value", async () => {
    const corruptEvidence = {
      ...currentEvidence(),
      expiresAt: "not-a-date",
    } as unknown as PhoneVerificationEvidence
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(vi.fn(async () => repositorySuccess(corruptEvidence)))
    )

    expect(result).toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
    assertNoPhonePii(result)
  })

  it.each([
    ["malformed owner", { ownerUserId: "not-an-internal-user-id" }],
    ["unsupported source", { source: "browser-profile" }],
    ["unsupported phone digest version", { phoneDigestVersion: 99 }],
    ["unsupported evidence version", { evidenceVersion: 99 }],
    ["malformed mask", { maskedPhone: "+966551234567" }],
    [
      "malformed credential binding",
      {
        credentialBinding: Object.freeze({
          type: "WEB_SESSION",
          referenceDigest: "raw-session-reference",
        }),
      },
    ],
    ["malformed verification date", { verifiedAt: "not-a-date" }],
    ["malformed current lifecycle", { revokedAt: NOW }],
  ] as const)(
    "returns DEPENDENCY_UNAVAILABLE for %s corruption",
    async (_label, overrides) => {
      const corruptEvidence = {
        ...currentEvidence(),
        ...overrides,
      } as unknown as PhoneVerificationEvidence
      const result = await evaluateAccountPrimaryPhoneReadiness(
        REPOSITORY_CONTEXT,
        { ownerUserId: OWNER, now: NOW },
        createRepository(
          vi.fn(async () => repositorySuccess(corruptEvidence))
        )
      )

      expect(result).toEqual({
        ready: false,
        reason: "DEPENDENCY_UNAVAILABLE",
      })
      assertNoPhonePii(result)
    }
  )

  it("returns DEPENDENCY_UNAVAILABLE for future verifiedAt", async () => {
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () =>
          repositorySuccess(
            currentEvidence({
              verifiedAt: new Date(NOW.getTime() + 60_000),
            })
          )
        )
      )
    )

    expect(result).toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
    assertNoPhonePii(result)
  })

  it("returns DEPENDENCY_UNAVAILABLE for invalid evaluation time without repository calls", async () => {
    const findCurrentByOwnerPurpose = vi.fn()
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: new Date(Number.NaN) },
      createRepository(findCurrentByOwnerPurpose)
    )

    expect(result).toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
    expect(findCurrentByOwnerPurpose).not.toHaveBeenCalled()
    assertNoPhonePii(result)
  })

  it("returns DEPENDENCY_UNAVAILABLE for repository failure without leaking details", async () => {
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () =>
          repositoryFailure("UNCERTAIN_WRITE", "sensitive repository detail")
        )
      )
    )

    expect(result).toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
    expect(JSON.stringify(result)).not.toContain("sensitive repository detail")
    assertNoPhonePii(result)
  })

  it("returns DEPENDENCY_UNAVAILABLE when repository throws", async () => {
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () => {
          throw new Error("sensitive repository exception")
        })
      )
    )

    expect(result).toEqual({ ready: false, reason: "DEPENDENCY_UNAVAILABLE" })
    expect(JSON.stringify(result)).not.toContain("sensitive repository exception")
    assertNoPhonePii(result)
  })

  it("does not compare credentialBinding with the current session", async () => {
    const currentSessionBinding = digest("current-successor-session")
    const result = await evaluateAccountPrimaryPhoneReadiness(
      REPOSITORY_CONTEXT,
      { ownerUserId: OWNER, now: NOW },
      createRepository(
        vi.fn(async () =>
          repositorySuccess(
            currentEvidence({
              credentialBinding: Object.freeze({
                type: "WEB_SESSION",
                referenceDigest: digest("different-legacy-session"),
              }),
            })
          )
        )
      )
    )

    expect(result).toEqual({ ready: true })
    expect(currentSessionBinding).not.toEqual(digest("different-legacy-session"))
    assertNoPhonePii(result)
  })

  it("does not accept browser/profile/Auth0 booleans as inputs", () => {
    expect(evaluateAccountPrimaryPhoneReadiness).toHaveLength(3)
    expect(
      evaluateAccountPrimaryPhoneReadiness.toString()
    ).not.toMatch(/phoneVerified|auth0|profile/i)
  })
})
