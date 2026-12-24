import "server-only"

import bundleJson from "@/data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
import publishedBundleJson from "@/data/taxonomy/services/releases/service-release-bundle-published-vnext-2026-08-17.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import {
  buildBrowseBundleBindingRegistry,
  type ServiceBrowseBundleBinding,
} from "@/lib/taxonomy/data/service-browse-bundle-binding-registry"
import { resolveServiceLaunchAvailabilityRelease } from "@/lib/taxonomy/data/service-launch-availability-registry"
import type {
  ServiceReleaseBundleData,
  ServiceReleaseBundleManifest,
  ServiceReleaseBundleManifestEntry,
} from "@/lib/taxonomy/data/service-release-bundle-types"
import { resolveServiceTaxonomyRelease } from "@/lib/taxonomy/data/service-taxonomy-release-registry"

const bundleManifest = bundleManifestJson as unknown as ServiceReleaseBundleManifest
const reviewBundle = deepFreeze(bundleJson as unknown as ServiceReleaseBundleData)
const publishedBundle = deepFreeze(
  publishedBundleJson as unknown as ServiceReleaseBundleData
)

const reviewTaxonomy = resolveServiceTaxonomyRelease(
  reviewBundle.components.taxonomy.id
).data
const reviewAvailability = resolveServiceLaunchAvailabilityRelease(
  reviewBundle.components.availability.id
).data
const publishedTaxonomy = resolveServiceTaxonomyRelease(
  publishedBundle.components.taxonomy.id
).data
const publishedAvailability = resolveServiceLaunchAvailabilityRelease(
  publishedBundle.components.availability.id
).data

const bindingRegistry = buildBrowseBundleBindingRegistry({
  manifest: bundleManifest,
  bindings: [
    Object.freeze({
      bundle: reviewBundle,
      taxonomy: reviewTaxonomy,
      availability: reviewAvailability,
    }),
    Object.freeze({
      bundle: publishedBundle,
      taxonomy: publishedTaxonomy,
      availability: publishedAvailability,
    }),
  ],
})

export function resolveServiceBrowseBundleBinding(
  bundleId: string
): ServiceBrowseBundleBinding {
  return bindingRegistry.resolve(bundleId)
}

export function listServiceBrowseBundleManifest(): readonly ServiceReleaseBundleManifestEntry[] {
  return bindingRegistry.listManifestEntries()
}

export function getServiceBrowseBundleManifest(): Readonly<ServiceReleaseBundleManifest> {
  return bindingRegistry.manifest
}
