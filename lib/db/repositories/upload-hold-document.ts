import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  parseDate,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parseNullableDate,
  parsePositiveInteger,
  readPersistenceRecord,
  PersistenceDocumentError,
} from "@/lib/db/repositories/service-persistence"
import {
  UPLOAD_HOLD_SCHEMA_VERSION,
  UPLOAD_HOLD_TYPES,
  type UploadCommandEvidence,
  type UploadHoldRecord,
} from "@/lib/uploads/contracts"

const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const HOLD_STATES = ["ACTIVE", "CLEARED"] as const
const HOLD_SOURCE_TYPES = ["SYSTEM", "ADMIN", "CASE"] as const

export type UploadHoldDocument = Readonly<{
  _id: string
  schemaVersion: 1
  uploadId: string
  ownerUserId: InternalUserId
  holdType: UploadHoldRecord["holdType"]
  reasonCode: string
  sourceType: UploadHoldRecord["sourceType"]
  sourceIdentity: string
  blocksDelivery: boolean
  blocksDeletion: true
  state: UploadHoldRecord["state"]
  version: number
  appliedAt: Date
  clearedAt: Date | null
  applyCommand: UploadCommandEvidence
  clearCommand: UploadCommandEvidence | null
}>

export const UPLOAD_HOLD_PROJECTION = Object.freeze({
  _id: 1,
  schemaVersion: 1,
  uploadId: 1,
  ownerUserId: 1,
  holdType: 1,
  reasonCode: 1,
  sourceType: 1,
  sourceIdentity: 1,
  blocksDelivery: 1,
  blocksDeletion: 1,
  state: 1,
  version: 1,
  appliedAt: 1,
  clearedAt: 1,
  applyCommand: 1,
  clearCommand: 1,
} as const satisfies Record<keyof UploadHoldDocument, 1>)

function token(value: unknown, label: string): string {
  if (typeof value !== "string" || !SAFE_TOKEN_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function command(value: unknown, label: string): UploadCommandEvidence {
  const root = readPersistenceRecord(
    value,
    [
      "idempotencyKeyDigest",
      "commandDigest",
      "resultVersion",
      "resultingRootVersion",
      "resultingEpoch",
    ],
    [],
    label
  )
  return Object.freeze({
    idempotencyKeyDigest: parseLowercaseSha256Digest(
      root.idempotencyKeyDigest,
      `${label}.idempotency`
    ),
    commandDigest: parseLowercaseSha256Digest(
      root.commandDigest,
      `${label}.digest`
    ),
    resultVersion: parsePositiveInteger(
      root.resultVersion,
      `${label}.resultVersion`
    ),
    resultingRootVersion: parsePositiveInteger(
      root.resultingRootVersion,
      `${label}.rootVersion`
    ),
    resultingEpoch: parsePositiveInteger(
      root.resultingEpoch,
      `${label}.epoch`
    ),
  })
}

export function mapUploadHoldDocumentToRecord(value: unknown): UploadHoldRecord {
  const root = readPersistenceRecord(
    value,
    Object.keys(UPLOAD_HOLD_PROJECTION),
    [],
    "Upload hold document"
  )
  if (
    root.schemaVersion !== UPLOAD_HOLD_SCHEMA_VERSION ||
    !UPLOAD_HOLD_TYPES.includes(root.holdType as UploadHoldRecord["holdType"]) ||
    !HOLD_SOURCE_TYPES.includes(root.sourceType as UploadHoldRecord["sourceType"]) ||
    !HOLD_STATES.includes(root.state as UploadHoldRecord["state"]) ||
    typeof root.blocksDelivery !== "boolean" ||
    root.blocksDeletion !== true
  ) {
    throw new PersistenceDocumentError("Upload hold classification")
  }
  const clearedAt = parseNullableDate(root.clearedAt, "Upload hold clearedAt")
  const clearCommand =
    root.clearCommand === null
      ? null
      : command(root.clearCommand, "Upload hold clear command")
  if (
    (root.state === "CLEARED") !== (clearedAt !== null) ||
    (root.state === "CLEARED") !== (clearCommand !== null)
  ) {
    throw new PersistenceDocumentError("Upload hold state")
  }
  const record: UploadHoldRecord = Object.freeze({
    holdId: parseLowercaseUuid(root._id, "Upload hold id"),
    uploadId: parseLowercaseUuid(root.uploadId, "Upload hold upload"),
    ownerUserId: parseLowercaseUuid(
      root.ownerUserId,
      "Upload hold owner"
    ) as InternalUserId,
    holdType: root.holdType as UploadHoldRecord["holdType"],
    reasonCode: token(root.reasonCode, "Upload hold reason"),
    sourceType: root.sourceType as UploadHoldRecord["sourceType"],
    sourceIdentity: token(root.sourceIdentity, "Upload hold source"),
    blocksDelivery: root.blocksDelivery,
    blocksDeletion: true,
    state: root.state as UploadHoldRecord["state"],
    version: parsePositiveInteger(root.version, "Upload hold version"),
    appliedAt: parseDate(root.appliedAt, "Upload hold appliedAt"),
    clearedAt,
    applyCommand: command(root.applyCommand, "Upload hold apply command"),
    clearCommand,
  })
  if (
    (record.state === "ACTIVE" &&
      record.version !== record.applyCommand.resultVersion) ||
    (record.state === "CLEARED" &&
      record.version !== record.clearCommand!.resultVersion)
  ) {
    throw new PersistenceDocumentError("Upload hold version")
  }
  return record
}

export function mapUploadHoldToDocument(
  record: UploadHoldRecord
): UploadHoldDocument {
  const document: UploadHoldDocument = {
    _id: record.holdId,
    schemaVersion: UPLOAD_HOLD_SCHEMA_VERSION,
    uploadId: record.uploadId,
    ownerUserId: record.ownerUserId,
    holdType: record.holdType,
    reasonCode: record.reasonCode,
    sourceType: record.sourceType,
    sourceIdentity: record.sourceIdentity,
    blocksDelivery: record.blocksDelivery,
    blocksDeletion: true,
    state: record.state,
    version: record.version,
    appliedAt: record.appliedAt,
    clearedAt: record.clearedAt,
    applyCommand: record.applyCommand,
    clearCommand: record.clearCommand,
  }
  mapUploadHoldDocumentToRecord(document)
  return Object.freeze(document)
}
