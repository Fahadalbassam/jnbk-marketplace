import { describe, expect, it } from "vitest"

import {
  CHAT_MUTATION_POLICIES,
  CHAT_READ_RECEIPT_POLICIES,
  CHAT_START_POLICIES,
  RL_GLOBAL_EMERGENCY_V1,
} from "@/lib/security/rate-limit/policies"

describe("P5C1A rate-limit policy authority", () => {
  it.each([
    ["CHAT_START", CHAT_START_POLICIES],
    ["CHAT", CHAT_MUTATION_POLICIES],
    ["CHAT_READ_RECEIPT", CHAT_READ_RECEIPT_POLICIES],
  ] as const)(
    "keeps %s bounded across resource/network/emergency dimensions",
    (_name, policies) => {
      expect(policies).toContain(RL_GLOBAL_EMERGENCY_V1)
      expect(
        policies.some((policy) => policy.dimension === "target_action")
      ).toBe(true)
      expect(
        policies.some((policy) => policy.dimension === "network_action")
      ).toBe(true)
      expect(
        policies.every(
          (policy) =>
            Number.isSafeInteger(policy.limit) &&
            policy.limit > 0 &&
            Number.isSafeInteger(policy.windowMs) &&
            policy.windowMs > 0
        )
      ).toBe(true)
    }
  )

  it("adds a principal/action daily bound for inquiry creation", () => {
    expect(
      CHAT_START_POLICIES.some(
        (policy) => policy.dimension === "principal_action"
      )
    ).toBe(true)
  })
})
