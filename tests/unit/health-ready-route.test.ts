import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  evaluateReadiness: vi.fn(),
}))

vi.mock("@/lib/server/readiness", () => ({
  evaluateReadiness: mocks.evaluateReadiness,
}))

import { GET } from "@/app/health/ready/route"
import { assertHealthProjectionSafe } from "@/lib/server/health-contract"

describe("/health/ready route handler", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("returns 200 with no-store when readiness succeeds", async () => {
    mocks.evaluateReadiness.mockResolvedValue({ ready: true })
    const response = await GET()
    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const body = await response.json()
    expect(body).toEqual({ status: "ready" })
  })

  it("returns 503 with no-store when readiness fails", async () => {
    mocks.evaluateReadiness.mockResolvedValue({
      ready: false,
      reason: "mongodb_unavailable",
    })
    const response = await GET()
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const body = await response.json()
    expect(body).toEqual({ status: "not_ready" })
  })

  it("returns 503 with no-store on config failure", async () => {
    mocks.evaluateReadiness.mockResolvedValue({
      ready: false,
      reason: "config_invalid",
    })
    const response = await GET()
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("returns 503 with no-store when realtime owner is absent", async () => {
    mocks.evaluateReadiness.mockResolvedValue({
      ready: false,
      reason: "realtime_unavailable",
    })
    const response = await GET()
    expect(response.status).toBe(503)
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("response body contains no sensitive fields on 200", async () => {
    mocks.evaluateReadiness.mockResolvedValue({ ready: true })
    const body = await (await GET()).json()
    assertHealthProjectionSafe(body)
    expect(JSON.stringify(body)).not.toMatch(
      /mongodb|secret|password|auth0|token|host|stack|trace|index|provider/i
    )
  })

  it("response body contains no sensitive fields on 503", async () => {
    mocks.evaluateReadiness.mockResolvedValue({
      ready: false,
      reason: "mongodb_unavailable",
    })
    const body = await (await GET()).json()
    assertHealthProjectionSafe(body)
  })
})
