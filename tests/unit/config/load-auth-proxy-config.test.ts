import { describe, expect, it } from "vitest"

import { loadAuthProxyConfig } from "@/lib/config/load-auth-proxy-config"
import { ConfigValidationError } from "@/lib/config/errors"

const authProxyEnv = {
  NODE_ENV: "development",
  APP_ENV: "development",
  AUTH0_ENABLED: "true",
  AUTH0_ISSUER_BASE_URL: "https://tenant.auth0.com",
  AUTH0_WEB_CLIENT_ID: "web-client",
  AUTH0_WEB_CLIENT_SECRET: "web-secret",
  AUTH0_WEB_APP_BASE_URL: "http://localhost:3000",
  AUTH0_API_AUDIENCE: "https://api.jnbk.sa",
  AUTH0_SECRET: "z".repeat(32),
  AUTH0_MOBILE_CLIENT_ID: "mobile-client",
  AUTH0_ALLOWED_CONNECTIONS: "jnbk-test-db",
} as const

describe("loadAuthProxyConfig", () => {
  it("loads enabled Auth0 configuration without marketplace or MongoDB fields", () => {
    const config = loadAuthProxyConfig({ ...authProxyEnv })

    expect(config.auth0.enabled).toBe(true)
    if (config.auth0.enabled) {
      expect(config.auth0.appBaseUrl).toBe("http://localhost:3000")
    }
    expect(config.runtime.appEnv).toBe("development")
  })

  it("loads disabled Auth0 configuration without unrelated integration fields", () => {
    const config = loadAuthProxyConfig({
      NODE_ENV: "development",
      APP_ENV: "development",
      AUTH0_ENABLED: "false",
    })

    expect(config.auth0.enabled).toBe(false)
  })

  it("rejects incomplete Auth0 configuration when enabled", () => {
    expect(() =>
      loadAuthProxyConfig({
        NODE_ENV: "development",
        APP_ENV: "development",
        AUTH0_ENABLED: "true",
      })
    ).toThrow(ConfigValidationError)
  })

  it("does not require MongoDB or marketplace integration fields", () => {
    expect(() =>
      loadAuthProxyConfig({
        ...authProxyEnv,
      })
    ).not.toThrow()
  })
})
