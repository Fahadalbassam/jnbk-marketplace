import { describe, expect, it } from "vitest"

import {
  MemoryRateLimitAdapter,
  UnavailableRateLimitAdapter,
  compositeRateKey,
  networkRateKey,
  principalRateKey,
} from "@/lib/security/rate-limit"
import {
  DEFAULT_BROWSER_MUTATION_POLICIES,
  PHONE_VERIFICATION_START_POLICIES,
  RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1,
  RL_SETTLEMENT_BENEFICIARY_WRITE_V1,
  RL_STEP_UP_START_NETWORK_V1,
  RL_STEP_UP_START_V1,
  SETTLEMENT_BENEFICIARY_WRITE_POLICIES,
  STEP_UP_START_POLICIES,
  policyIdentity,
} from "@/lib/security/rate-limit/policies"

const keyMaterial = "k".repeat(32)
const ACTION = "account.settlement-beneficiary.create"
const SENSITIVE_VALUES = [
  "00000000-0000-4000-8000-000000000701",
  "203.0.113.10",
  "SA0380000000608010167519",
  "+966551234567",
  "beneficiary@example.com",
  "Beneficiary Name",
  "auth0|subject-123",
  "raw-session-credential",
  "evidence-token-abc",
] as const

describe("settlement beneficiary write rate policies", () => {
  it("defines RL-SETTLEMENT-BENEFICIARY-WRITE as 5 per hour on principal_action", () => {
    expect(RL_SETTLEMENT_BENEFICIARY_WRITE_V1).toEqual({
      policyId: "RL-SETTLEMENT-BENEFICIARY-WRITE",
      version: "v1",
      windowMs: 60 * 60 * 1_000,
      limit: 5,
      dimension: "principal_action",
    })
    expect(policyIdentity(RL_SETTLEMENT_BENEFICIARY_WRITE_V1)).toBe(
      "RL-SETTLEMENT-BENEFICIARY-WRITE:v1"
    )
  })

  it("defines RL-SETTLEMENT-BENEFICIARY-WRITE-NETWORK as 20 per hour on network_action", () => {
    expect(RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1).toEqual({
      policyId: "RL-SETTLEMENT-BENEFICIARY-WRITE-NETWORK",
      version: "v1",
      windowMs: 60 * 60 * 1_000,
      limit: 20,
      dimension: "network_action",
    })
    expect(policyIdentity(RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1)).toBe(
      "RL-SETTLEMENT-BENEFICIARY-WRITE-NETWORK:v1"
    )
  })

  it("contains exactly the two beneficiary policies in order", () => {
    expect(SETTLEMENT_BENEFICIARY_WRITE_POLICIES).toEqual([
      RL_SETTLEMENT_BENEFICIARY_WRITE_V1,
      RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1,
    ])
    const ids = SETTLEMENT_BENEFICIARY_WRITE_POLICIES.map((policy) =>
      policyIdentity(policy)
    )
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("keeps existing policy bundles unchanged", () => {
    expect(DEFAULT_BROWSER_MUTATION_POLICIES).toHaveLength(6)
    expect(PHONE_VERIFICATION_START_POLICIES).toHaveLength(7)
    expect(STEP_UP_START_POLICIES).toEqual([
      RL_STEP_UP_START_V1,
      RL_STEP_UP_START_NETWORK_V1,
    ])
  })

  it("uses generic browser policies followed by beneficiary policies additively", () => {
    const futurePolicies = [
      ...DEFAULT_BROWSER_MUTATION_POLICIES,
      ...SETTLEMENT_BENEFICIARY_WRITE_POLICIES,
    ]
    expect(futurePolicies.slice(0, 6)).toEqual([
      ...DEFAULT_BROWSER_MUTATION_POLICIES,
    ])
    expect(futurePolicies.slice(6)).toEqual([
      ...SETTLEMENT_BENEFICIARY_WRITE_POLICIES,
    ])
  })

  it("allows five principal_action requests and denies the sixth", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_SETTLEMENT_BENEFICIARY_WRITE_V1],
      keyMaterial
    )
    const now = new Date("2026-08-27T12:00:00.000Z")
    const input = {
      action: ACTION,
      principalKey: principalRateKey("principal-a", keyMaterial),
      networkKey: networkRateKey("net-a", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }

    for (let index = 0; index < 5; index += 1) {
      expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("limited")
  })

  it("resets the principal_action budget on a new fixed window", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_SETTLEMENT_BENEFICIARY_WRITE_V1],
      keyMaterial
    )
    const windowStart = new Date("2026-08-27T12:00:00.000Z")
    const input = {
      action: ACTION,
      principalKey: principalRateKey("principal-a", keyMaterial),
      networkKey: networkRateKey("net-a", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now: windowStart,
    }

    for (let index = 0; index < 5; index += 1) {
      expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("limited")

    const nextWindow = new Date(
      windowStart.getTime() + RL_SETTLEMENT_BENEFICIARY_WRITE_V1.windowMs
    )
    expect(
      (
        await adapter.checkAndConsume({
          ...input,
          now: nextWindow,
        })
      ).outcome
    ).toBe("allowed")
  })

  it("keeps distinct principal_action subjects independent", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_SETTLEMENT_BENEFICIARY_WRITE_V1],
      keyMaterial
    )
    const now = new Date("2026-08-27T12:00:00.000Z")
    const base = {
      action: ACTION,
      networkKey: networkRateKey("net-a", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }

    for (let index = 0; index < 5; index += 1) {
      expect(
        (
          await adapter.checkAndConsume({
            ...base,
            principalKey: principalRateKey("principal-a", keyMaterial),
          })
        ).outcome
      ).toBe("allowed")
    }
    expect(
      (
        await adapter.checkAndConsume({
          ...base,
          principalKey: principalRateKey("principal-b", keyMaterial),
        })
      ).outcome
    ).toBe("allowed")
  })

  it("allows twenty network_action requests and denies the twenty-first", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1],
      keyMaterial
    )
    const now = new Date("2026-08-27T12:00:00.000Z")
    const input = {
      action: ACTION,
      principalKey: principalRateKey("principal-a", keyMaterial),
      networkKey: networkRateKey("net-shared", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }

    for (let index = 0; index < 20; index += 1) {
      expect(
        (
          await adapter.checkAndConsume({
            ...input,
            principalKey: principalRateKey(`principal-${index}`, keyMaterial),
          })
        ).outcome
      ).toBe("allowed")
    }
    expect(
      (
        await adapter.checkAndConsume({
          ...input,
          principalKey: principalRateKey("principal-overflow", keyMaterial),
        })
      ).outcome
    ).toBe("limited")
  })

  it("resets the network_action budget on a new fixed window", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1],
      keyMaterial
    )
    const windowStart = new Date("2026-08-27T12:00:00.000Z")
    const input = {
      action: ACTION,
      principalKey: principalRateKey("principal-a", keyMaterial),
      networkKey: networkRateKey("net-shared", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now: windowStart,
    }

    for (let index = 0; index < 20; index += 1) {
      expect(
        (
          await adapter.checkAndConsume({
            ...input,
            principalKey: principalRateKey(`principal-${index}`, keyMaterial),
          })
        ).outcome
      ).toBe("allowed")
    }
    expect(
      (
        await adapter.checkAndConsume({
          ...input,
          principalKey: principalRateKey("principal-overflow", keyMaterial),
        })
      ).outcome
    ).toBe("limited")

    const nextWindow = new Date(
      windowStart.getTime() +
        RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1.windowMs
    )
    expect(
      (
        await adapter.checkAndConsume({
          ...input,
          principalKey: principalRateKey("principal-reset", keyMaterial),
          now: nextWindow,
        })
      ).outcome
    ).toBe("allowed")
  })

  it("keeps distinct networks independent for network_action", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1],
      keyMaterial
    )
    const now = new Date("2026-08-27T12:00:00.000Z")
    const base = {
      action: ACTION,
      principalKey: principalRateKey("principal-a", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }

    for (let index = 0; index < 20; index += 1) {
      expect(
        (
          await adapter.checkAndConsume({
            ...base,
            networkKey: networkRateKey("net-a", keyMaterial),
            principalKey: principalRateKey(`principal-${index}`, keyMaterial),
          })
        ).outcome
      ).toBe("allowed")
    }
    expect(
      (
        await adapter.checkAndConsume({
          ...base,
          networkKey: networkRateKey("net-b", keyMaterial),
          principalKey: principalRateKey("principal-other-net", keyMaterial),
        })
      ).outcome
    ).toBe("allowed")
  })

  it("keeps principal and network policies independent", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_SETTLEMENT_BENEFICIARY_WRITE_V1],
      keyMaterial
    )
    const now = new Date("2026-08-27T12:00:00.000Z")
    const input = {
      action: ACTION,
      principalKey: principalRateKey("principal-a", keyMaterial),
      networkKey: networkRateKey("net-a", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }

    for (let index = 0; index < 5; index += 1) {
      expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("limited")

    const networkAdapter = new MemoryRateLimitAdapter(
      [RL_SETTLEMENT_BENEFICIARY_WRITE_NETWORK_V1],
      keyMaterial
    )
    for (let index = 0; index < 20; index += 1) {
      expect(
        (
          await networkAdapter.checkAndConsume({
            ...input,
            principalKey: principalRateKey(`principal-${index}`, keyMaterial),
          })
        ).outcome
      ).toBe("allowed")
    }
    expect(
      (
        await networkAdapter.checkAndConsume({
          ...input,
          principalKey: principalRateKey("principal-overflow", keyMaterial),
        })
      ).outcome
    ).toBe("limited")
  })

  it("does not place PII, IBAN, or raw credential material in derived subjects", () => {
    for (const value of SENSITIVE_VALUES) {
      const principalKey = principalRateKey(value, keyMaterial)
      const networkKey = networkRateKey(value, keyMaterial)
      const subject = compositeRateKey(
        "principal_action",
        [principalKey, "account.settlement-beneficiary.create"],
        keyMaterial
      )
      expect(principalKey).not.toContain(value)
      expect(networkKey).not.toContain(value)
      expect(subject).not.toContain(value)
      expect(JSON.stringify(SETTLEMENT_BENEFICIARY_WRITE_POLICIES)).not.toMatch(
        /iban|email|phone|token|jti/i
      )
    }
  })

  it("fails closed when the adapter is unavailable", async () => {
    const adapter = new UnavailableRateLimitAdapter()
    const decision = await adapter.checkAndConsume({
      action: ACTION,
      principalKey: principalRateKey("principal-a", keyMaterial),
      networkKey: networkRateKey("net-a", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now: new Date("2026-08-27T12:00:00.000Z"),
    })
    expect(decision.outcome).toBe("unavailable")
  })
})
