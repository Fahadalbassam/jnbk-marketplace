import "server-only"

import { randomUUID } from "node:crypto"

import type { Db, Filter } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"
import type {
  CreateWebSessionInput,
  RotateWebSessionForStepUpInput,
  RotateWebSessionForStepUpResult,
  WebSessionDocument,
  WebSessionProjection,
} from "@/lib/db/repositories/web-session-document"
import {
  WEB_SESSION_PROJECTION,
  WEB_SESSION_STATUSES,
} from "@/lib/db/repositories/web-session-document"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { rethrowMongoTransactionControlError } from "@/lib/db/repositories/insert-error"

function isPositiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0
}

function isValidWebSession(
  value: WebSessionDocument
): value is WebSessionProjection {
  return (
    value._id === value.sessionId &&
    typeof value.userId === "string" &&
    typeof value.identityLinkId === "string" &&
    value.identityLinkId.length > 0 &&
    typeof value.tokenDigest === "string" &&
    /^wsrd1_[A-Za-z0-9_-]{43}$/.test(value.tokenDigest) &&
    WEB_SESSION_STATUSES.includes(value.status) &&
    isPositiveSafeInteger(value.securityVersion) &&
    isPositiveSafeInteger(value.version) &&
    value.createdAt instanceof Date &&
    value.updatedAt instanceof Date &&
    value.lastSeenAt instanceof Date &&
    value.idleExpiresAt instanceof Date &&
    value.absoluteExpiresAt instanceof Date &&
    value.purgeAfter instanceof Date &&
    value.idleExpiresAt.getTime() <= value.absoluteExpiresAt.getTime() &&
    value.purgeAfter.getTime() >= value.absoluteExpiresAt.getTime()
  )
}

export class WebSessionRepository {
  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {}

  private collection() {
    return this.deps.db.collection<WebSessionDocument>(
      this.deps.collectionName ?? "sessions"
    )
  }

  private validate(
    value: WebSessionDocument | null
  ): RepositoryResult<WebSessionProjection | null> {
    if (!value) return repositorySuccess(null)
    return isValidWebSession(value)
      ? repositorySuccess(value)
      : repositoryFailure("VALIDATION_FAILED", "Web session is invalid")
  }

  async create(
    ctx: RepositoryContext,
    input: CreateWebSessionInput
  ): Promise<RepositoryResult<WebSessionProjection>> {
    if (
      !isPositiveSafeInteger(input.securityVersion) ||
      !isPositiveSafeInteger(input.idleSeconds) ||
      !isPositiveSafeInteger(input.absoluteSeconds) ||
      input.absoluteSeconds <= input.idleSeconds ||
      !/^wsrd1_[A-Za-z0-9_-]{43}$/.test(input.tokenDigest)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Web session input is invalid"
      )
    }

    const sessionId = randomUUID()
    const absoluteExpiresAt = new Date(
      input.now.getTime() + input.absoluteSeconds * 1_000
    )
    const document: WebSessionDocument = {
      _id: sessionId,
      sessionId,
      userId: input.userId,
      identityLinkId: input.identityLinkId,
      tokenDigest: input.tokenDigest,
      securityVersion: input.securityVersion,
      status: "active",
      createdAt: input.now,
      updatedAt: input.now,
      lastSeenAt: input.now,
      idleExpiresAt: new Date(input.now.getTime() + input.idleSeconds * 1_000),
      absoluteExpiresAt,
      purgeAfter: absoluteExpiresAt,
      version: 1,
    }

    try {
      await this.collection().insertOne(document, { session: ctx.session })
      return repositorySuccess(document)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (ctx.session?.inTransaction() === true) {
        throw error
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Web session creation unavailable"
      )
    }
  }

  async findActiveByDigestForUser(
    ctx: RepositoryContext,
    tokenDigest: string,
    userId: InternalUserId
  ): Promise<RepositoryResult<WebSessionProjection | null>> {
    try {
      const value = await this.collection().findOne(
        { tokenDigest, userId, status: "active" },
        { projection: WEB_SESSION_PROJECTION, session: ctx.session }
      )
      return this.validate(value)
    } catch {
      return repositoryFailure("UNAVAILABLE", "Web session lookup unavailable")
    }
  }

  /** Signed socket sid/sub lookup; the identity link comes from current stored truth. */
  async findActiveByIdForUser(
    ctx: RepositoryContext,
    sessionId: string,
    userId: InternalUserId
  ): Promise<RepositoryResult<WebSessionProjection | null>> {
    try {
      return this.validate(
        await this.collection().findOne(
          { _id: sessionId, sessionId, userId, status: "active" },
          { projection: WEB_SESSION_PROJECTION, session: ctx.session }
        )
      )
    } catch {
      return repositoryFailure("UNAVAILABLE", "Web session lookup unavailable")
    }
  }

  async touchIdleExpiry(
    ctx: RepositoryContext,
    session: WebSessionProjection,
    now: Date,
    idleSeconds: number
  ): Promise<RepositoryResult<WebSessionProjection>> {
    const idleExpiresAt = new Date(
      Math.min(
        now.getTime() + idleSeconds * 1_000,
        session.absoluteExpiresAt.getTime()
      )
    )
    try {
      const updated = await this.collection().findOneAndUpdate(
        {
          _id: session.sessionId,
          userId: session.userId,
          tokenDigest: session.tokenDigest,
          status: "active",
          securityVersion: session.securityVersion,
          idleExpiresAt: { $gt: now },
          absoluteExpiresAt: { $gt: now },
          version: session.version,
        } as Filter<WebSessionDocument>,
        {
          $set: {
            lastSeenAt: now,
            idleExpiresAt,
            updatedAt: now,
            version: session.version + 1,
          },
        },
        {
          projection: WEB_SESSION_PROJECTION,
          returnDocument: "after",
          session: ctx.session,
        }
      )
      const validated = this.validate(updated)
      if (validated.ok && validated.value)
        return repositorySuccess(validated.value)

      const concurrent = await this.findActiveByDigestForUser(
        ctx,
        session.tokenDigest,
        session.userId
      )
      if (!concurrent.ok) return concurrent
      if (
        concurrent.value &&
        concurrent.value.securityVersion === session.securityVersion &&
        concurrent.value.idleExpiresAt.getTime() > now.getTime() &&
        concurrent.value.absoluteExpiresAt.getTime() > now.getTime()
      ) {
        return repositorySuccess(concurrent.value)
      }
      return repositoryFailure("VERSION_CONFLICT", "Web session touch conflict")
    } catch {
      return repositoryFailure("UNAVAILABLE", "Web session touch unavailable")
    }
  }

  async revokeCurrent(
    ctx: RepositoryContext,
    session: WebSessionProjection,
    now: Date
  ): Promise<RepositoryResult<WebSessionProjection>> {
    return this.revokeOwned(
      ctx,
      session.userId,
      session.sessionId,
      now,
      "current_logout"
    )
  }

  async revokeOwned(
    ctx: RepositoryContext,
    userId: InternalUserId,
    sessionId: string,
    now: Date,
    reason = "selective_revoke"
  ): Promise<RepositoryResult<WebSessionProjection>> {
    try {
      const updated = await this.collection().findOneAndUpdate(
        { _id: sessionId, userId, status: "active" },
        {
          $set: {
            status: "revoked",
            revokedAt: now,
            revocationReason: reason,
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        {
          projection: WEB_SESSION_PROJECTION,
          returnDocument: "after",
          session: ctx.session,
        }
      )
      const validated = this.validate(updated)
      if (validated.ok && validated.value)
        return repositorySuccess(validated.value)

      const current = await this.collection().findOne(
        { _id: sessionId, userId },
        { projection: WEB_SESSION_PROJECTION, session: ctx.session }
      )
      const currentValidated = this.validate(current)
      if (!currentValidated.ok) return currentValidated
      if (!currentValidated.value) {
        return repositoryFailure("NOT_FOUND", "Web session not found")
      }
      return currentValidated.value.status === "active"
        ? repositoryFailure("STATE_CONFLICT", "Web session revoke conflict")
        : repositorySuccess(currentValidated.value)
    } catch {
      return repositoryFailure("UNAVAILABLE", "Web session revoke unavailable")
    }
  }

  async rotateForStepUp(
    ctx: RepositoryContext,
    input: RotateWebSessionForStepUpInput
  ): Promise<RepositoryResult<RotateWebSessionForStepUpResult>> {
    const predecessor = input.predecessor
    const now = input.now

    if (
      !isPositiveSafeInteger(input.idleSeconds) ||
      !isPositiveSafeInteger(input.absoluteSeconds) ||
      input.absoluteSeconds <= input.idleSeconds ||
      !/^wsrd1_[A-Za-z0-9_-]{43}$/.test(input.successorTokenDigest) ||
      predecessor.status !== "active" ||
      predecessor.idleExpiresAt.getTime() <= now.getTime() ||
      predecessor.absoluteExpiresAt.getTime() <= now.getTime()
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Web session step-up rotation input invalid"
      )
    }

    try {
      const revoked = await this.collection().findOneAndUpdate(
        {
          _id: predecessor.sessionId,
          userId: predecessor.userId,
          identityLinkId: predecessor.identityLinkId,
          tokenDigest: predecessor.tokenDigest,
          securityVersion: predecessor.securityVersion,
          status: "active",
          idleExpiresAt: { $gt: now },
          absoluteExpiresAt: { $gt: now },
          version: predecessor.version,
        } as Filter<WebSessionDocument>,
        {
          $set: {
            status: "revoked",
            revokedAt: now,
            revocationReason: "step_up_rotation",
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        {
          projection: WEB_SESSION_PROJECTION,
          returnDocument: "after",
          session: ctx.session,
        }
      )

      const revokedValidated = this.validate(revoked)
      if (!revokedValidated.ok || !revokedValidated.value) {
        const current = await this.collection().findOne(
          { _id: predecessor.sessionId, userId: predecessor.userId },
          { projection: WEB_SESSION_PROJECTION, session: ctx.session }
        )
        const currentValidated = this.validate(current)
        if (!currentValidated.ok) return currentValidated
        if (!currentValidated.value) {
          return repositoryFailure("NOT_FOUND", "Web session not found")
        }
        if (currentValidated.value.status === "active") {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Web session step-up rotation conflict"
          )
        }
        if (
          currentValidated.value.revocationReason === "step_up_rotation" &&
          currentValidated.value.status === "revoked"
        ) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Web session step-up rotation replay denied"
          )
        }
        return repositoryFailure(
          "STATE_CONFLICT",
          "Web session step-up rotation denied"
        )
      }

      const created = await this.create(ctx, {
        userId: predecessor.userId,
        identityLinkId: predecessor.identityLinkId,
        tokenDigest: input.successorTokenDigest,
        securityVersion: predecessor.securityVersion,
        idleSeconds: input.idleSeconds,
        absoluteSeconds: input.absoluteSeconds,
        now,
      })
      if (!created.ok) {
        return created
      }

      return repositorySuccess(
        Object.freeze({
          predecessor: revokedValidated.value,
          successor: created.value,
        })
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (ctx.session?.inTransaction() === true) {
        throw error
      }
      return repositoryFailure(
        "UNAVAILABLE",
        "Web session step-up rotation unavailable"
      )
    }
  }

  async revokeAllForUser(
    ctx: RepositoryContext,
    userId: InternalUserId,
    now: Date
  ): Promise<RepositoryResult<{ revokedCount: number }>> {
    try {
      const result = await this.collection().updateMany(
        { userId, status: "active" } as Filter<WebSessionDocument>,
        {
          $set: {
            status: "revoked",
            revokedAt: now,
            revocationReason: "logout_all",
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        { session: ctx.session }
      )
      return repositorySuccess({ revokedCount: result.modifiedCount })
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Web session bulk revoke unavailable"
      )
    }
  }
}
