import { describe, expect, it, vi } from "vitest"

import {
  createServiceMediaGovernanceCoordinator,
  type GovernanceExecutionAuthority,
  type ServiceMediaGovernanceClaimAuthority,
  type ServiceMediaGovernanceCheckpoint,
  type ServiceMediaGovernanceRepositories,
  type ServiceMediaGovernanceSnapshot,
  type ServiceMediaGovernanceStage,
  type ServiceMediaStageFailure,
} from "@/lib/uploads/service-media-governance-coordinator"

const NOW = new Date("2026-08-31T12:00:00.000Z")
const UPLOAD_ID = "11111111-1111-4111-8111-111111111111"
const WORK_ID = "22222222-2222-4222-8222-222222222222"
const ATTEMPT_ID = "33333333-3333-4333-8333-333333333333"
const LEASE_ID = "44444444-4444-4444-8444-444444444444"
const SOURCE_MANIFEST_ID = "55555555-5555-4555-8555-555555555555"
const SOURCE_MANIFEST_DIGEST = "a".repeat(64)
const SOURCE_SHA256 = "b".repeat(64)
const WORKER = Object.freeze({
  principalType: "SYSTEM_WORKER" as const,
  principalCode: "service-media-governance-worker-v1" as const,
  leaseOwnerId: "worker-0001",
})

type ExecutableStage = Exclude<ServiceMediaGovernanceStage, "APPROVAL">

const PROVIDER_BY_STAGE = Object.freeze({
  MALWARE_SCAN: "test-fake-malware-v1",
  MEDIA_INTEGRITY: "test-fake-media-integrity-v1",
  IMAGE_SAFETY: "test-fake-image-safety-v1",
  CONTENT_MODERATION: "test-fake-content-moderation-v1",
  DERIVATIVES: "test-fake-derivatives-v1",
} as const satisfies Readonly<Record<ExecutableStage, string>>)

function stageSnapshot(stage: ExecutableStage): ServiceMediaGovernanceSnapshot {
  const derivative = stage === "DERIVATIVES"
  const malware = stage === "MALWARE_SCAN"
  return Object.freeze({
    uploadId: UPLOAD_ID,
    purpose: "service_media" as const,
    stage,
    rootVersion: 7,
    governanceEpoch: 1,
    rootState: malware
      ? ("SCAN_PENDING" as const)
      : derivative
        ? ("APPROVED" as const)
        : ("MODERATION_PENDING" as const),
    workId: malware ? null : WORK_ID,
    workVersion: malware ? null : 1,
    targetSetDigest: null,
    claim: null,
    source: Object.freeze({
      manifestDigest: SOURCE_MANIFEST_DIGEST,
      objectVersion: "source-v1",
      sha256: SOURCE_SHA256,
      sizeBytes: 128,
      detectedMimeType: "image/png" as const,
    }),
    policyId: `service-media-${stage.toLowerCase().replaceAll("_", "-")}-v1`,
    policyVersion: "v1",
    policyDigest: "c".repeat(64),
    providerCode: PROVIDER_BY_STAGE[stage],
    fourSafeCurrent: derivative,
    governanceSealSchemaVersion: derivative ? (3 as const) : null,
    inspectionFingerprintDigest: derivative ? "f".repeat(64) : null,
    stagedTargets: Object.freeze([]),
    deletionState: "active" as const,
    deletedAt: null,
    expiredAt: null,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: "0".repeat(64),
  })
}

function claimedStageSnapshot(
  loaded: ServiceMediaGovernanceSnapshot
): ServiceMediaGovernanceSnapshot {
  if (!loaded.stage || loaded.stage === "APPROVAL" || !loaded.source) {
    throw new TypeError("Executable snapshot required")
  }
  const malware = loaded.stage === "MALWARE_SCAN"
  const claim: ServiceMediaGovernanceClaimAuthority = Object.freeze({
    uploadId: loaded.uploadId,
    stage: loaded.stage,
    authorityMode: "TEST_FAKE",
    attemptId: ATTEMPT_ID,
    expectedRootVersion: loaded.rootVersion,
    rootVersion: malware ? loaded.rootVersion + 1 : loaded.rootVersion,
    workId: loaded.workId,
    expectedWorkVersion: malware ? null : loaded.workVersion,
    workVersion: malware ? null : loaded.workVersion! + 1,
    governanceEpoch: loaded.governanceEpoch,
    attemptNumber: 1,
    claimReceiptDigest: "d".repeat(64),
    leaseId: LEASE_ID,
    workerPrincipalCode: WORKER.principalCode,
    leaseOwnerId: WORKER.leaseOwnerId,
    claimedAt: new Date(NOW),
    leaseExpiresAt: new Date(NOW.getTime() + 5 * 60_000),
    source: loaded.source,
    policyId: loaded.policyId!,
    policyVersion: loaded.policyVersion!,
    policyDigest: loaded.policyDigest!,
    providerCode: loaded.providerCode!,
  })
  return Object.freeze({
    ...loaded,
    rootVersion: claim.rootVersion,
    rootState: malware ? ("SCANNING" as const) : loaded.rootState,
    workVersion: claim.workVersion,
    claim,
  })
}

function withClaimPatch(
  snapshot: ServiceMediaGovernanceSnapshot,
  patch: Partial<ServiceMediaGovernanceClaimAuthority>
): ServiceMediaGovernanceSnapshot {
  if (!snapshot.claim) throw new TypeError("Claimed snapshot required")
  return Object.freeze({
    ...snapshot,
    claim: Object.freeze({ ...snapshot.claim, ...patch }),
  })
}

function exactSourceManifest() {
  return Object.freeze({
    schemaVersion: 1 as const,
    manifestId: SOURCE_MANIFEST_ID,
    manifestDigest: SOURCE_MANIFEST_DIGEST,
    role: "SOURCE" as const,
    storageProvider: "TEST_FAKE" as const,
    bucketCode: "quarantine" as const,
    objectKey: "quarantine/source.png",
    objectVersion: "source-v1",
    checksumAlgorithm: "sha256" as const,
    checksumDigest: SOURCE_SHA256,
    actualSizeBytes: 128,
    detectedMimeType: "image/png",
    bindingPolicyId: "source-binding-v1",
    bindingPolicyVersion: "v1",
    boundAtIso: NOW.toISOString(),
  })
}

function injectedBundle(
  overrides: Partial<GovernanceExecutionAuthority> = {}
): GovernanceExecutionAuthority {
  const safe = async () =>
    Object.freeze({
      kind: "SAFE" as const,
      value: Object.freeze({
        normalizedEvidence: Object.freeze({ result: "SAFE" }),
        normalizedEvidenceDigest: "e".repeat(64),
      }),
    })
  return Object.freeze({
    mode: "TEST_FAKE" as const,
    sourceReader: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      authorityCode: "test-fake-source-v1",
      authorityContractVersion: "v1",
      hardDeadlineMs: 55_000,
      read: vi.fn(async () =>
        Object.freeze({
          kind: "SAFE" as const,
          value: Object.freeze({
            bytes: Buffer.from("source"),
            manifest: exactSourceManifest(),
          }),
        })),
    }),
    malware: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      authorityCode: PROVIDER_BY_STAGE.MALWARE_SCAN,
      authorityContractVersion: "test-fake-malware-contract-v1",
      hardDeadlineMs: 60_000,
      run: vi.fn(safe),
    }),
    image: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      inspectionCode: PROVIDER_BY_STAGE.MEDIA_INTEGRITY,
      derivativesCode: PROVIDER_BY_STAGE.DERIVATIVES,
      inspectionContractVersion: "test-fake-media-integrity-contract-v1",
      derivativesContractVersion: "test-fake-derivatives-contract-v1",
      inspectionHardDeadlineMs: 20_000,
      derivativesHardDeadlineMs: 20_000,
      inspect: vi.fn(async () =>
        Object.freeze({
          kind: "SAFE" as const,
          value: Object.freeze({
            normalizedEvidence: Object.freeze({ result: "SAFE" }),
            normalizedEvidenceDigest: "e".repeat(64),
            decoderFingerprintDigest: "f".repeat(64),
          }),
        })),
      derive: vi.fn(async () =>
        Object.freeze({
          kind: "FAILED" as const,
          failure: Object.freeze({
            failureCode: "TEST_FAKE_DERIVATIVE_GENERATION_FAILED",
            failureClass: "DERIVATIVE_FAILURE",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
          }),
        })),
    }),
    imageSafety: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      authorityCode: PROVIDER_BY_STAGE.IMAGE_SAFETY,
      authorityContractVersion: "test-fake-image-safety-contract-v1",
      hardDeadlineMs: 30_000,
      run: vi.fn(safe),
    }),
    moderation: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      authorityCode: PROVIDER_BY_STAGE.CONTENT_MODERATION,
      authorityContractVersion: "test-fake-content-moderation-contract-v1",
      hardDeadlineMs: 30_000,
      run: vi.fn(safe),
    }),
    derivativeStore: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      storageContractVersion: "test-fake-derivative-store-v1",
      objectKeyVersion: "v1",
      hardDeadlineMs: 110_000,
      write: vi.fn(async () =>
        Object.freeze({
          kind: "FAILED" as const,
          failure: Object.freeze({
            failureCode: "TEST_FAKE_DERIVATIVE_STORE_TIMEOUT",
            failureClass: "DERIVATIVE_FAILURE",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
          }),
        })),
      composeTargetManifest: () => {
        throw new Error("not used")
      },
      reauthorizePersistedTarget: () => {
        throw new Error("not used")
      },
    }),
    ...overrides,
  }) as GovernanceExecutionAuthority
}

function mappedCommitResult(
  failure: ServiceMediaStageFailure | null
): Awaited<ReturnType<ServiceMediaGovernanceRepositories["commitStage"]>> {
  if (!failure) {
    return Object.freeze({
      kind: "COMMITTED" as const,
      actionCode: "upload.governance_work.succeeded",
      rootVersion: 8,
      workVersion: 3,
    })
  }
  if (failure.failureDisposition === "RETRYABLE_TO_MAX_FIVE") {
    return Object.freeze({
      kind: "RETRY_SCHEDULED" as const,
      attemptNumber: 1,
      nextAttemptAt: new Date(NOW.getTime() + 60_000),
    })
  }
  if (failure.failureDisposition === "IMMEDIATE_DEPENDENCY_BLOCK") {
    return Object.freeze({ kind: "BLOCKED" as const, failureCode: failure.failureCode })
  }
  if (failure.failureDisposition === "TERMINAL_REJECT") {
    return Object.freeze({ kind: "POLICY_REJECTED" as const, rootVersion: 8 })
  }
  return Object.freeze({ kind: "SECURITY_FENCED" as const, rootVersion: 8 })
}

function injectedRepositories(
  stage: ExecutableStage,
  overrides: Partial<ServiceMediaGovernanceRepositories> = {}
): ServiceMediaGovernanceRepositories {
  const loaded = stageSnapshot(stage)
  const claimed = claimedStageSnapshot(loaded)
  const commitStage: ServiceMediaGovernanceRepositories["commitStage"] = vi.fn(
    async (input) => {
      const failure = input.result.kind === "SAFE" ? null : input.result.failure
      return mappedCommitResult(failure)
    }
  )
  return Object.freeze({
    loadNext: vi.fn(async () => loaded),
    claim: vi.fn(async () =>
      Object.freeze({ kind: "CLAIMED" as const, snapshot: claimed })
    ),
    refreshClaim: vi.fn(async () => claimed),
    commitStage,
    approve: vi.fn(),
    stageTarget: vi.fn(),
    finalize: vi.fn(),
    ...overrides,
  })
}

function coordinatorFor(
  bundle: GovernanceExecutionAuthority,
  repositories: ServiceMediaGovernanceRepositories,
  input: Readonly<{
    controller?: AbortController
    checkpoint?: (name: ServiceMediaGovernanceCheckpoint) => void | Promise<void>
    now?: () => Date
  }> = {}
) {
  const ids = [ATTEMPT_ID, LEASE_ID, SOURCE_MANIFEST_ID]
  return createServiceMediaGovernanceCoordinator({
    executionAuthority: bundle,
    clock: Object.freeze({
      now: input.now ?? (() => new Date(NOW)),
    }),
    ids: Object.freeze({ uuid: () => ids.shift() ?? SOURCE_MANIFEST_ID }),
    transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
    repositories,
    ...(input.checkpoint
      ? { failureHooks: Object.freeze({ checkpoint: input.checkpoint }) }
      : {}),
  })
}

function runStage(
  stage: ExecutableStage,
  bundle: GovernanceExecutionAuthority,
  repositories: ServiceMediaGovernanceRepositories,
  input: Readonly<{
    controller?: AbortController
    checkpoint?: (name: ServiceMediaGovernanceCheckpoint) => void | Promise<void>
    now?: () => Date
  }> = {}
) {
  const controller = input.controller ?? new AbortController()
  return coordinatorFor(bundle, repositories, input).runNext({
    uploadId: UPLOAD_ID,
    ...(stage === "MALWARE_SCAN" ? {} : { expectedWorkId: WORK_ID }),
    systemWorker: WORKER,
    signal: controller.signal,
  })
}

function unavailableProductionBundle(
  input: Readonly<{
    imageSafetyPresent?: boolean
    moderationPresent?: boolean
  }> = {}
): GovernanceExecutionAuthority {
  const unused = vi.fn(async () => {
    throw new Error("must not execute")
  })
  return Object.freeze({
    mode: "PRODUCTION" as const,
    sourceReader: Object.freeze({
      authorityClass: "PRODUCTION" as const,
      authorityCode: "service-media-private-source-v1",
      authorityContractVersion: "v1",
      hardDeadlineMs: 55_000,
      read: unused,
    }),
    malware: Object.freeze({
      authorityClass: "PRODUCTION" as const,
      authorityCode: "cloudmersive-virus-v1",
      authorityContractVersion: "cloudmersive-virus-scan-file-v1",
      hardDeadlineMs: 60_000,
      run: unused,
    }),
    image: Object.freeze({
      authorityClass: "PRODUCTION" as const,
      inspectionCode: "service-media-sharp-inspection-v1",
      derivativesCode: "service-media-sharp-derivatives-v1",
      inspectionContractVersion: "service-media-image-engine-contract-v1",
      derivativesContractVersion: "service-media-image-engine-contract-v1",
      inspectionHardDeadlineMs: 20_000,
      derivativesHardDeadlineMs: 20_000,
      inspect: unused,
      derive: unused,
    }),
    imageSafety: input.imageSafetyPresent
      ? Object.freeze({
          authorityClass: "PRODUCTION" as const,
          authorityCode: "configured-image-safety-v1",
          authorityContractVersion: "v1",
          hardDeadlineMs: 30_000,
          run: unused,
        })
      : null,
    moderation: input.moderationPresent
      ? Object.freeze({
          authorityClass: "PRODUCTION" as const,
          authorityCode: "configured-moderation-v1",
          authorityContractVersion: "v1",
          hardDeadlineMs: 30_000,
          run: unused,
        })
      : null,
    derivativeStore: Object.freeze({
      authorityClass: "PRODUCTION" as const,
      storageContractVersion: "service-media-r2-immutable-object-v1",
      objectKeyVersion: "v1",
      hardDeadlineMs: 110_000,
      write: unused,
      composeTargetManifest: () => {
        throw new Error("must not execute")
      },
      reauthorizePersistedTarget: () => {
        throw new Error("must not execute")
      },
    }),
  }) as GovernanceExecutionAuthority
}

function untouchedRepositories(): ServiceMediaGovernanceRepositories {
  return Object.freeze({
    loadNext: vi.fn(),
    claim: vi.fn(),
    refreshClaim: vi.fn(),
    commitStage: vi.fn(),
    approve: vi.fn(),
    stageTarget: vi.fn(),
    finalize: vi.fn(),
  })
}

describe("service media governance fail-closed behavior", () => {
  it("returns IMAGE_SAFETY authority unavailable before IDs, reads, work, or calls", async () => {
    const bundle = unavailableProductionBundle()
    const repositories = untouchedRepositories()
    const ids = vi.fn(() => "never")
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: ids }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories,
    })
    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "AUTHORITY_UNAVAILABLE",
      stage: "IMAGE_SAFETY",
    })
    expect(ids).not.toHaveBeenCalled()
    expect(repositories.loadNext).not.toHaveBeenCalled()
    expect(repositories.claim).not.toHaveBeenCalled()
    expect(bundle.sourceReader.read).not.toHaveBeenCalled()
    expect(bundle.malware.run).not.toHaveBeenCalled()
    expect(bundle.image.inspect).not.toHaveBeenCalled()
    expect(bundle.image.derive).not.toHaveBeenCalled()
    expect(bundle.derivativeStore.write).not.toHaveBeenCalled()
  })

  it("checks cancellation before any unavailable-authority or durable work path", async () => {
    const repositories = untouchedRepositories()
    const controller = new AbortController()
    controller.abort()
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: unavailableProductionBundle(),
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: vi.fn(() => "never") }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories,
    })
    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: controller.signal,
      })
    ).resolves.toEqual({ kind: "CANCELLED", stage: null })
    expect(repositories.loadNext).not.toHaveBeenCalled()
  })

  it("rejects fabricated production safety authorities without a registry", () => {
    const repositories = untouchedRepositories()
    const bundle = unavailableProductionBundle({ imageSafetyPresent: true })
    expect(() =>
      createServiceMediaGovernanceCoordinator({
        executionAuthority: bundle,
        clock: Object.freeze({ now: () => new Date(NOW) }),
        ids: Object.freeze({ uuid: vi.fn(() => "never") }),
        transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
        repositories,
      })
    ).toThrow("Unregistered production safety authority is not permitted")
    expect(repositories.loadNext).not.toHaveBeenCalled()
    expect(bundle.imageSafety?.run).not.toHaveBeenCalled()
  })
})

describe("service media governance injected failure matrix", () => {
  it("discards a stale claim before reading the private source", async () => {
    const bundle = injectedBundle()
    const repositories = injectedRepositories("MEDIA_INTEGRITY", {
      refreshClaim: vi.fn(async () => null),
    })

    await expect(
      runStage("MEDIA_INTEGRITY", bundle, repositories)
    ).resolves.toEqual({
      kind: "STALE_DISCARDED",
      stage: "MEDIA_INTEGRITY",
      reason: "WORK_NOT_FOUND",
    })
    expect(bundle.sourceReader.read).not.toHaveBeenCalled()
    expect(repositories.commitStage).not.toHaveBeenCalled()
  })

  it.each([
    [
      "upload identity",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          uploadId: "11111111-1111-4111-8111-111111111112",
        }),
      "WORK_ID_MISMATCH",
    ],
    [
      "work identity",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          workId: "22222222-2222-4222-8222-222222222223",
        }),
      "WORK_ID_MISMATCH",
    ],
    [
      "claimed work identity",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, {
          workId: "22222222-2222-4222-8222-222222222223",
        }),
      "WORK_VERSION_MISMATCH",
    ],
    [
      "root version",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, rootVersion: value.rootVersion + 1 }),
      "ROOT_VERSION_MISMATCH",
    ],
    [
      "claimed root version",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, { rootVersion: value.claim!.rootVersion + 1 }),
      "ROOT_VERSION_MISMATCH",
    ],
    [
      "expected root version",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, {
          expectedRootVersion: value.claim!.expectedRootVersion + 1,
        }),
      "ROOT_VERSION_MISMATCH",
    ],
    [
      "governance epoch",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          governanceEpoch: value.governanceEpoch + 1,
        }),
      "GOVERNANCE_EPOCH_MISMATCH",
    ],
    [
      "work version",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, workVersion: value.workVersion! + 1 }),
      "WORK_VERSION_MISMATCH",
    ],
    [
      "claimed work version",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, { workVersion: value.claim!.workVersion! + 1 }),
      "WORK_VERSION_MISMATCH",
    ],
    [
      "expected work version",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, {
          expectedWorkVersion: value.claim!.expectedWorkVersion! + 1,
        }),
      "WORK_VERSION_MISMATCH",
    ],
    [
      "stage",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, stage: "IMAGE_SAFETY" as const }),
      "STAGE_MISMATCH",
    ],
    [
      "source manifest",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          source: Object.freeze({
            ...value.source!,
            manifestDigest: "1".repeat(64),
          }),
        }),
      "SOURCE_IDENTITY_MISMATCH",
    ],
    [
      "source object version",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          source: Object.freeze({ ...value.source!, objectVersion: "source-v2" }),
        }),
      "SOURCE_IDENTITY_MISMATCH",
    ],
    [
      "source sha256",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          source: Object.freeze({ ...value.source!, sha256: "2".repeat(64) }),
        }),
      "SOURCE_IDENTITY_MISMATCH",
    ],
    [
      "source size",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          source: Object.freeze({ ...value.source!, sizeBytes: 129 }),
        }),
      "SOURCE_IDENTITY_MISMATCH",
    ],
    [
      "source MIME",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          source: Object.freeze({
            ...value.source!,
            detectedMimeType: "image/jpeg" as const,
          }),
        }),
      "SOURCE_IDENTITY_MISMATCH",
    ],
    [
      "policy ID",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, policyId: "replacement-policy-v1" }),
      "POLICY_MISMATCH",
    ],
    [
      "authority mode",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, { authorityMode: "PRODUCTION" }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "policy version",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, policyVersion: "v2" }),
      "POLICY_MISMATCH",
    ],
    [
      "policy digest",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, policyDigest: "3".repeat(64) }),
      "POLICY_MISMATCH",
    ],
    [
      "provider code",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, providerCode: "replacement-provider-v1" }),
      "POLICY_MISMATCH",
    ],
    [
      "attempt ID",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, {
          attemptId: "33333333-3333-4333-8333-333333333334",
        }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "worker principal",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, {
          workerPrincipalCode: "service-media-governance-worker-v2" as never,
        }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "attempt number",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, { attemptNumber: 2 }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "lease ID",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, {
          leaseId: "44444444-4444-4444-8444-444444444445",
        }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "lease owner",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, { leaseOwnerId: "worker-0002" }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "claim digest",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, { claimReceiptDigest: "4".repeat(64) }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "claim time",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, {
          claimedAt: new Date(NOW.getTime() + 1),
        }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "lease expiry",
      (value: ServiceMediaGovernanceSnapshot) =>
        withClaimPatch(value, {
          leaseExpiresAt: new Date(NOW.getTime() + 5 * 60_000 + 1),
        }),
      "CLAIM_RECEIPT_MISMATCH",
    ],
    [
      "terminal root state",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, rootState: "REJECTED" as const }),
      "TERMINAL_ROOT",
    ],
    [
      "deletion fence",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, deletionState: "deletion_pending" as const }),
      "TERMINAL_ROOT",
    ],
    [
      "hold fence",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, activeHoldCount: 1 }),
      "TERMINAL_ROOT",
    ],
  ] as const)(
    "fails closed before source I/O on exact %s drift",
    async (_label, mutate, reason) => {
      const loaded = stageSnapshot("MEDIA_INTEGRITY")
      const claimed = claimedStageSnapshot(loaded)
      const repositories = injectedRepositories("MEDIA_INTEGRITY", {
        loadNext: vi.fn(async () => loaded),
        claim: vi.fn(async () =>
          Object.freeze({ kind: "CLAIMED" as const, snapshot: claimed })
        ),
        refreshClaim: vi.fn(async () => mutate(claimed)),
      })
      const bundle = injectedBundle()

      await expect(
        runStage("MEDIA_INTEGRITY", bundle, repositories)
      ).resolves.toEqual({
        kind: "STALE_DISCARDED",
        stage: "MEDIA_INTEGRITY",
        reason,
      })
      expect(bundle.sourceReader.read).not.toHaveBeenCalled()
      expect(repositories.commitStage).not.toHaveBeenCalled()
    }
  )

  it.each(["MALWARE_SCAN", "DERIVATIVES"] as const)(
    "fences source missing, mismatched and replaced outcomes for %s",
    async (stage) => {
      for (const sourceCase of ["MISSING", "MISMATCH", "REPLACED"] as const) {
        const ordinary = injectedBundle()
        const failureCode =
          sourceCase === "MISSING"
            ? "SOURCE_OBJECT_MISSING"
            : sourceCase === "REPLACED"
              ? "SOURCE_OBJECT_REPLACED"
              : "SOURCE_AUTHORITY_RESULT_MISMATCH"
        const read =
          sourceCase === "MISMATCH"
            ? vi.fn(async () =>
                Object.freeze({
                  kind: "SAFE" as const,
                  value: Object.freeze({
                    bytes: Buffer.from("source"),
                    manifest: Object.freeze({
                      ...exactSourceManifest(),
                      objectVersion: "replacement-v2",
                    }),
                  }),
                })
              )
            : vi.fn(async () =>
                Object.freeze({
                  kind: "REJECTED" as const,
                  value: Object.freeze({
                    failureCode,
                    failureClass: "INTEGRITY_MISMATCH",
                    failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
                  }),
                })
              )
        const bundle = injectedBundle({
          sourceReader: Object.freeze({ ...ordinary.sourceReader, read }),
        })
        const repositories = injectedRepositories(stage)

        await expect(runStage(stage, bundle, repositories)).resolves.toEqual({
          kind: "SECURITY_FENCED",
          stage,
          rootVersion: 8,
        })
        expect(repositories.commitStage).toHaveBeenCalledWith(
          expect.objectContaining({
            result: {
              kind: "FAILED",
              failure: {
                failureCode,
                failureClass: "INTEGRITY_MISMATCH",
                failureDisposition: "TERMINAL_SECURITY_FENCE",
              },
            },
          })
        )
        expect(bundle.malware.run).not.toHaveBeenCalled()
        expect(bundle.image.derive).not.toHaveBeenCalled()
      }
    }
  )

  it.each([
    [
      "clean",
      Object.freeze({
        kind: "SAFE" as const,
        value: Object.freeze({
          normalizedEvidence: Object.freeze({ result: "CLEAN" }),
          normalizedEvidenceDigest: "1".repeat(64),
        }),
      }),
      "SAFE",
      "PROGRESSED",
    ],
    [
      "infected",
      Object.freeze({
        kind: "REJECTED" as const,
        value: Object.freeze({
          normalizedEvidence: Object.freeze({ result: "INFECTED" }),
          normalizedEvidenceDigest: "2".repeat(64),
          failure: Object.freeze({
            failureCode: "MALWARE_DETECTED",
            failureClass: "MALWARE_DETECTED",
            failureDisposition: "TERMINAL_REJECT" as const,
          }),
        }),
      }),
      "REJECTED",
      "POLICY_REJECTED",
    ],
    [
      "timeout",
      Object.freeze({
        kind: "FAILED" as const,
        failure: Object.freeze({
          failureCode: "TEST_FAKE_MALWARE_TIMEOUT",
          failureClass: "PROVIDER_TIMEOUT",
          failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
        }),
      }),
      "FAILED",
      "RETRY_SCHEDULED",
    ],
    [
      "malformed response",
      Object.freeze({
        kind: "FAILED" as const,
        failure: Object.freeze({
          failureCode: "TEST_FAKE_MALWARE_MALFORMED_RESPONSE",
          failureClass: "MALFORMED_PROVIDER_RESPONSE",
          failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
        }),
      }),
      "FAILED",
      "RETRY_SCHEDULED",
    ],
  ] as const)(
    "maps malware %s through the exact result transaction",
    async (_label, stageResult, committedKind, outcomeKind) => {
      const ordinary = injectedBundle()
      const run = vi.fn(async () => stageResult)
      const bundle = injectedBundle({
        malware: Object.freeze({ ...ordinary.malware, run }),
      })
      const repositories = injectedRepositories("MALWARE_SCAN")

      const outcome = await runStage("MALWARE_SCAN", bundle, repositories)

      expect(outcome.kind).toBe(outcomeKind)
      expect(repositories.commitStage).toHaveBeenCalledWith(
        expect.objectContaining({
          result: expect.objectContaining({ kind: committedKind }),
        })
      )
      expect(run).toHaveBeenCalledOnce()
    }
  )

  it.each([
    ["MALWARE_SCAN", "TEST_FAKE_MALWARE_AUTH_FAILURE"],
    ["MEDIA_INTEGRITY", "TEST_FAKE_MEDIA_INTEGRITY_CONFIGURATION_FAILURE"],
    ["IMAGE_SAFETY", "IMAGE_SAFETY_PLAN_REJECTED"],
    ["CONTENT_MODERATION", "MODERATION_AUTH_FAILURE"],
  ] as const)(
    "blocks %s on its exact auth/plan/config failure",
    async (stage, failureCode) => {
      const ordinary = injectedBundle()
      const failure = Object.freeze({
        failureCode,
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
      })
      const failed = vi.fn(async () =>
        Object.freeze({ kind: "FAILED" as const, failure })
      )
      const bundle =
        stage === "MALWARE_SCAN"
          ? injectedBundle({
              malware: Object.freeze({ ...ordinary.malware, run: failed }),
            })
          : stage === "MEDIA_INTEGRITY"
            ? injectedBundle({
                image: Object.freeze({ ...ordinary.image, inspect: failed }),
              })
            : stage === "IMAGE_SAFETY"
              ? injectedBundle({
                  imageSafety: Object.freeze({
                    ...ordinary.imageSafety!,
                    run: failed,
                  }),
                })
              : injectedBundle({
                  moderation: Object.freeze({
                    ...ordinary.moderation!,
                    run: failed,
                  }),
                })
      const repositories = injectedRepositories(stage)

      await expect(runStage(stage, bundle, repositories)).resolves.toEqual({
        kind: "BLOCKED",
        stage,
        failureCode,
      })
      expect(repositories.commitStage).toHaveBeenCalledWith(
        expect.objectContaining({
          result: { kind: "FAILED", failure },
        })
      )
      expect(failed).toHaveBeenCalledOnce()
    }
  )

  it("returns cancellation during a source read without committing evidence", async () => {
    const ordinary = injectedBundle()
    const read = vi.fn(async () => Object.freeze({ kind: "CALLER_CANCELLED" as const }))
    const bundle = injectedBundle({
      sourceReader: Object.freeze({ ...ordinary.sourceReader, read }),
    })
    const repositories = injectedRepositories("MEDIA_INTEGRITY")

    await expect(
      runStage("MEDIA_INTEGRITY", bundle, repositories)
    ).resolves.toEqual({ kind: "CANCELLED", stage: "MEDIA_INTEGRITY" })
    expect(repositories.commitStage).not.toHaveBeenCalled()
    expect(bundle.image.inspect).not.toHaveBeenCalled()
  })

  it("returns cancellation after a provider call without committing its late result", async () => {
    const controller = new AbortController()
    const ordinary = injectedBundle()
    const run = vi.fn(async () => {
      controller.abort()
      return Object.freeze({
        kind: "SAFE" as const,
        value: Object.freeze({
          normalizedEvidence: Object.freeze({ result: "SAFE" }),
          normalizedEvidenceDigest: "e".repeat(64),
        }),
      })
    })
    const bundle = injectedBundle({
      imageSafety: Object.freeze({ ...ordinary.imageSafety!, run }),
    })
    const repositories = injectedRepositories("IMAGE_SAFETY")

    await expect(
      runStage("IMAGE_SAFETY", bundle, repositories, { controller })
    ).resolves.toEqual({ kind: "CANCELLED", stage: "IMAGE_SAFETY" })
    expect(run).toHaveBeenCalledOnce()
    expect(repositories.commitStage).not.toHaveBeenCalled()
  })

  it("discards a provider result when the claim becomes stale after return", async () => {
    const loaded = stageSnapshot("IMAGE_SAFETY")
    const claimed = claimedStageSnapshot(loaded)
    const stale = Object.freeze({ ...claimed, workVersion: claimed.workVersion! + 1 })
    const repositories = injectedRepositories("IMAGE_SAFETY", {
      loadNext: vi.fn(async () => loaded),
      claim: vi.fn(async () =>
        Object.freeze({ kind: "CLAIMED" as const, snapshot: claimed })
      ),
      refreshClaim: vi
        .fn()
        .mockResolvedValueOnce(claimed)
        .mockResolvedValueOnce(claimed)
        .mockResolvedValueOnce(stale),
    })
    const bundle = injectedBundle()

    await expect(runStage("IMAGE_SAFETY", bundle, repositories)).resolves.toEqual({
      kind: "STALE_DISCARDED",
      stage: "IMAGE_SAFETY",
      reason: "WORK_VERSION_MISMATCH",
    })
    expect(bundle.imageSafety?.run).toHaveBeenCalledOnce()
    expect(repositories.commitStage).not.toHaveBeenCalled()
  })

  it("discards a result that returns exactly at lease expiry", async () => {
    const times = [
      NOW,
      NOW,
      NOW,
      new Date(NOW.getTime() + 5 * 60_000),
    ]
    const repositories = injectedRepositories("MEDIA_INTEGRITY")
    const bundle = injectedBundle()

    await expect(
      runStage("MEDIA_INTEGRITY", bundle, repositories, {
        now: () => new Date(times.shift() ?? NOW),
      })
    ).resolves.toEqual({
      kind: "STALE_DISCARDED",
      stage: "MEDIA_INTEGRITY",
      reason: "LEASE_EXPIRED",
    })
    expect(bundle.image.inspect).toHaveBeenCalledOnce()
    expect(repositories.commitStage).not.toHaveBeenCalled()
  })

  it("commits an inspection failure without invoking derivative generation", async () => {
    const ordinary = injectedBundle()
    const failure = Object.freeze({
      failureCode: "TEST_FAKE_MEDIA_INTEGRITY_PROCESS_FAILED",
      failureClass: "DEPENDENCY_UNAVAILABLE",
      failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
    })
    const inspect = vi.fn(async () =>
      Object.freeze({ kind: "FAILED" as const, failure })
    )
    const bundle = injectedBundle({
      image: Object.freeze({ ...ordinary.image, inspect }),
    })
    const repositories = injectedRepositories("MEDIA_INTEGRITY")

    const outcome = await runStage("MEDIA_INTEGRITY", bundle, repositories)

    expect(outcome.kind).toBe("RETRY_SCHEDULED")
    expect(repositories.commitStage).toHaveBeenCalledWith(
      expect.objectContaining({ result: { kind: "FAILED", failure } })
    )
    expect(bundle.image.derive).not.toHaveBeenCalled()
  })

  it.each([
    ["fourSafeCurrent", { fourSafeCurrent: false }],
    ["governanceSealSchemaVersion", { governanceSealSchemaVersion: null }],
    ["inspectionFingerprintDigest", { inspectionFingerprintDigest: null }],
  ] as const)(
    "blocks derivatives before source access when %s is missing",
    async (_label, patch) => {
      const loaded = stageSnapshot("DERIVATIVES")
      const claimed = Object.freeze({ ...claimedStageSnapshot(loaded), ...patch })
      const repositories = injectedRepositories("DERIVATIVES", {
        loadNext: vi.fn(async () => loaded),
        claim: vi.fn(async () =>
          Object.freeze({ kind: "CLAIMED" as const, snapshot: claimed })
        ),
      })
      const bundle = injectedBundle()

      await expect(runStage("DERIVATIVES", bundle, repositories)).resolves.toEqual({
        kind: "BLOCKED",
        stage: "DERIVATIVES",
        failureCode: "DERIVATIVE_CAPABILITY_MISSING",
      })
      expect(bundle.sourceReader.read).not.toHaveBeenCalled()
      expect(bundle.image.derive).not.toHaveBeenCalled()
      expect(bundle.derivativeStore.write).not.toHaveBeenCalled()
    }
  )

  it("propagates an injected DB commit failure after provider success", async () => {
    const commitStage = vi.fn(async () => {
      throw new Error("injected commit failure")
    })
    const repositories = injectedRepositories("CONTENT_MODERATION", {
      commitStage,
    })
    const bundle = injectedBundle()

    await expect(
      runStage("CONTENT_MODERATION", bundle, repositories)
    ).rejects.toThrow("injected commit failure")
    expect(bundle.moderation?.run).toHaveBeenCalledOnce()
    expect(commitStage).toHaveBeenCalledOnce()
  })

  it("maps an injected commit CAS loss to a bounded stale outcome", async () => {
    const repositories = injectedRepositories("IMAGE_SAFETY", {
      commitStage: vi.fn(async () =>
        Object.freeze({ kind: "STALE" as const, reason: "CAS_LOST" as const })
      ),
    })

    await expect(
      runStage("IMAGE_SAFETY", injectedBundle(), repositories)
    ).resolves.toEqual({
      kind: "STALE_DISCARDED",
      stage: "IMAGE_SAFETY",
      reason: "CAS_LOST",
    })
  })

  it.each([
    ["REJECTED", "MEDIA_INTEGRITY"],
    ["DELETION_PENDING", "IMAGE_SAFETY"],
    ["DELETED", "CONTENT_MODERATION"],
    ["EXPIRED", "DERIVATIVES"],
  ] as const)(
    "never resurrects terminal root %s",
    async (rootState, stage) => {
      const terminal = Object.freeze({ ...stageSnapshot(stage), rootState })
      const repositories = injectedRepositories(stage, {
        loadNext: vi.fn(async () => terminal),
      })
      const bundle = injectedBundle()

      await expect(runStage(stage, bundle, repositories)).resolves.toEqual({
        kind: "STALE_DISCARDED",
        stage,
        reason: "TERMINAL_ROOT",
      })
      expect(repositories.claim).not.toHaveBeenCalled()
      expect(bundle.sourceReader.read).not.toHaveBeenCalled()
    }
  )

  it("returns an idempotent result for an already-finalized root", async () => {
    const finalized = Object.freeze({
      ...stageSnapshot("DERIVATIVES"),
      stage: null,
      rootState: "FINALIZED" as const,
      targetSetDigest: "9".repeat(64),
    })
    const repositories = injectedRepositories("DERIVATIVES", {
      loadNext: vi.fn(async () => finalized),
    })

    await expect(
      runStage("DERIVATIVES", injectedBundle(), repositories)
    ).resolves.toEqual({
      kind: "ALREADY_COMPLETE",
      rootVersion: 7,
      targetSetDigest: "9".repeat(64),
    })
    expect(repositories.claim).not.toHaveBeenCalled()
  })

  it.each([
    ["AFTER_CLAIM", false, false],
    ["AFTER_SOURCE_READ", true, false],
    ["AFTER_STAGE_CALL", true, true],
  ] as const)(
    "surfaces an injected crash at %s without a result commit",
    async (checkpoint, sourceCalled, stageCalled) => {
      const repositories = injectedRepositories("MEDIA_INTEGRITY")
      const bundle = injectedBundle()

      await expect(
        runStage("MEDIA_INTEGRITY", bundle, repositories, {
          checkpoint: (name) => {
            if (name === checkpoint) throw new Error(`crash:${checkpoint}`)
          },
        })
      ).rejects.toThrow(`crash:${checkpoint}`)
      expect(bundle.sourceReader.read).toHaveBeenCalledTimes(sourceCalled ? 1 : 0)
      expect(bundle.image.inspect).toHaveBeenCalledTimes(stageCalled ? 1 : 0)
      expect(repositories.commitStage).not.toHaveBeenCalled()
    }
  )

  it("surfaces a crash after derivative generation before any storage write", async () => {
    const ordinary = injectedBundle()
    const derive = vi.fn(async () =>
      Object.freeze({
        kind: "SAFE" as const,
        value: Object.freeze({
          decoderFingerprintDigest: "f".repeat(64),
          outputs: Object.freeze([
            Object.freeze({
              slot: Object.freeze({
                variant: "THUMBNAIL" as const,
                targetMaximumWidth: 480 as const,
                relationshipType: "THUMBNAIL_DERIVATIVE" as const,
              }),
              bytes: Buffer.from("480"),
            }),
            Object.freeze({
              slot: Object.freeze({
                variant: "PREVIEW" as const,
                targetMaximumWidth: 960 as const,
                relationshipType: "SANITIZED_DERIVATIVE" as const,
              }),
              bytes: Buffer.from("960"),
            }),
            Object.freeze({
              slot: Object.freeze({
                variant: "PRIMARY" as const,
                targetMaximumWidth: 1600 as const,
                relationshipType: "SANITIZED_DERIVATIVE" as const,
              }),
              bytes: Buffer.from("1600"),
            }),
          ] as const),
        }),
      })
    )
    const bundle = injectedBundle({
      image: Object.freeze({ ...ordinary.image, derive }),
    })
    const repositories = injectedRepositories("DERIVATIVES")

    await expect(
      runStage("DERIVATIVES", bundle, repositories, {
        checkpoint: (name) => {
          if (name === "AFTER_DERIVATIVE_GENERATION") {
            throw new Error("crash:AFTER_DERIVATIVE_GENERATION")
          }
        },
      })
    ).rejects.toThrow("crash:AFTER_DERIVATIVE_GENERATION")
    expect(derive).toHaveBeenCalledOnce()
    expect(bundle.derivativeStore.write).not.toHaveBeenCalled()
    expect(repositories.stageTarget).not.toHaveBeenCalled()
  })
})
