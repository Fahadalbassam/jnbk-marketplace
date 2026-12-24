import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import availabilityJson from "@/data/taxonomy/services/releases/service-launch-availability-vnext-candidate-2026-08-10.json"
import legacyAvailabilityJson from "@/data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-3.json"
import mobileJson from "@/data/taxonomy/mobile/service-taxonomy-vnext-mobile-development-candidate-2026-08-10.json"
import b2bManifestJson from "@/data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json"
import migrationJson from "@/data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json"
import vocabularyJson from "@/data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"
import expansionJson from "@/data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json"
import facetsJson from "@/data/taxonomy/services/curation/service-public-facets-vnext-candidate-2026-08-10.json"
import vnx1CManifestJson from "@/data/taxonomy/services/curation/service-vnx1-c-gig-brief-authority-manifest-2026-08-10.json"
import manifestJson from "@/data/taxonomy/services/curation/service-vnx1-d-availability-facets-mobile-bundle-authority-manifest-2026-08-10.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import availabilityManifestJson from "@/data/taxonomy/services/service-launch-availability.release-manifest.json"
import briefManifestJson from "@/data/taxonomy/services/service-brief-schema.release-manifest.json"
import gigManifestJson from "@/data/taxonomy/services/service-gig-schema.release-manifest.json"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import briefJson from "@/data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json"
import gigJson from "@/data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json"
import reviewBundleJson from "@/data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
import bundleJson from "@/data/taxonomy/services/releases/service-release-bundle-vnext-review-candidate-2026-08-10.json"
import structureJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json"
import taxonomyJson from "@/data/taxonomy/services/releases/service-taxonomy-vnext-composition-candidate-2026-08-10.json"
import type {
  ServiceVnx1DAvailabilityCandidate,
  ServiceVnx1DFacetAuthority,
} from "@/lib/taxonomy/data/service-vnx1-d-types"

export const PATHS = {
  structure:
    "data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json",
  vocabulary:
    "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json",
  migration:
    "data/taxonomy/services/curation/service-vocabulary-source-migration-vnext-semantic-candidate-2026-08-09-2.json",
  b2bManifest:
    "data/taxonomy/services/curation/service-vocabulary-b2b-composition-authority-manifest-2026-08-09-2.json",
  expansion:
    "data/taxonomy/services/curation/service-gig-brief-vnext-leaf-expansion-candidate-2026-08-10.json",
  gig: "data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json",
  brief:
    "data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json",
  vnx1CManifest:
    "data/taxonomy/services/curation/service-vnx1-c-gig-brief-authority-manifest-2026-08-10.json",
  legacyAvailability:
    "data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-3.json",
  taxonomy:
    "data/taxonomy/services/releases/service-taxonomy-vnext-composition-candidate-2026-08-10.json",
  availability:
    "data/taxonomy/services/releases/service-launch-availability-vnext-candidate-2026-08-10.json",
  facets:
    "data/taxonomy/services/curation/service-public-facets-vnext-candidate-2026-08-10.json",
  mobile:
    "data/taxonomy/mobile/service-taxonomy-vnext-mobile-development-candidate-2026-08-10.json",
  bundle:
    "data/taxonomy/services/releases/service-release-bundle-vnext-review-candidate-2026-08-10.json",
  manifest:
    "data/taxonomy/services/curation/service-vnx1-d-availability-facets-mobile-bundle-authority-manifest-2026-08-10.json",
  ownerPack:
    "docs/release-reviews/2026-08-10_service-vnext-vnx1-e-owner-review-pack.md",
  bundleManifest:
    "data/taxonomy/services/service-release-bundle.release-manifest.json",
  reviewBundle:
    "data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json",
  taxonomyManifest:
    "data/taxonomy/services/service-taxonomy.release-manifest.json",
  gigManifest:
    "data/taxonomy/services/service-gig-schema.release-manifest.json",
  briefManifest:
    "data/taxonomy/services/service-brief-schema.release-manifest.json",
  availabilityManifest:
    "data/taxonomy/services/service-launch-availability.release-manifest.json",
} as const

export const EXPECTED_HASHES = {
  structure: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  vocabulary:
    "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  migration: "da9090563fd48f34b1b6c3aac3b950974464bd14ed6a4c06ad082c20e518ede1",
  b2bManifest:
    "95db897be55802f892316233c4951e9e951126b0aa72f72debce24b980dfc0aa",
  expansion: "cb89dcce5b204424e51c6efc7671b2636c4f6c24a456dffaa9ab6c21f7522fda",
  gig: "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80",
  brief: "c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8",
  vnx1CManifest:
    "272b522cf7f722d3f8b2da8d672413e5d3153b1498ecc97e846b81fc270c4b7b",
  legacyAvailability:
    "d4a7d73b791d09e47b50435a282bd27c896e7d3fb76b9e05b65e02c08890d6cd",
  taxonomy: "c064a8f3aa96621be33d06bec774375dc49dd2178c981d9f6c8c158e89c3d42e",
  availability:
    "51fd2b4e40c8c5526db94438093e0d9f927c6fe6a600fbaf7b82446a780b4aee",
  facets: "1ef070ff26480b5a27715d2c3cec2bdd89fd5517a446b3bf2a02b1bcfcf45ad4",
  mobile: "3cb6018d7c0d6e9336d4776a3de53599daedd707cc8e69755a9e49bf5af9569f",
  bundle: "f34acb2fc311b1c559dff03e816d8f136ecc826f312f29e88ddc90c29fd1f147",
  manifest: "a3645810d81feb7e81885adb567fa0525307b478f3d6b63065599a3fc7a813ef",
  ownerPack: "a500db866283450c11b7539f7daf88ed725709bf21e87f63b023573de97c08ee",
  bundleManifest:
    "763136dd99f656a1092ca27357b7fb1e312ea4962a726e9795853585864bcfca",
  reviewBundle:
    "12eafacd6eee96d8032c5723c3aadd4624f2b9c052be93b983f8c6d7c49874ba",
  taxonomyManifest:
    "c8136ffe281ffc5b6e7c589cec3290921b6661b3a5e136f3747b595842c84d63",
  gigManifest:
    "434bf08e42c05138303728abf87b6f6fedcf2e00daa0b044c8bd38770e9ba21a",
  briefManifest:
    "262d66eaf9a3ff75d102c3cc00ca754018409c551ce1301feab9f4aca37ae8d2",
  availabilityManifest:
    "fa33a7af9402e6a77e047711220a17ba21a42b7c1602998fd21b6797381e31ce",
} as const

export const sha256 = (path: string): string =>
  createHash("sha256").update(readFileSync(path)).digest("hex")

export const actualHashes = Object.fromEntries(
  Object.entries(PATHS).map(([key, path]) => [key, sha256(path)])
) as Record<keyof typeof PATHS, string>

export const artifacts = {
  structure: structureJson,
  vocabulary: vocabularyJson,
  migration: migrationJson,
  b2bManifest: b2bManifestJson,
  expansion: expansionJson,
  gig: gigJson,
  brief: briefJson,
  vnx1CManifest: vnx1CManifestJson,
  legacyAvailability: legacyAvailabilityJson,
  taxonomy: taxonomyJson,
  availability: availabilityJson,
  facets: facetsJson,
  mobile: mobileJson,
  bundle: bundleJson,
  manifest: manifestJson,
  bundleManifest: bundleManifestJson,
  reviewBundle: reviewBundleJson,
  taxonomyManifest: taxonomyManifestJson,
  gigManifest: gigManifestJson,
  briefManifest: briefManifestJson,
  availabilityManifest: availabilityManifestJson,
} as const

export const leafKeys = structureJson.categories
  .filter((category) => category.nodeType === "leaf" && category.selectable)
  .map((category) => category.key)

export const taxonomySources = {
  structure: structureJson,
  vocabulary: vocabularyJson,
  migration: migrationJson,
  b2bManifest: b2bManifestJson,
  actualSha256: {
    structureCandidate: actualHashes.structure,
    b2bVocabularyCandidate: actualHashes.vocabulary,
    b2bMigrationCandidate: actualHashes.migration,
    b2bAuthorityManifest: actualHashes.b2bManifest,
  },
}

export const availabilitySources = {
  structure: structureJson,
  expansion: expansionJson,
  legacyAvailability: legacyAvailabilityJson,
  gig: gigJson,
  brief: briefJson,
  taxonomyComponent: taxonomyJson,
  vnx1CManifest: vnx1CManifestJson,
  actualSha256: {
    taxonomyComponent: actualHashes.taxonomy,
    expansion: actualHashes.expansion,
    legacyAvailability: actualHashes.legacyAvailability,
    gig: actualHashes.gig,
    brief: actualHashes.brief,
    vnx1CManifest: actualHashes.vnx1CManifest,
  },
}

export const facetSources = {
  leafKeys,
  structure: structureJson,
  taxonomyComponent: taxonomyJson,
  availability: availabilityJson,
  gig: gigJson,
  brief: briefJson,
  vocabulary: vocabularyJson,
  expansion: expansionJson,
  actualSha256: {
    structure: actualHashes.structure,
    taxonomyComponent: actualHashes.taxonomy,
    availability: actualHashes.availability,
    gig: actualHashes.gig,
    brief: actualHashes.brief,
    vocabulary: actualHashes.vocabulary,
    expansion: actualHashes.expansion,
  },
}

export const mobileSources = {
  structure: structureJson,
  taxonomyComponent: taxonomyJson,
  gig: gigJson,
  brief: briefJson,
  availability:
    availabilityJson as unknown as ServiceVnx1DAvailabilityCandidate,
  facets: facetsJson as unknown as ServiceVnx1DFacetAuthority,
  actualSha256: {
    taxonomyComponent: actualHashes.taxonomy,
    gig: actualHashes.gig,
    brief: actualHashes.brief,
    availability: actualHashes.availability,
    facets: actualHashes.facets,
  },
}

export const bundleSources = {
  taxonomyComponent: taxonomyJson,
  gig: gigJson,
  brief: briefJson,
  availability: availabilityJson,
  actualSha256: {
    taxonomyComponent: actualHashes.taxonomy,
    gig: actualHashes.gig,
    brief: actualHashes.brief,
    availability: actualHashes.availability,
  },
}

export const manifestSources = {
  inputs: {
    structure: structureJson,
    vocabulary: vocabularyJson,
    migration: migrationJson,
    b2bManifest: b2bManifestJson,
    expansion: expansionJson,
    gig: gigJson,
    brief: briefJson,
    vnx1CManifest: vnx1CManifestJson,
    legacyAvailability: legacyAvailabilityJson,
  },
  outputs: {
    taxonomy: taxonomyJson,
    availability: availabilityJson,
    facets: facetsJson,
    mobile: mobileJson,
    bundle: bundleJson,
  },
  pointers: {
    bundleManifest: bundleManifestJson,
    reviewBundle: reviewBundleJson,
    taxonomyManifest: taxonomyManifestJson,
    gigManifest: gigManifestJson,
    briefManifest: briefManifestJson,
    availabilityManifest: availabilityManifestJson,
  },
  actualInputSha256: actualHashes,
  actualOutputSha256: actualHashes,
  actualPointerSha256: actualHashes,
}

export type DeepMutable<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends readonly (infer U)[]
        ? DeepMutable<U>[]
        : T extends object
          ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
          : T

export const clone = <T>(value: T): DeepMutable<T> =>
  structuredClone(value) as DeepMutable<T>
