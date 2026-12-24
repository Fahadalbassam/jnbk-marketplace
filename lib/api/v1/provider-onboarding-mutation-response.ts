import "server-only"

import {
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
} from "@/lib/api/v1/account-route-context"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import type { ProviderCoreMutationFailureCode } from "@/lib/providers/onboarding/core-mutations"

/**
 * Bounded, reason-free failure surface shared by provider profile commands
 * (onboarding draft mutations and post-onboarding active profile mutations).
 */
export function providerCoreMutationFailureResponse(
  requestId: string,
  code: ProviderCoreMutationFailureCode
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
    case "CAPABILITY_DENIED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_CAPABILITY_DENIED,
        "Provider access is not available for this account.",
        403
      )
    case "RESTRICTION_BLOCKED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_PROFILE_RESTRICTED,
        "Provider access is not available for this account.",
        403
      )
    case "PROFILE_NOT_FOUND":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_PROFILE_NOT_FOUND,
        "The requested resource is not available.",
        404
      )
    case "PROFILE_STATE_INVALID":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_STATE_INVALID,
        "The provider profile is not editable in its current state.",
        409
      )
    case "PROFILE_CONSISTENCY_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_PROFILE_CONFLICT,
        "The provider profile must be updated in a different order.",
        409
      )
    case "PUBLIC_PROFILE_EDIT_DEFERRED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_STATE_INVALID,
        "The provider profile is not editable in its current visibility state.",
        409
      )
    case "VERSION_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_PROFILE_VERSION_CONFLICT,
        "The provider profile changed; reload and retry.",
        409
      )
    case "DEPENDENCY_UNAVAILABLE":
      return accountApiDependencyUnavailableResponse(requestId)
    case "DATA_INTEGRITY_FAILURE":
      return accountApiInternalErrorResponse(requestId)
  }
}
