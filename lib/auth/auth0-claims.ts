import "server-only"

import { AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT } from "@/lib/config/auth0-schema"
import { parseAuth0Subject } from "@/lib/db/object-id"

import { createAuthError } from "@/lib/auth/auth-errors"
import type {
  NormalizedAuth0Identity,
  TrustedAuth0ClaimsInput,
} from "@/lib/auth/auth-types"

function readScalarClaim(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw createAuthError("CLAIM_INVALID")
  }
  if (Array.isArray(value) || (value !== null && typeof value === "object")) {
    throw createAuthError("CLAIM_INVALID")
  }
  return value
}

function readOptionalEmail(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== "string" || value.length === 0 || value.includes(" ")) {
    throw createAuthError("CLAIM_INVALID")
  }
  return value.toLowerCase()
}

function readOptionalBoolean(value: unknown): boolean | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== "boolean") {
    throw createAuthError("CLAIM_INVALID")
  }
  return value
}

function rejectAuthorizationClaims(input: TrustedAuth0ClaimsInput): void {
  if (
    input.roles !== undefined ||
    input.permissions !== undefined ||
    input.app_metadata !== undefined ||
    input.user_metadata !== undefined
  ) {
    throw createAuthError("CLAIM_INVALID")
  }
}

export type NormalizeClaimsOptions = Readonly<{
  expectedIssuer: string
  connectionClaimNamespace?: string
  allowedConnections: readonly string[]
}>

export function normalizeTrustedAuth0Claims(
  input: TrustedAuth0ClaimsInput,
  options: NormalizeClaimsOptions
): NormalizedAuth0Identity {
  rejectAuthorizationClaims(input)

  const issuer = readScalarClaim(input.iss)
  const expectedIssuer = options.expectedIssuer.endsWith("/")
    ? options.expectedIssuer.slice(0, -1)
    : options.expectedIssuer

  if (issuer !== expectedIssuer) {
    throw createAuthError("ISSUER_MISMATCH")
  }

  let subject: string
  try {
    subject = parseAuth0Subject(readScalarClaim(input.sub))
  } catch {
    throw createAuthError("SUBJECT_MISSING")
  }

  const namespace = options.connectionClaimNamespace ?? AUTH0_CONNECTION_CLAIM_NAMESPACE_DEFAULT
  void namespace
  const connection = readScalarClaim(input.connectionClaim)
  if (!options.allowedConnections.includes(connection)) {
    throw createAuthError("CONNECTION_UNKNOWN")
  }

  return Object.freeze({
    issuer,
    subject,
    connection,
    email: readOptionalEmail(input.email),
    emailVerified: readOptionalBoolean(input.email_verified),
  })
}

export function extractConnectionClaim(
  claims: Record<string, unknown>,
  namespace: string
): unknown {
  return claims[namespace]
}
