---
title: "Mobile API and Realtime Compatibility"
status: "G3 CONTRACT — WEB ACCOUNT ROUTES COOKIE-ONLY; MOBILE BEARER DEFERRED"
owner: "Mobile / API / Identity / Security"
applies_to: "mobile and shared backend"
canonical: true
last_reviewed: "2026-07-31"
---

# Mobile compatibility

JNBKmobile remains a separate repository and consumes the same versioned JNBK v2 backend truth as web. Mobile is not a separate authorization domain and does not receive alternate resource states, hidden provider truth, weaker validation, or managed peer payment/shipping behavior.

## W1.1R implementation truth

The current JNBK v2 account-route implementation is web-cookie-only. The
server-managed Auth0 SDK session cookie is the only active authentication input
for `/api/v1/me` and `/api/v1/account/**`; those routes do not accept a mobile
`Authorization: Bearer` principal. `AUTH0_MOBILE_API_ENABLED=false` remains the
current/deferred state, and no mobile bearer adapter or device-session runtime
is active in this repository. The mobile bearer, PKCE, device-session, and
Socket.IO sections below describe the target contract for a later activation;
they are not evidence that mobile authentication is currently live.

## Identity and transport

- Mobile uses Auth0 Authorization Code with PKCE and the configured JNBK API audience.
- The backend validates issuer, signature, audience, expiry, token type/scope, and resolves exact Auth0 issuer+subject through `identity_links` to one immutable internal `userId`.
- A current `mobile_device_session` must bind the resolved user, device installation, token family/security version, and revocation state. A valid Auth0 token alone does not bypass JNBK account/device restrictions.
- Tokens are stored only in approved OS secure storage. They never enter logs, analytics, URLs, push payloads, general preferences, or application backups.
- Face ID/Touch ID/Android biometrics may unlock a locally stored credential. They are not a server identity, Auth0 factor, JNBK role, step-up result, or authorization signal.
- CORS and browser `Origin` are not mobile authentication. Mobile sends an explicit client-contract header/version and valid bearer/device evidence; spoofing a browser origin grants nothing.

When the mobile adapter is activated, web-cookie and mobile-bearer routes must
converge on the same internal `Principal` before domain services execute.

## Shared HTTP contract

Mobile consumes `/api/v1` and the same:

- response/error envelopes and stable error codes;
- strict request DTOs and projection allowlists;
- cursor pagination and maximum page sizes;
- idempotency and optimistic concurrency;
- authorization formula and rate classes;
- Arabic/English values, UTC timestamps, opaque IDs, and participant-truth disclaimers.

Client platform, app version, locale, timezone, and device metadata are hints for compatibility/formatting/risk. They never replace server time, resource state, ownership, participation, or entitlement.

## Compatibility headers

When mobile bearer routes are activated, every mobile request sends:

- `Authorization: Bearer <token>`;
- `X-JNBK-Client: mobile`;
- `X-JNBK-Contract-Version: 1`;
- a generated `X-Request-ID` or correlation ID in the accepted syntax;
- `Accept-Language` using a supported locale;
- `Idempotency-Key` on registered unsafe commands.

The server returns canonical `meta.apiVersion`, request ID, server time, and safe rate metadata. Unsupported mandatory contract versions return `CLIENT_UPGRADE_REQUIRED`; the server does not silently downgrade security.

W1.1R makes account-route dependency failure explicit across the shared
contract. Mobile must distinguish `AUTHENTICATION_REQUIRED` or
`AUTHENTICATION_INVALID` (`401`), `ACCOUNT_STATE_DENIED` (`403`), and
`DEPENDENCY_UNAVAILABLE` (`503`). A `503` does not instruct the client to sign
in and must not be presented as a fake signed-out state. Automatic retry remains
limited to safe reads or already-idempotent commands whose outcome contract
permits the original key and payload.

The active address create and settlement-beneficiary command require a
validated `Idempotency-Key` even though the current account routes are
web-cookie-only. SVC01A2 implements durable beneficiary idempotency for initial
`NONE -> VERIFIED` create in uncommitted code (`OWNER_ATTESTED_STRUCTURAL_V1`,
`bankOwnershipVerified=false`); `A2_RUNTIME_ACTIVATION` is
`BLOCKED_PENDING_INDEX_VERIFY` until index apply/verify completes.
Mobile must preserve the original key and canonical payload across retries for
address create and settlement command. Until runtime activation, treat
beneficiary `POST` as syntax-checked only with no durable replay contract. A3
and SVC01B remain deferred.

## Offline and retry behavior

- Cache only the minimum actor-authorized DTO, encrypted at rest where available, with a bounded per-data-class TTL.
- Logout, device-session revocation, participant removal, account restriction, and user switch clear relevant private caches and pending commands.
- A queued unsafe command retains its original idempotency key, canonical payload, parent, and expected version.
- Retry only after fresh authentication and connectivity. The server reruns current authorization, state, risk, rate, and disclosure policy.
- `VERSION_CONFLICT`, revoked membership, or policy denial stops blind retry and triggers refetch/user resolution.
- Push/Socket events are hints. After a gap, reconnect, or background wake, recover through cursor-based HTTP from authoritative persisted state.
- The device has no legal-hold authority; server retention/deletion wins and the app removes expired content on sync.

## Socket.IO

When mobile bearer routes are activated, mobile obtains a new single-use
ticket from `POST /api/v1/socket-ticket` using its bearer/device principal. The
ticket is bound to `clientType=mobile` and the current device session. It does
not contain authorized room names.

On reconnect:

1. refresh authentication if needed;
2. mint a new ticket;
3. connect using TLS;
4. request resource rooms again;
5. let the server revalidate current participation;
6. recover durable gaps over HTTP and deduplicate by event ID/version.

FCM/APNs are deferred for background push. Foreground Socket.IO and HTTP recovery must be correct without push. A future push token is device-owned, revocable, minimal, and never a principal.

## Uploads

Mobile uses the same upload intent, quarantine, checksum, scan, moderation, finalization, parent authorization, and delivery rules as web. Background transfer may resume only within the narrow intent expiry and exact object/size/checksum contract; otherwise it requests a new intent.

Photo-library metadata is minimized. Location/EXIF is stripped for public media unless an approved purpose explicitly preserves a field. Mobile compression does not bypass server magic-byte/decode/scan checks. Camera/photo selection and biometric APIs do not constitute face or identity verification.

## Presentation and accessibility

API strings and state enums are direction-neutral. Arabic/RTL and English/LTR presentation is a client responsibility using the same semantics. IDs, codes, currency codes, URLs, and timestamps require intentional bidi isolation. Dynamic type, screen readers, reduced motion, keyboard/switch access where applicable, and localized generic errors are release tests.

External-deal and external-engagement disclaimers must remain visible and equivalent on compact mobile screens. Mobile must not relabel participant-reported payment, delivery, or completion as verified by JNBK.

## Version support and rollout

- Record each released mobile build, supported API/event contract versions, minimum security version, and deprecation date.
- Additive server output is permitted only when the mobile decoder safely ignores unknown output fields.
- Strict mobile requests cannot send new fields until the server contract is deployed.
- Breaking DTO/event/state changes require a compatibility window, dual contract only where safe, telemetry, forced-upgrade criteria, rollback, and store-review lead time.
- A deprecated mobile version retains full server authorization/rate enforcement until it is rejected; it never retains a removed security bypass or historical route.

## Required parity tests

Run the same contract fixtures for web and mobile principals, then add mobile cases for PKCE/state/nonce, wrong audience, issuer+subject mismatch, device-session revocation, token refresh race, secure-store logout wipe, biometric unlock without server assurance, origin spoof, unsupported client version, offline duplicate/stale mutation, participant removal while offline, cursor/event gap recovery, push-preview privacy, foreground reconnect ticket replay, upload resume/checksum mismatch, RTL/accessibility, and historical peer-commerce route denial.

See [API principles](api-principles.md), [DTO registry](dto-registry.md), [authorization matrix](authorization-matrix.md), and [Socket.IO events](socketio-events.md).
