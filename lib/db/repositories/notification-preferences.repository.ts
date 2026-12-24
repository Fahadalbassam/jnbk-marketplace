import "server-only"

import { randomUUID } from "node:crypto"

import type { Db, Filter } from "mongodb"

import type {
  AllowedNotificationPreferencesPatch,
  CreateNotificationPreferencesInput,
  NotificationPreferencesDocument,
  NotificationPreferencesProjection,
} from "@/lib/db/repositories/notification-preferences-document"
import {
  DEFAULT_NOTIFICATION_PREFERENCE_VALUES,
  NOTIFICATION_PREFERENCES_PROJECTION,
} from "@/lib/db/repositories/notification-preferences-document"
import { isMongoDuplicateKeyError } from "@/lib/db/repositories/insert-error"
import {
  assertStrictUpdateShape,
  repositoryFailure,
  repositorySuccess,
  type OwnershipFilter,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"

export type NotificationPreferencesRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class NotificationPreferencesRepository {
  private readonly collectionName: string

  constructor(private readonly deps: NotificationPreferencesRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "notification_preferences"
  }

  private collection() {
    return this.deps.db.collection<NotificationPreferencesDocument>(this.collectionName)
  }

  async findByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter
  ): Promise<RepositoryResult<NotificationPreferencesProjection | null>> {
    void ctx
    parseInternalUserId(owner.ownerUserId)

    const doc = await this.collection().findOne(
      { ownerUserId: owner.ownerUserId },
      { projection: NOTIFICATION_PREFERENCES_PROJECTION, session: ctx.session }
    )

    return repositorySuccess(doc)
  }

  async createDefaults(
    ctx: RepositoryContext,
    input: CreateNotificationPreferencesInput
  ): Promise<RepositoryResult<NotificationPreferencesProjection>> {
    const now = new Date()
    const document: NotificationPreferencesDocument = {
      _id: input.preferencesId,
      ownerUserId: input.ownerUserId,
      ...DEFAULT_NOTIFICATION_PREFERENCE_VALUES,
      createdAt: now,
      updatedAt: now,
      version: 1,
    }

    try {
      await this.collection().insertOne(document, { session: ctx.session })
      return repositorySuccess(document)
    } catch {
      return repositoryFailure("STATE_CONFLICT", "Notification preferences already exist")
    }
  }

  async updateByOwner(
    ctx: RepositoryContext,
    owner: OwnershipFilter,
    expectedVersion: number,
    patch: AllowedNotificationPreferencesPatch
  ): Promise<RepositoryResult<NotificationPreferencesProjection>> {
    assertStrictUpdateShape<AllowedNotificationPreferencesPatch>(patch)
    parseInternalUserId(owner.ownerUserId)

    const filter: Filter<NotificationPreferencesDocument> = {
      ownerUserId: owner.ownerUserId,
      version: expectedVersion,
    }

    if (expectedVersion === 0) {
      const now = new Date()
      const defaultsForInsert = Object.fromEntries(
        Object.entries(DEFAULT_NOTIFICATION_PREFERENCE_VALUES).filter(
          ([key]) => !(key in patch)
        )
      )
      try {
        const created = await this.collection().findOneAndUpdate(
          filter,
          {
            $setOnInsert: {
              _id: randomUUID(),
              ownerUserId: owner.ownerUserId,
              ...defaultsForInsert,
              createdAt: now,
            },
            $set: {
              ...patch,
              updatedAt: now,
              version: 1,
            },
          },
          {
            projection: NOTIFICATION_PREFERENCES_PROJECTION,
            returnDocument: "after",
            session: ctx.session,
            upsert: true,
          }
        )

        if (created) {
          return repositorySuccess(created)
        }
      } catch (error) {
        if (!isMongoDuplicateKeyError(error)) {
          throw error
        }
      }

      return repositoryFailure(
        "VERSION_CONFLICT",
        "Notification preferences version conflict"
      )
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
        projection: NOTIFICATION_PREFERENCES_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Notification preferences version conflict")
    }

    return repositorySuccess(result)
  }
}
