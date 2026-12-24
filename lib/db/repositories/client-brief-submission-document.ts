import "server-only"

import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import type { ResolvedReleaseRef } from "@/lib/domain/services/gigs/types"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  parseClientBriefAnswers,
  parseClientBriefSchemaSnapshot,
  type ClientBriefAnswer,
  type ClientBriefSchemaSnapshot,
} from "@/lib/db/repositories/client-brief-document"
import {
  parseDate,
  parseInternalOwnerId,
  parseLowercaseUuid,
  parseNullableUuid,
  parsePositiveInteger,
  parseSchemaVersion,
  parseServiceRetentionEnvelope,
  parseSha256,
  PersistenceDocumentError,
  readPersistenceRecord,
  SERVICE_PERSISTENCE_SCHEMA_VERSION,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"
import { normalizeReleaseReference } from "@/lib/domain/services/gigs/snapshot-authorities"

export type ClientBriefSubmissionRecord = Readonly<{
  submissionId: string
  briefId: string
  revision: number
  sourceHeadVersion: number
  buyerUserId: InternalUserId
  serviceId: string
  publicationId: string
  publicationRevision: number
  publicationSnapshotHash: `sha256:${string}`
  externalWorkspaceId: string | null
  taxonomyRelease: ResolvedReleaseRef
  briefSchemaRelease: ResolvedReleaseRef
  briefSchemaSnapshot: ClientBriefSchemaSnapshot
  briefSchemaSnapshotHash: `sha256:${string}`
  answers: readonly ClientBriefAnswer[]
  submissionSnapshotHash: `sha256:${string}`
  submittedAt: Date
  createdAt: Date
  retention: ServiceRetentionEnvelope
}>

export type ClientBriefSubmissionDocument = Readonly<{
  _id: string
  schemaVersion: 1
  briefId: string
  revision: number
  sourceHeadVersion: number
  buyerUserId: InternalUserId
  serviceId: string
  publicationId: string
  publicationRevision: number
  publicationSnapshotHash: `sha256:${string}`
  externalWorkspaceId: string | null
  taxonomyRelease: ResolvedReleaseRef
  briefSchemaRelease: ResolvedReleaseRef
  briefSchemaSnapshot: ClientBriefSchemaSnapshot
  briefSchemaSnapshotHash: `sha256:${string}`
  answers: readonly ClientBriefAnswer[]
  submissionSnapshotHash: `sha256:${string}`
  submittedAt: Date
  createdAt: Date
  deletionState: string
  deletedAt: Date | null
  retentionClass: string
  retentionPolicyVersion: string
  legalHold: ServiceRetentionEnvelope["legalHold"]
  purgeAfter: Date | null
}>

export const CLIENT_BRIEF_SUBMISSION_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  briefId: 1,
  revision: 1,
  sourceHeadVersion: 1,
  buyerUserId: 1,
  serviceId: 1,
  publicationId: 1,
  publicationRevision: 1,
  publicationSnapshotHash: 1,
  externalWorkspaceId: 1,
  taxonomyRelease: 1,
  briefSchemaRelease: 1,
  briefSchemaSnapshot: 1,
  briefSchemaSnapshotHash: 1,
  answers: 1,
  submissionSnapshotHash: 1,
  submittedAt: 1,
  createdAt: 1,
  deletionState: 1,
  deletedAt: 1,
  retentionClass: 1,
  retentionPolicyVersion: 1,
  legalHold: 1,
  purgeAfter: 1,
} as const satisfies Record<keyof ClientBriefSubmissionDocument, 1>

function parseRelease(
  value: unknown,
  kind: "service-taxonomy" | "service-brief-schema",
  label: string
): ResolvedReleaseRef {
  try {
    return normalizeReleaseReference(value, kind, label)
  } catch {
    throw new PersistenceDocumentError(label)
  }
}

export function calculateClientBriefSubmissionHash(
  input: Omit<
    ClientBriefSubmissionRecord,
    "submissionSnapshotHash" | "retention" | "createdAt"
  >
): `sha256:${string}` {
  return hashCanonicalJson({
    submissionId: input.submissionId,
    briefId: input.briefId,
    revision: input.revision,
    sourceHeadVersion: input.sourceHeadVersion,
    buyerUserId: input.buyerUserId,
    serviceId: input.serviceId,
    publicationId: input.publicationId,
    publicationRevision: input.publicationRevision,
    publicationSnapshotHash: input.publicationSnapshotHash,
    externalWorkspaceId: input.externalWorkspaceId,
    taxonomyRelease: input.taxonomyRelease,
    briefSchemaRelease: input.briefSchemaRelease,
    briefSchemaSnapshot: input.briefSchemaSnapshot,
    briefSchemaSnapshotHash: input.briefSchemaSnapshotHash,
    answers: input.answers,
    submittedAt: input.submittedAt.toISOString(),
  })
}

function parseDocument(value: unknown): {
  document: ClientBriefSubmissionDocument
  record: ClientBriefSubmissionRecord
} {
  const root = readPersistenceRecord(
    value,
    [
      "_id",
      "schemaVersion",
      "briefId",
      "revision",
      "sourceHeadVersion",
      "buyerUserId",
      "serviceId",
      "publicationId",
      "publicationRevision",
      "publicationSnapshotHash",
      "externalWorkspaceId",
      "taxonomyRelease",
      "briefSchemaRelease",
      "briefSchemaSnapshot",
      "briefSchemaSnapshotHash",
      "answers",
      "submissionSnapshotHash",
      "submittedAt",
      "createdAt",
      "deletionState",
      "deletedAt",
      "retentionClass",
      "retentionPolicyVersion",
      "legalHold",
      "purgeAfter",
    ],
    [],
    "Client Brief submission document"
  )
  parseSchemaVersion(
    root.schemaVersion,
    "Client Brief submission schemaVersion"
  )
  const briefSchemaSnapshot = parseClientBriefSchemaSnapshot(
    root.briefSchemaSnapshot,
    "Client Brief submission schema snapshot"
  )
  const briefSchemaSnapshotHash = parseSha256(
    root.briefSchemaSnapshotHash,
    "Client Brief submission schema hash"
  )
  if (hashCanonicalJson(briefSchemaSnapshot) !== briefSchemaSnapshotHash) {
    throw new PersistenceDocumentError("Client Brief submission schema hash")
  }
  const submittedAt = parseDate(
    root.submittedAt,
    "Client Brief submission submittedAt"
  )
  const createdAt = parseDate(
    root.createdAt,
    "Client Brief submission createdAt"
  )
  if (createdAt.getTime() !== submittedAt.getTime()) {
    throw new PersistenceDocumentError("Client Brief submission timestamps")
  }
  const retention = parseServiceRetentionEnvelope(
    {
      deletionState: root.deletionState,
      deletedAt: root.deletedAt,
      retentionClass: root.retentionClass,
      retentionPolicyVersion: root.retentionPolicyVersion,
      legalHold: root.legalHold,
      purgeAfter: root.purgeAfter,
    },
    "Client Brief submission retention"
  )
  const withoutHash = {
    submissionId: parseLowercaseUuid(
      root._id,
      "Client Brief submission submissionId"
    ),
    briefId: parseLowercaseUuid(
      root.briefId,
      "Client Brief submission briefId"
    ),
    revision: parsePositiveInteger(
      root.revision,
      "Client Brief submission revision"
    ),
    sourceHeadVersion: parsePositiveInteger(
      root.sourceHeadVersion,
      "Client Brief submission sourceHeadVersion"
    ),
    buyerUserId: parseInternalOwnerId(
      root.buyerUserId,
      "Client Brief submission buyerUserId"
    ),
    serviceId: parseLowercaseUuid(
      root.serviceId,
      "Client Brief submission serviceId"
    ),
    publicationId: parseLowercaseUuid(
      root.publicationId,
      "Client Brief submission publicationId"
    ),
    publicationRevision: parsePositiveInteger(
      root.publicationRevision,
      "Client Brief submission publicationRevision"
    ),
    publicationSnapshotHash: parseSha256(
      root.publicationSnapshotHash,
      "Client Brief submission publication hash"
    ),
    externalWorkspaceId: parseNullableUuid(
      root.externalWorkspaceId,
      "Client Brief submission workspaceId"
    ),
    taxonomyRelease: parseRelease(
      root.taxonomyRelease,
      "service-taxonomy",
      "Client Brief submission taxonomy release"
    ),
    briefSchemaRelease: parseRelease(
      root.briefSchemaRelease,
      "service-brief-schema",
      "Client Brief submission schema release"
    ),
    briefSchemaSnapshot,
    briefSchemaSnapshotHash,
    answers: parseClientBriefAnswers(
      root.answers,
      briefSchemaSnapshot,
      "Client Brief submission answers",
      { requireRequiredFields: true }
    ),
    submittedAt,
  } satisfies Omit<
    ClientBriefSubmissionRecord,
    "submissionSnapshotHash" | "retention" | "createdAt"
  >
  const submissionSnapshotHash = parseSha256(
    root.submissionSnapshotHash,
    "Client Brief submission snapshot hash"
  )
  if (
    calculateClientBriefSubmissionHash(withoutHash) !== submissionSnapshotHash
  ) {
    throw new PersistenceDocumentError("Client Brief submission snapshot hash")
  }
  const record: ClientBriefSubmissionRecord = Object.freeze({
    ...withoutHash,
    submissionSnapshotHash,
    createdAt,
    retention,
  })
  const document: ClientBriefSubmissionDocument = Object.freeze({
    _id: record.submissionId,
    schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
    briefId: record.briefId,
    revision: record.revision,
    sourceHeadVersion: record.sourceHeadVersion,
    buyerUserId: record.buyerUserId,
    serviceId: record.serviceId,
    publicationId: record.publicationId,
    publicationRevision: record.publicationRevision,
    publicationSnapshotHash: record.publicationSnapshotHash,
    externalWorkspaceId: record.externalWorkspaceId,
    taxonomyRelease: record.taxonomyRelease,
    briefSchemaRelease: record.briefSchemaRelease,
    briefSchemaSnapshot: record.briefSchemaSnapshot,
    briefSchemaSnapshotHash: record.briefSchemaSnapshotHash,
    answers: record.answers,
    submissionSnapshotHash: record.submissionSnapshotHash,
    submittedAt: record.submittedAt,
    createdAt: record.createdAt,
    deletionState: record.retention.deletionState,
    deletedAt: record.retention.deletedAt,
    retentionClass: record.retention.retentionClass,
    retentionPolicyVersion: record.retention.retentionPolicyVersion,
    legalHold: record.retention.legalHold,
    purgeAfter: record.retention.purgeAfter,
  })
  return { document, record }
}

export function mapClientBriefSubmissionToDocument(
  record: ClientBriefSubmissionRecord
): ClientBriefSubmissionDocument {
  return parseDocument({
    _id: record.submissionId,
    schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
    briefId: record.briefId,
    revision: record.revision,
    sourceHeadVersion: record.sourceHeadVersion,
    buyerUserId: record.buyerUserId,
    serviceId: record.serviceId,
    publicationId: record.publicationId,
    publicationRevision: record.publicationRevision,
    publicationSnapshotHash: record.publicationSnapshotHash,
    externalWorkspaceId: record.externalWorkspaceId,
    taxonomyRelease: record.taxonomyRelease,
    briefSchemaRelease: record.briefSchemaRelease,
    briefSchemaSnapshot: record.briefSchemaSnapshot,
    briefSchemaSnapshotHash: record.briefSchemaSnapshotHash,
    answers: record.answers,
    submissionSnapshotHash: record.submissionSnapshotHash,
    submittedAt: record.submittedAt,
    createdAt: record.createdAt,
    deletionState: record.retention.deletionState,
    deletedAt: record.retention.deletedAt,
    retentionClass: record.retention.retentionClass,
    retentionPolicyVersion: record.retention.retentionPolicyVersion,
    legalHold: record.retention.legalHold,
    purgeAfter: record.retention.purgeAfter,
  }).document
}

export function mapClientBriefSubmissionDocumentToRecord(
  document: unknown
): ClientBriefSubmissionRecord {
  return parseDocument(document).record
}
