import { describe, expect, it } from "vitest"

import {
  createInMemoryAuthDb,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"
import { MobileDeviceSessionRepository } from "@/lib/db/repositories/mobile-device-session.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { parseInternalUserId } from "@/lib/db/object-id"

const userId = parseInternalUserId("00000000-0000-4000-8000-000000000411")
const now = new Date("2026-08-12T00:00:00.000Z")
const base = {
  userId,
  installationId: "11111111-1111-4111-8111-111111111111",
  platform: "ios" as const,
  appVersion: "1.0.0",
  securityVersion: 1,
  idleSeconds: 60,
  absoluteSeconds: 300,
  maxActiveSessions: 2,
  now,
}

describe("mobile device session repository", () => {
  it("coalesces concurrent duplicate registration through the unique installation authority", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repo = new MobileDeviceSessionRepository({ db })
    const ctx = testRepositoryContext()
    const [left, right] = await Promise.all([
      repo.createOrReuseForInstallation(ctx, base),
      repo.createOrReuseForInstallation(ctx, base),
    ])
    expect(left.ok && right.ok).toBe(true)
    if (!left.ok || !right.ok) throw new Error("fixture")
    expect(left.value.session.deviceSessionId).toBe(right.value.session.deviceSessionId)
    expect(store.mobileDeviceSessions.size).toBe(1)
  })
  it("creates, reuses, limits, touches, and revokes without provider-family data", async () => {
    const { db } = createInMemoryAuthDb()
    const repo = new MobileDeviceSessionRepository({ db })
    const ctx = testRepositoryContext()
    const first = await repo.createOrReuseForInstallation(ctx, base)
    expect(first.ok && first.value.reused).toBe(false)
    expect(first.ok && first.value.session).not.toHaveProperty(
      "providerSessionFamilyRefDigest"
    )

    const replay = await repo.createOrReuseForInstallation(ctx, base)
    expect(replay.ok && replay.value.reused).toBe(true)
    if (!first.ok || !replay.ok) throw new Error("fixture")
    expect(replay.value.session.deviceSessionId).toBe(first.value.session.deviceSessionId)

    const second = await repo.createOrReuseForInstallation(ctx, {
      ...base,
      installationId: "22222222-2222-4222-8222-222222222222",
      platform: "android",
    })
    expect(second.ok).toBe(true)
    const limited = await repo.createOrReuseForInstallation(ctx, {
      ...base,
      installationId: "33333333-3333-4333-8333-333333333333",
    })
    expect(limited).toMatchObject({ ok: false, code: "STATE_CONFLICT" })

    const touched = await repo.touchLastSeen(
      ctx,
      first.value.session,
      new Date(now.getTime() + 10_000),
      60
    )
    expect(touched.ok && touched.value.version).toBe(2)
    if (!touched.ok) throw new Error("fixture")
    const revoked = await repo.revokeCurrent(
      ctx,
      touched.value,
      new Date(now.getTime() + 20_000)
    )
    expect(revoked.ok && revoked.value.status).toBe("revoked")
  })

  it("accepts benign parallel touches and never extends an expired session", async () => {
    const { db, store } = createInMemoryAuthDb()
    const repo = new MobileDeviceSessionRepository({ db })
    const ctx = testRepositoryContext()
    const created = await repo.createOrReuseForInstallation(ctx, base)
    if (!created.ok) throw new Error("fixture")
    const touchAt = new Date(now.getTime() + 10_000)
    const [left, right] = await Promise.all([
      repo.touchLastSeen(ctx, created.value.session, touchAt, 60),
      repo.touchLastSeen(ctx, created.value.session, touchAt, 60),
    ])
    expect(left.ok && right.ok).toBe(true)
    expect(store.mobileDeviceSessions.get(created.value.session.deviceSessionId)).toMatchObject({
      version: 2,
      lastSeenAt: touchAt,
    })

    const expired = {
      ...created.value.session,
      version: 2,
      idleExpiresAt: touchAt,
    }
    store.mobileDeviceSessions.set(expired.deviceSessionId, expired)
    await expect(
      repo.touchLastSeen(ctx, expired, touchAt, 60)
    ).resolves.toMatchObject({ ok: false, code: "STATE_CONFLICT" })
    expect(store.mobileDeviceSessions.get(expired.deviceSessionId)?.idleExpiresAt).toEqual(
      touchAt
    )
  })

  it("binds lookup to the exact owning user", async () => {
    const { db } = createInMemoryAuthDb()
    const repo = new MobileDeviceSessionRepository({ db })
    const ctx = testRepositoryContext()
    const created = await repo.createOrReuseForInstallation(ctx, base)
    if (!created.ok) throw new Error("fixture")
    const otherUser = parseInternalUserId("00000000-0000-4000-8000-000000000412")
    await expect(
      repo.findByIdForUser(ctx, created.value.session.deviceSessionId, otherUser)
    ).resolves.toEqual({ ok: true, value: null })
  })

  it("synchronously records expiry and bulk revocation", async () => {
    const { db } = createInMemoryAuthDb()
    const repo = new MobileDeviceSessionRepository({ db })
    const ctx = testRepositoryContext()
    const first = await repo.createOrReuseForInstallation(ctx, base)
    if (!first.ok) throw new Error("fixture")
    const expired = await repo.expireIfNeeded(
      ctx,
      first.value.session,
      new Date(now.getTime() + 301_000)
    )
    expect(expired.ok && expired.value.status).toBe("expired")

    await repo.createOrReuseForInstallation(ctx, {
      ...base,
      installationId: "22222222-2222-4222-8222-222222222222",
    })
    const all = await repo.revokeAllForUser(ctx, userId, new Date())
    expect(all).toEqual({ ok: true, value: { revokedCount: 1 } })
  })
})

describe("persisted user security version", () => {
  it("initializes new users, reads legacy missing as 1, and rejects malformed state", async () => {
    const { db, store } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const ctx = testRepositoryContext()
    const created = await users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })
    expect(created.ok && created.value.securityVersion).toBe(1)

    const raw = store.users.get(userId)!
    store.users.set(userId, { ...raw, securityVersion: undefined })
    expect((await users.findByUserId(ctx, userId))).toMatchObject({
      ok: true,
      value: { securityVersion: 1 },
    })
    store.users.set(userId, { ...raw, securityVersion: 0 })
    expect((await users.findByUserId(ctx, userId))).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
  })

  it("increments securityVersion with CAS", async () => {
    const { db } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const ctx = testRepositoryContext()
    await users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })
    expect(await users.incrementSecurityVersion(ctx, userId, 1)).toMatchObject({
      ok: true,
      value: { securityVersion: 2 },
    })
    expect(await users.incrementSecurityVersion(ctx, userId, 1)).toMatchObject({
      ok: false,
      code: "VERSION_CONFLICT",
    })
  })

  it("permits only one concurrent securityVersion CAS increment", async () => {
    const { db } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const ctx = testRepositoryContext()
    await users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })
    const results = await Promise.all([
      users.incrementSecurityVersion(ctx, userId, 1),
      users.incrementSecurityVersion(ctx, userId, 1),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toMatchObject([
      { code: "VERSION_CONFLICT" },
    ])
  })

  it("rejects securityVersion overflow before persistence", async () => {
    const { db, store } = createInMemoryAuthDb()
    const users = new UserRepository({ db })
    const ctx = testRepositoryContext()
    await users.createUser(ctx, {
      userId,
      accountState: "enabled",
      onboardingState: "not_started",
      defaultLocale: "en",
    })
    const raw = store.users.get(userId)!
    store.users.set(userId, {
      ...raw,
      securityVersion: Number.MAX_SAFE_INTEGER,
    })
    await expect(
      users.incrementSecurityVersion(ctx, userId, Number.MAX_SAFE_INTEGER)
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(store.users.get(userId)?.securityVersion).toBe(Number.MAX_SAFE_INTEGER)
  })
})
