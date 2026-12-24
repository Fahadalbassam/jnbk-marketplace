import { randomUUID } from "node:crypto"

import type { ClientSession } from "mongodb"
import { describe, expect, it } from "vitest"

import { ensureBaseProfileForPrincipal } from "@/lib/auth/base-profile-completeness"
import { parseInternalUserId } from "@/lib/db/object-id"
import { AccountProfileAuditRepository } from "@/lib/db/repositories/account-profile-audit.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import {
  createInMemoryAuthDb,
  TEST_CONNECTION,
  TEST_ISSUER,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"

function transactionalTestContext(): TransactionalRepositoryContext {
  return {
    ...testRepositoryContext(),
    session: {
      inTransaction: () => true,
    } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  }
}

describe("base-profile completeness", () => {
  it("rejects a nontransactional caller before any profile or audit write", async () => {
    const { db, store } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const identityLinks = new IdentityLinkRepository({ db })
    const profiles = new ProfileRepository({ db })
    const auditEvents = new AccountProfileAuditRepository({ db })
    const userId = parseInternalUserId(randomUUID())

    const invalidContext = {
      ...testRepositoryContext(),
      session: {
        inTransaction: () => false,
      } as unknown as ClientSession,
      transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    } as TransactionalRepositoryContext

    await expect(
      ensureBaseProfileForPrincipal(
        invalidContext,
        { users, identityLinks, profiles, auditEvents },
        {
          identity: {
            issuer: TEST_ISSUER,
            subject: "auth0|nontransactional-profile-ensure",
            connection: TEST_CONNECTION,
          },
          expectedUserId: userId,
          expectedLinkId: randomUUID(),
          profileId: randomUUID(),
          auditEventId: randomUUID(),
          defaultLocale: "en",
          occurredAt: new Date(),
        }
      )
    ).rejects.toThrow("A MongoDB transaction session is required")
    expect(store.profiles.size).toBe(0)
    expect(store.auditEvents.size).toBe(0)
  })

  it("bounds concurrent missing-profile ensures to one profile and one audit", async () => {
    const { db, store } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const identityLinks = new IdentityLinkRepository({ db })
    const profiles = new ProfileRepository({ db })
    const auditEvents = new AccountProfileAuditRepository({ db })
    const context = testRepositoryContext()
    const userId = parseInternalUserId(randomUUID())
    const linkId = randomUUID()
    const subject = "auth0|concurrent-profile-ensure"

    const createdUser = await users.createUser(context, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })
    const createdLink = await identityLinks.createLink(context, {
      linkId,
      userId,
      issuer: TEST_ISSUER,
      subject,
      connection: TEST_CONNECTION,
    })
    expect(createdUser.ok).toBe(true)
    expect(createdLink.ok).toBe(true)

    const input = {
      identity: {
        issuer: TEST_ISSUER,
        subject,
        connection: TEST_CONNECTION,
      },
      expectedUserId: userId,
      expectedLinkId: linkId,
      defaultLocale: "en",
      occurredAt: new Date(),
    }
    const results = await Promise.all([
      ensureBaseProfileForPrincipal(
        transactionalTestContext(),
        { users, identityLinks, profiles, auditEvents },
        {
          ...input,
          profileId: randomUUID(),
          auditEventId: randomUUID(),
        }
      ),
      ensureBaseProfileForPrincipal(
        transactionalTestContext(),
        { users, identityLinks, profiles, auditEvents },
        {
          ...input,
          profileId: randomUUID(),
          auditEventId: randomUUID(),
        }
      ),
    ])

    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([
      expect.objectContaining({ ok: false, code: "STATE_CONFLICT" }),
    ])
    expect(store.profiles).toHaveLength(1)
    expect([...store.profiles.values()][0]?.userId).toBe(userId)
    expect(store.auditEvents).toHaveLength(1)
  })
})
