import { afterEach, describe, expect, it, vi } from "vitest"

import { createPublicBrowseAdapter } from "@/features/discovery-browse/adapter"
import { rejectClientTaxonomyAccessHint } from "@/features/discovery-browse/taxonomy-access"
import {
  projectBrowseSkillOptions,
  projectHierarchicalServicesBrowseCategories,
  projectServicesBrowseCategoriesForUi,
  resolveServicesBrowseTaxonomySelection,
  getServicesBrowseTaxonomyBreadcrumb,
} from "@/features/discovery-browse/services-taxonomy-projection"
import {
  getShopBrowseTaxonomyBreadcrumb,
  projectHierarchicalShopBrowseCategories,
  projectShopBrowseCategoriesForUi,
  resolveShopBrowseTaxonomySelection,
} from "@/features/discovery-browse/shop-taxonomy-projection"
import {
  assertReleaseAvailable,
  TaxonomyReleaseUnavailableError,
} from "@/lib/taxonomy/access"
import { reviewServiceTaxonomyData as serviceTaxonomyData } from "@/tests/unit/taxonomy/services-review-fixtures"
import type { TaxonomyAccessMode } from "@/lib/taxonomy/types"

afterEach(() => {
  vi.unstubAllEnvs()
})

function setNodeEnv(environment: string | undefined) {
  vi.stubEnv("NODE_ENV", environment)
}

function expectReleaseUnavailable(callback: () => unknown): void {
  expect(callback).toThrow(TaxonomyReleaseUnavailableError)
  expect(callback).toThrow(/unavailable/)
}

describe("raw browse projection release boundary", () => {
  it.each([
    "production",
    "staging",
    "preview",
    undefined,
    "",
    "unknown",
    "   ",
  ])(
    "rejects candidate-review projections in environment %j",
    (environment) => {
      setNodeEnv(environment)

      for (const project of [
        () => projectShopBrowseCategoriesForUi("en", "candidate-review"),
        () => projectHierarchicalShopBrowseCategories("en", "candidate-review"),
        () =>
          resolveShopBrowseTaxonomySelection(
            "candidate-review",
            "home-living",
            undefined
          ),
        () =>
          getShopBrowseTaxonomyBreadcrumb(
            "home-living",
            "en",
            "candidate-review"
          ),
        () => projectServicesBrowseCategoriesForUi("en", "candidate-review"),
        () =>
          projectHierarchicalServicesBrowseCategories("en", "candidate-review"),
        () =>
          resolveServicesBrowseTaxonomySelection(
            "candidate-review",
            "graphics-design",
            undefined
          ),
        () =>
          getServicesBrowseTaxonomyBreadcrumb(
            "graphics-design",
            "en",
            "candidate-review"
          ),
        () => projectBrowseSkillOptions("en", "candidate-review"),
      ]) {
        expectReleaseUnavailable(project)
      }
    }
  )

  it("allows candidate-review only in development/test and restores no hidden fallback", () => {
    for (const environment of ["development", "test"] as const) {
      setNodeEnv(environment)
      expect(
        projectShopBrowseCategoriesForUi("en", "candidate-review").length
      ).toBeGreaterThan(0)
      expect(
        projectServicesBrowseCategoriesForUi("en", "candidate-review").length
      ).toBeGreaterThan(0)
      expect(
        projectBrowseSkillOptions("en", "candidate-review").length
      ).toBeGreaterThan(0)
    }
  })

  it("fails closed for unknown access modes but resolves published-only services in test", () => {
    setNodeEnv("test")

    expectReleaseUnavailable(() =>
      projectShopBrowseCategoriesForUi("en", "published-only")
    )
    expect(
      projectBrowseSkillOptions("en", "published-only").length
    ).toBeGreaterThan(0)
    expect(
      projectServicesBrowseCategoriesForUi("en", "published-only").length
    ).toBeGreaterThan(0)
    expectReleaseUnavailable(() =>
      projectServicesBrowseCategoriesForUi(
        "en",
        "unknown-mode" as TaxonomyAccessMode
      )
    )
  })

  it("validates access mode and candidate environment before a published release", () => {
    const publishedRelease = {
      ...serviceTaxonomyData.release,
      status: "published" as const,
    }

    expect(() =>
      assertReleaseAvailable(
        publishedRelease,
        "unknown-mode" as TaxonomyAccessMode,
        "test"
      )
    ).toThrow(TaxonomyReleaseUnavailableError)
    expect(() =>
      assertReleaseAvailable(publishedRelease, "candidate-review", "staging")
    ).toThrow(TaxonomyReleaseUnavailableError)
    expect(() =>
      assertReleaseAvailable(publishedRelease, "published-only", "staging")
    ).not.toThrow()
  })

  it("distinguishes a legitimate empty skill result from a release error", () => {
    setNodeEnv("test")
    expect(
      projectBrowseSkillOptions("en", "candidate-review", {
        query: "zzzzzz-not-a-real-skill",
      })
    ).toEqual([])

    setNodeEnv("production")
    expectReleaseUnavailable(() =>
      projectBrowseSkillOptions("en", "candidate-review", {
        query: "zzzzzz-not-a-real-skill",
      })
    )
  })

  it("does not allow query or client access hints to select candidate mode", () => {
    setNodeEnv("production")
    expect(() => rejectClientTaxonomyAccessHint("candidate-review")).toThrow()
    expect(() => rejectClientTaxonomyAccessHint("published-only")).toThrow()

    const production = createPublicBrowseAdapter("production")
    expect(
      production.browseServices("en", {
        accessMode: "candidate-review",
        category: "graphics-design",
        skills: "candidate-review",
      }).categories.length
    ).toBeGreaterThan(0)
  })
})
