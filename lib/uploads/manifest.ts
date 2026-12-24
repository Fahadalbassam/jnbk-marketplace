import { randomUUID } from "node:crypto"

import {
  digestObjectManifest,
  digestTargetManifest,
  digestTargetSet,
  isSha256Digest,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_OBJECT_RELATIONSHIPS,
  UPLOAD_STORAGE_PROVIDERS,
  UPLOAD_TARGET_ROLES,
  UPLOAD_TARGET_VARIANTS,
  type UploadObjectManifest,
  type UploadObjectRelationship,
  type UploadStorageProvider,
  type UploadTargetObjectManifest,
  type UploadTargetRole,
  type UploadTargetSet,
  type UploadTargetVariant,
} from "@/lib/uploads/contracts"
import {
  digestServiceMediaTargetManifestV2,
  digestServiceMediaTargetSetV2,
  SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  validateServiceMediaTargetManifestV2,
  validateServiceMediaTargetSetV2Complete,
  type ImmutableObjectProofV1,
  type ServiceMediaExactTargetSlot,
  type UploadTargetObjectManifestV2,
  type UploadTargetSetV2,
} from "@/lib/uploads/governance-work"
import {
  isLocallyAuthorizedR2DerivativeTargetV1,
  type AuthorizedR2DerivativeTargetV1,
} from "@/lib/uploads/storage/r2-service-media"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
} from "@/lib/uploads/policy"
import {
  uploadFailure,
  uploadSuccess,
  type UploadResult,
} from "@/lib/uploads/errors"
import {
  isExactUploadPurposePolicy,
  type UploadPurposePolicy,
} from "@/lib/uploads/policy"

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/u
const OBJECT_KEY_PATTERN = /^[^:\s\\/]+(?:\/[^:\s\\/]+)*$/u
const locallyAuthorizedProductionTargetManifests = new WeakSet<object>()

export function isLocallyAuthorizedServiceMediaProductionTargetManifestV2(
  manifest: unknown
): manifest is UploadTargetObjectManifestV2 {
  return (
    manifest !== null &&
    typeof manifest === "object" &&
    locallyAuthorizedProductionTargetManifests.has(manifest)
  )
}

export type CreateUploadObjectManifestInput = Readonly<{
  manifestId?: string
  storageProvider: UploadStorageProvider
  objectKey: string
  objectVersion: string
  checksumDigest: string
  actualSizeBytes: number
  detectedMimeType: string
  bindingPolicyId: string
  bindingPolicyVersion: string
  boundAt: Date
}>

export type CreateUploadTargetManifestInput = Readonly<{
  manifestId?: string
  role: UploadTargetRole
  variant: UploadTargetVariant
  storageProvider: UploadStorageProvider
  bucketCode: "private_finalized" | "public_derivative"
  objectKey: string
  objectVersion: string
  checksumDigest: string
  actualSizeBytes: number
  detectedMimeType: string
  sourceManifestDigest: string
  relationshipType: UploadObjectRelationship
  transformPolicyId: string
  transformPolicyVersion: string
  transformParametersDigest: string | null
  bindingPolicyId: string
  bindingPolicyVersion: string
  boundAt: Date
}>

function validIso(value: unknown): value is string {
  if (typeof value !== "string") return false
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value
}

function validBase(
  input: Readonly<{
    manifestId: string
    storageProvider: UploadStorageProvider
    objectKey: string
    objectVersion: string
    checksumDigest: string
    actualSizeBytes: number
    detectedMimeType: string
    bindingPolicyId: string
    bindingPolicyVersion: string
    boundAtIso: string
  }>
): boolean {
  return (
    UUID_V4_PATTERN.test(input.manifestId) &&
    UPLOAD_STORAGE_PROVIDERS.includes(input.storageProvider) &&
    input.objectKey.length > 0 &&
    input.objectKey.length <= 512 &&
    OBJECT_KEY_PATTERN.test(input.objectKey) &&
    !input.objectKey.includes("..") &&
    !input.objectKey.includes("//") &&
    TOKEN_PATTERN.test(input.objectVersion) &&
    isSha256Digest(input.checksumDigest) &&
    Number.isSafeInteger(input.actualSizeBytes) &&
    input.actualSizeBytes > 0 &&
    MIME_PATTERN.test(input.detectedMimeType) &&
    TOKEN_PATTERN.test(input.bindingPolicyId) &&
    TOKEN_PATTERN.test(input.bindingPolicyVersion) &&
    validIso(input.boundAtIso)
  )
}

export function targetMatchesFiniteRoleMatrix(
  target: Pick<
    UploadTargetObjectManifest,
    "role" | "variant" | "bucketCode" | "relationshipType"
  >
): boolean {
  if (target.role === "PRIVATE_FINAL") {
    return (
      target.variant === "PRIMARY" &&
      target.bucketCode === "private_finalized" &&
      target.relationshipType === "IDENTITY_PRIVATE"
    )
  }
  if (
    target.bucketCode !== "public_derivative" ||
    target.relationshipType === "IDENTITY_PRIVATE"
  ) {
    return false
  }
  return target.variant === "THUMBNAIL"
    ? target.relationshipType === "THUMBNAIL_DERIVATIVE"
    : [
        "SANITIZED_DERIVATIVE",
        "RASTERIZED_DERIVATIVE",
        "TRANSCODED_DERIVATIVE",
      ].includes(target.relationshipType)
}

export function createUploadObjectManifest(
  input: CreateUploadObjectManifestInput
): UploadResult<UploadObjectManifest> {
  if (
    !(input.boundAt instanceof Date) ||
    !Number.isFinite(input.boundAt.getTime())
  ) {
    return uploadFailure(
      "UPLOAD_OBJECT_LINEAGE_MISMATCH",
      "Source manifest time is invalid"
    )
  }
  const facts = {
    schemaVersion: 1 as const,
    manifestId: input.manifestId ?? randomUUID(),
    storageProvider: input.storageProvider,
    bucketCode: "quarantine" as const,
    objectKey: input.objectKey,
    objectVersion: input.objectVersion,
    checksumAlgorithm: "sha256" as const,
    checksumDigest: input.checksumDigest,
    actualSizeBytes: input.actualSizeBytes,
    detectedMimeType: input.detectedMimeType,
    bindingPolicyId: input.bindingPolicyId,
    bindingPolicyVersion: input.bindingPolicyVersion,
    boundAtIso: input.boundAt.toISOString(),
  }
  if (!validBase(facts)) {
    return uploadFailure(
      "UPLOAD_OBJECT_LINEAGE_MISMATCH",
      "Source manifest is invalid"
    )
  }
  return uploadSuccess(
    Object.freeze({ ...facts, manifestDigest: digestObjectManifest(facts) })
  )
}

export function createUploadTargetObjectManifest(
  input: CreateUploadTargetManifestInput
): UploadResult<UploadTargetObjectManifest> {
  if (
    !(input.boundAt instanceof Date) ||
    !Number.isFinite(input.boundAt.getTime())
  ) {
    return uploadFailure(
      "UPLOAD_OBJECT_LINEAGE_MISMATCH",
      "Target manifest time is invalid"
    )
  }
  const facts = {
    schemaVersion: 1 as const,
    manifestId: input.manifestId ?? randomUUID(),
    role: input.role,
    variant: input.variant,
    storageProvider: input.storageProvider,
    bucketCode: input.bucketCode,
    objectKey: input.objectKey,
    objectVersion: input.objectVersion,
    checksumAlgorithm: "sha256" as const,
    checksumDigest: input.checksumDigest,
    actualSizeBytes: input.actualSizeBytes,
    detectedMimeType: input.detectedMimeType,
    sourceManifestDigest: input.sourceManifestDigest,
    relationshipType: input.relationshipType,
    transformPolicyId: input.transformPolicyId,
    transformPolicyVersion: input.transformPolicyVersion,
    transformParametersDigest: input.transformParametersDigest,
    bindingPolicyId: input.bindingPolicyId,
    bindingPolicyVersion: input.bindingPolicyVersion,
    boundAtIso: input.boundAt.toISOString(),
  }
  if (
    !validBase(facts) ||
    !UPLOAD_TARGET_ROLES.includes(facts.role) ||
    !UPLOAD_TARGET_VARIANTS.includes(facts.variant) ||
    !UPLOAD_OBJECT_RELATIONSHIPS.includes(facts.relationshipType) ||
    !isSha256Digest(facts.sourceManifestDigest) ||
    !TOKEN_PATTERN.test(facts.transformPolicyId) ||
    !TOKEN_PATTERN.test(facts.transformPolicyVersion) ||
    (facts.transformParametersDigest !== null &&
      !isSha256Digest(facts.transformParametersDigest)) ||
    !targetMatchesFiniteRoleMatrix(facts)
  ) {
    return uploadFailure(
      "UPLOAD_OBJECT_LINEAGE_MISMATCH",
      "Target manifest is invalid"
    )
  }
  return uploadSuccess(
    Object.freeze({ ...facts, manifestDigest: digestTargetManifest(facts) })
  )
}

function exactKeys(value: object, expected: readonly string[]): boolean {
  const descriptors = Object.getOwnPropertyDescriptors(value)
  if (Object.getOwnPropertySymbols(value).length > 0) return false
  if (
    Object.keys(descriptors).sort().join("|") !== [...expected].sort().join("|")
  )
    return false
  return Object.values(descriptors).every(
    (descriptor) =>
      "value" in descriptor &&
      descriptor.get === undefined &&
      descriptor.set === undefined
  )
}

export function validateUploadObjectManifest(
  value: unknown
): value is UploadObjectManifest {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    !exactKeys(value, [
      "schemaVersion",
      "manifestId",
      "manifestDigest",
      "storageProvider",
      "bucketCode",
      "objectKey",
      "objectVersion",
      "checksumAlgorithm",
      "checksumDigest",
      "actualSizeBytes",
      "detectedMimeType",
      "bindingPolicyId",
      "bindingPolicyVersion",
      "boundAtIso",
    ])
  )
    return false
  const manifest = value as UploadObjectManifest
  if (
    manifest.schemaVersion !== 1 ||
    manifest.bucketCode !== "quarantine" ||
    manifest.checksumAlgorithm !== "sha256" ||
    !isSha256Digest(manifest.manifestDigest) ||
    !validBase(manifest)
  )
    return false
  const { manifestDigest, ...facts } = manifest
  return manifestDigest === digestObjectManifest(facts)
}

export function validateUploadTargetObjectManifest(
  value: unknown
): value is UploadTargetObjectManifest {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    !exactKeys(value, [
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
    ])
  )
    return false
  const target = value as UploadTargetObjectManifest
  if (
    target.schemaVersion !== 1 ||
    target.checksumAlgorithm !== "sha256" ||
    !["private_finalized", "public_derivative"].includes(target.bucketCode) ||
    !UPLOAD_TARGET_ROLES.includes(target.role) ||
    !UPLOAD_TARGET_VARIANTS.includes(target.variant) ||
    !UPLOAD_OBJECT_RELATIONSHIPS.includes(target.relationshipType) ||
    !isSha256Digest(target.manifestDigest) ||
    !isSha256Digest(target.sourceManifestDigest) ||
    !TOKEN_PATTERN.test(target.transformPolicyId) ||
    !TOKEN_PATTERN.test(target.transformPolicyVersion) ||
    (target.transformParametersDigest !== null &&
      !isSha256Digest(target.transformParametersDigest)) ||
    !validBase(target) ||
    !targetMatchesFiniteRoleMatrix(target)
  )
    return false
  const { manifestDigest, ...facts } = target
  return manifestDigest === digestTargetManifest(facts)
}

function roleKey(target: UploadTargetObjectManifest): string {
  return `${target.role}:${target.variant}`
}

export function targetMatchesPurposeRule(
  target: UploadTargetObjectManifest,
  policy: UploadPurposePolicy
): boolean {
  const rule = policy.targetRules.find((item) => item.role === target.role)
  if (
    !rule ||
    !rule.variants.includes(target.variant) ||
    !rule.relationships.includes(target.relationshipType) ||
    !rule.detectedMimeTypes.includes(target.detectedMimeType) ||
    target.transformPolicyId !== rule.transformPolicyId ||
    target.transformPolicyVersion !== rule.transformPolicyVersion ||
    !rule.transformParametersDigests.includes(
      target.transformParametersDigest
    ) ||
    target.bindingPolicyId !== rule.bindingPolicyId ||
    target.bindingPolicyVersion !== rule.bindingPolicyVersion
  ) {
    return false
  }
  if (target.role === "PRIVATE_FINAL") {
    return (
      target.bucketCode === "private_finalized" && target.variant === "PRIMARY"
    )
  }
  return (
    policy.exposureClass === "public-derivative" &&
    target.bucketCode === "public_derivative" &&
    target.relationshipType !== "IDENTITY_PRIVATE"
  )
}

export function createUploadTargetSet(
  source: UploadObjectManifest,
  candidates: readonly UploadTargetObjectManifest[],
  policy: UploadPurposePolicy
): UploadResult<UploadTargetSet> {
  if (
    !validateUploadObjectManifest(source) ||
    !isExactUploadPurposePolicy(policy) ||
    !Array.isArray(candidates) ||
    candidates.length === 0 ||
    candidates.length > 16 ||
    candidates.some(
      (target) =>
        !validateUploadTargetObjectManifest(target) ||
        target.sourceManifestDigest !== source.manifestDigest ||
        !targetMatchesPurposeRule(target, policy)
    )
  ) {
    return uploadFailure(
      "UPLOAD_TARGET_SET_INVALID",
      "Upload target set is invalid"
    )
  }
  const keys = candidates.map(roleKey)
  if (new Set(keys).size !== keys.length) {
    return uploadFailure(
      "UPLOAD_TARGET_SET_INVALID",
      "Upload target role is duplicated"
    )
  }
  for (const rule of policy.targetRules) {
    if (
      rule.required &&
      !candidates.some((target) => target.role === rule.role)
    ) {
      return uploadFailure(
        "UPLOAD_TARGET_SET_INVALID",
        "Upload target set is incomplete"
      )
    }
  }
  const targets = Object.freeze(
    [...candidates].sort((left, right) => {
      const a = roleKey(left)
      const b = roleKey(right)
      return a < b ? -1 : a > b ? 1 : 0
    })
  )
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    sourceManifestDigest: source.manifestDigest,
    targetCount: targets.length,
    targets,
  })
  return uploadSuccess(
    Object.freeze({ ...facts, targetSetDigest: digestTargetSet(facts) })
  )
}

export function validateUploadTargetSet(
  value: unknown,
  source: UploadObjectManifest | null,
  policy?: UploadPurposePolicy
): value is UploadTargetSet {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    !exactKeys(value, [
      "schemaVersion",
      "sourceManifestDigest",
      "targetCount",
      "targetSetDigest",
      "targets",
    ])
  )
    return false
  const set = value as UploadTargetSet
  if (
    set.schemaVersion !== 1 ||
    !Number.isSafeInteger(set.targetCount) ||
    set.targetCount < 0 ||
    !isSha256Digest(set.targetSetDigest) ||
    !Array.isArray(set.targets) ||
    set.targets.length !== set.targetCount ||
    set.targets.length > 16 ||
    (set.sourceManifestDigest !== null &&
      !isSha256Digest(set.sourceManifestDigest)) ||
    set.sourceManifestDigest !== (source?.manifestDigest ?? null)
  )
    return false
  if (new Set(set.targets.map(roleKey)).size !== set.targets.length)
    return false
  if (
    set.targets.some(
      (target, index) =>
        index > 0 && roleKey(set.targets[index - 1]!) >= roleKey(target)
    )
  )
    return false
  if (
    set.targets.some(
      (target) =>
        !validateUploadTargetObjectManifest(target) ||
        target.sourceManifestDigest !== set.sourceManifestDigest ||
        (policy !== undefined && !targetMatchesPurposeRule(target, policy))
    )
  )
    return false
  if (
    policy !== undefined &&
    policy.targetRules.some(
      (rule) =>
        rule.required &&
        !set.targets.some((target) => target.role === rule.role)
    )
  )
    return false
  const { targetSetDigest, ...facts } = set
  return targetSetDigest === digestTargetSet(facts)
}

export function sourceToTargetRelationshipDigest(
  source: UploadObjectManifest,
  target: UploadTargetObjectManifest
): string {
  return digestTargetSet({
    schemaVersion: 1,
    sourceManifestDigest: source.manifestDigest,
    targetCount: 1,
    targets: [target],
  })
}

export type ServiceMediaProductionTargetManifestInputV2 = Readonly<{
  source: Pick<
    UploadObjectManifest,
    "manifestDigest" | "objectVersion" | "checksumDigest" | "actualSizeBytes"
  >
  authority: AuthorizedR2DerivativeTargetV1
  decoderFingerprintDigest: string
  manifestId: string
  boundAt: Date
}>

export function buildServiceMediaProductionTargetManifestV2(
  input: ServiceMediaProductionTargetManifestInputV2
): UploadTargetObjectManifestV2 {
  const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS.find(
    (item) => item.variant === input.authority.technicalVariant
  )
  if (
    !slot ||
    !isLocallyAuthorizedR2DerivativeTargetV1(input.authority) ||
    input.authority.targetMaximumWidth !== slot.targetMaximumWidth ||
    input.authority.sourceManifestDigest !== input.source.manifestDigest ||
    input.authority.sourceObjectVersion !== input.source.objectVersion ||
    input.authority.sourceSha256 !== input.source.checksumDigest ||
    !UUID_V4_PATTERN.test(input.manifestId) ||
    !isSha256Digest(input.decoderFingerprintDigest) ||
    !(input.boundAt instanceof Date) ||
    Object.getPrototypeOf(input.boundAt) !== Date.prototype ||
    !Number.isFinite(input.boundAt.getTime()) ||
    input.boundAt.getTime() <
      input.authority.immutableObjectProof.verifiedAt.getTime()
  ) {
    throw new TypeError("Invalid derivative staging authority")
  }
  const immutableObjectProof: ImmutableObjectProofV1 = Object.freeze({
    ...input.authority.immutableObjectProof,
    verifiedAt: new Date(
      input.authority.immutableObjectProof.verifiedAt.getTime()
    ),
  })
  const manifestFacts = Object.freeze({
    schemaVersion: 2 as const,
    manifestId: input.manifestId,
    role: "PUBLIC_DERIVATIVE" as const,
    variant: input.authority.technicalVariant,
    storageProvider: "R2" as const,
    bucketCode: "public_derivative" as const,
    objectKey: input.authority.objectKey,
    objectVersion: input.authority.applicationObjectVersion,
    checksumAlgorithm: "sha256" as const,
    checksumDigest: input.authority.sha256,
    actualSizeBytes: input.authority.exactSizeBytes,
    detectedMimeType: "image/webp" as const,
    sourceManifestDigest: input.source.manifestDigest,
    relationshipType: slot.relationshipType,
    transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
    transformParametersDigest: input.authority.transformParametersDigest,
    bindingPolicyId: SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID,
    bindingPolicyVersion: SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION,
    boundAtIso: input.boundAt.toISOString(),
    targetMaximumWidth: input.authority.targetMaximumWidth,
    variantTransformAuthorityDigest:
      input.authority.variantTransformAuthorityDigest,
    immutableObjectProof,
  })
  const manifest = Object.freeze({
    ...manifestFacts,
    manifestDigest: digestServiceMediaTargetManifestV2(manifestFacts),
  })
  if (
    !validateServiceMediaTargetManifestV2(input.source, manifest, slot, {
      authorityClass: "PRODUCTION",
      decoderFingerprintDigest: input.decoderFingerprintDigest,
      storageAuthority: "P3_2C_PRODUCTION_R2",
    })
  ) {
    throw new TypeError("Invalid derivative target manifest")
  }
  locallyAuthorizedProductionTargetManifests.add(manifest)
  return manifest
}

export function buildServiceMediaProductionTargetSetV2(
  input: Readonly<{
    source: Pick<
      UploadObjectManifest,
      "manifestDigest" | "objectVersion" | "checksumDigest" | "actualSizeBytes"
    >
    targets: readonly UploadTargetObjectManifestV2[]
    decoderFingerprintDigest: string
  }>
): UploadTargetSetV2 {
  if (input.targets.length !== SERVICE_MEDIA_EXACT_TARGET_SLOTS.length) {
    throw new TypeError("Incomplete derivative target set")
  }
  const targets = Object.freeze(
    SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((slot) => {
      const matches = input.targets.filter(
        (target) =>
          target.variant === slot.variant &&
          target.targetMaximumWidth === slot.targetMaximumWidth
      )
      if (
        matches.length !== 1 ||
        !validateServiceMediaProductionTargetManifestV2(
          input.source,
          matches[0]!,
          slot,
          input.decoderFingerprintDigest
        )
      ) {
        throw new TypeError("Invalid derivative target set")
      }
      return matches[0]!
    })
  )
  const facts = Object.freeze({
    schemaVersion: 2 as const,
    sourceManifestDigest: input.source.manifestDigest,
    targetCount: 3 as const,
    targets,
  })
  const targetSet = Object.freeze({
    ...facts,
    targetSetDigest: digestServiceMediaTargetSetV2({
      sourceManifestDigest: input.source.manifestDigest,
      transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
      transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
      targets,
    }),
  })
  const validation = validateServiceMediaProductionTargetSetV2Complete(
    input.source,
    targetSet,
    input.decoderFingerprintDigest
  )
  if (!validation.ok) {
    throw new TypeError("Invalid derivative target set")
  }
  return targetSet
}

export function validateServiceMediaProductionTargetManifestV2(
  source: Pick<
    UploadObjectManifest,
    "manifestDigest" | "objectVersion" | "checksumDigest" | "actualSizeBytes"
  >,
  target: UploadTargetObjectManifestV2,
  slot: ServiceMediaExactTargetSlot,
  decoderFingerprintDigest: string
): boolean {
  return validateServiceMediaTargetManifestV2(source, target, slot, {
    authorityClass: "PRODUCTION",
    decoderFingerprintDigest,
    storageAuthority: "P3_2C_PRODUCTION_R2",
  })
}

export function validateServiceMediaProductionTargetSetV2Complete(
  source: Pick<
    UploadObjectManifest,
    "manifestDigest" | "objectVersion" | "checksumDigest" | "actualSizeBytes"
  >,
  targetSet: UploadTargetSetV2,
  decoderFingerprintDigest: string
): Readonly<{ ok: true } | { ok: false; code: string }> {
  return validateServiceMediaTargetSetV2Complete(source, targetSet, {
    authorityClass: "PRODUCTION",
    decoderFingerprintDigest,
    storageAuthority: "P3_2C_PRODUCTION_R2",
  })
}

export {
  validateServiceMediaTargetSetV2Complete,
  type UploadTargetObjectManifestV2,
  type UploadTargetSetV2,
}
