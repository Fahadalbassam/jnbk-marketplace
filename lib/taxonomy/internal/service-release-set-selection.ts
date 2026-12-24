import "server-only"

import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import { resolveServiceBriefRelease } from "@/lib/taxonomy/data/service-brief-release-registry"
import { resolveServiceGigRelease } from "@/lib/taxonomy/data/service-gig-release-registry"
import { resolveServiceLaunchAvailabilityRelease } from "@/lib/taxonomy/data/service-launch-availability-registry"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import {
  resolveBundleSelectionRole,
  resolveCurrentPublishedBundleId,
} from "@/lib/taxonomy/data/service-release-bundle-validation"
import { buildProductionServiceReleaseDomainManifestAuthority } from "@/lib/taxonomy/internal/service-release-domain-manifest-authority"
import {
  buildValidatedServiceReleaseSet,
  type ServiceReleaseSet,
} from "@/lib/taxonomy/data/service-release-set-build"
import { resolveServiceTaxonomyRelease } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import type { ServiceReleaseBundleManifest } from "@/lib/taxonomy/data/service-release-bundle-types"
import {
  assertAccessModePermitted,
  resolveTrustedRuntimeEnvironment,
} from "@/lib/taxonomy/runtime-access"
import type { TrustedRuntimeEnvironment } from "@/lib/taxonomy/runtime-access"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

export type { ServiceReleaseSet } from "@/lib/taxonomy/data/service-release-set-build"

const bundleManifest = bundleManifestJson as unknown as ServiceReleaseBundleManifest
const domainManifestAuthority = buildProductionServiceReleaseDomainManifestAuthority()

function resolvePublishedBundleId(): string {
  const publishedId = resolveCurrentPublishedBundleId(bundleManifest)
  if (!publishedId) {
    throw new TaxonomyReleaseUnavailableError(
      "service-release-bundle",
      "unpublished",
      "published-only"
    )
  }
  return publishedId
}

function resolveReleaseSetForBundle(
  bundleId: string,
  accessMode: TaxonomyAccessMode,
  runtimeEnvironment: TrustedRuntimeEnvironment
): ServiceReleaseSet {
  const bundleArtifact = resolveServiceReleaseBundle(bundleId)
  const role = resolveBundleSelectionRole({
    bundleId,
    bundleStatus: bundleArtifact.data.release.status,
    currentReviewBundleId: bundleManifest.currentReviewBundleId,
    currentPublishedBundleId: bundleManifest.currentPublishedBundleId,
  })

  return buildValidatedServiceReleaseSet({
    bundle: bundleArtifact.data,
    bundleManifestEntry: bundleArtifact.manifest,
    artifacts: {
      taxonomy: resolveServiceTaxonomyRelease(
        bundleArtifact.data.components.taxonomy.id
      ),
      gig: resolveServiceGigRelease(bundleArtifact.data.components.gigSchema.id),
      brief: resolveServiceBriefRelease(
        bundleArtifact.data.components.briefSchema.id
      ),
      availability: resolveServiceLaunchAvailabilityRelease(
        bundleArtifact.data.components.availability.id
      ),
    },
    role,
    accessMode,
    runtimeEnvironment,
    domainManifestAuthority,
  })
}

export function resolveServiceReleaseSetWithTrustedRuntime(
  accessMode: TaxonomyAccessMode,
  runtimeEnvironment: TrustedRuntimeEnvironment
): ServiceReleaseSet {
  assertAccessModePermitted(accessMode, runtimeEnvironment)

  if (accessMode === "candidate-review") {
    return resolveReleaseSetForBundle(
      currentServiceReleaseReviewBundleId,
      accessMode,
      runtimeEnvironment
    )
  }

  if (accessMode === "published-only") {
    return resolveReleaseSetForBundle(
      resolvePublishedBundleId(),
      accessMode,
      runtimeEnvironment
    )
  }

  throw new TaxonomyReleaseUnavailableError("services", "unknown", accessMode)
}

export function resolveServiceReleaseSet(
  accessMode: TaxonomyAccessMode
): ServiceReleaseSet {
  return resolveServiceReleaseSetWithTrustedRuntime(
    accessMode,
    resolveTrustedRuntimeEnvironment()
  )
}

export function listManifestReviewBundleId(): string {
  return currentServiceReleaseReviewBundleId
}

export function listManifestPublishedBundleId(): string | undefined {
  return resolveCurrentPublishedBundleId(bundleManifest)
}
