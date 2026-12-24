---
title: "Home Featured Preview"
status: "H5C SERVICE ROW + AUTH RECOMMENDATIONS — READY FOR OWNER REVIEW"
owner: "Product / UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-28"
---

# Home featured preview

## Purpose

H5A introduced development-only Featured listings and Featured services so the
owner could review card quality before a public discovery API exists. H5B
corrected the rejected oversized three-card desktop density. H5C keeps that
density while removing the rejected service-card shell, shadow, hover lift, and
top clipping, and adds a separate authenticated-only development
recommendation section.
The adapter is a visual and interaction fixture, not production inventory or
social proof. Environment words such as “preview”, “demo”, “fixture”, and
“placeholder” are internal documentation terms and are never rendered as
public-facing labels.

## Environment boundary

`getDevelopmentFeaturedPreview()` and
`getDevelopmentCartInitialItems()` are the card/cart fixture adapters.
`getDevelopmentListingDetail()`, `getDevelopmentServiceDetail()`, and
`getDevelopmentDetailStaticParams()` are the bounded detail-route adapters.
`createPublicBrowseAdapter()` supplies development-only Shop, Services, and
provider browse/profile records. The recommendation provider selects only from
those public development records and returns no production/test selection.

| Environment | Behavior |
|---|---|
| `development` | Return deterministic localized preview fixtures |
| `production` | Return `empty`; render no featured/detail fixtures and seed no cart item |
| `test` | Return `empty` unless the test explicitly requests `development`; fixture details otherwise fail closed |

Fixtures use CSS-only muted media wells. They make no external image request
and do not represent uploaded seller/provider media.

## State contract

```typescript
type FeaturedPreviewState =
  | { status: "loading" }
  | { status: "ready"; listings: ListingCardData[]; services: ServiceCardData[] }
  | { status: "empty" }
  | { status: "error" }
```

| State | UI |
|---|---|
| `loading` | Localized Skeleton group with stable card geometry |
| `ready` | Listings first, then services; section headings only, with no environment badge or label |
| `empty` | Omit the section |
| `error` | Bounded section-level Alert |

A `ready` state with both collections empty is treated as `empty`.

## Card presentation

The cards reimplement exact reviewed legacy presentation anatomy while using
current official shadcn/Base UI primitives where the legacy behavior maps to an
installed primitive:

| Card | Exact legacy source | Current composition |
|---|---|---|
| Listing | `pivot/trust-discovery-platform:app/shop/components/ShopListingCard.tsx` stack variant | Transparent outer `article`; locale-prefixed `Link` around media/title/support; official `AspectRatio` at 7:6; title/support below media; solid top divider; price plus an icon-only neutral official `Button` |
| Service | `pivot/trust-discovery-platform:app/components/profile/ProfileServiceCard.tsx` anatomy only | Transparent outer `article` with no rounded shell, background, shadow, or hover translation; official `AspectRatio` at 6:5; category, title, provider, separator, price reference, and sibling official Button link to the public provider profile |

The owner rejected the prior three-column desktop presentation. The final
density contract is:

| Available viewport width | Featured behavior |
|---|---|
| `>=1360px` | Five equal-width cards per row; maximum five |
| `1024–1359px` | Four equal-width cards per row |
| `768–1023px` | Three equal-width cards per row |
| `<768px` | Horizontal snap rail with one full card and a visible portion of the next |

The rail scrolls internally without document-level overflow. Listing media
remains 7:6 and service media remains 6:5. A listing’s Add to Cart control is
icon-only, at least 44px, has localized accessible text, becomes a disabled
check state after an idempotent add, and never uses orange. Its owner-approved
press feedback is `scale(0.94)` over `100ms ease-out`, released to one and
disabled under reduced motion; no exact cart press transform was found in
either audited legacy ref. Service cards have no cart or order action, no outer
shadow, no upward translation, and no nested profile/service links. Neither
card includes a category pill, ratings, verification, discounts, guarantees,
shipping promises, or fake deals.

The owner-approved listing anatomy remains unchanged. The superseded eggshell
decision applies only to marketplace surface color: listing outer tiles stay
transparent, listing media uses a white/cool-neutral marketplace well, and
service media retains only its subtle marketplace well/ring. The service outer
article stays transparent in both themes.

## Card-to-detail navigation

The fixture cards link to their current localized detail route:

- listing: `/{locale}/shop/posts/<fixture-id>`;
- service: `/{locale}/services/posts/<fixture-id>`.
- service provider: `/{locale}/providers/<provider-fixture-id>`.

The card link preserves locale and is keyboard reachable. The listing cart
button remains a separate valid control and must not activate card navigation;
official Base UI/shadcn composition uses `render` where a `Button` is composed
with a Next.js `Link`.

The service detail region and its **Look at profile** Button are semantic
siblings. Activating the profile action cannot activate the service detail
link.

Known fixture IDs render their localized detail only in development. Unknown
IDs return 404. Production and ordinary test builds return no fixture detail
static params/data, so preview records cannot appear as real inventory or
services.

## Fixture truth

- English and genuine Arabic fixture copy are separate, deterministic records.
- Each locale contains five listing and five service fixtures so the
  wide-desktop row is provable.
- Every fixture ID has matching localized detail extras.
- Human-style fixture identities are replaced with fictional business/shop
  labels; no label is presented as a real seller or provider.
- Amounts use the localized price-reference copy without adding a public
  environment label.
- No public badge or copy says preview, demo, fixture, or placeholder.
- Add to Cart only adds a listing reference to the in-memory discovery cart.
- Production with no real data omits the sections instead of rendering fixtures
  or a fabricated empty inventory state.
- The same production gate omits fixture detail data and routes from generated
  fixture params.

## Replacement boundary

Real Home discovery requires approved public Shop and Services DTO/API
contracts, cache policy, moderation projection, and error handling. The
development adapter must then be removed from the runtime composition rather
than promoted into a production data source.

## Validation gate

Clean install/dependency tree, lint, typecheck, the bounded full suite (65
files, 483 tests), DB contract (10 files, 63 tests), build, Markdown,
secret/env, and diff checks pass. The exact unbounded test command reached
481/483 before two unchanged database import tests exceeded their five-second
timeouts under host-wide worker contention; both pass in under half a second in
the complete two-worker run. Browser proof covers EN/AR light/dark Home,
desktop/phone/tablet browse, detail/cart/profile navigation, official mobile
Sheets, URL-backed Tabs/filters/sort/pagination, and the transparent service
tile contract with zero console or hydration warnings. A real authenticated
browser session was not available; authenticated Home/header behavior is
covered by server-owned focused tests and was not simulated. H5C is ready for
owner review but is not owner-approved. Nothing is staged, committed, pushed,
or deployed.

## Related documents

- [Home overview](overview.md)
- [Home content-state contract](content-state-contract.md)
- [Discovery cart preview](../shop/discovery-cart.md)
- [Shop overview](../shop/overview.md)
- [Services overview](../services/overview.md)
