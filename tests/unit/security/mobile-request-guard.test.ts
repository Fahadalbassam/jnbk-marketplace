import { beforeEach, describe, expect, it, vi } from "vitest"

const contextMocks = vi.hoisted(() => ({
  bearer: vi.fn(),
  protected: vi.fn(),
}))

vi.mock("@/lib/api/v1/mobile-route-context", async (importOriginal) => {
  const original = await importOriginal<
    typeof import("@/lib/api/v1/mobile-route-context")
  >()
  return {
    ...original,
    getMobileBearerPrincipalContext: contextMocks.bearer,
    getMobileProtectedRouteContext: contextMocks.protected,
  }
})

import { runMobileBearerRequestGuard } from "@/lib/api/v1/api-mobile-request-guard"
import type { AppConfig } from "@/lib/config/schema"
import { MOBILE_SESSION_BOOTSTRAP_POLICIES } from "@/lib/security/rate-limit/policies"
import { parseInternalUserId } from "@/lib/db/object-id"

const config = {
  runtime: {
    appEnv: "test",
    appOrigin: "http://localhost:3000",
  },
  requestSecurity: {
    publicOrigin: "http://localhost:3000",
    allowedTargetOrigins: [],
    localDevelopmentOrigins: ["http://localhost:3000"],
    trustedProxy: { enabled: false },
    rateLimitKeyMaterial: "test-key",
    rateLimitEnforce: false,
  },
  idempotency: { fingerprintKey: "i".repeat(32) },
} as unknown as AppConfig

const auth = {
  ok: true as const,
  requestId: "request-mobile-guard",
  config,
  repositories: {},
  repositoryContext: {
    requestId: "request-mobile-guard",
    correlationId: "correlation",
    actorUserId: parseInternalUserId("00000000-0000-4000-8000-000000000511"),
    securityVersion: 1,
  },
  principal: {
    userId: parseInternalUserId("00000000-0000-4000-8000-000000000511"),
    accountState: "enabled" as const,
    onboardingState: "completed" as const,
    locale: "en",
    identityLinkId: "link",
    authenticatedAt: new Date(),
  },
  securityVersion: 1,
  token: { identity: {}, scopes: new Set(["read:self"]) },
}

const allowed = {
  checkAndConsume: vi.fn(async () => ({
    outcome: "allowed" as const,
    policyVersion: "v1",
  })),
}

function request(headers: HeadersInit = {}) {
  return new Request("http://localhost:3000/api/v1/mobile/session", {
    method: "POST",
    headers: {
      host: "localhost:3000",
      authorization: "Bearer opaque",
      "content-type": "application/json",
      "idempotency-key": "abcdefghijklmnop",
      ...headers,
    },
    body: JSON.stringify({ installationId: "value" }),
  })
}

describe("mobile request guard", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    contextMocks.bearer.mockResolvedValue(auth)
    contextMocks.protected.mockResolvedValue({
      ...auth,
      deviceSession: { deviceSessionId: "session" },
    })
  })

  it("requires neither browser Origin nor CSRF and ignores spoofed Origin as trust", async () => {
    for (const origin of [undefined, "https://evil.example"]) {
      const result = await runMobileBearerRequestGuard(
        request(origin ? { origin } : {}),
        {
          actionId: "mobile.session.bootstrap",
          bootstrap: true,
          parseJson: true,
          requireIdempotency: true,
          ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES,
        },
        { rateLimitAdapter: allowed, loadConfig: () => config }
      )
      expect(result.ok).toBe(true)
    }
  })

  it("fails closed on host confusion and accepts equivalent forwarded host", async () => {
    const invalidHost = await runMobileBearerRequestGuard(
      request({ host: "evil.example" }),
      {
        actionId: "mobile.session.bootstrap",
        bootstrap: true,
        ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES,
      },
      { rateLimitAdapter: allowed, loadConfig: () => config }
    )
    expect(invalidHost.ok ? 200 : invalidHost.response.status).toBe(403)

    const forwarded = await runMobileBearerRequestGuard(
      request({ "x-forwarded-host": "localhost:3000" }),
      {
        actionId: "mobile.session.bootstrap",
        bootstrap: true,
        ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES,
      },
      { rateLimitAdapter: allowed, loadConfig: () => config }
    )
    expect(forwarded.ok).toBe(true)

    const mismatchedForwarded = await runMobileBearerRequestGuard(
      request({ "x-forwarded-host": "evil.example" }),
      {
        actionId: "mobile.session.bootstrap",
        bootstrap: true,
        ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES,
      },
      { rateLimitAdapter: allowed, loadConfig: () => config }
    )
    expect(
      mismatchedForwarded.ok ? 200 : mismatchedForwarded.response.status
    ).toBe(403)
  })

  it("fails closed on limiter initialization, runtime failure, and denial", async () => {
    const action = {
      actionId: "mobile.session.bootstrap",
      bootstrap: true,
      ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES,
    } as const
    const initialization = await runMobileBearerRequestGuard(
      request(),
      action,
      {
        loadConfig: () => config,
        createRateLimitAdapter: async () => { throw new Error("unavailable") },
      }
    )
    expect(initialization.ok ? 200 : initialization.response.status).toBe(503)

    const runtime = await runMobileBearerRequestGuard(request(), action, {
      loadConfig: () => config,
      rateLimitAdapter: { checkAndConsume: async () => { throw new Error("unavailable") } },
    })
    expect(runtime.ok ? 200 : runtime.response.status).toBe(503)

    const limited = await runMobileBearerRequestGuard(request(), action, {
      loadConfig: () => config,
      rateLimitAdapter: {
        checkAndConsume: async () => ({
          outcome: "limited",
          retryAfterSeconds: 9,
          policyVersion: "v1",
        }),
      },
    })
    expect(limited.ok ? 200 : limited.response.status).toBe(429)
  })

  it("uses the shared strict JSON parser", async () => {
    const malformed = new Request("http://localhost:3000/api/v1/mobile/session", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        authorization: "Bearer opaque",
        "content-type": "application/json",
      },
      body: '{"a":1,"a":2}',
    })
    const result = await runMobileBearerRequestGuard(
      malformed,
      {
        actionId: "mobile.session.bootstrap",
        bootstrap: true,
        parseJson: true,
        ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES,
      },
      { rateLimitAdapter: allowed, loadConfig: () => config }
    )
    expect(result.ok ? 200 : result.response.status).toBe(400)
  })

  it("never touches a session before host and rate admission", async () => {
    const touchLastSeen = vi.fn()
    contextMocks.protected.mockResolvedValue({
      ...auth,
      repositories: { mobileDeviceSessions: { touchLastSeen } },
      deviceSession: { status: "active" },
    })
    const invalidHost = await runMobileBearerRequestGuard(
      request({ host: "evil.example" }),
      { actionId: "mobile.me.read", ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES },
      { rateLimitAdapter: allowed, loadConfig: () => config }
    )
    expect(invalidHost.ok).toBe(false)
    expect(contextMocks.protected).not.toHaveBeenCalled()
    expect(touchLastSeen).not.toHaveBeenCalled()

    const limited = await runMobileBearerRequestGuard(
      request(),
      { actionId: "mobile.me.read", ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES },
      {
        loadConfig: () => config,
        rateLimitAdapter: {
          checkAndConsume: async () => ({
            outcome: "limited",
            retryAfterSeconds: 1,
            policyVersion: "v1",
          }),
        },
      }
    )
    expect(limited.ok).toBe(false)
    expect(touchLastSeen).not.toHaveBeenCalled()
  })

  it("does not log sensitive sentinel values on dependency failure", async () => {
    const sentinel = "SENTINEL_TOKEN_CLAIM_DEVICE_JWKS"
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined)
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const response = await runMobileBearerRequestGuard(
      request({ authorization: `Bearer ${sentinel}` }),
      {
        actionId: "mobile.session.bootstrap",
        bootstrap: true,
        ratePolicies: MOBILE_SESSION_BOOTSTRAP_POLICIES,
      },
      {
        loadConfig: () => config,
        createRateLimitAdapter: async () => { throw new Error(sentinel) },
      }
    )
    expect(response.ok).toBe(false)
    const serialized = response.ok ? "" : await response.response.text()
    expect(serialized).not.toContain(sentinel)
    expect(JSON.stringify(info.mock.calls)).not.toContain(sentinel)
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(sentinel)
    info.mockRestore()
    errorLog.mockRestore()
  })
})
