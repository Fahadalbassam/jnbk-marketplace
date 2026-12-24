import { describe, expect, it } from "vitest"

import {
  getInitialUserProvisioningPolicy,
  INITIAL_USER_DEFAULT_LOCALE,
} from "@/lib/auth/initial-user-policy"
import { isPrincipalAllowedAccountState } from "@/lib/auth/account-state"

describe("initial user provisioning policy", () => {
  it("returns enabled and not_started for ordinary first-login provisioning", () => {
    const policy = getInitialUserProvisioningPolicy()

    expect(policy.allowProvisioning).toBe(true)
    expect(policy.initialAccountState).toBe("enabled")
    expect(policy.initialOnboardingState).toBe("not_started")
    expect(policy.defaultLocale).toBe(INITIAL_USER_DEFAULT_LOCALE)
  })

  it("returns the same immutable policy on every call", () => {
    expect(getInitialUserProvisioningPolicy()).toBe(getInitialUserProvisioningPolicy())
  })

  it("does not grant pending principal access", () => {
    expect(isPrincipalAllowedAccountState("pending")).toBe(false)
    expect(isPrincipalAllowedAccountState("enabled")).toBe(true)
  })
})
