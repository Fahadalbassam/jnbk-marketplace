---
title: "ADR-0004 — Localized Dashboard workspace"
status: "Accepted"
owner: "Web Platform / Architecture / Product"
applies_to: "web"
canonical: true
last_reviewed: "2026-08-16"
---

# ADR-0004 — Localized Dashboard workspace

## Status

Accepted — 2026-07-30; reviewed 2026-08-16

## Context

The W1 account backend and versioned API contracts are valid, but the
`/{locale}/account` mini-site placed private settings inside the public
header/footer shell and did not provide the operational workspace geometry
approved for JNBK. Public routes, Dashboard routes, and temporary compatibility
URLs need distinct layout ownership without changing locale-prefixed visible
paths or the Next.js request boundary.

## Decision

1. `/{locale}/dashboard` is the canonical authenticated website workspace.
2. `app/[locale]/layout.tsx` owns locale validation, direction, and providers
   shared by public and workspace routes, including `DiscoveryCartProvider`.
3. The invisible `(public)` group owns the existing public header, footer, and
   public pages.
4. The invisible `(workspace)/dashboard` group owns strict internal-principal
   resolution and Dashboard chrome. The layout and every private leaf use the
   same request-cached strict resolver.
5. No usable Auth0 SDK session becomes the localized sign-in gate only while
   fresh login is available. Disabled authentication or disabled fresh login
   becomes a neutral unavailable surface with no Sign in action.
   Configuration, session-integrity, principal-mapping, disabled-account, and
   repository failures remain errors. The guest gate uses the installed
   controlled Dialog with localized Sign in and public-return actions and never
   serializes private workspace navigation.
6. The invisible `(compat)/account` group contains six explicit temporary
   `redirect()` pages. There is no catch-all redirect and no proxy rewrite.
7. Dashboard navigation is built on the server from the enabled allowlist.
   The allowlist discriminates real links from localized workspace-status rows;
   status rows never carry an `href`. Client code may mark a supplied link as
   current and present supplied status, but may not derive capabilities.
8. Settlement is omitted from navigation and Settings. Its direct Dashboard
   URL is owned by an isolated `(restricted)` leaf outside the authenticated
   workspace layout. That leaf validates the locale and calls `notFound()`
   without importing authentication, metadata, repositories, or beneficiary
   loaders until seller capability read enforcement is available.
9. Dashboard chrome renders exactly one installed official `SidebarProvider`,
   `Sidebar`, `SidebarInset`, and `SidebarTrigger`. The provider owns the
   expanded/collapsed state, desktop gap, keyboard shortcut, and the built-in
   mobile Sheet below the installed 768px breakpoint. Desktop starts expanded
   and may collapse to the 56px icon width without overlay geometry. English
   uses the physical left and Arabic the physical right. The header lives in
   the inset, and the page-content region below it is the workspace scroll
   owner. An unlayered root selector scoped by `data-jnbk-workspace` releases
   the public document scrollbar gutter and maps Sidebar, header, and portalled
   overlay tokens to the marketplace surfaces.
10. Shared Dashboard metadata emits `noindex,nofollow`; root metadata validates
    `NEXT_PUBLIC_APP_URL` as the single `metadataBase` origin.
11. Root `proxy.ts` remains the sole request boundary with ADR-0002 ordering.
    No `middleware.ts` is introduced.

## Consequences

- Public visible URLs and presentation remain unchanged even though their
  source files move under `(public)`.
- The in-memory discovery cart can survive public → Dashboard → public client
  navigation because its provider stays above both route groups.
- Private workspace failures cannot silently degrade into guest-looking data.
- If a private leaf observes that the request-cached session disappeared after
  the authenticated layout rendered, it keeps the shell behind an opaque cover
  and performs one full-document replacement to the canonical Dashboard. It
  does not render a second sign-in prompt inside stale private chrome.
- Direct settlement access is an unconditional 404 for guests and authenticated
  users alike, before principal or beneficiary resolution.
- First mount is expanded. The official provider, trigger, and `Ctrl`/`Cmd+B`
  shortcut share one state; there is no separate hover, focus, pin, media, or
  reservation authority.
- Public pages retain their stable document scrollbar gutter. Dashboard pages
  release that root reservation and use the inset content region as their
  vertical scroll owner, so no unpainted viewport strip remains.
- The Dashboard account menu exposes only supplied Dashboard, Profile,
  Settings, and Security links, the localized public home, and full-document
  Auth0 sign out.
- Public authenticated menus expose only Dashboard, Settings, and
  full-document Auth0 sign out.
- Public viewer failures use a PII-free unavailable state; they do not
  masquerade as guest or expose a dead login control.
- W1.1R changes the shared account API error classification to distinguish
  authentication (`401`), account-state denial (`403`), and dependency
  unavailability (`503`). DTO, database, and index shapes remain unchanged.

## Alternatives rejected

| Alternative                                   | Reason rejected                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Keep Dashboard inside public chrome           | Duplicates navigation and cannot provide the approved workspace boundary                         |
| Copy pages into route groups                  | Creates duplicate resolved URLs because route-group names are invisible                          |
| Redirect in `proxy.ts`                        | Violates the sole-boundary ordering contract and mixes compatibility with request infrastructure |
| Client-filter Dashboard links                 | Exposes authorization decisions to the browser                                                   |
| Show settlement before capability enforcement | Risks beneficiary enumeration and premature data loading                                         |
| Port the legacy custom Sidebar primitive      | Conflicts with installed Base UI composition and retains known state/accessibility defects       |

## Verification

Required review evidence includes route-tree and metadata tests, EN/AR redirect
tests, strict access negative tests, shell interaction/geometry tests,
profile/notification CAS tests, proxy regressions, full local gates, and
bounded EN/AR browser proof. Authenticated browser proof requires an existing
real mapped local session and must not use a production bypass.

## Related documents

- [ADR-0002 — Next.js proxy request boundary](ADR-0002-nextjs-proxy-request-boundary.md)
- [Web navigation](../../05-web/web-navigation.md)
- [Responsive design](../../05-web/responsive-design.md)
- [Testing strategy](../../08-quality/testing-strategy.md)
