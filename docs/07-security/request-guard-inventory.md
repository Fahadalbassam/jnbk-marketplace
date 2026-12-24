---
title: "Request Guard Inventory"
status: "M3A-BE1 BROWSER + DISABLED MOBILE PROFILES"
owner: "Security / API"
applies_to: "web and mobile API"
canonical: true
last_reviewed: "2026-08-12"
---

# Request guard inventory

PR-REQUEST-GUARDS implements the reusable browser-cookie mutation boundary.
M3A-BE1 adds a separate disabled mobile bearer boundary without weakening or
inheriting browser CSRF behavior.

## Route classification

| Route | Method | Profile | Current guards | This task | Adoption phase |
|---|---|---|---|---|---|
| `/api/v1/me` | GET | mixed web/mobile read | Explicit web cookie or mobile bearer + device session | **Implemented** | mobile flag off |
| `/api/v1/mobile/session` | POST | MOBILE_BEARER_MUTATION | Bearer + host + rate + strict JSON + idempotency | **Implemented** | mobile flag off |
| `/api/v1/mobile/session` | DELETE | MOBILE_BEARER_MUTATION | Bearer + device session + host + rate + idempotency | **Implemented** | mobile flag off |
| `/api/v1/mobile/sessions` | DELETE | MOBILE_BEARER_MUTATION | Bearer + device session + host + rate + idempotency | **Implemented** | mobile flag off |
| `/api/v1/account/profile` | GET | PUBLIC_READ | Auth | Not migrated | unchanged |
| `/api/v1/account/profile` | PATCH | BROWSER_COOKIE_MUTATION | Auth + Zod | Guard available | next route PR |
| `/api/v1/account/addresses` | GET | PUBLIC_READ | Auth | Not migrated | unchanged |
| `/api/v1/account/addresses` | POST | BROWSER_COOKIE_MUTATION | Auth + idempotency + Zod | Guard available | next route PR |
| `/api/v1/account/addresses/[id]` | GET | PUBLIC_READ | Auth | Not migrated | unchanged |
| `/api/v1/account/addresses/[id]` | PATCH/DELETE | BROWSER_COOKIE_MUTATION | Auth + Zod | Guard available | next route PR |
| `/api/v1/account/notification-preferences` | GET/PATCH | mixed | Auth + Zod | Guard available on PATCH | next route PR |
| `/api/v1/account/settlement-beneficiary` | GET/POST | mixed | GET auth read; POST guarded preflight ending `FEATURE_UNAVAILABLE` | **Implemented** | SVC01A1.2C |
| `/api/v1/security/step-up/settlement-beneficiary-write/start` | POST | BROWSER_COOKIE_MUTATION | Auth + CSRF + origin + Fetch Metadata + strict JSON + `RL-STEP-UP-START` + `RL-STEP-UP-START-NETWORK` | **Implemented** | SVC01A1.2A2 |
| `/api/v1/account/security/credential-method` | GET | PUBLIC_READ | Auth | Not migrated | unchanged |
| `/api/v1/security/csrf` | GET | BROWSER_COOKIE_MUTATION (safe) | Auth + host/origin | **Implemented** | active |
| `/api/internal/dev/auth-proof` | GET | INTERNAL_JOB | Dev gate + Auth | Unchanged | dev only |

## Implemented components

| Component | Path |
|---|---|
| Browser mutation guard | `lib/api/v1/api-browser-mutation-guard.ts` |
| Mobile bearer guard | `lib/api/v1/api-mobile-request-guard.ts` |
| Mobile principal context | `lib/api/v1/mobile-route-context.ts` |
| Strict JSON parser | `lib/api/v1/strict-json-object.ts` |
| Request profiles | `lib/api/v1/request-profiles.ts` |
| Trusted host/origin | `lib/security/request-origin/**` |
| CSRF | `lib/security/csrf/**` |
| Rate limiting | `lib/security/rate-limit/**` |
| Security events | `lib/security/security-event.ts` |
| CSRF issue route | `app/api/v1/security/csrf/route.ts` |

## Missing on unmigrated routes

- Exact target host + origin + Fetch Metadata + CSRF
- Strict bounded JSON before Zod
- Canonical multi-dimensional rate limiting

## Profiles not implemented

- `PROVIDER_WEBHOOK` — interface only
- `INTERNAL_JOB` — not part of this lane
