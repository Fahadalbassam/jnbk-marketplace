import {
  digestUploadEvidenceRetentionPolicy,
  digestUploadRetentionPolicy,
} from "@/lib/uploads/canonical"
import type {
  UploadExposureClass,
  UploadPurpose,
  UploadRecord,
  UploadRetentionEnvelope,
} from "@/lib/uploads/contracts"

export type UploadRetentionClockOrigin =
  "INTENT_CREATED" | "LAST_REFERENCE_DETACHED" | "REJECTION_OR_QUARANTINE"

export type UploadRetentionEvent =
  | "SOURCE_MALWARE_ELIGIBLE"
  | "QUARANTINED"
  | "REJECTED"
  | "FINALIZED_UNREFERENCED"
  | "LAST_REFERENCE_DETACHED"

export type UploadRetentionEventClocks = Pick<
  UploadRecord,
  | "firstQuarantinedAt"
  | "firstRejectedAt"
  | "lastReferenceDetachedAt"
  | "firstFinalizedUnreferencedAt"
  | "malwareScheduleOriginAt"
  | "byteDeletionEligibleAt"
>
type MutableUploadRetentionEventClocks = {
  -readonly [Key in keyof UploadRetentionEventClocks]: UploadRetentionEventClocks[Key]
}

export type UploadRetentionPolicy = Readonly<{
  purpose: UploadPurpose
  policyVersion: string
  policyDigest: string
  retentionClass: string
  authorityEpoch: number
  approvalState: "APPROVED"
  retentionPeriodMs: number
  rootPurgeDelayMs: number
  maximumExposure: UploadExposureClass
  holdBehavior: "BLOCK_DELETION"
  deletionBehavior: "GOVERNED_TOMBSTONE"
  intentExpiryMs?: number
  detachedCleanPurgeDelayMs?: number
  rejectedQuarantinePurgeDelayMs?: number
  clockOriginForIntent?: "INTENT_CREATED"
  clockOriginForDetachedClean?: "LAST_REFERENCE_DETACHED"
  clockOriginForRejected?: "REJECTION_OR_QUARANTINE"
}>

export type UploadEvidenceRetentionPolicy = Readonly<{
  retentionClass: string
  policyVersion: string
  policyDigest: string
  authorityEpoch: number
  evidencePurgeAfter: Date | null
}>

/** No production object/root retention registry is active in P3A1.3. */
const SERVICE_MEDIA_BYTE_RETENTION_FACTS = Object.freeze({
  purpose: "service_media" as const,
  policyVersion: "service-media-byte-retention-v1",
  retentionClass: "service-media-byte-v1",
  authorityEpoch: 1,
  approvalState: "APPROVED" as const,
  retentionPeriodMs: 24 * 60 * 60 * 1000,
  rootPurgeDelayMs: 30 * 24 * 60 * 60 * 1000,
  maximumExposure: "public-derivative" as const,
  holdBehavior: "BLOCK_DELETION" as const,
  deletionBehavior: "GOVERNED_TOMBSTONE" as const,
  intentExpiryMs: 24 * 60 * 60 * 1000,
  detachedCleanPurgeDelayMs: 30 * 24 * 60 * 60 * 1000,
  rejectedQuarantinePurgeDelayMs: 30 * 24 * 60 * 60 * 1000,
  clockOriginForIntent: "INTENT_CREATED" as const,
  clockOriginForDetachedClean: "LAST_REFERENCE_DETACHED" as const,
  clockOriginForRejected: "REJECTION_OR_QUARANTINE" as const,
})

const RETENTION_POLICIES: Readonly<
  Partial<Record<UploadPurpose, UploadRetentionPolicy>>
> = Object.freeze({})

/** No production evidence purge authority is active in P3A1.3. */
export const UPLOAD_EVIDENCE_RETENTION_ACTIVE = false as const

function hasExactDataKeys(value: object, expected: readonly string[]): boolean {
  const descriptors = Object.getOwnPropertyDescriptors(value)
  return (
    Object.getOwnPropertySymbols(value).length === 0 &&
    Object.keys(descriptors).sort().join("|") ===
      [...expected].sort().join("|") &&
    Object.values(descriptors).every(
      (descriptor) =>
        descriptor.enumerable &&
        "value" in descriptor &&
        descriptor.get === undefined &&
        descriptor.set === undefined
    )
  )
}

export function recomputeUploadEvidenceRetentionPolicyDigest(
  policy: Omit<UploadEvidenceRetentionPolicy, "policyDigest">
): string {
  return digestUploadEvidenceRetentionPolicy({
    ...policy,
    evidencePurgeAfter: policy.evidencePurgeAfter?.toISOString() ?? null,
  })
}

export function isExactUploadEvidenceRetentionPolicy(
  policy: UploadEvidenceRetentionPolicy | null | undefined
): policy is UploadEvidenceRetentionPolicy {
  try {
    if (
      !policy ||
      Object.getPrototypeOf(policy) !== Object.prototype ||
      !hasExactDataKeys(policy, [
        "retentionClass",
        "policyVersion",
        "policyDigest",
        "authorityEpoch",
        "evidencePurgeAfter",
      ]) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(policy.retentionClass) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(policy.policyVersion) ||
      !Number.isSafeInteger(policy.authorityEpoch) ||
      policy.authorityEpoch < 1 ||
      policy.evidencePurgeAfter !== null
    ) {
      return false
    }
    const { policyDigest, ...facts } = policy
    return policyDigest === recomputeUploadEvidenceRetentionPolicyDigest(facts)
  } catch {
    return false
  }
}

export function getUploadRetentionPolicy(
  purpose: UploadPurpose
): UploadRetentionPolicy | null {
  return RETENTION_POLICIES[purpose] ?? null
}

export function recomputeUploadRetentionPolicyDigest(
  policy: Omit<UploadRetentionPolicy, "policyDigest">
): string {
  return digestUploadRetentionPolicy(policy)
}

const APPROVED_SERVICE_MEDIA_RETENTION_POLICY: UploadRetentionPolicy =
  Object.freeze({
    ...SERVICE_MEDIA_BYTE_RETENTION_FACTS,
    policyDigest: recomputeUploadRetentionPolicyDigest(
      SERVICE_MEDIA_BYTE_RETENTION_FACTS
    ),
  })

const APPROVED_RETENTION_POLICIES: Readonly<
  Partial<Record<UploadPurpose, UploadRetentionPolicy>>
> = Object.freeze({
  service_media: APPROVED_SERVICE_MEDIA_RETENTION_POLICY,
})

const APPROVED_SERVICE_MEDIA_EVIDENCE_RETENTION_FACTS = Object.freeze({
  retentionClass: "service-media-governance-evidence-v1",
  policyVersion: "service-media-governance-evidence-v1",
  authorityEpoch: 1,
  evidencePurgeAfter: null,
})

const APPROVED_SERVICE_MEDIA_EVIDENCE_RETENTION_POLICY: UploadEvidenceRetentionPolicy =
  Object.freeze({
    ...APPROVED_SERVICE_MEDIA_EVIDENCE_RETENTION_FACTS,
    policyDigest: recomputeUploadEvidenceRetentionPolicyDigest(
      APPROVED_SERVICE_MEDIA_EVIDENCE_RETENTION_FACTS
    ),
  })

export function getApprovedUploadRetentionPolicy(
  purpose: UploadPurpose
): UploadRetentionPolicy | null {
  return APPROVED_RETENTION_POLICIES[purpose] ?? null
}

export const INITIAL_UPLOAD_RETENTION_CLOCKS = Object.freeze({
  firstQuarantinedAt: null,
  firstRejectedAt: null,
  lastReferenceDetachedAt: null,
  firstFinalizedUnreferencedAt: null,
  malwareScheduleOriginAt: null,
  byteDeletionEligibleAt: null,
} as const)

export function createInitialUploadRetentionClocks(): Readonly<{
  firstQuarantinedAt: null
  firstRejectedAt: null
  lastReferenceDetachedAt: null
  firstFinalizedUnreferencedAt: null
  malwareScheduleOriginAt: null
  byteDeletionEligibleAt: null
}> {
  return INITIAL_UPLOAD_RETENTION_CLOCKS
}

export function getApprovedUploadEvidenceRetentionPolicy(
  purpose: UploadPurpose
): UploadEvidenceRetentionPolicy | null {
  return purpose === "service_media"
    ? APPROVED_SERVICE_MEDIA_EVIDENCE_RETENTION_POLICY
    : null
}

export function createRuntimeEnabledRetentionPolicy(
  purpose: UploadPurpose
): UploadRetentionPolicy | null {
  const approved = getApprovedUploadRetentionPolicy(purpose)
  return approved && isApprovedUploadRetentionPolicy(approved) ? approved : null
}

function validateUploadRetentionPolicyShape(
  policy: UploadRetentionPolicy,
  requireEventClocks: boolean
): boolean {
  try {
    const baseKeys = [
      "purpose",
      "policyVersion",
      "policyDigest",
      "retentionClass",
      "authorityEpoch",
      "approvalState",
      "retentionPeriodMs",
      "rootPurgeDelayMs",
      "maximumExposure",
      "holdBehavior",
      "deletionBehavior",
    ] as const
    const eventClockKeys = [
      "intentExpiryMs",
      "detachedCleanPurgeDelayMs",
      "rejectedQuarantinePurgeDelayMs",
      "clockOriginForIntent",
      "clockOriginForDetachedClean",
      "clockOriginForRejected",
    ] as const
    const expectedKeys = requireEventClocks
      ? [...baseKeys, ...eventClockKeys]
      : [...baseKeys]
    if (
      !policy ||
      Object.getPrototypeOf(policy) !== Object.prototype ||
      !hasExactDataKeys(policy, expectedKeys) ||
      ![
        "avatar",
        "listing_media",
        "service_media",
        "message_attachment",
        "client_brief_attachment",
        "reference_document",
        "report_evidence",
        "identity_evidence",
        "provider_credential_evidence",
        "service_delivery",
      ].includes(policy.purpose) ||
      !["public-derivative", "private", "restricted"].includes(
        policy.maximumExposure
      ) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(policy.policyVersion) ||
      !/^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u.test(policy.retentionClass) ||
      policy.approvalState !== "APPROVED" ||
      policy.holdBehavior !== "BLOCK_DELETION" ||
      policy.deletionBehavior !== "GOVERNED_TOMBSTONE" ||
      !Number.isSafeInteger(policy.authorityEpoch) ||
      policy.authorityEpoch < 1 ||
      !Number.isSafeInteger(policy.retentionPeriodMs) ||
      policy.retentionPeriodMs < 1 ||
      !Number.isSafeInteger(policy.rootPurgeDelayMs) ||
      policy.rootPurgeDelayMs < 1
    ) {
      return false
    }
    if (requireEventClocks) {
      if (
        policy.intentExpiryMs === undefined ||
        policy.detachedCleanPurgeDelayMs === undefined ||
        policy.rejectedQuarantinePurgeDelayMs === undefined ||
        !Number.isSafeInteger(policy.intentExpiryMs) ||
        policy.intentExpiryMs < 1 ||
        !Number.isSafeInteger(policy.detachedCleanPurgeDelayMs) ||
        policy.detachedCleanPurgeDelayMs < 1 ||
        !Number.isSafeInteger(policy.rejectedQuarantinePurgeDelayMs) ||
        policy.rejectedQuarantinePurgeDelayMs < 1 ||
        policy.clockOriginForIntent !== "INTENT_CREATED" ||
        policy.clockOriginForDetachedClean !== "LAST_REFERENCE_DETACHED" ||
        policy.clockOriginForRejected !== "REJECTION_OR_QUARANTINE"
      ) {
        return false
      }
    }
    const { policyDigest, ...facts } = policy
    return policyDigest === recomputeUploadRetentionPolicyDigest(facts)
  } catch {
    return false
  }
}

export function isApprovedUploadRetentionPolicy(
  policy: UploadRetentionPolicy | null | undefined
): policy is UploadRetentionPolicy {
  return validateUploadRetentionPolicyShape(
    policy as UploadRetentionPolicy,
    true
  )
}

export function isExactUploadRetentionPolicy(
  policy: UploadRetentionPolicy | null | undefined
): policy is UploadRetentionPolicy {
  if (
    policy &&
    Object.getPrototypeOf(policy) === Object.prototype &&
    hasExactDataKeys(policy, [
      "purpose",
      "policyVersion",
      "policyDigest",
      "retentionClass",
      "authorityEpoch",
      "approvalState",
      "retentionPeriodMs",
      "rootPurgeDelayMs",
      "maximumExposure",
      "holdBehavior",
      "deletionBehavior",
    ])
  ) {
    return validateUploadRetentionPolicyShape(policy, false)
  }
  return validateUploadRetentionPolicyShape(
    policy as UploadRetentionPolicy,
    true
  )
}

export function createInitialUploadRetention(
  policy: UploadRetentionPolicy
): UploadRetentionEnvelope {
  if (!isExactUploadRetentionPolicy(policy)) {
    throw new TypeError("Exact upload retention policy is required")
  }
  return Object.freeze({
    deletionState: "active",
    deletedAt: null,
    retentionClass: policy.retentionClass,
    retentionPolicyVersion: policy.policyVersion,
    retentionPolicyDigest: policy.policyDigest,
    retentionAuthorityEpoch: policy.authorityEpoch,
    retentionPeriodMs: policy.retentionPeriodMs,
    rootPurgeDelayMs: policy.rootPurgeDelayMs,
    purgeAfter: null,
    purgeEligibleAt: null,
  })
}

export function applyUploadRetentionEvent(
  upload: Pick<UploadRecord, keyof UploadRetentionEventClocks | "retention">,
  event: UploadRetentionEvent,
  occurredAt: Date
): UploadRetentionEventClocks {
  if (!Number.isFinite(occurredAt.getTime())) {
    throw new TypeError("Retention event time is invalid")
  }
  const eventAt = new Date(occurredAt.getTime())
  const next: MutableUploadRetentionEventClocks = {
    firstQuarantinedAt: upload.firstQuarantinedAt,
    firstRejectedAt: upload.firstRejectedAt,
    lastReferenceDetachedAt: upload.lastReferenceDetachedAt,
    firstFinalizedUnreferencedAt: upload.firstFinalizedUnreferencedAt,
    malwareScheduleOriginAt: upload.malwareScheduleOriginAt,
    byteDeletionEligibleAt: upload.byteDeletionEligibleAt,
  }
  if (event === "SOURCE_MALWARE_ELIGIBLE") {
    next.malwareScheduleOriginAt ??= eventAt
    return Object.freeze(next)
  }
  let deadlineOrigin: Date
  if (event === "QUARANTINED") {
    next.firstQuarantinedAt ??= eventAt
    deadlineOrigin = next.firstQuarantinedAt
  } else if (event === "REJECTED") {
    next.firstRejectedAt ??= eventAt
    deadlineOrigin = next.firstRejectedAt
  } else if (event === "FINALIZED_UNREFERENCED") {
    next.firstFinalizedUnreferencedAt ??= eventAt
    deadlineOrigin = next.firstFinalizedUnreferencedAt
  } else {
    if (
      next.lastReferenceDetachedAt === null ||
      eventAt.getTime() > next.lastReferenceDetachedAt.getTime()
    ) {
      next.lastReferenceDetachedAt = eventAt
    }
    deadlineOrigin = next.lastReferenceDetachedAt
  }
  const deadline = new Date(
    deadlineOrigin.getTime() + upload.retention.rootPurgeDelayMs
  )
  if (
    next.byteDeletionEligibleAt === null ||
    deadline.getTime() > next.byteDeletionEligibleAt.getTime()
  ) {
    next.byteDeletionEligibleAt = deadline
  }
  return Object.freeze(next)
}

export function retentionPolicyMatchesRoot(
  upload: UploadRecord,
  policy: UploadRetentionPolicy | null | undefined
): boolean {
  return (
    isExactUploadRetentionPolicy(policy) &&
    policy.purpose === upload.purpose &&
    policy.maximumExposure === upload.maximumExposure &&
    upload.retention.retentionClass === policy.retentionClass &&
    upload.retention.retentionPolicyVersion === policy.policyVersion &&
    upload.retention.retentionPolicyDigest === policy.policyDigest &&
    upload.retention.retentionAuthorityEpoch === policy.authorityEpoch &&
    upload.retention.retentionPeriodMs === policy.retentionPeriodMs &&
    upload.retention.rootPurgeDelayMs === policy.rootPurgeDelayMs
  )
}
