import "server-only"
import { randomUUID } from "node:crypto"
import {
  getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  type AuthenticatedAccountApiContext,
} from "./account-route-context"
import { runBrowserCookieMutationGuard } from "./api-browser-mutation-guard"
import {
  readIdempotencyKey,
  fingerprintIdempotencyKey,
} from "./unsafe-command-idempotency"
import {
  createManagedOfferApplication,
  MANAGED_OFFER_JSON_LIMITS,
} from "./managed-offer-route"
import { apiV1Success, apiV1Error } from "@/lib/contracts/api-v1-response"
import {
  API_ERROR_CODES,
  type ApiErrorCode,
} from "@/lib/contracts/api-error-codes"
import { createCheckoutRequestSchema } from "@/lib/contracts/services/managed-checkout-v2"
import { ManagedServiceCheckoutRepository } from "@/lib/db/repositories/managed-service-checkout.repository"
import { resolveCheckoutTestPolicy } from "@/lib/services/checkout/checkout-test-policy-seam"
import { resolveProductionCheckoutPolicy } from "@/lib/domain/services/checkout/policy"
import { consumeConversationCommandLimit } from "@/lib/security/conversation-command-rate-limit"
import { MongoRateLimitAdapter } from "@/lib/security/rate-limit/mongo-adapter"
import {
  principalRateKey,
  networkRateKey,
} from "@/lib/security/rate-limit/types"
import { deriveClientNetwork } from "@/lib/security/request-origin"
import {
  prepareManagedCheckout,
  createManagedCheckout,
  readServiceCheckout,
  cancelServiceCheckout,
  type ManagedCheckoutDependencies,
} from "@/lib/services/checkout/managed-checkout-application"
import type {
  ManagedOfferResult,
  ManagedOfferFailureCode,
} from "@/lib/services/offers/managed-offer-application"

export async function createManagedCheckoutApplication(
  auth: AuthenticatedAccountApiContext
): Promise<ManagedCheckoutDependencies> {
  const legacy = await createManagedOfferApplication(auth)
  return {
    client: legacy.client,
    checkouts: new ManagedServiceCheckoutRepository({
      db: legacy.client.db(auth.config.mongodb.dbName),
    }),
    authority: legacy.authority,
    legacy,
    environment: legacy.environment,
    now: legacy.now,
    ownedTestPolicy: resolveCheckoutTestPolicy(legacy.client) !== null,
    policy: () =>
      resolveCheckoutTestPolicy(legacy.client) ??
      resolveProductionCheckoutPolicy(),
  }
}
function context(auth: AuthenticatedAccountApiContext) {
  return { ...auth.repositoryContext, sessionRef: auth.webSession.sessionId }
}
function response<T>(
  requestId: string,
  result: ManagedOfferResult<T>,
  status = 200
) {
  let out: Response
  if (result.ok) out = apiV1Success(requestId, result.value, status)
  else {
    const mappings: Record<
      ManagedOfferFailureCode,
      readonly [ApiErrorCode, number]
    > = {
      AUTHORIZATION_DENIED: [API_ERROR_CODES.AUTHORIZATION_DENIED, 403],
      RESOURCE_NOT_FOUND: [API_ERROR_CODES.RESOURCE_NOT_FOUND, 404],
      VALIDATION_FAILED: [API_ERROR_CODES.VALIDATION_FAILED, 400],
      VERSION_CONFLICT: [API_ERROR_CODES.VERSION_CONFLICT, 409],
      IDEMPOTENCY_CONFLICT: [
        API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
        409,
      ],
      RESOURCE_STATE_INVALID: [API_ERROR_CODES.RESOURCE_STATE_INVALID, 409],
      POLICY_UNAVAILABLE: [API_ERROR_CODES.FEATURE_UNAVAILABLE, 503],
      COMMERCE_UNAVAILABLE: [API_ERROR_CODES.FEATURE_UNAVAILABLE, 503],
      FULFILLMENT_UNAVAILABLE: [API_ERROR_CODES.FEATURE_UNAVAILABLE, 503],
      CONTACT_POLICY_BLOCKED: [API_ERROR_CODES.CONTACT_POLICY_BLOCKED, 403],
      WRITE_OUTCOME_UNCERTAIN: [API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN, 503],
      DEPENDENCY_UNAVAILABLE: [API_ERROR_CODES.DEPENDENCY_UNAVAILABLE, 503],
    }
    const [code, httpStatus] = mappings[result.code]
    out = apiV1Error(
      requestId,
      code,
      result.code === "RESOURCE_NOT_FOUND"
        ? "Resource not found."
        : "Checkout action unavailable. Review the selection or retry the same request.",
      httpStatus
    )
  }
  out.headers.set("Cache-Control", "private, no-store")
  return out
}
export async function handleCheckoutMutation(
  request: Request,
  id: string | null = null
) {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: `managed.service.checkout.${id ? "cancel" : "create"}`,
    jsonLimits: MANAGED_OFFER_JSON_LIMITS,
    rateLimitTargetKey: "managed-service-commerce",
  })
  if (!guarded.ok) return guarded.response
  const auth = guarded.auth,
    requestId = auth.repositoryContext.requestId
  const key = readIdempotencyKey(request.headers)
  if (!key.ok)
    return apiV1Error(
      requestId,
      key.reason === "missing"
        ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
        : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
      "A valid Idempotency-Key is required.",
      400
    )
  const selection = id
    ? null
    : createCheckoutRequestSchema.safeParse(guarded.body)
  if (selection && !selection.success)
    return response(requestId, { ok: false, code: "VALIDATION_FAILED" })
  const target =
    id ?? (selection?.success ? selection.data.serviceId : "checkout")
  const limit = await consumeConversationCommandLimit(auth.config, {
    userId: auth.principal.userId,
    networkDigest: guarded.metadata.networkDigest,
    conversationId: target,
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
  try {
    const deps = await createManagedCheckoutApplication(auth),
      ctx = context(auth),
      fingerprint = fingerprintIdempotencyKey(key.key, auth.config)
    return id
      ? response(
          requestId,
          await cancelServiceCheckout(ctx, id, guarded.body, fingerprint, deps)
        )
      : response(
          requestId,
          await createManagedCheckout(ctx, guarded.body, fingerprint, deps),
          201
        )
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
}
export async function handleCheckoutRead(
  request: Request,
  kind: "selection" | "checkout",
  id: string
) {
  let auth
  try {
    auth = await getAuthenticatedAccountApiContext()
  } catch {
    return accountApiDependencyUnavailableResponse(randomUUID())
  }
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const requestId = auth.repositoryContext.requestId,
    query = new URL(request.url).searchParams
  const valid =
    kind === "selection"
      ? [...query.keys()].every((k) =>
          ["sourceToken", "packageId", "extraKey"].includes(k)
        ) &&
        query.getAll("sourceToken").length === 1 &&
        query.getAll("packageId").length === 1 &&
        query.getAll("extraKey").length <= 20
      : [...query.keys()].every((k) => k === "representation") &&
        query.getAll("representation").length <= 1 &&
        (!query.has("representation") || query.get("representation") === "2")
  if (!valid || request.url.length > 8000)
    return response(requestId, { ok: false, code: "VALIDATION_FAILED" })
  try {
    const deps = await createManagedCheckoutApplication(auth),
      ctx = context(auth)
    const keyMaterial = auth.config.requestSecurity.rateLimitKeyMaterial
    const limit = await new MongoRateLimitAdapter(
      deps.client.db(auth.config.mongodb.dbName),
      [
        {
          policyId: "RL-MANAGED-CHECKOUT-READ",
          version: "v1",
          dimension: "principal_action",
          windowMs: 60000,
          limit: 120,
        },
      ],
      keyMaterial
    ).checkAndConsume({
      action: "managed.service.checkout.read",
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
    if (limit.outcome !== "allowed") {
      const out = apiV1Error(
        requestId,
        limit.outcome === "limited"
          ? API_ERROR_CODES.RATE_LIMITED
          : API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
        "Please retry later.",
        limit.outcome === "limited" ? 429 : 503
      )
      out.headers.set("Cache-Control", "private, no-store")
      return out
    }
    if (kind === "selection")
      return response(
        requestId,
        await prepareManagedCheckout(
          ctx,
          {
            serviceId: id,
            sourceToken: query.get("sourceToken"),
            packageId: query.get("packageId"),
            extraKeys: query.getAll("extraKey"),
          },
          deps
        )
      )
    return response(
      requestId,
      await readServiceCheckout(
        ctx,
        id,
        deps,
        query.get("representation") === "2" ? 2 : 1
      )
    )
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
}
