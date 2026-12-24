import "server-only"

import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  START_SERVICE_REPLACEMENT_ACTION,
  OWNER_LIFECYCLE_COMMAND_JSON_LIMITS,
  checkOwnerLifecycleProviderRateLimit,
  executeStartServiceReplacement,
  parseStartReplacementBody,
  readPrivateServiceDraftIdempotency,
  resolveCapabilityServiceOwnerBinding,
  serviceOwnerLifecycleOwnerBindingFailureResponse,
  serviceOwnerLifecycleProviderUnavailableResponse,
  serviceOwnerLifecycleRateLimitedResponse,
} from "@/lib/api/v1/service-owner-lifecycle-route"

type StartReplacementRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string }>>
}>

export async function POST(
  request: Request,
  routeContext: StartReplacementRouteContext
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: START_SERVICE_REPLACEMENT_ACTION,
    rateLimitCost: 1,
    jsonLimits: OWNER_LIFECYCLE_COMMAND_JSON_LIMITS,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  const idempotency = readPrivateServiceDraftIdempotency(request.headers, auth)
  if (!idempotency.ok) return idempotency.response

  const body = parseStartReplacementBody(requestId, guarded.body)
  if (!body.ok) return body.response

  const ownerBinding = await resolveCapabilityServiceOwnerBinding(
    auth,
    serviceId
  )
  if (!ownerBinding.ok) {
    return serviceOwnerLifecycleOwnerBindingFailureResponse(
      requestId,
      ownerBinding.code
    )
  }

  const providerRate = await checkOwnerLifecycleProviderRateLimit(
    auth,
    START_SERVICE_REPLACEMENT_ACTION,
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

  return executeStartServiceReplacement(
    auth,
    serviceId,
    body.value,
    idempotency.keyFingerprint
  )
}
