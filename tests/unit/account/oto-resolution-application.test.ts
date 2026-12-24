import type { ClientSession } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  resolveOperationalAddressWithOto,
  type OtoResolutionApplicationDependencies,
  type OtoResolutionTransactionRunner,
  type ResolveOperationalAddressWithOtoContext,
} from "@/lib/account/addresses/oto-resolution-application"
import type { OperationalAddressV2 } from "@/lib/account/addresses/types"
import { parseInternalUserId } from "@/lib/db/object-id"
import { createOtoAddressBindingDocument } from "@/lib/db/repositories/oto-address-binding-document"
import {
  createOperationalAddressDocumentV2,
  type OperationalAddressDocumentV2,
} from "@/lib/db/repositories/operational-address-document"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  createOperationalAddress,
  createOtoResolutionBinding,
  createOtoShortAddressProjection,
} from "@/tests/unit/account/operational-address-fixtures"
import { OtoRuntimeError } from "@/lib/shipping/oto/errors"

const OWNER = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const OTHER_OWNER = parseInternalUserId("22222222-2222-4222-8222-222222222222")
const NOW = new Date("2026-08-14T12:00:00.000Z")

const context: ResolveOperationalAddressWithOtoContext = Object.freeze({
  ownerUserId: OWNER,
  requestId: "request-oto-resolution",
  correlationId: "correlation-oto-resolution",
  securityVersion: 3,
})

function addressDocument(
  address: OperationalAddressV2 = createOperationalAddress(),
  version = 1
): OperationalAddressDocumentV2 {
  const updatedAt = new Date(address.updatedAt)
  return createOperationalAddressDocumentV2({
    address,
    version,
    pii: { label: "Private address" },
    lastOwnerEditedAt: updatedAt,
    lastPurposeUseAt: null,
    stateChangedAt: null,
    stateChangeReasonCode: null,
    collectionEvidence: {
      purpose: address.purpose,
      recordedAt: updatedAt,
      requestId: "request-address",
      sourceTransport: "WEB",
    },
  })
}

function transactionalContext(): TransactionalRepositoryContext {
  return {
    requestId: context.requestId,
    correlationId: context.correlationId,
    actorUserId: OWNER,
    securityVersion: context.securityVersion,
    session: {
      inTransaction: () => true,
    } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  }
}

function harness(input: {
  document?: OperationalAddressDocumentV2 | null
  existing?: ReturnType<typeof createOtoAddressBindingDocument> | null
  transactionFailure?: "SAFE" | "UNCERTAIN"
  bindingPersistenceFailure?: boolean
}) {
  const document =
    input.document === undefined ? addressDocument() : input.document
  const resolveShortAddress = vi.fn(async () =>
    createOtoShortAddressProjection({ normalizedShortAddressCode: "RHOD3474" })
  )
  const findOwnedActiveById = vi.fn(async (_ctx, ownerUserId: string) =>
    repositorySuccess(
      document &&
        document.ownerUserId === ownerUserId &&
        document.state === "active"
        ? document
        : null
    )
  )
  const insertOrReuseExact = vi.fn(async (_ctx, bindingDocument) =>
    input.bindingPersistenceFailure
      ? repositoryFailure("UNAVAILABLE", "binding persistence failed")
      : repositorySuccess({ document: bindingDocument, inserted: true })
  )
  const appendAudit = vi.fn(async (_ctx, event) =>
    repositorySuccess({ eventId: event.eventId })
  )
  const runTransaction: OtoResolutionTransactionRunner = async (_ctx, run) => {
    if (input.transactionFailure) {
      return input.transactionFailure === "UNCERTAIN"
        ? {
            ok: false,
            code: "UNKNOWN_COMMIT_RESULT",
            mayHaveCommitted: true,
            retryBusinessCommand: false,
          }
        : {
            ok: false,
            code: "BUSINESS_OPERATION_REJECTED",
            mayHaveCommitted: false,
            retryBusinessCommand: false,
            failure: {
              ok: false,
              code: "UNAVAILABLE",
              message: "safe",
            },
          }
    }
    const result = await run(transactionalContext())
    return result.ok
      ? { ok: true, value: result.value }
      : {
          ok: false,
          code: "BUSINESS_OPERATION_REJECTED",
          mayHaveCommitted: false,
          retryBusinessCommand: false,
          failure: result,
        }
  }
  const dependencies: OtoResolutionApplicationDependencies = {
    addressRepository: { findOwnedActiveById },
    bindingRepository: {
      findResolvedByAddressRevision: vi.fn(async () =>
        repositorySuccess(input.existing ?? null)
      ),
      insertOrReuseExact,
    },
    auditRepository: { append: appendAudit },
    resolveShortAddress,
    now: () => new Date(NOW.getTime()),
    runTransaction,
    createAuditEventId: () => "90000000-0000-4000-8000-000000000101",
  }
  return {
    dependencies,
    resolveShortAddress,
    findOwnedActiveById,
    insertOrReuseExact,
    appendAudit,
  }
}

describe("resolveOperationalAddressWithOto", () => {
  it("requires the exact owned active V2 address without foreign enumeration", async () => {
    const missing = harness({ document: null })
    const foreign = harness({ document: addressDocument() })
    expect(
      await resolveOperationalAddressWithOto(missing.dependencies, context, {
        addressId: "missing",
        expectedVersion: 1,
      })
    ).toEqual({ ok: false, code: "OTO_ADDRESS_NOT_FOUND" })
    expect(
      await resolveOperationalAddressWithOto(
        foreign.dependencies,
        { ...context, ownerUserId: OTHER_OWNER },
        { addressId: "address-1", expectedVersion: 1 }
      )
    ).toEqual({ ok: false, code: "OTO_ADDRESS_NOT_FOUND" })
    expect(missing.resolveShortAddress).not.toHaveBeenCalled()
    expect(foreign.resolveShortAddress).not.toHaveBeenCalled()
  })

  it("blocks retention and structural failures before provider traffic", async () => {
    const oldAddress = createOperationalAddress({
      createdAt: "2023-01-01T00:00:00.000Z",
      updatedAt: "2023-01-01T00:00:00.000Z",
    })
    const retained = harness({ document: addressDocument(oldAddress) })
    const structural = harness({
      document: addressDocument(
        createOperationalAddress({ verificationState: "NEEDS_RECONFIRMATION" })
      ),
    })
    for (const item of [retained, structural]) {
      await expect(
        resolveOperationalAddressWithOto(item.dependencies, context, {
          addressId: "address-1",
          expectedVersion: 1,
        })
      ).resolves.toEqual({ ok: false, code: "OTO_ADDRESS_NOT_ELIGIBLE" })
      expect(item.resolveShortAddress).not.toHaveBeenCalled()
    }
  })

  it("rejects an exact resource-version mismatch before provider traffic", async () => {
    const test = harness({})
    await expect(
      resolveOperationalAddressWithOto(test.dependencies, context, {
        addressId: "address-1",
        expectedVersion: 2,
      })
    ).resolves.toEqual({ ok: false, code: "OTO_VERSION_CONFLICT" })
    expect(test.resolveShortAddress).not.toHaveBeenCalled()
    expect(test.appendAudit).not.toHaveBeenCalled()
  })

  it("reuses a policy-current binding without calling OTO and strips provider IDs", async () => {
    const address = createOperationalAddress()
    const existing = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: createOtoResolutionBinding(address),
    })
    const test = harness({ document: addressDocument(address), existing })
    const result = await resolveOperationalAddressWithOto(
      test.dependencies,
      context,
      { addressId: address.addressId, expectedVersion: 1 }
    )
    expect(result).toMatchObject({ ok: true, value: { reused: true } })
    expect(test.resolveShortAddress).not.toHaveBeenCalled()
    expect(JSON.stringify(result)).not.toMatch(/providerId|providerShortCode/)
  })

  it("persists success only after an exact transactional CAS recheck", async () => {
    const test = harness({})
    const result = await resolveOperationalAddressWithOto(
      test.dependencies,
      context,
      { addressId: "address-1", expectedVersion: 1 }
    )
    expect(result).toMatchObject({
      ok: true,
      value: {
        provider: "OTO",
        addressVersion: 3,
        locationRevision: "location-3",
        reused: false,
      },
    })
    expect(test.findOwnedActiveById).toHaveBeenCalledTimes(2)
    expect(test.insertOrReuseExact).toHaveBeenCalledTimes(1)
    expect(test.appendAudit).toHaveBeenCalledTimes(1)
    const event = test.appendAudit.mock.calls[0]?.[1]
    expect(event).toMatchObject({
      actionCode: "operational_address.oto_resolution",
      targetId: "address-1",
      requestId: context.requestId,
      correlationId: context.correlationId,
      metadata: {
        resourceVersion: 1,
        addressVersion: 3,
        bindingVersion: 1,
        purpose: "buyer_destination",
        provider: "OTO",
        result: "resolved",
      },
    })
    expect(JSON.stringify(event)).not.toMatch(
      /RHOD3474|3474|Abi Almahdi|7026|12221|24\.7136|46\.6753|responseDigest|ciphertext|accessToken|refreshToken|rawResponse/i
    )
  })

  it("treats an operational edit as stale and resolves the new exact revision", async () => {
    const oldAddress = createOperationalAddress()
    const editedAddress = createOperationalAddress({
      addressVersion: 4,
      locationRevision: "location-4",
      updatedAt: "2026-08-14T11:00:00.000Z",
    })
    const stale = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: createOtoResolutionBinding(oldAddress),
    })
    const test = harness({
      document: addressDocument(editedAddress, 2),
      existing: stale,
    })
    const result = await resolveOperationalAddressWithOto(
      test.dependencies,
      context,
      { addressId: "address-1", expectedVersion: 2 }
    )
    expect(test.resolveShortAddress).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({
      ok: true,
      value: { addressVersion: 4, locationRevision: "location-4" },
    })
  })

  it("returns safe persistence classifications without a partial owner result", async () => {
    for (const [transactionFailure, code] of [
      ["SAFE", "OTO_PERSISTENCE_FAILED"],
      ["UNCERTAIN", "OTO_PERSISTENCE_UNCERTAIN"],
    ] as const) {
      const test = harness({ transactionFailure })
      const result = await resolveOperationalAddressWithOto(
        test.dependencies,
        context,
        { addressId: "address-1", expectedVersion: 1 }
      )
      expect(result).toEqual({ ok: false, code })
      expect(test.resolveShortAddress).toHaveBeenCalledTimes(1)
      expect(result).not.toHaveProperty("value")
      expect(test.appendAudit).not.toHaveBeenCalled()
    }
  })

  it("does not attempt persistence when the provider fails", async () => {
    const test = harness({})
    const dependencies = {
      ...test.dependencies,
      resolveShortAddress: vi.fn(async () => {
        throw new OtoRuntimeError("OTO_TIMEOUT")
      }),
    }
    const result = await resolveOperationalAddressWithOto(
      dependencies,
      context,
      { addressId: "address-1", expectedVersion: 1 }
    )
    expect(result).toEqual({ ok: false, code: "OTO_TIMEOUT" })
    expect(test.insertOrReuseExact).not.toHaveBeenCalled()
    expect(test.appendAudit).not.toHaveBeenCalled()
  })

  it("does not append success audit when binding persistence fails", async () => {
    const test = harness({ bindingPersistenceFailure: true })
    await expect(
      resolveOperationalAddressWithOto(test.dependencies, context, {
        addressId: "address-1",
        expectedVersion: 1,
      })
    ).resolves.toEqual({ ok: false, code: "OTO_PERSISTENCE_FAILED" })
    expect(test.insertOrReuseExact).toHaveBeenCalledOnce()
    expect(test.appendAudit).not.toHaveBeenCalled()
  })
})
