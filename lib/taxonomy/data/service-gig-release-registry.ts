import "server-only"

import candidate1Json from "@/data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-07-30.json"
import candidate2Json from "@/data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json"
import publishedGigJson from "@/data/taxonomy/services/releases/service-gig-schema-published-vnext-2026-08-17.json"
import manifestJson from "@/data/taxonomy/services/service-gig-schema.release-manifest.json"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import {
  buildReleaseRegistry,
  type ReleaseManifest,
  type ReleaseManifestEntry,
} from "@/lib/taxonomy/data/service-release-manifest-validation"
import type { ServiceGigData } from "@/lib/taxonomy/data/service-release-types"
import type { ResolvedReleaseRef } from "@/lib/taxonomy/types"

export type ServiceGigReleaseManifestEntry = ReleaseManifestEntry

export type ServiceGigReleaseArtifact = Readonly<{
  release: ResolvedReleaseRef
  manifest: ServiceGigReleaseManifestEntry
  data: ServiceGigData
}>

const manifest = manifestJson as unknown as ReleaseManifest
const candidate1Data = deepFreeze(candidate1Json as unknown as ServiceGigData)
const candidate2Data = deepFreeze(candidate2Json as unknown as ServiceGigData)
const publishedGigData = deepFreeze(publishedGigJson as unknown as ServiceGigData)

const registry = buildReleaseRegistry<ServiceGigData, ServiceGigReleaseArtifact>({
  manifest,
  expectedSchema: "service-gig-schema-release-manifest/v1",
  expectedDomain: "services",
  unknownMessage: "Unknown service gig schema release",
  artifacts: [
    { id: candidate1Data.release.id, data: candidate1Data },
    { id: candidate2Data.release.id, data: candidate2Data },
    { id: publishedGigData.release.id, data: publishedGigData },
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

export const currentServiceGigReviewReleaseId = registry.currentReviewReleaseId
/** @deprecated Use currentServiceGigReviewReleaseId — not a production current release. */
export const currentServiceGigReleaseId = registry.currentReviewReleaseId

export function resolveServiceGigRelease(
  releaseId: string
): ServiceGigReleaseArtifact {
  return registry.resolve(releaseId)
}

export function listServiceGigReleaseManifest(): readonly ServiceGigReleaseManifestEntry[] {
  return registry.manifestEntries
}
