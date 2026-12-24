import type { MongoClient } from "mongodb"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { RequiredTransactionOutcome } from "@/lib/db/run-with-transaction"
import {
  evaluateUploadIndexPartialPredicate,
  INDEX_MANIFEST,
} from "@/lib/db/index-manifest"
import { PersistenceDocumentError } from "@/lib/db/repositories/service-persistence"
import {
  mapUploadDeletionReceiptDocumentToRecord,
  mapUploadDeletionReceiptToDocument,
} from "@/lib/db/repositories/upload-deletion-receipt-document"
import { mapUploadDocumentToRecord } from "@/lib/db/repositories/upload-document"
import { mapUploadReferenceDocumentToRecord } from "@/lib/db/repositories/upload-reference-document"
import {
  digestUploadDeletionReceipt,
  digestUploadNoSourceProof,
} from "@/lib/uploads/canonical"
import { createUploadCoordinator } from "@/lib/uploads/coordinator"
import type {
  UploadCleanupPlan,
  UploadCleanupResult,
  ResolveUploadRuntimeInput,
} from "@/lib/uploads/runtime-boundary"
import {
  createUploadRuntimeAuthority,
  createUploadTestHarness,
  TEST_OTHER_USER_ID,
  TEST_OWNER_ID,
  TEST_PARENT_ID,
  uploadTestContext,
} from "@/tests/unit/db/upload-test-harness"

const runtimeMocks = vi.hoisted(() => ({
  nowMs: Date.parse("2026-08-24T00:00:10.000Z"),
  uploadServerNow: vi.fn(),
  fenceUploadRuntimeAuthority: vi.fn(),
  resolveUploadRuntime: vi.fn(),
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
    resolveUploadHoldDirective: runtimeMocks.resolveUploadHoldDirective,
    runUploadCleanup: runtimeMocks.runUploadCleanup,
  }
})

const DELETION_OPERATION_ID = "44444444-4444-4444-8444-444444444444"
const CHANGED_DELETION_OPERATION_ID = "55555555-5555-4555-8555-555555555555"
const REFERENCE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
const HOLD_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"
const DIGEST_A = "a".repeat(64)
const DIGEST_B = "b".repeat(64)
const DIGEST_C = "c".repeat(64)

type TerminalState = "REJECTED" | "EXPIRED"

function success<T>(outcome: RequiredTransactionOutcome<T>): T {
  if (!outcome.ok) {
    throw new Error(
      `Expected transaction success, received ${JSON.stringify(outcome)}`
    )
  }
  return outcome.value
}

function expectBusinessFailure(
  outcome: RequiredTransactionOutcome<unknown>,
  repositoryCode: string
): void {
  expect(outcome.ok).toBe(false)
  if (outcome.ok) throw new Error("Expected a rejected business operation")
  expect(outcome).toMatchObject({
    code: "BUSINESS_OPERATION_REJECTED",
    mayHaveCommitted: false,
    retryBusinessCommand: false,
    failure: { code: repositoryCode },
  })
}

function trustedObjectlessCleanup(
  plan: UploadCleanupPlan
): UploadCleanupResult {
  expect(plan).toMatchObject({
    sourceManifestDigest: null,
    targets: [],
    activeReferenceCount: 0,
    activeHoldCount: 0,
  })
  return Object.freeze({
    planDigest: plan.planDigest,
    adapterId: "trusted-test-cleanup",
    adapterVersion: "v1",
    objectOutcomes: Object.freeze([]),
    cacheCleanup: Object.freeze({
      outcome: "NOT_APPLICABLE_BY_LIVE_ROOT" as const,
      evidenceDigest: DIGEST_A,
    }),
    deliveryReferenceCleanup: Object.freeze({
      outcome: "NOT_APPLICABLE_BY_LIVE_ROOT" as const,
      evidenceDigest: DIGEST_B,
    }),
    completionEvidenceDigest: DIGEST_C,
  })
}

function deletionCommand(
  uploadId: string,
  expectedUploadVersion: number,
  overrides?: Readonly<{
    deletionOperationId?: string
    idempotencyKey?: string
  }>
) {
  return Object.freeze({
    uploadId,
    expectedUploadVersion,
    deletionOperationId:
      overrides?.deletionOperationId ?? DELETION_OPERATION_ID,
    idempotencyKey: overrides?.idempotencyKey ?? "delete-objectless-upload",
  })
}

async function createTerminalFixture(
  terminalState: TerminalState,
  transactionOrder?: string[]
) {
  const harness = createUploadTestHarness()
  const client = transactionOrder
    ? ({
        startSession() {
          transactionOrder.push("startSession")
          return harness.client.startSession()
        },
      } as MongoClient)
    : harness.client
  const coordinator = createUploadCoordinator({ client, db: harness.db })
  const context = uploadTestContext(
    TEST_OWNER_ID,
    `delete_${terminalState.toLowerCase()}`
  )
  const created = success(
    await coordinator.createUploadIntent(context, {
      idempotencyKey: `intent-delete-${terminalState.toLowerCase()}`,
      purpose: "avatar",
      parentType: "account_profile",
      parentId: TEST_PARENT_ID,
      filename: "avatar.png",
      declaredMimeType: "image/png",
      declaredSizeBytes: 128,
    })
  )

  let terminalVersion: number
  if (terminalState === "REJECTED") {
    terminalVersion = success(
      await coordinator.rejectUpload(context, {
        uploadId: created.uploadId,
        expectedUploadVersion: created.version,
        reasonCode: "TEST_REJECTION",
      })
    ).version
  } else {
    runtimeMocks.nowMs += 2
    terminalVersion = success(
      await coordinator.expireUpload(context, {
        uploadId: created.uploadId,
        expectedUploadVersion: created.version,
      })
    ).version
  }
  runtimeMocks.nowMs += 2

  return {
    harness,
    coordinator,
    context,
    uploadId: created.uploadId,
    terminalVersion,
  }
}

async function createPendingFixture(
  terminalState: TerminalState = "REJECTED",
  transactionOrder?: string[]
) {
  const fixture = await createTerminalFixture(terminalState, transactionOrder)
  const pending = success(
    await fixture.coordinator.beginUploadDeletion(fixture.context, {
      uploadId: fixture.uploadId,
      expectedUploadVersion: fixture.terminalVersion,
    })
  )
  return { ...fixture, pendingVersion: pending.version }
}

async function createObjectlessDetachedPendingFixture(
  terminalState: TerminalState
) {
  const harness = createUploadTestHarness()
  const coordinator = createUploadCoordinator({
    client: harness.client,
    db: harness.db,
  })
  const context = uploadTestContext(
    TEST_OWNER_ID,
    `objectless_detached_${terminalState.toLowerCase()}`
  )
  const created = success(
    await coordinator.createUploadIntent(context, {
      idempotencyKey: `intent-objectless-detached-${terminalState.toLowerCase()}`,
      purpose: "avatar",
      parentType: "account_profile",
      parentId: TEST_PARENT_ID,
      filename: "avatar.png",
      declaredMimeType: "image/png",
      declaredSizeBytes: 128,
    })
  )
  const attached = success(
    await coordinator.attachUploadReference(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: created.version,
      referenceId: REFERENCE_ID,
      referenceType: "PARENT_BINDING",
      resourceVersion: 1,
      idempotencyKey: `attach-objectless-${terminalState.toLowerCase()}`,
    })
  )
  const detached = success(
    await coordinator.detachUploadReference(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: attached.uploadVersion,
      referenceId: REFERENCE_ID,
      expectedReferenceVersion: 1,
      idempotencyKey: `detach-objectless-${terminalState.toLowerCase()}`,
    })
  )

  let terminalVersion: number
  if (terminalState === "REJECTED") {
    terminalVersion = success(
      await coordinator.rejectUpload(context, {
        uploadId: created.uploadId,
        expectedUploadVersion: detached.uploadVersion,
        reasonCode: "TEST_REJECTION",
      })
    ).version
  } else {
    runtimeMocks.nowMs += 2
    terminalVersion = success(
      await coordinator.expireUpload(context, {
        uploadId: created.uploadId,
        expectedUploadVersion: detached.uploadVersion,
      })
    ).version
  }
  runtimeMocks.nowMs += 2

  const pending = success(
    await coordinator.beginUploadDeletion(context, {
      uploadId: created.uploadId,
      expectedUploadVersion: terminalVersion,
    })
  )

  return {
    harness,
    coordinator,
    context,
    uploadId: created.uploadId,
    terminalVersion,
    pendingVersion: pending.version,
  }
}

function omitCleanupField(
  value: UploadCleanupResult,
  field: keyof UploadCleanupResult
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).filter(([candidate]) => candidate !== field)
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  runtimeMocks.fenceUploadRuntimeAuthority.mockResolvedValue(true)
  runtimeMocks.nowMs = Date.parse("2026-08-24T00:00:10.000Z")
  runtimeMocks.uploadServerNow.mockImplementation(
    () => new Date(runtimeMocks.nowMs)
  )
  runtimeMocks.resolveUploadRuntime.mockImplementation(
    async (input: ResolveUploadRuntimeInput) =>
      createUploadRuntimeAuthority({
        actorUserId: input.context.actorUserId,
        ownerUserId: TEST_OWNER_ID,
        retentionPeriodMs: 1,
        intentTtlMs: 1,
      })
  )
  runtimeMocks.resolveUploadHoldDirective.mockImplementation(
    async (
      _upload: unknown,
      candidate: Readonly<{
        holdId: string
        holdType:
          | "LEGAL"
          | "SECURITY"
          | "FRAUD"
          | "DISPUTE"
          | "FINANCIAL"
          | "ADMIN_REVIEW"
        reasonCode: string
      }>
    ) => ({
      ...candidate,
      sourceType: "SYSTEM" as const,
      sourceIdentity: "trusted-test-hold-authority",
      blocksDelivery: true,
      blocksDeletion: true as const,
    })
  )
  runtimeMocks.runUploadCleanup.mockResolvedValue(null)
})

describe("upload deletion coordinator", () => {
  it("calls the cleanup adapter before starting the completion transaction", async () => {
    const order: string[] = []
    const fixture = await createPendingFixture("REJECTED", order)
    order.length = 0
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => {
        order.push("cleanup")
        return trustedObjectlessCleanup(plan)
      }
    )

    const result = success(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion)
      )
    )

    expect(result.uploadVersion).toBe(fixture.pendingVersion + 1)
    expect(order).toEqual(["cleanup", "startSession"])
  })

  it("denies completion when the production cleanup seam yields null", async () => {
    const fixture = await createPendingFixture()
    const auditBefore = fixture.harness.documents("audit_events")

    const outcome = await fixture.coordinator.completeUploadDeletion(
      fixture.context,
      deletionCommand(fixture.uploadId, fixture.pendingVersion)
    )

    expectBusinessFailure(outcome, "FEATURE_INACTIVE")
    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(1)
    expect(fixture.harness.documents("upload_deletion_receipts")).toEqual([])
    expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
    expect(
      mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
    ).toMatchObject({
      state: "DELETION_PENDING",
      version: fixture.pendingVersion,
      deletionReceiptId: null,
      deletionReceiptDigest: null,
      retention: { deletionState: "deletion_pending", deletedAt: null },
    })
  })

  it("runs cleanup but commits nothing when the completion fence denies", async () => {
    const fixture = await createPendingFixture()
    const rootBefore = fixture.harness.documents("uploads")
    const auditBefore = fixture.harness.documents("audit_events")
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )
    runtimeMocks.fenceUploadRuntimeAuthority.mockResolvedValueOnce(false)

    expectBusinessFailure(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion, {
          idempotencyKey: "delete-completion-fence-denied",
        })
      ),
      "FEATURE_INACTIVE"
    )
    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(1)
    expect(fixture.harness.documents("upload_deletion_receipts")).toEqual([])
    expect(fixture.harness.documents("uploads")).toEqual(rootBefore)
    expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
  })

  for (const terminalState of ["REJECTED", "EXPIRED"] as const) {
    it(`commits an exact trusted objectless ${terminalState} tombstone`, async () => {
      const fixture = await createPendingFixture(terminalState)
      runtimeMocks.runUploadCleanup.mockImplementation(
        async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
      )

      const result = success(
        await fixture.coordinator.completeUploadDeletion(
          fixture.context,
          deletionCommand(fixture.uploadId, fixture.pendingVersion, {
            idempotencyKey: `delete-${terminalState.toLowerCase()}-upload`,
          })
        )
      )
      const root = mapUploadDocumentToRecord(
        fixture.harness.documents("uploads")[0]
      )
      const receipt = mapUploadDeletionReceiptDocumentToRecord(
        fixture.harness.documents("upload_deletion_receipts")[0]
      )

      expect(result).toEqual({
        receiptId: receipt.receiptId,
        uploadVersion: fixture.pendingVersion + 1,
      })
      expect(root).toMatchObject({
        state: "DELETED",
        version: fixture.pendingVersion + 1,
        deletionReceiptId: receipt.receiptId,
        deletionReceiptDigest: receipt.receiptDigest,
        retention: { deletionState: "deleted" },
      })
      expect(root.retention.deletedAt).toEqual(new Date(runtimeMocks.nowMs))
      expect(receipt).toMatchObject({
        uploadId: fixture.uploadId,
        deletionOperationId: DELETION_OPERATION_ID,
        rootVersion: fixture.pendingVersion,
        resultRootVersion: fixture.pendingVersion + 1,
        sourceManifestDigest: null,
        targetCount: 0,
        objectOutcomes: [],
        cacheCleanup: { outcome: "NOT_APPLICABLE_BY_LIVE_ROOT" },
        deliveryReferenceCleanup: {
          outcome: "NOT_APPLICABLE_BY_LIVE_ROOT",
        },
        cleanupAdapterId: "trusted-test-cleanup",
        cleanupAdapterVersion: "v1",
      })
      expect(receipt.noSourceProofDigest).toMatch(/^[a-f0-9]{64}$/u)
    })
  }

  for (const terminalState of ["REJECTED", "EXPIRED"] as const) {
    it(`commits objectless ${terminalState} tombstone with detached reference history`, async () => {
      const fixture = await createObjectlessDetachedPendingFixture(terminalState)
      let capturedPlan: UploadCleanupPlan | undefined
      runtimeMocks.runUploadCleanup.mockImplementation(
        async (plan: UploadCleanupPlan) => {
          capturedPlan = plan
          return trustedObjectlessCleanup(plan)
        }
      )

      const result = success(
        await fixture.coordinator.completeUploadDeletion(
          fixture.context,
          deletionCommand(fixture.uploadId, fixture.pendingVersion, {
            idempotencyKey: `delete-objectless-detached-${terminalState.toLowerCase()}`,
          })
        )
      )
      const root = mapUploadDocumentToRecord(
        fixture.harness.documents("uploads")[0]
      )
      const receipt = mapUploadDeletionReceiptDocumentToRecord(
        fixture.harness.documents("upload_deletion_receipts")[0]
      )
      const references = fixture.harness
        .documents("upload_references")
        .map(mapUploadReferenceDocumentToRecord)

      expect(capturedPlan).toMatchObject({
        sourceManifestDigest: null,
        targets: [],
        activeReferenceCount: 0,
      })
      expect(capturedPlan!.deliveryReferences).toEqual([
        expect.objectContaining({
          referenceId: REFERENCE_ID,
          state: "DETACHED",
        }),
      ])
      expect(result).toEqual({
        receiptId: receipt.receiptId,
        uploadVersion: fixture.pendingVersion + 1,
      })
      expect(root).toMatchObject({
        state: "DELETED",
        version: fixture.pendingVersion + 1,
        sourceManifest: null,
        activeReferenceCount: 0,
        deletionReceiptId: receipt.receiptId,
        deletionReceiptDigest: receipt.receiptDigest,
        retention: { deletionState: "deleted" },
      })
      expect(root.targetSet).toMatchObject({ targetCount: 0, targets: [] })
      expect(references).toEqual([
        expect.objectContaining({
          referenceId: REFERENCE_ID,
          state: "DETACHED",
        }),
      ])
      expect(receipt).toMatchObject({
        uploadId: fixture.uploadId,
        sourceManifestDigest: null,
        targetCount: 0,
        objectOutcomes: [],
        cacheCleanup: { outcome: "NOT_APPLICABLE_BY_LIVE_ROOT" },
        deliveryReferenceCleanup: {
          outcome: "NOT_APPLICABLE_BY_LIVE_ROOT",
        },
      })
      expect(fixture.harness.documents("audit_events").at(-1)).toMatchObject({
        actionCode: "upload.deletion.completed",
      })
    })
  }

  it("replays exact objectless detached-reference deletion without a second cleanup call", async () => {
    const fixture = await createObjectlessDetachedPendingFixture("REJECTED")
    const command = deletionCommand(fixture.uploadId, fixture.pendingVersion, {
      idempotencyKey: "delete-objectless-detached-replay",
    })
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )

    const original = await fixture.coordinator.completeUploadDeletion(
      fixture.context,
      command
    )
    const replay = await fixture.coordinator.completeUploadDeletion(
      fixture.context,
      command
    )

    expect(replay).toEqual(original)
    expect(original.ok).toBe(true)
    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(1)
    expect(fixture.harness.documents("upload_deletion_receipts")).toHaveLength(1)
    expect(fixture.harness.documents("audit_events").at(-1)).toMatchObject({
      actionCode: "upload.deletion.completed",
    })
  })

  it("converges objectless detached-reference deletion after a precommit audit failure", async () => {
    const fixture = await createObjectlessDetachedPendingFixture("REJECTED")
    const command = deletionCommand(fixture.uploadId, fixture.pendingVersion, {
      idempotencyKey: "delete-objectless-detached-precommit-retry",
    })
    const auditBefore = fixture.harness.documents("audit_events")
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )
    fixture.harness.failNext("audit_events", "insertOne")

    expectBusinessFailure(
      await fixture.coordinator.completeUploadDeletion(fixture.context, command),
      "UNAVAILABLE"
    )
    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(1)
    expect(fixture.harness.documents("upload_deletion_receipts")).toEqual([])
    expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)

    const retry = success(
      await fixture.coordinator.completeUploadDeletion(fixture.context, command)
    )
    const receipt = mapUploadDeletionReceiptDocumentToRecord(
      fixture.harness.documents("upload_deletion_receipts")[0]
    )

    expect(retry).toEqual({
      receiptId: receipt.receiptId,
      uploadVersion: fixture.pendingVersion + 1,
    })
    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(2)
    expect(receipt).toMatchObject({
      cacheCleanup: { outcome: "NOT_APPLICABLE_BY_LIVE_ROOT" },
      deliveryReferenceCleanup: {
        outcome: "NOT_APPLICABLE_BY_LIVE_ROOT",
      },
    })
    expect(
      mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
    ).toMatchObject({
      state: "DELETED",
      sourceManifest: null,
      activeReferenceCount: 0,
    })
  })

  it("denies objectless deletion while an active reference remains attached", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator({
      client: harness.client,
      db: harness.db,
    })
    const context = uploadTestContext(TEST_OWNER_ID, "objectless_active_ref")
    const created = success(
      await coordinator.createUploadIntent(context, {
        idempotencyKey: "intent-objectless-active-ref",
        purpose: "avatar",
        parentType: "account_profile",
        parentId: TEST_PARENT_ID,
        filename: "avatar.png",
        declaredMimeType: "image/png",
        declaredSizeBytes: 128,
      })
    )
    const attached = success(
      await coordinator.attachUploadReference(context, {
        uploadId: created.uploadId,
        expectedUploadVersion: created.version,
        referenceId: REFERENCE_ID,
        referenceType: "PARENT_BINDING",
        resourceVersion: 1,
        idempotencyKey: "attach-objectless-active-ref",
      })
    )
    const terminalVersion = success(
      await coordinator.rejectUpload(context, {
        uploadId: created.uploadId,
        expectedUploadVersion: attached.uploadVersion,
        reasonCode: "TEST_REJECTION",
      })
    ).version

    expectBusinessFailure(
      await coordinator.beginUploadDeletion(context, {
        uploadId: created.uploadId,
        expectedUploadVersion: terminalVersion,
      }),
      "STATE_CONFLICT"
    )
    expect(runtimeMocks.runUploadCleanup).not.toHaveBeenCalled()
    expect(
      mapUploadDocumentToRecord(harness.documents("uploads")[0])
    ).toMatchObject({
      state: "REJECTED",
      sourceManifest: null,
      activeReferenceCount: 1,
    })
  })

  it("rejects omitted, incomplete, and non-exact cleanup components", async () => {
    const fixture = await createPendingFixture()
    const command = deletionCommand(fixture.uploadId, fixture.pendingVersion)
    const malformedResults = [
      (plan: UploadCleanupPlan) =>
        omitCleanupField(trustedObjectlessCleanup(plan), "objectOutcomes"),
      (plan: UploadCleanupPlan) =>
        omitCleanupField(trustedObjectlessCleanup(plan), "cacheCleanup"),
      (plan: UploadCleanupPlan) => ({
        ...trustedObjectlessCleanup(plan),
        cacheCleanup: { outcome: "NOT_APPLICABLE_BY_LIVE_ROOT" },
      }),
      (plan: UploadCleanupPlan) =>
        omitCleanupField(
          trustedObjectlessCleanup(plan),
          "deliveryReferenceCleanup"
        ),
      (plan: UploadCleanupPlan) =>
        omitCleanupField(
          trustedObjectlessCleanup(plan),
          "completionEvidenceDigest"
        ),
      (plan: UploadCleanupPlan) => ({
        ...trustedObjectlessCleanup(plan),
        cacheCleanup: {
          ...trustedObjectlessCleanup(plan).cacheCleanup,
          unexpected: true,
        },
      }),
    ]

    for (const malformed of malformedResults) {
      runtimeMocks.runUploadCleanup.mockImplementationOnce(
        async (plan: UploadCleanupPlan) => malformed(plan)
      )
      expectBusinessFailure(
        await fixture.coordinator.completeUploadDeletion(
          fixture.context,
          command
        ),
        "FEATURE_INACTIVE"
      )
    }

    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(
      malformedResults.length
    )
    expect(fixture.harness.documents("upload_deletion_receipts")).toEqual([])
    expect(
      mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
    ).toMatchObject({
      state: "DELETION_PENDING",
      version: fixture.pendingVersion,
      deletionReceiptId: null,
    })
  })

  for (const blocker of ["reference", "hold"] as const) {
    it(`denies deletion while an active ${blocker} exists`, async () => {
      const fixture = await createTerminalFixture("REJECTED")
      let blockedVersion: number
      if (blocker === "reference") {
        blockedVersion = success(
          await fixture.coordinator.attachUploadReference(fixture.context, {
            uploadId: fixture.uploadId,
            expectedUploadVersion: fixture.terminalVersion,
            referenceId: REFERENCE_ID,
            referenceType: "PARENT_BINDING",
            resourceVersion: 1,
            idempotencyKey: "active-reference-before-delete",
          })
        ).uploadVersion
      } else {
        blockedVersion = success(
          await fixture.coordinator.applyUploadHold(fixture.context, {
            uploadId: fixture.uploadId,
            expectedUploadVersion: fixture.terminalVersion,
            holdId: HOLD_ID,
            holdType: "LEGAL",
            reasonCode: "LEGAL_REVIEW",
            idempotencyKey: "active-hold-before-delete",
          })
        ).uploadVersion
      }

      expectBusinessFailure(
        await fixture.coordinator.beginUploadDeletion(fixture.context, {
          uploadId: fixture.uploadId,
          expectedUploadVersion: blockedVersion,
        }),
        "STATE_CONFLICT"
      )
      expect(runtimeMocks.runUploadCleanup).not.toHaveBeenCalled()
      expect(
        mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
      ).toMatchObject({
        state: "REJECTED",
        activeReferenceCount: blocker === "reference" ? 1 : 0,
        activeHoldCount: blocker === "hold" ? 1 : 0,
      })
    })
  }

  it("denies cross-owner deletion and receipt replay", async () => {
    const fixture = await createTerminalFixture("REJECTED")
    const otherContext = uploadTestContext(TEST_OTHER_USER_ID, "cross_owner_delete")
    expectBusinessFailure(
      await fixture.coordinator.beginUploadDeletion(otherContext, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: fixture.terminalVersion,
      }),
      "FORBIDDEN"
    )
    const pending = success(
      await fixture.coordinator.beginUploadDeletion(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: fixture.terminalVersion,
      })
    )
    const command = deletionCommand(fixture.uploadId, pending.version, {
      idempotencyKey: "cross-owner-receipt-replay",
    })
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )
    expect(
      await fixture.coordinator.completeUploadDeletion(fixture.context, command)
    ).toMatchObject({ ok: true })
    expectBusinessFailure(
      await fixture.coordinator.completeUploadDeletion(otherContext, command),
      "IDEMPOTENCY_CONFLICT"
    )
    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(1)
  })

  it("rejects a wrong version before cleanup and a root made stale during cleanup", async () => {
    const fixture = await createPendingFixture()
    const auditBefore = fixture.harness.documents("audit_events")

    expectBusinessFailure(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion + 1, {
          idempotencyKey: "delete-wrong-root",
        })
      ),
      "VERSION_CONFLICT"
    )
    expect(runtimeMocks.runUploadCleanup).not.toHaveBeenCalled()

    runtimeMocks.runUploadCleanup.mockImplementationOnce(
      async (plan: UploadCleanupPlan) => {
        const stored = fixture.harness.documents("uploads")[0]
        fixture.harness.replace("uploads", fixture.uploadId, {
          ...stored,
          version: (stored.version as number) + 1,
        })
        return trustedObjectlessCleanup(plan)
      }
    )
    expectBusinessFailure(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion, {
          idempotencyKey: "delete-stale-root",
        })
      ),
      "VERSION_CONFLICT"
    )

    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(1)
    expect(fixture.harness.documents("upload_deletion_receipts")).toEqual([])
    expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
  })

  it("replays the exact receipt without a second adapter call and conflicts on changed replay", async () => {
    const fixture = await createPendingFixture()
    const command = deletionCommand(fixture.uploadId, fixture.pendingVersion, {
      idempotencyKey: "delete-replay-key",
    })
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )

    const original = await fixture.coordinator.completeUploadDeletion(
      fixture.context,
      command
    )
    const replay = await fixture.coordinator.completeUploadDeletion(
      fixture.context,
      command
    )
    const changed = await fixture.coordinator.completeUploadDeletion(
      fixture.context,
      deletionCommand(fixture.uploadId, fixture.pendingVersion, {
        deletionOperationId: CHANGED_DELETION_OPERATION_ID,
        idempotencyKey: "delete-replay-key",
      })
    )

    expect(replay).toEqual(original)
    expect(original.ok).toBe(true)
    expectBusinessFailure(changed, "IDEMPOTENCY_CONFLICT")
    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(1)
    expect(fixture.harness.documents("upload_deletion_receipts")).toHaveLength(
      1
    )
  })

  it("rolls back receipt, root, and audit together when deletion audit persistence fails", async () => {
    const fixture = await createPendingFixture()
    const rootBefore = fixture.harness.documents("uploads")
    const auditBefore = fixture.harness.documents("audit_events")
    fixture.harness.failNext("audit_events", "insertOne")
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )

    const outcome = await fixture.coordinator.completeUploadDeletion(
      fixture.context,
      deletionCommand(fixture.uploadId, fixture.pendingVersion, {
        idempotencyKey: "delete-audit-rollback",
      })
    )

    expectBusinessFailure(outcome, "UNAVAILABLE")
    expect(runtimeMocks.runUploadCleanup).toHaveBeenCalledTimes(1)
    expect(fixture.harness.documents("upload_deletion_receipts")).toEqual([])
    expect(fixture.harness.documents("uploads")).toEqual(rootBefore)
    expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
  })

  it("strictly parses a complete committed receipt and rejects incomplete stored receipts", async () => {
    const fixture = await createPendingFixture()
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )
    success(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion, {
          idempotencyKey: "delete-parser-fixture",
        })
      )
    )
    const document = fixture.harness.documents("upload_deletion_receipts")[0]

    expect(mapUploadDeletionReceiptDocumentToRecord(document)).toMatchObject({
      uploadId: fixture.uploadId,
      rootVersion: fixture.pendingVersion,
      resultRootVersion: fixture.pendingVersion + 1,
      cleanupAdapterId: "trusted-test-cleanup",
    })
    for (const field of [
      "objectOutcomes",
      "cacheCleanup",
      "deliveryReferenceCleanup",
      "completionEvidenceDigest",
      "commandDigest",
    ] as const) {
      const incomplete = { ...document }
      delete incomplete[field]
      expect(() =>
        mapUploadDeletionReceiptDocumentToRecord(incomplete)
      ).toThrow(PersistenceDocumentError)
    }
    expect(() =>
      mapUploadDeletionReceiptDocumentToRecord({
        ...document,
        cacheCleanup: {
          outcome: "NOT_APPLICABLE_BY_LIVE_ROOT",
        },
      })
    ).toThrow(PersistenceDocumentError)

    const deletedDocument = fixture.harness.documents("uploads")[0]!
    const purgeAfter = deletedDocument.purgeAfter as Date
    const beforeDeadline = new Date(purgeAfter.getTime() - 1)
    expect(() =>
      mapUploadDocumentToRecord({
        ...deletedDocument,
        purgeEligibleAt: beforeDeadline,
        updatedAt: beforeDeadline,
      })
    ).toThrow(PersistenceDocumentError)
    expect(() =>
      mapUploadDocumentToRecord({
        ...deletedDocument,
        purgeEligibleAt: new Date(purgeAfter.getTime()),
      })
    ).toThrow(PersistenceDocumentError)
  })

  it("arms root TTL only after fresh purge authority and the server deadline", async () => {
    const fixture = await createPendingFixture()
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )
    const deleted = success(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion, {
          idempotencyKey: "delete-before-purge-eligibility",
        })
      )
    )
    const ttl = INDEX_MANIFEST.find(
      (definition) => definition.name === "ttl_uploads_purge_eligible"
    )!
    const tombstone = fixture.harness.documents("uploads")[0]!
    const parsedTombstone = mapUploadDocumentToRecord(tombstone)
    expect(parsedTombstone.retention).toMatchObject({
      purgeAfter: new Date(runtimeMocks.nowMs + 86_400_000),
      purgeEligibleAt: null,
    })
    expect(evaluateUploadIndexPartialPredicate(ttl, tombstone)).toBe(false)

    expectBusinessFailure(
      await fixture.coordinator.markUploadPurgeEligible(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: deleted.uploadVersion,
      }),
      "STATE_CONFLICT"
    )

    runtimeMocks.nowMs = parsedTombstone.retention.purgeAfter!.getTime()
    const command = Object.freeze({
      uploadId: fixture.uploadId,
      expectedUploadVersion: deleted.uploadVersion,
    })
    const outcomes = await Promise.all([
      fixture.coordinator.markUploadPurgeEligible(fixture.context, command),
      fixture.coordinator.markUploadPurgeEligible(fixture.context, command),
    ])
    expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1)
    expect(outcomes.filter((outcome) => !outcome.ok)[0]).toMatchObject({
      failure: { code: "VERSION_CONFLICT" },
    })
    const armedDocument = fixture.harness.documents("uploads")[0]!
    const armed = mapUploadDocumentToRecord(armedDocument)
    expect(armed).toMatchObject({
      state: "DELETED",
      version: deleted.uploadVersion + 1,
      retention: {
        purgeAfter: new Date(runtimeMocks.nowMs),
        purgeEligibleAt: new Date(runtimeMocks.nowMs),
      },
    })
    expect(evaluateUploadIndexPartialPredicate(ttl, armedDocument)).toBe(true)
    expect(fixture.harness.documents("audit_events").at(-1)).toMatchObject({
      actionCode: "upload.purge.eligibility.recorded",
      beforeState: "DELETED",
      afterState: "DELETED",
      beforeVersion: deleted.uploadVersion,
      afterVersion: deleted.uploadVersion + 1,
    })
  })

  it("denies purge eligibility for missing receipt truth or drifted retention", async () => {
    for (const failure of ["receipt", "retention"] as const) {
      const fixture = await createPendingFixture()
      runtimeMocks.runUploadCleanup.mockImplementation(
        async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
      )
      const deleted = success(
        await fixture.coordinator.completeUploadDeletion(
          fixture.context,
          deletionCommand(fixture.uploadId, fixture.pendingVersion, {
            idempotencyKey: `delete-purge-${failure}`,
          })
        )
      )
      const root = mapUploadDocumentToRecord(
        fixture.harness.documents("uploads")[0]
      )
      runtimeMocks.nowMs = root.retention.purgeAfter!.getTime()
      if (failure === "receipt") {
        const receipt = fixture.harness.documents(
          "upload_deletion_receipts"
        )[0]!
        fixture.harness.replace(
          "upload_deletion_receipts",
          receipt._id as string,
          { ...receipt, _id: CHANGED_DELETION_OPERATION_ID }
        )
      } else {
        runtimeMocks.resolveUploadRuntime.mockImplementation(
          async (input: ResolveUploadRuntimeInput) =>
            createUploadRuntimeAuthority({
              actorUserId: input.context.actorUserId,
              ownerUserId: TEST_OWNER_ID,
              retentionPeriodMs: 2,
              intentTtlMs: 1,
            })
        )
      }

      expectBusinessFailure(
        await fixture.coordinator.markUploadPurgeEligible(fixture.context, {
          uploadId: fixture.uploadId,
          expectedUploadVersion: deleted.uploadVersion,
        }),
        failure === "receipt" ? "STATE_CONFLICT" : "FEATURE_INACTIVE"
      )
      expect(
        mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
          .retention.purgeEligibleAt
      ).toBeNull()
      expect(fixture.harness.documents("audit_events").at(-1)).toMatchObject({
        actionCode: "upload.deletion.completed",
      })
    }
  })

  it("denies present but validly sealed receipt substitutions", async () => {
    const fixture = await createPendingFixture()
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )
    const deleted = success(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion, {
          idempotencyKey: "delete-purge-receipt-substitutions",
        })
      )
    )
    const rootBefore = fixture.harness.documents("uploads")
    const auditBefore = fixture.harness.documents("audit_events")
    const originalDocument = fixture.harness.documents(
      "upload_deletion_receipts"
    )[0]!
    const original = mapUploadDeletionReceiptDocumentToRecord(originalDocument)
    runtimeMocks.nowMs = mapUploadDocumentToRecord(
      rootBefore[0]
    ).retention.purgeAfter!.getTime()

    const substitutions = [
      { uploadId: "33333333-3333-4333-8333-333333333333" },
      {
        rootVersion: original.rootVersion + 1,
        resultRootVersion: original.resultRootVersion + 1,
      },
      { targetSetDigest: "f".repeat(64) },
      { retentionPolicyDigest: "f".repeat(64) },
    ]
    for (const substitution of substitutions) {
      const {
        receiptDigest: ignoredReceiptDigest,
        noSourceProofDigest: ignoredNoSourceProof,
        ...baseFacts
      } = original
      void ignoredReceiptDigest
      void ignoredNoSourceProof
      const changedBase = Object.freeze({ ...baseFacts, ...substitution })
      const changedFacts = Object.freeze({
        ...changedBase,
        noSourceProofDigest: digestUploadNoSourceProof({
          uploadId: changedBase.uploadId,
          rootVersion: changedBase.rootVersion,
          targetSetDigest: changedBase.targetSetDigest,
          targetCount: changedBase.targetCount,
        }),
      })
      fixture.harness.replace(
        "upload_deletion_receipts",
        original.receiptId,
        mapUploadDeletionReceiptToDocument(
          Object.freeze({
            ...changedFacts,
            receiptDigest: digestUploadDeletionReceipt(changedFacts),
          })
        )
      )

      expectBusinessFailure(
        await fixture.coordinator.markUploadPurgeEligible(fixture.context, {
          uploadId: fixture.uploadId,
          expectedUploadVersion: deleted.uploadVersion,
        }),
        "STATE_CONFLICT"
      )
      expect(fixture.harness.documents("uploads")).toEqual(rootBefore)
      expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
      fixture.harness.replace(
        "upload_deletion_receipts",
        original.receiptId,
        originalDocument
      )
    }
  })

  it("rolls purge eligibility back when its audit insert fails", async () => {
    const fixture = await createPendingFixture()
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )
    const deleted = success(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion, {
          idempotencyKey: "delete-purge-audit-rollback",
        })
      )
    )
    const root = mapUploadDocumentToRecord(
      fixture.harness.documents("uploads")[0]
    )
    runtimeMocks.nowMs = root.retention.purgeAfter!.getTime()
    const auditBefore = fixture.harness.documents("audit_events")
    fixture.harness.failNext("audit_events", "insertOne")

    expectBusinessFailure(
      await fixture.coordinator.markUploadPurgeEligible(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: deleted.uploadVersion,
      }),
      "UNAVAILABLE"
    )
    expect(
      mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
        .retention.purgeEligibleAt
    ).toBeNull()
    expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
  })

  it("leaves purge eligibility unarmed when its authority fence denies", async () => {
    const fixture = await createPendingFixture()
    runtimeMocks.runUploadCleanup.mockImplementation(
      async (plan: UploadCleanupPlan) => trustedObjectlessCleanup(plan)
    )
    const deleted = success(
      await fixture.coordinator.completeUploadDeletion(
        fixture.context,
        deletionCommand(fixture.uploadId, fixture.pendingVersion, {
          idempotencyKey: "delete-purge-fence-denied",
        })
      )
    )
    const root = mapUploadDocumentToRecord(
      fixture.harness.documents("uploads")[0]
    )
    runtimeMocks.nowMs = root.retention.purgeAfter!.getTime()
    const auditBefore = fixture.harness.documents("audit_events")
    runtimeMocks.fenceUploadRuntimeAuthority.mockResolvedValueOnce(false)

    expectBusinessFailure(
      await fixture.coordinator.markUploadPurgeEligible(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: deleted.uploadVersion,
      }),
      "FEATURE_INACTIVE"
    )
    expect(
      mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
        .retention.purgeEligibleAt
    ).toBeNull()
    expect(fixture.harness.documents("audit_events")).toEqual(auditBefore)
  })
})
