import { beforeAll, describe, expect, it } from "vitest"

import type { UploadObjectManifest } from "@/lib/uploads/contracts"
import { digestObjectManifest } from "@/lib/uploads/canonical"
import {
  buildTestFakeDerivativeCommitCandidate,
  derivativeWorkerMatchesInspectionEvidence,
  generateServiceMediaProductionDerivatives,
  stageTestFakeLocalDerivativeObject,
  validateDerivativeWebpOutput,
  type TestFakeLocalDerivativeStore,
  type TestFakeLocalDerivativeStoreEntry,
} from "@/lib/uploads/derivative-engine"
import {
  inspectServiceMediaSourceBytes,
  issueTestOnlyServiceMediaDerivativeExecutionCapability,
  runImageDerivativeWorkerJobForTestOnly,
  type ServiceMediaCurrentDerivativeAuthority,
  type ServiceMediaDerivativeExecutionCapability,
} from "@/lib/uploads/image-inspection"
import { IMAGE_WORKER_LIMITS } from "@/lib/uploads/image-worker-protocol"
import {
  createFakeTestMalwareEvidence,
  digestGovernanceClaimReceipt,
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY,
  type NormalizedMalwareEvidenceV1,
  type ServiceMediaInspectionEvidenceV1,
  type UploadGovernanceClaimReceiptV1,
} from "@/lib/uploads/governance-work"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
  SERVICE_MEDIA_DERIVATIVE_POLICY_DOCUMENT,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
  SERVICE_MEDIA_INTEGRITY_POLICY_ID,
  SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
  productionServiceMediaTransformParametersDigest,
} from "@/lib/uploads/policy"
import {
  getServiceMediaImageFixtures,
  sha256,
  type ServiceMediaImageFixtures,
} from "@/tests/unit/uploads/service-media-image-fixtures"

let fixtures: ServiceMediaImageFixtures
const NOW = new Date("2026-08-30T19:00:00.000Z")

type ServiceMediaSourceManifest = UploadObjectManifest &
  Readonly<{
    detectedMimeType: "image/jpeg" | "image/png" | "image/webp"
  }>

function sourceManifest(
  bytes: Buffer,
  mime: "image/jpeg" | "image/png" | "image/webp"
): ServiceMediaSourceManifest {
  const facts = Object.freeze({
    schemaVersion: 1,
    manifestId: "55555555-5555-4555-8555-555555555555",
    storageProvider: "R2",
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
  return Object.freeze({
    ...facts,
    manifestDigest: digestObjectManifest(facts),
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

function governanceClaim(
  source: UploadObjectManifest,
  stage: "MEDIA_INTEGRITY" | "DERIVATIVES"
): UploadGovernanceClaimReceiptV1 {
  const derivative = stage === "DERIVATIVES"
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    workId: derivative
      ? "10000000-0000-4000-8000-000000000002"
      : "10000000-0000-4000-8000-000000000001",
    uploadId: "20000000-0000-4000-8000-000000000001",
    stage,
    expectedWorkVersion: 1,
    claimedWorkVersion: 2,
    expectedRootVersion: derivative ? 2 : 1,
    rootVersionAtClaim: derivative ? 2 : 1,
    governanceEpochAtClaim: derivative ? 4 : 1,
    sourceManifestDigest: source.manifestDigest,
    sourceObjectVersion: source.objectVersion,
    sourceSha256: source.checksumDigest,
    sourceSizeBytes: source.actualSizeBytes,
    policyId: derivative
      ? SERVICE_MEDIA_DERIVATIVE_POLICY_ID
      : SERVICE_MEDIA_INTEGRITY_POLICY_ID,
    policyVersion: derivative
      ? SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION
      : SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
    policyDigest: derivative
      ? SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST
      : SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
    providerCode: derivative
      ? P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.DERIVATIVES.engineCode
      : P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY.engineCode,
    attemptId: derivative
      ? "30000000-0000-4000-8000-000000000002"
      : "30000000-0000-4000-8000-000000000001",
    leaseId: derivative
      ? "40000000-0000-4000-8000-000000000002"
      : "40000000-0000-4000-8000-000000000001",
    leaseOwnerId: derivative ? "derivative-worker-1" : "inspection-worker-1",
    attemptNumber: 1,
    workerPrincipalCode: GOVERNANCE_WORKER_PRINCIPAL_CODE,
    claimedAt: NOW,
    expiresAt: new Date(NOW.getTime() + (derivative ? 10 : 5) * 60_000),
  })
  return Object.freeze({
    ...facts,
    claimReceiptDigest: digestGovernanceClaimReceipt(facts),
  })
}

async function inspect(
  bytes: Buffer,
  mime: "image/jpeg" | "image/png" | "image/webp"
): Promise<Readonly<{
  source: ServiceMediaSourceManifest
  malware: NormalizedMalwareEvidenceV1
  evidence: ServiceMediaInspectionEvidenceV1
  outputs: readonly [Buffer, Buffer, Buffer]
  derivativeJob: Awaited<
    ReturnType<typeof runImageDerivativeWorkerJobForTestOnly>
  > & {
    ok: true
  }
}>> {
  const source = sourceManifest(bytes, mime)
  const malware = malwareSafe(source)
  const result = await inspectServiceMediaSourceBytes({
    sourceBytes: bytes,
    source,
    malwareEvidence: malware,
    claim: governanceClaim(source, "MEDIA_INTEGRITY"),
    observedAt: NOW,
  })
  if (!result.ok) throw new Error(result.failureCode)
  expect(Object.keys(result.workerJob)).not.toContain("webpOutputs")
  const derived = await runImageDerivativeWorkerJobForTestOnly({
    sourceBytes: bytes,
    detectedFormat: mime,
    sourceSha256: sha256(bytes),
  })
  if (!derived.ok) throw new Error(derived.failureCode)
  if (!derivativeWorkerMatchesInspectionEvidence(result.evidence, derived)) {
    throw new Error("DERIVATIVE_INTEGRITY_FAILED")
  }
  return Object.freeze({
    source,
    malware,
    evidence: result.evidence,
    outputs: derived.webpOutputs,
    derivativeJob: derived,
  })
}

function currentDerivativeAuthority(
  inspected: Awaited<ReturnType<typeof inspect>>
): ServiceMediaCurrentDerivativeAuthority {
  return Object.freeze({
    authorityMode: "PRODUCTION" as const,
    uploadId: "20000000-0000-4000-8000-000000000001",
    rootState: "APPROVED" as const,
    rootVersion: 2,
    governanceEpoch: 4,
    fourSafeCurrent: true as const,
    governanceSealSchemaVersion: 3 as const,
    governanceSealDigest: "e".repeat(64),
    decisionSetDigest: "f".repeat(64),
    source: inspected.source,
    inspectionEvidence: inspected.evidence,
    claim: governanceClaim(inspected.source, "DERIVATIVES"),
  })
}

function stageAll(
  store: TestFakeLocalDerivativeStore,
  inspected: Awaited<ReturnType<typeof inspect>>
): readonly TestFakeLocalDerivativeStoreEntry[] {
  return Object.freeze(
    inspected.outputs.map((bytes, slotIndex) => {
      const entry = stageTestFakeLocalDerivativeObject(store, {
        source: inspected.source,
        inspectionEvidence: inspected.evidence,
        malwareEvidence: inspected.malware,
        slotIndex,
        bytes,
      })
      if ("ok" in entry) throw new Error(entry.code)
      return entry
    })
  )
}

beforeAll(async () => {
  fixtures = await getServiceMediaImageFixtures()
})

describe("service media derivative engine", () => {
  it("requires an unforgeable current approval capability before generating", async () => {
    const inspected = await inspect(fixtures.largePng, "image/png")
    const current = currentDerivativeAuthority(inspected)
    let trustedNow = new Date(NOW.getTime() + 1_000)
    const clock = Object.freeze({ now: () => new Date(trustedNow) })
    const capability =
      issueTestOnlyServiceMediaDerivativeExecutionCapability(current, clock)
    if (!capability) throw new Error("Expected derivative capability")

    const valid = await generateServiceMediaProductionDerivatives({
      sourceBytes: fixtures.largePng,
      current,
      capability,
    })
    expect(valid.ok).toBe(true)
    if (valid.ok) {
      expect(valid.outputs.map((output) => output.slot.targetMaximumWidth)).toEqual(
        [480, 960, 1600]
      )
      expect(valid.outputs).toHaveLength(3)
    }

    const raw = await generateServiceMediaProductionDerivatives({
      sourceBytes: Buffer.alloc(0),
      current,
      capability: {} as ServiceMediaDerivativeExecutionCapability,
    })
    expect(raw).toEqual({
      ok: false,
      failureCode: "DERIVATIVE_CAPABILITY_INVALID",
    })

    const forged = await generateServiceMediaProductionDerivatives({
      sourceBytes: Buffer.alloc(0),
      current,
      capability: structuredClone(capability),
    })
    expect(forged).toEqual({
      ok: false,
      failureCode: "DERIVATIVE_CAPABILITY_INVALID",
    })

    const stale = await generateServiceMediaProductionDerivatives({
      sourceBytes: Buffer.alloc(0),
      current: Object.freeze({ ...current, rootVersion: current.rootVersion + 1 }),
      capability,
    })
    expect(stale).toEqual({
      ok: false,
      failureCode: "DERIVATIVE_CAPABILITY_INVALID",
    })

    trustedNow = new Date(current.claim.expiresAt)
    await expect(
      generateServiceMediaProductionDerivatives({
        sourceBytes: Buffer.alloc(0),
        current,
        capability,
      })
    ).resolves.toEqual({
      ok: false,
      failureCode: "DERIVATIVE_CAPABILITY_INVALID",
    })
  })

  it("generates exact 480/960/1600 logical authorities with no upscale", async () => {
    const inspected = await inspect(fixtures.largePng, "image/png")
    const store: TestFakeLocalDerivativeStore = new Map()
    const staged = stageAll(store, inspected)
    const outputs = staged.map((entry) => validateDerivativeWebpOutput(entry.bytes))
    expect(outputs).toEqual([
      { ok: true, width: 480, height: 360, hasAlpha: false },
      { ok: true, width: 800, height: 600, hasAlpha: false },
      { ok: true, width: 800, height: 600, hasAlpha: false },
    ])
    expect(staged.map((entry) => entry.targetMaximumWidth)).toEqual([
      480, 960, 1600,
    ])
    expect(new Set(staged.map((entry) => entry.objectKey)).size).toBe(3)
    expect(staged.every((entry) => /^d\/v1\/[0-9a-f]{64}$/u.test(entry.objectKey))).toBe(
      true
    )
    expect(staged[1]!.sha256).toBe(staged[2]!.sha256)

    const candidate = buildTestFakeDerivativeCommitCandidate({
      store,
      source: inspected.source,
      inspectionEvidence: inspected.evidence,
      malwareEvidence: inspected.malware,
      stagedEntries: staged,
    })
    expect(candidate.stagedEntries).toEqual(staged)
  })

  it("preserves three logical identities for a one-pixel source", async () => {
    const inspected = await inspect(fixtures.smallPng, "image/png")
    const store: TestFakeLocalDerivativeStore = new Map()
    const staged = stageAll(store, inspected)
    expect(staged.map((entry) => validateDerivativeWebpOutput(entry.bytes))).toEqual([
      { ok: true, width: 1, height: 1, hasAlpha: true },
      { ok: true, width: 1, height: 1, hasAlpha: true },
      { ok: true, width: 1, height: 1, hasAlpha: true },
    ])
    expect(new Set(staged.map((entry) => entry.sha256)).size).toBe(1)
    expect(new Set(staged.map((entry) => entry.objectKey)).size).toBe(3)
    expect(new Set(staged.map((entry) => entry.transformParametersDigest)).size).toBe(
      3
    )
    expect(
      new Set(staged.map((entry) => entry.variantTransformAuthorityDigest)).size
    ).toBe(3)
  })

  it("preserves orientation, sRGB conversion, alpha, and stripped metadata", async () => {
    const oriented = await inspect(fixtures.orientedJpegs[6]!, "image/jpeg")
    expect(oriented.evidence).toMatchObject({
      orientedWidth: 80,
      orientedHeight: 120,
      hasAlpha: false,
    })
    const orientedStore: TestFakeLocalDerivativeStore = new Map()
    expect(
      stageAll(orientedStore, oriented).map((entry) =>
        validateDerivativeWebpOutput(entry.bytes)
      )
    ).toEqual([
      { ok: true, width: 80, height: 120, hasAlpha: false },
      { ok: true, width: 80, height: 120, hasAlpha: false },
      { ok: true, width: 80, height: 120, hasAlpha: false },
    ])

    const alpha = await inspect(fixtures.alphaPng, "image/png")
    const alphaStore: TestFakeLocalDerivativeStore = new Map()
    expect(
      stageAll(alphaStore, alpha).every(
        (entry) => validateDerivativeWebpOutput(entry.bytes).ok
      )
    ).toBe(true)
    expect(
      stageAll(new Map(), alpha).every(
        (entry) => {
          const output = validateDerivativeWebpOutput(entry.bytes)
          return output.ok && output.hasAlpha
        }
      )
    ).toBe(true)

    const icc = await inspect(fixtures.iccPng, "image/png")
    const iccStore: TestFakeLocalDerivativeStore = new Map()
    const iccEntries = stageAll(iccStore, icc)
    expect(
      iccEntries.every((entry) =>
        !entry.bytes.includes(Buffer.from("ICCP", "ascii")) &&
        !entry.bytes.includes(Buffer.from("EXIF", "ascii")) &&
        !entry.bytes.includes(Buffer.from("XMP ", "ascii"))
      )
    ).toBe(true)
  }, 20_000)

  it("uses every frozen WebP and resize option", () => {
    expect(SERVICE_MEDIA_DERIVATIVE_POLICY_DOCUMENT).toMatchObject({
      orientation: "explicit-exif-auto-orient-before-resize",
      inputColourProfile: "honor-for-srgb-conversion-only",
      colourSpace: "srgb",
      preserveAlpha: true,
      normalizeFullyTransparentRgb: true,
      metadata: "strip-all",
      resize: {
        fit: "inside",
        withoutEnlargement: true,
        kernel: "lanczos3",
        fastShrinkOnLoad: false,
      },
      output: {
        format: "webp",
        quality: 82,
        alphaQuality: 100,
        lossless: false,
        nearLossless: false,
        smartSubsample: true,
        smartDeblock: false,
        effort: 4,
        preset: "default",
        exact: false,
        force: true,
      },
      targets: [480, 960, 1600],
    })
  })

  it("normalizes irrelevant RGB beneath fully transparent pixels", async () => {
    const first = await inspect(fixtures.transparentRgbA, "image/png")
    const second = await inspect(fixtures.transparentRgbB, "image/png")
    expect(first.outputs.map(sha256)).toEqual(second.outputs.map(sha256))
    expect(first.source.checksumDigest).not.toBe(second.source.checksumDigest)
  })

  it("is repeat-byte stable only across isolated children on this host", async () => {
    const first = await inspect(fixtures.png, "image/png")
    const second = await inspect(fixtures.png, "image/png")
    expect(first.evidence.decoderFingerprintDigest).toBe(
      second.evidence.decoderFingerprintDigest
    )
    expect(first.outputs.map(sha256)).toEqual(second.outputs.map(sha256))
  })

  it("changes authority for source, policy slot, and native fingerprint mutation", async () => {
    const inspected = await inspect(fixtures.png, "image/png")
    const store: TestFakeLocalDerivativeStore = new Map()
    const valid = stageTestFakeLocalDerivativeObject(store, {
      source: inspected.source,
      inspectionEvidence: inspected.evidence,
      malwareEvidence: inspected.malware,
      slotIndex: 0,
      bytes: inspected.outputs[0],
    })
    expect("ok" in valid).toBe(false)
    const changedSource = {
      ...inspected.source,
      checksumDigest: "f".repeat(64),
    }
    expect(
      stageTestFakeLocalDerivativeObject(new Map(), {
        source: changedSource,
        inspectionEvidence: inspected.evidence,
        malwareEvidence: inspected.malware,
        slotIndex: 0,
        bytes: inspected.outputs[0],
      })
    ).toMatchObject({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
    expect(
      productionServiceMediaTransformParametersDigest("THUMBNAIL", "e".repeat(64))
    ).not.toBe(
      productionServiceMediaTransformParametersDigest("THUMBNAIL", "f".repeat(64))
    )
    expect(
      productionServiceMediaTransformParametersDigest("THUMBNAIL", "e".repeat(64))
    ).not.toBe(
      productionServiceMediaTransformParametersDigest("PREVIEW", "e".repeat(64))
    )
    expect(
      derivativeWorkerMatchesInspectionEvidence(inspected.evidence, {
        ...inspected.derivativeJob,
        decoderFingerprint: {
          ...inspected.derivativeJob.decoderFingerprint,
          nodeVersion: "v0.0.0-stale",
        },
      })
    ).toBe(false)
  })

  it("fails closed on wrong geometry, oversized output, and missing malware", async () => {
    const inspected = await inspect(fixtures.largePng, "image/png")
    expect(
      stageTestFakeLocalDerivativeObject(new Map(), {
        source: inspected.source,
        inspectionEvidence: inspected.evidence,
        malwareEvidence: inspected.malware,
        slotIndex: 0,
        bytes: inspected.outputs[1],
      })
    ).toMatchObject({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
    expect(
      stageTestFakeLocalDerivativeObject(new Map(), {
        source: inspected.source,
        inspectionEvidence: inspected.evidence,
        malwareEvidence: inspected.malware,
        slotIndex: 0,
        bytes: Buffer.alloc(IMAGE_WORKER_LIMITS.WEBP_FRAME_BYTES + 1),
      })
    ).toMatchObject({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
    expect(
      stageTestFakeLocalDerivativeObject(new Map(), {
        source: inspected.source,
        inspectionEvidence: inspected.evidence,
        malwareEvidence: {
          ...inspected.malware,
          result: "ERROR",
        } as NormalizedMalwareEvidenceV1,
        slotIndex: 0,
        bytes: inspected.outputs[0],
      })
    ).toMatchObject({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
  })

  it("never overwrites a conflicting immutable identity", async () => {
    const inspected = await inspect(fixtures.png, "image/png")
    const store: TestFakeLocalDerivativeStore = new Map()
    const staged = stageAll(store, inspected)
    const first = staged[0]!
    store.set(
      first.objectKey,
      Object.freeze({
        ...first,
        bytes: Buffer.from([1, 2, 3]),
      })
    )
    expect(
      stageTestFakeLocalDerivativeObject(store, {
        source: inspected.source,
        inspectionEvidence: inspected.evidence,
        malwareEvidence: inspected.malware,
        slotIndex: 0,
        bytes: inspected.outputs[0],
      })
    ).toMatchObject({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
  })

  it("keeps partial or tampered staged bytes as non-authoritative orphans", async () => {
    const inspected = await inspect(fixtures.png, "image/png")
    const store: TestFakeLocalDerivativeStore = new Map()
    const staged = stageAll(store, inspected)
    expect(store.size).toBe(3)
    expect(() =>
      buildTestFakeDerivativeCommitCandidate({
        store,
        source: inspected.source,
        inspectionEvidence: inspected.evidence,
        malwareEvidence: inspected.malware,
        stagedEntries: staged.slice(0, 2),
      })
    ).toThrow(/incomplete/u)
    expect(store.size).toBe(3)

    staged[0]!.bytes[0] ^= 0xff
    expect(() =>
      buildTestFakeDerivativeCommitCandidate({
        store,
        source: inspected.source,
        inspectionEvidence: inspected.evidence,
        malwareEvidence: inspected.malware,
        stagedEntries: staged,
      })
    ).toThrow(/read-back/u)
  })
})
