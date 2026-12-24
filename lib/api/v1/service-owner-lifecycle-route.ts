import "server-only"

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import {
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
} from "@/lib/api/v1/account-route-context"
import { assertServiceGigOwnerPublicationLifecycleDtoPrivacy } from "@/lib/api/v1/service-gig-owner-publication-dto"
import {
  createPrivateServiceDraftRouteContext,
  loadPrivateServiceDraftRouteDependencies,
  privateServiceDraftFailureResponse,
  readPrivateServiceDraftIdempotency,
} from "@/lib/api/v1/private-service-draft-route"
import type { StrictJsonLimits } from "@/lib/api/v1/strict-json-object"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  archiveServiceGigInputSchema,
  pauseServiceGigInputSchema,
  resumeServiceGigInputSchema,
  startServiceGigReplacementInputSchema,
} from "@/lib/contracts/service-gig-commands"
import { connectMongo } from "@/lib/db/client"
import type { ServiceGigOwnerScope } from "@/lib/db/repositories/service-gig.repository"
import { parseLowercaseUuid } from "@/lib/db/repositories/service-persistence"
import {
  resolvePrivateServiceDraftOwnerScope,
  type PrivateServiceDraftFailureCode,
} from "@/lib/services/gigs/private-draft-application"
import {
  PAUSE_SERVICE_PUBLICATION_OPERATION,
  RESUME_SERVICE_PUBLICATION_OPERATION,
  ARCHIVE_SERVICE_GIG_OPERATION,
  START_SERVICE_REPLACEMENT_OPERATION,
  archiveServiceGig,
  pauseServicePublication,
  resumeServicePublication,
  startServiceGigReplacement,
  type ServiceOwnerLifecycleContext,
  type ServiceOwnerLifecycleFailureCode,
} from "@/lib/services/gigs/service-owner-lifecycle-application"
import { createServiceOwnerLifecycleRuntimeDependencies } from "@/lib/services/gigs/service-owner-lifecycle-runtime"
import { checkServiceOwnerLifecycleProviderRateLimit } from "@/lib/services/gigs/service-owner-lifecycle-rate-limit"

export const PAUSE_SERVICE_PUBLICATION_ACTION =
  PAUSE_SERVICE_PUBLICATION_OPERATION
export const RESUME_SERVICE_PUBLICATION_ACTION =
  RESUME_SERVICE_PUBLICATION_OPERATION
export const ARCHIVE_SERVICE_GIG_ACTION = ARCHIVE_SERVICE_GIG_OPERATION
export const START_SERVICE_REPLACEMENT_ACTION =
  START_SERVICE_REPLACEMENT_OPERATION

export const OWNER_LIFECYCLE_COMMAND_JSON_LIMITS: StrictJsonLimits =
  Object.freeze({
    maxBytes: 512,
    maxDepth: 2,
    maxNodes: 4,
    maxKeysPerObject: 2,
    maxArrayLength: 0,
    maxStringLength: 80,
    maxNumericTokenLength: 16,
  })

export const OWNER_LIFECYCLE_REASON_COMMAND_JSON_LIMITS: StrictJsonLimits =
  Object.freeze({
    maxBytes: 768,
    maxDepth: 2,
    maxNodes: 6,
    maxKeysPerObject: 2,
    maxArrayLength: 0,
    maxStringLength: 80,
    maxNumericTokenLength: 16,
  })

export type ServiceOwnerLifecycleOwnerBinding =
  | Readonly<{ ok: true; scope: ServiceGigOwnerScope }>
  | Readonly<{ ok: false; code: PrivateServiceDraftFailureCode }>

function createOwnerLifecycleContext(
  auth: AuthenticatedAccountApiContext
): ServiceOwnerLifecycleContext {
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

export async function loadServiceOwnerLifecycleRuntimeDependencies(
  auth: AuthenticatedAccountApiContext
) {
  const client = await connectMongo()
  return createServiceOwnerLifecycleRuntimeDependencies({
    client,
    db: client.db(auth.config.mongodb.dbName),
  })
}

export async function resolveEnabledServiceOwnerBinding(
  auth: AuthenticatedAccountApiContext,
  serviceId: string
): Promise<ServiceOwnerLifecycleOwnerBinding> {
  let dependencies
  try {
    dependencies = await loadServiceOwnerLifecycleRuntimeDependencies(auth)
  } catch {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }

  const context = createOwnerLifecycleContext(auth)
  const authorized = await dependencies.authorizeEnabledOwner(
    context,
    serviceId
  )
  if (!authorized.ok) {
    return {
      ok: false,
      code:
        authorized.code === "RESOURCE_NOT_FOUND"
          ? "RESOURCE_NOT_FOUND"
          : authorized.code === "AUTHORIZATION_DENIED"
            ? "AUTHORIZATION_DENIED"
            : "DEPENDENCY_UNAVAILABLE",
    }
  }

  return Object.freeze({
    ok: true,
    scope: authorized.value.scope,
  })
}

export async function resolveCapabilityServiceOwnerBinding(
  auth: AuthenticatedAccountApiContext,
  serviceId: string
): Promise<ServiceOwnerLifecycleOwnerBinding> {
  let draftDependencies
  try {
    draftDependencies = await loadPrivateServiceDraftRouteDependencies(auth)
  } catch {
    return { ok: false, code: "DEPENDENCY_UNAVAILABLE" }
  }

  const context = createPrivateServiceDraftRouteContext(auth)
  const scopeResult = await resolvePrivateServiceDraftOwnerScope(
    context,
    draftDependencies
  )
  if (!scopeResult.ok) {
    return { ok: false, code: scopeResult.code }
  }

  let parsedServiceId: string
  try {
    parsedServiceId = parseLowercaseUuid(
      serviceId,
      "Service owner lifecycle serviceId"
    )
  } catch {
    return { ok: false, code: "RESOURCE_NOT_FOUND" }
  }

  let read
  try {
    read = await draftDependencies.serviceGigs.findOwnedHead(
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

  return Object.freeze({ ok: true, scope: scopeResult.value })
}

export function serviceOwnerLifecycleOwnerBindingFailureResponse(
  requestId: string,
  code: PrivateServiceDraftFailureCode
): Response {
  return privateServiceDraftFailureResponse(requestId, code)
}

export function serviceOwnerLifecycleFailureResponse(
  requestId: string,
  code: ServiceOwnerLifecycleFailureCode
): Response {
  switch (code) {
    case "SETTLEMENT_BENEFICIARY_REQUIRED":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.SETTLEMENT_BENEFICIARY_REQUIRED,
        "A verified settlement beneficiary is required before publication.",
        403
      )
    case "FEATURE_UNAVAILABLE":
      return apiV1Error(
        requestId,
        API_ERROR_CODES.FEATURE_UNAVAILABLE,
        "This feature is temporarily unavailable.",
        503
      )
    default:
      return privateServiceDraftFailureResponse(requestId, code)
  }
}

export function serviceOwnerLifecycleRateLimitedResponse(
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

export function serviceOwnerLifecycleProviderUnavailableResponse(
  requestId: string
): Response {
  return apiV1Error(
    requestId,
    API_ERROR_CODES.SERVICE_UNAVAILABLE,
    "The service cannot safely process the request.",
    503
  )
}

function parseVersionOnlyBody(
  requestId: string,
  body: Record<string, unknown> | null,
  schema:
    | typeof pauseServiceGigInputSchema
    | typeof resumeServiceGigInputSchema
    | typeof startServiceGigReplacementInputSchema
):
  | Readonly<{ ok: true; value: Readonly<{ expectedVersion: number }> }>
  | Readonly<{ ok: false; response: Response }> {
  const parsed = schema.safeParse(body)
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

export function parsePausePublicationBody(
  requestId: string,
  body: Record<string, unknown> | null
) {
  return parseVersionOnlyBody(requestId, body, pauseServiceGigInputSchema)
}

export function parseResumePublicationBody(
  requestId: string,
  body: Record<string, unknown> | null
) {
  return parseVersionOnlyBody(requestId, body, resumeServiceGigInputSchema)
}

export function parseStartReplacementBody(
  requestId: string,
  body: Record<string, unknown> | null
) {
  return parseVersionOnlyBody(
    requestId,
    body,
    startServiceGigReplacementInputSchema
  )
}

export function parseArchiveServiceBody(
  requestId: string,
  body: Record<string, unknown> | null
):
  | Readonly<{
      ok: true
      value: Readonly<{ expectedVersion: number; reasonCode: string }>
    }>
  | Readonly<{ ok: false; response: Response }> {
  const parsed = archiveServiceGigInputSchema.safeParse(body)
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

async function checkOwnerLifecycleProviderRateLimit(
  auth: AuthenticatedAccountApiContext,
  actionId: string,
  providerProfileId: string
): Promise<
  | Readonly<{ outcome: "allowed" }>
  | Readonly<{ outcome: "limited"; retryAfterSeconds: number }>
  | Readonly<{ outcome: "unavailable" }>
> {
  const providerRate = await checkServiceOwnerLifecycleProviderRateLimit({
    actionId,
    providerProfileId,
    config: auth.config,
    now: new Date(),
  })
  if (providerRate.outcome === "limited") {
    return Object.freeze({
      outcome: "limited",
      retryAfterSeconds: providerRate.retryAfterSeconds,
    })
  }
  if (providerRate.outcome === "unavailable") {
    return Object.freeze({ outcome: "unavailable" })
  }
  return Object.freeze({ outcome: "allowed" })
}

export async function executePauseServicePublication(
  auth: AuthenticatedAccountApiContext,
  serviceId: string,
  body: Readonly<{ expectedVersion: number }>,
  keyFingerprint: string
): Promise<Response> {
  const requestId = auth.repositoryContext.requestId
  let dependencies
  try {
    dependencies = await loadServiceOwnerLifecycleRuntimeDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await pauseServicePublication(
      createOwnerLifecycleContext(auth),
      serviceId,
      body,
      keyFingerprint,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }

  if (!result.ok) {
    return serviceOwnerLifecycleFailureResponse(requestId, result.code)
  }

  assertServiceGigOwnerPublicationLifecycleDtoPrivacy(result.value)
  return apiV1Success(requestId, result.value, result.statusCode ?? 200)
}

export async function executeResumeServicePublication(
  auth: AuthenticatedAccountApiContext,
  serviceId: string,
  body: Readonly<{ expectedVersion: number }>,
  keyFingerprint: string
): Promise<Response> {
  const requestId = auth.repositoryContext.requestId
  let dependencies
  try {
    dependencies = await loadServiceOwnerLifecycleRuntimeDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await resumeServicePublication(
      createOwnerLifecycleContext(auth),
      serviceId,
      body,
      keyFingerprint,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }

  if (!result.ok) {
    return serviceOwnerLifecycleFailureResponse(requestId, result.code)
  }

  assertServiceGigOwnerPublicationLifecycleDtoPrivacy(result.value)
  return apiV1Success(requestId, result.value, result.statusCode ?? 200)
}

export async function executeArchiveServiceGig(
  auth: AuthenticatedAccountApiContext,
  serviceId: string,
  body: Readonly<{ expectedVersion: number; reasonCode: string }>,
  keyFingerprint: string
): Promise<Response> {
  const requestId = auth.repositoryContext.requestId
  let dependencies
  try {
    dependencies = await loadServiceOwnerLifecycleRuntimeDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await archiveServiceGig(
      createOwnerLifecycleContext(auth),
      serviceId,
      body,
      keyFingerprint,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }

  if (!result.ok) {
    return serviceOwnerLifecycleFailureResponse(requestId, result.code)
  }

  return apiV1Success(requestId, result.value, result.statusCode ?? 200)
}

export async function executeStartServiceReplacement(
  auth: AuthenticatedAccountApiContext,
  serviceId: string,
  body: Readonly<{ expectedVersion: number }>,
  keyFingerprint: string
): Promise<Response> {
  const requestId = auth.repositoryContext.requestId
  let dependencies
  try {
    dependencies = await loadServiceOwnerLifecycleRuntimeDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await startServiceGigReplacement(
      createOwnerLifecycleContext(auth),
      serviceId,
      body,
      keyFingerprint,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }

  if (!result.ok) {
    return serviceOwnerLifecycleFailureResponse(requestId, result.code)
  }

  return apiV1Success(requestId, result.value, result.statusCode ?? 201)
}

export {
  readPrivateServiceDraftIdempotency,
  checkOwnerLifecycleProviderRateLimit,
}
