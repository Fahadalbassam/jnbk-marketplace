import { describe, expect, it } from "vitest"

import {
  MemoryRateLimitAdapter,
  PUBLIC_LISTING_DETAIL_POLICIES,
  RL_PUBLIC_LISTING_DETAIL_GLOBAL_V1,
  RL_PUBLIC_LISTING_DETAIL_V1,
} from "@/lib/security/rate-limit"

describe("RL-PUBLIC-LISTING-DETAIL", () => {
  it("locks the named network/action and global budgets", () => {
    expect(RL_PUBLIC_LISTING_DETAIL_V1).toEqual({
      policyId: "RL-PUBLIC-LISTING-DETAIL",
      version: "v1",
      windowMs: 60_000,
      limit: 60,
      dimension: "network_action",
    })
    expect(RL_PUBLIC_LISTING_DETAIL_GLOBAL_V1).toEqual({
      policyId: "RL-PUBLIC-LISTING-DETAIL-GLOBAL",
      version: "v1",
      windowMs: 60_000,
      limit: 6_000,
      dimension: "global_emergency",
    })
    expect(PUBLIC_LISTING_DETAIL_POLICIES).toEqual([
      RL_PUBLIC_LISTING_DETAIL_V1,
      RL_PUBLIC_LISTING_DETAIL_GLOBAL_V1,
    ])
  })

  it("limits the 61st request and keeps networks isolated", async () => {
    const adapter = new MemoryRateLimitAdapter(
      PUBLIC_LISTING_DETAIL_POLICIES,
      "public-detail-test-key-material-000000"
    )
    const input = {
      action: "public.listing.detail",
      networkKey: "opaque-network-a",
      cost: 1,
      policyVersion: "v1",
      now: new Date("2026-08-11T12:00:00.000Z"),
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
