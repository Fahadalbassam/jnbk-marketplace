import "server-only"

import {
  parseDate,
  parseLowercaseSha256Digest,
  parseLowercaseUuid,
  parseNullableDate,
  parsePositiveInteger,
  parseSafeInteger,
  readPersistenceRecord,
  PersistenceDocumentError,
} from "@/lib/db/repositories/service-persistence"
import {
  GOVERNANCE_WORK_SCHEMA_VERSION,
  SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_CLASS,
  SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  UPLOAD_GOVERNANCE_FAILURE_CLASSES,
  UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS,
  UPLOAD_GOVERNANCE_STAGED_TARGET_DISPOSITIONS,
  UPLOAD_GOVERNANCE_WORK_ATTEMPT_RESULTS,
  UPLOAD_GOVERNANCE_WORK_STAGES,
  UPLOAD_GOVERNANCE_WORK_STATUSES,
  digestGovernanceAttemptReceipt,
  digestGovernanceClaimReceipt,
  digestImmutableObjectProof,
  digestServiceMediaTargetManifestV2,
  classifyGovernanceWorkProviderCode,
  governanceWorkProviderCodeMatchesStage,
  isServiceMediaStageFailureForPersistence,
  SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION,
  validateGovernanceWorkRecordShape,
  validateServiceMediaTargetManifestV2,
  type UploadGovernanceClaimReceiptV1,
  type UploadGovernanceWorkAttemptReceiptV1,
  type UploadGovernanceWorkRecordV1,
  type UploadTargetObjectManifestV2,
} from "@/lib/uploads/governance-work"
import {
  SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
  SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
} from "@/lib/uploads/policy"
import { recomputeUploadEvidenceRetentionPolicyDigest } from "@/lib/uploads/retention"

const TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u
const STAGED_TARGET_RETENTION_POLICY_DIGEST =
  recomputeUploadEvidenceRetentionPolicyDigest({
    retentionClass: SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_CLASS,
    policyVersion: SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION,
    authorityEpoch: 1,
    evidencePurgeAfter: null,
  })

export type UploadGovernanceWorkDocumentV1 = Readonly<{
  _id: string
  schemaVersion: typeof GOVERNANCE_WORK_SCHEMA_VERSION
  workId: string
  uploadId: string
  sourceManifestDigest: string
  sourceObjectVersion: string
  sourceSha256: string
  sourceSizeBytes: number
  stage: UploadGovernanceWorkRecordV1["stage"]
  status: UploadGovernanceWorkRecordV1["status"]
  providerCode: string
  policyId: string
  policyVersion: string
  policyDigest: string
  rootVersionAtEnqueue: number
  governanceEpochAtEnqueue: number
  scheduleOriginAt: Date
  nextAttemptAt: Date | null
  attemptCount: number
  activeLease: UploadGovernanceClaimReceiptV1 | null
  attempts: readonly UploadGovernanceWorkAttemptReceiptV1[]
  stagedTargets: readonly UploadTargetObjectManifestV2[]
  stagedTargetDisposition: UploadGovernanceWorkRecordV1["stagedTargetDisposition"]
  stagedTargetRetentionClass: string
  stagedTargetRetentionPolicyVersion: string
  stagedTargetRetentionPolicyDigest: string
  stagedTargetRetentionAnchorAt: Date | null
  stagedTargetDeletionEligibleAt: Date | null
  version: number
  createdAt: Date
  updatedAt: Date
}>

export const UPLOAD_GOVERNANCE_WORK_PROJECTION = Object.freeze({
  _id: 1,
  schemaVersion: 1,
  workId: 1,
  uploadId: 1,
  sourceManifestDigest: 1,
  sourceObjectVersion: 1,
  sourceSha256: 1,
  sourceSizeBytes: 1,
  stage: 1,
  status: 1,
  providerCode: 1,
  policyId: 1,
  policyVersion: 1,
  policyDigest: 1,
  rootVersionAtEnqueue: 1,
  governanceEpochAtEnqueue: 1,
  scheduleOriginAt: 1,
  nextAttemptAt: 1,
  attemptCount: 1,
  activeLease: 1,
  attempts: 1,
  stagedTargets: 1,
  stagedTargetDisposition: 1,
  stagedTargetRetentionClass: 1,
  stagedTargetRetentionPolicyVersion: 1,
  stagedTargetRetentionPolicyDigest: 1,
  stagedTargetRetentionAnchorAt: 1,
  stagedTargetDeletionEligibleAt: 1,
  version: 1,
  createdAt: 1,
  updatedAt: 1,
} as const satisfies Record<keyof UploadGovernanceWorkDocumentV1, 1>)

function token(value: unknown, label: string): string {
  if (typeof value !== "string" || !TOKEN_PATTERN.test(value)) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

function parseClaimReceipt(value: unknown): UploadGovernanceClaimReceiptV1 {
  const root = readPersistenceRecord(
    value,
    [
      "schemaVersion",
      "workId",
      "uploadId",
      "stage",
      "expectedWorkVersion",
      "claimedWorkVersion",
      "expectedRootVersion",
      "rootVersionAtClaim",
      "governanceEpochAtClaim",
      "sourceManifestDigest",
      "sourceObjectVersion",
      "sourceSha256",
      "sourceSizeBytes",
      "policyId",
      "policyVersion",
      "policyDigest",
      "providerCode",
      "attemptId",
      "leaseId",
      "leaseOwnerId",
      "attemptNumber",
      "workerPrincipalCode",
      "claimedAt",
      "expiresAt",
      "claimReceiptDigest",
    ],
    [],
    "Governance claim receipt"
  )
  const claimedAt = parseDate(root.claimedAt, "Governance claim claimedAt")
  const expiresAt = parseDate(root.expiresAt, "Governance claim expiresAt")
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    workId: parseLowercaseUuid(root.workId, "Governance claim work"),
    uploadId: parseLowercaseUuid(root.uploadId, "Governance claim upload"),
    stage: root.stage as UploadGovernanceClaimReceiptV1["stage"],
    expectedWorkVersion: parsePositiveInteger(
      root.expectedWorkVersion,
      "Governance claim expected work version"
    ),
    claimedWorkVersion: parsePositiveInteger(
      root.claimedWorkVersion,
      "Governance claim claimed work version"
    ),
    expectedRootVersion: parsePositiveInteger(
      root.expectedRootVersion,
      "Governance claim expected root version"
    ),
    rootVersionAtClaim: parsePositiveInteger(
      root.rootVersionAtClaim,
      "Governance claim root version"
    ),
    governanceEpochAtClaim: nonnegativeInteger(
      root.governanceEpochAtClaim,
      "Governance claim governance epoch"
    ),
    sourceManifestDigest: parseLowercaseSha256Digest(
      root.sourceManifestDigest,
      "Governance claim source digest"
    ),
    sourceObjectVersion: token(
      root.sourceObjectVersion,
      "Governance claim object version"
    ),
    sourceSha256: parseLowercaseSha256Digest(
      root.sourceSha256,
      "Governance claim sha256"
    ),
    sourceSizeBytes: parsePositiveInteger(
      root.sourceSizeBytes,
      "Governance claim size"
    ),
    policyId: token(root.policyId, "Governance claim policy"),
    policyVersion: token(root.policyVersion, "Governance claim policy version"),
    policyDigest: parseLowercaseSha256Digest(
      root.policyDigest,
      "Governance claim policy digest"
    ),
    providerCode: token(root.providerCode, "Governance claim provider"),
    attemptId: parseLowercaseUuid(root.attemptId, "Governance claim attempt"),
    leaseId: parseLowercaseUuid(root.leaseId, "Governance claim lease"),
    leaseOwnerId: token(root.leaseOwnerId, "Governance claim lease owner"),
    attemptNumber: parsePositiveInteger(
      root.attemptNumber,
      "Governance claim attempt number"
    ),
    workerPrincipalCode: token(
      root.workerPrincipalCode,
      "Governance claim worker principal"
    ) as UploadGovernanceClaimReceiptV1["workerPrincipalCode"],
    claimedAt,
    expiresAt,
  })
  if (
    !UPLOAD_GOVERNANCE_WORK_STAGES.includes(facts.stage) ||
    facts.claimedWorkVersion !== facts.expectedWorkVersion + 1 ||
    facts.rootVersionAtClaim !== facts.expectedRootVersion ||
    facts.workerPrincipalCode !== "service-media-governance-worker-v1" ||
    expiresAt.getTime() <= claimedAt.getTime()
  ) {
    throw new PersistenceDocumentError("Governance claim receipt invariants")
  }
  const claimReceiptDigest = parseLowercaseSha256Digest(
    root.claimReceiptDigest,
    "Governance claim receipt digest"
  )
  if (claimReceiptDigest !== digestGovernanceClaimReceipt(facts)) {
    throw new PersistenceDocumentError("Governance claim receipt digest")
  }
  return Object.freeze({ ...facts, claimReceiptDigest })
}

function parseAttemptReceipt(
  value: unknown
): UploadGovernanceWorkAttemptReceiptV1 {
  const root = readPersistenceRecord(
    value,
    [
      "claim",
      "result",
      "failureClass",
      "failureDisposition",
      "failureCode",
      "normalizedEvidenceDigest",
      "finishedAt",
      "attemptReceiptDigest",
    ],
    [],
    "Governance attempt receipt"
  )
  const claim = parseClaimReceipt(root.claim)
  const finishedAt = parseDate(root.finishedAt, "Governance attempt finishedAt")
  const result = root.result as UploadGovernanceWorkAttemptReceiptV1["result"]
  if (!UPLOAD_GOVERNANCE_WORK_ATTEMPT_RESULTS.includes(result)) {
    throw new PersistenceDocumentError("Governance attempt result")
  }
  const failureClass =
    root.failureClass as UploadGovernanceWorkAttemptReceiptV1["failureClass"]
  const failureDisposition =
    root.failureDisposition as UploadGovernanceWorkAttemptReceiptV1["failureDisposition"]
  if (
    (failureClass !== null &&
      !UPLOAD_GOVERNANCE_FAILURE_CLASSES.includes(failureClass)) ||
    (failureDisposition !== null &&
      !UPLOAD_GOVERNANCE_FAILURE_DISPOSITIONS.includes(failureDisposition))
  ) {
    throw new PersistenceDocumentError(
      "Governance attempt failure classification"
    )
  }
  const facts = Object.freeze({
    claim,
    result,
    failureClass,
    failureDisposition,
    failureCode:
      root.failureCode === null
        ? null
        : token(root.failureCode, "Governance failure code"),
    normalizedEvidenceDigest:
      root.normalizedEvidenceDigest === null
        ? null
        : parseLowercaseSha256Digest(
            root.normalizedEvidenceDigest,
            "Governance normalized evidence digest"
          ),
    finishedAt,
  })
  const isSafe = result === "SAFE"
  const isFailure =
    result === "RETRYABLE_FAILURE" || result === "TERMINAL_FAILURE"
  const mode = classifyGovernanceWorkProviderCode(
    claim.stage,
    claim.providerCode
  )
  if (
    mode === null ||
    finishedAt.getTime() < claim.claimedAt.getTime() ||
    (isSafe &&
      (facts.failureClass !== null ||
        facts.failureDisposition !== null ||
        facts.failureCode !== null ||
        facts.normalizedEvidenceDigest === null)) ||
    (result === "POLICY_REJECTED" &&
      (facts.failureClass === null ||
        facts.failureDisposition !== "TERMINAL_REJECT" ||
        facts.failureCode === null)) ||
    (isFailure &&
      (facts.failureClass === null ||
        facts.failureDisposition === null ||
        facts.failureCode === null)) ||
    (result === "RETRYABLE_FAILURE" &&
      facts.failureDisposition !== "RETRYABLE_TO_MAX_FIVE") ||
    (result === "TERMINAL_FAILURE" &&
      facts.failureDisposition === "RETRYABLE_TO_MAX_FIVE") ||
    ((facts.failureClass !== null ||
      facts.failureDisposition !== null ||
      facts.failureCode !== null) &&
      !isServiceMediaStageFailureForPersistence(
        {
          failureClass: facts.failureClass,
          failureDisposition: facts.failureDisposition,
          failureCode: facts.failureCode,
        },
        claim.stage,
        mode
      ))
  ) {
    throw new PersistenceDocumentError("Governance attempt result semantics")
  }
  const attemptReceiptDigest = parseLowercaseSha256Digest(
    root.attemptReceiptDigest,
    "Governance attempt receipt digest"
  )
  if (attemptReceiptDigest !== digestGovernanceAttemptReceipt(facts)) {
    throw new PersistenceDocumentError("Governance attempt receipt digest")
  }
  return Object.freeze({ ...facts, attemptReceiptDigest })
}

const IMMUTABLE_OBJECT_PROOF_KEYS = Object.freeze([
  "schemaVersion",
  "storageProvider",
  "logicalBucketCode",
  "objectIdentityDigest",
  "applicationObjectVersion",
  "storageEntityTag",
  "exactSizeBytes",
  "sha256",
  "contentType",
  "sourceManifestDigest",
  "transformParametersDigest",
  "variantTransformAuthorityDigest",
  "technicalVariant",
  "targetMaximumWidth",
  "conditionalCreate",
  "postWriteReadVerified",
  "verifiedAt",
  "proofDigest",
] as const)

const TARGET_MANIFEST_V2_KEYS = Object.freeze([
  "schemaVersion",
  "manifestId",
  "manifestDigest",
  "role",
  "variant",
  "storageProvider",
  "bucketCode",
  "objectKey",
  "objectVersion",
  "checksumAlgorithm",
  "checksumDigest",
  "actualSizeBytes",
  "detectedMimeType",
  "sourceManifestDigest",
  "relationshipType",
  "transformPolicyId",
  "transformPolicyVersion",
  "transformParametersDigest",
  "bindingPolicyId",
  "bindingPolicyVersion",
  "boundAtIso",
  "targetMaximumWidth",
  "variantTransformAuthorityDigest",
  "immutableObjectProof",
] as const)

function objectKey(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length > 512 ||
    !/^[^:\s\\/]+(?:\/[^:\s\\/]+)*$/u.test(value)
  ) {
    throw new PersistenceDocumentError(label)
  }
  return value
}

/**
 * This is intentionally an authority-neutral persistence parser. Production
 * R2 targets remain inert until the secret-owning participant re-authorizes
 * them; this parser proves only exact v2 shape and self-contained digests.
 */
function parseStagedTarget(
  value: unknown,
  sourceManifestDigest: string
): UploadTargetObjectManifestV2 {
  const root = readPersistenceRecord(
    value,
    TARGET_MANIFEST_V2_KEYS,
    [],
    "Governance staged target"
  )
  const proofRoot = readPersistenceRecord(
    root.immutableObjectProof,
    IMMUTABLE_OBJECT_PROOF_KEYS,
    [],
    "Governance staged target proof"
  )
  const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS.find(
    (candidate) =>
      candidate.variant === root.variant &&
      candidate.targetMaximumWidth === root.targetMaximumWidth &&
      candidate.relationshipType === root.relationshipType
  )
  if (
    root.schemaVersion !== 2 ||
    root.role !== "PUBLIC_DERIVATIVE" ||
    (root.storageProvider !== "R2" && root.storageProvider !== "TEST_FAKE") ||
    root.bucketCode !== "public_derivative" ||
    root.checksumAlgorithm !== "sha256" ||
    root.detectedMimeType !== "image/webp" ||
    root.sourceManifestDigest !== sourceManifestDigest ||
    root.transformPolicyId !== SERVICE_MEDIA_DERIVATIVE_POLICY_ID ||
    root.transformPolicyVersion !== SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION ||
    root.bindingPolicyId !== SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID ||
    root.bindingPolicyVersion !==
      SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION ||
    !slot ||
    proofRoot.schemaVersion !== 1 ||
    proofRoot.storageProvider !== root.storageProvider ||
    proofRoot.logicalBucketCode !== "public_derivative" ||
    proofRoot.contentType !== "image/webp" ||
    proofRoot.sourceManifestDigest !== sourceManifestDigest ||
    proofRoot.technicalVariant !== slot.variant ||
    proofRoot.targetMaximumWidth !== slot.targetMaximumWidth ||
    proofRoot.conditionalCreate !== true ||
    proofRoot.postWriteReadVerified !== true
  ) {
    throw new PersistenceDocumentError(
      "Governance staged target classification"
    )
  }
  if (typeof root.boundAtIso !== "string") {
    throw new PersistenceDocumentError("Governance staged target boundAt")
  }
  const boundAt = new Date(root.boundAtIso)
  if (
    !Number.isFinite(boundAt.getTime()) ||
    boundAt.toISOString() !== root.boundAtIso
  ) {
    throw new PersistenceDocumentError("Governance staged target boundAt")
  }
  const proofFacts = Object.freeze({
    schemaVersion: 1 as const,
    storageProvider: root.storageProvider,
    logicalBucketCode: "public_derivative" as const,
    objectIdentityDigest: parseLowercaseSha256Digest(
      proofRoot.objectIdentityDigest,
      "Governance staged target object identity"
    ),
    applicationObjectVersion: token(
      proofRoot.applicationObjectVersion,
      "Governance staged target application object version"
    ),
    storageEntityTag: token(
      proofRoot.storageEntityTag,
      "Governance staged target entity tag"
    ),
    exactSizeBytes: parsePositiveInteger(
      proofRoot.exactSizeBytes,
      "Governance staged target proof size"
    ),
    sha256: parseLowercaseSha256Digest(
      proofRoot.sha256,
      "Governance staged target proof sha256"
    ),
    contentType: "image/webp" as const,
    sourceManifestDigest,
    transformParametersDigest: parseLowercaseSha256Digest(
      proofRoot.transformParametersDigest,
      "Governance staged target proof transform"
    ),
    variantTransformAuthorityDigest: parseLowercaseSha256Digest(
      proofRoot.variantTransformAuthorityDigest,
      "Governance staged target proof authority"
    ),
    technicalVariant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
    conditionalCreate: true as const,
    postWriteReadVerified: true as const,
    verifiedAt: parseDate(
      proofRoot.verifiedAt,
      "Governance staged target proof verifiedAt"
    ),
  })
  const proofDigest = parseLowercaseSha256Digest(
    proofRoot.proofDigest,
    "Governance staged target proof digest"
  )
  if (proofDigest !== digestImmutableObjectProof(proofFacts)) {
    throw new PersistenceDocumentError("Governance staged target proof digest")
  }
  const immutableObjectProof = Object.freeze({ ...proofFacts, proofDigest })
  const manifestFacts = Object.freeze({
    schemaVersion: 2 as const,
    manifestId: parseLowercaseUuid(
      root.manifestId,
      "Governance staged target manifest id"
    ),
    role: "PUBLIC_DERIVATIVE" as const,
    variant: slot.variant,
    storageProvider: root.storageProvider,
    bucketCode: "public_derivative" as const,
    objectKey: objectKey(root.objectKey, "Governance staged target object key"),
    objectVersion: token(
      root.objectVersion,
      "Governance staged target object version"
    ),
    checksumAlgorithm: "sha256" as const,
    checksumDigest: parseLowercaseSha256Digest(
      root.checksumDigest,
      "Governance staged target checksum"
    ),
    actualSizeBytes: parsePositiveInteger(
      root.actualSizeBytes,
      "Governance staged target size"
    ),
    detectedMimeType: "image/webp" as const,
    sourceManifestDigest,
    relationshipType: slot.relationshipType,
    transformPolicyId: SERVICE_MEDIA_DERIVATIVE_POLICY_ID,
    transformPolicyVersion: SERVICE_MEDIA_DERIVATIVE_POLICY_VERSION,
    transformParametersDigest: parseLowercaseSha256Digest(
      root.transformParametersDigest,
      "Governance staged target transform"
    ),
    bindingPolicyId: SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_ID,
    bindingPolicyVersion: SERVICE_MEDIA_DERIVATIVE_BINDING_POLICY_VERSION,
    boundAtIso: root.boundAtIso,
    targetMaximumWidth: slot.targetMaximumWidth,
    variantTransformAuthorityDigest: parseLowercaseSha256Digest(
      root.variantTransformAuthorityDigest,
      "Governance staged target authority"
    ),
    immutableObjectProof,
  })
  if (
    manifestFacts.objectVersion !== proofFacts.applicationObjectVersion ||
    manifestFacts.checksumDigest !== proofFacts.sha256 ||
    manifestFacts.actualSizeBytes !== proofFacts.exactSizeBytes ||
    manifestFacts.transformParametersDigest !==
      proofFacts.transformParametersDigest ||
    manifestFacts.variantTransformAuthorityDigest !==
      proofFacts.variantTransformAuthorityDigest
  ) {
    throw new PersistenceDocumentError("Governance staged target proof binding")
  }
  const manifestDigest = parseLowercaseSha256Digest(
    root.manifestDigest,
    "Governance staged target manifest digest"
  )
  if (manifestDigest !== digestServiceMediaTargetManifestV2(manifestFacts)) {
    throw new PersistenceDocumentError(
      "Governance staged target manifest digest"
    )
  }
  return Object.freeze({ ...manifestFacts, manifestDigest })
}

export function mapUploadGovernanceWorkToDocument(
  work: UploadGovernanceWorkRecordV1
): UploadGovernanceWorkDocumentV1 {
  return Object.freeze({
    _id: work.workId,
    schemaVersion: GOVERNANCE_WORK_SCHEMA_VERSION,
    workId: work.workId,
    uploadId: work.uploadId,
    sourceManifestDigest: work.sourceManifestDigest,
    sourceObjectVersion: work.sourceObjectVersion,
    sourceSha256: work.sourceSha256,
    sourceSizeBytes: work.sourceSizeBytes,
    stage: work.stage,
    status: work.status,
    providerCode: work.providerCode,
    policyId: work.policyId,
    policyVersion: work.policyVersion,
    policyDigest: work.policyDigest,
    rootVersionAtEnqueue: work.rootVersionAtEnqueue,
    governanceEpochAtEnqueue: work.governanceEpochAtEnqueue,
    scheduleOriginAt: new Date(work.scheduleOriginAt.getTime()),
    nextAttemptAt:
      work.nextAttemptAt === null
        ? null
        : new Date(work.nextAttemptAt.getTime()),
    attemptCount: work.attemptCount,
    activeLease: work.activeLease,
    attempts: work.attempts,
    stagedTargets: work.stagedTargets,
    stagedTargetDisposition: work.stagedTargetDisposition,
    stagedTargetRetentionClass: work.stagedTargetRetentionClass,
    stagedTargetRetentionPolicyVersion: work.stagedTargetRetentionPolicyVersion,
    stagedTargetRetentionPolicyDigest: work.stagedTargetRetentionPolicyDigest,
    stagedTargetRetentionAnchorAt:
      work.stagedTargetRetentionAnchorAt === null
        ? null
        : new Date(work.stagedTargetRetentionAnchorAt.getTime()),
    stagedTargetDeletionEligibleAt:
      work.stagedTargetDeletionEligibleAt === null
        ? null
        : new Date(work.stagedTargetDeletionEligibleAt.getTime()),
    version: work.version,
    createdAt: new Date(work.createdAt.getTime()),
    updatedAt: new Date(work.updatedAt.getTime()),
  })
}

export function mapUploadGovernanceWorkDocumentToRecord(
  value: unknown
): UploadGovernanceWorkRecordV1 {
  const root = readPersistenceRecord(
    value,
    Object.keys(UPLOAD_GOVERNANCE_WORK_PROJECTION),
    [],
    "Governance work document"
  )
  if (root.schemaVersion !== GOVERNANCE_WORK_SCHEMA_VERSION) {
    throw new PersistenceDocumentError("Governance work schema")
  }
  const workId = parseLowercaseUuid(root._id, "Governance work id")
  const parsedWorkId = parseLowercaseUuid(root.workId, "Governance work workId")
  if (workId !== parsedWorkId) {
    throw new PersistenceDocumentError("Governance work identity")
  }
  const stage = root.stage as UploadGovernanceWorkRecordV1["stage"]
  const status = root.status as UploadGovernanceWorkRecordV1["status"]
  if (
    !UPLOAD_GOVERNANCE_WORK_STAGES.includes(stage) ||
    !UPLOAD_GOVERNANCE_WORK_STATUSES.includes(status) ||
    !UPLOAD_GOVERNANCE_STAGED_TARGET_DISPOSITIONS.includes(
      root.stagedTargetDisposition as UploadGovernanceWorkRecordV1["stagedTargetDisposition"]
    )
  ) {
    throw new PersistenceDocumentError("Governance work classification")
  }
  const activeLease =
    root.activeLease === null ? null : parseClaimReceipt(root.activeLease)
  const attempts = Array.isArray(root.attempts)
    ? root.attempts.map((item) => parseAttemptReceipt(item))
    : (() => {
        throw new PersistenceDocumentError("Governance work attempts")
      })()
  const attemptCount = parseSafeInteger(
    root.attemptCount,
    "Governance attempt count"
  )
  if (
    attemptCount !== attempts.length + (activeLease === null ? 0 : 1) ||
    attemptCount > 5
  ) {
    throw new PersistenceDocumentError("Governance work attempt invariant")
  }
  const uploadId = parseLowercaseUuid(root.uploadId, "Governance work upload")
  const sourceManifestDigest = parseLowercaseSha256Digest(
    root.sourceManifestDigest,
    "Governance work source digest"
  )
  const sourceObjectVersion = token(
    root.sourceObjectVersion,
    "Governance work object version"
  )
  const sourceSha256 = parseLowercaseSha256Digest(
    root.sourceSha256,
    "Governance work sha256"
  )
  const sourceSizeBytes = parsePositiveInteger(
    root.sourceSizeBytes,
    "Governance work size"
  )
  const providerCode = token(root.providerCode, "Governance work provider")
  if (!governanceWorkProviderCodeMatchesStage(stage, providerCode)) {
    throw new PersistenceDocumentError("Governance work provider authority")
  }
  const policyId = token(root.policyId, "Governance work policy")
  const policyVersion = token(
    root.policyVersion,
    "Governance work policy version"
  )
  const policyDigest = parseLowercaseSha256Digest(
    root.policyDigest,
    "Governance work policy digest"
  )
  const stagedTargetsRaw = root.stagedTargets
  if (!Array.isArray(stagedTargetsRaw)) {
    throw new PersistenceDocumentError("Governance staged targets")
  }
  const seenVariants = new Set<string>()
  const source = Object.freeze({
    manifestDigest: sourceManifestDigest,
    objectVersion: sourceObjectVersion,
    checksumDigest: sourceSha256,
    actualSizeBytes: sourceSizeBytes,
  })
  const stagedTargets = stagedTargetsRaw.map((item) => {
    const target = parseStagedTarget(item, sourceManifestDigest)
    const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS.find(
      (candidate) => candidate.variant === target?.variant
    )
    if (
      !slot ||
      seenVariants.has(slot.variant) ||
      (target.storageProvider === "TEST_FAKE" &&
        !validateServiceMediaTargetManifestV2(source, target, slot))
    ) {
      throw new PersistenceDocumentError("Governance staged target")
    }
    seenVariants.add(slot.variant)
    return target
  })
  if (stage !== "DERIVATIVES" && stagedTargets.length !== 0) {
    throw new PersistenceDocumentError("Governance staged target stage")
  }
  if (
    root.stagedTargetRetentionClass !==
      SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_CLASS ||
    root.stagedTargetRetentionPolicyVersion !==
      SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION
  ) {
    throw new PersistenceDocumentError("Governance staged retention policy")
  }
  const stagedTargetDisposition =
    root.stagedTargetDisposition as UploadGovernanceWorkRecordV1["stagedTargetDisposition"]
  const stagedTargetRetentionAnchorAt = parseNullableDate(
    root.stagedTargetRetentionAnchorAt,
    "Governance staged retention anchor"
  )
  const stagedTargetDeletionEligibleAt = parseNullableDate(
    root.stagedTargetDeletionEligibleAt,
    "Governance staged deletion eligible"
  )
  const stagedTargetRetentionPolicyDigest = parseLowercaseSha256Digest(
    root.stagedTargetRetentionPolicyDigest,
    "Governance staged retention digest"
  )
  const stagedTargetStatusIsValid =
    stagedTargets.length === 0
      ? stagedTargetDisposition === "NONE"
      : status === "LEASED" || status === "RETRY_WAIT" || status === "BLOCKED"
        ? stagedTargetDisposition === "ACTIVE_PRIVATE"
        : status === "SUCCEEDED"
          ? stagedTargetDisposition === "COMMITTED"
          : status === "POLICY_REJECTED" ||
              status === "EXHAUSTED" ||
              status === "CANCELLED"
            ? stagedTargetDisposition === "ORPHAN_RECONCILIATION_REQUIRED"
            : false
  if (
    (stagedTargets.length === 0) !== (stagedTargetDisposition === "NONE") ||
    !stagedTargetStatusIsValid ||
    stagedTargetRetentionPolicyDigest !==
      STAGED_TARGET_RETENTION_POLICY_DIGEST ||
    (stagedTargetDisposition === "ORPHAN_RECONCILIATION_REQUIRED") !==
      (stagedTargetRetentionAnchorAt !== null &&
        stagedTargetDeletionEligibleAt !== null) ||
    (stagedTargetRetentionAnchorAt !== null &&
      stagedTargetDeletionEligibleAt !== null &&
      stagedTargetDeletionEligibleAt.getTime() -
        stagedTargetRetentionAnchorAt.getTime() !==
        30 * 24 * 60 * 60_000)
  ) {
    throw new PersistenceDocumentError("Governance staged target disposition")
  }
  const record: UploadGovernanceWorkRecordV1 = Object.freeze({
    workId,
    uploadId,
    sourceManifestDigest,
    sourceObjectVersion,
    sourceSha256,
    sourceSizeBytes,
    stage,
    status,
    providerCode,
    policyId,
    policyVersion,
    policyDigest,
    rootVersionAtEnqueue: parsePositiveInteger(
      root.rootVersionAtEnqueue,
      "Governance work root version at enqueue"
    ),
    governanceEpochAtEnqueue: nonnegativeInteger(
      root.governanceEpochAtEnqueue,
      "Governance work governance epoch at enqueue"
    ),
    scheduleOriginAt: parseDate(
      root.scheduleOriginAt,
      "Governance work schedule origin"
    ),
    nextAttemptAt: parseNullableDate(
      root.nextAttemptAt,
      "Governance work next attempt"
    ),
    attemptCount,
    activeLease,
    attempts: Object.freeze(attempts),
    stagedTargets: Object.freeze(stagedTargets),
    stagedTargetDisposition,
    stagedTargetRetentionClass: SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_CLASS,
    stagedTargetRetentionPolicyVersion:
      SERVICE_MEDIA_STAGED_DERIVATIVE_RETENTION_VERSION,
    stagedTargetRetentionPolicyDigest,
    stagedTargetRetentionAnchorAt,
    stagedTargetDeletionEligibleAt,
    version: parsePositiveInteger(root.version, "Governance work version"),
    createdAt: parseDate(root.createdAt, "Governance work createdAt"),
    updatedAt: parseDate(root.updatedAt, "Governance work updatedAt"),
  })
  if (
    !validateGovernanceWorkRecordShape(record) ||
    attempts.some(
      (attempt, index) =>
        attempt.claim.workId !== workId ||
        attempt.claim.uploadId !== uploadId ||
        attempt.claim.stage !== stage ||
        attempt.claim.providerCode !== providerCode ||
        attempt.claim.sourceManifestDigest !== sourceManifestDigest ||
        attempt.claim.sourceObjectVersion !== sourceObjectVersion ||
        attempt.claim.sourceSha256 !== sourceSha256 ||
        attempt.claim.sourceSizeBytes !== sourceSizeBytes ||
        attempt.claim.policyId !== policyId ||
        attempt.claim.policyVersion !== policyVersion ||
        attempt.claim.policyDigest !== policyDigest ||
        attempt.claim.attemptNumber !== index + 1
    ) ||
    (activeLease !== null &&
      (activeLease.workId !== workId ||
        activeLease.uploadId !== uploadId ||
        activeLease.stage !== stage ||
        activeLease.providerCode !== providerCode ||
        activeLease.sourceManifestDigest !== sourceManifestDigest ||
        activeLease.sourceObjectVersion !== sourceObjectVersion ||
        activeLease.sourceSha256 !== sourceSha256 ||
        activeLease.sourceSizeBytes !== sourceSizeBytes ||
        activeLease.policyId !== policyId ||
        activeLease.policyVersion !== policyVersion ||
        activeLease.policyDigest !== policyDigest))
  ) {
    throw new PersistenceDocumentError("Governance work invariants")
  }
  return record
}

function nonnegativeInteger(value: unknown, label: string): number {
  const parsed = parseSafeInteger(value, label)
  if (parsed < 0) throw new PersistenceDocumentError(label)
  return parsed
}
