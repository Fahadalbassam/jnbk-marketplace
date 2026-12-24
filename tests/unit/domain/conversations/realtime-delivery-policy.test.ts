import { describe, expect, it } from "vitest"

import {
  CONVERSATION_REALTIME_DELIVERY_CHANNEL,
  CONVERSATION_REALTIME_DELIVERY_CONSUMER,
  CONVERSATION_REALTIME_DELIVERY_EVENT_NAMES,
  CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
  CONVERSATION_REALTIME_DELIVERY_RETENTION_MS,
  conversationRealtimeDeliveryPurgeAfter,
} from "@/lib/domain/conversations/realtime-delivery-policy"

describe("OD-048 conversation realtime delivery retention", () => {
  const createdAt = new Date("2026-09-11T01:11:12.345Z")
  const input = {
    retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
    createdAt,
    directHold: false,
  }

  it("registers only the approved machine delivery policy and events", () => {
    expect(CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION).toBe(
      "conversation-realtime-delivery-v1"
    )
    expect(CONVERSATION_REALTIME_DELIVERY_RETENTION_MS).toBe(2_592_000_000)
    expect(CONVERSATION_REALTIME_DELIVERY_CONSUMER).toBe(
      "conversation_realtime_v1"
    )
    expect(CONVERSATION_REALTIME_DELIVERY_CHANNEL).toBe("socketio")
    expect(CONVERSATION_REALTIME_DELIVERY_EVENT_NAMES).toEqual([
      "message.created",
      "message.read",
    ])
  })

  it("uses the server source timestamp, preserving millisecond precision", () => {
    expect(conversationRealtimeDeliveryPurgeAfter(input)?.toISOString()).toBe(
      "2026-10-11T01:11:12.345Z"
    )
    expect(createdAt.toISOString()).toBe("2026-09-11T01:11:12.345Z")
  })

  it("suppresses purge only for an explicit direct hold and recomputes on release", () => {
    expect(
      conversationRealtimeDeliveryPurgeAfter({ ...input, directHold: true })
    ).toBeNull()
    expect(conversationRealtimeDeliveryPurgeAfter(input)?.getTime()).toBe(
      createdAt.getTime() + 2_592_000_000
    )
  })

  it.each([
    undefined,
    null,
    "",
    "unknown",
    "settlement-beneficiary-notification-v1",
  ])("fails closed for unapproved policy %s", (retentionPolicyVersion) => {
    expect(() =>
      conversationRealtimeDeliveryPurgeAfter({
        ...input,
        retentionPolicyVersion,
      })
    ).toThrow("FEATURE_UNAVAILABLE")
  })

  it.each([new Date(NaN), new Date(8.64e15)])(
    "rejects unusable source time %s",
    (date) => {
      expect(() =>
        conversationRealtimeDeliveryPurgeAfter({ ...input, createdAt: date })
      ).toThrow(TypeError)
    }
  )
})
