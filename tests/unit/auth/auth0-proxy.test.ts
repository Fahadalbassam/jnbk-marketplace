import { describe, expect, it, vi } from "vitest"

import {
  AUTH0_PROXY_MATCHER,
  AUTH_PROXY_CONFIG,
  createAuth0ProxyHandler,
  getAuthRouteProxyStatus,
  handleAuthProxyRequest,
  isAuth0ProfileRouteEnabled,
  shouldMountAuth0Proxy,
} from "@/lib/auth/auth0-proxy"
import { isAuthLoginRequest } from "@/lib/auth/logout-request"
import {
  encodeStepUpTechnicalReturnTo,
} from "@/lib/auth/step-up-auth0"
import { generateStepUpChallengeHandle } from "@/lib/security/step-up/challenge"
import {
  resetAuth0ClientCache,
  setAuth0ClientFactoryForTests,
} from "@/lib/auth/auth0-client"
import { CallbackProvisioningFailure } from "@/lib/auth/auth-errors"
import type { AuthProxyConfig } from "@/lib/config/load-auth-proxy-config"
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
  loginEnabled: true,
  mobileApiEnabled: false,
  connectionClaimNamespace: "https://jnbk.sa/claims/connection",
  allowedConnections: ["jnbk-test-db"],
}

function disabledAuthProxyConfig(): AuthProxyConfig {
  return {
    runtime: {
      nodeEnv: "test",
      appEnv: "test",
    },
    auth0: { enabled: false },
  }
}

function enabledAuthProxyConfig(): AuthProxyConfig {
  return {
    runtime: {
      nodeEnv: "development",
      appEnv: "development",
    },
    auth0: enabledConfig,
  }
}

function freshLoginDisabledAuthProxyConfig(): AuthProxyConfig {
  return {
    runtime: {
      nodeEnv: "development",
      appEnv: "development",
    },
    auth0: {
      ...enabledConfig,
      loginEnabled: false,
    },
  }
}

describe("auth0 proxy boundary", () => {
  it("reports inactive status when Auth0 is disabled", () => {
    expect(getAuthRouteProxyStatus({ enabled: false })).toBe("inactive")
    expect(shouldMountAuth0Proxy({ enabled: false })).toBe(false)
  })

  it("reports active status when Auth0 is enabled", () => {
    expect(getAuthRouteProxyStatus(enabledConfig)).toBe("active")
    expect(shouldMountAuth0Proxy(enabledConfig)).toBe(true)
  })

  it("recognizes only the exact fresh-login route", () => {
    expect(
      isAuthLoginRequest(
        new Request("http://localhost:3000/auth/login?returnTo=%2Fen")
      )
    ).toBe(true)
    expect(
      isAuthLoginRequest(new Request("http://localhost:3000/auth/login/"))
    ).toBe(true)
    expect(
      isAuthLoginRequest(new Request("http://localhost:3000/auth/callback"))
    ).toBe(false)
  })

  it("blocks fresh login before constructing the SDK when login is disabled", async () => {
    for (const path of [
      "/auth/login",
      "/auth/login/",
      "/auth/login?returnTo=%2Fen%2Fdashboard",
    ]) {
      const handler = vi.fn(async () => new Response("unexpected"))
      const createHandler = vi.fn(() => handler)
      const response = await handleAuthProxyRequest(
        new Request(`http://localhost:3000${path}`),
        {
          loadAuthProxyConfig: freshLoginDisabledAuthProxyConfig,
          createHandler,
        }
      )

      expect(response.status).toBe(503)
      expect(response.headers.get("Content-Language")).toBe("en")
      const body = await response.text()
      expect(body).toContain("Sign-in is temporarily unavailable")
      expect(body).toContain('href="/en"')
      expect(body).not.toContain(">Sign in<")
      expect(createHandler).not.toHaveBeenCalled()
      expect(handler).not.toHaveBeenCalled()
    }
  })

  it("rejects the reserved step-up technical sentinel on public login", async () => {
    const returnTo = encodeStepUpTechnicalReturnTo({
      handle: generateStepUpChallengeHandle(),
      challengeCreatedAtMs: 1_700_000_000_000,
      targetLocale: "en",
    })
    const createHandler = vi.fn()
    const response = await handleAuthProxyRequest(
      new Request(
        `http://localhost:3000/auth/login?returnTo=${encodeURIComponent(returnTo)}`
      ),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler,
      }
    )

    expect(response.status).toBe(503)
    expect(createHandler).not.toHaveBeenCalled()
    const body = await response.text()
    expect(body).toContain("Sign-in is temporarily unavailable")
  })

  it("localizes the disabled-login response from a sanitized Arabic return path", async () => {
    const createHandler = vi.fn()
    const response = await handleAuthProxyRequest(
      new Request(
        "http://localhost:3000/auth/login?returnTo=%2Far%2Fdashboard"
      ),
      {
        loadAuthProxyConfig: freshLoginDisabledAuthProxyConfig,
        createHandler,
      }
    )

    expect(response.status).toBe(503)
    expect(response.headers.get("Content-Language")).toBe("ar")
    const body = await response.text()
    expect(body).toContain('lang="ar" dir="rtl"')
    expect(body).toContain("تسجيل الدخول غير متاح مؤقتًا")
    expect(body).toContain('href="/ar"')
    expect(createHandler).not.toHaveBeenCalled()
  })

  it("keeps callback and logout active when only fresh login is disabled", async () => {
    const handler = vi.fn(async (request: Request) => {
      void request
      return new Response("ok", { status: 200 })
    })
    const createHandler = vi.fn(() => handler)
    const callbackRequest = new Request(
      "http://localhost:3000/auth/callback?code=reviewed-placeholder&state=reviewed-placeholder",
      {
        headers: {
          cookie: "auth0_transaction=reviewed-placeholder",
        },
      }
    )

    const callbackResponse = await handleAuthProxyRequest(callbackRequest, {
      loadAuthProxyConfig: freshLoginDisabledAuthProxyConfig,
      createHandler,
    })
    const logoutResponse = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/logout"),
      {
        loadAuthProxyConfig: freshLoginDisabledAuthProxyConfig,
        createHandler,
      }
    )

    expect(callbackResponse.status).toBe(200)
    expect(logoutResponse.status).toBe(200)
    expect(createHandler).toHaveBeenCalledTimes(2)
    expect(handler).toHaveBeenCalledTimes(2)
    expect(handler.mock.calls[0]?.[0]).toBe(callbackRequest)
    expect(handler.mock.calls[0]?.[0].url).toBe(callbackRequest.url)
    expect(handler.mock.calls[0]?.[0].headers.get("cookie")).toBe(
      "auth0_transaction=reviewed-placeholder"
    )
    expect(
      shouldMountAuth0Proxy(freshLoginDisabledAuthProxyConfig().auth0)
    ).toBe(true)
  })

  it("does not construct an Auth0 client when disabled", async () => {
    const factory = vi.fn(() => ({ middleware: vi.fn() }))
    setAuth0ClientFactoryForTests(factory as never)
    resetAuth0ClientCache()

    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/login"),
      {
        loadAuthProxyConfig: disabledAuthProxyConfig,
        createHandler: createAuth0ProxyHandler,
      }
    )

    expect(factory).not.toHaveBeenCalled()
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.code).toBe("AUTH_DISABLED")
    expect(JSON.stringify(body)).not.toMatch(/secret|password|token/i)
  })

  it("returns a sanitized disabled response for auth routes", async () => {
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/login"),
      {
        loadAuthProxyConfig: disabledAuthProxyConfig,
        createHandler: createAuth0ProxyHandler,
      }
    )

    expect(response.status).toBe(503)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
  })

  it("requires valid Auth0 proxy configuration when enabled", async () => {
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/login"),
      {
        loadAuthProxyConfig: () => {
          throw new Error("missing AUTH0_SECRET")
        },
        createHandler: createAuth0ProxyHandler,
      }
    )

    expect(response.status).toBe(503)
    const body = await response.text()
    expect(body).not.toContain("AUTH0_SECRET")
    expect(body).toContain("AUTH_CONFIGURATION")
  })

  it("delegates to the injected Auth0 handler once when enabled", async () => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }))
    const createHandler = vi.fn(() => handler)

    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/login"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler,
      }
    )

    expect(createHandler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledTimes(1)
    expect(response.status).toBe(200)
  })

  it("sanitizes handler exceptions", async () => {
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/login"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler: () => async () => {
          throw new Error("super-secret-value")
        },
      }
    )

    expect(response.status).toBe(500)
    const body = await response.text()
    expect(body).not.toContain("super-secret-value")
    expect(body).toContain("AUTH_CONFIGURATION")
  })

  it("redirects callback provisioning failures without exposing secrets", async () => {
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/callback"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler: () => async () => {
          throw new CallbackProvisioningFailure(
            "http://localhost:3000/?auth=callback-failed"
          )
        },
      }
    )

    expect(response.status).toBe(302)
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/?auth=callback-failed"
    )
  })

  it("documents a minimal matcher that excludes product routes", () => {
    expect(AUTH0_PROXY_MATCHER).toEqual(["/auth/:path*"])
    expect(AUTH_PROXY_CONFIG.matcher).toEqual(["/auth/:path*"])
    expect(AUTH_PROXY_CONFIG.matcher.join(" ")).not.toContain("dashboard")
    expect(AUTH_PROXY_CONFIG.matcher.join(" ")).not.toContain("shop")
  })

  it("returns 404 for /auth/profile by default in development", async () => {
    const handler = vi.fn(async () => new Response("profile", { status: 200 }))
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/profile"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler: () => handler,
      }
    )

    expect(response.status).toBe(404)
    expect(handler).not.toHaveBeenCalled()
    expect(response.headers.get("Cache-Control")).toBe("no-store")
  })

  it("returns 404 for /auth/profile in production even when the dev flag is set", async () => {
    const handler = vi.fn(async () => new Response("profile", { status: 200 }))
    const original = process.env.JNBK_DEV_AUTH0_PROFILE_ENABLED
    process.env.JNBK_DEV_AUTH0_PROFILE_ENABLED = "true"

    try {
      const response = await handleAuthProxyRequest(
        new Request("http://localhost:3000/auth/profile"),
        {
          loadAuthProxyConfig: () => ({
            runtime: { nodeEnv: "production", appEnv: "production" },
            auth0: enabledConfig,
          }),
          createHandler: () => handler,
        }
      )

      expect(response.status).toBe(404)
      expect(handler).not.toHaveBeenCalled()
      expect(
        isAuth0ProfileRouteEnabled({
          APP_ENV: "production",
          JNBK_DEV_AUTH0_PROFILE_ENABLED: "true",
        })
      ).toBe(false)
    } finally {
      process.env.JNBK_DEV_AUTH0_PROFILE_ENABLED = original
    }
  })

  it("delegates /auth/profile only when the explicit development flag is enabled", async () => {
    const handler = vi.fn(async () => new Response("profile", { status: 200 }))
    const original = process.env.JNBK_DEV_AUTH0_PROFILE_ENABLED
    process.env.JNBK_DEV_AUTH0_PROFILE_ENABLED = "true"

    try {
      const response = await handleAuthProxyRequest(
        new Request("http://localhost:3000/auth/profile"),
        {
          loadAuthProxyConfig: enabledAuthProxyConfig,
          createHandler: () => handler,
        }
      )

      expect(handler).toHaveBeenCalledTimes(1)
      expect(response.status).toBe(200)
    } finally {
      process.env.JNBK_DEV_AUTH0_PROFILE_ENABLED = original
    }
  })

  it("still delegates login, callback, and logout routes", async () => {
    const handler = vi.fn(async () => new Response("ok", { status: 200 }))
    const createHandler = vi.fn(() => handler)

    for (const path of ["/auth/login", "/auth/callback", "/auth/logout"]) {
      const response = await handleAuthProxyRequest(
        new Request(`http://localhost:3000${path}`),
        {
          loadAuthProxyConfig: enabledAuthProxyConfig,
          createHandler,
        }
      )
      expect(response.status).toBe(200)
    }
  })

  it("does not let profile denial intercept logout", async () => {
    const handler = vi.fn(async () => new Response(null, { status: 307 }))
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/logout"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler: () => handler,
      }
    )

    expect(handler).toHaveBeenCalledTimes(1)
    expect(response.status).toBe(307)
  })

  it("allows logout when unrelated marketplace configuration is absent", async () => {
    const handler = vi.fn(async () => new Response(null, { status: 307 }))
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/logout"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler: () => handler,
      }
    )

    expect(response.status).toBe(307)
  })

  it("rewrites logout returnTo to a same-origin absolute URL before delegating", async () => {
    const handler = vi.fn<(request: Request) => Promise<Response>>(
      async () => new Response(null, { status: 307 })
    )
    await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/logout?returnTo=/dashboard"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler: () => handler,
      }
    )

    expect(handler).toHaveBeenCalledTimes(1)
    const firstCall = handler.mock.calls[0]
    expect(firstCall).toBeDefined()
    const delegatedRequest = firstCall![0]
    expect(new URL(delegatedRequest.url).searchParams.get("returnTo")).toBe(
      "http://localhost:3000/dashboard"
    )
  })

  it("clears the application session cookie on authenticated logout responses", async () => {
    const handler = vi.fn(async () => {
      const response = new Response(null, { status: 307 })
      response.headers.append(
        "Set-Cookie",
        "__session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax"
      )
      return response
    })

    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/logout"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler: () => handler,
      }
    )

    expect(response.headers.get("set-cookie")).toContain("Max-Age=0")
  })

  it("revokes the current durable session before completing logout", async () => {
    const events: string[] = []
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/logout", {
        headers: { cookie: "__session=copied-cookie" },
      }),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        revokeCurrentSession: async () => {
          events.push("durable-revoked")
          return "revoked"
        },
        createHandler: () => async () => {
          events.push("sdk-logout")
          return Response.redirect("http://localhost:3000/", 302)
        },
      }
    )

    expect(events).toEqual(["durable-revoked", "sdk-logout"])
    expect(response.headers.get("x-jnbk-web-session-revocation")).toBe(
      "revoked"
    )
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0")
  })

  it("clears the local cookie without claiming revocation during repository outage", async () => {
    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/logout", {
        headers: { cookie: "__session.0=copied-cookie" },
      }),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        revokeCurrentSession: async () => "unavailable",
        createHandler: () => async () =>
          Response.redirect("http://localhost:3000/", 302),
      }
    )

    expect(response.headers.get("x-jnbk-web-session-revocation")).toBe(
      "unavailable"
    )
    const cookies = response.headers.get("set-cookie") ?? ""
    expect(cookies).toContain("__session=")
    expect(cookies).toContain("__session.0=")
    expect(cookies).toContain("Max-Age=0")
  })

  it("remains safe and idempotent without a session", async () => {
    const handler = vi.fn(async () =>
      Response.redirect("http://localhost:3000/", 302)
    )

    const response = await handleAuthProxyRequest(
      new Request("http://localhost:3000/auth/logout"),
      {
        loadAuthProxyConfig: enabledAuthProxyConfig,
        createHandler: () => handler,
      }
    )

    expect(response.status).toBe(302)
    const body = await response.text()
    expect(body).not.toMatch(/secret|token|password/i)
  })
})
