#!/usr/bin/env node
/**
 * VNX1-B2A.2.2 — Build explicit 222-source decision registry from agent matrices.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const CURATION = join(ROOT, "data/taxonomy/services/curation")
const AGENT_RUNS = join(ROOT, "docs/agent-runs")
const RUN_ID = "2026-08-07_1717"
const REGISTRY_ID = "b2a2-wave1-technical-explicit-decision-registry-2026-08-07"
const BASE_VOCAB = "service-vocabularies-vnext-curation-candidate-2026-08-06-2"

const EXPLICIT_OFFICIAL_URLS = new Map([
  ["skill_asp-net", "https://dotnet.microsoft.com/en-us/apps/aspnet"],
  ["skill_astro", "https://docs.astro.build/"],
  ["skill_aws", "https://aws.amazon.com/documentation/"],
  ["skill_azure", "https://learn.microsoft.com/en-us/azure/"],
  [
    "skill_azure-data-factory",
    "https://learn.microsoft.com/en-us/azure/data-factory/introduction",
  ],
  ["skill_bigcommerce", "https://developer.bigcommerce.com/docs"],
  ["skill_cloudflare-r2", "https://developers.cloudflare.com/r2/"],
  ["skill_cloudflare-waf", "https://developers.cloudflare.com/waf/"],
  ["skill_express-js", "https://expressjs.com/"],
  ["skill_firebase-auth", "https://firebase.google.com/docs/auth"],
  ["skill_flask", "https://flask.palletsprojects.com/"],
  ["skill_gatsby", "https://www.gatsbyjs.com/docs/"],
  ["skill_google-ads", "https://developers.google.com/google-ads/api/docs/start"],
  [
    "skill_google-shopping",
    "https://developers.google.com/merchant/api/guides/quickstart",
  ],
  ["skill_ionic", "https://ionicframework.com/docs"],
  ["skill_kotlin-multiplatform", "https://kotlinlang.org/docs/multiplatform.html"],
  ["skill_magento", "https://developer.adobe.com/commerce/php/coding-standards/"],
  ["skill_meta-ads", "https://developers.facebook.com/docs/marketing-api/"],
  ["skill_nextauth", "https://next-auth.js.org/"],
  ["skill_nuxt", "https://nuxt.com/docs"],
  ["skill_remix", "https://remix.run/docs/en/main"],
  ["skill_ruby-on-rails", "https://guides.rubyonrails.org/"],
  ["skill_shopify-admin-api", "https://shopify.dev/docs/api/admin"],
  ["skill_shopify-hydrogen", "https://shopify.dev/docs/custom-storefronts/hydrogen"],
  ["skill_shopify-polaris", "https://polaris.shopify.com/"],
  [
    "skill_snapchat-ads",
    "https://developers.snap.com/api/marketing-api/Ads-API/introduction",
  ],
  ["skill_stripe", "https://stripe.com/docs"],
  ["skill_stripe-api", "https://stripe.com/docs/api"],
  ["skill_stripe-checkout", "https://stripe.com/docs/payments/checkout"],
  ["skill_stripe-elements", "https://stripe.com/docs/payments/elements"],
  ["skill_svelte", "https://svelte.dev/docs"],
  ["skill_sveltekit", "https://svelte.dev/docs/kit"],
  [
    "skill_tiktok-ads",
    "https://business-api.tiktok.com/portal/docs",
  ],
  ["skill_toon-boom-harmony", "https://www.toonboom.com/products/harmony"],
  ["skill_trpc", "https://trpc.io/docs"],
  ["skill_twilio", "https://www.twilio.com/docs"],
  ["skill_vue-js", "https://vuejs.org/guide/introduction.html"],
  ["skill_whatsapp-api", "https://developers.facebook.com/docs/whatsapp"],
  ["skill_woocommerce", "https://woocommerce.com/documentation/"],
  [
    "skill_x-twitter-marketing",
    "https://developer.x.com/en/docs/twitter-ads-api",
  ],
  ["skill_xamarin", "https://learn.microsoft.com/en-us/xamarin/"],
  ["skill_youtube-ads", "https://developers.google.com/google-ads/api/docs/start"],
  ["skill_youtube-marketing", "https://developers.google.com/youtube/v3"],
  ["skill_zapier", "https://platform.zapier.com/docs"],
  ["skill_zoom-api", "https://developers.zoom.us/docs/api/"],
  ["skill_zustand", "https://zustand.docs.pmnd.rs/"],
])

function loadMatrix(filename) {
  return JSON.parse(readFileSync(join(AGENT_RUNS, filename), "utf8"))
}

function isHttpsUrl(value) {
  return typeof value === "string" && value.startsWith("https://")
}

function normalizeEvidence(row, candidate2Decision) {
  if (EXPLICIT_OFFICIAL_URLS.has(row.sourceSkillId)) {
    return {
      evidenceKind: "OFFICIAL_SOURCE",
      evidenceReference: EXPLICIT_OFFICIAL_URLS.get(row.sourceSkillId),
    }
  }
  if (
    row.evidenceKind === "OFFICIAL_SOURCE" &&
    !isHttpsUrl(row.evidenceReference) &&
    candidate2Decision.evidenceReference?.startsWith("https://")
  ) {
    return {
      evidenceKind: "OFFICIAL_SOURCE",
      evidenceReference: candidate2Decision.evidenceReference,
    }
  }
  return {
    evidenceKind: row.evidenceKind,
    evidenceReference: row.evidenceReference,
  }
}

function classificationFor(decision, registry) {
  if (decision.curationEvidenceClassification === "semantic-product-review") {
    return "explicit-evidence-review"
  }
  if (decision.curationEvidenceClassification) {
    return decision.curationEvidenceClassification
  }
  if (decision.decisionStatus === "DEFERRED_EDITORIAL") {
    return "editorial-defer"
  }
  if (decision.proposedAction === "MERGE") {
    return "alias-or-product-surface-merge"
  }
  if (decision.reasonCode === "BASE_TARGET_CONFIRMED") {
    return "base-target-confirmed"
  }
  if (registry === "frameworksSdks" && decision.legacySourceType === "tool") {
    return "library-sdk-reclassification"
  }
  if (registry === "toolsSoftware" && decision.legacySourceType === "platform") {
    return "database-engine-software"
  }
  return "explicit-evidence-review"
}

function main() {
  const candidate2 = JSON.parse(
    readFileSync(
      join(
        CURATION,
        "service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2.json"
      ),
      "utf8"
    )
  )
  const migration = JSON.parse(
    readFileSync(
      join(CURATION, "service-vocabulary-source-migration-candidate-2026-08-06-2.json"),
      "utf8"
    )
  )

  const matrixFiles = [
    `${RUN_ID}_agent-a-tools-software-matrix.json`,
    `${RUN_ID}_agent-b-platform-matrix.json`,
    `${RUN_ID}_agent-c-framework-runtime-matrix.json`,
    `${RUN_ID}_agent-d-languages-adversarial-matrix.json`,
  ]

  const matrixById = new Map()
  for (const file of matrixFiles) {
    const matrix = loadMatrix(file)
    for (const row of matrix.rows) {
      matrixById.set(row.sourceSkillId, row)
    }
  }

  const c2ById = new Map(candidate2.sourceDecisions.map((d) => [d.sourceSkillId, d]))
  const technicalRows = migration.mappings
    .filter((row) =>
      ["tool", "platform", "framework", "language", "runtime"].includes(row.sourceType)
    )
    .sort((a, b) => a.sourceSkillId.localeCompare(b.sourceSkillId))

  if (technicalRows.length !== 222) {
    throw new Error(`Expected 222 technical rows, found ${technicalRows.length}`)
  }

  const decisions = []
  const errors = []

  for (const row of technicalRows) {
    const matrixRow = matrixById.get(row.sourceSkillId)
    const c2 = c2ById.get(row.sourceSkillId)
    if (!matrixRow) {
      errors.push(`${row.sourceSkillId}: missing agent matrix row`)
      continue
    }
    if (!c2) {
      errors.push(`${row.sourceSkillId}: missing candidate.2 decision`)
      continue
    }

    const evidence = normalizeEvidence(matrixRow, c2)
    if (evidence.evidenceKind === "OFFICIAL_SOURCE" && !isHttpsUrl(evidence.evidenceReference)) {
      errors.push(`${row.sourceSkillId}: OFFICIAL_SOURCE requires https URL`)
    }
    if (
      evidence.evidenceKind === "REPOSITORY_EXACT" &&
      !evidence.evidenceReference.includes(BASE_VOCAB) &&
      !evidence.evidenceReference.includes(
        "service-vocabulary-source-migration-candidate-2026-08-06-2"
      )
    ) {
      errors.push(`${row.sourceSkillId}: REPOSITORY_EXACT missing artifact id`)
    }
    if (
      evidence.evidenceKind === "EDITORIAL_JUDGMENT" &&
      c2.confidence === "HIGH"
    ) {
      errors.push(`${row.sourceSkillId}: EDITORIAL_JUDGMENT cannot pair with HIGH confidence`)
    }

    decisions.push({
      sourceSkillId: row.sourceSkillId,
      decisionStatus: c2.decisionStatus,
      proposedAction: c2.proposedAction,
      targetIds: [...c2.targetIds],
      targetRegistry: c2.targetRegistry,
      confidence: c2.confidence,
      reasonCode: c2.reasonCode,
      rationale: matrixRow.rationale || c2.rationale,
      evidenceKind: evidence.evidenceKind,
      evidenceReference: evidence.evidenceReference,
      curationEvidenceClassification: classificationFor(c2, c2.targetRegistry),
      nativeReviewRequired: true,
    })
  }

  if (errors.length > 0) {
    console.error(errors.join("\n"))
    throw new Error(`Registry build failed with ${errors.length} errors`)
  }

  if (decisions.length !== 222) {
    throw new Error(`Expected 222 explicit decisions, found ${decisions.length}`)
  }

  const sourceSkillIds = decisions.map((d) => d.sourceSkillId)
  const digest = createHash("sha256")
    .update(sourceSkillIds.join("\n"), "utf8")
    .digest("hex")

  const registry = {
    schema: "b2a2-wave1-technical-explicit-decision-registry/v1",
    id: REGISTRY_ID,
    runId: RUN_ID,
    generatedAt: "2026-08-07",
    timezone: "Asia/Riyadh",
    sourceSkillCount: 222,
    sourceScopeDigestSha256: digest,
    decisions,
  }

  const outPath = join(CURATION, `${REGISTRY_ID}.json`)
  writeImmutableJson(outPath, registry, { releaseId: REGISTRY_ID })
  const sha256 = createHash("sha256").update(readFileSync(outPath)).digest("hex")

  console.log(
    JSON.stringify(
      {
        path: outPath,
        sha256,
        decisionCount: decisions.length,
        evidenceKinds: Object.fromEntries(
          [...new Set(decisions.map((d) => d.evidenceKind))].map((kind) => [
            kind,
            decisions.filter((d) => d.evidenceKind === kind).length,
          ])
        ),
      },
      null,
      2
    )
  )
}

main()
