import "server-only"

import type { InternalUserId } from "@/lib/db/object-id"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  digestDecisionSet,
  digestGovernanceSeal,
  digestServiceMediaBindingEvidence,
  digestServiceMediaFreezeCandidateFacts,
  isSha256Digest,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_SCHEMA_VERSION_V7,
  type PersistedUploadRecord,
  type UploadDecision,
  type UploadRecordV7,
  type ServiceMediaBindingEvidenceV3,
} from "@/lib/uploads/contracts"
import {
  effectiveUploadDecisions,
  governanceSealMatchesCurrent,
  validateUploadDecision,
} from "@/lib/uploads/governance"
import type { UploadTargetSetV2 } from "@/lib/uploads/governance-work"
import {
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  validateServiceMediaTargetSetV2Complete,
} from "@/lib/uploads/governance-work"
import {
  getApprovedUploadPurposePolicy,
  hasExactServiceMediaGovernanceDecisionOrder,
  SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER,
} from "@/lib/uploads/policy"

const SERVICE_MEDIA_IMAGE_MIME_TYPES = Object.freeze([
  "image/jpeg",
  "image/png",
  "image/webp",
] as const)

export type ServiceMediaNotReadyReason =
  | "REFERENCE_SCHEMA_STALE"
  | "BINDING_SOURCE_STALE"
  | "BINDING_EPOCH_STALE"
  | "BINDING_SEAL_STALE"
  | "BINDING_TARGET_SET_STALE"
  | "UPLOAD_NOT_FINALIZED"
  | "UPLOAD_NOT_GOVERNED"
  | "UPLOAD_TERMINAL"
  | "UPLOAD_UNDER_HOLD"
  | "UPLOAD_PARENT_MISMATCH"
  | "UPLOAD_PURPOSE_MISMATCH"
  | "REFERENCE_MISMATCH"
  | "INTEGRITY_UNAVAILABLE"

export type ServiceMediaGovernedDerivativeV1 = Readonly<{
  manifestId: string
  manifestDigest: string
  objectVersion: string
  sha256: string
  sizeBytes: number
  transformParametersDigest: string
  variantTransformAuthorityDigest: string
  sourceManifestDigest: string
  immutableObjectProofDigest: string
}> &
  Readonly<
    | { variant: "THUMBNAIL"; targetMaximumWidth: 480 }
    | { variant: "PREVIEW"; targetMaximumWidth: 960 }
    | { variant: "PRIMARY"; targetMaximumWidth: 1600 }
  >

export type ServiceMediaGovernanceEvidenceV1 = Readonly<{
  schemaVersion: 1
  uploadId: string
  ownerUserId: InternalUserId
  purpose: "service_media"
  parentType: "service_gig"
  parentId: string
  parentAuthorityDigest: string
  rootVersion: number
  governanceEpoch: number
  source: Readonly<{
    manifestId: string
    manifestDigest: string
    objectVersion: string
    sha256: string
    sizeBytes: number
    detectedMimeType: (typeof SERVICE_MEDIA_IMAGE_MIME_TYPES)[number]
  }>
  governance: Readonly<{
    sealDigest: string
    effectiveDecisionSetDigest: string
    acceptedOrderWatermark: number
    decisions: readonly Readonly<{
      decisionId: string
      decisionType:
        | "MALWARE_SCAN"
        | "MEDIA_INTEGRITY"
        | "IMAGE_SAFETY"
        | "CONTENT_MODERATION"
      result: "SAFE"
      policyId: string
      policyVersion: string
      sourceManifestDigest: string
      acceptedOrder: number
      acceptedUploadVersion: number
      governanceEpoch: number
      normalizedEvidenceDigest: string
    }>[]
  }>
  derivatives: Readonly<{
    policyId: "service-media-derivatives-v1"
    policyVersion: "v1"
    targetSetDigest: string
    targets: readonly ServiceMediaGovernedDerivativeV1[]
  }>
  retentionAuthorityEpoch: number
  referenceEpoch: number
  activeReferenceSetDigest: string
  holdEpoch: number
  activeHoldSetDigest: string
  deliveryFence: number
  evidenceDigest: string
}>

export type ServiceMediaPrePublicationReadiness =
  | Readonly<{
      state: "PRE_PUBLICATION_MEDIA_READY"
      serviceId: string
      sourceServiceVersion: number
      mediaCount: number
      orderedEvidence: readonly ServiceMediaGovernanceEvidenceV1[]
      freezeCandidateDigest: string
    }>
  | Readonly<{
      state: "NOT_READY"
      serviceId: string
      sourceServiceVersion: number
      mediaCount: number
      reasons: readonly ServiceMediaNotReadyReason[]
    }>

export type ValidateFinalizedServiceMediaUploadResult =
  | Readonly<{
      ok: true
      bindingEvidence: ServiceMediaBindingEvidenceV3
      root: UploadRecordV7
    }>
  | Readonly<{ ok: false; reason: ServiceMediaNotReadyReason }>

function isRootV7(
  upload: PersistedUploadRecord
): upload is UploadRecordV7 {
  return (
    "schemaVersion" in upload &&
    upload.schemaVersion === UPLOAD_SCHEMA_VERSION_V7
  )
}

function isServiceMediaImageMime(
  value: string | null
): value is (typeof SERVICE_MEDIA_IMAGE_MIME_TYPES)[number] {
  return (
    value !== null &&
    (SERVICE_MEDIA_IMAGE_MIME_TYPES as readonly string[]).includes(value)
  )
}

function targetSetV2(
  upload: UploadRecordV7
): UploadTargetSetV2 | null {
  return upload.targetSet.schemaVersion === 2 ? upload.targetSet : null
}

function buildDerivativeEvidence(
  source: NonNullable<UploadRecordV7["sourceManifest"]>,
  targetSet: UploadTargetSetV2
): readonly ServiceMediaGovernedDerivativeV1[] {
  return SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((slot) => {
    const target = targetSet.targets.find(
      (item) => item.variant === slot.variant
    )
    if (!target) throw new TypeError("Target slot missing")
  const base = Object.freeze({
      manifestId: target.manifestId,
      manifestDigest: target.manifestDigest,
      objectVersion: target.objectVersion,
      sha256: target.checksumDigest,
      sizeBytes: target.actualSizeBytes,
      transformParametersDigest: target.transformParametersDigest ?? "",
      variantTransformAuthorityDigest: target.variantTransformAuthorityDigest,
      sourceManifestDigest: target.sourceManifestDigest,
      immutableObjectProofDigest: target.immutableObjectProof.proofDigest,
    })
    if (slot.variant === "THUMBNAIL") {
      return Object.freeze({
        ...base,
        variant: "THUMBNAIL" as const,
        targetMaximumWidth: 480 as const,
      })
    }
    if (slot.variant === "PREVIEW") {
      return Object.freeze({
        ...base,
        variant: "PREVIEW" as const,
        targetMaximumWidth: 960 as const,
      })
    }
    return Object.freeze({
      ...base,
      variant: "PRIMARY" as const,
      targetMaximumWidth: 1600 as const,
    })
  })
}

function buildGovernanceEvidence(
  upload: UploadRecordV7,
  decisions: readonly UploadDecision[],
  allowTestAuthority: boolean
): ServiceMediaGovernanceEvidenceV1 | null {
  const source = upload.sourceManifest
  const seal = upload.governanceSeal
  const targets = targetSetV2(upload)
  if (
    !source ||
    !seal ||
    seal.schemaVersion !== 3 ||
    upload.governanceSealStatus !== "CURRENT" ||
    !targets
  ) {
    return null
  }
  const detectedMime = upload.authoritativeMetadata.detectedMimeType
  if (
    !isServiceMediaImageMime(detectedMime) ||
    upload.authoritativeMetadata.actualSizeBytes !== source.actualSizeBytes ||
    upload.authoritativeMetadata.sha256 !== source.checksumDigest
  ) {
    return null
  }
  const effective = effectiveUploadDecisions(decisions)
  if (!effective) return null
  const safeDecisions = SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.flatMap(
    (stage) => {
      const decision = effective.ordered.find(
        (item) => item.decisionType === stage
      )
      if (
        !decision ||
        decision.result !== "SAFE" ||
        !validateUploadDecision(decision) ||
        decision.normalizedEvidenceDigest === null
      ) {
        return []
      }
      return [
        Object.freeze({
          decisionId: decision.decisionId,
          decisionType: stage,
          result: "SAFE" as const,
          policyId: decision.policyId,
          policyVersion: decision.policyVersion,
          sourceManifestDigest: decision.sourceManifestDigest,
          acceptedOrder: decision.acceptedOrder,
          acceptedUploadVersion: decision.acceptedUploadVersion,
          governanceEpoch: decision.governanceEpoch,
          normalizedEvidenceDigest: decision.normalizedEvidenceDigest,
        }),
      ]
    }
  )
  if (safeDecisions.length !== SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.length) {
    return null
  }
  const authorityClass =
    source.storageProvider === "TEST_FAKE" ? "TEST_FAKE" : "PRODUCTION"
  if (
    (!allowTestAuthority && authorityClass !== "PRODUCTION") ||
    !validateServiceMediaTargetSetV2Complete(source, targets, {
      authorityClass,
    }).ok
  ) {
    return null
  }
  const evidenceWithoutDigest = Object.freeze({
    schemaVersion: 1 as const,
    uploadId: upload.uploadId,
    ownerUserId: upload.ownerUserId,
    purpose: "service_media" as const,
    parentType: "service_gig" as const,
    parentId: upload.parentId,
    parentAuthorityDigest: upload.parentAuthorityDigest,
    rootVersion: upload.version,
    governanceEpoch: upload.governanceEpoch,
    source: Object.freeze({
      manifestId: source.manifestId,
      manifestDigest: source.manifestDigest,
      objectVersion: source.objectVersion,
      sha256: source.checksumDigest,
      sizeBytes: source.actualSizeBytes,
      detectedMimeType: detectedMime,
    }),
    governance: Object.freeze({
      sealDigest: seal.sealDigest,
      effectiveDecisionSetDigest: upload.effectiveDecisionSetDigest,
      acceptedOrderWatermark: upload.acceptedOrderWatermark,
      decisions: safeDecisions,
    }),
    derivatives: Object.freeze({
      policyId: "service-media-derivatives-v1" as const,
      policyVersion: "v1" as const,
      targetSetDigest: targets.targetSetDigest,
      targets: buildDerivativeEvidence(source, targets),
    }),
    retentionAuthorityEpoch: upload.retention.retentionAuthorityEpoch,
    referenceEpoch: upload.referenceEpoch,
    activeReferenceSetDigest: upload.activeReferenceSetDigest,
    holdEpoch: upload.holdEpoch,
    activeHoldSetDigest: upload.activeHoldSetDigest,
    deliveryFence: upload.deliveryFence,
  })
  return Object.freeze({
    ...evidenceWithoutDigest,
    evidenceDigest: digestServiceMediaBindingEvidence({
      uploadId: upload.uploadId,
      position: -1,
      sourceManifestDigest: source.manifestDigest,
      governanceEpoch: upload.governanceEpoch,
      governanceSealDigest: seal.sealDigest,
      targetSetDigest: targets.targetSetDigest,
      referenceVersion: upload.version,
    }),
  })
}

export function validateFinalizedServiceMediaUpload(input: Readonly<{
  upload: PersistedUploadRecord
  decisions: readonly UploadDecision[]
  allowTestAuthority?: boolean
}>): ValidateFinalizedServiceMediaUploadResult {
  const { upload, decisions } = input
  if (!isRootV7(upload)) {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_GOVERNED" })
  }
  if (upload.state !== "FINALIZED") {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_FINALIZED" })
  }
  if (upload.activeHoldCount > 0) {
    return Object.freeze({ ok: false, reason: "UPLOAD_UNDER_HOLD" })
  }
  if (
    upload.purpose !== "service_media" ||
    upload.retention.deletionState !== "active" ||
    upload.retention.deletedAt !== null ||
    upload.expiredAt !== null
  ) {
    return Object.freeze({ ok: false, reason: "UPLOAD_TERMINAL" })
  }
  const purposePolicy = getApprovedUploadPurposePolicy("service_media")
  if (
    !purposePolicy ||
    !hasExactServiceMediaGovernanceDecisionOrder(purposePolicy) ||
    upload.purposePolicyDigest !== purposePolicy.policyDigest
  ) {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_GOVERNED" })
  }
  const evidence = buildGovernanceEvidence(
    upload,
    decisions,
    input.allowTestAuthority === true
  )
  if (!evidence) {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_GOVERNED" })
  }
  const seal = upload.governanceSeal
  if (!seal || seal.schemaVersion !== 3) {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_GOVERNED" })
  }
  if (
    !governanceSealMatchesCurrent(
      upload as unknown as Parameters<typeof governanceSealMatchesCurrent>[0],
      decisions
    )
  ) {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_GOVERNED" })
  }
  const recomputedSealDigest = digestGovernanceSeal({
    schemaVersion: 3,
    governanceEpoch: seal.governanceEpoch,
    acceptedOrderWatermark: seal.acceptedOrderWatermark,
    effectiveDecisionCount: seal.effectiveDecisionCount,
    effectiveDecisionSetDigest: seal.effectiveDecisionSetDigest,
    effectiveDecisions: seal.effectiveDecisions,
    sourceManifestDigest: seal.sourceManifestDigest,
    sealedAt: seal.sealedAt,
  })
  if (recomputedSealDigest !== seal.sealDigest) {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_GOVERNED" })
  }
  if (upload.effectiveDecisionSetDigest !== digestDecisionSet(decisions)) {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_GOVERNED" })
  }
  return Object.freeze({
    ok: true,
    bindingEvidence: Object.freeze({
      sourceManifestDigest: evidence.source.manifestDigest,
      governanceEpoch: upload.governanceEpoch,
      governanceSealDigest: seal.sealDigest,
      targetSetDigest: evidence.derivatives.targetSetDigest,
    }),
    root: upload,
  })
}

export type ResolveServiceMediaGovernanceEvidenceInput = Readonly<{
  uploadId: string
  expectedParentAuthorityDigest: string
  expectedBinding: ServiceMediaBindingEvidenceV3
  upload: PersistedUploadRecord
  decisions: readonly UploadDecision[]
  referenceDisplayOrder: number
  allowTestAuthority?: boolean
}>

export type ResolveServiceMediaGovernanceEvidenceResult =
  | Readonly<{ ok: true; evidence: ServiceMediaGovernanceEvidenceV1 }>
  | Readonly<{ ok: false; reason: ServiceMediaNotReadyReason }>

export function resolveCurrentServiceMediaGovernanceEvidence(
  input: ResolveServiceMediaGovernanceEvidenceInput
): ResolveServiceMediaGovernanceEvidenceResult {
  const validated = validateFinalizedServiceMediaUpload({
    upload: input.upload,
    decisions: input.decisions,
    allowTestAuthority: input.allowTestAuthority,
  })
  if (!validated.ok) return validated
  const { root: upload } = validated
  if (
    upload.uploadId !== input.uploadId ||
    upload.parentAuthorityDigest !== input.expectedParentAuthorityDigest
  ) {
    return Object.freeze({ ok: false, reason: "UPLOAD_PARENT_MISMATCH" })
  }
  if (validated.bindingEvidence.sourceManifestDigest !== input.expectedBinding.sourceManifestDigest) {
    return Object.freeze({ ok: false, reason: "BINDING_SOURCE_STALE" })
  }
  if (validated.bindingEvidence.governanceEpoch !== input.expectedBinding.governanceEpoch) {
    return Object.freeze({ ok: false, reason: "BINDING_EPOCH_STALE" })
  }
  if (validated.bindingEvidence.governanceSealDigest !== input.expectedBinding.governanceSealDigest) {
    return Object.freeze({ ok: false, reason: "BINDING_SEAL_STALE" })
  }
  if (validated.bindingEvidence.targetSetDigest !== input.expectedBinding.targetSetDigest) {
    return Object.freeze({ ok: false, reason: "BINDING_TARGET_SET_STALE" })
  }
  const evidence = buildGovernanceEvidence(
    upload,
    input.decisions,
    input.allowTestAuthority === true
  )
  if (!evidence) {
    return Object.freeze({ ok: false, reason: "UPLOAD_NOT_GOVERNED" })
  }
  return Object.freeze({ ok: true, evidence })
}

export function digestServiceMediaFreezeCandidate(
  orderedEvidence: readonly ServiceMediaGovernanceEvidenceV1[],
  bindings: readonly ServiceMediaBindingState[] = [],
  parentAuthorityDigest = "0".repeat(64)
): string {
  return digestServiceMediaFreezeCandidateFacts({
    parentAuthorityDigest,
    ordered: orderedEvidence.map((item, position) => ({
      position,
      referenceId: bindings[position]?.referenceId ?? null,
      referenceVersion: bindings[position]?.referenceVersion ?? 0,
      binding: bindings[position]?.binding ?? null,
      evidence: item,
    })),
  })
}

export type ServiceMediaBindingState = Readonly<{
  referenceId: string
  uploadId: string
  displayOrder: number
  altText: string | null
  binding: ServiceMediaBindingEvidenceV3
  referenceVersion: number
}>

export function projectServiceMediaOwnerDimensions(
  evidence: ServiceMediaGovernanceEvidenceV1
): Readonly<{
  width: number | null
  height: number | null
  aspectRatio: string | null
}> {
  const integrity = evidence.governance.decisions.find(
    (decision) => decision.decisionType === "MEDIA_INTEGRITY"
  )
  if (!integrity) {
    return Object.freeze({ width: null, height: null, aspectRatio: null })
  }
  return Object.freeze({ width: null, height: null, aspectRatio: null })
}

export function mapGovernedMediaEvidenceAdapter(
  readiness: ServiceMediaPrePublicationReadiness
): "resolved" | "unresolved" | "not-required" {
  if (readiness.state === "NOT_READY") return "unresolved"
  if (readiness.mediaCount === 0) return "not-required"
  return "resolved"
}

/** Maps P3.3 pre-publication media readiness to the Service Gig evaluator input. */
export function governedMediaEvidenceFromPrePublicationReadiness(
  readiness: ServiceMediaPrePublicationReadiness
): "resolved" | "unresolved" | "not-required" {
  return mapGovernedMediaEvidenceAdapter(readiness)
}

/** Session parameter reserved for repository-backed callers; pure resolver uses loaded facts. */
export type ServiceMediaGovernanceSession = RepositoryContext

export function resolveServiceMediaPrePublicationReadiness(input: Readonly<{
  serviceId: string
  sourceServiceVersion: number
  parentAuthorityDigest: string
  bindings: readonly ServiceMediaBindingState[]
  uploadsById: ReadonlyMap<string, PersistedUploadRecord>
  decisionsByUploadId: ReadonlyMap<string, readonly UploadDecision[]>
  legacyReferenceCount?: number
  allowTestAuthority?: boolean
}>): ServiceMediaPrePublicationReadiness {
  const legacyReferenceCount = input.legacyReferenceCount ?? 0
  const base = Object.freeze({
    serviceId: input.serviceId,
    sourceServiceVersion: input.sourceServiceVersion,
    mediaCount: input.bindings.length + legacyReferenceCount,
  })
  if (input.bindings.length === 0 && legacyReferenceCount === 0) {
    return Object.freeze({
      state: "PRE_PUBLICATION_MEDIA_READY",
      ...base,
      orderedEvidence: Object.freeze([]),
      freezeCandidateDigest: digestServiceMediaFreezeCandidate(
        [],
        [],
        input.parentAuthorityDigest
      ),
    })
  }
  const reasons = new Set<ServiceMediaNotReadyReason>()
  if (legacyReferenceCount > 0) reasons.add("REFERENCE_SCHEMA_STALE")
  const orderedEvidence: ServiceMediaGovernanceEvidenceV1[] = []
  const sorted = [...input.bindings].sort(
    (left, right) => left.displayOrder - right.displayOrder
  )
  if (
    new Set(sorted.map((binding) => binding.uploadId)).size !== sorted.length ||
    sorted.some((binding, position) => binding.displayOrder !== position)
  ) {
    reasons.add("REFERENCE_MISMATCH")
  }
  for (const binding of sorted) {
    const upload = input.uploadsById.get(binding.uploadId)
    const decisions = input.decisionsByUploadId.get(binding.uploadId)
    if (!upload || !decisions) {
      reasons.add("REFERENCE_MISMATCH")
      continue
    }
    const resolved = resolveCurrentServiceMediaGovernanceEvidence({
      uploadId: binding.uploadId,
      expectedParentAuthorityDigest: input.parentAuthorityDigest,
      expectedBinding: binding.binding,
      upload,
      decisions,
      referenceDisplayOrder: binding.displayOrder,
      allowTestAuthority: input.allowTestAuthority,
    })
    if (!resolved.ok) {
      reasons.add(resolved.reason)
      continue
    }
    orderedEvidence.push(resolved.evidence)
  }
  if (reasons.size > 0 || orderedEvidence.length !== sorted.length) {
    return Object.freeze({
      state: "NOT_READY",
      ...base,
      reasons: Object.freeze([...reasons]),
    })
  }
  return Object.freeze({
    state: "PRE_PUBLICATION_MEDIA_READY",
    ...base,
    orderedEvidence: Object.freeze(orderedEvidence),
    freezeCandidateDigest: digestServiceMediaFreezeCandidate(
      orderedEvidence,
      sorted,
      input.parentAuthorityDigest
    ),
  })
}

export function isSha256BindingDigest(value: unknown): value is string {
  return isSha256Digest(value)
}
