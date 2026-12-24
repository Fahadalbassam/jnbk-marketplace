import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import {
  reviewServiceBriefData as serviceBriefData,
  reviewServiceGigData as serviceGigData,
  reviewServiceTaxonomyData as serviceTaxonomyData,
} from "@/tests/unit/taxonomy/services-review-fixtures"
import {
  currentServiceBriefReviewReleaseId,
  listServiceBriefReleaseManifest,
  resolveServiceBriefRelease,
} from "@/lib/taxonomy/data/service-brief-release-registry"
import {
  currentServiceGigReviewReleaseId,
  listServiceGigReleaseManifest,
  resolveServiceGigRelease,
} from "@/lib/taxonomy/data/service-gig-release-registry"
import {
  listLaunchAvailabilityEntries,
  resolveLaunchAvailabilityEntry,
  serviceLaunchAvailabilityData,
} from "@/lib/taxonomy/data/service-launch-availability-registry"
import {
  currentServiceTaxonomyReviewReleaseId,
  listServiceTaxonomyReleaseManifest,
  resolveServiceTaxonomyRelease,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  resolveServiceBrief,
  resolveServiceGigWizard,
} from "@/lib/taxonomy/services"
import { validateCandidateTaxonomyData } from "@/lib/taxonomy/validation"

const BRIEF_LEGACY_PATH =
  "data/taxonomy/services/releases/service-brief-schema-legacy-candidate-2026-07-30.json"
const TAXONOMY_RELEASE_PATH =
  "data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json"
const LEGACY_BRIEF_SHA =
  "1f379d775a8b3e1f8ba0075235ab2de73a69196cf316740e333e216a76f5360f"
const TAXONOMY_SHA =
  "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14"

function sha256(path: string): string {
  return createHash("sha256")
    .update(readFileSync(path))
    .digest("hex")
}

const APPROVED_AVAILABILITY_STATES = new Set([
  "ENABLED",
  "ENABLED_SELF_DECLARED",
  "COMING_SOON",
  "DISABLED",
  "PROHIBITED",
])

describe("PR-RELEASES R1 service release foundations", () => {
  it("verifies manifest SHA-256 and metadata identity for every domain", () => {
    for (const list of [
      listServiceTaxonomyReleaseManifest(),
      listServiceGigReleaseManifest(),
      listServiceBriefReleaseManifest(),
    ]) {
      for (const entry of list) {
        expect(sha256(entry.artifactPath)).toBe(entry.sha256)
      }
    }
  })

  it("resolves taxonomy, gig, and brief review releases through registries", () => {
    const taxonomy = resolveServiceTaxonomyRelease(
      currentServiceTaxonomyReviewReleaseId
    )
    const gig = resolveServiceGigRelease(currentServiceGigReviewReleaseId)
    const brief = resolveServiceBriefRelease(currentServiceBriefReviewReleaseId)

    expect(taxonomy.release.id).toBe(
      "service-taxonomy-legacy-core-candidate-2026-07-30"
    )
    expect(gig.release.id).toBe("service-gig-schema-legacy-candidate-2026-08-01")
    expect(brief.release.id).toBe(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    )
    expect(taxonomy.release.id).toBe(serviceTaxonomyData.release.id)
    expect(gig.release.id).toBe(serviceGigData.release.id)
    expect(brief.release.id).toBe(serviceBriefData.release.id)
    expect(Object.isFrozen(taxonomy.data)).toBe(true)
    expect(Object.isFrozen(gig.data)).toBe(true)
    expect(Object.isFrozen(brief.data)).toBe(true)
  })

  it("fails closed for unknown release IDs", () => {
    expect(() => resolveServiceTaxonomyRelease("unknown-taxonomy")).toThrow(
      "Unknown service taxonomy release"
    )
    expect(() => resolveServiceGigRelease("unknown-gig")).toThrow(
      "Unknown service gig schema release"
    )
    expect(() => resolveServiceBriefRelease("unknown-brief")).toThrow(
      "Unknown service brief schema release"
    )
  })

  it("keeps prior immutable candidate artifact hashes unchanged", () => {
    expect(sha256(TAXONOMY_RELEASE_PATH)).toBe(TAXONOMY_SHA)
    expect(sha256(BRIEF_LEGACY_PATH)).toBe(LEGACY_BRIEF_SHA)
    expect(sha256("data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-07-30.json")).toBe(
      "c9b73c84363a5de6d366ad248de5513a8659d19611e0b5b9752d74242a395f5d"
    )
    expect(sha256("data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json")).toBe(
      "505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e"
    )
  })

  it("includes published service releases after R2", () => {
    const statuses = [
      ...listServiceTaxonomyReleaseManifest(),
      ...listServiceGigReleaseManifest(),
      ...listServiceBriefReleaseManifest(),
    ].map((entry) => entry.status)
    expect(statuses.includes("published")).toBe(true)
  })

  it("denies published-only access for every R1 candidate release", () => {
    for (const release of [
      serviceTaxonomyData.release,
      serviceGigData.release,
      serviceBriefData.release,
    ]) {
      expect(() => assertReleaseAvailable(release, "published-only")).toThrow(
        /unavailable/
      )
    }
  })

  it("allows candidate-review only in development and test runtimes", () => {
    for (const release of [
      serviceTaxonomyData.release,
      serviceGigData.release,
      serviceBriefData.release,
    ]) {
      expect(() =>
        assertReleaseAvailable(release, "candidate-review", "development")
      ).not.toThrow()
      expect(() =>
        assertReleaseAvailable(release, "candidate-review", "test")
      ).not.toThrow()
      expect(() =>
        assertReleaseAvailable(release, "candidate-review", "production")
      ).toThrow(/unavailable/)
    }
  })

  it("retains audited taxonomy and schema counts", () => {
    expect(serviceTaxonomyData.categories).toHaveLength(78)
    expect(serviceTaxonomyData.categories.filter((item) => item.isLeaf)).toHaveLength(
      68
    )
    expect(serviceTaxonomyData.skills).toHaveLength(700)
    expect(Object.keys(serviceGigData.metadataFields)).toHaveLength(59)
    expect(Object.keys(serviceGigData.featureRows)).toHaveLength(46)
    expect(Object.keys(serviceGigData.extras)).toHaveLength(48)
    expect(serviceGigData.serviceTypeGroups).toHaveLength(8)
    expect(Object.keys(serviceGigData.categorySpecs)).toHaveLength(68)
    expect(Object.keys(serviceBriefData.categoryBriefSpecs)).toHaveLength(68)
  })

  it("has no taxonomy, gig, or brief orphan keys", () => {
    expect(validateCandidateTaxonomyData()).toEqual([])
  })

  it("keeps Arabic labels and help nonblank in the curated brief candidate", () => {
    const brief = resolveServiceBriefRelease(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    ).data
    for (const fields of Object.values(brief.categoryBriefSpecs)) {
      for (const field of fields) {
        const labels = field.labels as { en?: string; ar?: string }
        const help = field.helpTextLocalized as { en?: string; ar?: string }
        expect(labels.ar?.trim()).toBeTruthy()
        expect(typeof help.ar).toBe("string")
        expect(field.translationReviewRequired).toBe(true)
      }
    }
  })

  it("keeps translation-review flags explicit on the Arabic brief candidate", () => {
    const brief = resolveServiceBriefRelease(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    ).data
    const flagged = Object.values(brief.categoryBriefSpecs)
      .flat()
      .filter((field) => field.translationReviewRequired)
    expect(flagged.length).toBeGreaterThan(0)
    expect(
      Object.values(brief.categoryBriefSpecs)
        .flat()
        .every((field) => field.translationReviewRequired)
    ).toBe(true)
  })

  it("covers every service leaf exactly once in the availability overlay", () => {
    const leaves = serviceTaxonomyData.categories
      .filter((category) => category.isLeaf)
      .map((category) => category.key)
    const overlayKeys = listLaunchAvailabilityEntries().map(
      (entry) => entry.categoryKey
    )
    expect(overlayKeys).toHaveLength(leaves.length)
    expect(new Set(overlayKeys).size).toBe(leaves.length)
    expect([...overlayKeys].sort()).toEqual([...leaves].sort())
  })

  it("uses fail-closed availability defaults with explicit allowlist in R1.1", () => {
    for (const entry of listLaunchAvailabilityEntries()) {
      expect(APPROVED_AVAILABILITY_STATES.has(entry.proposedState)).toBe(true)
      expect(entry.ownerReviewRequired).toBe(true)
      if (entry.proposedState === "COMING_SOON" && entry.regulatedRiskFlag) {
        expect(entry.selectableUnderState).toBe(false)
      }
      if (entry.proposedState === "ENABLED") {
        expect(entry.selectableUnderState).toBe(true)
      }
    }
    expect(
      resolveLaunchAvailabilityEntry("business.accounting-bookkeeping").proposedState
    ).toBe("COMING_SOON")
    expect(serviceLaunchAvailabilityData.release.status).toBe("candidate")
  })

  it("resolves bilingual wizard output in candidate-review mode and published-only after R2", () => {
    for (const locale of ["en", "ar"] as const) {
      const gig = resolveServiceGigWizard(
        "graphics-design.logo-design",
        locale,
        "candidate-review"
      )
      const brief = resolveServiceBrief(
        "graphics-design.logo-design",
        locale,
        "candidate-review"
      )
      expect(gig.category.label).toBeTruthy()
      expect(brief.fields.every((field) => field.label.length > 0)).toBe(true)
      if (locale === "ar") {
        expect(brief.fields.some((field) => /[\u0600-\u06FF]/.test(field.label))).toBe(
          true
        )
      }
    }
    const publishedGig = resolveServiceGigWizard(
      "graphics-design.logo-design",
      "en",
      "published-only"
    )
    expect(publishedGig.category.label).toBeTruthy()
  })

  it("returns stable registry manifest ordering regardless of insertion order", () => {
    const taxonomyIds = listServiceTaxonomyReleaseManifest().map((entry) => entry.id)
    const briefIds = listServiceBriefReleaseManifest().map((entry) => entry.id)
    const gigIds = listServiceGigReleaseManifest().map((entry) => entry.id)
    expect(taxonomyIds).toEqual([
      "service-taxonomy-legacy-core-candidate-2026-07-30",
      "service-taxonomy-vnext-structure-candidate-2026-08-06",
      "service-taxonomy-vnext-structure-candidate-2026-08-06-2",
      "service-taxonomy-published-vnext-2026-08-17",
    ])
    expect(briefIds).toEqual([
      "service-brief-schema-legacy-candidate-2026-07-30",
      "service-brief-schema-arabic-review-candidate-2026-08-05",
      "service-brief-schema-arabic-editorial-candidate-2026-08-05",
      "service-brief-schema-published-vnext-2026-08-17",
    ])
    expect(gigIds).toEqual([
      "service-gig-schema-legacy-candidate-2026-07-30",
      "service-gig-schema-legacy-candidate-2026-08-01",
      "service-gig-schema-published-vnext-2026-08-17",
    ])
  })
})
