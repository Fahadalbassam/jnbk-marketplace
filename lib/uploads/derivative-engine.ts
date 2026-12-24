import "server-only"

import { createHash } from "node:crypto"

import type { UploadObjectManifest } from "@/lib/uploads/contracts"
import {
  buildServiceMediaDerivativeObjectKey,
  buildServiceMediaDerivativeObjectVersion,
  digestServiceMediaDerivativeObjectIdentity,
} from "@/lib/uploads/derivative-key"
import {
  assertCurrentMalwareSafePrecondition,
  digestImageDecoderFingerprintRecord,
  IMAGE_INSPECTION_FAILURE_MAPPING,
  runProductionImageDerivativeWorkerJob,
  type ImageWorkerDerivativeJobSuccess,
  type ServiceMediaCurrentDerivativeAuthority,
  type ServiceMediaDerivativeExecutionCapability,
} from "@/lib/uploads/image-inspection"
import { classifyServiceMediaWebpDerivativeContainer } from "@/lib/uploads/image-container"
import {
  computeServiceMediaVariantTransformAuthority,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  type ServiceMediaExactTargetSlot,
  type ServiceMediaInspectionEvidenceV1,
  type NormalizedMalwareEvidenceV1,
  validateNormalizedGovernanceEvidence,
} from "@/lib/uploads/governance-work"
import { IMAGE_WORKER_LIMITS } from "@/lib/uploads/image-worker-protocol"
import {
  productionServiceMediaTransformParametersDigest,
  SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
  SERVICE_MEDIA_PRODUCTION_DERIVATIVES_ENGINE,
} from "@/lib/uploads/policy"

export type TestFakeLocalDerivativeStoreEntry = Readonly<{
  objectKey: string
  objectVersion: string
  bytes: Buffer
  sha256: string
  exactSizeBytes: number
  contentType: "image/webp"
  sourceManifestDigest: string
  transformParametersDigest: string
  variantTransformAuthorityDigest: string
  technicalVariant: "THUMBNAIL" | "PREVIEW" | "PRIMARY"
  targetMaximumWidth: 480 | 960 | 1600
  storageEntityTag: string
  objectIdentityDigest: string
  conditionalCreate: true
  postWriteReadVerified: true
}>

export type TestFakeLocalDerivativeStore = Map<
  string,
  TestFakeLocalDerivativeStoreEntry
>

export type TestFakeDerivativeCommitCandidate = Readonly<{
  stagedEntries: readonly TestFakeLocalDerivativeStoreEntry[]
}>

export type ServiceMediaProductionDerivativeGenerationResult =
  | Readonly<{
      ok: true
      decoderFingerprintDigest: string
      outputs: readonly [
        Readonly<{
          slot: ServiceMediaExactTargetSlot
          bytes: Buffer
        }>,
        Readonly<{
          slot: ServiceMediaExactTargetSlot
          bytes: Buffer
        }>,
        Readonly<{
          slot: ServiceMediaExactTargetSlot
          bytes: Buffer
        }>,
      ]
    }>
  | Readonly<{ ok: false; failureCode: string }>

/**
 * Derivative FACTS are execution metadata only. They must match the already
 * accepted inspection evidence and can never create replacement evidence.
 */
export function derivativeWorkerMatchesInspectionEvidence(
  evidence: ServiceMediaInspectionEvidenceV1,
  workerJob: ImageWorkerDerivativeJobSuccess
): boolean {
  return (
    workerJob.jobKind === "DERIVATIVES_ONLY" &&
    workerJob.facts.detectedMimeType === evidence.detectedMimeType &&
    workerJob.facts.orientedWidth === evidence.orientedWidth &&
    workerJob.facts.orientedHeight === evidence.orientedHeight &&
    workerJob.facts.decodedPixels === evidence.decodedPixels &&
    workerJob.facts.frameCount === evidence.frameCount &&
    workerJob.facts.hasAlpha === evidence.hasAlpha &&
    digestImageDecoderFingerprintRecord(workerJob.decoderFingerprint) ===
      evidence.decoderFingerprintDigest
  )
}

export function validateDerivativeWebpOutput(bytes: Buffer): Readonly<{
  ok: true
  width: number
  height: number
  hasAlpha: boolean
}> | Readonly<{ ok: false }> {
  const container = classifyServiceMediaWebpDerivativeContainer(bytes)
  if (!container.ok || container.detectedMimeType !== "image/webp") {
    return Object.freeze({ ok: false })
  }
  let offset = 12
  const allowedChunks = new Set(["VP8X", "ALPH", "VP8 ", "VP8L"])
  while (offset + 8 <= bytes.length) {
    const chunkType = bytes.subarray(offset, offset + 4).toString("ascii")
    const chunkSize = bytes.readUInt32LE(offset + 4)
    const padded = chunkSize + (chunkSize % 2)
    const next = offset + 8 + padded
    if (next > bytes.length) return Object.freeze({ ok: false })
    if (!allowedChunks.has(chunkType)) {
      return Object.freeze({ ok: false })
    }
    offset = next
  }
  return Object.freeze({
    ok: true,
    width: container.width,
    height: container.height,
    hasAlpha: container.hasAlpha,
  })
}

function inspectionMatchesSource(
  source: UploadObjectManifest,
  evidence: ServiceMediaInspectionEvidenceV1
): boolean {
  return (
    evidence.engineAuthorityClass === "PRODUCTION" &&
    evidence.engineCode === "service-media-sharp-inspection-v1" &&
    evidence.engineContractVersion === "service-media-image-engine-contract-v1" &&
    evidence.sourceManifestDigest === source.manifestDigest &&
    evidence.sourceObjectVersion === source.objectVersion &&
    evidence.sourceSha256 === source.checksumDigest &&
    evidence.sourceSizeBytes === source.actualSizeBytes &&
    evidence.detectedMimeType === source.detectedMimeType &&
    validateNormalizedGovernanceEvidence({
      kind: "MEDIA_INTEGRITY_SAFE",
      evidence,
    })
  )
}

function expectedDerivativeGeometry(
  evidence: ServiceMediaInspectionEvidenceV1,
  targetMaximumWidth: 480 | 960 | 1600
): Readonly<{ width: number; height: number }> {
  const width = Math.min(targetMaximumWidth, evidence.orientedWidth)
  const height =
    width === evidence.orientedWidth
      ? evidence.orientedHeight
      : Math.max(
          1,
          Math.round((evidence.orientedHeight * width) / evidence.orientedWidth)
        )
  return Object.freeze({ width, height })
}

/**
 * Production derivative entry. The child cannot be reached until the opaque
 * current four-SAFE/APPROVED/claim capability is accepted by the image lane.
 */
export async function generateServiceMediaProductionDerivatives(input: Readonly<{
  sourceBytes: Buffer
  current: ServiceMediaCurrentDerivativeAuthority
  capability: ServiceMediaDerivativeExecutionCapability
  signal?: AbortSignal
}>): Promise<ServiceMediaProductionDerivativeGenerationResult> {
  const workerJob = await runProductionImageDerivativeWorkerJob({
    sourceBytes: input.sourceBytes,
    current: input.current,
    capability: input.capability,
    signal: input.signal,
  })
  if (!workerJob.ok) return workerJob
  if (
    !derivativeWorkerMatchesInspectionEvidence(
      input.current.inspectionEvidence,
      workerJob
    )
  ) {
    return Object.freeze({
      ok: false,
      failureCode: "DERIVATIVE_INTEGRITY_FAILED",
    })
  }
  const outputs = SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((slot, slotIndex) => {
    const bytes = workerJob.webpOutputs[slotIndex]
    if (!bytes) return null
    const output = validateDerivativeWebpOutput(bytes)
    const expected = expectedDerivativeGeometry(
      input.current.inspectionEvidence,
      slot.targetMaximumWidth
    )
    if (
      !output.ok ||
      output.width !== expected.width ||
      output.height !== expected.height ||
      output.hasAlpha !== input.current.inspectionEvidence.hasAlpha
    ) {
      return null
    }
    return Object.freeze({ slot, bytes: Buffer.from(bytes) })
  })
  if (outputs.length !== 3 || outputs.some((output) => output === null)) {
    return Object.freeze({
      ok: false,
      failureCode: "DERIVATIVE_INTEGRITY_FAILED",
    })
  }
  return Object.freeze({
    ok: true,
    decoderFingerprintDigest:
      input.current.inspectionEvidence.decoderFingerprintDigest,
    outputs: Object.freeze(outputs) as readonly [
      Readonly<{ slot: ServiceMediaExactTargetSlot; bytes: Buffer }>,
      Readonly<{ slot: ServiceMediaExactTargetSlot; bytes: Buffer }>,
      Readonly<{ slot: ServiceMediaExactTargetSlot; bytes: Buffer }>,
    ],
  })
}

/** TEST_FAKE-only byte store used by isolated image-engine contract tests. */
export function stageTestFakeLocalDerivativeObject(
  store: TestFakeLocalDerivativeStore,
  input: Readonly<{
    source: UploadObjectManifest
    inspectionEvidence: ServiceMediaInspectionEvidenceV1
    malwareEvidence: NormalizedMalwareEvidenceV1
    slotIndex: number
    bytes: Buffer
  }>
): TestFakeLocalDerivativeStoreEntry | Readonly<{ ok: false; code: string }> {
  const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS[input.slotIndex]
  if (!slot) return Object.freeze({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
  if (
    !inspectionMatchesSource(input.source, input.inspectionEvidence) ||
    !assertCurrentMalwareSafePrecondition(input.malwareEvidence, input.source) ||
    !Buffer.isBuffer(input.bytes) ||
    input.bytes.length < 1 ||
    input.bytes.length > IMAGE_WORKER_LIMITS.WEBP_FRAME_BYTES
  ) {
    return Object.freeze({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
  }
  const output = validateDerivativeWebpOutput(input.bytes)
  const expectedGeometry = expectedDerivativeGeometry(
    input.inspectionEvidence,
    slot.targetMaximumWidth
  )
  if (
    !output.ok ||
    output.width !== expectedGeometry.width ||
    output.height !== expectedGeometry.height ||
    output.hasAlpha !== input.inspectionEvidence.hasAlpha
  ) {
    return Object.freeze({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
  }
  const transformParametersDigest = productionServiceMediaTransformParametersDigest(
    slot.variant,
    input.inspectionEvidence.decoderFingerprintDigest
  )
  const variantTransformAuthorityDigest =
    computeServiceMediaVariantTransformAuthority(input.source, slot, {
      authorityClass: "PRODUCTION",
      decoderFingerprintDigest: input.inspectionEvidence.decoderFingerprintDigest,
    })
  const objectIdentityDigest = digestServiceMediaDerivativeObjectIdentity({
    sourceManifestDigest: input.source.manifestDigest,
    sourceObjectVersion: input.source.objectVersion,
    sourceSha256: input.source.checksumDigest,
    transformParametersDigest,
    variant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
    storageProvider: "TEST_FAKE",
  })
  const sha256 = createHash("sha256").update(input.bytes).digest("hex")
  const objectKey = buildServiceMediaDerivativeObjectKey({
    objectIdentityDigest,
  })
  if (store.has(objectKey)) {
    const existing = store.get(objectKey)!
    const existingSha256 = createHash("sha256")
      .update(existing.bytes)
      .digest("hex")
    if (
      existing.objectKey !== objectKey ||
      existing.objectVersion !== buildServiceMediaDerivativeObjectVersion(sha256) ||
      existing.sha256 !== sha256 ||
      existingSha256 !== sha256 ||
      existing.exactSizeBytes !== input.bytes.length ||
      existing.bytes.length !== input.bytes.length ||
      existing.contentType !== "image/webp" ||
      existing.sourceManifestDigest !== input.source.manifestDigest ||
      existing.transformParametersDigest !== transformParametersDigest ||
      existing.variantTransformAuthorityDigest !==
        variantTransformAuthorityDigest ||
      existing.technicalVariant !== slot.variant ||
      existing.targetMaximumWidth !== slot.targetMaximumWidth ||
      existing.objectIdentityDigest !== objectIdentityDigest ||
      existing.conditionalCreate !== true ||
      existing.postWriteReadVerified !== true
    ) {
      return Object.freeze({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
    }
    return existing
  }
  const entry = Object.freeze({
    objectKey,
    objectVersion: buildServiceMediaDerivativeObjectVersion(sha256),
    bytes: Buffer.from(input.bytes),
    sha256,
    exactSizeBytes: input.bytes.length,
    contentType: "image/webp" as const,
    sourceManifestDigest: input.source.manifestDigest,
    transformParametersDigest,
    variantTransformAuthorityDigest,
    technicalVariant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
    storageEntityTag: `etag-${sha256.slice(0, 12)}`,
    objectIdentityDigest,
    conditionalCreate: true as const,
    postWriteReadVerified: true as const,
  })
  store.set(objectKey, entry)
  const readBack = store.get(objectKey)
  if (
    readBack !== entry ||
    createHash("sha256").update(readBack.bytes).digest("hex") !== sha256
  ) {
    store.delete(objectKey)
    return Object.freeze({ ok: false, code: "DERIVATIVE_INTEGRITY_FAILED" })
  }
  return readBack
}

/**
 * TEST_FAKE-only completeness/read-back assertion. Production target
 * composition accepts only secret-bound R2 authorities in manifest.ts.
 */
export function buildTestFakeDerivativeCommitCandidate(input: Readonly<{
  store: TestFakeLocalDerivativeStore
  source: UploadObjectManifest
  inspectionEvidence: ServiceMediaInspectionEvidenceV1
  malwareEvidence: NormalizedMalwareEvidenceV1
  stagedEntries: readonly TestFakeLocalDerivativeStoreEntry[]
}>): TestFakeDerivativeCommitCandidate {
  if (
    input.stagedEntries.length !== 3 ||
    !inspectionMatchesSource(input.source, input.inspectionEvidence) ||
    !assertCurrentMalwareSafePrecondition(input.malwareEvidence, input.source)
  ) {
    throw new TypeError("Derivative commit candidate is incomplete")
  }
  const stagedEntries = SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((slot) => {
    const matches = input.stagedEntries.filter(
      (entry) =>
        entry.technicalVariant === slot.variant &&
        entry.targetMaximumWidth === slot.targetMaximumWidth
    )
    if (matches.length !== 1) {
      throw new TypeError("Derivative commit candidate has duplicate slots")
    }
    const entry = matches[0]!
    const stored = input.store.get(entry.objectKey)
    const output = validateDerivativeWebpOutput(entry.bytes)
    const expectedGeometry = expectedDerivativeGeometry(
      input.inspectionEvidence,
      slot.targetMaximumWidth
    )
    const recomputedSha256 = createHash("sha256")
      .update(entry.bytes)
      .digest("hex")
    if (
      stored !== entry ||
      recomputedSha256 !== entry.sha256 ||
      entry.exactSizeBytes !== entry.bytes.length ||
      !output.ok ||
      output.width !== expectedGeometry.width ||
      output.height !== expectedGeometry.height ||
      output.hasAlpha !== input.inspectionEvidence.hasAlpha
    ) {
      throw new TypeError("Derivative read-back verification failed")
    }
    return entry
  })
  return Object.freeze({ stagedEntries: Object.freeze(stagedEntries) })
}

export function mapDerivativeFailure(code: string): Readonly<{
  failureClass: string
  failureDisposition: string
}> {
  const mapped =
    IMAGE_INSPECTION_FAILURE_MAPPING[
      code as keyof typeof IMAGE_INSPECTION_FAILURE_MAPPING
    ] ?? IMAGE_INSPECTION_FAILURE_MAPPING.IMAGE_ENGINE_PROCESS_FAILED
  return Object.freeze({
    failureClass: mapped.failureClass,
    failureDisposition: mapped.failureDisposition,
  })
}

export { SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST, SERVICE_MEDIA_PRODUCTION_DERIVATIVES_ENGINE }
