import { createHash } from "node:crypto"

import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import { mapUploadDecisionToDocument } from "@/lib/db/repositories/upload-decision-document"
import { mapUploadRecordToDocument } from "@/lib/db/repositories/upload-document"
import {
  mapUploadReferenceDocumentToRecord,
  mapUploadReferenceToDocument,
} from "@/lib/db/repositories/upload-reference-document"
import {
  digestDecisionSet,
  digestReferenceSet,
  digestUploadDecisionCommand,
  digestUploadIdempotencyKey,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_SCHEMA_VERSION_V7,
  type UploadDecision,
  type UploadObjectManifest,
  type UploadRecordV7,
} from "@/lib/uploads/contracts"
import { createUploadGovernanceSeal } from "@/lib/uploads/governance"
import {
  computeServiceMediaVariantTransformAuthority,
  createFakeTestImageSafetyEvidence,
  createFakeTestMalwareEvidence,
  digestGovernanceClaimReceipt,
  digestImmutableObjectProof,
  digestNormalizedGovernanceEvidence,
  digestServiceMediaTargetManifestV2,
  digestServiceMediaTargetSetV2,
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  serviceMediaTransformParametersDigest,
  type ImmutableObjectProofV1,
  type NormalizedGovernanceDecisionEvidenceV1,
  type UploadTargetObjectManifestV2,
  type UploadTargetSetV2,
} from "@/lib/uploads/governance-work"
import { createUploadObjectManifest } from "@/lib/uploads/manifest"
import {
  getApprovedUploadPurposePolicy,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
} from "@/lib/uploads/policy"
import {
  createInitialUploadRetention,
  createInitialUploadRetentionClocks,
  getApprovedUploadRetentionPolicy,
} from "@/lib/uploads/retention"
import { deriveServiceMediaParentAuthority } from "@/lib/uploads/service-media-parent-authority"
import type { Db } from "mongodb"

export const P5B1_MEDIA_A_UPLOAD_ID =
  "21000000-0000-4000-8000-000000000001"
export const P5B1_MEDIA_B_UPLOAD_ID =
  "22000000-0000-4000-8000-000000000001"
export const P5B1_MEDIA_A_REFERENCE_ID =
  "21000000-0000-4000-8000-000000000002"
export const P5B1_MEDIA_B_REFERENCE_ID =
  "22000000-0000-4000-8000-000000000002"

export const P5B1_MEDIA_A_WEBP_BYTES = Buffer.from(
  "UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAfQuUqUtv+BiOh/AAA=",
  "base64"
)

export const P5B1_MEDIA_B_WEBP_BYTES = Buffer.from(
  "UklGRh4AAABXRUJQVlA4TBEAAAAvAUAAAAfQpXY3p/+BiOh/AAA=",
  "base64"
)

export type P5B1GovernedMediaSeed = Readonly<{
  uploadId: string
  referenceId: string
  body: Buffer
  objectReads: readonly Readonly<{
    storageProvider: "TEST_FAKE"
    objectKey: string
    objectVersion: string
    checksumDigest: string
    body: Buffer
  }>[]
}>

type MediaSlot = "a" | "b"

function fixtureId(slot: MediaSlot, serial: number): string {
  const prefix = slot === "a" ? "21000000" : "22000000"
  return `${prefix}-0000-4000-8000-${String(serial).padStart(12, "0")}`
}

function withEvidenceDigest<T extends NormalizedGovernanceDecisionEvidenceV1>(
  envelope: T
): T {
  const evidenceDigest = digestNormalizedGovernanceEvidence(envelope)
  return Object.freeze({
    ...envelope,
    evidence: Object.freeze({ ...envelope.evidence, evidenceDigest }),
  }) as T
}

function createSource(slot: MediaSlot, now: Date): UploadObjectManifest {
  const result = createUploadObjectManifest({
    manifestId: fixtureId(slot, 3),
    storageProvider: "TEST_FAKE",
    objectKey: `quarantine/p5b1-${slot}.webp`,
    objectVersion: `source-${slot}-v1`,
    checksumDigest: (slot === "a" ? "a" : "b").repeat(64),
    actualSizeBytes: 1024,
    detectedMimeType: "image/webp",
    bindingPolicyId: "test-binding",
    bindingPolicyVersion: "v1",
    boundAt: now,
  })
  if (!result.ok) throw new Error("P5B1 synthetic source manifest invalid")
  return result.value
}

function createTargetSet(
  slot: MediaSlot,
  source: UploadObjectManifest,
  body: Buffer,
  now: Date
): UploadTargetSetV2 {
  const checksum = createHash("sha256").update(body).digest("hex")
  const targets = SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((exact, index) => {
    const authority = computeServiceMediaVariantTransformAuthority(source, exact)
    const objectKey = `p5b1/${slot}/${exact.variant.toLowerCase()}.webp`
    const objectVersion = `p5b1-${slot}-${exact.variant.toLowerCase()}-v1`
    const proofFacts = Object.freeze({
      schemaVersion: 1 as const,
      storageProvider: "TEST_FAKE" as const,
      logicalBucketCode: "public_derivative" as const,
      objectIdentityDigest: (slot === "a" ? "c" : "d").repeat(64),
      applicationObjectVersion: objectVersion,
      storageEntityTag: `etag-p5b1-${slot}-${index}`,
      exactSizeBytes: body.byteLength,
      sha256: checksum,
      contentType: "image/webp" as const,
      sourceManifestDigest: source.manifestDigest,
      transformParametersDigest: serviceMediaTransformParametersDigest(
        exact.variant
      ),
      variantTransformAuthorityDigest: authority,
      technicalVariant: exact.variant,
      targetMaximumWidth: exact.targetMaximumWidth,
      conditionalCreate: true as const,
      postWriteReadVerified: true as const,
      verifiedAt: now,
    })
    const proof: ImmutableObjectProofV1 = Object.freeze({
      ...proofFacts,
      proofDigest: digestImmutableObjectProof(proofFacts),
    })
    const facts = Object.freeze({
      schemaVersion: 2 as const,
      manifestId: fixtureId(slot, 4 + index),
      role: "PUBLIC_DERIVATIVE" as const,
      variant: exact.variant,
      storageProvider: "TEST_FAKE" as const,
      bucketCode: "public_derivative" as const,
      objectKey,
      objectVersion,
      checksumAlgorithm: "sha256" as const,
      checksumDigest: checksum,
      actualSizeBytes: body.byteLength,
      detectedMimeType: "image/webp" as const,
      sourceManifestDigest: source.manifestDigest,
      relationshipType:
        exact.variant === "THUMBNAIL"
          ? ("THUMBNAIL_DERIVATIVE" as const)
          : ("SANITIZED_DERIVATIVE" as const),
      transformPolicyId: "service-media-derivatives-v1",
      transformPolicyVersion: "v1",
      transformParametersDigest: serviceMediaTransformParametersDigest(
        exact.variant
      ),
      bindingPolicyId: "service-media-derivative-bind-v1",
      bindingPolicyVersion: "v1",
      boundAtIso: now.toISOString(),
      targetMaximumWidth: exact.targetMaximumWidth,
      variantTransformAuthorityDigest: authority,
      immutableObjectProof: proof,
    })
    return Object.freeze({
      ...facts,
      manifestDigest: digestServiceMediaTargetManifestV2(facts),
    }) as UploadTargetObjectManifestV2
  })
  return Object.freeze({
    schemaVersion: 2,
    sourceManifestDigest: source.manifestDigest,
    targetCount: 3,
    targetSetDigest: digestServiceMediaTargetSetV2({
      sourceManifestDigest: source.manifestDigest,
      transformPolicyId: "service-media-derivatives-v1",
      transformPolicyVersion: "v1",
      targets,
    }),
    targets: Object.freeze(targets),
  })
}

function createDecisions(
  slot: MediaSlot,
  uploadId: string,
  source: UploadObjectManifest,
  now: Date
): readonly UploadDecision[] {
  const malwareAttemptId = fixtureId(slot, 8)
  const malwareLeaseId = fixtureId(slot, 9)
  const { evidenceDigest: ignored, ...malwareFacts } =
    createFakeTestMalwareEvidence({
      source,
      attemptId: malwareAttemptId,
      leaseId: malwareLeaseId,
      leaseOwnerId: `p5b1-malware-${slot}`,
      claimReceiptDigest: "c".repeat(64),
      rootVersionAtClaim: 10,
      governanceEpochAtClaim: 0,
      scanPolicyDigest: "d".repeat(64),
      observedAt: now,
    })
  void ignored
  const malwareEvidence = withEvidenceDigest({
    kind: "MALWARE_RESULT",
    evidence: Object.freeze({
      ...malwareFacts,
      evidenceDigest: "0".repeat(64),
    }),
  })
  const decisions: UploadDecision[] = [
    Object.freeze({
      decisionId: fixtureId(slot, 10),
      uploadId,
      sourceManifestDigest: source.manifestDigest,
      decisionType: "MALWARE_SCAN",
      decisionSource: "SCANNER",
      result: "SAFE",
      publicReasonCode: "UPLOAD_PENDING",
      internalReasonCode: "MALWARE_SAFE",
      providerCode: malwareEvidence.evidence.providerCode,
      providerEventDigest: null,
      policyId: malwareEvidence.evidence.scanPolicyId,
      policyVersion: malwareEvidence.evidence.scanPolicyVersion,
      scanAttemptId: malwareAttemptId,
      scanLeaseId: malwareLeaseId,
      requestId: `p5b1_${slot}_request`,
      correlationId: `p5b1_${slot}_correlation`,
      evidenceRef: `scan:${malwareAttemptId}`,
      idempotencyKeyDigest: digestUploadIdempotencyKey(
        `decision:${uploadId}:malware`,
        `p5b1-${slot}-malware`
      ),
      commandDigest: digestUploadDecisionCommand({ stage: "MALWARE_SCAN" }),
      expectedUploadVersion: 10,
      acceptedUploadVersion: 11,
      acceptedOrder: 1,
      governanceEpoch: 1,
      createdAt: now,
      normalizedEvidence: malwareEvidence,
      normalizedEvidenceDigest: malwareEvidence.evidence.evidenceDigest,
    }),
  ]

  for (const [offset, stage] of (
    ["MEDIA_INTEGRITY", "IMAGE_SAFETY", "CONTENT_MODERATION"] as const
  ).entries()) {
    const decisionIndex = offset + 2
    const workId = fixtureId(slot, 10 + decisionIndex * 3)
    const attemptId = fixtureId(slot, 11 + decisionIndex * 3)
    const leaseId = fixtureId(slot, 12 + decisionIndex * 3)
    const expectedRootVersion = 10 + decisionIndex
    const providerCode =
      stage === "MEDIA_INTEGRITY"
        ? P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY.engineCode
        : stage === "IMAGE_SAFETY"
          ? P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY.providerCode
          : P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION.providerCode
    const policyId =
      stage === "MEDIA_INTEGRITY"
        ? "service-media-integrity-v1"
        : stage === "IMAGE_SAFETY"
          ? P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY.policyId
          : P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION.policyId
    const claimFacts = Object.freeze({
      schemaVersion: 1 as const,
      workId,
      uploadId,
      stage,
      expectedWorkVersion: 1,
      claimedWorkVersion: 2,
      expectedRootVersion,
      rootVersionAtClaim: expectedRootVersion,
      governanceEpochAtClaim: decisionIndex,
      sourceManifestDigest: source.manifestDigest,
      sourceObjectVersion: source.objectVersion,
      sourceSha256: source.checksumDigest,
      sourceSizeBytes: source.actualSizeBytes,
      policyId,
      policyVersion: "v1",
      policyDigest:
        stage === "MEDIA_INTEGRITY"
          ? SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST
          : `${decisionIndex}`.repeat(64),
      providerCode,
      attemptId,
      leaseId,
      leaseOwnerId: `p5b1-${slot}-worker-${decisionIndex}`,
      attemptNumber: 1,
      workerPrincipalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
      claimedAt: now,
      expiresAt: new Date(now.getTime() + 300_000),
    })
    const claim = Object.freeze({
      ...claimFacts,
      claimReceiptDigest: digestGovernanceClaimReceipt(claimFacts),
    })
    const envelope =
      stage === "MEDIA_INTEGRITY"
        ? withEvidenceDigest({
            kind: "MEDIA_INTEGRITY_SAFE",
            evidence: {
              schemaVersion: 1,
              decisionType: "MEDIA_INTEGRITY",
              engineAuthorityClass: "TEST_FAKE",
              engineCode: providerCode,
              engineContractVersion:
                P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY
                  .engineContractVersion,
              workId,
              workVersionAtClaim: 2,
              attemptId,
              leaseId,
              leaseOwnerId: claim.leaseOwnerId,
              claimReceiptDigest: claim.claimReceiptDigest,
              rootVersionAtClaim: expectedRootVersion,
              governanceEpochAtClaim: decisionIndex,
              sourceManifestDigest: source.manifestDigest,
              sourceObjectVersion: source.objectVersion,
              sourceSha256: source.checksumDigest,
              sourceSizeBytes: source.actualSizeBytes,
              detectedMimeType: "image/webp",
              orientedWidth: 2,
              orientedHeight: 2,
              decodedPixels: 4,
              frameCount: 1,
              hasAlpha: false,
              byteParserPolicyId: "service-media-container-v1",
              byteParserPolicyVersion: "v1",
              decoderPolicyId: "service-media-integrity-v1",
              decoderPolicyVersion: "v1",
              decoderPolicyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
              decoderFingerprintDigest: "8".repeat(64),
              observedAt: now,
              evidenceDigest: "0".repeat(64),
            },
          })
        : stage === "IMAGE_SAFETY"
          ? (() => {
              const { evidenceDigest: ignoredImage, ...imageFacts } =
                createFakeTestImageSafetyEvidence({
                  source,
                  workId,
                  workVersionAtClaim: 2,
                  attemptId,
                  leaseId,
                  leaseOwnerId: claim.leaseOwnerId,
                  claimReceiptDigest: claim.claimReceiptDigest,
                  rootVersionAtClaim: expectedRootVersion,
                  governanceEpochAtClaim: decisionIndex,
                  policyDigest: `${decisionIndex}`.repeat(64),
                  observedAt: now,
                })
              void ignoredImage
              return withEvidenceDigest({
                kind: "EXTERNAL_POLICY_RESULT",
                evidence: Object.freeze({
                  ...imageFacts,
                  evidenceDigest: "0".repeat(64),
                }),
              })
            })()
          : withEvidenceDigest({
              kind: "EXTERNAL_POLICY_RESULT",
              evidence: {
                schemaVersion: 1,
                decisionType: "CONTENT_MODERATION",
                providerAuthorityClass: "TEST_FAKE",
                providerCode,
                providerContractVersion:
                  P3_2A_FAKE_PROVIDER_REGISTRY.CONTENT_MODERATION
                    .providerContractVersion,
                workId,
                workVersionAtClaim: 2,
                attemptId,
                leaseId,
                leaseOwnerId: claim.leaseOwnerId,
                claimReceiptDigest: claim.claimReceiptDigest,
                rootVersionAtClaim: expectedRootVersion,
                governanceEpochAtClaim: decisionIndex,
                sourceManifestDigest: source.manifestDigest,
                sourceObjectVersion: source.objectVersion,
                sourceSha256: source.checksumDigest,
                sourceSizeBytes: source.actualSizeBytes,
                policyId,
                policyVersion: "v1",
                policyDigest: `${decisionIndex}`.repeat(64),
                result: "SAFE",
                normalizedOutcomeCode: "TEST_FAKE_SAFE",
                normalizedScore: null,
                observedAt: now,
                evidenceDigest: "0".repeat(64),
              },
            })
    decisions.push(
      Object.freeze({
        decisionId: fixtureId(slot, 25 + decisionIndex),
        uploadId,
        sourceManifestDigest: source.manifestDigest,
        decisionType: stage,
        decisionSource:
          stage === "MEDIA_INTEGRITY" ? "GOVERNANCE" : "MODERATOR",
        result: "SAFE",
        publicReasonCode: "UPLOAD_PENDING",
        internalReasonCode: `${stage}_SAFE`,
        providerCode,
        providerEventDigest: null,
        policyId,
        policyVersion: "v1",
        scanAttemptId: null,
        scanLeaseId: null,
        requestId: `p5b1_${slot}_request`,
        correlationId: `p5b1_${slot}_correlation`,
        evidenceRef: `gw:${workId}:${attemptId}`,
        idempotencyKeyDigest: digestUploadIdempotencyKey(
          `decision:${uploadId}:${stage}`,
          `p5b1-${slot}-${stage}`
        ),
        commandDigest: digestUploadDecisionCommand({ stage }),
        expectedUploadVersion: expectedRootVersion,
        acceptedUploadVersion: expectedRootVersion + 1,
        acceptedOrder: decisionIndex,
        governanceEpoch: decisionIndex,
        createdAt: now,
        normalizedEvidence: envelope,
        normalizedEvidenceDigest: envelope.evidence.evidenceDigest,
      })
    )
  }
  return Object.freeze(decisions)
}

function commandEvidence() {
  return Object.freeze({
    idempotencyKeyDigest: "a".repeat(64),
    commandDigest: "b".repeat(64),
    resultVersion: 1,
    resultingRootVersion: 2,
    resultingEpoch: 1,
  })
}

export async function seedP5B1GovernedMedia(
  db: Db,
  head: ServiceGigHeadRecord,
  slot: MediaSlot
): Promise<P5B1GovernedMediaSeed> {
  const uploadId =
    slot === "a" ? P5B1_MEDIA_A_UPLOAD_ID : P5B1_MEDIA_B_UPLOAD_ID
  const referenceId =
    slot === "a" ? P5B1_MEDIA_A_REFERENCE_ID : P5B1_MEDIA_B_REFERENCE_ID
  const body =
    slot === "a" ? P5B1_MEDIA_A_WEBP_BYTES : P5B1_MEDIA_B_WEBP_BYTES
  const now = new Date(head.updatedAt.getTime())
  const source = createSource(slot, now)
  const targetSet = createTargetSet(slot, source, body, now)
  const decisions = createDecisions(slot, uploadId, source, now)
  const purposePolicy = getApprovedUploadPurposePolicy("service_media")
  const retentionPolicy = getApprovedUploadRetentionPolicy("service_media")
  if (!purposePolicy || !retentionPolicy) {
    throw new Error("P5B1 media policy unavailable")
  }
  const decisionSetDigest = digestDecisionSet(decisions)
  const parentAuthorityDigest = deriveServiceMediaParentAuthority(head).authorityDigest
  const base = {
    uploadId,
    ownerUserId: head.ownerUserId,
    purpose: "service_media" as const,
    parentType: "service_gig" as const,
    parentId: head.serviceId,
    parentVersion: 1,
    parentRelationship: "OWNER" as const,
    parentAuthorityDigest,
    maximumExposure: "public-derivative" as const,
    exposureClass: "public-derivative" as const,
    purposePolicyVersion: purposePolicy.policyVersion,
    purposePolicyDigest: purposePolicy.policyDigest,
    governancePolicyVersion: purposePolicy.governancePolicyVersion,
    state: "APPROVED" as const,
    version: 16,
    clientMetadata: Object.freeze({
      filename: `p5b1-${slot}.webp`,
      declaredMimeType: "image/webp",
      declaredSizeBytes: source.actualSizeBytes,
      declaredSha256: source.checksumDigest,
    }),
    authoritativeMetadata: Object.freeze({
      detectedMimeType: "image/webp" as const,
      actualSizeBytes: source.actualSizeBytes,
      sha256: source.checksumDigest,
    }),
    sourceManifest: source,
    targetSet,
    scanAttemptNumber: 0,
    currentScanAttempt: null,
    intentExpiresAt: new Date(now.getTime() + 60_000),
    expiredAt: null,
    nextAttemptAt: null,
    intentIdempotencyKeyDigest: "a".repeat(64),
    intentCommandDigest: "b".repeat(64),
    intentResultVersion: 1,
    requestId: `p5b1_${slot}_request`,
    correlationId: `p5b1_${slot}_correlation`,
    publicReasonCode: null,
    governanceEpoch: 4,
    acceptedOrderWatermark: 4,
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: decisionSetDigest,
    governanceSealStatus: "NONE" as const,
    governanceSeal: null,
    referenceEpoch: 1,
    activeReferenceCount: 1,
    activeReferenceSetDigest: "c".repeat(64),
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    deliveryFence: 0,
    deletionReceiptId: null,
    deletionReceiptDigest: null,
    createdAt: now,
    updatedAt: now,
    retention: createInitialUploadRetention(retentionPolicy),
    ...createInitialUploadRetentionClocks(),
    malwareScheduleOriginAt: now,
    scanAttemptReceipts: Object.freeze([]),
    firstRejectedAt: null,
  }
  const seal = createUploadGovernanceSeal(
    base as unknown as Parameters<typeof createUploadGovernanceSeal>[0],
    decisions,
    now
  )
  if (!seal) throw new Error("P5B1 media governance seal unavailable")
  const approved = {
    ...base,
    schemaVersion: UPLOAD_SCHEMA_VERSION_V7,
    state: "FINALIZED" as const,
    governanceSealStatus: "CURRENT" as const,
    governanceSeal: seal,
  }
  const reference = mapUploadReferenceDocumentToRecord({
    _id: referenceId,
    schemaVersion: 3,
    uploadId,
    ownerUserId: head.ownerUserId,
    purposeCode: "service_media",
    referenceType: "PARENT_BINDING",
    resourceType: "service_gig",
    resourceId: head.serviceId,
    resourceVersion: 1,
    subjectType: "service_gig",
    subjectId: head.serviceId,
    subjectVersion: 1,
    displayOrder: 0,
    governanceEpoch: approved.governanceEpoch,
    altText: slot === "a" ? "Blue governed media proof" : "Red governed media proof",
    sourceManifestDigest: source.manifestDigest,
    governanceSealDigest: seal.sealDigest,
    targetSetDigest: targetSet.targetSetDigest,
    lastOrderCommand: null,
    state: "ACTIVE",
    version: 1,
    attachedAt: now,
    detachedAt: null,
    attachCommand: commandEvidence(),
    detachCommand: null,
  })
  const root: UploadRecordV7 = Object.freeze({
    ...approved,
    activeReferenceSetDigest: digestReferenceSet([reference]),
  }) as UploadRecordV7

  await db
    .collection<{ _id: string }>("uploads")
    .insertOne(mapUploadRecordToDocument(root))
  await db
    .collection<{ _id: string }>("upload_references")
    .insertOne(mapUploadReferenceToDocument(reference))
  await db
    .collection<{ _id: string }>("upload_decisions")
    .insertMany(decisions.map(mapUploadDecisionToDocument))

  return Object.freeze({
    uploadId,
    referenceId,
    body,
    objectReads: Object.freeze(
      targetSet.targets.map((target) =>
        Object.freeze({
          storageProvider: "TEST_FAKE" as const,
          objectKey: target.objectKey,
          objectVersion: target.objectVersion,
          checksumDigest: target.checksumDigest,
          body,
        })
      )
    ),
  })
}
