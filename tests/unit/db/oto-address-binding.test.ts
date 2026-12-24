import type { ClientSession, Db } from "mongodb"
import { describe, expect, it, vi } from "vitest"

import {
  computeOtoResolutionResponseDigest,
  evaluateCurrentOtoResolutionBinding,
  CURRENT_OTO_RESOLUTION_POLICY,
} from "@/lib/account/addresses/provider-binding"
import {
  OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS,
  createOtoAddressBindingDocument,
  deriveOtoAddressBindingDocumentId,
  otoAddressBindingDocumentSchema,
  parseOtoAddressBindingDocument,
  toOtoAddressResolutionBinding,
} from "@/lib/db/repositories/oto-address-binding-document"
import { OtoAddressBindingRepository } from "@/lib/db/repositories/oto-address-binding.repository"
import { INDEX_MANIFEST } from "@/lib/db/index-manifest"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createRepositoryTransactionAttemptIdentity,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import {
  createOperationalAddress,
  createOtoResolutionBinding,
  createOtoShortAddressProjection,
} from "@/tests/unit/account/operational-address-fixtures"

const OWNER = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const OTHER_OWNER = parseInternalUserId("22222222-2222-4222-8222-222222222222")

function reidentify(
  document: ReturnType<typeof createOtoAddressBindingDocument>,
  changes: Partial<
    Pick<
      typeof document,
      "ownerUserId" | "addressId" | "addressVersion" | "locationRevision"
    >
  >
) {
  const changed = { ...document, ...changes }
  return {
    ...changed,
    _id: deriveOtoAddressBindingDocumentId({
      ownerUserId: changed.ownerUserId,
      addressId: changed.addressId,
      addressVersion: changed.addressVersion,
      locationRevision: changed.locationRevision,
      responseDigest: changed.responseDigest,
      resolvedAt: changed.resolvedAt.toISOString(),
    }),
  }
}

function transactionContext(): TransactionalRepositoryContext {
  return {
    requestId: "request-binding",
    correlationId: "correlation-binding",
    actorUserId: OWNER,
    securityVersion: 1,
    session: {
      inTransaction: () => true,
    } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  }
}

describe("OTO address binding persistence contract", () => {
  it("serializes no precise address PII or provider response at rest", () => {
    const address = createOperationalAddress()
    const binding = createOtoResolutionBinding(address)
    const document = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding,
    })
    const serialized = JSON.stringify(document)

    expect(document).toMatchObject({
      schemaVersion: 2,
      version: 1,
      ownerUserId: OWNER,
      provider: "OTO",
      bindingKind: "SHORT_ADDRESS_RESOLUTION",
      addressId: address.addressId,
      addressVersion: address.addressVersion,
      locationRevision: address.locationRevision,
      status: "RESOLVED",
      encryptedResolutionPii: {
        format: "jnbk-field-v1",
        keyVersion: 1,
      },
      precisePiiPurgedAt: null,
    })
    for (const plaintext of [
      binding.normalizedShortAddressCode,
      binding.resolvedProjection.nationalAddress.buildingNumber,
      binding.resolvedProjection.nationalAddress.street,
      binding.resolvedProjection.nationalAddress.additionalNumber,
      binding.resolvedProjection.nationalAddress.postalCode,
      binding.resolvedProjection.nationalAddress.formattedAddress,
      String(binding.resolvedProjection.coordinates?.latitude),
      String(binding.resolvedProjection.coordinates?.longitude),
    ]) {
      expect(serialized).not.toContain(plaintext)
    }
    expect(serialized).not.toMatch(
      /rawResponse|refreshToken|accessToken|countrySettings|accountSettings/i
    )
    expect(
      otoAddressBindingDocumentSchema.safeParse({
        ...document,
        rawResponse: { secret: "forbidden" },
      }).success
    ).toBe(false)
  })

  it("round-trips a closed binding without exposing crypto metadata", () => {
    const address = createOperationalAddress()
    const expected = createOtoResolutionBinding(address)
    const document = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: expected,
    })
    const binding = toOtoAddressResolutionBinding(document)

    expect(binding).toEqual(expected)
    expect(binding.responseDigest).toBe(
      computeOtoResolutionResponseDigest(
        binding.resolvedProjection,
        binding.canonicalLocation
      )
    )
    expect(JSON.stringify(binding)).not.toMatch(
      /encryptedResolutionPii|ciphertext|keyVersion|jnbk-field-v1/i
    )
    expect(Object.isFrozen(binding)).toBe(true)
    expect(Object.isFrozen(binding.resolvedProjection.nationalAddress)).toBe(
      true
    )
  })

  it.each([
    ["owner", { ownerUserId: OTHER_OWNER }],
    ["address", { addressId: "address-2" }],
    ["address revision", { addressVersion: 4 }],
  ])("rejects ciphertext rebound to another %s", (_label, changes) => {
    const document = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: createOtoResolutionBinding(),
    })
    expect(() =>
      toOtoAddressResolutionBinding(reidentify(document, changes))
    ).toThrow()
  })

  it("fails closed on ciphertext tamper and unsupported envelopes", () => {
    const document = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: createOtoResolutionBinding(),
    })
    const envelope = document.encryptedResolutionPii!
    const tamperedCiphertext = `${
      envelope.ciphertext.startsWith("A") ? "B" : "A"
    }${envelope.ciphertext.slice(1)}`

    expect(() =>
      toOtoAddressResolutionBinding({
        ...document,
        encryptedResolutionPii: {
          ...envelope,
          ciphertext: tamperedCiphertext,
        },
      })
    ).toThrow()
    expect(
      otoAddressBindingDocumentSchema.safeParse({
        ...document,
        encryptedResolutionPii: { ...envelope, format: "unknown-envelope" },
      }).success
    ).toBe(false)
  })

  it("rejects ciphertext replacement and reconstructed projection mutation by digest", () => {
    const address = createOperationalAddress()
    const originalBinding = createOtoResolutionBinding(address)
    expect(() =>
      createOtoAddressBindingDocument({
        ownerUserId: OWNER,
        binding: { ...originalBinding, responseDigest: "0".repeat(64) },
      })
    ).toThrow("DIGEST_MISMATCH")
    const replacementProjection = createOtoShortAddressProjection({
      nationalAddress: {
        ...originalBinding.resolvedProjection.nationalAddress,
        street: "Replacement Street",
        formattedAddress: "Replacement formatted address",
      },
    })
    const replacementBinding = createOtoResolutionBinding(address, {
      resolvedProjection: replacementProjection,
      responseDigest: computeOtoResolutionResponseDigest(
        replacementProjection,
        address.location
      ),
    })
    const original = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: originalBinding,
    })
    const replacement = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: replacementBinding,
    })

    expect(() =>
      toOtoAddressResolutionBinding({
        ...original,
        encryptedResolutionPii: replacement.encryptedResolutionPii,
      })
    ).toThrow("DIGEST_MISMATCH")

    const reconstructed = toOtoAddressResolutionBinding(original)
    const mutated = {
      ...reconstructed,
      resolvedProjection: replacementProjection,
    }
    const evaluation = evaluateCurrentOtoResolutionBinding({
      binding: mutated,
      address: {
        addressId: address.addressId,
        addressVersion: address.addressVersion,
        locationRevision: address.locationRevision,
        shortAddressCode:
          address.nationalAddress.mode === "SHORT_ADDRESS"
            ? address.nationalAddress.shortAddressCode
            : "",
        canonicalLocation: address.location,
      },
      currentPolicy: CURRENT_OTO_RESOLUTION_POLICY,
      evaluatedAt: "2026-08-14T12:00:00.000Z",
    })
    expect(evaluation.current).toBe(false)
    expect(evaluation.reasons).toContainEqual({
      code: "OTO_RESOLUTION_DIGEST_MISMATCH",
    })
  })

  it("enforces bounded precise-PII retention and rejects missing or invalid deadlines", () => {
    const document = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: createOtoResolutionBinding(),
    })
    expect(document.precisePiiPurgeAfter.getTime()).toBe(
      document.policyValidUntil.getTime() +
        OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS
    )

    const missingDeadline = Object.fromEntries(
      Object.entries(document).filter(([key]) => key !== "precisePiiPurgeAfter")
    )
    expect(
      otoAddressBindingDocumentSchema.safeParse(missingDeadline).success
    ).toBe(false)
    expect(
      otoAddressBindingDocumentSchema.safeParse({
        ...document,
        precisePiiPurgeAfter: new Date(
          document.policyValidUntil.getTime() +
            OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS +
            1
        ),
      }).success
    ).toBe(false)
  })

  it("keeps stale evidence non-current before physical PII purge", () => {
    const address = createOperationalAddress()
    const document = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: createOtoResolutionBinding(address),
    })
    const staleAt = new Date("2026-08-14T12:00:00.000Z")
    const stale = parseOtoAddressBindingDocument({
      ...document,
      status: "STALE",
      statusChangedAt: staleAt,
      precisePiiPurgeAfter: new Date(
        staleAt.getTime() + OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS
      ),
      updatedAt: staleAt,
    })
    const binding = toOtoAddressResolutionBinding(stale)
    const evaluation = evaluateCurrentOtoResolutionBinding({
      binding,
      address: {
        addressId: address.addressId,
        addressVersion: address.addressVersion,
        locationRevision: address.locationRevision,
        shortAddressCode:
          address.nationalAddress.mode === "SHORT_ADDRESS"
            ? address.nationalAddress.shortAddressCode
            : "",
        canonicalLocation: address.location,
      },
      currentPolicy: CURRENT_OTO_RESOLUTION_POLICY,
      evaluatedAt: staleAt.toISOString(),
    })
    expect(stale.encryptedResolutionPii).not.toBeNull()
    expect(evaluation.current).toBe(false)
    expect(evaluation.reasons).toContainEqual({
      code: "OTO_RESOLUTION_STATUS_INVALID",
    })

    const purgedAt = new Date(staleAt.getTime() + 1)
    const purged = parseOtoAddressBindingDocument({
      ...stale,
      encryptedResolutionPii: null,
      precisePiiPurgedAt: purgedAt,
      updatedAt: purgedAt,
    })
    expect(() => toOtoAddressResolutionBinding(purged)).toThrow()
  })

  it("updates a stale binding purge deadline without deleting evidence", async () => {
    const updateMany = vi.fn().mockResolvedValue({ acknowledged: true })
    const insertOne = vi.fn().mockResolvedValue({ acknowledged: true })
    const deleteOne = vi.fn()
    const deleteMany = vi.fn()
    const repository = new OtoAddressBindingRepository({
      db: {
        collection: () => ({
          updateMany,
          insertOne,
          deleteOne,
          deleteMany,
        }),
      } as unknown as Db,
    })
    const document = createOtoAddressBindingDocument({
      ownerUserId: OWNER,
      binding: createOtoResolutionBinding(),
    })

    await expect(
      repository.insertOrReuseExact(transactionContext(), document)
    ).resolves.toMatchObject({
      ok: true,
      value: { inserted: true, document },
    })
    const update = updateMany.mock.calls[0]?.[1]
    expect(update).toMatchObject({
      $set: { status: "STALE", statusChangedAt: document.createdAt },
      $min: {
        precisePiiPurgeAfter: new Date(
          document.createdAt.getTime() +
            OTO_ADDRESS_BINDING_PRECISE_PII_RETENTION_MS
        ),
      },
    })
    expect(deleteOne).not.toHaveBeenCalled()
    expect(deleteMany).not.toHaveBeenCalled()
  })

  it("defines four reviewed binding indexes without precise PII", () => {
    const indexes = INDEX_MANIFEST.filter(
      (item) => item.collection === "address_provider_bindings"
    )
    expect(indexes).toHaveLength(4)
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "uq_address_provider_bindings_current_revision",
          unique: true,
          partialFilterExpression: expect.objectContaining({
            schemaVersion: 2,
            status: "RESOLVED",
          }),
        }),
        expect.objectContaining({
          name: "ix_address_provider_bindings_owner_address",
        }),
        expect.objectContaining({
          name: "ix_address_provider_bindings_status_policy_expiry",
        }),
        expect.objectContaining({
          name: "ix_address_provider_bindings_precise_pii_purge",
        }),
      ])
    )
    expect(JSON.stringify(indexes)).not.toMatch(
      /normalizedShortAddressCode|street|postalCode|token|rawResponse|ciphertext/i
    )
  })
})
