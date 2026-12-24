---
title: "Auth0 Implementation Plan"
status: "G5.2B2B1-S ACCOUNT STATE ALIGNMENT — OWNER BROWSER PROOF PENDING"
owner: "Identity / Security / Engineering"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# Auth0 implementation plan

## W1-SESSION1-B1 durable web-session implementation

W1-SESSION1-B1 implements local durable web-session authority without changing
the Auth0 tenant. The installed SDK callback awaits JNBK principal resolution
and durable row creation in `onCallback`, then preserves only
`webSessionRef` in minimized trusted metadata during `beforeSessionSaved`, and
only afterward persists the encrypted SDK cookie. Private browser reads,
CSRF issuance, browser mutations, current logout, and API-only web logout-all
now consume the shared authority. Existing `sessions` indexes are reused but
were not applied to Atlas in this run; runtime/tenant activation and deployment
remain separately authorized work.

W1-SESSION1-B1.1 makes exact owner-bound revocation independent of the observed
web-session version, so current and selective revocation dominate concurrent
idle touches. `users.securityVersion` remains the sole active global revocation
epoch. `authNotBefore` is **DEFERRED / NOT CURRENT AUTHORITY** and is not added
to the runtime schema.

G5.2B2B1-S corrected ordinary first-login provisioning to
`accountState=enabled` / `onboardingState=not_started` via
`lib/auth/initial-user-policy.ts`, added guarded development reconciliation for
the existing `jnbk_v2_dev` test user, and blocked raw `/auth/profile` exposure
by default.

G5.2B1 implemented the local Next.js 16 `proxy.ts` boundary, testable proxy
adapter, server session adapter, and return-path sanitizer with mocked unit
tests only. Live tenant configuration, connection allowlist population, login
UI, and product route protection remain deferred. Passkeys, MFA, email, and
Atlas mutation remain blocked.

Reserved future Auth0 custom login domain: `login.jnbk.sa` (documentation
only). Resend sending domain remains `auth.jnbk.sa`.

## Outcome and non-goals

The target outcome is one Auth0-authenticated external principal resolving
through exactly one active `identity_links` record to one immutable JNBK
`userId`, with JNBK-owned sessions, roles, capabilities, account state and
security events.

This plan does not mutate Auth0, MongoDB, DNS or Resend; send email; call an
OTP provider; or activate passkeys/MFA in G5.2A. G5.2A records implemented
foundation code and local validation only.

Normative dependencies:

- [Auth0 and internal identity contract](../04-contracts/auth-identity-contract.md)
- [Authentication and session security](../07-security/auth-session-security.md)
- [Validated configuration v2](configuration-v2.md)
- [Database v2](database-v2.md)
- [Index plan v2](index-plan-v2.md)
- [Repository pattern](repository-pattern.md)

## Responsibility split

| Concern | Authoritative system | JNBK rule |
|---|---|---|
| External authentication | Auth0 | validate exact issuer/audience/algorithm/time/transaction |
| Database-connection password | Auth0 | never receive/store password or hash |
| Social/enterprise credential | Auth0/provider | connection must be explicitly allowlisted |
| External principal mapping | JNBK `identity_links` | exact issuer + opaque subject, one lifetime mapping document with immutable `userId`; status may be active or historical |
| Internal account ID/status | JNBK `users` | immutable `userId`; fail closed on unavailable account |
| Public/private profile | JNBK `profiles` | explicit field projections |
| Web session | Auth0 SDK cookie + JNBK `sessions` | raw `webSessionRef` only in encrypted SDK metadata; versioned keyed digest, ownership, expiry, `securityVersion`, revocation in JNBK |
| Mobile recognition | Auth0 token + JNBK `mobile_device_sessions` | PKCE, refresh rotation, device-session revocation |
| Phone control evidence | deferred Authentica adapter + JNBK evidence | purpose-bound only; never substitutes for issuer+subject identity |
| Roles/capabilities | JNBK grants/assignments | Auth0 metadata is not authorization |
| Entitlements | deferred JNBK entitlement model | inactive until separately approved |
| Security evidence | JNBK `account_security_events` and `audit_events` | sanitized, restricted, retention-governed |

## Configuration inventory to validate

Variable names belong in the validated configuration contract; values remain
secret and environment-specific. The implementation must have distinct names
for:

- Auth0 issuer/domain;
- web application client ID and server-held client secret where the selected
  application type requires it;
- API audience;
- mobile public client ID;
- exact web callback/logout/origin allowlists;
- exact iOS/Android callback schemes or universal/app links;
- accepted algorithms;
- session-cookie signing/encryption and token-digest keys;
- optional Management API client credentials and explicit scopes, only if a
  server flow proves they are necessary; and
- feature flags for Google, passkey, MFA and recovery rollout.

Startup fails closed if required values are absent, malformed or mutually
inconsistent. Secrets never enter `NEXT_PUBLIC_*`, logs, browser bundles,
mobile source, Markdown or error responses. Web and mobile clients are separate
Auth0 applications/audiences as required by platform security; credentials are
not reused merely for convenience.

Connection IDs/names are data inputs to an allowlist. Unknown connections map
to `credentialMethod: unknown` and cannot expose password actions.
The sole token-carried source is the reviewed namespaced
`https://jnbk.sa/claims/connection` claim emitted by an allowlisted Auth0
Action and covered by normal token signature/issuer/audience validation.
Missing, malformed, unallowlisted or changed values remain `unknown`; the
server never parses `sub` or trusts email/client metadata to reconstruct one.

## Planned Auth0 posture

Before implementation, export a redacted/read-only inventory of the intended
tenant configuration for owner review:

- tenant region/domain and exact issuer;
- applications, application types, client IDs (identifiers may be recorded
  only in the approved environment inventory, not indiscriminately);
- API identifiers/audiences and signing algorithms;
- enabled connections per application;
- callback, logout and origin allowlists;
- database-connection password/reset/verification posture;
- Google connection posture;
- refresh-token rotation/reuse settings;
- attack protection, breached-password and bot/abuse settings;
- enabled MFA/WebAuthn/passkey/recovery capabilities;
- email provider/template posture; and
- Actions/Rules/Hooks inventory and exact purpose.
- exact reviewed Action and schema/audience tests for the namespaced connection
  claim, including missing, unknown, renamed and stale Action behavior.

Inventory is not permission to change configuration. Any tenant drift between
the reviewed inventory and implementation blocks release until reconciled.

## Phase sequence

### Phase 0 - Contract and negative-test harness

**Work**

- Freeze exact issuer, audiences, algorithms, callbacks and connection
  allowlist in validated configuration.
- Define DTO/error mappings that do not reveal account existence.
- Implement conceptual test fixtures using only `OWNER_TEST_EMAIL` and
  `OWNER_TEST_PHONE`; values remain in ignored local environment configuration.
- Prepare mocked cryptographic/OIDC cases and a sandbox-only end-to-end matrix.
- Define database migrations and indexes without running them in G3.

**Exit gate**

Configuration validation, zero/multiple-link failure, redaction, callback
validation and no-email-auto-link tests are specified and reviewed.

**Rollback**

No runtime path is enabled. Remove the unactivated feature flag/config proposal.

### Phase 1 - Email/password baseline

**Work**

- Enable only the explicitly approved Auth0 database connection for the
  intended applications during the later authorized configuration pass.
- Implement web Authorization Code + PKCE `S256`, state and nonce.
- At the verified callback, resolve the exact link or run controlled
  first-account provisioning.
- Create internal `users`, `identity_links` and `profiles` atomically or with a
  recoverable saga and uniqueness-conflict handling.
- Create a rotated JNBK web session only after the internal mapping succeeds.
- Classify password capability from the authoritative connection, never email.

**Exit gate**

Sign-up/sign-in, duplicate callback, provisioning race, wrong issuer/audience,
missing/ambiguous link, disabled user, fixation and redaction tests pass in
development and test sandboxes. No production activation.

**Rollback**

Disable the JNBK route/feature flag, revoke test sessions and retain sanitized
failure/audit evidence; do not delete shared tenant data broadly.

### Phase 2 - Google connection

**Work**

- Add only the reviewed Google/Auth0 connection to the application allowlist.
- Treat Google email/verified-email as attributes.
- New Google principals use controlled provisioning; existing users add Google
  only through explicit, authenticated, step-up-protected linking.
- A matching email never merges or selects an internal account.

**Exit gate**

Email collision, changed provider email, existing password user, concurrent
link, revoked link and support-assisted takeover tests all fail safely.

**Rollback**

Disable the Google feature flag/connection for the JNBK application in an
authorized change window. Existing exact links remain attributable and are not
silently reassigned.

### Phase 3 - Email verification and password reset

**Work**

- Consume authoritative Auth0 verification evidence and store only the
  JNBK-required server-observed verification timestamp/source. A validated
  `email_verified` claim is bound to the exact issuer+subject; a browser return
  or email-link click by itself is not evidence. Store the normalized keyed
  contact digest with the evidence; a canonical-contact change invalidates the
  old verification in the same CAS command.
- Apply verification gates explicitly; verification itself grants no
  capability, role or entitlement.
- Offer reset only for an exact password-capable link.
- On confirmed reset completion, advance `users.securityVersion`, revoke
  affected sessions/device sessions and audit. `authNotBefore` remains
  **DEFERRED / NOT CURRENT AUTHORITY**. Completion comes from a
  reviewed, authenticated Auth0 server event/Action with a unique provider
  event ID; a browser success/redirect is never authoritative. If that event
  path is unavailable or unverified, the JNBK reset integration is not
  activated. An uncertain delivered event enters fail-closed reconciliation:
  affected sessions/sensitive mutations are denied until security-version
  advancement and revocation are confirmed.
- Apply application and provider rate limits with enumeration-safe responses.

For planned automated mail, retain `auth.jnbk.sa` as the single Resend sending
domain. Allowed automated From addresses are `verify@auth.jnbk.sa`,
`security@auth.jnbk.sa`, `accounts@auth.jnbk.sa` and
`notifications@auth.jnbk.sa`; use `Reply-To: support@jnbk.sa`. Human replies
remain on Microsoft 365 addresses under `@jnbk.sa`. A later reviewed pass must
map each Auth0/Resend template to the least-privilege sender. This phase changes
no DNS, Resend or Auth0 configuration and sends no email.

**Exit gate**

Known/unknown requests have indistinguishable shape; invalid/replayed/expired
verification and reset evidence fails; social/unknown users never get a
password action; rate limits, revocation and log redaction pass.

**Rollback**

Disable JNBK initiation UI/routes while preserving Auth0's safe native
recovery path approved for the tenant.

### Phase 4 - Explicit identity linking and unlinking

**Work**

- Require a current session, recent primary auth, step-up, target-identity
  proof, unique exact `(issuer, subject)` and recovery-path check.
- Link through one idempotent command and audit requested/completed/conflict.
- Unlink by revoking the link; never rewrite it to another `userId`.
- Prohibit removal of the last usable identity unless a verified recovery
  transition replaces it.
- Rotate/revoke sessions after material identity change.

**Exit gate**

Link races, email collisions, cross-user link, stale step-up, last-credential
removal, revoked-link reuse and admin/support bypass tests pass.

**Rollback**

Disable linking commands. Do not bulk relink or restore revoked links by email.

### Phase 5 - Mobile Authorization Code + PKCE

**Work**

- Configure a native/public Auth0 client with exact callbacks and API audience
  in a later authorized pass.
- Use system authentication session/browser and PKCE `S256`.
- Resolve the same exact internal identity mapping.
- Create a revocable `mobile_device_sessions` record bound to the resolved user,
  installation and an authoritative non-secret Auth0 session/token-family
  reference obtained from a validated claim or authenticated provider event.
  If the tenant cannot provide that trustworthy binding, stop the mobile phase
  and revise the canonical API/device-evidence contract; do not invent an
  undeclared header, companion credential or route.
- Use Auth0 refresh-token rotation/reuse detection. The JNBK API never receives
  or hashes the raw refresh token; cross-system revocation requires a verified
  provider event/non-secret family reference and fails its release gate if that
  propagation cannot be proved.
- Store credentials in Keychain/Keystore-class storage; bind to the installation
  or device key where supported.
- Implement logout, logout-all, suspension, minimum-app-version and device
  replacement behavior.

**Exit gate**

Redirect interception, state/PKCE replay, audience swap, refresh reuse, device
copy, revoked session, stale offline action and web/mobile authorization parity
tests pass on supported platforms.

**Rollback**

Disable mobile login/refresh at the API feature gate, revoke sandbox device
sessions and require reauthentication after correction.

### Phase 6 - Optional passkeys

**Prerequisite**

Phases 1-5 are stable; tenant capability, relying-party ID/domain, supported
platforms, recovery and account-link interactions are documented.

**Work**

- Introduce passkey enrollment/authentication through the approved Auth0
  capability.
- Require authenticated enrollment and step-up.
- Preserve exact identity mapping and record only method/strength evidence
  required for JNBK session policy.
- Provide safe multi-device/lost-authenticator recovery without email merge.

**Exit gate**

Registration/authentication challenge replay, wrong relying party/origin,
user-verification downgrade, duplicate credential, lost device and recovery
takeover tests pass.

**Rollback**

Stop new enrollment and fall back only to a previously verified credential or
approved recovery. Do not strand or silently merge accounts.

### Phase 7 - WebAuthn MFA, step-up and recovery

**Work**

- Define action families requiring step-up and accepted Auth0 authentication
  context/strength.
- Bind evidence to user, session, action family and maximum age.
- Add WebAuthn MFA only after enrollment, support and recovery controls exist.
- Enforce recovery challenge purpose, expiry, attempts, resend and risk policy;
  high-risk ambiguity enters a restricted manual case, never email-based merge.
- Revoke all affected sessions and record a security event on recovery.

**Exit gate**

MFA fatigue/replay, factor reset, stale or action-mismatched step-up, support
bypass, recovery enumeration and session-survival tests pass.

**Rollback**

Disable the new factor for fresh enrollment only through an approved incident
procedure; retain a safe verified recovery route and do not lower step-up for
already protected high-risk actions without Security approval.

## Provisioning and linking transaction

The later implementation uses this logical command:

```text
provisionOrResolve(validatedPrincipal, idempotencyKey):
  assert issuer/connection allowlisted
  lookup exact issuer+subject across all statuses
  if active count > one: deny + account_security_event
  if active count == one: assert that active link's user exists and is enabled; return userId
  if active count == zero and any history/tombstone: deny to explicit recovery
  if no active/history/tombstone:
    create users + profiles + active identity_links
    enforce lifetime issuer+subject unique index
    bind one idempotency key to principal fingerprint and result
    on duplicate-key race: re-read exact link; never match email
  return immutable userId
```

If multi-document transactions are available and verified for the selected
Atlas deployment, the user/profile/link/idempotency audit boundary uses one
transaction. Otherwise an explicit recoverable provisioning state and
reconciliation job completes or tombstones partial records. A half-provisioned
record is never an authenticated principal.

## Test-identity operations

Only the aliases `OWNER_TEST_EMAIL` and `OWNER_TEST_PHONE` are committed.
Actual values remain in ignored local environment configuration.

- Use development/test Auth0 applications, databases and provider sandboxes
  only.
- Mask provider screenshots and logs; never export raw tenant/user JSON into
  the repository.
- Normal verification/OTP/email rate limits apply.
- Tag generated records with an opaque sandbox run ID.
- Cleanup previews and allowlists exact run-owned IDs; it never drops a
  collection or uses a production database.
- Retain sanitized pass/fail evidence for the test policy period, then purge
  eligible run data; legal/security hold is explicit.

## Release and operational gates

No phase reaches production until all of the following are true:

1. read-only tenant inventory matches reviewed configuration;
2. secrets and callback/origin lists are environment-scoped;
3. database unique/TTL/query indexes exist and are verified through an
   authorized migration;
4. automated negative tests and sandbox end-to-end tests pass;
5. runbooks cover tenant outage, signing-key rotation, credential compromise,
   account takeover, logout-all and rollback;
6. monitoring covers callback failures, missing/ambiguous mappings, link
   conflicts, refresh reuse, recovery spikes and email/OTP abuse without raw
   PII;
7. web/mobile use the same internal identity and authorization truth; and
8. peer checkout, payment, shipping, refund and payout remain
   `HISTORICAL_NOT_ACTIVE`, while JNBK-owned monetization entitlements remain
   separately deferred/inactive.

Document and legacy-code inspection is not runtime proof. The configured tenant,
providers and deployed target require separate evidence.
