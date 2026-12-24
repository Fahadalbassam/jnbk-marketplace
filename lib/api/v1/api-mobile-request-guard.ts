import "server-only"

import { randomUUID } from "node:crypto"

import { NextResponse } from "next/server"

import {
  getMobileBearerPrincipalContext,
  getMobileProtectedRouteContext,
  mobileRouteContextFailureResponse,
  type MobileBearerPrincipalContext,
  type MobileProtectedRouteContext,
  type MobileRouteContextDependencies,
} from "@/lib/api/v1/mobile-route-context"
import {
  fingerprintIdempotencyKey,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import {
  DEFAULT_STRICT_JSON_LIMITS,
  readAndParseStrictJsonObject,
  type StrictJsonLimits,
} from "@/lib/api/v1/strict-json-object"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import {
  createProductionRateLimitAdapter,
  networkRateKey,
  principalRateKey,
  type RateLimitAdapter,
  type RateLimitDecision,
} from "@/lib/security/rate-limit"
import type { RateLimitPolicyDefinition } from "@/lib/security/rate-limit/policies"
import {
  assertTrustedProxyConfigured,
  deriveClientNetwork,
  rejectUntrustedForwardedHost,
  validateTargetHost,
} from "@/lib/security/request-origin"
import { readTargetHostHeader } from "@/lib/security/request-origin/request-headers"
import { loadConfig } from "@/lib/config"
import type { AppConfig } from "@/lib/config/schema"

function isProtectedContext(
  value: MobileBearerPrincipalContext | MobileProtectedRouteContext
): value is MobileProtectedRouteContext {
  return "deviceSession" in value
}

export type MobileRequestGuardAction = Readonly<{
  actionId: string
  bootstrap?: boolean
  parseJson?: boolean
  requireIdempotency?: boolean
  allowCurrentLogoutReplay?: boolean
  logoutAllReplayRequestDigest?: string
  jsonLimits?: StrictJsonLimits
  ratePolicies: readonly RateLimitPolicyDefinition[]
}>

export type MobileRequestGuardSuccess = Readonly<{
  ok: true
  requestId: string
  auth: MobileBearerPrincipalContext | MobileProtectedRouteContext
  body?: Record<string, unknown>
  idempotencyKeyFingerprint?: string
  rateLimit: RateLimitDecision
}>

export type MobileRequestGuardDependencies = Readonly<{
  context?: MobileRouteContextDependencies
  rateLimitAdapter?: RateLimitAdapter
  createRateLimitAdapter?: (
    config: MobileBearerPrincipalContext["config"],
    policies: readonly RateLimitPolicyDefinition[]
  ) => Promise<RateLimitAdapter>
  loadConfig?: () => AppConfig
}>

function error(
  requestId: string,
  code: (typeof API_ERROR_CODES)[keyof typeof API_ERROR_CODES],
  message: string,
  status: number,
  headers?: Record<string, string>
): NextResponse {
  const response = apiV1Error(requestId, code, message, status)
  for (const [name, value] of Object.entries(headers ?? {})) {
    response.headers.set(name, value)
  }
  return response
}

export async function runMobileBearerRequestGuard(
  request: Request,
  action: MobileRequestGuardAction,
  dependencies: MobileRequestGuardDependencies = {},
  requestId: string = randomUUID()
): Promise<MobileRequestGuardSuccess | { ok: false; response: Response }> {
  const earlyIdempotency = action.requireIdempotency
    ? readIdempotencyKey(request.headers)
    : null
  let preflightConfig: AppConfig
  try {
    preflightConfig = (dependencies.loadConfig ?? loadConfig)()
  } catch {
    return {
      ok: false,
      response: error(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      ),
    }
  }
  const preflightHostConfig = preflightConfig.requestSecurity
  if (
    !assertTrustedProxyConfigured(
      preflightHostConfig.trustedProxy,
      preflightConfig.runtime.appEnv
    ) ||
    rejectUntrustedForwardedHost(
      request.headers,
      preflightHostConfig.trustedProxy,
      preflightConfig.runtime.appEnv
    )
  ) {
    return {
      ok: false,
      response: error(
        requestId,
        API_ERROR_CODES.ORIGIN_DENIED,
        "The request target is not permitted.",
        403
      ),
    }
  }
  const preflightScheme =
    preflightConfig.runtime.appEnv === "production" ||
    preflightConfig.runtime.appOrigin.startsWith("https://")
      ? "https"
      : "http"
  const preflightHost = validateTargetHost(
    readTargetHostHeader(request, preflightConfig.runtime.appEnv),
    request.headers.get("x-forwarded-host"),
    preflightScheme,
    preflightHostConfig
  )
  if (!preflightHost.ok) {
    return {
      ok: false,
      response: error(
        requestId,
        API_ERROR_CODES.ORIGIN_DENIED,
        "The request target is not permitted.",
        403
      ),
    }
  }
  const auth = action.bootstrap
    ? await getMobileBearerPrincipalContext(request, requestId, dependencies.context)
    : await getMobileProtectedRouteContext(
        request,
        requestId,
        dependencies.context,
        {
          allowCurrentLogoutReplay: action.allowCurrentLogoutReplay,
          logoutAllReplay:
            action.logoutAllReplayRequestDigest && earlyIdempotency?.ok
              ? {
                  rawIdempotencyKey: earlyIdempotency.key,
                  requestDigest: action.logoutAllReplayRequestDigest,
                }
              : undefined,
        }
      )
  if (!auth.ok) {
    return { ok: false, response: mobileRouteContextFailureResponse(auth) }
  }

  const hostConfig = auth.config.requestSecurity
  const network = deriveClientNetwork(request.headers, hostConfig.trustedProxy)
  let adapter: RateLimitAdapter
  try {
    adapter =
      dependencies.rateLimitAdapter ??
      (await (dependencies.createRateLimitAdapter ??
        createProductionRateLimitAdapter)(auth.config, action.ratePolicies))
  } catch {
    return {
      ok: false,
      response: error(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      ),
    }
  }
  let decision: RateLimitDecision
  try {
    decision = await adapter.checkAndConsume({
      action: action.actionId,
      principalKey: principalRateKey(
        auth.principal.userId,
        hostConfig.rateLimitKeyMaterial
      ),
      networkKey: networkRateKey(
        network.networkDigest,
        hostConfig.rateLimitKeyMaterial
      ),
      cost: 1,
      policyVersion: "v1",
      now: new Date(),
    })
  } catch {
    decision = { outcome: "unavailable", policyVersion: "v1" }
  }
  if (decision.outcome === "unavailable") {
    return {
      ok: false,
      response: error(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      ),
    }
  }
  if (decision.outcome === "limited") {
    return {
      ok: false,
      response: error(
        requestId,
        API_ERROR_CODES.RATE_LIMITED,
        "Too many requests. Try again later.",
        429,
        { "Retry-After": String(decision.retryAfterSeconds) }
      ),
    }
  }

  let idempotencyKeyFingerprint: string | undefined
  if (action.requireIdempotency) {
    const key = earlyIdempotency ?? readIdempotencyKey(request.headers)
    if (!key.ok) {
      return {
        ok: false,
        response: error(
          requestId,
          key.reason === "missing"
            ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
            : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
          "A valid idempotency key is required.",
          400
        ),
      }
    }
    try {
      idempotencyKeyFingerprint = fingerprintIdempotencyKey(
        key.key,
        auth.config
      )
    } catch {
      return {
        ok: false,
        response: error(
          requestId,
          API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
          "A required service is temporarily unavailable.",
          503
        ),
      }
    }
  }

  let body: Record<string, unknown> | undefined
  if (action.parseJson) {
    const parsed = await readAndParseStrictJsonObject(
      request,
      action.jsonLimits ?? DEFAULT_STRICT_JSON_LIMITS
    )
    if (!parsed.ok) {
      const payloadTooLarge = parsed.reason === "payload_too_large"
      const unsupported = parsed.reason === "unsupported_media_type"
      return {
        ok: false,
        response: error(
          requestId,
          payloadTooLarge
            ? API_ERROR_CODES.PAYLOAD_TOO_LARGE
            : unsupported
              ? API_ERROR_CODES.CONTENT_TYPE_UNSUPPORTED
              : API_ERROR_CODES.REQUEST_INVALID,
          "The request could not be parsed.",
          payloadTooLarge ? 413 : unsupported ? 415 : 400
        ),
      }
    }
    body = parsed.value
  }

  let admittedAuth = auth
  if (
    isProtectedContext(auth) &&
    auth.deviceSession.status === "active"
  ) {
    const mobileAuth0 = auth.config.auth0
    if (!mobileAuth0.enabled || !mobileAuth0.mobileDeviceSessionIdleSeconds) {
      return {
        ok: false,
        response: error(
          requestId,
          API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
          "A required service is temporarily unavailable.",
          503
        ),
      }
    }
    try {
      const touched = await auth.repositories.mobileDeviceSessions.touchLastSeen(
        auth.repositoryContext,
        auth.deviceSession,
        new Date(),
        mobileAuth0.mobileDeviceSessionIdleSeconds
      )
      if (!touched.ok) {
        if (touched.code === "STATE_CONFLICT") {
          return {
            ok: false,
            response: error(
              requestId,
              API_ERROR_CODES.SESSION_REVOKED,
              "The session is no longer valid.",
              401
            ),
          }
        }
        throw new Error("touch failed")
      }
      admittedAuth = Object.freeze({ ...auth, deviceSession: touched.value })
    } catch {
      return {
        ok: false,
        response: error(
          requestId,
          API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
          "A required service is temporarily unavailable.",
          503
        ),
      }
    }
  }

  return Object.freeze({
    ok: true,
    requestId,
    auth: admittedAuth,
    body,
    idempotencyKeyFingerprint,
    rateLimit: decision,
  })
}
