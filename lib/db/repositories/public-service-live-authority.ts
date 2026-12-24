import "server-only"

import { evaluateAccountPrimaryPhoneReadiness } from "@/lib/account/phone-verification/readiness"
import type { InternalUserId } from "@/lib/db/object-id"
import type { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import type { PublicProviderProfileRepository } from "@/lib/db/repositories/public-provider-profile.repository"
import type { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import type { UserRepository } from "@/lib/db/repositories/user.repository"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import {
  isAccountStateEligibleForPublicProjection,
  isProfileContentCompleteForPublication,
  parseProviderProfileId,
} from "@/lib/domain/providers/provider-profile"
import type { PublicServiceLiveAuthority } from "@/lib/domain/services/gigs/public-read-eligibility"
import { getCurrentProviderAgreementEligibilityForPublicProjection } from "@/lib/providers/agreement/readiness"
import type { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import type { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import type { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"

export type PublicServiceAuthorityScope = Readonly<{
  ownerUserId: InternalUserId
  providerProfileId: string
}>

export type PublicServiceLiveAuthorityDependencies = Readonly<{
  users: Pick<UserRepository, "findByUserId">
  profiles: Pick<PublicProviderProfileRepository, "findByOwner">
  restrictions: Pick<ProviderRestrictionRepository, "findByOwner">
  grants: Pick<CapabilityGrantRepository, "listActiveForUser">
  phones: Pick<PhoneVerificationEvidenceRepository, "findCurrentByOwnerPurpose">
  versions: Pick<ProviderAgreementVersionRepository, "findCurrent">
  acceptances: Pick<ProviderAgreementAcceptanceRepository, "findExact">
}>

export async function evaluatePublicServiceLiveAuthority(
  context: RepositoryContext,
  scope: PublicServiceAuthorityScope,
  now: Date,
  repositories: PublicServiceLiveAuthorityDependencies
): Promise<PublicServiceLiveAuthority> {
  try {
    const user = await repositories.users.findByUserId(
      context,
      scope.ownerUserId
    )
    if (!user.ok) {
      return Object.freeze({ eligible: false, dependencyUnavailable: true })
    }
    if (!user.value) {
      return Object.freeze({ eligible: false, dependencyUnavailable: false })
    }
    if (
      user.value.accountState !== "enabled" ||
      user.value.onboardingState !== "completed" ||
      user.value.deletedAt != null
    ) {
      return Object.freeze({ eligible: false, dependencyUnavailable: false })
    }
    if (!isAccountStateEligibleForPublicProjection(user.value.accountState)) {
      return Object.freeze({ eligible: false, dependencyUnavailable: false })
    }

    const profileRead = await repositories.profiles.findByOwner(context, {
      ownerUserId: scope.ownerUserId,
    })
    if (!profileRead.ok) {
      return Object.freeze({ eligible: false, dependencyUnavailable: true })
    }
    if (
      !profileRead.value ||
      profileRead.value._id !== scope.providerProfileId ||
      profileRead.value.userId !== scope.ownerUserId ||
      profileRead.value.state !== "active" ||
      profileRead.value.publicVisibility !== true
    ) {
      return Object.freeze({ eligible: false, dependencyUnavailable: false })
    }

    const mapped = mapProviderProfileOwnerProjectionToDomain(profileRead.value)
    const profile = {
      ...mapped,
      providerProfileId: parseProviderProfileId(mapped.providerProfileId),
    }
    if (!isProfileContentCompleteForPublication(profile.content)) {
      return Object.freeze({ eligible: false, dependencyUnavailable: false })
    }

    const restrictions = await repositories.restrictions.findByOwner(
      context,
      scope.ownerUserId
    )
    if (!restrictions.ok) {
      return Object.freeze({ eligible: false, dependencyUnavailable: true })
    }
    if (
      !restrictions.value ||
      restrictions.value.ownerUserId !== scope.ownerUserId ||
      restrictions.value.providerProfileId !== scope.providerProfileId ||
      restrictions.value.providerActivityBlocked !== false ||
      restrictions.value.publicationBlocked !== false ||
      restrictions.value.publicProfileBlocked !== false
    ) {
      return Object.freeze({ eligible: false, dependencyUnavailable: false })
    }

    const phone = await evaluateAccountPrimaryPhoneReadiness(
      context,
      { ownerUserId: scope.ownerUserId, now },
      { evidenceRepository: repositories.phones }
    )
    if (!phone.ready) {
      return Object.freeze({
        eligible: false,
        dependencyUnavailable: phone.reason === "DEPENDENCY_UNAVAILABLE",
      })
    }

    const agreement =
      await getCurrentProviderAgreementEligibilityForPublicProjection(
        {
          ownerUserId: scope.ownerUserId,
          providerCandidateId: scope.providerProfileId,
          repositoryContext: context,
          evaluatedAt: now,
        },
        {
          versions: repositories.versions,
          acceptances: repositories.acceptances,
        }
      )
    if (!agreement.ok) {
      return Object.freeze({
        eligible: false,
        dependencyUnavailable: agreement.code === "DEPENDENCY_UNAVAILABLE",
      })
    }
    if (!agreement.value.eligible) {
      return Object.freeze({ eligible: false, dependencyUnavailable: false })
    }

    const grantRead = await repositories.grants.listActiveForUser(
      context,
      scope.ownerUserId,
      now
    )
    if (!grantRead.ok) {
      return Object.freeze({ eligible: false, dependencyUnavailable: true })
    }
    for (const capabilityCode of ["services.provider", "service.publish"] as const) {
      if (
        !grantRead.value.some(
          (grant) =>
            grant.capabilityCode === capabilityCode &&
            grant.scopeType === MARKETPLACE_ACCOUNT_SCOPE.scopeType &&
            grant.scopeId === MARKETPLACE_ACCOUNT_SCOPE.scopeId
        )
      ) {
        return Object.freeze({ eligible: false, dependencyUnavailable: false })
      }
    }

    return Object.freeze({ eligible: true, dependencyUnavailable: false })
  } catch {
    return Object.freeze({ eligible: false, dependencyUnavailable: true })
  }
}
