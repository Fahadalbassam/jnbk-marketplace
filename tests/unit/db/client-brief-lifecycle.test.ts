import type { ClientSession, Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  mapClientBriefDocumentToRecord,
  mapClientBriefToDocument,
  type ClientBriefAnswer,
} from "@/lib/db/repositories/client-brief-document"
import {
  calculateClientBriefSubmissionHash,
  mapClientBriefSubmissionDocumentToRecord,
  mapClientBriefSubmissionToDocument,
} from "@/lib/db/repositories/client-brief-submission-document"
import { ClientBriefSubmissionRepository } from "@/lib/db/repositories/client-brief-submission.repository"
import { ClientBriefRepository } from "@/lib/db/repositories/client-brief.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  BRIEF_ID,
  BUYER_ID,
  FIXED_TIME,
  PUBLICATION_ID,
  SERVICE_ID,
  SUBMISSION_ID,
  TEST_RETENTION,
  WORKSPACE_ID,
  createClientBriefRecord,
  createClientBriefSubmissionRecord,
} from "@/tests/unit/db/service-gig-test-fixtures"

const REVISION_TWO_SUBMISSION_ID = "99999999-9999-4999-8999-999999999999"

const session = Object.freeze({
  marker: "client-brief-test-session",
  inTransaction: () => true,
}) as unknown as ClientSession
const baseContext: RepositoryContext = Object.freeze({
  requestId: "client-brief-request",
  correlationId: "client-brief-correlation",
  actorUserId: BUYER_ID,
  securityVersion: 1,
})
const transactionContext: TransactionalRepositoryContext = Object.freeze({
  ...baseContext,
  session,
  transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
})

function fakeDb(collection: object): Db {
  return { collection: () => collection } as unknown as Db
}

function emptyCursor() {
  const cursor = {
    sort: vi.fn(),
    hint: vi.fn(),
    limit: vi.fn(),
    toArray: vi.fn().mockResolvedValue([]),
  }
  cursor.sort.mockReturnValue(cursor)
  cursor.hint.mockReturnValue(cursor)
  cursor.limit.mockReturnValue(cursor)
  return cursor
}

describe("Client Brief revision lifecycle", () => {
  it("round-trips a reopened DRAFT with its immutable pointer and a nullable submission workspace", () => {
    const reopened = createClientBriefRecord({
      state: "DRAFT",
      latestSubmissionId: SUBMISSION_ID,
      latestSubmissionRevision: 1,
      externalWorkspaceId: null,
      version: 4,
    })
    const reopenedDocument = mapClientBriefToDocument(reopened)
    expect(mapClientBriefDocumentToRecord(reopenedDocument)).toEqual(reopened)

    const submission = createClientBriefSubmissionRecord({
      externalWorkspaceId: null,
    })
    const submissionDocument = mapClientBriefSubmissionToDocument(submission)
    expect(submissionDocument.externalWorkspaceId).toBeNull()
    expect(
      mapClientBriefSubmissionDocumentToRecord(submissionDocument)
    ).toEqual(submission)

    expect(() =>
      mapClientBriefToDocument({
        ...reopened,
        externalWorkspaceId: WORKSPACE_ID,
      })
    ).toThrow()
  })

  it("withdraws, reopens, edits, inserts revision 2, and advances only the latest pointer", async () => {
    const submittedRevisionOne = createClientBriefRecord({
      state: "SUBMITTED",
      latestSubmissionId: SUBMISSION_ID,
      latestSubmissionRevision: 1,
      version: 2,
    })
    const withdrawn = createClientBriefRecord({
      ...submittedRevisionOne,
      state: "WITHDRAWN",
      version: 3,
    })
    const reopened = createClientBriefRecord({
      ...withdrawn,
      state: "DRAFT",
      version: 4,
    })
    const revisedAnswers: readonly ClientBriefAnswer[] = Object.freeze([
      Object.freeze({
        definitionKey: "project-goals",
        value: Object.freeze({
          kind: "text" as const,
          value: "Launch the revised service site",
        }),
      }),
    ])
    const edited = createClientBriefRecord({
      ...reopened,
      answers: revisedAnswers,
      version: 5,
    })
    const submittedRevisionTwo = createClientBriefRecord({
      ...edited,
      state: "SUBMITTED",
      latestSubmissionId: REVISION_TWO_SUBMISSION_ID,
      latestSubmissionRevision: 2,
      version: 6,
    })

    const findOne = vi
      .fn()
      .mockResolvedValue(mapClientBriefToDocument(reopened))
    const findOneAndUpdate = vi
      .fn()
      .mockResolvedValueOnce(mapClientBriefToDocument(withdrawn))
      .mockResolvedValueOnce(mapClientBriefToDocument(reopened))
      .mockResolvedValueOnce(mapClientBriefToDocument(edited))
      .mockResolvedValueOnce(mapClientBriefToDocument(submittedRevisionTwo))
    const headRepository = new ClientBriefRepository({
      db: fakeDb({ findOne, findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    await expect(
      headRepository.withdrawSubmissionCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: 2,
        latestSubmissionId: SUBMISSION_ID,
        latestSubmissionRevision: 1,
      })
    ).resolves.toEqual({ ok: true, value: withdrawn })
    await expect(
      headRepository.reopenWithdrawnCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: 3,
        latestSubmissionId: SUBMISSION_ID,
        latestSubmissionRevision: 1,
      })
    ).resolves.toEqual({ ok: true, value: reopened })
    await expect(
      headRepository.replaceAnswersCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: 4,
        answers: revisedAnswers,
      })
    ).resolves.toEqual({ ok: true, value: edited })

    const revisionOne = createClientBriefSubmissionRecord()
    const {
      submissionSnapshotHash: _submissionSnapshotHash,
      createdAt: _createdAt,
      retention: _retention,
      ...revisionOneHashInput
    } = revisionOne
    void _submissionSnapshotHash
    void _createdAt
    void _retention
    const revisionTwoHashInput = {
      ...revisionOneHashInput,
      submissionId: REVISION_TWO_SUBMISSION_ID,
      revision: 2,
      sourceHeadVersion: edited.version,
      answers: revisedAnswers,
    }
    const revisionTwo = {
      ...revisionTwoHashInput,
      submissionSnapshotHash:
        calculateClientBriefSubmissionHash(revisionTwoHashInput),
      createdAt: FIXED_TIME,
      retention: TEST_RETENTION,
    }
    const insertOne = vi.fn().mockResolvedValue({
      acknowledged: true,
      insertedId: REVISION_TWO_SUBMISSION_ID,
    })
    const submissionRepository = new ClientBriefSubmissionRepository({
      db: fakeDb({ insertOne }),
    })
    await expect(
      submissionRepository.insertSubmission(transactionContext, revisionTwo)
    ).resolves.toEqual({ ok: true, value: revisionTwo })

    await expect(
      headRepository.recordSubmissionCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: 5,
        submissionId: REVISION_TWO_SUBMISSION_ID,
        revision: 2,
        expectedLatestSubmissionId: SUBMISSION_ID,
      })
    ).resolves.toEqual({ ok: true, value: submittedRevisionTwo })

    const [withdrawFilter, withdrawUpdate] =
      findOneAndUpdate.mock.calls[0] ?? []
    expect(withdrawFilter).toEqual({
      _id: BRIEF_ID,
      schemaVersion: 1,
      buyerUserId: BUYER_ID,
      state: "SUBMITTED",
      latestSubmissionId: SUBMISSION_ID,
      latestSubmissionRevision: 1,
      externalWorkspaceId: null,
      version: 2,
      deletionState: "active",
      deletedAt: null,
    })
    expect(withdrawUpdate.$set).not.toHaveProperty("latestSubmissionId")

    const [reopenFilter, reopenUpdate] = findOneAndUpdate.mock.calls[1] ?? []
    expect(reopenFilter).toMatchObject({
      state: "WITHDRAWN",
      latestSubmissionId: SUBMISSION_ID,
      latestSubmissionRevision: 1,
      version: 3,
      deletionState: "active",
      deletedAt: null,
    })
    expect(reopenUpdate.$set).not.toHaveProperty("latestSubmissionId")

    const [editFilter, editUpdate] = findOneAndUpdate.mock.calls[2] ?? []
    expect(editFilter).toMatchObject({
      state: "DRAFT",
      version: 4,
      deletionState: "active",
      deletedAt: null,
    })
    expect(editUpdate.$set).not.toHaveProperty("latestSubmissionId")

    const [submitFilter, submitUpdate, submitOptions] =
      findOneAndUpdate.mock.calls[3] ?? []
    expect(submitFilter).toEqual({
      _id: BRIEF_ID,
      schemaVersion: 1,
      buyerUserId: BUYER_ID,
      state: "DRAFT",
      latestSubmissionId: SUBMISSION_ID,
      latestSubmissionRevision: 1,
      externalWorkspaceId: null,
      version: 5,
      deletionState: "active",
      deletedAt: null,
    })
    expect(submitUpdate.$set).toMatchObject({
      state: "SUBMITTED",
      latestSubmissionId: REVISION_TWO_SUBMISSION_ID,
      latestSubmissionRevision: 2,
    })
    expect(submitUpdate.$inc).toEqual({ version: 1 })
    expect(submitOptions.session).toBe(session)

    expect(insertOne.mock.calls[0]?.[0]).toMatchObject({
      _id: REVISION_TWO_SUBMISSION_ID,
      briefId: BRIEF_ID,
      revision: 2,
      sourceHeadVersion: 5,
      externalWorkspaceId: null,
      deletionState: "active",
      deletedAt: null,
    })
  })

  it("fails closed when revision ordering omits or invents the prior pointer", async () => {
    const findOneAndUpdate = vi.fn()
    const repository = new ClientBriefRepository({
      db: fakeDb({ findOneAndUpdate }),
      now: () => FIXED_TIME,
    })

    await expect(
      repository.recordSubmissionCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: 5,
        submissionId: REVISION_TWO_SUBMISSION_ID,
        revision: 2,
      })
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    await expect(
      repository.recordSubmissionCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: 1,
        submissionId: SUBMISSION_ID,
        revision: 1,
        expectedLatestSubmissionId: SUBMISSION_ID,
      })
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    await expect(
      repository.recordSubmissionCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: 5,
        submissionId: SUBMISSION_ID,
        revision: 2,
        expectedLatestSubmissionId: SUBMISSION_ID,
      })
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(findOneAndUpdate).not.toHaveBeenCalled()
  })

  it("parses expectedVersion at runtime for every Client Brief CAS entry point", async () => {
    const findOne = vi.fn()
    const findOneAndUpdate = vi.fn()
    const repository = new ClientBriefRepository({
      db: fakeDb({ findOne, findOneAndUpdate }),
      now: () => FIXED_TIME,
    })
    const invalidExpectedVersion = "1" as unknown as number
    const validAnswers = createClientBriefRecord().answers

    await expect(
      repository.replaceAnswersCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: invalidExpectedVersion,
        answers: validAnswers,
      })
    ).rejects.toThrow()
    await expect(
      repository.recordSubmissionCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: invalidExpectedVersion,
        submissionId: SUBMISSION_ID,
        revision: 1,
      })
    ).rejects.toThrow()
    await expect(
      repository.withdrawSubmissionCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: invalidExpectedVersion,
        latestSubmissionId: SUBMISSION_ID,
        latestSubmissionRevision: 1,
      })
    ).rejects.toThrow()
    await expect(
      repository.reopenWithdrawnCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: invalidExpectedVersion,
        latestSubmissionId: SUBMISSION_ID,
        latestSubmissionRevision: 1,
      })
    ).rejects.toThrow()
    await expect(
      repository.bindWorkspaceCas(transactionContext, {
        buyerUserId: BUYER_ID,
        briefId: BRIEF_ID,
        expectedVersion: invalidExpectedVersion,
        workspaceBinding: {
          workspaceId: WORKSPACE_ID,
          buyerUserId: BUYER_ID,
          serviceId: SERVICE_ID,
          publicationId: PUBLICATION_ID,
          publicationSnapshotHash:
            createClientBriefRecord().publicationSnapshotHash,
          workspaceVersion: 1,
        },
      })
    ).rejects.toThrow()

    expect(findOne).not.toHaveBeenCalled()
    expect(findOneAndUpdate).not.toHaveBeenCalled()
  })

  it("requires active retention on normal head and submission reads and workspace binding", async () => {
    const headCursor = emptyCursor()
    const headFindOne = vi.fn().mockResolvedValue(null)
    const headFind = vi.fn().mockReturnValue(headCursor)
    const bound = createClientBriefRecord({
      state: "SUBMITTED",
      latestSubmissionId: SUBMISSION_ID,
      latestSubmissionRevision: 1,
      externalWorkspaceId: WORKSPACE_ID,
      version: 3,
    })
    const headFindOneAndUpdate = vi
      .fn()
      .mockResolvedValue(mapClientBriefToDocument(bound))
    const headRepository = new ClientBriefRepository({
      db: fakeDb({
        findOne: headFindOne,
        find: headFind,
        findOneAndUpdate: headFindOneAndUpdate,
      }),
      now: () => FIXED_TIME,
    })

    await headRepository.findByBuyer(baseContext, BUYER_ID, BRIEF_ID)
    await headRepository.listByBuyer(baseContext, {
      buyerUserId: BUYER_ID,
      states: ["DRAFT"],
    })
    await headRepository.bindWorkspaceCas(transactionContext, {
      buyerUserId: BUYER_ID,
      briefId: BRIEF_ID,
      expectedVersion: 2,
      workspaceBinding: {
        workspaceId: WORKSPACE_ID,
        buyerUserId: BUYER_ID,
        serviceId: SERVICE_ID,
        publicationId: PUBLICATION_ID,
        publicationSnapshotHash: bound.publicationSnapshotHash,
        workspaceVersion: 1,
      },
    })

    expect(headFindOne.mock.calls[0]?.[0]).toMatchObject({
      deletionState: "active",
      deletedAt: null,
    })
    expect(headFind.mock.calls[0]?.[0]).toMatchObject({
      deletionState: "active",
      deletedAt: null,
    })
    expect(headFindOneAndUpdate.mock.calls[0]?.[0]).toMatchObject({
      deletionState: "active",
      deletedAt: null,
    })

    const submissionCursor = emptyCursor()
    const submissionFindOne = vi.fn().mockResolvedValue(null)
    const submissionFind = vi.fn().mockReturnValue(submissionCursor)
    const submissionRepository = new ClientBriefSubmissionRepository({
      db: fakeDb({
        findOne: submissionFindOne,
        find: submissionFind,
      }),
    })
    await submissionRepository.findByBuyerAndId(baseContext, {
      buyerUserId: BUYER_ID,
      briefId: BRIEF_ID,
      submissionId: SUBMISSION_ID,
    })
    await submissionRepository.listByBuyerAndPublication(baseContext, {
      buyerUserId: BUYER_ID,
      publicationId: PUBLICATION_ID,
    })

    expect(submissionFindOne.mock.calls[0]?.[0]).toMatchObject({
      deletionState: "active",
      deletedAt: null,
    })
    expect(submissionFind.mock.calls[0]?.[0]).toMatchObject({
      deletionState: "active",
      deletedAt: null,
    })
  })
})
