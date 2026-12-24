import type { ServiceLaunchAvailabilityEntry } from "@/lib/taxonomy/data/launch-availability-validation"
import type { LaunchAvailabilityState } from "@/lib/taxonomy/data/launch-availability-validation"

export type LaunchAvailabilityUsage =
  | "new-gig"
  | "browse"
  | "review-inspection"

export type LaunchAvailabilityEvaluation = Readonly<{
  state: LaunchAvailabilityState
  visible: boolean
  selectableForNewGig: boolean
  ownerReviewRequired: boolean
  credentialPosture: string
  policyClassification: string
}>

export function evaluateLaunchAvailability(
  entry: ServiceLaunchAvailabilityEntry,
  usage: LaunchAvailabilityUsage
): LaunchAvailabilityEvaluation {
  const state = entry.proposedState

  const visible =
    state === "ENABLED" ||
    state === "ENABLED_SELF_DECLARED" ||
    state === "COMING_SOON"

  const selectableForNewGig =
    usage !== "review-inspection" &&
    entry.selectableUnderState &&
    (state === "ENABLED" || state === "ENABLED_SELF_DECLARED")

  return Object.freeze({
    state,
    visible,
    selectableForNewGig,
    ownerReviewRequired: entry.ownerReviewRequired,
    credentialPosture: entry.credentialPosture,
    policyClassification: entry.policyClassification,
  })
}

export function getAvailabilityEntryForCategory(
  availabilityEntries: readonly ServiceLaunchAvailabilityEntry[],
  categoryKey: string
): ServiceLaunchAvailabilityEntry {
  const entry = availabilityEntries.find(
    (candidate) => candidate.categoryKey === categoryKey
  )
  if (!entry) {
    throw new Error(`Unknown launch availability entry: ${categoryKey}`)
  }
  return entry
}

export function assertSelectableForNewGig(
  entry: ServiceLaunchAvailabilityEntry,
  categoryKey: string
): void {
  const evaluation = evaluateLaunchAvailability(entry, "new-gig")
  if (!evaluation.selectableForNewGig) {
    throw new Error(
      `Category is not selectable for new Gig creation: ${categoryKey} (${entry.proposedState})`
    )
  }
}
