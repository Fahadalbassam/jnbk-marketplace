// @vitest-environment node

import type { ClientSession, Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createOperationalAddressDocumentV2,
  type OperationalAddressDocumentV2,
} from "@/lib/db/repositories/operational-address-document"
import { OperationalAddressRepository } from "@/lib/db/repositories/operational-address.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import { createOperationalAddress } from "@/tests/unit/account/operational-address-fixtures"

const OWNER = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const OTHER_OWNER = parseInternalUserId("22222222-2222-4222-8222-222222222222")
const NOW = new Date("2026-08-14T12:00:00.000Z")
const SESSION = Object.freeze({
  inTransaction: () => true,
}) as unknown as ClientSession

const context: RepositoryContext = Object.freeze({
  actorUserId: OWNER,
  requestId: "request-address-repository",
  correlationId: "correlation-address-repository",
  securityVersion: 2,
})

const transactionContext: TransactionalRepositoryContext = Object.freeze({
  ...context,
  session: SESSION,
  transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
})

function document(
  overrides: Readonly<{
    addressId?: string
    ownerUserId?: string
    version?: number
    addressVersion?: number
    isDefault?: boolean
  }> = {}
): OperationalAddressDocumentV2 {
  const address = createOperationalAddress({
    addressId: overrides.addressId ?? "address-repository",
    ownerUserId: overrides.ownerUserId ?? OWNER,
    addressVersion: overrides.addressVersion ?? 1,
    locationRevision: "location-repository-1",
    isDefault: overrides.isDefault ?? true,
  })
  return createOperationalAddressDocumentV2({
    address,
    version: overrides.version ?? 1,
    pii: {
      label: "Private repository label",
      formattedAddress: "Private repository address",
      unitOrLine2: null,
      deliveryInstructions: null,
    },
    lastOwnerEditedAt: new Date("2026-08-13T12:00:00.000Z"),
    lastPurposeUseAt: null,
    stateChangedAt: null,
    stateChangeReasonCode: null,
    collectionEvidence: {
      purpose: "buyer_destination",
      recordedAt: new Date("2026-08-13T12:00:00.000Z"),
      requestId: "request-address-repository",
      sourceTransport: "WEB",
    },
  })
}

describe("OperationalAddressRepository owner and schema scope", () => {
  it("scopes active lists and returns deterministic ordering", async () => {
    const stored = document()
    const toArray = vi.fn(async () => [stored])
    const sort = vi.fn(() => ({ toArray }))
    const find = vi.fn(() => ({ sort }))
    const db = { collection: () => ({ find }) } as unknown as Db

    await expect(
      new OperationalAddressRepository({ db }).listActiveByOwnerAndPurpose(
        context,
        OWNER,
        "buyer_destination"
      )
    ).resolves.toEqual({ ok: true, value: [stored] })
    expect(find).toHaveBeenCalledWith(
      {
        schemaVersion: 2,
        ownerUserId: OWNER,
        purpose: "buyer_destination",
        state: "active",
      },
      { session: undefined }
    )
    expect(sort).toHaveBeenCalledWith({ createdAt: 1, _id: 1 })
  })

  it("never performs an unscoped active or inactive identity lookup", async () => {
    const stored = document()
    const findOne = vi.fn(async (...args: unknown[]) => {
      void args
      return stored
    })
    const db = { collection: () => ({ findOne }) } as unknown as Db
    const repository = new OperationalAddressRepository({ db })

    await repository.findOwnedActiveById(context, OWNER, stored._id)
    await repository.findOwnedIncludingInactiveById(context, OWNER, stored._id)

    expect(findOne.mock.calls[0]?.[0]).toEqual({
      schemaVersion: 2,
      ownerUserId: OWNER,
      _id: stored._id,
      state: "active",
    })
    expect(findOne.mock.calls[1]?.[0]).toEqual({
      schemaVersion: 2,
      ownerUserId: OWNER,
      _id: stored._id,
    })
  })

  it("selects promotion candidates by createdAt and ID in the supplied session", async () => {
    const stored = document()
    const findOne = vi.fn(async (...args: unknown[]) => {
      void args
      return stored
    })
    const db = { collection: () => ({ findOne }) } as unknown as Db

    await new OperationalAddressRepository({
      db,
    }).findDefaultPromotionCandidate(
      transactionContext,
      OWNER,
      "buyer_destination",
      "address-deleted"
    )
    expect(findOne).toHaveBeenCalledWith(
      {
        schemaVersion: 2,
        ownerUserId: OWNER,
        purpose: "buyer_destination",
        state: "active",
        _id: { $ne: "address-deleted" },
      },
      { session: SESSION, sort: { createdAt: 1, _id: 1 } }
    )
  })

  it("fails the entire list when one persisted row is malformed", async () => {
    const malformed = { ...document(), version: 0 }
    const db = {
      collection: () => ({
        find: () => ({
          sort: () => ({ toArray: async () => [document(), malformed] }),
        }),
      }),
    } as unknown as Db

    await expect(
      new OperationalAddressRepository({ db }).listActiveByOwnerAndPurpose(
        context,
        OWNER,
        "buyer_destination"
      )
    ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
  })
})

describe("OperationalAddressRepository transactional CAS", () => {
  it("requires a transactional context for every mutation", async () => {
    const repository = new OperationalAddressRepository({
      db: { collection: vi.fn() } as unknown as Db,
    })
    await expect(
      repository.insertExact(
        context as TransactionalRepositoryContext,
        document()
      )
    ).rejects.toThrow()
    await expect(
      repository.findDefaultPromotionCandidate(
        context as TransactionalRepositoryContext,
        OWNER,
        "buyer_destination",
        "address-other"
      )
    ).rejects.toThrow()
  })

  it("uses exact owner/schema/state/resource-version CAS for replacement", async () => {
    const replacement = document({ version: 2, addressVersion: 2 })
    const replaceOne = vi.fn(async (...args: unknown[]) => {
      void args
      return { acknowledged: true, matchedCount: 1 }
    })
    const db = { collection: () => ({ replaceOne }) } as unknown as Db

    await expect(
      new OperationalAddressRepository({ db }).replaceOwnedActiveCas(
        transactionContext,
        replacement,
        1
      )
    ).resolves.toEqual({ ok: true, value: replacement })
    expect(replaceOne.mock.calls[0]?.[0]).toEqual({
      _id: replacement._id,
      schemaVersion: 2,
      ownerUserId: OWNER,
      state: "active",
      version: 1,
    })
    expect(replaceOne.mock.calls[0]?.[1]).toEqual(replacement)
    expect(replaceOne.mock.calls[0]?.[2]).toEqual({ session: SESSION })
  })

  it("increments only resource version for default changes", async () => {
    const after = document({ version: 2, addressVersion: 1, isDefault: false })
    const findOneAndUpdate = vi.fn(async (...args: unknown[]) => {
      void args
      return after
    })
    const db = { collection: () => ({ findOneAndUpdate }) } as unknown as Db

    await new OperationalAddressRepository({ db }).clearActiveDefaultCas(
      transactionContext,
      {
        ownerUserId: OWNER,
        purpose: "buyer_destination",
        addressId: after._id,
        expectedVersion: 1,
        updatedAt: NOW,
      }
    )
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toEqual({
      _id: after._id,
      schemaVersion: 2,
      ownerUserId: OWNER,
      purpose: "buyer_destination",
      state: "active",
      isDefault: true,
      version: 1,
    })
    expect(findOneAndUpdate.mock.calls[0]?.[1]).toEqual({
      $set: { isDefault: false, updatedAt: NOW },
      $inc: { version: 1 },
    })
    expect(findOneAndUpdate.mock.calls[0]?.[1]).not.toHaveProperty(
      "$inc.addressVersion"
    )
  })

  it("transitions delete lifecycle without incrementing addressVersion", async () => {
    const deleted = {
      ...document({ version: 2, addressVersion: 1, isDefault: false }),
      state: "deleted" as const,
      selectionDisabledAt: NOW,
      stateChangedAt: NOW,
      stateChangeReasonCode: "OWNER_DELETION" as const,
      precisePiiPurgeAfter: new Date("2026-09-13T12:00:00.000Z"),
      tombstonePurgeAfter: new Date("2028-08-14T12:00:00.000Z"),
    }
    const findOneAndUpdate = vi.fn(async (...args: unknown[]) => {
      void args
      return deleted
    })
    const db = { collection: () => ({ findOneAndUpdate }) } as unknown as Db
    const precisePiiPurgeAfter = new Date("2026-09-13T12:00:00.000Z")
    const tombstonePurgeAfter = new Date("2028-08-14T12:00:00.000Z")

    await new OperationalAddressRepository({
      db,
    }).transitionOwnedActiveToDeletedCas(transactionContext, {
      ownerUserId: OWNER,
      addressId: deleted._id,
      expectedVersion: 1,
      updatedAt: NOW,
      stateChangedAt: NOW,
      precisePiiPurgeAfter,
      tombstonePurgeAfter,
    })
    expect(findOneAndUpdate.mock.calls[0]?.[0]).toEqual({
      _id: deleted._id,
      schemaVersion: 2,
      ownerUserId: OWNER,
      state: "active",
      version: 1,
    })
    const update = findOneAndUpdate.mock.calls[0]?.[1]
    expect(update).toMatchObject({
      $set: {
        state: "deleted",
        isDefault: false,
        stateChangeReasonCode: "OWNER_DELETION",
      },
      $inc: { version: 1 },
    })
    expect(update).not.toHaveProperty("$inc.addressVersion")
  })

  it("rejects cross-owner and noncanonical-ID inserts before contacting Mongo", async () => {
    const insertOne = vi.fn()
    const db = { collection: () => ({ insertOne }) } as unknown as Db
    const repository = new OperationalAddressRepository({ db })
    for (const rejected of [
      document({ ownerUserId: OTHER_OWNER }),
      document({ addressId: "Address:Noncanonical" }),
    ]) {
      await expect(
        repository.insertExact(transactionContext, rejected)
      ).resolves.toMatchObject({ ok: false, code: "VALIDATION_FAILED" })
    }
    expect(insertOne).not.toHaveBeenCalled()
  })
})
