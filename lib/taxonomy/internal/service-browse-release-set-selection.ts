import "server-only"

import { TaxonomyReleaseUnavailableError, assertReleaseAvailable } from "@/lib/taxonomy/access"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import { resolveServiceLaunchAvailabilityRelease } from "@/lib/taxonomy/data/service-launch-availability-registry"
import {
  getServiceBrowseBundleManifest,
  resolveServiceBrowseBundleBinding,
} from "@/lib/taxonomy/data/service-browse-bundle-bindings"
import { validateServiceBrowseBundleSemantics } from "@/lib/taxonomy/data/service-browse-semantic-validation"
import type { ServiceLaunchAvailabilityData } from "@/lib/taxonomy/data/launch-availability-validation"
import { buildProductionServiceReleaseDomainManifestAuthority } from "@/lib/taxonomy/internal/service-release-domain-manifest-authority"
import {
  resolveCurrentPublishedBundleId,
  resolveCurrentReviewBundleId,
  validateBundleComponentCompatibility,
  validateServiceReleaseBundleData,
  type BundleSelectionRole,
} from "@/lib/taxonomy/data/service-release-bundle-validation"
import type {
  ServiceReleaseBundleData,
  ServiceReleaseBundleManifestEntry,
} from "@/lib/taxonomy/data/service-release-bundle-types"
import {
  toArtifactRef,
  type ServiceReleaseSnapshot,
} from "@/lib/taxonomy/data/service-release-snapshot-types"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import { resolveServiceTaxonomyRelease } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  assertAccessModePermitted,
  resolveTrustedRuntimeEnvironment,
} from "@/lib/taxonomy/runtime-access"
import type { TrustedRuntimeEnvironment } from "@/lib/taxonomy/runtime-access"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

export type ServiceBrowseReleaseSet = Readonly<{
  bundle: ServiceReleaseBundleData
  taxonomy: ServiceTaxonomyData
  availability: ServiceLaunchAvailabilityData
  snapshot: ServiceReleaseSnapshot
  releaseIds: Readonly<{
    bundle: string
    taxonomy: string
    availability: string
  }>
}>

const domainManifestAuthority = buildProductionServiceReleaseDomainManifestAuthority()

function resolveBundleId(accessMode: TaxonomyAccessMode): string {
  const manifest = getServiceBrowseBundleManifest()
  if (accessMode === "candidate-review") {
    return resolveCurrentReviewBundleId(manifest)
  }
  const publishedId = resolveCurrentPublishedBundleId(manifest)
  if (!publishedId) {
    throw new TaxonomyReleaseUnavailableError(
      "service-release-bundle",
      "unpublished",
      "published-only"
    )
  }
  return publishedId
}

function resolveBundleRole(
  bundleId: string,
  bundleStatus: string
): BundleSelectionRole {
  const manifest = getServiceBrowseBundleManifest()
  return bundleId === resolveCurrentPublishedBundleId(manifest)
    ? "published"
    : bundleId === resolveCurrentReviewBundleId(manifest)
      ? "review"
      : bundleStatus === "published"
        ? "published"
        : "historical"
}

function buildBrowseSnapshot(input: {
  bundleManifestEntry: ServiceReleaseBundleManifestEntry
  bundle: ServiceReleaseBundleData
  taxonomySha256: string
  availabilitySha256: string
}): ServiceReleaseSnapshot {
  return Object.freeze({
    bundleRef: toArtifactRef({
      id: input.bundle.release.id,
      version: input.bundle.release.version,
      status: input.bundle.release.status,
      artifactSha256: input.bundleManifestEntry.sha256,
    }),
    componentRefs: Object.freeze({
      taxonomy: toArtifactRef({
        id: input.bundle.components.taxonomy.id,
        version: input.bundle.components.taxonomy.version,
        status: input.bundle.components.taxonomy.status,
        artifactSha256: input.taxonomySha256,
      }),
      gigSchema: toArtifactRef({
        id: input.bundle.components.gigSchema.id,
        version: input.bundle.components.gigSchema.version,
        status: input.bundle.components.gigSchema.status,
        artifactSha256: input.bundle.components.gigSchema.sha256,
      }),
      briefSchema: toArtifactRef({
        id: input.bundle.components.briefSchema.id,
        version: input.bundle.components.briefSchema.version,
        status: input.bundle.components.briefSchema.status,
        artifactSha256: input.bundle.components.briefSchema.sha256,
      }),
      availability: toArtifactRef({
        id: input.bundle.components.availability.id,
        version: input.bundle.components.availability.version,
        status: input.bundle.components.availability.status,
        artifactSha256: input.availabilitySha256,
      }),
    }),
  })
}

function resolveBrowseComponents(
  binding: ReturnType<typeof resolveServiceBrowseBundleBinding>,
  accessMode: TaxonomyAccessMode,
  runtimeEnvironment: TrustedRuntimeEnvironment
): ServiceBrowseReleaseSet {
  const { bundle, manifestEntry } = binding
  const role = resolveBundleRole(bundle.release.id, bundle.release.status)

  validateServiceReleaseBundleData({ data: bundle, role })
  validateBundleComponentCompatibility({
    bundle,
    domainManifestEntries: domainManifestAuthority,
  })

  const taxonomyArtifact = resolveServiceTaxonomyRelease(
    bundle.components.taxonomy.id
  )
  const availabilityArtifact = resolveServiceLaunchAvailabilityRelease(
    bundle.components.availability.id
  )

  if (taxonomyArtifact.manifest.sha256 !== bundle.components.taxonomy.sha256) {
    throw new Error("Browse bundle taxonomy component hash mismatch")
  }
  if (
    availabilityArtifact.manifest.sha256 !== bundle.components.availability.sha256
  ) {
    throw new Error("Browse bundle availability component hash mismatch")
  }

  validateServiceBrowseBundleSemantics({
    taxonomy: taxonomyArtifact.data,
    availability: availabilityArtifact.data,
  })

  assertReleaseAvailable(bundle.release, accessMode, runtimeEnvironment)
  assertReleaseAvailable(taxonomyArtifact.release, accessMode, runtimeEnvironment)
  assertReleaseAvailable(
    availabilityArtifact.release,
    accessMode,
    runtimeEnvironment
  )

  const frozenBundle = deepFreeze(bundle)
  const frozenTaxonomy = deepFreeze(taxonomyArtifact.data)
  const frozenAvailability = deepFreeze(availabilityArtifact.data)

  const snapshot = buildBrowseSnapshot({
    bundleManifestEntry: manifestEntry,
    bundle: frozenBundle,
    taxonomySha256: taxonomyArtifact.manifest.sha256,
    availabilitySha256: availabilityArtifact.manifest.sha256,
  })

  return Object.freeze({
    bundle: frozenBundle,
    taxonomy: frozenTaxonomy,
    availability: frozenAvailability,
    snapshot,
    releaseIds: Object.freeze({
      bundle: frozenBundle.release.id,
      taxonomy: taxonomyArtifact.release.id,
      availability: availabilityArtifact.release.id,
    }),
  })
}

export function resolveServiceBrowseReleaseSetWithTrustedRuntime(
  accessMode: TaxonomyAccessMode,
  runtimeEnvironment: TrustedRuntimeEnvironment
): ServiceBrowseReleaseSet {
  assertAccessModePermitted(accessMode, runtimeEnvironment)
  const bundleId = resolveBundleId(accessMode)
  const binding = resolveServiceBrowseBundleBinding(bundleId)
  return resolveBrowseComponents(binding, accessMode, runtimeEnvironment)
}

export function resolveServiceBrowseReleaseSet(
  accessMode: TaxonomyAccessMode
): ServiceBrowseReleaseSet {
  return resolveServiceBrowseReleaseSetWithTrustedRuntime(
    accessMode,
    resolveTrustedRuntimeEnvironment()
  )
}
