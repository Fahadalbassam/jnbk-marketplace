import {
  MongoServerError,
  type ClientSession,
  type Db,
  type MongoClient,
} from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { ClientBriefRepository } from "@/lib/db/repositories/client-brief.repository"
import { mapClientBriefToDocument } from "@/lib/db/repositories/client-brief-document"
import { mapServiceGigHeadToDocument } from "@/lib/db/repositories/service-gig-document"
import {
  ServiceModerationCaseRepository,
  type ServicePublicationReviewAuthority,
} from "@/lib/db/repositories/service-gig-governance.repository"
import { ServiceGigRepository } from "@/lib/db/repositories/service-gig.repository"
import {
  classifyServiceGigTransactionFailure,
  runServiceGigTransaction,
} from "@/lib/db/repositories/service-gig-transaction"
import {
  parseServicePublicationFenceDocument,
  SERVICE_PUBLICATION_FENCE_PROJECTION,
} from "@/lib/db/repositories/service-publication-fence-document"
import { ServicePublicationFenceRepository } from "@/lib/db/repositories/service-publication-fence.repository"
import { ServicePublicationRepository } from "@/lib/db/repositories/service-publication.repository"
import type {
  RepositoryContext,
  TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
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
  createServiceGigHeadRecord,
  createServicePublicationRecord,
  createServicePublicationRecordV2,
} from "@/tests/unit/db/service-gig-test-fixtures"

const session = Object.freeze({
  marker: "test-session",
  inTransaction: () => true,
}) as unknown as ClientSession
const baseContext: RepositoryContext = Object.freeze({
  requestId: "request-1",
  correlationId: "correlation-1",
  actorUserId: OWNER_ID,
  securityVersion: 1,
})
const transactionContext: TransactionalRepositoryContext = Object.freeze({
  ...baseContext,
  session,
  transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
})
const MODERATION_CASE_ID = "99999999-9999-4999-8999-999999999999"
const ROLLBACK_CASE_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const CURRENT_PUBLICATION_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"

function fakeDb(collection: object): Db {
  return { collection: () => collection } as unknown as Db
}

function mongoError(code: number): MongoServerError {
  const error = new MongoServerError({
    message: "injected Service mutation failure",
  })
  error.code = code
  return error
}

function activePublication(publicationId = PUBLICATION_ID, revision = 1) {
  return createServicePublicationRecord({
    publicationId,
    revision,
    sourceDraftVersion: revision,
    disposition: {
      dispositionState: "ACTIVE",
      dispositionVersion: 2,
      submittedAt: FIXED_TIME,
      activatedAt: FIXED_TIME,
      lastActivatedAt: FIXED_TIME,
      rejectedAt: null,
      withdrawnAt: null,
      supersededAt: null,
      dispositionReasonCode: "moderation-approved",
    },
  })
}

function supersededPublication() {
  return createServicePublicationRecord({
    disposition: {
      dispositionState: "SUPERSEDED",
      dispositionVersion: 3,
      submittedAt: FIXED_TIME,
      activatedAt: FIXED_TIME,
      lastActivatedAt: FIXED_TIME,
      rejectedAt: null,
      withdrawnAt: null,
      supersededAt: FIXED_TIME,
      dispositionReasonCode: "replacement-activated",
    },
  })
}

describe("Service Gig repository boundaries", () => {
  it("strictly parses the exact service publication fence document", () => {
    const updatedAt = new Date(FIXED_TIME)
    const valid = {
      _id: PROVIDER_ID,
      schemaVersion: 1,
      epoch: 1,
      updatedAt,
    }

    const parsed = parseServicePublicationFenceDocument(valid)
    expect(parsed).toEqual(valid)
    expect(parsed.updatedAt).not.toBe(updatedAt)
    expect(Object.isFrozen(parsed)).toBe(true)

    for (const invalid of [
      { ...valid, extra: true },
      { ...valid, schemaVersion: 2 },
      { ...valid, epoch: 0 },
      { ...valid, epoch: Number.MAX_SAFE_INTEGER + 1 },
      { ...valid, epoch: 1.5 },
      { ...valid, updatedAt: new Date(Number.NaN) },
      { ...valid, updatedAt: FIXED_TIME.toISOString() },
      { ...valid, _id: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" },
      {
        _id: valid._id,
        schemaVersion: valid.schemaVersion,
        epoch: valid.epoch,
      },
      { value: valid },
    ]) {
      expect(() => parseServicePublicationFenceDocument(invalid)).toThrow()
    }
  })

  it("advances the provider fence with the sole _id filter and exact transaction options", async () => {
    const returned = {
      _id: PROVIDER_ID,
      schemaVersion: 1 as const,
      epoch: 7,
      updatedAt: FIXED_TIME,
    }
    const findOneAndUpdate = vi.fn().mockResolvedValue(returned)
    const repository = new ServicePublicationFenceRepository({
      db: fakeDb({ findOneAndUpdate }),
    })

    const result = await repository.advanceProviderFence(transactionContext, {
      providerProfileId: PROVIDER_ID,
      updatedAt: FIXED_TIME,
    })

    expect(result).toEqual({ ok: true, value: returned })
    expect(findOneAndUpdate).toHaveBeenCalledOnce()
    const [filter, update, options] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toEqual({ _id: PROVIDER_ID })
    expect(Object.keys(filter)).toEqual(["_id"])
    expect(update).toEqual({
      $setOnInsert: { schemaVersion: 1 },
      $inc: { epoch: 1 },
      $set: { updatedAt: FIXED_TIME },
    })
    expect(options).toEqual({
      projection: SERVICE_PUBLICATION_FENCE_PROJECTION,
      upsert: true,
      returnDocument: "after",
      session,
    })
  })

  it("serializes racing advances for one provider into distinct monotonic epochs", async () => {
    const firstSession = Object.freeze({
      marker: "fence-race-first-session",
      inTransaction: () => true,
    }) as unknown as ClientSession
    const secondSession = Object.freeze({
      marker: "fence-race-second-session",
      inTransaction: () => true,
    }) as unknown as ClientSession
    const firstContext: TransactionalRepositoryContext = Object.freeze({
      ...baseContext,
      session: firstSession,
      transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    })
    const secondContext: TransactionalRepositoryContext = Object.freeze({
      ...baseContext,
      session: secondSession,
      transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    })
    let epoch = 0
    let activeCalls = 0
    let maximumConcurrentCalls = 0
    let tail = Promise.resolve()
    const findOneAndUpdate = vi.fn().mockImplementation(async () => {
      const previous = tail
      let release!: () => void
      tail = new Promise<void>((resolve) => {
        release = resolve
      })
      activeCalls += 1
      maximumConcurrentCalls = Math.max(maximumConcurrentCalls, activeCalls)
      await previous
      try {
        epoch += 1
        return {
          _id: PROVIDER_ID,
          schemaVersion: 1,
          epoch,
          updatedAt: FIXED_TIME,
        }
      } finally {
        activeCalls -= 1
        release()
      }
    })
    const repository = new ServicePublicationFenceRepository({
      db: fakeDb({ findOneAndUpdate }),
    })

    let timeoutHandle: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_resolve, reject) => {
      timeoutHandle = setTimeout(
        () =>
          reject(new Error("provider fence race exceeded its bounded wait")),
        1_000
      )
    })
    const results = await Promise.race([
      Promise.all([
        repository.advanceProviderFence(firstContext, {
          providerProfileId: PROVIDER_ID,
          updatedAt: FIXED_TIME,
        }),
        repository.advanceProviderFence(secondContext, {
          providerProfileId: PROVIDER_ID,
          updatedAt: FIXED_TIME,
        }),
      ]),
      timeout,
    ]).finally(() => {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle)
      }
    })

    expect(maximumConcurrentCalls).toBe(2)
    expect(findOneAndUpdate).toHaveBeenCalledTimes(2)
    expect(
      results.map((result) => (result.ok ? result.value.epoch : null))
    ).toEqual([1, 2])
    const observedSessions = []
    for (const call of findOneAndUpdate.mock.calls) {
      const [filter, , options] = call
      expect(filter).toEqual({ _id: PROVIDER_ID })
      observedSessions.push(options?.session)
    }
    expect(observedSessions).toEqual([firstSession, secondSession])
    expect(firstSession).not.toBe(secondSession)
  })

  it("requires a live transaction and a current attempt identity before fencing", async () => {
    const findOneAndUpdate = vi.fn()
    const repository = new ServicePublicationFenceRepository({
      db: fakeDb({ findOneAndUpdate }),
    })
    const input = {
      providerProfileId: PROVIDER_ID,
      updatedAt: FIXED_TIME,
    }

    await expect(
      repository.advanceProviderFence(
        baseContext as TransactionalRepositoryContext,
        input
      )
    ).rejects.toThrow("transaction session")
    await expect(
      repository.advanceProviderFence(
        {
          ...transactionContext,
          session: {
            inTransaction: () => false,
          } as unknown as ClientSession,
        },
        input
      )
    ).rejects.toThrow("transaction session")
    await expect(
      repository.advanceProviderFence(
        {
          ...baseContext,
          session,
        } as TransactionalRepositoryContext,
        input
      )
    ).rejects.toThrow("transaction attempt")
    expect(findOneAndUpdate).not.toHaveBeenCalled()
  })

  it("rejects invalid inputs and malformed post-write results without a fallback", async () => {
    const valid = {
      _id: PROVIDER_ID,
      schemaVersion: 1,
      epoch: 1,
      updatedAt: FIXED_TIME,
    }
    const malformedResults = [
      null,
      { value: valid },
      { ...valid, extra: true },
      { ...valid, _id: SERVICE_ID },
      { ...valid, epoch: 0 },
      { ...valid, epoch: Number.MAX_SAFE_INTEGER + 1 },
      { ...valid, updatedAt: new Date(FIXED_TIME.getTime() + 1) },
    ]
    const findOneAndUpdate = vi.fn()
    for (const malformed of malformedResults) {
      findOneAndUpdate.mockResolvedValueOnce(malformed)
    }
    const repository = new ServicePublicationFenceRepository({
      db: fakeDb({ findOneAndUpdate }),
    })

    const invalidInput = await repository.advanceProviderFence(
      transactionContext,
      {
        providerProfileId: "not-a-provider-id",
        updatedAt: FIXED_TIME,
      }
    )
    expect(invalidInput).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(findOneAndUpdate).not.toHaveBeenCalled()

    for (let index = 0; index < malformedResults.length; index += 1) {
      const result = await repository.advanceProviderFence(transactionContext, {
        providerProfileId: PROVIDER_ID,
        updatedAt: FIXED_TIME,
      })
      expect(result).toMatchObject({ ok: false, code: "UNCERTAIN_WRITE" })
      expect(findOneAndUpdate).toHaveBeenCalledTimes(index + 1)
    }
    expect(findOneAndUpdate).toHaveBeenCalledTimes(malformedResults.length)
  })

  it("rethrows Mongo transaction labels and maps no ordinary error to success", async () => {
    for (const label of [
      "TransientTransactionError",
      "UnknownTransactionCommitResult",
    ]) {
      const labeled = {
        hasErrorLabel: (candidate: string) => candidate === label,
      }
      const findOneAndUpdate = vi.fn().mockRejectedValue(labeled)
      const repository = new ServicePublicationFenceRepository({
        db: fakeDb({ findOneAndUpdate }),
      })

      await expect(
        repository.advanceProviderFence(transactionContext, {
          providerProfileId: PROVIDER_ID,
          updatedAt: FIXED_TIME,
        })
      ).rejects.toBe(labeled)
      expect(findOneAndUpdate).toHaveBeenCalledOnce()
    }

    const findOneAndUpdate = vi
      .fn()
      .mockRejectedValue(new Error("synthetic fence failure"))
    const repository = new ServicePublicationFenceRepository({
      db: fakeDb({ findOneAndUpdate }),
    })
    await expect(
      repository.advanceProviderFence(transactionContext, {
        providerProfileId: PROVIDER_ID,
        updatedAt: FIXED_TIME,
      })
    ).resolves.toMatchObject({ ok: false, code: "UNAVAILABLE" })
    expect(findOneAndUpdate).toHaveBeenCalledOnce()
  })

  it("requires and propagates a supplied transaction session on inserts", async () => {
    const insertOne = vi.fn().mockResolvedValue({
      acknowledged: true,
      insertedId: SERVICE_ID,
    })
    const repository = new ServiceGigRepository({
      db: fakeDb({ insertOne }),
      now: () => FIXED_TIME,
    })
    const {
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      version: _version,
      ...validInput
    } = createServiceGigHeadRecord()
    void _createdAt
    void _updatedAt
    void _version

    await expect(
      repository.insertDraft(
        baseContext as TransactionalRepositoryContext,
        validInput
      )
    ).rejects.toThrow("transaction session")

    const result = await repository.insertDraft(transactionContext, validInput)
    expect(result.ok).toBe(true)
    expect(insertOne).toHaveBeenCalledOnce()
    expect(insertOne.mock.calls[0]?.[1]).toEqual({ session })
  })

  it("uses the exact owner/state/version CAS filter and increments once", async () => {
    const readiness = {
      sourceDraftVersion: 1,
      contentHash: `sha256:${"1".repeat(64)}` as const,
      dependencyHash: `sha256:${"2".repeat(64)}` as const,
      issues: [],
      checkedAt: FIXED_TIME,
    }
    const returned = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord({
        readinessState: "READY",
        readiness,
        version: 2,
      })
    )
    const findOneAndUpdate = vi.fn().mockResolvedValue(returned)
    const repository = new ServiceGigRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    const result = await repository.recordReadinessCas(transactionContext, {
      scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
      serviceId: SERVICE_ID,
      expectedVersion: 1,
      allowedDraftStates: ["DRAFT"],
      readinessState: "READY",
      readiness,
    })

    expect(result.ok).toBe(true)
    const [filter, update, options] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toEqual({
      _id: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      draftState: { $in: ["DRAFT"] },
      version: 1,
      pendingPublicationId: null,
      deletionState: "active",
      deletedAt: null,
    })
    expect(update.$inc).toEqual({ version: 1 })
    expect(options.session).toBe(session)
  })

  it("refreshes the Service draft retention deadline in the same content CAS", async () => {
    const current = createServiceGigHeadRecord()
    const nextPurgeAfter = new Date("2026-09-20T08:00:00.000Z")
    const retention = Object.freeze({
      ...TEST_RETENTION,
      retentionClass: "service-gig-draft",
      retentionPolicyVersion: "service-retention-2026-08-20-approved",
      purgeAfter: nextPurgeAfter,
    })
    const returned = mapServiceGigHeadToDocument(
      createServiceGigHeadRecord({
        content: current.content,
        retention,
        version: 2,
      })
    )
    const findOne = vi
      .fn()
      .mockResolvedValue(mapServiceGigHeadToDocument(current))
    const findOneAndUpdate = vi.fn().mockResolvedValue(returned)
    const repository = new ServiceGigRepository({
      db: fakeDb({ findOne, findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    const result = await repository.replaceOwnedContentCas(transactionContext, {
      scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
      serviceId: SERVICE_ID,
      expectedVersion: 1,
      allowedDraftStates: ["DRAFT", "REJECTED"],
      nextReadinessState: "INCOMPLETE",
      content: current.content,
      retention,
    })

    expect(result.ok).toBe(true)
    const [filter, update, options] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toMatchObject({
      _id: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      draftState: { $in: ["DRAFT", "REJECTED"] },
      version: 1,
      deletionState: "active",
      deletedAt: null,
    })
    expect(update.$set).toMatchObject({
      deletionState: "active",
      deletedAt: null,
      retentionClass: "service-gig-draft",
      retentionPolicyVersion: "service-retention-2026-08-20-approved",
      legalHold: retention.legalHold,
      purgeAfter: nextPurgeAfter,
      updatedAt: FIXED_TIME,
    })
    expect(update.$inc).toEqual({ version: 1 })
    expect(options.session).toBe(session)
  })

  it("classifies foreign and absent Service mutation targets identically", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const findOne = vi.fn().mockResolvedValue(null)
    const repository = new ServiceGigRepository({
      db: fakeDb({ findOneAndUpdate, findOne }),
      now: () => FIXED_TIME,
    })

    const result = await repository.transitionVisibilityByOwnerCas(
      transactionContext,
      {
        scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
        serviceId: SERVICE_ID,
        expectedVersion: 4,
        from: "ACTIVE",
        to: "PAUSED",
        expectedActivePublicationId: PUBLICATION_ID,
      }
    )

    expect(result).toEqual({
      ok: false,
      code: "NOT_FOUND",
      message: "Service Gig was not found",
    })
    expect(findOne.mock.calls[0]?.[0]).toMatchObject({
      _id: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
    })
  })

  it.each([
    ["duplicate", mongoError(11000), "STATE_CONFLICT"],
    ["document validation", mongoError(121), "VALIDATION_FAILED"],
    ["driver availability", new Error("injected unavailable"), "UNAVAILABLE"],
  ] as const)(
    "bounds %s failures from every shared Service CAS write",
    async (_label, error, expectedCode) => {
      const findOneAndUpdate = vi.fn().mockRejectedValue(error)
      const repository = new ServiceGigRepository({
        db: fakeDb({ findOneAndUpdate }),
        now: () => FIXED_TIME,
      })

      const result = await repository.recordReadinessCas(transactionContext, {
        scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
        serviceId: SERVICE_ID,
        expectedVersion: 1,
        allowedDraftStates: ["DRAFT"],
        readinessState: "READY",
        readiness: {
          sourceDraftVersion: 1,
          contentHash: `sha256:${"1".repeat(64)}`,
          dependencyHash: `sha256:${"2".repeat(64)}`,
          issues: [],
          checkedAt: FIXED_TIME,
        },
      })

      expect(result).toMatchObject({ ok: false, code: expectedCode })
    }
  )

  it("bounds the owner mutation-miss classification read", async () => {
    const repository = new ServiceGigRepository({
      db: fakeDb({
        findOneAndUpdate: vi.fn().mockResolvedValue(null),
        findOne: vi.fn().mockRejectedValue(new Error("injected unavailable")),
      }),
      now: () => FIXED_TIME,
    })

    const result = await repository.transitionVisibilityByOwnerCas(
      transactionContext,
      {
        scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
        serviceId: SERVICE_ID,
        expectedVersion: 4,
        from: "ACTIVE",
        to: "PAUSED",
        expectedActivePublicationId: PUBLICATION_ID,
      }
    )

    expect(result).toEqual({
      ok: false,
      code: "UNAVAILABLE",
      message: "Service Gig mutation classification unavailable",
    })
  })

  it("keeps publication content insert-only and closes disposition transitions", async () => {
    const insertOne = vi.fn().mockResolvedValue({
      acknowledged: true,
      insertedId: PUBLICATION_ID,
    })
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const repository = new ServicePublicationRepository({
      db: fakeDb({ insertOne, findOneAndUpdate }),
    })

    expect(
      Object.getOwnPropertyNames(ServicePublicationRepository.prototype)
    ).toEqual(
      expect.not.arrayContaining(["update", "patch", "replace", "delete"])
    )
    const inserted = await repository.insertPublication(
      transactionContext,
      createServicePublicationRecord()
    )
    expect(inserted.ok).toBe(true)
    expect(insertOne.mock.calls[0]?.[1]).toEqual({ session })

    const invalid = await repository.transitionDispositionCas(
      transactionContext,
      {
        serviceId: SERVICE_ID,
        publicationId: PUBLICATION_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        from: "REJECTED",
        expectedDispositionVersion: 2,
        to: "ACTIVE",
        reasonCode: null,
        transitionAt: FIXED_TIME,
      }
    )
    expect(invalid).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(findOneAndUpdate).not.toHaveBeenCalled()

    const missingApprovalReason = await repository.transitionDispositionCas(
      transactionContext,
      {
        serviceId: SERVICE_ID,
        publicationId: PUBLICATION_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        from: "PENDING_MODERATION",
        expectedDispositionVersion: 1,
        to: "ACTIVE",
        reasonCode: null,
        transitionAt: FIXED_TIME,
      }
    )
    expect(missingApprovalReason).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    await expect(
      repository.transitionDispositionCas(transactionContext, {
        serviceId: SERVICE_ID,
        publicationId: PUBLICATION_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        from: "PENDING_MODERATION",
        expectedDispositionVersion: 1,
        to: "ACTIVE",
        reasonCode: "Not Canonical",
        transitionAt: FIXED_TIME,
      })
    ).rejects.toThrow()
    expect(findOneAndUpdate).not.toHaveBeenCalled()

    const conflict = await repository.transitionDispositionCas(
      transactionContext,
      {
        serviceId: SERVICE_ID,
        publicationId: PUBLICATION_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        from: "PENDING_MODERATION",
        expectedDispositionVersion: 1,
        to: "ACTIVE",
        reasonCode: "moderation-approved",
        transitionAt: FIXED_TIME,
      }
    )
    expect(conflict).toMatchObject({ ok: false, code: "VERSION_CONFLICT" })
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toMatchObject({
      _id: PUBLICATION_ID,
      serviceId: SERVICE_ID,
      dispositionState: "PENDING_MODERATION",
      dispositionVersion: 1,
      deletionState: "active",
      deletedAt: null,
    })
  })

  it("mints review authority only from an exact decision CAS in the same session", async () => {
    const decisionUpdate = vi
      .fn()
      .mockImplementation(
        (_filter: unknown, update: { $set: { decisionCode: string } }) => ({
          _id: MODERATION_CASE_ID,
          targetId: PUBLICATION_ID,
          serviceId: SERVICE_ID,
          state: "actioned",
          openTargetSlot: null,
          decisionCode: update.$set.decisionCode,
          decisionActorUserId: OWNER_ID,
          version: 8,
        })
      )
    const moderationRepository = new ServiceModerationCaseRepository({
      db: fakeDb({ findOneAndUpdate: decisionUpdate }),
      now: () => FIXED_TIME,
    })
    const mismatchedReviewer =
      await moderationRepository.decidePublicationReviewCas(
        transactionContext,
        {
          caseId: MODERATION_CASE_ID,
          publicationId: PUBLICATION_ID,
          serviceId: SERVICE_ID,
          reviewerUserId: BUYER_ID,
          expectedVersion: 7,
          expectedState: "in_review",
          decision: "APPROVE",
          reasonCode: "content-approved",
        }
      )
    expect(mismatchedReviewer).toMatchObject({ ok: false, code: "FORBIDDEN" })
    expect(decisionUpdate).not.toHaveBeenCalled()

    const approved = await moderationRepository.decidePublicationReviewCas(
      transactionContext,
      {
        caseId: MODERATION_CASE_ID,
        publicationId: PUBLICATION_ID,
        serviceId: SERVICE_ID,
        reviewerUserId: OWNER_ID,
        expectedVersion: 7,
        expectedState: "in_review",
        decision: "APPROVE",
        reasonCode: "content-approved",
      }
    )
    expect(approved.ok).toBe(true)
    if (!approved.ok) throw new Error("Expected review authority")
    expect(approved.value).toMatchObject({
      caseId: MODERATION_CASE_ID,
      publicationId: PUBLICATION_ID,
      serviceId: SERVICE_ID,
      reviewerUserId: OWNER_ID,
      sourceCaseState: "in_review",
      caseState: "actioned",
      caseVersion: 8,
      decision: "APPROVE",
    })
    const [decisionFilter, decisionMutation, decisionOptions] =
      decisionUpdate.mock.calls[0] ?? []
    expect(decisionFilter).toEqual({
      _id: MODERATION_CASE_ID,
      targetType: "service_publication",
      targetId: PUBLICATION_ID,
      serviceId: SERVICE_ID,
      purpose: "publication_review",
      state: "in_review",
      openTargetSlot: "active",
      assigneeUserId: OWNER_ID,
      version: 7,
      deletionState: "active",
      deletedAt: null,
    })
    expect(decisionMutation).toMatchObject({
      $set: {
        state: "actioned",
        openTargetSlot: null,
        decisionCode: "APPROVE",
        decisionActorUserId: OWNER_ID,
      },
      $inc: { version: 1 },
    })
    expect(decisionOptions.session).toBe(session)

    const activationUpdate = vi.fn().mockResolvedValue(null)
    const serviceRepository = new ServiceGigRepository({
      db: fakeDb({ findOneAndUpdate: activationUpdate }),
      now: () => FIXED_TIME,
    })
    const activationInput = {
      serviceId: SERVICE_ID,
      expectedVersion: 2,
      expectedActivePublicationId: null,
      publication: createServicePublicationRecord(),
      activatedAt: FIXED_TIME,
      expectedVisibilityState: "UNPUBLISHED" as const,
      coordination: {
        mode: "moderated" as const,
        authority: approved.value,
      },
    }
    const activation = await serviceRepository.activatePublicationCas(
      transactionContext,
      activationInput
    )
    expect(activation).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
    expect(activationUpdate.mock.calls[0]?.[0]).toMatchObject({
      _id: SERVICE_ID,
      version: 2,
      pendingPublicationId: PUBLICATION_ID,
      pendingModerationCaseId: MODERATION_CASE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      deletionState: "active",
      deletedAt: null,
    })
    expect(activationUpdate.mock.calls[0]?.[0]).not.toMatchObject({
      ownerUserId: BUYER_ID,
    })
    expect(activationUpdate.mock.calls[0]?.[0]).not.toMatchObject({
      providerProfileId: SERVICE_ID,
    })

    const otherSession = Object.freeze({
      marker: "other-session",
      inTransaction: () => true,
    }) as unknown as ClientSession
    activationUpdate.mockClear()
    const wrongSession = await serviceRepository.activatePublicationCas(
      Object.freeze({ ...transactionContext, session: otherSession }),
      activationInput
    )
    expect(wrongSession).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(activationUpdate).not.toHaveBeenCalled()

    const wrongActor = await serviceRepository.activatePublicationCas(
      Object.freeze({ ...transactionContext, actorUserId: BUYER_ID }),
      activationInput
    )
    expect(wrongActor).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(activationUpdate).not.toHaveBeenCalled()

    const wrongAttempt = await serviceRepository.activatePublicationCas(
      Object.freeze({
        ...transactionContext,
        transactionAttemptIdentity:
          createRepositoryTransactionAttemptIdentity(),
      }),
      activationInput
    )
    expect(wrongAttempt).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(activationUpdate).not.toHaveBeenCalled()

    const direct = await serviceRepository.activatePublicationCas(
      transactionContext,
      {
        ...activationInput,
        coordination: { mode: "owner-direct" } as never,
      }
    )
    expect(direct).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(activationUpdate).not.toHaveBeenCalled()

    const rejected = await moderationRepository.decidePublicationReviewCas(
      transactionContext,
      {
        caseId: MODERATION_CASE_ID,
        publicationId: PUBLICATION_ID,
        serviceId: SERVICE_ID,
        reviewerUserId: OWNER_ID,
        expectedVersion: 7,
        expectedState: "in_review",
        decision: "REJECT",
        reasonCode: "content-rejected",
      }
    )
    expect(rejected.ok).toBe(true)
    if (!rejected.ok) throw new Error("Expected rejection authority")
    const wrongDecision = await serviceRepository.activatePublicationCas(
      transactionContext,
      {
        ...activationInput,
        coordination: {
          mode: "moderated",
          authority: rejected.value,
        },
      }
    )
    expect(wrongDecision).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(activationUpdate).not.toHaveBeenCalled()

    const forgedAuthority = {
      ...rejected.value,
      decision: "APPROVE" as const,
    } as unknown as typeof approved.value
    const forgedDecision = await serviceRepository.activatePublicationCas(
      transactionContext,
      {
        ...activationInput,
        coordination: {
          mode: "moderated",
          authority: forgedAuthority,
        },
      }
    )
    expect(forgedDecision).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(activationUpdate).not.toHaveBeenCalled()
  })

  it("parses runtime expected versions before constructing Mongo filters", async () => {
    const serviceUpdate = vi.fn()
    const serviceRepository = new ServiceGigRepository({
      db: fakeDb({ findOneAndUpdate: serviceUpdate }),
      now: () => FIXED_TIME,
    })
    await expect(
      serviceRepository.transitionVisibilityByOwnerCas(transactionContext, {
        scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
        serviceId: SERVICE_ID,
        expectedVersion: { $gt: 0 } as never,
        from: "ACTIVE",
        to: "PAUSED",
        expectedActivePublicationId: PUBLICATION_ID,
      })
    ).rejects.toThrow()
    expect(serviceUpdate).not.toHaveBeenCalled()

    const publicationUpdate = vi.fn()
    const publicationRepository = new ServicePublicationRepository({
      db: fakeDb({ findOneAndUpdate: publicationUpdate }),
    })
    await expect(
      publicationRepository.transitionDispositionCas(transactionContext, {
        serviceId: SERVICE_ID,
        publicationId: PUBLICATION_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        from: "PENDING_MODERATION",
        expectedDispositionVersion: { $ne: 1 } as never,
        to: "ACTIVE",
        reasonCode: "moderation-approved",
        transitionAt: FIXED_TIME,
      })
    ).rejects.toThrow()
    expect(publicationUpdate).not.toHaveBeenCalled()
  })

  it("uses closed owner archive and replacement-start CAS primitives", async () => {
    const findOneAndUpdate = vi.fn().mockResolvedValue(null)
    const findOne = vi.fn().mockResolvedValue(null)
    const repository = new ServiceGigRepository({
      db: fakeDb({ findOneAndUpdate, findOne }),
      now: () => FIXED_TIME,
    })
    const scope = { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID }

    const archived = await repository.archiveByOwnerCas(transactionContext, {
      scope,
      serviceId: SERVICE_ID,
      expectedVersion: 4,
      expectedDraftState: "SUBMITTED",
      expectedVisibilityState: "ACTIVE",
      expectedModerationState: "APPROVED",
      reasonCode: "owner-archive",
    })
    expect(archived).toMatchObject({ ok: false, code: "NOT_FOUND" })
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toEqual({
      _id: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      draftState: "SUBMITTED",
      visibilityState: "ACTIVE",
      moderationState: "APPROVED",
      pendingPublicationId: null,
      pendingModerationCaseId: null,
      version: 4,
      deletionState: "active",
      deletedAt: null,
    })
    expect(findOneAndUpdate.mock.calls[0]?.[1]).toMatchObject({
      $set: {
        draftState: "ARCHIVED",
        visibilityState: "ARCHIVED",
      },
      $inc: { version: 1 },
    })

    findOneAndUpdate.mockClear()
    const sourcePublication = activePublication()
    const replacement = await repository.startReplacementByOwnerCas(
      transactionContext,
      {
        scope,
        serviceId: SERVICE_ID,
        expectedVersion: 5,
        expectedDraftState: "SUBMITTED",
        expectedVisibilityState: "PAUSED",
        expectedActivePublicationId: PUBLICATION_ID,
        sourcePublication,
      }
    )
    expect(replacement).toMatchObject({ ok: false, code: "NOT_FOUND" })
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toEqual({
      _id: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      draftState: "SUBMITTED",
      visibilityState: "PAUSED",
      activePublicationId: PUBLICATION_ID,
      pendingPublicationId: null,
      pendingModerationCaseId: null,
      lastPublicationRevision: 1,
      version: 5,
      deletionState: "active",
      deletedAt: null,
    })
    expect(findOneAndUpdate.mock.calls[0]?.[1]).toMatchObject({
      $set: {
        content: sourcePublication.snapshot.snapshot.content,
        releaseRefs: sourcePublication.snapshot.snapshot.releaseRefs,
        draftState: "DRAFT",
        readinessState: "STALE",
        moderationState: "NOT_SUBMITTED",
        readiness: null,
      },
      $inc: { version: 1 },
    })
    expect(findOneAndUpdate.mock.calls[0]?.[1].$set).not.toHaveProperty(
      "activePublicationId"
    )

    findOneAndUpdate.mockClear()
    const v2Source = Object.freeze({
      ...createServicePublicationRecordV2(),
      disposition: activePublication().disposition,
    })
    const v2Replacement = await repository.startReplacementByOwnerCas(
      transactionContext,
      {
        scope,
        serviceId: SERVICE_ID,
        expectedVersion: 6,
        expectedDraftState: "SUBMITTED",
        expectedVisibilityState: "ACTIVE",
        expectedActivePublicationId: PUBLICATION_ID,
        sourcePublication: v2Source,
      }
    )
    expect(v2Replacement).toMatchObject({ ok: false, code: "NOT_FOUND" })
    expect(findOneAndUpdate.mock.calls[0]?.[1].$set.releaseRefs).toEqual({
      taxonomy: {
        kind: "service-taxonomy",
        ...v2Source.snapshot.snapshot.releaseAuthority.taxonomy,
      },
      gigSchema: {
        kind: "service-gig-schema",
        ...v2Source.snapshot.snapshot.releaseAuthority.gigSchema,
      },
      briefSchema: {
        kind: "service-brief-schema",
        ...v2Source.snapshot.snapshot.releaseAuthority.briefSchema,
      },
    })

    findOneAndUpdate.mockClear()
    const rejectedSource = activePublication(PUBLICATION_ID, 2)
    const rejectedReplacement = await repository.startReplacementByOwnerCas(
      transactionContext,
      {
        scope,
        serviceId: SERVICE_ID,
        expectedVersion: 6,
        expectedDraftState: "REJECTED",
        expectedVisibilityState: "ACTIVE",
        expectedActivePublicationId: PUBLICATION_ID,
        sourcePublication: rejectedSource,
      }
    )
    expect(rejectedReplacement).toMatchObject({
      ok: false,
      code: "NOT_FOUND",
    })
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toMatchObject({
      _id: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      draftState: "REJECTED",
      visibilityState: "ACTIVE",
      activePublicationId: PUBLICATION_ID,
      pendingPublicationId: null,
      pendingModerationCaseId: null,
      lastPublicationRevision: 2,
      version: 6,
      deletionState: "active",
      deletedAt: null,
    })

    findOneAndUpdate.mockClear()
    const invalidReason = await repository.archiveByOwnerCas(
      transactionContext,
      {
        scope,
        serviceId: SERVICE_ID,
        expectedVersion: 6,
        expectedDraftState: "DRAFT",
        expectedVisibilityState: "UNPUBLISHED",
        expectedModerationState: "NOT_SUBMITTED",
        reasonCode: "Not Canonical",
      }
    )
    expect(invalidReason).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    const invalidSource = await repository.startReplacementByOwnerCas(
      transactionContext,
      {
        scope,
        serviceId: SERVICE_ID,
        expectedVersion: 6,
        expectedDraftState: "SUBMITTED",
        expectedVisibilityState: "ACTIVE",
        expectedActivePublicationId: PUBLICATION_ID,
        sourcePublication: createServicePublicationRecord(),
      }
    )
    expect(invalidSource).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(findOneAndUpdate).not.toHaveBeenCalled()
  })

  it("requires exact opaque control-case authority for suppression and rollback", async () => {
    const adminContext: TransactionalRepositoryContext = Object.freeze({
      ...transactionContext,
      actorUserId: BUYER_ID,
    })
    const caseDecisionUpdate = vi
      .fn()
      .mockImplementation(
        (
          filter: Record<string, unknown>,
          update: { $set: Record<string, unknown> }
        ) => ({
          ...filter,
          state: "actioned",
          openTargetSlot: null,
          decisionCode: update.$set.decisionCode,
          decisionActorUserId: BUYER_ID,
          version: 8,
        })
      )
    const caseRepository = new ServiceModerationCaseRepository({
      db: fakeDb({ findOneAndUpdate: caseDecisionUpdate }),
      now: () => FIXED_TIME,
    })
    const disableDecision = await caseRepository.decideServiceControlCaseCas(
      adminContext,
      {
        caseId: MODERATION_CASE_ID,
        serviceId: SERVICE_ID,
        expectedVersion: 7,
        expectedState: "in_review",
        reviewerUserId: BUYER_ID,
        reasonCode: "policy-disable",
        action: "DISABLE",
      }
    )
    expect(disableDecision.ok).toBe(true)
    if (!disableDecision.ok) throw new Error("Expected disable authority")
    expect(caseDecisionUpdate.mock.calls[0]?.[0]).toMatchObject({
      _id: MODERATION_CASE_ID,
      targetType: "service_gig",
      targetId: SERVICE_ID,
      serviceId: SERVICE_ID,
      purpose: "service_suppression",
      state: "in_review",
      assigneeUserId: BUYER_ID,
      version: 7,
      deletionState: "active",
      deletedAt: null,
    })

    const serviceUpdate = vi.fn().mockResolvedValue(null)
    const serviceRepository = new ServiceGigRepository({
      db: fakeDb({ findOneAndUpdate: serviceUpdate }),
      now: () => FIXED_TIME,
    })
    const disabled = await serviceRepository.transitionAdminSuppressionCas(
      adminContext,
      {
        authority: disableDecision.value,
        serviceId: SERVICE_ID,
        expectedOwnerUserId: OWNER_ID,
        expectedProviderProfileId: PROVIDER_ID,
        expectedVersion: 4,
        from: "NONE",
        to: "DISABLED",
      }
    )
    expect(disabled).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
    expect(serviceUpdate.mock.calls[0]?.[0]).toEqual({
      _id: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      adminSuppressionState: "NONE",
      version: 4,
      deletionState: "active",
      deletedAt: null,
    })
    expect(serviceUpdate.mock.calls[0]?.[1]).toMatchObject({
      $set: { adminSuppressionState: "DISABLED" },
      $inc: { version: 1 },
    })

    const rollbackDecision = await caseRepository.decideServiceControlCaseCas(
      adminContext,
      {
        caseId: ROLLBACK_CASE_ID,
        serviceId: SERVICE_ID,
        targetPublicationId: PUBLICATION_ID,
        expectedVersion: 7,
        expectedState: "reopened",
        reviewerUserId: BUYER_ID,
        reasonCode: "incident-rollback",
        action: "ROLLBACK",
      }
    )
    expect(rollbackDecision.ok).toBe(true)
    if (!rollbackDecision.ok) throw new Error("Expected rollback authority")
    const targetPublication = supersededPublication()
    const currentPublication = activePublication(CURRENT_PUBLICATION_ID, 2)
    serviceUpdate.mockClear()
    const rollback =
      await serviceRepository.rollbackActivePublicationPointerCas(
        adminContext,
        {
          authority: rollbackDecision.value,
          serviceId: SERVICE_ID,
          expectedVersion: 5,
          expectedVisibilityState: "PAUSED",
          currentPublication,
          targetPublication,
          rolledBackAt: FIXED_TIME,
        }
      )
    expect(rollback).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
    expect(serviceUpdate.mock.calls[0]?.[0]).toEqual({
      _id: SERVICE_ID,
      ownerUserId: OWNER_ID,
      providerProfileId: PROVIDER_ID,
      activePublicationId: CURRENT_PUBLICATION_ID,
      pendingPublicationId: null,
      pendingModerationCaseId: null,
      visibilityState: "PAUSED",
      version: 5,
      deletionState: "active",
      deletedAt: null,
    })
    expect(serviceUpdate.mock.calls[0]?.[1]).toMatchObject({
      $set: {
        activePublicationId: PUBLICATION_ID,
        activeCategoryKey:
          targetPublication.snapshot.snapshot.content.categoryKey,
        activeSkillIds:
          targetPublication.snapshot.snapshot.content.selectedSkillIds,
        activePublishedAt: FIXED_TIME,
      },
      $inc: { version: 1 },
    })

    serviceUpdate.mockClear()
    const rawAuthority = {
      caseId: MODERATION_CASE_ID,
      targetType: "service_gig",
      targetId: SERVICE_ID,
      serviceId: SERVICE_ID,
      reviewerUserId: BUYER_ID,
      purpose: "service_suppression",
      sourceCaseState: "in_review",
      caseState: "actioned",
      caseVersion: 8,
      action: "DISABLE",
    } as never
    const rawCaseDenied = await serviceRepository.transitionAdminSuppressionCas(
      adminContext,
      {
        authority: rawAuthority,
        serviceId: SERVICE_ID,
        expectedOwnerUserId: OWNER_ID,
        expectedProviderProfileId: PROVIDER_ID,
        expectedVersion: 4,
        from: "NONE",
        to: "DISABLED",
      }
    )
    expect(rawCaseDenied).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    const selfTargetDenied =
      await serviceRepository.transitionAdminSuppressionCas(adminContext, {
        authority: disableDecision.value,
        serviceId: SERVICE_ID,
        expectedOwnerUserId: BUYER_ID,
        expectedProviderProfileId: PROVIDER_ID,
        expectedVersion: 4,
        from: "NONE",
        to: "DISABLED",
      })
    expect(selfTargetDenied).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    const wrongAttemptDenied =
      await serviceRepository.rollbackActivePublicationPointerCas(
        Object.freeze({
          ...adminContext,
          transactionAttemptIdentity:
            createRepositoryTransactionAttemptIdentity(),
        }),
        {
          authority: rollbackDecision.value,
          serviceId: SERVICE_ID,
          expectedVersion: 5,
          expectedVisibilityState: "PAUSED",
          currentPublication,
          targetPublication,
          rolledBackAt: FIXED_TIME,
        }
      )
    expect(wrongAttemptDenied).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    const nonSupersededDenied =
      await serviceRepository.rollbackActivePublicationPointerCas(
        adminContext,
        {
          authority: rollbackDecision.value,
          serviceId: SERVICE_ID,
          expectedVersion: 5,
          expectedVisibilityState: "PAUSED",
          currentPublication,
          targetPublication: createServicePublicationRecord(),
          rolledBackAt: FIXED_TIME,
        }
      )
    expect(nonSupersededDenied).toMatchObject({
      ok: false,
      code: "VALIDATION_FAILED",
    })
    expect(serviceUpdate).not.toHaveBeenCalled()
  })

  it("scopes Client Brief submission CAS by buyer/state/version and session", async () => {
    const returned = mapClientBriefToDocument(
      createClientBriefRecord({
        state: "SUBMITTED",
        latestSubmissionId: SUBMISSION_ID,
        latestSubmissionRevision: 1,
        version: 2,
      })
    )
    const findOneAndUpdate = vi.fn().mockResolvedValue(returned)
    const repository = new ClientBriefRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    const result = await repository.recordSubmissionCas(transactionContext, {
      buyerUserId: BUYER_ID,
      briefId: BRIEF_ID,
      expectedVersion: 1,
      submissionId: SUBMISSION_ID,
      revision: 1,
    })

    expect(result.ok).toBe(true)
    const [filter, update, options] = findOneAndUpdate.mock.calls[0] ?? []
    expect(filter).toMatchObject({
      _id: BRIEF_ID,
      buyerUserId: BUYER_ID,
      state: "DRAFT",
      latestSubmissionRevision: 0,
      version: 1,
      deletedAt: null,
    })
    expect(update.$inc).toEqual({ version: 1 })
    expect(options.session).toBe(session)
  })

  it("classifies unknown commit outcomes as reconcilable and never retryable", () => {
    const unknownCommit = {
      hasErrorLabel: (label: string) =>
        label === "UnknownTransactionCommitResult",
    }
    expect(classifyServiceGigTransactionFailure(unknownCommit)).toEqual({
      ok: false,
      code: "UNKNOWN_COMMIT_RESULT",
      mayHaveCommitted: true,
      retryBusinessCommand: false,
    })
  })

  it("preserves transient transaction labels from repository reads and writes", async () => {
    const transient = {
      hasErrorLabel: (label: string) => label === "TransientTransactionError",
    }
    const serviceRepository = new ServiceGigRepository({
      db: fakeDb({ findOne: vi.fn().mockRejectedValue(transient) }),
      now: () => FIXED_TIME,
    })
    await expect(
      serviceRepository.findOwnedHead(
        transactionContext,
        { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
        SERVICE_ID
      )
    ).rejects.toBe(transient)

    const serviceMutationRepository = new ServiceGigRepository({
      db: fakeDb({
        findOneAndUpdate: vi.fn().mockRejectedValue(transient),
      }),
      now: () => FIXED_TIME,
    })
    await expect(
      serviceMutationRepository.recordReadinessCas(transactionContext, {
        scope: { ownerUserId: OWNER_ID, providerProfileId: PROVIDER_ID },
        serviceId: SERVICE_ID,
        expectedVersion: 1,
        allowedDraftStates: ["DRAFT"],
        readinessState: "READY",
        readiness: {
          sourceDraftVersion: 1,
          contentHash: `sha256:${"1".repeat(64)}`,
          dependencyHash: `sha256:${"2".repeat(64)}`,
          issues: [],
          checkedAt: FIXED_TIME,
        },
      })
    ).rejects.toBe(transient)

    const publicationRepository = new ServicePublicationRepository({
      db: fakeDb({ findOneAndUpdate: vi.fn().mockRejectedValue(transient) }),
    })
    await expect(
      publicationRepository.transitionDispositionCas(transactionContext, {
        serviceId: SERVICE_ID,
        publicationId: PUBLICATION_ID,
        ownerUserId: OWNER_ID,
        providerProfileId: PROVIDER_ID,
        from: "PENDING_MODERATION",
        expectedDispositionVersion: 1,
        to: "ACTIVE",
        reasonCode: "moderation-approved",
        transitionAt: FIXED_TIME,
      })
    ).rejects.toBe(transient)
  })

  it("rejects authority minted by an aborted withTransaction callback attempt", async () => {
    let callbackRuns = 0
    let staleAuthority: ServicePublicationReviewAuthority | undefined
    const endSession = vi.fn().mockResolvedValue(undefined)
    const retryingSession = {
      inTransaction: () => true,
      withTransaction: async (callback: () => Promise<void>) => {
        try {
          await callback()
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            "hasErrorLabel" in error
          ) {
            await callback()
            return
          }
          throw error
        }
      },
      endSession,
    }
    const client = {
      startSession: () => retryingSession,
    } as unknown as MongoClient
    const decisionUpdate = vi.fn().mockResolvedValue({
      _id: MODERATION_CASE_ID,
      targetId: PUBLICATION_ID,
      serviceId: SERVICE_ID,
      state: "actioned",
      openTargetSlot: null,
      decisionCode: "APPROVE",
      decisionActorUserId: OWNER_ID,
      version: 8,
    })
    const moderationRepository = new ServiceModerationCaseRepository({
      db: fakeDb({ findOneAndUpdate: decisionUpdate }),
      now: () => FIXED_TIME,
    })
    const activationUpdate = vi.fn()
    const serviceRepository = new ServiceGigRepository({
      db: fakeDb({ findOneAndUpdate: activationUpdate }),
      now: () => FIXED_TIME,
    })

    const outcome = await runServiceGigTransaction(
      client,
      baseContext,
      async (attemptContext) => {
        callbackRuns += 1
        if (callbackRuns === 1) {
          const decision =
            await moderationRepository.decidePublicationReviewCas(
              attemptContext,
              {
                caseId: MODERATION_CASE_ID,
                publicationId: PUBLICATION_ID,
                serviceId: SERVICE_ID,
                reviewerUserId: OWNER_ID,
                expectedVersion: 7,
                expectedState: "in_review",
                decision: "APPROVE",
                reasonCode: "content-approved",
              }
            )
          if (!decision.ok) return decision
          staleAuthority = decision.value
          throw {
            hasErrorLabel: (label: string) =>
              label === "TransientTransactionError",
          }
        }
        if (!staleAuthority) throw new Error("Missing stale authority")
        return serviceRepository.activatePublicationCas(attemptContext, {
          serviceId: SERVICE_ID,
          expectedVersion: 2,
          expectedActivePublicationId: null,
          publication: createServicePublicationRecord(),
          activatedAt: FIXED_TIME,
          expectedVisibilityState: "UNPUBLISHED",
          coordination: {
            mode: "moderated",
            authority: staleAuthority,
          },
        })
      }
    )

    expect(callbackRuns).toBe(2)
    expect(outcome).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      failure: { code: "VALIDATION_FAILED" },
    })
    expect(activationUpdate).not.toHaveBeenCalled()
    expect(endSession).toHaveBeenCalledOnce()
  })

  it("lets withTransaction retry a labeled callback and aborts business failures", async () => {
    let callbackRuns = 0
    const endSession = vi.fn().mockResolvedValue(undefined)
    const retryingSession = {
      inTransaction: () => true,
      withTransaction: async (callback: () => Promise<void>) => {
        try {
          await callback()
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            "hasErrorLabel" in error
          ) {
            await callback()
            return
          }
          throw error
        }
      },
      endSession,
    }
    const client = {
      startSession: () => retryingSession,
    } as unknown as MongoClient

    const retried = await runServiceGigTransaction(
      client,
      baseContext,
      async () => {
        callbackRuns += 1
        if (callbackRuns === 1) {
          throw {
            hasErrorLabel: (label: string) =>
              label === "TransientTransactionError",
          }
        }
        return repositorySuccess("committed")
      }
    )
    expect(retried).toEqual({ ok: true, value: "committed" })
    expect(callbackRuns).toBe(2)

    const rejected = await runServiceGigTransaction(
      client,
      baseContext,
      async () => repositoryFailure("STATE_CONFLICT", "conflict")
    )
    expect(rejected).toMatchObject({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      mayHaveCommitted: false,
      retryBusinessCommand: false,
      failure: { code: "STATE_CONFLICT" },
    })
    expect(endSession).toHaveBeenCalledTimes(2)
  })
})
