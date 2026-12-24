import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import {
  createMarketplaceWorkspaceAuthorityDependencies,
  evaluateMarketplaceWorkspaceAuthority,
} from "@/lib/account/marketplace-workspace-authority"
import { apiV1Success } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import {
  policyUnavailableMarketplaceWorkspaceAuthority,
  type ProviderReadinessAvailability,
  type ServicesProviderWorkspaceState,
} from "@/lib/domain/marketplace/workspace-capabilities"

type ProviderOnboardingProfileState =
  | "DRAFT"
  | "ACTIVE"
  | "RESTRICTED"
  | "ARCHIVED"

type ProviderOnboardingPolicySource =
  | "AVAILABLE"
  | "NOT_IMPLEMENTED"
  | "UNAVAILABLE"
  | "INVALID"

type ProviderOnboardingNextAction =
  | "START_ONBOARDING"
  | "CONTINUE_ONBOARDING"
  | "NONE"

/**
 * Deliberately tiny status projection. Never exposes providerProfileId,
 * restriction, or capability grant identifiers.
 */
export type ProviderOnboardingStatusDto = Readonly<{
  status: ServicesProviderWorkspaceState
  providerWorkspaceAvailable: boolean
  profileState: ProviderOnboardingProfileState | null
  publicVisibility: boolean | null
  nextAction: ProviderOnboardingNextAction
  policySource: ProviderOnboardingPolicySource
}>

function toProfileState(
  state: "draft" | "active" | "restricted" | "archived"
): ProviderOnboardingProfileState {
  switch (state) {
    case "draft":
      return "DRAFT"
    case "active":
      return "ACTIVE"
    case "restricted":
      return "RESTRICTED"
    case "archived":
      return "ARCHIVED"
  }
}

function toNextAction(
  status: ServicesProviderWorkspaceState
): ProviderOnboardingNextAction {
  if (status === "NOT_ACTIVATED") return "START_ONBOARDING"
  if (status === "CANDIDATE") return "CONTINUE_ONBOARDING"
  return "NONE"
}

function toPolicySource(
  status: ServicesProviderWorkspaceState,
  readinessAvailability: ProviderReadinessAvailability
): ProviderOnboardingPolicySource {
  if (status !== "POLICY_SOURCE_UNAVAILABLE") return "AVAILABLE"
  switch (readinessAvailability) {
    case "SOURCE_NOT_IMPLEMENTED":
      return "NOT_IMPLEMENTED"
    case "SOURCE_INVALID":
      return "INVALID"
    default:
      return "UNAVAILABLE"
  }
}

export async function GET(): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositories, repositoryContext } = auth

  let profile
  try {
    profile = await repositories.providerProfiles.findByOwner(
      repositoryContext,
      { ownerUserId: auth.principal.userId }
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }
  if (!profile.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  let authority
  try {
    const client = await connectMongo()
    const db = client.db(auth.config.mongodb.dbName)
    authority = await evaluateMarketplaceWorkspaceAuthority(
      { principal: auth.principal, repositoryContext },
      createMarketplaceWorkspaceAuthorityDependencies(db)
    )
  } catch {
    authority = policyUnavailableMarketplaceWorkspaceAuthority()
  }

  const status = authority.servicesProvider.state
  const dto: ProviderOnboardingStatusDto = Object.freeze({
    status,
    providerWorkspaceAvailable: authority.servicesProvider.workspaceGranted,
    profileState: profile.value ? toProfileState(profile.value.state) : null,
    publicVisibility: profile.value ? profile.value.publicVisibility : null,
    nextAction: toNextAction(status),
    policySource: toPolicySource(
      status,
      authority.servicesProvider.readinessAvailability
    ),
  })

  return apiV1Success(repositoryContext.requestId, dto)
}
