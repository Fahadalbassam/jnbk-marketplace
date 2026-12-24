import { beforeAll, describe, expect, it } from "vitest"

import type { UploadObjectManifest } from "@/lib/uploads/contracts"
import {
  checkedServiceMediaPixelCount,
  classifyServiceMediaImageContainer,
  readBoundedSourceBytes,
} from "@/lib/uploads/image-container"
import {
  assertCurrentMalwareSafePrecondition,
  inspectServiceMediaSourceBytes,
  runImageInspectionWorkerJob,
} from "@/lib/uploads/image-inspection"
import {
  createFakeTestMalwareEvidence,
  digestGovernanceClaimReceipt,
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY,
  type NormalizedMalwareEvidenceV1,
  type UploadGovernanceClaimReceiptV1,
  validateNormalizedGovernanceEvidence,
} from "@/lib/uploads/governance-work"
import {
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
  SERVICE_MEDIA_INTEGRITY_POLICY_ID,
  SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
  SERVICE_MEDIA_MAX_DECODED_PIXELS,
  SERVICE_MEDIA_MAX_SOURCE_BYTES,
} from "@/lib/uploads/policy"
import {
  getServiceMediaImageFixtures,
  sha256,
  type ServiceMediaImageFixtures,
} from "@/tests/unit/uploads/service-media-image-fixtures"

let fixtures: ServiceMediaImageFixtures
const NOW = new Date("2026-08-30T19:00:00.000Z")

function sourceManifest(
  bytes: Buffer,
  mime: "image/jpeg" | "image/png" | "image/webp"
): UploadObjectManifest {
  return Object.freeze({
    schemaVersion: 1,
    manifestId: "55555555-5555-4555-8555-555555555555",
    manifestDigest: "a".repeat(64),
    storageProvider: "TEST_FAKE",
    bucketCode: "quarantine",
    objectKey: "quarantine/source",
    objectVersion: "v1",
    checksumAlgorithm: "sha256",
    checksumDigest: sha256(bytes),
    actualSizeBytes: bytes.length,
    detectedMimeType: mime,
    bindingPolicyId: "test-binding",
    bindingPolicyVersion: "v1",
    boundAtIso: "2026-08-30T19:00:00.000Z",
  })
}

function malwareSafe(source: UploadObjectManifest): NormalizedMalwareEvidenceV1 {
  return createFakeTestMalwareEvidence({
    source,
    attemptId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    leaseId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    leaseOwnerId: "worker-1",
    claimReceiptDigest: "c".repeat(64),
    rootVersionAtClaim: 1,
    governanceEpochAtClaim: 1,
    scanPolicyDigest: "d".repeat(64),
    observedAt: NOW,
  })
}

function inspectionClaim(
  source: UploadObjectManifest
): UploadGovernanceClaimReceiptV1 {
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    workId: "10000000-0000-4000-8000-000000000001",
    uploadId: "20000000-0000-4000-8000-000000000001",
    stage: "MEDIA_INTEGRITY" as const,
    expectedWorkVersion: 1,
    claimedWorkVersion: 2,
    expectedRootVersion: 1,
    rootVersionAtClaim: 1,
    governanceEpochAtClaim: 1,
    sourceManifestDigest: source.manifestDigest,
    sourceObjectVersion: source.objectVersion,
    sourceSha256: source.checksumDigest,
    sourceSizeBytes: source.actualSizeBytes,
    policyId: SERVICE_MEDIA_INTEGRITY_POLICY_ID,
    policyVersion: SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
    policyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
    providerCode:
      P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY.engineCode,
    attemptId: "30000000-0000-4000-8000-000000000001",
    leaseId: "40000000-0000-4000-8000-000000000001",
    leaseOwnerId: "inspection-worker-1",
    attemptNumber: 1,
    workerPrincipalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
    claimedAt: NOW,
    expiresAt: new Date(NOW.getTime() + 5 * 60_000),
  })
  return Object.freeze({
    ...facts,
    claimReceiptDigest: digestGovernanceClaimReceipt(facts),
  })
}

beforeAll(async () => {
  fixtures = await getServiceMediaImageFixtures()
})

describe("service media image container", () => {
  it("classifies valid JPEG, PNG, opaque WebP, and alpha WebP", () => {
    const cases = [
      [fixtures.jpeg, "image/jpeg", false],
      [fixtures.png, "image/png", false],
      [fixtures.webpOpaque, "image/webp", false],
      [fixtures.webpAlpha, "image/webp", true],
    ] as const
    for (const [bytes, mime, hasAlpha] of cases) {
      const result = classifyServiceMediaImageContainer(bytes)
      expect(result.ok, `${mime} ${!result.ok ? result.code : ""}`).toBe(true)
      if (result.ok) {
        expect(result.detectedMimeType).toBe(mime)
        expect(result.hasAlpha).toBe(hasAlpha)
      }
    }
  })

  it("rejects unsupported, truncated, CRC-invalid, huge-length, and trailing containers", () => {
    const invalid = [
      fixtures.gifSignature,
      fixtures.truncatedPng,
      fixtures.polyglotPng,
      fixtures.pngBadCrc,
      fixtures.pngHugeDeclaredChunk,
      fixtures.pngIhdrNotFirst,
      fixtures.webpTrailing,
      fixtures.webpHugeDeclaredChunk,
      fixtures.vp8xOnlyWebp,
      fixtures.webpDuplicatePrimary,
      fixtures.jpegTrailingZero,
      fixtures.concatenatedJpeg,
    ]
    for (const bytes of invalid) {
      expect(classifyServiceMediaImageContainer(bytes).ok).toBe(false)
    }
  })

  it("rejects APNG, animated WebP, and JPEG MPF/MPO structures", () => {
    const apng = classifyServiceMediaImageContainer(fixtures.apng)
    const animatedWebp = classifyServiceMediaImageContainer(
      fixtures.animatedWebp
    )
    const mpf = classifyServiceMediaImageContainer(fixtures.jpegMpf)
    expect(apng).toMatchObject({ ok: false, code: "ANIMATED_IMAGE_REJECTED" })
    expect(animatedWebp).toMatchObject({
      ok: false,
      code: "ANIMATED_IMAGE_REJECTED",
    })
    expect(mpf).toMatchObject({ ok: false, code: "MALFORMED_IMAGE" })
  })

  it("caps aggregate encoded JPEG metadata", () => {
    expect(
      classifyServiceMediaImageContainer(fixtures.jpegOversizedMetadata)
    ).toMatchObject({ ok: false, code: "MALFORMED_IMAGE" })
  })

  it("enforces exact 15 MiB and 15 MiB plus one reader bounds", () => {
    expect(readBoundedSourceBytes([fixtures.exactMaxSource]).ok).toBe(true)
    expect(readBoundedSourceBytes([fixtures.overMaxSource])).toMatchObject({
      ok: false,
      code: "SOURCE_TOO_LARGE",
    })
    expect(
      readBoundedSourceBytes([
        fixtures.exactMaxSource.subarray(0, SERVICE_MEDIA_MAX_SOURCE_BYTES - 1),
        Buffer.alloc(2),
      ])
    ).toMatchObject({ ok: false, code: "SOURCE_TOO_LARGE" })
  })

  it("enforces 4096 edge and the checked pixel predicate", () => {
    expect(classifyServiceMediaImageContainer(fixtures.edge4096).ok).toBe(true)
    expect(classifyServiceMediaImageContainer(fixtures.edge4097)).toMatchObject({
      ok: false,
      code: "IMAGE_DIMENSION_LIMIT",
    })
    expect(checkedServiceMediaPixelCount(4_000, 5_000)).toBe(
      SERVICE_MEDIA_MAX_DECODED_PIXELS
    )
    expect(checkedServiceMediaPixelCount(4_000, 5_001)).toBe(20_004_000)
    expect(checkedServiceMediaPixelCount(Number.MAX_SAFE_INTEGER, 2)).toBeNull()
  })
})

describe("service media authoritative inspection", () => {
  it("requires canonical lineage-matched malware SAFE authority", () => {
    const source = sourceManifest(fixtures.png, "image/png")
    const safe = malwareSafe(source)
    expect(assertCurrentMalwareSafePrecondition(safe, source)).toBe(true)
    expect(
      assertCurrentMalwareSafePrecondition(
        { ...safe, sourceSha256: "b".repeat(64) },
        source
      )
    ).toBe(false)
    const confused = {
      ...safe,
      authorityClass: "PRODUCTION",
    } as unknown as NormalizedMalwareEvidenceV1
    expect(assertCurrentMalwareSafePrecondition(confused, source)).toBe(false)
  })

  it("runs the child successfully for JPEG, PNG, and both WebP alpha postures", async () => {
    const cases = [
      [fixtures.jpeg, "image/jpeg"],
      [fixtures.png, "image/png"],
      [fixtures.webpOpaque, "image/webp"],
      [fixtures.webpAlpha, "image/webp"],
    ] as const
    for (const [bytes, detectedFormat] of cases) {
      const result = await runImageInspectionWorkerJob({
        sourceBytes: bytes,
        detectedFormat,
        sourceSha256: sha256(bytes),
      })
      expect(result.ok, `${detectedFormat}`).toBe(true)
      if (result.ok) {
        expect(result.facts.detectedMimeType).toBe(detectedFormat)
        expect(result.facts.decodedPixels).toBe(
          result.facts.orientedWidth * result.facts.orientedHeight
        )
        expect(Object.keys(result)).not.toContain("webpOutputs")
        expect(result.decoderFingerprint.sharpVersions).toMatchObject({
          sharp: "0.35.4",
          vips: "8.18.6",
          webp: "1.6.0",
        })
        expect(result.decoderFingerprint.nativePackageIdentity).toContain(
          "@0.35.4"
        )
      }
    }
  }, 20_000)

  it("applies EXIF orientations 1 through 8 exactly once", async () => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const bytes = fixtures.orientedJpegs[orientation]!
      const result = await runImageInspectionWorkerJob({
        sourceBytes: bytes,
        detectedFormat: "image/jpeg",
        sourceSha256: sha256(bytes),
      })
      expect(result.ok, `orientation ${orientation}`).toBe(true)
      if (result.ok) {
        const swapsAxes = orientation >= 5
        expect(result.facts.orientedWidth).toBe(swapsAxes ? 80 : 120)
        expect(result.facts.orientedHeight).toBe(swapsAxes ? 120 : 80)
      }
    }
  }, 30_000)

  it("requires full pixel decode after structurally valid metadata", async () => {
    const structural = classifyServiceMediaImageContainer(
      fixtures.jpegFullDecodeFailure
    )
    expect(structural.ok).toBe(true)
    const result = await runImageInspectionWorkerJob({
      sourceBytes: fixtures.jpegFullDecodeFailure,
      detectedFormat: "image/jpeg",
      sourceSha256: sha256(fixtures.jpegFullDecodeFailure),
    })
    expect(result).toEqual({
      ok: false,
      failureCode: "IMAGE_DECODE_FAILED",
    })

    const source = sourceManifest(
      fixtures.jpegFullDecodeFailure,
      "image/jpeg"
    )
    await expect(
      inspectServiceMediaSourceBytes({
        sourceBytes: fixtures.jpegFullDecodeFailure,
        source,
        malwareEvidence: malwareSafe(source),
        claim: inspectionClaim(source),
        observedAt: NOW,
      })
    ).resolves.toEqual({
      ok: false,
      failureCode: "IMAGE_DECODE_FAILED",
      failureClass: "CORRUPT_SOURCE",
      failureDisposition: "TERMINAL_REJECT",
    })
  })

  it("fails closed on malformed ICC data without exposing profile bytes", () => {
    const result = classifyServiceMediaImageContainer(fixtures.malformedIccPng)
    expect(result).toMatchObject({ ok: false, code: "MALFORMED_IMAGE" })
    expect(JSON.stringify(result)).not.toMatch(/icc|profile|vips/iu)
  })

  it("rejects server-manifest MIME disagreement even when bytes are valid", async () => {
    const source = sourceManifest(fixtures.jpeg, "image/png")
    const result = await inspectServiceMediaSourceBytes({
      sourceBytes: fixtures.jpeg,
      source,
      malwareEvidence: malwareSafe(source),
      claim: inspectionClaim(source),
      observedAt: NOW,
    })
    expect(result).toMatchObject({
      ok: false,
      failureCode: "INTEGRITY_MISMATCH",
    })
  })

  it("produces strict bounded production evidence after malware SAFE", async () => {
    const source = sourceManifest(fixtures.jpeg, "image/jpeg")
    const inspected = await inspectServiceMediaSourceBytes({
      sourceBytes: fixtures.jpeg,
      source,
      malwareEvidence: malwareSafe(source),
      claim: inspectionClaim(source),
      observedAt: NOW,
    })
    expect(inspected.ok).toBe(true)
    if (inspected.ok) {
      expect(
        validateNormalizedGovernanceEvidence({
          kind: "MEDIA_INTEGRITY_SAFE",
          evidence: inspected.evidence,
        })
      ).toBe(true)
      expect(inspected.evidence).toMatchObject({
        engineAuthorityClass: "PRODUCTION",
        engineCode: "service-media-sharp-inspection-v1",
        frameCount: 1,
      })
      expect(Object.keys(inspected.evidence)).not.toContain("exif")
      expect(Object.keys(inspected.evidence)).not.toContain("icc")
    }
  })

  it("fails before child execution when production claim lineage is absent", async () => {
    const source = sourceManifest(fixtures.jpeg, "image/jpeg")
    const result = await inspectServiceMediaSourceBytes({
      sourceBytes: fixtures.jpeg,
      source,
      malwareEvidence: malwareSafe(source),
    } as Parameters<typeof inspectServiceMediaSourceBytes>[0])
    expect(result).toEqual({
      ok: false,
      failureCode: "INSPECTION_CLAIM_INVALID",
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
    })
  })

  it("enforces the parent deadline and returns no partial result", async () => {
    const result = await runImageInspectionWorkerJob({
      sourceBytes: fixtures.largePng,
      detectedFormat: "image/png",
      sourceSha256: sha256(fixtures.largePng),
      timeoutMs: 1,
    })
    expect(result).toEqual({ ok: false, failureCode: "IMAGE_ENGINE_TIMEOUT" })
  })
})
