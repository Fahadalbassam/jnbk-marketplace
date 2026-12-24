import "server-only"
import { randomUUID } from "node:crypto"
import {
  getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
} from "./account-route-context"
import { runBrowserCookieMutationGuard } from "./api-browser-mutation-guard"
import {
  readIdempotencyKey,
  fingerprintIdempotencyKey,
} from "./unsafe-command-idempotency"
import { createManagedCheckoutApplication } from "./managed-checkout-route"
import { apiV1Success, apiV1Error } from "@/lib/contracts/api-v1-response"
import {
  API_ERROR_CODES,
  type ApiErrorCode,
} from "@/lib/contracts/api-error-codes"
import type { RequirementsOperation } from "@/lib/contracts/services/managed-requirements-v2"
import type { RequirementsFailure } from "@/lib/domain/services/requirements/definitions"
import {
  createRequirementsDependencies,
  executeRequirementsCommand,
  readRequirements,
  type RequirementsResult,
} from "@/lib/services/requirements/requirements-application"
import { consumeConversationCommandLimit } from "@/lib/security/conversation-command-rate-limit"
import { MongoRateLimitAdapter } from "@/lib/security/rate-limit/mongo-adapter"
import {
  principalRateKey,
  networkRateKey,
} from "@/lib/security/rate-limit/types"
import { deriveClientNetwork } from "@/lib/security/request-origin"

export const REQUIREMENTS_JSON_LIMITS = Object.freeze({
  maxBytes: 128 * 1024,
  maxDepth: 6,
  maxNodes: 3000,
  maxKeysPerObject: 10,
  maxArrayLength: 100,
  maxStringLength: 20000,
  maxNumericTokenLength: 16,
})
function response<T>(
  requestId: string,
  result: RequirementsResult<T>,
  status = 200
): Response {
  let out: Response
  if (result.ok) out = apiV1Success(requestId, result.value, status)
  else {
    const map: Record<RequirementsFailure, readonly [ApiErrorCode, number]> = {
      RESOURCE_NOT_FOUND: [API_ERROR_CODES.RESOURCE_NOT_FOUND, 404],
      VALIDATION_FAILED: [API_ERROR_CODES.VALIDATION_FAILED, 400],
      VERSION_CONFLICT: [API_ERROR_CODES.VERSION_CONFLICT, 409],
      STATE_CONFLICT: [API_ERROR_CODES.RESOURCE_STATE_INVALID, 409],
      IDEMPOTENCY_CONFLICT: [
        API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
        409,
      ],
      POLICY_UNAVAILABLE: [API_ERROR_CODES.FEATURE_UNAVAILABLE, 503],
      ATTACHMENT_PURPOSE_UNAVAILABLE: [
        API_ERROR_CODES.FEATURE_UNAVAILABLE,
        503,
      ],
      PROHIBITED_REQUIREMENT: [API_ERROR_CODES.FEATURE_UNAVAILABLE, 409],
      PROHIBITED_CONTENT: [API_ERROR_CODES.VALIDATION_FAILED, 400],
      CHECKOUT_UNAVAILABLE: [API_ERROR_CODES.RESOURCE_STATE_INVALID, 409],
      PAYMENT_STATE_LOCKED: [API_ERROR_CODES.RESOURCE_STATE_INVALID, 409],
      COPY_CHANGED: [API_ERROR_CODES.VERSION_CONFLICT, 409],
      DEPENDENCY_UNAVAILABLE: [API_ERROR_CODES.DEPENDENCY_UNAVAILABLE, 503],
      WRITE_OUTCOME_UNCERTAIN: [API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN, 503],
    }
    const [code, httpStatus] = map[result.code]
    out = apiV1Error(
      requestId,
      code,
      result.code === "RESOURCE_NOT_FOUND"
        ? "Resource not found."
        : "Requirements action unavailable.",
      httpStatus
    )
    out.headers.set("X-JNBK-Requirements-Reason", result.code)
  }
  out.headers.set("Cache-Control", "private, no-store")
  return out
}
export async function handleRequirementsMutation(
  request: Request,
  operation: RequirementsOperation,
  id: string
) {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: `managed.service.requirements.${operation}`,
    jsonLimits: REQUIREMENTS_JSON_LIMITS,
    rateLimitTargetKey: "managed-service-requirements",
  })
  if (!guarded.ok) return guarded.response
  const auth = guarded.auth,
    requestId = auth.repositoryContext.requestId,
    key = readIdempotencyKey(request.headers)
  if (!key.ok)
    return apiV1Error(
      requestId,
      key.reason === "missing"
        ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
        : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
      "A valid Idempotency-Key is required.",
      400
    )
  if (new URL(request.url).search)
    return response(requestId, { ok: false, code: "VALIDATION_FAILED" })
  try {
    const limit = await consumeConversationCommandLimit(auth.config, {
      userId: auth.principal.userId,
      networkDigest: guarded.metadata.networkDigest,
      conversationId: id,
      operation: "managed.service.commerce",
      kind: "send",
    })
    if (limit.outcome !== "allowed")
      return apiV1Error(
        requestId,
        limit.outcome === "limited"
          ? API_ERROR_CODES.RATE_LIMITED
          : API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "Please retry later.",
        limit.outcome === "limited" ? 429 : 503
      )
    const checkout = await createManagedCheckoutApplication(auth),
      deps = createRequirementsDependencies(
        checkout,
        checkout.client.db(auth.config.mongodb.dbName)
      )
    return response(
      requestId,
      await executeRequirementsCommand(
        { ...auth.repositoryContext, sessionRef: auth.webSession.sessionId },
        operation,
        id,
        guarded.body,
        fingerprintIdempotencyKey(key.key, auth.config),
        deps
      ),
      operation === "start" ? 201 : 200
    )
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
}
export async function handleRequirementsRead(
  request: Request,
  kind: "checkout" | "brief",
  id: string
) {
  let auth
  try {
    auth = await getAuthenticatedAccountApiContext()
  } catch {
    return accountApiDependencyUnavailableResponse(randomUUID())
  }
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const requestId = auth.repositoryContext.requestId
  if (new URL(request.url).search || request.url.length > 8000)
    return response(requestId, { ok: false, code: "VALIDATION_FAILED" })
  try {
    const checkout = await createManagedCheckoutApplication(auth),
      db = checkout.client.db(auth.config.mongodb.dbName),
      keyMaterial = auth.config.requestSecurity.rateLimitKeyMaterial
    const limit = await new MongoRateLimitAdapter(
      db,
      [
        {
          policyId: "RL-MANAGED-REQUIREMENTS-READ",
          version: "v1",
          dimension: "principal_action",
          windowMs: 60000,
          limit: 120,
        },
      ],
      keyMaterial
    ).checkAndConsume({
      action: "managed.service.requirements.read",
      principalKey: principalRateKey(auth.principal.userId, keyMaterial),
      networkKey: networkRateKey(
        deriveClientNetwork(
          request.headers,
          auth.config.requestSecurity.trustedProxy
        ).networkDigest,
        keyMaterial
      ),
      cost: 1,
      policyVersion: "v1",
      now: new Date(),
    })
    if (limit.outcome !== "allowed")
      return apiV1Error(
        requestId,
        limit.outcome === "limited"
          ? API_ERROR_CODES.RATE_LIMITED
          : API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "Please retry later.",
        limit.outcome === "limited" ? 429 : 503
      )
    return response(
      requestId,
      await readRequirements(
        { ...auth.repositoryContext, sessionRef: auth.webSession.sessionId },
        { kind, id },
        createRequirementsDependencies(checkout, db)
      )
    )
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
}
