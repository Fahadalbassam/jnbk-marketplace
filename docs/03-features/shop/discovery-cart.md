---
title: "Discovery Cart Preview"
status: "W1.1 ROUTE-GROUP CONTINUITY VERIFIED LOCALLY"
owner: "Product / Shop / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-30"
---

# Discovery cart preview

## Purpose

The public label is **Cart** / **السلة**, but the active H5A model is a
non-transactional discovery basket: a bounded shortlist of listing references
that a visitor may revisit during the current browsing session.

It is not an order, checkout, reservation, payable total, delivery workflow, or
JNBK-managed commerce state.

## Current route and state

| Concern | H5A behavior |
|---|---|
| Routes | `/{locale}/cart` for `en` and `ar` |
| Item type | Listing reference: ID, title, price reference, location, category |
| State owner | `DiscoveryCartProvider` in the common localized layout above public/workspace route groups |
| Initial development state | One localized preview listing reference |
| Initial production state | Empty |
| Duplicate behavior | Ignore a second add for the same listing ID |
| Actions | Add, remove, and clear only |
| Lifetime | In-memory current browsing session |
| Network | None |
| Persistence | None: no database, API, cookie, `localStorage`, or `sessionStorage` |
| Synchronization | None; no web/mobile or cross-device claim |
| Light surfaces | Soft cool-gray Cart canvas; pure-white item cards and popover |
| Dark surfaces | Dark navy/charcoal scoped canvas, cards, and popover |

The implementation is intentionally replaceable:

- `features/discovery-cart/types.ts`
- `features/discovery-cart/cart-store.ts`
- `features/discovery-cart/cart-provider.tsx`
- `features/discovery-cart/cart-button.tsx`
- `features/discovery-cart/cart-page.tsx`

W1.1 moves public pages under the invisible `(public)` route group and adds the
Dashboard under `(workspace)` without changing visible URLs. The cart provider
remains in `app/[locale]/layout.tsx`, above both groups, so the current
in-memory cart survives public → Dashboard → public client navigation while
the locale layout remains mounted.

## Required guidance

English:

> Items in this cart are saved for reference. Purchases and delivery are
> arranged directly with sellers.

Arabic:

> العناصر في هذه السلة محفوظة للرجوع إليها، ويتم الاتفاق على الشراء والتوصيل
> مباشرةً مع البائعين.

No public cart copy exposes environment terms such as preview, demo, fixture,
or placeholder. The user-facing guidance states the direct-arrangement and
non-persistent boundary in neutral product language.

## Corrected presentation mapping

| Surface | Exact legacy source | Reused presentation | Deliberately excluded |
|---|---|---|---|
| Header cart | `pivot/trust-discovery-platform:app/components/SiteHeader.tsx` | Icon-only neutral 44px trigger, count only when positive, compact popover, up to three 48px item rows, and a neutral **View cart** link | Checkout call-to-action, subtotal/total, shipping, payment, hover-only behavior, and server cart state |
| Listing add | `pivot/trust-discovery-platform:components/AddToCartButton.tsx` and `app/shop/components/ShopListingCard.tsx` | Icon-only neutral add/check state with localized accessible name and idempotent duplicate guard | Auth gating, server mutation, wishlist, offer, availability, payment, shipping, and order behavior |
| Cart page | `pivot/trust-discovery-platform:app/cart/CartClient.tsx` | Page spacing, direct-arrangement notice, dashed empty state, approximately 132px item-media layout, remove, Browse Shop, and Clear | API fetch/merge, quantity totals, tax/fees, delivery, checkout, payment, and order creation |

The header trigger uses the installed official `Button` and Base UI `Popover`
hierarchy with the `render` prop. The mobile Sheet places the same cart control
inside its icon-control row.

The earlier eggshell marketplace-card/popover decision is retained as
superseded history. The active scoped palette is sourced from
`pivot/trust-discovery-platform:app/globals.css`: light Cart canvas
`hsl(240 7% 96.4%)`, light item/popover `hsl(0 0% 100%)`, normal border
`hsl(240 7% 81.5%)`, strong border `hsl(240 7% 76%)`, and near-black
contained action `hsl(240 5.9% 10%)` with
`hsl(0 0% 98%)` foreground. Dark canvas/card values are
`hsl(222 17% 9%)` / `hsl(223 15% 13%)`.

## Cart press source and fallback

Read-only searches of both `pivot/trust-discovery-platform` and `JNBKsa`
covered `ShopListingCard`, `AddToCartButton`, `SiteHeader`, the shared Button,
global styles, motion utilities, and keyframes. No explicit cart-button
active-scale/press transform was found. Listing-tile hover lift and image hover
zoom are not cart-button press behavior.

The owner-approved fallback is:

```text
transition: transform 100ms ease-out
pointer/active: motion-safe scale(0.94)
release: scale(1)
reduced motion: no scale transform
```

It applies to listing/detail Add to Cart, the header cart trigger, and
appropriate cart remove/quantity icon controls. It does not animate the whole
tile/header, rotate, loop, bounce, or use an orange flash.

## Product boundary

The discovery cart must not expose or imply:

- Checkout or Pay now;
- a payable JNBK total, taxes, or fees;
- quantity-to-payment behavior;
- shipping methods or JNBK delivery;
- an order, reservation, escrow, refund, payout, or buyer-protection state;
- a payment/provider call;
- permanent or synchronized marketplace truth.

Participant-entered amounts remain **price references**. Purchase and delivery
arrangements happen directly with sellers.

## Future secure contract

A later owner-approved `/api/v1` basket contract is required before persistence
or web/mobile synchronization can be claimed. That contract must define:

- authenticated ownership and authorization;
- versioned DTOs and bounded validation;
- duplicate and concurrency semantics;
- retention, deletion, and privacy behavior;
- web/mobile parity and conflict handling;
- rate limits, audit/observability, and fail-closed errors.

Until that contract exists, production defaults to an empty in-memory basket
and must not silently add storage or a provider.

## Verification gate

Current continuation tests must cover add, duplicate prevention, count, remove,
clear, empty state, both localized disclaimers, production-empty behavior,
internal links, icon-only trigger/add controls, `0.94` press and reduced-motion
fallback, pure-white light popover/item surfaces, scoped Cart canvas, popover
composition, and source guards against network, browser persistence, public
environment labels, orange ordinary actions, and managed-commerce terms.

Automated code gates and the production build pass. Browser results remain
pending, and prior Home-shell evidence is not claimed as validation of the new
palette or press behavior. Nothing is to be staged, committed, pushed, or
deployed before owner review.

## Related documents

- [Shop overview](overview.md)
- [Historical cart, checkout, and peer payment](cart-checkout-payment.md)
- [Home featured preview](../home/featured-preview.md)
- Product contract
