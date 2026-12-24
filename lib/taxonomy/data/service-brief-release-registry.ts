import "server-only"

import candidate1Json from "@/data/taxonomy/services/releases/service-brief-schema-legacy-candidate-2026-07-30.json"
import candidate2Json from "@/data/taxonomy/services/releases/service-brief-schema-arabic-review-candidate-2026-08-05.json"
import candidate3Json from "@/data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json"
import publishedBriefJson from "@/data/taxonomy/services/releases/service-brief-schema-published-vnext-2026-08-17.json"
import manifestJson from "@/data/taxonomy/services/service-brief-schema.release-manifest.json"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import {
  buildReleaseRegistry,
  type ReleaseManifest,
  type ReleaseManifestEntry,
} from "@/lib/taxonomy/data/service-release-manifest-validation"
import type { ServiceBriefData } from "@/lib/taxonomy/data/service-release-types"
import type { ResolvedReleaseRef } from "@/lib/taxonomy/types"

export type ServiceBriefReleaseManifestEntry = ReleaseManifestEntry

export type ServiceBriefReleaseArtifact = Readonly<{
  release: ResolvedReleaseRef
  manifest: ServiceBriefReleaseManifestEntry
  data: ServiceBriefData
}>

const manifest = manifestJson as unknown as ReleaseManifest
const candidate1Data = deepFreeze(candidate1Json as unknown as ServiceBriefData)
const candidate2Data = deepFreeze(candidate2Json as unknown as ServiceBriefData)
const candidate3Data = deepFreeze(candidate3Json as unknown as ServiceBriefData)
const publishedBriefData = deepFreeze(publishedBriefJson as unknown as ServiceBriefData)

const registry = buildReleaseRegistry<ServiceBriefData, ServiceBriefReleaseArtifact>({
  manifest,
  expectedSchema: "service-brief-schema-release-manifest/v1",
  expectedDomain: "services",
  unknownMessage: "Unknown service brief schema release",
  artifacts: [
    { id: candidate1Data.release.id, data: candidate1Data },
    { id: candidate2Data.release.id, data: candidate2Data },
    { id: candidate3Data.release.id, data: candidate3Data },
    { id: publishedBriefData.release.id, data: publishedBriefData },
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

export const currentServiceBriefReviewReleaseId = registry.currentReviewReleaseId

export function resolveServiceBriefRelease(
  releaseId: string
): ServiceBriefReleaseArtifact {
  return registry.resolve(releaseId)
}

export function listServiceBriefReleaseManifest(): readonly ServiceBriefReleaseManifestEntry[] {
  return registry.manifestEntries
}
