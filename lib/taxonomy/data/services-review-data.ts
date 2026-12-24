import "server-only"

import { resolveServiceReleaseSet } from "@/lib/taxonomy/data/service-release-set-resolver"
import { assertTrustedReviewRuntime } from "@/lib/taxonomy/runtime-access"

export function getServicesReviewReleaseSet() {
  assertTrustedReviewRuntime()
  return resolveServiceReleaseSet("candidate-review")
}

export function getServicesReviewTaxonomyData() {
  return getServicesReviewReleaseSet().taxonomy
}

export function getServicesReviewGigData() {
  return getServicesReviewReleaseSet().gig
}

export function getServicesReviewBriefData() {
  return getServicesReviewReleaseSet().brief
}

export function getServicesReviewAvailabilityData() {
  return getServicesReviewReleaseSet().availability
}
