import "server-only"

import { createHash, randomUUID } from "node:crypto"
import type { Db } from "mongodb"

import type { AppConfig } from "@/lib/config/schema"
import { loadConfig } from "@/lib/config"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import {
  PUBLIC_SERVICE_MEDIA_VARIANTS,
  type PublicServiceMediaVariantV1,
} from "@/lib/contracts/services/public-service-v1"
import { connectMongo } from "@/lib/db/client"
import { createPublicReadRepositoryContext } from "@/lib/db/repositories/public-read-context"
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
import {
  createDefaultPublicServiceMediaDeliveryServices,
  resolvePublicServiceMediaDelivery,
} from "@/lib/services/gigs/public-service-media-delivery-authority"
import { resolvePublicServiceMediaObjectRead } from "@/lib/uploads/public-service-media-object-read-seam"

export const PUBLIC_SERVICE_MEDIA_DELIVERY_ACTION =
  "public.services.media.delivery" as const
export const PUBLIC_SERVICE_MEDIA_DELIVERY_RATE_POLICY_VERSION = "v1" as const

export type PublicServiceMediaDeliveryDependencies = Readonly<{
  loadConfig?: () => AppConfig
  getRateLimitAdapter?: (config: AppConfig) => Promise<RateLimitAdapter>
  createRequestId?: () => string
  createCorrelationId?: () => string
  now?: () => Date
  getDatabase?: (config: AppConfig) => Promise<Db>
  resolveDelivery?: typeof resolvePublicServiceMediaDelivery
  readObject?: typeof resolvePublicServiceMediaObjectRead
}>

export const PUBLIC_SERVICE_MEDIA_MAX_RESPONSE_BYTES = 16_777_216 as const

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

function notFound(requestId: string): Response {
  return errorResponse(
    requestId,
    API_ERROR_CODES.RESOURCE_NOT_FOUND,
    "The requested resource was not found.",
    404
  )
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

function isLowercaseUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
    value
  )
}

function isOpaquePublicMediaRef(value: string): boolean {
  return /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u.test(value)
}

function parseVariant(value: string | null): PublicServiceMediaVariantV1 | null {
  if (value === null) return "preview"
  if (
    (PUBLIC_SERVICE_MEDIA_VARIANTS as readonly string[]).includes(value)
  ) {
    return value as PublicServiceMediaVariantV1
  }
  return null
}

export async function handlePublicServiceMediaDelivery(
  request: Request,
  serviceId: string,
  mediaRef: string,
  dependencies: PublicServiceMediaDeliveryDependencies = {}
): Promise<Response> {
  const requestId = (dependencies.createRequestId ?? randomUUID)()
  const correlationId = (dependencies.createCorrelationId ?? randomUUID)()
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

  if (!isLowercaseUuid(serviceId) || !isOpaquePublicMediaRef(mediaRef)) {
    return notFound(requestId)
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

  const variant = parseVariant(url.searchParams.get("variant"))
  if (!variant) {
    return errorResponse(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "The request parameters are invalid.",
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
      action: PUBLIC_SERVICE_MEDIA_DELIVERY_ACTION,
      networkKey: network.networkDigest,
      cost: 1,
      policyVersion: PUBLIC_SERVICE_MEDIA_DELIVERY_RATE_POLICY_VERSION,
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

  let db: Db
  try {
    if (dependencies.getDatabase) {
      db = await dependencies.getDatabase(config)
    } else {
      const client = await connectMongo()
      db = client.db(config.mongodb.dbName)
    }
  } catch {
    return dependencyUnavailable(requestId)
  }

  const publicReadContext = createPublicReadRepositoryContext({
    requestId,
    correlationId,
  })

  let resolved: Awaited<ReturnType<typeof resolvePublicServiceMediaDelivery>>
  try {
    resolved = await (
      dependencies.resolveDelivery ?? resolvePublicServiceMediaDelivery
    )({
      publicReadContext,
      db,
      services: createDefaultPublicServiceMediaDeliveryServices(db),
      serviceId,
      mediaRef,
      variant,
      now: now(),
      allowTestAuthority: config.runtime.appEnv === "test",
    })
  } catch {
    return dependencyUnavailable(requestId)
  }

  if (!resolved.ok) {
    return resolved.code === "UNAVAILABLE"
      ? dependencyUnavailable(requestId)
      : notFound(requestId)
  }

  let object
  try {
    object = (
      dependencies.readObject ?? resolvePublicServiceMediaObjectRead
    )({
      storageProvider: resolved.target.storageProvider,
      objectKey: resolved.target.objectKey,
      objectVersion: resolved.target.objectVersion,
      checksumDigest: resolved.target.checksumDigest,
    })
  } catch {
    return dependencyUnavailable(requestId)
  }
  if (!object) {
    return notFound(requestId)
  }

  const bodyLength = object.body.byteLength
  const checksum = createHash("sha256").update(object.body).digest("hex")
  if (
    object.contentType !== resolved.target.contentType ||
    object.contentLength !== bodyLength ||
    bodyLength !== resolved.target.expectedLength ||
    bodyLength < 1 ||
    bodyLength > PUBLIC_SERVICE_MEDIA_MAX_RESPONSE_BYTES ||
    checksum !== resolved.target.checksumDigest
  ) {
    return notFound(requestId)
  }

  const headers = new Headers()
  headers.set("Content-Type", object.contentType)
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("Content-Length", String(object.contentLength))
  headers.set("Content-Disposition", "inline")
  headers.set("Cache-Control", "no-store")
  headers.set("Referrer-Policy", "no-referrer")

  return hardenResponse(
    new Response(new Uint8Array(object.body), {
      status: 200,
      headers,
    })
  )
}
