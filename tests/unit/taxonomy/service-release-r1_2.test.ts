import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { TaxonomyReleaseUnavailableError } from "@/lib/taxonomy/access"
import {
  BRIEF_EDITORIAL_LATIN_ALLOWLIST,
  assertBriefArabicQualityClean,
  auditBriefArabicQuality,
  collectUniqueBriefTranslationUnits,
  validateFieldLatinTokens,
} from "@/lib/taxonomy/data/brief-arabic-quality"
import { validateEvidenceReferences } from "@/lib/taxonomy/data/evidence-reference-validation"
import { validateLaunchAvailabilityData } from "@/lib/taxonomy/data/launch-availability-validation"
import {
  STANDARD_DIGITAL_PROPOSED_ALLOWLIST,
  STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET,
  buildLaunchAvailabilityEntryForLeaf,
  resolveProposedAvailabilityState,
} from "@/lib/taxonomy/data/launch-availability-policy"
import {
  currentServiceLaunchAvailabilityReviewReleaseId,
  listLaunchAvailabilityEntries,
  listServiceLaunchAvailabilityManifest,
  resolveLaunchAvailabilityEntry,
  resolveServiceLaunchAvailabilityRelease,
} from "@/lib/taxonomy/data/service-launch-availability-registry"
import {
  ServiceReleaseManifestError,
  validateReleaseManifest,
  type ReleaseManifest,
} from "@/lib/taxonomy/data/service-release-manifest-validation"
import {
  listManifestPublishedBundleId,
  listManifestReviewBundleId,
  resolveServiceReleaseSet,
  resolveServiceReleaseSetWithTrustedRuntime,
} from "@/lib/taxonomy/internal/service-release-set-selection"
import { reviewServiceTaxonomyData as serviceTaxonomyData } from "@/tests/unit/taxonomy/services-review-fixtures"
import { resolveServiceBriefRelease } from "@/lib/taxonomy/data/service-brief-release-registry"

const PRIOR_AVAILABILITY_R1_1_SHA =
  "d6f8936fe97676b658bc0654370b82b44b2171f1655064b67f5c6eb53267b61f"

function sha256(path: string): string {
  return createHash("sha256")
    .update(readFileSync(path))
    .digest("hex")
}

describe("PR-RELEASES R1.2 technical review foundation", () => {
  it("keeps prior availability candidate hashes unchanged", () => {
    expect(
      sha256(
        "data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-2.json"
      )
    ).toBe(PRIOR_AVAILABILITY_R1_1_SHA)
  })

  it("uses a literal explicit ENABLED allowlist with 58 keys", () => {
    expect(STANDARD_DIGITAL_PROPOSED_ALLOWLIST).toHaveLength(58)
    expect(new Set(STANDARD_DIGITAL_PROPOSED_ALLOWLIST).size).toBe(58)
    for (const key of STANDARD_DIGITAL_PROPOSED_ALLOWLIST) {
      expect(STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET.has(key)).toBe(true)
    }
    const overlay = resolveServiceLaunchAvailabilityRelease(
      currentServiceLaunchAvailabilityReviewReleaseId
    ).data
    const enabledKeys = overlay.entries
      .filter((entry) => entry.proposedState === "ENABLED")
      .map((entry) => entry.categoryKey)
      .sort()
    expect(enabledKeys).toEqual([...STANDARD_DIGITAL_PROPOSED_ALLOWLIST].sort())
  })

  it("defaults unknown leaves to COMING_SOON with owner review required", () => {
    expect(resolveProposedAvailabilityState("unknown.future-leaf")).toBe(
      "COMING_SOON"
    )
    const entry = buildLaunchAvailabilityEntryForLeaf({
      key: "unknown.future-leaf",
      labels: { en: "Future Leaf", ar: "مستقبل" },
    })
    expect(entry).toMatchObject({
      proposedState: "COMING_SOON",
      selectableUnderState: false,
      ownerReviewRequired: true,
    })
  })

  it("cannot enable a new leaf via complement subtraction", () => {
    const leaves = serviceTaxonomyData.categories.filter(
      (category) => category.isLeaf
    )
    const hypotheticalNewLeaf = {
      key: "business.new-unlisted-service",
      labels: { en: "New Unlisted Service", ar: "خدمة جديدة" },
    }
    expect(STANDARD_DIGITAL_PROPOSED_ALLOWLIST_SET.has(hypotheticalNewLeaf.key)).toBe(
      false
    )
    const entry = buildLaunchAvailabilityEntryForLeaf(hypotheticalNewLeaf)
    expect(entry.proposedState).toBe("COMING_SOON")
    expect(leaves).toHaveLength(68)
  })

  it("keeps accounting bookkeeping not selectable", () => {
    expect(resolveLaunchAvailabilityEntry("business.accounting-bookkeeping")).toMatchObject({
      proposedState: "COMING_SOON",
      selectableUnderState: false,
      ownerReviewRequired: true,
    })
  })

  it("rejects regulated or unresolved entries being ENABLED", () => {
    const overlay = resolveServiceLaunchAvailabilityRelease(
      currentServiceLaunchAvailabilityReviewReleaseId
    ).data
    for (const entry of overlay.entries) {
      if (entry.regulatedRiskFlag) {
        expect(entry.proposedState).not.toBe("ENABLED")
        expect(entry.proposedState).not.toBe("ENABLED_SELF_DECLARED")
      }
      if (entry.policyClassification === "FAIL_CLOSED_PENDING_OWNER_REVIEW") {
        expect(entry.proposedState).toBe("COMING_SOON")
      }
    }
  })

  it("validates every availability evidence path and markdown anchor", () => {
    const sources = listLaunchAvailabilityEntries().map(
      (entry) => entry.evidenceSource
    )
    validateEvidenceReferences(sources)
    expect(
      sources.every((source) =>
        source.includes(
          "docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md"
        )
      )
    ).toBe(true)
  })

  it("lists all 68 rows in the owner review matrix document", () => {
    const markdown = readFileSync(
      "docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md",
      "utf8"
    )
    expect(markdown).toContain("## standard-digital-proposed-allowlist")
    expect(markdown).toContain('<a id="standard-digital-proposed-allowlist" />')
    const tableRows = markdown
      .split("\n")
      .filter((line) => line.startsWith("| ") && !line.includes("Category key"))
    expect(tableRows).toHaveLength(68)
  })

  it("resolves review selection through manifest-driven release set", () => {
    const bundleId = listManifestReviewBundleId()
    const releaseSet = resolveServiceReleaseSet("candidate-review")
    expect(releaseSet.releaseIds.bundle).toBe(bundleId)
    expect(releaseSet.releaseIds.availability).toBe(
      currentServiceLaunchAvailabilityReviewReleaseId
    )
  })

  it("fails closed for published-only in production when bundle resolution is unavailable", () => {
    expect(listManifestPublishedBundleId()).toBe(
      "service-release-bundle-published-vnext-2026-08-17"
    )
    expect(() =>
      resolveServiceReleaseSetWithTrustedRuntime("candidate-review", "production")
    ).toThrow(TaxonomyReleaseUnavailableError)
  })

  it("rejects candidate entries as currentPublishedReleaseId", () => {
    const manifest: ReleaseManifest = {
      schema: "service-taxonomy-release-manifest/v1",
      domain: "services",
      currentReviewReleaseId: "review",
      currentPublishedReleaseId: "review",
      releases: [
        {
          id: "review",
          version: "1",
          status: "candidate",
          artifactPath: "x",
          sha256: "a".repeat(64),
        },
      ],
    }
    expect(() =>
      validateReleaseManifest({
        manifest,
        expectedSchema: "service-taxonomy-release-manifest/v1",
        expectedDomain: "services",
        artifacts: [],
      })
    ).toThrow(/published release must have status=published/)
  })

  it("returns published data to published-only consumers in trusted runtimes", () => {
    const releaseSet = resolveServiceReleaseSet("published-only")
    expect(releaseSet.releaseIds.bundle).toBe(
      "service-release-bundle-published-vnext-2026-08-17"
    )
  })

  it("resolves consumers from manifests without hardcoded candidate IDs", () => {
    const releaseSet = resolveServiceReleaseSet("candidate-review")
    expect(releaseSet.releaseIds.brief).toBe(
      resolveServiceBriefRelease(releaseSet.releaseIds.brief).release.id
    )
    expect(releaseSet.releaseIds.availability).toBe(
      listServiceLaunchAvailabilityManifest()
        .find((entry) => entry.status === "candidate" && entry.version.endsWith(".3"))
        ?.id
    )
  })

  it("proves immutable writer identical rerun is safe and changed bytes are rejected", async () => {
    const { writeImmutableJson } = await import(
      "../../../scripts/taxonomy/immutable-artifact-writer.mjs"
    )
    const tempDir = mkdtempSync(join(tmpdir(), "jnbk-immutable-"))
    const target = join(tempDir, "artifact.json")
    const payload = { release: { id: "test" } }
    const first = writeImmutableJson(target, payload, { releaseId: "test" })
    const second = writeImmutableJson(target, payload, { releaseId: "test" })
    expect(first.wrote).toBe(true)
    expect(second.wrote).toBe(false)
    writeFileSync(target, '{"release":{"id":"changed"}}\n')
    expect(() =>
      writeImmutableJson(target, payload, { releaseId: "test" })
    ).toThrow(/Immutable artifact bytes differ/)
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("allows immutable writer changed content with a new release ID path", async () => {
    const { writeImmutableJson } = await import(
      "../../../scripts/taxonomy/immutable-artifact-writer.mjs"
    )
    const tempDir = mkdtempSync(join(tmpdir(), "jnbk-immutable-"))
    const firstPath = join(tempDir, "artifact-v1.json")
    const secondPath = join(tempDir, "artifact-v2.json")
    writeImmutableJson(firstPath, { release: { id: "v1" } }, { releaseId: "v1" })
    writeImmutableJson(secondPath, { release: { id: "v2" } }, { releaseId: "v2" })
    expect(readFileSync(firstPath, "utf8")).not.toEqual(
      readFileSync(secondPath, "utf8")
    )
    rmSync(tempDir, { recursive: true, force: true })
  })

  it("rejects arbitrary per-unit Latin tokens and accepts approved acronyms", () => {
    expect(() => validateFieldLatinTokens(["RandomWord"], "unit:test")).toThrow(
      /Unapproved Latin token/
    )
    expect(validateFieldLatinTokens(["SEO"], "unit:test")).toEqual(["SEO"])
    expect(BRIEF_EDITORIAL_LATIN_ALLOWLIST).toContain("SEO")
    const brief = resolveServiceBriefRelease(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    ).data
    assertBriefArabicQualityClean(
      auditBriefArabicQuality(collectUniqueBriefTranslationUnits(brief.categoryBriefSpecs))
    )
  })

  it("rejects malformed manifest fixtures for each required invariant", () => {
    const base: ReleaseManifest = {
      schema: "service-taxonomy-release-manifest/v1",
      domain: "services",
      currentReviewReleaseId: "a",
      releases: [
        {
          id: "a",
          version: "1",
          status: "candidate",
          artifactPath: "x",
          sha256: "g".repeat(64),
        },
      ],
    }
    expect(() =>
      validateReleaseManifest({
        manifest: { ...base, schema: "" },
        expectedSchema: "service-taxonomy-release-manifest/v1",
        expectedDomain: "services",
        artifacts: [],
      })
    ).toThrow(ServiceReleaseManifestError)
    expect(() =>
      validateReleaseManifest({
        manifest: {
          ...base,
          releases: [{ ...base.releases[0], sha256: "UPPERCASE" }],
        },
        expectedSchema: "service-taxonomy-release-manifest/v1",
        expectedDomain: "services",
        artifacts: [],
      })
    ).toThrow(/SHA-256/)
    expect(() =>
      validateLaunchAvailabilityData({
        data: {
          release: { id: "x", version: "1", status: "candidate" },
          entries: [],
        },
        expectedLeafKeys: ["a"],
      })
    ).toThrow(/cover 1 leaves, found 0/)
  })

  it("confirms published R2 releases exist alongside review releases", () => {
    const publishedAvailability = listServiceLaunchAvailabilityManifest().filter(
      (entry) => entry.status === "published"
    )
    expect(publishedAvailability).toHaveLength(1)
    for (const entry of publishedAvailability) {
      expect(sha256(entry.artifactPath)).toBe(entry.sha256)
    }
  })
})
