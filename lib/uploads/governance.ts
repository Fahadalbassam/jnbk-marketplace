import {
  digestDecisionSet,
  digestGovernanceSeal,
  isSha256Digest,
} from "@/lib/uploads/canonical"
import {
  UPLOAD_DECISION_RESULTS,
  UPLOAD_DECISION_SOURCES,
  UPLOAD_DECISION_TYPES,
  type UploadDecision,
  type UploadDecisionType,
  type UploadGovernanceDecisionEvidence,
  type UploadGovernanceSeal,
  type UploadRecord,
} from "@/lib/uploads/contracts"
import {
  classifyGovernanceWorkProviderCode,
  digestGovernanceAttemptReceipt,
  digestGovernanceClaimReceipt,
  digestNormalizedGovernanceEvidence,
  P3_2A_FAKE_PROVIDER_REGISTRY,
  P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY,
  validateGovernanceWorkRecordShape,
  validateNormalizedGovernanceEvidence,
  type NormalizedGovernanceDecisionEvidenceV1,
  type ServiceMediaExecutionAuthorityMode,
  type UploadGovernanceWorkRecordV1,
} from "@/lib/uploads/governance-work"
import {
  hasExactServiceMediaGovernanceDecisionOrder,
  isExactUploadPurposePolicy,
  SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER,
  type UploadPurposePolicy,
} from "@/lib/uploads/policy"
import {
  retentionPolicyMatchesRoot,
  type UploadRetentionPolicy,
} from "@/lib/uploads/retention"

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
const SAFE_TOKEN_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/u

function normalizedEvidenceMatchesDecision(decision: UploadDecision): boolean {
  const envelope = decision.normalizedEvidence
  if (envelope === null) return decision.normalizedEvidenceDigest === null
  if (
    decision.normalizedEvidenceDigest === null ||
    !validateNormalizedGovernanceEvidence(envelope) ||
    decision.normalizedEvidenceDigest !== envelope.evidence.evidenceDigest ||
    envelope.evidence.decisionType !== decision.decisionType ||
    envelope.evidence.sourceManifestDigest !== decision.sourceManifestDigest
  ) {
    return false
  }
  const expectedEvidenceRef = (() => {
    if (envelope.kind === "MALWARE_RESULT") {
      return `scan:${envelope.evidence.attemptId}`
    }
    if (
      envelope.kind === "GOVERNANCE_FAILURE" &&
      envelope.evidence.workId === null
    ) {
      return `scan:${envelope.evidence.attemptId}`
    }
    return `gw:${envelope.evidence.workId}:${envelope.evidence.attemptId}`
  })()
  if (decision.evidenceRef !== expectedEvidenceRef) return false
  if (envelope.kind === "MALWARE_RESULT") {
    const evidence = envelope.evidence
    return (
      decision.providerCode === evidence.providerCode &&
      decision.policyId === evidence.scanPolicyId &&
      decision.policyVersion === evidence.scanPolicyVersion &&
      ((decision.result === "SAFE" && evidence.result === "SAFE") ||
        (decision.result === "REJECTED" &&
          evidence.result === "MALWARE_DETECTED") ||
        (decision.result === "ERROR" && evidence.result === "ERROR"))
    )
  }
  if (envelope.kind === "MEDIA_INTEGRITY_SAFE") {
    const evidence = envelope.evidence
    return (
      decision.result === "SAFE" &&
      decision.providerCode === evidence.engineCode &&
      decision.policyId === evidence.decoderPolicyId &&
      decision.policyVersion === evidence.decoderPolicyVersion
    )
  }
  if (envelope.kind === "EXTERNAL_POLICY_RESULT") {
    const evidence = envelope.evidence
    return (
      decision.providerCode === evidence.providerCode &&
      decision.policyId === evidence.policyId &&
      decision.policyVersion === evidence.policyVersion &&
      decision.result === evidence.result
    )
  }
  const evidence = envelope.evidence
  return (
    decision.result === "ERROR" &&
    decision.providerCode === evidence.authorityCode &&
    decision.policyId === evidence.policyId &&
    decision.policyVersion === evidence.policyVersion
  )
}

export type UploadSafetyEvaluation = Readonly<{
  safe: boolean
  missingDecisionTypes: readonly UploadDecisionType[]
  blockedReasons: readonly string[]
}>

export const SERVICE_MEDIA_APPROVAL_BLOCK_REASONS = Object.freeze([
  "PURPOSE_OR_POLICY_INVALID",
  "ROOT_NOT_APPROVABLE",
  "SOURCE_AUTHORITY_STALE",
  "DECISION_HISTORY_INVALID",
  "DECISION_SET_NOT_EXACT",
  "DECISION_ORDER_INVALID",
  "DECISION_NOT_SAFE",
  "DECISION_EVIDENCE_INVALID",
  "DECISION_LINEAGE_STALE",
  "DECISION_AGGREGATE_STALE",
  "AUTHORITY_MODE_MIXED",
  "AUTHORITY_NOT_ALLOWLISTED",
  "WORK_SET_NOT_EXACT",
  "WORK_NOT_SUCCEEDED",
  "WORK_LINEAGE_STALE",
  "SEAL_V3_NOT_READY",
] as const)

export type ServiceMediaApprovalBlockReason =
  (typeof SERVICE_MEDIA_APPROVAL_BLOCK_REASONS)[number]

const serviceMediaApprovalCapabilities = new WeakSet<object>()

declare const SERVICE_MEDIA_APPROVAL_CAPABILITY_BRAND: unique symbol

export type ServiceMediaGovernanceApprovalCapability = Readonly<{
  schemaVersion: 1
  uploadId: string
  rootVersion: number
  governanceEpoch: number
  sourceManifestDigest: string
  decisionSetDigest: string
  authorityMode: ServiceMediaExecutionAuthorityMode
  successfulWorkIds: Readonly<{
    MEDIA_INTEGRITY: string
    IMAGE_SAFETY: string
    CONTENT_MODERATION: string
  }>
  seal: UploadGovernanceSeal & Readonly<{ schemaVersion: 3 }>
  [SERVICE_MEDIA_APPROVAL_CAPABILITY_BRAND]: true
}>

export type ServiceMediaGovernanceApprovalEvaluation = Readonly<
  | {
      ready: true
      capability: ServiceMediaGovernanceApprovalCapability
      blockedReasons: readonly []
    }
  | {
      ready: false
      capability: null
      blockedReasons: readonly ServiceMediaApprovalBlockReason[]
    }
>

export function isServiceMediaGovernanceApprovalCapability(
  value: unknown
): value is ServiceMediaGovernanceApprovalCapability {
  return (
    value !== null &&
    typeof value === "object" &&
    serviceMediaApprovalCapabilities.has(value)
  )
}

export function validateUploadDecision(decision: UploadDecision): boolean {
  const evidencePairValid =
    (decision.normalizedEvidence === null) ===
      (decision.normalizedEvidenceDigest === null) &&
    (decision.normalizedEvidence === null ||
      decision.providerEventDigest === null) &&
    normalizedEvidenceMatchesDecision(decision) &&
    (decision.normalizedEvidence === null ||
      (isSha256Digest(decision.normalizedEvidenceDigest) &&
        decision.normalizedEvidenceDigest ===
          digestNormalizedGovernanceEvidence(decision.normalizedEvidence)))
  return (
    evidencePairValid &&
    UUID_V4_PATTERN.test(decision.decisionId) &&
    UUID_V4_PATTERN.test(decision.uploadId) &&
    isSha256Digest(decision.sourceManifestDigest) &&
    UPLOAD_DECISION_TYPES.includes(decision.decisionType) &&
    UPLOAD_DECISION_SOURCES.includes(decision.decisionSource) &&
    UPLOAD_DECISION_RESULTS.includes(decision.result) &&
    SAFE_TOKEN_PATTERN.test(decision.publicReasonCode) &&
    SAFE_TOKEN_PATTERN.test(decision.internalReasonCode) &&
    SAFE_TOKEN_PATTERN.test(decision.providerCode) &&
    (decision.providerEventDigest === null ||
      isSha256Digest(decision.providerEventDigest)) &&
    SAFE_TOKEN_PATTERN.test(decision.policyId) &&
    SAFE_TOKEN_PATTERN.test(decision.policyVersion) &&
    (decision.scanAttemptId === null ||
      UUID_V4_PATTERN.test(decision.scanAttemptId)) &&
    (decision.scanLeaseId === null ||
      UUID_V4_PATTERN.test(decision.scanLeaseId)) &&
    SAFE_TOKEN_PATTERN.test(decision.requestId) &&
    SAFE_TOKEN_PATTERN.test(decision.correlationId) &&
    (decision.evidenceRef === null ||
      SAFE_TOKEN_PATTERN.test(decision.evidenceRef)) &&
    isSha256Digest(decision.idempotencyKeyDigest) &&
    isSha256Digest(decision.commandDigest) &&
    Number.isSafeInteger(decision.expectedUploadVersion) &&
    decision.expectedUploadVersion >= 1 &&
    Number.isSafeInteger(decision.acceptedOrder) &&
    decision.acceptedOrder >= 1 &&
    decision.acceptedUploadVersion === decision.expectedUploadVersion + 1 &&
    Number.isSafeInteger(decision.governanceEpoch) &&
    decision.governanceEpoch >= 1 &&
    decision.createdAt instanceof Date &&
    Number.isFinite(decision.createdAt.getTime())
  )
}

export function effectiveUploadDecisions(
  decisions: readonly UploadDecision[]
): Readonly<{
  ordered: readonly UploadDecision[]
  effective: readonly UploadDecision[]
}> | null {
  if (
    !Array.isArray(decisions) ||
    decisions.some((decision) => !validateUploadDecision(decision))
  ) {
    return null
  }
  const ordered = [...decisions].sort(
    (left, right) => left.acceptedOrder - right.acceptedOrder
  )
  const orders = new Set<number>()
  const byType = new Map<UploadDecisionType, UploadDecision>()
  for (const decision of ordered) {
    if (orders.has(decision.acceptedOrder)) return null
    orders.add(decision.acceptedOrder)
    byType.set(decision.decisionType, decision)
  }
  const effective = [...byType.values()].sort(
    (left, right) => left.acceptedOrder - right.acceptedOrder
  )
  return Object.freeze({
    ordered: Object.freeze(ordered),
    effective: Object.freeze(effective),
  })
}

function serviceMediaDecisionAuthorityMode(
  decision: UploadDecision
): ServiceMediaExecutionAuthorityMode | null {
  const envelope = decision.normalizedEvidence
  if (!envelope) return null
  if (envelope.kind === "MALWARE_RESULT") {
    const evidence = envelope.evidence
    if (
      evidence.authorityClass === "TEST_FAKE" &&
      evidence.providerCode ===
        P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode
    ) {
      return "TEST_FAKE"
    }
    if (
      evidence.authorityClass === "PRODUCTION" &&
      evidence.providerCode ===
        P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.providerCode
    ) {
      return "PRODUCTION"
    }
    return null
  }
  if (envelope.kind === "MEDIA_INTEGRITY_SAFE") {
    const mode = classifyGovernanceWorkProviderCode(
      "MEDIA_INTEGRITY",
      envelope.evidence.engineCode
    )
    return mode === envelope.evidence.engineAuthorityClass ? mode : null
  }
  if (envelope.kind === "EXTERNAL_POLICY_RESULT") {
    const mode = classifyGovernanceWorkProviderCode(
      envelope.evidence.decisionType,
      envelope.evidence.providerCode
    )
    return mode === envelope.evidence.providerAuthorityClass ? mode : null
  }
  if (envelope.kind === "GOVERNANCE_FAILURE") {
    const evidence = envelope.evidence
    const mode =
      evidence.decisionType === "MALWARE_SCAN"
        ? evidence.authorityCode ===
          P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode
          ? "TEST_FAKE"
          : evidence.authorityCode ===
              P3_2C_PRODUCTION_MALWARE_PROVIDER_REGISTRY.providerCode
            ? "PRODUCTION"
            : null
        : evidence.decisionType === "MEDIA_INTEGRITY" ||
            evidence.decisionType === "IMAGE_SAFETY" ||
            evidence.decisionType === "CONTENT_MODERATION"
          ? classifyGovernanceWorkProviderCode(
              evidence.decisionType,
              evidence.authorityCode
            )
          : null
    return mode === evidence.authorityClass ? mode : null
  }
  return null
}

type ServiceMediaDecisionAuthority = Readonly<{
  mode: ServiceMediaExecutionAuthorityMode
  authorityCode: string
  policyId: string
  policyVersion: string
  policyDigest: string
}>

function serviceMediaDecisionAuthority(
  decision: UploadDecision
): ServiceMediaDecisionAuthority | null {
  const envelope = decision.normalizedEvidence
  const mode = serviceMediaDecisionAuthorityMode(decision)
  if (!envelope || !mode) return null
  if (envelope.kind === "MALWARE_RESULT") {
    return Object.freeze({
      mode,
      authorityCode: envelope.evidence.providerCode,
      policyId: envelope.evidence.scanPolicyId,
      policyVersion: envelope.evidence.scanPolicyVersion,
      policyDigest: envelope.evidence.scanPolicyDigest,
    })
  }
  if (envelope.kind === "MEDIA_INTEGRITY_SAFE") {
    return Object.freeze({
      mode,
      authorityCode: envelope.evidence.engineCode,
      policyId: envelope.evidence.decoderPolicyId,
      policyVersion: envelope.evidence.decoderPolicyVersion,
      policyDigest: envelope.evidence.decoderPolicyDigest,
    })
  }
  if (envelope.kind === "EXTERNAL_POLICY_RESULT") {
    return Object.freeze({
      mode,
      authorityCode: envelope.evidence.providerCode,
      policyId: envelope.evidence.policyId,
      policyVersion: envelope.evidence.policyVersion,
      policyDigest: envelope.evidence.policyDigest,
    })
  }
  return Object.freeze({
    mode,
    authorityCode: envelope.evidence.authorityCode,
    policyId: envelope.evidence.policyId,
    policyVersion: envelope.evidence.policyVersion,
    policyDigest: envelope.evidence.policyDigest,
  })
}

function sameServiceMediaDecisionAuthority(
  left: ServiceMediaDecisionAuthority,
  right: ServiceMediaDecisionAuthority
): boolean {
  return (
    left.mode === right.mode &&
    left.authorityCode === right.authorityCode &&
    left.policyId === right.policyId &&
    left.policyVersion === right.policyVersion &&
    left.policyDigest === right.policyDigest
  )
}

function evidenceForSafeDecision(
  decision: UploadDecision
): NormalizedGovernanceDecisionEvidenceV1 | null {
  return decision.result === "SAFE" &&
    decision.normalizedEvidence !== null &&
    validateUploadDecision(decision)
    ? decision.normalizedEvidence
    : null
}

function workDecisionMatchesAttempt(
  work: UploadGovernanceWorkRecordV1,
  decision: UploadDecision,
  attempt: UploadGovernanceWorkRecordV1["attempts"][number]
): boolean {
  const envelope = decision.normalizedEvidence
  if (
    !envelope ||
    envelope.kind === "MALWARE_RESULT" ||
    envelope.evidence.workId !== work.workId ||
    envelope.evidence.workVersionAtClaim !== attempt.claim.claimedWorkVersion ||
    envelope.evidence.attemptId !== attempt.claim.attemptId ||
    envelope.evidence.leaseId !== attempt.claim.leaseId ||
    envelope.evidence.leaseOwnerId !== attempt.claim.leaseOwnerId ||
    envelope.evidence.claimReceiptDigest !== attempt.claim.claimReceiptDigest ||
    envelope.evidence.rootVersionAtClaim !== attempt.claim.rootVersionAtClaim ||
    envelope.evidence.governanceEpochAtClaim !==
      attempt.claim.governanceEpochAtClaim ||
    decision.expectedUploadVersion !== attempt.claim.rootVersionAtClaim ||
    decision.governanceEpoch !== attempt.claim.governanceEpochAtClaim + 1 ||
    attempt.normalizedEvidenceDigest !== decision.normalizedEvidenceDigest
  ) {
    return false
  }
  if (decision.result === "SAFE") {
    return (
      attempt.result === "SAFE" &&
      attempt.failureClass === null &&
      attempt.failureDisposition === null &&
      attempt.failureCode === null
    )
  }
  if (decision.result !== "ERROR" || attempt.result !== "RETRYABLE_FAILURE") {
    return false
  }
  if (
    attempt.failureClass === null ||
    attempt.failureDisposition === null ||
    attempt.failureCode === null
  ) {
    return false
  }
  return (
    envelope.kind !== "GOVERNANCE_FAILURE" ||
    (attempt.failureClass === envelope.evidence.failureClass &&
      attempt.failureDisposition === envelope.evidence.failureDisposition &&
      attempt.failureCode === envelope.evidence.failureCode)
  )
}

function workMatchesDecisionHistory(
  upload: UploadRecord,
  work: UploadGovernanceWorkRecordV1,
  stageDecisions: readonly UploadDecision[],
  decision: UploadDecision,
  predecessor: UploadDecision
): boolean {
  const envelope = evidenceForSafeDecision(decision)
  if (
    !envelope ||
    envelope.kind === "MALWARE_RESULT" ||
    envelope.kind === "GOVERNANCE_FAILURE" ||
    !validateGovernanceWorkRecordShape(work) ||
    work.uploadId !== upload.uploadId ||
    work.stage !== decision.decisionType ||
    work.status !== "SUCCEEDED" ||
    work.activeLease !== null ||
    work.nextAttemptAt !== null ||
    work.sourceManifestDigest !== upload.sourceManifest?.manifestDigest ||
    work.sourceObjectVersion !== upload.sourceManifest?.objectVersion ||
    work.sourceSha256 !== upload.sourceManifest?.checksumDigest ||
    work.sourceSizeBytes !== upload.sourceManifest?.actualSizeBytes ||
    work.rootVersionAtEnqueue !== predecessor.acceptedUploadVersion ||
    work.governanceEpochAtEnqueue !== predecessor.governanceEpoch
  ) {
    return false
  }
  let authorityCode: string
  let policyId: string
  let policyVersion: string
  let policyDigest: string
  if (envelope.kind === "MEDIA_INTEGRITY_SAFE") {
    authorityCode = envelope.evidence.engineCode
    policyId = envelope.evidence.decoderPolicyId
    policyVersion = envelope.evidence.decoderPolicyVersion
    policyDigest = envelope.evidence.decoderPolicyDigest
  } else {
    authorityCode = envelope.evidence.providerCode
    policyId = envelope.evidence.policyId
    policyVersion = envelope.evidence.policyVersion
    policyDigest = envelope.evidence.policyDigest
  }
  const evidence = envelope.evidence
  if (
    work.workId !== evidence.workId ||
    work.providerCode !== authorityCode ||
    work.policyId !== policyId ||
    work.policyVersion !== policyVersion ||
    work.policyDigest !== policyDigest ||
    evidence.rootVersionAtClaim !== decision.expectedUploadVersion ||
    evidence.governanceEpochAtClaim + 1 !== decision.governanceEpoch ||
    evidence.sourceManifestDigest !== work.sourceManifestDigest ||
    evidence.sourceObjectVersion !== work.sourceObjectVersion ||
    evidence.sourceSha256 !== work.sourceSha256 ||
    evidence.sourceSizeBytes !== work.sourceSizeBytes
  ) {
    return false
  }
  let replayRootVersion = work.rootVersionAtEnqueue
  let replayGovernanceEpoch = work.governanceEpochAtEnqueue
  let replayWorkVersion = 1
  const matchedDecisionIds = new Set<string>()
  for (const attempt of work.attempts) {
    const claim = attempt.claim
    const { claimReceiptDigest: ignoredClaimDigest, ...claimFacts } = claim
    const { attemptReceiptDigest: ignoredAttemptDigest, ...attemptFacts } =
      attempt
    void ignoredClaimDigest
    void ignoredAttemptDigest
    if (
      claim.workId !== work.workId ||
      claim.uploadId !== work.uploadId ||
      claim.stage !== work.stage ||
      claim.expectedWorkVersion !== replayWorkVersion ||
      claim.claimedWorkVersion !== replayWorkVersion + 1 ||
      claim.expectedRootVersion !== replayRootVersion ||
      claim.rootVersionAtClaim !== replayRootVersion ||
      claim.governanceEpochAtClaim !== replayGovernanceEpoch ||
      claim.sourceManifestDigest !== work.sourceManifestDigest ||
      claim.sourceObjectVersion !== work.sourceObjectVersion ||
      claim.sourceSha256 !== work.sourceSha256 ||
      claim.sourceSizeBytes !== work.sourceSizeBytes ||
      claim.policyId !== work.policyId ||
      claim.policyVersion !== work.policyVersion ||
      claim.policyDigest !== work.policyDigest ||
      claim.providerCode !== work.providerCode ||
      claim.claimReceiptDigest !== digestGovernanceClaimReceipt(claimFacts) ||
      attempt.attemptReceiptDigest !==
        digestGovernanceAttemptReceipt(attemptFacts)
    ) {
      return false
    }

    if (attempt.normalizedEvidenceDigest === null) {
      if (
        attempt.result !== "RETRYABLE_FAILURE" ||
        attempt.failureClass === null ||
        attempt.failureDisposition === null ||
        attempt.failureCode === null
      ) {
        return false
      }
    } else {
      const matches = stageDecisions.filter(
        (candidate) =>
          candidate.normalizedEvidenceDigest ===
            attempt.normalizedEvidenceDigest &&
          workDecisionMatchesAttempt(work, candidate, attempt)
      )
      if (
        matches.length !== 1 ||
        matchedDecisionIds.has(matches[0]!.decisionId)
      ) {
        return false
      }
      matchedDecisionIds.add(matches[0]!.decisionId)
      replayRootVersion += 1
      replayGovernanceEpoch += 1
    }
    replayWorkVersion = claim.claimedWorkVersion + 1
  }
  const lastAttempt = work.attempts.at(-1)
  return (
    work.version === replayWorkVersion &&
    matchedDecisionIds.size === stageDecisions.length &&
    replayRootVersion === decision.acceptedUploadVersion &&
    replayGovernanceEpoch === decision.governanceEpoch &&
    Boolean(
      lastAttempt && workDecisionMatchesAttempt(work, decision, lastAttempt)
    ) &&
    evidence.attemptId === lastAttempt?.claim.attemptId
  )
}

/**
 * Produces the only pure D1 capability that may authorize the later approval
 * transaction. It intentionally accepts database-loaded facts, not caller
 * assertions about versions, modes, evidence, or work success.
 */
export function evaluateServiceMediaGovernanceForApproval(
  input: Readonly<{
    upload: UploadRecord
    decisions: readonly UploadDecision[]
    successfulWorks: readonly UploadGovernanceWorkRecordV1[]
    purposePolicy: UploadPurposePolicy
    sealedAt: Date
  }>
): ServiceMediaGovernanceApprovalEvaluation {
  const { upload, decisions, successfulWorks, purposePolicy, sealedAt } = input
  const blocked = new Set<ServiceMediaApprovalBlockReason>()
  const source = upload.sourceManifest
  if (
    upload.purpose !== "service_media" ||
    !hasExactServiceMediaGovernanceDecisionOrder(purposePolicy) ||
    upload.purposePolicyVersion !== purposePolicy.policyVersion ||
    upload.purposePolicyDigest !== purposePolicy.policyDigest ||
    upload.governancePolicyVersion !== purposePolicy.governancePolicyVersion
  ) {
    blocked.add("PURPOSE_OR_POLICY_INVALID")
  }
  if (
    upload.state !== "MODERATION_PENDING" ||
    upload.retention.deletionState !== "active" ||
    upload.expiredAt !== null ||
    upload.activeHoldCount !== 0
  ) {
    blocked.add("ROOT_NOT_APPROVABLE")
  }
  if (
    !source ||
    upload.authoritativeMetadata.detectedMimeType !== source.detectedMimeType ||
    upload.authoritativeMetadata.actualSizeBytes !== source.actualSizeBytes ||
    upload.authoritativeMetadata.sha256 !== source.checksumDigest
  ) {
    blocked.add("SOURCE_AUTHORITY_STALE")
  }

  const effective = effectiveUploadDecisions(decisions)
  if (!effective) blocked.add("DECISION_HISTORY_INVALID")
  if (
    !effective ||
    effective.effective.length !==
      SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.length
  ) {
    blocked.add("DECISION_SET_NOT_EXACT")
  }

  const ordered = effective?.ordered ?? []
  if (
    decisions.some(
      (decision, index) => decision.decisionId !== ordered[index]?.decisionId
    )
  ) {
    blocked.add("DECISION_ORDER_INVALID")
  }
  const effectiveByType = new Map(
    (effective?.effective ?? []).map(
      (decision) => [decision.decisionType, decision] as const
    )
  )
  const currentSafeDecisions = SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.map(
    (stage) => effectiveByType.get(stage)
  )
  const modes: ServiceMediaExecutionAuthorityMode[] = []
  const authorityByStage = new Map<
    UploadDecisionType,
    ServiceMediaDecisionAuthority
  >()
  let expectedStageIndex = 0
  for (let index = 0; index < ordered.length; index += 1) {
    const decision = ordered[index]
    const stageIndex = SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.indexOf(
      decision!
        .decisionType as (typeof SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER)[number]
    )
    const required =
      stageIndex >= 0 ? purposePolicy.requiredDecisions[stageIndex] : undefined
    if (
      !decision ||
      stageIndex !== expectedStageIndex ||
      decision.acceptedOrder !== index + 1
    ) {
      blocked.add("DECISION_ORDER_INVALID")
    }
    if (
      !required ||
      !["SAFE", "ERROR"].includes(decision.result) ||
      decision.policyId !== required?.policyId ||
      decision.policyVersion !== required.policyVersion
    ) {
      blocked.add("DECISION_NOT_SAFE")
    }
    if (decision.result === "SAFE" && stageIndex === expectedStageIndex) {
      expectedStageIndex += 1
    }
    const envelope = decision.normalizedEvidence
    if (!envelope) {
      blocked.add("DECISION_EVIDENCE_INVALID")
      continue
    }
    const evidence = envelope.evidence
    const predecessor = ordered[index - 1]
    if (
      decision.uploadId !== upload.uploadId ||
      !source ||
      decision.sourceManifestDigest !== source.manifestDigest ||
      evidence.sourceManifestDigest !== source.manifestDigest ||
      evidence.sourceObjectVersion !== source.objectVersion ||
      evidence.sourceSha256 !== source.checksumDigest ||
      evidence.sourceSizeBytes !== source.actualSizeBytes ||
      evidence.rootVersionAtClaim !== decision.expectedUploadVersion ||
      evidence.governanceEpochAtClaim + 1 !== decision.governanceEpoch ||
      (predecessor
        ? decision.expectedUploadVersion !==
            predecessor.acceptedUploadVersion ||
          evidence.governanceEpochAtClaim !== predecessor.governanceEpoch
        : evidence.governanceEpochAtClaim !== 0)
    ) {
      blocked.add("DECISION_LINEAGE_STALE")
    }
    const authority = serviceMediaDecisionAuthority(decision)
    if (!authority) {
      blocked.add("AUTHORITY_NOT_ALLOWLISTED")
      continue
    }
    modes.push(authority.mode)
    const priorAuthority = authorityByStage.get(decision.decisionType)
    if (
      priorAuthority &&
      !sameServiceMediaDecisionAuthority(priorAuthority, authority)
    ) {
      blocked.add("AUTHORITY_MODE_MIXED")
      blocked.add("DECISION_EVIDENCE_INVALID")
    } else if (!priorAuthority) {
      authorityByStage.set(decision.decisionType, authority)
    }
  }
  if (expectedStageIndex !== SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.length) {
    blocked.add("DECISION_SET_NOT_EXACT")
  }
  for (let index = 0; index < currentSafeDecisions.length; index += 1) {
    const decision = currentSafeDecisions[index]
    const required = purposePolicy.requiredDecisions[index]
    if (
      !decision ||
      decision.decisionType !==
        SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER[index] ||
      decision.result !== "SAFE" ||
      !required ||
      decision.policyId !== required.policyId ||
      decision.policyVersion !== required.policyVersion ||
      !evidenceForSafeDecision(decision)
    ) {
      blocked.add("DECISION_NOT_SAFE")
    }
  }
  if (new Set(modes).size > 1) blocked.add("AUTHORITY_MODE_MIXED")

  const last = ordered.at(-1)
  if (
    !effective ||
    !last ||
    upload.version !== last.acceptedUploadVersion ||
    upload.governanceEpoch !== last.governanceEpoch ||
    upload.acceptedOrderWatermark !== last.acceptedOrder ||
    upload.effectiveDecisionCount !==
      SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.length ||
    upload.effectiveDecisionSetDigest !== digestDecisionSet(effective.effective)
  ) {
    blocked.add("DECISION_AGGREGATE_STALE")
  }

  const workByStage = new Map(
    successfulWorks.map((work) => [work.stage, work] as const)
  )
  if (
    successfulWorks.length !== 3 ||
    workByStage.size !== 3 ||
    workByStage.has("DERIVATIVES")
  ) {
    blocked.add("WORK_SET_NOT_EXACT")
  }
  for (
    let index = 1;
    index < SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER.length;
    index += 1
  ) {
    const stage = SERVICE_MEDIA_GOVERNANCE_DECISION_ORDER[index]
    const work = stage === "MALWARE_SCAN" ? undefined : workByStage.get(stage)
    const decision = currentSafeDecisions[index]
    const predecessor = currentSafeDecisions[index - 1]
    const stageDecisions = ordered.filter(
      (candidate) => candidate.decisionType === stage
    )
    if (!work || work.status !== "SUCCEEDED") {
      blocked.add("WORK_NOT_SUCCEEDED")
    } else if (
      !decision ||
      !predecessor ||
      !workMatchesDecisionHistory(
        upload,
        work,
        stageDecisions,
        decision,
        predecessor
      )
    ) {
      blocked.add("WORK_LINEAGE_STALE")
    }
  }

  const seal = createUploadGovernanceSeal(upload, decisions, sealedAt)
  if (!seal || seal.schemaVersion !== 3) blocked.add("SEAL_V3_NOT_READY")
  if (blocked.size > 0 || !source || !seal || seal.schemaVersion !== 3) {
    return Object.freeze({
      ready: false,
      capability: null,
      blockedReasons: Object.freeze([...blocked]),
    })
  }
  const [authorityMode] = modes
  const mediaIntegrityWork = workByStage.get("MEDIA_INTEGRITY")!
  const imageSafetyWork = workByStage.get("IMAGE_SAFETY")!
  const contentModerationWork = workByStage.get("CONTENT_MODERATION")!
  const capability = Object.freeze({
    schemaVersion: 1 as const,
    uploadId: upload.uploadId,
    rootVersion: upload.version,
    governanceEpoch: upload.governanceEpoch,
    sourceManifestDigest: source.manifestDigest,
    decisionSetDigest: upload.effectiveDecisionSetDigest,
    authorityMode: authorityMode!,
    successfulWorkIds: Object.freeze({
      MEDIA_INTEGRITY: mediaIntegrityWork.workId,
      IMAGE_SAFETY: imageSafetyWork.workId,
      CONTENT_MODERATION: contentModerationWork.workId,
    }),
    seal,
  }) as ServiceMediaGovernanceApprovalCapability
  serviceMediaApprovalCapabilities.add(capability)
  return Object.freeze({
    ready: true,
    capability,
    blockedReasons: Object.freeze([]) as readonly [],
  })
}

export function evaluateUploadForPreApproval(
  upload: UploadRecord,
  decisions: readonly UploadDecision[],
  purposePolicy: UploadPurposePolicy,
  retentionPolicy: UploadRetentionPolicy
): UploadSafetyEvaluation {
  const blockedReasons: string[] = []
  const missingDecisionTypes: UploadDecisionType[] = []
  const effective = effectiveUploadDecisions(decisions)
  if (!effective) blockedReasons.push("DECISION_HISTORY_INVALID")
  if (
    !isExactUploadPurposePolicy(purposePolicy) ||
    purposePolicy.purpose !== upload.purpose
  ) {
    blockedReasons.push("PURPOSE_POLICY_STALE")
  }
  if (!retentionPolicyMatchesRoot(upload, retentionPolicy)) {
    blockedReasons.push("RETENTION_POLICY_STALE")
  }
  if (!upload.sourceManifest) blockedReasons.push("SOURCE_MANIFEST_MISSING")
  if (
    !["SCAN_CLEAN", "MODERATION_PENDING", "APPROVED", "FINALIZED"].includes(
      upload.state
    )
  ) {
    blockedReasons.push("STATE_NOT_APPROVABLE")
  }
  if (upload.retention.deletionState !== "active")
    blockedReasons.push("DELETION_ACTIVE")
  if (upload.activeHoldCount > 0) blockedReasons.push("HOLD_ACTIVE")
  if (
    upload.purposePolicyVersion !== purposePolicy.policyVersion ||
    upload.purposePolicyDigest !== purposePolicy.policyDigest ||
    upload.governancePolicyVersion !== purposePolicy.governancePolicyVersion ||
    upload.exposureClass !== purposePolicy.exposureClass ||
    upload.maximumExposure !== purposePolicy.maximumExposure
  ) {
    blockedReasons.push("PURPOSE_POLICY_DRIFT")
  }
  if (effective && upload.sourceManifest) {
    const map = new Map(
      effective.effective.map((decision) => [decision.decisionType, decision])
    )
    for (const requirement of purposePolicy.requiredDecisions) {
      const decision = map.get(requirement.decisionType)
      if (
        !decision ||
        decision.result !== "SAFE" ||
        decision.policyId !== requirement.policyId ||
        decision.policyVersion !== requirement.policyVersion
      ) {
        missingDecisionTypes.push(requirement.decisionType)
        continue
      }
      if (
        decision.sourceManifestDigest !== upload.sourceManifest.manifestDigest
      ) {
        blockedReasons.push(`${requirement.decisionType}:SOURCE_STALE`)
      }
      if (decision.decisionType === "MALWARE_SCAN") {
        const attempt = upload.currentScanAttempt
        if (
          !attempt ||
          attempt.status !== "ACCEPTED" ||
          decision.scanAttemptId !== attempt.attemptId ||
          decision.scanLeaseId !== attempt.leaseId ||
          decision.providerCode !== attempt.providerCode ||
          decision.policyId !== attempt.scanPolicyId ||
          decision.policyVersion !== attempt.scanPolicyVersion ||
          attempt.sourceManifestDigest !== upload.sourceManifest.manifestDigest
        ) {
          blockedReasons.push("MALWARE_SCAN:ATTEMPT_STALE")
        }
      }
    }
    if (
      effective.ordered.at(-1)?.acceptedOrder !==
        upload.acceptedOrderWatermark ||
      effective.effective.length !== upload.effectiveDecisionCount ||
      digestDecisionSet(effective.effective) !==
        upload.effectiveDecisionSetDigest
    ) {
      blockedReasons.push("DECISION_AGGREGATE_STALE")
    }
  }
  return Object.freeze({
    safe: blockedReasons.length === 0 && missingDecisionTypes.length === 0,
    missingDecisionTypes: Object.freeze(missingDecisionTypes),
    blockedReasons: Object.freeze(blockedReasons),
  })
}

export function createUploadGovernanceSeal(
  upload: UploadRecord,
  decisions: readonly UploadDecision[],
  sealedAt: Date
): UploadGovernanceSeal | null {
  const effective = effectiveUploadDecisions(decisions)
  if (
    !effective ||
    !upload.sourceManifest ||
    !(sealedAt instanceof Date) ||
    !Number.isFinite(sealedAt.getTime()) ||
    effective.ordered.at(-1)?.acceptedOrder !== upload.acceptedOrderWatermark ||
    effective.effective.length !== upload.effectiveDecisionCount ||
    digestDecisionSet(effective.effective) !== upload.effectiveDecisionSetDigest
  )
    return null
  const map = new Map(
    effective.effective.map((decision) => [decision.decisionType, decision])
  )
  const schemaVersion: 2 | 3 = effective.effective.every(
    (decision) =>
      decision.normalizedEvidence !== null && validateUploadDecision(decision)
  )
    ? 3
    : 2
  const evidence = Object.fromEntries(
    UPLOAD_DECISION_TYPES.map((type) => {
      const decision = map.get(type)
      const value: UploadGovernanceDecisionEvidence | null = decision
        ? (Object.freeze({
            decisionId: decision.decisionId,
            decisionType: decision.decisionType,
            decisionSource: decision.decisionSource,
            result: decision.result,
            acceptedOrder: decision.acceptedOrder,
            sourceManifestDigest: decision.sourceManifestDigest,
            providerCode: decision.providerCode,
            providerEventDigest: decision.providerEventDigest,
            policyId: decision.policyId,
            policyVersion: decision.policyVersion,
            scanAttemptId: decision.scanAttemptId,
            scanLeaseId: decision.scanLeaseId,
            governanceEpoch: decision.governanceEpoch,
            ...(schemaVersion === 3
              ? { normalizedEvidenceDigest: decision.normalizedEvidenceDigest }
              : {}),
          }) as UploadGovernanceDecisionEvidence)
        : null
      return [type, value]
    })
  ) as Record<UploadDecisionType, UploadGovernanceDecisionEvidence | null>
  const facts = Object.freeze({
    schemaVersion,
    governanceEpoch: upload.governanceEpoch,
    acceptedOrderWatermark: upload.acceptedOrderWatermark,
    effectiveDecisionCount: upload.effectiveDecisionCount,
    effectiveDecisionSetDigest: upload.effectiveDecisionSetDigest,
    effectiveDecisions: Object.freeze(evidence),
    sourceManifestDigest: upload.sourceManifest.manifestDigest,
    sealedAt: new Date(sealedAt.getTime()),
  })
  return Object.freeze({ ...facts, sealDigest: digestGovernanceSeal(facts) })
}

export function governanceSealMatchesCurrent(
  upload: UploadRecord,
  decisions: readonly UploadDecision[]
): boolean {
  if (upload.governanceSealStatus !== "CURRENT" || !upload.governanceSeal)
    return false
  const expected = createUploadGovernanceSeal(
    upload,
    decisions,
    upload.governanceSeal.sealedAt
  )
  return (
    expected !== null &&
    expected.sealDigest === upload.governanceSeal.sealDigest
  )
}
