import "server-only"

import type { Db } from "mongodb"

import {
  parseServicePublicationFenceDocument,
  SERVICE_PUBLICATION_FENCE_PROJECTION,
  SERVICE_PUBLICATION_FENCE_SCHEMA_VERSION,
  type ServicePublicationFenceDocument,
} from "@/lib/db/repositories/service-publication-fence-document"
import { rethrowMongoTransactionControlError } from "@/lib/db/repositories/insert-error"
import {
  parseDate,
  parseLowercaseUuid,
} from "@/lib/db/repositories/service-persistence"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export const SERVICE_PUBLICATION_FENCE_COLLECTION =
  "service_publication_fences" as const

export type AdvanceServicePublicationFenceInput = Readonly<{
  providerProfileId: string
  updatedAt: Date
}>

export type ServicePublicationFenceRepositoryDeps = Readonly<{
  db: Db
  collectionName?: string
}>

export class ServicePublicationFenceRepository {
  private readonly collectionName: string

  constructor(private readonly deps: ServicePublicationFenceRepositoryDeps) {
    this.collectionName =
      deps.collectionName ?? SERVICE_PUBLICATION_FENCE_COLLECTION
  }

  private collection() {
    return this.deps.db.collection<ServicePublicationFenceDocument>(
      this.collectionName
    )
  }

  /** Read exact baseline/recovery facts without acquiring or advancing a fence. */
  async findProviderFence(
    context: TransactionalRepositoryContext,
    input: Readonly<{ providerProfileId: string }>
  ): Promise<RepositoryResult<ServicePublicationFenceDocument | null>> {
    assertTransactionalRepositoryContext(context)
    let providerProfileId: string
    try {
      providerProfileId = parseLowercaseUuid(
        input.providerProfileId,
        "Service publication fence providerProfileId"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service publication fence scope is invalid"
      )
    }
    try {
      const raw = await this.collection().findOne(
        { _id: providerProfileId },
        {
          projection: SERVICE_PUBLICATION_FENCE_PROJECTION,
          session: context.session,
        }
      )
      if (raw === null) return repositorySuccess(null)
      const fence = parseServicePublicationFenceDocument(raw)
      if (fence._id !== providerProfileId) {
        return repositoryFailure(
          "UNAVAILABLE",
          "Service publication fence scope mismatch"
        )
      }
      return repositorySuccess(fence)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service publication fence read unavailable"
      )
    }
  }

  async advanceProviderFence(
    context: TransactionalRepositoryContext,
    input: AdvanceServicePublicationFenceInput
  ): Promise<RepositoryResult<ServicePublicationFenceDocument>> {
    assertTransactionalRepositoryContext(context)

    let providerProfileId: string
    let updatedAt: Date
    try {
      providerProfileId = parseLowercaseUuid(
        input.providerProfileId,
        "Service publication fence providerProfileId"
      )
      updatedAt = parseDate(
        input.updatedAt,
        "Service publication fence updatedAt"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service publication fence input is invalid"
      )
    }

    try {
      const result = await this.collection().findOneAndUpdate(
        { _id: providerProfileId },
        {
          $setOnInsert: {
            schemaVersion: SERVICE_PUBLICATION_FENCE_SCHEMA_VERSION,
          },
          $inc: { epoch: 1 },
          $set: { updatedAt },
        },
        {
          projection: SERVICE_PUBLICATION_FENCE_PROJECTION,
          upsert: true,
          returnDocument: "after",
          session: context.session,
        }
      )

      if (result === null) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Service publication fence outcome is uncertain"
        )
      }

      let document: ServicePublicationFenceDocument
      try {
        document = parseServicePublicationFenceDocument(result)
      } catch {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Service publication fence result is invalid"
        )
      }

      if (
        document._id !== providerProfileId ||
        document.updatedAt.getTime() !== updatedAt.getTime()
      ) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Service publication fence result is invalid"
        )
      }

      return repositorySuccess(document)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service publication fence advance unavailable"
      )
    }
  }
}
