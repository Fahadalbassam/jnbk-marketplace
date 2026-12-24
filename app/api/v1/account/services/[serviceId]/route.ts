import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  createPrivateServiceDraftRouteContext,
  loadPrivateServiceDraftRouteDependencies,
  privateServiceDraftFailureResponse,
  readPrivateServiceDraftIdempotency,
} from "@/lib/api/v1/private-service-draft-route"
import { apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION,
  readPrivateServiceDraft,
  updatePrivateServiceDraft,
} from "@/lib/services/gigs/private-draft-application"

type ServiceDetailRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string }>>
}>

export async function GET(
  _request: Request,
  routeContext: ServiceDetailRouteContext
): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  let dependencies
  try {
    dependencies = await loadPrivateServiceDraftRouteDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await readPrivateServiceDraft(
      createPrivateServiceDraftRouteContext(auth),
      serviceId,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) {
    return privateServiceDraftFailureResponse(requestId, result.code)
  }
  return apiV1Success(requestId, result.value)
}

export async function PATCH(
  request: Request,
  routeContext: ServiceDetailRouteContext
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION,
    rateLimitCost: 1,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  const idempotency = readPrivateServiceDraftIdempotency(request.headers, auth)
  if (!idempotency.ok) return idempotency.response

  let dependencies
  try {
    dependencies = await loadPrivateServiceDraftRouteDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await updatePrivateServiceDraft(
      createPrivateServiceDraftRouteContext(auth),
      serviceId,
      guarded.body,
      idempotency.keyFingerprint,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) {
    return privateServiceDraftFailureResponse(requestId, result.code)
  }
  return apiV1Success(requestId, result.value, result.statusCode ?? 200)
}
