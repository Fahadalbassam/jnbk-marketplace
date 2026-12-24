import "server-only"

import type { ProvisioningPolicy } from "@/lib/auth/provisioning"

export const INITIAL_USER_DEFAULT_LOCALE = "en" as const

const INITIAL_USER_PROVISIONING_POLICY: ProvisioningPolicy = Object.freeze({
  allowProvisioning: true,
  initialAccountState: "enabled",
  initialOnboardingState: "not_started",
  defaultLocale: INITIAL_USER_DEFAULT_LOCALE,
})

/**
 * Server-only initial account policy for ordinary first-login Auth0 provisioning.
 * Not influenced by browser input, Auth0 metadata, email, or connection type.
 */
export function getInitialUserProvisioningPolicy(): ProvisioningPolicy {
  return INITIAL_USER_PROVISIONING_POLICY
}
