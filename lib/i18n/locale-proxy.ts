import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

import { LOCALE_REQUEST_HEADER } from "@/lib/i18n/constants"
import { isLocale } from "@/lib/i18n/locales"
import { resolveLocale } from "@/lib/i18n/resolve-locale"

const PUBLIC_STATIC_ASSET_EXTENSION =
  /\.(?:avif|bmp|css|eot|gif|ico|jpeg|jpg|js|json|map|mjs|otf|pdf|png|svg|ttf|txt|webmanifest|webp|woff2?|xml)$/i

/** Paths that must not be rewritten or blocked by locale proxy handling. */
export function shouldBypassLocaleProxy(pathname: string): boolean {
  if (pathname === "/socket.io" || pathname === "/socket.io/") return true

  if (pathname === "/health" || pathname.startsWith("/health/")) {
    return true
  }

  if (pathname === "/wallboard" || pathname.startsWith("/wallboard/")) {
    return true
  }

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return true
  }

  if (pathname.startsWith("/_next/")) {
    return true
  }

  if (pathname === "/favicon.ico" || pathname === "/robots.txt") {
    return true
  }

  return PUBLIC_STATIC_ASSET_EXTENSION.test(pathname)
}

export function buildLocaleRequestHeaders(
  request: NextRequest,
  locale: string
): Headers {
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set(LOCALE_REQUEST_HEADER, locale)

  return requestHeaders
}

export function handleLocaleProxyRequest(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname === "/") {
    const locale = resolveLocale(request)
    const redirectUrl = request.nextUrl.clone()
    redirectUrl.pathname = `/${locale}`

    return NextResponse.redirect(redirectUrl)
  }

  const segment = pathname.split("/")[1] ?? ""

  if (!isLocale(segment)) {
    return new NextResponse("Not Found", { status: 404 })
  }

  return NextResponse.next({
    request: {
      headers: buildLocaleRequestHeaders(request, segment),
    },
  })
}
