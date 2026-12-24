import { describe, expect, it } from "vitest"

import {
  deriveCsrfSessionBinding,
  issueCsrfToken,
  resolveCsrfSessionIdentifier,
  validateCsrfToken,
} from "@/lib/security/csrf"
import type { SessionData } from "@auth0/nextjs-auth0/types"

const secret = "s".repeat(32)

function sessionWithSid(sid: string): SessionData {
  return {
    user: { sub: "auth0|user" },
    tokenSet: {},
    internal: { sid, createdAt: 1_700_000_000 },
  } as SessionData
}

describe("csrf token", () => {
  it("issues and validates a bound token", () => {
    const binding = deriveCsrfSessionBinding(secret, "sid-session-1")
    const issued = issueCsrfToken(secret, binding, new Date("2026-01-01T00:00:00.000Z"))
    const result = validateCsrfToken(
      secret,
      issued.token,
      binding,
      new Date("2026-01-01T00:10:00.000Z")
    )
    expect(result).toEqual({ ok: true })
  })

  it("rejects missing token", () => {
    const binding = deriveCsrfSessionBinding(secret, "sid-1")
    expect(validateCsrfToken(secret, null, binding)).toEqual({
      ok: false,
      reason: "missing",
    })
  })

  it("rejects malformed token", () => {
    const binding = deriveCsrfSessionBinding(secret, "sid-1")
    expect(validateCsrfToken(secret, "not-a-token", binding)).toEqual({
      ok: false,
      reason: "malformed",
    })
  })

  it("rejects token from another session for the same user", () => {
    const bindingA = deriveCsrfSessionBinding(secret, "sid-a")
    const bindingB = deriveCsrfSessionBinding(secret, "sid-b")
    const issued = issueCsrfToken(secret, bindingA)
    expect(validateCsrfToken(secret, issued.token, bindingB)).toEqual({
      ok: false,
      reason: "invalid_mac",
    })
  })

  it("rejects same-second session creation collisions", () => {
    const bindingA = deriveCsrfSessionBinding(secret, "sid-created-same-second-a")
    const bindingB = deriveCsrfSessionBinding(secret, "sid-created-same-second-b")
    const issued = issueCsrfToken(secret, bindingA)
    expect(validateCsrfToken(secret, issued.token, bindingB)).toEqual({
      ok: false,
      reason: "invalid_mac",
    })
  })

  it("rejects token after session rotation", () => {
    const oldBinding = deriveCsrfSessionBinding(secret, "sid-before-rotation")
    const issued = issueCsrfToken(secret, oldBinding)
    const newBinding = deriveCsrfSessionBinding(secret, "sid-after-rotation")
    expect(validateCsrfToken(secret, issued.token, newBinding)).toEqual({
      ok: false,
      reason: "invalid_mac",
    })
  })

  it("fails closed when session identifier is missing", () => {
    const session = {
      user: { sub: "auth0|user" },
      internal: { createdAt: 1 },
    } as SessionData
    expect(resolveCsrfSessionIdentifier(session)).toBeNull()
  })

  it("binds to stable sid from session", () => {
    expect(resolveCsrfSessionIdentifier(sessionWithSid("sid-stable"))).toBe(
      "sid-stable"
    )
  })

  it("rejects expired token", () => {
    const binding = deriveCsrfSessionBinding(secret, "sid-1")
    const issued = issueCsrfToken(
      secret,
      binding,
      new Date("2026-01-01T00:00:00.000Z"),
      60
    )
    expect(
      validateCsrfToken(
        secret,
        issued.token,
        binding,
        new Date("2026-01-01T02:00:00.000Z")
      )
    ).toEqual({ ok: false, reason: "expired" })
  })
})
