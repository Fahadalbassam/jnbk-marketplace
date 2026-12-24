import "server-only"

import type { Db, Filter } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS,
  parseOtoAddressBindingDocument,
  toOtoAddressResolutionBinding,
  type OtoAddressBindingDocumentV2,
} from "@/lib/db/repositories/oto-address-binding-document"
import {
  isAcknowledgedInsertResult,
  isMongoDocumentValidationError,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export type OtoAddressBindingIdentity = Readonly<{
  ownerUserId: InternalUserId
  addressId: string
  addressVersion: number
  locationRevision: string
}>

export type OtoAddressBindingPersistenceOutcome = Readonly<{
  document: OtoAddressBindingDocumentV2
  inserted: boolean
}>

export class OtoAddressBindingRepository {
  private readonly collectionName: string

  constructor(
    private readonly dependencies: Readonly<{
      db: Db
      collectionName?: string
    }>
  ) {
    this.collectionName =
      dependencies.collectionName ?? "address_provider_bindings"
  }

  private collection() {
    return this.dependencies.db.collection<OtoAddressBindingDocumentV2>(
      this.collectionName
    )
  }

  private identityFilter(identity: OtoAddressBindingIdentity) {
    return {
      ownerUserId: identity.ownerUserId,
      provider: "OTO" as const,
      bindingKind: "SHORT_ADDRESS_RESOLUTION" as const,
      addressId: identity.addressId,
      addressVersion: identity.addressVersion,
      locationRevision: identity.locationRevision,
    }
  }

  async findResolvedByAddressRevision(
    context: RepositoryContext,
    identity: OtoAddressBindingIdentity
  ): Promise<RepositoryResult<OtoAddressBindingDocumentV2 | null>> {
    try {
      parseInternalUserId(identity.ownerUserId)
      const document = await this.collection().findOne(
        {
          ...this.identityFilter(identity),
          status: "RESOLVED",
        } as Filter<OtoAddressBindingDocumentV2>,
        { session: context.session }
      )
      if (!document) return repositorySuccess(null)
      const parsed = parseOtoAddressBindingDocument(document)
      toOtoAddressResolutionBinding(parsed)
      return repositorySuccess(parsed)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "OTO address binding lookup unavailable"
      )
    }
  }

  async insertOrReuseExact(
    context: TransactionalRepositoryContext,
    document: OtoAddressBindingDocumentV2
  ): Promise<RepositoryResult<OtoAddressBindingPersistenceOutcome>> {
    assertTransactionalRepositoryContext(context)
    let parsed: OtoAddressBindingDocumentV2
    try {
      parsed = parseOtoAddressBindingDocument(document)
      toOtoAddressResolutionBinding(parsed)
      if (parsed.ownerUserId !== context.actorUserId) {
        return repositoryFailure("VALIDATION_FAILED", "OTO binding invalid")
      }
    } catch {
      return repositoryFailure("VALIDATION_FAILED", "OTO binding invalid")
    }

    try {
      const staleAt = new Date(parsed.createdAt.getTime())
      const stalePurgeAfter = new Date(
        staleAt.getTime() + OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS
      )
      const superseded = await this.collection().updateMany(
        {
          ...this.identityFilter(parsed),
          schemaVersion: 2,
          status: "RESOLVED",
          precisePiiPurgedAt: null,
          _id: { $ne: parsed._id },
        } as Filter<OtoAddressBindingDocumentV2>,
        {
          $set: {
            status: "STALE",
            statusChangedAt: staleAt,
            updatedAt: staleAt,
          },
          $min: { precisePiiPurgeAfter: stalePurgeAfter },
        },
        { session: context.session }
      )
      if (!superseded.acknowledged) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "OTO binding supersession outcome uncertain"
        )
      }
      const inserted = await this.collection().insertOne(parsed, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(inserted)
        ? repositorySuccess(Object.freeze({ document: parsed, inserted: true }))
        : repositoryFailure("UNCERTAIN_WRITE", "OTO binding outcome uncertain")
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      if (isMongoDuplicateKeyError(error)) {
        try {
          const existing = await this.collection().findOne(
            { _id: parsed._id } as Filter<OtoAddressBindingDocumentV2>,
            { session: context.session }
          )
          if (existing) {
            const existingDocument = parseOtoAddressBindingDocument(existing)
            toOtoAddressResolutionBinding(existingDocument)
            return repositorySuccess(
              Object.freeze({ document: existingDocument, inserted: false })
            )
          }
        } catch (readError) {
          rethrowMongoTransactionControlError(readError)
        }
        return repositoryFailure("STATE_CONFLICT", "OTO binding conflict")
      }
      if (isMongoDocumentValidationError(error)) {
        return repositoryFailure("VALIDATION_FAILED", "OTO binding invalid")
      }
      return repositoryFailure("UNAVAILABLE", "OTO binding insert unavailable")
    }
  }
}
