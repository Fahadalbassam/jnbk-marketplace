import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, it, vi } from "vitest"

import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import { projectServicesBrowseCategoriesForUi } from "@/features/discovery-browse/services-taxonomy-projection"
import { resolveServiceBrowseReleaseSet, resolveServiceBrowseReleaseSetWithTrustedRuntime } from "@/lib/taxonomy/internal/service-browse-release-set-selection"
import {
  validateReleaseManifest,
  type ReleaseManifest,
} from "@/lib/taxonomy/data/service-release-manifest-validation"
import {
  validateBundleComponentCompatibility,
  validateServiceReleaseBundleData,
} from "@/lib/taxonomy/data/service-release-bundle-validation"
import { validateEvidenceReferences } from "@/lib/taxonomy/data/evidence-reference-validation"
import {
  assertSelectableForNewGig,
  getAvailabilityEntryForCategory,
} from "@/lib/taxonomy/data/launch-availability-evaluation"
import {
  currentServiceReleaseReviewBundleId,
  listServiceReleaseBundleManifest,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import {
  buildValidatedServiceReleaseSet,
} from "@/lib/taxonomy/data/service-release-set-build"
import {
  resolveServiceReleaseSet,
  resolveServiceReleaseSetWithTrustedRuntime,
} from "@/lib/taxonomy/internal/service-release-set-selection"
import { testDomainManifestAuthority } from "@/tests/unit/taxonomy/service-release-test-helpers"
import type {
  ServiceGigData,
} from "@/lib/taxonomy/data/service-release-types"
import {
  inspectServiceCategoryForReview,
  resolveServiceGigWizard,
  resolveServiceGigWizardForReviewInspection,
} from "@/lib/taxonomy/services"
import { searchServiceSkills } from "@/lib/taxonomy/service-skill-search"
import { reviewServiceTaxonomyData } from "@/tests/unit/taxonomy/services-review-fixtures"
import { buildSyntheticPublishedReleaseContext } from "@/tests/unit/taxonomy/synthetic-published-release-fixtures"

const PRIOR_BUNDLE_COMPONENT_HASHES = {
  taxonomy: "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14",
  availability: "d4a7d73b791d09e47b50435a282bd27c896e7d3fb76b9e05b65e02c08890d6cd",
} as const

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

describe("PR-RELEASES R1.3 runtime and bundle foundation", () => {
  it("rejects forced test candidate selection in production-importable modules", () => {
    for (const path of [
      "lib/taxonomy/data/services-data.ts",
      "lib/taxonomy/data/index.ts",
      "lib/taxonomy/data/service-release-set-resolver.ts",
      "lib/taxonomy/services.ts",
    ]) {
      const source = readFileSync(path, "utf8")
      expect(source).not.toMatch(
        /resolveServiceReleaseSet\(\s*["']candidate-review["']\s*,\s*["']test["']\s*\)/
      )
    }
  })

  it("resolves the exact review bundle in development/test", () => {
    const releaseSet = resolveServiceReleaseSet("candidate-review")
    expect(releaseSet.releaseIds.bundle).toBe(
      currentServiceReleaseReviewBundleId
    )
    expect(releaseSet.releaseIds.bundle).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
  })

  it("rejects candidate-review in production runtime", () => {
    expect(() =>
      resolveServiceReleaseSetWithTrustedRuntime("candidate-review", "production")
    ).toThrow(TaxonomyReleaseUnavailableError)
  })

  it("rejects candidate-review in production even after R2 publication", () => {
    expect(() =>
      resolveServiceReleaseSetWithTrustedRuntime("candidate-review", "production")
    ).toThrow(TaxonomyReleaseUnavailableError)
  })

  it("blocks coming-soon categories for new Gig creation", () => {
    expect(() =>
      resolveServiceGigWizard(
        "business.accounting-bookkeeping",
        "en",
        "candidate-review"
      )
    ).toThrow(/not selectable for new Gig/)
  })

  it("allows explicit review inspection for coming-soon categories in development/test", () => {
    const inspection = inspectServiceCategoryForReview(
      "business.accounting-bookkeeping",
      "en"
    )
    expect(inspection.availability.state).toBe("COMING_SOON")
    expect(inspection.availability.selectableForNewGig).toBe(false)
  })

  it("resolves enabled categories for new Gig creation", () => {
    const wizard = resolveServiceGigWizard(
      "graphics-design.logo-design",
      "en",
      "candidate-review"
    )
    expect(wizard.gigSchemaRelease.id).toBe(
      resolveServiceReleaseSet("candidate-review").releaseIds.gig
    )
  })

  it("proves taxonomy selectable cannot override availability", () => {
    const releaseSet = resolveServiceReleaseSet("candidate-review")
    const leaf = releaseSet.taxonomy.categories.find(
      (category) => category.key === "business.accounting-bookkeeping"
    )
    expect(leaf?.selectable).toBe(true)
    const entry = getAvailabilityEntryForCategory(
      releaseSet.availability.entries,
      "business.accounting-bookkeeping"
    )
    expect(() => assertSelectableForNewGig(entry, entry.categoryKey)).toThrow()
  })

  it("validates availability evidence links in tests without runtime registry fs access", () => {
    const releaseSet = resolveServiceReleaseSet("candidate-review")
    validateEvidenceReferences(
      releaseSet.availability.entries.map((entry) => entry.evidenceSource)
    )
  })

  it("keeps browse and skill search on the narrow browse release resolver", () => {
    const browseSet = resolveServiceBrowseReleaseSet("candidate-review")
    const categories = projectServicesBrowseCategoriesForUi(
      "en",
      "candidate-review"
    )
    expect(categories.length).toBeGreaterThan(0)
    const accounting = categories
      .flatMap((category) => category.subcategories)
      .find((leaf) => leaf.id === "business.accounting-bookkeeping")
    expect(accounting?.selectable).toBe(false)
    expect(
      searchServiceSkills("logo", "en", {
        accessMode: "candidate-review",
        limit: 5,
      }).length
    ).toBeGreaterThan(0)
    expect(browseSet.releaseIds.taxonomy).toBe(
      reviewServiceTaxonomyData.release.id
    )
  })

  it("rejects mixed synthetic published bundle components", () => {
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
    } as ServiceGigData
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
        domainManifestAuthority: testDomainManifestAuthority,
      })
    ).toThrow()
  })

  it("proves cross-release contamination is impossible in wizard output IDs", () => {
    const reviewWizard = resolveServiceGigWizard(
      "graphics-design.logo-design",
      "en",
      "candidate-review"
    )
    const releaseSet = resolveServiceReleaseSet("candidate-review")
    expect(reviewWizard.taxonomyRelease.id).toBe(releaseSet.releaseIds.taxonomy)
    expect(reviewWizard.gigSchemaRelease.id).toBe(releaseSet.releaseIds.gig)
  })

  it("keeps prior component artifact hashes unchanged", () => {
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

  it("verifies bundle manifest SHA entries including published R2 bundle", () => {
    for (const entry of listServiceReleaseBundleManifest()) {
      expect(sha256(entry.artifactPath)).toBe(entry.sha256)
    }
    expect(
      listServiceReleaseBundleManifest().some((entry) => entry.status === "published")
    ).toBe(true)
  })

  it("rejects legacy currentReleaseId in manifest validation", () => {
    const base: ReleaseManifest = {
      schema: "service-taxonomy-release-manifest/v1",
      domain: "services",
      currentReviewReleaseId: "service-taxonomy-legacy-core-candidate-2026-07-30",
      releases: [
        {
          id: "service-taxonomy-legacy-core-candidate-2026-07-30",
          version: "0.1.0-candidate.1",
          status: "candidate",
          artifactPath:
            "data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json",
          sha256: PRIOR_BUNDLE_COMPONENT_HASHES.taxonomy,
        },
      ],
    }
    expect(() =>
      validateReleaseManifest({
        manifest: {
          ...base,
          currentReleaseId: "legacy",
        } as ReleaseManifest,
        expectedSchema: "service-taxonomy-release-manifest/v1",
        expectedDomain: "services",
        artifacts: [],
      })
    ).toThrow(/Unknown release manifest key: currentReleaseId/)
  })

  it("rejects bundle component hash mismatches during compatibility validation", () => {
    const bundleArtifact = resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    )
    const bundle = bundleArtifact.data
    expect(() =>
      validateBundleComponentCompatibility({
        bundle: {
          ...bundle,
          components: {
            ...bundle.components,
            taxonomy: {
              ...bundle.components.taxonomy,
              sha256: "f".repeat(64),
            },
          },
        },
        domainManifestEntries: {
          taxonomy: [
            {
              id: bundle.components.taxonomy.id,
              version: bundle.components.taxonomy.version,
              status: bundle.components.taxonomy.status,
              artifactPath: bundle.components.taxonomy.artifactPath,
              sha256: bundle.components.taxonomy.sha256,
            },
          ],
          gigSchema: [],
          briefSchema: [],
          availability: [],
        },
      })
    ).toThrow(/metadata mismatch/)
  })

  it("rejects missing bundle components during compatibility validation", () => {
    const bundle = resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    ).data
    expect(() =>
      validateBundleComponentCompatibility({
        bundle,
        domainManifestEntries: {
          taxonomy: [],
          gigSchema: [],
          briefSchema: [],
          availability: [],
        },
      })
    ).toThrow(/absent from domain manifest/)
  })

  it("rejects candidate bundle status when simulating published-only validation", () => {
    const bundle = resolveServiceReleaseBundle(
      currentServiceReleaseReviewBundleId
    ).data
    expect(() =>
      validateServiceReleaseBundleData({
        data: bundle,
        role: "published",
      })
    ).toThrow(/Published-selected bundle must have published status/)
  })

  it("rejects manifest review-bundle rollback in immutable writer", async () => {
    const { writeManifestJsonAtomic } = await import(
      "../../../scripts/taxonomy/immutable-artifact-writer.mjs"
    )
    const tempDir = mkdtempSync(join(tmpdir(), "jnbk-rollback-"))
    const target = join(tempDir, "manifest.json")
    const existing = {
      schema: "service-release-bundle-manifest/v1",
      domain: "services",
      currentReviewBundleId: "bundle-b",
      bundles: [
        {
          id: "bundle-a",
          version: "1",
          status: "candidate",
          artifactPath: "a.json",
          sha256: "a".repeat(64),
        },
        {
          id: "bundle-b",
          version: "2",
          status: "candidate",
          artifactPath: "b.json",
          sha256: "b".repeat(64),
        },
      ],
    }
    writeFileSync(target, `${JSON.stringify(existing, null, 2)}\n`)
    expect(() =>
      writeManifestJsonAtomic(
        target,
        {
          ...existing,
          currentReviewBundleId: "bundle-a",
        },
        {
          "bundle-a": "a".repeat(64),
          "bundle-b": "b".repeat(64),
        },
        { selectionKey: "currentReviewBundleId" }
      )
    ).toThrow(/rollback/)
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("rejects removal of later manifest entries in immutable writer", async () => {
    const { writeManifestJsonAtomic } = await import(
      "../../../scripts/taxonomy/immutable-artifact-writer.mjs"
    )
    const tempDir = mkdtempSync(join(tmpdir(), "jnbk-remove-"))
    const target = join(tempDir, "manifest.json")
    const existing = {
      schema: "x",
      domain: "services",
      currentReviewBundleId: "bundle-b",
      bundles: [
        {
          id: "bundle-a",
          version: "1",
          status: "candidate",
          artifactPath: "a.json",
          sha256: "a".repeat(64),
        },
        {
          id: "bundle-b",
          version: "2",
          status: "candidate",
          artifactPath: "b.json",
          sha256: "b".repeat(64),
        },
      ],
    }
    writeFileSync(target, `${JSON.stringify(existing, null, 2)}\n`)
    expect(() =>
      writeManifestJsonAtomic(
        target,
        {
          ...existing,
          bundles: [existing.bundles[0]],
        },
        {
          "bundle-a": "a".repeat(64),
        },
        { selectionKey: "currentReviewBundleId" }
      )
    ).toThrow(/later manifest entry removed|existing entry order changed/)
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("resolves published-only browse projection in trusted test runtime after R2", () => {
    const browseSet = resolveServiceBrowseReleaseSetWithTrustedRuntime(
      "published-only",
      "test"
    )
    expect(browseSet.releaseIds.bundle).toBe(
      "service-release-bundle-published-vnext-2026-08-17"
    )
  })

  it("rejects review inspection wizard resolution in production runtime", () => {
    vi.stubEnv("NODE_ENV", "production")
    try {
      expect(() =>
        resolveServiceGigWizardForReviewInspection(
          "business.accounting-bookkeeping",
          "en"
        )
      ).toThrow(TaxonomyReleaseUnavailableError)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("proves immutable manifest writer rejects incomplete hash maps", async () => {
    const { writeManifestJsonAtomic } = await import(
      "../../../scripts/taxonomy/immutable-artifact-writer.mjs"
    )
    const tempDir = mkdtempSync(join(tmpdir(), "jnbk-manifest-"))
    const target = join(tempDir, "manifest.json")
    expect(() =>
      writeManifestJsonAtomic(
        target,
        {
          schema: "x",
          domain: "services",
          currentReviewBundleId: "a",
          bundles: [
            {
              id: "a",
              version: "1",
              status: "candidate",
              artifactPath: "x.json",
              sha256: "a".repeat(64),
            },
          ],
        },
        {}
      )
    ).toThrow(/missing verified hash/)
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("proves immutable copy rejects differing bytes", async () => {
    const { writeImmutableJson } = await import(
      "../../../scripts/taxonomy/immutable-artifact-writer.mjs"
    )
    const tempDir = mkdtempSync(join(tmpdir(), "jnbk-copy-"))
    const target = join(tempDir, "artifact.json")
    writeImmutableJson(target, { id: "v1" }, { releaseId: "v1" })
    writeFileSync(target, '{"id":"changed"}\n')
    expect(() =>
      writeImmutableJson(target, { id: "v1" }, { releaseId: "v1" })
    ).toThrow(/Immutable artifact bytes differ/)
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("keeps runtime availability registry free of filesystem evidence validation", () => {
    const source = readFileSync(
      "lib/taxonomy/data/service-launch-availability-registry.ts",
      "utf8"
    )
    expect(source).not.toContain("validateEvidenceReferences")
    expect(source).not.toContain("node:fs")
  })
})
