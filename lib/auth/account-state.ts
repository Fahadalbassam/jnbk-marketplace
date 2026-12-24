import "server-only"

export type AccountState =
  | "pending"
  | "enabled"
  | "restricted"
  | "suspended"
  | "deletion_pending"
  | "deleted"

export type OnboardingState = "not_started" | "in_progress" | "completed"

export const PRINCIPAL_ALLOWED_ACCOUNT_STATES: ReadonlySet<AccountState> = new Set([
  "enabled",
])

export function isPrincipalAllowedAccountState(state: AccountState): boolean {
  return PRINCIPAL_ALLOWED_ACCOUNT_STATES.has(state)
}
