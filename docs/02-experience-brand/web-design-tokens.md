---
title: "JNBK Web Design Tokens"
status: "H4.1 + H5A DETAIL TOKENS — VALIDATION PENDING"
owner: "UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-27"
---

# Web design tokens

## Purpose

Semantic token registry for JNBK v2 web. Preset output from G4.1
(`app/globals.css`, preset `bkXUzkZ6W`) is an **input** mapped into these names;
preset values are not automatically canonical.

Implementation of token CSS variables is **H2A complete** (owner review). This
document remains the canonical semantic registry.

## Token layers

```text
brand primitives (orange, warm neutrals, near-black, eggshell)
  → semantic tokens (this document)
    → shadcn theme aliases (--background, --primary, …)
      → Tailwind utilities
        → JNBK components
```

## Surfaces

| Token | Dark | Light | Use |
|---|---|---|---|
| `--surface-page` | Near-black oklch(~0.12) | Pure white `#FFFFFF` / `oklch(1 0 0)` | `body`, full-bleed backgrounds |
| `--surface-raised` | Charcoal/dark-navy oklch(~0.20) | Eggshell/warm beige oklch(~0.96 0.025 85) | Cards, dropdowns, sheets, header-adjacent raised controls |
| `--surface-inset` | Darker inset oklch(~0.16) | Slightly recessed warm neutral | Search fields, wells |
| `--surface-interactive` | Hover/focus lift on raised | Hover/focus lift on raised | Nav items, list rows |
| `--surface-overlay` | Solid or restrained-glass overlay | Solid or restrained-glass overlay | Sheets, dialogs |
| `--surface-selected` | Orange-tinted or border-selected | Orange-tinted or border-selected | Active nav, tabs |
| `--surface-disabled` | Muted, non-interactive | Muted, non-interactive | Disabled controls |

Home listing results use a transparent outer article with an opaque/muted media
well. Home service results use an opaque raised article. See
[web visual direction](web-visual-direction.md).

### Scoped marketplace-surface supersession

The earlier H3/H5A use of eggshell/warm beige for general raised surfaces is
preserved as historical/global design-system context. The owner has superseded
eggshell as the **primary marketplace card color**. Marketplace detail,
featured-service, cart-item, and cart-popover surfaces use a scoped legacy
cool-gray/white hierarchy instead; unrelated future surfaces may still consume
the warm-neutral family.

Authoritative legacy sources:

- `pivot/trust-discovery-platform:app/globals.css`;
- `pivot/trust-discovery-platform:components/detail/DetailShell.tsx`;
- the `jnbk-dashboard-card` and `jnbk-dashboard-card-subtle` definitions;
- corresponding `JNBKsa` files as corroborating evidence.

| Scoped token | Light | Dark | Use |
|---|---|---|---|
| `--marketplace-page-canvas` | `hsl(240 7% 96.4%)` | `hsl(222 17% 9%)` | Shop/Service detail and Cart canvases |
| `--marketplace-card` | `hsl(0 0% 100%)` | `hsl(223 15% 13%)` | Cards, sidebar cards, cart rows, cart popover |
| `--marketplace-card-foreground` | `hsl(240 10% 3.9%)` | `hsl(240 5% 96%)` | Text on marketplace cards |
| `--marketplace-secondary` | `hsl(240 6% 92.8%)` | `hsl(240 4% 20%)` | Secondary/hover surface |
| `--marketplace-inset` | `hsl(240 6% 90.8%)` | `hsl(240 3% 18%)` | Media and metadata wells |
| `--marketplace-muted-foreground` | `hsl(240 4% 36%)` | `hsl(240 4.8% 65%)` | Muted marketplace text |
| `--marketplace-border` | `hsl(240 7% 81.5%)` | `hsl(223 12% 28%)` | Normal border |
| `--marketplace-border-strong` | `hsl(240 7% 76%)` | `hsl(223 12% 28%)` | Strong card/sidebar border |
| `--marketplace-primary-action` | `hsl(240 5.9% 10%)` | `hsl(0 0% 100%)` | Contained marketplace action |
| `--marketplace-primary-action-foreground` | `hsl(0 0% 98%)` | `hsl(240 5.9% 10%)` | Contained-action text/icon |

Marketplace semantic classes map those tokens as follows:

- `marketplace-page-canvas`;
- `marketplace-card` and `marketplace-card-subtle`;
- `marketplace-sidebar-card`;
- `marketplace-popover`;
- `marketplace-inset`;
- `marketplace-primary-action` and `marketplace-secondary-action`.

H4.1/H5A detail-continuation adoption:

- PatternHero canvas uses `--background` and stays transparent to the page;
- Home may retain its pure-white light page root and approved PatternHero;
- featured listing outer articles stay transparent, while media wells use
  white/cool-neutral marketplace semantics;
- featured service articles, cart rows, and the cart popover are pure white in
  light mode and use the scoped dark card in dark mode;
- Shop/Service detail and Cart canvases use the scoped marketplace canvas;
- detail headers, sections, and sticky sidebars use the scoped card tokens;
- the decorative RGBA tiles contain no surface color;
- the public footer reuses the page theme and has no independent theme system.

## Text

| Token | Dark | Light |
|---|---|---|
| `--text-primary` | White / warm near-white | Dark warm-neutral |
| `--text-secondary` | Warm neutral ~70% | Warm neutral ~80% of primary |
| `--text-muted` | Warm neutral ~55% | Warm neutral ~60% |
| `--text-inverse` | Dark on orange actions | Light on orange actions |
| `--text-link` | Accessible orange underline | Darker accessible orange |
| `--text-destructive` | Destructive red with icon+text | Destructive red with icon+text |

Public header navigation uses `--foreground` with `--muted` active/hover
surfaces. Sign In uses the `--foreground` / `--background` inverse. Cart and Add
to Cart use neutral foreground/muted semantics. Orange is not used for these
ordinary public controls; it remains available for owner artwork, focus
treatment, and separately approved emphasis.

## Actions and borders

| Token | Role |
|---|---|
| `--action-primary` | Primary CTA — warm orange (dark); darker orange (light) |
| `--action-primary-hover` | Hover state |
| `--action-primary-foreground` | Text/icon on primary |
| `--action-secondary` | Quiet/secondary actions |
| `--border-subtle` | Card and divider default |
| `--border-strong` | Emphasis, table headers |
| `--border-selected` | Active/selected controls |
| `--border-invalid` | Form errors |
| `--focus-ring` | 2px visible focus; offset 2px; meets contrast |

`--action-primary` remains a system token, but ordinary marketplace actions do
not consume its orange treatment. In light mode, contained marketplace actions
are near-black with near-white foreground; in dark mode they are white with
near-black foreground. Secondary and icon actions remain white/dark-card or
transparent with neutral borders. Cart, View cart, Add to Cart, detail
sidebars, and cart-page actions never use orange fill or text.

## Status and trust (semantic only — no hue-only meaning)

| Token | Meaning |
|---|---|
| `--status-neutral` | Informational |
| `--status-info` | Guidance |
| `--status-success` | Non-financial success (e.g., saved) |
| `--status-warning` | Caution, not verified |
| `--status-destructive` | Error, blocked |
| `--status-pending` | In progress |
| `--trust-verified` | Reserved — **not used on Home until policy approved** |
| `--trust-unverified` | Default for participant-supplied claims |
| `--trust-participant-reported` | Participant-reported labels |
| `--trust-jnbk-controlled` | JNBK-owned facts only |

## Spacing (logical properties)

| Token | Value | Use |
|---|---|---|
| `--space-compact` | 4px | Dense chips, icon gaps |
| `--space-control` | 8px | Control internal padding |
| `--space-card` | 16px | Card padding |
| `--space-section` | 24–32px | Section vertical rhythm |
| `--space-page` | 16px mobile / 24px desktop | Page horizontal inset |

Use `padding-inline`, `margin-block`, and `gap` — not raw `left`/`right`.

## Radii

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 6px | Chips, small buttons |
| `--radius-md` | 10px | Inputs |
| `--radius-lg` | 14px (`--radius` preset ≈ 0.875rem) | Cards |
| `--radius-xl` | 20px | Hero panels, large cards |
| `--radius-full` | 9999px | Avatars, pills |

## Elevation

| Token | Use |
|---|---|
| `--elevation-none` | Flat cards on Home |
| `--elevation-raised` | Subtle shadow on hover optional |
| `--elevation-overlay` | Sheets, dialogs |
| `--elevation-sticky` | Sticky header |

Scoped marketplace elevation preserves the legacy values:

| Token | Light | Dark |
|---|---|---|
| `--marketplace-shadow-strong` | `0 18px 45px hsl(240 10% 3.9% / 0.09)` | `0 1px 2px rgba(0, 0, 0, 0.42), 0 12px 30px rgba(0, 0, 0, 0.22)` |
| `--marketplace-shadow-subtle` | `0 10px 28px hsl(240 10% 3.9% / 0.06)` | `0 1px 2px rgba(0, 0, 0, 0.35), 0 10px 24px rgba(0, 0, 0, 0.18)` |

These are bounded legacy card shadows, not a license for heavy arbitrary
drop-shadows on marketplace tiles.

## Glass (shell chrome and overlays only)

| Token | Typical value | Constraint |
|---|---|---|
| `--glass-blur` | 8–12px | Header/sheet backdrop only |
| `--glass-opacity` | 0.72–0.88 | Must preserve AA text on any readable text atop glass |
| `--glass-border` | 1px subtle border | Separates chrome from content |

## Typography scale

| Token | Size / line-height | Use |
|---|---|---|
| `--font-size-display` | clamp(2rem, 5vw, 3rem) / 1.1 | Home hero headline |
| `--font-size-h1` | 2rem / 1.2 | Page titles |
| `--font-size-h2` | 1.5rem / 1.25 | Section titles |
| `--font-size-h3` | 1.25rem / 1.3 | Subsections |
| `--font-size-body` | 1rem / 1.5 | Body |
| `--font-size-small` | 0.875rem / 1.4 | Meta, captions |
| `--font-size-label` | 0.75rem / 1.3 | Badges, overlines |

Locale fonts: see [web visual direction](web-visual-direction.md).

## Motion

| Token | Value | Reduced motion |
|---|---|---|
| `--motion-fast` | 120ms ease-out | 0ms |
| `--motion-standard` | 200ms ease-out | 0ms |
| `--motion-deliberate` | 320ms ease-in-out | 0ms |

Neither `pivot/trust-discovery-platform` nor `JNBKsa` contains an explicit
cart-button press transform in the audited listing, add-to-cart, header,
shared-Button, or CSS/motion sources. Cart icon controls therefore use the
owner-approved bounded fallback: `transform 100ms ease-out`,
`motion-safe:active:scale-[0.94]`, release to `scale(1)`, and no scale transform
under reduced motion. This applies to the control, never the whole tile/header.

## shadcn alias mapping (H2A implemented)

| Semantic | shadcn variable | Implemented in `app/globals.css` |
|---|---|---|
| `--surface-page` | `--background` | yes |
| `--text-primary` | `--foreground` | yes |
| `--surface-raised` | `--card` | yes |
| `--action-primary` | `--primary` | yes |
| `--border-subtle` | `--border` | yes |
| `--focus-ring` | `--ring` | yes |

Full semantic families (surfaces, text, actions, status, trust, spacing, motion,
elevation, glass fallbacks, typography scale, touch target) are defined in
`app/globals.css` and mapped into shadcn aliases without a parallel conflicting
system. The marketplace family is deliberately scoped and does not remap the
global warm-neutral aliases for unrelated surfaces.

## Gate

H2A remains the global token source of truth. The scoped marketplace family is
the owner-approved exception for legacy-inspired discovery/detail surfaces.
Automated code gates and the production build pass; browser validation of the
current continuation remains pending. No staging, commit, push, or deployment
is authorized before owner review.
