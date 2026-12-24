import { describe, expect, it } from "vitest"
import { createHash, randomUUID } from "node:crypto"

import { resolveDevAuthProof } from "@/lib/auth/dev-auth-proof"
import { provisionPrincipal } from "@/lib/auth/provisioning"
import { AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT } from "@/lib/config/auth0-schema"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createInMemoryAuthDb,
  createInMemoryRepositories,
  createProvisioningDeps,
  TEST_ALLOWED_CONNECTIONS,
  TEST_CONNECTION,
  TEST_ISSUER,
  testClaims,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import {
  digestWebSessionRef,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"

const enabledAuth0 = {
  enabled: true as const,
  domain: "tenant.auth0.com",
  issuerBaseUrl: TEST_ISSUER,
  clientId: "web-client",
  clientSecret: "web-secret",
  appBaseUrl: "http://localhost:3000",
  audience: "https://api.jnbk.sa",
  secret: "x".repeat(32),
  mobileClientId: "mobile-client",
  tokenClockToleranceSeconds: 60,
  loginEnabled: false,
  mobileApiEnabled: false,
  connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
  allowedConnections: TEST_ALLOWED_CONNECTIONS,
}

describe("resolveDevAuthProof", () => {
  it("returns disabled when proof endpoint gate is off", async () => {
    const previousAppEnv = process.env.APP_ENV
    const previousProof = process.env.JNBK_DEV_AUTH_PROOF_ENABLED
    delete process.env.APP_ENV
    delete process.env.JNBK_DEV_AUTH_PROOF_ENABLED

    const result = await resolveDevAuthProof({
      auth0: enabledAuth0,
      getSession: async () => null,
      principal: {
        ...createInMemoryRepositories(),
        expectedIssuer: TEST_ISSUER,
        connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
        allowedConnections: TEST_ALLOWED_CONNECTIONS,
      },
      repositoryContext: testRepositoryContext(),
    })

    if (previousAppEnv === undefined) {
      delete process.env.APP_ENV
    } else {
      process.env.APP_ENV = previousAppEnv
    }
    if (previousProof === undefined) {
      delete process.env.JNBK_DEV_AUTH_PROOF_ENABLED
    } else {
      process.env.JNBK_DEV_AUTH_PROOF_ENABLED = previousProof
    }

    expect(result.status).toBe("disabled")
  })

  it("returns unauthorized without a session", async () => {
    const previous = process.env.JNBK_DEV_AUTH_PROOF_ENABLED
    process.env.APP_ENV = "development"
    process.env.JNBK_DEV_AUTH_PROOF_ENABLED = "true"

    const result = await resolveDevAuthProof({
      auth0: enabledAuth0,
      getSession: async () => null,
      principal: {
        ...createInMemoryRepositories(),
        expectedIssuer: TEST_ISSUER,
        connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
        allowedConnections: TEST_ALLOWED_CONNECTIONS,
      },
      repositoryContext: testRepositoryContext(),
    })

    process.env.JNBK_DEV_AUTH_PROOF_ENABLED = previous
    expect(result.status).toBe("unauthorized")
  })

  it("returns forbidden for blocked principals", async () => {
    const previous = process.env.JNBK_DEV_AUTH_PROOF_ENABLED
    process.env.APP_ENV = "development"
    process.env.JNBK_DEV_AUTH_PROOF_ENABLED = "true"

    const repositories = createInMemoryRepositories()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const subject = "auth0|blocked-user"

    await repositories.users.createUser(ctx, {
      userId,
      accountState: "suspended",
      onboardingState: "not_started",
      defaultLocale: "ar",
    })
    await repositories.identityLinks.createLink(ctx, {
      linkId: randomUUID(),
      userId,
      issuer: TEST_ISSUER,
      subject,
      connection: TEST_CONNECTION,
    })

    const result = await resolveDevAuthProof({
      auth0: enabledAuth0,
      getSession: async () =>
        ({
          user: {
            sub: subject,
            [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
          },
          tokenSet: {},
          internal: { createdAt: Math.floor(Date.now() / 1000) },
        }) as never,
      principal: {
        ...repositories,
        expectedIssuer: TEST_ISSUER,
        connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
        allowedConnections: TEST_ALLOWED_CONNECTIONS,
      },
      repositoryContext: ctx,
    })

    process.env.JNBK_DEV_AUTH_PROOF_ENABLED = previous
    expect(result.status).toBe("forbidden")
  })

  it("returns minimal principal fields only", async () => {
    const previous = process.env.JNBK_DEV_AUTH_PROOF_ENABLED
    process.env.APP_ENV = "development"
    process.env.JNBK_DEV_AUTH_PROOF_ENABLED = "true"

    const { db } = createInMemoryAuthDb()
    const provisioningDeps = createProvisioningDeps(db)
    const ctx = testRepositoryContext()
    const subject = "auth0|proof-user"

    const provisioned = await provisionPrincipal(ctx, provisioningDeps, {
      claims: testClaims({ sub: subject }),
      policy: {
        allowProvisioning: true,
        initialAccountState: "enabled",
        initialOnboardingState: "in_progress",
        defaultLocale: "ar",
      },
      idempotencyKeyDigest: createHash("sha256")
        .update("proof-idem")
        .digest("hex"),
    })

    expect(provisioned.ok).toBe(true)

    const webSessions = new WebSessionRepository({ db })
    const webSessionRef = `wsr1_${"I".repeat(43)}`
    if (!provisioned.ok) throw new Error("fixture")
    await webSessions.create(ctx, {
      userId: provisioned.userId,
      identityLinkId: provisioned.linkId,
      tokenDigest: digestWebSessionRef("s".repeat(32), webSessionRef),
      securityVersion: 1,
      idleSeconds: 900,
      absoluteSeconds: 3600,
      now: new Date(),
    })
    const sdkSession = {
      user: {
        sub: subject,
        [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
      },
      tokenSet: {},
      internal: { createdAt: Math.floor(Date.now() / 1000) },
    } as never
    setJnbkSessionMetadata(sdkSession, webSessionRef)

    const result = await resolveDevAuthProof({
      auth0: enabledAuth0,
      getSession: async () => sdkSession,
      principal: {
        identityLinks: provisioningDeps.identityLinks,
        users: provisioningDeps.users,
        expectedIssuer: TEST_ISSUER,
        connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
        allowedConnections: TEST_ALLOWED_CONNECTIONS,
      },
      repositoryContext: ctx,
      webSessions,
      sessionConfig: {
        secret: "s".repeat(32),
        cookieName: "__session",
        idleSeconds: 900,
        absoluteSeconds: 3600,
      },
    })

    process.env.JNBK_DEV_AUTH_PROOF_ENABLED = previous

    expect(result.status).toBe("ok")
    if (result.status === "ok" && provisioned.ok) {
      expect(result.body).toEqual({
        authenticated: true,
        userId: provisioned.userId,
        accountState: "enabled",
        onboardingState: "in_progress",
        locale: "ar",
        identityLinkId: provisioned.linkId,
        authenticatedAt: expect.any(String),
      })
      expect("email" in result.body).toBe(false)
      expect("claims" in result.body).toBe(false)
    }
  })

  it("fails closed when durable web-session dependencies are absent", async () => {
    const previous = process.env.JNBK_DEV_AUTH_PROOF_ENABLED
    process.env.APP_ENV = "development"
    process.env.JNBK_DEV_AUTH_PROOF_ENABLED = "true"
    const repositories = createInMemoryRepositories()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    await repositories.users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })
    await repositories.identityLinks.createLink(ctx, {
      linkId: randomUUID(),
      userId,
      issuer: TEST_ISSUER,
      subject: "auth0|missing-web-authority",
      connection: TEST_CONNECTION,
    })

    const result = await resolveDevAuthProof({
      auth0: enabledAuth0,
      getSession: async () =>
        ({
          user: {
            sub: "auth0|missing-web-authority",
            [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
          },
          tokenSet: {},
          internal: { createdAt: Math.floor(Date.now() / 1000) },
        }) as never,
      principal: {
        ...repositories,
        expectedIssuer: TEST_ISSUER,
        connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
        allowedConnections: TEST_ALLOWED_CONNECTIONS,
      },
      repositoryContext: ctx,
    })

    process.env.JNBK_DEV_AUTH_PROOF_ENABLED = previous
    expect(result).toEqual({ status: "unavailable" })
  })
})
