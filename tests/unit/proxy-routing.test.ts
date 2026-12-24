import { createRequire } from "node:module"

import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { LOCALE_REQUEST_HEADER } from "@/lib/i18n/constants"
import {
  buildLocaleRequestHeaders,
  shouldBypassLocaleProxy,
} from "@/lib/i18n/locale-proxy"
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

function createRequest(url: string, headers?: Record<string, string>) {
  return new NextRequest(new URL(url), {
    headers,
  })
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

describe("shouldBypassLocaleProxy", () => {
  it.each([
    "/Brand/JNBKLoaderLight.gif",
    "/images/sample.png",
    "/fonts/inter.woff2",
    "/site.webmanifest",
    "/sitemap.xml",
    "/robots.txt",
    "/favicon.ico",
    "/_next/static/chunks/main.js",
    "/_next/image?url=%2Flogo.png",
    "/api",
    "/api/",
    "/api/v1",
    "/api/internal/dev/auth-proof",
  ])("bypasses localization for %s", (pathname) => {
    expect(shouldBypassLocaleProxy(pathname)).toBe(true)
  })

  it.each(["/", "/en", "/ar", "/about", "/shop"])(
    "does not bypass localization for %s",
    (pathname) => {
      expect(shouldBypassLocaleProxy(pathname)).toBe(false)
    }
  )
})

describe("proxy routing", () => {
  beforeEach(() => {
    handleAuthProxyRequest.mockReset()
    handleLocaleProxyRequest.mockReset()
    vi.mocked(handleAdminHostProxyRequest).mockClear()
    loadAdminProxyConfig.mockReset()
    loadAdminProxyConfig.mockReturnValue(createPublicDevConfig())
    handleAuthProxyRequest.mockResolvedValue(new Response("auth", { status: 302 }))
    handleLocaleProxyRequest.mockReturnValue(new Response("locale", { status: 200 }))
  })

  it("contains admin-host exact /auth before public auth handling", async () => {
    const { proxy } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())
    const request = createRequest("https://admin.jnbk.sa/auth", {
      host: "admin.jnbk.sa",
      "x-jnbk-ingress": "edge",
    })

    const response = await proxy(request)

    expect(handleAdminHostProxyRequest).toHaveBeenCalledWith(request)
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(response.status).toBe(404)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow")
  })

  it("delegates public exact /auth to Auth0 after containment preflight", async () => {
    const { proxy, config } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())
    const request = createRequest("https://jnbk.sa/auth", {
      host: "jnbk.sa",
      "x-jnbk-ingress": "edge",
    })

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: request.url,
      })
    ).toBe(true)

    const response = await proxy(request)

    expect(handleAdminHostProxyRequest).toHaveBeenCalledTimes(1)
    expect(handleAdminHostProxyRequest).toHaveBeenCalledWith(request)
    expect(handleAuthProxyRequest).toHaveBeenCalledTimes(1)
    expect(handleAuthProxyRequest).toHaveBeenCalledWith(request)
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
    expect(
      vi.mocked(handleAdminHostProxyRequest).mock.invocationCallOrder[0]
    ).toBeLessThan(handleAuthProxyRequest.mock.invocationCallOrder[0]!)
    expect(response.status).toBe(302)
  })

  it("delegates /auth/login to Auth0 before locale handling", async () => {
    const { proxy } = await import("@/proxy")
    const request = createRequest("http://localhost:3000/auth/login")

    const response = await proxy(request)

    expect(handleAdminHostProxyRequest).toHaveBeenCalledWith(request)
    expect(handleAuthProxyRequest).toHaveBeenCalledWith(request)
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
    expect(response.status).toBe(302)
  })

  it("delegates /auth/logout to Auth0 before locale handling", async () => {
    const { proxy } = await import("@/proxy")
    const request = createRequest("http://localhost:3000/auth/logout")

    await proxy(request)

    expect(handleAuthProxyRequest).toHaveBeenCalledWith(request)
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
  })

  it("bypasses localization for API routes", async () => {
    const { proxy } = await import("@/proxy")
    const request = createRequest("http://localhost:3000/api/internal/dev/auth-proof")

    const response = await proxy(request)

    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-next")).toBe("1")
  })

  it("bypasses localization for public static assets", async () => {
    const { proxy } = await import("@/proxy")

    for (const path of [
      "/Brand/JNBKLoaderLight.gif",
      "/images/sample.png",
      "/fonts/inter.woff2",
    ]) {
      const response = await proxy(createRequest(`http://localhost:3000${path}`))

      expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
      expect(response.status).toBe(200)
      expect(response.headers.get("x-middleware-next")).toBe("1")
    }
  })

  it("bypasses localization for Next.js internal asset paths", async () => {
    const { proxy } = await import("@/proxy")

    for (const path of [
      "/_next/static/chunks/main.js",
      "/_next/image?url=%2Flogo.png",
    ]) {
      const response = await proxy(createRequest(`http://localhost:3000${path}`))

      expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
      expect(response.status).toBe(200)
      expect(response.headers.get("x-middleware-next")).toBe("1")
    }
  })

  it("continues locale handling for public application routes", async () => {
    const { proxy } = await import("@/proxy")
    const request = createRequest("http://localhost:3000/en")

    await proxy(request)

    expect(handleAdminHostProxyRequest).toHaveBeenCalledWith(request)
    expect(handleLocaleProxyRequest).toHaveBeenCalledWith(request)
  })

  it("contains admin-host customer API through the root proxy", async () => {
    const { proxy, config } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://admin.jnbk.sa/api/v1/me",
      })
    ).toBe(true)

    const response = await proxy(
      createRequest("https://admin.jnbk.sa/api/v1/me", {
        host: "admin.jnbk.sa",
        "x-jnbk-ingress": "edge",
      })
    )

    expect(response.status).toBe(404)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow")
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
  })

  it("contains admin-host internal API through the root proxy", async () => {
    const { proxy, config } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://admin.jnbk.sa/api/internal/dev/auth-proof",
      })
    ).toBe(true)

    const response = await proxy(
      createRequest("https://admin.jnbk.sa/api/internal/dev/auth-proof", {
        host: "admin.jnbk.sa",
        "x-jnbk-ingress": "edge",
      })
    )

    expect(response.status).toBe(404)
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
  })

  it("pass-through public customer API after containment preflight", async () => {
    const { proxy, config } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://jnbk.sa/api/v1/me",
      })
    ).toBe(true)

    const response = await proxy(
      createRequest("https://jnbk.sa/api/v1/me", {
        host: "jnbk.sa",
        "x-jnbk-ingress": "edge",
      })
    )

    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-next")).toBe("1")
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
  })

  it("pass-through public internal API after containment preflight", async () => {
    const { proxy, config } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://jnbk.sa/api/internal/dev/auth-proof",
      })
    ).toBe(true)

    const response = await proxy(
      createRequest("https://jnbk.sa/api/internal/dev/auth-proof", {
        host: "jnbk.sa",
        "x-jnbk-ingress": "edge",
      })
    )

    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-next")).toBe("1")
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
  })

  it("contains admin-host exact /api through the root proxy", async () => {
    const { proxy, config } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://admin.jnbk.sa/api",
      })
    ).toBe(true)

    const response = await proxy(
      createRequest("https://admin.jnbk.sa/api", {
        host: "admin.jnbk.sa",
        "x-jnbk-ingress": "edge",
      })
    )

    expect(response.status).toBe(404)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow")
    expect(response.headers.get("x-middleware-rewrite")).toBeNull()
    expect(response.headers.get("x-middleware-next")).toBeNull()
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
  })

  it("pass-through public exact /api after containment preflight", async () => {
    const { proxy, config } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())

    expect(
      unstable_doesMiddlewareMatch({
        config,
        url: "https://jnbk.sa/api",
      })
    ).toBe(true)

    const response = await proxy(
      createRequest("https://jnbk.sa/api", {
        host: "jnbk.sa",
        "x-jnbk-ingress": "edge",
      })
    )

    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-next")).toBe("1")
    expect(response.headers.get("x-middleware-rewrite")).toBeNull()
    expect(handleAuthProxyRequest).not.toHaveBeenCalled()
    expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
  })

  it.each([
    "/auth/login.js",
    "/admin-auth/login.css",
    "/admin-console/en/x.json",
    "/en/x.js",
    "/ar/x.css",
    "/api/v1/foo.js",
  ])(
    "denies admin-host reserved namespace with static extension %s through root proxy",
    async (pathname) => {
      const { proxy } = await import("@/proxy")
      loadAdminProxyConfig.mockReturnValue(createProductionConfig())

      const response = await proxy(
        createRequest(`https://admin.jnbk.sa${pathname}`, {
          host: "admin.jnbk.sa",
          "x-jnbk-ingress": "edge",
        })
      )

      expect(response.status).toBe(404)
      expect(response.headers.get("Cache-Control")).toBe("no-store")
      expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow")
      expect(response.headers.get("x-middleware-next")).toBeNull()
      expect(handleAuthProxyRequest).not.toHaveBeenCalled()
      expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
    }
  )

  it("preserves admin-host framework static pass-through through root proxy", async () => {
    const { proxy } = await import("@/proxy")
    loadAdminProxyConfig.mockReturnValue(createProductionConfig())

    for (const path of [
      "/_next/static/chunks/main.js",
      "/_next/image?url=%2Flogo.png",
      "/favicon.ico",
    ]) {
      const response = await proxy(
        createRequest(`https://admin.jnbk.sa${path}`, {
          host: "admin.jnbk.sa",
          "x-jnbk-ingress": "edge",
        })
      )

      expect(response.status).toBe(200)
      expect(response.headers.get("x-middleware-next")).toBe("1")
      expect(handleAuthProxyRequest).not.toHaveBeenCalled()
      expect(handleLocaleProxyRequest).not.toHaveBeenCalled()
    }
  })
})

describe("buildLocaleRequestHeaders", () => {
  it("overwrites spoofed locale headers using only supported route locales", () => {
    const request = createRequest("http://localhost:3000/en", {
      [LOCALE_REQUEST_HEADER]: "ar",
    })

    const headers = buildLocaleRequestHeaders(request, "en")

    expect(headers.get(LOCALE_REQUEST_HEADER)).toBe("en")
  })

  it("keeps Arabic locale headers for /ar routes", () => {
    const request = createRequest("http://localhost:3000/ar", {
      [LOCALE_REQUEST_HEADER]: "en",
    })

    const headers = buildLocaleRequestHeaders(request, "ar")

    expect(headers.get(LOCALE_REQUEST_HEADER)).toBe("ar")
  })
})
