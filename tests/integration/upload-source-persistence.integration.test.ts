import { createHash, randomUUID } from "node:crypto"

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
import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { mapServiceGigHeadToDocument } from "@/lib/db/repositories/service-gig-document"
import {
  mapUploadDocumentToRecord,
  mapUploadRecordToDocument,
} from "@/lib/db/repositories/upload-document"
import { createSystemWorkerRepositoryContext } from "@/lib/db/repositories/repository.types"
import { createUploadRepository } from "@/lib/db/repositories/upload.repository"
import { runRequiredSystemWorkerTransaction } from "@/lib/db/run-with-transaction"
import { createUploadCoordinator } from "@/lib/uploads/coordinator"
import type {
  UploadObjectManifest,
  UploadRecord,
} from "@/lib/uploads/contracts"
import { createUploadObjectManifest } from "@/lib/uploads/manifest"
import {
  completeServiceMediaUpload,
  createServiceMediaUploadIntent,
  loadServiceMediaUploadRuntime,
} from "@/lib/uploads/authority"
import { storeFakeUploadBytes } from "@/lib/uploads/transfer"
import { getApprovedUploadPurposePolicy } from "@/lib/uploads/policy"
import { authoritativeSourceBytesForUpload } from "@/lib/uploads/policy"
import {
  deriveServiceMediaParentAuthority,
  resolveServiceMediaParent,
} from "@/lib/uploads/service-media-parent-authority"
import { createInitialUploadRetention } from "@/lib/uploads/retention"
import {
  createUploadTestHarness,
  createUploadRuntimeAuthority,
  TEST_OTHER_USER_ID,
  TEST_PARENT_ID,
  uploadTestContext,
} from "@/tests/unit/db/upload-test-harness"
import { getApprovedUploadRetentionPolicy } from "@/lib/uploads/retention"
import {
  computeGovernanceWorkNextAttemptAt,
  P3_2A_FAKE_PROVIDER_REGISTRY,
} from "@/lib/uploads/governance-work"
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
const SCAN_POLICY_DIGEST = "d".repeat(64)

function systemContext(leaseOwnerId: string) {
  return createSystemWorkerRepositoryContext({
    requestId: `req-${leaseOwnerId}`,
    correlationId: `corr-${leaseOwnerId}`,
    commandDigest: "e".repeat(64),
    systemWorker: {
      principalType: "SYSTEM_WORKER",
      principalCode: "service-media-governance-worker-v1",
      leaseOwnerId,
    },
  })
}

function authContext(
  ownerUserId = OWNER_ID,
  requestId = "service-media-fake-runtime"
): AuthenticatedAccountApiContext {
  return {
    ok: true,
    config: { mongodb: { dbName: "jnbk-test" } },
    repositoryContext: uploadTestContext(ownerUserId, requestId),
    principal: { userId: ownerUserId },
  } as AuthenticatedAccountApiContext
}

function pngBytes(): Buffer {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64"
  )
}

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
  const approved = getApprovedUploadPurposePolicy("service_media")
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

async function seedServiceMediaIntent(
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
  const record = toServiceMediaRecord(template, uploadId)
  harness.replace(
    "uploads",
    template.uploadId,
    mapUploadRecordToDocument(record)
  )
  return { context, uploadId, record }
}

beforeEach(() => {
  vi.clearAllMocks()
  runtimeBoundary.now.mockImplementation(() => new Date(NOW.getTime()))
  runtimeBoundary.fenceRuntime.mockResolvedValue(true)
})

describe("service media source persistence (fake harness)", () => {
  it("completes the exact owner-bound fake source once and replays without rebinding", async () => {
    const harness = createUploadTestHarness()
    const service = createServiceGigHeadRecord({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      createIdempotencyKeyDigest: CREATE_DIGEST,
    })
    await harness.db
      .collection<Record<string, unknown>>("services")
      .insertOne(mapServiceGigHeadToDocument(service) as never)
    const store = new Map()
    const auth = authContext()
    const runtime = await loadServiceMediaUploadRuntime(auth, {
      client: harness.client,
      db: harness.db,
      testOnlyEnabled: true,
      transferStore: store,
    })
    const bytes = pngBytes()
    const intent = await createServiceMediaUploadIntent({
      auth,
      runtime,
      idempotencyKey: "service-media-fake-intent",
      body: {
        parent: { type: "service_gig", id: SERVICE_ID },
        purpose: "service_media",
        filename: "cover.png",
        declaredMimeType: "image/png",
        declaredSizeBytes: bytes.length,
        declaredSha256: createHash("sha256").update(bytes).digest("hex"),
      },
    })
    expect(intent.ok).toBe(true)
    if (!intent.ok) throw new Error(intent.code)
    const [capabilityId] = [...store.keys()]
    expect(capabilityId).toBeDefined()
    storeFakeUploadBytes(store, capabilityId!, bytes, new Date())

    const completionCommand = Object.freeze({
      auth,
      runtime,
      uploadId: intent.value.uploadId,
      body: { expectedUploadVersion: 1 },
      idempotencyKey: "service-media-fake-complete",
    })
    const [completed, concurrentReplay] = await Promise.all([
      completeServiceMediaUpload(completionCommand),
      completeServiceMediaUpload(completionCommand),
    ])
    const replay = await completeServiceMediaUpload(completionCommand)
    const conflict = await completeServiceMediaUpload({
      auth,
      runtime,
      uploadId: intent.value.uploadId,
      body: { expectedUploadVersion: 2 },
      idempotencyKey: "service-media-fake-complete",
    })
    const foreign = await completeServiceMediaUpload({
      auth: authContext(TEST_OTHER_USER_ID, "service-media-foreign-complete"),
      runtime,
      uploadId: intent.value.uploadId,
      body: { expectedUploadVersion: 1 },
      idempotencyKey: "service-media-fake-complete",
    })

    expect(completed).toMatchObject({
      ok: true,
      value: { uploadId: intent.value.uploadId, version: 2 },
    })
    expect(replay).toEqual(completed)
    expect(concurrentReplay).toEqual(completed)
    expect(conflict).toMatchObject({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
    expect(foreign).toMatchObject({ ok: false, code: "RESOURCE_NOT_FOUND" })
    const stored = mapUploadDocumentToRecord(harness.documents("uploads")[0]!)
    expect(stored).toMatchObject({
      state: "OBJECT_RECEIVED",
      authoritativeMetadata: {
        detectedMimeType: "image/png",
        actualSizeBytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      },
    })
    expect(stored.sourceManifest?.storageProvider).toBe("TEST_FAKE")
    expect(stored.state).not.toBe("FINALIZED")
    expect(JSON.stringify(completed)).not.toMatch(
      /object[-_ ]?key|bucket|manifest|checksum|sha256|provider/iu
    )
  })

  it("persists server-owned service_media intent roots with stable parent authority", async () => {
    const harness = createUploadTestHarness()
    const { record } = await seedServiceMediaIntent(
      harness,
      "service-media-source-intent"
    )
    const stored = mapUploadDocumentToRecord(harness.documents("uploads")[0]!)

    expect(stored).toMatchObject({
      purpose: "service_media",
      parentType: "service_gig",
      parentId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      state: "INTENT_CREATED",
      version: 1,
      sourceManifest: null,
    })
    expect(stored.parentAuthorityDigest).toBe(
      deriveServiceMediaParentAuthority({
        serviceId: SERVICE_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        createIdempotencyKeyDigest: CREATE_DIGEST,
      }).authorityDigest
    )
    expect(stored.purposePolicyDigest).toBe(
      getApprovedUploadPurposePolicy("service_media")?.policyDigest
    )
    expect(JSON.stringify(stored)).not.toMatch(/secret|credential|bucket/i)
    expect(record.uploadId).toBe(stored.uploadId)
  })

  it("grounds completed source bytes on the governed upload record", async () => {
    const harness = createUploadTestHarness()
    const { record } = await seedServiceMediaIntent(
      harness,
      "service-media-source-complete"
    )
    const manifest = sourceManifest()
    const completed = toServiceMediaRecord(record, record.uploadId, {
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
      record.uploadId,
      mapUploadRecordToDocument(completed)
    )

    const stored = mapUploadDocumentToRecord(harness.documents("uploads")[0]!)
    expect(stored.sourceManifest).toMatchObject({
      actualSizeBytes: 256,
      detectedMimeType: "image/png",
      checksumDigest: SOURCE_DIGEST,
    })
    expect(authoritativeSourceBytesForUpload(stored)).toBe(256)
  })

  it("persists strict v7 ACTIVE malware claims and reclaims exactly five under a distinct worker", async () => {
    const harness = createUploadTestHarness()
    const repository = createUploadRepository({ db: harness.db })
    const { record } = await seedServiceMediaIntent(
      harness,
      "service-media-root-v7"
    )
    const manifest = sourceManifest()
    const queued = toServiceMediaRecord(record, record.uploadId, {
      state: "SCAN_PENDING",
      version: 4,
      sourceManifest: manifest,
      targetSet: targetSetForSource(manifest),
      authoritativeMetadata: Object.freeze({
        detectedMimeType: "image/png",
        actualSizeBytes: 256,
        sha256: SOURCE_DIGEST,
      }),
      nextAttemptAt: null,
      malwareScheduleOriginAt: new Date(NOW.getTime()),
      updatedAt: new Date(NOW.getTime()),
    })
    harness.replace(
      "uploads",
      record.uploadId,
      mapUploadRecordToDocument(queued)
    )

    const workers = [
      systemContext("worker-root-v7-0001"),
      systemContext("worker-root-v7-0002"),
    ] as const
    const upgraded = await runRequiredSystemWorkerTransaction(
      harness.client,
      workers[0],
      (context) =>
        repository.upgradeServiceMediaRootToV7(context, {
          uploadId: queued.uploadId,
          expectedRootVersion: queued.version,
        })
    )
    expect(upgraded.ok).toBe(true)
    if (!upgraded.ok) throw new Error(upgraded.code)
    let root = upgraded.value
    const firstDue = computeGovernanceWorkNextAttemptAt(NOW, 1, root.uploadId)
    expect(root).toMatchObject({
      schemaVersion: 7,
      state: "SCAN_PENDING",
      scanAttemptNumber: 0,
      currentScanAttempt: null,
      scanAttemptReceipts: [],
      malwareScheduleOriginAt: NOW,
      nextAttemptAt: firstDue,
    })
    const upgradedDocument = harness.documents("uploads")[0]!
    expect(() =>
      mapUploadDocumentToRecord({
        ...upgradedDocument,
        nextAttemptAt: new Date(firstDue!.getTime() + 1),
      })
    ).toThrow()
    const untrustedProvider = await runRequiredSystemWorkerTransaction(
      harness.client,
      workers[0],
      (context) =>
        repository.claimServiceMediaMalwareScan(context, {
          uploadId: root.uploadId,
          expectedRootVersion: root.version,
          expectedGovernanceEpoch: root.governanceEpoch,
          attemptId: randomUUID(),
          leaseId: randomUUID(),
          sourceManifestDigest: manifest.manifestDigest,
          sourceObjectVersion: manifest.objectVersion,
          sourceSha256: manifest.checksumDigest,
          sourceSizeBytes: manifest.actualSizeBytes,
          scanPolicyId: P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
          scanPolicyVersion:
            P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
          scanPolicyDigest: SCAN_POLICY_DIGEST,
          providerCode: "attacker-relabeled-malware-v1",
          claimedAt: firstDue!,
          leaseExpiresAt: new Date(firstDue!.getTime() + 300_000),
        })
    )
    expect(untrustedProvider).toMatchObject({
      ok: false,
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(harness.documents("uploads")[0]).toEqual(upgradedDocument)
    const legacyOwnerScan = await createUploadCoordinator(
      harness
    ).startUploadScan(uploadTestContext(OWNER_ID, "legacy-v7-scan"), {
      uploadId: root.uploadId,
      expectedUploadVersion: root.version,
    })
    expect(legacyOwnerScan).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(harness.documents("uploads")[0]).toEqual(upgradedDocument)

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const claimantIndex = (attempt - 1) % 2
      const reclaimerIndex = claimantIndex === 0 ? 1 : 0
      const dueAt = root.nextAttemptAt
      if (!dueAt) throw new Error("missing immutable malware due slot")
      const claimedAt = new Date(
        Math.max(dueAt.getTime(), root.updatedAt.getTime() + 1)
      )
      const leaseExpiresAt = new Date(claimedAt.getTime() + 300_000)
      const attemptId = randomUUID()
      const leaseId = randomUUID()
      const claimed = await runRequiredSystemWorkerTransaction(
        harness.client,
        workers[claimantIndex],
        (context) =>
          repository.claimServiceMediaMalwareScan(context, {
            uploadId: root.uploadId,
            expectedRootVersion: root.version,
            expectedGovernanceEpoch: root.governanceEpoch,
            attemptId,
            leaseId,
            sourceManifestDigest: manifest.manifestDigest,
            sourceObjectVersion: manifest.objectVersion,
            sourceSha256: manifest.checksumDigest,
            sourceSizeBytes: manifest.actualSizeBytes,
            scanPolicyId:
              P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
            scanPolicyVersion:
              P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
            scanPolicyDigest: SCAN_POLICY_DIGEST,
            providerCode:
              P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode,
            claimedAt,
            leaseExpiresAt,
          })
      )
      expect(claimed.ok, `attempt=${attempt} ${JSON.stringify(claimed)}`).toBe(
        true
      )
      if (!claimed.ok) throw new Error(claimed.code)
      root = claimed.value.root
      const claimedRootVersion = root.version
      expect(root.currentScanAttempt).toMatchObject({
        status: "ACTIVE",
        attemptNumber: attempt,
        attemptId,
        leaseId,
        leaseOwnerId: workers[claimantIndex].systemWorker.leaseOwnerId,
      })
      expect(root.scanAttemptNumber).toBe(attempt)
      expect(root.scanAttemptReceipts).toHaveLength(attempt - 1)

      if (attempt === 1) {
        const activeDocument = harness.documents("uploads")[0]!
        expect(activeDocument).toMatchObject({
          schemaVersion: 7,
          state: "SCANNING",
          currentScanAttempt: { status: "ACTIVE" },
          scanAttemptReceipts: [],
        })
        expect(
          mapUploadRecordToDocument(mapUploadDocumentToRecord(activeDocument))
        ).toEqual(activeDocument)
        const sameOwner = await runRequiredSystemWorkerTransaction(
          harness.client,
          workers[claimantIndex],
          (context) =>
            repository.reclaimExpiredServiceMediaMalwareScan(context, {
              uploadId: root.uploadId,
              expectedRootVersion: root.version,
              expectedGovernanceEpoch: root.governanceEpoch,
              attemptId,
              leaseId,
              expiredLeaseOwnerId:
                workers[claimantIndex].systemWorker.leaseOwnerId,
              claimReceiptDigest: claimed.value.claim.claimReceiptDigest,
              reclaimedAt: leaseExpiresAt,
            })
        )
        expect(sameOwner).toMatchObject({
          ok: false,
          failure: { code: "VERSION_CONFLICT" },
        })
        const early = await runRequiredSystemWorkerTransaction(
          harness.client,
          workers[reclaimerIndex],
          (context) =>
            repository.reclaimExpiredServiceMediaMalwareScan(context, {
              uploadId: root.uploadId,
              expectedRootVersion: root.version,
              expectedGovernanceEpoch: root.governanceEpoch,
              attemptId,
              leaseId,
              expiredLeaseOwnerId:
                workers[claimantIndex].systemWorker.leaseOwnerId,
              claimReceiptDigest: claimed.value.claim.claimReceiptDigest,
              reclaimedAt: new Date(leaseExpiresAt.getTime() - 1),
            })
        )
        expect(early).toMatchObject({
          ok: false,
          failure: { code: "VERSION_CONFLICT" },
        })
      }

      const reclaimed = await runRequiredSystemWorkerTransaction(
        harness.client,
        workers[reclaimerIndex],
        (context) =>
          repository.reclaimExpiredServiceMediaMalwareScan(context, {
            uploadId: root.uploadId,
            expectedRootVersion: root.version,
            expectedGovernanceEpoch: root.governanceEpoch,
            attemptId,
            leaseId,
            expiredLeaseOwnerId:
              workers[claimantIndex].systemWorker.leaseOwnerId,
            claimReceiptDigest: claimed.value.claim.claimReceiptDigest,
            reclaimedAt: leaseExpiresAt,
          })
      )
      expect(reclaimed.ok).toBe(true)
      if (!reclaimed.ok) throw new Error(reclaimed.code)
      root = reclaimed.value
      expect(root.version).toBe(claimedRootVersion)
      expect(root.governanceEpoch).toBe(
        claimed.value.claim.governanceEpochAtClaim
      )
      expect(root.currentScanAttempt).toBeNull()
      expect(root.scanAttemptNumber).toBe(attempt)
      expect(root.scanAttemptReceipts).toHaveLength(attempt)
      expect(root.scanAttemptReceipts.at(-1)).toMatchObject({
        result: "RETRYABLE_FAILURE",
        failureCode: "LEASE_EXPIRED",
      })
      expect(root.nextAttemptAt).toEqual(
        attempt < 5
          ? computeGovernanceWorkNextAttemptAt(NOW, attempt + 1, root.uploadId)
          : null
      )
    }

    const stored = harness.documents("uploads")[0]!
    expect(stored).toMatchObject({
      schemaVersion: 7,
      state: "SCAN_ERROR",
      scanAttemptNumber: 5,
      currentScanAttempt: null,
      nextAttemptAt: null,
    })
    expect(stored.scanAttemptReceipts).toHaveLength(5)
    const forbiddenSixth = await runRequiredSystemWorkerTransaction(
      harness.client,
      workers[0],
      (context) =>
        repository.claimServiceMediaMalwareScan(context, {
          uploadId: root.uploadId,
          expectedRootVersion: root.version,
          expectedGovernanceEpoch: root.governanceEpoch,
          attemptId: randomUUID(),
          leaseId: randomUUID(),
          sourceManifestDigest: manifest.manifestDigest,
          sourceObjectVersion: manifest.objectVersion,
          sourceSha256: manifest.checksumDigest,
          sourceSizeBytes: manifest.actualSizeBytes,
          scanPolicyId: P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyId,
          scanPolicyVersion:
            P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.scanPolicyVersion,
          scanPolicyDigest: SCAN_POLICY_DIGEST,
          providerCode: P3_2A_FAKE_PROVIDER_REGISTRY.MALWARE_SCAN.providerCode,
          claimedAt: new Date(root.updatedAt.getTime() + 1),
          leaseExpiresAt: new Date(root.updatedAt.getTime() + 300_001),
        })
    )
    expect(forbiddenSixth).toMatchObject({
      ok: false,
      failure: { code: "VERSION_CONFLICT" },
    })
    expect(
      mapUploadRecordToDocument(mapUploadDocumentToRecord(stored))
    ).toEqual(stored)
    expect(() =>
      mapUploadDocumentToRecord({ ...stored, scanAttemptNumber: 4 })
    ).toThrow()
    const { scanAttemptReceipts: ignoredHistory, ...missingHistory } = stored
    void ignoredHistory
    expect(() => mapUploadDocumentToRecord(missingHistory)).toThrow()
  })
})
