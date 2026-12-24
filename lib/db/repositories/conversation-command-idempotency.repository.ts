import "server-only"

import type { Db } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export const CONVERSATION_COMMAND_IDEMPOTENCY_RECORD_TYPE =
  "conversation_command_v1" as const

export type ConversationCommandSafeResponseRef =
  | Readonly<{
      resultKind: "conversation_started"
      conversationId: string
      version: number
      statusCode: 201
    }>
  | Readonly<{
      resultKind: "message_created"
      clientEventId: string
      messageId: string
      conversationId: string
      eventId: string
      committedAt: string
      version: number
      statusCode: 201
    }>
  | Readonly<{
      resultKind: "read_receipt_advanced"
      clientEventId: string
      conversationId: string
      throughMessageId: string
      throughSequence: number
      unreadCount: number
      version: number
      statusCode: 200
    }>

export type ConversationCommandIdempotencyRecord = Readonly<{
  recordId: string
  actorUserId: InternalUserId
  operation: string
  keyFingerprint: string
  requestDigest: string
  resourceId: string
  state: "IN_PROGRESS" | "COMPLETED"
  safeResponseRef: ConversationCommandSafeResponseRef | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

type ConversationCommandIdempotencyDocument = Readonly<{
  _id: string
  actorUserId: InternalUserId
  operation: string
  keyFingerprint: string
  requestDigest: string
  resourceId: string
  state: "IN_PROGRESS" | "COMPLETED"
  statusCode: number | null
  resourceVersion: number | null
  recordType: typeof CONVERSATION_COMMAND_IDEMPOTENCY_RECORD_TYPE
  schemaVersion: 1
  safeResponseRef: ConversationCommandSafeResponseRef | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

const PROJECTION = {
  _id: 1,
  actorUserId: 1,
  operation: 1,
  keyFingerprint: 1,
  requestDigest: 1,
  resourceId: 1,
  state: 1,
  recordType: 1,
  schemaVersion: 1,
  safeResponseRef: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const

function mapRecord(
  document: ConversationCommandIdempotencyDocument
): ConversationCommandIdempotencyRecord | null {
  if (
    document.recordType !== CONVERSATION_COMMAND_IDEMPOTENCY_RECORD_TYPE ||
    document.schemaVersion !== 1 ||
    (document.state !== "IN_PROGRESS" && document.state !== "COMPLETED")
  ) {
    return null
  }
  return Object.freeze({
    recordId: document._id,
    actorUserId: document.actorUserId,
    operation: document.operation,
    keyFingerprint: document.keyFingerprint,
    requestDigest: document.requestDigest,
    resourceId: document.resourceId,
    state: document.state,
    safeResponseRef: document.safeResponseRef,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    version: document.version,
  })
}

export class ConversationCommandIdempotencyRepository {
  constructor(
    private readonly deps: Readonly<{
      db: Db
      collectionName?: string
      now?: () => Date
    }>
  ) {}

  private collection() {
    return this.deps.db.collection<ConversationCommandIdempotencyDocument>(
      this.deps.collectionName ?? "unsafe_command_idempotency"
    )
  }

  async findByScope(
    context: RepositoryContext,
    input: Readonly<{
      actorUserId: InternalUserId
      operation: string
      keyFingerprint: string
    }>
  ): Promise<RepositoryResult<ConversationCommandIdempotencyRecord | null>> {
    try {
      const document = await this.collection().findOne(
        {
          actorUserId: input.actorUserId,
          operation: input.operation,
          keyFingerprint: input.keyFingerprint,
        },
        { projection: PROJECTION, session: context.session }
      )
      if (!document) return repositorySuccess(null)
      const mapped = mapRecord(document)
      return mapped
        ? repositorySuccess(mapped)
        : repositoryFailure("VALIDATION_FAILED", "Idempotency record invalid")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Idempotency read unavailable")
    }
  }

  async claim(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      recordId: string
      actorUserId: InternalUserId
      operation: string
      keyFingerprint: string
      requestDigest: string
      resourceId: string
    }>
  ): Promise<RepositoryResult<ConversationCommandIdempotencyRecord>> {
    assertTransactionalRepositoryContext(context)
    const now = (this.deps.now ?? (() => new Date()))()
    const document: ConversationCommandIdempotencyDocument = Object.freeze({
      _id: input.recordId,
      actorUserId: input.actorUserId,
      operation: input.operation,
      keyFingerprint: input.keyFingerprint,
      requestDigest: input.requestDigest,
      resourceId: input.resourceId,
      state: "IN_PROGRESS",
      statusCode: null,
      resourceVersion: null,
      recordType: CONVERSATION_COMMAND_IDEMPOTENCY_RECORD_TYPE,
      schemaVersion: 1,
      safeResponseRef: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    })
    try {
      const result = await this.collection().insertOne(document, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Idempotency claim uncertain"
        )
      }
      return repositorySuccess(mapRecord(document)!)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Idempotency scope already exists"
          )
        : repositoryFailure("UNAVAILABLE", "Idempotency claim unavailable")
    }
  }

  async complete(
    context: TransactionalRepositoryContext,
    record: ConversationCommandIdempotencyRecord,
    safeResponseRef: ConversationCommandSafeResponseRef
  ): Promise<RepositoryResult<ConversationCommandIdempotencyRecord>> {
    assertTransactionalRepositoryContext(context)
    const now = (this.deps.now ?? (() => new Date()))()
    try {
      const document = await this.collection().findOneAndUpdate(
        {
          _id: record.recordId,
          actorUserId: record.actorUserId,
          operation: record.operation,
          keyFingerprint: record.keyFingerprint,
          requestDigest: record.requestDigest,
          resourceId: record.resourceId,
          recordType: CONVERSATION_COMMAND_IDEMPOTENCY_RECORD_TYPE,
          schemaVersion: 1,
          state: "IN_PROGRESS",
          safeResponseRef: null,
          version: record.version,
        },
        {
          $set: {
            state: "COMPLETED",
            safeResponseRef,
            statusCode: safeResponseRef.statusCode,
            resourceVersion: safeResponseRef.version,
            updatedAt: now,
            version: record.version + 1,
          },
        },
        {
          projection: PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      if (!document) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Idempotency completion conflict"
        )
      }
      const mapped = mapRecord(document)
      return mapped
        ? repositorySuccess(mapped)
        : repositoryFailure("VALIDATION_FAILED", "Idempotency record invalid")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Idempotency completion unavailable"
      )
    }
  }
}
