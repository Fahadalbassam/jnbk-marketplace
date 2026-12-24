import { describe, expect, it, vi } from "vitest"

import {
  bootstrapMobileSessionCommand,
  revokeAllMobileSessionsCommand,
  revokeCurrentMobileSessionCommand,
  type MobileCommandDependencies,
} from "@/lib/api/v1/mobile-session-commands"
import { createAccountRepositories } from "@/lib/api/v1/account-api-repositories"
import {
  createInMemoryAuthDb,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { AppConfig } from "@/lib/config/schema"
import {
  digestWebSessionRef,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"
import { validateWebSessionAuthority } from "@/lib/auth/web-session-authority"

const userId = parseInternalUserId("00000000-0000-4000-8000-000000000811")
const config = {
  mongodb: { dbName: "jnbk_v2_test" },
  auth0: {
    enabled: true,
    mobileDeviceSessionIdleSeconds: 60,
    mobileDeviceSessionAbsoluteSeconds: 300,
    mobileMaxActiveSessions: 3,
  },
} as unknown as AppConfig

async function fixture() {
  const { db, store } = createInMemoryAuthDb()
  const repositories = createAccountRepositories(db)
  const context = testRepositoryContext()
  await repositories.users.createUser(context, {
    userId,
    accountState: "enabled",
    onboardingState: "completed",
    defaultLocale: "en",
  })
  const auth = {
    ok: true as const,
    requestId: "request-command",
    config,
    repositories,
    repositoryContext: context,
    principal: {
      userId,
      accountState: "enabled" as const,
      onboardingState: "completed" as const,
      locale: "en",
      identityLinkId: "link",
      authenticatedAt: new Date(),
    },
    securityVersion: 1,
    token: {
      identity: {
        issuer: "https://tenant.auth0.test",
        subject: "auth0|mobile-command",
        connection: "jnbk-db",
        authenticatedAt: new Date(),
      },
      scopes: new Set(["read:self"]),
    },
  }
  const dependencies: MobileCommandDependencies = {
    runTransaction: async (_config, run) => {
      const snapshots = Object.fromEntries(
        Object.entries(store).map(([name, values]) => [
          name,
          new Map<string, unknown>(
            Array.from((values as unknown as Map<string, unknown>).entries())
          ),
        ])
      ) as Record<string, Map<string, unknown>>
      try {
        return await run(repositories, context)
      } catch (error) {
        for (const [name, values] of Object.entries(store)) {
          values.clear()
          for (const [key, value] of snapshots[name]!)
            values.set(key, value as never)
        }
        throw error
      }
    },
  }
  return { auth, repositories, dependencies, store, context }
}

function serializeTransactions(
  dependencies: MobileCommandDependencies
): MobileCommandDependencies {
  let tail: Promise<void> = Promise.resolve()
  return {
    runTransaction: async (config, run) => {
      const previous = tail
      let release!: () => void
      tail = new Promise<void>((resolve) => {
        release = resolve
      })
      await previous
      try {
        return await dependencies.runTransaction(config, run)
      } finally {
        release()
      }
    },
  }
}

const input = {
  installationId: "11111111-1111-4111-8111-111111111111",
  platform: "ios" as const,
  appVersion: "1.0.0",
}

describe("mobile session commands", () => {
  it("makes bootstrap idempotent without replay side effects", async () => {
    const f = await fixture()
    const first = await bootstrapMobileSessionCommand(
      f.auth,
      input,
      "fingerprint-a",
      "digest-a",
      f.dependencies
    )
    expect(first).toMatchObject({ ok: true, reused: false })
    const userAfterFirst = await f.repositories.users.findByUserId(
      f.context,
      userId
    )
    const replay = await bootstrapMobileSessionCommand(
      f.auth,
      input,
      "fingerprint-a",
      "digest-a",
      f.dependencies
    )
    expect(replay).toMatchObject({ ok: true, reused: true })
    expect(await f.repositories.users.findByUserId(f.context, userId)).toEqual(
      userAfterFirst
    )

    expect(
      await bootstrapMobileSessionCommand(
        f.auth,
        { ...input, appVersion: "2.0.0" },
        "fingerprint-a",
        "different-digest",
        f.dependencies
      )
    ).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
  })

  it("coalesces concurrent duplicate bootstrap commands", async () => {
    const f = await fixture()
    const dependencies = serializeTransactions(f.dependencies)
    const results = await Promise.all([
      bootstrapMobileSessionCommand(
        f.auth,
        input,
        "fingerprint-concurrent",
        "digest-concurrent",
        dependencies
      ),
      bootstrapMobileSessionCommand(
        f.auth,
        input,
        "fingerprint-concurrent",
        "digest-concurrent",
        dependencies
      ),
    ])
    expect(results.every((result) => result.ok)).toBe(true)
    if (!results[0]!.ok || !results[1]!.ok) throw new Error("fixture")
    expect(results[0].session.deviceSessionId).toBe(
      results[1].session.deviceSessionId
    )
    expect(f.store.mobileDeviceSessions.size).toBe(1)
  })

  it("revokes current idempotently", async () => {
    const f = await fixture()
    const bootstrapped = await bootstrapMobileSessionCommand(
      f.auth,
      input,
      "fingerprint-bootstrap",
      "digest-bootstrap",
      f.dependencies
    )
    if (!bootstrapped.ok) throw new Error("fixture")
    const webSessionRef = `wsr1_${"E".repeat(43)}`
    const web = await f.repositories.webSessions.create(f.context, {
      userId,
      identityLinkId: "link",
      tokenDigest: digestWebSessionRef("s".repeat(32), webSessionRef),
      securityVersion: 1,
      idleSeconds: 60,
      absoluteSeconds: 300,
      now: new Date(),
    })
    if (!web.ok) throw new Error("web fixture")
    const protectedAuth = {
      ...f.auth,
      deviceSession: bootstrapped.session,
    }
    await expect(
      revokeCurrentMobileSessionCommand(
        protectedAuth,
        "fingerprint-current",
        "digest-current",
        f.dependencies
      )
    ).resolves.toEqual({ ok: true })
    expect(f.store.webSessions.get(web.value.sessionId)?.status).toBe("active")
    expect(
      await f.repositories.users.findByUserId(f.context, userId)
    ).toMatchObject({
      ok: true,
      value: { securityVersion: 1 },
    })
    await expect(
      revokeCurrentMobileSessionCommand(
        protectedAuth,
        "fingerprint-current",
        "digest-current",
        f.dependencies
      )
    ).resolves.toEqual({ ok: true })
  })

  it("increments securityVersion and revokes all sessions as one command", async () => {
    const f = await fixture()
    const first = await bootstrapMobileSessionCommand(
      f.auth,
      input,
      "fingerprint-one",
      "digest-one",
      f.dependencies
    )
    const second = await bootstrapMobileSessionCommand(
      f.auth,
      {
        ...input,
        installationId: "22222222-2222-4222-8222-222222222222",
      },
      "fingerprint-two",
      "digest-two",
      f.dependencies
    )
    if (!first.ok || !second.ok) throw new Error("fixture")
    const webSessionRef = `wsr1_${"F".repeat(43)}`
    const web = await f.repositories.webSessions.create(f.context, {
      userId,
      identityLinkId: "link",
      tokenDigest: digestWebSessionRef("s".repeat(32), webSessionRef),
      securityVersion: 1,
      idleSeconds: 60,
      absoluteSeconds: 300,
      now: new Date(),
    })
    if (!web.ok) throw new Error("web fixture")
    const sdkSession = {
      user: { sub: "auth0|web-sibling" },
      tokenSet: {},
      internal: { sid: "provider", createdAt: 1_700_000_000 },
    } as never
    setJnbkSessionMetadata(sdkSession, webSessionRef)

    const result = await revokeAllMobileSessionsCommand(
      { ...f.auth, deviceSession: first.session },
      "fingerprint-all",
      "digest-all",
      f.dependencies
    )
    expect(result).toEqual({ ok: true, securityVersion: 2 })
    expect(
      await f.repositories.users.findByUserId(f.context, userId)
    ).toMatchObject({
      ok: true,
      value: { securityVersion: 2 },
    })
    expect([...f.store.mobileDeviceSessions.values()]).toSatisfy((sessions) =>
      sessions.every(
        (session: { status: string }) => session.status === "revoked"
      )
    )
    await expect(
      validateWebSessionAuthority({
        sdkSession,
        principal: f.auth.principal,
        currentSecurityVersion: 2,
        repositoryContext: f.context,
        webSessions: f.repositories.webSessions,
        sessionConfig: {
          secret: "s".repeat(32),
          cookieName: "__session",
          idleSeconds: 60,
          absoluteSeconds: 300,
        },
        now: new Date(),
      })
    ).resolves.toEqual({ ok: false, code: "SESSION_REVOKED" })

    expect(
      await revokeAllMobileSessionsCommand(
        { ...f.auth, deviceSession: first.session },
        "fingerprint-all",
        "digest-all",
        f.dependencies
      )
    ).toEqual({ ok: true, securityVersion: 2 })
  })

  it("handles concurrent logout-all requests as one idempotent command", async () => {
    const f = await fixture()
    const first = await bootstrapMobileSessionCommand(
      f.auth,
      input,
      "fingerprint-concurrent-all-bootstrap",
      "digest-concurrent-all-bootstrap",
      f.dependencies
    )
    if (!first.ok) throw new Error("fixture")
    const dependencies = serializeTransactions(f.dependencies)
    const protectedAuth = { ...f.auth, deviceSession: first.session }
    const results = await Promise.all([
      revokeAllMobileSessionsCommand(
        protectedAuth,
        "fingerprint-concurrent-all",
        "digest-concurrent-all",
        dependencies
      ),
      revokeAllMobileSessionsCommand(
        protectedAuth,
        "fingerprint-concurrent-all",
        "digest-concurrent-all",
        dependencies
      ),
    ])
    expect(results).toEqual([
      { ok: true, securityVersion: 2 },
      { ok: true, securityVersion: 2 },
    ])
    expect(
      await f.repositories.users.findByUserId(f.context, userId)
    ).toMatchObject({
      ok: true,
      value: { securityVersion: 2 },
    })
  })

  it("aborts bootstrap writes when idempotency completion fails", async () => {
    const f = await fixture()
    vi.spyOn(
      f.repositories.unsafeCommandIdempotency,
      "complete"
    ).mockResolvedValue({
      ok: false,
      code: "UNAVAILABLE",
      message: "sentinel",
    })
    expect(
      await bootstrapMobileSessionCommand(
        f.auth,
        input,
        "fingerprint-rollback",
        "digest-rollback",
        f.dependencies
      )
    ).toEqual({ ok: false, code: "UNAVAILABLE" })
    expect(f.store.mobileDeviceSessions.size).toBe(0)
    expect(f.store.unsafeCommandIdempotency.size).toBe(0)
    expect(
      await f.repositories.users.findByUserId(f.context, userId)
    ).toMatchObject({
      ok: true,
      value: { version: 1, securityVersion: 1 },
    })
  })

  it("aborts logout-all domain writes when completion fails", async () => {
    const f = await fixture()
    const first = await bootstrapMobileSessionCommand(
      f.auth,
      input,
      "fingerprint-before-rollback",
      "digest-before-rollback",
      f.dependencies
    )
    if (!first.ok) throw new Error("fixture")
    const idempotencyBefore = f.store.unsafeCommandIdempotency.size
    vi.spyOn(
      f.repositories.unsafeCommandIdempotency,
      "complete"
    ).mockResolvedValue({
      ok: false,
      code: "UNAVAILABLE",
      message: "sentinel",
    })
    expect(
      await revokeAllMobileSessionsCommand(
        { ...f.auth, deviceSession: first.session },
        "fingerprint-all-rollback",
        "digest-all-rollback",
        f.dependencies
      )
    ).toEqual({ ok: false, code: "UNAVAILABLE" })
    expect(
      await f.repositories.users.findByUserId(f.context, userId)
    ).toMatchObject({
      ok: true,
      value: { securityVersion: 1 },
    })
    expect(
      f.store.mobileDeviceSessions.get(first.session.deviceSessionId)?.status
    ).toBe("active")
    expect(f.store.unsafeCommandIdempotency.size).toBe(idempotencyBefore)
  })
})
