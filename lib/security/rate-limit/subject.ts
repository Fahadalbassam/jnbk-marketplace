import "server-only"

import {
  actionRateKey,
  compositeRateKey,
  type RateLimitCheckInput,
} from "@/lib/security/rate-limit/types"
import type { RateLimitPolicyDefinition } from "@/lib/security/rate-limit/policies"

export function subjectDigestForPolicy(
  policy: RateLimitPolicyDefinition,
  input: RateLimitCheckInput,
  keyMaterial?: string
): string | null {
  const actionKey = actionRateKey(input.action, keyMaterial)

  switch (policy.dimension) {
    case "principal":
      return input.principalKey ?? null
    case "network":
      return input.networkKey
    case "principal_action":
      return input.principalKey
        ? compositeRateKey(
            "principal_action",
            [input.principalKey, actionKey],
            keyMaterial
          )
        : null
    case "network_action":
      return compositeRateKey(
        "network_action",
        [input.networkKey, actionKey],
        keyMaterial
      )
    case "target_action":
      return input.targetKey
        ? compositeRateKey(
            "target_action",
            [input.targetKey, actionKey],
            keyMaterial
          )
        : null
    case "credential_action":
      return input.credentialKey
        ? compositeRateKey(
            "credential_action",
            [input.credentialKey, actionKey],
            keyMaterial
          )
        : null
    case "global_emergency":
      return "global"
    default:
      return null
  }
}
