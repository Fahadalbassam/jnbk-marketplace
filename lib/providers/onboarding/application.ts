import "server-only"

import { randomUUID } from "node:crypto"

import type { MongoClient } from "mongodb"

import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import type { ProviderOnboardingAuditRepository } from "@/lib/db/repositories/provider-onboarding-audit.repository"
import type { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import type { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryErrorCode,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import type { UserRepository } from "@/lib/db/repositories/user.repository"
import {
  runRequiredTransaction,
  type RequiredTransactionOutcome,
  type RequiredTransactionRunner,
} from "@/lib/db/run-with-transaction"
import { MARKETPLACE_ACCOUNT_SCOPE } from "@/lib/domain/marketplace/workspace-capabilities"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import { PROVIDER_CAPABILITY_EVALUATOR_VERSION } from "@/lib/domain/providers/types"

const PROVIDER_ONBOARDING_START_SOURCE = "provider_onboarding_start"

export const PROVIDER_CANDIDATE_START_FAILURE_CODES = Object.freeze([
  "VALIDATION_FAILED",
  "ACCOUNT_STATE_DENIED",
  "PROVIDER_AUTHORITY_CONFLICT",
  "DEPENDENCY_UNAVAILABLE",
  "WRITE_OUTCOME_UNCERTAIN",
  "DATA_INTEGRITY_FAILURE",
] as const)

export type ProviderCandidateStartFailureCode =
  (typeof PROVIDER_CANDIDATE_START_FAILURE_CODES)[number]

export type ProviderCandidateStartResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: ProviderCandidateStartFailureCode }>

export type ProviderCandidateStartContext = Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
}>

/**
 * Deliberately tiny. Never exposes providerProfileId, restriction, grant, or
 * audit identifiers, and never claims activation or public readiness.
 */
export type ProviderCandidateStartDto = Readonly<{
  profileState: "DRAFT"
  publicVisibility: false
  idempotent: boolean
}>

export type ProviderCandidateStartReadDependencies = Readonly<{
  users: Pick<UserRepository, "findByUserId">
  providerProfiles: Pick<ProviderProfileRepository, "findByOwner">
  providerRestrictions: Pick<ProviderRestrictionRepository, "findByOwner">
  capabilityGrants: Pick<CapabilityGrantRepository, "findActiveByScope">
}>

export type ProviderCandidateStartDependencies =
  ProviderCandidateStartReadDependencies &
    Readonly<{
      providerProfiles: Pick<
        ProviderProfileRepository,
        "findByOwner" | "createDraftProfile"
      >
      providerRestrictions: Pick<
        ProviderRestrictionRepository,
        "findByOwner" | "createBaseline"
      >
      capabilityGrants: Pick<
        CapabilityGrantRepository,
        "findActiveByScope" | "issueGrant"
      >
      onboardingAudit: Pick<
        ProviderOnboardingAuditRepository,
        "appendOnboardingStarted"
      >
      runTransaction: RequiredTransactionRunner
    }>

function applicationFailure(
  code: ProviderCandidateStartFailureCode
): ProviderCandidateStartResult<never> {
  return Object.freeze({ ok: false, code })
}

function mapRepositoryFailure(
  code: RepositoryErrorCode
): ProviderCandidateStartFailureCode {
  switch (code) {
    case "FORBIDDEN":
    case "NOT_FOUND":
      return "ACCOUNT_STATE_DENIED"
    case "STATE_CONFLICT":
    case "VERSION_CONFLICT":
    case "IDEMPOTENCY_CONFLICT":
    case "FEATURE_INACTIVE":
      return "PROVIDER_AUTHORITY_CONFLICT"
    case "UNCERTAIN_WRITE":
      return "WRITE_OUTCOME_UNCERTAIN"
    case "VALIDATION_FAILED":
      return "DATA_INTEGRITY_FAILURE"
    case "UNAVAILABLE":
      return "DEPENDENCY_UNAVAILABLE"
  }
}

function candidateRepositoryContext(
  context: ProviderCandidateStartContext
): RepositoryContext {
  return Object.freeze({
    ...context.repositoryContext,
    actorUserId: context.principal.userId,
  })
}

/**
 * Base first-login onboarding completion and account eligibility are
 * re-verified against a fresh read every call; the trusted principal is
 * never trusted alone for a mutating command.
 */
async function verifyCandidateStartEligibility(
  context: ProviderCandidateStartContext,
  dependencies: Pick<ProviderCandidateStartReadDependencies, "users">,
  repositoryContext: RepositoryContext
): Promise<RepositoryResult<true>> {
  if (context.principal.accountState !== "enabled") {
    return repositoryFailure("FORBIDDEN", "Account state is not enabled")
  }

  const user = await dependencies.users.findByUserId(
    repositoryContext,
    context.principal.userId
  )
  if (!user.ok) return user
  if (!user.value || user.value.deletedAt !== undefined) {
    return repositoryFailure("FORBIDDEN", "Account is not available")
  }
  if (
    user.value._id !== context.principal.userId ||
    user.value.accountState !== "enabled" ||
    user.value.securityVersion !== repositoryContext.securityVersion
  ) {
    return repositoryFailure("FORBIDDEN", "Account state is not enabled")
  }
  if (user.value.onboardingState !== "completed") {
    return repositoryFailure("FORBIDDEN", "Base onboarding is not completed")
  }

  return repositorySuccess(true)
}

/**
 * Fails closed on any existing provider authority for the owner, including
 * partial state (e.g. a restriction or grant without a profile). A1 never
 * repairs or reinterprets partial state as safe to continue.
 */
async function assertNoConflictingProviderAuthority(
  context: ProviderCandidateStartContext,
  dependencies: ProviderCandidateStartReadDependencies,
  repositoryContext: RepositoryContext,
  asOf: Date
): Promise<RepositoryResult<true>> {
  const profile = await dependencies.providerProfiles.findByOwner(
    repositoryContext,
    { ownerUserId: context.principal.userId }
  )
  if (!profile.ok) return profile

  const restriction = await dependencies.providerRestrictions.findByOwner(
    repositoryContext,
    context.principal.userId
  )
  if (!restriction.ok) return restriction

  const grant = await dependencies.capabilityGrants.findActiveByScope(
    repositoryContext,
    {
      userId: context.principal.userId,
      capabilityCode: "services.provider",
      scopeType: MARKETPLACE_ACCOUNT_SCOPE.scopeType,
      scopeId: MARKETPLACE_ACCOUNT_SCOPE.scopeId,
    },
    asOf
  )
  if (!grant.ok) return grant

  if (
    profile.value !== null ||
    restriction.value !== null ||
    grant.value !== null
  ) {
    return repositoryFailure(
      "STATE_CONFLICT",
      "Provider authority already exists or is partially established for owner"
    )
  }

  return repositorySuccess(true)
}

export function bindProviderCandidateStartTransactionRunner(
  client: MongoClient
): RequiredTransactionRunner {
  return (context, run) => runRequiredTransaction(client, context, run)
}

/**
 * Atomically creates the owned draft provider profile, its explicit
 * restriction baseline (providerActivityBlocked/publicationBlocked/
 * publicProfileBlocked all false), and the account-scoped `services.provider`
 * capability grant, plus a sanitized `provider.onboarding.started` audit
 * event. Never issues `service.publish`, never activates the profile, and
 * never enables public visibility.
 *
 * `providerProfileId` must be pre-minted by the caller (the idempotency
 * claim's resourceId) so retries of the same command resolve to the same
 * resource; the other identifiers are minted fresh on each transaction
 * attempt since Mongo may retry the callback internally before committing.
 */
export async function startProviderCandidate(
  context: ProviderCandidateStartContext,
  providerProfileId: string,
  dependencies: ProviderCandidateStartDependencies
): Promise<ProviderCandidateStartResult<ProviderCandidateStartDto>> {
  let parsedProfileId: string
  try {
    parsedProfileId = parseProviderProfileId(providerProfileId)
  } catch {
    return applicationFailure("VALIDATION_FAILED")
  }

  const repositoryContext = candidateRepositoryContext(context)
  if (
    !Number.isSafeInteger(repositoryContext.securityVersion) ||
    repositoryContext.securityVersion < 1
  ) {
    return applicationFailure("DATA_INTEGRITY_FAILURE")
  }

  let transaction: RequiredTransactionOutcome<ProviderCandidateStartDto>
  try {
    transaction = await dependencies.runTransaction(
      repositoryContext,
      async (transactionContext) => {
        const now = new Date()

        const eligibility = await verifyCandidateStartEligibility(
          context,
          dependencies,
          transactionContext
        )
        if (!eligibility.ok) return eligibility

        const noConflict = await assertNoConflictingProviderAuthority(
          context,
          dependencies,
          transactionContext,
          now
        )
        if (!noConflict.ok) return noConflict

        const profile = await dependencies.providerProfiles.createDraftProfile(
          transactionContext,
          { providerProfileId: parsedProfileId, userId: context.principal.userId }
        )
        if (!profile.ok) return profile
        if (
          profile.value._id !== parsedProfileId ||
          profile.value.userId !== context.principal.userId ||
          profile.value.state !== "draft" ||
          profile.value.publicVisibility !== false
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Created provider profile authority is invalid"
          )
        }

        const restriction = await dependencies.providerRestrictions.createBaseline(
          transactionContext,
          {
            restrictionId: randomUUID(),
            ownerUserId: context.principal.userId,
            providerProfileId: parseProviderProfileId(parsedProfileId),
            sourceType: PROVIDER_ONBOARDING_START_SOURCE,
            sourceId: parsedProfileId,
          }
        )
        if (!restriction.ok) return restriction
        if (
          restriction.value.ownerUserId !== context.principal.userId ||
          restriction.value.providerProfileId !== parsedProfileId ||
          restriction.value.providerActivityBlocked !== false ||
          restriction.value.publicationBlocked !== false ||
          restriction.value.publicProfileBlocked !== false
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Created provider restriction baseline is invalid"
          )
        }

        const grant = await dependencies.capabilityGrants.issueGrant(
          transactionContext,
          {
            grantId: randomUUID(),
            userId: context.principal.userId,
            capabilityCode: "services.provider",
            scopeType: MARKETPLACE_ACCOUNT_SCOPE.scopeType,
            scopeId: MARKETPLACE_ACCOUNT_SCOPE.scopeId,
            sourceType: PROVIDER_ONBOARDING_START_SOURCE,
            sourceId: parsedProfileId,
            issuedBy: context.principal.userId,
            effectiveFrom: now,
            effectiveUntil: null,
            policyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
          }
        )
        if (!grant.ok) return grant
        if (
          grant.value.userId !== context.principal.userId ||
          grant.value.capabilityCode !== "services.provider" ||
          grant.value.status !== "active" ||
          grant.value.scopeType !== MARKETPLACE_ACCOUNT_SCOPE.scopeType ||
          grant.value.scopeId !== MARKETPLACE_ACCOUNT_SCOPE.scopeId
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Issued provider capability grant is invalid"
          )
        }

        const audit = await dependencies.onboardingAudit.appendOnboardingStarted(
          transactionContext,
          {
            eventId: randomUUID(),
            providerProfileId: parsedProfileId,
            ownerUserId: context.principal.userId,
            occurredAt: now,
          }
        )
        if (!audit.ok) return audit

        return repositorySuccess(
          Object.freeze({
            profileState: "DRAFT" as const,
            publicVisibility: false as const,
            idempotent: false,
          })
        )
      }
    )
  } catch {
    return applicationFailure("DEPENDENCY_UNAVAILABLE")
  }

  if (transaction.ok) {
    return Object.freeze({ ok: true, value: transaction.value })
  }
  if (
    transaction.code === "UNKNOWN_COMMIT_RESULT" ||
    transaction.mayHaveCommitted
  ) {
    return applicationFailure("WRITE_OUTCOME_UNCERTAIN")
  }
  if (transaction.failure) {
    return applicationFailure(mapRepositoryFailure(transaction.failure.code))
  }
  return applicationFailure("DEPENDENCY_UNAVAILABLE")
}

/**
 * Reads current owned provider-candidate state for idempotent replay or
 * status projection. Returns `null` only when no provider authority exists
 * at all for the owner; any partial combination is reported as invalid so
 * callers fail closed rather than fabricate a completed result.
 */
export async function loadOwnedProviderCandidateState(
  context: ProviderCandidateStartContext,
  dependencies: ProviderCandidateStartReadDependencies,
  repositoryContext: RepositoryContext
): Promise<RepositoryResult<ProviderCandidateStartDto | null>> {
  const profile = await dependencies.providerProfiles.findByOwner(
    repositoryContext,
    { ownerUserId: context.principal.userId }
  )
  if (!profile.ok) return profile

  const restriction = await dependencies.providerRestrictions.findByOwner(
    repositoryContext,
    context.principal.userId
  )
  if (!restriction.ok) return restriction

  const grant = await dependencies.capabilityGrants.findActiveByScope(
    repositoryContext,
    {
      userId: context.principal.userId,
      capabilityCode: "services.provider",
      scopeType: MARKETPLACE_ACCOUNT_SCOPE.scopeType,
      scopeId: MARKETPLACE_ACCOUNT_SCOPE.scopeId,
    },
    new Date()
  )
  if (!grant.ok) return grant

  if (
    profile.value === null &&
    restriction.value === null &&
    grant.value === null
  ) {
    return repositorySuccess(null)
  }

  if (
    profile.value === null ||
    restriction.value === null ||
    grant.value === null ||
    profile.value.userId !== context.principal.userId ||
    profile.value.state !== "draft" ||
    profile.value.publicVisibility !== false ||
    restriction.value.providerProfileId !== profile.value._id ||
    restriction.value.providerActivityBlocked !== false ||
    restriction.value.publicationBlocked !== false ||
    restriction.value.publicProfileBlocked !== false
  ) {
    return repositoryFailure(
      "STATE_CONFLICT",
      "Provider candidate authority is in a partial or unexpected state"
    )
  }

  return repositorySuccess(
    Object.freeze({
      profileState: "DRAFT" as const,
      publicVisibility: false as const,
      idempotent: true,
    })
  )
}
