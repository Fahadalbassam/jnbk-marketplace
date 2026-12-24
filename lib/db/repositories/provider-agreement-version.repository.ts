import "server-only"

import type { Db } from "mongodb"

import { PROVIDER_AGREEMENT_KEY } from "@/lib/domain/providers/provider-agreement"
import type {
  CreateProviderAgreementVersionInput,
  ProviderAgreementVersionDocument,
} from "@/lib/db/repositories/provider-agreement-version-document"
import {
  isProviderAgreementVersionDocument,
  PROVIDER_AGREEMENT_VERSION_PROJECTION,
} from "@/lib/db/repositories/provider-agreement-version-document"
import {
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"

type ProviderAgreementVersionSessionContext = Pick<RepositoryContext, "session">

export const PROVIDER_AGREEMENT_VERSION_KEY_VERSION_INDEX =
  "uq_provider_agreement_versions_key_version"
export const PROVIDER_AGREEMENT_VERSION_CURRENT_INDEX =
  "ix_provider_agreement_versions_current"

export class ProviderAgreementVersionRepository {
  private readonly collectionName: string

  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {
    this.collectionName = deps.collectionName ?? "provider_agreement_versions"
  }

  private collection() {
    return this.deps.db.collection<ProviderAgreementVersionDocument>(
      this.collectionName
    )
  }

  async findCurrent(
    ctx: RepositoryContext,
    agreementKey: typeof PROVIDER_AGREEMENT_KEY,
    asOf: Date
  ): Promise<RepositoryResult<ProviderAgreementVersionDocument | null>> {
    if (
      agreementKey !== PROVIDER_AGREEMENT_KEY ||
      !(asOf instanceof Date) ||
      !Number.isFinite(asOf.getTime())
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement current lookup is invalid"
      )
    }

    const values = await this.collection()
      .find(
        {
          agreementKey,
          publicationState: "PUBLISHED",
          effectiveAt: { $lte: asOf },
        },
        {
          projection: PROVIDER_AGREEMENT_VERSION_PROJECTION,
          sort: { effectiveAt: -1, version: -1, _id: -1 },
          session: ctx.session,
        }
      )
      .limit(2)
      .toArray()

    if (values.length === 0) return repositorySuccess(null)

    const value = values[0]
    if (!isProviderAgreementVersionDocument(value)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement version authority is invalid"
      )
    }

    if (values.length > 1 && !isProviderAgreementVersionDocument(values[1])) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement version authority is invalid"
      )
    }

    if (
      values.length > 1 &&
      values[1].effectiveAt.getTime() === value.effectiveAt.getTime()
    ) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Provider agreement current authority is ambiguous"
      )
    }

    return repositorySuccess(value)
  }

  async findByAgreementKeyVersion(
    ctx: ProviderAgreementVersionSessionContext,
    agreementKey: typeof PROVIDER_AGREEMENT_KEY,
    version: string
  ): Promise<RepositoryResult<readonly ProviderAgreementVersionDocument[]>> {
    if (
      agreementKey !== PROVIDER_AGREEMENT_KEY ||
      typeof version !== "string" ||
      version.length === 0
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement version lookup is invalid"
      )
    }

    const values = await this.collection()
      .find(
        { agreementKey, version },
        {
          projection: PROVIDER_AGREEMENT_VERSION_PROJECTION,
          sort: { _id: 1 },
          session: ctx.session,
        }
      )
      .toArray()

    const documents: ProviderAgreementVersionDocument[] = []
    for (const value of values) {
      if (!isProviderAgreementVersionDocument(value)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Provider agreement version authority is invalid"
        )
      }
      documents.push(value)
    }

    return repositorySuccess(Object.freeze(documents))
  }

  async findByEffectiveAt(
    ctx: ProviderAgreementVersionSessionContext,
    agreementKey: typeof PROVIDER_AGREEMENT_KEY,
    effectiveAt: Date
  ): Promise<RepositoryResult<readonly ProviderAgreementVersionDocument[]>> {
    if (
      agreementKey !== PROVIDER_AGREEMENT_KEY ||
      !(effectiveAt instanceof Date) ||
      !Number.isFinite(effectiveAt.getTime())
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement effective time lookup is invalid"
      )
    }

    const values = await this.collection()
      .find(
        { agreementKey, effectiveAt },
        {
          projection: PROVIDER_AGREEMENT_VERSION_PROJECTION,
          sort: { version: 1, _id: 1 },
          session: ctx.session,
        }
      )
      .toArray()

    const documents: ProviderAgreementVersionDocument[] = []
    for (const value of values) {
      if (!isProviderAgreementVersionDocument(value)) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Provider agreement version authority is invalid"
        )
      }
      documents.push(value)
    }

    return repositorySuccess(Object.freeze(documents))
  }

  /**
   * Append-only publication primitive for owner-controlled registry tooling.
   * No browser route calls this method in P2; inserting a later version never
   * mutates or deletes an earlier version.
   */
  async create(
    ctx: ProviderAgreementVersionSessionContext,
    input: CreateProviderAgreementVersionInput
  ): Promise<RepositoryResult<ProviderAgreementVersionDocument>> {
    const document = {
      _id: input._id,
      agreementKey: input.agreementKey,
      version: input.version,
      publicationState: input.publicationState,
      effectiveAt: input.effectiveAt,
      contentByLocale: input.contentByLocale,
      contentHash: input.contentHash,
      createdAt: input.createdAt,
    } satisfies ProviderAgreementVersionDocument

    if (!isProviderAgreementVersionDocument(document)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement version authority is invalid"
      )
    }

    try {
      const result = await this.collection().insertOne(
        { ...document },
        { session: ctx.session }
      )
      return result.acknowledged
        ? repositorySuccess(document)
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Provider agreement version write outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Provider agreement version already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Provider agreement version is unavailable"
          )
    }
  }
}
