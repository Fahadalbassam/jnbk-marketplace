import { describe, expect, it } from "vitest"

import { assertStrictUpdateShape } from "@/lib/db/repositories/repository.types"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { createInMemoryAuthDb, testRepositoryContext } from "@/tests/helpers/auth-test-helpers"
import { parseInternalUserId } from "@/lib/db/object-id"
import { randomUUID } from "node:crypto"

describe("identity repositories", () => {
  it("does not connect to MongoDB on import", () => {
    expect(typeof UserRepository).toBe("function")
    expect(typeof IdentityLinkRepository).toBe("function")
  })

  it("looks up issuer and subject exactly", async () => {
    const { db } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const links = new IdentityLinkRepository({ db })
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())

    await users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "completed",
      defaultLocale: "en",
    })
    await links.createLink(ctx, {
      linkId: randomUUID(),
      userId,
      issuer: "https://tenant.auth0.com",
      subject: "auth0|exact-match",
      connection: "jnbk-test-db",
    })

    const miss = await links.findActiveByPrincipal(ctx, {
      issuer: "https://tenant.auth0.com",
      subject: "auth0|wrong-subject",
    })
    expect(miss.ok).toBe(true)
    if (miss.ok) {
      expect(miss.value).toBeNull()
    }

    const hit = await links.findActiveByPrincipal(ctx, {
      issuer: "https://tenant.auth0.com",
      subject: "auth0|exact-match",
    })
    expect(hit.ok).toBe(true)
    if (hit.ok && hit.value) {
      expect(hit.value.userId).toBe(userId)
    }
  })

  it("requires CAS version filters for updates", async () => {
    const { db } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const ctx = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())

    await users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })

    const stale = await users.updateUser(ctx, userId, 99, { defaultLocale: "ar" })
    expect(stale.ok).toBe(false)
    if (!stale.ok) {
      expect(stale.code).toBe("VERSION_CONFLICT")
    }
  })

  it("rejects unrestricted update shapes", () => {
    expect(() => assertStrictUpdateShape({ accountState: "enabled" })).not.toThrow()
    expect(() => assertStrictUpdateShape({ $set: { accountState: "enabled" } })).toThrow(
      /Mongo operators/
    )
  })
})
