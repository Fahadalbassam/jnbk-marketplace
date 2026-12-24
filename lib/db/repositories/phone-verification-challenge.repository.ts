import "server-only"

import type { Db, Filter } from "mongodb"

import type {
  PhoneCredentialBinding,
  PhoneVerificationChallengeStatus,
  PhoneVerificationPurpose,
} from "@/lib/account/phone-verification"
import { ACCOUNT_PHONE_CHALLENGE_RETENTION_MS } from "@/lib/account/phone-verification/policy"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  PHONE_VERIFICATION_CHALLENGE_PROJECTION,
  type PhoneVerificationChallengeDocument,
} from "@/lib/db/repositories/phone-verification-challenge-document"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"

export class PhoneVerificationChallengeRepository {
  private readonly collectionName: string

  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {
    this.collectionName = deps.collectionName ?? "phone_verification_challenges"
  }

  private collection() {
    return this.deps.db.collection<PhoneVerificationChallengeDocument>(
      this.collectionName
    )
  }

  async findByOwnerAndId(
    ctx: RepositoryContext,
    ownerUserId: InternalUserId,
    challengeId: string
  ): Promise<RepositoryResult<PhoneVerificationChallengeDocument | null>> {
    const value = await this.collection().findOne(
      { ownerUserId, challengeId },
      {
        projection: PHONE_VERIFICATION_CHALLENGE_PROJECTION,
        session: ctx.session,
      }
    )
    return repositorySuccess(value)
  }

  async findReusableActive(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      purpose: PhoneVerificationPurpose
      canonicalPhoneDigest: string
      credentialBinding: PhoneCredentialBinding
      now: Date
    }>
  ): Promise<RepositoryResult<PhoneVerificationChallengeDocument | null>> {
    const value = await this.collection().findOne(
      {
        ownerUserId: input.ownerUserId,
        purpose: input.purpose,
        canonicalPhoneDigest: input.canonicalPhoneDigest,
        "credentialBinding.type": input.credentialBinding.type,
        "credentialBinding.referenceDigest":
          input.credentialBinding.referenceDigest,
        status: {
          $in: [
            "DISPATCHING",
            "PENDING",
            "VERIFYING",
            "DELIVERY_UNCERTAIN",
            "VERIFICATION_UNCERTAIN",
          ],
        },
        expiresAt: { $gt: input.now },
      },
      {
        projection: PHONE_VERIFICATION_CHALLENGE_PROJECTION,
        sort: { createdAt: -1 },
        session: ctx.session,
      }
    )
    return repositorySuccess(value)
  }

  async findActiveForOwnerPurpose(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      purpose: PhoneVerificationPurpose
      now: Date
    }>
  ): Promise<RepositoryResult<PhoneVerificationChallengeDocument | null>> {
    const value = await this.collection().findOne(
      {
        ownerUserId: input.ownerUserId,
        purpose: input.purpose,
        status: {
          $in: [
            "DISPATCHING",
            "PENDING",
            "VERIFYING",
            "DELIVERY_UNCERTAIN",
            "VERIFICATION_UNCERTAIN",
          ],
        },
        expiresAt: { $gt: input.now },
      },
      {
        projection: PHONE_VERIFICATION_CHALLENGE_PROJECTION,
        sort: { createdAt: -1 },
        session: ctx.session,
      }
    )
    return repositorySuccess(value)
  }

  async expireActiveForOwnerPurpose(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      purpose: PhoneVerificationPurpose
      now: Date
    }>
  ): Promise<RepositoryResult<{ expiredCount: number }>> {
    const result = await this.collection().updateMany(
      {
        ownerUserId: input.ownerUserId,
        purpose: input.purpose,
        status: {
          $in: [
            "DISPATCHING",
            "PENDING",
            "VERIFYING",
            "DELIVERY_UNCERTAIN",
            "VERIFICATION_UNCERTAIN",
          ],
        },
        expiresAt: { $lte: input.now },
      },
      [
        {
          $set: {
            status: "EXPIRED",
            // Uncertain provider outcomes already carry the first terminal
            // observation. Expiry may close their active slot, but must never
            // move retention later than that earlier terminal condition.
            terminalAt: { $ifNull: ["$terminalAt", "$expiresAt"] },
            purgeAfter: {
              $ifNull: [
                "$purgeAfter",
                {
                  $add: ["$expiresAt", ACCOUNT_PHONE_CHALLENGE_RETENTION_MS],
                },
              ],
            },
            version: { $add: ["$version", 1] },
          },
        },
      ],
      { session: ctx.session }
    )
    return repositorySuccess({ expiredCount: result.modifiedCount })
  }

  async create(
    ctx: RepositoryContext,
    challenge: PhoneVerificationChallengeDocument
  ): Promise<RepositoryResult<PhoneVerificationChallengeDocument>> {
    const transactionScoped = ctx.session?.inTransaction() === true
    try {
      // The MongoDB driver adds `_id` to its input when one is absent. Domain
      // challenges are frozen, so give the driver an extensible persistence copy.
      const inserted = await this.collection().insertOne(
        { ...challenge },
        {
          session: ctx.session,
        }
      )
      if (isAcknowledgedInsertResult(inserted)) {
        return repositorySuccess(challenge)
      }
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure("STATE_CONFLICT", "Challenge create conflict")
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure("VALIDATION_FAILED", "Challenge is invalid")
      }
      // A failed insert cannot commit while this transaction is still under
      // the required runner's control. Let that runner abort/classify (and let
      // the Mongo driver retry labeled transient failures) instead of trying a
      // recovery read in an already-aborted transaction and falsely reporting
      // an uncertain durable write.
      if (transactionScoped) throw error
    }

    try {
      const recovered = await this.collection().findOne(
        {
          ownerUserId: challenge.ownerUserId,
          challengeId: challenge.challengeId,
        },
        {
          projection: PHONE_VERIFICATION_CHALLENGE_PROJECTION,
          session: ctx.session,
        }
      )
      if (recovered) return repositorySuccess(recovered)
    } catch {
      // The write and recovery read remain outcome-uncertain.
    }
    return repositoryFailure(
      "UNCERTAIN_WRITE",
      "Challenge creation outcome is uncertain"
    )
  }

  async transition(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      challengeId: string
      expectedVersion: number
      from: readonly PhoneVerificationChallengeStatus[]
      patch: Partial<
        Pick<
          PhoneVerificationChallengeDocument,
          | "status"
          | "verificationAttemptId"
          | "consumedAt"
          | "terminalAt"
          | "supersededAt"
          | "providerReferenceDigest"
          | "purgeAfter"
        >
      >
      verificationAttemptId?: string
      incrementAttemptCount?: boolean
    }>
  ): Promise<RepositoryResult<PhoneVerificationChallengeDocument>> {
    const value = await this.collection().findOneAndUpdate(
      {
        ownerUserId: input.ownerUserId,
        challengeId: input.challengeId,
        version: input.expectedVersion,
        status: { $in: [...input.from] },
        ...(input.verificationAttemptId
          ? { verificationAttemptId: input.verificationAttemptId }
          : {}),
      },
      {
        $set: input.patch,
        $inc: {
          version: 1,
          ...(input.incrementAttemptCount ? { attemptCount: 1 } : {}),
        },
      },
      {
        projection: PHONE_VERIFICATION_CHALLENGE_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    return value
      ? repositorySuccess(value)
      : repositoryFailure("VERSION_CONFLICT", "Challenge transition conflict")
  }

  async reserveAttempt(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      challengeId: string
      purpose: PhoneVerificationPurpose
      credentialBinding: PhoneCredentialBinding
      verificationAttemptId: string
      now: Date
    }>
  ): Promise<RepositoryResult<PhoneVerificationChallengeDocument>> {
    const filter: Filter<PhoneVerificationChallengeDocument> = {
      ownerUserId: input.ownerUserId,
      challengeId: input.challengeId,
      purpose: input.purpose,
      "credentialBinding.type": input.credentialBinding.type,
      "credentialBinding.referenceDigest":
        input.credentialBinding.referenceDigest,
      status: "PENDING",
      expiresAt: { $gt: input.now },
      $expr: { $lt: ["$attemptCount", "$maxAttempts"] },
    }
    const value = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          status: "VERIFYING",
          verificationAttemptId: input.verificationAttemptId,
        },
        $inc: { version: 1 },
      },
      {
        projection: PHONE_VERIFICATION_CHALLENGE_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    return value
      ? repositorySuccess(value)
      : repositoryFailure("STATE_CONFLICT", "Challenge cannot be verified")
  }
}
