import "server-only"

import { z } from "zod"

import {
  ConfigValidationError,
  formatValidationError,
} from "@/lib/config/errors"
import {
  findServiceRetentionPolicySet,
  hasServicePublicationRetentionAuthority,
  type ServiceRetentionPolicySet,
} from "@/lib/domain/services/gigs/retention-policy"

export const SERVICE_RETENTION_POLICY_VERSION_KEY =
  "JNBK_SERVICE_RETENTION_POLICY_VERSION"

export const serviceRetentionEnvFields = {
  JNBK_SERVICE_RETENTION_POLICY_VERSION: z.string().optional(),
} as const

export type ServiceRetentionConfig = Readonly<{
  policySet: ServiceRetentionPolicySet | null
  publicationPolicySet: ServiceRetentionPolicySet | null
}>

/**
 * An absent version leaves `policySet` null so persistent Service commands fail
 * closed with `FEATURE_UNAVAILABLE`; a version that is present but unusable is
 * an operator misconfiguration and fails the boot instead of silently
 * degrading to no retention.
 */
export function resolveServiceRetentionConfig(
  env: Readonly<{ JNBK_SERVICE_RETENTION_POLICY_VERSION?: string }>,
  appEnv: "development" | "production" | "test"
): ServiceRetentionConfig {
  const requested = env.JNBK_SERVICE_RETENTION_POLICY_VERSION?.trim() ?? ""
  if (requested === "") {
    return Object.freeze({ policySet: null, publicationPolicySet: null })
  }

  const policySet = findServiceRetentionPolicySet(requested)
  if (policySet === null) {
    throw new ConfigValidationError(
      formatValidationError([SERVICE_RETENTION_POLICY_VERSION_KEY])
    )
  }
  if (appEnv === "production" && policySet.approvalState !== "APPROVED") {
    throw new ConfigValidationError(
      formatValidationError([SERVICE_RETENTION_POLICY_VERSION_KEY])
    )
  }

  return Object.freeze({
    policySet,
    publicationPolicySet: hasServicePublicationRetentionAuthority(policySet)
      ? policySet
      : null,
  })
}
