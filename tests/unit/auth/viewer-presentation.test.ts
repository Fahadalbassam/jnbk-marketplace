import type { SessionData } from "@auth0/nextjs-auth0/types"
import { describe, expect, it, vi } from "vitest"

import { createPrincipal } from "@/lib/auth/principal"
import type { AuthProxyConfig } from "@/lib/config/load-auth-proxy-config"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  resolveViewer,
  resolveViewerPrincipal,
  type ViewerResolverDependencies,
} from "@/features/viewer/server"

const enabledConfig: AuthProxyConfig = {
  runtime: { appEnv: "development", nodeEnv: "test" },
  auth0: {
    enabled: true,
    domain: "tenant.example",
    issuerBaseUrl: "https://tenant.example",
    clientId: "client",
    clientSecret: "client-secret",
    appBaseUrl: "http://localhost:3000",
    audience: "https://api.example",
    secret: "x".repeat(32),
    mobileClientId: "mobile-client",
    tokenClockToleranceSeconds: 60,
    loginEnabled: true,
    mobileApiEnabled: false,
    connectionClaimNamespace: "https://jnbk.sa/claims/connection",
    allowedConnections: ["google-oauth2"],
  },
}
const disabledConfig: AuthProxyConfig = {
  runtime: { appEnv: "development", nodeEnv: "test" },
  auth0: { enabled: false },
}
const session = {
  user: { sub: "google-oauth2|subject" },
} as unknown as SessionData
const principal = createPrincipal({
  userId: parseInternalUserId("10000000-0000-4000-8000-000000000001"),
  accountState: "enabled",
  onboardingState: "not_started",
  locale: "en",
  identityLinkId: "identity-link-private",
  authenticatedAt: new Date("2026-07-28T00:00:00.000Z"),
})

function dependencies(
  overrides: Partial<ViewerResolverDependencies> = {}
): ViewerResolverDependencies {
  return {
    loadAuthConfig: () => enabledConfig,
    getSession: async () => session,
    resolveMappedPrincipal: async () => principal,
    ...overrides,
  }
}

describe("server-selected viewer presentation", () => {
  it("separates unavailable authentication from an ordinary guest", async () => {
    const getSession = vi.fn(async () => session)
    const resolveMappedPrincipal = vi.fn(async () => principal)

    await expect(
      resolveViewer(
        dependencies({
          loadAuthConfig: () => disabledConfig,
          getSession,
          resolveMappedPrincipal,
        })
      )
    ).resolves.toEqual({
      presentation: { status: "unavailable" },
      principal: null,
    })
    expect(getSession).not.toHaveBeenCalled()
    expect(resolveMappedPrincipal).not.toHaveBeenCalled()

    await expect(
      resolveViewer(
        dependencies({
          getSession: async () => null,
          resolveMappedPrincipal,
        })
      )
    ).resolves.toEqual({
      presentation: { status: "guest" },
      principal: null,
    })
    expect(resolveMappedPrincipal).not.toHaveBeenCalled()

    await expect(
      resolveViewer(
        dependencies({
          loadAuthConfig: () => ({
            ...enabledConfig,
            auth0: {
              ...enabledConfig.auth0,
              loginEnabled: false,
            },
          }),
          getSession: async () => null,
        })
      )
    ).resolves.toEqual({
      presentation: { status: "unavailable" },
      principal: null,
    })
  })

  it("uses only a mapped current JNBK principal as authenticated truth", async () => {
    const resolved = await resolveViewer(dependencies())

    expect(resolved).toEqual({
      presentation: { status: "authenticated" },
      principal,
    })
    expect(Object.keys(resolved.presentation)).toEqual(["status"])
    await expect(resolveViewerPrincipal(dependencies())).resolves.toBe(
      principal
    )
  })

  it("uses unavailable only when authentication is disabled or login is disabled", async () => {
    const failures = [
      dependencies({
        loadAuthConfig: () => {
          throw new Error("config")
        },
      }),
      dependencies({
        getSession: async () => {
          throw new Error("session")
        },
      }),
      dependencies({
        resolveMappedPrincipal: async () => {
          throw new Error("repository")
        },
      }),
    ]

    for (const failure of failures) {
      await expect(resolveViewer(failure)).resolves.toEqual({
        presentation: { status: "unavailable" },
        principal: null,
      })
    }

    await expect(
      resolveViewer(
        dependencies({ resolveMappedPrincipal: async () => null })
      )
    ).resolves.toEqual({
      presentation: { status: "guest" },
      principal: null,
    })
  })
})
