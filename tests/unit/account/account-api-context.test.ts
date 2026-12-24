import type { SessionData } from "@auth0/nextjs-auth0/types"
import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  accountApiContextFailureResponse,
  getAuthenticatedAccountApiContext,
  getAuthenticatedAccountApiContextWithRegistrationHints,
  type AccountApiContextDependencies,
  type AccountApiRepositories,
} from "@/lib/api/v1/account-route-context"
import { UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY } from "@/lib/auth/upstream-registration-profile-hints"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { AppConfig } from "@/lib/config/schema"
import { parseInternalUserId } from "@/lib/db/object-id"

const enabledConfig = {
  auth0: {
    enabled: true,
    domain: "tenant.auth0.test",
    issuerBaseUrl: "https://tenant.auth0.test",
    clientId: "client",
    clientSecret: "client-value",
    appBaseUrl: "http://localhost:3000",
    audience: "https://api.jnbk.test",
    secret: "a".repeat(32),
    mobileClientId: "mobile",
    tokenClockToleranceSeconds: 60,
    loginEnabled: true,
    mobileApiEnabled: false,
    connectionClaimNamespace: "https://jnbk.test/claims/connection",
    allowedConnections: ["Username-Password-Authentication"],
  },
} as unknown as AppConfig

const session = {
  user: { sub: "auth0|account-api-user" },
  tokenSet: {},
  internal: {},
} as SessionData

const principal: JnbkPrincipal = {
  userId: parseInternalUserId("00000000-0000-4000-8000-000000000321"),
  accountState: "enabled",
  onboardingState: "completed",
  locale: "en",
  identityLinkId: "identity-link",
  authenticatedAt: new Date("2026-07-30T00:00:00.000Z"),
}

const webSessionAuthority = {
  ok: true as const,
  principal,
  securityVersion: 1,
  webSessionRef: `wsr1_${"A".repeat(43)}`,
  session: { sessionId: "web-session" },
}

function dependencies({
  loadConfig = () => enabledConfig,
  getSession = async () => session,
  getDatabase = async () => ({}) as Db,
  getTrustedIdentity = async () => ({
    issuer: "https://tenant.auth0.test",
    subject: "auth0|account-api-user",
    connection: "Username-Password-Authentication",
    authenticatedAt: new Date("2026-07-30T00:00:00.000Z"),
  }),
  principalResult = {
    ok: true as const,
    principal,
    identity: {
      issuer: "https://tenant.auth0.test",
      subject: "auth0|account-api-user",
      connection: "Username-Password-Authentication",
    },
    securityVersion: 1,
  },
  authorityResult = webSessionAuthority,
}: {
  loadConfig?: AccountApiContextDependencies["loadConfig"]
  getSession?: AccountApiContextDependencies["getSession"]
  getDatabase?: AccountApiContextDependencies["getDatabase"]
  getTrustedIdentity?: AccountApiContextDependencies["getTrustedIdentity"]
  principalResult?:
    | {
        ok: true
        principal: JnbkPrincipal
        identity: {
          issuer: string
          subject: string
          connection: string
        }
        securityVersion: number
      }
    | { ok: false; reasonCode: string }
  authorityResult?: unknown
} = {}) {
  const createRepositories = vi.fn(
    () =>
      ({
        identityLinks: {},
        users: {},
      }) as AccountApiRepositories
  )
  const resolvePrincipal = vi.fn(async () => principalResult)

  return {
    dependencies: {
      loadConfig,
      getSession: vi.fn(getSession),
      getDatabase: vi.fn(getDatabase),
      createRepositories,
      getTrustedIdentity: vi.fn(getTrustedIdentity),
      resolvePrincipal:
        resolvePrincipal as unknown as AccountApiContextDependencies["resolvePrincipal"],
      validateWebSession: vi.fn(async () => authorityResult as never),
    } satisfies AccountApiContextDependencies,
    createRepositories,
    resolvePrincipal,
  }
}

describe("account API authentication context", () => {
  it("classifies no usable session before database setup", async () => {
    const fixture = dependencies({ getSession: async () => null })

    const result = await getAuthenticatedAccountApiContext(
      "request-missing",
      fixture.dependencies
    )

    expect(result).toMatchObject({
      ok: false,
      requestId: "request-missing",
      code: "AUTHENTICATION_REQUIRED",
      status: 401,
    })
    expect(fixture.dependencies.getDatabase).not.toHaveBeenCalled()
    expect(fixture.resolvePrincipal).not.toHaveBeenCalled()
  })

  it("distinguishes an undecryptable cookie from no cookie", async () => {
    const fixture = dependencies({ getSession: async () => null })
    const result = await getAuthenticatedAccountApiContext("invalid-cookie", {
      ...fixture.dependencies,
      hasSessionCookie: async () => true,
    })
    expect(result).toMatchObject({
      ok: false,
      code: "AUTHENTICATION_INVALID",
      status: 401,
    })
  })

  it.each([
    ["AUTHENTICATION_INVALID", "AUTHENTICATION_INVALID", 401],
    ["SESSION_REVOKED", "SESSION_REVOKED", 401],
    ["DEPENDENCY_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE", 503],
  ] as const)(
    "maps durable authority %s without falling back to the SDK cookie",
    async (authorityCode, expectedCode, expectedStatus) => {
      const fixture = dependencies({
        authorityResult: { ok: false, code: authorityCode },
      })
      const result = await getAuthenticatedAccountApiContext(
        `authority-${authorityCode}`,
        fixture.dependencies
      )
      expect(result).toMatchObject({
        ok: false,
        code: expectedCode,
        status: expectedStatus,
      })
    }
  )

  it("rejects a bearer-only input while the active account contract is cookie-only", async () => {
    const bearerOnlyRequest = new Request("http://localhost:3000/api/v1/me", {
      headers: { authorization: "Bearer reviewed-placeholder-token" },
    })
    const fixture = dependencies({ getSession: async () => null })

    expect(bearerOnlyRequest.headers.get("authorization")).toMatch(/^Bearer /)
    if (!enabledConfig.auth0.enabled) {
      throw new Error("Expected enabled Auth0 fixture")
    }
    expect(enabledConfig.auth0.mobileApiEnabled).toBe(false)

    await expect(
      getAuthenticatedAccountApiContext(
        "request-bearer-only",
        fixture.dependencies
      )
    ).resolves.toMatchObject({
      ok: false,
      code: "AUTHENTICATION_REQUIRED",
      status: 401,
    })
    expect(fixture.dependencies.getDatabase).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: "configuration",
      overrides: {
        loadConfig: () => {
          throw new Error("mongodb://private-host/config-secret")
        },
      },
    },
    {
      name: "Auth0 SDK",
      overrides: {
        getSession: async () => {
          throw new Error("provider-session-secret")
        },
      },
    },
    {
      name: "database setup",
      overrides: {
        getDatabase: async () => {
          throw new Error("mongodb://private-host/database-secret")
        },
      },
    },
  ])("maps $name failure to a sanitized 503", async ({ overrides }) => {
    const fixture = dependencies(overrides)
    const result = await getAuthenticatedAccountApiContext(
      "request-dependency",
      fixture.dependencies
    )

    expect(result).toMatchObject({
      ok: false,
      requestId: "request-dependency",
      code: "DEPENDENCY_UNAVAILABLE",
      status: 503,
    })
    if (result.ok) {
      throw new Error("Expected a failure")
    }

    const response = accountApiContextFailureResponse(result)
    const text = await response.text()
    expect(text).not.toMatch(
      /private-host|config-secret|session-secret|database-secret|issuer|subject/i
    )
  })

  it("separates malformed sessions, mapping denial, and account-state denial", async () => {
    const malformed = dependencies({
      getTrustedIdentity: async () => {
        throw new Error("raw session contents")
      },
    })
    const missingMapping = dependencies({
      principalResult: { ok: false, reasonCode: "MAPPING_MISSING" },
    })
    const deniedAccount = dependencies({
      principalResult: { ok: false, reasonCode: "ACCOUNT_STATE_DENIED" },
    })

    await expect(
      getAuthenticatedAccountApiContext("invalid", malformed.dependencies)
    ).resolves.toMatchObject({
      code: "AUTHENTICATION_INVALID",
      status: 401,
    })
    await expect(
      getAuthenticatedAccountApiContext("mapping", missingMapping.dependencies)
    ).resolves.toMatchObject({
      code: "AUTHENTICATION_REQUIRED",
      status: 401,
    })
    await expect(
      getAuthenticatedAccountApiContext("denied", deniedAccount.dependencies)
    ).resolves.toMatchObject({
      code: "ACCOUNT_STATE_DENIED",
      status: 403,
    })
  })

  it.each(["MAPPING_LOOKUP_FAILED", "USER_LOOKUP_FAILED"])(
    "maps %s to dependency unavailable",
    async (reasonCode) => {
      const fixture = dependencies({
        principalResult: { ok: false, reasonCode },
      })

      await expect(
        getAuthenticatedAccountApiContext("lookup", fixture.dependencies)
      ).resolves.toMatchObject({
        code: "DEPENDENCY_UNAVAILABLE",
        status: 503,
      })
    }
  )

  it("returns the captured principal after session validation and repository setup", async () => {
    const fixture = dependencies()

    await expect(
      getAuthenticatedAccountApiContext("success", fixture.dependencies)
    ).resolves.toMatchObject({
      ok: true,
      principal,
      repositoryContext: { requestId: "success" },
    })
    expect(fixture.createRepositories).toHaveBeenCalledTimes(1)
    expect(fixture.resolvePrincipal).toHaveBeenCalledTimes(1)
  })

  it("derives a separate safe hint from the same authenticated SDK session", async () => {
    const hintedSession = {
      ...session,
      [UPSTREAM_REGISTRATION_PROFILE_HINTS_SESSION_KEY]: {
        version: 1,
        displayNameHint: "Safe Hint",
      },
    } as SessionData
    const fixture = dependencies({ getSession: async () => hintedSession })

    const result = await getAuthenticatedAccountApiContextWithRegistrationHints(
      "hinted",
      fixture.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      registrationProfileHints: { displayNameHint: "Safe Hint" },
    })
    expect(fixture.dependencies.getSession).toHaveBeenCalledTimes(1)
    if (result.ok) {
      expect(result.principal).not.toHaveProperty("registrationProfileHints")
    }
  })

  it("preserves disabled-login state on a missing-session page context", async () => {
    const loginDisabledConfig = {
      ...enabledConfig,
      auth0: { ...enabledConfig.auth0, loginEnabled: false },
    } as AppConfig
    const loadConfigMock = vi.fn(() => loginDisabledConfig)
    const fixture = dependencies({
      loadConfig: loadConfigMock,
      getSession: async () => null,
    })

    const result = await getAuthenticatedAccountApiContextWithRegistrationHints(
      "login-disabled",
      fixture.dependencies
    )

    expect(result).toMatchObject({
      ok: false,
      code: "AUTHENTICATION_REQUIRED",
      loginEnabled: false,
    })
    expect(loadConfigMock).toHaveBeenCalledTimes(1)
    expect(fixture.dependencies.getSession).toHaveBeenCalledTimes(1)
  })
})
