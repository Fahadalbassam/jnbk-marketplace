import "server-only"

import { createHash, randomUUID } from "node:crypto"

import type { Db } from "mongodb"

import { extractConnectionClaim } from "@/lib/auth/auth0-claims"
import { sanitizeAuthErrorMessage } from "@/lib/auth/auth-errors"
import type { OnboardingState } from "@/lib/auth/account-state"
import type { TrustedAuth0ClaimsInput } from "@/lib/auth/auth-types"
import { isPrincipalAllowedAccountState } from "@/lib/auth/account-state"
import {
  provisionPrincipal,
  type ProvisioningPolicy,
  type ProvisioningResult,
} from "@/lib/auth/provisioning"
import type { EnabledAuth0Config } from "@/lib/config/auth0-schema"
import type { AppConfig } from "@/lib/config/schema"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { AccountProfileAuditRepository } from "@/lib/db/repositories/account-profile-audit.repository"
import { AuthCallbackIdempotencyRepository } from "@/lib/db/repositories/auth-callback-idempotency.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { WebSessionRepository } from "@/lib/db/repositories/web-session.repository"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  digestWebSessionRef,
  generateWebSessionRef,
} from "@/lib/auth/web-session-reference"
import { isLocale, type Locale } from "@/lib/i18n/locales"

export type CallbackOrchestrationResult =
  | (Extract<ProvisioningResult, { ok: true }> &
      Readonly<{
        webSessionRef: string
        securityVersion: number
        onboardingState: OnboardingState
        defaultLocale: Locale
      }>)
  | Extract<ProvisioningResult, { ok: false }>

export type CallbackOrchestrationRepositories = Readonly<{
  users: UserRepository
  identityLinks: IdentityLinkRepository
  profiles: ProfileRepository
  auditEvents: AccountProfileAuditRepository
  idempotency: AuthCallbackIdempotencyRepository
  webSessions: WebSessionRepository
}>

export type CallbackOrchestrationDeps = Readonly<{
  config: EnabledAuth0Config
  getDb: () => Promise<Db>
  createRepositories: (db: Db) => CallbackOrchestrationRepositories
  provisioningPolicy: ProvisioningPolicy
  sessionConfig: AppConfig["session"]
  now?: () => Date
  runTransaction: import("@/lib/auth/provisioning").TransactionRunner
}>

const SYSTEM_ACTOR_USER_ID = parseInternalUserId(
  "00000000-0000-4000-8000-000000000000"
)

export function createCallbackRepositoryContext(): RepositoryContext {
  return Object.freeze({
    requestId: randomUUID(),
    correlationId: randomUUID(),
    actorUserId: SYSTEM_ACTOR_USER_ID,
    securityVersion: 1,
  })
}

export function sessionUserToTrustedClaims(
  user: Record<string, unknown>,
  config: EnabledAuth0Config
): TrustedAuth0ClaimsInput {
  return Object.freeze({
    iss: config.issuerBaseUrl,
    sub: user.sub,
    connectionClaim: extractConnectionClaim(
      user,
      config.connectionClaimNamespace
    ),
  })
}

export function callbackIdempotencyDigest(
  issuer: string,
  subject: string
): string {
  return createHash("sha256")
    .update(`${issuer}\u001f${subject}`, "utf8")
    .digest("hex")
}

export function sanitizeCallbackFailureReason(reasonCode: string): string {
  return sanitizeAuthErrorMessage(
    reasonCode === "PROVISIONING_TOMBSTONE"
      ? "PROVISIONING_TOMBSTONE"
      : reasonCode === "PROVISIONING_CONFLICT"
        ? "PROVISIONING_CONFLICT"
        : reasonCode === "ISSUER_MISMATCH"
          ? "ISSUER_MISMATCH"
          : reasonCode === "CONNECTION_UNKNOWN"
            ? "CONNECTION_UNKNOWN"
            : reasonCode === "CLAIM_INVALID"
              ? "CLAIM_INVALID"
              : "PROVISIONING_DENIED"
  )
}

export async function orchestrateAuthCallback(
  ctx: RepositoryContext,
  deps: CallbackOrchestrationDeps,
  claims: TrustedAuth0ClaimsInput
): Promise<CallbackOrchestrationResult> {
  const db = await deps.getDb()
  const repositories = deps.createRepositories(db)

  const provisioning = await provisionPrincipal(
    ctx,
    {
      identityLinks: repositories.identityLinks,
      users: repositories.users,
      profiles: repositories.profiles,
      auditEvents: repositories.auditEvents,
      idempotency: repositories.idempotency,
      runTransaction: deps.runTransaction,
      expectedIssuer: deps.config.issuerBaseUrl,
      connectionClaimNamespace: deps.config.connectionClaimNamespace,
      allowedConnections: deps.config.allowedConnections,
    },
    {
      claims,
      policy: deps.provisioningPolicy,
      idempotencyKeyDigest: callbackIdempotencyDigest(
        deps.config.issuerBaseUrl,
        typeof claims.sub === "string" ? claims.sub : ""
      ),
    }
  )

  if (!provisioning.ok) {
    return provisioning
  }

  const currentUser = await repositories.users.findByUserId(
    ctx,
    provisioning.userId
  )
  if (
    !currentUser.ok ||
    !currentUser.value ||
    currentUser.value.deletedAt ||
    !isPrincipalAllowedAccountState(currentUser.value.accountState)
  ) {
    return { ok: false, reasonCode: "USER_LOOKUP_FAILED" }
  }
  if (!isLocale(currentUser.value.defaultLocale)) {
    return { ok: false, reasonCode: "USER_LOCALE_INVALID" }
  }

  const webSessionRef = generateWebSessionRef()
  const created = await repositories.webSessions.create(ctx, {
    userId: provisioning.userId,
    identityLinkId: provisioning.linkId,
    tokenDigest: digestWebSessionRef(deps.sessionConfig.secret, webSessionRef),
    securityVersion: currentUser.value.securityVersion,
    idleSeconds: deps.sessionConfig.idleSeconds,
    absoluteSeconds: deps.sessionConfig.absoluteSeconds,
    now: deps.now?.() ?? new Date(),
  })
  if (!created.ok) {
    return { ok: false, reasonCode: "SESSION_CREATE_FAILED" }
  }

  return {
    ...provisioning,
    webSessionRef,
    securityVersion: currentUser.value.securityVersion,
    onboardingState: currentUser.value.onboardingState,
    defaultLocale: currentUser.value.defaultLocale,
  }
}
