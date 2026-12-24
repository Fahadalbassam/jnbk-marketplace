#!/usr/bin/env node
/**
 * PR-RELEASES R1.2 artifact generator.
 * Produces explicit allowlist availability candidate and owner-review evidence.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import latinAllowlistJson from "../../data/taxonomy/services/brief-editorial-latin-allowlist.json" with {
  type: "json",
}
import allowlistJson from "../../data/taxonomy/services/standard-digital-proposed-allowlist.json" with {
  type: "json",
}
import {
  writeImmutableJson,
  writeImmutableText,
  writeManifestJson,
  refuseHistoricalManifestMutation,
} from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const SERVICES = join(ROOT, "data/taxonomy/services")
const RELEASES = join(SERVICES, "releases")
const DOCS = join(ROOT, "docs/release-reviews")

const AVAILABILITY_ID =
  "service-launch-availability-review-candidate-2026-08-05-3"
const OWNER_REVIEW_DOC =
  "docs/release-reviews/2026-08-05_services-release-r1_2-owner-review.md"
const ALLOWLIST_ANCHOR = "standard-digital-proposed-allowlist"
const FAIL_CLOSED_ANCHOR = "fail-closed-defaults"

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

const STANDARD_DIGITAL_PROPOSED_ALLOWLIST = new Set(allowlistJson.categoryKeys)
const CANONICAL_LATIN = new Set(
  latinAllowlistJson.tokens.map((token) => token.toLowerCase())
)

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function resolveProposedState(categoryKey) {
  if (STANDARD_DIGITAL_PROPOSED_ALLOWLIST.has(categoryKey)) {
    return "ENABLED"
  }
  return "COMING_SOON"
}

function isOnSiteRiskKey(categoryKey) {
  return (
    categoryKey === "lifestyle.coaching" ||
    categoryKey === "lifestyle.fitness-nutrition" ||
    categoryKey === "lifestyle.events"
  )
}

function isRegulatedRiskKey(categoryKey) {
  return COMING_SOON_KEYS.has(categoryKey)
}

function buildAvailabilityOverlay(taxonomy) {
  const leaves = taxonomy.categories
    .filter((category) => category.isLeaf)
    .sort((a, b) => a.key.localeCompare(b.key))

  const entries = leaves.map((leaf) => {
    const proposedState = resolveProposedState(leaf.key)
    const comingSoon = proposedState === "COMING_SOON"
    return {
      categoryKey: leaf.key,
      proposedState,
      selectableUnderState: proposedState === "ENABLED",
      evidenceSource: comingSoon
        ? `${OWNER_REVIEW_DOC}#${FAIL_CLOSED_ANCHOR}`
        : `${OWNER_REVIEW_DOC}#${ALLOWLIST_ANCHOR}`,
      policyClassification: comingSoon
        ? "FAIL_CLOSED_PENDING_OWNER_REVIEW"
        : "STANDARD_DIGITAL_PROPOSED_ALLOWLIST",
      regulatedRiskFlag: isRegulatedRiskKey(leaf.key),
      credentialPosture: comingSoon ? "POLICY_EVIDENCE_REQUIRED" : "NONE",
      onSiteRiskFlag: isOnSiteRiskKey(leaf.key),
      ownerReviewRequired: true,
      reason: comingSoon
        ? `Fail-closed R1.2 review overlay: ${leaf.labels.en} is absent from the explicit proposed allowlist and requires owner/legal policy approval before enablement.`
        : `Explicit standard-digital proposed allowlist entry for ${leaf.labels.en}; owner mapping approval still required.`,
    }
  })

  const enabledCount = entries.filter(
    (entry) => entry.proposedState === "ENABLED"
  ).length
  const comingSoonCount = entries.filter(
    (entry) => entry.proposedState === "COMING_SOON"
  ).length

  return {
    release: {
      id: AVAILABILITY_ID,
      domain: "services",
      version: "0.1.0-candidate.3",
      status: "candidate",
      generatedAt: "2026-08-05",
      source: "PR-RELEASES-R1.2 explicit allowlist availability review overlay",
      activationRule:
        "Default-deny availability overlay; ENABLED requires explicit allowlist membership and owner approval.",
      allowlist: {
        standardDigitalProposedCount: enabledCount,
        enabledSelfDeclaredProposedCount: 0,
        comingSoonCount,
        standardDigitalProposedAllowlistSource:
          "data/taxonomy/services/standard-digital-proposed-allowlist.json",
      },
    },
    entries,
  }
}

function buildOwnerReviewMarkdown(taxonomy, availability) {
  const leaves = taxonomy.categories
    .filter((category) => category.isLeaf)
    .sort((a, b) => a.key.localeCompare(b.key))

  const matrixRows = leaves.map((leaf) => {
    const entry = availability.entries.find(
      (item) => item.categoryKey === leaf.key
    )
    return [
      leaf.key,
      leaf.labels.en,
      leaf.labels.ar,
      entry.proposedState,
      entry.selectableUnderState ? "yes" : "no",
      entry.policyClassification,
      entry.regulatedRiskFlag ? "review-required" : "none",
      entry.onSiteRiskFlag ? "review-required" : "none",
      entry.credentialPosture,
      entry.evidenceSource,
      entry.reason,
      "[ ]",
    ]
  })

  const allowlistLines = [...STANDARD_DIGITAL_PROPOSED_ALLOWLIST]
    .sort()
    .map((key) => `- \`${key}\``)
    .join("\n")

  const header = [
    "---",
    'title: "Services Release R1.2 Owner Review Pack"',
    'status: "R1.2 TECHNICAL REVIEW FOUNDATION COMPLETE — OWNER EDITORIAL AND 68-ROW AVAILABILITY APPROVAL REQUIRED"',
    'owner: "Founder / Product"',
    'last_reviewed: "2026-08-05"',
    "---",
    "",
    "# Services release R1.2 owner review pack",
    "",
    "> **R1.2 technical foundation only.** No `published` artifacts. Owner editorial and availability decisions remain open.",
    "",
    "## Status",
    "",
    "- PR-RELEASES: **R1.2 TECHNICAL REVIEW FOUNDATION COMPLETE — OWNER EDITORIAL AND 68-ROW AVAILABILITY APPROVAL REQUIRED**",
    "- R2: **BLOCKED PENDING OWNER APPROVAL**",
    "- T2B3: **BLOCKED** on PR-RELEASES R2, PR-PRICING, PR-RETENTION",
    "",
    `<a id="${ALLOWLIST_ANCHOR}" />`,
    "",
    "## standard-digital-proposed-allowlist",
    "",
    "Explicit curated category keys proposed as `ENABLED` for owner review only. Absence defaults to `COMING_SOON`.",
    "",
    allowlistLines,
    "",
    `<a id="${FAIL_CLOSED_ANCHOR}" />`,
    "",
    "## fail-closed-defaults",
    "",
    "Categories absent from the explicit allowlist remain `COMING_SOON`, `selectableUnderState=false`, and `ownerReviewRequired=true`.",
    "",
    "## Owner availability matrix (68 leaves)",
    "",
    "| Category key | English label | Arabic label | Proposed state | Selectable after approval | Policy classification | Regulated-risk decision | On-site-risk decision | Credential posture | Evidence/review source | Rationale | Owner decision |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
  ]

  const tableLines = matrixRows.map((row) => `| ${row.join(" | ")} |`)
  return `${header.join("\n")}\n${tableLines.join("\n")}\n`
}

const taxonomy = JSON.parse(
  readFileSync(
    join(RELEASES, "service-taxonomy-legacy-core-candidate-2026-07-30.json"),
    "utf8"
  )
)

const availability = buildAvailabilityOverlay(taxonomy)
const availabilityPath = join(RELEASES, `${AVAILABILITY_ID}.json`)
const availabilityWritten = writeImmutableJson(availabilityPath, availability, {
  releaseId: AVAILABILITY_ID,
})

const ownerReviewPath = join(DOCS, "2026-08-05_services-release-r1_2-owner-review.md")
const ownerReviewMarkdown = buildOwnerReviewMarkdown(taxonomy, availability)
const ownerReviewWritten = writeImmutableText(
  ownerReviewPath,
  ownerReviewMarkdown,
  {
    releaseId: "owner-review-r1_2",
  }
)

const priorAvailabilityHashes = {
  "service-launch-availability-review-candidate-2026-08-05": sha256File(
    join(
      RELEASES,
      "service-launch-availability-review-candidate-2026-08-05.json"
    )
  ),
  "service-launch-availability-review-candidate-2026-08-05-2": sha256File(
    join(
      RELEASES,
      "service-launch-availability-review-candidate-2026-08-05-2.json"
    )
  ),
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
      sha256: priorAvailabilityHashes[
        "service-launch-availability-review-candidate-2026-08-05"
      ],
    },
    {
      id: "service-launch-availability-review-candidate-2026-08-05-2",
      version: "0.1.0-candidate.2",
      status: "candidate",
      artifactPath:
        "data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05-2.json",
      sha256: priorAvailabilityHashes[
        "service-launch-availability-review-candidate-2026-08-05-2"
      ],
    },
    {
      id: AVAILABILITY_ID,
      version: "0.1.0-candidate.3",
      status: "candidate",
      artifactPath: `data/taxonomy/services/releases/${AVAILABILITY_ID}.json`,
      sha256: availabilityWritten.sha256,
    },
  ],
}

if (!refuseHistoricalManifestMutation(SERVICES, "prepare-pr-releases-r1_2")) {
  writeManifestJson(
    join(SERVICES, "service-launch-availability.release-manifest.json"),
    availabilityManifest,
    {
      ...priorAvailabilityHashes,
      [AVAILABILITY_ID]: availabilityWritten.sha256,
    }
  )
}

console.log(
  JSON.stringify(
    {
      availabilityPath,
      availabilitySha: availabilityWritten.sha256,
      ownerReviewPath,
      ownerReviewSha: ownerReviewWritten.sha256,
      enabledAllowlistCount: STANDARD_DIGITAL_PROPOSED_ALLOWLIST.size,
      canonicalLatinCount: CANONICAL_LATIN.size,
      matrixRows: availability.entries.length,
    },
    null,
    2
  )
)
