import { beforeEach, describe, expect, it, vi } from "vitest"

const runtimeBoundary = vi.hoisted(() => ({
  now: vi.fn<() => Date>(),
  fenceRuntime: vi.fn(),
  resolveRuntime: vi.fn(),
  resolveSource: vi.fn(),
  resolveScan: vi.fn(),
  resolveDecision: vi.fn(),
  resolveFinalization: vi.fn(),
  resolveHold: vi.fn(),
  authorizeHoldClear: vi.fn(),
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
    resolveUploadHoldDirective: runtimeBoundary.resolveHold,
    authorizeUploadHoldClear: runtimeBoundary.authorizeHoldClear,
  }
})

import type { RequiredTransactionOutcome } from "@/lib/db/run-with-transaction"
import { runRequiredSystemWorkerTransaction } from "@/lib/db/run-with-transaction"
import { mapUploadDecisionDocumentToRecord } from "@/lib/db/repositories/upload-decision-document"
import {
  mapUploadDocumentToRecord,
  mapUploadRecordToDocument,
} from "@/lib/db/repositories/upload-document"
import { mapUploadGovernanceWorkDocumentToRecord } from "@/lib/db/repositories/upload-governance-work-document"
import { createDurableUploadGovernanceWorkRepository } from "@/lib/db/repositories/upload-governance-work.repository"
import { createSystemWorkerRepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  archiveActiveV7MalwareClaimForRootInvalidation,
  createUploadRepository,
} from "@/lib/db/repositories/upload.repository"
import {
  createUploadCoordinator,
  type UploadCoordinator,
} from "@/lib/uploads/coordinator"
import type {
  UploadDecision,
  UploadMalwareAttemptReceiptV1,
  UploadMalwareClaimReceiptV1,
  UploadDecisionCandidate,
  UploadObjectManifest,
  UploadRecord,
  UploadRecordV7,
  UploadTargetSet,
} from "@/lib/uploads/contracts"
import type { UploadResult } from "@/lib/uploads/errors"
import {
  digestServiceMediaGovernanceCommand,
  digestTargetSet,
  digestUploadMalwareAttemptReceipt,
} from "@/lib/uploads/canonical"
import {
  computeGovernanceWorkNextAttemptAt,
  digestNormalizedGovernanceEvidence,
  formatMalwareScanEvidenceRef,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  type NormalizedGovernanceDecisionEvidenceV1,
  type NormalizedGovernanceFailureEvidenceV1,
} from "@/lib/uploads/governance-work"
import {
  createUploadObjectManifest,
  createUploadTargetObjectManifest,
  createUploadTargetSet,
} from "@/lib/uploads/manifest"
import {
  createRuntimeEnabledPurposePolicy,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
} from "@/lib/uploads/policy"
import {
  validateUploadMalwareAttemptReceiptV1,
  validateUploadRecordV7,
} from "@/lib/uploads/record"
import { resolveServiceMediaParent } from "@/lib/uploads/service-media-parent-authority"
import {
  createUploadRuntimeAuthority,
  createUploadTestHarness,
  TEST_OTHER_USER_ID,
  TEST_OWNER_ID,
  TEST_PARENT_ID,
  type UploadTestHarness,
  uploadTestContext,
} from "@/tests/unit/db/upload-test-harness"
import {
  createInitialUploadRetention,
  createRuntimeEnabledRetentionPolicy,
  getApprovedUploadEvidenceRetentionPolicy,
  recomputeUploadRetentionPolicyDigest,
  type UploadRetentionPolicy,
} from "@/lib/uploads/retention"

const NOW = new Date("2026-08-24T12:00:00.000Z")
const BINDING_OPERATION_ID = "44444444-4444-4444-8444-444444444444"
const OTHER_OPERATION_ID = "55555555-5555-4555-8555-555555555555"
const FINALIZATION_OPERATION_ID = "66666666-6666-4666-8666-666666666666"
const OTHER_ATTEMPT_ID = "77777777-7777-4777-8777-777777777777"
const OTHER_LEASE_ID = "88888888-8888-4888-8888-888888888888"
const SOURCE_MANIFEST_ID = "99999999-9999-4999-8999-999999999999"
const TARGET_MANIFEST_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const SOURCE_DIGEST = "a".repeat(64)
const TARGET_DIGEST = "b".repeat(64)
const P32D_SCAN_POLICY_DIGEST = "c".repeat(64)
const P32D_COMMAND_DIGEST = "d".repeat(64)
const P32D_IDEMPOTENCY_DIGEST = "e".repeat(64)
const P32D_ATTEMPT_ID = "10000000-0000-4000-8000-000000000001"
const P32D_LEASE_ID = "10000000-0000-4000-8000-000000000002"
const P32D_DECISION_ID = "10000000-0000-4000-8000-000000000003"
const P32D_HOLD_ID = "10000000-0000-4000-8000-000000000004"
const P32D_RETRY_ATTEMPT_ID = "10000000-0000-4000-8000-000000000005"
const P32D_RETRY_LEASE_ID = "10000000-0000-4000-8000-000000000006"
const P32D_PROVIDER_PROFILE_ID = "10000000-0000-4000-8000-000000000007"
const P32D_INTEGRITY_WORK_ID = "10000000-0000-4000-8000-000000000008"
const P32D_INTEGRITY_ATTEMPT_ID = "10000000-0000-4000-8000-000000000009"
const P32D_INTEGRITY_LEASE_ID = "10000000-0000-4000-8000-00000000000a"
const P32D_PARENT_CREATE_DIGEST = "f".repeat(64)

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
      objectKey: "quarantine/avatar.png",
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
      objectKey: "private/avatar.png",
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

function intentCommand(idempotencyKey = "intent-lifecycle-001") {
  return Object.freeze({
    idempotencyKey,
    purpose: "avatar" as const,
    parentType: "account_profile" as const,
    parentId: TEST_PARENT_ID,
    filename: "avatar.png",
    declaredMimeType: "image/png",
    declaredSizeBytes: 128,
    declaredSha256: SOURCE_DIGEST,
  })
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
    idempotencyKey: "decision-lifecycle-001",
    ...overrides,
  })
}

function currentRoot(harness: UploadTestHarness) {
  return mapUploadDocumentToRecord(harness.documents("uploads")[0])
}

function runtimeWithRetention(
  patch: Partial<Omit<UploadRetentionPolicy, "policyDigest">>,
  validDigest = true
) {
  const runtime = createUploadRuntimeAuthority()
  const { policyDigest: ignored, ...base } = runtime.retentionPolicy
  void ignored
  const facts = Object.freeze({ ...base, ...patch })
  return Object.freeze({
    ...runtime,
    retentionPolicy: Object.freeze({
      ...facts,
      policyDigest: validDigest
        ? recomputeUploadRetentionPolicyDigest(facts)
        : "f".repeat(64),
    }),
  })
}

async function createIntent(coordinator: UploadCoordinator): Promise<string> {
  return transactionValue(
    await coordinator.createUploadIntent(uploadTestContext(), intentCommand())
  ).uploadId
}

async function bindSource(
  coordinator: UploadCoordinator,
  uploadId: string
): Promise<void> {
  transactionValue(
    await coordinator.bindUploadSourceObject(uploadTestContext(), {
      uploadId,
      expectedUploadVersion: 1,
      bindingOperationId: BINDING_OPERATION_ID,
    })
  )
}

async function reachScanning(
  coordinator: UploadCoordinator
): Promise<{ uploadId: string; attemptId: string; leaseId: string }> {
  const uploadId = await createIntent(coordinator)
  await bindSource(coordinator, uploadId)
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

async function reachScanClean(
  coordinator: UploadCoordinator
): Promise<{ uploadId: string; attemptId: string; leaseId: string }> {
  const scanning = await reachScanning(coordinator)
  transactionValue(
    await coordinator.acceptUploadDecision(
      uploadTestContext(),
      safeDecision(scanning.uploadId, scanning.attemptId, scanning.leaseId)
    )
  )
  return scanning
}

async function reachApproved(coordinator: UploadCoordinator): Promise<string> {
  const clean = await reachScanClean(coordinator)
  transactionValue(
    await coordinator.evaluateUploadForApproval(uploadTestContext(), {
      uploadId: clean.uploadId,
      expectedUploadVersion: 6,
    })
  )
  return clean.uploadId
}

function p32dSystemContext(leaseOwnerId = "worker-lifecycle-0001") {
  return createSystemWorkerRepositoryContext({
    requestId: `req-${leaseOwnerId}`,
    correlationId: `corr-${leaseOwnerId}`,
    commandDigest: P32D_COMMAND_DIGEST,
    systemWorker: Object.freeze({
      principalType: "SYSTEM_WORKER" as const,
      principalCode: "service-media-governance-worker-v1" as const,
      leaseOwnerId,
    }),
  })
}

function p32dRuntimeAuthority() {
  const purposePolicy = createRuntimeEnabledPurposePolicy("service_media")
  const retentionPolicy =
    createRuntimeEnabledRetentionPolicy("service_media")
  const evidenceRetentionPolicy =
    getApprovedUploadEvidenceRetentionPolicy("service_media")
  if (!purposePolicy || !retentionPolicy || !evidenceRetentionPolicy) {
    throw new Error("Missing service-media runtime authority")
  }
  return Object.freeze({
    purposePolicy,
    retentionPolicy,
    evidenceRetentionPolicy,
    parent: resolveServiceMediaParent({
      serviceId: TEST_PARENT_ID,
      ownerUserId: TEST_OWNER_ID,
      providerProfileId: P32D_PROVIDER_PROFILE_ID,
      createIdempotencyKeyDigest: P32D_PARENT_CREATE_DIGEST,
      actorUserId: TEST_OWNER_ID,
    }),
  })
}

function emptyTargetSetForSource(source: UploadObjectManifest): UploadTargetSet {
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    sourceManifestDigest: source.manifestDigest,
    targetCount: 0,
    targets: Object.freeze([]),
  })
  return Object.freeze({ ...facts, targetSetDigest: digestTargetSet(facts) })
}

async function seedP32dMalwareRoot(
  harness: UploadTestHarness,
  ownerAuthority = false
) {
  const coordinator = createUploadCoordinator(harness)
  const uploadId = await createIntent(coordinator)
  const template = currentRoot(harness)
  const source = sourceManifest()
  const runtime = ownerAuthority ? p32dRuntimeAuthority() : null
  if (runtime) runtimeBoundary.resolveRuntime.mockResolvedValue(runtime)
  const queued = Object.freeze({
    ...template,
    uploadId,
    purpose: "service_media" as const,
    parentType: "service_gig" as const,
    ...(runtime
      ? {
          parentId: runtime.parent.parentId,
          parentVersion: runtime.parent.parentVersion,
          parentRelationship: runtime.parent.relationship,
          parentAuthorityDigest: runtime.parent.authorityDigest,
          maximumExposure: runtime.purposePolicy.maximumExposure,
          exposureClass: runtime.purposePolicy.exposureClass,
          purposePolicyVersion: runtime.purposePolicy.policyVersion,
          purposePolicyDigest: runtime.purposePolicy.policyDigest,
          governancePolicyVersion:
            runtime.purposePolicy.governancePolicyVersion,
          retention: createInitialUploadRetention(runtime.retentionPolicy),
        }
      : {}),
    state: "SCAN_PENDING" as const,
    version: 4,
    sourceManifest: source,
    targetSet: emptyTargetSetForSource(source),
    authoritativeMetadata: Object.freeze({
      detectedMimeType: source.detectedMimeType,
      actualSizeBytes: source.actualSizeBytes,
      sha256: source.checksumDigest,
    }),
    scanAttemptNumber: 0,
    currentScanAttempt: null,
    governanceEpoch: 0,
    acceptedOrderWatermark: 0,
    effectiveDecisionCount: 0,
    governanceSeal: null,
    governanceSealStatus: "NONE" as const,
    nextAttemptAt: null,
    malwareScheduleOriginAt: new Date(NOW.getTime()),
    updatedAt: new Date(NOW.getTime()),
  }) satisfies UploadRecord
  harness.replace("uploads", uploadId, mapUploadRecordToDocument(queued))
  const repository = createUploadRepository({ db: harness.db })
  const system = p32dSystemContext()
  const upgraded = await runRequiredSystemWorkerTransaction(
    harness.client,
    system,
    (context) =>
      repository.upgradeServiceMediaRootToV7(context, {
        uploadId,
        expectedRootVersion: queued.version,
      })
  )
  expect(upgraded.ok).toBe(true)
  if (!upgraded.ok) throw new Error(upgraded.code)
  return Object.freeze({ repository, source, system, root: upgraded.value })
}

async function claimP32dMalware(
  harness: UploadTestHarness,
  seeded: Awaited<ReturnType<typeof seedP32dMalwareRoot>>
) {
  const claimedAt = seeded.root.nextAttemptAt
  if (!claimedAt) throw new Error("Missing P3.2D malware due slot")
  const outcome = await runRequiredSystemWorkerTransaction(
    harness.client,
    seeded.system,
    (context) =>
      seeded.repository.claimServiceMediaMalwareScan(context, {
        uploadId: seeded.root.uploadId,
        expectedRootVersion: seeded.root.version,
        expectedGovernanceEpoch: seeded.root.governanceEpoch,
        attemptId: P32D_ATTEMPT_ID,
        leaseId: P32D_LEASE_ID,
        sourceManifestDigest: seeded.source.manifestDigest,
        sourceObjectVersion: seeded.source.objectVersion,
        sourceSha256: seeded.source.checksumDigest,
        sourceSizeBytes: seeded.source.actualSizeBytes,
        scanPolicyId:
          P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
        scanPolicyVersion:
          P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
        scanPolicyDigest: P32D_SCAN_POLICY_DIGEST,
        providerCode: P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode,
        claimedAt,
        leaseExpiresAt: new Date(claimedAt.getTime() + 300_000),
      })
  )
  expect(outcome.ok).toBe(true)
  if (!outcome.ok) throw new Error(outcome.code)
  return outcome.value
}

function malwareEvidence(
  source: UploadObjectManifest,
  claim: UploadMalwareClaimReceiptV1,
  result: "SAFE" | "MALWARE_DETECTED",
  observedAt: Date
): NormalizedGovernanceDecisionEvidenceV1 {
  const registry = P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN
  const evidence = Object.freeze({
    schemaVersion: 1 as const,
    decisionType: "MALWARE_SCAN" as const,
    authorityClass: registry.authorityClass,
    providerCode: registry.providerCode,
    providerContractVersion: registry.providerContractVersion,
    endpointCode: registry.endpointCode,
    scanPolicyId: registry.scanPolicyId,
    scanPolicyVersion: registry.scanPolicyVersion,
    scanPolicyDigest: claim.scanPolicyDigest,
    sourceManifestDigest: source.manifestDigest,
    sourceObjectVersion: source.objectVersion,
    sourceSha256: source.checksumDigest,
    sourceSizeBytes: source.actualSizeBytes,
    attemptId: claim.attemptId,
    leaseId: claim.leaseId,
    leaseOwnerId: claim.leaseOwnerId,
    claimReceiptDigest: claim.claimReceiptDigest,
    rootVersionAtClaim: claim.rootVersionAtClaim,
    governanceEpochAtClaim: claim.governanceEpochAtClaim,
    result,
    detectionCount: result === "SAFE" ? 0 : 1,
    failureClass: null,
    failureDisposition: null,
    failureCode: null,
    observedAt,
    evidenceDigest: "0".repeat(64),
  })
  const envelope = Object.freeze({ kind: "MALWARE_RESULT" as const, evidence })
  return Object.freeze({
    ...envelope,
    evidence: Object.freeze({
      ...evidence,
      evidenceDigest: digestNormalizedGovernanceEvidence(envelope),
    }),
  })
}

function malwareDecisionAndReceipt(
  root: UploadRecordV7,
  claim: UploadMalwareClaimReceiptV1,
  source: UploadObjectManifest,
  result: "SAFE" | "MALWARE_DETECTED"
) {
  const committedAt = new Date(claim.claimedAt.getTime() + 1)
  const normalizedEvidence = malwareEvidence(
    source,
    claim,
    result,
    committedAt
  )
  const decision = Object.freeze({
    decisionId: P32D_DECISION_ID,
    uploadId: root.uploadId,
    sourceManifestDigest: source.manifestDigest,
    decisionType: "MALWARE_SCAN" as const,
    decisionSource: "SCANNER" as const,
    result: result === "SAFE" ? ("SAFE" as const) : ("REJECTED" as const),
    publicReasonCode:
      result === "SAFE" ? "UPLOAD_PENDING" : "UPLOAD_REJECTED",
    internalReasonCode: result === "SAFE" ? "SCAN_SAFE" : "MALWARE_FOUND",
    providerCode: claim.providerCode,
    providerEventDigest: null,
    policyId: claim.scanPolicyId,
    policyVersion: claim.scanPolicyVersion,
    scanAttemptId: claim.attemptId,
    scanLeaseId: claim.leaseId,
    requestId: `req-${claim.leaseOwnerId}`,
    correlationId: `corr-${claim.leaseOwnerId}`,
    evidenceRef: formatMalwareScanEvidenceRef(claim.attemptId),
    idempotencyKeyDigest: P32D_IDEMPOTENCY_DIGEST,
    commandDigest: P32D_COMMAND_DIGEST,
    expectedUploadVersion: root.version,
    acceptedOrder: root.acceptedOrderWatermark + 1,
    acceptedUploadVersion: root.version + 1,
    governanceEpoch: root.governanceEpoch + 1,
    createdAt: committedAt,
    normalizedEvidence,
    normalizedEvidenceDigest: normalizedEvidence.evidence.evidenceDigest,
  }) satisfies UploadDecision
  const receiptFacts = Object.freeze({
    schemaVersion: 1 as const,
    claim,
    result,
    failureClass: null,
    failureDisposition: null,
    failureCode: null,
    normalizedEvidenceDigest: normalizedEvidence.evidence.evidenceDigest,
    acceptedDecisionId: decision.decisionId,
    finishedAt: committedAt,
  })
  const attemptReceipt = Object.freeze({
    ...receiptFacts,
    attemptReceiptDigest: digestUploadMalwareAttemptReceipt({
      schemaVersion: receiptFacts.schemaVersion,
      claimReceiptDigest: claim.claimReceiptDigest,
      result: receiptFacts.result,
      failureClass: receiptFacts.failureClass,
      failureDisposition: receiptFacts.failureDisposition,
      failureCode: receiptFacts.failureCode,
      normalizedEvidenceDigest: receiptFacts.normalizedEvidenceDigest,
      acceptedDecisionId: receiptFacts.acceptedDecisionId,
      finishedAt: receiptFacts.finishedAt.toISOString(),
    }),
  }) satisfies UploadMalwareAttemptReceiptV1
  return Object.freeze({ committedAt, decision, attemptReceipt })
}

function malwareCommitCommand(
  root: UploadRecordV7,
  claim: UploadMalwareClaimReceiptV1,
  source: UploadObjectManifest,
  result: "SAFE" | "MALWARE_DETECTED"
) {
  const composed = malwareDecisionAndReceipt(root, claim, source, result)
  return Object.freeze({
    ...composed,
    command: Object.freeze({
      uploadId: root.uploadId,
      expectedRootVersion: root.version,
      expectedGovernanceEpoch: root.governanceEpoch,
      claimReceiptDigest: claim.claimReceiptDigest,
      attemptReceipt: composed.attemptReceipt,
      acceptedDecision: composed.decision,
      nextState:
        result === "SAFE" ? ("SCAN_CLEAN" as const) : ("REJECTED" as const),
      nextAttemptAt: null,
      committedAt: composed.committedAt,
    }),
  })
}

function dependencyBlockedMalwareCommitCommand(
  root: UploadRecordV7,
  claim: UploadMalwareClaimReceiptV1,
  source: UploadObjectManifest
) {
  const committedAt = new Date(claim.claimedAt.getTime() + 1)
  const registry = P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN
  const evidenceFacts = Object.freeze({
    schemaVersion: 1 as const,
    decisionType: "MALWARE_SCAN" as const,
    sourceManifestDigest: source.manifestDigest,
    sourceObjectVersion: source.objectVersion,
    sourceSha256: source.checksumDigest,
    sourceSizeBytes: source.actualSizeBytes,
    workId: null,
    workVersionAtClaim: null,
    attemptId: claim.attemptId,
    leaseId: claim.leaseId,
    leaseOwnerId: claim.leaseOwnerId,
    claimReceiptDigest: claim.claimReceiptDigest,
    rootVersionAtClaim: claim.rootVersionAtClaim,
    governanceEpochAtClaim: claim.governanceEpochAtClaim,
    policyId: claim.scanPolicyId,
    policyVersion: claim.scanPolicyVersion,
    policyDigest: claim.scanPolicyDigest,
    authorityClass: registry.authorityClass,
    authorityCode: registry.providerCode,
    authorityContractVersion: registry.providerContractVersion,
    authorityFingerprintDigest: digestServiceMediaGovernanceCommand({
      authorityClass: registry.authorityClass,
      authorityCode: registry.providerCode,
      authorityContractVersion: registry.providerContractVersion,
    }),
    failureClass: "DEPENDENCY_UNAVAILABLE" as const,
    failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
    failureCode: "TEST_FAKE_MALWARE_AUTH_FAILURE",
    observedAt: committedAt,
    evidenceDigest: "0".repeat(64),
  }) satisfies NormalizedGovernanceFailureEvidenceV1
  const unsigned = Object.freeze({
    kind: "GOVERNANCE_FAILURE" as const,
    evidence: evidenceFacts,
  })
  const normalizedEvidence = Object.freeze({
    ...unsigned,
    evidence: Object.freeze({
      ...evidenceFacts,
      evidenceDigest: digestNormalizedGovernanceEvidence(unsigned),
    }),
  }) satisfies NormalizedGovernanceDecisionEvidenceV1
  const decision = Object.freeze({
    decisionId: P32D_DECISION_ID,
    uploadId: root.uploadId,
    sourceManifestDigest: source.manifestDigest,
    decisionType: "MALWARE_SCAN" as const,
    decisionSource: "SCANNER" as const,
    result: "ERROR" as const,
    publicReasonCode: "UPLOAD_PENDING",
    internalReasonCode: evidenceFacts.failureCode,
    providerCode: claim.providerCode,
    providerEventDigest: null,
    policyId: claim.scanPolicyId,
    policyVersion: claim.scanPolicyVersion,
    scanAttemptId: claim.attemptId,
    scanLeaseId: claim.leaseId,
    requestId: `req-${claim.leaseOwnerId}`,
    correlationId: `corr-${claim.leaseOwnerId}`,
    evidenceRef: formatMalwareScanEvidenceRef(claim.attemptId),
    idempotencyKeyDigest: P32D_IDEMPOTENCY_DIGEST,
    commandDigest: P32D_COMMAND_DIGEST,
    expectedUploadVersion: root.version,
    acceptedOrder: root.acceptedOrderWatermark + 1,
    acceptedUploadVersion: root.version + 1,
    governanceEpoch: root.governanceEpoch + 1,
    normalizedEvidence,
    normalizedEvidenceDigest: normalizedEvidence.evidence.evidenceDigest,
    createdAt: committedAt,
  }) satisfies UploadDecision
  const receiptFacts = Object.freeze({
    schemaVersion: 1 as const,
    claim,
    result: "DEPENDENCY_BLOCKED" as const,
    failureClass: evidenceFacts.failureClass,
    failureDisposition: evidenceFacts.failureDisposition,
    failureCode: evidenceFacts.failureCode,
    normalizedEvidenceDigest: normalizedEvidence.evidence.evidenceDigest,
    acceptedDecisionId: decision.decisionId,
    finishedAt: committedAt,
  })
  const attemptReceipt = Object.freeze({
    ...receiptFacts,
    attemptReceiptDigest: digestUploadMalwareAttemptReceipt({
      schemaVersion: receiptFacts.schemaVersion,
      claimReceiptDigest: claim.claimReceiptDigest,
      result: receiptFacts.result,
      failureClass: receiptFacts.failureClass,
      failureDisposition: receiptFacts.failureDisposition,
      failureCode: receiptFacts.failureCode,
      normalizedEvidenceDigest: receiptFacts.normalizedEvidenceDigest,
      acceptedDecisionId: receiptFacts.acceptedDecisionId,
      finishedAt: receiptFacts.finishedAt.toISOString(),
    }),
  }) satisfies UploadMalwareAttemptReceiptV1
  return Object.freeze({
    committedAt,
    decision,
    attemptReceipt,
    command: Object.freeze({
      uploadId: root.uploadId,
      expectedRootVersion: root.version,
      expectedGovernanceEpoch: root.governanceEpoch,
      claimReceiptDigest: claim.claimReceiptDigest,
      attemptReceipt,
      acceptedDecision: decision,
      nextState: "SCAN_ERROR" as const,
      nextAttemptAt: null,
      committedAt,
    }),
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
  runtimeBoundary.resolveHold.mockImplementation(
    (
      _upload,
      candidate: Readonly<{
        holdId: string
        holdType:
          | "LEGAL"
          | "SECURITY"
          | "FRAUD"
          | "DISPUTE"
          | "FINANCIAL"
          | "ADMIN_REVIEW"
        reasonCode: string
      }>
    ) =>
      Object.freeze({
        ...candidate,
        sourceType: "SYSTEM" as const,
        sourceIdentity: "p32d-test-system",
        blocksDelivery: false,
        blocksDeletion: true as const,
      })
  )
  runtimeBoundary.authorizeHoldClear.mockResolvedValue(true)
})

describe("upload lifecycle repository", () => {
  it("commits source, scan, decision, approval, and finalization atomically", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const scanning = await reachScanning(coordinator)
    const accepted = transactionValue(
      await coordinator.acceptUploadDecision(
        uploadTestContext(),
        safeDecision(scanning.uploadId, scanning.attemptId, scanning.leaseId)
      )
    )
    expect(accepted).toMatchObject({
      acceptedOrder: 1,
      governanceEpoch: 1,
      uploadVersion: 6,
    })
    const approved = transactionValue(
      await coordinator.evaluateUploadForApproval(uploadTestContext(), {
        uploadId: scanning.uploadId,
        expectedUploadVersion: 6,
      })
    )
    expect(approved).toMatchObject({ version: 7 })
    const finalized = transactionValue(
      await coordinator.finalizeUploadTargets(uploadTestContext(), {
        uploadId: scanning.uploadId,
        expectedUploadVersion: 7,
        finalizationOperationId: FINALIZATION_OPERATION_ID,
      })
    )

    expect(finalized).toMatchObject({ version: 8 })
    const root = currentRoot(harness)
    expect(root).toMatchObject({
      state: "FINALIZED",
      version: 8,
      governanceEpoch: 1,
      acceptedOrderWatermark: 1,
      effectiveDecisionCount: 1,
      governanceSealStatus: "CURRENT",
      scanAttemptNumber: 1,
    })
    expect(root.currentScanAttempt).toMatchObject({
      status: "ACCEPTED",
      attemptId: scanning.attemptId,
      leaseId: scanning.leaseId,
      acceptedDecisionId: accepted.decisionId,
    })
    expect(root.sourceManifest?.manifestDigest).toBe(
      sourceManifest().manifestDigest
    )
    expect(root.targetSet).toMatchObject({
      sourceManifestDigest: sourceManifest().manifestDigest,
      targetCount: 1,
      targetSetDigest: finalized.targetSetDigest,
    })
    expect(Object.isFrozen(root.sourceManifest)).toBe(true)
    expect(Object.isFrozen(root.targetSet)).toBe(true)
    expect(Object.isFrozen(root.targetSet.targets)).toBe(true)
    expect(Object.isFrozen(root.targetSet.targets[0])).toBe(true)
    expect(harness.documents("upload_decisions")).toHaveLength(1)
    expect(
      mapUploadDecisionDocumentToRecord(
        harness.documents("upload_decisions")[0]
      )
    ).toMatchObject({
      decisionId: accepted.decisionId,
      acceptedOrder: 1,
      expectedUploadVersion: 5,
      acceptedUploadVersion: 6,
      scanAttemptId: scanning.attemptId,
      scanLeaseId: scanning.leaseId,
    })
    expect(harness.documents("audit_events")).toHaveLength(8)
  })

  it("denies wrong source evidence, stale versions, and drifted authority", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const uploadId = await createIntent(coordinator)
    runtimeBoundary.resolveSource.mockResolvedValueOnce(
      Object.freeze({
        bindingOperationId: OTHER_OPERATION_ID,
        manifest: sourceManifest(),
      })
    )

    const wrongSource = await coordinator.bindUploadSourceObject(
      uploadTestContext(),
      {
        uploadId,
        expectedUploadVersion: 1,
        bindingOperationId: BINDING_OPERATION_ID,
      }
    )
    expect(wrongSource).toMatchObject({
      ok: false,
      failure: { code: "STATE_CONFLICT" },
    })
    expect(currentRoot(harness)).toMatchObject({
      state: "INTENT_CREATED",
      version: 1,
      sourceManifest: null,
    })

    await bindSource(coordinator, uploadId)
    const stale = await coordinator.quarantineUpload(uploadTestContext(), {
      uploadId,
      expectedUploadVersion: 1,
    })
    expect(stale).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    runtimeBoundary.resolveRuntime.mockResolvedValue(
      createUploadRuntimeAuthority({ parentVersion: 2 })
    )
    const drifted = await coordinator.quarantineUpload(uploadTestContext(), {
      uploadId,
      expectedUploadVersion: 2,
    })
    expect(drifted).toMatchObject({
      ok: false,
      failure: { code: "FEATURE_INACTIVE" },
    })
    expect(currentRoot(harness)).toMatchObject({
      state: "OBJECT_RECEIVED",
      version: 2,
    })
    expect(harness.documents("audit_events")).toHaveLength(2)
  })

  it("rejects every missing or drifted current retention identity", async () => {
    const variants = [
      null,
      runtimeWithRetention({ retentionClass: "other-retention" }),
      runtimeWithRetention({ policyVersion: "avatar-retention-v2" }),
      runtimeWithRetention({}, false),
      runtimeWithRetention({ authorityEpoch: 2 }),
      runtimeWithRetention({ retentionPeriodMs: 2 }),
      runtimeWithRetention({ rootPurgeDelayMs: 86_400_001 }),
      runtimeWithRetention({ maximumExposure: "private" }),
      Object.freeze({}) as never,
    ]
    for (const [index, runtime] of variants.entries()) {
      const harness = createUploadTestHarness()
      const coordinator = createUploadCoordinator(harness)
      const uploadId = await createIntent(coordinator)
      runtimeBoundary.resolveRuntime.mockResolvedValue(runtime)

      const result = await coordinator.bindUploadSourceObject(
        uploadTestContext(undefined, `retention_${index}`),
        {
          uploadId,
          expectedUploadVersion: 1,
          bindingOperationId: BINDING_OPERATION_ID,
        }
      )
      expect(result).toMatchObject({
        ok: false,
        failure: { code: "FEATURE_INACTIVE" },
      })
      expect(currentRoot(harness)).toMatchObject({
        state: "INTENT_CREATED",
        version: 1,
        sourceManifest: null,
      })
      expect(harness.documents("audit_events")).toHaveLength(1)
      runtimeBoundary.resolveRuntime.mockResolvedValue(
        createUploadRuntimeAuthority()
      )
    }
  })

  it("rejects wrong scan identities, policy drift, and an expired lease", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const scanning = await reachScanning(coordinator)

    const wrongLease = await coordinator.acceptUploadDecision(
      uploadTestContext(),
      safeDecision(scanning.uploadId, OTHER_ATTEMPT_ID, OTHER_LEASE_ID, {
        idempotencyKey: "decision-wrong-lease-001",
      })
    )
    expect(wrongLease).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })

    runtimeBoundary.resolveDecision.mockResolvedValueOnce(
      Object.freeze({
        source: "SCANNER",
        providerCode: "OTHER_SCANNER",
        policyId: "malware-policy-v2",
        policyVersion: "v2",
        publicReasonCode: "UPLOAD_PENDING",
        internalReasonCode: "SCAN_SAFE",
        evidenceRef: "evidence.scan",
      })
    )
    const wrongPolicy = await coordinator.acceptUploadDecision(
      uploadTestContext(),
      safeDecision(scanning.uploadId, scanning.attemptId, scanning.leaseId, {
        idempotencyKey: "decision-wrong-policy-001",
      })
    )
    expect(wrongPolicy).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })

    runtimeBoundary.now.mockImplementation(
      () => new Date(NOW.getTime() + 30_000)
    )
    const expired = await coordinator.acceptUploadDecision(
      uploadTestContext(),
      safeDecision(scanning.uploadId, scanning.attemptId, scanning.leaseId, {
        idempotencyKey: "decision-expired-lease-001",
      })
    )
    expect(expired).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(currentRoot(harness)).toMatchObject({
      state: "SCANNING",
      version: 5,
    })
    expect(harness.documents("upload_decisions")).toHaveLength(0)
    expect(harness.documents("audit_events")).toHaveLength(5)
  })

  it("reclaims one expired scan lease and mints fresh retry identities", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const scanning = await reachScanning(coordinator)

    const early = await coordinator.reclaimExpiredUploadScan(
      uploadTestContext(),
      {
        uploadId: scanning.uploadId,
        expectedUploadVersion: 5,
        attemptId: scanning.attemptId,
        leaseId: scanning.leaseId,
      }
    )
    expect(early).toMatchObject({
      ok: false,
      failure: { code: "STATE_CONFLICT" },
    })

    runtimeBoundary.now.mockImplementation(
      () => new Date(NOW.getTime() + 30_000)
    )
    const command = Object.freeze({
      uploadId: scanning.uploadId,
      expectedUploadVersion: 5,
      attemptId: scanning.attemptId,
      leaseId: scanning.leaseId,
    })
    let releaseFirstCas = () => {}
    let signalFirstCas = () => {}
    const firstCasReached = new Promise<void>((resolve) => {
      signalFirstCas = resolve
    })
    const casBarrier = new Promise<void>((resolve) => {
      releaseFirstCas = resolve
    })
    let firstCasPaused = false
    harness.observeOperations(async (collection, operation) => {
      if (
        !firstCasPaused &&
        collection === "uploads" &&
        operation === "findOneAndUpdate"
      ) {
        firstCasPaused = true
        signalFirstCas()
        await casBarrier
      }
    })
    const staleSnapshot = coordinator.reclaimExpiredUploadScan(
      uploadTestContext(),
      command
    )
    await firstCasReached
    const overlappingCoordinator = createUploadCoordinator({
      client: harness.overlappingClient,
      db: harness.db,
    })
    const winner = await overlappingCoordinator.reclaimExpiredUploadScan(
      uploadTestContext(),
      command
    )
    releaseFirstCas()
    const loser = await staleSnapshot
    const outcomes = [winner, loser]
    expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1)
    expect(outcomes.filter((outcome) => !outcome.ok)[0]).toMatchObject({
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(currentRoot(harness)).toMatchObject({
      state: "SCAN_ERROR",
      version: 6,
      scanAttemptNumber: 1,
      currentScanAttempt: {
        status: "ERROR",
        attemptId: scanning.attemptId,
        leaseId: scanning.leaseId,
      },
      nextAttemptAt: null,
    })
    expect(harness.documents("audit_events").at(-1)).toMatchObject({
      actionCode: "upload.scan.lease.reclaimed",
      beforeState: "SCANNING",
      afterState: "SCAN_ERROR",
      beforeVersion: 5,
      afterVersion: 6,
    })

    const staleResult = await coordinator.acceptUploadDecision(
      uploadTestContext(),
      safeDecision(scanning.uploadId, scanning.attemptId, scanning.leaseId)
    )
    expect(staleResult).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    transactionValue(
      await coordinator.queueUploadScan(uploadTestContext(), {
        uploadId: scanning.uploadId,
        expectedUploadVersion: 6,
      })
    )
    const retry = transactionValue(
      await coordinator.startUploadScan(uploadTestContext(), {
        uploadId: scanning.uploadId,
        expectedUploadVersion: 7,
      })
    )
    expect(retry).toMatchObject({ version: 8 })
    expect(retry.attemptId).not.toBe(scanning.attemptId)
    expect(retry.leaseId).not.toBe(scanning.leaseId)
    expect(currentRoot(harness)).toMatchObject({
      state: "SCANNING",
      version: 8,
      scanAttemptNumber: 2,
      currentScanAttempt: {
        status: "ACTIVE",
        attemptNumber: 2,
        attemptId: retry.attemptId,
        leaseId: retry.leaseId,
      },
    })
  })

  it("rolls an expired scan reclaim back when mandatory audit fails", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const scanning = await reachScanning(coordinator)
    const rootBefore = harness.documents("uploads")
    const auditBefore = harness.documents("audit_events")
    runtimeBoundary.now.mockImplementation(
      () => new Date(NOW.getTime() + 30_000)
    )
    harness.failNext("audit_events", "insertOne")

    const result = await coordinator.reclaimExpiredUploadScan(
      uploadTestContext(),
      {
        uploadId: scanning.uploadId,
        expectedUploadVersion: 5,
        attemptId: scanning.attemptId,
        leaseId: scanning.leaseId,
      }
    )

    expect(result).toMatchObject({
      ok: false,
      failure: { code: "UNAVAILABLE" },
    })
    expect(harness.documents("uploads")).toEqual(rootBefore)
    expect(harness.documents("audit_events")).toEqual(auditBefore)
    expect(currentRoot(harness)).toMatchObject({
      state: "SCANNING",
      version: 5,
      currentScanAttempt: {
        status: "ACTIVE",
        attemptId: scanning.attemptId,
        leaseId: scanning.leaseId,
      },
    })
  })

  it("rechecks expiry with a fresh clock immediately before source CAS", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const uploadId = await createIntent(coordinator)
    runtimeBoundary.now
      .mockReset()
      .mockReturnValueOnce(new Date(NOW.getTime() + 59_999))
      .mockReturnValueOnce(new Date(NOW.getTime() + 60_000))

    const result = await coordinator.bindUploadSourceObject(
      uploadTestContext(),
      {
        uploadId,
        expectedUploadVersion: 1,
        bindingOperationId: BINDING_OPERATION_ID,
      }
    )

    expect(result).toMatchObject({
      ok: false,
      failure: { code: "STATE_CONFLICT" },
    })
    expect(runtimeBoundary.now).toHaveBeenCalledTimes(2)
    expect(currentRoot(harness)).toMatchObject({
      state: "INTENT_CREATED",
      version: 1,
      sourceManifest: null,
    })
    expect(harness.documents("audit_events")).toHaveLength(1)
  })

  it("lets exactly one concurrent lifecycle CAS win", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const uploadId = await createIntent(coordinator)
    await bindSource(coordinator, uploadId)
    const command = Object.freeze({ uploadId, expectedUploadVersion: 2 })

    const results = await Promise.all([
      coordinator.quarantineUpload(uploadTestContext(), command),
      coordinator.quarantineUpload(uploadTestContext(), command),
    ])

    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)[0]).toMatchObject({
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(currentRoot(harness)).toMatchObject({
      state: "QUARANTINED",
      version: 3,
    })
    expect(harness.documents("audit_events")).toHaveLength(3)
  })

  it("marks a seal stale on late evidence and requires reapproval", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const uploadId = await reachApproved(coordinator)
    runtimeBoundary.resolveDecision.mockResolvedValueOnce(
      Object.freeze({
        source: "MODERATOR",
        providerCode: "TEST_MODERATOR",
        policyId: "content-policy",
        policyVersion: "v1",
        publicReasonCode: "UPLOAD_PENDING",
        internalReasonCode: "CONTENT_SAFE",
        evidenceRef: "evidence.moderation",
      })
    )
    transactionValue(
      await coordinator.acceptUploadDecision(uploadTestContext(), {
        uploadId,
        expectedUploadVersion: 7,
        decisionType: "CONTENT_MODERATION",
        result: "SAFE",
        reasonCode: "CONTENT_SAFE",
        idempotencyKey: "decision-late-safe-001",
      })
    )
    expect(currentRoot(harness)).toMatchObject({
      state: "APPROVED",
      version: 8,
      governanceSealStatus: "STALE",
      governanceEpoch: 2,
    })

    const staleFinalize = await coordinator.finalizeUploadTargets(
      uploadTestContext(),
      {
        uploadId,
        expectedUploadVersion: 8,
        finalizationOperationId: FINALIZATION_OPERATION_ID,
      }
    )
    expect(staleFinalize).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    transactionValue(
      await coordinator.evaluateUploadForApproval(uploadTestContext(), {
        uploadId,
        expectedUploadVersion: 8,
      })
    )
    transactionValue(
      await coordinator.finalizeUploadTargets(uploadTestContext(), {
        uploadId,
        expectedUploadVersion: 9,
        finalizationOperationId: FINALIZATION_OPERATION_ID,
      })
    )
    expect(currentRoot(harness)).toMatchObject({
      state: "FINALIZED",
      version: 10,
      governanceSealStatus: "CURRENT",
      governanceEpoch: 2,
    })
  })

  it("rolls back root and evidence when audit insertion fails", async () => {
    {
      const harness = createUploadTestHarness()
      const coordinator = createUploadCoordinator(harness)
      const uploadId = await createIntent(coordinator)
      harness.failNext("audit_events", "insertOne")
      const result = await coordinator.bindUploadSourceObject(
        uploadTestContext(),
        {
          uploadId,
          expectedUploadVersion: 1,
          bindingOperationId: BINDING_OPERATION_ID,
        }
      )
      expect(result).toMatchObject({
        ok: false,
        failure: { code: "UNAVAILABLE" },
      })
      expect(currentRoot(harness)).toMatchObject({
        state: "INTENT_CREATED",
        version: 1,
        sourceManifest: null,
      })
      expect(harness.documents("audit_events")).toHaveLength(1)
    }

    {
      const harness = createUploadTestHarness()
      const coordinator = createUploadCoordinator(harness)
      const scanning = await reachScanning(coordinator)
      harness.failNext("audit_events", "insertOne")
      const result = await coordinator.acceptUploadDecision(
        uploadTestContext(),
        safeDecision(scanning.uploadId, scanning.attemptId, scanning.leaseId)
      )
      expect(result).toMatchObject({
        ok: false,
        failure: { code: "UNAVAILABLE" },
      })
      expect(currentRoot(harness)).toMatchObject({
        state: "SCANNING",
        version: 5,
        governanceEpoch: 0,
      })
      expect(harness.documents("upload_decisions")).toHaveLength(0)
      expect(harness.documents("audit_events")).toHaveLength(5)
    }

    {
      const harness = createUploadTestHarness()
      const coordinator = createUploadCoordinator(harness)
      const clean = await reachScanClean(coordinator)
      harness.failNext("audit_events", "insertOne")
      const result = await coordinator.evaluateUploadForApproval(
        uploadTestContext(),
        { uploadId: clean.uploadId, expectedUploadVersion: 6 }
      )
      expect(result).toMatchObject({
        ok: false,
        failure: { code: "UNAVAILABLE" },
      })
      expect(currentRoot(harness)).toMatchObject({
        state: "SCAN_CLEAN",
        version: 6,
        governanceSeal: null,
        governanceSealStatus: "NONE",
      })
      expect(harness.documents("audit_events")).toHaveLength(6)
    }

    {
      const harness = createUploadTestHarness()
      const coordinator = createUploadCoordinator(harness)
      const uploadId = await reachApproved(coordinator)
      harness.failNext("audit_events", "insertOne")
      const result = await coordinator.finalizeUploadTargets(
        uploadTestContext(),
        {
          uploadId,
          expectedUploadVersion: 7,
          finalizationOperationId: FINALIZATION_OPERATION_ID,
        }
      )
      expect(result).toMatchObject({
        ok: false,
        failure: { code: "UNAVAILABLE" },
      })
      expect(currentRoot(harness)).toMatchObject({
        state: "APPROVED",
        version: 7,
        governanceSealStatus: "CURRENT",
        targetSet: { targetCount: 0 },
      })
      expect(harness.documents("audit_events")).toHaveLength(7)
    }
  })
})

describe("P3.2D root malware lifecycle repository", () => {
  it("archives an active claim exactly once as a no-decision cancellation", async () => {
    const harness = createUploadTestHarness()
    const seeded = await seedP32dMalwareRoot(harness)
    const claimed = await claimP32dMalware(harness, seeded)
    const cancelledAt = new Date(claimed.claim.claimedAt.getTime() + 1)

    const archived = archiveActiveV7MalwareClaimForRootInvalidation(
      claimed.root,
      cancelledAt
    )
    expect(archived.ok).toBe(true)
    if (!archived.ok || archived.value === null) {
      throw new Error("Expected active malware cancellation")
    }
    expect(archived.value).toMatchObject({
      currentScanAttempt: null,
      nextAttemptAt: null,
    })
    expect(archived.value.scanAttemptReceipts).toHaveLength(1)
    const receipt = archived.value.scanAttemptReceipts[0]!
    expect(receipt).toMatchObject({
      claim: claimed.claim,
      result: "CANCELLED",
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
      normalizedEvidenceDigest: null,
      acceptedDecisionId: null,
      finishedAt: cancelledAt,
    })
    expect(validateUploadMalwareAttemptReceiptV1(receipt)).toBe(true)
    expect(receipt.claim.rootVersionAtClaim).toBe(claimed.root.version)
    expect(receipt.claim.governanceEpochAtClaim).toBe(
      claimed.root.governanceEpoch
    )

    const terminal = Object.freeze({
      ...claimed.root,
      ...archived.value,
      state: "REJECTED" as const,
      version: claimed.root.version + 1,
      updatedAt: cancelledAt,
    })
    expect(validateUploadRecordV7(terminal)).toBe(true)
    expect(
      archiveActiveV7MalwareClaimForRootInvalidation(
        terminal,
        new Date(cancelledAt.getTime() + 1)
      )
    ).toEqual({ ok: true, value: null })
    expect(
      archiveActiveV7MalwareClaimForRootInvalidation(
        claimed.root,
        new Date(claimed.claim.claimedAt.getTime() - 1)
      )
    ).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })

    const legacyHarness = createUploadTestHarness()
    const legacyCoordinator = createUploadCoordinator(legacyHarness)
    await createIntent(legacyCoordinator)
    expect(
      archiveActiveV7MalwareClaimForRootInvalidation(
        currentRoot(legacyHarness),
        cancelledAt
      )
    ).toEqual({ ok: true, value: null })
    expect(
      archiveActiveV7MalwareClaimForRootInvalidation(
        seeded.root,
        cancelledAt
      )
    ).toEqual({ ok: true, value: null })
  })

  it("moves a held active claim to recoverable SCAN_ERROR and revalidates after clear", async () => {
    const harness = createUploadTestHarness()
    const seeded = await seedP32dMalwareRoot(harness, true)
    const claimed = await claimP32dMalware(harness, seeded)
    const coordinator = createUploadCoordinator(harness)
    const cancelledAt = new Date(claimed.claim.claimedAt.getTime() + 1)
    runtimeBoundary.now.mockReturnValue(cancelledAt)
    const lateResult = malwareCommitCommand(
      claimed.root,
      claimed.claim,
      seeded.source,
      "SAFE"
    )

    const applied = transactionValue(
      await coordinator.applyUploadHold(uploadTestContext(), {
        uploadId: claimed.root.uploadId,
        expectedUploadVersion: claimed.root.version,
        holdId: P32D_HOLD_ID,
        holdType: "SECURITY",
        reasonCode: "GOVERNANCE_REVIEW",
        idempotencyKey: "p32d-hold-active-claim",
      })
    )
    const held = currentRoot(harness)
    expect(applied.uploadVersion).toBe(claimed.root.version + 1)
    expect(held).toMatchObject({
      schemaVersion: 7,
      state: "SCAN_ERROR",
      version: claimed.root.version + 1,
      governanceEpoch: claimed.root.governanceEpoch,
      activeHoldCount: 1,
      currentScanAttempt: null,
      nextAttemptAt: null,
      publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
      scanAttemptReceipts: [
        {
          result: "CANCELLED",
          acceptedDecisionId: null,
          normalizedEvidenceDigest: null,
        },
      ],
    })
    expect(harness.documents("audit_events").at(-1)).toMatchObject({
      actionCode: "upload.hold.applied",
      beforeState: "SCANNING",
      afterState: "SCAN_ERROR",
      publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
    })

    const stale = await runRequiredSystemWorkerTransaction(
      harness.client,
      seeded.system,
      (context) =>
        seeded.repository.commitServiceMediaMalwareResult(
          context,
          lateResult.command
        )
    )
    expect(stale).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(harness.documents("upload_decisions")).toHaveLength(0)

    runtimeBoundary.now.mockReturnValue(new Date(cancelledAt.getTime() + 1))
    transactionValue(
      await coordinator.clearUploadHold(
        uploadTestContext(TEST_OTHER_USER_ID, "p32d_hold_clear"),
        {
          uploadId: claimed.root.uploadId,
          expectedUploadVersion: held.version,
          holdId: P32D_HOLD_ID,
          expectedHoldVersion: 1,
          idempotencyKey: "p32d-clear-active-claim",
        }
      )
    )
    const revalidated = currentRoot(harness)
    expect(revalidated).toMatchObject({
      schemaVersion: 7,
      state: "SCAN_PENDING",
      version: claimed.root.version + 2,
      governanceEpoch: claimed.root.governanceEpoch,
      activeHoldCount: 0,
      currentScanAttempt: null,
      publicReasonCode: "UPLOAD_PENDING",
    })
    expect(revalidated.nextAttemptAt).toEqual(
      computeGovernanceWorkNextAttemptAt(
        claimed.root.malwareScheduleOriginAt!,
        2,
        claimed.root.uploadId
      )
    )
    if (!revalidated.nextAttemptAt) throw new Error("Missing revalidated due")

    const retry = await runRequiredSystemWorkerTransaction(
      harness.client,
      p32dSystemContext("worker-lifecycle-retry"),
      (context) =>
        seeded.repository.claimServiceMediaMalwareScan(context, {
          uploadId: revalidated.uploadId,
          expectedRootVersion: revalidated.version,
          expectedGovernanceEpoch: revalidated.governanceEpoch,
          attemptId: P32D_RETRY_ATTEMPT_ID,
          leaseId: P32D_RETRY_LEASE_ID,
          sourceManifestDigest: seeded.source.manifestDigest,
          sourceObjectVersion: seeded.source.objectVersion,
          sourceSha256: seeded.source.checksumDigest,
          sourceSizeBytes: seeded.source.actualSizeBytes,
          scanPolicyId:
            P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
          scanPolicyVersion:
            P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
          scanPolicyDigest: P32D_SCAN_POLICY_DIGEST,
          providerCode:
            P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode,
          claimedAt: revalidated.nextAttemptAt!,
          leaseExpiresAt: new Date(
            revalidated.nextAttemptAt!.getTime() + 300_000
          ),
        })
    )
    expect(retry.ok).toBe(true)
    if (!retry.ok) throw new Error(retry.code)
    expect(retry.value.claim).toMatchObject({
      attemptNumber: 2,
      expectedRootVersion: revalidated.version,
      rootVersionAtClaim: revalidated.version + 1,
      governanceEpochAtClaim: revalidated.governanceEpoch,
    })
  })

  it("audits exact dependency-block revalidation and makes attempt two claimable", async () => {
    const harness = createUploadTestHarness()
    const seeded = await seedP32dMalwareRoot(harness, true)
    const claimed = await claimP32dMalware(harness, seeded)
    const blockedResult = dependencyBlockedMalwareCommitCommand(
      claimed.root,
      claimed.claim,
      seeded.source
    )
    const blocked = transactionValue(
      await runRequiredSystemWorkerTransaction(
        harness.client,
        seeded.system,
        (context) =>
          seeded.repository.commitServiceMediaMalwareResult(
            context,
            blockedResult.command
          )
      )
    ).root
    expect(blocked).toMatchObject({
      state: "SCAN_ERROR",
      version: claimed.root.version + 1,
      governanceEpoch: claimed.root.governanceEpoch + 1,
      currentScanAttempt: null,
      nextAttemptAt: null,
      scanAttemptNumber: 1,
      publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
    })
    expect(blocked.scanAttemptReceipts.at(-1)).toMatchObject({
      result: "DEPENDENCY_BLOCKED",
      failureClass: "DEPENDENCY_UNAVAILABLE",
      failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
      failureCode: "TEST_FAKE_MALWARE_AUTH_FAILURE",
      attemptReceiptDigest: blockedResult.attemptReceipt.attemptReceiptDigest,
    })
    const malwareScheduleOriginAt = blocked.malwareScheduleOriginAt
    if (!malwareScheduleOriginAt) {
      throw new Error("Missing malware schedule origin")
    }

    const blockedReceipt = blocked.scanAttemptReceipts.at(-1)
    if (!blockedReceipt) throw new Error("Missing dependency-block receipt")
    const tamperedReceiptFacts = Object.freeze({
      ...blockedReceipt,
      failureCode: "CLOUDMERSIVE_AUTH_FAILURE",
    })
    const tamperedReceipt = Object.freeze({
      ...tamperedReceiptFacts,
      attemptReceiptDigest: digestUploadMalwareAttemptReceipt({
        schemaVersion: tamperedReceiptFacts.schemaVersion,
        claimReceiptDigest: tamperedReceiptFacts.claim.claimReceiptDigest,
        result: tamperedReceiptFacts.result,
        failureClass: tamperedReceiptFacts.failureClass,
        failureDisposition: tamperedReceiptFacts.failureDisposition,
        failureCode: tamperedReceiptFacts.failureCode,
        normalizedEvidenceDigest:
          tamperedReceiptFacts.normalizedEvidenceDigest,
        acceptedDecisionId: tamperedReceiptFacts.acceptedDecisionId,
        finishedAt: tamperedReceiptFacts.finishedAt.toISOString(),
      }),
    }) satisfies UploadMalwareAttemptReceiptV1
    const tampered = Object.freeze({
      ...blocked,
      scanAttemptReceipts: Object.freeze([
        ...blocked.scanAttemptReceipts.slice(0, -1),
        tamperedReceipt,
      ]),
    })
    const auditCountBeforeTamperedRevalidation =
      harness.documents("audit_events").length
    expect(() => mapUploadRecordToDocument(tampered)).toThrow(
      "Upload malware attempt receipt is invalid"
    )
    expect(currentRoot(harness)).toEqual(blocked)
    expect(harness.documents("audit_events")).toHaveLength(
      auditCountBeforeTamperedRevalidation
    )

    const coordinator = createUploadCoordinator(harness)
    const heldAt = new Date(blockedResult.committedAt.getTime() + 1)
    runtimeBoundary.now.mockReturnValue(heldAt)
    transactionValue(
      await coordinator.applyUploadHold(uploadTestContext(), {
        uploadId: blocked.uploadId,
        expectedUploadVersion: blocked.version,
        holdId: P32D_HOLD_ID,
        holdType: "SECURITY",
        reasonCode: "DEPENDENCY_REVALIDATION_REVIEW",
        idempotencyKey: "p32d-hold-dependency-block",
      })
    )
    const held = currentRoot(harness)
    expect(held).toMatchObject({
      state: "SCAN_ERROR",
      version: blocked.version + 1,
      governanceEpoch: blocked.governanceEpoch,
      activeHoldCount: 1,
      nextAttemptAt: null,
    })
    const clearedAt = new Date(heldAt.getTime() + 1)
    runtimeBoundary.now.mockReturnValue(clearedAt)
    transactionValue(
      await coordinator.clearUploadHold(
        uploadTestContext(TEST_OTHER_USER_ID, "p32d_dependency_hold_clear"),
        {
          uploadId: held.uploadId,
          expectedUploadVersion: held.version,
          holdId: P32D_HOLD_ID,
          expectedHoldVersion: 1,
          idempotencyKey: "p32d-clear-dependency-block",
        }
      )
    )
    const cleared = currentRoot(harness)
    expect(cleared).toMatchObject({
      state: "SCAN_ERROR",
      version: blocked.version + 2,
      governanceEpoch: blocked.governanceEpoch,
      activeHoldCount: 0,
      nextAttemptAt: null,
    })

    const revalidatedAt = new Date(clearedAt.getTime() + 1)
    const exactCommand = Object.freeze({
      uploadId: cleared.uploadId,
      expectedRootVersion: cleared.version,
      expectedGovernanceEpoch: cleared.governanceEpoch,
      expectedLastAttemptReceiptDigest:
        blockedResult.attemptReceipt.attemptReceiptDigest,
      sourceManifestDigest: seeded.source.manifestDigest,
      sourceObjectVersion: seeded.source.objectVersion,
      sourceSha256: seeded.source.checksumDigest,
      sourceSizeBytes: seeded.source.actualSizeBytes,
      scanPolicyId:
        P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
      scanPolicyVersion:
        P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
      scanPolicyDigest: P32D_SCAN_POLICY_DIGEST,
      providerCode: P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode,
      revalidatedAt,
    })
    const auditCount = harness.documents("audit_events").length
    for (const changed of [
      { ...exactCommand, expectedRootVersion: exactCommand.expectedRootVersion + 1 },
      { ...exactCommand, expectedLastAttemptReceiptDigest: "f".repeat(64) },
      { ...exactCommand, sourceManifestDigest: "f".repeat(64) },
      { ...exactCommand, providerCode: "untrusted-malware-provider-v1" },
    ]) {
      const denied = await runRequiredSystemWorkerTransaction(
        harness.client,
        seeded.system,
        (context) =>
          seeded.repository.revalidateServiceMediaMalwareScan(
            context,
            changed
          )
      )
      expect(denied.ok).toBe(false)
      expect(currentRoot(harness)).toEqual(cleared)
      expect(harness.documents("audit_events")).toHaveLength(auditCount)
    }

    const revalidationOutcome = await runRequiredSystemWorkerTransaction(
      harness.client,
      seeded.system,
      (context) =>
        seeded.repository.revalidateServiceMediaMalwareScan(
          context,
          exactCommand
        )
    )
    expect(revalidationOutcome.ok, JSON.stringify(revalidationOutcome)).toBe(
      true
    )
    const revalidated = transactionValue(revalidationOutcome)
    expect(revalidated).toMatchObject({
      state: "SCAN_PENDING",
      version: cleared.version + 1,
      governanceEpoch: cleared.governanceEpoch,
      currentScanAttempt: null,
      publicReasonCode: "UPLOAD_PENDING",
    })
    expect(revalidated.nextAttemptAt).toEqual(
      computeGovernanceWorkNextAttemptAt(
        malwareScheduleOriginAt,
        2,
        blocked.uploadId
      )
    )
    expect(harness.documents("audit_events").at(-1)).toMatchObject({
      actionCode: "upload.scan.queued",
      actorType: "system",
      actorId: null,
      beforeState: "SCAN_ERROR",
      afterState: "SCAN_PENDING",
      beforeVersion: cleared.version,
      afterVersion: cleared.version + 1,
      governanceEpoch: cleared.governanceEpoch,
    })
    const retryDueAt = revalidated.nextAttemptAt
    if (!retryDueAt) throw new Error("Missing dependency retry due")

    const retry = await runRequiredSystemWorkerTransaction(
      harness.client,
      p32dSystemContext("worker-lifecycle-dependency-retry"),
      (context) =>
        seeded.repository.claimServiceMediaMalwareScan(context, {
          uploadId: revalidated.uploadId,
          expectedRootVersion: revalidated.version,
          expectedGovernanceEpoch: revalidated.governanceEpoch,
          attemptId: P32D_RETRY_ATTEMPT_ID,
          leaseId: P32D_RETRY_LEASE_ID,
          sourceManifestDigest: seeded.source.manifestDigest,
          sourceObjectVersion: seeded.source.objectVersion,
          sourceSha256: seeded.source.checksumDigest,
          sourceSizeBytes: seeded.source.actualSizeBytes,
          scanPolicyId:
            P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
          scanPolicyVersion:
            P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
          scanPolicyDigest: P32D_SCAN_POLICY_DIGEST,
          providerCode:
            P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode,
          claimedAt: retryDueAt,
          leaseExpiresAt: new Date(retryDueAt.getTime() + 300_000),
        })
    )
    expect(retry.ok, JSON.stringify(retry)).toBe(true)
    if (!retry.ok) throw new Error(retry.code)
    expect(retry.value.claim).toMatchObject({
      attemptNumber: 2,
      expectedRootVersion: revalidated.version,
      rootVersionAtClaim: revalidated.version + 1,
      governanceEpochAtClaim: revalidated.governanceEpoch,
    })
  })

  it("blocks downstream work under a hold and reopens it only after the final clear", async () => {
    const harness = createUploadTestHarness()
    const seeded = await seedP32dMalwareRoot(harness, true)
    const malwareClaim = await claimP32dMalware(harness, seeded)
    const safe = malwareCommitCommand(
      malwareClaim.root,
      malwareClaim.claim,
      seeded.source,
      "SAFE"
    )
    const clean = transactionValue(
      await runRequiredSystemWorkerTransaction(
        harness.client,
        seeded.system,
        (context) =>
          seeded.repository.commitServiceMediaMalwareResult(
            context,
            safe.command
          )
      )
    ).root
    expect(clean.state).toBe("SCAN_CLEAN")

    const enqueuedAt = new Date(safe.committedAt.getTime() + 1)
    const moderationPending = transactionValue(
      await runRequiredSystemWorkerTransaction(
        harness.client,
        seeded.system,
        (context) =>
          seeded.repository.queueServiceMediaIntegrityWork(context, {
            uploadId: clean.uploadId,
            expectedRootVersion: clean.version,
            expectedGovernanceEpoch: clean.governanceEpoch,
            expectedMalwareDecisionId: safe.decision.decisionId,
            queuedAt: enqueuedAt,
          })
      )
    )
    expect(moderationPending).toMatchObject({
      state: "MODERATION_PENDING",
      version: clean.version + 1,
      governanceEpoch: clean.governanceEpoch,
      effectiveDecisionCount: 1,
    })

    const workRepository = createDurableUploadGovernanceWorkRepository({
      db: harness.db,
      rootParticipant: seeded.repository,
    })
    const enqueued = transactionValue(
      await runRequiredSystemWorkerTransaction(
        harness.client,
        seeded.system,
        (context) =>
          workRepository.enqueue(
            context,
            {
              workId: P32D_INTEGRITY_WORK_ID,
              uploadId: moderationPending.uploadId,
              sourceManifestDigest: seeded.source.manifestDigest,
              sourceObjectVersion: seeded.source.objectVersion,
              sourceSha256: seeded.source.checksumDigest,
              sourceSizeBytes: seeded.source.actualSizeBytes,
              stage: "MEDIA_INTEGRITY",
              policyId: "service-media-integrity-v1",
              policyVersion: "v1",
              policyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
              providerCode:
                P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY.engineCode,
              rootVersionAtEnqueue: moderationPending.version,
              governanceEpochAtEnqueue: moderationPending.governanceEpoch,
              scheduleOriginAt: enqueuedAt,
            },
            enqueuedAt
          )
      )
    )
    expect(enqueued.status).toBe("PENDING")

    const coordinator = createUploadCoordinator(harness)
    const heldAt = new Date(enqueuedAt.getTime() + 1)
    runtimeBoundary.now.mockReturnValue(heldAt)
    transactionValue(
      await coordinator.applyUploadHold(uploadTestContext(), {
        uploadId: moderationPending.uploadId,
        expectedUploadVersion: moderationPending.version,
        holdId: P32D_HOLD_ID,
        holdType: "SECURITY",
        reasonCode: "GOVERNANCE_REVIEW",
        idempotencyKey: "p32d-hold-downstream-work",
      })
    )
    const heldRoot = currentRoot(harness)
    const blocked = mapUploadGovernanceWorkDocumentToRecord(
      harness.documents("upload_governance_work")[0]!
    )
    expect(heldRoot).toMatchObject({
      schemaVersion: 7,
      state: "MODERATION_PENDING",
      version: moderationPending.version + 1,
      governanceEpoch: moderationPending.governanceEpoch,
      activeHoldCount: 1,
    })
    expect(blocked).toMatchObject({
      status: "BLOCKED",
      version: enqueued.version + 1,
      activeLease: null,
      attemptCount: 0,
      stagedTargetDisposition: "NONE",
    })
    expect(
      harness
        .documents("audit_events")
        .filter(
          (document) =>
            document.actionCode === "upload.governance_work.blocked" &&
            document.targetId === P32D_INTEGRITY_WORK_ID
        )
    ).toEqual([
      expect.objectContaining({
        beforeStatus: "PENDING",
        afterStatus: "BLOCKED",
        failureCode: "BLOCKING_HOLD_APPLIED",
      }),
    ])

    const denied = await runRequiredSystemWorkerTransaction(
      harness.client,
      seeded.system,
      (context) =>
        workRepository.claim(context, {
          workId: blocked.workId,
          expectedWorkVersion: blocked.version,
          expectedRootVersion: heldRoot.version,
          rootVersion: heldRoot.version,
          governanceEpoch: heldRoot.governanceEpoch,
          sourceManifestDigest: blocked.sourceManifestDigest,
          sourceObjectVersion: blocked.sourceObjectVersion,
          sourceSha256: blocked.sourceSha256,
          sourceSizeBytes: blocked.sourceSizeBytes,
          stage: blocked.stage,
          policyId: blocked.policyId,
          policyVersion: blocked.policyVersion,
          policyDigest: blocked.policyDigest,
          providerCode: blocked.providerCode,
          principal: seeded.system.systemWorker,
          attemptId: P32D_INTEGRITY_ATTEMPT_ID,
          leaseId: P32D_INTEGRITY_LEASE_ID,
          now: new Date(heldAt.getTime() + 300_000),
        })
    )
    expect(denied).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(
      mapUploadGovernanceWorkDocumentToRecord(
        harness.documents("upload_governance_work")[0]!
      )
    ).toEqual(blocked)

    const clearedAt = new Date(heldAt.getTime() + 1)
    runtimeBoundary.now.mockReturnValue(clearedAt)
    transactionValue(
      await coordinator.clearUploadHold(
        uploadTestContext(TEST_OTHER_USER_ID, "p32d_downstream_hold_clear"),
        {
          uploadId: moderationPending.uploadId,
          expectedUploadVersion: heldRoot.version,
          holdId: P32D_HOLD_ID,
          expectedHoldVersion: 1,
          idempotencyKey: "p32d-clear-downstream-work",
        }
      )
    )
    const clearedRoot = currentRoot(harness)
    const retryable = mapUploadGovernanceWorkDocumentToRecord(
      harness.documents("upload_governance_work")[0]!
    )
    expect(clearedRoot).toMatchObject({
      schemaVersion: 7,
      state: "MODERATION_PENDING",
      version: heldRoot.version + 1,
      governanceEpoch: heldRoot.governanceEpoch,
      activeHoldCount: 0,
    })
    expect(retryable).toMatchObject({
      status: "RETRY_WAIT",
      version: blocked.version + 1,
      activeLease: null,
      attemptCount: 0,
    })
    expect(harness.documents("audit_events").at(-2)).toMatchObject({
      actionCode: "upload.governance_work.operator_revalidated",
      targetId: P32D_INTEGRITY_WORK_ID,
      beforeStatus: "BLOCKED",
      afterStatus: "RETRY_WAIT",
      rootVersion: clearedRoot.version,
      governanceEpoch: clearedRoot.governanceEpoch,
    })
    const downstreamDueAt = retryable.nextAttemptAt
    if (!downstreamDueAt) throw new Error("Missing downstream retry due")

    const resumed = await runRequiredSystemWorkerTransaction(
      harness.client,
      seeded.system,
      (context) =>
        workRepository.claim(context, {
          workId: retryable.workId,
          expectedWorkVersion: retryable.version,
          expectedRootVersion: clearedRoot.version,
          rootVersion: clearedRoot.version,
          governanceEpoch: clearedRoot.governanceEpoch,
          sourceManifestDigest: retryable.sourceManifestDigest,
          sourceObjectVersion: retryable.sourceObjectVersion,
          sourceSha256: retryable.sourceSha256,
          sourceSizeBytes: retryable.sourceSizeBytes,
          stage: retryable.stage,
          policyId: retryable.policyId,
          policyVersion: retryable.policyVersion,
          policyDigest: retryable.policyDigest,
          providerCode: retryable.providerCode,
          principal: seeded.system.systemWorker,
          attemptId: P32D_INTEGRITY_ATTEMPT_ID,
          leaseId: P32D_INTEGRITY_LEASE_ID,
          now: downstreamDueAt,
        })
    )
    expect(resumed.ok).toBe(true)
    if (!resumed.ok) throw new Error(resumed.code)
    expect(resumed.value).toMatchObject({
      status: "LEASED",
      attemptCount: 1,
      version: retryable.version + 1,
      activeLease: {
        rootVersionAtClaim: clearedRoot.version,
        governanceEpochAtClaim: clearedRoot.governanceEpoch,
      },
    })
  })

  it("rejects a v7 active claim with one cancellation receipt and no resurrection", async () => {
    const harness = createUploadTestHarness()
    const seeded = await seedP32dMalwareRoot(harness, true)
    const claimed = await claimP32dMalware(harness, seeded)
    const coordinator = createUploadCoordinator(harness)
    const rejectedAt = new Date(claimed.claim.claimedAt.getTime() + 1)
    runtimeBoundary.now.mockReturnValue(rejectedAt)
    const lateResult = malwareCommitCommand(
      claimed.root,
      claimed.claim,
      seeded.source,
      "SAFE"
    )

    transactionValue(
      await coordinator.rejectUpload(uploadTestContext(), {
        uploadId: claimed.root.uploadId,
        expectedUploadVersion: claimed.root.version,
        reasonCode: "OWNER_REJECTED",
      })
    )
    const rejected = currentRoot(harness)
    expect(rejected).toMatchObject({
      schemaVersion: 7,
      state: "REJECTED",
      version: claimed.root.version + 1,
      governanceEpoch: claimed.root.governanceEpoch,
      currentScanAttempt: null,
      nextAttemptAt: null,
      scanAttemptReceipts: [
        {
          result: "CANCELLED",
          acceptedDecisionId: null,
          normalizedEvidenceDigest: null,
        },
      ],
    })
    const stale = await runRequiredSystemWorkerTransaction(
      harness.client,
      seeded.system,
      (context) =>
        seeded.repository.commitServiceMediaMalwareResult(
          context,
          lateResult.command
        )
    )
    expect(stale).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(currentRoot(harness)).toEqual(rejected)
    expect(harness.documents("upload_decisions")).toHaveLength(0)
  })

  it("loses the root CAS when the active claim clears at the same version", async () => {
    const harness = createUploadTestHarness()
    const seeded = await seedP32dMalwareRoot(harness, true)
    const claimed = await claimP32dMalware(harness, seeded)
    const coordinator = createUploadCoordinator(harness)
    runtimeBoundary.now.mockReturnValue(
      new Date(claimed.claim.leaseExpiresAt.getTime())
    )
    let raced = false
    let reclaimSucceeded = false
    const auditCountBeforeRace = harness.documents("audit_events").length
    harness.observeOperations(async (collection, operation) => {
      if (
        raced ||
        collection !== "uploads" ||
        operation !== "findOneAndUpdate"
      ) {
        return
      }
      raced = true
      const reclaimed = await runRequiredSystemWorkerTransaction(
        harness.overlappingClient,
        p32dSystemContext("worker-lifecycle-race"),
        (context) =>
          seeded.repository.reclaimExpiredServiceMediaMalwareScan(context, {
            uploadId: claimed.root.uploadId,
            expectedRootVersion: claimed.root.version,
            expectedGovernanceEpoch: claimed.root.governanceEpoch,
            attemptId: claimed.claim.attemptId,
            leaseId: claimed.claim.leaseId,
            expiredLeaseOwnerId: claimed.claim.leaseOwnerId,
            claimReceiptDigest: claimed.claim.claimReceiptDigest,
            reclaimedAt: new Date(claimed.claim.leaseExpiresAt.getTime()),
          })
      )
      reclaimSucceeded = reclaimed.ok
    })

    const loser = await coordinator.applyUploadHold(uploadTestContext(), {
      uploadId: claimed.root.uploadId,
      expectedUploadVersion: claimed.root.version,
      holdId: P32D_HOLD_ID,
      holdType: "SECURITY",
      reasonCode: "GOVERNANCE_REVIEW",
      idempotencyKey: "p32d-hold-race",
    })
    expect(reclaimSucceeded).toBe(true)
    expect(loser).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(harness.documents("upload_holds")).toHaveLength(0)
    expect(harness.documents("audit_events")).toHaveLength(
      auditCountBeforeRace
    )
  })

  it.each([
    ["CLEAN", "SAFE", "SCAN_CLEAN"],
    ["INFECTED", "MALWARE_DETECTED", "REJECTED"],
  ] as const)(
    "persists one normalized %s decision and cannot resurrect it",
    async (_mapping, malwareResult, expectedState) => {
      const harness = createUploadTestHarness()
      const seeded = await seedP32dMalwareRoot(harness)
      const claimed = await claimP32dMalware(harness, seeded)
      const composed = malwareCommitCommand(
        claimed.root,
        claimed.claim,
        seeded.source,
        malwareResult
      )

      if (malwareResult === "SAFE") {
        for (const changed of [
          {
            ...composed.command,
            expectedRootVersion: composed.command.expectedRootVersion + 1,
          },
          {
            ...composed.command,
            expectedGovernanceEpoch:
              composed.command.expectedGovernanceEpoch + 1,
          },
          {
            ...composed.command,
            claimReceiptDigest: "f".repeat(64),
          },
        ]) {
          const stale = await runRequiredSystemWorkerTransaction(
            harness.client,
            seeded.system,
            (context) =>
              seeded.repository.commitServiceMediaMalwareResult(
                context,
                changed
              )
          )
          expect(stale).toMatchObject({
            ok: false,
            failure: { code: "VERSION_CONFLICT" },
          })
          expect(harness.documents("upload_decisions")).toHaveLength(0)
          expect(mapUploadDocumentToRecord(harness.documents("uploads")[0]!)).toMatchObject({
            state: "SCANNING",
            version: claimed.root.version,
            governanceEpoch: claimed.root.governanceEpoch,
          })
        }
      }

      const committed = await runRequiredSystemWorkerTransaction(
        harness.client,
        seeded.system,
        (context) =>
          seeded.repository.commitServiceMediaMalwareResult(
            context,
            composed.command
          )
      )
      expect(committed.ok).toBe(true)
      if (!committed.ok) throw new Error(committed.code)
      expect(committed.value.root).toMatchObject({
        state: expectedState,
        version: claimed.root.version + 1,
        governanceEpoch: claimed.root.governanceEpoch + 1,
        acceptedOrderWatermark: 1,
        effectiveDecisionCount: 1,
        currentScanAttempt: null,
      })
      expect(committed.value.root.scanAttemptReceipts).toHaveLength(1)
      expect(committed.value.root.scanAttemptReceipts[0]).toMatchObject({
        result: malwareResult,
        normalizedEvidenceDigest:
          composed.decision.normalizedEvidenceDigest,
        acceptedDecisionId: composed.decision.decisionId,
      })
      const persistedDecisions = harness.documents("upload_decisions")
      expect(persistedDecisions).toHaveLength(1)
      const persistedDecision = mapUploadDecisionDocumentToRecord(
        persistedDecisions[0]!
      )
      expect(persistedDecision).toMatchObject({
        decisionId: composed.decision.decisionId,
        result: composed.decision.result,
        normalizedEvidenceDigest:
          composed.decision.normalizedEvidenceDigest,
        normalizedEvidence: {
          kind: "MALWARE_RESULT",
          evidence: {
            result: malwareResult,
            attemptId: claimed.claim.attemptId,
            leaseId: claimed.claim.leaseId,
            claimReceiptDigest: claimed.claim.claimReceiptDigest,
            rootVersionAtClaim: claimed.claim.rootVersionAtClaim,
            governanceEpochAtClaim: claimed.claim.governanceEpochAtClaim,
          },
        },
      })

      const replay = await runRequiredSystemWorkerTransaction(
        harness.client,
        seeded.system,
        (context) =>
          seeded.repository.commitServiceMediaMalwareResult(
            context,
            composed.command
          )
      )
      expect(replay).toMatchObject({
        ok: false,
        failure: { code: "VERSION_CONFLICT" },
      })
      expect(harness.documents("upload_decisions")).toHaveLength(1)
      expect(mapUploadDocumentToRecord(harness.documents("uploads")[0]!)).toEqual(
        committed.value.root
      )

      if (malwareResult === "SAFE") {
        const guardedRoot = committed.value.root
        const emptyEffectiveDecisions = Object.freeze({
          MALWARE_SCAN: null,
          FACE_DETECTION: null,
          MEDIA_INTEGRITY: null,
          IMAGE_SAFETY: null,
          CONTENT_MODERATION: null,
        })
        const approval = await runRequiredSystemWorkerTransaction(
          harness.client,
          seeded.system,
          (context) =>
            seeded.repository.approveServiceMediaGovernance(context, {
              uploadId: guardedRoot.uploadId,
              expectedRootVersion: guardedRoot.version,
              expectedGovernanceEpoch: guardedRoot.governanceEpoch,
              governanceSeal: {
                schemaVersion: 3,
                sealDigest: "1".repeat(64),
                governanceEpoch: guardedRoot.governanceEpoch,
                acceptedOrderWatermark: guardedRoot.acceptedOrderWatermark,
                effectiveDecisionCount: guardedRoot.effectiveDecisionCount,
                effectiveDecisionSetDigest:
                  guardedRoot.effectiveDecisionSetDigest,
                effectiveDecisions: emptyEffectiveDecisions,
                sourceManifestDigest: seeded.source.manifestDigest,
                sealedAt: new Date(composed.committedAt.getTime() + 1),
              },
              approvedAt: new Date(composed.committedAt.getTime() + 1),
            })
        )
        expect(approval).toMatchObject({
          ok: false,
          failure: { code: "STATE_CONFLICT" },
        })
        const finalization = await runRequiredSystemWorkerTransaction(
          harness.client,
          seeded.system,
          (context) =>
            seeded.repository.finalizeServiceMediaGovernance(context, {
              uploadId: guardedRoot.uploadId,
              expectedRootVersion: guardedRoot.version,
              expectedGovernanceEpoch: guardedRoot.governanceEpoch,
              expectedSealDigest: "1".repeat(64),
              targetSet: guardedRoot.targetSet as never,
              authorityMode: "TEST_FAKE",
              decoderFingerprintDigest: "2".repeat(64),
              authorizedTargets: Object.freeze([]),
              finalizedAt: new Date(composed.committedAt.getTime() + 2),
            })
        )
        expect(finalization).toMatchObject({
          ok: false,
          failure: { code: "STATE_CONFLICT" },
        })
        expect(mapUploadDocumentToRecord(harness.documents("uploads")[0]!)).toEqual(
          guardedRoot
        )
      } else {
        const terminalRoot = committed.value.root
        const claimedAt = new Date(terminalRoot.updatedAt.getTime() + 1)
        const forbiddenClaim = await runRequiredSystemWorkerTransaction(
          harness.client,
          seeded.system,
          (context) =>
            seeded.repository.claimServiceMediaMalwareScan(context, {
              uploadId: terminalRoot.uploadId,
              expectedRootVersion: terminalRoot.version,
              expectedGovernanceEpoch: terminalRoot.governanceEpoch,
              attemptId: "20000000-0000-4000-8000-000000000001",
              leaseId: "20000000-0000-4000-8000-000000000002",
              sourceManifestDigest: seeded.source.manifestDigest,
              sourceObjectVersion: seeded.source.objectVersion,
              sourceSha256: seeded.source.checksumDigest,
              sourceSizeBytes: seeded.source.actualSizeBytes,
              scanPolicyId:
                P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
              scanPolicyVersion:
                P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
              scanPolicyDigest: P32D_SCAN_POLICY_DIGEST,
              providerCode:
                P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode,
              claimedAt,
              leaseExpiresAt: new Date(claimedAt.getTime() + 300_000),
            })
        )
        expect(forbiddenClaim).toMatchObject({
          ok: false,
          failure: { code: "VERSION_CONFLICT" },
        })
        expect(mapUploadDocumentToRecord(harness.documents("uploads")[0]!)).toEqual(
          terminalRoot
        )
        expect(harness.documents("upload_decisions")).toHaveLength(1)
      }
    }
  )

  it("rejects an old malware result after one exact lease reclaim", async () => {
    const harness = createUploadTestHarness()
    const seeded = await seedP32dMalwareRoot(harness)
    const claimed = await claimP32dMalware(harness, seeded)
    const oldResult = malwareCommitCommand(
      claimed.root,
      claimed.claim,
      seeded.source,
      "SAFE"
    )
    const reclaimer = p32dSystemContext("worker-lifecycle-0002")
    const reclaimed = await runRequiredSystemWorkerTransaction(
      harness.client,
      reclaimer,
      (context) =>
        seeded.repository.reclaimExpiredServiceMediaMalwareScan(context, {
          uploadId: claimed.root.uploadId,
          expectedRootVersion: claimed.root.version,
          expectedGovernanceEpoch: claimed.root.governanceEpoch,
          attemptId: claimed.claim.attemptId,
          leaseId: claimed.claim.leaseId,
          expiredLeaseOwnerId: claimed.claim.leaseOwnerId,
          claimReceiptDigest: claimed.claim.claimReceiptDigest,
          reclaimedAt: new Date(claimed.claim.leaseExpiresAt.getTime()),
        })
    )
    expect(reclaimed.ok).toBe(true)
    if (!reclaimed.ok) throw new Error(reclaimed.code)
    expect(reclaimed.value).toMatchObject({
      state: "SCAN_ERROR",
      version: claimed.root.version,
      governanceEpoch: claimed.root.governanceEpoch,
      currentScanAttempt: null,
    })
    expect(reclaimed.value.scanAttemptReceipts).toHaveLength(1)
    expect(reclaimed.value.scanAttemptReceipts[0]).toMatchObject({
      result: "RETRYABLE_FAILURE",
      failureCode: "LEASE_EXPIRED",
      acceptedDecisionId: null,
      normalizedEvidenceDigest: null,
    })

    const late = await runRequiredSystemWorkerTransaction(
      harness.client,
      seeded.system,
      (context) =>
        seeded.repository.commitServiceMediaMalwareResult(
          context,
          oldResult.command
        )
    )
    expect(late).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(harness.documents("upload_decisions")).toHaveLength(0)
    expect(mapUploadDocumentToRecord(harness.documents("uploads")[0]!)).toEqual(
      reclaimed.value
    )
  })
})
