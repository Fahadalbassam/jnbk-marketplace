import "server-only"

import { createAccountSecurityEventRequest } from "@/lib/auth/account-security-events"
import { createAuthError } from "@/lib/auth/auth-errors"
import { normalizeTrustedAuth0Claims } from "@/lib/auth/auth0-claims"
import type {
  JnbkPrincipal,
  NormalizedAuth0Identity,
  TrustedAuth0ClaimsInput,
} from "@/lib/auth/auth-types"
import { createPrincipal } from "@/lib/auth/principal"
import { resolveExactPrincipal } from "@/lib/auth/exact-principal"
import {
  trustedExternalIdentityToClaims,
  type TrustedExternalIdentity,
} from "@/lib/auth/trusted-external-identity"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"

export type PrincipalResolutionDeps = Readonly<{
  identityLinks: IdentityLinkRepository
  users: UserRepository
  expectedIssuer: string
  connectionClaimNamespace: string
  allowedConnections: readonly string[]
}>

export type ResolvePrincipalInput =
  | Readonly<{
      claims: TrustedAuth0ClaimsInput
      authenticatedAt?: Date
    }>
  | Readonly<{ identity: TrustedExternalIdentity }>

export type PrincipalResolutionResult =
  | {
      ok: true
      principal: JnbkPrincipal
      identity: NormalizedAuth0Identity
      securityVersion: number
    }
  | { ok: false; reasonCode: string }

export async function resolvePrincipal(
  ctx: RepositoryContext,
  deps: PrincipalResolutionDeps,
  input: ResolvePrincipalInput
): Promise<PrincipalResolutionResult> {
  let identity: NormalizedAuth0Identity
  try {
    const claims =
      "identity" in input
        ? trustedExternalIdentityToClaims(input.identity)
        : input.claims
    identity = normalizeTrustedAuth0Claims(claims, {
      expectedIssuer: deps.expectedIssuer,
      connectionClaimNamespace: deps.connectionClaimNamespace,
      allowedConnections: deps.allowedConnections,
    })
  } catch (error) {
    const reasonCode =
      error instanceof Error && "code" in error
        ? String((error as { code: string }).code)
        : "CLAIM_INVALID"
    return { ok: false, reasonCode }
  }

  const linksResult = await deps.identityLinks.findAllByPrincipal(ctx, {
    issuer: identity.issuer,
    subject: identity.subject,
  })

  if (!linksResult.ok) {
    return { ok: false, reasonCode: "MAPPING_LOOKUP_FAILED" }
  }

  const exact = await resolveExactPrincipal(
    linksResult.value,
    (userId) => deps.users.findByUserId(ctx, userId)
  )
  if (!exact.ok) {
    return { ok: false, reasonCode: exact.reasonCode }
  }

  if (identity.connection !== exact.link.connection) {
    return { ok: false, reasonCode: "MAPPING_CONNECTION_MISMATCH" }
  }

  const principal = createPrincipal({
    userId: exact.user._id,
    accountState: exact.user.accountState,
    onboardingState: exact.user.onboardingState,
    locale: exact.user.defaultLocale,
    identityLinkId: exact.link._id,
    authenticatedAt:
      "identity" in input
        ? input.identity.authenticatedAt
        : input.authenticatedAt ?? new Date(),
  })

  return {
    ok: true,
    principal,
    identity,
    securityVersion: exact.user.securityVersion,
  }
}

export function buildResolutionDeniedEvent(
  ctx: RepositoryContext,
  reasonCode: string
) {
  return createAccountSecurityEventRequest({
    eventType: "identity_resolution_denied",
    correlationId: ctx.correlationId,
    requestId: ctx.requestId,
    reasonCode,
    occurredAt: new Date(),
  })
}

export function buildResolutionSucceededEvent(
  ctx: RepositoryContext,
  principal: JnbkPrincipal
) {
  return createAccountSecurityEventRequest({
    eventType: "identity_resolution_succeeded",
    correlationId: ctx.correlationId,
    requestId: ctx.requestId,
    targetUserId: principal.userId,
    identityLinkId: principal.identityLinkId,
    reasonCode: "OK",
    occurredAt: new Date(),
  })
}

export function assertResolvablePrincipal(
  result: PrincipalResolutionResult
): JnbkPrincipal {
  if (!result.ok) {
    throw createAuthError(
      result.reasonCode === "MAPPING_MISSING"
        ? "MAPPING_MISSING"
        : result.reasonCode === "MAPPING_AMBIGUOUS"
          ? "MAPPING_AMBIGUOUS"
          : result.reasonCode === "MAPPING_TOMBSTONED"
            ? "MAPPING_TOMBSTONED"
            : result.reasonCode === "MAPPING_REVOKED"
              ? "MAPPING_REVOKED"
              : result.reasonCode === "USER_MISSING" ||
                  result.reasonCode === "USER_MISMATCH"
                ? "USER_MISSING"
                : "ACCOUNT_STATE_DENIED"
    )
  }
  return result.principal
}
