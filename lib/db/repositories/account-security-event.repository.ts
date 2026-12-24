import "server-only"

import { randomUUID } from "node:crypto"

import type { Db } from "mongodb"

import { createStepUpSecurityEventRequest } from "@/lib/auth/account-security-events"
import type {
  SettlementBeneficiarySecurityEventRequest,
  StepUpSecurityEventRequest,
} from "@/lib/auth/account-security-events"
import {
  ACCOUNT_SECURITY_EVENT_COLLECTION,
  ACCOUNT_SECURITY_EVENT_PROJECTION,
  buildAccountSecurityEventDocument,
  buildSettlementBeneficiarySecurityEventDocument,
  type AccountSecurityEventDocument,
  type SettlementBeneficiarySecurityEventDocument,
} from "@/lib/db/repositories/account-security-event-document"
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
])

export class AccountSecurityEventRepository {
  constructor(private readonly deps: Readonly<{ db: Db }>) {}

  private collection() {
    return this.deps.db.collection<AccountSecurityEventDocument>(
      ACCOUNT_SECURITY_EVENT_COLLECTION
    )
  }

  async appendStepUpEvent(
    ctx: RepositoryContext,
    input: StepUpSecurityEventRequest
  ): Promise<RepositoryResult<AccountSecurityEventDocument>> {
    let request: StepUpSecurityEventRequest
    try {
      request = createStepUpSecurityEventRequest(input)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Account security event request invalid"
      )
    }

    if (
      request.eventType === "step_up_replay_denied" ||
      !request.actorUserId
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Account security event type invalid"
      )
    }

    for (const key of SENSITIVE_FIELD_KEYS) {
      if (key in (input as unknown as Record<string, unknown>)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Account security event contains sensitive field"
        )
      }
    }

    const document = buildAccountSecurityEventDocument({
      eventId: randomUUID(),
      eventType: request.eventType,
      userId: request.actorUserId,
      actionFamily: request.actionFamily,
      reasonCode: request.reasonCode,
      correlationId: request.correlationId,
      requestId: request.requestId,
      occurredAt: request.occurredAt,
    })

    if (!document) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Account security event document invalid"
      )
    }

    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (isAcknowledgedInsertResult(inserted)) {
        return repositorySuccess(document)
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Account security event append unavailable"
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (ctx.session?.inTransaction() === true) {
        throw error
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Account security event append unavailable"
      )
    }
  }

  async appendSettlementBeneficiaryAdded(
    ctx: TransactionalRepositoryContext,
    input: SettlementBeneficiarySecurityEventRequest
  ): Promise<RepositoryResult<SettlementBeneficiarySecurityEventDocument>> {
    assertTransactionalRepositoryContext(ctx)
    for (const key of SENSITIVE_FIELD_KEYS) {
      if (key in (input as unknown as Record<string, unknown>)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Account security event contains sensitive field"
        )
      }
    }

    const document = buildSettlementBeneficiarySecurityEventDocument({
      eventId: input.eventId,
      eventType: input.eventType,
      userId: input.userId,
      identityLinkId: input.identityLinkId,
      beneficiaryId: input.beneficiaryId,
      actionFamily: input.actionFamily,
      reasonCode: input.reasonCode,
      requestId: input.requestId,
      correlationId: input.correlationId,
      sourceSystem: input.sourceSystem,
      sourceEventDigest: input.sourceEventDigest,
      occurredAt: input.occurredAt,
      retentionPolicyVersion: input.retentionPolicyVersion,
      purgeAfter: input.purgeAfter,
    })

    if (!document) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Account security event document invalid"
      )
    }

    try {
      const inserted = await this.collection().insertOne(
        document as unknown as AccountSecurityEventDocument,
        { session: ctx.session }
      )
      if (isAcknowledgedInsertResult(inserted)) {
        return repositorySuccess(document)
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Account security event append unavailable"
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Account security event already exists"
        )
      }
      throw error
    }
  }
}

export { ACCOUNT_SECURITY_EVENT_PROJECTION }
