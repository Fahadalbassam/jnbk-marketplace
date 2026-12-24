import { beforeEach, describe, expect, it, vi } from "vitest"
import type { ClientSession } from "mongodb"
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3"

const runtimeBoundary = vi.hoisted(() => ({
  now: vi.fn<() => Date>(),
  fenceRuntime: vi.fn(),
  resolveRuntime: vi.fn(),
  resolveSource: vi.fn(),
  resolveScan: vi.fn(),
  resolveDecision: vi.fn(),
  resolveFinalization: vi.fn(),
}))

vi.mock("@/lib/uploads/runtime-boundary", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/uploads/runtime-boundary")>()
  return {
    ...actual,
    uploadServerNow: runtimeBoundary.now,
    fenceUploadRuntimeAuthority: runtimeBoundary.fenceRuntime,
    resolveUploadRuntime: runtimeBoundary.resolveRuntime,
    resolveVerifiedUploadSource: runtimeBoundary.resolveSource,
    resolveUploadScanDirective: runtimeBoundary.resolveScan,
    resolveUploadDecisionDirective: runtimeBoundary.resolveDecision,
    resolveUploadFinalization: runtimeBoundary.resolveFinalization,
  }
})

import {
  runRequiredSystemWorkerTransaction,
  type RequiredTransactionOutcome,
  type RequiredSystemWorkerTransactionRunner,
} from "@/lib/db/run-with-transaction"
import {
  mapUploadDocumentToRecord,
  mapUploadRecordToDocument,
} from "@/lib/db/repositories/upload-document"
import {
  bindTransactionalSystemWorkerRepositoryContext,
  createRepositoryTransactionAttemptIdentity,
  createSystemWorkerRepositoryContext,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import {
  createUploadRepository,
  ServiceMediaGovernanceMongoCoordinatorRepositories,
  ServiceMediaGovernanceMongoRepositories,
  type AtomicServiceMediaFinalizationCommand,
  type AtomicServiceMediaMalwareResultCommand,
  type AtomicServiceMediaGovernanceWorkResultCommand,
} from "@/lib/db/repositories/upload.repository"
import { createInMemoryUploadGovernanceWorkRepository } from "@/lib/db/repositories/upload-governance-work.repository"
import {
  createUploadCoordinator,
  type UploadCoordinator,
} from "@/lib/uploads/coordinator"
import type {
  ServiceMediaGovernanceClaimAuthority,
  ServiceMediaGovernanceRepositories,
  ServiceMediaStageFailure,
} from "@/lib/uploads/service-media-governance-coordinator"
import type {
  UploadDecisionCandidate,
  UploadObjectManifest,
  UploadRecordV7,
  UploadTargetSet,
} from "@/lib/uploads/contracts"
import {
  digestDecisionSet,
  digestGovernanceSeal,
  digestTargetSet,
  digestUploadMalwareClaimReceipt,
  EMPTY_UPLOAD_DECISION_SET_DIGEST,
} from "@/lib/uploads/canonical"
import type { UploadResult } from "@/lib/uploads/errors"
import {
  computeServiceMediaVariantTransformAuthority,
  digestNormalizedGovernanceEvidence,
  digestGovernanceClaimReceipt,
  digestImmutableObjectProof,
  digestServiceMediaTargetManifestV2,
  digestServiceMediaTargetSetV2,
  digestVariantTransformAuthority,
  isServiceMediaStageFailureForPersistence,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  type UploadTargetObjectManifestV2,
} from "@/lib/uploads/governance-work"
import {
  buildServiceMediaProductionTargetManifestV2,
  createUploadObjectManifest,
  createUploadTargetObjectManifest,
  createUploadTargetSet,
} from "@/lib/uploads/manifest"
import {
  getApprovedUploadPurposePolicy,
  SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
  serviceMediaTransformParametersDigest,
} from "@/lib/uploads/policy"
import { getApprovedUploadEvidenceRetentionPolicy } from "@/lib/uploads/retention"
import {
  createServiceMediaR2DerivativeStore,
  isLocallyAuthorizedR2DerivativeTargetV1,
  type AuthorizedR2DerivativeTargetV1,
  type CanonicalR2DerivativeSourceV1,
  type ExactR2DerivativeSlot,
  type S3ClientLike,
} from "@/lib/uploads/storage/r2-service-media"
import {
  createUploadRuntimeAuthority,
  createUploadTestHarness,
  TEST_PARENT_ID,
  uploadTestContext,
} from "@/tests/unit/db/upload-test-harness"

const NOW = new Date("2026-08-24T14:00:00.000Z")
const BINDING_OPERATION_ID = "44444444-4444-4444-8444-444444444444"
const FINALIZATION_OPERATION_ID = "55555555-5555-4555-8555-555555555555"
const SOURCE_MANIFEST_ID = "66666666-6666-4666-8666-666666666666"
const TARGET_MANIFEST_ID = "77777777-7777-4777-8777-777777777777"
const SOURCE_DIGEST = "a".repeat(64)
const TARGET_DIGEST = "b".repeat(64)
const ATOMIC_UPLOAD_ID = "90000000-0000-4000-8000-000000000001"
const ATOMIC_WORK_ID = "90000000-0000-4000-8000-000000000002"
const ATOMIC_SOURCE_EVENT_DIGEST = "c".repeat(64)
const ATOMIC_COMMAND_DIGEST = "d".repeat(64)
const ATOMIC_SOURCE_SHA = "9".repeat(64)
const ATOMIC_R2_HMAC_SECRET = Buffer.alloc(32, 7).toString("base64url")

function uploadValue<T>(result: UploadResult<T>): T {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.code)
  return result.value
}

function transactionValue<T>(result: RequiredTransactionOutcome<T>): T {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.code)
  return result.value
}

function sourceManifest(): UploadObjectManifest {
  return uploadValue(
    createUploadObjectManifest({
      manifestId: SOURCE_MANIFEST_ID,
      storageProvider: "TEST_FAKE",
      objectKey: "quarantine/idempotent-avatar.png",
      objectVersion: "v1",
      checksumDigest: SOURCE_DIGEST,
      actualSizeBytes: 128,
      detectedMimeType: "image/png",
      bindingPolicyId: "test-binding",
      bindingPolicyVersion: "v1",
      boundAt: NOW,
    })
  )
}

function finalizedTargetSet(source = sourceManifest()): UploadTargetSet {
  const target = uploadValue(
    createUploadTargetObjectManifest({
      manifestId: TARGET_MANIFEST_ID,
      role: "PRIVATE_FINAL",
      variant: "PRIMARY",
      storageProvider: "TEST_FAKE",
      bucketCode: "private_finalized",
      objectKey: "private/idempotent-avatar.png",
      objectVersion: "v1",
      checksumDigest: TARGET_DIGEST,
      actualSizeBytes: 120,
      detectedMimeType: "image/png",
      sourceManifestDigest: source.manifestDigest,
      relationshipType: "IDENTITY_PRIVATE",
      transformPolicyId: "identity-copy",
      transformPolicyVersion: "v1",
      transformParametersDigest: null,
      bindingPolicyId: "test-finalization",
      bindingPolicyVersion: "v1",
      boundAt: NOW,
    })
  )
  return uploadValue(
    createUploadTargetSet(
      source,
      [target],
      createUploadRuntimeAuthority().purposePolicy
    )
  )
}

function intentCommand(
  overrides: Readonly<Partial<ReturnType<typeof baseIntentCommand>>> = {}
) {
  return Object.freeze({ ...baseIntentCommand(), ...overrides })
}

function baseIntentCommand() {
  return {
    idempotencyKey: "intent-idempotency-001",
    purpose: "avatar" as const,
    parentType: "account_profile" as const,
    parentId: TEST_PARENT_ID,
    filename: "avatar.png",
    declaredMimeType: "image/png",
    declaredSizeBytes: 128,
    declaredSha256: SOURCE_DIGEST,
  }
}

function safeDecision(
  uploadId: string,
  attemptId: string,
  leaseId: string,
  overrides: Partial<UploadDecisionCandidate> = {}
): UploadDecisionCandidate {
  return Object.freeze({
    uploadId,
    expectedUploadVersion: 5,
    decisionType: "MALWARE_SCAN" as const,
    result: "SAFE" as const,
    reasonCode: "SCAN_SAFE",
    providerEventDigest: TARGET_DIGEST,
    attemptId,
    leaseId,
    idempotencyKey: "decision-idempotency-001",
    ...overrides,
  })
}

async function reachScanning(
  coordinator: UploadCoordinator,
  command = intentCommand()
): Promise<{ uploadId: string; attemptId: string; leaseId: string }> {
  const uploadId = transactionValue(
    await coordinator.createUploadIntent(uploadTestContext(), command)
  ).uploadId
  transactionValue(
    await coordinator.bindUploadSourceObject(uploadTestContext(), {
      uploadId,
      expectedUploadVersion: 1,
      bindingOperationId: BINDING_OPERATION_ID,
    })
  )
  transactionValue(
    await coordinator.quarantineUpload(uploadTestContext(), {
      uploadId,
      expectedUploadVersion: 2,
    })
  )
  transactionValue(
    await coordinator.queueUploadScan(uploadTestContext(), {
      uploadId,
      expectedUploadVersion: 3,
    })
  )
  return transactionValue(
    await coordinator.startUploadScan(uploadTestContext(), {
      uploadId,
      expectedUploadVersion: 4,
    })
  )
}

function atomicSystemContext() {
  return createSystemWorkerRepositoryContext({
    requestId: "req-atomic-idempotency",
    correlationId: "corr-atomic-idempotency",
    commandDigest: ATOMIC_COMMAND_DIGEST,
    systemWorker: Object.freeze({
      principalType: "SYSTEM_WORKER" as const,
      principalCode: "service-media-governance-worker-v1" as const,
      leaseOwnerId: "worker-atomic-idempotency",
    }),
  })
}

function unknownCommitThenReconcileRunner() {
  let calls = 0
  const runner: RequiredSystemWorkerTransactionRunner = async <T>(
    context: Parameters<RequiredSystemWorkerTransactionRunner>[0],
    run: Parameters<RequiredSystemWorkerTransactionRunner>[1]
  ) => {
    calls += 1
    const session = {
      inTransaction: () => true,
    } as unknown as ClientSession
    const transaction = bindTransactionalSystemWorkerRepositoryContext(
      context,
      session,
      createRepositoryTransactionAttemptIdentity()
    )
    const result = await run(transaction)
    if (!result.ok) {
      return Object.freeze({
        ok: false as const,
        code: "BUSINESS_OPERATION_REJECTED" as const,
        mayHaveCommitted: false,
        retryBusinessCommand: false as const,
        failure: result,
      })
    }
    return calls === 1
      ? Object.freeze({
          ok: false as const,
          code: "UNKNOWN_COMMIT_RESULT" as const,
          mayHaveCommitted: true,
          retryBusinessCommand: false as const,
        })
      : Object.freeze({ ok: true as const, value: result.value as T })
  }
  return Object.freeze({ runner, calls: () => calls })
}

const successfulAtomicRunner: RequiredSystemWorkerTransactionRunner = async <T>(
  context: Parameters<RequiredSystemWorkerTransactionRunner>[0],
  run: Parameters<RequiredSystemWorkerTransactionRunner>[1]
) => {
  const session = { inTransaction: () => true } as unknown as ClientSession
  const transaction = bindTransactionalSystemWorkerRepositoryContext(
    context,
    session,
    createRepositoryTransactionAttemptIdentity()
  )
  const result = await run(transaction)
  return result.ok
    ? Object.freeze({ ok: true as const, value: result.value as T })
    : Object.freeze({
        ok: false as const,
        code: "BUSINESS_OPERATION_REJECTED" as const,
        mayHaveCommitted: false,
        retryBusinessCommand: false as const,
        failure: result,
      })
}

function atomicRoot(
  overrides: Readonly<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    schemaVersion: 7,
    uploadId: ATOMIC_UPLOAD_ID,
    ownerUserId: uploadTestContext().actorUserId,
    purpose: "service_media",
    state: "SCAN_PENDING",
    version: 4,
    governanceEpoch: 0,
    acceptedOrderWatermark: 0,
    effectiveDecisionCount: 0,
    effectiveDecisionSetDigest: "0".repeat(64),
    governanceSeal: null,
    governanceSealStatus: "NONE",
    targetSet: Object.freeze({ targetSetDigest: "1".repeat(64) }),
    currentScanAttempt: null,
    sourceManifest: Object.freeze({ manifestDigest: SOURCE_DIGEST }),
    publicReasonCode: "UPLOAD_PENDING",
    referenceEpoch: 0,
    activeReferenceCount: 0,
    holdEpoch: 0,
    activeHoldCount: 0,
    deletionReceiptDigest: null,
    updatedAt: NOW,
    ...overrides,
  }
}

function atomicRootAudit(
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  sourceEventDigest = ATOMIC_SOURCE_EVENT_DIGEST,
  overrides: Readonly<Record<string, unknown>> = {}
) {
  const source = after.sourceManifest as Readonly<{
    manifestDigest: string
  }> | null
  const targetSet = after.targetSet as Readonly<{ targetSetDigest: string }>
  return Object.freeze({
    _id: "90000000-0000-4000-8000-000000000004",
    sourceSystem: "service-media-governance",
    sourceEventDigest,
    targetType: "upload",
    targetId: ATOMIC_UPLOAD_ID,
    ownerUserId: after.ownerUserId,
    actorType: "system",
    actorId: null,
    requestId: "req-atomic-idempotency",
    correlationId: "corr-atomic-idempotency",
    commandDigest: ATOMIC_COMMAND_DIGEST,
    actionCode: "upload.scan.started",
    publicReasonCode: after.publicReasonCode,
    purpose: after.purpose,
    beforeState: before.state,
    afterState: after.state,
    beforeVersion: before.version,
    afterVersion: after.version,
    sourceManifestDigest: source?.manifestDigest ?? null,
    targetSetDigest: targetSet.targetSetDigest,
    governanceEpoch: after.governanceEpoch,
    referenceEpoch: after.referenceEpoch,
    activeReferenceCount: after.activeReferenceCount,
    holdEpoch: after.holdEpoch,
    activeHoldCount: after.activeHoldCount,
    deletionReceiptDigest: after.deletionReceiptDigest,
    occurredAt: after.updatedAt,
    ...overrides,
  })
}

function atomicWork(
  overrides: Readonly<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    workId: ATOMIC_WORK_ID,
    uploadId: ATOMIC_UPLOAD_ID,
    stage: "DERIVATIVES",
    providerCode: "test-fake-derivatives-v1",
    status: "LEASED",
    version: 2,
    sourceManifestDigest: SOURCE_DIGEST,
    policyDigest: "2".repeat(64),
    activeLease: Object.freeze({
      attemptNumber: 1,
      claimReceiptDigest: "3".repeat(64),
    }),
    attempts: Object.freeze([]),
    stagedTargetDisposition: "NONE",
    stagedTargets: Object.freeze([]),
    updatedAt: NOW,
    ...overrides,
  }
}

function atomicWorkAudit(
  before: Readonly<Record<string, unknown>> | null,
  after: Readonly<Record<string, unknown>>,
  sourceEventDigest: string,
  overrides: Readonly<Record<string, unknown>> = {}
) {
  const activeLease = after.activeLease as Readonly<{
    attemptNumber: number
    claimReceiptDigest: string
  }> | null
  return Object.freeze({
    _id: "90000000-0000-4000-8000-000000000005",
    sourceSystem: "service-media-governance",
    sourceEventDigest,
    workId: after.workId,
    uploadId: after.uploadId,
    ownerUserId: uploadTestContext().actorUserId,
    requestId: "req-atomic-idempotency",
    correlationId: "corr-atomic-idempotency",
    commandDigest: ATOMIC_COMMAND_DIGEST,
    actionCode: "upload.derivative_target.staged",
    stage: after.stage,
    providerCode: after.providerCode,
    beforeStatus: before?.status ?? null,
    afterStatus: after.status,
    beforeWorkVersion: before?.version ?? null,
    afterWorkVersion: after.version,
    rootVersion: 4,
    governanceEpoch: 0,
    sourceManifestDigest: after.sourceManifestDigest,
    policyDigest: after.policyDigest,
    attemptNumber: activeLease?.attemptNumber ?? null,
    claimReceiptDigest: activeLease?.claimReceiptDigest ?? null,
    normalizedEvidenceDigest: null,
    technicalVariant: null,
    targetMaximumWidth: null,
    targetManifestDigest: null,
    immutableObjectProofDigest: null,
    targetSetDigest: null,
    reconciliationOutcome: null,
    occurredAt: after.updatedAt,
    ...overrides,
  })
}

function atomicFakeDerivativeTarget(): UploadTargetObjectManifestV2 {
  const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]
  const source = Object.freeze({
    manifestDigest: SOURCE_DIGEST,
    objectVersion: "v1",
    checksumDigest: ATOMIC_SOURCE_SHA,
    actualSizeBytes: 128,
  })
  const transformParametersDigest = serviceMediaTransformParametersDigest(
    slot.variant
  )
  const variantTransformAuthorityDigest =
    computeServiceMediaVariantTransformAuthority(source, slot)
  const proofFacts = Object.freeze({
    schemaVersion: 1 as const,
    storageProvider: "TEST_FAKE" as const,
    logicalBucketCode: "public_derivative" as const,
    objectIdentityDigest: "6".repeat(64),
    applicationObjectVersion: "sha256-thumbnail",
    storageEntityTag: "etag-thumbnail",
    exactSizeBytes: 64,
    sha256: "7".repeat(64),
    contentType: "image/webp" as const,
    sourceManifestDigest: SOURCE_DIGEST,
    transformParametersDigest,
    variantTransformAuthorityDigest,
    technicalVariant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
    conditionalCreate: true as const,
    postWriteReadVerified: true as const,
    verifiedAt: NOW,
  })
  const immutableObjectProof = Object.freeze({
    ...proofFacts,
    proofDigest: digestImmutableObjectProof(proofFacts),
  })
  const facts = Object.freeze({
    schemaVersion: 2 as const,
    manifestId: "92000000-0000-4000-8000-000000000001",
    role: "PUBLIC_DERIVATIVE" as const,
    variant: slot.variant,
    storageProvider: "TEST_FAKE" as const,
    bucketCode: "public_derivative" as const,
    objectKey: "derivatives/thumbnail.webp",
    objectVersion: proofFacts.applicationObjectVersion,
    checksumAlgorithm: "sha256" as const,
    checksumDigest: proofFacts.sha256,
    actualSizeBytes: proofFacts.exactSizeBytes,
    detectedMimeType: "image/webp" as const,
    sourceManifestDigest: SOURCE_DIGEST,
    relationshipType: slot.relationshipType,
    transformPolicyId: "service-media-derivatives-v1" as const,
    transformPolicyVersion: "v1" as const,
    transformParametersDigest,
    bindingPolicyId: "service-media-derivative-bind-v1" as const,
    bindingPolicyVersion: "v1" as const,
    boundAtIso: NOW.toISOString(),
    targetMaximumWidth: slot.targetMaximumWidth,
    variantTransformAuthorityDigest,
    immutableObjectProof,
  })
  return Object.freeze({
    ...facts,
    manifestDigest: digestServiceMediaTargetManifestV2(facts),
  })
}

function atomicProductionS3Error(name: string, status: number): Error {
  const error = new Error("atomic production fixture provider sentinel")
  error.name = name
  ;(error as Error & { $metadata: { httpStatusCode: number } }).$metadata = {
    httpStatusCode: status,
  }
  return error
}

function atomicProductionBody(bytes: Uint8Array): unknown {
  const owned = Uint8Array.from(bytes)
  return Object.freeze({
    async *[Symbol.asyncIterator]() {
      yield owned
    },
    destroy() {},
  })
}

async function atomicProductionDerivativeTarget(
  slot: ExactR2DerivativeSlot = Object.freeze({
    technicalVariant: "THUMBNAIL" as const,
    targetMaximumWidth: 480 as const,
  }),
  slotIndex = 0,
  options: Readonly<{
    bytes?: Uint8Array
    storageEntityTag?: string
    verifiedAt?: Date
    manifestId?: string
  }> = {}
): Promise<Readonly<{
  sourceManifest: Readonly<{
    manifestDigest: string
    objectVersion: string
    checksumDigest: string
    actualSizeBytes: number
    storageProvider: "R2"
    bucketCode: "quarantine"
  }>
  target: UploadTargetObjectManifestV2
  authority: AuthorizedR2DerivativeTargetV1
  decoderFingerprintDigest: string
}>> {
  const decoderFingerprintDigest = "8".repeat(64)
  const source: CanonicalR2DerivativeSourceV1 = Object.freeze({
    sourceManifestDigest: SOURCE_DIGEST,
    sourceObjectVersion: `sha256-${ATOMIC_SOURCE_SHA}`,
    sourceSha256: ATOMIC_SOURCE_SHA,
  })
  const sourceManifest = Object.freeze({
    manifestDigest: source.sourceManifestDigest,
    objectVersion: source.sourceObjectVersion,
    checksumDigest: source.sourceSha256,
    actualSizeBytes: 128,
    storageProvider: "R2" as const,
    bucketCode: "quarantine" as const,
  })
  const relationshipType =
    slot.technicalVariant === "THUMBNAIL"
      ? ("THUMBNAIL_DERIVATIVE" as const)
      : ("SANITIZED_DERIVATIVE" as const)
  const transformParametersDigest = serviceMediaTransformParametersDigest(
    slot.technicalVariant,
    { authorityClass: "PRODUCTION", decoderFingerprintDigest }
  )
  const variantTransformAuthorityDigest = digestVariantTransformAuthority({
    sourceManifestDigest: source.sourceManifestDigest,
    sourceObjectVersion: source.sourceObjectVersion,
    sourceSha256: source.sourceSha256,
    transformPolicyId: "service-media-derivatives-v1",
    transformPolicyVersion: "v1",
    transformParametersDigest,
    technicalVariant: slot.technicalVariant,
    targetMaximumWidth: slot.targetMaximumWidth,
    relationshipType,
  })
  const bytes = Uint8Array.from(
    options.bytes ?? Uint8Array.from({ length: 64 }, () => slotIndex + 1)
  )
  const storageEntityTag =
    options.storageEntityTag ?? `production-etag-${slotIndex}`
  const verifiedAt = new Date(options.verifiedAt?.getTime() ?? NOW.getTime())
  let stored:
    | Readonly<{
        body: Uint8Array
        contentType: string
        metadata: Readonly<Record<string, string>>
      }>
    | undefined
  const client: S3ClientLike = Object.freeze({
    async send(command) {
      if (command instanceof PutObjectCommand) {
        if (!(command.input.Body instanceof Uint8Array)) {
          throw new Error("unexpected atomic production body")
        }
        stored = Object.freeze({
          body: Uint8Array.from(command.input.Body),
          contentType:
            command.input.ContentType ?? "application/octet-stream",
          metadata: Object.freeze({ ...(command.input.Metadata ?? {}) }),
        })
        return Object.freeze({
          $metadata: { httpStatusCode: 200 },
          ETag: `"${storageEntityTag}"`,
        })
      }
      if (!stored) throw atomicProductionS3Error("NoSuchKey", 404)
      const common = Object.freeze({
        $metadata: { httpStatusCode: 200 },
        ETag: `"${storageEntityTag}"`,
        ContentLength: stored.body.byteLength,
        ContentType: stored.contentType,
        Metadata: { ...stored.metadata },
      })
      if (command instanceof HeadObjectCommand) return common
      if (command instanceof GetObjectCommand) {
        return Object.freeze({
          ...common,
          Body: atomicProductionBody(stored.body),
        })
      }
      throw new Error("unexpected atomic production command")
    },
  })
  const store = createServiceMediaR2DerivativeStore({
    bucket: "test-production-derivatives",
    client,
    hmacSecretBase64Url: ATOMIC_R2_HMAC_SECRET,
    now: () => new Date(verifiedAt.getTime()),
  })
  const written = await store.putAuthorizedDerivative(
    Object.freeze({
      source,
      decoderFingerprintDigest,
      transformParametersDigest,
      variantTransformAuthorityDigest,
      slot,
      bytes,
    }),
    new AbortController().signal
  )
  if (written.kind !== "PROVEN") {
    throw new Error("failed to freshly prove R2 target")
  }
  const target = buildServiceMediaProductionTargetManifestV2({
    source: sourceManifest,
    authority: written.authority,
    decoderFingerprintDigest,
    manifestId:
      options.manifestId ??
      `94000000-0000-4000-8000-${String(slotIndex + 1).padStart(12, "0")}`,
    boundAt: verifiedAt,
  })
  return Object.freeze({
    sourceManifest,
    target,
    authority: written.authority,
    decoderFingerprintDigest,
  })
}

function claimedAtomicProductionWork(
  fixture: Awaited<ReturnType<typeof atomicProductionDerivativeTarget>>
) {
  const principal = atomicSystemContext().systemWorker
  const repository = createInMemoryUploadGovernanceWorkRepository({
    newWorkId: () => ATOMIC_WORK_ID,
    newAttemptId: () => "95000000-0000-4000-8000-000000000011",
    newLeaseId: () => "95000000-0000-4000-8000-000000000012",
  })
  const enqueued = uploadValue(
    repository.enqueue(
      principal,
      {
        workId: ATOMIC_WORK_ID,
        uploadId: ATOMIC_UPLOAD_ID,
        sourceManifestDigest: fixture.sourceManifest.manifestDigest,
        sourceObjectVersion: fixture.sourceManifest.objectVersion,
        sourceSha256: fixture.sourceManifest.checksumDigest,
        sourceSizeBytes: fixture.sourceManifest.actualSizeBytes,
        stage: "DERIVATIVES",
        providerCode: "service-media-sharp-derivatives-v1",
        policyId: "service-media-derivatives-v1",
        policyVersion: "v1",
        policyDigest: SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
        rootVersionAtEnqueue: 4,
        governanceEpochAtEnqueue: 0,
        scheduleOriginAt: NOW,
      },
      NOW
    )
  )
  const claimedAt = enqueued.nextAttemptAt!
  const claimed = uploadValue(
    repository.claim({
      workId: enqueued.workId,
      expectedWorkVersion: enqueued.version,
      expectedRootVersion: 4,
      rootVersion: 4,
      governanceEpoch: 0,
      sourceManifestDigest: enqueued.sourceManifestDigest,
      sourceObjectVersion: enqueued.sourceObjectVersion,
      sourceSha256: enqueued.sourceSha256,
      sourceSizeBytes: enqueued.sourceSizeBytes,
      stage: enqueued.stage,
      policyId: enqueued.policyId,
      policyVersion: enqueued.policyVersion,
      policyDigest: enqueued.policyDigest,
      providerCode: enqueued.providerCode,
      principal,
      now: claimedAt,
    })
  )
  const lease = claimed.activeLease
  if (!lease) throw new Error("missing atomic production lease")
  const mutation = (expectedWorkVersion: number, nowOffsetMs: number) =>
    Object.freeze({
      workId: claimed.workId,
      expectedWorkVersion,
      rootVersion: lease.rootVersionAtClaim,
      governanceEpoch: lease.governanceEpochAtClaim,
      sourceManifestDigest: lease.sourceManifestDigest,
      sourceObjectVersion: lease.sourceObjectVersion,
      sourceSha256: lease.sourceSha256,
      sourceSizeBytes: lease.sourceSizeBytes,
      stage: claimed.stage,
      policyId: lease.policyId,
      policyVersion: lease.policyVersion,
      policyDigest: lease.policyDigest,
      providerCode: lease.providerCode,
      attemptId: lease.attemptId,
      leaseId: lease.leaseId,
      claimReceiptDigest: lease.claimReceiptDigest,
      principal,
      now: new Date(claimedAt.getTime() + nowOffsetMs),
    })
  return Object.freeze({ repository, claimed, mutation })
}

async function runAtomicProductionStage(
  fixture: Awaited<ReturnType<typeof atomicProductionDerivativeTarget>>,
  authorizedTarget: AuthorizedR2DerivativeTargetV1,
  auditOverrides: Readonly<Record<string, unknown>> = {},
  existingTarget: UploadTargetObjectManifestV2 | null = null
) {
  const before = atomicWork({
    providerCode: "service-media-sharp-derivatives-v1",
    sourceObjectVersion: fixture.sourceManifest.objectVersion,
    sourceSha256: fixture.sourceManifest.checksumDigest,
    sourceSizeBytes: fixture.sourceManifest.actualSizeBytes,
    version: existingTarget ? 3 : 2,
    stagedTargetDisposition: existingTarget ? "ACTIVE_PRIVATE" : "NONE",
    stagedTargets: existingTarget
      ? Object.freeze([existingTarget])
      : Object.freeze([]),
  })
  const after = atomicWork({
    ...before,
    version: (before.version as number) + 1,
    stagedTargetDisposition: "ACTIVE_PRIVATE",
    stagedTargets: Object.freeze([fixture.target]),
  })
  const decisionSetDigest = "5".repeat(64)
  const root = atomicRoot({
    purpose: "service_media",
    state: "APPROVED",
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: decisionSetDigest,
    governanceSeal: Object.freeze({ schemaVersion: 3 }),
    governanceSealStatus: "CURRENT",
    sourceManifest: fixture.sourceManifest,
  })
  const auditEvent = Object.freeze({
    ...atomicWorkAudit(before, after, "f".repeat(64), {
      technicalVariant: fixture.target.variant,
      targetMaximumWidth: fixture.target.targetMaximumWidth,
      targetManifestDigest: fixture.target.manifestDigest,
      immutableObjectProofDigest:
        fixture.target.immutableObjectProof.proofDigest,
      reconciliationOutcome: "CREATED_PROVEN",
    }),
    ...auditOverrides,
  })
  const stageDerivativeTarget = vi
    .fn()
    .mockResolvedValue(repositorySuccess(after))
  const append = vi.fn().mockResolvedValue(repositorySuccess(undefined))
  const repository = new ServiceMediaGovernanceMongoRepositories(
    {
      readSystemUploadRoot: vi.fn().mockResolvedValue(repositorySuccess(root)),
      readCurrentServiceMediaIntegrityDecisionAuthority: vi
        .fn()
        .mockResolvedValue(
          repositorySuccess({
            authorityMode: "PRODUCTION",
            decoderFingerprintDigest: fixture.decoderFingerprintDigest,
            effectiveDecisionCount: 4,
            effectiveDecisionSetDigest: decisionSetDigest,
          })
        ),
    } as never,
    { getById: vi.fn().mockResolvedValue(repositorySuccess(before)), stageDerivativeTarget } as never,
    { append } as never,
    successfulAtomicRunner
  )
  const outcome = await repository.stageTarget(atomicSystemContext(), {
    work: { workId: ATOMIC_WORK_ID } as never,
    target: fixture.target,
    reconciliationOutcome: "CREATED_PROVEN",
    authorityMode: "PRODUCTION",
    decoderFingerprintDigest: fixture.decoderFingerprintDigest,
    authorizedTarget,
    audit: auditEvent as never,
  })
  return Object.freeze({ outcome, stageDerivativeTarget, append })
}

async function runAtomicProductionFinalization(
  overrides: Readonly<{
    authorityMode?: "TEST_FAKE" | "PRODUCTION"
    decoderFingerprintDigest?: string
  }> = {}
) {
  const exactSlots = Object.freeze([
    Object.freeze({
      technicalVariant: "THUMBNAIL" as const,
      targetMaximumWidth: 480 as const,
    }),
    Object.freeze({
      technicalVariant: "PREVIEW" as const,
      targetMaximumWidth: 960 as const,
    }),
    Object.freeze({
      technicalVariant: "PRIMARY" as const,
      targetMaximumWidth: 1600 as const,
    }),
  ] satisfies readonly ExactR2DerivativeSlot[])
  const fixtures = await Promise.all(
    exactSlots.map((slot, index) =>
      atomicProductionDerivativeTarget(slot, index)
    )
  )
  const [first] = fixtures
  if (!first) throw new Error("missing production finalization fixture")
  const targets = Object.freeze(fixtures.map((fixture) => fixture.target))
  const targetSet = Object.freeze({
    schemaVersion: 2 as const,
    sourceManifestDigest: first.sourceManifest.manifestDigest,
    targetCount: 3 as const,
    targets,
    targetSetDigest: digestServiceMediaTargetSetV2({
      sourceManifestDigest: first.sourceManifest.manifestDigest,
      transformPolicyId: "service-media-derivatives-v1",
      transformPolicyVersion: "v1",
      targets,
    }),
  })
  const decisionSetDigest = "5".repeat(64)
  const beforeRoot = atomicRoot({
    purpose: "service_media",
    state: "APPROVED",
    version: 4,
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: decisionSetDigest,
    governanceSeal: Object.freeze({
      schemaVersion: 3,
      sealDigest: "6".repeat(64),
    }),
    governanceSealStatus: "CURRENT",
    sourceManifest: first.sourceManifest,
  })
  const afterRoot = Object.freeze({
    ...beforeRoot,
    state: "FINALIZED",
    version: 5,
    targetSet,
    publicReasonCode: "UPLOAD_APPROVED",
    updatedAt: new Date(NOW.getTime() + 2_000),
  })
  const beforeWork = atomicWork({
    providerCode: "service-media-sharp-derivatives-v1",
    sourceObjectVersion: first.sourceManifest.objectVersion,
    sourceSha256: first.sourceManifest.checksumDigest,
    sourceSizeBytes: first.sourceManifest.actualSizeBytes,
    stagedTargetDisposition: "ACTIVE_PRIVATE",
    stagedTargets: targets,
  })
  const afterWork = atomicWork({
    ...beforeWork,
    status: "SUCCEEDED",
    version: 3,
    activeLease: null,
    stagedTargetDisposition: "COMMITTED",
    stagedTargets: targets,
    updatedAt: new Date(NOW.getTime() + 2_000),
  })
  const finalizedAt = new Date(NOW.getTime() + 2_000)
  const rootAudit = atomicRootAudit(
    beforeRoot,
    afterRoot,
    "a".repeat(64),
    {
      actionCode: "upload.finalization.completed",
      publicReasonCode: "UPLOAD_APPROVED",
    }
  )
  const workAudit = Object.freeze({
    ...atomicWorkAudit(beforeWork, afterWork, "b".repeat(64), {
      actionCode: "upload.derivative_target_set.committed",
      targetSetDigest: targetSet.targetSetDigest,
    }),
  })
  const finalizeStagedTargetSet = vi
    .fn()
    .mockResolvedValue(repositorySuccess(afterWork))
  const finalizeServiceMediaGovernance = vi
    .fn()
    .mockResolvedValue(repositorySuccess(afterRoot))
  const appendRootAudit = vi.fn().mockResolvedValue(repositorySuccess(undefined))
  const append = vi.fn().mockResolvedValue(repositorySuccess(undefined))
  const repository = new ServiceMediaGovernanceMongoRepositories(
    {
      readSystemUploadRoot: vi
        .fn()
        .mockResolvedValue(repositorySuccess(beforeRoot)),
      readCurrentServiceMediaIntegrityDecisionAuthority: vi
        .fn()
        .mockResolvedValue(
          repositorySuccess({
            authorityMode: "PRODUCTION",
            decoderFingerprintDigest: first.decoderFingerprintDigest,
            effectiveDecisionCount: 4,
            effectiveDecisionSetDigest: decisionSetDigest,
          })
        ),
      finalizeServiceMediaGovernance,
    } as never,
    {
      getById: vi.fn().mockResolvedValue(repositorySuccess(beforeWork)),
      finalizeStagedTargetSet,
    } as never,
    { appendRootAudit, append } as never,
    successfulAtomicRunner
  )
  const rootCommand: AtomicServiceMediaFinalizationCommand["root"] =
    Object.freeze({
      uploadId: ATOMIC_UPLOAD_ID,
      expectedRootVersion: 4,
      expectedGovernanceEpoch: 0,
      expectedSealDigest: "6".repeat(64),
      targetSet,
      authorityMode: overrides.authorityMode ?? "PRODUCTION",
      decoderFingerprintDigest:
        overrides.decoderFingerprintDigest ?? first.decoderFingerprintDigest,
      authorizedTargets: Object.freeze(
        fixtures.map((fixture) => fixture.authority)
      ),
      finalizedAt,
    })
  const outcome = await repository.finalize(atomicSystemContext(), {
    root: rootCommand,
    work: { workId: ATOMIC_WORK_ID } as never,
    rootAudit: rootAudit as never,
    workAudit: workAudit as never,
  })
  return Object.freeze({
    outcome,
    targetSet,
    finalizeStagedTargetSet,
    finalizeServiceMediaGovernance,
    appendRootAudit,
    append,
    rootAudit,
    workAudit,
    beforeRoot,
    afterRoot,
  })
}

type HighCommitStageResult = Parameters<
  ServiceMediaGovernanceRepositories["commitStage"]
>[0]["result"]

async function runHighGovernanceWorkResult(
  stage: "MEDIA_INTEGRITY" | "DERIVATIVES",
  result: HighCommitStageResult
) {
  const harness = createUploadTestHarness()
  await createUploadCoordinator(harness).createUploadIntent(
    uploadTestContext(),
    intentCommand({ idempotencyKey: "high-derivative-failure-001" })
  )
  const template = mapUploadDocumentToRecord(harness.documents("uploads")[0])
  const source = sourceManifest()
  const root = Object.freeze({
    ...template,
    schemaVersion: 7 as const,
    uploadId: ATOMIC_UPLOAD_ID,
    purpose: "service_media" as const,
    state:
      stage === "DERIVATIVES"
        ? ("APPROVED" as const)
        : ("MODERATION_PENDING" as const),
    version: 4,
    sourceManifest: source,
    authoritativeMetadata: Object.freeze({
      detectedMimeType: source.detectedMimeType,
      actualSizeBytes: source.actualSizeBytes,
      sha256: source.checksumDigest,
    }),
    governanceEpoch: 0,
    acceptedOrderWatermark: 4,
    effectiveDecisionCount: stage === "DERIVATIVES" ? 4 : 1,
    effectiveDecisionSetDigest: "5".repeat(64),
    governanceSeal:
      stage === "DERIVATIVES"
        ? Object.freeze({
            schemaVersion: 3 as const,
            sealDigest: "6".repeat(64),
          })
        : null,
    governanceSealStatus:
      stage === "DERIVATIVES" ? ("CURRENT" as const) : ("NONE" as const),
    publicReasonCode:
      stage === "DERIVATIVES" ? "UPLOAD_APPROVED" : "UPLOAD_PENDING",
    firstRejectedAt: null,
    scanAttemptReceipts: Object.freeze([]),
  })
  const principal = atomicSystemContext().systemWorker
  const memory = createInMemoryUploadGovernanceWorkRepository({
    newWorkId: () => ATOMIC_WORK_ID,
    newAttemptId: () => "95000000-0000-4000-8000-000000000001",
    newLeaseId: () => "95000000-0000-4000-8000-000000000002",
  })
  const workAuthority =
    stage === "DERIVATIVES"
      ? Object.freeze({
          providerCode: "test-fake-derivatives-v1",
          policyId: "service-media-derivatives-v1",
          policyVersion: "v1",
          policyDigest: SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
        })
      : Object.freeze({
          providerCode: "test-fake-media-integrity-v1",
          policyId: "service-media-integrity-v1",
          policyVersion: "v1",
          policyDigest: "7".repeat(64),
        })
  const enqueued = uploadValue(
    memory.enqueue(
      principal,
      {
        workId: ATOMIC_WORK_ID,
        uploadId: ATOMIC_UPLOAD_ID,
        sourceManifestDigest: source.manifestDigest,
        sourceObjectVersion: source.objectVersion,
        sourceSha256: source.checksumDigest,
        sourceSizeBytes: source.actualSizeBytes,
        stage,
        ...workAuthority,
        rootVersionAtEnqueue: root.version,
        governanceEpochAtEnqueue: root.governanceEpoch,
        scheduleOriginAt: NOW,
      },
      NOW
    )
  )
  const claimedAt = enqueued.nextAttemptAt!
  const claimed = uploadValue(
    memory.claim({
      workId: ATOMIC_WORK_ID,
      expectedWorkVersion: enqueued.version,
      expectedRootVersion: root.version,
      rootVersion: root.version,
      governanceEpoch: root.governanceEpoch,
      sourceManifestDigest: source.manifestDigest,
      sourceObjectVersion: source.objectVersion,
      sourceSha256: source.checksumDigest,
      sourceSizeBytes: source.actualSizeBytes,
      stage,
      policyId: enqueued.policyId,
      policyVersion: enqueued.policyVersion,
      policyDigest: enqueued.policyDigest,
      providerCode: enqueued.providerCode,
      principal,
      now: claimedAt,
    })
  )
  const lease = claimed.activeLease!
  const claim: ServiceMediaGovernanceClaimAuthority = Object.freeze({
    uploadId: claimed.uploadId,
    stage,
    authorityMode: "TEST_FAKE",
    attemptId: lease.attemptId,
    expectedRootVersion: lease.expectedRootVersion,
    rootVersion: lease.rootVersionAtClaim,
    workId: claimed.workId,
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
    source: Object.freeze({
      manifestDigest: lease.sourceManifestDigest,
      objectVersion: lease.sourceObjectVersion,
      sha256: lease.sourceSha256,
      sizeBytes: lease.sourceSizeBytes,
      detectedMimeType: "image/png",
    }),
    policyId: lease.policyId,
    policyVersion: lease.policyVersion,
    policyDigest: lease.policyDigest,
    providerCode: lease.providerCode,
  })
  const committedAt = new Date(claimedAt.getTime() + 1_000)
  const commitWorkResult = vi.fn(async (
    _context: unknown,
    input: AtomicServiceMediaGovernanceWorkResultCommand
  ) => {
    const submitted = memory.submitResult(input.workResult)
    if (!submitted.ok) throw new Error(submitted.code)
    const rejectedRoot = input.rootSecurityFence
      ? Object.freeze({
          ...root,
          state: "REJECTED" as const,
          version: root.version + 1,
          governanceSealStatus: "STALE" as const,
          publicReasonCode: "UPLOAD_REJECTED",
          firstRejectedAt: committedAt,
          updatedAt: committedAt,
        })
      : null
    return Object.freeze({
      ok: true as const,
      value: Object.freeze({
        root: rejectedRoot,
        work: submitted.value,
        nextWork: null,
        decisionId: null,
      }),
    })
  })
  const purposePolicy = getApprovedUploadPurposePolicy("service_media")
  const evidencePolicy = getApprovedUploadEvidenceRetentionPolicy("service_media")
  if (!purposePolicy || !evidencePolicy) throw new Error("Missing policy fixture")
  let nextId = 10
  const repositories = new ServiceMediaGovernanceMongoCoordinatorRepositories(
    {
      readSystemUploadRoot: vi.fn().mockResolvedValue(repositorySuccess(root)),
      readSystemGovernanceDecisions: vi
        .fn()
        .mockResolvedValue(repositorySuccess(Object.freeze([]))),
    } as never,
    {
      listByUpload: vi.fn().mockResolvedValue(repositorySuccess([claimed])),
    } as never,
    { commitWorkResult } as never,
    successfulAtomicRunner,
    Object.freeze({
      mode: "TEST_FAKE" as const,
      policyDigests: Object.freeze({
        MALWARE_SCAN: "7".repeat(64),
        IMAGE_SAFETY: "8".repeat(64),
        CONTENT_MODERATION: "9".repeat(64),
      }),
    }),
    Object.freeze({ now: () => new Date(committedAt.getTime()) }),
    Object.freeze({
      uuid: () =>
        `96000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`,
    }),
    purposePolicy,
    evidencePolicy
  )
  const outcome = await repositories.commitStage({
    snapshot: { uploadId: ATOMIC_UPLOAD_ID } as never,
    claim,
    result,
    committedAt,
  })
  return Object.freeze({ outcome, commitWorkResult, root, claimed })
}

async function runHighDerivativeFailure(failure: ServiceMediaStageFailure) {
  return runHighGovernanceWorkResult(
    "DERIVATIVES",
    Object.freeze({ kind: "FAILED" as const, failure })
  )
}

async function runHighMalwareResult(
  resultKind: "SAFE" | "NO_RESULT" | "MALWARE_DETECTED" | "SECURITY_FENCE"
) {
  const harness = createUploadTestHarness()
  await createUploadCoordinator(harness).createUploadIntent(
    uploadTestContext(),
    intentCommand({ idempotencyKey: "high-malware-no-result-001" })
  )
  const template = mapUploadDocumentToRecord(harness.documents("uploads")[0])
  const source = sourceManifest()
  const claimedAt = new Date(NOW.getTime())
  const claimFacts = Object.freeze({
    schemaVersion: 1 as const,
    status: "ACTIVE" as const,
    attemptId: "97000000-0000-4000-8000-000000000001",
    leaseId: "97000000-0000-4000-8000-000000000002",
    uploadId: ATOMIC_UPLOAD_ID,
    attemptNumber: 1,
    sourceManifestDigest: source.manifestDigest,
    sourceObjectVersion: source.objectVersion,
    sourceSha256: source.checksumDigest,
    sourceSizeBytes: source.actualSizeBytes,
    scanPolicyId: "service-media-malware-v1",
    scanPolicyVersion: "v1",
    scanPolicyDigest: "7".repeat(64),
    providerCode: "test-fake-malware-v1",
    expectedRootVersion: 4,
    rootVersionAtClaim: 5,
    governanceEpochAtClaim: 0,
    workerPrincipalCode: "service-media-governance-worker-v1" as const,
    leaseOwnerId: atomicSystemContext().systemWorker.leaseOwnerId,
    claimedAt,
    leaseExpiresAt: new Date(claimedAt.getTime() + 300_000),
    maximumLeaseMs: 300_000 as const,
  })
  const claimReceipt = Object.freeze({
    ...claimFacts,
    claimReceiptDigest: digestUploadMalwareClaimReceipt({
      ...claimFacts,
      claimedAt: claimFacts.claimedAt.toISOString(),
      leaseExpiresAt: claimFacts.leaseExpiresAt.toISOString(),
    }),
  })
  const root: UploadRecordV7 = Object.freeze({
    ...template,
    schemaVersion: 7,
    uploadId: ATOMIC_UPLOAD_ID,
    purpose: "service_media",
    state: "SCANNING",
    version: 5,
    sourceManifest: source,
    authoritativeMetadata: Object.freeze({
      detectedMimeType: source.detectedMimeType,
      actualSizeBytes: source.actualSizeBytes,
      sha256: source.checksumDigest,
    }),
    scanAttemptNumber: 1,
    currentScanAttempt: claimReceipt,
    scanAttemptReceipts: Object.freeze([]),
    nextAttemptAt: null,
    malwareScheduleOriginAt: new Date(NOW.getTime()),
    governanceEpoch: 0,
    acceptedOrderWatermark: 0,
    effectiveDecisionCount: 0,
    effectiveDecisionSetDigest: "0".repeat(64),
    governanceSeal: null,
    governanceSealStatus: "NONE",
    publicReasonCode: "UPLOAD_PENDING",
    firstRejectedAt: null,
  })
  const claim: ServiceMediaGovernanceClaimAuthority = Object.freeze({
    uploadId: root.uploadId,
    stage: "MALWARE_SCAN",
    authorityMode: "TEST_FAKE",
    attemptId: claimReceipt.attemptId,
    expectedRootVersion: claimReceipt.expectedRootVersion,
    rootVersion: claimReceipt.rootVersionAtClaim,
    workId: null,
    expectedWorkVersion: null,
    workVersion: null,
    governanceEpoch: claimReceipt.governanceEpochAtClaim,
    attemptNumber: claimReceipt.attemptNumber,
    claimReceiptDigest: claimReceipt.claimReceiptDigest,
    leaseId: claimReceipt.leaseId,
    workerPrincipalCode: claimReceipt.workerPrincipalCode,
    leaseOwnerId: claimReceipt.leaseOwnerId,
    claimedAt: claimReceipt.claimedAt,
    leaseExpiresAt: claimReceipt.leaseExpiresAt,
    source: Object.freeze({
      manifestDigest: source.manifestDigest,
      objectVersion: source.objectVersion,
      sha256: source.checksumDigest,
      sizeBytes: source.actualSizeBytes,
      detectedMimeType: source.detectedMimeType as
        | "image/jpeg"
        | "image/png"
        | "image/webp",
    }),
    policyId: claimReceipt.scanPolicyId,
    policyVersion: claimReceipt.scanPolicyVersion,
    policyDigest: claimReceipt.scanPolicyDigest,
    providerCode: claimReceipt.providerCode,
  })
  const commitMalwareResult = vi.fn(async (
    _context: unknown,
    input: AtomicServiceMediaMalwareResultCommand
  ) =>
    repositorySuccess(
      Object.freeze({
        root: Object.freeze({
          ...root,
          state: input.command.nextState,
          version:
            root.version + (input.command.acceptedDecision === null ? 0 : 1),
          governanceEpoch:
            root.governanceEpoch +
            (input.command.acceptedDecision === null ? 0 : 1),
          acceptedOrderWatermark:
            root.acceptedOrderWatermark +
            (input.command.acceptedDecision === null ? 0 : 1),
          effectiveDecisionCount:
            root.effectiveDecisionCount +
            (input.command.acceptedDecision === null ? 0 : 1),
          currentScanAttempt: null,
          scanAttemptReceipts: Object.freeze([input.command.attemptReceipt]),
          nextAttemptAt: input.command.nextAttemptAt,
          updatedAt: input.command.committedAt,
        }),
        nextWork: null,
        decisionId: null,
      })
    ))
  const purposePolicy = getApprovedUploadPurposePolicy("service_media")
  const evidencePolicy = getApprovedUploadEvidenceRetentionPolicy("service_media")
  if (!purposePolicy || !evidencePolicy) throw new Error("Missing policy fixture")
  let nextId = 30
  const repositories = new ServiceMediaGovernanceMongoCoordinatorRepositories(
    {
      readSystemUploadRoot: vi.fn().mockResolvedValue(repositorySuccess(root)),
      readSystemGovernanceDecisions: vi
        .fn()
        .mockResolvedValue(repositorySuccess(Object.freeze([]))),
    } as never,
    {
      listByUpload: vi.fn().mockResolvedValue(repositorySuccess(Object.freeze([]))),
    } as never,
    { commitMalwareResult } as never,
    successfulAtomicRunner,
    Object.freeze({
      mode: "TEST_FAKE" as const,
      policyDigests: Object.freeze({
        MALWARE_SCAN: "7".repeat(64),
        IMAGE_SAFETY: "8".repeat(64),
        CONTENT_MODERATION: "9".repeat(64),
      }),
    }),
    Object.freeze({ now: () => new Date(claimedAt.getTime() + 1_000) }),
    Object.freeze({
      uuid: () =>
        `99000000-0000-4000-8000-${String(nextId++).padStart(12, "0")}`,
    }),
    purposePolicy,
    evidencePolicy
  )
  const committedAt = new Date(claimedAt.getTime() + 1_000)
  const registry = P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN
  const malwareEvidenceFacts = Object.freeze({
    schemaVersion: 1 as const,
    decisionType: "MALWARE_SCAN" as const,
    authorityClass: registry.authorityClass,
    providerCode: registry.providerCode,
    providerContractVersion: registry.providerContractVersion,
    endpointCode: registry.endpointCode,
    scanPolicyId: claimReceipt.scanPolicyId,
    scanPolicyVersion: claimReceipt.scanPolicyVersion,
    scanPolicyDigest: claimReceipt.scanPolicyDigest,
    sourceManifestDigest: source.manifestDigest,
    sourceObjectVersion: source.objectVersion,
    sourceSha256: source.checksumDigest,
    sourceSizeBytes: source.actualSizeBytes,
    attemptId: claimReceipt.attemptId,
    leaseId: claimReceipt.leaseId,
    leaseOwnerId: claimReceipt.leaseOwnerId,
    claimReceiptDigest: claimReceipt.claimReceiptDigest,
    rootVersionAtClaim: claimReceipt.rootVersionAtClaim,
    governanceEpochAtClaim: claimReceipt.governanceEpochAtClaim,
    result:
      resultKind === "SAFE" ? ("SAFE" as const) : ("MALWARE_DETECTED" as const),
    detectionCount: resultKind === "SAFE" ? 0 : 1,
    failureClass: null,
    failureDisposition: null,
    failureCode: null,
    observedAt: committedAt,
  })
  const unsignedMalwareEvidence = Object.freeze({
    kind: "MALWARE_RESULT" as const,
    evidence: Object.freeze({
      ...malwareEvidenceFacts,
      evidenceDigest: "0".repeat(64),
    }),
  })
  const malwareEvidence = Object.freeze({
    ...unsignedMalwareEvidence,
    evidence: Object.freeze({
      ...malwareEvidenceFacts,
      evidenceDigest: digestNormalizedGovernanceEvidence(
        unsignedMalwareEvidence
      ),
    }),
  })
  const result: HighCommitStageResult =
    resultKind === "SAFE"
      ? Object.freeze({
          kind: "SAFE" as const,
          normalizedEvidence: malwareEvidence,
          normalizedEvidenceDigest:
            digestNormalizedGovernanceEvidence(malwareEvidence),
        })
      : resultKind === "NO_RESULT"
      ? Object.freeze({
          kind: "NO_RESULT_RETRY" as const,
          failureCode: "LEASE_MARGIN_INSUFFICIENT" as const,
        })
      : resultKind === "MALWARE_DETECTED"
        ? Object.freeze({
            kind: "REJECTED" as const,
            normalizedEvidence: malwareEvidence,
            normalizedEvidenceDigest:
              digestNormalizedGovernanceEvidence(malwareEvidence),
            failure: Object.freeze({
              failureClass: "MALWARE_DETECTED" as const,
              failureDisposition: "TERMINAL_REJECT" as const,
              failureCode: "MALWARE_DETECTED",
            }),
          })
        : Object.freeze({
            kind: "FAILED" as const,
            failure: Object.freeze({
              failureClass: "INTEGRITY_MISMATCH" as const,
              failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
              failureCode: "SOURCE_OBJECT_REPLACED",
            }),
          })
  const outcome = await repositories.commitStage({
    snapshot: { uploadId: root.uploadId } as never,
    claim,
    result,
    committedAt,
  })
  return Object.freeze({ outcome, commitMalwareResult, root, malwareEvidence })
}

async function atomicMalwareSafeCompositionFixture() {
  const high = await runHighMalwareResult("SAFE")
  const call = high.commitMalwareResult.mock.calls[0]
  if (!call) throw new Error("missing atomic malware SAFE command")
  const context = call[0] as ReturnType<typeof atomicSystemContext>
  const atomic = call[1]
  const decision = atomic.command.acceptedDecision
  const nextWork = atomic.nextWork
  if (!decision || !nextWork) {
    throw new Error("missing malware SAFE decision composition")
  }
  const clean: UploadRecordV7 = Object.freeze({
    ...high.root,
    state: "SCAN_CLEAN",
    version: high.root.version + 1,
    currentScanAttempt: null,
    scanAttemptReceipts: Object.freeze([atomic.command.attemptReceipt]),
    nextAttemptAt: null,
    publicReasonCode: "UPLOAD_PENDING",
    governanceEpoch: decision.governanceEpoch,
    acceptedOrderWatermark: decision.acceptedOrder,
    effectiveDecisionCount: 1,
    effectiveDecisionSetDigest: digestDecisionSet([decision]),
    updatedAt: atomic.command.committedAt,
  })
  const queued: UploadRecordV7 = Object.freeze({
    ...clean,
    state: "MODERATION_PENDING",
    version: clean.version + 1,
    updatedAt: nextWork.enqueuedAt,
  })
  const memory = createInMemoryUploadGovernanceWorkRepository({
    newWorkId: () => nextWork.input.workId,
  })
  const enqueued = memory.enqueue(
    context.systemWorker,
    nextWork.input,
    nextWork.enqueuedAt
  )
  if (!enqueued.ok) throw new Error("invalid malware SAFE work fixture")
  return Object.freeze({
    context,
    atomic,
    before: high.root,
    clean,
    queued,
    decision,
    work: enqueued.value,
  })
}

async function seedRealApprovedServiceMediaRoot() {
  const harness = createUploadTestHarness()
  await createUploadCoordinator(harness).createUploadIntent(
    uploadTestContext(),
    intentCommand({ idempotencyKey: "real-approved-service-media-001" })
  )
  const template = mapUploadDocumentToRecord(harness.documents("uploads")[0])
  const source = sourceManifest()
  const purposePolicy = getApprovedUploadPurposePolicy("service_media")
  if (!purposePolicy) throw new Error("Missing service-media purpose policy")
  const targetFacts = Object.freeze({
    schemaVersion: 1 as const,
    sourceManifestDigest: source.manifestDigest,
    targetCount: 0,
    targets: Object.freeze([]),
  })
  const targetSet = Object.freeze({
    ...targetFacts,
    targetSetDigest: digestTargetSet(targetFacts),
  })
  const evidence = (
    decisionType: "MALWARE_SCAN" | "MEDIA_INTEGRITY" | "IMAGE_SAFETY" | "CONTENT_MODERATION",
    acceptedOrder: number
  ) =>
    Object.freeze({
      decisionId: `97000000-0000-4000-8000-${String(acceptedOrder).padStart(12, "0")}`,
      decisionType,
      decisionSource:
        decisionType === "MALWARE_SCAN"
          ? ("SCANNER" as const)
          : decisionType === "MEDIA_INTEGRITY"
            ? ("GOVERNANCE" as const)
            : ("MODERATOR" as const),
      result: "SAFE" as const,
      acceptedOrder,
      sourceManifestDigest: source.manifestDigest,
      providerCode: `test-fake-${decisionType.toLowerCase().replaceAll("_", "-")}-v1`,
      providerEventDigest: "a".repeat(64),
      policyId: `service-media-${decisionType.toLowerCase().replaceAll("_", "-")}-v1`,
      policyVersion: "v1",
      scanAttemptId:
        decisionType === "MALWARE_SCAN"
          ? "97000000-0000-4000-8000-000000000010"
          : null,
      scanLeaseId:
        decisionType === "MALWARE_SCAN"
          ? "97000000-0000-4000-8000-000000000011"
          : null,
      governanceEpoch: acceptedOrder,
      normalizedEvidenceDigest: "b".repeat(64),
    })
  const sealFacts = Object.freeze({
    schemaVersion: 3 as const,
    governanceEpoch: 4,
    acceptedOrderWatermark: 4,
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: "5".repeat(64),
    effectiveDecisions: Object.freeze({
      MALWARE_SCAN: evidence("MALWARE_SCAN", 1),
      MEDIA_INTEGRITY: evidence("MEDIA_INTEGRITY", 2),
      FACE_DETECTION: null,
      IMAGE_SAFETY: evidence("IMAGE_SAFETY", 3),
      CONTENT_MODERATION: evidence("CONTENT_MODERATION", 4),
    }),
    sourceManifestDigest: source.manifestDigest,
    sealedAt: new Date(NOW.getTime()),
  })
  const approved: UploadRecordV7 = Object.freeze({
    ...template,
    schemaVersion: 7,
    purpose: "service_media",
    parentType: "service_gig",
    parentRelationship: "OWNER",
    parentAuthorityDigest: "c".repeat(64),
    maximumExposure: "public-derivative",
    exposureClass: "public-derivative",
    purposePolicyVersion: purposePolicy.policyVersion,
    purposePolicyDigest: purposePolicy.policyDigest,
    governancePolicyVersion: purposePolicy.governancePolicyVersion,
    state: "APPROVED",
    version: 8,
    sourceManifest: source,
    authoritativeMetadata: Object.freeze({
      detectedMimeType: source.detectedMimeType,
      actualSizeBytes: source.actualSizeBytes,
      sha256: source.checksumDigest,
    }),
    targetSet,
    scanAttemptNumber: 0,
    currentScanAttempt: null,
    scanAttemptReceipts: Object.freeze([]),
    nextAttemptAt: null,
    malwareScheduleOriginAt: new Date(NOW.getTime()),
    governanceEpoch: 4,
    acceptedOrderWatermark: 4,
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: sealFacts.effectiveDecisionSetDigest,
    governanceSeal: Object.freeze({
      ...sealFacts,
      sealDigest: digestGovernanceSeal(sealFacts),
    }),
    governanceSealStatus: "CURRENT",
    publicReasonCode: "UPLOAD_APPROVED",
    firstRejectedAt: null,
    updatedAt: new Date(NOW.getTime()),
  })
  harness.replace(
    "uploads",
    approved.uploadId,
    mapUploadRecordToDocument(approved)
  )
  return Object.freeze({
    harness,
    repository: createUploadRepository({ db: harness.db }),
    approved,
    source,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  runtimeBoundary.fenceRuntime.mockResolvedValue(true)
  const source = sourceManifest()
  runtimeBoundary.now.mockImplementation(() => new Date(NOW.getTime()))
  runtimeBoundary.resolveRuntime.mockResolvedValue(
    createUploadRuntimeAuthority()
  )
  runtimeBoundary.resolveSource.mockImplementation(
    (_upload, bindingOperationId: string) =>
      Object.freeze({ bindingOperationId, manifest: source })
  )
  runtimeBoundary.resolveScan.mockResolvedValue(
    Object.freeze({
      scanPolicyId: "malware-policy",
      scanPolicyVersion: "v1",
      providerCode: "TEST_SCANNER",
      maximumLeaseMs: 30_000,
    })
  )
  runtimeBoundary.resolveDecision.mockResolvedValue(
    Object.freeze({
      source: "SCANNER",
      providerCode: "TEST_SCANNER",
      policyId: "malware-policy",
      policyVersion: "v1",
      publicReasonCode: "UPLOAD_PENDING",
      internalReasonCode: "SCAN_SAFE",
      evidenceRef: "evidence.scan",
    })
  )
  runtimeBoundary.resolveFinalization.mockImplementation(
    (_upload, operationId: string) =>
      Object.freeze({ operationId, targetSet: finalizedTargetSet(source) })
  )
})

describe("upload command idempotency", () => {
  it("retries duplicate-key convergence in a fresh aborted-session transaction", async () => {
    const winnerHarness = createUploadTestHarness()
    const winnerCoordinator = createUploadCoordinator(winnerHarness)
    const command = intentCommand()
    const winner = await winnerCoordinator.createUploadIntent(
      uploadTestContext(),
      command
    )
    expect(winner.ok).toBe(true)

    const exactHarness = createUploadTestHarness()
    exactHarness.raceNextDuplicate("uploads", "insertOne", {
      uploads: winnerHarness.documents("uploads"),
      audit_events: winnerHarness.documents("audit_events"),
    })
    const exact = await createUploadCoordinator(exactHarness).createUploadIntent(
      uploadTestContext(),
      command
    )
    expect(exact).toEqual(winner)
    expect(exactHarness.transactionCount()).toBe(2)
    expect(exactHarness.documents("uploads")).toHaveLength(1)
    expect(exactHarness.documents("audit_events")).toHaveLength(1)

    const changedHarness = createUploadTestHarness()
    changedHarness.raceNextDuplicate("uploads", "insertOne", {
      uploads: winnerHarness.documents("uploads"),
      audit_events: winnerHarness.documents("audit_events"),
    })
    const changed = await createUploadCoordinator(
      changedHarness
    ).createUploadIntent(
      uploadTestContext(),
      intentCommand({ filename: "different-avatar.png" })
    )
    expect(changed).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "IDEMPOTENCY_CONFLICT" },
    })
    expect(changedHarness.transactionCount()).toBe(2)
    expect(changedHarness.documents("uploads")).toHaveLength(1)
    expect(changedHarness.documents("audit_events")).toHaveLength(1)
  })

  it("replays the original intent result after root evolution and conflicts on changed reuse", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const command = intentCommand()
    const first = await coordinator.createUploadIntent(
      uploadTestContext(),
      command
    )
    const uploadId = transactionValue(first).uploadId
    transactionValue(
      await coordinator.bindUploadSourceObject(uploadTestContext(), {
        uploadId,
        expectedUploadVersion: 1,
        bindingOperationId: BINDING_OPERATION_ID,
      })
    )
    runtimeBoundary.resolveRuntime.mockRejectedValue(
      new Error("authority must not be re-resolved for replay")
    )

    const replay = await coordinator.createUploadIntent(
      uploadTestContext(),
      command
    )
    const changed = await coordinator.createUploadIntent(
      uploadTestContext(),
      intentCommand({ filename: "changed-avatar.png" })
    )

    expect(replay).toEqual(first)
    expect(replay).toMatchObject({ ok: true, value: { uploadId, version: 1 } })
    expect(changed).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "IDEMPOTENCY_CONFLICT" },
    })
    expect(harness.documents("uploads")).toHaveLength(1)
    expect(
      mapUploadDocumentToRecord(harness.documents("uploads")[0])
    ).toMatchObject({
      uploadId,
      state: "OBJECT_RECEIVED",
      version: 2,
    })
    expect(harness.documents("audit_events")).toHaveLength(2)
  })

  it("converges concurrent exact intents and rejects concurrent changed reuse", async () => {
    {
      const harness = createUploadTestHarness()
      const coordinator = createUploadCoordinator(harness)
      const command = intentCommand()
      const results = await Promise.all([
        coordinator.createUploadIntent(uploadTestContext(), command),
        coordinator.createUploadIntent(uploadTestContext(), command),
      ])

      expect(results[0]).toEqual(results[1])
      expect(results[0]).toMatchObject({ ok: true, value: { version: 1 } })
      expect(harness.documents("uploads")).toHaveLength(1)
      expect(harness.documents("audit_events")).toHaveLength(1)
    }

    {
      const harness = createUploadTestHarness()
      const coordinator = createUploadCoordinator(harness)
      const results = await Promise.all([
        coordinator.createUploadIntent(uploadTestContext(), intentCommand()),
        coordinator.createUploadIntent(
          uploadTestContext(),
          intentCommand({ declaredSizeBytes: 256 })
        ),
      ])

      expect(results.filter((result) => result.ok)).toHaveLength(1)
      expect(results.filter((result) => !result.ok)[0]).toMatchObject({
        failure: { code: "IDEMPOTENCY_CONFLICT" },
      })
      expect(harness.documents("uploads")).toHaveLength(1)
      expect(harness.documents("audit_events")).toHaveLength(1)
    }
  })

  it("replays original decision identity after finalization and conflicts on changed reuse", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const scanning = await reachScanning(coordinator)
    const command = safeDecision(
      scanning.uploadId,
      scanning.attemptId,
      scanning.leaseId
    )
    const first = await coordinator.acceptUploadDecision(
      uploadTestContext(),
      command
    )
    transactionValue(first)
    transactionValue(
      await coordinator.evaluateUploadForApproval(uploadTestContext(), {
        uploadId: scanning.uploadId,
        expectedUploadVersion: 6,
      })
    )
    transactionValue(
      await coordinator.finalizeUploadTargets(uploadTestContext(), {
        uploadId: scanning.uploadId,
        expectedUploadVersion: 7,
        finalizationOperationId: FINALIZATION_OPERATION_ID,
      })
    )
    runtimeBoundary.resolveRuntime.mockRejectedValue(
      new Error("authority must not be re-resolved for replay")
    )
    runtimeBoundary.resolveDecision.mockRejectedValue(
      new Error("provider must not be re-resolved for replay")
    )

    const replay = await coordinator.acceptUploadDecision(
      uploadTestContext(),
      command
    )
    const changed = await coordinator.acceptUploadDecision(
      uploadTestContext(),
      safeDecision(scanning.uploadId, scanning.attemptId, scanning.leaseId, {
        result: "REJECTED",
        reasonCode: "MALWARE_FOUND",
      })
    )

    expect(replay).toEqual(first)
    expect(replay).toMatchObject({
      ok: true,
      value: { acceptedOrder: 1, governanceEpoch: 1, uploadVersion: 6 },
    })
    expect(changed).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "IDEMPOTENCY_CONFLICT" },
    })
    expect(harness.documents("upload_decisions")).toHaveLength(1)
    expect(
      mapUploadDocumentToRecord(harness.documents("uploads")[0])
    ).toMatchObject({
      state: "FINALIZED",
      version: 8,
      acceptedOrderWatermark: 1,
    })
    expect(harness.documents("audit_events")).toHaveLength(8)
  })

  it("converges concurrent exact decisions to one accepted order", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const scanning = await reachScanning(coordinator)
    const command = safeDecision(
      scanning.uploadId,
      scanning.attemptId,
      scanning.leaseId
    )

    const results = await Promise.all([
      coordinator.acceptUploadDecision(uploadTestContext(), command),
      coordinator.acceptUploadDecision(uploadTestContext(), command),
    ])

    expect(results[0]).toEqual(results[1])
    expect(results[0]).toMatchObject({
      ok: true,
      value: { acceptedOrder: 1, governanceEpoch: 1, uploadVersion: 6 },
    })
    expect(harness.documents("upload_decisions")).toHaveLength(1)
    expect(
      mapUploadDocumentToRecord(harness.documents("uploads")[0])
    ).toMatchObject({
      state: "SCAN_CLEAN",
      version: 6,
      acceptedOrderWatermark: 1,
    })
    expect(harness.documents("audit_events")).toHaveLength(6)
  })

  it("accepts one concurrent decision and conflicts the changed reuse", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const scanning = await reachScanning(coordinator)
    const safe = safeDecision(
      scanning.uploadId,
      scanning.attemptId,
      scanning.leaseId
    )
    const rejected = safeDecision(
      scanning.uploadId,
      scanning.attemptId,
      scanning.leaseId,
      { result: "REJECTED", reasonCode: "MALWARE_FOUND" }
    )

    const results = await Promise.all([
      coordinator.acceptUploadDecision(uploadTestContext(), safe),
      coordinator.acceptUploadDecision(uploadTestContext(), rejected),
    ])

    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)[0]).toMatchObject({
      failure: { code: "IDEMPOTENCY_CONFLICT" },
    })
    expect(harness.documents("upload_decisions")).toHaveLength(1)
    expect(
      mapUploadDocumentToRecord(harness.documents("uploads")[0])
    ).toMatchObject({
      version: 6,
      acceptedOrderWatermark: 1,
    })
    expect(harness.documents("audit_events")).toHaveLength(6)
  })

  it("maps raw Mongo read and write failures to bounded outcomes", async () => {
    for (const operation of ["findOne", "insertOne"] as const) {
      const harness = createUploadTestHarness()
      harness.failNext("uploads", operation)
      const result = await createUploadCoordinator(harness).createUploadIntent(
        uploadTestContext(),
        intentCommand({ idempotencyKey: `intent-driver-${operation}-001` })
      )

      expect(result).toMatchObject({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        failure: { code: "UNAVAILABLE" },
      })
      expect(JSON.stringify(result)).not.toContain("secret internals")
      expect(JSON.stringify(result)).not.toContain("uploads")
      expect(harness.documents("uploads")).toHaveLength(0)
      expect(harness.documents("audit_events")).toHaveLength(0)
    }
  })
})

describe("P3.2D unknown-commit idempotency", () => {
  it("rejects non-system context and invalid IDs at the decision-authority read boundary", async () => {
    const repository = createUploadRepository({ db: {} as never })
    await expect(
      repository.readSystemGovernanceDecisions(
        {} as never,
        ATOMIC_UPLOAD_ID
      )
    ).rejects.toThrow()
    const context = bindTransactionalSystemWorkerRepositoryContext(
      atomicSystemContext(),
      { inTransaction: () => true } as unknown as ClientSession,
      createRepositoryTransactionAttemptIdentity()
    )
    await expect(
      repository.readSystemGovernanceDecisions(context, "NOT-A-UUID")
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    await expect(
      repository.readCurrentServiceMediaIntegrityDecisionAuthority(
        context,
        "NOT-A-UUID"
      )
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
  })

  it("rereads one source-event digest without duplicating malware attempt authority", async () => {
    const before = atomicRoot()
    const claim = Object.freeze({
      attemptId: "91000000-0000-4000-8000-000000000001",
      claimReceiptDigest: "4".repeat(64),
    })
    const after = atomicRoot({
      state: "SCANNING",
      version: 5,
      currentScanAttempt: claim,
    })
    const auditEvent = atomicRootAudit(before, after)
    const readSystemUploadRoot = vi
      .fn()
      .mockResolvedValueOnce(repositorySuccess(before))
      .mockResolvedValue(repositorySuccess(after))
    const claimServiceMediaMalwareScan = vi
      .fn()
      .mockResolvedValue(repositorySuccess({ root: after, claim }))
    const appendRootAudit = vi
      .fn()
      .mockResolvedValue(repositorySuccess(undefined))
    const findRootAuditBySourceEvent = vi
      .fn()
      .mockResolvedValue(repositorySuccess(auditEvent))
    const transaction = unknownCommitThenReconcileRunner()
    const repository = new ServiceMediaGovernanceMongoRepositories(
      {
        readSystemUploadRoot,
        claimServiceMediaMalwareScan,
      } as never,
      {} as never,
      { appendRootAudit, findRootAuditBySourceEvent } as never,
      transaction.runner
    )

    const outcome = await repository.claimMalware(atomicSystemContext(), {
      command: { uploadId: ATOMIC_UPLOAD_ID } as never,
      audit: auditEvent as never,
    })

    expect(outcome).toEqual({ ok: true, value: { root: after, claim } })
    expect(transaction.calls()).toBe(2)
    expect(claimServiceMediaMalwareScan).toHaveBeenCalledOnce()
    expect(appendRootAudit).toHaveBeenCalledOnce()
    expect(findRootAuditBySourceEvent).toHaveBeenCalledOnce()
    expect(findRootAuditBySourceEvent).toHaveBeenCalledWith(
      expect.anything(),
      { sourceEventDigest: ATOMIC_SOURCE_EVENT_DIGEST }
    )
    expect(readSystemUploadRoot).toHaveBeenCalledTimes(2)
  })

  it.each([
    ["action", { actionCode: "upload.scan.lease.reclaimed" }],
    ["reason", { publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE" }],
    ["purpose fact", { purpose: "portfolio_asset" }],
    ["root pair", { governanceEpoch: 1 }],
    ["timestamp", { occurredAt: new Date(NOW.getTime() + 2_000) }],
  ] as const)("rejects a forged malware root-audit %s", async (_label, forged) => {
    const before = atomicRoot()
    const claimedAt = new Date(NOW.getTime() + 1_000)
    const claim = Object.freeze({
      attemptId: "91000000-0000-4000-8000-000000000011",
      claimReceiptDigest: "4".repeat(64),
    })
    const after = atomicRoot({
      state: "SCANNING",
      version: 5,
      currentScanAttempt: claim,
      updatedAt: claimedAt,
    })
    const auditEvent = Object.freeze({
      ...atomicRootAudit(before, after),
      ...forged,
    })
    const appendRootAudit = vi.fn()
    const repository = new ServiceMediaGovernanceMongoRepositories(
      {
        readSystemUploadRoot: vi
          .fn()
          .mockResolvedValue(repositorySuccess(before)),
        claimServiceMediaMalwareScan: vi
          .fn()
          .mockResolvedValue(repositorySuccess({ root: after, claim })),
      } as never,
      {} as never,
      { appendRootAudit } as never,
      successfulAtomicRunner
    )

    const outcome = await repository.claimMalware(atomicSystemContext(), {
      command: { uploadId: ATOMIC_UPLOAD_ID } as never,
      audit: auditEvent as never,
    })

    expect(outcome).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(appendRootAudit).not.toHaveBeenCalled()
  })

  it.each([
    ["action", { actionCode: "upload.governance_work.lease_reclaimed" }],
    ["owner", { ownerUserId: "forged-owner" }],
    ["root pair", { rootVersion: 5 }],
    ["result evidence", { normalizedEvidenceDigest: "f".repeat(64) }],
    ["timestamp", { occurredAt: new Date(NOW.getTime() + 2_000) }],
  ] as const)("rejects a forged governance-work claim audit %s", async (_label, forged) => {
    const before = atomicWork({
      status: "PENDING",
      version: 1,
      activeLease: null,
    })
    const claimedAt = new Date(NOW.getTime() + 1_000)
    const activeLease = Object.freeze({
      attemptNumber: 1,
      claimReceiptDigest: "3".repeat(64),
    })
    const after = atomicWork({
      ...before,
      status: "LEASED",
      version: 2,
      activeLease,
      updatedAt: claimedAt,
    })
    const root = atomicRoot()
    const auditEvent = Object.freeze({
      ...atomicWorkAudit(before, after, "d".repeat(64), {
        actionCode: "upload.governance_work.claimed",
      }),
      ...forged,
    })
    const append = vi.fn()
    const repository = new ServiceMediaGovernanceMongoRepositories(
      {
        readSystemUploadRoot: vi
          .fn()
          .mockResolvedValue(repositorySuccess(root)),
      } as never,
      {
        getById: vi.fn().mockResolvedValue(repositorySuccess(before)),
        claim: vi.fn().mockResolvedValue(repositorySuccess(after)),
      } as never,
      { append } as never,
      successfulAtomicRunner
    )

    const outcome = await repository.claimWork(atomicSystemContext(), {
      command: { workId: ATOMIC_WORK_ID } as never,
      audit: auditEvent as never,
    })

    expect(outcome).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(append).not.toHaveBeenCalled()
  })

  it("recovers a committed malware decision without inserting duplicate authority", async () => {
    const high = await runHighMalwareResult("MALWARE_DETECTED")
    const call = high.commitMalwareResult.mock.calls[0]!
    const context = call[0] as ReturnType<typeof atomicSystemContext>
    const atomic = call[1]
    const decision = atomic.command.acceptedDecision!
    const before = high.root
    const after: UploadRecordV7 = Object.freeze({
      ...before,
      state: "REJECTED",
      version: decision.acceptedUploadVersion,
      governanceEpoch: decision.governanceEpoch,
      acceptedOrderWatermark: decision.acceptedOrder,
      effectiveDecisionCount: 1,
      effectiveDecisionSetDigest: digestDecisionSet([decision]),
      currentScanAttempt: null,
      scanAttemptReceipts: Object.freeze([atomic.command.attemptReceipt]),
      publicReasonCode: "UPLOAD_REJECTED",
      firstRejectedAt: atomic.command.committedAt,
      updatedAt: atomic.command.committedAt,
    })
    const auditEvent = atomic.rootAudit
    const readSystemUploadRoot = vi
      .fn()
      .mockResolvedValueOnce(repositorySuccess(before))
      .mockResolvedValue(repositorySuccess(after))
    const commitServiceMediaMalwareResult = vi
      .fn()
      .mockResolvedValue(
        repositorySuccess({ root: after, decisionId: decision.decisionId })
      )
    const readSystemGovernanceDecisions = vi
      .fn()
      .mockResolvedValue(repositorySuccess([decision]))
    const appendRootAudit = vi
      .fn()
      .mockResolvedValue(repositorySuccess(undefined))
    const findRootAuditBySourceEvent = vi
      .fn()
      .mockResolvedValue(repositorySuccess(auditEvent))
    const transaction = unknownCommitThenReconcileRunner()
    const repository = new ServiceMediaGovernanceMongoRepositories(
      {
        readSystemUploadRoot,
        commitServiceMediaMalwareResult,
        readSystemGovernanceDecisions,
      } as never,
      {} as never,
      { appendRootAudit, findRootAuditBySourceEvent } as never,
      transaction.runner
    )

    const outcome = await repository.commitMalwareResult(
      context,
      {
        command: atomic.command,
        rootAudit: auditEvent,
      }
    )

    expect(outcome).toEqual({
      ok: true,
      value: { root: after, nextWork: null, decisionId: decision.decisionId },
    })
    expect(transaction.calls()).toBe(2)
    expect(commitServiceMediaMalwareResult).toHaveBeenCalledOnce()
    expect(readSystemGovernanceDecisions).toHaveBeenCalledOnce()
    expect(appendRootAudit).toHaveBeenCalledOnce()
    expect(findRootAuditBySourceEvent).toHaveBeenCalledWith(
      expect.anything(),
      { sourceEventDigest: auditEvent.sourceEventDigest }
    )
  })

  it("recovers the exact malware-SAFE two-link root and work composition", async () => {
    const fixture = await atomicMalwareSafeCompositionFixture()
    const { context, atomic, before, clean, queued, decision, work } = fixture
    const nextWork = atomic.nextWork!
    const scanAudit = atomic.rootAudit
    const queueAudit = nextWork.rootAudit
    const workAudit = nextWork.audit
    const readSystemUploadRoot = vi
      .fn()
      .mockResolvedValueOnce(repositorySuccess(before))
      .mockResolvedValue(repositorySuccess(queued))
    const commitServiceMediaMalwareResult = vi
      .fn()
      .mockResolvedValue(
        repositorySuccess({ root: clean, decisionId: decision.decisionId })
      )
    const queueServiceMediaIntegrityWork = vi
      .fn()
      .mockResolvedValue(repositorySuccess(queued))
    const enqueueWork = vi.fn().mockResolvedValue(repositorySuccess(work))
    const getById = vi.fn().mockResolvedValue(repositorySuccess(work))
    const readSystemGovernanceDecisions = vi
      .fn()
      .mockResolvedValue(repositorySuccess([decision]))
    const appendRootAudit = vi
      .fn()
      .mockResolvedValue(repositorySuccess(undefined))
    const append = vi.fn().mockResolvedValue(repositorySuccess(undefined))
    const findRootAuditBySourceEvent = vi.fn(
      async (
        _context: unknown,
        query: Readonly<{ sourceEventDigest: string }>
      ) =>
        repositorySuccess(
          query.sourceEventDigest === scanAudit.sourceEventDigest
            ? scanAudit
            : query.sourceEventDigest === queueAudit.sourceEventDigest
              ? queueAudit
              : null
        )
    )
    const findBySourceEvent = vi
      .fn()
      .mockResolvedValue(repositorySuccess(workAudit))
    const transaction = unknownCommitThenReconcileRunner()
    const repository = new ServiceMediaGovernanceMongoRepositories(
      {
        readSystemUploadRoot,
        commitServiceMediaMalwareResult,
        queueServiceMediaIntegrityWork,
        readSystemGovernanceDecisions,
      } as never,
      { enqueue: enqueueWork, getById } as never,
      {
        appendRootAudit,
        append,
        findRootAuditBySourceEvent,
        findBySourceEvent,
      } as never,
      transaction.runner
    )

    const outcome = await repository.commitMalwareResult(
      context,
      {
        command: atomic.command,
        nextWork,
        rootAudit: scanAudit,
      }
    )

    expect(outcome).toEqual({
      ok: true,
      value: {
        root: queued,
        nextWork: work,
        decisionId: decision.decisionId,
      },
    })
    expect(decision).toMatchObject({
      acceptedUploadVersion: clean.version,
      governanceEpoch: clean.governanceEpoch,
    })
    expect(queueServiceMediaIntegrityWork).toHaveBeenCalledOnce()
    expect(enqueueWork).toHaveBeenCalledOnce()
    expect(appendRootAudit).toHaveBeenCalledTimes(2)
    expect(appendRootAudit.mock.calls.map((call) => call[1])).toEqual([
      scanAudit,
      queueAudit,
    ])
    expect(append).toHaveBeenCalledWith(expect.anything(), workAudit)
    expect(appendRootAudit.mock.invocationCallOrder[0]).toBeLessThan(
      appendRootAudit.mock.invocationCallOrder[1]!
    )
    expect(appendRootAudit.mock.invocationCallOrder[1]).toBeLessThan(
      append.mock.invocationCallOrder[0]!
    )
    expect(findRootAuditBySourceEvent).toHaveBeenCalledTimes(2)
    expect(
      findRootAuditBySourceEvent.mock.calls.map(
        (call) => call[1].sourceEventDigest
      )
    ).toEqual([scanAudit.sourceEventDigest, queueAudit.sourceEventDigest])
    expect(findBySourceEvent).toHaveBeenCalledOnce()
    expect(readSystemGovernanceDecisions).toHaveBeenCalledOnce()
    expect(transaction.calls()).toBe(2)
  })

  it.each([
    "ordered watermark",
    "receipt evidence digest",
    "archived claim evidence",
  ] as const)("rejects stale queue authority from %s", async (variant) => {
    const fixture = await atomicMalwareSafeCompositionFixture()
    const receipt = fixture.clean.scanAttemptReceipts.at(-1)!
    const current: UploadRecordV7 =
      variant === "ordered watermark"
        ? Object.freeze({
            ...fixture.clean,
            acceptedOrderWatermark: fixture.clean.acceptedOrderWatermark + 1,
          })
        : variant === "receipt evidence digest"
          ? Object.freeze({
              ...fixture.clean,
              scanAttemptReceipts: Object.freeze([
                Object.freeze({
                  ...receipt,
                  normalizedEvidenceDigest: "f".repeat(64),
                }),
              ]),
            })
          : Object.freeze({
              ...fixture.clean,
              scanAttemptReceipts: Object.freeze([
                Object.freeze({
                  ...receipt,
                  claim: Object.freeze({
                    ...receipt.claim,
                    sourceObjectVersion: `${receipt.claim.sourceObjectVersion}-forged`,
                  }),
                }),
              ]),
            })
    const repository = createUploadRepository({ db: {} as never })
    vi.spyOn(repository, "readSystemUploadRoot").mockResolvedValue(
      repositorySuccess(current)
    )
    vi.spyOn(repository, "readSystemGovernanceDecisions").mockResolvedValue(
      repositorySuccess([fixture.decision])
    )
    const transaction = bindTransactionalSystemWorkerRepositoryContext(
      fixture.context,
      { inTransaction: () => true } as unknown as ClientSession,
      createRepositoryTransactionAttemptIdentity()
    )

    const outcome = await repository.queueServiceMediaIntegrityWork(
      transaction,
      Object.freeze({
        uploadId: current.uploadId,
        expectedRootVersion: current.version,
        expectedGovernanceEpoch: current.governanceEpoch,
        expectedMalwareDecisionId: fixture.decision.decisionId,
        queuedAt: new Date(current.updatedAt.getTime() + 1_000),
      })
    )

    expect(outcome).toMatchObject({
      ok: false,
      code: "VERSION_CONFLICT",
    })
  })

  it("rejects a malware commit when pre-commit history disagrees with the root digest", async () => {
    const fixture = await atomicMalwareSafeCompositionFixture()
    const current: UploadRecordV7 = Object.freeze({
      ...fixture.before,
      effectiveDecisionSetDigest: "f".repeat(64),
    })
    const repository = createUploadRepository({ db: {} as never })
    vi.spyOn(repository, "readSystemUploadRoot").mockResolvedValue(
      repositorySuccess(current)
    )
    vi.spyOn(repository, "readSystemGovernanceDecisions").mockResolvedValue(
      repositorySuccess([])
    )
    const transaction = bindTransactionalSystemWorkerRepositoryContext(
      fixture.context,
      { inTransaction: () => true } as unknown as ClientSession,
      createRepositoryTransactionAttemptIdentity()
    )

    const outcome = await repository.commitServiceMediaMalwareResult(
      transaction,
      fixture.atomic.command
    )

    expect(current.acceptedOrderWatermark).toBe(0)
    expect(current.effectiveDecisionCount).toBe(0)
    expect(current.effectiveDecisionSetDigest).not.toBe(
      EMPTY_UPLOAD_DECISION_SET_DIGEST
    )
    expect(outcome).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
  })

  it.each([
    ["request", { requestId: "forged-request" }],
    ["correlation", { correlationId: "forged-correlation" }],
    ["command", { commandDigest: "f".repeat(64) }],
    ["timestamp", { createdAt: new Date(NOW.getTime() + 10_000) }],
  ] as const)("rejects malware decision %s authority drift", async (_label, drift) => {
    const fixture = await atomicMalwareSafeCompositionFixture()
    const current: UploadRecordV7 = Object.freeze({
      ...fixture.before,
      effectiveDecisionSetDigest: EMPTY_UPLOAD_DECISION_SET_DIGEST,
    })
    const repository = createUploadRepository({ db: {} as never })
    vi.spyOn(repository, "readSystemUploadRoot").mockResolvedValue(
      repositorySuccess(current)
    )
    vi.spyOn(repository, "readSystemGovernanceDecisions").mockResolvedValue(
      repositorySuccess([])
    )
    const transaction = bindTransactionalSystemWorkerRepositoryContext(
      fixture.context,
      { inTransaction: () => true } as unknown as ClientSession,
      createRepositoryTransactionAttemptIdentity()
    )
    const command = Object.freeze({
      ...fixture.atomic.command,
      acceptedDecision: Object.freeze({
        ...fixture.decision,
        ...drift,
      }),
    })

    const outcome = await repository.commitServiceMediaMalwareResult(
      transaction,
      command
    )

    expect(outcome).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
  })

  it.each([
    ["provider", { providerCode: "forged-media-integrity" }],
    ["policy", { policyDigest: "f".repeat(64) }],
  ] as const)("rejects a forged MEDIA_INTEGRITY enqueue %s tuple", async (_label, forged) => {
    const fixture = await atomicMalwareSafeCompositionFixture()
    const nextWork = fixture.atomic.nextWork!
    const enqueue = vi.fn()
    const appendRootAudit = vi.fn()
    const append = vi.fn()
    const repository = new ServiceMediaGovernanceMongoRepositories(
      {
        readSystemUploadRoot: vi
          .fn()
          .mockResolvedValue(repositorySuccess(fixture.before)),
        commitServiceMediaMalwareResult: vi.fn().mockResolvedValue(
          repositorySuccess({
            root: fixture.clean,
            decisionId: fixture.decision.decisionId,
          })
        ),
        queueServiceMediaIntegrityWork: vi
          .fn()
          .mockResolvedValue(repositorySuccess(fixture.queued)),
      } as never,
      { enqueue } as never,
      { appendRootAudit, append } as never,
      successfulAtomicRunner
    )

    const outcome = await repository.commitMalwareResult(fixture.context, {
      ...fixture.atomic,
      nextWork: Object.freeze({
        ...nextWork,
        input: Object.freeze({ ...nextWork.input, ...forged }),
      }),
    })

    expect(outcome).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(enqueue).not.toHaveBeenCalled()
    expect(appendRootAudit).not.toHaveBeenCalled()
    expect(append).not.toHaveBeenCalled()
  })

  it.each(["decision authority", "archived root authority"] as const)(
    "does not reconcile an unknown malware commit with forged %s",
    async (variant) => {
      const fixture = await atomicMalwareSafeCompositionFixture()
      const receipt = fixture.queued.scanAttemptReceipts.at(-1)!
      const reconciledRoot: UploadRecordV7 =
        variant === "archived root authority"
          ? Object.freeze({
              ...fixture.queued,
              sourceManifest: Object.freeze({
                ...fixture.queued.sourceManifest!,
                objectVersion: `${fixture.queued.sourceManifest!.objectVersion}-forged`,
              }),
              scanAttemptReceipts: Object.freeze([
                Object.freeze({
                  ...receipt,
                  claim: Object.freeze({
                    ...receipt.claim,
                    sourceObjectVersion: `${receipt.claim.sourceObjectVersion}-forged`,
                  }),
                }),
              ]),
              holdEpoch: fixture.queued.holdEpoch + 1,
              retention: Object.freeze({
                ...fixture.queued.retention,
                retentionPolicyDigest: "f".repeat(64),
              }),
            })
          : fixture.queued
      const reconciledDecision =
        variant === "decision authority"
          ? Object.freeze({
              ...fixture.decision,
              providerCode: "forged-malware-authority",
            })
          : fixture.decision
      const readSystemUploadRoot = vi
        .fn()
        .mockResolvedValueOnce(repositorySuccess(fixture.before))
        .mockResolvedValue(repositorySuccess(reconciledRoot))
      const findRootAuditBySourceEvent = vi.fn(
        async (
          _context: unknown,
          query: Readonly<{ sourceEventDigest: string }>
        ) =>
          repositorySuccess(
            query.sourceEventDigest === fixture.atomic.rootAudit.sourceEventDigest
              ? fixture.atomic.rootAudit
              : fixture.atomic.nextWork!.rootAudit
          )
      )
      const transaction = unknownCommitThenReconcileRunner()
      const repository = new ServiceMediaGovernanceMongoRepositories(
        {
          readSystemUploadRoot,
          commitServiceMediaMalwareResult: vi.fn().mockResolvedValue(
            repositorySuccess({
              root: fixture.clean,
              decisionId: fixture.decision.decisionId,
            })
          ),
          queueServiceMediaIntegrityWork: vi
            .fn()
            .mockResolvedValue(repositorySuccess(fixture.queued)),
          readSystemGovernanceDecisions: vi
            .fn()
            .mockResolvedValue(repositorySuccess([reconciledDecision])),
        } as never,
        {
          enqueue: vi.fn().mockResolvedValue(repositorySuccess(fixture.work)),
          getById: vi.fn().mockResolvedValue(repositorySuccess(fixture.work)),
        } as never,
        {
          appendRootAudit: vi
            .fn()
            .mockResolvedValue(repositorySuccess(undefined)),
          append: vi.fn().mockResolvedValue(repositorySuccess(undefined)),
          findRootAuditBySourceEvent,
          findBySourceEvent: vi
            .fn()
            .mockResolvedValue(repositorySuccess(fixture.atomic.nextWork!.audit)),
        } as never,
        transaction.runner
      )

      const outcome = await repository.commitMalwareResult(
        fixture.context,
        fixture.atomic
      )

      expect(outcome).toMatchObject({
        ok: false,
        code: "UNKNOWN_COMMIT_RESULT",
      })
      expect(transaction.calls()).toBe(2)
      expect(findRootAuditBySourceEvent).toHaveBeenCalledTimes(2)
    }
  )

  it("recovers one staged target without duplicating target authority", async () => {
    const target = atomicFakeDerivativeTarget()
    const decisionSetDigest = "5".repeat(64)
    const root = atomicRoot({
      purpose: "service_media",
      state: "APPROVED",
      effectiveDecisionCount: 4,
      effectiveDecisionSetDigest: decisionSetDigest,
      governanceSeal: Object.freeze({ schemaVersion: 3 }),
      governanceSealStatus: "CURRENT",
      sourceManifest: Object.freeze({
        manifestDigest: SOURCE_DIGEST,
        objectVersion: "v1",
        checksumDigest: ATOMIC_SOURCE_SHA,
        actualSizeBytes: 128,
        storageProvider: "TEST_FAKE",
      }),
    })
    const before = atomicWork()
    const after = atomicWork({
      version: 3,
      stagedTargetDisposition: "ACTIVE_PRIVATE",
      stagedTargets: Object.freeze([target]),
    })
    const sourceEventDigest = "f".repeat(64)
    const auditEvent = Object.freeze({
      ...atomicWorkAudit(before, after, sourceEventDigest, {
        technicalVariant: target.variant,
        targetMaximumWidth: target.targetMaximumWidth,
        targetManifestDigest: target.manifestDigest,
        immutableObjectProofDigest: target.immutableObjectProof.proofDigest,
        reconciliationOutcome: "CREATED_PROVEN",
      }),
    })
    const getById = vi
      .fn()
      .mockResolvedValueOnce(repositorySuccess(before))
      .mockResolvedValue(repositorySuccess(after))
    const stageDerivativeTarget = vi
      .fn()
      .mockResolvedValue(repositorySuccess(after))
    const append = vi.fn().mockResolvedValue(repositorySuccess(undefined))
    const findBySourceEvent = vi
      .fn()
      .mockResolvedValue(repositorySuccess(auditEvent))
    const transaction = unknownCommitThenReconcileRunner()
    const readSystemUploadRoot = vi
      .fn()
      .mockResolvedValue(repositorySuccess(root))
    const readCurrentServiceMediaIntegrityDecisionAuthority = vi
      .fn()
      .mockResolvedValue(
        repositorySuccess({
          authorityMode: "TEST_FAKE",
          decoderFingerprintDigest: "8".repeat(64),
          effectiveDecisionCount: 4,
          effectiveDecisionSetDigest: decisionSetDigest,
        })
      )
    const repository = new ServiceMediaGovernanceMongoRepositories(
      {
        readSystemUploadRoot,
        readCurrentServiceMediaIntegrityDecisionAuthority,
      } as never,
      { getById, stageDerivativeTarget } as never,
      { append, findBySourceEvent } as never,
      transaction.runner
    )

    const outcome = await repository.stageTarget(atomicSystemContext(), {
      work: { workId: ATOMIC_WORK_ID } as never,
      target,
      reconciliationOutcome: "CREATED_PROVEN",
      authorityMode: "TEST_FAKE",
      decoderFingerprintDigest: "8".repeat(64),
      authorizedTarget: null,
      audit: auditEvent as never,
    })

    expect(outcome).toEqual({ ok: true, value: after })
    expect(transaction.calls()).toBe(2)
    expect(stageDerivativeTarget).toHaveBeenCalledOnce()
    expect(append).toHaveBeenCalledOnce()
    expect(findBySourceEvent).toHaveBeenCalledOnce()
    expect(findBySourceEvent).toHaveBeenCalledWith(expect.anything(), {
      sourceSystem: auditEvent.sourceSystem,
      sourceEventDigest,
    })
    expect(getById).toHaveBeenCalledTimes(2)
    expect((outcome.ok && outcome.value.stagedTargets) || []).toHaveLength(1)
  })

  it.each([
    ["caller-selected fingerprint", "TEST_FAKE" as const, "4".repeat(64)],
    ["hybrid authority mode", "PRODUCTION" as const, "8".repeat(64)],
  ])(
    "rejects %s before a derivative target can be persisted",
    async (_case, authorityMode, decoderFingerprintDigest) => {
      const before = atomicWork()
      const decisionSetDigest = "5".repeat(64)
      const root = atomicRoot({
        purpose: "service_media",
        state: "APPROVED",
        effectiveDecisionCount: 4,
        effectiveDecisionSetDigest: decisionSetDigest,
        governanceSeal: Object.freeze({ schemaVersion: 3 }),
        governanceSealStatus: "CURRENT",
        sourceManifest: Object.freeze({
          manifestDigest: SOURCE_DIGEST,
          objectVersion: "v1",
          checksumDigest: ATOMIC_SOURCE_SHA,
          actualSizeBytes: 128,
          storageProvider: "TEST_FAKE",
        }),
      })
      const stageDerivativeTarget = vi.fn()
      const append = vi.fn()
      const repository = new ServiceMediaGovernanceMongoRepositories(
        {
          readSystemUploadRoot: vi
            .fn()
            .mockResolvedValue(repositorySuccess(root)),
          readCurrentServiceMediaIntegrityDecisionAuthority: vi
            .fn()
            .mockResolvedValue(
              repositorySuccess({
                authorityMode: "TEST_FAKE",
                decoderFingerprintDigest: "8".repeat(64),
                effectiveDecisionCount: 4,
                effectiveDecisionSetDigest: decisionSetDigest,
              })
            ),
        } as never,
        {
          getById: vi.fn().mockResolvedValue(repositorySuccess(before)),
          stageDerivativeTarget,
        } as never,
        { append } as never,
        unknownCommitThenReconcileRunner().runner
      )

      const outcome = await repository.stageTarget(atomicSystemContext(), {
        work: { workId: ATOMIC_WORK_ID } as never,
        target: atomicFakeDerivativeTarget(),
        reconciliationOutcome: "CREATED_PROVEN",
        authorityMode,
        decoderFingerprintDigest,
        authorizedTarget: null,
        audit: {} as never,
      })

      expect(outcome).toMatchObject({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        failure: { code: "VALIDATION_FAILED" },
      })
      expect(stageDerivativeTarget).not.toHaveBeenCalled()
      expect(append).not.toHaveBeenCalled()
    }
  )

  it("rejects an unbranded production R2 slot before durable staging", async () => {
    const fixture = await atomicProductionDerivativeTarget()
    expect(isLocallyAuthorizedR2DerivativeTargetV1(fixture.authority)).toBe(true)
    const forged = Object.freeze({
      ...fixture.authority,
      immutableObjectProof: Object.freeze({
        ...fixture.authority.immutableObjectProof,
      }),
    })
    expect(isLocallyAuthorizedR2DerivativeTargetV1(forged)).toBe(false)

    const result = await runAtomicProductionStage(fixture, forged)

    expect(result.outcome).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(result.stageDerivativeTarget).not.toHaveBeenCalled()
    expect(result.append).not.toHaveBeenCalled()
  })

  it("accepts one exact locally branded production R2 slot", async () => {
    const fixture = await atomicProductionDerivativeTarget()
    expect(isLocallyAuthorizedR2DerivativeTargetV1(fixture.authority)).toBe(true)

    const result = await runAtomicProductionStage(
      fixture,
      fixture.authority
    )

    expect(result.outcome).toMatchObject({ ok: true })
    expect(result.stageDerivativeTarget).toHaveBeenCalledOnce()
    expect(result.append).toHaveBeenCalledOnce()
  })

  it("CAS-replaces only a freshly re-proven monotonic production proof and audits it as staged", async () => {
    const bytes = Uint8Array.from({ length: 64 }, () => 11)
    const first = await atomicProductionDerivativeTarget(undefined, 0, {
      bytes,
      verifiedAt: NOW,
    })
    const refreshed = await atomicProductionDerivativeTarget(undefined, 0, {
      bytes,
      verifiedAt: new Date(NOW.getTime() + 1_000),
    })
    const claimed = claimedAtomicProductionWork(first)
    const initiallyStaged = uploadValue(
      claimed.repository.stageDerivativeTarget(
        claimed.mutation(claimed.claimed.version, 1_000),
        first.target
      )
    )
    const replaced = uploadValue(
      claimed.repository.stageDerivativeTarget(
        claimed.mutation(initiallyStaged.version, 2_000),
        refreshed.target
      )
    )

    expect(replaced.version).toBe(initiallyStaged.version + 1)
    expect(replaced.stagedTargets).toEqual([refreshed.target])
    expect(refreshed.target).toMatchObject({
      objectKey: first.target.objectKey,
      objectVersion: first.target.objectVersion,
      checksumDigest: first.target.checksumDigest,
      actualSizeBytes: first.target.actualSizeBytes,
      transformParametersDigest: first.target.transformParametersDigest,
      variant: first.target.variant,
      targetMaximumWidth: first.target.targetMaximumWidth,
      immutableObjectProof: {
        storageEntityTag:
          first.target.immutableObjectProof.storageEntityTag,
      },
    })
    expect(refreshed.target.manifestDigest).not.toBe(
      first.target.manifestDigest
    )
    expect(refreshed.target.immutableObjectProof.proofDigest).not.toBe(
      first.target.immutableObjectProof.proofDigest
    )

    const audited = await runAtomicProductionStage(
      refreshed,
      refreshed.authority,
      {},
      first.target
    )
    expect(audited.outcome).toMatchObject({ ok: true })
    expect(audited.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actionCode: "upload.derivative_target.staged",
        beforeWorkVersion: 3,
        afterWorkVersion: 4,
        targetManifestDigest: refreshed.target.manifestDigest,
        immutableObjectProofDigest:
          refreshed.target.immutableObjectProof.proofDigest,
      })
    )
  })

  it("rejects structural, content, ETag, and non-monotonic production proof replacement", async () => {
    const bytes = Uint8Array.from({ length: 64 }, () => 13)
    const first = await atomicProductionDerivativeTarget(undefined, 0, {
      bytes,
      verifiedAt: NOW,
    })
    const fresh = await atomicProductionDerivativeTarget(undefined, 0, {
      bytes,
      verifiedAt: new Date(NOW.getTime() + 1_000),
    })
    const changedContent = await atomicProductionDerivativeTarget(
      undefined,
      0,
      {
        bytes: Uint8Array.from({ length: 65 }, () => 14),
        verifiedAt: new Date(NOW.getTime() + 1_000),
      }
    )
    const changedEtag = await atomicProductionDerivativeTarget(undefined, 0, {
      bytes,
      storageEntityTag: "replacement-etag",
      verifiedAt: new Date(NOW.getTime() + 1_000),
    })
    const nonMonotonic = await atomicProductionDerivativeTarget(
      undefined,
      0,
      {
        bytes,
        verifiedAt: new Date(NOW.getTime() - 1_000),
      }
    )
    const structuralClone = Object.freeze({ ...fresh.target })
    const claimed = claimedAtomicProductionWork(first)
    const initiallyStaged = uploadValue(
      claimed.repository.stageDerivativeTarget(
        claimed.mutation(claimed.claimed.version, 1_000),
        first.target
      )
    )

    for (const target of [
      structuralClone,
      changedContent.target,
      changedEtag.target,
      nonMonotonic.target,
    ]) {
      const rejected = claimed.repository.stageDerivativeTarget(
        claimed.mutation(initiallyStaged.version, 2_000),
        target
      )
      expect(rejected.ok).toBe(false)
    }
    expect(claimed.repository.getById(ATOMIC_WORK_ID)).toMatchObject({
      version: initiallyStaged.version,
      stagedTargets: [
        {
          manifestDigest: first.target.manifestDigest,
          immutableObjectProof: {
            proofDigest: first.target.immutableObjectProof.proofDigest,
          },
        },
      ],
    })
  })

  it.each([
    ["slot", { technicalVariant: "PREVIEW" }],
    ["outcome", { reconciliationOutcome: "EXISTING_EXACT_PROVEN" }],
  ] as const)("rejects a forged derivative audit %s fact", async (_label, forged) => {
    const fixture = await atomicProductionDerivativeTarget()
    const result = await runAtomicProductionStage(
      fixture,
      fixture.authority,
      forged
    )

    expect(result.outcome).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(result.stageDerivativeTarget).toHaveBeenCalledOnce()
    expect(result.append).not.toHaveBeenCalled()
  })

  it("rejects a valid but stale production finalization fingerprint before mutation", async () => {
    const result = await runAtomicProductionFinalization({
      decoderFingerprintDigest: "f".repeat(64),
    })

    expect(result.outcome).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "STATE_CONFLICT" },
    })
    expect(result.finalizeStagedTargetSet).not.toHaveBeenCalled()
    expect(result.finalizeServiceMediaGovernance).not.toHaveBeenCalled()
    expect(result.appendRootAudit).not.toHaveBeenCalled()
    expect(result.append).not.toHaveBeenCalled()
  })

  it("rejects hybrid finalization authority before work, root, or audit mutation", async () => {
    const result = await runAtomicProductionFinalization({
      authorityMode: "TEST_FAKE",
    })

    expect(result.outcome).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "STATE_CONFLICT" },
    })
    expect(result.finalizeStagedTargetSet).not.toHaveBeenCalled()
    expect(result.finalizeServiceMediaGovernance).not.toHaveBeenCalled()
    expect(result.appendRootAudit).not.toHaveBeenCalled()
    expect(result.append).not.toHaveBeenCalled()
  })

  it("accepts one exact branded production target set in the finalization transaction", async () => {
    const result = await runAtomicProductionFinalization()

    expect(result.outcome).toMatchObject({
      ok: true,
      value: {
        root: {
          state: "FINALIZED",
          targetSet: { targetSetDigest: result.targetSet.targetSetDigest },
        },
        work: {
          status: "SUCCEEDED",
          stagedTargetDisposition: "COMMITTED",
        },
      },
    })
    expect(result.finalizeStagedTargetSet).toHaveBeenCalledOnce()
    expect(result.finalizeServiceMediaGovernance).toHaveBeenCalledOnce()
    expect(result.appendRootAudit).toHaveBeenCalledOnce()
    expect(result.append).toHaveBeenCalledOnce()
    expect(result.workAudit).toMatchObject({
      rootVersion: result.beforeRoot.version,
      governanceEpoch: result.beforeRoot.governanceEpoch,
    })
    expect(result.rootAudit).toMatchObject({
      afterVersion: result.afterRoot.version,
      governanceEpoch: result.beforeRoot.governanceEpoch,
    })
  })

  it.each([
    [
      "retryable",
      Object.freeze({
        failureClass: "DERIVATIVE_FAILURE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
        failureCode: "TEST_FAKE_DERIVATIVE_STORE_TIMEOUT",
      }),
      "RETRYABLE_FAILURE",
      "RETRY_SCHEDULED",
      false,
    ],
    [
      "dependency block",
      Object.freeze({
        failureClass: "R2_FAILURE" as const,
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
        failureCode: "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE",
      }),
      "TERMINAL_FAILURE",
      "BLOCKED",
      false,
    ],
    [
      "terminal reject",
      Object.freeze({
        failureClass: "CORRUPT_SOURCE" as const,
        failureDisposition: "TERMINAL_REJECT" as const,
        failureCode: "MALFORMED_IMAGE",
      }),
      "POLICY_REJECTED",
      "POLICY_REJECTED",
      true,
    ],
    [
      "security fence",
      Object.freeze({
        failureClass: "INTEGRITY_MISMATCH" as const,
        failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
        failureCode: "TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED",
      }),
      "TERMINAL_FAILURE",
      "SECURITY_FENCED",
      true,
    ],
  ] as const)(
    "classifies derivative %s by disposition and preserves atomic root semantics",
    async (
      _label,
      failure,
      expectedWorkResult,
      expectedOutcome,
      rejectsRoot
    ) => {
      const result = await runHighDerivativeFailure(failure)

      expect(
        isServiceMediaStageFailureForPersistence(
          failure,
          "DERIVATIVES",
          "TEST_FAKE"
        )
      ).toBe(true)
      if (failure.failureCode.startsWith("TEST_FAKE_")) {
        expect(
          isServiceMediaStageFailureForPersistence(
            failure,
            "DERIVATIVES",
            "PRODUCTION"
          )
        ).toBe(false)
      }
      if (
        failure.failureCode ===
        "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE"
      ) {
        expect(
          isServiceMediaStageFailureForPersistence(
            failure,
            "MEDIA_INTEGRITY",
            "TEST_FAKE"
          )
        ).toBe(false)
      }
      expect(result.outcome.kind).toBe(expectedOutcome)
      expect(result.commitWorkResult).toHaveBeenCalledOnce()
      const command = result.commitWorkResult.mock.calls[0]![1]
      expect(command.workResult).toMatchObject({
        result: expectedWorkResult,
        ...failure,
        normalizedEvidenceDigest: null,
      })
      expect("rootSecurityFence" in command).toBe(rejectsRoot)
      if (rejectsRoot) {
        expect(command.rootSecurityFence).toMatchObject({ failure })
        expect(command.workAudit).toMatchObject({
          rootVersion: result.root.version,
          governanceEpoch: result.root.governanceEpoch,
        })
        expect(command.rootAudit).toMatchObject({
          actionCode: "upload.rejection.recorded",
          publicReasonCode: "UPLOAD_REJECTED",
        })
      } else {
        expect(command.rootAudit).toBeUndefined()
      }
    }
  )

  it("schedules a downstream no-result retry without decision, evidence, or root mutation", async () => {
    const result = await runHighGovernanceWorkResult(
      "MEDIA_INTEGRITY",
      Object.freeze({
        kind: "NO_RESULT_RETRY" as const,
        failureCode: "LEASE_MARGIN_INSUFFICIENT" as const,
      })
    )

    expect(result.outcome).toMatchObject({
      kind: "RETRY_SCHEDULED",
      attemptNumber: 1,
    })
    expect(result.commitWorkResult).toHaveBeenCalledOnce()
    const command = result.commitWorkResult.mock.calls[0]![1]
    expect(command.workResult).toMatchObject({
      result: "RETRYABLE_FAILURE",
      failureClass: "DEPENDENCY_UNAVAILABLE",
      failureDisposition: "RETRYABLE_TO_MAX_FIVE",
      failureCode: "LEASE_MARGIN_INSUFFICIENT",
      normalizedEvidenceDigest: null,
      rootVersion: result.root.version,
      governanceEpoch: result.root.governanceEpoch,
    })
    expect(command.rootDecision).toBeUndefined()
    expect(command.rootSecurityFence).toBeUndefined()
    expect(command.rootAudit).toBeUndefined()
    expect(command.workAudit).toMatchObject({
      rootVersion: result.root.version,
      governanceEpoch: result.root.governanceEpoch,
      normalizedEvidenceDigest: null,
    })
  })

  it("keeps a nonterminal integrity dependency block in moderation pending", async () => {
    const failure = Object.freeze({
      failureClass: "DEPENDENCY_UNAVAILABLE" as const,
      failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
      failureCode:
        "TEST_FAKE_MEDIA_INTEGRITY_CONFIGURATION_FAILURE" as const,
    })
    const result = await runHighGovernanceWorkResult(
      "MEDIA_INTEGRITY",
      Object.freeze({ kind: "FAILED" as const, failure })
    )

    expect(
      isServiceMediaStageFailureForPersistence(
        failure,
        "MEDIA_INTEGRITY",
        "TEST_FAKE"
      )
    ).toBe(true)
    expect(
      isServiceMediaStageFailureForPersistence(
        failure,
        "MEDIA_INTEGRITY",
        "PRODUCTION"
      )
    ).toBe(false)
    expect(result.outcome).toMatchObject({ kind: "BLOCKED" })
    expect(result.commitWorkResult).toHaveBeenCalledOnce()
    const command = result.commitWorkResult.mock.calls[0]![1]
    expect(command.workResult).toMatchObject({
      result: "TERMINAL_FAILURE",
      ...failure,
    })
    expect(command.rootDecision).toMatchObject({
      nextState: "MODERATION_PENDING",
      acceptedDecision: { result: "ERROR" },
    })
    expect(command.workAudit).toMatchObject({
      rootVersion: result.root.version + 1,
      governanceEpoch: result.root.governanceEpoch + 1,
    })
  })

  it("schedules a malware no-result retry with no decision and an unchanged governance epoch", async () => {
    const result = await runHighMalwareResult("NO_RESULT")

    expect(result.outcome).toMatchObject({
      kind: "RETRY_SCHEDULED",
      attemptNumber: 1,
    })
    expect(result.commitMalwareResult).toHaveBeenCalledOnce()
    const command = result.commitMalwareResult.mock.calls[0]![1]
    expect(command.command).toMatchObject({
      expectedRootVersion: result.root.version,
      expectedGovernanceEpoch: result.root.governanceEpoch,
      acceptedDecision: null,
      nextState: "SCAN_ERROR",
      attemptReceipt: {
        result: "RETRYABLE_FAILURE",
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "LEASE_MARGIN_INSUFFICIENT",
        normalizedEvidenceDigest: null,
        acceptedDecisionId: null,
      },
    })
    expect(command.rootAudit).toMatchObject({
      beforeVersion: result.root.version,
      afterVersion: result.root.version,
      governanceEpoch: result.root.governanceEpoch,
    })
    expect(command.nextWork).toBeUndefined()
  })

  it("commits supplied infected evidence as a malware rejection with a failure-free attempt receipt", async () => {
    const result = await runHighMalwareResult("MALWARE_DETECTED")

    expect(result.outcome).toMatchObject({
      kind: "POLICY_REJECTED",
      rootVersion: result.root.version + 1,
    })
    const command = result.commitMalwareResult.mock.calls[0]![1]
    expect(command.command).toMatchObject({
      nextState: "REJECTED",
      attemptReceipt: {
        result: "MALWARE_DETECTED",
        failureClass: null,
        failureDisposition: null,
        failureCode: null,
        normalizedEvidenceDigest:
          result.malwareEvidence.evidence.evidenceDigest,
      },
      acceptedDecision: {
        result: "REJECTED",
        normalizedEvidence: result.malwareEvidence,
        normalizedEvidenceDigest:
          result.malwareEvidence.evidence.evidenceDigest,
      },
    })
    expect(command.command.attemptReceipt.acceptedDecisionId).toBe(
      command.command.acceptedDecision?.decisionId
    )
    expect(command.rootAudit).toMatchObject({
      afterState: "REJECTED",
      beforeVersion: result.root.version,
      afterVersion: result.root.version + 1,
      publicReasonCode: "UPLOAD_REJECTED",
    })
  })

  it("commits malware source-integrity failure as ERROR and terminal security rejection", async () => {
    const result = await runHighMalwareResult("SECURITY_FENCE")
    const failure = Object.freeze({
      failureClass: "INTEGRITY_MISMATCH" as const,
      failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
      failureCode: "SOURCE_OBJECT_REPLACED" as const,
    })

    expect(
      isServiceMediaStageFailureForPersistence(
        failure,
        "MALWARE_SCAN",
        "TEST_FAKE"
      )
    ).toBe(true)
    expect(
      isServiceMediaStageFailureForPersistence(
        failure,
        "MALWARE_SCAN",
        "PRODUCTION"
      )
    ).toBe(false)
    expect(result.outcome).toMatchObject({
      kind: "SECURITY_FENCED",
      rootVersion: result.root.version + 1,
    })
    const command = result.commitMalwareResult.mock.calls[0]![1]
    expect(command.command).toMatchObject({
      nextState: "REJECTED",
      attemptReceipt: {
        result: "TERMINAL_FAILURE",
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode: "SOURCE_OBJECT_REPLACED",
      },
      acceptedDecision: {
        result: "ERROR",
        normalizedEvidence: {
          kind: "GOVERNANCE_FAILURE",
          evidence: {
            failureClass: "INTEGRITY_MISMATCH",
            failureDisposition: "TERMINAL_SECURITY_FENCE",
            failureCode: "SOURCE_OBJECT_REPLACED",
          },
        },
      },
    })
    expect(command.command.attemptReceipt.acceptedDecisionId).toBe(
      command.command.acceptedDecision?.decisionId
    )
    expect(command.rootAudit).toMatchObject({
      afterState: "REJECTED",
      beforeVersion: result.root.version,
      afterVersion: result.root.version + 1,
      publicReasonCode: "UPLOAD_REJECTED",
    })
  })

  it("executes the real derivative terminal root CAS and fences wrong or stale claims", async () => {
    const seeded = await seedRealApprovedServiceMediaRoot()
    const committedAt = new Date(NOW.getTime() + 1_000)
    const claimFacts = Object.freeze({
      schemaVersion: 1 as const,
      workId: ATOMIC_WORK_ID,
      uploadId: seeded.approved.uploadId,
      stage: "DERIVATIVES" as const,
      expectedWorkVersion: 1,
      claimedWorkVersion: 2,
      expectedRootVersion: seeded.approved.version,
      rootVersionAtClaim: seeded.approved.version,
      governanceEpochAtClaim: seeded.approved.governanceEpoch,
      sourceManifestDigest: seeded.source.manifestDigest,
      sourceObjectVersion: seeded.source.objectVersion,
      sourceSha256: seeded.source.checksumDigest,
      sourceSizeBytes: seeded.source.actualSizeBytes,
      policyId: "service-media-derivatives-v1",
      policyVersion: "v1",
      policyDigest: SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
      providerCode: "test-fake-derivatives-v1",
      attemptId: "98000000-0000-4000-8000-000000000001",
      leaseId: "98000000-0000-4000-8000-000000000002",
      leaseOwnerId: atomicSystemContext().systemWorker.leaseOwnerId,
      attemptNumber: 1,
      workerPrincipalCode: atomicSystemContext().systemWorker.principalCode,
      claimedAt: new Date(NOW.getTime()),
      expiresAt: new Date(NOW.getTime() + 600_000),
    })
    const claim = Object.freeze({
      ...claimFacts,
      claimReceiptDigest: digestGovernanceClaimReceipt(claimFacts),
    })
    const failure = Object.freeze({
      failureClass: "INTEGRITY_MISMATCH" as const,
      failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
      failureCode: "TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED",
    })
    const command = Object.freeze({
      uploadId: seeded.approved.uploadId,
      expectedRootVersion: seeded.approved.version,
      expectedGovernanceEpoch: seeded.approved.governanceEpoch,
      claim,
      failure,
      committedAt,
    })
    const wrongClaim = Object.freeze({
      ...command,
      claim: Object.freeze({
        ...claim,
        sourceSha256: "f".repeat(64),
      }),
    })

    const wrong = await runRequiredSystemWorkerTransaction(
      seeded.harness.client,
      atomicSystemContext(),
      (context) =>
        seeded.repository.rejectServiceMediaDerivativeSecurityFence(
          context,
          wrongClaim
        )
    )
    expect(wrong).toMatchObject({
      ok: false,
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(
      mapUploadDocumentToRecord(seeded.harness.documents("uploads")[0])
    ).toMatchObject({ state: "APPROVED", version: seeded.approved.version })

    const committed = await runRequiredSystemWorkerTransaction(
      seeded.harness.client,
      atomicSystemContext(),
      (context) =>
        seeded.repository.rejectServiceMediaDerivativeSecurityFence(
          context,
          command
        )
    )
    expect(committed).toMatchObject({
      ok: true,
      value: {
        state: "REJECTED",
        version: seeded.approved.version + 1,
        governanceEpoch: seeded.approved.governanceEpoch,
        acceptedOrderWatermark: seeded.approved.acceptedOrderWatermark,
        effectiveDecisionCount: seeded.approved.effectiveDecisionCount,
        effectiveDecisionSetDigest: seeded.approved.effectiveDecisionSetDigest,
        governanceSealStatus: "STALE",
        publicReasonCode: "UPLOAD_REJECTED",
        firstRejectedAt: committedAt,
      },
    })
    expect(seeded.harness.documents("upload_decisions")).toHaveLength(0)

    const stale = await runRequiredSystemWorkerTransaction(
      seeded.harness.client,
      atomicSystemContext(),
      (context) =>
        seeded.repository.rejectServiceMediaDerivativeSecurityFence(
          context,
          command
        )
    )
    expect(stale).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(
      mapUploadDocumentToRecord(seeded.harness.documents("uploads")[0])
    ).toMatchObject({
      state: "REJECTED",
      version: seeded.approved.version + 1,
      governanceEpoch: seeded.approved.governanceEpoch,
    })
  })

  it("atomically rejects the root and records rejection audit for a derivative security fence", async () => {
    const committedAt = new Date(NOW.getTime() + 1_000)
    const claim = Object.freeze({
      schemaVersion: 1 as const,
      workId: ATOMIC_WORK_ID,
      uploadId: ATOMIC_UPLOAD_ID,
      stage: "DERIVATIVES" as const,
      expectedWorkVersion: 1,
      claimedWorkVersion: 2,
      expectedRootVersion: 4,
      rootVersionAtClaim: 4,
      governanceEpochAtClaim: 0,
      sourceManifestDigest: SOURCE_DIGEST,
      sourceObjectVersion: "v1",
      sourceSha256: ATOMIC_SOURCE_SHA,
      sourceSizeBytes: 128,
      policyId: "service-media-derivatives-v1",
      policyVersion: "v1",
      policyDigest: "2".repeat(64),
      providerCode: "test-fake-derivatives-v1",
      attemptId: "93000000-0000-4000-8000-000000000001",
      leaseId: "93000000-0000-4000-8000-000000000002",
      leaseOwnerId: "worker-atomic-idempotency",
      attemptNumber: 1,
      workerPrincipalCode: "service-media-governance-worker-v1" as const,
      claimedAt: NOW,
      expiresAt: new Date(NOW.getTime() + 600_000),
      claimReceiptDigest: "3".repeat(64),
    })
    const target = atomicFakeDerivativeTarget()
    const beforeWork = atomicWork({
      sourceObjectVersion: claim.sourceObjectVersion,
      sourceSha256: claim.sourceSha256,
      sourceSizeBytes: claim.sourceSizeBytes,
      policyId: claim.policyId,
      policyVersion: claim.policyVersion,
      activeLease: claim,
      stagedTargetDisposition: "ACTIVE_PRIVATE",
      stagedTargets: Object.freeze([target]),
    })
    const afterWork = atomicWork({
      ...beforeWork,
      status: "EXHAUSTED",
      version: 3,
      activeLease: null,
      stagedTargetDisposition: "ORPHAN_RECONCILIATION_REQUIRED",
      updatedAt: committedAt,
    })
    const beforeRoot = atomicRoot({
      purpose: "service_media",
      state: "APPROVED",
      governanceSeal: Object.freeze({ schemaVersion: 3, sealDigest: "4".repeat(64) }),
      governanceSealStatus: "CURRENT",
      sourceManifest: Object.freeze({
        manifestDigest: SOURCE_DIGEST,
        objectVersion: "v1",
        checksumDigest: ATOMIC_SOURCE_SHA,
        actualSizeBytes: 128,
      }),
    })
    const afterRoot = atomicRoot({
      ...beforeRoot,
      state: "REJECTED",
      version: 5,
      governanceSealStatus: "STALE",
      publicReasonCode: "UPLOAD_REJECTED",
      firstRejectedAt: committedAt,
      updatedAt: committedAt,
    })
    const failure = Object.freeze({
      failureClass: "INTEGRITY_MISMATCH" as const,
      failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
      failureCode: "TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED",
    })
    const workAudit = Object.freeze({
      ...atomicWorkAudit(beforeWork, afterWork, "a".repeat(64)),
      actionCode: "upload.governance_work.exhausted",
      failureClass: failure.failureClass,
      failureDisposition: failure.failureDisposition,
      failureCode: failure.failureCode,
    })
    const rootAudit = Object.freeze({
      ...atomicRootAudit(beforeRoot, afterRoot, "b".repeat(64)),
      actionCode: "upload.rejection.recorded",
      publicReasonCode: "UPLOAD_REJECTED",
    })
    const rejectServiceMediaDerivativeSecurityFence = vi
      .fn()
      .mockResolvedValue(repositorySuccess(afterRoot))
    const append = vi.fn().mockResolvedValue(repositorySuccess(undefined))
    const appendRootAudit = vi
      .fn()
      .mockResolvedValue(repositorySuccess(undefined))
    const repository = new ServiceMediaGovernanceMongoRepositories(
      {
        readSystemUploadRoot: vi
          .fn()
          .mockResolvedValue(repositorySuccess(beforeRoot)),
        rejectServiceMediaDerivativeSecurityFence,
      } as never,
      {
        getById: vi.fn().mockResolvedValue(repositorySuccess(beforeWork)),
        submitResult: vi.fn().mockResolvedValue(repositorySuccess(afterWork)),
      } as never,
      { append, appendRootAudit } as never,
      successfulAtomicRunner
    )
    const workResult = Object.freeze({
      workId: ATOMIC_WORK_ID,
      expectedWorkVersion: 2,
      rootVersion: 4,
      governanceEpoch: 0,
      sourceManifestDigest: claim.sourceManifestDigest,
      sourceObjectVersion: claim.sourceObjectVersion,
      sourceSha256: claim.sourceSha256,
      sourceSizeBytes: claim.sourceSizeBytes,
      stage: claim.stage,
      policyId: claim.policyId,
      policyVersion: claim.policyVersion,
      policyDigest: claim.policyDigest,
      providerCode: claim.providerCode,
      principal: atomicSystemContext().systemWorker,
      attemptId: claim.attemptId,
      leaseId: claim.leaseId,
      claimReceiptDigest: claim.claimReceiptDigest,
      result: "TERMINAL_FAILURE" as const,
      ...failure,
      normalizedEvidenceDigest: null,
      now: committedAt,
    })

    const command = Object.freeze({
      workResult,
      rootSecurityFence: Object.freeze({
        uploadId: ATOMIC_UPLOAD_ID,
        expectedRootVersion: 4,
        expectedGovernanceEpoch: 0,
        claim,
        failure,
        committedAt,
      }),
      workAudit: workAudit as never,
      rootAudit: rootAudit as never,
    })
    const forgedPair = await repository.commitWorkResult(
      atomicSystemContext(),
      Object.freeze({
        ...command,
        workAudit: Object.freeze({
          ...workAudit,
          rootVersion: afterRoot.version,
        }) as never,
      })
    )
    expect(forgedPair).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(append).not.toHaveBeenCalled()
    expect(appendRootAudit).not.toHaveBeenCalled()
    rejectServiceMediaDerivativeSecurityFence.mockClear()

    const outcome = await repository.commitWorkResult(
      atomicSystemContext(),
      command
    )

    expect(outcome).toEqual({
      ok: true,
      value: {
        root: afterRoot,
        work: afterWork,
        nextWork: null,
        decisionId: null,
      },
    })
    expect(rejectServiceMediaDerivativeSecurityFence).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ failure, claim })
    )
    expect(append).toHaveBeenCalledOnce()
    expect(appendRootAudit).toHaveBeenCalledOnce()
    expect(rootAudit.actionCode).toBe("upload.rejection.recorded")
    expect(afterWork.stagedTargetDisposition).toBe(
      "ORPHAN_RECONCILIATION_REQUIRED"
    )
  })
})
