import { describe, expect, it, vi } from "vitest"

import type { ClientSession } from "mongodb"

import { parseInternalUserId } from "@/lib/db/object-id"
import {
  createRepositoryTransactionAttemptIdentity,
  repositorySuccess,
} from "@/lib/db/repositories/repository.types"
import {
  RECONCILE_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM_EXPECTED,
  createReconcileDevProviderActivationApplyTransactionRun,
  runReconcileDevProviderActivation,
  validateReconcileDevProviderActivationEnv,
} from "@/lib/providers/activation/reconcile-dev-provider-activation"
import { verifyReconcileProviderAccountEligibility } from "@/lib/providers/activation/reconcile-eligibility"
const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const VALID_URI =
  "mongodb+srv://<user>:<password>@cluster0.example.net/?retryWrites=true&w=majority"

const baseEnv = Object.freeze({
  APP_ENV: "development",
  MONGODB_DB_NAME: "jnbk_v2_dev",
  MONGODB_URI: VALID_URI,
  JNBK_DEV_PROVIDER_ACTIVATION_OWNER_USER_ID: OWNER,
})

describe("reconcile dev provider activation env validation", () => {
  it("rejects missing URI", () => {
    expect(
      validateReconcileDevProviderActivationEnv(
        { ...baseEnv, MONGODB_URI: undefined },
        false
      )
    ).toBe("MONGODB_URI is required")
  })

  it("rejects invalid Mongo URI policy", () => {
    expect(
      validateReconcileDevProviderActivationEnv(
        { ...baseEnv, MONGODB_URI: "mongodb://localhost:27017/?tls=true" },
        false
      )
    ).toBe("MONGODB_URI policy validation failed")
  })

  it("rejects wrong APP_ENV", () => {
    expect(
      validateReconcileDevProviderActivationEnv(
        { ...baseEnv, APP_ENV: "production" },
        false
      )
    ).toBe("APP_ENV must be development")
  })

  it("rejects wrong database name", () => {
    expect(
      validateReconcileDevProviderActivationEnv(
        { ...baseEnv, MONGODB_DB_NAME: "jnbk_v2_prod" },
        false
      )
    ).toBe("MONGODB_DB_NAME jnbk_v2_prod is forbidden")
  })

  it("requires apply confirmation", () => {
    expect(validateReconcileDevProviderActivationEnv(baseEnv, true)).toBe(
      "JNBK_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM mismatch"
    )
    expect(
      validateReconcileDevProviderActivationEnv(
        {
          ...baseEnv,
          JNBK_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM:
            RECONCILE_DEV_PROVIDER_ACTIVATION_APPLY_CONFIRM_EXPECTED,
        },
        true
      )
    ).toBeNull()
  })
})

describe("reconcile provider account eligibility", () => {
  it("requires current services.provider grant with persisted securityVersion", async () => {
    const findByUserId = vi.fn(async () =>
      repositorySuccess({
        _id: OWNER,
        accountState: "enabled" as const,
        onboardingState: "completed" as const,
        defaultLocale: "en",
        securityVersion: 9,
        version: 1,
      })
    )
    const findActiveByScope = vi.fn(async () =>
      repositorySuccess(null)
    )

    const result = await verifyReconcileProviderAccountEligibility(
      {
        actorUserId: OWNER,
        requestId: "dev",
        correlationId: "dev",
        securityVersion: 1,
      },
      OWNER,
      new Date("2026-08-25T08:00:00.000Z"),
      {
        users: { findByUserId },
        capabilityGrants: { findActiveByScope },
      }
    )

    expect(result.ok).toBe(false)
    expect(findActiveByScope).toHaveBeenCalledWith(
      expect.objectContaining({ securityVersion: 9 }),
      expect.objectContaining({ capabilityCode: "services.provider" }),
      expect.any(Date)
    )
  })
})

describe("runReconcileDevProviderActivation", () => {
  it("does not connect when env validation fails", async () => {
    const connect = vi.fn()
    const report = await runReconcileDevProviderActivation(
      { ...baseEnv, MONGODB_URI: undefined },
      "dry-run",
      { connect, disconnect: vi.fn() }
    )

    expect(connect).not.toHaveBeenCalled()
    expect(report.stopped).toBe(true)
    expect(report.mutationPerformed).toBe("no")
  })
})

describe("reconcile apply activation audit id stability", () => {
  it("reuses the same activation audit event id across transaction callback retries", async () => {
    const activationAuditEventId =
      "50000000-0000-4000-8000-000000000001"
    const received: string[] = []
    const evaluatedAt = new Date("2026-08-25T09:00:00.000Z")
    const tx = Object.freeze({
      requestId: "dev-provider-auto-activation",
      correlationId: "dev-provider-auto-activation",
      actorUserId: OWNER,
      securityVersion: 9,
      session: {} as ClientSession,
      transactionAttemptIdentity: createRepositoryTransactionAttemptIdentity(),
    })

    const run = createReconcileDevProviderActivationApplyTransactionRun({
      activationAuditEventId,
      evaluatedAt,
      ownerUserId: OWNER,
      users: {
        findByUserId: vi.fn(async () =>
          repositorySuccess({
            _id: OWNER,
            accountState: "enabled" as const,
            onboardingState: "completed" as const,
            defaultLocale: "en",
            securityVersion: 9,
            version: 1,
          })
        ),
      },
      capabilityGrants: {
        findActiveByScope: vi.fn(async () =>
          repositorySuccess({
            _id: "20000000-0000-4000-8000-000000000001",
            userId: OWNER,
            capabilityCode: "services.provider",
            scopeType: "account",
            scopeId: null,
            status: "active" as const,
            sourceType: "provider_onboarding_start",
            sourceId: "10000000-0000-4000-8000-000000000777",
            effectiveFrom: evaluatedAt,
            effectiveUntil: null,
            version: 1,
          })
        ),
      },
      providerProfiles: {
        findByOwner: vi.fn(),
        transitionStateByOwner: vi.fn(),
      },
      providerRestrictions: {
        findByOwner: vi.fn(),
      },
      providerAgreements: {
        versions: { findCurrent: vi.fn() },
        acceptances: { findExact: vi.fn() },
      },
      providerFirstPrivateGig: {
        listOwnedHeads: vi.fn(),
      },
      onboardingAudit: {
        appendActivationCompleted: vi.fn(),
      },
      attemptActivation: vi.fn(async (_ctx, commandInput) => {
        received.push(commandInput.activationAuditEventId)
        return repositorySuccess(Object.freeze({ kind: "ALREADY_ACTIVE" as const }))
      }),
    })

    await run(tx)
    await run(tx)

    expect(received).toEqual([activationAuditEventId, activationAuditEventId])
  })
})