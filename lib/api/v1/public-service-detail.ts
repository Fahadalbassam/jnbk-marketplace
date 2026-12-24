import "server-only"

import { randomUUID } from "node:crypto"

import { parsePublicServiceDetailQuery } from "@/lib/api/v1/service-public-query"
import type { AppConfig } from "@/lib/config/schema"
import { loadConfig } from "@/lib/config"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import type { ServicePublicDetailV1 } from "@/lib/contracts/services/public-service-v1"
import { connectMongo } from "@/lib/db/client"
import {
  PublicServiceRepository,
  type PublicServiceReadPort,
} from "@/lib/db/repositories/public-service.repository"
import { projectServicePublicDetail } from "@/lib/domain/services/gigs/public-read-projection"
import {
  PUBLIC_SERVICE_DETAIL_POLICIES,
  createProductionRateLimitAdapter,
  type RateLimitAdapter,
} from "@/lib/security/rate-limit"
import {
  assertTrustedProxyConfigured,
  deriveClientNetwork,
  rejectUntrustedForwardedHost,
  validateTargetHost,
} from "@/lib/security/request-origin"
import { readTargetHostHeader } from "@/lib/security/request-origin/request-headers"

export const PUBLIC_SERVICE_DETAIL_ACTION = "public.services.detail" as const
export const PUBLIC_SERVICE_DETAIL_RATE_POLICY_VERSION = "v1" as const

export type PublicServiceDetailDependencies = Readonly<{
  loadConfig?: () => AppConfig
  getRateLimitAdapter?: (config: AppConfig) => Promise<RateLimitAdapter>
  getRepository?: (config: AppConfig) => Promise<PublicServiceReadPort>
  createRequestId?: () => string
  createCorrelationId?: () => string
  now?: () => Date
}>

function hardenResponse(response: Response): Response {
  response.headers.set("Cache-Control", "no-store")
  response.headers.set("X-Content-Type-Options", "nosniff")
  response.headers.set("Referrer-Policy", "no-referrer")
  return response
}

function errorResponse(
  requestId: string,
  code: Parameters<typeof apiV1Error>[1],
  message: string,
  status: number
): Response {
  return hardenResponse(apiV1Error(requestId, code, message, status))
}

function dependencyUnavailable(requestId: string): Response {
  return errorResponse(
    requestId,
    API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
    "A required service is temporarily unavailable.",
    503
  )
}

function featureUnavailable(requestId: string): Response {
  return errorResponse(
    requestId,
    API_ERROR_CODES.FEATURE_UNAVAILABLE,
    "This feature is temporarily unavailable.",
    503
  )
}

function resolveScheme(config: AppConfig): "http" | "https" {
  if (config.runtime.appEnv === "production") return "https"
  try {
    return new URL(config.runtime.appOrigin).protocol === "https:"
      ? "https"
      : "http"
  } catch {
    return "http"
  }
}

function isLowercaseUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
    value
  )
}

async function defaultRepository(
  config: AppConfig
): Promise<PublicServiceReadPort> {
  const client = await connectMongo()
  return new PublicServiceRepository({ db: client.db(config.mongodb.dbName) })
}

export async function handlePublicServiceDetail(
  request: Request,
  serviceId: string,
  dependencies: PublicServiceDetailDependencies = {}
): Promise<Response> {
  const requestId = (dependencies.createRequestId ?? randomUUID)()
  const now = dependencies.now ?? (() => new Date())
  let config: AppConfig
  try {
    config = (dependencies.loadConfig ?? loadConfig)()
  } catch {
    return dependencyUnavailable(requestId)
  }

  const hostConfig = config.requestSecurity
  if (
    !assertTrustedProxyConfigured(
      hostConfig.trustedProxy,
      config.runtime.appEnv
    )
  ) {
    return dependencyUnavailable(requestId)
  }
  if (
    rejectUntrustedForwardedHost(
      request.headers,
      hostConfig.trustedProxy,
      config.runtime.appEnv
    )
  ) {
    return errorResponse(
      requestId,
      API_ERROR_CODES.ORIGIN_DENIED,
      "The request origin is not permitted.",
      403
    )
  }
  const host = validateTargetHost(
    readTargetHostHeader(request, config.runtime.appEnv),
    request.headers.get("x-forwarded-host"),
    resolveScheme(config),
    hostConfig
  )
  if (!host.ok) {
    return errorResponse(
      requestId,
      API_ERROR_CODES.ORIGIN_DENIED,
      "The request origin is not permitted.",
      403
    )
  }

  const network = deriveClientNetwork(request.headers, hostConfig.trustedProxy)
  if (
    config.runtime.appEnv === "production" &&
    network.signal !== "trusted_proxy"
  ) {
    return errorResponse(
      requestId,
      API_ERROR_CODES.ORIGIN_DENIED,
      "The request origin is not permitted.",
      403
    )
  }

  let url: URL
  try {
    url = new URL(request.url)
  } catch {
    return errorResponse(
      requestId,
      API_ERROR_CODES.REQUEST_INVALID,
      "The request is invalid.",
      400
    )
  }

  const parsedQuery = parsePublicServiceDetailQuery(url)
  if (!parsedQuery.ok) {
    return errorResponse(
      requestId,
      API_ERROR_CODES[parsedQuery.code],
      parsedQuery.code === "VALIDATION_FAILED"
        ? "The request parameters are invalid."
        : "The request is invalid.",
      parsedQuery.status
    )
  }

  if (!isLowercaseUuid(serviceId)) {
    return errorResponse(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "The Service identifier is invalid.",
      422
    )
  }

  let rateLimitAdapter: RateLimitAdapter
  try {
    rateLimitAdapter = dependencies.getRateLimitAdapter
      ? await dependencies.getRateLimitAdapter(config)
      : await createProductionRateLimitAdapter(
          config,
          PUBLIC_SERVICE_DETAIL_POLICIES
        )
  } catch {
    return dependencyUnavailable(requestId)
  }
  let rateDecision
  try {
    rateDecision = await rateLimitAdapter.checkAndConsume({
      action: PUBLIC_SERVICE_DETAIL_ACTION,
      networkKey: network.networkDigest,
      cost: 1,
      policyVersion: PUBLIC_SERVICE_DETAIL_RATE_POLICY_VERSION,
      now: now(),
    })
  } catch {
    return dependencyUnavailable(requestId)
  }
  if (rateDecision.outcome === "unavailable") {
    return dependencyUnavailable(requestId)
  }
  if (rateDecision.outcome === "limited") {
    const response = errorResponse(
      requestId,
      API_ERROR_CODES.RATE_LIMITED,
      "Too many requests.",
      429
    )
    response.headers.set(
      "Retry-After",
      String(Math.max(1, Math.min(rateDecision.retryAfterSeconds, 3_600)))
    )
    return response
  }

  let repository: PublicServiceReadPort
  try {
    repository = dependencies.getRepository
      ? await dependencies.getRepository(config)
      : await defaultRepository(config)
  } catch {
    return dependencyUnavailable(requestId)
  }

  let result
  try {
    result = await repository.findEligibleDetailByServiceId(
      Object.freeze({
        requestId,
        correlationId: (dependencies.createCorrelationId ?? randomUUID)(),
      }),
      serviceId,
      now()
    )
  } catch {
    return dependencyUnavailable(requestId)
  }
  if (!result.ok) {
    if (result.code === "VALIDATION_FAILED") {
      return errorResponse(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "The Service identifier is invalid.",
        422
      )
    }
    return featureUnavailable(requestId)
  }
  if (!result.value) {
    return errorResponse(
      requestId,
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
      "The Service was not found.",
      404
    )
  }

  let detail: ServicePublicDetailV1
  try {
    detail = projectServicePublicDetail(
      result.value.binding,
      result.value.publishedAt,
      parsedQuery.value.locale,
      config.runtime.appOrigin
    )
  } catch {
    return errorResponse(
      requestId,
      API_ERROR_CODES.INTERNAL_ERROR,
      "The request could not be completed.",
      500
    )
  }

  return hardenResponse(apiV1Success(requestId, detail))
}
