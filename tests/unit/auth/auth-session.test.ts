import { describe, expect, it, vi } from "vitest"

import {
  getOptionalJnbkPrincipal,
  getOptionalTrustedAuthIdentity,
  requireJnbkPrincipal,
  requireTrustedAuthIdentity,
  setAuthSessionDepsForTests,
} from "@/lib/auth/auth-session"
import { AuthSessionError } from "@/lib/auth/auth-session-errors"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createInMemoryAuthDb,
  TEST_ALLOWED_CONNECTIONS,
  TEST_CONNECTION,
  TEST_ISSUER,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import {
  digestWebSessionRef,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"

const enabledConfig: EnabledAuth0Config = {
  enabled: true,
  domain: "tenant.auth0.com",
  issuerBaseUrl: TEST_ISSUER,
  clientId: "client",
  clientSecret: "secret",
  appBaseUrl: "http://localhost:3000",
  audience: "https://api.jnbk.sa",
  secret: "a".repeat(32),
  mobileClientId: "mobile",
  tokenClockToleranceSeconds: 60,
  loginEnabled: false,
  mobileApiEnabled: false,
  connectionClaimNamespace: "https://jnbk.sa/claims/connection",
  allowedConnections: [...TEST_ALLOWED_CONNECTIONS],
}

function validSession() {
  return {
    user: {
      sub: "auth0|session-user",
      [enabledConfig.connectionClaimNamespace]: TEST_CONNECTION,
      email: "user@example.com",
      email_verified: true,
    },
    tokenSet: {
      accessToken: "access-token-secret",
      idToken: "id-token-secret",
      refreshToken: "refresh-token-secret",
      expiresAt: Date.now() / 1000 + 3600,
    },
    internal: {
      sid: "sid-1",
      createdAt: Math.floor(Date.now() / 1000),
    },
  }
}

describe("auth session adapter", () => {
  it("returns null when Auth0 is disabled", async () => {
    const identity = await getOptionalTrustedAuthIdentity({
      auth0: { enabled: false },
      getSession: async () => validSession(),
    })
    expect(identity).toBeNull()
  })

  it("returns null when no session exists", async () => {
    const identity = await getOptionalTrustedAuthIdentity({
      auth0: enabledConfig,
      getSession: async () => null,
    })
    expect(identity).toBeNull()
  })

  it("fails required helper when no session exists", async () => {
    await expect(
      requireTrustedAuthIdentity({
        auth0: enabledConfig,
        getSession: async () => null,
      })
    ).rejects.toBeInstanceOf(AuthSessionError)
  })

  it("maps a valid session to trusted-auth input without raw tokens", async () => {
    const identity = await getOptionalTrustedAuthIdentity({
      auth0: enabledConfig,
      getSession: async () => validSession(),
    })

    expect(identity).not.toBeNull()
    expect(identity).toMatchObject({
      issuer: TEST_ISSUER,
      subject: "auth0|session-user",
      connection: TEST_CONNECTION,
    })
    expect(identity).not.toHaveProperty("tokenSet")
    expect(JSON.stringify(identity)).not.toContain("access-token-secret")
    expect(JSON.stringify(identity)).not.toContain("refresh-token-secret")
    expect(JSON.stringify(identity)).not.toContain("id-token-secret")
  })

  it("fails closed for malformed session claims", async () => {
    const identity = await getOptionalTrustedAuthIdentity({
      auth0: enabledConfig,
      getSession: async () => ({
        ...validSession(),
        user: { sub: "" },
      }),
    })
    expect(identity).toBeNull()
  })

  it("resolves principal only through explicit helper calls", async () => {
    const resolveSpy = vi.spyOn(
      await import("@/lib/auth/principal-resolution"),
      "resolvePrincipal"
    )

    await getOptionalTrustedAuthIdentity({
      auth0: enabledConfig,
      getSession: async () => validSession(),
    })

    expect(resolveSpy).not.toHaveBeenCalled()
    resolveSpy.mockRestore()
  })

  it("supports injected repositories for principal resolution", async () => {
    const { db } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const identityLinks = new IdentityLinkRepository({ db })
    const webSessions = new WebSessionRepository({ db })
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId("00000000-0000-4000-8000-000000000099")

    await users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })
    await identityLinks.createLink(ctx, {
      linkId: "00000000-0000-4000-8000-000000000098",
      userId,
      issuer: TEST_ISSUER,
      subject: "auth0|session-user",
      connection: TEST_CONNECTION,
    })
    const webSessionRef = `wsr1_${"H".repeat(43)}`
    await webSessions.create(ctx, {
      userId,
      identityLinkId: "00000000-0000-4000-8000-000000000098",
      tokenDigest: digestWebSessionRef("s".repeat(32), webSessionRef),
      securityVersion: 1,
      idleSeconds: 900,
      absoluteSeconds: 3600,
      now: new Date(),
    })
    const sdkSession = validSession()
    setJnbkSessionMetadata(sdkSession as never, webSessionRef)

    const principal = await getOptionalJnbkPrincipal({
      auth0: enabledConfig,
      getSession: async () => sdkSession,
      repositoryContext: ctx,
      principal: {
        users,
        identityLinks,
        expectedIssuer: TEST_ISSUER,
        connectionClaimNamespace: enabledConfig.connectionClaimNamespace,
        allowedConnections: TEST_ALLOWED_CONNECTIONS,
      },
      webSessions,
      sessionConfig: {
        secret: "s".repeat(32),
        cookieName: "__session",
        idleSeconds: 900,
        absoluteSeconds: 3600,
      },
    })

    expect(principal?.userId).toBe(userId)
  })

  it("fails principal resolution for wrong issuer claims", async () => {
    const principal = await getOptionalJnbkPrincipal({
      auth0: enabledConfig,
      getSession: async () => ({
        ...validSession(),
        user: {
          sub: "auth0|session-user",
          [enabledConfig.connectionClaimNamespace]: TEST_CONNECTION,
        },
      }),
      repositoryContext: testRepositoryContext(),
      principal: {
        users: new UserRepository({ db: createInMemoryAuthDb().db }),
        identityLinks: new IdentityLinkRepository({
          db: createInMemoryAuthDb().db,
        }),
        expectedIssuer: "https://wrong-issuer.example",
        connectionClaimNamespace: enabledConfig.connectionClaimNamespace,
        allowedConnections: TEST_ALLOWED_CONNECTIONS,
      },
    })

    expect(principal).toBeNull()
  })

  it("fails principal resolution for unknown connection", async () => {
    const principal = await getOptionalJnbkPrincipal({
      auth0: {
        ...enabledConfig,
        allowedConnections: ["other-connection"],
      },
      getSession: async () => validSession(),
      repositoryContext: testRepositoryContext(),
      principal: {
        users: new UserRepository({ db: createInMemoryAuthDb().db }),
        identityLinks: new IdentityLinkRepository({
          db: createInMemoryAuthDb().db,
        }),
        expectedIssuer: TEST_ISSUER,
        connectionClaimNamespace: enabledConfig.connectionClaimNamespace,
        allowedConnections: ["other-connection"],
      },
    })

    expect(principal).toBeNull()
  })

  it("requires principal helper throws when mapping is missing", async () => {
    await expect(
      requireJnbkPrincipal({
        auth0: enabledConfig,
        getSession: async () => validSession(),
        repositoryContext: testRepositoryContext(),
        principal: {
          users: new UserRepository({ db: createInMemoryAuthDb().db }),
          identityLinks: new IdentityLinkRepository({
            db: createInMemoryAuthDb().db,
          }),
          expectedIssuer: TEST_ISSUER,
          connectionClaimNamespace: enabledConfig.connectionClaimNamespace,
          allowedConnections: TEST_ALLOWED_CONNECTIONS,
        },
      })
    ).rejects.toThrow()
  })

  it("allows dependency injection without module import side effects", async () => {
    const getSession = vi.fn(async () => null)
    setAuthSessionDepsForTests({
      auth0: enabledConfig,
      getSession,
    })

    await getOptionalTrustedAuthIdentity()
    expect(getSession).toHaveBeenCalledTimes(1)

    setAuthSessionDepsForTests(null)
  })
})
