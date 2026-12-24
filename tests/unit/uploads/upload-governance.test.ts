import { describe, expect, it } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import {
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
  EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
  digestDecisionSet,
  digestTargetSet,
  digestUploadDecisionCommand,
  digestUploadIdempotencyKey,
} from "@/lib/uploads/canonical"
import type {
  UploadDecision,
  UploadRecord,
  UploadTargetObjectManifest,
} from "@/lib/uploads/contracts"
import {
  createUploadGovernanceSeal,
  evaluateServiceMediaGovernanceForApproval,
  evaluateUploadForPreApproval,
  governanceSealMatchesCurrent,
  isServiceMediaGovernanceApprovalCapability,
  validateUploadDecision,
} from "@/lib/uploads/governance"
import {
  isServiceMediaDerivativeExecutionCapability,
  issueServiceMediaDerivativeExecutionCapability,
  runProductionImageDerivativeWorkerJob,
  type ServiceMediaCurrentDerivativeAuthority,
} from "@/lib/uploads/image-inspection"
import {
  digestGovernanceAttemptReceipt,
  digestGovernanceClaimReceipt,
  digestNormalizedGovernanceEvidence,
  GOVERNANCE_WORK_LEASE_DURATION_MS,
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY,
  projectGovernanceDimensions,
  type NormalizedGovernanceDecisionEvidenceV1,
  type UploadGovernanceWorkRecordV1,
  type UploadGovernanceWorkStage,
} from "@/lib/uploads/governance-work"
import {
  createUploadObjectManifest,
  createUploadTargetObjectManifest,
  createUploadTargetSet,
  validateUploadTargetSet,
  validateUploadTargetObjectManifest,
} from "@/lib/uploads/manifest"
import {
  getApprovedUploadPurposePolicy,
  isExactUploadPurposePolicy,
  recomputeUploadPurposePolicyDigest,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
  SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
  type UploadPurposePolicy,
} from "@/lib/uploads/policy"
import {
  createInitialUploadRetention,
  createInitialUploadRetentionClocks,
  getApprovedUploadRetentionPolicy,
} from "@/lib/uploads/retention"
import { createUploadRuntimeAuthority } from "@/tests/unit/db/upload-test-harness"

const OWNER = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const UPLOAD_ID = "44444444-4444-4444-8444-444444444444"
const NOW = new Date("2026-08-24T00:00:10.000Z")
const DIGEST_A = "a".repeat(64)

function sourceManifest() {
  const result = createUploadObjectManifest({
    manifestId: "55555555-5555-4555-8555-555555555555",
    storageProvider: "TEST_FAKE",
    objectKey: "quarantine/source.png",
    objectVersion: "v1",
    checksumDigest: DIGEST_A,
    actualSizeBytes: 128,
    detectedMimeType: "image/png",
    bindingPolicyId: "test-binding",
    bindingPolicyVersion: "v1",
    boundAt: NOW,
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

function target(
  sourceDigest: string,
  overrides: Partial<
    Parameters<typeof createUploadTargetObjectManifest>[0]
  > = {}
): UploadTargetObjectManifest {
  const result = createUploadTargetObjectManifest({
    manifestId: "66666666-6666-4666-8666-666666666666",
    role: "PRIVATE_FINAL",
    variant: "PRIMARY",
    storageProvider: "TEST_FAKE",
    bucketCode: "private_finalized",
    objectKey: "private/final.png",
    objectVersion: "v1",
    checksumDigest: "b".repeat(64),
    actualSizeBytes: 120,
    detectedMimeType: "image/png",
    sourceManifestDigest: sourceDigest,
    relationshipType: "IDENTITY_PRIVATE",
    transformPolicyId: "identity-copy",
    transformPolicyVersion: "v1",
    transformParametersDigest: null,
    bindingPolicyId: "test-finalization",
    bindingPolicyVersion: "v1",
    boundAt: NOW,
    ...overrides,
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

function sealedTargetSet(
  sourceDigest: string,
  targets: readonly UploadTargetObjectManifest[]
) {
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    sourceManifestDigest: sourceDigest,
    targetCount: targets.length,
    targets: Object.freeze([...targets]),
  })
  return Object.freeze({
    ...facts,
    targetSetDigest: digestTargetSet(facts),
  })
}

function safeDecision(sourceDigest: string): UploadDecision {
  const idempotencyKeyDigest = digestUploadIdempotencyKey(
    `decision:${UPLOAD_ID}`,
    "decision-key-0001"
  )
  return Object.freeze({
    decisionId: "77777777-7777-4777-8777-777777777777",
    uploadId: UPLOAD_ID,
    sourceManifestDigest: sourceDigest,
    decisionType: "MALWARE_SCAN",
    decisionSource: "SCANNER",
    result: "SAFE",
    publicReasonCode: "UPLOAD_PENDING",
    internalReasonCode: "MALWARE_SAFE",
    providerCode: "test-scanner",
    providerEventDigest: "c".repeat(64),
    policyId: "malware-policy",
    policyVersion: "v1",
    scanAttemptId: "88888888-8888-4888-8888-888888888888",
    scanLeaseId: "99999999-9999-4999-8999-999999999999",
    requestId: "req_001",
    correlationId: "corr_001",
    evidenceRef: null,
    idempotencyKeyDigest,
    commandDigest: digestUploadDecisionCommand({ command: "safe" }),
    expectedUploadVersion: 5,
    acceptedOrder: 1,
    acceptedUploadVersion: 6,
    governanceEpoch: 1,
    createdAt: NOW,
    normalizedEvidence: null,
    normalizedEvidenceDigest: null,
  })
}

function approvableRoot(): {
  upload: UploadRecord
  decision: UploadDecision
  runtime: ReturnType<typeof createUploadRuntimeAuthority>
} {
  const runtime = createUploadRuntimeAuthority()
  const source = sourceManifest()
  const decision = safeDecision(source.manifestDigest)
  const decisionDigest = digestDecisionSet([decision])
  const targetFacts = Object.freeze({
    schemaVersion: 1 as const,
    sourceManifestDigest: source.manifestDigest,
    targetCount: 0,
    targets: Object.freeze([]),
  })
  const upload: UploadRecord = Object.freeze({
    uploadId: UPLOAD_ID,
    ownerUserId: OWNER,
    purpose: "avatar",
    parentType: "account_profile",
    parentId: runtime.parent.parentId,
    parentVersion: runtime.parent.parentVersion,
    parentRelationship: runtime.parent.relationship,
    parentAuthorityDigest: runtime.parent.authorityDigest,
    maximumExposure: runtime.purposePolicy.maximumExposure,
    exposureClass: runtime.purposePolicy.exposureClass,
    purposePolicyVersion: runtime.purposePolicy.policyVersion,
    purposePolicyDigest: runtime.purposePolicy.policyDigest,
    governancePolicyVersion: runtime.purposePolicy.governancePolicyVersion,
    state: "SCAN_CLEAN",
    version: 6,
    clientMetadata: Object.freeze({
      filename: "source.png",
      declaredMimeType: "image/png",
      declaredSizeBytes: 128,
      declaredSha256: null,
    }),
    authoritativeMetadata: Object.freeze({
      detectedMimeType: source.detectedMimeType,
      actualSizeBytes: source.actualSizeBytes,
      sha256: source.checksumDigest,
    }),
    sourceManifest: source,
    targetSet: Object.freeze({
      ...targetFacts,
      targetSetDigest: digestTargetSet(targetFacts),
    }),
    scanAttemptNumber: 1,
    currentScanAttempt: Object.freeze({
      attemptId: decision.scanAttemptId!,
      leaseId: decision.scanLeaseId!,
      uploadId: UPLOAD_ID,
      attemptNumber: 1,
      status: "ACCEPTED",
      sourceManifestDigest: source.manifestDigest,
      scanPolicyId: decision.policyId,
      scanPolicyVersion: decision.policyVersion,
      providerCode: decision.providerCode,
      rootVersionAtStart: 5,
      governanceEpochAtStart: 0,
      startedAt: new Date("2026-08-24T00:00:00.000Z"),
      leaseExpiresAt: new Date("2026-08-24T00:01:00.000Z"),
      maximumLeaseMs: 60_000,
      acceptedDecisionId: decision.decisionId,
    }),
    intentExpiresAt: new Date("2026-08-24T00:02:00.000Z"),
    expiredAt: null,
    nextAttemptAt: null,
    intentIdempotencyKeyDigest: "d".repeat(64),
    intentCommandDigest: "e".repeat(64),
    intentResultVersion: 1,
    requestId: "req_001",
    correlationId: "corr_001",
    publicReasonCode: "UPLOAD_PENDING",
    governanceEpoch: 1,
    acceptedOrderWatermark: 1,
    effectiveDecisionCount: 1,
    effectiveDecisionSetDigest: decisionDigest,
    governanceSeal: null,
    governanceSealStatus: "NONE",
    referenceEpoch: 0,
    activeReferenceCount: 0,
    activeReferenceSetDigest: EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    deliveryFence: 0,
    deletionReceiptId: null,
    deletionReceiptDigest: null,
    createdAt: new Date("2026-08-24T00:00:00.000Z"),
    updatedAt: NOW,
    retention: createInitialUploadRetention(runtime.retentionPolicy),
    ...createInitialUploadRetentionClocks(),
  })
  return { upload, decision, runtime }
}

function restrictedPurposePolicy(): UploadPurposePolicy {
  const runtime = createUploadRuntimeAuthority()
  const { policyDigest: ignoredDigest, ...base } = runtime.purposePolicy
  void ignoredDigest
  const facts: Omit<UploadPurposePolicy, "policyDigest"> = Object.freeze({
    ...base,
    purpose: "identity_evidence",
    policyVersion: "identity-evidence-policy-v1",
    exposureClass: "restricted",
    maximumExposure: "restricted",
    allowedParentTypes: Object.freeze(["identity_workflow"] as const),
    governancePolicyVersion: "identity-evidence-governance-v1",
    targetRules: Object.freeze([
      Object.freeze({
        role: "PRIVATE_FINAL" as const,
        variants: Object.freeze(["PRIMARY"] as const),
        relationships: Object.freeze(["IDENTITY_PRIVATE"] as const),
        detectedMimeTypes: Object.freeze(["image/png"] as const),
        transformPolicyId: "identity-copy",
        transformPolicyVersion: "v1",
        transformParametersDigests: Object.freeze([null] as const),
        bindingPolicyId: "test-finalization",
        bindingPolicyVersion: "v1",
        required: true,
      }),
    ]),
    retentionPolicyVersion: "identity-evidence-retention-v1",
    retentionClass: "identity-evidence-retention",
  })
  return Object.freeze({
    ...facts,
    policyDigest: recomputeUploadPurposePolicyDigest(facts),
  })
}

const SERVICE_MEDIA_ROOT_VERSION = 14
const SERVICE_MEDIA_POLICY_DIGEST = "9".repeat(64)

function withEvidenceDigest<T extends NormalizedGovernanceDecisionEvidenceV1>(
  envelope: T
): T {
  const evidenceDigest = digestNormalizedGovernanceEvidence(envelope)
  return Object.freeze({
    ...envelope,
    evidence: Object.freeze({ ...envelope.evidence, evidenceDigest }),
  }) as T
}

function serviceMediaApprovalFixture(): {
  upload: UploadRecord
  decisions: readonly UploadDecision[]
  works: readonly UploadGovernanceWorkRecordV1[]
  policy: UploadPurposePolicy
} {
  const source = sourceManifest()
  const policy = getApprovedUploadPurposePolicy("service_media")
  const retention = getApprovedUploadRetentionPolicy("service_media")
  if (!policy || !retention) throw new Error("Missing service-media policy")
  const workStages = [
    "MEDIA_INTEGRITY",
    "IMAGE_SAFETY",
    "CONTENT_MODERATION",
  ] as const
  const works: UploadGovernanceWorkRecordV1[] = []
  const decisions: UploadDecision[] = []

  const malwareAttemptId = "10000000-0000-4000-8000-000000000001"
  const malwareLeaseId = "10000000-0000-4000-8000-000000000002"
  const malwareEvidence = withEvidenceDigest({
    kind: "MALWARE_RESULT",
    evidence: {
      schemaVersion: 1,
      decisionType: "MALWARE_SCAN",
      authorityClass: "TEST_FAKE",
      providerCode: P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode,
      providerContractVersion:
        P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerContractVersion,
      endpointCode: P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.endpointCode,
      scanPolicyId: P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
      scanPolicyVersion:
        P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
      scanPolicyDigest: SERVICE_MEDIA_POLICY_DIGEST,
      sourceManifestDigest: source.manifestDigest,
      sourceObjectVersion: source.objectVersion,
      sourceSha256: source.checksumDigest,
      sourceSizeBytes: source.actualSizeBytes,
      attemptId: malwareAttemptId,
      leaseId: malwareLeaseId,
      leaseOwnerId: "malware-owner-v1",
      claimReceiptDigest: "1".repeat(64),
      rootVersionAtClaim: 10,
      governanceEpochAtClaim: 0,
      result: "SAFE",
      detectionCount: 0,
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
      observedAt: NOW,
      evidenceDigest: "0".repeat(64),
    },
  })
  decisions.push(
    Object.freeze({
      ...safeDecision(source.manifestDigest),
      decisionId: "70000000-0000-4000-8000-000000000001",
      providerCode: malwareEvidence.evidence.providerCode,
      providerEventDigest: null,
      policyId: malwareEvidence.evidence.scanPolicyId,
      policyVersion: malwareEvidence.evidence.scanPolicyVersion,
      scanAttemptId: malwareAttemptId,
      scanLeaseId: malwareLeaseId,
      evidenceRef: `scan:${malwareAttemptId}`,
      expectedUploadVersion: 10,
      acceptedUploadVersion: 11,
      acceptedOrder: 1,
      governanceEpoch: 1,
      normalizedEvidence: malwareEvidence,
      normalizedEvidenceDigest: malwareEvidence.evidence.evidenceDigest,
    })
  )

  for (const [offset, stage] of workStages.entries()) {
    const decisionIndex = offset + 1
    const workId = `20000000-0000-4000-8000-${String(decisionIndex).padStart(12, "0")}`
    const attemptId = `30000000-0000-4000-8000-${String(decisionIndex).padStart(12, "0")}`
    const leaseId = `40000000-0000-4000-8000-${String(decisionIndex).padStart(12, "0")}`
    const expectedRootVersion = 10 + decisionIndex
    const providerCode =
      stage === "MEDIA_INTEGRITY"
        ? P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY.engineCode
        : stage === "IMAGE_SAFETY"
          ? P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY.providerCode
          : P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION.providerCode
    const policyId =
      stage === "MEDIA_INTEGRITY"
        ? "service-media-integrity-v1"
        : stage === "IMAGE_SAFETY"
          ? P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY.policyId
          : P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION.policyId
    const policyVersion = "v1"
    const policyDigest =
      stage === "MEDIA_INTEGRITY"
        ? SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST
        : `${decisionIndex + 1}`.repeat(64)
    const claimFacts = Object.freeze({
      schemaVersion: 1 as const,
      workId,
      uploadId: UPLOAD_ID,
      stage: stage as UploadGovernanceWorkStage,
      expectedWorkVersion: 1,
      claimedWorkVersion: 2,
      expectedRootVersion,
      rootVersionAtClaim: expectedRootVersion,
      governanceEpochAtClaim: decisionIndex,
      sourceManifestDigest: source.manifestDigest,
      sourceObjectVersion: source.objectVersion,
      sourceSha256: source.checksumDigest,
      sourceSizeBytes: source.actualSizeBytes,
      policyId,
      policyVersion,
      policyDigest,
      providerCode,
      attemptId,
      leaseId,
      leaseOwnerId: `stage-owner-${decisionIndex}`,
      attemptNumber: 1,
      workerPrincipalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
      claimedAt: NOW,
      expiresAt: new Date(NOW.getTime() + 300_000),
    })
    const claim = Object.freeze({
      ...claimFacts,
      claimReceiptDigest: digestGovernanceClaimReceipt(claimFacts),
    })
    const envelope = withEvidenceDigest(
      (stage === "MEDIA_INTEGRITY"
        ? {
            kind: "MEDIA_INTEGRITY_SAFE",
            evidence: {
              schemaVersion: 1,
              decisionType: "MEDIA_INTEGRITY",
              engineAuthorityClass: "TEST_FAKE",
              engineCode: providerCode,
              engineContractVersion:
                P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY
                  .engineContractVersion,
              workId,
              workVersionAtClaim: 2,
              attemptId,
              leaseId,
              leaseOwnerId: claim.leaseOwnerId,
              claimReceiptDigest: claim.claimReceiptDigest,
              rootVersionAtClaim: expectedRootVersion,
              governanceEpochAtClaim: decisionIndex,
              sourceManifestDigest: source.manifestDigest,
              sourceObjectVersion: source.objectVersion,
              sourceSha256: source.checksumDigest,
              sourceSizeBytes: source.actualSizeBytes,
              detectedMimeType: "image/png",
              orientedWidth: 8,
              orientedHeight: 8,
              decodedPixels: 64,
              frameCount: 1,
              hasAlpha: true,
              byteParserPolicyId: "service-media-container-v1",
              byteParserPolicyVersion: "v1",
              decoderPolicyId: policyId,
              decoderPolicyVersion: policyVersion,
              decoderPolicyDigest: policyDigest,
              decoderFingerprintDigest: "8".repeat(64),
              observedAt: NOW,
              evidenceDigest: "0".repeat(64),
            },
          }
        : {
            kind: "EXTERNAL_POLICY_RESULT",
            evidence: {
              schemaVersion: 1,
              decisionType: stage,
              providerAuthorityClass: "TEST_FAKE",
              providerCode,
              providerContractVersion:
                stage === "IMAGE_SAFETY"
                  ? P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY
                      .providerContractVersion
                  : P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION
                      .providerContractVersion,
              sourceManifestDigest: source.manifestDigest,
              sourceObjectVersion: source.objectVersion,
              sourceSha256: source.checksumDigest,
              sourceSizeBytes: source.actualSizeBytes,
              workId,
              workVersionAtClaim: 2,
              attemptId,
              leaseId,
              leaseOwnerId: claim.leaseOwnerId,
              claimReceiptDigest: claim.claimReceiptDigest,
              rootVersionAtClaim: expectedRootVersion,
              governanceEpochAtClaim: decisionIndex,
              policyId,
              policyVersion,
              policyDigest,
              result: "SAFE",
              normalizedOutcomeCode: "TEST_FAKE_SAFE",
              normalizedScore: null,
              observedAt: NOW,
              evidenceDigest: "0".repeat(64),
            },
          }) as NormalizedGovernanceDecisionEvidenceV1
    )
    const evidence = envelope.evidence
    const attemptFacts = Object.freeze({
      claim,
      result: "SAFE" as const,
      failureClass: null,
      failureDisposition: null,
      failureCode: null,
      normalizedEvidenceDigest: evidence.evidenceDigest,
      finishedAt: NOW,
    })
    const attempt = Object.freeze({
      ...attemptFacts,
      attemptReceiptDigest: digestGovernanceAttemptReceipt(attemptFacts),
    })
    works.push(
      Object.freeze({
        workId,
        uploadId: UPLOAD_ID,
        sourceManifestDigest: source.manifestDigest,
        sourceObjectVersion: source.objectVersion,
        sourceSha256: source.checksumDigest,
        sourceSizeBytes: source.actualSizeBytes,
        stage,
        status: "SUCCEEDED",
        policyId,
        policyVersion,
        policyDigest,
        providerCode,
        rootVersionAtEnqueue: expectedRootVersion,
        governanceEpochAtEnqueue: decisionIndex,
        scheduleOriginAt: NOW,
        nextAttemptAt: null,
        attemptCount: 1,
        activeLease: null,
        attempts: Object.freeze([attempt]),
        stagedTargets: Object.freeze([]),
        stagedTargetDisposition: "NONE",
        stagedTargetRetentionClass: "service-media-staged-derivative-byte-v1",
        stagedTargetRetentionPolicyVersion: "v1",
        stagedTargetRetentionPolicyDigest: "7".repeat(64),
        stagedTargetRetentionAnchorAt: null,
        stagedTargetDeletionEligibleAt: null,
        version: 3,
        createdAt: NOW,
        updatedAt: NOW,
      })
    )
    decisions.push(
      Object.freeze({
        ...safeDecision(source.manifestDigest),
        decisionId: `70000000-0000-4000-8000-${String(decisionIndex + 1).padStart(12, "0")}`,
        decisionType: stage,
        decisionSource:
          stage === "MEDIA_INTEGRITY" ? "GOVERNANCE" : "MODERATOR",
        providerCode,
        providerEventDigest: null,
        policyId,
        policyVersion,
        scanAttemptId: null,
        scanLeaseId: null,
        evidenceRef: `gw:${workId}:${attemptId}`,
        expectedUploadVersion: expectedRootVersion,
        acceptedUploadVersion: expectedRootVersion + 1,
        acceptedOrder: decisionIndex + 1,
        governanceEpoch: decisionIndex + 1,
        normalizedEvidence: envelope,
        normalizedEvidenceDigest: evidence.evidenceDigest,
      })
    )
  }

  const decisionSetDigest = digestDecisionSet(decisions)
  const targetFacts = Object.freeze({
    schemaVersion: 1 as const,
    sourceManifestDigest: source.manifestDigest,
    targetCount: 0,
    targets: Object.freeze([]),
  })
  const upload = Object.freeze({
    ...approvableRoot().upload,
    purpose: "service_media" as const,
    parentType: "service_gig" as const,
    maximumExposure: policy.maximumExposure,
    exposureClass: policy.exposureClass,
    purposePolicyVersion: policy.policyVersion,
    purposePolicyDigest: policy.policyDigest,
    governancePolicyVersion: policy.governancePolicyVersion,
    state: "MODERATION_PENDING" as const,
    version: SERVICE_MEDIA_ROOT_VERSION,
    sourceManifest: source,
    authoritativeMetadata: Object.freeze({
      detectedMimeType: source.detectedMimeType,
      actualSizeBytes: source.actualSizeBytes,
      sha256: source.checksumDigest,
    }),
    targetSet: Object.freeze({
      ...targetFacts,
      targetSetDigest: digestTargetSet(targetFacts),
    }),
    currentScanAttempt: null,
    governanceEpoch: 4,
    acceptedOrderWatermark: 4,
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: decisionSetDigest,
    governanceSeal: null,
    governanceSealStatus: "NONE" as const,
    retention: createInitialUploadRetention(retention),
  })
  return {
    upload,
    decisions: Object.freeze(decisions),
    works: Object.freeze(works),
    policy,
  }
}

function serviceMediaRetryApprovalFixture(includeNoDecisionReclaim: boolean): {
  upload: UploadRecord
  decisions: readonly UploadDecision[]
  works: readonly UploadGovernanceWorkRecordV1[]
  policy: UploadPurposePolicy
} {
  const fixture = serviceMediaApprovalFixture()
  const malwareDecision = fixture.decisions[0]!
  const integrityDecision = fixture.decisions[1]!
  const imageDecision = fixture.decisions[2]!
  const moderationDecision = fixture.decisions[3]!
  const imageWork = fixture.works[1]!
  const moderationWork = fixture.works[2]!
  const imageEnvelope = imageDecision.normalizedEvidence
  const moderationEnvelope = moderationDecision.normalizedEvidence
  if (
    imageEnvelope?.kind !== "EXTERNAL_POLICY_RESULT" ||
    moderationEnvelope?.kind !== "EXTERNAL_POLICY_RESULT"
  ) {
    throw new Error("Expected external-policy fixtures")
  }

  function claimFor(
    work: UploadGovernanceWorkRecordV1,
    attemptNumber: number,
    expectedWorkVersion: number,
    rootVersion: number,
    governanceEpoch: number,
    idSuffix: string
  ) {
    const template = work.attempts[0]!.claim
    const { claimReceiptDigest: ignoredDigest, ...base } = template
    void ignoredDigest
    const facts = Object.freeze({
      ...base,
      expectedWorkVersion,
      claimedWorkVersion: expectedWorkVersion + 1,
      expectedRootVersion: rootVersion,
      rootVersionAtClaim: rootVersion,
      governanceEpochAtClaim: governanceEpoch,
      attemptId: `31000000-0000-4000-8000-${idSuffix}`,
      leaseId: `41000000-0000-4000-8000-${idSuffix}`,
      leaseOwnerId: `retry-owner-${attemptNumber}`,
      attemptNumber,
    })
    return Object.freeze({
      ...facts,
      claimReceiptDigest: digestGovernanceClaimReceipt(facts),
    })
  }

  function attemptFor(
    claim: ReturnType<typeof claimFor>,
    input: Readonly<{
      result: "SAFE" | "RETRYABLE_FAILURE"
      failureClass: "PROVIDER_TIMEOUT" | null
      failureDisposition: "RETRYABLE_TO_MAX_FIVE" | null
      failureCode: string | null
      normalizedEvidenceDigest: string | null
    }>
  ) {
    const facts = Object.freeze({ ...input, claim, finishedAt: NOW })
    return Object.freeze({
      ...facts,
      attemptReceiptDigest: digestGovernanceAttemptReceipt(facts),
    })
  }

  const errorClaim = claimFor(imageWork, 1, 1, 12, 2, "000000000091")
  const errorEnvelope = withEvidenceDigest({
    ...imageEnvelope,
    evidence: {
      ...imageEnvelope.evidence,
      workVersionAtClaim: errorClaim.claimedWorkVersion,
      attemptId: errorClaim.attemptId,
      leaseId: errorClaim.leaseId,
      leaseOwnerId: errorClaim.leaseOwnerId,
      claimReceiptDigest: errorClaim.claimReceiptDigest,
      rootVersionAtClaim: errorClaim.rootVersionAtClaim,
      governanceEpochAtClaim: errorClaim.governanceEpochAtClaim,
      result: "ERROR",
      normalizedOutcomeCode: "TEST_FAKE_ERROR",
      evidenceDigest: "0".repeat(64),
    },
  })
  const errorAttempt = attemptFor(errorClaim, {
    result: "RETRYABLE_FAILURE",
    failureClass: "PROVIDER_TIMEOUT",
    failureDisposition: "RETRYABLE_TO_MAX_FIVE",
    failureCode: "TEST_PROVIDER_TIMEOUT",
    normalizedEvidenceDigest: errorEnvelope.evidence.evidenceDigest,
  })
  const errorDecision = Object.freeze({
    ...imageDecision,
    decisionId: "71000000-0000-4000-8000-000000000091",
    result: "ERROR" as const,
    internalReasonCode: "IMAGE_SAFETY_ERROR",
    evidenceRef: `gw:${imageWork.workId}:${errorClaim.attemptId}`,
    expectedUploadVersion: 12,
    acceptedUploadVersion: 13,
    acceptedOrder: 3,
    governanceEpoch: 3,
    normalizedEvidence: errorEnvelope,
    normalizedEvidenceDigest: errorEnvelope.evidence.evidenceDigest,
  })

  const reclaimClaim = includeNoDecisionReclaim
    ? claimFor(imageWork, 2, 3, 13, 3, "000000000092")
    : null
  const reclaimAttempt = reclaimClaim
    ? attemptFor(reclaimClaim, {
        result: "RETRYABLE_FAILURE",
        failureClass: "PROVIDER_TIMEOUT",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "LEASE_EXPIRED",
        normalizedEvidenceDigest: null,
      })
    : null
  const safeAttemptNumber = includeNoDecisionReclaim ? 3 : 2
  const safeExpectedWorkVersion = includeNoDecisionReclaim ? 5 : 3
  const safeClaim = claimFor(
    imageWork,
    safeAttemptNumber,
    safeExpectedWorkVersion,
    13,
    3,
    "000000000093"
  )
  const safeEnvelope = withEvidenceDigest({
    ...imageEnvelope,
    evidence: {
      ...imageEnvelope.evidence,
      workVersionAtClaim: safeClaim.claimedWorkVersion,
      attemptId: safeClaim.attemptId,
      leaseId: safeClaim.leaseId,
      leaseOwnerId: safeClaim.leaseOwnerId,
      claimReceiptDigest: safeClaim.claimReceiptDigest,
      rootVersionAtClaim: safeClaim.rootVersionAtClaim,
      governanceEpochAtClaim: safeClaim.governanceEpochAtClaim,
      evidenceDigest: "0".repeat(64),
    },
  })
  const safeAttempt = attemptFor(safeClaim, {
    result: "SAFE",
    failureClass: null,
    failureDisposition: null,
    failureCode: null,
    normalizedEvidenceDigest: safeEnvelope.evidence.evidenceDigest,
  })
  const retriedImageDecision = Object.freeze({
    ...imageDecision,
    evidenceRef: `gw:${imageWork.workId}:${safeClaim.attemptId}`,
    expectedUploadVersion: 13,
    acceptedUploadVersion: 14,
    acceptedOrder: 4,
    governanceEpoch: 4,
    normalizedEvidence: safeEnvelope,
    normalizedEvidenceDigest: safeEnvelope.evidence.evidenceDigest,
  })
  const imageAttempts = Object.freeze(
    reclaimAttempt
      ? [errorAttempt, reclaimAttempt, safeAttempt]
      : [errorAttempt, safeAttempt]
  )
  const retriedImageWork = Object.freeze({
    ...imageWork,
    attemptCount: imageAttempts.length,
    attempts: imageAttempts,
    version: safeClaim.claimedWorkVersion + 1,
  })

  const moderationClaim = claimFor(moderationWork, 1, 1, 14, 4, "000000000094")
  const retriedModerationEnvelope = withEvidenceDigest({
    ...moderationEnvelope,
    evidence: {
      ...moderationEnvelope.evidence,
      attemptId: moderationClaim.attemptId,
      leaseId: moderationClaim.leaseId,
      leaseOwnerId: moderationClaim.leaseOwnerId,
      claimReceiptDigest: moderationClaim.claimReceiptDigest,
      rootVersionAtClaim: moderationClaim.rootVersionAtClaim,
      governanceEpochAtClaim: moderationClaim.governanceEpochAtClaim,
      evidenceDigest: "0".repeat(64),
    },
  })
  const moderationAttempt = attemptFor(moderationClaim, {
    result: "SAFE",
    failureClass: null,
    failureDisposition: null,
    failureCode: null,
    normalizedEvidenceDigest: retriedModerationEnvelope.evidence.evidenceDigest,
  })
  const retriedModerationWork = Object.freeze({
    ...moderationWork,
    rootVersionAtEnqueue: 14,
    governanceEpochAtEnqueue: 4,
    attempts: Object.freeze([moderationAttempt]),
  })
  const retriedModerationDecision = Object.freeze({
    ...moderationDecision,
    evidenceRef: `gw:${moderationWork.workId}:${moderationClaim.attemptId}`,
    expectedUploadVersion: 14,
    acceptedUploadVersion: 15,
    acceptedOrder: 5,
    governanceEpoch: 5,
    normalizedEvidence: retriedModerationEnvelope,
    normalizedEvidenceDigest: retriedModerationEnvelope.evidence.evidenceDigest,
  })
  const decisions = Object.freeze([
    malwareDecision,
    integrityDecision,
    errorDecision,
    retriedImageDecision,
    retriedModerationDecision,
  ])
  const effectiveDecisions = Object.freeze([
    malwareDecision,
    integrityDecision,
    retriedImageDecision,
    retriedModerationDecision,
  ])
  return Object.freeze({
    upload: Object.freeze({
      ...fixture.upload,
      version: 15,
      governanceEpoch: 5,
      acceptedOrderWatermark: 5,
      effectiveDecisionSetDigest: digestDecisionSet(effectiveDecisions),
    }),
    decisions,
    works: Object.freeze([
      fixture.works[0]!,
      retriedImageWork,
      retriedModerationWork,
    ]),
    policy: fixture.policy,
  })
}

describe("upload governance and target lineage", () => {
  it("evaluates pre-approval without requiring an existing seal", () => {
    const { upload, decision, runtime } = approvableRoot()
    const result = evaluateUploadForPreApproval(
      upload,
      [decision],
      runtime.purposePolicy,
      runtime.retentionPolicy
    )
    expect(result).toEqual({
      safe: true,
      missingDecisionTypes: [],
      blockedReasons: [],
    })
    const seal = createUploadGovernanceSeal(upload, [decision], NOW)
    expect(seal?.sealDigest).toMatch(/^[0-9a-f]{64}$/u)
    const approved = Object.freeze({
      ...upload,
      state: "APPROVED" as const,
      governanceSeal: seal,
      governanceSealStatus: "CURRENT" as const,
    })
    expect(governanceSealMatchesCurrent(approved, [decision])).toBe(true)
  })

  it("fails closed for missing history, stale retention and late decisions", () => {
    const { upload, decision, runtime } = approvableRoot()
    expect(
      evaluateUploadForPreApproval(
        upload,
        [],
        runtime.purposePolicy,
        runtime.retentionPolicy
      ).safe
    ).toBe(false)
    const drifted = createUploadRuntimeAuthority({ retentionPeriodMs: 2 })
    expect(
      evaluateUploadForPreApproval(
        upload,
        [decision],
        runtime.purposePolicy,
        drifted.retentionPolicy
      ).safe
    ).toBe(false)
    const seal = createUploadGovernanceSeal(upload, [decision], NOW)!
    const approved = Object.freeze({
      ...upload,
      state: "APPROVED" as const,
      governanceSeal: seal,
      governanceSealStatus: "CURRENT" as const,
    })
    const late = Object.freeze({
      ...decision,
      decisionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      decisionType: "IMAGE_SAFETY" as const,
      decisionSource: "MODERATOR" as const,
      acceptedOrder: 2,
      expectedUploadVersion: 7,
      acceptedUploadVersion: 8,
      governanceEpoch: 2,
    })
    expect(governanceSealMatchesCurrent(approved, [decision, late])).toBe(false)
  })

  it("binds scan provider, event, attempt and lease facts into the seal", () => {
    const { upload, decision } = approvableRoot()
    const seal = createUploadGovernanceSeal(upload, [decision], NOW)!
    const approved = Object.freeze({
      ...upload,
      state: "APPROVED" as const,
      governanceSeal: seal,
      governanceSealStatus: "CURRENT" as const,
    })
    for (const changed of [
      Object.freeze({ ...decision, providerCode: "other-scanner" }),
      Object.freeze({ ...decision, providerEventDigest: "f".repeat(64) }),
      Object.freeze({
        ...decision,
        scanAttemptId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      }),
      Object.freeze({
        ...decision,
        scanLeaseId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }),
    ]) {
      expect(governanceSealMatchesCurrent(approved, [changed])).toBe(false)
    }
  })

  it("rejects duplicate accepted order and source-stale decision history", () => {
    const { upload, decision, runtime } = approvableRoot()
    const duplicateOrder = Object.freeze({
      ...decision,
      decisionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    })
    const duplicate = evaluateUploadForPreApproval(
      upload,
      [decision, duplicateOrder],
      runtime.purposePolicy,
      runtime.retentionPolicy
    )
    expect(duplicate.safe).toBe(false)
    expect(duplicate.blockedReasons).toContain("DECISION_HISTORY_INVALID")

    const wrongSource = Object.freeze({
      ...decision,
      sourceManifestDigest: "f".repeat(64),
    })
    const stale = evaluateUploadForPreApproval(
      upload,
      [wrongSource],
      runtime.purposePolicy,
      runtime.retentionPolicy
    )
    expect(stale.safe).toBe(false)
    expect(stale.blockedReasons).toEqual(
      expect.arrayContaining([
        "MALWARE_SCAN:SOURCE_STALE",
        "DECISION_AGGREGATE_STALE",
      ])
    )
    expect(
      createUploadGovernanceSeal(
        Object.freeze({ ...upload, effectiveDecisionCount: 2 }),
        [decision],
        NOW
      )
    ).toBeNull()
  })

  it("enforces the finite role/bucket/relationship matrix", () => {
    const source = sourceManifest()
    const privateTarget = target(source.manifestDigest)
    expect(validateUploadTargetObjectManifest(privateTarget)).toBe(true)
    expect(() =>
      target(source.manifestDigest, {
        role: "PUBLIC_DERIVATIVE",
        variant: "PREVIEW",
        bucketCode: "private_finalized",
        relationshipType: "SANITIZED_DERIVATIVE",
      })
    ).toThrow()
    expect(() =>
      target(source.manifestDigest, {
        role: "PUBLIC_DERIVATIVE",
        variant: "PREVIEW",
        bucketCode: "public_derivative",
        relationshipType: "IDENTITY_PRIVATE",
      })
    ).toThrow()
    expect(() =>
      target(source.manifestDigest, {
        role: "PRIVATE_FINAL",
        variant: "THUMBNAIL",
        relationshipType: "THUMBNAIL_DERIVATIVE",
      })
    ).toThrow()
  })

  it("builds one complete role-keyed target set and rejects duplicates", () => {
    const runtime = createUploadRuntimeAuthority()
    const source = sourceManifest()
    const privateTarget = target(source.manifestDigest)
    const complete = createUploadTargetSet(
      source,
      [privateTarget],
      runtime.purposePolicy
    )
    expect(complete.ok && complete.value.targetCount).toBe(1)
    const duplicate = createUploadTargetSet(
      source,
      [privateTarget, privateTarget],
      runtime.purposePolicy
    )
    expect(duplicate.ok).toBe(false)
    expect(
      createUploadTargetSet(
        source,
        [target("c".repeat(64))],
        runtime.purposePolicy
      ).ok
    ).toBe(false)
  })

  it("enforces MIME, transform and binding authority for every target", () => {
    const runtime = createUploadRuntimeAuthority()
    const source = sourceManifest()
    for (const overrides of [
      { detectedMimeType: "image/jpeg" },
      { transformPolicyId: "other-transform" },
      { transformPolicyVersion: "v2" },
      { transformParametersDigest: "f".repeat(64) },
      { bindingPolicyId: "other-binding" },
      { bindingPolicyVersion: "v2" },
    ]) {
      expect(
        createUploadTargetSet(
          source,
          [target(source.manifestDigest, overrides)],
          runtime.purposePolicy
        ).ok
      ).toBe(false)
    }
  })

  it("rejects incomplete, oversized and noncanonical persisted target sets", () => {
    const runtime = createUploadRuntimeAuthority()
    const source = sourceManifest()
    const privateTarget = target(source.manifestDigest)
    const publicTarget = target(source.manifestDigest, {
      manifestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      role: "PUBLIC_DERIVATIVE",
      variant: "PREVIEW",
      bucketCode: "public_derivative",
      objectKey: "public/preview.png",
      relationshipType: "SANITIZED_DERIVATIVE",
      transformPolicyId: "avatar-sanitize",
      transformParametersDigest: "d".repeat(64),
    })
    expect(
      validateUploadTargetSet(
        sealedTargetSet(source.manifestDigest, [publicTarget]),
        source,
        runtime.purposePolicy
      )
    ).toBe(false)
    expect(
      validateUploadTargetSet(
        sealedTargetSet(source.manifestDigest, [publicTarget, privateTarget]),
        source,
        runtime.purposePolicy
      )
    ).toBe(false)
    expect(
      validateUploadTargetSet(
        sealedTargetSet(
          source.manifestDigest,
          Array.from({ length: 17 }, () => privateTarget)
        ),
        source,
        runtime.purposePolicy
      )
    ).toBe(false)
  })

  it("detects every mutated target lineage fact after sealing", () => {
    const runtime = createUploadRuntimeAuthority()
    const source = sourceManifest()
    const original = target(source.manifestDigest)
    for (const mutation of [
      { objectKey: "private/other.png" },
      { objectVersion: "v2" },
      { checksumDigest: "f".repeat(64) },
      { actualSizeBytes: 121 },
      { detectedMimeType: "image/jpeg" },
      { sourceManifestDigest: "f".repeat(64) },
      { transformPolicyId: "other-transform" },
      { transformParametersDigest: "f".repeat(64) },
      { bindingPolicyId: "other-binding" },
    ]) {
      const changed = Object.freeze({
        ...original,
        ...mutation,
      }) as UploadTargetObjectManifest
      expect(
        validateUploadTargetSet(
          sealedTargetSet(source.manifestDigest, [changed]),
          source,
          runtime.purposePolicy
        )
      ).toBe(false)
    }
  })

  it("denies public derivatives when effective exposure is private", () => {
    const runtime = createUploadRuntimeAuthority()
    const { policyDigest: ignored, ...base } = runtime.purposePolicy
    void ignored
    const facts: Omit<UploadPurposePolicy, "policyDigest"> = Object.freeze({
      ...base,
      exposureClass: "private",
    })
    const privateExposurePolicy = Object.freeze({
      ...facts,
      policyDigest: recomputeUploadPurposePolicyDigest(facts),
    })
    expect(isExactUploadPurposePolicy(privateExposurePolicy)).toBe(false)
    const source = sourceManifest()
    expect(
      createUploadTargetSet(
        source,
        [target(source.manifestDigest)],
        privateExposurePolicy
      ).ok
    ).toBe(false)
  })

  it("prevents restricted purposes from admitting public target rules", () => {
    const restricted = restrictedPurposePolicy()
    expect(isExactUploadPurposePolicy(restricted)).toBe(true)

    const source = sourceManifest()
    const privateTarget = target(source.manifestDigest)
    const publicTarget = target(source.manifestDigest, {
      manifestId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      role: "PUBLIC_DERIVATIVE",
      variant: "PREVIEW",
      bucketCode: "public_derivative",
      objectKey: "public/preview.png",
      relationshipType: "SANITIZED_DERIVATIVE",
      transformPolicyId: "sanitize-image",
    })
    expect(
      createUploadTargetSet(source, [privateTarget, publicTarget], restricted)
        .ok
    ).toBe(false)

    const { policyDigest: ignoredDigest, ...restrictedFacts } = restricted
    void ignoredDigest
    const publicRuleFacts: Omit<UploadPurposePolicy, "policyDigest"> = {
      ...restrictedFacts,
      targetRules: Object.freeze([
        ...restricted.targetRules,
        Object.freeze({
          role: "PUBLIC_DERIVATIVE" as const,
          variants: Object.freeze(["PREVIEW"] as const),
          relationships: Object.freeze(["SANITIZED_DERIVATIVE"] as const),
          detectedMimeTypes: Object.freeze(["image/png"] as const),
          transformPolicyId: "sanitize-image",
          transformPolicyVersion: "v1",
          transformParametersDigests: Object.freeze([null] as const),
          bindingPolicyId: "target-binding",
          bindingPolicyVersion: "v1",
          required: false,
        }),
      ]),
    }
    const forged = Object.freeze({
      ...publicRuleFacts,
      policyDigest: recomputeUploadPurposePolicyDigest(publicRuleFacts),
    })
    expect(isExactUploadPurposePolicy(forged)).toBe(false)
    expect(createUploadTargetSet(source, [privateTarget], forged).ok).toBe(
      false
    )
  })
})

describe("P3.2D service-media four-SAFE approval capability", () => {
  it("keeps normalized evidence distinct from provider event identity", () => {
    const decision = serviceMediaApprovalFixture().decisions[0]!

    expect(decision.normalizedEvidence).not.toBeNull()
    expect(decision.normalizedEvidenceDigest).not.toBeNull()
    expect(decision.providerEventDigest).toBeNull()
    expect(validateUploadDecision(decision)).toBe(true)
    expect(
      validateUploadDecision(
        Object.freeze({
          ...decision,
          providerEventDigest: decision.normalizedEvidenceDigest,
        })
      )
    ).toBe(false)
  })

  it("mints a branded seal-v3 capability only for the exact coherent chain", () => {
    const fixture = serviceMediaApprovalFixture()
    const result = evaluateServiceMediaGovernanceForApproval({
      upload: fixture.upload,
      decisions: fixture.decisions,
      successfulWorks: fixture.works,
      purposePolicy: fixture.policy,
      sealedAt: NOW,
    })
    expect(result.ready).toBe(true)
    if (!result.ready) throw new Error("Expected approval capability")
    expect(isServiceMediaGovernanceApprovalCapability(result.capability)).toBe(
      true
    )
    expect(result.capability).toMatchObject({
      rootVersion: SERVICE_MEDIA_ROOT_VERSION,
      governanceEpoch: 4,
      authorityMode: "TEST_FAKE",
      sourceManifestDigest: fixture.upload.sourceManifest?.manifestDigest,
      seal: { schemaVersion: 3 },
    })
    expect(result.capability.successfulWorkIds).toEqual({
      MEDIA_INTEGRITY: fixture.works[0]?.workId,
      IMAGE_SAFETY: fixture.works[1]?.workId,
      CONTENT_MODERATION: fixture.works[2]?.workId,
    })
    expect(
      isServiceMediaGovernanceApprovalCapability({
        ...result.capability,
      })
    ).toBe(false)
  })

  it("hands the real evaluator brand to the production image gate and expires it by trusted time", async () => {
    const fixture = serviceMediaApprovalFixture()
    const evaluated = evaluateServiceMediaGovernanceForApproval({
      upload: fixture.upload,
      decisions: fixture.decisions,
      successfulWorks: fixture.works,
      purposePolicy: fixture.policy,
      sealedAt: NOW,
    })
    if (!evaluated.ready || !fixture.upload.sourceManifest) {
      throw new Error("Expected approval capability")
    }
    const integrityEnvelope = fixture.decisions[1]?.normalizedEvidence
    if (integrityEnvelope?.kind !== "MEDIA_INTEGRITY_SAFE") {
      throw new Error("Expected integrity evidence")
    }
    const source = fixture.upload.sourceManifest as typeof fixture.upload.sourceManifest &
      Readonly<{ detectedMimeType: "image/png" }>
    const claimedAt = new Date(NOW.getTime() + 1_000)
    const claimFacts = Object.freeze({
      schemaVersion: 1 as const,
      workId: "90000000-0000-4000-8000-000000000001",
      uploadId: fixture.upload.uploadId,
      stage: "DERIVATIVES" as const,
      expectedWorkVersion: 1,
      claimedWorkVersion: 2,
      expectedRootVersion: evaluated.capability.rootVersion + 1,
      rootVersionAtClaim: evaluated.capability.rootVersion + 1,
      governanceEpochAtClaim: evaluated.capability.governanceEpoch,
      sourceManifestDigest: source.manifestDigest,
      sourceObjectVersion: source.objectVersion,
      sourceSha256: source.checksumDigest,
      sourceSizeBytes: source.actualSizeBytes,
      policyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
      policyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
      policyDigest: SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
      providerCode: P3_2A_FAKE_PROVIDER_REGISTRY.DERIVATIVES.engineCode,
      attemptId: "90000000-0000-4000-8000-000000000002",
      leaseId: "90000000-0000-4000-8000-000000000003",
      leaseOwnerId: "derivative-owner-v1",
      attemptNumber: 1,
      workerPrincipalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
      claimedAt,
      expiresAt: new Date(
        claimedAt.getTime() + GOVERNANCE_WORK_LEASE_DURATION_MS.DERIVATIVES
      ),
    })
    const current = Object.freeze({
      authorityMode: "TEST_FAKE" as const,
      uploadId: fixture.upload.uploadId,
      rootState: "APPROVED" as const,
      rootVersion: evaluated.capability.rootVersion + 1,
      governanceEpoch: evaluated.capability.governanceEpoch,
      fourSafeCurrent: true as const,
      governanceSealSchemaVersion: 3 as const,
      governanceSealDigest: evaluated.capability.seal.sealDigest,
      decisionSetDigest: evaluated.capability.decisionSetDigest,
      source,
      inspectionEvidence: integrityEnvelope.evidence,
      claim: Object.freeze({
        ...claimFacts,
        claimReceiptDigest: digestGovernanceClaimReceipt(claimFacts),
      }),
    }) satisfies ServiceMediaCurrentDerivativeAuthority
    let trustedNow = new Date(claimedAt.getTime() + 1)
    const clock = Object.freeze({ now: () => new Date(trustedNow) })
    const capability = issueServiceMediaDerivativeExecutionCapability({
      approvalCapability: evaluated.capability,
      current,
      clock,
    })
    expect(isServiceMediaDerivativeExecutionCapability(capability)).toBe(true)
    if (!capability) throw new Error("Expected derivative capability")

    await expect(
      runProductionImageDerivativeWorkerJob({
        sourceBytes: Buffer.alloc(0),
        current,
        capability,
      })
    ).resolves.toEqual({
      ok: false,
      failureCode: "DERIVATIVE_INTEGRITY_FAILED",
    })

    const mismatchedEnvelope = withEvidenceDigest({
      kind: "MEDIA_INTEGRITY_SAFE",
      evidence: {
        ...integrityEnvelope.evidence,
        observedAt: new Date(integrityEnvelope.evidence.observedAt.getTime() + 1),
        evidenceDigest: "0".repeat(64),
      },
    })
    expect(
      issueServiceMediaDerivativeExecutionCapability({
        approvalCapability: evaluated.capability,
        current: Object.freeze({
          ...current,
          inspectionEvidence: mismatchedEnvelope.evidence,
        }),
        clock,
      })
    ).toBeNull()

    trustedNow = new Date(current.claim.expiresAt)
    await expect(
      runProductionImageDerivativeWorkerJob({
        sourceBytes: Buffer.alloc(0),
        current,
        capability,
      })
    ).resolves.toEqual({
      ok: false,
      failureCode: "DERIVATIVE_CAPABILITY_INVALID",
    })
  })

  it("selects the four current SAFE decisions after an ERROR retry chain", () => {
    const fixture = serviceMediaRetryApprovalFixture(false)
    const result = evaluateServiceMediaGovernanceForApproval({
      upload: fixture.upload,
      decisions: fixture.decisions,
      successfulWorks: fixture.works,
      purposePolicy: fixture.policy,
      sealedAt: NOW,
    })
    expect(result.ready).toBe(true)
    if (!result.ready) throw new Error("Expected retry approval capability")
    expect(result.capability).toMatchObject({
      rootVersion: 15,
      governanceEpoch: 5,
      authorityMode: "TEST_FAKE",
      seal: {
        schemaVersion: 3,
        acceptedOrderWatermark: 5,
        effectiveDecisionCount: 4,
      },
    })
    expect(result.capability.seal.effectiveDecisions.IMAGE_SAFETY?.result).toBe(
      "SAFE"
    )
  })

  it("preserves the root pair across a no-decision reclaim before retry SAFE", () => {
    const fixture = serviceMediaRetryApprovalFixture(true)
    const imageWork = fixture.works[1]!
    expect(
      imageWork.attempts.map((attempt) => attempt.normalizedEvidenceDigest)
    ).toEqual([
      fixture.decisions[2]!.normalizedEvidenceDigest,
      null,
      fixture.decisions[3]!.normalizedEvidenceDigest,
    ])
    expect(imageWork.attempts[1]!.claim).toMatchObject({
      rootVersionAtClaim: 13,
      governanceEpochAtClaim: 3,
    })
    expect(imageWork.attempts[2]!.claim).toMatchObject({
      rootVersionAtClaim: 13,
      governanceEpochAtClaim: 3,
    })
    const result = evaluateServiceMediaGovernanceForApproval({
      upload: fixture.upload,
      decisions: fixture.decisions,
      successfulWorks: fixture.works,
      purposePolicy: fixture.policy,
      sealedAt: NOW,
    })
    expect(result.ready).toBe(true)
  })

  it("rejects duplicated decision links and unaccounted reclaim pair drift", () => {
    const retryFixture = serviceMediaRetryApprovalFixture(false)
    const duplicatedLink = Object.freeze({
      ...retryFixture.decisions[2]!,
      expectedUploadVersion: 11,
      acceptedUploadVersion: 12,
    })
    const duplicatedResult = evaluateServiceMediaGovernanceForApproval({
      upload: retryFixture.upload,
      decisions: Object.freeze([
        retryFixture.decisions[0]!,
        retryFixture.decisions[1]!,
        duplicatedLink,
        ...retryFixture.decisions.slice(3),
      ]),
      successfulWorks: retryFixture.works,
      purposePolicy: retryFixture.policy,
      sealedAt: NOW,
    })
    expect(duplicatedResult.ready).toBe(false)
    if (duplicatedResult.ready)
      throw new Error("Unexpected duplicated-link approval")
    expect(duplicatedResult.blockedReasons).toContain("DECISION_LINEAGE_STALE")

    const reclaimFixture = serviceMediaRetryApprovalFixture(true)
    const imageWork = reclaimFixture.works[1]!
    const reclaimAttempt = imageWork.attempts[1]!
    const { claimReceiptDigest: ignoredClaimDigest, ...claimBase } =
      reclaimAttempt.claim
    void ignoredClaimDigest
    const driftedClaimFacts = Object.freeze({
      ...claimBase,
      expectedRootVersion: claimBase.expectedRootVersion + 1,
      rootVersionAtClaim: claimBase.rootVersionAtClaim + 1,
      governanceEpochAtClaim: claimBase.governanceEpochAtClaim + 1,
    })
    const driftedClaim = Object.freeze({
      ...driftedClaimFacts,
      claimReceiptDigest: digestGovernanceClaimReceipt(driftedClaimFacts),
    })
    const { attemptReceiptDigest: ignoredAttemptDigest, ...attemptBase } =
      reclaimAttempt
    void ignoredAttemptDigest
    const driftedAttemptFacts = Object.freeze({
      ...attemptBase,
      claim: driftedClaim,
    })
    const driftedAttempt = Object.freeze({
      ...driftedAttemptFacts,
      attemptReceiptDigest: digestGovernanceAttemptReceipt(driftedAttemptFacts),
    })
    const driftedWork = Object.freeze({
      ...imageWork,
      attempts: Object.freeze([
        imageWork.attempts[0]!,
        driftedAttempt,
        imageWork.attempts[2]!,
      ]),
    })
    const driftedResult = evaluateServiceMediaGovernanceForApproval({
      upload: reclaimFixture.upload,
      decisions: reclaimFixture.decisions,
      successfulWorks: Object.freeze([
        reclaimFixture.works[0]!,
        driftedWork,
        reclaimFixture.works[2]!,
      ]),
      purposePolicy: reclaimFixture.policy,
      sealedAt: NOW,
    })
    expect(driftedResult.ready).toBe(false)
    if (driftedResult.ready)
      throw new Error("Unexpected drifted-reclaim approval")
    expect(driftedResult.blockedReasons).toContain("WORK_LINEAGE_STALE")
  })

  it("rejects missing, duplicated, skipped, and out-of-order dimensions", () => {
    const fixture = serviceMediaApprovalFixture()
    for (const decisions of [
      fixture.decisions.slice(0, 3),
      [
        fixture.decisions[0]!,
        fixture.decisions[1]!,
        fixture.decisions[1]!,
        fixture.decisions[3]!,
      ],
      [
        fixture.decisions[0]!,
        fixture.decisions[2]!,
        fixture.decisions[1]!,
        fixture.decisions[3]!,
      ],
    ]) {
      const result = evaluateServiceMediaGovernanceForApproval({
        upload: fixture.upload,
        decisions,
        successfulWorks: fixture.works,
        purposePolicy: fixture.policy,
        sealedAt: NOW,
      })
      expect(result.ready).toBe(false)
      if (result.ready) throw new Error("Unexpected approval capability")
      expect(result.blockedReasons).toEqual(
        expect.arrayContaining([
          expect.stringMatching(
            /DECISION_(?:HISTORY_INVALID|SET_NOT_EXACT|ORDER_INVALID)/u
          ),
        ])
      )
    }
  })

  it("rejects stale root, evidence, and successful-work lineage", () => {
    const fixture = serviceMediaApprovalFixture()
    const staleRoot = evaluateServiceMediaGovernanceForApproval({
      upload: Object.freeze({ ...fixture.upload, governanceEpoch: 5 }),
      decisions: fixture.decisions,
      successfulWorks: fixture.works,
      purposePolicy: fixture.policy,
      sealedAt: NOW,
    })
    expect(staleRoot.ready).toBe(false)
    if (staleRoot.ready) throw new Error("Unexpected approval capability")
    expect(staleRoot.blockedReasons).toContain("DECISION_AGGREGATE_STALE")

    const blockedWork = Object.freeze({
      ...fixture.works[1]!,
      status: "BLOCKED" as const,
    })
    const staleWork = evaluateServiceMediaGovernanceForApproval({
      upload: fixture.upload,
      decisions: fixture.decisions,
      successfulWorks: Object.freeze([
        fixture.works[0]!,
        blockedWork,
        fixture.works[2]!,
      ]),
      purposePolicy: fixture.policy,
      sealedAt: NOW,
    })
    expect(staleWork.ready).toBe(false)
    if (staleWork.ready) throw new Error("Unexpected approval capability")
    expect(staleWork.blockedReasons).toContain("WORK_NOT_SUCCEEDED")
  })

  it("rejects mixed fake and production authority", () => {
    const fixture = serviceMediaApprovalFixture()
    const malware = fixture.decisions[0]!
    if (malware.normalizedEvidence?.kind !== "MALWARE_RESULT") {
      throw new Error("Expected malware evidence")
    }
    const production = P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY
    const productionEnvelope = withEvidenceDigest({
      kind: "MALWARE_RESULT",
      evidence: {
        ...malware.normalizedEvidence.evidence,
        authorityClass: production.authorityClass,
        providerCode: production.providerCode,
        providerContractVersion: production.providerContractVersion,
        endpointCode: production.endpointCode,
        evidenceDigest: "0".repeat(64),
      },
    })
    const mixedMalware = Object.freeze({
      ...malware,
      providerCode: production.providerCode,
      normalizedEvidence: productionEnvelope,
      normalizedEvidenceDigest: productionEnvelope.evidence.evidenceDigest,
    })
    const decisions = Object.freeze([
      mixedMalware,
      ...fixture.decisions.slice(1),
    ])
    const mixedUpload = Object.freeze({
      ...fixture.upload,
      effectiveDecisionSetDigest: digestDecisionSet(decisions),
    })
    const result = evaluateServiceMediaGovernanceForApproval({
      upload: mixedUpload,
      decisions,
      successfulWorks: fixture.works,
      purposePolicy: fixture.policy,
      sealedAt: NOW,
    })
    expect(result.ready).toBe(false)
    if (result.ready) throw new Error("Unexpected approval capability")
    expect(result.blockedReasons).toContain("AUTHORITY_MODE_MIXED")
  })
})

describe("P3.2B governance dimension separation", () => {
  it("does not treat image inspection safe as malware safe or derivatives ready", () => {
    const projection = projectGovernanceDimensions({
      malwareResult: "PENDING",
      mediaIntegrityResult: "SAFE",
      imageSafetyResult: null,
      contentModerationResult: null,
      derivativesWorkStatus: null,
      targetSetValid: false,
      rootFinalized: false,
      governanceSealSchemaVersion: null,
      normalizedEvidenceCurrent: false,
    })
    expect(projection.imageInspectionSafe).toBe(true)
    expect(projection.malwareSafe).toBe(false)
    expect(projection.derivativesReady).toBe(false)
    expect(projection.publicationReady).toBe(false)
  })
})
