import "server-only"

import legacyCandidateJson from "@/data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json"
import publishedTaxonomyJson from "@/data/taxonomy/services/releases/service-taxonomy-published-vnext-2026-08-17.json"
import manifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import {
  buildReleaseRegistry,
  type ReleaseManifest,
  type ReleaseManifestEntry,
} from "@/lib/taxonomy/data/service-release-manifest-validation"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import type { ResolvedReleaseRef } from "@/lib/taxonomy/types"

export type ServiceTaxonomyReleaseManifestEntry = ReleaseManifestEntry

export type ServiceTaxonomyReleaseArtifact = Readonly<{
  release: ResolvedReleaseRef
  manifest: ServiceTaxonomyReleaseManifestEntry
  data: ServiceTaxonomyData
}>

const manifest = manifestJson as unknown as ReleaseManifest
const frozenLegacyData = deepFreeze(
  legacyCandidateJson as unknown as ServiceTaxonomyData
)
const frozenPublishedData = deepFreeze(
  publishedTaxonomyJson as unknown as ServiceTaxonomyData
)

const registry = buildReleaseRegistry<ServiceTaxonomyData, ServiceTaxonomyReleaseArtifact>({
  manifest,
  expectedSchema: "service-taxonomy-release-manifest/v1",
  expectedDomain: "services",
  unknownMessage: "Unknown service taxonomy release",
  requireAllManifestArtifacts: false,
  artifacts: [
    {
      id: frozenLegacyData.release.id,
      data: frozenLegacyData,
    },
    {
      id: frozenPublishedData.release.id,
      data: frozenPublishedData,
    },
  ],
  toArtifact(entry, data) {
    return Object.freeze({
      release: Object.freeze({
        id: data.release.id,
        version: data.release.version,
        status: data.release.status,
      }),
      manifest: Object.freeze({ ...entry }),
      data,
    })
  },
})

export const currentServiceTaxonomyReviewReleaseId =
  registry.currentReviewReleaseId

export function resolveServiceTaxonomyRelease(
  releaseId: string
): ServiceTaxonomyReleaseArtifact {
  return registry.resolve(releaseId)
}

export function listServiceTaxonomyReleaseManifest(): readonly ServiceTaxonomyReleaseManifestEntry[] {
  return registry.manifestEntries
}
