---
title: "Services Analytics"
status: "PROPOSED — CONSENT/RETENTION REVIEW REQUIRED"
owner: "Product Analytics / Privacy"
last_reviewed: "2026-07-24"
---

# Services analytics

Event families:

- landing/search/filter/sort/skill/gig/provider/portfolio impressions and safe conversions;
- save/message/inquiry/brief publish/proposal submit/update/withdraw/accept/reject;
- external-engagement, requirements, checkpoint/evidence share, deliverable share, revision, call, report, and eligible-review states;
- provider onboarding/readiness/profile/skill/portfolio/availability/gig lifecycle;
- moderation/risk/call/provider exception queue age/outcome;
- participant-reported completion or cancellation, with actor attribution and explicit separation from payment, delivery, quality, and revenue.

Events use allowlisted fields, schema version, opaque IDs, deduplication, source (web/mobile/server), locale, and safe experiment context. Never collect message/brief/proposal/deliverable/evidence content, contact details, raw URLs, precise private availability/location, verification/risk data, provider tokens, or admin reveal values.

Do not calculate Services GMV, provider earnings, payment conversion, funded milestones, refunds, payouts, or JNBK-verified completion from external terms or participant reports. Any participant-entered amount is excluded from JNBK financial truth.

Separately approved JNBK-owned boost, placement, advertising-credit, or subscription analytics must derive from reconciled server-side payment truth and use a distinct product/event namespace. Define consent/legal basis, access, retention/deletion, bot/internal filters, sampling, and audit-versus-product separation before activation.
