import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  parseDate,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parseNullableDate,
  parsePositiveInteger,
  parseSafeInteger,
  readPersistenceRecord,
  PersistenceDocumentError,
} from "@/lib/db/repositories/service-persistence"
import {
  UPLOAD_PARENT_TYPES,
  UPLOAD_REFERENCE_SCHEMA_VERSION,
  UPLOAD_REFERENCE_SCHEMA_VERSION_V2,
  UPLOAD_REFERENCE_SCHEMA_VERSION_V3,
  UPLOAD_REFERENCE_SCHEMA_VERSION_V4,
  UPLOAD_REFERENCE_STATES,
  UPLOAD_REFERENCE_SUBJECT_TYPES,
  UPLOAD_REFERENCE_TYPES,
  UPLOAD_PUBLIC_MEDIA_REF_LENGTH,
  type PersistedUploadReferenceRecord,
  type UploadCommandEvidence,
  type UploadPublicBindingMediaAuthorityV4,
  type UploadPublicBindingMediaFreezeCoreV4,
  type UploadPublicBindingReferenceV4,
  type UploadPublicBindingTargetIdentitiesV4,
  type UploadPublicBindingTargetIdentityV4,
  type UploadReferenceRecord,
  type UploadReferenceSubjectType,
} from "@/lib/uploads/contracts"
import {
  digestUploadPublicBindingMediaAuthorityV4,
  digestUploadPublicBindingMediaFreezeCoreV4,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
} from "@/lib/uploads/canonical"
import {
  isDefinedUploadPurpose,
  normalizeServiceMediaAltText,
  SERVICE_MEDIA_MAX_SOURCE_BYTES,
} from "@/lib/uploads/policy"
import { SERVICE_MEDIA_PARENT_GENERATION } from "@/lib/uploads/service-media-parent-authority"

export type UploadReferenceDocument = Readonly<{
  _id: string
  schemaVersion: 1 | 2 | 3 | 4
  uploadId: string
  ownerUserId: InternalUserId
  purposeCode: UploadReferenceRecord["purpose"]
  referenceType: UploadReferenceRecord["referenceType"]
  resourceType: UploadReferenceRecord["resourceType"]
  resourceId: string
  resourceVersion: number
  subjectType?: UploadReferenceSubjectType
  subjectId?: string
  subjectVersion?: number
  displayOrder?: number
  governanceEpoch?: number
  altText?: string | null
  sourceManifestDigest?: string
  governanceSealDigest?: string
  targetSetDigest?: string
  lastOrderCommand?: UploadCommandEvidence | null
  parentAuthorityDigest?: string
  publicMediaRef?: string
  sourceReferenceId?: string
  sourceReferenceVersion?: number
  sourceManifestId?: string
  sourceObjectVersion?: string
  sourceSha256?: string
  sourceSizeBytes?: number
  sourceDetectedMimeType?: "image/jpeg" | "image/png" | "image/webp"
  governanceSealSchemaVersion?: 3
  effectiveDecisionCount?: 4
  effectiveDecisionSetDigest?: string
  acceptedOrderWatermark?: number
  targetSetSchemaVersion?: 2
  targets?: UploadPublicBindingTargetIdentitiesV4
  retentionAuthorityEpoch?: number
  holdEpoch?: number
  activeHoldSetDigest?: string
  deliveryFence?: number
  mediaAuthorityDigest?: string
  mediaFreezeCoreDigest?: string
  state: UploadReferenceRecord["state"]
  version: number
  attachedAt: Date
  detachedAt: Date | null
  attachCommand: UploadCommandEvidence
  detachCommand: UploadCommandEvidence | null
}>

export const UPLOAD_REFERENCE_PROJECTION = Object.freeze({
  _id: 1,
  schemaVersion: 1,
  uploadId: 1,
  ownerUserId: 1,
  purposeCode: 1,
  referenceType: 1,
  resourceType: 1,
  resourceId: 1,
  resourceVersion: 1,
  subjectType: 1,
  subjectId: 1,
  subjectVersion: 1,
  displayOrder: 1,
  governanceEpoch: 1,
  altText: 1,
  sourceManifestDigest: 1,
  governanceSealDigest: 1,
  targetSetDigest: 1,
  lastOrderCommand: 1,
  parentAuthorityDigest: 1,
  publicMediaRef: 1,
  sourceReferenceId: 1,
  sourceReferenceVersion: 1,
  sourceManifestId: 1,
  sourceObjectVersion: 1,
  sourceSha256: 1,
  sourceSizeBytes: 1,
  sourceDetectedMimeType: 1,
  governanceSealSchemaVersion: 1,
  effectiveDecisionCount: 1,
  effectiveDecisionSetDigest: 1,
  acceptedOrderWatermark: 1,
  targetSetSchemaVersion: 1,
  targets: 1,
  retentionAuthorityEpoch: 1,
  holdEpoch: 1,
  activeHoldSetDigest: 1,
  deliveryFence: 1,
  mediaAuthorityDigest: 1,
  mediaFreezeCoreDigest: 1,
  state: 1,
  version: 1,
  attachedAt: 1,
  detachedAt: 1,
  attachCommand: 1,
  detachCommand: 1,
} as const satisfies Record<keyof UploadReferenceDocument, 1>)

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
    resultingEpoch: parsePositiveInteger(root.resultingEpoch, `${label}.epoch`),
  })
}

function parseNullableCommand(
  value: unknown,
  label: string
): UploadCommandEvidence | null {
  if (value === null || value === undefined) return null
  return command(value, label)
}

function parseSubjectType(value: unknown): UploadReferenceSubjectType | null {
  if (value === null || value === undefined) return null
  if (
    typeof value === "string" &&
    (UPLOAD_REFERENCE_SUBJECT_TYPES as readonly string[]).includes(value)
  ) {
    return value as UploadReferenceSubjectType
  }
  throw new PersistenceDocumentError("Upload reference subject type")
}

function parseNullableUuid(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null
  return parseLowercaseUuid(value, label)
}

function parseNullablePositiveInteger(
  value: unknown,
  label: string
): number | null {
  if (value === null || value === undefined) return null
  return parsePositiveInteger(value, label)
}

function parseNullableAltText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== "string") {
    throw new PersistenceDocumentError("Upload reference alt text")
  }
  try {
    return normalizeServiceMediaAltText(value)
  } catch {
    throw new PersistenceDocumentError("Upload reference alt text")
  }
}

const PUBLIC_MEDIA_REF_PATTERN = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u
const OBJECT_VERSION_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const PUBLIC_BINDING_TARGET_KEYS = Object.freeze([
  "manifestId",
  "manifestDigest",
  "objectVersion",
  "sha256",
  "sizeBytes",
  "detectedMimeType",
  "sourceManifestDigest",
  "transformParametersDigest",
  "variantTransformAuthorityDigest",
  "immutableObjectProofDigest",
  "variant",
  "targetMaximumWidth",
] as const)
const PUBLIC_BINDING_TARGET_SLOTS = Object.freeze([
  Object.freeze({
    variant: "THUMBNAIL" as const,
    targetMaximumWidth: 480 as const,
  }),
  Object.freeze({
    variant: "PREVIEW" as const,
    targetMaximumWidth: 960 as const,
  }),
  Object.freeze({
    variant: "PRIMARY" as const,
    targetMaximumWidth: 1600 as const,
  }),
])

export function isOpaqueUploadPublicMediaRef(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === UPLOAD_PUBLIC_MEDIA_REF_LENGTH &&
    PUBLIC_MEDIA_REF_PATTERN.test(value)
  )
}

function parseObjectVersion(value: unknown, label: string): string {
  if (typeof value !== "string" || !OBJECT_VERSION_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function isExactThreeElementArray(value: unknown): value is readonly unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    Object.getOwnPropertySymbols(value).length > 0
  ) {
    return false
  }
  const descriptors = Object.getOwnPropertyDescriptors(value) as Record<
    string,
    PropertyDescriptor
  >
  return (
    Object.keys(descriptors).sort().join("|") === "0|1|2|length" &&
    descriptors.length?.value === 3 &&
    descriptors.length.enumerable === false &&
    [descriptors[0], descriptors[1], descriptors[2]].every(
      (descriptor) =>
        descriptor?.enumerable === true &&
        "value" in descriptor &&
        descriptor.get === undefined &&
        descriptor.set === undefined
    )
  )
}

function parsePublicBindingTargets(
  value: unknown,
  sourceManifestDigest: string
): UploadPublicBindingTargetIdentitiesV4 {
  if (!isExactThreeElementArray(value)) {
    throw new PersistenceDocumentError("Upload public binding targets")
  }
  const parsed = value.map((candidate, index) => {
    const root = readPersistenceRecord(
      candidate,
      PUBLIC_BINDING_TARGET_KEYS,
      [],
      "Upload public binding target"
    )
    const slot = PUBLIC_BINDING_TARGET_SLOTS[index]!
    const sizeBytes = parsePositiveInteger(
      root.sizeBytes,
      "Upload public binding target size"
    )
    const target = Object.freeze({
      manifestId: parseLowercaseUuid(
        root.manifestId,
        "Upload public binding target manifest id"
      ),
      manifestDigest: parseLowercaseSha256Digest(
        root.manifestDigest,
        "Upload public binding target manifest digest"
      ),
      objectVersion: parseObjectVersion(
        root.objectVersion,
        "Upload public binding target object version"
      ),
      sha256: parseLowercaseSha256Digest(
        root.sha256,
        "Upload public binding target sha256"
      ),
      sizeBytes,
      detectedMimeType: root.detectedMimeType,
      sourceManifestDigest: parseLowercaseSha256Digest(
        root.sourceManifestDigest,
        "Upload public binding target source manifest digest"
      ),
      transformParametersDigest: parseLowercaseSha256Digest(
        root.transformParametersDigest,
        "Upload public binding target transform digest"
      ),
      variantTransformAuthorityDigest: parseLowercaseSha256Digest(
        root.variantTransformAuthorityDigest,
        "Upload public binding target transform authority digest"
      ),
      immutableObjectProofDigest: parseLowercaseSha256Digest(
        root.immutableObjectProofDigest,
        "Upload public binding target proof digest"
      ),
      variant: root.variant,
      targetMaximumWidth: root.targetMaximumWidth,
    })
    if (
      target.detectedMimeType !== "image/webp" ||
      target.sourceManifestDigest !== sourceManifestDigest ||
      target.variant !== slot.variant ||
      target.targetMaximumWidth !== slot.targetMaximumWidth ||
      target.sizeBytes > 16_777_216
    ) {
      throw new PersistenceDocumentError("Upload public binding target")
    }
    return target as UploadPublicBindingTargetIdentityV4
  })
  if (
    new Set(parsed.map((target) => target.manifestId)).size !== 3 ||
    new Set(parsed.map((target) => target.manifestDigest)).size !== 3
  ) {
    throw new PersistenceDocumentError("Upload public binding targets")
  }
  return Object.freeze(parsed) as UploadPublicBindingTargetIdentitiesV4
}

function validateV2Subject(
  root: Readonly<Record<string, unknown>>,
  subjectType: UploadReferenceSubjectType | null,
  subjectId: string | null,
  subjectVersion: number | null,
  displayOrder: number | null,
  governanceEpoch: number | null,
  altText: string | null
): void {
  const serviceMediaIsExact =
    root.purposeCode === "service_media" &&
    root.referenceType === "PARENT_BINDING" &&
    root.resourceType === "service_gig" &&
    subjectType === "service_gig" &&
    subjectId === root.resourceId &&
    subjectVersion === root.resourceVersion &&
    displayOrder !== null &&
    Number.isSafeInteger(displayOrder) &&
    displayOrder >= 0 &&
    displayOrder <= 9 &&
    governanceEpoch !== null &&
    governanceEpoch >= 0
  const messageAttachmentIsExact =
    root.purposeCode === "message_attachment" &&
    root.referenceType === "MESSAGE_BINDING" &&
    root.resourceType === "conversation_message" &&
    root.resourceVersion === 1 &&
    subjectType === "conversation_message" &&
    subjectId !== null &&
    subjectId !== root.resourceId &&
    subjectVersion === 1 &&
    displayOrder !== null &&
    Number.isSafeInteger(displayOrder) &&
    displayOrder >= 0 &&
    displayOrder < 5 &&
    governanceEpoch !== null &&
    governanceEpoch >= 1 &&
    altText === null
  if (!serviceMediaIsExact && !messageAttachmentIsExact) {
    throw new PersistenceDocumentError("Upload reference v2 subject")
  }
}

/** P3.3 readiness paths require reference schema v3 with binding-time digests. */
export function isUploadReferenceV3ForReadiness(
  record: UploadReferenceRecord
): boolean {
  return (
    record.purpose === "service_media" &&
    record.referenceType === "PARENT_BINDING" &&
    record.sourceManifestDigest !== null &&
    record.governanceSealDigest !== null &&
    record.targetSetDigest !== null
  )
}

function publicBindingMediaAuthorityFacts(
  record: UploadPublicBindingReferenceV4
): UploadPublicBindingMediaAuthorityV4 {
  return Object.freeze({
    uploadId: record.uploadId,
    ownerUserId: record.ownerUserId,
    purpose: record.purpose,
    resourceType: record.resourceType,
    resourceId: record.resourceId,
    resourceVersion: record.resourceVersion,
    parentAuthorityDigest: record.parentAuthorityDigest,
    sourceReferenceId: record.sourceReferenceId,
    sourceReferenceVersion: record.sourceReferenceVersion,
    sourceManifestId: record.sourceManifestId,
    sourceManifestDigest: record.sourceManifestDigest,
    sourceObjectVersion: record.sourceObjectVersion,
    sourceSha256: record.sourceSha256,
    sourceSizeBytes: record.sourceSizeBytes,
    sourceDetectedMimeType: record.sourceDetectedMimeType,
    governanceEpoch: record.governanceEpoch,
    governanceSealSchemaVersion: record.governanceSealSchemaVersion,
    governanceSealDigest: record.governanceSealDigest,
    effectiveDecisionCount: record.effectiveDecisionCount,
    effectiveDecisionSetDigest: record.effectiveDecisionSetDigest,
    acceptedOrderWatermark: record.acceptedOrderWatermark,
    targetSetSchemaVersion: record.targetSetSchemaVersion,
    targetSetDigest: record.targetSetDigest,
    targets: record.targets,
    retentionAuthorityEpoch: record.retentionAuthorityEpoch,
    holdEpoch: record.holdEpoch,
    activeHoldSetDigest: record.activeHoldSetDigest,
    deliveryFence: record.deliveryFence,
  })
}

function publicBindingMediaFreezeCoreFacts(
  record: UploadPublicBindingReferenceV4,
  authority: UploadPublicBindingMediaAuthorityV4
): UploadPublicBindingMediaFreezeCoreV4 {
  return Object.freeze({
    ...authority,
    referenceId: record.referenceId,
    referenceType: record.referenceType,
    subjectType: record.subjectType,
    subjectId: record.subjectId,
    subjectVersion: record.subjectVersion,
    displayOrder: record.displayOrder,
    altText: record.altText,
    publicMediaRef: record.publicMediaRef,
    mediaAuthorityDigest: record.mediaAuthorityDigest,
  })
}

export function isUploadReferenceV4PublicBinding(
  record: PersistedUploadReferenceRecord
): record is UploadPublicBindingReferenceV4 {
  return (
    "schemaVersion" in record &&
    record.schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V4 &&
    record.referenceType === "PUBLIC_BINDING" &&
    record.subjectType === "service_publication"
  )
}

export function mapUploadReferenceDocumentToRecord(
  value: unknown
): PersistedUploadReferenceRecord {
  const recognizedKeys = Object.keys(UPLOAD_REFERENCE_PROJECTION)
  const classification = readPersistenceRecord(
    value,
    ["schemaVersion"],
    recognizedKeys.filter((key) => key !== "schemaVersion"),
    "Upload reference document"
  )
  const schemaVersion = classification.schemaVersion
  const v4OnlyKeys = [
    "parentAuthorityDigest",
    "publicMediaRef",
    "sourceReferenceId",
    "sourceReferenceVersion",
    "sourceManifestId",
    "sourceObjectVersion",
    "sourceSha256",
    "sourceSizeBytes",
    "sourceDetectedMimeType",
    "governanceSealSchemaVersion",
    "effectiveDecisionCount",
    "effectiveDecisionSetDigest",
    "acceptedOrderWatermark",
    "targetSetSchemaVersion",
    "targets",
    "retentionAuthorityEpoch",
    "holdEpoch",
    "activeHoldSetDigest",
    "deliveryFence",
    "mediaAuthorityDigest",
    "mediaFreezeCoreDigest",
  ]
  const legacyKeys = recognizedKeys.filter(
    (key) =>
      ![
        "subjectType",
        "subjectId",
        "subjectVersion",
        "displayOrder",
        "governanceEpoch",
        "altText",
        "sourceManifestDigest",
        "governanceSealDigest",
        "targetSetDigest",
        "lastOrderCommand",
        ...v4OnlyKeys,
      ].includes(key)
  )
  const v2Keys = recognizedKeys.filter(
    (key) =>
      ![
        "sourceManifestDigest",
        "governanceSealDigest",
        "targetSetDigest",
        "lastOrderCommand",
        ...v4OnlyKeys,
      ].includes(key)
  )
  const v3Keys = recognizedKeys.filter((key) => !v4OnlyKeys.includes(key))
  const root = readPersistenceRecord(
    value,
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V4
      ? recognizedKeys
      : schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3
        ? v3Keys
        : schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V2
          ? v2Keys
          : legacyKeys,
    [],
    "Upload reference document"
  )
  if (
    (schemaVersion !== UPLOAD_REFERENCE_SCHEMA_VERSION &&
      schemaVersion !== UPLOAD_REFERENCE_SCHEMA_VERSION_V2 &&
      schemaVersion !== UPLOAD_REFERENCE_SCHEMA_VERSION_V3 &&
      schemaVersion !== UPLOAD_REFERENCE_SCHEMA_VERSION_V4) ||
    !isDefinedUploadPurpose(root.purposeCode) ||
    !UPLOAD_REFERENCE_TYPES.includes(
      root.referenceType as UploadReferenceRecord["referenceType"]
    ) ||
    !UPLOAD_PARENT_TYPES.includes(
      root.resourceType as UploadReferenceRecord["resourceType"]
    ) ||
    !UPLOAD_REFERENCE_STATES.includes(
      root.state as UploadReferenceRecord["state"]
    )
  ) {
    throw new PersistenceDocumentError("Upload reference classification")
  }
  const detachedAt = parseNullableDate(
    root.detachedAt,
    "Upload reference detachedAt"
  )
  const detachCommand =
    root.detachCommand === null
      ? null
      : command(root.detachCommand, "Upload reference detach command")
  if (
    (root.state === "DETACHED") !== (detachedAt !== null) ||
    (root.state === "DETACHED") !== (detachCommand !== null)
  ) {
    throw new PersistenceDocumentError("Upload reference state")
  }
  const hasSubjectFields =
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V2 ||
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3 ||
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V4
  const subjectType = hasSubjectFields
    ? parseSubjectType(root.subjectType)
    : null
  const subjectId = hasSubjectFields
    ? parseNullableUuid(root.subjectId, "Upload reference subject")
    : null
  const subjectVersion = hasSubjectFields
    ? parseNullablePositiveInteger(
        root.subjectVersion,
        "Upload reference subject version"
      )
    : null
  const displayOrder = hasSubjectFields
    ? parseSafeInteger(root.displayOrder, "Upload reference display order")
    : null
  const governanceEpoch = hasSubjectFields
    ? parseSafeInteger(
        root.governanceEpoch,
        "Upload reference governance epoch"
      )
    : null
  const altText = hasSubjectFields ? parseNullableAltText(root.altText) : null
  const sourceManifestDigest =
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3 ||
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V4
      ? parseLowercaseSha256Digest(
          root.sourceManifestDigest,
          "Upload reference source manifest digest"
        )
      : null
  const governanceSealDigest =
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3 ||
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V4
      ? parseLowercaseSha256Digest(
          root.governanceSealDigest,
          "Upload reference governance seal digest"
        )
      : null
  const targetSetDigest =
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3 ||
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V4
      ? parseLowercaseSha256Digest(
          root.targetSetDigest,
          "Upload reference target set digest"
        )
      : null
  const lastOrderCommand =
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3 ||
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V4
      ? parseNullableCommand(
          root.lastOrderCommand,
          "Upload reference last order command"
        )
      : null
  if (schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V2) {
    validateV2Subject(
      root,
      subjectType,
      subjectId,
      subjectVersion,
      displayOrder,
      governanceEpoch,
      altText
    )
  }
  if (schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3) {
    validateV2Subject(
      root,
      subjectType,
      subjectId,
      subjectVersion,
      displayOrder,
      governanceEpoch,
      altText
    )
  }
  const referenceId = parseLowercaseUuid(root._id, "Upload reference id")
  const uploadId = parseLowercaseUuid(root.uploadId, "Upload reference upload")
  const ownerUserId = parseLowercaseUuid(
    root.ownerUserId,
    "Upload reference owner"
  ) as InternalUserId
  const resourceId = parseLowercaseUuid(
    root.resourceId,
    "Upload reference resource"
  )
  const resourceVersion = parsePositiveInteger(
    root.resourceVersion,
    "Upload reference resource version"
  )
  const version = parsePositiveInteger(root.version, "Upload reference version")
  const attachedAt = parseDate(root.attachedAt, "Upload reference attachedAt")
  const attachCommand = command(
    root.attachCommand,
    "Upload reference attach command"
  )
  if (schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V4) {
    if (
      (root.altText !== null && typeof root.altText !== "string") ||
      root.altText !== altText ||
      root.lastOrderCommand !== null ||
      (root.state === "ACTIVE" && root.detachedAt !== null)
    ) {
      throw new PersistenceDocumentError(
        "Upload public binding nullable fields"
      )
    }
    const parentAuthorityDigest = parseLowercaseSha256Digest(
      root.parentAuthorityDigest,
      "Upload public binding parent authority digest"
    )
    if (!isOpaqueUploadPublicMediaRef(root.publicMediaRef)) {
      throw new PersistenceDocumentError("Upload public media ref")
    }
    const publicMediaRef = root.publicMediaRef
    const sourceReferenceId = parseLowercaseUuid(
      root.sourceReferenceId,
      "Upload public binding source reference"
    )
    const sourceReferenceVersion = parsePositiveInteger(
      root.sourceReferenceVersion,
      "Upload public binding source reference version"
    )
    const sourceManifestId = parseLowercaseUuid(
      root.sourceManifestId,
      "Upload public binding source manifest"
    )
    const sourceObjectVersion = parseObjectVersion(
      root.sourceObjectVersion,
      "Upload public binding source object version"
    )
    const sourceSha256 = parseLowercaseSha256Digest(
      root.sourceSha256,
      "Upload public binding source sha256"
    )
    const sourceSizeBytes = parsePositiveInteger(
      root.sourceSizeBytes,
      "Upload public binding source size"
    )
    const effectiveDecisionSetDigest = parseLowercaseSha256Digest(
      root.effectiveDecisionSetDigest,
      "Upload public binding decision-set digest"
    )
    const acceptedOrderWatermark = parsePositiveInteger(
      root.acceptedOrderWatermark,
      "Upload public binding decision order"
    )
    const targets = parsePublicBindingTargets(
      root.targets,
      sourceManifestDigest!
    )
    const retentionAuthorityEpoch = parsePositiveInteger(
      root.retentionAuthorityEpoch,
      "Upload public binding retention authority epoch"
    )
    const holdEpoch = parseSafeInteger(
      root.holdEpoch,
      "Upload public binding hold epoch"
    )
    const activeHoldSetDigest = parseLowercaseSha256Digest(
      root.activeHoldSetDigest,
      "Upload public binding hold-set digest"
    )
    const deliveryFence = parseSafeInteger(
      root.deliveryFence,
      "Upload public binding delivery fence"
    )
    const mediaAuthorityDigest = parseLowercaseSha256Digest(
      root.mediaAuthorityDigest,
      "Upload public binding media-authority digest"
    )
    const mediaFreezeCoreDigest = parseLowercaseSha256Digest(
      root.mediaFreezeCoreDigest,
      "Upload public binding media-freeze-core digest"
    )
    const record = Object.freeze({
      schemaVersion: UPLOAD_REFERENCE_SCHEMA_VERSION_V4,
      referenceId,
      uploadId,
      ownerUserId,
      purpose: root.purposeCode,
      referenceType: root.referenceType,
      resourceType: root.resourceType,
      resourceId,
      resourceVersion,
      parentAuthorityDigest,
      subjectType,
      subjectId,
      subjectVersion,
      displayOrder,
      governanceEpoch,
      altText,
      publicMediaRef,
      sourceReferenceId,
      sourceReferenceVersion,
      sourceManifestId,
      sourceManifestDigest,
      sourceObjectVersion,
      sourceSha256,
      sourceSizeBytes,
      sourceDetectedMimeType: root.sourceDetectedMimeType,
      governanceSealSchemaVersion: root.governanceSealSchemaVersion,
      governanceSealDigest,
      effectiveDecisionCount: root.effectiveDecisionCount,
      effectiveDecisionSetDigest,
      acceptedOrderWatermark,
      targetSetSchemaVersion: root.targetSetSchemaVersion,
      targetSetDigest,
      targets,
      retentionAuthorityEpoch,
      holdEpoch,
      activeHoldSetDigest,
      deliveryFence,
      mediaAuthorityDigest,
      mediaFreezeCoreDigest,
      lastOrderCommand,
      state: root.state,
      version,
      attachedAt,
      detachedAt,
      attachCommand,
      detachCommand,
    }) as UploadPublicBindingReferenceV4
    if (
      record.purpose !== "service_media" ||
      record.referenceType !== "PUBLIC_BINDING" ||
      record.resourceType !== "service_gig" ||
      record.resourceVersion !== SERVICE_MEDIA_PARENT_GENERATION ||
      record.subjectType !== "service_publication" ||
      record.subjectId === null ||
      record.subjectId === record.resourceId ||
      record.subjectVersion === null ||
      record.displayOrder === null ||
      record.displayOrder < 0 ||
      record.displayOrder > 9 ||
      record.governanceEpoch === null ||
      record.governanceEpoch < 1 ||
      record.sourceSizeBytes > SERVICE_MEDIA_MAX_SOURCE_BYTES ||
      (record.sourceDetectedMimeType !== "image/jpeg" &&
        record.sourceDetectedMimeType !== "image/png" &&
        record.sourceDetectedMimeType !== "image/webp") ||
      record.governanceSealSchemaVersion !== 3 ||
      record.effectiveDecisionCount !== 4 ||
      record.acceptedOrderWatermark < 4 ||
      record.targetSetSchemaVersion !== 2 ||
      record.activeHoldSetDigest !== EMPTY_UPLOAD_HOLD_SET_DIGEST ||
      record.lastOrderCommand !== null ||
      record.referenceId === record.uploadId ||
      record.referenceId === record.sourceReferenceId ||
      record.sourceReferenceId === record.uploadId ||
      record.attachCommand.resultVersion !== 1 ||
      (record.state === "ACTIVE" &&
        (record.version !== 1 || record.detachCommand !== null)) ||
      (record.state === "DETACHED" &&
        (record.version !== 2 ||
          record.detachCommand?.resultVersion !== 2 ||
          record.detachCommand.resultingRootVersion <=
            record.attachCommand.resultingRootVersion ||
          record.detachCommand.resultingEpoch <=
            record.attachCommand.resultingEpoch ||
          record.detachedAt === null ||
          record.detachedAt.getTime() < record.attachedAt.getTime()))
    ) {
      throw new PersistenceDocumentError("Upload public binding authority")
    }
    const authority = publicBindingMediaAuthorityFacts(record)
    if (
      digestUploadPublicBindingMediaAuthorityV4(authority) !==
        record.mediaAuthorityDigest ||
      digestUploadPublicBindingMediaFreezeCoreV4(
        publicBindingMediaFreezeCoreFacts(record, authority)
      ) !== record.mediaFreezeCoreDigest
    ) {
      throw new PersistenceDocumentError("Upload public binding digest")
    }
    return record
  }
  const record: UploadReferenceRecord = Object.freeze({
    referenceId,
    uploadId,
    ownerUserId,
    purpose: root.purposeCode,
    referenceType: root.referenceType as UploadReferenceRecord["referenceType"],
    resourceType: root.resourceType as UploadReferenceRecord["resourceType"],
    resourceId,
    resourceVersion,
    subjectType,
    subjectId,
    subjectVersion,
    displayOrder,
    governanceEpoch,
    altText,
    sourceManifestDigest,
    governanceSealDigest,
    targetSetDigest,
    lastOrderCommand,
    state: root.state as UploadReferenceRecord["state"],
    version,
    attachedAt,
    detachedAt,
    attachCommand,
    detachCommand,
  })
  if (record.state === "ACTIVE") {
    const expectedVersion =
      record.lastOrderCommand?.resultVersion ??
      record.attachCommand.resultVersion
    if (record.version !== expectedVersion) {
      throw new PersistenceDocumentError("Upload reference active version")
    }
  }
  if (
    record.state === "DETACHED" &&
    record.version !== record.detachCommand!.resultVersion
  ) {
    throw new PersistenceDocumentError("Upload reference detached version")
  }
  return record
}

export function mapUploadReferenceToDocument(
  record: PersistedUploadReferenceRecord
): UploadReferenceDocument {
  const v4RecordKeys = [
    "schemaVersion",
    "referenceId",
    "uploadId",
    "ownerUserId",
    "purpose",
    "referenceType",
    "resourceType",
    "resourceId",
    "resourceVersion",
    "parentAuthorityDigest",
    "subjectType",
    "subjectId",
    "subjectVersion",
    "displayOrder",
    "governanceEpoch",
    "altText",
    "publicMediaRef",
    "sourceReferenceId",
    "sourceReferenceVersion",
    "sourceManifestId",
    "sourceManifestDigest",
    "sourceObjectVersion",
    "sourceSha256",
    "sourceSizeBytes",
    "sourceDetectedMimeType",
    "governanceSealSchemaVersion",
    "governanceSealDigest",
    "effectiveDecisionCount",
    "effectiveDecisionSetDigest",
    "acceptedOrderWatermark",
    "targetSetSchemaVersion",
    "targetSetDigest",
    "targets",
    "retentionAuthorityEpoch",
    "holdEpoch",
    "activeHoldSetDigest",
    "deliveryFence",
    "mediaAuthorityDigest",
    "mediaFreezeCoreDigest",
    "lastOrderCommand",
    "state",
    "version",
    "attachedAt",
    "detachedAt",
    "attachCommand",
    "detachCommand",
  ]
  if (isUploadReferenceV4PublicBinding(record)) {
    readPersistenceRecord(
      record,
      v4RecordKeys,
      [],
      "Upload public binding record"
    )
    const document: UploadReferenceDocument = {
      _id: record.referenceId,
      schemaVersion: UPLOAD_REFERENCE_SCHEMA_VERSION_V4,
      uploadId: record.uploadId,
      ownerUserId: record.ownerUserId,
      purposeCode: record.purpose,
      referenceType: record.referenceType,
      resourceType: record.resourceType,
      resourceId: record.resourceId,
      resourceVersion: record.resourceVersion,
      parentAuthorityDigest: record.parentAuthorityDigest,
      subjectType: record.subjectType,
      subjectId: record.subjectId,
      subjectVersion: record.subjectVersion,
      displayOrder: record.displayOrder,
      governanceEpoch: record.governanceEpoch,
      altText: record.altText,
      publicMediaRef: record.publicMediaRef,
      sourceReferenceId: record.sourceReferenceId,
      sourceReferenceVersion: record.sourceReferenceVersion,
      sourceManifestId: record.sourceManifestId,
      sourceManifestDigest: record.sourceManifestDigest,
      sourceObjectVersion: record.sourceObjectVersion,
      sourceSha256: record.sourceSha256,
      sourceSizeBytes: record.sourceSizeBytes,
      sourceDetectedMimeType: record.sourceDetectedMimeType,
      governanceSealSchemaVersion: record.governanceSealSchemaVersion,
      governanceSealDigest: record.governanceSealDigest,
      effectiveDecisionCount: record.effectiveDecisionCount,
      effectiveDecisionSetDigest: record.effectiveDecisionSetDigest,
      acceptedOrderWatermark: record.acceptedOrderWatermark,
      targetSetSchemaVersion: record.targetSetSchemaVersion,
      targetSetDigest: record.targetSetDigest,
      targets: Object.freeze(
        record.targets.map((target) => Object.freeze({ ...target }))
      ) as UploadPublicBindingTargetIdentitiesV4,
      retentionAuthorityEpoch: record.retentionAuthorityEpoch,
      holdEpoch: record.holdEpoch,
      activeHoldSetDigest: record.activeHoldSetDigest,
      deliveryFence: record.deliveryFence,
      mediaAuthorityDigest: record.mediaAuthorityDigest,
      mediaFreezeCoreDigest: record.mediaFreezeCoreDigest,
      lastOrderCommand: record.lastOrderCommand,
      state: record.state,
      version: record.version,
      attachedAt: new Date(record.attachedAt.getTime()),
      detachedAt:
        record.detachedAt === null
          ? null
          : new Date(record.detachedAt.getTime()),
      attachCommand: record.attachCommand,
      detachCommand: record.detachCommand,
    }
    mapUploadReferenceDocumentToRecord(document)
    return Object.freeze(document)
  }
  const keys = Reflect.ownKeys(record)
  if (
    keys.includes("schemaVersion") ||
    v4RecordKeys.some(
      (key) =>
        ![
          "referenceId",
          "uploadId",
          "ownerUserId",
          "purpose",
          "referenceType",
          "resourceType",
          "resourceId",
          "resourceVersion",
          "subjectType",
          "subjectId",
          "subjectVersion",
          "displayOrder",
          "governanceEpoch",
          "altText",
          "sourceManifestDigest",
          "governanceSealDigest",
          "targetSetDigest",
          "lastOrderCommand",
          "state",
          "version",
          "attachedAt",
          "detachedAt",
          "attachCommand",
          "detachCommand",
        ].includes(key) && keys.includes(key)
    )
  ) {
    throw new PersistenceDocumentError("Upload reference v4 authority")
  }
  const v2Authority = [
    record.subjectType,
    record.subjectId,
    record.subjectVersion,
    record.displayOrder,
    record.governanceEpoch,
  ]
  const v3Authority = [
    record.sourceManifestDigest,
    record.governanceSealDigest,
    record.targetSetDigest,
  ]
  const hasAnyV2Authority =
    v2Authority.some((value) => value !== null) || record.altText !== null
  const hasCompleteV2Authority = v2Authority.every((value) => value !== null)
  const hasAnyV3Authority = v3Authority.some((value) => value !== null)
  const hasCompleteV3Authority = v3Authority.every((value) => value !== null)
  if (
    hasAnyV2Authority !== hasCompleteV2Authority ||
    hasAnyV3Authority !== hasCompleteV3Authority ||
    (hasCompleteV3Authority && !hasCompleteV2Authority)
  ) {
    throw new PersistenceDocumentError("Upload reference v3 authority")
  }
  const schemaVersion = hasCompleteV3Authority
    ? UPLOAD_REFERENCE_SCHEMA_VERSION_V3
    : hasCompleteV2Authority
      ? UPLOAD_REFERENCE_SCHEMA_VERSION_V2
      : UPLOAD_REFERENCE_SCHEMA_VERSION
  if (
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V2 ||
    schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3
  ) {
    validateV2Subject(
      {
        purposeCode: record.purpose,
        referenceType: record.referenceType,
        resourceType: record.resourceType,
        resourceId: record.resourceId,
        resourceVersion: record.resourceVersion,
      },
      record.subjectType,
      record.subjectId,
      record.subjectVersion,
      record.displayOrder,
      record.governanceEpoch,
      record.altText
    )
  }
  const document: UploadReferenceDocument = {
    _id: record.referenceId,
    schemaVersion,
    uploadId: record.uploadId,
    ownerUserId: record.ownerUserId,
    purposeCode: record.purpose,
    referenceType: record.referenceType,
    resourceType: record.resourceType,
    resourceId: record.resourceId,
    resourceVersion: record.resourceVersion,
    ...(schemaVersion >= UPLOAD_REFERENCE_SCHEMA_VERSION_V2
      ? {
          subjectType: record.subjectType!,
          subjectId: record.subjectId!,
          subjectVersion: record.subjectVersion!,
          displayOrder: record.displayOrder!,
          governanceEpoch: record.governanceEpoch!,
          altText: record.altText,
        }
      : {}),
    ...(schemaVersion === UPLOAD_REFERENCE_SCHEMA_VERSION_V3
      ? {
          sourceManifestDigest: record.sourceManifestDigest!,
          governanceSealDigest: record.governanceSealDigest!,
          targetSetDigest: record.targetSetDigest!,
          lastOrderCommand: record.lastOrderCommand,
        }
      : {}),
    state: record.state,
    version: record.version,
    attachedAt: record.attachedAt,
    detachedAt: record.detachedAt,
    attachCommand: record.attachCommand,
    detachCommand: record.detachCommand,
  }
  mapUploadReferenceDocumentToRecord(document)
  return Object.freeze(document)
}
