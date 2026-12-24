---
title: "Taxonomy Release and Category Availability Policy"
status: "OWNER-APPROVED — 2026-08-04"
owner: "Product / Services / Shop"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-06"
---

# Taxonomy release and category availability policy

Professionally curate **current taxonomy plus vNext** into launch v1. **Taxonomy release** and **launch availability** are separate concerns.

Do not automatically activate every vNext category.

## Availability states

| State | Meaning |
|---|---|
| `ENABLED` | Selectable; standard governed launch |
| `ENABLED_SELF_DECLARED` | Selectable; provider-submitted credentials may display with explicit not-verified-by-JNBK statement |
| `COMING_SOON` | Visible but not selectable for new Gigs/listings |
| `DISABLED` | Not selectable; existing published items may require unpublish/migration |
| `PROHIBITED` | Blocked; reactive enforcement |

Category states exist because metadata, skills, schemas, payment behavior, dispute policy, delivery mode, safety policy, and web/mobile contracts differ.

## Required before published release

- stable ancestry;
- English/Arabic review;
- metadata/facets;
- skills;
- Gig/listing schema;
- launch availability assignment;
- policy classification;
- mobile contract;
- migration mapping from prior releases.

## Provider selection

Providers choose among **selectable, currently available** categories only.

`ENABLED_SELF_DECLARED` categories may display provider-submitted credentials with mandatory **not verified by JNBK** labeling. JNBK does not certify professional skill, competence, licensing, treatment quality, or regulatory eligibility by default.

## Regulated categories

Regulated categories may require category-specific evidence and declarations beyond ordinary self-declared credentials. Mandatory regulated evidence cannot be bypassed by JNBK Verified Provider payment.

See [regulated services launch gates](../../product-research/jnbk-regulated-services-launch-gates.md) and taxonomy vNext research artifacts.

## Immutable releases

Published taxonomy, Gig schema, and brief schema releases are immutable. Candidate artifacts remain development/test review inputs only until promoted to `published`.

Services runtime resolution now selects a single immutable **release bundle** that pins taxonomy, Gig schema, brief schema, and launch availability together. `currentPublishedBundleId` remains absent until R2. Legacy `currentReleaseId` is superseded and rejected by manifest validation. R1.3.2 (2026-08-06) sealed historical availability pairing independence, complete bundle semantic validation, mandatory domain-manifest authority in the validated builder, deep-frozen release sets, and private immutable browse bindings with narrow taxonomy/availability semantics. R1.3.1 (2026-08-06) added role-based bundle validation (`review` / `published` / `historical`), snapshot DTOs, and manifest history byte-identity rules. Synthetic published-path proof exists in unit tests only; no committed `published` artifacts. Historical releases remain valid under their own pairings; advancing current review taxonomy does not invalidate historical availability artifacts. T2B3 must snapshot bundle ID/version/hash, component release refs, and availability decision/version at activation from the trusted resolver — never from client input.
