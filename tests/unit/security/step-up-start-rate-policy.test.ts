import { describe, expect, it } from "vitest"

import {
  DEFAULT_BROWSER_MUTATION_POLICIES,
  PHONE_VERIFICATION_START_POLICIES,
  RL_STEP_UP_START_NETWORK_V1,
  RL_STEP_UP_START_V1,
  STEP_UP_START_POLICIES,
  policyIdentity,
} from "@/lib/security/rate-limit/policies"

describe("step-up start rate policies", () => {
  it("defines RL-STEP-UP-START as 5 per 10 minutes on credential_action", () => {
    expect(RL_STEP_UP_START_V1).toEqual({
      policyId: "RL-STEP-UP-START",
      version: "v1",
      windowMs: 10 * 60 * 1_000,
      limit: 5,
      dimension: "credential_action",
    })
  })

  it("defines RL-STEP-UP-START-NETWORK as 20 per 10 minutes on network_action", () => {
    expect(RL_STEP_UP_START_NETWORK_V1).toEqual({
      policyId: "RL-STEP-UP-START-NETWORK",
      version: "v1",
      windowMs: 10 * 60 * 1_000,
      limit: 20,
      dimension: "network_action",
    })
  })

  it("contains exactly the two start policies", () => {
    expect(STEP_UP_START_POLICIES).toEqual([
      RL_STEP_UP_START_V1,
      RL_STEP_UP_START_NETWORK_V1,
    ])
  })

  it("keeps policy IDs unique and does not add beneficiary-write policy", () => {
    const ids = STEP_UP_START_POLICIES.map((policy) => policyIdentity(policy))
    expect(new Set(ids).size).toBe(ids.length)
    expect(
      [...DEFAULT_BROWSER_MUTATION_POLICIES, ...PHONE_VERIFICATION_START_POLICIES]
        .map((policy) => policyIdentity(policy))
    ).not.toContain("RL-SETTLEMENT-BENEFICIARY-WRITE:v1")
    expect(JSON.stringify(STEP_UP_START_POLICIES)).not.toMatch(
      /iban|email|phone|token|jti/i
    )
  })

  it("leaves existing policy bundles unchanged", () => {
    expect(DEFAULT_BROWSER_MUTATION_POLICIES).toHaveLength(6)
    expect(PHONE_VERIFICATION_START_POLICIES).toHaveLength(7)
  })
})
