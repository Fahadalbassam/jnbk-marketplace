import "server-only"

import { cloneAndDeepFreeze } from "@/lib/domain/services/gigs/immutability"
import { normalizePlainText } from "@/lib/domain/services/gigs/normalization"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import { normalizeReleaseReference } from "@/lib/domain/services/gigs/snapshot-authorities"
import type { ResolvedReleaseRef } from "@/lib/domain/services/gigs/types"
import type { InternalUserId } from "@/lib/db/object-id"
import {
  parseCanonicalInt64String,
  parseCanonicalToken,
  parseCanonicalTokenArray,
  parseDate,
  parseInternalOwnerId,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parseNullableUuid,
  parsePositiveInteger,
  parseSafeInteger,
  parseSchemaVersion,
  parseServiceRetentionEnvelope,
  parseSha256,
  PersistenceDocumentError,
  readPersistenceRecord,
  SERVICE_PERSISTENCE_SCHEMA_VERSION,
  type ServiceRetentionEnvelope,
} from "@/lib/db/repositories/service-persistence"

export const CLIENT_BRIEF_STATES = [
  "DRAFT",
  "SUBMITTED",
  "WITHDRAWN",
  "SUPERSEDED",
] as const

export type ClientBriefState = (typeof CLIENT_BRIEF_STATES)[number]

export type ClientBriefAnswerValue =
  | Readonly<{ kind: "text"; value: string }>
  | Readonly<{ kind: "integer"; value: string }>
  | Readonly<{ kind: "boolean"; value: boolean }>
  | Readonly<{ kind: "single"; optionKey: string }>
  | Readonly<{ kind: "multi"; optionKeys: readonly string[] }>
  | Readonly<{ kind: "upload_ids"; uploadIds: readonly string[] }>

export type ClientBriefAnswer = Readonly<{
  definitionKey: string
  value: ClientBriefAnswerValue
}>

export type ClientBriefSchemaFieldSnapshot = Readonly<{
  definitionKey: string
  inputType: ClientBriefAnswerValue["kind"]
  required: boolean
  displayOrder: number
  constraints: Readonly<{
    optionKeys: readonly string[]
    minLength: number | null
    maxLength: number | null
    minimumInteger: string | null
    maximumInteger: string | null
    minSelections: number | null
    maxSelections: number | null
    uploadPurpose: "client_brief_attachment" | null
  }>
}>

export type ClientBriefSchemaSnapshot = Readonly<{
  categoryKey: string
  fields: readonly ClientBriefSchemaFieldSnapshot[]
}>

export type ClientBriefRecord = Readonly<{
  briefId: string
  buyerUserId: InternalUserId
  serviceId: string
  publicationId: string
  publicationRevision: number
  publicationSnapshotHash: `sha256:${string}`
  categoryKey: string
  taxonomyRelease: ResolvedReleaseRef
  briefSchemaRelease: ResolvedReleaseRef
  briefSchemaSnapshot: ClientBriefSchemaSnapshot
  briefSchemaSnapshotHash: `sha256:${string}`
  answers: readonly ClientBriefAnswer[]
  state: ClientBriefState
  latestSubmissionId: string | null
  latestSubmissionRevision: number
  externalWorkspaceId: string | null
  createIdempotencyKeyDigest: string
  retention: ServiceRetentionEnvelope
  createdAt: Date
  updatedAt: Date
  version: number
}>

export type ClientBriefDocument = Readonly<{
  _id: string
  schemaVersion: 1
  buyerUserId: InternalUserId
  serviceId: string
  publicationId: string
  publicationRevision: number
  publicationSnapshotHash: `sha256:${string}`
  categoryKey: string
  taxonomyRelease: ResolvedReleaseRef
  briefSchemaRelease: ResolvedReleaseRef
  briefSchemaSnapshot: ClientBriefSchemaSnapshot
  briefSchemaSnapshotHash: `sha256:${string}`
  answers: readonly ClientBriefAnswer[]
  state: ClientBriefState
  latestSubmissionId: string | null
  latestSubmissionRevision: number
  externalWorkspaceId: string | null
  createIdempotencyKeyDigest: string
  deletionState: string
  deletedAt: Date | null
  retentionClass: string
  retentionPolicyVersion: string
  legalHold: ServiceRetentionEnvelope["legalHold"]
  purgeAfter: Date | null
  createdAt: Date
  updatedAt: Date
  version: number
}>

export const CLIENT_BRIEF_PROJECTION = {
  _id: 1,
  schemaVersion: 1,
  buyerUserId: 1,
  serviceId: 1,
  publicationId: 1,
  publicationRevision: 1,
  publicationSnapshotHash: 1,
  categoryKey: 1,
  taxonomyRelease: 1,
  briefSchemaRelease: 1,
  briefSchemaSnapshot: 1,
  briefSchemaSnapshotHash: 1,
  answers: 1,
  state: 1,
  latestSubmissionId: 1,
  latestSubmissionRevision: 1,
  externalWorkspaceId: 1,
  createIdempotencyKeyDigest: 1,
  deletionState: 1,
  deletedAt: 1,
  retentionClass: 1,
  retentionPolicyVersion: 1,
  legalHold: 1,
  purgeAfter: 1,
  createdAt: 1,
  updatedAt: 1,
  version: 1,
} as const satisfies Record<keyof ClientBriefDocument, 1>

function parseRelease(
  value: unknown,
  kind: "service-taxonomy" | "service-brief-schema",
  label: string
): ResolvedReleaseRef {
  try {
    return cloneAndDeepFreeze(normalizeReleaseReference(value, kind, label))
  } catch {
    throw new PersistenceDocumentError(label)
  }
}

function parseCanonicalAnswerText(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 20_000 ||
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(value)
  ) {
    throw new PersistenceDocumentError(label)
  }
  const raw = value
  try {
    const normalized = normalizePlainText(raw, "multiline")
    if (normalized !== raw) throw new TypeError()
    return normalized
  } catch {
    throw new PersistenceDocumentError(label)
  }
}

function parseAnswerValue(
  value: unknown,
  label: string
): ClientBriefAnswerValue {
  const base = readPersistenceRecord(
    value,
    ["kind"],
    ["value", "optionKey", "optionKeys", "uploadIds"],
    label
  )
  if (base.kind === "text") {
    const record = readPersistenceRecord(value, ["kind", "value"], [], label)
    return Object.freeze({
      kind: "text",
      value: parseCanonicalAnswerText(record.value, `${label}.value`),
    })
  }
  if (base.kind === "integer") {
    const record = readPersistenceRecord(value, ["kind", "value"], [], label)
    return Object.freeze({
      kind: "integer",
      value: parseCanonicalInt64String(record.value, `${label}.value`),
    })
  }
  if (base.kind === "boolean") {
    const record = readPersistenceRecord(value, ["kind", "value"], [], label)
    if (typeof record.value !== "boolean") {
      throw new PersistenceDocumentError(`${label}.value`)
    }
    return Object.freeze({ kind: "boolean", value: record.value })
  }
  if (base.kind === "single") {
    const record = readPersistenceRecord(
      value,
      ["kind", "optionKey"],
      [],
      label
    )
    return Object.freeze({
      kind: "single",
      optionKey: parseCanonicalToken(record.optionKey, `${label}.optionKey`),
    })
  }
  if (base.kind === "multi") {
    const record = readPersistenceRecord(
      value,
      ["kind", "optionKeys"],
      [],
      label
    )
    return Object.freeze({
      kind: "multi",
      optionKeys: parseCanonicalTokenArray(
        record.optionKeys,
        `${label}.optionKeys`,
        100
      ),
    })
  }
  if (base.kind === "upload_ids") {
    const record = readPersistenceRecord(
      value,
      ["kind", "uploadIds"],
      [],
      label
    )
    if (!Array.isArray(record.uploadIds) || record.uploadIds.length > 20) {
      throw new PersistenceDocumentError(`${label}.uploadIds`)
    }
    const uploadIds = record.uploadIds.map((uploadId) =>
      parseLowercaseUuid(uploadId, `${label}.uploadIds`)
    )
    if (new Set(uploadIds).size !== uploadIds.length) {
      throw new PersistenceDocumentError(`${label}.uploadIds`)
    }
    return Object.freeze({
      kind: "upload_ids",
      uploadIds: Object.freeze(uploadIds),
    })
  }
  throw new PersistenceDocumentError(label)
}

export function parseClientBriefAnswers(
  value: unknown,
  schema: ClientBriefSchemaSnapshot,
  label: string,
  options: Readonly<{ requireRequiredFields?: boolean }> = {}
): readonly ClientBriefAnswer[] {
  if (!Array.isArray(value) || value.length > 100) {
    throw new PersistenceDocumentError(label)
  }
  const fieldsByKey = new Map(
    schema.fields.map((field) => [field.definitionKey, field] as const)
  )
  const answers = value.map((item, index) => {
    const record = readPersistenceRecord(
      item,
      ["definitionKey", "value"],
      [],
      `${label}[${index}]`
    )
    const definitionKey = parseCanonicalToken(
      record.definitionKey,
      `${label}[${index}].definitionKey`
    )
    const field = fieldsByKey.get(definitionKey)
    if (!field) {
      throw new PersistenceDocumentError(`${label}[${index}].definitionKey`)
    }
    const parsedValue = parseAnswerValue(
      record.value,
      `${label}[${index}].value`
    )
    if (parsedValue.kind !== field.inputType) {
      throw new PersistenceDocumentError(`${label}[${index}].value`)
    }
    const constraints = field.constraints
    if (parsedValue.kind === "text") {
      const length = Array.from(parsedValue.value).length
      if (
        constraints.minLength === null ||
        constraints.maxLength === null ||
        length < constraints.minLength ||
        length > constraints.maxLength
      ) {
        throw new PersistenceDocumentError(`${label}[${index}].value`)
      }
    } else if (parsedValue.kind === "integer") {
      const value = BigInt(parsedValue.value)
      if (
        constraints.minimumInteger === null ||
        constraints.maximumInteger === null ||
        value < BigInt(constraints.minimumInteger) ||
        value > BigInt(constraints.maximumInteger)
      ) {
        throw new PersistenceDocumentError(`${label}[${index}].value`)
      }
    } else if (parsedValue.kind === "single") {
      if (!constraints.optionKeys.includes(parsedValue.optionKey)) {
        throw new PersistenceDocumentError(`${label}[${index}].value`)
      }
    } else if (parsedValue.kind === "multi") {
      if (
        constraints.minSelections === null ||
        constraints.maxSelections === null ||
        parsedValue.optionKeys.length < constraints.minSelections ||
        parsedValue.optionKeys.length > constraints.maxSelections ||
        parsedValue.optionKeys.some(
          (optionKey) => !constraints.optionKeys.includes(optionKey)
        )
      ) {
        throw new PersistenceDocumentError(`${label}[${index}].value`)
      }
    } else if (parsedValue.kind === "upload_ids") {
      if (
        constraints.uploadPurpose !== "client_brief_attachment" ||
        constraints.minSelections === null ||
        constraints.maxSelections === null ||
        parsedValue.uploadIds.length < constraints.minSelections ||
        parsedValue.uploadIds.length > constraints.maxSelections
      ) {
        throw new PersistenceDocumentError(`${label}[${index}].value`)
      }
    }
    return Object.freeze({
      definitionKey,
      value: parsedValue,
    })
  })
  if (
    new Set(answers.map((answer) => answer.definitionKey)).size !==
    answers.length
  ) {
    throw new PersistenceDocumentError(label)
  }
  const answered = new Set(answers.map((answer) => answer.definitionKey))
  if (
    options.requireRequiredFields === true &&
    schema.fields.some(
      (field) => field.required && !answered.has(field.definitionKey)
    )
  ) {
    throw new PersistenceDocumentError(label)
  }
  const displayOrder = new Map(
    schema.fields.map((field) => [field.definitionKey, field.displayOrder])
  )
  return Object.freeze(
    answers.toSorted(
      (left, right) =>
        displayOrder.get(left.definitionKey)! -
        displayOrder.get(right.definitionKey)!
    )
  )
}

function parseNullableNonNegativeInteger(
  value: unknown,
  label: string
): number | null {
  if (value === null) return null
  const parsed = parseSafeInteger(value, label)
  if (parsed < 0) throw new PersistenceDocumentError(label)
  return parsed
}

function parseBriefFieldConstraints(
  value: unknown,
  inputType: ClientBriefAnswerValue["kind"],
  label: string
): ClientBriefSchemaFieldSnapshot["constraints"] {
  const data = readPersistenceRecord(
    value,
    [
      "optionKeys",
      "minLength",
      "maxLength",
      "minimumInteger",
      "maximumInteger",
      "minSelections",
      "maxSelections",
      "uploadPurpose",
    ],
    [],
    label
  )
  const optionKeys = parseCanonicalTokenArray(
    data.optionKeys,
    `${label}.optionKeys`,
    100
  )
  const minLength = parseNullableNonNegativeInteger(
    data.minLength,
    `${label}.minLength`
  )
  const maxLength = parseNullableNonNegativeInteger(
    data.maxLength,
    `${label}.maxLength`
  )
  const minimumInteger =
    data.minimumInteger === null
      ? null
      : parseCanonicalInt64String(
          data.minimumInteger,
          `${label}.minimumInteger`
        )
  const maximumInteger =
    data.maximumInteger === null
      ? null
      : parseCanonicalInt64String(
          data.maximumInteger,
          `${label}.maximumInteger`
        )
  const minSelections = parseNullableNonNegativeInteger(
    data.minSelections,
    `${label}.minSelections`
  )
  const maxSelections = parseNullableNonNegativeInteger(
    data.maxSelections,
    `${label}.maxSelections`
  )
  const uploadPurpose =
    data.uploadPurpose === null
      ? null
      : data.uploadPurpose === "client_brief_attachment"
        ? data.uploadPurpose
        : (() => {
            throw new PersistenceDocumentError(`${label}.uploadPurpose`)
          })()

  const noLengths = minLength === null && maxLength === null
  const noIntegers = minimumInteger === null && maximumInteger === null
  const noSelections = minSelections === null && maxSelections === null
  const invalid =
    (inputType === "text" &&
      (optionKeys.length !== 0 ||
        minLength === null ||
        maxLength === null ||
        minLength > maxLength ||
        maxLength > 20_000 ||
        !noIntegers ||
        !noSelections ||
        uploadPurpose !== null)) ||
    (inputType === "integer" &&
      (optionKeys.length !== 0 ||
        !noLengths ||
        minimumInteger === null ||
        maximumInteger === null ||
        BigInt(minimumInteger) > BigInt(maximumInteger) ||
        !noSelections ||
        uploadPurpose !== null)) ||
    (inputType === "boolean" &&
      (optionKeys.length !== 0 ||
        !noLengths ||
        !noIntegers ||
        !noSelections ||
        uploadPurpose !== null)) ||
    (inputType === "single" &&
      (optionKeys.length < 1 ||
        !noLengths ||
        !noIntegers ||
        !noSelections ||
        uploadPurpose !== null)) ||
    (inputType === "multi" &&
      (optionKeys.length < 1 ||
        !noLengths ||
        !noIntegers ||
        minSelections === null ||
        maxSelections === null ||
        minSelections > maxSelections ||
        maxSelections > optionKeys.length ||
        uploadPurpose !== null)) ||
    (inputType === "upload_ids" &&
      (optionKeys.length !== 0 ||
        !noLengths ||
        !noIntegers ||
        minSelections === null ||
        maxSelections === null ||
        minSelections > maxSelections ||
        maxSelections > 20 ||
        uploadPurpose !== "client_brief_attachment"))
  if (invalid) throw new PersistenceDocumentError(label)

  return Object.freeze({
    optionKeys,
    minLength,
    maxLength,
    minimumInteger,
    maximumInteger,
    minSelections,
    maxSelections,
    uploadPurpose,
  })
}

export function parseClientBriefSchemaSnapshot(
  value: unknown,
  label: string
): ClientBriefSchemaSnapshot {
  const root = readPersistenceRecord(
    value,
    ["categoryKey", "fields"],
    [],
    label
  )
  if (!Array.isArray(root.fields) || root.fields.length > 100) {
    throw new PersistenceDocumentError(`${label}.fields`)
  }
  const fields = root.fields.map((item, index) => {
    const field = readPersistenceRecord(
      item,
      ["definitionKey", "inputType", "required", "displayOrder", "constraints"],
      [],
      `${label}.fields[${index}]`
    )
    if (typeof field.required !== "boolean") {
      throw new PersistenceDocumentError(`${label}.fields[${index}].required`)
    }
    const inputType = (() => {
      const parsed = parseCanonicalToken(
        field.inputType,
        `${label}.fields[${index}].inputType`
      )
      if (
        parsed !== "text" &&
        parsed !== "integer" &&
        parsed !== "boolean" &&
        parsed !== "single" &&
        parsed !== "multi" &&
        parsed !== "upload_ids"
      ) {
        throw new PersistenceDocumentError(
          `${label}.fields[${index}].inputType`
        )
      }
      return parsed
    })()
    return Object.freeze({
      definitionKey: parseCanonicalToken(
        field.definitionKey,
        `${label}.fields[${index}].definitionKey`
      ),
      inputType,
      required: field.required,
      displayOrder: (() => {
        const displayOrder = parseSafeInteger(
          field.displayOrder,
          `${label}.fields[${index}].displayOrder`
        )
        if (displayOrder < 0) {
          throw new PersistenceDocumentError(
            `${label}.fields[${index}].displayOrder`
          )
        }
        return displayOrder
      })(),
      constraints: parseBriefFieldConstraints(
        field.constraints,
        inputType,
        `${label}.fields[${index}].constraints`
      ),
    })
  })
  if (
    new Set(fields.map((field) => field.definitionKey)).size !==
      fields.length ||
    new Set(fields.map((field) => field.displayOrder)).size !== fields.length
  ) {
    throw new PersistenceDocumentError(`${label}.fields`)
  }
  return Object.freeze({
    categoryKey: parseCanonicalToken(root.categoryKey, `${label}.categoryKey`),
    fields: Object.freeze(
      fields.toSorted((left, right) => left.displayOrder - right.displayOrder)
    ),
  })
}

function parseState(value: unknown): ClientBriefState {
  if (
    typeof value !== "string" ||
    !CLIENT_BRIEF_STATES.includes(value as ClientBriefState)
  ) {
    throw new PersistenceDocumentError("Client Brief state")
  }
  return value as ClientBriefState
}

function parseDocument(value: unknown): {
  document: ClientBriefDocument
  record: ClientBriefRecord
} {
  const root = readPersistenceRecord(
    value,
    [
      "_id",
      "schemaVersion",
      "buyerUserId",
      "serviceId",
      "publicationId",
      "publicationRevision",
      "publicationSnapshotHash",
      "categoryKey",
      "taxonomyRelease",
      "briefSchemaRelease",
      "briefSchemaSnapshot",
      "briefSchemaSnapshotHash",
      "answers",
      "state",
      "latestSubmissionId",
      "latestSubmissionRevision",
      "externalWorkspaceId",
      "createIdempotencyKeyDigest",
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
    "Client Brief document"
  )
  parseSchemaVersion(root.schemaVersion, "Client Brief schemaVersion")
  const briefSchemaSnapshot = parseClientBriefSchemaSnapshot(
    root.briefSchemaSnapshot,
    "Client Brief schema snapshot"
  )
  const briefSchemaSnapshotHash = parseSha256(
    root.briefSchemaSnapshotHash,
    "Client Brief schema snapshot hash"
  )
  if (hashCanonicalJson(briefSchemaSnapshot) !== briefSchemaSnapshotHash) {
    throw new PersistenceDocumentError("Client Brief schema snapshot hash")
  }
  const categoryKey = parseCanonicalToken(
    root.categoryKey,
    "Client Brief categoryKey"
  )
  if (briefSchemaSnapshot.categoryKey !== categoryKey) {
    throw new PersistenceDocumentError("Client Brief category binding")
  }
  const latestSubmissionId = parseNullableUuid(
    root.latestSubmissionId,
    "Client Brief latestSubmissionId"
  )
  const latestSubmissionRevision = parseSafeInteger(
    root.latestSubmissionRevision,
    "Client Brief latestSubmissionRevision"
  )
  if (
    (latestSubmissionId === null && latestSubmissionRevision !== 0) ||
    (latestSubmissionId !== null && latestSubmissionRevision < 1)
  ) {
    throw new PersistenceDocumentError("Client Brief submission pointer")
  }
  const state = parseState(root.state)
  const externalWorkspaceId = parseNullableUuid(
    root.externalWorkspaceId,
    "Client Brief externalWorkspaceId"
  )
  if (
    ((state === "DRAFT" || state === "WITHDRAWN") &&
      externalWorkspaceId !== null) ||
    (state !== "DRAFT" && latestSubmissionId === null)
  ) {
    throw new PersistenceDocumentError("Client Brief lifecycle")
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
    "Client Brief retention"
  )
  const createdAt = parseDate(root.createdAt, "Client Brief createdAt")
  const updatedAt = parseDate(root.updatedAt, "Client Brief updatedAt")
  if (updatedAt.getTime() < createdAt.getTime()) {
    throw new PersistenceDocumentError("Client Brief timestamps")
  }
  const record: ClientBriefRecord = Object.freeze({
    briefId: parseLowercaseUuid(root._id, "Client Brief briefId"),
    buyerUserId: parseInternalOwnerId(
      root.buyerUserId,
      "Client Brief buyerUserId"
    ),
    serviceId: parseLowercaseUuid(root.serviceId, "Client Brief serviceId"),
    publicationId: parseLowercaseUuid(
      root.publicationId,
      "Client Brief publicationId"
    ),
    publicationRevision: parsePositiveInteger(
      root.publicationRevision,
      "Client Brief publicationRevision"
    ),
    publicationSnapshotHash: parseSha256(
      root.publicationSnapshotHash,
      "Client Brief publicationSnapshotHash"
    ),
    categoryKey,
    taxonomyRelease: parseRelease(
      root.taxonomyRelease,
      "service-taxonomy",
      "Client Brief taxonomy release"
    ),
    briefSchemaRelease: parseRelease(
      root.briefSchemaRelease,
      "service-brief-schema",
      "Client Brief schema release"
    ),
    briefSchemaSnapshot,
    briefSchemaSnapshotHash,
    answers: parseClientBriefAnswers(
      root.answers,
      briefSchemaSnapshot,
      "Client Brief answers"
    ),
    state,
    latestSubmissionId,
    latestSubmissionRevision,
    externalWorkspaceId,
    createIdempotencyKeyDigest: parseLowercaseSha256Digest(
      root.createIdempotencyKeyDigest,
      "Client Brief createIdempotencyKeyDigest"
    ),
    retention,
    createdAt,
    updatedAt,
    version: parsePositiveInteger(root.version, "Client Brief version"),
  })
  const document: ClientBriefDocument = Object.freeze({
    _id: record.briefId,
    schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
    buyerUserId: record.buyerUserId,
    serviceId: record.serviceId,
    publicationId: record.publicationId,
    publicationRevision: record.publicationRevision,
    publicationSnapshotHash: record.publicationSnapshotHash,
    categoryKey: record.categoryKey,
    taxonomyRelease: record.taxonomyRelease,
    briefSchemaRelease: record.briefSchemaRelease,
    briefSchemaSnapshot: record.briefSchemaSnapshot,
    briefSchemaSnapshotHash: record.briefSchemaSnapshotHash,
    answers: record.answers,
    state: record.state,
    latestSubmissionId: record.latestSubmissionId,
    latestSubmissionRevision: record.latestSubmissionRevision,
    externalWorkspaceId: record.externalWorkspaceId,
    createIdempotencyKeyDigest: record.createIdempotencyKeyDigest,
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

export function mapClientBriefToDocument(
  record: ClientBriefRecord
): ClientBriefDocument {
  return parseDocument({
    _id: record.briefId,
    schemaVersion: SERVICE_PERSISTENCE_SCHEMA_VERSION,
    buyerUserId: record.buyerUserId,
    serviceId: record.serviceId,
    publicationId: record.publicationId,
    publicationRevision: record.publicationRevision,
    publicationSnapshotHash: record.publicationSnapshotHash,
    categoryKey: record.categoryKey,
    taxonomyRelease: record.taxonomyRelease,
    briefSchemaRelease: record.briefSchemaRelease,
    briefSchemaSnapshot: record.briefSchemaSnapshot,
    briefSchemaSnapshotHash: record.briefSchemaSnapshotHash,
    answers: record.answers,
    state: record.state,
    latestSubmissionId: record.latestSubmissionId,
    latestSubmissionRevision: record.latestSubmissionRevision,
    externalWorkspaceId: record.externalWorkspaceId,
    createIdempotencyKeyDigest: record.createIdempotencyKeyDigest,
    deletionState: record.retention.deletionState,
    deletedAt: record.retention.deletedAt,
    retentionClass: record.retention.retentionClass,
    retentionPolicyVersion: record.retention.retentionPolicyVersion,
    legalHold: record.retention.legalHold,
    purgeAfter: record.retention.purgeAfter,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    version: record.version,
  }).document
}

export function mapClientBriefDocumentToRecord(
  document: unknown
): ClientBriefRecord {
  return parseDocument(document).record
}
