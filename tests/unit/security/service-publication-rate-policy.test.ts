import { beforeEach, describe, expect, it, vi } from "vitest"

const ownerMocks = vi.hoisted(() => ({
  loadDraftDeps: vi.fn(),
  resolveOwnerScope: vi.fn(),
  findOwnedHead: vi.fn(),
}))

vi.mock("@/lib/api/v1/private-service-draft-route", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/api/v1/private-service-draft-route")
  >()
  return {
    ...actual,
    loadPrivateServiceDraftRouteDependencies: ownerMocks.loadDraftDeps,
  }
})

vi.mock("@/lib/services/gigs/private-draft-application", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/services/gigs/private-draft-application")
  >()
  return {
    ...actual,
    resolvePrivateServiceDraftOwnerScope: ownerMocks.resolveOwnerScope,
  }
})

import {
  MemoryRateLimitAdapter,
  UnavailableRateLimitAdapter,
  compositeRateKey,
  targetRateKey,
  type RateLimitAdapter,
} from "@/lib/security/rate-limit"
import {
  DEFAULT_BROWSER_MUTATION_POLICIES,
  RL_SERVICE_SUBMIT_PROVIDER_DAILY_V1,
  RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1,
  SERVICE_PUBLICATION_SUBMIT_POLICIES,
  policyIdentity,
} from "@/lib/security/rate-limit/policies"
import {
  checkServicePublicationProviderRateLimit,
  createServicePublicationProviderRateLimitTestAdapter,
  servicePublicationProviderRateTargetKey,
} from "@/lib/services/gigs/service-publication-rate-limit"
import {
  resolveServicePublicationOwnerBinding,
  SUBMIT_SERVICE_PUBLICATION_ACTION,
} from "@/lib/api/v1/service-publication-route"
import type { AuthenticatedAccountApiContext } from "@/lib/api/v1/account-route-context"
import { parseInternalUserId } from "@/lib/db/object-id"
import { repositorySuccess } from "@/lib/db/repositories/repository.types"

const keyMaterial = "k".repeat(32)
const PROVIDER_A = "10000000-0000-4000-8000-000000000777"
const PROVIDER_B = "10000000-0000-4000-8000-000000000888"
const SERVICE_A = "20000000-0000-4000-8000-000000000777"
const SERVICE_B = "20000000-0000-4000-8000-000000000888"
const OWNER = parseInternalUserId("00000000-0000-4000-8000-000000000777")
const SENSITIVE_VALUES = [
  PROVIDER_A,
  "203.0.113.10",
  "auth0|subject-123",
  "providerProfileId",
] as const

const pricingPolicy = Object.freeze({ version: "pricing-policy" })
const retentionPolicySet = Object.freeze({ policyVersion: "retention-policy" })

function appConfig() {
  return {
    idempotency: { fingerprintKey: keyMaterial },
    session: { secret: "session-secret" },
    runtime: { appEnv: "production" as const },
    mongodb: { dbName: "jnbk" },
    servicePricing: { policy: pricingPolicy },
    serviceRetention: { policySet: retentionPolicySet },
  }
}

function authContext(): AuthenticatedAccountApiContext {
  return {
    config: appConfig(),
    repositoryContext: {
      requestId: "rate-policy-owner-binding",
      correlationId: "rate-policy-owner-binding",
      actorUserId: OWNER,
      securityVersion: 1,
    },
    principal: {
      userId: OWNER,
      accountState: "enabled" as const,
    },
  } as AuthenticatedAccountApiContext
}

function ownedHead(serviceId: string, providerProfileId: string) {
  return {
    serviceId,
    ownerUserId: OWNER,
    providerProfileId,
    version: 7,
  }
}

function configureOwnerBinding(input: {
  serviceId: string
  providerProfileId: string
}) {
  ownerMocks.resolveOwnerScope.mockResolvedValue({
    ok: true,
    value: Object.freeze({
      ownerUserId: OWNER,
      providerProfileId: input.providerProfileId,
    }),
  })
  ownerMocks.loadDraftDeps.mockResolvedValue({
    serviceGigs: { findOwnedHead: ownerMocks.findOwnedHead },
    now: () => new Date("2026-09-06T12:00:00.000Z"),
  })
  ownerMocks.findOwnedHead.mockImplementation(
    async (_ctx, scope, parsedServiceId: string) => {
      if (parsedServiceId !== input.serviceId) {
        return repositorySuccess(null)
      }
      if (scope.providerProfileId !== input.providerProfileId) {
        return repositorySuccess(null)
      }
      return repositorySuccess(ownedHead(input.serviceId, input.providerProfileId))
    }
  )
}

async function checkLimitAfterOwnerBinding(input: {
  serviceId: string
  providerProfileId: string
  adapter: RateLimitAdapter
  now: Date
}) {
  configureOwnerBinding({
    serviceId: input.serviceId,
    providerProfileId: input.providerProfileId,
  })
  const binding = await resolveServicePublicationOwnerBinding(
    authContext(),
    input.serviceId
  )
  expect(binding.ok).toBe(true)
  if (!binding.ok) throw new Error("owner binding failed")
  expect(binding.scope.providerProfileId).toBe(input.providerProfileId)
  const derivedKey = servicePublicationProviderRateTargetKey(
    binding.scope.providerProfileId,
    appConfig() as never
  )
  return {
    binding,
    derivedKey,
    decision: await checkServicePublicationProviderRateLimit({
      actionId: SUBMIT_SERVICE_PUBLICATION_ACTION,
      providerProfileId: binding.scope.providerProfileId,
      config: appConfig() as never,
      now: input.now,
      adapter: input.adapter,
    }),
  }
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe("service publication RL-SERVICE-SUBMIT provider rate policies", () => {
  it("defines RL-SERVICE-SUBMIT provider hourly as 5 per 60 minutes on target_action", () => {
    expect(RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1).toEqual({
      policyId: "RL-SERVICE-SUBMIT-PROVIDER-HOURLY",
      version: "v1",
      windowMs: 60 * 60 * 1_000,
      limit: 5,
      dimension: "target_action",
    })
    expect(policyIdentity(RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1)).toBe(
      "RL-SERVICE-SUBMIT-PROVIDER-HOURLY:v1"
    )
  })

  it("defines RL-SERVICE-SUBMIT provider daily as 20 per 24 hours on target_action", () => {
    expect(RL_SERVICE_SUBMIT_PROVIDER_DAILY_V1).toEqual({
      policyId: "RL-SERVICE-SUBMIT-PROVIDER-DAILY",
      version: "v1",
      windowMs: 24 * 60 * 60 * 1_000,
      limit: 20,
      dimension: "target_action",
    })
    expect(policyIdentity(RL_SERVICE_SUBMIT_PROVIDER_DAILY_V1)).toBe(
      "RL-SERVICE-SUBMIT-PROVIDER-DAILY:v1"
    )
  })

  it("contains exactly the two provider policies in order", () => {
    expect(SERVICE_PUBLICATION_SUBMIT_POLICIES).toEqual([
      RL_SERVICE_SUBMIT_PROVIDER_HOURLY_V1,
      RL_SERVICE_SUBMIT_PROVIDER_DAILY_V1,
    ])
  })

  it("keeps browser mutation policies separate from provider publication policies", () => {
    expect(DEFAULT_BROWSER_MUTATION_POLICIES).toHaveLength(6)
    expect(SERVICE_PUBLICATION_SUBMIT_POLICIES).toHaveLength(2)
    for (const policy of SERVICE_PUBLICATION_SUBMIT_POLICIES) {
      expect(
        DEFAULT_BROWSER_MUTATION_POLICIES.some(
          (browserPolicy) => browserPolicy.policyId === policy.policyId
        )
      ).toBe(false)
    }
  })

  it("uses a server-derived provider target key rather than raw client identity", () => {
    const derived = servicePublicationProviderRateTargetKey(PROVIDER_A, {
      idempotency: { fingerprintKey: keyMaterial },
      session: { secret: "fallback-secret" },
    } as never)
    expect(derived).not.toContain(PROVIDER_A)
    expect(derived).toMatch(/^[a-f0-9]{64}$/u)
  })

  it("does not place provider identity in derived rate subjects", () => {
    for (const value of SENSITIVE_VALUES) {
      const targetKey = targetRateKey(value, keyMaterial)
      const subject = compositeRateKey(
        "target_action",
        [targetKey, SUBMIT_SERVICE_PUBLICATION_ACTION],
        keyMaterial
      )
      expect(targetKey).not.toContain(value)
      expect(subject).not.toContain(value)
      expect(JSON.stringify(SERVICE_PUBLICATION_SUBMIT_POLICIES)).not.toMatch(
        /providerProfileId|body|header|query/i
      )
    }
  })

  it("fails closed when the adapter is unavailable", async () => {
    const adapter = new UnavailableRateLimitAdapter()
    const decision = await adapter.checkAndConsume({
      action: SUBMIT_SERVICE_PUBLICATION_ACTION,
      targetKey: targetRateKey(PROVIDER_A, keyMaterial),
      networkKey: "service-publication-provider-only",
      cost: 1,
      policyVersion: "v1",
      now: new Date("2026-09-06T12:00:00.000Z"),
    })
    expect(decision.outcome).toBe("unavailable")
  })
})

describe("P43-002 provider limiter composition through owner binding", () => {
  it("shares hourly quota across two Services for the same resolved provider", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-06T12:00:00.000Z"))
    const adapter = createServicePublicationProviderRateLimitTestAdapter(
      keyMaterial
    )
    const now = new Date("2026-09-06T12:00:00.000Z")
    const sequence = [SERVICE_A, SERVICE_B, SERVICE_A, SERVICE_B, SERVICE_A]
    let sharedKey: string | undefined

    for (const serviceId of sequence) {
      const result = await checkLimitAfterOwnerBinding({
        serviceId,
        providerProfileId: PROVIDER_A,
        adapter,
        now,
      })
      expect(result.decision.outcome).toBe("allowed")
      sharedKey ??= result.derivedKey
      expect(result.derivedKey).toBe(sharedKey)
      expect(ownerMocks.findOwnedHead).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ providerProfileId: PROVIDER_A }),
        serviceId
      )
    }

    const sixth = await checkLimitAfterOwnerBinding({
      serviceId: SERVICE_B,
      providerProfileId: PROVIDER_A,
      adapter,
      now,
    })
    expect(sixth.decision.outcome).toBe("limited")
    expect(sixth.derivedKey).toBe(sharedKey)
    vi.useRealTimers()
  })

  it("isolates provider buckets across different resolved providers", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-06T12:00:00.000Z"))
    const adapter = createServicePublicationProviderRateLimitTestAdapter(
      keyMaterial
    )
    const now = new Date("2026-09-06T12:00:00.000Z")

    for (let index = 0; index < 5; index += 1) {
      const result = await checkLimitAfterOwnerBinding({
        serviceId: SERVICE_A,
        providerProfileId: PROVIDER_A,
        adapter,
        now,
      })
      expect(result.decision.outcome).toBe("allowed")
    }

    const blocked = await checkLimitAfterOwnerBinding({
      serviceId: SERVICE_A,
      providerProfileId: PROVIDER_A,
      adapter,
      now,
    })
    expect(blocked.decision.outcome).toBe("limited")

    const independent = await checkLimitAfterOwnerBinding({
      serviceId: SERVICE_B,
      providerProfileId: PROVIDER_B,
      adapter,
      now,
    })
    expect(independent.decision.outcome).toBe("allowed")
    expect(independent.derivedKey).not.toBe(blocked.derivedKey)
    vi.useRealTimers()
  })

  it("denies the twenty-first request by daily policy after hourly windows refresh within one day", async () => {
    vi.useFakeTimers()
    const adapter = createServicePublicationProviderRateLimitTestAdapter(
      keyMaterial
    )
    const dayStart = new Date("2026-09-06T00:00:00.000Z")
    vi.setSystemTime(dayStart)

    for (let hour = 0; hour < 4; hour += 1) {
      vi.setSystemTime(new Date(dayStart.getTime() + hour * 61 * 60 * 1_000))
      for (let index = 0; index < 5; index += 1) {
        const result = await checkLimitAfterOwnerBinding({
          serviceId: index % 2 ? SERVICE_B : SERVICE_A,
          providerProfileId: PROVIDER_A,
          adapter,
          now: new Date(),
        })
        expect(result.decision.outcome).toBe("allowed")
      }
    }

    vi.setSystemTime(new Date(dayStart.getTime() + 4 * 61 * 60 * 1_000))
    const twentyFirst = await checkLimitAfterOwnerBinding({
      serviceId: SERVICE_A,
      providerProfileId: PROVIDER_A,
      adapter,
      now: new Date(),
    })
    expect(twentyFirst.decision.outcome).toBe("limited")

    vi.setSystemTime(new Date(dayStart.getTime() + 5 * 61 * 60 * 1_000))
    const hourlyFresh = await checkLimitAfterOwnerBinding({
      serviceId: SERVICE_B,
      providerProfileId: PROVIDER_A,
      adapter,
      now: new Date(),
    })
    expect(hourlyFresh.decision.outcome).toBe("limited")
    vi.useRealTimers()
  })
})
