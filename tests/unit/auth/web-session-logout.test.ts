import type { Db } from "mongodb"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getAuthenticatedAccountApiContextForSession: vi.fn(),
  getSession: vi.fn(),
  loadConfig: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContextForSession:
    mocks.getAuthenticatedAccountApiContextForSession,
}))

vi.mock("@/lib/auth/auth0-client", () => ({
  createAuth0Client: () => ({ getSession: mocks.getSession }),
}))

vi.mock("@/lib/config", () => ({
  loadConfig: mocks.loadConfig,
}))

import { revokeCurrentWebSessionForRequest } from "@/lib/auth/web-session-logout"
import { digestWebSessionRef } from "@/lib/auth/web-session-reference"
import { parseInternalUserId } from "@/lib/db/object-id"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import {
  createInMemoryAuthDb,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"

const now = new Date("2026-08-12T12:00:00.000Z")
const userId = parseInternalUserId("00000000-0000-4000-8000-000000000741")

async function fixture() {
  const { db, store } = createInMemoryAuthDb()
  const webSessions = new WebSessionRepository({ db })
  const created = await webSessions.create(testRepositoryContext(), {
    userId,
    identityLinkId: "link-current-logout",
    tokenDigest: digestWebSessionRef("r".repeat(32), `wsr1_${"R".repeat(43)}`),
    securityVersion: 1,
    idleSeconds: 900,
    absoluteSeconds: 3600,
    now,
  })
  if (!created.ok) throw new Error("fixture creation failed")
  const repositoryContext = { ...testRepositoryContext(), actorUserId: userId }
  const auth = {
    ok: true as const,
    repositories: { webSessions },
    repositoryContext,
    webSession: created.value,
  }
  return {
    auth,
    created: created.value,
    db,
    repositoryContext,
    store,
    webSessions,
  }
}

describe("current web session logout", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.loadConfig.mockReturnValue({ auth0: { enabled: true } })
    mocks.getSession.mockResolvedValue({ user: { sub: "auth0|logout" } })
  })

  it("durably revokes when a concurrent touch advanced the observed version", async () => {
    const value = await fixture()
    await expect(
      value.webSessions.touchIdleExpiry(
        value.repositoryContext,
        value.created,
        new Date("2026-08-12T12:01:00.000Z"),
        900
      )
    ).resolves.toMatchObject({ ok: true, value: { version: 2 } })
    mocks.getAuthenticatedAccountApiContextForSession.mockResolvedValue(
      value.auth
    )

    await expect(
      revokeCurrentWebSessionForRequest(
        new Request("http://localhost:3000/auth/logout", {
          headers: { cookie: "__session=copied-cookie" },
        })
      )
    ).resolves.toBe("revoked")
    expect(value.store.webSessions.get(value.created.sessionId)).toMatchObject({
      status: "revoked",
      version: 3,
      revocationReason: "current_logout",
    })
  })

  it("reports already_inactive only after owner-scoped durable proof", async () => {
    const value = await fixture()
    value.store.webSessions.set(value.created.sessionId, {
      ...value.created,
      status: "expired",
      version: 2,
    })
    mocks.getAuthenticatedAccountApiContextForSession.mockResolvedValue(
      value.auth
    )

    await expect(
      revokeCurrentWebSessionForRequest(
        new Request("http://localhost:3000/auth/logout")
      )
    ).resolves.toBe("already_inactive")
    expect(value.store.webSessions.get(value.created.sessionId)?.status).toBe(
      "expired"
    )
  })

  it("reports unavailable on revocation dependency failure", async () => {
    const value = await fixture()
    const unavailable = new WebSessionRepository({
      db: {
        collection: () => ({
          findOneAndUpdate: async () => {
            throw new Error("private database detail")
          },
        }),
      } as unknown as Db,
    })
    mocks.getAuthenticatedAccountApiContextForSession.mockResolvedValue({
      ...value.auth,
      repositories: { webSessions: unavailable },
    })

    await expect(
      revokeCurrentWebSessionForRequest(
        new Request("http://localhost:3000/auth/logout")
      )
    ).resolves.toBe("unavailable")
  })
})
