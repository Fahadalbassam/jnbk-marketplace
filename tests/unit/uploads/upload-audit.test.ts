import { describe, expect, it } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createUploadGovernanceWorkAuditDocument,
  deriveUploadAuditDocument,
  parseUploadAuditDocument,
  parseUploadGovernanceWorkAuditDocument,
  UPLOAD_AUDIT_ACTIONS,
  UPLOAD_AUDIT_MUTATION_KINDS,
  UPLOAD_GOVERNANCE_WORK_AUDIT_ACTIONS,
  type UploadAuditMutation,
  type UploadGovernanceWorkAuditEventInputV1,
} from "@/lib/uploads/audit"
import {
  EMPTY_UPLOAD_DECISION_SET_DIGEST,
  EMPTY_UPLOAD_HOLD_SET_DIGEST,
  EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
  EMPTY_UPLOAD_TARGET_SET_DIGEST,
  digestUploadGovernanceWorkAuditEvent,
  digestUploadIdempotencyKey,
  digestUploadIntentCommand,
} from "@/lib/uploads/canonical"
import type { UploadRecord } from "@/lib/uploads/contracts"
import {
  createInitialUploadRetention,
  createInitialUploadRetentionClocks,
  type UploadEvidenceRetentionPolicy,
} from "@/lib/uploads/retention"
import { createUploadRuntimeAuthority } from "@/tests/unit/db/upload-test-harness"

const OWNER = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const OTHER_OWNER = parseInternalUserId(
  "22222222-2222-4222-8222-222222222222"
)
const UPLOAD_ID = "44444444-4444-4444-8444-444444444444"
const EVENT_ID = "55555555-5555-4555-8555-555555555555"
const WORK_ID = "66666666-6666-4666-8666-666666666666"
const TIME = new Date("2026-08-24T00:00:00.000Z")
const NEXT_TIME = new Date("2026-08-24T00:00:01.000Z")

function uploadRecord(
  overrides: Partial<UploadRecord> = {}
): UploadRecord {
  const runtime = createUploadRuntimeAuthority()
  const base: UploadRecord = Object.freeze({
    uploadId: UPLOAD_ID,
    ownerUserId: OWNER,
    purpose: "avatar",
    parentType: runtime.parent.parentType,
    parentId: runtime.parent.parentId,
    parentVersion: runtime.parent.parentVersion,
    parentRelationship: runtime.parent.relationship,
    parentAuthorityDigest: runtime.parent.authorityDigest,
    maximumExposure: runtime.purposePolicy.maximumExposure,
    exposureClass: runtime.purposePolicy.exposureClass,
    purposePolicyVersion: runtime.purposePolicy.policyVersion,
    purposePolicyDigest: runtime.purposePolicy.policyDigest,
    governancePolicyVersion: runtime.purposePolicy.governancePolicyVersion,
    state: "INTENT_CREATED",
    version: 1,
    clientMetadata: Object.freeze({
      filename: "photo.png",
      declaredMimeType: "image/png",
      declaredSizeBytes: 128,
      declaredSha256: null,
    }),
    authoritativeMetadata: Object.freeze({
      detectedMimeType: null,
      actualSizeBytes: null,
      sha256: null,
    }),
    sourceManifest: null,
    targetSet: Object.freeze({
      schemaVersion: 1,
      sourceManifestDigest: null,
      targetCount: 0,
      targets: Object.freeze([]),
      targetSetDigest: EMPTY_UPLOAD_TARGET_SET_DIGEST,
    }),
    scanAttemptNumber: 0,
    currentScanAttempt: null,
    intentExpiresAt: new Date("2026-08-24T00:01:00.000Z"),
    expiredAt: null,
    nextAttemptAt: null,
    intentIdempotencyKeyDigest: digestUploadIdempotencyKey(
      `upload-intent:${OWNER}:avatar`,
      "idempotency-key-0001"
    ),
    intentCommandDigest: digestUploadIntentCommand({
      uploadId: UPLOAD_ID,
      purpose: "avatar",
    }),
    intentResultVersion: 1,
    requestId: "req_audit_001",
    correlationId: "corr_audit_001",
    publicReasonCode: null,
    governanceEpoch: 0,
    acceptedOrderWatermark: 0,
    effectiveDecisionCount: 0,
    effectiveDecisionSetDigest: EMPTY_UPLOAD_DECISION_SET_DIGEST,
    governanceSeal: null,
    governanceSealStatus: "NONE",
    referenceEpoch: 0,
    activeReferenceCount: 0,
    activeReferenceSetDigest: EMPTY_UPLOAD_REFERENCE_SET_DIGEST,
    holdEpoch: 0,
    activeHoldCount: 0,
    activeHoldSetDigest: EMPTY_UPLOAD_HOLD_SET_DIGEST,
    deliveryFence: 0,
    deletionReceiptId: null,
    deletionReceiptDigest: null,
    createdAt: new Date(TIME.getTime()),
    updatedAt: new Date(TIME.getTime()),
    retention: createInitialUploadRetention(runtime.retentionPolicy),
    ...createInitialUploadRetentionClocks(),
  })
  return Object.freeze({ ...base, ...overrides })
}

type AuditFixtureInput = Readonly<{
  before?: UploadRecord | null
  after?: UploadRecord
  kind?: UploadAuditMutation["kind"]
  actorType?: UploadAuditMutation["actorType"]
  actorUserId?: typeof OWNER
  occurredAt?: Date
  evidenceRetention?: UploadEvidenceRetentionPolicy
}>

function auditDocument(input: AuditFixtureInput = {}) {
  const runtime = createUploadRuntimeAuthority()
  return deriveUploadAuditDocument(
    Object.freeze({
      eventId: EVENT_ID,
      kind: input.kind ?? "INTENT_CREATE",
      before: input.before ?? null,
      after: input.after ?? uploadRecord(),
      commandDigest: "a".repeat(64),
      publicReasonCode: "UPLOAD_INTENT_CREATED",
      occurredAt: input.occurredAt ?? TIME,
      actorType: input.actorType ?? "user",
    }),
    Object.freeze({
      requestId: "req_audit_001",
      correlationId: "corr_audit_001",
      actorUserId: input.actorUserId ?? OWNER,
    }),
    input.evidenceRetention ?? runtime.evidenceRetentionPolicy
  )
}

function governanceWorkAuditInput(
  overrides: Partial<UploadGovernanceWorkAuditEventInputV1> = {}
): UploadGovernanceWorkAuditEventInputV1 {
  return Object.freeze({
    eventId: EVENT_ID,
    workId: WORK_ID,
    uploadId: UPLOAD_ID,
    ownerUserId: OWNER,
    actionCode: "upload.governance_work.claimed",
    requestId: "req_work_audit_001",
    correlationId: "corr_work_audit_001",
    stage: "MEDIA_INTEGRITY",
    authorityMode: "TEST_FAKE",
    providerCode: "test-fake-media-integrity-v1",
    beforeStatus: "PENDING",
    afterStatus: "LEASED",
    beforeWorkVersion: 1,
    afterWorkVersion: 2,
    rootVersion: 7,
    governanceEpoch: 1,
    sourceManifestDigest: "1".repeat(64),
    policyDigest: "2".repeat(64),
    attemptNumber: 1,
    claimReceiptDigest: "3".repeat(64),
    normalizedEvidenceDigest: null,
    technicalVariant: null,
    targetMaximumWidth: null,
    targetManifestDigest: null,
    immutableObjectProofDigest: null,
    targetSetDigest: null,
    reconciliationOutcome: null,
    failureClass: null,
    failureDisposition: null,
    failureCode: null,
    staleReason: null,
    commandDigest: "4".repeat(64),
    evidenceRetentionClass: "upload-governance-evidence-v1",
    evidenceRetentionVersion: "v1",
    evidenceRetentionPolicyDigest: "5".repeat(64),
    evidenceRetentionAuthorityEpoch: 1,
    evidencePurgeAfter: null,
    occurredAt: TIME,
    ...overrides,
  })
}

describe("upload audit evidence boundary", () => {
  it("derives the finite action, actor, resource and root facts instead of trusting caller fields", () => {
    expect(new Set(UPLOAD_AUDIT_ACTIONS).size).toBe(UPLOAD_AUDIT_ACTIONS.length)
    expect(new Set(UPLOAD_AUDIT_MUTATION_KINDS).size).toBe(
      UPLOAD_AUDIT_MUTATION_KINDS.length
    )
    expect(
      auditDocument({ kind: "DELIVERY_CONSUME", before: uploadRecord() })
        .actionCode
    ).toBe("upload.delivery.consumed")

    const after = uploadRecord()
    const attemptedInjection = Object.freeze({
      eventId: EVENT_ID,
      kind: "INTENT_CREATE" as const,
      before: null,
      after,
      commandDigest: "a".repeat(64),
      publicReasonCode: "UPLOAD_INTENT_CREATED",
      occurredAt: TIME,
      actorType: "user" as const,
      actionCode: "upload.deletion.completed",
      actorId: OTHER_OWNER,
      targetId: "66666666-6666-4666-8666-666666666666",
    })
    const runtime = createUploadRuntimeAuthority()
    const document = deriveUploadAuditDocument(
      attemptedInjection,
      {
        requestId: "req_audit_001",
        correlationId: "corr_audit_001",
        actorUserId: OWNER,
      },
      runtime.evidenceRetentionPolicy
    )

    expect(document).toMatchObject({
      targetType: "upload",
      targetId: after.uploadId,
      ownerUserId: after.ownerUserId,
      actorType: "user",
      actorId: OWNER,
      actionCode: "upload.intent.created",
      beforeState: null,
      afterState: "INTENT_CREATED",
      beforeVersion: null,
      afterVersion: 1,
      targetSetDigest: after.targetSet.targetSetDigest,
      governanceEpoch: 0,
      referenceEpoch: 0,
      activeReferenceCount: 0,
      holdEpoch: 0,
      activeHoldCount: 0,
    })
    expect(document.sourceEventDigest).toMatch(/^[0-9a-f]{64}$/u)
    expect(Object.isFrozen(document)).toBe(true)
    expect(document).not.toHaveProperty("rawProviderBody")
    expect(document).not.toHaveProperty("objectKey")
    expect(document).not.toHaveProperty("signedUrl")
    expect(document).not.toHaveProperty("fileBytes")
  })

  it("derives privacy-safe actor identity and rejects a cross-owner user mutation", () => {
    expect(auditDocument({ actorType: "system" }).actorId).toBeNull()
    expect(auditDocument({ actorType: "admin" }).actorId).toBe(OWNER)
    expect(
      auditDocument({
        kind: "DELIVERY_CONSUME",
        before: uploadRecord(),
        actorType: "delegate",
        actorUserId: OTHER_OWNER,
      })
    ).toMatchObject({
      ownerUserId: OWNER,
      actorType: "delegate",
      actorId: OTHER_OWNER,
      actionCode: "upload.delivery.consumed",
    })
    expect(() =>
      auditDocument({ actorType: "user", actorUserId: OTHER_OWNER })
    ).toThrow("Upload audit mutation is invalid")
  })

  it("keeps security-evidence retention separate from root/object retention", () => {
    const runtime = createUploadRuntimeAuthority()
    const rootPurgeAfter = new Date("2026-09-01T00:00:00.000Z")
    const after = uploadRecord({
      retention: Object.freeze({
        ...uploadRecord().retention,
        purgeAfter: rootPurgeAfter,
      }),
    })
    const document = auditDocument({
      after,
      evidenceRetention: runtime.evidenceRetentionPolicy,
    })

    expect(document.evidenceRetentionClass).toBe(
      runtime.evidenceRetentionPolicy.retentionClass
    )
    expect(document.evidenceRetentionPolicyDigest).toBe(
      runtime.evidenceRetentionPolicy.policyDigest
    )
    expect(document.evidenceRetentionPolicyDigest).not.toBe(
      after.retention.retentionPolicyDigest
    )
    expect(document.evidencePurgeAfter).toBeNull()
    expect(document).not.toHaveProperty("purgeAfter")

    expect(() =>
      auditDocument({
        evidenceRetention: Object.freeze({
          ...runtime.evidenceRetentionPolicy,
          evidencePurgeAfter: rootPurgeAfter,
        }),
      })
    ).toThrow("Upload audit mutation is invalid")
    expect(() =>
      auditDocument({
        evidenceRetention: Object.freeze({
          ...runtime.evidenceRetentionPolicy,
          policyDigest: "invalid",
        }),
      })
    ).toThrow("Upload audit mutation is invalid")
  })

  it("round-trips an exact immutable document and clones all timestamp inputs", () => {
    const occurredAt = new Date(TIME.getTime())
    const document = auditDocument({ occurredAt })
    occurredAt.setUTCFullYear(2030)
    expect(document.occurredAt).toEqual(TIME)

    const persisted = {
      ...document,
      occurredAt: new Date(document.occurredAt.getTime()),
      createdAt: new Date(document.createdAt.getTime()),
    }
    const parsed = parseUploadAuditDocument(persisted)
    persisted.occurredAt.setUTCFullYear(2031)
    persisted.createdAt.setUTCFullYear(2031)

    expect(parsed).toEqual(document)
    expect(parsed.occurredAt).toEqual(TIME)
    expect(parsed.createdAt).toEqual(TIME)
    expect(Object.isFrozen(parsed)).toBe(true)
  })

  it("rejects unknown, missing, accessor, symbol and prototype-bearing fields", () => {
    const document = auditDocument()
    expect(() =>
      parseUploadAuditDocument({ ...document, providerBody: "forbidden" })
    ).toThrow("Upload audit document is invalid")

    const { sourceEventDigest: ignoredDigest, ...missingDigest } = document
    void ignoredDigest
    expect(() => parseUploadAuditDocument(missingDigest)).toThrow(
      "Upload audit document is invalid"
    )

    const accessor = { ...document }
    Object.defineProperty(accessor, "actionCode", {
      enumerable: true,
      get: () => "upload.intent.created",
    })
    expect(() => parseUploadAuditDocument(accessor)).toThrow(
      "Upload audit document is invalid"
    )

    const symbol = { ...document, [Symbol("secret")]: true }
    expect(() => parseUploadAuditDocument(symbol)).toThrow(
      "Upload audit document is invalid"
    )

    const inherited = Object.assign(Object.create({ polluted: true }), document)
    expect(() => parseUploadAuditDocument(inherited)).toThrow(
      "Upload audit document is invalid"
    )
  })

  it.each([
    ["schema", { schemaVersion: 4 }],
    ["action", { actionCode: "upload.arbitrary" }],
    ["negative epoch", { governanceEpoch: -1 }],
    ["reference aggregate", { referenceEpoch: 0, activeReferenceCount: 1 }],
    ["hold aggregate", { holdEpoch: 0, activeHoldCount: 1 }],
    ["evidence purge", { evidencePurgeAfter: NEXT_TIME }],
    ["timestamp mismatch", { createdAt: NEXT_TIME }],
    ["event digest", { sourceEventDigest: "b".repeat(64) }],
    ["digest-bound fact", { publicReasonCode: "UPLOAD_OTHER" }],
  ])("rejects malformed or digest-inconsistent %s", (_label, patch) => {
    expect(() =>
      parseUploadAuditDocument({ ...auditDocument(), ...patch })
    ).toThrow()
  })

  it("derives upload.reference.reordered for reference reorder mutations", () => {
    const before = uploadRecord({
      version: 8,
      referenceEpoch: 1,
      activeReferenceCount: 1,
      activeReferenceSetDigest: "a".repeat(64),
      updatedAt: TIME,
    })
    const after = uploadRecord({
      version: 9,
      referenceEpoch: 2,
      activeReferenceCount: 1,
      activeReferenceSetDigest: "b".repeat(64),
      updatedAt: NEXT_TIME,
    })
    const document = auditDocument({
      before,
      after,
      kind: "REFERENCE_REORDER",
      occurredAt: NEXT_TIME,
    })
    expect(parseUploadAuditDocument(document)).toMatchObject({
      actionCode: "upload.reference.reordered",
      beforeState: before.state,
      afterState: after.state,
      beforeVersion: 8,
      afterVersion: 9,
      referenceEpoch: 2,
      activeReferenceCount: 1,
    })
    expect(UPLOAD_AUDIT_ACTIONS).toContain("upload.reference.reordered")
  })

  it("binds actual before/after state and version into the audit digest", () => {
    const before = uploadRecord()
    const after = uploadRecord({
      state: "OBJECT_RECEIVED",
      version: 2,
      updatedAt: NEXT_TIME,
    })
    const document = auditDocument({
      before,
      after,
      kind: "SOURCE_BIND",
      actorType: "system",
      occurredAt: NEXT_TIME,
    })
    expect(parseUploadAuditDocument(document)).toMatchObject({
      actionCode: "upload.source.bound",
      beforeState: "INTENT_CREATED",
      afterState: "OBJECT_RECEIVED",
      beforeVersion: 1,
      afterVersion: 2,
    })
    expect(() =>
      parseUploadAuditDocument({ ...document, beforeVersion: null })
    ).toThrow()
  })

  it.each([
    ["SCAN_LEASE_RECLAIM", "upload.scan.lease.reclaimed"],
    ["SCAN_RESULT", "upload.scan.result.accepted"],
  ] as const)(
    "permits an unchanged root version only for sanctioned %s no-decision scan transitions",
    (kind, actionCode) => {
      const before = uploadRecord({
        state: "SCANNING",
        version: 7,
        updatedAt: TIME,
      })
      const after = uploadRecord({
        state: "SCAN_ERROR",
        version: 7,
        publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
        updatedAt: NEXT_TIME,
      })
      const runtime = createUploadRuntimeAuthority()
      const document = deriveUploadAuditDocument(
        {
          eventId: EVENT_ID,
          kind,
          before,
          after,
          commandDigest: "a".repeat(64),
          publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
          occurredAt: NEXT_TIME,
          actorType: "system",
        },
        {
          requestId: "req_audit_001",
          correlationId: "corr_audit_001",
          actorUserId: OWNER,
        },
        runtime.evidenceRetentionPolicy
      )

      expect(parseUploadAuditDocument(document)).toMatchObject({
        actionCode,
        beforeState: "SCANNING",
        afterState: "SCAN_ERROR",
        beforeVersion: 7,
        afterVersion: 7,
      })

      const invalidTransitions = [
        {
          kind: "SCAN_START" as const,
          before,
          after,
          publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
        },
        {
          kind,
          before: uploadRecord({ ...before, state: "SCAN_PENDING" }),
          after,
          publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
        },
        {
          kind,
          before,
          after: uploadRecord({ ...after, state: "SCAN_CLEAN" }),
          publicReasonCode: "UPLOAD_SCAN_UNAVAILABLE",
        },
        { kind, before, after, publicReasonCode: "UPLOAD_PENDING" },
      ]
      for (const transition of invalidTransitions) {
        const invalid = deriveUploadAuditDocument(
          {
            eventId: EVENT_ID,
            kind: transition.kind,
            before: transition.before,
            after: transition.after,
            commandDigest: "a".repeat(64),
            publicReasonCode: transition.publicReasonCode,
            occurredAt: NEXT_TIME,
            actorType: "system",
          },
          {
            requestId: "req_audit_001",
            correlationId: "corr_audit_001",
            actorUserId: OWNER,
          },
          runtime.evidenceRetentionPolicy
        )
        expect(() =>
          parseUploadAuditDocument(invalid)
        ).toThrow("Upload audit document is invalid")
      }
    }
  )
})

describe("upload governance-work audit evidence boundary", () => {
  it("round-trips the exact immutable work-audit shape", () => {
    expect(new Set(UPLOAD_GOVERNANCE_WORK_AUDIT_ACTIONS).size).toBe(
      UPLOAD_GOVERNANCE_WORK_AUDIT_ACTIONS.length
    )
    const document = createUploadGovernanceWorkAuditDocument(
      governanceWorkAuditInput()
    )
    const persisted = {
      ...document,
      occurredAt: new Date(document.occurredAt.getTime()),
      createdAt: new Date(document.createdAt.getTime()),
    }

    const parsed = parseUploadGovernanceWorkAuditDocument(persisted)

    expect(parsed).toEqual(document)
    expect(parsed).toMatchObject({
      sourceSystem: "jnbk_upload_governance_work_v1",
      targetType: "upload_governance_work",
      targetId: WORK_ID,
      workId: WORK_ID,
      actorType: "system",
      actorId: null,
      resultCode: "RECORDED",
    })
    expect(parsed.sourceEventDigest).toMatch(/^[0-9a-f]{64}$/u)
    expect(Object.isFrozen(parsed)).toBe(true)
  })

  it("rejects mutation of every digest-bound fact", () => {
    const document = createUploadGovernanceWorkAuditDocument(
      governanceWorkAuditInput()
    )

    expect(() =>
      parseUploadGovernanceWorkAuditDocument({
        ...document,
        rootVersion: document.rootVersion! + 1,
      })
    ).toThrow("Upload governance-work audit document digest is invalid")
  })

  it("rejects a digest-recomputed production failure code under fake audit authority", () => {
    const document = createUploadGovernanceWorkAuditDocument(
      governanceWorkAuditInput({
        actionCode: "upload.governance_work.retry_scheduled",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        rootVersion: 8,
        governanceEpoch: 2,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
      })
    )
    const { sourceEventDigest: ignoredDigest, ...facts } = document
    void ignoredDigest
    const tamperedFacts = Object.freeze({
      ...facts,
      failureCode: "IMAGE_ENGINE_TIMEOUT",
    })
    const tampered = Object.freeze({
      ...tamperedFacts,
      sourceEventDigest: digestUploadGovernanceWorkAuditEvent({
        ...tamperedFacts,
        occurredAt: tamperedFacts.occurredAt.toISOString(),
        createdAt: tamperedFacts.createdAt.toISOString(),
      }),
    })

    expect(() => parseUploadGovernanceWorkAuditDocument(tampered)).toThrow(
      "Upload governance-work audit document is invalid"
    )
  })

  it.each([
    ["MEDIA_INTEGRITY", "test-fake-media-integrity-v1", "6".repeat(64)],
    ["DERIVATIVES", "test-fake-derivatives-v1", null],
  ] as const)(
    "rejects digest-recomputed image-safety failure under %s audit authority",
    (stage, providerCode, normalizedEvidenceDigest) => {
      const document = createUploadGovernanceWorkAuditDocument(
        governanceWorkAuditInput({
          actionCode: "upload.governance_work.policy_rejected",
          stage: "IMAGE_SAFETY",
          providerCode: "test-fake-image-safety-v1",
          beforeStatus: "LEASED",
          afterStatus: "POLICY_REJECTED",
          beforeWorkVersion: 2,
          afterWorkVersion: 3,
          rootVersion: 8,
          governanceEpoch: 2,
          normalizedEvidenceDigest: "6".repeat(64),
          failureClass: "IMAGE_POLICY_REJECTED",
          failureDisposition: "TERMINAL_REJECT",
          failureCode: "IMAGE_SAFETY_POLICY_REJECTED",
        })
      )
      const { sourceEventDigest: ignoredDigest, ...facts } = document
      void ignoredDigest
      const tamperedFacts = Object.freeze({
        ...facts,
        stage,
        providerCode,
        normalizedEvidenceDigest,
      })
      const tampered = Object.freeze({
        ...tamperedFacts,
        sourceEventDigest: digestUploadGovernanceWorkAuditEvent({
          ...tamperedFacts,
          occurredAt: tamperedFacts.occurredAt.toISOString(),
          createdAt: tamperedFacts.createdAt.toISOString(),
        }),
      })

      expect(() => parseUploadGovernanceWorkAuditDocument(tampered)).toThrow(
        "Upload governance-work audit document is invalid"
      )
    }
  )

  it("enforces action-specific status, version, attempt and claim nullability", () => {
    expect(
      createUploadGovernanceWorkAuditDocument(
        governanceWorkAuditInput({
          actionCode: "upload.governance_work.enqueued",
          beforeStatus: null,
          afterStatus: "PENDING",
          beforeWorkVersion: null,
          afterWorkVersion: 1,
          attemptNumber: null,
          claimReceiptDigest: null,
        })
      )
    ).toMatchObject({
      beforeStatus: null,
      afterStatus: "PENDING",
      beforeWorkVersion: null,
      afterWorkVersion: 1,
    })

    expect(() =>
      createUploadGovernanceWorkAuditDocument(
        governanceWorkAuditInput({ claimReceiptDigest: null })
      )
    ).toThrow("Upload governance-work audit document is invalid")
    expect(() =>
      createUploadGovernanceWorkAuditDocument(
        governanceWorkAuditInput({ afterWorkVersion: 3 })
      )
    ).toThrow("Upload governance-work audit document is invalid")
  })

  const exactActionCases: readonly (readonly [
    string,
    Partial<UploadGovernanceWorkAuditEventInputV1>,
  ])[] = [
    [
      "an exact lease reclaim without a decision",
      {
        actionCode: "upload.governance_work.lease_reclaimed",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        failureClass: "PROVIDER_TIMEOUT",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "LEASE_EXPIRED",
      },
    ],
    [
      "a decision-bearing retry with its post-decision pair",
      {
        actionCode: "upload.governance_work.retry_scheduled",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        rootVersion: 8,
        governanceEpoch: 2,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
      },
    ],
    [
      "an insufficient-margin retry without a decision",
      {
        actionCode: "upload.governance_work.retry_scheduled",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "LEASE_MARGIN_INSUFFICIENT",
      },
    ],
    [
      "a derivative retry without a governance decision",
      {
        actionCode: "upload.governance_work.retry_scheduled",
        stage: "DERIVATIVES",
        providerCode: "test-fake-derivatives-v1",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        failureClass: "DERIVATIVE_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "TEST_FAKE_DERIVATIVE_GENERATION_FAILED",
      },
    ],
    [
      "a decision-bearing dependency block",
      {
        actionCode: "upload.governance_work.blocked",
        stage: "IMAGE_SAFETY",
        providerCode: "test-fake-image-safety-v1",
        beforeStatus: "LEASED",
        afterStatus: "BLOCKED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        rootVersion: 8,
        governanceEpoch: 2,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "IMAGE_SAFETY_PLAN_REJECTED",
      },
    ],
    [
      "a derivative dependency block without a decision",
      {
        actionCode: "upload.governance_work.blocked",
        stage: "DERIVATIVES",
        providerCode: "test-fake-derivatives-v1",
        beforeStatus: "LEASED",
        afterStatus: "BLOCKED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        failureClass: "R2_FAILURE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "DERIVATIVE_REAUTHORIZATION_INTERNAL_FAILURE",
      },
    ],
    [
      "an exact policy rejection with evidence",
      {
        actionCode: "upload.governance_work.policy_rejected",
        stage: "IMAGE_SAFETY",
        providerCode: "test-fake-image-safety-v1",
        beforeStatus: "LEASED",
        afterStatus: "POLICY_REJECTED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        rootVersion: 8,
        governanceEpoch: 2,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "IMAGE_POLICY_REJECTED",
        failureDisposition: "TERMINAL_REJECT",
        failureCode: "IMAGE_SAFETY_POLICY_REJECTED",
      },
    ],
    [
      "a decision-bearing exhausted retry",
      {
        actionCode: "upload.governance_work.exhausted",
        beforeStatus: "LEASED",
        afterStatus: "EXHAUSTED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        rootVersion: 8,
        governanceEpoch: 2,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
      },
    ],
    [
      "a derivative security exhaustion without a decision",
      {
        actionCode: "upload.governance_work.exhausted",
        stage: "DERIVATIVES",
        providerCode: "test-fake-derivatives-v1",
        beforeStatus: "LEASED",
        afterStatus: "EXHAUSTED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode: "TEST_FAKE_DERIVATIVE_INTEGRITY_FAILED",
      },
    ],
    [
      "a source-lineage cancellation without a decision",
      {
        actionCode: "upload.governance_work.cancelled",
        beforeStatus: "LEASED",
        afterStatus: "CANCELLED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode: "SOURCE_GENERATION_CHANGED",
      },
    ],
    [
      "an operator revalidation at the current pair",
      {
        actionCode: "upload.governance_work.operator_revalidated",
        beforeStatus: "BLOCKED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 3,
        afterWorkVersion: 4,
        attemptNumber: null,
        claimReceiptDigest: null,
      },
    ],
    [
      "a decision-bearing success",
      {
        actionCode: "upload.governance_work.succeeded",
        beforeStatus: "LEASED",
        afterStatus: "SUCCEEDED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        rootVersion: 8,
        governanceEpoch: 2,
        normalizedEvidenceDigest: "6".repeat(64),
      },
    ],
    [
      "an exact derivative target-set commit",
      {
        actionCode: "upload.derivative_target_set.committed",
        stage: "DERIVATIVES",
        providerCode: "test-fake-derivatives-v1",
        beforeStatus: "LEASED",
        afterStatus: "SUCCEEDED",
        beforeWorkVersion: 5,
        afterWorkVersion: 6,
        targetSetDigest: "9".repeat(64),
      },
    ],
  ]

  it.each(exactActionCases)("accepts %s", (_label, overrides) => {
    expect(() =>
      createUploadGovernanceWorkAuditDocument(
        governanceWorkAuditInput(overrides)
      )
    ).not.toThrow()
  })

  it.each([
    ["THUMBNAIL", 480],
    ["PREVIEW", 960],
    ["PRIMARY", 1600],
  ] as const)(
    "accepts only the exact derivative slot %s/%s",
    (technicalVariant, targetMaximumWidth) => {
      const exact = governanceWorkAuditInput({
        actionCode: "upload.derivative_target.staged",
        stage: "DERIVATIVES",
        providerCode: "test-fake-derivatives-v1",
        beforeStatus: "LEASED",
        afterStatus: "LEASED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        technicalVariant,
        targetMaximumWidth,
        targetManifestDigest: "7".repeat(64),
        immutableObjectProofDigest: "8".repeat(64),
        reconciliationOutcome: "CREATED_PROVEN",
      })

      expect(() => createUploadGovernanceWorkAuditDocument(exact)).not.toThrow()
      expect(() =>
        createUploadGovernanceWorkAuditDocument({
          ...exact,
          targetMaximumWidth:
            targetMaximumWidth === 480
              ? 960
              : targetMaximumWidth === 960
                ? 1600
                : 480,
        })
      ).toThrow("Upload governance-work audit document is invalid")
    }
  )

  const invalidActionCases: readonly (readonly [
    string,
    Partial<UploadGovernanceWorkAuditEventInputV1>,
  ])[] = [
    [
      "decision retry without evidence",
      {
        actionCode: "upload.governance_work.retry_scheduled",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
      },
    ],
    [
      "decision retry without a post-decision epoch",
      {
        actionCode: "upload.governance_work.retry_scheduled",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        rootVersion: 1,
        governanceEpoch: 0,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "TEST_FAKE_MEDIA_INTEGRITY_TIMEOUT",
      },
    ],
    [
      "no-decision margin retry with evidence",
      {
        actionCode: "upload.governance_work.retry_scheduled",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "LEASE_MARGIN_INSUFFICIENT",
      },
    ],
    [
      "no-decision derivative retry with evidence",
      {
        actionCode: "upload.governance_work.retry_scheduled",
        stage: "DERIVATIVES",
        providerCode: "test-fake-derivatives-v1",
        beforeStatus: "LEASED",
        afterStatus: "RETRY_WAIT",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "DERIVATIVE_FAILURE",
        failureDisposition: "RETRYABLE_TO_MAX_FIVE",
        failureCode: "TEST_FAKE_DERIVATIVE_GENERATION_FAILED",
      },
    ],
    [
      "decision block without evidence",
      {
        actionCode: "upload.governance_work.blocked",
        beforeStatus: "LEASED",
        afterStatus: "BLOCKED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        failureClass: "DEPENDENCY_UNAVAILABLE",
        failureDisposition: "IMMEDIATE_DEPENDENCY_BLOCK",
        failureCode: "IMAGE_SAFETY_PLAN_REJECTED",
      },
    ],
    [
      "policy rejection with the wrong stage failure class",
      {
        actionCode: "upload.governance_work.policy_rejected",
        stage: "IMAGE_SAFETY",
        providerCode: "test-fake-image-safety-v1",
        beforeStatus: "LEASED",
        afterStatus: "POLICY_REJECTED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "USER_REJECTED_CONTENT",
        failureDisposition: "TERMINAL_REJECT",
        failureCode: "IMAGE_SAFETY_POLICY_REJECTED",
      },
    ],
    [
      "cancelled work with decision evidence",
      {
        actionCode: "upload.governance_work.cancelled",
        beforeStatus: "LEASED",
        afterStatus: "CANCELLED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        normalizedEvidenceDigest: "6".repeat(64),
        failureClass: "INTEGRITY_MISMATCH",
        failureDisposition: "TERMINAL_SECURITY_FENCE",
        failureCode: "SOURCE_GENERATION_CHANGED",
      },
    ],
    [
      "derivative success through the decision-bearing success action",
      {
        actionCode: "upload.governance_work.succeeded",
        stage: "DERIVATIVES",
        providerCode: "test-fake-derivatives-v1",
        beforeStatus: "LEASED",
        afterStatus: "SUCCEEDED",
        beforeWorkVersion: 2,
        afterWorkVersion: 3,
        normalizedEvidenceDigest: "6".repeat(64),
      },
    ],
  ]

  it.each(invalidActionCases)("rejects %s", (_label, overrides) => {
    expect(() =>
      createUploadGovernanceWorkAuditDocument(
        governanceWorkAuditInput(overrides)
      )
    ).toThrow("Upload governance-work audit document is invalid")
  })

  it.each([
    ["PROVIDER_TIMEOUT", "IMMEDIATE_DEPENDENCY_BLOCK", "TEST_TIMEOUT"],
    ["USER_REJECTED_CONTENT", "RETRYABLE_TO_MAX_FIVE", "TEST_REJECTED"],
    ["DEPENDENCY_UNAVAILABLE", "RETRYABLE_TO_MAX_FIVE", "LEASE_EXPIRED"],
  ] as const)(
    "rejects the incoherent failure tuple %s/%s/%s",
    (failureClass, failureDisposition, failureCode) => {
      expect(() =>
        createUploadGovernanceWorkAuditDocument(
          governanceWorkAuditInput({
            actionCode: "upload.governance_work.retry_scheduled",
            beforeStatus: "LEASED",
            afterStatus: "RETRY_WAIT",
            beforeWorkVersion: 2,
            afterWorkVersion: 3,
            normalizedEvidenceDigest: "6".repeat(64),
            failureClass,
            failureDisposition,
            failureCode,
          })
        )
      ).toThrow("Upload governance-work audit document is invalid")
    }
  )

  it("rejects forbidden leakage and serializes no raw provider or object facts", () => {
    const document = createUploadGovernanceWorkAuditDocument(
      governanceWorkAuditInput()
    )
    const serialized = JSON.stringify(document)

    for (const forbidden of [
      "rawProviderBody",
      "objectKey",
      "leaseId",
      "attemptId",
      "signedUrl",
      "nativeStack",
    ]) {
      expect(serialized).not.toContain(forbidden)
      expect(() =>
        parseUploadGovernanceWorkAuditDocument({
          ...document,
          [forbidden]: "forbidden-secret",
        })
      ).toThrow("Upload governance-work audit document is invalid")
    }
  })
})
