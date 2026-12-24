import "server-only"

import type { ClientSession, Db } from "mongodb"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  parsePublicationEvidence,
  PUBLICATION_OPERATION,
  type PublicationEvidence,
} from "@/lib/services/gigs/service-publication-reconciliation"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  isAcknowledgedInsertResult,
  isMongoDuplicateKeyError,
  rethrowMongoTransactionControlError,
} from "@/lib/db/repositories/insert-error"
import {
  parseBoundedString,
  parseCanonicalToken,
  parseDate,
  parseInternalOwnerId,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parseNullableDate,
  parseNullableUuid,
  parsePositiveInteger,
  parseSafeInteger,
  parseSchemaVersion,
  parseServiceGigReleaseRefs,
  parseServiceRetentionEnvelope,
  parseSha256,
  PersistenceDocumentError,
  readPersistenceRecord,
  SERVICE_PERSISTENCE_SCHEMA_VERSION,
  type ServiceGigReleaseRefs,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryResult,
  type RepositoryTransactionAttemptIdentity,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

export const SERVICE_GIG_AUDIT_ACTIONS = [
  "service_gig.draft.created",
  "service_gig.draft.updated",
  "service_gig.readiness.checked",
  "service_gig.publication.requested",
  "service_gig.moderation.submitted",
  "service_gig.moderation.approved",
  "service_gig.moderation.rejected",
  "service_gig.publication.activated",
  "service_gig.moderation.withdrawn",
  "service_gig.publication.paused",
  "service_gig.publication.resumed",
  "service_gig.archived",
  "service_gig.replacement.started",
  "service_gig.active_revision.replaced",
  "service_gig.admin_disabled",
  "service_gig.admin_restored",
  "service_gig.active_revision.rolled_back",
  "service_gig.media_binding.changed",
  "service_gig.release_migration.requested",
  "service_gig.release_migration.completed",
  "service_gig.security_command.failed",
  "client_brief.created",
  "client_brief.updated",
  "client_brief.submitted",
  "client_brief.withdrawn",
  "client_brief.workspace_bound",
] as const

export type ServiceGigAuditActionCode =
  (typeof SERVICE_GIG_AUDIT_ACTIONS)[number]

export const OPERATIONAL_ADDRESS_AUDIT_ACTIONS = [
  "operational_address.created",
  "operational_address.updated",
  "operational_address.default_changed",
  "operational_address.deleted",
  "operational_address.oto_resolution",
] as const

export type OperationalAddressAuditActionCode =
  (typeof OPERATIONAL_ADDRESS_AUDIT_ACTIONS)[number]

export const DURABLE_AUDIT_ACTIONS = [
  ...SERVICE_GIG_AUDIT_ACTIONS,
  ...OPERATIONAL_ADDRESS_AUDIT_ACTIONS,
] as const

export type DurableAuditActionCode = (typeof DURABLE_AUDIT_ACTIONS)[number]

export type ServiceGigAuditMetadataValue =
  | string
  | number
  | boolean
  | null
  | readonly string[]
  | readonly number[]
  | ServiceGigReleaseRefs

export type ServiceGigAuditEventRecord = Readonly<{
  eventId: string
  targetType:
    | "service_gig"
    | "service_publication"
    | "client_brief"
    | "operational_address"
  targetId: string
  publicationId: string | null
  publicationRevision: number | null
  actorType: "user" | "admin" | "system"
  actorId: string
  ownerUserId: InternalUserId | null
  providerProfileId: string | null
  actionCode: DurableAuditActionCode
  fromStateCode: string | null
  toStateCode: string | null
  reasonCode: string | null
  requestId: string
  correlationId: string
  idempotencyKeyFingerprintRef: string | null
  policyVersions: Readonly<Record<string, string>>
  metadata: Readonly<Record<string, ServiceGigAuditMetadataValue>>
  occurredAt: Date
  createdAt: Date
  retention: ServiceRetentionEnvelope
}>

export type OperationalAddressAuditEventRecord = ServiceGigAuditEventRecord &
  Readonly<{
    targetType: "operational_address"
    actionCode: OperationalAddressAuditActionCode
    publicationId: null
    publicationRevision: null
    providerProfileId: null
  }>

type ServiceGigAuditEventDocument = Omit<
  ServiceGigAuditEventRecord,
  "eventId" | "retention"
> &
  Readonly<{
    _id: string
    schemaVersion: 1
    deletionState: string
    deletedAt: Date | null
    retentionClass: string
    retentionPolicyVersion: string
    legalHold: ServiceRetentionEnvelope["legalHold"]
    purgeAfter: Date | null
  }>

function parseStringRecord(
  value: unknown,
  label: string
): Readonly<Record<string, string>> {
  const record = readPersistenceRecord(
    value,
    [],
    value && typeof value === "object" ? Object.keys(value) : [],
    label
  )
  if (Object.keys(record).length > 32) {
    throw new PersistenceDocumentError(label)
  }
  const result: Record<string, string> = {}
  for (const [key, item] of Object.entries(record)) {
    const parsedKey = parseCanonicalToken(key, `${label}.key`)
    result[parsedKey] = parseCanonicalToken(item, `${label}.${parsedKey}`)
  }
  return Object.freeze(result)
}

type AuditMetadataKind =
  | "token"
  | "uuid"
  | "digest"
  | "sha256"
  | "positive-integer"
  | "nonnegative-integer"
  | "state"
  | "token-array"
  | "uuid-array"
  | "positive-integer-array"
  | "release-set"
  | "boolean"
  | "oto-provider"

type AuditMetadataSchema = Readonly<{
  required: Readonly<Record<string, AuditMetadataKind>>
  optional?: Readonly<Record<string, AuditMetadataKind>>
}>

const NONE = Object.freeze({})
const PUBLICATION_HEAD_TRANSITION_METADATA = Object.freeze({
  priorVersion: "positive-integer",
  nextVersion: "positive-integer",
  priorHeadDigest: "sha256",
  nextHeadDigest: "sha256",
} as const)
const PUBLICATION_PROOF_METADATA = Object.freeze({
  commandRecordId: "uuid",
  baselineDigest: "sha256",
  resultDigest: "sha256",
  commandEvidenceDigest: "sha256",
  priorHeadVersion: "positive-integer",
  nextHeadVersion: "positive-integer",
  providerFenceEpoch: "positive-integer",
} as const)
const SERVICE_AUDIT_METADATA_SCHEMAS = Object.freeze({
  "service_gig.draft.created": {
    required: { draftState: "state", readinessState: "state" },
  },
  "service_gig.draft.updated": {
    required: {
      priorVersion: "positive-integer",
      nextVersion: "positive-integer",
      changedFieldNames: "token-array",
    },
    optional: { priorHeadDigest: "sha256", nextHeadDigest: "sha256" },
  },
  "service_gig.readiness.checked": {
    required: {
      priorReadinessState: "state",
      nextReadinessState: "state",
      issueCount: "nonnegative-integer",
    },
    optional: {
      priorVersion: "positive-integer",
      nextVersion: "positive-integer",
      priorHeadDigest: "sha256",
      nextHeadDigest: "sha256",
    },
  },
  "service_gig.publication.requested": {
    required: {
      sourceVersion: "positive-integer",
      publicationPolicyVersion: "token",
    },
    optional: PUBLICATION_PROOF_METADATA,
  },
  "service_gig.moderation.submitted": {
    required: { caseId: "uuid", moderationPolicyVersion: "token" },
  },
  "service_gig.moderation.approved": {
    required: {
      caseId: "uuid",
      caseVersion: "positive-integer",
      moderationPolicyVersion: "token",
    },
  },
  "service_gig.moderation.rejected": {
    required: {
      caseId: "uuid",
      caseVersion: "positive-integer",
      moderationPolicyVersion: "token",
    },
  },
  "service_gig.publication.activated": {
    required: NONE,
    optional: {
      priorActivePublicationId: "uuid",
      ...PUBLICATION_PROOF_METADATA,
    },
  },
  "service_gig.moderation.withdrawn": {
    required: {
      caseId: "uuid",
      caseVersion: "positive-integer",
      caseFromState: "token",
      caseToState: "token",
      moderationPolicyVersion: "token",
    },
  },
  "service_gig.publication.paused": {
    required: NONE,
    optional: PUBLICATION_HEAD_TRANSITION_METADATA,
  },
  "service_gig.publication.resumed": {
    required: { eligibilityPolicyVersion: "token" },
    optional: PUBLICATION_HEAD_TRANSITION_METADATA,
  },
  "service_gig.archived": {
    required: { priorDraftState: "state", priorVisibilityState: "state" },
    optional: PUBLICATION_HEAD_TRANSITION_METADATA,
  },
  "service_gig.replacement.started": {
    required: {
      sourcePublicationId: "uuid",
      newSourceVersion: "positive-integer",
    },
    optional: PUBLICATION_HEAD_TRANSITION_METADATA,
  },
  "service_gig.active_revision.replaced": {
    required: {
      priorPublicationId: "uuid",
      priorRevision: "positive-integer",
    },
    optional: PUBLICATION_PROOF_METADATA,
  },
  "service_gig.admin_disabled": {
    required: {
      caseId: "uuid",
      caseVersion: "positive-integer",
      permissionCode: "token",
      priorSuppressionState: "state",
    },
    optional: { dualControlApprovalIds: "uuid-array" },
  },
  "service_gig.admin_restored": {
    required: {
      caseId: "uuid",
      caseVersion: "positive-integer",
      permissionCode: "token",
      revalidationOutcome: "token",
      newSuppressionState: "state",
    },
    optional: { dualControlApprovalIds: "uuid-array" },
  },
  "service_gig.active_revision.rolled_back": {
    required: {
      caseId: "uuid",
      caseVersion: "positive-integer",
      permissionCode: "token",
      priorPublicationId: "uuid",
      targetPublicationId: "uuid",
    },
    optional: { dualControlApprovalIds: "uuid-array" },
  },
  "service_gig.media_binding.changed": {
    required: {
      mutationKind: "token",
      addedUploadIds: "uuid-array",
      addedUploadVersions: "positive-integer-array",
      removedUploadIds: "uuid-array",
      removedUploadVersions: "positive-integer-array",
      beforeOrderedSetDigest: "digest",
      afterOrderedSetDigest: "digest",
    },
    optional: PUBLICATION_PROOF_METADATA,
  },
  "service_gig.release_migration.requested": {
    required: {
      fromReleaseRefs: "release-set",
      compatibilityPolicyVersion: "token",
    },
  },
  "service_gig.release_migration.completed": {
    required: {
      fromReleaseRefs: "release-set",
      toReleaseRefs: "release-set",
      migrationHash: "sha256",
      resultingReadiness: "state",
      compatibilityPolicyVersion: "token",
    },
  },
  "service_gig.security_command.failed": {
    required: {
      commandCode: "token",
      internalReasonCode: "token",
      targetHash: "digest",
    },
  },
  "client_brief.created": { required: NONE },
  "client_brief.updated": {
    required: { changedFieldNames: "token-array" },
  },
  "client_brief.submitted": {
    required: { submissionId: "uuid", submissionRevision: "positive-integer" },
  },
  "client_brief.withdrawn": { required: NONE },
  "client_brief.workspace_bound": {
    required: { workspaceId: "uuid" },
  },
  "operational_address.created": {
    required: {
      resourceVersion: "positive-integer",
      addressVersion: "positive-integer",
      purpose: "token",
      result: "token",
    },
  },
  "operational_address.updated": {
    required: {
      priorResourceVersion: "positive-integer",
      nextResourceVersion: "positive-integer",
      priorAddressVersion: "positive-integer",
      nextAddressVersion: "positive-integer",
      changedFieldNames: "token-array",
      readinessEffect: "token",
      result: "token",
    },
  },
  "operational_address.default_changed": {
    required: {
      priorResourceVersion: "positive-integer",
      nextResourceVersion: "positive-integer",
      addressVersion: "positive-integer",
      purpose: "token",
      result: "token",
    },
  },
  "operational_address.deleted": {
    required: {
      priorResourceVersion: "positive-integer",
      nextResourceVersion: "positive-integer",
      addressVersion: "positive-integer",
      purpose: "token",
      result: "token",
    },
  },
  "operational_address.oto_resolution": {
    required: {
      resourceVersion: "positive-integer",
      addressVersion: "positive-integer",
      bindingVersion: "positive-integer",
      purpose: "token",
      provider: "oto-provider",
      result: "token",
    },
  },
} as const satisfies Record<DurableAuditActionCode, AuditMetadataSchema>)

const SERVICE_AUDIT_STATE_CODES = new Set([
  "DRAFT",
  "SUBMITTED",
  "REJECTED",
  "ARCHIVED",
  "INCOMPLETE",
  "STALE",
  "READY",
  "NOT_SUBMITTED",
  "PENDING",
  "APPROVED",
  "NOT_REQUIRED",
  "UNPUBLISHED",
  "ACTIVE",
  "PAUSED",
  "NONE",
  "DISABLED",
  "WITHDRAWN",
  "SUPERSEDED",
  "DELETED",
])

function parseAuditStateCode(value: unknown, label: string): string | null {
  if (value === null) return null
  if (typeof value !== "string" || !SERVICE_AUDIT_STATE_CODES.has(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function parseAuditMetadataValue(
  value: unknown,
  kind: AuditMetadataKind,
  label: string
): ServiceGigAuditMetadataValue {
  if (kind === "token") return parseCanonicalToken(value, label)
  if (kind === "uuid") return parseLowercaseUuid(value, label)
  if (kind === "digest") return parseLowercaseSha256Digest(value, label)
  if (kind === "sha256") return parseSha256(value, label)
  if (kind === "positive-integer") return parsePositiveInteger(value, label)
  if (kind === "nonnegative-integer") return parseSafeInteger(value, label, 0)
  if (kind === "release-set") return parseServiceGigReleaseRefs(value, label)
  if (kind === "state") {
    const parsed = parseAuditStateCode(value, label)
    if (parsed === null) throw new PersistenceDocumentError(label)
    return parsed
  }
  if (kind === "boolean") {
    if (typeof value !== "boolean") throw new PersistenceDocumentError(label)
    return value
  }
  if (kind === "oto-provider") {
    if (value !== "OTO") throw new PersistenceDocumentError(label)
    return value
  }
  if (!Array.isArray(value) || value.length > 32) {
    throw new PersistenceDocumentError(label)
  }
  if (kind === "positive-integer-array") {
    return Object.freeze(
      value.map((item, index) =>
        parsePositiveInteger(item, `${label}[${index}]`)
      )
    )
  }
  const parsed = value.map((item, index) =>
    kind === "uuid-array"
      ? parseLowercaseUuid(item, `${label}[${index}]`)
      : parseCanonicalToken(item, `${label}[${index}]`)
  )
  if (new Set(parsed).size !== parsed.length) {
    throw new PersistenceDocumentError(label)
  }
  return Object.freeze(parsed)
}

function parseAuditMetadata(
  value: unknown,
  actionCode: DurableAuditActionCode,
  label: string
): Readonly<Record<string, ServiceGigAuditMetadataValue>> {
  const schema: AuditMetadataSchema = SERVICE_AUDIT_METADATA_SCHEMAS[actionCode]
  const required = Object.keys(schema.required)
  const optional = Object.keys(schema.optional ?? {})
  const record = readPersistenceRecord(value, required, optional, label)
  const result: Record<string, ServiceGigAuditMetadataValue> = {}
  for (const [key, item] of Object.entries(record)) {
    const kind = schema.required[key] ?? schema.optional?.[key]
    if (!kind) throw new PersistenceDocumentError(`${label}.${key}`)
    result[key] = parseAuditMetadataValue(item, kind, `${label}.${key}`)
  }
  return Object.freeze(result)
}

const SERVICE_AUDIT_REASON_REQUIRED_ACTIONS = new Set<DurableAuditActionCode>([
  "service_gig.moderation.approved",
  "service_gig.moderation.rejected",
  "service_gig.moderation.withdrawn",
  "service_gig.publication.paused",
  "service_gig.archived",
  "service_gig.admin_disabled",
  "service_gig.active_revision.rolled_back",
  "service_gig.security_command.failed",
  "operational_address.deleted",
])

const SERVICE_AUDIT_POLICY_METADATA_FIELDS = Object.freeze({
  "service_gig.publication.requested": "publicationPolicyVersion",
  "service_gig.moderation.submitted": "moderationPolicyVersion",
  "service_gig.moderation.approved": "moderationPolicyVersion",
  "service_gig.moderation.rejected": "moderationPolicyVersion",
  "service_gig.moderation.withdrawn": "moderationPolicyVersion",
  "service_gig.publication.resumed": "eligibilityPolicyVersion",
  "service_gig.release_migration.requested": "compatibilityPolicyVersion",
  "service_gig.release_migration.completed": "compatibilityPolicyVersion",
} as const satisfies Partial<Record<DurableAuditActionCode, string>>)

function assertAuditActionInvariants(
  input: Readonly<{
    actionCode: DurableAuditActionCode
    fromStateCode: string | null
    toStateCode: string | null
    reasonCode: string | null
    publicationId: string | null
    policyVersions: Readonly<Record<string, string>>
    metadata: Readonly<Record<string, ServiceGigAuditMetadataValue>>
  }>
): void {
  if (
    SERVICE_AUDIT_REASON_REQUIRED_ACTIONS.has(input.actionCode) &&
    input.reasonCode === null
  ) {
    throw new PersistenceDocumentError("Service audit reasonCode")
  }

  const policyMetadataField =
    SERVICE_AUDIT_POLICY_METADATA_FIELDS[
      input.actionCode as keyof typeof SERVICE_AUDIT_POLICY_METADATA_FIELDS
    ]
  if (policyMetadataField) {
    const policyVersion = input.metadata[policyMetadataField]
    if (
      typeof policyVersion !== "string" ||
      !Object.values(input.policyVersions).includes(policyVersion)
    ) {
      throw new PersistenceDocumentError("Service audit policyVersions")
    }
  }

  if (input.actionCode === "service_gig.draft.created") {
    if (
      input.fromStateCode !== null ||
      input.metadata.draftState !== input.toStateCode
    ) {
      throw new PersistenceDocumentError("Service audit draft transition")
    }
  }

  if (input.actionCode === "service_gig.readiness.checked") {
    if (
      input.metadata.priorReadinessState !== input.fromStateCode ||
      input.metadata.nextReadinessState !== input.toStateCode
    ) {
      throw new PersistenceDocumentError("Service audit readiness transition")
    }
  }

  if (input.actionCode === "service_gig.admin_restored") {
    if (input.metadata.newSuppressionState !== input.toStateCode) {
      throw new PersistenceDocumentError("Service audit suppression transition")
    }
  }

  if (input.actionCode === "service_gig.publication.activated") {
    if (input.metadata.priorActivePublicationId === input.publicationId) {
      throw new PersistenceDocumentError("Service audit publication transition")
    }
  }

  if (input.actionCode === "service_gig.active_revision.replaced") {
    if (input.metadata.priorPublicationId === input.publicationId) {
      throw new PersistenceDocumentError("Service audit publication transition")
    }
  }

  if (input.actionCode === "service_gig.active_revision.rolled_back") {
    if (input.metadata.targetPublicationId !== input.publicationId) {
      throw new PersistenceDocumentError("Service audit publication transition")
    }
  }

  if (input.actionCode === "service_gig.media_binding.changed") {
    const addedUploadIds = input.metadata.addedUploadIds as readonly string[]
    const addedUploadVersions = input.metadata
      .addedUploadVersions as readonly number[]
    const removedUploadIds = input.metadata
      .removedUploadIds as readonly string[]
    const removedUploadVersions = input.metadata
      .removedUploadVersions as readonly number[]
    const mutationKind = input.metadata.mutationKind as string
    if (
      addedUploadIds.length !== addedUploadVersions.length ||
      removedUploadIds.length !== removedUploadVersions.length ||
      (mutationKind !== "reorder" &&
        addedUploadIds.length + removedUploadIds.length === 0) ||
      (mutationKind === "reorder" &&
        addedUploadIds.length + removedUploadIds.length !== 0) ||
      (mutationKind !== "publication-replacement" &&
        addedUploadIds.some((uploadId) =>
          removedUploadIds.includes(uploadId)
        )) ||
      !["attach", "detach", "reorder", "publication-replacement"].includes(
        mutationKind
      ) ||
      (mutationKind === "publication-replacement" &&
        (input.publicationId === null ||
          Object.keys(PUBLICATION_PROOF_METADATA).some(
            (key) => input.metadata[key] === undefined
          )))
    ) {
      throw new PersistenceDocumentError("Service audit media transition")
    }
  }

  if (input.actionCode === "service_gig.release_migration.completed") {
    if (
      JSON.stringify(input.metadata.fromReleaseRefs) ===
      JSON.stringify(input.metadata.toReleaseRefs)
    ) {
      throw new PersistenceDocumentError("Service audit release transition")
    }
  }

  if (input.actionCode === "service_gig.security_command.failed") {
    if (input.reasonCode !== input.metadata.internalReasonCode) {
      throw new PersistenceDocumentError("Service audit security reason")
    }
  }

  if (input.actionCode.startsWith("operational_address.")) {
    const otoResolution =
      input.actionCode === "operational_address.oto_resolution"
    if (input.metadata.result !== (otoResolution ? "resolved" : "success")) {
      throw new PersistenceDocumentError("Address audit result")
    }
    if (
      otoResolution &&
      (input.fromStateCode !== "ACTIVE" ||
        input.toStateCode !== "ACTIVE" ||
        input.metadata.provider !== "OTO")
    ) {
      throw new PersistenceDocumentError("Address OTO audit transition")
    }
    if (input.actionCode === "operational_address.created") {
      if (
        input.fromStateCode !== null ||
        input.toStateCode !== "ACTIVE" ||
        input.metadata.resourceVersion !== 1 ||
        input.metadata.addressVersion !== 1
      ) {
        throw new PersistenceDocumentError("Address audit create transition")
      }
    }
    if (input.actionCode === "operational_address.updated") {
      const priorResourceVersion = input.metadata.priorResourceVersion as number
      const nextResourceVersion = input.metadata.nextResourceVersion as number
      const priorAddressVersion = input.metadata.priorAddressVersion as number
      const nextAddressVersion = input.metadata.nextAddressVersion as number
      if (
        input.fromStateCode !== "ACTIVE" ||
        input.toStateCode !== "ACTIVE" ||
        nextResourceVersion !== priorResourceVersion + 1 ||
        (nextAddressVersion !== priorAddressVersion &&
          nextAddressVersion !== priorAddressVersion + 1)
      ) {
        throw new PersistenceDocumentError("Address audit update transition")
      }
    }
    if (input.actionCode === "operational_address.default_changed") {
      if (
        input.fromStateCode !== "ACTIVE" ||
        input.toStateCode !== "ACTIVE" ||
        input.metadata.nextResourceVersion !==
          (input.metadata.priorResourceVersion as number) + 1
      ) {
        throw new PersistenceDocumentError("Address audit default transition")
      }
    }
    if (
      input.actionCode === "operational_address.deleted" &&
      (input.fromStateCode !== "ACTIVE" ||
        input.toStateCode !== "DELETED" ||
        input.reasonCode !== "OWNER_DELETION" ||
        input.metadata.nextResourceVersion !==
          (input.metadata.priorResourceVersion as number) + 1)
    ) {
      throw new PersistenceDocumentError("Address audit delete transition")
    }
  }
}

function mapAuditEventToDocument(
  context: TransactionalRepositoryContext,
  event: ServiceGigAuditEventRecord
): ServiceGigAuditEventDocument {
  if (!DURABLE_AUDIT_ACTIONS.includes(event.actionCode)) {
    throw new PersistenceDocumentError("Service audit actionCode")
  }
  if (
    event.targetType !== "service_gig" &&
    event.targetType !== "service_publication" &&
    event.targetType !== "client_brief" &&
    event.targetType !== "operational_address"
  ) {
    throw new PersistenceDocumentError("Service audit targetType")
  }
  if (
    event.actorType !== "user" &&
    event.actorType !== "admin" &&
    event.actorType !== "system"
  ) {
    throw new PersistenceDocumentError("Service audit actorType")
  }
  const clientBriefAction = event.actionCode.startsWith("client_brief.")
  const operationalAddressAction = event.actionCode.startsWith(
    "operational_address."
  )
  const publicationAction =
    event.actionCode.includes(".publication.") ||
    event.actionCode.includes(".moderation.") ||
    event.actionCode.includes(".active_revision.")
  const eventId = parseLowercaseUuid(event.eventId, "Service audit eventId")
  const targetId = operationalAddressAction
    ? parseCanonicalToken(event.targetId, "Address audit targetId")
    : parseLowercaseUuid(event.targetId, "Service audit targetId")
  const publicationId = parseNullableUuid(
    event.publicationId,
    "Service audit publicationId"
  )
  const publicationRevision =
    event.publicationRevision === null
      ? null
      : parsePositiveInteger(
          event.publicationRevision,
          "Service audit publicationRevision"
        )
  if (
    (clientBriefAction && event.targetType !== "client_brief") ||
    (!clientBriefAction && event.targetType === "client_brief") ||
    (operationalAddressAction && event.targetType !== "operational_address") ||
    (!operationalAddressAction && event.targetType === "operational_address") ||
    (publicationId === null) !== (publicationRevision === null) ||
    (publicationAction && publicationId === null) ||
    (event.targetType === "service_publication" &&
      (publicationId === null || targetId !== publicationId))
  ) {
    throw new PersistenceDocumentError("Service audit target correlation")
  }

  const actorId = parseLowercaseUuid(event.actorId, "Service audit actorId")
  const contextActorId = parseInternalOwnerId(
    context.actorUserId,
    "Service audit context actorUserId"
  )
  const requestId = parseBoundedString(
    event.requestId,
    "Service audit requestId",
    128
  )
  const correlationId = parseBoundedString(
    event.correlationId,
    "Service audit correlationId",
    128
  )
  const contextRequestId = parseBoundedString(
    context.requestId,
    "Service audit context requestId",
    128
  )
  const contextCorrelationId = parseBoundedString(
    context.correlationId,
    "Service audit context correlationId",
    128
  )
  if (
    actorId !== contextActorId ||
    requestId !== contextRequestId ||
    correlationId !== contextCorrelationId
  ) {
    throw new PersistenceDocumentError("Service audit context correlation")
  }

  const idempotencyKeyFingerprintRef =
    event.idempotencyKeyFingerprintRef === null
      ? null
      : parseLowercaseSha256Digest(
          event.idempotencyKeyFingerprintRef,
          "Service audit idempotency fingerprint"
        )
  if (context.idempotencyKeyDigest !== undefined) {
    const contextFingerprint = parseLowercaseSha256Digest(
      context.idempotencyKeyDigest,
      "Service audit context idempotency fingerprint"
    )
    if (idempotencyKeyFingerprintRef !== contextFingerprint) {
      throw new PersistenceDocumentError("Service audit context correlation")
    }
  }

  const fromStateCode = parseAuditStateCode(
    event.fromStateCode,
    "Service audit fromState"
  )
  const toStateCode = parseAuditStateCode(
    event.toStateCode,
    "Service audit toState"
  )
  const reasonCode =
    event.reasonCode === null
      ? null
      : operationalAddressAction
        ? event.reasonCode === "OWNER_DELETION"
          ? event.reasonCode
          : (() => {
              throw new PersistenceDocumentError("Address audit reasonCode")
            })()
        : parseCanonicalToken(event.reasonCode, "Service audit reasonCode")
  const policyVersions = parseStringRecord(
    event.policyVersions,
    "Service audit policyVersions"
  )
  const metadata = parseAuditMetadata(
    event.metadata,
    event.actionCode,
    "Service audit metadata"
  )
  const retention = parseServiceRetentionEnvelope(
    event.retention,
    "Service audit retention"
  )
  if (
    !Object.values(policyVersions).includes(retention.retentionPolicyVersion)
  ) {
    throw new PersistenceDocumentError("Service audit retention policy")
  }

  const occurredAt = parseDate(event.occurredAt, "Service audit occurredAt")
  const createdAt = parseDate(event.createdAt, "Service audit createdAt")
  if (createdAt.getTime() < occurredAt.getTime()) {
    throw new PersistenceDocumentError("Service audit timestamps")
  }
  assertAuditActionInvariants({
    actionCode: event.actionCode,
    fromStateCode,
    toStateCode,
    reasonCode,
    publicationId,
    policyVersions,
    metadata,
  })

  const document: ServiceGigAuditEventDocument = Object.freeze({
    _id: eventId,
    schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
    targetType: event.targetType,
    targetId,
    publicationId,
    publicationRevision,
    actorType: event.actorType,
    actorId,
    ownerUserId:
      event.ownerUserId === null
        ? null
        : parseInternalOwnerId(event.ownerUserId, "Service audit ownerUserId"),
    providerProfileId: parseNullableUuid(
      event.providerProfileId,
      "Service audit providerProfileId"
    ),
    actionCode: event.actionCode,
    fromStateCode,
    toStateCode,
    reasonCode,
    requestId,
    correlationId,
    idempotencyKeyFingerprintRef,
    policyVersions,
    metadata,
    occurredAt,
    createdAt,
    deletionState: retention.deletionState,
    deletedAt: retention.deletedAt,
    retentionClass: retention.retentionClass,
    retentionPolicyVersion: retention.retentionPolicyVersion,
    legalHold: retention.legalHold,
    purgeAfter: retention.purgeAfter,
  })
  return document
}

export class ServiceGigAuditRepository {
  constructor(
    private readonly deps: Readonly<{ db: Db; collectionName?: string }>
  ) {}

  async readPublicationAuditEvents(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      providerProfileId: string
      serviceId: string
      eventIds: readonly string[]
    }>
  ): Promise<RepositoryResult<readonly ServiceGigAuditEventRecord[]>> {
    assertTransactionalRepositoryContext(context)
    try {
      if (
        input.eventIds.length > 24 ||
        new Set(input.eventIds).size !== input.eventIds.length
      )
        throw new TypeError()
      const ids = input.eventIds.map((id) =>
        parseLowercaseUuid(id, "Publication audit identity")
      )
      const rows = await this.deps.db
        .collection<ServiceGigAuditEventDocument>(
          this.deps.collectionName ?? "audit_events"
        )
        .find({ _id: { $in: ids } }, { session: context.session })
        .sort({ _id: 1 })
        .limit(25)
        .toArray()
      const result: ServiceGigAuditEventRecord[] = []
      for (const row of rows) {
        const {
          _id,
          schemaVersion,
          deletionState,
          deletedAt,
          retentionClass,
          retentionPolicyVersion,
          legalHold,
          purgeAfter,
          ...event
        } = row
        if (
          schemaVersion !== 1 ||
          event.targetType !== "service_gig" ||
          event.targetId !== input.serviceId ||
          event.ownerUserId !== input.ownerUserId ||
          event.providerProfileId !== input.providerProfileId ||
          !ids.includes(_id)
        )
          throw new TypeError()
        const record: ServiceGigAuditEventRecord = {
          ...event,
          eventId: _id,
          retention: {
            deletionState,
            deletedAt,
            retentionClass,
            retentionPolicyVersion,
            legalHold,
            purgeAfter,
          },
        }
        const mapped = mapAuditEventToDocument(
          {
            ...context,
            actorUserId: parseInternalOwnerId(event.actorId, "Audit actor"),
            requestId: event.requestId,
            correlationId: event.correlationId,
            idempotencyKeyDigest:
              event.idempotencyKeyFingerprintRef ?? undefined,
          },
          record
        )
        readPersistenceRecord(
          row,
          Object.keys(mapped),
          [],
          "Publication audit evidence"
        )
        result.push(record)
      }
      return repositorySuccess(Object.freeze(result))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication audit evidence unavailable"
      )
    }
  }

  async readPublicationCausalEvents(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      ownerUserId: InternalUserId
      providerProfileId: string
      serviceId: string
    }>
  ): Promise<RepositoryResult<readonly ServiceGigAuditEventRecord[]>> {
    assertTransactionalRepositoryContext(context)
    try {
      const rows = await this.deps.db
        .collection<ServiceGigAuditEventDocument>(
          this.deps.collectionName ?? "audit_events"
        )
        .find(
          {
            targetType: "service_gig",
            targetId: parseLowercaseUuid(
              input.serviceId,
              "Publication causal service"
            ),
          },
          { projection: { _id: 1 }, session: context.session }
        )
        .sort({ occurredAt: 1, _id: 1 })
        .limit(201)
        .toArray()
      if (rows.length > 200) throw new TypeError()
      const events: ServiceGigAuditEventRecord[] = []
      // Existing exact-ID parser limits each batch, preserving full scope/strict parsing.
      for (let offset = 0; offset < rows.length; offset += 24) {
        const read = await this.readPublicationAuditEvents(context, {
          ...input,
          eventIds: rows.slice(offset, offset + 24).map((r) => r._id),
        })
        if (!read.ok) return read
        events.push(...read.value)
      }
      return repositorySuccess(Object.freeze(events))
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication causal audit evidence unavailable"
      )
    }
  }

  async append(
    context: TransactionalRepositoryContext,
    event: ServiceGigAuditEventRecord
  ): Promise<RepositoryResult<{ eventId: string }>> {
    assertTransactionalRepositoryContext(context)
    let document: ServiceGigAuditEventDocument
    try {
      document = mapAuditEventToDocument(context, event)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service audit event is invalid"
      )
    }
    try {
      const result = await this.deps.db
        .collection<ServiceGigAuditEventDocument>(
          this.deps.collectionName ?? "audit_events"
        )
        .insertOne(document, { session: context.session })
      return result.acknowledged
        ? repositorySuccess({ eventId: document._id })
        : repositoryFailure(
            "UNCERTAIN_WRITE",
            "Service audit append outcome is uncertain"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Service audit event already exists"
          )
        : repositoryFailure("UNAVAILABLE", "Service audit append unavailable")
    }
  }
}

export const SERVICE_IDEMPOTENCY_STATES = [
  "IN_PROGRESS",
  "COMPLETED",
  "FAILED_RETRYABLE",
  "FAILED_TERMINAL",
  "UNCERTAIN_RECONCILIATION_REQUIRED",
] as const

export type ServiceIdempotencyState =
  (typeof SERVICE_IDEMPOTENCY_STATES)[number]

export type ServiceSafeResponseRef = Readonly<{
  resourceType: "service_gig" | "service_publication" | "client_brief"
  resourceId: string
  resourceVersion: number | null
  statusCode: number
}>

export type ServiceIdempotencyRecord = Readonly<{
  publicationEvidence?: PublicationEvidence
  recordId: string
  actorUserId: InternalUserId
  operation: string
  targetScopeDigest: string
  keyFingerprint: string
  requestDigest: string
  reservedResourceId: string
  safeResponseRef: ServiceSafeResponseRef | null
  state: ServiceIdempotencyState
  leaseExpiresAt: Date | null
  reconcileAfter: Date | null
  retentionPolicyVersion: string
  purgeAfter: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ServiceIdempotencyClaimIdentity = Readonly<{
  recordId: string
  actorUserId: InternalUserId
  operation: string
  targetScopeDigest: string
  keyFingerprint: string
  requestDigest: string
  reservedResourceId: string
  retentionPolicyVersion: string
}>

export type ServiceIdempotencyResolvedState =
  "COMPLETED" | "FAILED_RETRYABLE" | "FAILED_TERMINAL"

export type ServiceIdempotencyTerminalRetention = Readonly<{
  retentionPolicyVersion: string
  purgeAfter: Date | null
}>

type ServiceIdempotencyDocument = Readonly<{
  publicationEvidence?: PublicationEvidence
  _id: string
  schemaVersion: 1
  recordType: "service_gig"
  actorUserId: InternalUserId
  operation: string
  targetScopeDigest: string
  keyFingerprint: string
  requestDigest: string
  resourceId: string
  safeResponseRef: ServiceSafeResponseRef | null
  state: ServiceIdempotencyState
  leaseExpiresAt: Date | null
  reconcileAfter: Date | null
  retentionPolicyVersion: string
  purgeAfter: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

const SERVICE_IDEMPOTENCY_PROJECTION = {
  publicationEvidence: 1,
  _id: 1,
  schemaVersion: 1,
  recordType: 1,
  actorUserId: 1,
  operation: 1,
  targetScopeDigest: 1,
  keyFingerprint: 1,
  requestDigest: 1,
  resourceId: 1,
  safeResponseRef: 1,
  state: 1,
  leaseExpiresAt: 1,
  reconcileAfter: 1,
  retentionPolicyVersion: 1,
  purgeAfter: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const

function parseSafeResponseRef(value: unknown): ServiceSafeResponseRef | null {
  if (value === null) return null
  const record = readPersistenceRecord(
    value,
    ["resourceType", "resourceId", "resourceVersion", "statusCode"],
    [],
    "Service idempotency safe response"
  )
  if (
    record.resourceType !== "service_gig" &&
    record.resourceType !== "service_publication" &&
    record.resourceType !== "client_brief"
  ) {
    throw new PersistenceDocumentError("Service idempotency safe response")
  }
  const statusCode = parseSafeInteger(
    record.statusCode,
    "Service idempotency response status",
    100
  )
  if (statusCode > 599) {
    throw new PersistenceDocumentError("Service idempotency response status")
  }
  return Object.freeze({
    resourceType: record.resourceType,
    resourceId: parseLowercaseUuid(
      record.resourceId,
      "Service idempotency response resourceId"
    ),
    resourceVersion:
      record.resourceVersion === null
        ? null
        : parsePositiveInteger(
            record.resourceVersion,
            "Service idempotency response version"
          ),
    statusCode,
  })
}

function mapIdempotencyDocument(value: unknown): {
  document: ServiceIdempotencyDocument
  record: ServiceIdempotencyRecord
} {
  const root = readPersistenceRecord(
    value,
    [
      "_id",
      "schemaVersion",
      "recordType",
      "actorUserId",
      "operation",
      "targetScopeDigest",
      "keyFingerprint",
      "requestDigest",
      "resourceId",
      "safeResponseRef",
      "state",
      "leaseExpiresAt",
      "reconcileAfter",
      "retentionPolicyVersion",
      "purgeAfter",
      "createdAt",
      "updatedAt",
      "version",
    ],
    ["publicationEvidence"],
    "Service idempotency document"
  )
  parseSchemaVersion(root.schemaVersion, "Service idempotency schemaVersion")
  if (root.recordType !== "service_gig") {
    throw new PersistenceDocumentError("Service idempotency recordType")
  }
  if (
    typeof root.state !== "string" ||
    !SERVICE_IDEMPOTENCY_STATES.includes(root.state as ServiceIdempotencyState)
  ) {
    throw new PersistenceDocumentError("Service idempotency state")
  }
  const state = root.state as ServiceIdempotencyState
  const leaseExpiresAt = parseNullableDate(
    root.leaseExpiresAt,
    "Service idempotency leaseExpiresAt"
  )
  const reconcileAfter = parseNullableDate(
    root.reconcileAfter,
    "Service idempotency reconcileAfter"
  )
  const purgeAfter = parseNullableDate(
    root.purgeAfter,
    "Service idempotency purgeAfter"
  )
  const safeResponseRef = parseSafeResponseRef(root.safeResponseRef)
  if (
    (state === "IN_PROGRESS" &&
      (leaseExpiresAt === null ||
        reconcileAfter !== null ||
        purgeAfter !== null ||
        safeResponseRef !== null)) ||
    (state === "UNCERTAIN_RECONCILIATION_REQUIRED" &&
      (leaseExpiresAt !== null ||
        reconcileAfter === null ||
        purgeAfter !== null ||
        safeResponseRef !== null)) ||
    ((state === "COMPLETED" ||
      state === "FAILED_RETRYABLE" ||
      state === "FAILED_TERMINAL") &&
      (leaseExpiresAt !== null ||
        reconcileAfter !== null ||
        safeResponseRef === null)) ||
    (state === "FAILED_RETRYABLE" && purgeAfter !== null)
  ) {
    throw new PersistenceDocumentError("Service idempotency retention state")
  }
  const record: ServiceIdempotencyRecord = Object.freeze({
    ...(root.publicationEvidence === undefined
      ? {}
      : {
          publicationEvidence: parsePublicationEvidence(
            root.publicationEvidence
          ),
        }),
    recordId: parseLowercaseUuid(root._id, "Service idempotency recordId"),
    actorUserId: parseInternalOwnerId(
      root.actorUserId,
      "Service idempotency actorUserId"
    ),
    operation: parseCanonicalToken(
      root.operation,
      "Service idempotency operation"
    ),
    targetScopeDigest: parseLowercaseSha256Digest(
      root.targetScopeDigest,
      "Service idempotency targetScopeDigest"
    ),
    keyFingerprint: parseLowercaseSha256Digest(
      root.keyFingerprint,
      "Service idempotency keyFingerprint"
    ),
    requestDigest: parseLowercaseSha256Digest(
      root.requestDigest,
      "Service idempotency requestDigest"
    ),
    reservedResourceId: parseLowercaseUuid(
      root.resourceId,
      "Service idempotency resourceId"
    ),
    safeResponseRef,
    state,
    leaseExpiresAt,
    reconcileAfter,
    retentionPolicyVersion: parseCanonicalToken(
      root.retentionPolicyVersion,
      "Service idempotency retentionPolicyVersion"
    ),
    purgeAfter,
    createdAt: parseDate(root.createdAt, "Service idempotency createdAt"),
    updatedAt: parseDate(root.updatedAt, "Service idempotency updatedAt"),
    version: parsePositiveInteger(root.version, "Service idempotency version"),
  })
  if (
    (record.publicationEvidence !== undefined &&
      (record.operation !== PUBLICATION_OPERATION ||
        record.targetScopeDigest !==
          hashCanonicalJson({
            actorUserId: record.actorUserId,
            operation: PUBLICATION_OPERATION,
            serviceId: record.publicationEvidence.serviceId,
          }).slice(7) ||
        record.requestDigest !==
          hashCanonicalJson({
            operation: PUBLICATION_OPERATION,
            serviceId: record.publicationEvidence.serviceId,
            body: {
              expectedVersion: record.publicationEvidence.expectedVersion,
            },
          }).slice(7) ||
        (record.publicationEvidence.result?.candidate?.publicationId !==
          undefined &&
          record.publicationEvidence.result.candidate.publicationId !==
            record.reservedResourceId) ||
        (record.state === "COMPLETED") !==
          (record.publicationEvidence.result !== null))) ||
    record.updatedAt.getTime() < record.createdAt.getTime() ||
    (record.state === "IN_PROGRESS" &&
      record.leaseExpiresAt!.getTime() <= record.createdAt.getTime()) ||
    (record.safeResponseRef !== null &&
      record.safeResponseRef.resourceId !== record.reservedResourceId) ||
    (record.state === "COMPLETED" &&
      (record.safeResponseRef!.statusCode < 200 ||
        record.safeResponseRef!.statusCode > 299)) ||
    ((record.state === "FAILED_RETRYABLE" ||
      record.state === "FAILED_TERMINAL") &&
      record.safeResponseRef!.statusCode < 400)
  ) {
    throw new PersistenceDocumentError("Service idempotency state")
  }
  const document: ServiceIdempotencyDocument = Object.freeze({
    ...(record.publicationEvidence === undefined
      ? {}
      : { publicationEvidence: record.publicationEvidence }),
    _id: record.recordId,
    schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
    recordType: "service_gig",
    actorUserId: record.actorUserId,
    operation: record.operation,
    targetScopeDigest: record.targetScopeDigest,
    keyFingerprint: record.keyFingerprint,
    requestDigest: record.requestDigest,
    resourceId: record.reservedResourceId,
    safeResponseRef: record.safeResponseRef,
    state: record.state,
    leaseExpiresAt: record.leaseExpiresAt,
    reconcileAfter: record.reconcileAfter,
    retentionPolicyVersion: record.retentionPolicyVersion,
    purgeAfter: record.purgeAfter,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    version: record.version,
  })
  return { document, record }
}

const SERVICE_IDEMPOTENCY_LEASE_DURATION_MS = 15 * 60 * 1_000

export const SERVICE_IDEMPOTENCY_RESOLVED_STATES = [
  "COMPLETED",
  "FAILED_RETRYABLE",
  "FAILED_TERMINAL",
] as const satisfies readonly ServiceIdempotencyResolvedState[]

type ServiceIdempotencyIdentityFilter = Readonly<{
  _id: string
  actorUserId: InternalUserId
  operation: string
  targetScopeDigest: string
  keyFingerprint: string
  requestDigest: string
  resourceId: string
  retentionPolicyVersion: string
  recordType: "service_gig"
}>

function parseIdempotencyClaimIdentity(
  claim: ServiceIdempotencyClaimIdentity
): ServiceIdempotencyIdentityFilter {
  return Object.freeze({
    _id: parseLowercaseUuid(claim.recordId, "Service idempotency recordId"),
    actorUserId: parseInternalOwnerId(
      claim.actorUserId,
      "Service idempotency actorUserId"
    ),
    operation: parseCanonicalToken(
      claim.operation,
      "Service idempotency operation"
    ),
    targetScopeDigest: parseLowercaseSha256Digest(
      claim.targetScopeDigest,
      "Service idempotency targetScopeDigest"
    ),
    keyFingerprint: parseLowercaseSha256Digest(
      claim.keyFingerprint,
      "Service idempotency keyFingerprint"
    ),
    requestDigest: parseLowercaseSha256Digest(
      claim.requestDigest,
      "Service idempotency requestDigest"
    ),
    resourceId: parseLowercaseUuid(
      claim.reservedResourceId,
      "Service idempotency resourceId"
    ),
    retentionPolicyVersion: parseCanonicalToken(
      claim.retentionPolicyVersion,
      "Service idempotency retention policy"
    ),
    recordType: "service_gig",
  })
}

function parseIdempotencyResolvedOutcome(
  input: Readonly<{
    state: unknown
    claim: ServiceIdempotencyClaimIdentity
    safeResponseRef: ServiceSafeResponseRef
    terminalRetention: ServiceIdempotencyTerminalRetention
  }>
): Readonly<{
  state: ServiceIdempotencyResolvedState
  identity: ServiceIdempotencyIdentityFilter
  safeResponseRef: ServiceSafeResponseRef
  purgeAfter: Date | null
}> {
  if (
    typeof input.state !== "string" ||
    !SERVICE_IDEMPOTENCY_RESOLVED_STATES.includes(
      input.state as ServiceIdempotencyResolvedState
    )
  ) {
    throw new PersistenceDocumentError("Service idempotency resolution state")
  }
  const state = input.state as ServiceIdempotencyResolvedState
  const identity = parseIdempotencyClaimIdentity(input.claim)
  const safeResponseRef = parseSafeResponseRef(input.safeResponseRef)
  const retentionPolicyVersion = parseCanonicalToken(
    input.terminalRetention.retentionPolicyVersion,
    "Service idempotency terminal retention policy"
  )
  const purgeAfter = parseNullableDate(
    input.terminalRetention.purgeAfter,
    "Service idempotency terminal purgeAfter"
  )
  if (
    safeResponseRef === null ||
    safeResponseRef.resourceId !== identity.resourceId ||
    retentionPolicyVersion !== identity.retentionPolicyVersion ||
    (state === "COMPLETED" &&
      (safeResponseRef.statusCode < 200 || safeResponseRef.statusCode > 299)) ||
    ((state === "FAILED_RETRYABLE" || state === "FAILED_TERMINAL") &&
      safeResponseRef.statusCode < 400) ||
    (state === "FAILED_RETRYABLE" && purgeAfter !== null)
  ) {
    throw new PersistenceDocumentError("Service idempotency resolution")
  }
  return Object.freeze({
    state,
    identity,
    safeResponseRef,
    purgeAfter,
  })
}

export class ServiceGigIdempotencyRepository {
  private collection() {
    return this.deps.db.collection<ServiceIdempotencyDocument>(
      this.deps.collectionName ?? "unsafe_command_idempotency"
    )
  }

  constructor(
    private readonly deps: Readonly<{
      db: Db
      collectionName?: string
      now?: () => Date
    }>
  ) {}

  async findPublicationClaim(
    context: RepositoryContext,
    input: Readonly<{
      actorUserId: InternalUserId
      keyFingerprint: string
      targetScopeDigest: string
    }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord | null>> {
    try {
      const row = await this.collection().findOne(
        {
          recordType: "service_gig",
          operation: PUBLICATION_OPERATION,
          actorUserId: parseInternalOwnerId(
            input.actorUserId,
            "Publication claim owner"
          ),
          keyFingerprint: parseLowercaseSha256Digest(
            input.keyFingerprint,
            "Publication claim fingerprint"
          ),
        },
        { projection: SERVICE_IDEMPOTENCY_PROJECTION, session: context.session }
      )
      if (!row) return repositorySuccess(null)
      const claim = mapIdempotencyDocument(row).record
      return claim.targetScopeDigest === input.targetScopeDigest
        ? repositorySuccess(claim)
        : repositoryFailure(
            "IDEMPOTENCY_CONFLICT",
            "Publication key scope conflict"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure("UNAVAILABLE", "Publication claim unavailable")
    }
  }

  async findPublicationClaimById(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      recordId: string
      actorUserId: InternalUserId
      serviceId: string
    }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord | null>> {
    assertTransactionalRepositoryContext(context)
    try {
      const row = await this.collection().findOne(
        {
          _id: parseLowercaseUuid(input.recordId, "Publication claim identity"),
        },
        { projection: SERVICE_IDEMPOTENCY_PROJECTION, session: context.session }
      )
      if (!row) return repositorySuccess(null)
      const claim = mapIdempotencyDocument(row).record
      if (
        claim.operation !== PUBLICATION_OPERATION ||
        claim.actorUserId !== input.actorUserId ||
        claim.publicationEvidence?.serviceId !== input.serviceId
      )
        throw new TypeError()
      return repositorySuccess(claim)
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication claim evidence unavailable"
      )
    }
  }

  async findPublicationClaimByReservedPublication(
    context: TransactionalRepositoryContext,
    input: Readonly<{ actorUserId: InternalUserId; publicationId: string }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord | null>> {
    assertTransactionalRepositoryContext(context)
    try {
      const rows = await this.collection()
        .find(
          {
            recordType: "service_gig",
            operation: PUBLICATION_OPERATION,
            actorUserId: parseInternalOwnerId(
              input.actorUserId,
              "Publication claim owner"
            ),
            resourceId: parseLowercaseUuid(
              input.publicationId,
              "Publication identity"
            ),
          },
          {
            projection: SERVICE_IDEMPOTENCY_PROJECTION,
            session: context.session,
          }
        )
        .limit(2)
        .toArray()
      if (rows.length > 1) throw new TypeError()
      return repositorySuccess(
        rows.length === 0 ? null : mapIdempotencyDocument(rows[0]).record
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication claim lineage unavailable"
      )
    }
  }

  /** Snapshot absence proof and this claim CAS jointly fence a late business callback. */
  async resolvePublicationAbsentInTransaction(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      claim: ServiceIdempotencyRecord
      expectedBaselineDigest: string
      now: Date
    }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord>> {
    assertTransactionalRepositoryContext(context)
    try {
      const identity = parseIdempotencyClaimIdentity(input.claim)
      const now = parseDate(input.now, "Publication recovery time")
      if (identity.operation !== PUBLICATION_OPERATION) throw new TypeError()
      const result = await this.collection().findOneAndUpdate(
        {
          ...identity,
          version: input.claim.version,
          "publicationEvidence.baselineDigest": parseSha256(
            input.expectedBaselineDigest,
            "Publication baseline digest"
          ),
          "publicationEvidence.result": null,
          safeResponseRef: null,
          $or: [
            { state: "UNCERTAIN_RECONCILIATION_REQUIRED" },
            { state: "IN_PROGRESS", leaseExpiresAt: { $lte: now } },
          ],
        },
        {
          $set: {
            state: "FAILED_RETRYABLE",
            leaseExpiresAt: null,
            reconcileAfter: null,
            purgeAfter: null,
            updatedAt: now,
            safeResponseRef: {
              resourceType: "service_publication",
              resourceId: identity.resourceId,
              resourceVersion: null,
              statusCode: 503,
            },
          },
          $inc: { version: 1 },
        },
        {
          projection: SERVICE_IDEMPOTENCY_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return result
        ? repositorySuccess(mapIdempotencyDocument(result).record)
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Publication absence resolution conflict"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication absence resolution unavailable"
      )
    }
  }

  async listPublicationReconciliationDue(
    context: RepositoryContext,
    input: Readonly<{ now: Date; afterRecordId?: string; limit: number }>
  ): Promise<RepositoryResult<readonly ServiceIdempotencyRecord[]>> {
    try {
      const now = parseDate(input.now, "Publication recovery time")
      if (
        !Number.isSafeInteger(input.limit) ||
        input.limit < 1 ||
        input.limit > 100
      )
        throw new TypeError()
      const rows = await this.collection()
        .find(
          {
            recordType: "service_gig",
            operation: PUBLICATION_OPERATION,
            ...(input.afterRecordId
              ? {
                  _id: {
                    $gt: parseLowercaseUuid(
                      input.afterRecordId,
                      "Publication recovery cursor"
                    ),
                  },
                }
              : {}),
            $or: [
              {
                state: "UNCERTAIN_RECONCILIATION_REQUIRED",
                reconcileAfter: { $lte: now },
              },
              { state: "IN_PROGRESS", leaseExpiresAt: { $lte: now } },
            ],
          },
          {
            projection: SERVICE_IDEMPOTENCY_PROJECTION,
            session: context.session,
          }
        )
        .sort({ _id: 1 })
        .limit(input.limit)
        .toArray()
      return repositorySuccess(
        Object.freeze(rows.map((row) => mapIdempotencyDocument(row).record))
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Publication recovery queue unavailable"
      )
    }
  }

  async claim(
    context: RepositoryContext,
    input: Omit<
      ServiceIdempotencyRecord,
      | "safeResponseRef"
      | "state"
      | "leaseExpiresAt"
      | "reconcileAfter"
      | "purgeAfter"
      | "createdAt"
      | "updatedAt"
      | "version"
    >
  ): Promise<
    RepositoryResult<{ claimed: boolean; record: ServiceIdempotencyRecord }>
  > {
    if (context.session?.inTransaction()) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service idempotency claim must precede the business transaction"
      )
    }
    let mapped: ReturnType<typeof mapIdempotencyDocument>
    try {
      const now = parseDate(
        this.deps.now?.() ?? new Date(),
        "Service idempotency claim time"
      )
      mapped = mapIdempotencyDocument({
        ...(input.publicationEvidence === undefined
          ? {}
          : { publicationEvidence: input.publicationEvidence }),
        _id: input.recordId,
        schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
        recordType: "service_gig",
        actorUserId: input.actorUserId,
        operation: input.operation,
        targetScopeDigest: input.targetScopeDigest,
        keyFingerprint: input.keyFingerprint,
        requestDigest: input.requestDigest,
        resourceId: input.reservedResourceId,
        safeResponseRef: null,
        state: "IN_PROGRESS",
        leaseExpiresAt: new Date(
          now.getTime() + SERVICE_IDEMPOTENCY_LEASE_DURATION_MS
        ),
        reconcileAfter: null,
        retentionPolicyVersion: input.retentionPolicyVersion,
        purgeAfter: null,
        createdAt: now,
        updatedAt: now,
        version: 1,
      })
      if (
        mapped.record.operation === PUBLICATION_OPERATION &&
        !mapped.record.publicationEvidence
      ) {
        throw new TypeError("Publication claims require a frozen baseline")
      }
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service idempotency claim is invalid"
      )
    }
    try {
      const result = await this.collection().insertOne(mapped.document, {
        session: context.session,
      })
      if (!isAcknowledgedInsertResult(result)) {
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Service idempotency claim outcome is uncertain"
        )
      }
      return repositorySuccess({ claimed: true, record: mapped.record })
    } catch (error) {
      if (!isMongoDuplicateKeyError(error)) {
        try {
          const uncertainExisting = await this.collection().findOne(
            {
              actorUserId: mapped.record.actorUserId,
              operation: mapped.record.operation,
              keyFingerprint: mapped.record.keyFingerprint,
              recordType: "service_gig",
            },
            {
              projection: SERVICE_IDEMPOTENCY_PROJECTION,
              session: context.session,
            }
          )
          if (uncertainExisting) {
            const parsed = mapIdempotencyDocument(uncertainExisting).record
            if (
              parsed.requestDigest === mapped.record.requestDigest &&
              parsed.targetScopeDigest === mapped.record.targetScopeDigest
            ) {
              return repositorySuccess({ claimed: false, record: parsed })
            }
            return repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "Service idempotency key was reused"
            )
          }
        } catch {
          // The exact claim lookup was also unavailable; preserve uncertainty.
        }
        return repositoryFailure(
          "UNCERTAIN_WRITE",
          "Service idempotency claim outcome is uncertain"
        )
      }
      try {
        const existing = await this.collection().findOne(
          {
            actorUserId: mapped.record.actorUserId,
            operation: mapped.record.operation,
            keyFingerprint: mapped.record.keyFingerprint,
            recordType: "service_gig",
          },
          {
            projection: SERVICE_IDEMPOTENCY_PROJECTION,
            session: context.session,
          }
        )
        if (!existing) {
          return repositoryFailure(
            "IDEMPOTENCY_CONFLICT",
            "Service idempotency claim conflict"
          )
        }
        const parsed = mapIdempotencyDocument(existing).record
        if (
          parsed.requestDigest !== mapped.record.requestDigest ||
          parsed.targetScopeDigest !== mapped.record.targetScopeDigest
        ) {
          return repositoryFailure(
            "IDEMPOTENCY_CONFLICT",
            "Service idempotency key was reused"
          )
        }
        return repositorySuccess({ claimed: false, record: parsed })
      } catch {
        return repositoryFailure(
          "UNAVAILABLE",
          "Service idempotency conflict lookup unavailable"
        )
      }
    }
  }

  async completeInTransaction(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      claim: ServiceIdempotencyClaimIdentity
      expectedVersion: number
      safeResponseRef: ServiceSafeResponseRef
      terminalRetention: ServiceIdempotencyTerminalRetention
      publicationEvidence?: PublicationEvidence
    }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord>> {
    assertTransactionalRepositoryContext(context)
    let parsed: ReturnType<typeof parseIdempotencyResolvedOutcome>
    let expectedVersion: number
    let updatedAt: Date
    try {
      parsed = parseIdempotencyResolvedOutcome({
        state: "COMPLETED",
        claim: input.claim,
        safeResponseRef: input.safeResponseRef,
        terminalRetention: input.terminalRetention,
      })
      if (input.claim.operation === PUBLICATION_OPERATION) {
        const evidence = parsePublicationEvidence(input.publicationEvidence)
        if (
          !evidence.result ||
          evidence.result.candidate?.publicationId !==
            input.claim.reservedResourceId
        )
          throw new TypeError()
      } else if (input.publicationEvidence !== undefined) throw new TypeError()
      expectedVersion = parsePositiveInteger(
        input.expectedVersion,
        "Service idempotency version"
      )
      updatedAt = parseDate(
        this.deps.now?.() ?? new Date(),
        "Service idempotency completion time"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service idempotency response is invalid"
      )
    }
    try {
      const result = await this.collection().findOneAndUpdate(
        {
          ...parsed.identity,
          state: "IN_PROGRESS",
          safeResponseRef: null,
          leaseExpiresAt: { $ne: null },
          reconcileAfter: null,
          purgeAfter: null,
          version: expectedVersion,
          ...(input.publicationEvidence
            ? {
                "publicationEvidence.baselineDigest":
                  input.publicationEvidence.baselineDigest,
                "publicationEvidence.result": null,
              }
            : {}),
        },
        {
          $set: {
            state: parsed.state,
            safeResponseRef: parsed.safeResponseRef,
            leaseExpiresAt: null,
            reconcileAfter: null,
            purgeAfter: parsed.purgeAfter,
            updatedAt,
            ...(input.publicationEvidence
              ? {
                  publicationEvidence: parsePublicationEvidence(
                    input.publicationEvidence
                  ),
                }
              : {}),
          },
          $inc: { version: 1 },
        },
        {
          projection: SERVICE_IDEMPOTENCY_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return result
        ? repositorySuccess(mapIdempotencyDocument(result).record)
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Service idempotency completion conflict"
          )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service idempotency completion unavailable"
      )
    }
  }

  async markUnknownCommitForReconciliation(
    context: RepositoryContext,
    input: Readonly<{
      claim: ServiceIdempotencyClaimIdentity
      expectedVersion: number
      reconcileAfter: Date
    }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord>> {
    if (context.session?.inTransaction()) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Unknown commit reconciliation marking must be out of transaction"
      )
    }
    let identity: ServiceIdempotencyIdentityFilter
    let expectedVersion: number
    let reconcileAfter: Date
    let updatedAt: Date
    try {
      identity = parseIdempotencyClaimIdentity(input.claim)
      expectedVersion = parsePositiveInteger(
        input.expectedVersion,
        "Service idempotency version"
      )
      reconcileAfter = parseDate(
        input.reconcileAfter,
        "Service idempotency reconcileAfter"
      )
      updatedAt = parseDate(
        this.deps.now?.() ?? new Date(),
        "Service idempotency reconciliation mark time"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service idempotency reconciliation mark is invalid"
      )
    }
    try {
      const result = await this.collection().findOneAndUpdate(
        {
          ...identity,
          state: "IN_PROGRESS",
          safeResponseRef: null,
          leaseExpiresAt: { $ne: null },
          reconcileAfter: null,
          purgeAfter: null,
          version: expectedVersion,
        },
        {
          $set: {
            state: "UNCERTAIN_RECONCILIATION_REQUIRED",
            safeResponseRef: null,
            leaseExpiresAt: null,
            reconcileAfter,
            purgeAfter: null,
            updatedAt,
          },
          $inc: { version: 1 },
        },
        {
          projection: SERVICE_IDEMPOTENCY_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return result
        ? repositorySuccess(mapIdempotencyDocument(result).record)
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Service idempotency uncertain-state conflict"
          )
    } catch {
      return repositoryFailure(
        "UNCERTAIN_WRITE",
        "Service idempotency reconciliation mark outcome is uncertain"
      )
    }
  }

  async recordKnownFailure(
    context: RepositoryContext,
    input: Readonly<{
      claim: ServiceIdempotencyClaimIdentity
      expectedVersion: number
      state: "FAILED_RETRYABLE" | "FAILED_TERMINAL"
      safeResponseRef: ServiceSafeResponseRef
      terminalRetention: ServiceIdempotencyTerminalRetention
    }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord>> {
    if (context.session?.inTransaction()) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Known idempotency failure must be recorded after transaction abort"
      )
    }
    let parsed: ReturnType<typeof parseIdempotencyResolvedOutcome>
    let expectedVersion: number
    let updatedAt: Date
    try {
      parsed = parseIdempotencyResolvedOutcome(input)
      expectedVersion = parsePositiveInteger(
        input.expectedVersion,
        "Service idempotency version"
      )
      updatedAt = parseDate(
        this.deps.now?.() ?? new Date(),
        "Service idempotency failure time"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service idempotency failure result is invalid"
      )
    }
    try {
      const result = await this.collection().findOneAndUpdate(
        {
          ...parsed.identity,
          state: "IN_PROGRESS",
          safeResponseRef: null,
          leaseExpiresAt: { $ne: null },
          reconcileAfter: null,
          purgeAfter: null,
          version: expectedVersion,
        },
        {
          $set: {
            state: parsed.state,
            safeResponseRef: parsed.safeResponseRef,
            leaseExpiresAt: null,
            reconcileAfter: null,
            purgeAfter: parsed.purgeAfter,
            updatedAt,
          },
          $inc: { version: 1 },
        },
        {
          projection: SERVICE_IDEMPOTENCY_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return result
        ? repositorySuccess(mapIdempotencyDocument(result).record)
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Service idempotency failure-state conflict"
          )
    } catch {
      return repositoryFailure(
        "UNCERTAIN_WRITE",
        "Service idempotency failure outcome is uncertain"
      )
    }
  }

  async reacquireFailedRetryable(
    context: RepositoryContext,
    input: Readonly<{
      claim: ServiceIdempotencyClaimIdentity
      expectedVersion: number
    }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord>> {
    if (context.session?.inTransaction()) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Retryable idempotency reacquisition must precede the transaction"
      )
    }
    let identity: ServiceIdempotencyIdentityFilter
    let expectedVersion: number
    let updatedAt: Date
    let leaseExpiresAt: Date
    try {
      identity = parseIdempotencyClaimIdentity(input.claim)
      expectedVersion = parsePositiveInteger(
        input.expectedVersion,
        "Service idempotency version"
      )
      updatedAt = parseDate(
        this.deps.now?.() ?? new Date(),
        "Service idempotency reacquisition time"
      )
      leaseExpiresAt = new Date(
        updatedAt.getTime() + SERVICE_IDEMPOTENCY_LEASE_DURATION_MS
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service idempotency reacquisition is invalid"
      )
    }
    try {
      const result = await this.collection().findOneAndUpdate(
        {
          ...identity,
          state: "FAILED_RETRYABLE",
          safeResponseRef: { $ne: null },
          leaseExpiresAt: null,
          reconcileAfter: null,
          purgeAfter: null,
          version: expectedVersion,
        },
        {
          $set: {
            state: "IN_PROGRESS",
            safeResponseRef: null,
            leaseExpiresAt,
            reconcileAfter: null,
            purgeAfter: null,
            updatedAt,
          },
          $inc: { version: 1 },
        },
        {
          projection: SERVICE_IDEMPOTENCY_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return result
        ? repositorySuccess(mapIdempotencyDocument(result).record)
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Service idempotency reacquisition conflict"
          )
    } catch {
      return repositoryFailure(
        "UNCERTAIN_WRITE",
        "Service idempotency reacquisition outcome is uncertain"
      )
    }
  }

  async resolveUncertainOutcome(
    context: RepositoryContext,
    input: Readonly<{
      claim: ServiceIdempotencyClaimIdentity
      expectedVersion: number
      state: ServiceIdempotencyResolvedState
      safeResponseRef: ServiceSafeResponseRef
      terminalRetention: ServiceIdempotencyTerminalRetention
    }>
  ): Promise<RepositoryResult<ServiceIdempotencyRecord>> {
    if (context.session?.inTransaction()) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Uncertain idempotency resolution must be out of transaction"
      )
    }
    let parsed: ReturnType<typeof parseIdempotencyResolvedOutcome>
    let expectedVersion: number
    let updatedAt: Date
    try {
      parsed = parseIdempotencyResolvedOutcome(input)
      expectedVersion = parsePositiveInteger(
        input.expectedVersion,
        "Service idempotency version"
      )
      updatedAt = parseDate(
        this.deps.now?.() ?? new Date(),
        "Service idempotency resolution time"
      )
    } catch {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service idempotency resolution is invalid"
      )
    }
    try {
      const result = await this.collection().findOneAndUpdate(
        {
          ...parsed.identity,
          state: "UNCERTAIN_RECONCILIATION_REQUIRED",
          safeResponseRef: null,
          leaseExpiresAt: null,
          reconcileAfter: { $ne: null },
          purgeAfter: null,
          version: expectedVersion,
        },
        {
          $set: {
            state: parsed.state,
            safeResponseRef: parsed.safeResponseRef,
            leaseExpiresAt: null,
            reconcileAfter: null,
            purgeAfter: parsed.purgeAfter,
            updatedAt,
          },
          $inc: { version: 1 },
        },
        {
          projection: SERVICE_IDEMPOTENCY_PROJECTION,
          returnDocument: "after",
          session: context.session,
        }
      )
      return result
        ? repositorySuccess(mapIdempotencyDocument(result).record)
        : repositoryFailure(
            "VERSION_CONFLICT",
            "Service idempotency resolution conflict"
          )
    } catch {
      return repositoryFailure(
        "UNCERTAIN_WRITE",
        "Service idempotency resolution outcome is uncertain"
      )
    }
  }

  async listUncertainForReconciliation(
    context: RepositoryContext,
    input: Readonly<{
      dueAt: Date
      after?: Readonly<{ reconcileAfter: Date; recordId: string }>
      limit?: number
    }>
  ): Promise<RepositoryResult<readonly ServiceIdempotencyRecord[]>> {
    try {
      const dueAt = parseDate(
        input.dueAt,
        "Service idempotency reconciliation dueAt"
      )
      const limit = input.limit ?? 50
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return repositoryFailure(
          "VALIDATION_FAILED",
          "Service idempotency reconciliation limit is invalid"
        )
      }
      const after = input.after
        ? {
            reconcileAfter: parseDate(
              input.after.reconcileAfter,
              "Service idempotency reconciliation cursor"
            ),
            recordId: parseLowercaseUuid(
              input.after.recordId,
              "Service idempotency reconciliation cursor"
            ),
          }
        : null
      const documents = await this.collection()
        .find(
          {
            recordType: "service_gig",
            state: "UNCERTAIN_RECONCILIATION_REQUIRED",
            reconcileAfter: { $lte: dueAt },
            ...(after
              ? {
                  $or: [
                    { reconcileAfter: { $gt: after.reconcileAfter } },
                    {
                      reconcileAfter: after.reconcileAfter,
                      _id: { $gt: after.recordId },
                    },
                  ],
                }
              : {}),
          },
          {
            projection: SERVICE_IDEMPOTENCY_PROJECTION,
            session: context.session,
          }
        )
        .sort({ state: 1, reconcileAfter: 1, _id: 1 })
        .hint("ix_unsafe_command_idempotency_reconcile")
        .limit(limit)
        .toArray()
      return repositorySuccess(
        Object.freeze(
          documents.map((document) => mapIdempotencyDocument(document).record)
        )
      )
    } catch {
      return repositoryFailure(
        "UNAVAILABLE",
        "Service idempotency reconciliation read unavailable"
      )
    }
  }
}

export const SERVICE_MODERATION_ACTIONABLE_STATES = [
  "open",
  "in_review",
  "appealed",
  "reopened",
] as const

export type ServiceModerationActionableState =
  (typeof SERVICE_MODERATION_ACTIONABLE_STATES)[number]

export const SERVICE_PUBLICATION_REVIEW_DECISIONS = [
  "APPROVE",
  "REJECT",
] as const

export type ServicePublicationReviewDecision =
  (typeof SERVICE_PUBLICATION_REVIEW_DECISIONS)[number]

const SERVICE_PUBLICATION_REVIEW_AUTHORITY = Symbol(
  "service-publication-review-authority"
)

export type ServicePublicationReviewAuthority = Readonly<{
  [SERVICE_PUBLICATION_REVIEW_AUTHORITY]: true
  caseId: string
  publicationId: string
  serviceId: string
  reviewerUserId: InternalUserId
  sourceCaseState: ServiceModerationActionableState
  caseState: "actioned"
  caseVersion: number
  decision: ServicePublicationReviewDecision
}>

const servicePublicationReviewAuthorityClaims = new WeakMap<
  ServicePublicationReviewAuthority,
  Readonly<{
    session: ClientSession
    transactionAttemptIdentity: RepositoryTransactionAttemptIdentity
    actorUserId: InternalUserId
    caseId: string
    publicationId: string
    serviceId: string
    reviewerUserId: InternalUserId
    sourceCaseState: ServiceModerationActionableState
    caseVersion: number
    decision: ServicePublicationReviewDecision
  }>
>()

export type ServicePublicationReviewAuthorityExpectation = Readonly<{
  publicationId: string
  serviceId: string
  decision: ServicePublicationReviewDecision
}>

export function assertServicePublicationReviewAuthority(
  context: TransactionalRepositoryContext,
  value: ServicePublicationReviewAuthority,
  expected: ServicePublicationReviewAuthorityExpectation
): void {
  const claims =
    typeof value === "object" && value !== null
      ? servicePublicationReviewAuthorityClaims.get(value)
      : undefined
  if (
    !claims ||
    claims.session !== context.session ||
    claims.transactionAttemptIdentity !== context.transactionAttemptIdentity ||
    claims.actorUserId !== context.actorUserId ||
    value.caseState !== "actioned" ||
    claims.caseId !== value.caseId ||
    claims.publicationId !== value.publicationId ||
    claims.serviceId !== value.serviceId ||
    claims.reviewerUserId !== value.reviewerUserId ||
    value.reviewerUserId !== context.actorUserId ||
    claims.sourceCaseState !== value.sourceCaseState ||
    claims.caseVersion !== value.caseVersion ||
    claims.decision !== value.decision ||
    claims.decision !== expected.decision ||
    claims.publicationId !== expected.publicationId ||
    claims.serviceId !== expected.serviceId
  ) {
    throw new TypeError(
      "Verified Service publication review authority is required"
    )
  }
  parseLowercaseUuid(value.caseId, "Service moderation authority caseId")
  parseLowercaseUuid(
    value.publicationId,
    "Service moderation authority publicationId"
  )
  parseLowercaseUuid(value.serviceId, "Service moderation authority serviceId")
  parseInternalOwnerId(
    value.reviewerUserId,
    "Service moderation authority reviewerUserId"
  )
  parsePositiveInteger(
    value.caseVersion,
    "Service moderation authority caseVersion"
  )
}

const SERVICE_CONTROL_CASE_AUTHORITY = Symbol("service-control-case-authority")

export const SERVICE_CONTROL_CASE_ACTIONS = [
  "ROLLBACK",
  "DISABLE",
  "RESTORE",
] as const

export type ServiceControlCaseAction =
  (typeof SERVICE_CONTROL_CASE_ACTIONS)[number]

export type ServiceControlCaseAuthority = Readonly<{
  [SERVICE_CONTROL_CASE_AUTHORITY]: true
  caseId: string
  targetType: "service_gig" | "service_publication"
  targetId: string
  serviceId: string
  reviewerUserId: InternalUserId
  purpose: "service_suppression" | "emergency_publication_rollback"
  sourceCaseState: Exclude<ServiceModerationActionableState, "appealed">
  caseState: "actioned"
  caseVersion: number
  action: ServiceControlCaseAction
}>

const serviceControlCaseAuthorityClaims = new WeakMap<
  ServiceControlCaseAuthority,
  Readonly<{
    session: ClientSession
    transactionAttemptIdentity: RepositoryTransactionAttemptIdentity
    actorUserId: InternalUserId
    caseId: string
    targetType: "service_gig" | "service_publication"
    targetId: string
    serviceId: string
    reviewerUserId: InternalUserId
    purpose: "service_suppression" | "emergency_publication_rollback"
    sourceCaseState: Exclude<ServiceModerationActionableState, "appealed">
    caseVersion: number
    action: ServiceControlCaseAction
  }>
>()

export type ServiceControlCaseAuthorityExpectation = Readonly<{
  targetType: "service_gig" | "service_publication"
  targetId: string
  serviceId: string
  purpose: "service_suppression" | "emergency_publication_rollback"
  action: ServiceControlCaseAction
}>

export function assertServiceControlCaseAuthority(
  context: TransactionalRepositoryContext,
  value: ServiceControlCaseAuthority,
  expected: ServiceControlCaseAuthorityExpectation
): void {
  const claims =
    typeof value === "object" && value !== null
      ? serviceControlCaseAuthorityClaims.get(value)
      : undefined
  if (
    !claims ||
    claims.session !== context.session ||
    claims.transactionAttemptIdentity !== context.transactionAttemptIdentity ||
    claims.actorUserId !== context.actorUserId ||
    value.caseState !== "actioned" ||
    claims.caseId !== value.caseId ||
    claims.targetType !== value.targetType ||
    claims.targetId !== value.targetId ||
    claims.serviceId !== value.serviceId ||
    claims.reviewerUserId !== value.reviewerUserId ||
    value.reviewerUserId !== context.actorUserId ||
    claims.purpose !== value.purpose ||
    claims.sourceCaseState !== value.sourceCaseState ||
    claims.caseVersion !== value.caseVersion ||
    claims.action !== value.action ||
    claims.targetType !== expected.targetType ||
    claims.targetId !== expected.targetId ||
    claims.serviceId !== expected.serviceId ||
    claims.purpose !== expected.purpose ||
    claims.action !== expected.action
  ) {
    throw new TypeError("Verified Service control case authority is required")
  }
  parseLowercaseUuid(value.caseId, "Service control authority caseId")
  parseLowercaseUuid(value.targetId, "Service control authority targetId")
  parseLowercaseUuid(value.serviceId, "Service control authority serviceId")
  parseInternalOwnerId(
    value.reviewerUserId,
    "Service control authority reviewerUserId"
  )
  parsePositiveInteger(
    value.caseVersion,
    "Service control authority caseVersion"
  )
}

type ServiceModerationCaseDocument = Readonly<{
  _id: string
  schemaVersion: 1
  targetType: "service_gig" | "service_publication"
  targetId: string
  serviceId: string
  purpose:
    | "publication_review"
    | "service_suppression"
    | "emergency_publication_rollback"
  state: ServiceModerationActionableState | "actioned" | "closed"
  openTargetSlot: "active" | null
  assigneeUserId: InternalUserId | null
  priority: number
  decisionCode:
    ServicePublicationReviewDecision | ServiceControlCaseAction | null
  decisionReasonCode: string | null
  decisionActorUserId: InternalUserId | null
  decisionAt: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
  deletionState: string
  deletedAt: Date | null
  retentionClass: string
  retentionPolicyVersion: string
  legalHold: ServiceRetentionEnvelope["legalHold"]
  purgeAfter: Date | null
}>

export type CreateServiceModerationCaseInput = Readonly<{
  caseId: string
  publicationId: string
  serviceId: string
  priority: number
  retention: ServiceRetentionEnvelope
}>

export class ServiceModerationCaseRepository {
  constructor(
    private readonly deps: Readonly<{
      db: Db
      collectionName?: string
      now?: () => Date
    }>
  ) {}

  private collection() {
    return this.deps.db.collection<ServiceModerationCaseDocument>(
      this.deps.collectionName ?? "moderation_cases"
    )
  }

  async insertOpenCase(
    context: TransactionalRepositoryContext,
    input: CreateServiceModerationCaseInput
  ): Promise<RepositoryResult<{ caseId: string; version: number }>> {
    assertTransactionalRepositoryContext(context)
    const now = this.deps.now?.() ?? new Date()
    const retention = parseServiceRetentionEnvelope(
      input.retention,
      "Service moderation retention"
    )
    const document: ServiceModerationCaseDocument = Object.freeze({
      _id: parseLowercaseUuid(input.caseId, "Service moderation caseId"),
      schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
      targetType: "service_publication",
      targetId: parseLowercaseUuid(
        input.publicationId,
        "Service moderation publicationId"
      ),
      serviceId: parseLowercaseUuid(
        input.serviceId,
        "Service moderation serviceId"
      ),
      purpose: "publication_review",
      state: "open",
      openTargetSlot: "active",
      assigneeUserId: null,
      priority: parseSafeInteger(input.priority, "Service moderation priority"),
      decisionCode: null,
      decisionReasonCode: null,
      decisionActorUserId: null,
      decisionAt: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
      deletionState: retention.deletionState,
      deletedAt: retention.deletedAt,
      retentionClass: retention.retentionClass,
      retentionPolicyVersion: retention.retentionPolicyVersion,
      legalHold: retention.legalHold,
      purgeAfter: retention.purgeAfter,
    })
    if (retention.deletionState !== "active" || retention.deletedAt !== null) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service moderation case retention is not active"
      )
    }
    try {
      await this.collection().insertOne(document, { session: context.session })
      return repositorySuccess({ caseId: document._id, version: 1 })
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return isMongoDuplicateKeyError(error)
        ? repositoryFailure(
            "STATE_CONFLICT",
            "Service publication already has an open case"
          )
        : repositoryFailure(
            "UNAVAILABLE",
            "Service moderation case insert unavailable"
          )
    }
  }

  async decidePublicationReviewCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      caseId: string
      publicationId: string
      serviceId: string
      expectedVersion: number
      expectedState: ServiceModerationActionableState
      decision: ServicePublicationReviewDecision
      reviewerUserId: InternalUserId
      reasonCode: string
    }>
  ): Promise<RepositoryResult<ServicePublicationReviewAuthority>> {
    assertTransactionalRepositoryContext(context)
    if (
      !SERVICE_MODERATION_ACTIONABLE_STATES.includes(input.expectedState) ||
      !SERVICE_PUBLICATION_REVIEW_DECISIONS.includes(input.decision)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service moderation decision is invalid"
      )
    }
    const caseId = parseLowercaseUuid(input.caseId, "Service moderation caseId")
    const publicationId = parseLowercaseUuid(
      input.publicationId,
      "Service moderation publicationId"
    )
    const serviceId = parseLowercaseUuid(
      input.serviceId,
      "Service moderation serviceId"
    )
    const reviewerUserId = parseInternalOwnerId(
      input.reviewerUserId,
      "Service moderation reviewerUserId"
    )
    const actorUserId = parseInternalOwnerId(
      context.actorUserId,
      "Service moderation actorUserId"
    )
    if (reviewerUserId !== actorUserId) {
      return repositoryFailure(
        "FORBIDDEN",
        "Service moderation reviewer is not authorized"
      )
    }
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service moderation expectedVersion"
    )
    const reasonCode = parseCanonicalToken(
      input.reasonCode,
      "Service moderation reasonCode"
    )
    const decisionAt = parseDate(
      this.deps.now?.() ?? new Date(),
      "Service moderation decisionAt"
    )
    let result: ServiceModerationCaseDocument | null
    try {
      result = await this.collection().findOneAndUpdate(
        {
          _id: caseId,
          targetType: "service_publication",
          targetId: publicationId,
          serviceId,
          purpose: "publication_review",
          state: input.expectedState,
          openTargetSlot: "active",
          assigneeUserId: reviewerUserId,
          version: expectedVersion,
          deletionState: "active",
          deletedAt: null,
        },
        {
          $set: {
            state: "actioned",
            openTargetSlot: null,
            decisionCode: input.decision,
            decisionReasonCode: reasonCode,
            decisionActorUserId: reviewerUserId,
            decisionAt,
            updatedAt: decisionAt,
          },
          $inc: { version: 1 },
        },
        { returnDocument: "after", session: context.session }
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service moderation decision unavailable"
      )
    }
    if (!result) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Service moderation case conflict"
      )
    }
    const caseVersion = parsePositiveInteger(
      result.version,
      "Service moderation decided caseVersion"
    )
    if (
      result._id !== caseId ||
      result.targetId !== publicationId ||
      result.serviceId !== serviceId ||
      result.state !== "actioned" ||
      result.openTargetSlot !== null ||
      result.decisionCode !== input.decision ||
      result.decisionActorUserId !== reviewerUserId ||
      caseVersion !== expectedVersion + 1
    ) {
      return repositoryFailure(
        "UNAVAILABLE",
        "Service moderation decision result is invalid"
      )
    }
    const authority = Object.freeze({
      caseId,
      publicationId,
      serviceId,
      reviewerUserId,
      sourceCaseState: input.expectedState,
      caseState: "actioned" as const,
      caseVersion,
      decision: input.decision,
    }) as ServicePublicationReviewAuthority
    servicePublicationReviewAuthorityClaims.set(
      authority,
      Object.freeze({
        session: context.session,
        transactionAttemptIdentity: context.transactionAttemptIdentity,
        actorUserId,
        caseId,
        publicationId,
        serviceId,
        reviewerUserId,
        sourceCaseState: input.expectedState,
        caseVersion,
        decision: input.decision,
      })
    )
    return repositorySuccess(authority)
  }

  async decideServiceControlCaseCas(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      caseId: string
      serviceId: string
      expectedVersion: number
      expectedState: ServiceModerationActionableState
      reviewerUserId: InternalUserId
      reasonCode: string
    }> &
      (
        | Readonly<{
            action: "ROLLBACK"
            targetPublicationId: string
          }>
        | Readonly<{
            action: "DISABLE" | "RESTORE"
          }>
      )
  ): Promise<RepositoryResult<ServiceControlCaseAuthority>> {
    assertTransactionalRepositoryContext(context)
    if (
      input.expectedState === "appealed" ||
      !SERVICE_MODERATION_ACTIONABLE_STATES.includes(input.expectedState) ||
      !SERVICE_CONTROL_CASE_ACTIONS.includes(input.action)
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service control case decision is invalid"
      )
    }
    const caseId = parseLowercaseUuid(input.caseId, "Service control caseId")
    const serviceId = parseLowercaseUuid(
      input.serviceId,
      "Service control serviceId"
    )
    const reviewerUserId = parseInternalOwnerId(
      input.reviewerUserId,
      "Service control reviewerUserId"
    )
    const actorUserId = parseInternalOwnerId(
      context.actorUserId,
      "Service control actorUserId"
    )
    if (reviewerUserId !== actorUserId) {
      return repositoryFailure(
        "FORBIDDEN",
        "Service control reviewer is not authorized"
      )
    }
    const expectedVersion = parsePositiveInteger(
      input.expectedVersion,
      "Service control expectedVersion"
    )
    const reasonCode = parseCanonicalToken(
      input.reasonCode,
      "Service control reasonCode"
    )
    const decisionAt = parseDate(
      this.deps.now?.() ?? new Date(),
      "Service control decisionAt"
    )
    const isRollback = input.action === "ROLLBACK"
    const targetType = isRollback
      ? ("service_publication" as const)
      : ("service_gig" as const)
    const targetId = isRollback
      ? parseLowercaseUuid(
          input.targetPublicationId,
          "Service control targetPublicationId"
        )
      : serviceId
    const purpose = isRollback
      ? ("emergency_publication_rollback" as const)
      : ("service_suppression" as const)
    let result: ServiceModerationCaseDocument | null
    try {
      result = await this.collection().findOneAndUpdate(
        {
          _id: caseId,
          targetType,
          targetId,
          serviceId,
          purpose,
          state: input.expectedState,
          openTargetSlot: "active",
          assigneeUserId: reviewerUserId,
          version: expectedVersion,
          deletionState: "active",
          deletedAt: null,
        },
        {
          $set: {
            state: "actioned",
            openTargetSlot: null,
            decisionCode: input.action,
            decisionReasonCode: reasonCode,
            decisionActorUserId: reviewerUserId,
            decisionAt,
            updatedAt: decisionAt,
          },
          $inc: { version: 1 },
        },
        { returnDocument: "after", session: context.session }
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "UNAVAILABLE",
        "Service control case decision unavailable"
      )
    }
    if (!result) {
      return repositoryFailure(
        "VERSION_CONFLICT",
        "Service control case conflict"
      )
    }
    const caseVersion = parsePositiveInteger(
      result.version,
      "Service control decided caseVersion"
    )
    if (
      result._id !== caseId ||
      result.targetType !== targetType ||
      result.targetId !== targetId ||
      result.serviceId !== serviceId ||
      result.purpose !== purpose ||
      result.state !== "actioned" ||
      result.openTargetSlot !== null ||
      result.decisionCode !== input.action ||
      result.decisionActorUserId !== reviewerUserId ||
      caseVersion !== expectedVersion + 1
    ) {
      return repositoryFailure(
        "UNAVAILABLE",
        "Service control case decision result is invalid"
      )
    }
    const authority = Object.freeze({
      caseId,
      targetType,
      targetId,
      serviceId,
      reviewerUserId,
      purpose,
      sourceCaseState: input.expectedState,
      caseState: "actioned" as const,
      caseVersion,
      action: input.action,
    }) as ServiceControlCaseAuthority
    serviceControlCaseAuthorityClaims.set(
      authority,
      Object.freeze({
        session: context.session,
        transactionAttemptIdentity: context.transactionAttemptIdentity,
        actorUserId,
        caseId,
        targetType,
        targetId,
        serviceId,
        reviewerUserId,
        purpose,
        sourceCaseState: input.expectedState,
        caseVersion,
        action: input.action,
      })
    )
    return repositorySuccess(authority)
  }
}
