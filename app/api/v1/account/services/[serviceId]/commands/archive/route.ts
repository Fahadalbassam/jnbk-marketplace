import "server-only"

import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  ARCHIVE_SERVICE_GIG_ACTION,
  OWNER_LIFECYCLE_REASON_COMMAND_JSON_LIMITS,
  checkOwnerLifecycleProviderRateLimit,
  executeArchiveServiceGig,
  parseArchiveServiceBody,
  readPrivateServiceDraftIdempotency,
  resolveEnabledServiceOwnerBinding,
  serviceOwnerLifecycleOwnerBindingFailureResponse,
  serviceOwnerLifecycleProviderUnavailableResponse,
  serviceOwnerLifecycleRateLimitedResponse,
} from "@/lib/api/v1/service-owner-lifecycle-route"

type ArchiveServiceRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string }>>
}>

export async function POST(
  request: Request,
  routeContext: ArchiveServiceRouteContext
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: ARCHIVE_SERVICE_GIG_ACTION,
    rateLimitCost: 1,
    jsonLimits: OWNER_LIFECYCLE_REASON_COMMAND_JSON_LIMITS,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  const idempotency = readPrivateServiceDraftIdempotency(request.headers, auth)
  if (!idempotency.ok) return idempotency.response

  const body = parseArchiveServiceBody(requestId, guarded.body)
  if (!body.ok) return body.response

  const ownerBinding = await resolveEnabledServiceOwnerBinding(auth, serviceId)
  if (!ownerBinding.ok) {
    return serviceOwnerLifecycleOwnerBindingFailureResponse(
      requestId,
      ownerBinding.code
    )
  }

  const providerRate = await checkOwnerLifecycleProviderRateLimit(
    auth,
    ARCHIVE_SERVICE_GIG_ACTION,
    ownerBinding.scope.providerProfileId
  )
  if (providerRate.outcome === "limited") {
    return serviceOwnerLifecycleRateLimitedResponse(
      requestId,
      providerRate.retryAfterSeconds
    )
  }
  if (providerRate.outcome === "unavailable") {
    return serviceOwnerLifecycleProviderUnavailableResponse(requestId)
  }

  return executeArchiveServiceGig(
    auth,
    serviceId,
    body.value,
    idempotency.keyFingerprint
  )
}
