import "server-only"

import {
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
  getAuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  ATTACH_SERVICE_MEDIA_OPERATION,
  attachServiceMedia,
  listServiceMedia,
} from "@/lib/services/gigs/service-media-application"
import {
  createServiceMediaRouteContext,
  loadServiceMediaRouteDependencies,
  readServiceMediaIdempotency,
  serviceMediaFailureResponse,
} from "@/lib/api/v1/service-media-route"

type ServiceMediaRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string }>>
}>

export async function GET(
  _request: Request,
  routeContext: ServiceMediaRouteContext
): Promise<Response> {
  const auth = await getAuthenticatedAccountApiContext()
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  let dependencies
  try {
    dependencies = await loadServiceMediaRouteDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await listServiceMedia(
      createServiceMediaRouteContext(auth),
      serviceId,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) {
    return serviceMediaFailureResponse(requestId, result.code)
  }
  return apiV1Success(requestId, result.value)
}

export async function POST(
  request: Request,
  routeContext: ServiceMediaRouteContext
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: ATTACH_SERVICE_MEDIA_OPERATION,
    rateLimitCost: 1,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  const idempotency = readServiceMediaIdempotency(request.headers, auth)
  if (!idempotency.ok) return idempotency.response

  let dependencies
  try {
    dependencies = await loadServiceMediaRouteDependencies(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }

  let result
  try {
    result = await attachServiceMedia(
      createServiceMediaRouteContext(auth),
      serviceId,
      guarded.body,
      idempotency.keyFingerprint,
      dependencies
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) {
    return serviceMediaFailureResponse(requestId, result.code)
  }
  return apiV1Success(requestId, result.value, result.statusCode ?? 200)
}
