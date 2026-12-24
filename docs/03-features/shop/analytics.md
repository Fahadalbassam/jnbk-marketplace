---
title: "Shop Analytics"
status: "PROPOSED - CONSENT/RETENTION REVIEW REQUIRED"
owner: "Product Analytics / Privacy"
last_reviewed: "2026-07-24"
---

# Shop analytics

Use versioned, allowlisted events with internal opaque actor/session IDs where permitted. Do not collect message/evidence bodies, full search free text, phone/account handles, external payment links, map locations, addresses, provider payloads, raw object keys, or sensitive admin details.

Active funnel families:

- discovery impression, search, filter, sort, category, listing, and storefront;
- save/unsave, share, report, block, and message intent;
- conversation start, external-deal start, proposal/summary revision, acknowledgement, participant-reported close, and report;
- seller draft/readiness/publish/pause/archive/relist, inquiry response, and owned aggregate analytics;
- moderation queue age/outcome, prohibited-item action, and external-link risk outcome using non-PII dimensions.

External-deal events describe platform interactions, not commercial conversion. A `deal_closed` or participant-reported handoff event must never be analyzed or exported as JNBK-verified paid, shipped, delivered, refunded, or protected.

Legacy cart, checkout, peer payment, shipment, refund, payout, and ledger events are historical telemetry only and must not feed active Shop funnels, KPIs, recommendations, or seller earnings. If JNBK-owned boosts/placements/subscriptions are later approved, their conversion uses separately namespaced, reconciled server events rather than client success.

Deduplicate with event/action IDs and separate product analytics from immutable audit/security telemetry. Define consent/legal basis, access, retention, deletion, sampling, bot/internal traffic, experiment assignment, minimum aggregation thresholds, and Arabic/English parity before activation.
