import "server-only"

import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import type { ServiceBriefReleaseArtifact } from "@/lib/taxonomy/data/service-brief-release-registry"
import type { ServiceGigReleaseArtifact } from "@/lib/taxonomy/data/service-gig-release-registry"
import type { ServiceLaunchAvailabilityData } from "@/lib/taxonomy/data/launch-availability-validation"
import type { ServiceLaunchAvailabilityArtifact } from "@/lib/taxonomy/data/service-launch-availability-registry"
import { validateServiceReleaseBundleSemantics } from "@/lib/taxonomy/data/service-release-bundle-semantic-validation"
import type {
  ServiceReleaseBundleData,
  ServiceReleaseBundleManifestEntry,
} from "@/lib/taxonomy/data/service-release-bundle-types"
import {
  validateBundleComponentCompatibility,
  validateServiceReleaseBundleData,
  type BundleSelectionRole,
} from "@/lib/taxonomy/data/service-release-bundle-validation"
import type { ServiceReleaseDomainManifestAuthority } from "@/lib/taxonomy/data/service-release-domain-manifest-authority"
import {
  toArtifactRef,
  type ServiceReleaseSnapshot,
} from "@/lib/taxonomy/data/service-release-snapshot-types"
import type { ServiceTaxonomyReleaseArtifact } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import type {
  ServiceBriefData,
  ServiceGigData,
  ServiceTaxonomyData,
} from "@/lib/taxonomy/data/service-release-types"
import { ServiceReleaseManifestError } from "@/lib/taxonomy/data/service-release-manifest-validation"
import type { TrustedRuntimeEnvironment } from "@/lib/taxonomy/runtime-access"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

export type ServiceReleaseComponentArtifacts = Readonly<{
  taxonomy: ServiceTaxonomyReleaseArtifact
  gig: ServiceGigReleaseArtifact
  brief: ServiceBriefReleaseArtifact
  availability: ServiceLaunchAvailabilityArtifact
}>

export type ServiceReleaseSet = Readonly<{
  bundle: ServiceReleaseBundleData
  taxonomy: ServiceTaxonomyData
  gig: ServiceGigData
  brief: ServiceBriefData
  availability: ServiceLaunchAvailabilityData
  snapshot: ServiceReleaseSnapshot
  releaseIds: Readonly<{
    bundle: string
    taxonomy: string
    gig: string
    brief: string
    availability: string
  }>
}>

function fail(message: string): never {
  throw new ServiceReleaseManifestError(message)
}

function findDomainManifestEntry(
  entries: ServiceReleaseDomainManifestAuthority["taxonomy"],
  ref: ServiceReleaseBundleData["components"]["taxonomy"]
) {
  return entries.find((entry) => entry.id === ref.id)
}

function assertBundleManifestEntryBinding(
  bundle: ServiceReleaseBundleData,
  bundleManifestEntry: ServiceReleaseBundleManifestEntry
): void {
  if (bundleManifestEntry.id !== bundle.release.id) {
    fail("Bundle manifest entry ID mismatch")
  }
  if (bundleManifestEntry.version !== bundle.release.version) {
    fail("Bundle manifest entry version mismatch")
  }
  if (bundleManifestEntry.status !== bundle.release.status) {
    fail("Bundle manifest entry status mismatch")
  }
  if (
    bundleManifestEntry.artifactPath !==
    `data/taxonomy/services/releases/${bundle.release.id}.json`
  ) {
    fail("Bundle manifest entry artifactPath mismatch")
  }
}

function assertComponentArtifactBinding(
  label: string,
  bundleRef: ServiceReleaseBundleData["components"][keyof ServiceReleaseBundleData["components"]],
  artifact: ServiceReleaseComponentArtifacts[keyof ServiceReleaseComponentArtifacts],
  domainManifestEntry:
    | {
        id: string
        version: string
        status: string
        artifactPath: string
        sha256: string
      }
    | undefined
): void {
  if (!domainManifestEntry) {
    fail(`Bundle ${label} component absent from domain manifest`)
  }
  if (artifact.manifest.id !== bundleRef.id) {
    fail(`Bundle ${label} component manifest ID mismatch`)
  }
  if (artifact.manifest.version !== bundleRef.version) {
    fail(`Bundle ${label} component manifest version mismatch`)
  }
  if (artifact.manifest.status !== bundleRef.status) {
    fail(`Bundle ${label} component manifest status mismatch`)
  }
  if (artifact.manifest.artifactPath !== bundleRef.artifactPath) {
    fail(`Bundle ${label} component manifest artifactPath mismatch`)
  }
  if (artifact.manifest.sha256 !== bundleRef.sha256) {
    fail(`Bundle ${label} component manifest hash mismatch`)
  }
  if (artifact.release.id !== bundleRef.id) {
    fail(`Bundle ${label} component release ID mismatch`)
  }
  if (artifact.release.version !== bundleRef.version) {
    fail(`Bundle ${label} component release version mismatch`)
  }
  if (artifact.release.status !== bundleRef.status) {
    fail(`Bundle ${label} component release status mismatch`)
  }
  if (artifact.data.release.id !== bundleRef.id) {
    fail(`Bundle ${label} component data release ID mismatch`)
  }
  if (artifact.data.release.version !== bundleRef.version) {
    fail(`Bundle ${label} component data version mismatch`)
  }
  if (artifact.data.release.status !== bundleRef.status) {
    fail(`Bundle ${label} component data status mismatch`)
  }
  if (
    domainManifestEntry.id !== bundleRef.id ||
    domainManifestEntry.version !== bundleRef.version ||
    domainManifestEntry.status !== bundleRef.status ||
    domainManifestEntry.artifactPath !== bundleRef.artifactPath ||
    domainManifestEntry.sha256 !== bundleRef.sha256
  ) {
    fail(`Bundle ${label} domain manifest entry mismatch`)
  }
}

function buildSnapshot(input: {
  bundleManifestEntry: ServiceReleaseBundleManifestEntry
  bundle: ServiceReleaseBundleData
  artifacts: ServiceReleaseComponentArtifacts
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
        id: input.artifacts.taxonomy.release.id,
        version: input.artifacts.taxonomy.release.version,
        status: input.artifacts.taxonomy.release.status,
        artifactSha256: input.artifacts.taxonomy.manifest.sha256,
      }),
      gigSchema: toArtifactRef({
        id: input.artifacts.gig.release.id,
        version: input.artifacts.gig.release.version,
        status: input.artifacts.gig.release.status,
        artifactSha256: input.artifacts.gig.manifest.sha256,
      }),
      briefSchema: toArtifactRef({
        id: input.artifacts.brief.release.id,
        version: input.artifacts.brief.release.version,
        status: input.artifacts.brief.release.status,
        artifactSha256: input.artifacts.brief.manifest.sha256,
      }),
      availability: toArtifactRef({
        id: input.artifacts.availability.release.id,
        version: input.artifacts.availability.release.version,
        status: input.artifacts.availability.release.status,
        artifactSha256: input.artifacts.availability.manifest.sha256,
      }),
    }),
  })
}

/**
 * Validates and returns a deep-frozen release set.
 *
 * Input contract: `bundle`, `artifacts.*.data`, and nested objects owned by those
 * inputs are deep-frozen in place via `deepFreeze`. Callers must not mutate
 * those objects after this call. `domainManifestAuthority`, manifest entries,
 * and artifact wrapper objects are read-only inputs and are not frozen in place.
 */
export function buildValidatedServiceReleaseSet(input: {
  bundle: ServiceReleaseBundleData
  bundleManifestEntry: ServiceReleaseBundleManifestEntry
  artifacts: ServiceReleaseComponentArtifacts
  role: BundleSelectionRole
  accessMode: TaxonomyAccessMode
  runtimeEnvironment: TrustedRuntimeEnvironment
  domainManifestAuthority: ServiceReleaseDomainManifestAuthority
}): ServiceReleaseSet {
  validateServiceReleaseBundleData({
    data: input.bundle,
    role: input.role,
  })

  assertBundleManifestEntryBinding(input.bundle, input.bundleManifestEntry)

  validateBundleComponentCompatibility({
    bundle: input.bundle,
    domainManifestEntries: input.domainManifestAuthority,
  })

  const { bundle, artifacts, domainManifestAuthority } = input

  assertComponentArtifactBinding(
    "taxonomy",
    bundle.components.taxonomy,
    artifacts.taxonomy,
    findDomainManifestEntry(domainManifestAuthority.taxonomy, bundle.components.taxonomy)
  )
  assertComponentArtifactBinding(
    "gigSchema",
    bundle.components.gigSchema,
    artifacts.gig,
    findDomainManifestEntry(domainManifestAuthority.gigSchema, bundle.components.gigSchema)
  )
  assertComponentArtifactBinding(
    "briefSchema",
    bundle.components.briefSchema,
    artifacts.brief,
    findDomainManifestEntry(domainManifestAuthority.briefSchema, bundle.components.briefSchema)
  )
  assertComponentArtifactBinding(
    "availability",
    bundle.components.availability,
    artifacts.availability,
    findDomainManifestEntry(
      domainManifestAuthority.availability,
      bundle.components.availability
    )
  )

  validateServiceReleaseBundleSemantics({
    taxonomy: artifacts.taxonomy.data,
    gig: artifacts.gig.data,
    brief: artifacts.brief.data,
    availability: artifacts.availability.data,
  })

  for (const artifact of [
    artifacts.taxonomy,
    artifacts.gig,
    artifacts.brief,
    artifacts.availability,
    { release: bundle.release },
  ]) {
    assertReleaseAvailable(artifact.release, input.accessMode, input.runtimeEnvironment)
  }

  const frozenBundle = deepFreeze(input.bundle)
  const frozenTaxonomy = deepFreeze(artifacts.taxonomy.data)
  const frozenGig = deepFreeze(artifacts.gig.data)
  const frozenBrief = deepFreeze(artifacts.brief.data)
  const frozenAvailability = deepFreeze(artifacts.availability.data)
  const snapshot = buildSnapshot({
    bundleManifestEntry: input.bundleManifestEntry,
    bundle: frozenBundle,
    artifacts,
  })

  return Object.freeze({
    bundle: frozenBundle,
    taxonomy: frozenTaxonomy,
    gig: frozenGig,
    brief: frozenBrief,
    availability: frozenAvailability,
    snapshot,
    releaseIds: Object.freeze({
      bundle: frozenBundle.release.id,
      taxonomy: artifacts.taxonomy.release.id,
      gig: artifacts.gig.release.id,
      brief: artifacts.brief.release.id,
      availability: artifacts.availability.release.id,
    }),
  })
}
