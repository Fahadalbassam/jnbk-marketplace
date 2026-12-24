import "server-only"

import type { Db, Filter } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"
import type { ConversationParticipantRecord } from "@/lib/domain/conversations/types"
import {
  mapParticipantDocumentToRecord,
  mapParticipantRecordToDocument,
  type ConversationParticipantDocument,
} from "@/lib/db/repositories/conversation-participant-document"
import {
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"

export type ConversationParticipantRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export type ParticipantInboxCursor = Readonly<{
  lastActivityAt: Date
  conversationId: string
}>

export class ConversationParticipantRepository {
  private readonly collectionName: string

  constructor(private readonly deps: ConversationParticipantRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "conversation_participants"
  }

  private collection() {
    return this.deps.db.collection<ConversationParticipantDocument>(
      this.collectionName
    )
  }

  async findActiveByConversationAndUser(
    ctx: RepositoryContext,
    conversationId: string,
    userId: InternalUserId
  ): Promise<RepositoryResult<ConversationParticipantRecord | null>> {
    try {
      const document = await this.collection().findOne(
        { conversationId, userId, status: "active" },
        { session: ctx.session }
      )
      return repositorySuccess(
        document ? mapParticipantDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Participant read failed")
    }
  }

  async findByConversation(
    ctx: RepositoryContext,
    conversationId: string
  ): Promise<RepositoryResult<readonly ConversationParticipantRecord[]>> {
    try {
      const documents = await this.collection()
        .find({ conversationId }, { session: ctx.session })
        .toArray()
      return repositorySuccess(
        Object.freeze(documents.map(mapParticipantDocumentToRecord))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Participant list failed")
    }
  }

  async listInbox(
    ctx: RepositoryContext,
    userId: InternalUserId,
    input: Readonly<{
      limit: number
      cursor: ParticipantInboxCursor | null
    }>
  ): Promise<
    RepositoryResult<{
      items: readonly ConversationParticipantRecord[]
      nextCursor: ParticipantInboxCursor | null
      hasMore: boolean
    }>
  > {
    const filter: Filter<ConversationParticipantDocument> = {
      userId,
      status: "active",
    }
    if (input.cursor) {
      filter.$or = [
        { lastActivityAt: { $lt: input.cursor.lastActivityAt } },
        {
          lastActivityAt: input.cursor.lastActivityAt,
          conversationId: { $lt: input.cursor.conversationId },
        },
      ]
    }
    try {
      const documents = await this.collection()
        .find(filter, { session: ctx.session })
        .sort({ lastActivityAt: -1, conversationId: -1 })
        .limit(input.limit + 1)
        .toArray()
      const hasMore = documents.length > input.limit
      const page = hasMore ? documents.slice(0, input.limit) : documents
      const items = Object.freeze(page.map(mapParticipantDocumentToRecord))
      const last = items.at(-1)
      const nextCursor =
        hasMore && last
          ? Object.freeze({
              lastActivityAt: last.lastActivityAt,
              conversationId: last.conversationId,
            })
          : null
      return repositorySuccess(Object.freeze({ items, nextCursor, hasMore }))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Inbox list failed")
    }
  }

  async insertMany(
    ctx: RepositoryContext,
    records: readonly ConversationParticipantRecord[]
  ): Promise<RepositoryResult<readonly ConversationParticipantRecord[]>> {
    if (records.length === 0) {
      return repositorySuccess(Object.freeze([]))
    }
    try {
      await this.collection().insertMany(
        records.map(mapParticipantRecordToDocument),
        { session: ctx.session }
      )
      return repositorySuccess(records)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Participant already exists")
      }
      return repositoryFailure("UNAVAILABLE", "Participant insert failed")
    }
  }

  async updateActivityAndUnread(
    ctx: RepositoryContext,
    participantId: string,
    expectedVersion: number,
    update: Readonly<{
      lastActivityAt: Date
      unreadCount: number
      version: number
    }>
  ): Promise<RepositoryResult<ConversationParticipantRecord>> {
    try {
      const result = await this.collection().findOneAndUpdate(
        { _id: participantId, version: expectedVersion },
        {
          $set: {
            lastActivityAt: update.lastActivityAt,
            unreadCount: update.unreadCount,
            version: update.version,
          },
        },
        { session: ctx.session, returnDocument: "after" }
      )
      if (!result) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Participant version conflict"
        )
      }
      return repositorySuccess(mapParticipantDocumentToRecord(result))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Participant update failed")
    }
  }

  async advanceReadSequence(
    ctx: RepositoryContext,
    participantId: string,
    expectedVersion: number,
    update: Readonly<{
      lastReadSequence: number
      unreadCount: number
      version: number
    }>
  ): Promise<RepositoryResult<ConversationParticipantRecord>> {
    try {
      const result = await this.collection().findOneAndUpdate(
        {
          _id: participantId,
          version: expectedVersion,
          lastReadSequence: { $lt: update.lastReadSequence },
        },
        {
          $set: {
            lastReadSequence: update.lastReadSequence,
            unreadCount: update.unreadCount,
            version: update.version,
          },
        },
        { session: ctx.session, returnDocument: "after" }
      )
      if (!result) {
        const existing = await this.collection().findOne(
          { _id: participantId },
          { session: ctx.session }
        )
        if (!existing) {
          return repositoryFailure("NOT_FOUND", "Participant not found")
        }
        if (existing.lastReadSequence >= update.lastReadSequence) {
          return repositorySuccess(mapParticipantDocumentToRecord(existing))
        }
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Participant version conflict"
        )
      }
      return repositorySuccess(mapParticipantDocumentToRecord(result))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Read sequence update failed")
    }
  }

  async incrementUnreadForOthers(
    ctx: RepositoryContext,
    conversationId: string,
    senderUserId: InternalUserId,
    at: Date
  ): Promise<RepositoryResult<number>> {
    try {
      const result = await this.collection().updateMany(
        {
          conversationId,
          status: "active",
          userId: { $ne: senderUserId },
        },
        {
          $inc: { unreadCount: 1, version: 1 },
          $set: { lastActivityAt: at },
        },
        { session: ctx.session }
      )
      return repositorySuccess(result.modifiedCount)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Unread increment failed")
    }
  }
}
