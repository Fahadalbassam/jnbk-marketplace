import { parseInternalUserId } from "@/lib/db/object-id"
import { repositorySuccess } from "@/lib/db/repositories/repository.types"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import type { PersistedServicePublicationRecord } from "@/lib/db/repositories/service-publication-document"
import { mapUploadDecisionToDocument } from "@/lib/db/repositories/upload-decision-document"
import {
  mapUploadDocumentToRecord,
  mapUploadRecordToDocument,
} from "@/lib/db/repositories/upload-document"
import {
  mapUploadReferenceDocumentToRecord,
  mapUploadReferenceToDocument,
} from "@/lib/db/repositories/upload-reference-document"
import { UploadRepository } from "@/lib/db/repositories/upload.repository"
import {
  parsePublicationEvidence,
  publicationEvidenceDigest,
} from "@/lib/services/gigs/service-publication-reconciliation"
import { parseUploadAuditDocument } from "@/lib/uploads/audit"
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
import {
  publicationMediaProof,
  ServicePublicationTransactionParticipant,
  type PublicationMediaDelta,
} from "@/lib/uploads/service-publication-transaction-participant"
import { createServiceGigHeadRecord } from "@/tests/unit/db/service-gig-test-fixtures"
import { createUploadTestHarness } from "@/tests/unit/db/upload-test-harness"
import type { Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

// Synthetic P3 governance evidence, using the existing TEST_FAKE builders only.

const OWNER_ID = parseInternalUserId("44444444-4444-4444-8444-444444444444")
const SERVICE_ID = "11111111-1111-4111-8111-111111111111"
const UPLOAD_ID = "22222222-2222-4222-8222-222222222222"

const REFERENCE_ID = "44444444-4444-4444-8444-444444444445"
const DIGEST_A = "a".repeat(64)
const DIGEST_B = "b".repeat(64)
const DIGEST_C = "c".repeat(64)
const DIGEST_D = "d".repeat(64)
const DIGEST_E = "e".repeat(64)
const PARENT_AUTHORITY_DIGEST = deriveServiceMediaParentAuthority(
  createServiceGigHeadRecord()
).authorityDigest
const NOW = new Date("2026-09-01T05:43:00.000Z")

const SOURCE: UploadObjectManifest = (() => {
  const result = createUploadObjectManifest({
    manifestId: "55555555-5555-4555-8555-555555555555",
    storageProvider: "TEST_FAKE",
    objectKey: "quarantine/service-media.webp",
    objectVersion: "source-v1",
    checksumDigest: DIGEST_B,
    actualSizeBytes: 1024,
    detectedMimeType: "image/webp",
    bindingPolicyId: "test-binding",
    bindingPolicyVersion: "v1",
    boundAt: NOW,
  })
  if (!result.ok) throw new Error("Synthetic source manifest invalid")
  return result.value
})()
function commandEvidence() {
  return Object.freeze({
    idempotencyKeyDigest: DIGEST_A,
    commandDigest: DIGEST_B,
    resultVersion: 1,
    resultingRootVersion: 2,
    resultingEpoch: 1,
  })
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

function fakeProof(
  variant: "THUMBNAIL" | "PREVIEW" | "PRIMARY",
  width: 480 | 960 | 1600,
  authorityDigest: string
): ImmutableObjectProofV1 {
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    storageProvider: "TEST_FAKE" as const,
    logicalBucketCode: "public_derivative" as const,
    objectIdentityDigest: DIGEST_D,
    applicationObjectVersion: `sha256-${variant}`,
    storageEntityTag: "etag-test",
    exactSizeBytes: 100,
    sha256: DIGEST_E,
    contentType: "image/webp" as const,
    sourceManifestDigest: SOURCE.manifestDigest,
    transformParametersDigest: serviceMediaTransformParametersDigest(variant),
    variantTransformAuthorityDigest: authorityDigest,
    technicalVariant: variant,
    targetMaximumWidth: width,
    conditionalCreate: true as const,
    postWriteReadVerified: true as const,
    verifiedAt: NOW,
  })
  return Object.freeze({
    ...facts,
    proofDigest: digestImmutableObjectProof(facts),
  })
}

function targetManifest(
  variant: "THUMBNAIL" | "PREVIEW" | "PRIMARY",
  width: 480 | 960 | 1600,
  relationship: "THUMBNAIL_DERIVATIVE" | "SANITIZED_DERIVATIVE"
): UploadTargetObjectManifestV2 {
  const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS.find(
    (item) => item.variant === variant
  )!
  const authority = computeServiceMediaVariantTransformAuthority(SOURCE, slot)
  const proof = fakeProof(variant, width, authority)
  const manifestIds = {
    THUMBNAIL: "66666666-6666-4666-8666-666666666661",
    PREVIEW: "66666666-6666-4666-8666-666666666662",
    PRIMARY: "66666666-6666-4666-8666-666666666663",
  } as const
  const facts = Object.freeze({
    schemaVersion: 2 as const,
    manifestId: manifestIds[variant],
    role: "PUBLIC_DERIVATIVE" as const,
    variant,
    storageProvider: "TEST_FAKE" as const,
    bucketCode: "public_derivative" as const,
    objectKey: `derivatives/${variant.toLowerCase()}.webp`,
    objectVersion: `sha256-${variant}`,
    checksumAlgorithm: "sha256" as const,
    checksumDigest: DIGEST_E,
    actualSizeBytes: 100,
    detectedMimeType: "image/webp" as const,
    sourceManifestDigest: SOURCE.manifestDigest,
    relationshipType: relationship,
    transformPolicyId: "service-media-derivatives-v1",
    transformPolicyVersion: "v1",
    transformParametersDigest: serviceMediaTransformParametersDigest(variant),
    bindingPolicyId: "service-media-derivative-bind-v1",
    bindingPolicyVersion: "v1",
    boundAtIso: NOW.toISOString(),
    targetMaximumWidth: width,
    variantTransformAuthorityDigest: authority,
    immutableObjectProof: proof,
  })
  return Object.freeze({
    ...facts,
    manifestDigest: digestServiceMediaTargetManifestV2(facts),
  })
}

function serviceMediaTargetSet(): UploadTargetSetV2 {
  const targets = Object.freeze([
    targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
    targetManifest("PREVIEW", 960, "SANITIZED_DERIVATIVE"),
    targetManifest("PRIMARY", 1600, "SANITIZED_DERIVATIVE"),
  ])
  return Object.freeze({
    schemaVersion: 2,
    sourceManifestDigest: SOURCE.manifestDigest,
    targetCount: 3,
    targetSetDigest: digestServiceMediaTargetSetV2({
      sourceManifestDigest: SOURCE.manifestDigest,
      transformPolicyId: "service-media-derivatives-v1",
      transformPolicyVersion: "v1",
      targets,
    }),
    targets,
  })
}

function serviceMediaDecisions(
  uploadId = UPLOAD_ID
): readonly UploadDecision[] {
  const malwareAttemptId = "10000000-0000-4000-8000-000000000001"
  const malwareLeaseId = "10000000-0000-4000-8000-000000000002"
  const { evidenceDigest: ignoredMalwareDigest, ...malwareFacts } =
    createFakeTestMalwareEvidence({
      source: SOURCE,
      attemptId: malwareAttemptId,
      leaseId: malwareLeaseId,
      leaseOwnerId: "malware-owner-v1",
      claimReceiptDigest: DIGEST_C,
      rootVersionAtClaim: 10,
      governanceEpochAtClaim: 0,
      scanPolicyDigest: DIGEST_D,
      observedAt: NOW,
    })
  void ignoredMalwareDigest
  const malwareEvidence = withEvidenceDigest({
    kind: "MALWARE_RESULT",
    evidence: Object.freeze({
      ...malwareFacts,
      evidenceDigest: "0".repeat(64),
    }),
  })
  const decisions: UploadDecision[] = [
    Object.freeze({
      decisionId: "70000000-0000-4000-8000-000000000001",
      uploadId,
      sourceManifestDigest: SOURCE.manifestDigest,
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
      requestId: "req_media_001",
      correlationId: "corr_media_001",
      evidenceRef: `scan:${malwareAttemptId}`,
      idempotencyKeyDigest: digestUploadIdempotencyKey(
        `decision:${uploadId}:malware`,
        "malware-key"
      ),
      commandDigest: digestUploadDecisionCommand({ stage: "MALWARE_SCAN" }),
      expectedUploadVersion: 10,
      acceptedUploadVersion: 11,
      acceptedOrder: 1,
      governanceEpoch: 1,
      createdAt: NOW,
      normalizedEvidence: malwareEvidence,
      normalizedEvidenceDigest: malwareEvidence.evidence.evidenceDigest,
    }),
  ]

  for (const [offset, stage] of (
    ["MEDIA_INTEGRITY", "IMAGE_SAFETY", "CONTENT_MODERATION"] as const
  ).entries()) {
    const decisionIndex = offset + 2
    const workId = `20000000-0000-4000-8000-${String(decisionIndex).padStart(12, "0")}`
    const attemptId = `30000000-0000-4000-8000-${String(decisionIndex).padStart(12, "0")}`
    const leaseId = `40000000-0000-4000-8000-${String(decisionIndex).padStart(12, "0")}`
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
      sourceManifestDigest: SOURCE.manifestDigest,
      sourceObjectVersion: SOURCE.objectVersion,
      sourceSha256: SOURCE.checksumDigest,
      sourceSizeBytes: SOURCE.actualSizeBytes,
      policyId,
      policyVersion: "v1",
      policyDigest:
        stage === "MEDIA_INTEGRITY"
          ? SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST
          : `${decisionIndex}`.repeat(64),
      providerCode,
      attemptId,
      leaseId,
      leaseOwnerId: `stage-owner-${decisionIndex}`,
      attemptNumber: 1,
      workerPrincipalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
      claimedAt: NOW,
      expiresAt: new Date(NOW.getTime() + 300_000),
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
              sourceManifestDigest: SOURCE.manifestDigest,
              sourceObjectVersion: SOURCE.objectVersion,
              sourceSha256: SOURCE.checksumDigest,
              sourceSizeBytes: SOURCE.actualSizeBytes,
              detectedMimeType: "image/webp",
              orientedWidth: 8,
              orientedHeight: 8,
              decodedPixels: 64,
              frameCount: 1,
              hasAlpha: true,
              byteParserPolicyId: "service-media-container-v1",
              byteParserPolicyVersion: "v1",
              decoderPolicyId: "service-media-integrity-v1",
              decoderPolicyVersion: "v1",
              decoderPolicyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
              decoderFingerprintDigest: "8".repeat(64),
              observedAt: NOW,
              evidenceDigest: "0".repeat(64),
            },
          })
        : stage === "IMAGE_SAFETY"
          ? (() => {
              const { evidenceDigest: ignoredImageDigest, ...imageFacts } =
                createFakeTestImageSafetyEvidence({
                  source: SOURCE,
                  workId,
                  workVersionAtClaim: 2,
                  attemptId,
                  leaseId,
                  leaseOwnerId: claim.leaseOwnerId,
                  claimReceiptDigest: claim.claimReceiptDigest,
                  rootVersionAtClaim: expectedRootVersion,
                  governanceEpochAtClaim: decisionIndex,
                  policyDigest: `${decisionIndex}`.repeat(64),
                  observedAt: NOW,
                })
              void ignoredImageDigest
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
                sourceManifestDigest: SOURCE.manifestDigest,
                sourceObjectVersion: SOURCE.objectVersion,
                sourceSha256: SOURCE.checksumDigest,
                sourceSizeBytes: SOURCE.actualSizeBytes,
                policyId,
                policyVersion: "v1",
                policyDigest: `${decisionIndex}`.repeat(64),
                result: "SAFE",
                normalizedOutcomeCode: "TEST_FAKE_SAFE",
                normalizedScore: null,
                observedAt: NOW,
                evidenceDigest: "0".repeat(64),
              },
            })
    decisions.push(
      Object.freeze({
        decisionId: `70000000-0000-4000-8000-${String(decisionIndex).padStart(12, "0")}`,
        uploadId,
        sourceManifestDigest: SOURCE.manifestDigest,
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
        requestId: "req_media_001",
        correlationId: "corr_media_001",
        evidenceRef: `gw:${workId}:${attemptId}`,
        idempotencyKeyDigest: digestUploadIdempotencyKey(
          `decision:${uploadId}:${stage}`,
          `${stage}-key`
        ),
        commandDigest: digestUploadDecisionCommand({ stage }),
        expectedUploadVersion: expectedRootVersion,
        acceptedUploadVersion: expectedRootVersion + 1,
        acceptedOrder: decisionIndex,
        governanceEpoch: decisionIndex,
        createdAt: NOW,
        normalizedEvidence: envelope,
        normalizedEvidenceDigest: envelope.evidence.evidenceDigest,
      })
    )
  }
  return Object.freeze(decisions)
}

function finalizedServiceMediaUpload(
  overrides: Partial<UploadRecordV7> = {},
  uploadId = UPLOAD_ID
): UploadRecordV7 {
  const purposePolicy = getApprovedUploadPurposePolicy("service_media")
  const retentionPolicy = getApprovedUploadRetentionPolicy("service_media")
  if (!purposePolicy || !retentionPolicy) {
    throw new Error("Missing service-media policy")
  }
  const decisions = serviceMediaDecisions(uploadId)
  const targetSet = serviceMediaTargetSet()
  const decisionSetDigest = digestDecisionSet(decisions)
  const base = Object.freeze({
    uploadId,
    ownerUserId: OWNER_ID,
    purpose: "service_media" as const,
    parentType: "service_gig" as const,
    parentId: SERVICE_ID,
    parentVersion: 1,
    parentRelationship: "OWNER" as const,
    parentAuthorityDigest: PARENT_AUTHORITY_DIGEST,
    maximumExposure: "public-derivative" as const,
    exposureClass: "public-derivative" as const,
    purposePolicyVersion: purposePolicy.policyVersion,
    purposePolicyDigest: purposePolicy.policyDigest,
    governancePolicyVersion: purposePolicy.governancePolicyVersion,
    state: "MODERATION_PENDING" as const,
    version: 16,
    clientMetadata: Object.freeze({
      filename: "service.webp",
      declaredMimeType: "image/webp",
      declaredSizeBytes: 1024,
      declaredSha256: SOURCE.checksumDigest,
    }),
    authoritativeMetadata: Object.freeze({
      detectedMimeType: "image/webp" as const,
      actualSizeBytes: SOURCE.actualSizeBytes,
      sha256: SOURCE.checksumDigest,
    }),
    sourceManifest: SOURCE,
    targetSet,
    scanAttemptNumber: 0,
    currentScanAttempt: null,
    intentExpiresAt: new Date(NOW.getTime() + 60_000),
    expiredAt: null,
    nextAttemptAt: null,
    intentIdempotencyKeyDigest: DIGEST_A,
    intentCommandDigest: DIGEST_B,
    intentResultVersion: 1,
    requestId: "req_media_001",
    correlationId: "corr_media_001",
    publicReasonCode: "UPLOAD_PENDING",
    governanceEpoch: 4,
    acceptedOrderWatermark: 4,
    effectiveDecisionCount: 4,
    effectiveDecisionSetDigest: decisionSetDigest,
    governanceSealStatus: "NONE" as const,
    governanceSeal: null,
    referenceEpoch: 1,
    activeReferenceCount: 1,
    activeReferenceSetDigest: DIGEST_C,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    deliveryFence: 0,
    deletionReceiptId: null,
    deletionReceiptDigest: null,
    createdAt: NOW,
    updatedAt: NOW,
    retention: createInitialUploadRetention(retentionPolicy),
    ...createInitialUploadRetentionClocks(),
    malwareScheduleOriginAt: NOW,
    scanAttemptReceipts: Object.freeze([]),
    firstRejectedAt: null,
  })
  const approved = Object.freeze({
    ...base,
    schemaVersion: UPLOAD_SCHEMA_VERSION_V7,
    state: "APPROVED" as const,
    governanceSeal: createUploadGovernanceSeal(
      base as unknown as Parameters<typeof createUploadGovernanceSeal>[0],
      decisions,
      NOW
    ),
    governanceSealStatus: "CURRENT" as const,
  })
  if (!approved.governanceSeal) {
    throw new Error("Failed to create governance seal")
  }
  return Object.freeze({
    ...approved,
    state: "FINALIZED",
    publicReasonCode: null,
    ...overrides,
  })
}

const PUBLICATION_ID = "60000000-0000-4000-8000-000000000001"
const NEXT_PUBLICATION_ID = "60000000-0000-4000-8000-000000000002"
const context = {
  actorUserId: OWNER_ID,
  securityVersion: 1,
  requestId: "p42-media",
  correlationId: "p42-media",
}

async function participantFixture() {
  const harness = createUploadTestHarness()
  // The existing fake lacks cursor.limit; preserve all its other Mongo semantics.
  const db = {
    collection(name: string) {
      const collection = harness.db.collection(name)
      return new Proxy(collection, {
        get(target, property) {
          if (property !== "find") {
            const value = Reflect.get(target, property)
            return typeof value === "function" ? value.bind(target) : value
          }
          return (...args: Parameters<typeof collection.find>) => {
            const cursor = collection.find(...args)
            let count = Infinity
            const adapted = {
              sort(spec: Parameters<typeof cursor.sort>[0]) {
                cursor.sort(spec)
                return adapted
              },
              limit(value: number) {
                count = value
                return adapted
              },
              async toArray() {
                return (await cursor.toArray()).slice(0, count)
              },
            }
            return adapted
          }
        },
      })
    },
  } as unknown as Db
  const repository = new UploadRepository({ db })
  const participant = new ServicePublicationTransactionParticipant(repository)
  const base = createServiceGigHeadRecord()
  const head = {
    ...base,
    content: { ...base.content, mediaUploadIds: [UPLOAD_ID] },
  }
  const initial = finalizedServiceMediaUpload()
  const draft = mapUploadReferenceDocumentToRecord({
    _id: REFERENCE_ID,
    schemaVersion: 3,
    uploadId: UPLOAD_ID,
    ownerUserId: OWNER_ID,
    purposeCode: "service_media",
    referenceType: "PARENT_BINDING",
    resourceType: "service_gig",
    resourceId: SERVICE_ID,
    resourceVersion: 1,
    subjectType: "service_gig",
    subjectId: SERVICE_ID,
    subjectVersion: 1,
    displayOrder: 0,
    governanceEpoch: initial.governanceEpoch,
    altText: "Synthetic service cover",
    sourceManifestDigest: SOURCE.manifestDigest,
    governanceSealDigest: initial.governanceSeal!.sealDigest,
    targetSetDigest: initial.targetSet.targetSetDigest,
    lastOrderCommand: null,
    state: "ACTIVE",
    version: 1,
    attachedAt: NOW,
    detachedAt: null,
    attachCommand: commandEvidence(),
    detachCommand: null,
  })
  const root = {
    ...initial,
    activeReferenceSetDigest: digestReferenceSet([draft]),
  }
  await db
    .collection<{ _id: string }>("uploads")
    .insertOne(mapUploadRecordToDocument(root))
  await db
    .collection<{ _id: string }>("upload_references")
    .insertOne(mapUploadReferenceToDocument(draft))
  for (const decision of serviceMediaDecisions())
    await db
      .collection<{ _id: string }>("upload_decisions")
      .insertOne(mapUploadDecisionToDocument(decision))
  let serial = 1
  const uuid = () =>
    `90000000-0000-4000-8000-${String(serial++).padStart(12, "0")}`
  const execute = (
    currentHead = head,
    former: PersistedServicePublicationRecord | null = null,
    publicationId = PUBLICATION_ID,
    options: { zeroMediaOnly?: boolean; allowTestAuthority?: boolean } = {}
  ) =>
    runServiceGigTransaction(harness.client, context, async (tx) => {
      const read = await participant.read(tx, {
        head: currentHead,
        former,
        publicationId,
      })
      if (!read.ok) return read
      const baseline = {
        head: {
          version: currentHead.version,
          activePublicationId: currentHead.activePublicationId,
          revision: currentHead.lastPublicationRevision,
          digest: publicationEvidenceDigest(currentHead),
        },
        former: former
          ? {
              publicationId: former.publicationId,
              revision: former.revision,
              sourceDraftVersion: former.sourceDraftVersion,
              snapshotHash: former.snapshot.publicationSnapshotHash,
              dispositionState: "ACTIVE",
              dispositionVersion: 1,
              digest: publicationEvidenceDigest(former),
            }
          : null,
        candidate: null,
        ...publicationMediaProof(read.value),
        fence: null,
      }
      const evidence = parsePublicationEvidence({
        kind: "SERVICE_PUBLICATION_SUBMIT_V1",
        serviceId: SERVICE_ID,
        providerProfileId: head.providerProfileId,
        expectedVersion: currentHead.version,
        trustedAt: NOW,
        requestId: context.requestId,
        correlationId: context.correlationId,
        requestedAuditId: uuid(),
        activatedAuditId: uuid(),
        replacedAuditId: uuid(),
        mediaAuditId: uuid(),
        reservedBindings: currentHead.content.mediaUploadIds.map(
          (uploadId, displayOrder) => ({
            uploadId,
            displayOrder,
            sourceReferenceId: REFERENCE_ID,
            referenceId: uuid(),
            attachAuditId: uuid(),
            publicMediaRef: `${"A".repeat(40)}${String(serial).padStart(2, "0")}A`,
          })
        ),
        detachAudits: read.value.formerBindings.map((b) => ({
          referenceId: b.referenceId,
          eventId: uuid(),
        })),
        baseline,
        baselineDigest: publicationEvidenceDigest(baseline),
        result: null,
        resultDigest: null,
      })
      return participant.apply(tx, {
        head: currentHead,
        former,
        publicationId,
        evidence,
        commandDigest: DIGEST_B,
        keyFingerprint: publicationId === PUBLICATION_ID ? DIGEST_D : DIGEST_E,
        zeroMediaOnly: options.zeroMediaOnly ?? false,
        allowTestAuthority: options.allowTestAuthority ?? true,
      })
    })
  const formerFrom = (media: unknown): PersistedServicePublicationRecord =>
    ({
      publicationId: PUBLICATION_ID,
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: head.providerProfileId,
      revision: 1,
      sourceDraftVersion: head.version,
      snapshot: {
        schemaVersion: 2,
        publicationSnapshotHash: `sha256:${DIGEST_A}`,
        snapshot: { orderedMedia: media },
      },
      disposition: { dispositionState: "ACTIVE", dispositionVersion: 1 },
    }) as unknown as PersistedServicePublicationRecord
  return {
    harness,
    db,
    repository,
    participant,
    execute,
    head,
    root,
    formerFrom,
    replacementHead: (mediaUploadIds: string[]) => ({
      ...head,
      version: head.version + 3,
      activePublicationId: PUBLICATION_ID,
      lastPublicationRevision: 1,
      content: { ...head.content, mediaUploadIds },
    }),
  }
}

describe("P4.2 final media tuple participant with actual repositories", () => {
  it("attaches only after current TEST governance and freezes the persisted final tuple", async () => {
    const f = await participantFixture()
    const result = await f.execute()
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true })
    if (!result.ok) return
    const root = mapUploadDocumentToRecord(f.harness.documents("uploads")[0])
    expect(result.value).toHaveLength(1)
    expect(result.value[0]!.finalRoot).toEqual({
      rootVersion: 17,
      referenceEpoch: 2,
      activeReferenceCount: 2,
      activeReferenceSetDigest: root.activeReferenceSetDigest,
    })
    const audit = parseUploadAuditDocument(
      f.harness.documents("audit_events")[0]
    )
    expect(audit).toMatchObject({
      schemaVersion: 6,
      actionCode: "upload.reference.attached",
      beforeVersion: 16,
      afterVersion: 17,
      referenceEpoch: 2,
      activeReferenceCount: 2,
    })
    expect(JSON.stringify(audit)).not.toMatch(
      /objectKey|objectVersion|filename|altText|maskedPhone/
    )
  })
  it("consolidates reused media into one root write and identical final attach/detach audit tuples", async () => {
    const f = await participantFixture()
    const first = await f.execute()
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const writes: string[] = []
    f.harness.observeOperations((name, operation) => {
      if (operation === "findOneAndUpdate") writes.push(name)
    })
    const second = await f.execute(
      f.replacementHead([UPLOAD_ID]),
      f.formerFrom(first.value),
      NEXT_PUBLICATION_ID
    )
    expect(second, JSON.stringify(second)).toMatchObject({ ok: true })
    if (!second.ok) return
    expect(writes.filter((name) => name === "uploads")).toHaveLength(1)
    expect(second.value[0]!.finalRoot).toMatchObject({
      rootVersion: 18,
      referenceEpoch: 3,
      activeReferenceCount: 2,
    })
    const bindings = f.harness
      .documents("upload_references")
      .map(mapUploadReferenceDocumentToRecord)
      .filter((b) => b.referenceType === "PUBLIC_BINDING")
    expect(bindings.map((b) => b.state).sort()).toEqual(["ACTIVE", "DETACHED"])
    for (const row of f.harness.documents("audit_events").slice(1))
      expect(parseUploadAuditDocument(row)).toMatchObject({
        beforeVersion: 17,
        afterVersion: 18,
        referenceEpoch: 3,
        activeReferenceCount: 2,
      })
  })
  it("keeps former-only detach tuples out of a zero-media candidate", async () => {
    const f = await participantFixture()
    const first = await f.execute()
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const result = await f.execute(
      f.replacementHead([]),
      f.formerFrom(first.value),
      NEXT_PUBLICATION_ID,
      { zeroMediaOnly: true }
    )
    expect(result, JSON.stringify(result)).toMatchObject({
      ok: true,
      value: [],
    })
    expect(
      mapUploadDocumentToRecord(f.harness.documents("uploads")[0])
    ).toMatchObject({ version: 18, referenceEpoch: 3, activeReferenceCount: 1 })
  })
  it("starts detached retention clocks when the former publication owns the last reference", async () => {
    const f = await participantFixture()
    const first = await f.execute()
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const references = f.harness
      .documents("upload_references")
      .map(mapUploadReferenceDocumentToRecord)
    const draft = references.find((r) => r.referenceId === REFERENCE_ID)!
    const publicBinding = references.find(
      (r) => r.referenceType === "PUBLIC_BINDING"
    )!
    const detached = {
      ...draft,
      state: "DETACHED" as const,
      version: 2,
      detachedAt: NOW,
      detachCommand: {
        ...commandEvidence(),
        resultVersion: 2,
        resultingRootVersion: 18,
        resultingEpoch: 3,
      },
    }
    f.harness.replace(
      "upload_references",
      REFERENCE_ID,
      mapUploadReferenceToDocument(detached)
    )
    const root = mapUploadDocumentToRecord(f.harness.documents("uploads")[0])
    f.harness.replace(
      "uploads",
      UPLOAD_ID,
      mapUploadRecordToDocument({
        ...root,
        version: 18,
        referenceEpoch: 3,
        activeReferenceCount: 1,
        activeReferenceSetDigest: digestReferenceSet([publicBinding]),
      }) as unknown as Record<string, unknown>
    )
    expect(
      await f.execute(
        f.replacementHead([]),
        f.formerFrom(first.value),
        NEXT_PUBLICATION_ID,
        { zeroMediaOnly: true }
      )
    ).toMatchObject({ ok: true, value: [] })
    expect(
      mapUploadDocumentToRecord(f.harness.documents("uploads")[0])
    ).toMatchObject({
      version: 19,
      referenceEpoch: 4,
      activeReferenceCount: 0,
      lastReferenceDetachedAt: NOW,
    })
  })
  it("rolls back both halves of reused media when the second upload audit fails", async () => {
    const f = await participantFixture()
    const first = await f.execute()
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const roots = f.harness.documents("uploads")
    const references = f.harness.documents("upload_references")
    let audit = 0
    f.harness.observeOperations((name, operation) => {
      if (name === "audit_events" && operation === "insertOne" && ++audit === 2)
        throw new Error("synthetic second audit failure")
    })
    expect(
      await f.execute(
        f.replacementHead([UPLOAD_ID]),
        f.formerFrom(first.value),
        NEXT_PUBLICATION_ID
      )
    ).toMatchObject({ ok: false })
    expect(f.harness.documents("uploads")).toEqual(roots)
    expect(f.harness.documents("upload_references")).toEqual(references)
    expect(f.harness.documents("audit_events")).toHaveLength(1)
  })
  it("cannot reuse a prepared delta under another transaction attempt", async () => {
    const f = await participantFixture()
    const original = f.repository.applyPublicationMediaDelta.bind(f.repository)
    let captured: Parameters<typeof original>[1] | undefined
    vi.spyOn(f.repository, "applyPublicationMediaDelta").mockImplementation(
      async (context, input) => {
        captured = input
        return original(context, input)
      }
    )
    expect(await f.execute()).toMatchObject({ ok: true })
    expect(captured).toBeDefined()
    const before = f.harness.documents("uploads")
    await runServiceGigTransaction(f.harness.client, context, async (tx) => {
      expect(await original(tx, captured!)).toMatchObject({ ok: false })
      return repositorySuccess(null)
    })
    expect(f.harness.documents("uploads")).toEqual(before)
    expect(f.harness.documents("audit_events")).toHaveLength(1)
  })
  it.each(["uploads", "upload_references", "audit_events"])(
    "rolls back a %s write failure",
    async (name) => {
      const f = await participantFixture()
      const before = f.harness.documents("uploads")
      f.harness.failNext(
        name,
        name === "uploads" ? "findOneAndUpdate" : "insertOne"
      )
      expect(await f.execute()).toMatchObject({ ok: false })
      expect(f.harness.documents("uploads")).toEqual(before)
      expect(f.harness.documents("upload_references")).toHaveLength(1)
      expect(f.harness.documents("audit_events")).toHaveLength(0)
    }
  )
  it("denies ZERO_MEDIA_ONLY, absent decisions, stale roots and non-test fake evidence", async () => {
    for (const kind of ["zero", "decisions", "root", "production"] as const) {
      const f = await participantFixture()
      if (kind === "decisions")
        f.harness.replace(
          "upload_decisions",
          "70000000-0000-4000-8000-000000000004",
          { ...f.harness.documents("upload_decisions")[3], result: "UNSAFE" }
        )
      if (kind === "root")
        f.harness.replace("uploads", UPLOAD_ID, {
          ...f.harness.documents("uploads")[0],
          activeReferenceSetDigest: DIGEST_A,
        })
      expect(
        await f.execute(f.head, null, PUBLICATION_ID, {
          zeroMediaOnly: kind === "zero",
          allowTestAuthority: kind !== "production",
        })
      ).toMatchObject({ ok: false })
      expect(f.harness.documents("audit_events")).toHaveLength(0)
    }
  })
  it("rejects forged deltas and foreign owner reads before a Mongo operation", async () => {
    const f = await participantFixture()
    const spy = vi.spyOn(f.db, "collection")
    await runServiceGigTransaction(
      f.harness.client,
      {
        ...context,
        actorUserId: parseInternalUserId(
          "50000000-0000-4000-8000-000000000001"
        ),
      },
      async (tx) => {
        expect(
          await f.repository.readPublicationMediaState(tx, {
            head: f.head,
            former: null,
            publicationId: PUBLICATION_ID,
          })
        ).toMatchObject({ ok: false })
        expect(
          await f.repository.readPublicationUploadAudits(tx, {
            ownerUserId: OWNER_ID,
            eventIds: [],
            uploadIds: [],
          })
        ).toMatchObject({ ok: false })
        return repositorySuccess(null)
      }
    )
    expect(spy).not.toHaveBeenCalled()
    await runServiceGigTransaction(f.harness.client, context, async (tx) => {
      expect(
        await f.repository.applyPublicationMediaDelta(tx, {
          delta: {} as PublicationMediaDelta,
          head: f.head,
          publicationId: PUBLICATION_ID,
          formerPublicationId: null,
          commandDigest: DIGEST_B,
          trustedAt: NOW,
        })
      ).toMatchObject({ ok: false })
      return repositorySuccess(null)
    })
    expect(spy).not.toHaveBeenCalled()
  })
})
