import { describe, expect, it } from "vitest"

import {
  checkServiceOwnerLifecycleProviderRateLimit,
  createServiceOwnerLifecycleRateLimitTestAdapter,
} from "@/lib/services/gigs/service-owner-lifecycle-rate-limit"

const PROVIDER_ID = "10000000-0000-4000-8000-000000000777"
const KEY_MATERIAL = "k".repeat(32)

describe("T2B7A owner lifecycle provider rate policy", () => {
  it("enforces a command-specific 20/hour provider budget", async () => {
    const adapter =
      createServiceOwnerLifecycleRateLimitTestAdapter(KEY_MATERIAL)
    const input = {
      actionId: "service.gig.publication.pause",
      providerProfileId: PROVIDER_ID,
      config: {
        idempotency: { fingerprintKey: KEY_MATERIAL },
        session: { secret: "test-session-secret" },
      } as never,
      now: new Date("2026-09-09T10:00:00.000Z"),
      adapter,
    }
    for (let count = 0; count < 20; count += 1) {
      expect(
        (await checkServiceOwnerLifecycleProviderRateLimit(input)).outcome
      ).toBe("allowed")
    }
    expect(
      (await checkServiceOwnerLifecycleProviderRateLimit(input)).outcome
    ).toBe("limited")
    expect(
      (
        await checkServiceOwnerLifecycleProviderRateLimit({
          ...input,
          actionId: "service.gig.archive",
        })
      ).outcome
    ).toBe("allowed")
  })
})
