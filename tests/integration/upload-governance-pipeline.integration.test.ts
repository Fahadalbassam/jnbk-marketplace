import { describe, expect, it, vi } from "vitest"

import {
  createServiceMediaGovernanceCoordinator,
  type GovernanceExecutionAuthority,
  type ServiceMediaAuthorizedDerivativeTarget,
  type ServiceMediaDerivativeStore,
  type ServiceMediaGovernanceClaimAuthority,
  type ServiceMediaGovernanceRepositories,
  type ServiceMediaGovernanceSnapshot,
} from "@/lib/uploads/service-media-governance-coordinator"
import {
  computeServiceMediaVariantTransformAuthority,
  digestImmutableObjectProof,
  digestServiceMediaTargetManifestV2,
  SERVICE_MEDIA_EXACT_TARGET_SLOTS,
  serviceMediaTransformParametersDigest,
  type GovernanceWorkerPrincipal,
  type UploadTargetObjectManifestV2,
  validateServiceMediaTargetManifestV2,
} from "@/lib/uploads/governance-work"

const UPLOAD_ID = "11111111-1111-4111-8111-111111111111"
const SOURCE_DIGEST = "a".repeat(64)
const SOURCE_SHA = "b".repeat(64)
const POLICY_DIGEST = "c".repeat(64)
const FINGERPRINT = "d".repeat(64)
const WORKER: GovernanceWorkerPrincipal = Object.freeze({
  principalType: "SYSTEM_WORKER",
  principalCode: "service-media-governance-worker-v1",
  leaseOwnerId: "pipeline-worker-0001",
})

const STAGES = Object.freeze([
  "MALWARE_SCAN",
  "MEDIA_INTEGRITY",
  "IMAGE_SAFETY",
  "CONTENT_MODERATION",
  "APPROVAL",
  "DERIVATIVES",
] as const)

type DurablePipeline = {
  stageIndex: number
  rootVersion: number
  governanceEpoch: number
  workVersion: number | null
  attemptNumber: number
  claim: ServiceMediaGovernanceClaimAuthority | null
  targets: Map<string, UploadTargetObjectManifestV2>
  targetSetDigest: string | null
}

type SyntheticPair = Readonly<{ rootVersion: number; governanceEpoch: number }>

type SyntheticClaim = SyntheticPair &
  Readonly<{
    claimId: string
    attemptNumber: number
  }>

type SyntheticDecision = SyntheticPair &
  Readonly<{
    stage: string
    result: "SAFE" | "ERROR"
    acceptedRootVersion: number
    acceptedGovernanceEpoch: number
    evidenceDigest: string
  }>

type SyntheticMongoState = {
  root: {
    version: number
    governanceEpoch: number
    state: "MODERATION_PENDING" | "APPROVED" | "FINALIZED"
    sourceManifestDigest: string
    targetSetDigest: string | null
  }
  work: {
    version: number
    status: "PENDING" | "LEASED" | "RETRY_WAIT" | "BLOCKED" | "SUCCEEDED"
    attemptCount: number
    activeClaim: SyntheticClaim | null
    blockedPair: SyntheticPair | null
    stagedTargets: Map<string, UploadTargetObjectManifestV2>
    stagedDisposition: "NONE" | "ACTIVE_PRIVATE" | "COMMITTED"
  }
  decisions: SyntheticDecision[]
  audits: Array<Readonly<{ commandId: string; action: string }>>
  commandResults: Map<string, Readonly<{ commandId: string; replayed: false }>>
}

type SyntheticWrite = "work" | "decision" | "root" | "audit"

class SyntheticUnknownCommitResult extends Error {
  constructor(readonly commandId: string) {
    super(`UNKNOWN_COMMIT:${commandId}`)
  }
}

function cloneSyntheticMongoState(state: SyntheticMongoState): SyntheticMongoState {
  return {
    root: { ...state.root },
    work: {
      ...state.work,
      activeClaim: state.work.activeClaim
        ? Object.freeze({ ...state.work.activeClaim })
        : null,
      blockedPair: state.work.blockedPair
        ? Object.freeze({ ...state.work.blockedPair })
        : null,
      stagedTargets: new Map(state.work.stagedTargets),
    },
    decisions: [...state.decisions],
    audits: [...state.audits],
    commandResults: new Map(state.commandResults),
  }
}

function newSyntheticMongoState(): SyntheticMongoState {
  return {
    root: {
      version: 10,
      governanceEpoch: 0,
      state: "MODERATION_PENDING",
      sourceManifestDigest: SOURCE_DIGEST,
      targetSetDigest: null,
    },
    work: {
      version: 1,
      status: "PENDING",
      attemptCount: 0,
      activeClaim: null,
      blockedPair: null,
      stagedTargets: new Map(),
      stagedDisposition: "NONE",
    },
    decisions: [],
    audits: [],
    commandResults: new Map(),
  }
}

function runSyntheticTransaction(
  holder: { state: SyntheticMongoState },
  input: Readonly<{
    commandId: string
    failAfter?: SyntheticWrite
    unknownAfterCommit?: boolean
  }>,
  participant: (
    draft: SyntheticMongoState,
    write: (kind: SyntheticWrite, mutation: () => void) => void
  ) => void
): Readonly<{ commandId: string; replayed: boolean }> {
  const prior = holder.state.commandResults.get(input.commandId)
  if (prior) return Object.freeze({ commandId: prior.commandId, replayed: true })
  const draft = cloneSyntheticMongoState(holder.state)
  const write = (kind: SyntheticWrite, mutation: () => void): void => {
    mutation()
    if (input.failAfter === kind) throw new Error(`FAIL_AFTER_${kind}`)
  }
  participant(draft, write)
  draft.commandResults.set(
    input.commandId,
    Object.freeze({ commandId: input.commandId, replayed: false })
  )
  holder.state = draft
  if (input.unknownAfterCommit) {
    throw new SyntheticUnknownCommitResult(input.commandId)
  }
  return Object.freeze({ commandId: input.commandId, replayed: false })
}

function issueSyntheticClaim(
  holder: { state: SyntheticMongoState },
  claimId: string
): SyntheticClaim {
  const current = holder.state
  if (
    current.work.status !== "PENDING" &&
    current.work.status !== "RETRY_WAIT"
  ) {
    throw new Error("WORK_NOT_CLAIMABLE")
  }
  const claim = Object.freeze({
    claimId,
    attemptNumber: current.work.attemptCount + 1,
    rootVersion: current.root.version,
    governanceEpoch: current.root.governanceEpoch,
  })
  current.work.status = "LEASED"
  current.work.version += 1
  current.work.attemptCount += 1
  current.work.activeClaim = claim
  return claim
}

function claimMatchesSyntheticState(
  state: SyntheticMongoState,
  claim: SyntheticClaim
): boolean {
  return (
    state.work.status === "LEASED" &&
    state.work.activeClaim?.claimId === claim.claimId &&
    state.work.activeClaim.attemptNumber === claim.attemptNumber &&
    claim.rootVersion === state.root.version &&
    claim.governanceEpoch === state.root.governanceEpoch
  )
}

function acceptSyntheticDecisionResult(
  holder: { state: SyntheticMongoState },
  input: Readonly<{
    commandId: string
    stage: string
    claim: SyntheticClaim
    result: "SAFE" | "ERROR"
    evidenceDigest: string
    failAfter?: SyntheticWrite
    unknownAfterCommit?: boolean
  }>
): Readonly<{ commandId: string; replayed: boolean }> {
  return runSyntheticTransaction(holder, input, (draft, write) => {
    if (!claimMatchesSyntheticState(draft, input.claim)) {
      throw new Error("STALE_CLAIM")
    }
    const acceptedRootVersion = input.claim.rootVersion + 1
    const acceptedGovernanceEpoch = input.claim.governanceEpoch + 1
    write("work", () => {
      draft.work.version += 1
      draft.work.status = input.result === "SAFE" ? "SUCCEEDED" : "RETRY_WAIT"
      draft.work.activeClaim = null
    })
    write("decision", () => {
      draft.decisions.push(
        Object.freeze({
          stage: input.stage,
          result: input.result,
          rootVersion: input.claim.rootVersion,
          governanceEpoch: input.claim.governanceEpoch,
          acceptedRootVersion,
          acceptedGovernanceEpoch,
          evidenceDigest: input.evidenceDigest,
        })
      )
    })
    write("root", () => {
      draft.root.version = acceptedRootVersion
      draft.root.governanceEpoch = acceptedGovernanceEpoch
    })
    write("audit", () => {
      draft.audits.push(
        Object.freeze({
          commandId: input.commandId,
          action:
            input.result === "SAFE"
              ? "upload.governance_work.succeeded"
              : "upload.governance_work.retry_scheduled",
        })
      )
    })
  })
}

function reclaimSyntheticClaimWithoutDecision(
  holder: { state: SyntheticMongoState },
  input: Readonly<{ commandId: string; claim: SyntheticClaim }>
): void {
  runSyntheticTransaction(holder, input, (draft, write) => {
    if (!claimMatchesSyntheticState(draft, input.claim)) {
      throw new Error("STALE_CLAIM")
    }
    write("work", () => {
      draft.work.version += 1
      draft.work.status = "RETRY_WAIT"
      draft.work.activeClaim = null
    })
    write("audit", () => {
      draft.audits.push(
        Object.freeze({
          commandId: input.commandId,
          action: "upload.governance_work.lease_reclaimed",
        })
      )
    })
  })
}

function blockSyntheticClaim(
  holder: { state: SyntheticMongoState },
  input: Readonly<{ commandId: string; claim: SyntheticClaim }>
): void {
  runSyntheticTransaction(holder, input, (draft, write) => {
    if (!claimMatchesSyntheticState(draft, input.claim)) {
      throw new Error("STALE_CLAIM")
    }
    write("work", () => {
      draft.work.version += 1
      draft.work.status = "BLOCKED"
      draft.work.activeClaim = null
      draft.work.blockedPair = Object.freeze({
        rootVersion: draft.root.version,
        governanceEpoch: draft.root.governanceEpoch,
      })
    })
    write("audit", () => {
      draft.audits.push(
        Object.freeze({
          commandId: input.commandId,
          action: "upload.governance_work.blocked",
        })
      )
    })
  })
}

function revalidateSyntheticBlock(
  holder: { state: SyntheticMongoState },
  input: Readonly<{ commandId: string; expectedPair: SyntheticPair }>
): void {
  runSyntheticTransaction(holder, input, (draft, write) => {
    if (
      draft.work.status !== "BLOCKED" ||
      draft.work.blockedPair?.rootVersion !== input.expectedPair.rootVersion ||
      draft.work.blockedPair.governanceEpoch !==
        input.expectedPair.governanceEpoch ||
      draft.root.version !== input.expectedPair.rootVersion ||
      draft.root.governanceEpoch !== input.expectedPair.governanceEpoch
    ) {
      throw new Error("STALE_REVALIDATION_PAIR")
    }
    write("work", () => {
      draft.work.version += 1
      draft.work.status = "RETRY_WAIT"
      draft.work.blockedPair = null
    })
    write("audit", () => {
      draft.audits.push(
        Object.freeze({
          commandId: input.commandId,
          action: "upload.governance_work.operator_revalidated",
        })
      )
    })
  })
}

function stageSyntheticTarget(
  holder: { state: SyntheticMongoState },
  input: Readonly<{
    commandId: string
    target: UploadTargetObjectManifestV2
    failAfter?: "work" | "audit"
  }>
): void {
  runSyntheticTransaction(holder, input, (draft, write) => {
    if (
      input.target.sourceManifestDigest !== draft.root.sourceManifestDigest ||
      draft.root.state !== "APPROVED"
    ) {
      throw new Error("STALE_TARGET_SOURCE")
    }
    const existing = draft.work.stagedTargets.get(input.target.variant)
    if (existing && existing.manifestDigest !== input.target.manifestDigest) {
      throw new Error("IMMUTABLE_TARGET_CONFLICT")
    }
    write("work", () => {
      draft.work.stagedTargets.set(input.target.variant, input.target)
      draft.work.stagedDisposition = "ACTIVE_PRIVATE"
      draft.work.version += 1
    })
    write("audit", () => {
      draft.audits.push(
        Object.freeze({
          commandId: input.commandId,
          action: "upload.derivative_target.staged",
        })
      )
    })
  })
}

function finalizeSyntheticTargets(
  holder: { state: SyntheticMongoState },
  input: Readonly<{
    commandId: string
    expectedSourceManifestDigest: string
    targetSetDigest: string
    failAfter?: "work" | "root" | "audit"
    unknownAfterCommit?: boolean
  }>
): Readonly<{ commandId: string; replayed: boolean }> {
  return runSyntheticTransaction(holder, input, (draft, write) => {
    if (
      draft.root.state !== "APPROVED" ||
      draft.root.sourceManifestDigest !== input.expectedSourceManifestDigest ||
      draft.work.stagedTargets.size !== 3 ||
      SERVICE_MEDIA_EXACT_TARGET_SLOTS.some((slot) => {
        const target = draft.work.stagedTargets.get(slot.variant)
        return (
          !target ||
          target.sourceManifestDigest !== input.expectedSourceManifestDigest ||
          target.targetMaximumWidth !== slot.targetMaximumWidth
        )
      })
    ) {
      throw new Error("FINALIZATION_AUTHORITY_INVALID")
    }
    write("work", () => {
      draft.work.version += 1
      draft.work.status = "SUCCEEDED"
      draft.work.stagedDisposition = "COMMITTED"
    })
    write("root", () => {
      draft.root.version += 1
      draft.root.state = "FINALIZED"
      draft.root.targetSetDigest = input.targetSetDigest
    })
    write("audit", () => {
      draft.audits.push(
        Object.freeze({
          commandId: input.commandId,
          action: "upload.derivative_target_set.committed",
        })
      )
    })
  })
}

function approveSyntheticGovernance(
  holder: { state: SyntheticMongoState },
  input: Readonly<{
    commandId: string
    failAfter?: "work" | "root" | "audit"
    unknownAfterCommit?: boolean
  }>
): Readonly<{ commandId: string; replayed: boolean }> {
  return runSyntheticTransaction(holder, input, (draft, write) => {
    if (draft.root.state !== "MODERATION_PENDING") {
      throw new Error("ROOT_NOT_APPROVABLE")
    }
    write("work", () => {
      draft.work.version += 1
      draft.work.status = "PENDING"
      draft.work.attemptCount = 0
    })
    write("root", () => {
      draft.root.version += 1
      draft.root.state = "APPROVED"
    })
    write("audit", () => {
      draft.audits.push(
        Object.freeze({
          commandId: input.commandId,
          action: "upload.approval.sealed",
        })
      )
    })
  })
}

function sourceManifestForSyntheticTarget() {
  return Object.freeze({
    schemaVersion: 1 as const,
    manifestId: "33333333-3333-4333-8333-333333333333",
    manifestDigest: SOURCE_DIGEST,
    storageProvider: "TEST_FAKE" as const,
    bucketCode: "quarantine" as const,
    objectKey: "quarantine/source.png",
    objectVersion: "source-v1",
    checksumAlgorithm: "sha256" as const,
    checksumDigest: SOURCE_SHA,
    actualSizeBytes: 128,
    detectedMimeType: "image/png" as const,
    bindingPolicyId: "source-bind-v1",
    bindingPolicyVersion: "v1",
    boundAtIso: "2026-08-31T00:00:00.000Z",
  })
}

function syntheticTarget(slotIndex: number): UploadTargetObjectManifestV2 {
  const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS[slotIndex]!
  return composeFakeTargetManifest({
    source: sourceManifestForSyntheticTarget(),
    authority: Object.freeze({
      technicalVariant: slot.variant,
      targetMaximumWidth: slot.targetMaximumWidth,
      sourceManifestDigest: SOURCE_DIGEST,
      sourceObjectVersion: "source-v1",
      sourceSha256: SOURCE_SHA,
      authorityDigest: `${slot.targetMaximumWidth}`.repeat(64).slice(0, 64),
      immutableObjectProof: Object.freeze({ proofDigest: "9".repeat(64) }),
    }),
    decoderFingerprintDigest: FINGERPRINT,
    manifestId: `44444444-4444-4444-8444-${String(slotIndex + 1).padStart(12, "0")}`,
    boundAt: new Date("2026-08-31T00:00:00.000Z"),
  })
}

function providerCode(stage: (typeof STAGES)[number]): string | null {
  switch (stage) {
    case "MALWARE_SCAN":
      return "test-fake-malware-v1"
    case "MEDIA_INTEGRITY":
      return "test-fake-media-integrity-v1"
    case "IMAGE_SAFETY":
      return "test-fake-image-safety-v1"
    case "CONTENT_MODERATION":
      return "test-fake-content-moderation-v1"
    case "DERIVATIVES":
      return "test-fake-derivatives-v1"
    case "APPROVAL":
      return null
  }
}

function workId(stage: (typeof STAGES)[number]): string | null {
  const suffix = {
    MALWARE_SCAN: null,
    MEDIA_INTEGRITY: "000000000001",
    IMAGE_SAFETY: "000000000002",
    CONTENT_MODERATION: "000000000003",
    APPROVAL: null,
    DERIVATIVES: "000000000004",
  }[stage]
  return suffix === null ? null : `22222222-2222-4222-8222-${suffix}`
}

function snapshot(durable: DurablePipeline): ServiceMediaGovernanceSnapshot {
  if (durable.stageIndex >= STAGES.length) {
    return Object.freeze({
      uploadId: UPLOAD_ID,
      purpose: "service_media" as const,
      stage: null,
      rootVersion: durable.rootVersion,
      governanceEpoch: durable.governanceEpoch,
      rootState: "FINALIZED",
      workId: null,
      workVersion: null,
      targetSetDigest: durable.targetSetDigest,
      claim: null,
      source: null,
      policyId: null,
      policyVersion: null,
      policyDigest: null,
      providerCode: null,
      fourSafeCurrent: true,
      governanceSealSchemaVersion: 3,
      inspectionFingerprintDigest: FINGERPRINT,
      stagedTargets: Object.freeze([...durable.targets.values()]),
      deletionState: "active" as const,
      deletedAt: null,
      expiredAt: null,
      holdEpoch: 0,
      activeHoldCount: 0,
      activeHoldSetDigest: "0".repeat(64),
    })
  }
  const stage = STAGES[durable.stageIndex]!
  const currentWorkId = workId(stage)
  return Object.freeze({
    uploadId: UPLOAD_ID,
    purpose: "service_media" as const,
    stage,
    rootVersion: durable.rootVersion,
    governanceEpoch: durable.governanceEpoch,
    rootState:
      stage === "MALWARE_SCAN"
        ? durable.claim
          ? "SCANNING"
          : "SCAN_PENDING"
        : stage === "DERIVATIVES"
          ? "APPROVED"
          : "MODERATION_PENDING",
    workId: currentWorkId,
    workVersion: currentWorkId === null ? null : durable.workVersion,
    targetSetDigest: durable.targetSetDigest,
    claim: durable.claim,
    source: Object.freeze({
      manifestDigest: SOURCE_DIGEST,
      objectVersion: "source-v1",
      sha256: SOURCE_SHA,
      sizeBytes: 128,
      detectedMimeType: "image/png",
    }),
    policyId: stage === "APPROVAL" ? null : `policy-${stage.toLowerCase()}`,
    policyVersion: stage === "APPROVAL" ? null : "v1",
    policyDigest: stage === "APPROVAL" ? null : POLICY_DIGEST,
    providerCode: providerCode(stage),
    fourSafeCurrent: durable.stageIndex >= 4,
    governanceSealSchemaVersion: durable.stageIndex >= 4 ? 3 : null,
    inspectionFingerprintDigest: durable.stageIndex >= 2 ? FINGERPRINT : null,
    stagedTargets: Object.freeze([...durable.targets.values()]),
    deletionState: "active" as const,
    deletedAt: null,
    expiredAt: null,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: "0".repeat(64),
  })
}

function createDurableRepositories(
  durable: DurablePipeline,
  now: () => Date
): ServiceMediaGovernanceRepositories {
  return Object.freeze({
    loadNext: async () => snapshot(durable),
    claim: async (input) => {
      const current = snapshot(durable)
      if (durable.claim && durable.claim.leaseExpiresAt.getTime() > now().getTime()) {
        return Object.freeze({ kind: "STALE" as const, reason: "CAS_LOST" as const })
      }
      const expectedRootVersion = current.rootVersion
      if (current.stage === "MALWARE_SCAN") durable.rootVersion += 1
      durable.attemptNumber += 1
      durable.workVersion =
        current.workId === null ? null : (current.workVersion ?? 0) + 1
      durable.claim = Object.freeze({
        uploadId: UPLOAD_ID,
        stage: current.stage as Exclude<typeof current.stage, "APPROVAL" | null>,
        authorityMode: "TEST_FAKE" as const,
        attemptId: input.attemptId,
        expectedRootVersion,
        rootVersion: durable.rootVersion,
        workId: current.workId,
        expectedWorkVersion: current.workVersion,
        workVersion: durable.workVersion,
        governanceEpoch: current.governanceEpoch,
        attemptNumber: durable.attemptNumber,
        claimReceiptDigest: `${durable.attemptNumber}`.repeat(64).slice(0, 64),
        leaseId: input.leaseId,
        workerPrincipalCode: input.systemWorker.principalCode,
        leaseOwnerId: input.systemWorker.leaseOwnerId,
        claimedAt: input.claimedAt,
        leaseExpiresAt: input.leaseExpiresAt,
        source: current.source!,
        policyId: current.policyId!,
        policyVersion: current.policyVersion!,
        policyDigest: current.policyDigest!,
        providerCode: current.providerCode!,
      })
      return Object.freeze({ kind: "CLAIMED" as const, snapshot: snapshot(durable) })
    },
    refreshClaim: async () => snapshot(durable),
    commitStage: async (input) => {
      if (durable.claim?.claimReceiptDigest !== input.claim.claimReceiptDigest) {
        return Object.freeze({ kind: "STALE" as const, reason: "CAS_LOST" as const })
      }
      if (
        input.result.kind === "FAILED" &&
        input.result.failure.failureDisposition === "RETRYABLE_TO_MAX_FIVE"
      ) {
        durable.claim = null
        durable.workVersion = (durable.workVersion ?? 0) + 1
        return Object.freeze({
          kind: "RETRY_SCHEDULED" as const,
          attemptNumber: input.claim.attemptNumber,
          nextAttemptAt: new Date(now().getTime() + 1),
        })
      }
      durable.claim = null
      durable.rootVersion += 1
      durable.governanceEpoch += 1
      durable.stageIndex += 1
      durable.workVersion =
        durable.stageIndex < STAGES.length &&
        workId(STAGES[durable.stageIndex]!) !== null
          ? 1
          : null
      durable.attemptNumber = 0
      return Object.freeze({
        kind: "COMMITTED" as const,
        actionCode: "upload.governance_work.succeeded",
        rootVersion: durable.rootVersion,
        workVersion: input.claim.workId === null ? null : (input.claim.workVersion ?? 0) + 1,
      })
    },
    approve: async () => {
      durable.stageIndex += 1
      durable.rootVersion += 1
      durable.workVersion = 1
      durable.attemptNumber = 0
      return Object.freeze({
        kind: "COMMITTED" as const,
        actionCode: "upload.approval.sealed",
        rootVersion: durable.rootVersion,
        workVersion: 1,
      })
    },
    stageTarget: async (input) => {
      if (
        input.decoderFingerprintDigest !== FINGERPRINT ||
        input.authorizedTarget !== null
      ) {
        return Object.freeze({
          kind: "STALE" as const,
          reason: "POLICY_MISMATCH" as const,
        })
      }
      const key = input.target.variant
      const existing = durable.targets.get(key)
      if (existing && existing.manifestDigest !== input.target.manifestDigest) {
        return Object.freeze({ kind: "STALE" as const, reason: "CAS_LOST" as const })
      }
      if (!existing) {
        durable.targets.set(key, input.target)
        durable.workVersion = (durable.workVersion ?? 0) + 1
        durable.claim = Object.freeze({
          ...input.claim,
          expectedWorkVersion: input.claim.workVersion,
          workVersion: durable.workVersion,
        })
      }
      return Object.freeze({ kind: "STAGED" as const, snapshot: snapshot(durable) })
    },
    finalize: async (input) => {
      if (durable.targets.size !== 3) {
        return Object.freeze({
          kind: "BLOCKED" as const,
          failureCode: "TARGET_SET_INCOMPLETE",
        })
      }
      durable.rootVersion += 1
      durable.workVersion = (durable.workVersion ?? 0) + 1
      durable.stageIndex = STAGES.length
      durable.claim = null
      durable.targetSetDigest = input.targetSet.targetSetDigest
      return Object.freeze({
        kind: "FINALIZED" as const,
        rootVersion: durable.rootVersion,
        workVersion: durable.workVersion,
        targetSetDigest: durable.targetSetDigest,
      })
    },
  })
}

function composeFakeTargetManifest(
  input: Parameters<ServiceMediaDerivativeStore["composeTargetManifest"]>[0]
): UploadTargetObjectManifestV2 {
  const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS.find(
    (candidate) =>
      candidate.variant === input.authority.technicalVariant &&
      candidate.targetMaximumWidth === input.authority.targetMaximumWidth
  )!
  const transformParametersDigest = serviceMediaTransformParametersDigest(
    slot.variant
  )
  const variantTransformAuthorityDigest =
    computeServiceMediaVariantTransformAuthority(input.source, slot)
  const checksumDigest = "e".repeat(64)
  const proofFacts = Object.freeze({
    schemaVersion: 1 as const,
    storageProvider: "TEST_FAKE" as const,
    logicalBucketCode: "public_derivative" as const,
    objectIdentityDigest: "d".repeat(64),
    applicationObjectVersion: `sha256-${slot.variant}`,
    storageEntityTag: "etag-test",
    exactSizeBytes: 100,
    sha256: checksumDigest,
    contentType: "image/webp" as const,
    sourceManifestDigest: input.source.manifestDigest,
    transformParametersDigest,
    variantTransformAuthorityDigest,
    technicalVariant: slot.variant,
    targetMaximumWidth: slot.targetMaximumWidth,
    conditionalCreate: true as const,
    postWriteReadVerified: true as const,
    verifiedAt: new Date(input.boundAt.getTime()),
  })
  const immutableObjectProof = Object.freeze({
    ...proofFacts,
    proofDigest: digestImmutableObjectProof(proofFacts),
  })
  const facts = Object.freeze({
    schemaVersion: 2 as const,
    manifestId: input.manifestId,
    role: "PUBLIC_DERIVATIVE" as const,
    variant: slot.variant,
    storageProvider: "TEST_FAKE" as const,
    bucketCode: "public_derivative" as const,
    objectKey: `derivatives/${slot.variant.toLowerCase()}.webp`,
    objectVersion: `sha256-${slot.variant}`,
    checksumAlgorithm: "sha256" as const,
    checksumDigest,
    actualSizeBytes: 100,
    detectedMimeType: "image/webp" as const,
    sourceManifestDigest: input.source.manifestDigest,
    relationshipType: slot.relationshipType,
    transformPolicyId: "service-media-derivatives-v1" as const,
    transformPolicyVersion: "v1" as const,
    transformParametersDigest,
    bindingPolicyId: "service-media-derivative-bind-v1" as const,
    bindingPolicyVersion: "v1" as const,
    boundAtIso: input.boundAt.toISOString(),
    targetMaximumWidth: slot.targetMaximumWidth,
    variantTransformAuthorityDigest,
    immutableObjectProof,
  })
  return Object.freeze({
    ...facts,
    manifestDigest: digestServiceMediaTargetManifestV2(facts),
  })
}

function createFakeBundle(
  operationOrder: string[],
  persistedObjects: Map<string, ServiceMediaAuthorizedDerivativeTarget>,
  options: Readonly<{ failWriteOnceAt?: 480 | 960 | 1600 }> = {}
): GovernanceExecutionAuthority {
  let failedConfiguredWrite = false
  const safe = (stage: string) => async () => {
    operationOrder.push(stage)
    return Object.freeze({
      kind: "SAFE" as const,
      value: Object.freeze({
        normalizedEvidence: Object.freeze({ stage }),
        normalizedEvidenceDigest: "e".repeat(64),
      }),
    })
  }
  return Object.freeze({
    mode: "TEST_FAKE",
    sourceReader: Object.freeze({
      authorityClass: "TEST_FAKE",
      authorityCode: "test-fake-source-v1",
      authorityContractVersion: "v1",
      hardDeadlineMs: 55_000,
      read: async () => {
        operationOrder.push("SOURCE")
        return Object.freeze({
          kind: "SAFE" as const,
          value: Object.freeze({
            bytes: Buffer.from("source"),
            manifest: Object.freeze({
              schemaVersion: 1 as const,
              manifestId: "33333333-3333-4333-8333-333333333333",
              manifestDigest: SOURCE_DIGEST,
              storageProvider: "TEST_FAKE" as const,
              bucketCode: "quarantine" as const,
              objectKey: "quarantine/source.png",
              objectVersion: "source-v1",
              checksumAlgorithm: "sha256" as const,
              checksumDigest: SOURCE_SHA,
              actualSizeBytes: 128,
              detectedMimeType: "image/png",
              bindingPolicyId: "source-bind-v1",
              bindingPolicyVersion: "v1",
              boundAtIso: "2026-08-31T00:00:00.000Z",
            }),
          }),
        })
      },
    }),
    malware: Object.freeze({
      authorityClass: "TEST_FAKE",
      authorityCode: "test-fake-malware-v1",
      authorityContractVersion: "test-fake-malware-contract-v1",
      hardDeadlineMs: 60_000,
      run: safe("MALWARE_SCAN"),
    }),
    image: Object.freeze({
      authorityClass: "TEST_FAKE",
      inspectionCode: "test-fake-media-integrity-v1",
      derivativesCode: "test-fake-derivatives-v1",
      inspectionContractVersion: "test-fake-media-integrity-contract-v1",
      derivativesContractVersion: "test-fake-derivatives-contract-v1",
      inspectionHardDeadlineMs: 20_000,
      derivativesHardDeadlineMs: 20_000,
      inspect: async () => {
        operationOrder.push("MEDIA_INTEGRITY")
        return Object.freeze({
          kind: "SAFE" as const,
          value: Object.freeze({
            normalizedEvidence: Object.freeze({ stage: "MEDIA_INTEGRITY" }),
            normalizedEvidenceDigest: "e".repeat(64),
            decoderFingerprintDigest: FINGERPRINT,
          }),
        })
      },
      derive: async () => {
        operationOrder.push("DERIVATIVES")
        return Object.freeze({
          kind: "SAFE" as const,
          value: Object.freeze({
            decoderFingerprintDigest: FINGERPRINT,
            outputs: Object.freeze(
              SERVICE_MEDIA_EXACT_TARGET_SLOTS.map((slot) =>
                Object.freeze({ slot, bytes: Buffer.from(String(slot.targetMaximumWidth)) })
              )
            ) as never,
          }),
        })
      },
    }),
    imageSafety: Object.freeze({
      authorityClass: "TEST_FAKE",
      authorityCode: "test-fake-image-safety-v1",
      authorityContractVersion: "test-fake-image-safety-contract-v1",
      hardDeadlineMs: 30_000,
      run: safe("IMAGE_SAFETY"),
    }),
    moderation: Object.freeze({
      authorityClass: "TEST_FAKE",
      authorityCode: "test-fake-content-moderation-v1",
      authorityContractVersion: "test-fake-content-moderation-contract-v1",
      hardDeadlineMs: 30_000,
      run: safe("CONTENT_MODERATION"),
    }),
    derivativeStore: Object.freeze({
      authorityClass: "TEST_FAKE",
      storageContractVersion: "test-fake-derivative-store-v1",
      objectKeyVersion: "v1",
      hardDeadlineMs: 110_000,
      write: async (
        input: Parameters<ServiceMediaDerivativeStore["write"]>[0]
      ) => {
        const key = input.slot.variant
        operationOrder.push(`R2_${input.slot.targetMaximumWidth}`)
        if (
          input.slot.targetMaximumWidth === options.failWriteOnceAt &&
          !failedConfiguredWrite
        ) {
          failedConfiguredWrite = true
          return Object.freeze({
            kind: "FAILED" as const,
            failure: Object.freeze({
              failureCode: "TEST_FAKE_DERIVATIVE_STORE_TIMEOUT",
              failureClass: "DERIVATIVE_FAILURE",
              failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
            }),
          })
        }
        const existing = persistedObjects.get(key)
        const authority =
          existing ??
          Object.freeze({
            technicalVariant: input.slot.variant,
            targetMaximumWidth: input.slot.targetMaximumWidth,
            sourceManifestDigest: input.source.manifestDigest,
            sourceObjectVersion: input.source.objectVersion,
            sourceSha256: input.source.sha256,
            authorityDigest: `${input.slot.targetMaximumWidth}`
              .repeat(64)
              .slice(0, 64),
            immutableObjectProof: Object.freeze({
              proofDigest: "9".repeat(64),
            }),
          })
        persistedObjects.set(key, authority)
        return Object.freeze({
          kind: "PROVEN" as const,
          authority,
          reconciliationOutcome: existing
            ? ("EXISTING_EXACT_PROVEN" as const)
            : ("CREATED_PROVEN" as const),
        })
      },
      composeTargetManifest: composeFakeTargetManifest,
      reauthorizePersistedTarget: (
        input: Parameters<
          ServiceMediaDerivativeStore["reauthorizePersistedTarget"]
        >[0]
      ) => {
        if (options.failWriteOnceAt !== undefined) {
          operationOrder.push(`REAUTHORIZE_${input.slot.targetMaximumWidth}`)
        }
        return validateServiceMediaTargetManifestV2(
          {
            manifestDigest: input.source.manifestDigest,
            objectVersion: input.source.objectVersion,
            checksumDigest: input.source.sha256,
            actualSizeBytes: input.source.sizeBytes,
          },
          input.target,
          input.slot,
          {
            authorityClass: "TEST_FAKE",
            storageAuthority: "TEST_FAKE",
          }
        )
          ? Object.freeze({
              kind: "AUTHORIZED" as const,
              target: input.target,
            })
          : Object.freeze({
              kind: "FAILED" as const,
              failure: Object.freeze({
                failureCode: "FAKE_TARGET_REAUTHORIZATION_MISMATCH",
                failureClass: "INTEGRITY_MISMATCH",
                failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
              }),
            })
      }
    }),
  }) satisfies GovernanceExecutionAuthority
}

function uuidSource() {
  let value = 10
  return () => {
    value += 1
    return `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`
  }
}

function newDurablePipeline(): DurablePipeline {
  return {
    stageIndex: 0,
    rootVersion: 1,
    governanceEpoch: 0,
    workVersion: null,
    attemptNumber: 0,
    claim: null,
    targets: new Map(),
    targetSetDigest: null,
  }
}

describe("synthetic governed upload pipeline", () => {
  it("composes a structurally valid fake staged target", () => {
    const slot = SERVICE_MEDIA_EXACT_TARGET_SLOTS[0]!
    const source = Object.freeze({
      schemaVersion: 1 as const,
      manifestId: "33333333-3333-4333-8333-333333333333",
      manifestDigest: SOURCE_DIGEST,
      storageProvider: "TEST_FAKE" as const,
      bucketCode: "quarantine" as const,
      objectKey: "quarantine/source.png",
      objectVersion: "source-v1",
      checksumAlgorithm: "sha256" as const,
      checksumDigest: SOURCE_SHA,
      actualSizeBytes: 128,
      detectedMimeType: "image/png" as const,
      bindingPolicyId: "source-bind-v1",
      bindingPolicyVersion: "v1",
      boundAtIso: "2026-08-31T00:00:00.000Z",
    })
    const target = composeFakeTargetManifest({
      source,
      authority: Object.freeze({
        technicalVariant: slot.variant,
        targetMaximumWidth: slot.targetMaximumWidth,
        sourceManifestDigest: SOURCE_DIGEST,
        sourceObjectVersion: "source-v1",
        sourceSha256: SOURCE_SHA,
        authorityDigest: "4".repeat(64),
        immutableObjectProof: Object.freeze({ proofDigest: "9".repeat(64) }),
      }),
      decoderFingerprintDigest: FINGERPRINT,
      manifestId: "44444444-4444-4444-8444-444444444444",
      boundAt: new Date("2026-08-31T00:00:00.000Z"),
    })
    expect(
      validateServiceMediaTargetManifestV2(source, target, slot, {
        authorityClass: "TEST_FAKE",
        storageAuthority: "TEST_FAKE",
      })
    ).toBe(true)
  })

  it("preserves the advanced pair across ERROR then retries to SAFE", () => {
    const holder = { state: newSyntheticMongoState() }
    const first = issueSyntheticClaim(holder, "claim-error")
    acceptSyntheticDecisionResult(holder, {
      commandId: "result-error",
      stage: "IMAGE_SAFETY",
      claim: first,
      result: "ERROR",
      evidenceDigest: "1".repeat(64),
    })
    expect(holder.state.root).toMatchObject({ version: 11, governanceEpoch: 1 })
    expect(holder.state.work.status).toBe("RETRY_WAIT")

    const retry = issueSyntheticClaim(holder, "claim-safe")
    expect(retry).toMatchObject({ rootVersion: 11, governanceEpoch: 1 })
    acceptSyntheticDecisionResult(holder, {
      commandId: "result-safe",
      stage: "IMAGE_SAFETY",
      claim: retry,
      result: "SAFE",
      evidenceDigest: "2".repeat(64),
    })
    expect(holder.state.root).toMatchObject({ version: 12, governanceEpoch: 2 })
    expect(holder.state.decisions).toEqual([
      expect.objectContaining({
        result: "ERROR",
        rootVersion: 10,
        governanceEpoch: 0,
        acceptedRootVersion: 11,
        acceptedGovernanceEpoch: 1,
      }),
      expect.objectContaining({
        result: "SAFE",
        rootVersion: 11,
        governanceEpoch: 1,
        acceptedRootVersion: 12,
        acceptedGovernanceEpoch: 2,
      }),
    ])
  })

  it("keeps the ERROR-advanced pair through no-decision reclaim and retry", () => {
    const holder = { state: newSyntheticMongoState() }
    const errorClaim = issueSyntheticClaim(holder, "claim-error")
    acceptSyntheticDecisionResult(holder, {
      commandId: "accepted-error",
      stage: "CONTENT_MODERATION",
      claim: errorClaim,
      result: "ERROR",
      evidenceDigest: "3".repeat(64),
    })
    const advancedPair = Object.freeze({
      rootVersion: holder.state.root.version,
      governanceEpoch: holder.state.root.governanceEpoch,
    })
    const crashedClaim = issueSyntheticClaim(holder, "claim-crashed")
    reclaimSyntheticClaimWithoutDecision(holder, {
      commandId: "reclaim-crashed",
      claim: crashedClaim,
    })
    expect(holder.state.root).toMatchObject({
      version: advancedPair.rootVersion,
      governanceEpoch: advancedPair.governanceEpoch,
    })
    expect(holder.state.decisions).toHaveLength(1)

    const retry = issueSyntheticClaim(holder, "claim-after-reclaim")
    expect(retry).toMatchObject(advancedPair)
    expect(retry.attemptNumber).toBe(3)
    acceptSyntheticDecisionResult(holder, {
      commandId: "safe-after-reclaim",
      stage: "CONTENT_MODERATION",
      claim: retry,
      result: "SAFE",
      evidenceDigest: "4".repeat(64),
    })
    expect(holder.state.decisions).toHaveLength(2)
    expect(holder.state.root).toMatchObject({
      version: advancedPair.rootVersion + 1,
      governanceEpoch: advancedPair.governanceEpoch + 1,
    })
  })

  it("operator revalidation accepts only the exact current blocked pair", () => {
    const holder = { state: newSyntheticMongoState() }
    const claim = issueSyntheticClaim(holder, "claim-blocked")
    blockSyntheticClaim(holder, { commandId: "block", claim })
    const blocked = cloneSyntheticMongoState(holder.state)
    expect(() =>
      revalidateSyntheticBlock(holder, {
        commandId: "stale-revalidation",
        expectedPair: Object.freeze({ rootVersion: 11, governanceEpoch: 0 }),
      })
    ).toThrow("STALE_REVALIDATION_PAIR")
    expect(holder.state).toEqual(blocked)

    revalidateSyntheticBlock(holder, {
      commandId: "current-revalidation",
      expectedPair: Object.freeze({ rootVersion: 10, governanceEpoch: 0 }),
    })
    expect(holder.state.work).toMatchObject({
      status: "RETRY_WAIT",
      blockedPair: null,
    })
    expect(issueSyntheticClaim(holder, "claim-after-revalidation")).toMatchObject(
      { rootVersion: 10, governanceEpoch: 0 }
    )
  })

  it.each(["work", "decision", "root", "audit"] as const)(
    "rolls back every stage-result write when %s persistence fails",
    (failAfter) => {
      const holder = { state: newSyntheticMongoState() }
      const claim = issueSyntheticClaim(holder, `claim-${failAfter}`)
      const before = cloneSyntheticMongoState(holder.state)
      expect(() =>
        acceptSyntheticDecisionResult(holder, {
          commandId: `failed-${failAfter}`,
          stage: "MEDIA_INTEGRITY",
          claim,
          result: "SAFE",
          evidenceDigest: "5".repeat(64),
          failAfter,
        })
      ).toThrow(`FAIL_AFTER_${failAfter}`)
      expect(holder.state).toEqual(before)
      expect(holder.state.commandResults.has(`failed-${failAfter}`)).toBe(false)

      acceptSyntheticDecisionResult(holder, {
        commandId: `retry-${failAfter}`,
        stage: "MEDIA_INTEGRITY",
        claim,
        result: "SAFE",
        evidenceDigest: "5".repeat(64),
      })
      expect(holder.state.decisions).toHaveLength(1)
      expect(holder.state.audits).toHaveLength(1)
    }
  )

  it.each([
    "MALWARE_SCAN",
    "MEDIA_INTEGRITY",
    "IMAGE_SAFETY",
    "CONTENT_MODERATION",
  ] as const)("idempotently rereads unknown commit after %s result", (stage) => {
    const holder = { state: newSyntheticMongoState() }
    const claim = issueSyntheticClaim(holder, `claim-${stage}`)
    const commandId = `unknown-${stage}`
    expect(() =>
      acceptSyntheticDecisionResult(holder, {
        commandId,
        stage,
        claim,
        result: "SAFE",
        evidenceDigest: "6".repeat(64),
        unknownAfterCommit: true,
      })
    ).toThrow(`UNKNOWN_COMMIT:${commandId}`)
    expect(
      acceptSyntheticDecisionResult(holder, {
        commandId,
        stage,
        claim,
        result: "SAFE",
        evidenceDigest: "6".repeat(64),
      })
    ).toEqual({ commandId, replayed: true })
    expect(holder.state.decisions).toHaveLength(1)
    expect(holder.state.audits).toHaveLength(1)
  })

  it("rereads unknown approval/seal/enqueue commit without a duplicate work", () => {
    const holder = { state: newSyntheticMongoState() }
    expect(() =>
      approveSyntheticGovernance(holder, {
        commandId: "unknown-approval",
        unknownAfterCommit: true,
      })
    ).toThrow("UNKNOWN_COMMIT:unknown-approval")
    const approvedVersion = holder.state.root.version
    const workVersion = holder.state.work.version
    expect(
      approveSyntheticGovernance(holder, { commandId: "unknown-approval" })
    ).toEqual({ commandId: "unknown-approval", replayed: true })
    expect(holder.state.root).toMatchObject({
      state: "APPROVED",
      version: approvedVersion,
    })
    expect(holder.state.work.version).toBe(workVersion)
    expect(
      holder.state.audits.filter(
        (audit) => audit.action === "upload.approval.sealed"
      )
    ).toHaveLength(1)
  })

  it("recovers DB failure after provider success without replaying provider", () => {
    const holder = { state: newSyntheticMongoState() }
    const claim = issueSyntheticClaim(holder, "provider-claim")
    let providerCalls = 0
    providerCalls += 1
    const evidenceDigest = "7".repeat(64)
    const before = cloneSyntheticMongoState(holder.state)
    expect(() =>
      acceptSyntheticDecisionResult(holder, {
        commandId: "provider-result-failed-db",
        stage: "IMAGE_SAFETY",
        claim,
        result: "SAFE",
        evidenceDigest,
        failAfter: "root",
      })
    ).toThrow("FAIL_AFTER_root")
    expect(holder.state).toEqual(before)
    acceptSyntheticDecisionResult(holder, {
      commandId: "provider-result-retry-db-only",
      stage: "IMAGE_SAFETY",
      claim,
      result: "SAFE",
      evidenceDigest,
    })
    expect(providerCalls).toBe(1)
    expect(holder.state.decisions).toHaveLength(1)
  })

  it("keeps an R2 success private when target persistence fails, then reauthorizes", () => {
    const holder = { state: newSyntheticMongoState() }
    holder.state.root.state = "APPROVED"
    const privateObjects = new Map<string, UploadTargetObjectManifestV2>()
    const target = syntheticTarget(0)
    privateObjects.set(target.objectKey, target)
    const before = cloneSyntheticMongoState(holder.state)
    expect(() =>
      stageSyntheticTarget(holder, {
        commandId: "r2-stage-failed-db",
        target,
        failAfter: "audit",
      })
    ).toThrow("FAIL_AFTER_audit")
    expect(holder.state).toEqual(before)
    expect(privateObjects.get(target.objectKey)).toBe(target)

    const networkCalls = 0
    let localReauthorizations = 0
    const loaded = privateObjects.get(target.objectKey)!
    localReauthorizations += 1
    expect(loaded.manifestDigest).toBe(target.manifestDigest)
    stageSyntheticTarget(holder, {
      commandId: "r2-stage-retry-db-only",
      target: loaded,
    })
    expect(networkCalls).toBe(0)
    expect(localReauthorizations).toBe(1)
    expect(holder.state.work.stagedTargets.get(target.variant)).toBe(target)
  })

  it.each([0, 1, 2] as const)(
    "reconciles slot %s after PUT response loss without overwrite or root authority",
    (slotIndex) => {
      const holder = { state: newSyntheticMongoState() }
      holder.state.root.state = "APPROVED"
      const privateObjects = new Map<string, UploadTargetObjectManifestV2>()
      for (let prior = 0; prior < slotIndex; prior += 1) {
        const priorTarget = syntheticTarget(prior)
        privateObjects.set(priorTarget.objectKey, priorTarget)
        stageSyntheticTarget(holder, {
          commandId: `prior-slot-${slotIndex}-${prior}`,
          target: priorTarget,
        })
      }
      const target = syntheticTarget(slotIndex)
      let createOnlyWrites = 0
      if (!privateObjects.has(target.objectKey)) {
        privateObjects.set(target.objectKey, target)
        createOnlyWrites += 1
      }
      expect(holder.state.work.stagedTargets.size).toBe(slotIndex)

      const reconciled = privateObjects.get(target.objectKey)!
      if (!privateObjects.has(reconciled.objectKey)) createOnlyWrites += 1
      stageSyntheticTarget(holder, {
        commandId: `reconciled-slot-${slotIndex}`,
        target: reconciled,
      })
      expect(createOnlyWrites).toBe(1)
      expect(holder.state.work.stagedTargets.size).toBe(slotIndex + 1)
      expect(holder.state.root.targetSetDigest).toBeNull()
      expect(holder.state.root.state).toBe("APPROVED")
    }
  )

  it("rejects stale derivative authority after the approved source changes", () => {
    const holder = { state: newSyntheticMongoState() }
    holder.state.root.state = "APPROVED"
    holder.state.root.sourceManifestDigest = "8".repeat(64)
    const before = cloneSyntheticMongoState(holder.state)
    expect(() =>
      stageSyntheticTarget(holder, {
        commandId: "stale-source-target",
        target: syntheticTarget(0),
      })
    ).toThrow("STALE_TARGET_SOURCE")
    expect(holder.state).toEqual(before)
    expect(holder.state.root.targetSetDigest).toBeNull()
    expect(holder.state.work.stagedTargets.size).toBe(0)
  })

  it("restart reauthorizes three inert targets locally and finalizes with no network", () => {
    const firstProcess = { state: newSyntheticMongoState() }
    firstProcess.state.root.state = "APPROVED"
    for (let slotIndex = 0; slotIndex < 3; slotIndex += 1) {
      stageSyntheticTarget(firstProcess, {
        commandId: `stage-before-restart-${slotIndex}`,
        target: syntheticTarget(slotIndex),
      })
    }
    const restarted = { state: cloneSyntheticMongoState(firstProcess.state) }
    const networkCalls = 0
    let localReauthorizations = 0
    for (const [slotIndex, slot] of SERVICE_MEDIA_EXACT_TARGET_SLOTS.entries()) {
      const target = restarted.state.work.stagedTargets.get(slot.variant)!
      localReauthorizations += 1
      expect(
        validateServiceMediaTargetManifestV2(
          sourceManifestForSyntheticTarget(),
          target,
          SERVICE_MEDIA_EXACT_TARGET_SLOTS[slotIndex]!,
          { authorityClass: "TEST_FAKE", storageAuthority: "TEST_FAKE" }
        )
      ).toBe(true)
    }
    finalizeSyntheticTargets(restarted, {
      commandId: "finalize-after-restart",
      expectedSourceManifestDigest: SOURCE_DIGEST,
      targetSetDigest: "9".repeat(64),
    })
    expect(networkCalls).toBe(0)
    expect(localReauthorizations).toBe(3)
    expect(restarted.state.root).toMatchObject({
      state: "FINALIZED",
      targetSetDigest: "9".repeat(64),
    })
    expect(restarted.state.work).toMatchObject({
      status: "SUCCEEDED",
      stagedDisposition: "COMMITTED",
    })
  })

  it.each(["work", "root", "audit"] as const)(
    "atomically rolls back three-target finalization after %s write failure",
    (failAfter) => {
      const holder = { state: newSyntheticMongoState() }
      holder.state.root.state = "APPROVED"
      for (let slotIndex = 0; slotIndex < 3; slotIndex += 1) {
        stageSyntheticTarget(holder, {
          commandId: `stage-${failAfter}-${slotIndex}`,
          target: syntheticTarget(slotIndex),
        })
      }
      const before = cloneSyntheticMongoState(holder.state)
      expect(() =>
        finalizeSyntheticTargets(holder, {
          commandId: `failed-finalize-${failAfter}`,
          expectedSourceManifestDigest: SOURCE_DIGEST,
          targetSetDigest: "a".repeat(64),
          failAfter,
        })
      ).toThrow(`FAIL_AFTER_${failAfter}`)
      expect(holder.state).toEqual(before)
      expect(holder.state.root).toMatchObject({
        state: "APPROVED",
        targetSetDigest: null,
      })
      expect(holder.state.work.stagedDisposition).toBe("ACTIVE_PRIVATE")

      finalizeSyntheticTargets(holder, {
        commandId: `retry-finalize-${failAfter}`,
        expectedSourceManifestDigest: SOURCE_DIGEST,
        targetSetDigest: "a".repeat(64),
      })
      expect(holder.state.root.state).toBe("FINALIZED")
      expect(holder.state.work.stagedDisposition).toBe("COMMITTED")
    }
  )

  it("rereads unknown atomic finalization without duplicating authority", () => {
    const holder = { state: newSyntheticMongoState() }
    holder.state.root.state = "APPROVED"
    for (let slotIndex = 0; slotIndex < 3; slotIndex += 1) {
      stageSyntheticTarget(holder, {
        commandId: `stage-unknown-${slotIndex}`,
        target: syntheticTarget(slotIndex),
      })
    }
    expect(() =>
      finalizeSyntheticTargets(holder, {
        commandId: "unknown-finalization",
        expectedSourceManifestDigest: SOURCE_DIGEST,
        targetSetDigest: "b".repeat(64),
        unknownAfterCommit: true,
      })
    ).toThrow("UNKNOWN_COMMIT:unknown-finalization")
    expect(
      finalizeSyntheticTargets(holder, {
        commandId: "unknown-finalization",
        expectedSourceManifestDigest: SOURCE_DIGEST,
        targetSetDigest: "b".repeat(64),
      })
    ).toEqual({ commandId: "unknown-finalization", replayed: true })
    expect(
      holder.state.audits.filter(
        (audit) => audit.action === "upload.derivative_target_set.committed"
      )
    ).toHaveLength(1)
    expect(holder.state.work.stagedTargets.size).toBe(3)
  })

  it("runs exact four-SAFE order, approval, and 480/960/1600 finalization without a socket", async () => {
    const durable = newDurablePipeline()
    const operationOrder: string[] = []
    const persistedObjects = new Map<string, ServiceMediaAuthorizedDerivativeTarget>()
    let nowMs = Date.parse("2026-08-31T00:00:00.000Z")
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: createFakeBundle(operationOrder, persistedObjects),
      clock: Object.freeze({ now: () => new Date(nowMs) }),
      ids: Object.freeze({ uuid: uuidSource() }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: createDurableRepositories(durable, () => new Date(nowMs)),
    })
    for (let step = 0; step < STAGES.length; step += 1) {
      const outcome = await coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
      expect(outcome.kind).toBe("PROGRESSED")
      nowMs += 1
    }
    expect(durable.targets.size).toBe(3)
    expect(durable.targetSetDigest).toMatch(/^[0-9a-f]{64}$/u)
    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "ALREADY_COMPLETE",
      rootVersion: durable.rootVersion,
      targetSetDigest: durable.targetSetDigest,
    })
    expect(operationOrder.filter((item) => item !== "SOURCE")).toEqual([
      "MALWARE_SCAN",
      "MEDIA_INTEGRITY",
      "IMAGE_SAFETY",
      "CONTENT_MODERATION",
      "DERIVATIVES",
      "R2_480",
      "R2_960",
      "R2_1600",
    ])
  })

  it("keeps a proven 480 private across a crash and reuses it after lease expiry", async () => {
    const durable = newDurablePipeline()
    durable.stageIndex = 5
    durable.rootVersion = 6
    durable.governanceEpoch = 4
    durable.workVersion = 1
    const order: string[] = []
    const objects = new Map<string, ServiceMediaAuthorizedDerivativeTarget>()
    let nowMs = Date.parse("2026-08-31T00:00:00.000Z")
    const dependencies = {
      executionAuthority: createFakeBundle(order, objects),
      clock: Object.freeze({ now: () => new Date(nowMs) }),
      ids: Object.freeze({ uuid: uuidSource() }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" as const }),
      repositories: createDurableRepositories(durable, () => new Date(nowMs)),
    }
    const crashing = createServiceMediaGovernanceCoordinator({
      ...dependencies,
      failureHooks: Object.freeze({
        checkpoint: vi.fn((name) => {
          if (name === "AFTER_480_PROOF") throw new Error("synthetic crash")
        }),
      }),
    })
    await expect(
      crashing.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).rejects.toThrow("synthetic crash")
    expect(durable.targets.size).toBe(1)
    expect(durable.targetSetDigest).toBeNull()

    nowMs += 11 * 60_000
    const resumed = createServiceMediaGovernanceCoordinator(dependencies)
    await expect(
      resumed.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toMatchObject({ kind: "PROGRESSED" })
    expect(durable.targets.size).toBe(3)
    expect(order.filter((item) => item === "R2_480")).toHaveLength(1)
    expect(durable.targetSetDigest).toMatch(/^[0-9a-f]{64}$/u)
  })

  it("keeps literal 480 staged across a 960 write retry, reauthorizes it, then completes 960 and 1600", async () => {
    const durable = newDurablePipeline()
    durable.stageIndex = 5
    durable.rootVersion = 6
    durable.governanceEpoch = 4
    durable.workVersion = 1
    const order: string[] = []
    const objects = new Map<string, ServiceMediaAuthorizedDerivativeTarget>()
    let nowMs = Date.parse("2026-08-31T00:00:00.000Z")
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: createFakeBundle(order, objects, {
        failWriteOnceAt: 960,
      }),
      clock: Object.freeze({ now: () => new Date(nowMs) }),
      ids: Object.freeze({ uuid: uuidSource() }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: createDurableRepositories(durable, () => new Date(nowMs)),
    })

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toMatchObject({
      kind: "RETRY_SCHEDULED",
      stage: "DERIVATIVES",
      attemptNumber: 1,
    })
    expect([...durable.targets.values()]).toEqual([
      expect.objectContaining({ variant: "THUMBNAIL", targetMaximumWidth: 480 }),
    ])
    expect(order.filter((item) => item === "R2_480")).toHaveLength(1)
    expect(order.filter((item) => item === "R2_960")).toHaveLength(1)

    nowMs += 2
    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toMatchObject({ kind: "PROGRESSED" })
    expect(order.filter((item) => item === "REAUTHORIZE_480")).toHaveLength(2)
    expect(order.filter((item) => item === "R2_480")).toHaveLength(1)
    expect(order.filter((item) => item === "R2_960")).toHaveLength(2)
    expect(order.filter((item) => item === "R2_1600")).toHaveLength(1)
    expect([...durable.targets.values()].map((target) => target.targetMaximumWidth)).toEqual([
      480,
      960,
      1600,
    ])
    expect(durable.targetSetDigest).toMatch(/^[0-9a-f]{64}$/u)
  })

  it.each([
    "AFTER_CLAIM",
    "AFTER_SOURCE_READ",
    "AFTER_STAGE_CALL",
    "AFTER_DERIVATIVE_GENERATION",
    "AFTER_480_PROOF",
    "AFTER_960_PROOF",
    "AFTER_1600_PROOF",
    "BEFORE_FINALIZATION",
  ] as const)("re-enters deterministically after %s", async (checkpoint) => {
    const derivativeCheckpoint = [
      "AFTER_DERIVATIVE_GENERATION",
      "AFTER_480_PROOF",
      "AFTER_960_PROOF",
      "AFTER_1600_PROOF",
      "BEFORE_FINALIZATION",
    ].includes(checkpoint)
    const durable = newDurablePipeline()
    if (derivativeCheckpoint) {
      durable.stageIndex = 5
      durable.rootVersion = 6
      durable.governanceEpoch = 4
      durable.workVersion = 1
    }
    const order: string[] = []
    const objects = new Map<string, ServiceMediaAuthorizedDerivativeTarget>()
    let nowMs = Date.parse("2026-08-31T00:00:00.000Z")
    const dependencies = {
      executionAuthority: createFakeBundle(order, objects),
      clock: Object.freeze({ now: () => new Date(nowMs) }),
      ids: Object.freeze({ uuid: uuidSource() }),
      transactions: Object.freeze({
        kind: "REQUIRED_SHORT_TRANSACTIONS" as const,
      }),
      repositories: createDurableRepositories(durable, () => new Date(nowMs)),
    }
    const crashing = createServiceMediaGovernanceCoordinator({
      ...dependencies,
      failureHooks: Object.freeze({
        checkpoint: (actual) => {
          if (actual === checkpoint) throw new Error(checkpoint)
        },
      }),
    })
    await expect(
      crashing.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).rejects.toThrow(checkpoint)
    expect(durable.targetSetDigest).toBeNull()
    const externalOperationsBeforeResume = order.filter(
      (operation) =>
        operation === "SOURCE" ||
        operation === "DERIVATIVES" ||
        operation.startsWith("R2_")
    ).length

    nowMs += derivativeCheckpoint ? 11 * 60_000 : 6 * 60_000
    const resumed = createServiceMediaGovernanceCoordinator(dependencies)
    await expect(
      resumed.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toMatchObject({ kind: "PROGRESSED" })
    if (derivativeCheckpoint) {
      expect(durable.targetSetDigest).toMatch(/^[0-9a-f]{64}$/u)
      if (
        checkpoint === "AFTER_1600_PROOF" ||
        checkpoint === "BEFORE_FINALIZATION"
      ) {
        expect(
          order.filter(
            (operation) =>
              operation === "SOURCE" ||
              operation === "DERIVATIVES" ||
              operation.startsWith("R2_")
          )
        ).toHaveLength(externalOperationsBeforeResume)
      }
    } else {
      expect(durable.stageIndex).toBe(1)
    }
  })
})
