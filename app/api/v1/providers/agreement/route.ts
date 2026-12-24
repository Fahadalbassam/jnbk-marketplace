import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import {
  PROVIDER_AGREEMENT_KEY,
  type ProviderAgreementReadinessState,
  type ProviderAgreementVersionAuthority,
} from "@/lib/domain/providers/provider-agreement"
import { getCurrentProviderAgreementReadiness } from "@/lib/providers/agreement/readiness"

export type ProviderAgreementCurrentDto = Readonly<{
  version: string
  effectiveAt: string
  contentHash: string
  contentByLocale: Readonly<Record<string, string>>
}>

export type ProviderAgreementGetDto = Readonly<{
  agreementKey: typeof PROVIDER_AGREEMENT_KEY
  readiness: ProviderAgreementReadinessState
  current: ProviderAgreementCurrentDto | null
  currentVersion: string | null
  contentHash: string | null
  acceptedCurrent: boolean
  acceptedAt: string | null
}>

function accountStateDenied(requestId: string): Response {
  return apiV1Error(
    requestId,
    API_ERROR_CODES.ACCOUNT_STATE_DENIED,
    "Account access is not available.",
    403
  )
}

export async function GET(): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) return accountApiContextFailureResponse(auth)

  const { repositories, repositoryContext } = auth
  if (auth.principal.accountState !== "enabled") {
    return accountStateDenied(repositoryContext.requestId)
  }

  const now = new Date()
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

  let readiness: ProviderAgreementReadinessState
  let acceptedAt: string | null = null
  let current: ProviderAgreementVersionAuthority | null = null
  if (profile.value === null) {
    let currentResult
    try {
      currentResult = await repositories.providerAgreementVersions.findCurrent(
        repositoryContext,
        PROVIDER_AGREEMENT_KEY,
        now
      )
    } catch {
      return accountApiDependencyUnavailableResponse(
        repositoryContext.requestId
      )
    }
    if (!currentResult.ok) {
      return accountApiDependencyUnavailableResponse(
        repositoryContext.requestId
      )
    }
    current = currentResult.value
    readiness =
      current === null ? "NO_CURRENT_AGREEMENT" : "CURRENT_NOT_ACCEPTED"
  } else {
    const evaluated = await getCurrentProviderAgreementReadiness(
      {
        ownerUserId: auth.principal.userId,
        providerCandidateId: profile.value._id,
        repositoryContext,
        evaluatedAt: now,
      },
      {
        versions: repositories.providerAgreementVersions,
        acceptances: repositories.providerAgreementAcceptances,
      }
    )
    if (!evaluated.ok) {
      return evaluated.code === "DATA_INTEGRITY_FAILURE"
        ? apiV1Error(
            repositoryContext.requestId,
            API_ERROR_CODES.INTERNAL_ERROR,
            "The request could not be completed.",
            500
          )
        : accountApiDependencyUnavailableResponse(repositoryContext.requestId)
    }
    readiness = evaluated.value.state
    acceptedAt = evaluated.value.acceptance?.acceptedAt.toISOString() ?? null
    current = evaluated.value.current
  }

  const currentDto = current
    ? Object.freeze({
        version: current.version,
        effectiveAt: current.effectiveAt.toISOString(),
        contentHash: current.contentHash,
        contentByLocale: Object.freeze({ ...current.contentByLocale }),
      })
    : null

  return apiV1Success(
    repositoryContext.requestId,
    Object.freeze({
      agreementKey: PROVIDER_AGREEMENT_KEY,
      readiness,
      current: currentDto,
      currentVersion: current?.version ?? null,
      contentHash: current?.contentHash ?? null,
      acceptedCurrent: readiness === "CURRENT_ACCEPTED",
      acceptedAt,
    } satisfies ProviderAgreementGetDto)
  )
}
