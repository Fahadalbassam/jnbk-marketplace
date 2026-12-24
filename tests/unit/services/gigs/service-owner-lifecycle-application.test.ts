import type {
  ServiceGigAuditEventRecord,
  ServiceIdempotencyRecord,
} from "@/lib/db/repositories/service-gig-governance.repository"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import type { PersistedServicePublicationRecord } from "@/lib/db/repositories/service-publication-document"
import type { ServiceGigOwnerScope } from "@/lib/db/repositories/service-gig.repository"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import {
  findServiceRetentionPolicySet,
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
} from "@/lib/domain/services/gigs/retention-policy"
import { assertServiceGigOwnerPublicationLifecycleDtoPrivacy } from "@/lib/api/v1/service-gig-owner-publication-dto"
import { bindActivePublicationForPublicRead } from "@/lib/domain/services/gigs/public-read-eligibility"
import { transitionServiceGigLifecycle } from "@/lib/domain/services/gigs/lifecycle"
import type { PublicationFreshAuthority } from "@/lib/services/gigs/service-publication-application"
import { publicationEvidenceDigest } from "@/lib/services/gigs/service-publication-reconciliation"
import { PUBLICATION_AUTHORITY_DENIAL } from "@/lib/services/gigs/service-publication-runtime"
import {
  archiveServiceGig,
  pauseServicePublication,
  resumeServicePublication,
  startServiceGigReplacement,
  type ServiceOwnerLifecycleContext,
  type ServiceOwnerLifecycleDependencies,
  type ServiceOwnerLifecycleTransactionRunner,
} from "@/lib/services/gigs/service-owner-lifecycle-application"
import {
  createServiceGigHeadRecord,
  createServicePublicationRecordV2,
  createTestBeneficiaryPublicationAuthority,
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  SERVICE_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { createValidDraftContent } from "@/tests/unit/services/gigs/test-fixtures"
import { describe, expect, it, vi } from "vitest"

const NOW = new Date("2026-09-06T10:00:00.000Z")
const KEY_FINGERPRINT = "e".repeat(64)
const ARCHIVE_REASON = "owner-archive"

const RETENTION_POLICY_SET = findServiceRetentionPolicySet(
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20
)
if (RETENTION_POLICY_SET === null) {
  throw new Error("Approved Service retention policy fixture is unavailable")
}

const SCOPE: ServiceGigOwnerScope = Object.freeze({
  ownerUserId: OWNER_ID,
  providerProfileId: PROVIDER_ID,
})

const PUBLICATION = Object.freeze({
  ...createServicePublicationRecordV2(),
  disposition: Object.freeze({
    dispositionState: "ACTIVE",
    dispositionVersion: 1,
    submittedAt: FIXED_TIME,
    activatedAt: FIXED_TIME,
    lastActivatedAt: FIXED_TIME,
    rejectedAt: null,
    withdrawnAt: null,
    supersededAt: null,
    dispositionReasonCode: null,
  }),
})

function minimalPublicationAuthority(): PublicationFreshAuthority {
  const snapshot = PUBLICATION.snapshot.snapshot
  return Object.freeze({
    providerPublicSnapshot: snapshot.providerPublicSnapshot,
    providerCapabilitySnapshot: {
      ...snapshot.providerCapabilitySnapshot,
      capabilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
    },
    phoneAuthority: {
      evidenceId: "51000000-0000-4000-8000-000000000001",
      evidenceVersion: 1 as const,
      verifiedAt: FIXED_TIME.toISOString(),
      decidedAt: FIXED_TIME.toISOString(),
    },
    agreementAuthority: {
      acceptanceId: "52000000-0000-4000-8000-000000000001",
      acceptanceSchemaVersion: 1 as const,
      agreementKey: "PROVIDER_AGREEMENT" as const,
      agreementVersion: "provider-agreement-test-v1",
      agreementContentHash: "3".repeat(64),
      acceptedAt: FIXED_TIME.toISOString(),
      decidedAt: FIXED_TIME.toISOString(),
    },
    beneficiaryPublicationAuthority:
      createTestBeneficiaryPublicationAuthority(),
    providerTierAuthority: {
      tier: "standard",
      policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
      decidedAt: FIXED_TIME.toISOString(),
    },
    activeGigLimit: 2 as const,
    authorityDigest: `sha256:${"d".repeat(64)}`,
  }) as PublicationFreshAuthority
}

function lifecycleContext(
  overrides: Partial<ServiceOwnerLifecycleContext> = {}
): ServiceOwnerLifecycleContext {
  return Object.freeze({
    principal: Object.freeze({
      accountState: "enabled" as const,
      userId: OWNER_ID,
    }),
    repositoryContext: Object.freeze({
      actorUserId: OWNER_ID,
      securityVersion: 1,
      requestId: "lifecycle-test",
      correlationId: "lifecycle-test",
    }),
    environment: "test" as const,
    retentionPolicySet: RETENTION_POLICY_SET,
    ...overrides,
  })
}

function activePublishedHead(
  overrides: Partial<ServiceGigHeadRecord> = {}
): ServiceGigHeadRecord {
  return createServiceGigHeadRecord({
    draftState: "SUBMITTED",
    moderationState: "NOT_REQUIRED",
    readinessState: "READY",
    visibilityState: "ACTIVE",
    activePublicationId: PUBLICATION_ID,
    lastPublicationRevision: PUBLICATION.revision,
    version: 8,
    ...overrides,
  })
}

function pausedPublishedHead(
  overrides: Partial<ServiceGigHeadRecord> = {}
): ServiceGigHeadRecord {
  return activePublishedHead({
    visibilityState: "PAUSED",
    ...overrides,
  })
}

type VisibilityInput = Parameters<
  ServiceOwnerLifecycleDependencies["serviceGigs"]["transitionVisibilityByOwnerCas"]
>[1]
type ArchiveInput = Parameters<
  ServiceOwnerLifecycleDependencies["serviceGigs"]["archiveByOwnerCas"]
>[1]
type ReplacementInput = Parameters<
  ServiceOwnerLifecycleDependencies["serviceGigs"]["startReplacementByOwnerCas"]
>[1]

type TransactionStage = {
  head: ServiceGigHeadRecord | null
  audit: ServiceGigAuditEventRecord | null
  completion: ServiceIdempotencyRecord | null
}

function idempotencyScopeKey(
  value: Pick<
    ServiceIdempotencyRecord,
    "actorUserId" | "keyFingerprint" | "operation"
  >
): string {
  return `${value.actorUserId}\u0000${value.operation}\u0000${value.keyFingerprint}`
}

function createHarness(
  initialHead: ServiceGigHeadRecord,
  publication: PersistedServicePublicationRecord = PUBLICATION
) {
  const heads = new Map([[initialHead.serviceId, Object.freeze(initialHead)]])
  const idempotencyRecords = new Map<string, ServiceIdempotencyRecord>()
  const visibilityInputs: VisibilityInput[] = []
  const archiveInputs: ArchiveInput[] = []
  const replacementInputs: ReplacementInput[] = []
  const publicationEvidenceCalls: unknown[] = []
  const auditEvents: ServiceGigAuditEventRecord[] = []
  const control = {
    failAudit: false,
    failCompletion: false,
    unknownCommit: false,
  }
  let unknownMarks = 0
  let activeStage: TransactionStage | null = null
  let uuidSequence = 0

  const resolvePublicationAuthority = vi.fn(async () =>
    repositorySuccess(minimalPublicationAuthority())
  )
  const authorizeReplacementStart = vi.fn(async () => repositorySuccess(null))

  const authorizeEnabledOwner = vi.fn(
    async (_context: ServiceOwnerLifecycleContext, serviceId: string) => {
      const head = heads.get(serviceId)
      if (
        !head ||
        head.ownerUserId !== SCOPE.ownerUserId ||
        head.providerProfileId !== SCOPE.providerProfileId
      ) {
        return Object.freeze({
          ok: false as const,
          code: "RESOURCE_NOT_FOUND" as const,
        })
      }
      return Object.freeze({
        ok: true as const,
        value: Object.freeze({ scope: SCOPE, head }),
      })
    }
  )

  function findIdempotencyByRecordId(
    recordId: string
  ): ServiceIdempotencyRecord | null {
    return (
      [...idempotencyRecords.values()].find(
        (record) => record.recordId === recordId
      ) ?? null
    )
  }

  function storeIdempotency(record: ServiceIdempotencyRecord): void {
    idempotencyRecords.set(idempotencyScopeKey(record), Object.freeze(record))
  }

  const runTransaction: ServiceOwnerLifecycleTransactionRunner = async (
    context,
    run
  ) => {
    activeStage = { head: null, audit: null, completion: null }
    const candidate = await run({} as TransactionalRepositoryContext)
    if (!candidate.ok) {
      activeStage = null
      return Object.freeze({
        ok: false as const,
        code: "BUSINESS_OPERATION_REJECTED" as const,
        mayHaveCommitted: false,
        retryBusinessCommand: false as const,
        failure: candidate,
      })
    }
    const stage = activeStage
    activeStage = null
    if (stage?.head) heads.set(stage.head.serviceId, stage.head)
    if (stage?.audit) auditEvents.push(stage.audit)
    if (stage?.completion) storeIdempotency(stage.completion)
    void context
    if (control.unknownCommit) {
      return Object.freeze({
        ok: false as const,
        code: "UNKNOWN_COMMIT_RESULT" as const,
        mayHaveCommitted: true,
        retryBusinessCommand: false as const,
      })
    }
    return Object.freeze({ ok: true as const, value: candidate.value })
  }

  const dependencies: ServiceOwnerLifecycleDependencies = Object.freeze({
    serviceGigs: Object.freeze({
      async findOwnedHead(
        _context: RepositoryContext,
        scope: ServiceGigOwnerScope,
        serviceId: string
      ) {
        const head = heads.get(serviceId)
        return repositorySuccess(
          head &&
            head.ownerUserId === scope.ownerUserId &&
            head.providerProfileId === scope.providerProfileId
            ? head
            : null
        )
      },
      async transitionVisibilityByOwnerCas(
        _context: TransactionalRepositoryContext,
        input: VisibilityInput
      ) {
        visibilityInputs.push(input)
        const current = heads.get(input.serviceId)
        if (!current) {
          return repositoryFailure("NOT_FOUND", "missing head")
        }
        if (current.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "stale version")
        }
        if (current.visibilityState !== input.from) {
          return repositoryFailure("STATE_CONFLICT", "visibility mismatch")
        }
        if (current.activePublicationId !== input.expectedActivePublicationId) {
          return repositoryFailure("STATE_CONFLICT", "publication mismatch")
        }
        const record: ServiceGigHeadRecord = Object.freeze({
          ...current,
          visibilityState: input.to,
          version: current.version + 1,
          updatedAt: NOW,
        })
        if (activeStage === null) {
          return repositoryFailure("VALIDATION_FAILED", "missing stage")
        }
        activeStage.head = record
        return repositorySuccess(record)
      },
      async archiveByOwnerCas(
        _context: TransactionalRepositoryContext,
        input: ArchiveInput
      ) {
        archiveInputs.push(input)
        const current = heads.get(input.serviceId)
        if (!current) {
          return repositoryFailure("NOT_FOUND", "missing head")
        }
        if (current.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "stale version")
        }
        if (
          current.draftState !== input.expectedDraftState ||
          current.visibilityState !== input.expectedVisibilityState ||
          current.moderationState !== input.expectedModerationState ||
          current.pendingPublicationId !== null ||
          current.pendingModerationCaseId !== null
        ) {
          return repositoryFailure("STATE_CONFLICT", "archive mismatch")
        }
        const record: ServiceGigHeadRecord = Object.freeze({
          ...current,
          draftState: "ARCHIVED",
          visibilityState: "ARCHIVED",
          activePublicationId: current.activePublicationId,
          version: current.version + 1,
          updatedAt: NOW,
        })
        if (activeStage === null) {
          return repositoryFailure("VALIDATION_FAILED", "missing stage")
        }
        activeStage.head = record
        return repositorySuccess(record)
      },
      async startReplacementByOwnerCas(
        _context: TransactionalRepositoryContext,
        input: ReplacementInput
      ) {
        replacementInputs.push(input)
        const current = heads.get(input.serviceId)
        if (!current) {
          return repositoryFailure("NOT_FOUND", "missing head")
        }
        if (current.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "stale version")
        }
        if (
          current.draftState !== input.expectedDraftState ||
          current.visibilityState !== input.expectedVisibilityState ||
          current.activePublicationId !== input.expectedActivePublicationId ||
          current.pendingPublicationId !== null ||
          current.pendingModerationCaseId !== null ||
          current.lastPublicationRevision !== input.sourcePublication.revision
        ) {
          return repositoryFailure("STATE_CONFLICT", "replacement mismatch")
        }
        const snapshot = input.sourcePublication.snapshot.snapshot
        const record: ServiceGigHeadRecord = Object.freeze({
          ...current,
          content: snapshot.content,
          releaseRefs:
            "releaseRefs" in snapshot && snapshot.releaseRefs
              ? snapshot.releaseRefs
              : current.releaseRefs,
          draftState: "DRAFT",
          readinessState: "STALE",
          moderationState: "NOT_SUBMITTED",
          readiness: null,
          activePublicationId: input.expectedActivePublicationId,
          version: current.version + 1,
          updatedAt: NOW,
        })
        if (activeStage === null) {
          return repositoryFailure("VALIDATION_FAILED", "missing stage")
        }
        activeStage.head = record
        return repositorySuccess(record)
      },
    }),
    publications: Object.freeze({
      async findPublicationEvidence(
        _context: TransactionalRepositoryContext,
        input: Readonly<{
          ownerUserId: string
          providerProfileId: string
          serviceId: string
          publicationId: string
        }>
      ) {
        publicationEvidenceCalls.push(input)
        if (input.publicationId !== PUBLICATION_ID) {
          return repositorySuccess(null)
        }
        return repositorySuccess(publication)
      },
      async findOwnedByServiceAndRevision(
        _context: RepositoryContext,
        input: Readonly<{
          ownerUserId: string
          serviceId: string
          revision: number
        }>
      ) {
        if (
          input.ownerUserId !== SCOPE.ownerUserId ||
          input.serviceId !== SERVICE_ID ||
          input.revision !== publication.revision
        ) {
          return repositorySuccess(null)
        }
        return repositorySuccess(publication)
      },
    }),
    audit: Object.freeze({
      async append(
        _context: TransactionalRepositoryContext,
        event: ServiceGigAuditEventRecord
      ) {
        if (control.failAudit) {
          return repositoryFailure("UNAVAILABLE", "audit unavailable")
        }
        if (activeStage === null) {
          return repositoryFailure("VALIDATION_FAILED", "missing stage")
        }
        activeStage.audit = event
        return repositorySuccess({ eventId: event.eventId })
      },
    }),
    idempotency: Object.freeze({
      async claim(
        _context: RepositoryContext,
        input: Parameters<
          ServiceOwnerLifecycleDependencies["idempotency"]["claim"]
        >[1]
      ) {
        const scopeKey = idempotencyScopeKey(input)
        const existing = idempotencyRecords.get(scopeKey)
        if (existing) {
          if (
            existing.requestDigest !== input.requestDigest ||
            existing.targetScopeDigest !== input.targetScopeDigest
          ) {
            return repositoryFailure(
              "IDEMPOTENCY_CONFLICT",
              "idempotency key reused"
            )
          }
          return repositorySuccess({ claimed: false, record: existing })
        }
        const record: ServiceIdempotencyRecord = Object.freeze({
          recordId: input.recordId,
          actorUserId: input.actorUserId,
          operation: input.operation,
          targetScopeDigest: input.targetScopeDigest,
          keyFingerprint: input.keyFingerprint,
          requestDigest: input.requestDigest,
          reservedResourceId: input.reservedResourceId,
          safeResponseRef: null,
          state: "IN_PROGRESS",
          leaseExpiresAt: new Date(NOW.getTime() + 15 * 60_000),
          reconcileAfter: null,
          retentionPolicyVersion: input.retentionPolicyVersion,
          purgeAfter: null,
          createdAt: NOW,
          updatedAt: NOW,
          version: 1,
        })
        storeIdempotency(record)
        return repositorySuccess({ claimed: true, record })
      },
      async completeInTransaction(
        _context: TransactionalRepositoryContext,
        input: Parameters<
          ServiceOwnerLifecycleDependencies["idempotency"]["completeInTransaction"]
        >[1]
      ) {
        if (control.failCompletion) {
          return repositoryFailure("UNAVAILABLE", "completion unavailable")
        }
        const current = findIdempotencyByRecordId(input.claim.recordId)
        if (!current || current.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "completion mismatch")
        }
        const completed: ServiceIdempotencyRecord = Object.freeze({
          ...current,
          safeResponseRef: input.safeResponseRef,
          state: "COMPLETED",
          leaseExpiresAt: null,
          reconcileAfter: null,
          retentionPolicyVersion:
            input.terminalRetention.retentionPolicyVersion,
          purgeAfter: input.terminalRetention.purgeAfter,
          updatedAt: NOW,
          version: current.version + 1,
        })
        if (activeStage === null) {
          return repositoryFailure("VALIDATION_FAILED", "missing stage")
        }
        activeStage.completion = completed
        return repositorySuccess(completed)
      },
      async markUnknownCommitForReconciliation() {
        unknownMarks += 1
        return repositorySuccess(null)
      },
      async reacquireFailedRetryable() {
        return repositoryFailure("UNCERTAIN_WRITE", "not implemented")
      },
      async recordKnownFailure(
        _context: RepositoryContext,
        input: Parameters<
          ServiceOwnerLifecycleDependencies["idempotency"]["recordKnownFailure"]
        >[1]
      ) {
        const current = findIdempotencyByRecordId(input.claim.recordId)
        if (!current || current.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "failure mismatch")
        }
        storeIdempotency(
          Object.freeze({
            ...current,
            safeResponseRef: input.safeResponseRef,
            state: input.state,
            leaseExpiresAt: null,
            reconcileAfter: null,
            retentionPolicyVersion:
              input.terminalRetention.retentionPolicyVersion,
            purgeAfter: input.terminalRetention.purgeAfter,
            updatedAt: NOW,
            version: current.version + 1,
          })
        )
        return repositorySuccess(null)
      },
    }),
    runTransaction,
    now: () => NOW,
    uuid: () =>
      `90000000-0000-4000-8000-${String(++uuidSequence).padStart(12, "0")}`,
    authorizeEnabledOwner,
    resolvePublicationAuthority,
    authorizeReplacementStart,
  }) as ServiceOwnerLifecycleDependencies

  return Object.freeze({
    dependencies,
    heads,
    visibilityInputs,
    archiveInputs,
    replacementInputs,
    publicationEvidenceCalls,
    auditEvents,
    control,
    unknownMarks: () => unknownMarks,
    resolvePublicationAuthority,
    authorizeReplacementStart,
    authorizeEnabledOwner,
  })
}

describe("T2B7A service owner lifecycle application", () => {
  it("pauses ACTIVE to PAUSED successfully", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    const result = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      statusCode: 200,
      idempotent: false,
      value: {
        serviceId: SERVICE_ID,
        version: head.version + 1,
        visibilityState: "PAUSED",
        activePublication: {
          publicationId: PUBLICATION_ID,
          revision: head.lastPublicationRevision,
        },
      },
    })
    expect(harness.visibilityInputs).toEqual([
      expect.objectContaining({
        serviceId: SERVICE_ID,
        expectedVersion: head.version,
        from: "ACTIVE",
        to: "PAUSED",
      }),
    ])
  })

  it("rejects pause on stale expectedVersion with VERSION_CONFLICT", async () => {
    const head = activePublishedHead({ version: 8 })
    const harness = createHarness(head)
    const result = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: 7 },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.visibilityInputs).toHaveLength(0)
  })

  it("rejects pause when already PAUSED with RESOURCE_STATE_INVALID", async () => {
    const head = pausedPublishedHead()
    const harness = createHarness(head)
    const result = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
    expect(harness.visibilityInputs).toHaveLength(0)
  })

  it("pauses without checking publication authority", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    vi.mocked(harness.resolvePublicationAuthority).mockResolvedValue(
      repositoryFailure("FORBIDDEN", "must not be consulted")
    )

    const result = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.resolvePublicationAuthority).not.toHaveBeenCalled()
  })

  it("resumes PAUSED to ACTIVE when publication authority is present", async () => {
    const head = pausedPublishedHead()
    const harness = createHarness(head)
    const result = await resumeServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      statusCode: 200,
      value: {
        serviceId: SERVICE_ID,
        version: head.version + 1,
        visibilityState: "ACTIVE",
      },
    })
    expect(harness.resolvePublicationAuthority).toHaveBeenCalledTimes(1)
    expect(harness.visibilityInputs).toEqual([
      expect.objectContaining({
        from: "PAUSED",
        to: "ACTIVE",
      }),
    ])
  })

  it.each([
    [
      "SETTLEMENT_BENEFICIARY_REQUIRED",
      PUBLICATION_AUTHORITY_DENIAL.SETTLEMENT_BENEFICIARY_REQUIRED,
    ],
    ["AUTHORIZATION_DENIED", "capability denied"],
  ] as const)(
    "denies resume without authority as %s",
    async (expectedCode, denialMessage) => {
      const head = pausedPublishedHead()
      const harness = createHarness(head)
      vi.mocked(harness.resolvePublicationAuthority).mockResolvedValue(
        repositoryFailure("FORBIDDEN", denialMessage)
      )

      const result = await resumeServicePublication(
        lifecycleContext(),
        SERVICE_ID,
        { expectedVersion: head.version },
        KEY_FINGERPRINT,
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: expectedCode })
      expect(harness.visibilityInputs).toHaveLength(0)
    }
  )

  it("archives with reason while preserving activePublicationId in the CAS mutation", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    const result = await archiveServiceGig(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version, reasonCode: ARCHIVE_REASON },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      value: {
        serviceId: SERVICE_ID,
        version: head.version + 1,
        states: {
          draftState: "ARCHIVED",
          visibilityState: "ARCHIVED",
        },
      },
    })
    expect(harness.archiveInputs).toEqual([
      expect.objectContaining({
        serviceId: SERVICE_ID,
        expectedVersion: head.version,
        expectedDraftState: "SUBMITTED",
        expectedVisibilityState: "ACTIVE",
        reasonCode: ARCHIVE_REASON,
      }),
    ])
    expect(harness.heads.get(SERVICE_ID)?.activePublicationId).toBe(
      PUBLICATION_ID
    )
  })

  it("rejects resume after archive because lifecycle is terminal", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    expect(
      (
        await archiveServiceGig(
          lifecycleContext(),
          SERVICE_ID,
          { expectedVersion: head.version, reasonCode: ARCHIVE_REASON },
          KEY_FINGERPRINT,
          harness.dependencies
        )
      ).ok
    ).toBe(true)

    const archived = harness.heads.get(SERVICE_ID)!
    const result = await resumeServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: archived.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
  })

  it("starts replacement from publication draft while preserving activePublicationId", async () => {
    const publicationContent = PUBLICATION.snapshot.snapshot.content
    const distinctDraft = createValidDraftContent({
      title: "Replacement source title from publication",
    })
    const head = activePublishedHead({
      content: distinctDraft,
    })
    const harness = createHarness(head)

    const result = await startServiceGigReplacement(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      statusCode: 201,
      value: {
        serviceId: SERVICE_ID,
        version: head.version + 1,
        states: {
          draftState: "DRAFT",
          readinessState: "STALE",
          moderationState: "NOT_SUBMITTED",
          visibilityState: "ACTIVE",
        },
      },
    })
    expect(harness.replacementInputs).toEqual([
      expect.objectContaining({
        serviceId: SERVICE_ID,
        expectedVersion: head.version,
        expectedDraftState: "SUBMITTED",
        expectedVisibilityState: "ACTIVE",
        expectedActivePublicationId: PUBLICATION_ID,
        sourcePublication: PUBLICATION,
      }),
    ])
    expect(result.ok && result.value.content).toEqual(publicationContent)
    expect(result.ok && result.value.content).not.toEqual(distinctDraft)
    expect(harness.heads.get(SERVICE_ID)?.activePublicationId).toBe(
      PUBLICATION_ID
    )
  })

  it("replays a completed pause command idempotently", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    const first = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )
    expect(first).toMatchObject({ ok: true, idempotent: false })

    const replay = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(replay).toEqual({ ...first, idempotent: true })
    expect(harness.visibilityInputs).toHaveLength(1)
  })

  it("replays completed resume, archive, and replacement commands", async () => {
    const resumeHead = pausedPublishedHead()
    const resumeHarness = createHarness(resumeHead)
    const resumeFirst = await resumeServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: resumeHead.version },
      KEY_FINGERPRINT,
      resumeHarness.dependencies
    )
    const resumeReplay = await resumeServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: resumeHead.version },
      KEY_FINGERPRINT,
      resumeHarness.dependencies
    )
    expect(resumeFirst).toMatchObject({ ok: true, idempotent: false })
    expect(resumeReplay).toEqual({ ...resumeFirst, idempotent: true })
    expect(resumeHarness.visibilityInputs).toHaveLength(1)

    const archiveHead = activePublishedHead()
    const archiveHarness = createHarness(archiveHead)
    const archiveFirst = await archiveServiceGig(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: archiveHead.version, reasonCode: ARCHIVE_REASON },
      KEY_FINGERPRINT,
      archiveHarness.dependencies
    )
    const archiveReplay = await archiveServiceGig(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: archiveHead.version, reasonCode: ARCHIVE_REASON },
      KEY_FINGERPRINT,
      archiveHarness.dependencies
    )
    expect(archiveFirst).toMatchObject({ ok: true, idempotent: false })
    expect(archiveReplay).toEqual({ ...archiveFirst, idempotent: true })
    expect(archiveHarness.archiveInputs).toHaveLength(1)

    const replacementHead = activePublishedHead()
    const replacementHarness = createHarness(replacementHead)
    const replacementFirst = await startServiceGigReplacement(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: replacementHead.version },
      KEY_FINGERPRINT,
      replacementHarness.dependencies
    )
    const replacementReplay = await startServiceGigReplacement(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: replacementHead.version },
      KEY_FINGERPRINT,
      replacementHarness.dependencies
    )
    expect(replacementFirst).toMatchObject({ ok: true, idempotent: false })
    expect(replacementReplay).toEqual({ ...replacementFirst, idempotent: true })
    expect(replacementHarness.replacementInputs).toHaveLength(1)
  })

  it("records rejected claims and rejects same-key payload changes", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    const stale = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version - 1 },
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const replay = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version - 1 },
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const conflict = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(stale).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(replay).toEqual(stale)
    expect(conflict).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
    expect(harness.visibilityInputs).toHaveLength(0)
  })

  it.each(["audit", "idempotency completion"] as const)(
    "rolls back the mutation when %s cannot commit",
    async (failurePoint) => {
      const head = activePublishedHead()
      const harness = createHarness(head)
      if (failurePoint === "audit") harness.control.failAudit = true
      else harness.control.failCompletion = true

      const result = await pauseServicePublication(
        lifecycleContext(),
        SERVICE_ID,
        { expectedVersion: head.version },
        KEY_FINGERPRINT,
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
      expect(harness.heads.get(SERVICE_ID)).toEqual(head)
      expect(harness.auditEvents).toHaveLength(0)
    }
  )

  it("returns uncertainty and marks reconciliation after an unknown commit", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    harness.control.unknownCommit = true

    const result = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(harness.unknownMarks()).toBe(1)
    expect(harness.heads.get(SERVICE_ID)?.visibilityState).toBe("PAUSED")
    expect(harness.auditEvents).toHaveLength(1)
  })

  it("uses only current draft-authoring authority to start replacement", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    vi.mocked(harness.resolvePublicationAuthority).mockResolvedValue(
      repositoryFailure(
        "FORBIDDEN",
        PUBLICATION_AUTHORITY_DENIAL.SETTLEMENT_BENEFICIARY_REQUIRED
      )
    )

    const result = await startServiceGigReplacement(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    expect(harness.authorizeReplacementStart).toHaveBeenCalledTimes(1)
    expect(harness.resolvePublicationAuthority).not.toHaveBeenCalled()
  })

  it("fails replacement when current draft-authoring authority is lost", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    vi.mocked(harness.authorizeReplacementStart).mockResolvedValue(
      repositoryFailure("FORBIDDEN", "services.provider revoked")
    )

    const result = await startServiceGigReplacement(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "AUTHORIZATION_DENIED" })
    expect(harness.replacementInputs).toHaveLength(0)
  })

  it("copies the last rejected immutable publication when no active pointer exists", async () => {
    const head = activePublishedHead({
      draftState: "REJECTED",
      moderationState: "REJECTED",
      visibilityState: "UNPUBLISHED",
      activePublicationId: null,
    })
    const rejectedPublication = Object.freeze({
      ...PUBLICATION,
      disposition: Object.freeze({
        dispositionState: "REJECTED" as const,
        dispositionVersion: 2,
        submittedAt: FIXED_TIME,
        activatedAt: null,
        lastActivatedAt: null,
        rejectedAt: FIXED_TIME,
        withdrawnAt: null,
        supersededAt: null,
        dispositionReasonCode: "moderation-rejected",
      }),
    })
    const harness = createHarness(head, rejectedPublication)

    const result = await startServiceGigReplacement(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      value: {
        states: { draftState: "DRAFT", visibilityState: "UNPUBLISHED" },
      },
    })
    expect(harness.replacementInputs[0]).toMatchObject({
      expectedActivePublicationId: null,
      sourcePublication: rejectedPublication,
    })
  })

  it("anchors archive once with an immutable terminal audit fact", async () => {
    const head = activePublishedHead()
    const harness = createHarness(head)
    const first = await archiveServiceGig(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version, reasonCode: ARCHIVE_REASON },
      "a".repeat(64),
      harness.dependencies
    )
    const loser = await archiveServiceGig(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version, reasonCode: ARCHIVE_REASON },
      "b".repeat(64),
      harness.dependencies
    )

    expect(first.ok).toBe(true)
    expect(loser).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.auditEvents).toHaveLength(1)
    expect(harness.auditEvents[0]).toMatchObject({
      actionCode: "service_gig.archived",
      targetId: SERVICE_ID,
      publicationId: PUBLICATION_ID,
      reasonCode: ARCHIVE_REASON,
      occurredAt: NOW,
      metadata: {
        priorDraftState: "SUBMITTED",
        priorVisibilityState: "ACTIVE",
      },
    })
    expect(harness.heads.get(SERVICE_ID)).toMatchObject({
      draftState: "ARCHIVED",
      visibilityState: "ARCHIVED",
      activePublicationId: PUBLICATION_ID,
    })
    expect(PUBLICATION.disposition.dispositionState).toBe("ACTIVE")
  })

  it("serializes the required shared-CAS lifecycle race matrix", async () => {
    const cases = [
      {
        name: "pause vs resume",
        head: activePublishedHead(),
        winner: pauseServicePublication,
        winnerBody: { expectedVersion: 8 },
        loser: resumeServicePublication,
        loserBody: { expectedVersion: 8 },
      },
      {
        name: "pause vs start-replacement",
        head: activePublishedHead(),
        winner: pauseServicePublication,
        winnerBody: { expectedVersion: 8 },
        loser: startServiceGigReplacement,
        loserBody: { expectedVersion: 8 },
      },
      {
        name: "archive vs resume",
        head: pausedPublishedHead(),
        winner: archiveServiceGig,
        winnerBody: { expectedVersion: 8, reasonCode: ARCHIVE_REASON },
        loser: resumeServicePublication,
        loserBody: { expectedVersion: 8 },
      },
      {
        name: "archive vs start-replacement",
        head: activePublishedHead(),
        winner: archiveServiceGig,
        winnerBody: { expectedVersion: 8, reasonCode: ARCHIVE_REASON },
        loser: startServiceGigReplacement,
        loserBody: { expectedVersion: 8 },
      },
      {
        name: "start-replacement vs start-replacement",
        head: activePublishedHead(),
        winner: startServiceGigReplacement,
        winnerBody: { expectedVersion: 8 },
        loser: startServiceGigReplacement,
        loserBody: { expectedVersion: 8 },
      },
    ] as const

    for (const [index, race] of cases.entries()) {
      const harness = createHarness(race.head)
      const winner = await race.winner(
        lifecycleContext(),
        SERVICE_ID,
        race.winnerBody,
        String(index + 1).repeat(64),
        harness.dependencies
      )
      const loser = await race.loser(
        lifecycleContext(),
        SERVICE_ID,
        race.loserBody,
        String(index + 6).repeat(64),
        harness.dependencies
      )
      expect(winner, race.name).toMatchObject({ ok: true })
      expect(loser, race.name).toEqual({ ok: false, code: "VERSION_CONFLICT" })
      expect(harness.heads.get(SERVICE_ID)?.version, race.name).toBe(9)
      expect(harness.auditEvents, race.name).toHaveLength(1)
    }
  })

  it.each([
    ["provider restriction loss", "provider restriction denied"],
    ["services.provider loss", "services.provider denied"],
    ["service.publish loss", "service.publish denied"],
    ["Agreement loss", "Provider Agreement denied"],
    ["phone authority loss", "phone readiness denied"],
  ])("fails a resume race against %s", async (_name, message) => {
    const head = pausedPublishedHead()
    const harness = createHarness(head)
    vi.mocked(harness.resolvePublicationAuthority).mockResolvedValue(
      repositoryFailure("FORBIDDEN", message)
    )

    const result = await resumeServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "AUTHORIZATION_DENIED" })
    expect(harness.visibilityInputs).toHaveLength(0)
  })

  it("fails a resume race against beneficiary loss", async () => {
    const head = pausedPublishedHead()
    const harness = createHarness(head)
    vi.mocked(harness.resolvePublicationAuthority).mockResolvedValue(
      repositoryFailure(
        "FORBIDDEN",
        PUBLICATION_AUTHORITY_DENIAL.SETTLEMENT_BENEFICIARY_REQUIRED
      )
    )

    const result = await resumeServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({
      ok: false,
      code: "SETTLEMENT_BENEFICIARY_REQUIRED",
    })
    expect(harness.visibilityInputs).toHaveLength(0)
  })

  it("keeps replacement compatible with submit and T2B6 immutable reads", async () => {
    const head = activePublishedHead({
      content: createValidDraftContent({ title: "Old mutable title" }),
    })
    const harness = createHarness(head)
    const replacement = await startServiceGigReplacement(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )
    expect(replacement.ok).toBe(true)
    if (!replacement.ok) return

    const nextHead = harness.heads.get(SERVICE_ID)!
    const submitCompatibility = transitionServiceGigLifecycle(
      {
        version: nextHead.version,
        draftState: nextHead.draftState,
        readinessState: "READY",
        moderationState: nextHead.moderationState,
        visibilityState: nextHead.visibilityState,
        adminSuppressionState: nextHead.adminSuppressionState,
        providerEligibility: "ALLOWED",
      },
      "SUBMIT_PUBLICATION",
      {
        expectedSourceVersion: nextHead.version,
        capabilityAllowed: true,
        hasPendingPublication: false,
        hasActivePublication: true,
        activePublicationDisposition: "ACTIVE",
        moderationRequired: false,
        moderationPolicyVersion: "service-publication-automatic-v1",
        directActivationAllowed: true,
        beneficiaryPublicationReady: true,
      }
    )
    expect(submitCompatibility).toMatchObject({
      accepted: true,
      publication: { activePublicationEffect: "REPLACED" },
    })

    const candidate = Object.freeze({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      activePublicationId: PUBLICATION_ID,
      activeCategoryKey: "test.category",
      activeSkillIds: Object.freeze([]),
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: BigInt(1),
      activePublishedAt: FIXED_TIME,
    })
    const beforeEdit = bindActivePublicationForPublicRead(
      candidate,
      PUBLICATION
    )
    harness.heads.set(
      SERVICE_ID,
      Object.freeze({
        ...nextHead,
        content: createValidDraftContent({ title: "Private replacement edit" }),
        version: nextHead.version + 1,
      })
    )
    const afterEdit = bindActivePublicationForPublicRead(candidate, PUBLICATION)
    expect(beforeEdit).not.toBeNull()
    expect(afterEdit).toEqual(beforeEdit)
    expect(afterEdit?.snapshot.snapshot.content).toEqual(
      PUBLICATION.snapshot.snapshot.content
    )
    expect(harness.auditEvents[0]?.metadata.nextHeadDigest).toBe(
      publicationEvidenceDigest(nextHead)
    )
  })

  it("returns publication lifecycle DTOs without forbidden keys", async () => {
    const head = activePublishedHead({
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
    })
    const harness = createHarness(head)
    const result = await pauseServicePublication(
      lifecycleContext(),
      SERVICE_ID,
      { expectedVersion: head.version },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(() =>
      assertServiceGigOwnerPublicationLifecycleDtoPrivacy(result.value)
    ).not.toThrow()
    const serialized = JSON.stringify(result.value)
    expect(serialized).not.toContain(OWNER_ID)
    expect(serialized).not.toContain(PROVIDER_ID)
    expect(serialized).not.toContain("snapshot")
    expect(serialized).not.toContain("beneficiary")
  })
})
