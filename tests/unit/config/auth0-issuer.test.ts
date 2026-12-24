import { describe, expect, it } from "vitest"

import { validateAuth0IssuerBaseUrl } from "@/lib/config/auth0-issuer"

describe("validateAuth0IssuerBaseUrl", () => {
  it("accepts a normalized tenant issuer root", () => {
    const result = validateAuth0IssuerBaseUrl("https://tenant.auth0.com/")
    expect(result).toEqual({
      ok: true,
      normalizedIssuer: "https://tenant.auth0.com",
    })
  })

  it("rejects placeholder markers", () => {
    const result = validateAuth0IssuerBaseUrl("https://<tenant>.auth0.com")
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("contains_placeholder_markers")
    }
  })

  it("rejects authorize and token paths", () => {
    expect(validateAuth0IssuerBaseUrl("https://tenant.auth0.com/authorize").ok).toBe(false)
    expect(validateAuth0IssuerBaseUrl("https://tenant.auth0.com/oauth/token").ok).toBe(false)
  })

  it("rejects embedded credentials", () => {
    const result = validateAuth0IssuerBaseUrl(
      "https://user:" + "pass@tenant.auth0.com"
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("embedded_credentials_forbidden")
    }
  })

  it("rejects non-https issuers", () => {
    const result = validateAuth0IssuerBaseUrl("http://tenant.auth0.com")
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe("must_use_https")
    }
  })
})
