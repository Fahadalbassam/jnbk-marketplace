#!/usr/bin/env node
/**
 * VNX1-E3 — Provider language candidate authority.
 *
 * Projects ISO-639-1 codes onto the existing `naturalLanguages` registry
 * (already present with exactly these 15 entries and matching EN/AR labels
 * in service-vocabularies-vnext-semantic-candidate-2026-08-17, itself a
 * successor of the sealed -2026-08-09-2 B2B candidate). This is a NEW
 * candidate authority, not runtime-published, and not linked to
 * provider_profiles persistence in this pass.
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { writeImmutableJson } from "./immutable-artifact-writer.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const RELEASES = join(ROOT, "data/taxonomy/services/releases")
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")

const SOURCE_ID = "service-vocabularies-vnext-semantic-candidate-2026-08-17"
const SUCCESSOR_ID = "service-provider-languages-vnext-candidate-2026-08-17"
const SUCCESSOR_VERSION = "0.1.0-candidate.1"
const GENERATED_AT = "2026-08-17"

// Owner-approved priority order (not alphabetical): Arabic/English first,
// then languages most relevant to the Gulf/MENA provider and client base,
// then major European and East Asian languages.
const PROVIDER_LANGUAGES = [
  { iso639_1: "ar", naturalLanguageId: "natural-language.arabic" },
  { iso639_1: "en", naturalLanguageId: "natural-language.english" },
  { iso639_1: "fa", naturalLanguageId: "natural-language.persian" },
  { iso639_1: "ur", naturalLanguageId: "natural-language.urdu" },
  { iso639_1: "hi", naturalLanguageId: "natural-language.hindi" },
  { iso639_1: "bn", naturalLanguageId: "natural-language.bengali" },
  { iso639_1: "id", naturalLanguageId: "natural-language.indonesian" },
  { iso639_1: "fr", naturalLanguageId: "natural-language.french" },
  { iso639_1: "de", naturalLanguageId: "natural-language.german" },
  { iso639_1: "es", naturalLanguageId: "natural-language.spanish" },
  { iso639_1: "it", naturalLanguageId: "natural-language.italian" },
  { iso639_1: "tr", naturalLanguageId: "natural-language.turkish" },
  { iso639_1: "zh", naturalLanguageId: "natural-language.chinese" },
  { iso639_1: "ja", naturalLanguageId: "natural-language.japanese" },
  { iso639_1: "ko", naturalLanguageId: "natural-language.korean" },
]

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function main() {
  const sourcePath = join(CURATION_DIR, `${SOURCE_ID}.json`)
  if (!existsSync(sourcePath)) {
    throw new Error(`source vocabulary artifact missing: ${sourcePath}`)
  }
  const sourceSha256 = sha256File(sourcePath)
  const source = JSON.parse(readFileSync(sourcePath, "utf8"))
  const naturalLanguages = source.registries.naturalLanguages
  const byId = new Map(naturalLanguages.map((row) => [row.id, row]))

  if (naturalLanguages.length !== 15) {
    throw new Error(
      `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: expected exactly 15 naturalLanguages entries, found ${naturalLanguages.length}`
    )
  }

  const rows = PROVIDER_LANGUAGES.map((entry) => {
    const source = byId.get(entry.naturalLanguageId)
    if (!source) {
      throw new Error(
        `VNX1_E3_SKILL_MAPPING_AMBIGUOUS: naturalLanguages registry has no entry ${entry.naturalLanguageId}`
      )
    }
    return {
      iso639_1: entry.iso639_1,
      naturalLanguageId: entry.naturalLanguageId,
      labels: { en: source.labels.en, ar: source.labels.ar },
    }
  })

  const seenIso = new Set()
  for (const row of rows) {
    if (seenIso.has(row.iso639_1)) {
      throw new Error(`duplicate ISO-639-1 code: ${row.iso639_1}`)
    }
    seenIso.add(row.iso639_1)
  }
  if (rows.length !== 15) {
    throw new Error(`expected exactly 15 provider language rows, built ${rows.length}`)
  }

  const successor = {
    schema: "service-provider-languages-candidate/v1",
    release: {
      id: SUCCESSOR_ID,
      domain: "services",
      version: SUCCESSOR_VERSION,
      status: "candidate",
      generatedAt: GENERATED_AT,
      timezone: "Asia/Riyadh",
      ownerApproved: false,
      runtimeActive: false,
      publishReady: false,
      currentPublished: false,
      providerProfilePersistenceMigrated: false,
      note:
        "Candidate authority only. Not linked to provider_profiles persistence or any runtime resolver in this pass.",
    },
    sourceVocabulary: {
      id: SOURCE_ID,
      sha256: sourceSha256,
    },
    languages: rows,
    summary: {
      languageCount: rows.length,
      standard: "ISO-639-1",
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
        source: { id: SOURCE_ID, sha256: sourceSha256 },
        successor: { id: SUCCESSOR_ID, ...write },
        languageCount: rows.length,
      },
      null,
      2
    )
  )
}

main()
