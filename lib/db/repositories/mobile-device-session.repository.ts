import "server-only"

import { randomUUID } from "node:crypto"

import type { Db, Filter } from "mongodb"

import { isMongoDuplicateKeyError } from "@/lib/db/repositories/insert-error"
import type {
  CreateMobileDeviceSessionInput,
  MobileDeviceSessionDocument,
  MobileDeviceSessionProjection,
} from "@/lib/db/repositories/mobile-device-session-document"
import { MOBILE_DEVICE_SESSION_PROJECTION } from "@/lib/db/repositories/mobile-device-session-document"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import type { InternalUserId } from "@/lib/db/object-id"

function isPositiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0
}

function isValidProjection(
  value: MobileDeviceSessionDocument
): value is MobileDeviceSessionProjection {
  return (
    value._id === value.deviceSessionId &&
    isPositiveSafeInteger(value.securityVersion) &&
    isPositiveSafeInteger(value.version) &&
    value.createdAt instanceof Date &&
    value.lastSeenAt instanceof Date &&
    value.idleExpiresAt instanceof Date &&
    value.absoluteExpiresAt instanceof Date
  )
}

export class MobileDeviceSessionRepository {
  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {}

  private collection() {
    return this.deps.db.collection<MobileDeviceSessionDocument>(
      this.deps.collectionName ?? "mobile_device_sessions"
    )
  }

  private validate(
    value: MobileDeviceSessionDocument | null
  ): RepositoryResult<MobileDeviceSessionProjection | null> {
    if (!value) return repositorySuccess(null)
    return isValidProjection(value)
      ? repositorySuccess(value)
      : repositoryFailure("VALIDATION_FAILED", "Device session is invalid")
  }

  async findByIdForUser(
    ctx: RepositoryContext,
    deviceSessionId: string,
    userId: InternalUserId
  ): Promise<RepositoryResult<MobileDeviceSessionProjection | null>> {
    const value = await this.collection().findOne(
      { _id: deviceSessionId, userId },
      { projection: MOBILE_DEVICE_SESSION_PROJECTION, session: ctx.session }
    )
    return this.validate(value)
  }

  async createOrReuseForInstallation(
    ctx: RepositoryContext,
    input: CreateMobileDeviceSessionInput
  ): Promise<RepositoryResult<{ session: MobileDeviceSessionProjection; reused: boolean }>> {
    const existing = await this.collection().findOne(
      {
        userId: input.userId,
        installationId: input.installationId,
        status: "active",
      },
      { projection: MOBILE_DEVICE_SESSION_PROJECTION, session: ctx.session }
    )
    if (existing) {
      const validated = this.validate(existing)
      if (!validated.ok) return validated
      const session = validated.value!
      const stale =
        session.securityVersion !== input.securityVersion ||
        session.idleExpiresAt.getTime() <= input.now.getTime() ||
        session.absoluteExpiresAt.getTime() <= input.now.getTime()
      if (!stale) {
        return repositorySuccess({ session, reused: true })
      }
      const retired = await this.collection().findOneAndUpdate(
        { _id: session.deviceSessionId, status: "active", version: session.version },
        {
          $set: {
            status: "expired",
            revokedAt: input.now,
            revocationReason:
              session.securityVersion === input.securityVersion
                ? "expired"
                : "security_version_advanced",
            updatedAt: input.now,
            version: session.version + 1,
          },
        },
        { returnDocument: "after", session: ctx.session }
      )
      if (!retired) {
        return repositoryFailure("VERSION_CONFLICT", "Device session conflict")
      }
    }

    const activeCount = await this.collection().countDocuments(
      { userId: input.userId, status: "active" },
      { session: ctx.session }
    )
    if (activeCount >= input.maxActiveSessions) {
      return repositoryFailure("STATE_CONFLICT", "Active session limit reached")
    }

    const deviceSessionId = randomUUID()
    const idleExpiresAt = new Date(
      input.now.getTime() + input.idleSeconds * 1_000
    )
    const absoluteExpiresAt = new Date(
      input.now.getTime() + input.absoluteSeconds * 1_000
    )
    const document: MobileDeviceSessionDocument = {
      _id: deviceSessionId,
      deviceSessionId,
      userId: input.userId,
      installationId: input.installationId,
      platform: input.platform,
      appVersion: input.appVersion,
      status: "active",
      createdAt: input.now,
      updatedAt: input.now,
      lastSeenAt: input.now,
      idleExpiresAt,
      absoluteExpiresAt,
      securityVersion: input.securityVersion,
      version: 1,
    }
    try {
      await this.collection().insertOne(document, { session: ctx.session })
      return repositorySuccess({ session: document, reused: false })
    } catch (error) {
      if (!isMongoDuplicateKeyError(error)) {
        return repositoryFailure("UNAVAILABLE", "Device session creation unavailable")
      }
      const raced = await this.collection().findOne(
        {
          userId: input.userId,
          installationId: input.installationId,
          status: "active",
        },
        { projection: MOBILE_DEVICE_SESSION_PROJECTION, session: ctx.session }
      )
      const validated = this.validate(raced)
      if (!validated.ok || !validated.value) {
        return repositoryFailure("STATE_CONFLICT", "Device session conflict")
      }
      return repositorySuccess({ session: validated.value, reused: true })
    }
  }

  async findActiveByInstallation(
    ctx: RepositoryContext,
    userId: InternalUserId,
    installationId: string
  ): Promise<RepositoryResult<MobileDeviceSessionProjection | null>> {
    const value = await this.collection().findOne(
      { userId, installationId, status: "active" },
      { projection: MOBILE_DEVICE_SESSION_PROJECTION, session: ctx.session }
    )
    return this.validate(value)
  }

  async touchLastSeen(
    ctx: RepositoryContext,
    session: MobileDeviceSessionProjection,
    now: Date,
    idleSeconds: number
  ): Promise<RepositoryResult<MobileDeviceSessionProjection>> {
    const idleExpiresAt = new Date(
      Math.min(
        now.getTime() + idleSeconds * 1_000,
        session.absoluteExpiresAt.getTime()
      )
    )
    const updated = await this.collection().findOneAndUpdate(
      {
        _id: session.deviceSessionId,
        userId: session.userId,
        status: "active",
        securityVersion: session.securityVersion,
        idleExpiresAt: { $gt: now },
        absoluteExpiresAt: { $gt: now },
        version: session.version,
      } as Filter<MobileDeviceSessionDocument>,
      {
        $set: {
          lastSeenAt: now,
          idleExpiresAt,
          updatedAt: now,
          version: session.version + 1,
        },
      },
      {
        projection: MOBILE_DEVICE_SESSION_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    const validated = this.validate(updated)
    if (validated.ok && validated.value) return repositorySuccess(validated.value)

    const concurrent = await this.findByIdForUser(
      ctx,
      session.deviceSessionId,
      session.userId
    )
    if (
      concurrent.ok &&
      concurrent.value?.status === "active" &&
      concurrent.value.securityVersion === session.securityVersion &&
      concurrent.value.idleExpiresAt.getTime() > now.getTime() &&
      concurrent.value.absoluteExpiresAt.getTime() > now.getTime()
    ) {
      return repositorySuccess(concurrent.value)
    }
    return repositoryFailure("STATE_CONFLICT", "Device session is no longer valid")
  }

  async expireIfNeeded(
    ctx: RepositoryContext,
    session: MobileDeviceSessionProjection,
    now: Date
  ): Promise<RepositoryResult<MobileDeviceSessionProjection>> {
    if (
      session.status !== "active" ||
      session.idleExpiresAt.getTime() > now.getTime() &&
        session.absoluteExpiresAt.getTime() > now.getTime()
    ) {
      return repositorySuccess(session)
    }
    const updated = await this.collection().findOneAndUpdate(
      { _id: session.deviceSessionId, status: "active", version: session.version },
      {
        $set: {
          status: "expired",
          updatedAt: now,
          revokedAt: now,
          revocationReason: "expired",
          version: session.version + 1,
        },
      },
      {
        projection: MOBILE_DEVICE_SESSION_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    const validated = this.validate(updated)
    return validated.ok && validated.value
      ? repositorySuccess(validated.value)
      : repositoryFailure("VERSION_CONFLICT", "Device session expiry conflict")
  }

  async revokeCurrent(
    ctx: RepositoryContext,
    session: MobileDeviceSessionProjection,
    now: Date
  ): Promise<RepositoryResult<MobileDeviceSessionProjection>> {
    if (session.status === "revoked") return repositorySuccess(session)
    const updated = await this.collection().findOneAndUpdate(
      { _id: session.deviceSessionId, userId: session.userId, version: session.version },
      {
        $set: {
          status: "revoked",
          revokedAt: now,
          revocationReason: "current_logout",
          updatedAt: now,
          version: session.version + 1,
        },
      },
      {
        projection: MOBILE_DEVICE_SESSION_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    const validated = this.validate(updated)
    return validated.ok && validated.value
      ? repositorySuccess(validated.value)
      : repositoryFailure("VERSION_CONFLICT", "Device session revoke conflict")
  }

  async revokeAllForUser(
    ctx: RepositoryContext,
    userId: InternalUserId,
    now: Date
  ): Promise<RepositoryResult<{ revokedCount: number }>> {
    const result = await this.collection().updateMany(
      { userId, status: "active" } as Filter<MobileDeviceSessionDocument>,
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
  }
}
