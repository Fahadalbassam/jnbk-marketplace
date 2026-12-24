---
title: "Home Requirements"
status: "H5C BROWSE + AUTH PRESENTATION — READY FOR OWNER REVIEW"
owner: "Product / UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-28"
---

# Home requirements

## Functional requirements

### FR-1 Locale and direction

- Public Home is served at `/en` and `/ar`.
- `<html lang>` and `<html dir>` are set server-side before client hydration.
- English: `lang="en"`, `dir="ltr"`.
- Arabic: `lang="ar"`, `dir="rtl"`.
- `/auth/*` and `/api/*` remain unprefixed.

### FR-2 Theme

- First visit defaults to **dark** mode.
- Public controls select **dark** or **light**; a historical `system` value
  resolves safely to dark.
- Retained `PatternHero`/`ImagePattern` artwork follows the page theme:
  white/orange on dark and black/orange on light.
- Pattern source selection uses CSS visibility, not hydration-dependent hooks.

### FR-2A Primary Home carousel

- `HomeCarousel` is the primary Home introduction. `PatternHero` is not.
- The composition uses the installed current official `Carousel`,
  `CarouselContent`, `CarouselItem`, `CarouselPrevious`, and `CarouselNext`.
  JNBK does not import Embla directly or hand-roll carousel mechanics.
- Carousel and Embla receive the explicit locale direction: English `ltr`,
  Arabic `rtl`.
- Slides link only to the implemented localized Shop, Services, and About
  routes.
- Previous and next controls remain visible, localized, keyboard-operable, and
  at least 44×44 CSS px.
- The carousel is manual-only. There is no autoplay timer or automatic
  movement.
- The outer shell is sharp, bounded at `max-w-7xl`, and separated with
  top/bottom borders rather than a rounded enclosing card.
- A bounded `ImagePattern` instance may appear subtly on the first slide. The
  separate retained H4.1 perspective preset, geometry, assets, and tests remain
  valid reusable design-system work.

### FR-3 Navigation

- Every nav item uses an **enabled, route-backed descriptor** or an approved
  grouped menu (Categories, Trust & Safety).
- **No dead links.**
- Home, Shop, Services, and About are enabled because localized routes exist.
- Cart is a separate icon-only official Button/Popover control with localized
  accessible text, a positive-only count, up to three reference rows, and a
  neutral View cart link.
- Providers → `/{locale}/providers` when route exists.
- Saved and Messages appear only when authenticated destinations and state
  contracts exist.
- See [web navigation](../../05-web/web-navigation.md).

### FR-4 Search (deferred)

- Home and header render no search control until real validated Shop/Services
  search destinations exist.
- A future implementation may expose **Shop** and **Services** scopes only; no
  combined **All** scope without an approved route and DTO contract.

### FR-5 Discovery content

- H5A development preview sections render only when
  `NODE_ENV=development`; production omits them.
- H5C Shop/Services/provider browse is a development-only, server-owned fixture
  adapter. Real authoritative discovery remains blocked until public API
  contracts return approved DTOs or an approved empty state.
- Listing cards use the exact reviewed transparent stack anatomy. Service cards
  reuse only the reviewed `ProfileServiceCard` anatomy and keep a transparent
  outer article with no shell shadow or hover lift. Amounts remain price
  references.
- Featured density is exactly five columns at `>=1360px`, four at
  `1024–1359px`, three at `768–1023px`, and an internal horizontal snap rail
  with one full card plus a visible next-card preview below `768px`.
- Five development fixtures per type and locale are available so wide rows can
  be proven. Every fixture ID has matching localized detail extras.
- Listing/service media remain 7:6/6:5. Listing cart actions remain icon-only,
  neutral, and at least 44×44 CSS px.
- The phone rail may scroll internally but must not create document-level
  horizontal overflow.
- Public card/section copy never exposes preview, demo, fixture, or placeholder
  labels.
- No ratings, verification badges, or promotional labels until approved.

### FR-6 Trust guidance

- Trust & Safety is a **grouped navigation menu**, not a global `/trust` route.
- The current footer contains Home, Shop, Services, About, and Cart only.
- Footer and guidance links may point to additional approved pages only when
  those routes exist.
- Copy must not imply payment or delivery protection.

### FR-7 Authentication affordances

- Sign-in and sign-out routes remain unprefixed under `/auth/*`.
- The server projects only guest/authenticated presentation from the current
  mapped JNBK principal; no client fetch supplies initial auth truth.
- Guests see Sign in and no recommendation heading. Authenticated users see a
  PII-free account/logout control and the development-only recommendation
  section when fixture records exist.
- Home remains useful when logged out.

### FR-8 Discovery cart preview

- The user-facing Cart stores listing references only in React memory.
- Add is idempotent by listing ID; remove, clear, count, and empty state work.
- Production starts empty; the development adapter may seed one preview item.
- No API, database, cookie cart data, `localStorage`, or synchronization claim.
- The localized cart page states that purchase and delivery are arranged
  directly with sellers.

## Non-functional requirements

### NFR-1 Accessibility

- WCAG 2.2 Level AA target.
- See accessibility matrix in [responsive design](../../05-web/responsive-design.md).

### NFR-2 Performance

| Metric | Budget (4G mid-tier, Home cold load) |
|---|---|
| LCP | ≤ 2.5 s |
| CLS | ≤ 0.1 |
| INP | ≤ 200 ms |
| Home route JS (gzip) | ≤ 180 KB initial (excluding shared chunks baseline) |
| Retained ImagePattern | Static raster/CSS grid; no animation |
| HomeCarousel | Manual-only official Carousel; no autoplay |
| Fonts | `font-display: swap`; subset per locale |

### NFR-3 SEO and server rendering

- Home is a **Server Component** page with critical copy SSR'd.
- Unique `<title>` and `<meta name="description">` per locale.
- Canonical URL per locale (`/en`, `/ar`).
- `hreflang` alternates between `en` and `ar`.
- Open Graph tags use locale-appropriate strings; no misleading commerce claims.
- Structured data (if added) must reflect discovery-only product truth.
- No client-only rendering of primary headline or nav links.

### NFR-4 Caching

See [content-state contract](content-state-contract.md).

| Content class | Cache rule |
|---|---|
| Public discovery lists | CDN/browser cache with short TTL + stale-while-revalidate; cache key includes locale |
| Personalized rows (future) | `private, no-store` when introduced |
| Auth/session | Never cached at CDN |
| Search suggestions (future) | `private` when user-specific |

### NFR-5 Security

- No PII in public HTML for anonymous visitors.
- Search query parameters validated and length-limited.
- CSP and security headers per [API and browser security](../../07-security/api-browser-security.md).

## Prohibited requirements (explicit non-goals)

- Managed peer cart, checkout, payable total, payment, shipping, order,
  reservation, escrow, refund, or payout CTAs/state.
- Production fixtures, fake ratings, or “trending” data.
- Verification badges without approved policy.
- Recently viewed or recommendations without approved contracts.
- Global `/categories` or `/trust` routes invented for nav convenience.

## Browser and visual test matrix

| Environment | Browsers | Locales | Themes |
|---|---|---|---|
| Desktop | Chrome (latest), Firefox (latest), Safari (latest), Edge (latest) | `en`, `ar` | dark, light |
| Mobile | Safari iOS (latest −1), Chrome Android (latest) | `en`, `ar` | dark, light |
| Accessibility | VoiceOver (Safari), NVDA (Firefox), keyboard-only | `en`, `ar` | dark |
| Visual regression | Playwright screenshots at `sm`, `md`, `lg`, `xl` | `en`, `ar` | dark, light |

### Required test cases (H6)

1. First visit renders dark theme without flash of wrong theme.
2. `/ar` sets `dir="rtl"` and mirrors nav layout logically.
3. All enabled nav links resolve to existing routes (no 404).
4. Disabled nav items are absent, not disabled dead links.
5. No search control appears without a real search route.
6. `HomeCarousel` is primary and uses the installed official current Carousel
   hierarchy with no direct Embla/custom mechanic or autoplay.
7. Shop, Services, and About slide actions resolve to live localized routes;
   visible 44px previous/next controls work by keyboard in EN/LTR and AR/RTL.
8. `PatternHero` is absent from the primary Home composition while its retained
   `ImagePattern` perspective proof keeps the locked cell/shift geometry, theme
   sources, deterministic 0.72→0.32 perspective, clamp, opacity, physical LTR
   progression, and tests. The first slide uses a separate bounded subtle
   `ImagePattern` instance.
9. Development Featured sections expose five fixtures per type/locale with
   matching detail extras; production/test HTML contains no fixture titles or
   IDs.
10. At 1440×900 a Featured row visibly contains five cards; 1280×900 contains
    four; 768×1024 contains three; 390×844 uses the internal rail with a
    next-card preview.
11. Listing/service ratios remain 7:6/6:5, listing actions remain 44px, and no
    card text or action clips.
12. Add/duplicate/remove/clear/count and EN/AR cart disclaimer work.
13. Footer and mobile Sheet contain only existing internal destinations.
14. Reduced motion: no decorative or automatic carousel animation.
15. No hydration warning, console error, unexpected failed request,
    document-level overflow, or clipped Arabic at required viewports.
16. No prohibited managed-commerce copy or action in SSR HTML.
17. Shop and Services category/filter/sort/page/view state is URL-backed,
    deterministic, locale-parity tested, and empty outside development.
18. Known provider fixtures render public showcase routes; unknown and
    production/test provider fixtures return 404.
19. Guest/authenticated Home and header presentation is selected on the server;
    no email, internal identity, client auth fetch, or dead private-account link
    is rendered.

## Related documents

- [Home overview](overview.md)
- [Home content-state contract](content-state-contract.md)
- Product contract

## Gate

H4.1/H5A/H5B historical evidence and H5C proof are recorded in their run
notes. Clean install (855 packages; 16 deferred advisories), dependency tree,
lint, typecheck, bounded full tests (65 files, 483 tests), DB contract (10
files, 63 tests), production build, Markdown (0 issues), secret/env checks, and
`git diff --check` pass. Browser proof passes required EN/AR light/dark Home,
desktop browse, phone/tablet controls, RTL/LTR layout, route/detail/cart/profile
navigation, and zero console/hydration warnings. The exact unbounded test run
recorded only two five-second timeouts in unchanged database import tests; both
pass in the full two-worker run without changing code or timeouts. H5C is ready
for owner review but is not owner-approved; real discovery/search and H6 remain
later gates.
