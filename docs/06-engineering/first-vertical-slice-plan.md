---
title: "First Vertical Slice Implementation Plan"
status: "G4.1 FOUNDATION PRESENT — SLICE STILL NOT AUTHORIZED"
owner: "Architecture / Engineering / Security / Quality"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# First vertical slice implementation plan

## Goal and guardrails

Deliver one production-shaped path from validated configuration and Auth0
identity through profile/intent, public discovery, saved resources,
conversation/message, privacy-safe realtime notification, and dashboard entry.
The web cookie and mobile bearer transports must resolve the same immutable
internal `userId` and call the same application/domain services.

G4.1 added the application shell, config validation module, and test tooling.
Slice implementation remains blocked until the owner authorizes the next bounded
pass after G4.1 review.

Cross-cutting rules:

- every mutation evaluates principal, capability/role,
  ownership/participation, resource state, entitlement, and risk/security gate;
- every mutation has an explicit named rate-limit policy, DTO allowlist,
  idempotency/CAS behavior, audit event, safe error, and negative test;
- UI visibility is a hint only; authorization lives in the server service and
  repository query;
- providers are disabled until configuration and sandbox proof;
- migrations/indexes are never applied at application startup;
- peer checkout/payment/shipping/refund/payout is `HISTORICAL_NOT_ACTIVE`;
- each pass ends at a green, reversible checkpoint before the next begins.

## Review model

Each pass uses three independent views:

1. an implementation agent/engineer constrained to the allowed-file manifest;
2. an independent high-reasoning contract/security reviewer that did not author
   the change, focusing on authorization, state, concurrency, privacy, and
   compatibility;
3. named human reviewers for Engineering/Quality, with Security for passes
   2-3 and 6-10, Mobile for contract changes, and Product/Accessibility where
   behavior/UI changes.

No reviewer approval is inferred from a test run or agent statement.

## Pass 1 - application, configuration, and CI foundation

**Scope.** Initialize the one Next.js application, npm/TypeScript strictness,
approved shadcn/Base UI foundation, config loader, custom-server skeleton,
health endpoints, logging boundary, test runners, CI scripts, Docker/nginx
development artifacts, and documentation validation.

**Allowed files.**

```text
package.json, package-lock.json, tsconfig.json, next.config.*, eslint/prettier/test configs
app/layout.*, app/health/** (or approved route-handler equivalents)
components/ui/**, components/jnbk/**
lib/config/**, lib/contracts/**, lib/security/redaction/**
server.ts, Dockerfile, docker/nginx/CI configuration
tests/config/**, tests/health/**, docs/**
```

The approved G4 initialization command is:

```bash
npx shadcn@latest init --preset bkXUzkZ6W --template next --rtl --pointer
```

It is executed only in the authorized G4 pass, once, after recording the clean
checkpoint. Do not install every component.

**Non-goals.** Auth0 login, database mutation, product endpoints, Socket.IO
rooms/events, provider activation, legacy source copy, deployment.

**Dependencies.** Approved G4 start; npm/runtime versions selected; config
contract; test Atlas deployment decision may remain disconnected.

**Acceptance criteria.**

- required commands exist and pass on synthetic configuration;
- server reads environment only through the typed loader;
- production rejects forbidden/invalid config and client-secret exposure;
- liveness/readiness schemas are privacy-safe;
- custom server can attach no-op Socket.IO ownership without a product event;
- shadcn result matches Next.js/Base UI/RTL/pointer/non-monorepo/npm governance.

**Tests.** Config matrix/forbidden keys, client-bundle scan, redaction, health
state, lint/type/unit/build/docs/secret/dependency, Docker build smoke.

**Review.** Architecture + Security config review, independent supply-chain/
client-boundary review, Accessibility review of base primitives.

**Rollback point.** Clean pre-initialization G3 commit; if accepted, tag a green
foundation checkpoint. No schema/data/provider change exists.

**Documentation outputs.** Config schema/version, exact generated-file
inventory, dependency rationale, CI command evidence, shadcn component baseline,
runtime proof gaps.

## Pass 2 - Auth0 and internal identity

**Scope.** Auth0 web callback plus mobile JWT verifier/PKCE contract,
issuer+subject identity resolver, `users`, `identity_links`, and initial security
event repositories/services; phase email/password and Google connections only
through provider configuration gates.

**Allowed files.**

```text
app/api/auth/**, app/auth/**
lib/auth/**, lib/domain/identity/**, lib/db/repositories/identity*
lib/contracts/auth/**, lib/security/token/**
tests/auth/**, tests/repositories/identity/**, docs/**
```

**Non-goals.** Email auto-linking, Auth0 metadata authorization, password
storage, passkey activation, admin bootstrap bypass, profile UX, provider config
mutation, production migration.

**Dependencies.** Pass 1; owner-approved Auth0 app/issuer/audience values for
any sandbox proof; identity indexes planned/applied only by the separate test
process.

**Acceptance criteria.**

- exact issuer+subject maps to exactly one active link and immutable userId;
- zero/multiple/mismatch fails closed;
- unknown connection is not assumed password and email is not an identity key;
- web cookie and mobile bearer principals produce the same principal schema;
- linking requires authenticated step-up plus proof of target identity;
- Auth0 credentials/tokens/passwords/metadata never become entitlement truth.

**Tests.** Issuer/audience/time/key/token negatives, zero/multiple/link collision,
email collision/auto-link denial, mobile PKCE fixtures, replay/state/nonce,
redaction, repository uniqueness/CAS. Rate limits: `auth.login`,
`auth.callback`, `identity.resolve`, and `account.link`.

**Review.** Security identity specialist + Mobile compatibility + independent
fail-closed/data-race review.

**Rollback point.** Pass 1 green checkpoint. New identity records are additive
and unused by earlier code; disable Auth0 gates and roll back code without
deleting records.

**Documentation outputs.** Auth0 sandbox evidence, identity schema/index
manifest, token compatibility fixtures, security event catalogue, unresolved
provider/control-plane actions.

## Pass 3 - sessions and security primitives

**Scope.** JNBK web sessions, revocation, secure cookies, CSRF/origin, step-up
evidence, capability/ownership helper skeletons, rate-limit service, request ID,
safe error/log/audit plumbing.

**Allowed files.**

```text
lib/auth/session/**, lib/security/**
lib/domain/authorization/**, lib/domain/audit/**
lib/db/repositories/session*, lib/db/repositories/audit*
app/api/v1/socket-ticket/** (ticket service may remain unexposed until pass 8)
tests/security/**, tests/session/**, docs/**
```

**Non-goals.** Product profile/discovery/chat behavior, admin UI, passkey/MFA
activation, provider calls.

**Dependencies.** Pass 2 principal/identity; approved session lifetimes and
rate-policy IDs; distributed persistence strategy.

**Acceptance criteria.**

- rotated opaque session ID, idle/absolute expiry, server revocation and risk
  state; secure/HttpOnly/host-scoped cookie in production;
- all cookie mutations require trusted origin/CSRF policy;
- all ten authorization helpers produce one stable decision/audit shape;
- step-up is purpose/action bound, short-lived, and non-replayable;
- rate-limit decisions combine policy dimensions and fail according to policy;
- logs/errors satisfy redaction.

**Tests.** Fixation/theft/replay/revocation/expiry, origin/proxy/CSRF negatives,
step-up mismatch/replay, capability/owner/participant/state/entitlement denial,
limit burst/concurrency/evasion/store failure, secret/PII canary.

**Review.** Security + Operations + independent concurrency/crypto review.

**Rollback point.** Pass 2 green checkpoint. Revoke pass-3 sessions and return
to Auth0/identity test mode; retain audit evidence.

**Documentation outputs.** Session/cookie matrix, authorization decision
fixtures, rate policy registry, redaction proof, operational failure modes.

## Pass 4 - profile and intent

**Scope.** `/api/v1/me`, `/api/v1/profile`, and `/api/v1/intents`; minimal
profile/intent UI and equivalent mobile DTO fixtures.

**Allowed files.**

```text
app/api/v1/me/**, app/api/v1/profile/**, app/api/v1/intents/**
app/(authenticated)/profile/** (or approved route group)
features/profile/**, features/intent/**
lib/domain/profile/**, lib/db/repositories/profile*
lib/contracts/api/v1/profile*, components/jnbk/profile*
tests/profile/**, tests/api/me-profile-intent/**, docs/**
```

**Non-goals.** Public listing/service discovery, role assignment from intent,
seller/provider verification, profile media upload, admin edits.

**Dependencies.** Pass 3 security primitives; `profiles` indexes; DTO/error
registry.

**Acceptance criteria.**

- reads use self-safe projections;
- patch DTO allowlists mutable fields and rejects role/capability/security keys;
- mutation calls `requirePrincipal`, `requireOwner`, `requireResourceState`,
  `requireEntitlement` where applicable, `requireOrigin` for web,
  `applyRateLimit("profile.update"|"intent.update")`, CAS, idempotency as
  required, and audit;
- intent changes do not grant authorization.

**Tests.** Foreign ID, mass assignment, overprojection, stale CAS, invalid state,
duplicate request, rate limit, Arabic/English validation, web/mobile parity.

**Review.** Product + Privacy + Security + Mobile + independent mass-assignment/
projection review.

**Rollback point.** Pass 3 checkpoint; additive profile fields remain ignored
and mutations can be disabled.

**Documentation outputs.** Final profile/intent DTOs, field privacy matrix,
state/CAS rules, accessibility and mobile fixtures.

## Pass 5 - public discovery

**Scope.** `/api/v1/discovery`, `/api/v1/listings/:id`,
`/api/v1/services/:id`, and `/api/v1/providers/:id` with public-safe
projections and cursor pagination.

**Allowed files.**

```text
app/api/v1/discovery/**, app/api/v1/listings/**, app/api/v1/services/**
app/api/v1/providers/**, app/(public)/**
features/discovery/**, features/listings/read/**, features/services/read/**
lib/domain/discovery/**, lib/db/repositories/discovery*
lib/contracts/api/v1/discovery*, components/jnbk/discovery*
tests/discovery/**, docs/**
```

**Non-goals.** Create/edit/publish listings/services, checkout/order/shipping,
external workspace mutation, paid placement/monetization.

**Dependencies.** Pass 4 principal optionality; visibility states; index plan;
synthetic discovery fixtures.

**Acceptance criteria.**

- only approved public states/fields are queryable/returned;
- cursor is opaque, stable, bounded, filter-bound, and deterministic;
- query cost/limits are bounded; optional principal changes only allowed
  annotations, not visibility leaks;
- historical commerce fields/actions are absent.

**Tests.** Draft/suspended/deleted/private leak, cursor tamper/cross-filter,
regex/query abuse, enumeration/timing, projection snapshots, indexes/explain
plan in test, RTL/LTR and accessibility. Rate policies:
`discovery.search` and `resource.public_read`.

**Review.** Product/Search + Security/privacy + independent query/index review.

**Rollback point.** Pass 4 checkpoint; remove public routes/links. No mutation
or migration reversal.

**Documentation outputs.** Search/filter/cursor contract, public projection
registry, index evidence, public caching/privacy policy.

## Pass 6 - saved resources

**Scope.** `/api/v1/saved` list/save/unsave across approved listing, service,
and provider resource kinds.

**Allowed files.**

```text
app/api/v1/saved/**, features/saved/**
lib/domain/saved/**, lib/db/repositories/saved*
lib/contracts/api/v1/saved*, components/jnbk/saved*
tests/saved/**, docs/**
```

**Non-goals.** Cart, checkout, quote/payment state, cross-user sharing, public
saved lists.

**Dependencies.** Pass 5 visibility resolver; `saved_resources` compound unique
index; pass 3 authorization/rate service.

**Acceptance criteria.**

- list requires principal/self ownership and safe target re-projection;
- save/unsave requires principal, owner, target visibility/state, entitlement
  if configured, origin for cookie mutation, `applyRateLimit("saved.mutate")`,
  idempotency, CAS/atomic unique handling, and audit;
- delete is idempotent and leaks no foreign existence.

**Tests.** Cross-user IDOR/list, inaccessible/deleted target, duplicate race,
same idempotency key with different payload, limit evasion, stale target state,
web/mobile/RTL parity.

**Review.** Security ownership specialist + Mobile + independent
idempotency/concurrency review.

**Rollback point.** Pass 5 checkpoint; disable mutation/UI. Saved records are
additive user data and are retained/deleted by policy, never bulk-dropped.

**Documentation outputs.** Saved DTO/state/unique-index contract, mutation audit
events, retention/delete policy, test evidence.

## Pass 7 - conversation and message

**Scope.** `/api/v1/conversations` and `/api/v1/messages` for approved
conversation contexts, participants, persistence, cursor history, delivery
state, and privacy-safe event outbox intent. No realtime emit yet is required.

**Allowed files.**

```text
app/api/v1/conversations/**, app/api/v1/messages/**
features/conversations/**, features/messages/**
lib/domain/conversations/**, lib/domain/messages/**
lib/db/repositories/conversation*, lib/db/repositories/message*
lib/contracts/api/v1/conversation*, lib/contracts/events/message*
components/jnbk/inbox/**, tests/conversations/**, tests/messages/**, docs/**
```

**Non-goals.** Peer order/escrow/payment chat semantics, arbitrary attachments,
Socket.IO delivery, background push, admin content access without a moderation
case.

**Dependencies.** Pass 6; participant model and compound indexes; block/report
policy; message limits/retention decision parameters.

**Acceptance criteria.**

- create requires principal, capability, allowed context/target state,
  participation rules, entitlement/risk, origin, rate
  `conversation.create`, idempotency, and audit;
- send requires active participant, conversation state, message DTO allowlist,
  origin, rate `message.send`, idempotency, CAS/sequence assignment, persistence
  before any event intent, and audit;
- reads bind conversation and participant in one repository query and use
  authorized projections;
- external deal/engagement context is representational; JNBK does not process
  participant payments.

**Tests.** Guessed/mixed IDs, former/non-participant, blocked/suspended states,
message/order races, duplicate/conflicting idempotency, flood, content/URL
policy, pagination gaps, privacy/error/notification projections, mobile parity.

**Review.** Security/chat abuse + Privacy/Trust & Safety + Mobile + independent
race/IDOR review.

**Rollback point.** Pass 6 checkpoint; disable creation/sending and retain
committed conversation/message/audit data.

**Documentation outputs.** Context/participant/message state contracts,
repository query predicates, event outbox contract, retention/moderation gates.

## Pass 8 - notification and Socket.IO

**Scope.** `/api/v1/notifications`, `/api/v1/socket-ticket`, custom-server
Socket.IO auth, user/conversation rooms, versioned message/notification events,
acknowledgement, reconnect, and offline recovery.

**Allowed files.**

```text
app/api/v1/notifications/**, app/api/v1/socket-ticket/**
features/notifications/**, lib/realtime/**, lib/domain/notifications/**
lib/db/repositories/notification*, lib/contracts/events/**
server.ts (bounded Socket.IO integration)
components/jnbk/notifications/**, tests/realtime/**, tests/notifications/**, docs/**
```

**Non-goals.** FCM/APNs background push, admin broadcast rooms, provider email/
SMS activation, typing/presence data without approved privacy/retention policy.

**Dependencies.** Pass 7 persisted messages/outbox; ticket/room/event contracts;
custom server and trusted origins.

**Acceptance criteria.**

- ticket issue requires principal, session/device risk, origin for web, rate
  `socket.ticket`, socket-only audience, short expiry, one-time `jti`;
- connection atomically consumes/replay-protects ticket and maps internal userId;
- every conversation join rechecks active participation and resource state;
- message is persisted before versioned emit; acks do not create source truth;
- reconnect uses cursor/persistence, not missed volatile events;
- notifications reveal no private content on unsafe surfaces;
- notification read mutation requires owner, CAS/idempotency, origin, and
  `notification.mutate` rate.

**Tests.** Expired/wrong-audience/replayed ticket, origin mismatch, room guess,
former participant, cross-user notification, ack timeout/duplicate/out-of-order,
reconnect storm, persistence/emit failures, limit reconnect bypass, web/mobile
foreground compatibility.

**Review.** Security/realtime + Operations + Mobile + independent
replay/distributed-ordering review.

**Rollback point.** Pass 7 checkpoint; stop ticket issuance/Socket.IO event
families and fall back to HTTP polling/history. Persisted records remain truth.

**Documentation outputs.** Ticket/room/event manifest, event compatibility
fixtures, reconnect/ack evidence, operational metrics/alerts, push deferral.

## Pass 9 - dashboard entry

**Scope.** Transfer/recompose the approved legacy dashboard shell/navigation,
profile/intent/discovery/saved/inbox/notification entry surfaces, and bounded
admin entry shell using v2 semantic components and APIs.

**Allowed files.**

```text
app/dashboard/**, app/admin-dashboard/** (entry/shell only as separately authorized)
features/dashboard/**, components/jnbk/dashboard/**, components/jnbk/inbox/**
tests/browser/dashboard/**, docs/**
```

Presentation may be reimplemented from the exact paths in the
legacy transfer plan; legacy
source is not copied wholesale.

**Non-goals.** Legacy hooks/models/routes, Order Hub managed commerce behavior,
admin domain mutations, peer orders/payments/shipping/refunds/payouts.

**Dependencies.** Passes 4-8 APIs; semantic shadcn/JNBK layer; RTL/accessibility
gap closure; route authorization.

**Acceptance criteria.**

- route/server loaders require principal and relevant capability; admin entry
  uses `requireAdmin` plus step-up/risk where specified;
- no foreign data is cached/shared; UI gates mirror but do not replace server
  gates;
- Order Hub anatomy, if used, presents an external workspace and disclaims JNBK
  payment processing;
- Arabic RTL/English LTR, keyboard/focus/reflow/semantic/a11y checks pass.

**Tests.** Direct-route/UI-hide bypass, role/capability changes mid-session,
cached cross-user data, admin denial, mobile/responsive states, RTL/LTR,
screen-reader/keyboard, historical action absence. Rates remain enforced by the
underlying mutation endpoints.

**Review.** Design/Accessibility + Security/admin + Product + independent legacy
dependency/historical-truth review.

**Rollback point.** Pass 8 checkpoint; remove dashboard navigation/routes while
APIs remain available. No data rollback.

**Documentation outputs.** Transfer manifest deltas, component mapping, route/
capability map, visual/a11y evidence, legacy deviations.

## Pass 10 - browser and security closure

**Scope.** End-to-end Arabic/English web journey, mobile contract suite, Docker/
nginx/custom-server runtime proof, complete negative suite, observability,
incident/rollback rehearsal, and release evidence.

**Allowed files.**

```text
tests/browser/**, tests/security/**, tests/mobile-contract/**
tests/release/**, observability/CI/runtime config
small fixes inside passes 1-9 allowed only with renewed owner/reviewer scope
docs/**
```

**Non-goals.** New features, broad refactor, new provider, monetization,
production deployment, background push.

**Dependencies.** Pass 9; owner-confirmed test Atlas deployment; approved
sandbox credentials only for explicitly gated proofs; release/incident roles.

**Acceptance criteria.**

- all required CI/testing/release commands and negative gates pass;
- every mutation has traced authorization, rate, idempotency/CAS, audit, and
  safe error evidence;
- web cookie/mobile bearer domain parity and event fixtures pass;
- Docker/nginx/server.ts/Socket.IO health/readiness and rollback are proven in a
  non-production environment;
- redaction canaries find no secret/full PII/test identifier;
- providers remain disabled except separately evidenced sandbox jobs;
- no historical peer-commerce route/action/provider is active.

**Tests.** Full matrix in
[first-slice test plan](../08-quality/first-slice-test-plan.md), fault injection,
dependency/provider offline, recovery/rollback, load budgets, accessibility,
artifact redaction, incident tabletop.

**Review.** Independent high-reasoning security/architecture review plus
Engineering, Quality, Security, Operations, Mobile, Product, Accessibility, and
owner release decision.

**Rollback point.** Pass 9 green checkpoint or the last independently green pass
for a scoped failure. No production deployment occurs in this pass unless a
separate release authorization is issued.

**Documentation outputs.** Complete evidence index, known risks/owner decisions,
runtime-vs-inspection proof statement, release candidate/rollback record, next
bounded action.

## Sequence rule

Passes execute in order. A later UI/provider pressure cannot weaken an earlier
identity, authorization, data, privacy, compatibility, or rollback contract.
If a pass discovers that an earlier contract must change, stop, update the
contract and tests, obtain the required reviews, and re-establish the earlier
green checkpoint before continuing.
