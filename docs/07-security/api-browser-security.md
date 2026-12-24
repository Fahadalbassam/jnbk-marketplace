---
title: "API and Browser Security"
status: "SPECIFIED — NOT APPROVED"
owner: "Security / Web Platform"
applies_to: "web and API"
canonical: true
last_reviewed: "2026-07-24"
---

# API and browser security

Peer checkout/payment/refund/payout and integrated peer-shipping routes are historical and must be absent or fail closed. API inventory, deprecation, host/origin, schema, rate, and provider controls remain mandatory so an orphan route cannot revive them. External payment/delivery widgets are unverified participant content; later JNBK-owned monetization is a separate, purpose-bound provider domain.

## Request boundary

1. Cloudflare and nginx normalize scheme/host/client-IP headers under an explicit trusted-proxy contract.
2. The application rejects unknown public/admin hosts and malformed/duplicate security-sensitive headers.
3. Request IDs are generated/validated and propagated without accepting attacker-controlled log syntax.
4. Body size and content type are checked before parse; strict schemas reject unknown keys.
5. Authentication, origin/CSRF, authorization/state, abuse, idempotency, and audit policies execute before mutation/side effects.

### Next.js application proxy (JNBK v2)

JNBK uses Next.js 16 root `proxy.ts` as the sole request-boundary file. Do not
introduce `middleware.ts`. Execution order is fixed: Auth0 `/auth/*` handling
first; API, `/_next/*`, and public static asset bypasses; locale negotiation for
`/en` and `/ar` only; then normal rendering. Incoming `x-jnbk-locale` is
untrusted and overwritten from the route allowlist. See
[ADR-0002](../06-engineering/architecture-decisions/ADR-0002-nextjs-proxy-request-boundary.md).

### Browser mutation guard (PR-REQUEST-GUARDS — implemented 2026-08-04)

Cookie-authenticated unsafe methods on adopting routes must call
`runBrowserCookieMutationGuard` before business logic. The guard enforces:

1. Authenticated internal principal (existing account context).
2. Exact target host allowlist (`APP_ORIGIN`, optional `ADMIN_HOST`, local dev origins).
3. Exact source `Origin` (strict `Referer` fallback when Origin absent).
4. Rejection of `Sec-Fetch-Site: cross-site`.
5. Session-bound CSRF via `X-JNBK-CSRF` (issue: `GET /api/v1/security/csrf`).
6. Strict bounded JSON (`parseStrictJsonObjectFromText` / `readAndParseStrictJsonObject`).
7. Independent rate-limit dimensions (principal, network, action) with Mongo adapter in production.

Production browser mutations fail closed when trusted proxy is not configured or the
rate-limit backend is unavailable. `proxy.ts` remains auth/locale only — not a substitute.

See `docs/07-security/request-guard-inventory.md` and `request-guards-owasp-mapping.md`.

## Browser protections

| Control | Requirement |
|---|---|
| CSRF | Cookie-authenticated unsafe methods require same-origin verification plus a CSRF mechanism appropriate to the framework. Provider callbacks use their own sender authentication and narrow routes, not a global exemption. |
| Origin | Parse exact allowed origins; reject missing/opaque/cross-site origins when policy requires; never use substring matching. |
| Host | Admin API/UI only on configured admin host after trusted-proxy normalization. Reject spoofed forwarded hosts and public-host admin paths. |
| CSP | Per-response nonce where required; strict `script-src`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors`, controlled connect/img/media/form targets; report then enforce with reviewed exceptions. |
| Headers | HSTS at edge, nosniff, referrer policy, permissions policy, frame protection via CSP, cache-control for private responses, safe download disposition. |
| CORS | Browser APIs are same-origin by default; any cross-origin browser client uses an exact reviewed origin allowlist and never wildcard credentials. Native apps do not obtain trust through CORS or a forged `Origin`; they use bearer/device authentication and the same server authorization rules. |
| Cookies | Secure, HttpOnly, minimal domain/path, explicit SameSite, rotation and expiry. |

## Input and data safety

- Define schemas for params, query, headers, and body: normalization, Unicode limits, enums, decimal/currency precision, timestamps, pagination caps, arrays, file metadata, and unknown-key rejection.
- Map accepted fields explicitly to command objects. Never spread request JSON into models or MongoDB updates.
- No client-provided MongoDB operators, dotted keys, prototype keys, raw regex, sort paths, projection paths, or aggregation fragments.
- Escape/parameterize search and cap regex complexity. Apply timeouts and indexes to expensive discovery queries.
- Purpose-built DTOs exclude password/credential data, internal roles/risk flags, raw provider payloads, private contact/address data, object keys, and MongoDB internals.

## XSS, URL, redirect, and SSRF

- Render user text as text. Reviewed rich text uses an allowlist sanitizer on the server and client; reject scripts, event handlers, unsafe URLs, SVG/MathML surprises, CSS injection, and bidi-control abuse where relevant.
- External links use validated `https` schemes and safe `rel`; internal redirects accept only normalized same-origin paths, never protocol-relative/backslash/control-character variants.
- Server fetch/import accepts only approved schemes/ports/hosts, resolves and rechecks IPs, blocks loopback/private/link-local/metadata ranges for IPv4/IPv6, limits redirects/bytes/time, and defends against DNS rebinding.
- Media delivery sets safe content types and disposition; untrusted active content is never served inline from the application origin.

## Errors, caching, and logs

Use stable error codes without stack traces, provider secrets, existence or authorization detail. Private/auth/admin/JNBK-owned-payment responses use `no-store` where needed and correct `Vary`. Logs are structured and redact authorization/cookies/tokens/OTPs/secrets/PII/provider payloads; security events retain request/actor/resource correlation without sensitive content.

## API lifecycle and outbound providers

- Maintain an inventory of every public, authenticated, admin, webhook, cron/job, upload, and Socket.IO contract with owner, version, authentication mode, data classification, consumers, rollout status, and deprecation/removal date.
- Breaking behavior requires a versioned contract and measured migration window. Deprecated routes remain explicitly authorized, monitored, rate limited, and tested until removal; aliases do not silently outlive their owner.
- Outbound provider calls use explicit host/scheme/port allowlists, narrow credentials, strict request/response schemas, byte limits, connect/read/total timeouts, bounded retries with jitter only where safe, idempotency, and circuit breakers or degraded-mode policy.
- Redirects are disabled unless required and revalidated at every hop. Provider errors and payloads are mapped to safe internal codes and redacted summaries; raw provider data is not returned to clients or written to general logs.
- Provider callback and polling contracts define sender authentication, replay window, reconciliation, availability behavior, privacy/retention, and exit/rotation procedure before activation.

### Contract-family inventory

Unknown routes are forbidden. This is the specification-level inventory; G3 must expand each family into exact route/event schemas before implementation authorization.

| Family | Owner | Authentication mode | Version / consumers | Data class | Deprecation | Activation |
|---|---|---|---|---|---|---|
| public discovery/profile/listing/service reads | Product/API | anonymous plus eligibility projection | `/api/v2`; web/mobile | `PUBLIC` with internal fields excluded | owner/date required before replacement | `SPECIFIED_NOT_ACTIVE` |
| authenticated user/profile/preferences/saves/notifications | Identity/Product | JNBK web session or mobile bearer/device session | `/api/v2`; web/mobile | `CONFIDENTIAL` | owner/date required before replacement | `SPECIFIED_NOT_ACTIVE` |
| Shop listing/save/message/external-deal/report actions | Shop/API | session/device principal plus per-row owner/participant policy | `/api/v2`; web/mobile/admin-safe projections | `CONFIDENTIAL` / `RESTRICTED` | owner/date required before replacement | `SPECIFIED_NOT_ACTIVE` |
| Services brief/proposal/message/external-engagement/report actions | Services/API | session/device principal plus per-row owner/participant policy | `/api/v2`; web/mobile/admin-safe projections | `CONFIDENTIAL` / `RESTRICTED` | owner/date required before replacement | `SPECIFIED_NOT_ACTIVE`; no managed-money variant |
| historical peer cart/checkout/order payment/refund/payout/shipping mutations | Migration/Security | no end-user or admin principal is authorized | deprecated inventory only | `RESTRICTED` historical data | removal owner/date and route-alias inventory required | `HISTORICAL_NOT_ACTIVE`; absent or fail closed |
| admin/support/JNBK-finance/security commands | Admin/Security | admin host + CF Access + Auth0 + scoped JNBK role + step-up | `/api/v2/admin`; admin web only unless separately approved | `RESTRICTED` | owner/date required before replacement | active trust/safety scope `SPECIFIED_NOT_ACTIVE`; monetization `DEFERRED_PENDING_SPECIFICATION`; no peer-money mutation |
| Auth0 and recovery callbacks | Identity/Security | OIDC transaction/provider sender proof | candidate v2 callbacks; web/mobile | `RESTRICTED` | no alias without migration owner/date | `SPECIFIED_NOT_ACTIVE` |
| Socket.IO connection/room/events | Messaging/API | browser origin or native device bearer plus socket ticket; participant policy | versioned event registry; web/mobile | `CONFIDENTIAL` / `RESTRICTED` | event owner/date and compatibility window required | `SPECIFIED_NOT_ACTIVE` |
| uploads/scan callbacks/delivery | Upload/Security | user purpose grant, scanner sender proof, or authorized delivery principal | `/api/v2`; web/mobile/admin/provider worker | `PUBLIC` to `RESTRICTED` by purpose | owner/date required before replacement | `SPECIFIED_NOT_ACTIVE` |
| JNBK-owned payment callbacks and reconciliation | Payments/Finance/Security | provider-specific sender proof plus purpose-bound reconciliation principal | versioned adapter; server/provider | `CONFIDENTIAL` / `RESTRICTED` | provider exit and overlap plan required | `DEFERRED_PENDING_SPECIFICATION`; reject peer-deal purpose |
| meeting and other approved non-financial provider callbacks | Domain/Integrations | provider-specific sender proof plus reconciliation principal | versioned adapter; server/provider | `CONFIDENTIAL` / `RESTRICTED` | provider exit and overlap plan required | `TARGET_SELECTED_NOT_ACTIVATED` |
| cron, queues, retention, reconciliation, recovery jobs | Operations/Domain | dedicated least-privilege service principal | versioned job registry; server only | `INTERNAL` to `RESTRICTED` | owner/date/run-ledger migration required | `SPECIFIED_NOT_ACTIVE` |

### Outbound integration inventory

| Integration | Egress purpose | Schema/timeout/circuit owner | Credential/data boundary | Activation |
|---|---|---|---|---|
| Auth0 | OIDC/identity administration where approved | Identity/Security | issuer/audience/client secrets; minimum identity data | `TARGET_SELECTED_NOT_ACTIVATED` |
| Authentica | phone verification candidate | Identity/Security | purpose-bound phone/challenge data | `BLOCKED_BY_OD-015` |
| Resend | transactional application email | Messaging/Operations | template DTO; minimum recipient/content | `TARGET_SELECTED_NOT_ACTIVATED` |
| Microsoft 365 | human business mailbox/replies | Operations | approved business correspondence only | `TARGET_SELECTED_NOT_ACTIVATED` |
| Cloudmersive | upload scanning/governance | Upload/Security | quarantined object or bounded bytes; no public delivery | `TARGET_SELECTED_NOT_ACTIVATED` |
| SmartShip | historical peer quotes/shipments/tracking only | Migration/Security | no active egress; retain secret/config/route removal inventory and fail-closed historical-event handling only if required | `HISTORICAL_NOT_ACTIVE` |
| NeoLeap / Al Rajhi | future JNBK-owned boosts, featured placement, advertising credits, or subscriptions only | Payments/Finance/Security | bound JNBK product/purpose/purchaser/attempt/amount/currency/reference; never raw instruments in JNBK | `DEFERRED_PENDING_SPECIFICATION`; peer purpose rejected |
| Zoom | approved participant calls/meetings | Services/Integrations | minimum participant/schedule/token metadata | `TARGET_SELECTED_NOT_ACTIVATED` |

## Required tests

CSRF with missing/foreign/null browser origin; native requests without `Origin` but with valid/invalid device bearer credentials; native attempts to spoof an allowlisted browser origin; host and forwarded-host spoofing; CSP/header browser smoke; unsafe redirect encodings; stored/reflected/DOM XSS; sanitizer bypass; external payment-link unsafe scheme/lookalike/redirect/obfuscation and missing `Not verified by JNBK` copy; mass assignment; `$`/`.`/prototype/operator injection; regex DoS; oversized/deep JSON; SSRF IPv4/IPv6/DNS rebinding/redirect; CORS preflight and credential misuse; undocumented/deprecated route and version-confusion regression; historical peer-commerce route unexpectedly succeeds; provider response-schema/TLS drift, connect/read/total timeout, unsafe retry and circuit-breaker behavior; peer-purpose event reaches a JNBK-owned payment handler; DTO leakage; error/log leakage; cache mix-up; and request-ID injection.
