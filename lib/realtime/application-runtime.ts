import "server-only"
import { randomUUID } from "node:crypto"
import { fingerprintIdempotencyKey } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  consumeConversationCommandLimit,
  consumeSocketMutationLimit,
} from "@/lib/security/conversation-command-rate-limit"
import {
  socketSendCommandSchema,
  socketReadCommandSchema,
} from "@/lib/contracts/realtime/socket-v1"

import { loadConfig } from "@/lib/config/load-config"
import { closeMongo, connectMongo } from "@/lib/db/client"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { SocketTicketReplayRepository } from "@/lib/db/repositories/socket-ticket-replay.repository"
import { ConversationRealtimeOutboxRepository } from "@/lib/db/repositories/conversation-realtime-outbox.repository"
import { CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION } from "@/lib/domain/conversations/realtime-delivery-policy"
import { createConversationApplication } from "@/lib/api/v1/conversation-route"
import {
  getConversationDetail,
  sendMessage,
  advanceReadReceipt,
  SEND_MESSAGE_OPERATION,
  READ_RECEIPT_OPERATION,
  projectConversationRealtimeEvent,
} from "@/lib/services/conversations/conversation-application"
import {
  newSocketTicketClaims,
  signSocketTicket,
  verifySocketTicket,
} from "@/lib/security/socket-ticket"
import {
  socketRepositoryContext,
  validateSocketAuthority,
} from "@/lib/security/socket-authority"
import { createSocketLimiters } from "@/lib/security/socket-rate-limit"
import { deriveClientNetwork } from "@/lib/security/request-origin"
import { validateSocketOrigin } from "@/lib/security/socket-origin"
import type { RealtimeRuntime } from "@/lib/realtime/runtime-port"
import { parseStrictJsonObjectFromText } from "@/lib/api/v1/strict-json-object"

export async function createRealtimeApplicationRuntime(): Promise<RealtimeRuntime> {
  const config = loadConfig()
  const client = await connectMongo()
  try {
    const db = client.db(config.mongodb.dbName)
    const required = new Set([
      "uq_rate_counter_bucket",
      "uq_rate_replay_key",
      "ix_rate_replay_expiry",
      "ttl_rate_purge",
      "uq_notifications_event_consumer",
      "ix_notifications_delivery",
      "ttl_notifications_purge",
    ])
    for (const collection of ["rate_limit_state", "notifications"]) {
      const actual = await db.collection(collection).listIndexes().toArray()
      for (const expected of INDEX_MANIFEST.filter(
        (row) => row.collection === collection && required.has(row.name)
      )) {
        const found = actual.find((row) => row.name === expected.name)
        if (
          !found ||
          JSON.stringify(found.key) !== JSON.stringify(expected.keys) ||
          Boolean(found.unique) !== Boolean(expected.unique) ||
          JSON.stringify(found.partialFilterExpression) !==
            JSON.stringify(expected.partialFilterExpression) ||
          found.expireAfterSeconds !== expected.expireAfterSeconds
        )
          throw new Error("Realtime persistence indexes unavailable")
      }
    }
    const outbox = new ConversationRealtimeOutboxRepository({
      db,
      retentionPolicyVersion: CONVERSATION_REALTIME_DELIVERY_POLICY_VERSION,
    })
    const replay = new SocketTicketReplayRepository({
      db,
      keyMaterial: config.socket.ticketSecret,
    })
    const limits = createSocketLimiters(
      db,
      config.requestSecurity.rateLimitKeyMaterial
    )
    const application = await createConversationApplication({ config })
    let draining = false
    const originAllowed = (headers: Headers) =>
      validateSocketOrigin(config, headers)
    const runtime: RealtimeRuntime = {
      allowedOrigins: Object.freeze([...config.socket.allowedOrigins]),
      ticketLimiter: limits.ticket,
      isDraining: () => draining,
      drain: () => {
        draining = true
      },
      close: closeMongo,
      validOrigin: originAllowed,
      validPacketJson: (text) =>
        parseStrictJsonObjectFromText(`{"packet":${text}}`, {
          maxBytes: 16_400,
          maxDepth: 6,
          maxNodes: 64,
          maxKeysPerObject: 12,
          maxArrayLength: 5,
          maxStringLength: 8192,
          maxNumericTokenLength: 16,
        }).ok,
      allowRequest: async (headers) =>
        !draining &&
        originAllowed(headers) &&
        (
          await limits.handshake(
            deriveClientNetwork(headers, config.requestSecurity.trustedProxy)
              .networkDigest
          )
        ).outcome === "allowed",
      authenticate: async (ticket, headers) => {
        if (draining || !originAllowed(headers))
          throw new Error("SOCKET_TICKET_INVALID")
        const claims = await verifySocketTicket(config.socket, ticket)
        if (!(await replay.consume(claims)))
          throw new Error("SOCKET_TICKET_INVALID")
        const identity = Object.freeze({
          userId: claims.sub,
          sessionId: claims.sid,
          securityVersion: claims.securityVersion,
        })
        if (!(await validateSocketAuthority(db, config, identity)))
          throw new Error("SOCKET_TICKET_INVALID")
        return Object.freeze({
          ...identity,
          networkDigest: deriveClientNetwork(
            headers,
            config.requestSecurity.trustedProxy
          ).networkDigest,
        })
      },
      mint: async (auth) => {
        const identity = {
          userId: auth.principal.userId,
          sessionId: auth.webSession.sessionId,
          securityVersion: auth.securityVersion,
        }
        if (draining || !(await validateSocketAuthority(db, config, identity)))
          throw new Error("SOCKET_TICKET_INVALID")
        if (draining) throw new Error("DEPENDENCY_UNAVAILABLE")
        const claims = newSocketTicketClaims(config.socket, identity)
        const ticket = await signSocketTicket(config.socket, claims)
        await replay.reserve(claims)
        if (draining) throw new Error("DEPENDENCY_UNAVAILABLE")
        return ticket
      },
      current: (identity) => validateSocketAuthority(db, config, identity),
      command: async (identity, name, envelope) => {
        const base = {
          requestId: randomUUID(),
          serverTime: new Date().toISOString(),
          clientEventId: envelope.command.clientEventId,
        }
        if (draining || !(await validateSocketAuthority(db, config, identity)))
          return { ...base, status: "rejected", code: "AUTHORIZATION_DENIED" }
        const send = name === "message.send.v1"
        const genericLimit = await consumeSocketMutationLimit(config, {
          userId: identity.userId,
          networkDigest: identity.networkDigest,
          operation: send ? SEND_MESSAGE_OPERATION : READ_RECEIPT_OPERATION,
          kind: send ? "send" : "read",
        })
        if (genericLimit.outcome !== "allowed")
          return {
            ...base,
            status: "rejected",
            code:
              genericLimit.outcome === "limited"
                ? "RATE_LIMITED"
                : "DEPENDENCY_UNAVAILABLE",
          }
        const limit = await consumeConversationCommandLimit(config, {
          userId: identity.userId,
          networkDigest: identity.networkDigest,
          conversationId: envelope.command.conversationId,
          operation: send ? SEND_MESSAGE_OPERATION : READ_RECEIPT_OPERATION,
          kind: send ? "send" : "read",
        })
        if (limit.outcome !== "allowed")
          return {
            ...base,
            status: "rejected",
            code:
              limit.outcome === "limited"
                ? "RATE_LIMITED"
                : "DEPENDENCY_UNAVAILABLE",
          }
        const ctx = socketRepositoryContext(identity)
        const key = fingerprintIdempotencyKey(envelope.idempotencyKey, config)
        const result = send
          ? await sendMessage(
              ctx,
              socketSendCommandSchema.parse(envelope).command,
              key,
              application
            )
          : await advanceReadReceipt(
              ctx,
              socketReadCommandSchema.parse(envelope).command,
              key,
              application
            )
        return result.ok
          ? { ...base, status: "accepted", result: result.value }
          : { ...base, status: "rejected", code: result.code }
      },
      ephemeralActor: async (identity, conversationId) => {
        if (draining || !(await validateSocketAuthority(db, config, identity)))
          return null
        const result = await getConversationDetail(
          socketRepositoryContext(identity),
          conversationId,
          application
        )
        if (!result.ok || result.value.state !== "active") return null
        const actor = result.value.participants.find(
          (row) => row.role !== result.value.counterpart.role
        )
        return actor
          ? {
              role: actor.role,
              displayName: actor.displayName,
              avatarUrl: actor.avatarUrl,
            }
          : null
      },
      typingLimit: (identity, conversationId) =>
        consumeConversationCommandLimit(config, {
          userId: identity.userId,
          networkDigest: identity.networkDigest,
          conversationId,
          operation: "conversation.typing.set",
          kind: "typing",
        }),
      presenceLimit: (identity, connectionId) =>
        limits.presence(identity, identity.networkDigest, connectionId),
      roomVersion: async (identity, conversationId) => {
        if (draining || !(await validateSocketAuthority(db, config, identity)))
          return null
        const result = await getConversationDetail(
          socketRepositoryContext(identity),
          conversationId,
          application
        )
        if (!result.ok && result.code === "DEPENDENCY_UNAVAILABLE")
          throw new Error("DEPENDENCY_UNAVAILABLE")
        return result.ok ? result.value.version : null
      },
      roomLimit: (identity, connectionId) =>
        limits.room(identity, identity.networkDigest, connectionId),
      claim: (worker) =>
        draining ? Promise.resolve(null) : outbox.claimDue(worker),
      currentClaim: (worker, claim) => outbox.isClaimCurrent(worker, claim),
      sent: (worker, claim) => outbox.markSent(worker, claim),
      failed: (worker, claim, terminal) =>
        outbox.recordFailure(worker, claim, terminal),
      recipients: async (claim) => {
        const ctx = socketRepositoryContext({
          userId: claim.event.actor.id,
          sessionId: "unused",
          securityVersion: 1,
        })
        const result = await application.participants.findByConversation(
          ctx,
          claim.recipientKey
        )
        if (!result.ok) throw new Error("DEPENDENCY_UNAVAILABLE")
        return result.value.length === 2 &&
          result.value.every((row) => row.status === "active")
          ? result.value.map((row) => row.userId)
          : []
      },
      project: async (identity, claim) => {
        if (draining || !(await validateSocketAuthority(db, config, identity)))
          return null
        try {
          const result = await projectConversationRealtimeEvent(
            socketRepositoryContext(identity),
            claim,
            application
          )
          if (!result.ok && result.code === "DEPENDENCY_UNAVAILABLE")
            throw new Error("DEPENDENCY_UNAVAILABLE")
          return result.ok ? result.value : null
        } catch (error) {
          if (
            error instanceof RangeError &&
            error.message === "SOCKET_PROJECTION_BOUNDED"
          )
            return "http_recovery_required"
          throw error
        }
      },
    }
    return Object.freeze(runtime)
  } catch (error) {
    await closeMongo().catch(() => undefined)
    throw error
  }
}
