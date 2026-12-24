---
title: "API v1 Implementation Plan"
status: "PARTIALLY IMPLEMENTED - W1, M2B1, AND M2B3A ACTIVE"
owner: "API / Engineering / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-11"
---

# API v1 implementation plan

This is the implementation plan for the first shared web/mobile backend slice. It authorizes no application or package changes during G3. G4+ work must implement the [API principles](../04-contracts/api-principles.md), [DTO registry](../04-contracts/dto-registry.md), [error registry](../04-contracts/error-code-registry.md), and [authorization matrix](../04-contracts/authorization-matrix.md) before enabling a route.

The path prefix is `/api/v1`. Earlier preliminary `/api/v2` inventory language is not an alias or migration requirement because no v2 application API has been activated.

## Architecture

```text
Next.js route adapter
  -> trusted request/host/origin normalization
  -> web-session principal resolution (active) or mobile-bearer adapter (future)
  -> strict params/query/header/body schema
  -> canonical authorization helpers and atomic rate limit
  -> application command/query service
  -> authorization-scoped repository
  -> MongoDB transaction/CAS + idempotency + audit/outbox
  -> projection serializer and response envelope
```

Route adapters remain thin. They do not query MongoDB directly, inspect Auth0 metadata for authorization, construct R2 keys, emit Socket.IO events, or call providers. Web and mobile adapters converge before the application/domain service.

W1.1R implementation truth: the active `/api/v1/me` and
`/api/v1/account/**` adapters authenticate through the server-managed Auth0 SDK
web session cookie. They do not accept `Authorization: Bearer`; the mobile
bearer/device-session adapter remains a deferred contract and is not enabled by
`AUTH0_MOBILE_API_ENABLED` in this repository.

The active W1 account adapters (`/api/v1/me` and
`/api/v1/account/{profile,addresses,notification-preferences,security/credential-method,settlement-beneficiary}`)
now converge through one discriminated authenticated-context result before a
domain read or mutation. Missing/invalid authentication remains `401`,
account-state denial remains `403`, and configuration, SDK, database,
identity/user lookup, repository setup, and known read failures return a
sanitized `DEPENDENCY_UNAVAILABLE` `503`. The classifier is shared by all 13
current handlers. It does not convert an outcome-uncertain write into a
retryable dependency error.

The active `POST /api/v1/account/addresses` create uses the separate
`unsafe_command_idempotency` collection. SVC01A2 replaces the SVC01A1.2C terminal
`FEATURE_UNAVAILABLE` preflight with initial `NONE -> VERIFIED` create in
uncommitted code (`OWNER_ATTESTED_STRUCTURAL_V1`, `bankOwnershipVerified=false`)
using the same two-stage idempotency pattern. `A2_RUNTIME_ACTIVATION` is
`BLOCKED_PENDING_INDEX_VERIFY` until `ttl_unsafe_command_idempotency_purge` is
applied; until then the route remains pre-activation. Claims for address and
beneficiary create are scoped by server-derived actor, operation, and keyed key
fingerprint; request digests contain normalized address fields or the HMAC IBAN
fingerprint, never raw IBAN. Replay reconciles the reserved resource ID and
rechecks ownership. The current route auth boundary remains the server-managed
Auth0 web-session cookie. A3 and SVC01B remain deferred.

Future source placement follows the locked non-monorepo structure:

- `app/api/v1/**/route.ts`: transport only;
- `lib/auth/`: principal/session/device resolution;
- `lib/contracts/`: schemas, DTOs, errors, event envelopes;
- `lib/security/`: origin, authorization helper composition, rate/idempotency policies;
- `lib/domain/` and `features/`: application/domain services and policy;
- `lib/db/`: repositories, transaction/CAS, outbox;
- `lib/realtime/`: durable-event-to-Socket.IO adapter;
- `lib/uploads/`: governed upload adapter/pipeline.

Names are planning boundaries, not application files created in G3.

## Route registry

Unless a row says otherwise, its status remains `SPECIFIED_NOT_ACTIVE`. The
M2B1 Listing-only discovery and M2B3A Listing Detail rows are active in source;
this does not activate Listing writes, commerce, or any other planned route.

| Method/path | Input/output DTO | Authentication | Authorization/state | Idempotency/rate/cache |
|---|---|---|---|---|
| `GET /api/v1/me` | none / `MeResponseV1` | web or mobile | self; current account/session/security version | authenticated read; `no-store` |
| `GET /api/v1/profile` | none / `PrivateProfileResponseV1` | web or mobile | own profile only | authenticated read; `no-store` |
| `PATCH /api/v1/profile` | `ProfilePatchRequestV1` / `PrivateProfileResponseV1` | web or mobile | owner; allowed fields/state/version; step-up for later sensitive fields | idempotency key; `RL-USER-MUTATION`; `no-store` |
| `GET /api/v1/intents` | none / `IntentResponseV1` | web or mobile | self only | authenticated read; `no-store` |
| `PUT /api/v1/intents` | `IntentPutRequestV1` / `IntentResponseV1` | web or mobile | self; enum allowlist/version | idempotency key; `RL-USER-MUTATION`; `no-store` |
| `GET /api/v1/discovery` | `DiscoveryQueryV1` / `DiscoveryPageV1` | anonymous; credentials are neither required nor consulted | M2B1 `kind=listing`; published/approved/active/non-deleted listing, published Shop release, enabled seller account, active seller profile | `RL-PUBLIC-DISCOVERY`; `no-store` |
| `GET /api/v1/listings/:id` | lowercase UUIDv4 plus optional `locale` / `ListingDetailV1` | anonymous; credentials are neither required nor consulted | M2B3A public projection; same M2B1 Listing/taxonomy/seller eligibility; all absence/ineligibility collapses to `RESOURCE_NOT_FOUND` | `RL-PUBLIC-LISTING-DETAIL`; `no-store` |
| `GET /api/v1/services/:id` | opaque ID / `ServiceDetailV1` | anonymous or authenticated | public projection; later owner/admin projections use separately authorized DTOs | public detail budget; reviewed public cache |
| `GET /api/v1/providers/:id` | opaque ID / `ProviderDetailV1` | anonymous or authenticated | public projection only | public detail budget; reviewed public cache |
| `GET /api/v1/saved` | cursor/limit / `SavedResourcePageV1` | web or mobile | owner collection | authenticated read; `no-store` |
| `POST /api/v1/saved` | `SavedResourceCreateV1` / `SavedResourceV1` | web or mobile | owner collection; target currently saveable/public to actor | idempotency key; `RL-SAVE`; `no-store` |
| `DELETE /api/v1/saved/:savedId` | opaque ID / `SavedResourceDeleteResultV1` | web or mobile | saved-record owner; parent binding | idempotency key; `RL-SAVE`; `no-store` |
| `GET /api/v1/conversations` | cursor/limit / `ConversationPageV1` | web or mobile | server-scoped current participant query | authenticated conversation read; `no-store` |
| `POST /api/v1/conversations` | `ConversationCreateRequestV1` / `ConversationDetailV1` | web or mobile | actor eligible for context/counterparty; block/contact/risk policy | idempotency key; `RL-CHAT-START`; `no-store` |
| `GET /api/v1/conversations/:id` | opaque ID / `ConversationDetailV1` | web or mobile | current/retained participant projection | authenticated conversation read; `no-store` |
| `GET /api/v1/messages` | conversation ID, cursor, limit / `MessagePageV1` | web or mobile | current/retained participant in parent | authenticated message read; `no-store` |
| `POST /api/v1/messages` | `MessageCreateRequestV1` / `MessageAckV1` | web or mobile | current participant; active parent; attachment/content/contact/version gates | idempotency key/client event ID; `RL-CHAT`; `no-store` |
| `GET /api/v1/notifications` | cursor/limit / `NotificationPageV1` | web or mobile | recipient owner | authenticated notification read; `no-store` |
| `PATCH /api/v1/notifications/:id` | `NotificationReadRequestV1` / `NotificationReadResultV1` | web or mobile | recipient owner; retained state | idempotency key; `RL-USER-MUTATION`; `no-store` |
| `POST /api/v1/socket-ticket` | `SocketTicketRequestV1` / `SocketTicketResponseV1` | web or mobile | self session/device; web origin; risk/security version | deliberately non-idempotent one-time credential; every success unique; `RL-SOCKET-TICKET`; `no-store` |

Base route names required by G3 are all represented. The `:id` subroutes are part of their base resource family, not separate API versions.

## First-slice rate classes

These are initial maximum envelopes aligned to the [rate-limit and abuse policy](../07-security/rate-limit-abuse-policy.md). Security/Operations may lower them by risk/trust evidence; raising them requires load/abuse proof and release approval.

| Class | Initial maximum | Combined server-derived keys |
|---|---|---|
| public discovery/detail | 60 ordinary cost units/minute for an authenticated actor or trusted normalized network; tighter anonymous/global budgets | network, user/device when present, query/resource, cost and global |
| authenticated private read | 120 ordinary reads/minute/user with tighter conversation/message cost and global budgets | user, session/device, resource family, network and global |
| `RL-USER-MUTATION` | 20/hour/user, with action-specific tighter budgets; notification reads may be safely batched/coalesced | user, session/device, action, target and network |
| `RL-SAVE` | 10 target mutations/10 minutes and 50/day/user | user, target resource, device/network and duplicate key |
| `RL-CHAT-START` | 10 target starts/10 minutes and 50/day/user, with stricter pair/target policy | user, target/counterparty/context, device/network, trust/risk |
| `RL-CHAT` | 20 weighted events/minute and 120/hour/user+conversation | user, conversation, device/socket/network and global |
| `RL-SOCKET-TICKET` | 10 mints/minute and 60/hour/user+session/device, plus network/global budget | user, session/device, client type, network and ticket replay class |
| `RL-UPLOAD` | 10 files/hour/user plus purpose byte/day and concurrency caps | user, parent, purpose, checksum, device/network, R2/scanner global |

Counters are shared, atomic, expiry-bound, and keyed on multiple dimensions. A limiter outage fails closed for authenticated mutations, chat, tickets, and uploads. A denial has a stable code/bounded retry signal and performs no partial state, target notification, outbox success, or provider call.

## Active M2B1 public Listing discovery

`GET /api/v1/discovery?kind=listing` is the first active anonymous public-read
slice. The route uses the root `proxy.ts` API bypass and does not invoke Auth0,
read cookies, require a bearer token, or create a mobile-specific route.

The exact accepted query-key set is `kind,locale,sort,cursor,limit`.
`kind=listing` is required. Locale defaults to `en` and also accepts only
`ar-SA`; sort defaults to and accepts only `newest`; limit defaults to 20 and
is capped at 50. Unknown, duplicate, operator, dotted, prototype, category,
condition, text-search, raw sort/projection, and aggregation inputs fail
closed. Category and condition URL filters remain deferred because the current
Shop release is candidate-only and no filter-specific M2B1 indexes are
authorized.

The v1 cursor is deterministic and HMAC integrity-protected with the existing
session secret under a discovery-specific domain. It binds the normalized
kind, locale, null category/condition dimensions, sort, cursor schema version,
last `publishedAt`, and lowercase UUID listing tie-break. Page size is
deliberately not bound, so a client may change a still-bounded limit between
pages. Maximum cursor length is 512 characters. Repository ordering is
`publishedAt` descending then `_id` ascending, with no offset/skip.

Seller authority is resolved after each bounded structural scan window so the
Listing query and two at-most-50-identity lookups remain bounded. Consequently,
`hasMore` is conservative structural-scan continuation: an intermediate page
may have empty `data` and a non-null `nextCursor` when scanned sellers are no
longer eligible. Clients continue until `hasMore:false`; the cursor advances by
the last structurally scanned row, preventing repeat or skip of that scan
sequence.

The named limiter set is:

- `RL-PUBLIC-DISCOVERY`: 60 cost units per normalized trusted network plus
  action per 60 seconds;
- `RL-PUBLIC-DISCOVERY-GLOBAL`: 6,000 cost units per 60 seconds in a separate
  route-specific global bucket.

Production requires the configured ingress marker and a valid single IP from
the trusted `cf-connecting-ip` or single `x-forwarded-for` boundary. Inputs are
canonicalized and HMAC-digested; arbitrary `x-real-ip`, comma chains, invalid
addresses, zone identifiers, and raw network values are not trusted or exposed.
Shared Mongo rate limiting is required when enforcement is active; production
does not silently fall back to memory.

Every success and bounded error returns `Cache-Control: no-store`,
`X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
Protocol-shape failures use `REQUEST_INVALID` 400; recognized-value failures use
`VALIDATION_FAILED` 422; cursor failures use `CURSOR_INVALID` 400; rate denial
uses `RATE_LIMITED` 429 with bounded `Retry-After`; dependency failure uses
`DEPENDENCY_UNAVAILABLE` 503; unexpected failure is redacted as
`INTERNAL_ERROR` 500.

## Active M2B3A public Listing detail

`GET /api/v1/listings/:id` is an anonymous public-read route. It accepts a
strict lowercase UUIDv4 path ID and the exact optional query key `locale`.
Locale defaults to `en` and accepts only `en | ar-SA`; duplicate, unknown,
operator, dotted, prototype, projection, filter, sort, aggregation, invalid,
and over-budget query input fails before rate or repository access.

The repository uses an explicit detail projection and the same structural
Listing filter as M2B1, followed by live enabled/non-deleted seller-account and
exactly-one-active-profile checks. The route applies the same published-only,
currently selectable Shop-leaf authority. Unknown, non-public, taxonomy-
unavailable, and seller-ineligible Listings all return the same 404
`RESOURCE_NOT_FOUND` public shape. Global dependency failures remain sanitized
503 responses.

The named limiter set is `RL-PUBLIC-LISTING-DETAIL` at 60 cost units per
trusted normalized network/action per 60 seconds and the separate
`RL-PUBLIC-LISTING-DETAIL-GLOBAL` bucket at 6,000 cost units per 60 seconds.
All route-owned responses use `no-store`, `nosniff`, and `no-referrer`.
`media` is deliberately `[]`; governed delivery, attributes, inventory,
quantity, and variations remain deferred.

## Query and mutation contracts

### Profile and intent

- `GET /me` supplies bootstrap identity and non-authoritative capability hints; clients still call protected routes and handle denial.
- Profile updates accept only display/presentation fields in the first slice. Email, phone, identity links, passwords, roles, capabilities, account state, and verification evidence require separate security workflows.
- Intent records personalize discovery; they are not entitlements, seller/provider grants, or consent for unrelated processing.

### Discovery and public detail

- The active M2B1 query schema supports only Listing kind, explicit result
  locale, newest sort, opaque cursor, and bounded limit. Text search and
  category/condition filters remain deferred; future resource kinds or filters
  require additive contract and index review.
- Repositories use indexed allowlisted query plans; clients cannot submit raw regex, sort/projection paths, MongoDB operators, or aggregation fragments.
- Public projections recheck publication, moderation, deletion, and trust-signal policy at serialization/cache time.
- Sponsored placement is absent until separately approved and must later be explicitly labeled.

### Saved resources

- A saved item is an owner-only reference and current public projection.
- Add is a set-like idempotent operation with a uniqueness rule on owner + resource type + resource ID.
- Remove is idempotent and non-enumerating.
- Saved resources are not a cart, reservation, checkout, purchase order, or inventory/payment hold.

### Conversations and messages

- Conversation creation derives participants from authenticated actor plus authorized listing/service/provider context. A client cannot submit arbitrary participant IDs.
- The contact-information policy remains a release gate. Until approved, conservative server filtering blocks unapproved phone/email/social/payment-handle sharing while ordinary safe messaging can be tested in controlled environments.
- Message persistence, idempotency result, conversation version/update, required audit metadata, and outbox event commit before realtime/notification delivery.
- Attachments must already be `FINALIZED`, purpose-bound to the sender and conversation, and reauthorized for every recipient delivery.

### Notifications and socket tickets

- Notifications are durable recipient records; read state is monotonic/idempotent.
- Notification references do not grant resource access.
- Socket tickets follow the exact 60-second, one-time audience/session/device contract in [Socket.IO events](../04-contracts/socketio-events.md). Minting is deliberately non-idempotent: an uncertain/failed connection obtains a fresh rate-limited ticket and never retries a possibly consumed credential.

## Error and non-enumeration policy

Use registered stable codes only. Foreign/private resources commonly collapse to `RESOURCE_NOT_FOUND`, `CONVERSATION_UNAVAILABLE`, or the resource-family non-enumerating denial. Validation details show only safe public request fields. Unexpected exceptions return `INTERNAL_ERROR` with request correlation and no stack/provider/query content.

Historical peer checkout/order/payment/shipping/refund/payout routes are not registered. If a deliberate migration tombstone is required, it returns `HISTORICAL_OPERATION_DISABLED`, performs no provider/data mutation, and emits security telemetry.

## Implementation sequence

1. Contract schemas, envelopes, error mapper, request IDs, strict parsing, trusted host/proxy normalization.
2. Web/mobile principal adapters and canonical authorization helpers.
3. Shared atomic limiter, idempotency repository, optimistic version helper, audit/outbox primitive.
4. `/me`, profile, and intents.
5. public discovery and listing/service/provider detail.
6. saved resources.
7. conversations and messages with conservative contact controls.
8. notifications.
9. socket tickets and realtime mapping.
10. browser/mobile/security negative closure, observability, rollback proof.

Each step remains dark until its unit, repository, integration, contract, negative-security, and web/mobile parity tests pass.

## Test baseline

- Schema fixtures: valid boundaries, unknown fields, Unicode/Arabic, maximum sizes/depth, `$`/`.`/prototype keys, unsafe regex/sort/projection.
- Authentication: web cookie, CSRF/origin, bearer issuer/audience/expiry, device/session revocation, identity mismatch.
- Authorization: cross-user/IDOR, child-parent swap, capability without ownership, removed participant, stale state/version, entitlement/risk/step-up.
- Idempotency/concurrency: duplicate same/different payload, parallel writes, ambiguous server failure, replay after access removal.
- Pagination/cache: cursor tamper/cross-user/cross-query, stable order, public/private cache separation.
- Domain: save is not cart; messaging produces no managed-money state; disclaimers and participant attribution persist.
- Realtime/upload: contract integration tests against their registries, without provider calls in G3.
- Mobile parity: same fixtures and outcomes for web/mobile principals.

## Activation acceptance

A route is activatable only when it is present in this registry, names runtime schemas/DTOs/errors/rates, uses the canonical helper chain and scoped repository, has logs/metrics/redaction, passes negative tests, and has a rollback/disable control that does not corrupt persisted truth. Configuration/provider sandbox proof is separate from code inspection.

No application source, package, environment, provider, database, branch, staging, commit, push, or deployment action occurs in this G3 plan.
