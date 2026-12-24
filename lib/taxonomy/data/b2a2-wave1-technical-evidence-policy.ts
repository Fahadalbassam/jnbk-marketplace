import type { ServiceVocabularyDomainCurationEvidenceKind } from "@/lib/taxonomy/data/service-vocabulary-domain-curation-types"
import type { ServiceVocabularyMigrationConfidence } from "@/lib/taxonomy/data/service-vocabulary-curation-types"

/** Approved hostnames for OFFICIAL_SOURCE evidence references. */
export const B2A2_OFFICIAL_SOURCE_HOST_ALLOWLIST = [
  "ableton.com",
  "adobe.com",
  "advancedcustomfields.com",
  "affinity.serif.com",
  "ahrefs.com",
  "airflow.apache.org",
  "amplitude.com",
  "angular.io",
  "apache.org",
  "apple.com",
  "astro.build",
  "atlassian.com",
  "audacityteam.org",
  "auth0.com",
  "autodesk.com",
  "avid.com",
  "aws.amazon.com",
  "azure.microsoft.com",
  "capcut.com",
  "clipstudio.net",
  "cloud.google.com",
  "cloudflare.com",
  "cypress.io",
  "daringfireball.net",
  "dbt.com",
  "descript.com",
  "developer.apple.com",
  "developer.hashicorp.com",
  "developer.intuit.com",
  "developer.mozilla.org",
  "developer.mixpanel.com",
  "developer.semrush.com",
  "developer.xero.com",
  "developer.zoom.us",
  "developers.asana.com",
  "developers.cloudflare.com",
  "developers.freshdesk.com",
  "developers.google.com",
  "developers.hubspot.com",
  "developers.klaviyo.com",
  "developers.notion.com",
  "developers.zoom.us",
  "docker.com",
  "docs.cypress.io",
  "docs.docker.com",
  "docs.getdbt.com",
  "docs.sentry.io",
  "docs.snowflake.com",
  "docs.wp-rocket.me",
  "dotnet.microsoft.com",
  "elastic.co",
  "elementor.com",
  "eslint.org",
  "expressjs.com",
  "facebook.com",
  "firebase.google.com",
  "flask.palletsprojects.com",
  "framer.com",
  "gatsbyjs.com",
  "getdbt.com",
  "github.com",
  "gitlab.com",
  "google.com",
  "grafana.com",
  "grammarly.com",
  "help.tableau.com",
  "helpx.adobe.com",
  "html.spec.whatwg.org",
  "ibm.com",
  "image-line.com",
  "inkscape.org",
  "ionicframework.com",
  "jenkins.io",
  "jestjs.io",
  "jmeter.apache.org",
  "jupyter.org",
  "kafka.apache.org",
  "kotlinlang.org",
  "kubernetes.io",
  "learn.microsoft.com",
  "letsencrypt.org",
  "mailchimp.com",
  "matplotlib.org",
  "microsoft.com",
  "mixpanel.com",
  "mongodb.com",
  "mongoosejs.com",
  "mysql.com",
  "nextjs.org",
  "nginx.org",
  "nodejs.org",
  "notion.com",
  "npmjs.com",
  "numpy.org",
  "nuxt.com",
  "playwright.dev",
  "pmnd.rs",
  "postman.com",
  "postgresql.org",
  "prettier.io",
  "prisma.io",
  "procreate.com",
  "prometheus.io",
  "rabbitmq.com",
  "react.dev",
  "reactjs.org",
  "redis.io",
  "remix.run",
  "reaper.fm",
  "resend.com",
  "rubyonrails.org",
  "sass-lang.com",
  "selenium.dev",
  "shopify.dev",
  "sketch.com",
  "socket.io",
  "spark.apache.org",
  "stripe.com",
  "supabase.com",
  "support.apple.com",
  "support.google.com",
  "support.microsoft.com",
  "svelte.dev",
  "swagger.io",
  "tableau.com",
  "trpc.io",
  "vercel.com",
  "vite.dev",
  "vitest.dev",
  "vuejs.org",
  "webpack.js.org",
  "w3.org",
  "yoast.com",
  "business-api.tiktok.com",
  "developer.adobe.com",
  "developer.bigcommerce.com",
  "developer.x.com",
  "developers.facebook.com",
  "developers.snap.com",
  "next-auth.js.org",
  "platform.zapier.com",
  "polaris.shopify.com",
  "toonboom.com",
  "twilio.com",
  "woocommerce.com",
  "zoom.us",
  "zustand.docs.pmnd.rs",
] as const

export type B2A2OfficialSourceHost =
  (typeof B2A2_OFFICIAL_SOURCE_HOST_ALLOWLIST)[number]

const ALLOWED_HOSTS = new Set<string>(B2A2_OFFICIAL_SOURCE_HOST_ALLOWLIST)

export function parseOfficialSourceUrl(
  evidenceReference: string
): URL | null {
  try {
    const url = new URL(evidenceReference)
    if (url.protocol !== "https:") {
      return null
    }
    return url
  } catch {
    return null
  }
}

export function isAllowedOfficialSourceHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase()
  if (ALLOWED_HOSTS.has(normalized)) {
    return true
  }
  for (const allowed of B2A2_OFFICIAL_SOURCE_HOST_ALLOWLIST) {
    if (normalized === allowed || normalized.endsWith(`.${allowed}`)) {
      return true
    }
  }
  return false
}

export function validateOfficialSourceReference(
  evidenceReference: string
): boolean {
  const url = parseOfficialSourceUrl(evidenceReference)
  if (!url) {
    return false
  }
  return isAllowedOfficialSourceHost(url.hostname)
}

export function validateRepositoryExactReference(
  evidenceReference: string,
  targetIds: readonly string[]
): boolean {
  if (!evidenceReference.includes("service-vocabularies-vnext-curation-candidate-2026-08-06-2")) {
    return false
  }
  if (evidenceReference.includes("service-vocabulary-source-migration-candidate-2026-08-06-2")) {
    return true
  }
  return targetIds.some((targetId) => evidenceReference.includes(targetId))
}

export function validateEditorialJudgmentConfidence(
  confidence: ServiceVocabularyMigrationConfidence,
  evidenceKind: ServiceVocabularyDomainCurationEvidenceKind
): boolean {
  if (evidenceKind !== "EDITORIAL_JUDGMENT") {
    return true
  }
  return (
    confidence === "MEDIUM" ||
    confidence === "LOW" ||
    confidence === "EDITORIAL_REVIEW_REQUIRED"
  )
}
