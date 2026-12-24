export type AuthErrorCode =
  | "AUTH_DISABLED"
  | "AUTH_CONFIGURATION"
  | "CLAIM_INVALID"
  | "ISSUER_MISMATCH"
  | "SUBJECT_MISSING"
  | "CONNECTION_UNKNOWN"
  | "CONNECTION_MISSING"
  | "MAPPING_MISSING"
  | "MAPPING_AMBIGUOUS"
  | "MAPPING_REVOKED"
  | "MAPPING_TOMBSTONED"
  | "USER_MISSING"
  | "ACCOUNT_STATE_DENIED"
  | "PROVISIONING_DENIED"
  | "PROVISIONING_CONFLICT"
  | "PROVISIONING_TOMBSTONE"

export class AuthBoundaryError extends Error {
  readonly code: AuthErrorCode

  constructor(code: AuthErrorCode, message: string) {
    super(message)
    this.name = "AuthBoundaryError"
    this.code = code
  }
}

export class CallbackProvisioningFailure extends Error {
  readonly redirectUrl: string

  constructor(redirectUrl: string) {
    super("Callback provisioning failed")
    this.name = "CallbackProvisioningFailure"
    this.redirectUrl = redirectUrl
  }
}

export function sanitizeAuthErrorMessage(code: AuthErrorCode): string {
  return `Authentication boundary error (${code})`
}

export function createAuthError(code: AuthErrorCode): AuthBoundaryError {
  return new AuthBoundaryError(code, sanitizeAuthErrorMessage(code))
}
