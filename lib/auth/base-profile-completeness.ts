import "server-only"

import type { NormalizedAuth0Identity } from "@/lib/auth/auth-types"
import { resolveExactPrincipal } from "@/lib/auth/exact-principal"
import type { InternalUserId } from "@/lib/db/object-id"
import { AccountProfileAuditRepository } from "@/lib/db/repositories/account-profile-audit.repository"
import { IdentityLinkRepository } from "@/lib/db/repositories/identity-link.repository"
import type { ProfileSelfProjection } from "@/lib/db/repositories/profile-document"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { UserRepository } from "@/lib/db/repositories/user.repository"

export const BASE_PROFILE_DEFAULT_DISPLAY_NAME = "Member" as const

export type EnsureBaseProfileDeps = Readonly<{
  users: UserRepository
  identityLinks: IdentityLinkRepository
  profiles: ProfileRepository
  auditEvents: AccountProfileAuditRepository
}>

export type EnsureBaseProfileInput = Readonly<{
  identity: NormalizedAuth0Identity
  expectedUserId: InternalUserId
  expectedLinkId: string
  profileId: string
  auditEventId: string
  defaultLocale: string
  occurredAt: Date
}>

export type EnsureBaseProfileValue = Readonly<{
  profile: ProfileSelfProjection
  profileCreated: boolean
}>

/**
 * Establishes the mandatory private/base profile for a callback-resolved
 * principal. The owner identity is internal-only and every write is performed
 * inside the caller's required Mongo transaction.
 */
export async function ensureBaseProfileForPrincipal(
  context: TransactionalRepositoryContext,
  deps: EnsureBaseProfileDeps,
  input: EnsureBaseProfileInput
): Promise<RepositoryResult<EnsureBaseProfileValue>> {
  assertTransactionalRepositoryContext(context)

  const links = await deps.identityLinks.findAllByPrincipal(context, {
    issuer: input.identity.issuer,
    subject: input.identity.subject,
  })
  if (!links.ok) {
    return repositoryFailure("UNAVAILABLE", "Principal lookup unavailable")
  }

  const exact = await resolveExactPrincipal(links.value, (userId) =>
    deps.users.findByUserId(context, userId)
  )
  if (!exact.ok) {
    return repositoryFailure(
      exact.reasonCode === "ACCOUNT_STATE_DENIED" ||
        exact.reasonCode === "MAPPING_TOMBSTONED"
        ? "FORBIDDEN"
        : "STATE_CONFLICT",
      "Principal is not eligible for profile completeness"
    )
  }

  if (
    exact.user._id !== input.expectedUserId ||
    exact.link._id !== input.expectedLinkId ||
    exact.link.userId !== exact.user._id ||
    exact.link.issuer !== input.identity.issuer ||
    exact.link.subject !== input.identity.subject ||
    exact.link.connection !== input.identity.connection ||
    exact.link.status !== "active"
  ) {
    return repositoryFailure(
      "STATE_CONFLICT",
      "Principal identity does not match profile owner authority"
    )
  }

  const inspected = await deps.profiles.inspectByOwner(context, {
    ownerUserId: exact.user._id,
  })
  if (!inspected.ok) return inspected
  if (inspected.value.status === "duplicate") {
    return repositoryFailure("STATE_CONFLICT", "Duplicate base profiles exist")
  }
  if (inspected.value.status === "corrupt") {
    return repositoryFailure("VALIDATION_FAILED", "Base profile is invalid")
  }
  if (inspected.value.status === "valid") {
    return repositorySuccess(
      Object.freeze({
        profile: inspected.value.profile,
        profileCreated: false,
      })
    )
  }

  const created = await deps.profiles.createProfile(context, {
    profileId: input.profileId,
    userId: exact.user._id,
    displayName: BASE_PROFILE_DEFAULT_DISPLAY_NAME,
    locale: input.defaultLocale,
  })
  if (!created.ok) return created

  const audited = await deps.auditEvents.appendProfileBootstrapped(context, {
    eventId: input.auditEventId,
    profileId: created.value._id,
    userId: exact.user._id,
    occurredAt: input.occurredAt,
  })
  if (!audited.ok) return audited

  return repositorySuccess(
    Object.freeze({ profile: created.value, profileCreated: true })
  )
}
