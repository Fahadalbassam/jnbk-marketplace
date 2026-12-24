#!/usr/bin/env node
/**
 * PR-RELEASES R1.3 release bundle generator.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import {
  writeImmutableJson,
  writeManifestJsonAtomic,
} from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const SERVICES = join(ROOT, "data/taxonomy/services")
const RELEASES = join(SERVICES, "releases")

const BUNDLE_ID = "service-release-bundle-review-candidate-2026-08-06"

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function manifestEntry(path, manifestPath) {
  const manifest = JSON.parse(readFileSync(join(SERVICES, manifestPath), "utf8"))
  const releaseId = manifest.currentReviewReleaseId
  const entry = manifest.releases.find((item) => item.id === releaseId)
  if (!entry) {
    throw new Error(`Missing current review entry in ${manifestPath}`)
  }
  return {
    id: entry.id,
    version: entry.version,
    status: entry.status,
    artifactPath: entry.artifactPath,
    sha256: sha256File(join(ROOT, entry.artifactPath)),
  }
}

const taxonomy = manifestEntry(
  "service-taxonomy-legacy-core-candidate-2026-07-30.json",
  "service-taxonomy.release-manifest.json"
)
const gigSchema = manifestEntry(
  "service-gig-schema-legacy-candidate-2026-08-01.json",
  "service-gig-schema.release-manifest.json"
)
const briefSchema = manifestEntry(
  "service-brief-schema-arabic-editorial-candidate-2026-08-05.json",
  "service-brief-schema.release-manifest.json"
)
const availability = manifestEntry(
  "service-launch-availability-review-candidate-2026-08-05-3.json",
  "service-launch-availability.release-manifest.json"
)

const bundle = {
  release: {
    id: BUNDLE_ID,
    domain: "services",
    version: "0.1.0-candidate.1",
    status: "candidate",
    generatedAt: "2026-08-06",
    source: "PR-RELEASES-R1.3 immutable Services release bundle",
    activationRule:
      "Candidate bundle selects one exact taxonomy, Gig, brief and availability set for owner review only.",
    componentSummary: {
      taxonomyReleaseId: taxonomy.id,
      gigSchemaReleaseId: gigSchema.id,
      briefSchemaReleaseId: briefSchema.id,
      availabilityReleaseId: availability.id,
    },
  },
  components: {
    taxonomy,
    gigSchema,
    briefSchema,
    availability,
  },
}

const bundlePath = join(RELEASES, `${BUNDLE_ID}.json`)
const bundleWritten = writeImmutableJson(bundlePath, bundle, {
  releaseId: BUNDLE_ID,
})

const bundleManifest = {
  schema: "service-release-bundle-manifest/v1",
  domain: "services",
  currentReviewBundleId: BUNDLE_ID,
  bundles: [
    {
      id: BUNDLE_ID,
      version: "0.1.0-candidate.1",
      status: "candidate",
      artifactPath: `data/taxonomy/services/releases/${BUNDLE_ID}.json`,
      sha256: bundleWritten.sha256,
    },
  ],
}

writeManifestJsonAtomic(
  join(SERVICES, "service-release-bundle.release-manifest.json"),
  bundleManifest,
  {
    [BUNDLE_ID]: bundleWritten.sha256,
  }
)

console.log(
  JSON.stringify(
    {
      bundlePath,
      bundleSha: bundleWritten.sha256,
      components: bundle.componentSummary,
    },
    null,
    2
  )
)
