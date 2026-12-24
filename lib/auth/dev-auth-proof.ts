import "server-only"

import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import { getOptionalTrustedAuthIdentity } from "@/lib/auth/auth-session"
import type { JnbkPrincipalSessionDeps } from "@/lib/auth/auth-session.types"
import { resolvePrincipal } from "@/lib/auth/principal-resolution"
import { validateWebSessionAuthority } from "@/lib/auth/web-session-authority"

export type DevAuthProofResponse = Readonly<{
  authenticated: true
  userId: string
  accountState: string
  onboardingState: string
  locale: string
  identityLinkId: string
  authenticatedAt: string
}>

export type DevAuthProofStatus =
  "disabled" | "unauthorized" | "forbidden" | "unavailable" | "ok"

export type DevAuthProofResult =
  | { status: "disabled" }
  | { status: "unauthorized" }
  | { status: "forbidden" }
  | { status: "unavailable" }
  | { status: "ok"; body: DevAuthProofResponse }

const FORBIDDEN_REASON_CODES = new Set([
  "ACCOUNT_STATE_DENIED",
  "MAPPING_TOMBSTONED",
  "MAPPING_REVOKED",
])

export function isDevAuthProofEnabled(env?: {
  APP_ENV?: string
  JNBK_DEV_AUTH_PROOF_ENABLED?: string
}): boolean {
  const source = env ?? process.env
  return (
    source.APP_ENV === "development" &&
    source.JNBK_DEV_AUTH_PROOF_ENABLED === "true"
  )
}

export function principalToDevAuthProofResponse(
  principal: JnbkPrincipal
): DevAuthProofResponse {
  return Object.freeze({
    authenticated: true,
    userId: String(principal.userId),
    accountState: principal.accountState,
    onboardingState: principal.onboardingState,
    locale: principal.locale,
    identityLinkId: principal.identityLinkId,
    authenticatedAt: principal.authenticatedAt.toISOString(),
  })
}

export async function resolveDevAuthProof(
  deps: JnbkPrincipalSessionDeps
): Promise<DevAuthProofResult> {
  if (!isDevAuthProofEnabled()) {
    return { status: "disabled" }
  }

  if (!deps.auth0.enabled) {
    return { status: "unauthorized" }
  }

  const session = await deps.getSession()
  if (!session) {
    return { status: "unauthorized" }
  }

  const identity = await getOptionalTrustedAuthIdentity(deps)
  if (!identity) {
    return { status: "unauthorized" }
  }

  const result = await resolvePrincipal(
    deps.repositoryContext,
    deps.principal,
    {
      identity,
    }
  )

  if (!result.ok) {
    if (FORBIDDEN_REASON_CODES.has(result.reasonCode)) {
      return { status: "forbidden" }
    }
    return { status: "unauthorized" }
  }

  if (!deps.webSessions || !deps.sessionConfig) {
    return { status: "unavailable" }
  }
  const authority = await validateWebSessionAuthority({
    sdkSession: session,
    principal: result.principal,
    currentSecurityVersion: result.securityVersion,
    repositoryContext: deps.repositoryContext,
    webSessions: deps.webSessions,
    sessionConfig: deps.sessionConfig,
  })
  if (!authority.ok) {
    return {
      status:
        authority.code === "DEPENDENCY_UNAVAILABLE"
          ? "unavailable"
          : "unauthorized",
    }
  }

  return {
    status: "ok",
    body: principalToDevAuthProofResponse(authority.principal),
  }
}
