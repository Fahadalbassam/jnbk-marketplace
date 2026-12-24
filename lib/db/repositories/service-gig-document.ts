import "server-only"

import type { Long } from "mongodb"

import {
  SERVICE_GIG_ADMIN_SUPPRESSION_STATES,
  SERVICE_GIG_DRAFT_STATES,
  SERVICE_GIG_MODERATION_STATES,
  SERVICE_GIG_READINESS_STATES,
  SERVICE_GIG_VISIBILITY_STATES,
  type ServiceGigAdminSuppressionState,
  type ServiceGigDraftState,
  type ServiceGigModerationState,
  type ServiceGigReadinessState,
  type ServiceGigVisibilityState,
} from "@/lib/domain/services/gigs/lifecycle"
import type { ServiceGigDraftContent } from "@/lib/domain/services/gigs/types"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  fromBsonInt64,
  parseBoundedString,
  parseCanonicalToken,
  parseCanonicalTokenArray,
  parseDate,
  parseInternalOwnerId,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parseNullableDate,
  parseNullableUuid,
  parsePositiveInteger,
  parseSafeInteger,
  parseSchemaVersion,
  parseServiceGigContent,
  parseServiceGigReleaseRefs,
  parseServiceRetentionEnvelope,
  parseSha256,
  PersistenceDocumentError,
  readPersistenceRecord,
  SERVICE_PERSISTENCE_SCHEMA_VERSION,
  toBsonInt64,
  type ServiceGigReleaseRefs,
  type ServiceLegalHoldDocument,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"

export type ServiceGigReadinessIssue = Readonly<{
  path: string
  code: string
}>

export type ServiceGigStoredReadiness = Readonly<{
  sourceDraftVersion: number
  contentHash: `sha256:${string}`
  dependencyHash: `sha256:${string}`
  issues: readonly ServiceGigReadinessIssue[]
  checkedAt: Date
}>

export type ServiceGigHeadRecord = Readonly<{
  serviceId: string
  ownerUserId: InternalUserId
  providerProfileId: string
  createIdempotencyKeyDigest: string
  content: ServiceGigDraftContent
  releaseRefs: ServiceGigReleaseRefs
  draftState: ServiceGigDraftState
  readinessState: ServiceGigReadinessState
  moderationState: ServiceGigModerationState
  visibilityState: ServiceGigVisibilityState
  adminSuppressionState: ServiceGigAdminSuppressionState
  readiness: ServiceGigStoredReadiness | null
  activePublicationId: string | null
  pendingPublicationId: string | null
  pendingModerationCaseId: string | null
  lastPublicationRevision: number
  moderationSubmittedAt: Date | null
  activeCategoryKey: string | null
  activeSkillIds: readonly string[]
  activeCurrencyCode: string | null
  activeStartingPriceMinor: bigint | null
  activePublishedAt: Date | null
  retention: ServiceRetentionEnvelope
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ServiceGigHeadDocument = Readonly<{
  _id: string
  schemaVersion: 1
  ownerUserId: InternalUserId
  providerProfileId: string
  createIdempotencyKeyDigest: string
  content: ServiceGigDraftContent
  releaseRefs: ServiceGigReleaseRefs
  draftState: ServiceGigDraftState
  readinessState: ServiceGigReadinessState
  moderationState: ServiceGigModerationState
  visibilityState: ServiceGigVisibilityState
  adminSuppressionState: ServiceGigAdminSuppressionState
  readiness: ServiceGigStoredReadiness | null
  activePublicationId: string | null
  pendingPublicationId: string | null
  pendingModerationCaseId: string | null
  lastPublicationRevision: number
  moderationSubmittedAt: Date | null
  activeCategoryKey: string | null
  activeSkillIds: readonly string[]
  activeCurrencyCode: string | null
  activeStartingPriceMinor: Long | null
  activePublishedAt: Date | null
  deletionState: string
  deletedAt: Date | null
  retentionClass: string
  retentionPolicyVersion: string
  legalHold: ServiceLegalHoldDocument
  purgeAfter: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ServiceGigHeadProjection = ServiceGigHeadDocument

export const SERVICE_GIG_HEAD_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  ownerUserId: 1,
  providerProfileId: 1,
  createIdempotencyKeyDigest: 1,
  content: 1,
  releaseRefs: 1,
  draftState: 1,
  readinessState: 1,
  moderationState: 1,
  visibilityState: 1,
  adminSuppressionState: 1,
  readiness: 1,
  activePublicationId: 1,
  pendingPublicationId: 1,
  pendingModerationCaseId: 1,
  lastPublicationRevision: 1,
  moderationSubmittedAt: 1,
  activeCategoryKey: 1,
  activeSkillIds: 1,
  activeCurrencyCode: 1,
  activeStartingPriceMinor: 1,
  activePublishedAt: 1,
  deletionState: 1,
  deletedAt: 1,
  retentionClass: 1,
  retentionPolicyVersion: 1,
  legalHold: 1,
  purgeAfter: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const satisfies Record<keyof ServiceGigHeadDocument, 1>

function parseEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string
): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new PersistenceDocumentError(label)
  }
  return value as T
}

export function parseServiceGigStoredReadiness(
  value: unknown,
  label: string
): ServiceGigStoredReadiness | null {
  if (value === null) return null
  const record = readPersistenceRecord(
    value,
    [
      "sourceDraftVersion",
      "contentHash",
      "dependencyHash",
      "issues",
      "checkedAt",
    ],
    [],
    label
  )
  if (!Array.isArray(record.issues) || record.issues.length > 100) {
    throw new PersistenceDocumentError(`${label}.issues`)
  }
  const issues = record.issues.map((value, index) => {
    const issue = readPersistenceRecord(
      value,
      ["path", "code"],
      [],
      `${label}.issues[${index}]`
    )
    return Object.freeze({
      path: parseBoundedString(
        issue.path,
        `${label}.issues[${index}].path`,
        256
      ),
      code: parseCanonicalToken(issue.code, `${label}.issues[${index}].code`),
    })
  })
  return Object.freeze({
    sourceDraftVersion: parsePositiveInteger(
      record.sourceDraftVersion,
      `${label}.sourceDraftVersion`
    ),
    contentHash: parseSha256(record.contentHash, `${label}.contentHash`),
    dependencyHash: parseSha256(
      record.dependencyHash,
      `${label}.dependencyHash`
    ),
    issues: Object.freeze(issues),
    checkedAt: parseDate(record.checkedAt, `${label}.checkedAt`),
  })
}

function parseDocument(value: unknown): {
  document: ServiceGigHeadDocument
  record: ServiceGigHeadRecord
} {
  const root = readPersistenceRecord(
    value,
    [
      "_id",
      "schemaVersion",
      "ownerUserId",
      "providerProfileId",
      "createIdempotencyKeyDigest",
      "content",
      "releaseRefs",
      "draftState",
      "readinessState",
      "moderationState",
      "visibilityState",
      "adminSuppressionState",
      "readiness",
      "activePublicationId",
      "pendingPublicationId",
      "pendingModerationCaseId",
      "lastPublicationRevision",
      "moderationSubmittedAt",
      "activeCategoryKey",
      "activeSkillIds",
      "activeCurrencyCode",
      "activeStartingPriceMinor",
      "activePublishedAt",
      "deletionState",
      "deletedAt",
      "retentionClass",
      "retentionPolicyVersion",
      "legalHold",
      "purgeAfter",
      "createdAt",
      "updatedAt",
      "version",
    ],
    [],
    "Service Gig head document"
  )
  parseSchemaVersion(root.schemaVersion, "Service Gig head schemaVersion")
  const serviceId = parseLowercaseUuid(root._id, "Service Gig serviceId")
  const ownerUserId = parseInternalOwnerId(
    root.ownerUserId,
    "Service Gig ownerUserId"
  )
  const providerProfileId = parseLowercaseUuid(
    root.providerProfileId,
    "Service Gig providerProfileId"
  )
  const content = parseServiceGigContent(root.content, "Service Gig content")
  const releaseRefs = parseServiceGigReleaseRefs(
    root.releaseRefs,
    "Service Gig releaseRefs"
  )
  const readiness = parseServiceGigStoredReadiness(
    root.readiness,
    "Service Gig readiness"
  )
  const activePublicationId = parseNullableUuid(
    root.activePublicationId,
    "Service Gig activePublicationId"
  )
  const pendingPublicationId = parseNullableUuid(
    root.pendingPublicationId,
    "Service Gig pendingPublicationId"
  )
  const pendingModerationCaseId = parseNullableUuid(
    root.pendingModerationCaseId,
    "Service Gig pendingModerationCaseId"
  )
  const moderationSubmittedAt = parseNullableDate(
    root.moderationSubmittedAt,
    "Service Gig moderationSubmittedAt"
  )
  if (
    (pendingPublicationId === null) !== (pendingModerationCaseId === null) ||
    (pendingPublicationId === null) !== (moderationSubmittedAt === null)
  ) {
    throw new PersistenceDocumentError("Service Gig pending publication")
  }
  const moderationState = parseEnum(
    root.moderationState,
    SERVICE_GIG_MODERATION_STATES,
    "Service Gig moderationState"
  )
  const draftState = parseEnum(
    root.draftState,
    SERVICE_GIG_DRAFT_STATES,
    "Service Gig draftState"
  )
  const visibilityState = parseEnum(
    root.visibilityState,
    SERVICE_GIG_VISIBILITY_STATES,
    "Service Gig visibilityState"
  )
  const lastPublicationRevision = parseSafeInteger(
    root.lastPublicationRevision,
    "Service Gig lastPublicationRevision"
  )
  if (lastPublicationRevision < 0) {
    throw new PersistenceDocumentError("Service Gig lastPublicationRevision")
  }
  if ((moderationState === "PENDING") !== (pendingPublicationId !== null)) {
    throw new PersistenceDocumentError("Service Gig pending moderation state")
  }
  if (
    pendingPublicationId !== null &&
    (draftState !== "SUBMITTED" || lastPublicationRevision < 1)
  ) {
    throw new PersistenceDocumentError("Service Gig pending publication state")
  }
  const activeCategoryKey =
    root.activeCategoryKey === null
      ? null
      : parseCanonicalToken(
          root.activeCategoryKey,
          "Service Gig activeCategoryKey"
        )
  const activeSkillIds = parseCanonicalTokenArray(
    root.activeSkillIds,
    "Service Gig activeSkillIds",
    20
  )
  const activeCurrencyCode =
    root.activeCurrencyCode === null
      ? null
      : (() => {
          if (
            typeof root.activeCurrencyCode !== "string" ||
            !/^[A-Z]{3}$/u.test(root.activeCurrencyCode)
          ) {
            throw new PersistenceDocumentError("Service Gig activeCurrencyCode")
          }
          return root.activeCurrencyCode
        })()
  const activeStartingPriceMinor =
    root.activeStartingPriceMinor === null
      ? null
      : fromBsonInt64(root.activeStartingPriceMinor)
  const activePublishedAt = parseNullableDate(
    root.activePublishedAt,
    "Service Gig activePublishedAt"
  )
  const activeDenormalizationPresent = [
    activeCategoryKey,
    activeCurrencyCode,
    activeStartingPriceMinor,
    activePublishedAt,
  ].every((item) => item !== null)
  if (
    (activePublicationId !== null) !== activeDenormalizationPresent ||
    (activePublicationId === null && activeSkillIds.length !== 0) ||
    (activePublicationId !== null && activeSkillIds.length === 0)
  ) {
    throw new PersistenceDocumentError("Service Gig active publication fields")
  }
  const hasPublicVisibility =
    visibilityState === "ACTIVE" || visibilityState === "PAUSED"
  if (
    (hasPublicVisibility && activePublicationId === null) ||
    (visibilityState === "UNPUBLISHED" && activePublicationId !== null) ||
    (activePublicationId !== null && lastPublicationRevision < 1)
  ) {
    throw new PersistenceDocumentError("Service Gig active publication state")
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
    "Service Gig retention"
  )
  const createdAt = parseDate(root.createdAt, "Service Gig createdAt")
  const updatedAt = parseDate(root.updatedAt, "Service Gig updatedAt")
  if (updatedAt.getTime() < createdAt.getTime()) {
    throw new PersistenceDocumentError("Service Gig timestamps")
  }
  const readinessState = parseEnum(
    root.readinessState,
    SERVICE_GIG_READINESS_STATES,
    "Service Gig readinessState"
  )
  const version = parsePositiveInteger(root.version, "Service Gig version")
  if (
    (readinessState === "READY" &&
      (readiness === null || readiness.issues.length !== 0)) ||
    (readinessState === "STALE" && readiness !== null) ||
    (readiness !== null && readiness.sourceDraftVersion > version)
  ) {
    throw new PersistenceDocumentError("Service Gig readiness state")
  }
  const record: ServiceGigHeadRecord = Object.freeze({
    serviceId,
    ownerUserId,
    providerProfileId,
    createIdempotencyKeyDigest: parseLowercaseSha256Digest(
      root.createIdempotencyKeyDigest,
      "Service Gig createIdempotencyKeyDigest"
    ),
    content,
    releaseRefs,
    draftState,
    readinessState,
    moderationState,
    visibilityState,
    adminSuppressionState: parseEnum(
      root.adminSuppressionState,
      SERVICE_GIG_ADMIN_SUPPRESSION_STATES,
      "Service Gig adminSuppressionState"
    ),
    readiness,
    activePublicationId,
    pendingPublicationId,
    pendingModerationCaseId,
    lastPublicationRevision,
    moderationSubmittedAt,
    activeCategoryKey,
    activeSkillIds,
    activeCurrencyCode,
    activeStartingPriceMinor,
    activePublishedAt,
    retention,
    createdAt,
    updatedAt,
    version,
  })
  const document: ServiceGigHeadDocument = Object.freeze({
    _id: record.serviceId,
    schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
    ownerUserId: record.ownerUserId,
    providerProfileId: record.providerProfileId,
    createIdempotencyKeyDigest: record.createIdempotencyKeyDigest,
    content: record.content,
    releaseRefs: record.releaseRefs,
    draftState: record.draftState,
    readinessState: record.readinessState,
    moderationState: record.moderationState,
    visibilityState: record.visibilityState,
    adminSuppressionState: record.adminSuppressionState,
    readiness: record.readiness,
    activePublicationId: record.activePublicationId,
    pendingPublicationId: record.pendingPublicationId,
    pendingModerationCaseId: record.pendingModerationCaseId,
    lastPublicationRevision: record.lastPublicationRevision,
    moderationSubmittedAt: record.moderationSubmittedAt,
    activeCategoryKey: record.activeCategoryKey,
    activeSkillIds: record.activeSkillIds,
    activeCurrencyCode: record.activeCurrencyCode,
    activeStartingPriceMinor:
      record.activeStartingPriceMinor === null
        ? null
        : toBsonInt64(record.activeStartingPriceMinor),
    activePublishedAt: record.activePublishedAt,
    deletionState: record.retention.deletionState,
    deletedAt: record.retention.deletedAt,
    retentionClass: record.retention.retentionClass,
    retentionPolicyVersion: record.retention.retentionPolicyVersion,
    legalHold: record.retention.legalHold,
    purgeAfter: record.retention.purgeAfter,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    version: record.version,
  })
  return { document, record }
}

export function mapServiceGigHeadToDocument(
  record: ServiceGigHeadRecord
): ServiceGigHeadDocument {
  const candidate = {
    _id: record.serviceId,
    schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
    ownerUserId: record.ownerUserId,
    providerProfileId: record.providerProfileId,
    createIdempotencyKeyDigest: record.createIdempotencyKeyDigest,
    content: record.content,
    releaseRefs: record.releaseRefs,
    draftState: record.draftState,
    readinessState: record.readinessState,
    moderationState: record.moderationState,
    visibilityState: record.visibilityState,
    adminSuppressionState: record.adminSuppressionState,
    readiness: record.readiness,
    activePublicationId: record.activePublicationId,
    pendingPublicationId: record.pendingPublicationId,
    pendingModerationCaseId: record.pendingModerationCaseId,
    lastPublicationRevision: record.lastPublicationRevision,
    moderationSubmittedAt: record.moderationSubmittedAt,
    activeCategoryKey: record.activeCategoryKey,
    activeSkillIds: record.activeSkillIds,
    activeCurrencyCode: record.activeCurrencyCode,
    activeStartingPriceMinor:
      record.activeStartingPriceMinor === null
        ? null
        : toBsonInt64(record.activeStartingPriceMinor),
    activePublishedAt: record.activePublishedAt,
    deletionState: record.retention.deletionState,
    deletedAt: record.retention.deletedAt,
    retentionClass: record.retention.retentionClass,
    retentionPolicyVersion: record.retention.retentionPolicyVersion,
    legalHold: record.retention.legalHold,
    purgeAfter: record.retention.purgeAfter,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    version: record.version,
  }
  return parseDocument(candidate).document
}

export function mapServiceGigHeadDocumentToRecord(
  document: unknown
): ServiceGigHeadRecord {
  return parseDocument(document).record
}
