import { beforeEach, describe, expect, it, vi } from "vitest"

import type { RequiredTransactionOutcome } from "@/lib/db/run-with-transaction"
import {
  mapUploadHoldDocumentToRecord,
} from "@/lib/db/repositories/upload-hold-document"
import {
  mapUploadReferenceDocumentToRecord,
} from "@/lib/db/repositories/upload-reference-document"
import { mapUploadDocumentToRecord } from "@/lib/db/repositories/upload-document"
import { createUploadCoordinator } from "@/lib/uploads/coordinator"
import {
  digestHoldSet,
  digestReferenceSet,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
  EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
} from "@/lib/uploads/canonical"
import type { ResolveUploadRuntimeInput } from "@/lib/uploads/runtime-boundary"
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
  authorizeUploadHoldClear: vi.fn(),
}))

vi.mock("@/lib/uploads/runtime-boundary", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/uploads/runtime-boundary")
  >()
  return {
    ...actual,
    uploadServerNow: runtimeMocks.uploadServerNow,
    fenceUploadRuntimeAuthority: runtimeMocks.fenceUploadRuntimeAuthority,
    resolveUploadRuntime: runtimeMocks.resolveUploadRuntime,
    resolveUploadHoldDirective: runtimeMocks.resolveUploadHoldDirective,
    authorizeUploadHoldClear: runtimeMocks.authorizeUploadHoldClear,
  }
})

const REFERENCE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1"
const REFERENCE_B = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2"
const HOLD_A = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"
const HOLD_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2"

function success<T>(outcome: RequiredTransactionOutcome<T>): T {
  if (!outcome.ok) {
    throw new Error(
      `Expected transaction success, received ${JSON.stringify(outcome)}`
    )
  }
  expect(outcome.ok).toBe(true)
  return outcome.value
}

function expectBusinessFailure(
  outcome: RequiredTransactionOutcome<unknown>,
  repositoryCode: string
): void {
  if (!outcome.ok && outcome.code !== "BUSINESS_OPERATION_REJECTED") {
    throw new Error(`Expected business failure, received ${JSON.stringify(outcome)}`)
  }
  expect(outcome).toMatchObject({
    ok: false,
    code: "BUSINESS_OPERATION_REJECTED",
    mayHaveCommitted: false,
    failure: { code: repositoryCode },
  })
}

async function createIntentFixture() {
  const harness = createUploadTestHarness()
  const coordinator = createUploadCoordinator({
    client: harness.client,
    db: harness.db,
  })
  const context = uploadTestContext(TEST_OWNER_ID, "ref_hold")
  const created = success(
    await coordinator.createUploadIntent(context, {
      idempotencyKey: "intent-key-reference-hold",
      purpose: "avatar",
      parentType: "account_profile",
      parentId: TEST_PARENT_ID,
      filename: "avatar.png",
      declaredMimeType: "image/png",
      declaredSizeBytes: 128,
    })
  )
  const adminContext = uploadTestContext(TEST_OTHER_USER_ID, "ref_hold_admin")
  return {
    harness,
    coordinator,
    context,
    adminContext,
    uploadId: created.uploadId,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  runtimeMocks.fenceUploadRuntimeAuthority.mockResolvedValue(true)
  runtimeMocks.nowMs = Date.parse("2026-08-24T00:00:10.000Z")
  runtimeMocks.uploadServerNow.mockImplementation(
    () => new Date(runtimeMocks.nowMs)
  )
  runtimeMocks.resolveUploadRuntime.mockImplementation(
    async (input: ResolveUploadRuntimeInput) => {
      void input
      return createUploadRuntimeAuthority({
        actorUserId: TEST_OWNER_ID,
        ownerUserId: TEST_OWNER_ID,
      })
    }
  )
  runtimeMocks.resolveUploadHoldDirective.mockImplementation(
    async (
      _upload: unknown,
      candidate: Readonly<{
        holdId: string
        holdType: "LEGAL" | "SECURITY" | "FRAUD" | "DISPUTE" | "FINANCIAL" | "ADMIN_REVIEW"
        reasonCode: string
      }>
    ) => ({
      ...candidate,
      sourceType: "SYSTEM" as const,
      sourceIdentity: "upload-test-system",
      blocksDelivery: true,
      blocksDeletion: true as const,
    })
  )
  runtimeMocks.authorizeUploadHoldClear.mockResolvedValue(true)
})

describe("upload reference repository authority", () => {
  it("preserves a second active reference when the first is detached", async () => {
    const fixture = await createIntentFixture()
    const first = success(
      await fixture.coordinator.attachUploadReference(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: 1,
        referenceId: REFERENCE_A,
        referenceType: "PARENT_BINDING",
        resourceVersion: 1,
        idempotencyKey: "reference-attach-a",
      })
    )
    const second = success(
      await fixture.coordinator.attachUploadReference(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: first.uploadVersion,
        referenceId: REFERENCE_B,
        referenceType: "PARENT_BINDING",
        resourceVersion: 1,
        idempotencyKey: "reference-attach-b",
      })
    )
    const detached = success(
      await fixture.coordinator.detachUploadReference(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: second.uploadVersion,
        referenceId: REFERENCE_A,
        expectedReferenceVersion: 1,
        idempotencyKey: "reference-detach-a",
      })
    )

    const references = fixture.harness
      .documents("upload_references")
      .map(mapUploadReferenceDocumentToRecord)
    const active = references.filter((reference) => reference.state === "ACTIVE")
    const root = mapUploadDocumentToRecord(
      fixture.harness.documents("uploads")[0]
    )

    expect(detached).toMatchObject({
      referenceId: REFERENCE_A,
      referenceVersion: 2,
      referenceEpoch: 3,
      uploadVersion: 4,
    })
    expect(references).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ referenceId: REFERENCE_A, state: "DETACHED" }),
        expect.objectContaining({ referenceId: REFERENCE_B, state: "ACTIVE" }),
      ])
    )
    expect(root.activeReferenceCount).toBe(1)
    expect(root.activeReferenceSetDigest).toBe(digestReferenceSet(active))
    expect(root.activeReferenceSetDigest).not.toBe(
      EMPTY_UPLOAD_REFERENCE_SET_DIGEST
    )
  })

  it("keeps schema-v4 PUBLIC_BINDING fields outside the generic reference writer", async () => {
    const fixture = await createIntentFixture()
    const outcome = await fixture.coordinator.attachUploadReference(
      fixture.context,
      ({
        uploadId: fixture.uploadId,
        expectedUploadVersion: 1,
        referenceId: REFERENCE_A,
        referenceType: "PUBLIC_BINDING",
        resourceVersion: 1,
        schemaVersion: 4,
        publicMediaRef: "A".repeat(43),
        idempotencyKey: "public-binding-is-p4-only",
      } as never)
    )

    expectBusinessFailure(outcome, "VALIDATION_FAILED")
    expect(fixture.harness.documents("upload_references")).toEqual([])
    expect(
      mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])
    ).toMatchObject({
      version: 1,
      referenceEpoch: 0,
      activeReferenceCount: 0,
      activeReferenceSetDigest: EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
    })
  })

  it("returns the original attach result on exact replay and conflicts on changed replay", async () => {
    const fixture = await createIntentFixture()
    const command = {
      uploadId: fixture.uploadId,
      expectedUploadVersion: 1,
      referenceId: REFERENCE_A,
      referenceType: "PARENT_BINDING" as const,
      resourceVersion: 1,
      idempotencyKey: "reference-replay-key",
    }
    const original = await fixture.coordinator.attachUploadReference(
      fixture.context,
      command
    )
    const replay = await fixture.coordinator.attachUploadReference(
      fixture.context,
      command
    )
    const changed = await fixture.coordinator.attachUploadReference(
      fixture.context,
      { ...command, referenceId: REFERENCE_B }
    )

    expect(replay).toEqual(original)
    expectBusinessFailure(changed, "IDEMPOTENCY_CONFLICT")
    expect(fixture.harness.documents("upload_references")).toHaveLength(1)
    expect(mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0]).referenceEpoch).toBe(1)
  })

  it("converges concurrent exact replay and gives a stable conflict to a changed command", async () => {
    const fixture = await createIntentFixture()
    const base = {
      uploadId: fixture.uploadId,
      expectedUploadVersion: 1,
      referenceType: "PARENT_BINDING" as const,
      resourceVersion: 1,
      idempotencyKey: "reference-concurrent-key",
    }
    const [first, second] = await Promise.all([
      fixture.coordinator.attachUploadReference(fixture.context, {
        ...base,
        referenceId: REFERENCE_A,
      }),
      fixture.coordinator.attachUploadReference(fixture.context, {
        ...base,
        referenceId: REFERENCE_A,
      }),
    ])
    expect(first).toEqual(second)
    expect(first.ok).toBe(true)
    expect(fixture.harness.documents("upload_references")).toHaveLength(1)

    const otherFixture = await createIntentFixture()
    const [winner, conflict] = await Promise.all([
      otherFixture.coordinator.attachUploadReference(otherFixture.context, {
        ...base,
        uploadId: otherFixture.uploadId,
        referenceId: REFERENCE_A,
      }),
      otherFixture.coordinator.attachUploadReference(otherFixture.context, {
        ...base,
        uploadId: otherFixture.uploadId,
        referenceId: REFERENCE_B,
      }),
    ])
    expect(winner.ok).toBe(true)
    expectBusinessFailure(conflict, "IDEMPOTENCY_CONFLICT")
    expect(otherFixture.harness.documents("upload_references")).toHaveLength(1)
  })

  it("rolls back a reference insert when mandatory audit persistence fails", async () => {
    const fixture = await createIntentFixture()
    fixture.harness.failNext("audit_events", "insertOne")

    const outcome = await fixture.coordinator.attachUploadReference(
      fixture.context,
      {
        uploadId: fixture.uploadId,
        expectedUploadVersion: 1,
        referenceId: REFERENCE_A,
        referenceType: "PARENT_BINDING",
        resourceVersion: 1,
        idempotencyKey: "reference-audit-failure",
      }
    )

    expectBusinessFailure(outcome, "UNAVAILABLE")
    expect(fixture.harness.documents("upload_references")).toEqual([])
    expect(mapUploadDocumentToRecord(fixture.harness.documents("uploads")[0])).toMatchObject({
      version: 1,
      referenceEpoch: 0,
      activeReferenceCount: 0,
      activeReferenceSetDigest: EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
    })
  })
})

describe("upload hold repository authority", () => {
  it("preserves a second active hold when the first is cleared", async () => {
    const fixture = await createIntentFixture()
    const first = success(
      await fixture.coordinator.applyUploadHold(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: 1,
        holdId: HOLD_A,
        holdType: "LEGAL",
        reasonCode: "LEGAL_REVIEW",
        idempotencyKey: "hold-apply-a",
      })
    )
    const second = success(
      await fixture.coordinator.applyUploadHold(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: first.uploadVersion,
        holdId: HOLD_B,
        holdType: "SECURITY",
        reasonCode: "SECURITY_REVIEW",
        idempotencyKey: "hold-apply-b",
      })
    )
    const cleared = success(
      await fixture.coordinator.clearUploadHold(fixture.adminContext, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: second.uploadVersion,
        holdId: HOLD_A,
        expectedHoldVersion: 1,
        idempotencyKey: "hold-clear-a",
      })
    )

    const holds = fixture.harness
      .documents("upload_holds")
      .map(mapUploadHoldDocumentToRecord)
    const active = holds.filter((hold) => hold.state === "ACTIVE")
    const root = mapUploadDocumentToRecord(
      fixture.harness.documents("uploads")[0]
    )

    expect(cleared).toMatchObject({
      holdId: HOLD_A,
      holdVersion: 2,
      holdEpoch: 3,
      uploadVersion: 4,
    })
    expect(holds).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ holdId: HOLD_A, state: "CLEARED" }),
        expect.objectContaining({ holdId: HOLD_B, state: "ACTIVE" }),
      ])
    )
    expect(root.activeHoldCount).toBe(1)
    expect(root.activeHoldSetDigest).toBe(digestHoldSet(active))
    expect(root.activeHoldSetDigest).not.toBe(EMPTY_UPLOAD_HOLD_SET_DIGEST)
  })

  it("returns original hold results on exact replay and conflicts on changed replay", async () => {
    const fixture = await createIntentFixture()
    const applyCommand = {
      uploadId: fixture.uploadId,
      expectedUploadVersion: 1,
      holdId: HOLD_A,
      holdType: "LEGAL" as const,
      reasonCode: "LEGAL_REVIEW",
      idempotencyKey: "hold-replay-key",
    }
    const originalApply = await fixture.coordinator.applyUploadHold(
      fixture.context,
      applyCommand
    )
    expect(
      await fixture.coordinator.applyUploadHold(fixture.context, applyCommand)
    ).toEqual(originalApply)
    expectBusinessFailure(
      await fixture.coordinator.applyUploadHold(fixture.context, {
        ...applyCommand,
        reasonCode: "CHANGED_REVIEW",
      }),
      "IDEMPOTENCY_CONFLICT"
    )

    const clearCommand = {
      uploadId: fixture.uploadId,
      expectedUploadVersion: 2,
      holdId: HOLD_A,
      expectedHoldVersion: 1,
      idempotencyKey: "hold-clear-replay",
    }
    const ownerClear = await fixture.coordinator.clearUploadHold(
      fixture.context,
      clearCommand
    )
    expectBusinessFailure(ownerClear, "FORBIDDEN")

    const originalClear = await fixture.coordinator.clearUploadHold(
      fixture.adminContext,
      clearCommand
    )
    expect(
      await fixture.coordinator.clearUploadHold(
        fixture.adminContext,
        clearCommand
      )
    ).toEqual(originalClear)
    expectBusinessFailure(
      await fixture.coordinator.clearUploadHold(fixture.adminContext, {
        ...clearCommand,
        expectedHoldVersion: 2,
      }),
      "IDEMPOTENCY_CONFLICT"
    )
    expect(fixture.harness.documents("upload_holds")).toHaveLength(1)
  })

  it("allows one concurrent hold winner, rejects the stale competitor, and rolls back audit failure", async () => {
    const fixture = await createIntentFixture()
    const [first, second] = await Promise.all([
      fixture.coordinator.applyUploadHold(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: 1,
        holdId: HOLD_A,
        holdType: "LEGAL",
        reasonCode: "LEGAL_REVIEW",
        idempotencyKey: "hold-concurrent-a",
      }),
      fixture.coordinator.applyUploadHold(fixture.context, {
        uploadId: fixture.uploadId,
        expectedUploadVersion: 1,
        holdId: HOLD_B,
        holdType: "SECURITY",
        reasonCode: "SECURITY_REVIEW",
        idempotencyKey: "hold-concurrent-b",
      }),
    ])
    expect(first.ok).toBe(true)
    expectBusinessFailure(second, "VERSION_CONFLICT")
    expect(fixture.harness.documents("upload_holds")).toHaveLength(1)

    const rollbackFixture = await createIntentFixture()
    rollbackFixture.harness.failNext("audit_events", "insertOne")
    const failed = await rollbackFixture.coordinator.applyUploadHold(
      rollbackFixture.context,
      {
        uploadId: rollbackFixture.uploadId,
        expectedUploadVersion: 1,
        holdId: HOLD_A,
        holdType: "LEGAL",
        reasonCode: "LEGAL_REVIEW",
        idempotencyKey: "hold-audit-failure",
      }
    )
    expectBusinessFailure(failed, "UNAVAILABLE")
    expect(rollbackFixture.harness.documents("upload_holds")).toEqual([])
    expect(
      mapUploadDocumentToRecord(
        rollbackFixture.harness.documents("uploads")[0]
      )
    ).toMatchObject({
      version: 1,
      holdEpoch: 0,
      activeHoldCount: 0,
      activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    })
  })
})
