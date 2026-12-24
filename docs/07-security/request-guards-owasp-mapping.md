---
title: "Request Guards OWASP Mapping"
status: "PR-REQUEST-GUARDS FOUNDATION"
owner: "Security"
applies_to: "web API request boundary"
canonical: true
last_reviewed: "2026-08-04"
---

# Request guards OWASP mapping

## Scope statement

PR-REQUEST-GUARDS closes the **shared browser-cookie unsafe request boundary**
only. It does **not** close BOLA, provider webhook security, mobile bearer auth,
admin Access enforcement, payment commands, or route-by-route adoption.

## ASVS 5.0.0

| Field | Value |
|---|---|
| Version | 5.0.0 |
| Target | Level 2 baseline for shared web/API request boundary |
| Future L3 surfaces | payment commands, refunds, settlement beneficiary changes, seller/provider transfers, sensitive admin operations |

### Applicable sections (Level 2)

| Area | Implemented | Partial | Route responsibility |
|---|---|---|---|
| Input validation | strict JSON bounds | per-route Zod | unknown-field rejection in command schemas |
| HTTP security | host/origin/CSRF/method | CSP/headers at edge | CSP remains edge/layout |
| Session management | CSRF bound to Auth0 session subject + issued time | rotation on privilege change | session revocation routes |
| Access control | fail-closed guard deps | domain authz | ownership/capability/state |
| Error handling | stable codes, no stack/body leak | — | domain errors |
| Logging | bounded security events | alerting wiring | audit for mutations |

Exact ASVS 5.0.0 requirement IDs are recorded only when verified against the
stable artifact; this lane references sections, not unverified IDs.

## OWASP Top 10:2025 mapping

| Risk | This lane | Residual |
|---|---|---|
| A01 Broken Access Control | origin/CSRF boundary only | BOLA/ownership per route |
| A02 Security Misconfiguration | trusted host/proxy config, fail-closed limiter | edge CSP/WAF |
| A05 Injection | strict JSON + forbidden keys | Mongo query construction in repos |
| A06 Insecure Design | composable guard, separate dimensions | domain policy |
| A07 Authentication Failures | guard requires authenticated context | step-up/mobile |
| A09 Logging failures | security-event sink | SIEM alert rules |
| A10 Exceptional conditions | fail-closed on guard/limiter errors | domain uncertainty |

## OWASP API Security Top 10:2023 mapping

| Risk | This lane | Residual |
|---|---|---|
| API1 BOLA | not solved | route + repo predicates |
| API2 Broken authentication | session required for browser profile | mobile bearer |
| API3 Broken property auth | strict JSON blocks operator keys | schema allowlists |
| API4 Unrestricted consumption | multi-key rate limits | per-action policies |
| API5 Broken function auth | profile separation | capability evaluator |
| API6 Sensitive business flows | CSRF + origin on mutations | domain state gates |
| API7 SSRF | not in scope | URL-taking routes later |
| API8 Misconfiguration | host/origin exact allowlist | deployment proof |
| API9 Inventory | request-guard-inventory.md | full API inventory G3 |
| API10 Unsafe API consumption | bounded parser | outbound adapters |

## Cheat sheets used

| Cheat sheet | Applicability |
|---|---|
| CSRF Prevention | session-bound HMAC token, exact origin |
| REST Security | method allowlist, no override headers |
| Input Validation | strict JSON structural limits |
| NoSQL Security | `$`/`.`/prototype key rejection |
| Denial of Service | body/size/node limits + rate limits |
| Error Handling | generic client errors |
| Logging | redacted security events |
| HTTP Security Headers | referenced; not implemented in guard |
| SSRF Prevention | not applicable to this lane |

## Evidence

| Control | Tests |
|---|---|
| Trusted host/proxy | `tests/unit/security/trusted-host.test.ts` |
| Origin/Fetch Metadata | `tests/unit/security/origin-policy.test.ts` |
| CSRF | `tests/unit/security/csrf-token.test.ts`, `csrf-route.test.ts` |
| Strict JSON | `tests/unit/security/strict-json-object.test.ts` |
| Rate limit | `tests/unit/security/rate-limit.test.ts` |
| Composed guard | `tests/unit/security/browser-mutation-guard.test.ts` |
| Inventory contract | `tests/unit/security/request-guard-inventory.test.ts` |

## Residual risks

- Unmigrated account routes remain auth-only until adoption PRs.
- Production requires trusted-proxy configuration for browser mutations.
- Mongo rate-limit adapter needs disposable integration proof for concurrency (unit/memory covered; Atlas not used).
