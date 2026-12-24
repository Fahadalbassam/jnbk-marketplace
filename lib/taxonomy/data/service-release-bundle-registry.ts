import "server-only"

import bundleJson from "@/data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
import publishedBundleJson from "@/data/taxonomy/services/releases/service-release-bundle-published-vnext-2026-08-17.json"
import briefManifestJson from "@/data/taxonomy/services/service-brief-schema.release-manifest.json"
import gigManifestJson from "@/data/taxonomy/services/service-gig-schema.release-manifest.json"
import availabilityManifestJson from "@/data/taxonomy/services/service-launch-availability.release-manifest.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import {
  buildServiceReleaseBundleRegistry,
  validateBundleComponentCompatibility,
} from "@/lib/taxonomy/data/service-release-bundle-validation"
import type {
  ServiceReleaseBundleArtifact,
} from "@/lib/taxonomy/data/service-release-bundle-validation"
import type {
  ServiceReleaseBundleData,
  ServiceReleaseBundleManifest,
  ServiceReleaseBundleManifestEntry,
} from "@/lib/taxonomy/data/service-release-bundle-types"
import type { ReleaseManifest } from "@/lib/taxonomy/data/service-release-manifest-validation"

const manifest = bundleManifestJson as unknown as ServiceReleaseBundleManifest
const reviewBundleData = deepFreeze(
  bundleJson as unknown as ServiceReleaseBundleData
)
const publishedBundleData = deepFreeze(
  publishedBundleJson as unknown as ServiceReleaseBundleData
)

validateBundleComponentCompatibility({
  bundle: reviewBundleData,
  domainManifestEntries: {
    taxonomy: (taxonomyManifestJson as unknown as ReleaseManifest).releases,
    gigSchema: (gigManifestJson as unknown as ReleaseManifest).releases,
    briefSchema: (briefManifestJson as unknown as ReleaseManifest).releases,
    availability: (availabilityManifestJson as unknown as ReleaseManifest).releases,
  },
})

const registry = buildServiceReleaseBundleRegistry({
  manifest,
  expectedSchema: "service-release-bundle-manifest/v1",
  expectedDomain: "services",
  unknownMessage: "Unknown service release bundle",
  bundles: [reviewBundleData, publishedBundleData],
})

export const currentServiceReleaseReviewBundleId = registry.currentReviewBundleId

export function resolveServiceReleaseBundle(
  bundleId: string
): ServiceReleaseBundleArtifact {
  return registry.resolve(bundleId)
}

export function listServiceReleaseBundleManifest(): readonly ServiceReleaseBundleManifestEntry[] {
  return registry.manifestEntries
}
