import { getBrowserMutationCsrfHeader } from "@/lib/security/browser-csrf"
import type {
  ConversationDetailV1,
  ConversationSummaryV1,
  MessageAckV1,
  MessageV1,
  ReadReceiptResultV1,
} from "@/lib/contracts/conversations/conversation-v1"

import {
  generateClientEventId,
  generateInboxIdempotencyKey,
} from "@/features/inbox/client-event-id"

export type InboxApiErrorCode =
  | "RATE_LIMITED"
  | "AUTHORIZATION_DENIED"
  | "RESOURCE_NOT_FOUND"
  | "VERSION_CONFLICT"
  | "CONTACT_POLICY_BLOCKED"
  | "MESSAGE_REJECTED"
  | "CONTENT_REJECTED"
  | "CONVERSATION_UNAVAILABLE"
  | "WRITE_OUTCOME_UNCERTAIN"
  | "IDEMPOTENCY_OPERATION_IN_PROGRESS"
  | "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
  | "CURSOR_INVALID"
  | "VALIDATION_FAILED"
  | "DEPENDENCY_UNAVAILABLE"
  | "unknown"

type ApiEnvelope<T> =
  | Readonly<{
      data: T
      meta?: Readonly<{
        page?: Readonly<{ nextCursor: string | null; hasMore: boolean }>
      }>
    }>
  | Readonly<{ error: Readonly<{ code?: string }> }>

type PageResult<T> = Readonly<{
  items: readonly T[]
  nextCursor: string | null
  hasMore: boolean
}>

async function parseJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T
  } catch {
    return null
  }
}

function mapErrorCode(
  payload: ApiEnvelope<unknown> | null,
  httpStatus: number
): InboxApiErrorCode {
  const code = payload && "error" in payload ? payload.error.code : undefined
  if (code === "RATE_LIMITED" || httpStatus === 429) return "RATE_LIMITED"
  if (code === "VERSION_CONFLICT") return "VERSION_CONFLICT"
  if (code === "CONTACT_POLICY_BLOCKED") return "CONTACT_POLICY_BLOCKED"
  if (code === "MESSAGE_REJECTED") return "MESSAGE_REJECTED"
  if (code === "CONTENT_REJECTED") return "CONTENT_REJECTED"
  if (code === "CONVERSATION_UNAVAILABLE") return "CONVERSATION_UNAVAILABLE"
  if (code === "WRITE_OUTCOME_UNCERTAIN") return "WRITE_OUTCOME_UNCERTAIN"
  if (code === "IDEMPOTENCY_OPERATION_IN_PROGRESS")
    return "IDEMPOTENCY_OPERATION_IN_PROGRESS"
  if (code === "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST")
    return "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
  if (code === "CURSOR_INVALID") return "CURSOR_INVALID"
  if (code === "VALIDATION_FAILED") return "VALIDATION_FAILED"
  if (code === "DEPENDENCY_UNAVAILABLE") return "DEPENDENCY_UNAVAILABLE"
  if (code === "AUTHORIZATION_DENIED" || httpStatus === 403)
    return "AUTHORIZATION_DENIED"
  if (code === "RESOURCE_NOT_FOUND" || httpStatus === 404)
    return "RESOURCE_NOT_FOUND"
  return "unknown"
}

export type ConversationListResult =
  | Readonly<{ ok: true; page: PageResult<ConversationSummaryV1> }>
  | Readonly<{ ok: false; code: InboxApiErrorCode }>

export type ConversationDetailResult =
  | Readonly<{ ok: true; detail: ConversationDetailV1 }>
  | Readonly<{ ok: false; code: InboxApiErrorCode }>

export type MessageListResult =
  | Readonly<{ ok: true; page: PageResult<MessageV1> }>
  | Readonly<{ ok: false; code: InboxApiErrorCode }>

export type StartInquiryResult =
  | Readonly<{ ok: true; detail: ConversationDetailV1 }>
  | Readonly<{ ok: false; code: InboxApiErrorCode }>

export type SendMessageResult =
  | Readonly<{ ok: true; ack: MessageAckV1 }>
  | Readonly<{ ok: false; code: InboxApiErrorCode }>

export type ReadReceiptResult =
  | Readonly<{ ok: true; receipt: ReadReceiptResultV1 }>
  | Readonly<{ ok: false; code: InboxApiErrorCode }>

export async function listConversations(
  input: {
    cursor?: string | null
    limit?: number
    signal?: AbortSignal
  } = {}
): Promise<ConversationListResult> {
  try {
    const url = new URL("/api/v1/conversations", window.location.origin)
    if (input.cursor) url.searchParams.set("cursor", input.cursor)
    if (input.limit) url.searchParams.set("limit", String(input.limit))
    const response = await fetch(url.toString(), {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
      ...(input.signal ? { signal: input.signal } : {}),
    })
    const payload =
      await parseJson<ApiEnvelope<ConversationSummaryV1[]>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({
      ok: true,
      page: Object.freeze({
        items: Object.freeze(payload.data),
        nextCursor: payload.meta?.page?.nextCursor ?? null,
        hasMore: payload.meta?.page?.hasMore ?? false,
      }),
    })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

export async function getConversationDetail(
  conversationId: string,
  signal?: AbortSignal
): Promise<ConversationDetailResult> {
  try {
    const response = await fetch(
      `/api/v1/conversations/${encodeURIComponent(conversationId)}`,
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
        ...(signal ? { signal } : {}),
      }
    )
    const payload = await parseJson<ApiEnvelope<ConversationDetailV1>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({ ok: true, detail: payload.data })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

export async function listMessages(input: {
  conversationId: string
  cursor?: string | null
  limit?: number
  signal?: AbortSignal
}): Promise<MessageListResult> {
  try {
    const url = new URL("/api/v1/messages", window.location.origin)
    url.searchParams.set("conversationId", input.conversationId)
    if (input.cursor) url.searchParams.set("cursor", input.cursor)
    if (input.limit) url.searchParams.set("limit", String(input.limit))
    const response = await fetch(url.toString(), {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
      ...(input.signal ? { signal: input.signal } : {}),
    })
    const payload = await parseJson<ApiEnvelope<MessageV1[]>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({
      ok: true,
      page: Object.freeze({
        items: Object.freeze(payload.data),
        nextCursor: payload.meta?.page?.nextCursor ?? null,
        hasMore: payload.meta?.page?.hasMore ?? false,
      }),
    })
  } catch {
    return Object.freeze({ ok: false, code: "unknown" })
  }
}

export async function startServiceInquiry(input: {
  serviceId: string
  clientEventId: string
  idempotencyKey: string
}): Promise<StartInquiryResult> {
  try {
    const csrf = await getBrowserMutationCsrfHeader()
    const response = await fetch("/api/v1/conversations", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
        ...csrf,
      },
      body: JSON.stringify({
        context: { type: "service", id: input.serviceId },
        clientEventId: input.clientEventId,
      }),
    })
    const payload = await parseJson<ApiEnvelope<ConversationDetailV1>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      return Object.freeze({
        ok: false,
        code: mapErrorCode(payload, response.status),
      })
    }
    return Object.freeze({ ok: true, detail: payload.data })
  } catch {
    return Object.freeze({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
  }
}

export type PendingSendCommand = Readonly<{
  conversationId: string
  clientEventId: string
  idempotencyKey: string
  expectedConversationVersion: number
  body: string
  attachmentUploadIds?: readonly string[]
}>

export function createSendCommand(input: {
  conversationId: string
  expectedConversationVersion: number
  body: string
  attachmentUploadIds?: readonly string[]
  clientEventId?: string
  idempotencyKey?: string
}): PendingSendCommand {
  return Object.freeze({
    conversationId: input.conversationId,
    expectedConversationVersion: input.expectedConversationVersion,
    body: input.body,
    ...(input.attachmentUploadIds
      ? { attachmentUploadIds: Object.freeze([...input.attachmentUploadIds]) }
      : {}),
    clientEventId: input.clientEventId ?? generateClientEventId("msg"),
    idempotencyKey: input.idempotencyKey ?? generateInboxIdempotencyKey(),
  })
}

export async function sendMessage(
  command: PendingSendCommand
): Promise<SendMessageResult> {
  try {
    const signal = AbortSignal.timeout(15_000)
    const csrf = await getBrowserMutationCsrfHeader(signal)
    const response = await fetch("/api/v1/messages", {
      signal,
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": command.idempotencyKey,
        ...csrf,
      },
      body: JSON.stringify({
        conversationId: command.conversationId,
        clientEventId: command.clientEventId,
        expectedConversationVersion: command.expectedConversationVersion,
        body: command.body,
        ...(command.attachmentUploadIds
          ? { attachmentUploadIds: command.attachmentUploadIds }
          : {}),
      }),
    })
    const payload = await parseJson<ApiEnvelope<MessageAckV1>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      const code = mapErrorCode(payload, response.status)
      return Object.freeze({
        ok: false,
        code:
          !payload ||
          response.ok ||
          (response.status >= 500 && code === "unknown")
            ? "WRITE_OUTCOME_UNCERTAIN"
            : code,
      })
    }
    return Object.freeze({ ok: true, ack: payload.data })
  } catch {
    return Object.freeze({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
  }
}

export async function advanceReadReceipt(input: {
  conversationId: string
  throughMessageId: string
  clientEventId: string
  idempotencyKey: string
}): Promise<ReadReceiptResult> {
  try {
    const signal = AbortSignal.timeout(15_000)
    const csrf = await getBrowserMutationCsrfHeader(signal)
    const response = await fetch("/api/v1/messages/read", {
      signal,
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey,
        ...csrf,
      },
      body: JSON.stringify({
        conversationId: input.conversationId,
        throughMessageId: input.throughMessageId,
        clientEventId: input.clientEventId,
      }),
    })
    const payload = await parseJson<ApiEnvelope<ReadReceiptResultV1>>(response)
    if (!response.ok || !payload || !("data" in payload)) {
      const code = mapErrorCode(payload, response.status)
      return Object.freeze({
        ok: false,
        code:
          !payload ||
          response.ok ||
          (response.status >= 500 && code === "unknown")
            ? "WRITE_OUTCOME_UNCERTAIN"
            : code,
      })
    }
    return Object.freeze({ ok: true, receipt: payload.data })
  } catch {
    return Object.freeze({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
  }
}

export { generateClientEventId, generateInboxIdempotencyKey }
