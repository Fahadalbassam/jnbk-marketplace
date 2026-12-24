---
title: "Web Navigation"
status: "W1.1 PUBLIC + DASHBOARD NAVIGATION — INDEPENDENT REVIEW REQUIRED"
owner: "UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-30"
---

# Web navigation

## Purpose

Descriptor-driven navigation for the public web shell and Home header. Every item
requires an explicit **enabled** predicate and destination. **No dead links.**

## Locale prefix (H2B implemented)

Public marketing and discovery routes use locale prefix:

- `/en/...`
- `/ar/...`

Root `/` redirects using cookie → `Accept-Language` → `en` default. Unsupported
locale prefixes return 404.

Technical routes and public static assets are **unprefixed**:

- `/auth/*`
- `/api/*`
- `/_next/*` (static, image, and other internal assets)
- Public files with static extensions (images, fonts, manifests, `robots.txt`, etc.)
- Owner-provided Brand assets under `/Brand/*` (untracked; served as static files)

`proxy.ts` calls `shouldBypassLocaleProxy()` before locale handling so static
assets are not rewritten into localized application routes.

See [ADR-0002](../06-engineering/architecture-decisions/ADR-0002-nextjs-proxy-request-boundary.md)
for the permanent Next.js 16 proxy invariant: root `proxy.ts` only, Auth0-first
ordering, and no `middleware.ts`.

Navigation helpers must generate locale-aware paths for public routes and
absolute unprefixed paths for auth/API.

## Dashboard workspace routes (W1.1)

`/{locale}/dashboard` is the canonical authenticated website workspace. Next.js
route groups separate chrome ownership without changing visible URLs:

- `(public)` owns the current public header, footer, and public pages;
- `(workspace)/dashboard` owns strict principal resolution and Dashboard chrome;
- `(compat)/account` owns explicit temporary redirects from the former account
  mini-site;
- `(restricted)/dashboard/settings/settlement` owns the direct settlement URL
  outside authenticated workspace chrome and fails closed immediately.

Visible Dashboard navigation is a server-built allowlist:

| Item | Destination |
|---|---|
| Dashboard | `/{locale}/dashboard` |
| Profile | `/{locale}/dashboard/profile` |
| Settings overview | `/{locale}/dashboard/settings` |
| Security | `/{locale}/dashboard/settings/security` |
| Addresses | `/{locale}/dashboard/settings/addresses` |
| Notifications | `/{locale}/dashboard/settings/notifications` |

Settlement and future Orders, Inbox, Listings, Services, Gigs, Shipping,
Earnings, Calendar, and Integrations links are not serialized or rendered.
The browser determines only `aria-current` presentation for the supplied
allowlist.

The six former `/{locale}/account/**` destinations use explicit temporary
`redirect()` calls to their Dashboard equivalents. The direct settlement
Dashboard URL resolves through an isolated `(restricted)` leaf that validates
the locale and calls `notFound()` without importing authentication, metadata,
repositories, or beneficiary loaders. It remains an unconditional 404 until
seller capability read enforcement is available.

Guest Dashboard access renders an immediate controlled Dialog only when fresh
login is available. Authentication/configuration unavailability renders a
neutral localized Home action without private navigation or Sign in.

## Descriptor schema

```typescript
type NavDescriptor =
  | { kind: "route"; id: string; labelKey: string; href: string; enabled: boolean }
  | { kind: "group"; id: string; labelKey: string; children: NavDescriptor[]; enabled: boolean };
```

- `labelKey` resolves through the message catalog for the active locale.
- `enabled` is computed server-side from route registry + auth + feature flags.
- Disabled descriptors are **omitted** from render output, not rendered disabled.

## Primary navigation descriptors

| ID | Kind | Label key | Destination | Enabled when |
|---|---|---|---|---|
| `nav.home` | route | `nav.home` | `/{locale}` | **Enabled** |
| `nav.shop` | route | `nav.shop` | `/{locale}/shop` | **Enabled** |
| `nav.services` | route | `nav.services` | `/{locale}/services` | **Enabled** |
| `nav.about` | route | `nav.about` | `/{locale}/about` | **Enabled** |
| `nav.categories` | group | `nav.categories` | — (NavigationMenu / Sheet) | At least one child route exists |
| `nav.categories.shop` | route | `nav.categories.shop` | `/{locale}/shop/categories/{slug}` | Category slug route exists |
| `nav.categories.services` | route | `nav.categories.services` | `/{locale}/services/skills/{slug}` | Skills slug route exists |
| `nav.trust` | group | `nav.trust` | — (NavigationMenu / Sheet) | At least one child route exists |
| `nav.trust.shop` | route | `nav.trust.shop` | `/{locale}/shop/trust-safety` | Shop trust page exists |
| `nav.trust.services` | route | `nav.trust.services` | `/{locale}/services/trust-safety` | Services trust page exists |
| `nav.providers` | route | `nav.providers` | `/{locale}/providers` | Providers route exists |
| `nav.saved` | route | `nav.saved` | `/{locale}/dashboard/shop/watchlist` (or approved path) | Auth session + saved destination contract |
| `nav.messages` | route | `nav.messages` | `/{locale}/dashboard/messages` | Auth session + messages destination contract |

### Explicit non-routes

| Invented route | Policy |
|---|---|
| `/categories` | **Forbidden** — use grouped Categories menu |
| `/trust` | **Forbidden** — use grouped Trust & Safety menu |

Categories and Trust & Safety are **grouped NavigationMenu or Sheet surfaces**,
not standalone global routes.

Cart is intentionally outside the descriptor tree. It uses the installed
official `Button` as an icon-only 44px Base UI `Popover` trigger, with a
ShoppingCart icon and an accessible localized name. A visual count appears only
when positive. The compact popover may show up to three reference items and a
neutral locale-prefixed **View cart** link to `/{locale}/cart`. The light cart
popover is pure white under the scoped marketplace palette.

No explicit legacy cart-button press transform was found in either audited
`pivot/trust-discovery-platform` or `JNBKsa` ref. The trigger therefore uses the
owner-approved bounded fallback: `transform 100ms ease-out`,
`motion-safe:active:scale-[0.94]`, release to one, and no transform under
reduced motion.

## Development browse and detail navigation

Development-only featured cards expose these internal locale-preserving links:

| Surface | Route |
|---|---|
| Shop listing detail | `/{locale}/shop/posts/<fixture-id>` |
| Service detail | `/{locale}/services/posts/<fixture-id>` |
| Provider showcase | `/{locale}/providers/<provider-fixture-id>` |

Known fixture IDs render only in development; unknown IDs return 404; production
and ordinary test builds expose no fixture detail data/params. The complete
card link is keyboard reachable. The listing Add to Cart button remains a
separate valid control and must not activate the link. Next.js `Link`
composition with official shadcn/Base UI components uses `render`, never Radix
`asChild`, invalid nested interaction, or a hand-rolled navigation model.

## Responsive presentation

| Breakpoint | Primary nav |
|---|---|
| `lg+` | Horizontal `NavigationMenu` with dropdown groups |
| `md-` | Header menu button opens `Sheet` with same descriptor tree |

Descriptor order is identical across breakpoints; only presentation changes.

## Auth actions

| State | Actions |
|---|---|
| Anonymous | Sign in → `/auth/login` (unprefixed) |
| Authenticated | PII-free Avatar/User fallback menu with Dashboard, Settings, and full-document sign out → `/auth/logout` |

When authentication is unavailable, the public header renders only a localized
neutral status: no Sign in, account menu, private identifiers, or automatic
retry.

Saved and Messages appear in primary nav only when their descriptors are
`enabled`.

## Search entry

Home search is a section-level `HomeScopeSearchBar`, not a global nav item.
No search control renders merely because Shop and Services landing routes
exist. A future compact/header search requires real validated search routes.

## Accessibility

- `nav` landmark with `aria-label` per locale.
- Current page indicated with `aria-current="page"` on route items.
- Menu groups: roving tabindex, Escape closes, focus return to trigger.
- Sheet: focus trap, visible close control, logical tab order in RTL.
- Cart Popover: icon-only trigger has localized accessible text; the count is
  supplemental rather than the control label; focus and dismissal follow the
  installed Base UI hierarchy.

## Related documents

- [Home overview](../03-features/home/overview.md)
- [Responsive design](responsive-design.md)
- [Shop information architecture](../03-features/shop/information-architecture.md)
- [Services information architecture](../03-features/services/information-architecture.md)

## Gate

Navigation implementation is H3 for the public header shell; descriptors must be
unit-tested against the route registry before Home ships.

## H3 + H5C implemented (owner review)

- Sticky public header with cropped JNBK wordmarks (`public/jnbk-brand/jnbk-wordmark-on-*.png`, 425×387).
- Desktop navigation uses official shadcn `NavigationMenu` composition from
  `components/ui/navigation-menu.tsx` (`NavigationMenuLink` + Base UI `render`
  prop + `navigationMenuTriggerStyle()`); no custom pill, underline, or active
  shadow treatments.
- Header navigation uses neutral foreground/muted semantic states. Sign In uses
  the foreground/background inverse (black/white in light, white/black in dark).
  Ordinary header actions, Cart, and Add to Cart do not use brand orange.
- Visible locale and theme controls are direct one-click official `Button` actions
  (no DropdownMenu): `ع`/`EN` locale navigation; Sun/Moon theme toggle icons
  describe the available action; public theme values **Dark** and **Light** only.
- H3 light-mode history: pure-white page/header canvas with eggshell general
  raised popovers, sheets, dropdowns, and contained controls superseded the
  earlier eggshell-page proposal. The later owner correction supersedes
  eggshell specifically for marketplace surfaces: cart popover/items and
  service/detail cards are pure white over the scoped cool-gray canvas.
- Safe `/auth/login` entry.
- H5C selects guest/authenticated presentation on the server through the
  current mapped JNBK principal boundary. It does not use a client auth fetch,
  expose email/internal IDs, or add dead profile/settings links.
- Mobile Sheet from logical inline end; `PublicMobileNavLinks` uses
  `NavigationMenuLink` in the sheet; desktop `PublicDesktopNav` for enabled
  descriptors only.
- H5A enables Home, Shop, Services, and About after localized destinations were
  added; desktop and mobile use the same ordered descriptor set.
- Cart uses the exact reviewed presentation from
  `pivot/trust-discovery-platform:app/components/SiteHeader.tsx`: icon trigger,
  positive count, compact up-to-three-item popover, and **View cart** link. The
  current version replaces legacy interaction/data behavior with official Base
  UI `Popover` composition and the bounded in-memory provider.
- The mobile Sheet places that same icon-only cart control in its icon-control
  row; it does not render a labeled Cart navigation row.
- Footer links only to Home, Shop, Services, About, and Cart.
- No search form until a real search route is implemented.

Automated code gates and the production build pass for fixture browse/detail
navigation, press feedback, production gating, viewer presentation, and
card/cart event separation. EN/AR browser proof covers query-preserving
category/filter/sort/page links, Services/Providers Tabs, listing/service
details, public provider profiles, mobile Sheet focus return, and guest header
behavior with no dead fixture href, console error, or hydration warning. A real
authenticated browser session was unavailable; authenticated header/Home
selection is covered by server-owned tests and was not simulated. The work
remains unstaged and uncommitted; no push or deployment is authorized before
owner review.

### Future grouped desktop menus

When registry data enables a group, use exactly:

```text
NavigationMenuItem
├── NavigationMenuTrigger
└── NavigationMenuContent
    └── NavigationMenuLink
```

Do not prebuild speculative mega-menu cards or custom grouped navigation UI.
