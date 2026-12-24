import "server-only"
import { ManagedServiceOfferRepository } from "@/lib/db/repositories/managed-service-offer.repository"

import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import {
  accountApiDependencyUnavailableResponse,
  accountApiInternalErrorResponse,
} from "@/lib/api/v1/account-route-context"
import { runBrowserCookieMutationGuard } from "@/lib/api/v1/api-browser-mutation-guard"
import { consumeConversationCommandLimit } from "@/lib/security/conversation-command-rate-limit"
import {
  fingerprintIdempotencyKey,
  readIdempotencyKey,
} from "@/lib/api/v1/unsafe-command-idempotency"
import type { StrictJsonLimits } from "@/lib/api/v1/strict-json-object"
import { API_ERROR_CODES } from "@/lib/contracts/api-error-codes"
import type { ApiErrorCode } from "@/lib/contracts/api-error-codes"
import {
  apiV1Error,
  apiV1PageSuccess,
  apiV1Success,
} from "@/lib/contracts/api-v1-response"
import {
  conversationCreateRequestSchema,
  conversationIdSchema,
  messageCreateRequestSchema,
  readReceiptCommandSchema,
  CONVERSATION_LIST_DEFAULT_LIMIT,
  CONVERSATION_LIST_MAX_LIMIT,
  MESSAGE_LIST_DEFAULT_LIMIT,
  MESSAGE_LIST_MAX_LIMIT,
} from "@/lib/contracts/conversations/conversation-v1"
import { connectMongo } from "@/lib/db/client"
import { createUploadRepository } from "@/lib/db/repositories/upload.repository"
import { resolveMessageAttachmentCommandSeam } from "@/lib/uploads/message-attachment-command-seam"
import { loadMessageAttachmentUploadRuntime } from "@/lib/uploads/message-attachment-authority"
import { ConversationAuditRepository } from "@/lib/db/repositories/conversation-audit.repository"
import { ConversationRealtimeOutboxRepository } from "@/lib/db/repositories/conversation-realtime-outbox.repository"
import { CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION } from "@/lib/domain/conversations/realtime-delivery-policy"
import { ConversationCommandIdempotencyRepository } from "@/lib/db/repositories/conversation-command-idempotency.repository"
import { ConversationParticipantRepository } from "@/lib/db/repositories/conversation-participant.repository"
import { ConversationRepository } from "@/lib/db/repositories/conversation.repository"
import { MessageRepository } from "@/lib/db/repositories/message.repository"
import { ProfileRepository } from "@/lib/db/repositories/profile.repository"
import { PublicServiceRepository } from "@/lib/db/repositories/public-service.repository"
import { CHAT_START_POLICIES } from "@/lib/security/rate-limit/policies"
import {
  START_SERVICE_INQUIRY_OPERATION,
  SEND_MESSAGE_OPERATION,
  READ_RECEIPT_OPERATION,
  type ConversationApplicationDeps,
  type ConversationFailureCode,
  startServiceInquiry,
  listConversations,
  getConversationDetail,
  listMessages,
  sendMessage,
  advanceReadReceipt,
} from "@/lib/services/conversations/conversation-application"

export const CONVERSATION_CREATE_JSON_LIMITS: StrictJsonLimits = Object.freeze({
  maxBytes: 16 * 1024,
  maxDepth: 4,
  maxNodes: 32,
  maxKeysPerObject: 8,
  maxArrayLength: 0,
  maxStringLength: 8_000,
  maxNumericTokenLength: 16,
})

export const MESSAGE_CREATE_JSON_LIMITS: StrictJsonLimits = Object.freeze({
  maxBytes: 16 * 1024,
  maxDepth: 4,
  maxNodes: 32,
  maxKeysPerObject: 8,
  maxArrayLength: 5,
  maxStringLength: 8_000,
  maxNumericTokenLength: 16,
})

function failureResponse(
  requestId: string,
  code: ConversationFailureCode,
  status = 400
): Response {
  const map: Partial<
    Record<
      ConversationFailureCode,
      { code: ApiErrorCode; status: number; message: string }
    >
  > = {
    AUTHORIZATION_DENIED: {
      code: API_ERROR_CODES.AUTHORIZATION_DENIED,
      message: "Authorization denied.",
      status: 403,
    },
    RESOURCE_NOT_FOUND: {
      code: API_ERROR_CODES.RESOURCE_NOT_FOUND,
      message: "Resource not found.",
      status: 404,
    },
    VERSION_CONFLICT: {
      code: API_ERROR_CODES.VERSION_CONFLICT,
      message: "Version conflict.",
      status: 409,
    },
    IDEMPOTENCY_CONFLICT: {
      code: API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST,
      message: "Idempotency key reused with different request.",
      status: 409,
    },
    IDEMPOTENCY_OPERATION_IN_PROGRESS: {
      code: API_ERROR_CODES.IDEMPOTENCY_OPERATION_IN_PROGRESS,
      message: "Idempotent operation in progress.",
      status: 409,
    },
    CONTACT_POLICY_BLOCKED: {
      code: API_ERROR_CODES.CONTACT_POLICY_BLOCKED,
      message: "Contact policy blocked.",
      status: 403,
    },
    MESSAGE_REJECTED: {
      code: API_ERROR_CODES.MESSAGE_REJECTED,
      message: "Message rejected.",
      status: 422,
    },
    LINK_SCHEME_BLOCKED: {
      code: API_ERROR_CODES.CONTENT_REJECTED,
      message: "Content rejected.",
      status: 422,
    },
    CONVERSATION_UNAVAILABLE: {
      code: API_ERROR_CODES.CONVERSATION_UNAVAILABLE,
      message: "Conversation unavailable.",
      status: 409,
    },
    FEATURE_UNAVAILABLE: {
      code: API_ERROR_CODES.FEATURE_UNAVAILABLE,
      message: "Feature unavailable.",
      status: 503,
    },
    CURSOR_INVALID: {
      code: API_ERROR_CODES.CURSOR_INVALID,
      message: "Cursor invalid.",
      status: 400,
    },
    WRITE_OUTCOME_UNCERTAIN: {
      code: API_ERROR_CODES.WRITE_OUTCOME_UNCERTAIN,
      message: "Write outcome uncertain.",
      status: 503,
    },
    DEPENDENCY_UNAVAILABLE: {
      code: API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      message: "Dependency unavailable.",
      status: 503,
    },
    INTERNAL_ERROR: {
      code: API_ERROR_CODES.INTERNAL_ERROR,
      message: "Internal error.",
      status: 500,
    },
    VALIDATION_FAILED: {
      code: API_ERROR_CODES.VALIDATION_FAILED,
      message: "Validation failed.",
      status: 400,
    },
    RESOURCE_STATE_INVALID: {
      code: API_ERROR_CODES.RESOURCE_STATE_INVALID,
      message: "Resource state invalid.",
      status: 409,
    },
  }
  const resolved = map[code] ?? {
    code: API_ERROR_CODES.REQUEST_INVALID,
    message: "Request invalid.",
    status,
  }
  return apiV1Error(requestId, resolved.code, resolved.message, resolved.status)
}

function parseLimit(
  value: string | null,
  defaultLimit: number,
  maxLimit: number
): number | null {
  if (value === null) return defaultLimit
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxLimit) {
    return null
  }
  return parsed
}

function hasOnlySingleQueryValues(
  url: URL,
  allowed: readonly string[]
): boolean {
  const allowedSet = new Set(allowed)
  for (const key of url.searchParams.keys()) {
    if (!allowedSet.has(key) || url.searchParams.getAll(key).length !== 1) {
      return false
    }
  }
  return true
}

export async function handleCreateConversation(
  request: Request
): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: START_SERVICE_INQUIRY_OPERATION,
    jsonLimits: CONVERSATION_CREATE_JSON_LIMITS,
    additionalRateLimitPolicies: CHAT_START_POLICIES,
    rateLimitTargetKey: "service-inquiry",
  })
  if (!guarded.ok) return guarded.response
  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const idempotency = readIdempotencyKey(request.headers)
  if (!idempotency.ok) {
    return apiV1Error(
      requestId,
      idempotency.reason === "missing"
        ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
        : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
      idempotency.reason === "missing"
        ? "Idempotency-Key header is required."
        : "Idempotency-Key header is invalid.",
      400
    )
  }
  const parsed = conversationCreateRequestSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  let app
  try {
    app = await createConversationApplication(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
  const keyFingerprint = fingerprintIdempotencyKey(idempotency.key, auth.config)
  let result
  try {
    result = await startServiceInquiry(
      auth.repositoryContext,
      parsed.data,
      keyFingerprint,
      app
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) return failureResponse(requestId, result.code)
  return apiV1Success(requestId, result.value, result.statusCode ?? 201)
}

export async function handleListConversations(
  auth: AuthenticatedAccountApiContext,
  url: URL
): Promise<Response> {
  const requestId = auth.repositoryContext.requestId
  if (!hasOnlySingleQueryValues(url, ["cursor", "limit"])) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  const limit = parseLimit(
    url.searchParams.get("limit"),
    CONVERSATION_LIST_DEFAULT_LIMIT,
    CONVERSATION_LIST_MAX_LIMIT
  )
  if (limit === null) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  let app
  try {
    app = await createConversationApplication(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
  let result
  try {
    result = await listConversations(
      auth.repositoryContext,
      {
        cursor: url.searchParams.get("cursor"),
        limit,
      },
      app
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) return failureResponse(requestId, result.code)
  const page = result.value as typeof result.value & {
    nextCursor: string | null
    hasMore: boolean
  }
  return apiV1PageSuccess(requestId, page.items, {
    nextCursor: page.nextCursor,
    hasMore: page.hasMore,
  })
}

export async function handleConversationDetail(
  auth: AuthenticatedAccountApiContext,
  conversationId: string
): Promise<Response> {
  const requestId = auth.repositoryContext.requestId
  const parsedConversationId = conversationIdSchema.safeParse(conversationId)
  if (!parsedConversationId.success) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  let app
  try {
    app = await createConversationApplication(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
  let result
  try {
    result = await getConversationDetail(
      auth.repositoryContext,
      parsedConversationId.data,
      app
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) return failureResponse(requestId, result.code)
  return apiV1Success(requestId, result.value)
}

export async function handleListMessages(
  auth: AuthenticatedAccountApiContext,
  url: URL
): Promise<Response> {
  const requestId = auth.repositoryContext.requestId
  if (!hasOnlySingleQueryValues(url, ["conversationId", "cursor", "limit"])) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  const conversationId = conversationIdSchema.safeParse(
    url.searchParams.get("conversationId")
  )
  if (!conversationId.success) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  const limit = parseLimit(
    url.searchParams.get("limit"),
    MESSAGE_LIST_DEFAULT_LIMIT,
    MESSAGE_LIST_MAX_LIMIT
  )
  if (limit === null) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  let app
  try {
    app = await createConversationApplication(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
  let result
  try {
    result = await listMessages(
      auth.repositoryContext,
      {
        conversationId: conversationId.data,
        cursor: url.searchParams.get("cursor"),
        limit,
      },
      app
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) return failureResponse(requestId, result.code)
  return apiV1PageSuccess(requestId, result.value.items, {
    nextCursor: result.value.nextCursor,
    hasMore: result.value.hasMore,
  })
}

export async function handleSendMessage(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: SEND_MESSAGE_OPERATION,
    jsonLimits: MESSAGE_CREATE_JSON_LIMITS,
    rateLimitTargetKey: "messages",
  })
  if (!guarded.ok) return guarded.response
  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const idempotency = readIdempotencyKey(request.headers)
  if (!idempotency.ok) {
    return apiV1Error(
      requestId,
      idempotency.reason === "missing"
        ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
        : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
      idempotency.reason === "missing"
        ? "Idempotency-Key header is required."
        : "Idempotency-Key header is invalid.",
      400
    )
  }
  const parsed = messageCreateRequestSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  const limit = await consumeConversationCommandLimit(auth.config, {
    userId: auth.principal.userId.toString(),
    networkDigest: guarded.metadata.networkDigest,
    conversationId: parsed.data.conversationId,
    operation: SEND_MESSAGE_OPERATION,
    kind: "send",
  })
  if (limit.outcome !== "allowed")
    return apiV1Error(
      requestId,
      limit.outcome === "limited"
        ? API_ERROR_CODES.RATE_LIMITED
        : API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      "Messaging is temporarily unavailable.",
      limit.outcome === "limited" ? 429 : 503
    )
  let app
  try {
    app = await createConversationApplication(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
  const keyFingerprint = fingerprintIdempotencyKey(idempotency.key, auth.config)
  let result
  try {
    result = await sendMessage(
      auth.repositoryContext,
      parsed.data,
      keyFingerprint,
      app
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) return failureResponse(requestId, result.code)
  return apiV1Success(requestId, result.value, result.statusCode ?? 201)
}

export async function handleReadReceipt(request: Request): Promise<Response> {
  const guarded = await runBrowserCookieMutationGuard(request, {
    actionId: READ_RECEIPT_OPERATION,
    jsonLimits: MESSAGE_CREATE_JSON_LIMITS,
    rateLimitTargetKey: "message-read-receipt",
  })
  if (!guarded.ok) return guarded.response
  const auth = guarded.auth
  const requestId = auth.repositoryContext.requestId
  const idempotency = readIdempotencyKey(request.headers)
  if (!idempotency.ok) {
    return apiV1Error(
      requestId,
      idempotency.reason === "missing"
        ? API_ERROR_CODES.IDEMPOTENCY_KEY_REQUIRED
        : API_ERROR_CODES.IDEMPOTENCY_KEY_INVALID,
      idempotency.reason === "missing"
        ? "Idempotency-Key header is required."
        : "Idempotency-Key header is invalid.",
      400
    )
  }
  const parsed = readReceiptCommandSchema.safeParse(guarded.body)
  if (!parsed.success) {
    return apiV1Error(
      requestId,
      API_ERROR_CODES.VALIDATION_FAILED,
      "Request validation failed.",
      400
    )
  }
  const limit = await consumeConversationCommandLimit(auth.config, {
    userId: auth.principal.userId.toString(),
    networkDigest: guarded.metadata.networkDigest,
    conversationId: parsed.data.conversationId,
    operation: READ_RECEIPT_OPERATION,
    kind: "read",
  })
  if (limit.outcome !== "allowed")
    return apiV1Error(
      requestId,
      limit.outcome === "limited"
        ? API_ERROR_CODES.RATE_LIMITED
        : API_ERROR_CODES.DEPENDENCY_UNAVAILABLE,
      "Messaging is temporarily unavailable.",
      limit.outcome === "limited" ? 429 : 503
    )
  let app
  try {
    app = await createConversationApplication(auth)
  } catch {
    return accountApiDependencyUnavailableResponse(requestId)
  }
  const keyFingerprint = fingerprintIdempotencyKey(idempotency.key, auth.config)
  let result
  try {
    result = await advanceReadReceipt(
      auth.repositoryContext,
      parsed.data,
      keyFingerprint,
      app
    )
  } catch {
    return accountApiInternalErrorResponse(requestId)
  }
  if (!result.ok) return failureResponse(requestId, result.code)
  return apiV1Success(requestId, result.value)
}

export async function createConversationApplication(
  auth: Pick<AuthenticatedAccountApiContext, "config">
): Promise<ConversationApplicationDeps> {
  const client = await connectMongo()
  const db = client.db(auth.config.mongodb.dbName)
  return Object.freeze({
    client,
    managedOffers: new ManagedServiceOfferRepository({ db }),
    conversations: new ConversationRepository({ db }),
    participants: new ConversationParticipantRepository({ db }),
    messages: new MessageRepository({ db }),
    audit: new ConversationAuditRepository({ db }),
    outbox: new ConversationRealtimeOutboxRepository({
      db,
      retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
    }),
    idempotency: new ConversationCommandIdempotencyRepository({ db }),
    publicServices: new PublicServiceRepository({ db }),
    profiles: new ProfileRepository({ db }),
    uploads: resolveMessageAttachmentCommandSeam(client)
      ? (
          await loadMessageAttachmentUploadRuntime(auth, {
            client,
            db,
            testOnlyEnabled: true,
            transferStore: new Map(),
          })
        ).uploads
      : createUploadRepository({ db }),
    environment:
      auth.config.runtime.appEnv === "production"
        ? ("production" as const)
        : process.env.NODE_ENV === "test"
          ? ("test" as const)
          : ("development" as const),
  })
}
