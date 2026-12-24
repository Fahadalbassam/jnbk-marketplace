import { z } from "zod"
import { managedOfferMessageReferenceSchema } from "@/lib/contracts/services/managed-offer-v1"
import {
  messageCreateRequestSchema,
  readReceiptCommandSchema,
} from "@/lib/contracts/conversations/conversation-v1"

export const SOCKET_PATH = "/socket.io" as const
export const SOCKET_NAMESPACE = "/v1" as const
export const SOCKET_AUDIENCE = "jnbk.socket.v1" as const
export const SOCKET_MAX_BYTES = 16_384
export const SOCKET_TICKET_TTL_SECONDS = 60
export const SOCKET_CLOCK_SKEW_SECONDS = 5
export const SOCKET_INBOUND_EVENTS = [
  "room.join.v1",
  "room.leave.v1",
  "message.send.v1",
  "message.read.v1",
  "typing.set.v1",
  "presence.set.v1",
] as const
export const TYPING_TTL_MS = 8000
export const PRESENCE_TTL_MS = 30_000
export const PRESENCE_HEARTBEAT_MS = 10_000
const commandKey = z.string().regex(/^[A-Za-z0-9._~-]{16,128}$/u)
export const socketSendCommandSchema = z
  .object({ idempotencyKey: commandKey, command: messageCreateRequestSchema })
  .strict()
export const socketReadCommandSchema = z
  .object({ idempotencyKey: commandKey, command: readReceiptCommandSchema })
  .strict()
export const ephemeralSetSchema = z
  .object({ conversationId: z.uuid(), active: z.boolean() })
  .strict()
export type SocketSendCommand = z.infer<typeof socketSendCommandSchema>
export type SocketReadCommand = z.infer<typeof socketReadCommandSchema>

const id = z.uuid()
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
export const socketMessageResultSchema = z
  .object({
    clientEventId: commandKey,
    messageId: id,
    conversationId: id,
    eventId: id,
    committedAt: z.iso.datetime(),
    version,
    replayed: z.boolean(),
  })
  .strict()
export const socketReadResultSchema = z
  .object({
    clientEventId: commandKey,
    conversationId: id,
    throughMessageId: id,
    throughSequence: z.number().int().nonnegative(),
    unreadCount: z.number().int().nonnegative(),
    version,
    replayed: z.boolean(),
  })
  .strict()
export const roomCommandSchema = z
  .object({
    resourceType: z.literal("conversation"),
    resourceId: id,
    clientEventId: z
      .string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9._~-]+$/u),
  })
  .strict()
export type RoomCommandV1 = z.infer<typeof roomCommandSchema>

const actor = z
  .object({
    role: z.enum(["requester", "provider"]),
    displayName: z.string().max(200),
    avatarUrl: z.string().max(2048).nullable(),
  })
  .strict()
export const ephemeralEventSchema = z
  .object({
    name: z.enum(["typing.changed.v1", "presence.changed.v1"]),
    conversationId: id,
    actor,
    active: z.boolean(),
    expiresAt: z.iso.datetime(),
  })
  .strict()
export type EphemeralEventV1 = z.infer<typeof ephemeralEventSchema>
const message = z
  .object({
    structuredReference: managedOfferMessageReferenceSchema.optional(),
    messageId: id,
    conversationId: id,
    sequence: version,
    sender: actor,
    body: z
      .string()
      .max(8000)
      .refine((value) => new TextEncoder().encode(value).byteLength <= 8192),
    attachments: z
      .array(
        z
          .object({
            attachmentId: id,
            filename: z.string().max(255),
            contentType: z.string().max(128),
            sizeBytes: z
              .number()
              .int()
              .nonnegative()
              .max(Number.MAX_SAFE_INTEGER),
            deliveryUrl: z
              .string()
              .max(512)
              .regex(
                /^\/api\/v1\/conversations\/[a-f0-9-]+\/messages\/[a-f0-9-]+\/attachments\/[a-f0-9-]+$/u
              ),
          })
          .strict()
      )
      .max(5),
    createdAt: z.iso.datetime(),
    editedAt: z.iso.datetime().nullable(),
    deliveryState: z.literal("accepted"),
    version,
  })
  .strict()
const envelope = {
  eventId: id,
  conversationId: id,
  resourceVersion: version,
  serverTime: z.iso.datetime(),
} as const
export const realtimeEventSchema = z
  .discriminatedUnion("name", [
    z
      .object({
        ...envelope,
        name: z.literal("message.created.v1"),
        versionScope: z.literal("conversation"),
        message,
      })
      .strict(),
    z
      .object({
        ...envelope,
        name: z.literal("message.read.v1"),
        versionScope: z.literal("reader"),
        reader: actor,
        throughMessageId: id,
        throughSequence: version,
      })
      .strict(),
  ])
  .superRefine((event, ctx) => {
    if (
      event.name === "message.created.v1" &&
      event.message.conversationId !== event.conversationId
    )
      ctx.addIssue({ code: "custom", message: "Message parent mismatch" })
  })
export type RealtimeEventV1 = z.infer<typeof realtimeEventSchema>
export type SocketErrorCode =
  | "AUTHORIZATION_DENIED"
  | "CONTACT_POLICY_BLOCKED"
  | "CONVERSATION_UNAVAILABLE"
  | "FEATURE_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "IDEMPOTENCY_OPERATION_IN_PROGRESS"
  | "INTERNAL_ERROR"
  | "LINK_SCHEME_BLOCKED"
  | "MESSAGE_REJECTED"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_STATE_INVALID"
  | "VERSION_CONFLICT"
  | "WRITE_OUTCOME_UNCERTAIN"
  | "CURSOR_INVALID"
  | "SOCKET_TICKET_INVALID"
  | "SOCKET_ROOM_DENIED"
  | "EVENT_UNSUPPORTED"
  | "VALIDATION_FAILED"
  | "RATE_LIMITED"
  | "DEPENDENCY_UNAVAILABLE"
export type RoomAckV1 = Readonly<{
  clientEventId: string | null
  status: "accepted" | "rejected"
  requestId: string
  serverTime: string
  resourceVersion?: number
  code?: SocketErrorCode
  result?:
    | import("@/lib/contracts/conversations/conversation-v1").MessageAckV1
    | import("@/lib/contracts/conversations/conversation-v1").ReadReceiptResultV1
}>
