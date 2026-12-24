import "server-only"

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import {
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
} from "@/lib/api/v1/account-route-context"
import {
  assertServicePublicationSubmitDtoPrivacy,
  mapServicePublicationSubmitResultDto,
} from "@/lib/api/v1/service-publication-dto"
import {
  createPrivateServiceDraftRouteContext,
  loadPrivateServiceDraftRouteDependencies,
  readPrivateServiceDraftIdempotency,
} from "@/lib/api/v1/private-service-draft-route"
import type { StrictJsonLimits } from "@/lib/api/v1/strict-json-object"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  submitServiceGigInputSchema,
  withdrawServiceGigSubmissionInputSchema,
} from "@/lib/contracts/service-gig-commands"
import { connectMongo } from "@/lib/db/client"
import type { ServiceGigOwnerScope } from "@/lib/db/repositories/service-gig.repository"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"
import {
  resolvePrivateServiceDraftOwnerScope,
  type PrivateServiceDraftFailureCode,
} from "@/lib/services/gigs/private-draft-application"
import {
  type ServicePublicationFailureCode,
  type ServicePublicationResult,
  submitServicePublication,
  type ServicePublicationContext,
} from "@/lib/services/gigs/service-publication-application"
import { createServicePublicationRuntimeDependencies } from "@/lib/services/gigs/service-publication-runtime"
import { resolveServicePublicationBrowserProofFactory } from "@/lib/services/gigs/service-publication-browser-proof-seam"
import { checkServicePublicationProviderRateLimit } from "@/lib/services/gigs/service-publication-rate-limit"
import { PUBLICATION_OPERATION } from "@/lib/services/gigs/service-publication-reconciliation"

export const SUBMIT_SERVICE_PUBLICATION_ACTION =
  "service.gig.publication.submit" as const

export const WITHDRAW_SERVICE_SUBMISSION_ACTION =
  "service.gig.publication.withdraw-submission" as const

export const SERVICE_PUBLICATION_COMMAND_JSON_LIMITS: StrictJsonLimits =
  Object.freeze({
    maxBytes: 512,
    maxDepth: 2,
    maxNodes: 4,
    maxKeysPerObject: 2,
    maxArrayLength: 0,
    maxStringLength: 80,
    maxNumericTokenLength: 16,
  })

export type ServicePublicationOwnerBinding =
  | Readonly<{ ok: true; scope: ServiceGigOwnerScope }>
  | Readonly<{ ok: false; code: PrivateServiceDraftFailureCode }>

export async function resolveServicePublicationOwnerBinding(
  auth: AuthenticatedAccountApiContext,
  serviceId: string
): Promise<ServicePublicationOwnerBinding> {
  let dependencies
  try {
    dependencies = await loadPrivateServiceDraftRouteDependencies(auth)
  } catch {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }

  const context = createPrivateServiceDraftRouteContext(auth)
  const scopeResult = await resolvePrivateServiceDraftOwnerScope(
    context,
    dependencies
  )
  if (!scopeResult.ok) {
    return { ok: false, code: scopeResult.code }
  }

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service publication serviceId"
    )
  } catch {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }

  let read
  try {
    read = await dependencies.serviceGigs.findOwnedHead(
      auth.repositoryContext,
      scopeResult.value,
      parsedServiceId
    )
  } catch {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }
  if (!read.ok) {
    return {
      ok: false,
      code:
        read.code === "FORBIDDEN"
          ? "AUTHORIZATION_DENIED"
          : "DEPENDENCY_UNAVAILABLE",
    }
  }
  if (
    !read.value ||
    read.value.serviceId !== parsedServiceId ||
    read.value.ownerUserId !== scopeResult.value.ownerUserId ||
    read.value.providerProfileId !== scopeResult.value.providerProfileId
  ) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }

  return Object.freeze({
    ok: true,
    scope: scopeResult.value,
  })
}

export function servicePublicationOwnerBindingFailureResponse(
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
    case "RESOURCE_NOT_FOUND":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_NOT_FOUND,
        "The Service was not found.",
        404
      )
    case "DEPENDENCY_UNAVAILABLE":
      return accountApiDependencyUnavailableResponse(requestId)
    case "INTERNAL_ERROR":
      return accountApiInternalErrorResponse(requestId)
    default:
      return accountApiInternalErrorResponse(requestId)
  }
}

export function servicePublicationFailureResponse(
  requestId: string,
  code: ServicePublicationFailureCode
): Response {
  switch (code) {
    case "FEATURE_INACTIVE":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.FEATURE_UNAVAILABLE,
        "This feature is temporarily unavailable.",
        503
      )
    case "AUTHORIZATION_DENIED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.AUTHORIZATION_DENIED,
        "You are not allowed to access this resource.",
        403
      )
    case "SETTLEMENT_BENEFICIARY_REQUIRED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.SETTLEMENT_BENEFICIARY_REQUIRED,
        "A verified settlement beneficiary is required before publication.",
        403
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
    case "RESOURCE_STATE_INVALID":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_STATE_INVALID,
        "The Service cannot be changed from its current state.",
        409
      )
    case "PROVIDER_LIMIT_REACHED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.PROVIDER_LIMIT_REACHED,
        "The provider publication limit has been reached.",
        409
      )
    case "STATE_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.RESOURCE_STATE_INVALID,
        "The Service cannot be changed from its current state.",
        409
      )
    case "IDEMPOTENCY_CONFLICT":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
        "The idempotency key was already used for a different request.",
        409
      )
    case "IN_PROGRESS":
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
    case "UNAVAILABLE":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.SERVICE_UNAVAILABLE,
        "The service cannot safely process the request.",
        503
      )
  }
}

export function servicePublicationProviderUnavailableResponse(
  requestId: string
): Response {
  return apiV1Error(
    requestId,
    API_ERROR_CODES.SERVICE_UNAVAILABLE,
    "The service cannot safely process the request.",
    503
  )
}

export function servicePublicationRateLimitedResponse(
  requestId: string,
  retryAfterSeconds: number
): Response {
  const response = apiV1Error(
    requestId,
    API_ERROR_CODES.RATE_LIMITED,
    "Too many requests. Try again later.",
    429
  )
  response.headers.set(
    "Retry-After",
    String(Math.min(Math.max(retryAfterSeconds, 1), 3600))
  )
  return response
}

export function parseSubmitPublicationBody(
  requestId: string,
  body: Record<string, unknown> | null
):
  | Readonly<{ ok: true; value: Readonly<{ expectedVersion: number }> }>
  | Readonly<{ ok: false; response: Response }> {
  const parsed = submitServiceGigInputSchema.safeParse(body)
  if (!parsed.success) {
    return {
      ok: false,
      response: apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      ),
    }
  }
  return Object.freeze({ ok: true, value: parsed.data })
}

export function parseWithdrawSubmissionBody(
  requestId: string,
  body: Record<string, unknown> | null
):
  | Readonly<{
      ok: true
      value: Readonly<{ expectedVersion: number; reasonCode: string }>
    }>
  | Readonly<{ ok: false; response: Response }> {
  const parsed = withdrawServiceGigSubmissionInputSchema.safeParse(body)
  if (!parsed.success) {
    return {
      ok: false,
      response: apiV1Error(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "One or more fields are not valid.",
        422
      ),
    }
  }
  return Object.freeze({ ok: true, value: parsed.data })
}

export function withdrawSubmissionUnavailableResponse(
  requestId: string
): Response {
  return apiV1Error(
    requestId,
    API_ERROR_CODES.RESOURCE_STATE_INVALID,
    "The Service cannot be changed from its current state.",
    409
  )
}

export async function loadServicePublicationRuntimeDependencies(
  auth: AuthenticatedAccountApiContext
) {
  const client = await connectMongo()
  const db = client.db(auth.config.mongodb.dbName)
  const browserProofFactory = resolveServicePublicationBrowserProofFactory()
  if (browserProofFactory) {
    return browserProofFactory({ auth, client, db })
  }
  return createServicePublicationRuntimeDependencies({
    client,
    db,
    environment: auth.config.runtime.appEnv,
  })
}

export function createServicePublicationApplicationContext(
  auth: AuthenticatedAccountApiContext,
  scope: ServiceGigOwnerScope
): ServicePublicationContext {
  return Object.freeze({
    ownerUserId: scope.ownerUserId,
    providerProfileId: scope.providerProfileId,
    repositoryContext: auth.repositoryContext,
  })
}

export async function executeSubmitServicePublication(
  auth: AuthenticatedAccountApiContext,
  serviceId: string,
  body: unknown,
  keyFingerprint: string,
  scope: ServiceGigOwnerScope
): Promise<Response> {
  const requestId = auth.repositoryContext.requestId

  let dependencies
  try {
    dependencies = await loadServicePublicationRuntimeDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result: ServicePublicationResult
  try {
    result = await submitServicePublication(
      createServicePublicationApplicationContext(auth, scope),
      { serviceId, body, keyFingerprint },
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }

  if (!result.ok) {
    return servicePublicationFailureResponse(requestId, result.code)
  }

  const dto = mapServicePublicationSubmitResultDto(serviceId, result.value)
  assertServicePublicationSubmitDtoPrivacy(dto)
  return apiV1Success(requestId, dto, result.statusCode)
}

export {
  PUBLICATION_OPERATION,
  readPrivateServiceDraftIdempotency,
  checkServicePublicationProviderRateLimit,
}
