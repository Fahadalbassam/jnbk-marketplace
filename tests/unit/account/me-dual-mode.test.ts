import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  web: vi.fn(),
  mobileGuard: vi.fn(),
  profileFindByOwner: vi.fn(),
  profileCreate: vi.fn(),
  profileUpdateByOwner: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", async () => {
  const { apiV1Error } = await import("@/lib/contracts/api-v1-response")
  return {
    getAuthenticatedAccountApiContext: mocks.web,
    accountApiContextFailureResponse: (failure: {
      requestId?: string
      status: number
    }) =>
      apiV1Error(
        failure.requestId ?? "request-web-failure",
        "AUTHENTICATION_REQUIRED",
        "Authentication is required.",
        failure.status
      ),
    accountApiDependencyUnavailableResponse: (requestId: string) =>
      apiV1Error(
        requestId,
        "DEPENDENCY_UNAVAILABLE",
        "A required service is temporarily unavailable.",
        503
      ),
  }
})

vi.mock("@/lib/api/v1/api-mobile-request-guard", () => ({
  runMobileBearerRequestGuard: mocks.mobileGuard,
}))

import { GET } from "@/app/api/v1/me/route"

function success(mode: "web" | "mobile", securityVersion: number) {
  const value = {
    ok: true as const,
    requestId: `request-${mode}`,
    principal: {
      userId: "00000000-0000-4000-8000-000000000611",
      locale: "en",
      accountState: "enabled",
      providerSubject: "auth0|must-never-be-returned",
    },
    securityVersion,
    repositoryContext: { requestId: `request-${mode}` },
    repositories: {
      profiles: {
        findByOwner: mocks.profileFindByOwner,
        createProfile: mocks.profileCreate,
        updateByOwner: mocks.profileUpdateByOwner,
      },
    },
  }
  return mode === "mobile"
    ? { ok: true as const, auth: { ...value, deviceSession: {} } }
    : value
}

describe("GET /api/v1/me dual mode", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.profileFindByOwner.mockResolvedValue({
      ok: true,
      value: {
        displayName: "Stored Account Name",
        version: 3,
      },
    })
    mocks.web.mockResolvedValue(success("web", 4))
    mocks.mobileGuard.mockResolvedValue(success("mobile", 7))
  })

  it("preserves web-cookie mode when Authorization is absent", async () => {
    const response = await GET(
      new Request("https://jnbk.sa/api/v1/me", {
        headers: { cookie: "session=x" },
      })
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data).toMatchObject({
      displayName: "Stored Account Name",
      profileVersion: 3,
      securityVersion: 4,
    })
    expect(JSON.stringify(body)).not.toContain("auth0|must-never-be-returned")
    expect(mocks.web).toHaveBeenCalledOnce()
    expect(mocks.mobileGuard).not.toHaveBeenCalled()
    expect(mocks.profileCreate).not.toHaveBeenCalled()
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("rejects a revoked durable web session", async () => {
    mocks.web.mockResolvedValue({
      ok: false,
      code: "SESSION_REVOKED",
      status: 401,
    })
    const response = await GET(
      new Request("https://jnbk.sa/api/v1/me", {
        headers: { cookie: "__session=copied" },
      })
    )
    expect(response.status).toBe(401)
    expect(mocks.mobileGuard).not.toHaveBeenCalled()
  })

  it("selects mobile mode whenever Authorization is present", async () => {
    const response = await GET(
      new Request("https://jnbk.sa/api/v1/me", {
        headers: { authorization: "Bearer token", cookie: "session=x" },
      })
    )
    const body = await response.json()
    expect(body.data).toMatchObject({
      displayName: "Stored Account Name",
      profileVersion: 3,
      securityVersion: 7,
    })
    expect(JSON.stringify(body)).not.toContain("auth0|must-never-be-returned")
    expect(Object.keys(body.data).sort()).toEqual(
      [
        "accountState",
        "avatarUrl",
        "capabilityHints",
        "displayName",
        "locale",
        "profileVersion",
        "securityVersion",
        "userId",
      ].sort()
    )
    expect(mocks.web).not.toHaveBeenCalled()
    expect(mocks.profileCreate).not.toHaveBeenCalled()
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })

  it("never falls back to a valid web cookie after mobile failure", async () => {
    mocks.mobileGuard.mockResolvedValue({
      ok: false,
      response: Response.json(
        { error: { code: "AUTHENTICATION_INVALID" } },
        { status: 401 }
      ),
    })
    const response = await GET(
      new Request("https://jnbk.sa/api/v1/me", {
        headers: { authorization: "malformed", cookie: "session=valid" },
      })
    )
    expect(response.status).toBe(401)
    expect(mocks.web).not.toHaveBeenCalled()
  })

  it("returns a safe dependency error when the web profile is missing", async () => {
    mocks.profileFindByOwner.mockResolvedValueOnce({ ok: true, value: null })

    const response = await GET(
      new Request("https://jnbk.sa/api/v1/me", {
        headers: { cookie: "session=valid" },
      })
    )
    const body = await response.json()

    expect(response.status).toBe(503)
    expect(body).toMatchObject({
      error: {
        code: "DEPENDENCY_UNAVAILABLE",
        message: "A required service is temporarily unavailable.",
        requestId: "request-web",
      },
      meta: { apiVersion: "v1", requestId: "request-web" },
    })
    expect(body.meta.serverTime).toEqual(expect.any(String))
    expect(body).not.toHaveProperty("data")
    expect(JSON.stringify(body)).not.toMatch(/Member|profileVersion/)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(mocks.web).toHaveBeenCalledOnce()
    expect(mocks.mobileGuard).not.toHaveBeenCalled()
    expect(mocks.profileCreate).not.toHaveBeenCalled()
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })

  it("returns a safe dependency error without web fallback when the mobile profile is missing", async () => {
    mocks.profileFindByOwner.mockResolvedValueOnce({ ok: true, value: null })

    const response = await GET(
      new Request("https://jnbk.sa/api/v1/me", {
        headers: { authorization: "Bearer token", cookie: "session=valid" },
      })
    )
    const body = await response.json()

    expect(response.status).toBe(503)
    expect(body).toMatchObject({
      error: {
        code: "DEPENDENCY_UNAVAILABLE",
        message: "A required service is temporarily unavailable.",
        requestId: "request-mobile",
      },
      meta: { apiVersion: "v1", requestId: "request-mobile" },
    })
    expect(body.meta.serverTime).toEqual(expect.any(String))
    expect(body).not.toHaveProperty("data")
    expect(JSON.stringify(body)).not.toMatch(/Member|profileVersion/)
    expect(response.headers.get("cache-control")).toBe("no-store")
    expect(mocks.web).not.toHaveBeenCalled()
    expect(mocks.mobileGuard).toHaveBeenCalledOnce()
    expect(mocks.profileCreate).not.toHaveBeenCalled()
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })
})
