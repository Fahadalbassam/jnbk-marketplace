import "server-only"

import type { Db, Filter } from "mongodb"

import type {
  AllowedIdentityLinkDocumentPatch,
  CreateIdentityLinkInput,
  IdentityLinkDocument,
  IdentityLinkLookupProjection,
  PrincipalLookup,
} from "@/lib/db/repositories/identity-link-document"
import { IDENTITY_LINK_LOOKUP_PROJECTION } from "@/lib/db/repositories/identity-link-document"
import {
  assertStrictUpdateShape,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"

export type IdentityLinkRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class IdentityLinkRepository {
  private readonly collectionName: string

  constructor(private readonly deps: IdentityLinkRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "identity_links"
  }

  private collection() {
    return this.deps.db.collection<IdentityLinkDocument>(this.collectionName)
  }

  async findAllByPrincipal(
    ctx: RepositoryContext,
    principal: PrincipalLookup
  ): Promise<RepositoryResult<readonly IdentityLinkLookupProjection[]>> {
    void ctx

    const docs = await this.collection()
      .find(
        { issuer: principal.issuer, subject: principal.subject },
        { projection: IDENTITY_LINK_LOOKUP_PROJECTION, session: ctx.session }
      )
      .toArray()

    return repositorySuccess(docs)
  }

  async findActiveByPrincipal(
    ctx: RepositoryContext,
    principal: PrincipalLookup
  ): Promise<RepositoryResult<IdentityLinkLookupProjection | null>> {
    void ctx

    const doc = await this.collection().findOne(
      {
        issuer: principal.issuer,
        subject: principal.subject,
        status: "active",
      },
      { projection: IDENTITY_LINK_LOOKUP_PROJECTION, session: ctx.session }
    )

    return repositorySuccess(doc)
  }

  async findByLinkId(
    ctx: RepositoryContext,
    linkId: string
  ): Promise<RepositoryResult<IdentityLinkLookupProjection | null>> {
    void ctx

    const doc = await this.collection().findOne(
      { _id: linkId },
      { projection: IDENTITY_LINK_LOOKUP_PROJECTION, session: ctx.session }
    )

    return repositorySuccess(doc)
  }

  async createLink(
    ctx: RepositoryContext,
    input: CreateIdentityLinkInput
  ): Promise<RepositoryResult<IdentityLinkLookupProjection>> {
    const now = new Date()
    const document: IdentityLinkDocument = {
      _id: input.linkId,
      userId: input.userId,
      issuer: input.issuer,
      subject: input.subject,
      connection: input.connection,
      status: "active",
      firstLinkedAt: now,
      lastAuthenticatedAt: now,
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
          "Identity link creation outcome is uncertain"
        )
      }
      return repositorySuccess({
        _id: document._id,
        userId: document.userId,
        issuer: document.issuer,
        subject: document.subject,
        connection: document.connection,
        status: document.status,
        version: document.version,
      })
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure("STATE_CONFLICT", "Identity link already exists")
        : repositoryFailure("UNAVAILABLE", "Identity link creation unavailable")
    }
  }

  async updateLink(
    ctx: RepositoryContext,
    linkId: string,
    expectedVersion: number,
    patch: AllowedIdentityLinkDocumentPatch
  ): Promise<RepositoryResult<IdentityLinkLookupProjection>> {
    assertStrictUpdateShape<AllowedIdentityLinkDocumentPatch>(patch)

    const filter: Filter<IdentityLinkDocument> = {
      _id: linkId,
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
        projection: IDENTITY_LINK_LOOKUP_PROJECTION,
        returnDocument: "after",
        session: ctx.session,
      }
    )

    if (!result) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Identity link version conflict"
      )
    }

    return repositorySuccess(result)
  }

  async deleteLink(
    ctx: RepositoryContext,
    linkId: string
  ): Promise<RepositoryResult<{ deleted: true }>> {
    void ctx

    const result = await this.collection().deleteOne(
      { _id: linkId },
      { session: ctx.session }
    )

    if (result.deletedCount !== 1) {
      return repositoryFailure("NOT_FOUND", "Identity link not found")
    }

    return repositorySuccess({ deleted: true })
  }
}
