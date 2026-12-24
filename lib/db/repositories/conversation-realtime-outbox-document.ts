import "server-only"

import { createHash, randomUUID } from "node:crypto"
import { z } from "zod"

import {
  CONVERSATION_REALTIME_DELIVERY_CHANNEL,
  CONVERSATION_REALTIME_DELIVERY_CONSUMER,
  CONVERSATION_REALTIME_DELIVERY_EVENT_NAMES,
  CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
  conversationRealtimeDeliveryPurgeAfter,
} from "@/lib/domain/conversations/realtime-delivery-policy"

export const CONVERSATION_REALTIME_OUTBOX_RECORD_TYPE =
  "conversation_realtime_delivery_v1" as const

const id = z.uuid()
const traceId = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/u)
const aggregate = z
  .object({
    type: z.enum(["conversation", "conversation_participant"]),
    id,
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  })
  .strict()

const intentSchema = z
  .object({
    sourceEventId: id,
    eventName: z.enum(CONVERSATION_REALTIME_DELIVERY_EVENT_NAMES),
    conversationId: id,
    messageId: id,
    sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    aggregate,
    actorUserId: id,
    requestId: traceId,
    correlationId: traceId,
    createdAt: z.date(),
    retentionPolicyVersion: z.literal(
      CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION
    ),
  })
  .strict()
  .superRefine((value, context) => {
    const valid =
      value.eventName === "message.created"
        ? value.aggregate.type === "conversation" &&
          value.aggregate.id === value.conversationId
        : value.aggregate.type === "conversation_participant"
    if (!valid)
      context.addIssue({ code: "custom", message: "Event aggregate mismatch" })
  })

export type ConversationRealtimeOutboxIntent = z.input<typeof intentSchema>

const eventSchema = z
  .object({
    eventId: id,
    name: z.enum(CONVERSATION_REALTIME_DELIVERY_EVENT_NAMES),
    version: z.literal(1),
    occurredAt: z.iso.datetime(),
    aggregate,
    actor: z.object({ type: z.literal("user"), id }).strict(),
    requestId: traceId,
    correlationId: traceId,
    causationId: traceId,
    visibility: z.literal("participants"),
    payload: z
      .object({
        conversationId: id,
        messageId: id,
        sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      })
      .strict(),
  })
  .strict()

export const conversationRealtimeOutboxSchema = z
  .object({
    _id: id,
    schemaVersion: z.literal(1),
    recordType: z.literal(CONVERSATION_REALTIME_OUTBOX_RECORD_TYPE),
    sourceEventId: id,
    sourceEventDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    consumerCode: z.literal(CONVERSATION_REALTIME_DELIVERY_CONSUMER),
    recipientKey: id,
    channel: z.literal(CONVERSATION_REALTIME_DELIVERY_CHANNEL),
    event: eventSchema,
    deliveryState: z.enum(["pending", "claimed", "retry", "sent", "failed"]),
    attemptCount: z.number().int().nonnegative().max(8),
    nextAttemptAt: z.date(),
    claimOwner: traceId.nullable(),
    claimToken: id.nullable(),
    claimExpiresAt: z.date().nullable(),
    failureClass: z
      .enum([
        "DELIVERY_UNAVAILABLE",
        "ATTEMPTS_EXHAUSTED",
        "RETENTION_EXPIRED",
        "INVALID_SOURCE",
      ])
      .nullable(),
    deliveredAt: z.date().nullable(),
    resultCorrelationId: id.nullable(),
    createdAt: z.date(),
    updatedAt: z.date(),
    version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    retentionPolicyVersion: z.literal(
      CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION
    ),
    purgeAfter: z.date().nullable(),
  })
  .strict()
  .superRefine((row, context) => {
    const leased =
      row.claimOwner !== null &&
      row.claimToken !== null &&
      row.claimExpiresAt !== null
    const cleared =
      row.claimOwner === null &&
      row.claimToken === null &&
      row.claimExpiresAt === null
    if (
      (row.deliveryState === "claimed" && (!leased || row.attemptCount < 1)) ||
      (row.deliveryState !== "claimed" && !cleared) ||
      (row.deliveryState === "sent") !== (row.deliveredAt !== null) ||
      (["pending", "claimed", "sent"].includes(row.deliveryState) &&
        row.failureClass !== null) ||
      (row.deliveryState === "pending" &&
        (row.attemptCount !== 0 || row.resultCorrelationId !== null)) ||
      (row.deliveryState === "retry" &&
        (row.failureClass !== "DELIVERY_UNAVAILABLE" ||
          row.attemptCount < 1 ||
          row.attemptCount >= 8 ||
          row.resultCorrelationId === null)) ||
      (row.deliveryState === "failed" &&
        (row.failureClass === null || row.resultCorrelationId === null)) ||
      (row.deliveryState === "failed" &&
        (row.failureClass === "DELIVERY_UNAVAILABLE" ||
          (row.failureClass === "ATTEMPTS_EXHAUSTED" &&
            row.attemptCount !== 8))) ||
      (row.deliveryState === "sent" &&
        (row.attemptCount < 1 || row.resultCorrelationId === null))
    ) {
      context.addIssue({
        code: "custom",
        message: "Delivery state/lease mismatch",
      })
    }
  })

export type ConversationRealtimeOutboxDocument = z.infer<
  typeof conversationRealtimeOutboxSchema
>

export function buildConversationRealtimeOutboxDocument(
  raw: ConversationRealtimeOutboxIntent
): ConversationRealtimeOutboxDocument {
  const input = intentSchema.parse(raw)
  const event: z.infer<typeof eventSchema> = {
    eventId: input.sourceEventId,
    name: input.eventName,
    version: 1,
    occurredAt: input.createdAt.toISOString(),
    aggregate: input.aggregate,
    actor: { type: "user", id: input.actorUserId },
    requestId: input.requestId,
    correlationId: input.correlationId,
    causationId: input.requestId,
    visibility: "participants",
    payload: {
      conversationId: input.conversationId,
      messageId: input.messageId,
      sequence: input.sequence,
    },
  }
  return {
    _id: randomUUID(),
    schemaVersion: 1,
    recordType: CONVERSATION_REALTIME_OUTBOX_RECORD_TYPE,
    sourceEventId: input.sourceEventId,
    sourceEventDigest: createHash("sha256")
      .update(JSON.stringify(event))
      .digest("hex"),
    consumerCode: CONVERSATION_REALTIME_DELIVERY_CONSUMER,
    recipientKey: input.conversationId,
    channel: CONVERSATION_REALTIME_DELIVERY_CHANNEL,
    event,
    deliveryState: "pending",
    attemptCount: 0,
    nextAttemptAt: input.createdAt,
    claimOwner: null,
    claimToken: null,
    claimExpiresAt: null,
    failureClass: null,
    deliveredAt: null,
    resultCorrelationId: null,
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
    version: 1,
    retentionPolicyVersion: input.retentionPolicyVersion,
    purgeAfter: conversationRealtimeDeliveryPurgeAfter({
      retentionPolicyVersion: input.retentionPolicyVersion,
      createdAt: input.createdAt,
      directHold: false,
    }),
  }
}

/** Strict machine projection: unknown fields, user Inbox fields and tampered pointers fail closed. */
export function parseConversationRealtimeOutboxDocument(
  raw: unknown
): ConversationRealtimeOutboxDocument {
  const row = conversationRealtimeOutboxSchema.parse(raw)
  const expected = buildConversationRealtimeOutboxDocument({
    sourceEventId: row.sourceEventId,
    eventName: row.event.name,
    conversationId: row.event.payload.conversationId,
    messageId: row.event.payload.messageId,
    sequence: row.event.payload.sequence,
    aggregate: row.event.aggregate,
    actorUserId: row.event.actor.id,
    requestId: row.event.requestId,
    correlationId: row.event.correlationId,
    createdAt: row.createdAt,
    retentionPolicyVersion: row.retentionPolicyVersion,
  })
  if (
    row.sourceEventDigest !== expected.sourceEventDigest ||
    row.recipientKey !== expected.recipientKey ||
    JSON.stringify(row.event) !== JSON.stringify(expected.event) ||
    (row.purgeAfter != null &&
      row.purgeAfter.getTime() !== expected.purgeAfter!.getTime())
  ) {
    throw new TypeError("Realtime delivery event integrity invalid")
  }
  return row
}
