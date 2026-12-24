import { randomUUID } from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({
  guard: vi.fn(),
  runtime: vi.fn(),
  mint: vi.fn(),
  validOrigin: vi.fn(),
  draining: vi.fn(),
}))
vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))
vi.mock("@/lib/realtime/runtime-port", () => ({
  getRealtimeRuntime: mocks.runtime,
}))
import { POST } from "@/app/api/v1/socket-ticket/route"
const auth = {
  principal: { userId: randomUUID() },
  webSession: { sessionId: randomUUID() },
  securityVersion: 1,
  config: { requestSecurity: { rateLimitKeyMaterial: "unit-only".repeat(8) } },
}
const limiter = { checkAndConsume: vi.fn() }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.runtime.mockReturnValue({
    isDraining: mocks.draining,
    mint: mocks.mint,
    validOrigin: mocks.validOrigin,
    allowedOrigins: ["https://jnbk.sa"],
    ticketLimiter: limiter,
  })
  mocks.draining.mockReturnValue(false)
  mocks.validOrigin.mockReturnValue(true)
  mocks.mint.mockResolvedValue("opaque-one-time-ticket")
  mocks.guard.mockResolvedValue({ ok: true, auth, body: {} })
})
const request = () =>
  new Request("https://jnbk.sa/api/v1/socket-ticket", {
    method: "POST",
    headers: { Origin: "https://jnbk.sa" },
    body: "{}",
  })
describe("socket ticket mint route", () => {
  it("uses the shared CSRF guard and explicit persistent limiter, with no-store and no idempotency prerequisite", async () => {
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toContain("no-store")
    expect((await response.json()).data).toEqual({
      ticket: "opaque-one-time-ticket",
      expiresInSeconds: 60,
    })
    const [, action, dependencies] = mocks.guard.mock.calls[0]
    expect(action.actionId).toBe("socket.ticket")
    expect(action.allowedTargetOrigins).toEqual(["https://jnbk.sa"])
    expect(action.deriveCredentialKey(auth)).toEqual(expect.any(String))
    expect(dependencies.rateLimitAdapter).toBe(limiter)
  })
  it.each([
    [403, "CSRF_DENIED"],
    [429, "RATE_LIMITED"],
    [503, "DEPENDENCY_UNAVAILABLE"],
  ])("guard denial %s issues no credential", async (status, code) => {
    mocks.guard.mockResolvedValue({
      ok: false,
      response: Response.json({ error: { code } }, { status }),
    })
    expect((await POST(request())).status).toBe(status)
    expect(mocks.mint).not.toHaveBeenCalled()
  })
  it("rejects bad origin before mint and draining before the guard", async () => {
    mocks.validOrigin.mockReturnValue(false)
    expect((await POST(request())).status).toBe(403)
    mocks.draining.mockReturnValue(true)
    expect((await POST(request())).status).toBe(503)
    expect(mocks.guard).not.toHaveBeenCalled()
  })
  it("distinguishes current authority denial from persistence outage without returning credentials", async () => {
    mocks.mint.mockRejectedValue(new Error("SOCKET_TICKET_INVALID"))
    expect((await POST(request())).status).toBe(401)
    mocks.mint.mockRejectedValue(new Error("private Mongo diagnostics"))
    const response = await POST(request())
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain("private Mongo")
  })
})
