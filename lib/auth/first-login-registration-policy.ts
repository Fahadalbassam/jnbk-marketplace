import type { OnboardingState } from "@/lib/auth/account-state"

/**
 * Registration remains a product-state decision. Authentication eligibility
 * continues to be decided independently by the account-state boundary.
 */
export function isFirstLoginRegistrationRequired(
  onboardingState: OnboardingState
): boolean {
  return onboardingState === "not_started" || onboardingState === "in_progress"
}
