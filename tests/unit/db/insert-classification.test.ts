// @vitest-environment node

import { MongoServerError, type Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { AddressRepository } from "@/lib/db/repositories/address.repository"
import { SettlementBeneficiaryRepository } from "@/lib/db/repositories/settlement-beneficiary.repository"
import type { RepositoryContext } from "@/lib/db/repositories/repository.types"
import { parseInternalUserId } from "@/lib/db/object-id"

const ctx: RepositoryContext = {
  requestId: "request-insert-test",
  correlationId: "correlation-insert-test",
  actorUserId: parseInternalUserId("00000000-0000-4000-8000-000000000001"),
  securityVersion: 1,
}

const addressInput = {
  addressId: "address-insert-test",
  ownerUserId: parseInternalUserId("00000000-0000-4000-8000-000000000002"),
  purpose: "buyer_destination" as const,
  label: "Home",
  recipientName: "Reviewed User",
  phone: "+966500000000",
  line1: "Reviewed street",
  district: "Reviewed district",
  city: "Riyadh",
}

const beneficiaryInput = {
  beneficiaryId: "beneficiary-insert-test",
  ownerUserId: parseInternalUserId("00000000-0000-4000-8000-000000000002"),
  ibanEnvelope: {
    format: "jnbk-field-v1" as const,
    keyVersion: 1 as const,
    iv: "reviewed-iv",
    ciphertext: "reviewed-ciphertext",
    tag: "reviewed-tag",
  },
  ibanFingerprint: "fingerprint",
  ibanLastFour: "0000",
  bankCode: "80",
  bankDisplayName: "Reviewed Bank",
  beneficiaryName: "Reviewed User",
  bic: null,
}

function mongoError(code: number): MongoServerError {
  const error = new MongoServerError({ message: "reviewed repository failure" })
  error.code = code
  return error
}

function fakeDb({
  insertOne,
  findOne = async () => null,
}: {
  insertOne: () => Promise<unknown>
  findOne?: (...args: unknown[]) => Promise<unknown>
}): Db {
  const collection = {
    insertOne: vi.fn(insertOne),
    findOne: vi.fn(findOne),
  }
  return {
    collection: () => collection,
  } as unknown as Db
}

describe.each([
  [
    "address",
    (db: Db) => new AddressRepository({ db }),
    addressInput,
  ],
  [
    "settlement beneficiary",
    (db: Db) => new SettlementBeneficiaryRepository({ db }),
    beneficiaryInput,
  ],
] as const)("%s insert classification", (name, createRepository, input) => {
  it("maps only a proven Mongo duplicate key to STATE_CONFLICT", async () => {
    const repository = createRepository(
      fakeDb({ insertOne: async () => { throw mongoError(11000) } })
    )

    const result = await (name === "address"
      ? (repository as AddressRepository).createAddress(ctx, input)
      : (repository as SettlementBeneficiaryRepository).createBeneficiary(
          ctx,
          input
        ))

    expect(result).toMatchObject({ ok: false, code: "STATE_CONFLICT" })
  })

  it.each([
    ["network", new Error("network")],
    ["timeout", new Error("timeout")],
    ["server selection", new Error("server selection")],
    ["unknown result", null],
  ])("does not map %s to STATE_CONFLICT", async (_failure, error) => {
    const repository = createRepository(
      fakeDb({
        insertOne: async () => {
          if (error) {
            throw error
          }
          return { acknowledged: false }
        },
      })
    )

    const result = await (name === "address"
      ? (repository as AddressRepository).createAddress(ctx, input)
      : (repository as SettlementBeneficiaryRepository).createBeneficiary(
          ctx,
          input
        ))

    expect(result).toMatchObject({ ok: false, code: "UNCERTAIN_WRITE" })
  })

  it("preserves Mongo document validation as validation failure", async () => {
    const repository = createRepository(
      fakeDb({ insertOne: async () => { throw mongoError(121) } })
    )

    const result = await (name === "address"
      ? (repository as AddressRepository).createAddress(ctx, input)
      : (repository as SettlementBeneficiaryRepository).createBeneficiary(
          ctx,
          input
        ))

    expect(result).toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
  })

  it("returns the inserted projection on acknowledged success", async () => {
    const repository = createRepository(
      fakeDb({ insertOne: async () => ({ acknowledged: true }) })
    )

    const result = await (name === "address"
      ? (repository as AddressRepository).createAddress(ctx, input)
      : (repository as SettlementBeneficiaryRepository).createBeneficiary(
          ctx,
          input
        ))

    expect(result.ok).toBe(true)
  })

  it("refetches an uncertain write by deterministic ID before returning uncertainty", async () => {
    const recovered = { _id: "recovered-id", version: 1 }
    const findOne = vi.fn(async () => recovered)
    const repository = createRepository(
      fakeDb({
        insertOne: async () => { throw new Error("outcome unknown") },
        findOne,
      })
    )

    const result = await (name === "address"
      ? (repository as AddressRepository).createAddress(ctx, input)
      : (repository as SettlementBeneficiaryRepository).createBeneficiary(
          ctx,
          input
        ))

    expect(result).toEqual({ ok: true, value: recovered })
    expect(findOne).toHaveBeenCalledTimes(1)
  })
})

describe("address uncertain-write recovery ownership", () => {
  it.each([
    ["unacknowledged insert", async () => ({ acknowledged: false })],
    [
      "generic insert exception",
      async () => {
        throw new Error("outcome unknown")
      },
    ],
  ])("owner-scopes the %s recovery read and rejects a same-ID foreign document", async (_name, insertOne) => {
    const foreignOwnerUserId = parseInternalUserId(
      "00000000-0000-4000-8000-000000000003"
    )
    const foreignDocument = {
      _id: addressInput.addressId,
      ownerUserId: foreignOwnerUserId,
      version: 1,
    }
    const findOne = vi.fn(async (...args: unknown[]) => {
      const filter = args[0] as {
        _id?: string
        ownerUserId?: typeof foreignOwnerUserId
      }
      return filter._id === foreignDocument._id &&
        filter.ownerUserId === foreignDocument.ownerUserId
        ? foreignDocument
        : null
    })
    const repository = new AddressRepository({
      db: fakeDb({ insertOne, findOne }),
    })

    const result = await repository.createAddress(ctx, addressInput)

    expect(result).toMatchObject({ ok: false, code: "UNCERTAIN_WRITE" })
    expect(findOne).toHaveBeenCalledTimes(1)
    expect(findOne.mock.calls[0]?.[0]).toEqual({
      _id: addressInput.addressId,
      ownerUserId: addressInput.ownerUserId,
      schemaVersion: { $exists: false },
    })
    expect(result).not.toEqual({ ok: true, value: foreignDocument })
  })
})
