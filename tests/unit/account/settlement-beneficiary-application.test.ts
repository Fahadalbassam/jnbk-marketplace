// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/security/step-up/application", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/security/step-up/application")>()
  return {
    ...actual,
    consumeStepUpEvidence: vi.fn(async () => ({ ok: true, payload: {} })),
  }
})

import {
  buildSettlementBeneficiaryRequestDigest,
  executeCreateInitialSettlementBeneficiary,
  type SettlementBeneficiaryApplicationDependencies,
} from "@/lib/account/settlement-beneficiary/application"
import {
  encryptSettlementBeneficiaryIban,
  fingerprintSettlementBeneficiaryIban,
} from "@/lib/account/settlement-beneficiary/field-protection"
import {
  SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
  SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
  SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
  SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
  SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
  SETTLEMENT_BENEFICIARY_IDEMPOTENCY_LEASE_MS,
  SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RETENTION_POLICY_VERSION,
  SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
  SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
  SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
} from "@/lib/account/settlement-beneficiary/policy"
import { generateSyntheticSaudiIban } from "@/lib/finance/iban"
import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createRepositoryTransactionAttemptIdentity,
  repositoryFailure,
  repositorySuccess,
  type RepositoryContext,
  type TransactionalRepositoryContext,
} from "@/lib/db/repositories/repository.types"
import type { UnsafeCommandIdempotencyV2Record } from "@/lib/db/repositories/unsafe-command-idempotency-document"
import {
  consumeStepUpEvidence,
  createStepUpAuthority,
} from "@/lib/security/step-up/application"
import { issueStepUpEvidenceToken } from "@/lib/security/step-up/evidence"
import type { ClientSession } from "mongodb"

const NOW = new Date("2026-08-27T12:00:00.000Z")
const OWNER_ID = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const IDENTITY_LINK_ID = "identity-link-id"
const WEB_SESSION_ID = "web-session-id"
const STEP_UP_SECRET = "s".repeat(32)
const IBAN = generateSyntheticSaudiIban("settlement-application", "80")
const BENEFICIARY_NAME = "Reviewed User"
const KEY_FINGERPRINT = "a".repeat(64)

const BENEFICIARY_ID = "00000000-0000-4000-8000-000000000101"
const SECURITY_EVENT_ID = "00000000-0000-4000-8000-000000000102"
const NOTIFICATION_ID = "00000000-0000-4000-8000-000000000103"
const IDEMPOTENCY_RECORD_ID = "00000000-0000-4000-8000-000000000104"

function repositoryContext(): RepositoryContext {
  return Object.freeze({
    requestId: "request-settlement-application",
    correlationId: "correlation-settlement-application",
    actorUserId: OWNER_ID,
    securityVersion: 1,
  })
}

function transactionContext(): TransactionalRepositoryContext {
  return Object.freeze({
    ...repositoryContext(),
    session: { inTransaction: vi.fn(() => true) } as unknown as ClientSession,
    transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
  })
}

function stepUpCredential() {
  const authority = createStepUpAuthority({
    db: {
      collection: () => ({
        insertOne: async () => ({ acknowledged: true }),
        findOne: async () => null,
        findOneAndUpdate: async () => null,
      }),
    } as never,
    keyMaterial: STEP_UP_SECRET,
  })
  const bindings = {
    userId: OWNER_ID.toString(),
    identityLinkId: IDENTITY_LINK_ID,
    webSessionId: WEB_SESSION_ID,
    actionFamily: "settlement_beneficiary_write" as const,
    securityVersion: 1,
  }
  const token = issueStepUpEvidenceToken(STEP_UP_SECRET, {
    bindings,
    authenticationContext: "AUTH0_OIDC_FRESH_LOGIN_V1",
    authenticationMethods: ["pwd"],
    authTime: NOW,
    now: NOW,
  }).token
  return Object.freeze({ token, authority, bindings })
}

function applicationInput() {
  return Object.freeze({
    normalizedIban: IBAN,
    normalizedBeneficiaryName: BENEFICIARY_NAME,
    ownerAttestationAccepted: true as const,
    idempotencyKeyFingerprint: KEY_FINGERPRINT,
    stepUpCredential: stepUpCredential(),
  })
}

function applicationContext() {
  return Object.freeze({
    ownerUserId: OWNER_ID,
    identityLinkId: IDENTITY_LINK_ID,
    locale: "en",
    repositoryContext: repositoryContext(),
  })
}

function beneficiaryProjection() {
  return Object.freeze({
    _id: BENEFICIARY_ID,
    documentKind: SETTLEMENT_BENEFICIARY_DOCUMENT_KIND,
    schemaVersion: SETTLEMENT_BENEFICIARY_SCHEMA_VERSION,
    ownerUserId: OWNER_ID,
    country: "SA" as const,
    ibanEnvelope: encryptSettlementBeneficiaryIban({
      beneficiaryId: BENEFICIARY_ID,
      ownerUserId: OWNER_ID,
      normalizedIban: IBAN,
    }),
    ibanProtectionContextVersion:
      SETTLEMENT_BENEFICIARY_IBAN_PROTECTION_CONTEXT_VERSION,
    ibanFingerprint: fingerprintSettlementBeneficiaryIban({
      ownerUserId: OWNER_ID,
      normalizedIban: IBAN,
    }),
    ibanFingerprintDomain: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_DOMAIN,
    ibanFingerprintVersion: SETTLEMENT_BENEFICIARY_IBAN_FINGERPRINT_VERSION,
    ibanLastFour: IBAN.slice(-4),
    bankCode: "80",
    bankRegistryVersion: SETTLEMENT_BENEFICIARY_BANK_REGISTRY_VERSION,
    bankDisplayName: "Al Rajhi Bank",
    beneficiaryName: BENEFICIARY_NAME,
    bic: null,
    status: "VERIFIED" as const,
    verificationMethod: SETTLEMENT_BENEFICIARY_VERIFICATION_METHOD,
    bankOwnershipVerified: false,
    ownerAttestationVersion: SETTLEMENT_BENEFICIARY_OWNER_ATTESTATION_VERSION,
    ownerAttestedAt: NOW,
    verifiedAt: NOW,
    verifiedBy: null,
    changeRequestedAt: null,
    settlementHoldUntil: null,
    supersededById: null,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
  })
}

function v2Record(
  overrides: Partial<UnsafeCommandIdempotencyV2Record> = {}
): UnsafeCommandIdempotencyV2Record {
  const ibanFingerprint = fingerprintSettlementBeneficiaryIban({
    ownerUserId: OWNER_ID,
    normalizedIban: IBAN,
  })
  return Object.freeze({
    recordId: IDEMPOTENCY_RECORD_ID,
    actorUserId: OWNER_ID,
    operation: SETTLEMENT_BENEFICIARY_CREATE_OPERATION,
    keyFingerprint: KEY_FINGERPRINT,
    requestDigest: buildSettlementBeneficiaryRequestDigest({
      ibanFingerprint,
      normalizedBeneficiaryName: BENEFICIARY_NAME,
    }),
    resourceId: BENEFICIARY_ID,
    securityEventId: SECURITY_EVENT_ID,
    notificationId: NOTIFICATION_ID,
    state: "IN_PROGRESS",
    leaseExpiresAt: new Date(NOW.getTime() + 60_000),
    safeResponseRef: null,
    reconcileAfter: null,
    retentionPolicyVersion:
      SETTLEMENT_BENEFICIARY_IDEMPOTENCY_RETENTION_POLICY_VERSION,
    purgeAfter: null,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    ...overrides,
  })
}

function createDependencies(
  overrides: Partial<SettlementBeneficiaryApplicationDependencies> = {}
): SettlementBeneficiaryApplicationDependencies {
  const created = beneficiaryProjection()
  const findV2ByScope = vi
    .fn()
    .mockResolvedValueOnce(repositorySuccess(null))
    .mockResolvedValue(repositorySuccess(v2Record()))
  return Object.freeze({
    settlementBeneficiaries: {
      findAnyByOwner: vi.fn(async () => repositorySuccess(null)),
      createInitialVerifiedBeneficiary: vi.fn(async () =>
        repositorySuccess(created)
      ),
      findByOwnerAndId: vi.fn(async () => repositorySuccess(created)),
    },
    unsafeCommandIdempotency: {
      findV2ByScope,
      claimSettlementBeneficiaryV2: vi.fn(async () =>
        repositorySuccess({
          claimed: true,
          record: v2Record(),
        })
      ),
      reacquireSettlementBeneficiaryLeaseV2: vi.fn(),
      completeSettlementBeneficiaryV2: vi.fn(async () =>
        repositorySuccess(v2Record({ state: "COMPLETED", version: 2 }))
      ),
      markSettlementBeneficiaryRetryableV2: vi.fn(),
      markSettlementBeneficiaryTerminalV2: vi.fn(),
      markSettlementBeneficiaryUncertainV2: vi.fn(),
    },
    accountSecurityEvents: {
      appendSettlementBeneficiaryAdded: vi.fn(async () =>
        repositorySuccess({ _id: SECURITY_EVENT_ID } as never)
      ),
    },
    notifications: {
      insertIntent: vi.fn(async () =>
        repositorySuccess({ _id: NOTIFICATION_ID } as never)
      ),
    },
    runTransaction: vi.fn(async (_ctx, run) => {
      const result = await run(transactionContext())
      if (result.ok) {
        return { ok: true as const, value: result.value }
      }
      return {
        ok: false as const,
        code: "BUSINESS_OPERATION_REJECTED" as const,
        mayHaveCommitted: false as const,
        retryBusinessCommand: false as const,
        failure: result,
      }
    }),
    now: () => NOW,
    createId: (() => {
      const ids = [
        BENEFICIARY_ID,
        SECURITY_EVENT_ID,
        NOTIFICATION_ID,
        IDEMPOTENCY_RECORD_ID,
      ]
      let index = 0
      return () => ids[index++] ?? BENEFICIARY_ID
    })(),
    ...overrides,
  })
}

describe("settlement beneficiary application", () => {
  beforeEach(() => {
    vi.mocked(consumeStepUpEvidence).mockReset()
    vi.mocked(consumeStepUpEvidence).mockResolvedValue({
      ok: true,
      payload: {},
    } as never)
  })

  it("builds a stable owner-bound request digest without raw IBAN", () => {
    const ibanFingerprint = fingerprintSettlementBeneficiaryIban({
      ownerUserId: OWNER_ID,
      normalizedIban: IBAN,
    })
    const first = buildSettlementBeneficiaryRequestDigest({
      ibanFingerprint,
      normalizedBeneficiaryName: BENEFICIARY_NAME,
    })
    const second = buildSettlementBeneficiaryRequestDigest({
      ibanFingerprint,
      normalizedBeneficiaryName: BENEFICIARY_NAME,
    })

    expect(first).toBe(second)
    expect(first).toMatch(/^[a-f0-9]{64}$/)
    expect(first).not.toContain(IBAN)
    expect(first).not.toContain(BENEFICIARY_NAME)
  })

  it("creates a verified beneficiary through claim and transaction", async () => {
    const dependencies = createDependencies()
    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      statusCode: 201,
      value: {
        beneficiaryId: BENEFICIARY_ID,
        verificationStatus: "VERIFIED",
        verificationMethod: "OWNER_ATTESTED_STRUCTURAL_V1",
        bankOwnershipVerified: false,
      },
    })
    expect(
      dependencies.unsafeCommandIdempotency.claimSettlementBeneficiaryV2
    ).toHaveBeenCalledOnce()
    expect(dependencies.runTransaction).toHaveBeenCalledOnce()
    const serialized = JSON.stringify(dependencies)
    expect(serialized).not.toContain(IBAN)
    expect(serialized).not.toContain(BENEFICIARY_NAME)
    expect(serialized).not.toContain(stepUpCredential().token)
  })

  it("replays a completed command without rerunning the transaction", async () => {
    const completed = v2Record({
      state: "COMPLETED",
      leaseExpiresAt: null,
      safeResponseRef: {
        resultKind: "settlement_beneficiary_created",
        resourceId: BENEFICIARY_ID,
        resourceVersion: 1,
        statusCode: 201,
      },
      version: 2,
    })
    const dependencies = createDependencies({
      unsafeCommandIdempotency: {
        findV2ByScope: vi.fn(async () => repositorySuccess(completed)),
        claimSettlementBeneficiaryV2: vi.fn(),
        reacquireSettlementBeneficiaryLeaseV2: vi.fn(),
        completeSettlementBeneficiaryV2: vi.fn(),
        markSettlementBeneficiaryRetryableV2: vi.fn(),
        markSettlementBeneficiaryTerminalV2: vi.fn(),
        markSettlementBeneficiaryUncertainV2: vi.fn(),
      },
    })

    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      statusCode: 201,
      idempotent: true,
    })
    expect(dependencies.runTransaction).not.toHaveBeenCalled()
    expect(
      dependencies.unsafeCommandIdempotency.claimSettlementBeneficiaryV2
    ).not.toHaveBeenCalled()
  })

  it("replays the original response version after a later lifecycle change", async () => {
    const completed = v2Record({
      state: "COMPLETED",
      leaseExpiresAt: null,
      safeResponseRef: {
        resultKind: "settlement_beneficiary_created",
        resourceId: BENEFICIARY_ID,
        resourceVersion: 1,
        statusCode: 201,
      },
      version: 2,
    })
    const later = Object.freeze({
      ...beneficiaryProjection(),
      status: "SUPERSEDED" as const,
      supersededById: "00000000-0000-4000-8000-000000000202",
      changeRequestedAt: new Date(NOW.getTime() + 1_000),
      updatedAt: new Date(NOW.getTime() + 2_000),
      version: 3,
    })
    const dependencies = createDependencies({
      settlementBeneficiaries: {
        findAnyByOwner: vi.fn(),
        createInitialVerifiedBeneficiary: vi.fn(),
        findByOwnerAndId: vi.fn(async () => repositorySuccess(later)),
      },
      unsafeCommandIdempotency: {
        findV2ByScope: vi.fn(async () => repositorySuccess(completed)),
        claimSettlementBeneficiaryV2: vi.fn(),
        reacquireSettlementBeneficiaryLeaseV2: vi.fn(),
        completeSettlementBeneficiaryV2: vi.fn(),
        markSettlementBeneficiaryRetryableV2: vi.fn(),
        markSettlementBeneficiaryTerminalV2: vi.fn(),
        markSettlementBeneficiaryUncertainV2: vi.fn(),
      },
    })

    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      idempotent: true,
      value: {
        verificationStatus: "VERIFIED",
        version: 1,
      },
    })
  })

  it("replays only the exact completed claim after an unknown commit result", async () => {
    const active = v2Record()
    const completed = v2Record({
      state: "COMPLETED",
      leaseExpiresAt: null,
      safeResponseRef: {
        resultKind: "settlement_beneficiary_created",
        resourceId: BENEFICIARY_ID,
        resourceVersion: 1,
        statusCode: 201,
      },
      version: 2,
    })
    const findV2ByScope = vi
      .fn()
      .mockResolvedValueOnce(repositorySuccess(null))
      .mockResolvedValueOnce(repositorySuccess(active))
      .mockResolvedValueOnce(repositorySuccess(completed))
    const markUncertain = vi.fn()
    const dependencies = createDependencies({
      unsafeCommandIdempotency: {
        ...createDependencies().unsafeCommandIdempotency,
        findV2ByScope,
        claimSettlementBeneficiaryV2: vi.fn(async () =>
          repositorySuccess({ claimed: true, record: active })
        ),
        markSettlementBeneficiaryUncertainV2: markUncertain,
      },
      runTransaction: vi.fn(async (_ctx, run) => {
        const candidate = await run(transactionContext())
        expect(candidate.ok).toBe(true)
        return {
          ok: false as const,
          code: "UNKNOWN_COMMIT_RESULT" as const,
          mayHaveCommitted: true as const,
          retryBusinessCommand: false as const,
        }
      }),
    })

    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result).toMatchObject({
      ok: true,
      statusCode: 201,
      idempotent: true,
    })
    expect(findV2ByScope).toHaveBeenCalledTimes(3)
    expect(markUncertain).not.toHaveBeenCalled()
  })

  it.each([
    {
      label: "request digest",
      overrides: { requestDigest: "b".repeat(64) },
    },
    {
      label: "record id",
      overrides: { recordId: "00000000-0000-4000-8000-000000000201" },
    },
    {
      label: "resource id",
      overrides: { resourceId: "00000000-0000-4000-8000-000000000202" },
    },
    {
      label: "security event id",
      overrides: {
        securityEventId: "00000000-0000-4000-8000-000000000203",
      },
    },
    {
      label: "notification id",
      overrides: { notificationId: "00000000-0000-4000-8000-000000000204" },
    },
  ])(
    "quarantines an unknown-commit reread with a mismatched $label",
    async ({ overrides }) => {
      const active = v2Record()
      const identityMismatch = v2Record(overrides)
      const completed = v2Record({
        ...overrides,
        state: "COMPLETED",
        leaseExpiresAt: null,
        safeResponseRef: {
          resultKind: "settlement_beneficiary_created",
          resourceId: identityMismatch.resourceId,
          resourceVersion: 1,
          statusCode: 201,
        },
        version: 2,
      })
      const replayProjection = Object.freeze({
        ...beneficiaryProjection(),
        _id: completed.resourceId,
        ibanEnvelope: encryptSettlementBeneficiaryIban({
          beneficiaryId: completed.resourceId,
          ownerUserId: OWNER_ID,
          normalizedIban: IBAN,
        }),
      })
      const markUncertain = vi.fn(async () =>
        repositorySuccess(
          v2Record({
            state: "UNCERTAIN_RECONCILIATION_REQUIRED",
            leaseExpiresAt: null,
            reconcileAfter: new Date(NOW.getTime() + 60_000),
            version: 2,
          })
        )
      )
      const dependencies = createDependencies({
        settlementBeneficiaries: {
          findAnyByOwner: vi.fn(async () => repositorySuccess(null)),
          createInitialVerifiedBeneficiary: vi.fn(async () =>
            repositorySuccess(beneficiaryProjection())
          ),
          findByOwnerAndId: vi.fn(async () =>
            repositorySuccess(replayProjection)
          ),
        },
        unsafeCommandIdempotency: {
          ...createDependencies().unsafeCommandIdempotency,
          findV2ByScope: vi
            .fn()
            .mockResolvedValueOnce(repositorySuccess(null))
            .mockResolvedValueOnce(repositorySuccess(active))
            .mockResolvedValueOnce(repositorySuccess(completed)),
          claimSettlementBeneficiaryV2: vi.fn(async () =>
            repositorySuccess({ claimed: true, record: active })
          ),
          markSettlementBeneficiaryUncertainV2: markUncertain,
        },
        runTransaction: vi.fn(async (_ctx, run) => {
          const candidate = await run(transactionContext())
          expect(candidate.ok).toBe(true)
          return {
            ok: false as const,
            code: "UNKNOWN_COMMIT_RESULT" as const,
            mayHaveCommitted: true as const,
            retryBusinessCommand: false as const,
          }
        }),
      })

      const result = await executeCreateInitialSettlementBeneficiary(
        applicationContext(),
        applicationInput(),
        dependencies
      )

      expect(result).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
      expect(markUncertain).toHaveBeenCalledOnce()
      expect(
        dependencies.settlementBeneficiaries.findByOwnerAndId
      ).not.toHaveBeenCalled()
    }
  )

  it.each([
    {
      label: "retryable",
      state: "FAILED_RETRYABLE" as const,
      leaseExpiresAt: null,
    },
    {
      label: "expired in-progress",
      state: "IN_PROGRESS" as const,
      leaseExpiresAt: new Date(NOW.getTime() - 1),
    },
  ])(
    "reacquires a $label claim with a fresh future lease",
    async ({ state, leaseExpiresAt }) => {
      const failed = v2Record({
        state,
        leaseExpiresAt,
        version: 2,
      })
      const reacquireTime = new Date(NOW.getTime() + 1_000)
      const transactionTime = new Date(NOW.getTime() + 2_000)
      const reacquired = v2Record({
        state: "IN_PROGRESS",
        leaseExpiresAt: new Date(
          reacquireTime.getTime() + SETTLEMENT_BENEFICIARY_IDEMPOTENCY_LEASE_MS
        ),
        updatedAt: reacquireTime,
        version: 3,
      })
      const reacquire = vi.fn(async (_ctx, record, leaseExpiresAt) => {
        expect(record).toBe(failed)
        expect(leaseExpiresAt).toEqual(
          new Date(
            reacquireTime.getTime() +
              SETTLEMENT_BENEFICIARY_IDEMPOTENCY_LEASE_MS
          )
        )
        return repositorySuccess(reacquired)
      })
      const dependencies = createDependencies({
        unsafeCommandIdempotency: {
          ...createDependencies().unsafeCommandIdempotency,
          findV2ByScope: vi
            .fn()
            .mockResolvedValueOnce(repositorySuccess(failed))
            .mockResolvedValue(repositorySuccess(reacquired)),
          claimSettlementBeneficiaryV2: vi.fn(),
          reacquireSettlementBeneficiaryLeaseV2: reacquire,
        },
        now: vi
          .fn()
          .mockReturnValueOnce(NOW)
          .mockReturnValueOnce(reacquireTime)
          .mockReturnValue(transactionTime),
      })

      const result = await executeCreateInitialSettlementBeneficiary(
        applicationContext(),
        applicationInput(),
        dependencies
      )

      expect(result.ok).toBe(true)
      expect(reacquire).toHaveBeenCalledOnce()
      expect(
        dependencies.unsafeCommandIdempotency.claimSettlementBeneficiaryV2
      ).not.toHaveBeenCalled()
    }
  )

  it("uses a fresh trusted time for each transaction attempt", async () => {
    const attemptOne = new Date(NOW.getTime() + 60_000)
    const attemptTwo = new Date(NOW.getTime() + 120_000)
    const active = v2Record({
      leaseExpiresAt: new Date(NOW.getTime() + 10 * 60_000),
    })
    const times = [NOW, attemptOne, attemptTwo]
    const findV2ByScope = vi
      .fn()
      .mockResolvedValueOnce(repositorySuccess(null))
      .mockResolvedValue(repositorySuccess(active))
    const dependencies = createDependencies({
      unsafeCommandIdempotency: {
        findV2ByScope,
        claimSettlementBeneficiaryV2: vi.fn(async () =>
          repositorySuccess({ claimed: true, record: active })
        ),
        reacquireSettlementBeneficiaryLeaseV2: vi.fn(),
        completeSettlementBeneficiaryV2: vi.fn(async () =>
          repositorySuccess(v2Record({ state: "COMPLETED", version: 2 }))
        ),
        markSettlementBeneficiaryRetryableV2: vi.fn(),
        markSettlementBeneficiaryTerminalV2: vi.fn(),
        markSettlementBeneficiaryUncertainV2: vi.fn(),
      },
      now: () => times.shift() ?? attemptTwo,
      runTransaction: vi.fn(async (_ctx, run) => {
        const first = await run(transactionContext())
        expect(first.ok).toBe(true)
        const second = await run(transactionContext())
        if (!second.ok) {
          return {
            ok: false as const,
            code: "BUSINESS_OPERATION_REJECTED" as const,
            mayHaveCommitted: false as const,
            retryBusinessCommand: false as const,
            failure: second,
          }
        }
        return { ok: true as const, value: second.value }
      }),
    })

    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result.ok).toBe(true)
    const consumeTimes = vi
      .mocked(consumeStepUpEvidence)
      .mock.calls.map((call) => call[4])
    expect(consumeTimes).toEqual([attemptOne, attemptTwo])
    expect(findV2ByScope).toHaveBeenCalledTimes(3)
  })

  it("rejects an expired Stage-2 lease before history or evidence consumption", async () => {
    const active = v2Record({
      leaseExpiresAt: new Date(NOW.getTime() + 30_000),
    })
    const history = vi.fn(async () => repositorySuccess(null))
    const dependencies = createDependencies({
      settlementBeneficiaries: {
        findAnyByOwner: history,
        createInitialVerifiedBeneficiary: vi.fn(),
        findByOwnerAndId: vi.fn(),
      },
      unsafeCommandIdempotency: {
        findV2ByScope: vi
          .fn()
          .mockResolvedValueOnce(repositorySuccess(null))
          .mockResolvedValue(repositorySuccess(active)),
        claimSettlementBeneficiaryV2: vi.fn(async () =>
          repositorySuccess({ claimed: true, record: active })
        ),
        reacquireSettlementBeneficiaryLeaseV2: vi.fn(),
        completeSettlementBeneficiaryV2: vi.fn(),
        markSettlementBeneficiaryRetryableV2: vi.fn(),
        markSettlementBeneficiaryTerminalV2: vi.fn(),
        markSettlementBeneficiaryUncertainV2: vi.fn(async () =>
          repositorySuccess(
            v2Record({
              state: "UNCERTAIN_RECONCILIATION_REQUIRED",
              leaseExpiresAt: null,
              version: 2,
            })
          )
        ),
      },
      now: vi
        .fn()
        .mockReturnValueOnce(NOW)
        .mockReturnValue(new Date(NOW.getTime() + 60_000)),
    })

    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result).toEqual({ ok: false, code: "WRITE_OUTCOME_UNCERTAIN" })
    expect(history).not.toHaveBeenCalled()
    expect(consumeStepUpEvidence).not.toHaveBeenCalled()
  })

  it("distinguishes step-up denial from an internal document validation failure", async () => {
    vi.mocked(consumeStepUpEvidence).mockResolvedValueOnce({
      ok: false,
      reason: "expired",
    })
    const markRetryable = vi.fn(async () =>
      repositorySuccess(
        v2Record({
          state: "FAILED_RETRYABLE",
          leaseExpiresAt: null,
          version: 2,
        })
      )
    )
    const denied = createDependencies({
      unsafeCommandIdempotency: {
        ...createDependencies().unsafeCommandIdempotency,
        findV2ByScope: vi
          .fn()
          .mockResolvedValueOnce(repositorySuccess(null))
          .mockResolvedValue(repositorySuccess(v2Record())),
        markSettlementBeneficiaryRetryableV2: markRetryable,
      },
    })
    await expect(
      executeCreateInitialSettlementBeneficiary(
        applicationContext(),
        applicationInput(),
        denied
      )
    ).resolves.toEqual({ ok: false, code: "STEP_UP_REQUIRED" })

    vi.mocked(consumeStepUpEvidence).mockResolvedValueOnce({
      ok: false,
      reason: "replay_unavailable",
    })
    const replayUnavailable = createDependencies({
      unsafeCommandIdempotency: {
        ...createDependencies().unsafeCommandIdempotency,
        findV2ByScope: vi
          .fn()
          .mockResolvedValueOnce(repositorySuccess(null))
          .mockResolvedValue(repositorySuccess(v2Record())),
        markSettlementBeneficiaryRetryableV2: markRetryable,
      },
    })
    await expect(
      executeCreateInitialSettlementBeneficiary(
        applicationContext(),
        applicationInput(),
        replayUnavailable
      )
    ).resolves.toEqual({ ok: false, code: "DEPENDENCY_UNAVAILABLE" })

    vi.mocked(consumeStepUpEvidence).mockResolvedValue({
      ok: true,
      payload: {},
    } as never)
    const invalidDocument = createDependencies({
      settlementBeneficiaries: {
        findAnyByOwner: vi.fn(async () => repositorySuccess(null)),
        createInitialVerifiedBeneficiary: vi.fn(async () =>
          repositoryFailure("VALIDATION_FAILED", "Beneficiary is invalid")
        ),
        findByOwnerAndId: vi.fn(),
      },
      unsafeCommandIdempotency: {
        ...createDependencies().unsafeCommandIdempotency,
        findV2ByScope: vi
          .fn()
          .mockResolvedValueOnce(repositorySuccess(null))
          .mockResolvedValue(repositorySuccess(v2Record())),
        markSettlementBeneficiaryRetryableV2: markRetryable,
      },
    })
    await expect(
      executeCreateInitialSettlementBeneficiary(
        applicationContext(),
        applicationInput(),
        invalidDocument
      )
    ).resolves.toEqual({ ok: false, code: "INTERNAL_ERROR" })
  })

  it("returns digest mismatch without business mutation", async () => {
    const dependencies = createDependencies({
      unsafeCommandIdempotency: {
        findV2ByScope: vi.fn(async () =>
          repositorySuccess(
            v2Record({
              requestDigest: "b".repeat(64),
            })
          )
        ),
        claimSettlementBeneficiaryV2: vi.fn(),
        reacquireSettlementBeneficiaryLeaseV2: vi.fn(),
        completeSettlementBeneficiaryV2: vi.fn(),
        markSettlementBeneficiaryRetryableV2: vi.fn(),
        markSettlementBeneficiaryTerminalV2: vi.fn(),
        markSettlementBeneficiaryUncertainV2: vi.fn(),
      },
    })

    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result).toEqual({
      ok: false,
      code: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST",
    })
    expect(dependencies.runTransaction).not.toHaveBeenCalled()
  })

  it("returns in-progress with bounded retry guidance", async () => {
    const leaseExpiresAt = new Date(NOW.getTime() + 90_000)
    const dependencies = createDependencies({
      unsafeCommandIdempotency: {
        findV2ByScope: vi.fn(async () =>
          repositorySuccess(
            v2Record({
              state: "IN_PROGRESS",
              leaseExpiresAt,
            })
          )
        ),
        claimSettlementBeneficiaryV2: vi.fn(),
        reacquireSettlementBeneficiaryLeaseV2: vi.fn(),
        completeSettlementBeneficiaryV2: vi.fn(),
        markSettlementBeneficiaryRetryableV2: vi.fn(),
        markSettlementBeneficiaryTerminalV2: vi.fn(),
        markSettlementBeneficiaryUncertainV2: vi.fn(),
      },
    })

    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result).toMatchObject({
      ok: false,
      code: "IDEMPOTENCY_OPERATION_IN_PROGRESS",
      retryAfterSeconds: 90,
    })
    expect(dependencies.runTransaction).not.toHaveBeenCalled()
  })

  it("maps existing owner history to BENEFICIARY_ALREADY_EXISTS", async () => {
    const markTerminal = vi.fn(async () =>
      repositorySuccess(v2Record({ state: "FAILED_TERMINAL", version: 2 }))
    )
    const dependencies = createDependencies({
      settlementBeneficiaries: {
        findAnyByOwner: vi.fn(async () =>
          repositorySuccess({
            _id: BENEFICIARY_ID,
            status: "SUPERSEDED" as const,
          })
        ),
        createInitialVerifiedBeneficiary: vi.fn(),
        findByOwnerAndId: vi.fn(),
      },
      unsafeCommandIdempotency: {
        findV2ByScope: vi
          .fn()
          .mockResolvedValueOnce(repositorySuccess(null))
          .mockResolvedValue(repositorySuccess(v2Record())),
        claimSettlementBeneficiaryV2: vi.fn(async () =>
          repositorySuccess({
            claimed: true,
            record: v2Record(),
          })
        ),
        reacquireSettlementBeneficiaryLeaseV2: vi.fn(),
        completeSettlementBeneficiaryV2: vi.fn(),
        markSettlementBeneficiaryRetryableV2: vi.fn(),
        markSettlementBeneficiaryTerminalV2: markTerminal,
        markSettlementBeneficiaryUncertainV2: vi.fn(),
      },
    })

    const result = await executeCreateInitialSettlementBeneficiary(
      applicationContext(),
      applicationInput(),
      dependencies
    )

    expect(result).toEqual({
      ok: false,
      code: "BENEFICIARY_ALREADY_EXISTS",
    })
    expect(
      dependencies.settlementBeneficiaries.createInitialVerifiedBeneficiary
    ).not.toHaveBeenCalled()
  })
})
