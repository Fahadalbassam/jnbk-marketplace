---
title: "Home Content-State Contract"
status: "H5C HOME CONTENT CONTRACT — READY FOR OWNER REVIEW"
owner: "Product / UX / Web Engineering"
applies_to: "web"
canonical: true
last_reviewed: "2026-07-28"
---

# Home content-state contract

## Purpose

Defines how Home sections behave across loading, ready, empty, and error states;
what may be cached; and what fixture data is allowed during development.

## State vocabulary

Every Home section implements a subset of:

| State | Meaning | UI treatment |
|---|---|---|
| `initial` | Server render before client enhancement | SSR shell + stable layout |
| `loading` | Data fetch in progress | `JnbkStatePanel` or skeleton; preserve layout |
| `ready` | Authoritative public data available | Render cards or copy |
| `empty` | Valid response with zero items | Honest empty copy; no fake items |
| `error` | Recoverable fetch failure | Retry action; no stale fake data |
| `blocked` | Feature flag or policy denies section | Section omitted entirely |
| `unauthorized` | N/A for anonymous Home discovery | — |
| `disabled-by-policy` | Deferred feature (ratings, promos, etc.) | **Omit section** — not empty state |

## Section contracts

### HomeCarouselSection

| State | Behavior |
|---|---|
| `initial` | Render the first localized Shop slide and stable sharp `max-w-7xl` shell without waiting for data |
| `ready` | Manual-only official Carousel with localized Shop, Services, and About slides plus visible 44px previous/next controls |
| Others | N/A — no async dependency in H5B |

Carousel and Embla use the explicit locale direction. There is no autoplay.
`PatternHero` is not the primary section; retained `ImagePattern` is subtle
decorative artwork on the first slide.

### HomeScopeSearchBar (deferred)

| State | Behavior |
|---|---|
| `blocked` | Omitted because no real public search route is implemented |

### FeaturedPreviewSections (H5A development only)

| State | Behavior |
|---|---|
| `loading` | Skeleton grid matching card geometry |
| `ready` | Five listing and five service cards for the locale under localized headings; no public environment label; five/four/three/phone-rail density contract |
| `empty` | Section omitted |
| `error` | Bounded section-level Alert; no stale fixture fallback |
| `blocked` | Section not rendered |
| `disabled-by-policy` | Section not rendered |

The adapter can return `ready` only in development. It contains five fixtures
per type and locale, and every fixture ID has matching localized detail extras.
Production and default test execution return `empty`. A ready payload with both
collections empty is also omitted.

### Real Home Shop / Services discovery

Real authoritative discovery remains `blocked` until approved public DTO/API
contracts, moderation projections, cache rules, and error behavior exist. H5C
adds a replaceable development-only browse adapter for Shop, Services, and
public provider showcases; it is not a production data fallback.

### Deferred sections

Recently viewed, real recommendation data/algorithms, ratings, verification
badges, and JNBK promotions use state `disabled-by-policy` until owner contracts
approve. H5C may render a deterministic recommendation selection only when a
mapped current server principal exists and the environment is development.
Production/test omit it.

## Conditional rendering rules

```text
IF environment == development AND preview_adapter.enabled
  THEN render explicit loading/ready/empty/error preview state
ELSE IF real_api_contract.approved AND route.exists
  THEN render authoritative discovery state
ELSE
  omit section
```

Nav descriptors follow the same predicate — see
[web navigation](../../05-web/web-navigation.md).

## Caching rules

### Public (anonymous Home)

| Resource | HTTP / Next cache | Key dimensions |
|---|---|---|
| Home HTML shell | `revalidate` 60–300s or ISR per ops policy | `locale` |
| Public discovery API responses | Short TTL + SWR at CDN when applicable | `locale`, `scope`, `cursor` |
| Static assets (logo, retained pattern) | Long-cache immutable when fingerprinted | `asset hash` |
| Message catalogs | Build-time or edge with version bump | `locale`, `catalog version` |

### Personalized

| Resource | Policy |
|---|---|
| Recently viewed | `private, no-store` |
| H5C development recommendations | Request-selected server render; omit outside development and never expose the internal seed |
| Future real recommendations | `private, no-store` |
| Saved state | `private, no-store` |

Never mix personalized payloads into publicly cached HTML.

### Client storage

- Theme preference: `localStorage` via `next-themes` (non-secret).
- No PII or auth tokens in `localStorage` for Home.
- Search draft: session-only optional; clear on locale change.
- Discovery cart preview: React memory only; no browser storage or cookie data.

## Fixture restrictions

| Allowed | Forbidden |
|---|---|
| Unit/integration tests with explicit `FIXTURE_*` factories | Fixture data in production builds |
| H5A/H5C adapters explicitly gated by `NODE_ENV=development` | Fixture rendering in production |
| Snapshot tests with frozen mock DTOs | Stock photography presented as real sellers |
| Empty-state screenshots | Ratings, badges, or promo labels in fixtures unless testing deferred UI gates |

H5A/H5C use explicit local preview/browse contracts until public DTOs exist.
When real DTOs are approved, replace the adapters rather than treating fixture
shapes as canonical backend truth.

## Truth labels on cards (when ready)

| Field | Label |
|---|---|
| Price | **Price reference** in H5A; later user-supplied value from approved DTO |
| Title/description | `dir="auto"` user content |
| Trust signals | None on Home until policy approved |
| Sponsored | None until `OD-012` approved |

## Related documents

- [Home overview](overview.md)
- [Home requirements](requirements.md)
- [Featured preview](featured-preview.md)
- [Discovery cart preview](../shop/discovery-cart.md)
- [Shop data API contract](../shop/data-api-contract.md) (when wired)
- [Services data API contract](../services/data-api-contract.md) (when wired)

## Gate

The H5C carousel/density, browse, provider showcase, and server-selected viewer
contracts are implemented. Lint, typecheck, the bounded full suite (65 files,
483 tests), DB contract (10 files, 63 tests), build, Markdown, secret/env, and
diff checks pass. Bilingual responsive browser proof covers the manual
carousel, density/rail states, Shop/Services browse modes, provider profiles,
and guest presentation without console or hydration warnings. The exact
unbounded test command had two host-contention timeouts in unchanged database
import tests; the same tests and full suite pass with two workers and unchanged
timeouts. Production and ordinary test execution omit fixture and
recommendation content. H5C is ready for owner review, not owner-approved; real
public discovery state remains blocked.
