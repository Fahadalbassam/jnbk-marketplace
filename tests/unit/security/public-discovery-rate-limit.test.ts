import { describe, expect, it } from "vitest"

import {
  MemoryRateLimitAdapter,
  PUBLIC_DISCOVERY_POLICIES,
  RL_PUBLIC_DISCOVERY_GLOBAL_V1,
  RL_PUBLIC_DISCOVERY_V1,
} from "@/lib/security/rate-limit"

const NOW = new Date("2026-08-11T12:00:00.000Z")

describe("RL-PUBLIC-DISCOVERY", () => {
  it("locks separate network-action and global one-minute buckets", () => {
    expect(RL_PUBLIC_DISCOVERY_V1).toEqual({
      policyId: "RL-PUBLIC-DISCOVERY",
      version: "v1",
      windowMs: 60_000,
      limit: 60,
      dimension: "network_action",
    })
    expect(RL_PUBLIC_DISCOVERY_GLOBAL_V1).toEqual({
      policyId: "RL-PUBLIC-DISCOVERY-GLOBAL",
      version: "v1",
      windowMs: 60_000,
      limit: 6_000,
      dimension: "global_emergency",
    })
    expect(PUBLIC_DISCOVERY_POLICIES).toEqual([
      RL_PUBLIC_DISCOVERY_V1,
      RL_PUBLIC_DISCOVERY_GLOBAL_V1,
    ])
  })

  it("limits the 61st request for one normalized network/action", async () => {
    const adapter = new MemoryRateLimitAdapter(
      PUBLIC_DISCOVERY_POLICIES,
      "rate-limit-test-key-material-000000"
    )
    const input = {
      action: "public.discovery.listing",
      networkKey: "opaque-network-a",
      cost: 1,
      policyVersion: "v1",
      now: NOW,
    }
    for (let count = 0; count < 60; count += 1) {
      await expect(adapter.checkAndConsume(input)).resolves.toMatchObject({
        outcome: "allowed",
      })
    }
    await expect(adapter.checkAndConsume(input)).resolves.toMatchObject({
      outcome: "limited",
      retryAfterSeconds: 60,
    })
    await expect(
      adapter.checkAndConsume({ ...input, networkKey: "opaque-network-b" })
    ).resolves.toMatchObject({ outcome: "allowed" })
  })
})
