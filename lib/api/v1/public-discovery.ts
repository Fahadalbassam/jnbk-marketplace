import "server-only"

import { randomUUID } from "node:crypto"

import type { AppConfig } from "@/lib/config/schema"
import { loadConfig } from "@/lib/config"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error, apiV1PageSuccess } from "@/lib/contracts/api-v1-response"
import type {
  DiscoveryLocaleV1,
  ListingCardV1,
} from "@/lib/contracts/discovery-v1"
import { connectMongo } from "@/lib/db/client"
import {
  PublicListingRepository,
  type PublicListingCandidate,
  type PublicListingReadPort,
} from "@/lib/db/repositories/public-listing.repository"
import { isPublishedShopListingCategory } from "@/lib/domain/shop/public-category-authority"
import {
  decodeDiscoveryCursor,
  discoveryCursorQueryIdentity,
  encodeDiscoveryCursor,
} from "@/lib/api/v1/discovery-cursor"
import { parseDiscoveryQuery } from "@/lib/api/v1/discovery-query"
import {
  PUBLIC_DISCOVERY_POLICIES,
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

export const PUBLIC_DISCOVERY_ACTION = "public.discovery.listing" as const
export const PUBLIC_DISCOVERY_RATE_POLICY_VERSION = "v1" as const

export type PublicDiscoveryDependencies = Readonly<{
  loadConfig?: () => AppConfig
  getRateLimitAdapter?: (config: AppConfig) => Promise<RateLimitAdapter>
  getRepository?: (config: AppConfig) => Promise<PublicListingReadPort>
  isPublishedCategory?: typeof isPublishedShopListingCategory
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

function serializeListingCard(
  candidate: PublicListingCandidate,
  locale: DiscoveryLocaleV1
): ListingCardV1 {
  return Object.freeze({
    listingId: candidate.listingId,
    title: locale === "ar-SA" ? candidate.title.ar : candidate.title.en,
    amountMinor: Number(candidate.amountMinor),
    currency: "SAR",
    categoryKey: candidate.categoryKey,
    condition: candidate.condition,
    publishedAt: candidate.publishedAt.toISOString(),
    seller: Object.freeze({
      displayName: candidate.seller.displayName,
      avatarUrl: null,
    }),
    thumbnail: null,
  })
}

async function defaultRepository(
  config: AppConfig
): Promise<PublicListingReadPort> {
  const client = await connectMongo()
  return new PublicListingRepository({ db: client.db(config.mongodb.dbName) })
}

export async function handlePublicDiscovery(
  request: Request,
  dependencies: PublicDiscoveryDependencies = {}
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
  const parsedQuery = parseDiscoveryQuery(url)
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
  const cursorIdentity = discoveryCursorQueryIdentity(query.locale)
  let cursor
  try {
    cursor = query.cursor
      ? decodeDiscoveryCursor(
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
      : await createProductionRateLimitAdapter(
          config,
          PUBLIC_DISCOVERY_POLICIES
        )
  } catch {
    return dependencyUnavailable(requestId)
  }
  let rateDecision
  try {
    rateDecision = await rateLimitAdapter.checkAndConsume({
      action: PUBLIC_DISCOVERY_ACTION,
      networkKey: network.networkDigest,
      cost: 1,
      policyVersion: PUBLIC_DISCOVERY_RATE_POLICY_VERSION,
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

  let repository: PublicListingReadPort
  try {
    repository = dependencies.getRepository
      ? await dependencies.getRepository(config)
      : await defaultRepository(config)
  } catch {
    return dependencyUnavailable(requestId)
  }
  let page
  try {
    page = await repository.listPublicCandidates(
      Object.freeze({
        requestId,
        correlationId: (dependencies.createCorrelationId ?? randomUUID)(),
      }),
      Object.freeze({ mode: "newest", cursor, limit: query.limit })
    )
  } catch {
    return dependencyUnavailable(requestId)
  }
  if (!page.ok) return dependencyUnavailable(requestId)

  const categoryAuthority =
    dependencies.isPublishedCategory ?? isPublishedShopListingCategory
  try {
    if (
      page.value.items.some(
        (item) => !categoryAuthority(item.categoryKey, item.taxonomyRelease)
      )
    ) {
      return dependencyUnavailable(requestId)
    }
  } catch {
    return dependencyUnavailable(requestId)
  }

  let nextCursor: string | null = null
  try {
    nextCursor = page.value.nextSeek
      ? encodeDiscoveryCursor(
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
  let cards: readonly ListingCardV1[]
  try {
    cards = page.value.items.map((item) =>
      serializeListingCard(item, query.locale)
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
      Object.freeze({ nextCursor, hasMore: nextCursor !== null }),
      200,
      now()
    )
  )
}
