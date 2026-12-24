import { randomUUID } from "node:crypto"
import { describe, expect, it, vi } from "vitest"
import type { Db } from "mongodb"

import {
  buildConversationRealtimeOutboxDocument,
  parseConversationRealtimeOutboxDocument,
  type ConversationRealtimeOutboxIntent,
} from "@/lib/db/repositories/conversation-realtime-outbox-document"
import { ConversationRealtimeOutboxRepository } from "@/lib/db/repositories/conversation-realtime-outbox.repository"

const conversationId = randomUUID()
const input: ConversationRealtimeOutboxIntent = {
  sourceEventId: randomUUID(),
  eventName: "message.created",
  conversationId,
  messageId: randomUUID(),
  sequence: 1,
  aggregate: { type: "conversation", id: conversationId, version: 2 },
  actorUserId: randomUUID(),
  requestId: randomUUID(),
  correlationId: randomUUID(),
  createdAt: new Date("2026-09-11T01:23:45.678Z"),
  retentionPolicyVersion: "conversation-realtime-delivery-v1",
}

describe("conversation machine delivery boundary", () => {
  it("persists a pointer-only machine row with exact source time and policy", () => {
    const row = buildConversationRealtimeOutboxDocument(input)
    expect(parseConversationRealtimeOutboxDocument(row)).toEqual(row)
    expect(row.sourceEventId).toBe(input.sourceEventId)
    expect(row._id).not.toBe(input.sourceEventId)
    expect(row.event.payload).toEqual({
      conversationId,
      messageId: input.messageId,
      sequence: 1,
    })
    expect(row.purgeAfter?.toISOString()).toBe("2026-10-11T01:23:45.678Z")
    expect(row).not.toHaveProperty("recipientUserId")
    expect(row).not.toHaveProperty("state")
    expect(row).not.toHaveProperty("readAt")
  })

  it.each([
    "body",
    "email",
    "phone",
    "privateUrl",
    "attachmentFilename",
    "uploadId",
    "r2Key",
    "cookie",
    "ticket",
    "rawIdempotencyKey",
    "sourceHold",
    "directHold",
  ])("rejects an unapproved %s field instead of copying it", (field) => {
    expect(() =>
      buildConversationRealtimeOutboxDocument({ ...input, [field]: "private" })
    ).toThrow()
  })

  it.each(["recipientUserId", "state", "readAt", "body", "uploadId"])(
    "rejects persisted user/private projection field %s",
    (field) => {
      expect(() =>
        parseConversationRealtimeOutboxDocument({
          ...buildConversationRealtimeOutboxDocument(input),
          [field]: "private",
        })
      ).toThrow()
    }
  )

  it("rejects changed event pointers, routing, deadline and future event versions", () => {
    const row = buildConversationRealtimeOutboxDocument(input)
    for (const changed of [
      { ...row, recipientKey: randomUUID() },
      { ...row, event: { ...row.event, version: 2 } },
      {
        ...row,
        event: { ...row.event, payload: { ...row.event.payload, sequence: 9 } },
      },
      { ...row, purgeAfter: new Date(row.purgeAfter!.getTime() + 1) },
      { ...row, deliveryState: "claimed" },
      { ...row, purgeAfter: undefined },
      { ...row, deliveryState: "failed", failureClass: null },
      {
        ...row,
        deliveryState: "retry",
        attemptCount: 1,
        failureClass: "ATTEMPTS_EXHAUSTED",
      },
    ])
      expect(() => parseConversationRealtimeOutboxDocument(changed)).toThrow()
  })

  it("keeps read advancement in the participant version scope", () => {
    expect(() =>
      buildConversationRealtimeOutboxDocument({
        ...input,
        eventName: "message.read",
      })
    ).toThrow()
    const read = buildConversationRealtimeOutboxDocument({
      ...input,
      eventName: "message.read",
      aggregate: {
        type: "conversation_participant",
        id: randomUUID(),
        version: 7,
      },
    })
    expect(read.event.aggregate.version).toBe(7)
    expect(parseConversationRealtimeOutboxDocument(read)).toEqual(read)
  })

  it("recognizes existing direct purge suppression without inheriting a source hold", () => {
    const row = buildConversationRealtimeOutboxDocument(input)
    expect(row.purgeAfter).toBeInstanceOf(Date)
    expect(
      parseConversationRealtimeOutboxDocument({ ...row, purgeAfter: null })
        .purgeAfter
    ).toBeNull()
  })

  it.each([
    undefined,
    null,
    "unknown",
    "settlement-beneficiary-notification-v1",
  ])(
    "rejects missing/unknown configured policy before database access: %s",
    (retentionPolicyVersion) => {
      const collection = vi.fn()
      expect(
        () =>
          new ConversationRealtimeOutboxRepository({
            db: { collection } as unknown as Db,
            retentionPolicyVersion,
          })
      ).toThrow("FEATURE_UNAVAILABLE")
      expect(collection).not.toHaveBeenCalled()
    }
  )
})
