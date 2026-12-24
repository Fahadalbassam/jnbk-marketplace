import { describe, expect, it, vi } from "vitest"

import {
  createServiceMediaGovernanceCoordinator,
  isServiceMediaStageFailure,
  isServiceMediaStageFailureForOperation,
  projectServiceMediaSourceReadFailure,
  type GovernanceExecutionAuthority,
  type ServiceMediaGovernanceClaimAuthority,
  type ServiceMediaGovernanceRepositories,
  type ServiceMediaGovernanceSnapshot,
} from "@/lib/uploads/service-media-governance-coordinator"

const UPLOAD_ID = "11111111-1111-4111-8111-111111111111"
const WORK_ID = "22222222-2222-4222-8222-222222222222"
const OTHER_WORK_ID = "22222222-2222-4222-8222-222222222223"
const ATTEMPT_ID = "33333333-3333-4333-8333-333333333333"
const LEASE_ID = "44444444-4444-4444-8444-444444444444"
const DIGEST = "a".repeat(64)
const NOW = new Date("2026-08-31T12:00:00.000Z")
const WORKER = Object.freeze({
  principalType: "SYSTEM_WORKER" as const,
  principalCode: "service-media-governance-worker-v1" as const,
  leaseOwnerId: "worker-0001",
})

function baseSnapshot(): ServiceMediaGovernanceSnapshot {
  return Object.freeze({
    uploadId: UPLOAD_ID,
    purpose: "service_media" as const,
    stage: "MEDIA_INTEGRITY" as const,
    rootVersion: 7,
    governanceEpoch: 1,
    rootState: "MODERATION_PENDING" as const,
    workId: WORK_ID,
    workVersion: 1,
    targetSetDigest: null,
    claim: null,
    source: Object.freeze({
      manifestDigest: DIGEST,
      objectVersion: "source-v1",
      sha256: "b".repeat(64),
      sizeBytes: 128,
      detectedMimeType: "image/png" as const,
    }),
    policyId: "service-media-integrity-v1",
    policyVersion: "v1",
    policyDigest: "c".repeat(64),
    providerCode: "test-fake-media-integrity-v1",
    fourSafeCurrent: false,
    governanceSealSchemaVersion: null,
    inspectionFingerprintDigest: null,
    stagedTargets: Object.freeze([]),
    deletionState: "active" as const,
    deletedAt: null,
    expiredAt: null,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: "0".repeat(64),
  })
}

function claimedSnapshot(snapshot = baseSnapshot()): ServiceMediaGovernanceSnapshot {
  const claim: ServiceMediaGovernanceClaimAuthority = Object.freeze({
    uploadId: UPLOAD_ID,
    stage: "MEDIA_INTEGRITY",
    authorityMode: "TEST_FAKE",
    attemptId: ATTEMPT_ID,
    expectedRootVersion: snapshot.rootVersion,
    rootVersion: snapshot.rootVersion,
    workId: WORK_ID,
    expectedWorkVersion: 1,
    workVersion: 2,
    governanceEpoch: snapshot.governanceEpoch,
    attemptNumber: 1,
    claimReceiptDigest: "d".repeat(64),
    leaseId: LEASE_ID,
    workerPrincipalCode: WORKER.principalCode,
    leaseOwnerId: WORKER.leaseOwnerId,
    claimedAt: new Date(NOW),
    leaseExpiresAt: new Date(NOW.getTime() + 5 * 60_000),
    source: snapshot.source!,
    policyId: snapshot.policyId!,
    policyVersion: snapshot.policyVersion!,
    policyDigest: snapshot.policyDigest!,
    providerCode: snapshot.providerCode!,
  })
  return Object.freeze({ ...snapshot, workVersion: 2, claim })
}

function fakeBundle(overrides: Partial<GovernanceExecutionAuthority> = {}): GovernanceExecutionAuthority {
  const safe = async () =>
    Object.freeze({
      kind: "SAFE" as const,
      value: Object.freeze({
        normalizedEvidence: Object.freeze({ kind: "test" }),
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
            manifest: Object.freeze({
              schemaVersion: 1 as const,
              manifestId: "55555555-5555-4555-8555-555555555555",
              manifestDigest: DIGEST,
              role: "SOURCE" as const,
              storageProvider: "TEST_FAKE" as const,
              bucketCode: "quarantine" as const,
              objectKey: "quarantine/source.png",
              objectVersion: "source-v1",
              checksumAlgorithm: "sha256" as const,
              checksumDigest: "b".repeat(64),
              actualSizeBytes: 128,
              detectedMimeType: "image/png",
              bindingPolicyId: "source-binding-v1",
              bindingPolicyVersion: "v1",
              boundAtIso: NOW.toISOString(),
            }),
          }),
        })),
    }),
    malware: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      authorityCode: "test-fake-malware-v1",
      authorityContractVersion: "test-fake-malware-contract-v1",
      hardDeadlineMs: 60_000,
      run: safe,
    }),
    image: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      inspectionCode: "test-fake-media-integrity-v1",
      derivativesCode: "test-fake-derivatives-v1",
      inspectionContractVersion: "test-fake-media-integrity-contract-v1",
      derivativesContractVersion: "test-fake-derivatives-contract-v1",
      inspectionHardDeadlineMs: 20_000,
      derivativesHardDeadlineMs: 20_000,
      inspect: vi.fn(async () =>
        Object.freeze({
          kind: "SAFE" as const,
          value: Object.freeze({
            normalizedEvidence: Object.freeze({ kind: "inspection" }),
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
      authorityCode: "test-fake-image-safety-v1",
      authorityContractVersion: "test-fake-image-safety-contract-v1",
      hardDeadlineMs: 30_000,
      run: safe,
    }),
    moderation: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      authorityCode: "test-fake-content-moderation-v1",
      authorityContractVersion: "test-fake-content-moderation-contract-v1",
      hardDeadlineMs: 30_000,
      run: safe,
    }),
    derivativeStore: Object.freeze({
      authorityClass: "TEST_FAKE" as const,
      storageContractVersion: "test-fake-derivative-store-v1",
      objectKeyVersion: "v1",
      hardDeadlineMs: 110_000,
      write: async () =>
        Object.freeze({
          kind: "FAILED" as const,
          failure: Object.freeze({
            failureCode: "TEST_FAKE_DERIVATIVE_STORE_TIMEOUT",
            failureClass: "DERIVATIVE_FAILURE",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
          }),
        }),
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

function repositories(): ServiceMediaGovernanceRepositories {
  const loaded = baseSnapshot()
  const claimed = claimedSnapshot(loaded)
  return Object.freeze({
    loadNext: vi.fn(async () => loaded),
    claim: vi.fn(async (input) => {
      expect(input.attemptId).toBe(ATTEMPT_ID)
      expect(input.leaseId).toBe(LEASE_ID)
      return Object.freeze({ kind: "CLAIMED" as const, snapshot: claimed })
    }),
    refreshClaim: vi.fn(async () => claimed),
    commitStage: vi.fn(async () =>
      Object.freeze({
        kind: "COMMITTED" as const,
        actionCode: "upload.governance_work.succeeded",
        rootVersion: 8,
        workVersion: 3,
      })
    ),
    approve: vi.fn(),
    stageTarget: vi.fn(),
    finalize: vi.fn(),
  })
}

describe("service media governance coordinator", () => {
  it("accepts only closed failure code, class and disposition tuples", () => {
    expect(
      isServiceMediaStageFailure({
        failureCode: "R2_WRITE_TIMEOUT",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
      })
    ).toBe(true)
    expect(
      isServiceMediaStageFailure({
        failureCode: "R2_WRITE_TIMEOUT",
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
      })
    ).toBe(false)
    expect(
      isServiceMediaStageFailure({
        failureCode: "CALLER_SELECTED_FAILURE",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
      })
    ).toBe(false)
    expect(
      isServiceMediaStageFailure({
        failureCode: "R2_WRITE_TIMEOUT",
        failureClass: "R2_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        rawProviderBody: "forbidden",
      })
    ).toBe(false)
  })

  it("claims, revalidates, inspects without derivatives, and commits one exact stage", async () => {
    const ids = [ATTEMPT_ID, LEASE_ID]
    const repo = repositories()
    const bundle = fakeBundle()
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })
    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: WORK_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "PROGRESSED",
      actionCode: "upload.governance_work.succeeded",
      rootVersion: 8,
      workVersion: 3,
    })
    expect(bundle.image.inspect).toHaveBeenCalledTimes(1)
    expect(bundle.image.derive).not.toHaveBeenCalled()
    expect(repo.refreshClaim).toHaveBeenCalledTimes(3)
  })

  it("rejects a fake/production hybrid at construction", () => {
    expect(() =>
      createServiceMediaGovernanceCoordinator({
        executionAuthority: fakeBundle({
          malware: Object.freeze({
            ...fakeBundle().malware,
            authorityClass: "PRODUCTION" as const,
          }),
        }),
        clock: Object.freeze({ now: () => new Date(NOW) }),
        ids: Object.freeze({ uuid: () => ATTEMPT_ID }),
        transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
        repositories: repositories(),
      })
    ).toThrow(/incoherent/u)
  })

  it.each([
    [
      "source contract",
      (bundle: GovernanceExecutionAuthority) =>
        Object.freeze({
          ...bundle,
          sourceReader: Object.freeze({
            ...bundle.sourceReader,
            authorityContractVersion: "wrong-source-contract-v1",
          }),
        }),
    ],
    [
      "malware contract",
      (bundle: GovernanceExecutionAuthority) =>
        Object.freeze({
          ...bundle,
          malware: Object.freeze({
            ...bundle.malware,
            authorityContractVersion: "wrong-malware-contract-v1",
          }),
        }),
    ],
    [
      "inspection contract",
      (bundle: GovernanceExecutionAuthority) =>
        Object.freeze({
          ...bundle,
          image: Object.freeze({
            ...bundle.image,
            inspectionContractVersion: "wrong-inspection-contract-v1",
          }),
        }),
    ],
    [
      "derivative engine contract",
      (bundle: GovernanceExecutionAuthority) =>
        Object.freeze({
          ...bundle,
          image: Object.freeze({
            ...bundle.image,
            derivativesContractVersion: "wrong-derivative-contract-v1",
          }),
        }),
    ],
    [
      "image-safety contract",
      (bundle: GovernanceExecutionAuthority) =>
        Object.freeze({
          ...bundle,
          imageSafety: Object.freeze({
            ...bundle.imageSafety!,
            authorityContractVersion: "wrong-safety-contract-v1",
          }),
        }),
    ],
    [
      "moderation contract",
      (bundle: GovernanceExecutionAuthority) =>
        Object.freeze({
          ...bundle,
          moderation: Object.freeze({
            ...bundle.moderation!,
            authorityContractVersion: "wrong-moderation-contract-v1",
          }),
        }),
    ],
    [
      "derivative object-key contract",
      (bundle: GovernanceExecutionAuthority) =>
        Object.freeze({
          ...bundle,
          derivativeStore: Object.freeze({
            ...bundle.derivativeStore,
            objectKeyVersion: "wrong-object-key-v1",
          }),
        }),
    ],
  ] as const)("rejects an incoherent fake %s", (_label, mutate) => {
    expect(() =>
      createServiceMediaGovernanceCoordinator({
        executionAuthority: mutate(fakeBundle()),
        clock: Object.freeze({ now: () => new Date(NOW) }),
        ids: Object.freeze({ uuid: () => ATTEMPT_ID }),
        transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
        repositories: repositories(),
      })
    ).toThrow(/incoherent/u)
  })

  it("snapshots authority members before later caller mutation", async () => {
    const ordinary = fakeBundle()
    const originalInspect = ordinary.image.inspect
    const mutableImage = { ...ordinary.image }
    const mutableBundle = {
      ...ordinary,
      image: mutableImage,
    } as unknown as GovernanceExecutionAuthority
    const repo = repositories()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: mutableBundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })
    const replacement = vi.fn(async () =>
      Object.freeze({ kind: "CALLER_CANCELLED" as const })
    )
    mutableImage.inspect = replacement

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: WORK_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toMatchObject({ kind: "PROGRESSED" })
    expect(originalInspect).toHaveBeenCalledOnce()
    expect(replacement).not.toHaveBeenCalled()
  })

  it("sanitizes an adapter-supplied failure outside the closed tuple map", async () => {
    const ordinary = fakeBundle()
    const inspect = vi.fn(async () =>
      Object.freeze({
        kind: "FAILED" as const,
        failure: Object.freeze({
          failureCode: "CALLER_SELECTED_FAILURE",
          failureClass: "DEPENDENCY_UNAVAILABLE",
          failureDisposition: "TERMINAL_SECURITY_FENCE",
        }),
      })
    )
    const bundle = fakeBundle({
      image: Object.freeze({
        ...ordinary.image,
        inspect:
          inspect as unknown as GovernanceExecutionAuthority["image"]["inspect"],
      }),
    })
    const repo = repositories()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await coordinator.runNext({
      uploadId: UPLOAD_ID,
      expectedWorkId: WORK_ID,
      systemWorker: WORKER,
      signal: new AbortController().signal,
    })

    expect(repo.commitStage).toHaveBeenCalledWith(
      expect.objectContaining({
        result: {
          kind: "FAILED",
          failure: {
            failureCode: "STAGE_AUTHORITY_INTERNAL_FAILURE",
            failureClass: "DEPENDENCY_UNAVAILABLE",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE",
          },
        },
      })
    )
  })

  it("sanitizes a globally valid failure returned by the wrong stage", async () => {
    const ordinary = fakeBundle()
    const inspect = vi.fn(async () =>
      Object.freeze({
        kind: "FAILED" as const,
        failure: Object.freeze({
          failureCode: "MALWARE_DETECTED" as const,
          failureClass: "MALWARE_DETECTED" as const,
          failureDisposition: "TERMINAL_REJECT" as const,
        }),
      })
    )
    const bundle = fakeBundle({
      image: Object.freeze({ ...ordinary.image, inspect }),
    })
    const repo = repositories()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await coordinator.runNext({
      uploadId: UPLOAD_ID,
      expectedWorkId: WORK_ID,
      systemWorker: WORKER,
      signal: new AbortController().signal,
    })

    expect(repo.commitStage).toHaveBeenCalledWith(
      expect.objectContaining({
        result: {
          kind: "FAILED",
          failure: {
            failureCode: "STAGE_AUTHORITY_INTERNAL_FAILURE",
            failureClass: "DEPENDENCY_UNAVAILABLE",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE",
          },
        },
      })
    )
  })

  it.each([
    [
      "FAILED terminal rejection",
      Object.freeze({
        kind: "FAILED" as const,
        failure: Object.freeze({
          failureCode: "MALFORMED_IMAGE" as const,
          failureClass: "CORRUPT_SOURCE" as const,
          failureDisposition: "TERMINAL_REJECT" as const,
        }),
      }),
    ],
    [
      "REJECTED retry",
      Object.freeze({
        kind: "REJECTED" as const,
        value: Object.freeze({
          normalizedEvidence: Object.freeze({ kind: "invalid-envelope" }),
          normalizedEvidenceDigest: "9".repeat(64),
          failure: Object.freeze({
            failureCode: "TEST_FAKE_MEDIA_INTEGRITY_PROCESS_FAILED" as const,
            failureClass: "DEPENDENCY_UNAVAILABLE" as const,
            failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
          }),
        }),
      }),
    ],
  ] as const)("sanitizes an adapter-supplied %s envelope", async (_label, result) => {
    const ordinary = fakeBundle()
    const inspect = vi.fn(async () => result)
    const bundle = fakeBundle({
      image: Object.freeze({ ...ordinary.image, inspect }),
    })
    const repo = repositories()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await coordinator.runNext({
      uploadId: UPLOAD_ID,
      expectedWorkId: WORK_ID,
      systemWorker: WORKER,
      signal: new AbortController().signal,
    })

    expect(repo.commitStage).toHaveBeenCalledWith(
      expect.objectContaining({
        result: {
          kind: "FAILED",
          failure: {
            failureCode: "STAGE_AUTHORITY_INTERNAL_FAILURE",
            failureClass: "DEPENDENCY_UNAVAILABLE",
            failureDisposition: "RETRYABLE_TO_MAX_FIVE",
          },
        },
      })
    )
  })

  it("never accepts fake external-policy failures in production mode", () => {
    const failure = Object.freeze({
      failureCode: "IMAGE_SAFETY_POLICY_REJECTED" as const,
      failureClass: "IMAGE_POLICY_REJECTED" as const,
      failureDisposition: "TERMINAL_REJECT" as const,
    })
    expect(isServiceMediaStageFailure(failure)).toBe(true)
    expect(
      isServiceMediaStageFailureForOperation(
        failure,
        "IMAGE_SAFETY",
        "TEST_FAKE"
      )
    ).toBe(true)
    expect(
      isServiceMediaStageFailureForOperation(
        failure,
        "IMAGE_SAFETY",
        "PRODUCTION"
      )
    ).toBe(false)
  })

  it.each([
    [
      "production malware",
      "MALWARE_SCAN",
      Object.freeze({
        failureCode: "CLOUDMERSIVE_TIMEOUT" as const,
        failureClass: "PROVIDER_TIMEOUT" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "PRODUCTION",
      "TEST_FAKE",
    ],
    [
      "fake malware",
      "MALWARE_SCAN",
      Object.freeze({
        failureCode: "TEST_FAKE_MALWARE_TIMEOUT" as const,
        failureClass: "PROVIDER_TIMEOUT" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "TEST_FAKE",
      "PRODUCTION",
    ],
    [
      "production media integrity",
      "MEDIA_INTEGRITY",
      Object.freeze({
        failureCode: "IMAGE_ENGINE_TIMEOUT" as const,
        failureClass: "DEPENDENCY_UNAVAILABLE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "PRODUCTION",
      "TEST_FAKE",
    ],
    [
      "fake media integrity",
      "MEDIA_INTEGRITY",
      Object.freeze({
        failureCode: "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT" as const,
        failureClass: "DEPENDENCY_UNAVAILABLE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "TEST_FAKE",
      "PRODUCTION",
    ],
    [
      "production media-integrity configuration",
      "MEDIA_INTEGRITY",
      Object.freeze({
        failureCode: "IMAGE_ENGINE_CONFIGURATION_FAILURE" as const,
        failureClass: "DEPENDENCY_UNAVAILABLE" as const,
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
      }),
      "PRODUCTION",
      "TEST_FAKE",
    ],
    [
      "fake media-integrity configuration",
      "MEDIA_INTEGRITY",
      Object.freeze({
        failureCode:
          "TEST_FAKE_MEDIA_INTEGRITY_CONFIGURATION_FAILURE" as const,
        failureClass: "DEPENDENCY_UNAVAILABLE" as const,
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
      }),
      "TEST_FAKE",
      "PRODUCTION",
    ],
    [
      "production derivative generation",
      "DERIVATIVE_GENERATION",
      Object.freeze({
        failureCode: "DERIVATIVE_GENERATION_FAILED" as const,
        failureClass: "DERIVATIVE_FAILURE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "PRODUCTION",
      "TEST_FAKE",
    ],
    [
      "fake derivative generation",
      "DERIVATIVE_GENERATION",
      Object.freeze({
        failureCode: "TEST_FAKE_DERIVATIVE_GENERATION_FAILED" as const,
        failureClass: "DERIVATIVE_FAILURE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "TEST_FAKE",
      "PRODUCTION",
    ],
    [
      "production derivative write",
      "DERIVATIVE_WRITE",
      Object.freeze({
        failureCode: "R2_WRITE_TIMEOUT" as const,
        failureClass: "R2_FAILURE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "PRODUCTION",
      "TEST_FAKE",
    ],
    [
      "production derivative verification",
      "DERIVATIVE_REAUTHORIZATION",
      Object.freeze({
        failureCode: "R2_VERIFY_AUTH_FAILURE" as const,
        failureClass: "R2_FAILURE" as const,
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
      }),
      "PRODUCTION",
      "TEST_FAKE",
    ],
    [
      "fake derivative write",
      "DERIVATIVE_WRITE",
      Object.freeze({
        failureCode: "TEST_FAKE_DERIVATIVE_STORE_TIMEOUT" as const,
        failureClass: "DERIVATIVE_FAILURE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "TEST_FAKE",
      "PRODUCTION",
    ],
  ] as const)(
    "accepts %s only in its authority mode",
    (_label, operation, failure, acceptedMode, rejectedMode) => {
      expect(
        isServiceMediaStageFailureForOperation(
          failure,
          operation,
          acceptedMode
        )
      ).toBe(true)
      expect(
        isServiceMediaStageFailureForOperation(
          failure,
          operation,
          rejectedMode
        )
      ).toBe(false)
    }
  )

  it.each([
    [
      "retry",
      Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE" as const,
        failureCode: "R2_SOURCE_TIMEOUT" as const,
        failureClass: "R2_FAILURE" as const,
        failureDisposition: "RETRYABLE_TO_MAX_FIVE" as const,
      }),
      "R2_SOURCE_TIMEOUT",
    ],
    [
      "dependency block",
      Object.freeze({
        normalizedFailure: "SOURCE_READ_FAILURE" as const,
        failureCode: "R2_SOURCE_AUTH_FAILURE" as const,
        failureClass: "R2_FAILURE" as const,
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK" as const,
      }),
      "R2_SOURCE_AUTH_FAILURE",
    ],
    [
      "security fence",
      Object.freeze({
        normalizedFailure: "INTEGRITY_MISMATCH" as const,
        failureCode: "R2_SOURCE_SHA256_MISMATCH" as const,
        failureClass: "INTEGRITY_MISMATCH" as const,
        failureDisposition: "TERMINAL_SECURITY_FENCE" as const,
      }),
      "R2_SOURCE_SHA256_MISMATCH",
    ],
  ] as const)(
    "projects the exact four-field R2 source %s failure",
    (_label, sourceFailure, expectedCode) => {
      expect(
        projectServiceMediaSourceReadFailure(sourceFailure, "PRODUCTION")
      ).toEqual({
        failureCode: expectedCode,
        failureClass: sourceFailure.failureClass,
        failureDisposition: sourceFailure.failureDisposition,
      })
      expect(
        projectServiceMediaSourceReadFailure(sourceFailure, "TEST_FAKE")
      ).toBeNull()
    }
  )

  it("requires the normalized four-field envelope for production R2 source failures", () => {
    expect(
      projectServiceMediaSourceReadFailure(
        {
          failureCode: "R2_SOURCE_TIMEOUT",
          failureClass: "R2_FAILURE",
          failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        },
        "PRODUCTION"
      )
    ).toBeNull()
    expect(
      projectServiceMediaSourceReadFailure(
        {
          failureCode: "SOURCE_OBJECT_MISSING",
          failureClass: "INTEGRITY_MISMATCH",
          failureDisposition: "TERMINAL_SECURITY_FENCE",
        },
        "TEST_FAKE"
      )
    ).toEqual({
      failureCode: "SOURCE_OBJECT_MISSING",
      failureClass: "INTEGRITY_MISMATCH",
      failureDisposition: "TERMINAL_SECURITY_FENCE",
    })
  })

  it("sanitizes a contradictory or extended R2 source failure envelope", () => {
    for (const failure of [
      {
        normalizedFailure: "SOURCE_READ_FAILURE",
        failureCode: "R2_SOURCE_SHA256_MISMATCH",
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
      },
      {
        normalizedFailure: "INTEGRITY_MISMATCH",
        failureCode: "R2_SOURCE_SHA256_MISMATCH",
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        rawResponse: "forbidden",
      },
    ]) {
      expect(
        projectServiceMediaSourceReadFailure(failure, "PRODUCTION")
      ).toBeNull()
      expect(
        projectServiceMediaSourceReadFailure(failure, "TEST_FAKE")
      ).toBeNull()
    }
  })

  it("does not start a source read when the exact lease margin is not strictly greater", async () => {
    const loaded = baseSnapshot()
    const ordinaryClaimed = claimedSnapshot(loaded)
    const shortClaim = Object.freeze({
      ...ordinaryClaimed.claim!,
      leaseExpiresAt: new Date(NOW.getTime() + 85_000),
    })
    const shortClaimed = Object.freeze({
      ...ordinaryClaimed,
      claim: shortClaim,
    })
    const repo: ServiceMediaGovernanceRepositories = Object.freeze({
      ...repositories(),
      loadNext: vi.fn(async () => loaded),
      claim: vi.fn(async () =>
        Object.freeze({ kind: "CLAIMED" as const, snapshot: shortClaimed })
      ),
      refreshClaim: vi.fn(async () => shortClaimed),
      commitStage: vi.fn(async (input) => {
        expect(input.result).toEqual({
          kind: "NO_RESULT_RETRY",
          failureCode: "LEASE_MARGIN_INSUFFICIENT",
        })
        return Object.freeze({
          kind: "RETRY_SCHEDULED" as const,
          attemptNumber: 1,
          nextAttemptAt: new Date(NOW.getTime() + 60_000),
        })
      }),
    })
    const bundle = fakeBundle()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })
    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: WORK_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "RETRY_SCHEDULED",
      stage: "MEDIA_INTEGRITY",
      attemptNumber: 1,
      nextAttemptAt: new Date(NOW.getTime() + 60_000),
    })
    expect(bundle.sourceReader.read).not.toHaveBeenCalled()
  })

  it.each([
    [
      "work version",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, workVersion: value.workVersion! + 1 }),
      "WORK_VERSION_MISMATCH",
    ],
    [
      "root version",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, rootVersion: value.rootVersion + 1 }),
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
      "stage",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, stage: "IMAGE_SAFETY" as const }),
      "STAGE_MISMATCH",
    ],
    [
      "source generation",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({
          ...value,
          source: Object.freeze({ ...value.source!, sha256: "9".repeat(64) }),
        }),
      "SOURCE_IDENTITY_MISMATCH",
    ],
    [
      "policy",
      (value: ServiceMediaGovernanceSnapshot) =>
        Object.freeze({ ...value, policyDigest: "8".repeat(64) }),
      "POLICY_MISMATCH",
    ],
  ])(
    "discards a claimed result before source I/O when %s authority drifts",
    async (_label, mutate, reason) => {
      const loaded = baseSnapshot()
      const claimed = claimedSnapshot(loaded)
      const stale = mutate(claimed)
      const repo = Object.freeze({
        ...repositories(),
        loadNext: vi.fn(async () => loaded),
        claim: vi.fn(async () =>
          Object.freeze({ kind: "CLAIMED" as const, snapshot: stale })
        ),
      })
      const bundle = fakeBundle()
      const ids = [ATTEMPT_ID, LEASE_ID]
      const coordinator = createServiceMediaGovernanceCoordinator({
        executionAuthority: bundle,
        clock: Object.freeze({ now: () => new Date(NOW) }),
        ids: Object.freeze({ uuid: () => ids.shift()! }),
        transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
        repositories: repo,
      })

      await expect(
        coordinator.runNext({
          uploadId: UPLOAD_ID,
          expectedWorkId: WORK_ID,
          systemWorker: WORKER,
          signal: new AbortController().signal,
        })
      ).resolves.toEqual({
        kind: "STALE_DISCARDED",
        stage: "MEDIA_INTEGRITY",
        reason,
      })
      expect(bundle.sourceReader.read).not.toHaveBeenCalled()
      expect(repo.commitStage).not.toHaveBeenCalled()
    }
  )

  it("rejects an unexpected work identity before claim", async () => {
    const repo = repositories()
    const bundle = fakeBundle()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: OTHER_WORK_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "STALE_DISCARDED",
      stage: "MEDIA_INTEGRITY",
      reason: "WORK_ID_MISMATCH",
    })
    expect(bundle.sourceReader.read).not.toHaveBeenCalled()
  })

  it("discards a provider result when the exact claim becomes stale after return", async () => {
    const loaded = baseSnapshot()
    const claimed = claimedSnapshot(loaded)
    const stale = Object.freeze({ ...claimed, workVersion: 3 })
    const repo: ServiceMediaGovernanceRepositories = Object.freeze({
      ...repositories(),
      refreshClaim: vi
        .fn()
        .mockResolvedValueOnce(claimed)
        .mockResolvedValueOnce(claimed)
        .mockResolvedValueOnce(stale),
    })
    const bundle = fakeBundle()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: WORK_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "STALE_DISCARDED",
      stage: "MEDIA_INTEGRITY",
      reason: "WORK_VERSION_MISMATCH",
    })
    expect(bundle.image.inspect).toHaveBeenCalledOnce()
    expect(repo.commitStage).not.toHaveBeenCalled()
  })

  it("discards a result that returns at lease expiry", async () => {
    const times = [
      NOW,
      NOW,
      NOW,
      new Date(NOW.getTime() + 5 * 60_000),
    ]
    const repo = repositories()
    const bundle = fakeBundle()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(times.shift() ?? NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: WORK_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "STALE_DISCARDED",
      stage: "MEDIA_INTEGRITY",
      reason: "LEASE_EXPIRED",
    })
    expect(bundle.image.inspect).toHaveBeenCalledOnce()
    expect(repo.commitStage).not.toHaveBeenCalled()
  })

  it("fences a source result whose immutable tuple differs from the claim", async () => {
    const ordinary = fakeBundle()
    const sourceReader = Object.freeze({
      ...ordinary.sourceReader,
      read: vi.fn(async () => {
        const result = await ordinary.sourceReader.read({} as never)
        if (result.kind !== "SAFE") return result
        return Object.freeze({
          ...result,
          value: Object.freeze({
            ...result.value,
            manifest: Object.freeze({
              ...result.value.manifest,
              checksumDigest: "7".repeat(64),
            }),
          }),
        })
      }),
    })
    const bundle = fakeBundle({ sourceReader })
    const repo = repositories()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await coordinator.runNext({
      uploadId: UPLOAD_ID,
      expectedWorkId: WORK_ID,
      systemWorker: WORKER,
      signal: new AbortController().signal,
    })
    expect(repo.commitStage).toHaveBeenCalledWith(
      expect.objectContaining({
        result: {
          kind: "FAILED",
          failure: {
            failureCode: "SOURCE_AUTHORITY_RESULT_MISMATCH",
            failureClass: "INTEGRITY_MISMATCH",
            failureDisposition: "TERMINAL_SECURITY_FENCE",
          },
        },
      })
    )
    expect(bundle.image.inspect).not.toHaveBeenCalled()
  })

  it("leaves the live claim unchanged when cancellation wins after claim", async () => {
    const controller = new AbortController()
    const repo = repositories()
    const bundle = fakeBundle()
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
      failureHooks: Object.freeze({
        checkpoint: (name) => {
          if (name === "AFTER_CLAIM") controller.abort()
        },
      }),
    })

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: WORK_ID,
        systemWorker: WORKER,
        signal: controller.signal,
      })
    ).resolves.toEqual({ kind: "CANCELLED", stage: "MEDIA_INTEGRITY" })
    expect(bundle.sourceReader.read).not.toHaveBeenCalled()
    expect(repo.commitStage).not.toHaveBeenCalled()
  })

  it("requires the complete four-SAFE approval capability before enqueueing derivatives", async () => {
    const missing = Object.freeze({
      ...baseSnapshot(),
      stage: "APPROVAL" as const,
      fourSafeCurrent: false,
      inspectionFingerprintDigest: "f".repeat(64),
    })
    const repo: ServiceMediaGovernanceRepositories = Object.freeze({
      ...repositories(),
      loadNext: vi.fn(async () => missing),
    })
    const ids = vi.fn(() => ATTEMPT_ID)
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: fakeBundle(),
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: ids }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "BLOCKED",
      stage: "APPROVAL",
      failureCode: "FOUR_SAFE_AUTHORITY_MISSING",
    })
    expect(ids).not.toHaveBeenCalled()
    expect(repo.approve).not.toHaveBeenCalled()
  })

  it("passes the existing run worker into the approval transaction port", async () => {
    const ready = Object.freeze({
      ...baseSnapshot(),
      stage: "APPROVAL" as const,
      workId: null,
      workVersion: null,
      fourSafeCurrent: true,
      governanceSealSchemaVersion: 3 as const,
      inspectionFingerprintDigest: "f".repeat(64),
    })
    const approve = vi.fn(async () =>
      Object.freeze({
        kind: "COMMITTED" as const,
        actionCode: "upload.approval.sealed",
        rootVersion: ready.rootVersion + 1,
        workVersion: 1,
      })
    )
    const repo: ServiceMediaGovernanceRepositories = Object.freeze({
      ...repositories(),
      loadNext: vi.fn(async () => ready),
      approve,
    })
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: fakeBundle(),
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => OTHER_WORK_ID }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await coordinator.runNext({
      uploadId: UPLOAD_ID,
      systemWorker: WORKER,
      signal: new AbortController().signal,
    })

    expect(approve).toHaveBeenCalledWith({
      snapshot: ready,
      systemWorker: WORKER,
      derivativeWorkId: OTHER_WORK_ID,
      approvedAt: NOW,
    })
  })

  it.each([
    ["provider", { providerCode: "wrong-provider" }],
    ["mode", { authorityMode: "PRODUCTION" as const }],
  ])("rejects a concrete persistence %s mismatch before claim or ID allocation", async (_label, override) => {
    const loaded = Object.freeze({ ...baseSnapshot(), ...override })
    const claim = vi.fn()
    const repo: ServiceMediaGovernanceRepositories = Object.freeze({
      ...repositories(),
      loadNext: vi.fn(async () => loaded),
      claim,
    })
    const uuid = vi.fn(() => ATTEMPT_ID)
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: fakeBundle(),
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: WORK_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toMatchObject({
      kind: "STALE_DISCARDED",
      reason: "POLICY_MISMATCH",
    })
    expect(claim).not.toHaveBeenCalled()
    expect(uuid).not.toHaveBeenCalled()
  })

  it.each([
    ["retry with existing 480/960", 5],
    ["same lease after staging 480/960", 7],
  ])("keeps immutable derivative claim lineage across %s", async (_label, currentWorkVersion) => {
    const source = baseSnapshot().source!
    const stagedTargets = Object.freeze([{}, {}]) as never
    const loaded = Object.freeze({
      ...baseSnapshot(),
      stage: "DERIVATIVES" as const,
      rootState: "APPROVED" as const,
      workVersion: 4,
      policyId: "service-media-derivatives-v1",
      policyVersion: "v1",
      policyDigest: "c".repeat(64),
      providerCode: "test-fake-derivatives-v1",
      fourSafeCurrent: true,
      governanceSealSchemaVersion: 3 as const,
      inspectionFingerprintDigest: "f".repeat(64),
      stagedTargets,
    })
    const claimAuthority: ServiceMediaGovernanceClaimAuthority = Object.freeze({
      uploadId: UPLOAD_ID,
      stage: "DERIVATIVES",
      authorityMode: "TEST_FAKE",
      attemptId: ATTEMPT_ID,
      expectedRootVersion: loaded.rootVersion,
      rootVersion: loaded.rootVersion,
      workId: WORK_ID,
      expectedWorkVersion: 4,
      workVersion: 5,
      governanceEpoch: loaded.governanceEpoch,
      attemptNumber: 2,
      claimReceiptDigest: "d".repeat(64),
      leaseId: LEASE_ID,
      workerPrincipalCode: WORKER.principalCode,
      leaseOwnerId: WORKER.leaseOwnerId,
      claimedAt: new Date(NOW),
      leaseExpiresAt: new Date(NOW.getTime() + 5 * 60_000),
      source,
      policyId: loaded.policyId,
      policyVersion: loaded.policyVersion,
      policyDigest: loaded.policyDigest,
      providerCode: loaded.providerCode,
    })
    const claimed = Object.freeze({
      ...loaded,
      workVersion: currentWorkVersion,
      claim: claimAuthority,
    })
    const repo: ServiceMediaGovernanceRepositories = Object.freeze({
      ...repositories(),
      loadNext: vi.fn(async () => loaded),
      claim: vi.fn(async () =>
        Object.freeze({ kind: "CLAIMED" as const, snapshot: claimed })
      ),
      refreshClaim: vi.fn(async () => claimed),
    })
    const bundle = fakeBundle({
      image: Object.freeze({
        ...fakeBundle().image,
        derive: vi.fn(async () => Object.freeze({ kind: "CALLER_CANCELLED" as const })),
      }),
    })
    const ids = [ATTEMPT_ID, LEASE_ID]
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: bundle,
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ids.shift()! }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })

    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        expectedWorkId: WORK_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({ kind: "CANCELLED", stage: "DERIVATIVES" })
    expect(bundle.image.derive).toHaveBeenCalledTimes(1)
  })

  it("never resurrects a terminal root and returns an idempotent finalized result", async () => {
    const terminal = Object.freeze({ ...baseSnapshot(), rootState: "REJECTED" as const })
    const finalized = Object.freeze({
      ...baseSnapshot(),
      stage: null,
      rootState: "FINALIZED" as const,
      targetSetDigest: "6".repeat(64),
    })
    const repo = repositories()
    const coordinator = createServiceMediaGovernanceCoordinator({
      executionAuthority: fakeBundle(),
      clock: Object.freeze({ now: () => new Date(NOW) }),
      ids: Object.freeze({ uuid: () => ATTEMPT_ID }),
      transactions: Object.freeze({ kind: "REQUIRED_SHORT_TRANSACTIONS" }),
      repositories: repo,
    })
    vi.mocked(repo.loadNext).mockResolvedValueOnce(terminal)
    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "STALE_DISCARDED",
      stage: "MEDIA_INTEGRITY",
      reason: "TERMINAL_ROOT",
    })
    vi.mocked(repo.loadNext).mockResolvedValueOnce(finalized)
    await expect(
      coordinator.runNext({
        uploadId: UPLOAD_ID,
        systemWorker: WORKER,
        signal: new AbortController().signal,
      })
    ).resolves.toEqual({
      kind: "ALREADY_COMPLETE",
      rootVersion: 7,
      targetSetDigest: "6".repeat(64),
    })
    expect(repo.claim).not.toHaveBeenCalled()
  })
})

export { baseSnapshot, claimedSnapshot, fakeBundle, repositories }
