---
title: "JNBK Web Design System"
status: "H4.1 + H5A DETAIL COMPONENTS — VALIDATION PENDING"
owner: "UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-27"
---

# Design system baseline

> **H0 supersession (2026-07-26):** Visual direction, semantic dark/light tokens,
> glass/opacity policy, and Home PatternHero geometry are canonical in
> [web visual direction](web-visual-direction.md) and
> [web design tokens](web-design-tokens.md). shadcn **central availability** is
> canonical in [shadcn component policy](shadcn-component-policy.md), which
> supersedes the G4 “curated install only” rule for the registry while keeping
> feature admission selective.

## Intent

Establish a consistent JNBK web experience through semantic tokens, shadcn-derived primitives, and a JNBK component layer. Pages must not invent one-off visual systems.

## Locked G4 foundation

| Concern | Decision |
|---|---|
| Framework | Next.js |
| Repository | One non-monorepo application |
| Package manager | npm |
| shadcn preset | `bkXUzkZ6W` |
| Primitive base | Base UI |
| Direction | RTL enabled; English remains LTR |
| Pointer | enabled for buttons |
| Component intake | **Superseded H0:** central install of all official compatible registry primitives allowed; feature admission remains selective — see [shadcn component policy](shadcn-component-policy.md) |
| G3 action | documentation only |
| G4.1 action | foundation initialized; neutral placeholder page only |

The approved command is recorded in
[shadcn preset candidates](shadcn-preset-candidates.md) and is executed only in
G4.

```bash
npx shadcn@latest init --preset bkXUzkZ6W --template next --rtl --pointer
```

It was executed in G4.1. Semantic tokens are implemented in H2A
(`app/globals.css`, `lib/theme/constants.ts`, `components/theme-provider.tsx`);
product surfaces remain owner-gated. H3 admits `components/jnbk/public-header/*`
and tracked wordmarks under `public/jnbk-brand/`; H4.1 admits separate
theme-aware pattern marks under `public/jnbk-brand/jnbk-pattern-mark-on-*.png`.
H3 polish: header navigation uses official `NavigationMenu`; locale/theme are
direct one-click `Button` controls (`ع`/`EN` navigation; Sun/Moon theme action
icons). DropdownMenu remains in the catalog for three-or-more-choice menus.
Light mode page canvas is pure white; raised surfaces (cards, menus, sheets) use
eggshell tokens for separation. This H3 statement is retained as foundation
history. The owner later superseded eggshell as the primary **marketplace**
card color: marketplace service/cart/detail surfaces use scoped pure-white
light cards over the approved cool-gray detail canvas, without replacing
warm-neutral tokens for unrelated surfaces.

## Layer model

```text
semantic tokens
→ shadcn primitives (owned, reviewed)
→ JNBK components
→ feature compositions
→ pages
```

See also [`shadcn-governance.md`](shadcn-governance.md).

Proposed ownership in the single application repository:

```text
components/ui/       reviewed generated primitives
components/jnbk/     JNBK semantics, product states, RTL and accessibility
features/            feature compositions using JNBK components
app/                 routes, layouts and page composition
```

Features and pages prefer `components/jnbk/`. Direct primitive imports are
limited to building a semantic JNBK component or a reviewed one-off low-level
composition.

## Semantic token contract

Preset output is an input, not the semantic registry. H2A maps generated
shadcn aliases to documented semantic tokens in `app/globals.css` before page
adoption.

| Token family | Required semantics |
|---|---|
| surfaces | page, raised, inset, interactive, overlay, selected, disabled; plus scoped marketplace page/card/sidebar/popover/inset |
| text | primary, secondary, muted, inverse, link, destructive |
| borders/focus | subtle, strong, selected, invalid, focus ring |
| status | neutral, info, success, warning, destructive, blocked, pending, historical |
| trust | verified, unverified, participant-reported, JNBK-controlled |
| spacing | compact, control, card, section, page; expressed with logical properties |
| typography | Arabic and Latin body, label, heading, numeric, code/reference |
| motion | fast/standard/deliberate with reduced-motion alternatives |
| elevation/radius | restrained page, overlay, card and dense-table variants |

Status and trust meaning must never rely on hue alone. `Not verified by JNBK`
is visible text, not a tooltip or color-only badge.

## Curated semantic component catalog

The primitive candidates are listed in
[shadcn preset candidates](shadcn-preset-candidates.md). The initial JNBK layer
is intentionally small:

| JNBK semantic component/family | Responsibility |
|---|---|
| `JnbkButton` / `JnbkIconButton` | action hierarchy, loading/disabled state, accessible name, pointer and touch-target rules |
| `JnbkField` / `JnbkFormError` | label, description, required/invalid state, server error and focus handoff |
| `JnbkStatePanel` | loading, empty, error, blocked, deleted, offline and retry states |
| `JnbkDialogAction` | safe confirmation, destructive language, pending/result state and return focus |
| `JnbkDashboardShell` / `JnbkNav` | locale-aware responsive shell and action-descriptor navigation |
| `JnbkDataTable` / `JnbkResultCard` | desktop table and mobile-card projections with equivalent actions |
| `ListingCard` | Exact `ShopListingCard` stack-presentation mapping: transparent article and locale `Link`, official 7:6 `AspectRatio`, title/support, divider, price, and icon-only neutral official `Button`; no Badge or full Card shell |
| `ServiceCard` | Exact `ProfileServiceCard` presentation mapping: pure-white light / dark-navy scoped rounded article, official 6:5 `AspectRatio`, plain category/title/provider/divider/price; no cart/order action |
| `MarketplaceDetailShell` / detail cards | Legacy-inspired `DetailShell` mapping: Breadcrumb, stacked small-screen layout, `minmax(0,1fr) 340px` desktop grid with 32px gap, sticky sidebar near the header, `p-5 sm:p-6`, scoped cool-gray canvas, and white light cards |
| `ListingDetail` | Fixture-only Shop presentation mapping: media, title/category/description, item details, seller summary, price-reference sidebar, icon-only cart/View Cart state, Back to Shop, and direct-arrangement guidance |
| `ServiceDetail` | Fixture-only Services presentation mapping: media, overview, description/scope, provider, safe metadata, pricing/package reference sidebar, Back to Services, and external-engagement guidance |
| `DiscoveryCartButton` / `DiscoveryCartPage` | Exact reviewed `SiteHeader` icon/Popover and `CartClient` list/empty presentation mapped to current Button, Popover, Alert, and Empty primitives; pure-white light marketplace surfaces and in-memory listing-reference shortlist only, never a checkout/order surface |
| `JNBKPublicFooter` | semantic page-theme footer with route-backed localized links only |
| `JnbkActorCard` | safe identity/profile projection without leaking private contacts |
| `JnbkConversationPane` | list/thread/composer layout, delivery state, attachment and reconnect treatment |
| `JnbkNotificationItem` | recipient-safe category, minimum preview, read state and destination |
| `JnbkWorkspaceSection` / `JnbkTimeline` | external deal/engagement requirements, proposals, acknowledgements, references and events |
| `JnbkSafetyNotice` | unverified claim, external-link, report and anti-phishing treatment |
| `JnbkAdminQueue` / `JnbkMaskedValue` | scoped queue, masked projection, step-up reveal and audit-oriented action presentation |

Names may be refined during implementation, but the semantic ownership and
separation from generated primitives are contractual.

### Marketplace detail composition

Presentation evidence is intentionally narrow:

- shared shell: `pivot/trust-discovery-platform:components/detail/DetailShell.tsx`;
- Shop: `pivot/trust-discovery-platform:app/shop/posts/[id]/ShopPostDetailClient.tsx`;
- Services:
  `pivot/trust-discovery-platform:app/services/posts/[id]/ServiceDetailClient.tsx`
  and `components/services/GigDetailLayout.tsx`.

The legacy files supply layout, hierarchy, border, shadow, and sticky-sidebar
evidence only. Current components use installed official `Breadcrumb`,
`AspectRatio`, `Separator`, `Avatar`, `Button`, and other admitted primitives.
Next.js `Link` composition uses Base UI `render`; Radix `asChild`, nested
interactive controls, copied legacy generated primitives, and ad hoc edits
under `components/ui/*` remain prohibited.

The listing and service cards link to the matching localized fixture detail
route while their cart control remains a separate valid interaction. Known
fixture IDs render only in development; unknown IDs and all fixture details in
production fail closed. This does not authorize a public discovery backend.

The cart press audit found no explicit cart-button active transform in either
`pivot/trust-discovery-platform` or `JNBKsa`. The approved component contract is
therefore a control-only `0.94` active scale over `100ms ease-out`, returning to
one on release and disabled under reduced motion.

## State and truth vocabulary

Every reusable component defines, as applicable:

- initial, loading, ready, empty, invalid, submitting, succeeded, failed,
  blocked, unauthorized, not found, stale/conflict, offline/reconnecting,
  deleted/tombstoned, and disabled-by-policy states;
- whether data is JNBK-controlled, externally sourced, participant-authored, or
  historical;
- which actions are server-issued and why an action may disappear or be denied;
- screen-reader announcement behavior without noisy live-region updates.

Shop and initial Services are `MANAGED_JNBK_COMMERCE`. No component may imply unproven payment
protection, guaranteed delivery, or automatic refund/payout without public-claims evidence.
No detail component may introduce unproven Buy Now, escrow, receipt, or ledger claims.

## Reuse policy for mature legacy UI

Dashboard shell, navigation, inbox, profiles, listing/service management, notifications, settings, admin tables/cards/sheets/dialogs, and form patterns are **reuse candidates** under `REUSE_PRESENTATION_REVIEW_BACKEND`. Order Hub presentation is `REUSE_PRESENTATION_AS_EXTERNAL_DEAL_WORKSPACE`; its payment, shipment, refund, payout, escrow, and protected-checkout semantics are not reusable product truth.

That means:

- visual and interaction quality may be retained;
- component implementation may be reused where safe;
- data, auth, DTO, and state wiring must be re-audited for v2;
- no wholesale legacy import without inventory and security classification.

Exact source paths, commit/blob SHAs, dependencies to replace, authorization
gates, transfer order, and tests are recorded in the
dashboard and inbox transfer plan.
Legacy source supplies interaction evidence; it never overrides the v2 product,
identity, authorization, DTO, database, upload, or realtime contracts.

## Localization and direction

- Arabic sets the document and application shell to `dir="rtl"`; English sets them to `dir="ltr"`.
H2B implements this on the server via `proxy.ts` locale forwarding and root
`app/layout.tsx` (`lang`/`dir` from `x-jnbk-locale`).
- Translated strings use established bilingual patterns and semantic message keys.
- User-generated text uses `dir="auto"` within the locale-directed shell, with plaintext or reviewed rich-text bidi handling.
- Logical properties and direction-aware placement replace hard-coded left/right assumptions.
- RTL/LTR behavior is tested at component and page levels, including keyboard direction, focus order, overlays, tables, charts, drawers, and motion origins.

## Accessibility

- Keyboard navigation, focus management, dialog/sheet traps, and form labels are required acceptance criteria for JNBK components.
- Color contrast and motion preferences follow WCAG-oriented review during component approval.
- Components support 200% zoom/reflow, visible focus, non-color status, semantic
  headings/landmarks, and programmatically associated errors.
- Icon-only buttons require accessible names. Directional icons have an explicit
  mirror/non-mirror rule.
- Incoming messages, notifications, progress, and errors use restrained live
  regions and never move focus without a user-initiated reason.

## Responsive behavior

- Desktop tables transform into equivalent cards or lists on narrow screens;
  actions and authorization meaning remain identical.
- Dashboard and admin navigation use a focus-managed sheet/drawer on small
  screens.
- Inbox list, thread, composer, attachment, and workspace panels preserve
  selection, scroll and draft state through responsive transitions.
- Overlay content must remain operable with software keyboard, zoom, safe areas,
  long Arabic strings and reduced motion.

## Mobile relationship

Mobile shares product rules, content rules, tokens, and interaction intent. It does **not** copy shadcn components into React Native.

## Gate

G4 implementation acceptance requires:

- recorded execution of the exact approved command and review of every generated
  file/dependency;
- reviewed `components.json`, semantic token registry, and primitive import
  boundaries;
- only the curated baseline required for approved proofs/slices;
- Arabic and English visual baselines for public discovery, dashboard shell,
  inbox, external workspace, settings and admin table/reveal;
- keyboard, screen-reader, RTL/LTR, reduced-motion, 200% zoom, responsive and
  representative performance evidence;
- product-truth and UI-is-not-authorization negative tests;
- a rollback point before feature adoption.

The foundation input remains approved. H4.1/H5A detail-component adoption is
unstaged and uncommitted. Automated code gates and the production build pass;
browser validation remains pending owner review. No push or deployment is
authorized.
