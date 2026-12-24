import { describe, expect, it, vi } from "vitest"

import { issueStepUpEvidenceToken } from "@/lib/security/step-up/evidence"
import {
  clearStepUpEvidenceCookie,
  describeStepUpEvidenceCookieAttributes,
  readStepUpEvidenceCookie,
  setStepUpEvidenceCookie,
  STEP_UP_EVIDENCE_COOKIE_NAME,
  STEP_UP_EVIDENCE_COOKIE_PATH,
} from "@/lib/security/step-up/evidence-cookie"
import { STEP_UP_MAX_HIGH_RISK_AGE_MS } from "@/lib/security/step-up/types"

const secret = "c".repeat(32)
const evaluatedAt = new Date("2026-08-26T12:00:00.000Z")
const signedExpiresAt = new Date(
  evaluatedAt.getTime() + STEP_UP_MAX_HIGH_RISK_AGE_MS
)

function validToken() {
  return issueStepUpEvidenceToken(secret, {
    bindings: {
      userId: "00000000-0000-4000-8000-000000000701",
      identityLinkId: "link-1",
      webSessionId: "ws-1",
      actionFamily: "settlement_beneficiary_write",
      securityVersion: 1,
    },
    authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1",
    authenticationMethods: ["pwd"],
    authTime: evaluatedAt,
    now: evaluatedAt,
  }).token
}

describe("step-up evidence cookie contract", () => {
  it("uses exact cookie name and narrow path without domain", () => {
    expect(STEP_UP_EVIDENCE_COOKIE_NAME).toBe(
      "__Secure-jnbk.step-up.settlement-beneficiary-write.v1"
    )
    expect(STEP_UP_EVIDENCE_COOKIE_PATH).toBe(
      "/api/v1/account/settlement-beneficiary"
    )
    const attrs = describeStepUpEvidenceCookieAttributes(
      signedExpiresAt,
      evaluatedAt
    )
    expect(attrs).toMatchObject({
      path: STEP_UP_EVIDENCE_COOKIE_PATH,
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      maxAge: 300,
    })
    expect(attrs && "domain" in attrs).toBe(false)
  })

  it("sets exact security attributes and maxAge from signed expiry", () => {
    const writer = {
      set: vi.fn(),
    }
    const token = validToken()
    const subSecondExpiry = new Date(evaluatedAt.getTime() + 1_500)
    const result = setStepUpEvidenceCookie(
      writer,
      token,
      subSecondExpiry,
      evaluatedAt
    )
    expect(result).toEqual({ ok: true })
    expect(writer.set).toHaveBeenCalledWith(
      STEP_UP_EVIDENCE_COOKIE_NAME,
      token,
      expect.objectContaining({
        path: STEP_UP_EVIDENCE_COOKIE_PATH,
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        expires: subSecondExpiry,
        maxAge: 1,
      })
    )
    expect(
      (writer.set.mock.calls[0]?.[2] as { domain?: string }).domain
    ).toBeUndefined()
    expect(
      (writer.set.mock.calls[0]?.[2] as { domain?: string }).domain
    ).toBeUndefined()
  })

  it("clears with matching attributes and maxAge zero", () => {
    const writer = { set: vi.fn() }
    const result = clearStepUpEvidenceCookie(writer)
    expect(result).toEqual({ ok: true })
    expect(writer.set).toHaveBeenCalledWith(
      STEP_UP_EVIDENCE_COOKIE_NAME,
      "",
      expect.objectContaining({
        path: STEP_UP_EVIDENCE_COOKIE_PATH,
        httpOnly: true,
        secure: true,
        sameSite: "strict",
        maxAge: 0,
        expires: new Date(0),
      })
    )
  })

  it("reads exactly one matching cookie and rejects duplicates", () => {
    const token = validToken()
    expect(
      readStepUpEvidenceCookie({
        getAll: () => [],
      })
    ).toEqual({ ok: false, reason: "missing" })
    expect(
      readStepUpEvidenceCookie({
        getAll: () => [
          { name: STEP_UP_EVIDENCE_COOKIE_NAME, value: token },
          { name: STEP_UP_EVIDENCE_COOKIE_NAME, value: token },
        ],
      })
    ).toEqual({ ok: false, reason: "duplicate" })
    expect(
      readStepUpEvidenceCookie({
        getAll: () => [{ name: STEP_UP_EVIDENCE_COOKIE_NAME, value: token }],
      })
    ).toEqual({ ok: true, token })
  })

  it.each([
    new Date(evaluatedAt.getTime()),
    new Date(evaluatedAt.getTime() - 1),
    new Date(evaluatedAt.getTime() + STEP_UP_MAX_HIGH_RISK_AGE_MS + 1),
    new Date("invalid"),
  ])("denies invalid expiry %#", (expiry) => {
    const writer = { set: vi.fn() }
    const result = setStepUpEvidenceCookie(
      writer,
      validToken(),
      expiry,
      evaluatedAt
    )
    expect(result.ok).toBe(false)
    expect(writer.set).not.toHaveBeenCalled()
  })

  it("denies malformed or oversized token without writer calls", () => {
    const writer = { set: vi.fn() }
    for (const token of [
      "",
      "not-a-token",
      "x".repeat(4097),
      Object("boxed"),
    ]) {
      const result = setStepUpEvidenceCookie(
        writer,
        token as string,
        signedExpiresAt,
        evaluatedAt
      )
      expect(result.ok).toBe(false)
    }
    expect(writer.set).not.toHaveBeenCalled()
  })

  it("maps cookie-store failure to sanitized unavailable", () => {
    const writer = {
      set: () => {
        throw new Error("cookie store failed")
      },
    }
    const result = setStepUpEvidenceCookie(
      writer,
      validToken(),
      signedExpiresAt,
      evaluatedAt
    )
    expect(result).toEqual({ ok: false, reason: "unavailable" })
    expect(JSON.stringify(result)).not.toContain(validToken())
  })

  it("maps reader and clear-store failures to sanitized unavailable", () => {
    const token = validToken()
    const read = readStepUpEvidenceCookie({
      getAll: () => {
        throw new Error(`reader failed: ${token}`)
      },
    })
    const clear = clearStepUpEvidenceCookie({
      set: () => {
        throw new Error(`clear failed: ${token}`)
      },
    })
    expect(read).toEqual({ ok: false, reason: "unavailable" })
    expect(clear).toEqual({ ok: false, reason: "unavailable" })
    expect(JSON.stringify({ read, clear })).not.toContain(token)
  })

  it.each([
    "2026-08-26T12:00:00.000Z",
    Number.NaN,
    Number.POSITIVE_INFINITY,
    new Date("invalid"),
  ])("rejects a malformed evaluation clock %#", (invalidEvaluatedAt) => {
    const writer = { set: vi.fn() }
    const result = setStepUpEvidenceCookie(
      writer,
      validToken(),
      signedExpiresAt,
      invalidEvaluatedAt as Date
    )
    expect(result).toEqual({ ok: false, reason: "invalid_expiry" })
    expect(writer.set).not.toHaveBeenCalled()
  })
})
