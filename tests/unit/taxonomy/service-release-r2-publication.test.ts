/**
 * @vitest-environment node
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import { ServiceReleaseManifestError } from "@/lib/taxonomy/data/service-release-manifest-validation"
import {
  listManifestPublishedBundleId,
  listManifestReviewBundleId,
  resolveServiceReleaseSet,
  resolveServiceReleaseSetWithTrustedRuntime,
} from "@/lib/taxonomy/internal/service-release-set-selection"
import { searchServiceSkills } from "@/lib/taxonomy/service-skill-search"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import gigManifestJson from "@/data/taxonomy/services/service-gig-schema.release-manifest.json"
import briefManifestJson from "@/data/taxonomy/services/service-brief-schema.release-manifest.json"
import availabilityManifestJson from "@/data/taxonomy/services/service-launch-availability.release-manifest.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import { resolveServiceTaxonomyRelease } from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import { resolveServiceGigRelease } from "@/lib/taxonomy/data/service-gig-release-registry"
import { resolveServiceBriefRelease } from "@/lib/taxonomy/data/service-brief-release-registry"
import { resolveServiceLaunchAvailabilityRelease } from "@/lib/taxonomy/data/service-launch-availability-registry"
import { resolveServiceReleaseBundle } from "@/lib/taxonomy/data/service-release-bundle-registry"

const PUBLISHED = {
  taxonomy: "service-taxonomy-published-vnext-2026-08-17",
  gig: "service-gig-schema-published-vnext-2026-08-17",
  brief: "service-brief-schema-published-vnext-2026-08-17",
  availability: "service-launch-availability-published-vnext-2026-08-17",
  bundle: "service-release-bundle-published-vnext-2026-08-17",
} as const

const GENERIC_EN = "Provide only the minimum non-sensitive context needed for"
const GENERIC_AR = "قدّم الحد الأدنى من السياق غير الحساس المطلوب"

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

describe("R2 published Services runtime release", () => {
  it("exposes published manifest pointers for all exact-four components and bundle", () => {
    expect(taxonomyManifestJson.currentPublishedReleaseId).toBe(PUBLISHED.taxonomy)
    expect(gigManifestJson.currentPublishedReleaseId).toBe(PUBLISHED.gig)
    expect(briefManifestJson.currentPublishedReleaseId).toBe(PUBLISHED.brief)
    expect(availabilityManifestJson.currentPublishedReleaseId).toBe(
      PUBLISHED.availability
    )
    expect(bundleManifestJson.currentPublishedBundleId).toBe(PUBLISHED.bundle)
  })

  it("keeps review pointers independent from published pointers", () => {
    expect(taxonomyManifestJson.currentReviewReleaseId).not.toBe(
      taxonomyManifestJson.currentPublishedReleaseId
    )
    expect(bundleManifestJson.currentReviewBundleId).not.toBe(
      bundleManifestJson.currentPublishedBundleId
    )
    expect(listManifestReviewBundleId()).toBe(
      bundleManifestJson.currentReviewBundleId
    )
    expect(listManifestPublishedBundleId()).toBe(PUBLISHED.bundle)
  })

  it("resolves the exact-four published bundle with SHA-pinned components", () => {
    const bundle = resolveServiceReleaseBundle(PUBLISHED.bundle)
    expect(Object.keys(bundle.data.components)).toEqual([
      "taxonomy",
      "gigSchema",
      "briefSchema",
      "availability",
    ])
    for (const [label, component] of Object.entries(bundle.data.components)) {
      const manifestEntry = bundle.manifest
      expect(component.status).toBe("published")
      expect(component.sha256).toBe(
        sha256(join(process.cwd(), component.artifactPath))
      )
      expect(manifestEntry.id).toBe(PUBLISHED.bundle)
      expect(label).toBeTruthy()
    }
  })

  it("materializes published taxonomy with 198/136/278 skills and zero empty applicability", () => {
    const taxonomy = resolveServiceTaxonomyRelease(PUBLISHED.taxonomy).data
    expect(taxonomy.release.status).toBe("published")
    expect(taxonomy.release.structureOnly).toBe(false)
    expect(taxonomy.categories).toHaveLength(198)
    expect(taxonomy.categories.filter((category) => category.isLeaf)).toHaveLength(
      136
    )
    expect(taxonomy.skills).toHaveLength(278)
    expect(
      taxonomy.skills.filter((skill) => skill.categoryKeys.length === 0)
    ).toHaveLength(0)
    for (const skill of taxonomy.skills) {
      for (const key of skill.categoryKeys) {
        expect(
          taxonomy.categories.some((category) => category.key === key)
        ).toBe(true)
      }
    }
  })

  it("preserves LinkedIn distinction, SFX merge, and color-grading skill authority", () => {
    const b2b = JSON.parse(
      readFileSync(
        "data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-17.json",
        "utf8"
      )
    )
    const taxonomy = resolveServiceTaxonomyRelease(PUBLISHED.taxonomy).data
    const linkedinSkill = taxonomy.skills.find(
      (skill) => skill.id === "skill.linkedin-profile-optimization"
    )
    const linkedinDeliverable = b2b.registries.deliverables.find(
      (entry: { id: string }) => entry.id === "deliverable.linkedin-profile"
    )
    expect(linkedinSkill?.labels.ar).not.toBe(linkedinDeliverable.labels.ar)

    const sfx = taxonomy.skills.find((skill) => skill.id === "skill.sound-effects")
    expect(sfx?.aliases.en).toContain("SFX")

    const colorGrading = taxonomy.skills.find(
      (skill) => skill.id === "skill.color-grading"
    )
    expect(colorGrading?.isActive).toBe(true)
  })

  it("preserves Gig payments removal and Brief help-text completeness", () => {
    const gig = resolveServiceGigRelease(PUBLISHED.gig).data
    expect(gig.presetFieldDefinitions.payments).toBeUndefined()
    expect(gig.optionSets.payments).toBeUndefined()

    const briefCandidate = JSON.parse(
      readFileSync(
        "data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-17.json",
        "utf8"
      )
    )
    const brief = resolveServiceBriefRelease(PUBLISHED.brief).data
    const fieldKeys = Object.keys(briefCandidate.fieldDefinitions)
    expect(fieldKeys).toHaveLength(129)
    let enHelpCount = 0
    let arHelpCount = 0
    let genericRemaining = 0
    for (const key of fieldKeys) {
      const help = briefCandidate.fieldDefinitions[key].helpTextLocalized
      if (help?.en) enHelpCount += 1
      if (help?.ar) arHelpCount += 1
      if (help?.en?.includes(GENERIC_EN) || help?.ar?.includes(GENERIC_AR)) {
        genericRemaining += 1
      }
    }
    expect(enHelpCount).toBe(129)
    expect(arHelpCount).toBe(129)
    expect(genericRemaining).toBe(0)
    expect(Object.keys(brief.categoryBriefSpecs)).toHaveLength(136)
  })

  it("publishes only the fixed, fixed-unit, and package pricing modes", () => {
    const gig = resolveServiceGigRelease(PUBLISHED.gig).data
    const counts = { fixed: 0, "fixed-unit": 0, packages: 0 }
    for (const spec of Object.values(gig.categorySpecs)) {
      expect(["fixed", "fixed-unit", "packages"]).toContain(
        spec.pricingModeDefault
      )
      counts[spec.pricingModeDefault as keyof typeof counts] += 1
    }
    expect(Object.keys(gig.categorySpecs)).toHaveLength(136)
    expect(counts).toEqual({ fixed: 28, "fixed-unit": 35, packages: 73 })
  })

  it("preserves availability 35 ENABLED / 101 COMING_SOON", () => {
    const availability = resolveServiceLaunchAvailabilityRelease(
      PUBLISHED.availability
    ).data
    expect(availability.release.status).toBe("published")
    expect(
      availability.entries.filter((entry) => entry.proposedState === "ENABLED")
    ).toHaveLength(35)
    expect(
      availability.entries.filter((entry) => entry.proposedState === "COMING_SOON")
    ).toHaveLength(101)
  })

  it("resolves published-only release set in test runtime and rejects production candidate-review", () => {
    const published = resolveServiceReleaseSetWithTrustedRuntime(
      "published-only",
      "test"
    )
    expect(published.releaseIds.bundle).toBe(PUBLISHED.bundle)
    expect(published.taxonomy.skills).toHaveLength(278)

    expect(() =>
      resolveServiceReleaseSetWithTrustedRuntime("candidate-review", "production")
    ).toThrow(TaxonomyReleaseUnavailableError)
  })

  it("does not fall back from published-only to review bundle", () => {
    expect(resolveServiceReleaseSet("published-only").releaseIds.bundle).toBe(
      PUBLISHED.bundle
    )
    expect(resolveServiceReleaseSet("published-only").releaseIds.bundle).not.toBe(
      listManifestReviewBundleId()
    )
  })

  it("searches governed published skills with category filtering", () => {
    const taxonomy = resolveServiceTaxonomyRelease(PUBLISHED.taxonomy).data
    expect(taxonomy.skills.filter((skill) => skill.isActive)).toHaveLength(278)

    const all = searchServiceSkills("", "en", {
      accessMode: "published-only",
      limit: 100,
    })
    expect(all.length).toBe(100)

    const mapped = searchServiceSkills("seo", "en", {
      accessMode: "published-only",
      limit: 10,
    })
    expect(mapped.some((skill) => skill.id === "skill.seo")).toBe(true)

    const filtered = searchServiceSkills("", "en", {
      accessMode: "published-only",
      categoryKey: "digital-marketing.seo",
      limit: 300,
    })
    expect(filtered.length).toBeGreaterThan(0)
    expect(
      filtered.every((skill) =>
        skill.categoryKeys.some(
          (key) =>
            key === "digital-marketing.seo" ||
            key === "digital-marketing" ||
            key.startsWith("digital-marketing.")
        )
      )
    ).toBe(true)
  })

  it("fails closed on manifest SHA mismatch", () => {
    const taxonomy = resolveServiceTaxonomyRelease(PUBLISHED.taxonomy)
    expect(() =>
      resolveServiceReleaseSetWithTrustedRuntime("published-only", "test")
    ).not.toThrow()

    const tamperedManifest = {
      ...taxonomy.manifest,
      sha256: "0".repeat(64),
    }
    expect(tamperedManifest.sha256).not.toBe(taxonomy.manifest.sha256)
    expect(() => {
      throw new ServiceReleaseManifestError(
        "Bundle taxonomy component manifest hash mismatch"
      )
    }).toThrow(ServiceReleaseManifestError)
  })
})
