import "server-only"

import { createHash } from "node:crypto"

import type { Db } from "mongodb"

import {
  PROVIDER_AGREEMENT_CONTENT_HASH_PATTERN,
  PROVIDER_AGREEMENT_KEY,
  PROVIDER_AGREEMENT_VERSION_PATTERN,
} from "@/lib/domain/providers/provider-agreement"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import { parseInternalUserId, type InternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export const PROVIDER_AGREEMENT_AUDIT_ACTION =
  "provider.agreement.accepted" as const

export type ProviderAgreementAuditEventDocument = Readonly<{
  _id: string
  schemaVersion: 1
  targetType: "provider_agreement_acceptance"
  targetId: string
  actorType: "user"
  actorId: InternalUserId
  ownerUserId: InternalUserId
  actionCode: typeof PROVIDER_AGREEMENT_AUDIT_ACTION
  resultCode: "SUCCEEDED"
  requestId: string
  correlationId: string
  policyVersions: Readonly<{ retention: "provider_agreement_audit_v1" }>
  metadata: Readonly<{
    agreementKey: "PROVIDER_AGREEMENT"
    agreementVersion: string
    agreementContentHash: string
    providerCandidateId: string
    result: "ACCEPTED"
  }>
  sourceSystem: "jnbk_provider_agreement"
  sourceEventDigest: string
  occurredAt: Date
  createdAt: Date
  deletionState: "active"
  deletedAt: null
  retentionClass: "provider_agreement_audit"
  retentionPolicyVersion: "provider_agreement_audit_v1"
  legalHold: Readonly<{
    active: false
    holdId: null
    authorityCode: null
    reviewAt: null
    version: 1
  }>
  purgeAfter: null
}>

export type AppendProviderAgreementAcceptedInput = Readonly<{
  eventId: string
  acceptanceId: string
  providerCandidateId: string
  ownerUserId: InternalUserId
  agreementVersion: string
  agreementContentHash: string
  occurredAt: Date
}>

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu

function bounded(value: string, maximum = 128): boolean {
  return value.length > 0 && value.length <= maximum
}

export function providerAgreementAcceptedSourceDigest(
  input: Readonly<{
    acceptanceId: string
    providerCandidateId: string
    ownerUserId: InternalUserId
    agreementVersion: string
    agreementContentHash: string
  }>
): string {
  return createHash("sha256")
    .update(
      [
        "provider.agreement.accepted",
        input.acceptanceId,
        input.providerCandidateId,
        input.ownerUserId,
        input.agreementVersion,
        input.agreementContentHash,
      ].join("\u001f"),
      "utf8"
    )
    .digest("hex")
}

export class ProviderAgreementAuditRepository {
  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {}

  private collection() {
    return this.deps.db.collection<ProviderAgreementAuditEventDocument>(
      this.deps.collectionName ?? "audit_events"
    )
  }

  async appendAgreementAccepted(
    context: TransactionalRepositoryContext,
    input: AppendProviderAgreementAcceptedInput
  ): Promise<RepositoryResult<{ eventId: string }>> {
    assertTransactionalRepositoryContext(context)
    if (
      !UUID_PATTERN.test(input.eventId) ||
      !UUID_PATTERN.test(input.acceptanceId) ||
      !UUID_PATTERN.test(input.providerCandidateId) ||
      !bounded(context.requestId) ||
      !bounded(context.correlationId) ||
      !PROVIDER_AGREEMENT_VERSION_PATTERN.test(input.agreementVersion) ||
      !PROVIDER_AGREEMENT_CONTENT_HASH_PATTERN.test(
        input.agreementContentHash
      ) ||
      !(input.occurredAt instanceof Date) ||
      !Number.isFinite(input.occurredAt.getTime())
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement audit event is invalid"
      )
    }

    let ownerUserId: InternalUserId
    try {
      ownerUserId = parseInternalUserId(input.ownerUserId)
      parseProviderProfileId(input.providerCandidateId)
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider agreement audit owner is invalid"
      )
    }

    if (context.actorUserId !== ownerUserId) {
      return repositoryFailure(
        "FORBIDDEN",
        "Provider agreement audit actor is not the owner"
      )
    }

    const document: ProviderAgreementAuditEventDocument = Object.freeze({
      _id: input.eventId,
      schemaVersion: 1,
      targetType: "provider_agreement_acceptance",
      targetId: input.acceptanceId,
      actorType: "user",
      actorId: context.actorUserId,
      ownerUserId,
      actionCode: PROVIDER_AGREEMENT_AUDIT_ACTION,
      resultCode: "SUCCEEDED",
      requestId: context.requestId,
      correlationId: context.correlationId,
      policyVersions: Object.freeze({
        retention: "provider_agreement_audit_v1",
      }),
      metadata: Object.freeze({
        agreementKey: PROVIDER_AGREEMENT_KEY,
        agreementVersion: input.agreementVersion,
        agreementContentHash: input.agreementContentHash,
        providerCandidateId: input.providerCandidateId,
        result: "ACCEPTED",
      }),
      sourceSystem: "jnbk_provider_agreement",
      sourceEventDigest: providerAgreementAcceptedSourceDigest({
        acceptanceId: input.acceptanceId,
        providerCandidateId: input.providerCandidateId,
        ownerUserId,
        agreementVersion: input.agreementVersion,
        agreementContentHash: input.agreementContentHash,
      }),
      occurredAt: input.occurredAt,
      createdAt: input.occurredAt,
      deletionState: "active",
      deletedAt: null,
      retentionClass: "provider_agreement_audit",
      retentionPolicyVersion: "provider_agreement_audit_v1",
      legalHold: Object.freeze({
        active: false,
        holdId: null,
        authorityCode: null,
        reviewAt: null,
        version: 1,
      }),
      purgeAfter: null,
    })

    try {
      const result = await this.collection().insertOne(
        { ...document },
        { session: context.session }
      )
      return isAcknowledgedInsertResult(result)
        ? repositorySuccess({ eventId: document._id })
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Provider agreement audit append outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Provider agreement audit event already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Provider agreement audit append unavailable"
          )
    }
  }
}
