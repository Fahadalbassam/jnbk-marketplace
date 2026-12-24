import "server-only"

import { createHash, randomUUID } from "node:crypto"

import type { Db } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export const CONVERSATION_AUDIT_ACTIONS = [
  "conversation.created",
  "message.created",
  "message.read",
] as const

export type ConversationAuditAction =
  (typeof CONVERSATION_AUDIT_ACTIONS)[number]

export type ConversationAuditEventRecord = Readonly<{
  eventId: string
  actionCode: ConversationAuditAction
  conversationId: string
  actorUserId: InternalUserId
  targetMessageId: string | null
  targetSequence: number | null
  version: number | null
  createdAt: Date
}>

type ConversationAuditDocument = Readonly<{
  _id: string
  schemaVersion: 1
  sourceSystem: "jnbk_conversations_v1"
  sourceEventDigest: string
  targetType: "conversation" | "message"
  targetId: string
  actorType: "user"
  actorId: InternalUserId
  actionCode: ConversationAuditAction
  resultCode: "SUCCEEDED"
  requestId: string
  correlationId: string
  conversationId: string
  targetMessageId: string | null
  targetSequence: number | null
  version: number | null
  createdAt: Date
  purgeAfter: null
}>

export type ConversationAuditRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
  now?: () => Date
}>

export class ConversationAuditRepository {
  private readonly collectionName: string
  private readonly now: () => Date

  constructor(private readonly deps: ConversationAuditRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "audit_events"
    this.now = deps.now ?? (() => new Date())
  }

  private collection() {
    return this.deps.db.collection<ConversationAuditDocument>(
      this.collectionName
    )
  }

  async matchesRealtimeSource(
    ctx: RepositoryContext,
    input: Readonly<{
      eventId: string
      actionCode: "message.created" | "message.read"
      conversationId: string
      actorUserId: string
      messageId: string
      sequence: number
      version: number
      createdAt: Date
    }>
  ): Promise<boolean> {
    return (
      (await this.collection().countDocuments(
        {
          _id: input.eventId,
          sourceSystem: "jnbk_conversations_v1",
          resultCode: "SUCCEEDED",
          actionCode: input.actionCode,
          conversationId: input.conversationId,
          actorId: input.actorUserId as InternalUserId,
          targetMessageId: input.messageId,
          targetSequence: input.sequence,
          version: input.version,
          createdAt: input.createdAt,
        },
        { limit: 1, session: ctx.session }
      )) === 1
    )
  }

  async append(
    ctx: TransactionalRepositoryContext,
    input: Readonly<{
      actionCode: ConversationAuditAction
      conversationId: string
      targetMessageId?: string | null
      targetSequence?: number | null
      version?: number | null
    }>
  ): Promise<RepositoryResult<ConversationAuditEventRecord>> {
    assertTransactionalRepositoryContext(ctx)
    const createdAt = this.now()
    const eventId = randomUUID()
    const targetMessageId = input.targetMessageId ?? null
    const targetSequence = input.targetSequence ?? null
    const version = input.version ?? null
    const sourceEventDigest = createHash("sha256")
      .update(
        JSON.stringify({
          eventId,
          actionCode: input.actionCode,
          conversationId: input.conversationId,
          actorId: ctx.actorUserId,
          targetMessageId,
          targetSequence,
          version,
          requestId: ctx.requestId,
          correlationId: ctx.correlationId,
        }),
        "utf8"
      )
      .digest("hex")
    const record: ConversationAuditEventRecord = Object.freeze({
      eventId,
      actionCode: input.actionCode,
      conversationId: input.conversationId,
      actorUserId: ctx.actorUserId,
      targetMessageId,
      targetSequence,
      version,
      createdAt,
    })
    try {
      const result = await this.collection().insertOne(
        {
          _id: record.eventId,
          schemaVersion: 1,
          sourceSystem: "jnbk_conversations_v1",
          sourceEventDigest,
          targetType: targetMessageId ? "message" : "conversation",
          targetId: targetMessageId ?? record.conversationId,
          actorType: "user",
          actorId: record.actorUserId,
          actionCode: record.actionCode,
          resultCode: "SUCCEEDED",
          requestId: ctx.requestId,
          correlationId: ctx.correlationId,
          conversationId: record.conversationId,
          targetMessageId: record.targetMessageId,
          targetSequence: record.targetSequence,
          version: record.version,
          createdAt: record.createdAt,
          purgeAfter: null,
        },
        { session: ctx.session }
      )
      return isAcknowledgedInsertResult(result)
        ? repositorySuccess(record)
        : repositoryFailure("UNCERTAIN_WRITE", "Audit append uncertain")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Audit append failed")
    }
  }
}
