import { createHash } from "node:crypto"

import { resolveServiceReleaseSetWithTrustedRuntime } from "@/lib/taxonomy/internal/service-release-set-selection"
import type { ServiceReleaseBundleManifest } from "@/lib/taxonomy/data/service-release-bundle-types"
import type {
  ServiceBriefData,
  ServiceGigData,
  ServiceTaxonomyData,
} from "@/lib/taxonomy/data/service-release-types"
import type { ServiceLaunchAvailabilityData } from "@/lib/taxonomy/data/launch-availability-validation"
import type { ServiceReleaseComponentArtifacts } from "@/lib/taxonomy/data/service-release-set-build"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"
import {
  freezeServiceReleaseDomainManifestAuthority,
  type ServiceReleaseDomainManifestAuthority,
} from "@/lib/taxonomy/data/service-release-domain-manifest-authority"

type Writable<T> =
  T extends ReadonlyArray<infer Item>
    ? Writable<Item>[]
    : T extends object
      ? { -readonly [Key in keyof T]: Writable<T[Key]> }
      : T

const SYNTHETIC_PUBLISHED_BUNDLE_ID =
  "service-release-bundle-synthetic-published-test"
const SYNTHETIC_PUBLISHED_TAXONOMY_ID =
  "service-taxonomy-synthetic-published-test"
const SYNTHETIC_PUBLISHED_GIG_ID = "service-gig-schema-synthetic-published-test"
const SYNTHETIC_PUBLISHED_BRIEF_ID =
  "service-brief-schema-synthetic-published-test"
const SYNTHETIC_PUBLISHED_AVAILABILITY_ID =
  "service-launch-availability-synthetic-published-test"

function sha256Json(value: unknown): string {
  return createHash("sha256")
    .update(`${JSON.stringify(value, null, 2)}\n`)
    .digest("hex")
}

export function buildSyntheticPublishedDomainManifestAuthority(
  artifacts: ServiceReleaseComponentArtifacts
): ServiceReleaseDomainManifestAuthority {
  return freezeServiceReleaseDomainManifestAuthority({
    taxonomy: [artifacts.taxonomy.manifest],
    gigSchema: [artifacts.gig.manifest],
    briefSchema: [artifacts.brief.manifest],
    availability: [artifacts.availability.manifest],
  })
}

function cloneMutable<T>(value: T): Writable<T> {
  return JSON.parse(JSON.stringify(value)) as Writable<T>
}

function clonePublished<T extends { release: Record<string, unknown> }>(
  value: T,
  releasePatch: Record<string, unknown>
): Writable<T> {
  const cloned = cloneMutable(value)
  cloned.release = {
    ...cloned.release,
    ...releasePatch,
    status: "published",
  }
  return cloned
}

export function buildSyntheticPublishedReleaseContext() {
  const candidateSet = resolveServiceReleaseSetWithTrustedRuntime(
    "candidate-review",
    "test"
  )

  const publishedTaxonomy = clonePublished<ServiceTaxonomyData>(
    candidateSet.taxonomy,
    {
      id: SYNTHETIC_PUBLISHED_TAXONOMY_ID,
      version: "1.0.0-published-test",
    }
  )
  const graphicsRoot = publishedTaxonomy.categories.find(
    (category) => category.key === "graphics-design"
  )
  if (graphicsRoot) {
    graphicsRoot.labels = {
      ...graphicsRoot.labels,
      en: "Published Graphics & Design",
    }
  }
  const logoLeaf = publishedTaxonomy.categories.find(
    (category) => category.key === "graphics-design.logo-design"
  )
  if (logoLeaf) {
    logoLeaf.labels = {
      ...logoLeaf.labels,
      en: "Published Logo Design",
    }
  }
  const publishedSkill = publishedTaxonomy.skills.find(
    (skill) => skill.slug === "logo-design"
  )
  if (publishedSkill) {
    publishedSkill.labels = {
      ...publishedSkill.labels,
      en: "Published Logo Design Skill",
    }
  }

  const publishedGig = clonePublished<ServiceGigData>(candidateSet.gig, {
    id: SYNTHETIC_PUBLISHED_GIG_ID,
    version: "1.0.0-published-test",
  })
  publishedGig.metadataFields.industry = {
    ...publishedGig.metadataFields.industry,
    labels: { en: "Published Industry", ar: "قطاع منشور" },
    localizedOptions: [
      {
        value: "technology",
        labels: { en: "Published Technology", ar: "تقنية منشورة" },
      },
    ],
  }
  const logoSpec = publishedGig.categorySpecs["graphics-design.logo-design"]
  if (logoSpec?.serviceType?.groupKey) {
    const groupKey = logoSpec.serviceType.groupKey
    const allowedValue = (logoSpec.serviceType.allowedValues as string[] | undefined)?.[0]
    publishedGig.serviceTypeGroups = publishedGig.serviceTypeGroups.map((group) => {
      if (group.key !== groupKey) {
        return group
      }
      const values = group.values as Array<{
        key: string
        labels: { en: string; ar: string }
      }>
      return {
        ...group,
        labels: { en: "Published Service Scope", ar: "نطاق منشور" },
        values: values.map((value) =>
          value.key === allowedValue
            ? {
                ...value,
                labels: {
                  en: "Published Logo Package",
                  ar: "باقة شعار منشورة",
                },
              }
            : value
        ),
      }
    })
  }
  const featureKey = logoSpec?.featureRows[0]
  if (featureKey && publishedGig.featureRows[featureKey]) {
    publishedGig.featureRows[featureKey] = {
      ...publishedGig.featureRows[featureKey],
      labels: { en: "Published Feature Row", ar: "ميزة منشورة" },
    }
  }
  const extraKey = logoSpec?.allowedExtras[0]
  if (extraKey && publishedGig.extras[extraKey]) {
    publishedGig.extras[extraKey] = {
      ...publishedGig.extras[extraKey],
      labels: { en: "Published Extra", ar: "إضافة منشورة" },
    }
  }

  const publishedBrief = clonePublished<ServiceBriefData>(candidateSet.brief, {
    id: SYNTHETIC_PUBLISHED_BRIEF_ID,
    version: "1.0.0-published-test",
  })
  const briefFields = publishedBrief.categoryBriefSpecs["graphics-design.logo-design"]
  if (briefFields?.[0]) {
    const labels = (briefFields[0].labels ?? {}) as { en?: string; ar?: string }
    briefFields[0] = {
      ...briefFields[0],
      labels: {
        ...labels,
        en: "Published Brief Field",
      },
    }
  }

  const publishedAvailability = clonePublished<ServiceLaunchAvailabilityData>(
    candidateSet.availability,
    {
      id: SYNTHETIC_PUBLISHED_AVAILABILITY_ID,
      version: "1.0.0-published-test",
    }
  )
  const accountingEntry = publishedAvailability.entries.find(
    (entry) => entry.categoryKey === "business.accounting-bookkeeping"
  )
  if (accountingEntry) {
    accountingEntry.proposedState = "ENABLED"
    accountingEntry.selectableUnderState = true
    accountingEntry.reason = "Synthetic published availability override"
  }

  const publishedBundle = {
    release: {
      id: SYNTHETIC_PUBLISHED_BUNDLE_ID,
      version: "1.0.0-published-test",
      status: "published",
      domain: "services",
    },
    components: {
      taxonomy: {
        id: publishedTaxonomy.release.id,
        version: publishedTaxonomy.release.version,
        status: "published",
        artifactPath: `data/taxonomy/services/releases/${publishedTaxonomy.release.id}.json`,
        sha256: sha256Json(publishedTaxonomy),
      },
      gigSchema: {
        id: publishedGig.release.id,
        version: publishedGig.release.version,
        status: "published",
        artifactPath: `data/taxonomy/services/releases/${publishedGig.release.id}.json`,
        sha256: sha256Json(publishedGig),
      },
      briefSchema: {
        id: publishedBrief.release.id,
        version: publishedBrief.release.version,
        status: "published",
        artifactPath: `data/taxonomy/services/releases/${publishedBrief.release.id}.json`,
        sha256: sha256Json(publishedBrief),
      },
      availability: {
        id: publishedAvailability.release.id,
        version: publishedAvailability.release.version,
        status: "published",
        artifactPath: `data/taxonomy/services/releases/${publishedAvailability.release.id}.json`,
        sha256: sha256Json(publishedAvailability),
      },
    },
  }

  const publishedBundleManifestEntry = {
    id: publishedBundle.release.id,
    version: publishedBundle.release.version,
    status: "published",
    artifactPath: `data/taxonomy/services/releases/${publishedBundle.release.id}.json`,
    sha256: sha256Json(publishedBundle),
  }

  const artifacts: ServiceReleaseComponentArtifacts = {
    taxonomy: {
      release: {
        id: publishedTaxonomy.release.id,
        version: publishedTaxonomy.release.version,
        status: "published",
      },
      manifest: publishedBundle.components.taxonomy,
      data: publishedTaxonomy as ServiceTaxonomyData,
    },
    gig: {
      release: {
        id: publishedGig.release.id,
        version: publishedGig.release.version,
        status: "published",
      },
      manifest: publishedBundle.components.gigSchema,
      data: publishedGig as ServiceGigData,
    },
    brief: {
      release: {
        id: publishedBrief.release.id,
        version: publishedBrief.release.version,
        status: "published",
      },
      manifest: publishedBundle.components.briefSchema,
      data: publishedBrief as ServiceBriefData,
    },
    availability: {
      release: {
        id: publishedAvailability.release.id,
        version: publishedAvailability.release.version,
        status: "published",
      },
      manifest: publishedBundle.components.availability,
      data: publishedAvailability as ServiceLaunchAvailabilityData,
    },
  }

  return {
    candidateSet,
    publishedBundle,
    publishedBundleManifestEntry,
    artifacts,
    publishedTaxonomy: publishedTaxonomy as ServiceTaxonomyData,
    publishedGig: publishedGig as ServiceGigData,
    publishedBrief: publishedBrief as ServiceBriefData,
    publishedAvailability: publishedAvailability as ServiceLaunchAvailabilityData,
  }
}

export function resolveBundleIdFromManifest(
  manifest: ServiceReleaseBundleManifest,
  accessMode: TaxonomyAccessMode
): string {
  if (accessMode === "candidate-review") {
    const reviewId = manifest.currentReviewBundleId
    if (!reviewId) {
      throw new Error("Missing currentReviewBundleId")
    }
    return reviewId
  }
  const publishedId = manifest.currentPublishedBundleId
  if (!publishedId) {
    throw new Error("Missing currentPublishedBundleId")
  }
  return publishedId
}

export const syntheticPublishedIds = {
  bundle: SYNTHETIC_PUBLISHED_BUNDLE_ID,
  taxonomy: SYNTHETIC_PUBLISHED_TAXONOMY_ID,
  gig: SYNTHETIC_PUBLISHED_GIG_ID,
  brief: SYNTHETIC_PUBLISHED_BRIEF_ID,
  availability: SYNTHETIC_PUBLISHED_AVAILABILITY_ID,
} as const

export function getCandidateReviewReleaseSet() {
  return resolveServiceReleaseSetWithTrustedRuntime("candidate-review", "test")
}
