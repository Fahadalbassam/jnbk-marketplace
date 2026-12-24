import "server-only"

import type { AppConfig } from "@/lib/config/schema"
import {
  createProductionRateLimitAdapter,
  MemoryRateLimitAdapter,
  targetRateKey,
  type RateLimitAdapter,
  type RateLimitDecision,
} from "@/lib/security/rate-limit"
import type { RateLimitPolicyDefinition } from "@/lib/security/rate-limit/policies"

export const RL_SERVICE_OWNER_LIFECYCLE_PROVIDER_HOURLY_V1: RateLimitPolicyDefinition =
  Object.freeze({
    policyId: "RL-USER-MUTATION-PROVIDER",
    version: "v1",
    windowMs: 60 * 60 * 1_000,
    limit: 20,
    dimension: "target_action",
  })

const OWNER_LIFECYCLE_PROVIDER_POLICIES = Object.freeze([
  RL_SERVICE_OWNER_LIFECYCLE_PROVIDER_HOURLY_V1,
] as const)

function keyMaterial(config: AppConfig): string | undefined {
  return config.idempotency.fingerprintKey ?? config.session.secret ?? undefined
}

export async function checkServiceOwnerLifecycleProviderRateLimit(input: {
  actionId: string
  providerProfileId: string
  config: AppConfig
  now: Date
  adapter?: RateLimitAdapter
}): Promise<RateLimitDecision> {
  const material = keyMaterial(input.config)
  const adapter =
    input.adapter ??
    (await createProductionRateLimitAdapter(
      input.config,
      OWNER_LIFECYCLE_PROVIDER_POLICIES
    ))
  return adapter.checkAndConsume({
    action: input.actionId,
    targetKey: targetRateKey(input.providerProfileId, material),
    networkKey: "service-owner-lifecycle-provider-only",
    cost: 1,
    policyVersion: "v1",
    now: input.now,
  })
}

export function createServiceOwnerLifecycleRateLimitTestAdapter(
  material?: string
): RateLimitAdapter {
  return new MemoryRateLimitAdapter(OWNER_LIFECYCLE_PROVIDER_POLICIES, material)
}
