import "server-only"

import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  PAUSE_SERVICE_PUBLICATION_ACTION,
  OWNER_LIFECYCLE_COMMAND_JSON_LIMITS,
  checkOwnerLifecycleProviderRateLimit,
  executePauseServicePublication,
  parsePausePublicationBody,
  readPrivateServiceDraftIdempotency,
  resolveEnabledServiceOwnerBinding,
  serviceOwnerLifecycleOwnerBindingFailureResponse,
  serviceOwnerLifecycleProviderUnavailableResponse,
  serviceOwnerLifecycleRateLimitedResponse,
} from "@/lib/api/v1/service-owner-lifecycle-route"

type PausePublicationRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string }>>
}>

export async function POST(
  request: Request,
  routeContext: PausePublicationRouteContext
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: PAUSE_SERVICE_PUBLICATION_ACTION,
    rateLimitCost: 1,
    jsonLimits: OWNER_LIFECYCLE_COMMAND_JSON_LIMITS,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  const idempotency = readPrivateServiceDraftIdempotency(request.headers, auth)
  if (!idempotency.ok) return idempotency.response

  const body = parsePausePublicationBody(requestId, guarded.body)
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
    PAUSE_SERVICE_PUBLICATION_ACTION,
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

  return executePauseServicePublication(
    auth,
    serviceId,
    body.value,
    idempotency.keyFingerprint
  )
}
