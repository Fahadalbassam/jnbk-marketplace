import "server-only"

import type { Db, Filter } from "mongodb"

import type { ServiceGigPublicationDisposition } from "@/lib/domain/services/gigs/lifecycle"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  mapPersistedServicePublicationDocumentToRecord,
  mapServicePublicationDocumentToRecord,
  mapServicePublicationToDocument,
  mapServicePublicationV2ToDocument,
  mapServicePublicationDocumentV2ToRecord,
  SERVICE_PUBLICATION_PROJECTION,
  SERVICE_PUBLICATION_READ_PROJECTION,
  type PersistedServicePublicationDocument,
  type PersistedServicePublicationRecord,
  type ServicePublicationDocument,
  type ServicePublicationRecord,
  type ServicePublicationRecordV2,
} from "@/lib/db/repositories/service-publication-document"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  parseCanonicalToken,
  parseInternalOwnerId,
  parseLowercaseUuid,
  parsePositiveInteger,
} from "@/lib/db/repositories/service-persistence"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export type ServicePublicationTransitionInput = Readonly<{
  serviceId: string
  publicationId: string
  ownerUserId: InternalUserId
  providerProfileId: string
  from: ServiceGigPublicationDisposition
  expectedDispositionVersion: number
  to: ServiceGigPublicationDisposition
  reasonCode: string | null
  transitionAt: Date
}>

const ALLOWED_DISPOSITION_TRANSITIONS = new Set([
  "PENDING_MODERATION:ACTIVE",
  "PENDING_MODERATION:REJECTED",
  "PENDING_MODERATION:WITHDRAWN",
  "ACTIVE:SUPERSEDED",
  "SUPERSEDED:ACTIVE",
])

export type ServicePublicationRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class ServicePublicationRepository {
  private readonly collectionName: string

  constructor(private readonly deps: ServicePublicationRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "service_publications"
  }

  private readCollection() {
    return this.deps.db.collection<PersistedServicePublicationDocument>(
      this.collectionName
    )
  }

  /** P4.1 keeps every mutation path pinned to historical schema v1. */
  private v1MutationCollection() {
    return this.deps.db.collection<ServicePublicationDocument>(
      this.collectionName
    )
  }

  /** Exact evidence read: deleted or superseded rows must never look absent. */
  async findPublicationEvidence(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      publicationId: string
      serviceId: string
      ownerUserId: InternalUserId
      providerProfileId: string
    }>
  ): Promise<RepositoryResult<PersistedServicePublicationRecord | null>> {
    assertTransactionalRepositoryContext(context)
    try {
      const id = parseLowercaseUuid(
        input.publicationId,
        "Publication evidence identity"
      )
      const row = await this.readCollection().findOne(
        {
          _id: id,
          serviceId: parseLowercaseUuid(input.serviceId, "Publication Service"),
          ownerUserId: parseInternalOwnerId(
            input.ownerUserId,
            "Publication owner"
          ),
          providerProfileId: parseLowercaseUuid(
            input.providerProfileId,
            "Publication provider"
          ),
        },
        {
          projection: SERVICE_PUBLICATION_READ_PROJECTION,
          session: context.session,
        }
      )
      if (row === null) {
        // Recovery must distinguish true absence from a reserved-identity
        // collision without loading a foreign publication's payload.
        const collision = await this.readCollection().findOne(
          { _id: id },
          { projection: { _id: 1 }, session: context.session }
        )
        return collision === null
          ? repositorySuccess(null)
          : repositoryFailure("UNAVAILABLE", "Publication identity collision")
      }
      const record = mapPersistedServicePublicationDocumentToRecord(row)
      if (
        record.publicationId !== id ||
        record.serviceId !== input.serviceId ||
        record.ownerUserId !== input.ownerUserId ||
        record.providerProfileId !== input.providerProfileId
      ) {
        return repositoryFailure(
          "UNAVAILABLE",
          "Publication evidence identity mismatch"
        )
      }
      return repositorySuccess(record)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication evidence unavailable"
      )
    }
  }

  async insertActivePublicationV2(
    context: TransactionalRepositoryContext,
    record: ServicePublicationRecordV2
  ): Promise<RepositoryResult<ServicePublicationRecordV2>> {
    assertTransactionalRepositoryContext(context)
    try {
      const document = mapServicePublicationV2ToDocument(record)
      if (
        document.dispositionState !== "ACTIVE" ||
        document.dispositionVersion !== 1 ||
        document.deletionState !== "active" ||
        document.deletedAt !== null ||
        document.activatedAt?.getTime() !== document.createdAt.getTime() ||
        document.lastActivatedAt?.getTime() !== document.createdAt.getTime()
      ) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Initial publication disposition is invalid"
        )
      }
      const inserted = await this.readCollection().insertOne(document, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(inserted)
        ? repositorySuccess(mapServicePublicationDocumentV2ToRecord(document))
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Publication insert outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        isMongoDuplicateKeyError(error) ? "STATE_CONFLICT" : "UNAVAILABLE",
        "Publication insert failed"
      )
    }
  }

  /** Only the mutable disposition envelope changes; the historical snapshot is untouched. */
  async supersedeActivePublicationV2(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      former: PersistedServicePublicationRecord
      transitionAt: Date
    }>
  ): Promise<RepositoryResult<PersistedServicePublicationRecord>> {
    assertTransactionalRepositoryContext(context)
    try {
      const former =
        "schemaVersion" in input.former.snapshot &&
        input.former.snapshot.schemaVersion === 2
          ? mapServicePublicationV2ToDocument(
              input.former as ServicePublicationRecordV2
            )
          : mapServicePublicationToDocument(
              input.former as ServicePublicationRecord
            )
      if (
        former.dispositionState !== "ACTIVE" ||
        former.deletionState !== "active" ||
        former.deletedAt !== null
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Former publication is not active"
        )
      }
      const row = await this.readCollection().findOneAndUpdate(
        {
          _id: former._id,
          schemaVersion: former.schemaVersion,
          serviceId: former.serviceId,
          ownerUserId: former.ownerUserId,
          providerProfileId: former.providerProfileId,
          revision: former.revision,
          sourceDraftVersion: former.sourceDraftVersion,
          "snapshot.publicationSnapshotHash":
            former.snapshot.publicationSnapshotHash,
          dispositionState: "ACTIVE",
          dispositionVersion: former.dispositionVersion,
          deletionState: "active",
          deletedAt: null,
        },
        {
          $set: {
            dispositionState: "SUPERSEDED",
            supersededAt: input.transitionAt,
            dispositionReasonCode: "replaced",
          },
          $inc: { dispositionVersion: 1 },
        },
        {
          projection: SERVICE_PUBLICATION_READ_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return row
        ? repositorySuccess(mapPersistedServicePublicationDocumentToRecord(row))
        : repositoryFailure("STATE_CONFLICT", "Former publication changed")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication replacement unavailable"
      )
    }
  }

  async insertPublication(
    context: TransactionalRepositoryContext,
    record: ServicePublicationRecord
  ): Promise<RepositoryResult<ServicePublicationRecord>> {
    assertTransactionalRepositoryContext(context)
    let document: ServicePublicationDocument
    try {
      document = mapServicePublicationToDocument(record)
      if (document.deletionState !== "active" || document.deletedAt !== null) {
        throw new TypeError("Service publication is not active")
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service publication is invalid"
      )
    }
    try {
      const result = await this.v1MutationCollection().insertOne(document, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Service publication insert outcome is uncertain"
        )
      }
      return repositorySuccess(mapServicePublicationDocumentToRecord(document))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service publication identity conflict"
        )
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Service publication is invalid"
        )
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Service publication insert unavailable"
      )
    }
  }

  async findOwnedByServiceAndPublication(
    context: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      serviceId: string
      publicationId: string
    }>
  ): Promise<RepositoryResult<PersistedServicePublicationRecord | null>> {
    try {
      const document = await this.readCollection().findOne(
        {
          _id: parseLowercaseUuid(
            input.publicationId,
            "Service publication publicationId"
          ),
          serviceId: parseLowercaseUuid(
            input.serviceId,
            "Service publication serviceId"
          ),
          ownerUserId: parseInternalOwnerId(
            input.ownerUserId,
            "Service publication ownerUserId"
          ),
          deletionState: "active",
          deletedAt: null,
        },
        {
          projection: SERVICE_PUBLICATION_READ_PROJECTION,
          session: context.session,
        }
      )
      return repositorySuccess(
        document
          ? mapPersistedServicePublicationDocumentToRecord(document)
          : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service publication read unavailable"
      )
    }
  }

  async findOwnedByServiceAndRevision(
    context: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      serviceId: string
      revision: number
    }>
  ): Promise<RepositoryResult<PersistedServicePublicationRecord | null>> {
    try {
      const document = await this.readCollection().findOne(
        {
          serviceId: parseLowercaseUuid(
            input.serviceId,
            "Service publication serviceId"
          ),
          revision: parsePositiveInteger(
            input.revision,
            "Service publication revision"
          ),
          ownerUserId: parseInternalOwnerId(
            input.ownerUserId,
            "Service publication ownerUserId"
          ),
          deletionState: "active",
          deletedAt: null,
        },
        {
          projection: SERVICE_PUBLICATION_READ_PROJECTION,
          session: context.session,
        }
      )
      return repositorySuccess(
        document
          ? mapPersistedServicePublicationDocumentToRecord(document)
          : null
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service publication read unavailable"
      )
    }
  }

  async listOwnerHistory(
    context: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      serviceId: string
      beforeRevision?: number
      limit?: number
    }>
  ): Promise<RepositoryResult<readonly PersistedServicePublicationRecord[]>> {
    try {
      const limit = input.limit ?? 20
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Service publication history limit is invalid"
        )
      }
      const filter: Filter<PersistedServicePublicationDocument> = {
        ownerUserId: parseInternalOwnerId(
          input.ownerUserId,
          "Service publication ownerUserId"
        ),
        serviceId: parseLowercaseUuid(
          input.serviceId,
          "Service publication serviceId"
        ),
        deletionState: "active",
        deletedAt: null,
        ...(input.beforeRevision !== undefined
          ? {
              revision: {
                $lt: parsePositiveInteger(
                  input.beforeRevision,
                  "Service publication history cursor"
                ),
              },
            }
          : {}),
      }
      const documents = await this.readCollection()
        .find(filter, {
          projection: SERVICE_PUBLICATION_READ_PROJECTION,
          session: context.session,
        })
        .sort({ revision: -1, createdAt: -1, _id: 1 })
        .hint("ix_service_publications_service_created")
        .limit(limit)
        .toArray()
      return repositorySuccess(
        Object.freeze(
          documents.map(mapPersistedServicePublicationDocumentToRecord)
        )
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service publication history unavailable"
      )
    }
  }

  async findOwnedByDisposition(
    context: RepositoryContext,
    input: Readonly<{
      serviceId: string
      ownerUserId: InternalUserId
      disposition: Extract<
        ServiceGigPublicationDisposition,
        "ACTIVE" | "SUPERSEDED"
      >
    }>
  ): Promise<RepositoryResult<readonly PersistedServicePublicationRecord[]>> {
    try {
      const documents = await this.readCollection()
        .find(
          {
            serviceId: parseLowercaseUuid(
              input.serviceId,
              "Service publication serviceId"
            ),
            dispositionState: input.disposition,
            ownerUserId: parseInternalOwnerId(
              input.ownerUserId,
              "Service publication ownerUserId"
            ),
            deletionState: "active",
            deletedAt: null,
          },
          {
            projection: SERVICE_PUBLICATION_READ_PROJECTION,
            session: context.session,
          }
        )
        .sort({ revision: -1, createdAt: -1, _id: 1 })
        .hint("ix_service_publications_service_created")
        .limit(50)
        .toArray()
      return repositorySuccess(
        Object.freeze(
          documents.map(mapPersistedServicePublicationDocumentToRecord)
        )
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service publication lookup unavailable"
      )
    }
  }

  async transitionDispositionCas(
    context: TransactionalRepositoryContext,
    input: ServicePublicationTransitionInput
  ): Promise<RepositoryResult<ServicePublicationRecord>> {
    assertTransactionalRepositoryContext(context)
    if (!ALLOWED_DISPOSITION_TRANSITIONS.has(`${input.from}:${input.to}`)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service publication disposition transition is invalid"
      )
    }
    if (
      (input.to === "REJECTED" ||
        input.to === "WITHDRAWN" ||
        input.to === "SUPERSEDED" ||
        (input.from === "PENDING_MODERATION" && input.to === "ACTIVE") ||
        (input.from === "SUPERSEDED" && input.to === "ACTIVE")) &&
      input.reasonCode === null
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service publication disposition reason is required"
      )
    }
    if (
      !(input.transitionAt instanceof Date) ||
      !Number.isFinite(input.transitionAt.getTime())
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service publication transition time is invalid"
      )
    }
    const isReactivation = input.from === "SUPERSEDED" && input.to === "ACTIVE"
    const expectedDispositionVersion = parsePositiveInteger(
      input.expectedDispositionVersion,
      "Service publication dispositionVersion"
    )
    const filter: Filter<ServicePublicationDocument> = {
      schemaVersion: 1,
      _id: parseLowercaseUuid(
        input.publicationId,
        "Service publication publicationId"
      ),
      serviceId: parseLowercaseUuid(
        input.serviceId,
        "Service publication serviceId"
      ),
      ownerUserId: parseInternalOwnerId(
        input.ownerUserId,
        "Service publication ownerUserId"
      ),
      providerProfileId: parseLowercaseUuid(
        input.providerProfileId,
        "Service publication providerProfileId"
      ),
      dispositionState: input.from,
      dispositionVersion: expectedDispositionVersion,
      deletionState: "active",
      deletedAt: null,
      ...(isReactivation
        ? {
            activatedAt: { $type: "date" },
            lastActivatedAt: { $type: "date" },
          }
        : {}),
    }
    const set: {
      dispositionState: ServiceGigPublicationDisposition
      dispositionReasonCode: string | null
      activatedAt?: Date
      lastActivatedAt?: Date
      rejectedAt?: Date
      withdrawnAt?: Date
      supersededAt?: Date
    } = {
      dispositionState: input.to,
      dispositionReasonCode:
        input.reasonCode === null
          ? null
          : parseCanonicalToken(
              input.reasonCode,
              "Service publication disposition reason"
            ),
    }
    if (input.to === "ACTIVE") {
      if (input.from === "PENDING_MODERATION") {
        set.activatedAt = input.transitionAt
      }
      set.lastActivatedAt = input.transitionAt
    } else if (input.to === "REJECTED") {
      set.rejectedAt = input.transitionAt
    } else if (input.to === "WITHDRAWN") {
      set.withdrawnAt = input.transitionAt
    } else if (input.to === "SUPERSEDED") {
      set.supersededAt = input.transitionAt
    }
    try {
      const result = await this.v1MutationCollection().findOneAndUpdate(
        filter,
        { $set: set, $inc: { dispositionVersion: 1 } },
        {
          projection: SERVICE_PUBLICATION_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return result
        ? repositorySuccess(mapServicePublicationDocumentToRecord(result))
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Service publication disposition conflict"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service publication transition unavailable"
      )
    }
  }

  /** Batch read for anonymous public Service eligibility; no owner scope filter. */
  async findByPublicationIds(
    context: RepositoryContext,
    publicationIds: readonly string[]
  ): Promise<
    RepositoryResult<ReadonlyMap<string, PersistedServicePublicationRecord>>
  > {
    void context
    if (publicationIds.length === 0) {
      return repositorySuccess(new Map())
    }
    if (publicationIds.length > 100) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Publication batch size exceeds limit"
      )
    }
    let ids: string[]
    try {
      ids = publicationIds.map((id, index) =>
        parseLowercaseUuid(id, `Publication id[${index}]`)
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Publication batch identity is invalid"
      )
    }
    try {
      const rows = await this.readCollection()
        .find(
          { _id: { $in: ids } },
          {
            projection: SERVICE_PUBLICATION_READ_PROJECTION,
            session: context.session,
          }
        )
        .toArray()
      const map = new Map<string, PersistedServicePublicationRecord>()
      for (const row of rows) {
        try {
          const record = mapPersistedServicePublicationDocumentToRecord(row)
          map.set(record.publicationId, record)
        } catch {
          // A corrupt immutable publication is individually public-ineligible.
          // Other valid rows in the same anonymous batch remain readable.
        }
      }
      return repositorySuccess(map)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication batch read unavailable"
      )
    }
  }
}
