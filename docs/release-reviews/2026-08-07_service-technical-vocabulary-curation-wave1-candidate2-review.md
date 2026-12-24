---
title: "VNX1-B2A.2.1 technical vocabulary curation wave 1 candidate.2 review"
status: "candidate"
lane: "VNX1-B2A.2.1"
date: "2026-08-07"
---

# Service technical vocabulary curation wave 1 — candidate.2 substantiation review

## Purpose

Independent semantic substantiation of wave 1 technical curation. Candidate.1
(`service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07`) remains
immutable first-pass evidence. Candidate.2 is the reviewed technical curation
authority candidate.

## Artifacts

| Item | Value |
|---|---|
| Candidate.1 SHA | `4580301b9f40040570bb19b1b2e70e8f464adf3ea02d21b1090c7facb50bdd6f` (unchanged) |
| Candidate.2 ID | `service-vocabulary-domain-curation-wave1-technical-candidate-2026-08-07-2` |
| Candidate.2 version | `0.1.0-candidate.2` |
| Candidate.2 SHA | `55a4213687ad336c9145cee5dd51c1c3240f732db0fd74e0891db66158359c39` |
| Technical source count | 222 |
| Resolved | 218 |
| Deferred editorial | 4 (`skill_dax`, `skill_node-js`, `skill_html`, `skill_css`) |

## Confidence distribution (recalculated)

| Level | Count |
|---|---|
| HIGH | 181 |
| MEDIUM | 37 |
| EDITORIAL_REVIEW_REQUIRED | 4 |
| DETERMINISTIC | 0 |

## Mandatory semantic dispositions

| Source | Disposition |
|---|---|
| Node.js | `DEFERRED_EDITORIAL` — runtime registry policy unavailable |
| HTML | `DEFERRED_EDITORIAL` — markup language registry policy |
| CSS | `DEFERRED_EDITORIAL` — stylesheet language registry policy |
| DAX | `DEFERRED_EDITORIAL` — analytics expression ambiguity |
| MongoDB/MySQL/PostgreSQL/Redis | Reclassified `platforms` → `toolsSoftware` |
| Maya / Jupyter merges | Distinct rationales; invalid candidate.1 relationships removed |
| Swagger/OpenAPI | No cross-registry relationship (both tools; `LANGUAGE_AND_TOOL` invalid) |

## Candidate.1 ADD accounting

| Category | Count |
|---|---|
| Candidate.1 ADD total | 148 |
| Confirmed same target ID | 125 |
| Removed (reclassified/deferred) | 23 |
| New/corrected target IDs | 149 |

## External official sources

| Domain | URL | Fact proved |
|---|---|---|
| Node.js | https://nodejs.org/en/about | JavaScript runtime identity |
| HTML | https://html.spec.whatwg.org/ | Markup language, not programming language |
| CSS | https://www.w3.org/TR/CSS/ | Stylesheet language |
| MongoDB | https://www.mongodb.com/docs/ | Database software product |
| MySQL | https://dev.mysql.com/doc/ | Database software product |
| PostgreSQL | https://www.postgresql.org/docs/ | Database software product |
| Redis | https://redis.io/docs/ | Data store software product |
| Jupyter | https://jupyter.org/ | Notebook product surface |
| Sass | https://sass-lang.com/documentation/ | Stylesheet preprocessor language |
| Markdown | https://daringfireball.net/projects/markdown/ | Markup notation |
| Shopify Liquid | https://shopify.dev/docs/api/liquid | Template language |
| Excel VBA | https://learn.microsoft.com/en-us/office/vba/ | Domain scripting language |

## Quality review

| Pass | Result |
|---|---|
| A — per-source semantics | PASS (BLOCKER:0 HIGH:0 MEDIUM:0 ACTIONABLE LOW:0) |
| B — registry taxonomy | PASS |
| C — adversarial migration / inertness | PASS |

## Not claimed

- Owner approval
- Arabic/native approval
- Publication or runtime activation
- Provider migration

## B2A.3 recommended scope

478 topic/capability sources after independent review of candidate.2.
