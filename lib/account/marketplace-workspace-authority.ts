import "server-only"

import type { Db } from "mongodb"

import {
  createProviderAgreementRepositorySource,
  createFirstPrivateGigRepositorySource,
  createProviderPhoneVerificationRepositorySource,
  createProviderProfileRepositorySource,
  createProviderRestrictionRepositorySource,
  isProviderProfileContentProjection,
  providerPolicySourceFailure,
  type ProviderAgreementPolicySource,
  type ProviderFirstPrivateGigPolicySource,
  type ProviderPhoneVerificationPolicySource,
  type ProviderPolicyReadContext,
  type ProviderPolicySourceResult,
  type ProviderPolicySourceStatus,
  type ProviderProfileReadSource,
  type ProviderRestrictionPolicySource,
} from "@/lib/account/marketplace-workspace-policy-sources"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import { CapabilityGrantRepository } from "@/lib/db/repositories/capability-grant.repository"
import { PhoneVerificationEvidenceRepository } from "@/lib/db/repositories/phone-verification-evidence.repository"
import { ProviderAgreementAcceptanceRepository } from "@/lib/db/repositories/provider-agreement-acceptance.repository"
import { ProviderAgreementVersionRepository } from "@/lib/db/repositories/provider-agreement-version.repository"
import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { ProviderRestrictionRepository } from "@/lib/db/repositories/provider-restriction.repository"
import type {
  RepositoryContext,
  RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import {
  MARKETPLACE_ACCOUNT_SCOPE,
  MARKETPLACE_CAPABILITY_CODES,
  evaluateShopSellerWorkspaceAuthority,
  hasMarketplaceCapability,
  isMarketplaceCapabilityCode,
  policyUnavailableMarketplaceWorkspaceAuthority,
  type MarketplaceCapabilityCode,
  type MarketplaceWorkspaceAuthoritySnapshot,
  type ProviderReadinessAvailability,
  type ServicesProviderWorkspaceAuthority,
} from "@/lib/domain/marketplace/workspace-capabilities"
import {
  evaluateProviderCapability,
  evaluateProviderWorkspaceCapability,
} from "@/lib/domain/providers/capability-evaluator"
import type {
  AgreementAcceptanceProjection,
  OwnedProviderProfile,
  PhoneVerificationProjection,
  RestrictionProjection,
} from "@/lib/domain/providers/types"

const EMPTY_MARKETPLACE_CAPABILITIES = Object.freeze([]) as readonly []

export type MarketplaceCapabilityGrantReadPort = Readonly<{
  listActiveForUser(
    context: RepositoryContext,
    userId: JnbkPrincipal["userId"],
    asOf: Date
  ): Promise<RepositoryResult<readonly CapabilityGrantProjection[]>>
}>

export type EffectiveMarketplaceCapabilitiesResult =
  | Readonly<{
      status: "AVAILABLE"
      capabilityCodes: readonly MarketplaceCapabilityCode[]
    }>
  | Readonly<{
      status: "UNAVAILABLE" | "INVALID"
      capabilityCodes: readonly []
    }>

export type MarketplaceWorkspaceAuthorityDependencies = Readonly<{
  capabilityGrants: MarketplaceCapabilityGrantReadPort
  providerProfiles: ProviderProfileReadSource
  providerAgreements: ProviderAgreementPolicySource
  providerRestrictions: ProviderRestrictionPolicySource
  providerPhoneVerification: ProviderPhoneVerificationPolicySource
  providerFirstPrivateGig: ProviderFirstPrivateGigPolicySource
  now: () => Date
}>

export type MarketplaceWorkspaceAuthorityInput = Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
}>

type EffectiveMarketplaceCapabilitiesInput =
  MarketplaceWorkspaceAuthorityInput &
    Readonly<{ evaluatedAt: Date }>

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function unavailableEffectiveCapabilities(
  status: "UNAVAILABLE" | "INVALID"
): EffectiveMarketplaceCapabilitiesResult {
  return Object.freeze({ status, capabilityCodes: EMPTY_MARKETPLACE_CAPABILITIES })
}

function isEffectiveAccountGrant(
  value: unknown,
  principalUserId: JnbkPrincipal["userId"],
  evaluatedAt: Date
): value is CapabilityGrantProjection & {
  capabilityCode: MarketplaceCapabilityCode
} {
  if (typeof value !== "object" || value === null) return false
  const grant = value as Partial<CapabilityGrantProjection>
  if (grant.userId !== principalUserId) return false
  if (!isMarketplaceCapabilityCode(grant.capabilityCode)) return false
  if (grant.scopeType !== MARKETPLACE_ACCOUNT_SCOPE.scopeType) return false
  if (grant.scopeId !== MARKETPLACE_ACCOUNT_SCOPE.scopeId) return false
  if (grant.status !== "active") return false
  if (!isValidDate(grant.effectiveFrom)) return false
  if (grant.effectiveFrom.getTime() > evaluatedAt.getTime()) return false
  if (
    grant.effectiveUntil !== null &&
    (!isValidDate(grant.effectiveUntil) ||
      grant.effectiveUntil.getTime() <= evaluatedAt.getTime())
  ) {
    return false
  }
  return true
}

export function createMarketplaceCapabilityGrantReadPort(
  repository: Pick<CapabilityGrantRepository, "listActiveForUser">
): MarketplaceCapabilityGrantReadPort {
  return Object.freeze({
    listActiveForUser: (context, userId, asOf) =>
      repository.listActiveForUser(context, userId, asOf),
  })
}

export async function resolveEffectiveMarketplaceCapabilities(
  input: EffectiveMarketplaceCapabilitiesInput,
  dependencies: Pick<MarketplaceWorkspaceAuthorityDependencies, "capabilityGrants">
): Promise<EffectiveMarketplaceCapabilitiesResult> {
  if (
    !isValidDate(input.evaluatedAt) ||
    input.repositoryContext.actorUserId !== input.principal.userId
  ) {
    return unavailableEffectiveCapabilities("INVALID")
  }

  let result: RepositoryResult<readonly CapabilityGrantProjection[]>
  try {
    result = await dependencies.capabilityGrants.listActiveForUser(
      input.repositoryContext,
      input.principal.userId,
      input.evaluatedAt
    )
  } catch {
    return unavailableEffectiveCapabilities("UNAVAILABLE")
  }

  if (!result.ok) {
    return unavailableEffectiveCapabilities("UNAVAILABLE")
  }
  if (!Array.isArray(result.value)) {
    return unavailableEffectiveCapabilities("INVALID")
  }

  try {
    const effectiveCodes = new Set<MarketplaceCapabilityCode>()
    for (const grant of result.value) {
      if (
        isEffectiveAccountGrant(
          grant,
          input.principal.userId,
          input.evaluatedAt
        )
      ) {
        effectiveCodes.add(grant.capabilityCode)
      }
    }

    return Object.freeze({
      status: "AVAILABLE",
      capabilityCodes: Object.freeze(
        MARKETPLACE_CAPABILITY_CODES.filter((code) =>
          effectiveCodes.has(code)
        )
      ),
    })
  } catch {
    return unavailableEffectiveCapabilities("INVALID")
  }
}

function isProviderPolicySourceResult<T>(
  value: unknown
): value is ProviderPolicySourceResult<T> {
  if (typeof value !== "object" || value === null) return false
  const result = value as Partial<ProviderPolicySourceResult<T>>
  if (result.status === "AVAILABLE") {
    return Object.prototype.hasOwnProperty.call(result, "value")
  }
  return (
    result.status === "NOT_IMPLEMENTED" ||
    result.status === "UNAVAILABLE" ||
    result.status === "INVALID"
  )
}

async function readProviderPolicySource<T>(
  read: () => Promise<ProviderPolicySourceResult<T>>
): Promise<ProviderPolicySourceResult<T>> {
  try {
    const result: unknown = await read()
    return isProviderPolicySourceResult<T>(result)
      ? result
      : providerPolicySourceFailure("INVALID")
  } catch {
    return providerPolicySourceFailure("UNAVAILABLE")
  }
}

function validateAvailableProviderSource<T>(
  result: ProviderPolicySourceResult<T>,
  validate: (value: unknown) => value is T
): ProviderPolicySourceResult<T> {
  if (result.status !== "AVAILABLE") return result
  return validate(result.value)
    ? result
    : providerPolicySourceFailure("INVALID")
}

function sourceStatusToReadinessAvailability(
  status: Exclude<ProviderPolicySourceStatus, "AVAILABLE">
): ProviderReadinessAvailability {
  if (status === "NOT_IMPLEMENTED") return "SOURCE_NOT_IMPLEMENTED"
  if (status === "INVALID") return "SOURCE_INVALID"
  return "SOURCE_UNAVAILABLE"
}

function highestPrioritySourceFailure(
  results: readonly ProviderPolicySourceResult<unknown>[]
): Exclude<ProviderPolicySourceStatus, "AVAILABLE"> | null {
  const statuses = results
    .map((result) => result.status)
    .filter(
      (
        status
      ): status is Exclude<ProviderPolicySourceStatus, "AVAILABLE"> =>
        status !== "AVAILABLE"
    )
  if (statuses.includes("INVALID")) return "INVALID"
  if (statuses.includes("UNAVAILABLE")) return "UNAVAILABLE"
  if (statuses.includes("NOT_IMPLEMENTED")) return "NOT_IMPLEMENTED"
  return null
}

function isOwnedProviderProfileOrNull(
  value: unknown
): value is OwnedProviderProfile | null {
  if (value === null) return true
  if (typeof value !== "object") return false
  const profile = value as Partial<OwnedProviderProfile>
  return (
    typeof profile.providerProfileId === "string" &&
    typeof profile.ownerUserId === "string" &&
    (profile.state === "draft" ||
      profile.state === "active" ||
      profile.state === "restricted" ||
      profile.state === "archived") &&
    typeof profile.version === "number" &&
    Number.isSafeInteger(profile.version) &&
    profile.version >= 1 &&
    isProviderProfileContentProjection(profile.content)
  )
}

function isRestrictionProjection(
  value: unknown
): value is RestrictionProjection {
  if (typeof value !== "object" || value === null) return false
  const restrictions = value as Partial<RestrictionProjection>
  return (
    typeof restrictions.providerActivityBlocked === "boolean" &&
    typeof restrictions.publicationBlocked === "boolean" &&
    typeof restrictions.publicProfileBlocked === "boolean"
  )
}

function isAgreementProjection(
  value: unknown
): value is AgreementAcceptanceProjection {
  const currentStatus = (value as Partial<AgreementAcceptanceProjection>)
    ?.currentStatus
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Partial<AgreementAcceptanceProjection>)
      .allRequiredAccepted === "boolean" &&
    (currentStatus === undefined ||
      currentStatus === "CURRENT_ACCEPTED" ||
      currentStatus === "CURRENT_NOT_ACCEPTED" ||
      currentStatus === "NO_CURRENT_AGREEMENT")
  )
}

function isPhoneVerificationProjection(
  value: unknown
): value is PhoneVerificationProjection {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Partial<PhoneVerificationProjection>).verified ===
      "boolean"
  )
}

function isFirstPrivateGigProjection(
  value: unknown
): value is Readonly<{ present: boolean }> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Readonly<{ present?: unknown }>).present === "boolean"
  )
}

function providerUnavailableAuthority(
  status: Exclude<ProviderPolicySourceStatus, "AVAILABLE">
): ServicesProviderWorkspaceAuthority {
  return Object.freeze({
    state: "POLICY_SOURCE_UNAVAILABLE",
    workspaceGranted: false,
    canAttemptPublishService: false,
    readinessAvailability: sourceStatusToReadinessAvailability(status),
  })
}

function providerCandidateWithoutProfile(): ServicesProviderWorkspaceAuthority {
  return Object.freeze({
    state: "CANDIDATE",
    workspaceGranted: false,
    canAttemptPublishService: false,
    readinessAvailability: "NOT_EVALUATED",
  })
}

async function evaluateServicesProviderWorkspaceAuthority(input: Readonly<{
  principal: JnbkPrincipal
  repositoryContext: RepositoryContext
  evaluatedAt: Date
  capabilityCodes: readonly MarketplaceCapabilityCode[]
  dependencies: MarketplaceWorkspaceAuthorityDependencies
}>): Promise<ServicesProviderWorkspaceAuthority> {
  const providerGranted = hasMarketplaceCapability(
    input.capabilityCodes,
    "services.provider"
  )
  const publicationGranted = hasMarketplaceCapability(
    input.capabilityCodes,
    "service.publish"
  )

  if (!providerGranted) {
    return Object.freeze({
      state: "NOT_ACTIVATED",
      workspaceGranted: false,
      canAttemptPublishService: false,
      readinessAvailability: "NOT_EVALUATED",
    })
  }

  if (input.principal.accountState !== "enabled") {
    return Object.freeze({
      state: "ACCOUNT_BLOCKED",
      workspaceGranted: false,
      canAttemptPublishService: false,
      readinessAvailability: "NOT_EVALUATED",
    })
  }

  const sourceContext: ProviderPolicyReadContext = Object.freeze({
    principal: input.principal,
    repositoryContext: input.repositoryContext,
    evaluatedAt: input.evaluatedAt,
  })
  const profileResult = validateAvailableProviderSource(
    await readProviderPolicySource(() =>
      input.dependencies.providerProfiles.readCurrent(sourceContext)
    ),
    isOwnedProviderProfileOrNull
  )
  if (profileResult.status !== "AVAILABLE") {
    return providerUnavailableAuthority(profileResult.status)
  }
  if (profileResult.value === null) {
    return providerCandidateWithoutProfile()
  }
  if (profileResult.value.ownerUserId !== input.principal.userId) {
    return providerUnavailableAuthority("INVALID")
  }
  const profile = profileResult.value

  const ownedSourceContext: ProviderPolicyReadContext = Object.freeze({
    ...sourceContext,
    providerProfileId: profile.providerProfileId,
  })

  const restrictionResult = validateAvailableProviderSource(
    await readProviderPolicySource(() =>
      input.dependencies.providerRestrictions.readCurrent(ownedSourceContext)
    ),
    isRestrictionProjection
  )
  if (restrictionResult.status !== "AVAILABLE") {
    return providerUnavailableAuthority(restrictionResult.status)
  }

  let workspaceAllowed = false
  try {
    workspaceAllowed = evaluateProviderWorkspaceCapability({
      principalUserId: input.principal.userId,
      accountState: input.principal.accountState,
      profile,
      restrictions: restrictionResult.value,
      evaluatedAt: input.evaluatedAt,
    }).allowed
  } catch {
    return providerUnavailableAuthority("INVALID")
  }

  if (!workspaceAllowed) {
    return Object.freeze({
      state: "RESTRICTED",
      workspaceGranted: false,
      canAttemptPublishService: false,
      readinessAvailability: "NOT_EVALUATED",
    })
  }

  const state = profile.state === "active" ? "ACTIVE" : "CANDIDATE"
  if (!publicationGranted) {
    return Object.freeze({
      state,
      workspaceGranted: true,
      canAttemptPublishService: false,
      readinessAvailability: "NOT_EVALUATED",
    })
  }

  const [agreementResult, phoneResult] = await Promise.all([
    readProviderPolicySource(() =>
      input.dependencies.providerAgreements.readCurrent(ownedSourceContext)
    ).then((result) =>
      validateAvailableProviderSource(result, isAgreementProjection)
    ),
    readProviderPolicySource(() =>
      input.dependencies.providerPhoneVerification.readCurrent(
        ownedSourceContext
      )
    ).then((result) =>
      validateAvailableProviderSource(result, isPhoneVerificationProjection)
    ),
  ])

  // The first private DRAFT is one-time draft→active onboarding authority. An
  // active provider must not lose publication merely because that Gig has since
  // advanced out of DRAFT, and this source must not be queried on that path.
  const firstPrivateGigResult =
    profile.state === "active"
      ? null
      : validateAvailableProviderSource(
          await readProviderPolicySource(() =>
            input.dependencies.providerFirstPrivateGig.readCurrent({
              ...ownedSourceContext,
              profile,
            })
          ),
          isFirstPrivateGigProjection
        )

  const sourceFailure = highestPrioritySourceFailure([
    agreementResult,
    phoneResult,
    ...(firstPrivateGigResult === null ? [] : [firstPrivateGigResult]),
  ])
  if (sourceFailure) {
    return Object.freeze({
      state,
      workspaceGranted: true,
      canAttemptPublishService: false,
      readinessAvailability:
        sourceStatusToReadinessAvailability(sourceFailure),
    })
  }
  if (
    agreementResult.status !== "AVAILABLE" ||
    phoneResult.status !== "AVAILABLE" ||
    (firstPrivateGigResult !== null &&
      firstPrivateGigResult.status !== "AVAILABLE")
  ) {
    return Object.freeze({
      state,
      workspaceGranted: true,
      canAttemptPublishService: false,
      readinessAvailability: "SOURCE_INVALID",
    })
  }

  try {
    const publication = evaluateProviderCapability("service.publish", {
      principalUserId: input.principal.userId,
      accountState: input.principal.accountState,
      profile,
      phoneVerification: phoneResult.value,
      agreements: agreementResult.value,
      restrictions: restrictionResult.value,
      firstPrivateGigDraftPresent:
        firstPrivateGigResult?.status === "AVAILABLE"
          ? firstPrivateGigResult.value.present
          : null,
      evaluatedAt: input.evaluatedAt,
      now: input.evaluatedAt,
    })
    return Object.freeze({
      state,
      workspaceGranted: true,
      canAttemptPublishService: publication.allowed,
      readinessAvailability: "AVAILABLE",
    })
  } catch {
    return Object.freeze({
      state,
      workspaceGranted: true,
      canAttemptPublishService: false,
      readinessAvailability: "SOURCE_INVALID",
    })
  }
}

export function createMarketplaceWorkspaceAuthorityDependencies(
  db: Db,
  now: () => Date = () => new Date()
): MarketplaceWorkspaceAuthorityDependencies {
  const capabilityGrantRepository = new CapabilityGrantRepository({ db })
  const phoneVerificationEvidenceRepository =
    new PhoneVerificationEvidenceRepository({ db })
  const providerProfileRepository = new ProviderProfileRepository({ db })
  const providerRestrictionRepository = new ProviderRestrictionRepository({
    db,
  })
  const serviceGigRepository = new ServiceGigRepository({ db })

  return Object.freeze({
    capabilityGrants: createMarketplaceCapabilityGrantReadPort(
      capabilityGrantRepository
    ),
    providerProfiles: createProviderProfileRepositorySource(
      providerProfileRepository
    ),
    providerAgreements: createProviderAgreementRepositorySource({
      versions: new ProviderAgreementVersionRepository({ db }),
      acceptances: new ProviderAgreementAcceptanceRepository({ db }),
    }),
    providerRestrictions: createProviderRestrictionRepositorySource(
      providerRestrictionRepository
    ),
    providerPhoneVerification: createProviderPhoneVerificationRepositorySource(
      phoneVerificationEvidenceRepository
    ),
    providerFirstPrivateGig:
      createFirstPrivateGigRepositorySource(serviceGigRepository),
    now,
  })
}

export async function evaluateMarketplaceWorkspaceAuthority(
  input: MarketplaceWorkspaceAuthorityInput,
  dependencies: MarketplaceWorkspaceAuthorityDependencies
): Promise<MarketplaceWorkspaceAuthoritySnapshot> {
  let evaluatedAt: Date
  try {
    evaluatedAt = dependencies.now()
  } catch {
    return policyUnavailableMarketplaceWorkspaceAuthority("SOURCE_UNAVAILABLE")
  }
  if (!isValidDate(evaluatedAt)) {
    return policyUnavailableMarketplaceWorkspaceAuthority("SOURCE_INVALID")
  }
  evaluatedAt = new Date(evaluatedAt.getTime())

  const effectiveCapabilities = await resolveEffectiveMarketplaceCapabilities(
    { ...input, evaluatedAt },
    dependencies
  )
  if (effectiveCapabilities.status !== "AVAILABLE") {
    return policyUnavailableMarketplaceWorkspaceAuthority(
      effectiveCapabilities.status === "INVALID"
        ? "SOURCE_INVALID"
        : "SOURCE_UNAVAILABLE"
    )
  }

  const shopSeller = evaluateShopSellerWorkspaceAuthority({
    accountState: input.principal.accountState,
    capabilitySourceStatus: "AVAILABLE",
    capabilityCodes: effectiveCapabilities.capabilityCodes,
  })
  const servicesProvider =
    await evaluateServicesProviderWorkspaceAuthority({
      ...input,
      evaluatedAt,
      capabilityCodes: effectiveCapabilities.capabilityCodes,
      dependencies,
    })

  return Object.freeze({
    buyerClient: Object.freeze({ available: true }),
    shopSeller,
    servicesProvider,
  })
}
