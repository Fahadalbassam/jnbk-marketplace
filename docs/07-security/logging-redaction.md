---
title: "Logging and Redaction Security Contract"
status: "G3 CONTRACT - OWNER REVIEW"
owner: "Security / Privacy / Engineering"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Logging and redaction security contract

## Default rule

Telemetry is allowlist-based. If a field is not explicitly approved for the
event schema, it is omitted. Redaction after logging is not sufficient; values
must be minimized before an event object is created, then scanned/redacted again
at serialization and sink boundaries.

## Data classes

| Class | Examples | Telemetry rule |
|---|---|---|
| secret/credential | API key, password, cookie, token, OTP, private key, MongoDB URI credentials, signed URL query | never record |
| raw identity/PII | email, phone, name, address, Auth0 subject, IP, device fingerprint | omit; approved masked/pseudonymous form only |
| private content | message/body, offer terms, uploaded file/content, report narrative, provider payload | never record by default |
| sensitive security | recovery factor, risk signals, capability detail, admin reveal value | stable reason code only |
| internal identifier | `userId`, target ID, session/device ID | allowed only where operationally necessary and access-controlled |
| safe operational | request ID, route template, action, result, duration, error code, version | allowed |

No field becomes safe merely because it is hashed. Unsalted hashes of emails or
phones are reversible by enumeration. When correlation is necessary, use a
versioned keyed HMAC with a dedicated telemetry key, rotate it, and never expose
the digest to clients.

## Prohibited sources

Do not log:

- `Authorization`, `Cookie`, `Set-Cookie`, CSRF, socket ticket, webhook
  signature, or provider-auth headers;
- environment variables, config objects, connection strings, database command
  payloads, or exception objects that may contain them;
- Auth0 ID/access/refresh tokens, claims payloads, issuer+subject pair, OAuth
  `code`, `state`, `nonce`, PKCE verifier, or passkey/WebAuthn assertion data;
- OTP code, full phone/email, reset/verification link, or complete test
  identity;
- full URL/query when it may contain signed access, tokens, search text, or PII;
- request/response body, FormData, multipart boundary, object bytes, filename,
  EXIF, scan body, or signed R2 URL;
- message text, external payment information, document terms, moderation/report
  narrative, or admin notes;
- raw Resend, Authentica, Auth0, R2, Cloudmersive, Zoom, or NeoLeap payloads;
- stack/local variables in client-visible errors.

## Field transforms

| Input | Allowed representation |
|---|---|
| email | `userId`; when operationally essential, masked local/domain form |
| phone | keyed digest plus last two digits only when approved |
| IP | short-lived risk service input; logs use coarse network/risk result |
| Auth0 identity | internal `userId` plus keyed issuer/subject pseudonym |
| MongoDB ID | opaque target ID only for authorized operational events |
| object key | upload internal ID; never bucket/key/signed URL |
| provider response | provider name, status class, sanitized internal error code, reviewed correlation ID |
| free-form reason | allowlisted `reasonCode`; reject arbitrary text |
| URL | route template or approved origin/hostname category |
| error | canonical error code, retryability, component; no raw cause chain unless sanitized |

Masking must handle Unicode, Arabic/Latin digits, punycode/IDN hostnames,
encoded query values, multiline headers, nested objects, arrays, and circular
or getter-bearing objects without evaluating attacker-controlled getters.

## Test identity rule

Committed documentation and fixtures may contain only the aliases
`OWNER_TEST_EMAIL` and `OWNER_TEST_PHONE`. Their values belong in ignored local
configuration or an approved test secret store. Logs, traces, screenshots,
videos, browser artifacts, snapshots, provider dashboards, CI annotations, and
agent-run records must not contain the values.

G3 closure adds a root `.gitignore` that ignores `.env.local`, `.env.test.local`,
and `.env.production`. Their content was not read.

## Error boundaries

Every adapter maps errors to the
[canonical error registry](../04-contracts/error-code-registry.md) before they
cross a layer. Production client errors include only error code, safe message
key, request ID, retry guidance, and safe field pointers. Database/provider
errors, stack traces, collection/index names, query fragments, and
authorization predicates remain server-side and sanitized.

Authentication/authorization failures use uniform outward responses where
resource/account existence would leak. Internal logs distinguish reason codes
only for authorized operators.

## Access, export, and retention

- Sink access is role/capability based, time-bounded for support, and audited.
- Admin log search is itself rate-limited and audited; raw PII search is not a
  general capability.
- Exports are minimized, encrypted, expiring, watermarked where appropriate,
  and require a purpose/reason.
- Log, trace, metric, audit, and incident retention are separate configured
  classes; exact durations require owner/legal approval.
- Legal hold is scoped to identified evidence and preserves access audit.
- Development/test sinks never receive production telemetry.

## Verification gate

1. unit tests for every transform and nested/encoded adversarial input;
2. golden tests for HTTP, Auth0, MongoDB, Socket.IO, upload, email, OTP, admin,
   and provider errors;
3. client-bundle and source scans for unsafe logger calls;
4. canary secret/PII injection with sink assertion that no raw value arrives;
5. log-schema validation that rejects unknown fields and high-cardinality metric
   labels;
6. review of sampling so denied/security/audit evidence cannot be sampled away;
7. incident export and deletion/hold tests.

