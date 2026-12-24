import type { ClientSession } from "mongodb"
import { describe, expect, it } from "vitest"

import {
  createOperationalAddress,
  deleteOperationalAddress,
  getOperationalAddress,
  listOperationalAddresses,
  setDefaultOperationalAddress,
  updateOperationalAddress,
  type OperationalAddressApplicationDependencies,
  type OperationalAddressCommandContext,
  type PreparedOperationalAddressMaterial,
} from "@/lib/account/addresses/application"
import { parseInternalUserId } from "@/lib/db/object-id"
import type { OperationalAddressDocumentV2 } from "@/lib/db/repositories/operational-address-document"
import type { OperationalAddressAuditEventRecord } from "@/lib/db/repositories/service-gig-governance.repository"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"

const OWNER_A = parseInternalUserId("11111111-1111-4111-8111-111111111111")
const OWNER_B = parseInternalUserId("22222222-2222-4222-8222-222222222222")
const NOW = new Date("2026-08-14T12:00:00.000Z")

const context: OperationalAddressCommandContext = Object.freeze({
  ownerUserId: OWNER_A,
  requestId: "request-address-authority",
  correlationId: "correlation-address-authority",
  sourceTransport: "WEB",
  securityVersion: 7,
  sessionRef: "session-safe-ref",
})

function material(
  addressId: string,
  overrides: Partial<PreparedOperationalAddressMaterial> = {}
): PreparedOperationalAddressMaterial {
  return Object.freeze({
    addressId,
    purpose: "buyer_destination" as const,
    label: `Private ${addressId}`,
    contact: {
      name: "Private recipient",
      canonicalSaudiPhone: "+966551234567",
    },
    captureSource: "SHORT_ADDRESS" as const,
    location: {
      countryCode: "SA" as const,
      regionKey: "riyadh-region",
      cityKey: "riyadh",
      districtKey: "al-olaya",
      catalogSource: "JNBK_SA_LOCATION_CATALOG" as const,
      catalogRevision: "jnbk-sa-catalog-2026-08",
    },
    nationalAddress: {
      mode: "SHORT_ADDRESS" as const,
      shortAddressCode: "RHOD3474",
    },
    coordinates: {
      latitude: 24.7136,
      longitude: 46.6753,
      provenance: { source: "SHORT_ADDRESS" as const },
    },
    formattedAddress: "Private formatted address",
    unitOrLine2: "Private unit",
    deliveryInstructions: "Private delivery instructions",
    ...overrides,
  })
}

type ForcedTransactionOutcome = "NONE" | "OUTAGE" | "UNKNOWN_COMMIT"

function createHarness() {
  let committed = new Map<string, OperationalAddressDocumentV2>()
  let committedAudits: OperationalAddressAuditEventRecord[] = []
  let working: Map<string, OperationalAddressDocumentV2> | null = null
  let workingAudits: OperationalAddressAuditEventRecord[] | null = null
  let failNextAudit = false
  let forcedOutcome: ForcedTransactionOutcome = "NONE"
  let serial = Promise.resolve()
  let auditSequence = 0
  let locationSequence = 0

  function documents() {
    return working ?? committed
  }

  function activeFor(ownerUserId: string, purpose: string) {
    return [...documents().values()]
      .filter(
        (document) =>
          document.schemaVersion === 2 &&
          document.ownerUserId === ownerUserId &&
          document.purpose === purpose &&
          document.state === "active"
      )
      .sort(
        (left, right) =>
          left.createdAt.getTime() - right.createdAt.getTime() ||
          left._id.localeCompare(right._id)
      )
  }

  const repository: OperationalAddressApplicationDependencies["repository"] = {
    async listActiveByOwnerAndPurpose(_ctx, ownerUserId, purpose) {
      return repositorySuccess(activeFor(ownerUserId, purpose))
    },
    async findOwnedActiveById(_ctx, ownerUserId, addressId) {
      const document = documents().get(addressId)
      return repositorySuccess(
        document?.ownerUserId === ownerUserId && document.state === "active"
          ? document
          : null
      )
    },
    async findOwnedIncludingInactiveById(_ctx, ownerUserId, addressId) {
      const document = documents().get(addressId)
      return repositorySuccess(
        document?.ownerUserId === ownerUserId ? document : null
      )
    },
    async findDefaultPromotionCandidate(
      _ctx,
      ownerUserId,
      purpose,
      excludedAddressId
    ) {
      return repositorySuccess(
        activeFor(ownerUserId, purpose).find(
          (document) => document._id !== excludedAddressId
        ) ?? null
      )
    },
    async insertExact(_ctx, document) {
      if (documents().has(document._id)) {
        return repositoryFailure("STATE_CONFLICT", "Duplicate address")
      }
      if (
        document.isDefault &&
        activeFor(document.ownerUserId, document.purpose).some(
          (candidate) => candidate.isDefault
        )
      ) {
        return repositoryFailure("STATE_CONFLICT", "Duplicate default")
      }
      documents().set(document._id, document)
      return repositorySuccess(document)
    },
    async replaceOwnedActiveCas(_ctx, replacement, expectedVersion) {
      const current = documents().get(replacement._id)
      if (
        !current ||
        current.ownerUserId !== replacement.ownerUserId ||
        current.state !== "active" ||
        current.version !== expectedVersion
      ) {
        return repositoryFailure("VERSION_CONFLICT", "Address CAS conflict")
      }
      documents().set(replacement._id, replacement)
      return repositorySuccess(replacement)
    },
    async clearActiveDefaultCas(_ctx, input) {
      const current = documents().get(input.addressId)
      if (
        !current ||
        current.ownerUserId !== input.ownerUserId ||
        current.purpose !== input.purpose ||
        current.state !== "active" ||
        !current.isDefault ||
        current.version !== input.expectedVersion
      ) {
        return repositoryFailure("VERSION_CONFLICT", "Default CAS conflict")
      }
      const updated = Object.freeze({
        ...current,
        isDefault: false,
        version: current.version + 1,
        updatedAt: new Date(input.updatedAt),
      })
      documents().set(updated._id, updated)
      return repositorySuccess(updated)
    },
    async setActiveDefaultCas(_ctx, input) {
      const current = documents().get(input.addressId)
      if (
        !current ||
        current.ownerUserId !== input.ownerUserId ||
        current.purpose !== input.purpose ||
        current.state !== "active" ||
        current.isDefault ||
        current.version !== input.expectedVersion ||
        activeFor(input.ownerUserId, input.purpose).some(
          (candidate) => candidate.isDefault
        )
      ) {
        return repositoryFailure("STATE_CONFLICT", "Default invariant conflict")
      }
      const updated = Object.freeze({
        ...current,
        isDefault: true,
        version: current.version + 1,
        updatedAt: new Date(input.updatedAt),
      })
      documents().set(updated._id, updated)
      return repositorySuccess(updated)
    },
    async transitionOwnedActiveToDeletedCas(_ctx, input) {
      const current = documents().get(input.addressId)
      if (
        !current ||
        current.ownerUserId !== input.ownerUserId ||
        current.state !== "active" ||
        current.version !== input.expectedVersion
      ) {
        return repositoryFailure("VERSION_CONFLICT", "Delete CAS conflict")
      }
      const updated = Object.freeze({
        ...current,
        state: "deleted" as const,
        isDefault: false,
        version: current.version + 1,
        updatedAt: new Date(input.updatedAt),
        selectionDisabledAt: new Date(input.stateChangedAt),
        stateChangedAt: new Date(input.stateChangedAt),
        stateChangeReasonCode: "OWNER_DELETION" as const,
        precisePiiPurgeAfter: new Date(input.precisePiiPurgeAfter),
        tombstonePurgeAfter: new Date(input.tombstonePurgeAfter),
      })
      documents().set(updated._id, updated)
      return repositorySuccess(updated)
    },
  }

  const auditRepository: OperationalAddressApplicationDependencies["auditRepository"] =
    {
      async append(_ctx, event) {
        if (failNextAudit) {
          failNextAudit = false
          return repositoryFailure("UNAVAILABLE", "Audit unavailable")
        }
        ;(workingAudits ?? committedAudits).push(
          event as OperationalAddressAuditEventRecord
        )
        return repositorySuccess({ eventId: event.eventId })
      },
    }

  const runTransaction: OperationalAddressApplicationDependencies["runTransaction"] =
    async (repositoryContext, run) => {
      const execute = async () => {
        const mode = forcedOutcome
        forcedOutcome = "NONE"
        if (mode === "OUTAGE") {
          return {
            ok: false as const,
            code: "TRANSACTION_FAILED" as const,
            mayHaveCommitted: false,
            retryBusinessCommand: false as const,
          }
        }
        working = new Map(committed)
        workingAudits = [...committedAudits]
        const candidate = await run({
          ...repositoryContext,
          session: {} as ClientSession,
          transactionAttemptIdentity:
            createRepositoryTransactionAttemptIdentity(),
        })
        if (!candidate.ok) {
          working = null
          workingAudits = null
          return {
            ok: false as const,
            code: "BUSINESS_OPERATION_REJECTED" as const,
            mayHaveCommitted: false,
            retryBusinessCommand: false as const,
            failure: candidate,
          }
        }
        committed = working
        committedAudits = workingAudits
        working = null
        workingAudits = null
        if (mode === "UNKNOWN_COMMIT") {
          return {
            ok: false as const,
            code: "UNKNOWN_COMMIT_RESULT" as const,
            mayHaveCommitted: true,
            retryBusinessCommand: false as const,
          }
        }
        return { ok: true as const, value: candidate.value }
      }
      const outcome = serial.then(execute, execute)
      serial = outcome.then(
        () => undefined,
        () => undefined
      )
      return outcome
    }

  const dependencies: OperationalAddressApplicationDependencies = {
    repository,
    auditRepository,
    runTransaction,
    now: () => new Date(NOW),
    createAuditEventId: () => `audit-event-${++auditSequence}`,
    createLocationRevision: () => `location-revision-${++locationSequence}`,
  }

  return {
    dependencies,
    documents: () => committed,
    audits: () => committedAudits,
    failAuditOnce: () => {
      failNextAudit = true
    },
    forceOutcome: (outcome: ForcedTransactionOutcome) => {
      forcedOutcome = outcome
    },
  }
}

async function createAddress(
  harness: ReturnType<typeof createHarness>,
  addressId: string,
  overrides: Partial<PreparedOperationalAddressMaterial> = {}
) {
  const result = await createOperationalAddress(
    context,
    material(addressId, overrides),
    harness.dependencies
  )
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.code)
  return result.value.address
}

function seedDefaultFlag(
  harness: ReturnType<typeof createHarness>,
  addressId: string,
  isDefault: boolean
) {
  const current = harness.documents().get(addressId)
  if (!current) throw new Error(`Missing seeded address: ${addressId}`)
  harness.documents().set(addressId, Object.freeze({ ...current, isDefault }))
}

describe("operational address application version authority", () => {
  it("creates V2 resources at both version 1 and preserves the first default", async () => {
    const harness = createHarness()
    const first = await createAddress(harness, "address-first")
    const second = await createAddress(harness, "address-second")

    expect(first).toMatchObject({
      version: 1,
      addressVersion: 1,
      isDefault: true,
    })
    expect(second).toMatchObject({
      version: 1,
      addressVersion: 1,
      isDefault: false,
    })
    expect(
      [...harness.documents().values()].filter((document) => document.isDefault)
    ).toHaveLength(1)
  })

  it("separates label, operational, and location version semantics", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-versioned")

    const label = await updateOperationalAddress(
      context,
      {
        addressId: "address-versioned",
        expectedVersion: 1,
        patch: { label: "Renamed privately" },
      },
      harness.dependencies
    )
    expect(label).toMatchObject({
      ok: true,
      value: {
        address: { version: 2, addressVersion: 1 },
        readinessEffect: "NONE",
      },
    })

    const beforeContact = harness.documents().get("address-versioned")!
    const contact = await updateOperationalAddress(
      context,
      {
        addressId: "address-versioned",
        expectedVersion: 2,
        patch: {
          contact: {
            name: "Changed recipient",
            canonicalSaudiPhone: "+966551234568",
          },
        },
      },
      harness.dependencies
    )
    expect(contact).toMatchObject({
      ok: true,
      value: {
        address: { version: 3, addressVersion: 2 },
        readinessEffect: "OTO_RESOLUTION_REQUIRED",
      },
    })
    const afterContact = harness.documents().get("address-versioned")!
    for (const field of Object.keys(beforeContact.encryptedPii) as Array<
      keyof typeof beforeContact.encryptedPii
    >) {
      const priorEnvelope = beforeContact.encryptedPii[field]
      if (typeof priorEnvelope === "object" && priorEnvelope !== null) {
        expect(afterContact.encryptedPii[field]).not.toEqual(priorEnvelope)
      }
    }

    const priorLocationRevision = afterContact.locationRevision
    const location = await updateOperationalAddress(
      context,
      {
        addressId: "address-versioned",
        expectedVersion: 3,
        patch: {
          location: {
            captureSource: "MANUAL",
            location: {
              countryCode: "SA",
              regionKey: "makkah-region",
              cityKey: "jeddah",
              districtKey: "al-hamra",
              catalogSource: "JNBK_SA_LOCATION_CATALOG",
              catalogRevision: "jnbk-sa-catalog-2026-08",
            },
            nationalAddress: {
              mode: "FULL_NATIONAL_ADDRESS",
              buildingNumber: "1234",
              street: "Private Street",
              additionalNumber: "5678",
              districtKey: "al-hamra",
              cityKey: "jeddah",
              postalCode: "23456",
            },
            coordinates: null,
          },
        },
      },
      harness.dependencies
    )
    expect(location).toMatchObject({
      ok: true,
      value: { address: { version: 4, addressVersion: 3 } },
    })
    expect(
      harness.documents().get("address-versioned")!.locationRevision
    ).not.toBe(priorLocationRevision)
  })
})

describe("operational address default and deletion authority", () => {
  it("swaps defaults atomically and defines current-default as idempotent", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-a")
    await createAddress(harness, "address-b")
    const auditsBeforeSwap = harness.audits().length

    const changed = await setDefaultOperationalAddress(
      context,
      { addressId: "address-b", expectedVersion: 1 },
      harness.dependencies
    )
    expect(changed).toMatchObject({
      ok: true,
      value: {
        address: { version: 2, addressVersion: 1, isDefault: true },
        idempotent: false,
      },
    })
    expect(harness.documents().get("address-a")).toMatchObject({
      version: 2,
      addressVersion: 1,
      isDefault: false,
    })
    expect(harness.documents().get("address-b")).toMatchObject({
      version: 2,
      addressVersion: 1,
      isDefault: true,
    })
    expect(harness.audits()).toHaveLength(auditsBeforeSwap + 2)

    const auditsBeforeIdempotency = harness.audits().length
    const idempotent = await setDefaultOperationalAddress(
      context,
      { addressId: "address-b", expectedVersion: 2 },
      harness.dependencies
    )
    expect(idempotent).toMatchObject({
      ok: true,
      value: { address: { version: 2 }, idempotent: true },
    })
    expect(harness.documents().get("address-b")).toMatchObject({
      version: 2,
      addressVersion: 1,
    })
    expect(harness.audits()).toHaveLength(auditsBeforeIdempotency)
  })

  it("rejects two directly seeded defaults when the target is already default", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-a")
    await createAddress(harness, "address-b")
    seedDefaultFlag(harness, "address-b", true)
    const documentsBefore = [...harness.documents().entries()]
    const auditsBefore = [...harness.audits()]

    await expect(
      setDefaultOperationalAddress(
        context,
        { addressId: "address-a", expectedVersion: 1 },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
    expect([...harness.documents().entries()]).toEqual(documentsBefore)
    expect(harness.audits()).toEqual(auditsBefore)
  })

  it("rejects two directly seeded defaults when the target is non-default", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-a")
    await createAddress(harness, "address-b")
    await createAddress(harness, "address-c")
    seedDefaultFlag(harness, "address-b", true)
    const documentsBefore = [...harness.documents().entries()]
    const auditsBefore = [...harness.audits()]

    await expect(
      setDefaultOperationalAddress(
        context,
        { addressId: "address-c", expectedVersion: 1 },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
    expect([...harness.documents().entries()]).toEqual(documentsBefore)
    expect(harness.audits()).toEqual(auditsBefore)
  })

  it("rejects a directly seeded zero-default active group without repair", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-a")
    await createAddress(harness, "address-b")
    seedDefaultFlag(harness, "address-a", false)
    const documentsBefore = [...harness.documents().entries()]
    const auditsBefore = [...harness.audits()]

    await expect(
      setDefaultOperationalAddress(
        context,
        { addressId: "address-b", expectedVersion: 1 },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
    expect([...harness.documents().entries()]).toEqual(documentsBefore)
    expect(harness.audits()).toEqual(auditsBefore)
  })

  it("rejects a label update when the directly seeded default group is corrupt", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-a")
    await createAddress(harness, "address-b")
    seedDefaultFlag(harness, "address-b", true)
    const documentsBefore = [...harness.documents().entries()]
    const auditsBefore = [...harness.audits()]

    await expect(
      updateOperationalAddress(
        context,
        {
          addressId: "address-b",
          expectedVersion: 1,
          patch: { label: "Must not be written" },
        },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
    expect([...harness.documents().entries()]).toEqual(documentsBefore)
    expect(harness.audits()).toEqual(auditsBefore)
  })

  it("rejects an operational update before address-version or encryption writes", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-a")
    await createAddress(harness, "address-b")
    seedDefaultFlag(harness, "address-b", true)
    const documentBefore = harness.documents().get("address-b")!
    const auditsBefore = [...harness.audits()]

    await expect(
      updateOperationalAddress(
        context,
        {
          addressId: "address-b",
          expectedVersion: 1,
          patch: {
            contact: {
              name: "Must not be encrypted",
              canonicalSaudiPhone: "+966551234568",
            },
          },
        },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
    expect(harness.documents().get("address-b")).toBe(documentBefore)
    expect(harness.documents().get("address-b")).toMatchObject({
      version: 1,
      addressVersion: 1,
      encryptedPii: documentBefore.encryptedPii,
    })
    expect(harness.audits()).toEqual(auditsBefore)
  })

  it("promotes by createdAt then ID and permits zero defaults only when empty", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-z")
    await createAddress(harness, "address-b")
    await createAddress(harness, "address-a")

    const deletedDefault = await deleteOperationalAddress(
      context,
      { addressId: "address-z", expectedVersion: 1 },
      harness.dependencies
    )
    expect(deletedDefault).toMatchObject({
      ok: true,
      value: { address: { version: 2, addressVersion: 1, state: "deleted" } },
    })
    expect(harness.documents().get("address-a")).toMatchObject({
      isDefault: true,
      version: 2,
      addressVersion: 1,
    })

    await deleteOperationalAddress(
      context,
      { addressId: "address-b", expectedVersion: 1 },
      harness.dependencies
    )
    await deleteOperationalAddress(
      context,
      { addressId: "address-a", expectedVersion: 2 },
      harness.dependencies
    )
    expect(
      [...harness.documents().values()].filter(
        (document) => document.state === "active" && document.isDefault
      )
    ).toHaveLength(0)
  })

  it("serializes concurrent default changes and default deletion without invariant loss", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-a")
    await createAddress(harness, "address-b")
    await createAddress(harness, "address-c")

    const swaps = await Promise.all([
      setDefaultOperationalAddress(
        context,
        { addressId: "address-b", expectedVersion: 1 },
        harness.dependencies
      ),
      setDefaultOperationalAddress(
        context,
        { addressId: "address-c", expectedVersion: 1 },
        harness.dependencies
      ),
    ])
    expect(swaps.every((result) => result.ok)).toBe(true)
    expect(
      [...harness.documents().values()].filter(
        (document) => document.state === "active" && document.isDefault
      )
    ).toHaveLength(1)

    const current = [...harness.documents().values()].find(
      (document) => document.state === "active" && document.isDefault
    )!
    const deletes = await Promise.all([
      deleteOperationalAddress(
        context,
        { addressId: current._id, expectedVersion: current.version },
        harness.dependencies
      ),
      deleteOperationalAddress(
        context,
        { addressId: current._id, expectedVersion: current.version },
        harness.dependencies
      ),
    ])
    expect(deletes.filter((result) => result.ok)).toHaveLength(1)
    expect(
      [...harness.documents().values()].filter(
        (document) => document.state === "active" && document.isDefault
      )
    ).toHaveLength(1)
  })

  it("rolls back address state when the transactional audit append aborts", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-a")
    await createAddress(harness, "address-b")
    const before = [...harness.documents().entries()]
    harness.failAuditOnce()

    await expect(
      setDefaultOperationalAddress(
        context,
        { addressId: "address-b", expectedVersion: 1 },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    expect([...harness.documents().entries()]).toEqual(before)
  })
})

describe("operational address failure and PII contracts", () => {
  it("normalizes not-found, version, dependency, and uncertain outcomes", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-errors")

    await expect(
      getOperationalAddress(context, "missing", harness.dependencies)
    ).resolves.toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })
    await expect(
      getOperationalAddress(
        { ...context, ownerUserId: OWNER_B },
        "address-errors",
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })
    await expect(
      updateOperationalAddress(
        context,
        {
          addressId: "address-errors",
          expectedVersion: 99,
          patch: { label: "stale" },
        },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "VERSION_CONFLICT" })
    await expect(
      updateOperationalAddress(
        context,
        {
          addressId: "address-errors",
          expectedVersion: 1,
          patch: {
            label: "not accepted",
            version: 500,
          } as never,
        },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
    await expect(
      updateOperationalAddress(
        context,
        {
          addressId: "address-errors",
          expectedVersion: 1,
          patch: { contact: { name: "incomplete" } } as never,
        },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })

    harness.forceOutcome("OUTAGE")
    await expect(
      deleteOperationalAddress(
        context,
        { addressId: "address-errors", expectedVersion: 1 },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })
    harness.forceOutcome("UNKNOWN_COMMIT")
    await expect(
      deleteOperationalAddress(
        context,
        { addressId: "address-errors", expectedVersion: 1 },
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    await expect(
      getOperationalAddress(context, "address-errors", harness.dependencies)
    ).resolves.toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" })

    const conflictHarness = createHarness()
    await createAddress(conflictHarness, "address-no-default")
    const current = conflictHarness.documents().get("address-no-default")!
    conflictHarness.documents().set("address-no-default", {
      ...current,
      isDefault: false,
    })
    await expect(
      setDefaultOperationalAddress(
        context,
        { addressId: "address-no-default", expectedVersion: 1 },
        conflictHarness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "RESOURCE_STATE_INVALID" })
  })

  it("fails the whole list on corrupt ciphertext and keeps durable audit sanitized", async () => {
    const harness = createHarness()
    await createAddress(harness, "address-private")
    const auditText = JSON.stringify(harness.audits())
    for (const forbidden of [
      "Private recipient",
      "+966551234567",
      "RHOD3474",
      "Private formatted address",
      "Private delivery instructions",
      "ciphertext",
      "canonicalPhoneDigest",
    ]) {
      expect(auditText).not.toContain(forbidden)
    }

    const current = harness.documents().get("address-private")!
    harness.documents().set("address-private", {
      ...current,
      encryptedPii: {
        ...current.encryptedPii,
        label: { ...current.encryptedPii.label, tag: "tampered-tag" },
      },
    })
    await expect(
      listOperationalAddresses(
        context,
        "buyer_destination",
        harness.dependencies
      )
    ).resolves.toEqual({ ok: false, code: "DATA_INTEGRITY_FAILURE" })
  })
})
