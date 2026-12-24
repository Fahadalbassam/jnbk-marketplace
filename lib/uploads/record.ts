import {
  EMPTY_UPLOAD_DECISION_SET_DIGEST,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
  EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
  EMPTY_UPLOAD_TARGET_SET_DIGEST,
  digestUploadMalwareAttemptReceipt,
  digestUploadMalwareClaimReceipt,
  isSha256Digest,
} from "@/lib/uploads/canonical"
import type {
  UploadMalwareAttemptReceiptV1,
  UploadMalwareClaimReceiptV1,
  UploadRecord,
  UploadRecordV7,
} from "@/lib/uploads/contracts"
import {
  classifyServiceMediaMalwareProviderCode,
  isServiceMediaStageFailureForPersistence,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  UPLOAD_GOVERNANCE_FAILURE_CLASSES,
  UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS,
} from "@/lib/uploads/governance-work"

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u

function finiteDate(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime())
}

function malwareClaimDigestFacts(claim: UploadMalwareClaimReceiptV1): unknown {
  const { claimReceiptDigest: _ignored, ...facts } = claim
  void _ignored
  return {
    ...facts,
    claimedAt: claim.claimedAt.toISOString(),
    leaseExpiresAt: claim.leaseExpiresAt.toISOString(),
  }
}

export function validateUploadMalwareClaimReceiptV1(
  claim: UploadMalwareClaimReceiptV1
): boolean {
  try {
    return (
      claim.schemaVersion === 1 &&
      claim.status === "ACTIVE" &&
      UUID_V4_PATTERN.test(claim.attemptId) &&
      UUID_V4_PATTERN.test(claim.leaseId) &&
      UUID_V4_PATTERN.test(claim.uploadId) &&
      Number.isSafeInteger(claim.attemptNumber) &&
      claim.attemptNumber >= 1 &&
      claim.attemptNumber <= 5 &&
      isSha256Digest(claim.sourceManifestDigest) &&
      TOKEN_PATTERN.test(claim.sourceObjectVersion) &&
      isSha256Digest(claim.sourceSha256) &&
      Number.isSafeInteger(claim.sourceSizeBytes) &&
      claim.sourceSizeBytes > 0 &&
      TOKEN_PATTERN.test(claim.scanPolicyId) &&
      TOKEN_PATTERN.test(claim.scanPolicyVersion) &&
      isSha256Digest(claim.scanPolicyDigest) &&
      TOKEN_PATTERN.test(claim.providerCode) &&
      classifyServiceMediaMalwareProviderCode(claim.providerCode) !== null &&
      claim.scanPolicyId ===
        P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId &&
      claim.scanPolicyVersion ===
        P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion &&
      Number.isSafeInteger(claim.expectedRootVersion) &&
      claim.expectedRootVersion >= 1 &&
      claim.rootVersionAtClaim === claim.expectedRootVersion + 1 &&
      Number.isSafeInteger(claim.governanceEpochAtClaim) &&
      claim.governanceEpochAtClaim >= 0 &&
      claim.workerPrincipalCode ===
        "service-media-governance-worker-v1" &&
      TOKEN_PATTERN.test(claim.leaseOwnerId) &&
      claim.leaseOwnerId.length >= 8 &&
      finiteDate(claim.claimedAt) &&
      finiteDate(claim.leaseExpiresAt) &&
      claim.maximumLeaseMs === 300_000 &&
      claim.leaseExpiresAt.getTime() - claim.claimedAt.getTime() ===
        claim.maximumLeaseMs &&
      isSha256Digest(claim.claimReceiptDigest) &&
      claim.claimReceiptDigest ===
        digestUploadMalwareClaimReceipt(malwareClaimDigestFacts(claim))
    )
  } catch {
    return false
  }
}

function malwareAttemptDigestFacts(
  receipt: UploadMalwareAttemptReceiptV1
): unknown {
  return {
    schemaVersion: receipt.schemaVersion,
    claimReceiptDigest: receipt.claim.claimReceiptDigest,
    result: receipt.result,
    failureClass: receipt.failureClass,
    failureDisposition: receipt.failureDisposition,
    failureCode: receipt.failureCode,
    normalizedEvidenceDigest: receipt.normalizedEvidenceDigest,
    acceptedDecisionId: receipt.acceptedDecisionId,
    finishedAt: receipt.finishedAt.toISOString(),
  }
}

export function validateUploadMalwareAttemptReceiptV1(
  receipt: UploadMalwareAttemptReceiptV1
): boolean {
  try {
    const success =
      receipt.result === "SAFE" || receipt.result === "MALWARE_DETECTED"
    const failure = !success && receipt.result !== "CANCELLED"
    const providerMode = classifyServiceMediaMalwareProviderCode(
      receipt.claim.providerCode
    )
    const evidencePair =
      (receipt.normalizedEvidenceDigest === null) ===
      (receipt.acceptedDecisionId === null)
    return (
      receipt.schemaVersion === 1 &&
      validateUploadMalwareClaimReceiptV1(receipt.claim) &&
      providerMode !== null &&
      finiteDate(receipt.finishedAt) &&
      receipt.finishedAt.getTime() >= receipt.claim.claimedAt.getTime() &&
      evidencePair &&
      (receipt.normalizedEvidenceDigest === null ||
        isSha256Digest(receipt.normalizedEvidenceDigest)) &&
      (receipt.acceptedDecisionId === null ||
        UUID_V4_PATTERN.test(receipt.acceptedDecisionId)) &&
      (success
        ? receipt.failureClass === null &&
          receipt.failureDisposition === null &&
          receipt.failureCode === null &&
          receipt.normalizedEvidenceDigest !== null &&
          receipt.acceptedDecisionId !== null
        : failure
          ? receipt.failureClass !== null &&
            UPLOAD_GOVERNANCE_FAILURE_CLASSES.includes(
              receipt.failureClass
            ) &&
            receipt.failureDisposition !== null &&
            UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS.includes(
              receipt.failureDisposition
            ) &&
            typeof receipt.failureCode === "string" &&
            TOKEN_PATTERN.test(receipt.failureCode) &&
            isServiceMediaStageFailureForPersistence(
              {
                failureClass: receipt.failureClass,
                failureDisposition: receipt.failureDisposition,
                failureCode: receipt.failureCode,
              },
              "MALWARE_SCAN",
              providerMode
            )
          : receipt.failureClass === null &&
            receipt.failureDisposition === null &&
            receipt.failureCode === null &&
            receipt.normalizedEvidenceDigest === null &&
            receipt.acceptedDecisionId === null) &&
      isSha256Digest(receipt.attemptReceiptDigest) &&
      receipt.attemptReceiptDigest ===
        digestUploadMalwareAttemptReceipt(malwareAttemptDigestFacts(receipt))
    )
  } catch {
    return false
  }
}

/** Exact source-only gate used by the later transactional v6 -> v7 CAS. */
export function isUploadRecordEligibleForP32DSystemUpgrade(
  upload: UploadRecord
): boolean {
  return (
    upload.purpose === "service_media" &&
    (upload.state === "QUARANTINED" || upload.state === "SCAN_PENDING") &&
    upload.sourceManifest !== null &&
    upload.targetSet.schemaVersion === 1 &&
    upload.targetSet.targetCount === 0 &&
    upload.targetSet.targets.length === 0 &&
    upload.scanAttemptNumber === 0 &&
    upload.currentScanAttempt === null &&
    upload.nextAttemptAt !== null &&
    upload.malwareScheduleOriginAt !== null &&
    upload.governanceEpoch === 0 &&
    upload.acceptedOrderWatermark === 0 &&
    upload.effectiveDecisionCount === 0 &&
    upload.effectiveDecisionSetDigest === EMPTY_UPLOAD_DECISION_SET_DIGEST &&
    upload.governanceSeal === null &&
    upload.governanceSealStatus === "NONE" &&
    upload.retention.deletionState === "active" &&
    upload.expiredAt === null &&
    upload.activeHoldCount === 0
  )
}

export function validateUploadRecordV7(record: UploadRecordV7): boolean {
  const receipts = record.scanAttemptReceipts
  const active = record.currentScanAttempt
  return (
    record.schemaVersion === 7 &&
    record.purpose === "service_media" &&
    Array.isArray(receipts) &&
    receipts.length <= 5 &&
    receipts.every(
      (receipt, index) =>
        validateUploadMalwareAttemptReceiptV1(receipt) &&
        receipt.claim.uploadId === record.uploadId &&
        receipt.claim.attemptNumber === index + 1
    ) &&
    (active === null ||
      (validateUploadMalwareClaimReceiptV1(active) &&
        active.uploadId === record.uploadId &&
        active.attemptNumber === receipts.length + 1 &&
        active.rootVersionAtClaim === record.version &&
        active.sourceManifestDigest === record.sourceManifest?.manifestDigest &&
        active.sourceObjectVersion === record.sourceManifest.objectVersion &&
        active.sourceSha256 === record.sourceManifest.checksumDigest &&
        active.sourceSizeBytes === record.sourceManifest.actualSizeBytes)) &&
    record.scanAttemptNumber === receipts.length + (active === null ? 0 : 1) &&
    record.scanAttemptNumber <= 5 &&
    (active === null || record.state === "SCANNING") &&
    (active === null || record.nextAttemptAt === null) &&
    (record.targetSet.schemaVersion === 1 ||
      record.targetSet.schemaVersion === 2)
  )
}

/**
 * INTENT_CREATED remains a valid lifecycle state while independently audited
 * reference/hold aggregates evolve. No lineage, scan or governance fact may
 * appear before the source-binding transition.
 */
export function isValidIntentCreatedUploadRecord(
  upload: UploadRecord
): boolean {
  return (
    upload.state === "INTENT_CREATED" &&
    Number.isSafeInteger(upload.version) &&
    upload.version >= 1 &&
    Number.isSafeInteger(upload.referenceEpoch + upload.holdEpoch) &&
    upload.version === 1 + upload.referenceEpoch + upload.holdEpoch &&
    upload.sourceManifest === null &&
    upload.authoritativeMetadata.detectedMimeType === null &&
    upload.authoritativeMetadata.actualSizeBytes === null &&
    upload.authoritativeMetadata.sha256 === null &&
    upload.targetSet.schemaVersion === 1 &&
    upload.targetSet.sourceManifestDigest === null &&
    upload.targetSet.targetCount === 0 &&
    upload.targetSet.targets.length === 0 &&
    upload.targetSet.targetSetDigest === EMPTY_UPLOAD_TARGET_SET_DIGEST &&
    upload.scanAttemptNumber === 0 &&
    upload.currentScanAttempt === null &&
    upload.governanceEpoch === 0 &&
    upload.acceptedOrderWatermark === 0 &&
    upload.effectiveDecisionCount === 0 &&
    upload.effectiveDecisionSetDigest === EMPTY_UPLOAD_DECISION_SET_DIGEST &&
    upload.governanceSeal === null &&
    upload.governanceSealStatus === "NONE" &&
    Number.isSafeInteger(upload.deliveryFence) &&
    upload.deliveryFence >= 0 &&
    upload.deletionReceiptId === null &&
    upload.deletionReceiptDigest === null &&
    upload.expiredAt === null &&
    upload.nextAttemptAt === null &&
    upload.retention.deletionState === "active" &&
    upload.retention.deletedAt === null &&
    upload.retention.purgeAfter === null &&
    upload.retention.purgeEligibleAt === null &&
    upload.intentResultVersion === 1 &&
    upload.publicReasonCode === null &&
    upload.firstQuarantinedAt === null &&
    upload.firstRejectedAt === null &&
    upload.firstFinalizedUnreferencedAt === null &&
    upload.malwareScheduleOriginAt === null &&
    ((upload.lastReferenceDetachedAt === null &&
      upload.byteDeletionEligibleAt === null) ||
      (upload.lastReferenceDetachedAt !== null &&
        upload.byteDeletionEligibleAt !== null &&
        upload.byteDeletionEligibleAt.getTime() ===
          upload.lastReferenceDetachedAt.getTime() +
            upload.retention.rootPurgeDelayMs))
  )
}

/** Exact repository-owned version-one root; no caller-shaped state is accepted. */
export function isExactInitialUploadRecord(upload: UploadRecord): boolean {
  return (
    isValidIntentCreatedUploadRecord(upload) &&
    upload.version === 1 &&
    upload.referenceEpoch === 0 &&
    upload.activeReferenceCount === 0 &&
    upload.activeReferenceSetDigest === EMPTY_UPLOAD_REFERENCE_SET_DIGEST &&
    upload.holdEpoch === 0 &&
    upload.activeHoldCount === 0 &&
    upload.activeHoldSetDigest === EMPTY_UPLOAD_HOLD_SET_DIGEST &&
    upload.deliveryFence === 0
  )
}
