import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import { validateServiceBrowseBundleSemantics } from "@/lib/taxonomy/data/service-browse-semantic-validation"
import type {
  ServiceReleaseBundleData,
  ServiceReleaseBundleManifest,
  ServiceReleaseBundleManifestEntry,
} from "@/lib/taxonomy/data/service-release-bundle-types"
import {
  resolveCurrentPublishedBundleId,
  resolveCurrentReviewBundleId,
} from "@/lib/taxonomy/data/service-release-bundle-validation"
import type { ServiceLaunchAvailabilityData } from "@/lib/taxonomy/data/launch-availability-validation"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import { ServiceReleaseManifestError } from "@/lib/taxonomy/data/service-release-manifest-validation"

export type ServiceBrowseBundleBinding = Readonly<{
  bundle: ServiceReleaseBundleData
  manifestEntry: ServiceReleaseBundleManifestEntry
}>

export type BrowseBundleBindingRegistryInput = Readonly<{
  manifest: ServiceReleaseBundleManifest
  bindings: readonly Readonly<{
    bundle: ServiceReleaseBundleData
    taxonomy: ServiceTaxonomyData
    availability: ServiceLaunchAvailabilityData
  }>[]
}>

const SHA256_RE = /^[a-f0-9]{64}$/

function fail(code: string, message?: string): never {
  throw new ServiceReleaseManifestError(
    message ? `${code}: ${message}` : code
  )
}

function assertBrowseManifestEntryBinding(
  bundle: ServiceReleaseBundleData,
  manifestEntry: ServiceReleaseBundleManifestEntry
): void {
  if (manifestEntry.id !== bundle.release.id) {
    fail("BROWSE_MANIFEST_ENTRY_ID_MISMATCH", bundle.release.id)
  }
  if (manifestEntry.version !== bundle.release.version) {
    fail("BROWSE_MANIFEST_ENTRY_VERSION_MISMATCH", bundle.release.id)
  }
  if (manifestEntry.status !== bundle.release.status) {
    fail("BROWSE_MANIFEST_ENTRY_STATUS_MISMATCH", bundle.release.id)
  }
  const expectedPath = `data/taxonomy/services/releases/${bundle.release.id}.json`
  if (manifestEntry.artifactPath !== expectedPath) {
    fail("BROWSE_MANIFEST_ENTRY_ARTIFACT_PATH_MISMATCH", bundle.release.id)
  }
  if (!SHA256_RE.test(manifestEntry.sha256)) {
    fail("BROWSE_MANIFEST_ENTRY_INVALID_SHA256", bundle.release.id)
  }
}

function resolveRequiredBrowseBindingIds(
  manifest: ServiceReleaseBundleManifest
): ReadonlySet<string> {
  const required = new Set<string>()
  const reviewId = manifest.currentReviewBundleId?.trim()
  if (reviewId) {
    required.add(reviewId)
  }
  const publishedId = manifest.currentPublishedBundleId?.trim()
  if (publishedId) {
    required.add(publishedId)
  }
  return required
}

export function buildBrowseBundleBindingRegistry(
  input: BrowseBundleBindingRegistryInput
): Readonly<{
  manifest: ServiceReleaseBundleManifest
  resolve: (bundleId: string) => ServiceBrowseBundleBinding
  listManifestEntries: () => readonly ServiceReleaseBundleManifestEntry[]
  getVerifiedManifestEntry: (bundleId: string) => ServiceReleaseBundleManifestEntry
}> {
  const frozenManifest = deepFreeze({
    ...input.manifest,
    bundles: input.manifest.bundles.map((entry) => Object.freeze({ ...entry })),
  }) as ServiceReleaseBundleManifest

  const manifestById = new Map(
    frozenManifest.bundles.map((entry) => [entry.id, entry] as const)
  )
  const bindingById = new Map<string, ServiceBrowseBundleBinding>()
  const requiredBindingIds = resolveRequiredBrowseBindingIds(frozenManifest)

  for (const candidate of input.bindings) {
    const bundle = deepFreeze(candidate.bundle)
    const bundleId = bundle.release.id
    const manifestEntry = manifestById.get(bundleId)
    if (!manifestEntry) {
      fail("BROWSE_BINDING_ABSENT_FROM_MANIFEST", bundleId)
    }

    assertBrowseManifestEntryBinding(bundle, manifestEntry)

    if (bindingById.has(bundleId)) {
      fail("BROWSE_DUPLICATE_BINDING", bundleId)
    }

    validateServiceBrowseBundleSemantics({
      taxonomy: candidate.taxonomy,
      availability: candidate.availability,
    })

    bindingById.set(
      bundleId,
      Object.freeze({
        bundle,
        manifestEntry,
      })
    )
  }

  for (const selectedId of requiredBindingIds) {
    if (!bindingById.has(selectedId)) {
      fail("BROWSE_SELECTED_BINDING_MISSING", selectedId)
    }
  }

  return Object.freeze({
    manifest: frozenManifest,
    resolve(bundleId: string): ServiceBrowseBundleBinding {
      const binding = bindingById.get(bundleId)
      if (!binding) {
        fail("BROWSE_UNKNOWN_BINDING", bundleId)
      }
      return binding
    },
    listManifestEntries(): readonly ServiceReleaseBundleManifestEntry[] {
      return frozenManifest.bundles
    },
    getVerifiedManifestEntry(bundleId: string): ServiceReleaseBundleManifestEntry {
      const binding = bindingById.get(bundleId)
      if (binding) {
        return binding.manifestEntry
      }
      const manifestEntry = manifestById.get(bundleId)
      if (!manifestEntry) {
        fail("BROWSE_UNKNOWN_MANIFEST_ENTRY", bundleId)
      }
      return manifestEntry
    },
  })
}

export function resolveRequiredBrowseBundleBindingIds(
  manifest: ServiceReleaseBundleManifest
): readonly string[] {
  const reviewId = resolveCurrentReviewBundleId(manifest)
  const publishedId = resolveCurrentPublishedBundleId(manifest)
  return publishedId ? [reviewId, publishedId] : [reviewId]
}
