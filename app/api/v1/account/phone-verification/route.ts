import "server-only"

import { loadAccountPhoneVerificationStatus } from "@/lib/account/phone-verification/application"
import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { loadAccountPhoneVerificationRuntime } from "@/lib/api/v1/account-phone-verification-route"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"

export async function GET(request: Request): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const requestId = auth.repositoryContext.requestId

  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.REQUEST_INVALID,
      "The request is invalid.",
      400
    )
  }
  if ([...url.searchParams].length !== 0) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.REQUEST_INVALID,
      "The request parameters are invalid.",
      400
    )
  }

  let runtime
  try {
    runtime = await loadAccountPhoneVerificationRuntime(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await loadAccountPhoneVerificationStatus(
      { ownerUserId: auth.principal.userId, now: new Date() },
      runtime.application
    )
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
  return result.ok
    ? apiV1Success(requestId, result.value)
    : accountApiDependencyUnavailableResponse(requestId)
}
