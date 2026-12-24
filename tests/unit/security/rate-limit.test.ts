import { describe, expect, it } from "vitest"

import {
  MemoryRateLimitAdapter,
  UnavailableRateLimitAdapter,
  actionRateKey,
  compositeRateKey,
  networkRateKey,
  normalizeActionId,
  normalizeRateLimitCost,
  principalRateKey,
  targetRateKey,
} from "@/lib/security/rate-limit"
import {
  RL_GLOBAL_EMERGENCY_V1,
  RL_USER_MUTATION_NETWORK_ACTION_V1,
  RL_USER_MUTATION_PRINCIPAL_ACTION_V1,
  RL_USER_MUTATION_TARGET_ACTION_V1,
  RL_USER_MUTATION_V1,
} from "@/lib/security/rate-limit/policies"

const keyMaterial = "k".repeat(32)

describe("rate limit adapter", () => {
  it("denies when principal bucket is exhausted while others remain", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_V1, limit: 1 }],
      keyMaterial
    )
    const input = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-1", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      targetKey: actionRateKey("account.profile.patch", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now: new Date("2026-01-01T00:00:00.000Z"),
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    const denied = await adapter.checkAndConsume(input)
    expect(denied.outcome).toBe("limited")
    if (denied.outcome === "limited") {
      expect(denied.retryAfterSeconds).toBeGreaterThan(0)
    }
  })

  it("keeps independent principal dimensions", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_V1, limit: 1 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const first = await adapter.checkAndConsume({
      action: "account.profile.patch",
      principalKey: principalRateKey("user-1", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    })
    expect(first.outcome).toBe("allowed")
    const second = await adapter.checkAndConsume({
      action: "account.profile.patch",
      principalKey: principalRateKey("user-2", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    })
    expect(second.outcome).toBe("allowed")
  })

  it("does not share a tiny global action bucket across principals", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_PRINCIPAL_ACTION_V1, limit: 1 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const action = "account.profile.patch"
    const first = await adapter.checkAndConsume({
      action,
      principalKey: principalRateKey("user-a", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    })
    expect(first.outcome).toBe("allowed")
    const second = await adapter.checkAndConsume({
      action,
      principalKey: principalRateKey("user-b", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    })
    expect(second.outcome).toBe("allowed")
  })

  it("bounds same principal and action", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_PRINCIPAL_ACTION_V1, limit: 1 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const input = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-a", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    expect((await adapter.checkAndConsume(input)).outcome).toBe("limited")
  })

  it("bounds same network and action", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_NETWORK_ACTION_V1, limit: 1 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const input = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-a", keyMaterial),
      networkKey: networkRateKey("net-shared", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    const second = await adapter.checkAndConsume({
      ...input,
      principalKey: principalRateKey("user-b", keyMaterial),
    })
    expect(second.outcome).toBe("limited")
  })

  it("rotates target dimension independently", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [
        {
          policyId: "RL-TARGET",
          version: "v1",
          windowMs: 60 * 60 * 1000,
          limit: 1,
          dimension: "target_action" as const,
        },
      ],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const targetA = actionRateKey("resource-a", keyMaterial)
    const targetB = actionRateKey("resource-b", keyMaterial)
    const base = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-a", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }
    expect(
      (await adapter.checkAndConsume({ ...base, targetKey: targetA })).outcome
    ).toBe("allowed")
    expect(
      (await adapter.checkAndConsume({ ...base, targetKey: targetB })).outcome
    ).toBe("allowed")
  })

  it("rotates network dimension independently for network+action", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_NETWORK_ACTION_V1, limit: 1 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const base = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-a", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }
    expect(
      (
        await adapter.checkAndConsume({
          ...base,
          networkKey: networkRateKey("net-1", keyMaterial),
        })
      ).outcome
    ).toBe("allowed")
    expect(
      (
        await adapter.checkAndConsume({
          ...base,
          networkKey: networkRateKey("net-2", keyMaterial),
        })
      ).outcome
    ).toBe("allowed")
  })

  it("uses a distinct high-capacity global emergency policy", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [RL_GLOBAL_EMERGENCY_V1],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const input = {
      action: "account.profile.patch",
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    expect(
      compositeRateKey("principal_action", ["user", actionRateKey("a", keyMaterial)], keyMaterial)
    ).not.toEqual("global")
  })

  it("fails closed when backend is unavailable", async () => {
    const adapter = new UnavailableRateLimitAdapter()
    const decision = await adapter.checkAndConsume({
      action: "account.profile.patch",
      networkKey: networkRateKey("net", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now: new Date(),
    })
    expect(decision.outcome).toBe("unavailable")
  })

  it("rejects malformed action and cost", async () => {
    const adapter = new MemoryRateLimitAdapter(undefined, keyMaterial)
    const decision = await adapter.checkAndConsume({
      action: "INVALID ACTION",
      networkKey: networkRateKey("net", keyMaterial),
      cost: 0,
      policyVersion: "v1",
      now: new Date(),
    })
    expect(decision.outcome).toBe("unavailable")
  })

  it("hashes keys without exposing raw identifiers", () => {
    expect(principalRateKey("user@example.com", keyMaterial)).not.toContain(
      "user@example.com"
    )
    expect(networkRateKey("203.0.113.1", keyMaterial)).not.toContain(
      "203.0.113.1"
    )
  })

  it("normalizes action ids", () => {
    expect(normalizeActionId("Account.Profile.Patch")).toBe(
      "account.profile.patch"
    )
    expect(normalizeActionId("")).toBeNull()
    expect(normalizeRateLimitCost(1.5)).toBeNull()
  })

  it("skips target_action when no server-derived target is present", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_TARGET_ACTION_V1, limit: 40 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const action = "account.profile.patch"

    for (let index = 0; index < 100; index += 1) {
      const decision = await adapter.checkAndConsume({
        action,
        principalKey: principalRateKey(`user-${index}`, keyMaterial),
        networkKey: networkRateKey(`net-${index}`, keyMaterial),
        cost: 1,
        policyVersion: "v1",
        now,
      })
      expect(decision.outcome).toBe("allowed")
    }
  })

  it("bounds principal_action for the same principal and action", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_PRINCIPAL_ACTION_V1, limit: 2 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const input = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-1", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    expect((await adapter.checkAndConsume(input)).outcome).toBe("limited")
  })

  it("bounds network_action for the same network and action", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_NETWORK_ACTION_V1, limit: 2 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const input = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-1", keyMaterial),
      networkKey: networkRateKey("net-shared", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    expect(
      (
        await adapter.checkAndConsume({
          ...input,
          principalKey: principalRateKey("user-2", keyMaterial),
        })
      ).outcome
    ).toBe("limited")
  })

  it("bounds target_action only for a supplied server-derived target", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [{ ...RL_USER_MUTATION_TARGET_ACTION_V1, limit: 2 }],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const input = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-1", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      targetKey: targetRateKey("resource-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    expect((await adapter.checkAndConsume(input)).outcome).toBe("allowed")
    expect((await adapter.checkAndConsume(input)).outcome).toBe("limited")
  })

  it("does not let target rotation bypass principal or network dimensions", async () => {
    const adapter = new MemoryRateLimitAdapter(
      [
        { ...RL_USER_MUTATION_PRINCIPAL_ACTION_V1, limit: 1 },
        { ...RL_USER_MUTATION_NETWORK_ACTION_V1, limit: 1 },
        { ...RL_USER_MUTATION_TARGET_ACTION_V1, limit: 100 },
      ],
      keyMaterial
    )
    const now = new Date("2026-01-01T00:00:00.000Z")
    const base = {
      action: "account.profile.patch",
      principalKey: principalRateKey("user-1", keyMaterial),
      networkKey: networkRateKey("net-1", keyMaterial),
      cost: 1,
      policyVersion: "v1",
      now,
    }

    expect(
      (
        await adapter.checkAndConsume({
          ...base,
          targetKey: targetRateKey("resource-a", keyMaterial),
        })
      ).outcome
    ).toBe("allowed")
    expect(
      (
        await adapter.checkAndConsume({
          ...base,
          targetKey: targetRateKey("resource-b", keyMaterial),
        })
      ).outcome
    ).toBe("limited")
    expect(
      (
        await adapter.checkAndConsume({
          ...base,
          principalKey: principalRateKey("user-2", keyMaterial),
          networkKey: networkRateKey("net-2", keyMaterial),
          targetKey: targetRateKey("resource-c", keyMaterial),
        })
      ).outcome
    ).toBe("allowed")
    expect(
      (
        await adapter.checkAndConsume({
          ...base,
          principalKey: principalRateKey("user-2", keyMaterial),
          networkKey: networkRateKey("net-2", keyMaterial),
          targetKey: targetRateKey("resource-d", keyMaterial),
        })
      ).outcome
    ).toBe("limited")
  })
})
