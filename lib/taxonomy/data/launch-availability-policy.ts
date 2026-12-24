import allowlistJson from "@/data/taxonomy/services/standard-digital-proposed-allowlist.json"
import type { ServiceLaunchAvailabilityEntry } from "@/lib/taxonomy/data/launch-availability-validation"

export const STANDARD_DIGITAL_PROPOSED_ALLOWLIST = Object.freeze(
  [...allowlistJson.categoryKeys].sort()
) as readonly string[]

export const STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET = new Set(
  STANDARD_DIGITAL_PROPOSED_ALLOWLIST
)

export const ENABLED_SELF_DECLARED_PROPOSED_ALLOWLIST = Object.freeze(
  [] as const
) as readonly string[]

export const ENABLED_SELF_DECLARED_PROPOSED_ALLOWLIST_SET = new Set(
  ENABLED_SELF_DECLARED_PROPOSED_ALLOWLIST
)

export const FAIL_CLOSED_POLICY_CLASSIFICATIONS = Object.freeze([
  "FAIL_CLOSED_PENDING_OWNER_REVIEW",
  "REGULATED_PENDING_OWNER_REVIEW",
  "UNRESOLVED_POLICY_PENDING_OWNER_REVIEW",
])

export const FAIL_CLOSED_POLICY_CLASSIFICATION_SET = new Set(
  FAIL_CLOSED_POLICY_CLASSIFICATIONS
)

export const R12_OWNER_REVIEW_EVIDENCE_SOURCE =
  "docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#standard-digital-proposed-allowlist"

export const R12_FAIL_CLOSED_EVIDENCE_SOURCE =
  "docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md#fail-closed-defaults"

export type TaxonomyLeafForAvailability = Readonly<{
  key: string
  labels: Readonly<{ en: string; ar: string }>
}>

function isOnSiteRiskKey(categoryKey: string): boolean {
  return (
    categoryKey === "lifestyle.coaching" ||
    categoryKey === "lifestyle.fitness-nutrition" ||
    categoryKey === "lifestyle.events"
  )
}

function isRegulatedRiskKey(categoryKey: string): boolean {
  return (
    categoryKey === "business.accounting-bookkeeping" ||
    categoryKey.startsWith("tutoring-education.") ||
    categoryKey === "lifestyle.coaching" ||
    categoryKey === "lifestyle.fitness-nutrition" ||
    categoryKey === "lifestyle.events"
  )
}

export function resolveProposedAvailabilityState(
  categoryKey: string,
  options: {
    standardDigitalProposedAllowlist?: ReadonlySet<string>
    enabledSelfDeclaredProposedAllowlist?: ReadonlySet<string>
  } = {}
): "ENABLED" | "ENABLED_SELF_DECLARED" | "COMING_SOON" {
  const standardAllowlist =
    options.standardDigitalProposedAllowlist ??
    STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET
  const selfDeclaredAllowlist =
    options.enabledSelfDeclaredProposedAllowlist ??
    ENABLED_SELF_DECLARED_PROPOSED_ALLOWLIST_SET

  if (standardAllowlist.has(categoryKey)) {
    return "ENABLED"
  }
  if (selfDeclaredAllowlist.has(categoryKey)) {
    return "ENABLED_SELF_DECLARED"
  }
  return "COMING_SOON"
}

export function buildLaunchAvailabilityEntryForLeaf(
  leaf: TaxonomyLeafForAvailability,
  options: {
    standardDigitalProposedAllowlist?: ReadonlySet<string>
    enabledSelfDeclaredProposedAllowlist?: ReadonlySet<string>
    allowlistEvidenceSource?: string
    failClosedEvidenceSource?: string
  } = {}
): ServiceLaunchAvailabilityEntry {
  const proposedState = resolveProposedAvailabilityState(leaf.key, options)
  const selectableUnderState =
    proposedState === "ENABLED" || proposedState === "ENABLED_SELF_DECLARED"
  const comingSoon = proposedState === "COMING_SOON"
  const regulatedRiskFlag = isRegulatedRiskKey(leaf.key)
  const policyClassification = comingSoon
    ? "FAIL_CLOSED_PENDING_OWNER_REVIEW"
    : proposedState === "ENABLED_SELF_DECLARED"
      ? "SELF_DECLARED_PROPOSED_ALLOWLIST"
      : "STANDARD_DIGITAL_PROPOSED_ALLOWLIST"

  return Object.freeze({
    categoryKey: leaf.key,
    proposedState,
    selectableUnderState,
    evidenceSource: comingSoon
      ? (options.failClosedEvidenceSource ?? R12_FAIL_CLOSED_EVIDENCE_SOURCE)
      : (options.allowlistEvidenceSource ?? R12_OWNER_REVIEW_EVIDENCE_SOURCE),
    policyClassification,
    regulatedRiskFlag,
    credentialPosture: comingSoon ? "POLICY_EVIDENCE_REQUIRED" : "NONE",
    onSiteRiskFlag: isOnSiteRiskKey(leaf.key),
    ownerReviewRequired: true,
    reason: comingSoon
      ? `Fail-closed R1.2 review overlay: ${leaf.labels.en} is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement.`
      : `Explicit standard-digital proposed allowlist entry for ${leaf.labels.en}; owner mapping approval still required.`,
  })
}

export function buildLaunchAvailabilityOverlay(input: {
  release: Readonly<Record<string, unknown>>
  leaves: readonly TaxonomyLeafForAvailability[]
  options?: Parameters<typeof buildLaunchAvailabilityEntryForLeaf>[1]
}): Readonly<{
  release: Readonly<Record<string, unknown>>
  entries: readonly ServiceLaunchAvailabilityEntry[]
}> {
  const entries = input.leaves.map((leaf) =>
    buildLaunchAvailabilityEntryForLeaf(leaf, input.options)
  )
  const enabledCount = entries.filter(
    (entry) => entry.proposedState === "ENABLED"
  ).length
  const selfDeclaredCount = entries.filter(
    (entry) => entry.proposedState === "ENABLED_SELF_DECLARED"
  ).length
  const comingSoonCount = entries.filter(
    (entry) => entry.proposedState === "COMING_SOON"
  ).length

  return Object.freeze({
    release: Object.freeze({
      ...input.release,
      allowlist: Object.freeze({
        standardDigitalProposedCount: enabledCount,
        enabledSelfDeclaredProposedCount: selfDeclaredCount,
        comingSoonCount,
        standardDigitalProposedAllowlistSource:
          "data/taxonomy/services/standard-digital-proposed-allowlist.json",
      }),
    }),
    entries: Object.freeze(entries),
  })
}
