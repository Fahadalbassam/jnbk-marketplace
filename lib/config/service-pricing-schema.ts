import "server-only"

import { z } from "zod"

import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"
import type { PricingPolicy } from "@/lib/domain/services/gigs/money"
import { findServicePricingPolicy } from "@/lib/domain/services/gigs/pricing-policy"

export const SERVICE_PRICING_POLICY_VERSION_KEY =
  "JNBK_SERVICE_PRICING_POLICY_VERSION"

export const servicePricingEnvFields = {
  JNBK_SERVICE_PRICING_POLICY_VERSION: z.string().optional(),
} as const

export type ServicePricingConfig = Readonly<{
  policy: PricingPolicy | null
}>

/**
 * Missing policy selection is an intentional fail-closed state for Service
 * money readiness. A present unknown or unusable version is an operator error
 * and fails boot rather than selecting a test/default policy.
 */
export function resolveServicePricingConfig(
  env: Readonly<{ JNBK_SERVICE_PRICING_POLICY_VERSION?: string }>,
  appEnv: "development" | "production" | "test"
): ServicePricingConfig {
  const requested = env.JNBK_SERVICE_PRICING_POLICY_VERSION?.trim() ?? ""
  if (requested === "") return Object.freeze({ policy: null })

  const policy = findServicePricingPolicy(requested)
  if (
    policy === null ||
    policy.approvalStatus !== "approved" ||
    !policy.compatibleEnvironments.includes(appEnv)
  ) {
    throw new ConfigValidationError(
      formatValidationError([SERVICE_PRICING_POLICY_VERSION_KEY])
    )
  }

  return Object.freeze({ policy })
}
