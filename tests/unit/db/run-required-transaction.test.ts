import type { ClientSession, Db, MongoClient } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import { UploadGovernanceWorkAuditRepository } from "@/lib/db/repositories/upload-audit.repository"
import {
  assertTransactionalRepositoryContext,
  assertTransactionalSystemWorkerRepositoryContext,
  createSystemWorkerRepositoryContext,
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import {
  createRequiredSystemWorkerTransactionRunner,
  runRequiredSystemWorkerTransaction,
  runRequiredTransaction,
} from "@/lib/db/run-with-transaction"
import {
  createUploadGovernanceWorkAuditDocument,
  type UploadGovernanceWorkAuditEventDocumentV1,
} from "@/lib/uploads/audit"

const CONTEXT = Object.freeze({
  requestId: "req-required-transaction",
  correlationId: "corr-required-transaction",
  actorUserId: parseInternalUserId("00000000-0000-4000-8000-000000000701"),
  securityVersion: 1,
})
const SYSTEM_CONTEXT = createSystemWorkerRepositoryContext({
  requestId: "req-governance-worker",
  correlationId: "corr-governance-worker",
  commandDigest: "a".repeat(64),
  systemWorker: {
    principalType: "SYSTEM_WORKER",
    principalCode: "service-media-governance-worker-v1",
    leaseOwnerId: "worker-run-0001",
  },
})

function governanceWorkAuditDocument(
  commandDigest = SYSTEM_CONTEXT.commandDigest
) {
  return createUploadGovernanceWorkAuditDocument({
    eventId: "00000000-0000-4000-8000-000000000702",
    workId: "00000000-0000-4000-8000-000000000703",
    uploadId: "00000000-0000-4000-8000-000000000704",
    ownerUserId: parseInternalUserId(
      "00000000-0000-4000-8000-000000000705"
    ),
    actionCode: "upload.governance_work.enqueued",
    requestId: SYSTEM_CONTEXT.requestId,
    correlationId: SYSTEM_CONTEXT.correlationId,
    stage: "MEDIA_INTEGRITY",
    authorityMode: "TEST_FAKE",
    providerCode: "test-fake-media-integrity-v1",
    beforeStatus: null,
    afterStatus: "PENDING",
    beforeWorkVersion: null,
    afterWorkVersion: 1,
    rootVersion: 7,
    governanceEpoch: 1,
    sourceManifestDigest: "b".repeat(64),
    policyDigest: "c".repeat(64),
    attemptNumber: null,
    claimReceiptDigest: null,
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
    commandDigest,
    evidenceRetentionClass: "upload-governance-evidence-v1",
    evidenceRetentionVersion: "v1",
    evidenceRetentionPolicyDigest: "d".repeat(64),
    evidenceRetentionAuthorityEpoch: 1,
    evidencePurgeAfter: null,
    occurredAt: new Date("2026-08-31T12:00:00.000Z"),
  })
}

function fakeClient(
  withTransaction: ClientSession["withTransaction"]
): Readonly<{
  client: MongoClient
  session: ClientSession
  endSession: ReturnType<typeof vi.fn>
}> {
  const endSession = vi.fn(async () => undefined)
  const session = {
    withTransaction: vi.fn(withTransaction),
    inTransaction: vi.fn(() => true),
    endSession,
  } as unknown as ClientSession
  return {
    client: {
      startSession: vi.fn(() => session),
    } as unknown as MongoClient,
    session,
    endSession,
  }
}

describe("required Mongo transaction boundary", () => {
  it("uses snapshot/majority/primary and supplies a validated transaction context", async () => {
    const fake = fakeClient(async (run, options) => {
      expect(options).toEqual({
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      })
      return run({} as ClientSession)
    })

    const result = await runRequiredTransaction(
      fake.client,
      CONTEXT,
      async (context) => {
        expect(context.session).toBe(fake.session)
        expect(() =>
          assertTransactionalRepositoryContext(context)
        ).not.toThrow()
        return repositorySuccess("committed")
      }
    )

    expect(result).toEqual({ ok: true, value: "committed" })
    expect(fake.endSession).toHaveBeenCalledOnce()
  })

  it("turns a repository rejection into a non-committed business outcome", async () => {
    const fake = fakeClient(async (run) => run({} as ClientSession))

    const result = await runRequiredTransaction(
      fake.client,
      CONTEXT,
      async () => repositoryFailure("STATE_CONFLICT", "bounded conflict")
    )

    expect(result).toEqual({
      ok: false,
      code: "BUSINESS_OPERATION_REJECTED",
      mayHaveCommitted: false,
      retryBusinessCommand: false,
      failure: {
        ok: false,
        code: "STATE_CONFLICT",
        message: "bounded conflict",
      },
    })
    expect(fake.endSession).toHaveBeenCalledOnce()
  })

  it("fails closed when Mongo reports an unknown commit result", async () => {
    const unknownCommit = {
      hasErrorLabel: (label: string) =>
        label === "UnknownTransactionCommitResult",
    }
    const fake = fakeClient(async () => {
      throw unknownCommit
    })

    const result = await runRequiredTransaction(
      fake.client,
      CONTEXT,
      async () => repositorySuccess("must-not-be-returned")
    )

    expect(result).toEqual({
      ok: false,
      code: "UNKNOWN_COMMIT_RESULT",
      mayHaveCommitted: true,
      retryBusinessCommand: false,
    })
    expect(fake.endSession).toHaveBeenCalledOnce()
  })

  it("mints a non-owner system-worker context and preserves command identity across retries", async () => {
    const attempts: Parameters<
      Parameters<typeof runRequiredSystemWorkerTransaction<string>>[2]
    >[0][] = []
    const fake = fakeClient(async (run, options) => {
      expect(options).toEqual({
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
      })
      await run({} as ClientSession)
      return run({} as ClientSession)
    })

    const result = await runRequiredSystemWorkerTransaction(
      fake.client,
      SYSTEM_CONTEXT,
      async (context) => {
        attempts.push(context)
        expect(() =>
          assertTransactionalSystemWorkerRepositoryContext(context)
        ).not.toThrow()
        expect(context).not.toHaveProperty("actorUserId")
        expect(context).not.toHaveProperty("securityVersion")
        expect(context.systemWorker).toEqual({
          principalType: "SYSTEM_WORKER",
          principalCode: "service-media-governance-worker-v1",
          leaseOwnerId: "worker-run-0001",
        })
        return repositorySuccess(context.commandDigest)
      }
    )

    expect(result).toEqual({ ok: true, value: "a".repeat(64) })
    expect(attempts).toHaveLength(2)
    expect(attempts[0]?.commandDigest).toBe(attempts[1]?.commandDigest)
    expect(attempts[0]?.systemWorker).toBe(attempts[1]?.systemWorker)
    expect(attempts[0]?.transactionAttemptIdentity).not.toBe(
      attempts[1]?.transactionAttemptIdentity
    )
    expect(() =>
      assertTransactionalSystemWorkerRepositoryContext(CONTEXT as never)
    ).toThrow("A system-worker repository transaction is required")
    expect(fake.endSession).toHaveBeenCalledOnce()
  })

  it("classifies an unknown system-worker commit without replaying the command", async () => {
    const fake = fakeClient(async () => {
      throw {
        hasErrorLabel: (label: string) =>
          label === "UnknownTransactionCommitResult",
      }
    })

    const result = await runRequiredSystemWorkerTransaction(
      fake.client,
      SYSTEM_CONTEXT,
      async () => repositorySuccess("must-not-be-returned")
    )

    expect(result).toEqual({
      ok: false,
      code: "UNKNOWN_COMMIT_RESULT",
      mayHaveCommitted: true,
      retryBusinessCommand: false,
    })
    expect(fake.endSession).toHaveBeenCalledOnce()
  })

  it("binds one Mongo client into an injectable system-worker runner", async () => {
    const fake = fakeClient(async (run) => run({} as ClientSession))
    const transaction = createRequiredSystemWorkerTransactionRunner(fake.client)

    const result = await transaction(SYSTEM_CONTEXT, async (context) => {
      expect(() =>
        assertTransactionalSystemWorkerRepositoryContext(context)
      ).not.toThrow()
      return repositorySuccess(context.commandDigest)
    })

    expect(result).toEqual({ ok: true, value: SYSTEM_CONTEXT.commandDigest })
    expect(fake.endSession).toHaveBeenCalledOnce()
  })

  it("appends and replays a work audit by the exact source tuple in the same session", async () => {
    const document = governanceWorkAuditDocument()
    let persisted: UploadGovernanceWorkAuditEventDocumentV1 | null = null
    const insertOne = vi.fn(async (candidate, options) => {
      expect(options).toEqual({ session: fake.session })
      persisted = candidate
      return { acknowledged: true }
    })
    const findOne = vi.fn(async (filter, options) => {
      expect(filter).toEqual({
        sourceSystem: document.sourceSystem,
        sourceEventDigest: document.sourceEventDigest,
      })
      expect(options).toEqual({ session: fake.session })
      return persisted
    })
    const collection = vi.fn(() => ({ insertOne, findOne }))
    const db = { collection } as unknown as Db
    const repository = new UploadGovernanceWorkAuditRepository({ db })
    const fake = fakeClient(async (run) => run({} as ClientSession))

    const result = await runRequiredSystemWorkerTransaction(
      fake.client,
      SYSTEM_CONTEXT,
      async (context) => {
        const appended = await repository.append(context, document)
        if (!appended.ok) return appended
        const replay = await repository.findBySourceEvent(context, {
          sourceSystem: document.sourceSystem,
          sourceEventDigest: document.sourceEventDigest,
        })
        if (!replay.ok) return replay
        return repositorySuccess(replay.value?.sourceEventDigest ?? null)
      }
    )

    expect(result).toEqual({ ok: true, value: document.sourceEventDigest })
    expect(collection).toHaveBeenCalledTimes(2)
    expect(collection).toHaveBeenNthCalledWith(1, "audit_events")
    expect(collection).toHaveBeenNthCalledWith(2, "audit_events")
    expect(insertOne).toHaveBeenCalledOnce()
    expect(findOne).toHaveBeenCalledOnce()
  })

  it("rejects mismatched command context and forbidden audit leakage before insert", async () => {
    const document = governanceWorkAuditDocument()
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const collection = vi.fn(() => ({ insertOne, findOne: vi.fn() }))
    const repository = new UploadGovernanceWorkAuditRepository({
      db: { collection } as unknown as Db,
    })
    const fake = fakeClient(async (run) => run({} as ClientSession))

    const result = await runRequiredSystemWorkerTransaction(
      fake.client,
      SYSTEM_CONTEXT,
      async (context) => {
        const mismatched = await repository.append(
          context,
          governanceWorkAuditDocument("e".repeat(64))
        )
        expect(mismatched).toMatchObject({
          ok: false,
          code: "VALIDATION_FAILED",
        })
        const leaked = await repository.append(context, {
          ...document,
          rawProviderBody: "forbidden-secret",
        } as unknown as UploadGovernanceWorkAuditEventDocumentV1)
        expect(leaked).toMatchObject({
          ok: false,
          code: "VALIDATION_FAILED",
        })
        return repositorySuccess(true)
      }
    )

    expect(result).toEqual({ ok: true, value: true })
    expect(insertOne).not.toHaveBeenCalled()
  })
})
