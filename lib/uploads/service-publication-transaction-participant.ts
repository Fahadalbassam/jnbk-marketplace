import "server-only"

import { rethrowMongoTransactionControlError } from "@/lib/db/repositories/insert-error"
import {
  assertTransactionalRepositoryContext,
  repositoryFailure,
  repositorySuccess,
  type RepositoryResult,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import type { PersistedServicePublicationRecord } from "@/lib/db/repositories/service-publication-document"
import {
  isUploadReferenceV3ForReadiness,
  mapUploadReferenceToDocument,
} from "@/lib/db/repositories/upload-reference-document"
import type { UploadRepository } from "@/lib/db/repositories/upload.repository"
import { normalizePublicationMediaFreezeV2 } from "@/lib/domain/services/gigs/snapshot-authorities"
import type { ServiceGigPublicationMediaFreezeV2 } from "@/lib/domain/services/gigs/types"
import {
  publicationEvidenceDigest,
  type PublicationBindingProof,
  type PublicationEvidence,
  type PublicationRootProof,
} from "@/lib/services/gigs/service-publication-reconciliation"
import {
  digestReferenceSet,
  digestUploadPublicBindingMediaAuthorityV4,
  digestUploadPublicBindingMediaFreezeCoreV4,
} from "@/lib/uploads/canonical"
import type {
  PersistedUploadReferenceRecord,
  UploadDecision,
  UploadPublicBindingMediaAuthorityV4,
  UploadPublicBindingMediaFreezeCoreV4,
  UploadPublicBindingReferenceV4,
  UploadPublicBindingTargetIdentitiesV4,
  UploadRecord,
  UploadRecordV7,
} from "@/lib/uploads/contracts"
import { effectiveUploadDecisions } from "@/lib/uploads/governance"
import { applyUploadRetentionEvent } from "@/lib/uploads/retention"
import { resolveCurrentServiceMediaGovernanceEvidence } from "@/lib/uploads/service-media-governance-evidence"
import { deriveServiceMediaParentAuthority } from "@/lib/uploads/service-media-parent-authority"
import { isDeepStrictEqual } from "node:util"

export type PublicationMediaRoot = Readonly<{
  root: UploadRecordV7
  references: readonly PersistedUploadReferenceRecord[]
  decisions: readonly UploadDecision[]
}>
export type PublicationMediaState = Readonly<{
  roots: readonly PublicationMediaRoot[]
  formerBindings: readonly UploadPublicBindingReferenceV4[]
  candidateBindings: readonly UploadPublicBindingReferenceV4[]
}>
export type PublicationMediaDelta = Readonly<{
  before: UploadRecordV7
  after: UploadRecordV7
  attached: UploadPublicBindingReferenceV4 | null
  detached: UploadPublicBindingReferenceV4 | null
  attachAuditId: string | null
  detachAuditId: string | null
}>

const preparedPublicationDeltas = new WeakMap<
  PublicationMediaDelta,
  Readonly<{
    attempt: TransactionalRepositoryContext["transactionAttemptIdentity"]
    actor: string
    serviceId: string
    publicationId: string
    formerPublicationId: string | null
    commandDigest: string
    trustedAt: number
    deltaDigest: string
  }>
>()

/** No caller can mint this proof: only successful current-governance preparation registers it. */
export function consumePreparedPublicationMediaDelta(
  context: TransactionalRepositoryContext,
  input: Readonly<{
    delta: PublicationMediaDelta
    head: ServiceGigHeadRecord
    publicationId: string
    formerPublicationId: string | null
    commandDigest: string
    trustedAt: Date
  }>
): void {
  const proof = preparedPublicationDeltas.get(input.delta)
  preparedPublicationDeltas.delete(input.delta)
  if (
    !proof ||
    proof.attempt !== context.transactionAttemptIdentity ||
    proof.actor !== context.actorUserId ||
    proof.serviceId !== input.head.serviceId ||
    proof.publicationId !== input.publicationId ||
    proof.formerPublicationId !== input.formerPublicationId ||
    proof.commandDigest !== input.commandDigest ||
    proof.trustedAt !== input.trustedAt.getTime() ||
    proof.deltaDigest !== publicationEvidenceDigest(input.delta)
  ) {
    throw new TypeError(
      "Publication participant proof is invalid or already consumed"
    )
  }
}

export function publicationMediaProof(state: PublicationMediaState): Readonly<{
  roots: readonly PublicationRootProof[]
  bindings: readonly PublicationBindingProof[]
}> {
  return {
    roots: state.roots.map(({ root }) => ({
      uploadId: root.uploadId,
      version: root.version,
      referenceEpoch: root.referenceEpoch,
      activeReferenceCount: root.activeReferenceCount,
      activeReferenceSetDigest: `sha256:${root.activeReferenceSetDigest}`,
      digest: publicationEvidenceDigest(root),
      auditAuthorityDigest: publicationEvidenceDigest({
        sourceManifestDigest: root.sourceManifest?.manifestDigest ?? null,
        targetSetDigest: root.targetSet.targetSetDigest,
        governanceEpoch: root.governanceEpoch,
        holdEpoch: root.holdEpoch,
        activeHoldCount: root.activeHoldCount,
        deletionReceiptDigest: root.deletionReceiptDigest,
      }),
    })),
    bindings: [...state.formerBindings, ...state.candidateBindings].map(
      (b) => ({
        uploadId: b.uploadId,
        referenceId: b.referenceId,
        publicationId: b.subjectId,
        version: b.version,
        state: b.state,
        digest: publicationEvidenceDigest(b),
      })
    ),
  }
}

function coreOf(
  reference: UploadPublicBindingReferenceV4
): UploadPublicBindingMediaFreezeCoreV4 {
  const {
    schemaVersion,
    lastOrderCommand,
    state,
    version,
    attachedAt,
    detachedAt,
    attachCommand,
    detachCommand,
    mediaFreezeCoreDigest,
    ...core
  } = reference
  void [
    schemaVersion,
    lastOrderCommand,
    state,
    version,
    attachedAt,
    detachedAt,
    attachCommand,
    detachCommand,
    mediaFreezeCoreDigest,
  ]
  return core
}

/** One participant owns every root/reference delta and freezes only final tuples. */
export class ServicePublicationTransactionParticipant {
  constructor(
    private readonly uploads: Pick<
      UploadRepository,
      | "readPublicationMediaState"
      | "applyPublicationMediaDelta"
      | "readPublicationUploadAudits"
    >
  ) {}

  read(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      head: ServiceGigHeadRecord
      former: PersistedServicePublicationRecord | null
      publicationId: string
      publicationRevision?: number
      reservedReferenceIds?: readonly string[]
      affectedUploadIds?: readonly string[]
      historical?: boolean
    }>
  ) {
    return this.uploads.readPublicationMediaState(context, input)
  }

  audits(
    context: TransactionalRepositoryContext,
    input: Parameters<UploadRepository["readPublicationUploadAudits"]>[1]
  ) {
    return this.uploads.readPublicationUploadAudits(context, input)
  }

  async apply(
    context: TransactionalRepositoryContext,
    input: Readonly<{
      head: ServiceGigHeadRecord
      former: PersistedServicePublicationRecord | null
      publicationId: string
      evidence: PublicationEvidence
      commandDigest: string
      keyFingerprint: string
      allowTestAuthority: boolean
      zeroMediaOnly: boolean
    }>
  ): Promise<RepositoryResult<readonly ServiceGigPublicationMediaFreezeV2[]>> {
    assertTransactionalRepositoryContext(context)
    const read = await this.read(context, {
      ...input,
      reservedReferenceIds: input.evidence.reservedBindings.map(
        (b) => b.referenceId
      ),
    })
    if (!read.ok) return read
    try {
      const state = read.value
      if (
        state.candidateBindings.length !== 0 ||
        (input.zeroMediaOnly && input.head.content.mediaUploadIds.length !== 0)
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Candidate publication media is not pristine"
        )
      }
      const proof = publicationMediaProof(state)
      const sortRoots = (items: readonly PublicationRootProof[]) =>
        [...items].sort((a, b) => a.uploadId.localeCompare(b.uploadId))
      const sortBindings = (items: readonly PublicationBindingProof[]) =>
        [...items].sort((a, b) => a.referenceId.localeCompare(b.referenceId))
      if (
        !isDeepStrictEqual(
          sortRoots(proof.roots),
          input.evidence.baseline.roots
        ) ||
        !isDeepStrictEqual(
          sortBindings(proof.bindings),
          input.evidence.baseline.bindings
        )
      ) {
        return repositoryFailure(
          "STATE_CONFLICT",
          "Publication media baseline changed"
        )
      }
      const formerMedia =
        input.former && "schemaVersion" in input.former.snapshot
          ? input.former.snapshot.snapshot.orderedMedia
          : []
      if (
        state.formerBindings.length !== formerMedia.length ||
        state.formerBindings.some((b) => {
          const frozen = formerMedia.find(
            (m) => m.core.referenceId === b.referenceId
          )
          return (
            !frozen ||
            !isDeepStrictEqual(coreOf(b), frozen.core) ||
            b.mediaFreezeCoreDigest !== frozen.mediaFreezeCoreDigest ||
            b.state !== "ACTIVE"
          )
        })
      )
        return repositoryFailure(
          "STATE_CONFLICT",
          "Former publication media lineage is incomplete"
        )
      const parent = deriveServiceMediaParentAuthority(input.head)
      const freezeInputs = new Map<
        string,
        Omit<ServiceGigPublicationMediaFreezeV2, "finalRoot">
      >()
      const deltas: PublicationMediaDelta[] = []
      for (const item of state.roots) {
        const { root } = item
        const reservation = input.evidence.reservedBindings.find(
          (b) => b.uploadId === root.uploadId
        )
        const former =
          state.formerBindings.find((b) => b.uploadId === root.uploadId) ?? null
        if (!reservation && !former)
          throw new TypeError("Extraneous publication root")
        const finalVersion = root.version + 1
        const finalEpoch = root.referenceEpoch + 1
        let attached: UploadPublicBindingReferenceV4 | null = null
        let decisions: readonly UploadDecision[] = []
        if (reservation) {
          const draft = item.references.find(
            (b) => b.referenceId === reservation.sourceReferenceId
          )
          if (
            !draft ||
            !isUploadReferenceV3ForReadiness(draft) ||
            draft.state !== "ACTIVE" ||
            draft.ownerUserId !== input.head.ownerUserId ||
            draft.resourceId !== input.head.serviceId ||
            draft.resourceVersion !== 1 ||
            draft.displayOrder !== reservation.displayOrder ||
            input.head.content.mediaUploadIds[reservation.displayOrder] !==
              root.uploadId
          )
            throw new TypeError("Draft media binding invalid")
          const effective = effectiveUploadDecisions(item.decisions)
          if (!effective) throw new TypeError("Decision history invalid")
          decisions = effective.effective
          const resolved = resolveCurrentServiceMediaGovernanceEvidence({
            uploadId: root.uploadId,
            expectedParentAuthorityDigest: parent.authorityDigest,
            expectedBinding: {
              sourceManifestDigest: draft.sourceManifestDigest!,
              governanceEpoch: draft.governanceEpoch!,
              governanceSealDigest: draft.governanceSealDigest!,
              targetSetDigest: draft.targetSetDigest!,
            },
            upload: root,
            decisions,
            referenceDisplayOrder: draft.displayOrder!,
            allowTestAuthority: input.allowTestAuthority,
          })
          if (!resolved.ok)
            return repositoryFailure(
              "STATE_CONFLICT",
              "Current publication media authority is invalid"
            )
          const facts = resolved.evidence
          const authority: UploadPublicBindingMediaAuthorityV4 = {
            uploadId: root.uploadId,
            ownerUserId: input.head.ownerUserId,
            purpose: "service_media",
            resourceType: "service_gig",
            resourceId: input.head.serviceId,
            resourceVersion: 1,
            parentAuthorityDigest: parent.authorityDigest,
            sourceReferenceId: draft.referenceId,
            sourceReferenceVersion: draft.version,
            sourceManifestId: facts.source.manifestId,
            sourceManifestDigest: facts.source.manifestDigest,
            sourceObjectVersion: facts.source.objectVersion,
            sourceSha256: facts.source.sha256,
            sourceSizeBytes: facts.source.sizeBytes,
            sourceDetectedMimeType: facts.source.detectedMimeType,
            governanceEpoch: root.governanceEpoch,
            governanceSealSchemaVersion: 3,
            governanceSealDigest: facts.governance.sealDigest,
            effectiveDecisionCount: 4,
            effectiveDecisionSetDigest:
              facts.governance.effectiveDecisionSetDigest,
            acceptedOrderWatermark: facts.governance.acceptedOrderWatermark,
            targetSetSchemaVersion: 2,
            targetSetDigest: facts.derivatives.targetSetDigest,
            targets: facts.derivatives.targets.map((t) => ({
              ...t,
              detectedMimeType: "image/webp",
            })) as unknown as UploadPublicBindingTargetIdentitiesV4,
            retentionAuthorityEpoch: root.retention.retentionAuthorityEpoch,
            holdEpoch: root.holdEpoch,
            activeHoldSetDigest: root.activeHoldSetDigest,
            deliveryFence: root.deliveryFence,
          }
          const core: UploadPublicBindingMediaFreezeCoreV4 = {
            ...authority,
            referenceId: reservation.referenceId,
            referenceType: "PUBLIC_BINDING",
            subjectType: "service_publication",
            subjectId: input.publicationId,
            subjectVersion: input.head.lastPublicationRevision + 1,
            displayOrder: reservation.displayOrder,
            altText: draft.altText,
            publicMediaRef: reservation.publicMediaRef,
            mediaAuthorityDigest:
              digestUploadPublicBindingMediaAuthorityV4(authority),
          }
          attached = {
            ...core,
            schemaVersion: 4,
            mediaFreezeCoreDigest:
              digestUploadPublicBindingMediaFreezeCoreV4(core),
            lastOrderCommand: null,
            state: "ACTIVE",
            version: 1,
            attachedAt: input.evidence.trustedAt,
            detachedAt: null,
            attachCommand: {
              idempotencyKeyDigest: input.keyFingerprint,
              commandDigest: input.commandDigest,
              resultVersion: 1,
              resultingRootVersion: finalVersion,
              resultingEpoch: finalEpoch,
            },
            detachCommand: null,
          }
          mapUploadReferenceToDocument(attached)
        }
        const detached: UploadPublicBindingReferenceV4 | null = former
          ? {
              ...former,
              state: "DETACHED",
              version: former.version + 1,
              detachedAt: input.evidence.trustedAt,
              detachCommand: {
                idempotencyKeyDigest: input.keyFingerprint,
                commandDigest: input.commandDigest,
                resultVersion: former.version + 1,
                resultingRootVersion: finalVersion,
                resultingEpoch: finalEpoch,
              },
            }
          : null
        if (detached) mapUploadReferenceToDocument(detached)
        const active = item.references.filter(
          (b) => b.state === "ACTIVE" && b.referenceId !== former?.referenceId
        )
        if (attached) active.push(attached)
        const after: UploadRecordV7 = {
          ...root,
          ...(root.activeReferenceCount > 0 && active.length === 0
            ? applyUploadRetentionEvent(
                root as unknown as UploadRecord,
                "LAST_REFERENCE_DETACHED",
                input.evidence.trustedAt
              )
            : {}),
          version: finalVersion,
          referenceEpoch: finalEpoch,
          activeReferenceCount: active.length,
          activeReferenceSetDigest: digestReferenceSet(active),
          updatedAt: input.evidence.trustedAt,
        }
        deltas.push({
          before: root,
          after,
          attached,
          detached,
          attachAuditId: reservation?.attachAuditId ?? null,
          detachAuditId: former
            ? (input.evidence.detachAudits.find(
                (a) => a.referenceId === former.referenceId
              )?.eventId ?? null)
            : null,
        })
        if (attached) {
          const core = coreOf(attached)
          const validated = normalizePublicationMediaFreezeV2({
            core,
            parentAuthorityVersion: input.head.version,
            sourceServiceVersion: input.head.version,
            publicBindingReferenceVersion: 1,
            mediaFreezeCoreDigest: attached.mediaFreezeCoreDigest,
            decisions: decisions.map((d) => ({
              decisionId: d.decisionId,
              decisionType: d.decisionType,
              result: d.result,
              decisionSource: d.decisionSource,
              policyId: d.policyId,
              policyVersion: d.policyVersion,
              sourceManifestDigest: d.sourceManifestDigest,
              attemptId: d.normalizedEvidence?.evidence.attemptId,
              leaseId: d.normalizedEvidence?.evidence.leaseId,
              governanceEpoch: d.governanceEpoch,
              acceptedOrder: d.acceptedOrder,
              acceptedUploadVersion: d.acceptedUploadVersion,
              normalizedEvidenceDigest: d.normalizedEvidenceDigest,
            })),
            finalRoot: {
              rootVersion: after.version,
              referenceEpoch: after.referenceEpoch,
              activeReferenceCount: after.activeReferenceCount,
              activeReferenceSetDigest: after.activeReferenceSetDigest,
            },
          })
          const { finalRoot, ...freezeInput } = validated
          void finalRoot
          freezeInputs.set(root.uploadId, freezeInput)
        }
      }
      const finalRoots = new Map<string, UploadRecordV7>()
      for (const delta of deltas) {
        preparedPublicationDeltas.set(delta, {
          attempt: context.transactionAttemptIdentity,
          actor: context.actorUserId,
          serviceId: input.head.serviceId,
          publicationId: input.publicationId,
          formerPublicationId: input.former?.publicationId ?? null,
          commandDigest: input.commandDigest,
          trustedAt: input.evidence.trustedAt.getTime(),
          deltaDigest: publicationEvidenceDigest(delta),
        })
        const result = await this.uploads.applyPublicationMediaDelta(context, {
          delta,
          head: input.head,
          publicationId: input.publicationId,
          formerPublicationId: input.former?.publicationId ?? null,
          commandDigest: input.commandDigest,
          trustedAt: input.evidence.trustedAt,
        })
        if (!result.ok) return result
        finalRoots.set(delta.before.uploadId, result.value)
      }
      return repositorySuccess(
        Object.freeze(
          input.head.content.mediaUploadIds.map((id) => {
            const freeze = freezeInputs.get(id)
            const root = finalRoots.get(id)
            if (!freeze || !root)
              throw new TypeError("Missing final media tuple")
            return normalizePublicationMediaFreezeV2({
              ...freeze,
              finalRoot: {
                rootVersion: root.version,
                referenceEpoch: root.referenceEpoch,
                activeReferenceCount: root.activeReferenceCount,
                activeReferenceSetDigest: root.activeReferenceSetDigest,
              },
            })
          })
        )
      )
    } catch (error) {
      rethrowMongoTransactionControlError(error)
      return repositoryFailure(
        "VALIDATION_FAILED",
        "Publication media participant rejected inconsistent evidence"
      )
    }
  }
}
