import { createHash } from "node:crypto"

import { beforeEach, describe, expect, it, vi } from "vitest"

const runtimeMocks = vi.hoisted(() => ({
  nowMs: Date.parse("2026-08-24T12:00:00.000Z"),
  runtimeAvailable: true,
  parentVersion: 1,
  retentionPeriodMs: 1,
  deliveryAuthorizationTtlMs: 30_000,
  uploadServerNow: vi.fn(),
  fenceUploadRuntimeAuthority: vi.fn(),
  resolveUploadRuntime: vi.fn(),
  resolveVerifiedUploadSource: vi.fn(),
  resolveUploadScanDirective: vi.fn(),
  resolveUploadDecisionDirective: vi.fn(),
  resolveUploadFinalization: vi.fn(),
  resolveUploadDeliveryRequester: vi.fn(),
  resolveUploadHoldDirective: vi.fn(),
  runUploadCleanup: vi.fn(),
}))

vi.mock("@/lib/uploads/runtime-boundary", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/uploads/runtime-boundary")>()
  return {
    ...actual,
    uploadServerNow: runtimeMocks.uploadServerNow,
    fenceUploadRuntimeAuthority: runtimeMocks.fenceUploadRuntimeAuthority,
    resolveUploadRuntime: runtimeMocks.resolveUploadRuntime,
    resolveVerifiedUploadSource: runtimeMocks.resolveVerifiedUploadSource,
    resolveUploadScanDirective: runtimeMocks.resolveUploadScanDirective,
    resolveUploadDecisionDirective: runtimeMocks.resolveUploadDecisionDirective,
    resolveUploadFinalization: runtimeMocks.resolveUploadFinalization,
    resolveUploadDeliveryRequester: runtimeMocks.resolveUploadDeliveryRequester,
    resolveUploadHoldDirective: runtimeMocks.resolveUploadHoldDirective,
    runUploadCleanup: runtimeMocks.runUploadCleanup,
  }
})

import type {
  RepositoryContext,
  RepositoryResult,
} from "@/lib/db/repositories/repository.types"
import {
  mapUploadDeletionReceiptDocumentToRecord,
  mapUploadDeletionReceiptToDocument,
} from "@/lib/db/repositories/upload-deletion-receipt-document"
import { mapUploadDocumentToRecord } from "@/lib/db/repositories/upload-document"
import {
  digestUploadDeletionPlan,
  digestUploadDeletionReceipt,
} from "@/lib/uploads/canonical"
import type { RequiredTransactionOutcome } from "@/lib/db/run-with-transaction"
import {
  createUploadCoordinator,
  type UploadCoordinator,
} from "@/lib/uploads/coordinator"
import type {
  UploadDecisionCandidate,
  UploadDeliveryAuthorization,
  UploadObjectManifest,
  UploadRecord,
  UploadReferenceType,
  UploadTargetSet,
} from "@/lib/uploads/contracts"
import type { UploadResult } from "@/lib/uploads/errors"
import { projectGovernanceDimensions } from "@/lib/uploads/governance-work"
import {
  createUploadObjectManifest,
  createUploadTargetObjectManifest,
  createUploadTargetSet,
} from "@/lib/uploads/manifest"
import type {
  UploadDeliveryRequesterResolution,
  UploadFinalizationResult,
  UploadCleanupPlan,
  UploadCleanupResult,
  UploadVerifiedSourceResult,
} from "@/lib/uploads/runtime-boundary"
import {
  createUploadRuntimeAuthority,
  createUploadTestHarness,
  TEST_OTHER_USER_ID,
  TEST_OWNER_ID,
  TEST_PARENT_ID,
  type UploadTestHarness,
  uploadTestContext,
} from "@/tests/unit/db/upload-test-harness"

const NOW_MS = Date.parse("2026-08-24T12:00:00.000Z")
const SOURCE_MANIFEST_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa0"
const PRIVATE_TARGET_MANIFEST_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb0"
const PUBLIC_TARGET_MANIFEST_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccccc0"
const REFERENCE_A = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1"
const REFERENCE_B = "dddddddd-dddd-4ddd-8ddd-ddddddddddd2"
const HOLD_A = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1"
const SOURCE_BINDING_OPERATION_ID = "44444444-4444-4444-8444-444444444440"
const FINALIZATION_OPERATION_ID = "55555555-5555-4555-8555-555555555550"
const DELETION_OPERATION_ID = "66666666-6666-4666-8666-666666666660"
const SOURCE_CHECKSUM = "a".repeat(64)
const PRIVATE_CHECKSUM = "b".repeat(64)
const PUBLIC_CHECKSUM = "c".repeat(64)
const PROVIDER_EVENT_DIGEST = "d".repeat(64)
const TAMPER_DIGEST = "f".repeat(64)

type FinalizedFixture = Readonly<{
  harness: UploadTestHarness
  coordinator: UploadCoordinator
  context: RepositoryContext
  uploadId: string
  uploadVersion: number
  referenceId: string | null
}>

function uploadValue<T>(result: UploadResult<T>): T {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.code)
  return result.value
}

function transactionValue<T>(result: RequiredTransactionOutcome<T>): T {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.code)
  return result.value
}

function repositoryValue<T>(result: RepositoryResult<T>): T {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.code)
  return result.value
}

function expectRepositoryFailure(
  result: RepositoryResult<unknown>,
  code: string
): void {
  expect(result).toMatchObject({ ok: false, code })
}

function sourceManifest(): UploadObjectManifest {
  return uploadValue(
    createUploadObjectManifest({
      manifestId: SOURCE_MANIFEST_ID,
      storageProvider: "TEST_FAKE",
      objectKey: "quarantine/avatar.png",
      objectVersion: "v1",
      checksumDigest: SOURCE_CHECKSUM,
      actualSizeBytes: 128,
      detectedMimeType: "image/png",
      bindingPolicyId: "test-source-binding",
      bindingPolicyVersion: "v1",
      boundAt: new Date(NOW_MS),
    })
  )
}

function finalizedTargetSet(source = sourceManifest()): UploadTargetSet {
  const privateTarget = uploadValue(
    createUploadTargetObjectManifest({
      manifestId: PRIVATE_TARGET_MANIFEST_ID,
      role: "PRIVATE_FINAL",
      variant: "PRIMARY",
      storageProvider: "TEST_FAKE",
      bucketCode: "private_finalized",
      objectKey: "private/avatar.png",
      objectVersion: "v1",
      checksumDigest: PRIVATE_CHECKSUM,
      actualSizeBytes: 120,
      detectedMimeType: "image/png",
      sourceManifestDigest: source.manifestDigest,
      relationshipType: "IDENTITY_PRIVATE",
      transformPolicyId: "identity-copy",
      transformPolicyVersion: "v1",
      transformParametersDigest: null,
      bindingPolicyId: "test-finalization",
      bindingPolicyVersion: "v1",
      boundAt: new Date(NOW_MS),
    })
  )
  const publicTarget = uploadValue(
    createUploadTargetObjectManifest({
      manifestId: PUBLIC_TARGET_MANIFEST_ID,
      role: "PUBLIC_DERIVATIVE",
      variant: "PREVIEW",
      storageProvider: "TEST_FAKE",
      bucketCode: "public_derivative",
      objectKey: "public/avatar-preview.png",
      objectVersion: "v1",
      checksumDigest: PUBLIC_CHECKSUM,
      actualSizeBytes: 96,
      detectedMimeType: "image/png",
      sourceManifestDigest: source.manifestDigest,
      relationshipType: "SANITIZED_DERIVATIVE",
      transformPolicyId: "avatar-sanitize",
      transformPolicyVersion: "v1",
      transformParametersDigest: PROVIDER_EVENT_DIGEST,
      bindingPolicyId: "test-finalization",
      bindingPolicyVersion: "v1",
      boundAt: new Date(NOW_MS),
    })
  )
  return uploadValue(
    createUploadTargetSet(
      source,
      [privateTarget, publicTarget],
      createUploadRuntimeAuthority().purposePolicy
    )
  )
}

function safeDecision(
  uploadId: string,
  attemptId: string,
  leaseId: string,
  suffix: string
): UploadDecisionCandidate {
  return Object.freeze({
    uploadId,
    expectedUploadVersion: 5,
    decisionType: "MALWARE_SCAN" as const,
    result: "SAFE" as const,
    reasonCode: "SCAN_SAFE",
    providerEventDigest: createHash("sha256").update(suffix).digest("hex"),
    attemptId,
    leaseId,
    idempotencyKey: `delivery-decision-${suffix}`,
  })
}

function ownerRequester(
  candidate: Readonly<{ referenceId: string; mode: string }>,
  context: RepositoryContext
): UploadDeliveryRequesterResolution {
  return Object.freeze({
    requesterType: "OWNER",
    requesterIdentity: context.actorUserId,
    eligibleReferenceId: candidate.referenceId,
    eligibleReferenceVersion: 1,
    mode: candidate.mode as UploadDeliveryRequesterResolution["mode"],
  })
}

async function createFinalizedFixture(
  input: Readonly<{
    suffix: string
    referenceId?: string
    referenceType?: UploadReferenceType
    attachReference?: boolean
    harness?: UploadTestHarness
    coordinator?: UploadCoordinator
  }>
): Promise<FinalizedFixture> {
  const harness = input.harness ?? createUploadTestHarness()
  const coordinator = input.coordinator ?? createUploadCoordinator(harness)
  const context = uploadTestContext(TEST_OWNER_ID, input.suffix)
  const created = transactionValue(
    await coordinator.createUploadIntent(context, {
      idempotencyKey: `delivery-intent-${input.suffix}`,
      purpose: "avatar",
      parentType: "account_profile",
      parentId: TEST_PARENT_ID,
      filename: "avatar.png",
      declaredMimeType: "image/png",
      declaredSizeBytes: 128,
      declaredSha256: SOURCE_CHECKSUM,
    })
  )
  transactionValue(
    await coordinator.bindUploadSourceObject(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: 1,
      bindingOperationId: SOURCE_BINDING_OPERATION_ID,
    })
  )
  transactionValue(
    await coordinator.quarantineUpload(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: 2,
    })
  )
  transactionValue(
    await coordinator.queueUploadScan(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: 3,
    })
  )
  const scanning = transactionValue(
    await coordinator.startUploadScan(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: 4,
    })
  )
  transactionValue(
    await coordinator.acceptUploadDecision(
      context,
      safeDecision(
        created.uploadId,
        scanning.attemptId,
        scanning.leaseId,
        input.suffix
      )
    )
  )
  transactionValue(
    await coordinator.evaluateUploadForApproval(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: 6,
    })
  )
  const finalized = transactionValue(
    await coordinator.finalizeUploadTargets(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: 7,
      finalizationOperationId: FINALIZATION_OPERATION_ID,
    })
  )
  if (input.attachReference === false) {
    return Object.freeze({
      harness,
      coordinator,
      context,
      uploadId: created.uploadId,
      uploadVersion: finalized.version,
      referenceId: null,
    })
  }
  const referenceId = input.referenceId ?? REFERENCE_A
  const attached = transactionValue(
    await coordinator.attachUploadReference(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: finalized.version,
      referenceId,
      referenceType: input.referenceType ?? "PARENT_BINDING",
      resourceVersion: 1,
      idempotencyKey: `delivery-reference-${input.suffix}`,
    })
  )
  return Object.freeze({
    harness,
    coordinator,
    context,
    uploadId: created.uploadId,
    uploadVersion: attached.uploadVersion,
    referenceId,
  })
}

function privateDeliveryCommand(fixture: FinalizedFixture) {
  if (!fixture.referenceId) throw new Error("Fixture is unreferenced")
  return Object.freeze({
    uploadId: fixture.uploadId,
    referenceId: fixture.referenceId,
    mode: "OWNER_PRIVATE" as const,
    role: "PRIVATE_FINAL" as const,
    variant: "PRIMARY" as const,
  })
}

async function issuePrivateAuthorization(
  fixture: FinalizedFixture
): Promise<UploadDeliveryAuthorization> {
  return repositoryValue(
    await fixture.coordinator.resolveAuthorizedUploadDelivery(
      fixture.context,
      privateDeliveryCommand(fixture)
    )
  )
}

async function consume(
  fixture: FinalizedFixture,
  authorization: UploadDeliveryAuthorization,
  context = fixture.context
) {
  return fixture.coordinator.consumeAuthorizedUploadDelivery(
    context,
    authorization,
    {
      requestId: context.requestId,
      correlationId: context.correlationId,
    }
  )
}

function trustedObjectCleanup(
  plan: UploadCleanupPlan,
  planDigest = plan.planDigest
): UploadCleanupResult {
  return Object.freeze({
    planDigest,
    adapterId: "trusted-object-cleanup",
    adapterVersion: "v1",
    objectOutcomes: Object.freeze(
      plan.targets.map((target) =>
        Object.freeze({
          manifestDigest: target.manifestDigest,
          role: target.role,
          variant: target.variant,
          outcome: "DELETED" as const,
          evidenceDigest: SOURCE_CHECKSUM,
        })
      )
    ),
    cacheCleanup: Object.freeze({
      outcome: "DELETED" as const,
      evidenceDigest: PRIVATE_CHECKSUM,
    }),
    deliveryReferenceCleanup: Object.freeze({
      outcome: "DELETED" as const,
      evidenceDigest: PUBLIC_CHECKSUM,
    }),
    completionEvidenceDigest: PROVIDER_EVENT_DIGEST,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  runtimeMocks.fenceUploadRuntimeAuthority.mockResolvedValue(true)
  runtimeMocks.nowMs = NOW_MS
  runtimeMocks.runtimeAvailable = true
  runtimeMocks.parentVersion = 1
  runtimeMocks.retentionPeriodMs = 1
  runtimeMocks.deliveryAuthorizationTtlMs = 30_000
  const source = sourceManifest()
  runtimeMocks.uploadServerNow.mockImplementation(
    () => new Date(runtimeMocks.nowMs)
  )
  runtimeMocks.resolveUploadRuntime.mockImplementation(async () =>
    runtimeMocks.runtimeAvailable
      ? createUploadRuntimeAuthority({
          actorUserId: TEST_OWNER_ID,
          ownerUserId: TEST_OWNER_ID,
          parentVersion: runtimeMocks.parentVersion,
          retentionPeriodMs: runtimeMocks.retentionPeriodMs,
          deliveryAuthorizationTtlMs: runtimeMocks.deliveryAuthorizationTtlMs,
        })
      : null
  )
  runtimeMocks.resolveVerifiedUploadSource.mockImplementation(
    async (
      _upload: UploadRecord,
      bindingOperationId: string
    ): Promise<UploadVerifiedSourceResult> =>
      Object.freeze({ bindingOperationId, manifest: source })
  )
  runtimeMocks.resolveUploadScanDirective.mockResolvedValue(
    Object.freeze({
      scanPolicyId: "malware-policy",
      scanPolicyVersion: "v1",
      providerCode: "TEST_SCANNER",
      maximumLeaseMs: 30_000,
    })
  )
  runtimeMocks.resolveUploadDecisionDirective.mockResolvedValue(
    Object.freeze({
      source: "SCANNER",
      providerCode: "TEST_SCANNER",
      policyId: "malware-policy",
      policyVersion: "v1",
      publicReasonCode: "UPLOAD_PENDING",
      internalReasonCode: "SCAN_SAFE",
      evidenceRef: "evidence.scan",
    })
  )
  runtimeMocks.resolveUploadFinalization.mockImplementation(
    async (
      _upload: UploadRecord,
      operationId: string
    ): Promise<UploadFinalizationResult> =>
      Object.freeze({ operationId, targetSet: finalizedTargetSet(source) })
  )
  runtimeMocks.resolveUploadDeliveryRequester.mockImplementation(
    async (
      _upload: UploadRecord,
      candidate: Readonly<{ referenceId: string; mode: string }>,
      context: RepositoryContext
    ) => ownerRequester(candidate, context)
  )
  runtimeMocks.resolveUploadHoldDirective.mockImplementation(
    async (
      _upload: UploadRecord,
      candidate: Readonly<{
        holdId: string
        holdType: "LEGAL"
        reasonCode: string
      }>
    ) =>
      Object.freeze({
        ...candidate,
        sourceType: "SYSTEM" as const,
        sourceIdentity: "trusted-delivery-test-hold",
        blocksDelivery: true,
        blocksDeletion: true as const,
      })
  )
  runtimeMocks.runUploadCleanup.mockResolvedValue(null)
})

describe("upload delivery authority", () => {
  it("does not treat P3.2D derivative completion as publication authority", () => {
    expect(
      projectGovernanceDimensions({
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
    ).toMatchObject({ derivativesReady: true, publicationReady: false })
  })

  it("resolves an exact active-reference target and consumes opaque authority once", async () => {
    const fixture = await createFinalizedFixture({ suffix: "happy" })
    const authorization = await issuePrivateAuthorization(fixture)

    expect(Object.keys(authorization)).toEqual([])
    expect(Object.isFrozen(authorization)).toBe(true)
    expect(repositoryValue(await consume(fixture, authorization))).toEqual({
      uploadId: fixture.uploadId,
      role: "PRIVATE_FINAL",
      variant: "PRIMARY",
      storageProvider: "TEST_FAKE",
      bucketCode: "private_finalized",
      objectKey: "private/avatar.png",
      objectVersion: "v1",
      manifestDigest: expect.stringMatching(/^[a-f0-9]{64}$/u),
    })
    expectRepositoryFailure(await consume(fixture, authorization), "FORBIDDEN")
    expectRepositoryFailure(
      await consume(fixture, Object.freeze({})),
      "FORBIDDEN"
    )
    expect(fixture.harness.documents("audit_events").at(-1)).toMatchObject({
      actionCode: "upload.delivery.consumed",
      beforeState: "FINALIZED",
      afterState: "FINALIZED",
      beforeVersion: fixture.uploadVersion,
      afterVersion: fixture.uploadVersion + 1,
    })
  })

  it("rolls the delivery fence back when mandatory consumption audit fails", async () => {
    const fixture = await createFinalizedFixture({ suffix: "consume_audit" })
    const authorization = await issuePrivateAuthorization(fixture)
    const rootBefore = fixture.harness.documents("uploads")
    const auditBefore = fixture.harness.documents("audit_events")
    fixture.harness.failNext("audit_events", "insertOne")

    expectRepositoryFailure(await consume(fixture, authorization), "UNAVAILABLE")
    expect(fixture.harness.documents("uploads")).toEqual(rootBefore)
    expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
    expectRepositoryFailure(await consume(fixture, authorization), "FORBIDDEN")
  })

  it("persists no delivery mutation when the final authority fence denies or throws", async () => {
    for (const behavior of ["deny", "throw"] as const) {
      const fixture = await createFinalizedFixture({
        suffix: `consume_fence_${behavior}`,
      })
      const authorization = await issuePrivateAuthorization(fixture)
      const rootBefore = fixture.harness.documents("uploads")
      const auditBefore = fixture.harness.documents("audit_events")
      if (behavior === "deny") {
        runtimeMocks.fenceUploadRuntimeAuthority.mockResolvedValueOnce(false)
      } else {
        runtimeMocks.fenceUploadRuntimeAuthority.mockRejectedValueOnce(
          new Error("synthetic fence outage")
        )
      }

      expectRepositoryFailure(await consume(fixture, authorization), "FORBIDDEN")
      expect(fixture.harness.documents("uploads")).toEqual(rootBefore)
      expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
    }
  })

  it("denies unreferenced, detached, and cross-upload references", async () => {
    const unreferenced = await createFinalizedFixture({
      suffix: "unreferenced",
      attachReference: false,
    })
    expectRepositoryFailure(
      await unreferenced.coordinator.resolveAuthorizedUploadDelivery(
        unreferenced.context,
        {
          uploadId: unreferenced.uploadId,
          referenceId: REFERENCE_A,
          mode: "OWNER_PRIVATE",
          role: "PRIVATE_FINAL",
          variant: "PRIMARY",
        }
      ),
      "FORBIDDEN"
    )

    const detached = await createFinalizedFixture({ suffix: "detached" })
    const authorization = await issuePrivateAuthorization(detached)
    transactionValue(
      await detached.coordinator.detachUploadReference(detached.context, {
        uploadId: detached.uploadId,
        expectedUploadVersion: detached.uploadVersion,
        referenceId: REFERENCE_A,
        expectedReferenceVersion: 1,
        idempotencyKey: "delivery-detach-reference",
      })
    )
    expectRepositoryFailure(await consume(detached, authorization), "FORBIDDEN")
    expectRepositoryFailure(
      await detached.coordinator.resolveAuthorizedUploadDelivery(
        detached.context,
        privateDeliveryCommand(detached)
      ),
      "FORBIDDEN"
    )

    const first = await createFinalizedFixture({
      suffix: "cross_upload_a",
      referenceId: REFERENCE_A,
    })
    expectRepositoryFailure(
      await first.coordinator.resolveAuthorizedUploadDelivery(first.context, {
        ...privateDeliveryCommand(first),
        referenceId: REFERENCE_B,
      }),
      "FORBIDDEN"
    )
  })

  it("denies cross-owner, wrong, mutable-invalid, and non-exact requester authority", async () => {
    const fixture = await createFinalizedFixture({ suffix: "requester_deny" })
    const otherContext = uploadTestContext(TEST_OTHER_USER_ID, "cross_owner")
    expectRepositoryFailure(
      await fixture.coordinator.resolveAuthorizedUploadDelivery(
        otherContext,
        privateDeliveryCommand(fixture)
      ),
      "FORBIDDEN"
    )

    runtimeMocks.resolveUploadDeliveryRequester.mockResolvedValueOnce(
      Object.freeze({
        requesterType: "PARTICIPANT",
        requesterIdentity: fixture.context.actorUserId,
        eligibleReferenceId: fixture.referenceId,
        eligibleReferenceVersion: 1,
        mode: "OWNER_PRIVATE",
      })
    )
    expectRepositoryFailure(
      await fixture.coordinator.resolveAuthorizedUploadDelivery(
        fixture.context,
        privateDeliveryCommand(fixture)
      ),
      "FORBIDDEN"
    )

    runtimeMocks.resolveUploadDeliveryRequester.mockResolvedValueOnce({
      requesterType: "OWNER",
      requesterIdentity: fixture.context.actorUserId,
      eligibleReferenceId: fixture.referenceId,
      eligibleReferenceVersion: 1,
      mode: "OWNER_PRIVATE",
      unexpectedAuthority: true,
    })
    expectRepositoryFailure(
      await fixture.coordinator.resolveAuthorizedUploadDelivery(
        fixture.context,
        privateDeliveryCommand(fixture)
      ),
      "FORBIDDEN"
    )

    runtimeMocks.resolveUploadDeliveryRequester.mockResolvedValueOnce(
      Object.freeze({
        requesterType: "OWNER",
        requesterIdentity: fixture.context.actorUserId,
        eligibleReferenceId: fixture.referenceId,
        eligibleReferenceVersion: 2,
        mode: "OWNER_PRIVATE",
      })
    )
    expectRepositoryFailure(
      await fixture.coordinator.resolveAuthorizedUploadDelivery(
        fixture.context,
        privateDeliveryCommand(fixture)
      ),
      "FORBIDDEN"
    )
  })

  it("binds consumption to request and correlation and burns failed use", async () => {
    const fixture = await createFinalizedFixture({ suffix: "request_bound" })
    const authorization = await issuePrivateAuthorization(fixture)

    expectRepositoryFailure(
      await fixture.coordinator.consumeAuthorizedUploadDelivery(
        fixture.context,
        authorization,
        {
          requestId: "req_wrong",
          correlationId: fixture.context.correlationId,
        }
      ),
      "FORBIDDEN"
    )
    expectRepositoryFailure(await consume(fixture, authorization), "FORBIDDEN")
  })

  it("authorizes positive participant and internal-review delegated delivery", async () => {
    for (const mode of ["PARTICIPANT_PRIVATE", "INTERNAL_REVIEW"] as const) {
      const fixture = await createFinalizedFixture({
        suffix: `delegated_${mode.toLowerCase()}`,
      })
      const context = uploadTestContext(
        TEST_OTHER_USER_ID,
        `delegated_${mode.toLowerCase()}`
      )
      runtimeMocks.resolveUploadDeliveryRequester.mockImplementation(
        async (
          _upload: UploadRecord,
          candidate: Readonly<{ referenceId: string; mode: string }>
        ) =>
          Object.freeze({
            requesterType:
              mode === "PARTICIPANT_PRIVATE"
                ? ("PARTICIPANT" as const)
                : ("INTERNAL_REVIEW" as const),
            requesterIdentity:
              mode === "PARTICIPANT_PRIVATE"
                ? context.actorUserId
                : "trusted-internal-review",
            eligibleReferenceId: candidate.referenceId,
            eligibleReferenceVersion: 1,
            mode,
          })
      )
      const authorization = repositoryValue(
        await fixture.coordinator.resolveAuthorizedUploadDelivery(context, {
          uploadId: fixture.uploadId,
          referenceId: fixture.referenceId!,
          mode,
          role: "PRIVATE_FINAL",
          variant: "PRIMARY",
        })
      )
      expect(
        repositoryValue(await consume(fixture, authorization, context))
      ).toMatchObject({
        uploadId: fixture.uploadId,
        role: "PRIVATE_FINAL",
        variant: "PRIMARY",
        objectKey: "private/avatar.png",
      })
      expect(fixture.harness.documents("audit_events").at(-1)).toMatchObject({
        actionCode: "upload.delivery.consumed",
        ownerUserId: TEST_OWNER_ID,
        actorType: "delegate",
        actorId: context.actorUserId,
      })
    }
  })

  it("linearizes consumption after a suspended requester recheck", async () => {
    const fixture = await createFinalizedFixture({ suffix: "consume_race" })
    const authorization = await issuePrivateAuthorization(fixture)
    let release!: () => void
    let entered!: () => void
    const suspended = new Promise<void>((resolve) => {
      release = resolve
    })
    const requesterEntered = new Promise<void>((resolve) => {
      entered = resolve
    })
    runtimeMocks.resolveUploadDeliveryRequester.mockImplementationOnce(
      async (
        _upload: UploadRecord,
        candidate: Readonly<{ referenceId: string; mode: string }>,
        context: RepositoryContext
      ) => {
        entered()
        await suspended
        return ownerRequester(candidate, context)
      }
    )

    const pending = consume(fixture, authorization)
    await requesterEntered
    const root = fixture.harness.documents("uploads")[0]!
    fixture.harness.replace("uploads", fixture.uploadId, {
      ...root,
      version: (root.version as number) + 1,
    })
    release()

    expectRepositoryFailure(await pending, "FORBIDDEN")
  })

  it("uses only server time and expires authority at the exact TTL", async () => {
    const fixture = await createFinalizedFixture({ suffix: "expiry" })
    const commandWithOldTime = {
      ...privateDeliveryCommand(fixture),
      issuedAtMs: 0,
      expiresAtMs: Number.MAX_SAFE_INTEGER,
    }
    expectRepositoryFailure(
      await fixture.coordinator.resolveAuthorizedUploadDelivery(
        fixture.context,
        commandWithOldTime
      ),
      "VALIDATION_FAILED"
    )

    const authorization = await issuePrivateAuthorization(fixture)
    runtimeMocks.nowMs += runtimeMocks.deliveryAuthorizationTtlMs
    expectRepositoryFailure(await consume(fixture, authorization), "FORBIDDEN")
  })

  it("copies requester facts before authorization and ignores later source mutation", async () => {
    const fixture = await createFinalizedFixture({
      suffix: "mutable_requester",
    })
    const mutableRequester = {
      requesterType: "OWNER" as const,
      requesterIdentity: fixture.context.actorUserId as string | null,
      eligibleReferenceId: fixture.referenceId!,
      eligibleReferenceVersion: 1,
      mode: "OWNER_PRIVATE" as const,
    }
    runtimeMocks.resolveUploadDeliveryRequester.mockResolvedValueOnce(
      mutableRequester
    )
    const authorization = await issuePrivateAuthorization(fixture)

    mutableRequester.requesterIdentity = TEST_OTHER_USER_ID
    mutableRequester.eligibleReferenceVersion = 99
    expect(
      repositoryValue(await consume(fixture, authorization))
    ).toMatchObject({
      uploadId: fixture.uploadId,
      role: "PRIVATE_FINAL",
      variant: "PRIMARY",
    })
  })

  it("enforces private/public role separation and exact finalized target selection", async () => {
    const privateFixture = await createFinalizedFixture({
      suffix: "private_role",
    })
    expectRepositoryFailure(
      await privateFixture.coordinator.resolveAuthorizedUploadDelivery(
        privateFixture.context,
        {
          ...privateDeliveryCommand(privateFixture),
          role: "PUBLIC_DERIVATIVE",
          variant: "PREVIEW",
        }
      ),
      "FORBIDDEN"
    )
    expectRepositoryFailure(
      await privateFixture.coordinator.resolveAuthorizedUploadDelivery(
        privateFixture.context,
        { ...privateDeliveryCommand(privateFixture), variant: "PREVIEW" }
      ),
      "NOT_FOUND"
    )

    const publicFixture = await createFinalizedFixture({
      suffix: "public_role",
      referenceType: "PUBLIC_BINDING",
    })
    runtimeMocks.resolveUploadDeliveryRequester.mockImplementation(
      async (
        _upload: UploadRecord,
        candidate: Readonly<{ referenceId: string; mode: string }>
      ) =>
        Object.freeze({
          requesterType: "ANONYMOUS" as const,
          requesterIdentity: null,
          eligibleReferenceId: candidate.referenceId,
          eligibleReferenceVersion: 1,
          mode: candidate.mode,
        })
    )
    const publicAuthorization = repositoryValue(
      await publicFixture.coordinator.resolveAuthorizedUploadDelivery(
        publicFixture.context,
        {
          uploadId: publicFixture.uploadId,
          referenceId: publicFixture.referenceId!,
          mode: "PUBLIC_DERIVATIVE",
          role: "PUBLIC_DERIVATIVE",
          variant: "PREVIEW",
        }
      )
    )
    expect(
      repositoryValue(await consume(publicFixture, publicAuthorization))
    ).toMatchObject({
      role: "PUBLIC_DERIVATIVE",
      variant: "PREVIEW",
      bucketCode: "public_derivative",
      objectKey: "public/avatar-preview.png",
    })
    expectRepositoryFailure(
      await publicFixture.coordinator.resolveAuthorizedUploadDelivery(
        publicFixture.context,
        {
          uploadId: publicFixture.uploadId,
          referenceId: publicFixture.referenceId!,
          mode: "PUBLIC_DERIVATIVE",
          role: "PUBLIC_DERIVATIVE",
          variant: "THUMBNAIL",
        }
      ),
      "NOT_FOUND"
    )
  })

  it("invalidates issued authority after a delivery-blocking hold change", async () => {
    const fixture = await createFinalizedFixture({ suffix: "hold_change" })
    const authorization = await issuePrivateAuthorization(fixture)
    const held = transactionValue(
      await fixture.coordinator.applyUploadHold(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: fixture.uploadVersion,
        holdId: HOLD_A,
        holdType: "LEGAL",
        reasonCode: "LEGAL_REVIEW",
        idempotencyKey: "delivery-blocking-hold",
      })
    )

    expect(held.holdEpoch).toBe(1)
    expectRepositoryFailure(await consume(fixture, authorization), "FORBIDDEN")
    expectRepositoryFailure(
      await fixture.coordinator.resolveAuthorizedUploadDelivery(
        fixture.context,
        privateDeliveryCommand(fixture)
      ),
      "STATE_CONFLICT"
    )
  })

  it("fails closed when runtime, parent, or retention authority changes", async () => {
    for (const authorityChange of [
      "runtime-disabled",
      "parent-version",
      "retention-policy",
    ] as const) {
      const fixture = await createFinalizedFixture({
        suffix: authorityChange.replace("-", "_"),
      })
      const authorization = await issuePrivateAuthorization(fixture)
      if (authorityChange === "runtime-disabled") {
        runtimeMocks.runtimeAvailable = false
      } else if (authorityChange === "parent-version") {
        runtimeMocks.parentVersion = 2
      } else {
        runtimeMocks.retentionPeriodMs = 2
      }

      expectRepositoryFailure(
        await consume(fixture, authorization),
        "FORBIDDEN"
      )

      runtimeMocks.runtimeAvailable = true
      runtimeMocks.parentVersion = 1
      runtimeMocks.retentionPeriodMs = 1
    }

    const fixture = await createFinalizedFixture({
      suffix: "disabled_at_issue",
    })
    runtimeMocks.runtimeAvailable = false
    expectRepositoryFailure(
      await fixture.coordinator.resolveAuthorizedUploadDelivery(
        fixture.context,
        privateDeliveryCommand(fixture)
      ),
      "STATE_CONFLICT"
    )
  })

  it("rejects stale root, source, target-set, governance, and retention facts", async () => {
    const mutations: readonly Readonly<{
      name: string
      apply(document: Record<string, unknown>): Record<string, unknown>
    }>[] = [
      {
        name: "root-version",
        apply: (document) => ({
          ...document,
          version: (document.version as number) + 1,
        }),
      },
      {
        name: "source",
        apply: (document) => ({
          ...document,
          sourceManifest: {
            ...(document.sourceManifest as Record<string, unknown>),
            manifestDigest: TAMPER_DIGEST,
          },
        }),
      },
      {
        name: "target-set",
        apply: (document) => ({
          ...document,
          targetSet: {
            ...(document.targetSet as Record<string, unknown>),
            targetSetDigest: TAMPER_DIGEST,
          },
        }),
      },
      {
        name: "governance",
        apply: (document) => ({
          ...document,
          governanceSealStatus: "STALE",
        }),
      },
      {
        name: "retention",
        apply: (document) => ({
          ...document,
          retentionPolicyDigest: TAMPER_DIGEST,
        }),
      },
    ]

    for (const mutation of mutations) {
      const fixture = await createFinalizedFixture({
        suffix: `stale_${mutation.name.replace("-", "_")}`,
      })
      const authorization = await issuePrivateAuthorization(fixture)
      const stored = fixture.harness.documents("uploads")[0]
      fixture.harness.replace(
        "uploads",
        fixture.uploadId,
        mutation.apply(stored)
      )

      expectRepositoryFailure(
        await consume(fixture, authorization),
        "FORBIDDEN"
      )
    }
  })

  it("deletes object-backed lineage from a complete locator and cleanup plan", async () => {
    const fixture = await createFinalizedFixture({ suffix: "object_cleanup" })
    const detached = transactionValue(
      await fixture.coordinator.detachUploadReference(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: fixture.uploadVersion,
        referenceId: fixture.referenceId!,
        expectedReferenceVersion: 1,
        idempotencyKey: "object-cleanup-detach-reference",
      })
    )
    runtimeMocks.nowMs += 1
    const pending = transactionValue(
      await fixture.coordinator.beginUploadDeletion(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: detached.uploadVersion,
      })
    )
    let capturedPlan: UploadCleanupPlan | undefined
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => {
        capturedPlan = plan
        return trustedObjectCleanup(plan)
      }
    )
    const completed = transactionValue(
      await fixture.coordinator.completeUploadDeletion(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: pending.version,
        deletionOperationId: DELETION_OPERATION_ID,
        idempotencyKey: "complete-object-backed-cleanup",
      })
    )
    expect(capturedPlan).toBeDefined()
    expect(capturedPlan!.targets).toEqual([
      expect.objectContaining({
        role: "SOURCE",
        variant: null,
        storageProvider: "TEST_FAKE",
        bucketCode: "quarantine",
        objectKey: "quarantine/avatar.png",
        objectVersion: "v1",
      }),
      expect.objectContaining({
        role: "PRIVATE_FINAL",
        variant: "PRIMARY",
        storageProvider: "TEST_FAKE",
        bucketCode: "private_finalized",
        objectKey: "private/avatar.png",
        objectVersion: "v1",
      }),
      expect.objectContaining({
        role: "PUBLIC_DERIVATIVE",
        variant: "PREVIEW",
        storageProvider: "TEST_FAKE",
        bucketCode: "public_derivative",
        objectKey: "public/avatar-preview.png",
        objectVersion: "v1",
      }),
    ])
    expect(capturedPlan!.cacheTargets).toEqual([
      expect.objectContaining({
        manifestDigest: expect.stringMatching(/^[a-f0-9]{64}$/u),
        objectKey: "public/avatar-preview.png",
        objectVersion: "v1",
      }),
    ])
    expect(capturedPlan!.deliveryReferences).toEqual([
      expect.objectContaining({
        referenceId: fixture.referenceId,
        state: "DETACHED",
        version: 2,
      }),
    ])
    expect(completed).toMatchObject({ uploadVersion: pending.version + 1 })
    expect(fixture.harness.documents("upload_deletion_receipts")).toHaveLength(1)

    const originalReceiptDocument = fixture.harness.documents(
      "upload_deletion_receipts"
    )[0]!
    const receipt = mapUploadDeletionReceiptDocumentToRecord(
      originalReceiptDocument
    )
    expect(receipt).toMatchObject({
      sourceManifestDigest: sourceManifest().manifestDigest,
      targetSetDigest: finalizedTargetSet().targetSetDigest,
      targetCount: 2,
    })
    expect(receipt.objectOutcomes.map((outcome) => outcome.role)).toEqual([
      "SOURCE",
      "PRIVATE_FINAL",
      "PUBLIC_DERIVATIVE",
    ])
    const { receiptDigest: ignoredReceiptDigest, ...receiptFacts } = receipt
    void ignoredReceiptDigest
    const substitutedFacts = Object.freeze({
      ...receiptFacts,
      targetSetDigest: TAMPER_DIGEST,
    })
    fixture.harness.replace(
      "upload_deletion_receipts",
      receipt.receiptId,
      mapUploadDeletionReceiptToDocument(
        Object.freeze({
          ...substitutedFacts,
          receiptDigest: digestUploadDeletionReceipt(substitutedFacts),
        })
      )
    )
    const deletedRoot = mapUploadDocumentToRecord(
      fixture.harness.documents("uploads")[0]
    )
    runtimeMocks.nowMs = deletedRoot.retention.purgeAfter!.getTime()
    expect(
      await fixture.coordinator.markUploadPurgeEligible(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: completed.uploadVersion,
      })
    ).toMatchObject({
      ok: false,
      failure: { code: "STATE_CONFLICT" },
    })
    fixture.harness.replace(
      "upload_deletion_receipts",
      receipt.receiptId,
      originalReceiptDocument
    )
    const armed = transactionValue(
      await fixture.coordinator.markUploadPurgeEligible(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: completed.uploadVersion,
      })
    )
    expect(armed).toMatchObject({ version: completed.uploadVersion + 1 })
    expect(
      mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
        .retention.purgeEligibleAt
    ).toEqual(new Date(runtimeMocks.nowMs))
  })

  it("rejects objectless delivery cleanup outcomes for object-backed detached-reference deletion", async () => {
    const fixture = await createFinalizedFixture({ suffix: "object_backed_negative" })
    const detached = transactionValue(
      await fixture.coordinator.detachUploadReference(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: fixture.uploadVersion,
        referenceId: fixture.referenceId!,
        expectedReferenceVersion: 1,
        idempotencyKey: "object-backed-negative-detach-reference",
      })
    )
    runtimeMocks.nowMs += 1
    const pending = transactionValue(
      await fixture.coordinator.beginUploadDeletion(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: detached.uploadVersion,
      })
    )
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) =>
        Object.freeze({
          planDigest: plan.planDigest,
          adapterId: "trusted-object-cleanup",
          adapterVersion: "v1",
          objectOutcomes: Object.freeze(
            plan.targets.map((target) =>
              Object.freeze({
                manifestDigest: target.manifestDigest,
                role: target.role,
                variant: target.variant,
                outcome: "DELETED" as const,
                evidenceDigest: SOURCE_CHECKSUM,
              })
            )
          ),
          cacheCleanup: Object.freeze({
            outcome: "DELETED" as const,
            evidenceDigest: PRIVATE_CHECKSUM,
          }),
          deliveryReferenceCleanup: Object.freeze({
            outcome: "NOT_APPLICABLE_BY_LIVE_ROOT" as const,
            evidenceDigest: PUBLIC_CHECKSUM,
          }),
          completionEvidenceDigest: PROVIDER_EVENT_DIGEST,
        })
    )

    expect(
      await fixture.coordinator.completeUploadDeletion(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: pending.version,
        deletionOperationId: DELETION_OPERATION_ID,
        idempotencyKey: "complete-object-backed-negative-cleanup",
      })
    ).toMatchObject({
      ok: false,
      failure: { code: "FEATURE_INACTIVE" },
    })
    expect(fixture.harness.documents("upload_deletion_receipts")).toEqual([])
    expect(
      mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
    ).toMatchObject({
      state: "DELETION_PENDING",
      sourceManifest: expect.objectContaining({
        manifestDigest: sourceManifest().manifestDigest,
      }),
    })
  })

  it("rejects cleanup evidence sealed to substituted locators or identities", async () => {
    const fixture = await createFinalizedFixture({
      suffix: "cleanup_plan_substitution",
    })
    const detached = transactionValue(
      await fixture.coordinator.detachUploadReference(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: fixture.uploadVersion,
        referenceId: fixture.referenceId!,
        expectedReferenceVersion: 1,
        idempotencyKey: "cleanup-substitution-detach-reference",
      })
    )
    runtimeMocks.nowMs += 1
    const pending = transactionValue(
      await fixture.coordinator.beginUploadDeletion(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: detached.uploadVersion,
      })
    )
    for (const mutation of ["locator", "reference"] as const) {
      runtimeMocks.runUploadCleanup.mockImplementationOnce(
        async (plan: UploadCleanupPlan) => {
          const { planDigest: ignored, ...facts } = plan
          void ignored
          const changed =
            mutation === "locator"
              ? {
                  ...facts,
                  targets: Object.freeze([
                    Object.freeze({
                      ...plan.targets[0]!,
                      objectKey: "quarantine/substituted.png",
                    }),
                    ...plan.targets.slice(1),
                  ]),
                }
              : {
                  ...facts,
                  deliveryReferences: Object.freeze([]),
                }
          return trustedObjectCleanup(
            plan,
            digestUploadDeletionPlan(Object.freeze(changed))
          )
        }
      )
      const outcome = await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        {
          uploadId: fixture.uploadId,
          expectedUploadVersion: pending.version,
          deletionOperationId: DELETION_OPERATION_ID,
          idempotencyKey: "reject-substituted-cleanup-plan",
        }
      )
      expect(outcome).toMatchObject({
        ok: false,
        failure: { code: "FEATURE_INACTIVE" },
      })
    }
    expect(fixture.harness.documents("upload_deletion_receipts")).toEqual([])
  })
})
