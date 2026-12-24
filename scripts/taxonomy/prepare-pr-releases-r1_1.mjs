#!/usr/bin/env node
/**
 * PR-RELEASES R1.1 artifact generator (historical — immutable bytes).
 */
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import latinAllowlistJson from "../../data/taxonomy/services/brief-editorial-latin-allowlist.json" with {
  type: "json",
}
import {
  writeImmutableJson,
  writeManifestJson,
  refuseHistoricalManifestMutation,
} from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const SERVICES = join(ROOT, "data/taxonomy/services")
const RELEASES = join(SERVICES, "releases")

const BRIEF_LEGACY_ID = "service-brief-schema-legacy-candidate-2026-07-30"
const BRIEF_EDITORIAL_ID = "service-brief-schema-arabic-editorial-candidate-2026-08-05"
const AVAILABILITY_ID = "service-launch-availability-review-candidate-2026-08-05-2"

const COMING_SOON_KEYS = new Set([
  "business.accounting-bookkeeping",
  "lifestyle.coaching",
  "lifestyle.fitness-nutrition",
  "lifestyle.events",
  "tutoring-education.tutoring",
  "tutoring-education.exam-prep",
  "tutoring-education.language-learning",
  "tutoring-education.programming-tutoring",
  "tutoring-education.academic-help",
  "tutoring-education.career-guidance",
])

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function writeJson(path, value, options = {}) {
  return writeImmutableJson(path, value, options)
}

function unitKey(sectionKey, enLabel, enHelp) {
  return `${sectionKey}|${enLabel}|${enHelp}`
}

function buildEditorialBriefCandidate(sourceBrief, translations) {
  const reports = {
    missingTranslations: [],
    englishFallback: [],
    mixedLanguage: [],
    disallowedLatin: [],
    blankArabic: [],
    duplicateKeys: [],
  }
  const ALLOWED_LATIN = new Set(
    latinAllowlistJson.tokens.map((token) => token.toLowerCase())
  )
  const ARABIC_RE = /[\u0600-\u06FF]/

  const categoryBriefSpecs = {}
  for (const [categoryKey, fields] of Object.entries(sourceBrief.categoryBriefSpecs)) {
    categoryBriefSpecs[categoryKey] = fields.map((field) => {
      const enLabel = (field.labels?.en || field.title || field.sectionKey).trim()
      const enHelp = (field.helpTextLocalized?.en || field.helpText || "").trim()
      const key = unitKey(field.sectionKey, enLabel, enHelp)

      const translation = translations[key]
      if (!translation) {
        reports.missingTranslations.push(key)
        throw new Error(`Missing editorial translation for ${key}`)
      }

      const arLabel = translation.arLabel?.trim() ?? ""
      const arHelp = translation.arHelp?.trim() ?? ""

      if (!arLabel) reports.blankArabic.push(key)
      if (enHelp && !arHelp) reports.englishFallback.push(key)
      if (enHelp && arHelp === enHelp) reports.englishFallback.push(key)
      if (enLabel.toLowerCase() === arLabel.toLowerCase()) reports.englishFallback.push(key)
      if (!ARABIC_RE.test(arLabel) && !(translation.allowedLatinTokens?.length > 0)) {
        reports.mixedLanguage.push(key)
      }

      const latinWords = arLabel.match(/[A-Za-z]{2,}/g) ?? []
      for (const word of latinWords) {
        const allowed = (translation.allowedLatinTokens ?? []).some(
          (token) => word.toLowerCase() === token.toLowerCase()
        )
        if (!allowed && !ALLOWED_LATIN.has(word.toLowerCase())) {
          reports.disallowedLatin.push(`${key}:${word}`)
        }
      }
      if (enHelp) {
        const helpLatin = arHelp.match(/[A-Za-z]{2,}/g) ?? []
        for (const word of helpLatin) {
          const allowed = (translation.allowedLatinTokens ?? []).some(
            (token) => word.toLowerCase() === token.toLowerCase()
          )
          if (!allowed && !ALLOWED_LATIN.has(word.toLowerCase())) {
            reports.disallowedLatin.push(`${key}:help:${word}`)
          }
        }
      }

      return {
        ...field,
        labels: { en: enLabel, ar: arLabel },
        helpTextLocalized: { en: enHelp, ar: arHelp },
        translationReviewRequired: true,
        translationReview: {
          curatedBy: "cursor-composer-2.5",
          curatedAt: "2026-08-05",
          status: "owner-review-required",
          sourceReleaseId: BRIEF_LEGACY_ID,
          translationSource: translation.translationSource,
          allowedLatinTokens: translation.allowedLatinTokens ?? [],
        },
      }
    })
  }

  for (const [name, list] of Object.entries(reports)) {
    if (list.length > 0) {
      throw new Error(`Editorial report ${name} has ${list.length} findings`)
    }
  }

  return {
    release: {
      id: BRIEF_EDITORIAL_ID,
      domain: "services",
      version: "0.1.0-candidate.3",
      status: "candidate-translation-review-required",
      generatedAt: "2026-08-05",
      source: `editorial Arabic revision of ${BRIEF_LEGACY_ID}`,
      provenance: {
        parentReleaseId: BRIEF_LEGACY_ID,
        parentVersion: "0.1.0-candidate.1",
        supersededReviewCandidateId:
          "service-brief-schema-arabic-review-candidate-2026-08-05",
        curationRun: "PR-RELEASES-R1.1",
      },
      activationRule:
        "Candidate editorial Arabic brief requires owner publication approval; translation-review flags remain explicit.",
    },
    categoryBriefSpecs,
    publishFields: sourceBrief.publishFields,
    conditionalFields: sourceBrief.conditionalFields,
    visibilityRules: sourceBrief.visibilityRules,
  }
}

function buildAvailabilityOverlay(taxonomy) {
  const leaves = taxonomy.categories.filter((category) => category.isLeaf)
  const enabledAllowlist = leaves
    .map((leaf) => leaf.key)
    .filter((key) => !COMING_SOON_KEYS.has(key))

  const entries = leaves.map((leaf) => {
    const comingSoon = COMING_SOON_KEYS.has(leaf.key)
    const proposedState = comingSoon ? "COMING_SOON" : "ENABLED"
    const selectableUnderState = proposedState === "ENABLED"
    const regulatedRiskFlag = comingSoon
    const reason = comingSoon
      ? `Fail-closed R1.1 review overlay: ${leaf.labels.en} requires explicit owner/legal policy approval before enablement.`
      : `Proposed standard-digital allowlist entry for ${leaf.labels.en}; owner mapping approval still required.`

    return {
      categoryKey: leaf.key,
      proposedState,
      selectableUnderState,
      evidenceSource:
        comingSoon
          ? "docs/product-research/jnbk-regulated-services-launch-gates.md"
          : "docs/release-reviews/2026-08-05_services-release-r1-owner-review.md#standard-digital-allowlist",
      policyClassification: comingSoon
        ? "FAIL_CLOSED_PENDING_OWNER_REVIEW"
        : "STANDARD_DIGITAL_PROPOSED_ALLOWLIST",
      regulatedRiskFlag,
      credentialPosture: comingSoon ? "POLICY_EVIDENCE_REQUIRED" : "NONE",
      onSiteRiskFlag:
        leaf.key === "lifestyle.coaching" ||
        leaf.key === "lifestyle.fitness-nutrition" ||
        leaf.key === "lifestyle.events",
      ownerReviewRequired: true,
      reason,
    }
  })

  return {
    release: {
      id: AVAILABILITY_ID,
      domain: "services",
      version: "0.1.0-candidate.2",
      status: "candidate",
      generatedAt: "2026-08-05",
      source: "PR-RELEASES-R1.1 fail-closed availability review overlay",
      activationRule:
        "Default-deny availability overlay; ENABLED requires explicit allowlist entry and owner approval.",
      allowlist: {
        standardDigitalProposedCount: enabledAllowlist.length,
        comingSoonCount: COMING_SOON_KEYS.size,
      },
    },
    entries,
  }
}

mkdirSync(RELEASES, { recursive: true })

const sourceBrief = JSON.parse(
  readFileSync(
    join(RELEASES, "service-brief-schema-legacy-candidate-2026-07-30.json"),
    "utf8"
  )
)
const translations = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "editorial-translations.json"),
    "utf8"
  )
)
const taxonomy = JSON.parse(
  readFileSync(
    join(RELEASES, "service-taxonomy-legacy-core-candidate-2026-07-30.json"),
    "utf8"
  )
)

const briefPath = join(RELEASES, `${BRIEF_EDITORIAL_ID}.json`)
const availabilityPath = join(RELEASES, `${AVAILABILITY_ID}.json`)

const editorialBrief = buildEditorialBriefCandidate(sourceBrief, translations)
const availability = buildAvailabilityOverlay(taxonomy)

const briefWritten = writeJson(briefPath, editorialBrief, {
  releaseId: BRIEF_EDITORIAL_ID,
})
const availabilityWritten = writeJson(availabilityPath, availability, {
  releaseId: AVAILABILITY_ID,
})

const briefManifest = {
  schema: "service-brief-schema-release-manifest/v1",
  domain: "services",
  currentReviewReleaseId: BRIEF_EDITORIAL_ID,
  releases: [
    {
      id: BRIEF_LEGACY_ID,
      version: "0.1.0-candidate.1",
      status: "candidate-translation-review-required",
      artifactPath: `data/taxonomy/services/releases/${BRIEF_LEGACY_ID}.json`,
      sha256: sha256File(join(RELEASES, `${BRIEF_LEGACY_ID}.json`)),
    },
    {
      id: "service-brief-schema-arabic-review-candidate-2026-08-05",
      version: "0.1.0-candidate.2",
      status: "candidate-translation-review-required",
      artifactPath:
        "data/taxonomy/services/releases/service-brief-schema-arabic-review-candidate-2026-08-05.json",
      sha256: sha256File(
        join(
          RELEASES,
          "service-brief-schema-arabic-review-candidate-2026-08-05.json"
        )
      ),
    },
    {
      id: BRIEF_EDITORIAL_ID,
      version: "0.1.0-candidate.3",
      status: "candidate-translation-review-required",
      artifactPath: `data/taxonomy/services/releases/${BRIEF_EDITORIAL_ID}.json`,
      sha256: briefWritten.sha256,
    },
  ],
}

const availabilityManifest = {
  schema: "service-launch-availability-release-manifest/v1",
  domain: "services",
  currentReviewReleaseId: AVAILABILITY_ID,
  releases: [
    {
      id: "service-launch-availability-review-candidate-2026-08-05",
      version: "0.1.0-candidate.1",
      status: "candidate",
      artifactPath:
        "data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05.json",
      sha256: sha256File(
        join(
          RELEASES,
          "service-launch-availability-review-candidate-2026-08-05.json"
        )
      ),
    },
    {
      id: AVAILABILITY_ID,
      version: "0.1.0-candidate.2",
      status: "candidate",
      artifactPath: `data/taxonomy/services/releases/${AVAILABILITY_ID}.json`,
      sha256: availabilityWritten.sha256,
    },
  ],
}

if (!refuseHistoricalManifestMutation(SERVICES, "prepare-pr-releases-r1_1")) {
  writeManifestJson(join(SERVICES, "service-brief-schema.release-manifest.json"), briefManifest, {
    [BRIEF_LEGACY_ID]: briefManifest.releases[0].sha256,
    "service-brief-schema-arabic-review-candidate-2026-08-05":
      briefManifest.releases[1].sha256,
    [BRIEF_EDITORIAL_ID]: briefWritten.sha256,
  })
  writeManifestJson(
    join(SERVICES, "service-launch-availability.release-manifest.json"),
    availabilityManifest,
    {
      "service-launch-availability-review-candidate-2026-08-05":
        availabilityManifest.releases[0].sha256,
      [AVAILABILITY_ID]: availabilityWritten.sha256,
    }
  )
}

const counts = {}
for (const entry of availability.entries) {
  counts[entry.proposedState] = (counts[entry.proposedState] ?? 0) + 1
}

console.log(
  JSON.stringify(
    {
      briefPath,
      availabilityPath,
      briefSha: briefWritten.sha256,
      availabilitySha: availabilityWritten.sha256,
      availabilityCounts: counts,
      enabledAllowlist: availability.release.allowlist.standardDigitalProposedCount,
      allOwnerReviewRequired: availability.entries.every(
        (entry) => entry.ownerReviewRequired
      ),
    },
    null,
    2
  )
)
