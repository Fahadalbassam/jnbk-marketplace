---
title: "Authorization Matrix"
status: "G3 CONTRACT — IMPLEMENTATION NOT STARTED"
owner: "Security / Identity / Domain Architecture"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-04"
---

# Authorization matrix

This document is the canonical server-side authorization contract for JNBK v2. Auth0 authenticates an external identity; JNBK resolves that identity to one immutable internal `userId` and makes every authorization decision from internal records.

The decision is:

```text
principal
+ capability or role
+ ownership or participation
+ resource state
+ entitlement
+ risk and security gate
= allow
```

Every applicable term is conjunctive. A capability never implies ownership, an entitlement never overrides a restriction, an admin label never bypasses target policy, and a visible UI control is only a hint. Missing, stale, ambiguous, or contradictory evidence denies the action.

Shop and initial Services are `MANAGED_JNBK_COMMERCE`. Managed cart, checkout, payment attempts, orders/engagements, OTO shipments (Shop), delivery events (Services), refund cases, and settlement cases require explicit capabilities, ownership, and state gates. SmartShip mutations for new orders are denied. No user wallet or escrow capabilities.

## Principal classes

| Principal | Authentication evidence | Permitted starting scope | Mandatory restrictions |
|---|---|---|---|
| `AnonymousPrincipal` | no authenticated identity | explicitly public discovery and public resource projections only | no private, saved, messaging, notification, upload, or mutation access |
| `WebPrincipal` | current JNBK server session created from a valid Auth0 transaction | the resolved internal `userId` | unsafe requests also require the web origin/CSRF contract; session, account, and risk state must be current |
| `MobilePrincipal` | valid Auth0 API bearer token plus current `mobile_device_session` resolved to the same internal `userId` | the resolved internal `userId` | bearer audience/scope, device-session, account, and risk state must be current; an `Origin` header grants nothing |
| `ServicePrincipal` | purpose-bound workload credential | one named job/provider purpose | never inherits user/admin access; no interactive resource access unless the policy explicitly names it |
| `AdminPrincipal` | current internal user plus scoped internal role | named administrative action and target scope | dedicated admin boundary, recent step-up where required, target protection, reason, rate limit, and immutable audit |

Client-supplied `userId`, role, capability, owner ID, participant list, room name, account state, and entitlement are never trusted.

## Canonical helper interfaces

The names below are normative. Implementations may compose middleware and domain-policy functions, but they must preserve these inputs and fail-closed effects.

| Helper | Required input | Successful result | Denial rule |
|---|---|---|---|
| `requirePrincipal` | request context; allowed principal classes | immutable internal principal with `userId`, authentication mode, session/device-session ID, and security version | unauthenticated, expired, revoked, disabled, unresolved, or mismatched identity denies |
| `requireCapability` | principal; capability name; optional scope | current internal capability grant | missing, expired, suspended, wrong-scope, or Auth0-metadata-only grant denies |
| `requireOwner` | principal; resource type/ID; server-loaded owner reference | an ownership authorization scope usable by the repository | absent/ambiguous owner, client-only proof, or owner mismatch denies without exposing existence |
| `requireParticipant` | principal; parent resource; allowed participant actions | current participant record and actor-specific participation role | removed, blocked for the action, wrong child-parent binding, or nonparticipant denies |
| `requireAdmin` | principal; role/action/target policy; admin-boundary evidence | scoped administrative authority | public-host access, stale role, protected target, missing reason/step-up, or overbroad scope denies |
| `requireResourceState` | resource/version; allowed states/transitions | current state and transition precondition | stale version, terminal/forbidden state, or invalid transition denies |
| `requireEntitlement` | principal/resource; named feature or limit | current server-side entitlement/limit decision | missing/expired/over-limit denies; entitlement cannot override any other helper |
| `requireStepUp` | principal/session; assurance purpose and maximum age | purpose-bound recent assurance evidence | absent, wrong-purpose, expired, or replayed assurance denies |
| `requireOrigin` | normalized host/origin/method/client type | verified same-origin/CSRF decision for browser requests | missing/opaque/foreign browser origin or invalid CSRF denies; native bearer clients follow the mobile transport policy |
| `applyRateLimit` | policy class; trusted server-derived key dimensions; action cost | atomic allowance plus safe remaining/reset metadata | exhausted or unavailable high-risk limiter denies before mutation or external side effects |

Helpers return typed policy results, not booleans that callers can accidentally ignore. Each denial maps to the [error-code registry](error-code-registry.md), emits only the required security telemetry, and reveals no foreign-resource existence or policy internals.

## Evaluation order

The normal unsafe-request order is:

1. normalize trusted edge metadata, size, content type, host, and request ID;
2. `requireOrigin` for cookie-authenticated browser requests;
3. `requirePrincipal`;
4. apply a coarse network/identifier abuse limit where needed;
5. strictly parse the route/request DTO;
6. load through a repository constrained by the principal or public projection;
7. apply capability/role and ownership/participation helpers;
8. apply resource state, entitlement, step-up, and risk/restriction gates;
9. `applyRateLimit` using the resolved actor/resource dimensions;
10. perform one idempotent, optimistic-concurrency-protected mutation;
11. commit durable state and outbox/audit records before any notification or provider side effect;
12. return the actor-safe DTO.

Checks may be moved earlier only when that does not create an existence oracle. No side effect may occur before the full allow decision and applicable rate limit.

## First-slice HTTP matrix

`RL-*` classes refer to the canonical [rate-limit and abuse policy](../07-security/rate-limit-abuse-policy.md). Every mutation below has an explicit authorization and limiter requirement.

| Route/action | Principal and capability/role | Relationship and state | Additional gates | Rate class |
|---|---|---|---|---|
| `GET /api/v1/me` | `requirePrincipal` | self only | current account/security version | authenticated read |
| `GET /api/v1/profile` | `requirePrincipal` | `requireOwner` on own profile | private owner projection | authenticated read |
| `PATCH /api/v1/profile` | `requirePrincipal` | `requireOwner`; profile version current | `requireResourceState`; step-up for sensitive contact/security fields | `RL-USER-MUTATION` |
| `GET /api/v1/intents` | `requirePrincipal` | self only | private owner projection | authenticated read |
| `PUT /api/v1/intents` | `requirePrincipal` | self only | strict allowlist; version check | `RL-USER-MUTATION` |
| `GET /api/v1/discovery` | anonymous or authenticated | public projection only | visibility/moderation state; bounded query | public discovery |
| `GET /api/v1/listings/:id` | anonymous or authenticated | public listing, or owner/scoped admin for a nonpublic projection | listing visibility and moderation state | public detail |
| `GET /api/v1/services/:id` | anonymous or authenticated | public service, or owner/scoped admin for a nonpublic projection | service visibility and moderation state | public detail |
| `GET /api/v1/providers/:id` | anonymous or authenticated | public provider projection | profile visibility/moderation; verification claims minimized | public detail |
| `GET /api/v1/saved` | `requirePrincipal` | owner collection only | referenced resources reprojected under current visibility | authenticated read |
| `POST /api/v1/saved` | `requirePrincipal` | self collection; target must be currently saveable | idempotency key; target type allowlist | `RL-SAVE` |
| `DELETE /api/v1/saved/:savedId` | `requirePrincipal` | `requireOwner` on saved record | idempotent delete; child belongs to owner collection | `RL-SAVE` |
| `GET /api/v1/conversations` | `requirePrincipal` | server-scoped participant query | active/retained participation; minimum preview | authenticated conversation read |
| `POST /api/v1/conversations` | `requirePrincipal` | actor eligible for the named listing/service/provider relationship | block/contact/risk policy; idempotency | `RL-CHAT-START` |
| `GET /api/v1/conversations/:id` | `requirePrincipal` | `requireParticipant` | retained/active participation; actor projection | authenticated conversation read |
| `GET /api/v1/messages?conversationId=...` | `requirePrincipal` | `requireParticipant` in the parent conversation | cursor and retention bounds | authenticated message read |
| `POST /api/v1/messages` | `requirePrincipal` | `requireParticipant`; active conversation | content/contact policy; idempotency; current conversation version | `RL-CHAT` |
| `GET /api/v1/notifications` | `requirePrincipal` | recipient owner only | minimum recipient projection; cursor bounds | authenticated notification read |
| `PATCH /api/v1/notifications/:id` | `requirePrincipal` | `requireOwner` through recipient ID | retained notification; idempotent read-state transition | `RL-USER-MUTATION` |
| `POST /api/v1/socket-ticket` | `requirePrincipal` | self session/device only | `requireOrigin` for web; risk gate; audience/purpose binding | `RL-SOCKET-TICKET` |

## Capability and role boundaries

| Grant | What it enables | What it does not prove |
|---|---|---|
| `seller` | eligibility for seller-owned listing actions | ownership of a particular listing or permission to publish |
| `provider` | eligibility for provider profile/service actions | ownership of a profile/service or readiness to publish |
| `member` | authenticated user features | participation in any conversation/workspace |
| `support` | explicitly scoped support workflows | admin authority, unrestricted PII, or target ownership |
| `trust_safety_operator` | assigned moderation/report actions | global room/data access or peer-money operations |
| `security_admin` | named security actions under admin controls | product/domain ownership or bypass of protected-target rules |

Capabilities and roles are sourced from JNBK `capability_grants` and `role_assignments`, never from Auth0 metadata. Entitlements are structurally separate and initially cannot activate deferred monetization.

## Realtime, uploads, jobs, and admin

- Socket connection, room join, and every client command rerun the same participant/owner/state policy used by HTTP. A valid ticket authenticates a connection attempt; it does not authorize a room or command.
- Upload intent, completion, delivery, and deletion authorize against the purpose-bound parent each time. Object possession, an R2 key, or scanner success is not authorization.
- Worker/provider decisions use a purpose-bound `ServicePrincipal`, strict transition and idempotency rules, and may not impersonate a user.
- Admin access requires `requireAdmin` in addition to the applicable target, state, step-up, origin/host, rate, reason, and audit controls. There is no implicit `superadmin` bypass.

## Repository enforcement

Repositories accept an authorization scope produced by these helpers. Prefer predicates such as `{ _id, ownerId }` or `{ _id, participantIds: userId }` so a foreign object is never loaded into a general handler. Child resources are loaded through the authorized parent. Updates include expected `version` and allowed current state in the write predicate; a zero-match result is safely reclassified as not found, denied, or conflict without leaking cross-user detail.

See the [authorization and ownership matrix](../07-security/authorization-ownership-matrix.md) for resource-level predicates and adversarial cases.

## Required negative tests

Test anonymous private access; expired/revoked sessions; Auth0 metadata role spoofing; capability without ownership; ownership without required capability; entitlement without participation; cross-user ID and child-parent swaps; stale state/version; removed participant; blocked actor; UI-hidden action called directly; forged browser origin/CSRF; native origin spoofing; rate-key rotation; idempotency-key payload mismatch; protected admin target; stale step-up; scanner/service-principal scope escalation; socket ticket used as room authority; upload object used as authorization; and every historical peer checkout/payment/shipping/refund/payout mutation.

## Managed Service offers and checkout (P5D)

Provider draft reads/edits are provider-only; sent revisions require exact
current two-party participation. New commercial actions revalidate current
source publication and provider readiness inside the actor transaction, with
same-row CAS fences against concurrent authority changes. Checkout reads and
unpaid cancellation belong only to the intended client. No role, room or UI
capability alone grants access. See [the exact contract](managed-service-offers.md).
