import {
  ENABLED_SELF_DECLARED_PROPOSED_ALLOWLIST_SET,
  FAIL_CLOSED_POLICY_CLASSIFICATION_SET,
  STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET,
} from "@/lib/taxonomy/data/launch-availability-policy"

export type LaunchAvailabilityState =
  | "ENABLED"
  | "ENABLED_SELF_DECLARED"
  | "COMING_SOON"
  | "DISABLED"
  | "PROHIBITED"

export const LAUNCH_AVAILABILITY_STATES = [
  "ENABLED",
  "ENABLED_SELF_DECLARED",
  "COMING_SOON",
  "DISABLED",
  "PROHIBITED",
] as const satisfies readonly LaunchAvailabilityState[]

export type ServiceLaunchAvailabilityEntry = Readonly<{
  categoryKey: string
  proposedState: LaunchAvailabilityState
  selectableUnderState: boolean
  evidenceSource: string
  policyClassification: string
  regulatedRiskFlag: boolean
  credentialPosture: string
  onSiteRiskFlag: boolean
  ownerReviewRequired: boolean
  reason: string
}>

export type ServiceLaunchAvailabilityData = Readonly<{
  release: Readonly<{
    id: string
    version: string
    status: string
    [key: string]: unknown
  }>
  entries: readonly ServiceLaunchAvailabilityEntry[]
}>

function expectedSelectable(state: LaunchAvailabilityState): boolean {
  return state === "ENABLED" || state === "ENABLED_SELF_DECLARED"
}

function assertNonBlank(value: string, label: string, categoryKey: string): void {
  if (!value.trim()) {
    throw new Error(`Launch availability ${label} is blank for ${categoryKey}`)
  }
}

export function validateLaunchAvailabilityData(input: {
  data: ServiceLaunchAvailabilityData
  expectedLeafKeys: readonly string[]
  requireOwnerReview?: boolean
  requireCandidateStatus?: boolean
  standardDigitalProposedAllowlist?: ReadonlySet<string>
  enabledSelfDeclaredProposedAllowlist?: ReadonlySet<string>
  strictPolicyRules?: boolean
}): void {
  const {
    data,
    expectedLeafKeys,
    requireOwnerReview = true,
    requireCandidateStatus = true,
    standardDigitalProposedAllowlist = STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET,
    enabledSelfDeclaredProposedAllowlist = ENABLED_SELF_DECLARED_PROPOSED_ALLOWLIST_SET,
    strictPolicyRules = true,
  } = input

  if (requireCandidateStatus && data.release.status !== "candidate") {
    throw new Error("Launch availability overlay must remain candidate-only")
  }

  const expectedLeafSet = new Set(expectedLeafKeys)
  const seen = new Set<string>()

  for (const entry of data.entries) {
    if (seen.has(entry.categoryKey)) {
      throw new Error(`Duplicate launch availability category: ${entry.categoryKey}`)
    }
    seen.add(entry.categoryKey)

    if (!expectedLeafSet.has(entry.categoryKey)) {
      throw new Error(`Unknown launch availability category: ${entry.categoryKey}`)
    }

    if (!LAUNCH_AVAILABILITY_STATES.includes(entry.proposedState)) {
      throw new Error(`Unknown launch availability state: ${entry.proposedState}`)
    }

    if (entry.selectableUnderState !== expectedSelectable(entry.proposedState)) {
      throw new Error(
        `Inconsistent selectableUnderState for ${entry.categoryKey}: ${entry.proposedState}`
      )
    }

    if (requireOwnerReview && !entry.ownerReviewRequired) {
      throw new Error(
        `Launch availability entry missing owner review flag: ${entry.categoryKey}`
      )
    }

    assertNonBlank(entry.evidenceSource, "evidenceSource", entry.categoryKey)
    assertNonBlank(entry.policyClassification, "policyClassification", entry.categoryKey)
    assertNonBlank(entry.credentialPosture, "credentialPosture", entry.categoryKey)
    assertNonBlank(entry.reason, "reason", entry.categoryKey)

    if (
      strictPolicyRules &&
      entry.regulatedRiskFlag &&
      (entry.proposedState === "ENABLED" ||
        entry.proposedState === "ENABLED_SELF_DECLARED")
    ) {
      throw new Error(
        `Regulated-risk category cannot be ENABLED: ${entry.categoryKey}`
      )
    }

    if (
      strictPolicyRules &&
      FAIL_CLOSED_POLICY_CLASSIFICATION_SET.has(entry.policyClassification) &&
      (entry.proposedState === "ENABLED" ||
        entry.proposedState === "ENABLED_SELF_DECLARED")
    ) {
      throw new Error(
        `Fail-closed policy classification cannot be ENABLED: ${entry.categoryKey}`
      )
    }

    if (
      strictPolicyRules &&
      entry.proposedState === "ENABLED" &&
      !standardDigitalProposedAllowlist.has(entry.categoryKey)
    ) {
      throw new Error(
        `ENABLED category is absent from explicit standard-digital allowlist: ${entry.categoryKey}`
      )
    }

    if (
      strictPolicyRules &&
      entry.proposedState === "ENABLED_SELF_DECLARED" &&
      !enabledSelfDeclaredProposedAllowlist.has(entry.categoryKey)
    ) {
      throw new Error(
        `ENABLED_SELF_DECLARED category is absent from explicit self-declared allowlist: ${entry.categoryKey}`
      )
    }
  }

  if (seen.size !== expectedLeafKeys.length) {
    throw new Error(
      `Launch availability overlay must cover ${expectedLeafKeys.length} leaves, found ${seen.size}`
    )
  }

  for (const leafKey of expectedLeafKeys) {
    if (!seen.has(leafKey)) {
      throw new Error(`Missing launch availability entry: ${leafKey}`)
    }
  }
}

export function buildLaunchAvailabilityIndex(
  entries: readonly ServiceLaunchAvailabilityEntry[]
): ReadonlyMap<string, ServiceLaunchAvailabilityEntry> {
  const index = new Map<string, ServiceLaunchAvailabilityEntry>()
  for (const entry of entries) {
    if (index.has(entry.categoryKey)) {
      throw new Error(`Duplicate launch availability category: ${entry.categoryKey}`)
    }
    index.set(entry.categoryKey, Object.freeze({ ...entry }))
  }
  return index
}
