import "server-only"
import type { UploadRecord, UploadDecision } from "@/lib/uploads/contracts"
import type { UploadPurposePolicy } from "@/lib/uploads/policy"
import type { UploadRetentionPolicy } from "@/lib/uploads/retention"
import {
  evaluateUploadForPreApproval,
  governanceSealMatchesCurrent,
} from "@/lib/uploads/governance"
import type { RequirementsDefinition } from "@/lib/contracts/services/managed-requirements-v2"
import { requireCondition } from "./definitions"

/** Future internal binding uses the existing governance pipeline. No storage or
 * scanner activation, delivery URL, upload route or alternate purpose is added. */
export function validateRequirementsAttachment(
  input: Readonly<{
    ownerUserId: string
    briefId: string
    parentVersion: number
    parentAuthorityDigest: string
    definition: RequirementsDefinition
    upload: UploadRecord
    decisions: readonly UploadDecision[]
    purposePolicy: UploadPurposePolicy | null
    retentionPolicy: UploadRetentionPolicy | null
    requiredEvidenceUntil: Date
    now: Date
  }>
): Readonly<{
  uploadId: string
  uploadVersion: number
  sourceManifestDigest: string
  governanceSealDigest: string
  governanceEpoch: number
  retentionPolicyVersion: string
}> {
  const u = input.upload,
    p = input.purposePolicy,
    r = input.retentionPolicy,
    d = input.definition
  requireCondition(
    p?.runtimeEnabled &&
      r &&
      p.purpose === "client_brief_attachment" &&
      r.purpose === "client_brief_attachment",
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    p.retentionPolicyVersion === r.policyVersion &&
      p.retentionClass === r.retentionClass &&
      p.allowedParentTypes.includes("client_brief"),
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    Number.isFinite(input.now.getTime()) &&
      Number.isFinite(input.requiredEvidenceUntil.getTime()) &&
      input.requiredEvidenceUntil > input.now,
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    d.inputType === "upload_ids" &&
      d.constraints.uploadPurpose === "client_brief_attachment"
  )
  requireCondition(
    u.ownerUserId === input.ownerUserId &&
      u.parentType === "client_brief" &&
      u.parentId === input.briefId &&
      u.parentVersion === input.parentVersion &&
      u.parentAuthorityDigest === input.parentAuthorityDigest &&
      u.parentRelationship === "OWNER",
    "RESOURCE_NOT_FOUND"
  )
  requireCondition(
    u.purpose === "client_brief_attachment" &&
      u.exposureClass === "private" &&
      u.maximumExposure === "private" &&
      u.state === "FINALIZED" &&
      u.sourceManifest &&
      u.governanceSeal,
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    u.retention.deletionState === "active" &&
      u.retention.deletedAt === null &&
      u.activeHoldCount === 0 &&
      u.deletionReceiptId === null,
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    u.retention.purgeAfter === null ||
      u.retention.purgeAfter >= input.requiredEvidenceUntil,
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    u.sourceManifest.actualSizeBytes > 0 &&
      d.constraints.maximumFileBytes !== null &&
      u.sourceManifest.actualSizeBytes <= d.constraints.maximumFileBytes &&
      u.sourceManifest.actualSizeBytes <= p.maxSizeBytes,
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  const mime = u.authoritativeMetadata.detectedMimeType
  requireCondition(
    mime === u.sourceManifest.detectedMimeType &&
      u.authoritativeMetadata.actualSizeBytes ===
        u.sourceManifest.actualSizeBytes &&
      u.authoritativeMetadata.sha256 === u.sourceManifest.checksumDigest &&
      p.allowedDeclaredMimeTypes.includes(u.clientMetadata.declaredMimeType),
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    mime &&
      p.allowedDeclaredMimeTypes.includes(mime) &&
      (!d.constraints.allowedMimeTypes.length ||
        d.constraints.allowedMimeTypes.includes(mime)),
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    p.requiredDecisions.some((x) => x.decisionType === "MALWARE_SCAN") &&
      p.requiredDecisions.some((x) => x.decisionType === "MEDIA_INTEGRITY"),
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    evaluateUploadForPreApproval(u, input.decisions, p, r).safe &&
      governanceSealMatchesCurrent(u, input.decisions),
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  requireCondition(
    u.governanceSeal.sealedAt <= input.now,
    "ATTACHMENT_PURPOSE_UNAVAILABLE"
  )
  return Object.freeze({
    uploadId: u.uploadId,
    uploadVersion: u.version,
    sourceManifestDigest: u.sourceManifest.manifestDigest,
    governanceSealDigest: u.governanceSeal.sealDigest,
    governanceEpoch: u.governanceEpoch,
    retentionPolicyVersion: u.retention.retentionPolicyVersion,
  })
}
