---
title: "M2B1 Public Listing Contract Review"
status: "APPROVED FOR COMMIT/PUSH"
owner: "Shop / API / Data / Security / Mobile"
applies_to: "M2B1 backend public discovery foundation"
canonical: false
reviewed: "2026-08-11"
---

# M2B1 public Listing contract review

## Verdict

The implemented M2B1 contract is consistent with managed JNBK commerce and is
approved for exact staging, local gates, commit, and push.

Final independent review counts:

- Blocker: 0
- High: 0
- Medium: 0
- Low deferred: 1

## Contract closure

| Boundary | Reviewed result |
|---|---|
| Listing persistence | exact schema v1, UUIDv4 IDs, localized content, BSON `Long` positive safe minor-SAR base display price, explicit lifecycle/moderation/deletion, coherent timestamps/version |
| Public eligibility | published/approved/active/non-deleted structure, valid publication time, published selectable Shop authority, enabled seller account, unique active profile |
| Public card | exact allowlist with no internal seller ID or PII; avatar and thumbnail literal `null` |
| Query | exact five-key surface; no text, category, condition, raw filter, operator, sort object, projection, or aggregation input |
| Pagination | signed deterministic v1 query-bound cursor; newest Date descending/UUID ascending seek; conservative structural continuation is explicit |
| API | shared anonymous `/api/v1`; no Auth0, cookie, bearer, fixture, or mobile-only route; standard envelope/errors and hardened no-store responses |
| Rate/network | named 60/minute network-action plus 6,000/minute global policy; production trusted ingress/IP required; raw/spoofed network values denied |
| Index | exact manifest-only newest-public index; stale Listing indexes removed; no apply/drop/Atlas path |
| Product | managed-commerce truth preserved; base display price is not Checkout/payment total; all downstream commerce flows deferred |

## Corrected review findings

Review-driven corrections are executable and closed: exact persistence enum
types, one-code-point canonical profile names, deletion/publication ordering,
forwarded-host mismatch denial, repository-throw sanitization, faithful seek
execution, conservative continuation documentation/tests, transaction-control
rethrow, truthful no-index work wording, active API documentation status, and
base display-price semantics.

## Low deferral

Because seller authority is resolved after a bounded structural window,
seller-ineligible runs can produce an empty nonterminal page. The contract
requires clients to follow `nextCursor` while `hasMore:true`, so no scanned row
is repeated or skipped. The tradeoff is extra request/rate cost. A future
bounded join/refill design may improve page density only after separate
security, query-work, index, and mobile compatibility review.

## Operational dependency

`ix_listings_public_published` has not been applied or runtime-proven. The route
is logically correct without it, but production query work may be
collection-scale. Index rollout and explain evidence require a separate
authorized operational milestone. `INDEXES_APPLIED=false`.

## Mobile handoff

The shared contract is sufficient for M2B2 when the final backend SHA is pushed
and local/origin synchronization is `0/0`. Mobile must treat the cursor as
opaque, format integer minor SAR units, support `thumbnail:null` and
`avatarUrl:null`, continue an empty page when `hasMore:true`, never substitute
fixtures after a real response, and branch on stable error codes rather than
human messages.
