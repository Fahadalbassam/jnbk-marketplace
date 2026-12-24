import type { ClientSession, Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  cancelGovernanceWorkForRootInvalidation,
  createDurableUploadGovernanceWorkRepository,
  createInMemoryUploadGovernanceWorkRepository,
  createUploadGovernanceWorkRepository,
  revalidateGovernanceWorkAfterFinalHoldClear,
  rejectBrowserGovernancePrincipal,
  type UploadGovernanceWorkRootSnapshot,
} from "@/lib/db/repositories/upload-governance-work.repository"
import {
  mapUploadGovernanceWorkDocumentToRecord,
  mapUploadGovernanceWorkToDocument,
  type UploadGovernanceWorkDocumentV1,
} from "@/lib/db/repositories/upload-governance-work-document"
import {
  bindTransactionalSystemWorkerRepositoryContext,
  createRepositoryTransactionAttemptIdentity,
  createSystemWorkerRepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"
import type {
  UploadAuditEventDocument,
  UploadGovernanceWorkAuditEventDocumentV1,
} from "@/lib/uploads/audit"
import { digestUploadAuditEvent } from "@/lib/uploads/canonical"
import { runRequiredTransaction } from "@/lib/db/run-with-transaction"
import {
  createUploadTestHarness,
  uploadTestContext,
} from "@/tests/unit/db/upload-test-harness"
import {
  ServiceMediaGovernanceMongoCoordinatorRepositories,
  UploadRepository,
  createServiceMediaGovernanceMongoPersistence,
} from "@/lib/db/repositories/upload.repository"
import {
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  GOVERNANCE_WORKER_PRINCIPAL_TYPE,
  computeServiceMediaVariantTransformAuthority,
  digestGovernanceAttemptReceipt,
  digestImmutableObjectProof,
  digestServiceMediaTargetManifestV2,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  type UploadGovernanceClaimReceiptV1,
  type UploadGovernanceWorkRecordV1,
  type UploadTargetObjectManifestV2,
} from "@/lib/uploads/governance-work"
import {
  getApprovedUploadPurposePolicy,
  serviceMediaTransformParametersDigest,
} from "@/lib/uploads/policy"
import { getApprovedUploadEvidenceRetentionPolicy } from "@/lib/uploads/retention"
import type { ServiceMediaGovernanceSnapshot } from "@/lib/uploads/service-media-governance-coordinator"

const WORKER = Object.freeze({
  principalType: GOVERNANCE_WORKER_PRINCIPAL_TYPE,
  principalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
  leaseOwnerId: "worker-run-00000001",
})
const SOURCE_DIGEST = "a".repeat(64)
const SOURCE_SHA = "b".repeat(64)
const POLICY_DIGEST = "c".repeat(64)
const EVIDENCE_DIGEST = "d".repeat(64)
const UPLOAD_ID = "44444444-4444-4444-8444-444444444444"
const ORIGIN = new Date("2026-08-24T00:00:00.000Z")
const ATTEMPT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const LEASE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const OWNER_USER_ID = parseInternalUserId(
  "88888888-8888-4888-8888-888888888888"
)

function enqueueInput(workId: string) {
  return Object.freeze({
    workId,
    uploadId: UPLOAD_ID,
    sourceManifestDigest: SOURCE_DIGEST,
    sourceObjectVersion: "v1",
    sourceSha256: SOURCE_SHA,
    sourceSizeBytes: 1024,
    stage: "IMAGE_SAFETY" as const,
    policyId: "service-media-image-safety-v1",
    policyVersion: "v1",
    policyDigest: POLICY_DIGEST,
    rootVersionAtEnqueue: 3,
    governanceEpochAtEnqueue: 1,
    scheduleOriginAt: ORIGIN,
  })
}

function fence(work: UploadGovernanceWorkRecordV1) {
  return Object.freeze({
    rootVersion: 3,
    governanceEpoch: 1,
    sourceManifestDigest: work.sourceManifestDigest,
    sourceObjectVersion: work.sourceObjectVersion,
    sourceSha256: work.sourceSha256,
    sourceSizeBytes: work.sourceSizeBytes,
    stage: work.stage,
    policyId: work.policyId,
    policyVersion: work.policyVersion,
    policyDigest: work.policyDigest,
    providerCode: work.providerCode,
  })
}

function safeResult(
  work: UploadGovernanceWorkRecordV1,
  lease: UploadGovernanceClaimReceiptV1,
  now: Date,
  principal:
    | typeof WORKER
    | Readonly<{
        principalType: typeof GOVERNANCE_WORKER_PRINCIPAL_TYPE
        principalCode: typeof GOVERNANCE_WORKER_PRINCIPAL_CODE
        leaseOwnerId: string
      }> = WORKER
) {
  return Object.freeze({
    ...fence(work),
    workId: work.workId,
    expectedWorkVersion: work.version,
    principal,
    attemptId: lease.attemptId,
    leaseId: lease.leaseId,
    claimReceiptDigest: lease.claimReceiptDigest,
    result: "SAFE" as const,
    normalizedEvidenceDigest: EVIDENCE_DIGEST,
    now,
  })
}

function enqueueAndClaim(
  repository: ReturnType<typeof createUploadGovernanceWorkRepository>,
  workId: string
) {
  const enqueued = repository.enqueue(WORKER, enqueueInput(workId), ORIGIN)
  if (!enqueued.ok) throw new Error("enqueue failed")
  const claimed = repository.claim({
    ...fence(enqueued.value),
    workId,
    expectedWorkVersion: 1,
    expectedRootVersion: 3,
    principal: WORKER,
    now: new Date(ORIGIN.getTime() + 120_000),
  })
  if (!claimed.ok) throw new Error("claim failed")
  return claimed.value
}

function systemContext(
  principal:
    | typeof WORKER
    | Readonly<{
        principalType: typeof GOVERNANCE_WORKER_PRINCIPAL_TYPE
        principalCode: typeof GOVERNANCE_WORKER_PRINCIPAL_CODE
        leaseOwnerId: string
      }> = WORKER
) {
  const session = { inTransaction: () => true } as unknown as ClientSession
  const base = createSystemWorkerRepositoryContext({
    requestId: "request-00000001",
    correlationId: "correlation-00000001",
    commandDigest: "9".repeat(64),
    systemWorker: principal,
  })
  return Object.freeze({
    session,
    context: bindTransactionalSystemWorkerRepositoryContext(
      base,
      session,
      createRepositoryTransactionAttemptIdentity()
    ),
  })
}

function rootInvalidationContext(): TransactionalRepositoryContext {
  const session = { inTransaction: () => true } as unknown as ClientSession
  return Object.freeze({
    requestId: "request-00000001",
    correlationId: "correlation-00000001",
    actorUserId: OWNER_USER_ID,
    securityVersion: 1,
    session,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  })
}

function rootSnapshot(
  overrides: Partial<UploadGovernanceWorkRootSnapshot> = {}
): UploadGovernanceWorkRootSnapshot {
  const decisionCount = overrides.effectiveDecisionCount ?? 2
  return Object.freeze({
    schemaVersion: 7,
    uploadId: UPLOAD_ID,
    ownerUserId: OWNER_USER_ID,
    purpose: "service_media",
    state: "MODERATION_PENDING",
    version: 3,
    governanceEpoch: 1,
    sourceManifestDigest: SOURCE_DIGEST,
    sourceObjectVersion: "v1",
    sourceSha256: SOURCE_SHA,
    sourceSizeBytes: 1024,
    sourceDetectedMimeType: "image/png",
    effectiveDecisionCount: decisionCount,
    effectiveDecisionSetDigest: "1".repeat(64),
    effectiveDecisionResults: Object.freeze({
      MALWARE_SCAN: decisionCount >= 1 ? ("SAFE" as const) : null,
      MEDIA_INTEGRITY: decisionCount >= 2 ? ("SAFE" as const) : null,
      IMAGE_SAFETY: decisionCount >= 3 ? ("SAFE" as const) : null,
      CONTENT_MODERATION: decisionCount >= 4 ? ("SAFE" as const) : null,
    }),
    governanceSealStatus: "NONE",
    governanceSealSchemaVersion: null,
    governanceSealDigest: null,
    deletionState: "active",
    deletedAt: null,
    expiredAt: null,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: "0".repeat(64),
    ...overrides,
  })
}

function rootHoldAudit(
  actionCode: "upload.hold.applied" | "upload.hold.cleared",
  beforeVersion: number,
  governanceEpoch: number,
  holdEpoch: number,
  activeHoldCount: number,
  occurredAt: Date
): UploadAuditEventDocument {
  const evidence = getApprovedUploadEvidenceRetentionPolicy("service_media")
  if (!evidence) throw new Error("Missing evidence policy")
  const eventId =
    actionCode === "upload.hold.applied"
      ? "99999999-9999-4999-8999-999999999991"
      : "99999999-9999-4999-8999-999999999992"
  const facts = Object.freeze({
    eventId,
    targetId: UPLOAD_ID,
    ownerUserId: OWNER_USER_ID,
    actorType: "admin" as const,
    actorId: OWNER_USER_ID,
    actionCode,
    publicReasonCode: "UPLOAD_PENDING",
    requestId: "request-hold-lineage",
    correlationId: "correlation-hold-lineage",
    purpose: "service_media" as const,
    beforeState: "MODERATION_PENDING" as const,
    afterState: "MODERATION_PENDING" as const,
    beforeVersion,
    afterVersion: beforeVersion + 1,
    sourceManifestDigest: SOURCE_DIGEST,
    targetSetDigest: "2".repeat(64),
    governanceEpoch,
    referenceEpoch: 0,
    activeReferenceCount: 0,
    holdEpoch,
    activeHoldCount,
    deletionReceiptDigest: null,
    commandDigest:
      actionCode === "upload.hold.applied"
        ? "3".repeat(64)
        : "4".repeat(64),
    evidenceRetentionClass: evidence.retentionClass,
    evidenceRetentionVersion: evidence.policyVersion,
    evidenceRetentionPolicyDigest: evidence.policyDigest,
    evidenceRetentionAuthorityEpoch: evidence.authorityEpoch,
    evidencePurgeAfter: null,
    occurredAt: occurredAt.toISOString(),
  })
  return Object.freeze({
    _id: eventId,
    schemaVersion: 6,
    targetType: "upload",
    targetId: UPLOAD_ID,
    ownerUserId: OWNER_USER_ID,
    actorType: "admin",
    actorId: OWNER_USER_ID,
    actionCode,
    resultCode: "SUCCEEDED",
    publicReasonCode: "UPLOAD_PENDING",
    requestId: "request-hold-lineage",
    correlationId: "correlation-hold-lineage",
    purpose: "service_media",
    beforeState: "MODERATION_PENDING",
    afterState: "MODERATION_PENDING",
    beforeVersion,
    afterVersion: beforeVersion + 1,
    sourceManifestDigest: SOURCE_DIGEST,
    targetSetDigest: "2".repeat(64),
    governanceEpoch,
    referenceEpoch: 0,
    activeReferenceCount: 0,
    holdEpoch,
    activeHoldCount,
    deletionReceiptDigest: null,
    commandDigest: facts.commandDigest,
    sourceEventDigest: digestUploadAuditEvent(facts),
    evidenceRetentionClass: evidence.retentionClass,
    evidenceRetentionVersion: evidence.policyVersion,
    evidenceRetentionPolicyDigest: evidence.policyDigest,
    evidenceRetentionAuthorityEpoch: evidence.authorityEpoch,
    evidencePurgeAfter: null,
    occurredAt: new Date(occurredAt.getTime()),
    createdAt: new Date(occurredAt.getTime()),
  })
}

function durableHarness(initialRoot = rootSnapshot()) {
  const documents = new Map<string, UploadGovernanceWorkDocumentV1>()
  const auditDocuments: UploadGovernanceWorkAuditEventDocumentV1[] = []
  const rootAuditDocuments: UploadAuditEventDocument[] = []
  let root = initialRoot
  let loseNextCas = false
  let loseNextRootFence = false
  const findOne = vi.fn(
    async (filter: Record<string, unknown>) =>
      documents.get(filter._id as string) ?? null
  )
  const insertOne = vi.fn(
    async (
      document: UploadGovernanceWorkDocumentV1,
      options: Readonly<{ session?: ClientSession }>
    ) => {
      void options
      if (documents.has(document._id)) {
        const error = Object.assign(new Error("duplicate"), {
          name: "MongoServerError",
          code: 11000,
        })
        throw error
      }
      documents.set(document._id, document)
      return { acknowledged: true, insertedId: document._id }
    }
  )
  const updateOne = vi.fn(
    async (
      filter: Record<string, unknown>,
      update: Readonly<{ $set?: Record<string, unknown> }>,
      options: Readonly<{ session?: ClientSession }>
    ) => {
      void options
      const id = filter._id as string
      const current = documents.get(id)
      if (!current || loseNextCas) {
        loseNextCas = false
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
      }
      documents.set(
        id,
        Object.freeze({
          ...current,
          ...(update.$set ?? {}),
        }) as UploadGovernanceWorkDocumentV1
      )
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
    }
  )
  const auditInsertOne = vi.fn(
    async (document: UploadGovernanceWorkAuditEventDocumentV1) => {
      auditDocuments.push(document)
      return { acknowledged: true, insertedId: document._id }
    }
  )
  const auditFind = vi.fn((filter: Record<string, unknown>) => {
    const matches = [...auditDocuments, ...rootAuditDocuments].filter((document) =>
      Object.entries(filter).every(([key, expected]) => {
        const actual = (document as unknown as Record<string, unknown>)[key]
        if (
          expected !== null &&
          typeof expected === "object" &&
          "$lte" in expected
        ) {
          return (
            typeof actual === "number" &&
            actual <= (expected as { $lte: number }).$lte
          )
        }
        if (
          expected !== null &&
          typeof expected === "object" &&
          "$in" in expected
        ) {
          return (expected as { $in: readonly unknown[] }).$in.includes(actual)
        }
        return actual === expected
      })
    )
    return {
      sort: vi.fn(() => ({
        toArray: vi.fn(async () => [...matches]),
      })),
    }
  })
  const db = {
    collection: vi.fn((name: string) =>
      name === "audit_events"
        ? { find: auditFind, insertOne: auditInsertOne }
        : { findOne, insertOne, updateOne }
    ),
  } as unknown as Db
  const readGovernanceRoot = vi.fn(async () => ({
    ok: true as const,
    value: root,
  }))
  const writeFenceGovernanceRoot = vi.fn(
    async (_context: unknown, expected: UploadGovernanceWorkRootSnapshot) => {
      if (loseNextRootFence || expected !== root) {
        loseNextRootFence = false
        return {
          ok: false as const,
          code: "VERSION_CONFLICT" as const,
          message: "simulated concurrent root mutation",
        }
      }
      return { ok: true as const, value: undefined }
    }
  )
  return Object.freeze({
    documents,
    auditDocuments,
    rootAuditDocuments,
    auditInsertOne,
    findOne,
    insertOne,
    updateOne,
    readGovernanceRoot,
    writeFenceGovernanceRoot,
    repository: createDurableUploadGovernanceWorkRepository({
      db,
      rootParticipant: { readGovernanceRoot, writeFenceGovernanceRoot },
    }),
    loseNextCas: () => {
      loseNextCas = true
    },
    loseNextRootFence: () => {
      loseNextRootFence = true
    },
    setRoot: (next: UploadGovernanceWorkRootSnapshot) => {
      root = next
    },
  })
}

function durableClaimInput(work: UploadGovernanceWorkRecordV1) {
  return Object.freeze({
    ...fence(work),
    workId: work.workId,
    expectedWorkVersion: work.version,
    expectedRootVersion: 3,
    principal: WORKER,
    attemptId: ATTEMPT_ID,
    leaseId: LEASE_ID,
    now: new Date(work.nextAttemptAt!.getTime() + 1),
  })
}

function targetManifest(
  slot: (typeof SERVICE_MEDIA_EXACT_TARGET_SLOTS)[number],
  index: number
): UploadTargetObjectManifestV2 {
  const source = Object.freeze({
    manifestDigest: SOURCE_DIGEST,
    objectVersion: "v1",
    checksumDigest: SOURCE_SHA,
    actualSizeBytes: 1024,
  })
  const authority = computeServiceMediaVariantTransformAuthority(source, slot)
  const proofFacts = Object.freeze({
    schemaVersion: 1 as const,
    storageProvider: "TEST_FAKE" as const,
    logicalBucketCode: "public_derivative" as const,
    objectIdentityDigest: String(index + 1).repeat(64),
    applicationObjectVersion: `sha256-${slot.variant}`,
    storageEntityTag: `etag-${slot.variant}`,
    exactSizeBytes: 100,
    sha256: "e".repeat(64),
    contentType: "image/webp" as const,
    sourceManifestDigest: SOURCE_DIGEST,
    transformParametersDigest: serviceMediaTransformParametersDigest(
      slot.variant
    ),
    variantTransformAuthorityDigest: authority,
    technicalVariant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
    conditionalCreate: true as const,
    postWriteReadVerified: true as const,
    verifiedAt: new Date("2026-08-24T00:00:00.000Z"),
  })
  const proof = Object.freeze({
    ...proofFacts,
    proofDigest: digestImmutableObjectProof(proofFacts),
  })
  const ids = [
    "88888888-8888-4888-8888-888888888881",
    "88888888-8888-4888-8888-888888888882",
    "88888888-8888-4888-8888-888888888883",
  ] as const
  const facts = Object.freeze({
    schemaVersion: 2 as const,
    manifestId: ids[index]!,
    role: "PUBLIC_DERIVATIVE" as const,
    variant: slot.variant,
    storageProvider: "TEST_FAKE" as const,
    bucketCode: "public_derivative" as const,
    objectKey: `derivatives/${slot.variant.toLowerCase()}.webp`,
    objectVersion: `sha256-${slot.variant}`,
    checksumAlgorithm: "sha256" as const,
    checksumDigest: "e".repeat(64),
    actualSizeBytes: 100,
    detectedMimeType: "image/webp" as const,
    sourceManifestDigest: SOURCE_DIGEST,
    relationshipType: slot.relationshipType,
    transformPolicyId: "service-media-derivatives-v1" as const,
    transformPolicyVersion: "v1" as const,
    transformParametersDigest: serviceMediaTransformParametersDigest(
      slot.variant
    ),
    bindingPolicyId: "service-media-derivative-bind-v1" as const,
    bindingPolicyVersion: "v1" as const,
    boundAtIso: "2026-08-24T00:00:00.000Z",
    targetMaximumWidth: slot.targetMaximumWidth,
    variantTransformAuthorityDigest: authority,
    immutableObjectProof: proof,
  })
  return Object.freeze({
    ...facts,
    manifestDigest: digestServiceMediaTargetManifestV2(facts),
  })
}

describe("upload governance work repository", () => {
  it("requires internal enqueue/claim authority and derives provider identity", () => {
    const repository = createUploadGovernanceWorkRepository()
    const workId = "11111111-1111-4111-8111-111111111111"
    const browser = Object.freeze({ ...WORKER, principalType: "user" as never })
    expect(repository.enqueue(browser, enqueueInput(workId), ORIGIN).ok).toBe(
      false
    )
    const enqueued = repository.enqueue(WORKER, enqueueInput(workId), ORIGIN)
    expect(enqueued.ok).toBe(true)
    if (!enqueued.ok) throw new Error("enqueue failed")
    expect(enqueued.value.providerCode).toBe("test-fake-image-safety-v1")
    expect(repository.documents()[0]?._id).toBe(workId)
    expect(rejectBrowserGovernancePrincipal({ principalType: "user" })).toBe(
      true
    )
    expect(
      repository.claim({
        ...fence(enqueued.value),
        workId,
        expectedWorkVersion: 1,
        expectedRootVersion: 3,
        principal: browser,
        now: new Date(ORIGIN.getTime() + 120_000),
      }).ok
    ).toBe(false)
  })

  it("rejects root/source drift and uses a fixed five-minute lease", () => {
    const repository = createUploadGovernanceWorkRepository()
    const workId = "22222222-2222-4222-8222-222222222222"
    const enqueued = repository.enqueue(WORKER, enqueueInput(workId), ORIGIN)
    if (!enqueued.ok) throw new Error("enqueue failed")
    expect(
      repository.claim({
        ...fence(enqueued.value),
        workId,
        expectedWorkVersion: 1,
        expectedRootVersion: 2,
        principal: WORKER,
        now: new Date(ORIGIN.getTime() + 120_000),
      }).ok
    ).toBe(false)
    expect(
      repository.claim({
        ...fence(enqueued.value),
        sourceSha256: "e".repeat(64),
        workId,
        expectedWorkVersion: 1,
        expectedRootVersion: 3,
        principal: WORKER,
        now: new Date(ORIGIN.getTime() + 120_000),
      }).ok
    ).toBe(false)
    const claim = repository.claim({
      ...fence(enqueued.value),
      workId,
      expectedWorkVersion: 1,
      expectedRootVersion: 3,
      principal: WORKER,
      now: new Date(ORIGIN.getTime() + 120_000),
    })
    if (!claim.ok) throw new Error("claim failed")
    const lease = claim.value.activeLease!
    expect(lease.expiresAt.getTime() - lease.claimedAt.getTime()).toBe(
      5 * 60_000
    )
    const wrongOwner = Object.freeze({
      ...WORKER,
      leaseOwnerId: "worker-run-00000002",
    })
    expect(
      repository.submitResult(
        safeResult(
          claim.value,
          lease,
          new Date(lease.claimedAt.getTime() + 1),
          wrongOwner
        )
      ).ok
    ).toBe(false)
    expect(repository.getById(workId)?.attempts).toHaveLength(0)
  })

  it("reclaims only the exact expired lease", () => {
    const repository = createUploadGovernanceWorkRepository()
    const work = enqueueAndClaim(
      repository,
      "33333333-3333-4333-8333-333333333333"
    )
    const lease = work.activeLease!
    const facts = {
      ...fence(work),
      workId: work.workId,
      expectedWorkVersion: work.version,
      leaseId: lease.leaseId,
      claimReceiptDigest: lease.claimReceiptDigest,
      expiredLeaseOwnerId: WORKER.leaseOwnerId,
      principal: Object.freeze({
        ...WORKER,
        leaseOwnerId: "worker-run-00000002",
      }),
    }
    expect(
      repository.reclaimExpiredLease({
        ...facts,
        now: new Date(lease.expiresAt.getTime() - 1),
      }).ok
    ).toBe(false)
    const reclaimed = repository.reclaimExpiredLease({
      ...facts,
      now: new Date(lease.expiresAt.getTime() + 1),
    })
    expect(reclaimed.ok).toBe(true)
    if (!reclaimed.ok) throw new Error("reclaim failed")
    expect(reclaimed.value.status).toBe("RETRY_WAIT")
    expect(reclaimed.value.attempts).toHaveLength(1)
    expect(reclaimed.value.scheduleOriginAt).toEqual(ORIGIN)
  })

  it("fails closed on unknown nested receipt fields and principal substitution", () => {
    const repository = createUploadGovernanceWorkRepository()
    enqueueAndClaim(repository, "77777777-7777-4777-8777-777777777777")
    const document = repository.documents()[0]!
    expect(() =>
      mapUploadGovernanceWorkDocumentToRecord({
        ...document,
        activeLease: { ...document.activeLease!, unexpected: true },
      })
    ).toThrow()
    expect(() =>
      mapUploadGovernanceWorkDocumentToRecord({
        ...document,
        activeLease: {
          ...document.activeLease!,
          workerPrincipalCode: "browser-user",
        },
      })
    ).toThrow()
    expect(() =>
      mapUploadGovernanceWorkDocumentToRecord({
        ...document,
        stagedTargets: {},
      })
    ).toThrow()
    expect(() =>
      mapUploadGovernanceWorkDocumentToRecord({
        ...document,
        stagedTargetRetentionPolicyDigest: "f".repeat(64),
      })
    ).toThrow()
  })

  it("audits stale discards without consuming an attempt or resurrecting terminal work", () => {
    const repository = createUploadGovernanceWorkRepository()
    const work = enqueueAndClaim(
      repository,
      "55555555-5555-4555-8555-555555555555"
    )
    const lease = work.activeLease!
    expect(
      repository.submitResult({
        ...safeResult(work, lease, new Date(lease.claimedAt.getTime() + 1)),
        sourceObjectVersion: "different",
      }).ok
    ).toBe(false)
    expect(repository.getById(work.workId)?.attempts).toHaveLength(0)
    expect(repository.staleDiscardEvents()).toMatchObject([
      {
        actionCode: "upload.governance_result.stale_discarded",
        reason: "SOURCE_IDENTITY_MISMATCH",
      },
    ])
    expect(
      repository.submitResult(
        safeResult(work, lease, new Date(lease.claimedAt.getTime() + 2))
      ).ok
    ).toBe(true)
    expect(
      repository.submitResult(
        safeResult(work, lease, new Date(lease.claimedAt.getTime() + 3))
      ).ok
    ).toBe(false)
    expect(repository.getById(work.workId)?.status).toBe("SUCCEEDED")
  })

  it("rejects a production failure tuple submitted through a fake work authority", () => {
    const repository = createUploadGovernanceWorkRepository()
    const work = enqueueAndClaim(
      repository,
      "56565656-5656-4656-8656-565656565656"
    )
    const lease = work.activeLease!

    expect(
      repository.submitResult({
        ...fence(work),
        workId: work.workId,
        expectedWorkVersion: work.version,
        principal: WORKER,
        attemptId: lease.attemptId,
        leaseId: lease.leaseId,
        claimReceiptDigest: lease.claimReceiptDigest,
        result: "RETRYABLE_FAILURE",
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "IMAGE_ENGINE_TIMEOUT",
        normalizedEvidenceDigest: EVIDENCE_DIGEST,
        now: new Date(lease.claimedAt.getTime() + 1),
      }).ok
    ).toBe(false)
    expect(repository.getById(work.workId)?.attempts).toHaveLength(0)
  })

  it("rejects an image-safety policy tuple submitted to integrity work", () => {
    const repository = createUploadGovernanceWorkRepository()
    const workId = "57575757-5757-4757-8757-575757575757"
    const enqueued = repository.enqueue(
      WORKER,
      Object.freeze({
        ...enqueueInput(workId),
        stage: "MEDIA_INTEGRITY" as const,
        policyId: "service-media-integrity-v1",
      }),
      ORIGIN
    )
    if (!enqueued.ok) throw new Error("enqueue failed")
    const claimed = repository.claim({
      ...fence(enqueued.value),
      workId,
      expectedWorkVersion: enqueued.value.version,
      expectedRootVersion: 3,
      principal: WORKER,
      now: new Date(ORIGIN.getTime() + 120_000),
    })
    if (!claimed.ok || !claimed.value.activeLease) {
      throw new Error("claim failed")
    }
    const work = claimed.value
    const lease = claimed.value.activeLease

    expect(
      repository.submitResult({
        ...fence(work),
        workId,
        expectedWorkVersion: work.version,
        principal: WORKER,
        attemptId: lease.attemptId,
        leaseId: lease.leaseId,
        claimReceiptDigest: lease.claimReceiptDigest,
        result: "POLICY_REJECTED",
        failureClass: "IMAGE_POLICY_REJECTED",
        failureDisposition: "TERMINAL_REJECT",
        failureCode: "IMAGE_SAFETY_POLICY_REJECTED",
        normalizedEvidenceDigest: EVIDENCE_DIGEST,
        now: new Date(lease.claimedAt.getTime() + 1),
      }).ok
    ).toBe(false)
    expect(repository.getById(workId)?.attempts).toHaveLength(0)
  })

  it("supports block/revalidate and exhausts at exactly five attempts", () => {
    const repository = createUploadGovernanceWorkRepository()
    const workId = "66666666-6666-4666-8666-666666666666"
    const enqueued = repository.enqueue(WORKER, enqueueInput(workId), ORIGIN)
    if (!enqueued.ok) throw new Error("enqueue failed")
    const blocked = repository.block({
      ...fence(enqueued.value),
      workId,
      expectedWorkVersion: 1,
      principal: WORKER,
      now: new Date(ORIGIN.getTime() + 1),
    })
    expect(blocked.ok && blocked.value.status).toBe("BLOCKED")
    if (!blocked.ok) throw new Error("block failed")
    const revalidated = repository.revalidate({
      ...fence(blocked.value),
      workId,
      expectedWorkVersion: blocked.value.version,
      principal: WORKER,
      now: new Date(ORIGIN.getTime() + 2),
    })
    if (!revalidated.ok) throw new Error("revalidate failed")
    let work = revalidated.value
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const claim = repository.claim({
        ...fence(work),
        workId,
        expectedWorkVersion: work.version,
        expectedRootVersion: 3,
        principal: WORKER,
        now: new Date(work.nextAttemptAt!.getTime() + 1),
      })
      if (!claim.ok) throw new Error("claim failed")
      const lease = claim.value.activeLease!
      const result = repository.submitResult({
        ...fence(claim.value),
        workId,
        expectedWorkVersion: claim.value.version,
        principal: WORKER,
        attemptId: lease.attemptId,
        leaseId: lease.leaseId,
        claimReceiptDigest: lease.claimReceiptDigest,
        result: "RETRYABLE_FAILURE",
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "STAGE_AUTHORITY_INTERNAL_FAILURE",
        now: new Date(lease.claimedAt.getTime() + 1),
      })
      expect(result.ok).toBe(true)
      if (!result.ok) throw new Error("result failed")
      work = result.value
    }
    expect(work.status).toBe("EXHAUSTED")
    expect(work.attempts).toHaveLength(5)
    expect(
      repository.claim({
        ...fence(work),
        workId,
        expectedWorkVersion: work.version,
        expectedRootVersion: 3,
        principal: WORKER,
        now: new Date(ORIGIN.getTime() + 9_999_999),
      }).ok
    ).toBe(false)
  })
})

describe("durable upload governance work repository", () => {
  it("makes the exact root a same-session write participant for slot CAS", async () => {
    const { context, session } = systemContext()
    const updateOne = vi.fn(async () => ({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 0,
    }))
    const repository = new UploadRepository({
      db: {
        collection: vi.fn(() => ({ updateOne })),
      } as unknown as Db,
    })
    const root = rootSnapshot()

    expect(await repository.writeFenceGovernanceRoot(context, root)).toEqual({
      ok: true,
      value: undefined,
    })
    expect(updateOne).toHaveBeenCalledWith(
      {
        _id: UPLOAD_ID,
        ownerUserId: OWNER_USER_ID,
        schemaVersion: 7,
        purposeCode: "service_media",
        state: "MODERATION_PENDING",
        version: 3,
        governanceEpoch: 1,
        "sourceManifest.manifestDigest": SOURCE_DIGEST,
        "sourceManifest.objectVersion": "v1",
        "sourceManifest.checksumDigest": SOURCE_SHA,
        "sourceManifest.actualSizeBytes": 1024,
        "sourceManifest.detectedMimeType": "image/png",
        effectiveDecisionCount: 2,
        effectiveDecisionSetDigest: "1".repeat(64),
        governanceSealStatus: "NONE",
        deletionState: "active",
        deletedAt: null,
        expiredAt: null,
        holdEpoch: 0,
        activeHoldCount: 0,
        activeHoldSetDigest: "0".repeat(64),
        governanceSeal: null,
      },
      { $set: { version: 3 } },
      { session }
    )
  })

  it("enforces the exact root decision count and state for every stage", async () => {
    const { context } = systemContext()
    const integrity = {
      ...enqueueInput("99999999-9999-4999-8999-999999999981"),
      stage: "MEDIA_INTEGRITY" as const,
      policyId: "service-media-integrity-v1",
      providerCode: "test-fake-media-integrity-v1",
    }
    const moderationPending = durableHarness(
      rootSnapshot({
        state: "MODERATION_PENDING",
        effectiveDecisionCount: 1,
      })
    )
    expect(
      await moderationPending.repository.enqueue(context, integrity, ORIGIN)
    ).toMatchObject({ ok: true })
    expect(
      await durableHarness(
        rootSnapshot({ state: "SCAN_CLEAN", effectiveDecisionCount: 1 })
      ).repository.enqueue(
        context,
        {
          ...integrity,
          workId: "99999999-9999-4999-8999-999999999980",
        },
        ORIGIN
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    const wrongImageStage = await durableHarness(
      rootSnapshot({ state: "SCAN_CLEAN", effectiveDecisionCount: 1 })
    ).repository.enqueue(
      context,
      {
        ...enqueueInput("99999999-9999-4999-8999-999999999982"),
        providerCode: "test-fake-image-safety-v1",
      },
      ORIGIN
    )
    expect(wrongImageStage).toMatchObject({
      ok: false,
      code: "VERSION_CONFLICT",
    })

    const contentModeration = {
      ...enqueueInput("99999999-9999-4999-8999-999999999983"),
      stage: "CONTENT_MODERATION" as const,
      policyId: "service-media-moderation-v1",
      providerCode: "test-fake-content-moderation-v1",
    }
    expect(
      await durableHarness(
        rootSnapshot({ effectiveDecisionCount: 3 })
      ).repository.enqueue(context, contentModeration, ORIGIN)
    ).toMatchObject({ ok: true })
    expect(
      await durableHarness(
        rootSnapshot({ effectiveDecisionCount: 2 })
      ).repository.enqueue(
        context,
        {
          ...contentModeration,
          workId: "99999999-9999-4999-8999-999999999984",
        },
        ORIGIN
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })

    const derivative = {
      ...enqueueInput("99999999-9999-4999-8999-999999999985"),
      stage: "DERIVATIVES" as const,
      policyId: "service-media-derivatives-v1",
      providerCode: "test-fake-derivatives-v1",
    }
    expect(
      await durableHarness(
        rootSnapshot({ state: "APPROVED", effectiveDecisionCount: 4 })
      ).repository.enqueue(context, derivative, ORIGIN)
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
  })

  it("retries only the stage whose current effective decision is not SAFE", async () => {
    const { context } = systemContext()
    const integrity = {
      ...enqueueInput("99999999-9999-4999-8999-999999999971"),
      stage: "MEDIA_INTEGRITY" as const,
      policyId: "service-media-integrity-v1",
      providerCode: "test-fake-media-integrity-v1",
    }
    const imageSafety = {
      ...enqueueInput("99999999-9999-4999-8999-999999999972"),
      providerCode: "test-fake-image-safety-v1",
    }
    const contentModeration = {
      ...enqueueInput("99999999-9999-4999-8999-999999999973"),
      stage: "CONTENT_MODERATION" as const,
      policyId: "service-media-moderation-v1",
      providerCode: "test-fake-content-moderation-v1",
    }

    const mediaError = rootSnapshot({
      state: "MODERATION_PENDING",
      effectiveDecisionCount: 2,
      effectiveDecisionResults: Object.freeze({
        MALWARE_SCAN: "SAFE",
        MEDIA_INTEGRITY: "ERROR",
        IMAGE_SAFETY: null,
        CONTENT_MODERATION: null,
      }),
    })
    expect(
      await durableHarness(mediaError).repository.enqueue(
        context,
        integrity,
        ORIGIN
      )
    ).toMatchObject({ ok: true })
    expect(
      await durableHarness(mediaError).repository.enqueue(
        context,
        imageSafety,
        ORIGIN
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })

    const imageError = rootSnapshot({
      effectiveDecisionCount: 3,
      effectiveDecisionResults: Object.freeze({
        MALWARE_SCAN: "SAFE",
        MEDIA_INTEGRITY: "SAFE",
        IMAGE_SAFETY: "ERROR",
        CONTENT_MODERATION: null,
      }),
    })
    expect(
      await durableHarness(imageError).repository.enqueue(
        context,
        imageSafety,
        ORIGIN
      )
    ).toMatchObject({ ok: true })
    expect(
      await durableHarness(imageError).repository.enqueue(
        context,
        contentModeration,
        ORIGIN
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })

    const moderationError = rootSnapshot({
      effectiveDecisionCount: 4,
      effectiveDecisionResults: Object.freeze({
        MALWARE_SCAN: "SAFE",
        MEDIA_INTEGRITY: "SAFE",
        IMAGE_SAFETY: "SAFE",
        CONTENT_MODERATION: "ERROR",
      }),
    })
    expect(
      await durableHarness(moderationError).repository.enqueue(
        context,
        contentModeration,
        ORIGIN
      )
    ).toMatchObject({ ok: true })

    const derivative = {
      ...enqueueInput("99999999-9999-4999-8999-999999999974"),
      stage: "DERIVATIVES" as const,
      policyId: "service-media-derivatives-v1",
      providerCode: "test-fake-derivatives-v1",
    }
    expect(
      await durableHarness(
        rootSnapshot({
          ...moderationError,
          state: "APPROVED",
          governanceSealStatus: "CURRENT",
          governanceSealSchemaVersion: 3,
          governanceSealDigest: "2".repeat(64),
        })
      ).repository.enqueue(context, derivative, ORIGIN)
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
  })

  it("replays exact decision and hold links before audited dependency revalidation", async () => {
    const { context } = systemContext()
    const initialRoot = rootSnapshot({
      state: "MODERATION_PENDING",
      effectiveDecisionCount: 1,
      effectiveDecisionResults: Object.freeze({
        MALWARE_SCAN: "SAFE",
        MEDIA_INTEGRITY: null,
        IMAGE_SAFETY: null,
        CONTENT_MODERATION: null,
      }),
    })
    const harness = durableHarness(initialRoot)
    const input = Object.freeze({
      ...enqueueInput("99999999-9999-4999-8999-999999999970"),
      stage: "MEDIA_INTEGRITY" as const,
      policyId: "service-media-integrity-v1",
      providerCode: "test-fake-media-integrity-v1",
    })
    const enqueued = await harness.repository.enqueue(context, input, ORIGIN)
    expect(enqueued.ok).toBe(true)
    if (!enqueued.ok) throw new Error(enqueued.message)
    const claimed = await harness.repository.claim(
      context,
      durableClaimInput(enqueued.value)
    )
    expect(claimed.ok).toBe(true)
    if (!claimed.ok || !claimed.value.activeLease) {
      throw new Error("Dependency work claim failed")
    }
    const lease = claimed.value.activeLease
    const blockedAt = new Date(lease.claimedAt.getTime() + 1)
    const blockedResult = await harness.repository.submitResult(context, {
      ...fence(claimed.value),
      workId: claimed.value.workId,
      expectedWorkVersion: claimed.value.version,
      principal: WORKER,
      attemptId: lease.attemptId,
      leaseId: lease.leaseId,
      claimReceiptDigest: lease.claimReceiptDigest,
      result: "TERMINAL_FAILURE",
      failureClass: "DEPENDENCY_UNAVAILABLE",
      failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
      failureCode: "TEST_FAKE_MEDIA_INTEGRITY_CONFIGURATION_FAILURE",
      normalizedEvidenceDigest: EVIDENCE_DIGEST,
      now: blockedAt,
    })
    expect(blockedResult.ok).toBe(true)
    if (!blockedResult.ok) throw new Error(blockedResult.message)
    const blocked = blockedResult.value
    const receipt = blocked.attempts.at(-1)
    if (!receipt) throw new Error("Missing dependency-block receipt")
    expect(blocked).toMatchObject({
      status: "BLOCKED",
      attemptCount: 1,
      activeLease: null,
      nextAttemptAt: null,
    })

    const blockedRoot = rootSnapshot({
      state: "MODERATION_PENDING",
      version: initialRoot.version + 1,
      governanceEpoch: initialRoot.governanceEpoch + 1,
      effectiveDecisionCount: 2,
      effectiveDecisionResults: Object.freeze({
        MALWARE_SCAN: "SAFE",
        MEDIA_INTEGRITY: "ERROR",
        IMAGE_SAFETY: null,
        CONTENT_MODERATION: null,
      }),
    })
    harness.setRoot(blockedRoot)

    const { attemptReceiptDigest: ignoredReceiptDigest, ...receiptFacts } =
      receipt
    void ignoredReceiptDigest
    const tamperedReceiptFacts = Object.freeze({
      ...receiptFacts,
      failureCode: "IMAGE_ENGINE_CONFIGURATION_FAILURE",
    })
    const tamperedReceipt = Object.freeze({
      ...tamperedReceiptFacts,
      attemptReceiptDigest: digestGovernanceAttemptReceipt(
        tamperedReceiptFacts
      ),
    })
    const tamperedBlocked = Object.freeze({
      ...blocked,
      attempts: Object.freeze([tamperedReceipt]),
    })
    harness.documents.set(
      blocked.workId,
      mapUploadGovernanceWorkToDocument(tamperedBlocked)
    )
    await expect(
      harness.repository.revalidate(context, {
        ...fence(tamperedBlocked),
        rootVersion: blockedRoot.version,
        governanceEpoch: blockedRoot.governanceEpoch,
        workId: tamperedBlocked.workId,
        expectedWorkVersion: tamperedBlocked.version,
        expectedLastAttemptReceiptDigest:
          tamperedReceipt.attemptReceiptDigest,
        principal: WORKER,
        now: new Date(blockedAt.getTime() + 1),
      })
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.auditDocuments).toHaveLength(0)
    harness.documents.set(
      blocked.workId,
      mapUploadGovernanceWorkToDocument(blocked)
    )

    const holdAppliedAt = new Date(blockedAt.getTime() + 1)
    const holdClearedAt = new Date(blockedAt.getTime() + 2)
    const clearedRoot = rootSnapshot({
      ...blockedRoot,
      version: blockedRoot.version + 2,
      holdEpoch: blockedRoot.holdEpoch + 2,
      activeHoldCount: 0,
    })
    harness.setRoot(clearedRoot)
    await expect(
      harness.repository.revalidate(context, {
        ...fence(blocked),
        rootVersion: clearedRoot.version,
        governanceEpoch: clearedRoot.governanceEpoch,
        workId: blocked.workId,
        expectedWorkVersion: blocked.version,
        expectedLastAttemptReceiptDigest: receipt.attemptReceiptDigest,
        principal: WORKER,
        now: new Date(blockedAt.getTime() + 3),
      })
    ).resolves.toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.auditDocuments).toHaveLength(0)

    harness.rootAuditDocuments.push(
      rootHoldAudit(
        "upload.hold.applied",
        blockedRoot.version,
        blockedRoot.governanceEpoch,
        blockedRoot.holdEpoch + 1,
        1,
        holdAppliedAt
      ),
      rootHoldAudit(
        "upload.hold.cleared",
        blockedRoot.version + 1,
        blockedRoot.governanceEpoch,
        blockedRoot.holdEpoch + 2,
        0,
        holdClearedAt
      )
    )
    const revalidatedAt = new Date(blockedAt.getTime() + 3)
    const command = Object.freeze({
      ...fence(blocked),
      rootVersion: clearedRoot.version,
      governanceEpoch: clearedRoot.governanceEpoch,
      workId: blocked.workId,
      expectedWorkVersion: blocked.version,
      expectedLastAttemptReceiptDigest: receipt.attemptReceiptDigest,
      principal: WORKER,
      now: revalidatedAt,
    })
    await expect(
      harness.repository.revalidate(context, {
        ...command,
        expectedLastAttemptReceiptDigest: "f".repeat(64),
      })
    ).resolves.toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.auditDocuments).toHaveLength(0)

    const revalidated = await harness.repository.revalidate(context, command)
    expect(revalidated.ok).toBe(true)
    if (!revalidated.ok) throw new Error(revalidated.message)
    expect(revalidated.value).toMatchObject({
      status: "RETRY_WAIT",
      attemptCount: 1,
      version: blocked.version + 1,
      activeLease: null,
    })
    expect(harness.writeFenceGovernanceRoot).toHaveBeenCalledWith(
      context,
      clearedRoot
    )
    expect(harness.auditDocuments).toHaveLength(1)
    expect(harness.auditDocuments[0]).toMatchObject({
      actionCode: "upload.governance_work.operator_revalidated",
      targetId: blocked.workId,
      beforeStatus: "BLOCKED",
      afterStatus: "RETRY_WAIT",
      beforeWorkVersion: blocked.version,
      afterWorkVersion: blocked.version + 1,
      rootVersion: clearedRoot.version,
      governanceEpoch: clearedRoot.governanceEpoch,
      commandDigest: context.commandDigest,
    })
    const dueAt = revalidated.value.nextAttemptAt
    if (!dueAt) throw new Error("Missing dependency revalidation due")
    const resumed = await harness.repository.claim(context, {
      ...fence(revalidated.value),
      rootVersion: clearedRoot.version,
      governanceEpoch: clearedRoot.governanceEpoch,
      workId: revalidated.value.workId,
      expectedWorkVersion: revalidated.value.version,
      expectedRootVersion: clearedRoot.version,
      principal: WORKER,
      attemptId: "10000000-0000-4000-8000-000000000021",
      leaseId: "10000000-0000-4000-8000-000000000022",
      now: dueAt,
    })
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) throw new Error(resumed.message)
    expect(resumed.value).toMatchObject({
      status: "LEASED",
      attemptCount: 2,
      activeLease: {
        rootVersionAtClaim: clearedRoot.version,
        governanceEpochAtClaim: clearedRoot.governanceEpoch,
      },
    })
  })

  it("uses one branded session for coherent root/work reads and exact claim CAS", async () => {
    const harness = durableHarness()
    const { context, session } = systemContext()
    const input = Object.freeze({
      ...enqueueInput("99999999-9999-4999-8999-999999999991"),
      providerCode: "test-fake-image-safety-v1",
    })
    const enqueued = await harness.repository.enqueue(context, input, ORIGIN)
    expect(enqueued.ok).toBe(true)
    if (!enqueued.ok) throw new Error("enqueue failed")
    expect(harness.insertOne.mock.calls[0]?.[1]).toEqual({ session })

    const claimed = await harness.repository.claim(
      context,
      durableClaimInput(enqueued.value)
    )
    expect(claimed.ok).toBe(true)
    if (!claimed.ok) throw new Error("claim failed")
    expect(claimed.value.activeLease).toMatchObject({
      attemptId: ATTEMPT_ID,
      leaseId: LEASE_ID,
      governanceEpochAtClaim: 1,
    })
    const [filter, , options] = harness.updateOne.mock.calls[0]!
    expect(filter).toMatchObject({
      _id: input.workId,
      schemaVersion: 1,
      version: 1,
      status: "PENDING",
      attemptCount: 0,
      activeLease: null,
      sourceManifestDigest: SOURCE_DIGEST,
      sourceObjectVersion: "v1",
      sourceSha256: SOURCE_SHA,
      policyDigest: POLICY_DIGEST,
      providerCode: input.providerCode,
    })
    expect(options).toEqual({ session })
    expect(harness.readGovernanceRoot).toHaveBeenCalledWith(context, UPLOAD_ID)
  })

  it("accepts epoch zero, rejects unallowlisted providers, and reports CAS loss", async () => {
    const harness = durableHarness(rootSnapshot({ governanceEpoch: 0 }))
    const { context } = systemContext()
    const base = enqueueInput("99999999-9999-4999-8999-999999999992")
    expect(
      await harness.repository.enqueue(
        context,
        {
          ...base,
          governanceEpochAtEnqueue: 0,
          providerCode: "invented-provider",
        },
        ORIGIN
      )
    ).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    const enqueued = await harness.repository.enqueue(
      context,
      {
        ...base,
        governanceEpochAtEnqueue: 0,
        providerCode: "test-fake-image-safety-v1",
      },
      ORIGIN
    )
    if (!enqueued.ok) throw new Error("enqueue failed")
    harness.loseNextCas()
    expect(
      await harness.repository.claim(context, {
        ...durableClaimInput(enqueued.value),
        governanceEpoch: 0,
      })
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(
      mapUploadGovernanceWorkDocumentToRecord(
        harness.documents.get(base.workId)!
      ).governanceEpochAtEnqueue
    ).toBe(0)
  })

  it("requires matchedCount one for result authority and keeps a CAS loser leased", async () => {
    const harness = durableHarness()
    const { context } = systemContext()
    const enqueued = await harness.repository.enqueue(
      context,
      {
        ...enqueueInput("99999999-9999-4999-8999-999999999995"),
        providerCode: "test-fake-image-safety-v1",
      },
      ORIGIN
    )
    if (!enqueued.ok) throw new Error("enqueue failed")
    const claimed = await harness.repository.claim(
      context,
      durableClaimInput(enqueued.value)
    )
    if (!claimed.ok) throw new Error("claim failed")
    const lease = claimed.value.activeLease!
    harness.loseNextCas()
    expect(
      await harness.repository.submitResult(
        context,
        safeResult(
          claimed.value,
          lease,
          new Date(lease.claimedAt.getTime() + 1)
        )
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    const resultFilter = harness.updateOne.mock.calls.at(-1)?.[0]
    expect(resultFilter).toMatchObject({
      _id: claimed.value.workId,
      workId: claimed.value.workId,
      uploadId: claimed.value.uploadId,
      version: claimed.value.version,
      status: "LEASED",
      stage: "IMAGE_SAFETY",
      providerCode: "test-fake-image-safety-v1",
      policyId: claimed.value.policyId,
      policyVersion: claimed.value.policyVersion,
      policyDigest: claimed.value.policyDigest,
      rootVersionAtEnqueue: 3,
      governanceEpochAtEnqueue: 1,
      sourceManifestDigest: SOURCE_DIGEST,
      sourceObjectVersion: "v1",
      sourceSha256: SOURCE_SHA,
      sourceSizeBytes: 1024,
      activeLease: {
        expectedWorkVersion: 1,
        claimedWorkVersion: 2,
        expectedRootVersion: 3,
        rootVersionAtClaim: 3,
        governanceEpochAtClaim: 1,
        workerPrincipalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
        leaseOwnerId: WORKER.leaseOwnerId,
        claimReceiptDigest: lease.claimReceiptDigest,
      },
      "activeLease.expiresAt": { $gt: new Date(lease.claimedAt.getTime() + 1) },
    })
    expect(
      mapUploadGovernanceWorkDocumentToRecord(
        harness.documents.get(claimed.value.workId)!
      ).status
    ).toBe("LEASED")
  })

  it("requires a distinct reclaimer and archives an expired claim exactly once", async () => {
    const harness = durableHarness()
    const claimant = systemContext()
    const enqueued = await harness.repository.enqueue(
      claimant.context,
      {
        ...enqueueInput("99999999-9999-4999-8999-999999999993"),
        providerCode: "test-fake-image-safety-v1",
      },
      ORIGIN
    )
    if (!enqueued.ok) throw new Error("enqueue failed")
    const claimed = await harness.repository.claim(
      claimant.context,
      durableClaimInput(enqueued.value)
    )
    if (!claimed.ok) throw new Error("claim failed")
    const lease = claimed.value.activeLease!
    const reclaimerPrincipal = Object.freeze({
      ...WORKER,
      leaseOwnerId: "worker-run-00000002",
    })
    const reclaimer = systemContext(reclaimerPrincipal)
    const reclaimed = await harness.repository.reclaimExpiredLease(
      reclaimer.context,
      {
        ...fence(claimed.value),
        workId: claimed.value.workId,
        expectedWorkVersion: claimed.value.version,
        leaseId: lease.leaseId,
        expiredLeaseOwnerId: WORKER.leaseOwnerId,
        claimReceiptDigest: lease.claimReceiptDigest,
        principal: reclaimerPrincipal,
        now: new Date(lease.expiresAt.getTime() + 1),
      }
    )
    expect(reclaimed.ok).toBe(true)
    if (!reclaimed.ok) throw new Error("reclaim failed")
    expect(reclaimed.value).toMatchObject({
      status: "RETRY_WAIT",
      attemptCount: 1,
      activeLease: null,
    })
    expect(reclaimed.value.attempts).toHaveLength(1)
    expect(reclaimed.value.attempts[0]?.claim.leaseOwnerId).toBe(
      WORKER.leaseOwnerId
    )
    expect(harness.updateOne.mock.calls.at(-1)?.[0]).toMatchObject({
      "activeLease.expiresAt": {
        $lte: new Date(lease.expiresAt.getTime() + 1),
      },
    })
    expect(
      await harness.repository.submitResult(
        claimant.context,
        safeResult(
          claimed.value,
          lease,
          new Date(lease.expiresAt.getTime() + 2)
        )
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(
      await harness.repository.reclaimExpiredLease(reclaimer.context, {
        ...fence(claimed.value),
        workId: claimed.value.workId,
        expectedWorkVersion: claimed.value.version,
        leaseId: lease.leaseId,
        expiredLeaseOwnerId: WORKER.leaseOwnerId,
        claimReceiptDigest: lease.claimReceiptDigest,
        principal: reclaimerPrincipal,
        now: new Date(lease.expiresAt.getTime() + 3),
      })
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    const retried = await harness.repository.claim(claimant.context, {
      ...durableClaimInput(reclaimed.value),
      attemptId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      leaseId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      now: new Date(reclaimed.value.nextAttemptAt!.getTime() + 1),
    })
    expect(retried.ok).toBe(true)
    if (!retried.ok) throw new Error("retry claim failed")
    expect(retried.value.activeLease).toMatchObject({
      attemptNumber: 2,
      rootVersionAtClaim: 3,
      governanceEpochAtClaim: 1,
    })
    expect(
      await harness.repository.submitResult(
        claimant.context,
        safeResult(
          claimed.value,
          lease,
          new Date(reclaimed.value.nextAttemptAt!.getTime() + 2)
        )
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
  })

  it("stages exact private slots and finalizes work in one matched CAS", async () => {
    const harness = durableHarness(
      rootSnapshot({
        state: "APPROVED",
        effectiveDecisionCount: 4,
        governanceSealStatus: "CURRENT",
        governanceSealSchemaVersion: 3,
        governanceSealDigest: "2".repeat(64),
      })
    )
    const { context } = systemContext()
    const enqueued = await harness.repository.enqueue(
      context,
      {
        ...enqueueInput("99999999-9999-4999-8999-999999999994"),
        stage: "DERIVATIVES",
        policyId: "service-media-derivatives-v1",
        providerCode: "test-fake-derivatives-v1",
      },
      ORIGIN
    )
    if (!enqueued.ok) throw new Error("enqueue failed")
    const claimed = await harness.repository.claim(
      context,
      durableClaimInput(enqueued.value)
    )
    if (!claimed.ok) throw new Error("claim failed")
    const lease = claimed.value.activeLease!
    let work = claimed.value
    harness.loseNextRootFence()
    expect(
      await harness.repository.stageDerivativeTarget(
        context,
        {
          ...fence(work),
          workId: work.workId,
          expectedWorkVersion: work.version,
          principal: WORKER,
          attemptId: lease.attemptId,
          leaseId: lease.leaseId,
          claimReceiptDigest: lease.claimReceiptDigest,
          now: new Date(lease.claimedAt.getTime() + 1),
        },
        targetManifest(SERVICE_MEDIA_EXACT_TARGET_SLOTS[0], 0)
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.writeFenceGovernanceRoot).toHaveBeenCalledOnce()
    harness.setRoot(
      rootSnapshot({
        state: "APPROVED",
        effectiveDecisionCount: 4,
        governanceSealStatus: "STALE",
        governanceSealSchemaVersion: 3,
        governanceSealDigest: "2".repeat(64),
      })
    )
    expect(
      await harness.repository.stageDerivativeTarget(
        context,
        {
          ...fence(work),
          workId: work.workId,
          expectedWorkVersion: work.version,
          principal: WORKER,
          attemptId: lease.attemptId,
          leaseId: lease.leaseId,
          claimReceiptDigest: lease.claimReceiptDigest,
          now: new Date(lease.claimedAt.getTime() + 1),
        },
        targetManifest(SERVICE_MEDIA_EXACT_TARGET_SLOTS[0], 0)
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    harness.setRoot(
      rootSnapshot({
        state: "APPROVED",
        effectiveDecisionCount: 4,
        governanceSealStatus: "CURRENT",
        governanceSealSchemaVersion: 3,
        governanceSealDigest: "2".repeat(64),
      })
    )
    expect(
      await harness.repository.stageDerivativeTarget(
        context,
        {
          ...fence(work),
          workId: work.workId,
          expectedWorkVersion: work.version,
          principal: WORKER,
          attemptId: lease.attemptId,
          leaseId: lease.leaseId,
          claimReceiptDigest: lease.claimReceiptDigest,
          now: new Date(lease.claimedAt.getTime() + 1),
        },
        targetManifest(SERVICE_MEDIA_EXACT_TARGET_SLOTS[1], 1)
      )
    ).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    for (const [index, slot] of SERVICE_MEDIA_EXACT_TARGET_SLOTS.entries()) {
      const staged = await harness.repository.stageDerivativeTarget(
        context,
        {
          ...fence(work),
          workId: work.workId,
          expectedWorkVersion: work.version,
          principal: WORKER,
          attemptId: lease.attemptId,
          leaseId: lease.leaseId,
          claimReceiptDigest: lease.claimReceiptDigest,
          now: new Date(lease.claimedAt.getTime() + index + 1),
        },
        targetManifest(slot, index)
      )
      if (!staged.ok) throw new Error(`stage ${slot.variant} failed`)
      work = staged.value
    }
    expect(work.stagedTargetDisposition).toBe("ACTIVE_PRIVATE")
    expect(work.stagedTargets.map((target) => target.variant)).toEqual([
      "THUMBNAIL",
      "PREVIEW",
      "PRIMARY",
    ])
    const finalized = await harness.repository.finalizeStagedTargetSet(
      context,
      {
        ...fence(work),
        workId: work.workId,
        expectedWorkVersion: work.version,
        principal: WORKER,
        attemptId: lease.attemptId,
        leaseId: lease.leaseId,
        claimReceiptDigest: lease.claimReceiptDigest,
        normalizedEvidenceDigest: "f".repeat(64),
        now: new Date(lease.claimedAt.getTime() + 10),
      }
    )
    expect(finalized.ok).toBe(true)
    if (!finalized.ok) throw new Error("finalize failed")
    expect(finalized.value).toMatchObject({
      status: "SUCCEEDED",
      stagedTargetDisposition: "COMMITTED",
      activeLease: null,
      version: work.version + 1,
    })
    expect(finalized.value.attempts).toHaveLength(1)
    expect(() =>
      mapUploadGovernanceWorkDocumentToRecord({
        ...mapUploadGovernanceWorkToDocument(finalized.value),
        stagedTargetDisposition: "ACTIVE_PRIVATE",
      })
    ).toThrow()
  })

  it("orphans a partial derivative target on terminal failure", async () => {
    const harness = durableHarness(
      rootSnapshot({
        state: "APPROVED",
        effectiveDecisionCount: 4,
        governanceSealStatus: "CURRENT",
        governanceSealSchemaVersion: 3,
        governanceSealDigest: "2".repeat(64),
      })
    )
    const { context } = systemContext()
    const enqueued = await harness.repository.enqueue(
      context,
      {
        ...enqueueInput("99999999-9999-4999-8999-999999999996"),
        stage: "DERIVATIVES",
        policyId: "service-media-derivatives-v1",
        providerCode: "test-fake-derivatives-v1",
      },
      ORIGIN
    )
    if (!enqueued.ok) throw new Error("enqueue failed")
    const claimed = await harness.repository.claim(
      context,
      durableClaimInput(enqueued.value)
    )
    if (!claimed.ok) throw new Error("claim failed")
    const lease = claimed.value.activeLease!
    const staged = await harness.repository.stageDerivativeTarget(
      context,
      {
        ...fence(claimed.value),
        workId: claimed.value.workId,
        expectedWorkVersion: claimed.value.version,
        principal: WORKER,
        attemptId: lease.attemptId,
        leaseId: lease.leaseId,
        claimReceiptDigest: lease.claimReceiptDigest,
        now: new Date(lease.claimedAt.getTime() + 1),
      },
      targetManifest(SERVICE_MEDIA_EXACT_TARGET_SLOTS[0], 0)
    )
    if (!staged.ok) throw new Error("stage failed")
    const failedAt = new Date(lease.claimedAt.getTime() + 2)
    const terminal = await harness.repository.submitResult(context, {
      ...fence(staged.value),
      workId: staged.value.workId,
      expectedWorkVersion: staged.value.version,
      principal: WORKER,
      attemptId: lease.attemptId,
      leaseId: lease.leaseId,
      claimReceiptDigest: lease.claimReceiptDigest,
      result: "TERMINAL_FAILURE",
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
      failureCode: "TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED",
      now: failedAt,
    })
    expect(terminal.ok).toBe(true)
    if (!terminal.ok) throw new Error("terminal result failed")
    expect(terminal.value).toMatchObject({
      status: "EXHAUSTED",
      stagedTargetDisposition: "ORPHAN_RECONCILIATION_REQUIRED",
      stagedTargetRetentionAnchorAt: failedAt,
    })
    expect(
      terminal.value.stagedTargetDeletionEligibleAt!.getTime() -
        failedAt.getTime()
    ).toBe(30 * 24 * 60 * 60_000)
    const terminalDocument = mapUploadGovernanceWorkToDocument(terminal.value)
    for (const status of [
      "POLICY_REJECTED",
      "EXHAUSTED",
      "CANCELLED",
    ] as const) {
      expect(() =>
        mapUploadGovernanceWorkDocumentToRecord({
          ...terminalDocument,
          status,
          stagedTargetDisposition: "ACTIVE_PRIVATE",
          stagedTargetRetentionAnchorAt: null,
          stagedTargetDeletionEligibleAt: null,
        })
      ).toThrow()
    }
  })

  it("keeps the compatibility factory explicitly in-memory", () => {
    expect(createInMemoryUploadGovernanceWorkRepository()).toBeInstanceOf(
      Object
    )
  })

  it("exposes a real coordinator-shaped Mongo transaction composition", () => {
    const composed = createServiceMediaGovernanceMongoPersistence({
      client: {} as never,
      db: {} as Db,
      authority: Object.freeze({
        mode: "TEST_FAKE" as const,
        policyDigests: Object.freeze({
          MALWARE_SCAN: "1".repeat(64),
          IMAGE_SAFETY: "2".repeat(64),
          CONTENT_MODERATION: "3".repeat(64),
        }),
      }),
      clock: Object.freeze({ now: () => new Date(ORIGIN.getTime()) }),
      ids: Object.freeze({
        uuid: () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      }),
    })

    expect(composed.transactions.kind).toBe("REQUIRED_SHORT_TRANSACTIONS")
    expect(typeof composed.transactions).toBe("function")
    expect(composed.repositories).toMatchObject({
      loadNext: expect.any(Function),
      claim: expect.any(Function),
      refreshClaim: expect.any(Function),
      commitStage: expect.any(Function),
      approve: expect.any(Function),
      stageTarget: expect.any(Function),
      finalize: expect.any(Function),
    })
    expect(composed.atomicRepositories).toMatchObject({
      reclaimMalware: expect.any(Function),
      reclaimWork: expect.any(Function),
    })
  })

  it("upgrades one eligible v6 root inside the coherent adapter read transaction", async () => {
    const upgraded = Object.freeze({
      schemaVersion: 7 as const,
      uploadId: UPLOAD_ID,
    })
    const readSystemUploadRoot = vi.fn(async () =>
      Object.freeze({ ok: true as const, value: { version: 11 } })
    )
    const upgradeServiceMediaRootToV7 = vi.fn(async () =>
      Object.freeze({ ok: true as const, value: upgraded })
    )
    const readSystemGovernanceDecisions = vi.fn(async () =>
      Object.freeze({ ok: true as const, value: Object.freeze([]) })
    )
    const listByUpload = vi.fn(async () =>
      Object.freeze({ ok: true as const, value: Object.freeze([]) })
    )
    const runner = (async (
      _context: unknown,
      run: (context: never) => Promise<{
        ok: boolean
        value?: unknown
      }>
    ) => {
      const result = await run({} as never)
      if (!result.ok) throw new Error("unexpected repository failure")
      return Object.freeze({ ok: true as const, value: result.value })
    }) as never
    const adapter = new ServiceMediaGovernanceMongoCoordinatorRepositories(
      {
        readSystemUploadRoot,
        upgradeServiceMediaRootToV7,
        readSystemGovernanceDecisions,
      } as never,
      { listByUpload } as never,
      {} as never,
      runner,
      {
        mode: "TEST_FAKE",
        policyDigests: {
          MALWARE_SCAN: "1".repeat(64),
          IMAGE_SAFETY: "2".repeat(64),
          CONTENT_MODERATION: "3".repeat(64),
        },
      },
      { now: () => new Date(ORIGIN) },
      { uuid: () => "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" },
      getApprovedUploadPurposePolicy("service_media")!,
      getApprovedUploadEvidenceRetentionPolicy("service_media")!
    )
    const expected = Object.freeze({
      uploadId: UPLOAD_ID,
    }) as ServiceMediaGovernanceSnapshot
    Object.defineProperty(adapter, "snapshot", {
      value: vi.fn(() => expected),
    })

    await expect(
      adapter.loadNext({ uploadId: UPLOAD_ID, systemWorker: WORKER })
    ).resolves.toBe(expected)
    expect(upgradeServiceMediaRootToV7).toHaveBeenCalledWith(
      expect.anything(),
      { uploadId: UPLOAD_ID, expectedRootVersion: 11 }
    )
    expect(listByUpload).toHaveBeenCalledAfter(upgradeServiceMediaRootToV7)
    expect(readSystemGovernanceDecisions).toHaveBeenCalledAfter(
      upgradeServiceMediaRootToV7
    )
  })

  it("fails closed before reading work when an ineligible v6 root cannot upgrade", async () => {
    const readSystemUploadRoot = vi.fn(async () =>
      Object.freeze({ ok: true as const, value: { version: 11 } })
    )
    const upgradeFailure = Object.freeze({
      ok: false as const,
      code: "VALIDATION_FAILED" as const,
      message: "The v6 root is not eligible for service-media governance",
    })
    const upgradeServiceMediaRootToV7 = vi.fn(async () => upgradeFailure)
    const readSystemGovernanceDecisions = vi.fn()
    const listByUpload = vi.fn()
    const runner = (async (
      _context: unknown,
      run: (context: never) => Promise<
        | { ok: true; value: unknown }
        | {
            ok: false
            code: "VALIDATION_FAILED"
            message: string
          }
      >
    ) => {
      const result = await run({} as never)
      return result.ok
        ? Object.freeze({ ok: true as const, value: result.value })
        : Object.freeze({
            ok: false as const,
            code: "BUSINESS_OPERATION_REJECTED" as const,
            mayHaveCommitted: false,
            retryBusinessCommand: false as const,
            failure: result,
          })
    }) as never
    const adapter = new ServiceMediaGovernanceMongoCoordinatorRepositories(
      {
        readSystemUploadRoot,
        upgradeServiceMediaRootToV7,
        readSystemGovernanceDecisions,
      } as never,
      { listByUpload } as never,
      {} as never,
      runner,
      {
        mode: "TEST_FAKE",
        policyDigests: {
          MALWARE_SCAN: "1".repeat(64),
          IMAGE_SAFETY: "2".repeat(64),
          CONTENT_MODERATION: "3".repeat(64),
        },
      },
      { now: () => new Date(ORIGIN) },
      { uuid: () => "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" },
      getApprovedUploadPurposePolicy("service_media")!,
      getApprovedUploadEvidenceRetentionPolicy("service_media")!
    )

    await expect(
      adapter.loadNext({ uploadId: UPLOAD_ID, systemWorker: WORKER })
    ).resolves.toBeNull()
    expect(upgradeServiceMediaRootToV7).toHaveBeenCalledWith(
      expect.anything(),
      { uploadId: UPLOAD_ID, expectedRootVersion: 11 }
    )
    expect(listByUpload).not.toHaveBeenCalled()
    expect(readSystemGovernanceDecisions).not.toHaveBeenCalled()
  })

  it("reclaims an expired active work lease atomically under a distinct worker", async () => {
    const memory = createUploadGovernanceWorkRepository()
    const claimedWork = enqueueAndClaim(
      memory,
      "99999999-9999-4999-8999-999999999969"
    )
    const lease = claimedWork.activeLease!
    const reclaimer = Object.freeze({
      ...WORKER,
      leaseOwnerId: "worker-run-00000002",
    })
    const source = Object.freeze({
      manifestDigest: SOURCE_DIGEST,
      objectVersion: "v1",
      sha256: SOURCE_SHA,
      sizeBytes: 1024,
      detectedMimeType: "image/png" as const,
    })
    const claim = Object.freeze({
      uploadId: UPLOAD_ID,
      stage: "IMAGE_SAFETY" as const,
      authorityMode: "TEST_FAKE" as const,
      attemptId: lease.attemptId,
      expectedRootVersion: lease.expectedRootVersion,
      rootVersion: lease.rootVersionAtClaim,
      workId: claimedWork.workId,
      expectedWorkVersion: lease.expectedWorkVersion,
      workVersion: lease.claimedWorkVersion,
      governanceEpoch: lease.governanceEpochAtClaim,
      attemptNumber: lease.attemptNumber,
      claimReceiptDigest: lease.claimReceiptDigest,
      leaseId: lease.leaseId,
      workerPrincipalCode: lease.workerPrincipalCode,
      leaseOwnerId: lease.leaseOwnerId,
      claimedAt: lease.claimedAt,
      leaseExpiresAt: lease.expiresAt,
      source,
      policyId: lease.policyId,
      policyVersion: lease.policyVersion,
      policyDigest: lease.policyDigest,
      providerCode: lease.providerCode,
    })
    const snapshot: ServiceMediaGovernanceSnapshot = Object.freeze({
      uploadId: UPLOAD_ID,
      purpose: "service_media",
      stage: "IMAGE_SAFETY",
      rootVersion: 3,
      governanceEpoch: 1,
      rootState: "MODERATION_PENDING",
      workId: claimedWork.workId,
      workVersion: claimedWork.version,
      targetSetDigest: "0".repeat(64),
      claim,
      source,
      policyId: claimedWork.policyId,
      policyVersion: claimedWork.policyVersion,
      policyDigest: claimedWork.policyDigest,
      providerCode: claimedWork.providerCode,
      authorityMode: "TEST_FAKE",
      fourSafeCurrent: false,
      governanceSealSchemaVersion: null,
      inspectionFingerprintDigest: null,
      stagedTargets: Object.freeze([]),
      deletionState: "active",
      deletedAt: null,
      expiredAt: null,
      holdEpoch: 0,
      activeHoldCount: 0,
      activeHoldSetDigest: "0".repeat(64),
    })
    const loaded = Object.freeze({
      root: Object.freeze({
        uploadId: UPLOAD_ID,
        ownerUserId: "88888888-8888-4888-8888-888888888888",
        version: 3,
        governanceEpoch: 1,
      }),
      decisions: Object.freeze([]),
      works: Object.freeze([claimedWork]),
    })
    const reclaimWork = vi.fn<
      (
        context: unknown,
        input: unknown
      ) => Promise<Readonly<{ ok: true; value: UploadGovernanceWorkRecordV1 }>>
    >(async () => Object.freeze({ ok: true as const, value: claimedWork }))
    const adapter = new ServiceMediaGovernanceMongoCoordinatorRepositories(
      {} as never,
      {} as never,
      { reclaimWork } as never,
      {} as never,
      {
        mode: "TEST_FAKE",
        policyDigests: {
          MALWARE_SCAN: "1".repeat(64),
          IMAGE_SAFETY: "2".repeat(64),
          CONTENT_MODERATION: "3".repeat(64),
        },
      },
      { now: () => new Date(ORIGIN) },
      { uuid: () => "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" },
      getApprovedUploadPurposePolicy("service_media")!,
      getApprovedUploadEvidenceRetentionPolicy("service_media")!
    )
    Object.defineProperty(adapter, "readState", {
      value: vi.fn(async () => loaded),
    })
    Object.defineProperty(adapter, "snapshot", {
      value: vi.fn(() => snapshot),
    })
    const call = (claimedAt: Date) =>
      adapter.claim({
        snapshot,
        systemWorker: reclaimer,
        attemptId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        leaseId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        claimedAt,
        leaseExpiresAt: new Date(claimedAt.getTime() + 300_000),
      })

    await expect(
      call(new Date(lease.expiresAt.getTime() - 1))
    ).resolves.toEqual({ kind: "STALE", reason: "CLAIM_RECEIPT_MISMATCH" })
    expect(reclaimWork).not.toHaveBeenCalled()
    await expect(
      call(new Date(lease.expiresAt.getTime() + 1))
    ).resolves.toEqual({ kind: "STALE", reason: "LEASE_EXPIRED" })
    expect(reclaimWork).toHaveBeenCalledOnce()
    expect(reclaimWork.mock.calls[0]?.[1]).toMatchObject({
      command: {
        workId: claimedWork.workId,
        expectedWorkVersion: claimedWork.version,
        expiredLeaseOwnerId: WORKER.leaseOwnerId,
        principal: reclaimer,
        claimReceiptDigest: lease.claimReceiptDigest,
      },
      audit: {
        actionCode: "upload.governance_work.lease_reclaimed",
        failureCode: "LEASE_EXPIRED",
      },
    })
  })
})

function claimedDerivativeWork(
  workId = "99999999-9999-4999-8999-999999999961"
) {
  const repository = createUploadGovernanceWorkRepository()
  const enqueued = repository.enqueue(
    WORKER,
    {
      ...enqueueInput(workId),
      stage: "DERIVATIVES",
      policyId: "service-media-derivatives-v1",
      providerCode: "test-fake-derivatives-v1",
    },
    ORIGIN
  )
  if (!enqueued.ok) throw new Error("derivative enqueue failed")
  const claimed = repository.claim({
    ...fence(enqueued.value),
    workId,
    expectedWorkVersion: enqueued.value.version,
    expectedRootVersion: 3,
    principal: WORKER,
    attemptId: ATTEMPT_ID,
    leaseId: LEASE_ID,
    now: new Date(ORIGIN.getTime() + 120_000),
  })
  if (!claimed.ok) throw new Error("derivative claim failed")
  return Object.freeze({ repository, claimed: claimed.value })
}

function rootInvalidationHarness(initial: UploadGovernanceWorkRecordV1) {
  let document = mapUploadGovernanceWorkToDocument(initial)
  let concurrentReplacement: UploadGovernanceWorkDocumentV1 | null = null
  const auditDocuments: UploadGovernanceWorkAuditEventDocumentV1[] = []
  const find = vi.fn((filter: Readonly<Record<string, unknown>>) => ({
    sort: vi.fn(() => ({
      toArray: vi.fn(async () => {
        if (filter.status === "BLOCKED") {
          return document.status === "BLOCKED" ? [document] : []
        }
        return [
          "SUCCEEDED",
          "POLICY_REJECTED",
          "EXHAUSTED",
          "CANCELLED",
        ].includes(document.status)
          ? []
          : [document]
      }),
    })),
  }))
  const findOne = vi.fn(async () => document)
  const updateOne = vi.fn(
    async (
      filter: Readonly<Record<string, unknown>>,
      update: Readonly<{ $set?: Record<string, unknown> }>
    ) => {
      if (concurrentReplacement !== null) {
        document = concurrentReplacement
        concurrentReplacement = null
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
      }
      if (
        filter._id !== document._id ||
        filter.version !== document.version ||
        filter.status !== document.status
      ) {
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0 }
      }
      document = Object.freeze({
        ...document,
        ...(update.$set ?? {}),
      }) as UploadGovernanceWorkDocumentV1
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 }
    }
  )
  const insertAudit = vi.fn(
    async (audit: UploadGovernanceWorkAuditEventDocumentV1) => {
      auditDocuments.push(audit)
      return { acknowledged: true, insertedId: audit._id }
    }
  )
  const findAudits = vi.fn((filter: Readonly<Record<string, unknown>>) => ({
    sort: vi.fn(() => ({
      toArray: vi.fn(async () =>
        auditDocuments.filter((audit) =>
          Object.entries(filter).every(([key, expected]) => {
            const actual = audit[key as keyof typeof audit]
            if (
              expected !== null &&
              typeof expected === "object" &&
              "$lte" in expected
            ) {
              return (
                typeof actual === "number" &&
                actual <= Number((expected as { $lte: number }).$lte)
              )
            }
            return actual === expected
          })
        )
      ),
    })),
  }))
  const db = {
    collection: vi.fn((name: string) =>
      name === "upload_governance_work"
        ? { find, findOne, updateOne }
        : { find: findAudits, insertOne: insertAudit }
    ),
  } as unknown as Db
  return Object.freeze({
    db,
    auditDocuments,
    find,
    findOne,
    updateOne,
    insertAudit,
    findAudits,
    current: () => mapUploadGovernanceWorkDocumentToRecord(document),
    stageConcurrently: (work: UploadGovernanceWorkRecordV1) => {
      concurrentReplacement = mapUploadGovernanceWorkToDocument(work)
    },
  })
}

function derivativeRootSnapshot(): UploadGovernanceWorkRootSnapshot {
  return rootSnapshot({
    state: "APPROVED",
    effectiveDecisionCount: 4,
    governanceSealStatus: "CURRENT",
    governanceSealSchemaVersion: 3,
    governanceSealDigest: "2".repeat(64),
  })
}

describe("v7 stale-causing root invalidation", () => {
  it("conflicts with a concurrent per-slot stage before the root CAS", async () => {
    const seeded = claimedDerivativeWork()
    const lease = seeded.claimed.activeLease!
    const staged = seeded.repository.stageDerivativeTarget(
      {
        ...fence(seeded.claimed),
        workId: seeded.claimed.workId,
        expectedWorkVersion: seeded.claimed.version,
        principal: WORKER,
        attemptId: lease.attemptId,
        leaseId: lease.leaseId,
        claimReceiptDigest: lease.claimReceiptDigest,
        now: new Date(lease.claimedAt.getTime() + 1),
      },
      targetManifest(SERVICE_MEDIA_EXACT_TARGET_SLOTS[0], 0)
    )
    if (!staged.ok) throw new Error("concurrent stage failed")
    const harness = rootInvalidationHarness(seeded.claimed)
    harness.stageConcurrently(staged.value)

    await expect(
      cancelGovernanceWorkForRootInvalidation(
        rootInvalidationContext(),
        harness.db,
        {
          uploadId: UPLOAD_ID,
          ownerUserId: OWNER_USER_ID,
          rootVersion: 3,
          governanceEpoch: 1,
          commandDigest: "9".repeat(64),
          failureCode: "BLOCKING_HOLD_APPLIED",
          evidence: getApprovedUploadEvidenceRetentionPolicy("service_media")!,
          occurredAt: new Date(lease.claimedAt.getTime() + 2),
        }
      )
    ).resolves.toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.current()).toMatchObject({
      status: "LEASED",
      version: staged.value.version,
      stagedTargetDisposition: "ACTIVE_PRIVATE",
    })
    expect(harness.auditDocuments).toHaveLength(0)
  })

  it("blocks recoverable held work, retains private targets, and binds the final-clear pair", async () => {
    const seeded = claimedDerivativeWork("99999999-9999-4999-8999-999999999965")
    const lease = seeded.claimed.activeLease!
    const staged = seeded.repository.stageDerivativeTarget(
      {
        ...fence(seeded.claimed),
        workId: seeded.claimed.workId,
        expectedWorkVersion: seeded.claimed.version,
        principal: WORKER,
        attemptId: lease.attemptId,
        leaseId: lease.leaseId,
        claimReceiptDigest: lease.claimReceiptDigest,
        now: new Date(lease.claimedAt.getTime() + 1),
      },
      targetManifest(SERVICE_MEDIA_EXACT_TARGET_SLOTS[0], 0)
    )
    if (!staged.ok) throw new Error("partial stage failed")
    const harness = rootInvalidationHarness(staged.value)
    const heldAt = new Date(lease.claimedAt.getTime() + 2)
    const evidence = getApprovedUploadEvidenceRetentionPolicy("service_media")!

    const invalidated = await cancelGovernanceWorkForRootInvalidation(
      rootInvalidationContext(),
      harness.db,
      {
        uploadId: UPLOAD_ID,
        ownerUserId: OWNER_USER_ID,
        rootVersion: 3,
        governanceEpoch: 1,
        commandDigest: "9".repeat(64),
        failureCode: "BLOCKING_HOLD_APPLIED",
        evidence,
        occurredAt: heldAt,
      }
    )
    expect(invalidated.ok).toBe(true)
    const blocked = harness.current()
    expect(blocked).toMatchObject({
      status: "BLOCKED",
      activeLease: null,
      nextAttemptAt: null,
      version: staged.value.version + 1,
      stagedTargetDisposition: "ACTIVE_PRIVATE",
    })
    expect(blocked.stagedTargets).toEqual(staged.value.stagedTargets)
    expect(blocked.attempts.at(-1)).toMatchObject({
      claim: lease,
      result: "TERMINAL_FAILURE",
      failureClass: "DEPENDENCY_UNAVAILABLE",
      failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
      failureCode: "BLOCKING_HOLD_APPLIED",
      normalizedEvidenceDigest: null,
    })
    expect(harness.auditDocuments).toHaveLength(1)
    expect(harness.auditDocuments[0]).toMatchObject({
      actionCode: "upload.governance_work.blocked",
      beforeStatus: "LEASED",
      afterStatus: "BLOCKED",
    })

    const heldRoot = Object.freeze({
      ...derivativeRootSnapshot(),
      version: 4,
      holdEpoch: 1,
      activeHoldCount: 1,
      activeHoldSetDigest: "3".repeat(64),
    })
    const { context } = systemContext()
    const heldRepository = createDurableUploadGovernanceWorkRepository({
      db: harness.db,
      rootParticipant: {
        readGovernanceRoot: vi.fn(async () => ({
          ok: true as const,
          value: heldRoot,
        })),
        writeFenceGovernanceRoot: vi.fn(async () => ({
          ok: true as const,
          value: undefined,
        })),
      },
    })
    await expect(
      heldRepository.claim(context, {
        ...fence(blocked),
        rootVersion: heldRoot.version,
        governanceEpoch: heldRoot.governanceEpoch,
        workId: blocked.workId,
        expectedWorkVersion: blocked.version,
        expectedRootVersion: heldRoot.version,
        principal: WORKER,
        attemptId: "10000000-0000-4000-8000-000000000011",
        leaseId: "10000000-0000-4000-8000-000000000012",
        now: heldAt,
      })
    ).resolves.toMatchObject({ ok: false, code: "VERSION_CONFLICT" })

    const clearedAt = new Date(heldAt.getTime() + 1)
    const revalidated = await revalidateGovernanceWorkAfterFinalHoldClear(
      rootInvalidationContext(),
      harness.db,
      {
        uploadId: UPLOAD_ID,
        ownerUserId: OWNER_USER_ID,
        rootState: "APPROVED",
        rootVersion: 5,
        governanceEpoch: 1,
        sourceManifestDigest: blocked.sourceManifestDigest,
        sourceObjectVersion: blocked.sourceObjectVersion,
        sourceSha256: blocked.sourceSha256,
        sourceSizeBytes: blocked.sourceSizeBytes,
        commandDigest: "8".repeat(64),
        evidence,
        occurredAt: clearedAt,
      }
    )
    expect(revalidated.ok).toBe(true)
    const retryable = harness.current()
    expect(retryable).toMatchObject({
      status: "RETRY_WAIT",
      activeLease: null,
      version: blocked.version + 1,
      stagedTargetDisposition: "ACTIVE_PRIVATE",
    })
    expect(retryable.nextAttemptAt).not.toBeNull()
    expect(harness.auditDocuments).toHaveLength(2)
    expect(harness.auditDocuments[1]).toMatchObject({
      actionCode: "upload.governance_work.operator_revalidated",
      beforeStatus: "BLOCKED",
      afterStatus: "RETRY_WAIT",
      rootVersion: 5,
      governanceEpoch: 1,
    })

    const clearedRoot = Object.freeze({
      ...derivativeRootSnapshot(),
      version: 5,
      holdEpoch: 2,
      activeHoldCount: 0,
      activeHoldSetDigest: "0".repeat(64),
    })
    const resumedRepository = createDurableUploadGovernanceWorkRepository({
      db: harness.db,
      rootParticipant: {
        readGovernanceRoot: vi.fn(async () => ({
          ok: true as const,
          value: clearedRoot,
        })),
        writeFenceGovernanceRoot: vi.fn(async () => ({
          ok: true as const,
          value: undefined,
        })),
      },
    })
    const resumed = await resumedRepository.claim(context, {
      ...fence(retryable),
      rootVersion: clearedRoot.version,
      governanceEpoch: clearedRoot.governanceEpoch,
      workId: retryable.workId,
      expectedWorkVersion: retryable.version,
      expectedRootVersion: clearedRoot.version,
      principal: WORKER,
      attemptId: "10000000-0000-4000-8000-000000000013",
      leaseId: "10000000-0000-4000-8000-000000000014",
      now: new Date(retryable.nextAttemptAt!.getTime() + 1),
    })
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) throw new Error(resumed.message)
    expect(resumed.value).toMatchObject({
      status: "LEASED",
      attemptCount: 2,
      stagedTargetDisposition: "ACTIVE_PRIVATE",
      activeLease: {
        rootVersionAtClaim: 5,
        governanceEpochAtClaim: 1,
      },
    })
  })

  it("rolls work and its cancellation audit back when the later root CAS fails", async () => {
    const seeded = claimedDerivativeWork("99999999-9999-4999-8999-999999999964")
    const harness = createUploadTestHarness()
    const beforeDocument = mapUploadGovernanceWorkToDocument(seeded.claimed)
    await harness.db
      .collection<UploadGovernanceWorkDocumentV1>("upload_governance_work")
      .insertOne(beforeDocument)
    harness.failNext("uploads", "findOneAndUpdate")

    const outcome = await runRequiredTransaction(
      harness.client,
      uploadTestContext(),
      async (context) => {
        const invalidated = await cancelGovernanceWorkForRootInvalidation(
          context,
          harness.db,
          {
            uploadId: UPLOAD_ID,
            ownerUserId: OWNER_USER_ID,
            rootVersion: 3,
            governanceEpoch: 1,
            commandDigest: "9".repeat(64),
            failureCode: "ROOT_REJECTED",
            evidence:
              getApprovedUploadEvidenceRetentionPolicy("service_media")!,
            occurredAt: new Date(
              seeded.claimed.activeLease!.claimedAt.getTime() + 1
            ),
          }
        )
        if (!invalidated.ok) return invalidated
        await harness.db
          .collection("uploads")
          .findOneAndUpdate(
            { _id: UPLOAD_ID, version: 3 } as never,
            { $set: { version: 4 } },
            { session: context.session }
          )
        return { ok: true as const, value: true }
      }
    )

    expect(outcome).toMatchObject({ ok: false, mayHaveCommitted: false })
    expect(harness.documents("upload_governance_work")).toEqual([
      beforeDocument,
    ])
    expect(harness.documents("audit_events")).toEqual([])
  })

  it("cancels the active claim and orphans partial private targets", async () => {
    const seeded = claimedDerivativeWork("99999999-9999-4999-8999-999999999962")
    const lease = seeded.claimed.activeLease!
    const staged = seeded.repository.stageDerivativeTarget(
      {
        ...fence(seeded.claimed),
        workId: seeded.claimed.workId,
        expectedWorkVersion: seeded.claimed.version,
        principal: WORKER,
        attemptId: lease.attemptId,
        leaseId: lease.leaseId,
        claimReceiptDigest: lease.claimReceiptDigest,
        now: new Date(lease.claimedAt.getTime() + 1),
      },
      targetManifest(SERVICE_MEDIA_EXACT_TARGET_SLOTS[0], 0)
    )
    if (!staged.ok) throw new Error("partial stage failed")
    const harness = rootInvalidationHarness(staged.value)
    const invalidatedAt = new Date(lease.claimedAt.getTime() + 2)

    await expect(
      cancelGovernanceWorkForRootInvalidation(
        rootInvalidationContext(),
        harness.db,
        {
          uploadId: UPLOAD_ID,
          ownerUserId: OWNER_USER_ID,
          rootVersion: 3,
          governanceEpoch: 1,
          commandDigest: "9".repeat(64),
          failureCode: "SOURCE_GENERATION_CHANGED",
          evidence: getApprovedUploadEvidenceRetentionPolicy("service_media")!,
          occurredAt: invalidatedAt,
        }
      )
    ).resolves.toMatchObject({ ok: true })
    const cancelled = harness.current()
    expect(cancelled).toMatchObject({
      status: "CANCELLED",
      activeLease: null,
      nextAttemptAt: null,
      version: staged.value.version + 1,
      stagedTargetDisposition: "ORPHAN_RECONCILIATION_REQUIRED",
      stagedTargetRetentionAnchorAt: invalidatedAt,
    })
    expect(cancelled.attempts).toHaveLength(1)
    expect(cancelled.attempts[0]).toMatchObject({
      claim: lease,
      result: "TERMINAL_FAILURE",
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
      failureCode: "SOURCE_GENERATION_CHANGED",
      normalizedEvidenceDigest: null,
    })
    expect(
      cancelled.stagedTargetDeletionEligibleAt!.getTime() -
        invalidatedAt.getTime()
    ).toBe(30 * 24 * 60 * 60_000)
    expect(harness.auditDocuments).toHaveLength(1)
    expect(harness.auditDocuments[0]).toMatchObject({
      actionCode: "upload.governance_work.cancelled",
      beforeStatus: "LEASED",
      afterStatus: "CANCELLED",
      beforeWorkVersion: staged.value.version,
      afterWorkVersion: staged.value.version + 1,
      rootVersion: 3,
      governanceEpoch: 1,
      attemptNumber: lease.attemptNumber,
      claimReceiptDigest: lease.claimReceiptDigest,
      failureCode: "SOURCE_GENERATION_CHANGED",
      targetManifestDigest: null,
    })
  })

  it("discards a late result without consuming a newer slot", async () => {
    const seeded = claimedDerivativeWork("99999999-9999-4999-8999-999999999963")
    const lease = seeded.claimed.activeLease!
    const harness = rootInvalidationHarness(seeded.claimed)
    const invalidatedAt = new Date(lease.claimedAt.getTime() + 1)
    const invalidated = await cancelGovernanceWorkForRootInvalidation(
      rootInvalidationContext(),
      harness.db,
      {
        uploadId: UPLOAD_ID,
        ownerUserId: OWNER_USER_ID,
        rootVersion: 3,
        governanceEpoch: 1,
        commandDigest: "9".repeat(64),
        failureCode: "ROOT_REJECTED",
        evidence: getApprovedUploadEvidenceRetentionPolicy("service_media")!,
        occurredAt: invalidatedAt,
      }
    )
    expect(invalidated.ok).toBe(true)
    const versionAfterCancellation = harness.current().version
    const durable = createDurableUploadGovernanceWorkRepository({
      db: harness.db,
      rootParticipant: {
        readGovernanceRoot: vi.fn(async () => ({
          ok: true as const,
          value: derivativeRootSnapshot(),
        })),
        writeFenceGovernanceRoot: vi.fn(async () => ({
          ok: true as const,
          value: undefined,
        })),
      },
    })
    const { context } = systemContext()

    await expect(
      durable.submitResult(
        context,
        safeResult(seeded.claimed, lease, new Date(invalidatedAt.getTime() + 1))
      )
    ).resolves.toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.current()).toMatchObject({
      status: "CANCELLED",
      version: versionAfterCancellation,
      attemptCount: 1,
    })
    expect(harness.current().attempts).toHaveLength(1)
    expect(harness.auditDocuments).toHaveLength(1)
  })
})
