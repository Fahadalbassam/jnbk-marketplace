import "server-only"

import type { Db } from "mongodb"

import type { PublicServiceMediaVariantV1 } from "@/lib/contracts/services/public-service-v1"
import type { ServiceGigPublicationMediaFreezeV2 } from "@/lib/domain/services/gigs/types"
import {
  createUploadRepository,
  type UploadRepositoryHandle,
} from "@/lib/db/repositories/upload.repository"
import {
  createPublicReadRepositoryContext,
  type PublicReadRepositoryContext,
} from "@/lib/db/repositories/public-read-context"
import {
  PublicServiceRepository,
  type PublicServiceReadPort,
} from "@/lib/db/repositories/public-service.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { digestUploadPublicBindingMediaFreezeCoreV4 } from "@/lib/uploads/canonical"
import type {
  UploadDecision,
  UploadPublicBindingTargetIdentityV4,
  UploadStorageProvider,
  UploadTargetVariant,
} from "@/lib/uploads/contracts"
import { effectiveUploadDecisions } from "@/lib/uploads/governance"
import type {
  UploadTargetObjectManifestV2,
  UploadTargetSetV2,
} from "@/lib/uploads/governance-work"
import { validateFinalizedServiceMediaUpload } from "@/lib/uploads/service-media-governance-evidence"

const VARIANT_BY_QUERY: Readonly<
  Record<PublicServiceMediaVariantV1, UploadTargetVariant>
> = Object.freeze({
  thumbnail: "THUMBNAIL",
  preview: "PREVIEW",
  primary: "PRIMARY",
})

export type PublicServiceMediaDeliveryTarget = Readonly<{
  contentType: "image/webp"
  expectedLength: number
  storageProvider: UploadStorageProvider
  objectKey: string
  objectVersion: string
  checksumDigest: string
}>

export type ResolvePublicServiceMediaDeliveryResult =
  | Readonly<{ ok: true; target: PublicServiceMediaDeliveryTarget }>
  | Readonly<{ ok: false; code: "NOT_FOUND" | "UNAVAILABLE" }>

function repositoryContext(
  input: PublicReadRepositoryContext
): RepositoryContext {
  return createPublicReadRepositoryContext(input)
}

function frozenTargetForVariant(
  targets: readonly UploadPublicBindingTargetIdentityV4[],
  variant: UploadTargetVariant
): UploadPublicBindingTargetIdentityV4 | null {
  return targets.find((target) => target.variant === variant) ?? null
}

function liveTargetMatchesFrozen(
  live: UploadTargetObjectManifestV2,
  frozen: UploadPublicBindingTargetIdentityV4
): boolean {
  return (
    live.role === "PUBLIC_DERIVATIVE" &&
    live.variant === frozen.variant &&
    live.manifestId === frozen.manifestId &&
    live.manifestDigest === frozen.manifestDigest &&
    live.objectVersion === frozen.objectVersion &&
    live.checksumDigest === frozen.sha256 &&
    live.actualSizeBytes === frozen.sizeBytes &&
    live.detectedMimeType === frozen.detectedMimeType &&
    live.sourceManifestDigest === frozen.sourceManifestDigest &&
    live.transformParametersDigest === frozen.transformParametersDigest &&
    live.variantTransformAuthorityDigest ===
      frozen.variantTransformAuthorityDigest &&
    live.immutableObjectProof.proofDigest ===
      frozen.immutableObjectProofDigest &&
    live.targetMaximumWidth === frozen.targetMaximumWidth
  )
}

function liveDecisionMatchesFrozen(
  live: UploadDecision,
  frozen: ServiceGigPublicationMediaFreezeV2["decisions"][number]
): boolean {
  return (
    live.decisionId === frozen.decisionId &&
    live.decisionType === frozen.decisionType &&
    live.result === frozen.result &&
    live.decisionSource === frozen.decisionSource &&
    live.policyId === frozen.policyId &&
    live.policyVersion === frozen.policyVersion &&
    live.sourceManifestDigest === frozen.sourceManifestDigest &&
    live.normalizedEvidence?.evidence.attemptId === frozen.attemptId &&
    live.normalizedEvidence?.evidence.leaseId === frozen.leaseId &&
    live.governanceEpoch === frozen.governanceEpoch &&
    live.acceptedOrder === frozen.acceptedOrder &&
    live.acceptedUploadVersion === frozen.acceptedUploadVersion &&
    live.normalizedEvidenceDigest === frozen.normalizedEvidenceDigest
  )
}

export async function resolvePublicServiceMediaDelivery(
  input: Readonly<{
    publicReadContext: PublicReadRepositoryContext
    db: Db
    services: PublicServiceReadPort
    uploads?: UploadRepositoryHandle
    serviceId: string
    mediaRef: string
    variant: PublicServiceMediaVariantV1
    now?: Date
    allowTestAuthority?: boolean
  }>
): Promise<ResolvePublicServiceMediaDeliveryResult> {
  const now = input.now ?? new Date()
  const uploads =
    input.uploads ??
    createUploadRepository({
      db: input.db,
    })
  const context = repositoryContext(input.publicReadContext)

  const eligible = await input.services.findEligibleDetailByServiceId(
    input.publicReadContext,
    input.serviceId,
    now
  )
  if (!eligible.ok) {
    return Object.freeze({
      ok: false,
      code: eligible.code === "UNAVAILABLE" ? "UNAVAILABLE" : "NOT_FOUND",
    })
  }
  if (!eligible.value) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  const { binding } = eligible.value
  const freezeEntry = binding.snapshot.snapshot.orderedMedia.find(
    (entry) => entry.core.publicMediaRef === input.mediaRef
  )
  if (!freezeEntry) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  const bindingResult = await uploads.readActiveServicePublicationPublicBinding(
    context,
    {
      publicationId: binding.publicationId,
      publicationRevision: binding.snapshot.snapshot.revision,
      publicMediaRef: input.mediaRef,
      expectedServiceId: binding.serviceId,
      expectedOwnerUserId: binding.ownerUserId,
    }
  )
  if (!bindingResult.ok) {
    return Object.freeze({
      ok: false,
      code: bindingResult.code === "UNAVAILABLE" ? "UNAVAILABLE" : "NOT_FOUND",
    })
  }
  if (!bindingResult.value) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  const liveBinding = bindingResult.value
  const expectedCoreDigest = digestUploadPublicBindingMediaFreezeCoreV4(
    freezeEntry.core
  )
  if (
    liveBinding.mediaFreezeCoreDigest !== freezeEntry.mediaFreezeCoreDigest ||
    expectedCoreDigest !== freezeEntry.mediaFreezeCoreDigest ||
    liveBinding.uploadId !== freezeEntry.core.uploadId ||
    liveBinding.publicMediaRef !== freezeEntry.core.publicMediaRef ||
    liveBinding.deliveryFence !== freezeEntry.core.deliveryFence
  ) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  const evidenceResult = await uploads.readPublicServiceMediaDeliveryEvidence(
    context,
    {
      uploadId: liveBinding.uploadId,
      referenceId: liveBinding.referenceId,
      expectedOwnerUserId: binding.ownerUserId,
      expectedServiceId: binding.serviceId,
      expectedPublicationId: binding.publicationId,
      expectedPublicationRevision: binding.snapshot.snapshot.revision,
      expectedPublicMediaRef: input.mediaRef,
    }
  )
  if (!evidenceResult.ok) {
    return Object.freeze({
      ok: false,
      code:
        evidenceResult.code === "UNAVAILABLE" ? "UNAVAILABLE" : "NOT_FOUND",
    })
  }
  if (!evidenceResult.value) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  const { upload, binding: aggregateBinding, decisions, activeHolds } =
    evidenceResult.value

  const validated = validateFinalizedServiceMediaUpload({
    upload,
    decisions,
    allowTestAuthority: input.allowTestAuthority === true,
  })
  if (!validated.ok) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }
  const liveTargetSet = upload.targetSet as unknown as UploadTargetSetV2 | null

  if (
    aggregateBinding.mediaFreezeCoreDigest !==
      liveBinding.mediaFreezeCoreDigest ||
    aggregateBinding.referenceId !== liveBinding.referenceId ||
    aggregateBinding.version !== liveBinding.version ||
    upload.purpose !== "service_media" ||
    upload.parentType !== "service_gig" ||
    upload.parentId !== binding.serviceId ||
    upload.parentVersion !== freezeEntry.core.resourceVersion ||
    upload.parentAuthorityDigest !== freezeEntry.core.parentAuthorityDigest ||
    upload.ownerUserId !== binding.ownerUserId ||
    upload.maximumExposure !== "public-derivative" ||
    upload.exposureClass !== "public-derivative" ||
    upload.sourceManifest?.manifestId !== freezeEntry.core.sourceManifestId ||
    upload.sourceManifest?.manifestDigest !==
      freezeEntry.core.sourceManifestDigest ||
    upload.sourceManifest?.objectVersion !== freezeEntry.core.sourceObjectVersion ||
    upload.sourceManifest?.checksumDigest !== freezeEntry.core.sourceSha256 ||
    upload.sourceManifest?.actualSizeBytes !== freezeEntry.core.sourceSizeBytes ||
    upload.sourceManifest?.detectedMimeType !==
      freezeEntry.core.sourceDetectedMimeType ||
    upload.governanceEpoch !== freezeEntry.core.governanceEpoch ||
    upload.deliveryFence !== liveBinding.deliveryFence ||
    !upload.governanceSeal ||
    upload.governanceSeal.schemaVersion !==
      freezeEntry.core.governanceSealSchemaVersion ||
    upload.governanceSeal.sealDigest !== liveBinding.governanceSealDigest ||
    upload.governanceSeal.sealDigest !==
      freezeEntry.core.governanceSealDigest ||
    upload.effectiveDecisionCount !== freezeEntry.core.effectiveDecisionCount ||
    upload.effectiveDecisionSetDigest !==
      liveBinding.effectiveDecisionSetDigest ||
    upload.effectiveDecisionSetDigest !==
      freezeEntry.core.effectiveDecisionSetDigest ||
    upload.acceptedOrderWatermark !== freezeEntry.core.acceptedOrderWatermark ||
    !liveTargetSet ||
    Number(liveTargetSet.schemaVersion) !==
      freezeEntry.core.targetSetSchemaVersion ||
    liveTargetSet.targetSetDigest !== liveBinding.targetSetDigest ||
    liveTargetSet.targetSetDigest !== freezeEntry.core.targetSetDigest ||
    upload.retention.retentionAuthorityEpoch !==
      freezeEntry.core.retentionAuthorityEpoch ||
    upload.holdEpoch !== freezeEntry.core.holdEpoch ||
    upload.activeHoldSetDigest !== freezeEntry.core.activeHoldSetDigest ||
    upload.deliveryFence !== freezeEntry.core.deliveryFence
  ) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  const effective = effectiveUploadDecisions(decisions)
  if (
    !effective ||
    effective.effective.length !== freezeEntry.decisions.length ||
    effective.effective.some(
      (decision, index) =>
        !freezeEntry.decisions[index] ||
        !liveDecisionMatchesFrozen(decision, freezeEntry.decisions[index])
    )
  ) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  if (
    activeHolds.length !== 0 ||
    activeHolds.some((hold) => hold.blocksDelivery) ||
    upload.activeHoldCount !== 0 ||
    liveBinding.activeHoldSetDigest !== freezeEntry.core.activeHoldSetDigest
  ) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  const uploadVariant = VARIANT_BY_QUERY[input.variant]
  const frozenTarget = frozenTargetForVariant(
    freezeEntry.core.targets,
    uploadVariant
  )
  if (!frozenTarget || frozenTarget.detectedMimeType !== "image/webp") {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  const liveTarget = liveTargetSet.targets.find(
    (target) =>
      target.variant === uploadVariant &&
      liveTargetMatchesFrozen(target, frozenTarget)
  )
  if (
    !liveTarget ||
    liveTarget.detectedMimeType !== "image/webp"
  ) {
    return Object.freeze({ ok: false, code: "NOT_FOUND" })
  }

  return Object.freeze({
    ok: true,
    target: Object.freeze({
      contentType: "image/webp" as const,
      expectedLength: frozenTarget.sizeBytes,
      storageProvider: liveTarget.storageProvider,
      objectKey: liveTarget.objectKey,
      objectVersion: liveTarget.objectVersion,
      checksumDigest: frozenTarget.sha256,
    }),
  })
}

export function createDefaultPublicServiceMediaDeliveryServices(
  db: Db
): PublicServiceReadPort {
  return new PublicServiceRepository({ db })
}
