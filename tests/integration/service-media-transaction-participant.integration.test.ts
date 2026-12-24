import { randomUUID } from "node:crypto"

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

import { digestTargetSet } from "@/lib/uploads/canonical"
import {
  mapUploadDocumentToRecord,
  mapUploadRecordToDocument,
} from "@/lib/db/repositories/upload-document"
import { mapServiceGigHeadToDocument } from "@/lib/db/repositories/service-gig-document"
import { mapUploadReferenceDocumentToRecord } from "@/lib/db/repositories/upload-reference-document"
import { createUploadCoordinator } from "@/lib/uploads/coordinator"
import type {
  UploadObjectManifest,
  UploadRecord,
} from "@/lib/uploads/contracts"
import { createUploadObjectManifest } from "@/lib/uploads/manifest"
import { createRuntimeEnabledPurposePolicy } from "@/lib/uploads/policy"
import {
  createInitialUploadRetention,
  createRuntimeEnabledRetentionPolicy,
  getApprovedUploadEvidenceRetentionPolicy,
} from "@/lib/uploads/retention"
import { resolveServiceMediaParent } from "@/lib/uploads/service-media-parent-authority"
import { createRepositoryTransactionAttemptIdentity } from "@/lib/db/repositories/repository.types"
import { createServiceMediaUploadTransactionParticipant } from "@/lib/uploads/service-media-transaction-participant"
import {
  createUploadTestHarness,
  createUploadRuntimeAuthority,
  TEST_PARENT_ID,
  uploadTestContext,
} from "@/tests/unit/db/upload-test-harness"
import { getApprovedUploadRetentionPolicy } from "@/lib/uploads/retention"
import {
  createServiceGigHeadRecord,
  OWNER_ID,
  PROVIDER_ID,
  SERVICE_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"

const NOW = new Date("2026-08-30T09:21:00.000Z")
const SOURCE_MANIFEST_ID = "77777777-7777-4777-8777-777777777777"
const SOURCE_DIGEST = "a".repeat(64)
const CREATE_DIGEST = "c".repeat(64)

function sourceManifest(): UploadObjectManifest {
  const result = createUploadObjectManifest({
    manifestId: SOURCE_MANIFEST_ID,
    storageProvider: "TEST_FAKE",
    objectKey: "p3.service-media.server-owned-key",
    objectVersion: "fake-v1",
    checksumDigest: SOURCE_DIGEST,
    actualSizeBytes: 256,
    detectedMimeType: "image/png",
    bindingPolicyId: "service-media-source-bind-v1",
    bindingPolicyVersion: "v1",
    boundAt: NOW,
  })
  if (!result.ok) throw new Error(result.message)
  return result.value
}

function targetSetForSource(manifest: UploadObjectManifest) {
  const facts = Object.freeze({
    schemaVersion: 1 as const,
    sourceManifestDigest: manifest.manifestDigest,
    targetCount: 0,
    targets: Object.freeze([]),
  })
  return Object.freeze({
    ...facts,
    targetSetDigest: digestTargetSet(facts),
  })
}

function serviceMediaRuntimeAuthority() {
  const purposePolicy = createRuntimeEnabledPurposePolicy("service_media")
  const retentionPolicy = createRuntimeEnabledRetentionPolicy("service_media")
  const evidenceRetentionPolicy =
    getApprovedUploadEvidenceRetentionPolicy("service_media")
  if (!purposePolicy || !retentionPolicy || !evidenceRetentionPolicy) {
    throw new Error("Service media runtime fixture is unavailable")
  }
  return Object.freeze({
    purposePolicy,
    retentionPolicy,
    evidenceRetentionPolicy,
    parent: resolveServiceMediaParent({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      createIdempotencyKeyDigest: CREATE_DIGEST,
      actorUserId: OWNER_ID,
    }),
  })
}

function avatarIntentCommand(idempotencyKey: string) {
  return Object.freeze({
    idempotencyKey,
    purpose: "avatar" as const,
    parentType: "account_profile" as const,
    parentId: TEST_PARENT_ID,
    filename: "cover.png",
    declaredMimeType: "image/png",
    declaredSizeBytes: 256,
    declaredSha256: SOURCE_DIGEST,
  })
}

function toServiceMediaRecord(
  template: UploadRecord,
  uploadId: string,
  overrides: Partial<UploadRecord> = {}
): UploadRecord {
  const approved = createRuntimeEnabledPurposePolicy("service_media")
  const retention = getApprovedUploadRetentionPolicy("service_media")
  if (!approved || !retention) {
    throw new Error("Approved service media policy is unavailable")
  }
  const parent = resolveServiceMediaParent({
    serviceId: SERVICE_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    createIdempotencyKeyDigest: CREATE_DIGEST,
    actorUserId: OWNER_ID,
  })
  return Object.freeze({
    ...template,
    uploadId,
    ownerUserId: OWNER_ID,
    purpose: "service_media",
    parentType: "service_gig",
    parentId: SERVICE_ID,
    parentVersion: parent.parentVersion,
    parentRelationship: "OWNER",
    parentAuthorityDigest: parent.authorityDigest,
    maximumExposure: approved.maximumExposure,
    exposureClass: approved.exposureClass,
    purposePolicyVersion: approved.policyVersion,
    purposePolicyDigest: approved.policyDigest,
    governancePolicyVersion: approved.governancePolicyVersion,
    retentionPolicyVersion: approved.retentionPolicyVersion,
    retentionClass: approved.retentionClass,
    retention: createInitialUploadRetention(retention),
    ...overrides,
  })
}

async function seedCompletedServiceMediaUpload(
  harness: ReturnType<typeof createUploadTestHarness>,
  idempotencyKey: string
) {
  const coordinator = createUploadCoordinator(harness)
  const context = uploadTestContext(OWNER_ID, idempotencyKey)
  runtimeBoundary.resolveRuntime.mockResolvedValue(
    createUploadRuntimeAuthority({
      actorUserId: OWNER_ID,
      ownerUserId: OWNER_ID,
    })
  )
  const created = await coordinator.createUploadIntent(
    context,
    avatarIntentCommand(idempotencyKey)
  )
  expect(created.ok).toBe(true)
  if (!created.ok) throw new Error(created.code)
  const template = mapUploadDocumentToRecord(harness.documents("uploads")[0]!)
  const uploadId = randomUUID()
  const manifest = sourceManifest()
  const record = toServiceMediaRecord(template, uploadId, {
    state: "OBJECT_RECEIVED",
    version: 2,
    sourceManifest: manifest,
    targetSet: targetSetForSource(manifest),
    authoritativeMetadata: Object.freeze({
      detectedMimeType: "image/png",
      actualSizeBytes: 256,
      sha256: SOURCE_DIGEST,
    }),
  })
  harness.replace(
    "uploads",
    template.uploadId,
    mapUploadRecordToDocument(record)
  )
  await harness.db.collection<Record<string, unknown>>("services").insertOne(
    mapServiceGigHeadToDocument(
      createServiceGigHeadRecord({
        serviceId: SERVICE_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        createIdempotencyKeyDigest: CREATE_DIGEST,
      })
    ) as never
  )
  return { context, uploadId }
}

beforeEach(() => {
  vi.clearAllMocks()
  runtimeBoundary.now.mockImplementation(() => new Date(NOW.getTime()))
  runtimeBoundary.fenceRuntime.mockResolvedValue(true)
})

describe("service media transaction participant (fake harness)", () => {
  it("attaches an exact v2 subject binding in the caller transaction without nesting", async () => {
    const harness = createUploadTestHarness()
    const participant = createServiceMediaUploadTransactionParticipant({
      db: harness.db,
    })
    const { context, uploadId } = await seedCompletedServiceMediaUpload(
      harness,
      "participant-v2-success"
    )
    const service = createServiceGigHeadRecord({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      createIdempotencyKeyDigest: CREATE_DIGEST,
    })
    runtimeBoundary.resolveRuntime.mockResolvedValue(
      serviceMediaRuntimeAuthority()
    )
    const beforeTransactions = harness.transactionCount()
    const session = harness.client.startSession()
    let result
    await session.withTransaction(async () => {
      result = await participant.applyDraftBindingDelta(
        {
          ...context,
          session,
          transactionAttemptIdentity:
            createRepositoryTransactionAttemptIdentity(),
        },
        {
          service,
          expectedServiceVersion: service.version,
          attach: [
            {
              uploadId,
              displayOrder: 0,
              altText: "  Studio cover  ",
              idempotencyKey: "attach-service-media-v2",
            },
          ],
          detach: [],
          activeBindings: [
            {
              uploadId,
              governanceEpoch: 0,
              displayOrder: 0,
              altText: "Studio cover",
            },
          ],
        }
      )
      if (!result?.ok)
        throw new Error(`participant rejected: ${JSON.stringify(result)}`)
    })

    expect(result).toMatchObject({ ok: true })
    expect(harness.transactionCount()).toBe(beforeTransactions + 1)
    const reference = mapUploadReferenceDocumentToRecord(
      harness.documents("upload_references")[0]
    )
    expect(reference).toMatchObject({
      purpose: "service_media",
      referenceType: "PARENT_BINDING",
      resourceType: "service_gig",
      resourceId: SERVICE_ID,
      resourceVersion: 1,
      subjectType: "service_gig",
      subjectId: SERVICE_ID,
      subjectVersion: 1,
      displayOrder: 0,
      governanceEpoch: 0,
      altText: "Studio cover",
      state: "ACTIVE",
    })
  })

  it("rolls back caller Service and upload/reference writes after an injected failure", async () => {
    const harness = createUploadTestHarness()
    const participant = createServiceMediaUploadTransactionParticipant({
      db: harness.db,
    })
    const { context, uploadId } = await seedCompletedServiceMediaUpload(
      harness,
      "participant-rollback"
    )
    const service = createServiceGigHeadRecord({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      createIdempotencyKeyDigest: CREATE_DIGEST,
    })
    runtimeBoundary.resolveRuntime.mockResolvedValue(
      serviceMediaRuntimeAuthority()
    )
    const beforeService = harness.documents("services")
    const beforeUploads = harness.documents("uploads")
    const beforeAudits = harness.documents("audit_events")
    harness.failNext("uploads", "findOneAndUpdate")
    const session = harness.client.startSession()

    await expect(
      session.withTransaction(async () => {
        await harness.db
          .collection("services")
          .findOneAndUpdate(
            { _id: SERVICE_ID } as never,
            {
              $set: { updatedAt: new Date("2026-08-30T09:22:00.000Z") },
            } as never,
            { session }
          )
        const result = await participant.applyDraftBindingDelta(
          {
            ...context,
            session,
            transactionAttemptIdentity:
              createRepositoryTransactionAttemptIdentity(),
          },
          {
            service,
            expectedServiceVersion: service.version,
            attach: [
              {
                uploadId,
                displayOrder: 0,
                idempotencyKey: "attach-service-media-rollback",
              },
            ],
            detach: [],
            activeBindings: [{ uploadId, governanceEpoch: 0, displayOrder: 0 }],
          }
        )
        if (!result.ok) throw new Error("abort caller transaction")
      })
    ).rejects.toThrow(/abort caller transaction/u)

    expect(harness.documents("services")).toEqual(beforeService)
    expect(harness.documents("uploads")).toEqual(beforeUploads)
    expect(harness.documents("upload_references")).toEqual([])
    expect(harness.documents("audit_events")).toEqual(beforeAudits)
  })

  it("fails closed inside the caller session when runtime authority is inactive", async () => {
    const harness = createUploadTestHarness()
    const participant = createServiceMediaUploadTransactionParticipant({
      db: harness.db,
    })
    const { context, uploadId } = await seedCompletedServiceMediaUpload(
      harness,
      "participant-attach"
    )
    const service = createServiceGigHeadRecord({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      createIdempotencyKeyDigest: CREATE_DIGEST,
    })

    const session = harness.client.startSession()
    let result
    await session.withTransaction(async () => {
      result = await participant.applyDraftBindingDelta(
        {
          ...context,
          session,
          transactionAttemptIdentity:
            createRepositoryTransactionAttemptIdentity(),
        },
        {
          service,
          expectedServiceVersion: service.version,
          attach: [
            {
              uploadId,
              displayOrder: 0,
              idempotencyKey: "attach-service-media-001",
            },
          ],
          detach: [],
          activeBindings: [{ uploadId, governanceEpoch: 0, displayOrder: 0 }],
        }
      )
    })

    expect(result).toMatchObject({
      ok: false,
      code: "FEATURE_INACTIVE",
    })
    expect(harness.documents("upload_references")).toHaveLength(0)
  })

  it("denies cross-service parent authority without leaking parent secrets", async () => {
    const harness = createUploadTestHarness()
    const participant = createServiceMediaUploadTransactionParticipant({
      db: harness.db,
    })
    const { context, uploadId } = await seedCompletedServiceMediaUpload(
      harness,
      "participant-idor"
    )
    const foreignService = createServiceGigHeadRecord({
      serviceId: "99999999-9999-4999-8999-999999999999",
      ownerUserId: OWNER_ID,
      providerProfileId: "88888888-8888-4888-8888-888888888888",
      createIdempotencyKeyDigest: "d".repeat(64),
    })

    const session = harness.client.startSession()
    let denied
    await session.withTransaction(async () => {
      denied = await participant.applyDraftBindingDelta(
        {
          ...context,
          session,
          transactionAttemptIdentity:
            createRepositoryTransactionAttemptIdentity(),
        },
        {
          service: foreignService,
          expectedServiceVersion: foreignService.version,
          attach: [
            {
              uploadId,
              displayOrder: 0,
              idempotencyKey: "attach-service-media-idor",
            },
          ],
          detach: [],
          activeBindings: [{ uploadId, governanceEpoch: 0, displayOrder: 0 }],
        }
      )
    })

    expect(denied).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(JSON.stringify(denied)).not.toMatch(
      /providerProfileId|createIdempotencyKeyDigest|objectKey/i
    )
    expect(harness.documents("upload_references")).toHaveLength(0)
  })

  it("enforces active quota before attaching another reference", async () => {
    const harness = createUploadTestHarness()
    const participant = createServiceMediaUploadTransactionParticipant({
      db: harness.db,
    })
    const { context, uploadId } = await seedCompletedServiceMediaUpload(
      harness,
      "participant-quota"
    )
    const service = createServiceGigHeadRecord({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      createIdempotencyKeyDigest: CREATE_DIGEST,
    })
    const session = harness.client.startSession()
    let denied
    await session.withTransaction(async () => {
      denied = await participant.applyDraftBindingDelta(
        {
          ...context,
          session,
          transactionAttemptIdentity:
            createRepositoryTransactionAttemptIdentity(),
        },
        {
          service,
          expectedServiceVersion: service.version,
          attach: [
            {
              uploadId,
              displayOrder: 0,
              idempotencyKey: "attach-service-media-quota",
            },
          ],
          detach: [],
          activeBindings: Array.from({ length: 11 }, (_, index) => ({
            uploadId:
              index === 0
                ? uploadId
                : `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
            governanceEpoch: 0,
            displayOrder: index,
          })),
        }
      )
    })

    expect(denied).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
  })
})
