import "server-only"

import { sanitizeReturnPath } from "@/lib/auth/return-path"

export function isAuthLogoutRequest(request: Request): boolean {
  const pathname = new URL(request.url).pathname
  return pathname === "/auth/logout" || pathname === "/auth/logout/"
}

export function isAuthCallbackRequest(request: Request): boolean {
  const pathname = new URL(request.url).pathname
  return pathname === "/auth/callback" || pathname === "/auth/callback/"
}

export function isAuthLoginRequest(request: Request): boolean {
  const pathname = new URL(request.url).pathname
  return pathname === "/auth/login" || pathname === "/auth/login/"
}

function isSameOriginUrl(candidate: URL, appBaseUrl: string): boolean {
  const base = new URL(appBaseUrl)
  return candidate.origin === base.origin
}

/**
 * Sanitize logout `returnTo` and rewrite it to an approved same-origin absolute URL.
 * When absent, the installed SDK defaults to `appBaseUrl`.
 */
export function prepareLogoutRequest(request: Request, appBaseUrl: string): Request {
  const url = new URL(request.url)
  const rawReturnTo = url.searchParams.get("returnTo")

  if (rawReturnTo === null) {
    return request
  }

  const sanitizedPath = sanitizeReturnPath(rawReturnTo)
  const absoluteReturnTo = new URL(sanitizedPath, appBaseUrl)

  if (!isSameOriginUrl(absoluteReturnTo, appBaseUrl)) {
    url.searchParams.set("returnTo", new URL("/", appBaseUrl).toString())
  } else {
    url.searchParams.set("returnTo", absoluteReturnTo.toString())
  }

  return new Request(url, {
    method: request.method,
    headers: request.headers,
    redirect: request.redirect,
  })
}
