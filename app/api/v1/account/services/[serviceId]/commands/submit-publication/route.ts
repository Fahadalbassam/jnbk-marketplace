import "server-only"

import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  SERVICE_PUBLICATION_COMMAND_JSON_LIMITS,
  SUBMIT_SERVICE_PUBLICATION_ACTION,
  checkServicePublicationProviderRateLimit,
  executeSubmitServicePublication,
  parseSubmitPublicationBody,
  readPrivateServiceDraftIdempotency,
  resolveServicePublicationOwnerBinding,
  servicePublicationOwnerBindingFailureResponse,
  servicePublicationProviderUnavailableResponse,
  servicePublicationRateLimitedResponse,
} from "@/lib/api/v1/service-publication-route"

type SubmitPublicationRouteContext = Readonly<{
  params: Promise<Readonly<{ serviceId: string }>>
}>

export async function POST(
  request: Request,
  routeContext: SubmitPublicationRouteContext
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: SUBMIT_SERVICE_PUBLICATION_ACTION,
    rateLimitCost: 1,
    jsonLimits: SERVICE_PUBLICATION_COMMAND_JSON_LIMITS,
  })
  if (!guarded.ok) return guarded.response

  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const { serviceId } = await routeContext.params

  const idempotency = readPrivateServiceDraftIdempotency(request.headers, auth)
  if (!idempotency.ok) return idempotency.response

  const body = parseSubmitPublicationBody(requestId, guarded.body)
  if (!body.ok) return body.response

  const ownerBinding = await resolveServicePublicationOwnerBinding(
    auth,
    serviceId
  )
  if (!ownerBinding.ok) {
    return servicePublicationOwnerBindingFailureResponse(
      requestId,
      ownerBinding.code
    )
  }

  const providerRate = await checkServicePublicationProviderRateLimit({
    actionId: SUBMIT_SERVICE_PUBLICATION_ACTION,
    providerProfileId: ownerBinding.scope.providerProfileId,
    config: auth.config,
    now: new Date(),
  })
  if (providerRate.outcome === "limited") {
    return servicePublicationRateLimitedResponse(
      requestId,
      providerRate.retryAfterSeconds
    )
  }
  if (providerRate.outcome === "unavailable") {
    return servicePublicationProviderUnavailableResponse(requestId)
  }

  return executeSubmitServicePublication(
    auth,
    serviceId,
    body.value,
    idempotency.keyFingerprint,
    ownerBinding.scope
  )
}
