import "server-only"

import type { Db, Filter } from "mongodb"

import type {
  AuthCallbackIdempotencyDocument,
  AuthCallbackIdempotencyProjection,
  ClaimAuthCallbackIdempotencyInput,
  CompleteAuthCallbackIdempotencyInput,
} from "@/lib/db/repositories/auth-callback-idempotency-document"
import {
  AUTH_CALLBACK_IDEMPOTENCY_PROJECTION,
  isValidAuthCallbackIdempotencyProjection,
} from "@/lib/db/repositories/auth-callback-idempotency-document"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"

export type AuthCallbackIdempotencyRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class AuthCallbackIdempotencyRepository {
  private readonly collectionName: string

  constructor(private readonly deps: AuthCallbackIdempotencyRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "auth_callback_idempotency"
  }

  private collection() {
    return this.deps.db.collection<AuthCallbackIdempotencyDocument>(
      this.collectionName
    )
  }

  async findByPrincipalDigest(
    ctx: RepositoryContext,
    principalDigest: string
  ): Promise<RepositoryResult<AuthCallbackIdempotencyProjection | null>> {
    void ctx

    try {
      const doc = await this.collection().findOne(
        { principalDigest },
        {
          projection: AUTH_CALLBACK_IDEMPOTENCY_PROJECTION,
          session: ctx.session,
        }
      )
      if (!doc) return repositorySuccess(null)
      return isValidAuthCallbackIdempotencyProjection(doc)
        ? repositorySuccess(doc)
        : repositoryFailure(
            "VALIDATION_FAILED",
            "Idempotency record is invalid"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Idempotency lookup unavailable")
    }
  }

  async claim(
    ctx: RepositoryContext,
    input: ClaimAuthCallbackIdempotencyInput
  ): Promise<RepositoryResult<AuthCallbackIdempotencyProjection>> {
    const now = new Date()
    const document: AuthCallbackIdempotencyDocument = {
      _id: input.recordId,
      principalDigest: input.principalDigest,
      issuer: input.issuer,
      subject: input.subject,
      status: "in_progress",
      createdAt: now,
      updatedAt: now,
      expiresAt: input.expiresAt,
      version: 1,
    }

    if (!isValidAuthCallbackIdempotencyProjection(document)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Idempotency claim is invalid"
      )
    }

    try {
      const result = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Idempotency claim outcome is uncertain"
        )
      }
      return repositorySuccess({
        _id: document._id,
        principalDigest: document.principalDigest,
        issuer: document.issuer,
        subject: document.subject,
        status: document.status,
        version: document.version,
      })
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (!isMongoDuplicateKeyError(error)) {
        return repositoryFailure("UNAVAILABLE", "Idempotency claim unavailable")
      }
      const existing = await this.findByPrincipalDigest(
        ctx,
        input.principalDigest
      )
      if (existing.ok && existing.value) {
        return repositorySuccess(existing.value)
      }
      return repositoryFailure("STATE_CONFLICT", "Idempotency claim conflict")
    }
  }

  async complete(
    ctx: RepositoryContext,
    input: CompleteAuthCallbackIdempotencyInput
  ): Promise<RepositoryResult<AuthCallbackIdempotencyProjection>> {
    const filter: Filter<AuthCallbackIdempotencyDocument> = {
      principalDigest: input.principalDigest,
      issuer: input.expectedIssuer,
      subject: input.expectedSubject,
      status: { $in: ["in_progress", "failed"] },
      version: input.expectedVersion,
    }

    try {
      const result = await this.collection().findOneAndUpdate(
        filter,
        {
          $set: {
            status: "completed",
            userId: input.userId,
            linkId: input.linkId,
            updatedAt: new Date(),
            version: input.expectedVersion + 1,
          },
        },
        {
          projection: AUTH_CALLBACK_IDEMPOTENCY_PROJECTION,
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
      return isValidAuthCallbackIdempotencyProjection(result)
        ? repositorySuccess(result)
        : repositoryFailure(
            "VALIDATION_FAILED",
            "Completed idempotency record is invalid"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Idempotency completion unavailable"
      )
    }
  }

  async markFailed(
    ctx: RepositoryContext,
    principalDigest: string,
    expectedVersion: number
  ): Promise<RepositoryResult<AuthCallbackIdempotencyProjection>> {
    const filter: Filter<AuthCallbackIdempotencyDocument> = {
      principalDigest,
      status: { $in: ["in_progress", "failed"] },
      version: expectedVersion,
    }

    try {
      const result = await this.collection().findOneAndUpdate(
        filter,
        {
          $set: {
            status: "failed",
            updatedAt: new Date(),
            version: expectedVersion + 1,
          },
        },
        {
          projection: AUTH_CALLBACK_IDEMPOTENCY_PROJECTION,
          returnDocument: "after",
          session: ctx.session,
        }
      )

      if (!result) {
        return repositoryFailure(
          "VERSION_CONFLICT",
          "Idempotency failure update conflict"
        )
      }
      return isValidAuthCallbackIdempotencyProjection(result)
        ? repositorySuccess(result)
        : repositoryFailure(
            "VALIDATION_FAILED",
            "Failed idempotency record is invalid"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Idempotency failure update unavailable"
      )
    }
  }
}
