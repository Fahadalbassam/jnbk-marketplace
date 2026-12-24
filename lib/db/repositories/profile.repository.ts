import "server-only"

import type { Db, Filter } from "mongodb"

import type {
  AllowedProfilePatch,
  CreateProfileInput,
  ProfileBaseAuthorityProjection,
  ProfileDocument,
  ProfileSelfProjection,
} from "@/lib/db/repositories/profile-document"
import {
  isValidProfileBaseAuthorityProjection,
  isValidProfileSelfProjection,
  PROFILE_BASE_AUTHORITY_PROJECTION,
  PROFILE_SELF_PROJECTION,
} from "@/lib/db/repositories/profile-document"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertStrictUpdateShape,
  repositoryFailure,
  repositorySuccess,
  type OwnershipFilter,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"

export type ProfileRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export type BaseProfileOwnerInspection =
  | Readonly<{ status: "absent" }>
  | Readonly<{ status: "valid"; profile: ProfileSelfProjection }>
  | Readonly<{ status: "duplicate" }>
  | Readonly<{ status: "corrupt" }>

export class ProfileRepository {
  private readonly collectionName: string

  constructor(private readonly deps: ProfileRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "profiles"
  }

  private collection() {
    return this.deps.db.collection<ProfileDocument>(this.collectionName)
  }

  async findByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter
  ): Promise<RepositoryResult<ProfileSelfProjection | null>> {
    const inspected = await this.inspectByOwner(ctx, owner)
    if (!inspected.ok) return inspected
    if (inspected.value.status === "absent") return repositorySuccess(null)
    if (inspected.value.status === "valid") {
      return repositorySuccess(inspected.value.profile)
    }
    return inspected.value.status === "duplicate"
      ? repositoryFailure("STATE_CONFLICT", "Duplicate profiles exist")
      : repositoryFailure("VALIDATION_FAILED", "Profile is invalid")
  }

  async inspectByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter
  ): Promise<RepositoryResult<BaseProfileOwnerInspection>> {
    const ownerUserId = parseInternalUserId(owner.ownerUserId)
    try {
      const docs = await this.collection()
        .find(
          { userId: ownerUserId },
          {
            projection: PROFILE_BASE_AUTHORITY_PROJECTION,
            session: ctx.session,
          }
        )
        .limit(2)
        .toArray()
      if (docs.length === 0) {
        return repositorySuccess(Object.freeze({ status: "absent" }))
      }
      if (docs.length !== 1) {
        return repositorySuccess(Object.freeze({ status: "duplicate" }))
      }
      const profile = docs[0]
      if (
        !isValidProfileBaseAuthorityProjection(profile) ||
        profile.userId !== ownerUserId
      ) {
        return repositorySuccess(Object.freeze({ status: "corrupt" }))
      }
      const authoritativeProfile = profile as ProfileBaseAuthorityProjection
      const selfProfile: ProfileSelfProjection = Object.freeze({
        _id: authoritativeProfile._id,
        userId: authoritativeProfile.userId,
        displayName: authoritativeProfile.displayName,
        bio: authoritativeProfile.bio,
        avatarUploadId: authoritativeProfile.avatarUploadId,
        locale: authoritativeProfile.locale,
        state: authoritativeProfile.state,
        createdAt: authoritativeProfile.createdAt,
        updatedAt: authoritativeProfile.updatedAt,
        version: authoritativeProfile.version,
      })
      return repositorySuccess(
        Object.freeze({ status: "valid", profile: selfProfile })
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Profile lookup unavailable")
    }
  }

  async createProfile(
    ctx: RepositoryContext,
    input: CreateProfileInput
  ): Promise<RepositoryResult<ProfileSelfProjection>> {
    const userId = parseInternalUserId(input.userId)
    const now = new Date()
    const document: ProfileDocument = {
      _id: input.profileId,
      userId,
      displayName: input.displayName,
      bio: "",
      avatarUploadId: null,
      locale: input.locale,
      state: "active",
      publicHandleKey: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    }

    if (!isValidProfileSelfProjection(document)) {
      return repositoryFailure("VALIDATION_FAILED", "Profile input is invalid")
    }

    try {
      const result = await this.collection().insertOne(document, {
        session: ctx.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Profile creation outcome is uncertain"
        )
      }
      return repositorySuccess({
        _id: document._id,
        userId: document.userId,
        displayName: document.displayName,
        bio: document.bio,
        avatarUploadId: document.avatarUploadId,
        locale: document.locale,
        state: document.state,
        createdAt: document.createdAt,
        updatedAt: document.updatedAt,
        version: document.version,
      })
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure("STATE_CONFLICT", "Profile already exists")
        : repositoryFailure("UNAVAILABLE", "Profile creation unavailable")
    }
  }

  async updateByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    expectedVersion: number,
    patch: AllowedProfilePatch
  ): Promise<RepositoryResult<ProfileSelfProjection>> {
    assertStrictUpdateShape<AllowedProfilePatch>(patch)
    parseInternalUserId(owner.ownerUserId)

    const filter: Filter<ProfileDocument> = {
      userId: owner.ownerUserId,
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
        projection: PROFILE_SELF_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Profile version conflict")
    }

    return repositorySuccess(result)
  }
}
