import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import {
  repositorySuccess,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { mapServiceGigHeadToDocument } from "@/lib/db/repositories/service-gig-document"
import {
  ServiceGigAuditRepository,
  ServiceGigIdempotencyRepository,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { runServiceGigTransaction } from "@/lib/db/repositories/service-gig-transaction"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import { ServicePublicationFenceRepository } from "@/lib/db/repositories/service-publication-fence.repository"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import { UploadRepository } from "@/lib/db/repositories/upload.repository"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import { SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1 } from "@/lib/domain/services/gigs/publication-policy"
import {
  submitServicePublication,
  type PublicationFreshAuthority,
  type PublicationPreparedContent,
  type ServicePublicationDependencies,
} from "@/lib/services/gigs/service-publication-application"
import { publicationEvidenceDigest } from "@/lib/services/gigs/service-publication-reconciliation"
import { ServicePublicationTransactionParticipant } from "@/lib/uploads/service-publication-transaction-participant"
import {
  createPersistenceSnapshot,
  createServiceGigHeadRecord,
  OWNER_ID,
  PROVIDER_ID,
  SERVICE_ID,
  TEST_RETENTION,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { createTestPricingPolicy } from "@/tests/unit/services/gigs/test-fixtures"
import {
  Long,
  MongoServerError,
  type ClientSession,
  type Db,
  type MongoClient,
} from "mongodb"
import { isDeepStrictEqual } from "node:util"
import { describe, expect, it, vi } from "vitest"

type Row = Record<string, unknown>
const COMMAND_TIME = new Date("2026-09-06T10:00:00.000Z")
const commandContext = {
  ownerUserId: OWNER_ID,
  providerProfileId: PROVIDER_ID,
  repositoryContext: {
    actorUserId: OWNER_ID,
    securityVersion: 1,
    requestId: "publication-test",
    correlationId: "publication-test",
  },
}
function clone<T>(value: T): T {
  if (value instanceof Date) return new Date(value) as T
  if (Long.isLong(value)) return Long.fromString(value.toString()) as T
  if (Array.isArray(value)) return value.map(clone) as T
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, clone(item)])
    ) as T
  return value
}
function field(row: Row, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, key) =>
        value && typeof value === "object" ? (value as Row)[key] : undefined,
      row
    )
}
function matches(row: Row, filter: Row): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === "$or") return (expected as Row[]).some((f) => matches(row, f))
    const actual = field(row, key)
    if (
      expected &&
      typeof expected === "object" &&
      !(expected instanceof Date) &&
      Object.keys(expected).some((k) => k.startsWith("$"))
    ) {
      return Object.entries(expected).every(([op, value]) => {
        if (op === "$ne") return !isDeepStrictEqual(actual, value)
        if (op === "$in")
          return (value as unknown[]).some((v) => isDeepStrictEqual(actual, v))
        if (op === "$gt") return (actual as number) > (value as number)
        if (op === "$gte") return (actual as number) >= (value as number)
        if (op === "$lte") return (actual as number) <= (value as number)
        if (op === "$exists") return (actual !== undefined) === value
        throw new Error(`Unsupported mock query ${op}`)
      })
    }
    return isDeepStrictEqual(actual, expected)
  })
}

/** Mongo-operation fake only: production repositories own validation, filters and writes. */
function publicationFixture() {
  let serial = 1
  let rows = new Map<string, Row[]>()
  const operations: {
    collection: string
    method: string
    session: unknown
    filter: Row
  }[] = []
  let failWrite: string | null = null
  const outcomes: unknown[] = []
  const collection = (name: string) => {
    const source = () => {
      if (!rows.has(name)) rows.set(name, [])
      return rows.get(name)!
    }
    const record = (
      method: string,
      filter: Row,
      options: { session?: unknown }
    ) => {
      operations.push({
        collection: name,
        method,
        session: options.session,
        filter: clone(filter),
      })
      if (
        ["insertOne", "findOneAndUpdate"].includes(method) &&
        failWrite === name
      )
        throw new Error("synthetic write failure")
    }
    const projected = (row: Row | undefined, projection?: Row) => {
      if (!row) return null
      return clone(
        projection
          ? Object.fromEntries(
              Object.keys(projection)
                .filter((key) => key in row)
                .map((key) => [key, row[key]])
            )
          : row
      )
    }
    return {
      async findOne(
        filter: Row,
        options: { session?: unknown; projection?: Row } = {}
      ) {
        record("findOne", filter, options)
        return projected(
          source().find((r) => matches(r, filter)),
          options.projection
        )
      },
      find(filter: Row, options: { session?: unknown; projection?: Row } = {}) {
        record("find", filter, options)
        let limit = Infinity
        let sort: Row = {}
        const cursor = {
          sort(value: Row) {
            sort = value
            return cursor
          },
          limit(value: number) {
            limit = value
            return cursor
          },
          async toArray() {
            return source()
              .filter((r) => matches(r, filter))
              .sort((a, b) => {
                for (const key of Object.keys(sort)) {
                  const av = field(a, key) as string
                  const bv = field(b, key) as string
                  if (av !== bv)
                    return (av < bv ? -1 : 1) * (sort[key] as number)
                }
                return 0
              })
              .slice(0, limit)
              .map((row) => projected(row, options.projection))
          },
        }
        return cursor
      },
      async countDocuments(filter: Row, options: { session?: unknown } = {}) {
        record("countDocuments", filter, options)
        return source().filter((r) => matches(r, filter)).length
      },
      async insertOne(row: Row, options: { session?: unknown } = {}) {
        record("insertOne", row, options)
        if (
          source().some(
            (r) =>
              r._id === row._id ||
              (name === "unsafe_command_idempotency" &&
                r.actorUserId === row.actorUserId &&
                r.operation === row.operation &&
                r.keyFingerprint === row.keyFingerprint)
          )
        )
          throw new MongoServerError({ code: 11000, message: "duplicate" })
        source().push(clone(row))
        return { acknowledged: true, insertedId: row._id }
      },
      async findOneAndUpdate(
        filter: Row,
        update: Row,
        options: { session?: unknown; projection?: Row; upsert?: boolean } = {}
      ) {
        record("findOneAndUpdate", filter, options)
        let row = source().find((r) => matches(r, filter))
        if (!row && options.upsert) {
          row = {
            ...clone(filter),
            ...clone((update.$setOnInsert as Row) ?? {}),
          }
          source().push(row)
        }
        if (!row) return null
        Object.assign(row, clone((update.$set as Row) ?? {}))
        for (const [key, value] of Object.entries((update.$inc as Row) ?? {}))
          row[key] = ((row[key] as number) ?? 0) + (value as number)
        return projected(row, options.projection)
      },
    }
  }
  const db = { collection } as unknown as Db
  let queue = Promise.resolve()
  const sessions: ClientSession[] = []
  const client = {
    startSession: () => {
      let active = false
      const session = {
        inTransaction: () => active,
        async withTransaction(run: () => Promise<unknown>) {
          let release!: () => void
          const predecessor = queue
          queue = new Promise<void>((resolve) => {
            release = resolve
          })
          await predecessor
          const baseline = clone([...rows])
          active = true
          try {
            await run()
          } catch (error) {
            rows = new Map(baseline)
            throw error
          } finally {
            active = false
            release()
          }
        },
        async endSession() {},
      } as unknown as ClientSession
      sessions.push(session)
      return session
    },
  } as unknown as MongoClient
  const session = sessions
  const now = () => new Date(COMMAND_TIME)
  const profiles = new ProviderProfileRepository({ db })
  const head = createServiceGigHeadRecord({
    content: {
      ...createServiceGigHeadRecord().content,
      fulfillmentIntent: { schemaVersion: 1, mode: "DIGITAL" },
    },
    version: 7,
    readinessState: "READY",
    readiness: {
      sourceDraftVersion: 6,
      contentHash: `sha256:${"a".repeat(64)}`,
      dependencyHash: `sha256:${"b".repeat(64)}`,
      issues: [],
      checkedAt: COMMAND_TIME,
    },
  })
  const historical = createPersistenceSnapshot({
    sourceDraftVersion: 7,
    createdAt: COMMAND_TIME,
  }).snapshot
  const release = (id: string) => ({
    id,
    version: "1.0.0",
    status: "published" as const,
    artifactSha256: "a".repeat(64),
  })
  const releaseAuthority = {
    bundle: release("service-bundle-test-v1"),
    taxonomy: release(head.releaseRefs.taxonomy.id),
    gigSchema: release(head.releaseRefs.gigSchema.id),
    briefSchema: release(head.releaseRefs.briefSchema!.id),
    availability: release("service-availability-test-v1"),
  }
  const policyAuthority = {
    pricingPolicyVersion: createTestPricingPolicy().version,
    contactPolicyVersion: "contact-test-v1",
    publicationPolicyVersion:
      SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1.policyVersion,
    retentionPolicyVersion: TEST_RETENTION.retentionPolicyVersion,
  }
  const prepared: PublicationPreparedContent = {
    snapshotInput: {
      releaseAuthority,
      resolvedSchemaSnapshot: historical.resolvedSchemaSnapshot,
      content: head.content,
      normalizedMoney: historical.normalizedMoney,
      startingPrice: historical.normalizedMoney[0]!,
      policyAuthority,
    },
    snapshotAuthority: {
      environment: "test",
      pricingPolicy: createTestPricingPolicy(),
      pricingScope: {
        categoryKey: head.content.categoryKey!,
        providerProfileId: PROVIDER_ID,
      },
      releaseAuthority,
      policyAuthority,
    },
    publicationPolicy: SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1,
    policyDigest: publicationEvidenceDigest(policyAuthority),
    retention: {
      publication: { ...TEST_RETENTION, retentionClass: "service-publication" },
      audit: TEST_RETENTION,
      idempotencyPending: TEST_RETENTION,
      idempotencyTerminal: TEST_RETENTION,
    },
  }
  const dependencies: ServicePublicationDependencies = {
    environment: "test",
    executionEnabled: true,
    serviceGigs: new ServiceGigRepository({ db, now }),
    publications: new ServicePublicationRepository({ db }),
    fences: new ServicePublicationFenceRepository({ db }),
    audit: new ServiceGigAuditRepository({ db }),
    idempotency: new ServiceGigIdempotencyRepository({ db, now }),
    media: new ServicePublicationTransactionParticipant(
      new UploadRepository({ db })
    ),
    authorizeOwner: vi.fn(async () => repositorySuccess(null)),
    resolveAuthority: vi.fn(async (tx, scope) => {
      const tier = await profiles.findPublicationTierByOwner(tx, scope)
      if (!tier.ok) return tier
      if (!tier.value)
        return {
          ok: false as const,
          code: "FORBIDDEN" as const,
          message: "tier missing",
        }
      const authority: PublicationFreshAuthority = {
        providerPublicSnapshot: {
          ...historical.providerPublicSnapshot,
          providerProfileId: PROVIDER_ID,
        },
        providerCapabilitySnapshot: {
          ...historical.providerCapabilitySnapshot,
          capabilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
        },
        phoneAuthority: {
          evidenceId: "51000000-0000-4000-8000-000000000001",
          evidenceVersion: 1,
          verifiedAt: COMMAND_TIME.toISOString(),
          decidedAt: COMMAND_TIME.toISOString(),
        },
        agreementAuthority: {
          acceptanceId: "52000000-0000-4000-8000-000000000001",
          acceptanceSchemaVersion: 1,
          agreementKey: "PROVIDER_AGREEMENT",
          agreementVersion: "agreement-test-v1",
          agreementContentHash: "c".repeat(64),
          acceptedAt: COMMAND_TIME.toISOString(),
          decidedAt: COMMAND_TIME.toISOString(),
        },
        beneficiaryPublicationAuthority:
          historical.beneficiaryPublicationAuthority,
        providerTierAuthority: {
          tier: tier.value.verificationTier,
          policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
          decidedAt: COMMAND_TIME.toISOString(),
        },
        activeGigLimit: tier.value.verificationTier === "standard" ? 2 : 5,
        authorityDigest: `sha256:${"d".repeat(64)}`,
      }
      return repositorySuccess(authority)
    }),
    prepareContent: vi.fn((current) => ({
      ...prepared,
      snapshotInput: { ...prepared.snapshotInput, content: current.content },
    })),
    runTransaction: (context, run) =>
      runServiceGigTransaction(client, context, run),
    now,
    uuid: () => `90000000-0000-4000-8000-${String(serial++).padStart(12, "0")}`,
    publicMediaRef: () => "A".repeat(43),
  }
  rows.set("services", [
    clone(mapServiceGigHeadToDocument(head)) as unknown as Row,
  ])
  rows.set("provider_profiles", [
    {
      _id: PROVIDER_ID,
      userId: OWNER_ID,
      verificationTier: "standard",
      version: 1,
    },
  ])
  const submit = (
    body: unknown = { expectedVersion: 7 },
    keyFingerprint = "e".repeat(64)
  ) =>
    submitServicePublication(
      commandContext,
      { serviceId: SERVICE_ID, body, keyFingerprint },
      dependencies
    )
  return {
    dependencies,
    submit,
    rows: () => rows,
    operations,
    session,
    head,
    outcomes,
    fail: (collectionName: string | null) => {
      failWrite = collectionName
    },
  }
}

describe("P4.2 competing commands through actual publication repositories", () => {
  it.each([
    ["standard", 2],
    ["jnbk_verified_active", 5],
  ] as const)("allows one last-slot winner for %s", async (tier, capacity) => {
    const f = publicationFixture()
    f.rows().get("provider_profiles")![0].verificationTier = tier
    for (let i = 0; i < capacity - 1; i++)
      f.rows()
        .get("services")!
        .push({
          ...f.rows().get("services")![0],
          _id: `80000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
          activePublicationId: `70000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
          visibilityState: "PAUSED",
          adminSuppressionState: "DISABLED",
        })
    const serviceB = "b0000000-0000-4000-8000-000000000001"
    f.rows()
      .get("services")!
      .push({ ...f.rows().get("services")![0], _id: serviceB })
    const results = await Promise.all([
      f.submit(),
      submitServicePublication(
        commandContext,
        {
          serviceId: serviceB,
          body: { expectedVersion: 7 },
          keyFingerprint: "f".repeat(64),
        },
        f.dependencies
      ),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toHaveLength(1)
    expect(f.rows().get("service_publications")).toHaveLength(1)
    expect(f.rows().get("service_publication_fences")![0].epoch).toBe(1)
    expect(f.rows().get("audit_events")).toHaveLength(2)
    const tierReads = f.operations.filter(
      (o) => o.collection === "provider_profiles"
    )
    expect(tierReads).toHaveLength(1)
    const winnerSession = tierReads[0]!.session
    const operations = f.operations.filter((o) => o.session === winnerSession)
    expect(
      operations.findIndex(
        (o) =>
          o.collection === "service_publication_fences" &&
          o.method === "findOneAndUpdate"
      )
    ).toBeLessThan(
      operations.findIndex((o) => o.collection === "provider_profiles")
    )
    expect(
      operations.findIndex((o) => o.collection === "provider_profiles")
    ).toBeLessThan(operations.findIndex((o) => o.method === "countDocuments"))
  })
  it("gives same-Service different keys one source-version winner and no partial loser effects", async () => {
    const f = publicationFixture()
    const results = await Promise.all([
      f.submit(),
      f.submit({ expectedVersion: 7 }, "f".repeat(64)),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(f.rows().get("services")![0].version).toBe(8)
    expect(f.rows().get("service_publications")).toHaveLength(1)
    expect(f.rows().get("audit_events")).toHaveLength(2)
    expect(
      f
        .rows()
        .get("unsafe_command_idempotency")!
        .filter((row) => row.state === "COMPLETED")
    ).toHaveLength(1)
  })
  it("deduplicates simultaneous same-key requests and keeps per-Service fingerprints distinct", async () => {
    const f = publicationFixture()
    const results = await Promise.all([f.submit(), f.submit()])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(f.rows().get("unsafe_command_idempotency")).toHaveLength(1)
    const serviceB = "b0000000-0000-4000-8000-000000000001"
    f.rows()
      .get("services")!
      .push(
        clone({
          ...mapServiceGigHeadToDocument(f.head),
          _id: serviceB,
        }) as unknown as Row
      )
    const other = await submitServicePublication(
      commandContext,
      {
        serviceId: serviceB,
        body: { expectedVersion: 7 },
        keyFingerprint: "e".repeat(64),
      },
      f.dependencies
    )
    expect(other).toMatchObject({ ok: true })
    const claims = f.rows().get("unsafe_command_idempotency")!
    expect(claims).toHaveLength(2)
    expect(claims[0]!.keyFingerprint).not.toBe(claims[1]!.keyFingerprint)
  })
  it("maps stale concurrent fence advance to STATE_CONFLICT without partial publication for the loser service", async () => {
    const f = publicationFixture()
    expect(await f.submit()).toMatchObject({ ok: true })
    const serviceB = "b0000000-0000-4000-8000-000000000001"
    const serviceC = "c0000000-0000-4000-8000-000000000002"
    f.rows()
      .get("services")!
      .push(
        clone({
          ...mapServiceGigHeadToDocument(f.head),
          _id: serviceB,
        }) as unknown as Row,
        clone({
          ...mapServiceGigHeadToDocument(f.head),
          _id: serviceC,
        }) as unknown as Row
      )
    const results = await Promise.all([
      submitServicePublication(
        commandContext,
        {
          serviceId: serviceB,
          body: { expectedVersion: 7 },
          keyFingerprint: "f".repeat(64),
        },
        f.dependencies
      ),
      submitServicePublication(
        commandContext,
        {
          serviceId: serviceC,
          body: { expectedVersion: 7 },
          keyFingerprint: "0".repeat(64),
        },
        f.dependencies
      ),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    const loser = results.find((result) => !result.ok)
    expect(loser).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
    const loserServiceId = results[0]!.ok ? serviceC : serviceB
    expect(
      f
        .rows()
        .get("service_publications")!
        .filter((row) => row.serviceId === loserServiceId)
    ).toHaveLength(0)
    expect(
      f
        .rows()
        .get("services")!
        .find((row) => row._id === loserServiceId)
    ).toMatchObject({ activePublicationId: null, version: 7 })
  })
  it("returns PROVIDER_LIMIT_REACHED on a fresh command after the final slot is consumed", async () => {
    const f = publicationFixture()
    expect(await f.submit()).toMatchObject({ ok: true })
    const serviceB = "b0000000-0000-4000-8000-000000000001"
    const serviceC = "c0000000-0000-4000-8000-000000000002"
    f.rows()
      .get("services")!
      .push(
        clone({
          ...mapServiceGigHeadToDocument(f.head),
          _id: serviceB,
        }) as unknown as Row,
        clone({
          ...mapServiceGigHeadToDocument(f.head),
          _id: serviceC,
        }) as unknown as Row
      )
    await Promise.all([
      submitServicePublication(
        commandContext,
        {
          serviceId: serviceB,
          body: { expectedVersion: 7 },
          keyFingerprint: "f".repeat(64),
        },
        f.dependencies
      ),
      submitServicePublication(
        commandContext,
        {
          serviceId: serviceC,
          body: { expectedVersion: 7 },
          keyFingerprint: "0".repeat(64),
        },
        f.dependencies
      ),
    ])
    const loserServiceId =
      f
        .rows()
        .get("services")!
        .find((row) => row.version === 7)?._id === serviceB
        ? serviceB
        : serviceC
    const fresh = await submitServicePublication(
      commandContext,
      {
        serviceId: loserServiceId,
        body: { expectedVersion: 7 },
        keyFingerprint: "1".repeat(64),
      },
      f.dependencies
    )
    expect(fresh).toMatchObject({ ok: false, code: "PROVIDER_LIMIT_REACHED" })
    expect(
      f
        .rows()
        .get("service_publications")!
        .filter((row) => row.serviceId === loserServiceId)
    ).toHaveLength(0)
  })
  it("keeps driver retry identities stable while minting a fresh opaque attempt identity", async () => {
    const attempts: TransactionalRepositoryContext[] = []
    const reserved = "c0000000-0000-4000-8000-000000000001"
    const session = {
      inTransaction: () => true,
      withTransaction: async (run: () => Promise<void>) => {
        await run()
        await run()
      },
      endSession: async () => {},
    } as unknown as ClientSession
    const client = { startSession: () => session } as unknown as MongoClient
    const result = await runServiceGigTransaction(
      client,
      commandContext.repositoryContext,
      async (tx) => {
        attempts.push(tx)
        return repositorySuccess(reserved)
      }
    )
    expect(result).toMatchObject({ ok: true, value: reserved })
    expect(attempts).toHaveLength(2)
    expect(attempts[0]!.session).toBe(session)
    expect(attempts[1]!.session).toBe(session)
    expect(attempts[0]!.transactionAttemptIdentity).not.toBe(
      attempts[1]!.transactionAttemptIdentity
    )
  })
})
