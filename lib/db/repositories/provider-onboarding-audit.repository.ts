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

export const PROVIDER_ONBOARDING_AUDIT_ACTIONS = [
  "provider.onboarding.started",
  "provider.activation.completed",
] as const

export type ProviderOnboardingAuditAction =
  (typeof PROVIDER_ONBOARDING_AUDIT_ACTIONS)[number]

/**
 * Durable, PII-free record of the provider candidate start event. Never
 * includes email, phone, Auth0 subject, bio, address, tokens, or raw body.
 */
export type ProviderOnboardingAuditEventDocument = Readonly<{
  _id: string
  schemaVersion: 1
  targetType: "provider_profile"
  targetId: string
  actorType: "user"
  actorId: InternalUserId
  ownerUserId: InternalUserId
  actionCode: ProviderOnboardingAuditAction
  resultCode: "SUCCEEDED"
  requestId: string
  correlationId: string
  policyVersions: Readonly<{ retention: "provider_onboarding_audit_v1" }>
  metadata: Readonly<
    | { profileState: "draft"; capabilityCode: "services.provider" }
    | {
        priorProfileState: "draft"
        nextProfileState: "active"
        evaluatorVersion: string
      }
  >
  sourceSystem: "jnbk_provider_onboarding"
  sourceEventDigest: string
  occurredAt: Date
  createdAt: Date
  deletionState: "active"
  deletedAt: null
  retentionClass: "provider_onboarding_audit"
  retentionPolicyVersion: "provider_onboarding_audit_v1"
  legalHold: Readonly<{
    active: false
    holdId: null
    authorityCode: null
    reviewAt: null
    version: 1
  }>
  purgeAfter: null
}>

export type AppendProviderOnboardingStartedInput = Readonly<{
  eventId: string
  providerProfileId: string
  ownerUserId: InternalUserId
  occurredAt: Date
}>

export type AppendProviderActivationCompletedInput = Readonly<{
  eventId: string
  providerProfileId: string
  ownerUserId: InternalUserId
  evaluatorVersion: string
  occurredAt: Date
}>

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function isBoundedCorrelationValue(value: string): boolean {
  return value.length > 0 && value.length <= 128
}

export function providerOnboardingStartedSourceDigest(
  ownerUserId: InternalUserId,
  providerProfileId: string
): string {
  return createHash("sha256")
    .update(
      `provider.onboarding.started${ownerUserId}${providerProfileId}`,
      "utf8"
    )
    .digest("hex")
}

export function providerActivationCompletedSourceDigest(
  ownerUserId: InternalUserId,
  providerProfileId: string
): string {
  return createHash("sha256")
    .update(
      `provider.activation.completed\u001f${ownerUserId}\u001f${providerProfileId}`,
      "utf8"
    )
    .digest("hex")
}

export class ProviderOnboardingAuditRepository {
  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {}

  private collection() {
    return this.deps.db.collection<ProviderOnboardingAuditEventDocument>(
      this.deps.collectionName ?? "audit_events"
    )
  }

  async appendOnboardingStarted(
    context: TransactionalRepositoryContext,
    input: AppendProviderOnboardingStartedInput
  ): Promise<RepositoryResult<{ eventId: string }>> {
    assertTransactionalRepositoryContext(context)
    const ownerUserId = parseInternalUserId(input.ownerUserId)
    if (
      !UUID_PATTERN.test(input.eventId) ||
      !UUID_PATTERN.test(input.providerProfileId) ||
      !isBoundedCorrelationValue(context.requestId) ||
      !isBoundedCorrelationValue(context.correlationId) ||
      !(input.occurredAt instanceof Date) ||
      !Number.isFinite(input.occurredAt.getTime())
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider onboarding audit event is invalid"
      )
    }

    const document: ProviderOnboardingAuditEventDocument = Object.freeze({
      _id: input.eventId,
      schemaVersion: 1,
      targetType: "provider_profile",
      targetId: input.providerProfileId,
      actorType: "user",
      actorId: context.actorUserId,
      ownerUserId,
      actionCode: "provider.onboarding.started",
      resultCode: "SUCCEEDED",
      requestId: context.requestId,
      correlationId: context.correlationId,
      policyVersions: Object.freeze({
        retention: "provider_onboarding_audit_v1",
      }),
      metadata: Object.freeze({
        profileState: "draft",
        capabilityCode: "services.provider",
      }),
      sourceSystem: "jnbk_provider_onboarding",
      sourceEventDigest: providerOnboardingStartedSourceDigest(
        ownerUserId,
        input.providerProfileId
      ),
      occurredAt: input.occurredAt,
      createdAt: input.occurredAt,
      deletionState: "active",
      deletedAt: null,
      retentionClass: "provider_onboarding_audit",
      retentionPolicyVersion: "provider_onboarding_audit_v1",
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
            "Provider onboarding audit append outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Provider onboarding audit event already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Provider onboarding audit append unavailable"
          )
    }
  }

  async appendActivationCompleted(
    context: TransactionalRepositoryContext,
    input: AppendProviderActivationCompletedInput
  ): Promise<RepositoryResult<{ eventId: string }>> {
    assertTransactionalRepositoryContext(context)
    const ownerUserId = parseInternalUserId(input.ownerUserId)
    if (
      !UUID_PATTERN.test(input.eventId) ||
      !UUID_PATTERN.test(input.providerProfileId) ||
      typeof input.evaluatorVersion !== "string" ||
      input.evaluatorVersion.length < 1 ||
      input.evaluatorVersion.length > 64 ||
      !isBoundedCorrelationValue(context.requestId) ||
      !isBoundedCorrelationValue(context.correlationId) ||
      !(input.occurredAt instanceof Date) ||
      !Number.isFinite(input.occurredAt.getTime())
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Provider activation audit event is invalid"
      )
    }

    const document: ProviderOnboardingAuditEventDocument = Object.freeze({
      _id: input.eventId,
      schemaVersion: 1,
      targetType: "provider_profile",
      targetId: input.providerProfileId,
      actorType: "user",
      actorId: context.actorUserId,
      ownerUserId,
      actionCode: "provider.activation.completed",
      resultCode: "SUCCEEDED",
      requestId: context.requestId,
      correlationId: context.correlationId,
      policyVersions: Object.freeze({
        retention: "provider_onboarding_audit_v1",
      }),
      metadata: Object.freeze({
        priorProfileState: "draft",
        nextProfileState: "active",
        evaluatorVersion: input.evaluatorVersion,
      }),
      sourceSystem: "jnbk_provider_onboarding",
      sourceEventDigest: providerActivationCompletedSourceDigest(
        ownerUserId,
        input.providerProfileId
      ),
      occurredAt: input.occurredAt,
      createdAt: input.occurredAt,
      deletionState: "active",
      deletedAt: null,
      retentionClass: "provider_onboarding_audit",
      retentionPolicyVersion: "provider_onboarding_audit_v1",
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
            "Provider activation audit append outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Provider activation audit event already exists"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Provider activation audit append unavailable"
          )
    }
  }
}
