---
title: "Shop Web Behavior"
status: "ACTIVE PRODUCT CONTRACT - IMPLEMENTATION NOT VERIFIED"
owner: "UX / Web"
last_reviewed: "2026-07-24"
---

# Shop web behavior

- Server-rendered public discovery uses safe public DTOs and canonical metadata; interactive filters update validated URLs and preserve back/forward behavior.
- Loading uses layout-stable skeletons; empty states explain the next safe action; retry never duplicates a mutation.
- Tables become card/list surfaces without losing participant attribution, warning, state, deadline, or actions.
- Arabic sets shell `dir="rtl"`; English `dir="ltr"`; user content uses `dir="auto"`. Logical properties, icons, drawers, carousels, breadcrumbs, progress, charts, and keyboard direction are tested.
- Forms preserve non-sensitive input across recoverable errors, focus the error summary/field, announce state, and reject double submission.
- Saved/watchlist state merges only through an authenticated server contract. Guest local state never authorizes messaging, a deal mutation, or a purchase.
- Listing details prioritize **Message seller** and **Start external deal**. Delivery preferences are labeled informational.
- External payment/delivery widgets show author, full destination where safe, interstitial warning, **user-arranged** language, and **not verified by JNBK** before any outbound action.
- External Deal Workspace actions come from an actor-safe API projection; cached/client state cannot infer participation or lifecycle eligibility.
- Participant-reported progress remains attributed and visually distinct from platform moderation state on every breakpoint.
- Historical managed records, if exposed, use a persistent historical/read-only banner and no financial, shipment, refund, or payout mutation.

Legacy cards, wizards, tables, sheets/dialogs, inbox, profiles, and admin presentation remain reuse candidates after component, accessibility, responsive, RTL, and backend dependency mapping. The Order Hub shell is `REUSE_PRESENTATION_AS_EXTERNAL_DEAL_WORKSPACE`; receipt, payment, shipment, refund, payout, escrow, and protected-checkout semantics are removed.

`/cart` redirects or presents saved items only. Peer `/checkout`, peer payment result, shipment creation/tracking-as-JNBK-truth, refund execution, and payout routes are hidden, absent, or fail closed.
