import "server-only"

import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UserRepository } from "@/lib/db/repositories/user.repository"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"

export type ReconcileProviderAccountEligibility = Readonly<{
  principal: JnbkPrincipal
  securityVersion: number
}>

export async function verifyReconcileProviderAccountEligibility(
  repositoryContext: RepositoryContext | TransactionalRepositoryContext,
  ownerUserId: InternalUserId,
  evaluatedAt: Date,
  dependencies: Readonly<{
    users: Pick<UserRepository, "findByUserId">
    capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
  }>
): Promise<
  | Readonly<{ ok: true; value: ReconcileProviderAccountEligibility }>
  | Readonly<{ ok: false; reason: string }>
> {
  const user = await dependencies.users.findByUserId(
    repositoryContext,
    ownerUserId
  )
  if (!user.ok) {
    return Object.freeze({ ok: false, reason: "owner account unavailable" })
  }
  if (
    user.value === null ||
    user.value._id !== ownerUserId ||
    user.value.accountState !== "enabled" ||
    user.value.deletedAt !== undefined ||
    user.value.onboardingState !== "completed"
  ) {
    return Object.freeze({ ok: false, reason: "owner account unavailable" })
  }

  const grant = await dependencies.capabilityGrants.findActiveByScope(
    Object.freeze({
      ...repositoryContext,
      securityVersion: user.value.securityVersion,
    }),
    {
      userId: ownerUserId,
      capabilityCode: "services.provider",
      scopeType: MARKETPLACE_ACCOUNT_SCOPE.scopeType,
      scopeId: MARKETPLACE_ACCOUNT_SCOPE.scopeId,
    },
    evaluatedAt
  )
  if (!grant.ok) {
    return Object.freeze({ ok: false, reason: "provider capability unavailable" })
  }
  if (
    grant.value === null ||
    grant.value.userId !== ownerUserId ||
    grant.value.capabilityCode !== "services.provider" ||
    grant.value.status !== "active" ||
    grant.value.scopeType !== MARKETPLACE_ACCOUNT_SCOPE.scopeType ||
    grant.value.scopeId !== MARKETPLACE_ACCOUNT_SCOPE.scopeId
  ) {
    return Object.freeze({ ok: false, reason: "provider capability unavailable" })
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      securityVersion: user.value.securityVersion,
      principal: Object.freeze({
        userId: ownerUserId,
        accountState: user.value.accountState,
        onboardingState: user.value.onboardingState,
        locale: user.value.defaultLocale,
        identityLinkId: "dev-provider-auto-activation",
        authenticatedAt: evaluatedAt,
      }),
    }),
  })
}
