import { afterEach, describe, expect, it, vi } from "vitest"
import {
  createPendingOfferCommand,
  executeOfferCommand,
  readOfferHistory,
  readOffer,
} from "@/features/inbox/offers/offer-api-client"
vi.mock("@/lib/security/browser-csrf", () => ({
  getBrowserMutationCsrfHeader: vi.fn(async () => ({
    "X-JNBK-CSRF": "test-csrf",
  })),
}))
const id = "11111111-1111-4111-8111-111111111111"
const result = {
  offerId: id,
  revision: 1,
  version: 2,
  snapshotHash: `sha256:${"a".repeat(64)}`,
  checkoutSessionId: id,
  replayed: true,
}
const response = (status: number, payload: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
describe("managed offer browser requests", () => {
  it("serializes and retains one immutable command through a lost response", async () => {
    const body = { expectedVersion: 2, snapshotHash: result.snapshotHash }
    const command = createPendingOfferCommand(
      `/api/v1/service-offers/${id}/accept`,
      body
    )
    body.expectedVersion = 999
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("lost response"))
      .mockResolvedValueOnce(response(200, { data: result }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await executeOfferCommand(command)).toEqual({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
      uncertain: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(await executeOfferCommand(command)).toEqual({
      ok: true,
      value: result,
    })
    expect(Object.isFrozen(command)).toBe(true)
    const calls = fetchMock.mock.calls as [string, RequestInit][]
    expect(calls[0][1].body).toBe(calls[1][1].body)
    expect(JSON.parse(String(calls[1][1].body)).expectedVersion).toBe(2)
    expect(calls[0][1].headers).toEqual(calls[1][1].headers)
    expect(calls[1][1]).toMatchObject({
      credentials: "same-origin",
      cache: "no-store",
    })
  })
  it.each([
    [403, "AUTHORIZATION_DENIED"],
    [409, "VERSION_CONFLICT"],
    [429, "RATE_LIMITED"],
    [503, "FEATURE_UNAVAILABLE"],
  ])(
    "keeps definitive %s %s failures distinct from uncertainty",
    async (status, code) => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue(response(Number(status), { error: { code } }))
      vi.stubGlobal("fetch", fetchMock)
      expect(
        await executeOfferCommand(
          createPendingOfferCommand(`/api/v1/service-offers/${id}/accept`, {})
        )
      ).toEqual({ ok: false, code, uncertain: false })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    }
  )
  it("does not accept malformed or leaking success projections as confirmed", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          response(200, { data: { ...result, providerUserId: id } })
        )
    )
    expect(
      await executeOfferCommand(
        createPendingOfferCommand(`/api/v1/service-offers/${id}/accept`, {})
      )
    ).toEqual({ ok: false, code: "UNAVAILABLE", uncertain: true })
  })
  it("bounds reads and does not accept forged offer records", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(response(200, { data: { offerId: id } }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await readOffer(id)).toEqual({
      ok: false,
      code: "UNAVAILABLE",
      uncertain: false,
    })
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })
  it("encodes opaque cursors and rejects unsafe command destinations", async () => {
    const page = {
      items: [],
      canCreate: false,
      unavailableReason: "POLICY_UNAVAILABLE",
      nextCursor: null,
    }
    const fetchMock = vi.fn().mockResolvedValue(response(200, { data: page }))
    vi.stubGlobal("fetch", fetchMock)
    expect(await readOfferHistory(id, "a/b+?=x")).toEqual({
      ok: true,
      value: page,
    })
    expect(fetchMock.mock.calls[0][0]).toContain("cursor=a%2Fb%2B%3F%3Dx")
    for (const route of [
      "https://foreign.invalid",
      `/api/v1/service-offers/${id}/payment`,
      "/api/v1/messages",
    ])
      expect(() => createPendingOfferCommand(route, {})).toThrow()
  })
})
