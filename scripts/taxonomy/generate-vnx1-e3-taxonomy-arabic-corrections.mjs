#!/usr/bin/env node
/**
 * VNX1-E3 — Apply owner-approved Arabic label corrections to the vNext
 * services taxonomy structure candidate and publish a new immutable
 * successor candidate. Never mutates the predecessor bytes.
 *
 * Predecessor: service-taxonomy-vnext-structure-candidate-2026-08-06-2
 *   sha256: f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const RELEASES = join(ROOT, "data/taxonomy/services/releases")

const PREDECESSOR_ID = "service-taxonomy-vnext-structure-candidate-2026-08-06-2"
const PREDECESSOR_SHA =
  "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6"
const SUCCESSOR_ID = "service-taxonomy-vnext-structure-candidate-2026-08-17"
const SUCCESSOR_VERSION = "0.2.1-candidate.3"
const GENERATED_AT = "2026-08-17"

// Owner-approved VNX1-E Arabic corrections (docs/release-reviews/2026-08-10
// owner review pack, VNX1-E3 curation pass). Each entry replaces only the
// `labels.ar` value for the named category key; no other field changes.
const ARABIC_CORRECTIONS = [
  {
    key: "architecture-engineering.cad-drafting",
    ar: "الرسم الهندسي بالحاسوب (CAD)",
    rationale:
      "Replace literal transliteration with the recognizable Arabic CAD-drafting term used across the design domain.",
  },
  {
    key: "programming-tech.cloud-devops",
    ar: "السحابة وديف أوبس",
    rationale:
      "Standardize on the transliterated 'ديف أوبس' convention so both DevOps-bearing entries use the same term (see devops-platform-engineering).",
  },
  {
    key: "programming-tech.devops-platform-engineering",
    ar: "ديف أوبس وهندسة المنصات",
    rationale:
      "Already uses the approved 'ديف أوبس' convention; restated unchanged for consistency with cloud-devops correction.",
  },
  {
    key: "admin-customer-support.word-powerpoint",
    ar: "مستندات Word وعروض PowerPoint",
    rationale:
      "Keep the product names in Latin script (Word/PowerPoint) rather than transliterating brand names into Arabic.",
  },
  {
    key: "programming-tech.code-review",
    ar: "مراجعة الكود البرمجي",
    rationale:
      "Use 'الكود البرمجي' (source code) instead of the ambiguous 'الشفرة' (which also means cipher/wire).",
  },
  {
    key: "programming-tech.full-stack-development",
    ar: "تطوير الواجهات الأمامية والخلفية",
    rationale:
      "Replace the vague 'تطوير متكامل' (integrated development) with an explicit front-end/back-end description matching the skill.full-stack-development label.",
  },
]

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function main() {
  const predecessorPath = join(RELEASES, `${PREDECESSOR_ID}.json`)
  if (!existsSync(predecessorPath)) {
    throw new Error(`predecessor artifact missing: ${predecessorPath}`)
  }
  const actualPredecessorSha = sha256File(predecessorPath)
  if (actualPredecessorSha !== PREDECESSOR_SHA) {
    throw new Error(
      `predecessor sha mismatch: expected ${PREDECESSOR_SHA}, found ${actualPredecessorSha}. Refusing to build successor on unverified lineage.`
    )
  }

  const predecessor = JSON.parse(readFileSync(predecessorPath, "utf8"))
  const correctionsByKey = new Map(ARABIC_CORRECTIONS.map((c) => [c.key, c]))
  const appliedKeys = new Set()

  const categories = predecessor.categories.map((category) => {
    const correction = correctionsByKey.get(category.key)
    if (!correction) {
      return category
    }
    appliedKeys.add(category.key)
    return {
      ...category,
      labels: {
        ...category.labels,
        ar: correction.ar,
      },
    }
  })

  const missing = [...correctionsByKey.keys()].filter(
    (key) => !appliedKeys.has(key)
  )
  if (missing.length > 0) {
    throw new Error(
      `Arabic correction target key(s) not found in predecessor categories: ${missing.join(", ")}`
    )
  }

  const leafCount = categories.filter((c) => c.isLeaf).length
  if (leafCount !== 136 || categories.length !== predecessor.categories.length) {
    throw new Error(
      `structural drift detected: leafCount=${leafCount} (expected 136), categoryCount=${categories.length} (expected ${predecessor.categories.length})`
    )
  }

  const successor = {
    ...predecessor,
    release: {
      ...predecessor.release,
      id: SUCCESSOR_ID,
      version: SUCCESSOR_VERSION,
      generatedAt: GENERATED_AT,
      sourceReleaseId: PREDECESSOR_ID,
      arabicEditorialCorrectionPass: "VNX1-E3",
    },
    categories,
    arabicCorrections: {
      sourceReleaseId: PREDECESSOR_ID,
      sourceSha256: PREDECESSOR_SHA,
      appliedAt: GENERATED_AT,
      entries: ARABIC_CORRECTIONS.map((c) => ({
        key: c.key,
        ar: c.ar,
        rationale: c.rationale,
      })),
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
        correctionsApplied: ARABIC_CORRECTIONS.length,
        leafCount,
        categoryCount: categories.length,
      },
      null,
      2
    )
  )
}

main()
