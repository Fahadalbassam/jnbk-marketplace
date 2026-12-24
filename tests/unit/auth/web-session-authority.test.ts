import type { Db } from "mongodb"
import { describe, expect, it } from "vitest"

import { validateWebSessionAuthority } from "@/lib/auth/web-session-authority"
import {
  digestWebSessionRef,
  generateWebSessionRef,
  readJnbkSessionMetadata,
  setJnbkSessionMetadata,
} from "@/lib/auth/web-session-reference"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { parseInternalUserId } from "@/lib/db/object-id"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import {
  createInMemoryAuthDb,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"

const secret = "v".repeat(32)
const now = new Date("2026-08-12T12:00:00.000Z")
const principal: JnbkPrincipal = {
  userId: parseInternalUserId("00000000-0000-4000-8000-000000000711"),
  identityLinkId: "link-authority",
  accountState: "enabled",
  onboardingState: "completed",
  locale: "en",
  authenticatedAt: now,
}
const sessionConfig = {
  secret,
  cookieName: "__session",
  idleSeconds: 900,
  absoluteSeconds: 3600,
}

async function fixture() {
  const { db, store } = createInMemoryAuthDb()
  const webSessions = new WebSessionRepository({ db })
  const webSessionRef = generateWebSessionRef()
  const created = await webSessions.create(testRepositoryContext(), {
    userId: principal.userId,
    identityLinkId: principal.identityLinkId,
    tokenDigest: digestWebSessionRef(secret, webSessionRef),
    securityVersion: 1,
    idleSeconds: 900,
    absoluteSeconds: 3600,
    now,
  })
  if (!created.ok) throw new Error("fixture creation failed")
  const sdkSession = {
    user: { sub: "auth0|authority" },
    tokenSet: {},
    internal: { sid: "provider-sid", createdAt: 1_700_000_000 },
  } as never
  setJnbkSessionMetadata(sdkSession, webSessionRef)
  return {
    db,
    store,
    webSessions,
    webSessionRef,
    created: created.value,
    sdkSession,
  }
}

function validate(
  value: Awaited<ReturnType<typeof fixture>>,
  overrides: Record<string, unknown> = {}
) {
  return validateWebSessionAuthority({
    sdkSession: value.sdkSession,
    principal,
    currentSecurityVersion: 1,
    repositoryContext: testRepositoryContext(),
    webSessions: value.webSessions,
    sessionConfig,
    now: new Date("2026-08-12T12:05:00.000Z"),
    ...overrides,
  })
}

describe("durable web session authority", () => {
  it("accepts and touches an active owned row", async () => {
    const value = await fixture()
    const result = await validate(value)
    expect(result).toMatchObject({
      ok: true,
      securityVersion: 1,
      webSessionRef: value.webSessionRef,
      session: { version: 2 },
    })
  })

  it("maps missing, revoked, wrong-owner, and version-mismatched rows to SESSION_REVOKED", async () => {
    const missing = await fixture()
    missing.store.webSessions.clear()

    const revoked = await fixture()
    revoked.store.webSessions.set(revoked.created.sessionId, {
      ...revoked.created,
      status: "revoked",
      revokedAt: now,
      revocationReason: "test",
    })

    const wrongOwner = await fixture()
    wrongOwner.store.webSessions.set(wrongOwner.created.sessionId, {
      ...wrongOwner.created,
      userId: parseInternalUserId("00000000-0000-4000-8000-000000000712"),
    })

    const versionMismatch = await fixture()

    for (const result of [
      await validate(missing),
      await validate(revoked),
      await validate(wrongOwner),
      await validate(versionMismatch, { currentSecurityVersion: 2 }),
    ]) {
      expect(result).toEqual({ ok: false, code: "SESSION_REVOKED" })
    }
  })

  it("rejects idle and absolute expiry synchronously", async () => {
    const idle = await fixture()
    idle.store.webSessions.set(idle.created.sessionId, {
      ...idle.created,
      idleExpiresAt: new Date("2026-08-12T12:04:59.000Z"),
    })
    const absolute = await fixture()
    absolute.store.webSessions.set(absolute.created.sessionId, {
      ...absolute.created,
      idleExpiresAt: new Date("2026-08-12T12:04:59.000Z"),
      absoluteExpiresAt: new Date("2026-08-12T12:04:59.000Z"),
      purgeAfter: new Date("2026-08-12T12:04:59.000Z"),
    })

    await expect(validate(idle)).resolves.toEqual({
      ok: false,
      code: "SESSION_REVOKED",
    })
    await expect(validate(absolute)).resolves.toEqual({
      ok: false,
      code: "SESSION_REVOKED",
    })
  })

  it("requires fresh authentication for a pre-batch SDK session", async () => {
    const value = await fixture()
    const preBatch = {
      user: { sub: "auth0|pre-batch" },
      tokenSet: {},
      internal: { sid: "old", createdAt: 1_700_000_000 },
    } as never
    await expect(validate(value, { sdkSession: preBatch })).resolves.toEqual({
      ok: false,
      code: "AUTHENTICATION_INVALID",
    })
  })

  it("fails closed as DEPENDENCY_UNAVAILABLE on repository outage", async () => {
    const value = await fixture()
    const unavailable = new WebSessionRepository({
      db: {
        collection: () => ({
          findOne: async () => {
            throw new Error("private database detail")
          },
        }),
      } as unknown as Db,
    })
    await expect(
      validate(value, { webSessions: unavailable })
    ).resolves.toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  })

  it("keeps the raw reference only in trusted SDK metadata", async () => {
    const value = await fixture()
    expect(readJnbkSessionMetadata(value.sdkSession)?.webSessionRef).toBe(
      value.webSessionRef
    )
    expect(JSON.stringify([...value.store.webSessions.values()])).not.toContain(
      value.webSessionRef
    )
    expect(value.created.tokenDigest).not.toContain(value.webSessionRef)
  })

  it("rejects copied-cookie replay after current-session revocation", async () => {
    const value = await fixture()
    await expect(
      value.webSessions.revokeCurrent(
        testRepositoryContext(),
        value.created,
        new Date("2026-08-12T12:01:00.000Z")
      )
    ).resolves.toMatchObject({ ok: true })

    await expect(validate(value)).resolves.toEqual({
      ok: false,
      code: "SESSION_REVOKED",
    })
  })

  it("rejects copied-cookie replay after a touch races ahead of current logout", async () => {
    const value = await fixture()
    const touched = await value.webSessions.touchIdleExpiry(
      testRepositoryContext(),
      value.created,
      new Date("2026-08-12T12:01:00.000Z"),
      900
    )
    expect(touched).toMatchObject({ ok: true, value: { version: 2 } })

    await expect(
      value.webSessions.revokeCurrent(
        testRepositoryContext(),
        value.created,
        new Date("2026-08-12T12:02:00.000Z")
      )
    ).resolves.toMatchObject({
      ok: true,
      value: { status: "revoked", version: 3 },
    })
    expect(value.store.webSessions.get(value.created.sessionId)?.status).toBe(
      "revoked"
    )

    await expect(validate(value)).resolves.toEqual({
      ok: false,
      code: "SESSION_REVOKED",
    })
  })
})
