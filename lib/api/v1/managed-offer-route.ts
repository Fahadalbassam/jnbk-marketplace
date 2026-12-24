import "server-only"
import { randomUUID } from "node:crypto"
import {
  getAuthenticatedAccountApiContext,
  accountApiContextFailureResponse,
  accountApiDependencyUnavailableResponse,
  type AuthenticatedAccountApiContext,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import {
  fingerprintIdempotencyKey,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import { createConversationApplication } from "@/lib/api/v1/conversation-route"
import { apiV1Error, apiV1Success } from "@/lib/contracts/api-v1-response"
import {
  API_ERROR_CODES,
  type ApiErrorCode,
} from "@/lib/contracts/api-error-codes"
import {
  offerIdSchema,
  type ManagedOfferAction,
} from "@/lib/contracts/services/managed-offer-v1"
import { ManagedServiceOfferRepository } from "@/lib/db/repositories/managed-service-offer.repository"
import { ManagedServiceAuthorityRepository } from "@/lib/db/repositories/managed-service-authority.repository"
import { resolveProductionManagedOfferPolicy } from "@/lib/domain/services/offers/policy"
import { resolveManagedOfferTestPolicy } from "@/lib/services/offers/managed-offer-test-policy-seam"
import { consumeConversationCommandLimit } from "@/lib/security/conversation-command-rate-limit"
import {
  createManagedOffer,
  commandManagedOffer,
  listManagedOffers,
  readManagedOffer,
  readManagedCheckout,
  cancelManagedCheckout,
  type ManagedOfferDependencies,
  type ManagedOfferFailureCode,
  type ManagedOfferResult,
} from "@/lib/services/offers/managed-offer-application"

export const MANAGED_OFFER_JSON_LIMITS = Object.freeze({
  maxBytes: 128 * 1024,
  maxDepth: 5,
  maxNodes: 256,
  maxKeysPerObject: 20,
  maxArrayLength: 20,
  maxStringLength: 4000,
  maxNumericTokenLength: 16,
})
type Mutation = Readonly<{
  kind: "create" | "cancel" | ManagedOfferAction
  id: string
}>
export async function createManagedOfferApplication(
  auth: AuthenticatedAccountApiContext
): Promise<ManagedOfferDependencies> {
  const conversations = await createConversationApplication(auth)
  const client = conversations.client,
    db = client.db(auth.config.mongodb.dbName)
  const testPolicy = resolveManagedOfferTestPolicy(client)
  const offers = new ManagedServiceOfferRepository({ db })
  return Object.freeze({
    client,
    offers,
    authority: new ManagedServiceAuthorityRepository(db),
    conversations: { ...conversations, managedOffers: offers },
    environment:
      auth.config.runtime.appEnv === "production"
        ? "production"
        : auth.config.runtime.appEnv === "test"
          ? "test"
          : "development",
    policy: () =>
      resolveManagedOfferTestPolicy(client) ??
      resolveProductionManagedOfferPolicy(null),
    ownedTestPolicy: testPolicy !== null,
    now: () => new Date(),
  })
}
function commandContext(auth: AuthenticatedAccountApiContext) {
  return { ...auth.repositoryContext, sessionRef: auth.webSession.sessionId }
}
function response<T>(
  requestId: string,
  result: ManagedOfferResult<T>,
  status = 200
): Response {
  if (result.ok) return apiV1Success(requestId, result.value, status)
  const mappings: Record<
    ManagedOfferFailureCode,
    readonly [ApiErrorCode, number]
  > = {
    AUTHORIZATION_DENIED: [API_ERROR_CODES.AUTHORIZATION_DENIED, 403],
    RESOURCE_NOT_FOUND: [API_ERROR_CODES.RESOURCE_NOT_FOUND, 404],
    VALIDATION_FAILED: [API_ERROR_CODES.VALIDATION_FAILED, 400],
    POLICY_UNAVAILABLE: [API_ERROR_CODES.FEATURE_UNAVAILABLE, 503],
    COMMERCE_UNAVAILABLE: [API_ERROR_CODES.FEATURE_UNAVAILABLE, 503],
    FULFILLMENT_UNAVAILABLE: [API_ERROR_CODES.FEATURE_UNAVAILABLE, 503],
    CONTACT_POLICY_BLOCKED: [API_ERROR_CODES.CONTACT_POLICY_BLOCKED, 403],
    VERSION_CONFLICT: [API_ERROR_CODES.VERSION_CONFLICT, 409],
    RESOURCE_STATE_INVALID: [API_ERROR_CODES.RESOURCE_STATE_INVALID, 409],
    IDEMPOTENCY_CONFLICT: [
      API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
      409,
    ],
    WRITE_OUTCOME_UNCERTAIN: [API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN, 503],
    DEPENDENCY_UNAVAILABLE: [API_ERROR_CODES.DEPENDENCY_UNAVAILABLE, 503],
  }
  const mapped = mappings[result.code]
  return apiV1Error(
    requestId,
    mapped[0],
    result.code === "RESOURCE_NOT_FOUND"
      ? "Resource not found."
      : "The offer action is unavailable. Refresh or retry the same request.",
    mapped[1]
  )
}
export async function handleManagedOfferMutation(
  request: Request,
  mutation: Mutation
): Promise<Response> {
  const operation = `managed.service.${mutation.kind === "cancel" ? "checkout" : "offer"}.${mutation.kind}`
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: operation,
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
  const id = offerIdSchema.safeParse(mutation.id)
  if (!id.success)
    return apiV1Error(
      requestId,
      API_ERROR_CODES.RESOURCE_NOT_FOUND,
      "Resource not found.",
      404
    )
  // This additional command budget always uses Mongo, including TEST. The action
  // is shared across lifecycle commands so endpoint switching cannot multiply it.
  const limit = await consumeConversationCommandLimit(auth.config, {
    userId: auth.principal.userId,
    networkDigest: guarded.metadata.networkDigest,
    conversationId: id.data,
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
    const deps = await createManagedOfferApplication(auth),
      ctx = commandContext(auth),
      fingerprint = fingerprintIdempotencyKey(key.key, auth.config)
    const result =
      mutation.kind === "create"
        ? await createManagedOffer(
            ctx,
            id.data,
            guarded.body,
            fingerprint,
            deps
          )
        : mutation.kind === "cancel"
          ? await cancelManagedCheckout(
              ctx,
              id.data,
              guarded.body,
              fingerprint,
              deps
            )
          : await commandManagedOffer(
              ctx,
              id.data,
              mutation.kind,
              guarded.body,
              fingerprint,
              deps
            )
    return response(requestId, result, mutation.kind === "create" ? 201 : 200)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
}
export async function handleManagedOfferRead(
  request: Request,
  kind: "list" | "offer" | "checkout",
  id: string
): Promise<Response> {
  let auth
  try {
    auth = await getAuthenticatedAccountApiContext()
  } catch {
    return accountApiDependencyUnavailableResponse(randomUUID())
  }
  if (!auth.ok) return accountApiContextFailureResponse(auth)
  const requestId = auth.repositoryContext.requestId
  const query = new URL(request.url).searchParams
  if (
    [...query.keys()].some((key) => kind !== "list" || key !== "cursor") ||
    query.getAll("cursor").length > 1
  )
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Query validation failed.",
      400
    )
  try {
    const deps = await createManagedOfferApplication(auth),
      ctx = commandContext(auth)
    if (kind === "list")
      return response(
        requestId,
        await listManagedOffers(ctx, id, query.get("cursor"), deps)
      )
    if (kind === "offer")
      return response(requestId, await readManagedOffer(ctx, id, deps))
    return response(requestId, await readManagedCheckout(ctx, id, deps))
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
}
