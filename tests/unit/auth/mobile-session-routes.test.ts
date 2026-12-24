import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  bootstrap: vi.fn(),
  revokeCurrent: vi.fn(),
  revokeAll: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-mobile-request-guard", () => ({
  runMobileBearerRequestGuard: mocks.guard,
}))
vi.mock("@/lib/api/v1/mobile-session-commands", () => ({
  bootstrapMobileSessionCommand: mocks.bootstrap,
  revokeCurrentMobileSessionCommand: mocks.revokeCurrent,
  revokeAllMobileSessionsCommand: mocks.revokeAll,
}))

import {
  DELETE as deleteCurrent,
  POST as bootstrap,
} from "@/app/api/v1/mobile/session/route"
import { DELETE as deleteAll } from "@/app/api/v1/mobile/sessions/route"

const session = {
  deviceSessionId: "11111111-1111-4111-8111-111111111111",
  idleExpiresAt: new Date("2026-08-12T00:05:00.000Z"),
  absoluteExpiresAt: new Date("2026-08-12T00:10:00.000Z"),
  securityVersion: 1,
  version: 1,
  providerSessionFamilyRefDigest: "must-not-leak",
}

describe("mobile session routes", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.guard.mockResolvedValue({
      ok: true,
      requestId: "request-mobile-route",
      auth: { deviceSession: session },
      idempotencyKeyFingerprint: "fingerprint",
      body: {
        installationId: "22222222-2222-4222-8222-222222222222",
        platform: "ios",
        appVersion: "1.0.0",
      },
    })
    mocks.bootstrap.mockResolvedValue({ ok: true, session, reused: false })
    mocks.revokeCurrent.mockResolvedValue({ ok: true })
    mocks.revokeAll.mockResolvedValue({ ok: true, securityVersion: 2 })
  })

  it("returns only the safe bootstrap DTO", async () => {
    const response = await bootstrap(new Request("https://jnbk.sa/api/v1/mobile/session"))
    expect(response.status).toBe(201)
    expect((await response.json()).data).toEqual({
      deviceSessionId: session.deviceSessionId,
      idleExpiresAt: session.idleExpiresAt.toISOString(),
      absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
      securityVersion: 1,
      version: 1,
    })
  })

  it("rejects malformed bootstrap input after strict guard parsing", async () => {
    mocks.guard.mockResolvedValueOnce({
      ok: true,
      requestId: "request-mobile-route",
      auth: {},
      idempotencyKeyFingerprint: "fingerprint",
      body: { installationId: "hardware-id", platform: "ios", appVersion: "1" },
    })
    const response = await bootstrap(new Request("https://jnbk.sa/api/v1/mobile/session"))
    expect(response.status).toBe(422)
    expect(mocks.bootstrap).not.toHaveBeenCalled()
  })

  it("revokes current and all sessions without claiming provider JWT revocation", async () => {
    const current = await deleteCurrent(
      new Request("https://jnbk.sa/api/v1/mobile/session", { method: "DELETE" })
    )
    expect(await current.json()).toMatchObject({ data: { revoked: true } })
    const all = await deleteAll(
      new Request("https://jnbk.sa/api/v1/mobile/sessions", { method: "DELETE" })
    )
    expect(await all.json()).toMatchObject({
      data: { revoked: true, securityVersion: 2 },
    })
  })
})
