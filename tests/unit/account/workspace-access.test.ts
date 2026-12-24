import type { SessionData } from "@auth0/nextjs-auth0/types"
import { describe, expect, it, vi } from "vitest"

import type { AccountApiRepositories } from "@/lib/api/v1/account-route-context"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import {
  resolveWorkspaceAccess,
  type WorkspaceAccessDependencies,
} from "@/lib/auth/workspace-access"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import type { AppConfig } from "@/lib/config/schema"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { AuthSessionError } from "@/lib/auth/auth-session-errors"

const enabledAuth0: EnabledAuth0Config = {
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
}

const enabledConfig = {
  auth0: enabledAuth0,
} as AppConfig

const session = {
  user: { sub: "auth0|workspace-user" },
  tokenSet: {},
  internal: {},
} as SessionData

const principal: JnbkPrincipal = {
  userId: parseInternalUserId("00000000-0000-4000-8000-000000000123"),
  accountState: "enabled",
  onboardingState: "completed",
  locale: "en",
  identityLinkId: "identity-link",
  authenticatedAt: new Date("2026-07-30T00:00:00.000Z"),
}

function createDependencies({
  currentSession = session,
  principalError,
  config = enabledConfig,
}: {
  currentSession?: SessionData | null
  principalError?: Error
  config?: AppConfig
} = {}) {
  const getSession = vi.fn(async () => currentSession)
  const getAccountContext = vi.fn(async () => ({
    repositories: {
      identityLinks: {},
      users: {},
    } as AccountApiRepositories,
    repositoryContext: {} as RepositoryContext,
  }))
  const requirePrincipalMock = vi.fn(
    async (
      deps: Parameters<WorkspaceAccessDependencies["requirePrincipal"]>[0]
    ) => {
      void deps
      if (principalError) {
        throw principalError
      }
      return principal
    }
  )

  const dependencies: WorkspaceAccessDependencies = {
    loadConfig: () => config,
    getSession,
    getAccountContext,
    requirePrincipal:
      requirePrincipalMock as WorkspaceAccessDependencies["requirePrincipal"],
  }

  return {
    dependencies,
    getSession,
    getAccountContext,
    requirePrincipal: requirePrincipalMock,
  }
}

describe("strict Dashboard workspace access", () => {
  it("represents no usable SDK session as guest while login is available", async () => {
    const { dependencies, getAccountContext, requirePrincipal } =
      createDependencies({ currentSession: null })

    await expect(resolveWorkspaceAccess(dependencies)).resolves.toEqual({
      status: "guest",
    })
    expect(getAccountContext).not.toHaveBeenCalled()
    expect(requirePrincipal).not.toHaveBeenCalled()
  })

  it("uses a neutral unavailable state when Auth0 is disabled", async () => {
    const config = { auth0: { enabled: false } } as unknown as AppConfig
    const { dependencies, getSession, getAccountContext } = createDependencies({
      config,
    })

    await expect(resolveWorkspaceAccess(dependencies)).resolves.toEqual({
      status: "unavailable",
    })
    expect(getSession).not.toHaveBeenCalled()
    expect(getAccountContext).not.toHaveBeenCalled()
  })

  it("does not show a guest sign-in state when fresh login is disabled", async () => {
    const config = {
      ...enabledConfig,
      auth0: {
        ...enabledAuth0,
        loginEnabled: false,
      },
    } as AppConfig
    const unavailable = createDependencies({
      config,
      currentSession: null,
    })

    await expect(
      resolveWorkspaceAccess(unavailable.dependencies)
    ).resolves.toEqual({
      status: "unavailable",
    })
    expect(unavailable.getAccountContext).not.toHaveBeenCalled()

    const authenticated = createDependencies({ config })
    await expect(
      resolveWorkspaceAccess(authenticated.dependencies)
    ).resolves.toEqual({
      status: "authenticated",
      principal,
    })
  })

  it("propagates configuration and session failures before database setup", async () => {
    const configFailure = new Error("configuration unavailable")
    const sessionFailure = new Error("session integrity unavailable")
    const configCase = createDependencies()
    const sessionCase = createDependencies()
    const failingConfigDependencies: WorkspaceAccessDependencies = {
      ...configCase.dependencies,
      loadConfig: () => {
        throw configFailure
      },
    }
    const failingSessionDependencies: WorkspaceAccessDependencies = {
      ...sessionCase.dependencies,
      getSession: vi.fn(async () => {
        throw sessionFailure
      }),
    }

    await expect(
      resolveWorkspaceAccess(failingConfigDependencies)
    ).rejects.toBe(configFailure)
    expect(configCase.getSession).not.toHaveBeenCalled()
    expect(configCase.getAccountContext).not.toHaveBeenCalled()

    await expect(
      resolveWorkspaceAccess(failingSessionDependencies)
    ).rejects.toBe(sessionFailure)
    expect(sessionCase.getAccountContext).not.toHaveBeenCalled()
  })

  it("propagates repository setup and principal mapping failures", async () => {
    const repositoryFailure = new Error("repository setup unavailable")
    const failure = new Error("principal resolution unavailable")
    const repositoryCase = createDependencies()
    const principalCase = createDependencies({ principalError: failure })
    const failingRepositoryDependencies: WorkspaceAccessDependencies = {
      ...repositoryCase.dependencies,
      getAccountContext: vi.fn(async () => {
        throw repositoryFailure
      }),
    }

    await expect(
      resolveWorkspaceAccess(failingRepositoryDependencies)
    ).rejects.toBe(repositoryFailure)
    await expect(
      resolveWorkspaceAccess(principalCase.dependencies)
    ).rejects.toBe(failure)
  })

  it("rejects a revoked durable session at the private workspace boundary", async () => {
    const revoked = createDependencies({
      principalError: new AuthSessionError("SESSION_REVOKED"),
    })
    await expect(
      resolveWorkspaceAccess(revoked.dependencies)
    ).resolves.toEqual({
      status: "guest",
    })
  })

  it("represents a stale session cookie as guest while login is available", async () => {
    const staleCookie = createDependencies({ currentSession: null })
    const dependencies: WorkspaceAccessDependencies = {
      ...staleCookie.dependencies,
      hasSessionCookie: vi.fn(async () => true),
    }

    await expect(resolveWorkspaceAccess(dependencies)).resolves.toEqual({
      status: "guest",
    })
    expect(staleCookie.getAccountContext).not.toHaveBeenCalled()
  })

  it("rejects a stale session cookie when fresh login is disabled", async () => {
    const config = {
      ...enabledConfig,
      auth0: {
        ...enabledAuth0,
        loginEnabled: false,
      },
    } as AppConfig
    const staleCookie = createDependencies({
      config,
      currentSession: null,
    })
    const dependencies: WorkspaceAccessDependencies = {
      ...staleCookie.dependencies,
      hasSessionCookie: vi.fn(async () => true),
    }

    await expect(resolveWorkspaceAccess(dependencies)).rejects.toMatchObject({
      code: "SESSION_INVALID",
    })
    expect(staleCookie.getAccountContext).not.toHaveBeenCalled()
  })

  it("does not convert disabled account denial into guest recovery", async () => {
    const denied = createDependencies({
      principalError: new AuthSessionError("ACCOUNT_STATE_DENIED"),
    })

    await expect(resolveWorkspaceAccess(denied.dependencies)).rejects.toMatchObject({
      code: "ACCOUNT_STATE_DENIED",
    })
  })

  it("returns the internal principal and reuses the captured session", async () => {
    const { dependencies, requirePrincipal } = createDependencies()

    await expect(resolveWorkspaceAccess(dependencies)).resolves.toEqual({
      status: "authenticated",
      principal,
    })

    const principalDeps = requirePrincipal.mock.calls[0]?.[0]
    expect(principalDeps).toBeDefined()
    await expect(principalDeps?.getSession()).resolves.toBe(session)
  })
})
