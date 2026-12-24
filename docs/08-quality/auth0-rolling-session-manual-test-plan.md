---
title: "Auth0 Rolling Session Manual Test Plan"
status: "MANUAL TEST PLAN"
owner: "Identity / Engineering"
applies_to: "shared"
canonical: false
last_reviewed: "2026-07-25"
---

# Auth0 rolling session manual test plan (G5.2B2A)

Executable manual plan for the owner-controlled live development proof. This
plan does **not** claim rolling sessions are implemented or verified yet.

## Preconditions

- `AUTH0_ENABLED=true` only after owner approval for the live proof pass.
- `JNBK_DEV_AUTH_PROOF_ENABLED=true` for proof endpoint checks.
- `AUTH0_ALLOWED_CONNECTIONS` populated with exact approved connection names.
- Auth0 Post-Login Action artifact deployed manually from
  `scripts/provider-config/auth0/post-login-connection-claim.js`.
- Browser devtools open; do not record cookie values, tokens, or secrets.

## Steps

| # | Action | Record (no secret values) |
|---|---|---|
| 1 | Clear site data for `localhost:3000`. | Baseline: no Auth0 session cookie present. |
| 2 | Start app with `npm run dev`. | Server starts without Atlas/Auth0 errors in console. |
| 3 | Visit `/`. | Home renders neutral placeholder only. |
| 4 | Start login via `/auth/login`. | Redirect to Auth0 Universal Login. |
| 5 | Complete login with an approved connection. | Redirect returns to app callback, then target path. |
| 6 | Inspect session cookie metadata in devtools (Application → Cookies). | Note cookie **name**, **HttpOnly**, **SameSite**, **Path**, **Secure** on localhost, and visible **expiry/Max-Age** if shown. Do not copy the value. |
| 7 | Request `/`. | Authenticated request succeeds without exposing tokens in HTML. |
| 8 | Request `/auth/profile`. | Session profile returns minimized claims only (`sub` + namespaced connection claim). |
| 9 | Request `/api/internal/dev/auth-proof`. | `200` with `authenticated`, `userId`, `accountState`, `onboardingState`, `locale`, `identityLinkId`, `authenticatedAt` only. |
| 10 | Wait past half the visible session lifetime (if known), then request `/auth/profile` again. | Record whether visible expiry/Max-Age appears extended. Do not conclude rolling works without repeated timed checks. |
| 11 | Request `/auth/logout`. | Redirect completes; session cookie removed or expired. |
| 12 | Request `/auth/profile` and `/api/internal/dev/auth-proof`. | Unauthenticated / `401` / `404` as expected. |
| 13 | Re-inspect cookies. | No active Auth0 session cookie remains. |

## Pass criteria

- Cookie flags observed and recorded without storing cookie values.
- Proof endpoint returns minimal principal only when enabled and authenticated.
- Logout clears session presence.
- No email, tokens, roles, or provider metadata appear in proof/profile responses.

## Non-goals

- No automated browser test in this pass.
- No claim that rolling sessions are production-ready.
- No `proxy.ts` matcher expansion beyond `/auth/*`.
