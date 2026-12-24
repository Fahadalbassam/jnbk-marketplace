import "server-only"

import { randomUUID } from "node:crypto"

import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import {
  createFirstPrivateGigRepositorySource,
  createProviderAgreementRepositorySource,
  createProviderRestrictionRepositorySource,
  type ProviderFirstPrivateGigPolicySource,
  type ProviderPolicyReadContext,
} from "@/lib/account/marketplace-workspace-policy-sources"
import type { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import type { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import type { ProviderOnboardingAuditRepository } from "@/lib/db/repositories/provider-onboarding-audit.repository"
import {
  mapProviderProfileOwnerProjectionToDomain,
  type ProviderProfileOwnerProjection,
} from "@/lib/db/repositories/provider-profile-document"
import type { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import type { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import type { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import {
  buildProviderActivationReadinessProof,
  type ProviderReadinessInput,
} from "@/lib/domain/providers/provider-readiness"
import type {
  AgreementAcceptanceProjection,
  OwnedProviderProfile,
  RestrictionProjection,
} from "@/lib/domain/providers/types"

export const PROVIDER_AUTO_ACTIVATION_REASON_CODE =
  "provider-onboarding-complete" as const

export type ProviderAutoActivationCommandContext = Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
}>

export type ProviderAutoActivationCommandInput = Readonly<{
  activationAuditEventId: string
}>

export type ProviderAutoActivationCommandDependencies = Readonly<{
  providerProfiles: Pick<
    ProviderProfileRepository,
    "findByOwner" | "transitionStateByOwner"
  >
  providerRestrictions: Pick<ProviderRestrictionRepository, "findByOwner">
  providerAgreements: Pick<ProviderAgreementVersionRepository, "findCurrent"> &
    Pick<ProviderAgreementAcceptanceRepository, "findExact">
  providerFirstPrivateGig: Pick<ServiceGigRepository, "listOwnedHeads">
  onboardingAudit: Pick<
    ProviderOnboardingAuditRepository,
    "appendActivationCompleted"
  >
  now?: () => Date
}>

export type ProviderAutoActivationOutcome = Readonly<
  | { kind: "ALREADY_ACTIVE" }
  | { kind: "ACTIVATED"; profileVersion: number }
  | { kind: "NOT_READY" }
  | { kind: "BLOCKED" }
>

function mapProfile(
  projection: ProviderProfileOwnerProjection
): OwnedProviderProfile | null {
  try {
    return mapProviderProfileOwnerProjectionToDomain(
      projection
    ) as unknown as OwnedProviderProfile
  } catch {
    return null
  }
}

async function readRestrictions(
  dependencies: ProviderAutoActivationCommandDependencies,
  context: ProviderPolicyReadContext
): Promise<RestrictionProjection | null> {
  const source = createProviderRestrictionRepositorySource(
    dependencies.providerRestrictions
  )
  const result = await source.readCurrent(context)
  return result.status === "AVAILABLE" ? result.value : null
}

async function readAgreements(
  dependencies: ProviderAutoActivationCommandDependencies,
  context: ProviderPolicyReadContext
): Promise<AgreementAcceptanceProjection | null> {
  const source = createProviderAgreementRepositorySource({
    versions: dependencies.providerAgreements,
    acceptances: dependencies.providerAgreements,
  })
  const result = await source.readCurrent(context)
  return result.status === "AVAILABLE" ? result.value : null
}

async function readFirstPrivateGigPresent(
  dependencies: ProviderAutoActivationCommandDependencies,
  context: ProviderPolicyReadContext,
  profile: OwnedProviderProfile
): Promise<boolean | null> {
  const source: ProviderFirstPrivateGigPolicySource =
    createFirstPrivateGigRepositorySource(dependencies.providerFirstPrivateGig)
  const result = await source.readCurrent({ ...context, profile })
  return result.status === "AVAILABLE" ? result.value.present : null
}

function buildReadinessInput(input: {
  principal: JnbkPrincipal
  profile: OwnedProviderProfile
  agreements: AgreementAcceptanceProjection
  restrictions: RestrictionProjection
  firstPrivateGigDraftPresent: boolean
  evaluatedAt: Date
}): ProviderReadinessInput {
  return Object.freeze({
    accountState: input.principal.accountState,
    profile: input.profile,
    phoneVerification: Object.freeze({ verified: false }),
    agreements: input.agreements,
    restrictions: input.restrictions,
    firstPrivateGigDraftPresent: input.firstPrivateGigDraftPresent,
    evaluatedAt: input.evaluatedAt,
  })
}

/**
 * Idempotent draft→active activation inside an existing required transaction.
 * Never mutates publicVisibility, never grants service.publish, and never
 * accepts caller-supplied readiness booleans or phone bypass flags.
 */
export async function attemptProviderAutoActivationInTransaction(
  context: ProviderAutoActivationCommandContext,
  commandInput: ProviderAutoActivationCommandInput,
  dependencies: ProviderAutoActivationCommandDependencies,
  transactionContext: TransactionalRepositoryContext
): Promise<RepositoryResult<ProviderAutoActivationOutcome>> {
  let evaluatedAt: Date
  try {
    evaluatedAt = (dependencies.now ?? (() => new Date()))()
  } catch {
    return repositoryFailure("UNAVAILABLE", "Activation clock unavailable")
  }

  if (
    transactionContext.actorUserId !== context.principal.userId ||
    context.repositoryContext.actorUserId !== context.principal.userId ||
    !(evaluatedAt instanceof Date) ||
    !Number.isFinite(evaluatedAt.getTime())
  ) {
    return repositoryFailure("VALIDATION_FAILED", "Activation context is invalid")
  }

  const profileResult = await dependencies.providerProfiles.findByOwner(
    transactionContext,
    { ownerUserId: context.principal.userId }
  )
  if (!profileResult.ok) return profileResult
  if (
    profileResult.value === null ||
    profileResult.value.userId !== context.principal.userId
  ) {
    return repositoryFailure("NOT_FOUND", "Provider profile not found")
  }

  const profile = mapProfile(profileResult.value)
  if (profile === null) {
    return repositoryFailure("VALIDATION_FAILED", "Provider profile is invalid")
  }

  if (profile.state === "active") {
    return repositorySuccess(Object.freeze({ kind: "ALREADY_ACTIVE" as const }))
  }

  if (profile.state === "restricted" || profile.state === "archived") {
    return repositorySuccess(Object.freeze({ kind: "BLOCKED" as const }))
  }

  let providerProfileId: string
  try {
    providerProfileId = parseProviderProfileId(profileResult.value._id)
  } catch {
    return repositoryFailure("VALIDATION_FAILED", "Provider profile id is invalid")
  }

  const sourceContext: ProviderPolicyReadContext = Object.freeze({
    principal: context.principal,
    repositoryContext: transactionContext,
    evaluatedAt,
    providerProfileId,
  })

  const restrictions = await readRestrictions(dependencies, sourceContext)
  if (restrictions === null) {
    return repositoryFailure(
      "UNAVAILABLE",
      "Activation readiness dependencies unavailable"
    )
  }

  const agreements = await readAgreements(dependencies, sourceContext)
  if (agreements === null) {
    return repositoryFailure(
      "UNAVAILABLE",
      "Activation readiness dependencies unavailable"
    )
  }

  const firstPrivateGigPresent = await readFirstPrivateGigPresent(
    dependencies,
    sourceContext,
    profile
  )

  if (firstPrivateGigPresent === null) {
    return repositoryFailure(
      "UNAVAILABLE",
      "Activation readiness dependencies unavailable"
    )
  }

  const readinessInput = buildReadinessInput({
    principal: context.principal,
    profile,
    agreements,
    restrictions,
    firstPrivateGigDraftPresent: firstPrivateGigPresent,
    evaluatedAt,
  })

  const proof = buildProviderActivationReadinessProof({
    principalUserId: context.principal.userId,
    readinessInput,
  })
  if (proof === null) {
    return repositorySuccess(Object.freeze({ kind: "NOT_READY" as const }))
  }

  const transition = await dependencies.providerProfiles.transitionStateByOwner(
    transactionContext,
    { ownerUserId: context.principal.userId },
    profile.version,
    Object.freeze({
      nextState: "active",
      reasonCode: PROVIDER_AUTO_ACTIVATION_REASON_CODE,
      activationProof: proof,
    })
  )
  if (!transition.ok) return transition

  const audit = await dependencies.onboardingAudit.appendActivationCompleted(
    transactionContext,
    Object.freeze({
      eventId: commandInput.activationAuditEventId,
      providerProfileId,
      ownerUserId: context.principal.userId,
      evaluatorVersion: proof.evaluatorVersion,
      occurredAt: evaluatedAt,
    })
  )
  if (!audit.ok) return audit

  return repositorySuccess(
    Object.freeze({
      kind: "ACTIVATED" as const,
      profileVersion: transition.value.profile.version,
    })
  )
}

export function createProviderActivationAuditEventId(): string {
  return randomUUID()
}
