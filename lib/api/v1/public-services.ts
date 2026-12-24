import "server-only"

import { randomUUID } from "node:crypto"

import {
  decodePublicServiceCursor,
  encodePublicServiceCursor,
  publicServiceCursorQueryIdentity,
} from "@/lib/api/v1/service-public-cursor"
import { parsePublicServiceListQuery } from "@/lib/api/v1/service-public-query"
import type { AppConfig } from "@/lib/config/schema"
import { loadConfig } from "@/lib/config"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1PageSuccess } from "@/lib/contracts/api-v1-response"
import type {
  PublicServiceListQueryV1,
  ServicePublicCardV1,
} from "@/lib/contracts/services/public-service-v1"
import { connectMongo } from "@/lib/db/client"
import { createPublicReadRepositoryContext } from "@/lib/db/repositories/public-read-context"
import { PublicProviderProfileRepository } from "@/lib/db/repositories/public-provider-profile.repository"
import {
  PublicServiceRepository,
  type PublicServiceReadPort,
} from "@/lib/db/repositories/public-service.repository"
import {
  projectServicePublicCard,
} from "@/lib/domain/services/gigs/public-read-projection"
import {
  PUBLIC_SERVICE_LIST_POLICIES,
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

export const PUBLIC_SERVICE_LIST_ACTION = "public.services.list" as const
export const PUBLIC_SERVICE_LIST_RATE_POLICY_VERSION = "v1" as const

export type PublicServicesDependencies = Readonly<{
  loadConfig?: () => AppConfig
  getRateLimitAdapter?: (config: AppConfig) => Promise<RateLimitAdapter>
  getRepository?: (config: AppConfig) => Promise<PublicServiceReadPort>
  resolveProviderProfileId?: (
    config: AppConfig,
    providerHandle: string
  ) => Promise<string | null>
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

async function defaultRepository(
  config: AppConfig
): Promise<PublicServiceReadPort> {
  const client = await connectMongo()
  return new PublicServiceRepository({ db: client.db(config.mongodb.dbName) })
}

async function defaultResolveProviderProfileId(
  config: AppConfig,
  providerHandle: string
): Promise<string | null> {
  const client = await connectMongo()
  const profiles = new PublicProviderProfileRepository(
    client.db(config.mongodb.dbName)
  )
  const found = await profiles.findActivePublicByHandle(
    createPublicReadRepositoryContext({
      requestId: "public-service-provider-resolve",
      correlationId: "public-service-provider-resolve",
    }),
    providerHandle
  )
  if (!found.ok) {
    throw new TypeError("Public provider handle lookup unavailable")
  }
  if (!found.value) return null
  return found.value._id
}

async function resolveRepositoryQuery(
  config: AppConfig,
  query: PublicServiceListQueryV1,
  dependencies: PublicServicesDependencies
): Promise<
  | Readonly<{ ok: true; query: Parameters<PublicServiceReadPort["listEligibleCandidates"]>[1]["query"] }>
  | Readonly<{ ok: false; empty: true }>
> {
  if (query.mode !== "provider") {
    return Object.freeze({ ok: true, query })
  }
  const resolver =
    dependencies.resolveProviderProfileId ?? defaultResolveProviderProfileId
  const providerProfileId = await resolver(config, query.providerHandle)
  if (!providerProfileId) {
    return Object.freeze({ ok: false, empty: true })
  }
  return Object.freeze({
    ok: true,
    query: Object.freeze({
      locale: query.locale,
      mode: "provider" as const,
      providerProfileId,
      cursor: query.cursor,
      limit: query.limit,
    }),
  })
}

export async function handlePublicServicesList(
  request: Request,
  dependencies: PublicServicesDependencies = {}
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

  const parsedQuery = parsePublicServiceListQuery(url)
  if (!parsedQuery.ok) {
    const message =
      parsedQuery.code === "CURSOR_INVALID"
        ? "The cursor is invalid."
        : parsedQuery.code === "VALIDATION_FAILED"
          ? "The request parameters are invalid."
          : "The request is invalid."
    return errorResponse(
      requestId,
      API_ERROR_CODES[parsedQuery.code],
      message,
      parsedQuery.status
    )
  }
  const query = parsedQuery.value
  const cursorIdentity = publicServiceCursorQueryIdentity(query)
  let cursor
  try {
    cursor = query.cursor
      ? decodePublicServiceCursor(
          query.cursor,
          cursorIdentity,
          config.session.secret
        )
      : undefined
  } catch {
    return errorResponse(
      requestId,
      API_ERROR_CODES.CURSOR_INVALID,
      "The cursor is invalid.",
      400
    )
  }

  let rateLimitAdapter: RateLimitAdapter
  try {
    rateLimitAdapter = dependencies.getRateLimitAdapter
      ? await dependencies.getRateLimitAdapter(config)
      : await createProductionRateLimitAdapter(config, PUBLIC_SERVICE_LIST_POLICIES)
  } catch {
    return dependencyUnavailable(requestId)
  }
  let rateDecision
  try {
    rateDecision = await rateLimitAdapter.checkAndConsume({
      action: PUBLIC_SERVICE_LIST_ACTION,
      networkKey: network.networkDigest,
      cost: 1,
      policyVersion: PUBLIC_SERVICE_LIST_RATE_POLICY_VERSION,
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

  let resolvedQuery: Awaited<ReturnType<typeof resolveRepositoryQuery>>
  try {
    resolvedQuery = await resolveRepositoryQuery(config, query, dependencies)
  } catch {
    return featureUnavailable(requestId)
  }
  if (!resolvedQuery.ok) {
    return hardenResponse(
      apiV1PageSuccess(
        requestId,
        Object.freeze([]),
        Object.freeze({ nextCursor: null, hasMore: false }),
        200,
        now()
      )
    )
  }

  let repository: PublicServiceReadPort
  try {
    repository = dependencies.getRepository
      ? await dependencies.getRepository(config)
      : await defaultRepository(config)
  } catch {
    return dependencyUnavailable(requestId)
  }

  let page
  try {
    page = await repository.listEligibleCandidates(
      Object.freeze({
        requestId,
        correlationId: (dependencies.createCorrelationId ?? randomUUID)(),
      }),
      Object.freeze({ query: resolvedQuery.query, cursor }),
      now()
    )
  } catch {
    return dependencyUnavailable(requestId)
  }
  if (!page.ok) {
    if (page.code === "VALIDATION_FAILED") {
      return errorResponse(
        requestId,
        API_ERROR_CODES.VALIDATION_FAILED,
        "The request parameters are invalid.",
        422
      )
    }
    return featureUnavailable(requestId)
  }

  let nextCursor: string | null = null
  try {
    nextCursor =
      page.value.nextSeek && page.value.hasMore
        ? encodePublicServiceCursor(
            page.value.nextSeek,
            cursorIdentity,
            config.session.secret
          )
        : null
  } catch {
    return errorResponse(
      requestId,
      API_ERROR_CODES.INTERNAL_ERROR,
      "The request could not be completed.",
      500
    )
  }

  let cards: readonly ServicePublicCardV1[]
  try {
    cards = page.value.items.map((item) =>
      projectServicePublicCard(
        item.binding,
        item.publishedAt,
        query.locale,
        config.runtime.appOrigin
      )
    )
  } catch {
    return errorResponse(
      requestId,
      API_ERROR_CODES.INTERNAL_ERROR,
      "The request could not be completed.",
      500
    )
  }

  return hardenResponse(
    apiV1PageSuccess(
      requestId,
      cards,
      Object.freeze({ nextCursor, hasMore: page.value.hasMore }),
      200,
      now()
    )
  )
}
