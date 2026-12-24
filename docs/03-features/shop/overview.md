---
title: "Shop Overview"
status: "ACTIVE PRODUCT CONTRACT — MANAGED PHYSICAL SHOP"
owner: "Product / Shop"
last_reviewed: "2026-08-25"
---

# Shop overview

Shop uses the owner-approved **`MANAGED_JNBK_COMMERCE`** model under the **2026-07-29 Managed Physical Shop Product Contract**. JNBK helps people discover physical products, assess sellers, save listings, maintain a persistent server-backed cart, checkout in seller-origin fulfillment groups, pay JNBK through NeoLeap / Al Rajhi, receive authoritative orders and OTO-managed shipments, and request governed refund or settlement handling when policy requires.

Services uses the owner-approved **`MANAGED_JNBK_COMMERCE`** model for the initial release (fixed/package/custom offers). See [Services overview](../services/overview.md). Shop and Services share managed payment, refund, and settlement patterns. OTO supports Shop physical fulfillment and optional Service physical/hybrid fulfillment (`OD-044`). See shop-managed-commerce-tracker.

> **Writer order (2026-08-25):** Shop provider-neutral closeout runs **after** Services provider-neutral closeout (`OD-043`).

## Active scope

- public Shop landing, search/results, categories, listing details, seller storefronts, and trust-and-safety guidance;
- persistent cart, seller-grouped checkout, payment attempts, and backend-confirmed paid orders;
- Order Hub, notifications, shipment tracking, delivery state, and buyer/seller order projections;
- seller listing drafts and create/edit/publish/pause/archive flows, inquiries, listing analytics, and moderation status;
- seller fulfillment readiness, OTO quote selection binding, shipment/AWB/tracking truth, and delivery confirmation;
- manual refund cases and manual seller settlement cases with durable audit, execution reference, and reconciliation;
- admin listing/user/seller moderation, prohibited-item enforcement, reports, payment/shipping recovery, and tightly authorized evidence access;
- reviews only after the owner approves an eligibility rule that does not overstate JNBK verification.

## Product boundary

JNBK holds buyer payment truth for managed physical Shop orders through **backend-confirmed** NeoLeap / Al Rajhi callbacks, webhooks, inquiry, or reconciliation only. Browser payment return and mobile deep links are **`UX_ONLY`**; they may show progress UI but cannot mark an order paid.

New physical Shop shipments are created only through **OTO** (`OTO_ONLY`). OTO
also supports optional ServiceEngagement physical/hybrid fulfillment per
`OD-044`. SmartShip is **`HISTORICAL_READ_ONLY`**. Refunds and seller
settlements are **`MANUAL_JNBK_OPERATIONS`** with first-class cases and audit;
ordinary cases reach `READY_TO_EXECUTE` / `READY_TO_TRANSFER` deterministically;
there is no automatic refund or automatic seller payout. Do not describe the
model as escrow.

Managed Service payment, delivery workflow, refunds, and provider settlement
follow the same managed-commerce model documented under Services.

## Active lifecycle

```text
discover listing
-> add to persistent cart
-> seller-grouped checkout session
-> immutable address/package/quote snapshots
-> payment attempt (NeoLeap / Al Rajhi)
-> backend-confirmed paid
-> fulfillment group per seller origin
-> OTO quote / order / shipment / AWB / tracking / delivery
-> Order Hub and notifications
-> manual refund case or manual settlement case when required
```

Payment, order, shipment, refund, and settlement state are separate machines. They must not be conflated.

## H5C development browse

The following is **presentation and browse evidence** from the H5C slice. It does not override the managed Shop product contract above.

- `/{locale}/shop` is a localized server-rendered browse surface using the
  legacy `ShopPageClient` hierarchy: heading, 280px sticky category aside,
  filter/results area, accepted listing-card grid, and official pagination.
- Phone and tablet use separate official category and filter Sheets, including
  logical RTL placement and focus return.
- Category, subcategory, query, condition, price, sort, and page state are
  allowlisted and URL-backed. Filter/category changes reset pagination.
- Home development mode shows five listing cards using the exact reviewed
  `pivot/trust-discovery-platform:app/shop/components/ShopListingCard.tsx`
  stack anatomy: transparent outer article, locale-prefixed media/title link,
  official 7:6 `AspectRatio`, title/support, solid divider, price reference,
  and icon-only neutral Add to Cart Button.
- The owner approved that listing anatomy unchanged. The earlier eggshell
  marketplace-card direction is superseded: listing outer tiles stay
  transparent, marketplace cards/popovers are white in light mode, and detail
  canvases use the legacy soft cool gray.
- The separate Cart UI in H5C is a **development-only** in-memory shortlist of listing
  references. Its header icon/Popover maps the reviewed legacy `SiteHeader`;
  its list/empty presentation maps `CartClient`. It supports add, duplicate
  prevention, remove, and clear only. Production managed Shop cart is
  server-backed, persistent, and seller-group aware per the product contract.
- The typed fixture adapter is development-only. Production/test browsing is an
  intentional empty state and exposes no fixture records.
- H5C browse does not claim live checkout, payable total, shipping method,
  order, payment, reservation, refund, payout, provider call, or
  synchronization until the managed Shop implementation waves pass their gates.

See [Discovery cart preview](discovery-cart.md) and
[Home featured preview](../home/featured-preview.md).

## Development listing detail

The localized development routes are:

- `/en/shop/posts/[id]`;
- `/ar/shop/posts/[id]`.

They use the current featured-listing fixture IDs. A known ID renders only in
development; an unknown ID returns 404; production and ordinary test builds
return no fixture detail data or generated fixture params.

Presentation sources are
`pivot/trust-discovery-platform:components/detail/DetailShell.tsx` and
`app/shop/posts/[id]/ShopPostDetailClient.tsx`. They are presentation evidence,
not sources for auth, data, checkout, or other legacy runtime behavior.

```text
breadcrumbs
detail shell
├── main
│   ├── media/gallery card
│   ├── title/category/description card
│   ├── item details card
│   └── seller/profile summary card
└── sticky 340px sidebar
    ├── price-reference card
    ├── icon-only Add to Cart / View Cart and Back to Shop
    └── direct-arrangement guidance
```

The shell is vertical on phone/tablet. At `lg+` it uses
`grid-template-columns: minmax(0, 1fr) 340px`, a 32px gap, and a sidebar sticky
near the public header. The light detail canvas is `hsl(240 7% 96.4%)`; cards,
sections, and sidebar are pure white; dark mode uses
`hsl(222 17% 9%)` canvas and `hsl(223 15% 13%)` cards. Card padding follows
`p-5 sm:p-6` with the legacy border/shadow hierarchy.

Allowed H5C actions are the icon-only discovery-cart action, View Cart after add,
Back to Shop, and non-interactive guidance until managed checkout routes exist.
Buy Now, live checkout, order, reservation, payment, shipping, refund,
payout, escrow, backend offers, fake seller ratings, and fake verification are
excluded from the H5C slice.

The current listing card links to its locale-preserving internal detail route;
the cart control does not trigger card navigation. The cart press audit found
no explicit legacy cart-button transform in either reviewed ref, so the
owner-approved fallback is `scale(0.94)` over `100ms ease-out`, disabled under
reduced motion.

Automated code gates and the production build pass. EN/AR browser proof covers
root/category/subcategory URLs, fixture-supported filters, sort, pagination,
mobile category/filter Sheets with focus return, listing detail navigation,
the session-only cart action, theme parity, and no overflow, console error, or
hydration warning. Production/test fixture gates remain empty.

## Reuse posture

Legacy public cards/grids, listing wizard, dashboard/inbox, profiles, tables, dialogs, forms, and admin presentation remain `REUSE_PRESENTATION_REVIEW_BACKEND`. The Order Hub shell may be reused for managed Shop orders, but financial, shipment, refund, and settlement sections must follow backend truth and the managed contract — not participant-reported external-deal assumptions. Historical SmartShip and pre-pivot managed records may remain only as explicitly labeled, read-only evidence.

See the [page/action matrix](pages-actions-matrix.md), [managed cart/checkout/payment](cart-checkout-payment.md), Product Contract, [ADR-0003](../../06-engineering/architecture-decisions/ADR-0003-managed-physical-shop-product-contract.md), and owner decision register.
