import "server-only"

import type { Db, Filter } from "mongodb"

import type {
  AllowedSettlementBeneficiaryPatch,
  CreateInitialVerifiedSettlementBeneficiaryInput,
  CreateSettlementBeneficiaryInput,
  SettlementBeneficiaryDocument,
  SettlementBeneficiaryProjection,
} from "@/lib/db/repositories/settlement-beneficiary-document"
import {
  createInitialVerifiedSettlementBeneficiaryDocument,
  parseInitialVerifiedSettlementBeneficiaryDocument,
  SETTLEMENT_BENEFICIARY_PROJECTION,
} from "@/lib/db/repositories/settlement-beneficiary-document"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertStrictUpdateShape,
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type OwnershipFilter,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"

export type SettlementBeneficiaryRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

const ACTIVE_STATUSES = [
  "PENDING_VERIFICATION",
  "VERIFIED",
  "REJECTED",
  "SUSPENDED",
] as const

export class SettlementBeneficiaryRepository {
  private readonly collectionName: string

  constructor(private readonly deps: SettlementBeneficiaryRepositoryDeps) {
    this.collectionName =
      deps.collectionName ?? "seller_settlement_beneficiaries"
  }

  private collection() {
    return this.deps.db.collection<SettlementBeneficiaryDocument>(
      this.collectionName
    )
  }

  async findActiveByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter
  ): Promise<RepositoryResult<SettlementBeneficiaryProjection | null>> {
    void ctx
    parseInternalUserId(owner.ownerUserId)

    const doc = await this.collection().findOne(
      {
        ownerUserId: owner.ownerUserId,
        status: { $in: ACTIVE_STATUSES },
      },
      { projection: SETTLEMENT_BENEFICIARY_PROJECTION, session: ctx.session }
    )

    return repositorySuccess(doc)
  }

  async findAnyByOwner(
    ctx: TransactionalRepositoryContext,
    owner: OwnershipFilter
  ): Promise<
    RepositoryResult<Pick<
      SettlementBeneficiaryProjection,
      "_id" | "status"
    > | null>
  > {
    assertTransactionalRepositoryContext(ctx)
    parseInternalUserId(owner.ownerUserId)

    const doc = await this.collection().findOne(
      { ownerUserId: owner.ownerUserId },
      { projection: { _id: 1, status: 1 }, session: ctx.session }
    )

    return repositorySuccess(doc)
  }

  async createInitialVerifiedBeneficiary(
    ctx: TransactionalRepositoryContext,
    input: CreateInitialVerifiedSettlementBeneficiaryInput
  ): Promise<RepositoryResult<SettlementBeneficiaryProjection>> {
    assertTransactionalRepositoryContext(ctx)
    const document = createInitialVerifiedSettlementBeneficiaryDocument(input)
    const projection =
      parseInitialVerifiedSettlementBeneficiaryDocument(document)
    if (!projection) {
      return repositoryFailure("VALIDATION_FAILED", "Beneficiary is invalid")
    }

    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Beneficiary creation outcome is uncertain"
        )
      }
      return repositorySuccess(projection)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Beneficiary already exists")
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure("VALIDATION_FAILED", "Beneficiary is invalid")
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Beneficiary creation unavailable"
      )
    }
  }

  async findByFingerprint(
    ctx: RepositoryContext,
    fingerprint: string
  ): Promise<RepositoryResult<SettlementBeneficiaryProjection | null>> {
    void ctx

    const doc = await this.collection().findOne(
      {
        ibanFingerprint: fingerprint,
        status: { $in: ACTIVE_STATUSES },
      },
      { projection: SETTLEMENT_BENEFICIARY_PROJECTION, session: ctx.session }
    )

    return repositorySuccess(doc)
  }

  async findByOwnerAndId(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    beneficiaryId: string
  ): Promise<RepositoryResult<SettlementBeneficiaryProjection | null>> {
    void ctx
    parseInternalUserId(owner.ownerUserId)

    const doc = await this.collection().findOne(
      { _id: beneficiaryId, ownerUserId: owner.ownerUserId },
      { projection: SETTLEMENT_BENEFICIARY_PROJECTION, session: ctx.session }
    )

    return repositorySuccess(doc)
  }

  async createBeneficiary(
    ctx: RepositoryContext,
    input: CreateSettlementBeneficiaryInput
  ): Promise<RepositoryResult<SettlementBeneficiaryProjection>> {
    const now = new Date()
    const document: SettlementBeneficiaryDocument = {
      _id: input.beneficiaryId,
      ownerUserId: input.ownerUserId,
      country: "SA",
      ibanEnvelope: input.ibanEnvelope,
      ibanFingerprint: input.ibanFingerprint,
      ibanLastFour: input.ibanLastFour,
      bankCode: input.bankCode,
      bankDisplayName: input.bankDisplayName,
      beneficiaryName: input.beneficiaryName,
      bic: input.bic ?? null,
      status: "PENDING_VERIFICATION",
      verificationMethod: null,
      verifiedAt: null,
      verifiedBy: null,
      changeRequestedAt: now,
      settlementHoldUntil: null,
      supersededById: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    }

    try {
      const inserted = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (!isAcknowledgedInsertResult(inserted)) {
        try {
          const recovered = await this.collection().findOne(
            { _id: document._id },
            {
              projection: SETTLEMENT_BENEFICIARY_PROJECTION,
              session: ctx.session,
            }
          )
          if (recovered) {
            return repositorySuccess(recovered)
          }
        } catch {
          // The write and recovery read remain outcome-uncertain.
        }
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Beneficiary creation outcome is uncertain"
        )
      }
      return repositorySuccess({
        _id: document._id,
        ownerUserId: document.ownerUserId,
        country: document.country,
        ibanEnvelope: document.ibanEnvelope,
        ibanFingerprint: document.ibanFingerprint,
        ibanLastFour: document.ibanLastFour,
        bankCode: document.bankCode,
        bankDisplayName: document.bankDisplayName,
        beneficiaryName: document.beneficiaryName,
        bic: document.bic,
        status: document.status,
        verificationMethod: document.verificationMethod,
        verifiedAt: document.verifiedAt,
        verifiedBy: document.verifiedBy,
        changeRequestedAt: document.changeRequestedAt,
        settlementHoldUntil: document.settlementHoldUntil,
        supersededById: document.supersededById,
        createdAt: document.createdAt,
        updatedAt: document.updatedAt,
        version: document.version,
      })
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Beneficiary already exists")
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure("VALIDATION_FAILED", "Beneficiary is invalid")
      }

      try {
        const recovered = await this.collection().findOne(
          { _id: document._id },
          {
            projection: SETTLEMENT_BENEFICIARY_PROJECTION,
            session: ctx.session,
          }
        )
        if (recovered) {
          return repositorySuccess(recovered)
        }
      } catch {
        // The write and recovery read remain outcome-uncertain.
      }

      return repositoryFailure(
        "UNCERTAIN_WRITE",
        "Beneficiary creation outcome is uncertain"
      )
    }
  }

  async updateByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    beneficiaryId: string,
    expectedVersion: number,
    patch: AllowedSettlementBeneficiaryPatch
  ): Promise<RepositoryResult<SettlementBeneficiaryProjection>> {
    assertStrictUpdateShape<AllowedSettlementBeneficiaryPatch>(patch)
    parseInternalUserId(owner.ownerUserId)

    const filter: Filter<SettlementBeneficiaryDocument> = {
      _id: beneficiaryId,
      ownerUserId: owner.ownerUserId,
      version: expectedVersion,
    }

    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          ...patch,
          updatedAt: new Date(),
          version: expectedVersion + 1,
        },
      },
      {
        projection: SETTLEMENT_BENEFICIARY_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Beneficiary version conflict"
      )
    }

    return repositorySuccess(result)
  }
}
