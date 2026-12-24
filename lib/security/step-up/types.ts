export const STEP_UP_EVIDENCE_SCHEMA_VERSION = 1 as const

export const STEP_UP_ACTION_FAMILIES = Object.freeze([
  "settlement_beneficiary_write",
] as const)

export type StepUpActionFamily = (typeof STEP_UP_ACTION_FAMILIES)[number]

export const STEP_UP_AUTHENTICATION_CONTEXTS = Object.freeze([
  "AUTH0_OIDC_FRESH_LOGIN_V1",
] as const)

export type StepUpAuthenticationContext =
  (typeof STEP_UP_AUTHENTICATION_CONTEXTS)[number]

/** Maximum age for high-risk step-up evidence and authentication time. */
export const STEP_UP_MAX_HIGH_RISK_AGE_MS = 5 * 60 * 1_000

/** Bounded clock skew for future-dated authTime/issuedAt rejection. */
export const STEP_UP_CLOCK_SKEW_MS = 30_000

/** Technical replay retention after evidence expiry. */
export const STEP_UP_REPLAY_RETENTION_MS = 60_000

/** Minimum server secret material length for step-up authority construction. */
export const STEP_UP_MIN_KEY_MATERIAL_BYTES = 32

/** Canonical JTI byte length (base64url output of 32 random bytes). */
export const STEP_UP_JTI_BYTE_LENGTH = 32

export const STEP_UP_USER_ID_MAX_LENGTH = 128
export const STEP_UP_IDENTITY_LINK_ID_MAX_LENGTH = 256
export const STEP_UP_WEB_SESSION_ID_MAX_LENGTH = 256
export const STEP_UP_AUTH_METHOD_MIN_COUNT = 1
export const STEP_UP_AUTH_METHOD_MAX_COUNT = 16
export const STEP_UP_AUTH_METHOD_MAX_LENGTH = 64
export const STEP_UP_AUTH_METHOD_PATTERN = /^[a-zA-Z0-9._:-]+$/

export type StepUpEvidencePayload = Readonly<{
  schemaVersion: typeof STEP_UP_EVIDENCE_SCHEMA_VERSION
  jti: string
  userId: string
  identityLinkId: string
  webSessionId: string
  actionFamily: StepUpActionFamily
  authenticationContext: StepUpAuthenticationContext
  authenticationMethods: readonly string[]
  authTime: string
  securityVersion: number
  issuedAt: string
  expiresAt: string
}>

export type StepUpEvidenceBindings = Readonly<{
  userId: string
  identityLinkId: string
  webSessionId: string
  actionFamily: StepUpActionFamily
  securityVersion: number
}>

export type StepUpEvidenceVerificationFailureReason =
  | "malformed"
  | "unsupported_schema"
  | "unsupported_action_family"
  | "unsupported_authentication_context"
  | "unknown_field"
  | "invalid_signature"
  | "wrong_user"
  | "wrong_identity_link"
  | "wrong_web_session"
  | "wrong_security_version"
  | "wrong_action_family"
  | "future_auth_time"
  | "stale_auth_time"
  | "future_issued_at"
  | "invalid_lifetime"
  | "expired"
  | "evidence_too_old"

export type StepUpEvidenceVerificationResult =
  | Readonly<{ ok: true; payload: StepUpEvidencePayload }>
  | Readonly<{
      ok: false
      reason: StepUpEvidenceVerificationFailureReason
    }>

export type StepUpEvidenceConsumeFailureReason =
  | StepUpEvidenceVerificationFailureReason
  | "replay_denied"
  | "replay_unavailable"

export type StepUpEvidenceConsumeResult =
  | Readonly<{ ok: true; payload: StepUpEvidencePayload }>
  | Readonly<{
      ok: false
      reason: StepUpEvidenceConsumeFailureReason
    }>

export type IssueStepUpEvidenceInput = Readonly<{
  bindings: StepUpEvidenceBindings
  authenticationContext: StepUpAuthenticationContext
  authenticationMethods: readonly string[]
  authTime: Date
  now: Date
}>
