---
title: "Services Web Behavior"
status: "MANAGED COMMERCE — CURRENT TARGET; 286F020B PRE-CHECKOUT"
owner: "UX / Web / Services"
last_reviewed: "2026-08-21"
---

# Services web behavior

The Product Contract and ADR-0005 supersede the prior external-only behavior
model. At `286f020b`, the real browser surface ends at provider onboarding,
My Services and private governed Gig authoring. Publication, managed checkout,
payment and engagement behavior below is owner-approved target behavior, not an
implemented claim.

- Public discovery/filter state is URL-addressable and validated; gig/provider cards use safe DTOs and stable skeletons.
- Detail pages foreground scope, provider, fixed/package options, timing, revisions, exclusions, trust/report, and the managed-commerce boundary.
- Primary conversion for an eligible published Gig is managed checkout; an accepted custom offer also enters managed checkout. Until `P4` and later commerce phases exist, the UI must not render a fake publication or checkout action.
- Brief/onboarding/gig/proposal forms use step persistence without storing sensitive evidence in browser storage; error summaries and field focus are accessible.
- Inbox and managed-engagement presentation may reuse mature layouts, but available actions come from server DTOs and current participation/state.
- Requirements, immutable delivery events, revisions, acceptance and disputes follow the managed engagement state. User assertions never override authoritative server payment or lifecycle truth.
- Supplemental external-artifact widgets, if separately enabled, show “Shared by user,” safe-link warnings, and “Not verified by JNBK”; they never show payment confirmed.
- Loading, empty, error/retry, policy-blocked, rate-limited, moderation-blocked, and success states have English/Arabic copy and never turn retry into duplicate submit.
- Arabic shell is RTL, English LTR, and UGC uses `dir="auto"`; logical layout, table/card transformation, overlays, editor, calendars/time zones, call controls, and keyboard direction are tested.
- Managed checkout, manual-refund and settlement-status components are approved but absent at `286f020b`. Browser return is UX only; NeoLeap/Al Rajhi server confirmation, inquiry, webhook and reconciliation determine captured payment truth. No component may claim a user wallet, escrow or guaranteed completion. Historical external-engagement UI is supplemental only.

Responsive behavior preserves offer/package snapshots, authoritative engagement status, deadlines, attachments, participant identity, applicable non-verification labels, and primary/secondary actions when desktop tables become mobile cards or sheets.
