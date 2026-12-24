import type { WorkspaceSummaryV1 } from "@/lib/account/marketplace-workspace-summary"

export type ProviderDashboardState =
  | "NOT_STARTED"
  | "IN_PROGRESS"
  | "ACTIVE"
  | "UNAVAILABLE"

/**
 * Reduce the server-owned provider authority projection to the finite states
 * that the dashboard is allowed to present as navigation or CTAs.
 */
export function getProviderDashboardState(
  summary: Pick<WorkspaceSummaryV1, "servicesProvider">
): ProviderDashboardState {
  switch (summary.servicesProvider.authority) {
    case "NOT_ACTIVATED":
      return "NOT_STARTED"
    case "NEEDS_SETUP":
      return "IN_PROGRESS"
    case "AVAILABLE":
      return "ACTIVE"
    default:
      return "UNAVAILABLE"
  }
}
