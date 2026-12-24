---
title: "Mobile Taxonomy Export Bridge Integration Guide"
status: "CANDIDATE-ONLY"
owner: "Mobile / Taxonomy"
last_reviewed: "2026-08-02"
---

# Mobile taxonomy export bridge

This guide accompanies candidate-only contract 1.0.1. It is not published
taxonomy or production activation evidence. Generate only from the JNBKsa
repository; do not use the superseded 2026-08-01 Downloads artifacts as input,
and do not make JNBKmobile consume a Downloads path.

## Source provenance and deterministic rule

Canonical source commit: 3a757f6a920a0425f0f017e09e7cbd8f177223dc

An explicitly supplied source commit may be historical and does not need to
equal the repository's current HEAD. For a Git source root, the exporter
requires that commit to be readable, requires every canonical source path to
exist at that commit, and compares the raw current bytes of every required path
to its committed blob. Later unrelated commits and unrelated working-tree files
do not affect provenance. When the source commit is omitted, HEAD remains the
default source identity.

This public copy does not include the private history, so Git cannot find that
commit here and the commands below stop with SOURCE_COMMIT_SOURCE_UNAVAILABLE
when --source is the checkout itself. To reproduce the files, copy the four
sources below into a folder outside Git, keeping their paths, and pass that
folder to --source. The SHA-256 checks still prove the source bytes.

| Source                                                          | SHA-256                                                          |
| --------------------------------------------------------------- | ---------------------------------------------------------------- |
| data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json            | 20a0b1179f1a0f179e8f882b75aa85f99a334aa074cda21b0ff5f5c40aaa2637 |
| data/taxonomy/services/service-taxonomy.candidate.v0.1.json     | eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14 |
| data/taxonomy/services/service-gig-schema.candidate.v0.1.json   | 505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e |
| data/taxonomy/services/service-brief-schema.candidate.v0.1.json | 1f379d775a8b3e1f8ba0075235ab2de73a69196cf316740e333e216a76f5360f |

The committed fixture uses deterministic generatedAt
2026-08-01T22:27:22.000Z: the canonical source commit timestamp normalized to
UTC. The same sources, source commit, generatedAt, exporter version, and flags
produce byte-identical JSON. The exporter never reads the wall clock.

When generatedAt is omitted, the exporter uses SOURCE_DATE_EPOCH when provided,
or the source commit timestamp if the source root is a Git repository. Supply
the explicit timestamp below for a self-contained reproducible command.

## Categories-only generation

From the JNBKsa repository root, run this exact PowerShell command:

```powershell
node .\scripts\taxonomy\export-mobile-taxonomy.mjs --source . --output .\data\taxonomy\mobile\JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json --source-commit 3a757f6a920a0425f0f017e09e7cbd8f177223dc --generated-at 2026-08-01T22:27:22.000Z --expected-source-hash data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json=20a0b1179f1a0f179e8f882b75aa85f99a334aa074cda21b0ff5f5c40aaa2637 --expected-source-hash data/taxonomy/services/service-taxonomy.candidate.v0.1.json=eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14 --expected-source-hash data/taxonomy/services/service-gig-schema.candidate.v0.1.json=505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e --expected-source-hash data/taxonomy/services/service-brief-schema.candidate.v0.1.json=1f379d775a8b3e1f8ba0075235ab2de73a69196cf316740e333e216a76f5360f
```

The equivalent cross-platform command is:

```sh
node scripts/taxonomy/export-mobile-taxonomy.mjs \
  --source . \
  --output data/taxonomy/mobile/JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json \
  --source-commit 3a757f6a920a0425f0f017e09e7cbd8f177223dc \
  --generated-at 2026-08-01T22:27:22.000Z \
  --expected-source-hash data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json=20a0b1179f1a0f179e8f882b75aa85f99a334aa074cda21b0ff5f5c40aaa2637 \
  --expected-source-hash data/taxonomy/services/service-taxonomy.candidate.v0.1.json=eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14 \
  --expected-source-hash data/taxonomy/services/service-gig-schema.candidate.v0.1.json=505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e \
  --expected-source-hash data/taxonomy/services/service-brief-schema.candidate.v0.1.json=1f379d775a8b3e1f8ba0075235ab2de73a69196cf316740e333e216a76f5360f
```

Expected categories-only SHA-256:
1381995ef6827a0bdb0b3f977a32e911fef55fb2c49ccdda651bb2f33c71df22

The default file contains category navigation only. It deliberately excludes
Shop attribute/profile/brand/model data and Service gig/brief schema internals.

## Separated Services Skills generation

Use the same source-hash checks with --include-skills and this output path:

```powershell
node .\scripts\taxonomy\export-mobile-taxonomy.mjs --source . --output .\data\taxonomy\mobile\JNBK_Mobile_Taxonomy_With_Skills_2026-08-02.json --include-skills --source-commit 3a757f6a920a0425f0f017e09e7cbd8f177223dc --generated-at 2026-08-01T22:27:22.000Z --expected-source-hash data/taxonomy/shop/shop-taxonomy.candidate.v0.1.json=20a0b1179f1a0f179e8f882b75aa85f99a334aa074cda21b0ff5f5c40aaa2637 --expected-source-hash data/taxonomy/services/service-taxonomy.candidate.v0.1.json=eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14 --expected-source-hash data/taxonomy/services/service-gig-schema.candidate.v0.1.json=505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e --expected-source-hash data/taxonomy/services/service-brief-schema.candidate.v0.1.json=1f379d775a8b3e1f8ba0075235ab2de73a69196cf316740e333e216a76f5360f
```

Expected separated-Skills SHA-256:
464030adb1094fbeb3ce76fb4680309c1e071e9f69c812c350bebdfad6b57558

All 700 Service skills are present only at analysis.serviceSkills. They never
appear in shop.nodes or services.nodes; Service gig and brief metadata remains
outside both the category tree and the Skills analysis.

## Output validation

Run the focused exporter contract test first:

```powershell
.\node_modules\.bin\vitest.cmd run tests\unit\taxonomy\mobile-taxonomy-export.test.ts --pool=forks --maxWorkers=1 --reporter=dot
```

Validate generated JSON and hashes on PowerShell:

```powershell
Get-Content -Raw -LiteralPath .\data\taxonomy\mobile\JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json | ConvertFrom-Json | Out-Null
Get-FileHash -Algorithm SHA256 -LiteralPath .\data\taxonomy\mobile\JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json
Get-FileHash -Algorithm SHA256 -LiteralPath .\data\taxonomy\mobile\JNBK_Mobile_Taxonomy_With_Skills_2026-08-02.json
```

On macOS or Linux, use this Node command (rather than a platform-specific hash utility):

```sh
node -e "JSON.parse(require('node:fs').readFileSync('data/taxonomy/mobile/JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json', 'utf8'))"
node -e "const {createHash}=require('node:crypto'); const {readFileSync}=require('node:fs'); for (const file of process.argv.slice(1)) console.log(createHash('sha256').update(readFileSync(file)).digest('hex'), file)" data/taxonomy/mobile/JNBK_Mobile_Taxonomy_Fixture_2026-08-02.json data/taxonomy/mobile/JNBK_Mobile_Taxonomy_With_Skills_2026-08-02.json
```

| Domain   | Nodes | Roots | Groups | Selectable leaves | Maximum depth |
| -------- | ----: | ----: | -----: | ----------------: | ------------: |
| Shop     |   134 |     5 |     28 |               101 |             2 |
| Services |    78 |    10 |      0 |                68 |             1 |

- Shop roots: electronics, home-living, fashion, books-stationery, sports-outdoors.
- Services roots: graphics-design, digital-marketing, writing-translation,
  video-animation, music-audio, programming-tech, data, business, lifestyle,
  tutoring-education.
- beauty-care must be absent; sports-outdoors must be present.

Run the exact categories-only command twice and compare the resulting SHA-256
values. The fixture verification object independently records the same totals
and root lists.

Verify localization by rendering a representative root, group, and leaf from
labels.en and labels.ar, then confirm English uses LTR and Arabic uses RTL.
Verify ancestry by indexing a node's breadcrumbKeys: the first key must be a
domain root, the last key must equal the node key, and each adjacent key must be
the next child's parentKey.

## Mobile provider integration

Attach the committed categories-only fixture, contract, and guide to the
existing JNBKmobile taxonomy work item. Do not copy generated files directly
into its dirty worktree. A mobile-owned taxonomy provider/repository adapter
should expose:

- getRoots(domain), using shop.roots or services.roots.
- getNode(key), by indexing nodes on stable key.
- getChildren(key), through childKeys.
- getBreadcrumbs(key), through breadcrumbKeys.
- select(key), only when selectable and isLeaf are both true.

Keep one active navigation node/path in mobile state. Use keys, never labels, as
identity. Render labels.en for English and labels.ar for Arabic; the mobile
locale layer supplies English LTR or Arabic RTL direction. Preserve bidi-safe
rendering for direction-neutral keys and codes.

For Shop, navigate root -> group -> leaf. A selected Shop leaf keys a separate
facets/results provider: facets are not categories and must not be added to the
tree. For Services, navigate root -> leaf. Service skills and metadata use
separate analysis/metadata providers and must not be represented as category
children.

The provider boundary is intentional. A future versioned backend taxonomy DTO
may replace this static fixture without rewriting consumers or changing stable
category keys. Do not hardcode a second mobile taxonomy, adapt temporary
presentation media into the canonical provider, or distort the export around
one temporary screen implementation.

## Candidate boundary and supersession

This bridge has no deployment, database, or provider mutation. It remains
candidate-only until an approved immutable release and separately authorized
backend/mobile activation. These external artifacts are superseded and must not
be imported, copied, or repaired:

- JNBK_Mobile_Taxonomy_Contract_2026-08-01.json
- JNBK_Mobile_Taxonomy_Integration_Guide_2026-08-01.md
- JNBK_Mobile_Taxonomy_Exporter_2026-08-01.mjs
- JNBK_Mobile_Taxonomy_Pack_2026-08-01.zip

Their contract incorrectly listed beauty-care; the current canonical source
requires sports-outdoors.
