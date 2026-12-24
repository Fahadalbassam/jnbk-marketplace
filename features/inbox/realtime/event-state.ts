import {
  realtimeEventSchema,
  SOCKET_MAX_BYTES,
  type RealtimeEventV1,
} from "@/lib/contracts/realtime/socket-v1"

export class InboxEventState {
  private readonly seen = new Map<string, true>()
  private readonly versions = new Map<string, number>()
  accept(
    raw: unknown
  ): { event: RealtimeEventV1; order: "next" | "gap" | "stale" } | null {
    try {
      if (
        new TextEncoder().encode(JSON.stringify(raw)).byteLength >
        SOCKET_MAX_BYTES
      )
        return null
      const parsed = realtimeEventSchema.safeParse(raw)
      if (!parsed.success || this.seen.has(parsed.data.eventId)) return null
      const event = parsed.data
      this.seen.set(event.eventId, true)
      if (this.seen.size > 1024)
        this.seen.delete(this.seen.keys().next().value!)
      const key =
        event.name === "message.created.v1"
          ? `conversation:${event.conversationId}`
          : `reader:${event.conversationId}:${event.reader.role}`
      const previous = this.versions.get(key)
      const order =
        previous === undefined || event.resourceVersion === previous + 1
          ? "next"
          : event.resourceVersion <= previous
            ? "stale"
            : "gap"
      this.versions.delete(key)
      this.versions.set(key, Math.max(previous ?? 0, event.resourceVersion))
      if (this.versions.size > 256)
        this.versions.delete(this.versions.keys().next().value!)
      return { event, order }
    } catch {
      return null
    }
  }
  clear(): void {
    this.seen.clear()
    this.versions.clear()
  }
}
