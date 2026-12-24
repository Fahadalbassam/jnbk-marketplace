import "server-only"

import type { Db, Filter } from "mongodb"

import {
  createOnboardingPreferencesV1,
  isOnboardingPreferencesV1,
  type OnboardingPreferencesV1,
} from "@/lib/account/onboarding/preferences"
import type {
  AllowedUserPatch,
  CompleteUserOnboardingInput,
  CreateUserInput,
  UserDocument,
  UserOnboardingProjection,
  UserProjection,
} from "@/lib/db/repositories/user-document"
import {
  USER_ONBOARDING_PROJECTION,
  USER_PROJECTION,
} from "@/lib/db/repositories/user-document"
import {
  assertTransactionalRepositoryContext,
  assertStrictUpdateShape,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import { isLocale } from "@/lib/i18n/locales"

export type UserRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class UserRepository {
  private readonly collectionName: string

  constructor(private readonly deps: UserRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "users"
  }

  private collection() {
    return this.deps.db.collection<UserDocument>(this.collectionName)
  }

  private normalizeProjection(
    doc: UserDocument
  ): RepositoryResult<UserProjection> {
    const securityVersion =
      doc.securityVersion === undefined ? 1 : doc.securityVersion
    if (
      !Number.isSafeInteger(securityVersion) ||
      (securityVersion as number) < 1
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "User security version is invalid"
      )
    }
    return repositorySuccess({
      _id: doc._id,
      accountState: doc.accountState,
      onboardingState: doc.onboardingState,
      defaultLocale: doc.defaultLocale,
      securityVersion: securityVersion as number,
      version: doc.version,
      deletedAt: doc.deletedAt,
    })
  }

  private normalizeOnboardingProjection(
    doc: UserDocument
  ): RepositoryResult<UserOnboardingProjection> {
    const projection = this.normalizeProjection(doc)
    if (!projection.ok) return projection

    if (
      doc.onboardingPreferences !== undefined &&
      !isOnboardingPreferencesV1(doc.onboardingPreferences)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "User onboarding preferences are invalid"
      )
    }

    let preferences: OnboardingPreferencesV1 | undefined
    if (doc.onboardingPreferences !== undefined) {
      const normalized = createOnboardingPreferencesV1(
        doc.onboardingPreferences.intents
      )
      if (!normalized) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "User onboarding preferences are invalid"
        )
      }
      preferences = normalized
    }

    return repositorySuccess(
      Object.freeze({
        ...projection.value,
        ...(preferences === undefined
          ? {}
          : { onboardingPreferences: preferences }),
      })
    )
  }

  async findByUserId(
    ctx: RepositoryContext,
    userId: InternalUserId
  ): Promise<RepositoryResult<UserProjection | null>> {
    void ctx
    parseInternalUserId(userId)

    const doc = await this.collection().findOne(
      { _id: userId },
      { projection: USER_PROJECTION, session: ctx.session }
    )

    return doc ? this.normalizeProjection(doc) : repositorySuccess(null)
  }

  async findOnboardingByUserId(
    ctx: RepositoryContext,
    userId: InternalUserId
  ): Promise<RepositoryResult<UserOnboardingProjection | null>> {
    parseInternalUserId(userId)

    const doc = await this.collection().findOne(
      { _id: userId },
      { projection: USER_ONBOARDING_PROJECTION, session: ctx.session }
    )

    return doc
      ? this.normalizeOnboardingProjection(doc)
      : repositorySuccess(null)
  }

  async createUser(
    ctx: RepositoryContext,
    input: CreateUserInput
  ): Promise<RepositoryResult<UserProjection>> {
    void ctx
    const now = new Date()
    const document: UserDocument = {
      _id: input.userId,
      accountState: input.accountState,
      onboardingState: input.onboardingState,
      defaultLocale: input.defaultLocale,
      securityVersion: 1,
      createdAt: now,
      updatedAt: now,
      version: 1,
    }

    try {
      const result = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "User creation outcome is uncertain"
        )
      }
      return repositorySuccess({
        _id: document._id,
        accountState: document.accountState,
        onboardingState: document.onboardingState,
        defaultLocale: document.defaultLocale,
        securityVersion: 1,
        version: document.version,
      })
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure("STATE_CONFLICT", "User already exists")
        : repositoryFailure("UNAVAILABLE", "User creation unavailable")
    }
  }

  async updateUser(
    ctx: RepositoryContext,
    userId: InternalUserId,
    expectedVersion: number,
    patch: AllowedUserPatch
  ): Promise<RepositoryResult<UserProjection>> {
    assertStrictUpdateShape<AllowedUserPatch>(patch)

    const filter: Filter<UserDocument> = {
      _id: userId,
      version: expectedVersion,
    }

    const update = {
      ...patch,
      updatedAt: new Date(),
      version: expectedVersion + 1,
    }

    const result = await this.collection().findOneAndUpdate(
      filter,
      { $set: update },
      {
        projection: USER_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "User version conflict")
    }

    return this.normalizeProjection(result)
  }

  async incrementSecurityVersion(
    ctx: RepositoryContext,
    userId: InternalUserId,
    expectedSecurityVersion: number
  ): Promise<RepositoryResult<UserProjection>> {
    if (
      !Number.isSafeInteger(expectedSecurityVersion) ||
      expectedSecurityVersion < 1 ||
      expectedSecurityVersion >= Number.MAX_SAFE_INTEGER
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Security version is invalid"
      )
    }

    const securityFilter =
      expectedSecurityVersion === 1
        ? {
            $or: [
              { securityVersion: 1 },
              { securityVersion: { $exists: false } },
            ],
          }
        : { securityVersion: expectedSecurityVersion }
    const result = await this.collection().findOneAndUpdate(
      { _id: userId, ...securityFilter } as Filter<UserDocument>,
      {
        $set: {
          securityVersion: expectedSecurityVersion + 1,
          updatedAt: new Date(),
        },
        $inc: { version: 1 },
      },
      {
        projection: USER_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )
    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Security version conflict")
    }
    return this.normalizeProjection(result)
  }

  async completeOnboardingCas(
    ctx: RepositoryContext,
    input: CompleteUserOnboardingInput
  ): Promise<RepositoryResult<UserOnboardingProjection>> {
    assertTransactionalRepositoryContext(ctx)
    const ownerUserId = parseInternalUserId(input.ownerUserId)

    if (
      !Number.isSafeInteger(input.expectedVersion) ||
      input.expectedVersion < 1 ||
      input.expectedVersion >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(input.expectedSecurityVersion) ||
      input.expectedSecurityVersion < 1 ||
      input.expectedSecurityVersion >= Number.MAX_SAFE_INTEGER ||
      !isLocale(input.locale) ||
      !isOnboardingPreferencesV1(input.preferences)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Onboarding transition input is invalid"
      )
    }

    const securityFilter =
      input.expectedSecurityVersion === 1
        ? {
            $or: [
              { securityVersion: 1 },
              { securityVersion: { $exists: false } },
            ],
          }
        : { securityVersion: input.expectedSecurityVersion }
    const filter: Filter<UserDocument> = {
      _id: ownerUserId,
      version: input.expectedVersion,
      accountState: "enabled",
      onboardingState: { $in: ["not_started", "in_progress"] },
      ...securityFilter,
    }
    const preferences = createOnboardingPreferencesV1(
      input.preferences.intents
    )!

    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          onboardingState: "completed",
          defaultLocale: input.locale,
          onboardingPreferences: preferences,
          updatedAt: new Date(),
        },
        $inc: { version: 1 },
      },
      {
        projection: USER_ONBOARDING_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "User onboarding transition conflict"
      )
    }

    return this.normalizeOnboardingProjection(result)
  }

  async deleteUser(
    ctx: RepositoryContext,
    userId: InternalUserId
  ): Promise<RepositoryResult<{ deleted: true }>> {
    void ctx
    parseInternalUserId(userId)

    const result = await this.collection().deleteOne(
      { _id: userId },
      { session: ctx.session }
    )

    if (result.deletedCount !== 1) {
      return repositoryFailure("NOT_FOUND", "User not found")
    }

    return repositorySuccess({ deleted: true })
  }
}
