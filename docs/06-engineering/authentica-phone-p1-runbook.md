---
title: "Authentica Phone Verification — P1 Runbook"
status: "P1 FINAL PHONE VERIFICATION PROVEN"
owner: "Engineering / Security / Operations"
applies_to: "account primary phone verification"
canonical: true
last_reviewed: "2026-08-23"
---

# Authentica phone verification — P1 runbook

This document captures what P1 proved, how to operate the integration safely,
and what to check when something breaks. It replaces the temporary
`/en/p1-final-phone-proof` dev page (removed after successful owner E2E).

## P1 verdict

`P1_AUTHENTICA_PRODUCTION_ROUTE_E2E_VERIFIED`

Owner completed authenticated browser SEND + VERIFY through JNBK API routes to
production Authentica (`api.authentica.sa`), with:

- `READY_AUTHENTICATED_ACCOUNT_MATCHED`
- `SEND_SUCCESS_PENDING | HTTP 200`
- `VERIFY_SUCCESS | HTTP 200`
- `FINAL_STATUS_VERIFIED | HTTP 200`
- `GET /api/v1/account/phone-verification` → `status = VERIFIED`

No provider activation, service publication, Shop changes, or capability grants
were part of P1.

## Architecture (high level)

```text
Browser (Auth0 session)
  → POST /api/v1/account/phone-verification/send
  → application + mongo authority + rate limits
  → Authentica POST /api/v2/send-otp
  → challenge PENDING

Browser
  → POST /api/v1/account/phone-verification/verify
  → Authentica POST /api/v2/verify-otp
  → evidence CURRENT + challenge terminal VERIFIED
```

Key modules:

| Area | Path |
| --- | --- |
| Authentica HTTP adapter | `lib/account/phone-verification/authentica-provider.ts` |
| Application orchestration | `lib/account/phone-verification/application.ts` |
| Mongo authority | `lib/account/phone-verification/mongo-authority.ts` |
| Runtime wiring | `lib/account/phone-verification/runtime.ts` |
| API routes | `app/api/v1/account/phone-verification/*` |
| Route composition | `lib/api/v1/account-phone-verification-route.ts` |
| Config schema | `lib/config/authentica-schema.ts` |

## Required environment (development / production)

| Variable | Required when enabled | Notes |
| --- | --- | --- |
| `AUTHENTICA_ENABLED` | yes | `true` to use live Authentica |
| `AUTHENTICA_API_BASE_URL` | yes | Must be exactly `https://api.authentica.sa` |
| `AUTHENTICA_API_KEY` | yes | Bcrypt-style key (`$2y$10$...`) |
| `AUTHENTICA_TEMPLATE_SMS_OTP` | recommended | English template **12** for this account |
| `APP_ENV` | yes | `development` for local dev proof tooling |
| `JNBK_DEV_AUTH_PROOF_ENABLED` | dev only | `true` enables `GET /api/internal/dev/auth-proof` |

Auth0 must be enabled for authenticated account routes (`AUTH0_ENABLED`,
`AUTH0_LOGIN_ENABLED`, full Auth0 web config).

### Critical: `AUTHENTICA_API_KEY` in `.env.local`

Authentica keys are bcrypt strings with `$` delimiters. **Next.js** loads env
through `dotenv-expand`, which treats `$` as variable interpolation.

**Wrong (breaks auth):**

```env
AUTHENTICA_API_KEY='$2y$10$...'     # may truncate to ~57 chars
AUTHENTICA_API_KEY='\$2y$10$...'    # literal backslashes → 401 from Authentica
```

**Correct for Next.js dev/production:**

```env
AUTHENTICA_API_KEY=\$2y\$10\$...full60charBcryptHash...
```

Escape **every** `$` as `\$` in `.env.local` / deployment secrets. After
changing the key, restart `npm run dev`.

Sanity check without printing the secret: call
`GET https://api.authentica.sa/api/v2/balance` with `X-Authorization` and
expect HTTP 200 with a numeric balance, or use the ops live-proof scripts below.

## Authentica HTTP contract (locked adapter)

| Operation | Path | Success signal |
| --- | --- | --- |
| Send SMS OTP | `POST /api/v2/send-otp` | HTTP 200 + top-level `success === true` (boolean) |
| Verify OTP | `POST /api/v2/verify-otp` | HTTP 200 + `verified === true` **or** `status === true` |
| Balance (ops) | `GET /api/v2/balance` | HTTP 200 + `success` / `data.balance` |

Headers: `X-Authorization`, `Content-Type: application/json`, `Accept: application/json`.

Send body (SMS):

```json
{ "method": "sms", "phone": "+9665XXXXXXXX", "template_id": 12 }
```

Verify body:

```json
{ "phone": "+9665XXXXXXXX", "otp": "123456" }
```

**Invalid OTP:** Authentica returns HTTP **422** with `{ "status": false, "message": "..." }`.
The adapter maps this to `invalid_code` → JNBK `PHONE_VERIFICATION_INVALID_CODE` (422).

**Missing/wrong API key:** HTTP **401** → adapter `provider_configuration_error` →
JNBK currently surfaces `PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR` (503) on SEND.
Check balance first if SEND fails with protocol error.

HTTP 200 bodies may omit `Content-Type: application/json`; the adapter still parses
bounded JSON from missing/`text/plain` types. `text/html` is rejected.

## JNBK API routes

| Method | Path | Auth |
| --- | --- | --- |
| `GET` | `/api/v1/account/phone-verification` | Auth0 session + account |
| `POST` | `/api/v1/account/phone-verification/send` | + CSRF + `Idempotency-Key` |
| `POST` | `/api/v1/account/phone-verification/verify` | + CSRF |

Send JSON: `{ "phone": "05XXXXXXXX" | "+9665XXXXXXXX" | ... }`

Verify JSON: `{ "challengeId": "<id>", "code": "<otp>" }`

Phone normalization accepts only Saudi mobile ASCII forms; server produces
`+9665XXXXXXXX`.

## Local development workflow

1. Start from `myapp/`: `npm run dev` (port 3000, loads `.env.local`).
2. Sign in via normal Auth0 (`/auth/login?returnTo=/en`).
3. Exercise routes via:
   - **Owner UI** (future product surfaces), or
   - **Ops CLI** (below), or
   - Authenticated browser DevTools against the API routes with CSRF cookie/header.

Dev auth checkpoint (no PII in response when used correctly):

- `GET /api/internal/dev/auth-proof` — requires `APP_ENV=development` and
  `JNBK_DEV_AUTH_PROOF_ENABLED=true`.

### Ops / CLI proofs (no temporary proof page)

| Tool | Purpose |
| --- | --- |
| `scripts/ops/authentica-phone-live-proof.ts` | Interactive P1C-style SEND/VERIFY through application layer |
| `scripts/authentica-phone-live-proof-cli.cjs` | CLI wrapper |
| `scripts/db/phone-verification-indexes.mjs` | Index tooling |

Live Authentica flag: `--live-authentica` (development DB `jnbk_v2_dev` only).

Direct Authentica balance check (ops scripts in repo history) uses
`GET /api/v2/balance`.

## Mongo collections (development)

| Collection | Role |
| --- | --- |
| `phone_verification_challenges` | Active/terminal challenges |
| `phone_verification_evidence` | Verified phone evidence (current) |
| `unsafe_command_idempotency` | Send idempotency receipts |
| `audit_events` | `account.phone_verification.*` audit trail |

Safe post-verify checks (no plaintext phone/OTP):

```bash
node scripts/db/phone-verification-indexes.mjs   # if indexes needed
```

Inspect latest attempt patterns via application audit reason codes:
`SEND_CONFIRMED`, `PROVIDER_PROTOCOL_ERROR`, `PROVIDER_VALIDATION_REJECTED`,
`INVALID_CODE`, etc.

After successful verify:

- Evidence: `status = CURRENT` for purpose `ACCOUNT_PRIMARY_PHONE`
- Challenge: terminal `status = VERIFIED` / consumed path
- OTP is **not** stored in Mongo

## Public navbar / auth readiness (P1G)

Stale Auth0 sessions must not show “Sign-in is temporarily unavailable” in the
public header. Unmapped principal + login enabled → guest (`Sign in`). Internal
availability copy is not rendered in the public navbar (`viewer-action.tsx`).

## Common failures

| Symptom | Likely cause | Action |
| --- | --- | --- |
| SEND 503 `PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR` | Bad/truncated `AUTHENTICA_API_KEY` in env | Fix `\$` escaping; restart dev; probe balance |
| SEND 503 protocol error (HTTP 200 parse) | Authentica body missing `success: true` | Check adapter diagnostics in development responses |
| VERIFY 422 `PHONE_VERIFICATION_PROVIDER_REJECTED` | Adapter mapped wrong OTP before P1G fix | Retry after restart; expect `INVALID_CODE` now |
| VERIFY 422 `INVALID_CODE` | Wrong/expired OTP or OTP from a different send | Use only OTP from the latest SEND; 5 attempts/challenge |
| Live-proof preflight failure | Wrong flag, environment, database, or configuration | Use the permanent operator proof only in the guarded development lane |
| SMS received but verify fails | OTP from earlier manual/script send | Only latest JNBK SEND OTP is valid |

Challenge TTL is short (about five minutes). Do not blind-resend while a
challenge is `PENDING` or outcome-uncertain; wait for expiry or terminal state.

## Tests

Focused phone suite:

```bash
npx vitest run tests/unit/account/phone/ --pool=forks --maxWorkers=1
```

Gates: `npm run typecheck`, `npm run build`, phone application tests.

## Related docs

- [Authentica integration plan](./authentica-integration-plan.md)
- [Error code registry](../04-contracts/error-code-registry.md)
- Agent run: Authentica phone runtime
- Agent run: P1.1 phone Settings dialog
- [Authentica source evidence](../09-operations/authentica-source-evidence.md)

## Explicitly out of P1 scope

- Provider onboarding activation gates
- Service publication / gig publish
- Shop / payments / settlement
- Production deploy (code is ready for review; deploy is a separate step)

## Permanent P1 final correction — 2026-08-22

This section is authoritative for the current P1 state. Earlier P1B/P1C/P1F
preparation statements remain historical chronology and are superseded where
they describe readiness before the owner proof.

| Evidence item | Current truth |
| --- | --- |
| Real production JNBK SEND | `PROVEN` |
| Real SMS received | `PROVEN` |
| Real JNBK VERIFY | `PROVEN` |
| Final public phone-verification status | `VERIFIED` |
| Stored phone-verification evidence status | `CURRENT` (`VERIFIED` is the challenge/account status) |
| Temporary public proof page | `REMOVED` |
| Permanent operator proof | `scripts/ops/authentica-phone-live-proof.ts` via `npm run ops:authentica-phone-proof -- --live-authentica` |
| Next provider vertical phase | `P2 — versioned Provider Agreement acceptance` |

This final-review repair run made no Authentica network call, sent no SMS, and
performed no OTP verification. It is local source, test, and documentation
repair only. Do not use the removed public proof URL.

### Environment representation

The application and the permanent operator CLI both use the Next.js
`@next/env` `loadEnvConfig` semantics. There is no second dotenv parser.

| Secret location | Required representation |
| --- | --- |
| `.env*` file | Escape every bcrypt dollar for dotenv expansion, for example `AUTHENTICA_API_KEY=\$2y\$10\$...` |
| Direct platform/process secret | Store the actual unescaped bcrypt value, for example `$2y$10$...`; do not copy `.env` backslashes |

Neither representation is printed by the operator proof.

### Current numeric policies

The source of truth is `lib/security/rate-limit/policies.ts`; these are fixed
windows and all applicable buckets are evaluated.

| Operation | Bucket | Limit |
| --- | --- | --- |
| SEND | principal | 3 / 15 minutes |
| SEND | principal daily | 8 / 24 hours |
| SEND | network | 20 / 60 minutes |
| SEND | target phone digest | 3 / 60 minutes |
| SEND | target phone digest daily | 8 / 24 hours |
| SEND | credential | 3 / 10 minutes |
| SEND | global | 1,000 / 60 seconds |
| VERIFY | principal | 10 / 10 minutes |
| VERIFY | network | 60 / 10 minutes |
| VERIFY | target phone digest | 5 / 10 minutes |
| VERIFY | credential | 10 / 10 minutes |
| VERIFY | global | 1,000 / 60 seconds |

The challenge validity and resend window is 300 seconds; challenge retention is
24 hours after the first terminal condition or expiry, and the provider HTTP
deadline is 8 seconds. The provider was not called during this repair run.

## P1.1 Settings UI and reusable dialog

P1.1 is a production UI + integration pass over the closed P1 backend. Account
phone verification remains the only persisted authority. This pass does not
implement Provider Agreement (P2), Service publication, Listing publication,
checkout, or buyer onboarding.

### Production UI locations

| Surface | Path |
| --- | --- |
| Canonical Settings hub | `app/[locale]/(workspace)/dashboard/settings/page.tsx` → `/[locale]/dashboard/settings` |
| Account security Settings | `app/[locale]/(workspace)/dashboard/settings/security/page.tsx` → `/[locale]/dashboard/settings/security` |
| Phone Settings section | `components/jnbk/account/account-phone-verification-section.tsx` |
| Reusable dialog | `components/jnbk/account/phone-verification-dialog.tsx` |
| Feature controller | `hooks/use-phone-verification.ts` |
| Browser API + DTO parser | `lib/account/phone-verification/browser.ts` |

`reason` on `PhoneVerificationDialog` is presentation context only. P1.1 wires
`reason="account_security"` exclusively. It never grants domain authority.

### shadcn components used

Dialog, Field, Input, Input OTP, Button, Badge, Alert, Spinner, Skeleton,
Separator (via Field), and the installed Sonner toaster. No custom modal, OTP
grid, badge, or alert was built. GET pending does not expose `challengeId`, so
Settings does not fake “Continue verification” after close/reload.

### Future Service / Listing publish invocation contract (not implemented)

```text
User clicks Publish
  → server publication preflight
  → PHONE_VERIFICATION_REQUIRED
  → open PhoneVerificationDialog (reason is presentation-only)
  → verification succeeds (canonical GET status = VERIFIED)
  → refresh server publication preflight
  → user explicitly clicks Publish again
```

OTP success never auto-publishes. Listing publish will later use the same
contract. Neither flow is wired in P1.1.

### Future express checkout decision (not implemented)

Every enabled JNBK/Auth0 account can buy/hire without separate buyer
onboarding. Logged-out Buy Now / checkout:

```text
Buy Now
  → compact existing Auth0 sign-in/sign-up
  → enabled JNBK account
  → return to original checkout intent
  → PhoneVerificationDialog if account phone is not verified
  → continue checkout
  → payment still requires explicit user action
```

No anonymous guest order. No phone-only JNBK account. Auth0 remains
authentication/account identity. Authentica remains phone-control trust
evidence.

Verified account phone and shipping-recipient contact phone are distinct.
Future checkout may prefill recipient phone from the verified account phone
but must not store them as one authority.

Related P1.1 run note:
P1.1 phone Settings dialog.
