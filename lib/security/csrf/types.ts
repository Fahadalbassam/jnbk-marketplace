import "server-only"

export const CSRF_HEADER_NAME = "X-JNBK-CSRF" as const

export type CsrfSessionBinding = Readonly<{
  /** Opaque digest derived from trusted session identity; never the raw session id. */
  bindingDigest: string
}>

export type CsrfTokenIssueResult = Readonly<{
  token: string
  expiresAt: Date
}>

export type CsrfValidationResult =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; reason: CsrfValidationFailureReason }>

export type CsrfValidationFailureReason =
  | "missing"
  | "malformed"
  | "expired"
  | "session_mismatch"
  | "invalid_mac"
