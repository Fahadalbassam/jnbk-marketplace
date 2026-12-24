import "server-only"

import { mapProfileToPrivateResponse } from "@/lib/db/repositories/profile-document"
import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { profilePatchSchema } from "@/lib/contracts/account-schemas"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"

export async function GET(): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositories, repositoryContext } = auth

  let profile
  try {
    profile = await repositories.profiles.findByOwner(repositoryContext, {
      ownerUserId: auth.principal.userId,
    })
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!profile.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!profile.value) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
      "The requested resource is not available.",
      404
    )
  }

  return apiV1Success(
    repositoryContext.requestId,
    mapProfileToPrivateResponse(profile.value)
  )
}

export async function PATCH(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: "account.profile.patch",
  })
  if (!guarded.ok) {
    return guarded.response
  }
  const auth = guarded.auth
  const { repositories, repositoryContext } = auth

  const parsed = profilePatchSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "One or more fields are not valid.",
      422
    )
  }

  const { expectedVersion, ...patch } = parsed.data
  let updated
  try {
    updated = await repositories.profiles.updateByOwner(
      repositoryContext,
      { ownerUserId: auth.principal.userId },
      expectedVersion,
      patch
    )
  } catch {
    return accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  if (!updated.ok) {
    const code =
      updated.code === "VERSION_CONFLICT"
        ? API_ERROR_CODES.VERSION_CONFLICT
        : API_ERROR_CODES.RESOURCE_NOT_FOUND
    const status = updated.code === "VERSION_CONFLICT" ? 409 : 404
    return apiV1Error(
      repositoryContext.requestId,
      code,
      "The profile could not be updated.",
      status
    )
  }

  return apiV1Success(
    repositoryContext.requestId,
    mapProfileToPrivateResponse(updated.value)
  )
}
