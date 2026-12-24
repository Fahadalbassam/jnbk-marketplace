import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import type { ReleaseManifestEntry } from "@/lib/taxonomy/data/service-release-manifest-validation"

export type ServiceReleaseDomainManifestAuthority = Readonly<{
  taxonomy: readonly ReleaseManifestEntry[]
  gigSchema: readonly ReleaseManifestEntry[]
  briefSchema: readonly ReleaseManifestEntry[]
  availability: readonly ReleaseManifestEntry[]
}>

function freezeManifestEntries(
  entries: readonly ReleaseManifestEntry[]
): readonly ReleaseManifestEntry[] {
  return deepFreeze(entries.map((entry) => Object.freeze({ ...entry })))
}

/**
 * Builds immutable domain-manifest authority. Each manifest entry and domain
 * array is deep-frozen. Entry objects on the input `authority` are not mutated;
 * shallow copies are frozen instead. Top-level domain arrays on the input
 * object are also not replaced in place.
 */
export function freezeServiceReleaseDomainManifestAuthority(
  authority: ServiceReleaseDomainManifestAuthority
): ServiceReleaseDomainManifestAuthority {
  return Object.freeze({
    taxonomy: freezeManifestEntries(authority.taxonomy),
    gigSchema: freezeManifestEntries(authority.gigSchema),
    briefSchema: freezeManifestEntries(authority.briefSchema),
    availability: freezeManifestEntries(authority.availability),
  })
}
