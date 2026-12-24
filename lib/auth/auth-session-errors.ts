import "server-only"

import {
  sanitizeAuthErrorMessage,
  type AuthErrorCode,
} from "@/lib/auth/auth-errors"

export type AuthSessionErrorCode =
  | "SESSION_MISSING"
  | "SESSION_INVALID"
  | "SESSION_DISABLED"
  | "SESSION_REVOKED"
  | "SESSION_DEPENDENCY_UNAVAILABLE"
  | AuthErrorCode

export class AuthSessionError extends Error {
  readonly code: AuthSessionErrorCode

  constructor(code: AuthSessionErrorCode) {
    super(sanitizeAuthSessionErrorMessage(code))
    this.name = "AuthSessionError"
    this.code = code
  }
}

export function sanitizeAuthSessionErrorMessage(
  code: AuthSessionErrorCode
): string {
  if (
    code === "SESSION_MISSING" ||
    code === "SESSION_INVALID" ||
    code === "SESSION_DISABLED" ||
    code === "SESSION_REVOKED" ||
    code === "SESSION_DEPENDENCY_UNAVAILABLE"
  ) {
    return `Authentication session error (${code})`
  }
  return sanitizeAuthErrorMessage(code)
}

export function createAuthSessionError(
  code: AuthSessionErrorCode
): AuthSessionError {
  return new AuthSessionError(code)
}
