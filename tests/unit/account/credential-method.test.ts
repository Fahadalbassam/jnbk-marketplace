import { describe, expect, it } from "vitest"

import {
  buildCredentialMethodSummary,
  buildUnknownCredentialMethodSummary,
  mapConnectionToCredentialMethod,
} from "@/lib/account/credential-method"

describe("credential method summary", () => {
  it("maps password connections", () => {
    const summary = buildCredentialMethodSummary("jnbk-db")
    expect(summary.credentialMethod).toBe("password")
    expect(summary.canUsePasswordLogin).toBe(true)
    expect(summary.canAddPasswordLogin).toBe(false)
  })

  it("maps google connections", () => {
    expect(mapConnectionToCredentialMethod("google-oauth2")).toBe("google")
  })

  it("returns unknown for unsupported states", () => {
    expect(buildUnknownCredentialMethodSummary()).toEqual({
      credentialMethod: "unknown",
      canUsePasswordLogin: false,
      canAddPasswordLogin: false,
    })
  })
})
