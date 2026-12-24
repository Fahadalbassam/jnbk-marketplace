import "server-only"

import { isDeepStrictEqual } from "node:util"

import {
  SERVICE_GIG_PUBLICATION_DISPOSITIONS,
  type ServiceGigPublicationDisposition,
} from "@/lib/domain/services/gigs/lifecycle"
import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import {
  SIGNED_INT64_MAX,
  type PricingPolicy,
} from "@/lib/domain/services/gigs/money"
import {
  normalizeDraftContent,
  normalizeMoneyAndAssertContentConsistency,
} from "@/lib/domain/services/gigs/snapshot-content"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { parseServiceGigImmutableSnapshotV2 } from "@/lib/domain/services/gigs/snapshot"
import { normalizeSchemaSnapshot } from "@/lib/domain/services/gigs/snapshot-schema"
import {
  normalizeBeneficiaryPublicationAuthoritySnapshot,
  normalizeGovernedMediaReference,
  normalizeProviderCapabilitySnapshot,
  normalizeProviderPublicSnapshot,
  normalizeUtcTimestamp,
} from "@/lib/domain/services/gigs/snapshot-authorities"
import type {
  CanonicalStoredServiceMoney,
  GovernedMediaReference,
  ProviderCapabilitySnapshot,
  ProviderPublicSnapshot,
  ResolvedServiceGigSchemaSnapshot,
  ServiceGigDraftContent,
  ServiceGigImmutableSnapshot,
  ServiceGigImmutableSnapshotV2,
  ServiceGigSnapshotInput,
} from "@/lib/domain/services/gigs/types"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  parseCanonicalInt64String,
  parseCanonicalToken,
  parseDate,
  parseInternalOwnerId,
  parseLowercaseUuid,
  parseNullableDate,
  parsePositiveInteger,
  parseSafeInteger,
  parseSchemaVersion,
  parseServiceGigReleaseRefs,
  parseServiceRetentionEnvelope,
  parseSha256,
  PersistenceDocumentError,
  readPersistenceRecord,
  SERVICE_PERSISTENCE_SCHEMA_VERSION,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"

export type ServicePublicationDispositionEnvelope = Readonly<{
  dispositionState: ServiceGigPublicationDisposition
  dispositionVersion: number
  submittedAt: Date
  activatedAt: Date | null
  lastActivatedAt: Date | null
  rejectedAt: Date | null
  withdrawnAt: Date | null
  supersededAt: Date | null
  dispositionReasonCode: string | null
}>

export type ServicePublicationRecord = Readonly<{
  publicationId: string
  serviceId: string
  ownerUserId: InternalUserId
  providerProfileId: string
  revision: number
  sourceDraftVersion: number
  createdAt: Date
  snapshot: ServiceGigImmutableSnapshot
  disposition: ServicePublicationDispositionEnvelope
  retention: ServiceRetentionEnvelope
}>

/** Unversioned records remain the historical schema-v1 application contract. */
export type ServicePublicationRecordV1 = ServicePublicationRecord

export type ServicePublicationRecordV2 = Readonly<
  Omit<ServicePublicationRecordV1, "snapshot"> & {
    snapshot: ServiceGigImmutableSnapshotV2
  }
>

export type PersistedServicePublicationRecord =
  ServicePublicationRecordV1 | ServicePublicationRecordV2

export type ServicePublicationDocument = Readonly<{
  _id: string
  schemaVersion: 1
  serviceId: string
  ownerUserId: InternalUserId
  providerProfileId: string
  revision: number
  sourceDraftVersion: number
  createdAt: Date
  snapshot: ServiceGigImmutableSnapshot
  dispositionState: ServiceGigPublicationDisposition
  dispositionVersion: number
  submittedAt: Date
  activatedAt: Date | null
  lastActivatedAt: Date | null
  rejectedAt: Date | null
  withdrawnAt: Date | null
  supersededAt: Date | null
  dispositionReasonCode: string | null
  deletionState: string
  deletedAt: Date | null
  retentionClass: string
  retentionPolicyVersion: string
  legalHold: ServiceRetentionEnvelope["legalHold"]
  purgeAfter: Date | null
}>

/** Unversioned documents remain the historical schema-v1 storage contract. */
export type ServicePublicationDocumentV1 = ServicePublicationDocument

export type ServicePublicationDocumentV2 = Readonly<
  Omit<ServicePublicationDocumentV1, "schemaVersion" | "snapshot"> & {
    schemaVersion: 2
    snapshot: ServiceGigImmutableSnapshotV2
  }
>

export type PersistedServicePublicationDocument =
  ServicePublicationDocumentV1 | ServicePublicationDocumentV2

export const SERVICE_PUBLICATION_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  serviceId: 1,
  ownerUserId: 1,
  providerProfileId: 1,
  revision: 1,
  sourceDraftVersion: 1,
  createdAt: 1,
  snapshot: 1,
  dispositionState: 1,
  dispositionVersion: 1,
  submittedAt: 1,
  activatedAt: 1,
  lastActivatedAt: 1,
  rejectedAt: 1,
  withdrawnAt: 1,
  supersededAt: 1,
  dispositionReasonCode: 1,
  deletionState: 1,
  deletedAt: 1,
  retentionClass: 1,
  retentionPolicyVersion: 1,
  legalHold: 1,
  purgeAfter: 1,
} as const satisfies Record<keyof ServicePublicationDocument, 1>

/** Same exact fields for strict v1/v2 discriminator-first reads. */
export const SERVICE_PUBLICATION_READ_PROJECTION =
  SERVICE_PUBLICATION_PROJECTION satisfies Record<
    keyof PersistedServicePublicationDocument,
    1
  >

function parseCanonicalMoney(
  value: unknown,
  label: string
): CanonicalStoredServiceMoney {
  const record = readPersistenceRecord(
    value,
    [
      "currencyCode",
      "amountMinor",
      "minorUnitExponent",
      "pricingPolicyVersion",
    ],
    [],
    label
  )
  if (
    typeof record.currencyCode !== "string" ||
    !/^[A-Z]{3}$/u.test(record.currencyCode)
  ) {
    throw new PersistenceDocumentError(`${label}.currencyCode`)
  }
  const exponent = parseSafeInteger(
    record.minorUnitExponent,
    `${label}.minorUnitExponent`
  )
  if (exponent > 18) {
    throw new PersistenceDocumentError(`${label}.minorUnitExponent`)
  }
  return Object.freeze({
    currencyCode: record.currencyCode,
    amountMinor: parseCanonicalInt64String(
      record.amountMinor,
      `${label}.amountMinor`
    ),
    minorUnitExponent: exponent,
    pricingPolicyVersion: parseCanonicalToken(
      record.pricingPolicyVersion,
      `${label}.pricingPolicyVersion`
    ),
  })
}

function validateSnapshotMoneyConsistency(
  normalizedMoney: readonly CanonicalStoredServiceMoney[],
  content: ServiceGigDraftContent,
  schema: ResolvedServiceGigSchemaSnapshot,
  providerProfileId: string
): readonly CanonicalStoredServiceMoney[] {
  const exponentByCurrency = new Map<string, number>()
  for (const money of normalizedMoney) {
    const priorExponent = exponentByCurrency.get(money.currencyCode)
    if (
      priorExponent !== undefined &&
      priorExponent !== money.minorUnitExponent
    ) {
      throw new PersistenceDocumentError("Service publication normalized money")
    }
    exponentByCurrency.set(money.currencyCode, money.minorUnitExponent)
  }

  // Historical policy bodies are not duplicated in the immutable snapshot.
  // This permissive verifier delegates canonical reference/amount matching to
  // the domain validator without claiming to re-authorize historical bounds.
  const consistencyPolicy: PricingPolicy = Object.freeze({
    version: schema.pricingPolicyVersion,
    iso4217MetadataVersion: "snapshot-consistency-v1",
    approvalStatus: "approved",
    compatibleEnvironments: Object.freeze(["test"] as const),
    roundingRule: "reject-inexact",
    currencies: Object.freeze(
      [...exponentByCurrency].map(([currencyCode, minorUnitExponent]) =>
        Object.freeze({
          currencyCode,
          minorUnitExponent,
          minimumMinor: BigInt(0),
          maximumMinor: SIGNED_INT64_MAX,
          allowZero: true,
          allowNegative: false,
        })
      )
    ),
    scopedBounds: Object.freeze([]),
  })
  try {
    return Object.freeze(
      normalizeMoneyAndAssertContentConsistency(
        normalizedMoney,
        content,
        schema,
        consistencyPolicy,
        "test",
        {
          command: "submit-publication",
          categoryKey: schema.category.key,
          providerProfileId,
        }
      ).map((money) => Object.freeze({ ...money }))
    )
  } catch {
    throw new PersistenceDocumentError("Service publication normalized money")
  }
}

function parseImmutableSnapshotV1(value: unknown): ServiceGigImmutableSnapshot {
  const root = readPersistenceRecord(
    value,
    [
      "canonicalizationVersion",
      "hashAlgorithm",
      "resolvedSchemaSnapshotHash",
      "publicationSnapshotHash",
      "snapshot",
    ],
    [],
    "Service publication immutable snapshot"
  )
  if (
    root.canonicalizationVersion !== "jnbk-json-c14n-v1" ||
    root.hashAlgorithm !== "sha256"
  ) {
    throw new PersistenceDocumentError("Service publication hash authority")
  }
  const snapshotRoot = readPersistenceRecord(
    root.snapshot,
    [
      "serviceId",
      "publicationId",
      "revision",
      "sourceDraftVersion",
      "releaseRefs",
      "resolvedSchemaSnapshot",
      "content",
      "normalizedMoney",
      "mediaBindings",
      "providerPublicSnapshot",
      "providerCapabilitySnapshot",
      "beneficiaryPublicationAuthority",
      "createdAt",
    ],
    [],
    "Service publication snapshot content"
  )
  let schema: ResolvedServiceGigSchemaSnapshot
  let content: ServiceGigDraftContent
  let mediaBindings: readonly GovernedMediaReference[]
  let providerPublicSnapshot: ProviderPublicSnapshot
  let providerCapabilitySnapshot: ProviderCapabilitySnapshot
  let beneficiaryPublicationAuthority: ReturnType<
    typeof normalizeBeneficiaryPublicationAuthoritySnapshot
  >
  try {
    schema = normalizeSchemaSnapshot(snapshotRoot.resolvedSchemaSnapshot)
    content = normalizeDraftContent(snapshotRoot.content, schema)
    if (!Array.isArray(snapshotRoot.mediaBindings)) {
      throw new TypeError("invalid media")
    }
    mediaBindings = Object.freeze(
      snapshotRoot.mediaBindings.map((item) =>
        normalizeGovernedMediaReference(item)
      )
    )
    providerPublicSnapshot = normalizeProviderPublicSnapshot(
      snapshotRoot.providerPublicSnapshot
    )
    providerCapabilitySnapshot = normalizeProviderCapabilitySnapshot(
      snapshotRoot.providerCapabilitySnapshot
    )
    beneficiaryPublicationAuthority =
      normalizeBeneficiaryPublicationAuthoritySnapshot(
        snapshotRoot.beneficiaryPublicationAuthority
      )
  } catch {
    throw new PersistenceDocumentError("Service publication snapshot content")
  }
  if (!Array.isArray(snapshotRoot.normalizedMoney)) {
    throw new PersistenceDocumentError("Service publication normalized money")
  }
  const parsedNormalizedMoney = Object.freeze(
    snapshotRoot.normalizedMoney.map((item, index) =>
      parseCanonicalMoney(item, `Service publication money[${index}]`)
    )
  )
  if (
    parsedNormalizedMoney.length !==
    content.packages.length + content.extras.length
  ) {
    throw new PersistenceDocumentError("Service publication normalized money")
  }
  const normalizedMoney = validateSnapshotMoneyConsistency(
    parsedNormalizedMoney,
    content,
    schema,
    providerPublicSnapshot.providerProfileId
  )
  const releaseRefs = parseServiceGigReleaseRefs(
    snapshotRoot.releaseRefs,
    "Service publication releaseRefs"
  )
  const snapshot: ServiceGigSnapshotInput = cloneAndDeepFreeze({
    serviceId: parseLowercaseUuid(
      snapshotRoot.serviceId,
      "Service publication snapshot serviceId"
    ),
    publicationId: parseLowercaseUuid(
      snapshotRoot.publicationId,
      "Service publication snapshot publicationId"
    ),
    revision: parsePositiveInteger(
      snapshotRoot.revision,
      "Service publication snapshot revision"
    ),
    sourceDraftVersion: parsePositiveInteger(
      snapshotRoot.sourceDraftVersion,
      "Service publication snapshot sourceDraftVersion"
    ),
    releaseRefs,
    resolvedSchemaSnapshot: schema,
    content,
    normalizedMoney,
    mediaBindings,
    providerPublicSnapshot,
    providerCapabilitySnapshot,
    beneficiaryPublicationAuthority,
    createdAt: normalizeUtcTimestamp(
      snapshotRoot.createdAt,
      "Service publication snapshot createdAt"
    ),
  })
  if (
    snapshot.providerPublicSnapshot.providerProfileId !==
      snapshot.providerCapabilitySnapshot.providerProfileId ||
    Date.parse(snapshot.beneficiaryPublicationAuthority.decidedAt) >
      Date.parse(snapshot.createdAt) ||
    snapshot.mediaBindings.length !== snapshot.content.mediaUploadIds.length ||
    snapshot.mediaBindings.some(
      (media, index) =>
        media.parentId !== snapshot.serviceId ||
        media.uploadId !== snapshot.content.mediaUploadIds[index]
    )
  ) {
    throw new PersistenceDocumentError("Service publication snapshot identity")
  }
  try {
    if (!isDeepStrictEqual(snapshotRoot, snapshot)) {
      throw new TypeError("noncanonical snapshot")
    }
  } catch {
    throw new PersistenceDocumentError(
      "Service publication snapshot canonical form"
    )
  }
  const resolvedSchemaSnapshotHash = parseSha256(
    root.resolvedSchemaSnapshotHash,
    "Service publication resolved schema hash"
  )
  const publicationSnapshotHash = parseSha256(
    root.publicationSnapshotHash,
    "Service publication snapshot hash"
  )
  if (
    hashCanonicalJson(snapshot.resolvedSchemaSnapshot) !==
      resolvedSchemaSnapshotHash ||
    hashCanonicalJson({ ...snapshot, resolvedSchemaSnapshotHash }) !==
      publicationSnapshotHash
  ) {
    throw new PersistenceDocumentError("Service publication snapshot hash")
  }
  return cloneAndDeepFreeze({
    canonicalizationVersion: "jnbk-json-c14n-v1",
    hashAlgorithm: "sha256",
    resolvedSchemaSnapshotHash,
    publicationSnapshotHash,
    snapshot,
  })
}

function parseDisposition(
  root: Record<string, unknown>
): ServicePublicationDispositionEnvelope {
  if (
    typeof root.dispositionState !== "string" ||
    !SERVICE_GIG_PUBLICATION_DISPOSITIONS.includes(
      root.dispositionState as ServiceGigPublicationDisposition
    )
  ) {
    throw new PersistenceDocumentError("Service publication dispositionState")
  }
  const state = root.dispositionState as ServiceGigPublicationDisposition
  const activatedAt = parseNullableDate(
    root.activatedAt,
    "Service publication activatedAt"
  )
  const lastActivatedAt = parseNullableDate(
    root.lastActivatedAt,
    "Service publication lastActivatedAt"
  )
  const rejectedAt = parseNullableDate(
    root.rejectedAt,
    "Service publication rejectedAt"
  )
  const withdrawnAt = parseNullableDate(
    root.withdrawnAt,
    "Service publication withdrawnAt"
  )
  const supersededAt = parseNullableDate(
    root.supersededAt,
    "Service publication supersededAt"
  )
  const reason =
    root.dispositionReasonCode === null
      ? null
      : parseCanonicalToken(
          root.dispositionReasonCode,
          "Service publication dispositionReasonCode"
        )
  const invalid =
    (state === "PENDING_MODERATION" &&
      (reason !== null ||
        [
          activatedAt,
          lastActivatedAt,
          rejectedAt,
          withdrawnAt,
          supersededAt,
        ].some((item) => item !== null))) ||
    (state === "ACTIVE" &&
      (activatedAt === null ||
        lastActivatedAt === null ||
        rejectedAt !== null ||
        withdrawnAt !== null)) ||
    (state === "REJECTED" &&
      (rejectedAt === null ||
        reason === null ||
        activatedAt !== null ||
        lastActivatedAt !== null ||
        withdrawnAt !== null ||
        supersededAt !== null)) ||
    (state === "WITHDRAWN" &&
      (withdrawnAt === null ||
        reason === null ||
        activatedAt !== null ||
        lastActivatedAt !== null ||
        rejectedAt !== null ||
        supersededAt !== null)) ||
    (state === "SUPERSEDED" &&
      (supersededAt === null ||
        activatedAt === null ||
        lastActivatedAt === null ||
        reason === null ||
        rejectedAt !== null ||
        withdrawnAt !== null))
  if (invalid) {
    throw new PersistenceDocumentError("Service publication disposition")
  }
  return Object.freeze({
    dispositionState: state,
    dispositionVersion: parsePositiveInteger(
      root.dispositionVersion,
      "Service publication dispositionVersion"
    ),
    submittedAt: parseDate(root.submittedAt, "Service publication submittedAt"),
    activatedAt,
    lastActivatedAt,
    rejectedAt,
    withdrawnAt,
    supersededAt,
    dispositionReasonCode: reason,
  })
}

const SERVICE_PUBLICATION_DOCUMENT_KEYS = Object.freeze([
  "_id",
  "schemaVersion",
  "serviceId",
  "ownerUserId",
  "providerProfileId",
  "revision",
  "sourceDraftVersion",
  "createdAt",
  "snapshot",
  "dispositionState",
  "dispositionVersion",
  "submittedAt",
  "activatedAt",
  "lastActivatedAt",
  "rejectedAt",
  "withdrawnAt",
  "supersededAt",
  "dispositionReasonCode",
  "deletionState",
  "deletedAt",
  "retentionClass",
  "retentionPolicyVersion",
  "legalHold",
  "purgeAfter",
] as const)

function parseDocumentForSchema(
  value: unknown,
  schemaVersion: 1
): {
  document: ServicePublicationDocumentV1
  record: ServicePublicationRecordV1
}
function parseDocumentForSchema(
  value: unknown,
  schemaVersion: 2
): {
  document: ServicePublicationDocumentV2
  record: ServicePublicationRecordV2
}
function parseDocumentForSchema(
  value: unknown,
  schemaVersion: 1 | 2
): {
  document: PersistedServicePublicationDocument
  record: PersistedServicePublicationRecord
} {
  const root = readPersistenceRecord(
    value,
    SERVICE_PUBLICATION_DOCUMENT_KEYS,
    [],
    "Service publication document"
  )
  if (schemaVersion === 1) {
    parseSchemaVersion(root.schemaVersion, "Service publication schemaVersion")
  } else if (root.schemaVersion !== 2) {
    throw new PersistenceDocumentError("Service publication schemaVersion")
  }
  const publicationId = parseLowercaseUuid(
    root._id,
    "Service publication publicationId"
  )
  const serviceId = parseLowercaseUuid(
    root.serviceId,
    "Service publication serviceId"
  )
  const providerProfileId = parseLowercaseUuid(
    root.providerProfileId,
    "Service publication providerProfileId"
  )
  const ownerUserId = parseInternalOwnerId(
    root.ownerUserId,
    "Service publication ownerUserId"
  )
  const revision = parsePositiveInteger(
    root.revision,
    "Service publication revision"
  )
  const sourceDraftVersion = parsePositiveInteger(
    root.sourceDraftVersion,
    "Service publication sourceDraftVersion"
  )
  const createdAt = parseDate(root.createdAt, "Service publication createdAt")
  let parsedSnapshot:
    | Readonly<{ schemaVersion: 1; value: ServiceGigImmutableSnapshot }>
    | Readonly<{ schemaVersion: 2; value: ServiceGigImmutableSnapshotV2 }>
  try {
    parsedSnapshot =
      schemaVersion === 1
        ? { schemaVersion: 1, value: parseImmutableSnapshotV1(root.snapshot) }
        : {
            schemaVersion: 2,
            value: parseServiceGigImmutableSnapshotV2(root.snapshot),
          }
  } catch (error) {
    if (error instanceof PersistenceDocumentError) throw error
    throw new PersistenceDocumentError("Service publication immutable snapshot")
  }
  const snapshot = parsedSnapshot.value
  if (
    snapshot.snapshot.publicationId !== publicationId ||
    snapshot.snapshot.serviceId !== serviceId ||
    snapshot.snapshot.revision !== revision ||
    snapshot.snapshot.sourceDraftVersion !== sourceDraftVersion ||
    snapshot.snapshot.providerPublicSnapshot.providerProfileId !==
      providerProfileId ||
    snapshot.snapshot.providerCapabilitySnapshot.providerProfileId !==
      providerProfileId ||
    (parsedSnapshot.schemaVersion === 2 &&
      (parsedSnapshot.value.snapshot.ownerUserId !== ownerUserId ||
        parsedSnapshot.value.snapshot.providerProfileId !==
          providerProfileId)) ||
    snapshot.snapshot.createdAt !== createdAt.toISOString()
  ) {
    throw new PersistenceDocumentError("Service publication root identity")
  }
  const disposition = parseDisposition(root)
  if (
    disposition.submittedAt.getTime() < createdAt.getTime() ||
    (disposition.dispositionState === "PENDING_MODERATION" &&
      disposition.dispositionVersion !== 1) ||
    [
      disposition.activatedAt,
      disposition.lastActivatedAt,
      disposition.rejectedAt,
      disposition.withdrawnAt,
      disposition.supersededAt,
    ].some(
      (timestamp) =>
        timestamp !== null &&
        timestamp.getTime() < disposition.submittedAt.getTime()
    ) ||
    (disposition.activatedAt !== null &&
      disposition.lastActivatedAt !== null &&
      disposition.lastActivatedAt.getTime() <
        disposition.activatedAt.getTime()) ||
    (disposition.dispositionState === "SUPERSEDED" &&
      disposition.lastActivatedAt !== null &&
      disposition.supersededAt !== null &&
      disposition.supersededAt.getTime() <
        disposition.lastActivatedAt.getTime())
  ) {
    throw new PersistenceDocumentError("Service publication timestamps")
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
    "Service publication retention"
  )
  if (
    parsedSnapshot.schemaVersion === 2 &&
    (retention.retentionClass !== "service-publication" ||
      retention.retentionPolicyVersion !==
        parsedSnapshot.value.snapshot.policyAuthority.retentionPolicyVersion)
  ) {
    throw new PersistenceDocumentError("Service publication v2 retention")
  }
  if (parsedSnapshot.schemaVersion === 1) {
    const record: ServicePublicationRecordV1 = Object.freeze({
      publicationId,
      serviceId,
      ownerUserId,
      providerProfileId,
      revision,
      sourceDraftVersion,
      createdAt,
      snapshot: parsedSnapshot.value,
      disposition,
      retention,
    })
    const document: ServicePublicationDocumentV1 = Object.freeze({
      _id: record.publicationId,
      schemaVersion: 1,
      serviceId: record.serviceId,
      ownerUserId: record.ownerUserId,
      providerProfileId: record.providerProfileId,
      revision: record.revision,
      sourceDraftVersion: record.sourceDraftVersion,
      createdAt: record.createdAt,
      snapshot: record.snapshot,
      ...record.disposition,
      deletionState: record.retention.deletionState,
      deletedAt: record.retention.deletedAt,
      retentionClass: record.retention.retentionClass,
      retentionPolicyVersion: record.retention.retentionPolicyVersion,
      legalHold: record.retention.legalHold,
      purgeAfter: record.retention.purgeAfter,
    })
    return { document, record }
  }
  const record: ServicePublicationRecordV2 = Object.freeze({
    publicationId,
    serviceId,
    ownerUserId,
    providerProfileId,
    revision,
    sourceDraftVersion,
    createdAt,
    snapshot: parsedSnapshot.value,
    disposition,
    retention,
  })
  const document: ServicePublicationDocumentV2 = Object.freeze({
    _id: record.publicationId,
    schemaVersion: 2,
    serviceId: record.serviceId,
    ownerUserId: record.ownerUserId,
    providerProfileId: record.providerProfileId,
    revision: record.revision,
    sourceDraftVersion: record.sourceDraftVersion,
    createdAt: record.createdAt,
    snapshot: record.snapshot,
    ...record.disposition,
    deletionState: record.retention.deletionState,
    deletedAt: record.retention.deletedAt,
    retentionClass: record.retention.retentionClass,
    retentionPolicyVersion: record.retention.retentionPolicyVersion,
    legalHold: record.retention.legalHold,
    purgeAfter: record.retention.purgeAfter,
  })
  return { document, record }
}

function parseDocument(value: unknown): {
  document: PersistedServicePublicationDocument
  record: PersistedServicePublicationRecord
} {
  const discriminator = readPersistenceRecord(
    value,
    ["schemaVersion"],
    SERVICE_PUBLICATION_DOCUMENT_KEYS.filter((key) => key !== "schemaVersion"),
    "Service publication document"
  ).schemaVersion
  if (discriminator !== 1 && discriminator !== 2) {
    throw new PersistenceDocumentError("Service publication schemaVersion")
  }
  return discriminator === 1
    ? parseDocumentForSchema(value, 1)
    : parseDocumentForSchema(value, 2)
}

export function mapServicePublicationToDocument(
  record: ServicePublicationRecord
): ServicePublicationDocument {
  return parseDocumentForSchema(
    {
      _id: record.publicationId,
      schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
      serviceId: record.serviceId,
      ownerUserId: record.ownerUserId,
      providerProfileId: record.providerProfileId,
      revision: record.revision,
      sourceDraftVersion: record.sourceDraftVersion,
      createdAt: record.createdAt,
      snapshot: record.snapshot,
      ...record.disposition,
      deletionState: record.retention.deletionState,
      deletedAt: record.retention.deletedAt,
      retentionClass: record.retention.retentionClass,
      retentionPolicyVersion: record.retention.retentionPolicyVersion,
      legalHold: record.retention.legalHold,
      purgeAfter: record.retention.purgeAfter,
    },
    1
  ).document
}

/** Pure schema-v2 serialization foundation; it performs no database write. */
export function mapServicePublicationV2ToDocument(
  record: ServicePublicationRecordV2
): ServicePublicationDocumentV2 {
  return parseDocumentForSchema(
    {
      _id: record.publicationId,
      schemaVersion: 2,
      serviceId: record.serviceId,
      ownerUserId: record.ownerUserId,
      providerProfileId: record.providerProfileId,
      revision: record.revision,
      sourceDraftVersion: record.sourceDraftVersion,
      createdAt: record.createdAt,
      snapshot: record.snapshot,
      ...record.disposition,
      deletionState: record.retention.deletionState,
      deletedAt: record.retention.deletedAt,
      retentionClass: record.retention.retentionClass,
      retentionPolicyVersion: record.retention.retentionPolicyVersion,
      legalHold: record.retention.legalHold,
      purgeAfter: record.retention.purgeAfter,
    },
    2
  ).document
}

export function mapServicePublicationDocumentToRecord(
  document: unknown
): ServicePublicationRecord {
  return parseDocumentForSchema(document, 1).record
}

export function mapServicePublicationDocumentV2ToRecord(
  document: unknown
): ServicePublicationRecordV2 {
  return parseDocumentForSchema(document, 2).record
}

/** Strict discriminator-first historical reader. It never migrates either shape. */
export function mapPersistedServicePublicationDocumentToRecord(
  document: unknown
): PersistedServicePublicationRecord {
  return parseDocument(document).record
}

export function createPendingServicePublicationDisposition(
  submittedAt: Date
): ServicePublicationDispositionEnvelope {
  return Object.freeze({
    dispositionState: "PENDING_MODERATION",
    dispositionVersion: 1,
    submittedAt: new Date(submittedAt.getTime()),
    activatedAt: null,
    lastActivatedAt: null,
    rejectedAt: null,
    withdrawnAt: null,
    supersededAt: null,
    dispositionReasonCode: null,
  })
}
