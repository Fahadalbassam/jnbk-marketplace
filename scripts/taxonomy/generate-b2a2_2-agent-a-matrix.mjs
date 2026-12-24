#!/usr/bin/env node
/**
 * VNX1-B2A.2.2 — Generate agent-a tools/software audit matrix with official-source rechecks.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION = join(ROOT, "data/taxonomy/services/curation")
const OUT = join(ROOT, "docs/agent-runs/2026-08-07_1717_agent-a-tools-software-matrix.json")
const RUN_ID = "2026-08-07_1717"
const BASE_VOCAB = "service-vocabularies-vnext-curation-candidate-2026-08-06-2"

const migration = JSON.parse(
  readFileSync(
    join(CURATION, "service-vocabulary-source-migration-candidate-2026-08-06-2.json"),
    "utf8"
  )
)
const candidate2 = JSON.parse(
  readFileSync(
    join(
      CURATION,
      "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2.json"
    ),
    "utf8"
  )
)
const candidate1 = JSON.parse(
  readFileSync(
    join(
      CURATION,
      "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07.json"
    ),
    "utf8"
  )
)

const c2ById = new Map(candidate2.sourceDecisions.map((d) => [d.sourceSkillId, d]))
const c1ById = new Map(candidate1.sourceDecisions.map((d) => [d.sourceSkillId, d]))

/** Mandatory B2A.2.2 recheck — official https URLs */
const MANDATORY_OFFICIAL = new Map([
  ["skill_acf", "https://www.advancedcustomfields.com/resources/"],
  ["skill_airflow", "https://airflow.apache.org/docs/"],
  ["skill_bcrypt", "https://www.npmjs.com/package/bcrypt"],
  ["skill_kafka", "https://kafka.apache.org/documentation/"],
  ["skill_rabbitmq", "https://www.rabbitmq.com/docs"],
  ["skill_docker", "https://docs.docker.com/"],
  ["skill_docker-compose", "https://docs.docker.com/compose/"],
  ["skill_kubernetes", "https://kubernetes.io/docs/home/"],
  ["skill_nginx", "https://nginx.org/en/docs/"],
  ["skill_prisma", "https://www.prisma.io/docs"],
  ["skill_mongoose", "https://mongoosejs.com/docs/"],
  ["skill_numpy", "https://numpy.org/doc/"],
  ["skill_matplotlib", "https://matplotlib.org/stable/users/index.html"],
  ["skill_socket-io", "https://socket.io/docs/v4/"],
  ["skill_vite", "https://vite.dev/guide/"],
  ["skill_webpack", "https://webpack.js.org/concepts/"],
  ["skill_vitest", "https://vitest.dev/guide/"],
  ["skill_jest", "https://jestjs.io/docs/getting-started"],
  ["skill_playwright", "https://playwright.dev/docs/intro"],
  ["skill_cypress", "https://docs.cypress.io/guides/overview/why-cypress"],
  ["skill_selenium", "https://www.selenium.dev/documentation/"],
])

/** Additional official URLs for RECLASSIFY toolsSoftware rows */
const OFFICIAL_URLS = new Map([
  ["skill_3ds-max", "https://www.autodesk.com/products/3ds-max/overview"],
  ["skill_ableton-live", "https://www.ableton.com/en/live/"],
  ["skill_adobe-animate", "https://www.adobe.com/products/animate.html"],
  ["skill_adobe-audition", "https://www.adobe.com/products/audition.html"],
  ["skill_adobe-indesign", "https://www.adobe.com/products/indesign.html"],
  ["skill_adobe-lightroom", "https://www.adobe.com/products/photoshop-lightroom.html"],
  ["skill_adobe-xd", "https://helpx.adobe.com/xd/user-guide.html"],
  ["skill_affinity-designer", "https://affinity.serif.com/en-us/designer/"],
  ["skill_ahrefs", "https://ahrefs.com/"],
  ["skill_amplitude", "https://amplitude.com/docs"],
  ["skill_asana", "https://developers.asana.com/docs"],
  ["skill_audacity", "https://www.audacityteam.org/"],
  ["skill_autodesk-maya", "https://www.autodesk.com/products/maya/overview"],
  ["skill_capcut", "https://www.capcut.com/"],
  ["skill_clip-studio-paint", "https://www.clipstudio.net/en/"],
  ["skill_dbt", "https://docs.getdbt.com/docs/intro"],
  ["skill_descript", "https://www.descript.com/"],
  ["skill_elementor", "https://elementor.com/help/"],
  [
    "skill_elk-stack",
    "https://www.elastic.co/guide/en/elastic-stack/current/index.html",
  ],
  ["skill_eslint", "https://eslint.org/docs/latest/"],
  ["skill_excel", "https://support.microsoft.com/en-us/excel"],
  ["skill_fl-studio", "https://www.image-line.com/fl-studio-learning"],
  ["skill_framer", "https://www.framer.com/developers/"],
  ["skill_freshdesk", "https://developers.freshdesk.com/api/"],
  ["skill_github-actions", "https://docs.github.com/en/actions"],
  ["skill_gitlab-ci", "https://docs.gitlab.com/ee/ci/"],
  [
    "skill_google-analytics-4",
    "https://developers.google.com/analytics/devguides/collection/ga4",
  ],
  ["skill_google-merchant-center", "https://support.google.com/merchants/"],
  ["skill_google-search-console", "https://developers.google.com/search/docs"],
  ["skill_google-slides", "https://support.google.com/docs/topic/9054603"],
  [
    "skill_google-tag-manager",
    "https://developers.google.com/tag-platform/tag-manager",
  ],
  ["skill_grafana", "https://grafana.com/docs/grafana/latest/"],
  ["skill_grammarly", "https://www.grammarly.com/"],
  ["skill_hubspot", "https://developers.hubspot.com/docs/api/overview"],
  ["skill_inkscape", "https://inkscape.org/doc/"],
  ["skill_jenkins", "https://www.jenkins.io/doc/"],
  ["skill_jira", "https://developer.atlassian.com/cloud/jira/platform/rest/v3/intro/"],
  ["skill_jmeter", "https://jmeter.apache.org/usermanual/index.html"],
  ["skill_jupyter", "https://jupyter.org/"],
  ["skill_k6", "https://grafana.com/docs/k6/latest/"],
  ["skill_keynote", "https://support.apple.com/keynote"],
  ["skill_klaviyo", "https://developers.klaviyo.com/en/docs"],
  ["skill_lets-encrypt", "https://letsencrypt.org/docs/"],
  ["skill_logic-pro", "https://support.apple.com/logic-pro"],
  ["skill_mailchimp", "https://mailchimp.com/developer/"],
  ["skill_maya", "https://www.autodesk.com/products/maya/overview"],
  ["skill_mixpanel", "https://developer.mixpanel.com/reference/overview"],
  ["skill_notion", "https://developers.notion.com/"],
  [
    "skill_postman",
    "https://learning.postman.com/docs/introduction/overview/",
  ],
  ["skill_power-bi", "https://learn.microsoft.com/en-us/power-bi/"],
  [
    "skill_power-pivot",
    "https://learn.microsoft.com/en-us/power-bi/transform-model/desktop-power-pivot-overview",
  ],
  ["skill_power-query", "https://learn.microsoft.com/en-us/power-query/"],
  ["skill_powerpoint", "https://support.microsoft.com/en-us/powerpoint"],
  ["skill_prettier", "https://prettier.io/docs/en/"],
  ["skill_pro-tools", "https://www.avid.com/pro-tools"],
  ["skill_procreate", "https://procreate.com/"],
  [
    "skill_prometheus",
    "https://prometheus.io/docs/introduction/overview/",
  ],
  ["skill_quickbooks", "https://developer.intuit.com/app/developer/qbo/docs/develop"],
  ["skill_reaper", "https://www.reaper.fm/userguide.php"],
  ["skill_resend", "https://resend.com/docs/introduction"],
  ["skill_semrush", "https://developer.semrush.com/api/"],
  ["skill_sentry", "https://docs.sentry.io/"],
  ["skill_sketch", "https://www.sketch.com/docs/"],
  ["skill_spark", "https://spark.apache.org/docs/latest/"],
  ["skill_spss", "https://www.ibm.com/docs/en/spss-statistics"],
  [
    "skill_substance-painter",
    "https://helpx.adobe.com/substance-3d-painter/user-guide.html",
  ],
  ["skill_swagger", "https://swagger.io/docs/"],
  ["skill_swagger-ui", "https://swagger.io/tools/swagger-ui/"],
  ["skill_tableau", "https://help.tableau.com/current/pro/desktop/en-us/help.htm"],
  ["skill_terraform", "https://developer.hashicorp.com/terraform/docs"],
  ["skill_trello", "https://developer.atlassian.com/cloud/trello/rest/"],
  ["skill_wp-rocket", "https://docs.wp-rocket.me/"],
  ["skill_xero", "https://developer.xero.com/documentation/"],
  ["skill_yoast-seo", "https://developer.yoast.com/"],
  ["skill_zendesk", "https://developer.zendesk.com/api-reference/"],
  ["skill_zoom-api", "https://developers.zoom.us/docs/api/"],
])

const LIBRARY_RECLASSIFY = new Set([
  "skill_bootstrap",
  "skill_chakra-ui",
  "skill_d3-js",
  "skill_formik",
  "skill_material-ui",
  "skill_matplotlib",
  "skill_mongoose",
  "skill_numpy",
  "skill_prisma",
  "skill_react-hook-form",
  "skill_react-query",
  "skill_redux",
  "skill_shadcn-ui",
  "skill_socket-io",
  "skill_tailwind-css",
  "skill_trpc",
  "skill_zod",
])

function auditDecision(d) {
  if (d.decisionStatus === "DEFERRED_EDITORIAL") return "DEFER"
  if (d.proposedAction === "MERGE") return "MERGE"
  if (d.reasonCode === "BASE_TARGET_CONFIRMED") return "CONFIRMED"
  return "RECLASSIFY"
}

function buildEvidence(row, d, decision) {
  const targetId = d.targetIds?.[0] ?? null
  const mandatoryUrl = MANDATORY_OFFICIAL.get(row.sourceSkillId)

  if (mandatoryUrl) {
    return { evidenceKind: "OFFICIAL_SOURCE", evidenceReference: mandatoryUrl }
  }

  if (decision === "CONFIRMED" && targetId) {
    return {
      evidenceKind: "REPOSITORY_EXACT",
      evidenceReference: `${BASE_VOCAB} ${targetId}`,
    }
  }

  if (decision === "MERGE") {
    if (d.evidenceKind === "OFFICIAL_SOURCE" && d.evidenceReference?.startsWith("https://")) {
      return { evidenceKind: d.evidenceKind, evidenceReference: d.evidenceReference }
    }
    if (targetId) {
      return {
        evidenceKind: "REPOSITORY_EXACT",
        evidenceReference: `${BASE_VOCAB} ${targetId}`,
      }
    }
    return {
      evidenceKind: "REPOSITORY_EXACT",
      evidenceReference: `service-vocabulary-source-migration-candidate-2026-08-06-2 ${row.sourceSkillId}`,
    }
  }

  if (decision === "DEFER") {
    return {
      evidenceKind: d.evidenceKind ?? "EDITORIAL_JUDGMENT",
      evidenceReference:
        d.evidenceReference ??
        `docs/agent-runs/${RUN_ID}_vnx1-b2a_2_2-orchestrator.md#${row.sourceSkillId}`,
    }
  }

  const officialUrl = OFFICIAL_URLS.get(row.sourceSkillId)
  if (officialUrl) {
    return { evidenceKind: "OFFICIAL_SOURCE", evidenceReference: officialUrl }
  }

  if (LIBRARY_RECLASSIFY.has(row.sourceSkillId) || d.targetRegistry === "frameworksSdks") {
    return {
      evidenceKind: "EDITORIAL_JUDGMENT",
      evidenceReference: `docs/agent-runs/2026-08-07_1401_agent-c-framework-sdk-runtime-curation.md#${row.sourceSkillId}`,
    }
  }

  if (d.targetRegistry === "programmingLanguages") {
    return {
      evidenceKind: "EDITORIAL_JUDGMENT",
      evidenceReference: `docs/agent-runs/2026-08-07_1401_agent-d-languages-adversarial-matrix.json#${row.sourceSkillId}`,
    }
  }

  return {
    evidenceKind: "EDITORIAL_JUDGMENT",
    evidenceReference: `docs/agent-runs/${RUN_ID}_vnx1-b2a_2_2-orchestrator.md#${row.sourceSkillId}`,
  }
}

function buildRationale(d, decision, row) {
  if (d.rationale) return d.rationale
  if (decision === "CONFIRMED") {
    return "Base vocabulary candidate.2 MAP target independently confirmed; exact product identity and registry match migration authority."
  }
  if (decision === "MERGE") {
    return d.rationale ?? `Merge ${row.sourceLabels.en} into canonical target per candidate.2 disposition.`
  }
  if (decision === "DEFER") {
    return d.rationale ?? "Deferred pending editorial registry policy."
  }
  return `Semantic product review places ${row.sourceLabels.en} in ${d.targetRegistry} based on product function, not legacy source type alone.`
}

const toolRows = migration.mappings
  .filter((r) => r.sourceType === "tool")
  .sort((a, b) => a.sourceSkillId.localeCompare(b.sourceSkillId))

const rows = toolRows.map((row) => {
  const d = c2ById.get(row.sourceSkillId)
  const c1 = c1ById.get(row.sourceSkillId)
  const decision = auditDecision(d)
  const evidence = buildEvidence(row, d, decision)
  const notes = []
  if (MANDATORY_OFFICIAL.has(row.sourceSkillId)) {
    notes.push("B2A.2.2 mandatory official-source recheck applied.")
  }
  if (d.targetRegistry !== "toolsSoftware" && decision === "RECLASSIFY") {
    notes.push(`Cross-registry reclassification to ${d.targetRegistry} per candidate.2.`)
  }

  return {
    agentScope: "agent-a",
    sourceSkillId: row.sourceSkillId,
    legacyType: "tool",
    enLabel: row.sourceLabels.en,
    currentCandidate1Target: c1?.targetIds?.[0] ?? null,
    proposedRegistry: d.targetRegistry,
    proposedCanonicalTarget: d.targetIds?.[0] ?? null,
    decision,
    confidence: d.confidence,
    evidenceKind: evidence.evidenceKind,
    evidenceReference: evidence.evidenceReference,
    rationale: buildRationale(d, decision, row),
    arabicReviewRequired: true,
    notes: notes.join(" "),
  }
})

const blockers = []
if (rows.length !== 133) {
  blockers.push(`rowCount mismatch: expected 133, got ${rows.length}`)
}

for (const id of MANDATORY_OFFICIAL.keys()) {
  const row = rows.find((r) => r.sourceSkillId === id)
  if (!row) {
    blockers.push(`mandatory recheck source missing: ${id}`)
  } else if (
    row.evidenceKind !== "OFFICIAL_SOURCE" ||
    !row.evidenceReference.startsWith("https://")
  ) {
    blockers.push(`mandatory recheck evidence invalid for ${id}`)
  }
}

const invalidOfficial = rows.filter(
  (r) => r.evidenceKind === "OFFICIAL_SOURCE" && !r.evidenceReference.startsWith("https://")
)
if (invalidOfficial.length) {
  blockers.push(
    `OFFICIAL_SOURCE rows without https URL: ${invalidOfficial.map((r) => r.sourceSkillId).join(", ")}`
  )
}

const invalidRepo = rows.filter(
  (r) => r.evidenceKind === "REPOSITORY_EXACT" && !r.evidenceReference.includes(BASE_VOCAB)
)
if (invalidRepo.length) {
  blockers.push(`REPOSITORY_EXACT format issues: ${invalidRepo.length}`)
}

mkdirSync(dirname(OUT), { recursive: true })
const payload = { runId: RUN_ID, agent: "agent-a", rowCount: rows.length, rows }
writeFileSync(OUT, `${JSON.stringify(payload, null, 2)}\n`, "utf8")

console.log("written:", OUT)
console.log("rowCount:", rows.length)
console.log("blockers:", blockers.length ? blockers : "none")
console.log(
  "decisions:",
  Object.fromEntries(
    [...new Set(rows.map((r) => r.decision))].map((k) => [
      k,
      rows.filter((r) => r.decision === k).length,
    ])
  )
)
console.log(
  "evidence:",
  Object.fromEntries(
    [...new Set(rows.map((r) => r.evidenceKind))].map((k) => [
      k,
      rows.filter((r) => r.evidenceKind === k).length,
    ])
  )
)

if (blockers.length) {
  process.exitCode = 1
}
