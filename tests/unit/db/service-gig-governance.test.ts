import type { ClientSession, Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import { ADDRESS_RETENTION_POLICY_VERSION } from "@/lib/account/addresses/retention"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
  type OperationalAddressAuditEventRecord,
  type ServiceGigAuditActionCode,
  type ServiceGigAuditEventRecord,
  type ServiceIdempotencyClaimIdentity,
  type ServiceIdempotencyResolvedState,
} from "@/lib/db/repositories/service-gig-governance.repository"
import type {
  RepositoryContext,
  TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { createRepositoryTransactionAttemptIdentity } from "@/lib/db/repositories/repository.types"

const OWNER_ID = parseInternalUserId("44444444-4444-4444-8444-444444444444")
const OTHER_ACTOR_ID = parseInternalUserId(
  "55555555-5555-4555-8555-555555555555"
)
const SERVICE_ID = "11111111-1111-4111-8111-111111111111"
const PROVIDER_ID = "33333333-3333-4333-8333-333333333333"
const PUBLICATION_ID = "77777777-7777-4777-8777-777777777777"
const PRIOR_PUBLICATION_ID = "88888888-8888-4888-8888-888888888888"
const CASE_ID = "66666666-6666-4666-8666-666666666666"
const RECORD_ID = "90000000-0000-4000-8000-000000000001"
const FIXED_TIME = new Date("2026-08-03T08:00:00.000Z")
const TERMINAL_PURGE_AFTER = new Date("2026-09-03T08:00:00.000Z")
const TARGET_SCOPE_DIGEST = "1".repeat(64)
const KEY_FINGERPRINT = "2".repeat(64)
const REQUEST_DIGEST = "3".repeat(64)
const AUDIT_FINGERPRINT = "4".repeat(64)
const TARGET_HASH = "5".repeat(64)

const session = Object.freeze({
  inTransaction: () => true,
}) as unknown as ClientSession
const baseContext: RepositoryContext = Object.freeze({
  requestId: "request-1",
  correlationId: "correlation-1",
  actorUserId: OWNER_ID,
  securityVersion: 1,
})

const transactionContext: TransactionalRepositoryContext = Object.freeze({
  ...baseContext,
  session,
  transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
})

const FROM_RELEASE_REFS = Object.freeze({
  taxonomy: Object.freeze({
    kind: "service-taxonomy" as const,
    id: "service-taxonomy-release",
    version: "1.0.0",
    status: "published" as const,
    artifactSha256: "a".repeat(64),
  }),
  gigSchema: Object.freeze({
    kind: "service-gig-schema" as const,
    id: "service-gig-schema-release",
    version: "1.0.0",
    status: "published" as const,
    artifactSha256: "b".repeat(64),
  }),
  briefSchema: null,
})
const TO_RELEASE_REFS = Object.freeze({
  taxonomy: Object.freeze({
    ...FROM_RELEASE_REFS.taxonomy,
    version: "2.0.0",
    artifactSha256: "c".repeat(64),
  }),
  gigSchema: Object.freeze({
    ...FROM_RELEASE_REFS.gigSchema,
    version: "2.0.0",
    artifactSha256: "d".repeat(64),
  }),
  briefSchema: null,
})

function fakeDb(collection: object): Db {
  return { collection: () => collection } as unknown as Db
}

function auditEvent(): ServiceGigAuditEventRecord {
  return {
    eventId: RECORD_ID,
    targetType: "service_gig",
    targetId: SERVICE_ID,
    publicationId: null,
    publicationRevision: null,
    actorType: "user",
    actorId: OWNER_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    actionCode: "service_gig.draft.created",
    fromStateCode: null,
    toStateCode: "DRAFT",
    reasonCode: null,
    requestId: "request-1",
    correlationId: "correlation-1",
    idempotencyKeyFingerprintRef: null,
    policyVersions: { retention: "retention-test-v1" },
    metadata: { draftState: "DRAFT", readinessState: "INCOMPLETE" },
    occurredAt: FIXED_TIME,
    createdAt: FIXED_TIME,
    retention: {
      deletionState: "active",
      deletedAt: null,
      retentionClass: "test-ephemeral",
      retentionPolicyVersion: "retention-test-v1",
      legalHold: {
        active: false,
        holdId: null,
        authorityCode: null,
        reviewAt: null,
        version: 1,
      },
      purgeAfter: null,
    },
  }
}

function operationalAddressAuditEvent(): OperationalAddressAuditEventRecord {
  return {
    eventId: "90000000-0000-4000-8000-000000000099",
    targetType: "operational_address",
    targetId: "address-audit-1",
    publicationId: null,
    publicationRevision: null,
    actorType: "user",
    actorId: OWNER_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: null,
    actionCode: "operational_address.updated",
    fromStateCode: "ACTIVE",
    toStateCode: "ACTIVE",
    reasonCode: null,
    requestId: baseContext.requestId,
    correlationId: baseContext.correlationId,
    idempotencyKeyFingerprintRef: null,
    policyVersions: { retention: ADDRESS_RETENTION_POLICY_VERSION },
    metadata: {
      priorResourceVersion: 1,
      nextResourceVersion: 2,
      priorAddressVersion: 1,
      nextAddressVersion: 2,
      changedFieldNames: ["contact", "formatted_address"],
      readinessEffect: "oto_resolution_required",
      result: "success",
    },
    occurredAt: FIXED_TIME,
    createdAt: FIXED_TIME,
    retention: {
      deletionState: "active",
      deletedAt: null,
      retentionClass: "operational_address_audit",
      retentionPolicyVersion: ADDRESS_RETENTION_POLICY_VERSION,
      legalHold: {
        active: false,
        holdId: null,
        authorityCode: null,
        reviewAt: null,
        version: 1,
      },
      purgeAfter: new Date("2028-08-03T08:00:00.000Z"),
    },
  }
}

describe("operational address durable audit authority", () => {
  it("accepts only the finite sanitized OTO resolution event", async () => {
    const insertOne = vi.fn().mockResolvedValue({ acknowledged: true })
    const repository = new ServiceGigAuditRepository({
      db: fakeDb({ insertOne }),
    })
    const base = operationalAddressAuditEvent()
    const event: OperationalAddressAuditEventRecord = {
      ...base,
      actionCode: "operational_address.oto_resolution",
      metadata: {
        resourceVersion: 7,
        addressVersion: 3,
        bindingVersion: 1,
        purpose: "buyer_destination",
        provider: "OTO",
        result: "resolved",
      },
    }

    await expect(repository.append(transactionContext, event)).resolves.toEqual(
      { ok: true, value: { eventId: event.eventId } }
    )
    expect(JSON.stringify(insertOne.mock.calls[0]?.[0])).not.toMatch(
      /RHOD3474|Private Street|23456|24\.7136|responseDigest|ciphertext|token|rawResponse/i
    )

    await expect(
      repository.append(transactionContext, {
        ...event,
        metadata: { ...event.metadata, providerCityId: 2783096 },
      } as OperationalAddressAuditEventRecord)
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(insertOne).toHaveBeenCalledOnce()
  })

  it("accepts sanitized address metadata in the caller transaction", async () => {
    const insertOne = vi.fn(async (...args: unknown[]) => {
      void args
      return { acknowledged: true }
    })
    const repository = new ServiceGigAuditRepository({
      db: fakeDb({ insertOne }),
    })

    await expect(
      repository.append(transactionContext, operationalAddressAuditEvent())
    ).resolves.toEqual({
      ok: true,
      value: { eventId: "90000000-0000-4000-8000-000000000099" },
    })
    expect(insertOne.mock.calls[0]?.[1]).toEqual({ session })
    const persisted = insertOne.mock.calls[0]?.[0]
    expect(JSON.stringify(persisted)).not.toMatch(
      /\+966551234567|Private Street|23456|24\.7136|Private delivery|reviewed-ciphertext/i
    )
  })

  it("rejects any extra PII-bearing audit metadata before insertion", async () => {
    const insertOne = vi.fn()
    const repository = new ServiceGigAuditRepository({
      db: fakeDb({ insertOne }),
    })
    const event = operationalAddressAuditEvent()

    await expect(
      repository.append(transactionContext, {
        ...event,
        metadata: {
          ...event.metadata,
          phone: "+966551234567",
        },
      } as OperationalAddressAuditEventRecord)
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(insertOne).not.toHaveBeenCalled()
  })
})

function publicationAuditEvent(
  actionCode: ServiceGigAuditActionCode,
  changes: Partial<ServiceGigAuditEventRecord> = {}
): ServiceGigAuditEventRecord {
  return {
    ...auditEvent(),
    publicationId: PUBLICATION_ID,
    publicationRevision: 2,
    fromStateCode: "PENDING",
    toStateCode: "ACTIVE",
    actionCode,
    ...changes,
  }
}

function claimIdentity(): ServiceIdempotencyClaimIdentity {
  return Object.freeze({
    recordId: RECORD_ID,
    actorUserId: OWNER_ID,
    operation: "service_gig.create",
    targetScopeDigest: TARGET_SCOPE_DIGEST,
    keyFingerprint: KEY_FINGERPRINT,
    requestDigest: REQUEST_DIGEST,
    reservedResourceId: SERVICE_ID,
    retentionPolicyVersion: "retention-test-v1",
  })
}

function inProgressDocument(claim = claimIdentity()) {
  return {
    _id: claim.recordId,
    schemaVersion: 1,
    recordType: "service_gig",
    actorUserId: claim.actorUserId,
    operation: claim.operation,
    targetScopeDigest: claim.targetScopeDigest,
    keyFingerprint: claim.keyFingerprint,
    requestDigest: claim.requestDigest,
    resourceId: claim.reservedResourceId,
    safeResponseRef: null,
    state: "IN_PROGRESS",
    leaseExpiresAt: new Date(FIXED_TIME.getTime() + 15 * 60_000),
    reconcileAfter: null,
    retentionPolicyVersion: claim.retentionPolicyVersion,
    purgeAfter: null,
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    version: 1,
  }
}

function failureResponse(claim = claimIdentity()) {
  return Object.freeze({
    resourceType: "service_gig" as const,
    resourceId: claim.reservedResourceId,
    resourceVersion: null,
    statusCode: 503,
  })
}

function reasonRequiredEvent(
  actionCode:
    | "service_gig.moderation.approved"
    | "service_gig.moderation.rejected"
    | "service_gig.moderation.withdrawn"
    | "service_gig.publication.paused"
    | "service_gig.archived"
    | "service_gig.admin_disabled"
    | "service_gig.active_revision.rolled_back"
    | "service_gig.security_command.failed"
): ServiceGigAuditEventRecord {
  if (actionCode === "service_gig.moderation.approved") {
    return publicationAuditEvent(actionCode, {
      toStateCode: "APPROVED",
      policyVersions: {
        retention: "retention-test-v1",
        moderation: "moderation-test-v1",
      },
      metadata: {
        caseId: CASE_ID,
        caseVersion: 2,
        moderationPolicyVersion: "moderation-test-v1",
      },
    })
  }
  if (actionCode === "service_gig.moderation.rejected") {
    return publicationAuditEvent(actionCode, {
      toStateCode: "REJECTED",
      policyVersions: {
        retention: "retention-test-v1",
        moderation: "moderation-test-v1",
      },
      metadata: {
        caseId: CASE_ID,
        caseVersion: 2,
        moderationPolicyVersion: "moderation-test-v1",
      },
    })
  }
  if (actionCode === "service_gig.moderation.withdrawn") {
    return publicationAuditEvent(actionCode, {
      toStateCode: "WITHDRAWN",
      policyVersions: {
        retention: "retention-test-v1",
        moderation: "moderation-test-v1",
      },
      metadata: {
        caseId: CASE_ID,
        caseVersion: 2,
        caseFromState: "open",
        caseToState: "closed",
        moderationPolicyVersion: "moderation-test-v1",
      },
    })
  }
  if (actionCode === "service_gig.publication.paused") {
    return publicationAuditEvent(actionCode, {
      fromStateCode: "ACTIVE",
      toStateCode: "PAUSED",
      metadata: {},
    })
  }
  if (actionCode === "service_gig.active_revision.rolled_back") {
    return publicationAuditEvent(actionCode, {
      fromStateCode: "ACTIVE",
      toStateCode: "ACTIVE",
      metadata: {
        caseId: CASE_ID,
        caseVersion: 2,
        permissionCode: "service.rollback",
        priorPublicationId: PRIOR_PUBLICATION_ID,
        targetPublicationId: PUBLICATION_ID,
      },
    })
  }
  if (actionCode === "service_gig.admin_disabled") {
    return {
      ...auditEvent(),
      actionCode,
      fromStateCode: "NONE",
      toStateCode: "DISABLED",
      metadata: {
        caseId: CASE_ID,
        caseVersion: 2,
        permissionCode: "service.disable",
        priorSuppressionState: "NONE",
      },
    }
  }
  if (actionCode === "service_gig.security_command.failed") {
    return {
      ...auditEvent(),
      actionCode,
      fromStateCode: null,
      toStateCode: null,
      metadata: {
        commandCode: "service.update",
        internalReasonCode: "authorization_denied",
        targetHash: TARGET_HASH,
      },
    }
  }
  return {
    ...auditEvent(),
    actionCode,
    fromStateCode: "DRAFT",
    toStateCode: "ARCHIVED",
    metadata: {
      priorDraftState: "DRAFT",
      priorVisibilityState: "UNPUBLISHED",
    },
  }
}

describe("Service Gig governance persistence", () => {
  it("rejects unregistered audit actions and metadata before insert", async () => {
    const insertOne = vi.fn()
    const repository = new ServiceGigAuditRepository({
      db: fakeDb({ insertOne }),
    })
    const event = auditEvent()

    await expect(
      repository.append(transactionContext, {
        ...event,
        actionCode: "unregistered.action",
      } as unknown as ServiceGigAuditEventRecord)
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    await expect(
      repository.append(transactionContext, {
        ...event,
        metadata: { ...event.metadata, privateNote: "person@example.com" },
      })
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("binds audit actor/request/correlation/fingerprint to repository context", async () => {
    const insertOne = vi.fn().mockResolvedValue({ acknowledged: true })
    const repository = new ServiceGigAuditRepository({
      db: fakeDb({ insertOne }),
    })
    const context = Object.freeze({
      ...transactionContext,
      idempotencyKeyDigest: AUDIT_FINGERPRINT,
    })

    for (const event of [
      {
        ...auditEvent(),
        idempotencyKeyFingerprintRef: `sha256:${AUDIT_FINGERPRINT}`,
      },
      {
        ...auditEvent(),
        idempotencyKeyFingerprintRef: "f".repeat(64),
      },
      {
        ...auditEvent(),
        actorId: OTHER_ACTOR_ID,
        idempotencyKeyFingerprintRef: AUDIT_FINGERPRINT,
      },
      {
        ...auditEvent(),
        requestId: "another-request",
        idempotencyKeyFingerprintRef: AUDIT_FINGERPRINT,
      },
      {
        ...auditEvent(),
        correlationId: "another-correlation",
        idempotencyKeyFingerprintRef: AUDIT_FINGERPRINT,
      },
    ]) {
      await expect(repository.append(context, event)).resolves.toMatchObject({
        ok: false,
        code: "VALIDATION_FAILED",
      })
    }

    await expect(
      repository.append(context, {
        ...auditEvent(),
        idempotencyKeyFingerprintRef: AUDIT_FINGERPRINT,
      })
    ).resolves.toEqual({ ok: true, value: { eventId: RECORD_ID } })
    expect(insertOne).toHaveBeenCalledOnce()
    expect(insertOne.mock.calls[0]?.[0]).toMatchObject({
      idempotencyKeyFingerprintRef: AUDIT_FINGERPRINT,
    })
  })

  it.each([
    "service_gig.moderation.approved",
    "service_gig.moderation.rejected",
    "service_gig.moderation.withdrawn",
    "service_gig.publication.paused",
    "service_gig.archived",
    "service_gig.admin_disabled",
    "service_gig.active_revision.rolled_back",
    "service_gig.security_command.failed",
  ] as const)("requires a canonical reason for %s", async (actionCode) => {
    const insertOne = vi.fn()
    const repository = new ServiceGigAuditRepository({
      db: fakeDb({ insertOne }),
    })

    await expect(
      repository.append(transactionContext, reasonRequiredEvent(actionCode))
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("rejects missing action-specific audit policy, media, release, and target-hash evidence", async () => {
    const insertOne = vi.fn()
    const repository = new ServiceGigAuditRepository({
      db: fakeDb({ insertOne }),
    })
    const invalidEvents: ServiceGigAuditEventRecord[] = [
      publicationAuditEvent("service_gig.publication.requested", {
        metadata: { sourceVersion: 3 },
      }),
      publicationAuditEvent("service_gig.publication.resumed", {
        fromStateCode: "PAUSED",
        toStateCode: "ACTIVE",
        metadata: { eligibilityPolicyVersion: "eligibility-test-v1" },
      }),
      {
        ...auditEvent(),
        actionCode: "service_gig.media_binding.changed",
        metadata: {
          addedUploadIds: [PUBLICATION_ID],
          addedUploadVersions: [],
          removedUploadIds: [],
          removedUploadVersions: [],
        },
      },
      {
        ...auditEvent(),
        actionCode: "service_gig.release_migration.completed",
        fromStateCode: "DRAFT",
        toStateCode: "READY",
        policyVersions: {
          retention: "retention-test-v1",
          compatibility: "compatibility-test-v1",
        },
        metadata: {
          fromReleaseRefs: FROM_RELEASE_REFS,
          toReleaseRefs: TO_RELEASE_REFS,
          resultingReadiness: "READY",
          compatibilityPolicyVersion: "compatibility-test-v1",
        },
      },
      {
        ...auditEvent(),
        actionCode: "service_gig.security_command.failed",
        reasonCode: "authorization_denied",
        fromStateCode: null,
        toStateCode: null,
        metadata: {
          commandCode: "service.update",
          internalReasonCode: "authorization_denied",
          targetHash: "raw-target-id",
        },
      },
    ]

    for (const event of invalidEvents) {
      await expect(
        repository.append(transactionContext, event)
      ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    }
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("accepts a fully correlated release-migration audit event", async () => {
    const insertOne = vi.fn().mockResolvedValue({ acknowledged: true })
    const repository = new ServiceGigAuditRepository({
      db: fakeDb({ insertOne }),
    })
    const event: ServiceGigAuditEventRecord = {
      ...auditEvent(),
      actionCode: "service_gig.release_migration.completed",
      fromStateCode: "DRAFT",
      toStateCode: "READY",
      policyVersions: {
        retention: "retention-test-v1",
        compatibility: "compatibility-test-v1",
      },
      metadata: {
        fromReleaseRefs: FROM_RELEASE_REFS,
        toReleaseRefs: TO_RELEASE_REFS,
        migrationHash: `sha256:${"e".repeat(64)}`,
        resultingReadiness: "READY",
        compatibilityPolicyVersion: "compatibility-test-v1",
      },
    }

    await expect(repository.append(transactionContext, event)).resolves.toEqual(
      {
        ok: true,
        value: { eventId: RECORD_ID },
      }
    )
    expect(insertOne).toHaveBeenCalledOnce()
  })

  it("rejects raw, prefixed, and non-lowercase idempotency digests before write", async () => {
    const insertOne = vi.fn()
    const repository = new ServiceGigIdempotencyRepository({
      db: fakeDb({ insertOne }),
      now: () => FIXED_TIME,
    })
    const claim = claimIdentity()

    for (const field of [
      "targetScopeDigest",
      "keyFingerprint",
      "requestDigest",
    ] as const) {
      for (const invalidValue of [
        "raw-secret-key-material",
        `sha256:${"a".repeat(64)}`,
        "A".repeat(64),
      ]) {
        await expect(
          repository.claim(baseContext, { ...claim, [field]: invalidValue })
        ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
      }
    }
    expect(insertOne).not.toHaveBeenCalled()
  })

  it("reconciles an ambiguous claim by exact scope without issuing a second write", async () => {
    const claim = claimIdentity()
    const insertOne = vi.fn().mockRejectedValue(new Error("network"))
    const findOne = vi.fn().mockResolvedValue(inProgressDocument(claim))
    const repository = new ServiceGigIdempotencyRepository({
      db: fakeDb({ insertOne, findOne }),
      now: () => FIXED_TIME,
    })

    const result = await repository.claim(baseContext, claim)
    expect(result).toMatchObject({
      ok: true,
      value: { claimed: false, record: { recordId: claim.recordId } },
    })
    expect(insertOne).toHaveBeenCalledOnce()
    expect(findOne).toHaveBeenCalledOnce()
  })

  it("sanitizes a failed duplicate-claim recovery read", async () => {
    const duplicateError = Object.assign(new Error("sensitive duplicate"), {
      name: "MongoServerError",
      code: 11000,
    })
    const insertOne = vi.fn().mockRejectedValue(duplicateError)
    const findOne = vi.fn().mockRejectedValue(new Error("sensitive lookup"))
    const repository = new ServiceGigIdempotencyRepository({
      db: fakeDb({ insertOne, findOne }),
      now: () => FIXED_TIME,
    })

    const result = await repository.claim(baseContext, claimIdentity())
    expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
    if (!result.ok) {
      expect(result.message).not.toContain("sensitive")
    }
  })

  it("binds a known failure transition to the complete claim identity", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const repository = new ServiceGigIdempotencyRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const claim = claimIdentity()

    const result = await repository.recordKnownFailure(baseContext, {
      claim,
      expectedVersion: 1,
      state: "FAILED_TERMINAL",
      safeResponseRef: {
        resourceType: "service_gig",
        resourceId: claim.reservedResourceId,
        resourceVersion: null,
        statusCode: 422,
      },
      terminalRetention: {
        retentionPolicyVersion: claim.retentionPolicyVersion,
        purgeAfter: null,
      },
    })

    expect(result).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    const [filter, update] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toMatchObject({
      _id: claim.recordId,
      actorUserId: claim.actorUserId,
      operation: claim.operation,
      targetScopeDigest: claim.targetScopeDigest,
      keyFingerprint: claim.keyFingerprint,
      requestDigest: claim.requestDigest,
      resourceId: claim.reservedResourceId,
      retentionPolicyVersion: claim.retentionPolicyVersion,
      recordType: "service_gig",
      state: "IN_PROGRESS",
      safeResponseRef: null,
      reconcileAfter: null,
      purgeAfter: null,
      version: 1,
    })
    expect(update).toMatchObject({
      $set: {
        state: "FAILED_TERMINAL",
        leaseExpiresAt: null,
        reconcileAfter: null,
      },
      $inc: { version: 1 },
    })
  })

  it("prevalidates recovery identities and retryable retention before write", async () => {
    const findOneAndUpdate = vi.fn()
    const repository = new ServiceGigIdempotencyRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const claim = claimIdentity()

    await expect(
      repository.markUnknownCommitForReconciliation(baseContext, {
        claim: { ...claim, requestDigest: `sha256:${REQUEST_DIGEST}` },
        expectedVersion: 1,
        reconcileAfter: FIXED_TIME,
      })
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    await expect(
      repository.recordKnownFailure(baseContext, {
        claim,
        expectedVersion: 1,
        state: "FAILED_RETRYABLE",
        safeResponseRef: failureResponse(claim),
        terminalRetention: {
          retentionPolicyVersion: claim.retentionPolicyVersion,
          purgeAfter: TERMINAL_PURGE_AFTER,
        },
      })
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    await expect(
      repository.resolveUncertainOutcome(baseContext, {
        claim,
        expectedVersion: 2,
        state: "IN_PROGRESS" as ServiceIdempotencyResolvedState,
        safeResponseRef: failureResponse(claim),
        terminalRetention: {
          retentionPolicyVersion: claim.retentionPolicyVersion,
          purgeAfter: null,
        },
      })
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(findOneAndUpdate).not.toHaveBeenCalled()
  })

  it("classifies ambiguous out-of-transaction recovery writes without leaking errors", async () => {
    const labeledError = Object.freeze({
      message: "sensitive topology detail",
      hasErrorLabel: () => true,
    })
    const findOneAndUpdate = vi.fn().mockRejectedValue(labeledError)
    const repository = new ServiceGigIdempotencyRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const claim = claimIdentity()

    const marked = await repository.markUnknownCommitForReconciliation(
      baseContext,
      { claim, expectedVersion: 1, reconcileAfter: FIXED_TIME }
    )
    const failed = await repository.recordKnownFailure(baseContext, {
      claim,
      expectedVersion: 1,
      state: "FAILED_RETRYABLE",
      safeResponseRef: failureResponse(claim),
      terminalRetention: {
        retentionPolicyVersion: claim.retentionPolicyVersion,
        purgeAfter: null,
      },
    })

    for (const result of [marked, failed]) {
      expect(result).toMatchObject({ ok: false, code: "UNCERTAIN_WRITE" })
      if (!result.ok) {
        expect(result.message).not.toContain("sensitive")
      }
    }
  })

  it("preserves transaction-control labels only for transaction-owned completion", async () => {
    const labeledError = Object.freeze({
      hasErrorLabel: (label: string) => label === "TransientTransactionError",
    })
    const findOneAndUpdate = vi.fn().mockRejectedValue(labeledError)
    const repository = new ServiceGigIdempotencyRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const claim = claimIdentity()

    await expect(
      repository.completeInTransaction(transactionContext, {
        claim,
        expectedVersion: 1,
        safeResponseRef: {
          resourceType: "service_gig",
          resourceId: claim.reservedResourceId,
          resourceVersion: 1,
          statusCode: 201,
        },
        terminalRetention: {
          retentionPolicyVersion: claim.retentionPolicyVersion,
          purgeAfter: null,
        },
      })
    ).rejects.toBe(labeledError)
  })

  it("reacquires FAILED_RETRYABLE only by full identity/version CAS", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const repository = new ServiceGigIdempotencyRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const claim = claimIdentity()

    const result = await repository.reacquireFailedRetryable(baseContext, {
      claim,
      expectedVersion: 2,
    })

    expect(result).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    const [filter, update] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toEqual({
      _id: claim.recordId,
      actorUserId: claim.actorUserId,
      operation: claim.operation,
      targetScopeDigest: claim.targetScopeDigest,
      keyFingerprint: claim.keyFingerprint,
      requestDigest: claim.requestDigest,
      resourceId: claim.reservedResourceId,
      retentionPolicyVersion: claim.retentionPolicyVersion,
      recordType: "service_gig",
      state: "FAILED_RETRYABLE",
      safeResponseRef: { $ne: null },
      leaseExpiresAt: null,
      reconcileAfter: null,
      purgeAfter: null,
      version: 2,
    })
    expect(update).toEqual({
      $set: {
        state: "IN_PROGRESS",
        safeResponseRef: null,
        leaseExpiresAt: new Date(FIXED_TIME.getTime() + 15 * 60_000),
        reconcileAfter: null,
        purgeAfter: null,
        updatedAt: FIXED_TIME,
      },
      $inc: { version: 1 },
    })
  })

  it.each([
    ["COMPLETED", 201, TERMINAL_PURGE_AFTER],
    ["FAILED_RETRYABLE", 503, null],
    ["FAILED_TERMINAL", 422, TERMINAL_PURGE_AFTER],
  ] as const)(
    "resolves UNCERTAIN to %s only by full identity/version CAS",
    async (state, statusCode, purgeAfter) => {
      const findOneAndUpdate = vi.fn().mockResolvedValue(null)
      const repository = new ServiceGigIdempotencyRepository({
        db: fakeDb({ findOneAndUpdate }),
        now: () => FIXED_TIME,
      })
      const claim = claimIdentity()
      const safeResponseRef = {
        resourceType: "service_gig" as const,
        resourceId: claim.reservedResourceId,
        resourceVersion: state === "COMPLETED" ? 3 : null,
        statusCode,
      }

      const result = await repository.resolveUncertainOutcome(baseContext, {
        claim,
        expectedVersion: 2,
        state,
        safeResponseRef,
        terminalRetention: {
          retentionPolicyVersion: claim.retentionPolicyVersion,
          purgeAfter,
        },
      })

      expect(result).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
      const [filter, update] = findOneAndUpdate.mock.calls[0] ?? []
      expect(filter).toEqual({
        _id: claim.recordId,
        actorUserId: claim.actorUserId,
        operation: claim.operation,
        targetScopeDigest: claim.targetScopeDigest,
        keyFingerprint: claim.keyFingerprint,
        requestDigest: claim.requestDigest,
        resourceId: claim.reservedResourceId,
        retentionPolicyVersion: claim.retentionPolicyVersion,
        recordType: "service_gig",
        state: "UNCERTAIN_RECONCILIATION_REQUIRED",
        safeResponseRef: null,
        leaseExpiresAt: null,
        reconcileAfter: { $ne: null },
        purgeAfter: null,
        version: 2,
      })
      expect(update).toEqual({
        $set: {
          state,
          safeResponseRef,
          leaseExpiresAt: null,
          reconcileAfter: null,
          purgeAfter,
          updatedAt: FIXED_TIME,
        },
        $inc: { version: 1 },
      })
    }
  )
})
