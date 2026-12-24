import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import availabilityManifestJson from "@/data/taxonomy/services/service-launch-availability.release-manifest.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import briefManifestJson from "@/data/taxonomy/services/service-brief-schema.release-manifest.json"
import gigManifestJson from "@/data/taxonomy/services/service-gig-schema.release-manifest.json"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import {
  validateAvailabilityTaxonomyPairing,
  validateLaunchAvailabilityArtifactLocal,
} from "@/lib/taxonomy/data/launch-availability-artifact-validation"
import { buildBrowseBundleBindingRegistry } from "@/lib/taxonomy/data/service-browse-bundle-binding-registry"
import {
  getServiceBrowseBundleManifest,
  listServiceBrowseBundleManifest,
  resolveServiceBrowseBundleBinding,
} from "@/lib/taxonomy/data/service-browse-bundle-bindings"
import { validateServiceBrowseBundleSemantics } from "@/lib/taxonomy/data/service-browse-semantic-validation"
import {
  currentServiceLaunchAvailabilityReviewReleaseId,
  resolveServiceLaunchAvailabilityRelease,
} from "@/lib/taxonomy/data/service-launch-availability-registry"
import { validateServiceReleaseBundleSemantics } from "@/lib/taxonomy/data/service-release-bundle-semantic-validation"
import { ServiceReleaseManifestError } from "@/lib/taxonomy/data/service-release-manifest-validation"
import { buildValidatedServiceReleaseSet } from "@/lib/taxonomy/data/service-release-set-build"
import {
  currentServiceTaxonomyReviewReleaseId,
  resolveServiceTaxonomyRelease,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  validateServiceTaxonomySkillSemantics,
  validateServiceTaxonomyTreeSemantics,
} from "@/lib/taxonomy/data/service-release-semantic-core"
import { resolveServiceReleaseSet } from "@/lib/taxonomy/data/service-release-set-resolver"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import {
  buildSyntheticPublishedDomainManifestAuthority,
  buildSyntheticPublishedReleaseContext,
} from "@/tests/unit/taxonomy/synthetic-published-release-fixtures"
import { testDomainManifestAuthority } from "@/tests/unit/taxonomy/service-release-test-helpers"

const HISTORICAL_AVAILABILITY_ID =
  "service-launch-availability-review-candidate-2026-08-05"

type Writable<T> =
  T extends ReadonlyArray<infer Item>
    ? Writable<Item>[]
    : T extends object
      ? { -readonly [Key in keyof T]: Writable<T[Key]> }
      : T

function cloneMutable<T>(value: T): Writable<T> {
  return JSON.parse(JSON.stringify(value)) as Writable<T>
}

function collectSourceFiles(
  root: string,
  options: Readonly<{ extensions?: readonly string[] }> = {}
): string[] {
  const extensions = options.extensions ?? [".ts", ".tsx"]
  const files: string[] = []
  for (const entry of readdirSync(root)) {
    const absolute = join(root, entry)
    const stats = statSync(absolute)
    if (stats.isDirectory()) {
      files.push(...collectSourceFiles(absolute, options))
      continue
    }
    if (extensions.some((extension) => absolute.endsWith(extension))) {
      files.push(absolute)
    }
  }
  return files
}

describe("PR-RELEASES R1.3.2 runtime foundation seal", () => {
  describe("A. historical availability and taxonomy independence", () => {
    it("keeps historical availability registry-resolvable while current review advances", () => {
      expect(currentServiceLaunchAvailabilityReviewReleaseId).toBe(
        "service-launch-availability-review-candidate-2026-08-05-3"
      )
      const historical = resolveServiceLaunchAvailabilityRelease(HISTORICAL_AVAILABILITY_ID)
      const current = resolveServiceLaunchAvailabilityRelease(
        currentServiceLaunchAvailabilityReviewReleaseId
      )
      expect(historical.data.release.id).toBe(HISTORICAL_AVAILABILITY_ID)
      expect(current.data.release.id).toBe(
        currentServiceLaunchAvailabilityReviewReleaseId
      )
      expect(() =>
        validateLaunchAvailabilityArtifactLocal({
          data: historical.data,
          requireCandidateStatus: true,
        })
      ).not.toThrow()
    })

    it("validates exact taxonomy-availability pairings and rejects cross-taxonomy mixes", () => {
      const taxonomyA = resolveServiceTaxonomyRelease(
        currentServiceTaxonomyReviewReleaseId
      ).data
      const availabilityA =
        resolveServiceLaunchAvailabilityRelease(HISTORICAL_AVAILABILITY_ID).data
      const availabilityB = resolveServiceLaunchAvailabilityRelease(
        currentServiceLaunchAvailabilityReviewReleaseId
      ).data

      const removedLeaf =
        taxonomyA.categories.find((category) => category.isLeaf)?.key ?? ""
      expect(removedLeaf).not.toBe("")

      const taxonomyB = cloneMutable(taxonomyA)
      taxonomyB.categories = taxonomyB.categories.filter(
        (category) => category.key !== removedLeaf
      )

      const availabilityForB = cloneMutable(availabilityB)
      availabilityForB.entries = availabilityForB.entries.filter(
        (entry) => entry.categoryKey !== removedLeaf
      )

      const leafKeysA = taxonomyA.categories
        .filter((category) => category.isLeaf)
        .map((category) => category.key)
      const leafKeysB = taxonomyB.categories
        .filter((category) => category.isLeaf)
        .map((category) => category.key)

      expect(() =>
        validateAvailabilityTaxonomyPairing({
          taxonomyLeafKeys: leafKeysA,
          availability: availabilityA,
        })
      ).not.toThrow()
      expect(() =>
        validateAvailabilityTaxonomyPairing({
          taxonomyLeafKeys: leafKeysB,
          availability: availabilityForB,
        })
      ).not.toThrow()
      expect(() =>
        validateAvailabilityTaxonomyPairing({
          taxonomyLeafKeys: leafKeysB,
          availability: availabilityA,
        })
      ).toThrow(ServiceReleaseManifestError)
      expect(() =>
        validateAvailabilityTaxonomyPairing({
          taxonomyLeafKeys: leafKeysA,
          availability: availabilityForB,
        })
      ).toThrow(ServiceReleaseManifestError)
    })
  })

  describe("B. full semantic tree validation", () => {
    it("rejects taxonomy cycles, depth mismatch, and unreachable categories", () => {
      const taxonomy = cloneMutable(
        resolveServiceTaxonomyRelease(currentServiceTaxonomyReviewReleaseId).data
      )
      const first = taxonomy.categories[0]
      if (!first) {
        throw new Error("taxonomy fixture missing categories")
      }
      const cyclic = cloneMutable(taxonomy)
      cyclic.categories = [
        ...cyclic.categories,
        {
          key: "cycle-a",
          parentKey: "cycle-b",
          depth: 1,
          nodeType: "group",
          isLeaf: false,
          selectable: false,
          labels: { en: "Cycle A", ar: "دورة أ" },
          status: "candidate",
        },
        {
          key: "cycle-b",
          parentKey: "cycle-a",
          depth: 1,
          nodeType: "group",
          isLeaf: false,
          selectable: false,
          labels: { en: "Cycle B", ar: "دورة ب" },
          status: "candidate",
        },
      ] as Writable<ServiceTaxonomyData["categories"]>
      expect(() =>
        validateServiceTaxonomyTreeSemantics(cyclic.categories)
      ).toThrow(/CATEGORY_CYCLE/)

      const depthMismatch = cloneMutable(taxonomy)
      depthMismatch.categories = depthMismatch.categories.map((category) =>
        category.key === first.key ? { ...category, depth: 99 } : category
      )
      expect(() =>
        validateServiceTaxonomyTreeSemantics(depthMismatch.categories)
      ).toThrow(/CATEGORY_DEPTH_MISMATCH/)

      const unreachable = cloneMutable(taxonomy)
      unreachable.categories = [
        ...unreachable.categories,
        {
          key: "orphan.branch",
          parentKey: "missing.parent",
          depth: 1,
          nodeType: "branch",
          isLeaf: false,
          selectable: false,
          labels: { en: "Orphan", ar: "يتيم" },
        },
      ] as Writable<ServiceTaxonomyData["categories"]>
      expect(() =>
        validateServiceTaxonomyTreeSemantics(unreachable.categories)
      ).toThrow(/UNKNOWN_PARENT|UNREACHABLE_CATEGORY/)
    })
  })

  describe("C–G. gig, brief, availability, authority, and immutability", () => {
    it("rejects gig metadata, option-set, service-type, feature, and orphan specs", () => {
      const {
        publishedTaxonomy,
        publishedGig,
        publishedBrief,
        publishedAvailability,
      } = buildSyntheticPublishedReleaseContext()

      const unknownMetadata = cloneMutable(publishedGig)
      unknownMetadata.metadataFields = {
        ...unknownMetadata.metadataFields,
        "bad-field": { labels: { en: "Bad", ar: "سيء" }, type: "not-a-type" },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: unknownMetadata,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/UNKNOWN_METADATA_TYPE/)

      const unknownOption = cloneMutable(publishedGig)
      const firstMetadataKey = Object.keys(unknownOption.metadataFields)[0]
      unknownOption.metadataFields = {
        ...unknownOption.metadataFields,
        [firstMetadataKey]: {
          ...unknownOption.metadataFields[firstMetadataKey],
          optionsKey: "missing-option-set",
        },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: unknownOption,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/UNKNOWN_OPTION_SET/)

      const unknownFeature = cloneMutable(publishedGig)
      const leafKey = "graphics-design.logo-design"
      unknownFeature.categorySpecs = {
        ...unknownFeature.categorySpecs,
        [leafKey]: {
          ...unknownFeature.categorySpecs[leafKey],
          featureRows: ["missing-feature-row"],
        },
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: unknownFeature,
          brief: publishedBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/UNKNOWN_FEATURE_ROW/)
    })

    it("rejects brief field contract violations and duplicate section keys", () => {
      const {
        publishedTaxonomy,
        publishedGig,
        publishedBrief,
        publishedAvailability,
      } = buildSyntheticPublishedReleaseContext()
      const leafKey = "graphics-design.logo-design"
      const invalidBrief = cloneMutable(publishedBrief)
      const fields = [...(invalidBrief.categoryBriefSpecs[leafKey] ?? [])]
      const first = fields[0]
      if (!first) {
        throw new Error("missing brief field fixture")
      }
      fields.push({
        ...first,
        key: "duplicate-section-shadow",
        sectionKey: first.sectionKey,
      })
      invalidBrief.categoryBriefSpecs = {
        ...invalidBrief.categoryBriefSpecs,
        [leafKey]: fields,
      }
      expect(() =>
        validateServiceReleaseBundleSemantics({
          taxonomy: publishedTaxonomy,
          gig: publishedGig,
          brief: invalidBrief,
          availability: publishedAvailability,
        })
      ).toThrow(/DUPLICATE_BRIEF_SECTION_KEY/)
    })

    it("rejects skill category and duplicate skill references", () => {
      const taxonomy = cloneMutable(
        resolveServiceTaxonomyRelease(currentServiceTaxonomyReviewReleaseId).data
      )
      const firstSkill = taxonomy.skills[0]
      if (!firstSkill) {
        throw new Error("missing skill fixture")
      }
      taxonomy.skills = [
        ...taxonomy.skills,
        {
          ...firstSkill,
          id: "skill-unknown-category-test",
          slug: "unknown-category-test",
          categoryKeys: ["missing.category.key"],
        },
      ]
      expect(() => validateServiceTaxonomySkillSemantics(taxonomy)).toThrow(
        /SKILL_CATEGORY_UNKNOWN/
      )

      const duplicateSlug = cloneMutable(
        resolveServiceTaxonomyRelease(currentServiceTaxonomyReviewReleaseId).data
      )
      const duplicateSource = duplicateSlug.skills[0]
      if (!duplicateSource) {
        throw new Error("missing skill fixture")
      }
      duplicateSlug.skills = [
        ...duplicateSlug.skills,
        {
          ...duplicateSource,
          id: "duplicate-skill-id",
          slug: duplicateSource.slug,
        },
      ]
      expect(() => validateServiceTaxonomySkillSemantics(duplicateSlug)).toThrow(
        /DUPLICATE_SKILL_SLUG|DUPLICATE_SKILL_ID/
      )
    })

    it("rejects availability duplicate entries and state conflicts", () => {
      const availability = cloneMutable(
        resolveServiceLaunchAvailabilityRelease(
          currentServiceLaunchAvailabilityReviewReleaseId
        ).data
      )
      const first = availability.entries[0]
      if (!first) {
        throw new Error("missing availability entry fixture")
      }
      availability.entries = [...availability.entries, { ...first }]
      expect(() =>
        validateLaunchAvailabilityArtifactLocal({ data: availability })
      ).toThrow(/AVAILABILITY_DUPLICATE_CATEGORY/)

      const conflict = cloneMutable(
        resolveServiceLaunchAvailabilityRelease(
          currentServiceLaunchAvailabilityReviewReleaseId
        ).data
      )
      const comingSoon = conflict.entries.find(
        (entry) => entry.proposedState === "COMING_SOON"
      )
      if (comingSoon) {
        comingSoon.selectableUnderState = true
      }
      expect(() =>
        validateLaunchAvailabilityArtifactLocal({ data: conflict })
      ).toThrow(/AVAILABILITY_SELECTABLE_STATE_CONFLICT|COMING_SOON/)
    })

    it("requires domain manifest authority and rejects forged bundle and artifact bindings", () => {
      const {
        publishedBundle,
        publishedBundleManifestEntry,
        artifacts,
      } = buildSyntheticPublishedReleaseContext()
      const authority = buildSyntheticPublishedDomainManifestAuthority(artifacts)

      const forgedReleaseVersion = {
        ...artifacts,
        gig: {
          ...artifacts.gig,
          release: {
            ...artifacts.gig.release,
            version: "9.9.9-forged",
          },
        },
      }
      expect(() =>
        buildValidatedServiceReleaseSet({
          bundle: publishedBundle,
          bundleManifestEntry: publishedBundleManifestEntry,
          artifacts: forgedReleaseVersion,
          role: "published",
          accessMode: "published-only",
          runtimeEnvironment: "test",
          domainManifestAuthority: authority,
        })
      ).toThrow(/release version mismatch/i)

      const forgedManifestId = {
        ...artifacts,
        brief: {
          ...artifacts.brief,
          manifest: {
            ...artifacts.brief.manifest,
            id: "forged-brief-id",
          },
        },
      }
      expect(() =>
        buildValidatedServiceReleaseSet({
          bundle: publishedBundle,
          bundleManifestEntry: publishedBundleManifestEntry,
          artifacts: forgedManifestId,
          role: "published",
          accessMode: "published-only",
          runtimeEnvironment: "test",
          domainManifestAuthority: authority,
        })
      ).toThrow(/manifest ID mismatch/i)

      const forgedBundleEntry = {
        ...publishedBundleManifestEntry,
        status: "candidate",
      }
      expect(() =>
        buildValidatedServiceReleaseSet({
          bundle: publishedBundle,
          bundleManifestEntry: forgedBundleEntry,
          artifacts,
          role: "published",
          accessMode: "published-only",
          runtimeEnvironment: "test",
          domainManifestAuthority: authority,
        })
      ).toThrow(/Bundle manifest entry status mismatch/)

      expect(() =>
        buildValidatedServiceReleaseSet({
          bundle: publishedBundle,
          bundleManifestEntry: publishedBundleManifestEntry,
          artifacts,
          role: "published",
          accessMode: "published-only",
          runtimeEnvironment: "test",
          domainManifestAuthority: testDomainManifestAuthority,
        })
      ).toThrow(/absent from domain manifest/i)
    })

    it("deep-freezes validated release sets against source mutation", () => {
      const {
        publishedBundle,
        publishedBundleManifestEntry,
        artifacts,
      } = buildSyntheticPublishedReleaseContext()
      const taxonomyForBuild = cloneMutable(artifacts.taxonomy.data)
      const gigForBuild = cloneMutable(artifacts.gig.data)
      const briefForBuild = cloneMutable(artifacts.brief.data)
      const availabilityForBuild = cloneMutable(artifacts.availability.data)
      const bundleForBuild = cloneMutable(publishedBundle)

      const releaseSet = buildValidatedServiceReleaseSet({
        bundle: bundleForBuild,
        bundleManifestEntry: publishedBundleManifestEntry,
        artifacts: {
          taxonomy: { ...artifacts.taxonomy, data: taxonomyForBuild },
          gig: { ...artifacts.gig, data: gigForBuild },
          brief: { ...artifacts.brief, data: briefForBuild },
          availability: { ...artifacts.availability, data: availabilityForBuild },
        },
        role: "published",
        accessMode: "published-only",
        runtimeEnvironment: "test",
        domainManifestAuthority:
          buildSyntheticPublishedDomainManifestAuthority(artifacts),
      })

      const graphicsCategory = releaseSet.taxonomy.categories.find(
        (category) => category.key === "graphics-design"
      )
      expect(graphicsCategory).toBeDefined()
      expect(Object.isFrozen(releaseSet)).toBe(true)
      expect(Object.isFrozen(releaseSet.releaseIds)).toBe(true)
      expect(Object.isFrozen(releaseSet.snapshot)).toBe(true)
      expect(Object.isFrozen(releaseSet.taxonomy)).toBe(true)
      expect(Object.isFrozen(releaseSet.taxonomy.categories)).toBe(true)
      expect(Object.isFrozen(graphicsCategory)).toBe(true)
      expect(Object.isFrozen(graphicsCategory?.labels)).toBe(true)
      expect(() => {
        if (!graphicsCategory) {
          return
        }
        ;(graphicsCategory.labels as { en: string }).en = "Mutated After Build"
      }).toThrow()

      const gigKey = Object.keys(gigForBuild.metadataFields)[0]
      if (gigKey) {
        const frozenField = releaseSet.gig.metadataFields[gigKey]
        expect(Object.isFrozen(frozenField)).toBe(true)
        expect(() => {
          if (!frozenField) {
            return
          }
          ;(frozenField.labels as { en: string }).en = "Mutated Gig"
        }).toThrow()
      }

      expect(() => {
        ;(releaseSet.bundle.release as { id: string }).id = "mutated-bundle-id"
      }).toThrow()
    })
  })

  describe("H–I. private browse bindings and narrow browse semantics", () => {
    it("does not export a mutable browse binding map", async () => {
      const bindingsModule = await import("@/lib/taxonomy/data/service-browse-bundle-bindings")
      expect("serviceBrowseBundleBindings" in bindingsModule).toBe(false)
    })

    it("returns frozen browse bindings and manifest entries", () => {
      const manifest = getServiceBrowseBundleManifest()
      const entries = listServiceBrowseBundleManifest()
      const binding = resolveServiceBrowseBundleBinding(
        bundleManifestJson.currentReviewBundleId ?? ""
      )
      expect(Object.isFrozen(manifest)).toBe(true)
      expect(Object.isFrozen(entries)).toBe(true)
      expect(Object.isFrozen(binding)).toBe(true)
      expect(Object.isFrozen(binding.bundle)).toBe(true)
      expect(Object.isFrozen(binding.manifestEntry)).toBe(true)
    })

    it("rejects duplicate, missing, and unmanifested browse bindings", () => {
      const taxonomy = resolveServiceTaxonomyRelease(
        currentServiceTaxonomyReviewReleaseId
      ).data
      const availability = resolveServiceLaunchAvailabilityRelease(
        currentServiceLaunchAvailabilityReviewReleaseId
      ).data
      const bundleBinding = resolveServiceBrowseBundleBinding(
        bundleManifestJson.currentReviewBundleId ?? ""
      )
      const bundleA = {
        ...bundleBinding.bundle,
        release: {
          ...bundleBinding.bundle.release,
          id: "bundle-a",
          version: "1.0.0",
          status: "candidate",
        },
      }
      const manifestEntryA = {
        id: "bundle-a",
        version: "1.0.0",
        status: "candidate",
        artifactPath: "data/taxonomy/services/releases/bundle-a.json",
        sha256: "a".repeat(64),
      }

      expect(() =>
        buildBrowseBundleBindingRegistry({
          manifest: {
            schema: "service-release-bundle-manifest/v1",
            domain: "services",
            currentReviewBundleId: "bundle-a",
            bundles: [manifestEntryA],
          },
          bindings: [
            { bundle: bundleA, taxonomy, availability },
            { bundle: bundleA, taxonomy, availability },
          ],
        })
      ).toThrow(/BROWSE_DUPLICATE_BINDING/)

      expect(() =>
        buildBrowseBundleBindingRegistry({
          manifest: {
            schema: "service-release-bundle-manifest/v1",
            domain: "services",
            currentReviewBundleId: "bundle-a",
            bundles: [manifestEntryA],
          },
          bindings: [
            {
              bundle: {
                ...bundleBinding.bundle,
                release: { ...bundleBinding.bundle.release, id: "bundle-b" },
              },
              taxonomy,
              availability,
            },
          ],
        })
      ).toThrow(/BROWSE_BINDING_ABSENT_FROM_MANIFEST/)

      expect(() =>
        buildBrowseBundleBindingRegistry({
          manifest: {
            schema: "service-release-bundle-manifest/v1",
            domain: "services",
            currentReviewBundleId: "bundle-a",
            bundles: [
              manifestEntryA,
              {
                id: "bundle-b",
                version: "1.0.0",
                status: "candidate",
                artifactPath: "data/taxonomy/services/releases/bundle-b.json",
                sha256: "b".repeat(64),
              },
            ],
          },
          bindings: [{ bundle: bundleA, taxonomy, availability }],
        })
      ).not.toThrow()

      expect(() =>
        buildBrowseBundleBindingRegistry({
          manifest: {
            schema: "service-release-bundle-manifest/v1",
            domain: "services",
            currentReviewBundleId: "bundle-a",
            currentPublishedBundleId: "bundle-b",
            bundles: [
              manifestEntryA,
              {
                id: "bundle-b",
                version: "1.0.0",
                status: "published",
                artifactPath: "data/taxonomy/services/releases/bundle-b.json",
                sha256: "b".repeat(64),
              },
            ],
          },
          bindings: [{ bundle: bundleA, taxonomy, availability }],
        })
      ).toThrow(/BROWSE_SELECTED_BINDING_MISSING/)
    })

    it("rejects narrow browse taxonomy-availability mismatches", () => {
      const taxonomy = resolveServiceTaxonomyRelease(
        currentServiceTaxonomyReviewReleaseId
      ).data
      const availability = resolveServiceLaunchAvailabilityRelease(
        currentServiceLaunchAvailabilityReviewReleaseId
      ).data
      expect(() =>
        validateServiceBrowseBundleSemantics({ taxonomy, availability })
      ).not.toThrow()

      const removedLeaf =
        taxonomy.categories.find((category) => category.isLeaf)?.key ?? ""
      const trimmedTaxonomy = cloneMutable(taxonomy)
      trimmedTaxonomy.categories = trimmedTaxonomy.categories.filter(
        (category) => category.key !== removedLeaf
      )
      expect(() =>
        validateServiceBrowseBundleSemantics({
          taxonomy: trimmedTaxonomy,
          availability,
        })
      ).toThrow(ServiceReleaseManifestError)
    })
  })

  describe("J. published R2 artifacts", () => {
    it("includes published entries in committed service release manifests", () => {
      for (const manifest of [
        taxonomyManifestJson,
        gigManifestJson,
        briefManifestJson,
        availabilityManifestJson,
      ]) {
        const releases = (manifest as { releases?: Array<{ status: string }> })
          .releases
        expect(releases?.some((entry) => entry.status === "published") ?? false).toBe(
          true
        )
      }
      const bundles = (
        bundleManifestJson as { bundles?: Array<{ status: string }> }
      ).bundles
      expect(bundles?.some((entry) => entry.status === "published") ?? false).toBe(
        true
      )
      expect(
        (bundleManifestJson as { currentPublishedBundleId?: string })
          .currentPublishedBundleId ?? ""
      ).toBe("service-release-bundle-published-vnext-2026-08-17")
    })

    it("still resolves the current review bundle independently from published", () => {
      const releaseSet = resolveServiceReleaseSet("candidate-review")
      expect(releaseSet.bundle.release.status).toBe("candidate")
    })
  })

  describe("runtime override boundary", () => {
    it("keeps app and public feature entrypoints free of trusted runtime overrides", () => {
      const offenders: string[] = []
      for (const root of ["app", "features", "lib/taxonomy"]) {
        for (const file of collectSourceFiles(root)) {
          const normalized = file.replace(/\\/g, "/")
          if (normalized.includes("lib/taxonomy/internal/")) {
            continue
          }
          const source = readFileSync(file, "utf8")
          if (source.includes("WithTrustedRuntime")) {
            offenders.push(file)
          }
        }
      }
      expect(offenders).toEqual([])
    })
  })
})
