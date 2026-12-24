---
title: "Auth0 and Internal Identity Contract"
status: "W1-SESSION1-B1 + UX1A.3 CURRENT AUTHORITY"
owner: "Identity / Security"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-16"
---

# Auth0 and internal identity

## UX1A.3 first-login registration implementation note

UX1A.3 preserves the separation between authentication and marketplace
registration. Auth0 authenticates an external identity; JNBK provisions or
resolves the internal account and owns all subsequent registration truth.
Ordinary first login still creates an `enabled` account with
`users.onboardingState=not_started`. That account may resolve to a valid
principal, but `not_started` and `in_progress` require the localized JNBK
registration surface before any Dashboard shell or protected leaf begins its
private loading. `completed` enters the normal product destination. Public
marketplace routes remain available independently of this workspace gate.

A fresh, validated Auth0 callback may derive one non-authoritative
`displayNameHint` from a usable upstream `name`, or from usable `given_name`
and `family_name` parts when `name` is absent. The value is NFKC-normalized,
trimmed with internal whitespace collapsed, limited to 80 code points, and
rejected when empty,
email-shaped, equal to the compatibility sentinel `Member`, or containing
control/bidirectional-control characters. It is stored only in the separately
versioned encrypted-session key `jnbkRegistrationProfileHints`; it is outside
`session.user`, JNBK authorization metadata, `TrustedExternalIdentity`,
`JnbkPrincipal`, MongoDB identity/account/profile records, roles, grants, and
capability evaluation. Existing minimized sessions may have no hint. The UI
must treat it only as editable, unsaved form state and must never persist it
without owner confirmation.

Post-callback and post-registration continuations accept only sanitized,
same-application product paths rooted at a supported locale (`/en` or `/ar`).
External, unlocalized, technical (`/auth`, `/admin-auth`, `/api`, `/_next`),
onboarding-loop, malformed, and recursively encoded alternatives are rejected.
An incomplete account is routed through the localized onboarding page while a
valid product continuation is preserved as data; a completed account uses the
valid continuation or the governed localized default. The destination never
comes from an Auth0 profile claim or client capability assertion.

`users.onboardingState` is the durable registration state authority.
Completion accepts only an authenticated, enabled current owner and a strict
payload containing expected user/profile versions, display name, optional bio,
saved locale, and one or more canonical private intents. The four current
intent IDs are `buy_products`, `hire_services`, `sell_products`, and
`provide_services`. They are stored only as versioned private
`users.onboardingPreferences`; they are omitted from the ordinary user
projection and principal and do not create a role, grant, entitlement,
provider/seller status, readiness fact, or capability.

Completion is one required MongoDB transaction. It first CAS-updates the owned
active base profile, then performs the dedicated user CAS from
`not_started|in_progress` to `completed`, matching internal owner ID, user
version, current `securityVersion`, and `accountState=enabled`, while saving
the locale and private versioned intents. Any failed comparison aborts the
transaction; no partial completion is accepted. An exact already-completed
replay is idempotent even when its submitted versions are stale. A replay with
different values conflicts. An unknown commit result succeeds only when a
fresh authoritative read proves the exact requested completed state;
otherwise it remains an uncertain write and fails closed.

`Member` remains a persistence-only compatibility sentinel for mandatory base
profile provisioning. It is not owner-confirmed profile truth: onboarding,
workspace, editor, owner preview, and public-safe projections replace it with
an empty or neutral incomplete presentation, and profile/onboarding writes
reject it case-insensitively. Email-shaped display names receive the same
server-side rejection. No login or repeated callback overwrites an existing
owner-confirmed display name from an upstream hint.

## W1-SESSION1-B1 web authority implementation note

The browser authority is now the conjunction of Auth0's encrypted SDK session
and one owned JNBK `sessions` row addressed by the versioned keyed digest of a
high-entropy `webSessionRef`. The raw reference exists only inside minimized
server-trusted SDK metadata. Protected browser access re-resolves the exact
active identity link and current user, then checks row ownership, status,
idle/absolute expiry, identity-link binding, and captured/current
`securityVersion` equality. Any durable-row denial fails closed; repository
outage is a sanitized `503` and never becomes authentication success.

Current logout revokes one web row without changing `securityVersion`.
Logout-all from either transport advances `users.securityVersion` once by CAS,
which invalidates all older web and mobile captures. No `authNotBefore` field,
custom browser credential, session inventory UI, tenant mutation, or provider
activation was added in this batch.

W1-SESSION1-B1.1 makes the exact owner-bound `active` to `revoked` transition
independent of the observed session version, so a harmless concurrent idle
touch cannot defeat current or selective revocation. `users.securityVersion`
remains the only active global revocation epoch. `authNotBefore` is
**DEFERRED / NOT CURRENT AUTHORITY** and is not a runtime field.

## M3A-BE1 native authority implementation note

M3A-BE1 adds a disabled-by-default Auth0 API access-token validator and JNBK
mobile device-session authority. Mobile tokens are RS256-only, require exact
token issuer `https://<AUTH0_DOMAIN>/`, audience `https://api.jnbk.sa/`,
`azp=AUTH0_MOBILE_CLIENT_ID`, `read:self`, and the allowlisted namespaced
connection claim. The validated token issuer maps to the existing configured
identity-link issuer without rewriting stored `(issuer, subject)` keys.

Web and mobile transports both resolve through `resolvePrincipal()`. An
Authorization header explicitly selects mobile mode; malformed mobile
credentials never fall back to a web cookie. Persisted user `securityVersion`
and an owned, active, unexpired matching-version device session are required
after bootstrap. `AUTH0_MOBILE_API_ENABLED` remains false; tenant and runtime
activation are separate gates.

## G5.2B2B1-S implementation note

G5.2B2B1-S centralizes ordinary first-login provisioning in
`lib/auth/initial-user-policy.ts` (`accountState=enabled`,
`onboardingState=not_started`, zero roles/capabilities). Callback runtime uses
this policy for every approved Auth0 connection without connection-dependent
authorization. Principal resolution still allows only `accountState=enabled`;
`pending` remains denied.

A guarded development reconciliation tool
(`scripts/ops/reconcile-dev-auth-account-state.ts`) performs one CAS
`pending → enabled` transition in `jnbk_v2_dev` for the existing test user.
Production mutation is not authorized.

`/auth/profile` is blocked by the JNBK proxy boundary (`404` in production and
by default in development). `JNBK_DEV_AUTH0_PROFILE_ENABLED=true` enables
development diagnostics only. Owner browser proof uses
`/api/internal/dev/auth-proof`.

## G5.2B1 implementation note

G5.2B1 added the Next.js 16 root `proxy.ts` boundary, a testable Auth0 proxy
adapter (`lib/auth/auth0-proxy.ts`), a server-only session adapter
(`lib/auth/auth-session.ts`), and a return-path sanitizer (`lib/auth/return-path.ts`).
When `AUTH0_ENABLED=false` (default), the proxy fails closed on `/auth/*` with
sanitized errors and does not construct an Auth0 client. When
`AUTH0_ENABLED=true`, validated configuration delegates `/auth/*` to the SDK
`Auth0Client.middleware()` handler. Product routes are not protected. No login
UI, tenant mutation, or Atlas writes occurred in G5.2B1.

## G5.2A implementation note

G5.2A added server-only Auth0 SDK wiring (`@auth0/nextjs-auth0` v4),
conditional `AUTH0_ENABLED` configuration, trusted claim normalization with
namespaced connection evidence (`https://jnbk.sa/claims/connection`), MongoDB
repository adapters for `users` and `identity_links`, principal resolution,
explicit provisioning, and typed `account_security_events` request shapes.
Auth0 `/auth/*` proxy mounting was deferred in G5.2A and implemented locally in
G5.2B1 without tenant activation. No login UI, no live tenant mutation, and no
Atlas writes occurred in G5.2A.

Live activation additionally requires: a reviewed Auth0 Action or trusted
tenant mechanism that emits `https://jnbk.sa/claims/connection`; a configured
`AUTH0_ALLOWED_CONNECTIONS` allowlist; exact testing of connection values; and
fail-closed behavior until both the Action/claim path and allowlist are
configured. This pass does not configure the tenant or Action.

## W1.1R transport predecessor note

W1.1R established the server-managed Auth0 SDK web-session boundary. M3A-BE1
preserves that behavior and adds the inert mobile authority described above;
it does not implement native PKCE UI, activate a tenant, or deploy runtime
forwarding.

Lifetime uniqueness for `(issuer, subject)` is specified in code and the index
manifest; live database enforcement remains unproven until the unique index is
explicitly applied to the development database. No Atlas index was applied in
G5.2A.

Future Auth0 custom login domain (documentation only): `login.jnbk.sa`.
Resend sending subdomain remains `auth.jnbk.sa`.

## Scope and authority

This is the canonical identity boundary for JNBK v2 web, mobile, API,
Socket.IO and administrative access. Auth0 authenticates an external
principal. JNBK resolves that principal to one immutable internal `userId` and
loads authorization, account state and risk state from JNBK-owned records.

```text
validated Auth0 issuer + opaque Auth0 subject
  -> exactly one active identity_links record
  -> exactly one enabled internal users record
  -> immutable internal userId
  -> JNBK sessions, roles, capabilities, resources and security state
```

Email, phone, Auth0 connection name and Auth0 metadata are attributes, not
internal identity keys. Marketplace resources never use an Auth0 subject,
email address or phone number as `_id` or owner identity.

Related contracts:

- [Authentication and session security](../07-security/auth-session-security.md)
- [Auth0 implementation plan](../06-engineering/auth0-implementation-plan.md)
- [Authentica OTP implementation plan](../06-engineering/authentica-integration-plan.md)
- [Database v2](../06-engineering/database-v2.md)
- [Canonical authorization matrix](authorization-matrix.md)
- [Authorization and capabilities](authorization-capabilities.md)
- [Subscriptions and entitlements](subscriptions-entitlements-contract.md)
- Authenticated workspace, registration, and Profile Center

## Normative invariants

1. The identity resolver accepts only a cryptographically validated token or
   completed OIDC transaction with the configured issuer, audience, algorithm,
   time claims and transaction binding.
2. `issuer` is the exact canonical issuer identifier from validated `iss`,
   including its URI form. `subject` is the exact opaque `sub`; neither is
   lowercased, trimmed, parsed or reconstructed.
3. There is at most one lifetime mapping document for `(issuer, subject)`, and
   its `userId` is immutable. A unique all-status index prevents reassignment
   to another account; `status:"active"` determines whether it may resolve.
4. Zero active mappings, multiple mappings, a malformed mapping, a mapping to
   another expected user, or a mapping to a missing/non-enabled user fails
   closed. It never falls back to email, phone or profile matching.
5. The first link may be created only after an exact all-status
   issuer+subject history check, enforcement-tombstone check, connection check
   and uniqueness check pass. Only a never-seen, non-tombstoned principal may
   auto-provision. Historical matches require explicit recovery/relink review.
6. Ordinary sign-in never auto-links identities by email, including when the
   provider says the email is verified.
7. Adding, replacing or unlinking an identity is explicit, requires a recent
   primary authentication plus policy-required step-up, verifies control of
   the target identity, and is fully audited.
8. An unknown or newly observed Auth0 connection is `credentialMethod:
   unknown`. The application must not assume it is a database/password
   connection or expose password actions based on email presence.
9. Connection/strategy evidence comes only from the reviewed namespaced
   `https://jnbk.sa/claims/connection` claim emitted by an allowlisted Auth0
   Action and cryptographically bound to the validated issuer, audience and
   token transaction. Its string value is mapped through server configuration.
   Missing, malformed, unallowlisted or drifted evidence is `unknown`; it is
   never reconstructed from `sub`, email or client input.
10. Auth0 `user_metadata`, `app_metadata`, roles and permissions are not
   authoritative for JNBK capabilities, roles, entitlements, ownership,
   moderation state or account status.
11. A bounded upstream registration hint is presentation-only. It remains
    outside the principal and every authorization, account-state, role,
    capability, ownership, readiness, and persistence decision until the owner
    submits valid JNBK profile data through the governed completion command.
12. `users.onboardingState` and private versioned onboarding preferences are
    JNBK-owned product state. Intent selection never grants seller/provider
    authority or changes authentication eligibility.
13. Auth0 passwords, password hashes, passkey private keys, refresh tokens,
    session secrets and recovery secrets are never stored in plaintext in
    MongoDB. Auth0-managed password material is never copied into MongoDB.
14. Web and mobile, once both transports are active, resolve the same internal
    `userId` and call the same domain authorization services. Transport does not
    change identity truth.
15. Identity deletion and enforcement tombstones are different records with
    different purposes. A privacy deletion cannot silently erase an active
    suspension, abuse-prevention marker, security evidence or legal hold.
16. An Auth0 custom-domain/issuer change is an explicit identity migration,
    not string normalization. It requires dual-issuer validation during a
    bounded reviewed window, verified new links, reconciliation and rollback;
    existing links are never bulk rewritten or joined by email.

## Resolver decision

The resolver performs this ordered decision before creating any JNBK
principal:

1. Validate signature, configured issuer, intended audience, algorithm, `exp`,
   `nbf` where present, transaction/nonce binding and token purpose.
2. Construct the exact key `{ issuer, subject }` from validated claims.
3. Query all `identity_links` by that exact key and classify active versus
   historical rows.
4. More than one active row denies as corruption. Zero active rows denies
   ordinary login; provisioning may continue only when there is no historical
   row and no applicable enforcement tombstone. Historical principals never
   fall into first-account provisioning.
5. Load the linked `users` record by `userId`.
6. If the user is missing, deleted, suspended, restricted beyond the attempted
   action, or the session's captured `securityVersion` differs from the current
   `users.securityVersion`, deny and emit a sanitized security event.
7. Return a principal containing internal `userId`, current authentication
   strength, session/device-session reference and request correlation only.
8. Load current roles, capabilities, participation, resource state,
   entitlement/rollout and risk gates at the protected operation. Do not copy
   them permanently into the principal from Auth0 claims.

Expected mapping failures are deliberately indistinguishable at public
boundaries. Support tooling may show a restricted correlation ID and reason
code, but never the token or another account's link.

### Exhaustive account-status decision

Only `enabled` may create or refresh an ordinary web/mobile session and become
a general JNBK principal.

| Status | Ordinary session/principal | Exceptional path |
|---|---|---|
| `pending` | deny | provisioning may finish atomically before transition to `enabled`; no marketplace/API principal |
| `enabled` | allow after all other checks | normal policy-governed access |
| `restricted` | deny new/refresh ordinary session | separately purpose-bound appeal/recovery/logout context only if a later canonical contract defines it |
| `suspended` | deny and revoke | scoped case process cannot impersonate the user |
| `deletion_pending` | deny new/refresh ordinary session and revoke ordinary access | separately purpose-bound cancel/export/logout only where privacy policy permits |
| `deleted` | deny | recovery/re-registration evaluates retained link and enforcement history |

Exceptional contexts are not general `WebPrincipal`/`MobilePrincipal` objects
and cannot enter marketplace services.

## Identity data contracts

### `users`

The internal account root.

```text
_id = immutable internal userId
accountState = pending | enabled | restricted | suspended | deletion_pending | deleted
canonicalEmailDigest?          # normalized keyed lookup digest, not identity
canonicalEmailCiphertext?      # restricted/encrypted only when operationally needed
canonicalPhoneDigest?          # normalized keyed lookup digest, not identity
canonicalPhoneCiphertext?      # restricted/encrypted only when operationally needed
emailVerification?             # exact contactDigest + observedAt + issuer/source
phoneVerification?             # exact contactDigest + verifiedAt + purpose/source
authNotBefore?                  # DEFERRED / NOT CURRENT AUTHORITY; not implemented
securityVersion
onboardingState = not_started | in_progress | completed
defaultLocale = en | ar
onboardingPreferences? = { version: 1, intents: private canonical intent set }
createdAt, updatedAt, version
deletedAt?, enforcementTombstoneRef?, legalHold?
```

Status changes use compare-and-set (CAS), a reason code and an audit event.
Public and ordinary account projections omit contact lookup values, enforcement
references and risk state. Verification evidence is valid only while its
`contactDigest` equals the current canonical contact digest; changing/removing a
contact invalidates the old evidence in the same CAS command.

`onboardingPreferences` is available only through the dedicated owner
onboarding projection. It is not part of the ordinary `USER_PROJECTION`,
`JnbkPrincipal`, workspace summary, public profile DTO, or authorization
input. Registration completion changes product onboarding state, profile
truth, locale, and these private preferences only; it does not alter
`securityVersion`, roles, or capability grants.

### `identity_links`

The only external-to-internal identity bridge.

```text
_id
userId
issuer
subject
connection
providerType = database | social | enterprise | passwordless | unknown
credentialMethod = password | social | enterprise | passwordless | unknown
providerEmailAtLinkTime?       # encrypted/restricted historical evidence
providerEmailVerifiedAtLinkTime?
status = active | revoked | superseded
linkEpoch, linkedAt, lastSeenAt, statusChangedAt, revokedAt?, revokeReason?
version
```

`(issuer, subject)` is unique for the lifetime of the retained identity
registry and `userId` never changes. Unlink revokes the same mapping. Explicit
relink may transition that same mapping back to active only for the same
`userId`, with a new link epoch, recent step-up, recovery/enforcement checks,
CAS and audit; it never creates a second mapping or reassigns the principal.

### `profiles`

Profile display and private contact/preferences are separated into explicit
projections. `userId` is unique. A profile never establishes authentication,
capability, ownership or verification by itself. Public fields are allowlisted;
private contact and moderation/risk fields are never present in public DTOs.

### `sessions`

Server-side web session authority. It stores `sessionId`, internal `userId`,
exact `identityLinkId`, only the versioned keyed `webSessionRef` digest in
`tokenDigest`, captured `securityVersion`, finite status, created/last-seen
timestamps, synchronous idle/absolute expiries, TTL `purgeAfter`, revocation
metadata, and CAS `version`. It stores no raw cookie, raw reference, access
token, refresh token, ID token, PII, browser fingerprint, or location. See the
[session security contract](../07-security/auth-session-security.md).

### `mobile_device_sessions`

Server recognition of one installed mobile client/device binding. It stores an
opaque `deviceSessionId`, internal `userId`, installation/device-key reference,
a digest of an authoritative non-secret Auth0 session/token-family reference
when available from a validated token claim or authenticated provider event,
platform, safe app/device summary, authentication strength, issue/expiry/use
and revocation state. It never stores an Auth0 refresh token or its digest,
biometric templates or Face ID data.

### `capability_grants`

JNBK-owned grants such as `seller` or `provider`, with source, scope,
effective interval, status and revocation reason. A grant is evaluated
server-side and does not come from Auth0 metadata. Peer checkout, peer payment,
shipping, refund and payout capabilities are `HISTORICAL_NOT_ACTIVE` and must
not be granted.

### `role_assignments`

JNBK-owned scoped administrative/operator roles. Assign, change and revoke
commands require an authorized administrator, step-up where policy requires,
CAS, reason, separation-of-duties checks and audit. A role is never inferred
from an Auth0 organization, email domain or client-supplied claim.

### `account_security_events`

`account_security_events` is the dedicated, restricted authentication/account
security event collection. It has a distinct access and retention boundary
from general business audit and uses an allowlisted `eventType`, including:

```text
login_succeeded | login_failed | mapping_missing | mapping_ambiguous
identity_linked | identity_link_conflict | identity_unlinked
session_rotated | session_revoked | session_reuse_detected
refresh_reuse_detected
verification_requested | verification_completed
password_reset_requested | password_reset_completed
step_up_succeeded | step_up_failed | recovery_completed
role_changed | capability_changed | account_restricted
```

The event payload contains opaque IDs, actor, target `userId`, result, reason
code, request/provider correlation, server timestamp and safe risk summary. It
excludes raw tokens, secrets, password/OTP values, full email/phone, biometric
data and unrestricted provider payloads. A corresponding `audit_events` row is
created only when a sensitive business/admin command also requires general
immutable audit; the records share a correlation ID and do not duplicate
sensitive payloads. See
[Database v2](../06-engineering/database-v2.md#exact-collection-catalog-37).

## Credential and verification flows

| Flow | Identity rule | Result |
|---|---|---|
| Email/password sign-up or sign-in | Auth0 database connection must be explicitly allowlisted; JNBK never handles the password | verified callback provisions/resolves one link and one `userId` |
| Google sign-in | exact allowlisted Google/Auth0 connection; verified email is an attribute only | resolve existing exact link or enter controlled first-link/provisioning flow; never email-merge |
| Email verification | provider evidence is checked at the callback/server boundary and bound to exact issuer+subject plus the current contact digest | records server-observed time/source for that contact only; it does not grant roles, capabilities or entitlements |
| Password reset | offered only for an authoritative password-capable link; response is enumeration-safe | planned Auth0 completion handling advances `securityVersion`, revokes/rotates sessions, and audits completion; `authNotBefore` is DEFERRED / NOT CURRENT AUTHORITY |
| Phone verification (deferred) | normalized destination plus purpose-bound Authentica evidence; never an Auth0 identity-link fallback | records phone-control evidence only; requirement/scope remains open under `OD-015` |
| Add/link identity | authenticated user, recent auth, step-up, target proof, uniqueness/risk checks | explicit new link or conflict; never silent merge |
| Unlink identity | step-up, recovery-path check and no lockout; policy may prohibit removal of last usable identity | revoke link, advance security version and revoke sessions |
| Recovery | purpose-bound, expiring, one-time evidence with human-support boundaries | recover the same internal account; never identify an account from email alone |
| Passkey | optional post-baseline Auth0 capability after compatibility proof | no private key in JNBK; strength is recorded for the resulting session |
| WebAuthn MFA/step-up | required only by risk/action policy and Auth0 capability | short-lived authentication-strength evidence bound to session/action |
| Mobile login (target/deferred) | Authorization Code with PKCE `S256`; exact app/universal-link callback | same internal `userId` plus revocable mobile device session |

The implementation sequencing and rollback gates are in the
[Auth0 implementation plan](../06-engineering/auth0-implementation-plan.md).

## Deletion, enforcement and recovery tombstones

- Account content deletion follows the applicable retention schedule and legal
  hold. It may de-identify ordinary profile/contact values after the approved
  delay.
- An enforcement tombstone contains only the minimum stable, access-restricted
  identifier digest, enforcement category, authority, review/expiry and audit
  reference needed to prevent evasion or unsafe relinking.
- Enforcement tombstones are not public account records and are not reused for
  marketing, discovery or profile reconstruction.
- Identity links required to prevent account takeover or reattachment may be
  revoked and minimally retained under the approved security retention class.
- Recovery evidence expires independently. Planned completion rotates/revokes
  all affected web/mobile sessions and advances `users.securityVersion`;
  `authNotBefore` is **DEFERRED / NOT CURRENT AUTHORITY**.
- A legal hold is a scoped overlay; it does not reactivate an account or grant
  support access.

## Controlled test identities

Committed documentation and fixtures refer only to:

- `OWNER_TEST_EMAIL`
- `OWNER_TEST_PHONE`

Actual values belong only in ignored local environment configuration. They
must never appear in committed Markdown, fixtures, screenshots, snapshots,
logs, analytics, provider payload captures or test names.

Rules:

1. Mask email as a small prefix plus domain and phone as country code plus last
   two digits in authorized local diagnostics; general logs store only a
   keyed digest or opaque test-user ID.
2. Apply the same or stricter verification, OTP, email and abuse limits as
   ordinary accounts. No bypass flag may follow the alias into production.
3. Use only development/test tenants, databases and provider sandboxes.
4. Never run destructive schema or production-data tests with either identity.
5. Tag test-created data with an internal sandbox run ID, not the full
   identifier, and clean it by allowlisted run ID after evidence capture.
6. Retain only the minimum sanitized audit evidence required for the test;
   expired challenges, sessions, messages and uploads follow test-environment
   purge policy. A legal/security hold must be explicit.
7. A failed cleanup is visible and blocks reuse of the same test run; it never
   broadens a delete filter.

## Email responsibility boundary

For planned automated identity email, `auth.jnbk.sa` remains the single Resend
sending domain. The approved sender local parts are `verify@`, `security@`,
`accounts@` and `notifications@`; automated mail uses
`Reply-To: support@jnbk.sa`. Human replies remain on Microsoft 365 under
`@jnbk.sa`. This contract does not change DNS, Resend or Auth0 configuration
and sends no email.

## Acceptance evidence

Implementation cannot be accepted until automated tests demonstrate:

- wrong issuer/audience/algorithm/subject and expired/not-yet-valid tokens fail;
- zero and multiple active links fail closed;
- verified-email collision never auto-links;
- link/provision races create no duplicate user or merged account;
- only `enabled` creates/refreshes an ordinary principal; missing, pending,
  restricted, suspended, deletion-pending and deleted users deny it;
- password actions are absent for social/passwordless/enterprise/unknown links;
- role/capability/entitlement changes take effect from JNBK truth and invalidate
  stale sessions as required;
- upstream profile hints remain bounded, separate from the principal, and
  absent from authorization and persistence until confirmed through a valid
  owner command;
- incomplete onboarding cannot enter Dashboard loaders, private intents never
  grant capabilities, and completion is transactional, CAS-protected,
  idempotent only for the exact completed state, and fail-closed on uncertain
  mismatches;
- once the mobile adapter is activated, web and mobile resolve the same `userId`
  and authorization decision;
- deletion does not remove an applicable enforcement tombstone or legal hold;
  and
- test identifiers and all authentication secrets are absent from logs,
  snapshots, DTOs and committed artifacts.

Document inspection proves the contract only. It is not runtime, Auth0,
MongoDB, Resend or production proof.
