import "server-only"

import type { Db } from "mongodb"
import {
  parseManagedClientBriefSubmission,
  type ManagedClientBriefSubmission,
} from "@/lib/domain/services/requirements/persistence"
import { requireCondition } from "@/lib/domain/services/requirements/definitions"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  CLIENT_BRIEF_SUBMISSION_PROJECTION,
  mapClientBriefSubmissionDocumentToRecord,
  mapClientBriefSubmissionToDocument,
  type ClientBriefSubmissionDocument,
  type ClientBriefSubmissionRecord,
} from "@/lib/db/repositories/client-brief-submission-document"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  parseInternalOwnerId,
  parseLowercaseUuid,
} from "@/lib/db/repositories/service-persistence"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export type ClientBriefSubmissionRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class ClientBriefSubmissionRepository {
  async findManagedByOwner(
    context: RepositoryContext,
    briefId: string,
    submissionId: string
  ): Promise<ManagedClientBriefSubmission | null> {
    const raw = await this.deps.db.collection(this.collectionName).findOne(
      {
        _id: submissionId as never,
        schemaVersion: 2,
        briefId,
        buyerUserId: context.actorUserId,
        deletionState: "active",
        deletedAt: null,
      },
      { session: context.session }
    )
    return raw ? parseManagedClientBriefSubmission(raw) : null
  }
  async insertManaged(
    context: TransactionalRepositoryContext,
    record: ManagedClientBriefSubmission
  ): Promise<void> {
    assertTransactionalRepositoryContext(context)
    const value = parseManagedClientBriefSubmission(record)
    requireCondition(value.buyerUserId === context.actorUserId)
    const result = await this.deps.db
      .collection(this.collectionName)
      .insertOne(value as never, { session: context.session })
    requireCondition(result.acknowledged, "WRITE_OUTCOME_UNCERTAIN")
  }

  private readonly collectionName: string

  constructor(private readonly deps: ClientBriefSubmissionRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "client_brief_submissions"
  }

  private collection() {
    return this.deps.db.collection<ClientBriefSubmissionDocument>(
      this.collectionName
    )
  }

  async insertSubmission(
    context: TransactionalRepositoryContext,
    record: ClientBriefSubmissionRecord
  ): Promise<RepositoryResult<ClientBriefSubmissionRecord>> {
    assertTransactionalRepositoryContext(context)
    let document: ClientBriefSubmissionDocument
    try {
      document = mapClientBriefSubmissionToDocument(record)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Client Brief submission is invalid"
      )
    }
    if (document.deletionState !== "active" || document.deletedAt !== null) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Client Brief submission initial retention state is invalid"
      )
    }
    try {
      const result = await this.collection().insertOne(document, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Client Brief submission outcome is uncertain"
        )
      }
      return repositorySuccess(
        mapClientBriefSubmissionDocumentToRecord(document)
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Client Brief submission identity conflict"
        )
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Client Brief submission is invalid"
        )
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Client Brief submission unavailable"
      )
    }
  }

  async findByBuyerAndId(
    context: RepositoryContext,
    input: Readonly<{
      buyerUserId: InternalUserId
      briefId: string
      submissionId: string
    }>
  ): Promise<RepositoryResult<ClientBriefSubmissionRecord | null>> {
    try {
      const document = await this.collection().findOne(
        {
          _id: parseLowercaseUuid(
            input.submissionId,
            "Client Brief submissionId"
          ),
          briefId: parseLowercaseUuid(input.briefId, "Client Brief briefId"),
          buyerUserId: parseInternalOwnerId(
            input.buyerUserId,
            "Client Brief buyerUserId"
          ),
          schemaVersion: 1,
          deletionState: "active",
          deletedAt: null,
        },
        {
          projection: CLIENT_BRIEF_SUBMISSION_PROJECTION,
          session: context.session,
        }
      )
      return repositorySuccess(
        document ? mapClientBriefSubmissionDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Client Brief submission read unavailable"
      )
    }
  }

  async listByBuyerAndPublication(
    context: RepositoryContext,
    input: Readonly<{
      buyerUserId: InternalUserId
      publicationId: string
      before?: Readonly<{ createdAt: Date; submissionId: string }>
      limit?: number
    }>
  ): Promise<RepositoryResult<readonly ClientBriefSubmissionRecord[]>> {
    try {
      const limit = input.limit ?? 20
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Client Brief submission list limit is invalid"
        )
      }
      if (
        input.before !== undefined &&
        (!(input.before.createdAt instanceof Date) ||
          !Number.isFinite(input.before.createdAt.getTime()))
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Client Brief submission cursor is invalid"
        )
      }
      const documents = await this.collection()
        .find(
          {
            buyerUserId: parseInternalOwnerId(
              input.buyerUserId,
              "Client Brief submission buyerUserId"
            ),
            publicationId: parseLowercaseUuid(
              input.publicationId,
              "Client Brief publicationId"
            ),
            ...(input.before
              ? {
                  $or: [
                    { createdAt: { $lt: input.before.createdAt } },
                    {
                      createdAt: input.before.createdAt,
                      _id: {
                        $gt: parseLowercaseUuid(
                          input.before.submissionId,
                          "Client Brief submission cursor"
                        ),
                      },
                    },
                  ],
                }
              : {}),
            schemaVersion: 1,
            deletionState: "active",
            deletedAt: null,
          },
          {
            projection: CLIENT_BRIEF_SUBMISSION_PROJECTION,
            session: context.session,
          }
        )
        .sort({ createdAt: -1, _id: 1 })
        .hint("ix_client_brief_submissions_publication_created")
        .limit(limit)
        .toArray()
      return repositorySuccess(
        Object.freeze(documents.map(mapClientBriefSubmissionDocumentToRecord))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Client Brief submission list unavailable"
      )
    }
  }
}
