---
title: "JNBK Web Visual Direction"
status: "H5B HOME CAROUSEL DIRECTION — READY FOR OWNER REVIEW"
owner: "UX / Brand / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-08-21"
---

# Web visual direction

## Purpose

This document records the owner-approved visual direction for JNBK v2 public web
surfaces, with Home as the first implementation target. It supersedes informal
palette exploration and reconciles presentation intent with the
product contract.

H4.1 applied this direction to the localized pattern hero; H5A applied the same
semantic surfaces to Featured preview cards, route shells, and the footer. H5B
supersedes `PatternHero` as the primary Home introduction with a legacy-derived
`HomeCarousel`, while retaining the pattern system as a reusable decorative
asset.

## Visual identity

JNBK public web presents as a **trust-first managed-commerce marketplace** for
Shop and Services. At the committed `286f020b` boundary, public discovery and
private Service authoring remain pre-checkout; approved managed checkout and
engagement surfaces must not be presented as already available. The aesthetic
is warm, confident, and readable — not glossy fintech and never a wallet or
escrow product.

### Dark mode (first-visit default)

| Role | Direction |
|---|---|
| Page surface | Near-black (`--surface-page`) |
| Raised surfaces | Charcoal / dark-navy cards, panels, and header chrome (`--surface-raised`) |
| Ordinary public-shell actions | Neutral foreground/background or muted semantic surfaces; Sign In uses the foreground/background inverse |
| Brand orange | Reserved for the owner artwork, focus treatment, and rare approved emphasis; not used for Home nav, Sign In, Cart, or Add to Cart |
| Text | White and warm-neutral hierarchy (`--text-primary`, `--text-secondary`, `--text-muted`) |
| Borders | Low-contrast warm neutrals; never pure gray without warmth |

### Light mode (user-selected or system preference after first visit)

| Role | Direction |
|---|---|
| Page surface | Pure white (`--surface-page` / `#FFFFFF`) |
| Header | White canvas + subtle border; matches page |
| General raised surfaces | Eggshell / warm beige remains available for non-marketplace surfaces |
| Marketplace surfaces | Pure-white cards/popovers over a soft cool-gray detail canvas; eggshell marketplace cards are superseded |
| Text | Dark warm-neutral hierarchy |
| Ordinary public-shell actions | Neutral foreground/background or muted semantic surfaces; Sign In uses the foreground/background inverse |
| Brand orange | Reserved for the owner artwork, focus treatment, and rare approved emphasis; not used for Home nav, Sign In, Cart, or Add to Cart |

Semantic token names and values are defined in
[web design tokens](web-design-tokens.md).

### Marketplace palette correction

The owner rejected the prior eggshell/beige marketplace-card direction while
approving the featured-listing anatomy. The old decision remains in the record
as history, but the active marketplace hierarchy is the legacy detail system:
white cards on a soft cool-gray light canvas and dark navy/charcoal cards on a
dark canvas.

Exact source:
`pivot/trust-discovery-platform:app/globals.css`,
`components/detail/DetailShell.tsx`, and its
`jnbk-dashboard-card` definitions, corroborated against `JNBKsa`.

| Role | Light | Dark |
|---|---|---|
| Detail/Cart canvas | `hsl(240 7% 96.4%)` | `hsl(222 17% 9%)` |
| Card/sidebar/popover | `hsl(0 0% 100%)` | `hsl(223 15% 13%)` |
| Card foreground | `hsl(240 10% 3.9%)` | `hsl(240 5% 96%)` |
| Inset/muted surface | `hsl(240 6% 90.8%)` | `hsl(240 3% 18%)` |
| Normal/strong border | `hsl(240 7% 81.5%)` / `hsl(240 7% 76%)` | `hsl(223 12% 28%)` |
| Contained action | `hsl(240 5.9% 10%)` on `hsl(0 0% 98%)` | `hsl(0 0% 100%)` on `hsl(240 5.9% 10%)` |

The strong/subtle light shadows are
`0 18px 45px hsl(240 10% 3.9% / 0.09)` and
`0 10px 28px hsl(240 10% 3.9% / 0.06)`. The strong dark shadow is
`0 1px 2px rgba(0, 0, 0, 0.42), 0 12px 30px rgba(0, 0, 0, 0.22)`.
These are scoped marketplace tokens; the correction does not globally delete
warm-neutral primitives.

## Theme behavior

| Rule | Decision |
|---|---|
| First visit default | `dark` (`THEME_DEFAULT` in `lib/theme/constants.ts`) |
| Subsequent visits | Respect public dark/light selection; historical `system` safely resolves to dark |
| Retained ImagePattern artwork | CSS selects white/orange on dark and black/orange on light |
| Theme flash | Blocking script in `components/theme-blocking-script.tsx` + `next-themes` with `disableTransitionOnChange` |
| Reduced motion | Honor `prefers-reduced-motion`; no decorative animation or automatic carousel movement |
| Theme controls UI | H3 binary Button (Sun/Moon one-click); Dark/Light only |

## Glass and opacity policy

| Surface class | Policy |
|---|---|
| Listing results on Home | Transparent outer article; the legacy-mapped media well is opaque/muted; no frosted glass or full eggshell fill |
| Service results on Home | Pure-white light / dark-card rounded article matching the legacy `ProfileServiceCard`; no frosted glass or eggshell primary fill |
| Retained ImagePattern | Decorative raster; `aria-hidden`; `pointer-events: none` |
| Shell chrome (header, mobile sheet backdrop) | **Restrained glass** permitted — subtle blur/translucency only where it does not reduce text contrast |
| Overlays (dialogs, sheets, popovers) | Restrained glass or solid semantic overlay per component proof; the marketplace cart popover is solid white in light mode |
| Hero marketing copy | Solid readable surfaces; no glass behind primary text |

Glass must never be used to imply premium checkout, payment, or escrow semantics.
The primary `HomeCarousel` uses an opaque semantic card surface with readable
theme-aware text. It has sharp outer edges and no enclosing rounded hero card.

## Typography (H2A implemented)

| Locale | Body / UI | Headings | Notes |
|---|---|---|---|
| English (`en`) | Geist (`--font-geist-sans`) | Geist | LTR shell; weights 400/500/600; latin subset |
| Arabic (`ar`) | Noto Sans Arabic (`--font-noto-sans-arabic`) | Noto Sans Arabic | RTL shell via `LocaleProvider`; weights 400/500/600; arabic subset |
| Technical / identifiers | Geist Mono (`--font-geist-mono`) | — | weights 400/500; latin subset |

Fonts load through `next/font/google` in `lib/fonts.ts` with explicit fallback
stacks and `display: swap`. No runtime remote font CSS request. Locale-prefixed
routes (`/en`, `/ar`) are implemented in H2B via `proxy.ts` and `app/[locale]/*`.
Localized neutral metadata uses Product Contract-aligned wording: “Saudi trust
and discovery platform for products and services” (not “discovery marketplace”).

## Brand assets (selected inputs — do not modify in H0)

| Use | Production path | Notes |
|---|---|---|
| Header wordmark (dark surfaces) | `public/jnbk-brand/jnbk-wordmark-on-dark.png` | H3 polish crop 425×387 from owner `public/Brand/jnbk-wordmark-source-white.png` (606×387; bounds left 101, top 17) |
| Header wordmark (light surfaces) | `public/jnbk-brand/jnbk-wordmark-on-light.png` | H3 polish crop 425×387 from owner `public/Brand/jnbk-wordmark-source.png` (606×387; bounds left 101, top 31) |
| Reusable ImagePattern tile on dark | `public/jnbk-brand/jnbk-pattern-mark-on-dark.png` | Exact-byte copy from owner white/orange mark, 183×231 RGBA |
| Reusable ImagePattern tile on light | `public/jnbk-brand/jnbk-pattern-mark-on-light.png` | Exact-byte copy from owner black/orange mark, 170×220 RGBA |

A bounded H4.1 admission preserves both owner files byte-for-byte under reviewed,
lowercase production paths. Owner `public/Brand/*` sources remain unchanged.

## Primary Home carousel direction

The owner rejected both the oversized three-card desktop density and
`PatternHero` as the primary Home banner. H5B uses `HomeCarousel` first, then
Featured listings and Featured services.

The exact primary legacy presentation evidence is
`pivot/trust-discovery-platform` at
`a7436c65acbc75ee8783777d14f6421d71a85b4a`,
`app/(home)/page.tsx` and
`app/components/HomeBannerCarousel.tsx`. The classification is
`REUSE_PRESENTATION_REBUILD_DATA`; the complete path/blob and candidate-asset
hash record is in the current H4/H5/H5B run note.

Current composition rules:

- use the installed current official shadcn `Carousel`, `CarouselContent`,
  `CarouselItem`, `CarouselPrevious`, and `CarouselNext`;
- do not copy the legacy primitive, import Embla directly, or hand-roll
  mechanics;
- manual interaction only; no autoplay;
- pass explicit locale `dir` and the matching Embla direction;
- expose localized visible 44px previous/next controls and keyboard operation;
- route slides only to implemented localized Shop, Services, and About pages;
- use a sharp `max-w-7xl` shell with top/bottom borders and no rounded enclosing
  card;
- retain theme-aware `ImagePattern` subtly on the first slide;
- do not copy uncertain legacy banner rasters. The two audited candidates are
  recorded as not reused.

## Product-truth and prohibited-claim boundaries

Home and all public shells must comply with the
product contract.

### Allowed claims

- Discovery, messaging, negotiation, and external deal/engagement workspaces.
- Participant-entered prices, scope, and delivery notes labeled as user-supplied.
- Safety, reporting, and moderation as platform tools — not transaction guarantees.

### Prohibited claims (UI copy, imagery, badges, and microcopy)

- Managed peer checkout/cart semantics, Buy Now, escrow, or JNBK-processed
  payment. A Cart-labeled in-memory reference shortlist is allowed only under
  the [discovery-cart boundary](../03-features/shop/discovery-cart.md).
- Verified payment, verified delivery, refund protection, or payout guarantees.
- Seller/provider ratings, verification badges, or trust seals **until** `OD-013`,
  `OD-014`, and trust-badge policy are approved.
- Recently viewed, recommendations, or JNBK promotions **until** data, moderation,
  privacy, retention, eligibility, and disclosure contracts are approved.
- Fake production listings, prices, ratings, or social proof.

Every monetary figure on Home must be API-sourced or omitted. Fixtures are
development-only per [Home content-state contract](../03-features/home/content-state-contract.md).

## Retained PatternHero/ImagePattern perspective geometry (locked)

`PatternHero` is rejected as the primary Home introduction, but the component,
`ImagePattern`, its assets, H4.1 perspective preset, and tests remain valid
reusable design-system work. The retained preset is a **static decorative
grid**. The first HomeCarousel slide uses a separate smaller, bounded
`ImagePattern` instance and does not redefine this preset.

| Property | Value |
|---|---|
| Cell size | **170 × 220 px** |
| Rows | **6** |
| Column gap | **0** |
| Row gap | **0** |
| Adjacent row shift (physical px) | **100** |
| Leading row origins | **−500, −400, −300, −200, −100, 0 px** |
| Perspective scale | Deterministic **0.72** top-left → **0.32** bottom-right |
| Perspective clamp | **0.28–0.76** |
| Diagonal blend | `rowProgress × 0.68 + visibleColumnProgress × 0.32` |
| Light row opacity | `max(0, 0.14 − rowProgress × 0.115)`; top `0.14`, bottom `0.025` |
| Dark row opacity | `max(0, 0.17 − rowProgress × 0.135)`; top `0.17`, bottom `0.035` |
| Offscreen copies | 15 effective columns; leading origin prevents exposed edges |
| Overflow | `hidden` on the hero art container |
| Accessibility | `aria-hidden="true"`; `pointer-events: none` |
| Artwork transforms | Scale only in hero perspective mode; no rotate, mirror, recolor, or redraw |
| Motion | **None** — no parallax, auto-scroll, or CSS animation |
| Responsive | Crop and foreground layout may change; **cell geometry is invariant** |
| Theme | White/orange on dark; black/orange on light; CSS visibility only |
| Physical direction | Pattern rows remain `direction: ltr` in both locale shells so RTL does not mirror the perspective |

## Motion

| Token | Duration | Use |
|---|---|---|
| `--motion-fast` | 120ms | Hover/focus micro-feedback |
| `--motion-standard` | 200ms | Sheet/dialog enter |
| `--motion-deliberate` | 320ms | Large layout transitions |

`prefers-reduced-motion: reduce` disables non-essential motion. `ImagePattern`
has no motion in any preference, and the current `HomeCarousel` is manual-only
with no autoplay in every preference. No explicit legacy cart-button press
transform was found in the audited `pivot/trust-discovery-platform` or `JNBKsa`
listing, Add-to-Cart, header, shared-Button, or CSS/motion sources. The
owner-approved fallback is control-only `scale(0.94)` over `100ms ease-out`,
release to one, and no scale transform under reduced motion. It never animates
the whole listing/header, rotates, loops, bounces, or flashes orange.

## Accessibility target

WCAG **2.2 Level AA** for Home and public shell: contrast, focus visibility,
keyboard operability, landmarks, heading order, and non-color status. See
[responsive design](../05-web/responsive-design.md) for the accessibility matrix.

## Related documents

- [Web design tokens](web-design-tokens.md)
- [shadcn component policy](shadcn-component-policy.md)
- [Home overview](../03-features/home/overview.md)
- [Web navigation](../05-web/web-navigation.md)
- [Responsive design](../05-web/responsive-design.md)

## Gate

H4.1/H5A/H5B remains unstaged and uncommitted. All required local validation
passes: clean install/tree, lint, typecheck, full tests (60 files, 461 tests),
DB contract (10 files, 63 tests), build, Markdown (0 issues), secret/env, and
diff checks. EN/AR light/dark browser proof passes manual click/keyboard
controls, localized live `n/3` status, inert inactive slides, reduced motion
with no delayed movement, exact density/rails, and 44px controls/actions. The
fresh console has no errors or warnings after eager LCP wordmark loading; all
36 requests are localhost with zero failures/provider calls. H5B is ready for
owner visual review, not owner-approved. Nothing is pushed or deployed.
Perspective constants remain centralized for reusable pattern tuning.
