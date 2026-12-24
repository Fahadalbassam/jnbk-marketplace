import "server-only"

import type { Db, Filter } from "mongodb"

import type {
  ClaimSettlementBeneficiaryIdempotencyInput,
  ClaimUnsafeCommandIdempotencyInput,
  SettlementBeneficiaryCreatedResponseRef,
  SettlementBeneficiaryTerminalResponseRef,
  UnsafeCommandIdempotencyDocument,
  UnsafeCommandIdempotencyProjection,
  UnsafeCommandIdempotencyV2Record,
} from "@/lib/db/repositories/unsafe-command-idempotency-document"
import {
  SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RECORD_TYPE,
  SETTLEMENT_BENEFICIARY_IDEMPOTENCY_SCHEMA_VERSION,
} from "@/lib/account/settlement-beneficiary/policy"
import {
  UNSAFE_COMMAND_IDEMPOTENCY_PROJECTION,
  UNSAFE_COMMAND_IDEMPOTENCY_V2_PROJECTION,
} from "@/lib/db/repositories/unsafe-command-idempotency-document"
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
import type { InternalUserId } from "@/lib/db/object-id"

export type UnsafeCommandIdempotencyRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
  now?: () => Date
}>

function mapV2Record(
  document: UnsafeCommandIdempotencyDocument
): UnsafeCommandIdempotencyV2Record | null {
  if (
    document.recordType !== SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RECORD_TYPE ||
    document.schemaVersion !==
      SETTLEMENT_BENEFICIARY_IDEMPOTENCY_SCHEMA_VERSION ||
    typeof document.securityEventId !== "string" ||
    typeof document.notificationId !== "string" ||
    typeof document.retentionPolicyVersion !== "string"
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
    securityEventId: document.securityEventId,
    notificationId: document.notificationId,
    state: document.state,
    leaseExpiresAt: document.leaseExpiresAt ?? null,
    safeResponseRef: document.safeResponseRef ?? null,
    reconcileAfter: document.reconcileAfter ?? null,
    retentionPolicyVersion: document.retentionPolicyVersion,
    purgeAfter: document.purgeAfter ?? null,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
    version: document.version,
  })
}

function validDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function exactSettlementBeneficiaryClaimIdentity(
  record: UnsafeCommandIdempotencyV2Record
): Filter<UnsafeCommandIdempotencyDocument> {
  return {
    _id: record.recordId,
    actorUserId: record.actorUserId,
    operation: record.operation,
    keyFingerprint: record.keyFingerprint,
    requestDigest: record.requestDigest,
    resourceId: record.resourceId,
    securityEventId: record.securityEventId,
    notificationId: record.notificationId,
    retentionPolicyVersion: record.retentionPolicyVersion,
    recordType: SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RECORD_TYPE,
    schemaVersion: SETTLEMENT_BENEFICIARY_IDEMPOTENCY_SCHEMA_VERSION,
    version: record.version,
  }
}

function exactLiveSettlementBeneficiaryClaim(
  record: UnsafeCommandIdempotencyV2Record,
  now: Date
): Filter<UnsafeCommandIdempotencyDocument> | null {
  if (!validDate(record.leaseExpiresAt) || !validDate(now)) return null
  return {
    ...exactSettlementBeneficiaryClaimIdentity(record),
    state: "IN_PROGRESS",
    leaseExpiresAt: { $eq: record.leaseExpiresAt, $gt: now },
    safeResponseRef: null,
    reconcileAfter: null,
    purgeAfter: null,
  }
}

export class UnsafeCommandIdempotencyRepository {
  private readonly collectionName: string

  constructor(private readonly deps: UnsafeCommandIdempotencyRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "unsafe_command_idempotency"
  }

  private collection() {
    return this.deps.db.collection<UnsafeCommandIdempotencyDocument>(
      this.collectionName
    )
  }

  async findByScope(
    ctx: RepositoryContext,
    actorUserId: InternalUserId,
    operation: string,
    keyFingerprint: string
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyProjection | null>> {
    const document = await this.collection().findOne(
      { actorUserId, operation, keyFingerprint },
      {
        projection: UNSAFE_COMMAND_IDEMPOTENCY_PROJECTION,
        session: ctx.session,
      }
    )
    return repositorySuccess(document)
  }

  async claim(
    ctx: RepositoryContext,
    input: ClaimUnsafeCommandIdempotencyInput
  ): Promise<
    RepositoryResult<{
      claimed: boolean
      record: UnsafeCommandIdempotencyProjection
    }>
  > {
    const now = new Date()
    const document: UnsafeCommandIdempotencyDocument = {
      _id: input.recordId,
      actorUserId: input.actorUserId,
      operation: input.operation,
      keyFingerprint: input.keyFingerprint,
      requestDigest: input.requestDigest,
      resourceId: input.resourceId,
      state: "IN_PROGRESS",
      statusCode: null,
      resourceVersion: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    }
    const transactionScoped = ctx.session?.inTransaction() === true

    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (isAcknowledgedInsertResult(inserted)) {
        return repositorySuccess({
          claimed: true,
          record: document,
        })
      }
      return repositoryFailure(
        "UNCERTAIN_WRITE",
        "Idempotency claim outcome is uncertain"
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (!isMongoDuplicateKeyError(error)) {
        if (transactionScoped) throw error
        return repositoryFailure("UNAVAILABLE", "Idempotency claim unavailable")
      }

      // A duplicate insert aborts the active transaction on MongoDB. Recovery
      // through that same session is invalid; let the required runner abort and
      // let the next command replay resolve the durable winner.
      if (transactionScoped) {
        return repositoryFailure(
          "IDEMPOTENCY_CONFLICT",
          "Idempotency claim conflict"
        )
      }

      const existing = await this.findByScope(
        ctx,
        input.actorUserId,
        input.operation,
        input.keyFingerprint
      )
      if (existing.ok && existing.value) {
        return repositorySuccess({ claimed: false, record: existing.value })
      }
      return repositoryFailure(
        "IDEMPOTENCY_CONFLICT",
        "Idempotency claim conflict"
      )
    }
  }

  async complete(
    ctx: RepositoryContext,
    recordId: string,
    expectedVersion: number,
    resourceVersion: number,
    statusCode: 200 | 201 = 201
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyProjection>> {
    return this.updateState(ctx, recordId, expectedVersion, {
      state: "COMPLETED",
      statusCode,
      resourceVersion,
    })
  }

  async markRetryable(
    ctx: RepositoryContext,
    recordId: string,
    expectedVersion: number
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyProjection>> {
    return this.updateState(ctx, recordId, expectedVersion, {
      state: "FAILED_RETRYABLE",
      statusCode: null,
      resourceVersion: null,
    })
  }

  async markUncertain(
    ctx: RepositoryContext,
    recordId: string,
    expectedVersion: number
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyProjection>> {
    return this.updateState(ctx, recordId, expectedVersion, {
      state: "UNCERTAIN_RECONCILIATION_REQUIRED",
      statusCode: null,
      resourceVersion: null,
    })
  }

  async markTerminal(
    ctx: RepositoryContext,
    recordId: string,
    expectedVersion: number
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyProjection>> {
    return this.updateState(ctx, recordId, expectedVersion, {
      state: "FAILED_TERMINAL",
      statusCode: null,
      resourceVersion: null,
    })
  }

  private async updateState(
    ctx: RepositoryContext,
    recordId: string,
    expectedVersion: number,
    patch: Pick<
      UnsafeCommandIdempotencyDocument,
      "state" | "statusCode" | "resourceVersion"
    >
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyProjection>> {
    const filter: Filter<UnsafeCommandIdempotencyDocument> = {
      _id: recordId,
      version: expectedVersion,
    }
    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: { ...patch, updatedAt: new Date(), version: expectedVersion + 1 },
      },
      {
        projection: UNSAFE_COMMAND_IDEMPOTENCY_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency state conflict")
    }
    return repositorySuccess(result)
  }

  async findV2ByScope(
    ctx: RepositoryContext,
    actorUserId: InternalUserId,
    operation: string,
    keyFingerprint: string
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyV2Record | null>> {
    const document = await this.collection().findOne(
      {
        actorUserId,
        operation,
        keyFingerprint,
        recordType: SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RECORD_TYPE,
        schemaVersion: SETTLEMENT_BENEFICIARY_IDEMPOTENCY_SCHEMA_VERSION,
      },
      {
        projection: UNSAFE_COMMAND_IDEMPOTENCY_V2_PROJECTION,
        session: ctx.session,
      }
    )
    if (!document) {
      return repositorySuccess(null)
    }
    const mapped = mapV2Record(document)
    if (!mapped) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Idempotency record invalid"
      )
    }
    return repositorySuccess(mapped)
  }

  async claimSettlementBeneficiaryV2(
    ctx: RepositoryContext,
    input: ClaimSettlementBeneficiaryIdempotencyInput
  ): Promise<
    RepositoryResult<{
      claimed: boolean
      record: UnsafeCommandIdempotencyV2Record
    }>
  > {
    if (ctx.session?.inTransaction() === true) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Settlement beneficiary idempotency claim must precede the business transaction"
      )
    }

    const document: UnsafeCommandIdempotencyDocument = {
      _id: input.recordId,
      actorUserId: input.actorUserId,
      operation: input.operation,
      keyFingerprint: input.keyFingerprint,
      requestDigest: input.requestDigest,
      resourceId: input.resourceId,
      state: "IN_PROGRESS",
      statusCode: null,
      resourceVersion: null,
      createdAt: input.createdAt,
      updatedAt: input.createdAt,
      version: 1,
      recordType: SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RECORD_TYPE,
      schemaVersion: SETTLEMENT_BENEFICIARY_IDEMPOTENCY_SCHEMA_VERSION,
      securityEventId: input.securityEventId,
      notificationId: input.notificationId,
      leaseExpiresAt: input.leaseExpiresAt,
      safeResponseRef: null,
      reconcileAfter: null,
      retentionPolicyVersion: input.retentionPolicyVersion,
      purgeAfter: null,
    }

    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (isAcknowledgedInsertResult(inserted)) {
        const mapped = mapV2Record(document)
        if (!mapped) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "Idempotency record invalid"
          )
        }
        return repositorySuccess({ claimed: true, record: mapped })
      }
      return repositoryFailure(
        "UNCERTAIN_WRITE",
        "Idempotency claim outcome is uncertain"
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (!isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Idempotency claim outcome is uncertain"
        )
      }

      const existing = await this.findV2ByScope(
        ctx,
        input.actorUserId,
        input.operation,
        input.keyFingerprint
      )
      if (existing.ok && existing.value) {
        return repositorySuccess({ claimed: false, record: existing.value })
      }
      return repositoryFailure(
        "IDEMPOTENCY_CONFLICT",
        "Idempotency claim conflict"
      )
    }
  }

  async reacquireSettlementBeneficiaryLeaseV2(
    ctx: RepositoryContext,
    record: UnsafeCommandIdempotencyV2Record,
    leaseExpiresAt: Date
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyV2Record>> {
    const now = (this.deps.now ?? (() => new Date()))()
    if (
      !validDate(now) ||
      !validDate(leaseExpiresAt) ||
      leaseExpiresAt.getTime() <= now.getTime()
    ) {
      return repositoryFailure("VALIDATION_FAILED", "Idempotency lease invalid")
    }
    let sourceStateFilter: Filter<UnsafeCommandIdempotencyDocument>
    if (record.state === "IN_PROGRESS" && validDate(record.leaseExpiresAt)) {
      sourceStateFilter = {
        state: "IN_PROGRESS",
        leaseExpiresAt: { $eq: record.leaseExpiresAt, $lte: now },
      }
    } else if (record.state === "FAILED_RETRYABLE") {
      sourceStateFilter = {
        state: "FAILED_RETRYABLE",
        leaseExpiresAt: null,
      }
    } else {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency lease conflict")
    }
    const result = await this.collection().findOneAndUpdate(
      {
        ...exactSettlementBeneficiaryClaimIdentity(record),
        ...sourceStateFilter,
        safeResponseRef: null,
        reconcileAfter: null,
        purgeAfter: null,
      },
      {
        $set: {
          state: "IN_PROGRESS",
          leaseExpiresAt,
          reconcileAfter: null,
          purgeAfter: null,
          safeResponseRef: null,
          updatedAt: now,
          version: record.version + 1,
        },
      },
      {
        projection: UNSAFE_COMMAND_IDEMPOTENCY_V2_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency lease conflict")
    }
    const mapped = mapV2Record(result)
    if (!mapped) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Idempotency record invalid"
      )
    }
    return repositorySuccess(mapped)
  }

  async completeSettlementBeneficiaryV2(
    ctx: TransactionalRepositoryContext,
    record: UnsafeCommandIdempotencyV2Record,
    safeResponseRef: SettlementBeneficiaryCreatedResponseRef,
    purgeAfter: Date
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyV2Record>> {
    assertTransactionalRepositoryContext(ctx)
    const now = (this.deps.now ?? (() => new Date()))()
    const filter = exactLiveSettlementBeneficiaryClaim(record, now)
    if (!filter) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Idempotency completion conflict"
      )
    }
    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          state: "COMPLETED",
          statusCode: safeResponseRef.statusCode,
          resourceVersion: safeResponseRef.resourceVersion,
          safeResponseRef,
          leaseExpiresAt: null,
          reconcileAfter: null,
          purgeAfter,
          updatedAt: now,
          version: record.version + 1,
        },
      },
      {
        projection: UNSAFE_COMMAND_IDEMPOTENCY_V2_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    if (!result) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Idempotency completion conflict"
      )
    }
    const mapped = mapV2Record(result)
    if (!mapped) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Idempotency record invalid"
      )
    }
    return repositorySuccess(mapped)
  }

  async markSettlementBeneficiaryRetryableV2(
    ctx: RepositoryContext,
    record: UnsafeCommandIdempotencyV2Record
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyV2Record>> {
    const now = (this.deps.now ?? (() => new Date()))()
    const filter = exactLiveSettlementBeneficiaryClaim(record, now)
    if (!filter) {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency state conflict")
    }
    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          state: "FAILED_RETRYABLE",
          statusCode: null,
          resourceVersion: null,
          safeResponseRef: null,
          leaseExpiresAt: null,
          reconcileAfter: null,
          purgeAfter: null,
          updatedAt: now,
          version: record.version + 1,
        },
      },
      {
        projection: UNSAFE_COMMAND_IDEMPOTENCY_V2_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency state conflict")
    }
    const mapped = mapV2Record(result)
    if (!mapped) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Idempotency record invalid"
      )
    }
    return repositorySuccess(mapped)
  }

  async markSettlementBeneficiaryTerminalV2(
    ctx: RepositoryContext,
    record: UnsafeCommandIdempotencyV2Record,
    safeResponseRef: SettlementBeneficiaryTerminalResponseRef,
    purgeAfter: Date
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyV2Record>> {
    const now = (this.deps.now ?? (() => new Date()))()
    const filter = exactLiveSettlementBeneficiaryClaim(record, now)
    if (!filter) {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency state conflict")
    }
    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          state: "FAILED_TERMINAL",
          statusCode: safeResponseRef.statusCode,
          resourceVersion: null,
          safeResponseRef,
          leaseExpiresAt: null,
          reconcileAfter: null,
          purgeAfter,
          updatedAt: now,
          version: record.version + 1,
        },
      },
      {
        projection: UNSAFE_COMMAND_IDEMPOTENCY_V2_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency state conflict")
    }
    const mapped = mapV2Record(result)
    if (!mapped) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Idempotency record invalid"
      )
    }
    return repositorySuccess(mapped)
  }

  async markSettlementBeneficiaryUncertainV2(
    ctx: RepositoryContext,
    record: UnsafeCommandIdempotencyV2Record,
    reconcileAfter: Date
  ): Promise<RepositoryResult<UnsafeCommandIdempotencyV2Record>> {
    const now = (this.deps.now ?? (() => new Date()))()
    if (!validDate(record.leaseExpiresAt) || !validDate(now)) {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency state conflict")
    }
    const result = await this.collection().findOneAndUpdate(
      {
        ...exactSettlementBeneficiaryClaimIdentity(record),
        state: "IN_PROGRESS",
        leaseExpiresAt: record.leaseExpiresAt,
        safeResponseRef: null,
        reconcileAfter: null,
        purgeAfter: null,
      },
      {
        $set: {
          state: "UNCERTAIN_RECONCILIATION_REQUIRED",
          statusCode: null,
          resourceVersion: null,
          safeResponseRef: null,
          leaseExpiresAt: null,
          reconcileAfter,
          purgeAfter: null,
          updatedAt: now,
          version: record.version + 1,
        },
      },
      {
        projection: UNSAFE_COMMAND_IDEMPOTENCY_V2_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Idempotency state conflict")
    }
    const mapped = mapV2Record(result)
    if (!mapped) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Idempotency record invalid"
      )
    }
    return repositorySuccess(mapped)
  }
}
