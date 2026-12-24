import "server-only"

import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

import {
  loadAdminProxyConfig,
  type AdminProxyConfig,
} from "@/lib/config/load-admin-proxy-config"
import { ConfigValidationError } from "@/lib/config/errors"
import {
  buildLocaleRequestHeaders,
  shouldBypassLocaleProxy,
} from "@/lib/i18n/locale-proxy"
import {
  assertTrustedProxyConfigured,
  rejectUntrustedForwardedHost,
  validateTargetHost,
} from "@/lib/security/request-origin"
import { readTargetHostHeader } from "@/lib/security/request-origin/request-headers"
import { resolveLocale } from "@/lib/i18n/resolve-locale"

const BOUNDARY_DENIAL_HEADERS = Object.freeze({
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
})

export type AdminHostProxyDeps = Readonly<{
  loadAdminProxyConfig: () => AdminProxyConfig
}>

const defaultDeps: AdminHostProxyDeps = {
  loadAdminProxyConfig,
}

function createBoundaryResponse(status: number): Response {
  return new Response(null, {
    status,
    headers: BOUNDARY_DENIAL_HEADERS,
  })
}

function resolveRequestScheme(
  config: AdminProxyConfig,
  configuredOrigin = config.hosts.publicOrigin
): "http" | "https" {
  if (config.runtime.appEnv === "production") {
    return "https"
  }

  try {
    const origin = new URL(configuredOrigin)
    return origin.protocol === "https:" ? "https" : "http"
  } catch {
    return "http"
  }
}

function hasTrustedIngressMarker(
  headers: Headers,
  config: AdminProxyConfig
): boolean {
  const marker = config.trustedProxy.requiredIngressMarker?.trim()
  if (!config.trustedProxy.enabled || !marker) {
    return true
  }

  const presentedMarker = headers.get("x-jnbk-ingress")
  return (
    presentedMarker !== null &&
    !presentedMarker.includes(",") &&
    presentedMarker.trim() === marker
  )
}

function isReservedPublicAdminPath(pathname: string): boolean {
  return (
    pathname === "/admin-console" ||
    pathname.startsWith("/admin-console/") ||
    pathname === "/admin-auth" ||
    pathname.startsWith("/admin-auth/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/")
  )
}

function isAuthPath(pathname: string): boolean {
  return pathname === "/auth" || pathname.startsWith("/auth/")
}

function isExternalLocalePath(pathname: string): boolean {
  return (
    pathname === "/en" ||
    pathname.startsWith("/en/") ||
    pathname === "/ar" ||
    pathname.startsWith("/ar/")
  )
}

function isForbiddenAdminHostNamespace(pathname: string): boolean {
  return (
    isAuthPath(pathname) ||
    isReservedPublicAdminPath(pathname) ||
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    isExternalLocalePath(pathname)
  )
}

function shouldBypassAdminHostStaticProxy(pathname: string): boolean {
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return false
  }

  return shouldBypassLocaleProxy(pathname)
}

function rewriteAdminUiRequest(
  request: NextRequest,
  pathname: string
): NextResponse {
  const locale = resolveLocale(request)
  const rewriteUrl = request.nextUrl.clone()
  rewriteUrl.pathname =
    pathname === "/"
      ? `/admin-console/${locale}`
      : `/admin-console/${locale}${pathname}`

  return NextResponse.rewrite(rewriteUrl, {
    request: {
      headers: buildLocaleRequestHeaders(request, locale),
    },
    headers: BOUNDARY_DENIAL_HEADERS,
  })
}

function handleValidatedAdminHostRequest(
  request: NextRequest,
  pathname: string
): Response {
  if (isForbiddenAdminHostNamespace(pathname)) {
    return createBoundaryResponse(404)
  }

  if (shouldBypassAdminHostStaticProxy(pathname)) {
    return NextResponse.next()
  }

  return rewriteAdminUiRequest(request, pathname)
}

function handleValidatedPublicHostRequest(pathname: string): Response | null {
  if (isReservedPublicAdminPath(pathname)) {
    return createBoundaryResponse(404)
  }

  return null
}

export async function handleAdminHostProxyRequest(
  request: NextRequest,
  deps: AdminHostProxyDeps = defaultDeps
): Promise<Response | null> {
  let config: AdminProxyConfig
  try {
    config = deps.loadAdminProxyConfig()
  } catch (error) {
    if (error instanceof ConfigValidationError) {
      return createBoundaryResponse(503)
    }
    throw error
  }

  if (
    !assertTrustedProxyConfigured(config.trustedProxy, config.runtime.appEnv)
  ) {
    return createBoundaryResponse(503)
  }

  if (
    rejectUntrustedForwardedHost(
      request.headers,
      config.trustedProxy,
      config.runtime.appEnv
    )
  ) {
    return createBoundaryResponse(400)
  }

  if (!hasTrustedIngressMarker(request.headers, config)) {
    return createBoundaryResponse(400)
  }

  const hostHeader = readTargetHostHeader(request, config.runtime.appEnv)
  const forwardedHost = request.headers.get("x-forwarded-host")
  const publicScheme = resolveRequestScheme(config)
  const adminScheme = resolveRequestScheme(
    config,
    config.hosts.adminOrigin ?? config.hosts.publicOrigin
  )

  const adminValidation = validateTargetHost(
    hostHeader,
    forwardedHost,
    adminScheme,
    config.hosts,
    { requireAdminHost: true }
  )
  if (adminValidation.ok) {
    return handleValidatedAdminHostRequest(request, request.nextUrl.pathname)
  }

  const publicValidation = validateTargetHost(
    hostHeader,
    forwardedHost,
    publicScheme,
    config.hosts
  )
  if (publicValidation.ok) {
    return handleValidatedPublicHostRequest(request.nextUrl.pathname)
  }

  return createBoundaryResponse(400)
}
