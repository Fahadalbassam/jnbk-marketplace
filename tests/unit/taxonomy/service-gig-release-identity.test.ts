import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import {
  reviewServiceBriefData as serviceBriefData,
  reviewServiceGigData as serviceGigData,
  reviewServiceTaxonomyData as serviceTaxonomyData,
} from "@/tests/unit/taxonomy/services-review-fixtures"
import {
  currentServiceGigReleaseId,
  listServiceGigReleaseManifest,
  resolveServiceGigRelease,
} from "@/lib/taxonomy/data/service-gig-release-registry"
import { composeServiceMetadataKeys } from "@/lib/taxonomy/service-metadata-composition"
import {
  resolveServiceBrief,
  resolveServiceGigWizard,
} from "@/lib/taxonomy/services"

const legacyCompatibilityPath =
  "data/taxonomy/services/service-gig-schema.candidate.v0.1.json"
const candidate1SourceCommit =
  "8258d174f975af3917ea2453d85ce8b96382cfa9"
const candidate1SourcePath = legacyCompatibilityPath
const candidate1ExpectedGitBlobSha =
  "c45c0ce52c0324d49561d1e639bf865c4c68e272"
const candidate2ExpectedGitBlobSha =
  "088e30a743c7f89811e377eb81d128254804deef"
const candidate1Path =
  "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-07-30.json"
const candidate2Path =
  "data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json"

function sha256(path: string): string {
  return createHash("sha256")
    .update(readFileSync(path))
    .digest("hex")
}

function gitBlobSha(bytes: Buffer): string {
  return createHash("sha1")
    .update(`blob ${bytes.byteLength}\0`)
    .update(bytes)
    .digest("hex")
}

describe("W2A T1.1A service gig release identity", () => {
  it("resolves both immutable candidate IDs independently", () => {
    const candidate1 = resolveServiceGigRelease(
      "service-gig-schema-legacy-candidate-2026-07-30"
    )
    const candidate2 = resolveServiceGigRelease(
      "service-gig-schema-legacy-candidate-2026-08-01"
    )

    expect(candidate1.release).toMatchObject({
      id: "service-gig-schema-legacy-candidate-2026-07-30",
      version: "0.1.0-candidate.1",
      status: "candidate",
    })
    expect(candidate2.release).toMatchObject({
      id: "service-gig-schema-legacy-candidate-2026-08-01",
      version: "0.1.0-candidate.2",
      status: "candidate",
    })
    expect(candidate1.release.id).not.toBe(candidate2.release.id)
    expect(candidate1.release.version).not.toBe(candidate2.release.version)
    expect(candidate1.data).not.toBe(candidate2.data)
    expect(Object.isFrozen(candidate1.data)).toBe(true)
  })

  it("preserves candidate.1 as the exact captured source Git blob", () => {
    const candidate1Bytes = readFileSync(candidate1Path)
    const candidate2Bytes = readFileSync(candidate2Path)
    const compatibilityBytes = readFileSync(legacyCompatibilityPath)

    expect({
      sourceCommit: candidate1SourceCommit,
      sourcePath: candidate1SourcePath,
      gitBlobSha: gitBlobSha(candidate1Bytes),
    }).toEqual({
      sourceCommit: "8258d174f975af3917ea2453d85ce8b96382cfa9",
      sourcePath: legacyCompatibilityPath,
      gitBlobSha: candidate1ExpectedGitBlobSha,
    })
    expect(gitBlobSha(candidate2Bytes)).toBe(candidate2ExpectedGitBlobSha)
    expect(gitBlobSha(compatibilityBytes)).toBe(candidate2ExpectedGitBlobSha)
  }, 30_000)

  it("keeps candidate.2 owner metadata and the compatibility copy aligned", () => {
    const candidate2 = resolveServiceGigRelease(
      "service-gig-schema-legacy-candidate-2026-08-01"
    )
    expect(candidate2.data.release).toMatchObject({
      id: "service-gig-schema-legacy-candidate-2026-08-01",
      version: "0.1.0-candidate.2",
      status: "candidate",
      generatedAt: "2026-08-01",
    })
    expect(readFileSync(candidate2Path)).toEqual(
      readFileSync(legacyCompatibilityPath)
    )
    expect(Object.isFrozen(candidate2.data)).toBe(true)
    expect(Object.isFrozen(candidate2.data.metadataFields)).toBe(true)
  }, 30_000)

  it("fails closed for an unknown release ID", () => {
    expect(() => resolveServiceGigRelease("service-gig-schema-unknown")).toThrow(
      "Unknown service gig schema release"
    )
  })

  it("matches every manifest hash and embedded release tuple", () => {
    for (const entry of listServiceGigReleaseManifest()) {
      expect(sha256(entry.artifactPath)).toBe(entry.sha256)
      expect(resolveServiceGigRelease(entry.id).release).toEqual({
        id: entry.id,
        version: entry.version,
        status: entry.status,
      })
    }
  })

  it("keeps the current services data on candidate.2 only", () => {
    expect(currentServiceGigReleaseId).toBe(
      "service-gig-schema-legacy-candidate-2026-08-01"
    )
    expect(serviceGigData.release.id).toBe(currentServiceGigReleaseId)
    const source = readFileSync(
      "lib/taxonomy/data/services-review-data.ts",
      "utf8"
    )
    expect(source).toContain("resolveServiceReleaseSet")
    expect(source).toContain("assertTrustedReviewRuntime")
    expect(source).not.toContain(candidate1Path)
  })

  it("does not expose history through the public barrel or browse registry", () => {
    expect(readFileSync("lib/taxonomy/index.ts", "utf8")).not.toContain(
      "service-gig-release-registry"
    )
    expect(readFileSync("lib/taxonomy/registry.ts", "utf8")).not.toContain(
      "service-gig-release-registry"
    )
  })

  it("reports explicit taxonomy and schema release refs in both locales", () => {
    for (const locale of ["en", "ar"] as const) {
      const gig = resolveServiceGigWizard(
        "graphics-design.ui-ux-design",
        locale,
        "candidate-review"
      )
      const brief = resolveServiceBrief(
        "graphics-design.ui-ux-design",
        locale,
        "candidate-review"
      )

      expect(gig.taxonomyRelease).toEqual({
        id: serviceTaxonomyData.release.id,
        version: serviceTaxonomyData.release.version,
        status: serviceTaxonomyData.release.status,
      })
      expect(gig.gigSchemaRelease).toEqual({
        id: serviceGigData.release.id,
        version: serviceGigData.release.version,
        status: serviceGigData.release.status,
      })
      expect(brief.taxonomyRelease).toEqual(gig.taxonomyRelease)
      expect(brief.briefSchemaRelease).toEqual({
        id: serviceBriefData.release.id,
        version: serviceBriefData.release.version,
        status: serviceBriefData.release.status,
      })
      expect(gig).not.toHaveProperty("releaseId")
      expect(gig).not.toHaveProperty("releaseStatus")
      expect(brief).not.toHaveProperty("releaseId")
      expect(brief).not.toHaveProperty("releaseStatus")
    }
  })
})

describe("W2A T1.1A metadata composition boundary", () => {
  const source = {
    categoryByKey: new Map([
      ["root", { key: "root", parentKey: null }],
      ["group", { key: "group", parentKey: "root" }],
      ["leaf", { key: "leaf", parentKey: "group" }],
    ]),
    categoryDefaultKeys: {
      root: ["root-default"],
      group: ["group-default"],
    },
    subcategoryAugmentKeys: {
      leaf: ["augment", "root-default"],
    },
  } as const

  it("composes synthetic three-level ancestry root-first with promotion", () => {
    const result = composeServiceMetadataKeys(
      "leaf",
      {
        metadata: {
          required: ["group-default", "required"],
          optional: ["optional", "augment"],
        },
      },
      source
    )

    expect(result).toEqual([
      { key: "root-default", required: false },
      { key: "group-default", required: true },
      { key: "required", required: true },
      { key: "optional", required: false },
      { key: "augment", required: false },
    ])
    expect(new Set(result.map((entry) => entry.key)).size).toBe(result.length)
  })

  it("fails closed on broken ancestry and cycles", () => {
    expect(() =>
      composeServiceMetadataKeys(
        "leaf",
        { metadata: { required: [], optional: [] } },
        {
          ...source,
          categoryByKey: new Map([
            ["leaf", { key: "leaf", parentKey: "missing" }],
          ]),
        }
      )
    ).toThrow("Broken service taxonomy ancestry")

    expect(() =>
      composeServiceMetadataKeys(
        "cycle-a",
        { metadata: { required: [], optional: [] } },
        {
          ...source,
          categoryByKey: new Map([
            ["cycle-a", { key: "cycle-a", parentKey: "cycle-b" }],
            ["cycle-b", { key: "cycle-b", parentKey: "cycle-a" }],
          ]),
        }
      )
    ).toThrow("Service taxonomy cycle detected")
  })

  it("keeps a valid repeated canonical key singular across composition stages", () => {
    const result = composeServiceMetadataKeys(
      "digital-marketing.social-media-marketing",
      serviceGigData.categorySpecs[
        "digital-marketing.social-media-marketing"
      ],
      {
        categoryByKey: new Map(
          serviceTaxonomyData.categories.map((category) => [
            category.key,
            category,
          ])
        ),
        categoryDefaultKeys: serviceGigData.categoryDefaultKeys,
        subcategoryAugmentKeys: serviceGigData.subcategoryAugmentKeys,
      }
    )
    const industryEntries = result.filter((entry) => entry.key === "industry")
    expect(industryEntries).toEqual([{ key: "industry", required: false }])
  })
})
