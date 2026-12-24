import { describe, expect, it } from "vitest"

import { normalizeActionId } from "@/lib/security/rate-limit"
import { DEFAULT_BROWSER_MUTATION_POLICIES } from "@/lib/security/rate-limit/policies"

const PROVIDER_PROFILE_ACTION_IDS = Object.freeze([
  "provider.profile.professional-profile.update",
  "provider.profile.availability.update",
  "provider.profile.background.update",
] as const)

describe("provider profile browser mutation rate policy", () => {
  it("accepts provider profile action ids for default browser mutation limits", () => {
    for (const actionId of PROVIDER_PROFILE_ACTION_IDS) {
      expect(normalizeActionId(actionId)).toBe(actionId)
    }
  })

  it("keeps provider profile mutations under the shared browser mutation policy stack", () => {
    expect(DEFAULT_BROWSER_MUTATION_POLICIES.map((policy) => policy.policyId)).toEqual(
      expect.arrayContaining([
        "RL-USER-MUTATION",
        "RL-USER-MUTATION-PRINCIPAL-ACTION",
        "RL-USER-MUTATION-NETWORK-ACTION",
      ])
    )
  })
})
