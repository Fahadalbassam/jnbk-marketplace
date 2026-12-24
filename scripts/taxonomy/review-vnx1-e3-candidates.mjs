#!/usr/bin/env node
/**
 * VNX1-E3 — Independent focused review of the five 2026-08-17 successor
 * candidates: immutability of predecessors, lineage/sha closure, semantic
 * completeness, and basic Arabic-quality heuristics. Read-only; writes
 * nothing. Exits non-zero if any BLOCKER/HIGH/MEDIUM finding is raised.
 */
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const ROOT = process.cwd()
const RELEASES = join(ROOT, "data/taxonomy/services/releases")
const CURATION_DIR = join(ROOT, "data/taxonomy/services/curation")

const findings = []
function record(severity, area, message) {
  findings.push({ severity, area, message })
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}
function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"))
}
const ARABIC_RE = /[؀-ۿ]/

// 1. Predecessor immutability -- these must be byte-identical to their
// originally pinned hashes; VNX1-E3 must never have edited them in place.
const PREDECESSOR_PINS = [
  ["data/taxonomy/services/releases/service-taxonomy-vnext-structure-candidate-2026-08-06-2.json", "f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6"],
  ["data/taxonomy/services/releases/service-gig-schema-vnext-candidate-2026-08-10.json", "a4a1ce3788d944ca1b5af1b30a328526b3ddd3e3777a928912e0f20663083d80"],
  ["data/taxonomy/services/releases/service-brief-schema-vnext-candidate-2026-08-10.json", "c396089ec79a19029e4dc3f79d77214fc072198bef216602a81d7786fd143db8"],
  ["data/taxonomy/services/curation/service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json", "fd713f4185c3975363b138576eba5a17bae9de4e09447c1da6ff3c9d5ba2a99e"],
]
for (const [relPath, expectedSha] of PREDECESSOR_PINS) {
  const path = join(ROOT, relPath)
  const actual = sha256File(path)
  if (actual !== expectedSha) {
    record("BLOCKER", "immutability", `${relPath} bytes changed: expected ${expectedSha}, found ${actual}`)
  }
}

// 2. Taxonomy successor: structural drift + Arabic corrections applied.
const taxonomy = readJson(join(RELEASES, "service-taxonomy-vnext-structure-candidate-2026-08-17.json"))
{
  const leafCount = taxonomy.categories.filter((c) => c.isLeaf).length
  if (leafCount !== 136) record("BLOCKER", "taxonomy", `leafCount ${leafCount} !== 136`)
  if (taxonomy.categories.length !== 198) record("BLOCKER", "taxonomy", `categoryCount ${taxonomy.categories.length} !== 198`)
  for (const c of taxonomy.arabicCorrections.entries) {
    const cat = taxonomy.categories.find((x) => x.key === c.key)
    if (!cat) { record("BLOCKER", "taxonomy", `correction target ${c.key} missing`); continue }
    if (cat.labels.ar !== c.ar) record("HIGH", "taxonomy", `${c.key} ar label drift`)
    if (!ARABIC_RE.test(cat.labels.ar)) record("HIGH", "taxonomy-arabic", `${c.key} ar label has no Arabic script`)
  }
}

// 3. Gig successor: payments fully removed, no other drift.
const gig = readJson(join(RELEASES, "service-gig-schema-vnext-candidate-2026-08-17.json"))
{
  if (gig.presetFieldDefinitions.payments) record("BLOCKER", "gig", "presetFieldDefinitions.payments still present")
  if (gig.optionSets.payments) record("BLOCKER", "gig", "optionSets.payments still present")
  if (gig.orphanedFieldRemoval.categorySpecReferenceCountAtRemoval !== 0) {
    record("BLOCKER", "gig", "payments had nonzero live categorySpec references at removal")
  }
  const specHits = Object.entries(gig.categorySpecs).filter(([, spec]) => JSON.stringify(spec).includes('"payments"'))
  if (specHits.length > 0) record("BLOCKER", "gig", `payments still referenced in categorySpecs: ${specHits.map(([k]) => k).join(", ")}`)
}

// 4. B2B vocabulary successor: 21 skills, LinkedIn fix, SFX/color-grading preserved.
const b2b = readJson(join(CURATION_DIR, "service-vocabularies-vnext-semantic-candidate-2026-08-17.json"))
const predecessorB2b = readJson(join(CURATION_DIR, "service-vocabularies-vnext-semantic-candidate-2026-08-09-2.json"))
{
  const skills = b2b.registries.skills
  const emptyApplicability = skills.filter((s) => Array.isArray(s.applicableCategoryKeys) && s.applicableCategoryKeys.length === 0)
  if (emptyApplicability.length !== 0) {
    record("BLOCKER", "b2b-skills", `${emptyApplicability.length} skills still have empty applicableCategoryKeys: ${emptyApplicability.map((s) => s.id).join(", ")}`)
  }
  const validLeafOrCategoryKeys = new Set(taxonomy.categories.map((c) => c.key))
  for (const s of skills) {
    for (const k of s.applicableCategoryKeys ?? []) {
      if (!validLeafOrCategoryKeys.has(k)) {
        record("HIGH", "b2b-skills", `${s.id} references unknown taxonomy key ${k}`)
      }
    }
  }
  const linkedinSkill = skills.find((s) => s.id === "skill.linkedin-profile-optimization")
  const linkedinDeliverable = b2b.registries.deliverables.find((d) => d.id === "deliverable.linkedin-profile")
  if (!linkedinSkill || !linkedinDeliverable) {
    record("BLOCKER", "b2b-linkedin", "LinkedIn skill/deliverable entries missing")
  } else if (linkedinSkill.labels.ar === linkedinDeliverable.labels.ar) {
    record("BLOCKER", "b2b-linkedin", "LinkedIn Arabic label collision still present")
  } else {
    if (!ARABIC_RE.test(linkedinSkill.labels.ar)) record("HIGH", "b2b-arabic", "linkedin skill ar label has no Arabic script")
    if (!ARABIC_RE.test(linkedinDeliverable.labels.ar)) record("HIGH", "b2b-arabic", "linkedin deliverable ar label has no Arabic script")
  }
  const sfxBefore = JSON.stringify(predecessorB2b.registries.skills.find((s) => s.id === "skill.sound-effects"))
  const sfxAfter = JSON.stringify(skills.find((s) => s.id === "skill.sound-effects"))
  if (sfxBefore !== sfxAfter) record("BLOCKER", "b2b-sfx", "SFX merged-alias entry drifted from predecessor")
  const cgBefore = JSON.stringify(predecessorB2b.registries.skills.find((s) => s.id === "skill.color-grading"))
  const cgAfter = JSON.stringify(skills.find((s) => s.id === "skill.color-grading"))
  if (cgBefore !== cgAfter) record("BLOCKER", "b2b-colorgrading", "color-grading entry drifted from predecessor")
  if (JSON.stringify(predecessorB2b.semanticRelationshipRetirements) !== JSON.stringify(b2b.semanticRelationshipRetirements)) {
    record("HIGH", "b2b-colorgrading", "semanticRelationshipRetirements drifted from predecessor")
  }
  if (skills.length !== predecessorB2b.registries.skills.length) {
    record("HIGH", "b2b-skills", `skill count changed: ${predecessorB2b.registries.skills.length} -> ${skills.length}`)
  }
}

// 5. Provider language candidate: 15 rows, correct order, labels sourced from b2b registry.
const langs = readJson(join(RELEASES, "service-provider-languages-vnext-candidate-2026-08-17.json"))
{
  const EXPECTED_ORDER = ["ar", "en", "fa", "ur", "hi", "bn", "id", "fr", "de", "es", "it", "tr", "zh", "ja", "ko"]
  const actualOrder = langs.languages.map((l) => l.iso639_1)
  if (JSON.stringify(actualOrder) !== JSON.stringify(EXPECTED_ORDER)) {
    record("HIGH", "languages", `priority order mismatch: ${actualOrder.join(",")}`)
  }
  if (langs.languages.length !== 15) record("BLOCKER", "languages", `expected 15 languages, found ${langs.languages.length}`)
  const naturalById = new Map(b2b.registries.naturalLanguages.map((n) => [n.id, n]))
  for (const row of langs.languages) {
    const source = naturalById.get(row.naturalLanguageId)
    if (!source) { record("BLOCKER", "languages", `${row.iso639_1} references missing naturalLanguageId ${row.naturalLanguageId}`); continue }
    if (row.labels.en !== source.labels.en || row.labels.ar !== source.labels.ar) {
      record("HIGH", "languages", `${row.iso639_1} labels drifted from source registry`)
    }
    if (!ARABIC_RE.test(row.labels.ar)) record("HIGH", "languages-arabic", `${row.iso639_1} ar label has no Arabic script`)
  }
  if (langs.release.ownerApproved || langs.release.runtimeActive || langs.release.publishReady || langs.release.currentPublished) {
    record("BLOCKER", "languages-flags", "provider language candidate has a runtime/publish flag set to true")
  }
}

// 6. Brief successor: 129 fields, no generic template remnants, EN/AR distinct and present.
const brief = readJson(join(RELEASES, "service-brief-schema-vnext-candidate-2026-08-17.json"))
{
  const GENERIC_EN = "Provide only the minimum non-sensitive context needed for"
  const GENERIC_AR = "قدّم الحد الأدنى من السياق غير الحساس المطلوب"
  const keys = Object.keys(brief.fieldDefinitions)
  if (keys.length !== 129) record("BLOCKER", "brief", `expected 129 fieldDefinitions, found ${keys.length}`)
  const seenPairs = new Map()
  for (const key of keys) {
    const f = brief.fieldDefinitions[key]
    const help = f.helpTextLocalized
    if (!help?.en || !help?.ar) { record("BLOCKER", "brief", `${key} missing help text`); continue }
    if (help.en.includes(GENERIC_EN) || help.ar.includes(GENERIC_AR)) {
      record("BLOCKER", "brief", `${key} still has generic template help text`)
    }
    if (!ARABIC_RE.test(help.ar)) record("HIGH", "brief-arabic", `${key} ar help text has no Arabic script`)
    const pairKey = `${help.en}|||${help.ar}`
    if (seenPairs.has(pairKey)) {
      record("MEDIUM", "brief-uniqueness", `${key} has identical help text to ${seenPairs.get(pairKey)}`)
    }
    seenPairs.set(pairKey, key)
  }
}

// Summary
const bySeverity = { BLOCKER: 0, HIGH: 0, MEDIUM: 0 }
for (const f of findings) bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1

console.log(JSON.stringify({ findings, counts: bySeverity }, null, 2))

if (bySeverity.BLOCKER > 0 || bySeverity.HIGH > 0 || bySeverity.MEDIUM > 0) {
  process.exitCode = 1
}
