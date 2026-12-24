import "server-only"

import { accountApiInternalErrorResponse } from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { providerCoreMutationFailureResponse } from "@/lib/api/v1/provider-onboarding-mutation-response"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { providerProfessionalProfileUpdateSchema } from "@/lib/contracts/provider-onboarding-schemas"
import {
  createProviderCoreMutationDependencies,
  updateProviderProfessionalProfile,
} from "@/lib/providers/onboarding/core-mutations"

const OPERATION = "provider.onboarding.professional-profile.update"

/**
 * Versioned section replacement, not an unsafe external command: CAS on
 * `expectedVersion` is the lost-update protection, so an exact retry either
 * succeeds once or returns `VERSION_CONFLICT` and the client reloads the
 * authoritative projection.
 */
export async function PUT(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: OPERATION,
  })
  if (!guarded.ok) {
    return guarded.response
  }
  const auth = guarded.auth
  const { repositories, repositoryContext } = auth

  const parsed = providerProfessionalProfileUpdateSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "One or more fields are not valid.",
      422
    )
  }

  let result
  try {
    result = await updateProviderProfessionalProfile(
      { principal: auth.principal, repositoryContext },
      {
        expectedVersion: parsed.data.expectedVersion,
        publicTitle: parsed.data.publicTitle,
        publicSummary: parsed.data.publicSummary,
        skillIds: parsed.data.skillIds,
        languageCodes: parsed.data.languageCodes,
      },
      createProviderCoreMutationDependencies(repositories)
    )
  } catch {
    return accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  if (!result.ok) {
    return providerCoreMutationFailureResponse(
      repositoryContext.requestId,
      result.code
    )
  }

  return apiV1Success(repositoryContext.requestId, result.value)
}
