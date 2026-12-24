import "server-only"

import type { Db, Filter } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"
import type { MessageRecord } from "@/lib/domain/conversations/types"
import {
  mapMessageDocumentToRecord,
  mapMessageRecordToDocument,
  type MessageDocument,
} from "@/lib/db/repositories/message-document"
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

export type MessageRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export type MessageListCursor = Readonly<{
  sequence: number
  messageId: string
}>

export class MessageRepository {
  private readonly collectionName: string

  constructor(private readonly deps: MessageRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "messages"
  }

  private collection() {
    return this.deps.db.collection<MessageDocument>(this.collectionName)
  }

  async findById(
    ctx: RepositoryContext,
    messageId: string
  ): Promise<RepositoryResult<MessageRecord | null>> {
    try {
      const document = await this.collection().findOne(
        { _id: messageId },
        { session: ctx.session }
      )
      return repositorySuccess(
        document ? mapMessageDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Message read failed")
    }
  }

  async findByIdForConversation(
    ctx: RepositoryContext,
    conversationId: string,
    messageId: string
  ): Promise<RepositoryResult<MessageRecord | null>> {
    try {
      const document = await this.collection().findOne(
        { _id: messageId, conversationId },
        { session: ctx.session }
      )
      return repositorySuccess(
        document ? mapMessageDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Message read failed")
    }
  }

  async findBySenderCommand(
    ctx: RepositoryContext,
    conversationId: string,
    senderUserId: InternalUserId,
    idempotencyKeyDigest: string
  ): Promise<RepositoryResult<MessageRecord | null>> {
    try {
      const document = await this.collection().findOne(
        { conversationId, senderUserId, idempotencyKeyDigest },
        { session: ctx.session }
      )
      return repositorySuccess(
        document ? mapMessageDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Message idempotency lookup failed"
      )
    }
  }

  async insert(
    ctx: RepositoryContext,
    record: MessageRecord
  ): Promise<RepositoryResult<MessageRecord>> {
    try {
      await this.collection().insertOne(mapMessageRecordToDocument(record), {
        session: ctx.session,
      })
      return repositorySuccess(record)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Message already exists")
      }
      return repositoryFailure("UNAVAILABLE", "Message insert failed")
    }
  }

  async listByConversation(
    ctx: RepositoryContext,
    conversationId: string,
    input: Readonly<{
      limit: number
      cursor: MessageListCursor | null
    }>
  ): Promise<
    RepositoryResult<{
      items: readonly MessageRecord[]
      nextCursor: MessageListCursor | null
      hasMore: boolean
    }>
  > {
    const filter: Filter<MessageDocument> = { conversationId }
    if (input.cursor) {
      filter.$or = [
        { sequence: { $gt: input.cursor.sequence } },
        {
          sequence: input.cursor.sequence,
          _id: { $gt: input.cursor.messageId },
        },
      ]
    }
    try {
      const documents = await this.collection()
        .find(filter, { session: ctx.session })
        .sort({ sequence: 1, _id: 1 })
        .limit(input.limit + 1)
        .toArray()
      const hasMore = documents.length > input.limit
      const page = hasMore ? documents.slice(0, input.limit) : documents
      const items = Object.freeze(page.map(mapMessageDocumentToRecord))
      const last = items.at(-1)
      const nextCursor =
        hasMore && last
          ? Object.freeze({
              sequence: last.sequence,
              messageId: last.messageId,
            })
          : null
      return repositorySuccess(Object.freeze({ items, nextCursor, hasMore }))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Message list failed")
    }
  }

  async countIncomingBetween(
    ctx: RepositoryContext,
    input: Readonly<{
      conversationId: string
      recipientUserId: InternalUserId
      afterSequence: number
      throughSequence: number
    }>
  ): Promise<RepositoryResult<number>> {
    try {
      const count = await this.collection().countDocuments(
        {
          conversationId: input.conversationId,
          senderUserId: { $ne: input.recipientUserId },
          sequence: {
            $gt: input.afterSequence,
            $lte: input.throughSequence,
          },
          state: { $in: ["accepted", "edited"] },
        },
        { session: ctx.session }
      )
      return repositorySuccess(count)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Incoming message count failed")
    }
  }
}
