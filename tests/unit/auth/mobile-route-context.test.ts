import { describe, expect, it, vi } from "vitest"

import {
  getMobileBearerPrincipalContext,
  getMobileProtectedRouteContext,
  type MobileRouteContextDependencies,
} from "@/lib/api/v1/mobile-route-context"
import type { AppConfig } from "@/lib/config/schema"
import { parseInternalUserId } from "@/lib/db/object-id"

const userId = parseInternalUserId("00000000-0000-4000-8000-000000000711")
const now = new Date("2026-08-12T00:00:00.000Z")
const config = {
  runtime: { appEnv: "test", appOrigin: "http://localhost:3000" },
  auth0: {
    enabled: true,
    mobileApiEnabled: true,
    issuerBaseUrl: "https://tenant.auth0.test",
    connectionClaimNamespace: "https://jnbk.sa/claims/connection",
    allowedConnections: ["jnbk-db"],
    mobileDeviceSessionIdleSeconds: 60,
  },
} as unknown as AppConfig

const activeSession = {
  _id: "11111111-1111-4111-8111-111111111111",
  deviceSessionId: "11111111-1111-4111-8111-111111111111",
  userId,
  installationId: "22222222-2222-4222-8222-222222222222",
  platform: "ios" as const,
  appVersion: "1",
  status: "active" as const,
  createdAt: now,
  updatedAt: now,
  lastSeenAt: now,
  idleExpiresAt: new Date(now.getTime() + 60_000),
  absoluteExpiresAt: new Date(now.getTime() + 300_000),
  securityVersion: 3,
  version: 1,
}

function dependencies(session: unknown = activeSession) {
  const mobileDeviceSessions = {
    findByIdForUser: vi.fn(async () => ({ ok: true, value: session })),
    touchLastSeen: vi.fn(async () => ({ ok: true, value: activeSession })),
    expireIfNeeded: vi.fn(async () => ({ ok: true, value: session })),
  }
  const resolve = vi.fn(async (_ctx, _deps, input) => ({
    ok: true as const,
    principal: {
      userId,
      accountState: "enabled" as const,
      onboardingState: "completed" as const,
      locale: "en",
      identityLinkId: "link",
      authenticatedAt: now,
    },
    identity: {
      issuer: input.identity.issuer,
      subject: input.identity.subject,
      connection: input.identity.connection,
    },
    securityVersion: 3,
  }))
  const deps = {
    loadConfig: () => config,
    getDatabase: async () => ({}),
    createRepositories: () => ({
      identityLinks: {},
      users: {},
      mobileDeviceSessions,
    }),
    validateAccessToken: async () => ({
      identity: {
        issuer: "https://tenant.auth0.test",
        subject: "auth0|UUID-like-11111111-1111-4111-8111-111111111111",
        connection: "jnbk-db",
        authenticatedAt: now,
      },
      scopes: new Set(["read:self"]),
    }),
    resolvePrincipal: resolve,
    now: () => now,
  } as unknown as MobileRouteContextDependencies
  return { deps, mobileDeviceSessions, resolve }
}

function request(deviceSession = activeSession.deviceSessionId) {
  const headers = new Headers({ authorization: "Bearer opaque.jwt.token" })
  if (deviceSession) headers.set("x-jnbk-device-session", deviceSession)
  return new Request("http://localhost:3000/api/v1/me", { headers })
}

describe("mobile route context", () => {
  it("maps token issuer to exact identity issuer and preserves opaque subject", async () => {
    const fixture = dependencies()
    const result = await getMobileBearerPrincipalContext(
      request(),
      "request-mobile",
      fixture.deps
    )
    expect(result.ok).toBe(true)
    expect(fixture.resolve.mock.calls[0]![2].identity).toMatchObject({
      issuer: "https://tenant.auth0.test",
      subject: "auth0|UUID-like-11111111-1111-4111-8111-111111111111",
      connection: "jnbk-db",
    })
  })

  it("fails closed while the mobile feature flag is disabled", async () => {
    const fixture = dependencies()
    const disabled = {
      ...fixture.deps,
      loadConfig: () => ({ ...config, auth0: { ...config.auth0, mobileApiEnabled: false } }),
    } as MobileRouteContextDependencies
    expect(
      await getMobileBearerPrincipalContext(request(), "request-mobile", disabled)
    ).toMatchObject({ ok: false, code: "FEATURE_UNAVAILABLE" })
  })

  it.each([
    [null, "AUTHENTICATION_REQUIRED"],
    ["bad", "AUTHENTICATION_INVALID"],
  ])("classifies missing/malformed device header", async (header, code) => {
    const fixture = dependencies()
    const result = await getMobileProtectedRouteContext(
      request(header ?? ""),
      "request-mobile",
      fixture.deps
    )
    expect(result).toMatchObject({ ok: false, code })
  })

  it.each([
    [null, "unknown"],
    [{ ...activeSession, status: "revoked" }, "revoked"],
    [{ ...activeSession, status: "rotated" }, "rotated"],
    [{ ...activeSession, securityVersion: 2 }, "security mismatch"],
    [{ ...activeSession, idleExpiresAt: now }, "idle expiry"],
    [{ ...activeSession, absoluteExpiresAt: now }, "absolute expiry"],
  ])("denies %s session as SESSION_REVOKED", async (session, _label) => {
    void _label
    const fixture = dependencies(session)
    expect(
      await getMobileProtectedRouteContext(
        request(),
        "request-mobile",
        fixture.deps
      )
    ).toMatchObject({ ok: false, code: "SESSION_REVOKED" })
  })

  it("validates an owned active matching-version session without touching it", async () => {
    const fixture = dependencies()
    const result = await getMobileProtectedRouteContext(
      request(),
      "request-mobile",
      fixture.deps
    )
    expect(result).toMatchObject({
      ok: true,
      securityVersion: 3,
      deviceSession: { status: "active" },
    })
    expect(fixture.mobileDeviceSessions.touchLastSeen).not.toHaveBeenCalled()
  })
})
