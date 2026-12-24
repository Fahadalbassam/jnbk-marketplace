---
title: "JNBK Taxonomy vNext Rollout Plan Research"
status: "PROPOSAL — VNEXT — INERT — NOT RUNTIME — NOT PUBLISHED — NOT MOBILE-ACTIVE"
owner: "Product / Taxonomy / Architecture / Mobile / Operations"
last_reviewed: "2026-08-02"
---

# JNBK taxonomy vNext rollout plan

> **PROPOSAL · VNEXT · INERT · NOT RUNTIME · NOT PUBLISHED · NOT MOBILE-ACTIVE**

This plan does not authorize implementation or deployment. The current
candidate taxonomies and mobile fixture remain unchanged. Proposal files must
stay outside runtime imports.

## Release principles

1. Research, candidate, published, and retired artifacts are distinct immutable
   states; a proposal cannot be toggled active.
2. Existing listings, Gigs, analytics and mobile routes retain their referenced
   release/key; aliases aid discovery but do not rewrite historical truth.
3. Category visibility, provider eligibility and regulated launchability are
   separate decisions.
4. Services starts with remote, non-regulated digital categories. On-site,
   child-facing, clinical, legal/financial, transport and real-estate categories
   follow their explicit gates.
5. Shop starts with standard physical goods whose listing, inventory, payment,
   OTO, returns and moderation contracts are actually implemented and proven.
6. EN/AR and web/mobile parity are release requirements, not post-launch work.

## Phase plan

| Phase | Purpose | Required outputs | Exit gate |
|---|---|---|---|
| R0 — inert research | Define ontology, mappings, facets, capability and compliance dependencies | This proposal pack | Files validate; no runtime/canonical/mobile mutation |
| R1 — owner decisions | Resolve root structure, stable-key moves, category scope, deferred verticals, Shop offer/auction lane and Services money boundary | Signed decision record | Owner decisions explicit; product contract reconciled |
| R2 — policy/compliance | Resolve prohibited content, category gates, evidence, privacy, on-site safety, consumer copy and operations | Versioned policies/playbooks | Legal/compliance and Trust/Safety approval |
| R3 — candidate build | Produce immutable candidate artifacts and schemas through approved tooling | Candidate releases, source manifest, checksums, aliases | Schema/taxonomy/native-language review passes |
| R4 — backend integration | Add release resolver, persistence references, eligibility and search/index behavior | Versioned APIs and migrations | Unit/integration/security tests; no proposal import |
| R5 — web/admin proof | Add browse/forms/admin review and release controls | EN/AR web and operations proof | Accessibility, RTL, authorization and rollback proof |
| R6 — mobile candidate | Export approved candidate through the existing mobile contract process | Versioned mobile fixture/API adapter | Navigation/filter/offline/upgrade proof; owner approval |
| R7 — bounded launch | Enable approved low-risk leaves to a small cohort | Feature/release configuration and monitoring | SLO, support, moderation and rollback readiness |
| R8 — expansion | Add gated verticals one evidence-backed wave at a time | Per-wave approval and proof | No unresolved high-risk findings or expired evidence |

## Mapping and alias migration

Every current Services node (78) and Shop node (134) has a proposal mapping.
Before candidate generation:

- validate source key exists exactly once;
- validate every target key exists or is explicitly `DEPRECATE` with replacement;
- distinguish label-only `RENAME`, ancestry `MOVE`, one-to-many `SPLIT`,
  many-to-one `MERGE`, and removal `DEPRECATE`;
- provide search aliases and locale-specific synonyms separately from identity;
- set an alias support window and owner;
- test canonical URLs, breadcrumbs, saved filters, analytics dimensions,
  moderation rules, forms and mobile navigation; and
- never rewrite historical listing/Gig snapshots in place.

A service/listing created under an older release retains that release. Editing
may require explicit migration to a supported leaf with user confirmation and
new schema validation. Automated migration is allowed only when semantics and
required fields are provably equivalent.

## Services rollout waves

| Wave | Candidate scope | Preconditions |
|---|---|---|
| S1 | Remote software, data, design, writing, video/audio, non-regulated marketing and admin work | T2B2+ Gig persistence/API authorization, published taxonomy/schema, provider readiness, uploads and moderation |
| S2 | Project/consulting/education leaves that are non-regulated after written review | Brief/proposal/workspace, evidence types, integrity and review policies |
| S3 | Free consultations and recurring external engagement terms | Availability/booking, anti-spam, meeting safety, cancellation and participant-truth operations |
| S4 | On-site/local categories with evidence-supported low risk | Location minimization, insurance/safety, incident/support operations and category policy |
| S5 | Regulated leaves classified evidence-gated | Regulator/legal decision, verification source, recheck/expiry, specialist operations and owner approval |
| S6 | Paid consultation or managed Services money | New owner-approved product contract plus payment/refund/payout/operations proof; otherwise remains deferred |

`DEFER` categories do not enter a generic hidden beta. They require their named
decision and evidence gates.

## Shop rollout waves

| Wave | Candidate scope | Preconditions |
|---|---|---|
| P1 | Existing standard parcel physical goods | Listing/SKU/inventory, persistent cart, checkout, backend payment truth, OTO, order, moderation and manual refund/settlement operations |
| P2 | Variant-heavy goods such as fashion and compatible accessories | Variant/SKU, structured compatibility, returns and catalog governance |
| P3 | Bulky, fragile or high-value existing goods | OTO service proof, package validation, insurance/claims and delivery-exception operations |
| P4 | New standard roots: toys/hobbies, office/business, instruments, tools, selected baby/pet goods | Category facets, prohibited-goods rules, returns, safety and fulfillment proof |
| P5 | Beauty, automotive, food/expiry-controlled and other regulated/controlled goods | SFDA/municipal/transport/product-safety decisions, batch/expiry/fitment facets and specialist moderation |
| P6 | Digital products | Separate product, intellectual-property, delivery, refund, tax, abuse and payment decision; otherwise remains deferred |

Private offers and auctions remain the external non-binding lane unless a new
decision explicitly authorizes managed checkout/winner payment. Taxonomy rollout
cannot change that commercial boundary.

## API and mobile cutover

Future taxonomy APIs return immutable release ID/version/checksum, domain,
stable keys, parent/child order, EN/AR labels, selectable/visibility status,
schema/facet profile references and safe deprecation aliases. Eligibility and
compliance decisions are separate authenticated APIs and are never embedded as
a client-editable taxonomy flag.

Mobile migration sequence:

1. retain current fixed fixture and repository abstraction;
2. add parser/validation tests for the future approved artifact;
3. prove root/group/leaf navigation, labels, RTL, saved-key migration and
   category removal behavior;
4. prove facet loading only after leaf selection and safe fallback for unknown
   definitions;
5. prove offline cache versioning and forced refresh for retired releases; and
6. activate only after web/backend release and explicit mobile owner approval.

This research milestone does not modify JNBKmobile or its fixture.

## Validation and governance

Automated gates for an eventual candidate include:

- JSON schema validity and deterministic serialization;
- unique keys/IDs, valid parents, acyclicity, labels, node types and ordering;
- complete mappings and resolvable aliases/replacements;
- no duplicate cross-registry concepts or category-versus-facet errors;
- facet option validity and category-profile applicability;
- regulated node source/gate coverage;
- no imports from `data/taxonomy/proposals/`;
- search, URL, form/schema, moderation, analytics and historical-reference tests;
- EN/AR native review, accessibility, RTL/LTR and mobile feasibility;
- immutable checksums/manifests, approvals and rollback selection; and
- clean repository, security, secrets and environment-example checks.

Manual approval is separated among author, taxonomy reviewer, compliance/native
reviewer, owner and releaser. A single staff grant cannot author and publish the
same release.

## Observability and rollback

Per release and leaf, measure safe aggregate browse selection, zero-result rate,
form abandonment, invalid-field rate, moderation/report rate, provider evidence
failure/expiry, support contacts, alias resolution and API/client version errors.
Do not rank or launch based on unreviewed sensitive attributes.

Rollback selects the last approved immutable release for new discovery and
creation, stops new creation in affected leaves, preserves old records and
aliases, and invalidates caches/search projections. It does not delete or
silently remap historical listings/Gigs, revoke evidence without a reason, or
hide open orders/workspaces/cases.

## Infrastructure prerequisite for later integration

This research and T2B1 are persistence-free. MongoDB connectivity was not
accessed or required. Before T2B2 integration testing, the updated MongoDB
credential must be runtime-verified from the authorized homelab target
`ssh proof-host` in a separately authorized task. The VPS is not an active
target. That prerequisite does not block this inert research milestone.

## Exit criteria for this research milestone

- all proposal artifacts are labeled inert and validate;
- current canonical Shop/Services taxonomies and mobile fixture are unchanged;
- runtime/API/database/UI/mobile code is unchanged;
- official citations support regulated classifications;
- independent taxonomy, product/security, and compliance/mobile/operations
  reviews reach zero blocker, high, medium and actionable-low findings; and
- exact research paths are committed and pushed separately from T2B1.

Meeting these criteria closes research only. It does not publish vNext.
