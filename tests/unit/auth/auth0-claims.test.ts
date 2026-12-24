import { describe, expect, it } from "vitest"

import { normalizeTrustedAuth0Claims } from "@/lib/auth/auth0-claims"
import { AuthBoundaryError } from "@/lib/auth/auth-errors"
import {
  TEST_ALLOWED_CONNECTIONS,
  TEST_CONNECTION,
  TEST_ISSUER,
  testClaims,
} from "@/tests/helpers/auth-test-helpers"

const options = {
  expectedIssuer: TEST_ISSUER,
  allowedConnections: TEST_ALLOWED_CONNECTIONS,
}

describe("normalizeTrustedAuth0Claims", () => {
  it("accepts valid exact issuer and subject", () => {
    const result = normalizeTrustedAuth0Claims(testClaims(), options)
    expect(result.issuer).toBe(TEST_ISSUER)
    expect(result.subject).toBe("auth0|test-user-1")
    expect(result.connection).toBe(TEST_CONNECTION)
  })

  it.each([
    "550e8400-e29b-41d4-a716-446655440000",
    "urn:tenant/user?mode=opaque#✓",
    "  CaseSensitiveSubject  ",
  ])("preserves an opaque subject exactly: %s", (subject) => {
    const result = normalizeTrustedAuth0Claims(testClaims({ sub: subject }), options)
    expect(result.subject).toBe(subject)
  })

  it("rejects wrong issuer", () => {
    expect(() =>
      normalizeTrustedAuth0Claims(testClaims({ iss: "https://evil.example" }), options)
    ).toThrow(AuthBoundaryError)
  })

  it("rejects missing subject", () => {
    expect(() => normalizeTrustedAuth0Claims(testClaims({ sub: "" }), options)).toThrow(
      AuthBoundaryError
    )
  })

  it("rejects unknown connection", () => {
    expect(() =>
      normalizeTrustedAuth0Claims(testClaims({ connectionClaim: "unknown-conn" }), options)
    ).toThrow(AuthBoundaryError)
  })

  it("rejects malformed scalar claims", () => {
    expect(() =>
      normalizeTrustedAuth0Claims(testClaims({ sub: ["auth0|bad"] }), options)
    ).toThrow(AuthBoundaryError)
  })

  it("does not treat email as identity truth", () => {
    const result = normalizeTrustedAuth0Claims(
      testClaims({ email: "user@example.com", email_verified: true }),
      options
    )
    expect(result.email).toBe("user@example.com")
    expect(result.emailVerified).toBe(true)
    expect(result.subject).toBe("auth0|test-user-1")
  })

  it("rejects Auth0 role and metadata claims", () => {
    expect(() =>
      normalizeTrustedAuth0Claims(testClaims({ roles: ["admin"] }), options)
    ).toThrow(AuthBoundaryError)
    expect(() =>
      normalizeTrustedAuth0Claims(testClaims({ app_metadata: { role: "admin" } }), options)
    ).toThrow(AuthBoundaryError)
  })
})
