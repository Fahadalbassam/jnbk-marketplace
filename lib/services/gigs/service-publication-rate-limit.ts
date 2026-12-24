import "server-only"

import type { AppConfig } from "@/lib/config/schema"
import {
  createProductionRateLimitAdapter,
  MemoryRateLimitAdapter,
  targetRateKey,
  type RateLimitAdapter,
  type RateLimitDecision,
} from "@/lib/security/rate-limit"
import { SERVICE_PUBLICATION_SUBMIT_POLICIES } from "@/lib/security/rate-limit/policies"

export type ServicePublicationProviderRateLimitInput = Readonly<{
  actionId: string
  providerProfileId: string
  config: AppConfig
  now: Date
  adapter?: RateLimitAdapter
}>

function resolveRateLimitKeyMaterial(config: AppConfig): string | undefined {
  return config.idempotency.fingerprintKey ?? config.session.secret ?? undefined
}

/** Server-derived provider profile identity; never accept client-supplied keys. */
export function servicePublicationProviderRateTargetKey(
  providerProfileId: string,
  config: AppConfig
): string {
  return targetRateKey(
    providerProfileId,
    resolveRateLimitKeyMaterial(config)
  )
}

export async function checkServicePublicationProviderRateLimit(
  input: ServicePublicationProviderRateLimitInput
): Promise<RateLimitDecision> {
  const adapter =
    input.adapter ??
    (await createProductionRateLimitAdapter(
      input.config,
      SERVICE_PUBLICATION_SUBMIT_POLICIES
    ))

  return adapter.checkAndConsume({
    action: input.actionId,
    targetKey: servicePublicationProviderRateTargetKey(
      input.providerProfileId,
      input.config
    ),
    networkKey: "service-publication-provider-only",
    cost: 1,
    policyVersion: "v1",
    now: input.now,
  })
}

export function createServicePublicationProviderRateLimitTestAdapter(
  keyMaterial?: string
): RateLimitAdapter {
  return new MemoryRateLimitAdapter(
    SERVICE_PUBLICATION_SUBMIT_POLICIES,
    keyMaterial
  )
}
