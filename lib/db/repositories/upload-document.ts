import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import {
  parseDate,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parseNullableDate,
  parseNullableUuid,
  parsePositiveInteger,
  parseSafeInteger,
  readPersistenceRecord,
  PersistenceDocumentError,
} from "@/lib/db/repositories/service-persistence"
import {
  EMPTY_UPLOAD_DECISION_SET_DIGEST,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
  EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
  digestGovernanceSeal,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_DECISION_RESULTS,
  UPLOAD_DECISION_SOURCES,
  UPLOAD_DECISION_TYPES,
  UPLOAD_EXPOSURE_CLASSES,
  UPLOAD_GOVERNANCE_SEAL_STATUSES,
  UPLOAD_PARENT_RELATIONSHIPS,
  UPLOAD_PARENT_TYPES,
  UPLOAD_SCHEMA_VERSION,
  UPLOAD_SCHEMA_VERSION_V7,
  UPLOAD_STORAGE_PROVIDERS,
  UPLOAD_STATES,
  type PersistedUploadRecord,
  type UploadGovernanceDecisionEvidence,
  type UploadGovernanceSeal,
  type UploadMalwareAttemptReceiptV1,
  type UploadMalwareClaimReceiptV1,
  type UploadObjectManifest,
  type UploadRecord,
  type UploadRecordV7,
  type UploadScanAttempt,
  type UploadTargetSet,
} from "@/lib/uploads/contracts"
import { normalizeUploadFilename } from "@/lib/uploads/input"
import {
  validateUploadObjectManifest,
  validateUploadTargetSet,
} from "@/lib/uploads/manifest"
import { getUploadParentRule } from "@/lib/uploads/parent-binding"
import {
  getUploadPurposeMaximumExposure,
  isDefinedUploadPurpose,
  isUploadExposureAllowedForPurpose,
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
} from "@/lib/uploads/policy"
import {
  isExactInitialUploadRecord,
  validateUploadMalwareAttemptReceiptV1,
  validateUploadMalwareClaimReceiptV1,
  validateUploadRecordV7,
  isValidIntentCreatedUploadRecord,
} from "@/lib/uploads/record"
import {
  computeGovernanceWorkNextAttemptAt,
  digestImmutableObjectProof,
  digestServiceMediaTargetManifestV2,
  digestServiceMediaTargetSetV2,
  SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  type ImmutableObjectProofV1,
  type UploadTargetObjectManifestV2,
  type UploadTargetSetV2,
} from "@/lib/uploads/governance-work"

const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u

type UploadDocumentBase = Readonly<{
  _id: string
  ownerUserId: InternalUserId
  purposeCode: UploadRecord["purpose"]
  parentType: UploadRecord["parentType"]
  parentId: string
  parentVersion: number
  parentRelationship: UploadRecord["parentRelationship"]
  parentAuthorityDigest: string
  maximumExposure: UploadRecord["maximumExposure"]
  exposureClass: UploadRecord["exposureClass"]
  purposePolicyVersion: string
  purposePolicyDigest: string
  governancePolicyVersion: string
  state: UploadRecord["state"]
  version: number
  clientFilename: string
  clientDeclaredMimeType: string
  clientDeclaredSizeBytes: number
  clientDeclaredSha256: string | null
  detectedMimeType: string | null
  sizeBytes: number | null
  checksumDigest: string | null
  sourceManifest: UploadRecord["sourceManifest"]
  scanAttemptNumber: number
  intentExpiresAt: Date
  expiredAt: Date | null
  nextAttemptAt: Date | null
  intentIdempotencyKeyDigest: string
  intentCommandDigest: string
  intentResultVersion: 1
  requestId: string
  correlationId: string
  publicReasonCode: string | null
  governanceEpoch: number
  acceptedOrderWatermark: number
  effectiveDecisionCount: number
  effectiveDecisionSetDigest: string
  governanceSeal: UploadGovernanceSeal | null
  governanceSealStatus: UploadRecord["governanceSealStatus"]
  referenceEpoch: number
  activeReferenceCount: number
  activeReferenceSetDigest: string
  holdEpoch: number
  activeHoldCount: number
  activeHoldSetDigest: string
  deliveryFence: number
  deletionReceiptId: string | null
  deletionReceiptDigest: string | null
  createdAt: Date
  updatedAt: Date
  deletionState: UploadRecord["retention"]["deletionState"]
  deletedAt: Date | null
  retentionClass: string
  retentionPolicyVersion: string
  retentionPolicyDigest: string
  retentionAuthorityEpoch: number
  retentionPeriodMs: number
  rootPurgeDelayMs: number
  purgeAfter: Date | null
  purgeEligibleAt: Date | null
  firstQuarantinedAt: Date | null
  firstRejectedAt: Date | null
  lastReferenceDetachedAt: Date | null
  firstFinalizedUnreferencedAt: Date | null
  malwareScheduleOriginAt: Date | null
  byteDeletionEligibleAt: Date | null
}>

export type UploadDocumentV6 = UploadDocumentBase &
  Readonly<{
    schemaVersion: typeof UPLOAD_SCHEMA_VERSION
    targetSet: UploadTargetSet
    currentScanAttempt: UploadScanAttempt | null
  }>

export type UploadDocumentV7 = UploadDocumentBase &
  Readonly<{
    schemaVersion: typeof UPLOAD_SCHEMA_VERSION_V7
    targetSet: UploadTargetSet | UploadTargetSetV2
    currentScanAttempt: UploadMalwareClaimReceiptV1 | null
    scanAttemptReceipts: readonly UploadMalwareAttemptReceiptV1[]
  }>

export type UploadDocument = UploadDocumentV6 | UploadDocumentV7

export type UploadOwnerProjectionDocument = Readonly<{
  _id: string
  purposeCode: UploadRecord["purpose"]
  parentType: UploadRecord["parentType"]
  parentId: string
  state: UploadRecord["state"]
  clientFilename: string
  clientDeclaredMimeType: string
  clientDeclaredSizeBytes: number
  createdAt: Date
  updatedAt: Date
  intentExpiresAt: Date
  publicReasonCode: string | null
}>

export const UPLOAD_DOCUMENT_PROJECTION = Object.freeze({
  _id: 1,
  schemaVersion: 1,
  ownerUserId: 1,
  purposeCode: 1,
  parentType: 1,
  parentId: 1,
  parentVersion: 1,
  parentRelationship: 1,
  parentAuthorityDigest: 1,
  maximumExposure: 1,
  exposureClass: 1,
  purposePolicyVersion: 1,
  purposePolicyDigest: 1,
  governancePolicyVersion: 1,
  state: 1,
  version: 1,
  clientFilename: 1,
  clientDeclaredMimeType: 1,
  clientDeclaredSizeBytes: 1,
  clientDeclaredSha256: 1,
  detectedMimeType: 1,
  sizeBytes: 1,
  checksumDigest: 1,
  sourceManifest: 1,
  targetSet: 1,
  scanAttemptNumber: 1,
  currentScanAttempt: 1,
  intentExpiresAt: 1,
  expiredAt: 1,
  nextAttemptAt: 1,
  intentIdempotencyKeyDigest: 1,
  intentCommandDigest: 1,
  intentResultVersion: 1,
  requestId: 1,
  correlationId: 1,
  publicReasonCode: 1,
  governanceEpoch: 1,
  acceptedOrderWatermark: 1,
  effectiveDecisionCount: 1,
  effectiveDecisionSetDigest: 1,
  governanceSeal: 1,
  governanceSealStatus: 1,
  referenceEpoch: 1,
  activeReferenceCount: 1,
  activeReferenceSetDigest: 1,
  holdEpoch: 1,
  activeHoldCount: 1,
  activeHoldSetDigest: 1,
  deliveryFence: 1,
  deletionReceiptId: 1,
  deletionReceiptDigest: 1,
  createdAt: 1,
  updatedAt: 1,
  deletionState: 1,
  deletedAt: 1,
  retentionClass: 1,
  retentionPolicyVersion: 1,
  retentionPolicyDigest: 1,
  retentionAuthorityEpoch: 1,
  retentionPeriodMs: 1,
  rootPurgeDelayMs: 1,
  purgeAfter: 1,
  purgeEligibleAt: 1,
  firstQuarantinedAt: 1,
  firstRejectedAt: 1,
  lastReferenceDetachedAt: 1,
  firstFinalizedUnreferencedAt: 1,
  malwareScheduleOriginAt: 1,
  byteDeletionEligibleAt: 1,
} as const satisfies Record<keyof UploadDocumentV6, 1>)

export const UPLOAD_DOCUMENT_V7_PROJECTION = Object.freeze({
  ...UPLOAD_DOCUMENT_PROJECTION,
  scanAttemptReceipts: 1,
} as const satisfies Record<keyof UploadDocumentV7, 1>)

/** Union projection for strict schema dispatch; v6 reads simply omit the v7 key. */
export const UPLOAD_DOCUMENT_READ_PROJECTION = UPLOAD_DOCUMENT_V7_PROJECTION

export const UPLOAD_OWNER_PROJECTION = Object.freeze({
  _id: 1,
  purposeCode: 1,
  parentType: 1,
  parentId: 1,
  state: 1,
  clientFilename: 1,
  clientDeclaredMimeType: 1,
  clientDeclaredSizeBytes: 1,
  createdAt: 1,
  updatedAt: 1,
  intentExpiresAt: 1,
  publicReasonCode: 1,
} as const satisfies Record<keyof UploadOwnerProjectionDocument, 1>)

function safeToken(value: unknown, label: string): string {
  if (typeof value !== "string" || !SAFE_TOKEN_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function nullableToken(value: unknown, label: string): string | null {
  return value === null ? null : safeToken(value, label)
}

function mime(value: unknown, label: string): string {
  if (typeof value !== "string" || !MIME_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function nullableDigest(value: unknown, label: string): string | null {
  return value === null ? null : parseLowercaseSha256Digest(value, label)
}

function parseScanAttempt(value: unknown): UploadScanAttempt | null {
  if (value === null) return null
  const root = readPersistenceRecord(
    value,
    [
      "attemptId",
      "leaseId",
      "uploadId",
      "attemptNumber",
      "status",
      "sourceManifestDigest",
      "scanPolicyId",
      "scanPolicyVersion",
      "providerCode",
      "rootVersionAtStart",
      "governanceEpochAtStart",
      "startedAt",
      "leaseExpiresAt",
      "maximumLeaseMs",
      "acceptedDecisionId",
    ],
    [],
    "Upload scan attempt"
  )
  if (!["ACTIVE", "ACCEPTED", "ERROR"].includes(root.status as string)) {
    throw new PersistenceDocumentError("Upload scan attempt status")
  }
  const startedAt = parseDate(root.startedAt, "Upload scan startedAt")
  const leaseExpiresAt = parseDate(
    root.leaseExpiresAt,
    "Upload scan leaseExpiresAt"
  )
  const maximumLeaseMs = parsePositiveInteger(
    root.maximumLeaseMs,
    "Upload scan maximumLeaseMs"
  )
  if (
    leaseExpiresAt.getTime() <= startedAt.getTime() ||
    leaseExpiresAt.getTime() - startedAt.getTime() > maximumLeaseMs
  )
    throw new PersistenceDocumentError("Upload scan lease")
  return Object.freeze({
    attemptId: parseLowercaseUuid(root.attemptId, "Upload scan attemptId"),
    leaseId: parseLowercaseUuid(root.leaseId, "Upload scan leaseId"),
    uploadId: parseLowercaseUuid(root.uploadId, "Upload scan uploadId"),
    attemptNumber: parsePositiveInteger(
      root.attemptNumber,
      "Upload scan attemptNumber"
    ),
    status: root.status as UploadScanAttempt["status"],
    sourceManifestDigest: parseLowercaseSha256Digest(
      root.sourceManifestDigest,
      "Upload scan source"
    ),
    scanPolicyId: safeToken(root.scanPolicyId, "Upload scan policyId"),
    scanPolicyVersion: safeToken(
      root.scanPolicyVersion,
      "Upload scan policyVersion"
    ),
    providerCode: safeToken(root.providerCode, "Upload scan provider"),
    rootVersionAtStart: parsePositiveInteger(
      root.rootVersionAtStart,
      "Upload scan root version"
    ),
    governanceEpochAtStart: parseSafeInteger(
      root.governanceEpochAtStart,
      "Upload scan governance epoch"
    ),
    startedAt,
    leaseExpiresAt,
    maximumLeaseMs,
    acceptedDecisionId: parseNullableUuid(
      root.acceptedDecisionId,
      "Upload scan accepted decision"
    ),
  })
}

function parseMalwareClaimReceipt(
  value: unknown
): UploadMalwareClaimReceiptV1 | null {
  if (value === null) return null
  const root = readPersistenceRecord(
    value,
    [
      "schemaVersion",
      "status",
      "attemptId",
      "leaseId",
      "uploadId",
      "attemptNumber",
      "sourceManifestDigest",
      "sourceObjectVersion",
      "sourceSha256",
      "sourceSizeBytes",
      "scanPolicyId",
      "scanPolicyVersion",
      "scanPolicyDigest",
      "providerCode",
      "expectedRootVersion",
      "rootVersionAtClaim",
      "governanceEpochAtClaim",
      "workerPrincipalCode",
      "leaseOwnerId",
      "claimedAt",
      "leaseExpiresAt",
      "maximumLeaseMs",
      "claimReceiptDigest",
    ],
    [],
    "Upload malware claim receipt"
  )
  const claim: UploadMalwareClaimReceiptV1 = Object.freeze({
    schemaVersion:
      root.schemaVersion === 1
        ? 1
        : (() => {
            throw new PersistenceDocumentError("Upload malware claim schema")
          })(),
    status:
      root.status === "ACTIVE"
        ? "ACTIVE"
        : (() => {
            throw new PersistenceDocumentError("Upload malware claim status")
          })(),
    attemptId: parseLowercaseUuid(
      root.attemptId,
      "Upload malware claim attempt"
    ),
    leaseId: parseLowercaseUuid(root.leaseId, "Upload malware claim lease"),
    uploadId: parseLowercaseUuid(root.uploadId, "Upload malware claim upload"),
    attemptNumber: parsePositiveInteger(
      root.attemptNumber,
      "Upload malware claim attempt number"
    ),
    sourceManifestDigest: parseLowercaseSha256Digest(
      root.sourceManifestDigest,
      "Upload malware claim source manifest"
    ),
    sourceObjectVersion: safeToken(
      root.sourceObjectVersion,
      "Upload malware claim source version"
    ),
    sourceSha256: parseLowercaseSha256Digest(
      root.sourceSha256,
      "Upload malware claim source checksum"
    ),
    sourceSizeBytes: parsePositiveInteger(
      root.sourceSizeBytes,
      "Upload malware claim source size"
    ),
    scanPolicyId: safeToken(root.scanPolicyId, "Upload malware claim policy"),
    scanPolicyVersion: safeToken(
      root.scanPolicyVersion,
      "Upload malware claim policy version"
    ),
    scanPolicyDigest: parseLowercaseSha256Digest(
      root.scanPolicyDigest,
      "Upload malware claim policy digest"
    ),
    providerCode: safeToken(root.providerCode, "Upload malware claim provider"),
    expectedRootVersion: parsePositiveInteger(
      root.expectedRootVersion,
      "Upload malware claim expected root version"
    ),
    rootVersionAtClaim: parsePositiveInteger(
      root.rootVersionAtClaim,
      "Upload malware claim root version"
    ),
    governanceEpochAtClaim: parseSafeInteger(
      root.governanceEpochAtClaim,
      "Upload malware claim governance epoch"
    ),
    workerPrincipalCode:
      root.workerPrincipalCode === "service-media-governance-worker-v1"
        ? "service-media-governance-worker-v1"
        : (() => {
            throw new PersistenceDocumentError(
              "Upload malware claim worker principal"
            )
          })(),
    leaseOwnerId: safeToken(
      root.leaseOwnerId,
      "Upload malware claim lease owner"
    ),
    claimedAt: parseDate(root.claimedAt, "Upload malware claim time"),
    leaseExpiresAt: parseDate(
      root.leaseExpiresAt,
      "Upload malware claim expiry"
    ),
    maximumLeaseMs:
      root.maximumLeaseMs === 300_000
        ? 300_000
        : (() => {
            throw new PersistenceDocumentError("Upload malware claim lease")
          })(),
    claimReceiptDigest: parseLowercaseSha256Digest(
      root.claimReceiptDigest,
      "Upload malware claim digest"
    ),
  })
  if (!validateUploadMalwareClaimReceiptV1(claim)) {
    throw new PersistenceDocumentError("Upload malware claim receipt")
  }
  return claim
}

function parseMalwareAttemptReceipt(
  value: unknown
): UploadMalwareAttemptReceiptV1 {
  const root = readPersistenceRecord(
    value,
    [
      "schemaVersion",
      "claim",
      "result",
      "failureClass",
      "failureDisposition",
      "failureCode",
      "normalizedEvidenceDigest",
      "acceptedDecisionId",
      "finishedAt",
      "attemptReceiptDigest",
    ],
    [],
    "Upload malware attempt receipt"
  )
  const claim = parseMalwareClaimReceipt(root.claim)
  if (!claim) {
    throw new PersistenceDocumentError("Upload malware attempt claim")
  }
  const receipt = Object.freeze({
    schemaVersion: root.schemaVersion,
    claim,
    result: root.result,
    failureClass:
      root.failureClass === null
        ? null
        : safeToken(root.failureClass, "Upload malware failure class"),
    failureDisposition:
      root.failureDisposition === null
        ? null
        : safeToken(
            root.failureDisposition,
            "Upload malware failure disposition"
          ),
    failureCode: nullableToken(root.failureCode, "Upload malware failure code"),
    normalizedEvidenceDigest: nullableDigest(
      root.normalizedEvidenceDigest,
      "Upload malware evidence digest"
    ),
    acceptedDecisionId: parseNullableUuid(
      root.acceptedDecisionId,
      "Upload malware accepted decision"
    ),
    finishedAt: parseDate(root.finishedAt, "Upload malware finishedAt"),
    attemptReceiptDigest: parseLowercaseSha256Digest(
      root.attemptReceiptDigest,
      "Upload malware attempt digest"
    ),
  }) as UploadMalwareAttemptReceiptV1
  if (!validateUploadMalwareAttemptReceiptV1(receipt)) {
    throw new PersistenceDocumentError("Upload malware attempt receipt")
  }
  return receipt
}

function malwareReceiptSuccessorPairIsValid(
  previous: UploadMalwareAttemptReceiptV1,
  next: UploadMalwareClaimReceiptV1
): boolean {
  const decisionAdvance = previous.acceptedDecisionId === null ? 0 : 1
  if (previous.result !== "CANCELLED" && previous.result !== "DEPENDENCY_BLOCKED") {
    return (
      next.expectedRootVersion ===
        previous.claim.rootVersionAtClaim + decisionAdvance &&
      next.governanceEpochAtClaim ===
        previous.claim.governanceEpochAtClaim + decisionAdvance
    )
  }
  const rootAdvance =
    next.expectedRootVersion - previous.claim.rootVersionAtClaim
  const governanceAdvance =
    next.governanceEpochAtClaim - previous.claim.governanceEpochAtClaim
  if (previous.result === "DEPENDENCY_BLOCKED") {
    return rootAdvance >= decisionAdvance && governanceAdvance === decisionAdvance
  }
  return (
    rootAdvance >= 0 &&
    governanceAdvance >= 0 &&
    governanceAdvance <= rootAdvance
  )
}

function exactDenseArray(value: unknown, length: number): value is unknown[] {
  if (!Array.isArray(value) || value.length !== length) return false
  const descriptors = Object.getOwnPropertyDescriptors(value)
  return (
    Object.getOwnPropertySymbols(value).length === 0 &&
    Object.keys(descriptors)
      .filter((key) => key !== "length")
      .join("|") ===
      Array.from({ length }, (_, index) => String(index)).join("|")
  )
}

function boundedString(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 512 ||
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function parseIsoDate(value: unknown, label: string): string {
  if (typeof value !== "string") throw new PersistenceDocumentError(label)
  const parsed = new Date(value)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString() !== value) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function parseImmutableObjectProof(
  value: unknown,
  label: string
): ImmutableObjectProofV1 {
  const root = readPersistenceRecord(
    value,
    [
      "schemaVersion",
      "storageProvider",
      "logicalBucketCode",
      "objectIdentityDigest",
      "applicationObjectVersion",
      "storageEntityTag",
      "exactSizeBytes",
      "sha256",
      "contentType",
      "sourceManifestDigest",
      "transformParametersDigest",
      "variantTransformAuthorityDigest",
      "technicalVariant",
      "targetMaximumWidth",
      "conditionalCreate",
      "postWriteReadVerified",
      "verifiedAt",
      "proofDigest",
    ],
    [],
    label
  )
  if (
    root.schemaVersion !== 1 ||
    !UPLOAD_STORAGE_PROVIDERS.includes(
      root.storageProvider as ImmutableObjectProofV1["storageProvider"]
    ) ||
    root.logicalBucketCode !== "public_derivative" ||
    root.contentType !== "image/webp" ||
    !["THUMBNAIL", "PREVIEW", "PRIMARY"].includes(
      root.technicalVariant as string
    ) ||
    ![480, 960, 1600].includes(root.targetMaximumWidth as number) ||
    root.conditionalCreate !== true ||
    root.postWriteReadVerified !== true
  ) {
    throw new PersistenceDocumentError(label)
  }
  const proof: ImmutableObjectProofV1 = Object.freeze({
    schemaVersion: 1,
    storageProvider:
      root.storageProvider as ImmutableObjectProofV1["storageProvider"],
    logicalBucketCode: "public_derivative",
    objectIdentityDigest: parseLowercaseSha256Digest(
      root.objectIdentityDigest,
      `${label} identity`
    ),
    applicationObjectVersion: safeToken(
      root.applicationObjectVersion,
      `${label} object version`
    ),
    storageEntityTag: safeToken(root.storageEntityTag, `${label} entity tag`),
    exactSizeBytes: parsePositiveInteger(root.exactSizeBytes, `${label} size`),
    sha256: parseLowercaseSha256Digest(root.sha256, `${label} checksum`),
    contentType: "image/webp",
    sourceManifestDigest: parseLowercaseSha256Digest(
      root.sourceManifestDigest,
      `${label} source`
    ),
    transformParametersDigest: parseLowercaseSha256Digest(
      root.transformParametersDigest,
      `${label} transform`
    ),
    variantTransformAuthorityDigest: parseLowercaseSha256Digest(
      root.variantTransformAuthorityDigest,
      `${label} variant authority`
    ),
    technicalVariant:
      root.technicalVariant as ImmutableObjectProofV1["technicalVariant"],
    targetMaximumWidth:
      root.targetMaximumWidth as ImmutableObjectProofV1["targetMaximumWidth"],
    conditionalCreate: true,
    postWriteReadVerified: true,
    verifiedAt: parseDate(root.verifiedAt, `${label} verifiedAt`),
    proofDigest: parseLowercaseSha256Digest(
      root.proofDigest,
      `${label} digest`
    ),
  })
  const { proofDigest, ...facts } = proof
  if (proofDigest !== digestImmutableObjectProof(facts)) {
    throw new PersistenceDocumentError(`${label} digest`)
  }
  return proof
}

function parseTargetManifestV2(
  value: unknown,
  source: UploadObjectManifest,
  index: number
): UploadTargetObjectManifestV2 {
  const root = readPersistenceRecord(
    value,
    [
      "schemaVersion",
      "manifestId",
      "manifestDigest",
      "role",
      "variant",
      "storageProvider",
      "bucketCode",
      "objectKey",
      "objectVersion",
      "checksumAlgorithm",
      "checksumDigest",
      "actualSizeBytes",
      "detectedMimeType",
      "sourceManifestDigest",
      "relationshipType",
      "transformPolicyId",
      "transformPolicyVersion",
      "transformParametersDigest",
      "bindingPolicyId",
      "bindingPolicyVersion",
      "boundAtIso",
      "targetMaximumWidth",
      "variantTransformAuthorityDigest",
      "immutableObjectProof",
    ],
    [],
    "Upload target manifest v2"
  )
  const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS[index]
  if (
    !slot ||
    root.schemaVersion !== 2 ||
    root.role !== "PUBLIC_DERIVATIVE" ||
    root.variant !== slot.variant ||
    !UPLOAD_STORAGE_PROVIDERS.includes(
      root.storageProvider as UploadTargetObjectManifestV2["storageProvider"]
    ) ||
    root.bucketCode !== "public_derivative" ||
    root.checksumAlgorithm !== "sha256" ||
    root.detectedMimeType !== "image/webp" ||
    root.sourceManifestDigest !== source.manifestDigest ||
    root.relationshipType !== slot.relationshipType ||
    root.transformPolicyId !== SERVICE_MEDIA_DERIVATIVE_POLICY_ID ||
    root.transformPolicyVersion !== SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION ||
    root.bindingPolicyId !== SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID ||
    root.bindingPolicyVersion !==
      SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION ||
    root.targetMaximumWidth !== slot.targetMaximumWidth
  ) {
    throw new PersistenceDocumentError("Upload target manifest v2")
  }
  const proof = parseImmutableObjectProof(
    root.immutableObjectProof,
    "Upload target immutable proof"
  )
  const target: UploadTargetObjectManifestV2 = Object.freeze({
    schemaVersion: 2,
    manifestId: parseLowercaseUuid(
      root.manifestId,
      "Upload target manifest id"
    ),
    manifestDigest: parseLowercaseSha256Digest(
      root.manifestDigest,
      "Upload target manifest digest"
    ),
    role: "PUBLIC_DERIVATIVE",
    variant: slot.variant,
    storageProvider:
      root.storageProvider as UploadTargetObjectManifestV2["storageProvider"],
    bucketCode: "public_derivative",
    objectKey: boundedString(root.objectKey, "Upload target object key"),
    objectVersion: safeToken(
      root.objectVersion,
      "Upload target object version"
    ),
    checksumAlgorithm: "sha256",
    checksumDigest: parseLowercaseSha256Digest(
      root.checksumDigest,
      "Upload target checksum"
    ),
    actualSizeBytes: parsePositiveInteger(
      root.actualSizeBytes,
      "Upload target size"
    ),
    detectedMimeType: "image/webp",
    sourceManifestDigest: source.manifestDigest,
    relationshipType: slot.relationshipType,
    transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
    transformParametersDigest: parseLowercaseSha256Digest(
      root.transformParametersDigest,
      "Upload target transform digest"
    ),
    bindingPolicyId: SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID,
    bindingPolicyVersion: SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION,
    boundAtIso: parseIsoDate(root.boundAtIso, "Upload target boundAt"),
    targetMaximumWidth: slot.targetMaximumWidth,
    variantTransformAuthorityDigest: parseLowercaseSha256Digest(
      root.variantTransformAuthorityDigest,
      "Upload target variant authority"
    ),
    immutableObjectProof: proof,
  })
  if (
    proof.storageProvider !== target.storageProvider ||
    proof.applicationObjectVersion !== target.objectVersion ||
    proof.exactSizeBytes !== target.actualSizeBytes ||
    proof.sha256 !== target.checksumDigest ||
    proof.contentType !== target.detectedMimeType ||
    proof.sourceManifestDigest !== target.sourceManifestDigest ||
    proof.transformParametersDigest !== target.transformParametersDigest ||
    proof.variantTransformAuthorityDigest !==
      target.variantTransformAuthorityDigest ||
    proof.technicalVariant !== target.variant ||
    proof.targetMaximumWidth !== target.targetMaximumWidth
  ) {
    throw new PersistenceDocumentError("Upload target proof lineage")
  }
  const { manifestDigest, ...facts } = target
  if (manifestDigest !== digestServiceMediaTargetManifestV2(facts)) {
    throw new PersistenceDocumentError("Upload target manifest digest")
  }
  return target
}

function parseTargetSetV2(
  value: unknown,
  source: UploadObjectManifest | null
): UploadTargetSetV2 {
  if (!source) throw new PersistenceDocumentError("Upload target set source")
  const root = readPersistenceRecord(
    value,
    [
      "schemaVersion",
      "sourceManifestDigest",
      "targetCount",
      "targetSetDigest",
      "targets",
    ],
    [],
    "Upload target set v2"
  )
  if (
    root.schemaVersion !== 2 ||
    root.sourceManifestDigest !== source.manifestDigest ||
    root.targetCount !== 3 ||
    !exactDenseArray(root.targets, 3)
  ) {
    throw new PersistenceDocumentError("Upload target set v2")
  }
  const targets = Object.freeze(
    root.targets.map((target, index) =>
      parseTargetManifestV2(target, source, index)
    )
  ) as readonly [
    UploadTargetObjectManifestV2,
    UploadTargetObjectManifestV2,
    UploadTargetObjectManifestV2,
  ]
  if (new Set(targets.map((target) => target.storageProvider)).size !== 1) {
    throw new PersistenceDocumentError("Upload target storage authority")
  }
  const targetSet: UploadTargetSetV2 = Object.freeze({
    schemaVersion: 2,
    sourceManifestDigest: source.manifestDigest,
    targetCount: 3,
    targetSetDigest: parseLowercaseSha256Digest(
      root.targetSetDigest,
      "Upload target set digest"
    ),
    targets,
  })
  if (
    targetSet.targetSetDigest !==
    digestServiceMediaTargetSetV2({
      sourceManifestDigest: source.manifestDigest,
      transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
      transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
      targets,
    })
  ) {
    throw new PersistenceDocumentError("Upload target set digest")
  }
  return targetSet
}

function parseSeal(value: unknown): UploadGovernanceSeal | null {
  if (value === null) return null
  const root = readPersistenceRecord(
    value,
    [
      "schemaVersion",
      "sealDigest",
      "governanceEpoch",
      "acceptedOrderWatermark",
      "effectiveDecisionCount",
      "effectiveDecisionSetDigest",
      "effectiveDecisions",
      "sourceManifestDigest",
      "sealedAt",
    ],
    [],
    "Upload governance seal"
  )
  if (root.schemaVersion !== 2 && root.schemaVersion !== 3) {
    throw new PersistenceDocumentError("Upload governance seal schema")
  }
  const sealSchemaVersion = root.schemaVersion as 2 | 3
  const decisionEvidenceKeys =
    sealSchemaVersion === 3
      ? ([
          "decisionId",
          "decisionType",
          "decisionSource",
          "result",
          "acceptedOrder",
          "sourceManifestDigest",
          "providerCode",
          "providerEventDigest",
          "policyId",
          "policyVersion",
          "scanAttemptId",
          "scanLeaseId",
          "governanceEpoch",
          "normalizedEvidenceDigest",
        ] as const)
      : ([
          "decisionId",
          "decisionType",
          "decisionSource",
          "result",
          "acceptedOrder",
          "sourceManifestDigest",
          "providerCode",
          "providerEventDigest",
          "policyId",
          "policyVersion",
          "scanAttemptId",
          "scanLeaseId",
          "governanceEpoch",
        ] as const)
  const decisionRoot = readPersistenceRecord(
    root.effectiveDecisions,
    [
      "MALWARE_SCAN",
      "MEDIA_INTEGRITY",
      "IMAGE_SAFETY",
      "CONTENT_MODERATION",
      "FACE_DETECTION",
    ],
    [],
    "Upload governance seal decisions"
  )
  const decisions = Object.fromEntries(
    UPLOAD_DECISION_TYPES.map((decisionType) => {
      const candidate = decisionRoot[decisionType]
      if (candidate === null) return [decisionType, null]
      const evidence = readPersistenceRecord(
        candidate,
        [...decisionEvidenceKeys],
        [],
        `Upload governance seal ${decisionType}`
      )
      if (
        evidence.decisionType !== decisionType ||
        !UPLOAD_DECISION_SOURCES.includes(
          evidence.decisionSource as UploadGovernanceDecisionEvidence["decisionSource"]
        ) ||
        !UPLOAD_DECISION_RESULTS.includes(
          evidence.result as UploadGovernanceDecisionEvidence["result"]
        ) ||
        (decisionType === "MALWARE_SCAN") !==
          (evidence.scanAttemptId !== null && evidence.scanLeaseId !== null)
      ) {
        throw new PersistenceDocumentError("Upload governance seal decision")
      }
      const decisionEvidence = Object.freeze({
        decisionId: parseLowercaseUuid(
          evidence.decisionId,
          "Upload governance decision id"
        ),
        decisionType,
        decisionSource:
          evidence.decisionSource as UploadGovernanceDecisionEvidence["decisionSource"],
        result: evidence.result as UploadGovernanceDecisionEvidence["result"],
        acceptedOrder: parsePositiveInteger(
          evidence.acceptedOrder,
          "Upload governance accepted order"
        ),
        sourceManifestDigest: parseLowercaseSha256Digest(
          evidence.sourceManifestDigest,
          "Upload governance decision source"
        ),
        providerCode: safeToken(
          evidence.providerCode,
          "Upload governance decision provider"
        ),
        providerEventDigest: nullableDigest(
          evidence.providerEventDigest,
          "Upload governance decision provider event"
        ),
        policyId: safeToken(
          evidence.policyId,
          "Upload governance decision policy"
        ),
        policyVersion: safeToken(
          evidence.policyVersion,
          "Upload governance decision policy version"
        ),
        scanAttemptId: parseNullableUuid(
          evidence.scanAttemptId,
          "Upload governance scan attempt"
        ),
        scanLeaseId: parseNullableUuid(
          evidence.scanLeaseId,
          "Upload governance scan lease"
        ),
        governanceEpoch: parsePositiveInteger(
          evidence.governanceEpoch,
          "Upload governance decision epoch"
        ),
        ...(sealSchemaVersion === 3
          ? {
              normalizedEvidenceDigest:
                evidence.normalizedEvidenceDigest === null
                  ? null
                  : parseLowercaseSha256Digest(
                      evidence.normalizedEvidenceDigest,
                      "Upload governance normalized evidence digest"
                    ),
            }
          : {}),
      }) as UploadGovernanceDecisionEvidence
      return [decisionType, decisionEvidence]
    })
  ) as Record<
    (typeof UPLOAD_DECISION_TYPES)[number],
    UploadGovernanceDecisionEvidence | null
  >
  const sealedAt = parseDate(root.sealedAt, "Upload governance sealedAt")
  const seal: UploadGovernanceSeal = Object.freeze({
    schemaVersion: sealSchemaVersion,
    sealDigest: parseLowercaseSha256Digest(
      root.sealDigest,
      "Upload governance seal digest"
    ),
    governanceEpoch: parseSafeInteger(
      root.governanceEpoch,
      "Upload governance seal epoch"
    ),
    acceptedOrderWatermark: parseSafeInteger(
      root.acceptedOrderWatermark,
      "Upload governance seal watermark"
    ),
    effectiveDecisionCount: parseSafeInteger(
      root.effectiveDecisionCount,
      "Upload governance seal count"
    ),
    effectiveDecisionSetDigest: parseLowercaseSha256Digest(
      root.effectiveDecisionSetDigest,
      "Upload governance decision digest"
    ),
    effectiveDecisions: Object.freeze({ ...decisions }),
    sourceManifestDigest: parseLowercaseSha256Digest(
      root.sourceManifestDigest,
      "Upload governance source"
    ),
    sealedAt,
  })
  const effective = Object.values(seal.effectiveDecisions).filter(
    (decision): decision is UploadGovernanceDecisionEvidence =>
      decision !== null
  )
  if (
    effective.length !== seal.effectiveDecisionCount ||
    new Set(effective.map((decision) => decision.decisionType)).size !==
      effective.length ||
    new Set(effective.map((decision) => decision.acceptedOrder)).size !==
      effective.length ||
    effective.some(
      (decision) =>
        decision.sourceManifestDigest !== seal.sourceManifestDigest ||
        decision.acceptedOrder > seal.acceptedOrderWatermark ||
        decision.governanceEpoch > seal.governanceEpoch
    )
  ) {
    throw new PersistenceDocumentError("Upload governance seal evidence")
  }
  const { sealDigest, ...facts } = seal
  if (sealDigest !== digestGovernanceSeal(facts)) {
    throw new PersistenceDocumentError("Upload governance seal digest")
  }
  return seal
}

function makeRecord(root: Record<string, unknown>): PersistedUploadRecord {
  const schemaVersion = root.schemaVersion
  if (
    (schemaVersion !== UPLOAD_SCHEMA_VERSION &&
      schemaVersion !== UPLOAD_SCHEMA_VERSION_V7) ||
    !isDefinedUploadPurpose(root.purposeCode) ||
    (schemaVersion === UPLOAD_SCHEMA_VERSION_V7 &&
      root.purposeCode !== "service_media")
  ) {
    throw new PersistenceDocumentError("Upload schema or purpose")
  }
  if (
    !UPLOAD_PARENT_TYPES.includes(
      root.parentType as UploadRecord["parentType"]
    ) ||
    !UPLOAD_PARENT_RELATIONSHIPS.includes(
      root.parentRelationship as UploadRecord["parentRelationship"]
    ) ||
    !UPLOAD_EXPOSURE_CLASSES.includes(
      root.maximumExposure as UploadRecord["maximumExposure"]
    ) ||
    !UPLOAD_EXPOSURE_CLASSES.includes(
      root.exposureClass as UploadRecord["exposureClass"]
    ) ||
    !UPLOAD_STATES.includes(root.state as UploadRecord["state"]) ||
    !UPLOAD_GOVERNANCE_SEAL_STATUSES.includes(
      root.governanceSealStatus as UploadRecord["governanceSealStatus"]
    )
  )
    throw new PersistenceDocumentError("Upload classification")
  const rule = getUploadParentRule(root.purposeCode)
  if (
    root.parentType !== rule.parentType ||
    !rule.relationships.includes(
      root.parentRelationship as UploadRecord["parentRelationship"]
    ) ||
    root.maximumExposure !==
      getUploadPurposeMaximumExposure(root.purposeCode) ||
    !isUploadExposureAllowedForPurpose(
      root.purposeCode,
      root.exposureClass as UploadRecord["exposureClass"]
    )
  )
    throw new PersistenceDocumentError("Upload purpose authority")

  const rawSourceManifest =
    root.sourceManifest === null ? null : root.sourceManifest
  if (
    rawSourceManifest !== null &&
    !validateUploadObjectManifest(rawSourceManifest)
  ) {
    throw new PersistenceDocumentError("Upload source manifest")
  }
  const sourceManifest: UploadObjectManifest | null =
    rawSourceManifest === null ? null : Object.freeze({ ...rawSourceManifest })
  const targetSet: UploadTargetSet | UploadTargetSetV2 =
    schemaVersion === UPLOAD_SCHEMA_VERSION_V7 &&
    (root.targetSet as { schemaVersion?: unknown })?.schemaVersion === 2
      ? parseTargetSetV2(root.targetSet, sourceManifest)
      : (() => {
          if (!validateUploadTargetSet(root.targetSet, sourceManifest)) {
            throw new PersistenceDocumentError("Upload target set")
          }
          const rawTargetSet = root.targetSet as UploadTargetSet
          return Object.freeze({
            ...rawTargetSet,
            targets: Object.freeze(
              rawTargetSet.targets.map((target) => Object.freeze({ ...target }))
            ),
          })
        })()
  if (
    root.exposureClass !== "public-derivative" &&
    targetSet.targets.some((target) => target.role === "PUBLIC_DERIVATIVE")
  )
    throw new PersistenceDocumentError("Upload target exposure")
  if (
    (root.state === "FINALIZED" && targetSet.targetCount === 0) ||
    (schemaVersion === UPLOAD_SCHEMA_VERSION_V7 &&
      root.state === "FINALIZED" &&
      targetSet.schemaVersion !== 2) ||
    (targetSet.schemaVersion === 2 &&
      (schemaVersion !== UPLOAD_SCHEMA_VERSION_V7 ||
        root.purposeCode !== "service_media")) ||
    (targetSet.targetCount > 0 &&
      !["FINALIZED", "DELETION_PENDING", "DELETED"].includes(
        root.state as string
      )) ||
    (targetSet.targetCount > 0 && sourceManifest === null) ||
    ([
      "OBJECT_RECEIVED",
      "QUARANTINED",
      "SCAN_PENDING",
      "SCANNING",
      "SCAN_ERROR",
      "SCAN_CLEAN",
      "MODERATION_PENDING",
      "APPROVED",
      "FINALIZED",
    ].includes(root.state as string) &&
      sourceManifest === null)
  )
    throw new PersistenceDocumentError("Upload lifecycle lineage")

  const detectedMimeType =
    root.detectedMimeType === null
      ? null
      : mime(root.detectedMimeType, "Upload detected MIME")
  const sizeBytes =
    root.sizeBytes === null
      ? null
      : parsePositiveInteger(root.sizeBytes, "Upload size")
  const checksumDigest = nullableDigest(root.checksumDigest, "Upload checksum")
  if (
    (sourceManifest === null) !== (detectedMimeType === null) ||
    (sourceManifest === null) !== (sizeBytes === null) ||
    (sourceManifest === null) !== (checksumDigest === null) ||
    (sourceManifest !== null &&
      (sourceManifest.detectedMimeType !== detectedMimeType ||
        sourceManifest.actualSizeBytes !== sizeBytes ||
        sourceManifest.checksumDigest !== checksumDigest))
  )
    throw new PersistenceDocumentError("Upload authoritative metadata")

  const scanAttemptNumber = parseSafeInteger(
    root.scanAttemptNumber,
    "Upload scan attempt number"
  )
  const scanAttemptReceipts =
    schemaVersion === UPLOAD_SCHEMA_VERSION_V7
      ? (() => {
          if (
            !Array.isArray(root.scanAttemptReceipts) ||
            root.scanAttemptReceipts.length > 5 ||
            !exactDenseArray(
              root.scanAttemptReceipts,
              root.scanAttemptReceipts.length
            )
          ) {
            throw new PersistenceDocumentError("Upload malware attempt history")
          }
          return Object.freeze(
            root.scanAttemptReceipts.map(parseMalwareAttemptReceipt)
          )
        })()
      : Object.freeze([] as UploadMalwareAttemptReceiptV1[])
  const legacyScanAttempt =
    schemaVersion === UPLOAD_SCHEMA_VERSION
      ? parseScanAttempt(root.currentScanAttempt)
      : null
  const activeMalwareClaim =
    schemaVersion === UPLOAD_SCHEMA_VERSION_V7
      ? parseMalwareClaimReceipt(root.currentScanAttempt)
      : null
  if (schemaVersion === UPLOAD_SCHEMA_VERSION) {
    if (
      (legacyScanAttempt === null) !== (scanAttemptNumber === 0) ||
      (legacyScanAttempt !== null &&
        (legacyScanAttempt.uploadId !== root._id ||
          legacyScanAttempt.attemptNumber !== scanAttemptNumber ||
          legacyScanAttempt.sourceManifestDigest !==
            sourceManifest?.manifestDigest)) ||
      (root.state === "SCANNING") !==
        (legacyScanAttempt?.status === "ACTIVE") ||
      (legacyScanAttempt?.status === "ACCEPTED" &&
        ![
          "SCAN_CLEAN",
          "MODERATION_PENDING",
          "APPROVED",
          "FINALIZED",
          "REJECTED",
          "DELETION_PENDING",
          "DELETED",
        ].includes(root.state as string)) ||
      (legacyScanAttempt?.status === "ERROR" &&
        ![
          "SCAN_ERROR",
          "SCAN_PENDING",
          "REJECTED",
          "EXPIRED",
          "DELETION_PENDING",
          "DELETED",
        ].includes(root.state as string))
    ) {
      throw new PersistenceDocumentError("Upload scan state")
    }
  } else {
    const active = activeMalwareClaim
    const nextAttemptAt = parseNullableDate(
      root.nextAttemptAt,
      "Upload next attempt"
    )
    const lastReceipt = scanAttemptReceipts.at(-1)
    const retryDue =
      active === null &&
      (lastReceipt?.result === "RETRYABLE_FAILURE" ||
        (lastReceipt?.result === "CANCELLED" &&
          root.state === "SCAN_PENDING" &&
          root.activeHoldCount === 0) ||
        (lastReceipt?.result === "DEPENDENCY_BLOCKED" &&
          root.state === "SCAN_PENDING" &&
          root.activeHoldCount === 0)) &&
      scanAttemptNumber < 5
    const preclaimDue =
      active === null &&
      scanAttemptReceipts.length === 0 &&
      (root.state === "QUARANTINED" || root.state === "SCAN_PENDING")
    const scheduleOriginAt = parseNullableDate(
      root.malwareScheduleOriginAt,
      "Upload malware schedule origin"
    )
    const exactNextAttemptAt =
      (retryDue || preclaimDue) && scheduleOriginAt !== null
        ? computeGovernanceWorkNextAttemptAt(
            scheduleOriginAt,
            scanAttemptNumber + 1,
            String(root._id)
          )
        : null
    if (
      scanAttemptNumber !==
        scanAttemptReceipts.length + (active === null ? 0 : 1) ||
      scanAttemptNumber > 5 ||
      scanAttemptReceipts.some(
        (receipt, index) =>
          receipt.claim.uploadId !== root._id ||
          receipt.claim.attemptNumber !== index + 1 ||
          (index > 0 &&
            !malwareReceiptSuccessorPairIsValid(
              scanAttemptReceipts[index - 1]!,
              receipt.claim
            )) ||
          receipt.claim.sourceManifestDigest !==
            sourceManifest?.manifestDigest ||
          receipt.claim.sourceObjectVersion !== sourceManifest?.objectVersion ||
          receipt.claim.sourceSha256 !== sourceManifest?.checksumDigest ||
          receipt.claim.sourceSizeBytes !== sourceManifest?.actualSizeBytes
      ) ||
      (active !== null &&
        (active.uploadId !== root._id ||
          active.attemptNumber !== scanAttemptReceipts.length + 1 ||
          active.sourceManifestDigest !== sourceManifest?.manifestDigest ||
          active.sourceObjectVersion !== sourceManifest?.objectVersion ||
          active.sourceSha256 !== sourceManifest?.checksumDigest ||
          active.sourceSizeBytes !== sourceManifest?.actualSizeBytes ||
          active.rootVersionAtClaim !== root.version ||
          (lastReceipt !== undefined &&
            !malwareReceiptSuccessorPairIsValid(lastReceipt, active)))) ||
      (root.state === "SCANNING") !== (active !== null) ||
      (active !== null && nextAttemptAt !== null) ||
      (retryDue || preclaimDue) !== (nextAttemptAt !== null) ||
      ((retryDue || preclaimDue) &&
        (exactNextAttemptAt === null ||
          nextAttemptAt?.getTime() !== exactNextAttemptAt.getTime())) ||
      (lastReceipt?.result === "SAFE" &&
        ![
          "SCAN_CLEAN",
          "MODERATION_PENDING",
          "APPROVED",
          "FINALIZED",
          "DELETION_PENDING",
          "DELETED",
        ].includes(root.state as string)) ||
      (lastReceipt?.result === "MALWARE_DETECTED" &&
        !["REJECTED", "DELETION_PENDING", "DELETED"].includes(
          root.state as string
        )) ||
      (lastReceipt?.result === "DEPENDENCY_BLOCKED" &&
        !["SCAN_ERROR", "SCAN_PENDING", "SCANNING"].includes(
          root.state as string
        ))
    ) {
      throw new PersistenceDocumentError("Upload malware scan state")
    }
  }

  const governanceEpoch = parseSafeInteger(
    root.governanceEpoch,
    "Upload governance epoch"
  )
  const acceptedOrderWatermark = parseSafeInteger(
    root.acceptedOrderWatermark,
    "Upload decision watermark"
  )
  const effectiveDecisionCount = parseSafeInteger(
    root.effectiveDecisionCount,
    "Upload effective decision count"
  )
  const effectiveDecisionSetDigest = parseLowercaseSha256Digest(
    root.effectiveDecisionSetDigest,
    "Upload decision set digest"
  )
  if (
    (acceptedOrderWatermark === 0) !== (governanceEpoch === 0) ||
    effectiveDecisionCount > acceptedOrderWatermark ||
    (effectiveDecisionCount === 0) !==
      (effectiveDecisionSetDigest === EMPTY_UPLOAD_DECISION_SET_DIGEST)
  )
    throw new PersistenceDocumentError("Upload governance aggregate")
  const governanceSeal = parseSeal(root.governanceSeal)
  const governanceSealStatus =
    root.governanceSealStatus as UploadRecord["governanceSealStatus"]
  const sealLooksCurrent =
    governanceSeal !== null &&
    governanceSeal.governanceEpoch === governanceEpoch &&
    governanceSeal.acceptedOrderWatermark === acceptedOrderWatermark &&
    governanceSeal.effectiveDecisionCount === effectiveDecisionCount &&
    governanceSeal.effectiveDecisionSetDigest === effectiveDecisionSetDigest &&
    governanceSeal.sourceManifestDigest === sourceManifest?.manifestDigest
  if (
    (governanceSealStatus === "NONE") !== (governanceSeal === null) ||
    (governanceSealStatus === "CURRENT" && !sealLooksCurrent) ||
    (governanceSealStatus === "STALE" && governanceSeal === null) ||
    (["APPROVED", "FINALIZED"].includes(root.state as string) &&
      governanceSealStatus === "NONE") ||
    (![
      "APPROVED",
      "FINALIZED",
      "REJECTED",
      "DELETION_PENDING",
      "DELETED",
    ].includes(root.state as string) &&
      governanceSealStatus !== "NONE")
  )
    throw new PersistenceDocumentError("Upload governance seal state")

  const referenceEpoch = parseSafeInteger(
    root.referenceEpoch,
    "Upload reference epoch"
  )
  const activeReferenceCount = parseSafeInteger(
    root.activeReferenceCount,
    "Upload reference count"
  )
  const activeReferenceSetDigest = parseLowercaseSha256Digest(
    root.activeReferenceSetDigest,
    "Upload reference set digest"
  )
  const holdEpoch = parseSafeInteger(root.holdEpoch, "Upload hold epoch")
  const activeHoldCount = parseSafeInteger(
    root.activeHoldCount,
    "Upload hold count"
  )
  const activeHoldSetDigest = parseLowercaseSha256Digest(
    root.activeHoldSetDigest,
    "Upload hold set digest"
  )
  const deliveryFence = parseSafeInteger(
    root.deliveryFence,
    "Upload delivery fence"
  )
  if (
    (activeReferenceCount === 0) !==
      (activeReferenceSetDigest === EMPTY_UPLOAD_REFERENCE_SET_DIGEST) ||
    (activeHoldCount === 0) !==
      (activeHoldSetDigest === EMPTY_UPLOAD_HOLD_SET_DIGEST) ||
    activeReferenceCount > referenceEpoch ||
    activeHoldCount > holdEpoch
  )
    throw new PersistenceDocumentError("Upload reference or hold aggregate")

  const createdAt = parseDate(root.createdAt, "Upload createdAt")
  const updatedAt = parseDate(root.updatedAt, "Upload updatedAt")
  const intentExpiresAt = parseDate(
    root.intentExpiresAt,
    "Upload intentExpiresAt"
  )
  const expiredAt = parseNullableDate(root.expiredAt, "Upload expiredAt")
  if (
    intentExpiresAt.getTime() <= createdAt.getTime() ||
    updatedAt.getTime() < createdAt.getTime()
  ) {
    throw new PersistenceDocumentError("Upload timestamps")
  }
  if (
    (root.state === "EXPIRED" && expiredAt === null) ||
    (!["EXPIRED", "DELETION_PENDING", "DELETED"].includes(
      root.state as string
    ) &&
      expiredAt !== null)
  ) {
    throw new PersistenceDocumentError("Upload expiry state")
  }

  const deletionState =
    root.deletionState as UploadRecord["retention"]["deletionState"]
  if (!["active", "deletion_pending", "deleted"].includes(deletionState)) {
    throw new PersistenceDocumentError("Upload deletion state")
  }
  const deletedAt = parseNullableDate(root.deletedAt, "Upload deletedAt")
  const purgeAfter = parseNullableDate(root.purgeAfter, "Upload purgeAfter")
  const purgeEligibleAt = parseNullableDate(
    root.purgeEligibleAt,
    "Upload purgeEligibleAt"
  )
  const deletionReceiptId = parseNullableUuid(
    root.deletionReceiptId,
    "Upload deletion receipt id"
  )
  const deletionReceiptDigest = nullableDigest(
    root.deletionReceiptDigest,
    "Upload deletion receipt digest"
  )
  if (
    (root.state === "DELETION_PENDING") !==
      (deletionState === "deletion_pending") ||
    (root.state === "DELETED") !== (deletionState === "deleted") ||
    (deletionState === "deleted") !== (deletedAt !== null) ||
    (deletionState === "deleted") !== (purgeAfter !== null) ||
    (purgeEligibleAt !== null &&
      (deletionState !== "deleted" ||
        purgeAfter === null ||
        purgeEligibleAt.getTime() < purgeAfter.getTime() ||
        purgeEligibleAt.getTime() !== updatedAt.getTime())) ||
    (deletionState === "deleted") !== (deletionReceiptId !== null) ||
    (deletionState === "deleted") !== (deletionReceiptDigest !== null) ||
    (deletionState !== "deleted" &&
      (deletionReceiptId !== null || deletionReceiptDigest !== null)) ||
    (deletionState === "deleted" &&
      (activeReferenceCount !== 0 || activeHoldCount !== 0))
  )
    throw new PersistenceDocumentError("Upload tombstone state")

  const recordFields = {
    uploadId: parseLowercaseUuid(root._id, "Upload id"),
    ownerUserId: parseLowercaseUuid(
      root.ownerUserId,
      "Upload owner"
    ) as InternalUserId,
    purpose: root.purposeCode,
    parentType: root.parentType as UploadRecord["parentType"],
    parentId: parseLowercaseUuid(root.parentId, "Upload parent id"),
    parentVersion: parsePositiveInteger(
      root.parentVersion,
      "Upload parent version"
    ),
    parentRelationship:
      root.parentRelationship as UploadRecord["parentRelationship"],
    parentAuthorityDigest: parseLowercaseSha256Digest(
      root.parentAuthorityDigest,
      "Upload parent digest"
    ),
    maximumExposure: root.maximumExposure as UploadRecord["maximumExposure"],
    exposureClass: root.exposureClass as UploadRecord["exposureClass"],
    purposePolicyVersion: safeToken(
      root.purposePolicyVersion,
      "Upload purpose policy version"
    ),
    purposePolicyDigest: parseLowercaseSha256Digest(
      root.purposePolicyDigest,
      "Upload purpose policy digest"
    ),
    governancePolicyVersion: safeToken(
      root.governancePolicyVersion,
      "Upload governance policy version"
    ),
    state: root.state as UploadRecord["state"],
    version: parsePositiveInteger(root.version, "Upload version"),
    clientMetadata: Object.freeze({
      filename: normalizeUploadFilename(String(root.clientFilename)),
      declaredMimeType: mime(
        root.clientDeclaredMimeType,
        "Upload declared MIME"
      ),
      declaredSizeBytes: parsePositiveInteger(
        root.clientDeclaredSizeBytes,
        "Upload declared size"
      ),
      declaredSha256: nullableDigest(
        root.clientDeclaredSha256,
        "Upload declared checksum"
      ),
    }),
    authoritativeMetadata: Object.freeze({
      detectedMimeType,
      actualSizeBytes: sizeBytes,
      sha256: checksumDigest,
    }),
    sourceManifest,
    scanAttemptNumber,
    intentExpiresAt,
    expiredAt,
    nextAttemptAt: parseNullableDate(root.nextAttemptAt, "Upload next attempt"),
    intentIdempotencyKeyDigest: parseLowercaseSha256Digest(
      root.intentIdempotencyKeyDigest,
      "Upload intent key"
    ),
    intentCommandDigest: parseLowercaseSha256Digest(
      root.intentCommandDigest,
      "Upload intent command"
    ),
    intentResultVersion:
      root.intentResultVersion === 1
        ? 1
        : (() => {
            throw new PersistenceDocumentError("Upload intent result version")
          })(),
    requestId: safeToken(root.requestId, "Upload request id"),
    correlationId: safeToken(root.correlationId, "Upload correlation id"),
    publicReasonCode: nullableToken(
      root.publicReasonCode,
      "Upload public reason"
    ),
    governanceEpoch,
    acceptedOrderWatermark,
    effectiveDecisionCount,
    effectiveDecisionSetDigest,
    governanceSeal,
    governanceSealStatus,
    referenceEpoch,
    activeReferenceCount,
    activeReferenceSetDigest,
    holdEpoch,
    activeHoldCount,
    activeHoldSetDigest,
    deliveryFence,
    deletionReceiptId,
    deletionReceiptDigest,
    createdAt,
    updatedAt,
    retention: Object.freeze({
      deletionState,
      deletedAt,
      retentionClass: safeToken(root.retentionClass, "Upload retention class"),
      retentionPolicyVersion: safeToken(
        root.retentionPolicyVersion,
        "Upload retention policy version"
      ),
      retentionPolicyDigest: parseLowercaseSha256Digest(
        root.retentionPolicyDigest,
        "Upload retention digest"
      ),
      retentionAuthorityEpoch: parsePositiveInteger(
        root.retentionAuthorityEpoch,
        "Upload retention epoch"
      ),
      retentionPeriodMs: parsePositiveInteger(
        root.retentionPeriodMs,
        "Upload retention period"
      ),
      rootPurgeDelayMs: parsePositiveInteger(
        root.rootPurgeDelayMs,
        "Upload purge delay"
      ),
      purgeAfter,
      purgeEligibleAt,
    }),
    firstQuarantinedAt: parseNullableDate(
      root.firstQuarantinedAt,
      "Upload firstQuarantinedAt"
    ),
    firstRejectedAt: parseNullableDate(
      root.firstRejectedAt,
      "Upload firstRejectedAt"
    ),
    lastReferenceDetachedAt: parseNullableDate(
      root.lastReferenceDetachedAt,
      "Upload lastReferenceDetachedAt"
    ),
    firstFinalizedUnreferencedAt: parseNullableDate(
      root.firstFinalizedUnreferencedAt,
      "Upload firstFinalizedUnreferencedAt"
    ),
    malwareScheduleOriginAt: parseNullableDate(
      root.malwareScheduleOriginAt,
      "Upload malwareScheduleOriginAt"
    ),
    byteDeletionEligibleAt: parseNullableDate(
      root.byteDeletionEligibleAt,
      "Upload byteDeletionEligibleAt"
    ),
  } as const
  let record: PersistedUploadRecord
  if (schemaVersion === UPLOAD_SCHEMA_VERSION_V7) {
    record = Object.freeze({
      ...recordFields,
      schemaVersion: UPLOAD_SCHEMA_VERSION_V7,
      targetSet,
      currentScanAttempt: activeMalwareClaim,
      scanAttemptReceipts,
    })
    if (!validateUploadRecordV7(record)) {
      throw new PersistenceDocumentError("Upload root v7")
    }
  } else {
    if (targetSet.schemaVersion !== 1) {
      throw new PersistenceDocumentError("Upload root v6 target set")
    }
    record = Object.freeze({
      ...recordFields,
      targetSet,
      currentScanAttempt: legacyScanAttempt,
    })
  }
  if (record.state === "INTENT_CREATED") {
    if (
      "schemaVersion" in record ||
      (record.version === 1
        ? !isExactInitialUploadRecord(record)
        : !isValidIntentCreatedUploadRecord(record))
    ) {
      throw new PersistenceDocumentError("Upload initial invariant")
    }
  }
  const deletionClockOrigins = [
    record.firstQuarantinedAt,
    record.firstRejectedAt,
    record.lastReferenceDetachedAt,
    record.firstFinalizedUnreferencedAt,
  ].filter((value): value is Date => value !== null)
  const allEventClocks = [
    record.malwareScheduleOriginAt,
    ...deletionClockOrigins,
  ]
  const expectedMinimumDeletionEligibleAt = deletionClockOrigins.reduce(
    (latest, value) =>
      Math.max(latest, value.getTime() + record.retention.rootPurgeDelayMs),
    Number.NEGATIVE_INFINITY
  )
  if (
    allEventClocks.some(
      (value) =>
        value !== null &&
        (value.getTime() < record.createdAt.getTime() ||
          value.getTime() > record.updatedAt.getTime())
    ) ||
    (deletionClockOrigins.length === 0) !==
      (record.byteDeletionEligibleAt === null) ||
    (record.byteDeletionEligibleAt !== null &&
      record.byteDeletionEligibleAt.getTime() <
        expectedMinimumDeletionEligibleAt)
  ) {
    throw new PersistenceDocumentError("Upload retention event clocks")
  }
  return record
}

const REQUIRED_KEYS_V6 = Object.freeze(Object.keys(UPLOAD_DOCUMENT_PROJECTION))
const REQUIRED_KEYS_V7 = Object.freeze(
  Object.keys(UPLOAD_DOCUMENT_V7_PROJECTION)
)

export function parseUploadDocument(value: unknown): {
  document: UploadDocument
  record: PersistedUploadRecord
} {
  const discriminator = readPersistenceRecord(
    value,
    ["schemaVersion"],
    REQUIRED_KEYS_V7.filter((key) => key !== "schemaVersion"),
    "Upload document"
  ).schemaVersion
  const requiredKeys =
    discriminator === UPLOAD_SCHEMA_VERSION
      ? REQUIRED_KEYS_V6
      : discriminator === UPLOAD_SCHEMA_VERSION_V7
        ? REQUIRED_KEYS_V7
        : (() => {
            throw new PersistenceDocumentError("Upload schema")
          })()
  const root = readPersistenceRecord(value, requiredKeys, [], "Upload document")
  const record = makeRecord(root)
  return { document: value as UploadDocument, record }
}

function isUploadRecordV7(
  record: PersistedUploadRecord
): record is UploadRecordV7 {
  return (
    "schemaVersion" in record &&
    record.schemaVersion === UPLOAD_SCHEMA_VERSION_V7
  )
}

export function mapUploadRecordToDocument(
  record: UploadRecordV7
): UploadDocumentV7
export function mapUploadRecordToDocument(
  record: UploadRecord
): UploadDocumentV6
export function mapUploadRecordToDocument(
  record: PersistedUploadRecord
): UploadDocument
export function mapUploadRecordToDocument(
  record: PersistedUploadRecord
): UploadDocument {
  const common = {
    _id: record.uploadId,
    ownerUserId: record.ownerUserId,
    purposeCode: record.purpose,
    parentType: record.parentType,
    parentId: record.parentId,
    parentVersion: record.parentVersion,
    parentRelationship: record.parentRelationship,
    parentAuthorityDigest: record.parentAuthorityDigest,
    maximumExposure: record.maximumExposure,
    exposureClass: record.exposureClass,
    purposePolicyVersion: record.purposePolicyVersion,
    purposePolicyDigest: record.purposePolicyDigest,
    governancePolicyVersion: record.governancePolicyVersion,
    state: record.state,
    version: record.version,
    clientFilename: record.clientMetadata.filename,
    clientDeclaredMimeType: record.clientMetadata.declaredMimeType,
    clientDeclaredSizeBytes: record.clientMetadata.declaredSizeBytes,
    clientDeclaredSha256: record.clientMetadata.declaredSha256,
    detectedMimeType: record.authoritativeMetadata.detectedMimeType,
    sizeBytes: record.authoritativeMetadata.actualSizeBytes,
    checksumDigest: record.authoritativeMetadata.sha256,
    sourceManifest: record.sourceManifest,
    scanAttemptNumber: record.scanAttemptNumber,
    intentExpiresAt: record.intentExpiresAt,
    expiredAt: record.expiredAt,
    nextAttemptAt: record.nextAttemptAt,
    intentIdempotencyKeyDigest: record.intentIdempotencyKeyDigest,
    intentCommandDigest: record.intentCommandDigest,
    intentResultVersion: record.intentResultVersion,
    requestId: record.requestId,
    correlationId: record.correlationId,
    publicReasonCode: record.publicReasonCode,
    governanceEpoch: record.governanceEpoch,
    acceptedOrderWatermark: record.acceptedOrderWatermark,
    effectiveDecisionCount: record.effectiveDecisionCount,
    effectiveDecisionSetDigest: record.effectiveDecisionSetDigest,
    governanceSeal: record.governanceSeal,
    governanceSealStatus: record.governanceSealStatus,
    referenceEpoch: record.referenceEpoch,
    activeReferenceCount: record.activeReferenceCount,
    activeReferenceSetDigest: record.activeReferenceSetDigest,
    holdEpoch: record.holdEpoch,
    activeHoldCount: record.activeHoldCount,
    activeHoldSetDigest: record.activeHoldSetDigest,
    deliveryFence: record.deliveryFence,
    deletionReceiptId: record.deletionReceiptId,
    deletionReceiptDigest: record.deletionReceiptDigest,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    deletionState: record.retention.deletionState,
    deletedAt: record.retention.deletedAt,
    retentionClass: record.retention.retentionClass,
    retentionPolicyVersion: record.retention.retentionPolicyVersion,
    retentionPolicyDigest: record.retention.retentionPolicyDigest,
    retentionAuthorityEpoch: record.retention.retentionAuthorityEpoch,
    retentionPeriodMs: record.retention.retentionPeriodMs,
    rootPurgeDelayMs: record.retention.rootPurgeDelayMs,
    purgeAfter: record.retention.purgeAfter,
    purgeEligibleAt: record.retention.purgeEligibleAt,
    firstQuarantinedAt: record.firstQuarantinedAt,
    firstRejectedAt: record.firstRejectedAt,
    lastReferenceDetachedAt: record.lastReferenceDetachedAt,
    firstFinalizedUnreferencedAt: record.firstFinalizedUnreferencedAt,
    malwareScheduleOriginAt: record.malwareScheduleOriginAt,
    byteDeletionEligibleAt: record.byteDeletionEligibleAt,
  }
  if (isUploadRecordV7(record)) {
    const candidate: UploadDocumentV7 = {
      ...common,
      schemaVersion: UPLOAD_SCHEMA_VERSION_V7,
      targetSet: record.targetSet,
      currentScanAttempt: record.currentScanAttempt,
      scanAttemptReceipts: record.scanAttemptReceipts,
    }
    const parsed = parseUploadDocument(candidate)
    if (!("schemaVersion" in parsed.record)) {
      throw new PersistenceDocumentError("Upload root v7 dispatch")
    }
    return candidate
  }
  const candidate: UploadDocumentV6 = {
    ...common,
    schemaVersion: UPLOAD_SCHEMA_VERSION,
    targetSet: record.targetSet,
    currentScanAttempt: record.currentScanAttempt,
  }
  const parsed = parseUploadDocument(candidate)
  if ("schemaVersion" in parsed.record) {
    throw new PersistenceDocumentError("Upload root v6 dispatch")
  }
  return candidate
}

export function mapUploadDocumentToRecord(value: UploadDocumentV6): UploadRecord
export function mapUploadDocumentToRecord(
  value: UploadDocumentV7
): UploadRecordV7
/**
 * Compatibility overload for legacy persistence callers whose Mongo fakes
 * expose documents as `unknown`. Those callers only create schema-v6 roots;
 * schema-aware callers receive the v7 overload above. Runtime dispatch still
 * parses and preserves the exact persisted schema.
 */
export function mapUploadDocumentToRecord(value: unknown): UploadRecord
export function mapUploadDocumentToRecord(
  value: unknown
): PersistedUploadRecord {
  return parseUploadDocument(value).record
}

export function mapUploadOwnerProjection(
  value: unknown
): UploadOwnerProjectionDocument {
  const root = readPersistenceRecord(
    value,
    Object.keys(UPLOAD_OWNER_PROJECTION),
    [],
    "Upload owner projection"
  )
  if (
    !isDefinedUploadPurpose(root.purposeCode) ||
    !UPLOAD_PARENT_TYPES.includes(
      root.parentType as UploadRecord["parentType"]
    ) ||
    !UPLOAD_STATES.includes(root.state as UploadRecord["state"])
  ) {
    throw new PersistenceDocumentError("Upload owner projection")
  }
  return Object.freeze({
    _id: parseLowercaseUuid(root._id, "Upload owner projection id"),
    purposeCode: root.purposeCode,
    parentType: root.parentType as UploadRecord["parentType"],
    parentId: parseLowercaseUuid(
      root.parentId,
      "Upload owner projection parent"
    ),
    state: root.state as UploadRecord["state"],
    clientFilename: normalizeUploadFilename(String(root.clientFilename)),
    clientDeclaredMimeType: mime(
      root.clientDeclaredMimeType,
      "Upload owner projection MIME"
    ),
    clientDeclaredSizeBytes: parsePositiveInteger(
      root.clientDeclaredSizeBytes,
      "Upload owner projection size"
    ),
    createdAt: parseDate(root.createdAt, "Upload owner projection createdAt"),
    updatedAt: parseDate(root.updatedAt, "Upload owner projection updatedAt"),
    intentExpiresAt: parseDate(
      root.intentExpiresAt,
      "Upload owner projection intentExpiresAt"
    ),
    publicReasonCode: nullableToken(
      root.publicReasonCode,
      "Upload owner projection reason"
    ),
  })
}
