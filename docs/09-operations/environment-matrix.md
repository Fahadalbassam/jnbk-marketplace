---
title: "JNBK v2 Environment Matrix"
status: "G4.1 EXAMPLES ACTIVE — OWNER REVIEW"
owner: "Operations / Security / Architecture"
applies_to: "shared"
canonical: true
last_reviewed: "2026-07-24"
---

# JNBK v2 environment matrix

## Environment identity

| Dimension | Development | Test | Production |
|---|---|---|---|
| `APP_ENV` | `development` | `test` | `production` |
| purpose | local/integration development | deterministic automated and security tests | customer traffic |
| Atlas deployment | `cluster0` | `cluster0` | `JNBKmarketplace` |
| `MONGODB_DB_NAME` | `jnbk_v2_dev` | `jnbk_v2_test` | `jnbk_v2_prod` |
| URI scheme | `mongodb+srv://` only | `mongodb+srv://` only | `mongodb+srv://` only |
| database principal | development runtime user | test runtime user | production runtime user |
| schema/index/migration contract | canonical v2 contract | same canonical contract | same canonical contract |
| destructive tests | isolated fixtures only | isolated fixtures only | prohibited |
| secrets | `.env.local` (ignored) | `.env.test.local` or CI secret store | `.env.production` on VM (ignored) |
| sanitized examples | `.env.example` | `.env.test.example` | `.env.production.example` |
| runtime proof in G4.1 | not performed | not performed | not performed |

Development and test share the `cluster0` deployment display name but use
separate database names (`jnbk_v2_dev` / `jnbk_v2_test`) and separate
least-privilege runtime users. Connected Atlas reconciliation and index apply
remain deferred until an authorized later pass.

## Database separation

- Every environment has a distinct database and distinct least-privilege user.
- A runtime user has only the CRUD actions required by approved repositories on
  its own database. It cannot manage users, change validation, create/drop
  collections, apply indexes, or enumerate other environment databases.
- Index/migration identities are separate from runtime identities, available
  only to an approved release job, time-bounded, and fully audited.
- Startup validates `MONGODB_DB_NAME` against `APP_ENV` before opening repositories.
  The legacy alias `MONGODB_DB` is rejected.
- Test code refuses production and development database names even if a URI was
  injected accidentally.
- No G5.1 action connects to or mutates Atlas. GitHub-hosted CI remains disabled;
  validation is local-only. Naming an environment is a configuration contract,
  not runtime proof.

## Core runtime matrix

| Capability | Development | Test | Production |
|---|---|---|---|
| config validation | strict; synthetic/local secrets | strict; synthetic CI secrets | strict; no permissive default |
| origin | local approved origin | isolated test origin | owner-approved HTTPS origin |
| web session cookie | secure policy exercised where HTTPS is available | secure policy asserted | `Secure`, `HttpOnly`, host-scoped, explicit `SameSite` |
| Auth0 web | disabled until dev tenant/app proof | mocked contract plus bounded tenant E2E | disabled until production approval/proof |
| Auth0 mobile API | disabled until PKCE/audience proof | negative and compatibility tests | disabled until production approval/proof |
| Turnstile | `disabled_local` or sandbox | deterministic fake plus sandbox proof job | `enforced` |
| rate limiting | enabled; test overrides bounded | enabled with deterministic clock/store | enforced; distributed-safe |
| Socket.IO | same-origin local path | integration server | custom `server.ts` behind nginx |
| R2/upload | disabled until sandbox proof | emulator/sandbox fixtures only | disabled until production approval |
| telemetry | console/sanitized optional sink | captured/redaction asserted | approved sanitized sink and alerts |

## Provider activation matrix

`disabled` means credentials may be absent and the application must make no
network call. `sandbox gate` means configuration alone is insufficient.

| Provider/capability | Development | Test | Production | G3 status |
|---|---|---|---|---|
| MongoDB Atlas | configured later | `cluster0` / `jnbk_v2_test` named; live recon deferred | configured later | names contracted; no connection |
| Auth0 web | sandbox gate | mock + bounded sandbox gate | owner release gate | no configuration change |
| Auth0 API/mobile | sandbox gate | JWT/PKCE contract tests | owner release gate | no configuration change |
| Turnstile | local/sandbox | fake + sandbox | required/enforced | no call |
| Authentica OTP | disabled | fake adapter only | disabled | integration plan only |
| Resend | disabled | fake transport only | disabled | sending-domain owner input only |
| R2 | disabled | emulator/fake or sandbox | disabled | upload contract only |
| Cloudmersive | disabled | fake or sandbox proof | disabled | scan contract only |
| Socket.IO | local | local integration | required runtime | no server initialized |
| Zoom | disabled | fake adapter | disabled | deferred |
| NeoLeap monetization | disabled | fake adapter only if separately approved | disabled | separate deferred scope |
| SmartShip/OTO/SMSA/AfterShip | unavailable | unavailable | unavailable | `HISTORICAL_NOT_ACTIVE` |
| peer payment/refund/payout gateways | unavailable | unavailable | unavailable | `HISTORICAL_NOT_ACTIVE` |

No provider becomes active through an environment variable alone. The
[configuration contract](../06-engineering/configuration-v2.md) activation gate
and an owner-approved release record are both required.

## Email identity matrix

| Purpose | Automated `From` | `Reply-To` | Human mailbox |
|---|---|---|---|
| verification | `verify@auth.jnbk.sa` | `support@jnbk.sa` | Microsoft 365 `@jnbk.sa` |
| security | `security@auth.jnbk.sa` | `support@jnbk.sa` | Microsoft 365 `@jnbk.sa` |
| account lifecycle | `accounts@auth.jnbk.sa` | `support@jnbk.sa` | Microsoft 365 `@jnbk.sa` |
| notifications | `notifications@auth.jnbk.sa` | `support@jnbk.sa` | Microsoft 365 `@jnbk.sa` |

`auth.jnbk.sa` is the only approved Resend sending domain in this pass. This is
owner-provided contract state, not a live DNS/Resend verification result. G3
does not change DNS, Resend, Auth0, or Microsoft 365.

## Controlled test identities

Only the aliases `OWNER_TEST_EMAIL` and `OWNER_TEST_PHONE` may appear in
committed material. Values must be supplied through ignored local configuration
or an approved test secret store, never `.env.example`, CI output, screenshots,
fixtures, recordings, issue text, or agent-run records.

G3 closure adds a root `.gitignore` that ignores `.env.local`, `.env.test.local`,
and `.env.production`. Their content was not read or changed. Test adapters must mask
values, rate-limit email/OTP attempts, bind OTPs to purpose and test tenant,
remove disposable records on expiry, and never run destructive tests against
`jnbk_v2_prod`.

## Trusted-proxy ingress contract (production)

The production homelab ingress layer (nginx) enforces a shared-secret request
marker that distinguishes legitimate nginx-forwarded traffic from direct access
to the application port.

| Aspect | Requirement |
|---|---|
| `JNBK_TRUSTED_PROXY_ENABLED` | must be `true` on homelab ingress |
| `JNBK_TRUSTED_PROXY_INGRESS_MARKER` | a secret shared **only** between nginx and the application process; never logged or exposed |
| nginx responsibility | overwrites any client-supplied `x-jnbk-ingress` header with the canonical marker value before proxying |
| app port | must remain private and unpublished; not routable from the internet |
| Docker liveness | uses the internal trusted-proxy-aware probe (`scripts/container-healthcheck.cjs`); probe conforms to the security boundary instead of bypassing it |
| public monitoring | external health checks go through nginx; they are subject to the same ingress contract |

The Docker `HEALTHCHECK` and `compose.yaml` healthcheck both invoke the same
canonical helper (`/opt/jnbk/scripts/container-healthcheck.cjs`) baked into
the image. No host bind-mount or host-level `NODE_OPTIONS` workaround is
required or permitted for the immutable production image.

## Environment promotion gate

Promotion is allowed only when:

1. the same commit, configuration schema version, DTO/event versions, schema
   contract, index manifest, and migration manifest passed test;
2. secrets are referenced from the target secret store and never copied from
   another environment;
3. database target/name/principal checks pass before any migration or runtime
   connection;
4. every enabled provider has target-specific sandbox/production proof and a
   rollback-to-disabled path;
5. health/readiness, negative authorization, IDOR, rate-limit, Socket.IO,
   upload, RTL/LTR, mobile compatibility, Docker, and rollback gates pass;
6. production release approval is recorded.
