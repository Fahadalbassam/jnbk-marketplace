import { describe, expect, it } from "vitest"

import { sessionUserToTrustedClaims } from "@/lib/auth/callback-orchestration"
import { minimizeAuth0Session } from "@/lib/auth/session-minimization"
import {
  deriveUpstreamRegistrationProfileHints,
  readUpstreamRegistrationProfileHints,
  setUpstreamRegistrationProfileHints,
  UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY,
} from "@/lib/auth/upstream-registration-profile-hints"
import {
  readJnbkSessionMetadata,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"
import { AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT } from "@/lib/config/auth0-schema"
import { evaluateShopSellerWorkspaceAuthority } from "@/lib/domain/marketplace/workspace-capabilities"
import { TEST_CONNECTION, TEST_ISSUER } from "@/tests/helpers/auth-test-helpers"

function enabledAuth0Config() {
  return {
    enabled: true as const,
    domain: "tenant.auth0.com",
    issuerBaseUrl: TEST_ISSUER,
    clientId: "web-client-id",
    clientSecret: "web-client-secret",
    appBaseUrl: "http://localhost:3000",
    audience: "https://api.jnbk.sa",
    secret: "x".repeat(32),
    tokenClockToleranceSeconds: 60,
    loginEnabled: true,
    mobileApiEnabled: false,
    connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
    allowedConnections: [TEST_CONNECTION],
  }
}

describe("upstream registration profile hints", () => {
  it("derives only a bounded display-name hint from the upstream name", () => {
    const hints = deriveUpstreamRegistrationProfileHints({
      name: "  Google   Display Name  ",
      nickname: "must-not-be-used",
      email: "must-not-be-used@example.com",
      picture: "https://images.example/avatar.png",
    })

    expect(hints).toEqual({ displayNameHint: "Google Display Name" })
    expect(Object.isFrozen(hints)).toBe(true)
  })

  it("uses safe given and family names only when no usable full name exists", () => {
    expect(
      deriveUpstreamRegistrationProfileHints({
        given_name: "  Nora ",
        family_name: " Al Saud  ",
      })
    ).toEqual({ displayNameHint: "Nora Al Saud" })

    expect(
      deriveUpstreamRegistrationProfileHints({
        name: "not-a-name@example.com",
        given_name: "Nora",
        family_name: "Al Saud",
      })
    ).toEqual({ displayNameHint: "Nora Al Saud" })
  })

  it.each([
    ["control character", "Valid\u0000Name"],
    ["bidi override character", "Valid\u202eName"],
    ["bidi isolate character", "Valid\u2066Name"],
    ["over 80 code points", "🙂".repeat(81)],
    ["email-shaped value", "person@example.com"],
    ["compatibility email-shaped value", "person＠example.com"],
    ["display-address value", "Person <person@example.com>"],
    ["compatibility sentinel", "Member"],
    ["case-folded compatibility sentinel", "  mEmBeR  "],
  ])("rejects %s", (_label, name) => {
    expect(deriveUpstreamRegistrationProfileHints({ name })).toEqual({})
  })

  it("never falls back to nickname, email, or picture", () => {
    expect(
      deriveUpstreamRegistrationProfileHints({
        nickname: "Public Looking Nickname",
        email: "person@example.com",
        email_verified: true,
        picture: "https://images.example/avatar.png",
      })
    ).toEqual({})
  })

  it("strictly rejects missing, legacy, malformed, and extra-key session values", () => {
    expect(readUpstreamRegistrationProfileHints(null)).toEqual({})
    expect(readUpstreamRegistrationProfileHints({ user: {} } as never)).toEqual(
      {}
    )
    expect(
      readUpstreamRegistrationProfileHints({
        [UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY]: {
          version: 1,
          displayNameHint: "Member",
        },
      } as never)
    ).toEqual({})
    expect(
      readUpstreamRegistrationProfileHints({
        [UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY]: {
          version: 1,
          displayNameHint: "Valid Name",
          email: "hidden@example.com",
        },
      } as never)
    ).toEqual({})
  })

  it("stores and reads only the strict versioned hint object", () => {
    const session = { user: {} } as never
    setUpstreamRegistrationProfileHints(session, {
      displayNameHint: "Valid Name",
    })

    expect(session[UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY]).toEqual({
      version: 1,
      displayNameHint: "Valid Name",
    })
    expect(readUpstreamRegistrationProfileHints(session)).toEqual({
      displayNameHint: "Valid Name",
    })

    setUpstreamRegistrationProfileHints(session, {
      displayNameHint: "person@example.com",
    })
    expect(UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY in session).toBe(
      false
    )
  })

  it("minimizes raw profile and token data while preserving the separate hint", () => {
    const source = {
      user: {
        sub: "auth0|profile-hint-user",
        name: "Google Display Name",
        given_name: "GivenSecret",
        family_name: "FamilySecret",
        nickname: "NicknameSecret",
        email: "hidden@example.com",
        email_verified: true,
        picture: "https://images.example/avatar-secret.png",
        roles: ["admin"],
        permissions: ["shop.sell"],
        app_metadata: { role: "admin" },
        [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
      },
      tokenSet: {
        accessToken: "access-secret",
        refreshToken: "refresh-secret",
      },
      idToken: "id-secret",
      internal: { sid: "provider-sid", createdAt: 1_700_000_000 },
    } as never
    const rawRef = `wsr1_${"H".repeat(43)}`
    setJnbkSessionMetadata(source, rawRef)

    const minimized = minimizeAuth0Session(
      source,
      AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT
    )

    expect(minimized.user).toEqual({
      sub: "auth0|profile-hint-user",
      [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
    })
    expect(readJnbkSessionMetadata(minimized)?.webSessionRef).toBe(rawRef)
    expect(readUpstreamRegistrationProfileHints(minimized)).toEqual({
      displayNameHint: "Google Display Name",
    })
    expect(minimized[UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY]).toEqual({
      version: 1,
      displayNameHint: "Google Display Name",
    })

    const serialized = JSON.stringify(minimized)
    expect(serialized).not.toMatch(
      /GivenSecret|FamilySecret|NicknameSecret|hidden@example|avatar-secret|access-secret|refresh-secret|id-secret|app_metadata|permissions|roles/
    )
  })

  it("preserves an existing strict hint when minimizing an already-minimized session", () => {
    const first = minimizeAuth0Session(
      {
        user: {
          sub: "auth0|repeat-minimize",
          name: "Persisted Hint",
          [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
        },
      } as never,
      AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT
    )
    const second = minimizeAuth0Session(
      first,
      AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT
    )

    expect(readUpstreamRegistrationProfileHints(second)).toEqual({
      displayNameHint: "Persisted Hint",
    })
  })

  it("does not expand trusted claims or grant a marketplace capability", () => {
    const minimized = minimizeAuth0Session(
      {
        user: {
          sub: "auth0|authority-isolation",
          name: "Seller Looking Name",
          roles: ["admin"],
          permissions: ["shop.sell"],
          [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
        },
      } as never,
      AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT
    )
    const claims = sessionUserToTrustedClaims(
      minimized.user as Record<string, unknown>,
      enabledAuth0Config()
    )

    expect(claims).toEqual({
      iss: TEST_ISSUER,
      sub: "auth0|authority-isolation",
      connectionClaim: TEST_CONNECTION,
    })
    expect(
      evaluateShopSellerWorkspaceAuthority({
        accountState: "enabled",
        capabilitySourceStatus: "AVAILABLE",
        capabilityCodes: [],
        displayNameHint: "Seller Looking Name",
      } as never)
    ).toEqual({
      state: "NOT_ACTIVATED",
      workspaceGranted: false,
      canCreateListing: false,
      canManageListing: false,
      canPublishListing: false,
    })
  })
})
