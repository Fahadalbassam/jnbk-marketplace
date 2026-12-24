import "server-only"

import { randomUUID } from "node:crypto"

import type { Db, MongoClient } from "mongodb"

import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import { rethrowMongoTransactionControlError } from "@/lib/db/repositories/insert-error"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import { mapProviderProfileOwnerProjectionToDomain } from "@/lib/db/repositories/provider-profile-document"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import {
  ServiceGigRepository,
  type ServiceGigOwnerScope,
} from "@/lib/db/repositories/service-gig.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import { UserRepository } from "@/lib/db/repositories/user.repository"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import { evaluateProviderWorkspaceCapability } from "@/lib/domain/providers/capability-evaluator"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import type {
  ServiceOwnerLifecycleContext,
  ServiceOwnerLifecycleDependencies,
  ServiceOwnerLifecycleResult,
} from "@/lib/services/gigs/service-owner-lifecycle-application"
import { createPublicationAuthorityReaders } from "@/lib/services/gigs/service-publication-runtime"

export type ServiceOwnerLifecycleRuntimeInput = Readonly<{
  client: MongoClient
  db: Db
  now?: () => Date
  uuid?: () => string
}>

function latchTrustedRuntimeNow(source: () => Date): () => Date {
  const value = source()
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new TypeError("Service owner lifecycle trusted time is invalid")
  }
  const timestamp = value.getTime()
  return () => new Date(timestamp)
}

async function authorizeEnabledOwner(
  serviceGigs: ServiceGigRepository,
  context: ServiceOwnerLifecycleContext,
  serviceId: string
): Promise<
  ServiceOwnerLifecycleResult<
    Readonly<{ scope: ServiceGigOwnerScope; head: ServiceGigHeadRecord }>
  >
> {
  if (
    context.principal.accountState !== "enabled" ||
    context.repositoryContext.actorUserId !== context.principal.userId
  ) {
    return Object.freeze({ ok: false, code: "AUTHORIZATION_DENIED" })
  }

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service Gig owner lifecycle serviceId"
    )
  } catch {
    return Object.freeze({ ok: false, code: "RESOURCE_NOT_FOUND" })
  }

  let read
  try {
    read = await serviceGigs.findOwnedHeadForUploadParent(
      context.repositoryContext,
      context.principal.userId,
      parsedServiceId
    )
  } catch {
    return Object.freeze({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
  }
  if (!read.ok) {
    return Object.freeze({
      ok: false,
      code:
        read.code === "NOT_FOUND"
          ? "RESOURCE_NOT_FOUND"
          : read.code === "FORBIDDEN"
            ? "AUTHORIZATION_DENIED"
            : "DEPENDENCY_UNAVAILABLE",
    })
  }
  if (
    !read.value ||
    read.value.ownerUserId !== context.principal.userId ||
    read.value.serviceId !== parsedServiceId
  ) {
    return Object.freeze({ ok: false, code: "RESOURCE_NOT_FOUND" })
  }

  return Object.freeze({
    ok: true,
    value: Object.freeze({
      scope: Object.freeze({
        ownerUserId: read.value.ownerUserId,
        providerProfileId: read.value.providerProfileId,
      }),
      head: read.value,
    }),
  })
}

async function authorizeReplacementStart(
  repositories: Readonly<{
    users: UserRepository
    profiles: ProviderProfileRepository
    restrictions: ProviderRestrictionRepository
    grants: CapabilityGrantRepository
  }>,
  context: TransactionalRepositoryContext,
  scope: ServiceGigOwnerScope,
  now: Date
): Promise<RepositoryResult<unknown>> {
  try {
    if (context.actorUserId !== scope.ownerUserId) {
      return repositoryFailure("FORBIDDEN", "Replacement actor mismatch")
    }
    const user = await repositories.users.findByUserId(
      context,
      scope.ownerUserId
    )
    if (!user.ok)
      return repositoryFailure("UNAVAILABLE", "Replacement account unavailable")
    if (
      !user.value ||
      user.value._id !== scope.ownerUserId ||
      user.value.accountState !== "enabled" ||
      user.value.onboardingState !== "completed" ||
      user.value.deletedAt !== undefined ||
      user.value.securityVersion !== context.securityVersion
    ) {
      return repositoryFailure("FORBIDDEN", "Replacement account denied")
    }

    const grant = await repositories.grants.findActiveByScope(
      context,
      {
        userId: scope.ownerUserId,
        capabilityCode: "services.provider",
        ...MARKETPLACE_ACCOUNT_SCOPE,
      },
      now
    )
    if (!grant.ok)
      return repositoryFailure(
        "UNAVAILABLE",
        "Replacement capability unavailable"
      )
    if (
      !grant.value ||
      grant.value.userId !== scope.ownerUserId ||
      grant.value.capabilityCode !== "services.provider" ||
      grant.value.status !== "active" ||
      grant.value.scopeType !== MARKETPLACE_ACCOUNT_SCOPE.scopeType ||
      grant.value.scopeId !== MARKETPLACE_ACCOUNT_SCOPE.scopeId
    ) {
      return repositoryFailure("FORBIDDEN", "Replacement capability denied")
    }

    const profileRead = await repositories.profiles.findByOwner(context, {
      ownerUserId: scope.ownerUserId,
    })
    if (!profileRead.ok)
      return repositoryFailure("UNAVAILABLE", "Replacement profile unavailable")
    if (
      !profileRead.value ||
      profileRead.value._id !== scope.providerProfileId ||
      profileRead.value.userId !== scope.ownerUserId
    ) {
      return repositoryFailure("FORBIDDEN", "Replacement profile denied")
    }
    const mapped = mapProviderProfileOwnerProjectionToDomain(profileRead.value)
    const profile = Object.freeze({
      ...mapped,
      providerProfileId: parseProviderProfileId(mapped.providerProfileId),
    })

    const restrictions = await repositories.restrictions.findByOwner(
      context,
      scope.ownerUserId
    )
    if (!restrictions.ok)
      return repositoryFailure(
        "UNAVAILABLE",
        "Replacement restrictions unavailable"
      )
    if (
      !restrictions.value ||
      restrictions.value.ownerUserId !== scope.ownerUserId ||
      restrictions.value.providerProfileId !== scope.providerProfileId
    ) {
      return repositoryFailure("FORBIDDEN", "Replacement restrictions denied")
    }

    const allowed = evaluateProviderWorkspaceCapability({
      principalUserId: scope.ownerUserId,
      accountState: user.value.accountState,
      profile,
      restrictions: restrictions.value,
      evaluatedAt: now,
    }).allowed
    return allowed
      ? repositorySuccess(null)
      : repositoryFailure("FORBIDDEN", "Replacement capability denied")
  } catch (error) {
    rethrowMongoTransactionControlError(error)
    return repositoryFailure("UNAVAILABLE", "Replacement authority unavailable")
  }
}

/** Construct the production Mongo boundary used by owner lifecycle commands. */
export function createServiceOwnerLifecycleRuntimeDependencies(
  input: ServiceOwnerLifecycleRuntimeInput
): ServiceOwnerLifecycleDependencies {
  const now = latchTrustedRuntimeNow(input.now ?? (() => new Date()))
  const serviceGigs = new ServiceGigRepository({ db: input.db, now })
  const users = new UserRepository({ db: input.db })
  const profiles = new ProviderProfileRepository({ db: input.db, now })
  const restrictions = new ProviderRestrictionRepository({ db: input.db })
  const grants = new CapabilityGrantRepository({ db: input.db, now })
  const readers = createPublicationAuthorityReaders({
    users,
    profiles,
    restrictions,
    grants,
    phones: new PhoneVerificationEvidenceRepository({ db: input.db }),
    versions: new ProviderAgreementVersionRepository({ db: input.db }),
    acceptances: new ProviderAgreementAcceptanceRepository({ db: input.db }),
    beneficiaries: new SettlementBeneficiaryRepository({ db: input.db }),
  })

  return Object.freeze({
    serviceGigs,
    publications: new ServicePublicationRepository({ db: input.db }),
    audit: new ServiceGigAuditRepository({ db: input.db }),
    idempotency: new ServiceGigIdempotencyRepository({ db: input.db, now }),
    runTransaction: (context, run) =>
      runServiceGigTransaction(input.client, context, run),
    now,
    uuid: input.uuid ?? randomUUID,
    authorizeEnabledOwner: (context, serviceId) =>
      authorizeEnabledOwner(serviceGigs, context, serviceId),
    resolvePublicationAuthority: readers.resolveAuthority,
    authorizeReplacementStart: (context, scope, evaluatedAt) =>
      authorizeReplacementStart(
        { users, profiles, restrictions, grants },
        context,
        scope,
        evaluatedAt
      ),
  })
}
