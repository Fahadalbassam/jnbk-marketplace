---
title: "JNBK Services vNext Managed-Commerce Reconciliation"
status: "VNX1-A SOURCE RECONCILIATION — NOT CANDIDATE APPROVAL"
owner: "Founder / Product / Architecture"
applies_to: "services"
canonical: true
last_reviewed: "2026-08-06"
run_id: "2026-08-06_1502_vnx1-a-managed-commerce-reconciliation"
---

# JNBK Services vNext managed-commerce reconciliation

> **VNX1-A output.** Reconciles current legacy-core review material and vNext research proposals to owner-approved managed commerce (`MANAGED_JNBK_COMMERCE`). Does not publish releases, approve content, or activate categories.

## Audit inputs

| Report | Path |
|---|---|
| Agent A — taxonomy tree | an internal run note (not published) |
| Agent B — skills/search/mobile | an internal run note (not published) |
| Agent C — gig/brief schema | an internal run note (not published) |
| Agent D — availability/compliance | an internal run note (not published) |

## Current managed-commerce product truth

| Lane | Truth |
|---|---|
| Shop | Managed JNBK Cart; NeoLeap/Al Rajhi hosted payment; OTO shipping; manual refund/settlement |
| Services (initial) | Managed checkout; NeoLeap/Al Rajhi; packages/fixed/custom offers; engagement activation after backend-confirmed capture; delivery; revisions; acceptance; disputes; manual refund/settlement |
| Phased separately | Milestones, hourly, retainers, subscriptions, recurring charges, paid consultations |
| Forbidden | User wallet; escrow claim; stored value; browser-return payment truth; default manual Gig moderation queue |
| Provider publication | Automatic after authoritative server validation |
| Release foundation | R1.3.3 finalized and frozen; immutable bundles; review/published separation; no `published` Services bundle |

Authoritative policy: `docs/00-governance/product-contract.md` (2026-08-04 Managed Commerce Owner Policy).

## Superseded external-only assumptions

| Source | Assumption | Classification |
|---|---|---|
| `jnbk-services-feature-architecture-vnext.md` | External engagements as primary money path | `HISTORICAL_NOT_ACTIVE` / `REMAP_TO_MANAGED_COMMERCE` |
| Same | Deferred managed checkout for “simple” flows | `REJECT` |
| Same | Browser-return payment finalization | `REJECT` |
| Same | Wallet/escrow language | `REJECT` |
| Brief artifact `publishFields` / `visibilityRules` | Public marketplace brief discovery model | `DEFER` — not ClientBrief authority |
| `origin/JNBKsa` payment/popup routes | Service payment truth in browser | `HISTORICAL_NOT_ACTIVE` |
| `origin/JNBKsa` Mongo shapes | v2 persistence authority | `REJECT` |
| vNext proposal files (`data/taxonomy/proposals/**`) | Runtime-importable taxonomy | `REJECT` until R3 candidate promotion (`proposalImportForbidden: true`) |

## Current candidate inventory

| Artifact | ID / version | Counts |
|---|---|---|
| Taxonomy | `service-taxonomy-legacy-core-candidate-2026-07-30` | 78 nodes: 10 roots, 0 groups, 68 leaves, depth 1 |
| Skills (monolith) | Same bundle | 700 flat skills |
| Gig schema | `service-gig-schema-legacy-candidate-2026-08-01` (`0.1.0-candidate.2`) | 68 categorySpecs; 59 metadataFields; 65 presets; 61 optionSets |
| Brief schema | `service-brief-schema-arabic-editorial-candidate-2026-08-05` (`0.1.0-candidate.3`) | 68 categoryBriefSpecs; `candidate-translation-review-required` |
| Availability | `service-launch-availability-review-candidate-2026-08-05-3` | 58 `ENABLED` proposed, 10 `COMING_SOON` |
| Review bundle | `service-release-bundle-review-candidate-2026-08-06` | Pins taxonomy + gig + brief + availability |

**Posture:** Provisional legacy-core review pack — not owner-approved launch taxonomy for R2.

## vNext proposal inventory

| Artifact | Counts | Status |
|---|---|---|
| `services-taxonomy-vnext.proposal.json` | 198 nodes: 14 roots, 48 groups, 136 leaves, depth 2 | Inert research |
| `services-skills-vnext.proposal.json` | 273 registry entries across 12 layers | Inert; 91/700 exact mappings |
| `services-facets-vnext.proposal.json` | Facet vocabulary + 279 EN-fallback AR labels blocked | Inert |
| Regulated classifications | 21 entries | Research gates only |

**Evidence-derived proposal counts:** 198 / 136 / 14 / 48 — match repository `sourceCandidate` block. Do not force blind import; VNX1-B1 promoted structure candidate `service-taxonomy-vnext-structure-candidate-2026-08-06`; VNX1-B2 owns semantic vocabulary curation.

## Erratum (2026-08-06 VNX1-B1)

- VNX1-B split into **B1** (structure + category-key bridge) and **B2** (700-source semantic registry curation).
- Services release bundle remains exactly **four components**: taxonomy, gig schema, brief schema, availability — skills vocabulary stays inside taxonomy artifact, not a fifth bundle component.
- `origin/JNBKsa` is a reference branch in this same repository (read-only); legacy NextAuth/Mongo/SmartShip/secrets/browser-return authority rejected for v2.
- VNX1-C Arabic remains `translationReviewRequired` until VNX1-E owner review.

## Tree comparison

| Metric | Current (legacy-core) | vNext proposal | Target candidate (VNX1-B) |
|---|---:|---:|---|
| Total nodes | 78 | 198 | **198** (evidence-derived) |
| Roots | 10 | 14 | **14** |
| Groups | 0 | 48 | **48** |
| Leaves | 68 | 136 | **136** |
| Max depth | 1 | 2 | **2** |
| Mapped current leaves | — | 68/68 | 68/68 required in migration map |
| Net-new leaves | — | 65 | 65 (136 − 71 retained leaf keys after MERGE/SPLIT) |

**Structural changes:** `lifestyle` root `SPLIT` → `local-services` + `tutoring-education`; five new roots (`admin-customer-support`, `architecture-engineering`, `finance-accounting`, `local-services`, `photography`).

## Category disposition table (summary)

| Action | Count | Examples |
|---|---:|---|
| `KEEP` | 6 | Stable roots/leaves |
| `MOVE` | 47 | Cross-group relocations |
| `RENAME` | 14 | Key/label refinements |
| `MERGE` | 6 | `business.presentations` → `graphics-design.presentation-design` |
| `SPLIT` | 5 | `lifestyle` root; `website-development`; `fitness-nutrition`; etc. |
| `DEFER` (vNext leaves) | 7 | Investment, childcare, medical, mental health, PT, real estate, transport |
| `COMING_SOON` (current 68) | 10 | Regulated-risk legacy leaves |
| `PROHIBITED_CANDIDATE` | 0 in artifacts | Policy default-deny for unlicensed regulated practice |
| `ENABLED` proposed (current) | 58 | Standard digital allowlist |

Full 68-leaf mapping: Agent A report §4.

## Skill / facet disposition

| Item | Current | vNext | VNX1-B target |
|---|---|---|---|
| Skill records | 700 monolith (`skill_<slug>`) | 273 multi-registry | Migration map 700→registry; counts derived not blind 273 |
| Arabic label collisions | 2 | — | Resolve in alias registry |
| AR aliases populated | 0 | Research aliases | Owner editorial for search |
| Facet profiles (136 leaves) | N/A | 44 profiled, 92 unprofiled | VNX1-D profiles all 136 |
| Delivery-mode facet | Not runtime | 6 delivery-mode IDs | VNX1-D artifact |
| Localization gate | Brief editorial open | 279 facet EN fallbacks | Block mobile until native review |

## Gig / brief schema disposition

| Area | Disposition |
|---|---|
| Pricing modes in schema | `CARRY_FORWARD` — packages (43), fixed (23), fixed-unit (2) only |
| Hourly/retainer/milestone/consultation | `DEFER` |
| Metadata registry (59+65+61) | `CARRY_FORWARD` — extend per new leaves in VNX1-C |
| ClientBrief | `REMAP_TO_MANAGED_COMMERCE` — private gig-bound snapshot |
| Marketplace brief fields | `DEFER` — separate collection/lifecycle |
| Arabic brief editorial | `OPEN_OWNER_REVIEW` |
| Buyer requirements bridge | `CARRY_FORWARD` — template keys ⊂ brief sectionKeys |

## Availability / compliance disposition

| Dimension | Current | vNext candidate |
|---|---|---|
| Overlay granularity | Category-level only | Add mode/claim/evidence in VNX1-D research artifact |
| Fail-closed default | Absent from allowlist ⇒ `COMING_SOON` | `CARRY_FORWARD` |
| Regulated-risk leaves | 10 `COMING_SOON` | Remap keys after taxonomy SPLIT |
| `ENABLED_SELF_DECLARED` | Empty allowlist | Owner decision for future wave |
| Saudi legal approval | Not claimed | `OPEN_OWNER_REVIEW` |

## Search / read-model implications

| Surface | Mode | Classification |
|---|---|---|
| Gig discovery | Cursor modes: newest, price-asc, price-desc | `CARRY_FORWARD` — no free-text `q` v1 |
| Shop browse | Fixture-backed URL contract | `REFERENCE_UI_ONLY` until W2+ |
| Provider search | Skill labels + language codes projection | `REIMPLEMENT_AGAINST_V2_CONTRACT` |
| Marketplace brief discovery | Not implemented | `DEFER` |
| Skill picker | In-memory taxonomy release | `CARRY_FORWARD` |
| Mongo query assembly | Named modes only | `CARRY_FORWARD` — no client `$` operators |

See implementation plan for typed future query contracts.

## UI / dashboard implications

| Surface | Disposition |
|---|---|
| Public Services search | Future — contract defined in VNX1-A plan |
| Provider onboarding/profile | PR-PROVIDER sealed; taxonomy skills need ID storage migration |
| Gig Studio | T2B9 — legacy JNBKsa routes `REFERENCE_UI_ONLY` |
| Client Brief requirements | Gig publication wizard — private requirements |
| Marketplace Briefs dashboard | `DEFER` — separate workspace |
| Custom offers / checkout handoff | Managed commerce matrix `CARRY_FORWARD` |
| Engagement hub | W7 — Order Hub pattern `REFERENCE_UI_ONLY` |

## Mobile implications

| Item | Current | vNext impact |
|---|---|---|
| Services tree | 78 nodes, depth 1 | Regenerate: 198 nodes, depth 2, 136 leaves |
| Skills export | `analysis.serviceSkills` flat 700 | Multi-registry or versioned vocabulary export (VNX1-D) |
| Fixture SHA pinning | `2026-08-02` commit | New SHA after immutable release + Arabic review |
| `JNBKmobile` repo | Not modified in VNX1-A | Bridge in VNX1-D only after published release |

## Legacy reuse rules (`origin/JNBKsa`)

| Area | Decision |
|---|---|
| Hosted payment adapter | `REIMPLEMENT_AGAINST_V2_CONTRACT` |
| Popup open/close UX | `REFERENCE_UI_ONLY` |
| Payment result polling | `REIMPLEMENT_AGAINST_V2_CONTRACT` (server truth) |
| Gig/package UI | `REFERENCE_UI_ONLY` |
| Briefs hub | `REFERENCE_UI_ONLY` (marketplace model `DEFER`) |
| Search/filter UX | `REFERENCE_UI_ONLY` |
| Dashboard workspace/sidebar | `REFERENCE_UI_ONLY` |
| Order Hub / Inbox | `REFERENCE_UI_ONLY` |
| NextAuth authority | `REJECT` |
| Old Mongo shapes | `REJECT` |
| SmartShip | `HISTORICAL_NOT_ACTIVE` |
| Wallet/escrow language | `REJECT` |

## Client Brief decision

**Gig Client Brief** (`client_briefs` / `client_brief_submissions`):

- Buyer-owned requirements against one exact Gig publication
- Private; immutable engagement snapshot after checkout
- Visible only to authorized client, provider, and case actors
- Answers keyed to brief `sectionKey` / `definitionKey` mapping
- Budget text unstructured — never checkout amount authority

## Marketplace Brief decision

**Marketplace Brief** (historical `briefs` family):

- Client-posted opportunity for provider discovery and proposals/custom offers
- Separate lifecycle and collection — **do not merge** with ClientBrief DTO
- Acceptance creates managed checkout path — never paid truth
- Provider-facing surface remains dashboard Services workspace
- Brief artifact `publishFields`, `visibilityRules`, `conditionalFields` validated structurally but `DEFER` for runtime

## Unresolved owner decisions

| ID | Topic | Gate |
|---|---|---|
| OD-EDITORIAL-AR | Native Arabic review for 144 taxonomy nodes + brief editorial | `OPEN_OWNER_REVIEW` |
| OD-AVAILABILITY-68 | 68-row owner matrix checkboxes | `OPEN_OWNER_REVIEW` |
| OD-REGULATED-WAVE | Which vNext local/regulated leaves enter S2 | `OPEN_OWNER_REVIEW` |
| OD-SKILL-ID-STORAGE | Provider skills store taxonomy IDs vs labels | `OWNER_DECISION_REQUIRED` |
| OD-MARKETPLACE-BRIEF | Retain vs strip marketplace brief fields in candidate | `OWNER_DECISION_REQUIRED` |
| OD-FACET-FALLBACK | 279 EN-fallback facet labels | `OPEN_OWNER_REVIEW` |
| OD-ACADEMIC-HELP | Ghostwriting boundary for `academic-help` | `OPEN_OWNER_REVIEW` |

## Explicit non-goals (VNX1-A)

- Create immutable candidate taxonomy/skills/availability artifacts (VNX1-B–D)
- Publish `published` releases or activate mobile
- Implement search routes, Mongo indexes, or UI
- Claim Saudi legal approval
- Modify `app/**`, `lib/**`, `data/taxonomy/**`, tests, or mobile repo

## vNext statement classification index

Statements in vNext research docs should be read through these enums:

`CARRY_FORWARD` · `REMAP_TO_MANAGED_COMMERCE` · `SPLIT` · `MERGE` · `RENAME` · `DEFER` · `COMING_SOON` · `PROHIBITED_CANDIDATE` · `HISTORICAL_NOT_ACTIVE` · `REJECT`

Managed-commerce conflicts in `jnbk-services-feature-architecture-vnext.md` are classified `HISTORICAL_NOT_ACTIVE` for external-engagement primacy and `REMAP_TO_MANAGED_COMMERCE` for engagement lifecycle concepts that survive under managed checkout.
