import { parseInternalUserId } from "@/lib/db/object-id"
import type { CapabilityGrantProjection } from "@/lib/db/repositories/capability-grant-document"
import type { ProviderProfileOwnerProjection } from "@/lib/db/repositories/provider-profile-document"
import type { ProviderRestrictionProjection } from "@/lib/db/repositories/provider-restriction-document"
import type {
  ServiceGigAuditEventRecord,
  ServiceIdempotencyRecord,
  ServiceIdempotencyState,
} from "@/lib/db/repositories/service-gig-governance.repository"
import type { ServiceGigHeadRecord } from "@/lib/db/repositories/service-gig-document"
import type {
  CreateServiceGigHeadInput,
  ServiceGigOwnerScope,
} from "@/lib/db/repositories/service-gig.repository"
import type { ServiceRetentionEnvelope } from "@/lib/db/repositories/service-persistence"
import {
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type RepositoryErrorCode,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  CURRENT_SERVICE_PRICING_POLICY,
  SERVICE_PRICING_POLICY_VERSION,
} from "@/lib/domain/services/gigs/pricing-policy"
import {
  findServiceRetentionPolicySet,
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
} from "@/lib/domain/services/gigs/retention-policy"
import { parseProviderProfileId } from "@/lib/domain/providers/provider-profile"
import {
  CREATE_PRIVATE_SERVICE_DRAFT_OPERATION,
  createPrivateServiceDraft,
  listPrivateServiceDrafts,
  readPrivateServiceDraft,
  UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION,
  updatePrivateServiceDraft,
  type PrivateServiceDraftContext,
  type PrivateServiceDraftDependencies,
  type PrivateServiceDraftTransactionRunner,
} from "@/lib/services/gigs/private-draft-application"
import {
  createServiceGigHeadRecord,
  OWNER_ID,
  PROVIDER_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"
import {
  createTestValidationContext,
  createValidDraftContent,
} from "@/tests/unit/services/gigs/test-fixtures"
import { describe, expect, it } from "vitest"

const NOW = new Date("2026-08-20T10:30:00.000Z")
const OTHER_OWNER_ID = parseInternalUserId(
  "55555555-5555-4555-8555-555555555555"
)
const OTHER_PROVIDER_ID = "66666666-6666-4666-8666-666666666666"
const KEY_FINGERPRINT = "1".repeat(64)
const OTHER_KEY_FINGERPRINT = "2".repeat(64)
const LOWERCASE_AUDIT_TOKEN = /^[a-z0-9](?:[a-z0-9._-]{0,127})$/u

const RETENTION_POLICY_SET = findServiceRetentionPolicySet(
  SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20
)
if (RETENTION_POLICY_SET === null) {
  throw new Error("Current Service retention fixture is unavailable")
}

const RELEASE_REFS = createServiceGigHeadRecord().releaseRefs

function providerProfile(
  overrides: Partial<ProviderProfileOwnerProjection> = {}
): ProviderProfileOwnerProjection {
  return Object.freeze({
    _id: PROVIDER_ID,
    userId: OWNER_ID,
    state: "draft",
    publicHandle: null,
    publicVisibility: false,
    providerType: null,
    categoryCodes: [],
    serviceTypeScopes: [],
    deliveryMode: null,
    regionCode: null,
    city: null,
    serviceAreaSummary: null,
    publicTitle: null,
    publicSummary: null,
    skills: [],
    languages: [],
    workExperience: [],
    education: [],
    credentials: [],
    portfolio: [],
    availabilitySummary: null,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    ...overrides,
  })
}

function capabilityGrant(
  overrides: Partial<CapabilityGrantProjection> = {}
): CapabilityGrantProjection {
  return Object.freeze({
    _id: "service-provider-grant",
    userId: OWNER_ID,
    capabilityCode: "services.provider",
    scopeType: "account",
    scopeId: null,
    status: "active",
    sourceType: "provider_onboarding_start",
    sourceId: PROVIDER_ID,
    effectiveFrom: NOW,
    effectiveUntil: null,
    version: 1,
    ...overrides,
  }) as CapabilityGrantProjection
}

function clearRestriction(
  overrides: Partial<ProviderRestrictionProjection> = {}
): ProviderRestrictionProjection {
  return Object.freeze({
    ownerUserId: OWNER_ID,
    providerProfileId: parseProviderProfileId(PROVIDER_ID),
    providerActivityBlocked: false,
    publicationBlocked: false,
    publicProfileBlocked: false,
    version: 1,
    ...overrides,
  })
}

function applicationContext(
  overrides: Partial<PrivateServiceDraftContext> = {}
): PrivateServiceDraftContext {
  return Object.freeze({
    principal: Object.freeze({
      accountState: "enabled" as const,
      userId: OWNER_ID,
    }),
    repositoryContext: Object.freeze({
      requestId: "request-private-service-draft",
      correlationId: "correlation-private-service-draft",
      actorUserId: OWNER_ID,
      securityVersion: 7,
      sessionRef: "web-session-private-service-draft",
    }),
    environment: "test" as const,
    pricingPolicy: CURRENT_SERVICE_PRICING_POLICY,
    retentionPolicySet: RETENTION_POLICY_SET,
    ...overrides,
  })
}

function emptyCreateInput() {
  return Object.freeze({
    content: Object.freeze({
      contentLocale: "en" as const,
      title: "",
      description: "",
      categoryKey: null,
      selectedSkillIds: Object.freeze([]),
      serviceType: null,
      metadataValues: Object.freeze({}),
      packageMode: "fixed" as const,
      packages: Object.freeze([]),
      extras: Object.freeze([]),
      buyerRequirementTemplate: Object.freeze({
        definitionKeys: Object.freeze([]),
        selectedKeys: Object.freeze([]),
      }),
    }),
  })
}

function pricedCreateInput() {
  const { mediaUploadIds: _serverOwnedMedia, ...content } =
    createValidDraftContent()
  void _serverOwnedMedia
  return Object.freeze({ content: Object.freeze(content) })
}

type ClaimInput = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["claim"]
>[1]
type CompleteInput = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["completeInTransaction"]
>[1]
type UnknownInput = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["markUnknownCommitForReconciliation"]
>[1]
type KnownFailureInput = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["recordKnownFailure"]
>[1]
type ReplaceInput = Parameters<
  PrivateServiceDraftDependencies["serviceGigs"]["replaceOwnedContentCas"]
>[1]
type ProfileFindArgs = Parameters<
  PrivateServiceDraftDependencies["providerProfiles"]["findByOwner"]
>
type GrantFindArgs = Parameters<
  PrivateServiceDraftDependencies["capabilityGrants"]["findActiveByScope"]
>
type HeadFindArgs = Parameters<
  PrivateServiceDraftDependencies["serviceGigs"]["findOwnedHead"]
>
type HeadListArgs = Parameters<
  PrivateServiceDraftDependencies["serviceGigs"]["listOwnedHeads"]
>
type InsertArgs = Parameters<
  PrivateServiceDraftDependencies["serviceGigs"]["insertDraft"]
>
type ReplaceArgs = Parameters<
  PrivateServiceDraftDependencies["serviceGigs"]["replaceOwnedContentCas"]
>
type AuditAppendArgs = Parameters<
  PrivateServiceDraftDependencies["audit"]["append"]
>
type ClaimArgs = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["claim"]
>
type CompleteArgs = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["completeInTransaction"]
>
type UnknownArgs = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["markUnknownCommitForReconciliation"]
>
type ReacquireArgs = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["reacquireFailedRetryable"]
>
type KnownFailureArgs = Parameters<
  PrivateServiceDraftDependencies["idempotency"]["recordKnownFailure"]
>

type TransactionStage = {
  head: ServiceGigHeadRecord | null
  audit: ServiceGigAuditEventRecord | null
  completion: ServiceIdempotencyRecord | null
}

type HarnessControls = {
  profile: ProviderProfileOwnerProjection | null
  grant: CapabilityGrantProjection | null
  restriction: ProviderRestrictionProjection | null
  releaseThrows: boolean
  storedReleaseThrows: boolean
  validationContextThrows: boolean
  validationContextNull: boolean
  mutationFailure: RepositoryErrorCode | null
  auditFailure: RepositoryErrorCode | null
  completionFailure: RepositoryErrorCode | null
  knownFailureTransitionFails: boolean
  forceUnclaimedInProgress: boolean
  bypassRepositoryScopeChecks: boolean
  transactionMode: "normal" | "throw" | "unknown"
}

function idempotencyScopeKey(
  value: Pick<
    ServiceIdempotencyRecord,
    "actorUserId" | "keyFingerprint" | "operation"
  >
): string {
  return `${value.actorUserId}\u0000${value.operation}\u0000${value.keyFingerprint}`
}

function createHarness(initialHeads: readonly ServiceGigHeadRecord[] = []) {
  const heads = new Map(
    initialHeads.map((head) => [head.serviceId, Object.freeze(head)] as const)
  )
  const idempotencyRecords = new Map<string, ServiceIdempotencyRecord>()
  const committedAudits: ServiceGigAuditEventRecord[] = []
  const trace: string[] = []
  const claimInputs: ClaimInput[] = []
  const insertInputs: CreateServiceGigHeadInput[] = []
  const replaceInputs: ReplaceInput[] = []
  const auditAttempts: ServiceGigAuditEventRecord[] = []
  const resolveValidationContextInputs: {
    releaseRefs: unknown
    categoryKey: string
  }[] = []
  const auditContexts: TransactionalRepositoryContext[] = []
  const completionInputs: CompleteInput[] = []
  const unknownInputs: UnknownInput[] = []
  const knownFailureInputs: KnownFailureInput[] = []
  const ownerReadScopes: ServiceGigOwnerScope[] = []
  const grantRequests: Array<Readonly<{ capabilityCode: string }>> = []
  const transactionContexts: RepositoryContext[] = []
  let activeStage: TransactionStage | null = null
  let uuidSequence = 0
  let transactionCount = 0

  const controls: HarnessControls = {
    profile: providerProfile(),
    grant: capabilityGrant(),
    restriction: clearRestriction(),
    releaseThrows: false,
    storedReleaseThrows: false,
    validationContextThrows: false,
    validationContextNull: false,
    mutationFailure: null,
    auditFailure: null,
    completionFailure: null,
    knownFailureTransitionFails: false,
    forceUnclaimedInProgress: false,
    bypassRepositoryScopeChecks: false,
    transactionMode: "normal",
  }

  function uuid(): string {
    uuidSequence += 1
    return `00000000-0000-4000-8000-${uuidSequence
      .toString(16)
      .padStart(12, "0")}`
  }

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

  const runTransaction: PrivateServiceDraftTransactionRunner = async (
    context,
    run
  ) => {
    transactionCount += 1
    transactionContexts.push(context)
    trace.push("transaction")
    activeStage = { head: null, audit: null, completion: null }
    let candidate
    try {
      candidate = await run({} as TransactionalRepositoryContext)
    } catch {
      activeStage = null
      return Object.freeze({
        ok: false,
        code: "TRANSACTION_FAILED" as const,
        mayHaveCommitted: false,
        retryBusinessCommand: false as const,
      })
    }
    if (!candidate.ok) {
      activeStage = null
      return Object.freeze({
        ok: false,
        code: "BUSINESS_OPERATION_REJECTED" as const,
        mayHaveCommitted: false,
        retryBusinessCommand: false as const,
        failure: candidate,
      })
    }
    const stage = activeStage
    activeStage = null
    if (controls.transactionMode === "throw") {
      throw new Error("simulated transaction runner throw")
    }
    if (controls.transactionMode === "unknown") {
      return Object.freeze({
        ok: false,
        code: "UNKNOWN_COMMIT_RESULT" as const,
        mayHaveCommitted: true,
        retryBusinessCommand: false as const,
      })
    }
    if (stage?.head) heads.set(stage.head.serviceId, stage.head)
    if (stage?.audit) committedAudits.push(stage.audit)
    if (stage?.completion) storeIdempotency(stage.completion)
    trace.push("commit")
    return Object.freeze({ ok: true as const, value: candidate.value })
  }

  const dependencies: PrivateServiceDraftDependencies = Object.freeze({
    providerProfiles: Object.freeze({
      async findByOwner(
        _context: ProfileFindArgs[0],
        _owner: ProfileFindArgs[1]
      ) {
        void _context
        void _owner
        trace.push("profile")
        return repositorySuccess(controls.profile)
      },
    }),
    providerRestrictions: Object.freeze({
      async findByOwner() {
        trace.push("restriction")
        return repositorySuccess(controls.restriction)
      },
    }),
    capabilityGrants: Object.freeze({
      async findActiveByScope(
        _context: GrantFindArgs[0],
        filter: GrantFindArgs[1]
      ) {
        trace.push("capability")
        grantRequests.push(filter)
        return repositorySuccess(controls.grant)
      },
    }),
    serviceGigs: Object.freeze({
      async findOwnedHead(
        _context: HeadFindArgs[0],
        scope: HeadFindArgs[1],
        serviceId: HeadFindArgs[2]
      ) {
        trace.push("find")
        ownerReadScopes.push(scope)
        const head = heads.get(serviceId)
        return repositorySuccess(
          head &&
            (controls.bypassRepositoryScopeChecks ||
              (head.ownerUserId === scope.ownerUserId &&
                head.providerProfileId === scope.providerProfileId))
            ? head
            : null
        )
      },
      async listOwnedHeads(_context: HeadListArgs[0], input: HeadListArgs[1]) {
        trace.push("list")
        const values = [...heads.values()]
          .filter(
            (head) =>
              controls.bypassRepositoryScopeChecks ||
              (head.ownerUserId === input.scope.ownerUserId &&
                head.providerProfileId === input.scope.providerProfileId &&
                head.draftState === input.draftState)
          )
          .sort(
            (left, right) =>
              right.updatedAt.getTime() - left.updatedAt.getTime() ||
              left.serviceId.localeCompare(right.serviceId)
          )
          .slice(0, input.limit)
        return repositorySuccess(Object.freeze(values))
      },
      async insertDraft(
        _transactionContext: InsertArgs[0],
        input: InsertArgs[1]
      ) {
        trace.push("insert")
        insertInputs.push(input)
        if (controls.mutationFailure) {
          return repositoryFailure(
            controls.mutationFailure,
            "simulated create failure"
          )
        }
        const record: ServiceGigHeadRecord = Object.freeze({
          ...input,
          createdAt: NOW,
          updatedAt: NOW,
          version: 1,
        })
        if (activeStage === null) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "missing transaction stage"
          )
        }
        activeStage.head = record
        return repositorySuccess(record)
      },
      async replaceOwnedContentCas(
        _transactionContext: ReplaceArgs[0],
        input: ReplaceArgs[1]
      ) {
        trace.push("replace")
        replaceInputs.push(input)
        if (controls.mutationFailure) {
          return repositoryFailure(
            controls.mutationFailure,
            "simulated update failure"
          )
        }
        const current = heads.get(input.serviceId)
        if (
          !current ||
          current.ownerUserId !== input.scope.ownerUserId ||
          current.providerProfileId !== input.scope.providerProfileId
        ) {
          return repositoryFailure("NOT_FOUND", "not found")
        }
        if (current.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "stale version")
        }
        if (!input.allowedDraftStates.includes(current.draftState as never)) {
          return repositoryFailure("STATE_CONFLICT", "state conflict")
        }
        const record: ServiceGigHeadRecord = Object.freeze({
          ...current,
          content: input.content,
          draftState: "DRAFT",
          readinessState: input.nextReadinessState,
          moderationState: "NOT_SUBMITTED",
          readiness: null,
          retention: input.retention,
          updatedAt: NOW,
          version: current.version + 1,
        })
        if (activeStage === null) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "missing transaction stage"
          )
        }
        activeStage.head = record
        return repositorySuccess(record)
      },
    }),
    audit: Object.freeze({
      async append(
        transactionContext: AuditAppendArgs[0],
        event: AuditAppendArgs[1]
      ) {
        trace.push("audit")
        auditAttempts.push(event)
        auditContexts.push(transactionContext)
        if (controls.auditFailure) {
          return repositoryFailure(
            controls.auditFailure,
            "simulated audit failure"
          )
        }
        if (event.actionCode === "service_gig.draft.updated") {
          const changed = event.metadata.changedFieldNames
          if (
            !Array.isArray(changed) ||
            changed.some(
              (field) =>
                typeof field !== "string" || !LOWERCASE_AUDIT_TOKEN.test(field)
            )
          ) {
            return repositoryFailure(
              "VALIDATION_FAILED",
              "invalid changed field token"
            )
          }
        }
        if (activeStage === null) {
          return repositoryFailure(
            "VALIDATION_FAILED",
            "missing transaction stage"
          )
        }
        activeStage.audit = event
        return repositorySuccess({ eventId: event.eventId })
      },
    }),
    idempotency: Object.freeze({
      async claim(_context: ClaimArgs[0], input: ClaimArgs[1]) {
        trace.push("claim")
        claimInputs.push(input)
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
        return repositorySuccess({
          claimed: !controls.forceUnclaimedInProgress,
          record,
        })
      },
      async completeInTransaction(
        _transactionContext: CompleteArgs[0],
        input: CompleteArgs[1]
      ) {
        trace.push("complete")
        completionInputs.push(input)
        if (controls.completionFailure) {
          return repositoryFailure(
            controls.completionFailure,
            "simulated completion failure"
          )
        }
        const current = findIdempotencyByRecordId(input.claim.recordId)
        if (!current || current.version !== input.expectedVersion) {
          return repositoryFailure(
            "VERSION_CONFLICT",
            "completion version conflict"
          )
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
          return repositoryFailure(
            "VALIDATION_FAILED",
            "missing transaction stage"
          )
        }
        activeStage.completion = completed
        return repositorySuccess(completed)
      },
      async markUnknownCommitForReconciliation(
        _context: UnknownArgs[0],
        input: UnknownArgs[1]
      ) {
        trace.push("mark-unknown")
        unknownInputs.push(input)
        const current = findIdempotencyByRecordId(input.claim.recordId)
        if (!current || current.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "mark conflict")
        }
        const uncertain: ServiceIdempotencyRecord = Object.freeze({
          ...current,
          state: "UNCERTAIN_RECONCILIATION_REQUIRED",
          safeResponseRef: null,
          leaseExpiresAt: null,
          reconcileAfter: input.reconcileAfter,
          purgeAfter: null,
          updatedAt: NOW,
          version: current.version + 1,
        })
        storeIdempotency(uncertain)
        return repositorySuccess(uncertain)
      },
      async reacquireFailedRetryable(
        _context: ReacquireArgs[0],
        input: ReacquireArgs[1]
      ) {
        trace.push("reacquire")
        const current = findIdempotencyByRecordId(input.claim.recordId)
        if (
          !current ||
          current.state !== "FAILED_RETRYABLE" ||
          current.version !== input.expectedVersion
        ) {
          return repositoryFailure("VERSION_CONFLICT", "reacquire conflict")
        }
        const reacquired: ServiceIdempotencyRecord = Object.freeze({
          ...current,
          state: "IN_PROGRESS",
          safeResponseRef: null,
          leaseExpiresAt: new Date(NOW.getTime() + 15 * 60_000),
          reconcileAfter: null,
          purgeAfter: null,
          updatedAt: NOW,
          version: current.version + 1,
        })
        storeIdempotency(reacquired)
        return repositorySuccess(reacquired)
      },
      async recordKnownFailure(
        _context: KnownFailureArgs[0],
        input: KnownFailureArgs[1]
      ) {
        trace.push("record-failure")
        knownFailureInputs.push(input)
        if (controls.knownFailureTransitionFails) {
          return repositoryFailure(
            "UNCERTAIN_WRITE",
            "simulated failure transition uncertainty"
          )
        }
        const current = findIdempotencyByRecordId(input.claim.recordId)
        if (!current || current.version !== input.expectedVersion) {
          return repositoryFailure("VERSION_CONFLICT", "failure conflict")
        }
        const failed: ServiceIdempotencyRecord = Object.freeze({
          ...current,
          state: input.state,
          safeResponseRef: input.safeResponseRef,
          leaseExpiresAt: null,
          reconcileAfter: null,
          retentionPolicyVersion:
            input.terminalRetention.retentionPolicyVersion,
          purgeAfter: input.terminalRetention.purgeAfter,
          updatedAt: NOW,
          version: current.version + 1,
        })
        storeIdempotency(failed)
        return repositorySuccess(failed)
      },
    }),
    runTransaction,
    resolvePublishedReleaseRefs() {
      trace.push("release")
      if (controls.releaseThrows) throw new Error("release unavailable")
      return RELEASE_REFS
    },
    assertStoredReleaseRefs(releaseRefs) {
      trace.push("stored-release")
      if (controls.storedReleaseThrows) {
        throw new Error("stored release unavailable")
      }
      expect(releaseRefs).toEqual(RELEASE_REFS)
    },
    resolveValidationContext(input) {
      trace.push("validation-context")
      resolveValidationContextInputs.push(input)
      if (controls.validationContextThrows) {
        throw new Error("frozen release unavailable")
      }
      return controls.validationContextNull
        ? null
        : createTestValidationContext({
            environment: "test",
            pricingPolicyVersion: input.pricingPolicyVersion,
          })
    },
    now: () => new Date(NOW.getTime()),
    uuid,
  })

  return {
    dependencies,
    controls,
    heads,
    idempotencyRecords,
    committedAudits,
    trace,
    claimInputs,
    insertInputs,
    replaceInputs,
    auditAttempts,
    resolveValidationContextInputs,
    auditContexts,
    completionInputs,
    unknownInputs,
    knownFailureInputs,
    ownerReadScopes,
    grantRequests,
    transactionContexts,
    get transactionCount() {
      return transactionCount
    },
  }
}

function activeHoldRetention(): ServiceRetentionEnvelope {
  return Object.freeze({
    deletionState: "active",
    deletedAt: null,
    retentionClass: "service-gig-draft",
    retentionPolicyVersion:
      SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
    legalHold: Object.freeze({
      active: true,
      holdId: "hold-service-draft",
      authorityCode: "legal",
      reviewAt: new Date("2026-09-20T00:00:00.000Z"),
      version: 2,
    }),
    purgeAfter: null,
  })
}

function stateOf(
  harness: ReturnType<typeof createHarness>,
  keyFingerprint = KEY_FINGERPRINT,
  operation = CREATE_PRIVATE_SERVICE_DRAFT_OPERATION
): ServiceIdempotencyState | null {
  return (
    [...harness.idempotencyRecords.values()].find(
      (record) =>
        record.keyFingerprint === keyFingerprint &&
        record.operation === operation
    )?.state ?? null
  )
}

describe("private Service draft application", () => {
  it("creates a structurally empty private draft for an incomplete provider without pricing or publish readiness", async () => {
    const harness = createHarness()
    const result = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      statusCode: 201,
      idempotent: false,
      value: {
        content: {
          title: "",
          packages: [],
          extras: [],
          mediaUploadIds: [],
        },
        states: {
          draftState: "DRAFT",
          readinessState: "INCOMPLETE",
          moderationState: "NOT_SUBMITTED",
          visibilityState: "UNPUBLISHED",
        },
        version: 1,
      },
    })
    expect(harness.grantRequests).toEqual([
      expect.objectContaining({ capabilityCode: "services.provider" }),
    ])
    expect(harness.insertInputs).toHaveLength(1)
    expect(harness.insertInputs[0]).toMatchObject({
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      createIdempotencyKeyDigest: KEY_FINGERPRINT,
      releaseRefs: RELEASE_REFS,
      draftState: "DRAFT",
      retention: {
        retentionClass: "service-gig-draft",
        retentionPolicyVersion:
          SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
      },
    })
    expect(harness.insertInputs[0]!.retention.purgeAfter?.toISOString()).toBe(
      "2027-08-20T10:30:00.000Z"
    )
    expect(harness.auditAttempts).toEqual([
      expect.objectContaining({
        targetType: "service_gig",
        targetId: harness.insertInputs[0]!.serviceId,
        actorId: OWNER_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        actionCode: "service_gig.draft.created",
        fromStateCode: null,
        toStateCode: "DRAFT",
        idempotencyKeyFingerprintRef: KEY_FINGERPRINT,
        policyVersions: {
          retention: SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
        },
        metadata: {
          draftState: "DRAFT",
          readinessState: "INCOMPLETE",
        },
        retention: expect.objectContaining({
          retentionClass: "service-audit-event",
        }),
      }),
    ])
    expect(
      harness.trace.filter((entry) =>
        [
          "claim",
          "transaction",
          "insert",
          "audit",
          "complete",
          "commit",
        ].includes(entry)
      )
    ).toEqual(["claim", "transaction", "insert", "audit", "complete", "commit"])
    expect(harness.transactionContexts[0]).toMatchObject({
      actorUserId: OWNER_ID,
      idempotencyKeyDigest: KEY_FINGERPRINT,
    })
    expect(harness.completionInputs[0]).toMatchObject({
      safeResponseRef: {
        resourceType: "service_gig",
        resourceId: harness.insertInputs[0]!.serviceId,
        resourceVersion: 1,
        statusCode: 201,
      },
    })
    expect(
      harness.completionInputs[0]!.terminalRetention.purgeAfter?.toISOString()
    ).toBe("2026-11-18T10:30:00.000Z")
  })

  it.each([
    ["retention", applicationContext({ retentionPolicySet: null })],
    ["release", applicationContext()],
  ] as const)(
    "fails before idempotency claim when %s authority is unavailable",
    async (authority, context) => {
      const harness = createHarness()
      if (authority === "release") harness.controls.releaseThrows = true

      const result = await createPrivateServiceDraft(
        context,
        emptyCreateInput(),
        KEY_FINGERPRINT,
        harness.dependencies
      )

      expect(result).toEqual({ ok: false, code: "FEATURE_UNAVAILABLE" })
      expect(harness.claimInputs).toHaveLength(0)
      expect(harness.transactionCount).toBe(0)
      expect(harness.insertInputs).toHaveLength(0)
    }
  )

  it("requires the exact enabled owner, services.provider grant, profile, and restriction binding", async () => {
    const wrongPrincipalHarness = createHarness()
    const wrongPrincipal = applicationContext({
      repositoryContext: Object.freeze({
        ...applicationContext().repositoryContext,
        actorUserId: OTHER_OWNER_ID,
      }),
    })
    expect(
      await createPrivateServiceDraft(
        wrongPrincipal,
        emptyCreateInput(),
        KEY_FINGERPRINT,
        wrongPrincipalHarness.dependencies
      )
    ).toEqual({ ok: false, code: "AUTHORIZATION_DENIED" })
    expect(wrongPrincipalHarness.grantRequests).toHaveLength(0)

    const disabledHarness = createHarness()
    expect(
      await createPrivateServiceDraft(
        applicationContext({
          principal: Object.freeze({
            accountState: "suspended",
            userId: OWNER_ID,
          }),
        }),
        emptyCreateInput(),
        KEY_FINGERPRINT,
        disabledHarness.dependencies
      )
    ).toEqual({ ok: false, code: "AUTHORIZATION_DENIED" })

    const missingGrantHarness = createHarness()
    missingGrantHarness.controls.grant = null
    expect(
      await createPrivateServiceDraft(
        applicationContext(),
        emptyCreateInput(),
        KEY_FINGERPRINT,
        missingGrantHarness.dependencies
      )
    ).toEqual({ ok: false, code: "AUTHORIZATION_DENIED" })

    const wrongProfileHarness = createHarness()
    wrongProfileHarness.controls.profile = providerProfile({
      userId: OTHER_OWNER_ID,
    })
    expect(
      await createPrivateServiceDraft(
        applicationContext(),
        emptyCreateInput(),
        KEY_FINGERPRINT,
        wrongProfileHarness.dependencies
      )
    ).toEqual({ ok: false, code: "AUTHORIZATION_DENIED" })

    const blockedHarness = createHarness()
    blockedHarness.controls.restriction = clearRestriction({
      providerActivityBlocked: true,
    })
    expect(
      await createPrivateServiceDraft(
        applicationContext(),
        emptyCreateInput(),
        KEY_FINGERPRINT,
        blockedHarness.dependencies
      )
    ).toEqual({ ok: false, code: "AUTHORIZATION_DENIED" })

    for (const harness of [
      disabledHarness,
      missingGrantHarness,
      wrongProfileHarness,
      blockedHarness,
    ]) {
      expect(harness.claimInputs).toHaveLength(0)
      expect(harness.insertInputs).toHaveLength(0)
    }
  })

  it("rejects create and update server-owned or unknown fields before claim", async () => {
    const createServerOwned = createHarness()
    expect(
      await createPrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        {
          content: {
            ...emptyCreateInput().content,
            mediaUploadIds: [],
          },
        },
        KEY_FINGERPRINT,
        createServerOwned.dependencies
      )
    ).toEqual({ ok: false, code: "VALIDATION_FAILED" })

    const createUnknown = createHarness()
    expect(
      await createPrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        {
          content: {
            ...emptyCreateInput().content,
            unrecognized: true,
          },
        },
        KEY_FINGERPRINT,
        createUnknown.dependencies
      )
    ).toEqual({ ok: false, code: "VALIDATION_FAILED" })

    const head = createServiceGigHeadRecord()
    const updateServerOwned = createHarness([head])
    expect(
      await updatePrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        head.serviceId,
        { expectedVersion: 1, patch: { mediaUploadIds: [] } },
        KEY_FINGERPRINT,
        updateServerOwned.dependencies
      )
    ).toEqual({ ok: false, code: "VALIDATION_FAILED" })

    const updateUnknown = createHarness([head])
    expect(
      await updatePrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        head.serviceId,
        { expectedVersion: 1, patch: { unrecognized: true } },
        KEY_FINGERPRINT,
        updateUnknown.dependencies
      )
    ).toEqual({ ok: false, code: "VALIDATION_FAILED" })

    for (const harness of [
      createServerOwned,
      createUnknown,
      updateServerOwned,
      updateUnknown,
    ]) {
      expect(harness.claimInputs).toHaveLength(0)
      expect(harness.transactionCount).toBe(0)
    }
  })

  it("requires pricing before claim only when create content contains governed money", async () => {
    const unavailable = createHarness()
    expect(
      await createPrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        pricedCreateInput(),
        KEY_FINGERPRINT,
        unavailable.dependencies
      )
    ).toEqual({ ok: false, code: "FEATURE_UNAVAILABLE" })
    expect(unavailable.claimInputs).toHaveLength(0)

    const invalid = createHarness()
    const priced = pricedCreateInput()
    const invalidInput = {
      content: {
        ...priced.content,
        packages: [
          {
            ...priced.content.packages[0]!,
            price: { amount: "9.99", currency: "SAR" },
          },
        ],
      },
    }
    expect(
      await createPrivateServiceDraft(
        applicationContext(),
        invalidInput,
        KEY_FINGERPRINT,
        invalid.dependencies
      )
    ).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(invalid.claimInputs).toHaveLength(0)
  })

  it("replays the same successful create and conflicts on changed intent without a duplicate mutation", async () => {
    const harness = createHarness()
    const first = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const replay = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const conflict = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      {
        content: { ...emptyCreateInput().content, title: "Different intent" },
      },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(first).toMatchObject({ ok: true, idempotent: false })
    expect(replay).toMatchObject({
      ok: true,
      idempotent: true,
      statusCode: 201,
      value: { serviceId: harness.insertInputs[0]!.serviceId },
    })
    expect(conflict).toEqual({ ok: false, code: "IDEMPOTENCY_CONFLICT" })
    expect(harness.insertInputs).toHaveLength(1)
    expect(harness.committedAudits).toHaveLength(1)
    expect(harness.transactionCount).toBe(1)
  })

  it("returns operation-in-progress without entering a business transaction", async () => {
    const harness = createHarness()
    harness.controls.forceUnclaimedInProgress = true

    const result = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({
      ok: false,
      code: "IDEMPOTENCY_OPERATION_IN_PROGRESS",
    })
    expect(harness.transactionCount).toBe(0)
    expect(harness.insertInputs).toHaveLength(0)
  })

  it("marks an unknown commit for reconciliation and blocks blind retry", async () => {
    const harness = createHarness()
    harness.controls.transactionMode = "unknown"

    const first = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const mutationAttempts = harness.insertInputs.length
    const second = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(first).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(second).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(harness.unknownInputs).toHaveLength(1)
    expect(harness.unknownInputs[0]!.reconcileAfter.toISOString()).toBe(
      "2026-08-20T10:31:00.000Z"
    )
    expect(stateOf(harness)).toBe("UNCERTAIN_RECONCILIATION_REQUIRED")
    expect(harness.insertInputs).toHaveLength(mutationAttempts)
    expect(harness.heads.size).toBe(0)
    expect(harness.committedAudits).toHaveLength(0)
    expect(harness.transactionCount).toBe(1)
  })

  it("treats an unexpected transaction-runner throw as uncertain and blocks blind retry", async () => {
    const harness = createHarness()
    harness.controls.transactionMode = "throw"

    const first = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const mutationAttempts = harness.insertInputs.length
    const second = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(first).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(second).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(harness.unknownInputs).toHaveLength(1)
    expect(stateOf(harness)).toBe("UNCERTAIN_RECONCILIATION_REQUIRED")
    expect(harness.insertInputs).toHaveLength(mutationAttempts)
    expect(harness.heads.size).toBe(0)
    expect(harness.committedAudits).toHaveLength(0)
    expect(harness.transactionCount).toBe(1)
  })

  it("rolls back a create on audit failure and safely retries with the same reserved service ID", async () => {
    const harness = createHarness()
    harness.controls.auditFailure = "UNAVAILABLE"
    const failed = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const reservedServiceId = harness.claimInputs[0]!.reservedResourceId

    expect(failed).toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect(stateOf(harness)).toBe("FAILED_RETRYABLE")
    expect(harness.heads.size).toBe(0)
    expect(harness.committedAudits).toHaveLength(0)
    expect(harness.completionInputs).toHaveLength(0)
    expect(harness.knownFailureInputs[0]).toMatchObject({
      state: "FAILED_RETRYABLE",
      safeResponseRef: { resourceId: reservedServiceId, statusCode: 503 },
      terminalRetention: { purgeAfter: null },
    })

    harness.controls.auditFailure = null
    const retried = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )
    expect(retried).toMatchObject({
      ok: true,
      value: { serviceId: reservedServiceId },
    })
    expect(stateOf(harness)).toBe("COMPLETED")
    expect(harness.insertInputs[1]!.serviceId).toBe(reservedServiceId)
    expect(harness.trace).toContain("reacquire")
  })

  it("rolls back head and audit when idempotency completion fails", async () => {
    const harness = createHarness()
    harness.controls.completionFailure = "VERSION_CONFLICT"

    const result = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.heads.size).toBe(0)
    expect(harness.committedAudits).toHaveLength(0)
    expect(stateOf(harness)).toBe("FAILED_TERMINAL")
    expect(harness.knownFailureInputs[0]).toMatchObject({
      state: "FAILED_TERMINAL",
      safeResponseRef: { statusCode: 409 },
    })
  })

  it("returns uncertainty instead of a false business result when failure finalization is not durable", async () => {
    const harness = createHarness()
    harness.controls.mutationFailure = "UNAVAILABLE"
    harness.controls.knownFailureTransitionFails = true

    const result = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(harness.heads.size).toBe(0)
    expect(harness.auditAttempts).toHaveLength(0)
    expect(stateOf(harness)).toBe("IN_PROGRESS")
  })

  it("updates by exact owner/profile/version CAS, refreshes retention, and emits canonical audit field tokens", async () => {
    const head = createServiceGigHeadRecord({
      readinessState: "READY",
      retention: activeHoldRetention(),
      version: 4,
    })
    const harness = createHarness([head])
    const result = await updatePrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      head.serviceId,
      {
        expectedVersion: 4,
        patch: {
          buyerRequirementTemplate: {
            definitionKeys: ["project-goals"],
            selectedKeys: [],
          },
          title: "Updated service title",
        },
      },
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const replay = await updatePrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      head.serviceId,
      {
        expectedVersion: 4,
        patch: {
          buyerRequirementTemplate: {
            definitionKeys: ["project-goals"],
            selectedKeys: [],
          },
          title: "Updated service title",
        },
      },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      statusCode: 200,
      value: {
        serviceId: head.serviceId,
        version: 5,
        states: { draftState: "DRAFT", readinessState: "STALE" },
        content: { title: "Updated service title" },
      },
    })
    expect(replay).toMatchObject({
      ok: true,
      statusCode: 200,
      idempotent: true,
      value: { serviceId: head.serviceId, version: 5 },
    })
    expect(harness.replaceInputs).toEqual([
      expect.objectContaining({
        scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
        serviceId: head.serviceId,
        expectedVersion: 4,
        allowedDraftStates: ["DRAFT", "REJECTED"],
        nextReadinessState: "STALE",
        retention: expect.objectContaining({
          retentionClass: "service-gig-draft",
          retentionPolicyVersion:
            SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
          legalHold: activeHoldRetention().legalHold,
          purgeAfter: null,
        }),
      }),
    ])
    expect(harness.auditAttempts).toEqual([
      expect.objectContaining({
        actionCode: "service_gig.draft.updated",
        fromStateCode: "DRAFT",
        toStateCode: "DRAFT",
        metadata: {
          priorVersion: 4,
          nextVersion: 5,
          changedFieldNames: ["buyer_requirement_template", "title"],
        },
      }),
    ])
    expect(harness.committedAudits).toHaveLength(1)
    expect(harness.transactionCount).toBe(1)
    expect(harness.completionInputs[0]).toMatchObject({
      safeResponseRef: {
        resourceId: head.serviceId,
        resourceVersion: 5,
        statusCode: 200,
      },
    })
  })

  it("allows a non-money save without pricing even when the stored draft already contains prices", async () => {
    const head = createServiceGigHeadRecord()
    const harness = createHarness([head])

    const result = await updatePrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      head.serviceId,
      { expectedVersion: 1, patch: { description: "A revised description" } },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      value: { content: { description: "A revised description" } },
    })
    expect(harness.auditAttempts[0]!.policyVersions).toEqual({
      retention: SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
    })
  })

  it("requires and applies current pricing before claim for a money-bearing patch", async () => {
    const head = createServiceGigHeadRecord()
    const packageWith = (amount: string) => [
      {
        ...head.content.packages[0]!,
        price: { amount, currency: "SAR" },
      },
    ]

    const unavailable = createHarness([head])
    expect(
      await updatePrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        head.serviceId,
        {
          expectedVersion: 1,
          patch: { packages: packageWith("10.00") },
        },
        KEY_FINGERPRINT,
        unavailable.dependencies
      )
    ).toEqual({ ok: false, code: "FEATURE_UNAVAILABLE" })
    expect(unavailable.claimInputs).toHaveLength(0)

    const invalid = createHarness([head])
    expect(
      await updatePrivateServiceDraft(
        applicationContext(),
        head.serviceId,
        { expectedVersion: 1, patch: { packages: packageWith("9.99") } },
        KEY_FINGERPRINT,
        invalid.dependencies
      )
    ).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(invalid.claimInputs).toHaveLength(0)

    const valid = createHarness([head])
    const result = await updatePrivateServiceDraft(
      applicationContext(),
      head.serviceId,
      { expectedVersion: 1, patch: { packages: packageWith("10.00") } },
      KEY_FINGERPRINT,
      valid.dependencies
    )
    expect(result).toMatchObject({
      ok: true,
      value: {
        content: { packages: [{ price: { amount: "10", currency: "SAR" } }] },
      },
    })
    expect(valid.replaceInputs[0]!.content.packages[0]!.price).toEqual({
      amount: "10",
      currency: "SAR",
    })
    expect(valid.auditAttempts[0]!.policyVersions).toEqual({
      retention: SERVICE_RETENTION_POLICY_VERSION_APPROVED_2026_08_20,
      pricing: SERVICE_PRICING_POLICY_VERSION,
    })
  })

  it("claims then durably finalizes stale-version and uneditable-state CAS rejections", async () => {
    const head = createServiceGigHeadRecord()

    const stale = createHarness([head])
    expect(
      await updatePrivateServiceDraft(
        applicationContext(),
        head.serviceId,
        { expectedVersion: 2, patch: { title: "stale" } },
        KEY_FINGERPRINT,
        stale.dependencies
      )
    ).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(stale.claimInputs).toHaveLength(1)
    expect(stale.transactionCount).toBe(1)
    expect(stale.auditAttempts).toHaveLength(0)
    expect(
      stateOf(stale, KEY_FINGERPRINT, UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION)
    ).toBe("FAILED_TERMINAL")

    const submittedHead = createServiceGigHeadRecord({
      draftState: "SUBMITTED",
    })
    const uneditable = createHarness([submittedHead])
    expect(
      await updatePrivateServiceDraft(
        applicationContext(),
        submittedHead.serviceId,
        { expectedVersion: 1, patch: { title: "not editable" } },
        KEY_FINGERPRINT,
        uneditable.dependencies
      )
    ).toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
    expect(uneditable.claimInputs).toHaveLength(1)
    expect(uneditable.transactionCount).toBe(1)
    expect(uneditable.auditAttempts).toHaveLength(0)
    expect(
      stateOf(
        uneditable,
        KEY_FINGERPRINT,
        UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION
      )
    ).toBe("FAILED_TERMINAL")
  })

  it("fails update before claim for foreign ownership or unavailable frozen refs", async () => {
    const head = createServiceGigHeadRecord()

    const foreign = createHarness([
      createServiceGigHeadRecord({
        ownerUserId: OTHER_OWNER_ID,
        providerProfileId: OTHER_PROVIDER_ID,
      }),
    ])
    expect(
      await updatePrivateServiceDraft(
        applicationContext(),
        head.serviceId,
        { expectedVersion: 1, patch: { title: "foreign" } },
        KEY_FINGERPRINT,
        foreign.dependencies
      )
    ).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })

    const unavailableRefs = createHarness([head])
    unavailableRefs.controls.storedReleaseThrows = true
    expect(
      await updatePrivateServiceDraft(
        applicationContext(),
        head.serviceId,
        { expectedVersion: 1, patch: { title: "new title" } },
        KEY_FINGERPRINT,
        unavailableRefs.dependencies
      )
    ).toEqual({ ok: false, code: "FEATURE_UNAVAILABLE" })

    for (const harness of [foreign, unavailableRefs]) {
      expect(harness.claimInputs).toHaveLength(0)
      expect(harness.transactionCount).toBe(0)
    }
  })

  it("does not overwrite on a CAS race and atomically omits update audit/completion", async () => {
    const head = createServiceGigHeadRecord()
    const harness = createHarness([head])
    harness.controls.mutationFailure = "VERSION_CONFLICT"

    const result = await updatePrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      head.serviceId,
      { expectedVersion: 1, patch: { title: "losing update" } },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VERSION_CONFLICT" })
    expect(harness.heads.get(head.serviceId)).toEqual(head)
    expect(harness.auditAttempts).toHaveLength(0)
    expect(harness.completionInputs).toHaveLength(0)
    expect(
      stateOf(harness, KEY_FINGERPRINT, UPDATE_PRIVATE_SERVICE_DRAFT_OPERATION)
    ).toBe("FAILED_TERMINAL")
  })

  it("reads and lists only the exact owner/provider scope", async () => {
    const own = createServiceGigHeadRecord()
    const foreign = createServiceGigHeadRecord({
      serviceId: "77777777-7777-4777-8777-777777777777",
      ownerUserId: OTHER_OWNER_ID,
      providerProfileId: OTHER_PROVIDER_ID,
    })
    const harness = createHarness([own, foreign])

    const read = await readPrivateServiceDraft(
      applicationContext(),
      own.serviceId,
      harness.dependencies
    )
    const missing = await readPrivateServiceDraft(
      applicationContext(),
      foreign.serviceId,
      harness.dependencies
    )
    const list = await listPrivateServiceDrafts(
      applicationContext(),
      { draftState: "DRAFT", limit: 20 },
      harness.dependencies
    )

    expect(read).toMatchObject({
      ok: true,
      value: { serviceId: own.serviceId },
    })
    expect(missing).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })
    expect(list).toMatchObject({
      ok: true,
      value: { items: [{ serviceId: own.serviceId }], hasMore: false },
    })
    expect(harness.ownerReadScopes).toEqual([
      { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
      { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
    ])
  })

  it("fails closed when repository reads violate exact owner/profile scope", async () => {
    const foreign = createServiceGigHeadRecord({
      ownerUserId: OTHER_OWNER_ID,
      providerProfileId: OTHER_PROVIDER_ID,
    })
    const harness = createHarness([foreign])
    harness.controls.bypassRepositoryScopeChecks = true

    expect(
      await readPrivateServiceDraft(
        applicationContext(),
        foreign.serviceId,
        harness.dependencies
      )
    ).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })
    expect(
      await updatePrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        foreign.serviceId,
        { expectedVersion: 1, patch: { title: "must not leak" } },
        KEY_FINGERPRINT,
        harness.dependencies
      )
    ).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })
    expect(
      await listPrivateServiceDrafts(
        applicationContext(),
        { draftState: "DRAFT", limit: 20 },
        harness.dependencies
      )
    ).toEqual({ ok: false, code: "INTERNAL_ERROR" })
    expect(harness.claimInputs).toHaveLength(0)

    const replayHarness = createHarness()
    const created = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      replayHarness.dependencies
    )
    if (!created.ok) throw new Error("create fixture failed")
    const stored = replayHarness.heads.get(created.value.serviceId)
    if (!stored) throw new Error("stored create fixture missing")
    replayHarness.heads.set(
      stored.serviceId,
      Object.freeze({
        ...stored,
        ownerUserId: OTHER_OWNER_ID,
        providerProfileId: OTHER_PROVIDER_ID,
      })
    )
    replayHarness.controls.bypassRepositoryScopeChecks = true

    expect(
      await createPrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        emptyCreateInput(),
        KEY_FINGERPRINT,
        replayHarness.dependencies
      )
    ).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(replayHarness.transactionCount).toBe(1)
  })

  it("fails closed before serializing unregistered frozen release evidence", async () => {
    const head = createServiceGigHeadRecord()
    const harness = createHarness([head])
    harness.controls.storedReleaseThrows = true

    expect(
      await readPrivateServiceDraft(
        applicationContext(),
        head.serviceId,
        harness.dependencies
      )
    ).toEqual({ ok: false, code: "FEATURE_UNAVAILABLE" })
    expect(
      await listPrivateServiceDrafts(
        applicationContext(),
        { draftState: "DRAFT", limit: 20 },
        harness.dependencies
      )
    ).toEqual({ ok: false, code: "FEATURE_UNAVAILABLE" })

    const replayHarness = createHarness()
    const created = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      replayHarness.dependencies
    )
    if (!created.ok) throw new Error("create fixture failed")
    replayHarness.controls.storedReleaseThrows = true

    expect(
      await createPrivateServiceDraft(
        applicationContext({ pricingPolicy: null }),
        emptyCreateInput(),
        KEY_FINGERPRINT,
        replayHarness.dependencies
      )
    ).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(replayHarness.transactionCount).toBe(1)
  })

  it("keeps distinct create intents independent when they use different idempotency keys", async () => {
    const harness = createHarness()
    const first = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      KEY_FINGERPRINT,
      harness.dependencies
    )
    const second = await createPrivateServiceDraft(
      applicationContext({ pricingPolicy: null }),
      emptyCreateInput(),
      OTHER_KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(first).toMatchObject({ ok: true, idempotent: false })
    expect(second).toMatchObject({ ok: true, idempotent: false })
    if (!first.ok || !second.ok) throw new Error("create fixture failed")
    expect(second.value.serviceId).not.toBe(first.value.serviceId)
    expect(harness.heads.size).toBe(2)
    expect(harness.committedAudits).toHaveLength(2)
  })
  // ─── Governed content authority ──────────────────────────────────────────

  it("rejects an unpublished governed key before any durable claim or write", async () => {
    const head = createServiceGigHeadRecord({ version: 4 })
    const harness = createHarness([head])

    const result = await updatePrivateServiceDraft(
      applicationContext(),
      head.serviceId,
      {
        expectedVersion: 4,
        patch: { selectedSkillIds: ["not-a-published-skill"] },
      },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.heads.get(head.serviceId)).toEqual(head)
    expect(harness.replaceInputs).toHaveLength(0)
    expect(harness.auditAttempts).toHaveLength(0)
    expect(harness.committedAudits).toHaveLength(0)
    expect(harness.claimInputs).toHaveLength(0)
    expect(harness.idempotencyRecords.size).toBe(0)
    expect(harness.transactionCount).toBe(0)
    expect(harness.trace).not.toContain("commit")
  })

  it("rejects stale governed content left behind by a category change", async () => {
    const head = createServiceGigHeadRecord({ version: 4 })
    const harness = createHarness([head])

    const result = await updatePrivateServiceDraft(
      applicationContext(),
      head.serviceId,
      {
        expectedVersion: 4,
        patch: {
          metadataValues: {
            "not-published-for-this-category": { kind: "text", value: "x" },
          },
        },
      },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.heads.get(head.serviceId)).toEqual(head)
    expect(harness.idempotencyRecords.size).toBe(0)
    expect(harness.auditAttempts).toHaveLength(0)
  })

  it("accepts a realigned category change with only published keys", async () => {
    const head = createServiceGigHeadRecord({ version: 4 })
    const harness = createHarness([head])

    const result = await updatePrivateServiceDraft(
      applicationContext(),
      head.serviceId,
      {
        expectedVersion: 4,
        patch: {
          selectedSkillIds: ["web-development"],
          serviceType: { groupKey: "dev-scope", valueKey: "bug-fix" },
        },
      },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toMatchObject({ ok: true })
  })

  it("resolves governed authority from the draft's frozen releases only", async () => {
    const head = createServiceGigHeadRecord({ version: 4 })
    const harness = createHarness([head])

    await updatePrivateServiceDraft(
      applicationContext(),
      head.serviceId,
      { expectedVersion: 4, patch: { title: "A new service title" } },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(harness.trace).toContain("validation-context")
    expect(harness.resolveValidationContextInputs).toHaveLength(1)
    expect(harness.resolveValidationContextInputs[0].releaseRefs).toEqual(
      head.releaseRefs
    )
  })

  it("fails closed when the frozen release cannot be resolved", async () => {
    const head = createServiceGigHeadRecord({ version: 4 })
    const harness = createHarness([head])
    harness.controls.validationContextThrows = true

    const result = await updatePrivateServiceDraft(
      applicationContext(),
      head.serviceId,
      { expectedVersion: 4, patch: { title: "A new service title" } },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "FEATURE_UNAVAILABLE" })
    expect(harness.heads.get(head.serviceId)).toEqual(head)
    expect(harness.idempotencyRecords.size).toBe(0)
    expect(harness.auditAttempts).toHaveLength(0)
  })

  it("rejects a category that no longer resolves to a published leaf", async () => {
    const head = createServiceGigHeadRecord({ version: 4 })
    const harness = createHarness([head])
    harness.controls.validationContextNull = true

    const result = await updatePrivateServiceDraft(
      applicationContext(),
      head.serviceId,
      { expectedVersion: 4, patch: { title: "A new service title" } },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(result).toEqual({ ok: false, code: "VALIDATION_FAILED" })
    expect(harness.heads.get(head.serviceId)).toEqual(head)
    expect(harness.idempotencyRecords.size).toBe(0)
  })

  it("never echoes rejected governed keys back to the caller", async () => {
    const head = createServiceGigHeadRecord({ version: 4 })
    const harness = createHarness([head])

    const result = await updatePrivateServiceDraft(
      applicationContext(),
      head.serviceId,
      {
        expectedVersion: 4,
        patch: { selectedSkillIds: ["leaked-secret-skill-key"] },
      },
      KEY_FINGERPRINT,
      harness.dependencies
    )

    expect(JSON.stringify(result)).not.toContain("leaked-secret-skill-key")
    expect(Object.keys(result)).toEqual(["ok", "code"])
  })
})
