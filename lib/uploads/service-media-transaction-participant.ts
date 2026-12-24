import "server-only"

import { randomUUID } from "node:crypto"
import type { Db } from "mongodb"

import {
  createUploadRepository,
  type UploadRepositoryHandle,
} from "@/lib/db/repositories/upload.repository"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type {
  ServiceMediaDraftBindingV1,
  UploadRecord,
  UploadReferenceRecord,
} from "@/lib/uploads/contracts"
import {
  authoritativeSourceBytesForUpload,
  normalizeServiceMediaAltText,
  validateServiceMediaQuotaAddition,
  type ServiceMediaQuotaBinding,
} from "@/lib/uploads/policy"
import {
  deriveServiceMediaParentAuthority,
  serviceMediaParentAuthorityMatches,
} from "@/lib/uploads/service-media-parent-authority"
import type {
  ServiceMediaBindingEvidenceV3,
} from "@/lib/uploads/contracts"
import {
  validateFinalizedServiceMediaUpload,
} from "@/lib/uploads/service-media-governance-evidence"

export type ServiceMediaBindingAttachItem = Readonly<{
  uploadId: string
  displayOrder: number
  altText?: string
  bindingEvidence?: ServiceMediaBindingEvidenceV3
  idempotencyKey: string
}>

export type ServiceMediaBindingDetachItem = Readonly<{
  referenceId: string
  expectedReferenceVersion: number
  idempotencyKey: string
}>

export type ServiceMediaBindingReorderItem = Readonly<{
  referenceId: string
  uploadId: string
  expectedReferenceVersion: number
  expectedUploadVersion: number
  displayOrder: number
  idempotencyKey: string
}>

export type ServiceMediaDraftBindingDeltaInput = Readonly<{
  service: ServiceGigHeadRecord
  expectedServiceVersion: number
  attach: readonly ServiceMediaBindingAttachItem[]
  detach: readonly ServiceMediaBindingDetachItem[]
  reorder?: readonly ServiceMediaBindingReorderItem[]
  /** Exact final server-derived binding list that the Service writer will persist. */
  activeBindings: readonly ServiceMediaDraftBindingV1[]
}>

export type ServiceMediaBindingResult = Readonly<{
  serviceId: string
  serviceVersion: number
  parentVersion: number
  parentAuthorityDigest: string
  attachedReferenceIds: readonly string[]
  detachedReferenceIds: readonly string[]
}>

export type ServiceMediaUploadTransactionParticipant = Readonly<{
  applyDraftBindingDelta: (
    context: TransactionalRepositoryContext,
    input: ServiceMediaDraftBindingDeltaInput
  ) => Promise<RepositoryResult<ServiceMediaBindingResult>>
}>

type ActiveBindingState = Readonly<{
  reference: UploadReferenceRecord
  upload: UploadRecord
}>

function normalizeBinding(
  binding: ServiceMediaDraftBindingV1
): ServiceMediaDraftBindingV1 {
  const altText = normalizeServiceMediaAltText(binding.altText)
  return Object.freeze({
    uploadId: binding.uploadId,
    governanceEpoch: binding.governanceEpoch,
    displayOrder: binding.displayOrder,
    ...(altText === null ? {} : { altText }),
  })
}

function validateOrderedBindings(
  bindings: readonly ServiceMediaDraftBindingV1[]
): RepositoryResult<readonly ServiceMediaDraftBindingV1[]> {
  try {
    const normalized = bindings.map(normalizeBinding)
    if (
      normalized.length > 10 ||
      new Set(normalized.map((binding) => binding.uploadId)).size !==
        normalized.length ||
      new Set(normalized.map((binding) => binding.displayOrder)).size !==
        normalized.length ||
      normalized.some(
        (binding) =>
          !Number.isSafeInteger(binding.displayOrder) ||
          binding.displayOrder < 0 ||
          !Number.isSafeInteger(binding.governanceEpoch) ||
          binding.governanceEpoch < 0
      )
    ) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service media order is invalid"
      )
    }
    const sorted = [...normalized].sort(
      (left, right) => left.displayOrder - right.displayOrder
    )
    if (sorted.some((binding, index) => binding.displayOrder !== index)) {
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Service media order is invalid"
      )
    }
    return repositorySuccess(Object.freeze(sorted))
  } catch {
    return repositoryFailure(
      "VALIDATION_FAILED",
      "Service media binding is invalid"
    )
  }
}

function bindingFromActiveState(
  state: ActiveBindingState
): ServiceMediaDraftBindingV1 {
  return Object.freeze({
    uploadId: state.upload.uploadId,
    governanceEpoch: state.reference.governanceEpoch!,
    displayOrder: state.reference.displayOrder!,
    ...(state.reference.altText === null
      ? {}
      : { altText: state.reference.altText }),
  })
}

function bindingsMatch(
  left: readonly ServiceMediaDraftBindingV1[],
  right: readonly ServiceMediaDraftBindingV1[]
): boolean {
  return (
    left.length === right.length &&
    left.every((binding, index) => {
      const candidate = right[index]
      return (
        candidate !== undefined &&
        binding.uploadId === candidate.uploadId &&
        binding.governanceEpoch === candidate.governanceEpoch &&
        binding.displayOrder === candidate.displayOrder &&
        (binding.altText ?? null) === (candidate.altText ?? null)
      )
    })
  )
}

function serviceIdentityMatches(
  expected: ServiceGigHeadRecord,
  actual: ServiceGigHeadRecord
): boolean {
  return (
    expected.serviceId === actual.serviceId &&
    expected.ownerUserId === actual.ownerUserId &&
    expected.providerProfileId === actual.providerProfileId &&
    expected.createIdempotencyKeyDigest === actual.createIdempotencyKeyDigest &&
    expected.version === actual.version
  )
}

export function createServiceMediaUploadTransactionParticipant(
  input: Readonly<{
    db: Db
  }>
): ServiceMediaUploadTransactionParticipant {
  const repository: UploadRepositoryHandle = createUploadRepository({
    db: input.db,
  })
  const serviceRepository = new ServiceGigRepository({ db: input.db })

  return Object.freeze({
    async applyDraftBindingDelta(
      context: TransactionalRepositoryContext,
      delta: ServiceMediaDraftBindingDeltaInput
    ): Promise<RepositoryResult<ServiceMediaBindingResult>> {
      if (
        context.actorUserId !== delta.service.ownerUserId ||
        delta.expectedServiceVersion !== delta.service.version ||
        new Set(delta.attach.map((item) => item.uploadId)).size !==
          delta.attach.length ||
        new Set(delta.detach.map((item) => item.referenceId)).size !==
          delta.detach.length
      ) {
        return repositoryFailure("VERSION_CONFLICT", "Service version changed")
      }
      const serviceResult =
        await serviceRepository.findOwnedHeadForUploadParent(
          context,
          context.actorUserId,
          delta.service.serviceId
        )
      if (!serviceResult.ok) return serviceResult
      if (
        !serviceResult.value ||
        !serviceIdentityMatches(delta.service, serviceResult.value) ||
        serviceResult.value.version !== delta.expectedServiceVersion
      ) {
        return repositoryFailure("VERSION_CONFLICT", "Service version changed")
      }
      const service = serviceResult.value
      const parentAuthority = deriveServiceMediaParentAuthority({
        serviceId: service.serviceId,
        ownerUserId: service.ownerUserId,
        providerProfileId: service.providerProfileId,
        createIdempotencyKeyDigest: service.createIdempotencyKeyDigest,
      })
      const ordered = validateOrderedBindings(delta.activeBindings)
      if (!ordered.ok) return ordered
      const currentResult = await repository.readActiveServiceMediaBindingState(
        context,
        {
          serviceId: service.serviceId,
          parentVersion: parentAuthority.parentVersion,
        }
      )
      if (!currentResult.ok) return currentResult
      const current = currentResult.value
      const currentOrdered = validateOrderedBindings(
        current.map(bindingFromActiveState)
      )
      if (!currentOrdered.ok) return currentOrdered

      const detaching = new Set(delta.detach.map((item) => item.referenceId))
      for (const item of delta.detach) {
        const state = current.find(
          (candidate) => candidate.reference.referenceId === item.referenceId
        )
        if (
          !state ||
          state.reference.version !== item.expectedReferenceVersion
        ) {
          return repositoryFailure(
            "VERSION_CONFLICT",
            "Upload reference is stale"
          )
        }
      }

      const kept = current.filter(
        (state) => !detaching.has(state.reference.referenceId)
      )
      const attachUploads: Array<
        Readonly<{ item: ServiceMediaBindingAttachItem; upload: UploadRecord }>
      > = []
      const quotaBindingsFromKept: ServiceMediaQuotaBinding[] = []
      for (const state of kept) {
        const sourceBytes = authoritativeSourceBytesForUpload(state.upload)
        if (sourceBytes === null) {
          return repositoryFailure(
            "STATE_CONFLICT",
            "Upload source is unavailable"
          )
        }
        quotaBindingsFromKept.push(
          Object.freeze({ uploadId: state.upload.uploadId, sourceBytes })
        )
      }
      let quotaBindings = quotaBindingsFromKept
      try {
        for (const item of delta.attach) {
          const uploadResult = await repository.readOwnerUploadRoot(
            context,
            item.uploadId
          )
          if (!uploadResult.ok) return uploadResult
          const upload = uploadResult.value
          if (
            !upload ||
            upload.ownerUserId !== service.ownerUserId ||
            upload.purpose !== "service_media" ||
            upload.parentType !== "service_gig" ||
            upload.parentId !== service.serviceId ||
            !serviceMediaParentAuthorityMatches(parentAuthority, upload)
          ) {
            return repositoryFailure(
              "STATE_CONFLICT",
              "Upload parent authority denied"
            )
          }
          const sourceBytes = authoritativeSourceBytesForUpload(upload)
          if (sourceBytes === null) {
            return repositoryFailure(
              "STATE_CONFLICT",
              "Upload source is unavailable"
            )
          }
          const quota = validateServiceMediaQuotaAddition({
            currentBindings: quotaBindings,
            nextUploadId: item.uploadId,
            nextSourceBytes: sourceBytes,
          })
          if (!quota.ok) {
            return repositoryFailure(
              "STATE_CONFLICT",
              "Service media quota denied"
            )
          }
          quotaBindings = [
            ...quotaBindings,
            Object.freeze({ uploadId: item.uploadId, sourceBytes }),
          ]
          attachUploads.push(Object.freeze({ item, upload }))
        }
      } catch {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Upload source is unavailable"
        )
      }

      const reorderedPositions = new Map(
        (delta.reorder ?? []).map((item) => [item.referenceId, item.displayOrder])
      )
      const candidate = validateOrderedBindings([
        ...kept.map((state) => {
          const binding = bindingFromActiveState(state)
          return Object.freeze({
            ...binding,
            displayOrder:
              reorderedPositions.get(state.reference.referenceId) ??
              binding.displayOrder,
          })
        }),
        ...attachUploads.map(({ item, upload }) =>
          Object.freeze({
            uploadId: upload.uploadId,
            governanceEpoch: upload.governanceEpoch,
            displayOrder: item.displayOrder,
            ...(normalizeServiceMediaAltText(item.altText) === null
              ? {}
              : { altText: normalizeServiceMediaAltText(item.altText)! }),
          })
        ),
      ])
      if (!candidate.ok || !bindingsMatch(candidate.value, ordered.value)) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Service media binding delta is inconsistent"
        )
      }

      const detachedReferenceIds: string[] = []
      for (const item of delta.detach) {
        const state = current.find(
          (candidateState) =>
            candidateState.reference.referenceId === item.referenceId
        )!
        const detachResult = await repository.detachUploadReference(context, {
          uploadId: state.upload.uploadId,
          expectedUploadVersion: state.upload.version,
          referenceId: item.referenceId,
          expectedReferenceVersion: item.expectedReferenceVersion,
          idempotencyKey: item.idempotencyKey,
        })
        if (!detachResult.ok) return detachResult
        detachedReferenceIds.push(item.referenceId)
      }

      const attachedReferenceIds: string[] = []
      for (const { item } of attachUploads) {
        const currentUpload = await repository.readOwnerUploadRoot(
          context,
          item.uploadId
        )
        if (!currentUpload.ok) return currentUpload
        if (!currentUpload.value) {
          return repositoryFailure("STATE_CONFLICT", "Upload not found")
        }
        const decisionsResult = item.bindingEvidence
          ? await repository.readOwnerUploadDecisions(context, item.uploadId)
          : null
        if (decisionsResult && !decisionsResult.ok) return decisionsResult
        if (item.bindingEvidence) {
          const validated = validateFinalizedServiceMediaUpload({
            upload: currentUpload.value,
            decisions: decisionsResult!.value,
          })
          if (
            !validated.ok ||
            validated.bindingEvidence.sourceManifestDigest !==
              item.bindingEvidence.sourceManifestDigest ||
            validated.bindingEvidence.governanceSealDigest !==
              item.bindingEvidence.governanceSealDigest ||
            validated.bindingEvidence.targetSetDigest !==
              item.bindingEvidence.targetSetDigest ||
            validated.bindingEvidence.governanceEpoch !==
              item.bindingEvidence.governanceEpoch
          ) {
            return repositoryFailure(
              "STATE_CONFLICT",
              "Upload governance authority denied"
            )
          }
        }
        const referenceId = randomUUID()
        const attachResult = await repository.attachUploadReference(context, {
          uploadId: item.uploadId,
          expectedUploadVersion: currentUpload.value.version,
          referenceId,
          referenceType: "PARENT_BINDING",
          resourceVersion: parentAuthority.parentVersion,
          subjectType: "service_gig",
          subjectId: service.serviceId,
          subjectVersion: parentAuthority.parentVersion,
          displayOrder: item.displayOrder,
          governanceEpoch:
            item.bindingEvidence?.governanceEpoch ??
            currentUpload.value.governanceEpoch,
          altText: normalizeServiceMediaAltText(item.altText),
          ...(item.bindingEvidence
            ? {
                sourceManifestDigest: item.bindingEvidence.sourceManifestDigest,
                governanceSealDigest: item.bindingEvidence.governanceSealDigest,
                targetSetDigest: item.bindingEvidence.targetSetDigest,
              }
            : {}),
          idempotencyKey: item.idempotencyKey,
        })
        if (!attachResult.ok) return attachResult
        attachedReferenceIds.push(referenceId)
      }

      for (const item of delta.reorder ?? []) {
        const reorderResult = await repository.reorderUploadReferences(
          context,
          {
            uploadId: item.uploadId,
            expectedUploadVersion: item.expectedUploadVersion,
            referenceId: item.referenceId,
            expectedReferenceVersion: item.expectedReferenceVersion,
            displayOrder: item.displayOrder,
            idempotencyKey: item.idempotencyKey,
          }
        )
        if (!reorderResult.ok) return reorderResult
      }

      return repositorySuccess(
        Object.freeze({
          serviceId: service.serviceId,
          serviceVersion: service.version,
          parentVersion: parentAuthority.parentVersion,
          parentAuthorityDigest: parentAuthority.authorityDigest,
          attachedReferenceIds: Object.freeze(attachedReferenceIds),
          detachedReferenceIds: Object.freeze(detachedReferenceIds),
        })
      )
    },
  })
}
