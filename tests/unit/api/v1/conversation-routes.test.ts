import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  accountFailureResponse: vi.fn(),
  dependencyResponse: vi.fn(),
  internalResponse: vi.fn(),
  getAuthenticatedContext: vi.fn(),
  guard: vi.fn(),
  connectMongo: vi.fn(),
  db: vi.fn(),
  start: vi.fn(),
  listConversations: vi.fn(),
  detail: vi.fn(),
  listMessages: vi.fn(),
  send: vi.fn(),
  read: vi.fn(),
  limit: vi.fn(),
}))

vi.mock("@/lib/api/v1/account-route-context", () => ({
  accountApiContextFailureResponse: mocks.accountFailureResponse,
  accountApiDependencyUnavailableResponse: mocks.dependencyResponse,
  accountApiInternalErrorResponse: mocks.internalResponse,
  getAuthenticatedAccountApiContext: mocks.getAuthenticatedContext,
}))

vi.mock("@/lib/api/v1/api-browser-mutation-guard", () => ({
  runBrowserCookieMutationGuard: mocks.guard,
}))

vi.mock("@/lib/db/client", () => ({ connectMongo: mocks.connectMongo }))
vi.mock("@/lib/security/conversation-command-rate-limit", () => ({
  consumeConversationCommandLimit: mocks.limit,
}))

vi.mock("@/lib/services/conversations/conversation-application", () => ({
  START_SERVICE_INQUIRY_OPERATION: "conversation.service_inquiry.start",
  SEND_MESSAGE_OPERATION: "conversation.message.send",
  READ_RECEIPT_OPERATION: "conversation.message.read",
  startServiceInquiry: mocks.start,
  listConversations: mocks.listConversations,
  getConversationDetail: mocks.detail,
  listMessages: mocks.listMessages,
  sendMessage: mocks.send,
  advanceReadReceipt: mocks.read,
}))

import { GET as detailGet } from "@/app/api/v1/conversations/[conversationId]/route"
import {
  GET as conversationsGet,
  POST as conversationsPost,
} from "@/app/api/v1/conversations/route"
import {
  GET as messagesGet,
  POST as messagesPost,
} from "@/app/api/v1/messages/route"
import { POST as readPost } from "@/app/api/v1/messages/read/route"
import {
  conversationCreateRequestSchema,
  messageCreateRequestSchema,
  readReceiptCommandSchema,
} from "@/lib/contracts/conversations/conversation-v1"
import { parseInternalUserId } from "@/lib/db/object-id"
import { CHAT_START_POLICIES } from "@/lib/security/rate-limit/policies"

const USER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000111")
const SERVICE_ID = "20000000-0000-4000-8000-000000000111"
const CONVERSATION_ID = "30000000-0000-4000-8000-000000000111"
const MESSAGE_ID = "40000000-0000-4000-8000-000000000111"
const REQUEST_ID = "p5c1a-route-request"
const IDEMPOTENCY_KEY = "p5c1a-route-idempotency-key-0001"
const CLIENT_EVENT_ID = "p5c1a-client-event-00000001"
const NOW = "2026-09-10T10:00:00.000Z"

function apiError(status: number, code: string, requestId = REQUEST_ID) {
  return Response.json(
    { error: { code, message: "Safe error.", requestId } },
    { status, headers: { "Cache-Control": "no-store" } }
  )
}

function authenticatedContext() {
  return {
    ok: true as const,
    config: {
      runtime: { appEnv: "test" as const },
      mongodb: { dbName: "jnbk-test" },
      idempotency: { fingerprintKey: "p5c1a-route-fingerprint-secret" },
    },
    repositoryContext: {
      requestId: REQUEST_ID,
      correlationId: "p5c1a-route-correlation",
      actorUserId: USER_ID,
      securityVersion: 1,
    },
    principal: {
      userId: USER_ID,
      accountState: "enabled" as const,
    },
  }
}

function guardSuccess(body: unknown) {
  return Object.freeze({
    ok: true as const,
    requestId: REQUEST_ID,
    auth: authenticatedContext(),
    body,
    rateLimit: Object.freeze({ outcome: "allowed" as const }),
    metadata: Object.freeze({
      targetOrigin: "http://localhost:3000",
      networkDigest: "server-network-digest",
      actionId: "conversation",
    }),
  })
}

function mutationRequest(path: string, body: unknown, withKey = true) {
  return new Request(`http://localhost:3000${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(withKey ? { "Idempotency-Key": IDEMPOTENCY_KEY } : {}),
    },
    body: JSON.stringify(body),
  })
}

const conversationDetail = Object.freeze({
  conversationId: CONVERSATION_ID,
  context: Object.freeze({
    type: "service" as const,
    serviceId: SERVICE_ID,
    publicationId: "50000000-0000-4000-8000-000000000111",
    publicationRevision: 1,
    title: "Published service",
  }),
  counterpart: Object.freeze({
    publicHandle: "studio",
    displayName: "Studio",
    avatarUrl: null,
    role: "provider" as const,
  }),
  participants: Object.freeze([
    Object.freeze({
      role: "requester" as const,
      displayName: "Client",
      avatarUrl: null,
      status: "active" as const,
    }),
    Object.freeze({
      role: "provider" as const,
      displayName: "Studio",
      avatarUrl: null,
      status: "active" as const,
    }),
  ]),
  lastMessagePreview: "New message",
  unreadCount: 0,
  state: "active" as const,
  updatedAt: NOW,
  version: 2,
  policyVersion: "private-inquiry-contact-policy-v1",
})

beforeEach(() => {
  vi.resetAllMocks()
  mocks.limit.mockResolvedValue({ outcome: "allowed" })
  mocks.accountFailureResponse.mockImplementation((failure) =>
    apiError(failure.status, failure.code, failure.requestId)
  )
  mocks.dependencyResponse.mockImplementation((requestId) =>
    apiError(503, "DEPENDENCY_UNAVAILABLE", requestId)
  )
  mocks.internalResponse.mockImplementation((requestId) =>
    apiError(500, "INTERNAL_ERROR", requestId)
  )
  mocks.getAuthenticatedContext.mockResolvedValue(authenticatedContext())
  mocks.db.mockReturnValue(Object.freeze({ marker: "db" }))
  mocks.connectMongo.mockResolvedValue(Object.freeze({ db: mocks.db }))
  mocks.start.mockResolvedValue({
    ok: true,
    value: conversationDetail,
    statusCode: 201,
  })
  mocks.listConversations.mockResolvedValue({
    ok: true,
    value: { items: [conversationDetail], nextCursor: null, hasMore: false },
  })
  mocks.detail.mockResolvedValue({ ok: true, value: conversationDetail })
  mocks.listMessages.mockResolvedValue({
    ok: true,
    value: { items: [], nextCursor: null, hasMore: false },
  })
  mocks.send.mockResolvedValue({
    ok: true,
    value: {
      clientEventId: CLIENT_EVENT_ID,
      messageId: MESSAGE_ID,
      conversationId: CONVERSATION_ID,
      eventId: MESSAGE_ID,
      committedAt: NOW,
      version: 3,
      replayed: false,
    },
    statusCode: 201,
  })
  mocks.read.mockResolvedValue({
    ok: true,
    value: {
      clientEventId: CLIENT_EVENT_ID,
      conversationId: CONVERSATION_ID,
      throughMessageId: MESSAGE_ID,
      throughSequence: 2,
      unreadCount: 0,
      version: 3,
      replayed: false,
    },
  })
})

describe("P5C1A mutation route boundaries", () => {
  it("creates from guarded strict input and server-derived identity", async () => {
    const body = {
      context: { type: "service", id: SERVICE_ID },
      initialMessage: "Project scope",
      clientEventId: CLIENT_EVENT_ID,
    }
    mocks.guard.mockResolvedValueOnce(guardSuccess(body))
    const request = mutationRequest("/api/v1/conversations", body)

    const response = await conversationsPost(request)
    const payload = await response.json()

    expect(response.status).toBe(201)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(payload.data).toEqual(conversationDetail)
    expect(request.bodyUsed).toBe(false)
    expect(mocks.guard).toHaveBeenCalledWith(request, {
      actionId: "conversation.service_inquiry.start",
      jsonLimits: expect.objectContaining({ maxBytes: 16 * 1024 }),
      additionalRateLimitPolicies: CHAT_START_POLICIES,
      rateLimitTargetKey: "service-inquiry",
    })
    expect(mocks.start).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: USER_ID }),
      body,
      expect.any(String),
      expect.any(Object)
    )
    expect(JSON.stringify(payload)).not.toMatch(
      /actorUserId|ownerUserId|providerProfileId|auth0|capability|beneficiary/i
    )
  })

  it.each([
    ["cross-site", 403, "ORIGIN_DENIED"],
    ["csrf", 403, "ORIGIN_DENIED"],
    ["strict JSON", 400, "REQUEST_INVALID"],
    ["rate limit", 429, "RATE_LIMITED"],
    ["limiter dependency", 503, "DEPENDENCY_UNAVAILABLE"],
  ])(
    "passes through %s denial before persistence",
    async (_name, status, code) => {
      mocks.guard.mockResolvedValueOnce({
        ok: false,
        response: apiError(status, code),
      })

      const response = await conversationsPost(
        mutationRequest("/api/v1/conversations", {})
      )

      expect(response.status).toBe(status)
      expect(mocks.connectMongo).not.toHaveBeenCalled()
      expect(mocks.start).not.toHaveBeenCalled()
    }
  )

  it("requires idempotency without echoing its value", async () => {
    mocks.guard.mockResolvedValueOnce(guardSuccess({}))
    const response = await conversationsPost(
      mutationRequest("/api/v1/conversations", {}, false)
    )
    const text = await response.text()

    expect(response.status).toBe(400)
    expect(text).toContain("IDEMPOTENCY_KEY_REQUIRED")
    expect(text).not.toContain(IDEMPOTENCY_KEY)
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("sends and reads through the guarded CHAT policies", async () => {
    const messageBody = {
      conversationId: CONVERSATION_ID,
      clientEventId: CLIENT_EVENT_ID,
      expectedConversationVersion: 2,
      body: "Safe text",
    }
    const readBody = {
      conversationId: CONVERSATION_ID,
      throughMessageId: MESSAGE_ID,
      clientEventId: CLIENT_EVENT_ID,
    }
    mocks.guard
      .mockResolvedValueOnce(guardSuccess(messageBody))
      .mockResolvedValueOnce(guardSuccess(readBody))

    const sendResponse = await messagesPost(
      mutationRequest("/api/v1/messages", messageBody)
    )
    const readResponse = await readPost(
      mutationRequest("/api/v1/messages/read", readBody)
    )

    expect(sendResponse.status).toBe(201)
    expect(readResponse.status).toBe(200)
    expect(sendResponse.headers.get("Cache-Control")).toBe("no-store")
    expect(readResponse.headers.get("Cache-Control")).toBe("no-store")
    expect(mocks.guard).toHaveBeenNthCalledWith(1, expect.any(Request), {
      actionId: "conversation.message.send",
      jsonLimits: expect.objectContaining({ maxBytes: 16 * 1024 }),
      rateLimitTargetKey: "messages",
    })
    expect(mocks.guard).toHaveBeenNthCalledWith(2, expect.any(Request), {
      actionId: "conversation.message.read",
      jsonLimits: expect.objectContaining({ maxBytes: 16 * 1024 }),
      rateLimitTargetKey: "message-read-receipt",
    })
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: USER_ID }),
      messageBody,
      expect.any(String),
      expect.any(Object)
    )
    expect(mocks.read).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: USER_ID }),
      readBody,
      expect.any(String),
      expect.any(Object)
    )
    expect(mocks.limit).toHaveBeenCalledWith(expect.any(Object), {
      userId: USER_ID,
      networkDigest: "server-network-digest",
      conversationId: CONVERSATION_ID,
      operation: "conversation.message.send",
      kind: "send",
    })
    expect(mocks.limit).toHaveBeenCalledWith(expect.any(Object), {
      userId: USER_ID,
      networkDigest: "server-network-digest",
      conversationId: CONVERSATION_ID,
      operation: "conversation.message.read",
      kind: "read",
    })
  })

  it("sanitizes thrown dependency details", async () => {
    const body = {
      context: { type: "service", id: SERVICE_ID },
      clientEventId: CLIENT_EVENT_ID,
    }
    mocks.guard.mockResolvedValueOnce(guardSuccess(body))
    mocks.start.mockRejectedValueOnce(
      new Error("mongodb://atlas-private.internal/secret")
    )

    const response = await conversationsPost(
      mutationRequest("/api/v1/conversations", body)
    )
    const text = await response.text()

    expect(response.status).toBe(500)
    expect(text).not.toMatch(/atlas-private|mongodb|secret/i)
  })
})

describe("P5C1A read route boundaries", () => {
  it("authenticates reads and emits no-store DTO pages", async () => {
    const conversations = await conversationsGet(
      new Request("http://localhost:3000/api/v1/conversations?limit=20")
    )
    const messages = await messagesGet(
      new Request(
        `http://localhost:3000/api/v1/messages?conversationId=${CONVERSATION_ID}&limit=20`
      )
    )

    expect(conversations.status).toBe(200)
    expect(messages.status).toBe(200)
    expect(conversations.headers.get("Cache-Control")).toBe("no-store")
    expect(messages.headers.get("Cache-Control")).toBe("no-store")
    expect(mocks.getAuthenticatedContext).toHaveBeenCalledTimes(2)
    expect(mocks.guard).not.toHaveBeenCalled()
    expect(mocks.listMessages).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: USER_ID }),
      { conversationId: CONVERSATION_ID, cursor: null, limit: 20 },
      expect.any(Object)
    )
  })

  it.each([
    ["/api/v1/conversations?unknown=x", conversationsGet],
    ["/api/v1/conversations?limit=1&limit=2", conversationsGet],
    [
      `/api/v1/messages?conversationId=${CONVERSATION_ID}&unknown=x`,
      messagesGet,
    ],
  ])("rejects non-canonical query shape for %s", async (path, handler) => {
    const response = await handler(new Request(`http://localhost:3000${path}`))

    expect(response.status).toBe(400)
    expect(mocks.getAuthenticatedContext).toHaveBeenCalledTimes(1)
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("authenticates before resolving detail params", async () => {
    const then = vi.fn()
    mocks.getAuthenticatedContext.mockResolvedValueOnce({
      ok: false,
      requestId: REQUEST_ID,
      code: "AUTHENTICATION_REQUIRED",
      message: "Authentication required.",
      status: 401,
    })

    const response = await detailGet(
      new Request(
        `http://localhost:3000/api/v1/conversations/${CONVERSATION_ID}`
      ),
      { params: { then } as unknown as Promise<{ conversationId: string }> }
    )

    expect(response.status).toBe(401)
    expect(then).not.toHaveBeenCalled()
    expect(mocks.connectMongo).not.toHaveBeenCalled()
  })

  it("maps foreign and missing conversations to identical safe denial", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-10T15:00:00.000Z"))

    try {
      mocks.detail.mockResolvedValue({
        ok: false,
        code: "AUTHORIZATION_DENIED",
      })
      const responses = await Promise.all(
        [CONVERSATION_ID, "30000000-0000-4000-8000-000000000999"].map((id) =>
          detailGet(
            new Request(`http://localhost:3000/api/v1/conversations/${id}`),
            { params: Promise.resolve({ conversationId: id }) }
          )
        )
      )

      const payloads = await Promise.all(
        responses.map((response) => response.json())
      )
      expect(responses.map((response) => response.status)).toEqual([403, 403])
      expect(payloads).toEqual([payloads[0], payloads[0]])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("P5C1A strict transport-neutral contracts", () => {
  it("rejects client authority and attachment injection", () => {
    const startBase = {
      context: { type: "service", id: SERVICE_ID },
      clientEventId: CLIENT_EVENT_ID,
    }
    for (const forbidden of [
      { participantIds: [USER_ID] },
      { providerId: USER_ID },
      { ownerId: USER_ID },
      { senderId: USER_ID },
      { recipientId: USER_ID },
      { publicationId: MESSAGE_ID },
      { attachmentUploadIds: [MESSAGE_ID] },
    ]) {
      expect(
        conversationCreateRequestSchema.safeParse({
          ...startBase,
          ...forbidden,
        }).success
      ).toBe(false)
    }
    expect(
      messageCreateRequestSchema.safeParse({
        conversationId: CONVERSATION_ID,
        clientEventId: CLIENT_EVENT_ID,
        expectedConversationVersion: 1,
        body: "Text only",
        attachmentUploadIds: [MESSAGE_ID],
      }).success
    ).toBe(true)
    expect(
      messageCreateRequestSchema.safeParse({
        conversationId: CONVERSATION_ID,
        clientEventId: CLIENT_EVENT_ID,
        expectedConversationVersion: 1,
        body: "",
        attachmentUploadIds: [MESSAGE_ID],
      }).success
    ).toBe(true)
    expect(
      messageCreateRequestSchema.safeParse({
        conversationId: CONVERSATION_ID,
        clientEventId: CLIENT_EVENT_ID,
        expectedConversationVersion: 1,
        body: "",
      }).success
    ).toBe(false)
    expect(
      messageCreateRequestSchema.safeParse({
        conversationId: CONVERSATION_ID,
        clientEventId: CLIENT_EVENT_ID,
        expectedConversationVersion: 1,
        body: "Text only",
        senderId: USER_ID,
      }).success
    ).toBe(false)
    expect(
      readReceiptCommandSchema.safeParse({
        conversationId: CONVERSATION_ID,
        throughMessageId: MESSAGE_ID,
        clientEventId: CLIENT_EVENT_ID,
        participantId: USER_ID,
      }).success
    ).toBe(false)
  })
})
