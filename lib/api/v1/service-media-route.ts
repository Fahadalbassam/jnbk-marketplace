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
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import { connectMongo } from "@/lib/db/client"
import type {
  ServiceMediaContext,
  ServiceMediaApplicationDependencies,
  ServiceMediaFailureCode,
} from "@/lib/services/gigs/service-media-application"
import { createServiceMediaRuntimeDependencies } from "@/lib/services/gigs/service-media-runtime"

type IdempotencyFingerprintResult =
  | Readonly<{ ok: true; keyFingerprint: string }>
  | Readonly<{ ok: false; response: Response }>

export function createServiceMediaRouteContext(
  auth: AuthenticatedAccountApiContext
): ServiceMediaContext {
  return Object.freeze({
    principal: Object.freeze({
      userId: auth.principal.userId,
      accountState: auth.principal.accountState,
    }),
    repositoryContext: auth.repositoryContext,
    environment: auth.config.runtime.appEnv,
    retentionPolicySet: auth.config.serviceRetention.policySet,
  })
}

export async function loadServiceMediaRouteDependencies(
  auth: AuthenticatedAccountApiContext
): Promise<ServiceMediaApplicationDependencies> {
  const client = await connectMongo()
  return createServiceMediaRuntimeDependencies({
    client,
    db: client.db(auth.config.mongodb.dbName),
  })
}

export function readServiceMediaIdempotency(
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

export function serviceMediaFailureResponse(
  requestId: string,
  code: ServiceMediaFailureCode
): Response {
  switch (code) {
    case "AUTHORIZATION_DENIED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.AUTHORIZATION_DENIED,
        "You are not allowed to access this resource.",
        403
      )
    case "RESOURCE_NOT_FOUND":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_NOT_FOUND,
        "The requested resource was not found.",
        404
      )
    case "RESOURCE_STATE_INVALID":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_STATE_INVALID,
        "The resource is not in a valid state for this operation.",
        409
      )
    case "VERSION_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VERSION_CONFLICT,
        "The resource version has changed.",
        409
      )
    case "VALIDATION_FAILED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "The request is invalid.",
        400
      )
    case "IDEMPOTENCY_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
        "The idempotency key conflicts with a prior request.",
        409
      )
    case "IDEMPOTENCY_OPERATION_IN_PROGRESS":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS,
        "The original operation is still in progress; retry with the same key.",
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
    case "FEATURE_UNAVAILABLE":
      return accountApiDependencyUnavailableResponse(requestId)
    case "INTERNAL_ERROR":
    default:
      return accountApiInternalErrorResponse(requestId)
  }
}
