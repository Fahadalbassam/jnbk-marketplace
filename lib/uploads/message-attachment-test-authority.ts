import "server-only"

import {
  MESSAGE_ATTACHMENT_ALLOWED_DECLARED_MIME_TYPES,
  MESSAGE_ATTACHMENT_GOVERNANCE_POLICY_VERSION,
  MESSAGE_ATTACHMENT_INTEGRITY_POLICY_ID,
  MESSAGE_ATTACHMENT_INTENT_TTL_MS,
  MESSAGE_ATTACHMENT_MALWARE_POLICY_ID,
  MESSAGE_ATTACHMENT_MAX_PER_MESSAGE,
  MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
  MESSAGE_ATTACHMENT_POLICY_VERSION,
  MESSAGE_ATTACHMENT_TEST_EVIDENCE_RETENTION_POLICY_VERSION,
  MESSAGE_ATTACHMENT_TEST_RETENTION_CLASS,
  MESSAGE_ATTACHMENT_TEST_RETENTION_POLICY_VERSION,
} from "@/lib/uploads/message-attachment-policy"
import {
  isExactUploadPurposePolicy,
  recomputeUploadPurposePolicyDigest,
  type UploadPurposePolicy,
} from "@/lib/uploads/policy"
import {
  isExactUploadEvidenceRetentionPolicy,
  isExactUploadRetentionPolicy,
  recomputeUploadEvidenceRetentionPolicyDigest,
  recomputeUploadRetentionPolicyDigest,
  type UploadEvidenceRetentionPolicy,
  type UploadRetentionPolicy,
} from "@/lib/uploads/retention"

export type MessageAttachmentTestAuthority = Readonly<{
  purposePolicy: UploadPurposePolicy
  retentionPolicy: UploadRetentionPolicy
  evidenceRetentionPolicy: UploadEvidenceRetentionPolicy
}>

function assertDisposableTestProcess(): void {
  if (process.env.NODE_ENV === "production" || process.env.APP_ENV !== "test") {
    throw new Error("Message attachment test authority requires APP_ENV=test")
  }
}

/**
 * Process-owned disposable proof authority. It is deliberately absent from
 * every approved/production registry and cannot activate a deployed runtime.
 */
export function createMessageAttachmentTestAuthority(): MessageAttachmentTestAuthority {
  assertDisposableTestProcess()
  const retentionFacts = Object.freeze({
    purpose: "message_attachment" as const,
    policyVersion: MESSAGE_ATTACHMENT_TEST_RETENTION_POLICY_VERSION,
    retentionClass: MESSAGE_ATTACHMENT_TEST_RETENTION_CLASS,
    authorityEpoch: 1,
    approvalState: "APPROVED" as const,
    retentionPeriodMs: 24 * 60 * 60 * 1000,
    rootPurgeDelayMs: 24 * 60 * 60 * 1000,
    maximumExposure: "private" as const,
    holdBehavior: "BLOCK_DELETION" as const,
    deletionBehavior: "GOVERNED_TOMBSTONE" as const,
    intentExpiryMs: MESSAGE_ATTACHMENT_INTENT_TTL_MS,
    detachedCleanPurgeDelayMs: 24 * 60 * 60 * 1000,
    rejectedQuarantinePurgeDelayMs: 24 * 60 * 60 * 1000,
    clockOriginForIntent: "INTENT_CREATED" as const,
    clockOriginForDetachedClean: "LAST_REFERENCE_DETACHED" as const,
    clockOriginForRejected: "REJECTION_OR_QUARANTINE" as const,
  })
  const retentionPolicy = Object.freeze({
    ...retentionFacts,
    policyDigest: recomputeUploadRetentionPolicyDigest(retentionFacts),
  })
  const evidenceFacts = Object.freeze({
    retentionClass: MESSAGE_ATTACHMENT_TEST_EVIDENCE_RETENTION_POLICY_VERSION,
    policyVersion: MESSAGE_ATTACHMENT_TEST_EVIDENCE_RETENTION_POLICY_VERSION,
    authorityEpoch: 1,
    evidencePurgeAfter: null,
  })
  const evidenceRetentionPolicy = Object.freeze({
    ...evidenceFacts,
    policyDigest: recomputeUploadEvidenceRetentionPolicyDigest(evidenceFacts),
  })
  const purposeFacts = Object.freeze({
    purpose: "message_attachment" as const,
    runtimeEnabled: true,
    policyVersion: MESSAGE_ATTACHMENT_POLICY_VERSION,
    exposureClass: "private" as const,
    maximumExposure: "private" as const,
    allowedParentTypes: Object.freeze(["conversation_message"] as const),
    allowedDeclaredMimeTypes: MESSAGE_ATTACHMENT_ALLOWED_DECLARED_MIME_TYPES,
    maxSizeBytes: MESSAGE_ATTACHMENT_MAX_SOURCE_BYTES,
    maxActiveCount: MESSAGE_ATTACHMENT_MAX_PER_MESSAGE,
    intentTtlMs: MESSAGE_ATTACHMENT_INTENT_TTL_MS,
    deliveryAuthorizationTtlMs: 60_000,
    governancePolicyVersion: MESSAGE_ATTACHMENT_GOVERNANCE_POLICY_VERSION,
    requiredDecisions: Object.freeze([
      Object.freeze({
        decisionType: "MALWARE_SCAN" as const,
        policyId: MESSAGE_ATTACHMENT_MALWARE_POLICY_ID,
        policyVersion: "v1",
      }),
      Object.freeze({
        decisionType: "MEDIA_INTEGRITY" as const,
        policyId: MESSAGE_ATTACHMENT_INTEGRITY_POLICY_ID,
        policyVersion: "v1",
      }),
    ]),
    targetRules: Object.freeze([
      Object.freeze({
        role: "PRIVATE_FINAL" as const,
        variants: Object.freeze(["PRIMARY"] as const),
        relationships: Object.freeze(["IDENTITY_PRIVATE"] as const),
        detectedMimeTypes: MESSAGE_ATTACHMENT_ALLOWED_DECLARED_MIME_TYPES,
        transformPolicyId: "message-attachment-finalize-v1",
        transformPolicyVersion: "v1",
        transformParametersDigests: Object.freeze([null] as const),
        bindingPolicyId: "message-attachment-bind-v1",
        bindingPolicyVersion: "v1",
        required: true,
      }),
    ]),
    retentionPolicyVersion: retentionPolicy.policyVersion,
    retentionClass: retentionPolicy.retentionClass,
  })
  const purposePolicy = Object.freeze({
    ...purposeFacts,
    policyDigest: recomputeUploadPurposePolicyDigest(purposeFacts),
  })
  if (
    !isExactUploadPurposePolicy(purposePolicy) ||
    !isExactUploadRetentionPolicy(retentionPolicy) ||
    !isExactUploadEvidenceRetentionPolicy(evidenceRetentionPolicy)
  ) {
    throw new Error("Message attachment disposable authority is invalid")
  }
  return Object.freeze({
    purposePolicy,
    retentionPolicy,
    evidenceRetentionPolicy,
  })
}
