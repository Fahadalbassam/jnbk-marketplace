import {
  sendMessage,
  advanceReadReceipt,
  createSendCommand,
  type PendingSendCommand,
  type SendMessageResult,
  type ReadReceiptResult,
  type InboxApiErrorCode,
} from "@/features/inbox/inbox-api-client"
import {
  socketMessageResultSchema,
  socketReadResultSchema,
  type RoomAckV1,
  SOCKET_MAX_BYTES,
} from "@/lib/contracts/realtime/socket-v1"

export type PendingReadCommand = Parameters<typeof advanceReadReceipt>[0]
export type CommandEmitter = (
  name: "message.send.v1" | "message.read.v1",
  envelope: { idempotencyKey: string; command: Record<string, unknown> }
) => Promise<RoomAckV1 | null>

export function socketCommandFits(
  name: string,
  envelope: { command: Record<string, unknown> }
) {
  return (
    new TextEncoder().encode(`2/v1,999999${JSON.stringify([name, envelope])}`)
      .byteLength <=
      SOCKET_MAX_BYTES - 128 &&
    (typeof envelope.command.body !== "string" ||
      new TextEncoder().encode(envelope.command.body).byteLength <= 8192)
  )
}
function rejection(ack: RoomAckV1): InboxApiErrorCode {
  if (ack.code === "IDEMPOTENCY_CONFLICT")
    return "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST"
  if (ack.code === "LINK_SCHEME_BLOCKED") return "CONTENT_REJECTED"
  const known: readonly string[] = [
    "AUTHORIZATION_DENIED",
    "RESOURCE_NOT_FOUND",
    "VERSION_CONFLICT",
    "CONTACT_POLICY_BLOCKED",
    "MESSAGE_REJECTED",
    "CONVERSATION_UNAVAILABLE",
    "IDEMPOTENCY_OPERATION_IN_PROGRESS",
    "VALIDATION_FAILED",
    "DEPENDENCY_UNAVAILABLE",
    "RATE_LIMITED",
  ]
  return known.includes(ack.code ?? "")
    ? (ack.code as InboxApiErrorCode)
    : "unknown"
}
/** A single promise owns socket then HTTP; no speculative parallel write. */
export function createInboxCommandTransport(
  emit: CommandEmitter = async () => null,
  http = { sendMessage, advanceReadReceipt }
) {
  const sending = new Map<string, Promise<SendMessageResult>>()
  const reading = new Map<string, Promise<ReadReceiptResult>>()
  const pendingRead = new Map<string, PendingReadCommand>()
  const readSequences = new Map<string, number>()
  const pending = new Map<string, PendingSendCommand>()
  return Object.freeze({
    bindEmitter(next: CommandEmitter) {
      emit = next
    },
    pending: (conversationId: string) => pending.get(conversationId),
    readSequence: (conversationId: string) =>
      readSequences.get(conversationId) ?? 0,
    send(input: PendingSendCommand): Promise<SendMessageResult> {
      if (!pending.has(input.conversationId) && pending.size >= 64)
        return Promise.resolve({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
      const command =
        pending.get(input.conversationId) ?? createSendCommand(input)
      const existing = sending.get(command.conversationId)
      if (existing) return existing
      pending.set(command.conversationId, command)
      const task = (async (): Promise<SendMessageResult> => {
        const { idempotencyKey, ...body } = command
        const envelope = { idempotencyKey, command: body }
        const ack = socketCommandFits("message.send.v1", envelope)
          ? await emit("message.send.v1", envelope)
          : null
        if (
          ack?.status === "rejected" &&
          ack.code !== "WRITE_OUTCOME_UNCERTAIN"
        )
          return { ok: false, code: rejection(ack) }
        const parsed = socketMessageResultSchema.safeParse(ack?.result)
        if (
          ack?.status === "accepted" &&
          parsed.success &&
          parsed.data.clientEventId === command.clientEventId &&
          parsed.data.conversationId === command.conversationId
        )
          return { ok: true, ack: parsed.data }
        return http.sendMessage(command)
      })()
        .catch((): SendMessageResult => ({
          ok: false,
          code: "WRITE_OUTCOME_UNCERTAIN",
        }))
        .then((result) => {
          if (
            result.ok ||
            ![
              "WRITE_OUTCOME_UNCERTAIN",
              "IDEMPOTENCY_OPERATION_IN_PROGRESS",
            ].includes(result.code)
          )
            pending.delete(command.conversationId)
          return result
        })
        .finally(() => sending.delete(command.conversationId))
      sending.set(command.conversationId, task)
      return task
    },
    read(input: PendingReadCommand): Promise<ReadReceiptResult> {
      if (!pendingRead.has(input.conversationId) && pendingRead.size >= 64)
        return Promise.resolve({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
      const command =
        pendingRead.get(input.conversationId) ?? Object.freeze({ ...input })
      const key = command.conversationId
      const existing = reading.get(key)
      if (existing) return existing
      pendingRead.set(key, command)
      const task = (async (): Promise<ReadReceiptResult> => {
        const { idempotencyKey, ...body } = command
        const ack = await emit("message.read.v1", {
          idempotencyKey,
          command: body,
        })
        if (
          ack?.status === "rejected" &&
          ack.code !== "WRITE_OUTCOME_UNCERTAIN"
        )
          return { ok: false, code: rejection(ack) }
        const parsed = socketReadResultSchema.safeParse(ack?.result)
        if (
          ack?.status === "accepted" &&
          parsed.success &&
          parsed.data.clientEventId === command.clientEventId &&
          parsed.data.conversationId === command.conversationId &&
          parsed.data.throughMessageId === command.throughMessageId
        )
          return { ok: true, receipt: parsed.data }
        return http.advanceReadReceipt(command)
      })()
        .catch((): ReadReceiptResult => ({
          ok: false,
          code: "WRITE_OUTCOME_UNCERTAIN",
        }))
        .then((result) => {
          if (result.ok)
            readSequences.set(
              key,
              Math.max(
                readSequences.get(key) ?? 0,
                result.receipt.throughSequence
              )
            )
          if (readSequences.size > 256)
            readSequences.delete(readSequences.keys().next().value!)
          if (
            result.ok ||
            ![
              "WRITE_OUTCOME_UNCERTAIN",
              "IDEMPOTENCY_OPERATION_IN_PROGRESS",
            ].includes(result.code)
          )
            pendingRead.delete(key)
          return result
        })
        .finally(() => reading.delete(key))
      reading.set(key, task)
      return task
    },
  })
}
