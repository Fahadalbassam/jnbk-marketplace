---
title: "Authentica OTP Integration Plan"
status: "P1 FINAL PHONE VERIFICATION PROVEN"
owner: "Engineering / Security / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-22"
---

# Authentica OTP integration plan

## Boundary

P1B adds the config-gated production Authentica HTTP adapter behind the
provider-neutral account-level runtime and owner-only API route family. The
official positive contract is now locked: SMS send uses `POST
/api/v2/send-otp` with `method`, canonical phone, and optional approved numeric
`template_id`; verification uses `POST /api/v2/verify-otp` with the same phone
and OTP. Both use JSON and server-side `X-Authorization`. Only exact structural
booleans (`success === true` for send and `verified === true` or `status === true`
for verify) establish success. The provider does not supply a documented
challenge ID, so the JNBK
challenge ID remains internal.

Negative provider bodies, provider TTL/idempotency/correlation, and sandbox
behavior remain undocumented. The adapter consequently never parses message
text, never invents those semantics, and fails closed. The P1B implementation
checkpoint recorded no real Authentica call or OTP send; that historical
checkpoint is superseded by the completed owner proof below. No provider
configuration mutation, publication, or capability grant was made. Phone
verification is not authentication by itself, does not replace
Auth0, does not auto-link an identity, and does not grant
seller/provider/Admin/beneficiary capability.

- [Authentica phone P1 runbook](./authentica-phone-p1-runbook.md) — operations,
  env key escaping, E2E verification record, troubleshooting

The initial Saudi contract accepts only the exact ASCII forms `05XXXXXXXX`,
`5XXXXXXXX`, `9665XXXXXXXX`, and `+9665XXXXXXXX`, then produces the canonical
E.164 value `+9665XXXXXXXX`. It rejects punctuation, spaces, extensions,
multiple numbers, international-prefix variants, letters, Unicode digits, and
confusables rather than guessing. The canonical value is encrypted at rest;
unique and rate-limit lookups use a versioned keyed digest. Logs/events expose
only opaque IDs, digests/pseudonyms, and the minimum masked phone.

Normalization must reject impossible, premium/service, malformed, excessively
long, or policy-disallowed numbers. Client normalization is a usability hint,
never validation truth.

## Purpose-bound challenge

The only active purpose is `ACCOUNT_PRIMARY_PHONE`. Recovery, linking,
beneficiary changes, seller/provider high-risk actions, and future purposes
require separately reviewed finite contracts.

The durable challenge binds challenge ID, internal user, purpose, keyed phone
digest/version, encrypted phone, masked phone, SMS channel, web-session or
mobile-device-session digest, status, creation/expiry/resend timestamps,
attempts, terminal timestamps, optional provider-reference digest, purge
assistance, and CAS version. Status includes dispatch/pending/verifying,
outcome-uncertain, verified, expired, exhausted, superseded, and cancelled
states. Outcome-uncertain challenges remain active and cannot trigger a blind
resend. Because the proven provider verify request is phone-plus-OTP rather
than JNBK challenge ID, active/uncertain challenges are also globally
serialized by exact phone digest and purpose. Another user or credential cannot
open a competing same-phone challenge before local expiry.

The OTP secret/code is never stored by JNBK. Provider evidence is bound to
`challengeId`, `ACCOUNT_PRIMARY_PHONE`, internal user, exact phone digest,
session/device credential digest, evidence version, verification time, source,
and supersession/revocation state. Evidence for one purpose cannot satisfy
another. Replacement evidence supersedes the old current proof only after the
replacement phone verifies.

## Attempts, resend, and expiry

- Expiry uses server time and is short/bounded.
- Verification consumes the challenge atomically; replay returns a generic
  terminal result without performing the gated action again.
- Structurally false or HTTP 400/422 verification responses are an unclassified
  definitive rejection. Each consumes one monotonic local attempt without
  claiming invalid-code or provider-expiry semantics. Attempt five locks the
  challenge.
- Outcome B does not resend the same phone while a challenge is unexpired,
  because provider invalidation/version semantics are unproven. `resendAfter`
  equals local expiry and is not a promise that the provider will accept a
  resend. A future provider-contract revision may add a shorter cooldown only
  after source proof.
- Creating a new challenge cannot reset IP/user/phone/device/global budgets.
- Success does not erase abuse counters immediately.
- Exact production numbers are security configuration, not client input.

## Layered limits

Apply all applicable buckets:

| Dimension | Required behavior |
|---|---|
| IP/network | burst and rolling limits; proxy-aware trusted-hop extraction |
| internal userId | per-purpose send and verify budgets |
| phone digest | cross-account abuse limit without logging the phone |
| session/device | automation and replay resistance |
| purpose | tighter recovery/linking/high-risk budgets |
| global/provider | spend and outage circuit breaker |

Responses, latency classes, and UI copy must resist account/phone enumeration.
Turnstile and step-up may be additive risk gates; neither replaces rate limits.

## Verification evidence and authorization

A successful provider response produces, in the same durable authority
transaction, an append-only security event and bounded internal evidence:

```text
evidenceId, challengeId, ownerUserId, canonicalPhoneDigest,
phoneDigestVersion, purpose, verifiedAt, evidenceVersion, source,
credentialBindingDigest, status, providerReferenceDigest, version
```

The record excludes OTP, raw provider payload, and full phone. A domain service
consumes the evidence once within the same authorized/CAS-protected operation.
For seller/provider high-risk actions, the service still applies principal,
capability, ownership/participation, resource state, entitlement, and
risk/security gates.

## Recovery and linking

Phone possession alone never recovers or links an Auth0 identity. Recovery uses
an approved multi-signal policy and records a security event. Account linking
requires an authenticated principal, Auth0 reauthentication/step-up, proof of
the target identity, explicit confirmation, and fail-closed uniqueness checks.

## Test identity policy

Only `OWNER_TEST_PHONE` may name the controlled owner phone in documentation or
test configuration. Its value remains in an ignored local/approved sandbox
secret source. G3 closure adds a root `.gitignore` that ignores `.env.local` and
`.env.test.local`; values belong only in those ignored files.

The sandbox test plan covers send, resend cooldown, wrong attempts, lockout,
expiry, replay, purpose mismatch, phone mismatch, device/session mismatch,
provider timeout, duplicated provider result, rate-limit evasion, masking,
cleanup, and retention. It never runs against the production schema or database.

## Adapter and failure model

Application services call the provider-neutral `PhoneOtpProvider`; only the
narrow Authentica adapter knows provider request/response shapes. Runtime wiring
selects that adapter only when typed Authentica configuration is enabled and
valid; disabled or malformed configuration performs no provider I/O and fails
before a challenge or verify reservation is created. Automated tests inject a
scripted fake or mocked `fetch` and never call Authentica.

The adapter pins the official HTTPS origin and endpoint paths, rejects
redirects, sends one JSON POST with `X-Authorization`, retains one total
eight-second deadline through bounded response consumption, and performs no
automatic retry. Responses are capped at 4 KiB and parsed as strict JSON. Exact
false or HTTP 400/422 maps to generic validation rejection; 401/403 is a
provider configuration/protocol failure; 429 is provider rate limiting. HTTP
408/5xx, post-dispatch transport failure, and timeout are ambiguous because the
request crossed the provider dispatch boundary; only allowlisted connection
failures proved before dispatch map to unavailable. Malformed or unexpected
2xx responses are protocol errors. Provider message text, raw bodies,
undocumented fields, credentials, full phone, and OTP never enter logs,
persistence, audit, or browser DTOs. See the
[source registry](external-source-authority-registry.md) and
[sanitized Authentica evidence](../09-operations/authentica-source-evidence.md).

Provider credentials are required only when `AUTHENTICA_ENABLED=true`. The
canonical base variable is `AUTHENTICA_API_BASE_URL`; it must be exactly
`https://api.authentica.sa`. The optional `AUTHENTICA_TEMPLATE_SMS_OTP` is sent
only when explicitly configured as a positive safe integer. No sandbox origin
or development bypass is inferred.

## P1 runtime checkpoint — 2026-08-21

- Owner-only routes are `GET /api/v1/account/phone-verification`,
  `POST /api/v1/account/phone-verification/send`, and
  `POST /api/v1/account/phone-verification/verify`.
- Canonical truth is the exact current account-owned evidence record bound to
  `ACCOUNT_PRIMARY_PHONE` and the keyed normalized-phone digest. Services,
  Listings, profiles, and orders receive no copied verification boolean.
- The reusable server authority is
  `isAccountPhoneVerifiedForCurrentPhone`; later publication preflight must
  call this account authority and refresh it after modal verification.
- Challenges use encrypted canonical phone, keyed fingerprints, CAS/versioned
  transitions, credential-bound verification, five attempts, a 300-second
  validity/resend window, and purge 24 hours after the first terminal condition
  or expiry. No OTP or OTP-derived value is persisted.
- Persistent send limits are account `3/15m` and `8/24h`, phone `3/60m` and
  `8/24h`, network `20/60m`, plus the existing credential/global controls.
  Required limiter or audit failure fails the mutation closed.
- An already-verified identical phone is idempotent. A different phone fails
  closed with `PHONE_CHANGE_REQUIRES_STEP_UP`; no authoritative successful
  step-up lane exists in P1, and sending never clears prior evidence.
- Append-only audit has closed, PII-free send, verify, lock, rate-denial, and
  phone-change variants. Public DTOs expose only bounded status, masks, owner
  challenge timing/identity where required, and stable safe errors.
- The index tool is development-only and explicitly scoped to either phone
  challenges or phone evidence. It is additive, conflict-refusing, no-drop,
  and performs no document writes. On `jnbk_v2_dev`, all six challenge and all
  five evidence indexes are exact; both scopes were idempotent on second apply.
- Runtime wiring uses the real HTTP adapter when valid configuration is
  explicitly enabled. At the P1B checkpoint, the inspected local configuration
  was disabled, pointed only to the official production origin, and proved no
  sandbox mode, account SMS authorization, or available credits. No real SMS,
  production index mutation, provider activation, or deployment occurred at
  that checkpoint; the final owner proof is reconciled below.
- The P1B independent final security review is `PASS` with no confirmed
  Critical, High, Medium, or Low defects. Its final gate results and complete
  suite count are recorded in the dated P1 run note.

## Activation and rollback

Activation requires configuration validation, a fake-adapter test suite,
bounded sandbox proof, redaction review, cost/global limits, on-call alerts,
provider terms/privacy review, retention approval, and owner approval. Rollback
sets `AUTHENTICA_ENABLED=false`, stops new challenges, and preserves audit and
already-issued challenge terminalization without a data rewrite.

## Permanent P1 final correction — 2026-08-22

The earlier P1B implementation checkpoint stating that no real provider call or
SMS had occurred is retained as historical chronology. It is superseded by the
owner's completed production proof and the current truth below.

| Evidence item | Current truth |
| --- | --- |
| Real production JNBK SEND | `PROVEN` |
| Real SMS received | `PROVEN` |
| Real JNBK VERIFY | `PROVEN` |
| Final public phone-verification status | `VERIFIED` |
| Stored phone-verification evidence status | `CURRENT` (`VERIFIED` is the challenge/account status) |
| Temporary public proof page | `REMOVED`; do not use its former URL |
| Permanent operator proof | `scripts/ops/authentica-phone-live-proof.ts` via `npm run ops:authentica-phone-proof -- --live-authentica` |
| Next provider vertical phase | `P2 — versioned Provider Agreement acceptance` |

The current final-review repair itself made no Authentica network call, sent no
SMS, and performed no OTP verification. It changed only local source, tests,
and documentation.

### Environment secret representation

The Next.js application and the permanent operator CLI both use
`@next/env` `loadEnvConfig`; the CLI no longer maintains a second dotenv parser.

| Secret location | Required representation |
| --- | --- |
| `.env*` file | Escape every bcrypt dollar for dotenv expansion, for example `AUTHENTICA_API_KEY=\$2y\$10\$...` |
| Direct platform/process secret | Store the actual unescaped bcrypt value, for example `$2y$10$...`; do not copy `.env` backslashes |

### Current numeric policies

The authoritative source is `lib/security/rate-limit/policies.ts`. These are
fixed windows, and every applicable bucket is evaluated.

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

The challenge validity and resend window is 300 seconds, challenge retention is
24 hours after the first terminal condition or expiry, and the provider HTTP
deadline is 8 seconds.
