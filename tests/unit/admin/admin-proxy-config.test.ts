import { describe, expect, it } from "vitest"

import {
  loadAdminProxyConfig,
  type AdminProxyConfig,
} from "@/lib/config/load-admin-proxy-config"
import { ConfigValidationError } from "@/lib/config/errors"
import { validateTargetHost } from "@/lib/security/request-origin/trusted-host"

const baseEnv = {
  APP_ENV: "development",
  APP_ORIGIN: "http://localhost:3000",
  ADMIN_HOST: "https://admin.jnbk.sa",
} as const

function expectConfigError(fn: () => AdminProxyConfig, key: string) {
  try {
    fn()
    expect.fail("Expected configuration validation to fail")
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigValidationError)
    expect((error as ConfigValidationError).message).toContain(key)
    expect((error as ConfigValidationError).message).not.toMatch(
      /admin\.jnbk\.sa|localhost:3000|secret|password|token/i
    )
  }
}

describe("loadAdminProxyConfig", () => {
  it("parses exact public and admin origins", () => {
    const config = loadAdminProxyConfig({
      ...baseEnv,
      JNBK_TRUSTED_PROXY_ENABLED: "false",
    })

    expect(config.hosts.publicOrigin).toBe("http://localhost:3000")
    expect(config.hosts.adminOrigin).toBe("https://admin.jnbk.sa")
    expect(config.trustedProxy.enabled).toBe(false)
  })

  it("rejects origins with paths, credentials, query strings, and fragments", () => {
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          ...baseEnv,
          APP_ORIGIN: "http://localhost:3000/dashboard",
        }),
      "APP_ORIGIN"
    )
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          ...baseEnv,
          APP_ORIGIN: "http://placeholder:placeholder@localhost:3000",
        }),
      "APP_ORIGIN"
    )
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          ...baseEnv,
          ADMIN_HOST: "https://admin.jnbk.sa?x=1",
        }),
      "ADMIN_HOST"
    )
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          ...baseEnv,
          ADMIN_HOST: "https://admin.jnbk.sa#fragment",
        }),
      "ADMIN_HOST"
    )
  })

  it("rejects production HTTP origins", () => {
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          APP_ENV: "production",
          APP_ORIGIN: "http://jnbk.sa",
          ADMIN_HOST: "https://admin.jnbk.sa",
          JNBK_TRUSTED_PROXY_ENABLED: "true",
          JNBK_TRUSTED_PROXY_INGRESS_MARKER: "edge",
        }),
      "APP_ORIGIN"
    )
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          APP_ENV: "production",
          APP_ORIGIN: "https://jnbk.sa",
          ADMIN_HOST: "http://admin.jnbk.sa",
          JNBK_TRUSTED_PROXY_ENABLED: "true",
          JNBK_TRUSTED_PROXY_INGRESS_MARKER: "edge",
        }),
      "ADMIN_HOST"
    )
  })

  it("rejects production loopback authorities", () => {
    for (const appOrigin of ["https://localhost", "https://127.0.0.1"]) {
      expectConfigError(
        () =>
          loadAdminProxyConfig({
            APP_ENV: "production",
            APP_ORIGIN: appOrigin,
            ADMIN_HOST: "https://admin.jnbk.sa",
            JNBK_TRUSTED_PROXY_ENABLED: "true",
            JNBK_TRUSTED_PROXY_INGRESS_MARKER: "edge",
          }),
        "APP_ORIGIN"
      )
    }

    expectConfigError(
      () =>
        loadAdminProxyConfig({
          APP_ENV: "production",
          APP_ORIGIN: "https://jnbk.sa",
          ADMIN_HOST: "https://127.0.0.1",
          JNBK_TRUSTED_PROXY_ENABLED: "true",
          JNBK_TRUSTED_PROXY_INGRESS_MARKER: "edge",
        }),
      "ADMIN_HOST"
    )
  })

  it("rejects unsupported Host authority forms at config load", () => {
    for (const adminHost of [
      "https://admin.jnbk.sa.",
      "https://[::1]",
      "https://[2001:db8::1]",
    ]) {
      expectConfigError(
        () =>
          loadAdminProxyConfig({
            ...baseEnv,
            ADMIN_HOST: adminHost,
          }),
        "ADMIN_HOST"
      )
    }
  })

  it("rejects Admin authority overlap with public authorities", () => {
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          APP_ENV: "production",
          APP_ORIGIN: "https://jnbk.sa",
          ADMIN_HOST: "https://jnbk.sa:443",
          JNBK_TRUSTED_PROXY_ENABLED: "true",
          JNBK_TRUSTED_PROXY_INGRESS_MARKER: "edge",
        }),
      "ADMIN_HOST"
    )

    expectConfigError(
      () =>
        loadAdminProxyConfig({
          ...baseEnv,
          ADMIN_HOST: "http://127.0.0.1:3000",
        }),
      "ADMIN_HOST"
    )
  })

  it("rejects cross-scheme overlap by normalized Host authority", () => {
    for (const appOrigin of [
      "http://localhost:3000",
      "http://LOCALHOST:3000",
    ]) {
      expectConfigError(
        () =>
          loadAdminProxyConfig({
            APP_ENV: "development",
            APP_ORIGIN: appOrigin,
            ADMIN_HOST: "https://localhost:3000",
          }),
        "ADMIN_HOST"
      )
    }
  })

  it.each([
    ["bare default authority", "http://example.test", "https://EXAMPLE.test"],
    [
      "explicit HTTPS default port",
      "http://example.test:443",
      "https://EXAMPLE.test",
    ],
    [
      "explicit HTTP default port",
      "http://example.test",
      "https://EXAMPLE.test:80",
    ],
  ])("rejects overlapping %s across schemes", (_case, appOrigin, adminHost) => {
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          APP_ENV: "development",
          APP_ORIGIN: appOrigin,
          ADMIN_HOST: adminHost,
        }),
      "ADMIN_HOST"
    )
  })

  it.each([
    ["http://localhost:3000", "https://localhost:3001"],
    ["http://example.test", "https://example.test:8443"],
    ["http://example.test:8080", "https://example.test"],
  ])(
    "accepts distinct local Host authorities %s and %s",
    (appOrigin, adminHost) => {
      const config = loadAdminProxyConfig({
        APP_ENV: "development",
        APP_ORIGIN: appOrigin,
        ADMIN_HOST: adminHost,
      })

      expect(config.hosts.publicOrigin).toBe(new URL(appOrigin).origin)
      expect(config.hosts.adminOrigin).toBe(new URL(adminHost).origin)
    }
  )

  it("keeps development and test trusted-proxy behavior explicit", () => {
    const development = loadAdminProxyConfig({
      ...baseEnv,
      APP_ENV: "development",
    })
    const test = loadAdminProxyConfig({
      ...baseEnv,
      APP_ENV: "test",
    })

    expect(development.trustedProxy.enabled).toBe(false)
    expect(test.trustedProxy.enabled).toBe(false)
    expect(development.hosts.localDevelopmentOrigins).toContain(
      "http://localhost:3000"
    )
    expect(test.hosts.localDevelopmentOrigins).toContain("http://localhost:3000")
  })

  it("fails closed for production trusted proxy without ingress marker", () => {
    expectConfigError(
      () =>
        loadAdminProxyConfig({
          APP_ENV: "production",
          APP_ORIGIN: "https://jnbk.sa",
          ADMIN_HOST: "https://admin.jnbk.sa",
          JNBK_TRUSTED_PROXY_ENABLED: "true",
        }),
      "JNBK_TRUSTED_PROXY_INGRESS_MARKER"
    )
  })

  it("rejects ambiguous or non-token ingress markers", () => {
    for (const marker of ["   ", "edge, edge", "edge marker", "edge\u0007"]) {
      expectConfigError(
        () =>
          loadAdminProxyConfig({
            APP_ENV: "production",
            APP_ORIGIN: "https://jnbk.sa",
            ADMIN_HOST: "https://admin.jnbk.sa",
            JNBK_TRUSTED_PROXY_ENABLED: "true",
            JNBK_TRUSTED_PROXY_INGRESS_MARKER: marker,
          }),
        "JNBK_TRUSTED_PROXY_INGRESS_MARKER"
      )
    }
  })

  it("does not allow unknown hosts when admin host is missing", () => {
    const config = loadAdminProxyConfig({
      APP_ENV: "production",
      APP_ORIGIN: "https://jnbk.sa",
      JNBK_TRUSTED_PROXY_ENABLED: "true",
      JNBK_TRUSTED_PROXY_INGRESS_MARKER: "edge",
    })

    const result = validateTargetHost(
      "unknown.example",
      null,
      "https",
      config.hosts
    )

    expect(result).toEqual({ ok: false, reason: "not_allowlisted" })
  })
})
