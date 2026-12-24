import "server-only"

import {
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  DETACH_SERVICE_MEDIA_OPERATION,
  detachServiceMedia,
} from "@/lib/services/gigs/service-media-application"
import {
  createServiceMediaRouteContext,
  loadServiceMediaRouteDependencies,
  readServiceMediaIdempotency,
  serviceMediaFailureResponse,
} from "@/lib/api/v1/service-media-route"

type ServiceMediaDetachRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string; uploadId: string }>>
}>

export async function DELETE(
  request: Request,
  routeContext: ServiceMediaDetachRouteContext
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: DETACH_SERVICE_MEDIA_OPERATION,
    rateLimitCost: 1,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const { serviceId, uploadId } = await routeContext.params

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
    result = await detachServiceMedia(
      createServiceMediaRouteContext(auth),
      serviceId,
      uploadId,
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
