import "server-only"

import { createHash } from "node:crypto"
import { spawn } from "node:child_process"
import { lstatSync, readFileSync, realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"

import { digestImageDecoderFingerprint } from "@/lib/uploads/canonical"
import type { UploadObjectManifest } from "@/lib/uploads/contracts"
import {
  isServiceMediaGovernanceApprovalCapability,
  type ServiceMediaGovernanceApprovalCapability,
} from "@/lib/uploads/governance"
import { validateUploadObjectManifest } from "@/lib/uploads/manifest"
import {
  classifyServiceMediaImageContainer,
  SERVICE_MEDIA_BYTE_PARSER_POLICY_ID,
  SERVICE_MEDIA_BYTE_PARSER_POLICY_VERSION,
  type ImageContainerFailureCode,
} from "@/lib/uploads/image-container"
import {
  encodeImageWorkerFrame,
  IMAGE_WORKER_FRAME_TYPES,
  IMAGE_WORKER_LIMITS,
  IMAGE_WORKER_PROTOCOL_VERSION,
  ImageWorkerFrameParser,
  parseImageWorkerFacts,
  parseImageWorkerOutputFrames,
  type ImageWorkerCommandV2,
  type ImageWorkerFrame,
  type ImageWorkerJobKind,
} from "@/lib/uploads/image-worker-protocol"
import {
  digestGovernanceClaimReceipt,
  digestNormalizedGovernanceEvidence,
  GOVERNANCE_WORK_LEASE_DURATION_MS,
  GOVERNANCE_WORKER_PRINCIPAL_CODE,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY,
  validateNormalizedGovernanceEvidence,
  type NormalizedMalwareEvidenceV1,
  type ServiceMediaExecutionAuthorityMode,
  type ServiceMediaInspectionEvidenceV1,
  type UploadGovernanceClaimReceiptV1,
} from "@/lib/uploads/governance-work"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST,
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
  SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
  SERVICE_MEDIA_INTEGRITY_POLICY_ID,
  SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
  SERVICE_MEDIA_PRODUCTION_INTEGRITY_ENGINE,
} from "@/lib/uploads/policy"

export function resolveImageWorkerEntryPath(
  applicationRoot = process.cwd()
): string {
  const expected = resolve(
    applicationRoot,
    "lib",
    "uploads",
    "image-worker-entry.mjs"
  )
  const stat = lstatSync(expected)
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new TypeError("Image worker entry is not an ordinary file")
  }
  const root = realpathSync(applicationRoot)
  const actual = realpathSync(expected)
  if (actual !== join(root, "lib", "uploads", "image-worker-entry.mjs")) {
    throw new TypeError("Image worker entry escaped application root")
  }
  return actual
}

export const IMAGE_WORKER_ENTRY_PATH = resolveImageWorkerEntryPath()
const moduleRequire = createRequire(import.meta.url)

export const IMAGE_INSPECTION_FAILURE_MAPPING = Object.freeze({
  UNSUPPORTED_MEDIA_TYPE: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  SOURCE_TOO_LARGE: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_DIMENSION_LIMIT: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_PIXEL_LIMIT: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  ANIMATED_IMAGE_REJECTED: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  MALFORMED_IMAGE: Object.freeze({
    failureClass: "CORRUPT_SOURCE",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_DECODE_FAILED: Object.freeze({
    failureClass: "CORRUPT_SOURCE",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_RESOURCE_LIMIT: Object.freeze({
    failureClass: "IMAGE_POLICY_REJECTED",
    failureDisposition: "TERMINAL_REJECT",
  }),
  IMAGE_ENGINE_PROCESS_FAILED: Object.freeze({
    failureClass: "DEPENDENCY_UNAVAILABLE",
    failureDisposition: "RETRYABLE_TO_MAX_FIVE",
  }),
  IMAGE_ENGINE_TIMEOUT: Object.freeze({
    failureClass: "DEPENDENCY_UNAVAILABLE",
    failureDisposition: "RETRYABLE_TO_MAX_FIVE",
  }),
  DERIVATIVE_GENERATION_FAILED: Object.freeze({
    failureClass: "DERIVATIVE_FAILURE",
    failureDisposition: "RETRYABLE_TO_MAX_FIVE",
  }),
  DERIVATIVE_INTEGRITY_FAILED: Object.freeze({
    failureClass: "INTEGRITY_MISMATCH",
    failureDisposition: "TERMINAL_SECURITY_FENCE",
  }),
} as const)

export type ImageDecoderFingerprint = Readonly<{
  sharpVersions: Readonly<Record<string, string>>
  nodeVersion: string
  platform: string
  architecture: string
  libcFamily: string | null
  libcVersion: string | null
  nativePackageIdentity: string
  sharpSimdEnabled: false
  workerEntrySha256: string
}>

let cachedWorkerEntrySha256: string | null = null

export function getImageWorkerEntrySha256(): string {
  if (cachedWorkerEntrySha256) return cachedWorkerEntrySha256
  cachedWorkerEntrySha256 = createHash("sha256")
    .update(readFileSync(IMAGE_WORKER_ENTRY_PATH))
    .digest("hex")
  return cachedWorkerEntrySha256
}

export function buildImageDecoderFingerprint(
  versions: Readonly<Record<string, string>>
): ImageDecoderFingerprint {
  if (
    versions.sharp !== "0.35.4" ||
    versions.vips !== "8.18.6" ||
    versions.webp !== "1.6.0"
  ) {
    throw new TypeError("Unsupported image decoder native fingerprint")
  }
  const sharpVersions = Object.freeze(
    Object.fromEntries(
      Object.entries(versions).sort(([left], [right]) =>
        left.localeCompare(right)
      )
    )
  )
  const report = process.report?.getReport() as Readonly<{
    header?: Readonly<{ glibcVersionRuntime?: string }>
  }>
  const reportHeader: Readonly<{ glibcVersionRuntime?: string }> =
    report.header ?? Object.freeze({})
  const libcFamily =
    process.platform === "linux"
      ? reportHeader.glibcVersionRuntime
        ? "glibc"
        : "musl-or-unknown"
      : null
  const libcVersion =
    process.platform === "linux"
      ? (reportHeader.glibcVersionRuntime ?? null)
      : null
  const nativePackageIdentity = currentNativePackageIdentity(libcFamily)
  return Object.freeze({
    sharpVersions,
    nodeVersion: process.version,
    platform: process.platform,
    architecture: process.arch,
    libcFamily,
    libcVersion,
    nativePackageIdentity,
    sharpSimdEnabled: false,
    workerEntrySha256: getImageWorkerEntrySha256(),
  })
}

function currentNativePackageIdentity(libcFamily: string | null): string {
  const platform = process.platform
  const architecture = process.arch
  if (platform === "win32") {
    return readExactNativePackageIdentity(
      `@img/sharp-win32-${architecture}`,
      "0.35.4"
    )
  }
  if (platform === "darwin") {
    return [
      readExactNativePackageIdentity(
        `@img/sharp-darwin-${architecture}`,
        "0.35.4"
      ),
      readExactNativePackageIdentity(
        `@img/sharp-libvips-darwin-${architecture}`,
        "1.3.3"
      ),
    ].join("+")
  }
  if (platform === "linux") {
    const family = libcFamily === "glibc" ? "linux" : "linuxmusl"
    return [
      readExactNativePackageIdentity(
        `@img/sharp-${family}-${architecture}`,
        "0.35.4"
      ),
      readExactNativePackageIdentity(
        `@img/sharp-libvips-${family}-${architecture}`,
        "1.3.3"
      ),
    ].join("+")
  }
  throw new TypeError("Unsupported native image platform")
}

function readExactNativePackageIdentity(
  packageName: string,
  expectedVersion: string
): string {
  const metadata = loadNativePackageMetadata(packageName)
  if (metadata.name !== packageName || metadata.version !== expectedVersion) {
    throw new TypeError("Native image package identity mismatch")
  }
  return `${packageName}@${expectedVersion}`
}

type NativePackageMetadata = Readonly<{
  name?: unknown
  version?: unknown
}>

function loadNativePackageMetadata(packageName: string): NativePackageMetadata {
  switch (packageName) {
    case "@img/sharp-win32-arm64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-win32-arm64/package"
      ) as NativePackageMetadata
    case "@img/sharp-win32-ia32":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-win32-ia32/package"
      ) as NativePackageMetadata
    case "@img/sharp-win32-x64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-win32-x64/package"
      ) as NativePackageMetadata
    case "@img/sharp-darwin-arm64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-darwin-arm64/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-darwin-arm64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-darwin-arm64/package"
      ) as NativePackageMetadata
    case "@img/sharp-darwin-x64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-darwin-x64/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-darwin-x64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-darwin-x64/package"
      ) as NativePackageMetadata
    case "@img/sharp-linux-arm":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-linux-arm/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-linux-arm":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-linux-arm/package"
      ) as NativePackageMetadata
    case "@img/sharp-linux-arm64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-linux-arm64/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-linux-arm64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-linux-arm64/package"
      ) as NativePackageMetadata
    case "@img/sharp-linux-ppc64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-linux-ppc64/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-linux-ppc64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-linux-ppc64/package"
      ) as NativePackageMetadata
    case "@img/sharp-linux-riscv64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-linux-riscv64/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-linux-riscv64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-linux-riscv64/package"
      ) as NativePackageMetadata
    case "@img/sharp-linux-s390x":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-linux-s390x/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-linux-s390x":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-linux-s390x/package"
      ) as NativePackageMetadata
    case "@img/sharp-linux-x64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-linux-x64/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-linux-x64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-linux-x64/package"
      ) as NativePackageMetadata
    case "@img/sharp-linuxmusl-arm64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-linuxmusl-arm64/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-linuxmusl-arm64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-linuxmusl-arm64/package"
      ) as NativePackageMetadata
    case "@img/sharp-linuxmusl-x64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-linuxmusl-x64/package"
      ) as NativePackageMetadata
    case "@img/sharp-libvips-linuxmusl-x64":
      return moduleRequire(
        /* turbopackOptional: true */ "@img/sharp-libvips-linuxmusl-x64/package"
      ) as NativePackageMetadata
    default:
      throw new TypeError("Unsupported native image package")
  }
}

export function digestImageDecoderFingerprintRecord(
  fingerprint: ImageDecoderFingerprint
): string {
  return digestImageDecoderFingerprint(fingerprint)
}

export function assertCurrentMalwareSafePrecondition(
  malwareEvidence: NormalizedMalwareEvidenceV1,
  source: Pick<
    UploadObjectManifest,
    "manifestDigest" | "objectVersion" | "checksumDigest" | "actualSizeBytes"
  >
): boolean {
  return (
    validateNormalizedGovernanceEvidence({
      kind: "MALWARE_RESULT",
      evidence: malwareEvidence,
    }) &&
    malwareEvidence.result === "SAFE" &&
    malwareEvidence.sourceManifestDigest === source.manifestDigest &&
    malwareEvidence.sourceObjectVersion === source.objectVersion &&
    malwareEvidence.sourceSha256 === source.checksumDigest &&
    malwareEvidence.sourceSizeBytes === source.actualSizeBytes
  )
}

function mapContainerFailure(code: ImageContainerFailureCode): Readonly<{
  failureClass: string
  failureDisposition: string
  failureCode: string
}> {
  const mapped = IMAGE_INSPECTION_FAILURE_MAPPING[code]
  return Object.freeze({
    failureClass: mapped.failureClass,
    failureDisposition: mapped.failureDisposition,
    failureCode: code,
  })
}

export type RunImageWorkerJobInput = Readonly<{
  sourceBytes: Buffer
  detectedFormat: "image/jpeg" | "image/png" | "image/webp"
  sourceSha256: string
  timeoutMs?: number
  signal?: AbortSignal
}>

export type ImageWorkerInspectionJobSuccess = Readonly<{
  ok: true
  jobKind: "INSPECTION_ONLY"
  facts: ReturnType<typeof parseImageWorkerFacts>
  decoderFingerprint: ImageDecoderFingerprint
}>

export type ImageWorkerDerivativeJobSuccess = Readonly<{
  ok: true
  jobKind: "DERIVATIVES_ONLY"
  facts: ReturnType<typeof parseImageWorkerFacts>
  webpOutputs: readonly [Buffer, Buffer, Buffer]
  decoderFingerprint: ImageDecoderFingerprint
}>

export type ImageWorkerJobFailure = Readonly<{
  ok: false
  failureCode: string
}>

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const SHA256_PATTERN = /^[0-9a-f]{64}$/u

export type ServiceMediaDerivativeExecutionClock = Readonly<{
  now(): Date
}>

type ServiceMediaDerivativeExecutionCapabilityState = Readonly<{
  clock: ServiceMediaDerivativeExecutionClock
  leaseExpiresAtMs: number
}>

const serviceMediaDerivativeExecutionCapabilities = new WeakMap<
  object,
  ServiceMediaDerivativeExecutionCapabilityState
>()

declare const SERVICE_MEDIA_DERIVATIVE_EXECUTION_CAPABILITY_BRAND: unique symbol

export type ServiceMediaCurrentDerivativeAuthority = Readonly<{
  authorityMode: ServiceMediaExecutionAuthorityMode
  uploadId: string
  rootState: "APPROVED"
  rootVersion: number
  governanceEpoch: number
  fourSafeCurrent: true
  governanceSealSchemaVersion: 3
  governanceSealDigest: string
  decisionSetDigest: string
  source: UploadObjectManifest &
    Readonly<{
      detectedMimeType: "image/jpeg" | "image/png" | "image/webp"
    }>
  inspectionEvidence: ServiceMediaInspectionEvidenceV1
  claim: UploadGovernanceClaimReceiptV1
}>

export type ServiceMediaDerivativeExecutionCapability = Readonly<{
  schemaVersion: 1
  authorityMode: ServiceMediaExecutionAuthorityMode
  uploadId: string
  rootVersion: number
  governanceEpoch: number
  governanceSealDigest: string
  decisionSetDigest: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  detectedMimeType: "image/jpeg" | "image/png" | "image/webp"
  decoderFingerprintDigest: string
  inspectionEvidenceDigest: string
  workId: string
  claimedWorkVersion: number
  attemptId: string
  leaseId: string
  leaseOwnerId: string
  claimReceiptDigest: string
  leaseExpiresAt: Date
  [SERVICE_MEDIA_DERIVATIVE_EXECUTION_CAPABILITY_BRAND]: true
}>

function expectedDerivativeEngine(
  authorityMode: ServiceMediaExecutionAuthorityMode
) {
  return authorityMode === "PRODUCTION"
    ? P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.DERIVATIVES
    : P3_2A_FAKE_PROVIDER_REGISTRY.DERIVATIVES
}

function expectedInspectionEngine(
  authorityMode: ServiceMediaExecutionAuthorityMode
) {
  return authorityMode === "PRODUCTION"
    ? P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY
    : P3_2A_FAKE_PROVIDER_REGISTRY.MEDIA_INTEGRITY
}

function currentDerivativeAuthorityIsValid(
  authority: ServiceMediaCurrentDerivativeAuthority,
  now: Date
): boolean {
  try {
    const { source, inspectionEvidence, claim } = authority
    const derivativeEngine = expectedDerivativeEngine(authority.authorityMode)
    const inspectionEngine = expectedInspectionEngine(authority.authorityMode)
    const { claimReceiptDigest, ...claimFacts } = claim
    return (
      authority.rootState === "APPROVED" &&
      authority.fourSafeCurrent === true &&
      authority.governanceSealSchemaVersion === 3 &&
      UUID_V4_PATTERN.test(authority.uploadId) &&
      Number.isSafeInteger(authority.rootVersion) &&
      authority.rootVersion > 0 &&
      Number.isSafeInteger(authority.governanceEpoch) &&
      authority.governanceEpoch >= 4 &&
      SHA256_PATTERN.test(authority.governanceSealDigest) &&
      SHA256_PATTERN.test(authority.decisionSetDigest) &&
      now instanceof Date &&
      Object.getPrototypeOf(now) === Date.prototype &&
      Number.isFinite(now.getTime()) &&
      validateUploadObjectManifest(source) &&
      (authority.authorityMode === "PRODUCTION"
        ? source.storageProvider === "R2"
        : source.storageProvider === "TEST_FAKE") &&
      SHA256_PATTERN.test(source.manifestDigest) &&
      source.checksumAlgorithm === "sha256" &&
      SHA256_PATTERN.test(source.checksumDigest) &&
      Number.isSafeInteger(source.actualSizeBytes) &&
      source.actualSizeBytes > 0 &&
      ["image/jpeg", "image/png", "image/webp"].includes(
        source.detectedMimeType
      ) &&
      validateNormalizedGovernanceEvidence({
        kind: "MEDIA_INTEGRITY_SAFE",
        evidence: inspectionEvidence,
      }) &&
      inspectionEvidence.engineAuthorityClass === authority.authorityMode &&
      inspectionEvidence.engineCode === inspectionEngine.engineCode &&
      inspectionEvidence.engineContractVersion ===
        inspectionEngine.engineContractVersion &&
      inspectionEvidence.sourceManifestDigest === source.manifestDigest &&
      inspectionEvidence.sourceObjectVersion === source.objectVersion &&
      inspectionEvidence.sourceSha256 === source.checksumDigest &&
      inspectionEvidence.sourceSizeBytes === source.actualSizeBytes &&
      inspectionEvidence.detectedMimeType === source.detectedMimeType &&
      SHA256_PATTERN.test(inspectionEvidence.decoderFingerprintDigest) &&
      claim.schemaVersion === 1 &&
      claim.stage === "DERIVATIVES" &&
      claim.uploadId === authority.uploadId &&
      UUID_V4_PATTERN.test(claim.workId) &&
      UUID_V4_PATTERN.test(claim.attemptId) &&
      UUID_V4_PATTERN.test(claim.leaseId) &&
      claim.workerPrincipalCode === GOVERNANCE_WORKER_PRINCIPAL_CODE &&
      claim.leaseOwnerId.length > 0 &&
      Number.isSafeInteger(claim.expectedWorkVersion) &&
      claim.expectedWorkVersion >= 1 &&
      claim.claimedWorkVersion === claim.expectedWorkVersion + 1 &&
      Number.isSafeInteger(claim.attemptNumber) &&
      claim.attemptNumber >= 1 &&
      claim.attemptNumber <= 5 &&
      claim.expectedRootVersion === authority.rootVersion &&
      claim.rootVersionAtClaim === authority.rootVersion &&
      claim.governanceEpochAtClaim === authority.governanceEpoch &&
      claim.sourceManifestDigest === source.manifestDigest &&
      claim.sourceObjectVersion === source.objectVersion &&
      claim.sourceSha256 === source.checksumDigest &&
      claim.sourceSizeBytes === source.actualSizeBytes &&
      claim.policyId === SERVICE_MEDIA_DERIVATIVE_POLICY_ID &&
      claim.policyVersion === SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION &&
      claim.policyDigest === SERVICE_MEDIA_DERIVATIVE_POLICY_DIGEST &&
      claim.providerCode === derivativeEngine.engineCode &&
      claim.claimedAt instanceof Date &&
      claim.expiresAt instanceof Date &&
      Number.isFinite(claim.claimedAt.getTime()) &&
      Number.isFinite(claim.expiresAt.getTime()) &&
      claim.expiresAt.getTime() - claim.claimedAt.getTime() ===
        GOVERNANCE_WORK_LEASE_DURATION_MS.DERIVATIVES &&
      now.getTime() >= claim.claimedAt.getTime() &&
      now.getTime() < claim.expiresAt.getTime() &&
      claimReceiptDigest === digestGovernanceClaimReceipt(claimFacts)
    )
  } catch {
    return false
  }
}

function mintDerivativeExecutionCapability(
  authority: ServiceMediaCurrentDerivativeAuthority,
  clock: ServiceMediaDerivativeExecutionClock
): ServiceMediaDerivativeExecutionCapability {
  const capability = Object.freeze({
    schemaVersion: 1 as const,
    authorityMode: authority.authorityMode,
    uploadId: authority.uploadId,
    rootVersion: authority.rootVersion,
    governanceEpoch: authority.governanceEpoch,
    governanceSealDigest: authority.governanceSealDigest,
    decisionSetDigest: authority.decisionSetDigest,
    sourceManifestDigest: authority.source.manifestDigest,
    sourceObjectVersion: authority.source.objectVersion,
    sourceSha256: authority.source.checksumDigest,
    sourceSizeBytes: authority.source.actualSizeBytes,
    detectedMimeType: authority.source.detectedMimeType,
    decoderFingerprintDigest:
      authority.inspectionEvidence.decoderFingerprintDigest,
    inspectionEvidenceDigest: authority.inspectionEvidence.evidenceDigest,
    workId: authority.claim.workId,
    claimedWorkVersion: authority.claim.claimedWorkVersion,
    attemptId: authority.claim.attemptId,
    leaseId: authority.claim.leaseId,
    leaseOwnerId: authority.claim.leaseOwnerId,
    claimReceiptDigest: authority.claim.claimReceiptDigest,
    leaseExpiresAt: new Date(authority.claim.expiresAt.getTime()),
  }) as ServiceMediaDerivativeExecutionCapability
  serviceMediaDerivativeExecutionCapabilities.set(
    capability,
    Object.freeze({
      clock,
      leaseExpiresAtMs: authority.claim.expiresAt.getTime(),
    })
  )
  return capability
}

/**
 * Mints production child authority only from the branded four-SAFE evaluator
 * result plus a freshly revalidated APPROVED root and derivative claim.
 */
export function issueServiceMediaDerivativeExecutionCapability(
  input: Readonly<{
    approvalCapability: ServiceMediaGovernanceApprovalCapability
    current: ServiceMediaCurrentDerivativeAuthority
    clock: ServiceMediaDerivativeExecutionClock
  }>
): ServiceMediaDerivativeExecutionCapability | null {
  const { approvalCapability, current, clock } = input
  if (!isServiceMediaGovernanceApprovalCapability(approvalCapability)) {
    return null
  }
  let now: Date
  try {
    now = clock.now()
  } catch {
    return null
  }
  const sealedIntegrity =
    approvalCapability.seal.effectiveDecisions.MEDIA_INTEGRITY
  if (
    !currentDerivativeAuthorityIsValid(current, now) ||
    approvalCapability.authorityMode !== current.authorityMode ||
    approvalCapability.uploadId !== current.uploadId ||
    approvalCapability.rootVersion + 1 !== current.rootVersion ||
    approvalCapability.governanceEpoch !== current.governanceEpoch ||
    approvalCapability.sourceManifestDigest !== current.source.manifestDigest ||
    approvalCapability.decisionSetDigest !== current.decisionSetDigest ||
    approvalCapability.seal.schemaVersion !== 3 ||
    approvalCapability.seal.sealDigest !== current.governanceSealDigest ||
    approvalCapability.seal.sourceManifestDigest !==
      current.source.manifestDigest ||
    approvalCapability.seal.governanceEpoch !== current.governanceEpoch ||
    sealedIntegrity === null ||
    sealedIntegrity.result !== "SAFE" ||
    sealedIntegrity.normalizedEvidenceDigest !==
      current.inspectionEvidence.evidenceDigest ||
    approvalCapability.successfulWorkIds.MEDIA_INTEGRITY !==
      current.inspectionEvidence.workId
  ) {
    return null
  }
  return mintDerivativeExecutionCapability(current, clock)
}

/** TEST_ONLY issuer for isolated child/geometry proof. Never available at runtime. */
export function issueTestOnlyServiceMediaDerivativeExecutionCapability(
  current: ServiceMediaCurrentDerivativeAuthority,
  clock: ServiceMediaDerivativeExecutionClock = Object.freeze({
    now: () => new Date(current.claim.claimedAt.getTime() + 1),
  })
): ServiceMediaDerivativeExecutionCapability | null {
  let now: Date
  try {
    now = clock.now()
  } catch {
    return null
  }
  if (
    process.env.NODE_ENV !== "test" ||
    !currentDerivativeAuthorityIsValid(current, now)
  ) {
    return null
  }
  return mintDerivativeExecutionCapability(current, clock)
}

export function isServiceMediaDerivativeExecutionCapability(
  value: unknown
): value is ServiceMediaDerivativeExecutionCapability {
  return (
    value !== null &&
    typeof value === "object" &&
    serviceMediaDerivativeExecutionCapabilities.has(value)
  )
}

function capabilityMatchesCurrentDerivativeAuthority(
  capability: unknown,
  current: ServiceMediaCurrentDerivativeAuthority
): capability is ServiceMediaDerivativeExecutionCapability {
  if (!isServiceMediaDerivativeExecutionCapability(capability)) return false
  const state = serviceMediaDerivativeExecutionCapabilities.get(capability)
  let now: Date
  try {
    now = state?.clock.now() as Date
  } catch {
    return false
  }
  return (
    state !== undefined &&
    now instanceof Date &&
    Object.getPrototypeOf(now) === Date.prototype &&
    Number.isFinite(now.getTime()) &&
    now.getTime() < state.leaseExpiresAtMs &&
    currentDerivativeAuthorityIsValid(current, now) &&
    capability.authorityMode === current.authorityMode &&
    capability.uploadId === current.uploadId &&
    capability.rootVersion === current.rootVersion &&
    capability.governanceEpoch === current.governanceEpoch &&
    capability.governanceSealDigest === current.governanceSealDigest &&
    capability.decisionSetDigest === current.decisionSetDigest &&
    capability.sourceManifestDigest === current.source.manifestDigest &&
    capability.sourceObjectVersion === current.source.objectVersion &&
    capability.sourceSha256 === current.source.checksumDigest &&
    capability.sourceSizeBytes === current.source.actualSizeBytes &&
    capability.detectedMimeType === current.source.detectedMimeType &&
    capability.decoderFingerprintDigest ===
      current.inspectionEvidence.decoderFingerprintDigest &&
    capability.inspectionEvidenceDigest ===
      current.inspectionEvidence.evidenceDigest &&
    capability.workId === current.claim.workId &&
    capability.claimedWorkVersion === current.claim.claimedWorkVersion &&
    capability.attemptId === current.claim.attemptId &&
    capability.leaseId === current.claim.leaseId &&
    capability.leaseOwnerId === current.claim.leaseOwnerId &&
    capability.claimReceiptDigest === current.claim.claimReceiptDigest &&
    capability.leaseExpiresAt.getTime() === current.claim.expiresAt.getTime()
  )
}

async function runImageWorkerJob(
  jobKind: ImageWorkerJobKind,
  input: RunImageWorkerJobInput
): Promise<
  | ImageWorkerInspectionJobSuccess
  | ImageWorkerDerivativeJobSuccess
  | ImageWorkerJobFailure
> {
  const timeoutMs =
    input.timeoutMs ?? IMAGE_WORKER_LIMITS.PARENT_WALL_TIMEOUT_MS
  if (
    !Buffer.isBuffer(input.sourceBytes) ||
    input.sourceBytes.length < 1 ||
    input.sourceBytes.length > IMAGE_WORKER_LIMITS.SOURCE_BYTES ||
    !["image/jpeg", "image/png", "image/webp"].includes(input.detectedFormat) ||
    !/^[0-9a-f]{64}$/u.test(input.sourceSha256) ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > IMAGE_WORKER_LIMITS.PARENT_WALL_TIMEOUT_MS
  ) {
    return Object.freeze({
      ok: false,
      failureCode: "IMAGE_ENGINE_PROCESS_FAILED",
    })
  }
  if (input.signal?.aborted) {
    return Object.freeze({ ok: false, failureCode: "CALLER_CANCELLED" })
  }
  const command: ImageWorkerCommandV2 =
    jobKind === "INSPECTION_ONLY"
      ? Object.freeze({
          protocolVersion: IMAGE_WORKER_PROTOCOL_VERSION,
          jobKind,
          detectedFormat: input.detectedFormat,
          sourceSha256: input.sourceSha256,
        })
      : Object.freeze({
          protocolVersion: IMAGE_WORKER_PROTOCOL_VERSION,
          jobKind,
          detectedFormat: input.detectedFormat,
          sourceSha256: input.sourceSha256,
          targets: [480, 960, 1600] as const,
        })
  const stdin = Buffer.concat([
    encodeImageWorkerFrame({
      type: IMAGE_WORKER_FRAME_TYPES.COMMAND,
      slot: 0xff,
      payload: Buffer.from(JSON.stringify(command), "utf8"),
    }),
    encodeImageWorkerFrame({
      type: IMAGE_WORKER_FRAME_TYPES.SOURCE,
      slot: 0xff,
      payload: input.sourceBytes,
    }),
  ])
  return await new Promise((resolve) => {
    const child = spawn(process.execPath, [IMAGE_WORKER_ENTRY_PATH], {
      stdio: ["pipe", "pipe", "pipe"],
      cwd: process.cwd(),
      windowsHide: true,
      env: Object.freeze({
        ...process.env,
        UV_THREADPOOL_SIZE: "1",
        MALLOC_ARENA_MAX: "2",
      }),
    })
    let stderrBytes = 0
    const stdoutParser = new ImageWorkerFrameParser({ isStdout: true })
    const collectedFrames: ImageWorkerFrame[] = []
    let settled = false
    let forcedFailureCode: string | null = null
    const finish = (
      result:
        | ImageWorkerInspectionJobSuccess
        | ImageWorkerDerivativeJobSuccess
        | ImageWorkerJobFailure
    ): void => {
      if (settled) return
      settled = true
      resolve(result)
    }
    const terminate = (failureCode: string): void => {
      forcedFailureCode ??= failureCode
      child.stdin.destroy()
      child.stdout.pause()
      child.stderr.pause()
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL")
      }
    }
    const timer = setTimeout(() => {
      terminate("IMAGE_ENGINE_TIMEOUT")
    }, timeoutMs)
    const onCallerAbort = (): void => terminate("CALLER_CANCELLED")
    input.signal?.addEventListener("abort", onCallerAbort, { once: true })
    child.stdout.on("data", (chunk: Buffer) => {
      try {
        collectedFrames.push(...stdoutParser.push(chunk))
      } catch {
        terminate("IMAGE_ENGINE_PROCESS_FAILED")
      }
    })
    child.stderr.on("data", (chunk: Buffer) => {
      stderrBytes += chunk.length
      if (stderrBytes > IMAGE_WORKER_LIMITS.STDERR_BYTES) {
        terminate("IMAGE_ENGINE_PROCESS_FAILED")
      }
    })
    child.on("error", () => {
      forcedFailureCode ??= "IMAGE_ENGINE_PROCESS_FAILED"
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      input.signal?.removeEventListener("abort", onCallerAbort)
      child.stdin.destroy()
      child.stdout.destroy()
      child.stderr.destroy()
      if (forcedFailureCode) {
        finish(Object.freeze({ ok: false, failureCode: forcedFailureCode }))
        return
      }
      try {
        stdoutParser.rejectTrailingBytes()
        const output = parseImageWorkerOutputFrames(
          jobKind,
          collectedFrames,
          code
        )
        if (!output.ok) {
          finish(
            Object.freeze({
              ok: false,
              failureCode: output.failureCode,
            })
          )
          return
        }
        if (output.facts.detectedMimeType !== input.detectedFormat) {
          finish(
            Object.freeze({
              ok: false,
              failureCode: "IMAGE_DECODE_FAILED",
            })
          )
          return
        }
        const decoderFingerprint = buildImageDecoderFingerprint(
          output.facts.decoderVersions
        )
        finish(
          output.jobKind === "INSPECTION_ONLY"
            ? Object.freeze({
                ok: true,
                jobKind: output.jobKind,
                facts: output.facts,
                decoderFingerprint,
              })
            : Object.freeze({
                ok: true,
                jobKind: output.jobKind,
                facts: output.facts,
                webpOutputs: output.webpOutputs,
                decoderFingerprint,
              })
        )
      } catch {
        finish(
          Object.freeze({
            ok: false,
            failureCode: "IMAGE_ENGINE_PROCESS_FAILED",
          })
        )
      }
    })
    child.stdin.on("error", () => terminate("IMAGE_ENGINE_PROCESS_FAILED"))
    child.stdin.end(stdin)
  })
}

export async function runImageInspectionWorkerJob(
  input: RunImageWorkerJobInput
): Promise<ImageWorkerInspectionJobSuccess | ImageWorkerJobFailure> {
  return (await runImageWorkerJob("INSPECTION_ONLY", input)) as
    ImageWorkerInspectionJobSuccess | ImageWorkerJobFailure
}

/**
 * TEST_ONLY wire-protocol runner. Production callers must use the capability-
 * gated entry below.
 */
export async function runImageDerivativeWorkerJobForTestOnly(
  input: RunImageWorkerJobInput
): Promise<ImageWorkerDerivativeJobSuccess | ImageWorkerJobFailure> {
  if (process.env.NODE_ENV !== "test") {
    return Object.freeze({
      ok: false,
      failureCode: "DERIVATIVE_CAPABILITY_REQUIRED",
    })
  }
  return (await runImageWorkerJob("DERIVATIVES_ONLY", input)) as
    ImageWorkerDerivativeJobSuccess | ImageWorkerJobFailure
}

/**
 * Backward-compatible TEST_ONLY protocol alias. It is fail-closed outside the
 * test runtime and is not a production derivative entry.
 */
export async function runImageDerivativeWorkerJob(
  input: RunImageWorkerJobInput
): Promise<ImageWorkerDerivativeJobSuccess | ImageWorkerJobFailure> {
  return await runImageDerivativeWorkerJobForTestOnly(input)
}

export async function runProductionImageDerivativeWorkerJob(
  input: Readonly<{
    sourceBytes: Buffer
    capability: ServiceMediaDerivativeExecutionCapability
    current: ServiceMediaCurrentDerivativeAuthority
    signal?: AbortSignal
  }>
): Promise<ImageWorkerDerivativeJobSuccess | ImageWorkerJobFailure> {
  if (
    !capabilityMatchesCurrentDerivativeAuthority(
      input.capability,
      input.current
    )
  ) {
    return Object.freeze({
      ok: false,
      failureCode: "DERIVATIVE_CAPABILITY_INVALID",
    })
  }
  if (
    !Buffer.isBuffer(input.sourceBytes) ||
    input.sourceBytes.length !== input.current.source.actualSizeBytes ||
    createHash("sha256").update(input.sourceBytes).digest("hex") !==
      input.current.source.checksumDigest
  ) {
    return Object.freeze({
      ok: false,
      failureCode: "DERIVATIVE_INTEGRITY_FAILED",
    })
  }
  return (await runImageWorkerJob("DERIVATIVES_ONLY", {
    sourceBytes: input.sourceBytes,
    detectedFormat: input.current.source.detectedMimeType,
    sourceSha256: input.current.source.checksumDigest,
    signal: input.signal,
  })) as ImageWorkerDerivativeJobSuccess | ImageWorkerJobFailure
}

function productionInspectionClaimMatchesSource(
  claim: UploadGovernanceClaimReceiptV1,
  source: UploadObjectManifest,
  observedAt: Date
): boolean {
  try {
    const { claimReceiptDigest, ...claimFacts } = claim
    return (
      observedAt instanceof Date &&
      Number.isFinite(observedAt.getTime()) &&
      claim.schemaVersion === 1 &&
      claim.stage === "MEDIA_INTEGRITY" &&
      UUID_V4_PATTERN.test(claim.workId) &&
      UUID_V4_PATTERN.test(claim.uploadId) &&
      UUID_V4_PATTERN.test(claim.attemptId) &&
      UUID_V4_PATTERN.test(claim.leaseId) &&
      claim.workerPrincipalCode === GOVERNANCE_WORKER_PRINCIPAL_CODE &&
      claim.leaseOwnerId.length > 0 &&
      Number.isSafeInteger(claim.expectedWorkVersion) &&
      claim.expectedWorkVersion >= 1 &&
      claim.claimedWorkVersion === claim.expectedWorkVersion + 1 &&
      claim.expectedRootVersion === claim.rootVersionAtClaim &&
      Number.isSafeInteger(claim.rootVersionAtClaim) &&
      claim.rootVersionAtClaim > 0 &&
      Number.isSafeInteger(claim.governanceEpochAtClaim) &&
      claim.governanceEpochAtClaim >= 1 &&
      claim.sourceManifestDigest === source.manifestDigest &&
      claim.sourceObjectVersion === source.objectVersion &&
      claim.sourceSha256 === source.checksumDigest &&
      claim.sourceSizeBytes === source.actualSizeBytes &&
      claim.policyId === SERVICE_MEDIA_INTEGRITY_POLICY_ID &&
      claim.policyVersion === SERVICE_MEDIA_INTEGRITY_POLICY_VERSION &&
      claim.policyDigest === SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST &&
      claim.providerCode ===
        P3_2B_PRODUCTION_IMAGE_ENGINE_REGISTRY.MEDIA_INTEGRITY.engineCode &&
      Number.isSafeInteger(claim.attemptNumber) &&
      claim.attemptNumber >= 1 &&
      claim.attemptNumber <= 5 &&
      claim.claimedAt instanceof Date &&
      claim.expiresAt instanceof Date &&
      Number.isFinite(claim.claimedAt.getTime()) &&
      Number.isFinite(claim.expiresAt.getTime()) &&
      claim.expiresAt.getTime() - claim.claimedAt.getTime() ===
        GOVERNANCE_WORK_LEASE_DURATION_MS.MEDIA_INTEGRITY &&
      observedAt.getTime() >= claim.claimedAt.getTime() &&
      observedAt.getTime() < claim.expiresAt.getTime() &&
      claimReceiptDigest === digestGovernanceClaimReceipt(claimFacts)
    )
  } catch {
    return false
  }
}

export function createProductionInspectionEvidence(
  input: Readonly<{
    source: UploadObjectManifest
    workerFacts: ReturnType<typeof parseImageWorkerFacts>
    decoderFingerprintDigest: string
    workId: string
    workVersionAtClaim: number
    attemptId: string
    leaseId: string
    leaseOwnerId: string
    claimReceiptDigest: string
    rootVersionAtClaim: number
    governanceEpochAtClaim: number
    observedAt: Date
  }>
): ServiceMediaInspectionEvidenceV1 {
  if (
    input.workerFacts.detectedMimeType !== input.source.detectedMimeType ||
    input.workerFacts.decodedPixels !==
      input.workerFacts.orientedWidth * input.workerFacts.orientedHeight ||
    !/^[0-9a-f]{64}$/u.test(input.decoderFingerprintDigest)
  ) {
    throw new TypeError("Inspection facts do not match source authority")
  }
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    decisionType: "MEDIA_INTEGRITY" as const,
    engineAuthorityClass:
      SERVICE_MEDIA_PRODUCTION_INTEGRITY_ENGINE.engineAuthorityClass,
    engineCode: SERVICE_MEDIA_PRODUCTION_INTEGRITY_ENGINE.engineCode,
    engineContractVersion:
      SERVICE_MEDIA_PRODUCTION_INTEGRITY_ENGINE.engineContractVersion,
    workId: input.workId,
    workVersionAtClaim: input.workVersionAtClaim,
    attemptId: input.attemptId,
    leaseId: input.leaseId,
    leaseOwnerId: input.leaseOwnerId,
    claimReceiptDigest: input.claimReceiptDigest,
    rootVersionAtClaim: input.rootVersionAtClaim,
    governanceEpochAtClaim: input.governanceEpochAtClaim,
    sourceManifestDigest: input.source.manifestDigest,
    sourceObjectVersion: input.source.objectVersion,
    sourceSha256: input.source.checksumDigest,
    sourceSizeBytes: input.source.actualSizeBytes,
    detectedMimeType: input.workerFacts.detectedMimeType,
    orientedWidth: input.workerFacts.orientedWidth,
    orientedHeight: input.workerFacts.orientedHeight,
    decodedPixels: input.workerFacts.decodedPixels,
    frameCount: 1 as const,
    hasAlpha: input.workerFacts.hasAlpha,
    byteParserPolicyId: SERVICE_MEDIA_BYTE_PARSER_POLICY_ID,
    byteParserPolicyVersion: SERVICE_MEDIA_BYTE_PARSER_POLICY_VERSION,
    decoderPolicyId: SERVICE_MEDIA_INTEGRITY_POLICY_ID,
    decoderPolicyVersion: SERVICE_MEDIA_INTEGRITY_POLICY_VERSION,
    decoderPolicyDigest: SERVICE_MEDIA_INTEGRITY_POLICY_DIGEST,
    decoderFingerprintDigest: input.decoderFingerprintDigest,
    observedAt: new Date(input.observedAt.getTime()),
  })
  const evidenceDigest = digestNormalizedGovernanceEvidence({
    kind: "MEDIA_INTEGRITY_SAFE",
    evidence: Object.freeze({
      ...facts,
      evidenceDigest:
        "0000000000000000000000000000000000000000000000000000000000000000",
    }),
  })
  return Object.freeze({
    ...facts,
    evidenceDigest,
  })
}

export async function inspectServiceMediaSourceBytes(
  input: Readonly<{
    sourceBytes: Buffer
    source: UploadObjectManifest
    malwareEvidence: NormalizedMalwareEvidenceV1
    claim: UploadGovernanceClaimReceiptV1
    observedAt: Date
    signal?: AbortSignal
  }>
): Promise<
  | Readonly<{
      ok: true
      evidence: ServiceMediaInspectionEvidenceV1
      workerJob: ImageWorkerInspectionJobSuccess
    }>
  | Readonly<{
      ok: false
      failureCode: string
      failureClass: string
      failureDisposition: string
    }>
> {
  if (
    !productionInspectionClaimMatchesSource(
      input.claim,
      input.source,
      input.observedAt
    )
  ) {
    return Object.freeze({
      ok: false,
      failureCode: "INSPECTION_CLAIM_INVALID",
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
    })
  }
  if (
    !assertCurrentMalwareSafePrecondition(input.malwareEvidence, input.source)
  ) {
    return Object.freeze({
      ok: false,
      failureCode: "MALWARE_PRECONDITION_MISSING",
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
    })
  }
  const container = classifyServiceMediaImageContainer(input.sourceBytes)
  if (!container.ok) {
    const mapped = mapContainerFailure(container.code)
    return Object.freeze({ ok: false, ...mapped })
  }
  if (
    container.sha256 !== input.source.checksumDigest ||
    container.sizeBytes !== input.source.actualSizeBytes ||
    container.detectedMimeType !== input.source.detectedMimeType
  ) {
    return Object.freeze({
      ok: false,
      failureCode: "INTEGRITY_MISMATCH",
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
    })
  }
  const workerJob = await runImageInspectionWorkerJob({
    sourceBytes: input.sourceBytes,
    detectedFormat: container.detectedMimeType,
    sourceSha256: container.sha256,
    signal: input.signal,
  })
  if (!workerJob.ok) {
    const mapped =
      IMAGE_INSPECTION_FAILURE_MAPPING[
        workerJob.failureCode as keyof typeof IMAGE_INSPECTION_FAILURE_MAPPING
      ] ?? IMAGE_INSPECTION_FAILURE_MAPPING.IMAGE_ENGINE_PROCESS_FAILED
    return Object.freeze({
      ok: false,
      failureCode: workerJob.failureCode,
      failureClass: mapped.failureClass,
      failureDisposition: mapped.failureDisposition,
    })
  }
  if (
    workerJob.facts.detectedMimeType !== container.detectedMimeType ||
    workerJob.facts.decodedPixels !==
      workerJob.facts.orientedWidth * workerJob.facts.orientedHeight
  ) {
    return Object.freeze({
      ok: false,
      failureCode: "IMAGE_DECODE_FAILED",
      failureClass: "CORRUPT_SOURCE",
      failureDisposition: "TERMINAL_REJECT",
    })
  }
  const decoderFingerprintDigest = digestImageDecoderFingerprintRecord(
    workerJob.decoderFingerprint
  )
  const evidence = createProductionInspectionEvidence({
    source: input.source,
    workerFacts: workerJob.facts,
    decoderFingerprintDigest,
    workId: input.claim.workId,
    workVersionAtClaim: input.claim.claimedWorkVersion,
    attemptId: input.claim.attemptId,
    leaseId: input.claim.leaseId,
    leaseOwnerId: input.claim.leaseOwnerId,
    claimReceiptDigest: input.claim.claimReceiptDigest,
    rootVersionAtClaim: input.claim.rootVersionAtClaim,
    governanceEpochAtClaim: input.claim.governanceEpochAtClaim,
    observedAt: input.observedAt,
  })
  return Object.freeze({ ok: true, evidence, workerJob })
}
