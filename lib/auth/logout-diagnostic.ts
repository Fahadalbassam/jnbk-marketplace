import "server-only"

import { ConfigValidationError } from "@/lib/config/errors"

export const LOGOUT_DIAGNOSTIC_CODES = [
  "logout_config_invalid",
  "logout_client_init_failed",
  "logout_return_path_invalid",
  "logout_sdk_failed",
  "logout_unknown",
] as const

export type LogoutDiagnosticCode = (typeof LOGOUT_DIAGNOSTIC_CODES)[number]

export function classifyLogoutError(error: unknown): LogoutDiagnosticCode {
  if (error instanceof ConfigValidationError) {
    return "logout_config_invalid"
  }

  const message =
    error instanceof Error
      ? error.message.toLowerCase()
      : typeof error === "string"
        ? error.toLowerCase()
        : ""

  if (message.includes("return") || message.includes("redirect")) {
    return "logout_return_path_invalid"
  }

  if (
    message.includes("configuration") ||
    message.includes("client") ||
    message.includes("domain")
  ) {
    return "logout_client_init_failed"
  }

  if (message.length > 0) {
    return "logout_sdk_failed"
  }

  return "logout_unknown"
}

export function buildLogoutDiagnosticLogLine(code: LogoutDiagnosticCode): string {
  return JSON.stringify({
    event: "jnbk_auth_logout_failed",
    code,
  })
}

export function logLogoutDiagnostic(code: LogoutDiagnosticCode): void {
  if (process.env.APP_ENV !== "development") {
    return
  }

  console.error(buildLogoutDiagnosticLogLine(code))
}
