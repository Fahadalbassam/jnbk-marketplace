import "server-only"

import candidate1Json from "@/data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05.json"
import candidate2Json from "@/data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-2.json"
import candidate3Json from "@/data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-3.json"
import publishedAvailabilityJson from "@/data/taxonomy/services/releases/service-launch-availability-published-vnext-2026-08-17.json"
import manifestJson from "@/data/taxonomy/services/service-launch-availability.release-manifest.json"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import { validateLaunchAvailabilityArtifactLocal } from "@/lib/taxonomy/data/launch-availability-artifact-validation"
import {
  buildLaunchAvailabilityIndex,
  type ServiceLaunchAvailabilityData,
  type ServiceLaunchAvailabilityEntry,
} from "@/lib/taxonomy/data/launch-availability-validation"
import {
  buildReleaseRegistry,
  type ReleaseManifest,
  type ReleaseManifestEntry,
} from "@/lib/taxonomy/data/service-release-manifest-validation"

export type ServiceLaunchAvailabilityManifestEntry = ReleaseManifestEntry

export type ServiceLaunchAvailabilityArtifact = Readonly<{
  release: ServiceLaunchAvailabilityData["release"]
  manifest: ServiceLaunchAvailabilityManifestEntry
  data: ServiceLaunchAvailabilityData
}>

const manifest = manifestJson as unknown as ReleaseManifest
const candidate1Data = deepFreeze(
  candidate1Json as unknown as ServiceLaunchAvailabilityData
)
const candidate2Data = deepFreeze(
  candidate2Json as unknown as ServiceLaunchAvailabilityData
)
const candidate3Data = deepFreeze(
  candidate3Json as unknown as ServiceLaunchAvailabilityData
)
const publishedAvailabilityData = deepFreeze(
  publishedAvailabilityJson as unknown as ServiceLaunchAvailabilityData
)

for (const [data, options] of [
  [
    candidate1Data,
    { requireOwnerReview: false, strictPolicyRules: false },
  ],
  [
    candidate2Data,
    { requireOwnerReview: true, strictPolicyRules: false },
  ],
  [
    candidate3Data,
    { requireOwnerReview: true, strictPolicyRules: true },
  ],
] as const) {
  validateLaunchAvailabilityArtifactLocal({
    data,
    requireCandidateStatus: true,
    requireOwnerReview: options.requireOwnerReview,
    strictPolicyRules: options.strictPolicyRules,
  })
}

validateLaunchAvailabilityArtifactLocal({
  data: publishedAvailabilityData,
  requireCandidateStatus: false,
  requireOwnerReview: true,
  strictPolicyRules: false,
})

const registry = buildReleaseRegistry<
  ServiceLaunchAvailabilityData,
  ServiceLaunchAvailabilityArtifact
>({
  manifest,
  expectedSchema: "service-launch-availability-release-manifest/v1",
  expectedDomain: "services",
  unknownMessage: "Unknown launch availability release",
  artifacts: [
    { id: String(candidate1Data.release.id), data: candidate1Data },
    { id: String(candidate2Data.release.id), data: candidate2Data },
    { id: String(candidate3Data.release.id), data: candidate3Data },
    {
      id: String(publishedAvailabilityData.release.id),
      data: publishedAvailabilityData,
    },
  ],
  toArtifact(entry, data) {
    return Object.freeze({
      release: Object.freeze({ ...data.release }),
      manifest: Object.freeze({ ...entry }),
      data,
    })
  },
})

const currentData = registry.resolve(registry.currentReviewReleaseId).data
const entryByCategoryKey = buildLaunchAvailabilityIndex(currentData.entries)

export const currentServiceLaunchAvailabilityReviewReleaseId =
  registry.currentReviewReleaseId
export const serviceLaunchAvailabilityData = currentData

export function resolveLaunchAvailabilityEntry(
  categoryKey: string
): ServiceLaunchAvailabilityEntry {
  const entry = entryByCategoryKey.get(categoryKey)
  if (!entry) {
    throw new Error(`Unknown launch availability entry: ${categoryKey}`)
  }
  return entry
}

export function listLaunchAvailabilityEntries(): readonly ServiceLaunchAvailabilityEntry[] {
  return Object.freeze([...currentData.entries])
}

export function listServiceLaunchAvailabilityManifest(): readonly ServiceLaunchAvailabilityManifestEntry[] {
  return registry.manifestEntries
}

export function resolveServiceLaunchAvailabilityRelease(
  releaseId: string
): ServiceLaunchAvailabilityArtifact {
  return registry.resolve(releaseId)
}
