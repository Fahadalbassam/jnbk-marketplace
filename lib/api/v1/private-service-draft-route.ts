import "server-only"

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import {
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
} from "@/lib/api/v1/account-route-context"
import {
  fingerprintIdempotencyKey,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import type { ServiceGigOwnerQueryParseResult } from "@/lib/api/v1/service-gig-owner-query"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import type {
  PrivateServiceDraftContext,
  PrivateServiceDraftDependencies,
  PrivateServiceDraftFailureCode,
} from "@/lib/services/gigs/private-draft-application"
import { createPrivateServiceDraftRuntimeDependencies } from "@/lib/services/gigs/private-draft-runtime"

type OwnerQueryFailure = Extract<
  ServiceGigOwnerQueryParseResult,
  Readonly<{ ok: false }>
>

type IdempotencyFingerprintResult =
  | Readonly<{ ok: true; keyFingerprint: string }>
  | Readonly<{ ok: false; response: Response }>

export function createPrivateServiceDraftRouteContext(
  auth: AuthenticatedAccountApiContext
): PrivateServiceDraftContext {
  return Object.freeze({
    principal: Object.freeze({
      userId: auth.principal.userId,
      accountState: auth.principal.accountState,
    }),
    repositoryContext: auth.repositoryContext,
    environment: auth.config.runtime.appEnv,
    pricingPolicy: auth.config.servicePricing.policy,
    retentionPolicySet: auth.config.serviceRetention.policySet,
  })
}

export async function loadPrivateServiceDraftRouteDependencies(
  auth: AuthenticatedAccountApiContext
): Promise<PrivateServiceDraftDependencies> {
  const client = await connectMongo()
  return createPrivateServiceDraftRuntimeDependencies({
    client,
    db: client.db(auth.config.mongodb.dbName),
  })
}

export function readPrivateServiceDraftIdempotency(
  headers: Headers,
  auth: AuthenticatedAccountApiContext
): IdempotencyFingerprintResult {
  const key = readIdempotencyKey(headers)
  if (!key.ok) {
    return Object.freeze({
      ok: false,
      response: apiV1Error(
        auth.repositoryContext.requestId,
        key.reason === "missing"
          ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
          : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
        key.reason === "missing"
          ? "Idempotency-Key is required."
          : "Idempotency-Key is not valid.",
        400
      ),
    })
  }

  try {
    return Object.freeze({
      ok: true,
      keyFingerprint: fingerprintIdempotencyKey(key.key, auth.config),
    })
  } catch {
    return Object.freeze({
      ok: false,
      response: accountApiDependencyUnavailableResponse(
        auth.repositoryContext.requestId
      ),
    })
  }
}

export function serviceGigOwnerQueryFailureResponse(
  requestId: string,
  failure: OwnerQueryFailure
): Response {
  return apiV1Error(
    requestId,
    API_ERROR_CODES[failure.code],
    failure.code === "CURSOR_INVALID"
      ? "The cursor is invalid."
      : failure.code === "VALIDATION_FAILED"
        ? "The request parameters are invalid."
        : "The request is invalid.",
    failure.status
  )
}

export function privateServiceDraftFailureResponse(
  requestId: string,
  code: PrivateServiceDraftFailureCode
): Response {
  switch (code) {
    case "AUTHORIZATION_DENIED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.AUTHORIZATION_DENIED,
        "You are not allowed to access this resource.",
        403
      )
    case "CURSOR_INVALID":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.CURSOR_INVALID,
        "The cursor is invalid.",
        400
      )
    case "FEATURE_UNAVAILABLE":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.FEATURE_UNAVAILABLE,
        "This feature is temporarily unavailable.",
        503
      )
    case "IDEMPOTENCY_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
        "The idempotency key was already used for a different request.",
        409
      )
    case "IDEMPOTENCY_OPERATION_IN_PROGRESS":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS,
        "The original operation is still in progress; retry with the same key.",
        409
      )
    case "RESOURCE_NOT_FOUND":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_NOT_FOUND,
        "The Service was not found.",
        404
      )
    case "RESOURCE_STATE_INVALID":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_STATE_INVALID,
        "The Service cannot be changed from its current state.",
        409
      )
    case "VALIDATION_FAILED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      )
    case "VERSION_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VERSION_CONFLICT,
        "The Service changed. Refresh and try again.",
        409
      )
    case "WRITE_OUTCOME_UNCERTAIN":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
        "The write outcome could not be established; retry with the same key.",
        409
      )
    case "DEPENDENCY_UNAVAILABLE":
      return accountApiDependencyUnavailableResponse(requestId)
    case "INTERNAL_ERROR":
      return accountApiInternalErrorResponse(requestId)
  }
}
