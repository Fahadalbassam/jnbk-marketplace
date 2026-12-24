import { describe, expect, it, vi } from "vitest"

import {
  createAuth0Client,
  getAuth0ClientStatus,
  resetAuth0ClientCache,
  setAuth0ClientFactoryForTests,
  tryCreateAuth0Client,
} from "@/lib/auth/auth0-client"
import { toAuth0ClientOptions } from "@/lib/auth/auth0-config"
import { AuthBoundaryError } from "@/lib/auth/auth-errors"
import {
  getAuthRouteProxyStatus,
  shouldMountAuth0Proxy,
} from "@/lib/auth/auth0-proxy"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"

const enabledConfig: EnabledAuth0Config = {
  enabled: true,
  domain: "tenant.auth0.com",
  issuerBaseUrl: "https://tenant.auth0.com",
  clientId: "client",
  clientSecret: "secret",
  appBaseUrl: "http://localhost:3000",
  audience: "https://api.jnbk.sa",
  secret: "a".repeat(32),
  mobileClientId: "mobile",
  tokenClockToleranceSeconds: 60,
  loginEnabled: false,
  mobileApiEnabled: false,
  connectionClaimNamespace: "https://jnbk.sa/claims/connection",
  allowedConnections: ["jnbk-test-db"],
}

describe("auth0 client boundary", () => {
  it("reports disabled status without constructing a client", () => {
    expect(getAuth0ClientStatus({ enabled: false })).toBe("disabled")
    expect(tryCreateAuth0Client({ enabled: false })).toBeNull()
  })

  it("does not construct a client on module import", () => {
    const factory = vi.fn(() => ({ middleware: vi.fn() }))
    setAuth0ClientFactoryForTests(factory as never)
    resetAuth0ClientCache()

    expect(factory).not.toHaveBeenCalled()
  })

  it("constructs a client only when explicitly requested", () => {
    const factory = vi.fn(() => ({ middleware: vi.fn() }))
    setAuth0ClientFactoryForTests(factory as never)
    resetAuth0ClientCache()

    createAuth0Client(enabledConfig)
    expect(factory).toHaveBeenCalledTimes(1)

    createAuth0Client(enabledConfig)
    expect(factory).toHaveBeenCalledTimes(1)
  })

  it("throws when Auth0 is disabled", () => {
    expect(() => createAuth0Client({ enabled: false })).toThrow(AuthBoundaryError)
  })

  it("activates proxy status when Auth0 is enabled", () => {
    expect(getAuthRouteProxyStatus(enabledConfig)).toBe("active")
    expect(shouldMountAuth0Proxy(enabledConfig)).toBe(true)
    expect(getAuthRouteProxyStatus({ enabled: false })).toBe("inactive")
    expect(shouldMountAuth0Proxy({ enabled: false })).toBe(false)
  })

  it("disables optional SDK token and connected-account endpoints", () => {
    const options = toAuth0ClientOptions(enabledConfig)

    expect(options.enableAccessTokenEndpoint).toBe(false)
    expect(options.enableConnectAccountEndpoint).toBe(false)
    expect(options.logoutStrategy).toBe("v2")
    expect(options.includeIdTokenHintInOIDCLogoutUrl).toBe(false)
    expect(options.routes).toEqual({
      login: "/auth/login",
      logout: "/auth/logout",
      callback: "/auth/callback",
      profile: "/auth/profile",
    })
  })
})
