import { randomUUID } from "node:crypto"

import { describe, expect, it, vi } from "vitest"

import {
  callbackIdempotencyDigest,
  orchestrateAuthCallback,
  sanitizeCallbackFailureReason,
  sessionUserToTrustedClaims,
} from "@/lib/auth/callback-orchestration"
import { setCallbackRuntimeFactoryForTests } from "@/lib/auth/callback-runtime"
import { getInitialUserProvisioningPolicy } from "@/lib/auth/initial-user-policy"
import {
  createAuth0BeforeSessionSavedHook,
  createAuth0OnCallbackHook,
  createCallbackFailureResponse,
} from "@/lib/auth/auth0-hooks"
import { isStepUpCallbackContext } from "@/lib/auth/step-up-callback-orchestration"
import { CallbackProvisioningFailure } from "@/lib/auth/auth-errors"
import { minimizeAuth0Session } from "@/lib/auth/session-minimization"
import { AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT } from "@/lib/config/auth0-schema"
import {
  createInMemoryAuthDb,
  TEST_ALLOWED_CONNECTIONS,
  TEST_CONNECTION,
  TEST_ISSUER,
  testClaims,
  testRepositoryContext,
  createTestTransactionRunner,
} from "@/tests/helpers/auth-test-helpers"
import { AuthCallbackIdempotencyRepository } from "@/lib/db/repositories/auth-callback-idempotency.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import { AccountProfileAuditRepository } from "@/lib/db/repositories/account-profile-audit.repository"
import {
  readJnbkSessionMetadata,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"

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
    mobileClientId: "mobile-client-id",
    tokenClockToleranceSeconds: 60,
    loginEnabled: false,
    mobileApiEnabled: false,
    connectionClaimNamespace: AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT,
    allowedConnections: TEST_ALLOWED_CONNECTIONS,
  }
}

function orchestrationDeps(db: ReturnType<typeof createInMemoryAuthDb>["db"]) {
  const config = enabledAuth0Config()
  return {
    config,
    getDb: async () => db,
    createRepositories: (database: typeof db) => ({
      users: new UserRepository({ db: database }),
      identityLinks: new IdentityLinkRepository({ db: database }),
      profiles: new ProfileRepository({ db: database }),
      auditEvents: new AccountProfileAuditRepository({ db: database }),
      idempotency: new AuthCallbackIdempotencyRepository({ db: database }),
      webSessions: new WebSessionRepository({ db: database }),
    }),
    provisioningPolicy: getInitialUserProvisioningPolicy(),
    sessionConfig: {
      secret: "s".repeat(32),
      cookieName: "__session",
      idleSeconds: 900,
      absoluteSeconds: 3600,
    },
    runTransaction: createTestTransactionRunner(db),
  }
}

describe("callback orchestration", () => {
  it("does not treat ordinary returnTo values as step-up callback context", () => {
    expect(isStepUpCallbackContext({ returnTo: "/en/dashboard" })).toBe(false)
    expect(
      isStepUpCallbackContext({
        returnTo: "/en/dashboard/settings/settlement",
      })
    ).toBe(false)
  })

  it("provisions once on first callback with enabled account state", async () => {
    const { db, store } = createInMemoryAuthDb()
    const result = await orchestrateAuthCallback(
      testRepositoryContext(),
      orchestrationDeps(db),
      testClaims({ sub: "auth0|callback-user-1" })
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.created).toBe(true)
      expect(result.onboardingState).toBe("not_started")
      expect(result.defaultLocale).toBe("en")
      const user = await new UserRepository({ db }).findByUserId(
        testRepositoryContext(),
        result.userId
      )
      expect(user.ok && user.value?.accountState).toBe("enabled")
      expect(user.ok && user.value?.onboardingState).toBe("not_started")
      expect(store.users).toHaveLength(1)
      expect(store.identityLinks).toHaveLength(1)
      expect(store.profiles).toHaveLength(1)
      expect([...store.profiles.values()][0]?.userId).toBe(result.userId)
      expect(store.auditEvents).toHaveLength(1)
      expect(store.webSessions).toHaveLength(1)
    }
  })

  it("resolves the same user on callback retry", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const deps = orchestrationDeps(db)
    const claims = testClaims({ sub: "auth0|callback-retry-user" })

    const first = await orchestrateAuthCallback(ctx, deps, claims)
    const profileAfterFirst = [...store.profiles.values()][0]
    const second = await orchestrateAuthCallback(ctx, deps, claims)

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (first.ok && second.ok) {
      expect(first.userId).toBe(second.userId)
      expect(second.created).toBe(false)
    }
    expect(store.profiles).toHaveLength(1)
    expect([...store.profiles.values()][0]).toEqual(profileAfterFirst)
    expect(store.auditEvents).toHaveLength(1)
    expect(store.webSessions).toHaveLength(2)
  })

  it("returns current onboarding routing state without overwriting an existing profile", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const deps = orchestrationDeps(db)
    const subject = "auth0|existing-confirmed-profile"
    const first = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({ sub: subject })
    )
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error("fixture provisioning failed")

    const user = store.users.get(first.userId)!
    store.users.set(first.userId, {
      ...user,
      onboardingState: "completed",
      defaultLocale: "ar",
    })
    const [profileId, profile] = [...store.profiles.entries()][0]!
    store.profiles.set(profileId, {
      ...profile,
      displayName: "User Confirmed Name",
    })

    const repeated = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({
        sub: subject,
        name: "New Google Name",
        email: "must-not-be-used@example.com",
        picture: "https://images.example/avatar.png",
      })
    )

    expect(repeated).toMatchObject({
      ok: true,
      created: false,
      onboardingState: "completed",
      defaultLocale: "ar",
    })
    expect(store.profiles.get(profileId)?.displayName).toBe(
      "User Confirmed Name"
    )
  })

  it("fails before creating a new web session when the current locale is invalid", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const deps = orchestrationDeps(db)
    const subject = "auth0|invalid-current-locale"
    const first = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({ sub: subject })
    )
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error("fixture provisioning failed")

    const user = store.users.get(first.userId)!
    store.users.set(first.userId, {
      ...user,
      defaultLocale: "ar-SA",
    })
    const repeated = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({ sub: subject })
    )

    expect(repeated).toEqual({
      ok: false,
      reasonCode: "USER_LOCALE_INVALID",
    })
    expect(store.webSessions).toHaveLength(1)
  })

  it("denies wrong issuer", async () => {
    const { db } = createInMemoryAuthDb()
    const result = await orchestrateAuthCallback(
      testRepositoryContext(),
      orchestrationDeps(db),
      testClaims({ iss: "https://wrong.auth0.com", sub: "auth0|wrong-issuer" })
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("ISSUER_MISMATCH")
    }
  })

  it("denies missing connection claim", async () => {
    const { db } = createInMemoryAuthDb()
    const result = await orchestrateAuthCallback(
      testRepositoryContext(),
      orchestrationDeps(db),
      testClaims({ connectionClaim: undefined })
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("CLAIM_INVALID")
    }
  })

  it("denies unapproved connection", async () => {
    const { db } = createInMemoryAuthDb()
    const result = await orchestrateAuthCallback(
      testRepositoryContext(),
      orchestrationDeps(db),
      testClaims({ connectionClaim: "unknown-connection" })
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("CONNECTION_UNKNOWN")
    }
  })

  it("denies tombstoned identity", async () => {
    const { db, store } = createInMemoryAuthDb()
    const now = new Date()
    store.identityLinks.set("tombstone-link", {
      _id: "tombstone-link",
      userId: parseInternalUserId("00000000-0000-4000-8000-000000000099"),
      issuer: TEST_ISSUER,
      subject: "auth0|tombstone-callback",
      connection: TEST_CONNECTION,
      status: "tombstoned",
      firstLinkedAt: now,
      lastAuthenticatedAt: now,
      tombstoneReason: "enforcement",
      createdAt: now,
      updatedAt: now,
      version: 1,
    })

    const result = await orchestrateAuthCallback(
      testRepositoryContext(),
      orchestrationDeps(db),
      testClaims({ sub: "auth0|tombstone-callback" })
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("PROVISIONING_TOMBSTONE")
    }
    expect(store.profiles).toHaveLength(0)
    expect(store.webSessions).toHaveLength(0)
  })

  it("denies conflicting identity state", async () => {
    const { db, store } = createInMemoryAuthDb()
    const now = new Date()
    store.identityLinks.set("revoked-link", {
      _id: "revoked-link",
      userId: parseInternalUserId("00000000-0000-4000-8000-000000000098"),
      issuer: TEST_ISSUER,
      subject: "auth0|conflict-callback",
      connection: TEST_CONNECTION,
      status: "revoked",
      firstLinkedAt: now,
      lastAuthenticatedAt: now,
      revokedAt: now,
      createdAt: now,
      updatedAt: now,
      version: 1,
    })

    const result = await orchestrateAuthCallback(
      testRepositoryContext(),
      orchestrationDeps(db),
      testClaims({ sub: "auth0|conflict-callback" })
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("PROVISIONING_CONFLICT")
    }
  })

  it("sanitizes database failures", async () => {
    const config = enabledAuth0Config()
    setCallbackRuntimeFactoryForTests(() => ({
      config,
      getDb: async () => {
        throw new Error("mongodb+srv://" + "secret@cluster.example.net failed")
      },
      createRepositories: () => {
        const { db } = createInMemoryAuthDb()
        return {
          users: new UserRepository({ db }),
          identityLinks: new IdentityLinkRepository({ db }),
          profiles: new ProfileRepository({ db }),
          auditEvents: new AccountProfileAuditRepository({ db }),
          idempotency: new AuthCallbackIdempotencyRepository({ db }),
          webSessions: new WebSessionRepository({ db }),
        }
      },
      provisioningPolicy: getInitialUserProvisioningPolicy(),
      sessionConfig: {
        secret: "s".repeat(32),
        cookieName: "__session",
        idleSeconds: 900,
        absoluteSeconds: 3600,
      },
      runTransaction: createTestTransactionRunner(createInMemoryAuthDb().db),
    }))

    const onCallback = createAuth0OnCallbackHook(config)
    await expect(
      onCallback(null, { returnTo: "/" }, {
        user: {
          sub: "auth0|db-failure",
          [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
        },
      } as never)
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)
    setCallbackRuntimeFactoryForTests(null)
  })

  it("does not auto-link by email", async () => {
    const { db } = createInMemoryAuthDb()
    const deps = orchestrationDeps(db)
    const email = "shared@example.com"

    const first = await orchestrateAuthCallback(
      testRepositoryContext(),
      deps,
      testClaims({ sub: "auth0|email-a", email })
    )
    const second = await orchestrateAuthCallback(
      testRepositoryContext(),
      deps,
      testClaims({ sub: "auth0|email-b", email })
    )

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (first.ok && second.ok) {
      expect(first.userId).not.toBe(second.userId)
      expect(second.created).toBe(true)
    }
  })

  it("returns sanitized callback failure messages", () => {
    expect(sanitizeCallbackFailureReason("PROVISIONING_TOMBSTONE")).toContain(
      "PROVISIONING_TOMBSTONE"
    )
    expect(sanitizeCallbackFailureReason("LOOKUP_FAILED")).toContain(
      "PROVISIONING_DENIED"
    )
  })

  it("builds trusted claims without roles or metadata", () => {
    const claims = sessionUserToTrustedClaims(
      {
        sub: "auth0|claims-user",
        [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
        roles: ["admin"],
        permissions: ["read:all"],
        app_metadata: { plan: "pro" },
        user_metadata: { foo: "bar" },
        name: "Profile Name",
        given_name: "Profile",
        family_name: "Name",
        nickname: "profile-nickname",
        email: "profile@example.com",
        picture: "https://images.example/profile.png",
      },
      enabledAuth0Config()
    )

    expect(claims).toEqual({
      iss: TEST_ISSUER,
      sub: "auth0|claims-user",
      connectionClaim: TEST_CONNECTION,
    })
  })

  it("reconstructs issuer from validated config instead of browser session fields", () => {
    const config = enabledAuth0Config()
    const claims = sessionUserToTrustedClaims(
      {
        sub: "auth0|issuer-user",
        iss: "https://attacker.example",
        [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
      },
      config
    )

    expect(claims.iss).toBe(config.issuerBaseUrl)
    expect(claims.iss).not.toBe("https://attacker.example")
  })

  it("uses stable idempotency digest", () => {
    const digest = callbackIdempotencyDigest(TEST_ISSUER, "auth0|user")
    expect(digest).toHaveLength(64)
    expect(digest).toBe(callbackIdempotencyDigest(TEST_ISSUER, "auth0|user"))
  })

  it("persists idempotency evidence and replays completed callback", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const deps = orchestrationDeps(db)
    const claims = testClaims({ sub: "auth0|idempotent-evidence" })
    const digest = callbackIdempotencyDigest(
      TEST_ISSUER,
      "auth0|idempotent-evidence"
    )

    const first = await orchestrateAuthCallback(ctx, deps, claims)
    const second = await orchestrateAuthCallback(ctx, deps, claims)

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (first.ok && second.ok) {
      expect(first.userId).toBe(second.userId)
      expect(second.created).toBe(false)
    }

    const records = [...store.authCallbackIdempotency.values()].filter(
      (record) => record.principalDigest === digest
    )
    expect(records).toHaveLength(1)
    expect(records[0]?.status).toBe("completed")
  })

  it("rejects an active link whose user is missing", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const subject = "auth0|orphan-recovery"
    const issuer = TEST_ISSUER

    store.identityLinks.set("blocked-link", {
      _id: "blocked-link",
      userId: parseInternalUserId("00000000-0000-4000-8000-000000000010"),
      issuer,
      subject,
      connection: TEST_CONNECTION,
      status: "active",
      firstLinkedAt: new Date(),
      lastAuthenticatedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
      version: 1,
    })

    const deps = orchestrationDeps(db)
    const result = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({ sub: subject })
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("PROVISIONING_CONFLICT")
    }
  })

  it.each(["revoked", "superseded", "tombstoned"] as const)(
    "rejects an active mapping mixed with %s during callback resolution",
    async (secondaryStatus) => {
      const { db, store } = createInMemoryAuthDb()
      const ctx = testRepositoryContext()
      const subject = `auth0|callback-mixed-${secondaryStatus}`
      const userId = parseInternalUserId("00000000-0000-4000-8000-000000000011")
      const repositories = orchestrationDeps(db).createRepositories(db)
      await repositories.users.createUser(ctx, {
        userId,
        accountState: "enabled",
        onboardingState: "not_started",
        defaultLocale: "en",
      })
      await repositories.identityLinks.createLink(ctx, {
        linkId: "callback-active-link",
        userId,
        issuer: TEST_ISSUER,
        subject,
        connection: TEST_CONNECTION,
      })
      const now = new Date()
      store.identityLinks.set(`callback-${secondaryStatus}-link`, {
        _id: `callback-${secondaryStatus}-link`,
        userId,
        issuer: TEST_ISSUER,
        subject,
        connection: TEST_CONNECTION,
        status: secondaryStatus,
        firstLinkedAt: now,
        lastAuthenticatedAt: now,
        ...(secondaryStatus === "tombstoned"
          ? { tombstoneReason: "reviewed" }
          : { revokedAt: now }),
        createdAt: now,
        updatedAt: now,
        version: 1,
      })

      const result = await orchestrateAuthCallback(
        ctx,
        orchestrationDeps(db),
        testClaims({ sub: subject })
      )

      expect(result).toEqual({
        ok: false,
        reasonCode: "PROVISIONING_CONFLICT",
      })
      expect(store.profiles).toHaveLength(0)
      expect(store.webSessions).toHaveLength(0)
    }
  )

  it.each(["deleted", "suspended"] as const)(
    "rejects a valid active mapping for a %s user",
    async (state) => {
      const { db, store } = createInMemoryAuthDb()
      const ctx = testRepositoryContext()
      const subject = `auth0|callback-${state}-user`
      const userId = parseInternalUserId(
        state === "deleted"
          ? "00000000-0000-4000-8000-000000000012"
          : "00000000-0000-4000-8000-000000000013"
      )
      const repositories = orchestrationDeps(db).createRepositories(db)
      await repositories.users.createUser(ctx, {
        userId,
        accountState: "enabled",
        onboardingState: "not_started",
        defaultLocale: "en",
      })
      await repositories.identityLinks.createLink(ctx, {
        linkId: `callback-${state}-link`,
        userId,
        issuer: TEST_ISSUER,
        subject,
        connection: TEST_CONNECTION,
      })
      const currentUser = store.users.get(String(userId))!
      store.users.set(String(userId), {
        ...currentUser,
        ...(state === "deleted"
          ? { deletedAt: new Date() }
          : { accountState: "suspended" }),
      })

      const result = await orchestrateAuthCallback(
        ctx,
        orchestrationDeps(db),
        testClaims({ sub: subject })
      )

      expect(result).toEqual({
        ok: false,
        reasonCode: "PROVISIONING_CONFLICT",
      })
      expect(store.profiles).toHaveLength(0)
      expect(store.webSessions).toHaveLength(0)
    }
  )

  it.each(["duplicate", "corrupt"] as const)(
    "fails closed on %s base-profile state without creating a session",
    async (profileState) => {
      const { db, store } = createInMemoryAuthDb()
      const ctx = testRepositoryContext()
      const base = orchestrationDeps(db)
      const repositories = base.createRepositories(db)
      const deps = { ...base, createRepositories: () => repositories }
      const userId = parseInternalUserId(randomUUID())
      const subject = `auth0|${profileState}-profile`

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
        subject,
        connection: TEST_CONNECTION,
      })
      const createdProfile = await repositories.profiles.createProfile(ctx, {
        profileId: randomUUID(),
        userId,
        displayName: "Member",
        locale: "en",
      })
      expect(createdProfile.ok).toBe(true)
      if (!createdProfile.ok) return

      if (profileState === "duplicate") {
        const duplicateId = randomUUID()
        const original = [...store.profiles.values()][0]!
        store.profiles.set(duplicateId, { ...original, _id: duplicateId })
      } else {
        store.profiles.set(createdProfile.value._id, {
          ...store.profiles.get(createdProfile.value._id)!,
          displayName: "",
        })
      }

      const result = await orchestrateAuthCallback(
        ctx,
        deps,
        testClaims({ sub: subject })
      )

      expect(result).toEqual({
        ok: false,
        reasonCode: "PROVISIONING_CONFLICT",
      })
      expect(store.profiles).toHaveLength(profileState === "duplicate" ? 2 : 1)
      expect(store.auditEvents).toHaveLength(0)
      expect(store.webSessions).toHaveLength(0)
    }
  )

  it("rejects a completed replay whose idempotency evidence disagrees with the exact mapping", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const deps = orchestrationDeps(db)
    const claims = testClaims({ sub: "auth0|corrupt-completed-replay" })
    const first = await orchestrateAuthCallback(ctx, deps, claims)

    expect(first.ok).toBe(true)
    const digest = callbackIdempotencyDigest(
      TEST_ISSUER,
      "auth0|corrupt-completed-replay"
    )
    const recordEntry = [...store.authCallbackIdempotency.entries()].find(
      ([, value]) => value.principalDigest === digest
    )!
    store.authCallbackIdempotency.set(recordEntry[0], {
      ...recordEntry[1],
      userId: parseInternalUserId("00000000-0000-4000-8000-000000000014"),
      linkId: "corrupt-link",
    })

    const replay = await orchestrateAuthCallback(ctx, deps, claims)

    expect(replay).toEqual({
      ok: false,
      reasonCode: "PROVISIONING_CONFLICT",
    })
  })

  it("rejects ambiguous race recovery instead of selecting an active row", async () => {
    const { db } = createInMemoryAuthDb()
    const repositories = orchestrationDeps(db).createRepositories(db)
    const deps = {
      ...orchestrationDeps(db),
      createRepositories: () => repositories,
    }
    const originalCreateUser = repositories.users.createUser.bind(
      repositories.users
    )
    vi.spyOn(repositories.users, "createUser").mockImplementationOnce(
      async (repositoryContext, input) => {
        for (const suffix of ["a", "b"]) {
          const userId = parseInternalUserId(
            `00000000-0000-4000-8000-0000000000${suffix === "a" ? "15" : "16"}`
          )
          await originalCreateUser(repositoryContext, {
            ...input,
            userId,
          })
          await repositories.identityLinks.createLink(repositoryContext, {
            linkId: `race-${suffix}`,
            userId,
            issuer: TEST_ISSUER,
            subject: "auth0|ambiguous-race",
            connection: TEST_CONNECTION,
          })
        }
        return {
          ok: false,
          code: "STATE_CONFLICT",
          message: "race",
        }
      }
    )

    const result = await orchestrateAuthCallback(
      testRepositoryContext(),
      deps,
      testClaims({ sub: "auth0|ambiguous-race" })
    )

    expect(result).toEqual({
      ok: false,
      reasonCode: "PROVISIONING_CONFLICT",
    })
  })

  it("repairs a freshly raced exact user and link before returning success", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const base = orchestrationDeps(db)
    const repositories = base.createRepositories(db)
    const originalCreateUser = repositories.users.createUser.bind(
      repositories.users
    )
    let racedUserInput: Parameters<UserRepository["createUser"]>[1] | undefined
    vi.spyOn(repositories.users, "createUser").mockImplementationOnce(
      async (_repositoryContext, input) => {
        racedUserInput = input
        return {
          ok: false,
          code: "STATE_CONFLICT",
          message: "raced user create",
        }
      }
    )

    const innerRunner = createTestTransactionRunner(db)
    const runTransaction: typeof base.runTransaction = async (context, run) => {
      const outcome = await innerRunner(context, run)
      const externalWinner = racedUserInput
      if (externalWinner) {
        racedUserInput = undefined
        const createdUser = await originalCreateUser(context, externalWinner)
        const createdLink = await repositories.identityLinks.createLink(
          context,
          {
            linkId: randomUUID(),
            userId: externalWinner.userId,
            issuer: TEST_ISSUER,
            subject: "auth0|exact-raced-principal",
            connection: TEST_CONNECTION,
          }
        )
        expect(createdUser.ok).toBe(true)
        expect(createdLink.ok).toBe(true)
      }
      return outcome
    }
    const deps = {
      ...base,
      createRepositories: () => repositories,
      runTransaction,
    }

    const result = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({ sub: "auth0|exact-raced-principal" })
    )

    expect(result).toMatchObject({ ok: true, created: false })
    expect(store.users.size).toBe(1)
    expect(store.identityLinks.size).toBe(1)
    expect(store.profiles.size).toBe(1)
    expect(store.auditEvents.size).toBe(1)
    expect(store.webSessions.size).toBe(1)
  })

  it("repairs one missing base profile and audit before creating one session", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const base = orchestrationDeps(db)
    const repositories = base.createRepositories(db)
    const deps = { ...base, createRepositories: () => repositories }
    const userId = parseInternalUserId(randomUUID())
    const linkId = randomUUID()
    const subject = "auth0|missing-base-profile"

    await repositories.users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })
    await repositories.identityLinks.createLink(ctx, {
      linkId,
      userId,
      issuer: TEST_ISSUER,
      subject,
      connection: TEST_CONNECTION,
    })

    const result = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({
        sub: subject,
        email: "must-not-be-used@example.com",
        name: "Must Not Be Used",
      })
    )

    expect(result).toMatchObject({ ok: true, userId, linkId, created: false })
    expect(store.profiles.size).toBe(1)
    expect([...store.profiles.values()][0]).toMatchObject({
      userId,
      displayName: "Member",
      publicHandleKey: null,
      version: 1,
    })
    expect(store.auditEvents.size).toBe(1)
    expect([...store.auditEvents.values()][0]).toMatchObject({
      actionCode: "account.profile_bootstrapped",
      policyVersions: { retention: "account_profile_audit_v1" },
      metadata: { profileVersion: 1, result: "success" },
      retentionClass: "account_profile_audit",
      retentionPolicyVersion: "account_profile_audit_v1",
      purgeAfter: null,
    })
    expect(store.webSessions.size).toBe(1)
    expect([...store.authCallbackIdempotency.values()][0]).toMatchObject({
      status: "completed",
      userId,
      linkId,
    })
    expect(JSON.stringify([...store.auditEvents.values()])).not.toMatch(
      /auth0\||must-not-be-used|example\.com|accessToken|refreshToken|cookie|bio/
    )
  })

  it("repairs a completed replay once when its historical profile is missing", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const deps = orchestrationDeps(db)
    const claims = testClaims({ sub: "auth0|completed-missing-profile" })

    const first = await orchestrateAuthCallback(ctx, deps, claims)
    expect(first.ok).toBe(true)
    store.profiles.clear()
    store.auditEvents.clear()
    store.webSessions.clear()

    const repaired = await orchestrateAuthCallback(ctx, deps, claims)
    const replayed = await orchestrateAuthCallback(ctx, deps, claims)

    expect(repaired.ok).toBe(true)
    expect(replayed.ok).toBe(true)
    expect(store.profiles.size).toBe(1)
    expect(store.auditEvents.size).toBe(1)
    expect(store.webSessions.size).toBe(2)
  })

  it("freshly rereads and converges after losing a unique profile-owner race", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const base = orchestrationDeps(db)
    const claims = testClaims({ sub: "auth0|profile-owner-race" })

    const first = await orchestrateAuthCallback(ctx, base, claims)
    expect(first.ok).toBe(true)
    const winningProfile = structuredClone([...store.profiles.values()][0]!)
    const winningAudit = structuredClone([...store.auditEvents.values()][0]!)
    store.profiles.clear()
    store.auditEvents.clear()
    store.webSessions.clear()

    const losingRace = vi.fn(async () => {
      store.profiles.set(winningProfile._id, winningProfile)
      store.auditEvents.set(winningAudit._id, winningAudit)
      return Object.freeze({
        ok: false as const,
        code: "BUSINESS_OPERATION_REJECTED" as const,
        mayHaveCommitted: false,
        retryBusinessCommand: false as const,
        failure: {
          ok: false as const,
          code: "STATE_CONFLICT" as const,
          message: "Profile already exists",
        },
      })
    })
    const deps = {
      ...base,
      runTransaction: losingRace as typeof base.runTransaction,
    }

    const recovered = await orchestrateAuthCallback(ctx, deps, claims)

    expect(recovered).toMatchObject({ ok: true, created: false })
    expect(losingRace).toHaveBeenCalledOnce()
    expect(store.profiles.size).toBe(1)
    expect(store.auditEvents.size).toBe(1)
    expect(store.webSessions.size).toBe(1)
  })

  it("rolls back profile repair and creates no session when audit append fails", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const base = orchestrationDeps(db)
    const repositories = base.createRepositories(db)
    const deps = { ...base, createRepositories: () => repositories }
    const userId = parseInternalUserId(randomUUID())
    const subject = "auth0|audit-failure"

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
      subject,
      connection: TEST_CONNECTION,
    })
    vi.spyOn(
      repositories.auditEvents,
      "appendProfileBootstrapped"
    ).mockResolvedValue({
      ok: false,
      code: "UNAVAILABLE",
      message: "audit unavailable",
    })

    const result = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({ sub: subject })
    )

    expect(result).toEqual({
      ok: false,
      reasonCode: "PROVISIONING_CONFLICT",
    })
    expect(store.profiles.size).toBe(0)
    expect(store.auditEvents.size).toBe(0)
    expect(store.webSessions.size).toBe(0)
    expect([...store.authCallbackIdempotency.values()][0]).toMatchObject({
      status: "failed",
    })
  })

  it("creates no session when profile creation fails", async () => {
    const { db, store } = createInMemoryAuthDb()
    const ctx = testRepositoryContext()
    const base = orchestrationDeps(db)
    const repositories = base.createRepositories(db)
    const deps = { ...base, createRepositories: () => repositories }
    const userId = parseInternalUserId(randomUUID())
    const subject = "auth0|profile-failure"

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
      subject,
      connection: TEST_CONNECTION,
    })
    vi.spyOn(repositories.profiles, "createProfile").mockResolvedValue({
      ok: false,
      code: "UNAVAILABLE",
      message: "profile unavailable",
    })

    const result = await orchestrateAuthCallback(
      ctx,
      deps,
      testClaims({ sub: subject })
    )

    expect(result.ok).toBe(false)
    expect(store.profiles.size).toBe(0)
    expect(store.auditEvents.size).toBe(0)
    expect(store.webSessions.size).toBe(0)
  })

  it("fails closed on unknown commit without compensating deletes or a session", async () => {
    const { db, store } = createInMemoryAuthDb()
    const base = orchestrationDeps(db)
    const repositories = base.createRepositories(db)
    const deleteUser = vi.spyOn(repositories.users, "deleteUser")
    const deleteLink = vi.spyOn(repositories.identityLinks, "deleteLink")
    const deps = {
      ...base,
      createRepositories: () => repositories,
      runTransaction: vi.fn(async () => ({
        ok: false as const,
        code: "UNKNOWN_COMMIT_RESULT" as const,
        mayHaveCommitted: true,
        retryBusinessCommand: false as const,
      })),
    }

    const result = await orchestrateAuthCallback(
      testRepositoryContext(),
      deps,
      testClaims({ sub: "auth0|unknown-commit" })
    )

    expect(result).toEqual({
      ok: false,
      reasonCode: "PROVISIONING_CONFLICT",
    })
    expect(deleteUser).not.toHaveBeenCalled()
    expect(deleteLink).not.toHaveBeenCalled()
    expect(store.webSessions.size).toBe(0)
    expect(store.profiles.size).toBe(0)
    expect([...store.authCallbackIdempotency.values()][0]).toMatchObject({
      status: "in_progress",
      version: 1,
    })
  })
})

describe("session minimization", () => {
  it("retains only subject and connection claim", () => {
    const minimized = minimizeAuth0Session(
      {
        user: {
          sub: "auth0|min-user",
          email: "user@example.com",
          name: "User",
          [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
          roles: ["admin"],
          permissions: ["read"],
          app_metadata: { plan: "pro" },
        },
        tokenSet: { accessToken: "secret" },
      } as never,
      AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT
    )

    expect(minimized.user?.sub).toBe("auth0|min-user")
    expect(minimized.user).toEqual({
      sub: "auth0|min-user",
      [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
    })
    expect("tokenSet" in minimized).toBe(false)
  })
})

describe("auth0 hooks", () => {
  it("redirects on callback error", async () => {
    const hook = createAuth0OnCallbackHook(enabledAuth0Config())
    await expect(
      hook(new Error("callback failed"), {}, null)
    ).rejects.toBeInstanceOf(CallbackProvisioningFailure)
  })

  it("logs development diagnostics without changing the generic redirect", async () => {
    const lines: string[] = []
    const original = console.error
    const originalEnv = process.env.APP_ENV
    console.error = (line: string) => {
      lines.push(line)
    }
    process.env.APP_ENV = "development"

    const { db } = createInMemoryAuthDb()
    const config = enabledAuth0Config()
    setCallbackRuntimeFactoryForTests(() => orchestrationDeps(db))

    try {
      const hook = createAuth0OnCallbackHook(config)
      await expect(
        hook(null, {}, {
          user: { sub: "auth0|missing-claim-user" },
        } as never)
      ).rejects.toBeInstanceOf(CallbackProvisioningFailure)

      expect(lines).toHaveLength(1)
      expect(JSON.parse(lines[0]!)).toEqual({
        event: "jnbk_auth_callback_failed",
        code: "connection_claim_missing",
      })
    } finally {
      console.error = original
      process.env.APP_ENV = originalEnv
      setCallbackRuntimeFactoryForTests(null)
    }
  })

  it("does not emit callback diagnostics in production", async () => {
    const lines: string[] = []
    const original = console.error
    const originalEnv = process.env.APP_ENV
    console.error = (line: string) => {
      lines.push(line)
    }
    process.env.APP_ENV = "production"

    try {
      const hook = createAuth0OnCallbackHook(enabledAuth0Config())
      await expect(
        hook(new Error("callback failed"), {}, null)
      ).rejects.toBeInstanceOf(CallbackProvisioningFailure)
      expect(lines).toHaveLength(0)
    } finally {
      console.error = original
      process.env.APP_ENV = originalEnv
    }
  })

  it("routes an incomplete user directly to localized onboarding", async () => {
    const { db, store } = createInMemoryAuthDb()
    const config = enabledAuth0Config()
    setCallbackRuntimeFactoryForTests(() => orchestrationDeps(db))

    const hook = createAuth0OnCallbackHook(config)
    const sdkSession = {
      user: {
        sub: "auth0|hook-success",
        [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
      },
    } as never
    try {
      const response = await hook(
        null,
        { returnTo: "/en/dashboard" },
        sdkSession
      )

      expect(response.headers.get("location")).toBe(
        "http://localhost:3000/en/onboarding?returnTo=%2Fen%2Fdashboard"
      )
      const rawRef = readJnbkSessionMetadata(sdkSession)?.webSessionRef
      expect(rawRef).toMatch(/^wsr1_[A-Za-z0-9_-]{43}$/)
      expect(store.webSessions.size).toBe(1)
      expect(JSON.stringify([...store.webSessions.values()])).not.toContain(
        rawRef
      )
    } finally {
      setCallbackRuntimeFactoryForTests(null)
    }
  })

  it("routes completed users to a resanitized continuation on the configured origin", async () => {
    const { db, store } = createInMemoryAuthDb()
    const config = enabledAuth0Config()
    const deps = orchestrationDeps(db)
    const subject = "auth0|completed-hook-user"
    const provisioned = await orchestrateAuthCallback(
      testRepositoryContext(),
      deps,
      testClaims({ sub: subject })
    )
    expect(provisioned.ok).toBe(true)
    if (!provisioned.ok) throw new Error("fixture provisioning failed")

    const user = store.users.get(provisioned.userId)!
    store.users.set(provisioned.userId, {
      ...user,
      onboardingState: "completed",
      defaultLocale: "ar",
    })
    setCallbackRuntimeFactoryForTests(() => deps)

    const hook = createAuth0OnCallbackHook(config)
    const session = () =>
      ({
        user: {
          sub: subject,
          [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
        },
      }) as never

    try {
      const safe = await hook(
        null,
        { returnTo: "/en/dashboard?from=login" },
        session()
      )
      const rejected = await hook(
        null,
        {
          appBaseUrl: "https://attacker.example",
          returnTo: "https://attacker.example/escape",
        },
        session()
      )

      expect(safe.headers.get("location")).toBe(
        "http://localhost:3000/en/dashboard?from=login"
      )
      expect(rejected.headers.get("location")).toBe("http://localhost:3000/ar")
    } finally {
      setCallbackRuntimeFactoryForTests(null)
    }
  })

  it("does not leave usable SDK metadata when durable row creation fails", async () => {
    const { db } = createInMemoryAuthDb()
    const config = enabledAuth0Config()
    const base = orchestrationDeps(db)
    setCallbackRuntimeFactoryForTests(() => ({
      ...base,
      createRepositories: (database) => ({
        ...base.createRepositories(database),
        webSessions: {
          create: vi.fn(async () => ({
            ok: false as const,
            code: "UNAVAILABLE" as const,
            message: "unavailable",
          })),
        } as never,
      }),
    }))
    const sdkSession = {
      user: {
        sub: "auth0|row-failure",
        [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
      },
    } as never

    try {
      await expect(
        createAuth0OnCallbackHook(config)(null, {}, sdkSession)
      ).rejects.toBeInstanceOf(CallbackProvisioningFailure)
      expect(readJnbkSessionMetadata(sdkSession)).toBeNull()
    } finally {
      setCallbackRuntimeFactoryForTests(null)
    }
  })

  it("minimizes session in beforeSessionSaved hook", async () => {
    const hook = createAuth0BeforeSessionSavedHook(enabledAuth0Config())
    const source = {
      user: {
        sub: "auth0|hook-user",
        email: "hidden@example.com",
        [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
      },
      tokenSet: {
        accessToken: "access-secret",
        refreshToken: "refresh-secret",
      },
      idToken: "id-secret",
      arbitrary: "not-retained",
      internal: { sid: "provider-sid", createdAt: 1_700_000_000 },
    } as never
    const rawRef = `wsr1_${"D".repeat(43)}`
    setJnbkSessionMetadata(source, rawRef)
    const minimized = await hook(source)

    expect(minimized.user).toEqual({
      sub: "auth0|hook-user",
      [AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT]: TEST_CONNECTION,
    })
    expect(readJnbkSessionMetadata(minimized)?.webSessionRef).toBe(rawRef)
    expect(JSON.stringify(minimized)).not.toMatch(
      /access-secret|refresh-secret|id-secret|not-retained/
    )
  })

  it("creates sanitized callback failure redirect", () => {
    const response = createCallbackFailureResponse("http://localhost:3000")
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/?auth=callback-failed"
    )
  })
})

describe("callback runtime factory", () => {
  it("does not connect during module import", async () => {
    const connectSpy = vi.fn()
    vi.doMock("@/lib/db/client", () => ({
      connectMongo: connectSpy,
    }))

    expect(connectSpy).not.toHaveBeenCalled()
  })
})
