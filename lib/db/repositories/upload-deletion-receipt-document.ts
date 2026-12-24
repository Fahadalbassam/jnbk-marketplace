import "server-only"

import {
  parseDate,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parsePositiveInteger,
  parseSafeInteger,
  readPersistenceRecord,
  PersistenceDocumentError,
} from "@/lib/db/repositories/service-persistence"
import {
  digestUploadDeletionReceipt,
  digestUploadNoSourceProof,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_CLEANUP_OUTCOMES,
  UPLOAD_DELETION_RECEIPT_SCHEMA_VERSION,
  UPLOAD_TARGET_ROLES,
  UPLOAD_TARGET_VARIANTS,
  type UploadCleanupOutcome,
  type UploadDeletionObjectOutcome,
  type UploadDeletionReceipt,
  type UploadTargetRole,
} from "@/lib/uploads/contracts"

const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u

export type UploadDeletionReceiptDocument = Readonly<{
  _id: string
  schemaVersion: 2
  uploadId: string
  deletionOperationId: string
  receiptDigest: string
  rootVersion: number
  sourceManifestDigest: string | null
  noSourceProofDigest: string | null
  targetSetDigest: string
  targetCount: number
  objectOutcomes: readonly UploadDeletionObjectOutcome[]
  cacheCleanup: UploadDeletionReceipt["cacheCleanup"]
  deliveryReferenceCleanup: UploadDeletionReceipt["deliveryReferenceCleanup"]
  referenceEpoch: number
  activeReferenceCount: 0
  activeReferenceSetDigest: string
  holdEpoch: number
  activeHoldCount: 0
  activeHoldSetDigest: string
  governanceEpoch: number
  retentionClass: string
  retentionPolicyVersion: string
  retentionPolicyDigest: string
  cleanupAdapterId: string
  cleanupAdapterVersion: string
  completionEvidenceDigest: string
  completedAt: Date
  idempotencyKeyDigest: string
  commandDigest: string
  resultRootVersion: number
}>

export const UPLOAD_DELETION_RECEIPT_PROJECTION = Object.freeze({
  _id: 1,
  schemaVersion: 1,
  uploadId: 1,
  deletionOperationId: 1,
  receiptDigest: 1,
  rootVersion: 1,
  sourceManifestDigest: 1,
  noSourceProofDigest: 1,
  targetSetDigest: 1,
  targetCount: 1,
  objectOutcomes: 1,
  cacheCleanup: 1,
  deliveryReferenceCleanup: 1,
  referenceEpoch: 1,
  activeReferenceCount: 1,
  activeReferenceSetDigest: 1,
  holdEpoch: 1,
  activeHoldCount: 1,
  activeHoldSetDigest: 1,
  governanceEpoch: 1,
  retentionClass: 1,
  retentionPolicyVersion: 1,
  retentionPolicyDigest: 1,
  cleanupAdapterId: 1,
  cleanupAdapterVersion: 1,
  completionEvidenceDigest: 1,
  completedAt: 1,
  idempotencyKeyDigest: 1,
  commandDigest: 1,
  resultRootVersion: 1,
} as const satisfies Record<keyof UploadDeletionReceiptDocument, 1>)

function token(value: unknown, label: string): string {
  if (typeof value !== "string" || !SAFE_TOKEN_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function cleanup(
  value: unknown,
  label: string
): UploadDeletionReceipt["cacheCleanup"] {
  const root = readPersistenceRecord(
    value,
    ["outcome", "evidenceDigest"],
    [],
    label
  )
  if (
    !UPLOAD_CLEANUP_OUTCOMES.includes(root.outcome as UploadCleanupOutcome)
  ) {
    throw new PersistenceDocumentError(label)
  }
  return Object.freeze({
    outcome: root.outcome as UploadCleanupOutcome,
    evidenceDigest: parseLowercaseSha256Digest(
      root.evidenceDigest,
      `${label}.evidence`
    ),
  })
}

function objectOutcome(value: unknown): UploadDeletionObjectOutcome {
  const root = readPersistenceRecord(
    value,
    ["manifestDigest", "role", "variant", "outcome", "evidenceDigest"],
    [],
    "Upload deletion object outcome"
  )
  if (
    !(
      root.role === "SOURCE" ||
      UPLOAD_TARGET_ROLES.includes(
        root.role as UploadTargetRole
      )
    ) ||
    !(
      root.variant === null ||
      UPLOAD_TARGET_VARIANTS.includes(
        root.variant as NonNullable<UploadDeletionObjectOutcome["variant"]>
      )
    ) ||
    !["DELETED", "VERIFIED_ABSENT"].includes(root.outcome as string) ||
    (root.role === "SOURCE") !== (root.variant === null)
  ) {
    throw new PersistenceDocumentError("Upload deletion object outcome")
  }
  return Object.freeze({
    manifestDigest: parseLowercaseSha256Digest(
      root.manifestDigest,
      "Upload deletion object manifest"
    ),
    role: root.role as UploadDeletionObjectOutcome["role"],
    variant: root.variant as UploadDeletionObjectOutcome["variant"],
    outcome: root.outcome as UploadDeletionObjectOutcome["outcome"],
    evidenceDigest: parseLowercaseSha256Digest(
      root.evidenceDigest,
      "Upload deletion object evidence"
    ),
  })
}

function outcomeKey(value: UploadDeletionObjectOutcome): string {
  return value.role === "SOURCE"
    ? "0:SOURCE"
    : `1:${value.role}:${value.variant}`
}

export function mapUploadDeletionReceiptDocumentToRecord(
  value: unknown
): UploadDeletionReceipt {
  const root = readPersistenceRecord(
    value,
    Object.keys(UPLOAD_DELETION_RECEIPT_PROJECTION),
    [],
    "Upload deletion receipt document"
  )
  if (root.schemaVersion !== UPLOAD_DELETION_RECEIPT_SCHEMA_VERSION) {
    throw new PersistenceDocumentError("Upload deletion receipt schema")
  }
  if (!Array.isArray(root.objectOutcomes) || root.objectOutcomes.length > 17) {
    throw new PersistenceDocumentError("Upload deletion outcomes")
  }
  const objectOutcomes = Object.freeze(root.objectOutcomes.map(objectOutcome))
  const keys = objectOutcomes.map(outcomeKey)
  if (
    new Set(keys).size !== keys.length ||
    keys.some((key, index) => index > 0 && keys[index - 1]! > key)
  ) {
    throw new PersistenceDocumentError("Upload deletion outcome set")
  }
  const sourceManifestDigest =
    root.sourceManifestDigest === null
      ? null
      : parseLowercaseSha256Digest(
          root.sourceManifestDigest,
          "Upload deletion source"
        )
  const noSourceProofDigest =
    root.noSourceProofDigest === null
      ? null
      : parseLowercaseSha256Digest(
          root.noSourceProofDigest,
          "Upload deletion no-source proof"
        )
  const targetCount = parseSafeInteger(
    root.targetCount,
    "Upload deletion target count"
  )
  const cacheCleanup = cleanup(root.cacheCleanup, "Upload cache cleanup")
  const deliveryReferenceCleanup = cleanup(
    root.deliveryReferenceCleanup,
    "Upload delivery-reference cleanup"
  )
  if (root.activeReferenceCount !== 0 || root.activeHoldCount !== 0) {
    throw new PersistenceDocumentError("Upload receipt active authority")
  }
  const receipt: UploadDeletionReceipt = Object.freeze({
    receiptId: parseLowercaseUuid(root._id, "Upload receipt id"),
    receiptDigest: parseLowercaseSha256Digest(
      root.receiptDigest,
      "Upload receipt digest"
    ),
    uploadId: parseLowercaseUuid(root.uploadId, "Upload receipt upload"),
    deletionOperationId: parseLowercaseUuid(
      root.deletionOperationId,
      "Upload deletion operation"
    ),
    rootVersion: parsePositiveInteger(
      root.rootVersion,
      "Upload receipt root version"
    ),
    sourceManifestDigest,
    noSourceProofDigest,
    targetSetDigest: parseLowercaseSha256Digest(
      root.targetSetDigest,
      "Upload receipt target set"
    ),
    targetCount,
    objectOutcomes,
    cacheCleanup,
    deliveryReferenceCleanup,
    referenceEpoch: parseSafeInteger(
      root.referenceEpoch,
      "Upload receipt reference epoch"
    ),
    activeReferenceCount: 0,
    activeReferenceSetDigest: parseLowercaseSha256Digest(
      root.activeReferenceSetDigest,
      "Upload receipt reference set"
    ),
    holdEpoch: parseSafeInteger(root.holdEpoch, "Upload receipt hold epoch"),
    activeHoldCount: 0,
    activeHoldSetDigest: parseLowercaseSha256Digest(
      root.activeHoldSetDigest,
      "Upload receipt hold set"
    ),
    governanceEpoch: parseSafeInteger(
      root.governanceEpoch,
      "Upload receipt governance epoch"
    ),
    retentionClass: token(root.retentionClass, "Upload receipt retention class"),
    retentionPolicyVersion: token(
      root.retentionPolicyVersion,
      "Upload receipt retention version"
    ),
    retentionPolicyDigest: parseLowercaseSha256Digest(
      root.retentionPolicyDigest,
      "Upload receipt retention digest"
    ),
    cleanupAdapterId: token(root.cleanupAdapterId, "Upload cleanup adapter"),
    cleanupAdapterVersion: token(
      root.cleanupAdapterVersion,
      "Upload cleanup adapter version"
    ),
    completionEvidenceDigest: parseLowercaseSha256Digest(
      root.completionEvidenceDigest,
      "Upload completion evidence"
    ),
    completedAt: parseDate(root.completedAt, "Upload receipt completedAt"),
    idempotencyKeyDigest: parseLowercaseSha256Digest(
      root.idempotencyKeyDigest,
      "Upload receipt idempotency"
    ),
    commandDigest: parseLowercaseSha256Digest(
      root.commandDigest,
      "Upload receipt command"
    ),
    resultRootVersion: parsePositiveInteger(
      root.resultRootVersion,
      "Upload receipt result version"
    ),
  })
  const sourceOutcomes = objectOutcomes.filter(
    (outcome) => outcome.role === "SOURCE"
  )
  if (
    (sourceManifestDigest === null) !== (noSourceProofDigest !== null) ||
    sourceOutcomes.length !== (sourceManifestDigest === null ? 0 : 1) ||
    (sourceOutcomes[0]?.manifestDigest ?? null) !== sourceManifestDigest ||
    objectOutcomes.length !== targetCount + sourceOutcomes.length ||
    receipt.resultRootVersion !== receipt.rootVersion + 1 ||
    (sourceManifestDigest === null &&
      (targetCount !== 0 ||
        cacheCleanup.outcome !== "NOT_APPLICABLE_BY_LIVE_ROOT" ||
        deliveryReferenceCleanup.outcome !==
          "NOT_APPLICABLE_BY_LIVE_ROOT"))
  ) {
    throw new PersistenceDocumentError("Upload receipt lineage")
  }
  if (
    noSourceProofDigest !== null &&
    noSourceProofDigest !==
      digestUploadNoSourceProof({
        uploadId: receipt.uploadId,
        rootVersion: receipt.rootVersion,
        targetSetDigest: receipt.targetSetDigest,
        targetCount: receipt.targetCount,
      })
  ) {
    throw new PersistenceDocumentError("Upload receipt no-source proof")
  }
  const { receiptDigest, ...facts } = receipt
  if (receiptDigest !== digestUploadDeletionReceipt(facts)) {
    throw new PersistenceDocumentError("Upload receipt digest")
  }
  return receipt
}

export function mapUploadDeletionReceiptToDocument(
  receipt: UploadDeletionReceipt
): UploadDeletionReceiptDocument {
  const { receiptId, ...fields } = receipt
  const document: UploadDeletionReceiptDocument = {
    _id: receiptId,
    schemaVersion: UPLOAD_DELETION_RECEIPT_SCHEMA_VERSION,
    ...fields,
  }
  mapUploadDeletionReceiptDocumentToRecord(document)
  return Object.freeze(document)
}
