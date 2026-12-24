import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import { assertReleaseAvailable } from "@/lib/taxonomy/access"
import taxonomyManifestJson from "@/data/taxonomy/services/service-taxonomy.release-manifest.json"
import bundleManifestJson from "@/data/taxonomy/services/service-release-bundle.release-manifest.json"
import {
  currentServiceReleaseReviewBundleId,
  resolveServiceReleaseBundle,
} from "@/lib/taxonomy/data/service-release-bundle-registry"
import { validateServiceTaxonomyManifestArtifactIntegrity } from "@/lib/taxonomy/data/service-taxonomy-manifest-integrity"
import {
  isKeyChangingRenameMapping,
  ServiceTaxonomyMigrationValidationError,
  validateServiceTaxonomyCandidateMigration,
} from "@/lib/taxonomy/data/service-taxonomy-migration-validation"
import {
  currentServiceTaxonomyReviewReleaseId,
  listServiceTaxonomyReleaseManifest,
  resolveServiceTaxonomyRelease,
} from "@/lib/taxonomy/data/service-taxonomy-release-registry"
import {
  resolveServiceTaxonomyReviewHistoryRelease,
} from "@/lib/taxonomy/internal/service-taxonomy-review-history-registry"
import { resolveServiceReleaseSet } from "@/lib/taxonomy/internal/service-release-set-selection"
import { categoryIndex } from "@/lib/taxonomy/tree"
import {
  collectImportClosure,
  formatClosureViolations,
  pathsMatching,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"
import type { ServiceTaxonomyData } from "@/lib/taxonomy/data/service-release-types"
import {
  writeImmutableJson,
  writeManifestJsonAtomic,
} from "../../../scripts/taxonomy/immutable-artifact-writer.mjs"

const CANDIDATE1_RELEASE_ID = "service-taxonomy-vnext-structure-candidate-2026-08-06"
const CANDIDATE2_RELEASE_ID =
  "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const LEGACY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"
const CANDIDATE1_PATH = `data/taxonomy/services/releases/${CANDIDATE1_RELEASE_ID}.json`
const CANDIDATE2_PATH = `data/taxonomy/services/releases/${CANDIDATE2_RELEASE_ID}.json`
const LEGACY_PATH = `data/taxonomy/services/releases/${LEGACY_RELEASE_ID}.json`
const LEGACY_SHA =
  "eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14"
const CANDIDATE1_SHA =
  "38c817d522d04d45b5c05a59b7afa75532375352c6dd5ff0323f68d0bc55ad53"
const CANDIDATE2_SHA =
  "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6"
const BUNDLE_SHA =
  "12eafacd6eee96d8032c5723c3aadd4624f2b9c052be93b983f8c6d7c49874ba"

const KEY_CHANGING_RENAMES = [
  ["data.machine-learning", "data.machine-learning-ai"],
  ["graphics-design.brand-style-guides", "graphics-design.brand-identity-guidelines"],
  ["music-audio.jingles-intros", "music-audio.jingles-sonic-branding"],
  ["programming-tech.mobile-apps", "programming-tech.mobile-app-development"],
  [
    "tutoring-education.academic-help",
    "tutoring-education.academic-skills-research-methods",
  ],
  ["tutoring-education.career-guidance", "tutoring-education.career-coaching"],
  ["tutoring-education.language-learning", "tutoring-education.language-instruction"],
  [
    "tutoring-education.programming-tutoring",
    "tutoring-education.coding-instruction",
  ],
  ["tutoring-education.tutoring", "tutoring-education.subject-tutoring"],
  ["writing-translation.cv-resume-cover", "writing-translation.career-documents"],
  [
    "writing-translation.research-summaries",
    "writing-translation.research-editing-summaries",
  ],
] as const

type MalformedTaxonomyFixture = ServiceTaxonomyData & {
  categoryMigration?: {
    sourceReleaseId: string
    targetReleaseId: string
    mappings: Array<Record<string, unknown>>
    summary: Record<string, unknown>
  }
  skillBridgeReview?: Record<string, unknown>
}

function cloneMalformedFixture(
  data: ServiceTaxonomyData
): MalformedTaxonomyFixture {
  return JSON.parse(JSON.stringify(data)) as MalformedTaxonomyFixture
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function listLibTaxonomySources(): string[] {
  const root = join(process.cwd(), "lib/taxonomy")
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (/\.(ts|tsx|mjs)$/.test(entry.name)) {
        files.push(full)
      }
    }
  }
  walk(root)
  return files
}

function expectNoMatchingPaths(
  closure: ReturnType<typeof collectImportClosure>,
  predicate: (normalizedLowercasePath: string) => boolean
): void {
  const matches = pathsMatching(closure, predicate)
  expect(matches, formatClosureViolations(closure, matches)).toEqual([])
}

describe("VNX1-B1.1 vnext structure candidate closeout", () => {
  const candidate2 = resolveServiceTaxonomyReviewHistoryRelease(
    CANDIDATE2_RELEASE_ID
  ).data
  const candidate1 = resolveServiceTaxonomyReviewHistoryRelease(
    CANDIDATE1_RELEASE_ID
  ).data
  const legacy = resolveServiceTaxonomyRelease(LEGACY_RELEASE_ID).data
  const categoryByKey = categoryIndex(candidate2.categories)

  it("pins candidate.1 bytes and candidate.2 exact counts", () => {
    expect(sha256(CANDIDATE1_PATH)).toBe(CANDIDATE1_SHA)
    expect(sha256(CANDIDATE2_PATH)).toBe(CANDIDATE2_SHA)
    expect(candidate2.categories).toHaveLength(198)
    expect(candidate2.categories.filter((item) => item.nodeType === "root")).toHaveLength(14)
    expect(candidate2.categories.filter((item) => item.nodeType === "group")).toHaveLength(48)
    expect(candidate2.categories.filter((item) => item.isLeaf)).toHaveLength(136)
    expect(Math.max(...candidate2.categories.map((item) => item.depth))).toBe(2)
  })

  it("keeps candidate.2 migration completeness and typed metadata", () => {
    const migration = candidate2.categoryMigration
    expect(migration?.sourceReleaseId).toBe(LEGACY_RELEASE_ID)
    expect(migration?.targetReleaseId).toBe(CANDIDATE2_RELEASE_ID)
    expect(migration?.mappings).toHaveLength(78)
    expect(migration?.summary.leafSourceCount).toBe(68)
    expect(migration?.summary.leafMappedCount).toBe(68)
    expect(migration?.summary.unmappedCount).toBe(0)
    expect(migration?.summary.actionCounts.RENAME).toBe(14)
    expect(migration?.summary.actionCounts.SPLIT).toBe(5)

    const fromKeys = migration!.mappings.map((item) => item.fromKey)
    expect(new Set(fromKeys).size).toBe(78)

    const legacyLeaves = legacy.categories.filter((item) => item.isLeaf)
    for (const leaf of legacyLeaves) {
      const mapping = migration!.mappings.find((item) => item.fromKey === leaf.key)
      expect(mapping).toBeDefined()
      expect(mapping!.rationale.trim().length).toBeGreaterThan(0)
      expect(mapping!.aliasPolicy.trim().length).toBeGreaterThan(0)
      for (const targetKey of mapping!.toKeys) {
        expect(categoryByKey.get(targetKey)).toBeDefined()
      }
    }
  })

  it("preserves legacy aliases for every key-changing RENAME mapping", () => {
    const renameMappings = candidate2.categoryMigration!.mappings.filter(
      (mapping) => mapping.action === "RENAME"
    )
    expect(renameMappings).toHaveLength(14)

    const keyChanging = renameMappings.filter(isKeyChangingRenameMapping)
    expect(keyChanging).toHaveLength(KEY_CHANGING_RENAMES.length)

    for (const [fromKey, toKey] of KEY_CHANGING_RENAMES) {
      const mapping = renameMappings.find((item) => item.fromKey === fromKey)
      expect(mapping?.toKeys).toEqual([toKey])
      expect(mapping?.legacyAliases).toContain(fromKey)
    }

    const machineLearning = candidate2.categoryMigration!.mappings.find(
      (item) => item.fromKey === "data.machine-learning"
    )
    expect(machineLearning?.toKeys).toEqual(["data.machine-learning-ai"])
    expect(machineLearning?.legacyAliases).toEqual(["data.machine-learning"])
  })

  it("keeps SPLIT mappings review-required and bridges 700 skills", () => {
    const splitMappings = candidate2.categoryMigration!.mappings.filter(
      (item) => item.action === "SPLIT"
    )
    expect(splitMappings).toHaveLength(5)
    for (const split of splitMappings) {
      expect(split.reviewRequired).toBe(true)
      expect(split.legacyAliases).toContain(split.fromKey)
    }

    expect(candidate2.skills).toHaveLength(700)
    expect(candidate2.skillBridgeReview?.splitBridgeReviews).toHaveLength(157)
    for (const review of candidate2.skillBridgeReview?.splitBridgeReviews ?? []) {
      expect(review.reviewRequired).toBe(true)
      expect(review.note.trim().length).toBeGreaterThan(0)
    }
  })

  it("records semantic curation incomplete and Arabic label collisions", () => {
    expect(candidate2.semanticSkillCurationStatus).toBe("incomplete")
    expect(candidate2.release.semanticSkillCurationStatus).toBe("incomplete")
    expect(candidate2.skillBridgeReview?.semanticCurationStatus).toBe("incomplete")
    const collisions = candidate2.skillBridgeReview?.arabicLabelCollisions ?? []
    expect(collisions).toHaveLength(2)
    const collisionIds = collisions.flatMap((item) => item.skillIds)
    expect(collisionIds).toContain("skill_linkedin-profile")
    expect(collisionIds).toContain("skill_linkedin-optimization")
    expect(collisionIds).toContain("skill_sfx")
    expect(collisionIds).toContain("skill_sound-effects")
  })

  it("keeps candidate.1 immutable while manifest lists all history", () => {
    expect(sha256(LEGACY_PATH)).toBe(LEGACY_SHA)
    validateServiceTaxonomyManifestArtifactIntegrity()
    for (const entry of listServiceTaxonomyReleaseManifest()) {
      expect(sha256(entry.artifactPath)).toBe(entry.sha256)
    }
    const candidate1Entry = listServiceTaxonomyReleaseManifest().find(
      (entry) => entry.id === CANDIDATE1_RELEASE_ID
    )
    expect(candidate1Entry?.version).toBe("0.2.0-candidate.1")
    const candidate2Entry = listServiceTaxonomyReleaseManifest().find(
      (entry) => entry.id === CANDIDATE2_RELEASE_ID
    )
    expect(candidate2Entry?.version).toBe("0.2.0-candidate.2")
    expect(candidate1.categoryMigration?.mappings.find(
      (item) => item.fromKey === "data.machine-learning"
    )?.legacyAliases).toEqual([])
  })

  it("keeps current review taxonomy pointer and bundle unchanged", () => {
    expect(currentServiceTaxonomyReviewReleaseId).toBe(LEGACY_RELEASE_ID)
    expect(taxonomyManifestJson.currentReviewReleaseId).toBe(LEGACY_RELEASE_ID)
    expect(taxonomyManifestJson.currentPublishedReleaseId).toBe(
      "service-taxonomy-published-vnext-2026-08-17"
    )
    expect(bundleManifestJson.currentReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    expect(currentServiceReleaseReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    expect(
      sha256(
        "data/taxonomy/services/releases/service-release-bundle-review-candidate-2026-08-06.json"
      )
    ).toBe(BUNDLE_SHA)
    const releaseSet = resolveServiceReleaseSet("candidate-review")
    expect(releaseSet.releaseIds.taxonomy).toBe(LEGACY_RELEASE_ID)
    const bundle = resolveServiceReleaseBundle(currentServiceReleaseReviewBundleId)
    expect(bundle.data.components.taxonomy.id).toBe(LEGACY_RELEASE_ID)
  })

  it("denies normal runtime resolution for candidate.2", () => {
    expect(() => resolveServiceTaxonomyRelease(CANDIDATE2_RELEASE_ID)).toThrow(
      /Unknown service taxonomy release/
    )
    expect(() => resolveServiceTaxonomyRelease(CANDIDATE1_RELEASE_ID)).toThrow(
      /Unknown service taxonomy release/
    )
  })

  it("allows review resolver in development/test and rejects production", () => {
    const release = resolveServiceTaxonomyReviewHistoryRelease(
      CANDIDATE2_RELEASE_ID,
      "candidate-review",
      "test"
    ).release
    expect(release.id).toBe(CANDIDATE2_RELEASE_ID)
    expect(() =>
      resolveServiceTaxonomyReviewHistoryRelease(
        CANDIDATE2_RELEASE_ID,
        "candidate-review",
        "production"
      )
    ).toThrow(/unavailable/)
    expect(() =>
      assertReleaseAvailable(release, "published-only", "test")
    ).toThrow(/unavailable/)
  })

  it("rejects malformed migration metadata at the review boundary", () => {
    const base = cloneMalformedFixture(candidate2)
    const malformedCases = [
      {
        label: "unknown migration action",
        mutate: (data: MalformedTaxonomyFixture) => {
          const mappings = [...(data.categoryMigration?.mappings ?? [])]
          mappings[0] = { ...mappings[0], action: "UNKNOWN" as never }
          data.categoryMigration = {
            ...data.categoryMigration!,
            mappings,
          }
        },
      },
      {
        label: "missing rationale",
        mutate: (data: MalformedTaxonomyFixture) => {
          const mappings = [...(data.categoryMigration?.mappings ?? [])]
          mappings[0] = { ...mappings[0], rationale: "" }
          data.categoryMigration = {
            ...data.categoryMigration!,
            mappings,
          }
        },
      },
      {
        label: "missing alias policy",
        mutate: (data: MalformedTaxonomyFixture) => {
          const mappings = [...(data.categoryMigration?.mappings ?? [])]
          mappings[0] = { ...mappings[0], aliasPolicy: "" }
          data.categoryMigration = {
            ...data.categoryMigration!,
            mappings,
          }
        },
      },
      {
        label: "key-changing rename without alias",
        mutate: (data: MalformedTaxonomyFixture) => {
          const mappings = [...(data.categoryMigration?.mappings ?? [])]
          const index = mappings.findIndex(
            (item) => item.fromKey === "data.machine-learning"
          )
          mappings[index] = { ...mappings[index], legacyAliases: [] }
          data.categoryMigration = {
            ...data.categoryMigration!,
            mappings,
          }
        },
      },
      {
        label: "split without reviewRequired",
        mutate: (data: MalformedTaxonomyFixture) => {
          const mappings = [...(data.categoryMigration?.mappings ?? [])]
          const index = mappings.findIndex((item) => item.action === "SPLIT")
          mappings[index] = { ...mappings[index], reviewRequired: false }
          data.categoryMigration = {
            ...data.categoryMigration!,
            mappings,
          }
        },
      },
      {
        label: "duplicate fromKey",
        mutate: (data: MalformedTaxonomyFixture) => {
          const mappings = [...(data.categoryMigration?.mappings ?? [])]
          mappings.push({ ...mappings[0] })
          data.categoryMigration = {
            ...data.categoryMigration!,
            mappings,
          }
        },
      },
      {
        label: "unknown target",
        mutate: (data: MalformedTaxonomyFixture) => {
          const mappings = [...(data.categoryMigration?.mappings ?? [])]
          mappings[0] = { ...mappings[0], toKeys: ["missing.category.key"] }
          data.categoryMigration = {
            ...data.categoryMigration!,
            mappings,
          }
        },
      },
      {
        label: "malformed skill-review record",
        mutate: (data: MalformedTaxonomyFixture) => {
          data.skillBridgeReview = {
            ...data.skillBridgeReview!,
            splitBridgeReviews: [
              {
                skillId: "skill_test",
                splitCategoryKeys: [],
                reviewRequired: false as unknown as true,
                note: "",
              },
            ],
          }
        },
      },
    ] as const

    for (const testCase of malformedCases) {
      const data = cloneMalformedFixture(candidate2)
      testCase.mutate(data)
      expect(() =>
        validateServiceTaxonomyCandidateMigration(data as ServiceTaxonomyData)
      ).toThrow(ServiceTaxonomyMigrationValidationError)
    }
  })

  it("forbids runtime proposal imports under lib/taxonomy", () => {
    for (const file of listLibTaxonomySources()) {
      const source = readFileSync(file, "utf8")
      expect(source).not.toMatch(/taxonomy\/proposals/)
      expect(source).not.toMatch(/data\/taxonomy\/proposals/)
    }
  })

  it("keeps review/history resolver out of app and public feature closures", () => {
    for (const entry of [
      "app/[locale]/(public)/services/page.tsx",
      "app/[locale]/(public)/shop/page.tsx",
      "app/[locale]/(public)/providers/[publicHandle]/page.tsx",
      "features/discovery-browse/browse-adapter-utils.ts",
      "lib/taxonomy/index.ts",
    ]) {
      const closure = collectImportClosure(entry)
      expectNoMatchingPaths(closure, (filePath) =>
        filePath.includes("service-taxonomy-review-history-registry")
      )
      expectNoMatchingPaths(closure, (filePath) =>
        filePath.endsWith(CANDIDATE2_PATH)
      )
    }
  })

  it("includes published taxonomy releases after R2", () => {
    const statuses = listServiceTaxonomyReleaseManifest().map((entry) => entry.status)
    expect(statuses.includes("published")).toBe(true)
  })

  it("rejects immutable artifact byte changes under the same release id", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "vnx1-b1_1-writer-"))
    const artifactPath = join(tempRoot, "artifact.json")
    const payload = { id: "test", value: 1 }
    writeImmutableJson(artifactPath, payload)
    const rerun = writeImmutableJson(artifactPath, payload)
    expect(rerun.wrote).toBe(false)
    expect(() => writeImmutableJson(artifactPath, { id: "test", value: 2 })).toThrow(
      /Immutable artifact bytes differ/
    )
    rmSync(tempRoot, { recursive: true, force: true })
  })

  it("rejects manifest mutations that change prior taxonomy entry metadata", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "vnx1-b1_1-manifest-"))
    const manifestPath = join(tempRoot, "manifest.json")
    const baseManifest = {
      schema: "service-taxonomy-release-manifest/v1",
      domain: "services",
      currentReviewReleaseId: LEGACY_RELEASE_ID,
      releases: [
        {
          id: LEGACY_RELEASE_ID,
          version: "0.1.0-candidate.1",
          status: "candidate",
          artifactPath: LEGACY_PATH,
          sha256: LEGACY_SHA,
        },
      ],
    }
    writeFileSync(manifestPath, JSON.stringify(baseManifest, null, 2) + "\n")
    const mutated = {
      ...baseManifest,
      releases: [
        {
          ...baseManifest.releases[0],
          sha256: "0000000000000000000000000000000000000000000000000000000000000000",
        },
      ],
    }
    expect(() =>
      writeManifestJsonAtomic(manifestPath, mutated, {
        [LEGACY_RELEASE_ID]: LEGACY_SHA,
      })
    ).toThrow(/sha256 changed|existing entry|artifact hash mismatch/)
    rmSync(tempRoot, { recursive: true, force: true })
  })
})
