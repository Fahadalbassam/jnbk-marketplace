/** OD-048: derived transport metadata, never authoritative conversation truth. */
export const CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION =
  "conversation-realtime-delivery-v1" as const

export const CONVERSATION_REALTIME_DELIVERY_RETENTION_MS =
  30 * 24 * 60 * 60 * 1000

export const CONVERSATION_REALTIME_DELIVERY_CONSUMER =
  "conversation_realtime_v1" as const

export const CONVERSATION_REALTIME_DELIVERY_CHANNEL = "socketio" as const

/** Durable semantic names; the Socket.IO adapter adds the separate .v1 wire suffix. */
export const CONVERSATION_REALTIME_DELIVERY_EVENT_NAMES = [
  "message.created",
  "message.read",
] as const

export type ConversationRealtimeDeliveryEventName =
  (typeof CONVERSATION_REALTIME_DELIVERY_EVENT_NAMES)[number]

/** The caller supplies server source-event time and already-authorized direct hold truth. */
export function conversationRealtimeDeliveryPurgeAfter(
  input: Readonly<{
    retentionPolicyVersion: unknown
    createdAt: Date
    directHold: boolean
  }>
): Date | null {
  if (
    input.retentionPolicyVersion !==
    CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION
  ) {
    throw new Error("FEATURE_UNAVAILABLE: realtime delivery retention policy")
  }
  if (
    !(input.createdAt instanceof Date) ||
    !Number.isFinite(input.createdAt.getTime()) ||
    typeof input.directHold !== "boolean"
  ) {
    throw new TypeError("Realtime delivery retention input invalid")
  }
  const deadline = new Date(
    input.createdAt.getTime() + CONVERSATION_REALTIME_DELIVERY_RETENTION_MS
  )
  if (!Number.isFinite(deadline.getTime())) {
    throw new TypeError("Realtime delivery retention deadline invalid")
  }
  return input.directHold ? null : deadline
}
