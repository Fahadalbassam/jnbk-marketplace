---
title: "JNBK v2 Configuration Contract"
status: "M3A-BE1 DISABLED MOBILE AUTHORITY CONFIGURATION"
owner: "Architecture / Security / Operations"
applies_to: "shared"
canonical: true
last_reviewed: "2026-08-12"
---

# JNBK v2 configuration contract

## Contract boundary and evidence

This document is the canonical G3 contract for application configuration. It
defines names, types, validation, exposure, and activation gates. It does not
contain a credential, a complete connection string, a full test identity, or a
claim that an external provider was reached.

Evidence labels used here are normative:

- **OWNER_INPUT** - supplied and approved by the owner for this contract;
- **CODE_INSPECTION** - a variable name or behavior found through read-only Git
  inspection of a preserved ref;
- **CONTRACT_PROPOSAL** - a G3 rule that must be implemented and tested in G4+;
- **RUNTIME_PROOF_PENDING** - not verified against a running service or provider.

The repository's pre-existing untracked `.env.local` was not read. G3 closure
adds a root `.gitignore` that ignores secret-bearing env files while allowing
tracked sanitized examples. Approved secret locations:

| Environment | Secret file | Git status |
|---|---|---|
| local development | `.env.local` | ignored; never committed |
| local/CI tests | `.env.test.local` | ignored; never committed |
| production VM | `.env.production` | ignored; never committed |

Sanitized examples (`.env.example`, `.env.production.example`,
`.env.test.example`) may be committed only after G4 Pass 1 populates them
without credentials or full test identities. `OWNER_TEST_EMAIL` and
`OWNER_TEST_PHONE` values belong only in ignored local/test secret files.

## Loading and validation

One server-only configuration module under the `lib/config/` boundary must read
`process.env` once, validate it, freeze a typed configuration object, and
terminate startup on any invalid required field. G4.1 implemented the shell at
`lib/config/` using Zod with redacted validation errors. G5.1 added the
server-only MongoDB connection shell at `lib/db/`, which reads validated
`MONGODB_URI` and `MONGODB_DB_NAME` only when `getMongoClient()` is called and
never at module import. G5.2A added conditional Auth0 configuration via
`AUTH0_ENABLED` (default `false`). G5.2B1 mounted root `proxy.ts` with matcher
`["/auth/:path*"]`; disabled mode requires no Auth0 credentials and fails closed
on `/auth/*`. When enabled, `AUTH0_ISSUER_BASE_URL`,
`AUTH0_CLIENT_ID`/`AUTH0_WEB_CLIENT_ID`, `AUTH0_CLIENT_SECRET`/
`AUTH0_WEB_CLIENT_SECRET`, `AUTH0_BASE_URL`/`AUTH0_WEB_APP_BASE_URL`,
`AUTH0_AUDIENCE`/`AUTH0_API_AUDIENCE`, and `AUTH0_SECRET` must validate.
Mobile-only values are optional while `AUTH0_MOBILE_API_ENABLED=false`. When
that flag is true, the exact mobile client, clock tolerance, maximum token
lifetime, device idle/absolute TTLs, active-session maximum, audience, and
connection allowlist are all required with no product-policy defaults.
Production requires HTTPS origins when Auth0 is enabled.

Validation must enforce all of the following:

1. unknown keys are reported in development/test and rejected in production
   when they use a reserved JNBK namespace;
2. secret values never enter client bundles, structured logs, exceptions,
   health responses, telemetry attributes, build output, or documentation;
3. `NEXT_PUBLIC_*` is allowed only for values explicitly classified public;
4. production has no permissive defaults for issuer, audience, origin, cookie,
   encryption, database, rate-limit, socket-ticket, provider, or upload gates;
5. boolean text is exactly `true` or `false`; numbers are bounded base-10
   integers; lists are normalized, de-duplicated absolute origins/hostnames;
6. a value that is present while its provider is disabled is validated but does
   not activate the provider;
7. development, test, and production use the same schema, index, and migration
   contract. Environment differences are data values and activation states, not
   alternate schemas.

The implementation may use Zod or an equivalent schema library. The following
conceptual API is required:

```ts
type AppConfig = Readonly<{
  runtime: RuntimeConfig
  mongodb: MongoConfig
  auth0: Auth0Config
  session: SessionConfig
  turnstile: TurnstileConfig
  resend: DisabledOrConfigured<ResendConfig>
  authentica: DisabledOrConfigured<AuthenticaConfig>
  r2: DisabledOrConfigured<R2Config>
  cloudmersive: DisabledOrConfigured<CloudmersiveConfig>
  socket: SocketConfig
  zoom: DisabledOrConfigured<ZoomConfig>
  neoleap: DisabledOrConfigured<NeoLeapConfig>
  oto: OtoConfig
}>

declare function loadConfig(source: NodeJS.ProcessEnv): AppConfig
```

`DisabledOrConfigured<T>` is a discriminated union. An integration may be
`{ enabled: false }` without credentials. `{ enabled: true }` is valid only
when every required field for that provider is present and passes validation.

## Canonical v2 application schema

Legacy names in the inventory are evidence, not automatic adoption. This table
selects the canonical v2 surface. New names are marked `NEW_V2`.

| Variable | Class | Exposure | Contract |
|---|---|---|---|
| `NODE_ENV` | `REQUIRED_V2` | server/build | `development`, `test`, or `production`; must agree with `APP_ENV` policy |
| `APP_ENV` | `REQUIRED_V2` | server | `development`, `test`, or `production` |
| `DEPLOYMENT_ENV` | `REQUIRED_V2` | server | stable deployment label; never grants authorization |
| `APP_ORIGIN` | `REQUIRED_V2` | server | absolute origin; HTTPS outside local development |
| `NEXT_PUBLIC_APP_URL` | `REQUIRED_V2` | public | HTTP(S) origin only, with no credentials, path, query, or fragment; same canonical public origin as `APP_ORIGIN`; validated independently for root `metadataBase` so metadata generation does not require unrelated secrets |
| `APP_VERSION` | `REQUIRED_V2` | server/telemetry | immutable release identifier |
| `PORT` | `REQUIRED_V2` | server | integer `1..65535`; nginx targets this port |
| `MONGODB_URI` | `REQUIRED_V2` | secret | must start `mongodb+srv://`; no literal value in docs or logs |
| `MONGODB_DB_NAME` | `REQUIRED_V2` | server | exact environment database allowlist (`jnbk_v2_dev` / `jnbk_v2_test` / `jnbk_v2_prod`); `MONGODB_DB` is a forbidden legacy alias |
| `APP_HMAC_KEY_V1` | `REQUIRED_V2` | secret | versioned HMAC key; minimum entropy enforced |
| `APP_KEK_V1` | `REQUIRED_V2` | secret | versioned field-encryption wrapping key |
| `APP_KMS_ACTIVE_KEK_VERSION` | `REQUIRED_V2` | server | selects an already provisioned key version; never rewrites data at startup |
| `AUTH0_ENABLED` | `OPTIONAL_V2` `NEW_V2` | server | default `false`; when `true`, all Auth0 credentials below are required |
| `AUTH0_SECRET` | `OPTIONAL_V2` `NEW_V2` | secret | Auth0 SDK cookie/session encryption secret; minimum 32 chars when enabled |
| `AUTH0_DOMAIN` | `OPTIONAL_V2` `NEW_V2` | server | explicit tenant domain; derived from issuer when absent |
| `AUTH0_BASE_URL` | `OPTIONAL_V2` `NEW_V2` | server | SDK app base URL alias for `AUTH0_WEB_APP_BASE_URL` |
| `AUTH0_CLIENT_ID` | `OPTIONAL_V2` `NEW_V2` | server | SDK alias for `AUTH0_WEB_CLIENT_ID` |
| `AUTH0_CLIENT_SECRET` | `OPTIONAL_V2` `NEW_V2` | secret | SDK alias for `AUTH0_WEB_CLIENT_SECRET` |
| `AUTH0_AUDIENCE` | `OPTIONAL_V2` `NEW_V2` | server | SDK alias for `AUTH0_API_AUDIENCE` |
| `AUTH0_CONNECTION_CLAIM_NAMESPACE` | `OPTIONAL_V2` `NEW_V2` | server | default `https://jnbk.sa/claims/connection` |
| `AUTH0_ALLOWED_CONNECTIONS` | `OPTIONAL_V2` `NEW_V2` | server | comma-separated allowlist; empty denies all connections until configured |
| `AUTH0_ISSUER_BASE_URL` | `OPTIONAL_V2` | server | normalized HTTPS issuer with exact issuer comparison; required when `AUTH0_ENABLED=true` |
| `AUTH0_WEB_CLIENT_SECRET` | `REQUIRED_V2` | secret | web confidential-client secret |
| `AUTH0_WEB_APP_BASE_URL` | `REQUIRED_V2` | server | must equal the approved web callback origin |
| `AUTH0_API_AUDIENCE` | `REQUIRED_V2` | server/mobile contract | exact API audience for bearer access tokens |
| `AUTH0_MOBILE_CLIENT_ID` | `REQUIRED_V2` | public identifier | native application client for Authorization Code + PKCE |
| `AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS` | `REQUIRED_V2` | server | bounded tolerance; cannot disable expiry/not-before checks |
| `AUTH0_LOGIN_ENABLED` | `OPTIONAL_V2` | server | fresh-login kill switch; false blocks only exact `/auth/login` before SDK construction while callback and logout remain available |
| `AUTH0_MOBILE_API_ENABLED` | `OPTIONAL_V2` | server | bearer-transport kill switch; absent/false until contract tests pass |
| `AUTH0_MOBILE_MAX_TOKEN_SECONDS` | `CONDITIONAL_V2` | server | positive bounded maximum access-token lifetime; required when mobile API is enabled; no default |
| `JNBK_MOBILE_DEVICE_SESSION_IDLE_SECONDS` | `CONDITIONAL_V2` | server | positive bounded device-session idle TTL; required when mobile API is enabled; no default |
| `JNBK_MOBILE_DEVICE_SESSION_ABSOLUTE_SECONDS` | `CONDITIONAL_V2` | server | positive bounded absolute TTL greater than idle TTL; required when mobile API is enabled; no default |
| `JNBK_MOBILE_MAX_ACTIVE_SESSIONS` | `CONDITIONAL_V2` | server | positive bounded per-user active-session maximum; required when mobile API is enabled; no default |
| `JNBK_SESSION_SECRET` | `REQUIRED_V2` `NEW_V2` | secret | sole versioned key for the JNBK opaque-session digest/rotation design; minimum 256 bits |
| `JNBK_SESSION_COOKIE_NAME` | `REQUIRED_V2` `NEW_V2` | server | host-prefixed secure cookie name in production |
| `JNBK_IDEMPOTENCY_HMAC_KEY_V1` | `REQUIRED_V2` `NEW_V2` | secret | dedicated versioned keyed-HMAC material for opaque unsafe-command idempotency fingerprints; no production default and never exposed to clients |
| `JNBK_STEP_UP_HMAC_KEY_V1` | `OPTIONAL_V2` `NEW_V2` | secret | dedicated versioned keyed-HMAC material for step-up evidence and challenge authority; optional at boot; minimum 32 UTF-8 bytes when configured; no default, fallback, or client exposure |
| `JNBK_SESSION_IDLE_SECONDS` | `REQUIRED_V2` `NEW_V2` | server | bounded idle lifetime |
| `JNBK_SESSION_ABSOLUTE_SECONDS` | `REQUIRED_V2` `NEW_V2` | server | bounded absolute lifetime greater than idle lifetime |
| `JNBK_SESSION_REMEMBER_SECONDS` | `OPTIONAL_V2` `NEW_V2` | server | bounded alternative lifetime; never bypasses revocation/step-up |
| `TURNSTILE_MODE` | `REQUIRED_V2` | server | `disabled_local`, `sandbox`, or `enforced`; production must be `enforced` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | `REQUIRED_V2` | public | site key only; never used as proof without server verification |
| `TURNSTILE_SECRET_KEY` | `REQUIRED_V2` | secret | server verification secret |
| `TURNSTILE_ALLOWED_HOSTNAMES` | `REQUIRED_V2` | server | exact normalized hostname allowlist |
| `RATE_LIMIT_ENFORCE` | `REQUIRED_V2` | server | production must be `true`; absence fails closed |
| `RATE_LIMIT_DEBUG` | `OPTIONAL_V2` | server | local/test only; never exposes raw identifiers |
| `SOCKET_PATH` | `REQUIRED_V2` | server/public contract | same-origin Socket.IO path |
| `NEXT_PUBLIC_SOCKET_PATH` | `OPTIONAL_V2` | public | must equal `SOCKET_PATH` when present |
| `SOCKET_ALLOWED_ORIGINS` | `REQUIRED_V2` | server | exact origins; no wildcard with credentials |
| `SOCKET_TICKET_ISSUER` | `REQUIRED_V2` | server | fixed JNBK issuer identifier |
| `SOCKET_TICKET_AUDIENCE` | `REQUIRED_V2` | server | socket-only audience |
| `SOCKET_TICKET_SECRET` | `REQUIRED_V2` | secret | independent from session/Auth0 secrets |
| `SOCKET_TICKET_TTL_SECONDS` | `REQUIRED_V2` | server | bounded short lifetime defined by the Socket.IO contract |
| `SOCKET_RECOVERY_MAX_MS` | `REQUIRED_V2` | server | bounded recovery window; persistence remains authoritative |
| `R2_ENABLED` | `OPTIONAL_V2` `NEW_V2` | server | default false until sandbox proof |
| `R2_ACCOUNT_ID` | `OPTIONAL_V2` | server | required only when `R2_ENABLED=true` |
| `R2_ACCESS_KEY_ID` | `OPTIONAL_V2` | secret | least-privilege object credential |
| `R2_SECRET_ACCESS_KEY` | `OPTIONAL_V2` | secret | least-privilege object credential |
| `R2_BUCKET_PRIVATE` | `OPTIONAL_V2` | server | required for quarantine/private objects |
| `R2_BUCKET_PUBLIC` | `OPTIONAL_V2` | server | required only for explicitly public finalized objects |
| `R2_ENDPOINT` | `OPTIONAL_V2` | server | approved HTTPS endpoint |
| `R2_PUBLIC_BASE_URL` | `OPTIONAL_V2` | public origin | approved delivery origin, not an upload proof |
| `CLOUDMERSIVE_ENABLED` | `OPTIONAL_V2` `NEW_V2` | server | default false until sandbox proof |
| `CLOUDMERSIVE_VIRUS_API_KEY` | `OPTIONAL_V2` | secret | required only when malware provider is enabled |
| `CLOUDMERSIVE_IMAGE_API_KEY` | `OPTIONAL_V2` | secret | required only for an approved image policy |
| `RESEND_ENABLED` | `DEFERRED` `NEW_V2` | server | default false in G3; enable only after sandbox/config proof |
| `RESEND_API_KEY` | `DEFERRED` | secret | required only when enabled |
| `RESEND_SENDING_DOMAIN` | `DEFERRED` `NEW_V2` | server | exact value `auth.jnbk.sa` |
| `RESEND_REPLY_TO` | `DEFERRED` `NEW_V2` | server | exact value `support@jnbk.sa` |
| `AUTHENTICA_ENABLED` | `DEFERRED` `NEW_V2` | server | default false pending OTP sandbox proof |
| `AUTHENTICA_API_BASE_URL` | `DEFERRED` `NEW_V2` | server | canonical replacement for two legacy base-name variants |
| `AUTHENTICA_API_KEY` | `DEFERRED` | secret | required only when enabled |
| `AUTHENTICA_TEMPLATE_SMS_OTP` | `DEFERRED` | server | purpose-bound approved template identifier |
| `ZOOM_ENABLED` | `DEFERRED` `NEW_V2` | server | default false; calls remain a later provider slice |
| `NEOLEAP_ENABLED` | `DEFERRED` `NEW_V2` | server | must remain false until JNBK-owned monetization scope is approved |
| `OTO_ENABLED` | `OPTIONAL_V2` | server | master kill switch; exact `true`/`false`, default `false` |
| `OTO_MODE` | `OPTIONAL_V2` | server | `sandbox` by default; `production` selects only the exact production origin |
| `OTO_BASE_URL` | `OPTIONAL_V2` | server | exact `https://staging-api.tryoto.com` or `https://api.tryoto.com` origin matching mode; no path, credentials, query, fragment, or arbitrary host |
| `OTO_ALLOW_BASE_URL_OVERRIDE` | `OPTIONAL_V2` | server | default `false`; never expands the exact host allowlist |
| `OTO_PROD_OVERRIDE` | `OPTIONAL_V2` | server | default `false`; production mode outside production fails closed unless this separately reviewed override is exact `true` |
| `OTO_REFRESH_TOKEN` | `CONDITIONAL_V2` | secret | required only when OTO is enabled; server-only and never logged, persisted, or exposed |
| `OTO_REQUEST_TIMEOUT_MS` | `OPTIONAL_V2` | server | default 20000; clamped to 1000..30000 ms |
| `OTO_CHECKOUT_QUOTES_ENABLED` | `OPTIONAL_V2` | server | default `false`; represented only, not activated by OTO-R1 |
| `OTO_SELLER_SHIP_ENABLED` | `OPTIONAL_V2` | server | default `false`; represented only, not activated by OTO-R1 |
| `OTO_GROUPED_CHECKOUT_ENABLED` | `OPTIONAL_V2` | server | default `false`; represented only, not activated by OTO-R1 |
| `OTO_PROVIDER_ORDER_ON_CAPTURED_ENABLED` | `OPTIONAL_V2` | server | default `false`; represented only, not activated by OTO-R1 |
| `OTO_DYNAMIC_SENDER_ONLY` | `REQUIRED_OTO_POLICY` | server | exact `true`; other values fail configuration |
| `OTO_DOOR_TO_DOOR_ONLY` | `REQUIRED_OTO_POLICY` | server | exact `true`; other values fail configuration |
| `OTO_ALLOWED_DELIVERY_TYPES` | `REQUIRED_OTO_POLICY` | server | exact singleton `toCustomerDoorstep` |
| `OTO_HEAVY_BULKY_ENABLED` | `DEFERRED` | server | must remain `false` |
| `OTO_COLD_DELIVERY_ENABLED` | `DEFERRED` | server | must remain `false` |
| `OTO_RETURN_SHIPMENTS_ENABLED` | `DEFERRED` | server | must remain `false` |
| `SENTRY_DSN` | `OPTIONAL_V2` | secret-like server value | server telemetry endpoint; sanitize event data |
| `SENTRY_ENVIRONMENT` | `OPTIONAL_V2` | server | must agree with `APP_ENV` |
| `SENTRY_RELEASE` | `OPTIONAL_V2` | server | must equal immutable release identifier |
| `OWNER_TEST_EMAIL` | `OPTIONAL_V2` `NEW_V2` | ignored local/test secret | alias only; prohibited in production and committed docs |
| `OWNER_TEST_PHONE` | `OPTIONAL_V2` `NEW_V2` | ignored local/test secret | alias only; prohibited in production and committed docs |

The implementation must explicitly reject `OWNER_TEST_EMAIL` and
`OWNER_TEST_PHONE` when `APP_ENV=production`. Logs may record only a keyed,
rotatable pseudonym plus a masked suffix; they must never record either full
value.

## MongoDB owner contract

| Environment | Atlas deployment | Database | Status |
|---|---|---|---|
| development | `cluster0` | `jnbk_v2_dev` | `OWNER_INPUT` |
| test | `cluster0` | `jnbk_v2_test` | owner-locked; separate least-privilege runtime user from development |
| production | `JNBKmarketplace` | `jnbk_v2_prod` | `OWNER_INPUT` |

- All MongoDB connection strings use `mongodb+srv://`.
- Full SRV hostnames, credentials, and user names belong only in approved
  secret storage; this contract does not synthesize them.
- Each environment and workload uses a separate least-privilege database user.
  Runtime users cannot create/drop collections or indexes, administer users,
  or access another environment's database. Migration/index identities are
  separate, time-bounded, audited, and not available to the running app.
- Startup verifies `MONGODB_DB_NAME` against `APP_ENV` and refuses an
  unapproved target. The legacy alias `MONGODB_DB` is rejected.
  Test execution additionally refuses `jnbk_v2_dev` and `jnbk_v2_prod`.
- This G5.1 pass performs no connection, schema, index, migration, or data
  mutation. Live Atlas reconciliation remains deferred. See
  [database v2](database-v2.md), [index plan](index-plan-v2.md),
  and [migration strategy](migration-strategy.md).

## Resend and Microsoft 365 boundary

`auth.jnbk.sa` remains the single automated Resend sending domain. Automated
templates may select only these purpose-bound `From` mailboxes:

- `verify@auth.jnbk.sa`;
- `security@auth.jnbk.sa`;
- `accounts@auth.jnbk.sa`;
- `notifications@auth.jnbk.sa`.

Every automated message sets `Reply-To: support@jnbk.sa`. Human replies remain
on Microsoft 365 mailboxes under `@jnbk.sa`; Resend is not the human mailbox
system. DNS state and provider verification are `OWNER_INPUT` plus
`RUNTIME_PROOF_PENDING`; G3 does not change DNS, Resend, Microsoft 365, or Auth0.
See the [Resend integration plan](resend-integration-plan.md).

## Activation gate

Every external provider starts disabled. Enabling a provider requires all of:

1. an approved environment entry with secret-source ownership;
2. startup-schema validation and redaction tests;
3. sandbox proof recorded without secrets or full PII;
4. timeout, retry, idempotency, rate-limit, and circuit-breaker behavior;
5. health behavior that distinguishes `disabled`, `configured`, `degraded`,
   and `unavailable`;
6. rollback to disabled without a schema or data rewrite;
7. owner approval for production activation.

Peer checkout, payment, shipping, refund, and payout variables remain
`HISTORICAL` and must not be interpreted as provider authorization.

## Legacy name-only inventory (historical snapshot)

The inventory below preserves the original G3 scan and its original counts.
The canonical OTO variables selected above now supersede their historical
snapshot classifications, including the prior `OTO_PROD_OVERRIDE` entry. This
does not authorize any other legacy OTO proof or operations variable.

### Inspection method

The following preserved refs were scanned read-only for `process.env` member
names, key names in committed example environment files, and `${NAME}` tokens
in tracked Docker/CI YAML. Only names were captured; values were not printed or
copied.

| Ref | Commit |
|---|---|
| `origin/legacy/JNBKsa-2026-07-23` | `21b1d60e2ab772cad7df429f9a192b22d7c7c3db` |
| `origin/legacy/trust-discovery-2026-07-23` | `a7436c65acbc75ee8783777d14f6421d71a85b4a` |
| `origin/preservation/auth0-post-auth-onboarding-2026-07-23` | `848397b1b31b6d395e1d839f0404b42f98709ec4` |
| `origin/preservation/main-unique-2026-07-23` | `7061ebc9472533ac41dc1519711219a0cd405129` |
| `origin/preservation/main-vm-docker-2026-07-23` | `bab82775620a2ea3b8019f5e16308503414b074c` |
| `origin/preservation/paypal-sandbox-2026-07-23` | `8a1301624812017d7a944531e17fe42e2caf0833` |

The union contains 491 unique names. Counts reconcile exactly:

| Classification | Count | Meaning |
|---|---:|---|
| `REQUIRED_V2` | 33 | required by the selected G3 runtime contract |
| `OPTIONAL_V2` | 144 | permitted only for its bounded feature/environment; absence is supported |
| `DEFERRED` | 38 | planned or candidate integration/policy, disabled now |
| `HISTORICAL` | 188 | legacy evidence only; not active product/runtime truth |
| `FORBIDDEN` | 36 | must not be accepted by the v2 application runtime |
| `WORKER_OR_PROVIDER_SIDE_ONLY` | 52 | build/CI/infra/worker scope; never a browser or general app setting |
| **Total** | **491** | every discovered legacy name appears exactly once below |

### `REQUIRED_V2` (33)

```text
APP_ENV
APP_HMAC_KEY_V1
APP_KEK_V1
APP_KMS_ACTIVE_KEK_VERSION
APP_ORIGIN
APP_VERSION
AUTH0_API_AUDIENCE
AUTH0_ISSUER_BASE_URL
AUTH0_MOBILE_CLIENT_ID
AUTH0_TOKEN_CLOCK_TOLERANCE_SECONDS
AUTH0_WEB_APP_BASE_URL
AUTH0_WEB_CLIENT_ID
AUTH0_WEB_CLIENT_SECRET
AUTH0_WEB_TRANSACTION_COOKIE_PREFIX
DEPLOYMENT_ENV
MONGODB_DB_NAME
MONGODB_URI
NEXT_PUBLIC_APP_URL
NEXT_PUBLIC_TURNSTILE_SITE_KEY
NODE_ENV
ORIGIN_ENFORCE_SENSITIVE_POSTS
PORT
RATE_LIMIT_ENFORCE
SOCKET_ALLOWED_ORIGINS
SOCKET_PATH
SOCKET_RECOVERY_MAX_MS
SOCKET_TICKET_AUDIENCE
SOCKET_TICKET_ISSUER
SOCKET_TICKET_SECRET
SOCKET_TICKET_TTL_SECONDS
TURNSTILE_ALLOWED_HOSTNAMES
TURNSTILE_MODE
TURNSTILE_SECRET_KEY
```

### `OPTIONAL_V2` (144)

```text
ADMIN_DEMO_BUYER_EMAIL
ADMIN_DEMO_BUYER_HANDLE
ADMIN_DEMO_BUYER_NAME
ADMIN_DEMO_EMAIL
ADMIN_DEMO_HANDLE
ADMIN_DEMO_NAME
ADMIN_HOST
ADMIN_OPS_ALERT_EMAIL
ADMIN_SETUP_NAME
ADMIN_SETUP_PHONE
ALLOW_E2E_TEST_ROUTES
ALLOW_SHADOW_ADMIN_SEED
AUTH0_ADMIN_APP_BASE_URL
AUTH0_ADMIN_CLIENT_ID
AUTH0_ADMIN_CLIENT_SECRET
AUTH0_ADMIN_LOGIN_ENABLED
AUTH0_ADMIN_SESSION_ABSOLUTE_SECONDS
AUTH0_ADMIN_SESSION_COOKIE
AUTH0_ADMIN_SESSION_INACTIVITY_SECONDS
AUTH0_ADMIN_SESSION_SECRET
AUTH0_ADMIN_TRANSACTION_COOKIE_PREFIX
AUTH0_AUTH_COHORT_MODE
AUTH0_BOOTSTRAP_ADMIN_USER_ID
AUTH0_BOOTSTRAP_ISSUER
AUTH0_BOOTSTRAP_OPERATOR
AUTH0_BOOTSTRAP_SUBJECT
AUTH0_COOKIE_DOMAIN
AUTH0_EMBEDDED_PREFLIGHT_TTL_SECONDS
AUTH0_EMBEDDED_TRANSACTION_COOKIE
AUTH0_EMBEDDED_TRANSACTION_TTL_SECONDS
AUTH0_LOGIN_ENABLED
AUTH0_MOBILE_API_ENABLED
AUTH0_MOBILE_DEVELOPMENT_CLIENT_IDS
AUTH0_MOBILE_MAX_TOKEN_SECONDS
AUTH0_MOBILE_PRODUCTION_CLIENT_ID
AUTH0_TEST_COHORT_SIGNING_SECRET
CHECK_MEETINGS_REQUIRE_DB
CLOUDMERSIVE_IMAGE_API_KEY
CLOUDMERSIVE_VIRUS_API_KEY
CSP_CANARY_OVERRIDE_IPS
CSP_CANARY_PERCENT
CSP_INCLUDE_STRICT_DYNAMIC
CSP_MODE
CSP_REPORT_ENDPOINT
DEV_SEED_SECRET
E2E_APP_ENV
E2E_BASE_URL
E2E_PRODUCTION_BASE_URL
E2E_PRODUCTION_SERVER
E2E_TEST_MODE
E2E_TEST_TOKEN
E2E_TEST_USER_EMAIL
E2E_TEST_USER_PASSWORD
E2E_USER_BUYER_EMAIL
E2E_USER_PROVIDER_EMAIL
EDU_EMAIL_DOMAIN_ALLOWLIST
ENFORCE_TURNSTILE_ALWAYS
EXTRA_ALLOWED_ORIGINS
EXTRA_PUBLIC_HOSTS
JNBK_CART_REMINDER_COOLDOWN_HOURS
JNBK_CART_REMINDER_EMAILS_ENABLED
JNBK_CART_REMINDER_MIN_IDLE_HOURS
JNBK_EMAIL_PREVIEW_ENABLED
JNBK_FIRST_MESSAGE_EMAILS_ENABLED
JNBK_GOVERNANCE_ENFORCEMENT
JNBK_MOD_AVATAR_SINGLE_FACE_RULE
JNBK_MOD_AVATAR_SINGLE_FACE_RULE_SURFACES
JNBK_MOD_FACE_MODE
JNBK_MOD_FACE_SURFACES
JNBK_MOD_IMAGE_MODE
JNBK_MOD_IMAGE_SURFACES
JNBK_MOD_VIDEO_MODE
JNBK_UNIT_TEST_INCLUDE_LEGACY
JNBK_UNREAD_MESSAGE_REMINDER_COOLDOWN_HOURS
JNBK_UNREAD_MESSAGE_REMINDER_EMAILS_ENABLED
JNBK_UNREAD_MESSAGE_REMINDER_MIN_HOURS
JNBK_UPLOAD_FAST_RASTER_AV_MODE
JNBK_UPLOAD_FAST_RASTER_AV_SURFACES
NEXT_PUBLIC_AUTH0_DOMAIN
NEXT_PUBLIC_AUTH0_WEB_CLIENT_ID
NEXT_PUBLIC_DEBUG_TURNSTILE
NEXT_PUBLIC_EMAIL_LOGO_URL
NEXT_PUBLIC_SENTRY_DSN
NEXT_PUBLIC_SERVICE_ORDER_REQUIREMENTS_MAX_ATTACHMENTS
NEXT_PUBLIC_SITE_ASSET_BASE_URL
NEXT_PUBLIC_SITE_ASSET_OFFLINE
NEXT_PUBLIC_SITE_ASSET_VERSION
NEXT_PUBLIC_SOCKET_PATH
NEXT_PUBLIC_TURNSTILE_DEBUG
NEXT_PUBLIC_UPLOADS_BASE_URL
OPS_ALERT_EMAIL
OPS_ALERT_WEBHOOK_URL
PLAYWRIGHT_FORCE_FRESH_SERVER
PLAYWRIGHT_REUSE_EXISTING_SERVER
PLAYWRIGHT_SKIP_WEB_SERVER
PUBLIC_HOSTS
R2_ACCESS_KEY_ID
R2_ACCOUNT_ID
R2_BUCKET_PRIVATE
R2_BUCKET_PUBLIC
R2_ENDPOINT
R2_PUBLIC_BASE_URL
R2_REQUIRED
R2_SECRET_ACCESS_KEY
RATE_LIMIT_DEBUG
RUN_AUTH_E2E
SECURITY_ALERT_EMAIL
SEED_BUYER_EMAIL
SEED_DEACTIVATE_MISSING
SEED_PROVIDER_EMAIL
SENTRY_DSN
SENTRY_ENVIRONMENT
SENTRY_RELEASE
SMOKE_BASE_URL
SMOKE_EMAIL
SMOKE_PASSWORD
SOCKET_ADAPTER_COLLECTION
SUPPORT_ALERT_EMAIL
SUPPORT_EMAIL
SUPPORT_TICKETS_FROM
SUPPORT_TICKETS_TO
SYSTEM_ADMIN_EMAIL
SYSTEM_ADMIN_NAME
SYSTEM_ADMIN_USERNAME
TURNSTILE_GLOBAL_ENFORCE
TURNSTILE_OAUTH_REQUIRED
UNIT_TEST_FILE_TIMEOUT_MS
UPLOAD_MAX_IMAGE_BYTES
UPLOAD_MAX_PRIVATE_BYTES
UPLOAD_MAX_VIDEO_BYTES
UPLOAD_ORPHAN_SWEEP_BATCH
UPLOAD_ORPHAN_TTL_MINUTES
UPLOAD_PENDING_TOO_LONG_MINUTES
UPLOAD_PUBLISH_AFTER_CLEAN
UPLOAD_SCAN_CLOUDMERSIVE_CALLBACK_SECRET
UPLOAD_SCAN_DEFAULT_PENDING
UPLOAD_SCAN_ENFORCE
UPLOAD_SCAN_MAX_BYTES
UPLOAD_SCAN_PIPELINE_MODE
UPLOAD_SCAN_RETRY_BACKOFF_MS
UPLOAD_SCAN_RETRY_LIMIT
UPLOAD_UNUSED_PUBLIC_RETENTION_DAYS
UPLOAD_UNUSED_RETENTION_SWEEP_BATCH
VERBOSE_HYDRATION_WARNINGS
```

### `DEFERRED` (38)

```text
AUTH0_DATABASE_CONNECTION
AUTH0_SOCIAL_GOOGLE_CONNECTION
AUTHENTICA_API_BASE
AUTHENTICA_API_KEY
AUTHENTICA_BASE_URL
AUTHENTICA_SMS_SENDER_NAME
AUTHENTICA_TEMPLATE_SMS_OTP
EMAIL_REQUIRED
IDENTITY_VERIFICATION_ENABLED
NAFATH_DEVICE_SECRET
NAFATH_ENABLED
NEOLEAP_API_BASE_URL
NEOLEAP_CLIENT_ID
NEOLEAP_CLIENT_SECRET
NEOLEAP_MERCHANT_ID
NEOLEAP_MOCK
NEOLEAP_RETURN_URL_BASE
NEOLEAP_WEBHOOK_SECRET
NEOLEAP_WEBHOOK_URL
NEXT_PUBLIC_AUTH0_DATABASE_CONNECTION
NEXT_PUBLIC_AUTH0_DB_CONNECTION
NEXT_PUBLIC_AUTH0_SOCIAL_GOOGLE
NEXT_PUBLIC_REQUIRE_TRADER_VERIFICATION_FOR_GIG_PUBLISH
PROVIDER_SELF_SERVE_REVIEW_ENABLED
REQUIRE_PHONE_ONBOARDING
RESEND_API_KEY
RESEND_FROM
RESEND_FROM_SUPPORT
VERIFICATION_DOCS_ENABLED
ZOOM_ALLOW_LEGACY_DEAUTH_TOKEN
ZOOM_CLIENT_ID
ZOOM_CLIENT_SECRET
ZOOM_DEAUTH_TOKEN
ZOOM_OAUTH_STATE_SECRET
ZOOM_REDIRECT_URI
ZOOM_SECRET_TOKEN
ZOOM_TOKEN_ENC_KEY
ZOOM_TOKEN_ENCRYPTION_KEY
```

### `HISTORICAL` (188)

```text
ABLY_API_KEY
AFTERSHIP_API_BASE_URL
AFTERSHIP_API_KEY
ALRAJHI_PG_BANK_HOSTED_URL
ALRAJHI_PG_CONTROL_PANEL_URL
ALRAJHI_PG_CURRENCY_CODE
ALRAJHI_PG_ENABLE_AUTHORIZATION
ALRAJHI_PG_ENABLE_IFRAME
ALRAJHI_PG_ENABLE_SPLIT_PAYOUT
ALRAJHI_PG_ENV
ALRAJHI_PG_ERROR_URL
ALRAJHI_PG_MERCHANT_HOSTED_URL
ALRAJHI_PG_MERCHANT_ID
ALRAJHI_PG_RESOURCE_KEY
ALRAJHI_PG_RESPONSE_RESOURCE_KEY
ALRAJHI_PG_RESPONSE_URL
ALRAJHI_PG_TERMINAL_ALIAS
ALRAJHI_PG_TERMINAL_ID
ALRAJHI_PG_TERMINAL_NAME
ALRAJHI_PG_TRANSACTION_RESOURCE_KEY
ALRAJHI_PG_TRANSACTION_URL
ALRAJHI_PG_TRANSPORTAL_ID
ALRAJHI_PG_TRANSPORTAL_PASSWORD
ALRAJHI_PG_WEBHOOK_SECRET
ALRAJHI_PG_WEBHOOK_URL
AUTH_COOKIE
AUTH_EMAIL_TOKEN_MAX_AGE
AUTH_PASSWORD_PEPPER
AUTH_RESEND_KEY
AUTH_SECRET
AUTH_SESSION_MAX_AGE
AUTH_SESSION_REMEMBER_ME_MAX_AGE
AUTH_TRUST_HOST
AUTH_URL
AUTH0_LEGACY_LOGIN_ENABLED
AUTH0_WEB_SESSION_ABSOLUTE_SECONDS
AUTH0_WEB_SESSION_COOKIE
AUTH0_WEB_SESSION_INACTIVITY_SECONDS
AUTH0_WEB_SESSION_SECRET
AUTH0_SOCIAL_APPLE_CONNECTION
AUTH0_SOCIAL_MICROSOFT_CONNECTION
AUTO_SELLER_NONFULFILLMENT_REFUND_ENABLED
BASE_URL
BUYER_SELF_REFUND_ENABLED
CAPTCHA_COOKIE_SECRET
ENABLE_AFTERSHIP
ENABLE_SERVICE_ORDER_STUB
GITHUB_CLIENT_ID
GITHUB_CLIENT_SECRET
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
INTERNAL_APP_ORIGIN
JNBK_EXTERNAL_PAYMENT_WIDGETS_ENABLED
JNBK_INTEGRATED_SHIPPING_ENABLED
JNBK_LEGACY_HOSTED_CALLS_ENABLED
JNBK_MARKETPLACE_CHECKOUT_ENABLED
JWT_SECRET
KSA_REFUND_PROCESSING_DEADLINE_DAYS
KSA_RETURN_WITHDRAWAL_WINDOW_DAYS
MONGODB_DNS_SERVERS
MONGODB_SKIP_DNS_FIX
MONGODB_SKIP_SRV_EXPAND
MONGODB_SRV_EXPAND
MOYASAR_AUTHORIZATION
MOYASAR_WEBHOOK_SECRET
NEW_ADMIN_EMAIL
NEXT_PUBLIC_AUTH0_SOCIAL_APPLE
NEXT_PUBLIC_AUTH0_SOCIAL_MICROSOFT
NEXT_PUBLIC_CHAT_OFFERS
NEXT_PUBLIC_SHOW_SMARTSHIP_TEST_UI
NEXT_PUBLIC_SOCKET_ALLOW_WEBSOCKET
NEXT_PUBLIC_SOCKET_URL
NEXTAUTH_SECRET
NEXTAUTH_URL
OLD_ADMIN_EMAIL
OTO_ALLOW_BASE_URL_OVERRIDE
OTO_ALLOWED_DELIVERY_TYPES
OTO_BASE_URL
OTO_CHECKOUT_QUOTES_ENABLED
OTO_COLD_DELIVERY_ENABLED
OTO_CONFIRM_PROVIDER_CALLS
OTO_CREATE_SHIPMENT_ID_STRATEGY
OTO_CREATE_SHIPMENT_ORDER_ID
OTO_DOOR_TO_DOOR_ONLY
OTO_DYNAMIC_SENDER_ONLY
OTO_ENABLED
OTO_GROUPED_CHECKOUT_ENABLED
OTO_HEAVY_BULKY_ENABLED
OTO_MODE
OTO_PLAN
OTO_POLL_MAX_SECONDS
OTO_PROVIDER_ORDER_ON_CAPTURED_ENABLED
OTO_QUOTE_DIAGNOSTICS
OTO_REFRESH_TOKEN
OTO_REQUEST_TIMEOUT_MS
OTO_RESUME_ORDER_ID
OTO_RETURN_SHIPMENTS_ENABLED
OTO_SANDBOX_PICKUP_LOCATION_CODE
OTO_SELLER_SHIP_ENABLED
OTO_TARGET_DELIVERY_OPTION_ID
OTP_SECRET
PAYMENT_LINK_TTL_MINUTES_SERVICE_QUOTE
PAYMENT_LINK_TTL_MINUTES_SHOP
PAYMENTS_CAPTURE_LEDGER_V2_MODE
PAYMENTS_MODE
PAYMENTS_PROVIDER
PAYMENTS_REFUNDS_ENABLED
PAYMENTS_REFUNDS_EXTERNAL_ENABLED
PAYMENTS_REFUNDS_GATEWAY_ENABLED
PAYPAL_BN_CODE
PAYPAL_CANCEL_URL
PAYPAL_CLIENT_ID
PAYPAL_CLIENT_SECRET
PAYPAL_DELAYED_DISBURSEMENT_ENABLED
PAYPAL_ENV
PAYPAL_FEATURES_APPROVED
PAYPAL_LIVE_APPROVED
PAYPAL_LIVE_BN_CODE
PAYPAL_LIVE_CLIENT_ID
PAYPAL_LIVE_CLIENT_SECRET
PAYPAL_LIVE_PLATFORM_MERCHANT_ID
PAYPAL_MARKETPLACE_ENABLED
PAYPAL_MODE
PAYPAL_PLATFORM_FEE_BPS
PAYPAL_PLATFORM_FEES_ENABLED
PAYPAL_PLATFORM_MERCHANT_ID
PAYPAL_RETURN_URL
PAYPAL_SANDBOX_BN_CODE
PAYPAL_SANDBOX_CLIENT_ID
PAYPAL_SANDBOX_CLIENT_SECRET
PAYPAL_SANDBOX_PLATFORM_MERCHANT_ID
PAYPAL_SELLER_ONBOARDING_REFRESH_URL
PAYPAL_SELLER_ONBOARDING_RETURN_URL
PAYPAL_SELLER_RELEASE_AFTER_DELIVERY_DAYS
PAYPAL_WEBHOOK_ID
PAYPAL_WEBHOOK_URL
PAYPAL_WEBHOOK_VERIFY_STUB
PG_INTEGRATION_MODE
SELLER_PAYOUT_MANUAL_FALLBACK_ENABLED
SELLER_PAYOUT_RETURN_WINDOW_DAYS
SERVICE_ACCEPTANCE_WINDOW_DAYS
SERVICE_ORDER_REQUIREMENTS_MAX_ATTACHMENTS
SERVICE_REVIEW_WINDOW_DAYS
SHIPPING_QUOTE_SIGNING_SECRET
SHIPPING_QUOTE_TOKEN_TTL_MINUTES
SHOP_AWAITING_PAYMENT_TTL_MINUTES
SHOP_GATEWAY_REFUND_EXECUTION_ENABLED
SHOP_ONE_STOCK_BUY_NOW_TTL_MINUTES
SHOP_RESERVATION_TTL_MINUTES
SHOP_REVIEW_WINDOW_DAYS
SHOP_SWEEP_ENABLED
SMARTSHIP_ALLOW_BASE_URL_OVERRIDE
SMARTSHIP_BASE_URL
SMARTSHIP_CLIENT_ID
SMARTSHIP_CLIENT_SECRET
SMARTSHIP_DESTINATION_LOOKUP_COOLDOWN_MS
SMARTSHIP_DYNAMIC_CHECKOUT_QUOTES_ENABLED
SMARTSHIP_ENABLE_LEGACY_DESTINATION_LOOKUP
SMARTSHIP_LIFECYCLE_V2_PICKUP_SYNC
SMARTSHIP_MODE
SMARTSHIP_PROOF_BUYER_EMAIL
SMARTSHIP_PROOF_EMAIL
SMARTSHIP_PROOF_PHONE
SMARTSHIP_PROOF_WAREHOUSE
SMARTSHIP_PROVIDER_ORDER_ON_CAPTURED_ENABLED
SMARTSHIP_REQUEST_TIMEOUT_MS
SMARTSHIP_RUN_CONTRACT_PROOF
SMARTSHIP_RUN_SHIP_PROCESS
SMARTSHIP_SANDBOX_PICKUP_WAREHOUSE_FALLBACK
SMARTSHIP_WEBHOOK_CLIENT_SECRET
SMARTSHIP_WEBHOOK_CLIENT_SECRET_SHA256
SMARTSHIP_WEBHOOK_REQUIRE_AUTH_HEADER
SMSA_API_BASE_URL
SMSA_API_KEY
SMSA_DEFAULT_SERVICE
SMSA_PASSKEY
SMSA_SHIPPER_ADDRESS
SMSA_SHIPPER_CITY
SMSA_SHIPPER_CONTACT
SMSA_SHIPPER_COUNTRY
SMSA_SHIPPER_NAME
SMSA_SHIPPER_PHONE
SMSA_SHORT_CODE
SMSA_SOAP_ENDPOINT
VERCEL
VERCEL_BRANCH_URL
VERCEL_ENV
VERCEL_URL
```

### `FORBIDDEN` (36)

```text
ALLOW_LOCALHOST_PAYMENT_CALLBACKS
ALLOW_PROD_KEK_REWRAP
ALLOW_SHADOW_ADMIN_SEED_PROD
ADMIN_PII_REVEAL_SECRET
AUTH_ALLOW_DANGEROUS_LINKING
AUTH0_ADMIN_LOCAL_ACCESS_BYPASS
AUTH0_BOOTSTRAP_CONFIRM
AUTH0_EMAIL_RESERVATION_APPLY_CONFIRM
AUTH0_INDEX_APPLY_CONFIRM
AUTH0_TEST_COHORT_OPERATOR_TOKEN
CONFIRM_DB_RESET
CONFIRM_LEDGER_V2_INDEX_APPLY
CONFIRM_PURGE_USERS
CSP_CANARY_ALLOW_PROD_OVERRIDE
CSP_CANARY_QA_OVERRIDE_IN_PROD
DELIVERABLES_FORCE_REJECT_REASON
DELIVERABLES_SKIP_SCAN
E2E_TEST_TOKEN_FALLBACK
FALLBACK_SMTP_FROM
FALLBACK_SMTP_HOST
FALLBACK_SMTP_PASS
FALLBACK_SMTP_PORT
FALLBACK_SMTP_USER
JNBK_E2E_ALLOW_MUTATIONS
JNBK_GOVERNANCE_AUTO_APPROVE
JNBK_SMOKE_ALLOW_DB_MUTATION
MONGODB_DB
NO_ORIGIN_BYPASS_SECRET
OTO_PROD_OVERRIDE
PAYMENTS_ALLOW_SANDBOX_IN_PRODUCTION
SEED_RESET_PASSWORDS
SMARTSHIP_LOCAL_CYCLE_ALLOW_LIVE
SMARTSHIP_PROD_OVERRIDE
SMARTSHIP_WEBHOOK_DIAGNOSTIC_FULL_HASH
UPLOAD_SCAN_ALLOW_ADMIN_DOWNLOAD
UPLOAD_SCAN_ALLOW_OWNER_DOWNLOAD
```

`FORBIDDEN` means the v2 application validator rejects the key. `MONGODB_DB` is
the rejected legacy alias for the canonical `MONGODB_DB_NAME`. A future
one-shot administrative tool would require a separate threat model, explicit
owner authorization, a non-runtime schema, and audited execution; the legacy
name does not pre-authorize that tool.

### `WORKER_OR_PROVIDER_SIDE_ONLY` (52)

```text
BUILD_CREATED_AT
BUILD_IMAGE_REF
BUILD_JOB_ID
BUILD_JOB_URL
BUILD_PIPELINE_ID
BUILD_SOURCE_MODEL
BUILD_SOURCE_SHA
CI
CI_JOB_ID
CI_JOB_URL
CI_PIPELINE_ID
CI_REGISTRY
CI_REGISTRY_PASSWORD
CI_REGISTRY_USER
CLAMAV_HOST
CLAMAV_PORT
CLOUDFLARE_ACCESS_AUD
CLOUDFLARE_ACCESS_TEAM_DOMAIN
CLOUDFLARE_API_TOKEN
CLOUDFLARE_ORIGIN_IP
CLOUDFLARE_SYNC_HOSTS
CLOUDFLARE_ZONE_ID
COMPOSE_PROJECT_NAME
CRON_SECRET
E2E_UPLOADS_APP_PORT
E2E_UPLOADS_CLAMAV_PORT
E2E_UPLOADS_MINIO_CONSOLE_PORT
E2E_UPLOADS_MINIO_PORT
E2E_UPLOADS_MINIO_ROOT_PASSWORD
E2E_UPLOADS_MINIO_ROOT_USER
E2E_UPLOADS_MONGO_PORT
E2E_UPLOADS_R2_BUCKET_PRIVATE
E2E_UPLOADS_R2_BUCKET_PUBLIC
HOSTNAME
JNBK_APP_IMAGE
JNBK_APP_IMAGE_TAG
JNBK_SERVICE_SKILLS_SEED_PATH
LISTING_ID
NEXT_CACHE_DIR
NEXT_HOSTNAME
NEXT_PHASE
NODE_VERSION
SOURCE_MONGODB_URI
UPLOAD_SCAN_CALLBACK_URL
UPLOAD_SCAN_QUEUE_ACCOUNT_ID
UPLOAD_SCAN_QUEUE_API_BASE_URL
UPLOAD_SCAN_QUEUE_API_TOKEN
UPLOAD_SCAN_QUEUE_ID
UPLOAD_SCAN_WORKER_BATCH
UPLOAD_SCAN_WORKER_CALLBACK_SECRET
UPLOAD_SCAN_WORKER_ENABLED
UPLOAD_SCAN_WORKER_LOCK_MS
```

These names are not available to browser code or ordinary route/domain code.
`SOURCE_MONGODB_URI` is migration-tool scope only and is never supplied to the
v2 runtime. Cloudflare/CI credentials remain in their owning control planes.

## Configuration acceptance tests

- startup succeeds for a complete synthetic development/test configuration and
  fails deterministically for each missing or malformed required value;
- production rejects local origins, non-SRV MongoDB URIs, the wrong database,
  test identity aliases, wildcard socket origins, disabled rate limiting,
  forbidden keys, and enabled-but-incomplete providers;
- a client-bundle scan finds no server-only variable or secret;
- snapshot/error/log tests prove redaction of URI credentials, tokens, secrets,
  emails, phones, provider payloads, and test identities;
- every name in the 491-name inventory is in exactly one classification;
- provider kill switches cause no network call;
- configuration tests use synthetic values only and make no external mutation.
