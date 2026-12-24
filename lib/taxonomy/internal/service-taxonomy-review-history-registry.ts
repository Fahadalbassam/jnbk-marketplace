import "server-only"

import legacyCandidateJson from "@/data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json"
import vnextStructureCandidate1Json from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06.json"
import vnextStructureCandidate2Json from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import manifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import { deepFreeze } from "@/lib/taxonomy/data/deep-freeze"
import {
  buildReleaseRegistry,
  type ReleaseManifest,
  type ReleaseManifestEntry,
} from "@/lib/taxonomy/data/service-release-manifest-validation"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import { validateServiceTaxonomyCandidateMigration } from "@/lib/taxonomy/data/service-taxonomy-migration-validation"
import type { ServiceTaxonomyReleaseArtifact } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  assertAccessModePermitted,
  resolveTrustedRuntimeEnvironment,
  type TrustedRuntimeEnvironment,
} from "@/lib/taxonomy/runtime-access"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

const manifest = manifestJson as unknown as ReleaseManifest

const CANDIDATE1_RELEASE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06"

function freezeCandidateData(data: ServiceTaxonomyData): ServiceTaxonomyData {
  if (data.release.id !== CANDIDATE1_RELEASE_ID) {
    validateServiceTaxonomyCandidateMigration(data)
  }
  return deepFreeze(data)
}

const frozenLegacyData = deepFreeze(
  legacyCandidateJson as unknown as ServiceTaxonomyData
)
const frozenVnextCandidate1Data = freezeCandidateData(
  vnextStructureCandidate1Json as unknown as ServiceTaxonomyData
)
const frozenVnextCandidate2Data = freezeCandidateData(
  vnextStructureCandidate2Json as unknown as ServiceTaxonomyData
)

const reviewHistoryRegistry = buildReleaseRegistry<
  ServiceTaxonomyData,
  ServiceTaxonomyReleaseArtifact
>({
  manifest,
  expectedSchema: "service-taxonomy-release-manifest/v1",
  expectedDomain: "services",
  unknownMessage: "Unknown service taxonomy review/history release",
  requireAllManifestArtifacts: false,
  skipPublishedPointerValidation: true,
  artifacts: [
    { id: frozenLegacyData.release.id, data: frozenLegacyData },
    { id: frozenVnextCandidate1Data.release.id, data: frozenVnextCandidate1Data },
    { id: frozenVnextCandidate2Data.release.id, data: frozenVnextCandidate2Data },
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

export function resolveServiceTaxonomyReviewHistoryRelease(
  releaseId: string,
  accessMode: TaxonomyAccessMode = "candidate-review",
  runtimeEnvironment: TrustedRuntimeEnvironment = resolveTrustedRuntimeEnvironment()
): ServiceTaxonomyReleaseArtifact {
  assertAccessModePermitted(accessMode, runtimeEnvironment)
  const artifact = reviewHistoryRegistry.resolve(releaseId)
  assertReleaseAvailable(artifact.release, accessMode, runtimeEnvironment)
  return artifact
}

export function listServiceTaxonomyReviewHistoryManifest(): readonly ReleaseManifestEntry[] {
  return reviewHistoryRegistry.manifestEntries
}
