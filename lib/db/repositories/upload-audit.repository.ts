import "server-only"

import type { Collection, Db } from "mongodb"

import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalSystemWorkerRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalSystemWorkerRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  parseUploadAuditDocument,
  parseUploadGovernanceWorkAuditDocument,
  type UploadAuditEventDocument,
  type UploadGovernanceWorkAuditEventDocumentV1,
} from "@/lib/uploads/audit"

export type UploadGovernanceWorkAuditSourceEvent = Readonly<{
  sourceSystem: UploadGovernanceWorkAuditEventDocumentV1["sourceSystem"]
  sourceEventDigest: string
}>

export type UploadRootAuditSourceEvent = Readonly<{
  sourceEventDigest: string
}>

export type UploadGovernanceWorkAuditAppendResult = Readonly<{
  eventId: string
  sourceEventDigest: string
}>

const SHA256_DIGEST_PATTERN = /^[0-9a-f]{64}$/u

function auditMatchesCommandContext(
  document: Readonly<{
    requestId: string
    correlationId: string
    commandDigest: string
  }>,
  context: TransactionalSystemWorkerRepositoryContext
): boolean {
  return (
    document.requestId === context.requestId &&
    document.correlationId === context.correlationId &&
    document.commandDigest === context.commandDigest
  )
}

/**
 * Session-bound writer and replay reader for the governance-work variant in
 * the existing shared audit_events collection.
 */
export class UploadGovernanceWorkAuditRepository {
  constructor(private readonly deps: Readonly<{ db: Db }>) {}

  private events(): Collection<UploadGovernanceWorkAuditEventDocumentV1> {
    return this.deps.db.collection<UploadGovernanceWorkAuditEventDocumentV1>(
      "audit_events"
    )
  }

  private rootEvents(): Collection<UploadAuditEventDocument> {
    return this.deps.db.collection<UploadAuditEventDocument>("audit_events")
  }

  /** Existing upload-root audit variant, restricted to system-authored events. */
  async appendRootAudit(
    context: TransactionalSystemWorkerRepositoryContext,
    event: UploadAuditEventDocument
  ): Promise<RepositoryResult<UploadGovernanceWorkAuditAppendResult>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    let document: UploadAuditEventDocument
    try {
      document = parseUploadAuditDocument(event)
      if (
        document.targetType !== "upload" ||
        document.actorType !== "system" ||
        document.actorId !== null ||
        !auditMatchesCommandContext(document, context)
      ) {
        throw new TypeError("Root audit command context does not match")
      }
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload root audit event is invalid"
      )
    }

    try {
      const result = await this.rootEvents().insertOne(document, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(result)
        ? repositorySuccess({
            eventId: document._id,
            sourceEventDigest: document.sourceEventDigest,
          })
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Upload root audit append outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Upload root audit event already exists"
          )
        : repositoryFailure("UNAVAILABLE", "Upload root audit append unavailable")
    }
  }

  async findRootAuditBySourceEvent(
    context: TransactionalSystemWorkerRepositoryContext,
    source: UploadRootAuditSourceEvent
  ): Promise<RepositoryResult<UploadAuditEventDocument | null>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (!SHA256_DIGEST_PATTERN.test(source.sourceEventDigest)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload root audit source event is invalid"
      )
    }
    try {
      const found = await this.rootEvents().findOne(
        {
          targetType: "upload",
          sourceEventDigest: source.sourceEventDigest,
        },
        { session: context.session }
      )
      if (found === null) return repositorySuccess(null)
      try {
        const document = parseUploadAuditDocument(found)
        return document.actorType === "system" &&
          document.actorId === null &&
          auditMatchesCommandContext(document, context)
          ? repositorySuccess(document)
          : repositoryFailure(
              "VALIDATION_FAILED",
              "Persisted upload root audit command is invalid"
            )
      } catch {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Persisted upload root audit event is invalid"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload root audit lookup unavailable"
      )
    }
  }

  async append(
    context: TransactionalSystemWorkerRepositoryContext,
    event: UploadGovernanceWorkAuditEventDocumentV1
  ): Promise<RepositoryResult<UploadGovernanceWorkAuditAppendResult>> {
    assertTransactionalSystemWorkerRepositoryContext(context)
    let document: UploadGovernanceWorkAuditEventDocumentV1
    try {
      document = parseUploadGovernanceWorkAuditDocument(event)
      if (!auditMatchesCommandContext(document, context)) {
        throw new TypeError("Audit command context does not match")
      }
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload governance-work audit event is invalid"
      )
    }

    try {
      const result = await this.events().insertOne(document, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(result)
        ? repositorySuccess({
            eventId: document._id,
            sourceEventDigest: document.sourceEventDigest,
          })
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Upload governance-work audit append outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Upload governance-work audit event already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Upload governance-work audit append unavailable"
          )
    }
  }

  async findBySourceEvent(
    context: TransactionalSystemWorkerRepositoryContext,
    source: UploadGovernanceWorkAuditSourceEvent
  ): Promise<
    RepositoryResult<UploadGovernanceWorkAuditEventDocumentV1 | null>
  > {
    assertTransactionalSystemWorkerRepositoryContext(context)
    if (
      source.sourceSystem !== "jnbk_upload_governance_work_v1" ||
      !SHA256_DIGEST_PATTERN.test(source.sourceEventDigest)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Upload governance-work audit source event is invalid"
      )
    }

    try {
      const found = await this.events().findOne(
        {
          sourceSystem: source.sourceSystem,
          sourceEventDigest: source.sourceEventDigest,
        },
        { session: context.session }
      )
      if (found === null) return repositorySuccess(null)
      try {
        const document = parseUploadGovernanceWorkAuditDocument(found)
        return auditMatchesCommandContext(document, context)
          ? repositorySuccess(document)
          : repositoryFailure(
              "VALIDATION_FAILED",
              "Persisted upload governance-work audit command is invalid"
            )
      } catch {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Persisted upload governance-work audit event is invalid"
        )
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Upload governance-work audit lookup unavailable"
      )
    }
  }

  appendGovernanceWorkAudit(
    context: TransactionalSystemWorkerRepositoryContext,
    event: UploadGovernanceWorkAuditEventDocumentV1
  ): Promise<RepositoryResult<UploadGovernanceWorkAuditAppendResult>> {
    return this.append(context, event)
  }

  findGovernanceWorkAuditBySourceEvent(
    context: TransactionalSystemWorkerRepositoryContext,
    source: UploadGovernanceWorkAuditSourceEvent
  ): Promise<
    RepositoryResult<UploadGovernanceWorkAuditEventDocumentV1 | null>
  > {
    return this.findBySourceEvent(context, source)
  }
}

export { UploadGovernanceWorkAuditRepository as UploadAuditRepository }
