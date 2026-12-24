import "server-only"

import type { Db } from "mongodb"
import { isLocale } from "@/lib/i18n/locales"

import {
  buildSettlementBeneficiaryNotificationDocument,
  SETTLEMENT_BENEFICIARY_NOTIFICATION_COLLECTION,
  type CreateSettlementBeneficiaryNotificationInput,
  type SettlementBeneficiaryNotificationDocument,
} from "@/lib/db/repositories/settlement-beneficiary-notification-document"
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

const SENSITIVE_FIELD_KEYS = new Set([
  "token",
  "jti",
  "handle",
  "email",
  "phone",
  "iban",
  "claims",
  "challengeHandle",
  "rawSessionRef",
  "webSessionRef",
  "beneficiaryName",
  "fingerprint",
])

export class SettlementBeneficiaryNotificationRepository {
  constructor(private readonly deps: Readonly<{ db: Db }>) {}

  private collection() {
    return this.deps.db.collection<SettlementBeneficiaryNotificationDocument>(
      SETTLEMENT_BENEFICIARY_NOTIFICATION_COLLECTION
    )
  }

  async insertIntent(
    ctx: TransactionalRepositoryContext,
    input: CreateSettlementBeneficiaryNotificationInput
  ): Promise<RepositoryResult<SettlementBeneficiaryNotificationDocument>> {
    assertTransactionalRepositoryContext(ctx)
    if (!isLocale(input.locale)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Notification locale invalid"
      )
    }
    for (const key of SENSITIVE_FIELD_KEYS) {
      if (key in (input as unknown as Record<string, unknown>)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Notification intent contains sensitive field"
        )
      }
    }

    const document = buildSettlementBeneficiaryNotificationDocument(input)
    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (isAcknowledgedInsertResult(inserted)) {
        return repositorySuccess(document)
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Notification intent insert unavailable"
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Notification intent already exists"
        )
      }
      throw error
    }
  }
}
