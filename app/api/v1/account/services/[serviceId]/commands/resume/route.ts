import "server-only"

import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  RESUME_SERVICE_PUBLICATION_ACTION,
  OWNER_LIFECYCLE_COMMAND_JSON_LIMITS,
  checkOwnerLifecycleProviderRateLimit,
  executeResumeServicePublication,
  parseResumePublicationBody,
  readPrivateServiceDraftIdempotency,
  resolveCapabilityServiceOwnerBinding,
  serviceOwnerLifecycleOwnerBindingFailureResponse,
  serviceOwnerLifecycleProviderUnavailableResponse,
  serviceOwnerLifecycleRateLimitedResponse,
} from "@/lib/api/v1/service-owner-lifecycle-route"

type ResumePublicationRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string }>>
}>

export async function POST(
  request: Request,
  routeContext: ResumePublicationRouteContext
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: RESUME_SERVICE_PUBLICATION_ACTION,
    rateLimitCost: 1,
    jsonLimits: OWNER_LIFECYCLE_COMMAND_JSON_LIMITS,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  const idempotency = readPrivateServiceDraftIdempotency(request.headers, auth)
  if (!idempotency.ok) return idempotency.response

  const body = parseResumePublicationBody(requestId, guarded.body)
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
    RESUME_SERVICE_PUBLICATION_ACTION,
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

  return executeResumeServicePublication(
    auth,
    serviceId,
    body.value,
    idempotency.keyFingerprint
  )
}
