import { describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getAuthenticatedAccountApiContext: vi.fn(),
  accountApiContextFailureResponse: vi.fn(),
  createAuth0Client: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse: mocks.accountApiContextFailureResponse,
}))

vi.mock("@/lib/auth/auth0-client", () => ({
  createAuth0Client: mocks.createAuth0Client,
}))

import { GET } from "@/app/api/v1/security/csrf/route"
import { issueCsrfToken, deriveCsrfSessionBinding } from "@/lib/security/csrf"

describe("csrf issue route", () => {
  it("returns a session-bound token for authenticated callers", async () => {
    const secret = "c".repeat(32)
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue({
      ok: true,
      config: {
        runtime: { appEnv: "test", appOrigin: "http://localhost:3000" },
        auth0: { enabled: true },
        session: { secret },
        requestSecurity: {
          publicOrigin: "http://localhost:3000",
          allowedTargetOrigins: [],
          localDevelopmentOrigins: ["http://localhost:3000"],
          rateLimitKeyMaterial: secret,
          trustedProxy: { enabled: false, networkKeyMaterial: secret },
        },
      },
      repositoryContext: { requestId: "csrf-route-req" },
      webSessionRef: `wsr1_${"A".repeat(43)}`,
    })
    mocks.createAuth0Client.mockReturnValue({
      getSession: async () => ({
        user: { sub: "auth0|csrf-user" },
        internal: { sid: "sid-csrf-route", createdAt: 1_700_000_000 },
      }),
    })

    const response = await GET(
      new Request("http://localhost:3000/api/v1/security/csrf", {
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      })
    )

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("no-store")
    const json = (await response.json()) as {
      data: { csrfToken: string; headerName: string }
    }
    const binding = deriveCsrfSessionBinding(secret, `wsr1_${"A".repeat(43)}`)
    const issued = issueCsrfToken(secret, binding)
    expect(json.data.headerName).toBe("X-JNBK-CSRF")
    expect(json.data.csrfToken.split(".")).toHaveLength(4)
    expect(json.data.csrfToken).not.toEqual(issued.token)
  })

  it("rejects a mismatched forwarded host before issuing CSRF material", async () => {
    const secret = "c".repeat(32)
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue({
      ok: true,
      config: {
        runtime: { appEnv: "test", appOrigin: "http://localhost:3000" },
        session: { secret },
        requestSecurity: {
          publicOrigin: "http://localhost:3000",
          allowedTargetOrigins: [],
          localDevelopmentOrigins: ["http://localhost:3000"],
          trustedProxy: { enabled: false },
        },
      },
      repositoryContext: { requestId: "csrf-route-host-mismatch" },
      webSessionRef: `wsr1_${"A".repeat(43)}`,
    })

    const response = await GET(
      new Request("http://localhost:3000/api/v1/security/csrf", {
        headers: {
          host: "localhost:3000",
          "x-forwarded-host": "evil.example",
          origin: "http://localhost:3000",
        },
      })
    )

    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "ORIGIN_DENIED" },
    })
  })

  it("rejects a revoked durable session without issuing CSRF material", async () => {
    mocks.getAuthenticatedAccountApiContext.mockResolvedValue({
      ok: false,
      requestId: "csrf-revoked",
      code: "SESSION_REVOKED",
      message: "The session is no longer active.",
      status: 401,
    })
    mocks.accountApiContextFailureResponse.mockReturnValue(
      Response.json({ error: { code: "SESSION_REVOKED" } }, { status: 401 })
    )

    const response = await GET(
      new Request("http://localhost:3000/api/v1/security/csrf")
    )
    expect(response.status).toBe(401)
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "SESSION_REVOKED" },
    })
  })
})
