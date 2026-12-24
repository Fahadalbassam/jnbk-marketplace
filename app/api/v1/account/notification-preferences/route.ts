import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { notificationPreferencesPatchSchema } from "@/lib/contracts/account-schemas"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  createDefaultNotificationPreferencesV1,
  mapNotificationPreferencesToV1,
} from "@/lib/db/repositories/notification-preferences-document"

export async function GET(): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) {
    return accountApiContextFailureResponse(auth)
  }
  const { repositories, repositoryContext } = auth

  let preferences
  try {
    preferences = await repositories.notificationPreferences.findByOwner(
      repositoryContext,
      { ownerUserId: auth.principal.userId }
    )
  } catch {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!preferences.ok) {
    return accountApiDependencyUnavailableResponse(repositoryContext.requestId)
  }

  if (!preferences.value) {
    return apiV1Success(
      repositoryContext.requestId,
      createDefaultNotificationPreferencesV1()
    )
  }

  return apiV1Success(
    repositoryContext.requestId,
    mapNotificationPreferencesToV1(preferences.value)
  )
}

export async function PATCH(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: "account.notification-preferences.patch",
  })
  if (!guarded.ok) {
    return guarded.response
  }
  const auth = guarded.auth
  const { repositories, repositoryContext } = auth

  const parsed = notificationPreferencesPatchSchema.safeParse(guarded.body)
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
    updated = await repositories.notificationPreferences.updateByOwner(
      repositoryContext,
      { ownerUserId: auth.principal.userId },
      expectedVersion,
      patch
    )
  } catch {
    return accountApiInternalErrorResponse(repositoryContext.requestId)
  }

  if (!updated.ok) {
    return apiV1Error(
      repositoryContext.requestId,
      API_ERROR_CODES.VERSION_CONFLICT,
      "Notification preferences could not be updated.",
      409
    )
  }

  return apiV1Success(
    repositoryContext.requestId,
    mapNotificationPreferencesToV1(updated.value)
  )
}
