---
title: "Authentica Source Evidence"
status: "W1-PHONE1 OUTCOME B - PROVIDER ACTIVATION BLOCKED"
owner: "Engineering / Security / Operations"
applies_to: "account primary phone verification"
canonical: false
last_reviewed: "2026-08-13"
---

# Authentica source evidence

This is a sanitized evidence record. It contains no portal secret, API key,
account identifier, customer phone, authenticated screenshot, or raw provider
payload. No Authentica API call or configuration change was made.

## Sources inspected

| Source title | Type | Reference | Version / commit | Access |
| --- | --- | --- | --- | --- |
| Authentica API Reference / OpenAPI | current official API contract | `https://docs.authentica.sa/`, `https://docs.authentica.sa/openapi.yaml` | OpenAPI `2.0.0` | public docs, 2026-08-13 |
| Authentica portal | provider account UI | `https://portal.authentica.sa/` | sign-in surface only | not authenticated; account/app SMS authorization unproven |
| AuthenticaSA/Authentica | official public repository | `https://github.com/AuthenticaSA/Authentica` | `da2b3da72812e7c8d4e760a8d634fdaeaf920297` | README and `docs/otp.md`, 2026-08-13 |
| Current JNBK identity/security/config contracts | current JNBK authority | `docs/04-contracts/**`, `docs/06-engineering/**`, `lib/config/**` | baseline `f7c0659e7636581b5d70fec934767c86be167e31` | local, 2026-08-13 |
| Frozen legacy JNBK Authentica implementation/tests | proven historical evidence | Git commit `21b1d60e2ab772cad7df429f9a192b22d7c7c3db` and related preserved refs | primary frozen legacy tree | Git object inspection only, 2026-08-13 |

## Proven current contract

- Base host: `https://api.authentica.sa`.
- Authentication header name: `X-Authorization`.
- Send: `POST /api/v2/send-otp` with JSON `method`, `phone`, and an optional
  integer `template_id`; documented channels are `sms`, `whatsapp`, and
  `email`; phone is E.164.
- Send success is recognized only by the exact documented positive field
  `success === true` in a successful response.
- Verify: `POST /api/v2/verify-otp` with phone and OTP for the selected phone
  channel.
- Verify success is recognized only by the current API reference's exact
  positive field `status === true` in a successful response.
- The public API reference documents an unauthorized response; provider text is
  never suitable for a JNBK client error.

These fields prove endpoint, secret-header, request-shape, phone-format, and
positive-success recognition. They do not authorize production use.

## Unknown or insufficient fields

The current sources do not sufficiently prove:

- the exact deterministic invalid-code response field/status/body;
- current JNBK provider-account and application authorization for SMS;
- provider OTP expiry, resend/cooldown, or attempt limits;
- provider rate limits or spend-budget behavior;
- provider challenge/reference identifiers;
- idempotency semantics for send or verify;
- timeout and outcome-uncertain reconciliation behavior;
- production versus sandbox differences;
- OTP-specific webhook/callback behavior; or
- OTP/provider data retention terms applicable to the JNBK account.

JNBK may own stricter local TTL, cooldown, attempts, budgets, bounded timeout,
and fail-closed uncertainty policy. It may not invent the invalid-code parser or
provider-account authorization.

## Conflicts

The current OpenAPI/API reference uses `status` as the verify-positive field.
Prose/examples in the official repository use `verified` in places. The current
API reference is the higher, newer exact contract; the discrepancy blocks
guessing a negative/invalid-code parser and must be resolved before an HTTP
adapter is implemented.

Legacy JNBK used the same base/header/endpoints and interpreted send
`success === true`, verify `status === true`, and invalid `status === false`.
That is useful T7 evidence, not proof that the current provider still promises
the negative shape. Legacy mutable booleans, mutable one-row challenges,
plaintext/local OTP implementations, raw-provider logging, and NextAuth route
ownership are rejected.

## Adopted W1-PHONE1 decision

The gate is Outcome B, provider-neutral foundation only:

- `AUTHENTICA_SEND_CONTRACT: PROVEN`
- `AUTHENTICA_VERIFY_CONTRACT: PROVEN`
- `AUTHENTICA_SUCCESS_SIGNAL: PROVEN`
- `AUTHENTICA_INVALID_CODE_SIGNAL: INSUFFICIENT`
- `AUTHENTICA_TIMEOUT_CLASSIFICATION: JNBK_POLICY_REQUIRED`
- `AUTHENTICA_SECRET_HEADER: PROVEN`
- `AUTHENTICA_PHONE_FORMAT: PROVEN`

No production Authentica HTTP adapter and no API routes are present. The
configuration remains disabled by default. Tests use a no-network scripted fake.

## Deferred runtime and activation proof

Before adapter implementation, Program Control must obtain a current official
answer or safely documented account-specific proof for the invalid-code shape
and confirm that the JNBK application is authorized for SMS. Before activation,
an approved sandbox run must prove success, deterministic rejection, timeout/
uncertain handling, redaction, rate/cost limits, retention/privacy terms, and
rollback while `AUTHENTICA_ENABLED=false` remains the default.
