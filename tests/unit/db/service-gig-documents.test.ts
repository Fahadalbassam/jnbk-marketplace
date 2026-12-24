import { Long, type ClientSession, type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  SIGNED_INT64_MAX,
  SIGNED_INT64_MIN,
} from "@/lib/domain/services/gigs/money"
import {
  createServiceGigImmutableSnapshotV2,
  type ServiceGigSnapshotPolicyAuthorityV2,
} from "@/lib/domain/services/gigs/snapshot"
import type { ServiceGigSnapshotInputV2 } from "@/lib/domain/services/gigs/types"
import {
  PROVIDER_CAPABILITY_EVALUATOR_VERSION,
  PROVIDER_LIMIT_POLICY_VERSION,
} from "@/lib/domain/providers/types"
import {
  mapClientBriefDocumentToRecord,
  mapClientBriefToDocument,
  parseClientBriefAnswers,
} from "@/lib/db/repositories/client-brief-document"
import {
  calculateClientBriefSubmissionHash,
  mapClientBriefSubmissionDocumentToRecord,
  mapClientBriefSubmissionToDocument,
} from "@/lib/db/repositories/client-brief-submission-document"
import {
  mapServiceGigHeadDocumentToRecord,
  mapServiceGigHeadToDocument,
} from "@/lib/db/repositories/service-gig-document"
import { mapServiceGigPublicCandidateDocument } from "@/lib/db/repositories/service-gig.repository"
import {
  mapPersistedServicePublicationDocumentToRecord,
  mapServicePublicationDocumentToRecord,
  mapServicePublicationDocumentV2ToRecord,
  mapServicePublicationToDocument,
  mapServicePublicationV2ToDocument,
  SERVICE_PUBLICATION_READ_PROJECTION,
  type ServicePublicationRecordV2,
} from "@/lib/db/repositories/service-publication-document"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { hashCanonicalJson } from "@/lib/domain/services/gigs/snapshot-hash"
import {
  fromBsonInt64,
  parseLowercaseUuid,
  toBsonInt64,
} from "@/lib/db/repositories/service-persistence"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
  PUBLICATION_ID,
  SERVICE_ID,
  TEST_RETENTION,
  createTestBeneficiaryPublicationAuthority,
  createClientBriefRecord,
  createClientBriefSubmissionRecord,
  createServiceGigHeadRecord,
  createServicePublicationRecord,
} from "@/tests/unit/db/service-gig-test-fixtures"
import {
  createTestPricingPolicy,
  createTestValidationContext,
} from "@/tests/unit/services/gigs/test-fixtures"

function createServicePublicationRecordV2(): ServicePublicationRecordV2 {
  const historical = createServicePublicationRecord()
  const historicalSnapshot = historical.snapshot.snapshot
  const context = createTestValidationContext()
  const pricingPolicy = createTestPricingPolicy()
  const artifact = (id: string, digest: string) => ({
    id,
    version: "1.0.0",
    status: "published" as const,
    artifactSha256: digest.repeat(64),
  })
  const input: ServiceGigSnapshotInputV2 = {
    serviceId: historical.serviceId,
    publicationId: historical.publicationId,
    ownerUserId: historical.ownerUserId,
    providerProfileId: historical.providerProfileId,
    revision: historical.revision,
    sourceDraftVersion: historical.sourceDraftVersion,
    releaseAuthority: {
      bundle: artifact("service-release-bundle-test-v1", "1"),
      taxonomy: artifact(context.taxonomyRelease.id, "a"),
      gigSchema: artifact(context.gigSchemaRelease.id, "a"),
      briefSchema: artifact(context.briefSchemaRelease!.id, "a"),
      availability: artifact("service-availability-test-v1", "2"),
    },
    resolvedSchemaSnapshot: historicalSnapshot.resolvedSchemaSnapshot,
    content: historicalSnapshot.content,
    normalizedMoney: historicalSnapshot.normalizedMoney,
    startingPrice: historicalSnapshot.normalizedMoney[0]!,
    policyAuthority: {
      pricingPolicyVersion: pricingPolicy.version,
      contactPolicyVersion: context.contactPolicyVersion!,
      publicationPolicyVersion: "service-publication-automatic-v1",
      retentionPolicyVersion: "service-publication-retention-test-v1",
    },
    providerPublicSnapshot: historicalSnapshot.providerPublicSnapshot,
    providerCapabilitySnapshot: {
      ...historicalSnapshot.providerCapabilitySnapshot,
      capabilityPolicyVersion: PROVIDER_CAPABILITY_EVALUATOR_VERSION,
    },
    phoneAuthority: {
      evidenceId: "51000000-0000-4000-8000-000000000001",
      evidenceVersion: 1,
      verifiedAt: "2026-08-03T07:57:00.000Z",
      decidedAt: "2026-08-03T07:59:00.000Z",
    },
    agreementAuthority: {
      acceptanceId: "52000000-0000-4000-8000-000000000001",
      acceptanceSchemaVersion: 1,
      agreementKey: "PROVIDER_AGREEMENT",
      agreementVersion: "provider-agreement-test-v1",
      agreementContentHash: "3".repeat(64),
      acceptedAt: "2026-08-03T07:58:00.000Z",
      decidedAt: "2026-08-03T07:59:00.000Z",
    },
    beneficiaryPublicationAuthority: createTestBeneficiaryPublicationAuthority({
      decidedAt: "2026-08-03T07:59:00.000Z",
    }),
    providerTierAuthority: {
      tier: "standard",
      policyVersion: PROVIDER_LIMIT_POLICY_VERSION,
      decidedAt: "2026-08-03T07:59:00.000Z",
    },
    validationAuthority: {
      evaluatorVersion: "service-publication-validation-test-v1",
      authorityDigest: `sha256:${"4".repeat(64)}`,
      validatedAt: "2026-08-03T07:59:00.000Z",
    },
    orderedMedia: [],
    createdAt: historical.createdAt.toISOString(),
  }
  const authority: ServiceGigSnapshotPolicyAuthorityV2 = {
    environment: "test",
    pricingPolicy,
    pricingScope: {
      categoryKey: input.resolvedSchemaSnapshot.category.key,
      providerProfileId: input.providerProfileId,
    },
    releaseAuthority: input.releaseAuthority,
    policyAuthority: input.policyAuthority,
  }
  return {
    ...historical,
    snapshot: createServiceGigImmutableSnapshotV2(input, authority),
    disposition: {
      dispositionState: "ACTIVE",
      dispositionVersion: 1,
      submittedAt: FIXED_TIME,
      activatedAt: FIXED_TIME,
      lastActivatedAt: FIXED_TIME,
      rejectedAt: null,
      withdrawnAt: null,
      supersededAt: null,
      dispositionReasonCode: null,
    },
    retention: {
      ...TEST_RETENTION,
      retentionClass: "service-publication",
      retentionPolicyVersion: input.policyAuthority.retentionPolicyVersion,
    },
  }
}

describe("Service Gig persistence documents", () => {
  it("round-trips a strict versioned Service head", () => {
    const record = createServiceGigHeadRecord()
    const document = mapServiceGigHeadToDocument(record)

    expect(document.schemaVersion).toBe(1)
    expect(document._id).toBe(SERVICE_ID)
    expect(mapServiceGigHeadDocumentToRecord(document)).toEqual(record)
    expect(Object.prototype.hasOwnProperty.call(document, "serviceId")).toBe(
      false
    )
  })

  it("maps active prices only as BSON Int64 and accepts both signed bounds", () => {
    expect(fromBsonInt64(toBsonInt64(SIGNED_INT64_MIN))).toBe(SIGNED_INT64_MIN)
    expect(fromBsonInt64(toBsonInt64(SIGNED_INT64_MAX))).toBe(SIGNED_INT64_MAX)
    expect(() => toBsonInt64(SIGNED_INT64_MAX + BigInt(1))).toThrow()
    expect(() => fromBsonInt64(1250)).toThrow()
    expect(() => fromBsonInt64(Long.fromNumber(1250).toNumber())).toThrow()

    const active = createServiceGigHeadRecord({
      visibilityState: "ACTIVE",
      activePublicationId: PUBLICATION_ID,
      activeCategoryKey: "programming-tech.website-development",
      activeSkillIds: ["web-development"],
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: SIGNED_INT64_MAX,
      activePublishedAt: FIXED_TIME,
    })
    const document = mapServiceGigHeadToDocument(active)
    expect(Long.isLong(document.activeStartingPriceMinor)).toBe(true)
    expect(mapServiceGigHeadDocumentToRecord(document)).toEqual(active)
  })

  it("rejects impossible Service head publication lifecycle correlations", () => {
    const draftDocument = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord()
    )
    const moderationCaseId = "99999999-9999-4999-8999-999999999999"
    const pendingDocument = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord({
        pendingPublicationId: PUBLICATION_ID,
        pendingModerationCaseId: moderationCaseId,
        moderationSubmittedAt: FIXED_TIME,
      })
    )
    const activeDocument = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord({
        activePublicationId: PUBLICATION_ID,
        activeCategoryKey: "programming-tech.website-development",
        activeSkillIds: ["web-development"],
        activeCurrencyCode: "SAR",
        activeStartingPriceMinor: BigInt(1_250),
        activePublishedAt: FIXED_TIME,
      })
    )

    expect(mapServiceGigHeadDocumentToRecord(pendingDocument)).toMatchObject({
      draftState: "SUBMITTED",
      moderationState: "PENDING",
      lastPublicationRevision: 1,
    })
    expect(() =>
      mapServiceGigHeadDocumentToRecord({
        ...pendingDocument,
        draftState: "DRAFT",
      })
    ).toThrow("Service Gig pending publication state")
    expect(() =>
      mapServiceGigHeadDocumentToRecord({
        ...pendingDocument,
        lastPublicationRevision: 0,
      })
    ).toThrow("Service Gig pending publication state")
    expect(() =>
      mapServiceGigHeadDocumentToRecord({
        ...draftDocument,
        visibilityState: "ACTIVE",
      })
    ).toThrow("Service Gig active publication state")
    expect(() =>
      mapServiceGigHeadDocumentToRecord({
        ...activeDocument,
        visibilityState: "UNPUBLISHED",
      })
    ).toThrow("Service Gig active publication state")
    expect(() =>
      mapServiceGigHeadDocumentToRecord({
        ...activeDocument,
        lastPublicationRevision: 0,
      })
    ).toThrow("Service Gig active publication state")
    expect(() =>
      mapServiceGigHeadDocumentToRecord({
        ...draftDocument,
        lastPublicationRevision: -1,
      })
    ).toThrow("Service Gig lastPublicationRevision")
  })

  it("fails closed on unknown schema versions, unknown fields and noncanonical IDs", () => {
    const document = mapServiceGigHeadToDocument(createServiceGigHeadRecord())

    expect(() =>
      mapServiceGigHeadDocumentToRecord({ ...document, schemaVersion: 2 })
    ).toThrow()
    expect(() =>
      mapServiceGigHeadDocumentToRecord({ ...document, unexpected: true })
    ).toThrow()
    expect(() =>
      parseLowercaseUuid(
        "abcdefab-cdef-4abc-8abc-abcdefabcdef".toUpperCase(),
        "test ID"
      )
    ).toThrow()
  })

  it.each([
    "raw-idempotency-key-value",
    "A".repeat(64),
    `sha256:${"a".repeat(64)}`,
    "a".repeat(63),
    "buyer@example.com",
  ])("rejects non-digest create idempotency values: %s", (value) => {
    const serviceDocument = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord()
    )
    const briefDocument = mapClientBriefToDocument(createClientBriefRecord())

    expect(() =>
      mapServiceGigHeadDocumentToRecord({
        ...serviceDocument,
        createIdempotencyKeyDigest: value,
      })
    ).toThrow("Service Gig createIdempotencyKeyDigest")
    expect(() =>
      mapClientBriefDocumentToRecord({
        ...briefDocument,
        createIdempotencyKeyDigest: value,
      })
    ).toThrow("Client Brief createIdempotencyKeyDigest")
  })

  it("round-trips immutable publication content and rejects identity/hash drift", () => {
    const record = createServicePublicationRecord()
    const document = mapServicePublicationToDocument(record)

    expect(mapServicePublicationDocumentToRecord(document)).toEqual(record)
    expect(() =>
      mapServicePublicationDocumentToRecord({
        ...document,
        serviceId: "99999999-9999-4999-8999-999999999999",
      })
    ).toThrow()
    expect(() =>
      mapServicePublicationDocumentToRecord({
        ...document,
        snapshot: {
          ...document.snapshot,
          publicationSnapshotHash: `sha256:${"0".repeat(64)}`,
        },
      })
    ).toThrow()
  })

  it("reads strict publication schema v1/v2 without migration or hybrid acceptance", () => {
    const v1Record = createServicePublicationRecord()
    const v1Document = mapServicePublicationToDocument(v1Record)
    const v2Record = createServicePublicationRecordV2()
    const v2Document = mapServicePublicationV2ToDocument(v2Record)

    expect(v1Document.schemaVersion).toBe(1)
    expect(mapServicePublicationDocumentToRecord(v1Document)).toEqual(v1Record)
    expect(v2Document.schemaVersion).toBe(2)
    expect(mapServicePublicationDocumentV2ToRecord(v2Document)).toEqual(
      v2Record
    )
    expect(mapPersistedServicePublicationDocumentToRecord(v1Document)).toEqual(
      v1Record
    )
    expect(mapPersistedServicePublicationDocumentToRecord(v2Document)).toEqual(
      v2Record
    )

    expect(() => mapServicePublicationDocumentToRecord(v2Document)).toThrow()
    expect(() => mapServicePublicationDocumentV2ToRecord(v1Document)).toThrow()
    expect(() =>
      mapPersistedServicePublicationDocumentToRecord({
        ...v2Document,
        schemaVersion: 3,
      })
    ).toThrow("Service publication schemaVersion")
    expect(() =>
      mapPersistedServicePublicationDocumentToRecord({
        ...v1Document,
        schemaVersion: 2,
      })
    ).toThrow("Service publication immutable snapshot")
    expect(() =>
      mapPersistedServicePublicationDocumentToRecord({
        ...v2Document,
        schemaVersion: 1,
      })
    ).toThrow("Service publication immutable snapshot")
    expect(() =>
      mapServicePublicationDocumentV2ToRecord({
        ...v2Document,
        unexpectedStoredReady: true,
      })
    ).toThrow("Service publication document is invalid")
    expect(() =>
      mapServicePublicationDocumentV2ToRecord({
        ...v2Document,
        snapshot: {
          ...v2Document.snapshot,
          publicationSnapshotHash: `sha256:${"0".repeat(64)}`,
        },
      })
    ).toThrow("Service publication immutable snapshot")
  })

  it("reads persisted publication v1/v2 through every repository read shape and rejects unknown versions", async () => {
    const v1Record = createServicePublicationRecord()
    const v1Document = mapServicePublicationToDocument(v1Record)
    const v2Record = createServicePublicationRecordV2()
    const v2Document = mapServicePublicationV2ToDocument(v2Record)
    const unknownDocument = { ...v2Document, schemaVersion: 3 }
    const hybridDocument = { ...v1Document, schemaVersion: 2 }
    const findOne = vi
      .fn()
      .mockResolvedValueOnce(v1Document)
      .mockResolvedValueOnce(v2Document)
      .mockResolvedValueOnce(unknownDocument)
      .mockResolvedValueOnce(hybridDocument)
    const cursor = {
      sort: vi.fn().mockReturnThis(),
      hint: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      toArray: vi
        .fn()
        .mockResolvedValueOnce([v1Document, v2Document])
        .mockResolvedValueOnce([v2Document]),
    }
    const find = vi.fn().mockReturnValue(cursor)
    const repository = new ServicePublicationRepository({
      db: { collection: () => ({ findOne, find }) } as unknown as Db,
    })
    const readSession = Object.freeze({}) as ClientSession
    const repositoryContext: RepositoryContext = Object.freeze({
      requestId: "request-publication-read-v2",
      correlationId: "correlation-publication-read-v2",
      actorUserId: v1Record.ownerUserId,
      securityVersion: 1,
      session: readSession,
    })
    const identity = {
      ownerUserId: v1Record.ownerUserId,
      serviceId: v1Record.serviceId,
    }

    await expect(
      repository.findOwnedByServiceAndPublication(repositoryContext, {
        ...identity,
        publicationId: v1Record.publicationId,
      })
    ).resolves.toEqual({ ok: true, value: v1Record })
    await expect(
      repository.findOwnedByServiceAndRevision(repositoryContext, {
        ...identity,
        revision: v2Record.revision,
      })
    ).resolves.toEqual({ ok: true, value: v2Record })
    await expect(
      repository.listOwnerHistory(repositoryContext, identity)
    ).resolves.toEqual({ ok: true, value: [v1Record, v2Record] })
    await expect(
      repository.findOwnedByDisposition(repositoryContext, {
        ...identity,
        disposition: "ACTIVE",
      })
    ).resolves.toEqual({ ok: true, value: [v2Record] })
    await expect(
      repository.findOwnedByServiceAndPublication(repositoryContext, {
        ...identity,
        publicationId: v2Record.publicationId,
      })
    ).resolves.toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: "Service publication read unavailable",
    })
    await expect(
      repository.findOwnedByServiceAndPublication(repositoryContext, {
        ...identity,
        publicationId: v1Record.publicationId,
      })
    ).resolves.toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: "Service publication read unavailable",
    })
    for (const call of [...findOne.mock.calls, ...find.mock.calls]) {
      expect(call[1]).toMatchObject({
        projection: SERVICE_PUBLICATION_READ_PROJECTION,
        session: readSession,
      })
    }
  })

  it("keeps publication inserts and transitions pinned to schema v1", async () => {
    const v2Record = createServicePublicationRecordV2()
    const v2Document = mapServicePublicationV2ToDocument(v2Record)
    const insertOne = vi.fn().mockResolvedValue({
      acknowledged: true,
      insertedId: v2Record.publicationId,
    })
    const findOneAndUpdate = vi.fn(
      async (filter: Readonly<{ schemaVersion?: number }>) =>
        filter.schemaVersion === v2Document.schemaVersion ? v2Document : null
    )
    const repository = new ServicePublicationRepository({
      db: {
        collection: () => ({ findOneAndUpdate, insertOne }),
      } as unknown as Db,
    })
    const session = Object.freeze({
      inTransaction: () => true,
    }) as unknown as ClientSession
    const transactionContext: TransactionalRepositoryContext = Object.freeze({
      requestId: "request-publication-transition-v1",
      correlationId: "correlation-publication-transition-v1",
      actorUserId: v2Record.ownerUserId,
      securityVersion: 1,
      session,
      transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    })

    await expect(
      repository.insertPublication(
        transactionContext,
        createServicePublicationRecord()
      )
    ).resolves.toMatchObject({ ok: true })
    expect(insertOne).toHaveBeenCalledOnce()
    expect(insertOne.mock.calls[0]?.[0]).toMatchObject({ schemaVersion: 1 })

    await expect(
      repository.transitionDispositionCas(transactionContext, {
        serviceId: v2Record.serviceId,
        publicationId: v2Record.publicationId,
        ownerUserId: v2Record.ownerUserId,
        providerProfileId: v2Record.providerProfileId,
        from: "PENDING_MODERATION",
        expectedDispositionVersion: 1,
        to: "ACTIVE",
        reasonCode: "moderation-approved",
        transitionAt: v2Record.createdAt,
      })
    ).resolves.toEqual({
      ok: false,
      code: "VERSION_CONFLICT",
      message: "Service publication disposition conflict",
    })
    expect(findOneAndUpdate).toHaveBeenCalledOnce()
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toMatchObject({
      schemaVersion: 1,
    })
  })

  it("rejects normalization-equivalent raw publication snapshot drift", () => {
    const document = mapServicePublicationToDocument(
      createServicePublicationRecord()
    )
    const snapshot = document.snapshot.snapshot

    expect(() =>
      mapServicePublicationDocumentToRecord({
        ...document,
        snapshot: {
          ...document.snapshot,
          snapshot: {
            ...snapshot,
            content: {
              ...snapshot.content,
              title: ` ${snapshot.content.title} `,
            },
          },
        },
      })
    ).toThrow("Service publication snapshot canonical form")

    const lfDescription = snapshot.content.description.replace(
      " website with ",
      " website\nwith "
    )
    const lfSnapshot = {
      ...snapshot,
      content: { ...snapshot.content, description: lfDescription },
    }
    const lfDocument = {
      ...document,
      snapshot: {
        ...document.snapshot,
        publicationSnapshotHash: hashCanonicalJson({
          ...lfSnapshot,
          resolvedSchemaSnapshotHash:
            document.snapshot.resolvedSchemaSnapshotHash,
        }),
        snapshot: lfSnapshot,
      },
    }
    expect(
      mapServicePublicationDocumentToRecord(lfDocument).snapshot.snapshot
        .content.description
    ).toBe(lfDescription)
    expect(() =>
      mapServicePublicationDocumentToRecord({
        ...lfDocument,
        snapshot: {
          ...lfDocument.snapshot,
          snapshot: {
            ...lfSnapshot,
            content: {
              ...lfSnapshot.content,
              description: lfDescription.replace("\n", "\r\n"),
            },
          },
        },
      })
    ).toThrow("Service publication snapshot canonical form")
  })

  it("rejects rehashed publication money that disagrees with content", () => {
    const document = mapServicePublicationToDocument(
      createServicePublicationRecord()
    )
    const firstMoney = document.snapshot.snapshot.normalizedMoney[0]!
    const driftedSnapshot = {
      ...document.snapshot.snapshot,
      normalizedMoney: [
        {
          ...firstMoney,
          amountMinor: (BigInt(firstMoney.amountMinor) + BigInt(1)).toString(),
        },
        ...document.snapshot.snapshot.normalizedMoney.slice(1),
      ],
    }
    const publicationSnapshotHash = hashCanonicalJson({
      ...driftedSnapshot,
      resolvedSchemaSnapshotHash: document.snapshot.resolvedSchemaSnapshotHash,
    })

    expect(() =>
      mapServicePublicationDocumentToRecord({
        ...document,
        snapshot: {
          ...document.snapshot,
          publicationSnapshotHash,
          snapshot: driftedSnapshot,
        },
      })
    ).toThrow("Service publication normalized money")
  })

  it("maps public candidates through a strict schema-versioned projection", () => {
    const candidate = {
      _id: SERVICE_ID,
      schemaVersion: 1,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      activePublicationId: PUBLICATION_ID,
      activeCategoryKey: "programming-tech.website-development",
      activeSkillIds: ["web-development"],
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: Long.fromString("1250"),
      activePublishedAt: FIXED_TIME,
    }

    expect(mapServiceGigPublicCandidateDocument(candidate)).toEqual({
      serviceId: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      activePublicationId: PUBLICATION_ID,
      activeCategoryKey: "programming-tech.website-development",
      activeSkillIds: ["web-development"],
      activeCurrencyCode: "SAR",
      activeStartingPriceMinor: BigInt(1250),
      activePublishedAt: FIXED_TIME,
    })
    expect(() =>
      mapServiceGigPublicCandidateDocument({ ...candidate, schemaVersion: 2 })
    ).toThrow()
    expect(() =>
      mapServiceGigPublicCandidateDocument({ ...candidate, unexpected: true })
    ).toThrow()
    expect(() =>
      mapServiceGigPublicCandidateDocument({
        ...candidate,
        activeSkillIds: ["web-development", "web-development"],
      })
    ).toThrow()
  })

  it("round-trips Client Brief heads and immutable submissions deterministically", () => {
    const brief = createClientBriefRecord()
    const briefDocument = mapClientBriefToDocument(brief)
    expect(mapClientBriefDocumentToRecord(briefDocument)).toEqual(brief)

    const submission = createClientBriefSubmissionRecord()
    const submissionDocument = mapClientBriefSubmissionToDocument(submission)
    expect(
      mapClientBriefSubmissionDocumentToRecord(submissionDocument)
    ).toEqual(submission)
    expect(() =>
      mapClientBriefSubmissionDocumentToRecord({
        ...submissionDocument,
        submissionSnapshotHash: `sha256:${"f".repeat(64)}`,
      })
    ).toThrow()
    expect(() =>
      mapClientBriefDocumentToRecord({
        ...briefDocument,
        answers: [],
        extra: 1,
      })
    ).toThrow()
  })

  it("round-trips canonical multiline Client Brief answers in heads and submissions", () => {
    const answers = Object.freeze([
      Object.freeze({
        definitionKey: "project-goals",
        value: Object.freeze({
          kind: "text" as const,
          value:
            "Launch the new service site\nInclude accessible account flows",
        }),
      }),
    ])
    const brief = createClientBriefRecord({ answers })
    expect(
      mapClientBriefDocumentToRecord(mapClientBriefToDocument(brief)).answers
    ).toEqual(answers)

    const submissionCandidate = {
      ...createClientBriefSubmissionRecord(),
      answers,
    }
    const {
      submissionSnapshotHash: ignoredHash,
      retention: ignoredRetention,
      createdAt: ignoredCreatedAt,
      ...submissionHashInput
    } = submissionCandidate
    void ignoredHash
    void ignoredRetention
    void ignoredCreatedAt
    const submission = {
      ...submissionCandidate,
      submissionSnapshotHash:
        calculateClientBriefSubmissionHash(submissionHashInput),
    }
    expect(
      mapClientBriefSubmissionDocumentToRecord(
        mapClientBriefSubmissionToDocument(submission)
      ).answers
    ).toEqual(answers)
  })

  it("allows incomplete mutable Brief drafts but requires complete submissions", () => {
    const draft = createClientBriefRecord({ answers: [] })
    expect(
      mapClientBriefDocumentToRecord(mapClientBriefToDocument(draft))
    ).toEqual(draft)
    expect(() =>
      parseClientBriefAnswers(
        [],
        draft.briefSchemaSnapshot,
        "Client Brief submission answers",
        { requireRequiredFields: true }
      )
    ).toThrow()
  })

  it.each([
    "<script>alert(1)</script>",
    "javascript:alert(1)",
    "safe\u202Eunsafe",
    "\uFF37\uFF45\uFF42",
    "safe\tunsafe",
    "safe\runsafe",
    "safe\u0000unsafe",
    "safe\u0085unsafe",
  ])("rejects unsafe or noncanonical Client Brief answer text: %s", (value) => {
    const brief = createClientBriefRecord()
    expect(() =>
      mapClientBriefToDocument({
        ...brief,
        answers: [
          {
            definitionKey: "project-goals",
            value: { kind: "text", value },
          },
        ],
      })
    ).toThrow()
  })
})
