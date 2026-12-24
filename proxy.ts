import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"

import { handleAdminHostProxyRequest } from "@/lib/admin/admin-host-proxy"
import { handleAuthProxyRequest } from "@/lib/auth/auth0-proxy"
import {
  handleLocaleProxyRequest,
  shouldBypassLocaleProxy,
} from "@/lib/i18n/locale-proxy"

export async function proxy(request: NextRequest) {
  const boundaryResponse = await handleAdminHostProxyRequest(request)
  if (boundaryResponse !== null) {
    return boundaryResponse
  }

  const { pathname } = request.nextUrl

  if (pathname === "/auth" || pathname.startsWith("/auth/")) {
    return handleAuthProxyRequest(request)
  }

  if (shouldBypassLocaleProxy(pathname)) {
    return NextResponse.next()
  }

  return handleLocaleProxyRequest(request)
}

export const config = {
  matcher: [
    "/auth/:path*",
    "/admin-auth/:path*",
    "/api/:path*",
    "/((?!_next/static(?:/|$)|_next/image(?:/|$)|favicon[.]ico$|api(?:/|$)).*)",
  ],
}
