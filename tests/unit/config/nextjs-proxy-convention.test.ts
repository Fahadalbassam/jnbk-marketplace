import { createRequire } from "node:module"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { AdminProxyConfig } from "@/lib/config/load-admin-proxy-config"

const require = createRequire(import.meta.url)
const { unstable_doesMiddlewareMatch } = require(
  "next/dist/experimental/testing/server/middleware-testing-utils.js"
) as {
  unstable_doesMiddlewareMatch: (args: {
    config: { matcher?: string[] }
    url: string
  }) => boolean
}

const handleAuthProxyRequest = vi.fn()
const handleLocaleProxyRequest = vi.fn()
const loadAdminProxyConfig = vi.fn()

vi.mock("@/lib/auth/auth0-proxy", () => ({
  handleAuthProxyRequest: (...args: unknown[]) => handleAuthProxyRequest(...args),
}))

vi.mock("@/lib/config/load-admin-proxy-config", () => ({
  loadAdminProxyConfig: (...args: unknown[]) => loadAdminProxyConfig(...args),
}))

vi.mock("@/lib/admin/admin-host-proxy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/admin/admin-host-proxy")>()

  return {
    handleAdminHostProxyRequest: vi.fn(
      (...args: Parameters<typeof actual.handleAdminHostProxyRequest>) =>
        actual.handleAdminHostProxyRequest(...args)
    ),
  }
})

vi.mock("@/lib/i18n/locale-proxy", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/i18n/locale-proxy")>()

  return {
    ...actual,
    handleLocaleProxyRequest: (...args: unknown[]) =>
      handleLocaleProxyRequest(...args),
  }
})

const { handleAdminHostProxyRequest } = await import("@/lib/admin/admin-host-proxy")

const repoRoot = resolve(import.meta.dirname, "../../..")

function createRequest(url: string, headers?: Record<string, string>) {
  return new NextRequest(new URL(url), { headers })
}

function createPublicDevConfig(): AdminProxyConfig {
  return {
    runtime: { appEnv: "development" },
    hosts: {
      publicOrigin: "http://localhost:3000",
      allowedTargetOrigins: [],
      adminOrigin: "https://admin.jnbk.sa",
      localDevelopmentOrigins: [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
      ],
    },
    trustedProxy: { enabled: false },
  }
}

function createProductionConfig(): AdminProxyConfig {
  return {
    runtime: { appEnv: "production" },
    hosts: {
      publicOrigin: "https://jnbk.sa",
      allowedTargetOrigins: [],
      adminOrigin: "https://admin.jnbk.sa",
      localDevelopmentOrigins: [],
    },
    trustedProxy: {
      enabled: true,
      requiredIngressMarker: "edge",
    },
  }
}

describe("Next.js proxy convention", () => {
  beforeEach(() => {
    handleAuthProxyRequest.mockReset()
    handleLocaleProxyRequest.mockReset()
    vi.mocked(handleAdminHostProxyRequest).mockClear()
    loadAdminProxyConfig.mockReset()
    loadAdminProxyConfig.mockReturnValue(createPublicDevConfig())
    handleAuthProxyRequest.mockResolvedValue(new Response("auth", { status: 302 }))
    handleLocaleProxyRequest.mockReturnValue(new Response("locale", { status: 200 }))
  })

  it("uses root proxy.ts as the sole request boundary", () => {
    expect(existsSync(resolve(repoRoot, "proxy.ts"))).toBe(true)
    expect(existsSync(resolve(repoRoot, "middleware.ts"))).toBe(false)
  })

  it("exports the proxy function from root proxy.ts", async () => {
    const source = readFileSync(resolve(repoRoot, "proxy.ts"), "utf8")

    expect(source).toMatch(/export\s+async\s+function\s+proxy\s*\(/)
    expect(source).not.toMatch(/export\s+.*function\s+middleware\s*\(/)

    const { proxy } = await import("@/proxy")
    expect(typeof proxy).toBe("function")
  })

  it("matches customer and admin API paths through the exported matcher", async () => {
    const { config } = await import("@/proxy")

    expect(config.matcher).toEqual([
      "/auth/:path*",
      "/admin-auth/:path*",
      "/api/:path*",
      "/((?!_next/static(?:/|$)|_next/image(?:/|$)|favicon[.]ico$|api(?:/|$)).*)",
    ])

    for (const path of [
      "/api/v1/me",
      "/api/internal/dev/auth-proof",
      "/api/admin/v1/overview",
      "/auth/login",
      "/admin-auth/login",
      "/en",
      "/Brand/JNBKLoaderLight.gif",
    ]) {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          url: `https://admin.jnbk.sa${path}`,
        })
      ).toBe(true)
    }

    for (const path of [
      "/_next/static/chunks/main.js",
      "/_next/image",
      "/favicon.ico",
    ]) {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          url: `https://jnbk.sa${path}`,
        })
      ).toBe(false)
    }
  })

  it("limits matcher bypasses to exact framework and API namespaces", async () => {
    const { config } = await import("@/proxy")

    for (const path of [
      "/apiary",
      "/apix",
      "/api-admin",
      "/_next/staticx",
      "/_next/imagex",
      "/faviconXico",
      "/favicon.ico/x",
    ]) {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          url: `https://admin.jnbk.sa${path}`,
        })
      ).toBe(true)
    }

    for (const path of [
      "/_next/static/chunks/main.js",
      "/_next/image",
      "/favicon.ico",
    ]) {
      expect(
        unstable_doesMiddlewareMatch({
          config,
          url: `https://admin.jnbk.sa${path}`,
        })
      ).toBe(false)
    }
  })

  it("preserves documented execution order through routing behavior", async () => {
    const { proxy, config } = await import("@/proxy")

    await proxy(createRequest("http://localhost:3000/auth/login"))
    expect(handleAdminHostProxyRequest).toHaveBeenCalledTimes(1)
    expect(handleAuthProxyRequest).toHaveBeenCalledTimes(1)
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()

    handleAuthProxyRequest.mockClear()
    vi.mocked(handleAdminHostProxyRequest).mockClear()
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())

    const blockedAuth = await proxy(
      createRequest("https://admin.jnbk.sa/auth/login", {
        host: "admin.jnbk.sa",
        "x-jnbk-ingress": "edge",
      })
    )
    expect(handleAdminHostProxyRequest).toHaveBeenCalledTimes(1)
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(blockedAuth.status).toBe(404)

    vi.mocked(handleAdminHostProxyRequest).mockClear()
    loadAdminProxyConfig.mockReturnValue(createPublicDevConfig())

    const apiResponse = await proxy(
      createRequest("http://localhost:3000/api/internal/dev/auth-proof")
    )
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
    expect(apiResponse.headers.get("x-middleware-next")).toBe("1")

    const assetResponse = await proxy(
      createRequest("http://localhost:3000/Brand/JNBKLoaderLight.gif")
    )
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
    expect(assetResponse.headers.get("x-middleware-next")).toBe("1")

    await proxy(createRequest("http://localhost:3000/en"))
    expect(handleLocaleProxyRequest).toHaveBeenCalledTimes(1)

    expect(config.matcher).toEqual(
      expect.arrayContaining([
        "/auth/:path*",
        "/admin-auth/:path*",
        "/api/:path*",
      ])
    )
  })
})
