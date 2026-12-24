import "server-only"

import { randomUUID } from "node:crypto"

import { createAccountSecurityEventRequest } from "@/lib/auth/account-security-events"
import { createAuthError } from "@/lib/auth/auth-errors"
import { normalizeTrustedAuth0Claims } from "@/lib/auth/auth0-claims"
import type {
  NormalizedAuth0Identity,
  TrustedAuth0ClaimsInput,
} from "@/lib/auth/auth-types"
import { ensureBaseProfileForPrincipal } from "@/lib/auth/base-profile-completeness"
import { resolveExactPrincipal } from "@/lib/auth/exact-principal"
import type { RequiredTransactionRunner } from "@/lib/db/run-with-transaction"
import { AccountProfileAuditRepository } from "@/lib/db/repositories/account-profile-audit.repository"
import type { AuthCallbackIdempotencyProjection } from "@/lib/db/repositories/auth-callback-idempotency-document"
import { AuthCallbackIdempotencyRepository } from "@/lib/db/repositories/auth-callback-idempotency.repository"
import type { IdentityLinkLookupProjection } from "@/lib/db/repositories/identity-link-document"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import {
  repositorySuccess,
  type RepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UserProjection } from "@/lib/db/repositories/user-document"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"

export type ProvisioningPolicy = Readonly<{
  allowProvisioning: boolean
  initialAccountState: "pending" | "enabled"
  initialOnboardingState: "not_started" | "in_progress"
  defaultLocale: string
}>

export type ProvisionPrincipalInput = Readonly<{
  claims: TrustedAuth0ClaimsInput
  policy: ProvisioningPolicy
  idempotencyKeyDigest: string
}>

export type TransactionRunner = RequiredTransactionRunner

export type ProvisioningDeps = Readonly<{
  identityLinks: IdentityLinkRepository
  users: UserRepository
  profiles: ProfileRepository
  auditEvents: AccountProfileAuditRepository
  idempotency: AuthCallbackIdempotencyRepository
  runTransaction: TransactionRunner
  expectedIssuer: string
  connectionClaimNamespace: string
  allowedConnections: readonly string[]
}>

export type ProvisioningResult =
  | { ok: true; userId: InternalUserId; linkId: string; created: boolean }
  | { ok: false; reasonCode: string }

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000

type ExistingPrincipalResult =
  | {
      ok: true
      user: UserProjection
      link: IdentityLinkLookupProjection
    }
  | { ok: false; reasonCode: string }

async function findExactExistingPrincipal(
  ctx: RepositoryContext,
  deps: ProvisioningDeps,
  identity: NormalizedAuth0Identity
): Promise<ExistingPrincipalResult> {
  const linksResult = await deps.identityLinks.findAllByPrincipal(ctx, {
    issuer: identity.issuer,
    subject: identity.subject,
  })
  if (!linksResult.ok) {
    return { ok: false, reasonCode: "LOOKUP_FAILED" }
  }

  const exact = await resolveExactPrincipal(linksResult.value, (userId) =>
    deps.users.findByUserId(ctx, userId)
  )
  if (!exact.ok) return exact
  if (exact.link.connection !== identity.connection) {
    return { ok: false, reasonCode: "MAPPING_CONNECTION_MISMATCH" }
  }
  return { ok: true, user: exact.user, link: exact.link }
}

function mapExistingPrincipalFailure(reasonCode: string): string {
  if (reasonCode === "MAPPING_TOMBSTONED") {
    return "PROVISIONING_TOMBSTONE"
  }
  if (reasonCode === "LOOKUP_FAILED" || reasonCode === "USER_LOOKUP_FAILED") {
    return "LOOKUP_FAILED"
  }
  if (reasonCode === "MAPPING_MISSING") return "MAPPING_MISSING"
  return "PROVISIONING_CONFLICT"
}

function receiptMatchesIdentity(
  receipt: AuthCallbackIdempotencyProjection,
  identity: NormalizedAuth0Identity
): boolean {
  return (
    receipt.issuer === identity.issuer && receipt.subject === identity.subject
  )
}

function receiptMatchesPrincipal(
  receipt: AuthCallbackIdempotencyProjection,
  principal: Extract<ExistingPrincipalResult, { ok: true }>
): boolean {
  return (
    receipt.userId === principal.user._id &&
    receipt.linkId === principal.link._id
  )
}

async function verifyCompletePrincipal(
  ctx: RepositoryContext,
  deps: ProvisioningDeps,
  identity: NormalizedAuth0Identity,
  userId: InternalUserId,
  linkId: string
): Promise<boolean> {
  const exact = await findExactExistingPrincipal(ctx, deps, identity)
  if (!exact.ok || exact.user._id !== userId || exact.link._id !== linkId) {
    return false
  }
  const profile = await deps.profiles.inspectByOwner(ctx, {
    ownerUserId: userId,
  })
  return (
    profile.ok &&
    profile.value.status === "valid" &&
    profile.value.profile.userId === userId
  )
}

async function completeExistingPrincipal(
  ctx: RepositoryContext,
  deps: ProvisioningDeps,
  identity: NormalizedAuth0Identity,
  principal: Extract<ExistingPrincipalResult, { ok: true }>,
  receipt: AuthCallbackIdempotencyProjection
): Promise<ProvisioningResult> {
  if (!receiptMatchesIdentity(receipt, identity)) {
    return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
  }
  if (
    receipt.status === "completed" &&
    !receiptMatchesPrincipal(receipt, principal)
  ) {
    return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
  }

  const profileId = randomUUID()
  const auditEventId = randomUUID()
  const occurredAt = new Date()
  const outcome = await deps.runTransaction(ctx, async (txCtx) => {
    const ensured = await ensureBaseProfileForPrincipal(txCtx, deps, {
      identity,
      expectedUserId: principal.user._id,
      expectedLinkId: principal.link._id,
      profileId,
      auditEventId,
      defaultLocale: principal.user.defaultLocale,
      occurredAt,
    })
    if (!ensured.ok) return ensured

    if (receipt.status !== "completed") {
      const completed = await deps.idempotency.complete(txCtx, {
        principalDigest: receipt.principalDigest,
        expectedVersion: receipt.version,
        expectedIssuer: identity.issuer,
        expectedSubject: identity.subject,
        userId: principal.user._id,
        linkId: principal.link._id,
      })
      if (!completed.ok) return completed
    }

    return repositorySuccess({
      userId: principal.user._id,
      linkId: principal.link._id,
    })
  })

  if (!outcome.ok) {
    if (
      outcome.code === "BUSINESS_OPERATION_REJECTED" &&
      (outcome.failure?.code === "VERSION_CONFLICT" ||
        outcome.failure?.code === "STATE_CONFLICT")
    ) {
      const recovered = await deps.idempotency.findByPrincipalDigest(
        ctx,
        receipt.principalDigest
      )
      if (
        recovered.ok &&
        recovered.value?.status === "completed" &&
        receiptMatchesIdentity(recovered.value, identity) &&
        receiptMatchesPrincipal(recovered.value, principal)
      ) {
        const complete = await verifyCompletePrincipal(
          ctx,
          deps,
          identity,
          principal.user._id,
          principal.link._id
        )
        if (complete) {
          return {
            ok: true,
            userId: principal.user._id,
            linkId: principal.link._id,
            created: false,
          }
        }
      }
    }
    if (receipt.status !== "completed" && !outcome.mayHaveCommitted) {
      await deps.idempotency
        .markFailed(ctx, receipt.principalDigest, receipt.version)
        .catch(() => undefined)
    }
    return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
  }

  return (await verifyCompletePrincipal(
    ctx,
    deps,
    identity,
    principal.user._id,
    principal.link._id
  ))
    ? {
        ok: true,
        userId: principal.user._id,
        linkId: principal.link._id,
        created: false,
      }
    : { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
}

async function claimProvisioningReceipt(
  ctx: RepositoryContext,
  deps: ProvisioningDeps,
  identity: NormalizedAuth0Identity,
  principalDigest: string
): Promise<
  | { ok: true; receipt: AuthCallbackIdempotencyProjection; claimId: string }
  | { ok: false }
> {
  const claimId = randomUUID()
  const claimed = await deps.idempotency.claim(ctx, {
    recordId: claimId,
    principalDigest,
    issuer: identity.issuer,
    subject: identity.subject,
    expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
  })
  return claimed.ok
    ? { ok: true, receipt: claimed.value, claimId }
    : { ok: false }
}

export async function provisionPrincipal(
  ctx: RepositoryContext,
  deps: ProvisioningDeps,
  input: ProvisionPrincipalInput
): Promise<ProvisioningResult> {
  if (!input.policy.allowProvisioning) {
    return { ok: false, reasonCode: "PROVISIONING_DENIED" }
  }

  let identity: NormalizedAuth0Identity
  try {
    identity = normalizeTrustedAuth0Claims(input.claims, {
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

  const principalDigest = input.idempotencyKeyDigest
  const receiptResult = await deps.idempotency.findByPrincipalDigest(
    ctx,
    principalDigest
  )
  if (!receiptResult.ok) {
    return {
      ok: false,
      reasonCode:
        receiptResult.code === "VALIDATION_FAILED"
          ? "PROVISIONING_CONFLICT"
          : "LOOKUP_FAILED",
    }
  }
  let receipt = receiptResult.value
  if (receipt && !receiptMatchesIdentity(receipt, identity)) {
    return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
  }

  let exact = await findExactExistingPrincipal(ctx, deps, identity)
  if (receipt?.status === "completed") {
    if (!exact.ok || !receiptMatchesPrincipal(receipt, exact)) {
      return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
    }
    return completeExistingPrincipal(ctx, deps, identity, exact, receipt)
  }

  if (exact.ok) {
    if (!receipt) {
      const claimed = await claimProvisioningReceipt(
        ctx,
        deps,
        identity,
        principalDigest
      )
      if (!claimed.ok) {
        return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
      }
      receipt = claimed.receipt
      if (receipt.status === "completed") {
        if (!receiptMatchesPrincipal(receipt, exact)) {
          return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
        }
      }
    }
    return completeExistingPrincipal(ctx, deps, identity, exact, receipt)
  }

  if (exact.reasonCode !== "MAPPING_MISSING") {
    return {
      ok: false,
      reasonCode: mapExistingPrincipalFailure(exact.reasonCode),
    }
  }

  let claimId: string | null = null
  if (!receipt) {
    const claimed = await claimProvisioningReceipt(
      ctx,
      deps,
      identity,
      principalDigest
    )
    if (!claimed.ok) {
      return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
    }
    receipt = claimed.receipt
    claimId = claimed.claimId
  }

  if (receipt.status === "completed") {
    exact = await findExactExistingPrincipal(ctx, deps, identity)
    if (!exact.ok || !receiptMatchesPrincipal(receipt, exact)) {
      return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
    }
    return completeExistingPrincipal(ctx, deps, identity, exact, receipt)
  }
  if (receipt.status === "in_progress" && claimId !== receipt._id) {
    return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
  }

  const userId = parseInternalUserId(randomUUID())
  const linkId = randomUUID()
  const profileId = randomUUID()
  const auditEventId = randomUUID()
  const occurredAt = new Date()
  const fresh = await deps.runTransaction(ctx, async (txCtx) => {
    const createdUser = await deps.users.createUser(txCtx, {
      userId,
      accountState: input.policy.initialAccountState,
      onboardingState: input.policy.initialOnboardingState,
      defaultLocale: input.policy.defaultLocale,
    })
    if (!createdUser.ok) return createdUser

    const createdLink = await deps.identityLinks.createLink(txCtx, {
      linkId,
      userId,
      issuer: identity.issuer,
      subject: identity.subject,
      connection: identity.connection,
    })
    if (!createdLink.ok) return createdLink

    const ensured = await ensureBaseProfileForPrincipal(txCtx, deps, {
      identity,
      expectedUserId: userId,
      expectedLinkId: linkId,
      profileId,
      auditEventId,
      defaultLocale: input.policy.defaultLocale,
      occurredAt,
    })
    if (!ensured.ok) return ensured

    const completed = await deps.idempotency.complete(txCtx, {
      principalDigest,
      expectedVersion: receipt.version,
      expectedIssuer: identity.issuer,
      expectedSubject: identity.subject,
      userId,
      linkId,
    })
    if (!completed.ok) return completed

    return repositorySuccess({ userId, linkId })
  })

  if (fresh.ok) {
    return (await verifyCompletePrincipal(
      ctx,
      deps,
      identity,
      fresh.value.userId,
      fresh.value.linkId
    ))
      ? { ...fresh.value, ok: true, created: true }
      : { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
  }

  if (
    fresh.code === "BUSINESS_OPERATION_REJECTED" &&
    fresh.failure?.code === "STATE_CONFLICT"
  ) {
    const raced = await findExactExistingPrincipal(ctx, deps, identity)
    if (raced.ok) {
      return completeExistingPrincipal(ctx, deps, identity, raced, receipt)
    }
  }

  if (!fresh.mayHaveCommitted) {
    await deps.idempotency
      .markFailed(ctx, principalDigest, receipt.version)
      .catch(() => undefined)
  }
  return { ok: false, reasonCode: "PROVISIONING_CONFLICT" }
}

export function buildProvisioningEvent(
  ctx: RepositoryContext,
  userId: InternalUserId,
  linkId: string
) {
  return createAccountSecurityEventRequest({
    eventType: "account_provisioned",
    correlationId: ctx.correlationId,
    requestId: ctx.requestId,
    targetUserId: userId,
    identityLinkId: linkId,
    reasonCode: "PROVISIONED",
    occurredAt: new Date(),
  })
}

export function assertProvisioned(result: ProvisioningResult): {
  userId: InternalUserId
  linkId: string
  created: boolean
} {
  if (!result.ok) {
    throw createAuthError(
      result.reasonCode === "PROVISIONING_TOMBSTONE"
        ? "PROVISIONING_TOMBSTONE"
        : result.reasonCode === "PROVISIONING_CONFLICT"
          ? "PROVISIONING_CONFLICT"
          : "PROVISIONING_DENIED"
    )
  }
  return {
    userId: result.userId,
    linkId: result.linkId,
    created: result.created,
  }
}
