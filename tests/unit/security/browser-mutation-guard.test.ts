import type { SessionData } from "@auth0/nextjs-auth0/types"
import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import type { AccountApiContextDependencies } from "@/lib/api/v1/account-route-context"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { AppConfig } from "@/lib/config/schema"
import {
  CSRF_HEADER_NAME,
  issueCsrfToken,
  deriveCsrfSessionBinding,
} from "@/lib/security/csrf"
import { MemoryRateLimitAdapter } from "@/lib/security/rate-limit"
import type {
  RateLimitCheckInput,
  RateLimitDecision,
} from "@/lib/security/rate-limit"
import { STEP_UP_START_POLICIES } from "@/lib/security/rate-limit/policies"
import {
  createStepUpSettlementBeneficiaryWriteStartHandler,
  deriveStepUpStartCredentialKey,
  STEP_UP_START_JSON_LIMITS,
} from "@/lib/api/v1/account-step-up-start-route"
import { parseInternalUserId } from "@/lib/db/object-id"

const secret = "a".repeat(32)
const webSessionRef = `wsr1_${"A".repeat(43)}`

const config = {
  runtime: {
    nodeEnv: "test",
    appEnv: "test",
    deploymentEnv: "test",
    appOrigin: "http://localhost:3000",
    publicAppUrl: "http://localhost:3000",
    appVersion: "test",
    port: 3000,
  },
  mongodb: {
    uri: "mongodb://localhost",
    dbName: "jnbk_v2_test",
    ipFamily: "auto",
  },
  auth0: {
    enabled: true,
    domain: "tenant.auth0.test",
    issuerBaseUrl: "https://tenant.auth0.test",
    clientId: "client",
    clientSecret: "client-value",
    appBaseUrl: "http://localhost:3000",
    audience: "https://api.jnbk.test",
    secret,
    mobileClientId: "mobile",
    tokenClockToleranceSeconds: 60,
    loginEnabled: true,
    mobileApiEnabled: false,
    connectionClaimNamespace: "https://jnbk.test/claims/connection",
    allowedConnections: ["Username-Password-Authentication"],
  },
  session: {
    secret,
    cookieName: "__Host-jnbk.session",
    idleSeconds: 1800,
    absoluteSeconds: 86400,
  },
  idempotency: {},
  turnstile: {
    mode: "disabled_local",
    siteKey: "",
    secretKey: "",
    allowedHostnames: ["localhost"],
    verificationEnabled: false,
  },
  resend: { enabled: false },
  authentica: { enabled: false },
  r2: { enabled: false },
  cloudmersive: { enabled: false },
  socket: {
    path: "/socket.io",
    allowedOrigins: ["http://localhost:3000"],
    ticketIssuer: "jnbk",
    ticketAudience: "jnbk.socket.v1",
    ticketSecret: "b".repeat(32),
    ticketTtlSeconds: 60,
    recoveryMaxMs: 120000,
  },
  zoom: { enabled: false },
  neoleap: { enabled: false },
  requestSecurity: {
    rateLimitEnforce: false,
    rateLimitKeyMaterial: secret,
    publicOrigin: "http://localhost:3000",
    allowedTargetOrigins: [],
    localDevelopmentOrigins: ["http://localhost:3000"],
    trustedProxy: { enabled: false, networkKeyMaterial: secret },
  },
} as unknown as AppConfig

const session = {
  user: { sub: "auth0|guard-user" },
  tokenSet: {},
  internal: { sid: "sid-guard-session", createdAt: 1_700_000_000 },
} as SessionData

const principal: JnbkPrincipal = {
  userId: parseInternalUserId("00000000-0000-4000-8000-000000000999"),
  accountState: "enabled",
  onboardingState: "completed",
  locale: "en",
  identityLinkId: "identity-link",
  authenticatedAt: new Date("2026-07-30T00:00:00.000Z"),
}

function authDeps(): AccountApiContextDependencies {
  return {
    loadConfig: () => config,
    getSession: async () => session,
    getDatabase: async () => ({}) as Db,
    createRepositories: vi.fn(
      () =>
        ({
          identityLinks: {},
          users: {},
        }) as unknown as import("@/lib/api/v1/account-route-context").AccountApiRepositories
    ),
    getTrustedIdentity: async () => ({
      issuer: "https://tenant.auth0.test",
      subject: "auth0|guard-user",
      connection: "Username-Password-Authentication",
      authenticatedAt: new Date("2026-07-30T00:00:00.000Z"),
    }),
    resolvePrincipal: vi.fn(async () => ({
      ok: true as const,
      principal,
      identity: {
        issuer: "https://tenant.auth0.test",
        subject: "auth0|guard-user",
        connection: "Username-Password-Authentication",
      },
      securityVersion: 1,
    })),
    validateWebSession: vi.fn(
      async () =>
        ({
          ok: true as const,
          principal,
          securityVersion: 1,
          webSessionRef,
          session: { sessionId: "guard-web-session" },
        }) as never
    ),
  }
}

function validHeaders(csrfToken: string): HeadersInit {
  return {
    host: "localhost:3000",
    origin: "http://localhost:3000",
    "content-type": "application/json",
    [CSRF_HEADER_NAME]: csrfToken,
  }
}

describe("browser mutation guard", () => {
  it("rejects a revoked durable session before browser mutation checks", async () => {
    const result = await runBrowserCookieMutationGuard(
      new Request("http://localhost:3000/api/v1/account/profile", {
        method: "PATCH",
      }),
      { actionId: "account.profile.patch" },
      {
        auth: {
          ...authDeps(),
          validateWebSession: vi.fn(async () => ({
            ok: false as const,
            code: "SESSION_REVOKED" as const,
          })),
        },
        rateLimitAdapter: new MemoryRateLimitAdapter(),
      },
      "req-revoked"
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(401)
      await expect(result.response.json()).resolves.toMatchObject({
        error: { code: "SESSION_REVOKED" },
      })
    }
  })

  it("accepts a fully guarded mutation", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: validHeaders(csrf.token),
        body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.profile.patch" },
      {
        auth: authDeps(),
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        getSession: async () => session,
      },
      "req-guard-ok"
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.body).toEqual({ displayName: "Safe", expectedVersion: 1 })
      expect(result.auth.principal.userId).toEqual(principal.userId)
    }
  })

  it("rejects a mismatched forwarded host before mutation", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: {
          ...Object.fromEntries(
            new Headers(validHeaders(csrf.token)).entries()
          ),
          "x-forwarded-host": "evil.example",
        },
        body: JSON.stringify({ displayName: "Blocked", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.profile.patch" },
      {
        auth: authDeps(),
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        getSession: async () => session,
      },
      "req-forwarded-host-mismatch"
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(403)
    }
  })

  it.each(["account.profile.patch", "account.notification-preferences.patch"])(
    "keeps strict JSON enabled by default for %s",
    async (actionId) => {
      const binding = deriveCsrfSessionBinding(secret, webSessionRef)
      const csrf = issueCsrfToken(secret, binding)
      const request = new Request(
        "http://localhost:3000/api/v1/account/profile",
        {
          method: "PATCH",
          headers: {
            host: "localhost:3000",
            origin: "http://localhost:3000",
            [CSRF_HEADER_NAME]: csrf.token,
          },
          body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
        }
      )

      const result = await runBrowserCookieMutationGuard(
        request,
        { actionId },
        {
          auth: authDeps(),
          rateLimitAdapter: new MemoryRateLimitAdapter(),
          getSession: async () => session,
        }
      )

      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.response.status).toBe(415)
        await expect(result.response.json()).resolves.toMatchObject({
          error: { code: "CONTENT_TYPE_UNSUPPORTED" },
        })
      }
    }
  )

  it("guards a bodyless DELETE without requiring content type or consuming its body", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const dependencies = authDeps()
    const getSession = vi.fn(async () => session)
    const checkAndConsume = vi.fn(async () =>
      Object.freeze({ outcome: "allowed" as const, policyVersion: "v1" })
    )
    const request = new Request(
      "http://localhost:3000/api/v1/account/addresses/address-id",
      {
        method: "DELETE",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          [CSRF_HEADER_NAME]: csrf.token,
        },
        body: "body-must-remain-unread",
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.address.delete", parseJson: false },
      {
        auth: dependencies,
        rateLimitAdapter: { checkAndConsume },
        getSession,
      }
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.body).toBeNull()
      expect(result.metadata.actionId).toBe("account.address.delete")
    }
    expect(request.bodyUsed).toBe(false)
    expect(dependencies.resolvePrincipal).toHaveBeenCalledTimes(1)
    expect(getSession).not.toHaveBeenCalled()
    expect(checkAndConsume).toHaveBeenCalledTimes(1)
  })

  it("keeps origin, csrf, and rate enforcement when JSON parsing is disabled", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)

    const crossSite = await runBrowserCookieMutationGuard(
      new Request("http://localhost:3000/api/v1/account/addresses/address-id", {
        method: "DELETE",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "sec-fetch-site": "cross-site",
          [CSRF_HEADER_NAME]: csrf.token,
        },
      }),
      { actionId: "account.address.delete", parseJson: false },
      {
        auth: authDeps(),
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        getSession: async () => session,
      }
    )
    expect(crossSite.ok).toBe(false)
    if (!crossSite.ok) expect(crossSite.response.status).toBe(403)

    const missingCsrf = await runBrowserCookieMutationGuard(
      new Request("http://localhost:3000/api/v1/account/addresses/address-id", {
        method: "DELETE",
        headers: { host: "localhost:3000", origin: "http://localhost:3000" },
      }),
      { actionId: "account.address.delete", parseJson: false },
      {
        auth: authDeps(),
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        getSession: async () => session,
      }
    )
    expect(missingCsrf.ok).toBe(false)
    if (!missingCsrf.ok) expect(missingCsrf.response.status).toBe(403)

    const limited = await runBrowserCookieMutationGuard(
      new Request("http://localhost:3000/api/v1/account/addresses/address-id", {
        method: "DELETE",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          [CSRF_HEADER_NAME]: csrf.token,
        },
      }),
      { actionId: "account.address.delete", parseJson: false },
      {
        auth: authDeps(),
        rateLimitAdapter: {
          checkAndConsume: async () => ({
            outcome: "limited" as const,
            policyVersion: "v1",
            retryAfterSeconds: 60,
          }),
        },
        getSession: async () => session,
      }
    )
    expect(limited.ok).toBe(false)
    if (!limited.ok) expect(limited.response.status).toBe(429)
  })

  it("maps a durable-session authority exception to a sanitized 503 before rate or JSON", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const checkAndConsume = vi.fn()
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: validHeaders(csrf.token),
        body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.profile.patch" },
      {
        auth: {
          ...authDeps(),
          validateWebSession: vi.fn(async () => {
            throw new Error("private session repository detail")
          }),
        },
        rateLimitAdapter: { checkAndConsume },
      },
      "req-session-outage"
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(503)
      const text = await result.response.text()
      expect(text).toContain("DEPENDENCY_UNAVAILABLE")
      expect(text).not.toMatch(/repository detail/i)
    }
    expect(checkAndConsume).not.toHaveBeenCalled()
    expect(request.bodyUsed).toBe(false)
  })

  it("rejects cross-site fetch metadata", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: {
          ...Object.fromEntries(
            new Headers(validHeaders(csrf.token)).entries()
          ),
          "sec-fetch-site": "cross-site",
        },
        body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.profile.patch" },
      {
        auth: authDeps(),
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        getSession: async () => session,
      }
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(403)
    }
  })

  it("rejects missing csrf token", async () => {
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.profile.patch" },
      {
        auth: authDeps(),
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        getSession: async () => session,
      }
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(403)
    }
  })

  it("does not pass a synthetic target key when rateLimitTargetKey is absent", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const recorded: RateLimitCheckInput[] = []
    const recordingAdapter = {
      async checkAndConsume(
        input: RateLimitCheckInput
      ): Promise<RateLimitDecision> {
        recorded.push(input)
        return Object.freeze({ outcome: "allowed", policyVersion: "v1" })
      },
    }
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: validHeaders(csrf.token),
        body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.profile.patch" },
      {
        auth: authDeps(),
        rateLimitAdapter: recordingAdapter,
        getSession: async () => session,
      }
    )

    expect(result.ok).toBe(true)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]?.targetKey).toBeUndefined()
  })

  it("passes a server-derived target key when rateLimitTargetKey is supplied", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const recorded: RateLimitCheckInput[] = []
    const recordingAdapter = {
      async checkAndConsume(
        input: RateLimitCheckInput
      ): Promise<RateLimitDecision> {
        recorded.push(input)
        return Object.freeze({ outcome: "allowed", policyVersion: "v1" })
      },
    }
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: validHeaders(csrf.token),
        body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      {
        actionId: "account.profile.patch",
        rateLimitTargetKey: "profile:user-999",
      },
      {
        auth: authDeps(),
        rateLimitAdapter: recordingAdapter,
        getSession: async () => session,
      }
    )

    expect(result.ok).toBe(true)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]?.targetKey).toBeDefined()
    expect(recorded[0]?.targetKey).not.toContain("account.profile.patch")
  })

  it("rejects method override headers", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: {
          ...Object.fromEntries(
            new Headers(validHeaders(csrf.token)).entries()
          ),
          "x-http-method-override": "DELETE",
        },
        body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.profile.patch" },
      {
        auth: authDeps(),
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        getSession: async () => session,
      }
    )

    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(400)
    }
  })

  it("keeps default callers working when optional credential and policy hooks are unused", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const request = new Request(
      "http://localhost:3000/api/v1/account/profile",
      {
        method: "PATCH",
        headers: validHeaders(csrf.token),
        body: JSON.stringify({ displayName: "Safe", expectedVersion: 1 }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      { actionId: "account.profile.patch" },
      {
        auth: authDeps(),
        rateLimitAdapter: new MemoryRateLimitAdapter(),
        getSession: async () => session,
      },
      "req-default-caller"
    )

    expect(result.ok).toBe(true)
  })

  it("accepts deriveCredentialKey and additional policies for step-up start actions", async () => {
    const binding = deriveCsrfSessionBinding(secret, webSessionRef)
    const csrf = issueCsrfToken(secret, binding)
    const recorded: RateLimitCheckInput[] = []
    const recordingAdapter = {
      async checkAndConsume(
        input: RateLimitCheckInput
      ): Promise<RateLimitDecision> {
        recorded.push(input)
        return Object.freeze({ outcome: "allowed", policyVersion: "v1" })
      },
    }
    const request = new Request(
      "http://localhost:3000/api/v1/security/step-up/settlement-beneficiary-write/start",
      {
        method: "POST",
        headers: validHeaders(csrf.token),
        body: JSON.stringify({ returnTo: "/en/dashboard/settings/settlement" }),
      }
    )

    const result = await runBrowserCookieMutationGuard(
      request,
      {
        actionId: "security.step-up.settlement-beneficiary-write.start",
        deriveCredentialKey: deriveStepUpStartCredentialKey,
        additionalRateLimitPolicies: STEP_UP_START_POLICIES,
        jsonLimits: STEP_UP_START_JSON_LIMITS,
      },
      {
        auth: authDeps(),
        rateLimitAdapter: recordingAdapter,
        getSession: async () => session,
      }
    )

    expect(result.ok).toBe(true)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]?.credentialKey).toBeDefined()
    expect(createStepUpSettlementBeneficiaryWriteStartHandler).toBeDefined()
  })
})
