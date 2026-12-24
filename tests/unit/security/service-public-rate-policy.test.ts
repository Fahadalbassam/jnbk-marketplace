import { describe, expect, it } from "vitest"

import {
  PUBLIC_SERVICE_DETAIL_POLICIES,
  PUBLIC_SERVICE_LIST_POLICIES,
  RL_PUBLIC_SERVICE_DETAIL_GLOBAL_V1,
  RL_PUBLIC_SERVICE_DETAIL_V1,
  RL_PUBLIC_SERVICE_LIST_GLOBAL_V1,
  RL_PUBLIC_SERVICE_LIST_V1,
  policyIdentity,
} from "@/lib/security/rate-limit/policies"

describe("public Service rate policies", () => {
  it("registers bounded list and detail network policies", () => {
    expect(PUBLIC_SERVICE_LIST_POLICIES.map(policyIdentity)).toEqual([
      policyIdentity(RL_PUBLIC_SERVICE_LIST_V1),
      policyIdentity(RL_PUBLIC_SERVICE_LIST_GLOBAL_V1),
    ])
    expect(PUBLIC_SERVICE_DETAIL_POLICIES.map(policyIdentity)).toEqual([
      policyIdentity(RL_PUBLIC_SERVICE_DETAIL_V1),
      policyIdentity(RL_PUBLIC_SERVICE_DETAIL_GLOBAL_V1),
    ])
    expect(RL_PUBLIC_SERVICE_LIST_V1.limit).toBe(60)
    expect(RL_PUBLIC_SERVICE_DETAIL_V1.limit).toBe(120)
  })
})
