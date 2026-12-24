import "server-only"

import {
  bindOwnerOnboardingTransactionRunner,
  completeOwnerOnboarding,
  type OwnerOnboardingFailureCode,
} from "@/lib/account/onboarding/application"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { onboardingCompleteSchema } from "@/lib/contracts/account-schemas"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"

function onboardingFailureResponse(
  requestId: string,
  code: OwnerOnboardingFailureCode
): Response {
  switch (code) {
    case "VALIDATION_FAILED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    case "ACCOUNT_STATE_DENIED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.ACCOUNT_STATE_DENIED,
        "Account access is not available.",
        403
      )
    case "VERSION_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VERSION_CONFLICT,
        "The onboarding state changed. Refresh and try again.",
        409
      )
    case "RESOURCE_NOT_FOUND":
    case "RESOURCE_STATE_INVALID":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_STATE_INVALID,
        "Onboarding cannot be completed from the current state.",
        409
      )
    case "WRITE_OUTCOME_UNCERTAIN":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
        "The completion result could not be confirmed. Refresh before retrying.",
        503
      )
    case "DEPENDENCY_UNAVAILABLE":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      )
    case "DATA_INTEGRITY_FAILURE":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.INTERNAL_ERROR,
        "The request could not be completed.",
        500
      )
  }
}

export async function POST(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: "account.onboarding.complete",
  })
  if (!guarded.ok) return guarded.response

  const parsed = onboardingCompleteSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return onboardingFailureResponse(guarded.requestId, "VALIDATION_FAILED")
  }

  let client
  try {
    client = await connectMongo()
  } catch {
    return onboardingFailureResponse(
      guarded.requestId,
      "DEPENDENCY_UNAVAILABLE"
    )
  }

  const auth = guarded.auth
  let result
  try {
    result = await completeOwnerOnboarding(
      {
        principal: auth.principal,
        repositoryContext: auth.repositoryContext,
      },
      parsed.data,
      {
        users: auth.repositories.users,
        profiles: auth.repositories.profiles,
        runTransaction: bindOwnerOnboardingTransactionRunner(client),
      }
    )
  } catch {
    return onboardingFailureResponse(
      guarded.requestId,
      "DATA_INTEGRITY_FAILURE"
    )
  }

  return result.ok
    ? apiV1Success(guarded.requestId, result.value)
    : onboardingFailureResponse(guarded.requestId, result.code)
}
