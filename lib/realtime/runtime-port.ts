import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import type { ConversationRealtimeOutboxDocument } from "@/lib/db/repositories/conversation-realtime-outbox-document"
import type { RealtimeEventV1 } from "@/lib/contracts/realtime/socket-v1"
import type { SocketIdentity } from "@/lib/security/socket-authority"
import type {
  SocketSendCommand,
  SocketReadCommand,
  RoomAckV1,
} from "@/lib/contracts/realtime/socket-v1"
import type { PublicActorRefV1 } from "@/lib/contracts/conversations/conversation-v1"
import type {
  RateLimitAdapter,
  RateLimitDecision,
} from "@/lib/security/rate-limit/types"

export type SocketConnection = SocketIdentity &
  Readonly<{ networkDigest: string }>
export type RealtimeRuntime = Readonly<{
  allowedOrigins: readonly string[]
  ticketLimiter: RateLimitAdapter
  isDraining(): boolean
  drain(): void
  close(): Promise<void>
  allowRequest(headers: Headers): Promise<boolean>
  validOrigin(headers: Headers): boolean
  validPacketJson(text: string): boolean
  authenticate(ticket: unknown, headers: Headers): Promise<SocketConnection>
  mint(auth: AuthenticatedAccountApiContext): Promise<string>
  current(identity: SocketIdentity): Promise<boolean>
  command(
    identity: SocketConnection,
    name: "message.send.v1" | "message.read.v1",
    envelope: SocketSendCommand | SocketReadCommand
  ): Promise<RoomAckV1>
  ephemeralActor(
    identity: SocketIdentity,
    conversationId: string
  ): Promise<PublicActorRefV1 | null>
  typingLimit(
    identity: SocketConnection,
    conversationId: string
  ): Promise<RateLimitDecision>
  presenceLimit(
    identity: SocketConnection,
    connectionId: string
  ): Promise<RateLimitDecision>
  roomVersion(
    identity: SocketIdentity,
    conversationId: string
  ): Promise<number | null>
  roomLimit(
    identity: SocketConnection,
    connectionId: string
  ): Promise<RateLimitDecision>
  claim(worker: string): Promise<ConversationRealtimeOutboxDocument | null>
  currentClaim(
    worker: string,
    claim: ConversationRealtimeOutboxDocument
  ): Promise<boolean>
  sent(
    worker: string,
    claim: ConversationRealtimeOutboxDocument
  ): Promise<boolean>
  failed(
    worker: string,
    claim: ConversationRealtimeOutboxDocument,
    terminal?: boolean
  ): Promise<boolean>
  recipients(
    claim: ConversationRealtimeOutboxDocument
  ): Promise<readonly string[]>
  project(
    identity: SocketIdentity,
    claim: ConversationRealtimeOutboxDocument
  ): Promise<RealtimeEventV1 | "http_recovery_required" | null>
}>

// No server-only value import: tsx owns transport; Next bundles server authority.
const SLOT = Symbol.for("jnbk.realtime.custom-server.owner.v1")
type Owner = { runtime: RealtimeRuntime | null }
type Scope = typeof globalThis & { [SLOT]?: Owner }
export function installRealtimeOwner(): () => void {
  const scope = globalThis as Scope
  if (scope[SLOT]) throw new Error("Realtime owner already exists")
  const owner: Owner = { runtime: null }
  scope[SLOT] = owner
  return () => {
    if (scope[SLOT] === owner) delete scope[SLOT]
  }
}
export function hasRealtimeOwner(): boolean {
  return Boolean((globalThis as Scope)[SLOT])
}
export function registerRealtimeRuntime(runtime: RealtimeRuntime): void {
  const owner = (globalThis as Scope)[SLOT]
  if (!owner || owner.runtime) throw new Error("Realtime registration invalid")
  owner.runtime = runtime
}
export function getRealtimeRuntime(): RealtimeRuntime {
  const runtime = (globalThis as Scope)[SLOT]?.runtime
  if (!runtime) throw new Error("Realtime unavailable")
  return runtime
}
