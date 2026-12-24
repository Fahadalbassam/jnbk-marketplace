---
title: "Home Overview"
status: "H5C BROWSE + AUTH PRESENTATION — READY FOR OWNER REVIEW"
owner: "Product / UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-28"
---

# Home overview

## Purpose

Home is the locale-prefixed public entry surface for JNBK v2. It introduces Shop
and Services discovery and routes visitors into approved public journeys
without implying managed peer commerce.

Current application state: localized Home renders a manual-only official
`HomeCarousel`, an authenticated-only development recommendation section when
the current server principal resolves, and development-only Featured
listing/service previews.
The owner rejected `PatternHero` as the primary introduction and the prior
three-card desktop density. `PatternHero`, `ImagePattern`, the owner-derived
assets, geometry, and tests remain reusable; the first carousel slide uses
`ImagePattern` subtly. Production omits fixture and recommendation sections.
Shop/Services browsing is URL-backed through a development-only server adapter;
real discovery APIs remain deferred.

## Routes

| Route | Role |
|---|---|
| `/en` | English Home (LTR) |
| `/ar` | Arabic Home (RTL) |
| `/` | Redirect or locale negotiation to `/en` or `/ar` (implementation in H2) |
| `/{locale}/shop` | URL-backed development Shop browse |
| `/{locale}/services` | URL-backed development Services/Providers browse |
| `/{locale}/providers/<fixture-id>` | Development-only public provider showcase |
| `/{locale}/about` | About JNBK |
| `/{locale}/cart` | In-memory discovery-cart preview |

Technical routes remain **unprefixed**: `/auth/*`, `/api/*`.

Server must render `lang` and `dir` on `<html>` before hydration. See
[web navigation](../../05-web/web-navigation.md).

## Product boundary

Home complies with the product contract.
It is discovery and trust guidance — not checkout, payment, escrow, or delivery
proof.

## Component hierarchy (exact target)

```text
LocaleLayout
├── DiscoveryCartProvider              # in-memory browsing-session references
├── JNBKPublicHeader
│   ├── wordmark
│   ├── Home / Shop / Services / About
│   ├── icon-only Cart Button + compact Popover
│   ├── locale + theme controls
│   └── Sign in
├── main#main-content
│   ├── HomeCarousel                    # primary Home introduction
│   │   ├── Shop slide                  # /{locale}/shop
│   │   │   └── subtle theme-specific ImagePattern
│   │   ├── Services slide              # /{locale}/services
│   │   ├── About slide                 # /{locale}/about
│   │   └── localized 44px previous/next controls
│   └── FeaturedPreviewSections        # development only
│       ├── ListingCard[5]              # each locale; 7:6 media
│       └── ServiceCard[5]              # each locale; 6:5 media
└── JNBKPublicFooter
    ├── theme-aware wordmark
    ├── route-backed link groups
    └── copyright
```

JNBK compositions wrap official shadcn primitives per
[shadcn component policy](../../02-experience-brand/shadcn-component-policy.md).

H5C projects only a guest/authenticated bit into the public header. Guests see
Sign in. A mapped authenticated principal sees a neutral User-icon account
menu with a non-sensitive signed-in label and `/auth/logout`; no email,
internal identifier, or dead private-account destination is rendered. The
internal principal identifier is used only on the server to choose a
deterministic development recommendation selection.

## Deferred sections (must not ship with fake data)

| Section | Status |
|---|---|
| Recently viewed | **Deferred** |
| Real recommendation data/algorithm | **Deferred**; H5C uses deterministic development fixtures only for a mapped authenticated principal |
| Seller/provider ratings | **Deferred** |
| Verification/trust badges | **Deferred** until `OD-013`/`OD-014` |
| JNBK promotions / paid placement | **Deferred** until `OD-012` |

Omit the section entirely until contracts approve; do not use placeholder
production content.

## Search scopes

Initial public search scopes on Home:

- **Shop**
- **Services**

No **All** scope until a combined public search route and DTO contract are
owner-approved.

## Brand assets

| Asset | Path |
|---|---|
| Header wordmarks | `public/jnbk-brand/jnbk-wordmark-on-dark.png`, `public/jnbk-brand/jnbk-wordmark-on-light.png` |
| Reusable ImagePattern tile on dark | `public/jnbk-brand/jnbk-pattern-mark-on-dark.png` |
| Reusable ImagePattern tile on light | `public/jnbk-brand/jnbk-pattern-mark-on-light.png` |

Both pattern assets are exact-byte copies of tightly cropped owner RGBA sources;
owner files under `public/Brand/` remain unchanged.

## Implementation passes (rollback-safe)

| Pass | Scope | Rollback boundary |
|---|---|---|
| **H0** | Documentation (this package) | N/A — docs only |
| **H1** | Semantic tokens, theme (dark default), font contracts | Revert CSS/token commit |
| **H2** | Locale routes `/en`, `/ar`, `lang`/`dir` SSR, PublicHeader shell | Revert to placeholder |
| **H3** | Public header, locale/theme controls, navigation | Revert header commit |
| **H4** | PatternHero + localized Home hero copy (historical primary) | Revert hero commit |
| **H4.1** | Theme-aware perspective hero assets and surfaces | Restore H4 baseline |
| **H5A** | Footer, route shells, legacy-mapped dev featured cards, discovery cart | Remove H5A compositions |
| **H5B** | Primary HomeCarousel, five/four/three/phone-rail density, retained subtle pattern | Restore the reviewed H5A Home composition |
| **H5C** | Development browse, provider showcase, server-selected guest/auth presentation, and deterministic authenticated recommendations | Remove H5C adapters/surfaces |
| **H5D** | HomeScopeSearchBar and discovery grids with real public APIs | Feature flag per section |
| **H6** | A11y audit, performance budgets, visual regression, owner sign-off | Tag release |

Each pass requires `npm run lint`, `npm run build`, and scoped visual/a11y
evidence before the next pass.

## Related documents

- [Home requirements](requirements.md)
- [Home content-state contract](content-state-contract.md)
- [Featured preview](featured-preview.md)
- [Discovery cart preview](../shop/discovery-cart.md)
- [Web visual direction](../../02-experience-brand/web-visual-direction.md)
- [Web navigation](../../05-web/web-navigation.md)
- [Responsive design](../../05-web/responsive-design.md)

## Gate

H4.1 + H5A + H5B + H5C remain unstaged and uncommitted. Clean install (855
packages; 16 deferred advisories), dependency tree, lint, typecheck, bounded
full tests (65 files, 483 tests), DB contract (10 files, 63 tests), build,
Markdown (0 issues), secret/env checks, and `git diff --check` pass. EN/AR
light/dark browser proof covers Home, Shop, Services/Providers, detail/cart and
provider-profile routes at desktop, tablet, and phone sizes with no overflow,
console error, or hydration warning. Guest Home/header behavior is live-proven;
the available browser had no real authenticated session, so authenticated
presentation is covered by the server/viewer tests and was not fabricated. The
retained local server is ready for owner review; owner visual approval is not
recorded.
