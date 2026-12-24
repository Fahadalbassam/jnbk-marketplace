import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  repositorySuccess,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  mapServiceGigHeadDocumentToRecord,
  mapServiceGigHeadToDocument,
  SERVICE_GIG_HEAD_PROJECTION,
  type ServiceGigHeadRecord,
} from "@/lib/db/repositories/service-gig-document"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import { ServicePublicationFenceRepository } from "@/lib/db/repositories/service-publication-fence.repository"
import { SERVICE_PUBLICATION_READ_PROJECTION } from "@/lib/db/repositories/service-publication-document"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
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
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import { SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1 } from "@/lib/domain/services/gigs/publication-policy"
import {
  mapRepositoryFailureToPublication,
  PUBLICATION_COMMAND_REASON,
  processServicePublicationReconciliation,
  reconcileServicePublication,
  submitServicePublication,
  type PublicationFreshAuthority,
  type PublicationPreparedContent,
  type ServicePublicationDependencies,
} from "@/lib/services/gigs/service-publication-application"
import { PUBLICATION_AUTHORITY_DENIAL } from "@/lib/services/gigs/service-publication-runtime"
import { publicationEvidenceDigest } from "@/lib/services/gigs/service-publication-reconciliation"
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
import { ServicePublicationTransactionParticipant } from "@/lib/uploads/service-publication-transaction-participant"
import {
  createPersistenceSnapshot,
  createServiceGigHeadRecord,
  OWNER_ID,
  PROVIDER_ID,
  SERVICE_ID,
  TEST_RETENTION,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { createTestPricingPolicy } from "@/tests/unit/services/gigs/test-fixtures"
import {
  Long,
  MongoServerError,
  type ClientSession,
  type Db,
  type MongoClient,
} from "mongodb"
import { isDeepStrictEqual } from "node:util"
import { describe, expect, it, vi } from "vitest"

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

describe("publication disclosure and exact scoped evidence", () => {
  for (const conflict of ["scope", "request"] as const) {
    it.each([
      "allowed",
      "denied",
      "unavailable",
      "missing",
      "foreign",
    ] as const)(
      `${conflict} conflict freshly checks requested Service disclosure: %s`,
      async (authority) => {
        const f = publicationFixture()
        expect((await f.submit()).ok).toBe(true)
        if (conflict === "scope") {
          vi.spyOn(
            f.dependencies.idempotency,
            "findPublicationClaim"
          ).mockResolvedValueOnce({
            ok: false,
            code: "IDEMPOTENCY_CONFLICT",
            message: "scope conflict",
          })
        }
        if (authority === "denied" || authority === "unavailable") {
          vi.mocked(f.dependencies.authorizeOwner).mockResolvedValue({
            ok: false,
            code: authority === "denied" ? "FORBIDDEN" : "UNAVAILABLE",
            message: "bounded authority failure",
          })
        }
        if (authority === "missing") f.rows().set("services", [])
        if (authority === "foreign")
          f.rows().get("services")![0].ownerUserId = "aaaaaaaaaaaaaaaaaaaaaaaa"
        f.operations.length = 0
        const before = clone([...f.rows()])
        const result = await f.submit({ expectedVersion: 8 })
        expect(result).toEqual({
          ok: false,
          code:
            authority === "allowed"
              ? "IDEMPOTENCY_CONFLICT"
              : authority === "unavailable"
                ? "UNAVAILABLE"
                : "AUTHORIZATION_DENIED",
        })
        expect([...f.rows()]).toEqual(before)
        expect(
          f.operations.every((operation) => operation.method === "findOne")
        ).toBe(true)
        if (["allowed", "missing", "foreign"].includes(authority)) {
          expect(f.operations).toContainEqual({
            collection: "services",
            method: "findOne",
            session: f.session,
            filter: {
              _id: SERVICE_ID,
              ownerUserId: OWNER_ID,
              providerProfileId: PROVIDER_ID,
            },
          })
        }
      }
    )
  }

  it.each(["head", "publication"] as const)(
    "%s evidence scopes the database filter before materializing any foreign payload",
    async (kind) => {
      const f = publicationFixture()
      expect((await f.submit()).ok).toBe(true)
      const row = clone(
        f.rows().get(kind === "head" ? "services" : "service_publications")![0]
      )
      const tx: TransactionalRepositoryContext = {
        ...commandContext.repositoryContext,
        session: { inTransaction: () => true } as ClientSession,
        transactionAttemptIdentity:
          createRepositoryTransactionAttemptIdentity(),
      }
      const materialized: Row[] = []
      let stored: Row | null = row
      const findOne = vi.fn(
        async (filter: Row, options: { projection: Row }) => {
          if (stored === null || !matches(stored, filter)) return null
          if (isDeepStrictEqual(options.projection, { _id: 1 }))
            return { _id: stored._id }
          materialized.push(stored)
          return stored
        }
      )
      const db = { collection: () => ({ findOne }) } as unknown as Db
      const scope = { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID }
      const read = () =>
        kind === "head"
          ? new ServiceGigRepository({ db }).findPublicationHeadEvidence(
              tx,
              scope,
              SERVICE_ID
            )
          : new ServicePublicationRepository({ db }).findPublicationEvidence(
              tx,
              {
                ...scope,
                serviceId: SERVICE_ID,
                publicationId: row._id as string,
              }
            )
      expect((await read()).ok).toBe(true)
      expect(findOne).toHaveBeenLastCalledWith(
        {
          _id: row._id,
          ...scope,
          ...(kind === "publication" ? { serviceId: SERVICE_ID } : {}),
        },
        {
          session: tx.session,
          projection:
            kind === "head"
              ? SERVICE_GIG_HEAD_PROJECTION
              : SERVICE_PUBLICATION_READ_PROJECTION,
          ...(kind === "head" ? { promoteLongs: false } : {}),
        }
      )
      materialized.length = 0
      for (const foreign of [
        { ownerUserId: "aaaaaaaaaaaaaaaaaaaaaaaa" },
        { providerProfileId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
        ...(kind === "publication"
          ? [{ serviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }]
          : []),
      ]) {
        stored = {
          ...row,
          ...foreign,
          privateSentinel: "must-never-materialize",
        }
        if (kind === "head") {
          expect(await read()).toEqual({ ok: true, value: null })
        } else {
          expect(await read()).toMatchObject({ ok: false, code: "UNAVAILABLE" })
          expect(findOne).toHaveBeenLastCalledWith(
            { _id: row._id },
            { projection: { _id: 1 }, session: tx.session }
          )
        }
      }
      stored = null
      expect(await read()).toEqual({ ok: true, value: null })
      expect(materialized).toEqual([])
      stored = { ...row, schemaVersion: -1 }
      expect(await read()).toMatchObject({ ok: false, code: "UNAVAILABLE" })
      const retry = new MongoServerError({ message: "retry read" })
      retry.addErrorLabel("TransientTransactionError")
      findOne.mockRejectedValueOnce(retry)
      await expect(read()).rejects.toBe(retry)
    }
  )

  it("gives absent and foreign requested Services the same bounded command result", async () => {
    const outcomes = []
    for (const state of ["missing", "foreign"]) {
      const f = publicationFixture()
      if (state === "missing") f.rows().set("services", [])
      else f.rows().get("services")![0].ownerUserId = "aaaaaaaaaaaaaaaaaaaaaaaa"
      outcomes.push(await f.submit())
      expect(
        f.operations.every((operation) => operation.method === "findOne")
      ).toBe(true)
    }
    expect(outcomes).toEqual([
      { ok: false, code: "RESOURCE_STATE_INVALID" },
      { ok: false, code: "RESOURCE_STATE_INVALID" },
    ])
  })

  it("keeps a reserved publication identity collision uncertain without reacquiring or rerunning", async () => {
    const source = publicationFixture()
    expect((await source.submit()).ok).toBe(true)
    const foreign = clone(source.rows().get("service_publications")![0])
    const f = publicationFixture()
    f.fail("service_publications")
    expect((await f.submit()).ok).toBe(false)
    f.fail(null)
    const claim = f.rows().get("unsafe_command_idempotency")![0]
    foreign._id = claim.resourceId
    foreign.ownerUserId = "aaaaaaaaaaaaaaaaaaaaaaaa"
    f.rows().set("service_publications", [foreign])
    f.operations.length = 0
    const before = clone([...f.rows()])
    expect(await f.submit()).toEqual({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
    })
    expect([...f.rows()]).toEqual(before)
    expect(
      f.operations.every((operation) => operation.method === "findOne")
    ).toBe(true)
  })
})

describe("publication current tier repository read", () => {
  const context = (): TransactionalRepositoryContext => ({
    actorUserId: OWNER_ID,
    securityVersion: 1,
    requestId: "publication-read",
    correlationId: "publication-read",
    session: { inTransaction: () => true } as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  })
  function fixture(raw: unknown) {
    const operations = {
      findOne: vi.fn().mockResolvedValue(raw),
      insertOne: vi.fn(),
      updateOne: vi.fn(),
      findOneAndUpdate: vi.fn(),
      deleteOne: vi.fn(),
      replaceOne: vi.fn(),
    }
    const db = {
      collection: vi.fn().mockReturnValue(operations),
    } as unknown as Db
    return { operations, repository: new ProviderProfileRepository({ db }) }
  }
  for (const verificationTier of [
    "standard",
    "jnbk_verified_active",
  ] as const) {
    it(`reads exact current ${verificationTier} authority with the supplied transaction`, async () => {
      const row = {
        _id: PROVIDER_ID,
        userId: OWNER_ID,
        verificationTier,
        version: 7,
      }
      const { repository, operations } = fixture(row)
      const ctx = context()
      expect(
        await repository.findPublicationTierByOwner(ctx, {
          ownerUserId: OWNER_ID,
          providerProfileId: PROVIDER_ID,
        })
      ).toEqual({ ok: true, value: row })
      expect(operations.findOne).toHaveBeenCalledExactlyOnceWith(
        { _id: PROVIDER_ID, userId: OWNER_ID },
        {
          projection: { _id: 1, userId: 1, verificationTier: 1, version: 1 },
          session: ctx.session,
        }
      )
      for (const [name, method] of Object.entries(operations)) {
        if (name !== "findOne") expect(method).not.toHaveBeenCalled()
      }
    })
  }
  it("distinguishes a missing profile from malformed or foreign authority", async () => {
    const ctx = context()
    const input = { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID }
    expect(
      await fixture(null).repository.findPublicationTierByOwner(ctx, input)
    ).toEqual({ ok: true, value: null })
    const row = {
      _id: PROVIDER_ID,
      userId: OWNER_ID,
      verificationTier: "standard",
      version: 1,
    }
    for (const raw of [
      undefined,
      {},
      { ...row, verificationTier: undefined },
      { ...row, verificationTier: "verified" },
      { ...row, version: 0 },
      { ...row, version: Number.MAX_SAFE_INTEGER + 1 },
      { ...row, _id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
      { ...row, userId: "aaaaaaaaaaaaaaaaaaaaaaaa" },
      { ...row, publicTitle: "private-payload-sentinel" },
    ]) {
      const result = await fixture(raw).repository.findPublicationTierByOwner(
        ctx,
        input
      )
      expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
      expect(JSON.stringify(result)).not.toContain("private-payload-sentinel")
    }
  })
  it("requires a live transaction and validates scope before Mongo", async () => {
    const { repository, operations } = fixture(null)
    const ctx = context()
    await expect(
      repository.findPublicationTierByOwner(
        {
          ...ctx,
          session: { inTransaction: () => false } as ClientSession,
        },
        { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID }
      )
    ).rejects.toThrow()
    expect(
      await repository.findPublicationTierByOwner(ctx, {
        ownerUserId: OWNER_ID,
        providerProfileId: "invalid",
      })
    ).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(operations.findOne).not.toHaveBeenCalled()
  })
  it("preserves transaction retry labels and bounds other read failures", async () => {
    const { repository, operations } = fixture(null)
    const error = new MongoServerError({ message: "private-provider-sentinel" })
    error.addErrorLabel("TransientTransactionError")
    operations.findOne.mockRejectedValueOnce(error)
    await expect(
      repository.findPublicationTierByOwner(context(), {
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
      })
    ).rejects.toBe(error)
    operations.findOne.mockRejectedValueOnce(
      new Error("private-provider-sentinel")
    )
    const result = await repository.findPublicationTierByOwner(context(), {
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
    })
    expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
    expect(JSON.stringify(result)).not.toContain("private-provider-sentinel")
  })
})

type Row = Record<string, unknown>
const COMMAND_TIME = new Date("2026-09-06T10:00:00.000Z")
const commandContext = {
  ownerUserId: OWNER_ID,
  providerProfileId: PROVIDER_ID,
  repositoryContext: {
    actorUserId: OWNER_ID,
    securityVersion: 1,
    requestId: "publication-test",
    correlationId: "publication-test",
  },
}
function clone<T>(value: T): T {
  if (value instanceof Date) return new Date(value) as T
  if (Long.isLong(value)) return Long.fromString(value.toString()) as T
  if (Array.isArray(value)) return value.map(clone) as T
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, clone(item)])
    ) as T
  return value
}
function field(row: Row, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === "object" ? (value as Row)[key] : undefined,
      row
    )
}
function matches(row: Row, filter: Row): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === "$or") return (expected as Row[]).some((f) => matches(row, f))
    const actual = field(row, key)
    if (
      expected &&
      typeof expected === "object" &&
      !(expected instanceof Date) &&
      Object.keys(expected).some((k) => k.startsWith("$"))
    ) {
      return Object.entries(expected).every(([op, value]) => {
        if (op === "$ne") return !isDeepStrictEqual(actual, value)
        if (op === "$in")
          return (value as unknown[]).some((v) => isDeepStrictEqual(actual, v))
        if (op === "$gt") return (actual as number) > (value as number)
        if (op === "$gte") return (actual as number) >= (value as number)
        if (op === "$lte") return (actual as number) <= (value as number)
        if (op === "$exists") return (actual !== undefined) === value
        throw new Error(`Unsupported mock query ${op}`)
      })
    }
    return isDeepStrictEqual(actual, expected)
  })
}

/** Mongo-operation fake only: production repositories own validation, filters and writes. */
function publicationFixture() {
  let serial = 1
  let rows = new Map<string, Row[]>()
  const operations: {
    collection: string
    method: string
    session: unknown
    filter: Row
  }[] = []
  let active = false
  let unknownCommit = false
  let failWrite: string | null = null
  const outcomes: unknown[] = []
  const collection = (name: string) => {
    const source = () => {
      if (!rows.has(name)) rows.set(name, [])
      return rows.get(name)!
    }
    const record = (
      method: string,
      filter: Row,
      options: { session?: unknown }
    ) => {
      operations.push({
        collection: name,
        method,
        session: options.session,
        filter: clone(filter),
      })
      if (
        ["insertOne", "findOneAndUpdate"].includes(method) &&
        failWrite === name
      )
        throw new Error("synthetic write failure")
    }
    const projected = (row: Row | undefined, projection?: Row) => {
      if (!row) return null
      return clone(
        projection
          ? Object.fromEntries(
              Object.keys(projection)
                .filter((key) => key in row)
                .map((key) => [key, row[key]])
            )
          : row
      )
    }
    return {
      async findOne(
        filter: Row,
        options: { session?: unknown; projection?: Row } = {}
      ) {
        record("findOne", filter, options)
        return projected(
          source().find((r) => matches(r, filter)),
          options.projection
        )
      },
      find(filter: Row, options: { session?: unknown; projection?: Row } = {}) {
        record("find", filter, options)
        let limit = Infinity
        let sort: Row = {}
        const cursor = {
          sort(value: Row) {
            sort = value
            return cursor
          },
          limit(value: number) {
            limit = value
            return cursor
          },
          async toArray() {
            return source()
              .filter((r) => matches(r, filter))
              .sort((a, b) => {
                for (const key of Object.keys(sort)) {
                  const av = field(a, key) as string
                  const bv = field(b, key) as string
                  if (av !== bv)
                    return (av < bv ? -1 : 1) * (sort[key] as number)
                }
                return 0
              })
              .slice(0, limit)
              .map((row) => projected(row, options.projection))
          },
        }
        return cursor
      },
      async countDocuments(filter: Row, options: { session?: unknown } = {}) {
        record("countDocuments", filter, options)
        return source().filter((r) => matches(r, filter)).length
      },
      async insertOne(row: Row, options: { session?: unknown } = {}) {
        record("insertOne", row, options)
        if (
          source().some(
            (r) =>
              r._id === row._id ||
              (name === "unsafe_command_idempotency" &&
                r.actorUserId === row.actorUserId &&
                r.operation === row.operation &&
                r.keyFingerprint === row.keyFingerprint)
          )
        )
          throw new MongoServerError({ code: 11000, message: "duplicate" })
        source().push(clone(row))
        return { acknowledged: true, insertedId: row._id }
      },
      async findOneAndUpdate(
        filter: Row,
        update: Row,
        options: { session?: unknown; projection?: Row; upsert?: boolean } = {}
      ) {
        record("findOneAndUpdate", filter, options)
        let row = source().find((r) => matches(r, filter))
        if (!row && options.upsert) {
          row = {
            ...clone(filter),
            ...clone((update.$setOnInsert as Row) ?? {}),
          }
          source().push(row)
        }
        if (!row) return null
        Object.assign(row, clone((update.$set as Row) ?? {}))
        for (const [key, value] of Object.entries((update.$inc as Row) ?? {}))
          row[key] = ((row[key] as number) ?? 0) + (value as number)
        return projected(row, options.projection)
      },
    }
  }
  const db = { collection } as unknown as Db
  const session = {
    inTransaction: () => active,
    async withTransaction(run: () => Promise<unknown>) {
      const baseline = clone([...rows])
      active = true
      try {
        await run()
      } catch (error) {
        outcomes.push(error)
        rows = new Map(baseline)
        throw error
      } finally {
        active = false
      }
      if (unknownCommit && rows.get("service_publications")?.length) {
        const error = new MongoServerError({ message: "unknown" })
        error.addErrorLabel("UnknownTransactionCommitResult")
        throw error
      }
    },
    async endSession() {},
  } as unknown as ClientSession
  const client = { startSession: () => session } as unknown as MongoClient
  const now = () => new Date(COMMAND_TIME)
  const profiles = new ProviderProfileRepository({ db })
  const head = createServiceGigHeadRecord({
    content: {
      ...createServiceGigHeadRecord().content,
      fulfillmentIntent: { schemaVersion: 1, mode: "DIGITAL" },
    },
    version: 7,
    readinessState: "READY",
    readiness: {
      sourceDraftVersion: 6,
      contentHash: `sha256:${"a".repeat(64)}`,
      dependencyHash: `sha256:${"b".repeat(64)}`,
      issues: [],
      checkedAt: COMMAND_TIME,
    },
  })
  const historical = createPersistenceSnapshot({
    sourceDraftVersion: 7,
    createdAt: COMMAND_TIME,
  }).snapshot
  const release = (id: string) => ({
    id,
    version: "1.0.0",
    status: "published" as const,
    artifactSha256: "a".repeat(64),
  })
  const releaseAuthority = {
    bundle: release("service-bundle-test-v1"),
    taxonomy: release(head.releaseRefs.taxonomy.id),
    gigSchema: release(head.releaseRefs.gigSchema.id),
    briefSchema: release(head.releaseRefs.briefSchema!.id),
    availability: release("service-availability-test-v1"),
  }
  const policyAuthority = {
    pricingPolicyVersion: createTestPricingPolicy().version,
    contactPolicyVersion: "contact-test-v1",
    publicationPolicyVersion:
      SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1.policyVersion,
    retentionPolicyVersion: TEST_RETENTION.retentionPolicyVersion,
  }
  const prepared: PublicationPreparedContent = {
    snapshotInput: {
      releaseAuthority,
      resolvedSchemaSnapshot: historical.resolvedSchemaSnapshot,
      content: head.content,
      normalizedMoney: historical.normalizedMoney,
      startingPrice: historical.normalizedMoney[0]!,
      policyAuthority,
    },
    snapshotAuthority: {
      environment: "test",
      pricingPolicy: createTestPricingPolicy(),
      pricingScope: {
        categoryKey: head.content.categoryKey!,
        providerProfileId: PROVIDER_ID,
      },
      releaseAuthority,
      policyAuthority,
    },
    publicationPolicy: SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
    policyDigest: publicationEvidenceDigest(policyAuthority),
    retention: {
      publication: { ...TEST_RETENTION, retentionClass: "service-publication" },
      audit: TEST_RETENTION,
      idempotencyPending: TEST_RETENTION,
      idempotencyTerminal: TEST_RETENTION,
    },
  }
  const dependencies: ServicePublicationDependencies = {
    environment: "test",
    executionEnabled: true,
    serviceGigs: new ServiceGigRepository({ db, now }),
    publications: new ServicePublicationRepository({ db }),
    fences: new ServicePublicationFenceRepository({ db }),
    audit: new ServiceGigAuditRepository({ db }),
    idempotency: new ServiceGigIdempotencyRepository({ db, now }),
    media: new ServicePublicationTransactionParticipant(
      new UploadRepository({ db })
    ),
    authorizeOwner: vi.fn(async () => repositorySuccess(null)),
    resolveAuthority: vi.fn(async (tx, scope) => {
      const tier = await profiles.findPublicationTierByOwner(tx, scope)
      if (!tier.ok) return tier
      if (!tier.value)
        return {
          ok: false as const,
          code: "FORBIDDEN" as const,
          message: "tier missing",
        }
      const authority: PublicationFreshAuthority = {
        providerPublicSnapshot: {
          ...historical.providerPublicSnapshot,
          providerProfileId: PROVIDER_ID,
        },
        providerCapabilitySnapshot: {
          ...historical.providerCapabilitySnapshot,
          capabilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
        },
        phoneAuthority: {
          evidenceId: "51000000-0000-4000-8000-000000000001",
          evidenceVersion: 1,
          verifiedAt: COMMAND_TIME.toISOString(),
          decidedAt: COMMAND_TIME.toISOString(),
        },
        agreementAuthority: {
          acceptanceId: "52000000-0000-4000-8000-000000000001",
          acceptanceSchemaVersion: 1,
          agreementKey: "PROVIDER_AGREEMENT",
          agreementVersion: "agreement-test-v1",
          agreementContentHash: "c".repeat(64),
          acceptedAt: COMMAND_TIME.toISOString(),
          decidedAt: COMMAND_TIME.toISOString(),
        },
        beneficiaryPublicationAuthority:
          historical.beneficiaryPublicationAuthority,
        providerTierAuthority: {
          tier: tier.value.verificationTier,
          policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
          decidedAt: COMMAND_TIME.toISOString(),
        },
        activeGigLimit: tier.value.verificationTier === "standard" ? 2 : 5,
        authorityDigest: `sha256:${"d".repeat(64)}`,
      }
      return repositorySuccess(authority)
    }),
    prepareContent: vi.fn((current) => ({
      ...prepared,
      snapshotInput: { ...prepared.snapshotInput, content: current.content },
    })),
    runTransaction: (context, run) =>
      runServiceGigTransaction(client, context, run),
    now,
    uuid: () => `90000000-0000-4000-8000-${String(serial++).padStart(12, "0")}`,
    publicMediaRef: () => "A".repeat(43),
  }
  rows.set("services", [
    clone(mapServiceGigHeadToDocument(head)) as unknown as Row,
  ])
  rows.set("provider_profiles", [
    {
      _id: PROVIDER_ID,
      userId: OWNER_ID,
      verificationTier: "standard",
      version: 1,
    },
  ])
  const submit = (
    body: unknown = { expectedVersion: 7 },
    keyFingerprint = "e".repeat(64)
  ) =>
    submitServicePublication(
      commandContext,
      { serviceId: SERVICE_ID, body, keyFingerprint },
      dependencies
    )
  return {
    dependencies,
    submit,
    rows: () => rows,
    operations,
    session,
    head,
    outcomes,
    unknown: (value = true) => {
      unknownCommit = value
    },
    fail: (collectionName: string | null) => {
      failWrite = collectionName
    },
  }
}

async function auditedReplacementDraft(
  f: ReturnType<typeof publicationFixture>,
  visibility: "ACTIVE" | "PAUSED" = "ACTIVE"
) {
  const before = mapServiceGigHeadDocumentToRecord(f.rows().get("services")![0])
  const after: ServiceGigHeadRecord = {
    ...before,
    version: before.version + 1,
    draftState: "DRAFT",
    readinessState: "READY",
    visibilityState: visibility,
    readiness: { ...before.readiness!, sourceDraftVersion: before.version },
    updatedAt: COMMAND_TIME,
  }
  f.rows().get("services")![0] = clone(
    mapServiceGigHeadToDocument(after)
  ) as unknown as Row
  const appended = await f.dependencies.runTransaction(
    {
      ...commandContext.repositoryContext,
      requestId: "replacement",
      correlationId: "replacement",
      idempotencyKeyDigest: "d".repeat(64),
    },
    (tx) =>
      f.dependencies.audit.append(tx, {
        eventId: "a0000000-0000-4000-8000-000000000001",
        targetType: "service_gig",
        targetId: SERVICE_ID,
        publicationId: before.activePublicationId,
        publicationRevision: before.lastPublicationRevision,
        actorType: "user",
        actorId: OWNER_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        actionCode: "service_gig.replacement.started",
        fromStateCode: "SUBMITTED",
        toStateCode: "DRAFT",
        reasonCode: null,
        requestId: "replacement",
        correlationId: "replacement",
        idempotencyKeyFingerprintRef: "d".repeat(64),
        policyVersions: { retention: TEST_RETENTION.retentionPolicyVersion },
        metadata: {
          sourcePublicationId: before.activePublicationId!,
          newSourceVersion: after.version,
          priorVersion: before.version,
          nextVersion: after.version,
          priorHeadDigest: publicationEvidenceDigest(before),
          nextHeadDigest: publicationEvidenceDigest(after),
        },
        occurredAt: COMMAND_TIME,
        createdAt: COMMAND_TIME,
        retention: TEST_RETENTION,
      })
  )
  expect(appended, JSON.stringify(appended)).toMatchObject({ ok: true })
  return after
}

function seedGovernedMedia(f: ReturnType<typeof publicationFixture>) {
  const head = {
    ...f.head,
    content: { ...f.head.content, mediaUploadIds: [UPLOAD_ID] },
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
    altText: "Synthetic cover",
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
  f.rows().set("uploads", [
    clone(mapUploadRecordToDocument(root)) as unknown as Row,
  ])
  f.rows().set("upload_references", [
    clone(mapUploadReferenceToDocument(draft)) as unknown as Row,
  ])
  f.rows().set(
    "upload_decisions",
    serviceMediaDecisions().map(
      (d) => clone(mapUploadDecisionToDocument(d)) as unknown as Row
    )
  )
  f.rows().get("services")![0] = clone(
    mapServiceGigHeadToDocument(head)
  ) as unknown as Row
  const prepare = vi
    .mocked(f.dependencies.prepareContent)
    .getMockImplementation()!
  vi.mocked(f.dependencies.prepareContent).mockImplementation((...args) => {
    const prepared = prepare(...args)
    const publicationPolicy = {
      ...SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
      policyVersion: "service-publication-governed-test-v1",
      mediaEligibilityMode: "GOVERNED_MEDIA" as const,
    }
    const policyAuthority = {
      ...prepared.snapshotInput.policyAuthority,
      publicationPolicyVersion: publicationPolicy.policyVersion,
    }
    return {
      ...prepared,
      publicationPolicy,
      policyDigest: publicationEvidenceDigest(publicationPolicy),
      snapshotInput: { ...prepared.snapshotInput, policyAuthority },
      snapshotAuthority: { ...prepared.snapshotAuthority, policyAuthority },
    }
  })
}

describe("P4.2 publication transaction using actual repositories", () => {
  it("requires an explicitly saved V1 intent for every new publication without changing legacy reads", async () => {
    const f = publicationFixture()
    const row = f.rows().get("services")![0]
    delete (row.content as { fulfillmentIntent?: unknown }).fulfillmentIntent
    expect(await f.submit()).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(f.rows().get("service_publications") ?? []).toHaveLength(0)
  })
  it("commits an immutable v2 ACTIVE candidate and bounded response, then replays", async () => {
    const f = publicationFixture()
    const result = await f.submit()
    expect(
      result,
      f.outcomes
        .map((e) => `${JSON.stringify(e)} ${e instanceof Error ? e.stack : ""}`)
        .join("\n")
    ).toMatchObject({ ok: true, statusCode: 201, idempotent: false })
    const publications = f.rows().get("service_publications")!
    expect(publications).toHaveLength(1)
    expect(publications[0]).toMatchObject({
      schemaVersion: 2,
      dispositionState: "ACTIVE",
      dispositionVersion: 1,
    })
    expect(f.rows().get("services")![0]).toMatchObject({
      version: 8,
      draftState: "SUBMITTED",
      moderationState: "NOT_REQUIRED",
      visibilityState: "ACTIVE",
    })
    expect(f.rows().get("unsafe_command_idempotency")![0]).toMatchObject({
      state: "COMPLETED",
      safeResponseRef: { statusCode: 201 },
    })
    expect(f.rows().get("audit_events")).toHaveLength(2)
    expect(await f.submit()).toEqual({ ...result, idempotent: true })
    expect(f.rows().get("service_publications")).toHaveLength(1)
    expect(JSON.stringify(result)).not.toMatch(
      /ownerUserId|snapshot|sourceManifest|profile|requestDigest/
    )
    const business = f.operations.filter((o) => o.session === f.session)
    expect(
      business.findIndex(
        (o) =>
          o.collection === "service_publication_fences" &&
          o.method === "findOneAndUpdate"
      )
    ).toBeLessThan(
      business.findIndex(
        (o) => o.collection === "provider_profiles" && o.method === "findOne"
      )
    )
  })
  it.each([
    "service_publications",
    "services",
    "audit_events",
    "service_publication_fences",
  ])("rolls back every business effect on %s failure", async (collection) => {
    const f = publicationFixture()
    f.fail(collection)
    expect(await f.submit()).toMatchObject({ ok: false })
    expect(f.rows().get("services")![0].version).toBe(7)
    expect(f.rows().get("service_publications") ?? []).toHaveLength(0)
    expect(f.rows().get("service_publication_fences") ?? []).toHaveLength(0)
    expect(f.rows().get("audit_events") ?? []).toHaveLength(0)
  })
  it("rolls back all business effects when atomic idempotency completion fails", async () => {
    const f = publicationFixture()
    vi.spyOn(
      f.dependencies.idempotency,
      "completeInTransaction"
    ).mockResolvedValue({
      ok: false,
      code: "UNAVAILABLE",
      message: "synthetic completion failure",
    })
    expect(await f.submit()).toMatchObject({ ok: false })
    expect(f.rows().get("services")![0].version).toBe(7)
    for (const collection of [
      "service_publications",
      "service_publication_fences",
      "audit_events",
    ])
      expect(f.rows().get(collection) ?? []).toHaveLength(0)
  })
  it("enforces current standard and verified capacity with the actual quota query", async () => {
    for (const [tier, limit] of [
      ["standard", 2],
      ["jnbk_verified_active", 5],
    ] as const) {
      const f = publicationFixture()
      f.rows().get("provider_profiles")![0].verificationTier = tier
      for (let index = 0; index < limit; index++)
        f.rows()
          .get("services")!
          .push({
            ...f.rows().get("services")![0],
            _id: `80000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
            activePublicationId: `70000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
            visibilityState: index % 2 ? "PAUSED" : "ACTIVE",
            adminSuppressionState: "DISABLED",
          })
      expect(await f.submit()).toMatchObject({
        ok: false,
        code: "PROVIDER_LIMIT_REACHED",
      })
      expect(f.rows().get("service_publications") ?? []).toHaveLength(0)
      const quota = f.operations.find((o) => o.method === "countDocuments")!
      expect(quota.filter).not.toHaveProperty("adminSuppressionState")
      expect(quota.session).toBe(f.session)
    }
  })
  it("returns unknown after a committed unknown outcome and reconciles the original response", async () => {
    const f = publicationFixture()
    f.unknown()
    expect(await f.submit()).toEqual({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
    })
    expect(f.rows().get("unsafe_command_idempotency")![0].state).toBe(
      "COMPLETED"
    )
  })
  it("preserves unknown even when its best-effort marker throws", async () => {
    const f = publicationFixture()
    f.unknown()
    vi.spyOn(
      f.dependencies.idempotency,
      "markUnknownCommitForReconciliation"
    ).mockRejectedValue(new Error("marker failed"))
    expect(await f.submit()).toEqual({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
    })
  })
  it("makes no durable claim for malformed input, inactive runtime or failed policy preflight", async () => {
    const f = publicationFixture()
    expect(
      await f.submit({ expectedVersion: 7, providerTier: "verified" })
    ).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(
      await submitServicePublication(
        commandContext,
        {
          serviceId: SERVICE_ID,
          body: { expectedVersion: 7 },
          keyFingerprint: "e".repeat(64),
        },
        { ...f.dependencies, environment: "production", executionEnabled: true }
      )
    ).toMatchObject({ ok: false, code: "FEATURE_INACTIVE" })
    vi.mocked(f.dependencies.prepareContent).mockImplementation(() => {
      throw new Error("missing policy")
    })
    expect(await f.submit()).toMatchObject({ ok: false })
    expect(f.rows().get("unsafe_command_idempotency") ?? []).toHaveLength(0)
  })
  it("replays after a later provider fence advance but rejects fence regression", async () => {
    const f = publicationFixture()
    const result = await f.submit()
    expect(result.ok).toBe(true)
    const fence = f.rows().get("service_publication_fences")![0]
    fence.epoch = 2
    fence.updatedAt = new Date(COMMAND_TIME.getTime() + 1000)
    expect(await f.submit()).toEqual({ ...result, idempotent: true })
    fence.epoch = 0
    expect(await f.submit()).toMatchObject({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
    })
  })
  it("does not authorize absence when a pre-existing fence changed", async () => {
    const f = publicationFixture()
    f.fail("service_publications")
    await f.submit()
    const claim = f.rows().get("unsafe_command_idempotency")![0]
    f.rows().set("service_publication_fences", [
      { _id: PROVIDER_ID, schemaVersion: 1, epoch: 1, updatedAt: COMMAND_TIME },
    ])
    expect(
      await reconcileServicePublication(
        commandContext,
        { recordId: claim._id as string, serviceId: SERVICE_ID },
        f.dependencies
      )
    ).toEqual({ outcome: "UNCERTAIN" })
  })
  it.each(["ACTIVE", "PAUSED"] as const)(
    "replaces quota-neutrally preserving %s and replays the original result across the audited descendant",
    async (visibility) => {
      const f = publicationFixture()
      const first = await f.submit()
      expect(first.ok).toBe(true)
      const originalSnapshot = clone(
        f.rows().get("service_publications")![0].snapshot
      )
      const next = await auditedReplacementDraft(f, visibility)
      // Provider already occupies its full quota; replacement still only advances the fence.
      f.rows()
        .get("services")!
        .push({
          ...f.rows().get("services")![0],
          _id: "a0000000-0000-4000-8000-000000000099",
        })
      const result = await f.submit(
        { expectedVersion: next.version },
        "f".repeat(64)
      )
      expect(
        result,
        JSON.stringify(f.outcomes) +
          f.outcomes.map((e) => (e instanceof Error ? e.stack : "")).join()
      ).toMatchObject({ ok: true, statusCode: 201 })
      expect(f.rows().get("services")![0]).toMatchObject({
        visibilityState: visibility,
        lastPublicationRevision: 2,
        version: next.version + 1,
      })
      expect(f.rows().get("service_publications")![0]).toMatchObject({
        dispositionState: "SUPERSEDED",
        dispositionVersion: 2,
      })
      expect(f.rows().get("service_publications")![0].snapshot).toEqual(
        originalSnapshot
      )
      expect(f.rows().get("service_publication_fences")![0].epoch).toBe(2)
      expect(await f.submit()).toEqual({ ...first, idempotent: true })
      f.rows().get("audit_events")!.splice(2, 1)
      expect(await f.submit()).toMatchObject({
        ok: false,
        code: "WRITE_OUTCOME_UNCERTAIN",
      })
    }
  )
  it("reconciles committed unknown without another business attempt or new identity", async () => {
    const f = publicationFixture()
    f.unknown()
    await f.submit()
    f.unknown(false)
    const reserved = f.rows().get("unsafe_command_idempotency")![0].resourceId
    expect(await f.submit()).toMatchObject({
      ok: true,
      idempotent: true,
      value: { resourceId: reserved },
    })
    expect(f.rows().get("service_publications")).toHaveLength(1)
  })
  it("reauthorizes a changed request and preserves dependency-unavailable failures", async () => {
    const f = publicationFixture()
    await f.submit()
    vi.mocked(f.dependencies.authorizeOwner).mockResolvedValue({
      ok: false,
      code: "FORBIDDEN",
      message: "denied",
    })
    expect(await f.submit({ expectedVersion: 8 })).toEqual({
      ok: false,
      code: "AUTHORIZATION_DENIED",
    })
    vi.mocked(f.dependencies.authorizeOwner).mockResolvedValue({
      ok: false,
      code: "UNAVAILABLE",
      message: "unavailable",
    })
    expect(await f.submit({ expectedVersion: 8 })).toEqual({
      ok: false,
      code: "UNAVAILABLE",
    })
  })
  it("proves absence then retries the same reservation, while rechecking current time authority", async () => {
    const f = publicationFixture()
    f.fail("service_publications")
    await f.submit()
    f.fail(null)
    const reserved = f.rows().get("unsafe_command_idempotency")![0].resourceId
    const later = new Date(COMMAND_TIME.getTime() + 60_000)
    const deps = { ...f.dependencies, now: () => later }
    const result = await submitServicePublication(
      commandContext,
      {
        serviceId: SERVICE_ID,
        body: { expectedVersion: 7 },
        keyFingerprint: "e".repeat(64),
      },
      deps
    )
    expect(result).toMatchObject({ ok: true, value: { resourceId: reserved } })
    expect(
      vi.mocked(f.dependencies.resolveAuthority).mock.calls.at(-1)?.[2]
    ).toEqual(later)
    expect(f.rows().get("unsafe_command_idempotency")).toHaveLength(1)
  })
  it("denies an absence-proven retry when current-time authority expired after the original claim", async () => {
    const f = publicationFixture()
    f.fail("service_publications")
    await f.submit()
    f.fail(null)
    const resolve = vi
      .mocked(f.dependencies.resolveAuthority)
      .getMockImplementation()!
    vi.mocked(f.dependencies.resolveAuthority).mockImplementation(
      (ctx, scope, at) =>
        at > COMMAND_TIME
          ? Promise.resolve({
              ok: false,
              code: "FORBIDDEN",
              message: "expired authority",
            })
          : resolve(ctx, scope, at)
    )
    expect(
      await submitServicePublication(
        commandContext,
        {
          serviceId: SERVICE_ID,
          body: { expectedVersion: 7 },
          keyFingerprint: "e".repeat(64),
        },
        {
          ...f.dependencies,
          now: () => new Date(COMMAND_TIME.getTime() + 60_000),
        }
      )
    ).toMatchObject({ ok: false, code: "AUTHORIZATION_DENIED" })
    expect(f.rows().get("service_publications") ?? []).toHaveLength(0)
  })
  it("background recovers expired IN_PROGRESS with exact absence without rerunning publication", async () => {
    const f = publicationFixture()
    f.fail("service_publications")
    await f.submit()
    f.fail(null)
    const claim = f.rows().get("unsafe_command_idempotency")![0]
    claim.state = "IN_PROGRESS"
    claim.safeResponseRef = null
    claim.leaseExpiresAt = new Date(COMMAND_TIME.getTime() + 900_000)
    const later = new Date(COMMAND_TIME.getTime() + 901_000)
    const uuid = vi.spyOn(f.dependencies, "uuid")
    const result = await processServicePublicationReconciliation(
      {
        queueContext: commandContext.repositoryContext,
        limit: 10,
        resolveOwnerContext: async () => commandContext,
      },
      { ...f.dependencies, now: () => later }
    )
    expect(result).toMatchObject({
      processed: 1,
      retryable: 1,
      uncertain: 0,
      operationalCodes: [],
    })
    expect(uuid).not.toHaveBeenCalled()
    expect(f.rows().get("service_publications") ?? []).toHaveLength(0)
    expect(f.rows().get("unsafe_command_idempotency")![0].state).toBe(
      "FAILED_RETRYABLE"
    )
  })
  it("commits governed TEST media end to end, then replaces and replays both original commands", async () => {
    const f = publicationFixture()
    seedGovernedMedia(f)
    const first = await f.submit()
    expect(
      first,
      JSON.stringify(first) + JSON.stringify(f.outcomes)
    ).toMatchObject({ ok: true })
    const original = f.rows().get("service_publications")![0].snapshot
    expect(f.rows().get("audit_events")).toHaveLength(4)
    expect(await f.submit()).toEqual({ ...first, idempotent: true })
    const next = await auditedReplacementDraft(f)
    const second = await f.submit(
      { expectedVersion: next.version },
      "f".repeat(64)
    )
    expect(
      second,
      JSON.stringify(second) + JSON.stringify(f.outcomes)
    ).toMatchObject({ ok: true })
    expect(f.rows().get("service_publications")![0].snapshot).toEqual(original)
    const candidate = f.rows().get("service_publications")![1].snapshot as {
      snapshot: { orderedMedia: { finalRoot: unknown }[] }
    }
    const root = mapUploadDocumentToRecord(f.rows().get("uploads")![0])
    expect(candidate.snapshot.orderedMedia[0]!.finalRoot).toEqual({
      rootVersion: 18,
      referenceEpoch: 3,
      activeReferenceCount: 2,
      activeReferenceSetDigest: root.activeReferenceSetDigest,
    })
    expect(await f.submit()).toEqual({ ...first, idempotent: true })
    expect(
      await f.submit({ expectedVersion: next.version }, "f".repeat(64))
    ).toEqual({ ...second, idempotent: true })
    const event = f
      .rows()
      .get("audit_events")!
      .find((row) => row.actionCode === "upload.reference.attached")!
    event.afterVersion = 999
    expect(await f.submit()).toMatchObject({
      ok: false,
      code: "WRITE_OUTCOME_UNCERTAIN",
    })
  })
})

describe("P4.2 publication outcome contract mapping", () => {
  it("maps repository failures to distinct publication failure codes", () => {
    expect(
      mapRepositoryFailureToPublication({
        code: "VERSION_CONFLICT",
        message: "stale version",
      })
    ).toBe("VERSION_CONFLICT")
    expect(
      mapRepositoryFailureToPublication({
        code: "STATE_CONFLICT",
        message: PUBLICATION_COMMAND_REASON.PROVIDER_LIMIT_REACHED,
      })
    ).toBe("PROVIDER_LIMIT_REACHED")
    expect(
      mapRepositoryFailureToPublication({
        code: "STATE_CONFLICT",
        message: PUBLICATION_COMMAND_REASON.LIFECYCLE_INELIGIBLE,
      })
    ).toBe("RESOURCE_STATE_INVALID")
    expect(
      mapRepositoryFailureToPublication({
        code: "STATE_CONFLICT",
        message: "transition:RESOURCE_STATE_INVALID",
      })
    ).toBe("RESOURCE_STATE_INVALID")
    expect(
      mapRepositoryFailureToPublication({
        code: "STATE_CONFLICT",
        message: "transition:SETTLEMENT_BENEFICIARY_REQUIRED",
      })
    ).toBe("SETTLEMENT_BENEFICIARY_REQUIRED")
    expect(
      mapRepositoryFailureToPublication({
        code: "STATE_CONFLICT",
        message: PUBLICATION_COMMAND_REASON.PUBLICATION_BASELINE_CHANGED,
      })
    ).toBe("VERSION_CONFLICT")
    expect(
      mapRepositoryFailureToPublication({
        code: "FORBIDDEN",
        message: PUBLICATION_AUTHORITY_DENIAL.SETTLEMENT_BENEFICIARY_REQUIRED,
      })
    ).toBe("SETTLEMENT_BENEFICIARY_REQUIRED")
    expect(
      mapRepositoryFailureToPublication({
        code: "FORBIDDEN",
        message: "capability denied",
      })
    ).toBe("AUTHORIZATION_DENIED")
    expect(
      mapRepositoryFailureToPublication({
        code: "STATE_CONFLICT",
        message: PUBLICATION_COMMAND_REASON.PUBLICATION_FENCE_CHANGED,
      })
    ).toBe("STATE_CONFLICT")
    expect(
      mapRepositoryFailureToPublication({
        code: "IDEMPOTENCY_CONFLICT",
        message: "different request",
      })
    ).toBe("IDEMPOTENCY_CONFLICT")
    expect(
      mapRepositoryFailureToPublication({
        code: "UNAVAILABLE",
        message: "dependency",
      })
    ).toBe("UNAVAILABLE")
  })
})
