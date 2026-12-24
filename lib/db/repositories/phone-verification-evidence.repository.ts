import "server-only"

import type { Db } from "mongodb"

import type { PhoneVerificationPurpose } from "@/lib/account/phone-verification"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  PHONE_VERIFICATION_EVIDENCE_PROJECTION,
  type PhoneVerificationEvidenceDocument,
} from "@/lib/db/repositories/phone-verification-evidence-document"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"

export class PhoneVerificationEvidenceRepository {
  private readonly collectionName: string

  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {
    this.collectionName = deps.collectionName ?? "phone_verification_evidence"
  }

  private collection() {
    return this.deps.db.collection<PhoneVerificationEvidenceDocument>(
      this.collectionName
    )
  }

  async findCurrentByOwnerPurpose(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      purpose: PhoneVerificationPurpose
      now: Date
    }>
  ): Promise<RepositoryResult<PhoneVerificationEvidenceDocument | null>> {
    const value = await this.collection().findOne(
      {
        ownerUserId: input.ownerUserId,
        purpose: input.purpose,
        status: "CURRENT",
        $or: [
          { expiresAt: { $exists: false } },
          { expiresAt: { $gt: input.now } },
        ],
      },
      {
        projection: PHONE_VERIFICATION_EVIDENCE_PROJECTION,
        session: ctx.session,
      }
    )
    return repositorySuccess(value)
  }

  async findByOwnerChallenge(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      challengeId: string
    }>
  ): Promise<RepositoryResult<PhoneVerificationEvidenceDocument | null>> {
    const value = await this.collection().findOne(
      {
        ownerUserId: input.ownerUserId,
        challengeId: input.challengeId,
      },
      {
        projection: PHONE_VERIFICATION_EVIDENCE_PROJECTION,
        session: ctx.session,
      }
    )
    return repositorySuccess(value)
  }

  async supersedeCurrent(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      purpose: PhoneVerificationPurpose
      now: Date
    }>
  ): Promise<RepositoryResult<{ supersededCount: number }>> {
    const result = await this.collection().updateMany(
      {
        ownerUserId: input.ownerUserId,
        purpose: input.purpose,
        status: "CURRENT",
      },
      {
        $set: { status: "SUPERSEDED", supersededAt: input.now },
        $inc: { version: 1 },
      },
      { session: ctx.session }
    )
    return repositorySuccess({ supersededCount: result.modifiedCount })
  }

  async create(
    ctx: RepositoryContext,
    evidence: PhoneVerificationEvidenceDocument
  ): Promise<RepositoryResult<PhoneVerificationEvidenceDocument>> {
    const transactionScoped = ctx.session?.inTransaction() === true
    try {
      // The MongoDB driver adds `_id` to its input when one is absent. Domain
      // evidence is frozen, so give the driver an extensible persistence copy.
      const inserted = await this.collection().insertOne(
        { ...evidence },
        {
          session: ctx.session,
        }
      )
      if (isAcknowledgedInsertResult(inserted)) {
        return repositorySuccess(evidence)
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Evidence create conflict")
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure("VALIDATION_FAILED", "Evidence is invalid")
      }
      if (transactionScoped) throw error
    }

    try {
      const recovered = await this.collection().findOne(
        {
          ownerUserId: evidence.ownerUserId,
          evidenceId: evidence.evidenceId,
        },
        {
          projection: PHONE_VERIFICATION_EVIDENCE_PROJECTION,
          session: ctx.session,
        }
      )
      if (recovered) return repositorySuccess(recovered)
    } catch {
      // The write and recovery read remain outcome-uncertain.
    }
    return repositoryFailure(
      "UNCERTAIN_WRITE",
      "Evidence creation outcome is uncertain"
    )
  }
}
