import "server-only"

import type { Db, Filter } from "mongodb"

import { isMongoDuplicateKeyError } from "@/lib/db/repositories/insert-error"
import {
  ROLE_ASSIGNMENT_PROJECTION,
  type CreateRoleAssignmentInput,
  type RevokeRoleAssignmentInput,
  type RoleAssignmentDocument,
  type RoleAssignmentProjection,
  type RoleAssignmentScopeFilter,
} from "@/lib/db/repositories/role-assignment-document"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"

export type RoleAssignmentRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
  now?: () => Date
}>

export class RoleAssignmentRepository {
  private readonly collectionName: string
  private readonly now: () => Date

  constructor(private readonly deps: RoleAssignmentRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "role_assignments"
    this.now = deps.now ?? (() => new Date())
  }

  private collection() {
    return this.deps.db.collection<RoleAssignmentDocument>(this.collectionName)
  }

  async findActiveByScope(
    ctx: RepositoryContext,
    filter: RoleAssignmentScopeFilter,
    asOf: Date
  ): Promise<RepositoryResult<RoleAssignmentProjection | null>> {
    void ctx
    parseInternalUserId(filter.userId)

    const doc = await this.collection().findOne(
      {
        userId: filter.userId,
        roleCode: filter.roleCode,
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
        projection: ROLE_ASSIGNMENT_PROJECTION,
        session: ctx.session,
      }
    )

    return repositorySuccess(doc)
  }

  async issueAssignment(
    ctx: RepositoryContext,
    input: CreateRoleAssignmentInput
  ): Promise<RepositoryResult<RoleAssignmentProjection>> {
    parseInternalUserId(input.userId)
    parseInternalUserId(input.issuedBy)
    const now = this.now()

    const document: RoleAssignmentDocument = {
      _id: input.assignmentId,
      userId: input.userId,
      roleCode: input.roleCode,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      status: "active",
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
        roleCode: document.roleCode,
        scopeType: document.scopeType,
        scopeId: document.scopeId,
        status: document.status,
        effectiveFrom: document.effectiveFrom,
        effectiveUntil: document.effectiveUntil,
        version: document.version,
      })
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Active role assignment already exists for scope"
        )
      }
      return repositoryFailure("STATE_CONFLICT", "Role assignment create failed")
    }
  }

  async revokeAssignment(
    ctx: RepositoryContext,
    input: RevokeRoleAssignmentInput
  ): Promise<RepositoryResult<RoleAssignmentProjection>> {
    parseInternalUserId(input.userId)
    parseInternalUserId(input.revokedBy)

    const filter: Filter<RoleAssignmentDocument> = {
      _id: input.assignmentId,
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
        projection: ROLE_ASSIGNMENT_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Role assignment revoke conflict"
      )
    }

    return repositorySuccess(result)
  }
}

export const ROLE_ASSIGNMENT_EFFECTIVE_INDEX = "ix_roles_user_effective"
export const ROLE_ASSIGNMENT_ACTIVE_INDEX = "uq_roles_active_assignment"
