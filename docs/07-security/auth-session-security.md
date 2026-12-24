---
title: "Authentication and Session Security"
status: "W1-SESSION1-B1 DURABLE WEB + DISABLED MOBILE SESSION AUTHORITY"
owner: "Identity / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-25"
---

# Authentication and session security

## W1-SESSION1-B1 durable browser session authority

Auth0 remains the browser authentication provider and owns the encrypted SDK
cookie. Every successful callback now creates a distinct high-entropy
`webSessionRef`, stores only its versioned HMAC digest in JNBK `sessions`, and
places the raw reference only in minimized server-trusted SDK session metadata.
The callback awaits exact provisioning, current `users.securityVersion`, and
durable row creation before the SDK may save a usable cookie. A row-create
failure aborts callback authentication.

Every private browser read and mutation resolves the exact current identity
link and user, then synchronously requires the owned durable row to be active,
idle-valid, absolute-valid, and captured at the current `securityVersion`.
Successful use touches idle expiry with CAS and never beyond absolute expiry.
Missing, revoked, expired, wrong-owner, or stale-version rows return
`SESSION_REVOKED`; malformed SDK/JNBK metadata returns
`AUTHENTICATION_INVALID`; repository/configuration outages return
`DEPENDENCY_UNAVAILABLE`. There is no Auth0-cookie-only fallback. Cookies
created before this contract lack `webSessionRef` and require fresh login.

Current web logout revokes only the exact owned durable row and clears the SDK
cookie on every path. If durable revocation is unavailable, the response
truthfully marks that condition while still clearing local cookies and
continuing the SDK/Auth0 logout policy. Web logout-all and mobile logout-all
share `users.securityVersion` as the single global epoch: one CAS increment
invalidates every previously captured web and mobile session. Current mobile
logout remains limited to its one device session and does not advance the
epoch.

W1-SESSION1-B1.1 makes revocation dominate ordinary activity: the owner-bound
`active` to `revoked` update does not depend on a previously observed session
version, increments the stored version atomically, and cannot lose to one or
many idle touches. A touch that follows revocation cannot revive or extend the
row. `users.securityVersion` remains the only active global revocation epoch;
`authNotBefore` is **DEFERRED / NOT CURRENT AUTHORITY** and is not implemented
as a runtime field.

## M3A-BE1 mobile bearer and device sessions

Mobile API authentication is implemented but inactive unless
`AUTH0_MOBILE_API_ENABLED=true`. It validates an RS256 Auth0 API access token
through a bounded same-origin HTTPS JWKS cache, resolves the exact existing
JNBK principal, and then validates `X-JNBK-Device-Session` ownership, state,
idle/absolute expiry, and persisted user `securityVersion`. Bootstrap is the
only mobile route that does not require an existing device session.
The JWKS cache is fail-closed: cached keys are accepted only during the bounded
freshness window. A cold or stale cache must refresh successfully; stale keys
are not served through an Auth0/JWKS outage.

Mobile bearer requests retain trusted host/proxy checks, named rate limits,
strict JSON, and unsafe-command idempotency. They do not use browser Origin,
Fetch Metadata, Referer, cookies, or CSRF as trust. Browser cookie mutations
continue to use the browser mutation guard after durable web-session authority
has succeeded. Logout-all atomically increments `users.securityVersion` and
revokes active JNBK mobile sessions; it does not claim to revoke an
already-issued Auth0 JWT.

## G5.2B2B1-S implementation note

`/auth/profile` returns `404` before SDK delegation in production and by default
in development. `JNBK_DEV_AUTH0_PROFILE_ENABLED=true` may enable development
diagnostics only; normal proof uses `/api/internal/dev/auth-proof`. Login,
logout, and callback remain delegated. `enableAccessTokenEndpoint=false` and
`enableConnectAccountEndpoint=false` remain enforced.

W1.1R makes `AUTH0_LOGIN_ENABLED` a fresh-login kill switch. When Auth0 is
configured but fresh login is disabled, the exact `/auth/login` route returns
a localized, no-store `503` before an SDK handler is constructed. An already
in-flight `/auth/callback` and `/auth/logout` continue through the SDK so
transaction state, nonce handling, and safe session termination are not
interrupted. Public and Dashboard presentation use a neutral unavailable state
instead of rendering a dead Sign in action.

## G5.2B1 implementation note

G5.2B1 mounted the Next.js 16 root `proxy.ts` with matcher `["/auth/:path*"]`
only. Disabled mode returns sanitized `503` JSON for `/auth/*` without
constructing an Auth0 client or performing network I/O. Enabled mode validates
configuration, then delegates to `Auth0Client.middleware()` for SDK-owned
routes. The server session adapter reads sessions only through
`Auth0Client.getSession()` and returns a narrow trusted-auth input; raw tokens,
cookies, and SDK session objects are not exposed. Principal helpers resolve
JNBK principals only when called explicitly. Return-path sanitization accepts
same-origin relative paths only. The Auth0 cookie is now paired with the
durable JNBK web-session authority described above.

## Auth route state contract (`@auth0/nextjs-auth0@4.25.0`)

| Route | SDK support | Disabled (`AUTH0_ENABLED=false`) | Enabled + invalid config | Enabled + valid config |
|---|---|---|---|---|
| `/auth/login` | yes | `503` sanitized `AUTH_DISABLED`; no client construction | `503` sanitized `AUTH_CONFIGURATION` | SDK login redirect when `AUTH0_LOGIN_ENABLED=true`; localized no-store `503` before SDK construction when false |
| `/auth/logout` | yes | `503` sanitized `AUTH_DISABLED` | `503` sanitized `AUTH_CONFIGURATION` | SDK logout handling |
| `/auth/callback` | yes | `503` sanitized `AUTH_DISABLED` | `503` sanitized `AUTH_CONFIGURATION` | SDK callback; transaction cookie consumed once |
| `/auth/profile` | yes | `503` sanitized `AUTH_DISABLED` | `503` sanitized `AUTH_CONFIGURATION` | `404` by default; SDK profile only when `JNBK_DEV_AUTH0_PROFILE_ENABLED=true` in non-production |

Additional SDK-owned routes exist in v4.25.0 (`/auth/access-token`,
`/auth/connect`, MFA/passwordless/passkey routes). JNBK explicitly sets
`enableAccessTokenEndpoint=false` and `enableConnectAccountEndpoint=false`.
MFA/passwordless/passkey handlers remain in the SDK but are not separately
approved or configured in JNBK; only login/logout/callback/profile foundation
routes are in scope for G5.2B2A.

### Session issuer trust (approach B)

G5.2B2A does **not** persist `iss` in the minimized Auth0 session cookie.
Callback orchestration and the server session adapter reconstruct issuer trust
from validated `AUTH0_ISSUER_BASE_URL` (`config.issuerBaseUrl`) before strict
claim normalization. Browser session fields, query parameters, and untrusted
metadata never supply issuer trust. Wrong issuer still fails closed during
normalization against `expectedIssuer`.

Session cookie ownership: encrypted Auth0 SDK session and transaction cookies
when enabled. Callback transaction ownership: SDK transaction store. Error
redaction: proxy and session boundaries emit stable codes only; secrets never
appear in responses. Future custom domain (`login.jnbk.sa`): requires tenant
inventory, callback allowlist, and issuer validation updates; no DNS change in
G5.2B1. Future custom UI boundary: product auth pages/modals remain out of
scope; SDK routes may still run headlessly until JNBK UI replaces entry points.

## G5.2A implementation note

G5.2A implemented trusted Auth0 claim normalization, principal resolution,
explicit provisioning, and typed `account_security_events` request shapes in
`lib/auth/`. Auth0 SDK client construction is lazy and disabled by default.
Web session cookies and JNBK opaque sessions remain design-only; no login UI or
active `/auth/*` proxy mount occurred in G5.2A.

## Security boundary

```text
validated Auth0 issuer + subject
  -> exactly one active identity_link
  -> enabled immutable internal userId
  -> valid web session or mobile device session
  -> current JNBK role/capability/participation/state/entitlement/risk decision
```

Auth0 authentication is necessary but never sufficient authorization. Mapping
and session resolution follow the
[identity contract](../04-contracts/auth-identity-contract.md); persistence
follows [Database v2](../06-engineering/database-v2.md).

All public authentication failures use enumeration-safe responses. Internal
events retain only a stable reason code and opaque correlation IDs. Wrong
issuer, audience, algorithm, token purpose, time claim or transaction binding;
missing/ambiguous identity mapping; unknown connection; disabled user; stale
security version; or expired/revoked session fails closed.

## Web OIDC transaction

Web authentication uses Authorization Code with PKCE `S256`.

1. Generate high-entropy `state`, `nonce` and PKCE verifier server-side.
2. Store only the minimum encrypted or one-way-bound transaction material in a
   short-lived, `Secure`, `HttpOnly`, host-only cookie and/or server record.
3. Bind it to an exact allowlisted callback, intended return path and browser
   transaction. `returnTo` is a same-origin relative path, never an arbitrary
   URL.
4. At callback, require exact `state`, nonce and PKCE verification; validate
   issuer, audience, signature algorithm and time claims before identity
   resolution.
5. Consume the transaction once. Replay, missing state/nonce, PKCE `plain`
   downgrade, callback mismatch or expiry fails without creating a session.
6. Create the JNBK web session only after exact identity mapping succeeds.
7. Regenerate all pre-authentication session material and redirect only to the
   validated local path.

Foundation security candidates (not production release approval):

| Control | Default | Rule |
|---|---:|---|
| OIDC transaction lifetime | 10 minutes | one-time; server time; no renewal |
| Accepted PKCE method | `S256` only | `plain` and missing challenge denied |
| Callback destinations | exact allowlist | no wildcard origins or open redirect |
| State/nonce entropy | at least 128 bits | generated by a CSPRNG |

## Web session contract

### Browser cookie

The browser receives Auth0's encrypted SDK session cookie. Its minimized,
server-trusted JNBK metadata contains only the high-entropy `webSessionRef`;
the raw reference is never a separate cookie and is never persisted. The SDK
cookie:

- is `Secure`, `HttpOnly`, host-only where deployment permits, has the narrowest
  `Path`, and has no `Domain` attribute unless an approved cross-host design
  requires it;
- uses explicit `SameSite=Lax` for the baseline login flow, with any exception
  documented and CSRF-tested;
- contains no `userId`, token, role, capability, email, phone, expiry decision
  or other sensitive state;
- is replaced on rotation and cleared on logout even if server revocation
  fails; and
- is never logged or accepted in a query string.

### Server record

`sessions` stores a versioned keyed digest of `webSessionRef`, never the raw
reference or Auth0 authentication material, with the active implementation:

```text
sessionId, userId, identityLinkId, tokenDigest
status = active | revoked | expired
createdAt, updatedAt, lastSeenAt, idleExpiresAt, absoluteExpiresAt, purgeAfter
securityVersion, revokedAt?, revocationReason?, version
```

Routine rotation, session inventory, device naming, location history, browser
fingerprinting, maximum-active-session policy, and provider back-channel logout
remain deferred. The existing family/predecessor indexes remain reserved; they
are not runtime authority in this batch.

Foundation security candidates (not production release approval):

| Control | Candidate | Enforcement |
|---|---:|---|
| Idle lifetime | 24 hours | checked server-side on every authenticated use |
| Absolute lifetime | 30 days | cannot be extended by activity |
| Routine rotation | at most every 24 hours | atomic predecessor replacement |
| Rotation overlap | 30 seconds maximum | only for same transaction/family; reuse outside overlap revokes family |
| High-risk step-up age | 5 minutes | action-bound and rechecked at mutation |
| Revoked-record purge eligibility | configured per approved security retention class | no production purge duration is established before retention/legal approval; legal hold wins |

These technical expiry/rotation candidates become configuration-schema values
shared across environments only after Security/Operations release approval.
Shorter values may be selected; longer values require explicit review and
tests. Expiry is decided server-side, not by TTL timing. Content, audit and
security-record retention remain separate policy/legal decisions under
`OD-019`.

### Rotation and revocation

Rotate after login, routine interval, authentication-strength increase,
recovery, identity/contact change and other material security events. Advance
the user's `securityVersion` and revoke affected sessions after password reset
completion, identity unlink, recovery completion, logout-all, suspension,
administrative role change, refresh/session reuse or incident response.
`authNotBefore` remains **DEFERRED / NOT CURRENT AUTHORITY**.

Rotation is a CAS/transactional command: mark the predecessor rotated and
create the successor once. A stale concurrent request cannot create two active
successors. Suspicious predecessor reuse revokes the rotation family and emits
an account-security event.

Logout revokes server state and clears the cookie. Logout-all, suspension and
incident revocation cover web sessions, mobile device sessions, outstanding
Socket.IO tickets/connections and future provider access where applicable.

## Cookie-authenticated mutation controls

Every state-changing cookie-authenticated route requires:

- allowed HTTP method and strict content type;
- exact trusted `Origin` check, with a narrowly documented fallback for clients
  that legitimately omit it;
- CSRF token bound to the authenticated session when the route can be reached
  cross-site or policy requires defense in depth;
- strict input schema and mass-assignment allowlist;
- current session, current internal authorization and applicable step-up;
- named rate-limit policy and idempotency/CAS behavior; and
- safe audit event for sensitive actions.

CORS never substitutes for CSRF protection. GET/HEAD do not mutate state.

## Mobile authentication and device sessions

Native mobile uses Auth0 Authorization Code with PKCE `S256` and exact
allowlisted universal/app links. It uses the API audience and resolves the same
`issuer + subject -> userId` mapping as web.

### Required controls

- Generate verifier and state with the platform CSPRNG; never log them.
- Open authentication in the system browser/approved authentication session,
  not an embedded credential-capturing WebView.
- Validate exact redirect, state, issuer, audience, signature, time and token
  purpose.
- Store Auth0 refresh material only in Keychain/Keystore-class protected
  storage.
- After a valid Auth0 bearer resolves to one internal user, recognize one
  `mobile_device_sessions` record per installation/device binding. Its lookup
  binds to an authoritative non-secret Auth0 session/token-family reference
  from a validated claim or authenticated provider event; never trust a
  client-supplied `userId` or device/session owner.
- Protected API use requires the validated bearer and current mapped device
  session to resolve to the same internal user/security version. If the tenant
  cannot provide a trustworthy server-verifiable reference for this mapping,
  mobile release is blocked pending a versioned API/device-evidence contract;
  G3 does not invent an undeclared header or credential.
- Use Auth0 refresh-token rotation. The resource API never receives or stores
  the raw Auth0 refresh token or a digest derived from it. A verified Auth0
  reuse/revocation event, if used, may carry a non-secret family reference that
  maps to and revokes the JNBK device session; missing event integration blocks
  any claim of cross-system reuse propagation.
- Bind server-side session recognition to an installation/device-key reference
  where supported, while allowing a documented recovery path for legitimate
  device replacement.
- Enforce idle/absolute expiry, user `securityVersion`, app minimum version,
  account state and risk policy on refresh and protected use.
- Logout removes local secrets and revokes the device session. Logout-all and
  account restriction propagate to every device.

Foundation mobile device-session security candidates are 30 days idle and 90
days absolute, with server-side enforcement. They are not production-approved
values; longer periods require explicit Security review. Short-lived API
access-token lifetime remains an Auth0 tenant setting to verify during
implementation; no value is changed in G3.

### Face ID and local biometrics

Face ID, Touch ID and Android biometrics may unlock a locally stored credential
through the platform secure hardware/API. They are local convenience controls
only:

- JNBK and Auth0 receive no biometric template, face image or biometric result
  that is treated as remote authentication proof;
- local biometric success does not mint a new token, satisfy server step-up,
  bypass revoked/expired state or change authentication strength;
- the server still validates the access/refresh flow and device-session state;
- device passcode fallback and biometric enrollment changes follow platform
  secure-storage policy; and
- logout/revocation makes the locally unlocked credential unusable and removes
  it when the app next obtains control.

Offline UI unlock may reveal only bounded encrypted cache permitted by mobile
data policy. Protected mutations wait for online server authorization.

## Password, verification and recovery

JNBK never receives or stores Auth0 database-connection passwords. Password
reset is shown only when the exact identity link's authoritative connection
capability is `password`; `unknown`, Google/social, passwordless and enterprise
links do not inherit password reset from email presence.

Verification and recovery responses are constant-shape and
enumeration-resistant. Challenges are:

- CSPRNG-generated, hashed/encrypted as appropriate, short-lived, one-time,
  account/challenge/purpose-bound and invalid after success;
- protected by atomic attempt counters and resend cooldowns;
- never reusable across email verification, phone verification, reset,
  recovery, linking or step-up; and
- redacted from logs, errors, URLs, analytics and support screens.

Planned completion of password reset or recovery advances
`users.securityVersion`, revokes affected sessions, and produces a restricted
security event. `authNotBefore` is **DEFERRED / NOT CURRENT AUTHORITY**.

Authentica phone verification remains a deferred purpose-bound adapter. It
does not create or resolve an Auth0 identity link, prove durable account
ownership by itself, or bypass recovery/step-up. Whether it is mandatory,
optional or risk-triggered for specific actions remains open under
`OD-015`; see the
[Authentica plan](../06-engineering/authentica-integration-plan.md). G3 makes no
OTP call.

## Passkeys, WebAuthn MFA and step-up

Passkeys are optional and deferred until the baseline email/password, Google,
verification/reset, session and mobile PKCE flows pass. Their implementation
uses an Auth0-supported capability only after tenant, browser, mobile and
recovery compatibility proof.

- A passkey private key remains in the authenticator; JNBK does not store it.
- Auth0 assertion evidence may establish an authentication method/strength for
  the resulting transaction, but JNBK still resolves the exact internal link.
- WebAuthn MFA is a risk/action gate, not a JNBK role or entitlement.
- Step-up evidence is bound to the user, session, requested action family,
  authentication context and a five-minute maximum age for high-risk actions.
- Sensitive identity link/unlink, recovery, administrative privilege,
  security-contact and future JNBK-owned monetization credential actions
  require step-up.
- Loss of a passkey/MFA factor follows recovery policy; support cannot disable
  the factor merely from an email match.

`authStrengthSummary` is display/risk context and never authorizes step-up.

### SVC01A1.1 step-up evidence core (foundation only)

SVC01A1.1 implements the server-side generic step-up evidence and one-time
replay core in `lib/security/step-up/` plus `rate_limit_state` replay records.
This subphase does **not** activate Auth0 fresh-login proof, browser step-up
routes, or beneficiary mutation consumption.

Canonical high-risk evidence is signed server-side, bound to the authenticated
JNBK user, durable web session, exact `actionFamily`, `securityVersion`,
authentication context/method, `authTime`, `issuedAt` and `expiresAt`, with a
five-minute maximum high-risk age. Initial supported action family:
`settlement_beneficiary_write`. Initial supported authentication context:
`AUTH0_OIDC_FRESH_LOGIN_V1`.

Successful step-up produces a signed, purpose-bound evidence envelope containing
opaque `jti`, `userId`, session/device-session ID, exact `actionFamily`,
authentication context/method, `authTime`, `securityVersion`, `issuedAt` and
`expiresAt`. High-risk mutation evidence is one-time: `rate_limit_state` stores
only a keyed `jti` digest as `entryType = replay` under namespace `step_up`,
and consumption atomically changes `unconsumed` to `consumed` while checking
user/session binding digests, action family and the five-minute maximum age.
Wrong-purpose, stale, missing or replayed evidence denies. `purgeAfter` is
bounded to the technical replay window; longer sanitized evidence belongs in
`account_security_events`, never the token.

Foundation hardening (Sol High review): replay authority is hard-coded to
`rate_limit_state`; authority construction rejects key material shorter than 32
bytes; signed `expiresAt` must equal `issuedAt + 5 minutes`; token segments and
evidence identifiers use strict canonical base64url and bounded schema validation.

Deferred to SVC01A1.2: Auth0 `prompt=login` bridge, successor session issuance,
phone readiness, browser mutation guard wiring, and guarded beneficiary POST.

### SVC01A1.2A1 step-up internal foundation (partial)

SVC01A1.2A1 adds the internal non-Auth0 foundation only. There is **no**
active Auth0 start route, callback branch, session rotation, security-event
persistence, phone readiness, or beneficiary POST behavior in this subphase.

Challenge records reuse the existing `rate_limit_state` collection with
`entryType = replay`, `namespace = step_up_challenge`, and
`policyCode = step_up:challenge:v1`. The raw 32-byte challenge handle is never
persisted; only keyed digests and privacy-safe binding digests are stored.
Allowed final application targets are exactly
`/en/dashboard/settings/settlement` and `/ar/dashboard/settings/settlement`.

Dedicated runtime configuration is `JNBK_STEP_UP_HMAC_KEY_V1`. It is optional at
application boot, has no default or fallback, and must be at least 32 UTF-8
bytes when configured. Missing configuration yields a finite unavailable
configured-authority result for future routes.

The settlement-beneficiary evidence cookie contract is frozen as
`__Secure-jnbk.step-up.settlement-beneficiary-write.v1` on path
`/api/v1/account/settlement-beneficiary` with `HttpOnly`, `Secure`,
`SameSite=Strict`, host-only scope, and a maximum lifetime of 300 seconds tied
to signed evidence expiry. A1.2A1 defines the server-side helper only; no
browser delivery occurs until A1.2A2.

Start-route rate-policy definitions added in A1.2A1 are `RL-STEP-UP-START`
(5 / 10 minutes / `credential_action`) and `RL-STEP-UP-START-NETWORK`
(20 / 10 minutes / `network_action`). They are definitions only and are not
wired to a route in A1.2A1.

Deferred to SVC01A1.2A2: Auth0 start, callback branch, successor session
rotation, challenge consumption in callback, evidence-cookie delivery, and
security-event persistence.

### SVC01A1.2A2 Auth0 fresh-login runtime bridge (code only)

SVC01A1.2A2 adds the production web runtime bridge over the A1.2A1 foundation.
There is **no** phone readiness, beneficiary POST integration, or evidence
consumption in a business transaction in this subphase.

Start route:

- `POST /api/v1/security/step-up/settlement-beneficiary-write/start`
- literal first boundary: `runBrowserCookieMutationGuard()`
- fixed action family: `settlement_beneficiary_write`
- body: bounded strict JSON with sole `returnTo` allowlist
- Auth0 start uses fixed `prompt=login` and `max_age=0`
- honors `AUTH0_ENABLED` and `AUTH0_LOGIN_ENABLED` before challenge/SDK work
- challenge reserve + `step_up_started` occur before returning
  `{ authorizationUrl }` with preserved SDK transaction cookies

Technical continuation:

- reserved sentinel prefix `/__jnbk/step-up/v1/`
- carries encrypted SDK transaction `returnTo` with challenge handle and
  `challengeCreatedAtMs` plus an exact `en|ar` target selector
- the selector is a non-authoritative CAS input; successful redirect authority
  is only `consumed.value.record.finalTarget` from the durable challenge
- public `/auth/login` rejects the reserved sentinel

Callback branch:

- existing-principal only; no provisioning
- connection equality enforced after issuer/subject resolution
- `auth_time` remains the mandatory freshness authority and is validated before
  session minimization
- an absent `amr` is allowed for the non-MFA fresh Auth0 OIDC flow and produces
  the exact JNBK-derived authentication-method evidence metadata marker
  `auth0_oidc_fresh_login`; the marker records only JNBK verification of the
  `AUTH0_OIDC_FRESH_LOGIN_V1` context and asserts neither an Auth0 method nor MFA
- a present `amr` must be a non-empty genuine array of primitive strings and
  must pass the existing bounded normalization; its actual normalized values
  are preserved, while any malformed-present value fails closed
- optional bounded `acr` accepted but not authoritative
- initiating predecessor durable session proved with `touch: false`
- Auth0 SDK 4.26.0 invokes `onCallback` before `beforeSessionSaved` and before
  `sessionStore.set`; callback `getSession()` therefore reads the initiating
  request's predecessor cookie, not the not-yet-saved successor session
- repository context switches immediately after exact resolution to the exact
  principal actor and current persisted `securityVersion`
- one required Mongo transaction consumes challenge, revokes predecessor,
  creates successor, reserves A1.1 evidence against successor `sessionId`, and
  appends `step_up_succeeded`
- evidence cookie delivered only after commit
- challenge replay is durably appended after the rejected transaction as
  `step_up_failed / CHALLENGE_REPLAY`; it is never labeled
  `step_up_replay_denied` in A1.2A2
- unknown commit results return no evidence/cookie and start no independent
  burn/retry flow
- provider cancel/error redirects to the stored challenge target only after
  trusted predecessor resolution and successful challenge consumption;
  otherwise it uses the bounded generic callback-failure destination
- authorization URLs must be HTTPS `/authorize` URLs on the configured Auth0
  issuer origin, and SDK transaction cookies require exact `getSetCookie()`
  multi-header access with no comma-joined fallback
- post-commit SDK-session metadata or evidence-cookie failure cannot roll back
  MongoDB; it throws before SDK session save and forces normal authentication
  recovery without returning evidence in another channel

Security events append to existing `account_security_events` with
`step_up_started`, `step_up_succeeded`, and `step_up_failed` only. A1.2A2 does
not invent a purge duration: the existing optional TTL field remains absent
until an approved tiered security-retention policy establishes it.

### SVC01A2 initial beneficiary create (uncommitted)

SVC01A2 implements durable initial `NONE -> VERIFIED` beneficiary create in
uncommitted code after the SVC01A1.2C guard chain
(`OWNER_ATTESTED_STRUCTURAL_V1`, `bankOwnershipVerified=false`). Step-up
evidence consumption and two-stage idempotency are wired in source. Runtime
activation is `BLOCKED_PENDING_INDEX_VERIFY` until
`ttl_unsafe_command_idempotency_purge` is applied. A3 and SVC01B remain
deferred.

## Rate-limit policy

All counters combine applicable account, destination digest, IP/network,
device/install and global provider budgets. Limits are rolling or fixed windows
implemented atomically. A stricter provider limit wins. Successful completion
does not erase abuse history. Public responses use `429` plus safe
`Retry-After` without revealing whether an identity exists.

| Action | Policy ID | Foundation application limit | Additional rule |
|---|---|---|---|
| Login failure/preflight | `RL-AUTH-LOGIN` | 5 failures per 10 min across account digest+network+device | progressive cooldown up to 1 hour and risk challenge |
| Verification email request | `RL-EMAIL-SEND` | 3 per hour/purpose/destination; 6 per 24 h/destination | one active purpose challenge plus global provider budget |
| Password reset/recovery start | recovery + `RL-EMAIL-SEND` | 3 starts per hour/account digest+network/device and email-send cap | same response for known/unknown; higher risk enters manual policy path |
| Phone OTP send | `RL-OTP-SEND` | 3 per 15 min/phone+device+network; 6 per 24 h/phone | provider sandbox only until approved; global provider budget |
| OTP/challenge verify | `RL-OTP-VERIFY` | 5 attempts/challenge plus account+network budgets | consume/lock atomically |
| Identity link/unlink | `RL-ACCOUNT-LINK` | 3 starts per hour/user+device; 5 proof attempts/challenge | step-up plus uniqueness check |
| Step-up start/verify | action-specific security policy | 5 attempts/challenge plus user+session+network budget | action-bound; no reusable success |
| Session refresh/rotation | session abuse policy | 30 per 5 min/session+network | reuse detection is separate from throttling |

Provider callbacks and security revocation are protected against replay and
abuse but are not blocked by a user-facing bucket in a way that leaves an
unsafe session active. See the broader
[rate-limit and abuse policy](rate-limit-abuse-policy.md).

## Controlled owner test identities

Only aliases `OWNER_TEST_EMAIL` and `OWNER_TEST_PHONE` may appear in committed
documentation or fixtures. Their actual values stay in ignored local
environment configuration.

- Diagnostics mask email and phone and logs use opaque IDs/keyed digests.
- The aliases have no production bypass and are usable only in development,
  test and provider sandbox contexts.
- Normal rate limits apply; repeated automation uses isolated sandbox runs, not
  unlimited OTP/email sends.
- Test records carry an opaque run ID. Cleanup selects an explicit allowlist of
  run-owned IDs, verifies database/environment, previews counts and then
  deletes only after the applicable test pass; G3 performs no cleanup or data
  mutation.
- No destructive schema or data test runs against production.
- Sanitized test evidence has bounded retention; legal/security holds are
  explicit and do not reveal the full identifier.

## Account-security audit

Security events use the typed account-security event contract defined in the
[identity contract](../04-contracts/auth-identity-contract.md).
Record actor/target opaque IDs, action/result, reason code, request/provider
correlation, session/device reference and server time. Never record cookies,
authorization codes, access/refresh/ID tokens, PKCE verifier, state/nonce,
password, OTP, recovery secret, full email/phone, biometric data or unrestricted
Auth0 payloads.

## Required tests

At minimum:

1. wrong issuer/audience/subject/algorithm/purpose and expired/not-before token;
2. missing/replayed state or nonce, callback/open redirect, PKCE mismatch,
   replay and `plain` downgrade on web and mobile;
3. missing/duplicate/mismatched identity link and verified-email takeover;
4. provisioning/link race, unlink-last-credential and support-assisted merge;
5. session fixation, stale cookie, rotation race, predecessor reuse, idle and
   absolute expiry, logout and logout-all;
6. revocation across HTTP, mobile refresh and Socket.IO;
7. refresh-token reuse, device replacement, removed app secure-storage secret
   and stale offline action;
8. CSRF, Origin bypass, unsafe method/content type and mass assignment;
9. password-method misclassification and enumeration through verification,
   reset or recovery;
10. OTP replay, cross-purpose use, brute force, resend bombing, race and
    counter reset;
11. passkey/MFA recovery, stale/action-mismatched step-up and local-biometric
    bypass attempt;
12. admin demotion, account suspension/deletion and the active
    `users.securityVersion` epoch (`authNotBefore` remains DEFERRED / NOT
    CURRENT AUTHORITY); and
13. secret/PII/test-identity redaction from logs, DTOs, errors and snapshots.

Code/document inspection is design evidence only. Runtime security proof
requires the implemented target, configured Auth0 tenant and adversarial tests;
none is changed or claimed in G3.
