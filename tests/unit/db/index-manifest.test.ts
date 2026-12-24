import { describe, expect, it } from "vitest"

import { COLLECTION_NAMES } from "@/lib/db/collection-names"
import {
  evaluateUploadIndexPartialPredicate,
  getUploadIndexKeyTuple,
  INDEX_MANIFEST,
  INDEX_MANIFEST_VERSION,
  P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST,
  P4_1_RESERVED_SERVICE_PUBLICATION_INDEX_MANIFEST,
  RESERVED_INDEX_MANIFEST,
  type IndexDefinition,
} from "@/lib/db/index-manifest"

function definition(name: string): IndexDefinition {
  const value = INDEX_MANIFEST.find((candidate) => candidate.name === name)
  if (!value) throw new Error(`Missing index definition: ${name}`)
  return value
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`
  return `{${Object.entries(value as Record<string, unknown>)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${stableSerialize(item)}`)
    .join(",")}}`
}

describe("upload transactional-authority index manifest", () => {
  it("has unique names and covers every registered collection", () => {
    const names = INDEX_MANIFEST.map((item) => item.name)
    expect(new Set(names).size).toBe(names.length)
    const indexedCollections = new Set(
      INDEX_MANIFEST.map((item) => item.collection)
    )
    expect(indexedCollections.size).toBe(COLLECTION_NAMES.length - 2)
    expect(indexedCollections.has("upload_governance_work")).toBe(false)
    expect(indexedCollections.has("service_publication_fences")).toBe(false)
    expect(COLLECTION_NAMES).toContain("upload_governance_work")
    expect(COLLECTION_NAMES).toContain("service_publication_fences")
    expect(INDEX_MANIFEST).toHaveLength(219)
  })

  it("isolates managed commercial uniqueness and retention from legacy and held records", () => {
    expect(
      definition("uq_offers_actor_command").partialFilterExpression
    ).toEqual({
      listingId: { $type: "string" },
    })
    expect(definition("uq_managed_checkout_offer_revision")).toMatchObject({
      unique: true,
      keys: { commerceDomain: 1, offerId: 1, revision: 1 },
      partialFilterExpression: {
        commerceDomain: "services_managed",
        offerId: { $type: "string" },
      },
    })
    expect(definition("uq_managed_checkout_publication_intent")).toEqual({
      name: "uq_managed_checkout_publication_intent",
      collection: "checkout_sessions",
      unique: true,
      keys: { commerceDomain: 1, clientUserId: 1, intentId: 1 },
      partialFilterExpression: {
        commerceDomain: "services_managed",
        sourceKind: "publication",
      },
    })
    const retention = INDEX_MANIFEST.filter((entry) =>
      entry.name.startsWith("ttl_managed_")
    )
    expect(retention.map((entry) => entry.collection).sort()).toEqual([
      "audit_events",
      "checkout_sessions",
      "offers",
      "unsafe_command_idempotency",
    ])
    for (const entry of retention) {
      expect(entry.keys).toEqual({ "retention.purgeAfter": 1 })
      expect(entry.expireAfterSeconds).toBe(0)
      expect(entry.partialFilterExpression).toEqual({
        commerceDomain: "services_managed",
        "retention.legalHold": false,
      })
    }
  })

  it("declares only the inactive P4.1 public-binding secondary index", () => {
    expect(P4_1_RESERVED_SERVICE_PUBLICATION_INDEX_MANIFEST).toEqual([
      {
        name: "uq_upload_references_active_public_binding",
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
          referenceType: "PUBLIC_BINDING",
          subjectType: "service_publication",
        },
        reservedInactive: true,
      },
    ])
    expect(
      INDEX_MANIFEST.some(
        (item) => item.name === "uq_upload_references_active_public_binding"
      )
    ).toBe(false)
    expect(
      RESERVED_INDEX_MANIFEST.filter(
        (item) => item.name === "uq_upload_references_active_public_binding"
      )
    ).toEqual(P4_1_RESERVED_SERVICE_PUBLICATION_INDEX_MANIFEST)
  })

  it("pins exact upload root, evidence and aggregate contracts", () => {
    expect(INDEX_MANIFEST_VERSION).toBe(
      "p3a1.3-upload-transactional-authority-v2"
    )
    expect(definition("uq_uploads_bucket_object")).toMatchObject({
      keys: {
        "sourceManifest.bucketCode": 1,
        "sourceManifest.objectKey": 1,
      },
      unique: true,
    })
    expect(definition("uq_uploads_actor_intent").keys).toEqual({
      ownerUserId: 1,
      purposeCode: 1,
      intentIdempotencyKeyDigest: 1,
    })
    expect(definition("ix_uploads_scan_lease_reclaim")).toMatchObject({
      keys: { "currentScanAttempt.leaseExpiresAt": 1, _id: 1 },
      partialFilterExpression: {
        state: "SCANNING",
        deletionState: "active",
        "currentScanAttempt.status": "ACTIVE",
        "currentScanAttempt.leaseExpiresAt": { $type: "date" },
      },
    })
    expect(definition("uq_upload_decisions_attempt")).toMatchObject({
      keys: {
        uploadId: 1,
        decisionType: 1,
        scanAttemptId: 1,
        scanLeaseId: 1,
      },
      partialFilterExpression: {
        decisionType: "MALWARE_SCAN",
        scanAttemptId: { $type: "string" },
        scanLeaseId: { $type: "string" },
      },
    })
    expect(definition("uq_upload_deletion_receipts_idempotency").unique).toBe(
      true
    )
    expect(definition("ix_upload_references_upload_state").keys).toEqual({
      uploadId: 1,
      state: 1,
      _id: 1,
    })
    expect(definition("ix_upload_holds_upload_state").keys).toEqual({
      uploadId: 1,
      state: 1,
      _id: 1,
    })
    for (const collection of [
      "upload_decisions",
      "upload_deletion_receipts",
      "upload_references",
      "upload_holds",
    ]) {
      expect(
        INDEX_MANIFEST.filter((item) => item.collection === collection).some(
          (item) => item.expireAfterSeconds !== undefined
        )
      ).toBe(false)
    }
  })

  it("permits unbound intents and conflicts only on an exact bound source tuple", () => {
    const source = definition("uq_uploads_bucket_object")
    const unbound = { _id: "u1", sourceManifest: null }
    const first = {
      _id: "u2",
      sourceManifest: { bucketCode: "quarantine", objectKey: "source/a" },
    }
    const collision = {
      _id: "u3",
      sourceManifest: { bucketCode: "quarantine", objectKey: "source/a" },
    }
    const otherBucket = {
      _id: "u4",
      sourceManifest: {
        bucketCode: "private_finalized",
        objectKey: "source/a",
      },
    }
    expect(evaluateUploadIndexPartialPredicate(source, unbound)).toBe(false)
    expect(evaluateUploadIndexPartialPredicate(source, first)).toBe(true)
    expect(getUploadIndexKeyTuple(source, first)).toEqual(
      getUploadIndexKeyTuple(source, collision)
    )
    expect(getUploadIndexKeyTuple(source, first)).not.toEqual(
      getUploadIndexKeyTuple(source, otherBucket)
    )
  })

  it("keys intent, decision and receipt uniqueness in their exact scopes", () => {
    expect(
      getUploadIndexKeyTuple(definition("uq_uploads_actor_intent"), {
        ownerUserId: "owner-a",
        purposeCode: "avatar",
        intentIdempotencyKeyDigest: "digest-a",
      })
    ).toEqual(["owner-a", "avatar", "digest-a"])
    expect(
      getUploadIndexKeyTuple(definition("uq_upload_decisions_upload_order"), {
        uploadId: "upload-a",
        acceptedOrder: 2,
      })
    ).toEqual(["upload-a", 2])
    expect(
      getUploadIndexKeyTuple(definition("uq_upload_decisions_idempotency"), {
        uploadId: "upload-a",
        idempotencyKeyDigest: "digest-b",
      })
    ).toEqual(["upload-a", "digest-b"])
    expect(
      getUploadIndexKeyTuple(
        definition("uq_upload_deletion_receipts_operation"),
        { uploadId: "upload-a", deletionOperationId: "operation-a" }
      )
    ).toEqual(["upload-a", "operation-a"])
    expect(
      getUploadIndexKeyTuple(definition("uq_upload_decisions_upload_order"), {
        uploadId: "upload-a",
        acceptedOrder: 1,
      })
    ).not.toEqual(
      getUploadIndexKeyTuple(definition("uq_upload_decisions_upload_order"), {
        uploadId: "upload-b",
        acceptedOrder: 1,
      })
    )
  })

  it("matches only a complete deleted root for TTL eligibility", () => {
    const ttl = definition("ttl_uploads_purge_eligible")
    expect(ttl.keys).toEqual({ purgeEligibleAt: 1 })
    const complete = {
      state: "DELETED",
      deletionState: "deleted",
      deletedAt: new Date("2026-08-24T00:00:00.000Z"),
      deletionReceiptId: "receipt-id",
      deletionReceiptDigest: "a".repeat(64),
      purgeAfter: new Date("2026-08-25T00:00:00.000Z"),
      purgeEligibleAt: new Date("2026-08-25T00:00:00.000Z"),
      activeReferenceCount: 0,
      activeHoldCount: 0,
    }
    expect(evaluateUploadIndexPartialPredicate(ttl, complete)).toBe(true)
    for (const incomplete of [
      { ...complete, state: "FINALIZED" },
      { ...complete, deletionReceiptId: null },
      { ...complete, deletionReceiptDigest: null },
      { ...complete, deletedAt: "2026-08-24T00:00:00.000Z" },
      { ...complete, purgeAfter: null },
      { ...complete, purgeEligibleAt: null },
      { ...complete, activeReferenceCount: 1 },
      { ...complete, activeHoldCount: 1 },
    ]) {
      expect(evaluateUploadIndexPartialPredicate(ttl, incomplete)).toBe(false)
    }
  })

  it("discovers only active scanning leases for explicit reclamation", () => {
    const reclaim = definition("ix_uploads_scan_lease_reclaim")
    const active = {
      _id: "upload-a",
      state: "SCANNING",
      deletionState: "active",
      currentScanAttempt: {
        status: "ACTIVE",
        leaseExpiresAt: new Date("2026-08-24T00:00:00.000Z"),
      },
    }
    expect(evaluateUploadIndexPartialPredicate(reclaim, active)).toBe(true)
    for (const ineligible of [
      { ...active, state: "SCAN_ERROR" },
      { ...active, deletionState: "deletion_pending" },
      {
        ...active,
        currentScanAttempt: { ...active.currentScanAttempt, status: "ERROR" },
      },
      {
        ...active,
        currentScanAttempt: {
          ...active.currentScanAttempt,
          leaseExpiresAt: "2026-08-24T00:00:00.000Z",
        },
      },
    ]) {
      expect(evaluateUploadIndexPartialPredicate(reclaim, ineligible)).toBe(
        false
      )
    }
  })

  it("keeps reserved indexes inactive and predicates deterministic", () => {
    expect(RESERVED_INDEX_MANIFEST.length).toBeGreaterThan(0)
    expect(P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST).toHaveLength(4)
    for (const item of P3_2A_RESERVED_GOVERNANCE_WORK_INDEX_MANIFEST) {
      expect(item.collection).toBe("upload_governance_work")
      expect(item.reservedInactive).toBe(true)
    }
    for (const item of RESERVED_INDEX_MANIFEST) {
      expect(item.reservedInactive).toBe(true)
    }
    for (const item of INDEX_MANIFEST.filter(
      (entry) => entry.partialFilterExpression
    )) {
      expect(stableSerialize(item.partialFilterExpression)).toBe(
        stableSerialize(item.partialFilterExpression)
      )
    }
  })

  it("includes the bounded unsafe command idempotency TTL purge index", () => {
    expect(definition("ttl_unsafe_command_idempotency_purge")).toMatchObject({
      collection: "unsafe_command_idempotency",
      keys: { purgeAfter: 1 },
      expireAfterSeconds: 0,
    })
  })

  it("pins the exact eight approved A2 development apply definitions", () => {
    const approved = [
      "uq_seller_settlement_beneficiaries_owner_active",
      "ix_seller_settlement_beneficiaries_owner_status",
      "ix_seller_settlement_beneficiaries_fingerprint",
      "ix_unsafe_command_idempotency_reconcile",
      "ttl_unsafe_command_idempotency_purge",
      "uq_notifications_event_consumer",
      "ix_notifications_delivery",
      "ttl_notifications_purge",
    ] as const

    expect(approved).toHaveLength(8)
    expect(approved.map((name) => definition(name))).toEqual([
      {
        name: "uq_seller_settlement_beneficiaries_owner_active",
        collection: "seller_settlement_beneficiaries",
        keys: { ownerUserId: 1 },
        unique: true,
        partialFilterExpression: {
          status: {
            $in: ["PENDING_VERIFICATION", "VERIFIED", "REJECTED", "SUSPENDED"],
          },
        },
      },
      {
        name: "ix_seller_settlement_beneficiaries_owner_status",
        collection: "seller_settlement_beneficiaries",
        keys: { ownerUserId: 1, status: 1, updatedAt: -1 },
      },
      {
        name: "ix_seller_settlement_beneficiaries_fingerprint",
        collection: "seller_settlement_beneficiaries",
        keys: { ibanFingerprint: 1, status: 1 },
      },
      {
        name: "ix_unsafe_command_idempotency_reconcile",
        collection: "unsafe_command_idempotency",
        keys: { state: 1, reconcileAfter: 1, _id: 1 },
        partialFilterExpression: {
          state: "UNCERTAIN_RECONCILIATION_REQUIRED",
        },
      },
      {
        name: "ttl_unsafe_command_idempotency_purge",
        collection: "unsafe_command_idempotency",
        keys: { purgeAfter: 1 },
        expireAfterSeconds: 0,
      },
      {
        name: "uq_notifications_event_consumer",
        collection: "notifications",
        keys: {
          sourceEventId: 1,
          consumerCode: 1,
          recipientKey: 1,
          channel: 1,
        },
        unique: true,
      },
      {
        name: "ix_notifications_delivery",
        collection: "notifications",
        keys: {
          deliveryState: 1,
          nextAttemptAt: 1,
          claimExpiresAt: 1,
          createdAt: 1,
        },
      },
      {
        name: "ttl_notifications_purge",
        collection: "notifications",
        keys: { purgeAfter: 1 },
        expireAfterSeconds: 0,
      },
    ])
  })
})
