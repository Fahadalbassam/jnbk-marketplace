---
title: "First Vertical Slice Test Plan"
status: "G3 CONTRACT - IMPLEMENTATION PENDING"
owner: "Quality / Security / Web / Mobile"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# First vertical slice test plan

## Scope

This plan is the executable quality counterpart to the
[first vertical slice plan](../06-engineering/first-vertical-slice-plan.md). It
covers configuration, Auth0/internal identity, sessions/security primitives,
profile/intent, public discovery, saved resources, conversation/message,
notifications/Socket.IO, dashboard entry, and browser/security closure.

## Cross-cutting test identity and data rules

- Only `OWNER_TEST_EMAIL` and `OWNER_TEST_PHONE` aliases appear in committed
  material; actual values require an ignored/approved secret source.
- Connected tests use only `jnbk_v2_test` on the owner-confirmed deployment and
  refuse other database names.
- Fixtures are synthetic, run-scoped, CAS/versioned, and cleaned without
  collection/database drops.
- Provider adapters are disabled/fake unless a separately gated sandbox job is
  approved.

## Pass matrix

| Pass | Positive proof | Required negative/security proof | Exit evidence |
|---:|---|---|---|
| 1 foundation | config parses; process boots; lint/type/unit/build/docs/secret/dependency jobs run; health semantics | missing/invalid/forbidden config, wrong DB, public secret, provider enabled incomplete | CI result, config snapshots, image/build evidence |
| 2 identity | valid issuer+subject maps to one immutable userId; password/Google phase adapters; mobile PKCE token maps identically | zero/multiple/mismatch link, email auto-link, wrong issuer/audience/time, unknown connection, metadata role claim | identity-link and token fixture suite |
| 3 sessions/security | secure web session, revocation, CSRF/origin, rate limit, step-up evidence | stolen/replayed/expired/fixated session, cross-site mutation, step-up reuse, limit evasion | cookie/header/redaction/limit suite |
| 4 profile/intent | read/update profile and choose intent through DTO allowlist | mass assignment, foreign profile, stale CAS, invalid intent/state, PII overprojection | API/repository/browser/mobile fixtures |
| 5 discovery | cursor-stable listing/service/provider discovery and detail reads | draft/suspended/private leak, malformed cursor/filter, unbounded query, historical checkout fields | query/index/projection/accessibility suite |
| 6 saved | idempotent save/list/unsave owned resources | save as another user, save inaccessible target, cross-user list, burst abuse, duplicate race | authz/rate/idempotency/CAS suite |
| 7 conversation/message | authorized create/list/read/send; persistence before outcome | non-participant IDOR/join/send/read, blocked state, replay, message mass assignment, flood | repository/API/event ordering suite |
| 8 notifications/socket | short-lived ticket, user/conversation rooms, ack/reconnect/offline recovery | wrong audience/expired/replayed ticket, guessed room, former participant, private notification payload, reconnect bypass | socket integration and event compatibility suite |
| 9 dashboard | authenticated role/capability-aware shell using shared APIs | route/UI bypass, cached foreign data, admin surface, RTL/a11y regression | browser screenshots/trace after redaction |
| 10 closure | complete Arabic/English web flow and mobile contract fixtures; Docker health/rollback | full negative suite, secret/PII canary, provider-offline, Mongo/socket fault injection | release candidate evidence bundle |

## Endpoint contract tests

| Endpoint group | Mutation authorization | Rate-limit dimensions |
|---|---|---|
| `GET /api/v1/me` | authenticated principal; self projection | IP + principal/session |
| `GET/PATCH /api/v1/profile` | principal + owner + state + CAS for patch | IP + principal + resource |
| `GET/PUT /api/v1/intents` | principal + self + allowed state + CAS for mutation | IP + principal |
| `GET /api/v1/discovery` | public/authenticated projection policy | IP + principal when present + query cost |
| `GET /api/v1/listings/:id` | visibility/state policy | IP + principal + resource |
| `GET /api/v1/services/:id` | visibility/state policy | IP + principal + resource |
| `GET /api/v1/providers/:id` | visibility/state policy | IP + principal + resource |
| `GET/POST/DELETE /api/v1/saved` | principal + self ownership + target visibility | IP + principal + target |
| `GET/POST /api/v1/conversations` | principal + capability + participant/target policy + state + idempotency | IP + principal + counterpart/resource |
| `GET/POST /api/v1/messages` | principal + active participant + conversation state + idempotency | IP + principal + conversation + device |
| `GET/PATCH /api/v1/notifications` | principal + self ownership + CAS/idempotency | IP + principal |
| `POST /api/v1/socket-ticket` | principal + session risk + origin for web | IP + principal + session/device |

Every mutation case includes allowed, unauthenticated, unauthorized, wrong
owner/participant, invalid state, stale version, duplicate idempotency key,
conflicting key/payload, rate-limited, and redacted-error assertions.

## Compatibility fixtures

DTO and event fixtures are language-neutral JSON with explicit versions. Web
cookie and mobile bearer executions must produce equivalent domain results and
safe errors. Unknown additive fields are handled according to the version
policy; removed/renamed/semantic changes require a new version and coordinated
mobile rollout. Socket foreground behavior is tested; FCM/APNs background push
remains deferred.

## Completion gate

The first slice cannot be called complete until all ten pass rows have evidence,
all required commands pass, all mutation authorization/rate-limit assertions
pass, RTL/LTR and accessibility checks pass, test artifacts are redacted,
Docker health/readiness and rollback are proven, and no historical peer
commerce surface or provider is active.

