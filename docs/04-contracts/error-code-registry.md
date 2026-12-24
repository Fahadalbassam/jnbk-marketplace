---
title: "API and Realtime Error-Code Registry"
status: "G3 CONTRACT — IMPLEMENTATION NOT STARTED"
owner: "API / Security / Client Platforms"
applies_to: "web, mobile, Socket.IO"
canonical: true
last_reviewed: "2026-07-30"
---

# Error-code registry

Stable codes, not human messages, drive web/mobile behavior. Messages are generic, localized at the client where appropriate, and may become less specific when existence, security, moderation, rate, or provider detail would leak.

All API errors follow the [API envelope](api-principles.md). Socket.IO uses the same codes in `EventErrorV1`. Provider errors and database exceptions are mapped to these codes and redacted before leaving the server.

## Registry

| Code | HTTP | Retry | Public meaning and handling |
|---|---:|---|---|
| `REQUEST_INVALID` | 400 | after correction | request could not be parsed or violates a non-field protocol rule |
| `VALIDATION_FAILED` | 422 | after correction | one or more safe request fields failed the registered schema |
| `CONTENT_TYPE_UNSUPPORTED` | 415 | after correction | route does not accept the supplied media type |
| `PAYLOAD_TOO_LARGE` | 413 | after correction | request exceeds the route byte/item/depth limit |
| `AUTHENTICATION_REQUIRED` | 401 | after authentication | no acceptable credential was supplied |
| `AUTHENTICATION_INVALID` | 401 | after fresh authentication | credential/session/token is invalid, expired, wrong-audience, or otherwise unusable |
| `SESSION_REVOKED` | 401 | after fresh authentication | JNBK session or mobile device session is no longer valid |
| `CLIENT_UPGRADE_REQUIRED` | 426 | after client upgrade | client contract version is unsupported |
| `ORIGIN_DENIED` | 403 | no automatic unsafe retry | browser origin/host/CSRF boundary failed; mobile clients do not fix this by spoofing `Origin` |
| `AUTHORIZATION_DENIED` | 403 | only after state/permission changes | principal lacks an applicable allow decision |
| `STEP_UP_REQUIRED` | 403 | after purpose-bound step-up | action needs recent higher assurance |
| `RESOURCE_NOT_FOUND` | 404 | no | resource is absent or deliberately non-enumerated for this caller |
| `RESOURCE_STATE_INVALID` | 409 | after refetch/state change | action is not allowed from the current state |
| `VERSION_CONFLICT` | 409 | after refetch/reconcile | `expectedVersion` did not match the atomic write precondition |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | with a valid key | this unsafe action requires `Idempotency-Key`/`clientEventId` |
| `IDEMPOTENCY_KEY_INVALID` | 400 | after correction | key is missing the bounded reviewed charset/length contract |
| `IDEMPOTENCY_KEY_REUSED` | 409 | with a new key or original payload | key was reused with a different canonical request digest |
| `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST` | 409 | resolve the conflict | original key is bound to a different canonical request digest |
| `IDEMPOTENCY_OPERATION_IN_PROGRESS` | 409 | retry later with the original key | another request owns the durable in-progress claim |
| `WRITE_OUTCOME_UNCERTAIN` | 409 | reconcile or retry with the original key only | the server cannot prove whether the unsafe write completed |
| `RATE_LIMITED` | 429 | after bounded `Retry-After` | applicable atomic abuse budget is exhausted |
| `CURSOR_INVALID` | 400 | restart pagination | cursor is malformed, expired, query/projection/user mismatched, or unverifiable |
| `CONTENT_REJECTED` | 422 | after safe correction | text/link/media violates an enforceable content rule; details remain minimal |
| `CONTACT_POLICY_BLOCKED` | 403 | after policy/state change | requested contact sharing/reveal is unavailable under the current policy |
| `CONVERSATION_UNAVAILABLE` | 404 | no | conversation is absent, inaccessible, blocked, removed, or otherwise non-enumerated |
| `MESSAGE_REJECTED` | 422 | after safe correction | message violates schema/content/contact/attachment rules |
| `SOCKET_TICKET_INVALID` | 401 | mint a fresh ticket | ticket is invalid, expired, wrong-audience/client/session, or already consumed |
| `SOCKET_ROOM_DENIED` | 404 | no | room/resource membership is not available to the caller |
| `EVENT_UNSUPPORTED` | 400 | after client correction/upgrade | event name/version is not registered |
| `EVENT_OUT_OF_ORDER` | 409 | after HTTP recovery/refetch | command depends on a newer sequence/state |
| `UPLOAD_INTENT_INVALID` | 422 | after correction | purpose, parent, type, size, quota, or checksum contract failed |
| `UPLOAD_NOT_READY` | 409 | poll/retry only as instructed | object is pending upload, quarantine, scan, moderation, or finalization |
| `UPLOAD_REJECTED` | 422 | no automatic retry | upload failed malware/content/governance policy |
| `UPLOAD_SCAN_UNAVAILABLE` | 503 | bounded retry by server/worker | scan decision is unavailable; content remains quarantined |
| `UPLOAD_DELIVERY_DENIED` | 404 | no | upload/reference is absent, inaccessible, unsafe, expired, held, or non-enumerated |
| `HISTORICAL_OPERATION_DISABLED` | 410 | no | a recognized legacy managed peer-commerce operation is permanently unavailable |
| `ACCOUNT_STATE_DENIED` | 403 | after account state change | account state does not permit the action |
| `PHONE_REQUIRED` | 422 | after correction | account-primary phone input is required |
| `PHONE_INVALID` | 422 | after correction | phone input is not an accepted canonicalizable Saudi mobile number |
| `PHONE_ALREADY_VERIFIED` | 409 | after phone change or evidence expiry | the exact account-primary phone already has current purpose-bound evidence |
| `PHONE_VERIFICATION_REQUIRED` | 403 | after phone verification | verified phone readiness required |
| `PHONE_CHANGE_REQUIRES_STEP_UP` | 403 | after an authoritative recent-auth flow exists | an already-verified account attempted to verify a different phone; P1 fails closed because no current step-up authority exists |
| `PHONE_VERIFICATION_CHALLENGE_NOT_FOUND` | 404 | no | challenge is absent, inaccessible, wrong-purpose, terminal or deliberately non-enumerated |
| `PHONE_VERIFICATION_EXPIRED` | 409 | start a new challenge | challenge expired according to synchronous server-time validation |
| `PHONE_VERIFICATION_INVALID_CODE` | 422 | while attempts remain | code was deterministically rejected; provider detail is not exposed |
| `PHONE_VERIFICATION_ATTEMPTS_EXHAUSTED` | 409 | start a new challenge after applicable limits | local maximum attempts were consumed |
| `PHONE_VERIFICATION_RATE_LIMITED` | 429 | after bounded `Retry-After` | a phone-verification abuse or provider-budget limit denied the operation |
| `PHONE_VERIFICATION_PROVIDER_REJECTED` | 422 | after correcting the request, when possible | provider deterministically rejected the request; no provider text or target-existence detail is exposed |
| `PHONE_VERIFICATION_PROVIDER_UNAVAILABLE` | 503 | only after reconciliation/instruction | provider/network result was unavailable or outcome-uncertain; no verification was granted |
| `PHONE_VERIFICATION_PROVIDER_PROTOCOL_ERROR` | 503 | no blind retry | the provider response could not be classified under the locked adapter contract; no raw provider detail is exposed |
| `PHONE_VERIFICATION_AMBIGUOUS_RESULT` | 503 | only after reconciliation/instruction | a mutating provider request may have succeeded, so the server does not retry or claim a definitive outcome |
| `SELLER_READINESS_REQUIRED` | 403 | after seller readiness | seller capability/readiness policy not satisfied |
| `PROVIDER_PROFILE_NOT_FOUND` | 404 | no | provider profile is absent or deliberately non-enumerated for this caller |
| `PROVIDER_PROFILE_CONFLICT` | 409 | refetch/reconcile | provider profile identity or state could not be updated consistently |
| `PROVIDER_PROFILE_VERSION_CONFLICT` | 409 | refetch/reconcile | provider profile `expectedVersion` did not match the atomic write precondition |
| `PROVIDER_NOT_READY` | 403 | after provider readiness | provider profile is not publication-ready |
| `PROVIDER_CAPABILITY_DENIED` | 403 | after capability/state change | provider capability or restriction policy denied the action |
| `PROVIDER_PROFILE_RESTRICTED` | 403 | after restriction change | provider profile is restricted for the requested action |
| `PROVIDER_LIMIT_REACHED` | 409 | after quota change or tier upgrade | provider active-Gig or publication quota is exhausted |
| `SETTLEMENT_BENEFICIARY_REQUIRED` | 403 | after beneficiary readiness | an active verified settlement beneficiary is required before publication |
| `PROVIDER_AGREEMENT_NOT_AVAILABLE` | 503 | bounded retry after owner-approved content is available | no current owner-approved provider agreement version is available |
| `PROVIDER_AGREEMENT_VERSION_STALE` | 409 | refetch and present the current version | submitted provider agreement version or content hash is no longer current |
| `PROVIDER_AGREEMENT_ALREADY_ACCEPTED` | 200 | no retry required | the current provider agreement was already accepted; returned as an idempotent success where applicable |
| `PROVIDER_AGREEMENT_ACCEPTANCE_CONFLICT` | 409 | refetch/reconcile | immutable provider agreement acceptance could not be recorded consistently |
| `IBAN_INVALID` | 422 | after correction | IBAN failed normalization, length, country, or MOD-97 validation |
| `IBAN_BANK_UNKNOWN` | 422 | after correction | IBAN checksum valid but bank code not in reviewed registry |
| `BENEFICIARY_CHANGE_HOLD` | 409 | after hold expires | beneficiary change blocked by settlement hold or cooldown |
| `BENEFICIARY_ALREADY_EXISTS` | 409 | do not retry as initial create | an owner-scoped beneficiary or historical row already exists; status, IBAN equality, corruption, and replacement eligibility are not disclosed |
| `FEATURE_UNAVAILABLE` | 503 | no | capability not enabled or not proven in this environment |
| `DEPENDENCY_UNAVAILABLE` | 503 | bounded safe retry | required internal/provider dependency is unavailable and the operation made no partial unsafe progress |
| `SERVICE_UNAVAILABLE` | 503 | bounded safe retry | service cannot safely process the request |
| `INTERNAL_ERROR` | 500 | bounded safe retry with same idempotency key | unexpected failure; no internal detail is disclosed |

### W1.1R account-route classification

The active `/api/v1/me` and `/api/v1/account/*` adapters use one shared
pre-domain classification boundary:

- no usable session or invalid trusted identity returns the existing
  actor-safe `401` authentication code;
- a resolved principal whose account state denies access returns
  `ACCOUNT_STATE_DENIED` with `403`; and
- configuration, Auth0 SDK, database setup, identity-link lookup, user lookup,
  repository setup, and known failed or rejected repository reads return the
  sanitized `DEPENDENCY_UNAVAILABLE` envelope with `503`.

`DEPENDENCY_UNAVAILABLE` is used only when no partial unsafe progress is known.
An outcome-uncertain mutation is not relabeled as a safely retryable dependency
failure; its existing idempotency, version, or resource-state contract remains
authoritative.

For account address creates, every completion, reconciliation, and failure-state
transition is checked for an explicit durable success result. SVC01A2 implements
initial beneficiary `POST` mutation with durable idempotency in uncommitted code
(`NONE -> VERIFIED`, `OWNER_ATTESTED_STRUCTURAL_V1`,
`bankOwnershipVerified=false`); `A2_RUNTIME_ACTIVATION` is
`BLOCKED_PENDING_INDEX_VERIFY`, so `WRITE_OUTCOME_UNCERTAIN` and beneficiary
replay semantics are not live until index apply/verify. A3 and SVC01B remain
deferred.

## Deliberate equivalence

For foreign/private resources, policy may map ownership, participation, moderation, block, deletion, and existence failures to the same `RESOURCE_NOT_FOUND`, `CONVERSATION_UNAVAILABLE`, `SOCKET_ROOM_DENIED`, or `UPLOAD_DELIVERY_DENIED` response. Clients must not infer which internal condition occurred.

Authentication and recovery endpoints may likewise use generic success/error behavior to avoid account enumeration.

## Validation detail

When safe, `VALIDATION_FAILED` may include:

```json
{
  "details": [
    {
      "field": "displayName",
      "rule": "length",
      "message": "The value is not valid."
    }
  ]
}
```

Allowed fields are registered public DTO paths. Do not echo rejected values, regexes, hidden thresholds, raw filenames where unsafe, destination identifiers, provider responses, or internal schema paths.

## Retry contract

- Automatic retries are limited to safe reads or idempotent unsafe requests with the original key and canonical payload.
- `VERSION_CONFLICT` requires refetch/reconciliation, not blind retry.
- `RATE_LIMITED` honors bounded `Retry-After`; reconnect or account/device/network rotation must not reset the shared budget.
- `UPLOAD_SCAN_UNAVAILABLE` leaves content quarantined. The server/worker owns retries; a client cannot force approval.
- `INTERNAL_ERROR` never proves a mutation failed. The client retries with the original idempotency key or queries the resource.
- `WRITE_OUTCOME_UNCERTAIN` never authorizes a new key: reconcile or retry the original canonical request with its original key.

## Logging and metrics

Log the stable code, request/event ID, internal actor ID when known, target type and internally safe target reference, route/event, result, sanitized reason class, and dependency correlation ID. Never log bearer tokens, cookies, ticket values, idempotency keys in plaintext, message bodies, raw contact data, signed URLs, raw provider payloads, or scanner secrets.

Alert on repeated origin/authentication denial, IDOR patterns, ticket replay, room probing, upload delivery probing, schema smuggling, limiter evasion, and any invocation of `HISTORICAL_OPERATION_DISABLED`.
