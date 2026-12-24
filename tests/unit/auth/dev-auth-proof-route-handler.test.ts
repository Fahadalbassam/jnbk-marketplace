import { beforeEach, describe, expect, it, vi } from "vitest"

import { ConfigValidationError } from "@/lib/config/errors"

const mocks = vi.hoisted(() => ({
  resolveDevAuthProof: vi.fn(),
  isDevAuthProofEnabled: vi.fn(),
  loadConfig: vi.fn(),
  connectMongo: vi.fn(),
  createAuth0Client: vi.fn(),
}))

vi.mock("@/lib/auth/dev-auth-proof", () => ({
  isDevAuthProofEnabled: mocks.isDevAuthProofEnabled,
  resolveDevAuthProof: mocks.resolveDevAuthProof,
}))

vi.mock("@/lib/config", () => ({
  loadConfig: mocks.loadConfig,
}))

vi.mock("@/lib/db/client", () => ({
  connectMongo: mocks.connectMongo,
}))

vi.mock("@/lib/auth/auth0-client", () => ({
  createAuth0Client: mocks.createAuth0Client,
}))

import { GET } from "@/app/api/internal/dev/auth-proof/route"

const enabledAuth0 = {
  enabled: true,
  issuerBaseUrl: "https://tenant.auth0.com",
  connectionClaimNamespace: "https://jnbk.sa/claims/connection",
  allowedConnections: ["jnbk-test-db"],
}

function noStoreHeaders(response: Response) {
  expect(response.headers.get("Cache-Control")).toBe("no-store")
}

describe("GET /api/internal/dev/auth-proof", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isDevAuthProofEnabled.mockReturnValue(true)
    mocks.loadConfig.mockReturnValue({
      auth0: enabledAuth0,
      mongodb: { dbName: "jnbk_v2_dev" },
    })
    mocks.connectMongo.mockResolvedValue({
      db: () => ({}),
    })
    mocks.createAuth0Client.mockReturnValue({
      getSession: vi.fn(),
    })
  })

  it("returns 404 when the development proof gate is disabled", async () => {
    mocks.isDevAuthProofEnabled.mockReturnValue(false)

    const response = await GET()

    expect(response.status).toBe(404)
    noStoreHeaders(response)
  })

  it("returns 401 for an unauthenticated request", async () => {
    mocks.createAuth0Client.mockReturnValue({
      getSession: vi.fn().mockResolvedValue(null),
    })
    mocks.resolveDevAuthProof.mockResolvedValue({ status: "unauthorized" })

    const response = await GET()

    expect(response.status).toBe(401)
    noStoreHeaders(response)
    expect(await response.text()).toBe("")
  })

  it("returns 403 for a blocked principal", async () => {
    mocks.createAuth0Client.mockReturnValue({
      getSession: vi.fn().mockResolvedValue({ user: { sub: "auth0|user" } }),
    })
    mocks.resolveDevAuthProof.mockResolvedValue({ status: "forbidden" })

    const response = await GET()

    expect(response.status).toBe(403)
    noStoreHeaders(response)
  })

  it("returns 200 with the minimal approved DTO", async () => {
    mocks.createAuth0Client.mockReturnValue({
      getSession: vi.fn().mockResolvedValue({ user: { sub: "auth0|user" } }),
    })
    mocks.resolveDevAuthProof.mockResolvedValue({
      status: "ok",
      body: {
        authenticated: true,
        userId: "00000000-0000-4000-8000-000000000001",
        accountState: "enabled",
        onboardingState: "in_progress",
        locale: "ar",
        identityLinkId: "00000000-0000-4000-8000-000000000002",
        authenticatedAt: "2026-01-01T00:00:00.000Z",
      },
    })

    const response = await GET()
    const body = await response.json()

    expect(response.status).toBe(200)
    noStoreHeaders(response)
    expect(body).toEqual({
      authenticated: true,
      userId: "00000000-0000-4000-8000-000000000001",
      accountState: "enabled",
      onboardingState: "in_progress",
      locale: "ar",
      identityLinkId: "00000000-0000-4000-8000-000000000002",
      authenticatedAt: "2026-01-01T00:00:00.000Z",
    })
    expect(body).not.toHaveProperty("email")
    expect(body).not.toHaveProperty("claims")
  })

  it("returns sanitized 500 on unexpected configuration failures", async () => {
    mocks.createAuth0Client.mockReturnValue({
      getSession: vi.fn().mockResolvedValue({ user: { sub: "auth0|user" } }),
    })
    mocks.loadConfig.mockImplementation(() => {
      throw new ConfigValidationError(
        "Configuration validation failed for: AUTH0_SECRET=<redacted>"
      )
    })

    const response = await GET()

    expect(response.status).toBe(500)
    noStoreHeaders(response)
    expect(await response.text()).toBe("")
  })
})
