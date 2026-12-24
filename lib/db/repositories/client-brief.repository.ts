import "server-only"

import type { Db, Filter } from "mongodb"
import {
  parseManagedClientBrief,
  type ManagedClientBrief,
} from "@/lib/domain/services/requirements/persistence"
import { requireCondition } from "@/lib/domain/services/requirements/definitions"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  CLIENT_BRIEF_PROJECTION,
  mapClientBriefDocumentToRecord,
  mapClientBriefToDocument,
  parseClientBriefAnswers,
  type ClientBriefAnswer,
  type ClientBriefDocument,
  type ClientBriefRecord,
  type ClientBriefState,
} from "@/lib/db/repositories/client-brief-document"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  parseInternalOwnerId,
  parseLowercaseUuid,
  parsePositiveInteger,
  parseSha256,
} from "@/lib/db/repositories/service-persistence"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export type CreateClientBriefInput = Omit<
  ClientBriefRecord,
  "createdAt" | "updatedAt" | "version"
>

export type ClientBriefRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
  now?: () => Date
}>

export type ServerResolvedClientBriefWorkspaceBinding = Readonly<{
  workspaceId: string
  buyerUserId: InternalUserId
  serviceId: string
  publicationId: string
  publicationSnapshotHash: `sha256:${string}`
  workspaceVersion: number
}>

export class ClientBriefRepository {
  async findManagedByOwner(
    context: RepositoryContext,
    briefId: string
  ): Promise<ManagedClientBrief | null> {
    const raw = await this.deps.db.collection(this.collectionName).findOne(
      {
        _id: briefId as never,
        schemaVersion: 2,
        buyerUserId: context.actorUserId,
        deletionState: "active",
        deletedAt: null,
      },
      { session: context.session }
    )
    return raw ? parseManagedClientBrief(raw) : null
  }

  async findManagedByCheckout(
    context: RepositoryContext,
    checkoutSessionId: string
  ): Promise<ManagedClientBrief | null> {
    const raw = await this.deps.db.collection(this.collectionName).findOne(
      {
        schemaVersion: 2,
        buyerUserId: context.actorUserId,
        "binding.checkoutSessionId": checkoutSessionId,
        deletionState: "active",
        deletedAt: null,
      },
      { session: context.session }
    )
    return raw ? parseManagedClientBrief(raw) : null
  }

  async insertManaged(
    context: TransactionalRepositoryContext,
    record: ManagedClientBrief
  ): Promise<void> {
    assertTransactionalRepositoryContext(context)
    const value = parseManagedClientBrief(record)
    requireCondition(
      value.buyerUserId === context.actorUserId &&
        value.state === "DRAFT" &&
        value.version === 1 &&
        value.latestSubmissionId === null
    )
    const result = await this.deps.db
      .collection(this.collectionName)
      .insertOne(value as never, { session: context.session })
    requireCondition(result.acknowledged, "WRITE_OUTCOME_UNCERTAIN")
  }

  async replaceManagedCas(
    context: TransactionalRepositoryContext,
    before: ManagedClientBrief,
    next: ManagedClientBrief
  ): Promise<void> {
    assertTransactionalRepositoryContext(context)
    const value = parseManagedClientBrief(next)
    parseManagedClientBrief(before)
    requireCondition(
      hashCanonicalJson(value.binding) === hashCanonicalJson(before.binding) &&
        value.requirementsDefinitionSnapshotHash ===
          before.requirementsDefinitionSnapshotHash &&
        value.createdAt.getTime() === before.createdAt.getTime() &&
        value.createIdempotencyKeyDigest ===
          before.createIdempotencyKeyDigest &&
        hashCanonicalJson(value.legalHold) ===
          hashCanonicalJson(before.legalHold),
      "STATE_CONFLICT"
    )
    requireCondition(
      before.buyerUserId === context.actorUserId &&
        value.buyerUserId === context.actorUserId &&
        value._id === before._id &&
        value.version === before.version + 1
    )
    const result = await this.deps.db
      .collection(this.collectionName)
      .replaceOne(
        {
          _id: before._id as never,
          schemaVersion: 2,
          buyerUserId: context.actorUserId,
          version: before.version,
          state: before.state,
          latestSubmissionId: before.latestSubmissionId,
          "binding.checkoutSnapshotHash": before.binding.checkoutSnapshotHash,
          deletionState: "active",
          deletedAt: null,
        },
        value as never,
        { session: context.session }
      )
    requireCondition(result.modifiedCount === 1, "VERSION_CONFLICT")
  }

  private readonly collectionName: string
  private readonly now: () => Date

  constructor(private readonly deps: ClientBriefRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "client_briefs"
    this.now = deps.now ?? (() => new Date())
  }

  private collection() {
    return this.deps.db.collection<ClientBriefDocument>(this.collectionName)
  }

  private async classifyBuyerMutationMiss(
    context: RepositoryContext,
    briefId: string,
    buyerUserId: InternalUserId,
    expectedVersion: number
  ): Promise<RepositoryResult<never>> {
    const existing = await this.collection().findOne(
      {
        _id: briefId,
        buyerUserId,
        schemaVersion: 1,
        deletionState: "active",
        deletedAt: null,
      },
      { projection: { _id: 1, version: 1 }, session: context.session }
    )
    if (!existing) {
      return repositoryFailure("NOT_FOUND", "Client Brief was not found")
    }
    return existing.version !== expectedVersion
      ? repositoryFailure("VERSION_CONFLICT", "Client Brief version conflict")
      : repositoryFailure("STATE_CONFLICT", "Client Brief state conflict")
  }

  async insertBrief(
    context: TransactionalRepositoryContext,
    input: CreateClientBriefInput
  ): Promise<RepositoryResult<ClientBriefRecord>> {
    assertTransactionalRepositoryContext(context)
    const now = this.now()
    let document: ClientBriefDocument
    try {
      document = mapClientBriefToDocument({
        ...input,
        createdAt: now,
        updatedAt: now,
        version: 1,
      })
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "Client Brief is invalid")
    }
    if (
      document.state !== "DRAFT" ||
      document.latestSubmissionId !== null ||
      document.latestSubmissionRevision !== 0 ||
      document.externalWorkspaceId !== null ||
      document.deletionState !== "active" ||
      document.deletedAt !== null
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Client Brief initial state is invalid"
      )
    }
    try {
      const result = await this.collection().insertOne(document, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Client Brief creation outcome is uncertain"
        )
      }
      return repositorySuccess(mapClientBriefDocumentToRecord(document))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Client Brief already exists"
        )
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure("VALIDATION_FAILED", "Client Brief is invalid")
      }
      return repositoryFailure("UNAVAILABLE", "Client Brief create unavailable")
    }
  }

  async findByBuyer(
    context: RepositoryContext,
    buyerUserId: InternalUserId,
    briefId: string
  ): Promise<RepositoryResult<ClientBriefRecord | null>> {
    try {
      const document = await this.collection().findOne(
        {
          _id: parseLowercaseUuid(briefId, "Client Brief briefId"),
          buyerUserId: parseInternalOwnerId(
            buyerUserId,
            "Client Brief buyerUserId"
          ),
          schemaVersion: 1,
          deletionState: "active",
          deletedAt: null,
        },
        { projection: CLIENT_BRIEF_PROJECTION, session: context.session }
      )
      return repositorySuccess(
        document ? mapClientBriefDocumentToRecord(document) : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Client Brief read unavailable")
    }
  }

  async listByBuyer(
    context: RepositoryContext,
    input: Readonly<{
      buyerUserId: InternalUserId
      states?: readonly ClientBriefState[]
      serviceId?: string
      before?: Readonly<{ updatedAt: Date; briefId: string }>
      limit?: number
    }>
  ): Promise<RepositoryResult<readonly ClientBriefRecord[]>> {
    try {
      const limit = input.limit ?? 20
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Client Brief list limit is invalid"
        )
      }
      if (input.states) {
        if (input.states.length < 1 || input.states.length > 4) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Client Brief state filter is invalid"
          )
        }
      }
      if (!input.serviceId && input.states?.length !== 1) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Client Brief list requires one indexed state"
        )
      }
      if (input.before) {
        if (
          !(input.before.updatedAt instanceof Date) ||
          !Number.isFinite(input.before.updatedAt.getTime())
        ) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Client Brief cursor is invalid"
          )
        }
      }
      const filter: Filter<ClientBriefDocument> = {
        buyerUserId: parseInternalOwnerId(
          input.buyerUserId,
          "Client Brief buyerUserId"
        ),
        schemaVersion: 1,
        deletionState: "active",
        deletedAt: null,
        ...(input.states ? { state: { $in: [...new Set(input.states)] } } : {}),
        ...(input.serviceId
          ? {
              serviceId: parseLowercaseUuid(
                input.serviceId,
                "Client Brief serviceId"
              ),
            }
          : {}),
        ...(input.before
          ? {
              $or: [
                { updatedAt: { $lt: input.before.updatedAt } },
                {
                  updatedAt: input.before.updatedAt,
                  _id: {
                    $gt: parseLowercaseUuid(
                      input.before.briefId,
                      "Client Brief cursor"
                    ),
                  },
                },
              ],
            }
          : {}),
      }
      const hint = input.serviceId
        ? "ix_client_briefs_service_updated"
        : "ix_client_briefs_buyer_state_updated"
      const documents = await this.collection()
        .find(filter, {
          projection: CLIENT_BRIEF_PROJECTION,
          session: context.session,
        })
        .sort({ updatedAt: -1, _id: 1 })
        .hint(hint)
        .limit(limit)
        .toArray()
      return repositorySuccess(
        Object.freeze(documents.map(mapClientBriefDocumentToRecord))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Client Brief list unavailable")
    }
  }

  async replaceAnswersCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      buyerUserId: InternalUserId
      briefId: string
      expectedVersion: number
      answers: readonly ClientBriefAnswer[]
    }>
  ): Promise<RepositoryResult<ClientBriefRecord>> {
    assertTransactionalRepositoryContext(context)
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Client Brief expectedVersion"
    )
    const current = await this.findByBuyer(
      context,
      input.buyerUserId,
      input.briefId
    )
    if (!current.ok || !current.value) {
      return current.ok
        ? repositoryFailure("NOT_FOUND", "Client Brief was not found")
        : current
    }
    let answers: readonly ClientBriefAnswer[]
    try {
      answers = parseClientBriefAnswers(
        input.answers,
        current.value.briefSchemaSnapshot,
        "Client Brief answers"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Client Brief answers are invalid"
      )
    }
    const briefId = parseLowercaseUuid(input.briefId, "Client Brief briefId")
    const buyerUserId = parseInternalOwnerId(
      input.buyerUserId,
      "Client Brief buyerUserId"
    )
    const result = await this.collection().findOneAndUpdate(
      {
        _id: briefId,
        buyerUserId,
        state: "DRAFT",
        version: expectedVersion,
        schemaVersion: 1,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: { answers, updatedAt: this.now() },
        $inc: { version: 1 },
      },
      {
        projection: CLIENT_BRIEF_PROJECTION,
        returnDocument: "after",
        session: context.session,
      }
    )
    return result
      ? repositorySuccess(mapClientBriefDocumentToRecord(result))
      : this.classifyBuyerMutationMiss(
          context,
          briefId,
          buyerUserId,
          expectedVersion
        )
  }

  async recordSubmissionCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      buyerUserId: InternalUserId
      briefId: string
      expectedVersion: number
      submissionId: string
      revision: number
      expectedLatestSubmissionId?: string | null
    }>
  ): Promise<RepositoryResult<ClientBriefRecord>> {
    assertTransactionalRepositoryContext(context)
    const briefId = parseLowercaseUuid(input.briefId, "Client Brief briefId")
    const buyerUserId = parseInternalOwnerId(
      input.buyerUserId,
      "Client Brief buyerUserId"
    )
    const revision = parsePositiveInteger(
      input.revision,
      "Client Brief submission revision"
    )
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Client Brief expectedVersion"
    )
    const submissionId = parseLowercaseUuid(
      input.submissionId,
      "Client Brief submissionId"
    )
    let expectedLatestSubmissionId: string | null
    try {
      if (revision === 1) {
        if (
          input.expectedLatestSubmissionId !== undefined &&
          input.expectedLatestSubmissionId !== null
        ) {
          throw new TypeError()
        }
        expectedLatestSubmissionId = null
      } else {
        if (
          input.expectedLatestSubmissionId === undefined ||
          input.expectedLatestSubmissionId === null
        ) {
          throw new TypeError()
        }
        expectedLatestSubmissionId = parseLowercaseUuid(
          input.expectedLatestSubmissionId,
          "Client Brief latest submissionId"
        )
        if (expectedLatestSubmissionId === submissionId) {
          throw new TypeError()
        }
      }
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Client Brief submission ordering is invalid"
      )
    }
    const result = await this.collection().findOneAndUpdate(
      {
        _id: briefId,
        buyerUserId,
        state: "DRAFT",
        latestSubmissionId: expectedLatestSubmissionId,
        latestSubmissionRevision: revision - 1,
        externalWorkspaceId: null,
        version: expectedVersion,
        schemaVersion: 1,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: {
          state: "SUBMITTED",
          latestSubmissionId: submissionId,
          latestSubmissionRevision: revision,
          updatedAt: this.now(),
        },
        $inc: { version: 1 },
      },
      {
        projection: CLIENT_BRIEF_PROJECTION,
        returnDocument: "after",
        session: context.session,
      }
    )
    return result
      ? repositorySuccess(mapClientBriefDocumentToRecord(result))
      : this.classifyBuyerMutationMiss(
          context,
          briefId,
          buyerUserId,
          expectedVersion
        )
  }

  async withdrawSubmissionCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      buyerUserId: InternalUserId
      briefId: string
      expectedVersion: number
      latestSubmissionId: string
      latestSubmissionRevision: number
    }>
  ): Promise<RepositoryResult<ClientBriefRecord>> {
    assertTransactionalRepositoryContext(context)
    const briefId = parseLowercaseUuid(input.briefId, "Client Brief briefId")
    const buyerUserId = parseInternalOwnerId(
      input.buyerUserId,
      "Client Brief buyerUserId"
    )
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Client Brief expectedVersion"
    )
    const latestSubmissionId = parseLowercaseUuid(
      input.latestSubmissionId,
      "Client Brief latest submissionId"
    )
    const latestSubmissionRevision = parsePositiveInteger(
      input.latestSubmissionRevision,
      "Client Brief latest submission revision"
    )
    const result = await this.collection().findOneAndUpdate(
      {
        _id: briefId,
        buyerUserId,
        state: "SUBMITTED",
        latestSubmissionId,
        latestSubmissionRevision,
        externalWorkspaceId: null,
        version: expectedVersion,
        schemaVersion: 1,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: { state: "WITHDRAWN", updatedAt: this.now() },
        $inc: { version: 1 },
      },
      {
        projection: CLIENT_BRIEF_PROJECTION,
        returnDocument: "after",
        session: context.session,
      }
    )
    return result
      ? repositorySuccess(mapClientBriefDocumentToRecord(result))
      : this.classifyBuyerMutationMiss(
          context,
          briefId,
          buyerUserId,
          expectedVersion
        )
  }

  async reopenWithdrawnCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      buyerUserId: InternalUserId
      briefId: string
      expectedVersion: number
      latestSubmissionId: string
      latestSubmissionRevision: number
    }>
  ): Promise<RepositoryResult<ClientBriefRecord>> {
    assertTransactionalRepositoryContext(context)
    const briefId = parseLowercaseUuid(input.briefId, "Client Brief briefId")
    const buyerUserId = parseInternalOwnerId(
      input.buyerUserId,
      "Client Brief buyerUserId"
    )
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Client Brief expectedVersion"
    )
    const latestSubmissionId = parseLowercaseUuid(
      input.latestSubmissionId,
      "Client Brief latest submissionId"
    )
    const latestSubmissionRevision = parsePositiveInteger(
      input.latestSubmissionRevision,
      "Client Brief latest submission revision"
    )
    const result = await this.collection().findOneAndUpdate(
      {
        _id: briefId,
        buyerUserId,
        state: "WITHDRAWN",
        latestSubmissionId,
        latestSubmissionRevision,
        externalWorkspaceId: null,
        version: expectedVersion,
        schemaVersion: 1,
        deletionState: "active",
        deletedAt: null,
      },
      {
        $set: { state: "DRAFT", updatedAt: this.now() },
        $inc: { version: 1 },
      },
      {
        projection: CLIENT_BRIEF_PROJECTION,
        returnDocument: "after",
        session: context.session,
      }
    )
    return result
      ? repositorySuccess(mapClientBriefDocumentToRecord(result))
      : this.classifyBuyerMutationMiss(
          context,
          briefId,
          buyerUserId,
          expectedVersion
        )
  }

  async bindWorkspaceCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      buyerUserId: InternalUserId
      briefId: string
      expectedVersion: number
      workspaceBinding: ServerResolvedClientBriefWorkspaceBinding
    }>
  ): Promise<RepositoryResult<ClientBriefRecord>> {
    assertTransactionalRepositoryContext(context)
    const briefId = parseLowercaseUuid(input.briefId, "Client Brief briefId")
    const buyerUserId = parseInternalOwnerId(
      input.buyerUserId,
      "Client Brief buyerUserId"
    )
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Client Brief expectedVersion"
    )
    const binding = input.workspaceBinding
    if (binding.buyerUserId !== buyerUserId) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Client Brief workspace binding is invalid"
      )
    }
    try {
      parsePositiveInteger(
        binding.workspaceVersion,
        "Client Brief workspace version"
      )
      parseSha256(
        binding.publicationSnapshotHash,
        "Client Brief workspace publication hash"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Client Brief workspace binding is invalid"
      )
    }
    try {
      const result = await this.collection().findOneAndUpdate(
        {
          _id: briefId,
          buyerUserId,
          serviceId: parseLowercaseUuid(
            binding.serviceId,
            "Client Brief workspace serviceId"
          ),
          publicationId: parseLowercaseUuid(
            binding.publicationId,
            "Client Brief workspace publicationId"
          ),
          publicationSnapshotHash: binding.publicationSnapshotHash,
          state: "SUBMITTED",
          externalWorkspaceId: null,
          version: expectedVersion,
          schemaVersion: 1,
          deletionState: "active",
          deletedAt: null,
        },
        {
          $set: {
            externalWorkspaceId: parseLowercaseUuid(
              binding.workspaceId,
              "Client Brief workspaceId"
            ),
            updatedAt: this.now(),
          },
          $inc: { version: 1 },
        },
        {
          projection: CLIENT_BRIEF_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return result
        ? repositorySuccess(mapClientBriefDocumentToRecord(result))
        : this.classifyBuyerMutationMiss(
            context,
            briefId,
            buyerUserId,
            expectedVersion
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Client Brief workspace binding conflict"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Client Brief workspace binding unavailable"
          )
    }
  }
}
