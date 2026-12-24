#!/usr/bin/env node
/**
 * VNX1-E3 — Remove the orphaned `payments` preset field/option-set from the
 * Gig schema and publish a new immutable successor candidate.
 *
 * Proof of orphan status (see docs/release-reviews handoff for full trace):
 *   - presetFieldDefinitions.payments is defined but appears in ZERO of the
 *     136 categorySpecs entries, ZERO categoryDefaultKeys, ZERO
 *     subcategoryAugmentKeys.
 *   - The repository's own public-facet generator
 *     (scripts/taxonomy/generate-vnx1-d-authorities.mjs) already excludes
 *     "payments" from public facets with reasonCode
 *     UNUSED_PRESET_AND_PAYMENT_CLAIM_RISK.
 *   - No application code under app/, components/, lib/ (outside the
 *     taxonomy data/validation files themselves) reads gig payments
 *     metadata.
 *
 * Predecessor: service-gig-schema-vnext-candidate-2026-08-10
 *   sha256: a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const RELEASES = join(ROOT, "data/taxonomy/services/releases")

const PREDECESSOR_ID = "service-gig-schema-vnext-candidate-2026-08-10"
const PREDECESSOR_SHA =
  "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80"
const SUCCESSOR_ID = "service-gig-schema-vnext-candidate-2026-08-17"
const SUCCESSOR_VERSION = "0.2.1-candidate.2"
const GENERATED_AT = "2026-08-17"
const ORPHANED_KEY = "payments"

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function proveOrphaned(predecessor) {
  if (!predecessor.presetFieldDefinitions[ORPHANED_KEY]) {
    throw new Error(`expected preset field "${ORPHANED_KEY}" to exist in predecessor`)
  }
  const categorySpecHits = Object.entries(predecessor.categorySpecs).filter(
    ([, spec]) => JSON.stringify(spec).includes(`"${ORPHANED_KEY}"`)
  )
  if (categorySpecHits.length > 0) {
    throw new Error(
      `VNX1_E3_PAYMENTS_LIVE_CONSUMER_FOUND: ${categorySpecHits.map(([k]) => k).join(", ")}`
    )
  }
  const defaultKeysHit = JSON.stringify(predecessor.categoryDefaultKeys).includes(
    `"${ORPHANED_KEY}"`
  )
  const augmentKeysHit = JSON.stringify(
    predecessor.subcategoryAugmentKeys
  ).includes(`"${ORPHANED_KEY}"`)
  if (defaultKeysHit || augmentKeysHit) {
    throw new Error("VNX1_E3_PAYMENTS_LIVE_CONSUMER_FOUND: categoryDefaultKeys/subcategoryAugmentKeys")
  }
  return { categorySpecReferenceCount: categorySpecHits.length }
}

function main() {
  const predecessorPath = join(RELEASES, `${PREDECESSOR_ID}.json`)
  if (!existsSync(predecessorPath)) {
    throw new Error(`predecessor artifact missing: ${predecessorPath}`)
  }
  const actualSha = sha256File(predecessorPath)
  if (actualSha !== PREDECESSOR_SHA) {
    throw new Error(
      `predecessor sha mismatch: expected ${PREDECESSOR_SHA}, found ${actualSha}`
    )
  }

  const predecessor = JSON.parse(readFileSync(predecessorPath, "utf8"))
  const proof = proveOrphaned(predecessor)

  const presetFieldDefinitions = { ...predecessor.presetFieldDefinitions }
  delete presetFieldDefinitions[ORPHANED_KEY]
  const optionSets = { ...predecessor.optionSets }
  delete optionSets[ORPHANED_KEY]

  const successor = {
    ...predecessor,
    release: {
      ...predecessor.release,
      id: SUCCESSOR_ID,
      version: SUCCESSOR_VERSION,
      generatedAt: GENERATED_AT,
      sourceReleaseId: PREDECESSOR_ID,
    },
    presetFieldDefinitions,
    optionSets,
    summary: {
      ...predecessor.summary,
      presetFieldDefinitionCount: Object.keys(presetFieldDefinitions).length,
      optionSetCount: Object.keys(optionSets).length,
    },
    orphanedFieldRemoval: {
      key: ORPHANED_KEY,
      sourceReleaseId: PREDECESSOR_ID,
      sourceSha256: PREDECESSOR_SHA,
      categorySpecReferenceCountAtRemoval: proof.categorySpecReferenceCount,
      existingFacetExclusionReasonCode: "UNUSED_PRESET_AND_PAYMENT_CLAIM_RISK",
      removedAt: GENERATED_AT,
    },
  }

  const outPath = join(RELEASES, `${SUCCESSOR_ID}.json`)
  mkdirSync(RELEASES, { recursive: true })
  const write = writeImmutableJson(outPath, successor, {
    releaseId: SUCCESSOR_ID,
  })

  console.log(
    JSON.stringify(
      {
        predecessor: { id: PREDECESSOR_ID, sha256: PREDECESSOR_SHA },
        successor: { id: SUCCESSOR_ID, ...write },
        categorySpecReferenceCountAtRemoval: proof.categorySpecReferenceCount,
        presetFieldDefinitionCount: Object.keys(presetFieldDefinitions).length,
        optionSetCount: Object.keys(optionSets).length,
      },
      null,
      2
    )
  )
}

main()
