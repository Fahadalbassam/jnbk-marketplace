#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..")
const arabic = JSON.parse(
  readFileSync(
    join(
      ROOT,
      "data/taxonomy/services/releases/service-brief-schema-arabic-editorial-candidate-2026-08-05.json"
    ),
    "utf8"
  )
)

const sections = new Map()
for (const fields of Object.values(arabic.categoryBriefSpecs)) {
  for (const field of fields) {
    const key = field.sectionKey
    if (!sections.has(key)) {
      sections.set(key, {
        sectionKey: key,
        enLabel: field.labels.en,
        arLabel: field.labels.ar,
        enHelp: field.helpTextLocalized?.en ?? "",
        arHelp: field.helpTextLocalized?.ar ?? "",
        count: 0,
      })
    }
    sections.get(key).count += 1
  }
}

function esc(value) {
  return String(value).replace(/\|/g, "\\|").replace(/\n/g, " ")
}

let md = `# Arabic Brief Review Dictionary (PR-RELEASES R1)

Shared section translations used across category brief specs. Each row represents one \`sectionKey\`; coverage shows how many leaf categories include the section.

| Section key | English label | Proposed Arabic label | English help | Proposed Arabic help | Coverage | Terminology note | Review risk | Owner decision |
|---|---|---|---|---|---|---|---|---|
`

for (const row of [...sections.values()].sort((a, b) => b.count - a.count)) {
  const risk =
    row.enLabel === row.arLabel
      ? "HIGH — possible untranslated mirror"
      : "MEDIUM — curated Arabic supplied"
  md += `| ${esc(row.sectionKey)} | ${esc(row.enLabel)} | ${esc(row.arLabel)} | ${esc(row.enHelp)} | ${esc(row.arHelp)} | ${row.count} | Marketplace MSA term | ${risk} | [ ] Pending |\n`
}

const outDir = join(ROOT, "docs/release-reviews")
mkdirSync(outDir, { recursive: true })
writeFileSync(
  join(outDir, "2026-08-05_services-brief-arabic-review-dictionary.md"),
  md,
  "utf8"
)
console.log(`wrote ${sections.size} dictionary rows`)
