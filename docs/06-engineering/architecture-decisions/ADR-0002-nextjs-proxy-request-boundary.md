---
title: "ADR-0002 — Next.js proxy request boundary"
status: "Accepted"
owner: "Web Platform / Architecture"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-26"
---

# ADR-0002 — Next.js proxy request boundary

## Status

Accepted — 2026-07-26

## Context

JNBK v2 runs on Next.js 16. The framework deprecates the historical
`middleware.ts` convention in favor of a root `proxy.ts` export. JNBK must
isolate Auth0 technical routes, API routes, static assets, and locale negotiation
without introducing competing request-boundary files or unsafe rewrites.

## Decision

1. **Root `proxy.ts` is JNBK's sole Next.js request-boundary convention.**
2. **Do not create or rename it to `middleware.ts`.**
3. **The exported function remains named `proxy`.**
4. **Current execution order is intentional:**
   - Auth0 technical routes first (`/auth/*`);
   - API and technical/static bypasses (`shouldBypassLocaleProxy`);
   - locale negotiation and localized-route handling;
   - normal route rendering.
5. **`/auth/*` must not be localized.**
6. **`/api/*` must not be localized.**
7. **`/_next/*` and public/static assets must not be localized or shadowed.**
8. **Incoming `x-jnbk-locale` is untrusted** and must be overwritten from the
   exact `en`/`ar` route allowlist.
9. **Changes to `proxy.ts` require** routing, Auth0-isolation, API-isolation,
   and public-asset regression tests.
10. **Reopening this decision** requires an explicit architecture review and a
    superseding ADR, not a casual generated refactor.

## Consequences

- All engineers and agents must preserve Auth0-first ordering and static/API
  bypass behavior when editing the request boundary.
- `tests/unit/config/nextjs-proxy-convention.test.ts` and
  `tests/unit/proxy-routing.test.ts` are mandatory regression gates.
- Introducing `middleware.ts` is a policy violation and must be rejected in
  review.

## Related documents

- [Web navigation](../../05-web/web-navigation.md)
- [API and browser security](../../07-security/api-browser-security.md)
