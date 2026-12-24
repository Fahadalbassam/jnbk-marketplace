import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import publishedTaxonomyJson from "@/data/taxonomy/services/releases/service-taxonomy-published-vnext-2026-08-17.json"
import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import {
  assertBriefArabicQualityClean,
  auditBriefArabicQuality,
  collectBriefTranslationUnits,
  collectUniqueBriefTranslationUnits,
} from "@/lib/taxonomy/data/brief-arabic-quality"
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
  currentServiceLaunchAvailabilityReviewReleaseId,
  listLaunchAvailabilityEntries,
  listServiceLaunchAvailabilityManifest,
  resolveLaunchAvailabilityEntry,
  resolveServiceLaunchAvailabilityRelease,
} from "@/lib/taxonomy/data/service-launch-availability-registry"
import { validateLaunchAvailabilityData } from "@/lib/taxonomy/data/launch-availability-validation"
import {
  buildReleaseRegistry,
  validateReleaseManifest,
  type ReleaseManifest,
} from "@/lib/taxonomy/data/service-release-manifest-validation"
import {
  currentServiceTaxonomyReviewReleaseId,
  listServiceTaxonomyReleaseManifest,
  resolveServiceTaxonomyRelease,
  type ServiceTaxonomyReleaseArtifact,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import { resolveServiceTaxonomyReviewHistoryRelease } from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import { resolveServiceBrowseReleaseSet } from "@/lib/taxonomy/data/service-browse-release-set-resolver"
import {
  resolveServiceBrief,
  resolveServiceGigWizard,
} from "@/lib/taxonomy/services"
import { validateCandidateTaxonomyData } from "@/lib/taxonomy/validation"

const PRIOR_BRIEF_ARABIC_SHA =
  "fda594a8c48b70f5d5335dde8bfe1ce31785371c1850fabb78662ce1a5b45434"
const PRIOR_AVAILABILITY_SHA =
  "25a37631bf998b42fac56f9df7014a764113946f369cd40978f3206006f09770"

function sha256(path: string): string {
  return createHash("sha256")
    .update(readFileSync(path))
    .digest("hex")
}

describe("PR-RELEASES R1.1 hardened release foundations", () => {
  it("keeps prior R1 immutable candidate artifact hashes unchanged", () => {
    expect(
      sha256(
        "data/taxonomy/services/releases/service-brief-schema-arabic-review-candidate-2026-08-05.json"
      )
    ).toBe(PRIOR_BRIEF_ARABIC_SHA)
    expect(
      sha256(
        "data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05.json"
      )
    ).toBe(PRIOR_AVAILABILITY_SHA)
  })

  it("selects current review artifacts through manifest-driven registries", () => {
    expect(currentServiceBriefReviewReleaseId).toBe(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    )
    expect(currentServiceLaunchAvailabilityReviewReleaseId).toBe(
      "service-launch-availability-review-candidate-2026-08-05-3"
    )
    expect(serviceBriefData).toBe(
      resolveServiceBriefRelease(currentServiceBriefReviewReleaseId).data
    )
    expect(serviceGigData).toBe(
      resolveServiceGigRelease(currentServiceGigReviewReleaseId).data
    )
    expect(serviceTaxonomyData).toBe(
      resolveServiceTaxonomyRelease(currentServiceTaxonomyReviewReleaseId).data
    )
    expect(resolveServiceBrowseReleaseSet("candidate-review").taxonomy).toBe(
      serviceTaxonomyData
    )
  })

  it(
    "proves compatibility copies match canonical release snapshots byte-for-byte",
    () => {
    const pairs = [
      [
        "data/taxonomy/services/service-taxonomy.candidate.v0.1.json",
        "data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json",
      ],
      [
        "data/taxonomy/services/service-brief-schema.candidate.v0.1.json",
        "data/taxonomy/services/releases/service-brief-schema-legacy-candidate-2026-07-30.json",
      ],
      [
        "data/taxonomy/services/service-gig-schema.candidate.v0.1.json",
        "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json",
      ],
    ] as const
    for (const [compat, canonical] of pairs) {
      expect(readFileSync(compat)).toEqual(readFileSync(canonical))
    }
  },
  15_000
  )

  it("passes editorial Arabic quality with zero deterministic findings", () => {
    const brief = resolveServiceBriefRelease(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    ).data
    const units = collectBriefTranslationUnits(brief.categoryBriefSpecs)
    expect(units).toHaveLength(1397)
    const unique = collectUniqueBriefTranslationUnits(brief.categoryBriefSpecs)
    expect(unique).toHaveLength(456)
    const report = auditBriefArabicQuality(unique)
    assertBriefArabicQualityClean(report)
  })

  it("rejects known prior machine-translation defects explicitly", () => {
    const prior = resolveServiceBriefRelease(
      "service-brief-schema-arabic-review-candidate-2026-08-05"
    ).data
    const priorUnique = collectUniqueBriefTranslationUnits(
      prior.categoryBriefSpecs
    )
    const report = auditBriefArabicQuality(priorUnique)
    expect(report.englishFallback.length + report.arabicEqualsEnglish.length).toBeGreaterThan(
      0
    )
    expect(
      collectBriefTranslationUnits(prior.categoryBriefSpecs).some(
        (unit) => unit.arLabel === "Logo النوع Preference"
      )
    ).toBe(true)
  })

  it("defaults availability to fail-closed COMING_SOON unless explicitly allowlisted", () => {
    const overlay = resolveServiceLaunchAvailabilityRelease(
      currentServiceLaunchAvailabilityReviewReleaseId
    ).data
    expect(
      overlay.entries.every((entry) => entry.ownerReviewRequired)
    ).toBe(true)
    expect(resolveLaunchAvailabilityEntry("business.accounting-bookkeeping")).toMatchObject({
      proposedState: "COMING_SOON",
      selectableUnderState: false,
      ownerReviewRequired: true,
    })
    expect(
      overlay.entries.filter((entry) => entry.proposedState === "ENABLED")
    ).toHaveLength(58)
    expect(
      overlay.entries.filter((entry) => entry.proposedState === "COMING_SOON")
    ).toHaveLength(10)
  })

  it("validates availability manifest entries and rejects unknown categories", () => {
    for (const entry of listServiceLaunchAvailabilityManifest()) {
      expect(sha256(entry.artifactPath)).toBe(entry.sha256)
    }
    expect(() => resolveLaunchAvailabilityEntry("unknown.category")).toThrow(
      "Unknown launch availability entry"
    )
  })

  it("rejects malformed manifest fixtures through pure validation", () => {
    const manifest: ReleaseManifest = {
      schema: "service-taxonomy-release-manifest/v1",
      domain: "services",
      currentReviewReleaseId: "a",
      releases: [
        {
          id: "a",
          version: "1",
          status: "candidate",
          artifactPath: "x",
          sha256: "a".repeat(64),
        },
        {
          id: "a",
          version: "1",
          status: "candidate",
          artifactPath: "z",
          sha256: "b".repeat(64),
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
    ).toThrow(/Duplicate release manifest ID/)
  })

  it("builds deterministic registry output that preserves manifest order", () => {
    const vnextTaxonomyData = resolveServiceTaxonomyReviewHistoryRelease(
      "service-taxonomy-vnext-structure-candidate-2026-08-06"
    ).data
    const vnextTaxonomyData2 = resolveServiceTaxonomyReviewHistoryRelease(
      "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
    ).data
    const shuffledManifest: ReleaseManifest = {
      schema: "service-taxonomy-release-manifest/v1",
      domain: "services",
      currentReviewReleaseId: "service-taxonomy-legacy-core-candidate-2026-07-30",
      releases: [...listServiceTaxonomyReleaseManifest()].reverse().map((entry) => ({
        ...entry,
      })),
    }
    const registry = buildReleaseRegistry<ServiceTaxonomyData, ServiceTaxonomyReleaseArtifact>({
      manifest: shuffledManifest,
      expectedSchema: "service-taxonomy-release-manifest/v1",
      expectedDomain: "services",
      unknownMessage: "unknown",
      artifacts: [
        {
          id: serviceTaxonomyData.release.id,
          data: serviceTaxonomyData,
        },
        {
          id: vnextTaxonomyData.release.id,
          data: vnextTaxonomyData,
        },
        {
          id: vnextTaxonomyData2.release.id,
          data: vnextTaxonomyData2,
        },
        {
          id: (publishedTaxonomyJson as ServiceTaxonomyData).release.id,
          data: publishedTaxonomyJson as ServiceTaxonomyData,
        },
      ],
      skipPublishedPointerValidation: false,
      toArtifact(entry, data: ServiceTaxonomyData) {
        return Object.freeze({
          release: Object.freeze({
            id: data.release.id,
            version: data.release.version,
            status: data.release.status,
          }),
          manifest: Object.freeze({ ...entry }),
          data,
        }) as ServiceTaxonomyReleaseArtifact
      },
    })
    expect(registry.manifestEntries.map((entry) => entry.id)).toEqual(
      shuffledManifest.releases.map((entry) => entry.id)
    )
  })

  it("denies published-only access and keeps translation-review flags open", () => {
    for (const release of [
      serviceTaxonomyData.release,
      serviceGigData.release,
      serviceBriefData.release,
    ]) {
      expect(() => assertReleaseAvailable(release, "published-only")).toThrow(
        /unavailable/
      )
    }
    const fields = Object.values(serviceBriefData.categoryBriefSpecs).flat()
    expect(fields.every((field) => field.translationReviewRequired)).toBe(true)
    expect(listServiceTaxonomyReleaseManifest().some((entry) => entry.status === "published")).toBe(
      true
    )
    expect(
      listServiceBriefReleaseManifest()
        .concat(listServiceGigReleaseManifest())
        .filter((entry) => entry.id.endsWith("-2026-07-30") || entry.id.endsWith("-2026-08-01") || entry.id.endsWith("-2026-08-05"))
        .every((entry) => entry.status !== "published")
    ).toBe(true)
  })

  it("resolves bilingual wizard output in candidate-review mode", () => {
    const brief = resolveServiceBrief(
      "graphics-design.logo-design",
      "ar",
      "candidate-review"
    )
    expect(brief.briefSchemaRelease.id).toBe(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    )
    expect(brief.fields.some((field) => /[\u0600-\u06FF]/.test(field.label))).toBe(
      true
    )
    expect(
      resolveServiceGigWizard("graphics-design.logo-design", "en", "candidate-review")
        .gigSchemaRelease.status
    ).toBe("candidate")
  })

  it("keeps taxonomy composition valid with no orphan keys", () => {
    expect(validateCandidateTaxonomyData()).toEqual([])
    const leaves = serviceTaxonomyData.categories
      .filter((category) => category.isLeaf)
      .map((category) => category.key)
    validateLaunchAvailabilityData({
      data: resolveServiceLaunchAvailabilityRelease(
        currentServiceLaunchAvailabilityReviewReleaseId
      ).data,
      expectedLeafKeys: leaves,
      requireOwnerReview: true,
    })
    expect(listLaunchAvailabilityEntries()).toHaveLength(leaves.length)
  })
})
