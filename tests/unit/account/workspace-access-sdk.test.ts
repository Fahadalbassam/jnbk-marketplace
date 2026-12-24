// @vitest-environment node

import { Auth0Client } from "@auth0/nextjs-auth0/server"
import { generateSessionCookie } from "@auth0/nextjs-auth0/testing"
import type { SessionData } from "@auth0/nextjs-auth0/types"
import { NextRequest } from "next/server"
import { describe, expect, it, vi } from "vitest"

import type { AccountApiRepositories } from "@/lib/api/v1/account-route-context"
import {
  resolveWorkspaceAccess,
  type WorkspaceAccessDependencies,
} from "@/lib/auth/workspace-access"
import type { AppConfig } from "@/lib/config/schema"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

const SESSION_SECRET = "0123456789abcdef".repeat(4)
const OTHER_SECRET = "fedcba9876543210".repeat(4)

const config = {
  auth0: {
    enabled: true,
    domain: "tenant.auth0.test",
    issuerBaseUrl: "https://tenant.auth0.test",
    clientId: "client",
    clientSecret: "client-secret",
    appBaseUrl: "http://localhost:3000",
    audience: "https://api.jnbk.test",
    secret: SESSION_SECRET,
    mobileClientId: "mobile",
    tokenClockToleranceSeconds: 60,
    loginEnabled: true,
    mobileApiEnabled: false,
    connectionClaimNamespace: "https://jnbk.test/claims/connection",
    allowedConnections: ["Username-Password-Authentication"],
  },
} as unknown as AppConfig

function sdkClient(secret = SESSION_SECRET) {
  return new Auth0Client({
    domain: "tenant.auth0.test",
    clientId: "client",
    clientSecret: "client-secret",
    appBaseUrl: "http://localhost:3000",
    secret,
    session: {
      rolling: false,
      absoluteDuration: 3600,
      inactivityDuration: 3600,
    },
  })
}

function requestWithCookie(cookie?: string) {
  return new NextRequest("http://localhost:3000/en/dashboard", {
    headers: cookie ? { cookie: `__session=${cookie}` } : undefined,
  })
}

function dependenciesFor(
  request: NextRequest,
  overrides: Partial<WorkspaceAccessDependencies> = {}
): WorkspaceAccessDependencies {
  return {
    loadConfig: () => config,
    getSession: async () => sdkClient().getSession(request),
    hasSessionCookie: async () => request.cookies.has("__session"),
    getAccountContext: async () => ({
      repositories: {
        identityLinks: {},
        users: {},
      } as AccountApiRepositories,
      repositoryContext: {} as RepositoryContext,
    }),
    requirePrincipal: vi.fn(async () => {
      throw new Error("mapping denied")
    }) as WorkspaceAccessDependencies["requirePrincipal"],
    ...overrides,
  }
}

async function sessionCookie(secret = SESSION_SECRET): Promise<string> {
  return generateSessionCookie(
    {
      user: { sub: "auth0|sdk-session-user" },
      tokenSet: {},
    } as Partial<SessionData>,
    { secret }
  )
}

describe("Auth0 SDK-backed workspace session classification", () => {
  it("treats no cookie as no usable SDK session without database setup", async () => {
    const getAccountContext = vi.fn()
    const dependencies = dependenciesFor(requestWithCookie(), {
      getAccountContext,
    })

    await expect(resolveWorkspaceAccess(dependencies)).resolves.toEqual({
      status: "guest",
    })
    expect(getAccountContext).not.toHaveBeenCalled()
  })

  it("represents expired, malformed, and undecryptable cookies as guest while login is available", async () => {
    const now = Date.now()
    const dateNow = vi
      .spyOn(Date, "now")
      .mockReturnValue(now - 2 * 60 * 60 * 1000)
    const expired = await sessionCookie()
    dateNow.mockRestore()
    const undecryptable = await sessionCookie(OTHER_SECRET)

    for (const cookie of [expired, "not-a-jwe", undecryptable]) {
      const getAccountContext = vi.fn()
      const dependencies = dependenciesFor(requestWithCookie(cookie), {
        getAccountContext,
      })

      await expect(resolveWorkspaceAccess(dependencies)).resolves.toEqual({
        status: "guest",
      })
      expect(getAccountContext).not.toHaveBeenCalled()
    }
  })

  it("rejects stale session cookies when fresh login is disabled", async () => {
    const now = Date.now()
    const dateNow = vi
      .spyOn(Date, "now")
      .mockReturnValue(now - 2 * 60 * 60 * 1000)
    const expired = await sessionCookie()
    dateNow.mockRestore()
    const disabledLoginConfig = {
      ...config,
      auth0: {
        ...config.auth0,
        loginEnabled: false,
      },
    } as unknown as AppConfig

    const getAccountContext = vi.fn()
    const dependencies: WorkspaceAccessDependencies = {
      loadConfig: () => disabledLoginConfig,
      getSession: async () =>
        sdkClient().getSession(requestWithCookie(expired)),
      hasSessionCookie: async () => true,
      getAccountContext,
      requirePrincipal: vi.fn(async () => {
        throw new Error("mapping denied")
      }) as WorkspaceAccessDependencies["requirePrincipal"],
    }

    await expect(resolveWorkspaceAccess(dependencies)).rejects.toMatchObject({
      code: "SESSION_INVALID",
    })
    expect(getAccountContext).not.toHaveBeenCalled()
  })

  it("propagates mapping and infrastructure failures after a valid SDK session", async () => {
    const cookie = await sessionCookie()
    const request = requestWithCookie(cookie)
    const mappingFailure = new Error("mapping denied")
    const infrastructureFailure = new Error("repository unavailable")

    await expect(
      resolveWorkspaceAccess(
        dependenciesFor(request, {
          requirePrincipal: vi.fn(async () => {
            throw mappingFailure
          }) as WorkspaceAccessDependencies["requirePrincipal"],
        })
      )
    ).rejects.toBe(mappingFailure)

    await expect(
      resolveWorkspaceAccess(
        dependenciesFor(request, {
          getAccountContext: vi.fn(async () => {
            throw infrastructureFailure
          }),
        })
      )
    ).rejects.toBe(infrastructureFailure)
  })
})
