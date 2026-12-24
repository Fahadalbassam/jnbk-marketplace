import type { AccountState, OnboardingState } from "@/lib/auth/account-state"
import type { JnbkPrincipal } from "@/lib/auth/auth-types"
import type { InternalUserId } from "@/lib/db/object-id"

export function createPrincipal(input: {
  userId: InternalUserId
  accountState: AccountState
  onboardingState: OnboardingState
  locale: string
  identityLinkId: string
  authenticatedAt: Date
}): JnbkPrincipal {
  return Object.freeze({
    userId: input.userId,
    accountState: input.accountState,
    onboardingState: input.onboardingState,
    locale: input.locale,
    identityLinkId: input.identityLinkId,
    authenticatedAt: input.authenticatedAt,
  })
}
