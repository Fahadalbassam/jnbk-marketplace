#!/usr/bin/env node
/**
 * PR-RELEASES R1 artifact generator (historical — immutable bytes).
 * Run once to produce immutable release snapshots, manifests, Arabic brief
 * candidate, and launch availability review overlay.
 */
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import {
  SECTION_HELP_AR,
  SECTION_LABELS_AR,
} from "./brief-arabic-dictionary.mjs"
import {
  copyImmutableFile,
  writeImmutableJson,
} from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const SERVICES = join(ROOT, "data/taxonomy/services")
const RELEASES = join(SERVICES, "releases")

const TAXONOMY_SOURCE = join(SERVICES, "service-taxonomy.candidate.v0.1.json")
const BRIEF_SOURCE = join(SERVICES, "service-brief-schema.candidate.v0.1.json")

const TAXONOMY_RELEASE_ID = "service-taxonomy-legacy-core-candidate-2026-07-30"
const BRIEF_LEGACY_ID = "service-brief-schema-legacy-candidate-2026-07-30"
const BRIEF_ARABIC_ID = "service-brief-schema-arabic-review-candidate-2026-08-05"
const AVAILABILITY_ID = "service-launch-availability-review-candidate-2026-08-05"

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function writeJson(path, value, options = {}) {
  return writeImmutableJson(path, value, options)
}

function englishLabelToArabic(en, sectionKey) {
  if (SECTION_LABELS_AR[sectionKey]) return SECTION_LABELS_AR[sectionKey]
  if (EN_LABELS_AR[en]) return EN_LABELS_AR[en]
  throw new Error(`Missing Arabic label for sectionKey=${sectionKey} en=${en}`)
}

function englishHelpToArabic(en, sectionKey) {
  if (!en) return ""
  if (SECTION_HELP_AR[sectionKey]) return SECTION_HELP_AR[sectionKey]
  if (EN_HELP_AR[en]) return EN_HELP_AR[en]
  return en
}

/** @type {Record<string, string>} */
const EN_LABELS_AR = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "en-labels-ar.json"), "utf8")
)

/** @type {Record<string, string>} */
const EN_HELP_AR = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "en-help-ar.json"), "utf8")
)

function buildArabicBriefCandidate(sourceBrief) {
  const categoryBriefSpecs = {}
  for (const [categoryKey, fields] of Object.entries(sourceBrief.categoryBriefSpecs)) {
    categoryBriefSpecs[categoryKey] = fields.map((field) => {
      const enLabel = (field.labels?.en || field.title || field.sectionKey).trim()
      const enHelp = (field.helpTextLocalized?.en || field.helpText || "").trim()
      const arLabel = englishLabelToArabic(enLabel, field.sectionKey)
      const arHelp = englishHelpToArabic(enHelp, field.sectionKey)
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
        },
      }
    })
  }

  return {
    release: {
      id: BRIEF_ARABIC_ID,
      domain: "services",
      version: "0.1.0-candidate.2",
      status: "candidate-translation-review-required",
      generatedAt: "2026-08-05",
      source: `curated Arabic revision of ${BRIEF_LEGACY_ID}`,
      provenance: {
        parentReleaseId: BRIEF_LEGACY_ID,
        parentVersion: "0.1.0-candidate.1",
        curationRun: "PR-RELEASES-R1",
      },
      activationRule:
        "Candidate Arabic brief UX requires owner publication approval in R2; do not clear translation-review flags without owner sign-off.",
    },
    categoryBriefSpecs,
    publishFields: sourceBrief.publishFields,
    conditionalFields: sourceBrief.conditionalFields,
    visibilityRules: sourceBrief.visibilityRules,
  }
}

/** @type {Record<string, { state: string; policy: string; regulatedRisk: boolean; credentialPosture: string; onSiteRisk: boolean; ownerReviewRequired: boolean; reason: string }>} */
const AVAILABILITY_POLICY = {
  "business.accounting-bookkeeping": {
    state: "ENABLED_SELF_DECLARED",
    policy: "LAUNCHABLE_WITH_PROVIDER_EVIDENCE",
    regulatedRisk: true,
    credentialPosture: "SOCPA_SCOPE_MATCH_REQUIRED",
    onSiteRisk: false,
    ownerReviewRequired: true,
    reason: "Accounting/tax requires scoped professional evidence per regulated launch gates.",
  },
  "lifestyle.fitness-nutrition": {
    state: "COMING_SOON",
    policy: "REQUIRES_LEGAL/COMPLIANCE_DECISION",
    regulatedRisk: true,
    credentialPosture: "CLINICAL_NUTRITION_BOUNDARY_UNRESOLVED",
    onSiteRisk: true,
    ownerReviewRequired: true,
    reason: "Nutrition boundary between wellness and clinical practice unresolved.",
  },
  "lifestyle.events": {
    state: "COMING_SOON",
    policy: "REQUIRES_LEGAL/COMPLIANCE_DECISION",
    regulatedRisk: true,
    credentialPosture: "PERMIT_EVIDENCE_REQUIRED",
    onSiteRisk: true,
    ownerReviewRequired: true,
    reason: "Events require municipal/GEA permit evidence before activation.",
  },
}

function defaultAvailability(leafKey, enLabel) {
  if (leafKey.startsWith("tutoring-education.")) {
    return {
      state: "COMING_SOON",
      policy: "REQUIRES_LEGAL/COMPLIANCE_DECISION",
      regulatedRisk: true,
      credentialPosture: "TUTORING_BOUNDARY_UNRESOLVED",
      onSiteRisk: false,
      ownerReviewRequired: true,
      reason: "Educational tutoring requires legal/compliance decision on regulated programs and safeguarding.",
    }
  }
  if (leafKey.startsWith("lifestyle.coaching")) {
    return {
      state: "COMING_SOON",
      policy: "LAUNCHABLE_WITH_PROVIDER_EVIDENCE",
      regulatedRisk: true,
      credentialPosture: "COACHING_SCOPE_REVIEW",
      onSiteRisk: true,
      ownerReviewRequired: true,
      reason: "Coaching may overlap regulated wellness/training; owner review required before enablement.",
    }
  }
  return {
    state: "ENABLED",
    policy: "STANDARD_GOVERNED_LAUNCH",
    regulatedRisk: false,
    credentialPosture: "NONE",
    onSiteRisk: false,
    ownerReviewRequired: false,
    reason: `Standard digital/creative service leaf (${enLabel}); no unresolved regulated gate on current taxonomy.`,
  }
}

function buildAvailabilityOverlay(taxonomy) {
  const leaves = taxonomy.categories.filter((c) => c.isLeaf)
  const entries = leaves.map((leaf) => {
    const policy = AVAILABILITY_POLICY[leaf.key] ?? defaultAvailability(leaf.key, leaf.labels.en)
    const selectable = policy.state === "ENABLED" || policy.state === "ENABLED_SELF_DECLARED"
    return {
      categoryKey: leaf.key,
      proposedState: policy.state,
      selectableUnderState: selectable,
      evidenceSource: "docs/product-research/jnbk-regulated-services-launch-gates.md",
      policyClassification: policy.policy,
      regulatedRiskFlag: policy.regulatedRisk,
      credentialPosture: policy.credentialPosture,
      onSiteRiskFlag: policy.onSiteRisk,
      ownerReviewRequired: policy.ownerReviewRequired,
      reason: policy.reason,
    }
  })
  return {
    release: {
      id: AVAILABILITY_ID,
      domain: "services",
      version: "0.1.0-candidate.1",
      status: "candidate",
      generatedAt: "2026-08-05",
      source: "PR-RELEASES-R1 launch availability review overlay",
      activationRule:
        "Review-only candidate overlay; production selectors must not consume this artifact until owner approves R2 publication.",
    },
    entries,
  }
}

function buildManifest(schema, domain, currentReviewReleaseId, releases) {
  return {
    schema,
    domain,
    currentReviewReleaseId,
    releases,
  }
}

mkdirSync(RELEASES, { recursive: true })

const taxonomyReleasePath = join(RELEASES, `${TAXONOMY_RELEASE_ID}.json`)
const briefLegacyPath = join(RELEASES, `${BRIEF_LEGACY_ID}.json`)
const briefArabicPath = join(RELEASES, `${BRIEF_ARABIC_ID}.json`)
const availabilityPath = join(RELEASES, `${AVAILABILITY_ID}.json`)

copyImmutableFile(TAXONOMY_SOURCE, taxonomyReleasePath, {
  releaseId: TAXONOMY_RELEASE_ID,
})
copyImmutableFile(BRIEF_SOURCE, briefLegacyPath, {
  releaseId: BRIEF_LEGACY_ID,
})

const sourceBrief = JSON.parse(readFileSync(BRIEF_SOURCE, "utf8"))
const arabicBrief = buildArabicBriefCandidate(sourceBrief)
writeJson(briefArabicPath, arabicBrief)

const taxonomy = JSON.parse(readFileSync(taxonomyReleasePath, "utf8"))
const availability = buildAvailabilityOverlay(taxonomy)
writeJson(availabilityPath, availability)

const taxonomyManifest = buildManifest(
  "service-taxonomy-release-manifest/v1",
  "services",
  TAXONOMY_RELEASE_ID,
  [
    {
      id: TAXONOMY_RELEASE_ID,
      version: "0.1.0-candidate.1",
      status: "candidate",
      artifactPath: `data/taxonomy/services/releases/${TAXONOMY_RELEASE_ID}.json`,
      sha256: sha256(taxonomyReleasePath),
    },
  ]
)

const briefManifest = buildManifest(
  "service-brief-schema-release-manifest/v1",
  "services",
  BRIEF_ARABIC_ID,
  [
    {
      id: BRIEF_LEGACY_ID,
      version: "0.1.0-candidate.1",
      status: "candidate-translation-review-required",
      artifactPath: `data/taxonomy/services/releases/${BRIEF_LEGACY_ID}.json`,
      sha256: sha256(briefLegacyPath),
    },
    {
      id: BRIEF_ARABIC_ID,
      version: "0.1.0-candidate.2",
      status: "candidate-translation-review-required",
      artifactPath: `data/taxonomy/services/releases/${BRIEF_ARABIC_ID}.json`,
      sha256: sha256(briefArabicPath),
    },
  ]
)

writeJson(join(SERVICES, "service-taxonomy.release-manifest.json"), taxonomyManifest)
writeJson(join(SERVICES, "service-brief-schema.release-manifest.json"), briefManifest)

console.log(
  JSON.stringify(
    {
      taxonomyReleasePath,
      briefLegacyPath,
      briefArabicPath,
      availabilityPath,
      taxonomySha: sha256(taxonomyReleasePath),
      briefLegacySha: sha256(briefLegacyPath),
      briefArabicSha: sha256(briefArabicPath),
      availabilitySha: sha256(availabilityPath),
      availabilityCounts: Object.fromEntries(
        ["ENABLED", "ENABLED_SELF_DECLARED", "COMING_SOON", "DISABLED", "PROHIBITED"].map(
          (state) => [
            state,
            availability.entries.filter((e) => e.proposedState === state).length,
          ]
        )
      ),
    },
    null,
    2
  )
)
