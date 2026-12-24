import "server-only"

import { randomUUID } from "node:crypto"

import type { SessionData } from "@auth0/nextjs-auth0/types"
import { NextResponse } from "next/server"

import {
  accountApiContextFailureResponse,
  getAuthenticatedAccountApiContext,
  type AccountApiContextDependencies,
  type AuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { REQUEST_PROFILES } from "@/lib/api/v1/request-profiles"
import {
  DEFAULT_STRICT_JSON_LIMITS,
  readAndParseStrictJsonObject,
  type StrictJsonFailureReason,
  type StrictJsonLimits,
} from "@/lib/api/v1/strict-json-object"
import type { AppConfig } from "@/lib/config/schema"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import type { ApiErrorCode } from "@/lib/contracts/api-error-codes"
import { apiV1Error } from "@/lib/contracts/api-v1-response"
import {
  deriveCsrfSessionBinding,
  readCsrfHeader,
  validateCsrfToken,
} from "@/lib/security/csrf"
import {
  createProductionRateLimitAdapter,
  networkRateKey,
  normalizeActionId,
  normalizeRateLimitCost,
  principalRateKey,
  targetRateKey,
  type RateLimitAdapter,
  type RateLimitDecision,
} from "@/lib/security/rate-limit"
import {
  DEFAULT_BROWSER_MUTATION_POLICIES,
  type RateLimitPolicyDefinition,
} from "@/lib/security/rate-limit/policies"
import { recordSecurityEvent } from "@/lib/security/security-event"
import {
  assertTrustedProxyConfigured,
  deriveClientNetwork,
  hasMethodOverrideHeader,
  isUnsafeMethod,
  methodNotAllowedAllowHeader,
  normalizeAllowedMethod,
  rejectUntrustedForwardedHost,
  validateFetchMetadata,
  validateSourceOrigin,
  validateTargetHost,
} from "@/lib/security/request-origin"
import {
  readSourceOriginHeader,
  readTargetHostHeader,
} from "@/lib/security/request-origin/request-headers"

export type BrowserMutationGuardAction = Readonly<{
  actionId: string
  /** Server-derived target identity; never from untrusted request body. */
  rateLimitTargetKey?: string
  /** Server-derived credential identity for credential_action policies. */
  credentialKey?: string
  deriveCredentialKey?: (
    auth: AuthenticatedAccountApiContext
  ) => string | undefined
  rateLimitCost?: number
  jsonLimits?: StrictJsonLimits
  parseJson?: boolean
  requireAdminHost?: boolean
  additionalRateLimitPolicies?: readonly RateLimitPolicyDefinition[]
  /** Server-configured alternate same-origin application hosts (never request input). */
  allowedTargetOrigins?: readonly string[]
}>

export type BrowserMutationGuardSuccess = Readonly<{
  ok: true
  requestId: string
  auth: AuthenticatedAccountApiContext
  body: Record<string, unknown> | null
  rateLimit: RateLimitDecision
  metadata: Readonly<{
    targetOrigin: string
    networkDigest: string
    actionId: string
  }>
}>

export type BrowserMutationGuardFailure = Readonly<{
  ok: false
  response: Response
}>

export type BrowserMutationGuardDependencies = Readonly<{
  auth?: AccountApiContextDependencies
  rateLimitAdapter?: RateLimitAdapter
  now?: Date
  getSession?: () => Promise<SessionData | null>
}>

function guardErrorResponse(
  requestId: string,
  code: ApiErrorCode,
  message: string,
  status: number,
  extraHeaders?: Record<string, string>
): NextResponse {
  const response = apiV1Error(requestId, code, message, status)
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      response.headers.set(key, value)
    }
  }
  return response
}

function mapJsonFailure(reason: StrictJsonFailureReason): {
  code: ApiErrorCode
  message: string
  status: number
} {
  switch (reason) {
    case "unsupported_media_type":
      return {
        code: API_ERROR_CODES.CONTENT_TYPE_UNSUPPORTED,
        message: "The request media type is not supported.",
        status: 415,
      }
    case "payload_too_large":
      return {
        code: API_ERROR_CODES.PAYLOAD_TOO_LARGE,
        message: "The request payload is too large.",
        status: 413,
      }
    case "duplicate_key":
    case "forbidden_key":
    case "invalid_json":
    case "invalid_utf8":
    case "trailing_data":
    case "unsupported_encoding":
    case "structure_limit":
      return {
        code: API_ERROR_CODES.REQUEST_INVALID,
        message: "The request could not be parsed.",
        status: 400,
      }
    default:
      return {
        code: API_ERROR_CODES.REQUEST_INVALID,
        message: "The request could not be parsed.",
        status: 400,
      }
  }
}

function resolveRequestScheme(
  request: Request,
  config: AppConfig
): "http" | "https" {
  if (config.runtime.appEnv === "production") {
    return "https"
  }
  try {
    const origin = new URL(config.runtime.appOrigin)
    return origin.protocol === "https:" ? "https" : "http"
  } catch {
    return "http"
  }
}

export async function runBrowserCookieMutationGuard(
  request: Request,
  action: BrowserMutationGuardAction,
  dependencies: BrowserMutationGuardDependencies = {},
  requestId: string = randomUUID()
): Promise<BrowserMutationGuardSuccess | BrowserMutationGuardFailure> {
  const now = dependencies.now ?? new Date()
  const method = request.method.toUpperCase()

  if (!isUnsafeMethod(method)) {
    recordSecurityEvent({
      stage: "method",
      action: action.actionId,
      requestId,
      reason: "safe_method_on_mutation_guard",
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.REQUEST_INVALID,
        "The request method is not allowed.",
        405,
        { Allow: methodNotAllowedAllowHeader() }
      ),
    }
  }

  if (hasMethodOverrideHeader(request.headers)) {
    recordSecurityEvent({
      stage: "method",
      action: action.actionId,
      requestId,
      reason: "method_override",
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.REQUEST_INVALID,
        "The request could not be parsed.",
        400
      ),
    }
  }

  const normalizedMethod = normalizeAllowedMethod(method)
  if (!normalizedMethod) {
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.REQUEST_INVALID,
        "The request method is not allowed.",
        405,
        { Allow: methodNotAllowedAllowHeader() }
      ),
    }
  }

  const auth = await getAuthenticatedAccountApiContext(
    requestId,
    dependencies.auth
  )
  if (!auth.ok) {
    return { ok: false, response: accountApiContextFailureResponse(auth) }
  }

  const config = auth.config
  const hostConfig = action.allowedTargetOrigins
    ? {
        ...config.requestSecurity,
        allowedTargetOrigins: action.allowedTargetOrigins,
      }
    : config.requestSecurity

  if (
    !assertTrustedProxyConfigured(
      hostConfig.trustedProxy,
      config.runtime.appEnv
    )
  ) {
    recordSecurityEvent({
      stage: "trusted_proxy",
      action: action.actionId,
      requestId,
      reason: "proxy_not_configured",
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      ),
    }
  }

  if (
    rejectUntrustedForwardedHost(
      request.headers,
      hostConfig.trustedProxy,
      config.runtime.appEnv
    )
  ) {
    recordSecurityEvent({
      stage: "trusted_proxy",
      action: action.actionId,
      requestId,
      reason: "forwarded_host_without_proxy",
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.ORIGIN_DENIED,
        "The request origin is not permitted.",
        403
      ),
    }
  }

  const scheme = resolveRequestScheme(request, config)
  const hostValidation = validateTargetHost(
    readTargetHostHeader(request, config.runtime.appEnv),
    request.headers.get("x-forwarded-host"),
    scheme,
    hostConfig,
    { requireAdminHost: action.requireAdminHost }
  )
  if (!hostValidation.ok) {
    recordSecurityEvent({
      stage: "trusted_host",
      action: action.actionId,
      requestId,
      reason: hostValidation.reason,
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.ORIGIN_DENIED,
        "The request origin is not permitted.",
        403
      ),
    }
  }

  const fetchMetadata = validateFetchMetadata(
    request.headers.get("sec-fetch-site")
  )
  if (!fetchMetadata.ok) {
    recordSecurityEvent({
      stage: "fetch_metadata",
      action: action.actionId,
      requestId,
      reason: fetchMetadata.reason,
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.ORIGIN_DENIED,
        "The request origin is not permitted.",
        403
      ),
    }
  }

  const originValidation = validateSourceOrigin(
    readSourceOriginHeader(request, config.runtime.appEnv),
    request.headers.get("referer"),
    hostValidation.host,
    hostConfig
  )
  if (!originValidation.ok) {
    recordSecurityEvent({
      stage: "origin",
      action: action.actionId,
      requestId,
      reason: originValidation.reason,
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.ORIGIN_DENIED,
        "The request origin is not permitted.",
        403
      ),
    }
  }

  const binding = deriveCsrfSessionBinding(
    config.session.secret,
    auth.webSessionRef
  )
  const csrfResult = validateCsrfToken(
    config.session.secret,
    readCsrfHeader(request.headers),
    binding,
    now
  )
  if (!csrfResult.ok) {
    recordSecurityEvent({
      stage: "csrf",
      action: action.actionId,
      requestId,
      reason: csrfResult.reason,
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.ORIGIN_DENIED,
        "The request origin is not permitted.",
        403
      ),
    }
  }

  const normalizedActionId = normalizeActionId(action.actionId)
  const normalizedCost = normalizeRateLimitCost(action.rateLimitCost ?? 1)
  if (!normalizedActionId || normalizedCost === null) {
    recordSecurityEvent({
      stage: "rate_limit",
      action: action.actionId,
      requestId,
      reason: "invalid_action_or_cost",
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      ),
    }
  }

  const keyMaterial = hostConfig.rateLimitKeyMaterial
  const network = deriveClientNetwork(request.headers, hostConfig.trustedProxy)
  const serverTargetKey = action.rateLimitTargetKey
    ? targetRateKey(action.rateLimitTargetKey, keyMaterial)
    : undefined
  const credentialKey =
    action.credentialKey ??
    (action.deriveCredentialKey ? action.deriveCredentialKey(auth) : undefined)

  const rateLimitPolicies = action.additionalRateLimitPolicies
    ? Object.freeze([
        ...DEFAULT_BROWSER_MUTATION_POLICIES,
        ...action.additionalRateLimitPolicies,
      ])
    : DEFAULT_BROWSER_MUTATION_POLICIES

  let rateLimitAdapter: RateLimitAdapter
  try {
    rateLimitAdapter = dependencies.rateLimitAdapter
      ? dependencies.rateLimitAdapter
      : await createProductionRateLimitAdapter(config, rateLimitPolicies)
  } catch {
    recordSecurityEvent({
      stage: "rate_limit",
      action: action.actionId,
      requestId,
      reason: "adapter_initialization_exception",
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      ),
    }
  }

  let rateDecision: RateLimitDecision
  try {
    rateDecision = await rateLimitAdapter.checkAndConsume({
      action: normalizedActionId,
      principalKey: principalRateKey(
        auth.principal.userId.toString(),
        keyMaterial
      ),
      networkKey: networkRateKey(network.networkDigest, keyMaterial),
      targetKey: serverTargetKey,
      credentialKey,
      cost: normalizedCost,
      policyVersion: "v1",
      now,
    })
  } catch {
    recordSecurityEvent({
      stage: "rate_limit",
      action: action.actionId,
      requestId,
      reason: "adapter_exception",
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      ),
    }
  }

  if (rateDecision.outcome === "unavailable") {
    recordSecurityEvent({
      stage: "rate_limit",
      action: action.actionId,
      requestId,
      reason: "unavailable",
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "A required service is temporarily unavailable.",
        503
      ),
    }
  }

  if (rateDecision.outcome === "limited") {
    recordSecurityEvent({
      stage: "rate_limit",
      action: action.actionId,
      requestId,
      reason: "denied",
      principalDigest: principalRateKey(
        auth.principal.userId.toString(),
        keyMaterial
      ).slice(0, 16),
    })
    return {
      ok: false,
      response: guardErrorResponse(
        requestId,
        API_ERROR_CODES.RATE_LIMITED,
        "Too many requests. Try again later.",
        429,
        { "Retry-After": String(rateDecision.retryAfterSeconds) }
      ),
    }
  }

  let body: Record<string, unknown> | null = null
  if (action.parseJson !== false) {
    const jsonLimits = action.jsonLimits ?? DEFAULT_STRICT_JSON_LIMITS
    const parsedBody = await readAndParseStrictJsonObject(request, jsonLimits)
    if (!parsedBody.ok) {
      const mapped = mapJsonFailure(parsedBody.reason)
      recordSecurityEvent({
        stage: "json_parser",
        action: action.actionId,
        requestId,
        reason: parsedBody.reason,
      })
      return {
        ok: false,
        response: guardErrorResponse(
          requestId,
          mapped.code,
          mapped.message,
          mapped.status
        ),
      }
    }
    body = parsedBody.value
  }

  return Object.freeze({
    ok: true,
    requestId,
    auth,
    body,
    rateLimit: rateDecision,
    metadata: Object.freeze({
      targetOrigin: originValidation.origin,
      networkDigest: network.networkDigest,
      actionId: normalizedActionId,
    }),
  })
}

export { REQUEST_PROFILES }
