---
title: "JNBK v2 Testing Strategy"
status: "W1.1R FORWARD-FIX VALIDATION ACTIVE — FRESH REVIEW REQUIRED"
owner: "Quality / Engineering / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-30"
---

# JNBK v2 testing strategy

## Quality model

Tests prove contract behavior at the lowest useful layer and then prove the
complete critical flows. A passing UI test cannot compensate for a missing
server authorization check, and a mocked provider test is not runtime/provider
proof.

Evidence levels:

1. static contract/schema test;
2. unit test with no network/database;
3. repository/integration test against isolated `jnbk_v2_test` fixtures;
4. browser/mobile contract test through public transports;
5. bounded provider sandbox proof;
6. production health/rollback evidence.

G5.2A added mocked Auth0 configuration, claim normalization, SDK boundary,
principal resolution, provisioning, and identity repository unit tests under
`tests/unit/auth/`. G5.2B2B1-S added initial-user policy, dev account-state reconciliation tool,
and `/auth/profile` denial tests under `tests/unit/auth/`. Reconciliation dry-run
and apply scripts: `npm run auth:dev-account-state:dry-run` and
`npm run auth:dev-account-state:apply`.

W1.1 adds focused Dashboard contracts for strict access failure modes,
server-filtered navigation, localized canonical metadata, every English and
Arabic account compatibility redirect, settlement fail-closed ordering,
56/256/48 shell geometry, hover/focus/pin synchronization, `lg` mobile
cutover, EN/AR Sheet direction and close-on-selection, profile CAS
success/conflict, and notification preference PATCH behavior.

W1.1R additionally requires the secret scanner to enumerate the Git index,
reject tracked archive formats by default, and inspect all tracked textual
artifacts, including documentation. Local tool folders and `tmp` are ignored by Git.

Forward-fix executable coverage also invokes the Dashboard layout and every
private leaf in guest and unavailable states, exercises the real Auth0 SDK
cookie reader for absent/expired/malformed/undecryptable sessions, verifies
mixed duplicate identity-link denial, runs all 13 account API handlers through
the shared sanitized `503` classifier, hydrates the SSR sidebar reservation,
and covers Sheet/Dialog focus, inertness, Escape, selection close, and focus
return. Metadata tests require absolute EN/AR canonicals and alternates plus
Dashboard `noindex,nofollow`. Retained HTTP/browser manifests contain only
paths, status/locations, DOM/head booleans, viewport/theme labels, and console
counts—never bodies, cookies, tokens, emails, claims, or raw IDs.

## Local-only validation (owner decision)

GitHub-hosted CI is **disabled** by owner decision. `.github/workflows/` must
remain without an active workflow until the owner explicitly restores CI.
All current validation runs locally on the developer machine:

`npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`,
`npm run check:markdown`, `npm run check:secrets`, `npm run check:env-examples`,
and `npm run check:db-contract`.

## Required commands

| Command contract | Purpose | Required in CI |
|---|---|---|
| `npm run lint` | framework/TypeScript/React lint rules | local only |
| `npm run typecheck` | no-emit strict type analysis | local only |
| `npm run test` | deterministic unit tests (`vitest run`) | local only |
| `npm run build` | production Next.js build | local only |
| `npm run check:markdown` | scoped Markdown lint for governance docs | local only |
| `npm run check:secrets` | tracked-file text scan and tracked-archive rejection | local only |
| `npm run check:env-examples` | required env example key validation | local only |
| `npm run check:db-contract` | MongoDB registry/index/planner mocked unit tests | local only |
| `npm run test:integration` | repositories, MongoDB contracts, adapters/fakes | deferred |
| `npm run security:dependencies` | lockfile-aware production/development dependency audit | yes |
| `npm run check:w1-1r-evidence` | Chromium EN/AR × desktop/phone × light/dark guest proof; ignored strict sanitized manifest | yes on merge/release |
| `npm run test:security` | negative authz/IDOR/origin/rate/upload/realtime suite | yes |
| `npm run test:mobile-contract` | bearer/DTO/event compatibility fixtures | yes |
| `npm run docker:build` | reproducible production image build | release |
| `npm run test:release` | image health/readiness/smoke/rollback proof | release |

Implement these scripts in the root `package.json` during the separately
authorized application-foundation pass. CI invokes scripts, not hidden
developer-local commands. Tool choice/version is pinned by the future lockfile
and reviewed configuration.

## Test layers

### Static and unit

- validated configuration including forbidden keys and client/server exposure;
- DTO/event/error registries and version compatibility;
- domain state machines, calculations, idempotency, CAS, policy decisions;
- Auth0 claim/issuer/audience/time validation and identity-link resolution;
- session, CSRF/origin, step-up, rate-limit, redaction, crypto helpers;
- repository filters require actor/participant/state/version predicates;
- email/OTP/R2/Cloudmersive/Zoom/NeoLeap fake adapters and disabled behavior;
- Arabic/English localization keys, bidirectionality-safe formatting, and
  accessible component primitives.

### Repository/integration

Use only an owner-confirmed test deployment/database and least-privilege test
user. Test startup refuses `jnbk_v2_dev` and `jnbk_v2_prod`. Fixtures are
namespaced by run, created idempotently, and removed by scoped cleanup; no test
may drop a database or collection.

Prove unique/partial/TTL/index-manifest expectations, projections, encrypted
fields, legal-hold/delete behavior, transaction/outbox decisions, repository
authorization filters, pagination stability, CAS conflicts, duplicate
idempotency, message persistence-before-emit, and upload-state races.

### Transport and browser

- web cookie and mobile bearer transports resolve the same internal principal
  and invoke the same application/domain service;
- browser tests cover Auth0 redirect/callback with fakes or bounded sandbox,
  profile/intent/discovery/saved/conversation/message/notification/dashboard;
- RTL is the default Arabic experience; LTR English remains correct;
- keyboard, focus, semantic name/role/state, reduced motion, zoom/reflow, and
  screen-reader smoke checks are required;
- cross-browser scope starts with current supported Chromium and expands by the
  release support matrix; mobile uses shared DTO/event fixtures.

For W1.1, authenticated browser evidence must use a real existing local Auth0
session mapped to an internal JNBK principal. Component fixtures may prove
presentation but must not be reported as authenticated browser proof. Browser
evidence records viewport, locale, theme, auth state, console/hydration output,
redirect status, and artifact paths. Browser interaction must not mutate real
profile, notification, address, or settlement data during a review run.

## Mandatory negative suites

| Gate | Required adversarial cases |
|---|---|
| authentication | missing/expired/future/wrong issuer/wrong audience token; revoked session; callback/state/nonce/PKCE failure |
| identity | zero/multiple/mismatched issuer+subject links; email collision; unknown connection; attempted auto-link |
| ownership/IDOR | foreign ID, guessed ID, mixed parent/child, list/filter leak, export/download leak, timing/existence leak |
| capability/admin | stale grant, role name without capability, suspended actor, non-admin UI/API/socket attempt |
| state/CAS | invalid transition, stale version, concurrent accept/update/delete, retry after ambiguous result |
| chat participation | former/non-participant join/read/send, room-name guessing, replayed ticket/event, cross-user notification |
| rate limiting | IP/user/resource/device/phone evasion, parallel burst, reset/reconnect/resend bypass |
| upload | forged intent/object, wrong owner, MIME/extension/polyglot mismatch, scan bypass, unsafe/public race, signed-URL replay |
| origin/CSRF | absent/malformed/cross-site Origin, wildcard, proxy spoof, cross-site mutation |
| privacy/redaction | secret/PII in logs/errors/events/notifications/metrics/client bundle |
| historical surfaces | peer checkout/payment/shipping/refund/payout routes/providers remain unavailable |

Every first-slice mutation test asserts both the canonical authorization
decision and the named rate-limit policy.

## Provider and external systems

CI defaults to fakes and disabled adapters, proving zero network calls.
Sandbox jobs are manually/securely gated, use least-privilege provider
credentials, bounded budgets, `OWNER_TEST_EMAIL`/`OWNER_TEST_PHONE` aliases from
approved ignored/secret storage, and sanitised evidence. They never run on pull
requests from untrusted forks or against production.

## Determinism and isolation

- freeze/inject server time, random IDs, rate-limit clocks, and provider results;
- no order-dependent/shared-account tests;
- retry flaky tests only to gather evidence, never to convert failure to pass;
- quarantine requires owner and defect record; release-critical tests cannot be
  quarantined;
- fixtures contain synthetic PII; actual owner test identities are referenced
  only by aliases and cleaned according to the identity policy;
- artifacts (screenshots, traces, videos, logs) pass redaction before retention.

## Coverage and review gates

Coverage thresholds are set after the scaffold exists, but no threshold replaces
required behavior coverage. Changed authorization, identity, crypto, upload,
realtime, migration, or provider code requires Security review and corresponding
negative tests. Changed DTO/event contracts require Web/Mobile compatibility
review. Changed RTL/semantic primitives requires accessibility review.

## Release evidence

A release record links commit/image digest, lockfile, config/schema/index/
migration versions, command results, security/dependency/secret findings,
browser/mobile evidence, Docker health/readiness, provider activation state,
known risks, approvals, and rollback proof. See the
[release policy](../09-operations/release-policy.md).

## W1.1R final forward-fix evidence

The stable browser command is `npm run check:w1-1r-evidence` (with the legacy
`npm run test:browser` alias retained). It writes only to ignored
`tmp/agent-evidence/w1-1r/` (or an explicit path inside that root), rejects
traversal and alternate-root paths, recursively rejects unknown manifest keys,
and emits only the strict allowlisted local manifest. Its local-only Chromium
matrix is EN/AR x 1440x900/390x844 x light/dark. Every browser context and
page, including dismissal/navigation pages, has a local-only request guard;
Auth0 login is intercepted before navigation can leave localhost. It fails on
unexpected console errors/warnings, hydration or page errors, unhandled web
errors, failed local resources, or any non-local request, including font,
image, analytics, CDN, Auth0, MongoDB, Resend, Cloudflare, R2, or provider
requests. Redirect checks require the exact local origin, path, status, and
Location contract. Guest Dialog proof is real browser proof; authenticated
shell geometry is explicitly component-contract proof because no
production-auth bypass is permitted.

Account-create tests cover required/invalid keys, actor-operation scope,
same-key replay, digest mismatch, in-progress and uncertain recovery,
privacy-preserving address/IBAN digests, and independent business duplicates.
They also cover completion/CAS false results, failure-state update failure,
resource-found reconciliation, crash-after-insert recovery, settlement
first-create/replay/gates, concurrent claims, cross-user/cross-operation
scope, raw-key/PII persistence and response redaction, and no duplicate
resource insertion.
