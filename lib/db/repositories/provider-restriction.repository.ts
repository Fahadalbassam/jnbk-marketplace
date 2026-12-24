import "server-only"

import type { Db } from "mongodb"

import type {
  CreateProviderRestrictionBaselineInput,
  ProviderRestrictionDocument,
  ProviderRestrictionProjection,
} from "@/lib/db/repositories/provider-restriction-document"
import { PROVIDER_RESTRICTION_PROJECTION } from "@/lib/db/repositories/provider-restriction-document"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"

export const PROVIDER_RESTRICTION_OWNER_LOOKUP_INDEX =
  "uq_provider_restrictions_owner"

export type ProviderRestrictionRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

function toProjection(
  doc: ProviderRestrictionDocument
): ProviderRestrictionProjection {
  return Object.freeze({
    ownerUserId: doc.ownerUserId,
    providerProfileId: doc.providerProfileId,
    providerActivityBlocked: doc.providerActivityBlocked,
    publicationBlocked: doc.publicationBlocked,
    publicProfileBlocked: doc.publicProfileBlocked,
    version: doc.version,
  })
}

export class ProviderRestrictionRepository {
  private readonly collectionName: string

  constructor(private readonly deps: ProviderRestrictionRepositoryDeps) {
    this.collectionName = deps.collectionName ?? "provider_restrictions"
  }

  private collection() {
    return this.deps.db.collection<ProviderRestrictionDocument>(
      this.collectionName
    )
  }

  async findByOwner(
    ctx: RepositoryContext,
    ownerUserId: InternalUserId
  ): Promise<RepositoryResult<ProviderRestrictionProjection | null>> {
    const userId = parseInternalUserId(ownerUserId)

    const doc = await this.collection().findOne(
      { ownerUserId: userId },
      { projection: PROVIDER_RESTRICTION_PROJECTION, session: ctx.session }
    )

    return repositorySuccess(doc ? toProjection(doc) : null)
  }

  /**
   * Insert-only baseline creation. Never repairs or overwrites an existing
   * record; a pre-existing record for the same owner is reported as a state
   * conflict so the caller can fail closed rather than assume it matches.
   */
  async createBaseline(
    ctx: TransactionalRepositoryContext,
    input: CreateProviderRestrictionBaselineInput
  ): Promise<RepositoryResult<ProviderRestrictionProjection>> {
    assertTransactionalRepositoryContext(ctx)
    const ownerUserId = parseInternalUserId(input.ownerUserId)
    const providerProfileId = parseProviderProfileId(input.providerProfileId)

    const now = new Date()
    const document: ProviderRestrictionDocument = {
      _id: input.restrictionId,
      ownerUserId,
      providerProfileId,
      providerActivityBlocked: false,
      publicationBlocked: false,
      publicProfileBlocked: false,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      reasonCode: null,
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
          "Provider restriction baseline outcome is uncertain"
        )
      }
      return repositorySuccess(toProjection(document))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Provider restriction baseline already exists for owner"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Provider restriction baseline creation unavailable"
          )
    }
  }
}
