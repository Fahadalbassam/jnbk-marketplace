import "server-only"

import type { AppConfig } from "@/lib/config/schema"
import { connectMongo } from "@/lib/db/client"
import { MemoryRateLimitAdapter } from "@/lib/security/rate-limit/memory-adapter"
import {
  MongoRateLimitAdapter,
  UnavailableRateLimitAdapter,
} from "@/lib/security/rate-limit/mongo-adapter"
import type { RateLimitAdapter } from "@/lib/security/rate-limit/types"
import {
  DEFAULT_BROWSER_MUTATION_POLICIES,
  type RateLimitPolicyDefinition,
} from "@/lib/security/rate-limit/policies"

function resolveRateLimitKeyMaterial(config: AppConfig): string | undefined {
  return config.idempotency.fingerprintKey ?? config.session.secret ?? undefined
}

export async function createProductionRateLimitAdapter(
  config: AppConfig,
  policies: readonly RateLimitPolicyDefinition[] = DEFAULT_BROWSER_MUTATION_POLICIES
): Promise<RateLimitAdapter> {
  const keyMaterial = resolveRateLimitKeyMaterial(config)

  if (!config.requestSecurity.rateLimitEnforce) {
    return new MemoryRateLimitAdapter(policies, keyMaterial)
  }

  try {
    const client = await connectMongo()
    return new MongoRateLimitAdapter(
      client.db(config.mongodb.dbName),
      policies,
      keyMaterial
    )
  } catch {
    if (config.runtime.appEnv === "production") {
      return new UnavailableRateLimitAdapter()
    }
    return new MemoryRateLimitAdapter(policies, keyMaterial)
  }
}

export function createTestRateLimitAdapter(
  policies: readonly RateLimitPolicyDefinition[] = DEFAULT_BROWSER_MUTATION_POLICIES
): RateLimitAdapter {
  return new MemoryRateLimitAdapter(policies)
}
