# VNX1-D availability, facets, mobile, and bundle release review

Review state: FINAL_REVIEW_STATUS CLOSED
Reviewed candidate date: 2026-08-10
Review recorded: 2026-08-11 (Asia/Riyadh)

## Decision

The VNX1-D candidate graph passed final independent review and repository gates. It is not owner-approved, published, runtime-active, runtime-resolvable, or effective/runtime-selectable; 35 leaves remain candidate-selectable recommendations only. VNX1-E remains the next owner/native-Arabic/editorial/policy decision gate; R2 remains a separate publication and activation phase.

## Authority and release integrity

- All nine input authority bytes match their required SHA-256 values.
- The taxonomy component pins structure, semantic vocabulary, migration, and B2B composition manifest without flattening them into the legacy `ServiceTaxonomyData` shape.
- The exact-four bundle validates only as an unregistered historical candidate. It is not added to production bundle compatibility, release manifests, or static registries.
- All five production manifest files and the current review bundle retain their required bytes and current review IDs; published pointers remain absent.
- Deterministic generation produced identical dry-run output twice. A second immutable write returned `wrote=false` for every target.
- Runtime import closure and direct application-source scans contain no VNX1-D artifact ID.

## Availability and evidence

- Coverage is 136/136 with `35 ENABLED` candidate recommendations and `101 COMING_SOON`; runtime enabled/selectable is 0/0.
- Only direct-reuse, legacy-enabled, standard-policy, non-safety, non-credential rows receive an `ENABLED` recommendation.
- Safety review is 42; credential/evidence review is 27; B2B targetless deferrals are 65 and none are promoted.
- All 68 legacy rows are traced across 77 mapping traces. State, disposition, rationale, location, evidence, and summary mutations are rejected by source-aware validation.
- Ordinary optional certifications remain provider-submitted/not verified for all 136 leaves, satisfy no category publication gate, and do not authorize `ENABLED_SELF_DECLARED`.

## Public facets and query boundary

- The authority has 126 exact definitions and complete 136-leaf applicability: four core, 109 finite Gig, six bounded-number Gig, and seven optional-context B2B definitions.
- B2B exposure is limited to 570 unique IDs / 897 references from each leaf's exact `optionalResolvedTargetIds`; evidence registries and 65 deferred source IDs are excluded.
- Client Brief answers, credential documents/status, precise location, contact, payment/refund/settlement, moderation, owner/admin notes, upload/R2 identifiers, signed URLs, free text, unbounded numbers, public price, and city/radius are private or rejected.
- Query validation is authority-only and exact-key, bounded to eight filters, 20 values, and limit 50. Prototype, dollar, dotted, unknown, cross-leaf, and out-of-range inputs fail closed.
- No route, query execution implementation, index definition, or index application is created.

## Mobile consumer boundary

- The development export has exact 198/14/48/136 counts, stable IDs, EN/AR labels, RTL metadata, ancestry, candidate availability, unresolved gates, packages/service types, delivery modes, and the public facet projection.
- All five authority references bind exact bytes. Candidate-selectable count is 35 while effective selectable and runtime-active counts remain zero.
- Recursive private-field scanning rejects camelCase, snake_case, owner/admin, evidence, financial, exact-location, and storage capability leakage at both exporter and validator seams.
- Historical mobile fixtures remain unchanged; JNBKmobile is not accessed or modified.

## Owner-review completeness

The immutable owner pack SHA is `a500db866283450c11b7539f7daf88ed725709bf21e87f63b023573de97c08ee`. It contains exact output, input, bundle-component, and pointer inventories; per-leaf and policy queues; 144 taxonomy, 129 Brief, and 733 target-level B2B decisions; two Arabic collisions; facet native-review indexes; separate ordinary self-declaration and availability-state choices; explicit VNX1-E checklists; and exact R2 prerequisites. No box is checked.

## Verification at this review point

FINAL_REVIEW_STATUS: CLOSED

Final independent findings: BLOCKER 0, HIGH 0, MEDIUM 0, LOW DEFERRED 0.

Final verification: focused 19/19; default full unit timeout-affected at 161/164 files and 1696/1702 tests with six timeout-only failures and zero assertion failures; exact unchanged one-worker rerun 41/41; typecheck PASS; lint PASS; DB contract PASS; build PASS; Markdown PASS; secrets PASS; env examples PASS; diff check PASS.

Implementation committed and pushed through `d215ece30c8118d53f65b8945ff60e776eba0fae`.

Candidate posture remains `ownerApproved=false`, `runtimeActive=false`, and `publishReady=false`. This review does not imply VNX1-E approval, R2 publication, pointer movement, or runtime activation.

## Independent review ledger

| Reviewer | Blocker | High | Medium | Low deferred | Status |
| --- | ---: | ---: | ---: | ---: | --- |
| Taxonomy/release integrity | 0 | 0 | 0 | 0 | Closed |
| Security/privacy/query | 0 | 0 | 0 | 0 | Closed after fail-closed mobile/query corrections |
| Web/mobile compatibility | 0 | 0 | 0 | 0 | Closed after fail-closed mobile-seam corrections |
| Product/policy/Arabic/owner | 0 | 0 | 0 | 0 | Closed after selectability wording correction |
