import {
  PRESENCE_TTL_MS,
  TYPING_TTL_MS,
} from "@/lib/contracts/realtime/socket-v1"
import type { SocketConnection } from "@/lib/realtime/runtime-port"

export type Lease = {
  connectionId: string
  identity: SocketConnection
  conversationId: string
  typingUntil: number
  presenceUntil: number
}
export type EphemeralSubject = Pick<Lease, "identity" | "conversationId">
type DirtySubject = EphemeralSubject & { kinds: Set<"typing" | "presence"> }

/** One selected conversation per connection. Process memory only; no history. */
export class ConversationEphemera {
  readonly leases = new Map<string, Lease>()
  readonly dirty = new Map<string, DirtySubject>()
  touch(
    subject: EphemeralSubject,
    kinds: readonly ("typing" | "presence")[] = ["typing", "presence"]
  ) {
    const key = `${subject.conversationId}:${subject.identity.userId}`
    const previous = this.dirty.get(key)
    if (!previous && this.dirty.size >= 2048)
      this.dirty.delete(this.dirty.keys().next().value!)
    this.dirty.set(key, {
      identity: subject.identity,
      conversationId: subject.conversationId,
      kinds: new Set([...(previous?.kinds ?? []), ...kinds]),
    })
  }
  remove(connectionId: string) {
    const lease = this.leases.get(connectionId)
    if (lease) {
      this.leases.delete(connectionId)
      this.touch(lease)
    }
  }
  set(
    connectionId: string,
    identity: SocketConnection,
    conversationId: string,
    kind: "typing" | "presence",
    active: boolean,
    now = Date.now()
  ) {
    let lease = this.leases.get(connectionId)
    if (lease && lease.conversationId !== conversationId) {
      if (kind === "typing" || !active) return
      this.remove(connectionId)
      lease = undefined
    }
    if (!lease) {
      if (kind !== "presence" || !active || this.leases.size >= 1000) return
      lease = {
        connectionId,
        identity,
        conversationId,
        typingUntil: 0,
        presenceUntil: 0,
      }
      this.leases.set(connectionId, lease)
    }
    if (kind === "typing")
      lease.typingUntil =
        active && lease.presenceUntil > now ? now + TYPING_TTL_MS : 0
    else {
      lease.presenceUntil = active ? now + PRESENCE_TTL_MS : 0
      if (!active) lease.typingUntil = 0
    }
    this.touch(
      lease,
      kind === "presence" && !active ? ["typing", "presence"] : [kind]
    )
    if (!lease.presenceUntil) this.leases.delete(connectionId)
  }
  expire(now = Date.now()) {
    for (const lease of this.leases.values()) {
      if (lease.presenceUntil <= now) this.remove(lease.connectionId)
      else if (lease.typingUntil && lease.typingUntil <= now) {
        lease.typingUntil = 0
        this.touch(lease, ["typing"])
      }
    }
  }
  aggregate(subject: EphemeralSubject, now = Date.now()) {
    let typingUntil = 0,
      presenceUntil = 0
    for (const lease of this.leases.values()) {
      if (
        lease.identity.userId !== subject.identity.userId ||
        lease.conversationId !== subject.conversationId ||
        lease.presenceUntil <= now
      )
        continue
      presenceUntil = Math.max(presenceUntil, lease.presenceUntil)
      typingUntil = Math.max(typingUntil, lease.typingUntil)
    }
    return { typingUntil, presenceUntil }
  }
  clear() {
    this.leases.clear()
    this.dirty.clear()
  }
}
