#!/usr/bin/env node
/**
 * VNX1-E3 — Compose the five curated 2026-08-17 successor candidates into a
 * single immutable review bundle with verified sha256 closure over every
 * component. Candidate-only: not manifest-listed, owner-approved, published,
 * runtime-resolvable, or selectable.
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const RELEASES = join(ROOT, "data/taxonomy/services/releases")
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")

const BUNDLE_ID = "service-release-bundle-vnext-review-candidate-2026-08-17"
const BUNDLE_VERSION = "0.2.1-candidate.1"
const GENERATED_AT = "2026-08-17"

const COMPONENTS = [
  {
    key: "taxonomy",
    id: "service-taxonomy-vnext-structure-candidate-2026-08-17",
    dir: RELEASES,
    predecessorId: "service-taxonomy-vnext-structure-candidate-2026-08-06-2",
    predecessorSha256: "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6",
  },
  {
    key: "gigSchema",
    id: "service-gig-schema-vnext-candidate-2026-08-17",
    dir: RELEASES,
    predecessorId: "service-gig-schema-vnext-candidate-2026-08-10",
    predecessorSha256: "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80",
  },
  {
    key: "briefSchema",
    id: "service-brief-schema-vnext-candidate-2026-08-17",
    dir: RELEASES,
    predecessorId: "service-brief-schema-vnext-candidate-2026-08-10",
    predecessorSha256: "c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8",
  },
  {
    key: "b2bVocabulary",
    id: "service-vocabularies-vnext-semantic-candidate-2026-08-17",
    dir: CURATION_DIR,
    predecessorId: "service-vocabularies-vnext-semantic-candidate-2026-08-09-2",
    predecessorSha256: "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e",
  },
  {
    key: "providerLanguages",
    id: "service-provider-languages-vnext-candidate-2026-08-17",
    dir: RELEASES,
    predecessorId: "service-vocabularies-vnext-semantic-candidate-2026-08-17",
    predecessorSha256: null, // set at runtime once b2bVocabulary is hashed
  },
]

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function relPath(absPath) {
  return absPath.split(ROOT + "\\").join("").split(ROOT + "/").join("").replace(/\\/g, "/")
}

function main() {
  const resolved = {}
  for (const component of COMPONENTS) {
    const path = join(component.dir, `${component.id}.json`)
    if (!existsSync(path)) {
      throw new Error(`bundle component missing: ${path}`)
    }
    const sha256 = sha256File(path)
    const doc = JSON.parse(readFileSync(path, "utf8"))
    resolved[component.key] = {
      id: component.id,
      version: doc.release?.version ?? doc.summary?.version ?? null,
      status: doc.release?.status ?? "candidate",
      artifactPath: relPath(path),
      sha256,
      predecessorId: component.predecessorId,
    }
  }

  // providerLanguages' predecessor is b2bVocabulary; fill in and cross-check
  // against the actual b2bVocabulary hash and the language candidate's own
  // recorded sourceVocabulary hash for closure.
  resolved.providerLanguages.predecessorSha256 = resolved.b2bVocabulary.sha256
  const providerLangDoc = JSON.parse(
    readFileSync(join(RELEASES, "service-provider-languages-vnext-candidate-2026-08-17.json"), "utf8")
  )
  if (providerLangDoc.sourceVocabulary.sha256 !== resolved.b2bVocabulary.sha256) {
    throw new Error(
      `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: providerLanguages sourceVocabulary sha256 (${providerLangDoc.sourceVocabulary.sha256}) does not match current b2bVocabulary sha256 (${resolved.b2bVocabulary.sha256})`
    )
  }

  // Verify each component's declared predecessor sha matches the pinned
  // value we expect (guards against silent lineage drift in this bundle).
  for (const component of COMPONENTS) {
    if (component.predecessorSha256 === null) continue
    const path = join(component.dir, `${component.id}.json`)
    const doc = JSON.parse(readFileSync(path, "utf8"))
    const declaredPredecessorSha =
      doc.arabicCorrections?.sourceSha256 ??
      doc.orphanedFieldRemoval?.sourceSha256 ??
      doc.vnx1E3Corrections?.sourceSha256 ??
      doc.helpTextCorrections?.sourceSha256 ??
      null
    if (declaredPredecessorSha && declaredPredecessorSha !== component.predecessorSha256) {
      throw new Error(
        `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: ${component.id} declares predecessor sha ${declaredPredecessorSha}, expected ${component.predecessorSha256}`
      )
    }
  }

  const bundle = {
    schema: "service-release-bundle/v1",
    release: {
      id: BUNDLE_ID,
      version: BUNDLE_VERSION,
      status: "candidate",
      domain: "services",
      generatedAt: GENERATED_AT,
      timezone: "Asia/Riyadh",
      source: "VNX1-E3 curated successor bundle (taxonomy, gig, brief, B2B vocabulary, provider languages)",
      activationRule:
        "Candidate-only VNX1-E3 review bundle; not manifest-listed, owner-approved, published, runtime-resolvable, or selectable.",
      predecessorBundleId: "service-release-bundle-vnext-review-candidate-2026-08-10",
      componentSummary: {
        taxonomyReleaseId: resolved.taxonomy.id,
        gigSchemaReleaseId: resolved.gigSchema.id,
        briefSchemaReleaseId: resolved.briefSchema.id,
        b2bVocabularyReleaseId: resolved.b2bVocabulary.id,
        providerLanguagesReleaseId: resolved.providerLanguages.id,
        componentCount: 5,
        ownerApproved: false,
        runtimeActive: false,
        publishReady: false,
        currentPublished: false,
      },
    },
    components: resolved,
    vnx1E3Summary: {
      skillApplicabilityResolvedCount: 21,
      skillEmptyApplicabilityRemaining: 0,
      linkedinArabicCollisionResolved: true,
      sfxMergedAliasPreserved: true,
      colorGradingRetirementPreserved: true,
      taxonomyArabicCorrectionsApplied: 6,
      gigOrphanedPaymentsFieldRemoved: true,
      gigPaymentsLiveConsumerCount: 0,
      briefHelpTextFieldsReplaced: 129,
      briefHelpTextGenericTemplateRemaining: 0,
      providerLanguageCount: 15,
      providerLanguageStandard: "ISO-639-1",
    },
  }

  const outPath = join(RELEASES, `${BUNDLE_ID}.json`)
  mkdirSync(RELEASES, { recursive: true })
  const write = writeImmutableJson(outPath, bundle, { releaseId: BUNDLE_ID })

  console.log(
    JSON.stringify(
      {
        bundle: { id: BUNDLE_ID, ...write },
        components: Object.fromEntries(
          Object.entries(resolved).map(([k, v]) => [k, { id: v.id, sha256: v.sha256 }])
        ),
      },
      null,
      2
    )
  )
}

main()
