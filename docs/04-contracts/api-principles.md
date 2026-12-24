---
title: "API v1 Principles"
status: "G3 CONTRACT — IMPLEMENTATION NOT STARTED"
owner: "API / Security / Architecture"
applies_to: "web, mobile, server"
canonical: true
last_reviewed: "2026-07-24"
---

# API v1 principles

`/api/v1` is the canonical first JNBK v2 HTTP namespace. Any preliminary `/api/v2` wording in earlier security inventories is superseded by this G3 contract; it does not authorize an alias. Unknown, unregistered, and historical managed-commerce routes are absent or fail closed.

Web and mobile are transports over the same application/domain services, repositories, authorization policies, DTOs, error codes, idempotency records, audit events, and state machines:

```text
web cookie session ─┐
                    ├─ route adapter → application/domain service → repository/outbox
mobile bearer ──────┘
```

The server never implements a weaker “mobile version” of identity, ownership, participation, state, risk, or rate rules.

## Protocol rules

- HTTPS only in production; JSON UTF-8 for ordinary API requests and responses.
- Version is in the path. A breaking request/response or semantic change requires a new API version or an explicitly compatible additive change.
- Media type is `application/json`; reject unexpected bodies and content types.
- Generate a ULID/UUID request ID at the trusted boundary. A syntactically valid incoming correlation ID may be recorded separately but never becomes trusted log syntax.
- Timestamps are RFC 3339 UTC strings. IDs are opaque strings. Money-like participant-authored amounts use decimal strings plus ISO currency, never binary floating point.
- Zod or an equivalently strict runtime schema system validates params, query, headers, and body; it rejects unknown fields, duplicate security-sensitive headers, overlong input, unsafe Unicode/control characters, prohibited object keys, and invalid normalization.
- Request bodies map through explicit command allowlists. Never spread request data into database models or MongoDB updates.
- Response DTOs are projection-specific. Internal MongoDB IDs/operators, secrets, credentials, session material, raw Auth0/provider payloads, risk scores, private object keys, and unauthorized contact/PII are excluded.

## Authentication modes

| Client | Credential | Additional boundary | Result |
|---|---|---|---|
| web | Secure, HttpOnly JNBK session cookie | exact host/origin and CSRF protection on unsafe methods | `WebPrincipal` with immutable internal `userId` |
| mobile | Auth0 API audience bearer token plus current JNBK mobile device session | issuer, audience, signature, expiry, token type/scope, device-session and identity-link checks | `MobilePrincipal` with the same internal `userId` |
| anonymous | none | public route and projection only | `AnonymousPrincipal` |
| provider/worker | purpose-bound server credential | sender/workload authentication, schema, replay, network and route constraints | narrow `ServicePrincipal` |

CORS is a browser delivery control, not mobile authentication. A mobile client does not become trusted by sending an allowlisted `Origin`.

## Response envelope

Successful responses use:

```json
{
  "data": {},
  "meta": {
    "apiVersion": "v1",
    "requestId": "01J...",
    "serverTime": "2026-07-24T12:00:00Z"
  }
}
```

Collection responses add `page`:

```json
{
  "data": [],
  "meta": {
    "apiVersion": "v1",
    "requestId": "01J...",
    "serverTime": "2026-07-24T12:00:00Z",
    "page": {
      "nextCursor": "opaque-or-null",
      "hasMore": false
    }
  }
}
```

Errors use:

```json
{
  "error": {
    "code": "AUTHORIZATION_DENIED",
    "message": "The requested action is not available.",
    "requestId": "01J..."
  },
  "meta": {
    "apiVersion": "v1",
    "serverTime": "2026-07-24T12:00:00Z"
  }
}
```

`details` may contain only safe field-level validation entries for the caller's own request. Stack traces, query fragments, foreign IDs, policy thresholds, provider text, and existence-sensitive reasons never leave the server.

## HTTP semantics

| Concern | Contract |
|---|---|
| safe reads | `GET`; no state transition, notification, provider call, or hidden “last seen” write |
| create | `POST`; returns `201` when a resource is created, or the original result for an accepted idempotent replay |
| replace intent/preferences | `PUT`; full allowlisted representation with version where applicable |
| partial update | `PATCH`; explicit operations/fields only, never arbitrary merge patch against persistence |
| delete/remove | `DELETE`; idempotent outcome, subject to retention/legal hold and relationship checks |
| no body | `204` only when no envelope or reconciliation metadata is needed; first slice prefers an envelope |
| conditional mutation | request supplies `expectedVersion`; server atomically updates from that version or returns `VERSION_CONFLICT` |

## Cursor pagination

Cursors are opaque, signed or integrity-protected, query-bound, user/projection-bound where private, and short enough for transport. They encode no client-editable authorization. Default page size is `20`; maximum is `50` unless a route contract specifies a smaller cap. Sorting uses an indexed stable tuple such as `(createdAt, id)`. Invalid, expired, cross-query, or cross-user cursors fail safely.

Offset pagination is not used for conversations, messages, notifications, saved resources, or mutable discovery feeds.

## Idempotency

All first-slice unsafe creates and commands that can duplicate durable effects accept `Idempotency-Key`.

- Key format: 16–128 URL-safe characters; generated by the client.
- Scope: internal principal + route/action + target/parent.
- Store: hash of key, canonical request digest, status, safe response reference, and bounded expiry.
- Same key and same digest returns the original safe outcome.
- Same key and different digest returns `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST`.
- The active account creates use a validated 16-128 character `[A-Za-z0-9._~-]` key. It is scoped by server-derived actor `userId`, operation, and a keyed fingerprint using `JNBK_IDEMPOTENCY_HMAC_KEY_V1`; raw keys are never logged or persisted.
- The opaque record retains the canonical request digest, reserved opaque resource/event/notification IDs, durable state, lease and reconciliation metadata, safe response reference, retention metadata, version, and timestamps. Address/contact fields and raw IBAN never enter it; settlement digests use the existing HMAC IBAN fingerprint. SVC01A2 implements durable two-stage idempotency for `POST /api/v1/account/settlement-beneficiary` in uncommitted code; `A2_RUNTIME_ACTIVATION` is `BLOCKED_PENDING_INDEX_VERIFY` until `ttl_unsafe_command_idempotency_purge` is applied. The A2 code must not be deployed or exposed until that index is verified; the currently activated A1.2C POST remains syntax-only. Publication readiness (A3) and beneficiary replacement/supersession/change (SVC01B) remain deferred.
- `IN_PROGRESS` returns `IDEMPOTENCY_OPERATION_IN_PROGRESS`; `FAILED_RETRYABLE` may resume with the reserved resource ID; `UNCERTAIN_RECONCILIATION_REQUIRED` returns `WRITE_OUTCOME_UNCERTAIN` and must use the original key.
- Every claim, completion, reconciliation, and failure-state transition is
  checked for an explicit durable success result. A false/CAS-conflict
  completion or state update never returns a create/replay success; it returns
  `WRITE_OUTCOME_UNCERTAIN`, preserves the idempotency record and reserved
  resource ID, and never blindly reruns the insert.
- Independent address-default and beneficiary/IBAN duplicates remain business state conflicts, not replay results.
- Authorization, participation, and current disclosure are rechecked before replaying a stored response; a replay never leaks a resource the caller can no longer access.
- Limiter policy may avoid charging a second business action while still counting abusive replay traffic.

Message send, conversation start, save add/remove, upload transitions, and future external workspace commands are idempotent. Socket-ticket minting is the deliberate exception: every successful mint is a new one-time credential, is strongly rate limited, and creates no durable business mutation. A client that cannot determine whether minting succeeded requests a fresh ticket; it never reuses a possibly consumed ticket.

## Optimistic concurrency

Mutable aggregates expose integer `version`. Commands include `expectedVersion` except for naturally idempotent set operations that have an equivalent server precondition. Repository writes match ID, authorization scope, allowed state, and version atomically, then increment the version. Conflicts return the safe current version or a refetch instruction, never another actor's data.

## Rate-limit metadata

The server emits standard safe rate metadata where disclosure does not help abuse:

- `RateLimit-Limit`
- `RateLimit-Remaining`
- `RateLimit-Reset`
- bounded `Retry-After` on `429`

Sensitive routes may omit exact limits and return only `Retry-After`. Metadata is advisory; the shared atomic limiter is authoritative. A denial performs no partial mutation, target notification, provider call, or success audit.

## Public and private caching

- Private, session, notification, message, socket-ticket, upload, and admin responses use `Cache-Control: no-store`.
- Public detail/discovery responses may use reviewed surrogate caching only when the DTO is entirely public and `Vary`/locale behavior prevents projection mixing.
- Authorization is rerun after cache boundaries; no shared cache stores a user-specific envelope.
- ETags may represent a public projection version, never a secret persistence token.

## Product-truth boundary

API fields and errors may describe offers, proposals, external workspaces, participant acknowledgements, and participant-reported status. They must not represent a peer payment as processed or verified by JNBK, create managed checkout/shipping/refund/payout semantics, or emit unqualified `paid`, `funded`, `shipped`, `delivered`, `refunded`, `protected`, or `completed` truth.

JNBK-owned monetization is a separate deferred API scope. No generic peer resource endpoint may be repurposed for it.

## Contract ownership

- Exact DTOs: [DTO registry](dto-registry.md)
- Errors: [error-code registry](error-code-registry.md)
- Authorization: [authorization matrix](authorization-matrix.md)
- Domain/outbox events: [event contracts](event-contracts.md)
- Realtime transport: [Socket.IO events](socketio-events.md)
- Mobile behavior: [mobile compatibility](mobile-compatibility.md)
- Route rollout: [API v1 plan](../06-engineering/api-v1-plan.md)
- Browser boundary: [API and browser security](../07-security/api-browser-security.md)

## Compatibility and deprecation

Additive optional response fields are allowed only when clients ignore unknown output fields. Requests remain strict. Removing/renaming a field, changing meaning, tightening an accepted enum in a way that breaks active clients, or changing authorization-visible behavior requires a versioned migration. The server records supported mobile contract versions; unsupported clients receive `CLIENT_UPGRADE_REQUIRED` without weakening policy.

Deprecated versions retain authentication, authorization, rate limiting, monitoring, and historical-route denial until removal. No version alias bypasses a new security rule.
