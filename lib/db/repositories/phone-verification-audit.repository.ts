import "server-only"

import type { Db } from "mongodb"

import {
  mapPhoneVerificationAuditEventToDocument,
  type PhoneVerificationAuditEvent,
  type PhoneVerificationAuditEventDocument,
} from "@/lib/db/repositories/phone-verification-audit-document"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

/**
 * Append-only audit authority. Every event, including a pre-provider step-up
 * denial, must be appended from a required Mongo transaction. A denial can use
 * a dedicated audit-only required transaction before the command returns.
 */
export class PhoneVerificationAuditRepository {
  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {}

  async append(
    context: TransactionalRepositoryContext,
    event: PhoneVerificationAuditEvent
  ): Promise<RepositoryResult<{ eventId: string }>> {
    assertTransactionalRepositoryContext(context)
    let document: PhoneVerificationAuditEventDocument
    try {
      document = mapPhoneVerificationAuditEventToDocument(context, event)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Phone verification audit event is invalid"
      )
    }

    try {
      const result = await this.deps.db
        .collection<PhoneVerificationAuditEventDocument>(
          this.deps.collectionName ?? "audit_events"
        )
        .insertOne(document, { session: context.session })
      return isAcknowledgedInsertResult(result)
        ? repositorySuccess({ eventId: document._id })
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Phone verification audit append outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Phone verification audit event already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Phone verification audit append unavailable"
          )
    }
  }
}
