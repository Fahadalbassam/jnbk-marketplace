import "server-only"

import type { Db, Filter } from "mongodb"

import type { ConversationRecord } from "@/lib/domain/conversations/types"
import {
  mapConversationDocumentToRecord,
  mapConversationRecordToDocument,
  type ConversationDocument,
} from "@/lib/db/repositories/conversation-document"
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

export type ConversationRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class ConversationRepository {
  private readonly collectionName: string

  constructor(private readonly deps: ConversationRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "conversations"
  }

  private collection() {
    return this.deps.db.collection<ConversationDocument>(this.collectionName)
  }

  async findById(
    ctx: RepositoryContext,
    conversationId: string
  ): Promise<RepositoryResult<ConversationRecord | null>> {
    try {
      const document = await this.collection().findOne(
        { _id: conversationId },
        { session: ctx.session }
      )
      return repositorySuccess(
        document ? mapConversationDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Conversation read failed")
    }
  }

  async findActiveByContextAndParticipants(
    ctx: RepositoryContext,
    input: Readonly<{
      contextType: "service"
      contextId: string
      participantSetHash: string
      epoch: number
    }>
  ): Promise<RepositoryResult<ConversationRecord | null>> {
    try {
      const document = await this.collection().findOne(
        {
          contextType: input.contextType,
          contextId: input.contextId,
          participantSetHash: input.participantSetHash,
          epoch: input.epoch,
          state: "active",
        },
        { session: ctx.session }
      )
      return repositorySuccess(
        document ? mapConversationDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Conversation lookup failed")
    }
  }

  async insert(
    ctx: RepositoryContext,
    record: ConversationRecord
  ): Promise<RepositoryResult<ConversationRecord>> {
    try {
      await this.collection().insertOne(
        mapConversationRecordToDocument(record),
        {
          session: ctx.session,
        }
      )
      return repositorySuccess(record)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Conversation already exists"
        )
      }
      return repositoryFailure("UNAVAILABLE", "Conversation insert failed")
    }
  }

  async updateWithVersion(
    ctx: RepositoryContext,
    conversationId: string,
    expectedVersion: number,
    update: Readonly<{
      nextMessageSequence?: number
      lastMessageSequence?: number
      lastMessagePreview?: string | null
      lastMessageAt?: Date | null
      updatedAt: Date
      version: number
    }>
  ): Promise<RepositoryResult<ConversationRecord>> {
    const filter: Filter<ConversationDocument> = {
      _id: conversationId,
      version: expectedVersion,
    }
    const set: Record<string, unknown> = {
      updatedAt: update.updatedAt,
      version: update.version,
    }
    if (update.nextMessageSequence !== undefined) {
      set.nextMessageSequence = update.nextMessageSequence
    }
    if (update.lastMessageSequence !== undefined) {
      set.lastMessageSequence = update.lastMessageSequence
    }
    if (update.lastMessagePreview !== undefined) {
      set.lastMessagePreview = update.lastMessagePreview
    }
    if (update.lastMessageAt !== undefined) {
      set.lastMessageAt = update.lastMessageAt
    }
    try {
      const result = await this.collection().findOneAndUpdate(
        filter,
        { $set: set },
        { session: ctx.session, returnDocument: "after" }
      )
      if (!result) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Conversation version conflict"
        )
      }
      return repositorySuccess(mapConversationDocumentToRecord(result))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Conversation update failed")
    }
  }
}
