import { describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  runBrowserCookieMutationGuard: vi.fn(),
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.runBrowserCookieMutationGuard,
}))

import { POST } from "@/app/api/v1/security/sessions/logout-all/route"
import { createAccountRepositories } from "@/lib/api/v1/account-api-repositories"
import { getMobileProtectedRouteContext } from "@/lib/api/v1/mobile-route-context"
import type { AppConfig } from "@/lib/config/schema"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createInMemoryAuthDb,
  testRepositoryContext,
} from "@/tests/helpers/auth-test-helpers"

describe("web logout-all", () => {
  it("increments the shared epoch once and invalidates a sibling mobile session", async () => {
    const { db } = createInMemoryAuthDb()
    const repositories = createAccountRepositories(db)
    const context = testRepositoryContext()
    const userId = parseInternalUserId("00000000-0000-4000-8000-000000000721")
    await repositories.users.createUser(context, {
      userId,
      accountState: "enabled",
      onboardingState: "completed",
      defaultLocale: "en",
    })
    const now = new Date("2026-08-12T12:00:00.000Z")
    const mobile =
      await repositories.mobileDeviceSessions.createOrReuseForInstallation(
        context,
        {
          userId,
          installationId: "11111111-1111-4111-8111-111111111111",
          platform: "ios",
          appVersion: "1.0.0",
          securityVersion: 1,
          idleSeconds: 60,
          absoluteSeconds: 300,
          maxActiveSessions: 3,
          now,
        }
      )
    if (!mobile.ok) throw new Error("fixture")
    const principal = {
      userId,
      accountState: "enabled" as const,
      onboardingState: "completed" as const,
      locale: "en",
      identityLinkId: "link-web-logout-all",
      authenticatedAt: now,
    }
    const auth = {
      ok: true as const,
      config: {} as AppConfig,
      repositories,
      repositoryContext: { ...context, actorUserId: userId },
      principal,
      securityVersion: 1,
      webSessionRef: `wsr1_${"G".repeat(43)}`,
      webSession: {},
    }
    mocks.runBrowserCookieMutationGuard.mockResolvedValue({
      ok: true,
      requestId: "web-logout-all",
      auth,
    })

    const request = new Request(
      "http://localhost:3000/api/v1/security/sessions/logout-all",
      { method: "POST" }
    )
    const response = await POST(request)
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      data: { securityVersion: 2 },
    })
    await expect(
      repositories.users.findByUserId(context, userId)
    ).resolves.toMatchObject({
      ok: true,
      value: { securityVersion: 2 },
    })

    const config = {
      auth0: {
        enabled: true,
        mobileApiEnabled: true,
        issuerBaseUrl: "https://tenant.auth0.test",
        connectionClaimNamespace: "https://jnbk.sa/claims/connection",
        allowedConnections: ["jnbk-db"],
        mobileDeviceSessionIdleSeconds: 60,
      },
    } as unknown as AppConfig
    const mobileRequest = new Request("http://localhost:3000/api/v1/me", {
      headers: {
        authorization: "Bearer opaque.jwt.token",
        "x-jnbk-device-session": mobile.value.session.deviceSessionId,
      },
    })
    const mobileResult = await getMobileProtectedRouteContext(
      mobileRequest,
      "mobile-after-web-logout-all",
      {
        loadConfig: () => config,
        getDatabase: async () => db,
        createRepositories: () => repositories,
        validateAccessToken: async () => ({
          identity: {
            issuer: "https://tenant.auth0.test",
            subject: "auth0|mobile-sibling",
            connection: "jnbk-db",
            authenticatedAt: now,
          },
          scopes: new Set(["read:self"]),
        }),
        resolvePrincipal: async () => ({
          ok: true,
          principal,
          identity: {
            issuer: "https://tenant.auth0.test",
            subject: "auth0|mobile-sibling",
            connection: "jnbk-db",
          },
          securityVersion: 2,
        }),
        now: () => new Date(now.getTime() + 1_000),
      }
    )
    expect(mobileResult).toMatchObject({
      ok: false,
      code: "SESSION_REVOKED",
    })

    const replay = await POST(request)
    expect(replay.status).toBe(401)
    await expect(
      repositories.users.findByUserId(context, userId)
    ).resolves.toMatchObject({
      ok: true,
      value: { securityVersion: 2 },
    })
  })
})
