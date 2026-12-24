import type { SessionData } from "@auth0/nextjs-auth0/types"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type {
  RateLimitAdapter,
  RateLimitDecision,
} from "@/lib/security/rate-limit"

const mocks = vi.hoisted(() => ({
  getAuthenticatedAccountApiContext: vi.fn(),
  createProductionRateLimitAdapter: vi.fn(),
  getSession: vi.fn(),
  profileFindByOwner: vi.fn(),
  profileUpdateByOwner: vi.fn(),
  notificationFindByOwner: vi.fn(),
  notificationCreateDefaults: vi.fn(),
  notificationUpdateByOwner: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse: (failure: {
    requestId: string
    code: string
    message: string
    status: number
  }) =>
    Response.json(
      {
        error: {
          code: failure.code,
          message: failure.message,
          requestId: failure.requestId,
        },
      },
      { status: failure.status }
    ),
  accountApiDependencyUnavailableResponse: (requestId: string) =>
    Response.json(
      {
        error: {
          code: "DEPENDENCY_UNAVAILABLE",
          message: "A required service is temporarily unavailable.",
          requestId,
        },
      },
      { status: 503 }
    ),
  accountApiInternalErrorResponse: (requestId: string) =>
    Response.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "The request could not be completed.",
          requestId,
        },
      },
      { status: 500 }
    ),
}))

vi.mock("@/lib/auth/auth0-client", () => ({
  createAuth0Client: () => ({ getSession: mocks.getSession }),
}))

vi.mock("@/lib/security/rate-limit", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/security/rate-limit")>()
  return {
    ...actual,
    createProductionRateLimitAdapter: mocks.createProductionRateLimitAdapter,
  }
})

import {
  GET as notificationGet,
  PATCH as notificationPatch,
} from "@/app/api/v1/account/notification-preferences/route"
import {
  GET as profileGet,
  PATCH as profilePatch,
} from "@/app/api/v1/account/profile/route"
import type { AppConfig } from "@/lib/config/schema"
import {
  CSRF_HEADER_NAME,
  deriveCsrfSessionBinding,
  issueCsrfToken,
} from "@/lib/security/csrf"

const secret = "s".repeat(32)
const routeUserId = "00000000-0000-4000-8000-000000000777"
const otherUserId = "00000000-0000-4000-8000-000000000888"
const fixtureDate = new Date("2026-08-12T08:00:00.000Z")
const requestId = "request-account-guard"
const webSessionRef = `wsr1_${"G".repeat(43)}`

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
  auth0: {
    enabled: true,
    domain: "tenant.auth0.test",
    issuerBaseUrl: "https://tenant.auth0.test",
    clientId: "client",
    clientSecret: "client-secret",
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
  user: { sub: "auth0|guarded-account-user" },
  tokenSet: {},
  internal: { sid: "sid-guarded-account", createdAt: 1_700_000_000 },
} as SessionData

const profileFixture = {
  _id: "profile-id",
  userId: routeUserId,
  displayName: "Guarded User",
  bio: "",
  avatarUploadId: null,
  locale: "en",
  state: "active",
  createdAt: fixtureDate,
  updatedAt: fixtureDate,
  version: 2,
} as const

const notificationFixture = {
  _id: "preferences-id",
  ownerUserId: routeUserId,
  inAppEnabled: true,
  transactionalEmailEnabled: true,
  securityAlertsEnabled: true,
  shopOrderUpdatesEnabled: true,
  shopPaymentUpdatesEnabled: true,
  shopShippingUpdatesEnabled: true,
  shopRefundUpdatesEnabled: true,
  shopSettlementUpdatesEnabled: true,
  servicesInquiryEnabled: true,
  servicesMessageEnabled: true,
  marketingEnabled: false,
  createdAt: fixtureDate,
  updatedAt: fixtureDate,
  version: 1,
} as const

function authenticatedContext() {
  return {
    ok: true as const,
    config,
    repositories: {
      users: {},
      identityLinks: {},
      profiles: {
        findByOwner: mocks.profileFindByOwner,
        updateByOwner: mocks.profileUpdateByOwner,
      },
      notificationPreferences: {
        findByOwner: mocks.notificationFindByOwner,
        createDefaults: mocks.notificationCreateDefaults,
        updateByOwner: mocks.notificationUpdateByOwner,
      },
    },
    repositoryContext: {
      requestId,
      correlationId: "correlation-account-guard",
      actorUserId: routeUserId,
      securityVersion: 1,
    },
    webSessionRef,
    principal: {
      userId: routeUserId,
      accountState: "enabled",
      onboardingState: "completed",
      locale: "en",
      identityLinkId: "identity-link-id",
      authenticatedAt: fixtureDate,
    },
  }
}

function allowedAdapter(): RateLimitAdapter {
  return {
    checkAndConsume: vi.fn(async () => ({
      outcome: "allowed" as const,
      policyVersion: "v1",
    })),
  }
}

function guardedRequest(
  path: string,
  body: unknown,
  headers: Record<string, string> = {}
): Request {
  const binding = deriveCsrfSessionBinding(secret, webSessionRef)
  const csrf = issueCsrfToken(secret, binding)
  return new Request(`http://localhost:3000${path}`, {
    method: "PATCH",
    headers: {
      host: "localhost:3000",
      origin: "http://localhost:3000",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      [CSRF_HEADER_NAME]: csrf.token,
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.getAuthenticatedAccountApiContext.mockResolvedValue(
    authenticatedContext()
  )
  mocks.getSession.mockResolvedValue(session)
  mocks.createProductionRateLimitAdapter.mockResolvedValue(allowedAdapter())
  mocks.profileFindByOwner.mockResolvedValue({
    ok: true,
    value: profileFixture,
  })
  mocks.profileUpdateByOwner.mockResolvedValue({
    ok: true,
    value: profileFixture,
  })
  mocks.notificationFindByOwner.mockResolvedValue({
    ok: true,
    value: notificationFixture,
  })
  mocks.notificationCreateDefaults.mockResolvedValue({
    ok: true,
    value: notificationFixture,
  })
  mocks.notificationUpdateByOwner.mockResolvedValue({
    ok: true,
    value: notificationFixture,
  })
})

describe("profile PATCH browser mutation guard adoption", () => {
  it("accepts a guarded request and keeps ownership server-derived", async () => {
    const response = await profilePatch(
      guardedRequest("/api/v1/account/profile?userId=" + otherUserId, {
        expectedVersion: 1,
        displayName: "Updated",
      })
    )

    expect(response.status).toBe(200)
    expect(mocks.profileUpdateByOwner).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: routeUserId },
      1,
      { displayName: "Updated" }
    )
    const adapter =
      await mocks.createProductionRateLimitAdapter.mock.results[0]?.value
    const limiterInput = vi.mocked(adapter.checkAndConsume).mock.calls[0]?.[0]
    expect(limiterInput?.action).toBe("account.profile.patch")
    expect(limiterInput?.principalKey).not.toContain(routeUserId)
  })

  it.each([
    ["foreign Origin", { origin: "https://evil.example" }],
    ["cross-site Fetch Metadata", { "sec-fetch-site": "cross-site" }],
    ["untrusted forwarded host", { "x-forwarded-host": "evil.example" }],
  ])("rejects %s before mutation", async (_name, headers) => {
    const response = await profilePatch(
      guardedRequest(
        "/api/v1/account/profile",
        { expectedVersion: 1, displayName: "Blocked" },
        headers
      )
    )

    expect(response.status).toBe(403)
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })

  it("rejects missing and invalid CSRF tokens before mutation", async () => {
    const request = guardedRequest("/api/v1/account/profile", {
      expectedVersion: 1,
      displayName: "Blocked",
    })
    request.headers.delete(CSRF_HEADER_NAME)

    const response = await profilePatch(request)
    expect(response.status).toBe(403)

    const invalid = guardedRequest("/api/v1/account/profile", {
      expectedVersion: 1,
      displayName: "Blocked",
    })
    invalid.headers.set(CSRF_HEADER_NAME, "invalid-token")
    expect((await profilePatch(invalid)).status).toBe(403)
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })

  it.each([
    ["malformed JSON", '{"expectedVersion":1'],
    ["duplicate keys", '{"expectedVersion":1,"expectedVersion":1}'],
    ["__proto__ keys", '{"expectedVersion":1,"__proto__":{"x":1}}'],
    ["prototype keys", '{"expectedVersion":1,"prototype":{"x":1}}'],
    ["constructor keys", '{"expectedVersion":1,"constructor":{"x":1}}'],
    ["dollar keys", '{"expectedVersion":1,"$set":{"bio":"x"}}'],
    ["dotted keys", '{"expectedVersion":1,"profile.bio":"x"}'],
  ])("strict JSON rejects %s", async (_name, body) => {
    const response = await profilePatch(
      guardedRequest("/api/v1/account/profile", body)
    )

    expect(response.status).toBe(400)
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })

  it("keeps business validation and CAS conflict behavior", async () => {
    const invalid = await profilePatch(
      guardedRequest("/api/v1/account/profile", {
        expectedVersion: 1,
        displayName: "",
      })
    )
    expect(invalid.status).toBe(422)
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()

    mocks.profileUpdateByOwner.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "private conflict detail",
    })
    const conflict = await profilePatch(
      guardedRequest("/api/v1/account/profile", {
        expectedVersion: 1,
        displayName: "Valid",
      })
    )
    expect(conflict.status).toBe(409)
  })

  it("rejects client owner selection fields", async () => {
    const response = await profilePatch(
      guardedRequest("/api/v1/account/profile", {
        expectedVersion: 1,
        displayName: "No override",
        userId: otherUserId,
        ownerUserId: otherUserId,
      })
    )

    expect(response.status).toBe(422)
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })
})

describe("notification preferences browser mutation guard adoption", () => {
  it("uses a distinct action and keeps self ownership server-derived", async () => {
    const response = await notificationPatch(
      guardedRequest("/api/v1/account/notification-preferences", {
        expectedVersion: 1,
        marketingEnabled: true,
      })
    )

    expect(response.status).toBe(200)
    expect(mocks.notificationUpdateByOwner).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: routeUserId },
      1,
      { marketingEnabled: true }
    )
    const adapter =
      await mocks.createProductionRateLimitAdapter.mock.results[0]?.value
    const limiterInput = vi.mocked(adapter.checkAndConsume).mock.calls[0]?.[0]
    expect(limiterInput?.action).toBe("account.notification-preferences.patch")
    expect(limiterInput?.principalKey).not.toContain(routeUserId)
  })

  it.each([
    ["foreign Origin", { origin: "https://evil.example" }],
    ["cross-site Fetch Metadata", { "sec-fetch-site": "cross-site" }],
  ])("rejects %s before mutation", async (_name, headers) => {
    const response = await notificationPatch(
      guardedRequest(
        "/api/v1/account/notification-preferences",
        { expectedVersion: 1, marketingEnabled: true },
        headers
      )
    )
    expect(response.status).toBe(403)
    expect(mocks.notificationUpdateByOwner).not.toHaveBeenCalled()
  })

  it("rejects missing CSRF and duplicate JSON keys", async () => {
    const missingCsrf = guardedRequest(
      "/api/v1/account/notification-preferences",
      { expectedVersion: 1, marketingEnabled: true }
    )
    missingCsrf.headers.delete(CSRF_HEADER_NAME)
    expect((await notificationPatch(missingCsrf)).status).toBe(403)

    const duplicate = guardedRequest(
      "/api/v1/account/notification-preferences",
      '{"expectedVersion":1,"marketingEnabled":true,"marketingEnabled":false}'
    )
    expect((await notificationPatch(duplicate)).status).toBe(400)
    expect(mocks.notificationUpdateByOwner).not.toHaveBeenCalled()
  })

  it("preserves CAS conflicts and rejects unknown preference fields", async () => {
    const unknown = await notificationPatch(
      guardedRequest("/api/v1/account/notification-preferences", {
        expectedVersion: 1,
        securityAlertsEnabled: false,
      })
    )
    expect(unknown.status).toBe(422)
    expect(mocks.notificationUpdateByOwner).not.toHaveBeenCalled()

    mocks.notificationUpdateByOwner.mockResolvedValueOnce({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "private conflict detail",
    })
    const conflict = await notificationPatch(
      guardedRequest("/api/v1/account/notification-preferences", {
        expectedVersion: 1,
        marketingEnabled: true,
      })
    )
    expect(conflict.status).toBe(409)
  })

  it("maps a generic repository exception to sanitized INTERNAL_ERROR", async () => {
    mocks.notificationUpdateByOwner.mockRejectedValueOnce(
      new Error("mongodb://private-host/notification-write-secret")
    )

    const response = await notificationPatch(
      guardedRequest("/api/v1/account/notification-preferences", {
        expectedVersion: 0,
        marketingEnabled: true,
      })
    )
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).toContain("INTERNAL_ERROR")
    expect(text).not.toContain("VERSION_CONFLICT")
    expect(text).not.toMatch(/private-host|notification-write-secret/i)
  })
})

describe("account mutation limiter fail-closed behavior", () => {
  const routeCases = [
    {
      name: "profile",
      call: () =>
        profilePatch(
          guardedRequest("/api/v1/account/profile", {
            expectedVersion: 1,
            displayName: "Blocked",
          })
        ),
      mutation: mocks.profileUpdateByOwner,
    },
    {
      name: "notification preferences",
      call: () =>
        notificationPatch(
          guardedRequest("/api/v1/account/notification-preferences", {
            expectedVersion: 1,
            marketingEnabled: true,
          })
        ),
      mutation: mocks.notificationUpdateByOwner,
    },
  ]

  it.each(routeCases)("rate denial blocks $name mutation", async (testCase) => {
    const decision: RateLimitDecision = {
      outcome: "limited",
      retryAfterSeconds: 60,
      policyVersion: "v1",
    }
    mocks.createProductionRateLimitAdapter.mockResolvedValueOnce({
      checkAndConsume: vi.fn(async () => decision),
    })

    expect((await testCase.call()).status).toBe(429)
    expect(testCase.mutation).not.toHaveBeenCalled()
  })

  it.each(routeCases)(
    "limiter outage blocks $name mutation",
    async (testCase) => {
      mocks.createProductionRateLimitAdapter.mockResolvedValueOnce({
        checkAndConsume: vi.fn(async () => ({
          outcome: "unavailable" as const,
          policyVersion: "v1",
        })),
      })

      expect((await testCase.call()).status).toBe(503)
      expect(testCase.mutation).not.toHaveBeenCalled()
    }
  )

  it("adapter initialization failure blocks mutation", async () => {
    mocks.createProductionRateLimitAdapter.mockRejectedValueOnce(
      new Error("private limiter endpoint")
    )
    const response = await profilePatch(
      guardedRequest("/api/v1/account/profile", {
        expectedVersion: 1,
        displayName: "Blocked",
      })
    )
    expect(response.status).toBe(503)
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })
})

describe("notification preferences GET read-only state", () => {
  it("returns an existing row without writes or mutation rate use", async () => {
    const response = await notificationGet()
    const payload = await response.json()

    expect(response.status).toBe(200)
    expect(payload.data).toMatchObject({ version: 1, marketingEnabled: false })
    expect(mocks.notificationCreateDefaults).not.toHaveBeenCalled()
    expect(mocks.notificationUpdateByOwner).not.toHaveBeenCalled()
    expect(mocks.createProductionRateLimitAdapter).not.toHaveBeenCalled()
  })

  it("returns repeatable version-0 defaults for a missing row with zero writes", async () => {
    mocks.notificationFindByOwner.mockResolvedValue({ ok: true, value: null })

    const first = await notificationGet()
    const second = await notificationGet()
    const firstPayload = await first.json()
    const secondPayload = await second.json()

    expect(firstPayload.data).toEqual(secondPayload.data)
    expect(firstPayload.data).toMatchObject({
      version: 0,
      securityAlertsEnabled: true,
      marketingEnabled: false,
    })
    expect(mocks.notificationFindByOwner).toHaveBeenCalledTimes(2)
    expect(mocks.notificationCreateDefaults).not.toHaveBeenCalled()
    expect(mocks.notificationUpdateByOwner).not.toHaveBeenCalled()
    expect(mocks.createProductionRateLimitAdapter).not.toHaveBeenCalled()
  })

  it("allows the first guarded PATCH after a default GET to establish version 1", async () => {
    mocks.notificationFindByOwner.mockResolvedValueOnce({
      ok: true,
      value: null,
    })
    const read = await notificationGet()
    expect((await read.json()).data.version).toBe(0)

    mocks.notificationUpdateByOwner.mockResolvedValueOnce({
      ok: true,
      value: { ...notificationFixture, marketingEnabled: true },
    })
    const write = await notificationPatch(
      guardedRequest("/api/v1/account/notification-preferences", {
        expectedVersion: 0,
        marketingEnabled: true,
      })
    )

    expect(write.status).toBe(200)
    expect(mocks.notificationUpdateByOwner).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: routeUserId },
      0,
      { marketingEnabled: true }
    )
  })
})

describe("unchanged account reads", () => {
  it("keeps profile GET authenticated and read-only", async () => {
    const response = await profileGet()
    expect(response.status).toBe(200)
    expect(mocks.profileFindByOwner).toHaveBeenCalledWith(
      expect.objectContaining({ requestId }),
      { ownerUserId: routeUserId }
    )
    expect(mocks.profileUpdateByOwner).not.toHaveBeenCalled()
  })
})
