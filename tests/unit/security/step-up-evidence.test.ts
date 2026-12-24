import { createHmac } from "node:crypto"
import { describe, expect, it } from "vitest"

import {
  canonicalizeStepUpEvidencePayload,
  issueStepUpEvidenceToken,
  normalizeAuthenticationMethods,
  verifyStepUpEvidenceToken,
} from "@/lib/security/step-up/evidence"
import type {
  IssueStepUpEvidenceInput,
  StepUpEvidenceBindings,
  StepUpEvidencePayload,
} from "@/lib/security/step-up/types"
import {
  STEP_UP_AUTH_METHOD_MAX_COUNT,
  STEP_UP_AUTH_METHOD_MAX_LENGTH,
  STEP_UP_CLOCK_SKEW_MS,
  STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH,
  STEP_UP_MAX_HIGH_RISK_AGE_MS,
  STEP_UP_USER_ID_MAX_LENGTH,
  STEP_UP_WEB_SESSION_ID_MAX_LENGTH,
} from "@/lib/security/step-up/types"

const secret = "k".repeat(32)
const now = new Date("2026-08-25T12:00:00.000Z")

const bindings: StepUpEvidenceBindings = Object.freeze({
  userId: "00000000-0000-4000-8000-000000000701",
  identityLinkId: "link-step-up-1",
  webSessionId: "wsr_step_up_session_ref",
  actionFamily: "settlement_beneficiary_write",
  securityVersion: 3,
})

function issueInput(
  overrides: Partial<IssueStepUpEvidenceInput> = {}
): IssueStepUpEvidenceInput {
  return Object.freeze({
    bindings,
    authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1",
    authenticationMethods: Object.freeze(["pwd"]),
    authTime: now,
    now,
    ...overrides,
  })
}

function signTamperedPayload(
  payloadJson: string
): string {
  const payloadBytes = Buffer.from(payloadJson, "utf8")
  return buildTokenWithPayloadBytes(payloadBytes)
}

function signPayloadBytes(payloadBytes: Buffer): string {
  const mac = createHmac(
    "sha256",
    createHmac("sha256", Buffer.from(secret, "utf8"))
      .update("jnbk-step-up-key-v1\0", "utf8")
      .digest()
  )
    .update("jnbk-step-up-evidence-v1\0", "utf8")
    .update(payloadBytes)
    .digest("base64url")
  return mac
}

function buildTokenWithPayloadBytes(payloadBytes: Buffer): string {
  const mac = signPayloadBytes(payloadBytes)
  return `v1.${payloadBytes.toString("base64url")}.${mac}`
}

describe("step-up evidence", () => {
  it("issues evidence that verifies for the same bindings", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const verified = verifyStepUpEvidenceToken(
      secret,
      issued.token,
      bindings,
      now
    )
    expect(verified).toEqual({ ok: true, payload: issued.payload })
  })

  it("canonicalizes payload deterministically", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const first = canonicalizeStepUpEvidencePayload(issued.payload)
    const second = canonicalizeStepUpEvidencePayload(issued.payload)
    expect(first).toBe(second)
    expect(first).toContain('"actionFamily":"settlement_beneficiary_write"')
  })

  it("rejects modified payload bytes", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const payload = Buffer.from(parts[1]!, "base64url")
    payload[payload.length - 1] ^= 0xff
    const tampered = `${parts[0]}.${payload.toString("base64url")}.${parts[2]}`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "invalid_signature" })
  })

  it("rejects noncanonical base64url payload segment with inserted invalid character", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const malformedPayload = `${parts[1]!.slice(0, 4)}!${parts[1]!.slice(4)}`
    const tampered = `${parts[0]}.${malformedPayload}.${parts[2]}`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects modified signature", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const tampered = `${parts[0]}.${parts[1]}.invalid-mac`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "invalid_signature" })
  })

  it("rejects noncanonical base64url signature segment", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]!.slice(0, 4)}!${parts[2]!.slice(4)}`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects unknown payload fields", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const payloadJson = Buffer.from(parts[1]!, "base64url").toString("utf8")
    const payload = JSON.parse(payloadJson) as Record<string, unknown>
    payload.extra = "not-allowed"
    const tampered = signTamperedPayload(JSON.stringify(payload))
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "unknown_field" })
  })

  it("rejects unsupported schema version", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const reordered = canonicalizeStepUpEvidencePayload({
      ...(issued.payload as StepUpEvidencePayload),
      schemaVersion: 99 as never,
    })
    const tampered = signTamperedPayload(reordered)
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toMatchObject({ ok: false, reason: "unsupported_schema" })
  })

  it("rejects unsupported action family", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const payloadJson = Buffer.from(parts[1]!, "base64url").toString("utf8")
    const payload = JSON.parse(payloadJson) as Record<string, unknown>
    payload.actionFamily = "other_action"
    const tampered = signTamperedPayload(JSON.stringify(payload))
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "unsupported_action_family" })
  })

  it("rejects wrong user", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, {
        ...bindings,
        userId: "00000000-0000-4000-8000-000000000702",
      })
    ).toEqual({ ok: false, reason: "wrong_user" })
  })

  it("rejects wrong web session", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, {
        ...bindings,
        webSessionId: "other-session",
      })
    ).toEqual({ ok: false, reason: "wrong_web_session" })
  })

  it("rejects wrong identity link", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, {
        ...bindings,
        identityLinkId: "other-link",
      })
    ).toEqual({ ok: false, reason: "wrong_identity_link" })
  })

  it("rejects wrong security version", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, {
        ...bindings,
        securityVersion: 99,
      })
    ).toEqual({ ok: false, reason: "wrong_security_version" })
  })

  it("rejects binding action family mismatch", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(
      verifyStepUpEvidenceToken(
        secret,
        issued.token,
        {
          ...bindings,
          actionFamily: "other_family" as never,
        },
        now
      )
    ).toEqual({ ok: false, reason: "wrong_action_family" })
  })

  it("rejects future authTime beyond skew", () => {
    const futureAuth = new Date(now.getTime() + 60_000)
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        authTime: futureAuth.toISOString(),
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "future_auth_time" })
  })

  it("rejects stale authTime beyond five-minute maximum", () => {
    const staleAuth = new Date(
      now.getTime() - STEP_UP_MAX_HIGH_RISK_AGE_MS - 1
    )
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        authTime: staleAuth.toISOString(),
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "stale_auth_time" })
  })

  it("rejects future issuedAt beyond skew", () => {
    const futureIssue = new Date(now.getTime() + 60_000)
    const issued = issueStepUpEvidenceToken(
      secret,
      issueInput({ now: futureIssue, authTime: now })
    )
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
    ).toEqual({ ok: false, reason: "future_issued_at" })
  })

  it("rejects expired evidence at exact expiry instant", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const exactExpiry = new Date(Date.parse(issued.payload.expiresAt))
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, bindings, exactExpiry)
    ).toEqual({ ok: false, reason: "expired" })
  })

  it("accepts evidence one millisecond before expiry", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const boundary = new Date(Date.parse(issued.payload.expiresAt) - 1)
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, bindings, boundary)
    ).toEqual({ ok: true, payload: issued.payload })
  })

  it("rejects evidence older than five-minute maximum", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const afterMaxAge = new Date(
      now.getTime() + STEP_UP_MAX_HIGH_RISK_AGE_MS + 1
    )
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, bindings, afterMaxAge)
    ).toMatchObject({ ok: false })
  })

  it("rejects signed lifetime when expiresAt equals issuedAt", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        expiresAt: issued.payload.issuedAt,
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "invalid_lifetime" })
  })

  it("rejects signed lifetime when expiresAt is before issuedAt", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        expiresAt: new Date(
          Date.parse(issued.payload.issuedAt) - 1
        ).toISOString(),
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "invalid_lifetime" })
  })

  it("rejects signed lifetime one millisecond beyond allowed maximum", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        expiresAt: new Date(
          Date.parse(issued.payload.issuedAt) +
            STEP_UP_MAX_HIGH_RISK_AGE_MS +
            1
        ).toISOString(),
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "invalid_lifetime" })
  })

  it("rejects next-day signed expiresAt", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        expiresAt: new Date(
          Date.parse(issued.payload.issuedAt) + 24 * 60 * 60 * 1_000
        ).toISOString(),
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "invalid_lifetime" })
  })

  it("accepts exact valid signed lifetime", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
    ).toEqual({ ok: true, payload: issued.payload })
    expect(
      Date.parse(issued.payload.expiresAt) -
        Date.parse(issued.payload.issuedAt)
    ).toBe(STEP_UP_MAX_HIGH_RISK_AGE_MS)
  })

  it("rejects zero authentication methods", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({ authenticationMethods: Object.freeze([]) })
      )
    ).toThrow()
  })

  it("rejects more than maximum authentication methods", () => {
    const methods = Object.freeze(
      Array.from(
        { length: STEP_UP_AUTH_METHOD_MAX_COUNT + 1 },
        (_, index) => `m${index}`
      )
    )
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({ authenticationMethods: methods })
      )
    ).toThrow()
  })

  it("rejects raw authentication method count above maximum before deduplication", () => {
    expect(
      normalizeAuthenticationMethods(Array(17).fill("pwd"))
    ).toBeNull()
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          authenticationMethods: Object.freeze(Array(17).fill("pwd")),
        })
      )
    ).toThrow()
  })

  it("rejects oversized authentication method", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          authenticationMethods: Object.freeze(["a".repeat(STEP_UP_AUTH_METHOD_MAX_LENGTH + 1)]),
        })
      )
    ).toThrow()
  })

  it("rejects illegal authentication method characters", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          authenticationMethods: Object.freeze(["pwd@invalid"]),
        })
      )
    ).toThrow()
  })

  it("normalizes duplicate authentication methods once at issuance", () => {
    const issued = issueStepUpEvidenceToken(
      secret,
      issueInput({
        authenticationMethods: Object.freeze(["pwd", "pwd", "mfa"]),
      })
    )
    expect(issued.payload.authenticationMethods).toEqual(["mfa", "pwd"])
  })

  it("issues authentication methods in deterministic sorted order", () => {
    const first = issueStepUpEvidenceToken(
      secret,
      issueInput({
        authenticationMethods: Object.freeze(["mfa", "pwd", "otp"]),
      })
    )
    const second = issueStepUpEvidenceToken(
      secret,
      issueInput({
        authenticationMethods: Object.freeze(["otp", "pwd", "mfa"]),
      })
    )
    expect(first.payload.authenticationMethods).toEqual(["mfa", "otp", "pwd"])
    expect(second.payload.authenticationMethods).toEqual(["mfa", "otp", "pwd"])
  })

  it("rejects signed noncanonical authentication method order", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        authenticationMethods: Object.freeze(["pwd", "mfa"]),
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects oversized user identifier", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: {
            ...bindings,
            userId: "u".repeat(STEP_UP_USER_ID_MAX_LENGTH + 1),
          },
        })
      )
    ).toThrow()
  })

  it("rejects oversized identity link identifier", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: {
            ...bindings,
            identityLinkId: "l".repeat(STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH + 1),
          },
        })
      )
    ).toThrow()
  })

  it("rejects oversized web session identifier", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: {
            ...bindings,
            webSessionId: "s".repeat(STEP_UP_WEB_SESSION_ID_MAX_LENGTH + 1),
          },
        })
      )
    ).toThrow()
  })

  it("rejects malformed JTI", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        jti: "not-canonical-jti",
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("normalizes trimmed authentication methods at issuance", () => {
    const normalized = normalizeAuthenticationMethods([" pwd ", "mfa"])
    expect(normalized).toEqual(["mfa", "pwd"])
  })

  it("rejects issuance with unsupported action family before signing", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: {
            ...bindings,
            actionFamily: "other_action" as never,
          },
        })
      )
    ).toThrow()
  })

  it("rejects issuance with unsupported authentication context before signing", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          authenticationContext: "UNSUPPORTED_CONTEXT" as never,
        })
      )
    ).toThrow()
  })

  it("rejects issuance with negative security version before signing", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: { ...bindings, securityVersion: -1 },
        })
      )
    ).toThrow()
  })

  it("rejects issuance with fractional security version before signing", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: { ...bindings, securityVersion: 1.5 },
        })
      )
    ).toThrow()
  })

  it("rejects issuance with unsafe integer security version before signing", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: {
            ...bindings,
            securityVersion: Number.MAX_SAFE_INTEGER + 1,
          },
        })
      )
    ).toThrow()
  })

  it("rejects signed token with unsupported authentication context", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        authenticationContext: "UNSUPPORTED_CONTEXT" as never,
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "unsupported_authentication_context" })
  })

  it("rejects payload segment with base64url padding", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const tampered = `${parts[0]}.${parts[1]}=.${parts[2]}`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects payload segment with whitespace", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const tampered = `${parts[0]}.${parts[1]!} .${parts[2]}`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects signature segment with base64url padding", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]}=`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects signature segment with whitespace", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]!} `
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("returns only tokens within verifier maximum length", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(issued.token.length).toBeLessThanOrEqual(4096)
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
    ).toEqual({ ok: true, payload: issued.payload })
  })

  it("rejects issuance when canonical token exceeds maximum length", () => {
    const cjk = "\u6F22"
    const oversizedBindings = {
      ...bindings,
      userId: cjk.repeat(STEP_UP_USER_ID_MAX_LENGTH),
      identityLinkId: cjk.repeat(STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH),
      webSessionId: cjk.repeat(STEP_UP_WEB_SESSION_ID_MAX_LENGTH),
    }
    const maxAuthMethods = Object.freeze(
      Array.from({ length: STEP_UP_AUTH_METHOD_MAX_COUNT }, (_, index) =>
        `m${index}`.padEnd(STEP_UP_AUTH_METHOD_MAX_LENGTH, "x")
      )
    )
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: oversizedBindings,
          authenticationMethods: maxAuthMethods,
        })
      )
    ).toThrow("Step-up evidence token exceeds maximum length")
  })

  it("rejects verifier input longer than maximum token length", () => {
    const overlongPayload = "A".repeat(4097)
    const overlongToken = `v1.${overlongPayload}.BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB`
    expect(overlongToken.length).toBeGreaterThan(4096)
    expect(
      verifyStepUpEvidenceToken(secret, overlongToken, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects verification with invalid verifier clock", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(
      verifyStepUpEvidenceToken(
        secret,
        issued.token,
        bindings,
        new Date("invalid")
      )
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects expired evidence even when verifier clock is invalid", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const afterExpiry = new Date(
      now.getTime() + STEP_UP_MAX_HIGH_RISK_AGE_MS + 1
    )
    expect(
      verifyStepUpEvidenceToken(
        secret,
        issued.token,
        bindings,
        afterExpiry
      )
    ).toEqual({ ok: false, reason: "expired" })
    expect(
      verifyStepUpEvidenceToken(
        secret,
        issued.token,
        bindings,
        new Date("invalid")
      )
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("accepts evidence with valid verifier clock unchanged", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
    ).toEqual({ ok: true, payload: issued.payload })
  })

  it("rejects issuance with stale authTime before signing", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          authTime: new Date(
            now.getTime() - STEP_UP_MAX_HIGH_RISK_AGE_MS - 1
          ),
        })
      )
    ).toThrow()
  })

  it("rejects issuance with future authTime beyond skew before signing", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          authTime: new Date(now.getTime() + STEP_UP_CLOCK_SKEW_MS + 1),
        })
      )
    ).toThrow()
  })

  it("rejects issuance with invalid Date before signing", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({ authTime: new Date("invalid") })
      )
    ).toThrow()
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({ now: new Date("invalid") })
      )
    ).toThrow()
  })

  it.each([
    {
      label: "exact now",
      authTime: now,
    },
    {
      label: "max age boundary",
      authTime: new Date(now.getTime() - STEP_UP_MAX_HIGH_RISK_AGE_MS),
    },
    {
      label: "future skew boundary",
      authTime: new Date(now.getTime() + STEP_UP_CLOCK_SKEW_MS),
    },
  ])(
    "issued token immediately round-trips for $label",
    ({ authTime }) => {
      const issued = issueStepUpEvidenceToken(
        secret,
        issueInput({ authTime, now })
      )
      expect(
        verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
      ).toEqual({ ok: true, payload: issued.payload })
    }
  )

  it("accepts MAX_SAFE_INTEGER security version when otherwise valid", () => {
    const maxBindings = { ...bindings, securityVersion: Number.MAX_SAFE_INTEGER }
    const issued = issueStepUpEvidenceToken(
      secret,
      issueInput({ bindings: maxBindings })
    )
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, maxBindings, now)
    ).toEqual({ ok: true, payload: issued.payload })
  })

  it("rejects signed token with unsafe integer security version", () => {
    const unsafeVersion = Number.MAX_SAFE_INTEGER + 1
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      canonicalizeStepUpEvidencePayload({
        ...(issued.payload as StepUpEvidencePayload),
        securityVersion: unsafeVersion,
      })
    )
    expect(
      verifyStepUpEvidenceToken(
        secret,
        tampered,
        { ...bindings, securityVersion: unsafeVersion },
        now
      )
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects signed token with NaN security version", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      JSON.stringify({
        ...JSON.parse(
          canonicalizeStepUpEvidencePayload(issued.payload as StepUpEvidencePayload)
        ),
        securityVersion: NaN,
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects signed token with Infinity security version", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const tampered = signTamperedPayload(
      JSON.stringify({
        ...JSON.parse(
          canonicalizeStepUpEvidencePayload(issued.payload as StepUpEvidencePayload)
        ),
        securityVersion: Infinity,
      })
    )
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects issuance with NaN security version", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: { ...bindings, securityVersion: NaN },
        })
      )
    ).toThrow()
  })

  it("rejects issuance with Infinity security version", () => {
    expect(() =>
      issueStepUpEvidenceToken(
        secret,
        issueInput({
          bindings: { ...bindings, securityVersion: Infinity },
        })
      )
    ).toThrow()
  })

  it("authenticates exact payload bytes for ASCII payloads", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const payloadBytes = Buffer.from(parts[1]!, "base64url")
    payloadBytes[payloadBytes.length - 1] ^= 0x01
    const tampered = `v1.${payloadBytes.toString("base64url")}.${parts[2]}`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "invalid_signature" })
  })

  it("accepts valid Unicode payloads with byte-exact round-trip", () => {
    const unicodeBindings = {
      ...bindings,
      identityLinkId: "link-日本語",
    }
    const issued = issueStepUpEvidenceToken(
      secret,
      issueInput({ bindings: unicodeBindings })
    )
    expect(
      verifyStepUpEvidenceToken(secret, issued.token, unicodeBindings, now)
    ).toEqual({ ok: true, payload: issued.payload })
  })

  it("rejects invalid UTF-8 payload bytes with preserved original MAC", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const payloadBytes = Buffer.from(parts[1]!, "base64url")
    payloadBytes[10] = 0xff
    const tampered = `v1.${payloadBytes.toString("base64url")}.${parts[2]}`
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "invalid_signature" })
  })

  it("rejects fatal UTF-8 decoding after valid MAC recomputation", () => {
    const replacementBindings = {
      ...bindings,
      identityLinkId: `link\uFFFD-step-up`,
    }
    const issued = issueStepUpEvidenceToken(
      secret,
      issueInput({ bindings: replacementBindings })
    )
    const parts = issued.token.split(".")
    const payloadBytes = Buffer.from(parts[1]!, "base64url")
    const replacementUtf8 = Buffer.from([0xef, 0xbf, 0xbd])
    const replacementIndex = payloadBytes.indexOf(replacementUtf8)
    expect(replacementIndex).toBeGreaterThanOrEqual(0)
    const malformedBytes = Buffer.from([0xf0, 0x90, 0x80])
    malformedBytes.copy(payloadBytes, replacementIndex)
    const tampered = buildTokenWithPayloadBytes(payloadBytes)
    expect(
      verifyStepUpEvidenceToken(secret, tampered, replacementBindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("rejects another malformed UTF-8 payload sequence with valid MAC", () => {
    const issued = issueStepUpEvidenceToken(secret, issueInput())
    const parts = issued.token.split(".")
    const payloadBytes = Buffer.from(parts[1]!, "base64url")
    payloadBytes[20] = 0xff
    const tampered = buildTokenWithPayloadBytes(payloadBytes)
    expect(
      verifyStepUpEvidenceToken(secret, tampered, bindings, now)
    ).toEqual({ ok: false, reason: "malformed" })
  })

  describe("runtime shape validation at issuance", () => {
    it.each([
      {
        label: "userId array",
        bindings: { ...bindings, userId: ["x"] as never },
      },
      {
        label: "identityLinkId array",
        bindings: { ...bindings, identityLinkId: ["x"] as never },
      },
      {
        label: "webSessionId array",
        bindings: { ...bindings, webSessionId: ["x"] as never },
      },
      {
        label: "userId object with length",
        bindings: { ...bindings, userId: { length: 1 } as never },
      },
      {
        label: "userId boxed String",
        bindings: { ...bindings, userId: new String("x") as never },
      },
    ])("rejects hostile identifier runtime shape: $label", ({ bindings: hostileBindings }) => {
      expect(() =>
        issueStepUpEvidenceToken(
          secret,
          issueInput({ bindings: hostileBindings })
        )
      ).toThrow()
    })

    it.each([
      { label: "scalar pwd", methods: "pwd" as never },
      { label: "array-like object", methods: { 0: "pwd", length: 1 } as never },
      { label: "array with number", methods: ["pwd", 123] as never },
      { label: "array with boxed String", methods: [new String("pwd")] as never },
      { label: "null", methods: null as never },
      { label: "undefined", methods: undefined as never },
    ])("rejects hostile authenticationMethods runtime shape: $label", ({ methods }) => {
      expect(() =>
        issueStepUpEvidenceToken(
          secret,
          issueInput({ authenticationMethods: methods })
        )
      ).toThrow()
      expect(normalizeAuthenticationMethods(methods)).toBeNull()
    })

    it("snapshots an accessor-backed action family once before signing", () => {
      let actionFamilyReads = 0
      const hostileBindings = Object.freeze({
        ...bindings,
        get actionFamily() {
          actionFamilyReads += 1
          return (actionFamilyReads === 1
            ? "settlement_beneficiary_write"
            : "unsupported_after_validation") as StepUpEvidenceBindings["actionFamily"]
        },
      })

      const issued = issueStepUpEvidenceToken(
        secret,
        issueInput({ bindings: hostileBindings })
      )

      expect(actionFamilyReads).toBe(1)
      expect(issued.payload.actionFamily).toBe(
        "settlement_beneficiary_write"
      )
      expect(
        verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
      ).toEqual({ ok: true, payload: issued.payload })
    })

    it("snapshots an accessor-backed user identifier once before signing", () => {
      let userIdReads = 0
      const hostileBindings = Object.freeze({
        ...bindings,
        get userId() {
          userIdReads += 1
          return (userIdReads === 1 ? bindings.userId : ["bad"]) as string
        },
      })

      const issued = issueStepUpEvidenceToken(
        secret,
        issueInput({ bindings: hostileBindings })
      )

      expect(userIdReads).toBe(1)
      expect(issued.payload.userId).toBe(bindings.userId)
      expect(
        verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
      ).toEqual({ ok: true, payload: issued.payload })
    })

    it("snapshots an accessor-backed authentication context once", () => {
      let authenticationContextReads = 0
      const hostileInput = Object.freeze({
        bindings,
        get authenticationContext() {
          authenticationContextReads += 1
          return (authenticationContextReads === 1
            ? "AUTH0_OIDC_FRESH_LOGIN_V1"
            : "UNSUPPORTED_CONTEXT") as IssueStepUpEvidenceInput["authenticationContext"]
        },
        authenticationMethods: Object.freeze(["pwd"]),
        authTime: now,
        now,
      })

      const issued = issueStepUpEvidenceToken(secret, hostileInput)

      expect(authenticationContextReads).toBe(1)
      expect(issued.payload.authenticationContext).toBe(
        "AUTH0_OIDC_FRESH_LOGIN_V1"
      )
      expect(
        verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
      ).toEqual({ ok: true, payload: issued.payload })
    })

    it("uses intrinsic one-time Date snapshots for canonical timestamps", () => {
      let nowReads = 0
      let authTimeReads = 0
      let overriddenGetTimeCalls = 0
      let overriddenToISOStringCalls = 0
      const hostileNow = new Date(now)
      Object.defineProperties(hostileNow, {
        getTime: {
          value: () => {
            overriddenGetTimeCalls += 1
            return now.getTime() + overriddenGetTimeCalls * 60_000
          },
        },
        toISOString: {
          value: () => {
            overriddenToISOStringCalls += 1
            return "not-an-instant"
          },
        },
      })
      const hostileInput = Object.freeze({
        bindings,
        authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1" as const,
        authenticationMethods: Object.freeze(["pwd"]),
        get authTime() {
          authTimeReads += 1
          return authTimeReads === 1
            ? now
            : new Date(now.getTime() - STEP_UP_MAX_HIGH_RISK_AGE_MS - 1)
        },
        get now() {
          nowReads += 1
          return nowReads === 1
            ? hostileNow
            : new Date(now.getTime() + 60_000)
        },
      })

      const issued = issueStepUpEvidenceToken(secret, hostileInput)

      expect(nowReads).toBe(1)
      expect(authTimeReads).toBe(1)
      expect(overriddenGetTimeCalls).toBe(0)
      expect(overriddenToISOStringCalls).toBe(0)
      expect(issued.payload.issuedAt).toBe(now.toISOString())
      expect(issued.payload.authTime).toBe(now.toISOString())
      expect(
        verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
      ).toEqual({ ok: true, payload: issued.payload })
    })

    it("snapshots each authentication method element once without iteration", () => {
      let lengthReads = 0
      let firstMethodReads = 0
      let iteratorReads = 0
      const methods = new Proxy(["pwd"], {
        get(target, property, receiver) {
          if (property === "length") lengthReads += 1
          if (property === "0") firstMethodReads += 1
          if (property === Symbol.iterator) iteratorReads += 1
          return Reflect.get(target, property, receiver)
        },
      })

      const issued = issueStepUpEvidenceToken(
        secret,
        issueInput({ authenticationMethods: methods })
      )

      expect(lengthReads).toBe(1)
      expect(firstMethodReads).toBe(1)
      expect(iteratorReads).toBe(0)
      expect(issued.payload.authenticationMethods).toEqual(["pwd"])
      expect(
        verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
      ).toEqual({ ok: true, payload: issued.payload })
    })

    it.each([
      {
        label: "primitive string identifiers",
        input: issueInput(),
        expectedMethods: ["pwd"],
      },
      {
        label: "deduplicated sorted methods",
        input: issueInput({
          authenticationMethods: Object.freeze(["pwd", "pwd", "mfa"]),
        }),
        expectedMethods: ["mfa", "pwd"],
      },
    ])(
      "preserves issue-verify invariant for valid runtime shapes: $label",
      ({ input, expectedMethods }) => {
        const issued = issueStepUpEvidenceToken(secret, input)
        expect(issued.payload.authenticationMethods).toEqual(expectedMethods)
        expect(
          verifyStepUpEvidenceToken(secret, issued.token, bindings, now)
        ).toEqual({ ok: true, payload: issued.payload })
      }
    )
  })
})
