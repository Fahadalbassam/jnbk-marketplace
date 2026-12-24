import "server-only"

import type { Db, Filter } from "mongodb"

import {
  CAPABILITY_GRANT_PROJECTION,
  type CapabilityGrantDocument,
  type CapabilityGrantProjection,
  type CapabilityGrantScopeFilter,
  type CreateCapabilityGrantInput,
  type RevokeCapabilityGrantInput,
} from "@/lib/db/repositories/capability-grant-document"
import { isMongoDuplicateKeyError } from "@/lib/db/repositories/insert-error"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"

export type CapabilityGrantRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
  now?: () => Date
}>

export class CapabilityGrantRepository {
  private readonly collectionName: string
  private readonly now: () => Date

  constructor(private readonly deps: CapabilityGrantRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "capability_grants"
    this.now = deps.now ?? (() => new Date())
  }

  private collection() {
    return this.deps.db.collection<CapabilityGrantDocument>(this.collectionName)
  }

  async findActiveByScope(
    ctx: RepositoryContext,
    filter: CapabilityGrantScopeFilter,
    asOf: Date
  ): Promise<RepositoryResult<CapabilityGrantProjection | null>> {
    void ctx
    parseInternalUserId(filter.userId)

    const doc = await this.collection().findOne(
      {
        userId: filter.userId,
        capabilityCode: filter.capabilityCode,
        scopeType: filter.scopeType,
        scopeId: filter.scopeId,
        status: "active",
        effectiveFrom: { $lte: asOf },
        $or: [
          { effectiveUntil: null },
          { effectiveUntil: { $gt: asOf } },
        ],
      },
      {
        projection: CAPABILITY_GRANT_PROJECTION,
        session: ctx.session,
      }
    )

    return repositorySuccess(doc)
  }

  async listActiveForUser(
    ctx: RepositoryContext,
    userId: InternalUserId,
    asOf: Date
  ): Promise<RepositoryResult<readonly CapabilityGrantProjection[]>> {
    void ctx
    parseInternalUserId(userId)

    const docs = await this.collection()
      .find(
        {
          userId,
          status: "active",
          effectiveFrom: { $lte: asOf },
          $or: [
            { effectiveUntil: null },
            { effectiveUntil: { $gt: asOf } },
          ],
        },
        {
          projection: CAPABILITY_GRANT_PROJECTION,
          session: ctx.session,
        }
      )
      .toArray()

    return repositorySuccess(docs)
  }

  async issueGrant(
    ctx: RepositoryContext,
    input: CreateCapabilityGrantInput
  ): Promise<RepositoryResult<CapabilityGrantProjection>> {
    parseInternalUserId(input.userId)
    parseInternalUserId(input.issuedBy)
    const now = this.now()

    const document: CapabilityGrantDocument = {
      _id: input.grantId,
      userId: input.userId,
      capabilityCode: input.capabilityCode,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      status: "active",
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      issuedBy: input.issuedBy,
      issuedAt: now,
      effectiveFrom: input.effectiveFrom,
      effectiveUntil: input.effectiveUntil,
      revokedAt: null,
      revokedBy: null,
      revokeReasonCode: null,
      policyVersion: input.policyVersion,
      createdAt: now,
      updatedAt: now,
      version: 1,
    }

    try {
      await this.collection().insertOne(document, { session: ctx.session })
      return repositorySuccess({
        _id: document._id,
        userId: document.userId,
        capabilityCode: document.capabilityCode,
        scopeType: document.scopeType,
        scopeId: document.scopeId,
        status: document.status,
        sourceType: document.sourceType,
        sourceId: document.sourceId,
        effectiveFrom: document.effectiveFrom,
        effectiveUntil: document.effectiveUntil,
        version: document.version,
      })
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Active capability grant already exists for source"
        )
      }
      return repositoryFailure("STATE_CONFLICT", "Capability grant create failed")
    }
  }

  async revokeGrant(
    ctx: RepositoryContext,
    input: RevokeCapabilityGrantInput
  ): Promise<RepositoryResult<CapabilityGrantProjection>> {
    parseInternalUserId(input.userId)
    parseInternalUserId(input.revokedBy)

    const filter: Filter<CapabilityGrantDocument> = {
      _id: input.grantId,
      userId: input.userId,
      status: "active",
      version: input.expectedVersion,
    }

    const now = this.now()
    const result = await this.collection().findOneAndUpdate(
      filter,
      {
        $set: {
          status: "revoked",
          revokedAt: now,
          revokedBy: input.revokedBy,
          revokeReasonCode: input.revokeReasonCode,
          updatedAt: now,
          version: input.expectedVersion + 1,
        },
      },
      {
        projection: CAPABILITY_GRANT_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure("VERSION_CONFLICT", "Capability grant revoke conflict")
    }

    return repositorySuccess(result)
  }
}

export const CAPABILITY_GRANT_EFFECTIVE_INDEX = "ix_capability_user_effective"
export const CAPABILITY_GRANT_ACTIVE_SOURCE_INDEX =
  "uq_capability_active_source"
