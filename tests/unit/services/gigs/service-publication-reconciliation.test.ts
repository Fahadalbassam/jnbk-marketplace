import {
  createRepositoryTransactionAttemptIdentity,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { ServicePublicationFenceRepository } from "@/lib/db/repositories/service-publication-fence.repository"
import {
  comparePublicationRecoveryEvidence,
  parsePublicationEvidence,
  publicationEvidenceDigest,
} from "@/lib/services/gigs/service-publication-reconciliation"
import {
  FIXED_TIME,
  OWNER_ID,
  PROVIDER_ID,
} from "@/tests/unit/db/service-gig-test-fixtures"
import { MongoServerError, type ClientSession, type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

describe("publication nonmutating fence evidence read", () => {
  const context = (): TransactionalRepositoryContext => ({
    actorUserId: OWNER_ID,
    securityVersion: 1,
    requestId: "publication-recovery",
    correlationId: "publication-recovery",
    session: { inTransaction: () => true } as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  })
  function fixture(raw: unknown) {
    const operations = {
      findOne: vi.fn().mockResolvedValue(raw),
      insertOne: vi.fn(),
      updateOne: vi.fn(),
      findOneAndUpdate: vi.fn(),
      deleteOne: vi.fn(),
      replaceOne: vi.fn(),
    }
    return {
      operations,
      repository: new ServicePublicationFenceRepository({
        db: { collection: () => operations } as unknown as Db,
      }),
    }
  }
  it("reads exact existing and absent fences without upsert, increment or writes", async () => {
    const ctx = context()
    const row = {
      _id: PROVIDER_ID,
      schemaVersion: 1,
      epoch: 9,
      updatedAt: FIXED_TIME,
    }
    for (const raw of [row, null]) {
      const { repository, operations } = fixture(raw)
      expect(
        await repository.findProviderFence(ctx, {
          providerProfileId: PROVIDER_ID,
        })
      ).toEqual({ ok: true, value: raw })
      expect(operations.findOne).toHaveBeenCalledExactlyOnceWith(
        { _id: PROVIDER_ID },
        {
          projection: { _id: 1, schemaVersion: 1, epoch: 1, updatedAt: 1 },
          session: ctx.session,
        }
      )
      for (const [name, method] of Object.entries(operations)) {
        if (name !== "findOne") expect(method).not.toHaveBeenCalled()
      }
    }
  })
  it("never converts corrupt or foreign fence evidence into absence", async () => {
    const row = {
      _id: PROVIDER_ID,
      schemaVersion: 1,
      epoch: 9,
      updatedAt: FIXED_TIME,
    }
    for (const raw of [
      undefined,
      {},
      { ...row, schemaVersion: 2 },
      { ...row, epoch: 0 },
      { ...row, epoch: -1 },
      { ...row, epoch: 1.5 },
      { ...row, epoch: Number.MAX_SAFE_INTEGER + 1 },
      { ...row, updatedAt: new Date(NaN) },
      { ...row, _id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
      { ...row, extra: "private-fence-sentinel" },
    ]) {
      const result = await fixture(raw).repository.findProviderFence(
        context(),
        {
          providerProfileId: PROVIDER_ID,
        }
      )
      expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
      expect(JSON.stringify(result)).not.toContain("private-fence-sentinel")
    }
  })
  it("rejects missing transaction or invalid provider before any operation", async () => {
    const { repository, operations } = fixture(null)
    await expect(
      repository.findProviderFence(
        {
          ...context(),
          session: undefined as unknown as ClientSession,
        },
        { providerProfileId: PROVIDER_ID }
      )
    ).rejects.toThrow()
    expect(
      await repository.findProviderFence(context(), {
        providerProfileId: "invalid",
      })
    ).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    expect(operations.findOne).not.toHaveBeenCalled()
  })
  it("preserves transaction-control errors and bounds ordinary read failures", async () => {
    const { repository, operations } = fixture(null)
    const error = new MongoServerError({ message: "private-fence-sentinel" })
    error.addErrorLabel("TransientTransactionError")
    operations.findOne.mockRejectedValueOnce(error)
    await expect(
      repository.findProviderFence(context(), {
        providerProfileId: PROVIDER_ID,
      })
    ).rejects.toBe(error)
    operations.findOne.mockRejectedValueOnce(
      new Error("private-fence-sentinel")
    )
    const result = await repository.findProviderFence(context(), {
      providerProfileId: PROVIDER_ID,
    })
    expect(result).toMatchObject({ ok: false, code: "UNAVAILABLE" })
    expect(JSON.stringify(result)).not.toContain("private-fence-sentinel")
  })
})

describe("P4.2 closed recovery evidence comparison", () => {
  function evidence(complete = false) {
    const id = (n: number) =>
      `90000000-0000-4000-8000-${String(n).padStart(12, "0")}`
    const digest = `sha256:${"a".repeat(64)}`
    const baseline = {
      head: { version: 7, revision: 0, activePublicationId: null, digest },
      former: null,
      candidate: null,
      bindings: [],
      roots: [],
      fence: { epoch: 4, updatedAt: FIXED_TIME },
    }
    const result = complete
      ? {
          ...baseline,
          head: { version: 8, revision: 1, activePublicationId: id(6), digest },
          candidate: {
            publicationId: id(6),
            revision: 1,
            sourceDraftVersion: 7,
            snapshotHash: digest,
            dispositionState: "ACTIVE",
            dispositionVersion: 1,
            digest,
          },
          fence: { epoch: 5, updatedAt: FIXED_TIME },
        }
      : null
    return parsePublicationEvidence({
      kind: "SERVICE_PUBLICATION_SUBMIT_V1",
      serviceId: id(7),
      providerProfileId: PROVIDER_ID,
      expectedVersion: 7,
      trustedAt: FIXED_TIME,
      requestId: "recovery",
      correlationId: "recovery",
      requestedAuditId: id(1),
      activatedAuditId: id(2),
      replacedAuditId: id(3),
      mediaAuditId: id(4),
      reservedBindings: [],
      detachAudits: [],
      baseline,
      baselineDigest: publicationEvidenceDigest(baseline),
      result,
      resultDigest: result ? publicationEvidenceDigest(result) : null,
    })
  }
  it("authorizes absence only for the exact complete baseline and zero command audits", () => {
    const e = evidence()
    const compare = (observed = e.baseline, count = 0) =>
      comparePublicationRecoveryEvidence({
        evidence: e,
        observed,
        commandAuditCount: count,
        expectedAuditCount: 2,
        activationResultDigest: null,
      })
    expect(compare()).toBe("ABSENT")
    expect(compare(e.baseline, 1)).toBe("UNCERTAIN")
    expect(
      compare({ ...e.baseline, fence: { epoch: 5, updatedAt: FIXED_TIME } })
    ).toBe("UNCERTAIN")
    expect(
      compare({ ...e.baseline, head: { ...e.baseline.head, version: 8 } })
    ).toBe("UNCERTAIN")
  })
  it("accepts later fence epochs independent of reserved timestamps, but rejects same-epoch mutation or regression", () => {
    const e = evidence(true)
    const compare = (epoch: number, updatedAt = FIXED_TIME) =>
      comparePublicationRecoveryEvidence({
        evidence: e,
        observed: { ...e.result!, fence: { epoch, updatedAt } },
        commandAuditCount: 2,
        expectedAuditCount: 2,
        activationResultDigest: e.resultDigest,
      })
    expect(compare(5)).toBe("COMPLETE")
    expect(compare(6, new Date(FIXED_TIME.getTime() - 1000))).toBe("COMPLETE")
    expect(compare(4)).toBe("UNCERTAIN")
    expect(compare(5, new Date(FIXED_TIME.getTime() + 1000))).toBe("UNCERTAIN")
  })
  it("never substitutes audit count for the exact immutable result digest", () => {
    const e = evidence(true)
    expect(
      comparePublicationRecoveryEvidence({
        evidence: e,
        observed: e.result!,
        commandAuditCount: 2,
        expectedAuditCount: 2,
        activationResultDigest: `sha256:${"b".repeat(64)}`,
      })
    ).toBe("UNCERTAIN")
    expect(() =>
      parsePublicationEvidence({
        ...e,
        baselineDigest: `sha256:${"b".repeat(64)}`,
      })
    ).toThrow()
    expect(() =>
      parsePublicationEvidence({ ...e, requestedAuditId: e.activatedAuditId })
    ).toThrow()
    expect(() =>
      parsePublicationEvidence({ ...e, extra: "untrusted-caller-chain" })
    ).toThrow()
    expect(() =>
      parsePublicationEvidence({
        ...e,
        result: { ...e.result, head: { ...e.result!.head, version: 999 } },
      })
    ).toThrow()
  })
})
