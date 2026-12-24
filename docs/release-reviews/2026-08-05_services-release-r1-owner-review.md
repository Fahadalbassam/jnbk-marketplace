---
title: "Services Release R1 Owner Review Pack"
status: "OWNER PUBLICATION APPROVAL REQUIRED — NOT PUBLISHED"
owner: "Founder / Product / Services"
applies_to: "services"
canonical: false
last_reviewed: "2026-08-05"
---

# Services release R1 owner review pack

> **R1 review pack only.** No `published` artifacts were created. No deployment or
> production activation is authorized by this document or by R1.

## 1. Exact artifact inventory

| Class | Path | Release ID | Version | Status |
|---|---|---|---|---|
| TAXONOMY | `data/taxonomy/services/releases/service-taxonomy-legacy-core-candidate-2026-07-30.json` | `service-taxonomy-legacy-core-candidate-2026-07-30` | `0.1.0-candidate.1` | `candidate` |
| TAXONOMY (compat) | `data/taxonomy/services/service-taxonomy.candidate.v0.1.json` | same | same | `candidate` |
| GIG_SCHEMA | `data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-07-30.json` | `service-gig-schema-legacy-candidate-2026-07-30` | `0.1.0-candidate.1` | `candidate` |
| GIG_SCHEMA | `data/taxonomy/services/releases/service-gig-schema-legacy-candidate-2026-08-01.json` | `service-gig-schema-legacy-candidate-2026-08-01` | `0.1.0-candidate.2` | `candidate` |
| GIG_SCHEMA (compat) | `data/taxonomy/services/service-gig-schema.candidate.v0.1.json` | same as 2026-08-01 | same | `candidate` |
| BRIEF_SCHEMA (historical) | `data/taxonomy/services/releases/service-brief-schema-legacy-candidate-2026-07-30.json` | `service-brief-schema-legacy-candidate-2026-07-30` | `0.1.0-candidate.1` | `candidate-translation-review-required` |
| BRIEF_SCHEMA (curated Arabic) | `data/taxonomy/services/releases/service-brief-schema-arabic-review-candidate-2026-08-05.json` | `service-brief-schema-arabic-review-candidate-2026-08-05` | `0.1.0-candidate.2` | `candidate-translation-review-required` |
| BRIEF_SCHEMA (compat) | `data/taxonomy/services/service-brief-schema.candidate.v0.1.json` | legacy ID | `0.1.0-candidate.1` | `candidate-translation-review-required` |
| AVAILABILITY_OVERLAY | `data/taxonomy/services/releases/service-launch-availability-review-candidate-2026-08-05.json` | `service-launch-availability-review-candidate-2026-08-05` | `0.1.0-candidate.1` | `candidate` |
| PROPOSAL | `data/taxonomy/services/service-expansion.proposal.v0.1.json` | n/a | proposal | owner-review-only |
| HISTORICAL | `data/taxonomy/mobile/JNBK_Mobile_Taxonomy_*_2026-08-02.json` | references legacy IDs | fixture | not runtime |

## 2. SHA-256 table

| Path | SHA-256 | Bytes |
|---|---|---|
| `releases/service-taxonomy-legacy-core-candidate-2026-07-30.json` | `eecf26a7198511b9717e7caf6c6b47f9e31dcb5a5f6fec84fffdb05cc53d7b14` | 361151 |
| `releases/service-brief-schema-legacy-candidate-2026-07-30.json` | `1f379d775a8b3e1f8ba0075235ab2de73a69196cf316740e333e216a76f5360f` | 602185 |
| `releases/service-brief-schema-arabic-review-candidate-2026-08-05.json` | `fda594a8c48b70f5d5335dde8bfe1ce31785371c1850fabb78662ce1a5b45434` | 977999 |
| `releases/service-gig-schema-legacy-candidate-2026-07-30.json` | `c9b73c84363a5de6d366ad248de5513a8659d19611e0b5b9752d74242a395f5d` | 270050 |
| `releases/service-gig-schema-legacy-candidate-2026-08-01.json` | `505ce04feb90bf7713f77ef70054a4773c41a941bbab23068489f76f0532872e` | 268847 |
| `releases/service-launch-availability-review-candidate-2026-08-05.json` | `25a37631bf998b42fac56f9df7014a764113946f369cd40978f3206006f09770` | 37762 |
| `service-taxonomy.release-manifest.json` | `c5736d146b7c1cdcee4b3b09ee9a0ce8cfdac45f5c884f0f4851f8c51be4ce91` | 520 |
| `service-brief-schema.release-manifest.json` | `51a1168155e465a56022d9eaf4b301bfa79378c3050cd59a9af0ede71530c15c` | 936 |
| `service-gig-schema.release-manifest.json` | `149539cc27cdc5fa9e41ddc483f90aefb11c104b165d21e5a460ec709a305480` | 847 |

## 3. Derived counts

| Domain | Metric | Count |
|---|---|---|
| Taxonomy | categories | 78 |
| Taxonomy | leaves | 68 |
| Taxonomy | skills | 700 |
| Gig schema | metadata fields | 59 |
| Gig schema | feature rows | 46 |
| Gig schema | extras | 48 |
| Gig schema | service-type groups | 8 |
| Gig schema | category specs | 68 |
| Brief schema | category brief specs | 68 |
| Brief schema | translation-review fields (Arabic candidate) | 1397 |

## 4. Expected-count comparison

| Target | Expected | Actual | Verdict |
|---|---|---|---|
| Categories | 78 | 78 | PASS |
| Leaves | 68 | 68 | PASS |
| Skills | 700 | 700 | PASS |
| Gig metadata fields | 59 | 59 | PASS |
| Gig feature rows | 46 | 46 | PASS |
| Gig extras | 48 | 48 | PASS |
| Gig service-type groups | 8 | 8 | PASS |
| Gig category specs | 68 | 68 | PASS |
| Brief leaf coverage | 68 | 68 | PASS |

**EXPECTED_COUNT_MISMATCHES:** none

## 5. Tree/composition verdict

- Stable category ancestry with exactly one path per node: **PASS**
- No cycles, orphan parents, or duplicate keys: **PASS** (`validateCandidateTaxonomyData()` empty)
- Every selectable leaf has gig schema and brief schema: **PASS**
- No orphan gig/brief keys: **PASS**
- Metadata inheritance deterministic: **PASS** (existing T1.1A composition tests)
- Provider identifier compatibility (lowercase slug keys): **PASS** — no incompatible taxonomy keys found

## 6. Orphan/missing-key report

No orphan or missing keys detected in taxonomy ↔ gig ↔ brief composition.

## 7. Arabic review summary

- New immutable candidate: `service-brief-schema-arabic-review-candidate-2026-08-05`
- Curated Modern Standard Arabic labels/help for all 1397 brief fields
- Shared dictionary documented in `docs/release-reviews/2026-08-05_services-brief-arabic-review-dictionary.md`
- Historical `service-brief-schema-legacy-candidate-2026-07-30` bytes unchanged

## 8. Remaining translation-review flags

All 1397 fields in the Arabic candidate retain `translationReviewRequired: true`.
Owner must not clear flags until editorial sign-off.

## 9. Launch availability summary

| State | Count |
|---|---|
| ENABLED | 58 |
| ENABLED_SELF_DECLARED | 1 |
| COMING_SOON | 9 |
| DISABLED | 0 |
| PROHIBITED | 0 |

## 10. Regulated/prohibited categories requiring owner attention

| Category key | Proposed state | Reason |
|---|---|---|
| `business.accounting-bookkeeping` | ENABLED_SELF_DECLARED | SOCPA-scoped evidence required |
| `lifestyle.fitness-nutrition` | COMING_SOON | Nutrition clinical boundary unresolved |
| `lifestyle.events` | COMING_SOON | Permit evidence required |
| `lifestyle.coaching` | COMING_SOON | Coaching/regulated wellness overlap |
| `tutoring-education.*` (7 leaves) | COMING_SOON | Tutoring/safeguarding legal decision |

## 11. Web/provider/mobile identifier compatibility

- Taxonomy keys remain lowercase dotted slugs within provider validation bounds
- Mobile fixtures still reference historical candidate IDs (unchanged in R1)
- R2 publication must update mobile contract references separately

## 12. Proposed R2 published release IDs and versions

| Domain | Proposed published ID | Proposed version |
|---|---|---|
| Taxonomy | `service-taxonomy-published-core-2026-08-XX` | `1.0.0` |
| Gig schema | `service-gig-schema-published-2026-08-XX` | `1.0.0` |
| Brief schema | `service-brief-schema-published-2026-08-XX` | `1.0.0` |
| Availability | `service-launch-availability-published-2026-08-XX` | `1.0.0` |

> Exact date suffix and Arabic editorial clearance are owner decisions in R2.

## 13. Exact artifact paths R2 would create

- `data/taxonomy/services/releases/service-taxonomy-published-core-2026-08-XX.json`
- `data/taxonomy/services/releases/service-gig-schema-published-2026-08-XX.json`
- `data/taxonomy/services/releases/service-brief-schema-published-2026-08-XX.json`
- `data/taxonomy/services/releases/service-launch-availability-published-2026-08-XX.json`
- Updated manifests with `published` entries and production `currentReleaseId`

## 14. Rollback model

- R1 candidates remain immutable historical inputs
- R2 publication adds new `published` artifacts; rollback = repoint manifest `currentReleaseId` to prior published release (never mutate published bytes)
- `published-only` access mode continues to deny all candidates

## 15. Owner decisions (do not mark approved in R1)

- [ ] Approve taxonomy candidate content (`service-taxonomy-legacy-core-candidate-2026-07-30`)
- [ ] Approve gig schema candidate content (`service-gig-schema-legacy-candidate-2026-08-01`)
- [ ] Approve Arabic brief candidate (`service-brief-schema-arabic-review-candidate-2026-08-05`)
- [ ] Approve launch availability mapping (`service-launch-availability-review-candidate-2026-08-05`)
- [ ] Approve proposed R2 published release IDs and semantic versions
- [ ] Confirm candidate history remains immutable
- [ ] Authorize R2 to create `published` artifacts
- [ ] Confirm no deployment/public activation is authorized by R2 documentation alone
