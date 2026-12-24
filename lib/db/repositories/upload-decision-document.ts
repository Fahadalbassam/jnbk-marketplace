import "server-only"

import {
  parseDate,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parseNullableUuid,
  parsePositiveInteger,
  readPersistenceRecord,
  PersistenceDocumentError,
} from "@/lib/db/repositories/service-persistence"
import {
  UPLOAD_DECISION_RESULTS,
  UPLOAD_DECISION_SCHEMA_VERSION,
  UPLOAD_DECISION_SOURCES,
  UPLOAD_DECISION_TYPES,
  type UploadDecision,
} from "@/lib/uploads/contracts"
import { validateUploadDecision } from "@/lib/uploads/governance"

const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u

export type UploadDecisionDocument = Readonly<{
  _id: string
  schemaVersion: 5
  uploadId: string
  sourceManifestDigest: string
  decisionType: UploadDecision["decisionType"]
  decisionSource: UploadDecision["decisionSource"]
  result: UploadDecision["result"]
  publicReasonCode: string
  internalReasonCode: string
  providerCode: string
  providerEventDigest: string | null
  policyId: string
  policyVersion: string
  scanAttemptId: string | null
  scanLeaseId: string | null
  requestId: string
  correlationId: string
  evidenceRef: string | null
  normalizedEvidence: UploadDecision["normalizedEvidence"]
  normalizedEvidenceDigest: string | null
  idempotencyKeyDigest: string
  commandDigest: string
  expectedUploadVersion: number
  acceptedOrder: number
  acceptedUploadVersion: number
  governanceEpoch: number
  createdAt: Date
}>

export type UploadDecisionOwnerProjection = Readonly<{
  _id: string
  uploadId: string
  decisionType: UploadDecision["decisionType"]
  result: UploadDecision["result"]
  publicReasonCode: string
  createdAt: Date
}>

export const UPLOAD_DECISION_PROJECTION = Object.freeze({
  _id: 1, schemaVersion: 1, uploadId: 1, sourceManifestDigest: 1,
  decisionType: 1, decisionSource: 1, result: 1, publicReasonCode: 1,
  internalReasonCode: 1, providerCode: 1, providerEventDigest: 1, policyId: 1,
  policyVersion: 1, scanAttemptId: 1, scanLeaseId: 1, requestId: 1,
  correlationId: 1, evidenceRef: 1, normalizedEvidence: 1,
  normalizedEvidenceDigest: 1, idempotencyKeyDigest: 1, commandDigest: 1,
  expectedUploadVersion: 1, acceptedOrder: 1, acceptedUploadVersion: 1,
  governanceEpoch: 1, createdAt: 1,
} as const satisfies Record<keyof UploadDecisionDocument, 1>)

export const UPLOAD_DECISION_OWNER_PROJECTION = Object.freeze({
  _id: 1,
  uploadId: 1,
  decisionType: 1,
  result: 1,
  publicReasonCode: 1,
  createdAt: 1,
} as const satisfies Record<keyof UploadDecisionOwnerProjection, 1>)

function token(value: unknown, label: string): string {
  if (typeof value !== "string" || !SAFE_TOKEN_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

export function mapUploadDecisionToDocument(
  decision: UploadDecision
): UploadDecisionDocument {
  if (!validateUploadDecision(decision)) {
    throw new PersistenceDocumentError("Upload decision")
  }
  return Object.freeze({
    _id: decision.decisionId,
    schemaVersion: UPLOAD_DECISION_SCHEMA_VERSION,
    uploadId: decision.uploadId,
    sourceManifestDigest: decision.sourceManifestDigest,
    decisionType: decision.decisionType,
    decisionSource: decision.decisionSource,
    result: decision.result,
    publicReasonCode: decision.publicReasonCode,
    internalReasonCode: decision.internalReasonCode,
    providerCode: decision.providerCode,
    providerEventDigest: decision.providerEventDigest,
    policyId: decision.policyId,
    policyVersion: decision.policyVersion,
    scanAttemptId: decision.scanAttemptId,
    scanLeaseId: decision.scanLeaseId,
    requestId: decision.requestId,
    correlationId: decision.correlationId,
    evidenceRef: decision.evidenceRef,
    normalizedEvidence: decision.normalizedEvidence,
    normalizedEvidenceDigest: decision.normalizedEvidenceDigest,
    idempotencyKeyDigest: decision.idempotencyKeyDigest,
    commandDigest: decision.commandDigest,
    expectedUploadVersion: decision.expectedUploadVersion,
    acceptedOrder: decision.acceptedOrder,
    acceptedUploadVersion: decision.acceptedUploadVersion,
    governanceEpoch: decision.governanceEpoch,
    createdAt: new Date(decision.createdAt.getTime()),
  })
}

export function mapUploadDecisionDocumentToRecord(value: unknown): UploadDecision {
  const root = readPersistenceRecord(
    value,
    Object.keys(UPLOAD_DECISION_PROJECTION),
    [],
    "Upload decision document"
  )
  if (
    root.schemaVersion !== UPLOAD_DECISION_SCHEMA_VERSION ||
    !UPLOAD_DECISION_TYPES.includes(root.decisionType as UploadDecision["decisionType"]) ||
    !UPLOAD_DECISION_SOURCES.includes(root.decisionSource as UploadDecision["decisionSource"]) ||
    !UPLOAD_DECISION_RESULTS.includes(root.result as UploadDecision["result"])
  ) throw new PersistenceDocumentError("Upload decision classification")
  const decision: UploadDecision = Object.freeze({
    decisionId: parseLowercaseUuid(root._id, "Upload decision id"),
    uploadId: parseLowercaseUuid(root.uploadId, "Upload decision upload"),
    sourceManifestDigest: parseLowercaseSha256Digest(root.sourceManifestDigest, "Upload decision source"),
    decisionType: root.decisionType as UploadDecision["decisionType"],
    decisionSource: root.decisionSource as UploadDecision["decisionSource"],
    result: root.result as UploadDecision["result"],
    publicReasonCode: token(root.publicReasonCode, "Upload decision public reason"),
    internalReasonCode: token(root.internalReasonCode, "Upload decision internal reason"),
    providerCode: token(root.providerCode, "Upload decision provider"),
    providerEventDigest: root.providerEventDigest === null ? null : parseLowercaseSha256Digest(root.providerEventDigest, "Upload provider event"),
    policyId: token(root.policyId, "Upload decision policy"),
    policyVersion: token(root.policyVersion, "Upload decision policy version"),
    scanAttemptId: parseNullableUuid(root.scanAttemptId, "Upload decision attempt"),
    scanLeaseId: parseNullableUuid(root.scanLeaseId, "Upload decision lease"),
    requestId: token(root.requestId, "Upload decision request"),
    correlationId: token(root.correlationId, "Upload decision correlation"),
    evidenceRef: root.evidenceRef === null ? null : token(root.evidenceRef, "Upload decision evidence"),
    normalizedEvidence:
      root.normalizedEvidence === null
        ? null
        : root.normalizedEvidence === undefined
          ? (() => { throw new PersistenceDocumentError("Upload decision normalized evidence") })()
          : (root.normalizedEvidence as UploadDecision["normalizedEvidence"]),
    normalizedEvidenceDigest:
      root.normalizedEvidenceDigest === null
        ? null
        : root.normalizedEvidenceDigest === undefined
          ? (() => { throw new PersistenceDocumentError("Upload decision normalized evidence digest") })()
        : parseLowercaseSha256Digest(
            root.normalizedEvidenceDigest,
            "Upload decision normalized evidence digest"
          ),
    idempotencyKeyDigest: parseLowercaseSha256Digest(root.idempotencyKeyDigest, "Upload decision idempotency"),
    commandDigest: parseLowercaseSha256Digest(root.commandDigest, "Upload decision command"),
    expectedUploadVersion: parsePositiveInteger(root.expectedUploadVersion, "Upload decision expected version"),
    acceptedOrder: parsePositiveInteger(root.acceptedOrder, "Upload decision order"),
    acceptedUploadVersion: parsePositiveInteger(root.acceptedUploadVersion, "Upload decision result version"),
    governanceEpoch: parsePositiveInteger(root.governanceEpoch, "Upload decision governance epoch"),
    createdAt: parseDate(root.createdAt, "Upload decision createdAt"),
  })
  if (!validateUploadDecision(decision)) throw new PersistenceDocumentError("Upload decision invariant")
  return decision
}

export function mapUploadDecisionDocumentToOwnerProjection(
  value: unknown
): UploadDecisionOwnerProjection {
  const root = readPersistenceRecord(
    value,
    Object.keys(UPLOAD_DECISION_OWNER_PROJECTION),
    [],
    "Upload decision owner projection"
  )
  if (
    !UPLOAD_DECISION_TYPES.includes(root.decisionType as UploadDecision["decisionType"]) ||
    !UPLOAD_DECISION_RESULTS.includes(root.result as UploadDecision["result"])
  ) throw new PersistenceDocumentError("Upload decision owner classification")
  return Object.freeze({
    _id: parseLowercaseUuid(root._id, "Upload decision owner id"),
    uploadId: parseLowercaseUuid(root.uploadId, "Upload decision owner upload"),
    decisionType: root.decisionType as UploadDecision["decisionType"],
    result: root.result as UploadDecision["result"],
    publicReasonCode: token(root.publicReasonCode, "Upload decision owner reason"),
    createdAt: parseDate(root.createdAt, "Upload decision owner createdAt"),
  })
}
