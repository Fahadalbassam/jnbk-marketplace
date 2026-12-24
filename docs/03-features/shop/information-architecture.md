---
title: "Shop Information Architecture"
status: "ACTIVE PRODUCT CONTRACT - IMPLEMENTATION NOT VERIFIED"
owner: "Product / UX"
last_reviewed: "2026-07-24"
---

# Shop information architecture

```text
Shop
|- Discover: landing, search/results, categories, listing details, seller storefront
|  `- trust-and-safety guidance
|- Keep: saved listings/watchlist and sharing
|- Connect: inbox, seller inquiry, report, and block
|- Agree: negotiation, external deal proposal/summary, participant acknowledgement
|  `- governed external payment/delivery information, when enabled
|- Track: External Deal Workspace, participant-reported notes, report history
|- Sell: dashboard, drafts, create/edit/publish/pause/archive listings
|  `- listing analytics, inquiries, deal summaries, moderation status
`- Operate: listings, users/sellers, reports, prohibited items, external-deal safety
   `- strictly authorized message/deal evidence access
```

## Route posture

Candidate v2 public contracts use `/shop`, `/shop/search`, `/shop/categories/[slug]`, `/shop/listings/[id]`, `/shop/sellers/[handle]`, and `/shop/trust-safety`. Authenticated work uses `/dashboard/shop`, `/dashboard/shop/watchlist`, `/dashboard/messages`, and an External Deal Workspace route under `/dashboard/deals/[id]`. Admin work remains on the dedicated, host-gated admin family.

Route names are documentation contracts, not proof of implementation. Deep links use validated query schemas and never carry authorization truth.

## Historical managed surfaces

| Legacy surface | Required posture |
|---|---|
| `/cart` | redirect or re-present as saved items; never a checkout cart |
| `/checkout` and peer payment result | absent, hidden, or fail closed |
| buyer/seller orders | historical read-only, or presentation repurposed for external deal history |
| Order Hub | `REUSE_PRESENTATION_AS_EXTERNAL_DEAL_WORKSPACE` |
| peer shipment/tracking, refund, payout, ledger | historical read-only only; no new peer mutation |

Historical labels must be unmistakable. The repurposed workspace must use **external deal**, **user-arranged payment**, **user-arranged delivery**, and **not verified by JNBK** rather than managed-commerce language.

Legacy paths and presentation evidence are recorded in the [page/action matrix](pages-actions-matrix.md) and UI reuse manifest.
