import { SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION } from "@/lib/account/settlement-beneficiary/readiness"
import { createResolvedReleaseRef } from "@/lib/domain/services/gigs/release-reference"
import {
  normalizeIdentifier,
  normalizeText,
  readDataArray,
  readRecord,
  readSafeInteger,
  readString,
} from "@/lib/domain/services/gigs/snapshot-validation"
import type {
  GovernedMediaReference,
  ProviderCapabilitySnapshot,
  ProviderPublicSnapshot,
  ServiceGigAgreementAuthoritySnapshotV2,
  ServiceGigPhoneAuthoritySnapshotV2,
  ServiceGigProviderTierAuthoritySnapshotV2,
  ServiceGigPublicationMediaDecisionV2,
  ServiceGigPublicationMediaFreezeV2,
  ServiceGigPublicationPolicyAuthorityV2,
  ServiceGigPublishedArtifactRefV2,
  ServiceGigPublishedReleaseAuthorityV2,
  ServiceGigValidationAuthoritySnapshotV2,
  SettlementBeneficiaryPublicationAuthoritySnapshot,
} from "@/lib/domain/services/gigs/types"
import {
  digestUploadPublicBindingMediaAuthorityV4,
  digestUploadPublicBindingMediaFreezeCoreV4,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_PUBLIC_MEDIA_REF_LENGTH,
  type UploadPublicBindingMediaAuthorityV4,
  type UploadPublicBindingMediaFreezeCoreV4,
  type UploadPublicBindingTargetIdentityV4,
} from "@/lib/uploads/contracts"
import {
  SERVICE_MEDIA_MAX_ACTIVE_REFERENCES,
  SERVICE_MEDIA_MAX_SOURCE_BYTES,
} from "@/lib/uploads/policy"

const sha256Pattern = /^[a-f0-9]{64}$/u
const lowercaseUuidV4Pattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const utcTimestampPattern =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/u
const MAX_PROVIDER_DISPLAY_LABEL_CODE_POINTS = 200
const releaseVersionPattern = /^[0-9A-Za-z](?:[0-9A-Za-z.+-]{0,63})$/u
const publicMediaRefPattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u
const objectVersionPattern = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const SERVICE_MEDIA_DECISION_ORDER = Object.freeze([
  "MALWARE_SCAN",
  "MEDIA_INTEGRITY",
  "IMAGE_SAFETY",
  "CONTENT_MODERATION",
] as const)
const SERVICE_MEDIA_DECISION_SOURCE_ORDER = Object.freeze([
  "SCANNER",
  "GOVERNANCE",
  "MODERATOR",
  "MODERATOR",
] as const)
const SERVICE_MEDIA_TARGET_ORDER = Object.freeze([
  Object.freeze({ variant: "THUMBNAIL", targetMaximumWidth: 480 }),
  Object.freeze({ variant: "PREVIEW", targetMaximumWidth: 960 }),
  Object.freeze({ variant: "PRIMARY", targetMaximumWidth: 1600 }),
] as const)

function normalizeSha256(value: unknown, label: string): string {
  const digest = readString(value, label)
  if (!sha256Pattern.test(digest)) {
    throw new TypeError(`${label} must be a lowercase SHA-256 digest`)
  }
  return digest
}

function readPositiveInteger(value: unknown, label: string): number {
  const integer = readSafeInteger(value, label)
  if (integer < 1) throw new TypeError(`${label} must be positive`)
  return integer
}

function readNonnegativeInteger(value: unknown, label: string): number {
  const integer = readSafeInteger(value, label)
  if (integer < 0) throw new TypeError(`${label} must be nonnegative`)
  return integer
}

function readLiteralOne(value: unknown, label: string): 1 {
  if (value !== 1) throw new TypeError(`${label} must be one`)
  return 1
}

function normalizeLowercaseUuid(value: unknown, label: string): string {
  const identifier = normalizeIdentifier(value, label)
  if (!lowercaseUuidV4Pattern.test(identifier)) {
    throw new TypeError(`${label} must be a lowercase UUID v4`)
  }
  return identifier
}

function normalizeObjectVersion(value: unknown, label: string): string {
  const version = readString(value, label)
  if (!objectVersionPattern.test(version)) {
    throw new TypeError(`${label} must be an immutable object version`)
  }
  return version
}

export function normalizeGovernedMediaReference(
  value: unknown
): GovernedMediaReference {
  const data = readRecord(
    value,
    [
      "uploadId",
      "purpose",
      "parentType",
      "parentId",
      "contentSha256",
      "finalizedObjectVersion",
      "approvedDerivativeId",
      "deliveryClass",
      "scanPolicyVersion",
      "moderationPolicyVersion",
      "retentionPolicyVersion",
    ],
    [],
    "Governed media reference"
  )
  if (
    data.purpose !== "service_media" ||
    data.parentType !== "service_gig" ||
    data.deliveryClass !== "public-derivative" ||
    !sha256Pattern.test(
      readString(data.contentSha256, "Governed media reference.contentSha256")
    )
  ) {
    throw new TypeError("Governed media reference is invalid")
  }
  return {
    uploadId: normalizeIdentifier(
      data.uploadId,
      "Governed media reference.uploadId"
    ),
    purpose: "service_media",
    parentType: "service_gig",
    parentId: normalizeIdentifier(
      data.parentId,
      "Governed media reference.parentId"
    ),
    contentSha256: readString(
      data.contentSha256,
      "Governed media reference.contentSha256"
    ),
    finalizedObjectVersion: normalizeIdentifier(
      data.finalizedObjectVersion,
      "Governed media reference.finalizedObjectVersion"
    ),
    approvedDerivativeId: normalizeIdentifier(
      data.approvedDerivativeId,
      "Governed media reference.approvedDerivativeId"
    ),
    deliveryClass: "public-derivative",
    scanPolicyVersion: normalizeIdentifier(
      data.scanPolicyVersion,
      "Governed media reference.scanPolicyVersion"
    ),
    moderationPolicyVersion: normalizeIdentifier(
      data.moderationPolicyVersion,
      "Governed media reference.moderationPolicyVersion"
    ),
    retentionPolicyVersion: normalizeIdentifier(
      data.retentionPolicyVersion,
      "Governed media reference.retentionPolicyVersion"
    ),
  }
}

export function normalizeProviderPublicSnapshot(
  value: unknown
): ProviderPublicSnapshot {
  const data = readRecord(
    value,
    [
      "providerProfileId",
      "publicHandle",
      "displayLabel",
      "approvedAvatarDerivativeId",
      "approvedAvatarSha256",
    ],
    [],
    "Provider public snapshot"
  )
  const approvedAvatarDerivativeId = data.approvedAvatarDerivativeId
  const approvedAvatarSha256 = data.approvedAvatarSha256
  if (
    (approvedAvatarDerivativeId === null) !== (approvedAvatarSha256 === null) ||
    (approvedAvatarDerivativeId !== null &&
      typeof approvedAvatarDerivativeId !== "string") ||
    (approvedAvatarSha256 !== null &&
      (typeof approvedAvatarSha256 !== "string" ||
        !sha256Pattern.test(approvedAvatarSha256)))
  ) {
    throw new TypeError("Provider public snapshot is invalid")
  }
  return {
    providerProfileId: normalizeIdentifier(
      data.providerProfileId,
      "Provider public snapshot.providerProfileId"
    ),
    publicHandle: normalizeIdentifier(
      data.publicHandle,
      "Provider public snapshot.publicHandle"
    ),
    displayLabel: normalizeText(
      data.displayLabel,
      "single-line",
      1,
      MAX_PROVIDER_DISPLAY_LABEL_CODE_POINTS,
      "Provider public snapshot.displayLabel"
    ),
    approvedAvatarDerivativeId:
      approvedAvatarDerivativeId === null
        ? null
        : normalizeIdentifier(
            approvedAvatarDerivativeId,
            "Provider public snapshot.approvedAvatarDerivativeId"
          ),
    approvedAvatarSha256,
  }
}

export function normalizeUtcTimestamp(value: unknown, label: string): string {
  const timestamp = readString(value, `${label} timestamp`)
  const match = utcTimestampPattern.exec(timestamp)
  if (!match) throw new TypeError(`${label} must be a canonical UTC timestamp`)
  const [
    ,
    yearText,
    monthText,
    dayText,
    hourText,
    minuteText,
    secondText,
    millisecondText,
  ] = match
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  const hour = Number(hourText)
  const minute = Number(minuteText)
  const second = Number(secondText)
  const millisecond =
    millisecondText === undefined ? 0 : Number(millisecondText)
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, second, millisecond)
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second ||
    date.getUTCMilliseconds() !== millisecond
  ) {
    throw new TypeError(`${label} must be a valid UTC timestamp`)
  }
  return timestamp
}

export function normalizeProviderCapabilitySnapshot(
  value: unknown
): ProviderCapabilitySnapshot {
  const data = readRecord(
    value,
    [
      "providerProfileId",
      "providerProfileVersion",
      "capabilityCodes",
      "capabilityDecision",
      "capabilityPolicyVersion",
      "decidedAt",
    ],
    [],
    "Provider capability snapshot"
  )
  const codes = readDataArray(
    data.capabilityCodes,
    "Provider capability snapshot.capabilityCodes"
  )
  if (
    readSafeInteger(
      data.providerProfileVersion,
      "Provider capability snapshot.providerProfileVersion"
    ) < 1 ||
    data.capabilityDecision !== "allowed" ||
    codes.length !== 2 ||
    codes[0] !== "services.provider" ||
    codes[1] !== "service.publish"
  ) {
    throw new TypeError("Provider capability snapshot is invalid")
  }
  return {
    providerProfileId: normalizeIdentifier(
      data.providerProfileId,
      "Provider capability snapshot.providerProfileId"
    ),
    providerProfileVersion: readSafeInteger(
      data.providerProfileVersion,
      "Provider capability snapshot.providerProfileVersion"
    ),
    capabilityCodes: ["services.provider", "service.publish"],
    capabilityDecision: "allowed",
    capabilityPolicyVersion: normalizeIdentifier(
      data.capabilityPolicyVersion,
      "Provider capability snapshot.capabilityPolicyVersion"
    ),
    decidedAt: normalizeUtcTimestamp(
      data.decidedAt,
      "Provider capability snapshot.decidedAt"
    ),
  }
}

export function normalizeBeneficiaryPublicationAuthoritySnapshot(
  value: unknown
): SettlementBeneficiaryPublicationAuthoritySnapshot {
  const data = readRecord(
    value,
    ["beneficiaryId", "beneficiaryVersion", "evaluatorVersion", "decidedAt"],
    [],
    "Beneficiary publication authority snapshot"
  )
  if (
    data.evaluatorVersion !==
    SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION
  ) {
    throw new TypeError("Beneficiary publication authority snapshot is invalid")
  }
  const beneficiaryVersion = readSafeInteger(
    data.beneficiaryVersion,
    "Beneficiary publication authority snapshot.beneficiaryVersion"
  )
  if (beneficiaryVersion < 1) {
    throw new TypeError("Beneficiary publication authority snapshot is invalid")
  }
  const beneficiaryId = normalizeIdentifier(
    data.beneficiaryId,
    "Beneficiary publication authority snapshot.beneficiaryId"
  )
  if (!lowercaseUuidV4Pattern.test(beneficiaryId)) {
    throw new TypeError("Beneficiary publication authority snapshot is invalid")
  }
  return {
    beneficiaryId,
    beneficiaryVersion,
    evaluatorVersion:
      SETTLEMENT_BENEFICIARY_PUBLICATION_READINESS_EVALUATOR_VERSION,
    decidedAt: normalizeUtcTimestamp(
      data.decidedAt,
      "Beneficiary publication authority snapshot.decidedAt"
    ),
  }
}

export function normalizeReleaseReference(
  value: unknown,
  expectedKind:
    "service-taxonomy" | "service-gig-schema" | "service-brief-schema",
  label: string
) {
  const data = readRecord(
    value,
    ["kind", "id", "version", "status", "artifactSha256"],
    [],
    label
  )
  if (data.kind !== expectedKind) {
    throw new TypeError(`${label} has the wrong release kind`)
  }
  return createResolvedReleaseRef({
    kind: expectedKind,
    id: readString(data.id, `${label}.id`),
    version: readString(data.version, `${label}.version`),
    status: data.status as Parameters<
      typeof createResolvedReleaseRef
    >[0]["status"],
    artifactSha256: readString(data.artifactSha256, `${label}.artifactSha256`),
  })
}

function normalizePublishedArtifactRefV2(
  value: unknown,
  label: string
): ServiceGigPublishedArtifactRefV2 {
  const data = readRecord(
    value,
    ["id", "version", "status", "artifactSha256"],
    [],
    label
  )
  const version = readString(data.version, `${label}.version`)
  if (data.status !== "published" || !releaseVersionPattern.test(version)) {
    throw new TypeError(`${label} is not an exact published artifact`)
  }
  return {
    id: normalizeIdentifier(data.id, `${label}.id`),
    version,
    status: "published",
    artifactSha256: normalizeSha256(
      data.artifactSha256,
      `${label}.artifactSha256`
    ),
  }
}

export function normalizePublishedReleaseAuthorityV2(
  value: unknown
): ServiceGigPublishedReleaseAuthorityV2 {
  const data = readRecord(
    value,
    ["bundle", "taxonomy", "gigSchema", "briefSchema", "availability"],
    [],
    "Published release authority v2"
  )
  return {
    bundle: normalizePublishedArtifactRefV2(
      data.bundle,
      "Published release authority v2.bundle"
    ),
    taxonomy: normalizePublishedArtifactRefV2(
      data.taxonomy,
      "Published release authority v2.taxonomy"
    ),
    gigSchema: normalizePublishedArtifactRefV2(
      data.gigSchema,
      "Published release authority v2.gigSchema"
    ),
    briefSchema: normalizePublishedArtifactRefV2(
      data.briefSchema,
      "Published release authority v2.briefSchema"
    ),
    availability: normalizePublishedArtifactRefV2(
      data.availability,
      "Published release authority v2.availability"
    ),
  }
}

export function normalizePublicationPolicyAuthorityV2(
  value: unknown
): ServiceGigPublicationPolicyAuthorityV2 {
  const data = readRecord(
    value,
    [
      "pricingPolicyVersion",
      "contactPolicyVersion",
      "publicationPolicyVersion",
      "retentionPolicyVersion",
    ],
    [],
    "Publication policy authority v2"
  )
  return {
    pricingPolicyVersion: normalizeIdentifier(
      data.pricingPolicyVersion,
      "Publication policy authority v2.pricingPolicyVersion"
    ),
    contactPolicyVersion: normalizeIdentifier(
      data.contactPolicyVersion,
      "Publication policy authority v2.contactPolicyVersion"
    ),
    publicationPolicyVersion: normalizeIdentifier(
      data.publicationPolicyVersion,
      "Publication policy authority v2.publicationPolicyVersion"
    ),
    retentionPolicyVersion: normalizeIdentifier(
      data.retentionPolicyVersion,
      "Publication policy authority v2.retentionPolicyVersion"
    ),
  }
}

export function normalizePhoneAuthoritySnapshotV2(
  value: unknown
): ServiceGigPhoneAuthoritySnapshotV2 {
  const data = readRecord(
    value,
    ["evidenceId", "evidenceVersion", "verifiedAt", "decidedAt"],
    [],
    "Phone authority snapshot v2"
  )
  const verifiedAt = normalizeUtcTimestamp(
    data.verifiedAt,
    "Phone authority snapshot v2.verifiedAt"
  )
  const decidedAt = normalizeUtcTimestamp(
    data.decidedAt,
    "Phone authority snapshot v2.decidedAt"
  )
  if (Date.parse(verifiedAt) > Date.parse(decidedAt)) {
    throw new TypeError("Phone authority decision predates verification")
  }
  return {
    evidenceId: normalizeLowercaseUuid(
      data.evidenceId,
      "Phone authority snapshot v2.evidenceId"
    ),
    evidenceVersion: readLiteralOne(
      data.evidenceVersion,
      "Phone authority snapshot v2.evidenceVersion"
    ),
    verifiedAt,
    decidedAt,
  }
}

export function normalizeAgreementAuthoritySnapshotV2(
  value: unknown
): ServiceGigAgreementAuthoritySnapshotV2 {
  const data = readRecord(
    value,
    [
      "acceptanceId",
      "acceptanceSchemaVersion",
      "agreementKey",
      "agreementVersion",
      "agreementContentHash",
      "acceptedAt",
      "decidedAt",
    ],
    [],
    "Agreement authority snapshot v2"
  )
  const agreementVersion = readString(
    data.agreementVersion,
    "Agreement authority snapshot v2.agreementVersion"
  )
  if (!releaseVersionPattern.test(agreementVersion)) {
    throw new TypeError("Agreement authority version is invalid")
  }
  if (
    data.acceptanceSchemaVersion !== 1 ||
    data.agreementKey !== "PROVIDER_AGREEMENT"
  ) {
    throw new TypeError("Agreement acceptance authority is invalid")
  }
  const acceptedAt = normalizeUtcTimestamp(
    data.acceptedAt,
    "Agreement authority snapshot v2.acceptedAt"
  )
  const decidedAt = normalizeUtcTimestamp(
    data.decidedAt,
    "Agreement authority snapshot v2.decidedAt"
  )
  if (Date.parse(acceptedAt) > Date.parse(decidedAt)) {
    throw new TypeError("Agreement authority decision predates acceptance")
  }
  return {
    acceptanceId: normalizeLowercaseUuid(
      data.acceptanceId,
      "Agreement authority snapshot v2.acceptanceId"
    ),
    acceptanceSchemaVersion: 1,
    agreementKey: "PROVIDER_AGREEMENT",
    agreementVersion,
    agreementContentHash: normalizeSha256(
      data.agreementContentHash,
      "Agreement authority snapshot v2.agreementContentHash"
    ),
    acceptedAt,
    decidedAt,
  }
}

export function normalizeProviderTierAuthoritySnapshotV2(
  value: unknown
): ServiceGigProviderTierAuthoritySnapshotV2 {
  const data = readRecord(
    value,
    ["tier", "policyVersion", "decidedAt"],
    [],
    "Provider tier authority snapshot v2"
  )
  if (data.tier !== "standard" && data.tier !== "jnbk_verified_active") {
    throw new TypeError("Provider tier authority snapshot v2 is invalid")
  }
  return {
    tier: data.tier,
    policyVersion: normalizeIdentifier(
      data.policyVersion,
      "Provider tier authority snapshot v2.policyVersion"
    ),
    decidedAt: normalizeUtcTimestamp(
      data.decidedAt,
      "Provider tier authority snapshot v2.decidedAt"
    ),
  }
}

export function normalizeValidationAuthoritySnapshotV2(
  value: unknown
): ServiceGigValidationAuthoritySnapshotV2 {
  const data = readRecord(
    value,
    ["evaluatorVersion", "authorityDigest", "validatedAt"],
    [],
    "Validation authority snapshot v2"
  )
  const authorityDigest = readString(
    data.authorityDigest,
    "Validation authority snapshot v2.authorityDigest"
  )
  if (!/^sha256:[a-f0-9]{64}$/u.test(authorityDigest)) {
    throw new TypeError(
      "Validation authority snapshot v2.authorityDigest is invalid"
    )
  }
  return {
    evaluatorVersion: normalizeIdentifier(
      data.evaluatorVersion,
      "Validation authority snapshot v2.evaluatorVersion"
    ),
    authorityDigest: authorityDigest as `sha256:${string}`,
    validatedAt: normalizeUtcTimestamp(
      data.validatedAt,
      "Validation authority snapshot v2.validatedAt"
    ),
  }
}

function normalizePublicBindingTargetV4(
  value: unknown,
  position: number
): UploadPublicBindingTargetIdentityV4 {
  const label = `Publication media target[${position}]`
  const data = readRecord(
    value,
    [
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
    ],
    [],
    label
  )
  const expected = SERVICE_MEDIA_TARGET_ORDER[position]
  if (
    expected === undefined ||
    data.variant !== expected.variant ||
    data.targetMaximumWidth !== expected.targetMaximumWidth ||
    data.detectedMimeType !== "image/webp"
  ) {
    throw new TypeError(`${label} has an invalid variant`)
  }
  return {
    manifestId: normalizeLowercaseUuid(data.manifestId, `${label}.manifestId`),
    manifestDigest: normalizeSha256(
      data.manifestDigest,
      `${label}.manifestDigest`
    ),
    objectVersion: normalizeObjectVersion(
      data.objectVersion,
      `${label}.objectVersion`
    ),
    sha256: normalizeSha256(data.sha256, `${label}.sha256`),
    sizeBytes: readPositiveInteger(data.sizeBytes, `${label}.sizeBytes`),
    detectedMimeType: "image/webp",
    sourceManifestDigest: normalizeSha256(
      data.sourceManifestDigest,
      `${label}.sourceManifestDigest`
    ),
    transformParametersDigest: normalizeSha256(
      data.transformParametersDigest,
      `${label}.transformParametersDigest`
    ),
    variantTransformAuthorityDigest: normalizeSha256(
      data.variantTransformAuthorityDigest,
      `${label}.variantTransformAuthorityDigest`
    ),
    immutableObjectProofDigest: normalizeSha256(
      data.immutableObjectProofDigest,
      `${label}.immutableObjectProofDigest`
    ),
    variant: expected.variant,
    targetMaximumWidth: expected.targetMaximumWidth,
  } as UploadPublicBindingTargetIdentityV4
}

export function normalizePublicBindingMediaFreezeCoreV4(
  value: unknown
): UploadPublicBindingMediaFreezeCoreV4 {
  const label = "Publication media freeze core v4"
  const data = readRecord(
    value,
    [
      "uploadId",
      "ownerUserId",
      "purpose",
      "resourceType",
      "resourceId",
      "resourceVersion",
      "parentAuthorityDigest",
      "sourceReferenceId",
      "sourceReferenceVersion",
      "sourceManifestId",
      "sourceManifestDigest",
      "sourceObjectVersion",
      "sourceSha256",
      "sourceSizeBytes",
      "sourceDetectedMimeType",
      "governanceEpoch",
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
      "referenceId",
      "referenceType",
      "subjectType",
      "subjectId",
      "subjectVersion",
      "displayOrder",
      "altText",
      "publicMediaRef",
      "mediaAuthorityDigest",
    ],
    [],
    label
  )
  const targets = readDataArray(data.targets, `${label}.targets`).map(
    normalizePublicBindingTargetV4
  )
  if (targets.length !== 3) {
    throw new TypeError(`${label}.targets must contain the exact three slots`)
  }
  const sourceManifestDigest = normalizeSha256(
    data.sourceManifestDigest,
    `${label}.sourceManifestDigest`
  )
  if (
    data.purpose !== "service_media" ||
    data.resourceType !== "service_gig" ||
    (data.sourceDetectedMimeType !== "image/jpeg" &&
      data.sourceDetectedMimeType !== "image/png" &&
      data.sourceDetectedMimeType !== "image/webp") ||
    data.governanceSealSchemaVersion !== 3 ||
    data.effectiveDecisionCount !== 4 ||
    data.targetSetSchemaVersion !== 2 ||
    data.referenceType !== "PUBLIC_BINDING" ||
    data.subjectType !== "service_publication" ||
    targets.some(
      (target) => target.sourceManifestDigest !== sourceManifestDigest
    )
  ) {
    throw new TypeError(`${label} is invalid`)
  }
  const publicMediaRef = readString(
    data.publicMediaRef,
    `${label}.publicMediaRef`
  )
  if (
    publicMediaRef.length !== UPLOAD_PUBLIC_MEDIA_REF_LENGTH ||
    !publicMediaRefPattern.test(publicMediaRef)
  ) {
    throw new TypeError(`${label}.publicMediaRef is invalid`)
  }
  const altText =
    data.altText === null
      ? null
      : normalizeText(data.altText, "single-line", 1, 200, `${label}.altText`)
  const authority: UploadPublicBindingMediaAuthorityV4 = {
    uploadId: normalizeLowercaseUuid(data.uploadId, `${label}.uploadId`),
    ownerUserId: normalizeLowercaseUuid(
      data.ownerUserId,
      `${label}.ownerUserId`
    ) as UploadPublicBindingMediaAuthorityV4["ownerUserId"],
    purpose: "service_media",
    resourceType: "service_gig",
    resourceId: normalizeLowercaseUuid(data.resourceId, `${label}.resourceId`),
    resourceVersion: readLiteralOne(
      data.resourceVersion,
      `${label}.resourceVersion`
    ),
    parentAuthorityDigest: normalizeSha256(
      data.parentAuthorityDigest,
      `${label}.parentAuthorityDigest`
    ),
    sourceReferenceId: normalizeLowercaseUuid(
      data.sourceReferenceId,
      `${label}.sourceReferenceId`
    ),
    sourceReferenceVersion: readPositiveInteger(
      data.sourceReferenceVersion,
      `${label}.sourceReferenceVersion`
    ),
    sourceManifestId: normalizeLowercaseUuid(
      data.sourceManifestId,
      `${label}.sourceManifestId`
    ),
    sourceManifestDigest,
    sourceObjectVersion: normalizeObjectVersion(
      data.sourceObjectVersion,
      `${label}.sourceObjectVersion`
    ),
    sourceSha256: normalizeSha256(data.sourceSha256, `${label}.sourceSha256`),
    sourceSizeBytes: readPositiveInteger(
      data.sourceSizeBytes,
      `${label}.sourceSizeBytes`
    ),
    sourceDetectedMimeType: data.sourceDetectedMimeType,
    governanceEpoch: readPositiveInteger(
      data.governanceEpoch,
      `${label}.governanceEpoch`
    ),
    governanceSealSchemaVersion: 3,
    governanceSealDigest: normalizeSha256(
      data.governanceSealDigest,
      `${label}.governanceSealDigest`
    ),
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: normalizeSha256(
      data.effectiveDecisionSetDigest,
      `${label}.effectiveDecisionSetDigest`
    ),
    acceptedOrderWatermark: readPositiveInteger(
      data.acceptedOrderWatermark,
      `${label}.acceptedOrderWatermark`
    ),
    targetSetSchemaVersion: 2,
    targetSetDigest: normalizeSha256(
      data.targetSetDigest,
      `${label}.targetSetDigest`
    ),
    targets:
      targets as unknown as UploadPublicBindingMediaAuthorityV4["targets"],
    retentionAuthorityEpoch: readPositiveInteger(
      data.retentionAuthorityEpoch,
      `${label}.retentionAuthorityEpoch`
    ),
    holdEpoch: readNonnegativeInteger(data.holdEpoch, `${label}.holdEpoch`),
    activeHoldSetDigest: normalizeSha256(
      data.activeHoldSetDigest,
      `${label}.activeHoldSetDigest`
    ),
    deliveryFence: readNonnegativeInteger(
      data.deliveryFence,
      `${label}.deliveryFence`
    ),
  }
  const mediaAuthorityDigest = normalizeSha256(
    data.mediaAuthorityDigest,
    `${label}.mediaAuthorityDigest`
  )
  if (
    digestUploadPublicBindingMediaAuthorityV4(authority) !==
      mediaAuthorityDigest ||
    authority.sourceSizeBytes > SERVICE_MEDIA_MAX_SOURCE_BYTES ||
    authority.acceptedOrderWatermark < 4 ||
    authority.activeHoldSetDigest !== EMPTY_UPLOAD_HOLD_SET_DIGEST ||
    authority.targets.some((target) => target.sizeBytes > 16_777_216) ||
    new Set(authority.targets.map((target) => target.manifestId)).size !== 3 ||
    new Set(authority.targets.map((target) => target.manifestDigest)).size !== 3
  ) {
    throw new TypeError(`${label}.mediaAuthorityDigest is invalid`)
  }
  const core: UploadPublicBindingMediaFreezeCoreV4 = {
    ...authority,
    referenceId: normalizeLowercaseUuid(
      data.referenceId,
      `${label}.referenceId`
    ),
    referenceType: "PUBLIC_BINDING",
    subjectType: "service_publication",
    subjectId: normalizeLowercaseUuid(data.subjectId, `${label}.subjectId`),
    subjectVersion: readPositiveInteger(
      data.subjectVersion,
      `${label}.subjectVersion`
    ),
    displayOrder: readNonnegativeInteger(
      data.displayOrder,
      `${label}.displayOrder`
    ),
    altText,
    publicMediaRef,
    mediaAuthorityDigest,
  }
  if (
    core.displayOrder > 9 ||
    core.referenceId === core.uploadId ||
    core.referenceId === core.sourceReferenceId ||
    core.sourceReferenceId === core.uploadId ||
    core.subjectId === core.resourceId
  ) {
    throw new TypeError(`${label} contains conflicting identities`)
  }
  return core
}

export function normalizePublicationMediaDecisionV2(
  value: unknown,
  position: number,
  core: UploadPublicBindingMediaFreezeCoreV4
): ServiceGigPublicationMediaDecisionV2 {
  const label = `Publication media decision[${position}]`
  const data = readRecord(
    value,
    [
      "decisionId",
      "decisionType",
      "result",
      "decisionSource",
      "policyId",
      "policyVersion",
      "sourceManifestDigest",
      "attemptId",
      "leaseId",
      "governanceEpoch",
      "acceptedOrder",
      "acceptedUploadVersion",
      "normalizedEvidenceDigest",
    ],
    [],
    label
  )
  const expectedType = SERVICE_MEDIA_DECISION_ORDER[position]
  const expectedSource = SERVICE_MEDIA_DECISION_SOURCE_ORDER[position]
  if (
    expectedType === undefined ||
    expectedSource === undefined ||
    data.decisionType !== expectedType ||
    data.result !== "SAFE" ||
    data.decisionSource !== expectedSource ||
    data.sourceManifestDigest !== core.sourceManifestDigest
  ) {
    throw new TypeError(`${label} is invalid`)
  }
  const attemptId = normalizeLowercaseUuid(data.attemptId, `${label}.attemptId`)
  const leaseId = normalizeLowercaseUuid(data.leaseId, `${label}.leaseId`)
  return {
    decisionId: normalizeLowercaseUuid(data.decisionId, `${label}.decisionId`),
    decisionType: expectedType,
    result: "SAFE",
    decisionSource: expectedSource,
    policyId: normalizeIdentifier(data.policyId, `${label}.policyId`),
    policyVersion: normalizeIdentifier(
      data.policyVersion,
      `${label}.policyVersion`
    ),
    sourceManifestDigest: normalizeSha256(
      data.sourceManifestDigest,
      `${label}.sourceManifestDigest`
    ),
    attemptId,
    leaseId,
    governanceEpoch: readPositiveInteger(
      data.governanceEpoch,
      `${label}.governanceEpoch`
    ),
    acceptedOrder: readPositiveInteger(
      data.acceptedOrder,
      `${label}.acceptedOrder`
    ),
    acceptedUploadVersion: readPositiveInteger(
      data.acceptedUploadVersion,
      `${label}.acceptedUploadVersion`
    ),
    normalizedEvidenceDigest: normalizeSha256(
      data.normalizedEvidenceDigest,
      `${label}.normalizedEvidenceDigest`
    ),
  }
}

export function normalizePublicationMediaFreezeV2(
  value: unknown
): ServiceGigPublicationMediaFreezeV2 {
  const label = "Publication media freeze v2"
  const data = readRecord(
    value,
    [
      "core",
      "parentAuthorityVersion",
      "sourceServiceVersion",
      "publicBindingReferenceVersion",
      "decisions",
      "mediaFreezeCoreDigest",
      "finalRoot",
    ],
    [],
    label
  )
  const core = normalizePublicBindingMediaFreezeCoreV4(data.core)
  const decisions = readDataArray(data.decisions, `${label}.decisions`).map(
    (decision, position) =>
      normalizePublicationMediaDecisionV2(decision, position, core)
  )
  if (decisions.length !== 4) {
    throw new TypeError(
      `${label}.decisions must contain the exact four decisions`
    )
  }
  const mediaFreezeCoreDigest = normalizeSha256(
    data.mediaFreezeCoreDigest,
    `${label}.mediaFreezeCoreDigest`
  )
  if (
    digestUploadPublicBindingMediaFreezeCoreV4(core) !== mediaFreezeCoreDigest
  ) {
    throw new TypeError(`${label}.mediaFreezeCoreDigest is invalid`)
  }
  const finalRootData = readRecord(
    data.finalRoot,
    [
      "rootVersion",
      "referenceEpoch",
      "activeReferenceCount",
      "activeReferenceSetDigest",
    ],
    [],
    `${label}.finalRoot`
  )
  const finalRoot = {
    rootVersion: readPositiveInteger(
      finalRootData.rootVersion,
      `${label}.finalRoot.rootVersion`
    ),
    referenceEpoch: readPositiveInteger(
      finalRootData.referenceEpoch,
      `${label}.finalRoot.referenceEpoch`
    ),
    activeReferenceCount: readPositiveInteger(
      finalRootData.activeReferenceCount,
      `${label}.finalRoot.activeReferenceCount`
    ),
    activeReferenceSetDigest: normalizeSha256(
      finalRootData.activeReferenceSetDigest,
      `${label}.finalRoot.activeReferenceSetDigest`
    ),
  }
  const lastDecision = decisions.at(-1)
  const publicBindingReferenceVersion = readPositiveInteger(
    data.publicBindingReferenceVersion,
    `${label}.publicBindingReferenceVersion`
  )
  if (
    lastDecision === undefined ||
    publicBindingReferenceVersion !== 1 ||
    new Set(decisions.map((decision) => decision.decisionId)).size !== 4 ||
    new Set(decisions.map((decision) => decision.attemptId)).size !== 4 ||
    new Set(decisions.map((decision) => decision.leaseId)).size !== 4 ||
    lastDecision.acceptedOrder !== core.acceptedOrderWatermark ||
    lastDecision.governanceEpoch !== core.governanceEpoch ||
    decisions.some(
      (decision, position) =>
        position > 0 &&
        (decision.acceptedOrder <= decisions[position - 1]!.acceptedOrder ||
          decision.governanceEpoch <=
            decisions[position - 1]!.governanceEpoch ||
          decision.acceptedUploadVersion <=
            decisions[position - 1]!.acceptedUploadVersion)
    ) ||
    lastDecision.acceptedUploadVersion >= finalRoot.rootVersion ||
    finalRoot.activeReferenceCount < 2 ||
    finalRoot.activeReferenceCount > SERVICE_MEDIA_MAX_ACTIVE_REFERENCES
  ) {
    throw new TypeError(`${label} contains a post-root decision version`)
  }
  return {
    core,
    parentAuthorityVersion: readPositiveInteger(
      data.parentAuthorityVersion,
      `${label}.parentAuthorityVersion`
    ),
    sourceServiceVersion: readPositiveInteger(
      data.sourceServiceVersion,
      `${label}.sourceServiceVersion`
    ),
    publicBindingReferenceVersion,
    decisions:
      decisions as unknown as ServiceGigPublicationMediaFreezeV2["decisions"],
    mediaFreezeCoreDigest,
    finalRoot,
  }
}
