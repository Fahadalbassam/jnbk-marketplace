// @vitest-environment node
import { randomUUID } from "node:crypto"
import { beforeEach, describe, it, expect, vi } from "vitest"
import type { Db } from "mongodb"
import type { AppConfig } from "@/lib/config/schema"
const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  session: vi.fn(),
  link: vi.fn(),
}))
vi.mock("@/lib/db/repositories/user.repository", () => ({
  UserRepository: class {
    findByUserId = mocks.user
  },
}))
vi.mock("@/lib/db/repositories/web-session.repository", () => ({
  WebSessionRepository: class {
    findActiveByIdForUser = mocks.session
  },
}))
vi.mock("@/lib/db/repositories/identity-link.repository", () => ({
  IdentityLinkRepository: class {
    findByLinkId = mocks.link
  },
}))
import { validateSocketAuthority } from "@/lib/security/socket-authority"
const config = {
  auth0: {
    enabled: true,
    issuerBaseUrl: "https://tenant.invalid",
    allowedConnections: ["approved"],
  },
} as unknown as AppConfig
const identity = {
  userId: randomUUID(),
  sessionId: randomUUID(),
  securityVersion: 2,
}
const now = new Date()
const session = {
  securityVersion: 2,
  idleExpiresAt: new Date(now.getTime() + 1000),
  absoluteExpiresAt: new Date(now.getTime() + 2000),
  identityLinkId: "stored-link",
}
const user = { accountState: "enabled", securityVersion: 2, deletedAt: null }
const link = {
  status: "active",
  userId: identity.userId,
  issuer: "https://tenant.invalid",
  connection: "approved",
}
beforeEach(() => {
  vi.clearAllMocks()
  mocks.user.mockResolvedValue({ ok: true, value: user })
  mocks.session.mockResolvedValue({ ok: true, value: session })
  mocks.link.mockResolvedValue({ ok: true, value: link })
})
describe("current socket principal authority", () => {
  it("binds exact durable user/session and derives the identity link from storage", async () => {
    expect(await validateSocketAuthority({} as Db, config, identity, now)).toBe(
      true
    )
    expect(mocks.session).toHaveBeenCalledWith(
      expect.any(Object),
      identity.sessionId,
      identity.userId
    )
    expect(mocks.link).toHaveBeenCalledWith(expect.any(Object), "stored-link")
  })
  it.each([
    null,
    { ...session, securityVersion: 1 },
    { ...session, idleExpiresAt: now },
    { ...session, absoluteExpiresAt: now },
  ])(
    "rejects missing, revoked, stale, or expired session authority",
    async (value) => {
      mocks.session.mockResolvedValue({ ok: true, value })
      expect(
        await validateSocketAuthority({} as Db, config, identity, now)
      ).toBe(false)
      expect(mocks.link).not.toHaveBeenCalled()
    }
  )
  it.each([
    null,
    { ...user, accountState: "suspended" },
    { ...user, securityVersion: 3 },
    { ...user, deletedAt: now },
  ])("rejects inactive or changed user authority", async (value) => {
    mocks.user.mockResolvedValue({ ok: true, value })
    expect(await validateSocketAuthority({} as Db, config, identity, now)).toBe(
      false
    )
  })
  it.each([
    { ...link, status: "revoked" },
    { ...link, userId: randomUUID() },
    { ...link, issuer: "https://other.invalid" },
    { ...link, connection: "unapproved" },
  ])(
    "rejects identity linkage that no longer authorizes the current session",
    async (value) => {
      mocks.link.mockResolvedValue({ ok: true, value })
      expect(
        await validateSocketAuthority({} as Db, config, identity, now)
      ).toBe(false)
    }
  )
  it("fails closed on persistence outages", async () => {
    mocks.session.mockResolvedValue({ ok: false, code: "UNAVAILABLE" })
    await expect(
      validateSocketAuthority({} as Db, config, identity, now)
    ).rejects.toThrow("DEPENDENCY_UNAVAILABLE")
  })
})
