import "server-only"

import type { Db } from "mongodb"
import { MongoRateLimitAdapter } from "@/lib/security/rate-limit/mongo-adapter"
import type { RateLimitPolicyDefinition } from "@/lib/security/rate-limit/policies"
import {
  compositeRateKey,
  networkRateKey,
  principalRateKey,
} from "@/lib/security/rate-limit/types"
import type { SocketIdentity } from "@/lib/security/socket-authority"

const policy = (
  policyId: string,
  dimension: RateLimitPolicyDefinition["dimension"],
  limit: number,
  windowMs = 60_000
): RateLimitPolicyDefinition =>
  Object.freeze({ policyId, dimension, limit, windowMs, version: "v1" })

export const SOCKET_TICKET_POLICIES = Object.freeze([
  policy("RL-SOCKET-TICKET-USER-MINUTE", "principal", 10),
  policy("RL-SOCKET-TICKET-USER-HOUR", "principal", 60, 3_600_000),
  policy("RL-SOCKET-TICKET-SESSION-MINUTE", "credential_action", 10),
  policy("RL-SOCKET-TICKET-SESSION-HOUR", "credential_action", 60, 3_600_000),
  policy("RL-SOCKET-TICKET-NETWORK-MINUTE", "network", 100),
  policy("RL-SOCKET-TICKET-NETWORK-HOUR", "network", 1000, 3_600_000),
  policy("RL-SOCKET-TICKET-GLOBAL", "global_emergency", 10_000, 3_600_000),
])
export const SOCKET_ROOM_POLICIES = Object.freeze([
  policy("RL-SOCKET-ROOM-USER", "principal", 30),
  policy("RL-SOCKET-ROOM-SESSION", "credential_action", 30),
  policy("RL-SOCKET-ROOM-CONNECTION", "target_action", 30),
  policy("RL-SOCKET-ROOM-NETWORK", "network", 300),
  policy("RL-SOCKET-ROOM-GLOBAL", "global_emergency", 3000),
])
export const SOCKET_HANDSHAKE_POLICIES = Object.freeze([
  policy("RL-SOCKET-HANDSHAKE-NETWORK", "network", 120),
  policy("RL-SOCKET-HANDSHAKE-GLOBAL", "global_emergency", 3000),
])
export const SOCKET_PRESENCE_POLICIES = Object.freeze([
  policy("RL-SOCKET-PRESENCE-USER", "principal", 120),
  policy("RL-SOCKET-PRESENCE-CONNECTION", "target_action", 20),
  policy("RL-SOCKET-PRESENCE-NETWORK", "network", 1200),
])
export function socketSessionRateKey(
  identity: SocketIdentity,
  key: string
): string {
  return compositeRateKey(
    "socket_session",
    [identity.userId, identity.sessionId],
    key
  )
}
export function createSocketLimiters(db: Db, key: string) {
  const room = new MongoRateLimitAdapter(db, SOCKET_ROOM_POLICIES, key)
  const presence = new MongoRateLimitAdapter(db, SOCKET_PRESENCE_POLICIES, key)
  const handshake = new MongoRateLimitAdapter(
    db,
    SOCKET_HANDSHAKE_POLICIES,
    key
  )
  return Object.freeze({
    ticket: new MongoRateLimitAdapter(db, SOCKET_TICKET_POLICIES, key),
    presence: (
      identity: SocketIdentity,
      network: string,
      connectionId: string
    ) =>
      presence.checkAndConsume({
        action: "conversation.presence.set",
        principalKey: principalRateKey(identity.userId, key),
        networkKey: networkRateKey(network, key),
        targetKey: compositeRateKey("socket_connection", [connectionId], key),
        cost: 1,
        now: new Date(),
        policyVersion: "v1",
      }),
    room: (identity: SocketIdentity, network: string, connectionId: string) =>
      room.checkAndConsume({
        action: "socket.room",
        principalKey: principalRateKey(identity.userId, key),
        networkKey: networkRateKey(network, key),
        credentialKey: socketSessionRateKey(identity, key),
        targetKey: compositeRateKey("socket_connection", [connectionId], key),
        cost: 1,
        now: new Date(),
        policyVersion: "v1",
      }),
    handshake: (network: string) =>
      handshake.checkAndConsume({
        action: "socket.handshake",
        networkKey: networkRateKey(network, key),
        cost: 1,
        now: new Date(),
        policyVersion: "v1",
      }),
  })
}
