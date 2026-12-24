import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { beforeEach, describe, expect, it, vi } from "vitest"

const runtimeBoundary = vi.hoisted(() => ({
  now: vi.fn<() => Date>(),
  fenceRuntime: vi.fn(),
  resolveRuntime: vi.fn(),
}))

vi.mock("@/lib/uploads/runtime-boundary", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/uploads/runtime-boundary")>()
  return {
    ...actual,
    uploadServerNow: runtimeBoundary.now,
    fenceUploadRuntimeAuthority: runtimeBoundary.fenceRuntime,
    resolveUploadRuntime: runtimeBoundary.resolveRuntime,
  }
})

import { PersistenceDocumentError } from "@/lib/db/repositories/service-persistence"
import {
  INDEX_MANIFEST,
  P3_1_RESERVED_UPLOAD_INDEX_MANIFEST,
} from "@/lib/db/index-manifest"
import {
  mapUploadDecisionDocumentToOwnerProjection,
  mapUploadDecisionDocumentToRecord,
  mapUploadDecisionToDocument,
  UPLOAD_DECISION_OWNER_PROJECTION,
} from "@/lib/db/repositories/upload-decision-document"
import {
  mapUploadDeletionReceiptDocumentToRecord,
  mapUploadDeletionReceiptToDocument,
} from "@/lib/db/repositories/upload-deletion-receipt-document"
import {
  mapUploadDocumentToRecord,
  mapUploadOwnerProjection,
  mapUploadRecordToDocument,
  UPLOAD_DOCUMENT_PROJECTION,
  UPLOAD_OWNER_PROJECTION,
} from "@/lib/db/repositories/upload-document"
import {
  isOpaqueUploadPublicMediaRef,
  isUploadReferenceV4PublicBinding,
  mapUploadReferenceDocumentToRecord,
  mapUploadReferenceToDocument,
  UPLOAD_REFERENCE_PROJECTION,
} from "@/lib/db/repositories/upload-reference-document"
import { createUploadRepository } from "@/lib/db/repositories/upload.repository"
import {
  digestUploadPublicBindingMediaAuthorityV4,
  digestUploadPublicBindingMediaFreezeCoreV4,
  digestUploadDeletionReceipt,
  digestUploadNoSourceProof,
  digestUploadParentAuthority,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
  EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
  EMPTY_UPLOAD_TARGET_SET_DIGEST,
} from "@/lib/uploads/canonical"
import type {
  UploadDecision,
  UploadDeletionObjectOutcome,
  UploadDeletionReceipt,
  UploadPublicBindingMediaAuthorityV4,
  UploadPublicBindingMediaFreezeCoreV4,
  UploadPublicBindingReferenceV4,
  UploadPublicBindingTargetIdentitiesV4,
  UploadRecord,
} from "@/lib/uploads/contracts"
import { createUploadCoordinator } from "@/lib/uploads/coordinator"
import { isExactInitialUploadRecord } from "@/lib/uploads/record"
import { applyUploadRetentionEvent } from "@/lib/uploads/retention"
import {
  createUploadRuntimeAuthority,
  createUploadTestHarness,
  TEST_OTHER_USER_ID,
  TEST_PARENT_ID,
  uploadTestContext,
} from "@/tests/unit/db/upload-test-harness"

const NOW = new Date("2026-08-24T10:00:00.000Z")
const UPLOAD_ID = "44444444-4444-4444-8444-444444444444"
const DECISION_ID = "55555555-5555-4555-8555-555555555555"
const ATTEMPT_ID = "66666666-6666-4666-8666-666666666666"
const LEASE_ID = "77777777-7777-4777-8777-777777777777"
const RECEIPT_ID = "88888888-8888-4888-8888-888888888888"
const DELETION_OPERATION_ID = "99999999-9999-4999-8999-999999999999"
const OTHER_PARENT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const DIGEST_A = "a".repeat(64)
const DIGEST_B = "b".repeat(64)
const DIGEST_C = "c".repeat(64)
const DIGEST_D = "d".repeat(64)
const DIGEST_E = "e".repeat(64)
const DIGEST_F = "f".repeat(64)
const PUBLICATION_ID = "99999999-9999-4999-8999-999999999991"
const PUBLIC_REFERENCE_ID = "99999999-9999-4999-8999-999999999992"
const SOURCE_REFERENCE_ID = "99999999-9999-4999-8999-999999999993"
const SOURCE_MANIFEST_ID = "99999999-9999-4999-8999-999999999994"
const PUBLIC_MEDIA_REF = "A".repeat(43)

function publicBindingTargets(): UploadPublicBindingTargetIdentitiesV4 {
  const target = (
    index: 1 | 2 | 3,
    variant: "THUMBNAIL" | "PREVIEW" | "PRIMARY",
    targetMaximumWidth: 480 | 960 | 1600
  ) =>
    Object.freeze({
      manifestId: `99999999-9999-4999-8999-99999999999${index + 4}`,
      manifestDigest: String(index).repeat(64),
      objectVersion: `sha256-${String(index + 3).repeat(64)}`,
      sha256: String(index + 3).repeat(64),
      sizeBytes: index * 1_024,
      detectedMimeType: "image/webp" as const,
      sourceManifestDigest: DIGEST_A,
      transformParametersDigest: String(index + 6).repeat(64),
      variantTransformAuthorityDigest: String(index + 3).repeat(64),
      immutableObjectProofDigest: String(index + 6).repeat(64),
      variant,
      targetMaximumWidth,
    })
  return Object.freeze([
    target(1, "THUMBNAIL", 480),
    target(2, "PREVIEW", 960),
    target(3, "PRIMARY", 1600),
  ]) as UploadPublicBindingTargetIdentitiesV4
}

function publicBindingV4(
  authorityOverrides: Partial<UploadPublicBindingMediaAuthorityV4> = {},
  altText: string | null = "واجهة الخدمة"
): UploadPublicBindingReferenceV4 {
  const authority = Object.freeze({
    uploadId: UPLOAD_ID,
    ownerUserId: uploadTestContext().actorUserId,
    purpose: "service_media" as const,
    resourceType: "service_gig" as const,
    resourceId: TEST_PARENT_ID,
    resourceVersion: 1 as const,
    parentAuthorityDigest: DIGEST_F,
    sourceReferenceId: SOURCE_REFERENCE_ID,
    sourceReferenceVersion: 3,
    sourceManifestId: SOURCE_MANIFEST_ID,
    sourceManifestDigest: DIGEST_A,
    sourceObjectVersion: `sha256-${DIGEST_B}`,
    sourceSha256: DIGEST_B,
    sourceSizeBytes: 4_096,
    sourceDetectedMimeType: "image/png" as const,
    governanceEpoch: 4,
    governanceSealSchemaVersion: 3 as const,
    governanceSealDigest: DIGEST_C,
    effectiveDecisionCount: 4 as const,
    effectiveDecisionSetDigest: DIGEST_D,
    acceptedOrderWatermark: 4,
    targetSetSchemaVersion: 2 as const,
    targetSetDigest: DIGEST_E,
    targets: publicBindingTargets(),
    retentionAuthorityEpoch: 2,
    holdEpoch: 0,
    activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    deliveryFence: 0,
    ...authorityOverrides,
  }) satisfies UploadPublicBindingMediaAuthorityV4
  const mediaAuthorityDigest =
    digestUploadPublicBindingMediaAuthorityV4(authority)
  const freezeCore: UploadPublicBindingMediaFreezeCoreV4 = Object.freeze({
    ...authority,
    referenceId: PUBLIC_REFERENCE_ID,
    referenceType: "PUBLIC_BINDING" as const,
    subjectType: "service_publication" as const,
    subjectId: PUBLICATION_ID,
    subjectVersion: 2,
    displayOrder: 0,
    altText,
    publicMediaRef: PUBLIC_MEDIA_REF,
    mediaAuthorityDigest,
  })
  return Object.freeze({
    schemaVersion: 4 as const,
    ...freezeCore,
    mediaFreezeCoreDigest:
      digestUploadPublicBindingMediaFreezeCoreV4(freezeCore),
    lastOrderCommand: null,
    state: "ACTIVE" as const,
    version: 1,
    attachedAt: NOW,
    detachedAt: null,
    attachCommand: Object.freeze({
      idempotencyKeyDigest: DIGEST_A,
      commandDigest: DIGEST_B,
      resultVersion: 1,
      resultingRootVersion: 12,
      resultingEpoch: 5,
    }),
    detachCommand: null,
  })
}

function intentCommand() {
  return Object.freeze({
    idempotencyKey: "intent-foundation-001",
    purpose: "avatar" as const,
    parentType: "account_profile" as const,
    parentId: TEST_PARENT_ID,
    filename: "avatar.png",
    declaredMimeType: "image/png",
    declaredSizeBytes: 128,
    declaredSha256: DIGEST_A,
  })
}

function decision(): UploadDecision {
  return Object.freeze({
    decisionId: DECISION_ID,
    uploadId: UPLOAD_ID,
    sourceManifestDigest: DIGEST_A,
    decisionType: "MALWARE_SCAN",
    decisionSource: "SCANNER",
    result: "SAFE",
    publicReasonCode: "UPLOAD_PENDING",
    internalReasonCode: "SCAN_SAFE",
    providerCode: "TEST_SCANNER",
    providerEventDigest: DIGEST_B,
    policyId: "malware-policy",
    policyVersion: "v1",
    scanAttemptId: ATTEMPT_ID,
    scanLeaseId: LEASE_ID,
    requestId: "req_foundation",
    correlationId: "corr_foundation",
    evidenceRef: "evidence.scan",
    idempotencyKeyDigest: DIGEST_C,
    commandDigest: DIGEST_D,
    expectedUploadVersion: 5,
    acceptedOrder: 1,
    acceptedUploadVersion: 6,
    governanceEpoch: 1,
    createdAt: NOW,
    normalizedEvidence: null,
    normalizedEvidenceDigest: null,
  })
}

function deletionReceipt(withObjects: boolean): UploadDeletionReceipt {
  const objectOutcomes: readonly UploadDeletionObjectOutcome[] = withObjects
    ? Object.freeze([
        Object.freeze({
          manifestDigest: DIGEST_A,
          role: "SOURCE" as const,
          variant: null,
          outcome: "DELETED" as const,
          evidenceDigest: DIGEST_C,
        }),
        Object.freeze({
          manifestDigest: DIGEST_D,
          role: "PRIVATE_FINAL" as const,
          variant: "PRIMARY" as const,
          outcome: "VERIFIED_ABSENT" as const,
          evidenceDigest: DIGEST_E,
        }),
      ])
    : Object.freeze([])
  const targetSetDigest = withObjects
    ? DIGEST_B
    : EMPTY_UPLOAD_TARGET_SET_DIGEST
  const rootVersion = withObjects ? 8 : 1
  const facts: Omit<UploadDeletionReceipt, "receiptDigest"> = Object.freeze({
    receiptId: RECEIPT_ID,
    uploadId: UPLOAD_ID,
    deletionOperationId: DELETION_OPERATION_ID,
    rootVersion,
    sourceManifestDigest: withObjects ? DIGEST_A : null,
    noSourceProofDigest: withObjects
      ? null
      : digestUploadNoSourceProof({
          uploadId: UPLOAD_ID,
          rootVersion,
          targetSetDigest,
          targetCount: 0,
        }),
    targetSetDigest,
    targetCount: withObjects ? 1 : 0,
    objectOutcomes,
    cacheCleanup: Object.freeze({
      outcome: withObjects
        ? ("DELETED" as const)
        : ("NOT_APPLICABLE_BY_LIVE_ROOT" as const),
      evidenceDigest: DIGEST_B,
    }),
    deliveryReferenceCleanup: Object.freeze({
      outcome: withObjects
        ? ("VERIFIED_ABSENT" as const)
        : ("NOT_APPLICABLE_BY_LIVE_ROOT" as const),
      evidenceDigest: DIGEST_C,
    }),
    referenceEpoch: 0,
    activeReferenceCount: 0,
    activeReferenceSetDigest: EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    governanceEpoch: withObjects ? 1 : 0,
    retentionClass: "avatar-retention",
    retentionPolicyVersion: "avatar-retention-v1",
    retentionPolicyDigest: DIGEST_D,
    cleanupAdapterId: "test-cleanup",
    cleanupAdapterVersion: "v1",
    completionEvidenceDigest: DIGEST_E,
    completedAt: NOW,
    idempotencyKeyDigest: DIGEST_F,
    commandDigest: DIGEST_A,
    resultRootVersion: rootVersion + 1,
  })
  return Object.freeze({
    ...facts,
    receiptDigest: digestUploadDeletionReceipt(facts),
  })
}

function projection(
  document: Readonly<Record<string, unknown>>,
  fields: Readonly<Record<string, 1>>
): Record<string, unknown> {
  return Object.fromEntries(
    Object.keys(fields).map((field) => [field, document[field]])
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  runtimeBoundary.fenceRuntime.mockResolvedValue(true)
  runtimeBoundary.now.mockImplementation(() => new Date(NOW.getTime()))
  runtimeBoundary.resolveRuntime.mockResolvedValue(
    createUploadRuntimeAuthority()
  )
})

describe("upload persistence foundation", () => {
  it("advances event-relative byte clocks monotonically without retry resets", () => {
    const retention = Object.freeze({
      deletionState: "active" as const,
      deletedAt: null,
      retentionClass: "service-media-byte-v1",
      retentionPolicyVersion: "service-media-byte-retention-v1",
      retentionPolicyDigest: DIGEST_A,
      retentionAuthorityEpoch: 1,
      retentionPeriodMs: 86_400_000,
      rootPurgeDelayMs: 30 * 24 * 60 * 60_000,
      purgeAfter: null,
      purgeEligibleAt: null,
    }) satisfies UploadRecord["retention"]
    const base = Object.freeze({
      retention,
      firstQuarantinedAt: null,
      firstRejectedAt: null,
      lastReferenceDetachedAt: null,
      firstFinalizedUnreferencedAt: null,
      malwareScheduleOriginAt: null,
      byteDeletionEligibleAt: null,
    })
    const quarantinedAt = new Date("2026-08-24T10:00:00.000Z")
    const first = applyUploadRetentionEvent(base, "QUARANTINED", quarantinedAt)
    const replay = applyUploadRetentionEvent(
      { ...base, ...first },
      "QUARANTINED",
      new Date("2026-08-25T10:00:00.000Z")
    )
    expect(replay.firstQuarantinedAt).toEqual(quarantinedAt)
    expect(replay.byteDeletionEligibleAt).toEqual(first.byteDeletionEligibleAt)
    const detachedAt = new Date("2026-08-26T10:00:00.000Z")
    const detached = applyUploadRetentionEvent(
      { ...base, ...replay },
      "LAST_REFERENCE_DETACHED",
      detachedAt
    )
    expect(detached.lastReferenceDetachedAt).toEqual(detachedAt)
    expect(detached.byteDeletionEligibleAt!.getTime()).toBeGreaterThan(
      replay.byteDeletionEligibleAt!.getTime()
    )
    const malware = applyUploadRetentionEvent(
      { ...base, ...detached },
      "SOURCE_MALWARE_ELIGIBLE",
      new Date("2026-08-27T10:00:00.000Z")
    )
    expect(malware.byteDeletionEligibleAt).toEqual(
      detached.byteDeletionEligibleAt
    )
  })

  it("accepts exact legacy v1 references but rejects mixed or incomplete v2 authority", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const created = await coordinator.createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error(created.code)
    const attached = await coordinator.attachUploadReference(
      uploadTestContext(),
      {
        uploadId: created.value.uploadId,
        expectedUploadVersion: 1,
        referenceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        referenceType: "PARENT_BINDING",
        resourceVersion: 1,
        idempotencyKey: "legacy-reference-v1",
      }
    )
    expect(attached.ok).toBe(true)
    const legacy = harness.documents("upload_references")[0]
    expect(legacy.schemaVersion).toBe(1)
    expect(legacy).not.toHaveProperty("subjectType")
    expect(mapUploadReferenceDocumentToRecord(legacy)).toMatchObject({
      subjectType: null,
      subjectId: null,
      subjectVersion: null,
      displayOrder: null,
      governanceEpoch: null,
    })
    expect(() =>
      mapUploadReferenceDocumentToRecord({ ...legacy, subjectType: null })
    ).toThrow(PersistenceDocumentError)
    expect(() =>
      mapUploadReferenceDocumentToRecord({ ...legacy, schemaVersion: 2 })
    ).toThrow(PersistenceDocumentError)
    const legacyRecord = mapUploadReferenceDocumentToRecord(legacy)
    expect(() =>
      mapUploadReferenceToDocument({
        ...legacyRecord,
        subjectId: legacyRecord.resourceId,
      })
    ).toThrow(PersistenceDocumentError)
  })

  it("round-trips only the exact opaque schema-v4 public-publication authority", () => {
    const record = publicBindingV4()
    const document = mapUploadReferenceToDocument(record)
    const parsed = mapUploadReferenceDocumentToRecord(document)

    expect(document.schemaVersion).toBe(4)
    expect(Object.keys(document).sort()).toEqual(
      Object.keys(UPLOAD_REFERENCE_PROJECTION).sort()
    )
    expect(isUploadReferenceV4PublicBinding(parsed)).toBe(true)
    expect(parsed).toEqual(record)
    expect(isOpaqueUploadPublicMediaRef(record.publicMediaRef)).toBe(true)
    expect(
      record.targets.map((target) => [
        target.variant,
        target.targetMaximumWidth,
        target.detectedMimeType,
      ])
    ).toEqual([
      ["THUMBNAIL", 480, "image/webp"],
      ["PREVIEW", 960, "image/webp"],
      ["PRIMARY", 1600, "image/webp"],
    ])
    const serialized = JSON.stringify(document)
    for (const forbidden of [
      "storageProvider",
      "bucketCode",
      "objectKey",
      "https://",
      "presigned",
      "providerPayload",
    ]) {
      expect(serialized).not.toContain(forbidden)
    }
  })

  it("rejects v4 hybrids, cross-field drift, hash drift, and noncanonical targets", () => {
    const document = mapUploadReferenceToDocument(publicBindingV4())
    const malformed = [
      { ...structuredClone(document), storageProvider: "R2" },
      { ...structuredClone(document), schemaVersion: 3 },
      { ...structuredClone(document), resourceVersion: 2 },
      { ...structuredClone(document), subjectType: "service_gig" },
      { ...structuredClone(document), subjectId: document.resourceId },
      { ...structuredClone(document), publicMediaRef: "https://storage/key" },
      { ...structuredClone(document), altText: undefined },
      { ...structuredClone(document), altText: `  ${document.altText}  ` },
      {
        ...structuredClone(mapUploadReferenceToDocument(publicBindingV4({}, null))),
        altText: "   ",
      },
      {
        ...structuredClone(
          mapUploadReferenceToDocument(publicBindingV4({}, "Caf\u00e9"))
        ),
        altText: "Cafe\u0301",
      },
      { ...structuredClone(document), lastOrderCommand: undefined },
      { ...structuredClone(document), detachedAt: undefined },
      {
        ...structuredClone(document),
        sourceDetectedMimeType: { toString: () => "image/png" },
      },
      { ...structuredClone(document), activeHoldSetDigest: DIGEST_A },
      { ...structuredClone(document), mediaAuthorityDigest: DIGEST_A },
      {
        ...structuredClone(document),
        targets: [
          structuredClone(document.targets![1]),
          structuredClone(document.targets![0]),
          structuredClone(document.targets![2]),
        ],
      },
      {
        ...structuredClone(document),
        targets: document.targets!.map((target, index) =>
          index === 0
            ? { ...structuredClone(target), detectedMimeType: "image/png" }
            : structuredClone(target)
        ),
      },
      {
        ...structuredClone(document),
        targets: document.targets!.map((target, index) =>
          index === 0
            ? { ...structuredClone(target), objectKey: "d/v1/secret" }
            : structuredClone(target)
        ),
      },
    ]
    for (const candidate of malformed) {
      expect(() => mapUploadReferenceDocumentToRecord(candidate)).toThrow(
        PersistenceDocumentError
      )
    }

    const withoutFreezeDigest = structuredClone(document) as Record<
      string,
      unknown
    >
    delete withoutFreezeDigest.mediaFreezeCoreDigest
    expect(() =>
      mapUploadReferenceDocumentToRecord(withoutFreezeDigest)
    ).toThrow(PersistenceDocumentError)
    expect(() =>
      mapUploadReferenceToDocument({
        ...publicBindingV4(),
        lastOrderCommand: undefined,
      } as never)
    ).toThrow(PersistenceDocumentError)
  })

  it("does not infer or promote a legacy reference into schema v4", () => {
    const v4 = publicBindingV4()
    const { schemaVersion: ignored, ...hybrid } = v4
    void ignored
    expect(() => mapUploadReferenceToDocument(hybrid as never)).toThrow(
      PersistenceDocumentError
    )
  })

  it("loads at most eleven exact-subject public bindings before comparing the opaque ref in memory", async () => {
    const document = mapUploadReferenceToDocument(publicBindingV4())
    const toArray = vi
      .fn()
      .mockResolvedValueOnce([document])
      .mockResolvedValueOnce([document])
      .mockResolvedValueOnce(Array.from({ length: 11 }, () => document))
      .mockResolvedValueOnce([
        mapUploadReferenceToDocument(
          publicBindingV4({
            ownerUserId: TEST_OTHER_USER_ID,
            resourceId: OTHER_PARENT_ID,
          })
        ),
      ])
    const cursor = {
      sort: vi.fn(),
      limit: vi.fn(),
      toArray,
    }
    cursor.sort.mockReturnValue(cursor)
    cursor.limit.mockReturnValue(cursor)
    const find = vi.fn((filter: unknown, options: unknown) => {
      void filter
      void options
      return cursor
    })
    const repository = createUploadRepository({
      db: { collection: vi.fn(() => ({ find })) } as never,
    })

    await expect(
      repository.readActiveServicePublicationPublicBinding(
        uploadTestContext(),
        {
          publicationId: PUBLICATION_ID,
          publicationRevision: 2,
          publicMediaRef: PUBLIC_MEDIA_REF,
          expectedServiceId: TEST_PARENT_ID,
          expectedOwnerUserId: uploadTestContext().actorUserId,
        }
      )
    ).resolves.toMatchObject({
      ok: true,
      value: { referenceId: PUBLIC_REFERENCE_ID, schemaVersion: 4 },
    })
    await expect(
      repository.readActiveServicePublicationPublicBinding(
        uploadTestContext(),
        {
          publicationId: PUBLICATION_ID,
          publicationRevision: 2,
          publicMediaRef: `${"B".repeat(42)}A`,
          expectedServiceId: TEST_PARENT_ID,
          expectedOwnerUserId: uploadTestContext().actorUserId,
        }
      )
    ).resolves.toEqual({ ok: true, value: null })
    await expect(
      repository.readActiveServicePublicationPublicBinding(
        uploadTestContext(),
        {
          publicationId: PUBLICATION_ID,
          publicationRevision: 2,
          publicMediaRef: PUBLIC_MEDIA_REF,
          expectedServiceId: TEST_PARENT_ID,
          expectedOwnerUserId: uploadTestContext().actorUserId,
        }
      )
    ).resolves.toMatchObject({
      ok: false,
      code: "STATE_CONFLICT",
    })
    await expect(
      repository.readActiveServicePublicationPublicBinding(
        uploadTestContext(),
        {
          publicationId: PUBLICATION_ID,
          publicationRevision: 2,
          publicMediaRef: PUBLIC_MEDIA_REF,
          expectedServiceId: TEST_PARENT_ID,
          expectedOwnerUserId: uploadTestContext().actorUserId,
        }
      )
    ).resolves.toMatchObject({
      ok: false,
      code: "STATE_CONFLICT",
    })

    expect(find).toHaveBeenCalledWith(
      {
        state: "ACTIVE",
        referenceType: "PUBLIC_BINDING",
        subjectType: "service_publication",
        subjectId: PUBLICATION_ID,
      },
      expect.objectContaining({ projection: UPLOAD_REFERENCE_PROJECTION })
    )
    expect(find.mock.calls[0]![0]).not.toHaveProperty("publicMediaRef")
    expect(cursor.sort).toHaveBeenCalledWith({ _id: 1 })
    expect(cursor.limit).toHaveBeenCalledWith(11)
  })

  it("keeps schema-v4 public bindings outside the legacy delivery authority", () => {
    const source = readFileSync(
      resolve(process.cwd(), "lib/db/repositories/upload.repository.ts"),
      "utf8"
    )
    const resolveStart = source.indexOf("async resolveAuthorizedUploadDelivery(")
    const prepareStart = source.indexOf("async prepareAuthorizedUploadDelivery(")
    const consumeStart = source.indexOf("async consumeAuthorizedUploadDelivery(")
    const nextMethod = source.indexOf("async expireUpload(", consumeStart)

    expect(resolveStart).toBeGreaterThan(-1)
    expect(prepareStart).toBeGreaterThan(resolveStart)
    expect(consumeStart).toBeGreaterThan(prepareStart)
    expect(nextMethod).toBeGreaterThan(consumeStart)
    expect(source.slice(resolveStart, prepareStart)).toContain(
      "isUploadReferenceV4PublicBinding(reference)"
    )
    expect(source.slice(consumeStart, nextMethod)).toContain(
      "isUploadReferenceV4PublicBinding(reference)"
    )
  })

  it("declares the exact four P3.1 upload indexes as reserved and unapplied", () => {
    expect(P3_1_RESERVED_UPLOAD_INDEX_MANIFEST).toEqual([
      {
        name: "ix_uploads_scan_dispatch",
        collection: "uploads",
        keys: { state: 1, nextAttemptAt: 1, createdAt: 1, _id: 1 },
        partialFilterExpression: {
          state: "SCAN_PENDING",
          deletionState: "active",
        },
        reservedInactive: true,
      },
      {
        name: "ix_uploads_intent_expiry",
        collection: "uploads",
        keys: { intentExpiresAt: 1, _id: 1 },
        partialFilterExpression: {
          state: "INTENT_CREATED",
          deletionState: "active",
        },
        reservedInactive: true,
      },
      {
        name: "ix_upload_references_subject_lookup",
        collection: "upload_references",
        keys: {
          subjectType: 1,
          subjectId: 1,
          referenceType: 1,
          state: 1,
          _id: 1,
        },
        reservedInactive: true,
      },
      {
        name: "uq_upload_references_active_parent_binding",
        collection: "upload_references",
        keys: {
          uploadId: 1,
          referenceType: 1,
          subjectType: 1,
          subjectId: 1,
        },
        unique: true,
        partialFilterExpression: {
          state: "ACTIVE",
          referenceType: "PARENT_BINDING",
          subjectType: "service_gig",
        },
        reservedInactive: true,
      },
    ])
    expect(
      P3_1_RESERVED_UPLOAD_INDEX_MANIFEST.every(
        (definition) => definition.expireAfterSeconds === undefined
      )
    ).toBe(true)
  })

  it("keeps the active malware lease discriminator compatible with the existing reclaim index", () => {
    expect(
      INDEX_MANIFEST.find(
        (definition) => definition.name === "ix_uploads_scan_lease_reclaim"
      )
    ).toMatchObject({
      collection: "uploads",
      keys: { "currentScanAttempt.leaseExpiresAt": 1, _id: 1 },
      partialFilterExpression: {
        state: "SCANNING",
        deletionState: "active",
        "currentScanAttempt.status": "ACTIVE",
        "currentScanAttempt.leaseExpiresAt": { $type: "date" },
      },
    })
  })

  it("constructs and round-trips the exact repository-owned initial root", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)

    const created = await coordinator.createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )

    expect(created).toMatchObject({ ok: true, value: { version: 1 } })
    expect(harness.documents("uploads")).toHaveLength(1)
    expect(harness.documents("audit_events")).toHaveLength(1)
    const stored = harness.documents("uploads")[0]!
    expect(Object.keys(stored).sort()).toEqual(
      Object.keys(UPLOAD_DOCUMENT_PROJECTION).sort()
    )
    const record = mapUploadDocumentToRecord(stored)
    expect(isExactInitialUploadRecord(record)).toBe(true)
    expect(record).toMatchObject({
      ownerUserId: uploadTestContext().actorUserId,
      parentId: TEST_PARENT_ID,
      parentVersion: 1,
      parentRelationship: "OWNER",
      maximumExposure: "public-derivative",
      exposureClass: "public-derivative",
      state: "INTENT_CREATED",
      version: 1,
      sourceManifest: null,
      scanAttemptNumber: 0,
      currentScanAttempt: null,
      governanceEpoch: 0,
      governanceSeal: null,
      governanceSealStatus: "NONE",
      activeReferenceCount: 0,
      activeHoldCount: 0,
      deletionReceiptId: null,
      deletionReceiptDigest: null,
    })
    expect(record.targetSet).toMatchObject({
      sourceManifestDigest: null,
      targetCount: 0,
      targetSetDigest: EMPTY_UPLOAD_TARGET_SET_DIGEST,
      targets: [],
    })
    expect(mapUploadRecordToDocument(record)).toEqual(stored)
  })

  it("ignores caller-shaped collection routing and writes canonical collections", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator({
      ...harness,
      uploadsCollection: "attacker_uploads",
      auditCollection: "attacker_audit",
    } as never)
    const result = await coordinator.createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )
    expect(result.ok).toBe(true)
    expect(harness.documents("uploads")).toHaveLength(1)
    expect(harness.documents("audit_events")).toHaveLength(1)
    expect(harness.documents("attacker_uploads")).toEqual([])
    expect(harness.documents("attacker_audit")).toEqual([])
  })

  it("rejects caller-shaped trusted root fields before persistence", async () => {
    const forbidden = [
      ["ownerUserId", uploadTestContext().actorUserId],
      ["sourceManifest", null],
      ["targetSet", null],
      ["governanceSeal", null],
      ["activeReferenceCount", 0],
      ["activeHoldCount", 0],
    ] as const

    for (const [field, value] of forbidden) {
      const harness = createUploadTestHarness()
      const coordinator = createUploadCoordinator(harness)
      const result = await coordinator.createUploadIntent(uploadTestContext(), {
        ...intentCommand(),
        [field]: value,
      } as never)
      expect(result).toMatchObject({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        failure: { code: "VALIDATION_FAILED" },
      })
      expect(harness.documents("uploads"), field).toHaveLength(0)
      expect(harness.documents("audit_events"), field).toHaveLength(0)
    }
  })

  it("returns bounded owner reads and hides them from another owner", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const created = await coordinator.createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )
    expect(created.ok).toBe(true)
    if (!created.ok) throw new Error(created.code)
    const owner = uploadTestContext()
    const other = uploadTestContext(TEST_OTHER_USER_ID, "other_owner_read")

    await expect(
      coordinator.getOwnerUpload(owner, created.value.uploadId)
    ).resolves.toMatchObject({
      ok: true,
      value: {
        uploadId: created.value.uploadId,
        state: "INTENT_CREATED",
        safeReasonCode: null,
      },
    })
    await expect(coordinator.listOwnerUploads(owner)).resolves.toMatchObject({
      ok: true,
      value: [{ uploadId: created.value.uploadId }],
    })
    await expect(
      coordinator.getOwnerUpload(other, created.value.uploadId)
    ).resolves.toEqual({ ok: true, value: null })
    await expect(coordinator.listOwnerUploads(other)).resolves.toEqual({
      ok: true,
      value: [],
    })
    await expect(
      coordinator.getOwnerUploadDecisionHistory(other, created.value.uploadId)
    ).resolves.toEqual({ ok: true, value: [] })
  })

  it("fails closed for missing or mismatched canonical authority", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const base = createUploadRuntimeAuthority()
    const { authorityDigest: ignoredDigest, ...parentFacts } = base.parent
    void ignoredDigest
    const wrongParentFacts = Object.freeze({
      ...parentFacts,
      parentId: OTHER_PARENT_ID,
    })
    const wrongParent = Object.freeze({
      ...wrongParentFacts,
      authorityDigest: digestUploadParentAuthority(wrongParentFacts),
    })
    const badRetention = Object.freeze({
      ...base,
      retentionPolicy: Object.freeze({
        ...base.retentionPolicy,
        policyDigest: DIGEST_A,
      }),
    })
    runtimeBoundary.resolveRuntime
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(Object.freeze({ ...base, parent: wrongParent }))
      .mockResolvedValueOnce(badRetention)

    for (const suffix of ["missing", "parent", "retention"]) {
      const result = await coordinator.createUploadIntent(
        uploadTestContext(undefined, suffix),
        { ...intentCommand(), idempotencyKey: `intent-${suffix}-authority` }
      )
      expect(result).toMatchObject({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        failure: { code: "FEATURE_INACTIVE" },
      })
    }
    expect(harness.documents("uploads")).toHaveLength(0)
    expect(harness.documents("audit_events")).toHaveLength(0)
  })

  it("persists nothing when the commit fence denies or throws", async () => {
    for (const mode of ["false", "throw"] as const) {
      const harness = createUploadTestHarness()
      if (mode === "false") {
        runtimeBoundary.fenceRuntime.mockResolvedValueOnce(false)
      } else {
        runtimeBoundary.fenceRuntime.mockRejectedValueOnce(
          new Error("synthetic authority fence failure")
        )
      }
      const result = await createUploadCoordinator(harness).createUploadIntent(
        uploadTestContext(undefined, `fence_${mode}`),
        {
          ...intentCommand(),
          idempotencyKey: `intent-fence-${mode}-authority`,
        }
      )
      expect(result).toMatchObject({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        failure: {
          code: mode === "false" ? "FEATURE_INACTIVE" : "UNAVAILABLE",
        },
      })
      expect(harness.documents("uploads")).toEqual([])
      expect(harness.documents("audit_events")).toEqual([])
    }
  })

  it("persists nothing when parent or retention authority changes before creation fence", async () => {
    for (const finalRuntime of [
      createUploadRuntimeAuthority({ parentVersion: 2 }),
      createUploadRuntimeAuthority({ retentionPeriodMs: 2 }),
    ]) {
      const harness = createUploadTestHarness()
      runtimeBoundary.resolveRuntime
        .mockResolvedValueOnce(createUploadRuntimeAuthority())
        .mockResolvedValueOnce(finalRuntime)
      const result = await createUploadCoordinator(harness).createUploadIntent(
        uploadTestContext(
          undefined,
          `creation_race_${finalRuntime.parent.parentVersion}`
        ),
        {
          ...intentCommand(),
          idempotencyKey: `intent-creation-race-${finalRuntime.retentionPolicy.retentionPeriodMs}-${finalRuntime.parent.parentVersion}`,
        }
      )
      expect(result).toMatchObject({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED",
        failure: { code: "FEATURE_INACTIVE" },
      })
      expect(runtimeBoundary.fenceRuntime).not.toHaveBeenCalled()
      expect(harness.documents("uploads")).toEqual([])
      expect(harness.documents("audit_events")).toEqual([])
    }
  })

  it("orders final authority resolution, commit fence, root write, and audit", async () => {
    const harness = createUploadTestHarness()
    const order: string[] = []
    harness.observeOperations((collectionName, operation) => {
      order.push(`${collectionName}.${operation}`)
    })
    runtimeBoundary.resolveRuntime.mockImplementation(async () => {
      order.push("runtime.resolve")
      return createUploadRuntimeAuthority()
    })
    runtimeBoundary.fenceRuntime.mockImplementation(async () => {
      order.push("runtime.fence")
      return true
    })

    const result = await createUploadCoordinator(harness).createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )
    expect(result.ok).toBe(true)
    expect(order).toEqual([
      "uploads.findOne",
      "runtime.resolve",
      "runtime.resolve",
      "runtime.fence",
      "uploads.insertOne",
      "audit_events.insertOne",
    ])
  })

  it("returns the original intent result before consulting unavailable authority", async () => {
    const harness = createUploadTestHarness()
    const coordinator = createUploadCoordinator(harness)
    const first = await coordinator.createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )
    runtimeBoundary.resolveRuntime.mockRejectedValue(
      new Error("runtime must not be consulted on replay")
    )

    const replay = await coordinator.createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )

    expect(first).toEqual(replay)
    expect(runtimeBoundary.resolveRuntime).toHaveBeenCalledTimes(2)
    expect(harness.documents("uploads")).toHaveLength(1)
    expect(harness.documents("audit_events")).toHaveLength(1)
  })

  it("rolls initial root creation back when audit insertion fails", async () => {
    const harness = createUploadTestHarness()
    harness.failNext("audit_events", "insertOne")
    const result = await createUploadCoordinator(harness).createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )

    expect(result).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "UNAVAILABLE" },
    })
    expect(harness.documents("uploads")).toHaveLength(0)
    expect(harness.documents("audit_events")).toHaveLength(0)
  })

  it("strictly parses full roots and owner projections", async () => {
    const harness = createUploadTestHarness()
    await createUploadCoordinator(harness).createUploadIntent(
      uploadTestContext(),
      intentCommand()
    )
    const stored = harness.documents("uploads")[0]!
    const malformedRoots = [
      { ...structuredClone(stored), unexpected: true },
      Object.fromEntries(
        Object.entries(structuredClone(stored)).filter(
          ([field]) => field !== "purposePolicyDigest"
        )
      ),
      { ...structuredClone(stored), schemaVersion: 4 },
      { ...structuredClone(stored), version: 2 },
      { ...structuredClone(stored), sourceManifest: {} },
      {
        ...structuredClone(stored),
        targetSet: {
          ...(structuredClone(stored.targetSet) as Record<string, unknown>),
          targetCount: 1,
        },
      },
      {
        ...structuredClone(stored),
        referenceEpoch: 1,
        activeReferenceCount: 1,
        activeReferenceSetDigest: DIGEST_A,
      },
      { ...structuredClone(stored), deletionReceiptId: RECEIPT_ID },
      { ...structuredClone(stored), purgeEligibleAt: new Date(NOW) },
    ]
    for (const malformed of malformedRoots) {
      expect(() => mapUploadDocumentToRecord(malformed)).toThrow(
        PersistenceDocumentError
      )
    }

    const safeProjection = projection(stored, UPLOAD_OWNER_PROJECTION)
    expect(Object.keys(safeProjection).sort()).toEqual(
      Object.keys(UPLOAD_OWNER_PROJECTION).sort()
    )
    expect(mapUploadOwnerProjection(safeProjection)).not.toHaveProperty(
      "ownerUserId"
    )
    expect(() =>
      mapUploadOwnerProjection({
        ...safeProjection,
        ownerUserId: stored.ownerUserId,
      })
    ).toThrow(PersistenceDocumentError)
  })

  it("strictly round-trips decision evidence and its redacted projection", () => {
    const stored = mapUploadDecisionToDocument(decision())
    expect(mapUploadDecisionDocumentToRecord(stored)).toEqual(decision())
    expect(() =>
      mapUploadDecisionDocumentToRecord({
        ...stored,
        rawProviderBody: "secret",
      })
    ).toThrow(PersistenceDocumentError)
    expect(() =>
      mapUploadDecisionDocumentToRecord({
        ...stored,
        acceptedUploadVersion: stored.expectedUploadVersion,
      })
    ).toThrow(PersistenceDocumentError)

    const safeProjection = projection(stored, UPLOAD_DECISION_OWNER_PROJECTION)
    const parsed = mapUploadDecisionDocumentToOwnerProjection(safeProjection)
    expect(parsed).toMatchObject({
      decisionType: "MALWARE_SCAN",
      result: "SAFE",
      publicReasonCode: "UPLOAD_PENDING",
    })
    expect(parsed).not.toHaveProperty("internalReasonCode")
    expect(parsed).not.toHaveProperty("providerCode")
  })

  it("strictly parses both object-backed and objectless deletion receipts", () => {
    for (const withObjects of [false, true]) {
      const receipt = deletionReceipt(withObjects)
      const stored = mapUploadDeletionReceiptToDocument(receipt)
      expect(mapUploadDeletionReceiptDocumentToRecord(stored)).toEqual(receipt)
      expect(() =>
        mapUploadDeletionReceiptDocumentToRecord({
          ...stored,
          receiptDigest: DIGEST_F,
        })
      ).toThrow(PersistenceDocumentError)
      expect(() =>
        mapUploadDeletionReceiptDocumentToRecord({
          ...stored,
          cleanupProviderSecret: "secret",
        })
      ).toThrow(PersistenceDocumentError)
    }

    const objectless = mapUploadDeletionReceiptToDocument(
      deletionReceipt(false)
    )
    expect(() =>
      mapUploadDeletionReceiptDocumentToRecord({
        ...objectless,
        noSourceProofDigest: null,
      })
    ).toThrow(PersistenceDocumentError)

    const objectBacked = mapUploadDeletionReceiptToDocument(
      deletionReceipt(true)
    )
    expect(() =>
      mapUploadDeletionReceiptDocumentToRecord({
        ...objectBacked,
        objectOutcomes: [...objectBacked.objectOutcomes].reverse(),
      })
    ).toThrow(PersistenceDocumentError)
  })
})
