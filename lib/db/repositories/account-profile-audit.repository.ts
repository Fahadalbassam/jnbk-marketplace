import "server-only"

import { createHash } from "node:crypto"

import type { Db } from "mongodb"

import type { InternalUserId } from "@/lib/db/object-id"
import { parseInternalUserId } from "@/lib/db/object-id"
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

export const ACCOUNT_PROFILE_AUDIT_ACTIONS = [
  "account.profile_bootstrapped",
] as const
export const AUDIT_SOURCE_SYSTEM_MAX_LENGTH = 64
export const AUDIT_SOURCE_EVENT_DIGEST_PATTERN = /^[0-9a-f]{64}$/

export type AccountProfileAuditAction =
  (typeof ACCOUNT_PROFILE_AUDIT_ACTIONS)[number]

export type AccountProfileAuditEventDocument = Readonly<{
  _id: string
  schemaVersion: 1
  targetType: "profile"
  targetId: string
  actorType: "system"
  actorId: InternalUserId
  ownerUserId: InternalUserId
  actionCode: AccountProfileAuditAction
  resultCode: "SUCCEEDED"
  reasonCode: "BASE_PROFILE_MISSING"
  requestId: string
  correlationId: string
  policyVersions: Readonly<{ retention: "account_profile_audit_v1" }>
  metadata: Readonly<{ profileVersion: 1; result: "success" }>
  sourceSystem: "jnbk_auth_callback"
  sourceEventDigest: string
  occurredAt: Date
  createdAt: Date
  deletionState: "active"
  deletedAt: null
  retentionClass: "account_profile_audit"
  retentionPolicyVersion: "account_profile_audit_v1"
  legalHold: Readonly<{
    active: false
    holdId: null
    authorityCode: null
    reviewAt: null
    version: 1
  }>
  purgeAfter: null
}>

export type AppendProfileBootstrapAuditInput = Readonly<{
  eventId: string
  profileId: string
  userId: InternalUserId
  occurredAt: Date
}>

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function profileBootstrapSourceDigest(userId: InternalUserId): string {
  return createHash("sha256")
    .update(`account.profile_bootstrapped\u001f${userId}`, "utf8")
    .digest("hex")
}

function isBoundedCorrelationValue(value: string): boolean {
  return value.length > 0 && value.length <= 128
}

export class AccountProfileAuditRepository {
  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {}

  private collection() {
    return this.deps.db.collection<AccountProfileAuditEventDocument>(
      this.deps.collectionName ?? "audit_events"
    )
  }

  async appendProfileBootstrapped(
    context: TransactionalRepositoryContext,
    input: AppendProfileBootstrapAuditInput
  ): Promise<RepositoryResult<{ eventId: string }>> {
    assertTransactionalRepositoryContext(context)
    const userId = parseInternalUserId(input.userId)
    if (
      !UUID_PATTERN.test(input.eventId) ||
      !UUID_PATTERN.test(input.profileId) ||
      !isBoundedCorrelationValue(context.requestId) ||
      !isBoundedCorrelationValue(context.correlationId) ||
      !(input.occurredAt instanceof Date) ||
      !Number.isFinite(input.occurredAt.getTime())
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Account profile audit event is invalid"
      )
    }

    const document: AccountProfileAuditEventDocument = Object.freeze({
      _id: input.eventId,
      schemaVersion: 1,
      targetType: "profile",
      targetId: input.profileId,
      actorType: "system",
      actorId: context.actorUserId,
      ownerUserId: userId,
      actionCode: "account.profile_bootstrapped",
      resultCode: "SUCCEEDED",
      reasonCode: "BASE_PROFILE_MISSING",
      requestId: context.requestId,
      correlationId: context.correlationId,
      policyVersions: Object.freeze({
        retention: "account_profile_audit_v1",
      }),
      metadata: Object.freeze({ profileVersion: 1, result: "success" }),
      sourceSystem: "jnbk_auth_callback",
      sourceEventDigest: profileBootstrapSourceDigest(userId),
      occurredAt: input.occurredAt,
      createdAt: input.occurredAt,
      deletionState: "active",
      deletedAt: null,
      retentionClass: "account_profile_audit",
      retentionPolicyVersion: "account_profile_audit_v1",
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
      const result = await this.collection().insertOne(document, {
        session: context.session,
      })
      return isAcknowledgedInsertResult(result)
        ? repositorySuccess({ eventId: document._id })
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Account profile audit append outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Account profile audit event already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Account profile audit append unavailable"
          )
    }
  }
}
