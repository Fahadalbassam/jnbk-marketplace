import { describe, expect, it } from "vitest"

import {
  PHONE_VERIFICATION_START_POLICIES,
  PHONE_VERIFICATION_VERIFY_LOOKUP_POLICIES,
  PHONE_VERIFICATION_VERIFY_POLICIES,
  PHONE_VERIFICATION_VERIFY_TARGET_POLICIES,
  subjectDigestForPolicy,
} from "@/lib/security/rate-limit"

describe("phone verification rate policy", () => {
  it("covers principal, network, phone, credential and global", () => {
    expect(PHONE_VERIFICATION_START_POLICIES.map((item) => item.dimension)).toEqual([
      "principal_action",
      "principal_action",
      "network_action",
      "target_action",
      "target_action",
      "credential_action",
      "global_emergency",
    ])
    expect(
      PHONE_VERIFICATION_VERIFY_LOOKUP_POLICIES.map((item) => item.dimension)
    ).toEqual([
      "principal_action",
      "network_action",
      "credential_action",
      "global_emergency",
    ])
    expect(
      PHONE_VERIFICATION_VERIFY_TARGET_POLICIES.map((item) => item.dimension)
    ).toEqual(["target_action"])
    expect(PHONE_VERIFICATION_VERIFY_POLICIES).toHaveLength(5)
  })

  it("locks the effective account, phone, network and daily send limits", () => {
    expect(
      PHONE_VERIFICATION_START_POLICIES.map(
        ({ policyId, windowMs, limit, dimension }) => ({
          policyId,
          windowMs,
          limit,
          dimension,
        })
      )
    ).toEqual([
      {
        policyId: "RL-PHONE-VERIFICATION-START",
        windowMs: 15 * 60 * 1_000,
        limit: 3,
        dimension: "principal_action",
      },
      {
        policyId: "RL-PHONE-VERIFICATION-START-DAILY",
        windowMs: 24 * 60 * 60 * 1_000,
        limit: 8,
        dimension: "principal_action",
      },
      {
        policyId: "RL-PHONE-VERIFICATION-START-NETWORK",
        windowMs: 60 * 60 * 1_000,
        limit: 20,
        dimension: "network_action",
      },
      {
        policyId: "RL-PHONE-VERIFICATION-START-TARGET",
        windowMs: 60 * 60 * 1_000,
        limit: 3,
        dimension: "target_action",
      },
      {
        policyId: "RL-PHONE-VERIFICATION-START-TARGET-DAILY",
        windowMs: 24 * 60 * 60 * 1_000,
        limit: 8,
        dimension: "target_action",
      },
      {
        policyId: "RL-PHONE-VERIFICATION-START-CREDENTIAL",
        windowMs: 10 * 60 * 1_000,
        limit: 3,
        dimension: "credential_action",
      },
      {
        policyId: "RL-PHONE-VERIFICATION-GLOBAL",
        windowMs: 60 * 1_000,
        limit: 1_000,
        dimension: "global_emergency",
      },
    ])
  })

  it("derives a credential bucket independently from phone and network", () => {
    const credentialPolicy = PHONE_VERIFICATION_VERIFY_POLICIES.find(
      (item) => item.dimension === "credential_action"
    )!
    const common = {
      action: "account.phone-verification.verify",
      principalKey: "principal",
      networkKey: "network",
      targetKey: "phone-digest",
      cost: 1,
      policyVersion: "v1",
      now: new Date("2026-08-13T12:00:00.000Z"),
    }

    expect(
      subjectDigestForPolicy(credentialPolicy, {
        ...common,
        credentialKey: "session-a",
      })
    ).not.toBe(
      subjectDigestForPolicy(credentialPolicy, {
        ...common,
        credentialKey: "session-b",
      })
    )
  })
})
