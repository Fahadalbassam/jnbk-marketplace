/**
 * @vitest-environment node
 */
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import {
  validateServiceVnx1DAuthorityManifest,
  validateServiceVnx1DReviewBundle,
} from "@/lib/taxonomy/data/service-vnx1-d-validation"
import {
  actualHashes,
  artifacts,
  bundleSources,
  clone,
  EXPECTED_HASHES,
  manifestSources,
  PATHS,
} from "@/tests/unit/taxonomy/service-release-vnx1-d-test-helpers"
import {
  collectImportClosure,
  formatClosureViolations,
  normalizePathForComparison,
  pathsMatching,
} from "@/tests/unit/discovery-browse/import-closure-analyzer"
import {
  buildVnx1DAuthorities,
  preflightImmutableTargets,
  writeVnx1DAuthorities,
} from "../../../scripts/taxonomy/generate-vnx1-d-authorities.mjs"
import {
  serializeJson,
  writeImmutableJson,
} from "../../../scripts/taxonomy/immutable-artifact-writer.mjs"

const RUNTIME_IMPORT_CLOSURE_ROOTS = [
  "proxy.ts",
  "lib/taxonomy/index.ts",
  "app/[locale]/(public)/services/page.tsx",
  "app/[locale]/(public)/shop/page.tsx",
  "features/discovery-browse/browse-adapter-utils.ts",
  "features/discovery-browse/services-taxonomy-projection.ts",
  "features/discovery-browse/shop-taxonomy-projection.ts",
] as const

const VNX1_D_RUNTIME_FRAGMENTS = [
  "service-taxonomy-vnext-composition-candidate-2026-08-10",
  "service-launch-availability-vnext-candidate-2026-08-10",
  "service-public-facets-vnext-candidate-2026-08-10",
  "service-taxonomy-vnext-mobile-development-candidate-2026-08-10",
  "service-release-bundle-vnext-review-candidate-2026-08-10",
  "service-vnx1-d-availability-facets-mobile-bundle-authority-manifest-2026-08-10",
] as const

function collectTypeScriptSourcesUnder(relativeRoot: string): string[] {
  const files: string[] = []
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path)
    }
  }
  walk(join(process.cwd(), relativeRoot))
  return files
}

describe("VNX1-D exact-four review bundle and authority manifest", () => {
  it("binds four components, all output bytes, and R2-published pointer state", () => {
    validateServiceVnx1DReviewBundle(artifacts.bundle, bundleSources)
    expect(actualHashes.manifest).toBe(EXPECTED_HASHES.manifest)

    expect(Object.keys(artifacts.bundle.components)).toEqual([
      "taxonomy",
      "gigSchema",
      "briefSchema",
      "availability",
    ])
    expect(actualHashes.bundle).toBe(EXPECTED_HASHES.bundle)
    expect(actualHashes.manifest).toBe(EXPECTED_HASHES.manifest)
    expect(actualHashes.bundleManifest).toBe(EXPECTED_HASHES.bundleManifest)
    expect(actualHashes.reviewBundle).toBe(EXPECTED_HASHES.reviewBundle)
    expect(actualHashes.taxonomyManifest).toBe(EXPECTED_HASHES.taxonomyManifest)
    expect(actualHashes.gigManifest).toBe(EXPECTED_HASHES.gigManifest)
    expect(actualHashes.briefManifest).toBe(EXPECTED_HASHES.briefManifest)
    expect(actualHashes.availabilityManifest).toBe(
      EXPECTED_HASHES.availabilityManifest
    )
    expect(artifacts.bundleManifest.currentReviewBundleId).toBe(
      "service-release-bundle-review-candidate-2026-08-06"
    )
    expect(artifacts.bundleManifest.currentPublishedBundleId).toBe(
      "service-release-bundle-published-vnext-2026-08-17"
    )
    expect(artifacts.taxonomyManifest.currentReviewReleaseId).toBe(
      "service-taxonomy-legacy-core-candidate-2026-07-30"
    )
    expect(artifacts.gigManifest.currentReviewReleaseId).toBe(
      "service-gig-schema-legacy-candidate-2026-08-01"
    )
    expect(artifacts.briefManifest.currentReviewReleaseId).toBe(
      "service-brief-schema-arabic-editorial-candidate-2026-08-05"
    )
    expect(artifacts.availabilityManifest.currentReviewReleaseId).toBe(
      "service-launch-availability-review-candidate-2026-08-05-3"
    )
  })

  it("rejects bundle activation, component, pointer, security, and summary drift", () => {
    const activation = clone(artifacts.bundle)
    activation.release.activationRule = "ACTIVE NOW"
    expect(() =>
      validateServiceVnx1DReviewBundle(activation, bundleSources)
    ).toThrow()

    const component = clone(artifacts.bundle)
    component.components.gigSchema.sha256 = "0".repeat(64)
    expect(() =>
      validateServiceVnx1DReviewBundle(component, bundleSources)
    ).toThrow()

    const posture = clone(artifacts.bundle)
    posture.release.componentSummary.componentCount = 5
    posture.release.componentSummary.runtimeActive = true
    expect(() =>
      validateServiceVnx1DReviewBundle(posture, bundleSources)
    ).toThrow()

    const outputPin = clone(artifacts.manifest)
    outputPin.outputAuthorities.taxonomyComponent.sha256 = "0".repeat(64)
    expect(() =>
      validateServiceVnx1DAuthorityManifest(outputPin, manifestSources)
    ).toThrow()

    const pointer = clone(artifacts.manifest)
    pointer.pointerGuard.currentReviewPointersUnchanged = false
    expect(() =>
      validateServiceVnx1DAuthorityManifest(pointer, manifestSources)
    ).toThrow()

    const closure = clone(artifacts.manifest)
    closure.compositionContract.runtimeReachable = true
    expect(() =>
      validateServiceVnx1DAuthorityManifest(closure, manifestSources)
    ).toThrow()

    const security = clone(artifacts.manifest)
    security.securityReview.runtimeImportsAdded = true
    expect(() =>
      validateServiceVnx1DAuthorityManifest(security, manifestSources)
    ).toThrow()

    const summary = clone(artifacts.manifest)
    summary.summary.runtimeActive = true
    expect(() =>
      validateServiceVnx1DAuthorityManifest(summary, manifestSources)
    ).toThrow()
  })

  it("regenerates deterministically and all-target preflight prevents partial writes", () => {
    const first = buildVnx1DAuthorities()
    const second = buildVnx1DAuthorities()
    expect(first.outputHashes).toEqual(second.outputHashes)
    expect(first.outputHashes).toMatchObject({
      taxonomy: EXPECTED_HASHES.taxonomy,
      availability: EXPECTED_HASHES.availability,
      facets: EXPECTED_HASHES.facets,
      mobile: EXPECTED_HASHES.mobile,
      bundle: EXPECTED_HASHES.bundle,
    })
    const outputHashes = first.outputHashes as Record<string, string>
    expect(outputHashes.manifest).not.toBe(EXPECTED_HASHES.manifest)
    expect(outputHashes.ownerPack).not.toBe(EXPECTED_HASHES.ownerPack)
    const outputByName = first.outputs as unknown as Record<string, unknown>
    for (const name of [
      "taxonomy",
      "availability",
      "facets",
      "mobile",
      "bundle",
    ] as const) {
      expect(
        Buffer.from(serializeJson(outputByName[name]), "utf8").equals(
          readFileSync(PATHS[name])
        )
      ).toBe(true)
    }

    const temporaryDirectory = mkdtempSync(join(tmpdir(), "vnx1-d-preflight-"))
    try {
      const target = join(temporaryDirectory, "candidate.json")
      writeFileSync(target, "existing\n", "utf8")
      expect(() =>
        preflightImmutableTargets(
          new Map([[target, Buffer.from("different\n", "utf8")]])
        )
      ).toThrow(/no VNX1-D target was written/i)

      const immutableTarget = join(temporaryDirectory, "immutable.json")
      expect(
        writeImmutableJson(immutableTarget, { value: 1 }, { releaseId: "test" })
          .wrote
      ).toBe(true)
      expect(
        writeImmutableJson(immutableTarget, { value: 1 }, { releaseId: "test" })
          .wrote
      ).toBe(false)
      expect(() =>
        writeImmutableJson(immutableTarget, { value: 2 }, { releaseId: "test" })
      ).toThrow(/immutable artifact/i)
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true })
    }
  })

  it("keeps every new authority unreachable from runtime roots", () => {
    const matchesVnx1D = (path: string): boolean => {
      const normalized = normalizePathForComparison(path)
      return VNX1_D_RUNTIME_FRAGMENTS.some((fragment) =>
        normalized.includes(fragment)
      )
    }
    for (const entry of RUNTIME_IMPORT_CLOSURE_ROOTS) {
      const closure = collectImportClosure(entry)
      const matches = pathsMatching(closure, matchesVnx1D)
      expect(matches, formatClosureViolations(closure, matches)).toEqual([])
    }

    const runtimeFiles = [
      join(process.cwd(), "proxy.ts"),
      ...["app", "components", "features"].flatMap(
        collectTypeScriptSourcesUnder
      ),
    ]
    for (const path of runtimeFiles) {
      const source = readFileSync(path, "utf8")
      for (const fragment of VNX1_D_RUNTIME_FRAGMENTS) {
        expect(source, `${path} must not import ${fragment}`).not.toContain(
          fragment
        )
      }
    }
  })

  it("provides a complete, unchecked VNX1-E decision pack", () => {
    const pack = readFileSync(PATHS.ownerPack, "utf8")
    expect(pack).toContain("Availability owner table (136 exact leaves)")
    expect(pack).toContain("Safety queue (42)")
    expect(pack).toContain("Credential/evidence queue (27)")
    expect(pack).toContain("Coming-soon / disabled / prohibited queue (101)")
    expect(pack).toContain("Taxonomy EN/AR label queue (144)")
    expect(pack).toContain("Client Brief EN/AR label and help-text queue (129)")
    expect(pack).toContain("B2B target decision index (733 exact targets)")
    expect(pack).toContain("Public-facet native-review decision index")
    expect(pack).toContain("Private facet candidates (12)")
    expect(pack).toContain("Rejected facet candidates (30)")
    expect(pack).not.toMatch(/\[[xX]\]/)
    expect(pack.match(/`\/registries\/[^`]+\/\d+`/g)).toHaveLength(733)
    for (const pin of Object.values(
      artifacts.manifest.pinnedInputAuthorities
    )) {
      expect(pack).toContain(pin.id)
      expect(pack).toContain(pin.sha256)
    }
    for (const component of Object.values(artifacts.bundle.components)) {
      expect(pack).toContain(component.id)
      expect(pack).toContain(component.sha256)
    }
    expect(pack).toContain(
      "ordinary optional profile credential self-declaration for all 136 leaves"
    )
    expect(pack).toContain("No checklist item in this pack is pre-approved")
    expect(pack).toContain(
      "No VNX1-D candidate is published or runtime reachable"
    )
  })
})
