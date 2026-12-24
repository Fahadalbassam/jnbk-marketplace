---
title: "Responsive Design"
status: "W1.1 PUBLIC + DASHBOARD RESPONSIVE CONTRACT — INDEPENDENT REVIEW REQUIRED"
owner: "UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-30"
---

# Responsive design

## Purpose

Breakpoint contract, responsive behavior for Home and public shell, RTL/LTR
rules, accessibility matrix, and motion constraints.

## Breakpoint table

| Token | Min width | Max width | Home layout notes |
|---|---|---|---|
| `xs` | 0 | 639px | Sharp HomeCarousel; Featured snap rails with next-card preview |
| `sm` | 640px | 767px | Wider page padding; Featured snap rails remain |
| `md` | 768px | 1023px | Nav → Sheet; Featured three-column grid |
| `lg` | 1024px | 1279px | Nav → NavigationMenu; Featured four-column grid |
| `xl` | 1280px | 1359px | `max-w-7xl` HomeCarousel; Featured four-column grid |
| `wide` | 1360px | — | `max-w-7xl` HomeCarousel; Featured five-column grid |

Tailwind defaults may map to these tokens in implementation. The H5B
`1360px` wide threshold is an explicit custom contract.

## Home responsive behavior

### Retained PatternHero/ImagePattern perspective preset

- Cell geometry is **invariant** (170×220 px, six rows, 100px adjacent shift).
- Rows use leading origins −500 through 0px and extra offscreen tiles so no
  shifted edge is exposed.
- Hero perspective is deterministic: `0.72` top-left to `0.32` bottom-right,
  clamped to `0.28–0.76`, with row/column weights `0.68/0.32`.
- Row opacity decreases from top to bottom: light `0.14→0.025`, dark
  `0.17→0.035`.
- `xs`–`sm`: crop artwork; reduce visible columns; overflow hidden.
- The document root uses `overflow-x: clip`; the intentional listing/service
  snap rows remain independently keyboard/touch-scrollable with
  `overflow-x: auto`.
- Dark uses white/orange artwork; light uses black/orange artwork through CSS
  visibility.
- No parallax; no animation at any breakpoint.
- `PatternHero` is not the primary Home introduction. Its component, assets,
  perspective geometry, and tests remain reusable. The first carousel slide
  uses a separate smaller, bounded `ImagePattern` instance.

### HomeCarousel

- All breakpoints use the installed official current Carousel hierarchy with no
  custom carousel mechanics, direct Embla import, or autoplay.
- The shell spans the available Home content width up to `max-w-7xl`, uses
  sharp edges and top/bottom borders, and has no enclosing rounded card.
- Shop, Services, and About are the only slide destinations.
- Previous/next controls remain visible, localized, keyboard-operable, and
  44×44 CSS px.
- `dir` and Embla direction are `ltr` for English and `rtl` for Arabic.
- Copy alignment and decorative placement use logical start/end.

### Discovery grids

| Available viewport width | Columns/behavior |
|---|---|
| `<768px` | Horizontal snap rail; one full card plus visible next-card preview |
| `768–1023px` | 3 |
| `1024–1359px` | 4 |
| `>=1360px` | 5 maximum |

Listing cards keep a transparent outer article and an opaque/muted media well
at every breakpoint. Service cards keep their pure-white light / dark-card
opaque rounded article. Listing actions remain icon-only neutral controls with
equal 44px affordance across breakpoints. Listing/service media remain 7:6/6:5.
Phone rails scroll internally and must not widen the document root.

### Header (H3 implemented)

- Sticky near-opaque shell with restrained blur and opaque reduced-transparency fallback.
- `lg+`: inline enabled nav, logo links to locale Home, locale/theme/sign-in actions.
- `md-`: hamburger opens Sheet from logical inline end; logo remains visible; same descriptor tree.
- Home introduction (H5B): manual-only `HomeCarousel`; slide minimum height is
  500px on desktop, 460px on small/tablet, and 420px on phone.
- Touch targets minimum 44×44px; safe-area padding in Sheet.
- Cart remains separate from NavigationMenu. Desktop uses the icon-only
  Button/Popover trigger; the mobile Sheet places the same trigger and positive
  count in its icon-control row.

### Footer and route shells (H5A)

- Footer starts with one clear separator and collapses from brand + three link
  groups to compact responsive columns.
- Shop, Services, About, and Cart shells share page padding and semantic
  surfaces.
- Cart reference cards stack without payable totals or checkout actions.

### Browse shells (H5C)

- At `lg+`, Shop and Services use
  `grid-template-columns: 280px minmax(0, 1fr)` with a 24px gap and a category
  aside sticky below the public header.
- Below `lg`, the fixed sidebar is absent. Category and filter controls open in
  separate official Sheets from the locale-correct physical side.
- Browse grids progress from one to two to three columns without widening the
  document. URL-backed Tabs, filters, sort, and pagination remain usable on
  phone and tablet.
- Provider profiles use one vertical flow below `lg` and a public-information
  aside at `lg+`.

### Marketplace detail shells

Shop and Service fixture detail routes share the legacy-inspired responsive
shell:

| Breakpoint | Detail layout |
|---|---|
| `xs`–`md` | One vertical flow: breadcrumbs, main cards, then sidebar cards; no sticky behavior |
| `lg+` | `grid-template-columns: minmax(0, 1fr) 340px`; 32px gap; sidebar sticky near the header |

Main/header/section/sidebar cards use `p-5 sm:p-6`. The light detail canvas is
soft cool gray with pure-white cards; dark mode uses the scoped dark
navy/charcoal canvas and cards. Shop main content orders media, overview,
details, and seller summary. Services orders media, overview,
description/scope, provider summary, and safe metadata. Sidebar meaning and
actions do not change when the layout stacks.

Featured listing and service cards link to their localized detail route. The
listing cart button remains an independent interaction at every breakpoint and
must not trigger card navigation. Fixture detail routes fail closed outside
development.

### Dashboard workspace (W1.1)

At `lg` and above, Dashboard uses the installed official Sidebar hierarchy in a
controlled wrapper. The rail is 56px collapsed and the fixed panel is 256px
expanded. The official layout gap remains 56px in both states, so hover,
focus-within, and pin expansion overlays the canvas without reflowing the main
content. Workspace chrome is 48px high. First mount is collapsed; pin state is
session-local to the persistent Dashboard layout and is not restored across a
reload. SSR emits a `w-0 shrink-0 lg:w-14` reservation while the client media
query hydrates. The hydrated desktop gap replaces that reservation without a
second main landmark, hydration warning, or visible content shift.

Below `lg`, the desktop Sidebar is not mounted. A controlled official Sheet is
280px wide, opens from the physical right in English and physical left in
Arabic, closes after route selection, and relies on Base UI for Escape, focus
trap/return, and modal background blocking. Navigation and utility targets are
at least 44px.

Guests receive a controlled official Dialog instead of Dashboard content or
private navigation. It opens immediately with localized Sign in and Back
actions, confines focus, and sends Escape, Back, or outside dismissal to the
localized public Home. A leaf that loses its request-cached session keeps stale
workspace content behind an opaque viewport cover and performs one
full-document replacement to the canonical Dashboard so the layout-owned guest
Dialog can take over.

When authentication or fresh login is disabled, Dashboard renders a neutral
localized unavailable surface with Home only. It does not show private chrome,
load private leaf data, or offer a dead Sign in action.

The authenticated canvas has one `main` landmark and one internal vertical
scroller. Marketplace canvas/card/border tokens, compact page headers, and flat
operational rows keep Dashboard visually aligned with current Shop/Services
detail surfaces without generic metric grids or decorative panels.

## Arabic / English and RTL / LTR

| Concern | English (`/en`) | Arabic (`/ar`) |
|---|---|---|
| `lang` | `en` | `ar` |
| `dir` | `ltr` | `rtl` |
| Layout | Logical properties | Mirrored inline start/end |
| Icons | Directional icons follow mirror inventory | Chevrons/back mirror where appropriate |
| HomeCarousel | Explicit `ltr` and Embla direction | Explicit `rtl` and Embla direction; slide order/arrows follow RTL |
| Retained ImagePattern | Physical row shift unchanged | Same physical artwork/shift; no image mirroring |
| Typography | Geist (`lib/fonts.ts`) | Noto Sans Arabic (`lib/fonts.ts`) |

Server renders `lang` and `dir` on the root `<html>` element before hydration via
the locale proxy request header. Client locale switching navigates to `/en` or
`/ar`; `LocaleProvider` document mutation is not mounted in the public shell.

## Glass and opacity by breakpoint

Restrained glass is limited to header/sheet chrome. Listing and service outer
articles stay transparent while their media wells stay opaque/muted. Service
outer articles have no shadow or hover translation. Neither result-card type
uses frosted glass.

## Motion rules

`prefers-reduced-motion: reduce` zeroes `--motion-*` tokens and disables
non-essential transitions globally (`app/globals.css`). `prefers-reduced-transparency`
uses opaque `--glass-fallback-surface`. `forced-colors: active` remaps to system
colors. `prefers-contrast: more` strengthens borders and focus rings.

| Interaction | Motion |
|---|---|
| Sheet open/close | `--motion-standard` unless reduced |
| Nav dropdown | `--motion-fast` unless reduced |
| HomeCarousel | Manual only; no autoplay |
| Retained ImagePattern | None |
| Card hover | Subtle elevation optional; no scale on `xs` (touch) |
| Service-card hover | No outer shadow, lift, or translation |
| Cart icon press | `scale(0.94)` over `100ms ease-out`; release to one; disabled under reduced motion |

The cart press value is the owner-approved bounded fallback after neither
audited legacy ref yielded an explicit cart-button press transform. It applies
to the control only, never to the full listing or header.

## Accessibility matrix (WCAG 2.2 AA target)

| Criterion | Requirement | Home verification |
|---|---|---|
| 1.4.3 Contrast (AA) | Text and UI components | Token audit dark + light |
| 1.4.11 Non-text contrast | Icons, focus rings | Focus ring token |
| 2.1.1 Keyboard | All nav and search operable | Tab order test EN/AR |
| 2.4.3 Focus order | Logical in RTL | RTL focus test |
| 2.4.7 Focus visible | `--focus-ring` always | Screenshot |
| 2.5.8 Target size | ≥ 44×44 CSS px (AA) | `--touch-target-min: 2.75rem` token; component adoption in H3+ |
| 3.2.6 Consistent help | Trust links stable | Manual |
| 4.1.2 Name, role, value | Nav, search, menus | axe / Playwright |

Retained `ImagePattern` is decorative only (`aria-hidden`). Carousel
previous/next controls have localized accessible names and 44px targets.

## Performance interaction

- Avoid layout shift when fonts load — reserve hero and card heights.
- Images use explicit `width`/`height` or aspect-ratio.
- Lazy-load below-fold discovery images; not LCP hero copy.

## Browser and visual test matrix

See [Home requirements](../03-features/home/requirements.md#browser-and-visual-test-matrix).

## Related documents

- [Web visual direction](../02-experience-brand/web-visual-direction.md)
- [Web design tokens](../02-experience-brand/web-design-tokens.md)
- [Web navigation](web-navigation.md)

## Gate

All required local gates pass. EN/AR light/dark Home proof preserves the
five/four/three/phone-rail matrix and manual carousel behavior. H5C browse proof
adds 1440px desktop sticky 280px sidebars, 768×1024 tablet controls, and
390×844 phone category/filter Sheets on the correct logical side with focus
return. Services/Providers Tabs, pagination, cards, Arabic content, and public
detail/profile routes remain inside document width with no clipped focus ring,
console error, or hydration warning. H5C is ready for owner review, not
owner-approved; H6 remains a later release gate. Nothing is staged, committed,
pushed, or deployed.
