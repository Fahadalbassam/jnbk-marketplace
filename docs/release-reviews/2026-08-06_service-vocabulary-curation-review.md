---
title: "VNX1-B2A service vocabulary curation review"
status: "CANDIDATE — NOT OWNER APPROVED"
owner: "Founder / Architecture"
applies_to: "services"
canonical: true
last_reviewed: "2026-08-06"
run_id: "2026-08-06-vnx1-b2a"
---

# Service vocabulary curation review (VNX1-B2A)

## Summary

VNX1-B2A delivers an inert semantic vocabulary curation matrix and 700-source migration candidate derived from `services-skills-vnext.proposal.json` and bridged against structure candidate `service-taxonomy-vnext-structure-candidate-2026-08-06-2`. No runtime registry, review pointer, bundle component, or published release changed.

## Artifacts

| Artifact | ID | Version | SHA-256 |
|---|---|---|---|
| Semantic registry curation (historical triage) | `service-vocabularies-vnext-curation-candidate-2026-08-06` | `0.1.0-candidate.1` | `e11813243387c98626b0a009a30407a59e634dc8034e8bd81fd1bf0299c11adf` |
| Source migration matrix (historical triage) | `service-vocabulary-source-migration-candidate-2026-08-06` | `0.1.0-candidate.1` | `ea903bbe15c3e1ee92d7933820c3134466c12580c275694b2cc59ac59a1df733` |
| Semantic registry curation (authority) | `service-vocabularies-vnext-curation-candidate-2026-08-06-2` | `0.1.0-candidate.2` | `ba7a3ba9e784de386b79157851b4585a5c91e29a2d21935289634efd62ad8b61` |
| Source migration matrix (authority) | `service-vocabulary-source-migration-candidate-2026-08-06-2` | `0.1.0-candidate.2` | `5bbd35a90ce22699d8a49e5638383e5175fdb55598d80b300e5069364e0be25a` |

B2A candidate.1 remains immutable historical triage. B2A.1 candidate.2 is the authority-corrected pair for ongoing domain curation.

## Registry counts (12 layers, 273 targets)

| Layer | Count |
|---|---:|
| skills | 50 |
| toolsSoftware | 43 |
| platforms | 23 |
| frameworksSdks | 23 |
| programmingLanguages | 19 |
| naturalLanguages | 15 |
| specializations | 24 |
| industries | 16 |
| deliverables | 37 |
| deliveryModes | 6 |
| engagementModels | 8 |
| providerEvidenceTypes | 9 |
| **Total** | **273** |

## 700-source migration action counts

| Action | Count |
|---|---:|
| MAP | 89 |
| REVIEW_REQUIRED | 611 |
| RETAIN_AS_CAPABILITY | 0 |
| MERGE | 0 |
| SPLIT | 0 |
| DEPRECATE | 0 |

## Confidence counts (candidate.2 authority)

| Confidence | Count |
|---|---:|
| HIGH | 89 |
| DETERMINISTIC | 0 |
| EDITORIAL_REVIEW_REQUIRED | 611 |

- **Review-required rows:** 611 (609 curation queue + 2 ambiguous exact-label pairs)
- **HIGH-confidence proposal MAP rows:** 89 (`editorialReviewRequired=true`; not publish-ready)
- **Deterministic proposal MAP rows:** 0 (B2A.1 authority lane)
- **Publish-ready rows:** 0
- **Unclassified sources:** 0

## Unresolved editorial items

| Item | Disposition |
|---|---|
| `skill_bookkeeping` | Ambiguous exact label (`skill.bookkeeping` vs `specialization.bookkeeping`) — `REVIEW_REQUIRED` |
| `skill_color-grading` | Ambiguous exact label (`skill.color-grading` vs `specialization.color-grading`) — `REVIEW_REQUIRED` |
| LinkedIn profile / optimization Arabic collision | Isolated with distinct proposed Arabic wording; `nativeReviewRequired=true` |
| SFX / sound effects Arabic collision | Isolated with distinct proposed Arabic wording; `nativeReviewRequired=true` |
| 609 curation-required sources | Explicit MAP/MERGE/SPLIT/DEPRECATE decisions deferred to editorial review |

## Cross-registry relationships

Eight explicit homonym relationships carried forward and validated (bookkeeping, color grading, data engineering, DevOps, education, MATLAB, SEO, web).

## B2B acceptance requirements

1. All 611 `REVIEW_REQUIRED` rows resolved with owner/editorial sign-off.
2. Arabic collision pairs receive native review approval.
3. Ambiguous bookkeeping and color-grading layer decisions recorded.
4. SPLIT-category skills (157) reconciled with semantic targets before taxonomy vocabulary candidate promotion.
5. Provider/gig storage contract implemented per decision pack below — not in B2A scope.

## B2A-04 — Provider and gig storage decision pack (document only)

### Provider private content

- Store canonical vocabulary IDs only.
- Proficiency and evidence remain separate typed fields.
- Persist label snapshots for historical display.
- Never authorize from display labels.

### Gig publication

- Canonical skill/capability IDs in typed fields.
- Tools/platforms/frameworks in separate typed fields.
- Immutable taxonomy/vocabulary release snapshot at publish time.
- Category applicability validated server-side against structure release.

### Public DTO

- Stable IDs only where public filtering requires them.
- Localized labels derived server-side.
- No private proficiency/evidence leakage.
- No internal review metadata in public projections.

### Mobile

- Consumes versioned vocabulary DTOs.
- Does not embed vocabularies as category children.
- Never invents IDs or capabilities locally.

## Runtime authority unchanged

- `currentReviewReleaseId`: `service-taxonomy-legacy-core-candidate-2026-07-30`
- `currentReviewBundleId`: `service-release-bundle-review-candidate-2026-08-06`
- Bundle components: taxonomy, gig schema, brief schema, availability (4)
- Structure candidate.2 SHA unchanged: `f2a16c44dc8307c79e063d789ce16f8d98b1769e41e3a581e96c8ca23baeb6b6`

## Owner approval

**Not claimed.** `semanticSkillCurationStatus` remains `incomplete`. R2 publication remains blocked until VNX1-B2B–E candidate lanes complete and owner review pack is signed.
