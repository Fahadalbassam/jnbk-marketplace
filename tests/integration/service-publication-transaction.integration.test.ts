import { ProviderProfileRepository } from "@/lib/db/repositories/provider-profile.repository"
import { repositorySuccess } from "@/lib/db/repositories/repository.types"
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
import { digestCanonicalRequest } from "@/lib/api/v1/unsafe-command-idempotency"
import {
  PUBLICATION_OPERATION,
  publicationEvidenceDigest,
} from "@/lib/services/gigs/service-publication-reconciliation"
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
import { type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { MongoClient as PhysicalMongoClient } from "mongodb"
import { afterAll, beforeAll, beforeEach } from "vitest"
import { DISPOSABLE_MONGO_TARGET } from "./disposable-mongo-target"

// NOT_RUN_P4_4_DEPENDENCY: only the separately authorized disposable harness runs this file.
const COMMAND_TIME = new Date("2026-09-06T10:00:00.000Z")
const READY_READINESS = {
  sourceDraftVersion: 6,
  contentHash: `sha256:${"a".repeat(64)}`,
  dependencyHash: `sha256:${"b".repeat(64)}`,
  issues: [],
  checkedAt: COMMAND_TIME,
} as const
const commandContext = {
  ownerUserId: OWNER_ID,
  providerProfileId: PROVIDER_ID,
  repositoryContext: {
    actorUserId: OWNER_ID,
    securityVersion: 1,
    requestId: "publication-integration",
    correlationId: "publication-integration",
  },
}
const client = new PhysicalMongoClient(DISPOSABLE_MONGO_TARGET.uri)
let db: Db
beforeAll(async () => {
  await client.connect()
  db = client.db(DISPOSABLE_MONGO_TARGET.databaseName)
})
afterAll(async () => {
  await client.close()
})
beforeEach(async () => {
  for (const name of [
    "services",
    "provider_profiles",
    "service_publications",
    "service_publication_fences",
    "unsafe_command_idempotency",
    "uploads",
    "upload_references",
    "upload_decisions",
    "upload_holds",
    "audit_events",
  ])
    await db.collection(name).deleteMany({})
})
async function publicationFixture() {
  let serial = 1
  const now = () => new Date(COMMAND_TIME)
  const profiles = new ProviderProfileRepository({ db })
  const head = createServiceGigHeadRecord({
    content: {
      ...createServiceGigHeadRecord().content,
      fulfillmentIntent: { schemaVersion: 1, mode: "DIGITAL" },
    },
    version: 7,
    readinessState: "READY",
    readiness: READY_READINESS,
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
  await db
    .collection<{ _id: string }>("services")
    .insertOne(mapServiceGigHeadToDocument(head))
  await db
    .collection<{
      _id: string
      userId: string
      verificationTier: string
      version: number
    }>("provider_profiles")
    .insertOne({
      _id: PROVIDER_ID,
      userId: OWNER_ID,
      verificationTier: "standard",
      version: 1,
    })
  const submit = (
    body: unknown = { expectedVersion: 7 },
    keyFingerprint = "e".repeat(64)
  ) =>
    submitServicePublication(
      commandContext,
      { serviceId: SERVICE_ID, body, keyFingerprint },
      dependencies
    )
  return { dependencies, head, submit }
}

function createReadyServiceHead(serviceId: string) {
  return createServiceGigHeadRecord({
    content: {
      ...createServiceGigHeadRecord().content,
      fulfillmentIntent: { schemaVersion: 1, mode: "DIGITAL" },
    },
    serviceId,
    version: 7,
    readinessState: "READY",
    readiness: READY_READINESS,
  })
}

async function insertReadyServiceHead(serviceId: string) {
  await db
    .collection<{ _id: string }>("services")
    .insertOne(mapServiceGigHeadToDocument(createReadyServiceHead(serviceId)))
}

function persistedPublicationKeyFingerprint(
  serviceId: string,
  rawKeyFingerprint: string
) {
  const targetScopeDigest = digestCanonicalRequest({
    actorUserId: OWNER_ID,
    operation: PUBLICATION_OPERATION,
    serviceId,
  })

  return digestCanonicalRequest({
    domain: "service-publication-key-v1",
    targetScopeDigest,
    fingerprint: rawKeyFingerprint,
  })
}

describe("P4.2 disposable replica-set publication transaction", () => {
  it("commits and replays one immutable v2 publication with atomic head, fence, audits and response", async () => {
    const f = await publicationFixture()
    const first = await f.submit()
    expect(first).toMatchObject({ ok: true, statusCode: 201 })
    expect(await f.submit()).toEqual({ ...first, idempotent: true })
    expect(await db.collection("service_publications").countDocuments({})).toBe(
      1
    )
    expect(await db.collection("audit_events").countDocuments({})).toBe(2)
    expect(await db.collection("services").findOne({})).toMatchObject({
      version: 8,
      lastPublicationRevision: 1,
    })
    expect(
      await db.collection("service_publication_fences").findOne({})
    ).toMatchObject({ epoch: 1 })
    expect(
      await db.collection("unsafe_command_idempotency").findOne({})
    ).toMatchObject({ state: "COMPLETED" })
  })
  it("rolls back an audit rejection including publication, fence and head", async () => {
    const f = await publicationFixture()
    vi.spyOn(f.dependencies.audit, "append").mockResolvedValue({
      ok: false,
      code: "UNAVAILABLE",
      message: "synthetic audit failure",
    })
    expect(await f.submit()).toMatchObject({ ok: false })
    expect(await db.collection("services").findOne({})).toMatchObject({
      version: 7,
      activePublicationId: null,
    })
    for (const name of [
      "service_publications",
      "service_publication_fences",
      "audit_events",
    ])
      expect(await db.collection(name).countDocuments({})).toBe(0)
  })
  it("serializes different source keys through the actual Mongo fence and CAS", async () => {
    const f = await publicationFixture()
    const results = await Promise.all([
      f.submit(),
      f.submit({ expectedVersion: 7 }, "f".repeat(64)),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(await db.collection("service_publications").countDocuments({})).toBe(
      1
    )
    expect(await db.collection("services").findOne({})).toMatchObject({
      version: 8,
      lastPublicationRevision: 1,
    })
  })
  it("allows exactly one last-slot winner for different services on the same standard provider", async () => {
    const SERVICE_B = "b0000000-0000-4000-8000-000000000001"
    const SERVICE_C = "c0000000-0000-4000-8000-000000000002"
    const KEY_B = "f".repeat(64)
    const KEY_C = "0".repeat(64)
    const f = await publicationFixture()
    expect(await f.submit()).toMatchObject({ ok: true, statusCode: 201 })
    await insertReadyServiceHead(SERVICE_B)
    await insertReadyServiceHead(SERVICE_C)
    const results = await Promise.all([
      submitServicePublication(
        commandContext,
        {
          serviceId: SERVICE_B,
          body: { expectedVersion: 7 },
          keyFingerprint: KEY_B,
        },
        f.dependencies
      ),
      submitServicePublication(
        commandContext,
        {
          serviceId: SERVICE_C,
          body: { expectedVersion: 7 },
          keyFingerprint: KEY_C,
        },
        f.dependencies
      ),
    ])
    const winners = results.filter((result) => result.ok)
    const losers = results.filter((result) => !result.ok)
    expect(winners).toHaveLength(1)
    expect(losers).toHaveLength(1)
    expect(["PROVIDER_LIMIT_REACHED", "STATE_CONFLICT"]).toContain(
      losers[0]!.code
    )
    const bResult = results[0]!
    const cResult = results[1]!
    const winnerServiceId = bResult.ok ? SERVICE_B : SERVICE_C
    const loserServiceId = winnerServiceId === SERVICE_B ? SERVICE_C : SERVICE_B
    const winnerKeyFingerprint = bResult.ok ? KEY_B : KEY_C
    const loserKeyFingerprint = bResult.ok ? KEY_C : KEY_B
    const winnerPersistedFingerprint = persistedPublicationKeyFingerprint(
      winnerServiceId,
      winnerKeyFingerprint
    )
    const loserPersistedFingerprint = persistedPublicationKeyFingerprint(
      loserServiceId,
      loserKeyFingerprint
    )
    const winnerResult = bResult.ok ? bResult : cResult
    const bHead = await db
      .collection<{
        _id: string
        version: number
        activePublicationId: string | null
        visibilityState: string
      }>("services")
      .findOne({ _id: SERVICE_B })
    const cHead = await db
      .collection<{
        _id: string
        version: number
        activePublicationId: string | null
        visibilityState: string
      }>("services")
      .findOne({ _id: SERVICE_C })
    expect([bHead?.version, cHead?.version].sort()).toEqual([7, 8])
    const winnerHead = await db
      .collection<{
        _id: string
        version: number
        activePublicationId: string | null
        visibilityState: string
      }>("services")
      .findOne({ _id: winnerServiceId })
    const loserHead = await db
      .collection<{
        _id: string
        version: number
        activePublicationId: string | null
      }>("services")
      .findOne({ _id: loserServiceId })
    expect(winnerHead).toMatchObject({
      version: 8,
      activePublicationId: expect.any(String),
      visibilityState: "ACTIVE",
    })
    expect(winnerResult).toMatchObject({
      ok: true,
      value: {
        resourceType: "service_publication",
        resourceId: winnerHead!.activePublicationId,
      },
    })
    const winnerPublicationId = winnerHead!.activePublicationId!
    const winnerPublication = await db
      .collection<{ _id: string; serviceId: string }>("service_publications")
      .findOne({ _id: winnerPublicationId })
    expect(winnerPublication).toMatchObject({ serviceId: winnerServiceId })
    const winnerCommand = await db
      .collection<{
        keyFingerprint: string
        state: string
        resourceId: string
        safeResponseRef: {
          resourceType: string
          resourceId: string
          statusCode: number
        } | null
        publicationEvidence?: {
          serviceId: string
          result?: {
            candidate?: {
              publicationId: string
            } | null
          } | null
        }
      }>("unsafe_command_idempotency")
      .findOne({ keyFingerprint: winnerPersistedFingerprint })
    expect(winnerCommand).toBeTruthy()
    expect(winnerCommand).toMatchObject({
      state: "COMPLETED",
      resourceId: winnerPublicationId,
      safeResponseRef: {
        resourceType: "service_publication",
        resourceId: winnerPublicationId,
        statusCode: 201,
      },
      publicationEvidence: {
        serviceId: winnerServiceId,
        result: {
          candidate: {
            publicationId: winnerPublicationId,
          },
        },
      },
    })
    expect(loserHead).toMatchObject({
      version: 7,
      activePublicationId: null,
    })
    expect(
      await db.collection("service_publications").countDocuments({
        serviceId: loserServiceId,
      })
    ).toBe(0)
    const loserOriginalClaim = await db
      .collection<{
        keyFingerprint: string
        state: string
        resourceId: string
        publicationEvidence?: { serviceId: string }
        safeResponseRef: { statusCode: number } | null
      }>("unsafe_command_idempotency")
      .findOne({ keyFingerprint: loserPersistedFingerprint })
    if (loserOriginalClaim) {
      expect(loserOriginalClaim.state).not.toBe("COMPLETED")
      expect(loserOriginalClaim.publicationEvidence?.serviceId).toBe(
        loserServiceId
      )
      expect(loserOriginalClaim.safeResponseRef?.statusCode).not.toBe(201)
    }
    expect(
      await db.collection("audit_events").countDocuments({
        targetType: "service_gig",
        targetId: loserServiceId,
        actionCode: {
          $in: [
            "service_gig.publication.requested",
            "service_gig.publication.activated",
          ],
        },
      })
    ).toBe(0)
    if (loserOriginalClaim?.resourceId) {
      expect(
        await db.collection("audit_events").countDocuments({
          targetType: "service_publication",
          targetId: loserOriginalClaim.resourceId,
          actionCode: "service_gig.publication.activated",
        })
      ).toBe(0)
    }
    const freshLoserKey = "1".repeat(64)
    const freshLoserPersistedFingerprint = persistedPublicationKeyFingerprint(
      loserServiceId,
      freshLoserKey
    )
    const freshRetry = await submitServicePublication(
      commandContext,
      {
        serviceId: loserServiceId,
        body: { expectedVersion: 7 },
        keyFingerprint: freshLoserKey,
      },
      f.dependencies
    )
    expect(freshRetry).toMatchObject({
      ok: false,
      code: "PROVIDER_LIMIT_REACHED",
    })
    expect(
      await db.collection("service_publications").countDocuments({
        serviceId: loserServiceId,
      })
    ).toBe(0)
    expect(
      await db
        .collection<{ _id: string; activePublicationId: string | null }>(
          "services"
        )
        .findOne({ _id: loserServiceId })
    ).toMatchObject({
      version: 7,
      activePublicationId: null,
    })
    expect(
      await db.collection("audit_events").countDocuments({
        targetType: "service_gig",
        targetId: loserServiceId,
        actionCode: {
          $in: [
            "service_gig.publication.requested",
            "service_gig.publication.activated",
          ],
        },
      })
    ).toBe(0)
    const freshClaim = await db
      .collection<{ keyFingerprint: string; state: string }>(
        "unsafe_command_idempotency"
      )
      .findOne({ keyFingerprint: freshLoserPersistedFingerprint })
    if (freshClaim) {
      expect(freshClaim.state).not.toBe("COMPLETED")
    }
    expect(await db.collection("service_publications").countDocuments({})).toBe(
      2
    )
    expect(
      await db.collection("service_publications").countDocuments({
        serviceId: { $in: [SERVICE_B, SERVICE_C] },
      })
    ).toBe(1)
    expect(
      await db.collection("services").countDocuments({
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        deletionState: "active",
        deletedAt: null,
        draftState: { $ne: "ARCHIVED" },
        activePublicationId: { $ne: null },
        visibilityState: { $in: ["ACTIVE", "PAUSED"] },
      })
    ).toBe(2)
    expect(
      await db.collection("unsafe_command_idempotency").countDocuments({
        state: "COMPLETED",
      })
    ).toBe(2)
    expect(
      await db.collection("unsafe_command_idempotency").findOne({
        keyFingerprint: winnerPersistedFingerprint,
        state: "COMPLETED",
      })
    ).toBeTruthy()
    expect(await db.collection("service_publication_fences").findOne({})).toMatchObject(
      { epoch: 2 }
    )
    expect(await db.collection("audit_events").countDocuments({})).toBe(4)
  })
  it("recognizes commit-success followed by an unknown acknowledgement", async () => {
    const f = await publicationFixture()
    const runner = f.dependencies.runTransaction
    let lost = false
    const deps = {
      ...f.dependencies,
      runTransaction: async <T>(
        context: Parameters<typeof runner>[0],
        run: Parameters<typeof runner<T>>[1]
      ) => {
        const result = await runner(context, run)
        if (
          result.ok &&
          !lost &&
          (await db.collection("service_publications").countDocuments({})) === 1
        ) {
          lost = true
          return {
            ok: false as const,
            code: "UNKNOWN_COMMIT_RESULT" as const,
            mayHaveCommitted: true,
            retryBusinessCommand: false as const,
          }
        }
        return result
      },
    }
    const input = {
      serviceId: SERVICE_ID,
      body: { expectedVersion: 7 },
      keyFingerprint: "e".repeat(64),
    }
    expect(await submitServicePublication(commandContext, input, deps)).toEqual(
      { ok: false, code: "WRITE_OUTCOME_UNCERTAIN" }
    )
    expect(
      await submitServicePublication(commandContext, input, f.dependencies)
    ).toMatchObject({ ok: true, idempotent: true })
    expect(await db.collection("service_publications").countDocuments({})).toBe(
      1
    )
  })
})
