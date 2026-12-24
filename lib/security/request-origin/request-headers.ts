import "server-only"

import type { AppConfig } from "@/lib/config/schema"

export function readTargetHostHeader(
  request: Request,
  appEnv: AppConfig["runtime"]["appEnv"]
): string | null {
  const fromHeader = request.headers.get("host")
  if (fromHeader && fromHeader.trim().length > 0) {
    return fromHeader
  }

  if (appEnv === "development" || appEnv === "test") {
    try {
      return new URL(request.url).host
    } catch {
      return null
    }
  }

  return null
}

export function readSourceOriginHeader(
  request: Request,
  appEnv: AppConfig["runtime"]["appEnv"]
): string | null {
  const origin = request.headers.get("origin")
  if (origin && origin.trim().length > 0) {
    return origin
  }

  if (appEnv === "development" || appEnv === "test") {
    try {
      return new URL(request.url).origin
    } catch {
      return null
    }
  }

  return null
}
