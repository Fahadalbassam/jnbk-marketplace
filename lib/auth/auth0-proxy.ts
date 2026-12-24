import "server-only"

import { createAuth0Client } from "@/lib/auth/auth0-client"
import {
  CallbackProvisioningFailure,
  sanitizeAuthErrorMessage,
} from "@/lib/auth/auth-errors"
import {
  classifyLogoutError,
  logLogoutDiagnostic,
} from "@/lib/auth/logout-diagnostic"
import {
  isAuthLoginRequest,
  isAuthLogoutRequest,
  prepareLogoutRequest,
} from "@/lib/auth/logout-request"
import { sanitizeReturnPath } from "@/lib/auth/return-path"
import { isStepUpTechnicalSentinel } from "@/lib/auth/step-up-auth0"
import {
  revokeCurrentWebSessionForRequest,
  type CurrentWebSessionRevocationStatus,
} from "@/lib/auth/web-session-logout"
import type { AuthRouteProxyStatus } from "@/lib/auth/auth-types"
import type { AuthProxyConfig } from "@/lib/config/load-auth-proxy-config"
import { loadAuthProxyConfig } from "@/lib/config/load-auth-proxy-config"
import { ConfigValidationError } from "@/lib/config/errors"
import type { Auth0Config } from "@/lib/config/auth0-schema"
import { getDirection, type Locale } from "@/lib/i18n/locales"
import { getMessage } from "@/lib/i18n/messages"

/**
 * Minimal proxy matcher: only SDK-owned `/auth/*` routes.
 * Static assets, framework internals, and product routes are excluded by design.
 */
export const AUTH0_PROXY_MATCHER = ["/auth/:path*"] as const

export const AUTH_PROXY_CONFIG = {
  matcher: [...AUTH0_PROXY_MATCHER],
} as const

export type Auth0ProxyHandler = (request: Request) => Promise<Response>

export type AuthProxyDeps = Readonly<{
  loadAuthProxyConfig: () => AuthProxyConfig
  createHandler: (config: Auth0Config) => Auth0ProxyHandler | null
  revokeCurrentSession?: (
    request: Request
  ) => Promise<CurrentWebSessionRevocationStatus>
}>

const defaultDeps: AuthProxyDeps = {
  loadAuthProxyConfig,
  createHandler: createAuth0ProxyHandler,
  revokeCurrentSession: revokeCurrentWebSessionForRequest,
}

function clearLocalSessionCookies(
  response: Response,
  request: Request
): Response {
  const cookieHeader = request.headers.get("cookie") ?? ""
  const names = new Set<string>(["__session"])
  for (const pair of cookieHeader.split(";")) {
    const name = pair.split("=", 1)[0]?.trim()
    if (
      name === "__session" ||
      name?.startsWith("__session.") ||
      name === "appSession"
    ) {
      names.add(name)
    }
  }
  for (const name of names) {
    response.headers.append(
      "Set-Cookie",
      `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    )
  }
  return response
}

function finalizeLogoutResponse(
  response: Response,
  request: Request,
  status: CurrentWebSessionRevocationStatus
): Response {
  const mutable = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  })
  mutable.headers.set("X-JNBK-Web-Session-Revocation", status)
  return clearLocalSessionCookies(mutable, request)
}

export function getAuthRouteProxyStatus(
  config: Auth0Config
): AuthRouteProxyStatus {
  if (!config.enabled) {
    return "inactive"
  }
  return "active"
}

export function shouldMountAuth0Proxy(config: Auth0Config): boolean {
  return config.enabled
}

export function isAuthProfileRequest(request: Request): boolean {
  const pathname = new URL(request.url).pathname
  return pathname === "/auth/profile" || pathname === "/auth/profile/"
}

export function isAuth0ProfileRouteEnabled(
  env?: Readonly<{ APP_ENV?: string; JNBK_DEV_AUTH0_PROFILE_ENABLED?: string }>
): boolean {
  const source = env ?? process.env
  if (source.APP_ENV === "production") {
    return false
  }
  return source.JNBK_DEV_AUTH0_PROFILE_ENABLED === "true"
}

function createProfileDeniedResponse(): Response {
  return new Response(null, {
    status: 404,
    headers: {
      "Cache-Control": "no-store",
    },
  })
}

export function createAuth0ProxyHandler(
  config: Auth0Config
): Auth0ProxyHandler | null {
  if (!config.enabled) {
    return null
  }

  const client = createAuth0Client(config)

  return async (request: Request) => {
    try {
      const response = await client.middleware(request)
      return response
    } catch (error) {
      if (error instanceof CallbackProvisioningFailure) {
        return Response.redirect(error.redirectUrl, 302)
      }
      throw error
    }
  }
}

function createSanitizedProxyResponse(
  code: "AUTH_DISABLED" | "AUTH_CONFIGURATION",
  status: number
): Response {
  const body = JSON.stringify({
    error: sanitizeAuthErrorMessage(code),
    code,
  })

  return new Response(body, {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  })
}

function getLoginUnavailableLocale(request: Request): Locale {
  const returnTo = sanitizeReturnPath(
    new URL(request.url).searchParams.get("returnTo")
  )
  return returnTo === "/ar" || returnTo.startsWith("/ar/") ? "ar" : "en"
}

function createLoginUnavailableResponse(request: Request): Response {
  const locale = getLoginUnavailableLocale(request)
  const direction = getDirection(locale)
  const title = getMessage(locale, "authenticationUnavailableTitle")
  const description = getMessage(locale, "authenticationUnavailableDescription")
  const home = getMessage(locale, "navHome")
  const body = `<!doctype html>
<html lang="${locale}" dir="${direction}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body><main><h1>${title}</h1><p>${description}</p><a href="/${locale}">${home}</a></main></body>
</html>`

  return new Response(body, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Language": locale,
      "Cache-Control": "no-store",
    },
  })
}

export async function handleAuthProxyRequest(
  request: Request,
  deps: AuthProxyDeps = defaultDeps
): Promise<Response> {
  const logoutRoute = isAuthLogoutRequest(request)

  let config: AuthProxyConfig
  try {
    config = deps.loadAuthProxyConfig()
  } catch (error) {
    if (logoutRoute) {
      logLogoutDiagnostic(
        error instanceof ConfigValidationError
          ? "logout_config_invalid"
          : classifyLogoutError(error)
      )
    }
    const response = createSanitizedProxyResponse("AUTH_CONFIGURATION", 503)
    return logoutRoute
      ? finalizeLogoutResponse(response, request, "unavailable")
      : response
  }

  if (!config.auth0.enabled) {
    const response = createSanitizedProxyResponse("AUTH_DISABLED", 503)
    return logoutRoute
      ? finalizeLogoutResponse(response, request, "unavailable")
      : response
  }

  if (!config.auth0.loginEnabled && isAuthLoginRequest(request)) {
    return createLoginUnavailableResponse(request)
  }

  if (isAuthLoginRequest(request)) {
    const returnTo = new URL(request.url).searchParams.get("returnTo")
    if (isStepUpTechnicalSentinel(returnTo)) {
      return createLoginUnavailableResponse(request)
    }
  }

  if (
    isAuthProfileRequest(request) &&
    !isAuth0ProfileRouteEnabled({
      APP_ENV: config.runtime.appEnv,
      JNBK_DEV_AUTH0_PROFILE_ENABLED:
        process.env.JNBK_DEV_AUTH0_PROFILE_ENABLED,
    })
  ) {
    return createProfileDeniedResponse()
  }

  let preparedRequest = request
  if (logoutRoute) {
    try {
      preparedRequest = prepareLogoutRequest(request, config.auth0.appBaseUrl)
    } catch (error) {
      logLogoutDiagnostic("logout_return_path_invalid")
      void error
      return finalizeLogoutResponse(
        createSanitizedProxyResponse("AUTH_CONFIGURATION", 400),
        request,
        "invalid"
      )
    }
  }

  let revocationStatus: CurrentWebSessionRevocationStatus = "not_present"
  if (logoutRoute && deps.revokeCurrentSession) {
    try {
      revocationStatus = await deps.revokeCurrentSession(preparedRequest)
    } catch {
      revocationStatus = "unavailable"
    }
  }

  let handler: Auth0ProxyHandler | null
  try {
    handler = deps.createHandler(config.auth0)
  } catch (error) {
    if (logoutRoute) {
      logLogoutDiagnostic(classifyLogoutError(error))
    }
    const response = createSanitizedProxyResponse("AUTH_CONFIGURATION", 503)
    return logoutRoute
      ? finalizeLogoutResponse(response, request, revocationStatus)
      : response
  }

  if (!handler) {
    if (logoutRoute) {
      logLogoutDiagnostic("logout_client_init_failed")
    }
    const response = createSanitizedProxyResponse("AUTH_CONFIGURATION", 503)
    return logoutRoute
      ? finalizeLogoutResponse(response, request, revocationStatus)
      : response
  }

  try {
    const response = await handler(preparedRequest)
    return logoutRoute
      ? finalizeLogoutResponse(response, request, revocationStatus)
      : response
  } catch (error) {
    if (error instanceof CallbackProvisioningFailure) {
      return Response.redirect(error.redirectUrl, 302)
    }
    if (logoutRoute) {
      logLogoutDiagnostic(classifyLogoutError(error))
    }
    const response = createSanitizedProxyResponse("AUTH_CONFIGURATION", 500)
    return logoutRoute
      ? finalizeLogoutResponse(response, request, revocationStatus)
      : response
  }
}
