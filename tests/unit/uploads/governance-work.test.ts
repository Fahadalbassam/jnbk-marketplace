import { describe, expect, it } from "vitest"

import {
  GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS,
  GOVERNANCE_WORK_RETRY_OFFSETS_MS,
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  GOVERNANCE_WORKER_PRINCIPAL_TYPE,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY,
  buildImmutableObjectProofFromR2Receipt,
  computeGovernanceWorkNextAttemptAt,
  computeServiceMediaVariantTransformAuthority,
  classifyGovernanceWorkProviderCode,
  createFakeTestMalwareEvidence,
  createFakeTestImageSafetyEvidence,
  digestNormalizedGovernanceEvidence,
  digestImmutableObjectProof,
  digestServiceMediaTargetManifestV2,
  digestServiceMediaTargetSetV2,
  digestVariantTransformAuthority,
  governanceWorkRetryOffsetMs,
  governanceWorkProviderCodeForStage,
  isServerInternalGovernanceWorkerPrincipal,
  isServiceMediaStageFailureForPersistence,
  mapServiceMediaR2WriteFailureToGovernance,
  mapServiceMediaSourceReadFailureToGovernance,
  projectGovernanceDimensions,
  rejectNonServerGovernanceWorkerPrincipal,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  serviceMediaTransformParametersDigest,
  validateServiceMediaTargetManifestV2,
  validateServiceMediaTargetSetV2Complete,
  validateNormalizedGovernanceEvidence,
  type ImmutableObjectProofV1,
  type NormalizedGovernanceFailureEvidenceV1,
  type NormalizedGovernanceDecisionEvidenceV1,
  type ServiceMediaExactTargetSlot,
  type UploadTargetObjectManifestV2,
  type UploadTargetSetV2,
} from "@/lib/uploads/governance-work"
import { digestServiceMediaGovernanceCommand } from "@/lib/uploads/canonical"
import type { UploadObjectManifest } from "@/lib/uploads/contracts"
import {
  buildServiceMediaR2DerivativeObjectKey,
  digestServiceMediaR2DerivativeObjectIdentity,
} from "@/lib/uploads/derivative-key"
import { resolveServiceMediaProviderStorageAdapters } from "@/lib/uploads/runtime-boundary"
import { loadServiceMediaGovernanceRuntimeConfig } from "@/lib/config/service-media-governance-runtime"
import { SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST } from "@/lib/uploads/policy"
import type { VerifiedR2DerivativeReceiptV1 } from "@/lib/uploads/storage/r2-service-media"

const SOURCE: UploadObjectManifest = Object.freeze({
  schemaVersion: 1,
  manifestId: "55555555-5555-4555-8555-555555555555",
  manifestDigest: "a".repeat(64),
  storageProvider: "TEST_FAKE",
  bucketCode: "quarantine",
  objectKey: "quarantine/source.webp",
  objectVersion: "v1",
  checksumAlgorithm: "sha256",
  checksumDigest: "b".repeat(64),
  actualSizeBytes: 1024,
  detectedMimeType: "image/webp",
  bindingPolicyId: "test-binding",
  bindingPolicyVersion: "v1",
  boundAtIso: "2026-08-24T00:00:00.000Z",
})

const R2_HMAC_SECRET = Buffer.alloc(32, 6).toString("base64url")
const PRODUCTION_DECODER_FINGERPRINT = "9".repeat(64)

function verifiedR2Receipt(
  slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]!
): VerifiedR2DerivativeReceiptV1 {
  const expectedSha256 = "e".repeat(64)
  const transformParametersDigest = serviceMediaTransformParametersDigest(
    slot.variant,
    {
      authorityClass: "PRODUCTION",
      decoderFingerprintDigest: PRODUCTION_DECODER_FINGERPRINT,
    }
  )
  const variantTransformAuthorityDigest =
    computeServiceMediaVariantTransformAuthority(SOURCE, slot, {
      authorityClass: "PRODUCTION",
      decoderFingerprintDigest: PRODUCTION_DECODER_FINGERPRINT,
    })
  const objectIdentityDigest = digestServiceMediaR2DerivativeObjectIdentity({
    sourceManifestDigest: SOURCE.manifestDigest,
    sourceObjectVersion: SOURCE.objectVersion,
    sourceSha256: SOURCE.checksumDigest,
    transformParametersDigest,
    variant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
  })
  const identity = Object.freeze({
    storageProvider: "R2" as const,
    logicalBucketCode: "public_derivative" as const,
    objectKey: buildServiceMediaR2DerivativeObjectKey({
      objectIdentityDigest,
      hmacSecretBase64Url: R2_HMAC_SECRET,
    }),
    objectIdentityDigest,
    applicationObjectVersion: `sha256-${expectedSha256}`,
    expectedSizeBytes: 100,
    expectedSha256,
    expectedContentType: "image/webp" as const,
    sourceManifestDigest: SOURCE.manifestDigest,
    sourceObjectVersion: SOURCE.objectVersion,
    sourceSha256: SOURCE.checksumDigest,
    transformParametersDigest,
    variantTransformAuthorityDigest,
    technicalVariant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
  })
  return Object.freeze({
    identity,
    storageEntityTag: "etag-proof-1",
    recomputedSizeBytes: identity.expectedSizeBytes,
    recomputedSha256: identity.expectedSha256,
    postWriteReadVerified: true,
    proofMethod: "HEAD_IFMATCH_FULL_GET_FINAL_HEAD_V1",
    verifiedAt: new Date("2026-08-31T00:00:00.000Z"),
    conditionalCreate: true,
  }) as VerifiedR2DerivativeReceiptV1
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
    objectIdentityDigest: "d".repeat(64),
    applicationObjectVersion: `sha256-${variant}`,
    storageEntityTag: "etag-test",
    exactSizeBytes: 100,
    sha256: "e".repeat(64),
    contentType: "image/webp" as const,
    sourceManifestDigest: SOURCE.manifestDigest,
    transformParametersDigest: serviceMediaTransformParametersDigest(variant),
    variantTransformAuthorityDigest: authorityDigest,
    technicalVariant: variant,
    targetMaximumWidth: width,
    conditionalCreate: true as const,
    postWriteReadVerified: true as const,
    verifiedAt: new Date("2026-08-24T00:00:00.000Z"),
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
  const authority = computeServiceMediaVariantTransformAuthority(SOURCE, {
    variant,
    targetMaximumWidth: width,
    relationshipType: relationship,
  } as (typeof SERVICE_MEDIA_EXACT_TARGET_SLOTS)[number])
  const proof = fakeProof(variant, width, authority)
  const manifestIds = {
    THUMBNAIL: "66666666-6666-4666-8666-666666666661",
    PREVIEW: "66666666-6666-4666-8666-666666666662",
    PRIMARY: "66666666-6666-4666-8666-666666666663",
  } as const
  const facts = Object.freeze({
    schemaVersion: 2,
    manifestId: manifestIds[variant],
    role: "PUBLIC_DERIVATIVE",
    variant,
    storageProvider: "TEST_FAKE",
    bucketCode: "public_derivative",
    objectKey: `derivatives/${variant.toLowerCase()}.webp`,
    objectVersion: `sha256-${variant}`,
    checksumAlgorithm: "sha256",
    checksumDigest: "e".repeat(64),
    actualSizeBytes: 100,
    detectedMimeType: "image/webp",
    sourceManifestDigest: SOURCE.manifestDigest,
    relationshipType: relationship,
    transformPolicyId: "service-media-derivatives-v1",
    transformPolicyVersion: "v1",
    transformParametersDigest: serviceMediaTransformParametersDigest(variant),
    bindingPolicyId: "service-media-derivative-bind-v1",
    bindingPolicyVersion: "v1",
    boundAtIso: "2026-08-24T00:00:00.000Z",
    targetMaximumWidth: width,
    variantTransformAuthorityDigest: authority,
    immutableObjectProof: proof,
  })
  return Object.freeze({
    ...facts,
    manifestDigest: digestServiceMediaTargetManifestV2(facts),
  })
}

function productionR2TargetManifest(
  slot: ServiceMediaExactTargetSlot
): UploadTargetObjectManifestV2 {
  const receipt = verifiedR2Receipt(slot)
  const proof = buildImmutableObjectProofFromR2Receipt(receipt, R2_HMAC_SECRET)
  if (!proof) {
    throw new TypeError("Expected exact production R2 proof")
  }
  const manifestIds = {
    THUMBNAIL: "77777777-7777-4777-8777-777777777771",
    PREVIEW: "77777777-7777-4777-8777-777777777772",
    PRIMARY: "77777777-7777-4777-8777-777777777773",
  } as const
  const facts = Object.freeze({
    schemaVersion: 2 as const,
    manifestId: manifestIds[slot.variant],
    role: "PUBLIC_DERIVATIVE" as const,
    variant: slot.variant,
    storageProvider: "R2" as const,
    bucketCode: "public_derivative" as const,
    objectKey: receipt.identity.objectKey,
    objectVersion: receipt.identity.applicationObjectVersion,
    checksumAlgorithm: "sha256" as const,
    checksumDigest: receipt.identity.expectedSha256,
    actualSizeBytes: receipt.identity.expectedSizeBytes,
    detectedMimeType: "image/webp" as const,
    sourceManifestDigest: SOURCE.manifestDigest,
    relationshipType: slot.relationshipType,
    transformPolicyId: "service-media-derivatives-v1" as const,
    transformPolicyVersion: "v1" as const,
    transformParametersDigest: receipt.identity.transformParametersDigest,
    bindingPolicyId: "service-media-derivative-bind-v1" as const,
    bindingPolicyVersion: "v1" as const,
    boundAtIso: "2026-08-31T00:00:00.000Z",
    targetMaximumWidth: slot.targetMaximumWidth,
    variantTransformAuthorityDigest:
      receipt.identity.variantTransformAuthorityDigest,
    immutableObjectProof: proof,
  })
  return Object.freeze({
    ...facts,
    manifestDigest: digestServiceMediaTargetManifestV2(facts),
  })
}

describe("governance work authority contracts", () => {
  it("accepts only server-internal worker principal", () => {
    expect(
      isServerInternalGovernanceWorkerPrincipal({
        principalType: GOVERNANCE_WORKER_PRINCIPAL_TYPE,
        principalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
        leaseOwnerId: "worker-run-00000001",
      })
    ).toBe(true)
    expect(
      isServerInternalGovernanceWorkerPrincipal({
        principalType: "user",
        principalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
        leaseOwnerId: "worker-run-00000001",
      })
    ).toBe(false)
    expect(
      rejectNonServerGovernanceWorkerPrincipal({ principalType: "user" })
    ).toBe(true)
  })

  it("locks retry schedule to 1m/5m/15m/1h/6h with max five attempts", () => {
    expect(GOVERNANCE_WORK_RETRY_OFFSETS_MS).toEqual([
      60_000, 300_000, 900_000, 3_600_000, 21_600_000,
    ])
    expect(GOVERNANCE_WORK_MAX_PROCESSING_ATTEMPTS).toBe(5)
    expect(governanceWorkRetryOffsetMs(6)).toBeNull()
    const origin = new Date("2026-08-24T00:00:00.000Z")
    const jitterIdentity = "44444444-4444-4444-8444-444444444444"
    GOVERNANCE_WORK_RETRY_OFFSETS_MS.forEach((offsetMs, index) => {
      const attemptNumber = index + 1
      const scheduled = computeGovernanceWorkNextAttemptAt(
        origin,
        attemptNumber,
        jitterIdentity
      )
      const repeated = computeGovernanceWorkNextAttemptAt(
        origin,
        attemptNumber,
        jitterIdentity
      )
      expect(scheduled?.getTime()).toBe(repeated?.getTime())
      expect(scheduled!.getTime()).toBeGreaterThanOrEqual(
        origin.getTime() + offsetMs
      )
      expect(scheduled!.getTime()).toBeLessThanOrEqual(
        origin.getTime() + offsetMs + Math.floor(offsetMs * 0.1)
      )
    })
    expect(
      computeGovernanceWorkNextAttemptAt(origin, 6, jitterIdentity)
    ).toBeNull()
  })

  it("keeps governance dimensions independent and never publication-ready", () => {
    const projection = projectGovernanceDimensions({
      malwareResult: "SAFE",
      mediaIntegrityResult: "PENDING",
      imageSafetyResult: null,
      contentModerationResult: null,
      derivativesWorkStatus: null,
      targetSetValid: false,
      rootFinalized: false,
      governanceSealSchemaVersion: null,
      normalizedEvidenceCurrent: false,
    })
    expect(projection.malwareSafe).toBe(true)
    expect(projection.imageInspectionSafe).toBe(false)
    expect(projection.imageSafetySafe).toBe(false)
    expect(projection.derivativesReady).toBe(false)
    expect(projection.publicationReady).toBe(false)

    const fakeSafe = projectGovernanceDimensions({
      malwareResult: "SAFE",
      mediaIntegrityResult: "SAFE",
      imageSafetyResult: "SAFE",
      contentModerationResult: "SAFE",
      derivativesWorkStatus: "SUCCEEDED",
      targetSetValid: true,
      rootFinalized: true,
      governanceSealSchemaVersion: 3,
      normalizedEvidenceCurrent: true,
    })
    expect(fakeSafe.derivativesReady).toBe(true)
    expect(fakeSafe.publicationReady).toBe(false)
    expect(
      projectGovernanceDimensions({
        ...{
          malwareResult: "SAFE" as const,
          mediaIntegrityResult: "SAFE" as const,
          imageSafetyResult: "SAFE" as const,
          contentModerationResult: "SAFE" as const,
          derivativesWorkStatus: "SUCCEEDED" as const,
          targetSetValid: true,
          rootFinalized: true,
          normalizedEvidenceCurrent: true,
        },
        governanceSealSchemaVersion: 2,
      }).derivativesReady
    ).toBe(false)
  })

  it("registers unmistakable fake provider identities", () => {
    expect(P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode).toBe(
      "test-fake-malware-v1"
    )
    expect(P3_2A_FAKE_PROVIDER_REGISTRY.IMAGE_SAFETY.providerCode).toBe(
      "test-fake-image-safety-v1"
    )
    expect(P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.authorityClass).toBe(
      "TEST_FAKE"
    )
  })

  it("registers production Sharp engine tuples separately from P3.2A fakes", () => {
    expect(
      P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
    ).toMatchObject({
      engineAuthorityClass: "PRODUCTION",
      engineCode: "service-media-sharp-inspection-v1",
      policyId: "service-media-integrity-v1",
    })
    expect(P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.DERIVATIVES).toMatchObject({
      engineAuthorityClass: "PRODUCTION",
      engineCode: "service-media-sharp-derivatives-v1",
      policyId: "service-media-derivatives-v1",
    })
    const fakeAuthority = computeServiceMediaVariantTransformAuthority(
      SOURCE,
      SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]!
    )
    const productionAuthority = computeServiceMediaVariantTransformAuthority(
      SOURCE,
      SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]!,
      {
        authorityClass: "PRODUCTION",
        decoderFingerprintDigest: "e".repeat(64),
      }
    )
    expect(productionAuthority).not.toBe(fakeAuthority)
  })

  it("uses a closed mode/stage provider registry and keeps missing production policy authorities absent", () => {
    expect(governanceWorkProviderCodeForStage("MEDIA_INTEGRITY")).toBe(
      "test-fake-media-integrity-v1"
    )
    expect(
      governanceWorkProviderCodeForStage("MEDIA_INTEGRITY", "PRODUCTION")
    ).toBe("service-media-sharp-inspection-v1")
    expect(
      governanceWorkProviderCodeForStage("DERIVATIVES", "PRODUCTION")
    ).toBe("service-media-sharp-derivatives-v1")
    expect(
      governanceWorkProviderCodeForStage("IMAGE_SAFETY", "PRODUCTION")
    ).toBeNull()
    expect(
      governanceWorkProviderCodeForStage(
        "CONTENT_MODERATION",
        "PRODUCTION"
      )
    ).toBeNull()
    expect(
      classifyGovernanceWorkProviderCode(
        "MEDIA_INTEGRITY",
        "service-media-sharp-inspection-v1"
      )
    ).toBe("PRODUCTION")
    expect(
      classifyGovernanceWorkProviderCode("MEDIA_INTEGRITY", "arbitrary")
    ).toBeNull()
  })

  it("accepts the locked first malware evidence lineage at governance epoch zero", () => {
    const evidence = createFakeTestMalwareEvidence({
      source: SOURCE,
      attemptId: "11111111-1111-4111-8111-111111111111",
      leaseId: "22222222-2222-4222-8222-222222222222",
      leaseOwnerId: "worker-run-00000001",
      claimReceiptDigest: "c".repeat(64),
      rootVersionAtClaim: 2,
      governanceEpochAtClaim: 0,
      scanPolicyDigest: "d".repeat(64),
      observedAt: new Date("2026-08-31T00:00:00.000Z"),
    })
    expect(
      validateNormalizedGovernanceEvidence({
        kind: "MALWARE_RESULT",
        evidence,
      })
    ).toBe(true)
  })

  it("accepts only exact fake normalized evidence with a canonical digest", () => {
    const evidence = createFakeTestImageSafetyEvidence({
      source: SOURCE,
      workId: "11111111-1111-4111-8111-111111111111",
      workVersionAtClaim: 2,
      attemptId: "22222222-2222-4222-8222-222222222222",
      leaseId: "33333333-3333-4333-8333-333333333333",
      leaseOwnerId: "worker-run-00000001",
      claimReceiptDigest: "f".repeat(64),
      rootVersionAtClaim: 3,
      governanceEpochAtClaim: 1,
      policyDigest: "c".repeat(64),
      observedAt: new Date("2026-08-24T00:00:00.000Z"),
    })
    const envelope = Object.freeze({
      kind: "EXTERNAL_POLICY_RESULT" as const,
      evidence,
    })
    expect(validateNormalizedGovernanceEvidence(envelope)).toBe(true)
    expect(
      validateNormalizedGovernanceEvidence({
        ...envelope,
        evidence: { ...evidence, providerAuthorityClass: "PRODUCTION" },
      } as never)
    ).toBe(false)
    expect(
      validateNormalizedGovernanceEvidence({
        ...envelope,
        evidence: { ...evidence, unexpected: true },
      } as never)
    ).toBe(false)
  })

  it("accepts only the exact production media-integrity failure registry", () => {
    const registry =
      P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
    const makeEnvelope = (
      overrides: Partial<NormalizedGovernanceFailureEvidenceV1> = {}
    ): NormalizedGovernanceDecisionEvidenceV1 => {
      const evidence = Object.freeze({
        schemaVersion: 1 as const,
        decisionType: "MEDIA_INTEGRITY" as const,
        sourceManifestDigest: SOURCE.manifestDigest,
        sourceObjectVersion: SOURCE.objectVersion,
        sourceSha256: SOURCE.checksumDigest,
        sourceSizeBytes: SOURCE.actualSizeBytes,
        workId: "11111111-1111-4111-8111-111111111111",
        workVersionAtClaim: 2,
        attemptId: "22222222-2222-4222-8222-222222222222",
        leaseId: "33333333-3333-4333-8333-333333333333",
        leaseOwnerId: "worker-run-00000001",
        claimReceiptDigest: "f".repeat(64),
        rootVersionAtClaim: 3,
        governanceEpochAtClaim: 1,
        policyId: registry.policyId,
        policyVersion: registry.policyVersion,
        policyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
        authorityClass: registry.engineAuthorityClass,
        authorityCode: registry.engineCode,
        authorityContractVersion: registry.engineContractVersion,
        authorityFingerprintDigest: digestServiceMediaGovernanceCommand({
          authorityClass: registry.engineAuthorityClass,
          authorityCode: registry.engineCode,
          authorityContractVersion: registry.engineContractVersion,
        }),
        failureClass: "DEPENDENCY_UNAVAILABLE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
        failureCode: "IMAGE_ENGINE_TIMEOUT",
        observedAt: new Date("2026-08-31T00:00:00.000Z"),
        evidenceDigest: "0".repeat(64),
        ...overrides,
      }) as NormalizedGovernanceFailureEvidenceV1
      const unsigned = Object.freeze({
        kind: "GOVERNANCE_FAILURE" as const,
        evidence,
      })
      return Object.freeze({
        ...unsigned,
        evidence: Object.freeze({
          ...evidence,
          evidenceDigest: digestNormalizedGovernanceEvidence(unsigned),
        }),
      })
    }

    expect(validateNormalizedGovernanceEvidence(makeEnvelope())).toBe(true)
    const fakeRegistry = P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY
    const fakeAuthority = {
      authorityClass: fakeRegistry.engineAuthorityClass,
      authorityCode: fakeRegistry.engineCode,
      authorityContractVersion: fakeRegistry.engineContractVersion,
      authorityFingerprintDigest: digestServiceMediaGovernanceCommand({
        authorityClass: fakeRegistry.engineAuthorityClass,
        authorityCode: fakeRegistry.engineCode,
        authorityContractVersion: fakeRegistry.engineContractVersion,
      }),
    } as const
    expect(
      validateNormalizedGovernanceEvidence(
        makeEnvelope({
          ...fakeAuthority,
          failureCode: "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
        })
      )
    ).toBe(true)
    expect(
      validateNormalizedGovernanceEvidence(
        makeEnvelope({
          ...fakeAuthority,
          failureCode: "IMAGE_ENGINE_TIMEOUT",
        })
      )
    ).toBe(false)
    expect(
      validateNormalizedGovernanceEvidence(
        makeEnvelope({
          ...fakeAuthority,
          failureClass: "IMAGE_POLICY_REJECTED",
          failureDisposition: "TERMINAL_REJECT",
          failureCode: "IMAGE_SAFETY_POLICY_REJECTED",
        })
      )
    ).toBe(false)
    expect(
      validateNormalizedGovernanceEvidence(
        makeEnvelope({ failureCode: "ARBITRARY_ENGINE_TIMEOUT" })
      )
    ).toBe(false)
    expect(
      validateNormalizedGovernanceEvidence(
        makeEnvelope({ authorityFingerprintDigest: "e".repeat(64) })
      )
    ).toBe(false)
    expect(
      validateNormalizedGovernanceEvidence(
        makeEnvelope({ decisionType: "IMAGE_SAFETY" })
      )
    ).toBe(false)
    expect(
      validateNormalizedGovernanceEvidence(
        makeEnvelope({ decisionType: "CONTENT_MODERATION" })
      )
    ).toBe(false)
  })

  it("isolates image-safety policy rejection from integrity and derivatives", () => {
    const failure = Object.freeze({
      failureClass: "IMAGE_POLICY_REJECTED" as const,
      failureDisposition: "TERMINAL_REJECT" as const,
      failureCode: "IMAGE_SAFETY_POLICY_REJECTED" as const,
    })

    expect(
      isServiceMediaStageFailureForPersistence(
        failure,
        "IMAGE_SAFETY",
        "TEST_FAKE"
      )
    ).toBe(true)
    expect(
      isServiceMediaStageFailureForPersistence(
        failure,
        "MEDIA_INTEGRITY",
        "TEST_FAKE"
      )
    ).toBe(false)
    expect(
      isServiceMediaStageFailureForPersistence(
        failure,
        "DERIVATIVES",
        "TEST_FAKE"
      )
    ).toBe(false)
    expect(
      isServiceMediaStageFailureForPersistence(
        failure,
        "IMAGE_SAFETY",
        "PRODUCTION"
      )
    ).toBe(false)
  })
})

describe("service media exact target set v2", () => {
  it("requires exactly 480/960/1600 WebP derivatives", () => {
    const targets = Object.freeze([
      targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
      targetManifest("PREVIEW", 960, "SANITIZED_DERIVATIVE"),
      targetManifest("PRIMARY", 1600, "SANITIZED_DERIVATIVE"),
    ])
    const digest = digestServiceMediaTargetSetV2({
      sourceManifestDigest: SOURCE.manifestDigest,
      transformPolicyId: "service-media-derivatives-v1",
      transformPolicyVersion: "v1",
      targets,
    })
    const targetSet: UploadTargetSetV2 = Object.freeze({
      schemaVersion: 2,
      sourceManifestDigest: SOURCE.manifestDigest,
      targetCount: 3,
      targetSetDigest: digest,
      targets,
    })
    expect(validateServiceMediaTargetSetV2Complete(SOURCE, targetSet)).toEqual({
      ok: true,
    })
  })

  it("rejects partial, duplicate, and wrong transform authority sets", () => {
    const partial = Object.freeze([
      targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
    ])
    expect(
      validateServiceMediaTargetSetV2Complete(
        SOURCE,
        Object.freeze({
          schemaVersion: 2,
          sourceManifestDigest: SOURCE.manifestDigest,
          targetCount: 3,
          targetSetDigest: "f".repeat(64),
          targets: partial,
        })
      )
    ).toMatchObject({ ok: false, code: "TARGET_COUNT_INVALID" })

    const duplicate = Object.freeze([
      targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
      targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
      targetManifest("PRIMARY", 1600, "SANITIZED_DERIVATIVE"),
    ])
    expect(
      validateServiceMediaTargetSetV2Complete(
        SOURCE,
        Object.freeze({
          schemaVersion: 2,
          sourceManifestDigest: SOURCE.manifestDigest,
          targetCount: 3,
          targetSetDigest: "f".repeat(64),
          targets: duplicate,
        })
      )
    ).toMatchObject({ ok: false, code: "DUPLICATE_VARIANT" })

    const wrongAuthority = targetManifest(
      "PREVIEW",
      960,
      "SANITIZED_DERIVATIVE"
    )
    const tampered = Object.freeze({
      ...wrongAuthority,
      variantTransformAuthorityDigest: "0".repeat(64),
    })
    expect(
      validateServiceMediaTargetSetV2Complete(
        SOURCE,
        Object.freeze({
          schemaVersion: 2,
          sourceManifestDigest: SOURCE.manifestDigest,
          targetCount: 3,
          targetSetDigest: "f".repeat(64),
          targets: Object.freeze([
            targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
            tampered,
            targetManifest("PRIMARY", 1600, "SANITIZED_DERIVATIVE"),
          ]),
        })
      )
    ).toMatchObject({ ok: false, code: "TRANSFORM_AUTHORITY_MISMATCH" })
  })

  it("changes target-set digest when variant authority changes", () => {
    const baseTargets = Object.freeze([
      targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
      targetManifest("PREVIEW", 960, "SANITIZED_DERIVATIVE"),
      targetManifest("PRIMARY", 1600, "SANITIZED_DERIVATIVE"),
    ])
    const baseDigest = digestServiceMediaTargetSetV2({
      sourceManifestDigest: SOURCE.manifestDigest,
      transformPolicyId: "service-media-derivatives-v1",
      transformPolicyVersion: "v1",
      targets: baseTargets,
    })
    const changedTargets = Object.freeze([
      baseTargets[0]!,
      Object.freeze({
        ...baseTargets[1]!,
        variantTransformAuthorityDigest: "0".repeat(64),
      }),
      baseTargets[2]!,
    ])
    const changedDigest = digestServiceMediaTargetSetV2({
      sourceManifestDigest: SOURCE.manifestDigest,
      transformPolicyId: "service-media-derivatives-v1",
      transformPolicyVersion: "v1",
      targets: changedTargets,
    })
    expect(changedDigest).not.toBe(baseDigest)
    expect(
      digestVariantTransformAuthority({
        sourceManifestDigest: SOURCE.manifestDigest,
        sourceObjectVersion: SOURCE.objectVersion,
        sourceSha256: SOURCE.checksumDigest,
        transformPolicyId: "service-media-derivatives-v1",
        transformPolicyVersion: "v1",
        transformParametersDigest:
          serviceMediaTransformParametersDigest("PREVIEW"),
        technicalVariant: "PREVIEW",
        targetMaximumWidth: 960,
        relationshipType: "SANITIZED_DERIVATIVE",
      })
    ).toBe(
      computeServiceMediaVariantTransformAuthority(SOURCE, {
        variant: "PREVIEW",
        targetMaximumWidth: 960,
        relationshipType: "SANITIZED_DERIVATIVE",
      })
    )
  })

  it("keeps P3.2C provider storage bundle resolver unavailable", () => {
    const config = loadServiceMediaGovernanceRuntimeConfig({})
    expect(resolveServiceMediaProviderStorageAdapters(config)).toBeNull()
  })

  it("preserves omitted and empty TEST_FAKE storage-authority options", () => {
    const target = targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE")
    const slot = {
      variant: "THUMBNAIL" as const,
      targetMaximumWidth: 480 as const,
      relationshipType: "THUMBNAIL_DERIVATIVE" as const,
    }
    expect(validateServiceMediaTargetManifestV2(SOURCE, target, slot)).toBe(
      true
    )
    expect(validateServiceMediaTargetManifestV2(SOURCE, target, slot, {})).toBe(
      true
    )
    expect(
      validateServiceMediaTargetManifestV2(SOURCE, target, slot, {
        storageAuthority: "TEST_FAKE",
      })
    ).toBe(true)
    for (const invalidOptions of [
      null,
      false,
      0,
      "",
      { decoderFingerprintDigest: "d".repeat(64) },
      {
        authorityClass: "TEST_FAKE",
        decoderFingerprintDigest: "d".repeat(64),
      },
    ]) {
      expect(
        validateServiceMediaTargetManifestV2(
          SOURCE,
          target,
          slot,
          invalidOptions as never
        )
      ).toBe(false)
    }
    for (const invalidSlot of [
      { ...slot, variant: "ARBITRARY" },
      { ...slot, targetMaximumWidth: 960 },
      { ...slot, unexpected: true },
      {
        get variant() {
          return "THUMBNAIL"
        },
        targetMaximumWidth: 480,
        relationshipType: "THUMBNAIL_DERIVATIVE",
      },
    ]) {
      expect(
        validateServiceMediaTargetManifestV2(
          SOURCE,
          target,
          invalidSlot as never
        )
      ).toBe(false)
    }
    expect(
      validateServiceMediaTargetManifestV2(SOURCE, target, slot, {
        unknown: true,
      } as never)
    ).toBe(false)
  })

  it("rejects malformed or cross-authority options for complete target sets", () => {
    const targets = Object.freeze([
      targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
      targetManifest("PREVIEW", 960, "SANITIZED_DERIVATIVE"),
      targetManifest("PRIMARY", 1600, "SANITIZED_DERIVATIVE"),
    ])
    const targetSet: UploadTargetSetV2 = Object.freeze({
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
    expect(
      validateServiceMediaTargetSetV2Complete(SOURCE, targetSet, {
        storageAuthority: "TEST_FAKE",
      })
    ).toEqual({ ok: true })
    for (const invalidOptions of [
      null,
      false,
      0,
      "",
      { decoderFingerprintDigest: "d".repeat(64) },
      {
        authorityClass: "TEST_FAKE",
        decoderFingerprintDigest: "d".repeat(64),
      },
      { unknown: true },
    ]) {
      expect(
        validateServiceMediaTargetSetV2Complete(
          SOURCE,
          targetSet,
          invalidOptions as never
        )
      ).toEqual({ ok: false, code: "TRANSFORM_AUTHORITY_MISMATCH" })
    }
    for (const malformedTargets of [null, { length: 3 }]) {
      expect(
        validateServiceMediaTargetSetV2Complete(SOURCE, {
          ...targetSet,
          targets: malformedTargets,
        } as never)
      ).toEqual({ ok: false, code: "TARGET_COUNT_INVALID" })
    }
  })

  it("builds R2 proof only from an exact runtime-verified receipt", () => {
    const receipt = verifiedR2Receipt()
    const proof = buildImmutableObjectProofFromR2Receipt(
      receipt,
      R2_HMAC_SECRET
    )
    expect(proof).not.toBeNull()
    expect(proof?.storageProvider).toBe("R2")
    if (proof) {
      const { proofDigest, ...facts } = proof
      expect(proofDigest).toBe(digestImmutableObjectProof(facts))
    }
  })

  it("rejects forged or malformed R2 receipts at runtime", () => {
    const receipt = verifiedR2Receipt()
    const hostileDate = new Date("2026-08-31T00:00:00.000Z")
    Object.defineProperty(hostileDate, "getTime", {
      value: () => {
        throw new TypeError("hostile date")
      },
    })
    const forgedReceipts: unknown[] = [
      new Proxy(receipt, {
        ownKeys() {
          throw new TypeError("hostile receipt")
        },
      }),
      { ...receipt, conditionalCreate: false },
      { ...receipt, postWriteReadVerified: false },
      { ...receipt, proofMethod: "HEAD_ONLY" },
      { ...receipt, storageEntityTag: '"etag-proof-1"' },
      { ...receipt, storageEntityTag: 123 },
      { ...receipt, storageEntityTag: Symbol("etag") },
      { ...receipt, verifiedAt: new Date(Number.NaN) },
      { ...receipt, verifiedAt: hostileDate },
      { ...receipt, unexpected: true },
      {
        ...receipt,
        identity: { ...receipt.identity, storageProvider: "TEST_FAKE" },
      },
      {
        ...receipt,
        identity: {
          ...receipt.identity,
          applicationObjectVersion: "sha256-" + "0".repeat(64),
        },
      },
      {
        ...receipt,
        identity: {
          ...receipt.identity,
          sourceObjectVersion: Symbol("version"),
        },
      },
      {
        ...receipt,
        identity: {
          ...receipt.identity,
          technicalVariant: "THUMBNAIL",
          targetMaximumWidth: 960,
        },
      },
      {
        ...receipt,
        identity: {
          ...receipt.identity,
          variantTransformAuthorityDigest: "d".repeat(64),
        },
      },
      {
        ...receipt,
        identity: { ...receipt.identity, unexpected: true },
      },
    ]
    for (const forged of forgedReceipts) {
      expect(
        buildImmutableObjectProofFromR2Receipt(
          forged as VerifiedR2DerivativeReceiptV1,
          R2_HMAC_SECRET
        )
      ).toBeNull()
    }
    expect(
      buildImmutableObjectProofFromR2Receipt(receipt, "not-base64url")
    ).toBeNull()
    expect(
      buildImmutableObjectProofFromR2Receipt(
        receipt,
        Buffer.alloc(32, 7).toString("base64url")
      )
    ).toBeNull()
  })

  it("rejects forged R2 failure tuples before governance persistence", () => {
    expect(
      mapServiceMediaSourceReadFailureToGovernance({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_SOURCE_TIMEOUT",
      })
    ).toEqual({
      failureClass: "R2_FAILURE",
      failureDisposition: "RETRYABLE_TO_MAX_FIVE",
      failureCode: "R2_SOURCE_TIMEOUT",
    })
    expect(() =>
      mapServiceMediaSourceReadFailureToGovernance({
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_ILLEGAL_CAST_CODE",
      } as never)
    ).toThrow("Invalid service media source-read failure")
    expect(() =>
      mapServiceMediaR2WriteFailureToGovernance({
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "R2_DERIVATIVE_SHA256_MISMATCH",
      } as never)
    ).toThrow("Invalid service media R2-write failure")
  })

  it("rejects hybrid production-R2 selection without production image authority", () => {
    const target = targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE")
    expect(
      validateServiceMediaTargetManifestV2(
        SOURCE,
        target,
        {
          variant: "THUMBNAIL",
          targetMaximumWidth: 480,
          relationshipType: "THUMBNAIL_DERIVATIVE",
        },
        {
          storageAuthority: "P3_2C_PRODUCTION_R2",
        }
      )
    ).toBe(false)
  })

  it("accepts only the exact production-image and production-R2 target set", () => {
    const options = Object.freeze({
      authorityClass: "PRODUCTION" as const,
      decoderFingerprintDigest: PRODUCTION_DECODER_FINGERPRINT,
      storageAuthority: "P3_2C_PRODUCTION_R2" as const,
    })
    const targets = Object.freeze(
      SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((slot) =>
        productionR2TargetManifest(slot)
      )
    )
    for (const [index, slot] of SERVICE_MEDIA_EXACT_TARGET_SLOTS.entries()) {
      expect(
        validateServiceMediaTargetManifestV2(
          SOURCE,
          targets[index]!,
          slot,
          options
        )
      ).toBe(true)
    }
    const targetSet: UploadTargetSetV2 = Object.freeze({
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
    expect(
      validateServiceMediaTargetSetV2Complete(SOURCE, targetSet, options)
    ).toEqual({ ok: true })
    expect(
      validateServiceMediaTargetManifestV2(
        SOURCE,
        targets[0]!,
        SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]!
      )
    ).toBe(false)
    expect(
      validateServiceMediaTargetManifestV2(
        SOURCE,
        targets[0]!,
        SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]!,
        { storageAuthority: "TEST_FAKE" }
      )
    ).toBe(false)
    expect(validateServiceMediaTargetSetV2Complete(SOURCE, targetSet).ok).toBe(
      false
    )
    expect(
      validateServiceMediaTargetSetV2Complete(SOURCE, targetSet, {
        storageAuthority: "TEST_FAKE",
      }).ok
    ).toBe(false)

    const fakeTargets = Object.freeze([
      targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
      targetManifest("PREVIEW", 960, "SANITIZED_DERIVATIVE"),
      targetManifest("PRIMARY", 1600, "SANITIZED_DERIVATIVE"),
    ])
    const fakeTargetSet: UploadTargetSetV2 = Object.freeze({
      schemaVersion: 2,
      sourceManifestDigest: SOURCE.manifestDigest,
      targetCount: 3,
      targetSetDigest: digestServiceMediaTargetSetV2({
        sourceManifestDigest: SOURCE.manifestDigest,
        transformPolicyId: "service-media-derivatives-v1",
        transformPolicyVersion: "v1",
        targets: fakeTargets,
      }),
      targets: fakeTargets,
    })
    expect(
      validateServiceMediaTargetManifestV2(
        SOURCE,
        fakeTargets[0]!,
        SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]!,
        options
      )
    ).toBe(false)
    expect(
      validateServiceMediaTargetSetV2Complete(SOURCE, fakeTargetSet, options).ok
    ).toBe(false)
  })

  it("rejects self-consistent production-R2 identity, version, size, and ETag forgeries", () => {
    const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]!
    const options = Object.freeze({
      authorityClass: "PRODUCTION" as const,
      decoderFingerprintDigest: PRODUCTION_DECODER_FINGERPRINT,
      storageAuthority: "P3_2C_PRODUCTION_R2" as const,
    })
    const original = productionR2TargetManifest(slot)
    const forge = (
      targetPatch: Record<string, unknown>,
      proofPatch: Record<string, unknown>
    ): UploadTargetObjectManifestV2 => {
      const { proofDigest: ignoredProofDigest, ...proofFacts } =
        original.immutableObjectProof
      void ignoredProofDigest
      const nextProofFacts = { ...proofFacts, ...proofPatch }
      const nextProof = {
        ...nextProofFacts,
        proofDigest: digestImmutableObjectProof(nextProofFacts as never),
      }
      const { manifestDigest: ignoredManifestDigest, ...manifestFacts } =
        original
      void ignoredManifestDigest
      const nextManifestFacts = {
        ...manifestFacts,
        ...targetPatch,
        immutableObjectProof: nextProof,
      }
      return {
        ...nextManifestFacts,
        manifestDigest: digestServiceMediaTargetManifestV2(
          nextManifestFacts as never
        ),
      } as UploadTargetObjectManifestV2
    }
    const forgeries = [
      forge({}, { objectIdentityDigest: "0".repeat(64) }),
      forge({ objectVersion: "v2" }, { applicationObjectVersion: "v2" }),
      forge({ actualSizeBytes: 16_777_217 }, { exactSizeBytes: 16_777_217 }),
      forge({}, { storageEntityTag: 123 }),
    ]
    for (const forged of forgeries) {
      expect(
        validateServiceMediaTargetManifestV2(SOURCE, forged, slot, options)
      ).toBe(false)
    }
  })

  it("rejects proof, manifest, and source-generation tampering", () => {
    const targets = Object.freeze([
      targetManifest("THUMBNAIL", 480, "THUMBNAIL_DERIVATIVE"),
      targetManifest("PREVIEW", 960, "SANITIZED_DERIVATIVE"),
      targetManifest("PRIMARY", 1600, "SANITIZED_DERIVATIVE"),
    ])
    const makeSet = (nextTargets: readonly UploadTargetObjectManifestV2[]) =>
      Object.freeze({
        schemaVersion: 2 as const,
        sourceManifestDigest: SOURCE.manifestDigest,
        targetCount: 3 as const,
        targetSetDigest: digestServiceMediaTargetSetV2({
          sourceManifestDigest: SOURCE.manifestDigest,
          transformPolicyId: "service-media-derivatives-v1",
          transformPolicyVersion: "v1",
          targets: nextTargets,
        }),
        targets: nextTargets,
      })
    const proofTamper = Object.freeze({
      ...targets[0]!,
      immutableObjectProof: Object.freeze({
        ...targets[0]!.immutableObjectProof,
        exactSizeBytes: 101,
      }),
    })
    expect(
      validateServiceMediaTargetSetV2Complete(
        SOURCE,
        makeSet(Object.freeze([proofTamper, targets[1]!, targets[2]!]))
      )
    ).toMatchObject({ ok: false, code: "TRANSFORM_AUTHORITY_MISMATCH" })
    const manifestTamper = Object.freeze({
      ...targets[1]!,
      actualSizeBytes: 101,
    })
    expect(
      validateServiceMediaTargetSetV2Complete(
        SOURCE,
        makeSet(Object.freeze([targets[0]!, manifestTamper, targets[2]!]))
      )
    ).toMatchObject({ ok: false, code: "TRANSFORM_AUTHORITY_MISMATCH" })
    expect(
      validateServiceMediaTargetSetV2Complete(
        Object.freeze({ ...SOURCE, objectVersion: "v2" }),
        makeSet(targets)
      )
    ).toMatchObject({ ok: false, code: "TRANSFORM_AUTHORITY_MISMATCH" })
  })
})
