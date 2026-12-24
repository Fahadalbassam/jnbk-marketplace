import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import {
  projectHierarchicalServicesBrowseCategoriesFromReleaseSet,
  projectServicesBrowseCategoriesFromReleaseSet,
} from "@/features/discovery-browse/services-taxonomy-projection"
import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import { resolveServiceBrowseReleaseSetWithTrustedRuntime } from "@/lib/taxonomy/internal/service-browse-release-set-selection"
import { validateServiceReleaseBundleSemantics } from "@/lib/taxonomy/data/service-release-bundle-semantic-validation"
import {
  ServiceReleaseManifestError,
  validateServiceReleaseBundleData,
} from "@/lib/taxonomy/data/service-release-bundle-validation"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import {
  buildValidatedServiceReleaseSet,
} from "@/lib/taxonomy/data/service-release-set-build"
import {
  resolveServiceReleaseSetWithTrustedRuntime,
} from "@/lib/taxonomy/internal/service-release-set-selection"
import { searchServiceSkillsFromBrowseReleaseSet } from "@/lib/taxonomy/service-skill-search"
import {
  buildSyntheticPublishedReleaseContext,
  buildSyntheticPublishedDomainManifestAuthority,
  resolveBundleIdFromManifest,
  syntheticPublishedIds,
} from "@/tests/unit/taxonomy/synthetic-published-release-fixtures"

const PRIOR_BUNDLE_COMPONENT_HASHES = {
  taxonomy: "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14",
  availability: "d4a7d73b791d09e47b50435a282bd27c896e7d3fb76b9e05b65e02c08890d6cd",
} as const

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

describe("PR-RELEASES R1.3.1 release bundle authority seal", () => {
  it("accepts a valid candidate bundle with review role validation", () => {
    const bundleArtifact = resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    )
    expect(() =>
      validateServiceReleaseBundleData({
        data: bundleArtifact.data,
        role: "review",
      })
    ).not.toThrow()
  })

  it("accepts a valid synthetic published bundle with published role validation", () => {
    const { publishedBundle } = buildSyntheticPublishedReleaseContext()
    expect(() =>
      validateServiceReleaseBundleData({
        data: publishedBundle,
        role: "published",
      })
    ).not.toThrow()
  })

  it("rejects candidate bundle selected as published", () => {
    const bundleArtifact = resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    )
    expect(() =>
      validateServiceReleaseBundleData({
        data: bundleArtifact.data,
        role: "published",
      })
    ).toThrow(/Published-selected bundle must have published status/)
  })

  it("rejects published bundle containing a candidate component", () => {
    const { publishedBundle } = buildSyntheticPublishedReleaseContext()
    const polluted = {
      ...publishedBundle,
      components: {
        ...publishedBundle.components,
        gigSchema: {
          ...publishedBundle.components.gigSchema,
          status: "candidate",
        },
      },
    }
    expect(() =>
      validateServiceReleaseBundleData({
        data: polluted,
        role: "published",
      })
    ).toThrow(/Published bundle component gigSchema must be published/)
  })

  it("rejects unknown bundle status roles", () => {
    const { publishedBundle } = buildSyntheticPublishedReleaseContext()
    expect(() =>
      validateServiceReleaseBundleData({
        data: {
          ...publishedBundle,
          release: { ...publishedBundle.release, status: "mystery" },
        },
        role: "historical",
      })
    ).toThrow(/Historical bundle has unknown status/)
  })

  it("rejects mixed synthetic published bundle components in validated builder", () => {
    const {
      publishedBundle,
      publishedBundleManifestEntry,
      artifacts,
      candidateSet,
    } = buildSyntheticPublishedReleaseContext()
    const pollutedGig = {
      ...candidateSet.gig,
      metadataFields: {
        ...candidateSet.gig.metadataFields,
        "synthetic-marker": { labels: { en: "Synthetic" }, type: "text" },
      },
    }
    expect(() =>
      buildValidatedServiceReleaseSet({
        bundle: publishedBundle,
        bundleManifestEntry: publishedBundleManifestEntry,
        artifacts: {
          ...artifacts,
          gig: {
            ...artifacts.gig,
            data: pollutedGig,
          },
        },
        role: "published",
        accessMode: "published-only",
        runtimeEnvironment: "test",
        domainManifestAuthority: buildSyntheticPublishedDomainManifestAuthority(artifacts),
      })
    ).toThrow()
  })

  it("rejects semantic missing gig category specs for taxonomy leaves", () => {
    const { publishedTaxonomy, publishedGig, publishedBrief, publishedAvailability } =
      buildSyntheticPublishedReleaseContext()
    const missingGig = {
      ...publishedGig,
      categorySpecs: { ...publishedGig.categorySpecs },
    }
    delete missingGig.categorySpecs["graphics-design.logo-design"]
    expect(() =>
      validateServiceReleaseBundleSemantics({
        taxonomy: publishedTaxonomy,
        gig: missingGig,
        brief: publishedBrief,
        availability: publishedAvailability,
      })
    ).toThrow(/MISSING_GIG_CATEGORY_SPEC/)
  })

  it("rejects semantic missing brief specs and orphan availability rows", () => {
    const { publishedTaxonomy, publishedGig, publishedBrief, publishedAvailability } =
      buildSyntheticPublishedReleaseContext()
    const missingBrief = {
      ...publishedBrief,
      categoryBriefSpecs: { ...publishedBrief.categoryBriefSpecs },
    }
    delete missingBrief.categoryBriefSpecs["graphics-design.logo-design"]
    expect(() =>
      validateServiceReleaseBundleSemantics({
        taxonomy: publishedTaxonomy,
        gig: publishedGig,
        brief: missingBrief,
        availability: publishedAvailability,
      })
    ).toThrow(/MISSING_BRIEF_CATEGORY_SPEC/)

    const orphanAvailability = {
      ...publishedAvailability,
      entries: [
        ...publishedAvailability.entries,
        {
          ...publishedAvailability.entries[0],
          categoryKey: "orphan.leaf",
        },
      ],
    }
    expect(() =>
      validateServiceReleaseBundleSemantics({
        taxonomy: publishedTaxonomy,
        gig: publishedGig,
        brief: publishedBrief,
        availability: orphanAvailability,
      })
    ).toThrow(/ORPHAN_AVAILABILITY_ENTRY|AVAILABILITY_LEAF_COUNT_MISMATCH/)
  })

  it("rejects skills that reference absent taxonomy categories", () => {
    const { publishedTaxonomy, publishedGig, publishedBrief, publishedAvailability } =
      buildSyntheticPublishedReleaseContext()
    const pollutedTaxonomy = {
      ...publishedTaxonomy,
      skills: publishedTaxonomy.skills.map((skill, index) =>
        index === 0
          ? {
              ...skill,
              categoryKeys: [...skill.categoryKeys, "missing.category"],
            }
          : skill
      ),
    }
    expect(() =>
      validateServiceReleaseBundleSemantics({
        taxonomy: pollutedTaxonomy,
        gig: publishedGig,
        brief: publishedBrief,
        availability: publishedAvailability,
      })
    ).toThrow(/SKILL_CATEGORY_UNKNOWN/)
  })

  it("keeps public taxonomy entry points free of caller-supplied runtime environments", () => {
    for (const path of [
      "lib/taxonomy/services.ts",
      "lib/taxonomy/registry.ts",
      "lib/taxonomy/service-skill-search.ts",
      "features/discovery-browse/services-taxonomy-projection.ts",
    ]) {
      const source = readFileSync(path, "utf8")
      expect(source).not.toMatch(/runtimeEnvironment\s*:/)
      expect(source).not.toMatch(
        /resolveServiceReleaseSet\(\s*["'][^"']+["']\s*,/
      )
      expect(source).not.toMatch(
        /resolveServiceBrowseReleaseSet\(\s*["'][^"']+["']\s*,/
      )
    }
  })

  it("rejects semantic orphan gig category specs", () => {
    const { publishedTaxonomy, publishedGig, publishedBrief, publishedAvailability } =
      buildSyntheticPublishedReleaseContext()
    const orphanGig = {
      ...publishedGig,
      categorySpecs: {
        ...publishedGig.categorySpecs,
        "orphan.leaf": publishedGig.categorySpecs["graphics-design.logo-design"],
      },
    }
    expect(() =>
      validateServiceReleaseBundleSemantics({
        taxonomy: publishedTaxonomy,
        gig: orphanGig,
        brief: publishedBrief,
        availability: publishedAvailability,
      })
    ).toThrow(/ORPHAN_GIG_CATEGORY_SPEC/)
  })

  it("exposes frozen bundle and component snapshot refs with matching SHA-256 values", () => {
    const {
      publishedBundle,
      publishedBundleManifestEntry,
      artifacts,
    } = buildSyntheticPublishedReleaseContext()
    const releaseSet = buildValidatedServiceReleaseSet({
      bundle: publishedBundle,
      bundleManifestEntry: publishedBundleManifestEntry,
      artifacts,
      role: "published",
      accessMode: "published-only",
      runtimeEnvironment: "test",
      domainManifestAuthority: buildSyntheticPublishedDomainManifestAuthority(artifacts),
    })
    expect(releaseSet.snapshot.bundleRef.artifactSha256).toBe(
      publishedBundleManifestEntry.sha256
    )
    expect(releaseSet.snapshot.componentRefs.taxonomy.artifactSha256).toBe(
      publishedBundle.components.taxonomy.sha256
    )
    expect(Object.isFrozen(releaseSet.snapshot)).toBe(true)
    expect(Object.isFrozen(releaseSet.snapshot.componentRefs)).toBe(true)
  })

  it("isolates candidate and synthetic published taxonomy content", () => {
    const { candidateSet, publishedTaxonomy } = buildSyntheticPublishedReleaseContext()
    const candidateLabel = candidateSet.taxonomy.categories.find(
      (category) => category.key === "graphics-design"
    )?.labels.en
    const publishedLabel = publishedTaxonomy.categories.find(
      (category) => category.key === "graphics-design"
    )?.labels.en
    expect(candidateLabel).not.toBe(publishedLabel)
    expect(publishedLabel).toBe("Published Graphics & Design")
  })

  it("selects review and published bundle IDs from a synthetic manifest", () => {
    const { publishedBundle } = buildSyntheticPublishedReleaseContext()
    const manifest = {
      schema: "service-release-bundle-manifest/v1",
      domain: "services",
      currentReviewBundleId: currentServiceReleaseReviewBundleId,
      currentPublishedBundleId: publishedBundle.release.id,
      bundles: [
        {
          id: currentServiceReleaseReviewBundleId,
          version: "0.1.0-candidate.1",
          status: "candidate",
          artifactPath:
            "data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json",
          sha256: "a".repeat(64),
        },
        {
          id: publishedBundle.release.id,
          version: publishedBundle.release.version,
          status: "published",
          artifactPath: `data/taxonomy/services/releases/${publishedBundle.release.id}.json`,
          sha256: "b".repeat(64),
        },
      ],
    }
    expect(resolveBundleIdFromManifest(manifest, "candidate-review")).toBe(
      currentServiceReleaseReviewBundleId
    )
    expect(resolveBundleIdFromManifest(manifest, "published-only")).toBe(
      syntheticPublishedIds.bundle
    )
  })

  it("projects browse and skill search content from synthetic published release sets only", () => {
    const {
      publishedBundle,
      publishedBundleManifestEntry,
      artifacts,
      publishedAvailability,
    } = buildSyntheticPublishedReleaseContext()
    const publishedBrowseSet = buildValidatedServiceReleaseSet({
      bundle: publishedBundle,
      bundleManifestEntry: publishedBundleManifestEntry,
      artifacts,
      role: "published",
      accessMode: "published-only",
      runtimeEnvironment: "test",
      domainManifestAuthority: buildSyntheticPublishedDomainManifestAuthority(artifacts),
    })
    const browseCategories = projectServicesBrowseCategoriesFromReleaseSet(
      "en",
      {
        bundle: publishedBrowseSet.bundle,
        taxonomy: publishedBrowseSet.taxonomy,
        availability: publishedBrowseSet.availability,
        snapshot: publishedBrowseSet.snapshot,
        releaseIds: {
          bundle: publishedBrowseSet.releaseIds.bundle,
          taxonomy: publishedBrowseSet.releaseIds.taxonomy,
          availability: publishedBrowseSet.releaseIds.availability,
        },
      }
    )
    const logo = browseCategories
      .flatMap((category) => category.subcategories)
      .find((leaf) => leaf.id === "graphics-design.logo-design")
    expect(logo?.label).toBe("Published Logo Design")

    const skills = searchServiceSkillsFromBrowseReleaseSet(
      {
        bundle: publishedBrowseSet.bundle,
        taxonomy: publishedBrowseSet.taxonomy,
        availability: publishedBrowseSet.availability,
        snapshot: publishedBrowseSet.snapshot,
        releaseIds: {
          bundle: publishedBrowseSet.releaseIds.bundle,
          taxonomy: publishedBrowseSet.releaseIds.taxonomy,
          availability: publishedBrowseSet.releaseIds.availability,
        },
      },
      "logo",
      "en",
      { limit: 5 }
    )
    expect(skills.some((skill) => skill.label === "Published Logo Design Skill")).toBe(
      true
    )

    const accounting = publishedAvailability.entries.find(
      (entry) => entry.categoryKey === "business.accounting-bookkeeping"
    )
    expect(accounting?.proposedState).toBe("ENABLED")
  })

  it("keeps coming-soon leaves visible but not selectable in hierarchical projection", () => {
    const releaseSet = resolveServiceReleaseSetWithTrustedRuntime(
      "candidate-review",
      "test"
    )
    const nodes = projectHierarchicalServicesBrowseCategoriesFromReleaseSet(
      "en",
      {
        bundle: releaseSet.bundle,
        taxonomy: releaseSet.taxonomy,
        availability: releaseSet.availability,
        snapshot: releaseSet.snapshot,
        releaseIds: {
          bundle: releaseSet.releaseIds.bundle,
          taxonomy: releaseSet.releaseIds.taxonomy,
          availability: releaseSet.releaseIds.availability,
        },
      }
    )
    const accounting = nodes.find(
      (node) => node.key === "business.accounting-bookkeeping"
    )
    expect(accounting?.visible).toBe(true)
    expect(accounting?.selectable).toBe(false)
  })

  it("rejects candidate-review production resolution after R2 publication", () => {
    expect(() =>
      resolveServiceReleaseSetWithTrustedRuntime("candidate-review", "production")
    ).toThrow(TaxonomyReleaseUnavailableError)
    expect(() =>
      resolveServiceBrowseReleaseSetWithTrustedRuntime(
        "candidate-review",
        "production"
      )
    ).toThrow(TaxonomyReleaseUnavailableError)
  })

  it("rejects malformed bundle JSON missing components without TypeError", () => {
    expect(() =>
      validateServiceReleaseBundleData({
        data: {
          release: {
            id: "x",
            version: "1",
            status: "candidate",
            domain: "services",
          },
          components: undefined as unknown as never,
        },
        role: "review",
      })
    ).toThrow(ServiceReleaseManifestError)
  })

  it("rejects manifest entry metadata mutation and preserves original bytes on rename failure", async () => {
    const { writeManifestJsonAtomic } = await import(
      "../../../scripts/taxonomy/immutable-artifact-writer.mjs"
    )
    const tempDir = mkdtempSync(join(tmpdir(), "jnbk-manifest-history-"))
    const target = join(tempDir, "manifest.json")
    const existing = {
      schema: "service-release-bundle-manifest/v1",
      domain: "services",
      currentReviewBundleId: "bundle-a",
      bundles: [
        {
          id: "bundle-a",
          version: "1",
          status: "candidate",
          artifactPath: "data/taxonomy/services/releases/bundle-a.json",
          sha256: "a".repeat(64),
        },
      ],
    }
    const originalBytes = `${JSON.stringify(existing, null, 2)}\n`
    writeFileSync(target, originalBytes)
    expect(() =>
      writeManifestJsonAtomic(
        target,
        {
          ...existing,
          bundles: [
            {
              ...existing.bundles[0],
              version: "2",
            },
          ],
        },
        { "bundle-a": "a".repeat(64) }
      )
    ).toThrow(/version changed/)
    expect(readFileSync(target, "utf8")).toBe(originalBytes)

    expect(() =>
      writeManifestJsonAtomic(
        target,
        {
          ...existing,
          currentReviewBundleId: "bundle-b",
          bundles: [
            ...existing.bundles,
            {
              id: "bundle-b",
              version: "2",
              status: "candidate",
              artifactPath: "data/taxonomy/services/releases/bundle-b.json",
              sha256: "b".repeat(64),
            },
          ],
        },
        {
          "bundle-a": "a".repeat(64),
          "bundle-b": "b".repeat(64),
        },
        { simulateRenameFailure: true }
      )
    ).toThrow(/Simulated manifest rename failure/)
    expect(readFileSync(target, "utf8")).toBe(originalBytes)
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("keeps committed candidate artifact hashes unchanged", () => {
    expect(
      sha256(
        "data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json"
      )
    ).toBe(PRIOR_BUNDLE_COMPONENT_HASHES.taxonomy)
    expect(
      sha256(
        "data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-3.json"
      )
    ).toBe(PRIOR_BUNDLE_COMPONENT_HASHES.availability)
  })

  it("confirms no committed manifest entry has published status", () => {
    for (const entry of resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    ).manifest
      ? [resolveServiceReleaseBundle(currentServiceReleaseReviewBundleId).manifest]
      : []) {
      expect(entry.status).not.toBe("published")
    }
    const bundleArtifact = resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    )
    expect(bundleArtifact.data.release.status).toBe("candidate")
    expect(bundleArtifact.manifest.status).toBe("candidate")
  })
})
