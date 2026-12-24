import {
  ENABLED_SELF_DECLARED_PROPOSED_ALLOWLIST_SET,
  FAIL_CLOSED_POLICY_CLASSIFICATION_SET,
  STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET,
} from "@/lib/taxonomy/data/launch-availability-policy"
import {
  LAUNCH_AVAILABILITY_STATES,
  type LaunchAvailabilityState,
  type ServiceLaunchAvailabilityData,
  type ServiceLaunchAvailabilityEntry,
} from "@/lib/taxonomy/data/launch-availability-validation"
import { ServiceReleaseManifestError } from "@/lib/taxonomy/data/service-release-manifest-validation"

function fail(code: string, message: string): never {
  throw new ServiceReleaseManifestError(`${code}: ${message}`)
}

function expectedSelectable(state: LaunchAvailabilityState): boolean {
  return state === "ENABLED" || state === "ENABLED_SELF_DECLARED"
}

function assertNonBlank(value: string, label: string, categoryKey: string): void {
  if (!value.trim()) {
    fail("AVAILABILITY_BLANK_FIELD", `${label} is blank for ${categoryKey}`)
  }
}

export function validateLaunchAvailabilityArtifactLocal(input: {
  data: ServiceLaunchAvailabilityData
  requireOwnerReview?: boolean
  requireCandidateStatus?: boolean
  strictPolicyRules?: boolean
}): void {
  const {
    data,
    requireOwnerReview = false,
    requireCandidateStatus = false,
    strictPolicyRules = false,
  } = input

  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    fail("AVAILABILITY_INVALID_ROOT", "availability data must be an object")
  }

  const release = data.release
  if (release === null || typeof release !== "object" || Array.isArray(release)) {
    fail("AVAILABILITY_INVALID_RELEASE", "availability release must be an object")
  }

  if (typeof release.id !== "string" || !release.id.trim()) {
    fail("AVAILABILITY_BLANK_RELEASE_ID", "availability release id is blank")
  }
  if (typeof release.version !== "string" || !release.version.trim()) {
    fail("AVAILABILITY_BLANK_RELEASE_VERSION", "availability release version is blank")
  }
  if (typeof release.status !== "string" || !release.status.trim()) {
    fail("AVAILABILITY_BLANK_RELEASE_STATUS", "availability release status is blank")
  }

  if (requireCandidateStatus && release.status !== "candidate") {
    fail("AVAILABILITY_NOT_CANDIDATE", "availability overlay must remain candidate-only")
  }

  if (!Array.isArray(data.entries)) {
    fail("AVAILABILITY_INVALID_ENTRIES", "availability entries must be an array")
  }

  const seen = new Set<string>()
  for (const entry of data.entries) {
    validateLaunchAvailabilityEntryLocal({
      entry,
      seen,
      requireOwnerReview,
      strictPolicyRules,
    })
  }
}

export function validateLaunchAvailabilityEntryLocal(input: {
  entry: ServiceLaunchAvailabilityEntry
  seen: Set<string>
  requireOwnerReview: boolean
  strictPolicyRules: boolean
}): void {
  const { entry, seen, requireOwnerReview, strictPolicyRules } = input

  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
    fail("AVAILABILITY_INVALID_ENTRY", "availability entry must be an object")
  }

  if (typeof entry.categoryKey !== "string" || !entry.categoryKey.trim()) {
    fail("AVAILABILITY_BLANK_CATEGORY_KEY", "availability categoryKey is blank")
  }

  if (seen.has(entry.categoryKey)) {
    fail("AVAILABILITY_DUPLICATE_CATEGORY", entry.categoryKey)
  }
  seen.add(entry.categoryKey)

  if (!LAUNCH_AVAILABILITY_STATES.includes(entry.proposedState)) {
    fail("UNKNOWN_AVAILABILITY_STATE", `${entry.categoryKey}:${entry.proposedState}`)
  }

  if (entry.selectableUnderState !== expectedSelectable(entry.proposedState)) {
    fail(
      "AVAILABILITY_SELECTABLE_STATE_CONFLICT",
      `${entry.categoryKey}:${entry.proposedState}`
    )
  }

  if (requireOwnerReview && !entry.ownerReviewRequired) {
    fail("AVAILABILITY_OWNER_REVIEW_REQUIRED", entry.categoryKey)
  }

  assertNonBlank(entry.evidenceSource, "evidenceSource", entry.categoryKey)
  assertNonBlank(entry.policyClassification, "policyClassification", entry.categoryKey)
  assertNonBlank(entry.credentialPosture, "credentialPosture", entry.categoryKey)
  assertNonBlank(entry.reason, "reason", entry.categoryKey)

  if (
    strictPolicyRules &&
    entry.regulatedRiskFlag &&
    (entry.proposedState === "ENABLED" || entry.proposedState === "ENABLED_SELF_DECLARED")
  ) {
    fail("AVAILABILITY_REGULATED_ENABLED", entry.categoryKey)
  }

  if (
    strictPolicyRules &&
    FAIL_CLOSED_POLICY_CLASSIFICATION_SET.has(entry.policyClassification) &&
    (entry.proposedState === "ENABLED" || entry.proposedState === "ENABLED_SELF_DECLARED")
  ) {
    fail("AVAILABILITY_FAIL_CLOSED_ENABLED", entry.categoryKey)
  }

  if (
    strictPolicyRules &&
    entry.proposedState === "ENABLED" &&
    !STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET.has(entry.categoryKey)
  ) {
    fail("AVAILABILITY_STANDARD_ALLOWLIST", entry.categoryKey)
  }

  if (
    strictPolicyRules &&
    entry.proposedState === "ENABLED_SELF_DECLARED" &&
    !ENABLED_SELF_DECLARED_PROPOSED_ALLOWLIST_SET.has(entry.categoryKey)
  ) {
    fail("AVAILABILITY_SELF_DECLARED_ALLOWLIST", entry.categoryKey)
  }
}

export function validateAvailabilityTaxonomyPairing(input: {
  taxonomyLeafKeys: readonly string[]
  availability: Readonly<{ entries: readonly ServiceLaunchAvailabilityEntry[] }>
}): void {
  const leafKeys = new Set(
    input.taxonomyLeafKeys.map((key) => key.trim()).filter(Boolean)
  )

  if (leafKeys.size === 0) {
    fail("TAXONOMY_NO_LEAVES", "taxonomy has no selectable leaves")
  }

  const availabilityByKey = new Map<string, ServiceLaunchAvailabilityEntry>()
  for (const entry of input.availability.entries) {
    const normalizedKey = entry.categoryKey.trim()
    if (availabilityByKey.has(normalizedKey)) {
      fail("AVAILABILITY_DUPLICATE_CATEGORY", normalizedKey)
    }
    availabilityByKey.set(normalizedKey, entry)
  }

  if (availabilityByKey.size !== leafKeys.size) {
    fail(
      "AVAILABILITY_LEAF_COUNT_MISMATCH",
      `expected ${leafKeys.size}, found ${availabilityByKey.size}`
    )
  }

  for (const leafKey of leafKeys) {
    const entry = availabilityByKey.get(leafKey)
    if (!entry) {
      fail("MISSING_AVAILABILITY_ENTRY", leafKey)
    }
    if (!LAUNCH_AVAILABILITY_STATES.includes(entry.proposedState)) {
      fail("UNKNOWN_AVAILABILITY_STATE", `${leafKey}:${entry.proposedState}`)
    }
    if (entry.proposedState === "COMING_SOON" && entry.selectableUnderState) {
      fail("COMING_SOON_SELECTABLE_CONFLICT", leafKey)
    }
    if (
      (entry.proposedState === "ENABLED" ||
        entry.proposedState === "ENABLED_SELF_DECLARED") &&
      !entry.selectableUnderState
    ) {
      fail("ENABLED_SELECTABLE_CONFLICT", leafKey)
    }
    if (entry.proposedState === "DISABLED" && entry.selectableUnderState) {
      fail("DISABLED_SELECTABLE_CONFLICT", leafKey)
    }
    if (entry.proposedState === "PROHIBITED" && entry.selectableUnderState) {
      fail("PROHIBITED_SELECTABLE_CONFLICT", leafKey)
    }
  }

  for (const entry of input.availability.entries) {
    if (!leafKeys.has(entry.categoryKey.trim())) {
      fail("ORPHAN_AVAILABILITY_ENTRY", entry.categoryKey)
    }
  }
}
