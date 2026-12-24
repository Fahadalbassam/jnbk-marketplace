import type {
  UploadDecision,
  UploadMalwareClaimReceiptV1,
  UploadRecord,
  UploadRecordV7,
  UploadScanAttempt,
} from "@/lib/uploads/contracts"
import { validateUploadMalwareClaimReceiptV1 } from "@/lib/uploads/record"

export function scanAttemptMatchesCurrent(
  upload: UploadRecord,
  attempt: UploadScanAttempt,
  now: Date,
  decision?: UploadDecision
): boolean {
  const source = upload.sourceManifest
  if (
    !source ||
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime()) ||
    upload.uploadId !== attempt.uploadId ||
    upload.currentScanAttempt?.attemptId !== attempt.attemptId ||
    upload.currentScanAttempt?.leaseId !== attempt.leaseId ||
    upload.currentScanAttempt?.sourceManifestDigest !== source.manifestDigest ||
    attempt.sourceManifestDigest !== source.manifestDigest ||
    attempt.governanceEpochAtStart !== upload.currentScanAttempt.governanceEpochAtStart
  ) return false
  if (attempt.status === "ACTIVE") {
    if (upload.state !== "SCANNING" || attempt.leaseExpiresAt.getTime() <= now.getTime()) return false
  }
  if (!decision) return true
  return (
    decision.sourceManifestDigest === source.manifestDigest &&
    decision.scanAttemptId === attempt.attemptId &&
    decision.scanLeaseId === attempt.leaseId &&
    decision.providerCode === attempt.providerCode &&
    decision.policyId === attempt.scanPolicyId &&
    decision.policyVersion === attempt.scanPolicyVersion
  )
}

/** Root-v7 ACTIVE-only claim check; archived receipts never satisfy it. */
export function malwareClaimMatchesCurrentV7(
  upload: UploadRecordV7,
  claim: UploadMalwareClaimReceiptV1,
  now: Date
): boolean {
  const source = upload.sourceManifest
  return (
    source !== null &&
    now instanceof Date &&
    Number.isFinite(now.getTime()) &&
    validateUploadMalwareClaimReceiptV1(claim) &&
    upload.state === "SCANNING" &&
    upload.uploadId === claim.uploadId &&
    upload.currentScanAttempt?.attemptId === claim.attemptId &&
    upload.currentScanAttempt.leaseId === claim.leaseId &&
    upload.currentScanAttempt.claimReceiptDigest === claim.claimReceiptDigest &&
    upload.version === claim.rootVersionAtClaim &&
    upload.governanceEpoch === claim.governanceEpochAtClaim &&
    source.manifestDigest === claim.sourceManifestDigest &&
    source.objectVersion === claim.sourceObjectVersion &&
    source.checksumDigest === claim.sourceSha256 &&
    source.actualSizeBytes === claim.sourceSizeBytes &&
    claim.leaseExpiresAt.getTime() > now.getTime()
  )
}
