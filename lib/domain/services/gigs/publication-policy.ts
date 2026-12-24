import {
  cloneAndDeepFreeze,
  isPlainRecord,
} from "@/lib/domain/services/gigs/immutability"
import { normalizeCanonicalIdentifier } from "@/lib/domain/services/gigs/normalization"

export const SERVICE_PUBLICATION_POLICY_VERSION_AUTOMATIC_V1 =
  "service-publication-automatic-v1" as const

export const SERVICE_PUBLICATION_MEDIA_ELIGIBILITY_MODES = Object.freeze([
  "ZERO_MEDIA_ONLY",
  "GOVERNED_MEDIA",
] as const)

export type ServicePublicationMediaEligibilityMode =
  (typeof SERVICE_PUBLICATION_MEDIA_ELIGIBILITY_MODES)[number]

export type ServicePublicationPolicy = Readonly<{
  policyVersion: string
  approvalState: "APPROVED" | "PROVISIONAL"
  moderationRequired: boolean
  directActivationAllowed: boolean
  reactiveEnforcementRequired: boolean
  mediaEligibilityMode: ServicePublicationMediaEligibilityMode
}>

const SERVICE_PUBLICATION_POLICY_KEYS = Object.freeze([
  "policyVersion",
  "approvalState",
  "moderationRequired",
  "directActivationAllowed",
  "reactiveEnforcementRequired",
  "mediaEligibilityMode",
] as const)

export function createServicePublicationPolicy(
  input: ServicePublicationPolicy
): ServicePublicationPolicy {
  if (!isPlainRecord(input)) {
    throw new TypeError("Service publication policy must be a plain record")
  }
  const policy = cloneAndDeepFreeze(input)
  const keys = Reflect.ownKeys(policy)
  if (
    keys.length !== SERVICE_PUBLICATION_POLICY_KEYS.length ||
    keys.some(
      (key) =>
        typeof key !== "string" ||
        !SERVICE_PUBLICATION_POLICY_KEYS.includes(
          key as (typeof SERVICE_PUBLICATION_POLICY_KEYS)[number]
        )
    )
  ) {
    throw new TypeError("Service publication policy has an invalid shape")
  }

  normalizeCanonicalIdentifier(policy.policyVersion)
  if (
    policy.approvalState !== "APPROVED" &&
    policy.approvalState !== "PROVISIONAL"
  ) {
    throw new TypeError("Service publication approval state is invalid")
  }
  if (
    typeof policy.moderationRequired !== "boolean" ||
    typeof policy.directActivationAllowed !== "boolean" ||
    typeof policy.reactiveEnforcementRequired !== "boolean" ||
    !SERVICE_PUBLICATION_MEDIA_ELIGIBILITY_MODES.includes(
      policy.mediaEligibilityMode
    )
  ) {
    throw new TypeError("Service publication policy facts are invalid")
  }
  if (
    policy.moderationRequired === policy.directActivationAllowed ||
    (policy.directActivationAllowed && !policy.reactiveEnforcementRequired)
  ) {
    throw new TypeError("Service publication policy facts are contradictory")
  }

  return policy
}

export const SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1 =
  createServicePublicationPolicy({
    policyVersion: SERVICE_PUBLICATION_POLICY_VERSION_AUTOMATIC_V1,
    approvalState: "APPROVED",
    moderationRequired: false,
    directActivationAllowed: true,
    reactiveEnforcementRequired: true,
    mediaEligibilityMode: "ZERO_MEDIA_ONLY",
  })

export const SERVICE_PUBLICATION_POLICIES: readonly ServicePublicationPolicy[] =
  Object.freeze([SERVICE_PUBLICATION_POLICY_AUTOMATIC_V1])

export function findServicePublicationPolicy(
  policyVersion: string
): ServicePublicationPolicy | null {
  return (
    SERVICE_PUBLICATION_POLICIES.find(
      (policy) => policy.policyVersion === policyVersion
    ) ?? null
  )
}
