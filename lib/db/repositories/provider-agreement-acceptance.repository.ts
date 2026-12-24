import "server-only"

import type { Db } from "mongodb"

import {
  PROVIDER_AGREEMENT_CONTENT_HASH_PATTERN,
  PROVIDER_AGREEMENT_KEY,
  PROVIDER_AGREEMENT_VERSION_PATTERN,
} from "@/lib/domain/providers/provider-agreement"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import { isLocale } from "@/lib/i18n/locales"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  PROVIDER_AGREEMENT_ACCEPTANCE_PROJECTION,
  type ProviderAgreementAcceptanceEvidenceDocument,
  type ProviderAgreementAcceptanceLookup,
} from "@/lib/db/repositories/provider-agreement-acceptance-document"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
} from "@/lib/db/repositories/repository.types"

export const PROVIDER_AGREEMENT_ACCEPTANCE_ID_INDEX =
  "uq_provider_agreement_acceptances_id"
export const PROVIDER_AGREEMENT_ACCEPTANCE_OWNER_VERSION_INDEX =
  "uq_provider_agreement_acceptances_owner_candidate_version"
export const PROVIDER_AGREEMENT_ACCEPTANCE_EXACT_LOOKUP_INDEX =
  "ix_provider_agreement_acceptances_current_lookup"

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const BOUNDED_DIGEST_PATTERN = /^[a-f0-9]{32,64}$/u

function bounded(value: string, maximum = 128): boolean {
  return value.length > 0 && value.length <= maximum
}

export function isProviderAgreementAcceptanceEvidence(
  value: unknown
): value is ProviderAgreementAcceptanceEvidenceDocument {
  if (typeof value !== "object" || value === null) return false
  const evidence = value as Partial<ProviderAgreementAcceptanceEvidenceDocument>
  try {
    parseInternalUserId(evidence.ownerUserId as never)
    parseProviderProfileId(evidence.providerCandidateId ?? "")
  } catch {
    return false
  }

  return (
    evidence.schemaVersion === 1 &&
    typeof evidence._id === "string" &&
    UUID_PATTERN.test(evidence._id) &&
    evidence.acceptanceId === evidence._id &&
    evidence.agreementKey === PROVIDER_AGREEMENT_KEY &&
    typeof evidence.agreementVersion === "string" &&
    PROVIDER_AGREEMENT_VERSION_PATTERN.test(evidence.agreementVersion) &&
    typeof evidence.agreementContentHash === "string" &&
    PROVIDER_AGREEMENT_CONTENT_HASH_PATTERN.test(
      evidence.agreementContentHash
    ) &&
    evidence.localePresented !== undefined &&
    (evidence.localePresented === null || isLocale(evidence.localePresented)) &&
    typeof evidence.requestId === "string" &&
    bounded(evidence.requestId) &&
    typeof evidence.correlationId === "string" &&
    bounded(evidence.correlationId) &&
    (evidence.networkDigest === null ||
      (typeof evidence.networkDigest === "string" &&
        BOUNDED_DIGEST_PATTERN.test(evidence.networkDigest))) &&
    evidence.acceptedAt instanceof Date &&
    Number.isFinite(evidence.acceptedAt.getTime()) &&
    evidence.createdAt instanceof Date &&
    Number.isFinite(evidence.createdAt.getTime()) &&
    evidence.acceptedAt.getTime() <= evidence.createdAt.getTime()
  )
}

export class ProviderAgreementAcceptanceRepository {
  private readonly collectionName: string

  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {
    this.collectionName =
      deps.collectionName ?? "provider_agreement_acceptances"
  }

  private collection() {
    return this.deps.db.collection<ProviderAgreementAcceptanceEvidenceDocument>(
      this.collectionName
    )
  }

  async findExact(
    ctx: RepositoryContext,
    lookup: ProviderAgreementAcceptanceLookup
  ): Promise<
    RepositoryResult<ProviderAgreementAcceptanceEvidenceDocument | null>
  > {
    try {
      parseInternalUserId(lookup.ownerUserId)
      parseProviderProfileId(lookup.providerCandidateId)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement acceptance lookup is invalid"
      )
    }

    const value = await this.collection().findOne(
      {
        ownerUserId: lookup.ownerUserId,
        providerCandidateId: lookup.providerCandidateId,
        agreementKey: lookup.agreementKey,
        agreementVersion: lookup.agreementVersion,
        agreementContentHash: lookup.agreementContentHash,
      },
      {
        projection: PROVIDER_AGREEMENT_ACCEPTANCE_PROJECTION,
        session: ctx.session,
      }
    )

    if (value === null) return repositorySuccess(null)
    return isProviderAgreementAcceptanceEvidence(value)
      ? repositorySuccess(value)
      : repositoryFailure(
          "VALIDATION_FAILED",
          "Provider agreement acceptance evidence is invalid"
        )
  }

  async findByAcceptanceId(
    ctx: RepositoryContext,
    input: Readonly<{
      ownerUserId: ProviderAgreementAcceptanceEvidenceDocument["ownerUserId"]
      acceptanceId: string
    }>
  ): Promise<
    RepositoryResult<ProviderAgreementAcceptanceEvidenceDocument | null>
  > {
    try {
      parseInternalUserId(input.ownerUserId)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement acceptance owner is invalid"
      )
    }
    if (!UUID_PATTERN.test(input.acceptanceId)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement acceptance identifier is invalid"
      )
    }

    const value = await this.collection().findOne(
      { _id: input.acceptanceId, ownerUserId: input.ownerUserId },
      {
        projection: PROVIDER_AGREEMENT_ACCEPTANCE_PROJECTION,
        session: ctx.session,
      }
    )

    if (value === null) return repositorySuccess(null)
    return isProviderAgreementAcceptanceEvidence(value)
      ? repositorySuccess(value)
      : repositoryFailure(
          "VALIDATION_FAILED",
          "Provider agreement acceptance evidence is invalid"
        )
  }

  /** Append-only. There is intentionally no update or delete method. */
  async create(
    ctx: RepositoryContext,
    evidence: ProviderAgreementAcceptanceEvidenceDocument
  ): Promise<RepositoryResult<ProviderAgreementAcceptanceEvidenceDocument>> {
    if (!isProviderAgreementAcceptanceEvidence(evidence)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement acceptance evidence is invalid"
      )
    }

    try {
      const result = await this.collection().insertOne(
        { ...evidence },
        { session: ctx.session }
      )
      return isAcknowledgedInsertResult(result)
        ? repositorySuccess(evidence)
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Provider agreement acceptance write outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Provider agreement acceptance already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Provider agreement acceptance is unavailable"
          )
    }
  }
}
