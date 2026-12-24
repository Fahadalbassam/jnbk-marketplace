// @vitest-environment node

import { type ClientSession, type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { encryptSettlementBeneficiaryIban } from "@/lib/account/settlement-beneficiary/field-protection"
import { generateSyntheticSaudiIban } from "@/lib/finance/iban"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createInitialVerifiedSettlementBeneficiaryDocument,
  parseInitialVerifiedSettlementBeneficiaryDocument,
  SETTLEMENT_BENEFICIARY_PROJECTION,
} from "@/lib/db/repositories/settlement-beneficiary-document"
import { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"

const OWNER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const BENEFICIARY_ID = "00000000-0000-4000-8000-000000000101"
const COMMAND_TIME = new Date("2026-08-27T12:00:00.000Z")
const IBAN = generateSyntheticSaudiIban("settlement-repository", "80")

function transactionContext(): TransactionalRepositoryContext {
  return {
    requestId: "request-beneficiary-repo",
    correlationId: "correlation-beneficiary-repo",
    actorUserId: OWNER_ID,
    securityVersion: 1,
    session: { inTransaction: vi.fn(() => true) } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  }
}

function repositoryContext(): RepositoryContext {
  return {
    requestId: "request-beneficiary-repo",
    correlationId: "correlation-beneficiary-repo",
    actorUserId: OWNER_ID,
    securityVersion: 1,
  }
}

function createInput() {
  const envelope = encryptSettlementBeneficiaryIban({
    beneficiaryId: BENEFICIARY_ID,
    ownerUserId: OWNER_ID,
    normalizedIban: IBAN,
  })
  return {
    beneficiaryId: BENEFICIARY_ID,
    ownerUserId: OWNER_ID,
    ibanEnvelope: envelope,
    ibanFingerprint: "f".repeat(64),
    ibanLastFour: IBAN.slice(-4),
    bankCode: "80",
    bankDisplayName: "Al Rajhi Bank",
    beneficiaryName: "Reviewed User",
    commandTime: COMMAND_TIME,
  }
}

function fakeDb({
  findOne = async () => null,
  insertOne = async () => ({ acknowledged: true }),
}: {
  findOne?: (...args: unknown[]) => Promise<unknown>
  insertOne?: (...args: unknown[]) => Promise<unknown>
} = {}): Db {
  const collection = {
    findOne: vi.fn(findOne),
    insertOne: vi.fn(insertOne),
  }
  return {
    collection: () => collection,
  } as unknown as Db
}

describe("settlement beneficiary repository A2 methods", () => {
  it("findActiveByOwner filters by owner, active statuses, and forwards the session with full projection", async () => {
    const findOne = vi.fn(async () => null)
    const db = fakeDb({ findOne })
    const repository = new SettlementBeneficiaryRepository({ db })
    const ctx = transactionContext()

    await repository.findActiveByOwner(ctx, { ownerUserId: OWNER_ID })

    expect(findOne).toHaveBeenCalledWith(
      {
        ownerUserId: OWNER_ID,
        status: {
          $in: ["PENDING_VERIFICATION", "VERIFIED", "REJECTED", "SUSPENDED"],
        },
      },
      {
        projection: SETTLEMENT_BENEFICIARY_PROJECTION,
        session: ctx.session,
      }
    )
    expect(SETTLEMENT_BENEFICIARY_PROJECTION).toMatchObject({
      ibanEnvelope: 1,
      ibanFingerprint: 1,
      verifiedBy: 1,
      changeRequestedAt: 1,
      settlementHoldUntil: 1,
      supersededById: 1,
    })
  })

  it("findAnyByOwner queries without a status filter and forwards the session", async () => {
    const findOne = vi.fn(async () => ({
      _id: BENEFICIARY_ID,
      status: "SUPERSEDED",
    }))
    const db = fakeDb({ findOne })
    const repository = new SettlementBeneficiaryRepository({ db })
    const ctx = transactionContext()

    const result = await repository.findAnyByOwner(ctx, {
      ownerUserId: OWNER_ID,
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value).toEqual({
        _id: BENEFICIARY_ID,
        status: "SUPERSEDED",
      })
    }
    expect(findOne).toHaveBeenCalledWith(
      { ownerUserId: OWNER_ID },
      { projection: { _id: 1, status: 1 }, session: ctx.session }
    )
  })

  it("owner-scoped replay reads include every strict invariant field", async () => {
    const findOne = vi.fn(async () => null)
    const repository = new SettlementBeneficiaryRepository({
      db: fakeDb({ findOne }),
    })
    const ctx = repositoryContext()

    await repository.findByOwnerAndId(
      ctx,
      { ownerUserId: OWNER_ID },
      BENEFICIARY_ID
    )

    expect(findOne).toHaveBeenCalledWith(
      { _id: BENEFICIARY_ID, ownerUserId: OWNER_ID },
      {
        projection: SETTLEMENT_BENEFICIARY_PROJECTION,
        session: undefined,
      }
    )
    expect(SETTLEMENT_BENEFICIARY_PROJECTION).toMatchObject({
      documentKind: 1,
      schemaVersion: 1,
      verifiedBy: 1,
    })
  })

  it("requires a transactional context for createInitialVerifiedBeneficiary", async () => {
    const repository = new SettlementBeneficiaryRepository({ db: fakeDb() })

    await expect(
      repository.createInitialVerifiedBeneficiary(
        repositoryContext() as never,
        createInput()
      )
    ).rejects.toThrow(/MongoDB transaction session/i)
  })

  it("inserts the exact initial VERIFIED document", async () => {
    const insertOne = vi.fn(async () => ({ acknowledged: true }))
    const repository = new SettlementBeneficiaryRepository({
      db: fakeDb({ insertOne }),
    })
    const input = createInput()
    const expected = createInitialVerifiedSettlementBeneficiaryDocument(input)
    const ctx = transactionContext()

    const result = await repository.createInitialVerifiedBeneficiary(ctx, input)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.status).toBe("VERIFIED")
      expect(result.value.verificationMethod).toBe(
        "OWNER_ATTESTED_STRUCTURAL_V1"
      )
      expect(result.value.bankOwnershipVerified).toBe(false)
      expect(result.value.bic).toBeNull()
      expect(result.value.changeRequestedAt).toBeNull()
    }
    expect(insertOne).toHaveBeenCalledWith(expected, {
      session: ctx.session,
    })
    const insertedDocument = (
      insertOne.mock.calls[0] as unknown[] | undefined
    )?.[0]
    expect(insertedDocument).toBeDefined()
    const serialized = JSON.stringify(insertedDocument)
    expect(serialized).not.toContain(IBAN)
    expect(serialized).not.toContain("RIBLSARI")
  })

  it("parses strict initial verified documents and rejects corrupt rows", () => {
    const valid =
      createInitialVerifiedSettlementBeneficiaryDocument(createInput())
    expect(parseInitialVerifiedSettlementBeneficiaryDocument(valid)?._id).toBe(
      BENEFICIARY_ID
    )
    expect(
      parseInitialVerifiedSettlementBeneficiaryDocument({
        ...valid,
        status: "PENDING_VERIFICATION",
      })
    ).toBeNull()

    const corruptRows = [
      { ...valid, ownerUserId: "not-an-owner-id" },
      { ...valid, ibanLastFour: IBAN },
      { ...valid, bankDisplayName: "Unreviewed Bank" },
      { ...valid, beneficiaryName: "Reviewed\tUser" },
      {
        ...valid,
        ibanEnvelope: { ...valid.ibanEnvelope, iv: "not-base64" },
      },
      { ...valid, verifiedBy: "unexpected-verifier" },
      { ...valid, createdAt: new Date(Number.NaN) },
      { ...valid, version: 1, status: "SUPERSEDED" },
    ]
    for (const corrupt of corruptRows) {
      expect(() =>
        parseInitialVerifiedSettlementBeneficiaryDocument(corrupt)
      ).not.toThrow()
      expect(
        parseInitialVerifiedSettlementBeneficiaryDocument(corrupt)
      ).toBeNull()
    }

    const laterLifecycle = {
      ...valid,
      status: "SUPERSEDED" as const,
      supersededById: "00000000-0000-4000-8000-000000000202",
      changeRequestedAt: new Date(COMMAND_TIME.getTime() + 1_000),
      updatedAt: new Date(COMMAND_TIME.getTime() + 2_000),
      version: 3,
    }
    expect(
      parseInitialVerifiedSettlementBeneficiaryDocument(laterLifecycle)
    ).toMatchObject({
      status: "SUPERSEDED",
      version: 3,
    })
  })
})
