import { randomBytes, randomUUID } from "node:crypto"

import {
  MongoClient,
  MongoServerError,
  type CreateIndexesOptions,
  type Db,
  type IndexSpecification,
} from "mongodb"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { readDisposableMongoTarget } from "@/tests/integration/disposable-mongo-target"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { parseInternalUserId } from "@/lib/db/object-id"
import { ClientBriefRepository } from "@/lib/db/repositories/client-brief.repository"
import { ClientBriefSubmissionRepository } from "@/lib/db/repositories/client-brief-submission.repository"
import {
  mapServiceGigHeadToDocument,
  type ServiceGigHeadDocument,
} from "@/lib/db/repositories/service-gig-document"
import {
  buildServiceGigPublicQueryPlan,
  ServiceGigRepository,
  type ServiceGigPublicQuery,
  type ServiceGigPublicQueryPlan,
} from "@/lib/db/repositories/service-gig.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
  ServiceModerationCaseRepository,
  type ServiceGigAuditEventRecord,
  type ServiceIdempotencyClaimIdentity,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import {
  BRIEF_ID,
  BUYER_ID,
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  SERVICE_ID,
  SUBMISSION_ID,
  TEST_RETENTION,
  createClientBriefRecord,
  createClientBriefSubmissionRecord,
  createServiceGigHeadRecord,
  createServicePublicationRecord,
} from "@/tests/unit/db/service-gig-test-fixtures"

const { uri, databaseName: dbName } = readDisposableMongoTarget()

const client = new MongoClient(uri, {
  serverSelectionTimeoutMS: 15_000,
  connectTimeoutMS: 15_000,
})
const database = client.db(dbName)
const serviceRepository = new ServiceGigRepository({
  db: database,
  now: () => FIXED_TIME,
})
const publicationRepository = new ServicePublicationRepository({ db: database })
const moderationRepository = new ServiceModerationCaseRepository({
  db: database,
  now: () => FIXED_TIME,
})
const briefRepository = new ClientBriefRepository({
  db: database,
  now: () => FIXED_TIME,
})
const submissionRepository = new ClientBriefSubmissionRepository({
  db: database,
})
const auditRepository = new ServiceGigAuditRepository({ db: database })
const idempotencyRepository = new ServiceGigIdempotencyRepository({
  db: database,
  now: () => FIXED_TIME,
})

const baseContext: RepositoryContext = Object.freeze({
  requestId: "integration-request",
  correlationId: "integration-correlation",
  actorUserId: OWNER_ID,
  securityVersion: 1,
})

type StringIdMongoDocument = { _id: string; [key: string]: unknown }

function randomDigest(): string {
  return randomBytes(32).toString("hex")
}

type ExplainRecord = Record<string, unknown>

function explainRecord(value: unknown, label: string): ExplainRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${label} is unavailable`)
  }
  return value as ExplainRecord
}

function collectWinningPlanStages(value: unknown): readonly ExplainRecord[] {
  const stages: ExplainRecord[] = []
  const visited = new WeakSet<object>()
  const visit = (candidate: unknown): void => {
    if (typeof candidate !== "object" || candidate === null) return
    if (visited.has(candidate)) return
    visited.add(candidate)
    if (Array.isArray(candidate)) {
      candidate.forEach(visit)
      return
    }
    const record = candidate as ExplainRecord
    if (typeof record.stage === "string") stages.push(record)
    Object.values(record).forEach(visit)
  }
  visit(value)
  return stages
}

function pointIndexBound(value: string): readonly string[] {
  return [`[${JSON.stringify(value)}, ${JSON.stringify(value)}]`]
}

function expectedEqualityBounds(
  plan: ServiceGigPublicQueryPlan
): Readonly<Record<string, string>> {
  if (plan.hint === "ix_services_public_currency_price") {
    return {}
  }
  const expected: Record<string, string> = {
    visibilityState: "ACTIVE",
    adminSuppressionState: "NONE",
  }
  if (plan.hint === "ix_services_public_category_published") {
    expected.activeCategoryKey = plan.filter.activeCategoryKey as string
  } else if (plan.hint === "ix_services_public_skill_published") {
    expected.activeSkillIds = plan.filter.activeSkillIds as string
  } else if (plan.hint === "ix_services_public_provider_published") {
    expected.providerProfileId = plan.filter.providerProfileId as string
  }
  return expected
}

function assertIndexedPublicQueryPlan(
  explanation: unknown,
  plan: ServiceGigPublicQueryPlan,
  maximumSeedCandidates: number
): void {
  const root = explainRecord(explanation, "explain")
  const queryPlanner = explainRecord(root.queryPlanner, "queryPlanner")
  const winningPlan = explainRecord(
    queryPlanner.winningPlan,
    "queryPlanner.winningPlan"
  )
  const stages = collectWinningPlanStages(winningPlan)
  expect(stages.some((stage) => stage.stage === "COLLSCAN")).toBe(false)

  const indexScans = stages.filter((stage) => stage.stage === "IXSCAN")
  expect(indexScans.length).toBeGreaterThan(0)
  for (const scan of indexScans) {
    expect(scan.indexName).toBe(plan.hint)
    const bounds = explainRecord(scan.indexBounds, "IXSCAN.indexBounds")
    if (plan.hint === "ix_services_public_currency_price") {
      expect(Object.keys(bounds)).toEqual([
        "visibilityState",
        "adminSuppressionState",
        "activeCurrencyCode",
        "activeStartingPriceMinor",
        "_id",
      ])
    }
    for (const [field, value] of Object.entries(expectedEqualityBounds(plan))) {
      expect(
        bounds[field],
        `${plan.hint} ${field} equality bound for ${JSON.stringify(plan.filter)}`
      ).toEqual(pointIndexBound(value))
    }
  }

  const sorts = stages.filter((stage) => stage.stage === "SORT")
  if (sorts.length > 0) {
    expect(plan.hint).toBe("ix_services_public_currency_price")
    for (const sort of sorts) {
      expect(sort.limitAmount).toBe(plan.limit)
      expect(sort.type).toBe("simple")
    }
  } else {
    expect(sorts).toEqual([])
  }

  const executionStats = explainRecord(
    root.executionStats,
    "executionStats"
  )
  expect(executionStats.nReturned).toEqual(expect.any(Number))
  expect(executionStats.nReturned as number).toBeGreaterThan(0)
  expect(executionStats.nReturned as number).toBeLessThanOrEqual(plan.limit)
  expect(executionStats.totalDocsExamined).toEqual(expect.any(Number))
  expect(executionStats.totalKeysExamined).toEqual(expect.any(Number))
  expect(executionStats.totalDocsExamined as number).toBeLessThanOrEqual(
    maximumSeedCandidates
  )
  expect(executionStats.totalKeysExamined as number).toBeLessThanOrEqual(
    maximumSeedCandidates + 1
  )
  expect(executionStats.totalKeysExamined as number).toBeGreaterThanOrEqual(
    executionStats.nReturned as number
  )
}

const contractCollections = new Set([
  "services",
  "service_publications",
  "client_briefs",
  "client_brief_submissions",
  "moderation_cases",
  "unsafe_command_idempotency",
  "audit_events",
])

async function createContractIndexes(db: Db): Promise<void> {
  for (const entry of INDEX_MANIFEST.filter(
    (candidate) =>
      contractCollections.has(candidate.collection) &&
      !candidate.reservedInactive
  )) {
    const options: CreateIndexesOptions = { name: entry.name }
    if (entry.unique !== undefined) options.unique = entry.unique
    if (entry.partialFilterExpression !== undefined) {
      options.partialFilterExpression = entry.partialFilterExpression
    }
    await db
      .collection(entry.collection)
      .createIndex(entry.keys as IndexSpecification, options)
  }
}

function createHeadInput(record = createServiceGigHeadRecord()) {
  const {
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    version: _version,
    ...input
  } = record
  void _createdAt
  void _updatedAt
  void _version
  return input
}

function createBriefInput(record = createClientBriefRecord()) {
  const {
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    version: _version,
    ...input
  } = record
  void _createdAt
  void _updatedAt
  void _version
  return input
}

function readiness(sourceDraftVersion: number) {
  return {
    sourceDraftVersion,
    contentHash: `sha256:${"1".repeat(64)}` as const,
    dependencyHash: `sha256:${"2".repeat(64)}` as const,
    issues: [],
    checkedAt: FIXED_TIME,
  }
}

function createDraftCreatedAuditEvent(
  eventId: string,
  targetId = SERVICE_ID
): ServiceGigAuditEventRecord {
  return Object.freeze({
    eventId,
    targetType: "service_gig",
    targetId,
    publicationId: null,
    publicationRevision: null,
    actorType: "user",
    actorId: OWNER_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    actionCode: "service_gig.draft.created",
    fromStateCode: null,
    toStateCode: "DRAFT",
    reasonCode: null,
    requestId: "integration-request",
    correlationId: "integration-correlation",
    idempotencyKeyFingerprintRef: null,
    policyVersions: { retention: "retention-test-v1" },
    metadata: { draftState: "DRAFT", readinessState: "INCOMPLETE" },
    occurredAt: FIXED_TIME,
    createdAt: FIXED_TIME,
    retention: TEST_RETENTION,
  })
}

function createPublicationRequestedAuditEvent(
  input: Readonly<{
    eventId: string
    serviceId: string
    publicationId: string
    keyFingerprint: string
  }>
): ServiceGigAuditEventRecord {
  return Object.freeze({
    eventId: input.eventId,
    targetType: "service_gig",
    targetId: input.serviceId,
    publicationId: input.publicationId,
    publicationRevision: 1,
    actorType: "user",
    actorId: OWNER_ID,
    ownerUserId: OWNER_ID,
    providerProfileId: PROVIDER_ID,
    actionCode: "service_gig.publication.requested",
    fromStateCode: "DRAFT",
    toStateCode: "SUBMITTED",
    reasonCode: null,
    requestId: "integration-request",
    correlationId: "integration-correlation",
    idempotencyKeyFingerprintRef: input.keyFingerprint,
    policyVersions: {
      retention: TEST_RETENTION.retentionPolicyVersion,
      publication: "publication-test-v1",
    },
    metadata: {
      sourceVersion: 1,
      publicationPolicyVersion: "publication-test-v1",
    },
    occurredAt: FIXED_TIME,
    createdAt: FIXED_TIME,
    retention: TEST_RETENTION,
  })
}

beforeAll(async () => {
  await client.connect()
  const hello = await database.admin().command({ hello: 1 })
  if (hello.setName !== "rs0" || hello.isWritablePrimary !== true) {
    throw new Error("Disposable Mongo replica-set primary is unavailable")
  }
  await database.dropDatabase()
  await createContractIndexes(database)
}, 30_000)

afterAll(async () => {
  try {
    await database.dropDatabase()
  } finally {
    await client.close()
  }
})

describe("Service Gig Mongo persistence foundation", () => {
  it("rejects command-echo and rejected-plan false positives", () => {
    const plan = buildServiceGigPublicQueryPlan({ mode: "newest", limit: 1 })
    const executionStats = {
      nReturned: 1,
      totalDocsExamined: 1,
      totalKeysExamined: 1,
    }
    const falseProofs = [
      {
        queryPlanner: {
          winningPlan: { stage: "COLLSCAN" },
          rejectedPlans: [
            {
              stage: "IXSCAN",
              indexName: plan.hint,
              indexBounds: {},
            },
          ],
        },
        executionStats,
        command: { hint: plan.hint },
      },
      {
        queryPlanner: {
          winningPlan: {
            stage: "IXSCAN",
            indexName: "ix_services_public_category_published",
            indexBounds: {
              visibilityState: pointIndexBound("ACTIVE"),
              adminSuppressionState: pointIndexBound("NONE"),
            },
          },
        },
        executionStats,
      },
      {
        queryPlanner: {
          winningPlan: {
            stage: "SORT",
            type: "simple",
            inputStage: {
              stage: "IXSCAN",
              indexName: plan.hint,
              indexBounds: {},
            },
          },
        },
        executionStats,
      },
      {
        queryPlanner: {
          winningPlan: {
            stage: "IXSCAN",
            indexName: plan.hint,
            indexBounds: {},
          },
        },
      },
    ]

    for (const falseProof of falseProofs) {
      expect(() => assertIndexedPublicQueryPlan(falseProof, plan, 1)).toThrow()
    }
  })

  it("creates exact indexes and proves all public plans and cursor tuples", async () => {
    const listed = await database.collection("services").listIndexes().toArray()
    const names = new Set(listed.map((index) => index.name))
    for (const entry of INDEX_MANIFEST.filter(
      (candidate) => candidate.collection === "services"
    )) {
      expect(names.has(entry.name)).toBe(true)
    }

    const publishedCursor = {
      activePublishedAt: FIXED_TIME,
      serviceId: "10000000-0000-4000-8000-000000000002",
    }
    const priceCursor = {
      activeStartingPriceMinor: BigInt(1_000),
      serviceId: publishedCursor.serviceId,
    }
    const cursorServiceIds = [
      "10000000-0000-4000-8000-000000000001",
      "10000000-0000-4000-8000-000000000002",
      "10000000-0000-4000-8000-000000000003",
      "10000000-0000-4000-8000-000000000004",
      "10000000-0000-4000-8000-000000000005",
      "10000000-0000-4000-8000-000000000006",
      "10000000-0000-4000-8000-000000000007",
      "10000000-0000-4000-8000-000000000008",
      "10000000-0000-4000-8000-000000000009",
      "10000000-0000-4000-8000-00000000000a",
      "10000000-0000-4000-8000-00000000000b",
      "10000000-0000-4000-8000-00000000000c",
    ] as const
    await database.collection<ServiceGigHeadDocument>("services").insertMany(
      cursorServiceIds.map((serviceId, index) =>
        mapServiceGigHeadToDocument(
          createServiceGigHeadRecord({
            serviceId,
            createIdempotencyKeyDigest: (index + 1).toString(16).padStart(64, "0"),
            draftState: "SUBMITTED",
            readinessState: "READY",
            readiness: readiness(1),
            moderationState: "APPROVED",
            visibilityState: "ACTIVE",
            activePublicationId: `20000000-0000-4000-8000-${(index + 1).toString(16).padStart(12, "0")}`,
            activeCategoryKey: "programming-tech.website-development",
            activeSkillIds: ["web-development"],
            activeCurrencyCode: "SAR",
            activeStartingPriceMinor: BigInt((index + 1) * 500),
            activePublishedAt: FIXED_TIME,
            lastPublicationRevision: 1,
          })
        )
      )
    )
    const plans = [
      buildServiceGigPublicQueryPlan({ mode: "newest", limit: 10 }),
      buildServiceGigPublicQueryPlan({
        mode: "newest",
        cursor: publishedCursor,
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "category-newest",
        categoryKey: "programming-tech.website-development",
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "category-newest",
        categoryKey: "programming-tech.website-development",
        cursor: publishedCursor,
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "skill-newest",
        skillId: "web-development",
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "skill-newest",
        skillId: "web-development",
        cursor: publishedCursor,
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "provider-newest",
        providerProfileId: PROVIDER_ID,
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "provider-newest",
        providerProfileId: PROVIDER_ID,
        cursor: publishedCursor,
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "price",
        currencyCode: "SAR",
        direction: "asc",
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "price",
        currencyCode: "SAR",
        direction: "asc",
        minimumMinor: BigInt(1),
        maximumMinor: BigInt(10_000),
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "price",
        currencyCode: "SAR",
        direction: "asc",
        cursor: priceCursor,
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "price",
        currencyCode: "SAR",
        direction: "desc",
        limit: 10,
      }),
      buildServiceGigPublicQueryPlan({
        mode: "price",
        currencyCode: "SAR",
        direction: "desc",
        cursor: priceCursor,
        limit: 10,
      }),
    ]
    for (const plan of plans) {
      const explanation = await database
        .collection<ServiceGigHeadDocument>("services")
        .find(plan.filter)
        .sort(plan.sort)
        .hint(plan.hint)
        .limit(plan.limit)
        .explain("executionStats")
      assertIndexedPublicQueryPlan(explanation, plan, cursorServiceIds.length)
    }

    const publicQueries = [
      { mode: "newest", limit: 2 },
      {
        mode: "category-newest",
        categoryKey: "programming-tech.website-development",
        limit: 2,
      },
      { mode: "skill-newest", skillId: "web-development", limit: 2 },
      {
        mode: "provider-newest",
        providerProfileId: PROVIDER_ID,
        limit: 2,
      },
      {
        mode: "price",
        currencyCode: "SAR",
        direction: "asc",
        minimumMinor: BigInt(1),
        maximumMinor: BigInt(10_000),
        limit: 2,
      },
      {
        mode: "price",
        currencyCode: "SAR",
        direction: "desc",
        limit: 2,
      },
    ] satisfies readonly ServiceGigPublicQuery[]

    for (const query of publicQueries) {
      const expectedOrder =
        query.mode === "price" && query.direction === "desc"
          ? [...cursorServiceIds].reverse()
          : [...cursorServiceIds]
      const firstPage = await serviceRepository.listPublicCandidates(
        baseContext,
        query
      )
      expect(firstPage.ok).toBe(true)
      if (!firstPage.ok) throw new Error("Public candidate page failed")
      expect(firstPage.value.map((item) => item.serviceId)).toEqual(
        expectedOrder.slice(0, 2)
      )
      const last = firstPage.value[1]!
      const cursor =
        query.mode === "price"
          ? {
              activeStartingPriceMinor: last.activeStartingPriceMinor,
              serviceId: last.serviceId,
            }
          : {
              activePublishedAt: last.activePublishedAt,
              serviceId: last.serviceId,
            }
      const secondPage = await serviceRepository.listPublicCandidates(
        baseContext,
        { ...query, cursor, limit: 2 } as ServiceGigPublicQuery
      )
      expect(secondPage.ok).toBe(true)
      if (!secondPage.ok) throw new Error("Public candidate cursor page failed")
      expect(secondPage.value.map((item) => item.serviceId)).toEqual(
        expectedOrder.slice(2, 4)
      )
    }
  })

  it("allows only one same-version Service writer and hides foreign targets", async () => {
    const inserted = await runServiceGigTransaction(
      client,
      baseContext,
      (context) => serviceRepository.insertDraft(context, createHeadInput())
    )
    expect(inserted).toMatchObject({
      ok: true,
      value: { serviceId: SERVICE_ID, version: 1 },
    })

    const foreignOwner = parseInternalUserId(randomUUID())
    const foreignMutation = await runServiceGigTransaction(
      client,
      { ...baseContext, actorUserId: foreignOwner },
      (context) =>
        serviceRepository.recordReadinessCas(context, {
          scope: {
            ownerUserId: foreignOwner,
            providerProfileId: PROVIDER_ID,
          },
          serviceId: SERVICE_ID,
          expectedVersion: 1,
          allowedDraftStates: ["DRAFT"],
          readinessState: "READY",
          readiness: readiness(1),
        })
    )
    expect(foreignMutation).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "NOT_FOUND" },
    })

    const wrongStateMutation = await runServiceGigTransaction(
      client,
      baseContext,
      (context) =>
        serviceRepository.recordReadinessCas(context, {
          scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
          serviceId: SERVICE_ID,
          expectedVersion: 1,
          allowedDraftStates: ["REJECTED"],
          readinessState: "READY",
          readiness: readiness(1),
        })
    )
    expect(wrongStateMutation).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "STATE_CONFLICT" },
    })

    const attempts = await Promise.all(
      ["a", "b"].map(() =>
        runServiceGigTransaction(client, baseContext, (context) =>
          serviceRepository.recordReadinessCas(context, {
            scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
            serviceId: SERVICE_ID,
            expectedVersion: 1,
            allowedDraftStates: ["DRAFT"],
            readinessState: "READY",
            readiness: readiness(1),
          })
        )
      )
    )
    expect(
      attempts.filter(
        (attempt) =>
          attempt.ok &&
          attempt.value.serviceId === SERVICE_ID &&
          attempt.value.version === 2
      )
    ).toHaveLength(1)
    expect(
      attempts.filter(
        (attempt) =>
          !attempt.ok &&
          attempt.code === "BUSINESS_OPERATION_REJECTED" &&
          attempt.failure?.code === "VERSION_CONFLICT"
      )
    ).toHaveLength(1)

    const foreign = await serviceRepository.findOwnedHead(
      { ...baseContext, actorUserId: foreignOwner },
      { ownerUserId: foreignOwner, providerProfileId: PROVIDER_ID },
      SERVICE_ID
    )
    expect(foreign).toEqual({ ok: true, value: null })
  })

  it("aborts publication coordination without dangling pointers, then commits atomically", async () => {
    const publication = createServicePublicationRecord()
    const moderationCaseId = randomUUID()
    const injected = await runServiceGigTransaction(
      client,
      baseContext,
      async (context) => {
        const publicationResult = await publicationRepository.insertPublication(
          context,
          publication
        )
        if (!publicationResult.ok) return publicationResult
        const pointerResult = await serviceRepository.setPendingPublicationCas(
          context,
          {
            scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
            serviceId: SERVICE_ID,
            expectedVersion: 2,
            publicationId: PUBLICATION_ID,
            moderationCaseId,
            revision: 1,
            submittedAt: FIXED_TIME,
          }
        )
        if (!pointerResult.ok) return pointerResult
        await moderationRepository.insertOpenCase(context, {
          caseId: moderationCaseId,
          publicationId: PUBLICATION_ID,
          serviceId: SERVICE_ID,
          priority: 1,
          retention: TEST_RETENTION,
        })
        throw new Error("injected transaction abort")
      }
    )
    expect(injected).toMatchObject({
      ok: false,
      code: "TRANSACTION_FAILED",
      mayHaveCommitted: false,
    })
    expect(
      await database
        .collection<{ _id: string }>("service_publications")
        .findOne({ _id: PUBLICATION_ID })
    ).toBeNull()
    expect(
      await database
        .collection<{ _id: string }>("moderation_cases")
        .findOne({ _id: moderationCaseId })
    ).toBeNull()
    expect(
      await database
        .collection<ServiceGigHeadDocument>("services")
        .findOne({ _id: SERVICE_ID })
    ).toMatchObject({
      version: 2,
      pendingPublicationId: null,
    })

    const committed = await runServiceGigTransaction(
      client,
      baseContext,
      async (context) => {
        const publicationResult = await publicationRepository.insertPublication(
          context,
          publication
        )
        if (!publicationResult.ok) return publicationResult
        const pointerResult = await serviceRepository.setPendingPublicationCas(
          context,
          {
            scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
            serviceId: SERVICE_ID,
            expectedVersion: 2,
            publicationId: PUBLICATION_ID,
            moderationCaseId,
            revision: 1,
            submittedAt: FIXED_TIME,
          }
        )
        if (!pointerResult.ok) return pointerResult
        const caseResult = await moderationRepository.insertOpenCase(context, {
          caseId: moderationCaseId,
          publicationId: PUBLICATION_ID,
          serviceId: SERVICE_ID,
          priority: 1,
          retention: TEST_RETENTION,
        })
        return caseResult.ok ? pointerResult : caseResult
      }
    )
    expect(committed).toMatchObject({
      ok: true,
      value: { serviceId: SERVICE_ID, pendingPublicationId: PUBLICATION_ID },
    })
    expect(
      await database
        .collection<ServiceGigHeadDocument>("services")
        .findOne({ _id: SERVICE_ID })
    ).toMatchObject({
      version: 3,
      pendingPublicationId: PUBLICATION_ID,
    })
    expect(
      await database
        .collection<{ _id: string }>("service_publications")
        .findOne({ _id: PUBLICATION_ID })
    ).not.toBeNull()

    const duplicateRevision = await runServiceGigTransaction(
      client,
      baseContext,
      (context) =>
        publicationRepository.insertPublication(
          context,
          createServicePublicationRecord({
            publicationId: randomUUID(),
            sourceDraftVersion: 2,
          })
        )
    )
    expect(duplicateRevision).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { ok: false, code: "STATE_CONFLICT" },
    })

    const duplicateSourceVersion = await runServiceGigTransaction(
      client,
      baseContext,
      (context) =>
        publicationRepository.insertPublication(
          context,
          createServicePublicationRecord({
            publicationId: randomUUID(),
            revision: 2,
          })
        )
    )
    expect(duplicateSourceVersion).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { ok: false, code: "STATE_CONFLICT" },
    })

    const dispositionAttempts = await Promise.all(
      ["a", "b"].map(() =>
        runServiceGigTransaction(client, baseContext, (context) =>
          publicationRepository.transitionDispositionCas(context, {
            serviceId: SERVICE_ID,
            publicationId: PUBLICATION_ID,
            ownerUserId: OWNER_ID,
            providerProfileId: PROVIDER_ID,
            from: "PENDING_MODERATION",
            expectedDispositionVersion: 1,
            to: "REJECTED",
            reasonCode: "policy_violation",
            transitionAt: FIXED_TIME,
          })
        )
      )
    )
    expect(
      dispositionAttempts.filter(
        (attempt) =>
          attempt.ok &&
          attempt.value.disposition.dispositionState === "REJECTED" &&
          attempt.value.disposition.dispositionVersion === 2
      )
    ).toHaveLength(1)
    expect(
      dispositionAttempts.filter(
        (attempt) =>
          !attempt.ok &&
          attempt.code === "BUSINESS_OPERATION_REJECTED" &&
          attempt.failure?.code === "VERSION_CONFLICT"
      )
    ).toHaveLength(1)
  })

  it("enforces active/pending pointer uniqueness and Client Brief races", async () => {
    const pointer = randomUUID()
    const headA = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord({
        serviceId: randomUUID(),
        createIdempotencyKeyDigest: randomDigest(),
        draftState: "SUBMITTED",
        readinessState: "READY",
        readiness: readiness(1),
        pendingPublicationId: pointer,
        pendingModerationCaseId: randomUUID(),
        lastPublicationRevision: 1,
        moderationSubmittedAt: FIXED_TIME,
        moderationState: "PENDING",
      })
    )
    const headB = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord({
        serviceId: randomUUID(),
        createIdempotencyKeyDigest: randomDigest(),
        draftState: "SUBMITTED",
        readinessState: "READY",
        readiness: readiness(1),
        pendingPublicationId: pointer,
        pendingModerationCaseId: randomUUID(),
        lastPublicationRevision: 1,
        moderationSubmittedAt: FIXED_TIME,
        moderationState: "PENDING",
      })
    )
    await database
      .collection<ServiceGigHeadDocument>("services")
      .insertOne(headA)
    await expect(
      database.collection<ServiceGigHeadDocument>("services").insertOne(headB)
    ).rejects.toMatchObject({
      code: 11000,
    } satisfies Partial<MongoServerError>)

    const activePointer = randomUUID()
    const activeA = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord({
        serviceId: randomUUID(),
        createIdempotencyKeyDigest: randomDigest(),
        draftState: "SUBMITTED",
        readinessState: "READY",
        readiness: readiness(1),
        moderationState: "APPROVED",
        visibilityState: "ACTIVE",
        activePublicationId: activePointer,
        activeCategoryKey: "programming-tech.website-development",
        activeSkillIds: ["web-development"],
        activeCurrencyCode: "SAR",
        activeStartingPriceMinor: BigInt(100),
        activePublishedAt: FIXED_TIME,
        lastPublicationRevision: 1,
      })
    )
    const activeB = mapServiceGigHeadToDocument({
      ...createServiceGigHeadRecord({
        serviceId: randomUUID(),
        createIdempotencyKeyDigest: randomDigest(),
        draftState: "SUBMITTED",
        readinessState: "READY",
        readiness: readiness(1),
        moderationState: "APPROVED",
      }),
      visibilityState: "ACTIVE",
      activePublicationId: activePointer,
      activeCategoryKey: "programming-tech.website-development",
      activeSkillIds: ["web-development"],
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: BigInt(100),
      activePublishedAt: FIXED_TIME,
      lastPublicationRevision: 1,
    })
    await database
      .collection<ServiceGigHeadDocument>("services")
      .insertOne(activeA)
    await expect(
      database.collection<ServiceGigHeadDocument>("services").insertOne(activeB)
    ).rejects.toMatchObject({
      code: 11000,
    } satisfies Partial<MongoServerError>)

    const brief = createClientBriefRecord()
    const insertedBrief = await runServiceGigTransaction(
      client,
      { ...baseContext, actorUserId: BUYER_ID },
      (context) => briefRepository.insertBrief(context, createBriefInput(brief))
    )
    expect(insertedBrief).toMatchObject({
      ok: true,
      value: { briefId: BRIEF_ID, version: 1 },
    })

    const raceBriefId = randomUUID()
    const raceBrief = createClientBriefRecord({
      briefId: raceBriefId,
      createIdempotencyKeyDigest: randomDigest(),
    })
    expect(
      await runServiceGigTransaction(
        client,
        { ...baseContext, actorUserId: BUYER_ID },
        (context) =>
          briefRepository.insertBrief(context, createBriefInput(raceBrief))
      )
    ).toMatchObject({ ok: true, value: { version: 1 } })
    const answerRace = await Promise.all(
      ["First contender", "Second contender"].map((value) =>
        runServiceGigTransaction(
          client,
          { ...baseContext, actorUserId: BUYER_ID },
          (context) =>
            briefRepository.replaceAnswersCas(context, {
              buyerUserId: BUYER_ID,
              briefId: raceBriefId,
              expectedVersion: 1,
              answers: [
                {
                  definitionKey: "project-goals",
                  value: { kind: "text", value },
                },
              ],
            })
        )
      )
    )
    expect(
      answerRace.filter((attempt) => attempt.ok && attempt.value.version === 2)
    ).toHaveLength(1)
    expect(
      answerRace.filter(
        (attempt) =>
          !attempt.ok &&
          attempt.code === "BUSINESS_OPERATION_REJECTED" &&
          attempt.failure?.code === "VERSION_CONFLICT"
      )
    ).toHaveLength(1)

    const submission = createClientBriefSubmissionRecord()
    const submissionAttempts = await Promise.all(
      ["a", "b"].map(() =>
        runServiceGigTransaction(
          client,
          { ...baseContext, actorUserId: BUYER_ID },
          async (context) => {
            const immutable = await submissionRepository.insertSubmission(
              context,
              submission
            )
            if (!immutable.ok) return immutable
            return briefRepository.recordSubmissionCas(context, {
              buyerUserId: BUYER_ID,
              briefId: BRIEF_ID,
              expectedVersion: 1,
              submissionId: SUBMISSION_ID,
              revision: 1,
            })
          }
        )
      )
    )
    expect(
      submissionAttempts.filter(
        (attempt) =>
          attempt.ok &&
          attempt.value.briefId === BRIEF_ID &&
          attempt.value.state === "SUBMITTED"
      )
    ).toHaveLength(1)
    expect(
      submissionAttempts.filter(
        (attempt) =>
          !attempt.ok &&
          attempt.code === "BUSINESS_OPERATION_REJECTED" &&
          attempt.failure?.code === "STATE_CONFLICT"
      )
    ).toHaveLength(1)

    const duplicateRevision = await runServiceGigTransaction(
      client,
      { ...baseContext, actorUserId: BUYER_ID },
      (context) =>
        submissionRepository.insertSubmission(
          context,
          createClientBriefSubmissionRecord({
            submissionId: randomUUID(),
            sourceHeadVersion: 2,
          })
        )
    )
    expect(duplicateRevision).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "STATE_CONFLICT" },
    })

    const duplicateSourceVersion = await runServiceGigTransaction(
      client,
      { ...baseContext, actorUserId: BUYER_ID },
      (context) =>
        submissionRepository.insertSubmission(
          context,
          createClientBriefSubmissionRecord({
            submissionId: randomUUID(),
            revision: 2,
          })
        )
    )
    expect(duplicateSourceVersion).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "STATE_CONFLICT" },
    })
    expect(
      await database.collection("client_brief_submissions").countDocuments()
    ).toBe(1)
  })

  it("aborts every coordinated write together and commits the full pipeline", async () => {
    async function prepareReadyDraft(serviceId: string): Promise<void> {
      const inserted = await runServiceGigTransaction(
        client,
        baseContext,
        (context) =>
          serviceRepository.insertDraft(
            context,
            createHeadInput(
              createServiceGigHeadRecord({
                serviceId,
                createIdempotencyKeyDigest: randomDigest(),
              })
            )
          )
      )
      expect(inserted).toMatchObject({ ok: true, value: { version: 1 } })
      const ready = await runServiceGigTransaction(
        client,
        baseContext,
        (context) =>
          serviceRepository.recordReadinessCas(context, {
            scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
            serviceId,
            expectedVersion: 1,
            allowedDraftStates: ["DRAFT"],
            readinessState: "READY",
            readiness: readiness(1),
          })
      )
      expect(ready).toMatchObject({ ok: true, value: { version: 2 } })
    }

    async function executePipeline(
      input: Readonly<{
        serviceId: string
        publicationId: string
        moderationCaseId: string
        auditEventId: string
        claim: ServiceIdempotencyClaimIdentity
      }>,
      injectAfterWrite?: number
    ) {
      const commandContext = {
        ...baseContext,
        idempotencyKeyDigest: input.claim.keyFingerprint,
      }
      const publication = createServicePublicationRecord({
        serviceId: input.serviceId,
        publicationId: input.publicationId,
      })
      const auditEvent = createPublicationRequestedAuditEvent({
        eventId: input.auditEventId,
        serviceId: input.serviceId,
        publicationId: input.publicationId,
        keyFingerprint: input.claim.keyFingerprint,
      })
      return runServiceGigTransaction(
        client,
        commandContext,
        async (context) => {
          const publicationResult =
            await publicationRepository.insertPublication(context, publication)
          if (!publicationResult.ok) return publicationResult
          if (injectAfterWrite === 1) throw new Error("after publication")

          const pointerResult =
            await serviceRepository.setPendingPublicationCas(context, {
              scope: {
                ownerUserId: OWNER_ID,
                providerProfileId: PROVIDER_ID,
              },
              serviceId: input.serviceId,
              expectedVersion: 2,
              publicationId: input.publicationId,
              moderationCaseId: input.moderationCaseId,
              revision: 1,
              submittedAt: FIXED_TIME,
            })
          if (!pointerResult.ok) return pointerResult
          if (injectAfterWrite === 2) throw new Error("after pointer")

          const caseResult = await moderationRepository.insertOpenCase(
            context,
            {
              caseId: input.moderationCaseId,
              publicationId: input.publicationId,
              serviceId: input.serviceId,
              priority: 1,
              retention: TEST_RETENTION,
            }
          )
          if (!caseResult.ok) return caseResult
          if (injectAfterWrite === 3) throw new Error("after moderation case")

          const auditResult = await auditRepository.append(context, auditEvent)
          if (!auditResult.ok) return auditResult
          if (injectAfterWrite === 4) throw new Error("after audit")

          const completion = await idempotencyRepository.completeInTransaction(
            context,
            {
              claim: input.claim,
              expectedVersion: 1,
              safeResponseRef: {
                resourceType: "service_gig",
                resourceId: input.serviceId,
                resourceVersion: 3,
                statusCode: 202,
              },
              terminalRetention: {
                retentionPolicyVersion: input.claim.retentionPolicyVersion,
                purgeAfter: null,
              },
            }
          )
          if (!completion.ok) return completion
          if (injectAfterWrite === 5) throw new Error("after completion")
          return completion
        }
      )
    }

    async function createPipelineInput() {
      const serviceId = randomUUID()
      const claim: ServiceIdempotencyClaimIdentity = Object.freeze({
        recordId: randomUUID(),
        actorUserId: OWNER_ID,
        operation: "service_gig.publication.request",
        targetScopeDigest: randomDigest(),
        keyFingerprint: randomDigest(),
        requestDigest: randomDigest(),
        reservedResourceId: serviceId,
        retentionPolicyVersion: TEST_RETENTION.retentionPolicyVersion,
      })
      await prepareReadyDraft(serviceId)
      expect(
        await idempotencyRepository.claim(baseContext, claim)
      ).toMatchObject({
        ok: true,
        value: { claimed: true, record: { version: 1 } },
      })
      return {
        serviceId,
        publicationId: randomUUID(),
        moderationCaseId: randomUUID(),
        auditEventId: randomUUID(),
        claim,
      }
    }

    for (const injectAfterWrite of [1, 2, 3, 4, 5]) {
      const input = await createPipelineInput()
      expect(await executePipeline(input, injectAfterWrite)).toMatchObject({
        ok: false,
        code: "TRANSACTION_FAILED",
        mayHaveCommitted: false,
      })
      expect(
        await database
          .collection<StringIdMongoDocument>("service_publications")
          .findOne({ _id: input.publicationId })
      ).toBeNull()
      expect(
        await database
          .collection<StringIdMongoDocument>("moderation_cases")
          .findOne({ _id: input.moderationCaseId })
      ).toBeNull()
      expect(
        await database
          .collection<StringIdMongoDocument>("audit_events")
          .findOne({ _id: input.auditEventId })
      ).toBeNull()
      expect(
        await database
          .collection<ServiceGigHeadDocument>("services")
          .findOne({ _id: input.serviceId })
      ).toMatchObject({
        version: 2,
        pendingPublicationId: null,
      })
      expect(
        await database
          .collection<StringIdMongoDocument>("unsafe_command_idempotency")
          .findOne({ _id: input.claim.recordId })
      ).toMatchObject({ state: "IN_PROGRESS", version: 1 })
    }

    const successInput = await createPipelineInput()
    expect(await executePipeline(successInput)).toMatchObject({
      ok: true,
      value: { state: "COMPLETED", version: 2 },
    })
    expect(
      await database
        .collection<StringIdMongoDocument>("service_publications")
        .findOne({ _id: successInput.publicationId })
    ).not.toBeNull()
    expect(
      await database
        .collection<StringIdMongoDocument>("moderation_cases")
        .findOne({ _id: successInput.moderationCaseId })
    ).toMatchObject({ state: "open", version: 1 })
    expect(
      await database
        .collection<StringIdMongoDocument>("audit_events")
        .findOne({ _id: successInput.auditEventId })
    ).not.toBeNull()
    expect(
      await database
        .collection<ServiceGigHeadDocument>("services")
        .findOne({ _id: successInput.serviceId })
    ).toMatchObject({
      version: 3,
      pendingPublicationId: successInput.publicationId,
    })
    expect(
      await database
        .collection<StringIdMongoDocument>("unsafe_command_idempotency")
        .findOne({ _id: successInput.claim.recordId })
    ).toMatchObject({ state: "COMPLETED", version: 2 })
  })

  it("aborts on audit failure and records explicit idempotency outcomes", async () => {
    const failureServiceId = "90000000-0000-4000-8000-000000000001"
    const auditEvent = createDraftCreatedAuditEvent(
      "90000000-0000-4000-8000-000000000002",
      failureServiceId
    )
    const seededAudit = await runServiceGigTransaction(
      client,
      baseContext,
      (context) => auditRepository.append(context, auditEvent)
    )
    expect(seededAudit).toMatchObject({
      ok: true,
      value: { eventId: auditEvent.eventId },
    })

    const auditFailure = await runServiceGigTransaction(
      client,
      baseContext,
      async (context) => {
        const inserted = await serviceRepository.insertDraft(
          context,
          createHeadInput(
            createServiceGigHeadRecord({
              serviceId: failureServiceId,
              createIdempotencyKeyDigest: "a".repeat(64),
            })
          )
        )
        if (!inserted.ok) return inserted
        return auditRepository.append(context, auditEvent)
      }
    )
    expect(auditFailure).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "STATE_CONFLICT" },
    })
    expect(
      await database
        .collection<ServiceGigHeadDocument>("services")
        .findOne({ _id: failureServiceId })
    ).toBeNull()

    const claim: ServiceIdempotencyClaimIdentity = Object.freeze({
      recordId: "90000000-0000-4000-8000-000000000003",
      actorUserId: OWNER_ID,
      operation: "service_gig.create",
      targetScopeDigest: "3".repeat(64),
      keyFingerprint: "4".repeat(64),
      requestDigest: "5".repeat(64),
      reservedResourceId: "90000000-0000-4000-8000-000000000004",
      retentionPolicyVersion: TEST_RETENTION.retentionPolicyVersion,
    })
    const claimed = await idempotencyRepository.claim(baseContext, claim)
    expect(claimed).toMatchObject({
      ok: true,
      value: { claimed: true, record: { state: "IN_PROGRESS", version: 1 } },
    })

    const rejectedCompletion = await runServiceGigTransaction(
      client,
      baseContext,
      (context) =>
        idempotencyRepository.completeInTransaction(context, {
          claim,
          expectedVersion: 99,
          safeResponseRef: {
            resourceType: "service_gig",
            resourceId: claim.reservedResourceId,
            resourceVersion: 1,
            statusCode: 201,
          },
          terminalRetention: {
            retentionPolicyVersion: claim.retentionPolicyVersion,
            purgeAfter: null,
          },
        })
    )
    expect(rejectedCompletion).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "VERSION_CONFLICT" },
    })
    const knownFailure = await idempotencyRepository.recordKnownFailure(
      baseContext,
      {
        claim,
        expectedVersion: 1,
        state: "FAILED_RETRYABLE",
        safeResponseRef: {
          resourceType: "service_gig",
          resourceId: claim.reservedResourceId,
          resourceVersion: null,
          statusCode: 503,
        },
        terminalRetention: {
          retentionPolicyVersion: claim.retentionPolicyVersion,
          purgeAfter: null,
        },
      }
    )
    expect(knownFailure).toMatchObject({
      ok: true,
      value: { state: "FAILED_RETRYABLE", version: 2 },
    })
    const reacquired = await idempotencyRepository.reacquireFailedRetryable(
      baseContext,
      { claim, expectedVersion: 2 }
    )
    expect(reacquired).toMatchObject({
      ok: true,
      value: {
        state: "IN_PROGRESS",
        safeResponseRef: null,
        version: 3,
      },
    })

    const uncertainClaim: ServiceIdempotencyClaimIdentity = Object.freeze({
      ...claim,
      recordId: "90000000-0000-4000-8000-000000000005",
      keyFingerprint: "6".repeat(64),
      reservedResourceId: "90000000-0000-4000-8000-000000000006",
    })
    expect(
      await idempotencyRepository.claim(baseContext, uncertainClaim)
    ).toMatchObject({ ok: true, value: { claimed: true } })
    const reconcileAfter = new Date(FIXED_TIME.getTime() + 60_000)
    const marked =
      await idempotencyRepository.markUnknownCommitForReconciliation(
        baseContext,
        { claim: uncertainClaim, expectedVersion: 1, reconcileAfter }
      )
    expect(marked).toMatchObject({
      ok: true,
      value: {
        state: "UNCERTAIN_RECONCILIATION_REQUIRED",
        version: 2,
      },
    })
    await database
      .collection<StringIdMongoDocument>("unsafe_command_idempotency")
      .insertOne({
      _id: "90000000-0000-4000-8000-000000000007",
      recordType: "another_feature",
      actorUserId: OWNER_ID,
      operation: "another.operation",
      keyFingerprint: "7".repeat(64),
      state: "UNCERTAIN_RECONCILIATION_REQUIRED",
      reconcileAfter,
      })
    const due = await idempotencyRepository.listUncertainForReconciliation(
      baseContext,
      { dueAt: new Date(reconcileAfter.getTime() + 1), limit: 10 }
    )
    expect(due).toMatchObject({
      ok: true,
      value: [{ recordId: uncertainClaim.recordId }],
    })
    const resolved = await idempotencyRepository.resolveUncertainOutcome(
      baseContext,
      {
        claim: uncertainClaim,
        expectedVersion: 2,
        state: "COMPLETED",
        safeResponseRef: {
          resourceType: "service_gig",
          resourceId: uncertainClaim.reservedResourceId,
          resourceVersion: 1,
          statusCode: 200,
        },
        terminalRetention: {
          retentionPolicyVersion: uncertainClaim.retentionPolicyVersion,
          purgeAfter: null,
        },
      }
    )
    expect(resolved).toMatchObject({
      ok: true,
      value: {
        state: "COMPLETED",
        reconcileAfter: null,
        version: 3,
      },
    })
    expect(
      await idempotencyRepository.listUncertainForReconciliation(baseContext, {
        dueAt: new Date(reconcileAfter.getTime() + 1),
        limit: 10,
      })
    ).toEqual({ ok: true, value: [] })
  })
})
