import { createHash, randomUUID } from "node:crypto"

import { describe, expect, it, vi } from "vitest"

import { getInitialUserProvisioningPolicy } from "@/lib/auth/initial-user-policy"
import { resolvePrincipal } from "@/lib/auth/principal-resolution"
import { provisionPrincipal } from "@/lib/auth/provisioning"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createInMemoryAuthDb,
  createProvisioningDeps,
  TEST_CONNECTION,
  TEST_ISSUER,
  testClaims,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"

function deps() {
  return createProvisioningDeps()
}

function idempotencyDigest(label: string): string {
  return createHash("sha256").update(label).digest("hex")
}

describe("principal resolution", () => {
  it("succeeds with exactly one active mapping", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const linkId = randomUUID()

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
      subject: "auth0|mapped-user",
      connection: TEST_CONNECTION,
    })

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: "auth0|mapped-user" }),
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.principal.userId).toBe(userId)
    }
  })

  it("fails without explicit provisioning when mapping is missing", async () => {
    const result = await resolvePrincipal(testRepositoryContext(), deps(), {
      claims: testClaims({ sub: "auth0|missing-user" }),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("MAPPING_MISSING")
    }
  })

  it("fails for multiple active mappings", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const subject = "auth0|ambiguous-user"

    for (let i = 0; i < 2; i++) {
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
        subject,
        connection: TEST_CONNECTION,
      })
    }

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: subject }),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("MAPPING_AMBIGUOUS")
    }
  })

  it("resolves a UUID-shaped external subject without treating it as userId", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId("00000000-0000-4000-8000-000000000111")
    const subject = "550e8400-e29b-41d4-a716-446655440000"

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

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: subject }),
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.identity.subject).toBe(subject)
      expect(result.principal.userId).toBe(userId)
      expect(result.principal.userId).not.toBe(subject)
    }
  })

  it("keeps exact subject case in principal lookup", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const subject = "Opaque/CaseSensitive?Value=ABC"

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

    const mismatch = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: subject.toLowerCase() }),
    })
    expect(mismatch).toEqual({ ok: false, reasonCode: "MAPPING_MISSING" })

    const exact = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: subject }),
    })
    expect(exact.ok).toBe(true)
  })

  it.each(["tombstoned", "revoked", "superseded"] as const)(
    "rejects an active mapping mixed with a %s mapping",
    async (secondaryStatus) => {
      const { db, store } = createInMemoryAuthDb()
      const repositories = createProvisioningDeps(db)
      const ctx = testRepositoryContext()
      const subject = `auth0|mixed-${secondaryStatus}`
      const userId = parseInternalUserId(randomUUID())
      const now = new Date()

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
      store.identityLinks.set(`secondary-${secondaryStatus}`, {
        _id: `secondary-${secondaryStatus}`,
        userId,
        issuer: TEST_ISSUER,
        subject,
        connection: TEST_CONNECTION,
        status: secondaryStatus,
        firstLinkedAt: now,
        lastAuthenticatedAt: now,
        ...(secondaryStatus === "tombstoned"
          ? { tombstoneReason: "enforcement" }
          : { revokedAt: now }),
        createdAt: now,
        updatedAt: now,
        version: 1,
      })
      const userLookup = vi.spyOn(repositories.users, "findByUserId")

      const result = await resolvePrincipal(ctx, repositories, {
        claims: testClaims({ sub: subject }),
      })

      expect(result).toEqual({
        ok: false,
        reasonCode: "MAPPING_AMBIGUOUS",
      })
      expect(userLookup).not.toHaveBeenCalled()
    }
  )

  it("denies when the connection claim does not match the stored link", async () => {
    const base = deps()
    const repositories = {
      ...base,
      allowedConnections: [TEST_CONNECTION, "google-oauth2"],
    }
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const subject = "auth0|connection-mismatch"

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

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({
        sub: subject,
        connectionClaim: "google-oauth2",
      }),
    })

    expect(result).toEqual({
      ok: false,
      reasonCode: "MAPPING_CONNECTION_MISMATCH",
    })
  })

  it("fails for revoked mappings", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const linkId = randomUUID()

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
      subject: "auth0|revoked-user",
      connection: TEST_CONNECTION,
    })
    await repositories.identityLinks.updateLink(ctx, linkId, 1, {
      status: "revoked",
      revokedAt: new Date(),
    })

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: "auth0|revoked-user" }),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("MAPPING_REVOKED")
    }
  })

  it("fails for tombstoned mappings", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repositories = createProvisioningDeps(db)
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const linkId = randomUUID()
    const now = new Date()

    store.identityLinks.set(linkId, {
      _id: linkId,
      userId,
      issuer: TEST_ISSUER,
      subject: "auth0|tombstoned-user",
      connection: TEST_CONNECTION,
      status: "tombstoned",
      firstLinkedAt: now,
      lastAuthenticatedAt: now,
      tombstoneReason: "enforcement",
      createdAt: now,
      updatedAt: now,
      version: 1,
    })

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: "auth0|tombstoned-user" }),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("MAPPING_TOMBSTONED")
    }
  })

  it("fails for missing users", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())

    await repositories.identityLinks.createLink(ctx, {
      linkId: randomUUID(),
      userId,
      issuer: TEST_ISSUER,
      subject: "auth0|orphan-link",
      connection: TEST_CONNECTION,
    })

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: "auth0|orphan-link" }),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("USER_MISSING")
    }
  })

  it("allows enabled users with onboarding not_started", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const subject = "auth0|enabled-not-started"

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

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: subject }),
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.principal.onboardingState).toBe("not_started")
    }
  })

  it("fails closed for pending account state", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const subject = "auth0|pending-user"

    await repositories.users.createUser(ctx, {
      userId,
      accountState: "pending",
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

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: subject }),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("ACCOUNT_STATE_DENIED")
    }
  })

  it("fails closed for non-enabled account states", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const subject = "auth0|suspended-user"

    await repositories.users.createUser(ctx, {
      userId,
      accountState: "suspended",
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

    const result = await resolvePrincipal(ctx, repositories, {
      claims: testClaims({ sub: subject }),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("ACCOUNT_STATE_DENIED")
    }
  })
})

describe("provisioning", () => {
  const initialPolicy = getInitialUserProvisioningPolicy()

  it("creates user and link without roles or capabilities", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()

    const result = await provisionPrincipal(ctx, repositories, {
      claims: testClaims({ sub: "auth0|new-user" }),
      policy: initialPolicy,
      idempotencyKeyDigest: idempotencyDigest("idem-1"),
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.created).toBe(true)
      const user = await repositories.users.findByUserId(ctx, result.userId)
      expect(user.ok && user.value?.accountState).toBe("enabled")
      expect(user.ok && user.value?.onboardingState).toBe("not_started")
    }
  })

  it("stores an unusual opaque external subject unchanged", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repositories = createProvisioningDeps(db)
    const ctx = testRepositoryContext()
    const subject = "  urn:tenant/user?mode=Opaque#✓  "

    const result = await provisionPrincipal(ctx, repositories, {
      claims: testClaims({ sub: subject }),
      policy: initialPolicy,
      idempotencyKeyDigest: idempotencyDigest("idem-opaque-subject"),
    })

    expect(result.ok).toBe(true)
    expect([...store.identityLinks.values()]).toHaveLength(1)
    expect([...store.identityLinks.values()][0]?.subject).toBe(subject)
  })

  it("uses the same no-privilege policy for database and Google connections", async () => {
    const { db } = createInMemoryAuthDb()
    const repositories = createProvisioningDeps(db)
    const ctx = testRepositoryContext()

    const dbUser = await provisionPrincipal(ctx, repositories, {
      claims: testClaims({
        sub: "auth0|db-user",
        connectionClaim: TEST_CONNECTION,
      }),
      policy: initialPolicy,
      idempotencyKeyDigest: idempotencyDigest("idem-db"),
    })
    const googleUser = await provisionPrincipal(
      ctx,
      {
        ...repositories,
        allowedConnections: [TEST_CONNECTION, "google-oauth2"],
      },
      {
        claims: testClaims({
          sub: "google-oauth2|google-user",
          connectionClaim: "google-oauth2",
        }),
        policy: initialPolicy,
        idempotencyKeyDigest: idempotencyDigest("idem-google"),
      }
    )

    expect(dbUser.ok).toBe(true)
    expect(googleUser.ok).toBe(true)
    if (dbUser.ok && googleUser.ok) {
      const dbRecord = await repositories.users.findByUserId(ctx, dbUser.userId)
      const googleRecord = await repositories.users.findByUserId(
        ctx,
        googleUser.userId
      )
      expect(dbRecord.ok && dbRecord.value?.accountState).toBe("enabled")
      expect(googleRecord.ok && googleRecord.value?.accountState).toBe(
        "enabled"
      )
    }
  })

  it("is idempotent for the same principal", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const input = {
      claims: testClaims({ sub: "auth0|idempotent-user" }),
      policy: initialPolicy,
      idempotencyKeyDigest: idempotencyDigest("idem-2"),
    }

    const first = await provisionPrincipal(ctx, repositories, input)
    const second = await provisionPrincipal(ctx, repositories, input)

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (first.ok && second.ok) {
      expect(first.userId).toBe(second.userId)
      expect(second.created).toBe(false)
    }
  })

  it("does not link accounts by email equality", async () => {
    const repositories = deps()
    const ctx = testRepositoryContext()
    const email = "same@example.com"

    await provisionPrincipal(ctx, repositories, {
      claims: testClaims({ sub: "auth0|user-a", email }),
      policy: initialPolicy,
      idempotencyKeyDigest: idempotencyDigest("idem-a"),
    })

    const second = await provisionPrincipal(ctx, repositories, {
      claims: testClaims({ sub: "auth0|user-b", email }),
      policy: initialPolicy,
      idempotencyKeyDigest: idempotencyDigest("idem-b"),
    })

    expect(second.ok).toBe(true)
    if (second.ok) {
      expect(second.created).toBe(true)
    }
  })

  it("prevents reprovisioning when a tombstone exists", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repositories = createProvisioningDeps(db)
    const ctx = testRepositoryContext()
    const now = new Date()
    const userId = parseInternalUserId(randomUUID())

    store.identityLinks.set("tombstone-link", {
      _id: "tombstone-link",
      userId,
      issuer: TEST_ISSUER,
      subject: "auth0|blocked-user",
      connection: TEST_CONNECTION,
      status: "tombstoned",
      firstLinkedAt: now,
      lastAuthenticatedAt: now,
      tombstoneReason: "enforcement",
      createdAt: now,
      updatedAt: now,
      version: 1,
    })

    const result = await provisionPrincipal(ctx, repositories, {
      claims: testClaims({ sub: "auth0|blocked-user" }),
      policy: initialPolicy,
      idempotencyKeyDigest: idempotencyDigest("idem-tombstone"),
    })

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reasonCode).toBe("PROVISIONING_TOMBSTONE")
    }
  })
})
