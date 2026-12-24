import type { InternalUserId } from "@/lib/db/object-id"
import {
  digestUploadAuditEvent,
  digestUploadGovernanceWorkAuditEvent,
  isSha256Digest,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_AUDIT_SCHEMA_VERSION,
  type UploadPurpose,
  type UploadRecord,
  type UploadState,
} from "@/lib/uploads/contracts"
import type { UploadEvidenceRetentionPolicy } from "@/lib/uploads/retention"
import {
  classifyGovernanceWorkProviderCode,
  isServiceMediaStageFailureForPersistence,
  SERVICE_MEDIA_EXECUTION_AUTHORITY_MODES,
  UPLOAD_GOVERNANCE_FAILURE_CLASSES,
  UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS,
  UPLOAD_GOVERNANCE_WORK_STAGES,
  UPLOAD_GOVERNANCE_WORK_STATUSES,
  type GovernanceWorkStaleDiscardReason,
  type ServiceMediaExecutionAuthorityMode,
  type UploadGovernanceFailureClass,
  type UploadGovernanceFailureDisposition,
  type UploadGovernanceWorkStage,
  type UploadGovernanceWorkStatus,
} from "@/lib/uploads/governance-work"

export const UPLOAD_AUDIT_ACTIONS = [
  "upload.intent.created",
  "upload.source.bound",
  "upload.quarantine.completed",
  "upload.scan.queued",
  "upload.scan.started",
  "upload.scan.lease.reclaimed",
  "upload.scan.result.accepted",
  "upload.moderation.result.accepted",
  "upload.approval.sealed",
  "upload.governance.seal.stale",
  "upload.finalization.completed",
  "upload.delivery.consumed",
  "upload.expiry.recorded",
  "upload.rejection.recorded",
  "upload.reference.attached",
  "upload.reference.detached",
  "upload.reference.reordered",
  "upload.hold.applied",
  "upload.hold.cleared",
  "upload.deletion.requested",
  "upload.deletion.completed",
  "upload.purge.eligibility.recorded",
  "upload.governance_work.enqueued",
  "upload.governance_work.claimed",
  "upload.governance_work.lease_reclaimed",
  "upload.governance_work.retry_scheduled",
  "upload.governance_work.blocked",
  "upload.governance_work.operator_revalidated",
  "upload.governance_work.succeeded",
  "upload.governance_work.policy_rejected",
  "upload.governance_work.exhausted",
  "upload.governance_work.cancelled",
  "upload.governance_result.stale_discarded",
  "upload.derivative_target.staged",
  "upload.derivative_target_set.committed",
  "upload.governance.security_fenced",
] as const
export type UploadAuditAction = (typeof UPLOAD_AUDIT_ACTIONS)[number]

export const UPLOAD_GOVERNANCE_WORK_AUDIT_ACTIONS = Object.freeze([
  "upload.governance_work.enqueued",
  "upload.governance_work.claimed",
  "upload.governance_work.lease_reclaimed",
  "upload.governance_work.retry_scheduled",
  "upload.governance_work.blocked",
  "upload.governance_work.operator_revalidated",
  "upload.governance_work.succeeded",
  "upload.governance_work.policy_rejected",
  "upload.governance_work.exhausted",
  "upload.governance_work.cancelled",
  "upload.governance_result.stale_discarded",
  "upload.derivative_target.staged",
  "upload.derivative_target_set.committed",
] as const satisfies readonly UploadAuditAction[])
export type UploadGovernanceWorkAuditAction =
  (typeof UPLOAD_GOVERNANCE_WORK_AUDIT_ACTIONS)[number]

export const UPLOAD_GOVERNANCE_RECONCILIATION_OUTCOMES = Object.freeze([
  "CREATED_PROVEN",
  "EXISTING_EXACT_PROVEN",
  "AMBIGUOUS_WRITE_RECONCILED_EXACT",
] as const)
export type UploadGovernanceReconciliationOutcome =
  (typeof UPLOAD_GOVERNANCE_RECONCILIATION_OUTCOMES)[number]

export type UploadGovernanceWorkAuditEventDocumentV1 = Readonly<{
  _id: string
  schemaVersion: 1
  sourceSystem: "jnbk_upload_governance_work_v1"
  targetType: "upload_governance_work"
  targetId: string
  workId: string
  uploadId: string
  ownerUserId: InternalUserId
  actorType: "system"
  actorId: null
  actionCode: UploadGovernanceWorkAuditAction
  resultCode: "RECORDED"
  requestId: string
  correlationId: string
  stage: UploadGovernanceWorkStage | null
  authorityMode: ServiceMediaExecutionAuthorityMode | null
  providerCode: string | null
  beforeStatus: UploadGovernanceWorkStatus | null
  afterStatus: UploadGovernanceWorkStatus | null
  beforeWorkVersion: number | null
  afterWorkVersion: number | null
  rootVersion: number | null
  governanceEpoch: number | null
  sourceManifestDigest: string | null
  policyDigest: string | null
  attemptNumber: number | null
  claimReceiptDigest: string | null
  normalizedEvidenceDigest: string | null
  technicalVariant: "THUMBNAIL" | "PREVIEW" | "PRIMARY" | null
  targetMaximumWidth: 480 | 960 | 1600 | null
  targetManifestDigest: string | null
  immutableObjectProofDigest: string | null
  targetSetDigest: string | null
  reconciliationOutcome: UploadGovernanceReconciliationOutcome | null
  failureClass: UploadGovernanceFailureClass | null
  failureDisposition: UploadGovernanceFailureDisposition | null
  failureCode: string | null
  staleReason: GovernanceWorkStaleDiscardReason | null
  commandDigest: string
  sourceEventDigest: string
  evidenceRetentionClass: string
  evidenceRetentionVersion: string
  evidenceRetentionPolicyDigest: string
  evidenceRetentionAuthorityEpoch: number
  evidencePurgeAfter: null
  occurredAt: Date
  createdAt: Date
}>

export type UploadGovernanceWorkAuditEventInputV1 = Readonly<
  Omit<
    UploadGovernanceWorkAuditEventDocumentV1,
    | "_id"
    | "schemaVersion"
    | "sourceSystem"
    | "targetType"
    | "targetId"
    | "actorType"
    | "actorId"
    | "resultCode"
    | "sourceEventDigest"
    | "createdAt"
  > & { eventId: string }
>

export const UPLOAD_AUDIT_MUTATION_KINDS = [
  "INTENT_CREATE",
  "SOURCE_BIND",
  "QUARANTINE",
  "SCAN_QUEUE",
  "SCAN_START",
  "SCAN_LEASE_RECLAIM",
  "SCAN_RESULT",
  "MODERATION_RESULT",
  "APPROVAL",
  "LATE_DECISION",
  "FINALIZATION",
  "DELIVERY_CONSUME",
  "EXPIRY",
  "REJECTION",
  "REFERENCE_ATTACH",
  "REFERENCE_DETACH",
  "REFERENCE_REORDER",
  "HOLD_APPLY",
  "HOLD_CLEAR",
  "DELETION_BEGIN",
  "DELETION_COMPLETE",
  "PURGE_ELIGIBILITY",
] as const
export type UploadAuditMutationKind =
  (typeof UPLOAD_AUDIT_MUTATION_KINDS)[number]

const ACTION_BY_KIND = Object.freeze({
  INTENT_CREATE: "upload.intent.created",
  SOURCE_BIND: "upload.source.bound",
  QUARANTINE: "upload.quarantine.completed",
  SCAN_QUEUE: "upload.scan.queued",
  SCAN_START: "upload.scan.started",
  SCAN_LEASE_RECLAIM: "upload.scan.lease.reclaimed",
  SCAN_RESULT: "upload.scan.result.accepted",
  MODERATION_RESULT: "upload.moderation.result.accepted",
  APPROVAL: "upload.approval.sealed",
  LATE_DECISION: "upload.governance.seal.stale",
  FINALIZATION: "upload.finalization.completed",
  DELIVERY_CONSUME: "upload.delivery.consumed",
  EXPIRY: "upload.expiry.recorded",
  REJECTION: "upload.rejection.recorded",
  REFERENCE_ATTACH: "upload.reference.attached",
  REFERENCE_DETACH: "upload.reference.detached",
  REFERENCE_REORDER: "upload.reference.reordered",
  HOLD_APPLY: "upload.hold.applied",
  HOLD_CLEAR: "upload.hold.cleared",
  DELETION_BEGIN: "upload.deletion.requested",
  DELETION_COMPLETE: "upload.deletion.completed",
  PURGE_ELIGIBILITY: "upload.purge.eligibility.recorded",
} as const satisfies Readonly<Record<UploadAuditMutationKind, UploadAuditAction>>)

export type UploadAuditEventDocument = Readonly<{
  _id: string
  schemaVersion: 6
  targetType: "upload"
  targetId: string
  ownerUserId: InternalUserId
  actorType: "user" | "delegate" | "system" | "admin"
  actorId: InternalUserId | null
  actionCode: UploadAuditAction
  resultCode: "SUCCEEDED"
  publicReasonCode: string
  requestId: string
  correlationId: string
  purpose: UploadPurpose
  beforeState: UploadState | null
  afterState: UploadState
  beforeVersion: number | null
  afterVersion: number
  sourceManifestDigest: string | null
  targetSetDigest: string
  governanceEpoch: number
  referenceEpoch: number
  activeReferenceCount: number
  holdEpoch: number
  activeHoldCount: number
  deletionReceiptDigest: string | null
  commandDigest: string
  sourceEventDigest: string
  evidenceRetentionClass: string
  evidenceRetentionVersion: string
  evidenceRetentionPolicyDigest: string
  evidenceRetentionAuthorityEpoch: number
  evidencePurgeAfter: Date | null
  occurredAt: Date
  createdAt: Date
}>

export type UploadAuditMutation = Readonly<{
  eventId: string
  kind: UploadAuditMutationKind
  before: UploadRecord | null
  after: UploadRecord
  commandDigest: string
  publicReasonCode: string
  occurredAt: Date
  actorType: "user" | "delegate" | "system" | "admin"
}>

export type UploadAuditContext = Readonly<{
  requestId: string
  correlationId: string
  actorUserId: InternalUserId
}>

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u

export function deriveUploadAuditDocument(
  mutation: UploadAuditMutation,
  context: UploadAuditContext,
  evidenceRetention: UploadEvidenceRetentionPolicy
): UploadAuditEventDocument {
  const after = mutation.after
  const actorId = mutation.actorType === "system" ? null : context.actorUserId
  if (
    !UUID_V4_PATTERN.test(mutation.eventId) ||
    !UUID_V4_PATTERN.test(after.uploadId) ||
    !UPLOAD_AUDIT_MUTATION_KINDS.includes(mutation.kind) ||
    !isSha256Digest(mutation.commandDigest) ||
    !SAFE_TOKEN_PATTERN.test(mutation.publicReasonCode) ||
    !SAFE_TOKEN_PATTERN.test(context.requestId) ||
    !SAFE_TOKEN_PATTERN.test(context.correlationId) ||
    !(mutation.occurredAt instanceof Date) ||
    !Number.isFinite(mutation.occurredAt.getTime()) ||
    !isSha256Digest(evidenceRetention.policyDigest) ||
    !SAFE_TOKEN_PATTERN.test(evidenceRetention.retentionClass) ||
    !SAFE_TOKEN_PATTERN.test(evidenceRetention.policyVersion) ||
    !Number.isSafeInteger(evidenceRetention.authorityEpoch) ||
    evidenceRetention.authorityEpoch < 1 ||
    evidenceRetention.evidencePurgeAfter !== null ||
    (mutation.actorType === "user" && after.ownerUserId !== context.actorUserId)
  ) {
    throw new TypeError("Upload audit mutation is invalid")
  }
  const occurredAt = new Date(mutation.occurredAt.getTime())
  const facts = {
    eventId: mutation.eventId,
    targetId: after.uploadId,
    ownerUserId: after.ownerUserId,
    actorType: mutation.actorType,
    actorId,
    actionCode: ACTION_BY_KIND[mutation.kind],
    publicReasonCode: mutation.publicReasonCode,
    requestId: context.requestId,
    correlationId: context.correlationId,
    purpose: after.purpose,
    beforeState: mutation.before?.state ?? null,
    afterState: after.state,
    beforeVersion: mutation.before?.version ?? null,
    afterVersion: after.version,
    sourceManifestDigest: after.sourceManifest?.manifestDigest ?? null,
    targetSetDigest: after.targetSet.targetSetDigest,
    governanceEpoch: after.governanceEpoch,
    referenceEpoch: after.referenceEpoch,
    activeReferenceCount: after.activeReferenceCount,
    holdEpoch: after.holdEpoch,
    activeHoldCount: after.activeHoldCount,
    deletionReceiptDigest: after.deletionReceiptDigest,
    commandDigest: mutation.commandDigest,
    evidenceRetentionClass: evidenceRetention.retentionClass,
    evidenceRetentionVersion: evidenceRetention.policyVersion,
    evidenceRetentionPolicyDigest: evidenceRetention.policyDigest,
    evidenceRetentionAuthorityEpoch: evidenceRetention.authorityEpoch,
    evidencePurgeAfter: null,
    occurredAt: occurredAt.toISOString(),
  }
  return Object.freeze({
    _id: mutation.eventId,
    schemaVersion: UPLOAD_AUDIT_SCHEMA_VERSION,
    targetType: "upload",
    targetId: after.uploadId,
    ownerUserId: after.ownerUserId,
    actorType: mutation.actorType,
    actorId,
    actionCode: ACTION_BY_KIND[mutation.kind],
    resultCode: "SUCCEEDED",
    publicReasonCode: mutation.publicReasonCode,
    requestId: context.requestId,
    correlationId: context.correlationId,
    purpose: after.purpose,
    beforeState: mutation.before?.state ?? null,
    afterState: after.state,
    beforeVersion: mutation.before?.version ?? null,
    afterVersion: after.version,
    sourceManifestDigest: after.sourceManifest?.manifestDigest ?? null,
    targetSetDigest: after.targetSet.targetSetDigest,
    governanceEpoch: after.governanceEpoch,
    referenceEpoch: after.referenceEpoch,
    activeReferenceCount: after.activeReferenceCount,
    holdEpoch: after.holdEpoch,
    activeHoldCount: after.activeHoldCount,
    deletionReceiptDigest: after.deletionReceiptDigest,
    commandDigest: mutation.commandDigest,
    sourceEventDigest: digestUploadAuditEvent(facts),
    evidenceRetentionClass: evidenceRetention.retentionClass,
    evidenceRetentionVersion: evidenceRetention.policyVersion,
    evidenceRetentionPolicyDigest: evidenceRetention.policyDigest,
    evidenceRetentionAuthorityEpoch: evidenceRetention.authorityEpoch,
    evidencePurgeAfter: null,
    occurredAt,
    createdAt: new Date(occurredAt.getTime()),
  })
}

const AUDIT_DOCUMENT_KEYS = [
  "_id",
  "schemaVersion",
  "targetType",
  "targetId",
  "ownerUserId",
  "actorType",
  "actorId",
  "actionCode",
  "resultCode",
  "publicReasonCode",
  "requestId",
  "correlationId",
  "purpose",
  "beforeState",
  "afterState",
  "beforeVersion",
  "afterVersion",
  "sourceManifestDigest",
  "targetSetDigest",
  "governanceEpoch",
  "referenceEpoch",
  "activeReferenceCount",
  "holdEpoch",
  "activeHoldCount",
  "deletionReceiptDigest",
  "commandDigest",
  "sourceEventDigest",
  "evidenceRetentionClass",
  "evidenceRetentionVersion",
  "evidenceRetentionPolicyDigest",
  "evidenceRetentionAuthorityEpoch",
  "evidencePurgeAfter",
  "occurredAt",
  "createdAt",
] as const satisfies readonly (keyof UploadAuditEventDocument)[]

function auditRecord(value: unknown): Record<string, unknown> | null {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.getOwnPropertySymbols(value).length > 0
  ) return null
  const descriptors = Object.getOwnPropertyDescriptors(value)
  if (
    Object.keys(descriptors).sort().join("|") !==
      [...AUDIT_DOCUMENT_KEYS].sort().join("|") ||
    Object.values(descriptors).some(
      (descriptor) =>
        !descriptor.enumerable ||
        !("value" in descriptor) ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined
    )
  ) return null
  return value as Record<string, unknown>
}

function auditDate(value: unknown): Date | null {
  return value instanceof Date && Number.isFinite(value.getTime())
    ? new Date(value.getTime())
    : null
}

function auditInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

function validRootAuditVersionTransition(
  root: Readonly<Record<string, unknown>>
): boolean {
  if (root.beforeVersion === null) return root.afterVersion === 1
  if (
    !auditInteger(root.beforeVersion) ||
    root.beforeVersion < 1 ||
    !auditInteger(root.afterVersion) ||
    root.afterVersion < 1
  ) {
    return false
  }
  if (root.afterVersion === root.beforeVersion + 1) return true

  return (
    root.afterVersion === root.beforeVersion &&
    (root.actionCode === "upload.scan.lease.reclaimed" ||
      root.actionCode === "upload.scan.result.accepted") &&
    root.beforeState === "SCANNING" &&
    root.afterState === "SCAN_ERROR" &&
    root.publicReasonCode === "UPLOAD_SCAN_UNAVAILABLE"
  )
}

/** Strict persisted-audit parser. It never fills missing authority fields. */
export function parseUploadAuditDocument(value: unknown): UploadAuditEventDocument {
  const root = auditRecord(value)
  const occurredAt = auditDate(root?.occurredAt)
  const createdAt = auditDate(root?.createdAt)
  if (
    !root ||
    root.schemaVersion !== UPLOAD_AUDIT_SCHEMA_VERSION ||
    root.targetType !== "upload" ||
    root.resultCode !== "SUCCEEDED" ||
    !UUID_V4_PATTERN.test(String(root._id)) ||
    !UUID_V4_PATTERN.test(String(root.targetId)) ||
    root._id === root.targetId ||
    !UUID_V4_PATTERN.test(String(root.ownerUserId)) ||
    !["user", "delegate", "system", "admin"].includes(String(root.actorType)) ||
    ((root.actorType === "system") !== (root.actorId === null)) ||
    (root.actorId !== null && !UUID_V4_PATTERN.test(String(root.actorId))) ||
    !UPLOAD_AUDIT_ACTIONS.includes(root.actionCode as UploadAuditAction) ||
    !SAFE_TOKEN_PATTERN.test(String(root.publicReasonCode)) ||
    !SAFE_TOKEN_PATTERN.test(String(root.requestId)) ||
    !SAFE_TOKEN_PATTERN.test(String(root.correlationId)) ||
    !["avatar", "listing_media", "service_media", "message_attachment", "client_brief_attachment", "reference_document", "report_evidence", "identity_evidence", "provider_credential_evidence", "service_delivery"].includes(String(root.purpose)) ||
    !(root.beforeState === null || ["INTENT_CREATED", "OBJECT_RECEIVED", "QUARANTINED", "SCAN_PENDING", "SCANNING", "SCAN_ERROR", "SCAN_CLEAN", "MODERATION_PENDING", "APPROVED", "FINALIZED", "REJECTED", "DELETION_PENDING", "DELETED", "EXPIRED"].includes(String(root.beforeState))) ||
    !["INTENT_CREATED", "OBJECT_RECEIVED", "QUARANTINED", "SCAN_PENDING", "SCANNING", "SCAN_ERROR", "SCAN_CLEAN", "MODERATION_PENDING", "APPROVED", "FINALIZED", "REJECTED", "DELETION_PENDING", "DELETED", "EXPIRED"].includes(String(root.afterState)) ||
    ((root.beforeState === null) !== (root.beforeVersion === null)) ||
    !validRootAuditVersionTransition(root) ||
    !(root.sourceManifestDigest === null || isSha256Digest(root.sourceManifestDigest)) ||
    !isSha256Digest(root.targetSetDigest) ||
    !auditInteger(root.governanceEpoch) ||
    !auditInteger(root.referenceEpoch) ||
    !auditInteger(root.activeReferenceCount) ||
    root.activeReferenceCount > root.referenceEpoch ||
    !auditInteger(root.holdEpoch) ||
    !auditInteger(root.activeHoldCount) ||
    root.activeHoldCount > root.holdEpoch ||
    !(root.deletionReceiptDigest === null || isSha256Digest(root.deletionReceiptDigest)) ||
    !isSha256Digest(root.commandDigest) ||
    !isSha256Digest(root.sourceEventDigest) ||
    !SAFE_TOKEN_PATTERN.test(String(root.evidenceRetentionClass)) ||
    !SAFE_TOKEN_PATTERN.test(String(root.evidenceRetentionVersion)) ||
    !isSha256Digest(root.evidenceRetentionPolicyDigest) ||
    !auditInteger(root.evidenceRetentionAuthorityEpoch) ||
    root.evidenceRetentionAuthorityEpoch < 1 ||
    root.evidencePurgeAfter !== null ||
    !occurredAt ||
    !createdAt ||
    occurredAt.getTime() !== createdAt.getTime()
  ) {
    throw new TypeError("Upload audit document is invalid")
  }
  const document = Object.freeze({
    ...(root as unknown as UploadAuditEventDocument),
    occurredAt,
    createdAt,
  })
  const facts = {
    eventId: document._id,
    targetId: document.targetId,
    ownerUserId: document.ownerUserId,
    actorType: document.actorType,
    actorId: document.actorId,
    actionCode: document.actionCode,
    publicReasonCode: document.publicReasonCode,
    requestId: document.requestId,
    correlationId: document.correlationId,
    purpose: document.purpose,
    beforeState: document.beforeState,
    afterState: document.afterState,
    beforeVersion: document.beforeVersion,
    afterVersion: document.afterVersion,
    sourceManifestDigest: document.sourceManifestDigest,
    targetSetDigest: document.targetSetDigest,
    governanceEpoch: document.governanceEpoch,
    referenceEpoch: document.referenceEpoch,
    activeReferenceCount: document.activeReferenceCount,
    holdEpoch: document.holdEpoch,
    activeHoldCount: document.activeHoldCount,
    deletionReceiptDigest: document.deletionReceiptDigest,
    commandDigest: document.commandDigest,
    evidenceRetentionClass: document.evidenceRetentionClass,
    evidenceRetentionVersion: document.evidenceRetentionVersion,
    evidenceRetentionPolicyDigest: document.evidenceRetentionPolicyDigest,
    evidenceRetentionAuthorityEpoch:
      document.evidenceRetentionAuthorityEpoch,
    evidencePurgeAfter: null,
    occurredAt: document.occurredAt.toISOString(),
  }
  if (digestUploadAuditEvent(facts) !== document.sourceEventDigest) {
    throw new TypeError("Upload audit document digest is invalid")
  }
  return document
}

const GOVERNANCE_WORK_STALE_REASONS = Object.freeze([
  "WORK_NOT_FOUND",
  "WORK_VERSION_MISMATCH",
  "ROOT_VERSION_MISMATCH",
  "GOVERNANCE_EPOCH_MISMATCH",
  "SOURCE_IDENTITY_MISMATCH",
  "POLICY_MISMATCH",
  "STAGE_MISMATCH",
  "LEASE_OWNER_MISMATCH",
  "LEASE_ID_MISMATCH",
  "LEASE_EXPIRED",
  "ATTEMPT_ID_MISMATCH",
  "CLAIM_RECEIPT_MISMATCH",
  "TERMINAL_WORK",
  "NOT_LEASED",
] as const satisfies readonly GovernanceWorkStaleDiscardReason[])

const GOVERNANCE_WORK_AUDIT_KEYS = Object.freeze([
  "_id",
  "schemaVersion",
  "sourceSystem",
  "targetType",
  "targetId",
  "workId",
  "uploadId",
  "ownerUserId",
  "actorType",
  "actorId",
  "actionCode",
  "resultCode",
  "requestId",
  "correlationId",
  "stage",
  "authorityMode",
  "providerCode",
  "beforeStatus",
  "afterStatus",
  "beforeWorkVersion",
  "afterWorkVersion",
  "rootVersion",
  "governanceEpoch",
  "sourceManifestDigest",
  "policyDigest",
  "attemptNumber",
  "claimReceiptDigest",
  "normalizedEvidenceDigest",
  "technicalVariant",
  "targetMaximumWidth",
  "targetManifestDigest",
  "immutableObjectProofDigest",
  "targetSetDigest",
  "reconciliationOutcome",
  "failureClass",
  "failureDisposition",
  "failureCode",
  "staleReason",
  "commandDigest",
  "sourceEventDigest",
  "evidenceRetentionClass",
  "evidenceRetentionVersion",
  "evidenceRetentionPolicyDigest",
  "evidenceRetentionAuthorityEpoch",
  "evidencePurgeAfter",
  "occurredAt",
  "createdAt",
] as const satisfies readonly (keyof UploadGovernanceWorkAuditEventDocumentV1)[])

function exactGovernanceWorkAuditRecord(
  value: unknown
): Record<string, unknown> | null {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.getOwnPropertySymbols(value).length > 0
  ) {
    return null
  }
  const descriptors = Object.getOwnPropertyDescriptors(value)
  if (
    Object.keys(descriptors).sort().join("|") !==
      [...GOVERNANCE_WORK_AUDIT_KEYS].sort().join("|") ||
    Object.values(descriptors).some(
      (descriptor) =>
        !descriptor.enumerable ||
        !("value" in descriptor) ||
        descriptor.get !== undefined ||
        descriptor.set !== undefined
    )
  ) {
    return null
  }
  return value as Record<string, unknown>
}

function nullableDigest(value: unknown): boolean {
  return value === null || isSha256Digest(value)
}

function nullablePositiveInteger(value: unknown): boolean {
  return value === null || (auditInteger(value) && value >= 1)
}

function exactFailureTriple(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  const allNull =
    document.failureClass === null &&
    document.failureDisposition === null &&
    document.failureCode === null
  if (allNull) return true
  if (
    document.failureClass === null ||
    !UPLOAD_GOVERNANCE_FAILURE_CLASSES.includes(document.failureClass) ||
    document.failureDisposition === null ||
    !UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS.includes(
      document.failureDisposition
    ) ||
    document.failureCode === null ||
    !SAFE_TOKEN_PATTERN.test(document.failureCode)
  ) {
    return false
  }

  if (
    document.stage === null ||
    document.authorityMode === null ||
    !isServiceMediaStageFailureForPersistence(
      {
        failureClass: document.failureClass,
        failureDisposition: document.failureDisposition,
        failureCode: document.failureCode,
      },
      document.stage,
      document.authorityMode
    )
  ) {
    return false
  }

  if (document.failureCode === "LEASE_EXPIRED") {
    return (
      document.failureClass === "PROVIDER_TIMEOUT" &&
      document.failureDisposition === "RETRYABLE_TO_MAX_FIVE"
    )
  }
  if (document.failureCode === "LEASE_MARGIN_INSUFFICIENT") {
    return (
      document.failureClass === "DEPENDENCY_UNAVAILABLE" &&
      document.failureDisposition === "RETRYABLE_TO_MAX_FIVE"
    )
  }
  if (
    [
      "USER_REJECTED_CONTENT",
      "MALWARE_DETECTED",
      "IMAGE_POLICY_REJECTED",
      "CORRUPT_SOURCE",
    ].includes(document.failureClass)
  ) {
    return document.failureDisposition === "TERMINAL_REJECT"
  }
  if (document.failureClass === "INTEGRITY_MISMATCH") {
    return document.failureDisposition === "TERMINAL_SECURITY_FENCE"
  }
  if (
    [
      "PROVIDER_TIMEOUT",
      "MALFORMED_PROVIDER_RESPONSE",
      "DERIVATIVE_FAILURE",
    ].includes(document.failureClass)
  ) {
    return document.failureDisposition === "RETRYABLE_TO_MAX_FIVE"
  }
  return ["RETRYABLE_TO_MAX_FIVE", "IMMEDIATE_DEPENDENCY_BLOCK"].includes(
    document.failureDisposition
  )
}

function hasCoreAuthority(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return (
    document.stage !== null &&
    document.authorityMode !== null &&
    document.providerCode !== null &&
    classifyGovernanceWorkProviderCode(document.stage, document.providerCode) ===
      document.authorityMode &&
    document.rootVersion !== null &&
    document.governanceEpoch !== null &&
    document.sourceManifestDigest !== null &&
    document.policyDigest !== null
  )
}

function noStaleOrTargetFacts(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return (
    document.staleReason === null &&
    document.technicalVariant === null &&
    document.targetMaximumWidth === null &&
    document.targetManifestDigest === null &&
    document.immutableObjectProofDigest === null &&
    document.targetSetDigest === null &&
    document.reconciliationOutcome === null
  )
}

function noResultOrTargetFacts(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return (
    document.normalizedEvidenceDigest === null &&
    noStaleOrTargetFacts(document)
  )
}

function versionsAdvance(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return (
    document.beforeWorkVersion !== null &&
    document.afterWorkVersion === document.beforeWorkVersion + 1
  )
}

function hasAttemptClaim(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return document.attemptNumber !== null && document.claimReceiptDigest !== null
}

function hasNoAttemptClaim(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return document.attemptNumber === null && document.claimReceiptDigest === null
}

function hasPostDecisionRootPair(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return (
    hasCoreAuthority(document) &&
    document.rootVersion !== null &&
    document.rootVersion >= 2 &&
    document.governanceEpoch !== null &&
    document.governanceEpoch >= 1 &&
    document.normalizedEvidenceDigest !== null
  )
}

function hasUnchangedCurrentRootPair(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return hasCoreAuthority(document) && document.normalizedEvidenceDigest === null
}

function hasExactFailureDisposition(
  document: UploadGovernanceWorkAuditEventDocumentV1,
  ...allowed: readonly UploadGovernanceFailureDisposition[]
): boolean {
  return (
    document.failureClass !== null &&
    document.failureDisposition !== null &&
    document.failureCode !== null &&
    allowed.includes(document.failureDisposition)
  )
}

function isDecisionBearingFailure(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return (
    document.stage !== "DERIVATIVES" &&
    ![
      "LEASE_EXPIRED",
      "LEASE_MARGIN_INSUFFICIENT",
      "BLOCKING_HOLD_APPLIED",
    ].includes(
      String(document.failureCode)
    )
  )
}

function hasFailureRootPairSemantics(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return isDecisionBearingFailure(document)
    ? hasPostDecisionRootPair(document)
    : hasUnchangedCurrentRootPair(document)
}

function exactPolicyRejectionFailure(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  if (document.failureDisposition !== "TERMINAL_REJECT") return false
  if (document.stage === "MEDIA_INTEGRITY") {
    return ["CORRUPT_SOURCE", "IMAGE_POLICY_REJECTED"].includes(
      String(document.failureClass)
    )
  }
  if (document.stage === "IMAGE_SAFETY") {
    return document.failureClass === "IMAGE_POLICY_REJECTED"
  }
  if (document.stage === "CONTENT_MODERATION") {
    return document.failureClass === "USER_REJECTED_CONTENT"
  }
  if (document.stage === "DERIVATIVES") {
    return ["CORRUPT_SOURCE", "IMAGE_POLICY_REJECTED"].includes(
      String(document.failureClass)
    )
  }
  return false
}

function exactDerivativeSlot(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  return (
    (document.technicalVariant === "THUMBNAIL" &&
      document.targetMaximumWidth === 480) ||
    (document.technicalVariant === "PREVIEW" &&
      document.targetMaximumWidth === 960) ||
    (document.technicalVariant === "PRIMARY" &&
      document.targetMaximumWidth === 1600)
  )
}

function actionNullabilityIsValid(
  document: UploadGovernanceWorkAuditEventDocumentV1
): boolean {
  const action = document.actionCode
  if (action === "upload.governance_work.enqueued") {
    return (
      hasUnchangedCurrentRootPair(document) &&
      document.beforeStatus === null &&
      document.beforeWorkVersion === null &&
      document.afterStatus === "PENDING" &&
      document.afterWorkVersion === 1 &&
      hasNoAttemptClaim(document) &&
      document.failureClass === null &&
      noResultOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_work.claimed") {
    return (
      hasUnchangedCurrentRootPair(document) &&
      ["PENDING", "RETRY_WAIT"].includes(String(document.beforeStatus)) &&
      document.afterStatus === "LEASED" &&
      versionsAdvance(document) &&
      hasAttemptClaim(document) &&
      document.failureClass === null &&
      noResultOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_work.lease_reclaimed") {
    return (
      hasUnchangedCurrentRootPair(document) &&
      document.beforeStatus === "LEASED" &&
      ["RETRY_WAIT", "EXHAUSTED"].includes(String(document.afterStatus)) &&
      versionsAdvance(document) &&
      hasAttemptClaim(document) &&
      document.failureClass === "PROVIDER_TIMEOUT" &&
      document.failureDisposition === "RETRYABLE_TO_MAX_FIVE" &&
      document.failureCode === "LEASE_EXPIRED" &&
      noResultOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_work.retry_scheduled") {
    return (
      document.beforeStatus === "LEASED" &&
      ["RETRY_WAIT", "EXHAUSTED"].includes(String(document.afterStatus)) &&
      versionsAdvance(document) &&
      hasAttemptClaim(document) &&
      hasExactFailureDisposition(document, "RETRYABLE_TO_MAX_FIVE") &&
      hasFailureRootPairSemantics(document) &&
      noStaleOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_work.blocked") {
    const holdBlockWithoutClaim =
      document.failureCode === "BLOCKING_HOLD_APPLIED" &&
      ["PENDING", "RETRY_WAIT"].includes(String(document.beforeStatus)) &&
      hasNoAttemptClaim(document)
    return (
      ((document.beforeStatus === "LEASED" && hasAttemptClaim(document)) ||
        holdBlockWithoutClaim) &&
      document.afterStatus === "BLOCKED" &&
      versionsAdvance(document) &&
      hasExactFailureDisposition(document, "IMMEDIATE_DEPENDENCY_BLOCK") &&
      hasFailureRootPairSemantics(document) &&
      noStaleOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_work.policy_rejected") {
    return (
      (document.stage === "DERIVATIVES"
        ? hasUnchangedCurrentRootPair(document)
        : hasPostDecisionRootPair(document)) &&
      document.beforeStatus === "LEASED" &&
      document.afterStatus === "POLICY_REJECTED" &&
      versionsAdvance(document) &&
      hasAttemptClaim(document) &&
      exactPolicyRejectionFailure(document) &&
      noStaleOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_work.exhausted") {
    return (
      document.beforeStatus === "LEASED" &&
      document.afterStatus === "EXHAUSTED" &&
      versionsAdvance(document) &&
      hasAttemptClaim(document) &&
      hasExactFailureDisposition(
        document,
        "RETRYABLE_TO_MAX_FIVE",
        "TERMINAL_SECURITY_FENCE"
      ) &&
      hasFailureRootPairSemantics(document) &&
      noStaleOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_work.cancelled") {
    return (
      hasUnchangedCurrentRootPair(document) &&
      document.beforeStatus !== null &&
      !["SUCCEEDED", "POLICY_REJECTED", "EXHAUSTED", "CANCELLED"].includes(
        document.beforeStatus
      ) &&
      document.afterStatus === "CANCELLED" &&
      versionsAdvance(document) &&
      document.failureClass === "INTEGRITY_MISMATCH" &&
      document.failureDisposition === "TERMINAL_SECURITY_FENCE" &&
      document.failureCode !== null &&
      noStaleOrTargetFacts(document) &&
      (hasAttemptClaim(document) || hasNoAttemptClaim(document))
    )
  }
  if (action === "upload.governance_work.operator_revalidated") {
    return (
      hasUnchangedCurrentRootPair(document) &&
      document.beforeStatus === "BLOCKED" &&
      document.afterStatus === "RETRY_WAIT" &&
      versionsAdvance(document) &&
      hasNoAttemptClaim(document) &&
      document.failureClass === null &&
      noResultOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_work.succeeded") {
    return (
      document.stage !== "DERIVATIVES" &&
      hasPostDecisionRootPair(document) &&
      document.beforeStatus === "LEASED" &&
      document.afterStatus === "SUCCEEDED" &&
      versionsAdvance(document) &&
      hasAttemptClaim(document) &&
      document.failureClass === null &&
      noStaleOrTargetFacts(document)
    )
  }
  if (action === "upload.governance_result.stale_discarded") {
    if (document.staleReason === "WORK_NOT_FOUND") {
      return [
        document.stage,
        document.authorityMode,
        document.providerCode,
        document.beforeStatus,
        document.afterStatus,
        document.beforeWorkVersion,
        document.afterWorkVersion,
        document.rootVersion,
        document.governanceEpoch,
        document.sourceManifestDigest,
        document.policyDigest,
        document.attemptNumber,
        document.claimReceiptDigest,
        document.normalizedEvidenceDigest,
        document.failureClass,
        document.failureDisposition,
        document.failureCode,
        document.technicalVariant,
        document.targetMaximumWidth,
        document.targetManifestDigest,
        document.immutableObjectProofDigest,
        document.targetSetDigest,
        document.reconciliationOutcome,
      ].every((value) => value === null)
    }
    return (
      hasUnchangedCurrentRootPair(document) &&
      document.beforeStatus !== null &&
      document.beforeStatus === document.afterStatus &&
      document.beforeWorkVersion !== null &&
      document.beforeWorkVersion === document.afterWorkVersion &&
      document.staleReason !== null &&
      document.failureClass === null &&
      document.technicalVariant === null &&
      document.targetMaximumWidth === null &&
      document.targetManifestDigest === null &&
      document.immutableObjectProofDigest === null &&
      document.targetSetDigest === null &&
      document.reconciliationOutcome === null &&
      (document.attemptNumber === null) ===
        (document.claimReceiptDigest === null)
    )
  }
  if (action === "upload.derivative_target.staged") {
    return (
      hasUnchangedCurrentRootPair(document) &&
      document.stage === "DERIVATIVES" &&
      document.beforeStatus === "LEASED" &&
      document.afterStatus === "LEASED" &&
      versionsAdvance(document) &&
      hasAttemptClaim(document) &&
      document.failureClass === null &&
      document.staleReason === null &&
      exactDerivativeSlot(document) &&
      document.targetManifestDigest !== null &&
      document.immutableObjectProofDigest !== null &&
      document.targetSetDigest === null &&
      document.reconciliationOutcome !== null
    )
  }
  return (
    action === "upload.derivative_target_set.committed" &&
    hasUnchangedCurrentRootPair(document) &&
    document.stage === "DERIVATIVES" &&
    document.beforeStatus === "LEASED" &&
    document.afterStatus === "SUCCEEDED" &&
    versionsAdvance(document) &&
    hasAttemptClaim(document) &&
    document.failureClass === null &&
    document.staleReason === null &&
    document.technicalVariant === null &&
    document.targetMaximumWidth === null &&
    document.targetManifestDigest === null &&
    document.immutableObjectProofDigest === null &&
    document.targetSetDigest !== null &&
    document.reconciliationOutcome === null
  )
}

function governanceWorkAuditDigestFacts(
  document: Omit<UploadGovernanceWorkAuditEventDocumentV1, "sourceEventDigest">
): unknown {
  return {
    ...document,
    occurredAt: document.occurredAt.toISOString(),
    createdAt: document.createdAt.toISOString(),
  }
}

export function parseUploadGovernanceWorkAuditDocument(
  value: unknown
): UploadGovernanceWorkAuditEventDocumentV1 {
  const root = exactGovernanceWorkAuditRecord(value)
  const occurredAt = auditDate(root?.occurredAt)
  const createdAt = auditDate(root?.createdAt)
  if (
    !root ||
    root.schemaVersion !== 1 ||
    root.sourceSystem !== "jnbk_upload_governance_work_v1" ||
    root.targetType !== "upload_governance_work" ||
    root.targetId !== root.workId ||
    root.workId === root.uploadId ||
    root.actorType !== "system" ||
    root.actorId !== null ||
    root.resultCode !== "RECORDED" ||
    !UUID_V4_PATTERN.test(String(root._id)) ||
    !UUID_V4_PATTERN.test(String(root.workId)) ||
    !UUID_V4_PATTERN.test(String(root.uploadId)) ||
    !UUID_V4_PATTERN.test(String(root.ownerUserId)) ||
    !UPLOAD_GOVERNANCE_WORK_AUDIT_ACTIONS.includes(
      root.actionCode as UploadGovernanceWorkAuditAction
    ) ||
    !SAFE_TOKEN_PATTERN.test(String(root.requestId)) ||
    !SAFE_TOKEN_PATTERN.test(String(root.correlationId)) ||
    !(
      root.stage === null ||
      UPLOAD_GOVERNANCE_WORK_STAGES.includes(
        root.stage as UploadGovernanceWorkStage
      )
    ) ||
    !(
      root.authorityMode === null ||
      SERVICE_MEDIA_EXECUTION_AUTHORITY_MODES.includes(
        root.authorityMode as ServiceMediaExecutionAuthorityMode
      )
    ) ||
    !(root.providerCode === null || SAFE_TOKEN_PATTERN.test(String(root.providerCode))) ||
    !(
      root.beforeStatus === null ||
      UPLOAD_GOVERNANCE_WORK_STATUSES.includes(
        root.beforeStatus as UploadGovernanceWorkStatus
      )
    ) ||
    !(
      root.afterStatus === null ||
      UPLOAD_GOVERNANCE_WORK_STATUSES.includes(
        root.afterStatus as UploadGovernanceWorkStatus
      )
    ) ||
    !nullablePositiveInteger(root.beforeWorkVersion) ||
    !nullablePositiveInteger(root.afterWorkVersion) ||
    !nullablePositiveInteger(root.rootVersion) ||
    !(root.governanceEpoch === null || auditInteger(root.governanceEpoch)) ||
    !nullableDigest(root.sourceManifestDigest) ||
    !nullableDigest(root.policyDigest) ||
    !(
      root.attemptNumber === null ||
      (auditInteger(root.attemptNumber) &&
        root.attemptNumber >= 1 &&
        root.attemptNumber <= 5)
    ) ||
    !nullableDigest(root.claimReceiptDigest) ||
    !nullableDigest(root.normalizedEvidenceDigest) ||
    !(
      root.technicalVariant === null ||
      ["THUMBNAIL", "PREVIEW", "PRIMARY"].includes(
        String(root.technicalVariant)
      )
    ) ||
    !(
      root.targetMaximumWidth === null ||
      [480, 960, 1600].includes(Number(root.targetMaximumWidth))
    ) ||
    !nullableDigest(root.targetManifestDigest) ||
    !nullableDigest(root.immutableObjectProofDigest) ||
    !nullableDigest(root.targetSetDigest) ||
    !(
      root.reconciliationOutcome === null ||
      UPLOAD_GOVERNANCE_RECONCILIATION_OUTCOMES.includes(
        root.reconciliationOutcome as UploadGovernanceReconciliationOutcome
      )
    ) ||
    !(
      root.failureClass === null ||
      UPLOAD_GOVERNANCE_FAILURE_CLASSES.includes(
        root.failureClass as UploadGovernanceFailureClass
      )
    ) ||
    !(
      root.failureDisposition === null ||
      UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS.includes(
        root.failureDisposition as UploadGovernanceFailureDisposition
      )
    ) ||
    !(root.failureCode === null || SAFE_TOKEN_PATTERN.test(String(root.failureCode))) ||
    !(
      root.staleReason === null ||
      GOVERNANCE_WORK_STALE_REASONS.includes(
        root.staleReason as GovernanceWorkStaleDiscardReason
      )
    ) ||
    !isSha256Digest(root.commandDigest) ||
    !isSha256Digest(root.sourceEventDigest) ||
    !SAFE_TOKEN_PATTERN.test(String(root.evidenceRetentionClass)) ||
    !SAFE_TOKEN_PATTERN.test(String(root.evidenceRetentionVersion)) ||
    !isSha256Digest(root.evidenceRetentionPolicyDigest) ||
    !auditInteger(root.evidenceRetentionAuthorityEpoch) ||
    root.evidenceRetentionAuthorityEpoch < 1 ||
    root.evidencePurgeAfter !== null ||
    !occurredAt ||
    !createdAt ||
    occurredAt.getTime() !== createdAt.getTime()
  ) {
    throw new TypeError("Upload governance-work audit document is invalid")
  }
  const document = Object.freeze({
    ...(root as unknown as UploadGovernanceWorkAuditEventDocumentV1),
    occurredAt,
    createdAt,
  })
  if (
    !exactFailureTriple(document) ||
    !actionNullabilityIsValid(document)
  ) {
    throw new TypeError("Upload governance-work audit document is invalid")
  }
  const { sourceEventDigest: ignoredDigest, ...facts } = document
  void ignoredDigest
  if (
    digestUploadGovernanceWorkAuditEvent(
      governanceWorkAuditDigestFacts(facts)
    ) !== document.sourceEventDigest
  ) {
    throw new TypeError("Upload governance-work audit document digest is invalid")
  }
  return document
}

export function createUploadGovernanceWorkAuditDocument(
  input: UploadGovernanceWorkAuditEventInputV1
): UploadGovernanceWorkAuditEventDocumentV1 {
  if (!(input.occurredAt instanceof Date)) {
    throw new TypeError("Upload governance-work audit input is invalid")
  }
  const occurredAt = new Date(input.occurredAt.getTime())
  const unsigned = Object.freeze({
    _id: input.eventId,
    schemaVersion: 1 as const,
    sourceSystem: "jnbk_upload_governance_work_v1" as const,
    targetType: "upload_governance_work" as const,
    targetId: input.workId,
    workId: input.workId,
    uploadId: input.uploadId,
    ownerUserId: input.ownerUserId,
    actorType: "system" as const,
    actorId: null,
    actionCode: input.actionCode,
    resultCode: "RECORDED" as const,
    requestId: input.requestId,
    correlationId: input.correlationId,
    stage: input.stage,
    authorityMode: input.authorityMode,
    providerCode: input.providerCode,
    beforeStatus: input.beforeStatus,
    afterStatus: input.afterStatus,
    beforeWorkVersion: input.beforeWorkVersion,
    afterWorkVersion: input.afterWorkVersion,
    rootVersion: input.rootVersion,
    governanceEpoch: input.governanceEpoch,
    sourceManifestDigest: input.sourceManifestDigest,
    policyDigest: input.policyDigest,
    attemptNumber: input.attemptNumber,
    claimReceiptDigest: input.claimReceiptDigest,
    normalizedEvidenceDigest: input.normalizedEvidenceDigest,
    technicalVariant: input.technicalVariant,
    targetMaximumWidth: input.targetMaximumWidth,
    targetManifestDigest: input.targetManifestDigest,
    immutableObjectProofDigest: input.immutableObjectProofDigest,
    targetSetDigest: input.targetSetDigest,
    reconciliationOutcome: input.reconciliationOutcome,
    failureClass: input.failureClass,
    failureDisposition: input.failureDisposition,
    failureCode: input.failureCode,
    staleReason: input.staleReason,
    commandDigest: input.commandDigest,
    evidenceRetentionClass: input.evidenceRetentionClass,
    evidenceRetentionVersion: input.evidenceRetentionVersion,
    evidenceRetentionPolicyDigest: input.evidenceRetentionPolicyDigest,
    evidenceRetentionAuthorityEpoch: input.evidenceRetentionAuthorityEpoch,
    evidencePurgeAfter: null,
    occurredAt,
    createdAt: new Date(occurredAt.getTime()),
  })
  const document = Object.freeze({
    ...unsigned,
    sourceEventDigest: digestUploadGovernanceWorkAuditEvent(
      governanceWorkAuditDigestFacts(unsigned)
    ),
  })
  return parseUploadGovernanceWorkAuditDocument(document)
}
