import { NextRequest, NextResponse } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { LOCALE_REQUEST_HEADER } from "@/lib/i18n/constants"
import { LOCALE_COOKIE_KEY } from "@/lib/i18n/constants"
import {
  loadAdminProxyConfig,
  type AdminProxyConfig,
} from "@/lib/config/load-admin-proxy-config"
import { ConfigValidationError } from "@/lib/config/errors"
import { handleAdminHostProxyRequest } from "@/lib/admin/admin-host-proxy"

function createConfig(
  overrides: Partial<AdminProxyConfig> = {}
): AdminProxyConfig {
  return {
    runtime: { appEnv: "development" },
    hosts: {
      publicOrigin: "http://localhost:3000",
      allowedTargetOrigins: [],
      adminOrigin: "https://admin.jnbk.sa",
      localDevelopmentOrigins: ["http://localhost:3000", "http://127.0.0.1:3000"],
    },
    trustedProxy: {
      enabled: false,
    },
    ...overrides,
  }
}

function createProductionAdminConfig(
  overrides: Partial<AdminProxyConfig> = {}
): AdminProxyConfig {
  return createConfig({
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
    ...overrides,
  })
}

function adminHeaders(
  extra: Record<string, string> = {}
): Record<string, string> {
  return {
    host: "admin.jnbk.sa",
    "x-jnbk-ingress": "edge",
    ...extra,
  }
}

function createRequest(
  url: string,
  headers?: Record<string, string>
): NextRequest {
  return new NextRequest(new URL(url), { headers })
}

function expectDenialHeaders(response: Response) {
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow")
}

describe("handleAdminHostProxyRequest", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("returns null for exact public host on ordinary routes", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("http://localhost:3000/en"),
      {
        loadAdminProxyConfig: () => createConfig(),
      }
    )

    expect(response).toBeNull()
  })

  it("allows an equivalent framework forwarded host for configured localhost", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("http://localhost:3000/en", {
        host: "localhost:3000",
        "x-forwarded-host": "localhost:3000",
      }),
      {
        loadAdminProxyConfig: () => createConfig(),
      }
    )

    expect(response).toBeNull()
  })

  it("accepts equivalent production Host and forwarded Host authority", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://jnbk.sa/en", {
        host: "jnbk.sa",
        "x-forwarded-host": "JNBK.SA:443",
        "x-jnbk-ingress": "edge",
      }),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response).toBeNull()
  })

  it("recognizes exact admin host and rewrites root to English by default", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/", adminHeaders()),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response).not.toBeNull()
    expect(response?.status).toBe(200)
    expect(response?.headers.get("x-middleware-rewrite")).toBe(
      "https://admin.jnbk.sa/admin-console/en"
    )
    expectDenialHeaders(response!)
  })

  it("validates a configured HTTPS Admin authority in local development", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/", {
        host: "admin.jnbk.sa",
      }),
      {
        loadAdminProxyConfig: () => createConfig(),
      }
    )

    expect(response?.status).toBe(200)
    expect(response?.headers.get("x-middleware-rewrite")).toBe(
      "https://admin.jnbk.sa/admin-console/en"
    )
  })

  it("fails closed before routing when public and Admin authorities overlap", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("http://localhost:3000/overview"),
      {
        loadAdminProxyConfig: () =>
          loadAdminProxyConfig({
            APP_ENV: "development",
            APP_ORIGIN: "http://localhost:3000",
            ADMIN_HOST: "https://localhost:3000",
          }),
      }
    )

    expect(response?.status).toBe(503)
    expect(response?.headers.get("x-middleware-rewrite")).toBeNull()
    expect(response?.headers.get("x-middleware-next")).toBeNull()
    expectDenialHeaders(response!)
  })

  it("prefers locale cookie over accept-language", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/overview", adminHeaders({
        cookie: `${LOCALE_COOKIE_KEY}=ar`,
        "accept-language": "en-US,en;q=0.9",
      })),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.headers.get("x-middleware-rewrite")).toBe(
      "https://admin.jnbk.sa/admin-console/ar/overview"
    )
  })

  it("resolves Arabic from accept-language", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/needs-attention", adminHeaders({
        "accept-language": "ar-SA,ar;q=0.9,en;q=0.8",
      })),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.headers.get("x-middleware-rewrite")).toBe(
      "https://admin.jnbk.sa/admin-console/ar/needs-attention"
    )
  })

  it("overwrites spoofed locale request headers", async () => {
    const rewriteSpy = vi.spyOn(NextResponse, "rewrite")

    await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/shop", adminHeaders({
        [LOCALE_REQUEST_HEADER]: "ar",
      })),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(rewriteSpy).toHaveBeenCalled()
    const init = rewriteSpy.mock.calls[0]?.[1] as
      | { request?: { headers?: Headers } }
      | undefined
    expect(init?.request?.headers?.get(LOCALE_REQUEST_HEADER)).toBe("en")

    rewriteSpy.mockRestore()
  })

  it("preserves query strings on internal rewrite", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/overview?tab=open", adminHeaders()),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.headers.get("x-middleware-rewrite")).toBe(
      "https://admin.jnbk.sa/admin-console/en/overview?tab=open"
    )
  })

  it.each([
    ["public", "http://localhost:3000/admin-console"],
    ["public", "http://localhost:3000/admin-console/overview"],
    ["admin", "https://admin.jnbk.sa/admin-console"],
    ["admin", "https://admin.jnbk.sa/admin-console/overview"],
  ])("denies direct %s /admin-console access", async (_hostKind, url) => {
    const headers = url.includes("admin.jnbk.sa")
      ? adminHeaders()
      : undefined
    const config =
      url.includes("admin.jnbk.sa")
        ? createProductionAdminConfig()
        : createConfig()
    const response = await handleAdminHostProxyRequest(createRequest(url, headers), {
      loadAdminProxyConfig: () => config,
    })

    expect(response?.status).toBe(404)
    expectDenialHeaders(response!)
  })

  it.each([
    ["public", "http://localhost:3000/admin-auth"],
    ["public", "http://localhost:3000/admin-auth/login"],
    ["admin", "https://admin.jnbk.sa/admin-auth"],
    ["admin", "https://admin.jnbk.sa/admin-auth/login"],
  ])("denies reserved %s /admin-auth access", async (_hostKind, url) => {
    const headers = url.includes("admin.jnbk.sa")
      ? adminHeaders()
      : undefined
    const config =
      url.includes("admin.jnbk.sa")
        ? createProductionAdminConfig()
        : createConfig()
    const response = await handleAdminHostProxyRequest(createRequest(url, headers), {
      loadAdminProxyConfig: () => config,
    })

    expect(response?.status).toBe(404)
    expectDenialHeaders(response!)
  })

  it("denies admin-host exact /auth before public auth can run", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/auth", adminHeaders()),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.status).toBe(404)
    expectDenialHeaders(response!)
  })

  it.each([
    ["public", "http://localhost:3000/api/admin"],
    ["public", "http://localhost:3000/api/admin/v1/overview"],
    ["admin", "https://admin.jnbk.sa/api/admin"],
    ["admin", "https://admin.jnbk.sa/api/admin/v1/overview"],
  ])("denies reserved %s /api/admin access", async (_hostKind, url) => {
    const headers = url.includes("admin.jnbk.sa")
      ? adminHeaders()
      : undefined
    const config =
      url.includes("admin.jnbk.sa")
        ? createProductionAdminConfig()
        : createConfig()
    const response = await handleAdminHostProxyRequest(createRequest(url, headers), {
      loadAdminProxyConfig: () => config,
    })

    expect(response?.status).toBe(404)
    expectDenialHeaders(response!)
  })

  it("denies customer API routes on admin host", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/api/v1/me", adminHeaders()),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.status).toBe(404)
    expectDenialHeaders(response!)
  })

  it("denies exact /api on admin host before any rewrite", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/api", adminHeaders()),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.status).toBe(404)
    expectDenialHeaders(response!)
    expect(response?.headers.get("x-middleware-next")).toBeNull()
    expect(response?.headers.get("x-middleware-rewrite")).toBeNull()
  })

  it.each(["/api/", "/api/v1", "/api/v1/foo.js"])(
    "denies admin-host API descendant %s",
    async (pathname) => {
      const response = await handleAdminHostProxyRequest(
        createRequest(`https://admin.jnbk.sa${pathname}`, adminHeaders()),
        {
          loadAdminProxyConfig: () => createProductionAdminConfig(),
        }
      )

      expect(response?.status).toBe(404)
      expectDenialHeaders(response!)
      expect(response?.headers.get("x-middleware-next")).toBeNull()
      expect(response?.headers.get("x-middleware-rewrite")).toBeNull()
    }
  )

  it.each([
    "https://admin.jnbk.sa/en",
    "https://admin.jnbk.sa/en/overview",
    "https://admin.jnbk.sa/ar",
    "https://admin.jnbk.sa/ar/overview",
  ])("denies external locale path %s", async (url) => {
    const response = await handleAdminHostProxyRequest(
      createRequest(url, adminHeaders()),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.status).toBe(404)
    expectDenialHeaders(response!)
  })

  it.each([
    ["malformed host", { host: "eviljnbk.sa" }],
    ["comma-separated forwarded host", { host: "localhost:3000", "x-forwarded-host": "a, b" }],
    ["mismatched forwarded host", { host: "localhost:3000", "x-forwarded-host": "evil.example" }],
  ])("returns 400 for %s", async (_label, headers) => {
    const response = await handleAdminHostProxyRequest(
      createRequest("http://localhost:3000/en", headers),
      {
        loadAdminProxyConfig: () => createConfig(),
      }
    )

    expect(response?.status).toBe(400)
    expectDenialHeaders(response!)
  })

  it.each([
    "ADMIN.JNBK.SA",
    "admin.jnbk.sa:443",
    "ADMIN.JNBK.SA:443",
  ])("accepts exact admin authority %s", async (host) => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/", {
        host,
        "x-jnbk-ingress": "edge",
      }),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.status).toBe(200)
    expect(response?.headers.get("x-middleware-rewrite")).toBe(
      "https://admin.jnbk.sa/admin-console/en"
    )
  })

  it.each([
    "admin.jnbk.sa.evil.example",
    "eviladmin.jnbk.sa",
    "jnbk.sa.evil.example",
    "admin-jnbk.sa",
    "admin.jnbk.sa.",
    "jnbk.sa.",
  ])("denies adversarial host authority %s", async (host) => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/overview", {
        host,
        "x-jnbk-ingress": "edge",
      }),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.status).toBe(400)
    expectDenialHeaders(response!)
  })

  it("denies missing or empty Host in production", async () => {
    const productionConfig = createProductionAdminConfig()

    const missingHost = await handleAdminHostProxyRequest(
      new NextRequest(new URL("https://admin.jnbk.sa/overview"), {
        headers: {
          "x-jnbk-ingress": "edge",
        },
      }),
      { loadAdminProxyConfig: () => productionConfig }
    )
    const emptyHost = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/overview", {
        host: "",
        "x-jnbk-ingress": "edge",
      }),
      { loadAdminProxyConfig: () => productionConfig }
    )
    const whitespaceHost = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/overview", {
        host: "   ",
        "x-jnbk-ingress": "edge",
      }),
      { loadAdminProxyConfig: () => productionConfig }
    )

    expect(missingHost?.status).toBe(400)
    expect(emptyHost?.status).toBe(400)
    expect(whitespaceHost?.status).toBe(400)
    expectDenialHeaders(missingHost!)
    expectDenialHeaders(emptyHost!)
    expectDenialHeaders(whitespaceHost!)
  })

  it("denies IPv6 host authorities under the existing normalization contract", async () => {
    const ipv6Config = createConfig({
      hosts: {
        publicOrigin: "http://localhost:3000",
        allowedTargetOrigins: [],
        adminOrigin: "https://admin.jnbk.sa",
        localDevelopmentOrigins: [
          "http://localhost:3000",
          "http://127.0.0.1:3000",
          "http://[::1]:3000",
        ],
      },
    })

    const allowlisted = await handleAdminHostProxyRequest(
      createRequest("http://[::1]:3000/en", { host: "[::1]:3000" }),
      { loadAdminProxyConfig: () => ipv6Config }
    )
    const unallowlisted = await handleAdminHostProxyRequest(
      createRequest("http://[2001:db8::1]/en", { host: "[2001:db8::1]" }),
      { loadAdminProxyConfig: () => ipv6Config }
    )
    const unbracketed = await handleAdminHostProxyRequest(
      createRequest("http://localhost:3000/en", { host: "::1" }),
      { loadAdminProxyConfig: () => ipv6Config }
    )
    const zoneId = await handleAdminHostProxyRequest(
      createRequest("http://localhost:3000/en", { host: "[fe80::1%eth0]" }),
      { loadAdminProxyConfig: () => ipv6Config }
    )

    expect(allowlisted?.status).toBe(400)
    expect(unallowlisted?.status).toBe(400)
    expect(unbracketed?.status).toBe(400)
    expect(zoneId?.status).toBe(400)
  })

  it("fails closed for missing or wrong ingress marker", async () => {
    const productionConfig = createProductionAdminConfig()
    const duplicateMarkerHeaders = new Headers({
      host: "jnbk.sa",
    })
    duplicateMarkerHeaders.append("x-jnbk-ingress", "edge")
    duplicateMarkerHeaders.append("x-jnbk-ingress", "edge")

    const missingMarker = await handleAdminHostProxyRequest(
      createRequest("https://jnbk.sa/en", {
        host: "jnbk.sa",
      }),
      { loadAdminProxyConfig: () => productionConfig }
    )
    const wrongMarker = await handleAdminHostProxyRequest(
      createRequest("https://jnbk.sa/en", {
        host: "jnbk.sa",
        "x-jnbk-ingress": "wrong",
      }),
      { loadAdminProxyConfig: () => productionConfig }
    )
    const commaForwarded = await handleAdminHostProxyRequest(
      createRequest("https://jnbk.sa/en", {
        host: "jnbk.sa",
        "x-forwarded-host": "jnbk.sa, evil.example",
        "x-jnbk-ingress": "edge",
      }),
      { loadAdminProxyConfig: () => productionConfig }
    )
    const mismatchedForwarded = await handleAdminHostProxyRequest(
      createRequest("https://jnbk.sa/en", {
        host: "jnbk.sa",
        "x-forwarded-host": "evil.example",
        "x-jnbk-ingress": "edge",
      }),
      { loadAdminProxyConfig: () => productionConfig }
    )
    const duplicateMarker = await handleAdminHostProxyRequest(
      new NextRequest(new URL("https://jnbk.sa/en"), {
        headers: duplicateMarkerHeaders,
      }),
      { loadAdminProxyConfig: () => productionConfig }
    )

    expect(missingMarker?.status).toBe(400)
    expect(wrongMarker?.status).toBe(400)
    expect(commaForwarded?.status).toBe(400)
    expect(mismatchedForwarded?.status).toBe(400)
    expect(duplicateMarker?.status).toBe(400)
    expectDenialHeaders(missingMarker!)
    expectDenialHeaders(wrongMarker!)
    expectDenialHeaders(commaForwarded!)
    expectDenialHeaders(mismatchedForwarded!)
    expectDenialHeaders(duplicateMarker!)
  })

  it("returns sanitized 503 for invalid configuration", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("http://localhost:3000/en"),
      {
        loadAdminProxyConfig: () => {
          throw new ConfigValidationError(
            "Configuration validation failed for: APP_ORIGIN"
          )
        },
      }
    )

    expect(response?.status).toBe(503)
    expectDenialHeaders(response!)
    expect(await response?.text()).toBe("")
  })

  describe("reserved namespace precedence over static extensions", () => {
    it.each([
      ["/auth/login.js", "PUBLIC_AUTH_FORBIDDEN_ON_ADMIN_HOST"],
      ["/auth/logout.svg", "PUBLIC_AUTH_FORBIDDEN_ON_ADMIN_HOST"],
      ["/admin-auth/login.css", "ADMIN_AUTH_RESERVED"],
      ["/admin-auth/callback.woff2", "ADMIN_AUTH_RESERVED"],
      ["/admin-console/en/x.json", "INTERNAL_ADMIN_NAMESPACE"],
      ["/admin-console/ar/overview.png", "INTERNAL_ADMIN_NAMESPACE"],
      ["/en/x.js", "EXTERNAL_LOCALE_PREFIX"],
      ["/en/x.json", "EXTERNAL_LOCALE_PREFIX"],
      ["/ar/x.css", "EXTERNAL_LOCALE_PREFIX"],
      ["/ar/x.svg", "EXTERNAL_LOCALE_PREFIX"],
      ["/api/v1/foo.js", "ADMIN_API_OR_CUSTOMER_API_ON_ADMIN_HOST"],
      ["/api/internal/dev/auth-proof.json", "ADMIN_API_OR_CUSTOMER_API_ON_ADMIN_HOST"],
    ])(
      "denies %s before static-extension bypass (%s)",
      async (pathname) => {
        const response = await handleAdminHostProxyRequest(
          createRequest(`https://admin.jnbk.sa${pathname}`, adminHeaders()),
          {
            loadAdminProxyConfig: () => createProductionAdminConfig(),
          }
        )

        expect(response?.status).toBe(404)
        expectDenialHeaders(response!)
        expect(response?.headers.get("x-middleware-next")).toBeNull()
        expect(response?.headers.get("x-middleware-rewrite")).toBeNull()
      }
    )
  })

  it("allows framework static requests on admin host without exposing admin content", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/_next/static/chunks/main.js", adminHeaders()),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.headers.get("x-middleware-next")).toBe("1")
    expect(response?.headers.get("x-middleware-rewrite")).toBeNull()
  })

  it("allows framework image and favicon requests on admin host", async () => {
    const productionConfig = createProductionAdminConfig()

    const imageResponse = await handleAdminHostProxyRequest(
      createRequest(
        "https://admin.jnbk.sa/_next/image?url=%2Flogo.png",
        adminHeaders()
      ),
      { loadAdminProxyConfig: () => productionConfig }
    )
    const faviconResponse = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/favicon.ico", adminHeaders()),
      { loadAdminProxyConfig: () => productionConfig }
    )

    expect(imageResponse?.headers.get("x-middleware-next")).toBe("1")
    expect(imageResponse?.headers.get("x-middleware-rewrite")).toBeNull()
    expect(faviconResponse?.headers.get("x-middleware-next")).toBe("1")
    expect(faviconResponse?.headers.get("x-middleware-rewrite")).toBeNull()
  })

  it("does not redirect ordinary users into admin", async () => {
    const response = await handleAdminHostProxyRequest(
      createRequest("https://admin.jnbk.sa/overview", adminHeaders()),
      {
        loadAdminProxyConfig: () => createProductionAdminConfig(),
      }
    )

    expect(response?.status).toBe(200)
    expect(response?.headers.get("location")).toBeNull()
  })
})
