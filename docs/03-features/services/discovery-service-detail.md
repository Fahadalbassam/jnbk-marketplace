---
title: "Services Discovery and Detail"
status: "MANAGED COMMERCE — CURRENT TARGET; 286F020B PRE-PUBLICATION"
owner: "Services / Search / UX"
last_reviewed: "2026-08-21"
---

# Discovery and service detail

The Product Contract and ADR-0005 supersede the former external-only discovery
model. At `286f020b`, private Gig authoring exists but public Service publication
and managed checkout/payment/engagement do not. The behavior below is approved
target behavior and must not be presented as already implemented.

Search/filter/sort operates over public eligible DTOs only. Candidate facets include skill/category, service type, language, availability, turnaround guidance, accurately scoped readiness label, rating with minimum-sample policy, and governed fixed/package pricing. Location/contact facets require privacy policy.

Service detail presents provider summary, scope, fixed/package options, expected
deliverables, timing, revisions, requirements, exclusions, portfolio, eligible
review summary, and trust/report controls. For an eligible published Gig, the
primary commercial action enters JNBK-managed checkout; acceptance of a custom
offer does the same. Message/inquiry paths may support questions but cannot
replace managed payment truth.

Ranking separates organic relevance from any separately approved and clearly labeled JNBK-owned paid placement (`OD-012`). Query schemas cap cost and pagination and resist regex/NoSQL injection and scraping. Empty/blocked results explain visibility or policy without revealing moderation/risk detail.

No checkout CTA may appear before publication and commerce runtime are real.
When implemented, browser return remains UX only and NeoLeap/Al Rajhi server
confirmation, inquiry, webhook and reconciliation determine captured payment
truth. Structured data and public copy must not claim a user wallet, escrow,
guaranteed completion or automatic payout. Manual refund and provider settlement
claims require their durable operational truth and audit.
